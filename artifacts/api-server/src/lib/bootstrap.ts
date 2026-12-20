import { logger } from "./logger";
import { hasValidAdminEmails, normalizeAdminEmails } from "./oauth-policy";
import { findUserByEmail, insertUser, updateUser } from "./store";

export async function seedInitialAdmin(): Promise<void> {
  const adminEmails = [...normalizeAdminEmails(process.env["ADMIN_EMAILS"])];
  if (adminEmails.length === 0) {
    logger.warn(
      "ADMIN_EMAILS is not configured; initial admin seeding is deferred",
    );
    return;
  }
  if (!hasValidAdminEmails(process.env["ADMIN_EMAILS"])) {
    throw new Error("ADMIN_EMAILS must contain valid email addresses.");
  }

  for (const email of adminEmails) {
    const displayName = email.split("@")[0] ?? "Admin";
    const adminPatch = {
      role: "admin" as const,
      displayName,
      active: true,
      status: "approved" as const,
      decidedAt: null,
      decidedBy: null,
      decisionReason: null,
    };
    const existing = findUserByEmail(email);
    if (existing) {
      updateUser(existing.id, adminPatch);
    } else {
      insertUser({ email, ...adminPatch });
    }
  }
  logger.info("Configured admin accounts seeded");
}
