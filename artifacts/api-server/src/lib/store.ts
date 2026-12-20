// In-memory data store. Replaces the PostgreSQL tables for local development.
// All data is lost when the API process restarts.

export type AppRole = "admin" | "staff";
export type AccessStatus = "pending" | "approved" | "denied" | "removed";
export type AccessAuditAction =
  | "approve"
  | "deny"
  | "remove"
  | "make_admin"
  | "remove_admin";

export type AllowedUser = {
  id: number;
  email: string;
  displayName: string;
  role: AppRole;
  active: boolean;
  status: AccessStatus;
  requestedAt: Date;
  decidedAt: Date | null;
  decidedBy: number | null;
  decisionReason: string | null;
  createdAt: Date;
};

export type AccessAuditRecord = {
  id: number;
  actorUserId: number;
  targetUserId: number;
  action: AccessAuditAction;
  reason: string | null;
  createdAt: Date;
};

export type OAuthTransactionRecord = {
  id: number;
  stateHash: string;
  clientType: "mobile" | "web";
  appChallenge: string;
  googleNonceHash: string;
  googleCodeVerifier: string;
  expiresAt: Date;
  createdAt: Date;
};

export type LoginCodeRow = {
  id: number;
  codeHash: string;
  userId: number;
  challenge: string;
  expiresAt: Date;
  createdAt: Date;
};

export type WatermarkSettingsRecord = {
  logoImage: Buffer | null;
  logoMime: string | null;
  logoWidth: number | null;
  logoHeight: number | null;
  logoHasTransparency: boolean | null;
  opacity: number;
  sizePct: number;
  spacing: number;
  angleDeg: number;
  updatedBy: number | null;
  updatedAt: Date;
  version: number;
};

export type BatchRecord = {
  id: number;
  userId: number;
  startedAt: Date;
  finishedAt: Date;
  photoCount: number;
  successCount: number;
  failedCount: number;
  folder: string;
  settingsVersion: number;
};

export type BatchItemRecord = {
  id: number;
  batchId: number;
  originalName: string;
  outputName: string;
  status: "saved" | "failed";
  errorMessage: string | null;
};

let nextId = 1;
function allocateId(): number {
  return nextId++;
}

const users = new Map<number, AllowedUser>();
const auditLog: AccessAuditRecord[] = [];
const oauthTransactions = new Map<string, OAuthTransactionRecord>();
const loginCodes = new Map<string, LoginCodeRow>();
let watermarkSettings: WatermarkSettingsRecord | null = null;
const batches: BatchRecord[] = [];
const batchItems: BatchItemRecord[] = [];

// ---- Users ----

export function findUserById(id: number): AllowedUser | null {
  return users.get(id) ?? null;
}

export function findUserByEmail(email: string): AllowedUser | null {
  for (const user of users.values()) {
    if (user.email === email) return user;
  }
  return null;
}

export function listUsers(): AllowedUser[] {
  return [...users.values()];
}

export function insertUser(
  values: Partial<AllowedUser> & Pick<AllowedUser, "email" | "displayName" | "role">,
): AllowedUser {
  const now = new Date();
  const user: AllowedUser = {
    id: allocateId(),
    active: true,
    status: "approved",
    requestedAt: now,
    decidedAt: null,
    decidedBy: null,
    decisionReason: null,
    createdAt: now,
    ...values,
  };
  users.set(user.id, user);
  return user;
}

export function updateUser(
  id: number,
  patch: Partial<AllowedUser>,
): AllowedUser | null {
  const current = users.get(id);
  if (!current) return null;
  const updated = { ...current, ...patch };
  users.set(id, updated);
  return updated;
}

export function insertAudit(
  values: Omit<AccessAuditRecord, "id" | "createdAt">,
): void {
  auditLog.push({ ...values, id: allocateId(), createdAt: new Date() });
}

// ---- OAuth transactions ----

export function getOAuthTransaction(
  stateHash: string,
): OAuthTransactionRecord | null {
  return oauthTransactions.get(stateHash) ?? null;
}

export function deleteOAuthTransaction(stateHash: string): void {
  oauthTransactions.delete(stateHash);
}

export function insertOAuthTransaction(
  values: Omit<OAuthTransactionRecord, "id" | "createdAt">,
): void {
  oauthTransactions.set(values.stateHash, {
    ...values,
    id: allocateId(),
    createdAt: new Date(),
  });
}

// ---- Login codes ----

export function getLoginCode(codeHash: string): LoginCodeRow | null {
  return loginCodes.get(codeHash) ?? null;
}

export function deleteLoginCode(codeHash: string): LoginCodeRow | null {
  const row = loginCodes.get(codeHash) ?? null;
  loginCodes.delete(codeHash);
  return row;
}

export function insertLoginCode(
  values: Omit<LoginCodeRow, "id" | "createdAt">,
): void {
  loginCodes.set(values.codeHash, {
    ...values,
    id: allocateId(),
    createdAt: new Date(),
  });
}

export function purgeExpired(now: Date): void {
  for (const [key, row] of oauthTransactions) {
    if (row.expiresAt.getTime() < now.getTime()) oauthTransactions.delete(key);
  }
  for (const [key, row] of loginCodes) {
    if (row.expiresAt.getTime() < now.getTime()) loginCodes.delete(key);
  }
}

// ---- Watermark settings (singleton) ----

export function getWatermarkSettings(): WatermarkSettingsRecord | null {
  return watermarkSettings;
}

export function setWatermarkSettings(
  value: WatermarkSettingsRecord,
): WatermarkSettingsRecord {
  watermarkSettings = value;
  return value;
}

// ---- Batches ----

export function insertBatch(
  values: Omit<BatchRecord, "id">,
  items: Omit<BatchItemRecord, "id" | "batchId">[],
): { batch: BatchRecord; items: BatchItemRecord[] } {
  const batch: BatchRecord = { ...values, id: allocateId() };
  batches.push(batch);
  const created = items.map((item) => {
    const row: BatchItemRecord = { ...item, id: allocateId(), batchId: batch.id };
    batchItems.push(row);
    return row;
  });
  return { batch, items: created };
}

export function listBatches(): BatchRecord[] {
  return [...batches];
}

export function listBatchItems(batchIds: number[]): BatchItemRecord[] {
  const ids = new Set(batchIds);
  return batchItems.filter((item) => ids.has(item.batchId));
}
