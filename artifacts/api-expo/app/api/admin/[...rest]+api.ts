import { requireSession } from "../../../server/auth";
import { readConfig } from "../../../server/config";
import { apiError, handle } from "../../../server/http";

// User approval is no longer needed: any verified Google account can use the app,
// and admins are set with ADMIN_EMAILS. Lists are empty; changes are not supported.
export function GET(request: Request) {
  return handle(async () => {
    const secret = readConfig().sessionSecret;
    if (!secret) throw new Error("SESSION_SECRET must be configured.");
    const session = await requireSession(request, secret, "admin");
    if (session instanceof Response) return session;
    return Response.json([]);
  });
}

export function POST(request: Request) {
  return handle(async () => {
    const secret = readConfig().sessionSecret;
    if (!secret) throw new Error("SESSION_SECRET must be configured.");
    const session = await requireSession(request, secret, "admin");
    if (session instanceof Response) return session;
    return apiError(
      501,
      "Account changes are not available. Admins are set with ADMIN_EMAILS.",
      "ADMIN_ACTIONS_UNAVAILABLE",
    );
  });
}
