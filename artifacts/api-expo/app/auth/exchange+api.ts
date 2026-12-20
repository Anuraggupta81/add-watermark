import { ExchangeOAuthLoginCodeBody } from "@workspace/api-zod";
import { readConfig, SIGN_IN_SETUP_MESSAGE } from "../../server/config";
import { constantTimeEqual, sha256Base64Url } from "../../server/crypto";
import { apiError, handle, readJson } from "../../server/http";
import { openLoginCode } from "../../server/oauth-flow";
import { issueSession } from "../../server/session";
import { toAppUser, userIdFor } from "../../server/users";
import type { AllowedUser } from "../../server/types";

// Exchanges an app login code plus the PKCE verifier for a session. Login codes
// are valid for 60 seconds; without storage they cannot be single-use.
export function POST(request: Request) {
  return handle(async () => {
    const config = readConfig();
    if (!config.configured || !config.sessionSecret) {
      return apiError(503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    }

    const parsed = ExchangeOAuthLoginCodeBody.safeParse(await readJson(request));
    if (!parsed.success) {
      return apiError(400, "The sign-in request is invalid. Start again.", "AUTH_INVALID");
    }

    const payload = await openLoginCode(parsed.data.code, config.sessionSecret);
    if (!payload || payload.e <= Date.now()) {
      return apiError(
        410,
        "The sign-in code is invalid, expired, or already used.",
        "LOGIN_CODE_EXPIRED",
      );
    }
    const verifierMatches = constantTimeEqual(
      payload.ch,
      await sha256Base64Url(parsed.data.verifier),
    );
    if (!verifierMatches) {
      return apiError(400, "The sign-in verifier did not match.", "PKCE_MISMATCH");
    }

    const user: AllowedUser = {
      id: await userIdFor(payload.u),
      email: payload.u,
      displayName: payload.n,
      role: payload.a === 1 ? "admin" : "staff",
      active: true,
      status: "approved",
      decisionReason: null,
    };
    const session = await issueSession(user, config.sessionSecret);
    return Response.json({ ...session, user: toAppUser(user) });
  });
}
