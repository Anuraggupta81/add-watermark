export type AppRole = "admin" | "staff";
export type AccessStatus = "pending" | "approved" | "denied" | "removed";

// An account, as stored in Supabase (allowed_users).
export type AllowedUser = {
  id: number;
  email: string;
  displayName: string;
  role: AppRole;
  active: boolean;
  status: AccessStatus;
  decisionReason: string | null;
  requestedAt: string | null;
  decidedAt: string | null;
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

export type AccessAuditAction = "approve" | "deny" | "remove" | "make_admin" | "remove_admin";
