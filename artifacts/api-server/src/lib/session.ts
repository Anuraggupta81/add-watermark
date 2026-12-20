import { createHmac, timingSafeEqual } from "node:crypto";
import type { AccessStatus, AllowedUser, AppRole } from "@workspace/db";
import type { SessionScope } from "./access";

const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export type SessionClaims = {
  sub: number;
  iat: number;
  exp: number;
  scope: SessionScope;
  role: AppRole;
  status: AccessStatus;
};

function getSecret(): string {
  const secret = process.env["SESSION_SECRET"];
  if (!secret) {
    throw new Error("SESSION_SECRET must be configured.");
  }
  return secret;
}

function signature(payload: string): string {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

export function issueSession(user: AllowedUser): {
  token: string;
  expiresAt: string;
  scope: SessionScope;
} {
  const now = Math.floor(Date.now() / 1000);
  const claims: SessionClaims = {
    sub: user.id,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    scope: user.status === "approved" ? "full" : "limited",
    role: user.role,
    status: user.status,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return {
    token: `${payload}.${signature(payload)}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
    scope: claims.scope,
  };
}

export function verifySession(token: string): SessionClaims | null {
  const [payload, suppliedSignature, extra] = token.split(".");
  if (!payload || !suppliedSignature || extra) return null;

  const expected = Buffer.from(signature(payload));
  const supplied = Buffer.from(suppliedSignature);
  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  ) {
    return null;
  }

  try {
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<SessionClaims>;
    if (
      typeof claims.sub !== "number" ||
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
