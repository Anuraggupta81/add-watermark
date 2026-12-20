import { BeginGoogleOAuthQueryParams } from "@workspace/api-zod";
import { readConfig, SIGN_IN_SETUP_MESSAGE } from "../../server/config";
import { randomBase64Url, sha256Base64Url } from "../../server/crypto";
import { buildGoogleAuthUrl } from "../../server/google";
import { apiError, handle } from "../../server/http";
import {
  GOOGLE_TRANSACTION_TTL_MS,
  sealOAuthState,
  type OAuthState,
} from "../../server/oauth-flow";

// Starts sign-in: the PKCE verifier and nonce travel in an encrypted state value,
// and the browser is redirected to Google.
export function GET(request: Request) {
  return handle(async () => {
    const params = BeginGoogleOAuthQueryParams.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!params.success) {
      return apiError(400, "The sign-in request is invalid. Start again.", "PKCE_INVALID");
    }
    const { client: clientType, challenge } = params.data;

    const config = readConfig();
    const redirectUri =
      clientType === "web"
        ? config.webCallbackUri
        : config.origin
          ? `${config.origin}/auth/google/callback`
          : null;
    if (
      !config.configured ||
      !config.clientId ||
      !config.clientSecret ||
      !config.sessionSecret ||
      !redirectUri
    ) {
      return apiError(503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    }

    const state: OAuthState = {
      c: clientType,
      ch: challenge,
      n: randomBase64Url(32),
      v: randomBase64Url(48),
      e: Date.now() + GOOGLE_TRANSACTION_TTL_MS,
    };
    const location = buildGoogleAuthUrl({
      clientId: config.clientId,
      redirectUri,
      state: await sealOAuthState(state, config.sessionSecret),
      nonce: state.n,
      codeChallenge: await sha256Base64Url(state.v),
      companyDomain: config.companyDomain?.trim().toLowerCase(),
    });
    return new Response(null, { status: 302, headers: { Location: location } });
  });
}
