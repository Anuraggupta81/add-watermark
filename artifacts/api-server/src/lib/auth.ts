import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { allowedUsers, db, type AllowedUser } from "@workspace/db";
import { accessSnapshotMatches, canAccessRoute, canAdminister } from "./access";
import { verifySession, type SessionClaims } from "./session";

export type AuthenticatedRequest = Request & {
  authClaims?: SessionClaims;
  authUser?: AllowedUser;
};

type AuthenticatedSession = {
  claims: SessionClaims;
  user: AllowedUser;
};

function apiError(
  res: Response,
  status: number,
  error: string,
  code: string,
): void {
  res.status(status).json({ error, code });
}

async function resolveSession(
  req: Request,
  res: Response,
): Promise<AuthenticatedSession | null> {
  const authorization = req.header("authorization");
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";
  const claims = token ? verifySession(token) : null;
  if (!claims) {
    apiError(
      res,
      401,
      "Your session has expired. Sign in again.",
      "SESSION_INVALID",
    );
    return null;
  }

  const [user] = await db
    .select()
    .from(allowedUsers)
    .where(eq(allowedUsers.id, claims.sub))
    .limit(1);
  if (!user || !user.active || user.status === "removed") {
    apiError(
      res,
      401,
      "Access to this account was removed. Sign in again.",
      "SESSION_REVOKED",
    );
    return null;
  }

  if (
    claims.scope === "full" &&
    !accessSnapshotMatches(claims.role, claims.status, user.role, user.status)
  ) {
    apiError(
      res,
      401,
      "Your access changed. Sign in again to continue.",
      "SESSION_REVOKED",
    );
    return null;
  }

  return { claims, user };
}

function setSession(req: Request, session: AuthenticatedSession): void {
  const authenticated = req as AuthenticatedRequest;
  authenticated.authClaims = session.claims;
  authenticated.authUser = session.user;
}

export function currentUser(req: Request): AllowedUser {
  const user = (req as AuthenticatedRequest).authUser;
  if (!user) throw new Error("Authenticated request is missing its user.");
  return user;
}

export async function tokenRequired(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = await resolveSession(req, res);
    if (!session) return;
    if (
      !canAccessRoute(
        session.claims.scope,
        session.user.status,
        session.user.active,
        "me",
      )
    ) {
      apiError(
        res,
        401,
        "Your session is no longer valid. Sign in again.",
        "SESSION_REVOKED",
      );
      return;
    }
    setSession(req, session);
    next();
  } catch (error) {
    next(error);
  }
}

export async function approvedRequired(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = await resolveSession(req, res);
    if (!session) return;
    if (
      !canAccessRoute(
        session.claims.scope,
        session.user.status,
        session.user.active,
        "protected",
      )
    ) {
      apiError(
        res,
        401,
        "Your access changed. Sign in again to continue.",
        "ACCESS_REVOKED",
      );
      return;
    }
    setSession(req, session);
    next();
  } catch (error) {
    next(error);
  }
}

export function adminRequired(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const user = (req as AuthenticatedRequest).authUser;
  if (!user || !canAdminister(user.role, user.status, user.active)) {
    apiError(
      res,
      403,
      "Admin access is required for this action.",
      "ADMIN_REQUIRED",
    );
    return;
  }
  next();
}
