import { apiError } from "./http";
import { findUserById } from "./store";
import { verifySession, type SessionClaims } from "./session";
import type { AllowedUser } from "./types";

export type Session = { claims: SessionClaims; user: AllowedUser };

// Levels:
//   "me"       – any active account that is not removed (pending and denied included)
//   "approved" – approved and active
//   "admin"    – approved, active and role admin
// The account's status and role are read from Supabase on every request, so a
// removal or a role change applies at once. The token only identifies the account.
export async function requireSession(
  request: Request,
  secret: string,
  level: "me" | "approved" | "admin",
): Promise<Session | Response> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  const claims = token ? await verifySession(token, secret) : null;
  if (!claims) {
    return apiError(401, "Your session has expired. Sign in again.", "SESSION_INVALID");
  }

  const user = await findUserById(claims.sub);
  if (!user || !user.active || user.status === "removed") {
    return apiError(401, "Access to this account was removed. Sign in again.", "SESSION_REVOKED");
  }
  if (level !== "me" && user.status !== "approved") {
    return apiError(401, "Your access changed. Sign in again to continue.", "ACCESS_REVOKED");
  }
  if (level === "admin" && user.role !== "admin") {
    return apiError(403, "Admin access is required for this action.", "ADMIN_REQUIRED");
  }
  return { claims, user };
}
