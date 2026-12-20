import type { AccessStatus, AppRole } from "@workspace/db";

export type SessionScope = "full" | "limited";

export function canAccessRoute(
  scope: SessionScope,
  status: AccessStatus,
  active: boolean,
  route: "me" | "protected",
): boolean {
  if (!active || status === "removed") return false;
  if (route === "me") return true;
  return scope === "full" && status === "approved";
}

export function accessSnapshotMatches(
  claimRole: AppRole,
  claimStatus: AccessStatus,
  userRole: AppRole,
  userStatus: AccessStatus,
): boolean {
  return claimRole === userRole && claimStatus === userStatus;
}

export function canAdminister(
  role: AppRole,
  status: AccessStatus,
  active: boolean,
): boolean {
  return role === "admin" && status === "approved" && active;
}

export function canEditSettings(role: AppRole): boolean {
  return role === "admin";
}

export function canViewBatch(
  role: AppRole,
  signedInUserId: number,
  batchUserId: number,
): boolean {
  return role === "admin" || signedInUserId === batchUserId;
}

export function canRemoveOrDemoteAdmin(
  targetRole: AppRole,
  targetStatus: AccessStatus,
  approvedAdminCount: number,
): boolean {
  return !(
    targetRole === "admin" &&
    targetStatus === "approved" &&
    approvedAdminCount <= 1
  );
}
