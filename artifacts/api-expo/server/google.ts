// Google OAuth 2.0 + OpenID Connect without google-auth-library, which needs
// Node modules that the Workers runtime does not provide.
import { base64UrlDecode } from "./crypto";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export function buildGoogleAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  companyDomain?: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    access_type: "online",
    scope: "openid email profile",
    state: input.state,
    nonce: input.nonce,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  });
  if (input.companyDomain) params.set("hd", input.companyDomain);
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

// Exchanges Google's authorization code with the PKCE verifier. Returns the ID token.
export async function exchangeGoogleCode(input: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<string> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: input.code,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
      code_verifier: input.codeVerifier,
    }),
  });
  const body = (await response.json().catch(() => null)) as {
    id_token?: string;
  } | null;
  if (!response.ok || !body?.id_token) {
    throw new Error("Google did not return an identity token.");
  }
  return body.id_token;
}

export type GoogleIdentityClaims = {
  email?: string;
  email_verified?: boolean;
  hd?: string;
  name?: string;
  nonce?: string;
};

// The ID token was received directly from Google's token endpoint over TLS, so
// its signature check is not repeated here (OpenID Connect Core 3.1.3.7).
// Issuer, audience, expiry and nonce are still checked by the caller.
export function readIdTokenClaims(
  idToken: string,
  clientId: string,
): GoogleIdentityClaims {
  const parts = idToken.split(".");
  if (parts.length !== 3 || !parts[1]) {
    throw new Error("Google identity token is malformed.");
  }
  const claims = JSON.parse(
    new TextDecoder().decode(base64UrlDecode(parts[1])),
  ) as GoogleIdentityClaims & { iss?: string; aud?: string; exp?: number };

  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(clientId)) {
    throw new Error("Google identity token has the wrong audience.");
  }
  if (!claims.iss || !GOOGLE_ISSUERS.includes(claims.iss)) {
    throw new Error("Google identity token has the wrong issuer.");
  }
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) {
    throw new Error("Google identity token has expired.");
  }
  return claims;
}
