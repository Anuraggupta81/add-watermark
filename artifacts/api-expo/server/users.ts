import type { AppUser } from "@workspace/api-zod";
import type { AllowedUser } from "./types";

export function toAppUser(user: AllowedUser): AppUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    reason: user.decisionReason,
  };
}
