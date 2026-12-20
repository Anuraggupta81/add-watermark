import { requireSession, type Session } from "./auth";
import { readConfig } from "./config";
import { ApiError } from "./http";
import { findUserById, listUsers } from "./store";
import type { AllowedUser } from "./types";

export function requiredSessionSecret(): string {
  const secret = readConfig().sessionSecret;
  if (!secret) throw new Error("SESSION_SECRET must be configured.");
  return secret;
}

// Returns the admin session, or throws the error Response via the caller.
export async function adminSession(request: Request): Promise<Session | Response> {
  return requireSession(request, requiredSessionSecret(), "admin");
}

export function toAdminUser(user: AllowedUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.displayName,
    role: user.role,
    status: user.status,
    requestedAt: user.requestedAt,
    decidedAt: user.decidedAt,
    reason: user.decisionReason,
  };
}

export function parseUserId(id: string): number {
  const parsed = Number(id);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ApiError(400, "INVALID_USER_ID", "Choose a valid user.");
  }
  return parsed;
}

export async function requireUser(id: number): Promise<AllowedUser> {
  const user = await findUserById(id);
  if (!user) throw new ApiError(404, "USER_NOT_FOUND", "This user was not found.");
  return user;
}

export async function approvedAdminCount(): Promise<number> {
  return (await listUsers()).filter(
    (row) => row.role === "admin" && row.status === "approved" && row.active,
  ).length;
}
