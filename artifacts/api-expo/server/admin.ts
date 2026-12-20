import { requireSession } from "./auth";
import { readConfig } from "./config";
import { ApiError } from "./http";
import { listUsers, findUserById } from "./store";
import type { AllowedUser } from "./types";

export function requiredSessionSecret(): string {
  const secret = readConfig().sessionSecret;
  if (!secret) throw new Error("SESSION_SECRET must be configured.");
  return secret;
}

export function adminSession(request: Request) {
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

// Approved, active admins. Used to keep at least one admin in place.
export async function approvedAdminCount(): Promise<number> {
  return (await listUsers({ role: "eq.admin", status: "eq.approved", active: "eq.true" })).length;
}

export { listUsers };
