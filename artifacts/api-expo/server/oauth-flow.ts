// Stateless Google sign-in. The OAuth state and the app login code are encrypted
// values (see seal.ts), so no database is needed for sign-in.
import type { ApiConfig } from "./config";
import { constantTimeEqual } from "./crypto";
import { exchangeGoogleCode, readIdTokenClaims } from "./google";
import { seal, unseal } from "./seal";
import { normalizeAdminEmails, verifyGoogleProfile } from "./oauth-policy";

export const GOOGLE_TRANSACTION_TTL_MS = 5 * 60 * 1000;
export const LOGIN_CODE_TTL_MS = 60 * 1000;

// Carried in the Google `state` parameter.
export type OAuthState = {
  c: "mobile" | "web";
  ch: string; // app PKCE challenge
  n: string; // Google nonce
  v: string; // Google PKCE verifier
  e: number; // expiry, epoch ms
};

// Carried in the app login code handed back to the client.
export type LoginCodePayload = {
  u: string; // email
  n: string; // display name
  a: 0 | 1; // 1 = configured admin
  ch: string; // app PKCE challenge
  e: number; // expiry, epoch ms
};

export function sealOAuthState(state: OAuthState, secret: string): Promise<string> {
  return seal(state, secret);
}

export async function openOAuthState(
  value: string,
  secret: string,
): Promise<OAuthState | null> {
  const state = await unseal<OAuthState>(value, secret);
  if (!state || state.e <= Date.now()) return null;
  if (state.c !== "mobile" && state.c !== "web") return null;
  return state;
}

// Exchanges Google's code, checks the ID token and nonce, approves any verified
// Google account (staff), makes ADMIN_EMAILS admins, and returns an app login code.
export async function issueLoginCodeFromGoogle(
  googleCode: string,
  state: OAuthState,
  redirectUri: string,
  config: ApiConfig,
): Promise<string> {
  if (!config.clientId || !config.clientSecret || !config.sessionSecret) {
    throw new Error("Google OAuth client is not configured.");
  }
  const idToken = await exchangeGoogleCode({
    code: googleCode,
    codeVerifier: state.v,
    redirectUri,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });
  const claims = readIdTokenClaims(idToken, config.clientId);
  if (!claims.nonce || !constantTimeEqual(claims.nonce, state.n)) {
    throw new Error("Google sign-in nonce did not match.");
  }

  const identity = verifyGoogleProfile(
    {
      email: claims.email,
      email_verified: claims.email_verified,
      hd: claims.hd,
      name: claims.name,
    },
    config.companyDomain,
  );
  const isAdmin = normalizeAdminEmails(config.adminEmails).has(identity.email);

  const payload: LoginCodePayload = {
    u: identity.email,
    n: identity.displayName,
    a: isAdmin ? 1 : 0,
    ch: state.ch,
    e: Date.now() + LOGIN_CODE_TTL_MS,
  };
  return seal(payload, config.sessionSecret);
}

export async function openLoginCode(
  value: string,
  secret: string,
): Promise<LoginCodePayload | null> {
  const payload = await unseal<LoginCodePayload>(value, secret);
  if (!payload || typeof payload.e !== "number") return null;
  return payload;
}

