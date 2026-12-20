// Same token format as the Express API: base64url(JSON claims) + "." + HMAC-SHA256.
import {
  base64UrlFromString,
  constantTimeEqual,
  hmacSha256Base64Url,
  stringFromBase64Url,
} from "./crypto";
import type { SessionScope } from "./access";
import type { AccessStatus, AllowedUser, AppRole } from "./types";

const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export type SessionClaims = {
  sub: number;
  email: string;
  name: string;
  iat: number;
  exp: number;
  scope: SessionScope;
  role: AppRole;
  status: AccessStatus;
};

export async function issueSession(
  user: AllowedUser,
  secret: string,
): Promise<{ token: string; expiresAt: string; scope: SessionScope }> {
  const now = Math.floor(Date.now() / 1000);
  const claims: SessionClaims = {
    sub: user.id,
    email: user.email,
    name: user.displayName,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    scope: user.status === "approved" ? "full" : "limited",
    role: user.role,
    status: user.status,
  };
  const payload = base64UrlFromString(JSON.stringify(claims));
  const signature = await hmacSha256Base64Url(secret, payload);
  return {
    token: `${payload}.${signature}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
    scope: claims.scope,
  };
}

export async function verifySession(
  token: string,
  secret: string,
): Promise<SessionClaims | null> {
  const [payload, suppliedSignature, extra] = token.split(".");
  if (!payload || !suppliedSignature || extra) return null;

  const expected = await hmacSha256Base64Url(secret, payload);
  if (!constantTimeEqual(expected, suppliedSignature)) return null;

  try {
    const claims = JSON.parse(stringFromBase64Url(payload)) as Partial<SessionClaims>;
    if (
      typeof claims.sub !== "number" ||
      typeof claims.email !== "string" ||
      typeof claims.name !== "string" ||
      typeof claims.exp !== "number" ||
      typeof claims.iat !== "number" ||
      (claims.scope !== "full" && claims.scope !== "limited") ||
      (claims.role !== "admin" && claims.role !== "staff") ||
      (claims.status !== "pending" &&
        claims.status !== "approved" &&
        claims.status !== "denied" &&
        claims.status !== "removed") ||
      claims.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return claims as SessionClaims;
  } catch {
    return null;
  }
}

export function userFromClaims(claims: SessionClaims): AllowedUser {
  return {
    id: claims.sub,
    email: claims.email,
    displayName: claims.name,
    role: claims.role,
    active: true,
    status: claims.status,
    decisionReason: null,
  };
}
