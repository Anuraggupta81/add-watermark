export type AppRole = "admin" | "staff";
export type AccessStatus = "pending" | "approved" | "denied" | "removed";

// A signed-in user, reconstructed from the session token. Users are not stored.
export type AllowedUser = {
  id: number;
  email: string;
  displayName: string;
  role: AppRole;
  active: boolean;
  status: AccessStatus;
  decisionReason: string | null;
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
