import { readConfig } from "../../../server/config";
import { handle } from "../../../server/http";
import {
  issueLoginCodeFromGoogle,
  openOAuthState,
} from "../../../server/oauth-flow";
import { AccountAccessRemoved, GoogleIdentityRejected } from "../../../server/oauth-policy";
import { buildOAuthReturnUrl, type OAuthReturnResult } from "../../../server/oauth-return";

function redirectToMobile(result: OAuthReturnResult): Response {
  const location = buildOAuthReturnUrl("mobile", null, result);
  return new Response(null, { status: 302, headers: { Location: location } });
}

// Google redirects here for the mobile app, which is then returned to through its
// deep link. Web sign-in uses the web app's /callback route instead.
export function GET(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    const config = readConfig();
    const state = url.searchParams.get("state");
    const opened = state && config.sessionSecret
      ? await openOAuthState(state, config.sessionSecret)
      : null;
    if (!opened) {
      return redirectToMobile({ kind: "error", error: "sign_in_expired" });
    }
    if (opened.c !== "mobile") {
      return redirectToMobile({ kind: "error", error: "sign_in_failed" });
    }
    if (url.searchParams.get("error")) {
      return redirectToMobile({ kind: "error", error: "cancelled" });
    }

    const googleCode = url.searchParams.get("code");
    if (!googleCode || !config.configured || !config.origin) {
      return redirectToMobile({ kind: "error", error: "sign_in_failed" });
    }
    try {
      const loginCode = await issueLoginCodeFromGoogle(
        googleCode,
        opened,
        `${config.origin}/auth/google/callback`,
        config,
      );
      return redirectToMobile({ kind: "code", code: loginCode });
    } catch (error) {
      if (error instanceof GoogleIdentityRejected) {
        return redirectToMobile({ kind: "error", error: "not_allowed" });
      }
      if (error instanceof AccountAccessRemoved) {
        return redirectToMobile({ kind: "error", error: "access_removed" });
      }
      console.error("Mobile Google sign-in failed", error);
      return redirectToMobile({ kind: "error", error: "sign_in_failed" });
    }
  });
}
