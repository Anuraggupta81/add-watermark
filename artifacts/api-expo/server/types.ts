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

export type OAuthTransactionRecord = {
  stateHash: string;
  clientType: "mobile" | "web";
  appChallenge: string;
  googleNonceHash: string;
  googleCodeVerifier: string;
  expiresAt: Date;
};

export type LoginCodeRecord = {
  codeHash: string;
  userId: number;
  challenge: string;
  expiresAt: Date;
};

export type WatermarkSettingsRecord = {
  logoBase64: string | null;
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
