import { readConfig } from "../../../server/config";
import { sha256Hex } from "../../../server/crypto";
import { apiError, handle } from "../../../server/http";
import {
  issueLoginCodeFromGoogle,
} from "../../../server/oauth-flow";
import { AccountAccessRemoved, GoogleIdentityRejected } from "../../../server/oauth-policy";
import { buildOAuthReturnUrl, type OAuthReturnResult } from "../../../server/oauth-return";
import { consumeOAuthTransaction } from "../../../server/store";

function redirectToMobile(result: OAuthReturnResult): Response {
  const location = buildOAuthReturnUrl("mobile", null, result);
  return new Response(null, { status: 302, headers: { Location: location } });
}

const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Google redirects here for the mobile app. The app is then returned to via its
// deep link. Web sign-in uses the web app's /callback route instead.
export function GET(request: Request) {
  return handle(async () => {
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    if (!state || !STATE_PATTERN.test(state)) {
      return redirectToMobile({ kind: "error", error: "sign_in_expired" });
    }

    const transaction = await consumeOAuthTransaction(await sha256Hex(state));
    if (!transaction || transaction.expiresAt.getTime() <= Date.now()) {
      return redirectToMobile({ kind: "error", error: "sign_in_expired" });
    }
    if (transaction.clientType !== "mobile") {
      return redirectToMobile({ kind: "error", error: "sign_in_failed" });
    }

    if (url.searchParams.get("error")) {
      return redirectToMobile({ kind: "error", error: "cancelled" });
    }
    const googleCode = url.searchParams.get("code");
    const config = readConfig();
    if (!googleCode || !config.configured || !config.clientId || !config.clientSecret || !config.origin) {
      return redirectToMobile({ kind: "error", error: "sign_in_failed" });
    }

    try {
      const loginCode = await issueLoginCodeFromGoogle(
        googleCode,
        transaction,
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
