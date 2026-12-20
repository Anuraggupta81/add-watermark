// Data access over Cloudflare D1. Timestamps are stored as epoch milliseconds.
import { d1Query, ensureSchema } from "./d1";
import type {
  AccessAuditAction,
  AllowedUser,
  AppRole,
  AccessStatus,
  BatchItemRecord,
  BatchRecord,
  LoginCodeRecord,
  OAuthTransactionRecord,
  WatermarkSettingsRecord,
} from "./types";

type Row = Record<string, unknown>;

async function query<T = Row>(sql: string, params: unknown[] = []) {
  await ensureSchema();
  return d1Query<T>(sql, params);
}

function toMillis(value: Date | null): number | null {
  return value ? value.getTime() : null;
}

function fromMillis(value: unknown): Date | null {
  return value === null || value === undefined ? null : new Date(Number(value));
}

function userFromRow(row: Row): AllowedUser {
  return {
    id: Number(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    role: row.role as AppRole,
    active: Number(row.active) === 1,
    status: row.status as AccessStatus,
    requestedAt: fromMillis(row.requested_at) as Date,
    decidedAt: fromMillis(row.decided_at),
    decidedBy: row.decided_by === null ? null : Number(row.decided_by),
    decisionReason: (row.decision_reason as string | null) ?? null,
    createdAt: fromMillis(row.created_at) as Date,
  };
}

// ---- Users ----

export async function findUserById(id: number): Promise<AllowedUser | null> {
  const { rows } = await query(
    "SELECT * FROM allowed_users WHERE id = ? LIMIT 1",
    [id],
  );
  return rows[0] ? userFromRow(rows[0]) : null;
}

export async function findUserByEmail(
  email: string,
): Promise<AllowedUser | null> {
  const { rows } = await query(
    "SELECT * FROM allowed_users WHERE email = ? LIMIT 1",
    [email],
  );
  return rows[0] ? userFromRow(rows[0]) : null;
}

export async function listUsers(): Promise<AllowedUser[]> {
  const { rows } = await query("SELECT * FROM allowed_users ORDER BY id");
  return rows.map(userFromRow);
}

export async function insertUser(values: {
  email: string;
  displayName: string;
  role: AppRole;
  active?: boolean;
  status?: AccessStatus;
}): Promise<AllowedUser> {
  const now = Date.now();
  const { rows } = await query(
    `INSERT INTO allowed_users
      (email, display_name, role, active, status, requested_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO NOTHING
     RETURNING *`,
    [
      values.email,
      values.displayName,
      values.role,
      values.active === false ? 0 : 1,
      values.status ?? "approved",
      now,
      now,
    ],
  );
  if (rows[0]) return userFromRow(rows[0]);
  const existing = await findUserByEmail(values.email);
  if (!existing) throw new Error("User could not be created or loaded.");
  return existing;
}

export async function updateUser(
  id: number,
  patch: Partial<
    Pick<
      AllowedUser,
      | "displayName"
      | "role"
      | "active"
      | "status"
      | "decidedAt"
      | "decidedBy"
      | "decisionReason"
    >
  >,
): Promise<AllowedUser | null> {
  const columns: Record<string, unknown> = {};
  if (patch.displayName !== undefined) columns.display_name = patch.displayName;
  if (patch.role !== undefined) columns.role = patch.role;
  if (patch.active !== undefined) columns.active = patch.active ? 1 : 0;
  if (patch.status !== undefined) columns.status = patch.status;
  if (patch.decidedAt !== undefined)
    columns.decided_at = toMillis(patch.decidedAt);
  if (patch.decidedBy !== undefined) columns.decided_by = patch.decidedBy;
  if (patch.decisionReason !== undefined)
    columns.decision_reason = patch.decisionReason;
  const names = Object.keys(columns);
  if (names.length === 0) return findUserById(id);
  const assignments = names.map((name) => `${name} = ?`).join(", ");
  const { rows } = await query(
    `UPDATE allowed_users SET ${assignments} WHERE id = ? RETURNING *`,
    [...names.map((name) => columns[name]), id],
  );
  return rows[0] ? userFromRow(rows[0]) : null;
}

export async function insertAudit(values: {
  actorUserId: number;
  targetUserId: number;
  action: AccessAuditAction;
  reason: string | null;
}): Promise<void> {
  await query(
    `INSERT INTO access_audit (actor_user_id, target_user_id, action, reason, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      values.actorUserId,
      values.targetUserId,
      values.action,
      values.reason,
      Date.now(),
    ],
  );
}

// ---- OAuth transactions ----

export async function insertOAuthTransaction(
  values: OAuthTransactionRecord,
): Promise<void> {
  await query(
    `INSERT INTO oauth_transactions
      (state_hash, client_type, app_challenge, google_nonce_hash, google_code_verifier, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      values.stateHash,
      values.clientType,
      values.appChallenge,
      values.googleNonceHash,
      values.googleCodeVerifier,
      values.expiresAt.getTime(),
      Date.now(),
    ],
  );
}

// Atomically removes and returns the transaction, so a state value works once.
export async function consumeOAuthTransaction(
  stateHash: string,
): Promise<OAuthTransactionRecord | null> {
  const { rows } = await query(
    "DELETE FROM oauth_transactions WHERE state_hash = ? RETURNING *",
    [stateHash],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    stateHash: String(row.state_hash),
    clientType: row.client_type as "mobile" | "web",
    appChallenge: String(row.app_challenge),
    googleNonceHash: String(row.google_nonce_hash),
    googleCodeVerifier: String(row.google_code_verifier),
    expiresAt: fromMillis(row.expires_at) as Date,
  };
}

// ---- Login codes ----

export async function findLoginCode(
  codeHash: string,
): Promise<LoginCodeRecord | null> {
  const { rows } = await query(
    "SELECT code_hash, user_id, challenge, expires_at FROM login_codes WHERE code_hash = ? LIMIT 1",
    [codeHash],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    codeHash: String(row.code_hash),
    userId: Number(row.user_id),
    challenge: String(row.challenge),
    expiresAt: fromMillis(row.expires_at) as Date,
  };
}

// Atomically removes the code if it is still unexpired.
export async function consumeLoginCode(
  codeHash: string,
  now: Date,
): Promise<LoginCodeRecord | null> {
  const { rows } = await query(
    "DELETE FROM login_codes WHERE code_hash = ? AND expires_at > ? RETURNING *",
    [codeHash, now.getTime()],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    codeHash: String(row.code_hash),
    userId: Number(row.user_id),
    challenge: String(row.challenge),
    expiresAt: fromMillis(row.expires_at) as Date,
  };
}

export async function insertLoginCode(values: LoginCodeRecord): Promise<void> {
  await query(
    `INSERT INTO login_codes (code_hash, user_id, challenge, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      values.codeHash,
      values.userId,
      values.challenge,
      values.expiresAt.getTime(),
      Date.now(),
    ],
  );
}

export async function purgeExpired(now: Date): Promise<void> {
  await query("DELETE FROM oauth_transactions WHERE expires_at < ?", [
    now.getTime(),
  ]);
  await query("DELETE FROM login_codes WHERE expires_at < ?", [now.getTime()]);
}

// ---- Watermark settings (singleton) ----

function settingsFromRow(row: Row): WatermarkSettingsRecord {
  return {
    logoBase64: (row.logo_base64 as string | null) ?? null,
    logoMime: (row.logo_mime as string | null) ?? null,
    logoWidth: row.logo_width === null ? null : Number(row.logo_width),
    logoHeight: row.logo_height === null ? null : Number(row.logo_height),
    logoHasTransparency:
      row.logo_has_transparency === null
        ? null
        : Number(row.logo_has_transparency) === 1,
    opacity: Number(row.opacity),
    sizePct: Number(row.size_pct),
    spacing: Number(row.spacing),
    angleDeg: Number(row.angle_deg),
    updatedBy: row.updated_by === null ? null : Number(row.updated_by),
    updatedAt: fromMillis(row.updated_at) as Date,
    version: Number(row.version),
  };
}

export async function getWatermarkSettings(): Promise<WatermarkSettingsRecord | null> {
  const { rows } = await query(
    "SELECT * FROM watermark_settings WHERE id = 1 LIMIT 1",
  );
  return rows[0] ? settingsFromRow(rows[0]) : null;
}

export async function saveWatermarkSettings(
  value: WatermarkSettingsRecord,
): Promise<WatermarkSettingsRecord> {
  const { rows } = await query(
    `INSERT INTO watermark_settings
      (id, logo_base64, logo_mime, logo_width, logo_height, logo_has_transparency,
       opacity, size_pct, spacing, angle_deg, updated_by, updated_at, version)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       logo_base64 = excluded.logo_base64,
       logo_mime = excluded.logo_mime,
       logo_width = excluded.logo_width,
       logo_height = excluded.logo_height,
       logo_has_transparency = excluded.logo_has_transparency,
       opacity = excluded.opacity,
       size_pct = excluded.size_pct,
       spacing = excluded.spacing,
       angle_deg = excluded.angle_deg,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at,
       version = excluded.version
     RETURNING *`,
    [
      value.logoBase64,
      value.logoMime,
      value.logoWidth,
      value.logoHeight,
      value.logoHasTransparency === null ? null : value.logoHasTransparency ? 1 : 0,
      value.opacity,
      value.sizePct,
      value.spacing,
      value.angleDeg,
      value.updatedBy,
      value.updatedAt.getTime(),
      value.version,
    ],
  );
  return settingsFromRow(rows[0] as Row);
}

// ---- Batches ----

function batchFromRow(row: Row): BatchRecord {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    startedAt: fromMillis(row.started_at) as Date,
    finishedAt: fromMillis(row.finished_at) as Date,
    photoCount: Number(row.photo_count),
    successCount: Number(row.success_count),
    failedCount: Number(row.failed_count),
    folder: String(row.folder),
    settingsVersion: Number(row.settings_version),
  };
}

function itemFromRow(row: Row): BatchItemRecord {
  return {
    id: Number(row.id),
    batchId: Number(row.batch_id),
    originalName: String(row.original_name),
    outputName: String(row.output_name),
    status: row.status as "saved" | "failed",
    errorMessage: (row.error_message as string | null) ?? null,
  };
}

export async function listBatches(userId?: number): Promise<BatchRecord[]> {
  const { rows } =
    userId === undefined
      ? await query("SELECT * FROM batches ORDER BY started_at DESC")
      : await query(
          "SELECT * FROM batches WHERE user_id = ? ORDER BY started_at DESC",
          [userId],
        );
  return rows.map(batchFromRow);
}

export async function listBatchItems(
  batchIds: number[],
): Promise<BatchItemRecord[]> {
  if (batchIds.length === 0) return [];
  const placeholders = batchIds.map(() => "?").join(", ");
  const { rows } = await query(
    `SELECT * FROM batch_items WHERE batch_id IN (${placeholders}) ORDER BY id`,
    batchIds,
  );
  return rows.map(itemFromRow);
}

export async function insertBatch(
  values: Omit<BatchRecord, "id">,
  items: Omit<BatchItemRecord, "id" | "batchId">[],
): Promise<{ batch: BatchRecord; items: BatchItemRecord[] }> {
  const { rows } = await query(
    `INSERT INTO batches
      (user_id, started_at, finished_at, photo_count, success_count, failed_count, folder, settings_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING *`,
    [
      values.userId,
      values.startedAt.getTime(),
      values.finishedAt.getTime(),
      values.photoCount,
      values.successCount,
      values.failedCount,
      values.folder,
      values.settingsVersion,
    ],
  );
  const batch = batchFromRow(rows[0] as Row);

  // D1's REST API runs one statement per request, so the items are inserted
  // separately. If that fails, the batch row is removed to avoid a partial batch.
  try {
    const created: BatchItemRecord[] = [];
    for (const item of items) {
      const inserted = await query(
        `INSERT INTO batch_items (batch_id, original_name, output_name, status, error_message)
         VALUES (?, ?, ?, ?, ?) RETURNING *`,
        [
          batch.id,
          item.originalName,
          item.outputName,
          item.status,
          item.errorMessage,
        ],
      );
      created.push(itemFromRow(inserted.rows[0] as Row));
    }
    return { batch, items: created };
  } catch (error) {
    await query("DELETE FROM batches WHERE id = ?", [batch.id]);
    throw error;
  }
}
