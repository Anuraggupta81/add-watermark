import { BeginGoogleOAuthQueryParams } from "@workspace/api-zod";
import { readConfig, SIGN_IN_SETUP_MESSAGE } from "../../server/config";
import { buildGoogleAuthUrl } from "../../server/google";
import { apiError, handle } from "../../server/http";
import { randomBase64Url, sha256Base64Url, sha256Hex } from "../../server/crypto";
import { purgeExpired, insertOAuthTransaction } from "../../server/store";
import { GOOGLE_TRANSACTION_TTL_MS } from "../../server/oauth-flow";

// Starts sign-in: stores the PKCE/nonce state and redirects to Google.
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
    if (!config.configured || !config.clientId || !config.clientSecret || !redirectUri) {
      return apiError(503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    }

    const now = new Date();
    await purgeExpired(now);
    const state = randomBase64Url(32);
    const nonce = randomBase64Url(32);
    const googleCodeVerifier = randomBase64Url(48);
    await insertOAuthTransaction({
      stateHash: await sha256Hex(state),
      clientType,
      appChallenge: challenge,
      googleNonceHash: await sha256Hex(nonce),
      googleCodeVerifier,
      expiresAt: new Date(now.getTime() + GOOGLE_TRANSACTION_TTL_MS),
    });

    const location = buildGoogleAuthUrl({
      clientId: config.clientId,
      redirectUri,
      state,
      nonce,
      codeChallenge: await sha256Base64Url(googleCodeVerifier),
      companyDomain: config.companyDomain?.trim().toLowerCase(),
    });
    return new Response(null, { status: 302, headers: { Location: location } });
  });
}
