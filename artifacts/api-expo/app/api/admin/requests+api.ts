import { adminSession, toAdminUser } from "../../../server/admin";
import { handle } from "../../../server/http";
import { listUsers } from "../../../server/store";

export function GET(request: Request) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const rows = (await listUsers())
      .filter((row) => row.status === "pending")
      .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime());
    return Response.json(rows.map(toAdminUser));
  });
}
