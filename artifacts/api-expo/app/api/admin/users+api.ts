import { adminSession, toAdminUser } from "../../../server/admin";
import { handle } from "../../../server/http";
import { listUsers } from "../../../server/store";

export function GET(request: Request) {
  return handle(async () => {
    const session = await adminSession(request);
    if (session instanceof Response) return session;
    const rows = (await listUsers())
      .filter((row) => row.status === "approved" && row.active)
      .sort(
        (a, b) =>
          a.displayName.localeCompare(b.displayName) ||
          a.email.localeCompare(b.email),
      );
    return Response.json(rows.map(toAdminUser));
  });
}
