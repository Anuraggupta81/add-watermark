import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export type AppRole = "admin" | "staff";
export type AccessStatus = "pending" | "approved" | "denied" | "removed";
export type AccessAuditAction =
  "approve" | "deny" | "remove" | "make_admin" | "remove_admin";

export const allowedUsers = pgTable(
  "allowed_users",
  {
    id: serial("id").primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    displayName: text("display_name").notNull(),
    role: varchar("role", { length: 12 }).$type<AppRole>().notNull(),
    active: boolean("active").notNull().default(true),
    status: varchar("status", { length: 12 })
      .$type<AccessStatus>()
      .notNull()
      .default("approved"),
    requestedAt: timestamp("requested_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: integer("decided_by").references(
      (): AnyPgColumn => allowedUsers.id,
    ),
    decisionReason: text("decision_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("allowed_users_email_unique").on(table.email),
    check(
      "allowed_users_email_lowercase",
      sql`${table.email} = lower(${table.email})`,
    ),
    check(
      "allowed_users_status_valid",
      sql`${table.status} in ('pending', 'approved', 'denied', 'removed')`,
    ),
  ],
);

export const accessAudit = pgTable(
  "access_audit",
  {
    id: serial("id").primaryKey(),
    actorUserId: integer("actor_user_id")
      .notNull()
      .references(() => allowedUsers.id),
    targetUserId: integer("target_user_id")
      .notNull()
      .references(() => allowedUsers.id),
    action: varchar("action", { length: 16 })
      .$type<AccessAuditAction>()
      .notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("access_audit_target_created_idx").on(
      table.targetUserId,
      table.createdAt,
    ),
    check(
      "access_audit_action_valid",
      sql`${table.action} in ('approve', 'deny', 'remove', 'make_admin', 'remove_admin')`,
    ),
  ],
);

export const oauthTransactions = pgTable(
  "oauth_transactions",
  {
    id: serial("id").primaryKey(),
    stateHash: varchar("state_hash", { length: 64 }).notNull(),
    clientType: varchar("client_type", { length: 10 })
      .$type<"mobile" | "web">()
      .notNull()
      .default("mobile"),
    appChallenge: varchar("app_challenge", { length: 43 }).notNull(),
    googleNonceHash: varchar("google_nonce_hash", { length: 64 }).notNull(),
    googleCodeVerifier: varchar("google_code_verifier", {
      length: 128,
    }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_transactions_state_hash_unique").on(table.stateHash),
    index("oauth_transactions_expires_at_idx").on(table.expiresAt),
  ],
);

export const loginCodes = pgTable(
  "login_codes",
  {
    id: serial("id").primaryKey(),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => allowedUsers.id, { onDelete: "cascade" }),
    challenge: varchar("challenge", { length: 43 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("login_codes_code_hash_unique").on(table.codeHash),
    index("login_codes_expires_at_idx").on(table.expiresAt),
  ],
);

export const watermarkSettings = pgTable(
  "watermark_settings",
  {
    id: integer("id").primaryKey().default(1),
    logoImage: bytea("logo_image"),
    logoMime: varchar("logo_mime", { length: 32 }),
    logoWidth: integer("logo_width"),
    logoHeight: integer("logo_height"),
    logoHasTransparency: boolean("logo_has_transparency"),
    opacity: integer("opacity").notNull().default(25),
    sizePct: integer("size_pct").notNull().default(15),
    spacing: integer("spacing").notNull().default(100),
    angleDeg: integer("angle_deg").notNull().default(30),
    updatedBy: integer("updated_by").references(() => allowedUsers.id),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    check("watermark_settings_singleton", sql`${table.id} = 1`),
    check(
      "watermark_settings_opacity_range",
      sql`${table.opacity} between 5 and 80`,
    ),
    check(
      "watermark_settings_size_range",
      sql`${table.sizePct} between 5 and 50`,
    ),
    check(
      "watermark_settings_spacing_range",
      sql`${table.spacing} between 25 and 300`,
    ),
    check(
      "watermark_settings_angle_range",
      sql`${table.angleDeg} between -90 and 90`,
    ),
  ],
);

export const batches = pgTable(
  "batches",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => allowedUsers.id),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    photoCount: integer("photo_count").notNull(),
    successCount: integer("success_count").notNull(),
    failedCount: integer("failed_count").notNull(),
    folder: text("folder").notNull(),
    settingsVersion: integer("settings_version").notNull(),
  },
  (table) => [
    index("batches_user_started_idx").on(table.userId, table.startedAt),
    check(
      "batches_photo_count_range",
      sql`${table.photoCount} between 1 and 10`,
    ),
    check(
      "batches_result_counts_match",
      sql`${table.successCount} + ${table.failedCount} = ${table.photoCount}`,
    ),
  ],
);

export const batchItems = pgTable(
  "batch_items",
  {
    id: serial("id").primaryKey(),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "cascade" }),
    originalName: varchar("original_name", { length: 255 }).notNull(),
    outputName: varchar("output_name", { length: 255 }).notNull(),
    status: varchar("status", { length: 12 })
      .$type<"saved" | "failed">()
      .notNull(),
    errorMessage: varchar("error_message", { length: 500 }),
  },
  (table) => [
    check(
      "batch_items_status_valid",
      sql`${table.status} in ('saved', 'failed')`,
    ),
  ],
);

export type AllowedUser = typeof allowedUsers.$inferSelect;
export type Batch = typeof batches.$inferSelect;
