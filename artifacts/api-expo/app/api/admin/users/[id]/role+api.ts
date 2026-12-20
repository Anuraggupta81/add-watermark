import { UpdateUserRoleBody } from "@workspace/api-zod";
import {
  adminSession,
  approvedAdminCount,
  parseUserId,
  requireUser,
  toAdminUser,
} from "../../../../../server/admin";
import { canRemoveOrDemoteAdmin } from "../../../../../server/access";
import { ApiError, handle, readJson } from "../../../../../server/http";
import { insertAudit, updateUser } from "../../../../../server/store";
import type { AccessAuditAction } from "../../../../../server/types";

export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const userId = parseUserId(id);
    const { role } = UpdateUserRoleBody.parse(await readJson(request));
    const target = await requireUser(userId);
    if (target.status !== "approved" || !target.active) {
      throw new ApiError(409, "USER_NOT_APPROVED", "Only approved users can change roles.");
    }
    if (target.role === role) {
      throw new ApiError(409, "ROLE_UNCHANGED", "This user already has that role.");
    }
    if (
      role === "staff" &&
      !canRemoveOrDemoteAdmin(target.role, target.status, await approvedAdminCount())
    ) {
      throw new ApiError(
        409,
        "LAST_ADMIN_REQUIRED",
        "This is the last admin. Make another approved user an admin before removing this role.",
      );
    }
    const user = await updateUser(userId, { role });
    if (!user) throw new Error("Role update returned no row.");
    const action: AccessAuditAction = role === "admin" ? "make_admin" : "remove_admin";
    await insertAudit({
      actorUserId: session.user.id,
      targetUserId: userId,
      action,
      reason: null,
    });
    return Response.json(toAdminUser(user));
  });
}
