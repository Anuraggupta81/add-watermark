import { DenyAccessRequestBody } from "@workspace/api-zod";
import {
  adminSession,
  parseUserId,
  requireUser,
  toAdminUser,
} from "../../../../../server/admin";
import { ApiError, handle, readJson } from "../../../../../server/http";
import { insertAudit, updateUser } from "../../../../../server/store";

export function POST(request: Request, { id }: { id: string }) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const userId = parseUserId(id);
    const input = DenyAccessRequestBody.parse((await readJson(request)) ?? {});
    const reason = input.reason?.trim() || null;
    const target = await requireUser(userId);
    if (target.status !== "pending") {
      throw new ApiError(409, "REQUEST_NOT_PENDING", "This request is no longer pending.");
    }
    const user = await updateUser(userId, {
      status: "denied",
      active: true,
      decidedAt: new Date(),
      decidedBy: session.user.id,
      decisionReason: reason,
    });
    if (!user) throw new Error("Denied user update returned no row.");
    await insertAudit({
      actorUserId: session.user.id,
      targetUserId: userId,
      action: "deny",
      reason,
    });
    return Response.json(toAdminUser(user));
  });
}
