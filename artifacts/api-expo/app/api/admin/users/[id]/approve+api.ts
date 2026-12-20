import { adminSession, parseUserId, requireUser, toAdminUser } from "../../../../../server/admin";
import { ApiError, handle } from "../../../../../server/http";
import { insertAudit, updateUser } from "../../../../../server/store";

export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const userId = parseUserId(id);
    const target = await requireUser(userId);
    if (target.status !== "pending" && target.status !== "denied") {
      throw new ApiError(409, "REQUEST_NOT_PENDING", "This request is no longer pending.");
    }
    const user = await updateUser(userId, {
      status: "approved",
      active: true,
      decidedAt: new Date().toISOString(),
      decidedBy: session.user.id,
      decisionReason: null,
    });
    if (!user) throw new Error("Approved user update returned no row.");
    await insertAudit({ actorUserId: session.user.id, targetUserId: userId, action: "approve", reason: null });
    return Response.json(toAdminUser(user));
  });
}
