// Data access over Cloudflare D1. Timestamps are stored as epoch milliseconds.
import { d1Query, ensureSchema } from "./d1";
import type {
  BatchItemRecord,
  BatchRecord,
  WatermarkSettingsRecord,
} from "./types";

type Row = Record<string, unknown>;

async function query<T = Row>(sql: string, params: unknown[] = []) {
  await ensureSchema();
  return d1Query<T>(sql, params);
}

function fromMillis(value: unknown): Date | null {
  return value === null || value === undefined ? null : new Date(Number(value));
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
