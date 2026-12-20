import { adminSession, toAdminUser } from "../../../server/admin";
import { handle } from "../../../server/http";
import { listUsers } from "../../../server/store";

export function GET(request: Request) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const rows = await listUsers({ status: "eq.approved", active: "eq.true" });
    return Response.json(rows.map(toAdminUser));
  });
}
