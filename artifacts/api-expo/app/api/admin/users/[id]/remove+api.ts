import { canRemoveOrDemoteAdmin } from "../../../../../server/access";
import { adminSession, approvedAdminCount, parseUserId, requireUser, toAdminUser } from "../../../../../server/admin";
import { ApiError, handle } from "../../../../../server/http";
import { insertAudit, updateUser } from "../../../../../server/store";

// Soft delete: the account record is kept, marked removed and inactive.
export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const userId = parseUserId(id);
    const target = await requireUser(userId);
    if (target.status !== "approved" || !target.active) {
      throw new ApiError(409, "USER_NOT_APPROVED", "Only approved users can be removed.");
    }
    if (!canRemoveOrDemoteAdmin(target.role, target.status, await approvedAdminCount())) {
      throw new ApiError(409, "LAST_ADMIN_REQUIRED", "This is the last admin. Make another approved user an admin before removing this account.");
    }
    const user = await updateUser(userId, {
      status: "removed",
      active: false,
      decidedAt: new Date().toISOString(),
      decidedBy: session.user.id,
      decisionReason: null,
    });
    if (!user) throw new Error("Removed user update returned no row.");
    await insertAudit({ actorUserId: session.user.id, targetUserId: userId, action: "remove", reason: null });
    return Response.json(toAdminUser(user));
  });
}
