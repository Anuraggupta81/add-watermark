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

// Stable numeric id for a Google account, derived from its email. Used as the
// session subject and as the owner id on batches.
export async function userIdFor(email: string): Promise<number> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  const hex = Array.from(new Uint8Array(digest).slice(0, 6), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return parseInt(hex, 16);
}
