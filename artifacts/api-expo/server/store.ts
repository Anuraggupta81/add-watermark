// Accounts, admin audit and watermark settings, stored in Supabase.
import { insert, select, update, upsert } from "./supabase";
import type { AccessStatus, AllowedUser, AppRole, WatermarkSettingsRecord } from "./types";

type Row = Record<string, unknown>;

function userFromRow(row: Row): AllowedUser {
  return {
    id: Number(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    role: row.role as AppRole,
    active: row.active === true,
    status: row.status as AccessStatus,
    decisionReason: (row.decision_reason as string | null) ?? null,
    requestedAt: (row.requested_at as string | null) ?? null,
    decidedAt: (row.decided_at as string | null) ?? null,
  };
}

export async function findUserById(id: number): Promise<AllowedUser | null> {
  const rows = await select<Row>("allowed_users", new URLSearchParams({ id: `eq.${id}`, limit: "1" }));
  return rows[0] ? userFromRow(rows[0]) : null;
}

export async function findUserByEmail(email: string): Promise<AllowedUser | null> {
  const rows = await select<Row>(
    "allowed_users",
    new URLSearchParams({ email: `eq.${email.toLowerCase()}`, limit: "1" }),
  );
  return rows[0] ? userFromRow(rows[0]) : null;
}

export async function listUsers(filter: Record<string, string>): Promise<AllowedUser[]> {
  const query = new URLSearchParams({ ...filter, order: "requested_at.desc" });
  const rows = await select<Row>("allowed_users", query);
  return rows.map(userFromRow);
}

export async function createUser(values: {
  email: string;
  displayName: string;
  role: AppRole;
  status: AccessStatus;
}): Promise<AllowedUser> {
  const rows = await insert<Row>("allowed_users", {
    email: values.email.toLowerCase(),
    display_name: values.displayName,
    role: values.role,
    status: values.status,
    active: true,
  });
  return userFromRow(rows[0] as Row);
}

export async function updateUser(
  id: number,
  patch: {
    displayName?: string;
    role?: AppRole;
    active?: boolean;
    status?: AccessStatus;
    decidedAt?: string | null;
    decidedBy?: number | null;
    decisionReason?: string | null;
  },
): Promise<AllowedUser | null> {
  const body: Row = {};
  if (patch.displayName !== undefined) body.display_name = patch.displayName;
  if (patch.role !== undefined) body.role = patch.role;
  if (patch.active !== undefined) body.active = patch.active;
  if (patch.status !== undefined) body.status = patch.status;
  if (patch.decidedAt !== undefined) body.decided_at = patch.decidedAt;
  if (patch.decidedBy !== undefined) body.decided_by = patch.decidedBy;
  if (patch.decisionReason !== undefined) body.decision_reason = patch.decisionReason;
  const rows = await update<Row>("allowed_users", new URLSearchParams({ id: `eq.${id}` }), body);
  return rows[0] ? userFromRow(rows[0]) : null;
}

export async function insertAudit(values: {
  actorUserId: number;
  targetUserId: number;
  action: "approve" | "deny" | "remove" | "make_admin" | "remove_admin";
  reason: string | null;
}): Promise<void> {
  await insert<Row>("access_audit", {
    actor_user_id: values.actorUserId,
    target_user_id: values.targetUserId,
    action: values.action,
    reason: values.reason,
  });
}

function settingsFromRow(row: Row): WatermarkSettingsRecord {
  return {
    logoBase64: (row.logo_base64 as string | null) ?? null,
    logoMime: (row.logo_mime as string | null) ?? null,
    logoWidth: row.logo_width === null || row.logo_width === undefined ? null : Number(row.logo_width),
    logoHeight: row.logo_height === null || row.logo_height === undefined ? null : Number(row.logo_height),
    logoHasTransparency:
      row.logo_has_transparency === null || row.logo_has_transparency === undefined
        ? null
        : row.logo_has_transparency === true,
    opacity: Number(row.opacity),
    sizePct: Number(row.size_pct),
    spacing: Number(row.spacing),
    angleDeg: Number(row.angle_deg),
    updatedBy: row.updated_by === null || row.updated_by === undefined ? null : Number(row.updated_by),
    updatedAt: new Date(String(row.updated_at)),
    version: Number(row.version),
  };
}

export async function getWatermarkSettings(userId: number): Promise<WatermarkSettingsRecord | null> {
  const rows = await select<Row>("watermark_settings", new URLSearchParams({ user_id: `eq.${userId}`, limit: "1" }));
  return rows[0] ? settingsFromRow(rows[0]) : null;
}

export async function saveWatermarkSettings(userId: number, value: WatermarkSettingsRecord): Promise<WatermarkSettingsRecord> {
  const rows = await upsert<Row>(
    "watermark_settings",
    {
      user_id: userId,
      logo_base64: value.logoBase64,
      logo_mime: value.logoMime,
      logo_width: value.logoWidth,
      logo_height: value.logoHeight,
      logo_has_transparency: value.logoHasTransparency,
      opacity: value.opacity,
      size_pct: value.sizePct,
      spacing: value.spacing,
      angle_deg: value.angleDeg,
      updated_by: value.updatedBy,
      updated_at: value.updatedAt.toISOString(),
      version: value.version,
    },
    "user_id",
  );
  return settingsFromRow(rows[0] as Row);
}
