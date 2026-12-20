import { sql } from "drizzle-orm";
import { db, allowedUsers } from "@workspace/db";
import { logger } from "./logger";
import { hasValidAdminEmails, normalizeAdminEmails } from "./oauth-policy";

export async function seedInitialAdmin(): Promise<void> {
  await db.execute(sql`
    UPDATE allowed_users
    SET role = 'admin', status = 'approved', active = true
    WHERE role = 'owner'
  `);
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
    await db
      .insert(allowedUsers)
      .values({
        email,
        displayName,
        role: "admin",
        active: true,
        status: "approved",
      })
      .onConflictDoUpdate({
        target: allowedUsers.email,
        set: {
          role: "admin",
          displayName,
          active: true,
          status: "approved",
          decidedAt: null,
          decidedBy: null,
          decisionReason: null,
        },
      });
  }
  logger.info("Configured admin accounts seeded");
}
