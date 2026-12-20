import { readConfig, SIGN_IN_SETUP_MESSAGE } from "../../../server/config";
import { sha256Hex } from "../../../server/crypto";
import { apiError, handle, readJson } from "../../../server/http";
import { issueLoginCodeFromGoogle } from "../../../server/oauth-flow";
import { AccountAccessRemoved, GoogleIdentityRejected } from "../../../server/oauth-policy";
import { consumeOAuthTransaction } from "../../../server/store";

const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Web sign-in: the web app posts Google's code and state here after Google
// redirects to the web /callback route. Returns a one-time app login code.
export function POST(request: Request) {
  return handle(async () => {
    const config = readConfig();
    if (!config.configured || !config.clientId || !config.clientSecret || !config.webCallbackUri) {
      return apiError(503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    }

    const body = (await readJson(request)) as { code?: unknown; state?: unknown } | undefined;
    const googleCode = typeof body?.code === "string" ? body.code : "";
    const state = typeof body?.state === "string" ? body.state : "";
    if (!googleCode || googleCode.length > 2048 || !STATE_PATTERN.test(state)) {
      return apiError(400, "The sign-in request is invalid. Start again.", "AUTH_INVALID");
    }

    const transaction = await consumeOAuthTransaction(await sha256Hex(state));
    if (
      !transaction ||
      transaction.clientType !== "web" ||
      transaction.expiresAt.getTime() <= Date.now()
    ) {
      return apiError(410, "This sign-in request expired. Start again.", "SIGN_IN_EXPIRED");
    }

    try {
      const code = await issueLoginCodeFromGoogle(
        googleCode,
        transaction,
        config.webCallbackUri,
        config,
      );
      return Response.json({ code });
    } catch (error) {
      if (error instanceof GoogleIdentityRejected) {
        return apiError(403, "This account isn't allowed. Use your company Google account.", "NOT_ALLOWED");
      }
      if (error instanceof AccountAccessRemoved) {
        return apiError(403, "Access to this account was removed. Contact your admin.", "ACCESS_REMOVED");
      }
      console.error("Web Google sign-in failed", error);
      return apiError(401, "Google sign-in could not be completed. Try again.", "SIGN_IN_FAILED");
    }
  });
}
