import { readConfig, SIGN_IN_SETUP_MESSAGE } from "../../../server/config";
import { apiError, handle, readJson } from "../../../server/http";
import { issueLoginCodeFromGoogle, openOAuthState } from "../../../server/oauth-flow";
import { AccountAccessRemoved, GoogleIdentityRejected } from "../../../server/oauth-policy";

// Web sign-in: the web app posts Google's code and our encrypted state here after
// Google redirects to the web /callback route. Returns an app login code.
export function POST(request: Request) {
  return handle(async () => {
    const config = readConfig();
    if (!config.configured || !config.webCallbackUri || !config.sessionSecret) {
      return apiError(503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    }

    const body = (await readJson(request)) as { code?: unknown; state?: unknown } | undefined;
    const googleCode = typeof body?.code === "string" ? body.code : "";
    const state = typeof body?.state === "string" ? body.state : "";
    if (!googleCode || googleCode.length > 2048 || !state) {
      return apiError(400, "The sign-in request is invalid. Start again.", "AUTH_INVALID");
    }

    const opened = await openOAuthState(state, config.sessionSecret);
    if (!opened || opened.c !== "web") {
      return apiError(410, "This sign-in request expired. Start again.", "SIGN_IN_EXPIRED");
    }

    try {
      const code = await issueLoginCodeFromGoogle(googleCode, opened, config.webCallbackUri, config);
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
