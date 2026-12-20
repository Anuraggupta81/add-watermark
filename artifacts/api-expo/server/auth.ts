import { canAccessRoute, canAdminister } from "./access";
import { apiError } from "./http";
import { userFromClaims, verifySession, type SessionClaims } from "./session";
import type { AllowedUser } from "./types";

export type Session = { claims: SessionClaims; user: AllowedUser };

// Mirrors the Express middlewares: "me" = tokenRequired, "approved" =
// approvedRequired, "admin" = approvedRequired + adminRequired. Sessions carry
// the role, so no database lookup is needed.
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

  const user = userFromClaims(claims);
  if (level === "me") {
    if (!canAccessRoute(claims.scope, user.status, user.active, "me")) {
      return apiError(401, "Your session is no longer valid. Sign in again.", "SESSION_REVOKED");
    }
  } else if (!canAccessRoute(claims.scope, user.status, user.active, "protected")) {
    return apiError(401, "Your access changed. Sign in again to continue.", "ACCESS_REVOKED");
  }

  if (level === "admin" && !canAdminister(user.role, user.status, user.active)) {
    return apiError(403, "Admin access is required for this action.", "ADMIN_REQUIRED");
  }
  return { claims, user };
}
