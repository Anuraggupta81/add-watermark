import { requireSession } from "../../server/auth";
import { readConfig } from "../../server/config";
import { handle } from "../../server/http";
import { issueSession } from "../../server/session";
import { toAppUser } from "../../server/users";

export function POST(request: Request) {
  return handle(async () => {
    const secret = readConfig().sessionSecret;
    if (!secret) throw new Error("SESSION_SECRET must be configured.");
    const session = await requireSession(request, secret, "approved");
    if (session instanceof Response) return session;
    const issued = await issueSession(session.user, secret);
    return Response.json({ ...issued, user: toAppUser(session.user) });
  });
}
