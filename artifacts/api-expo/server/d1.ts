// Cloudflare D1 access through its REST API, so it works from any runtime
// without a binding. Requires CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID
// and CLOUDFLARE_API_TOKEN (a token with D1 edit permission). CLOUDFLARE_API_BASE
// can point at a local D1-compatible server for testing.

type D1Response = {
  success: boolean;
  errors?: { message: string }[];
  result?: { results: Record<string, unknown>[]; meta: { changes?: number } }[];
};

const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS watermark_settings (
    id INTEGER PRIMARY KEY,
    logo_base64 TEXT,
    logo_mime TEXT,
    logo_width INTEGER,
    logo_height INTEGER,
    logo_has_transparency INTEGER,
    opacity INTEGER NOT NULL,
    size_pct INTEGER NOT NULL,
    spacing INTEGER NOT NULL,
    angle_deg INTEGER NOT NULL,
    updated_by INTEGER,
    updated_at INTEGER NOT NULL,
    version INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER NOT NULL,
    photo_count INTEGER NOT NULL,
    success_count INTEGER NOT NULL,
    failed_count INTEGER NOT NULL,
    folder TEXT NOT NULL,
    settings_version INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS batch_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id INTEGER NOT NULL,
    original_name TEXT NOT NULL,
    output_name TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT
  )`,
];

// True when the D1 database is configured, so storage-backed routes can run.
export function storageConfigured(): boolean {
  return ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_D1_DATABASE_ID", "CLOUDFLARE_API_TOKEN"].every(
    (name) => !!process.env[name]?.trim(),
  );
}

let schemaReady: Promise<void> | null = null;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

export async function d1Query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<{ rows: T[]; changes: number }> {
  const accountId = requiredEnv("CLOUDFLARE_ACCOUNT_ID");
  const databaseId = requiredEnv("CLOUDFLARE_D1_DATABASE_ID");
  const token = requiredEnv("CLOUDFLARE_API_TOKEN");
  const base = process.env["CLOUDFLARE_API_BASE"]?.trim() || "https://api.cloudflare.com";
  const response = await fetch(
    `${base}/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
    },
  );
  const body = (await response.json()) as D1Response;
  if (!response.ok || !body.success || !body.result) {
    throw new Error(
      `D1 query failed: ${body.errors?.[0]?.message ?? response.status}`,
    );
  }
  const result = body.result[0];
  return {
    rows: (result?.results ?? []) as T[],
    changes: result?.meta.changes ?? 0,
  };
}

// Creates tables once per worker instance. Statements are idempotent.
export function ensureSchema(): Promise<void> {
  schemaReady ??= (async () => {
    for (const statement of SCHEMA) {
      await d1Query(statement);
    }
  })().catch((error: unknown) => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}
