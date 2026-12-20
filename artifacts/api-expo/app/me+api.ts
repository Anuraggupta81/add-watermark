import { requireSession } from "../server/auth";
import { handle } from "../server/http";
import { readConfig } from "../server/config";

export function GET(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "me");
    if (session instanceof Response) return session;
    const { user } = session;
    return Response.json({
      email: user.email,
      name: user.displayName,
      role: user.role,
      status: user.status,
      reason: user.decisionReason,
    });
  });
}

function requiredSecret(): string {
  const secret = readConfig().sessionSecret;
  if (!secret) throw new Error("SESSION_SECRET must be configured.");
  return secret;
}
