import { ExchangeOAuthLoginCodeBody, type AppUser } from "@workspace/api-zod";
import { toAppUser } from "../../server/users";
import { readConfig, SIGN_IN_SETUP_MESSAGE } from "../../server/config";
import { redeemLoginCode, LoginCodeError } from "../../server/login-codes";
import { apiError, handle, readJson } from "../../server/http";
import { issueSession } from "../../server/session";
import { consumeLoginCode, findLoginCode, findUserById } from "../../server/store";


// Exchanges a one-time app login code (plus PKCE verifier) for a session.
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

    try {
      const userId = await redeemLoginCode(parsed.data.code, parsed.data.verifier, {
        findByHash: findLoginCode,
        consumeIfValid: consumeLoginCode,
      });
      const user = await findUserById(userId);
      if (!user || !user.active || user.status === "removed") {
        return apiError(
          401,
          "Access to this account was removed. Sign in again.",
          "SESSION_REVOKED",
        );
      }
      const session = await issueSession(user, config.sessionSecret);
      return Response.json({ ...session, user: toAppUser(user) });
    } catch (error) {
      if (error instanceof LoginCodeError) {
        const status = error.code === "PKCE_MISMATCH" ? 400 : 410;
        return apiError(status, error.message, error.code);
      }
      throw error;
    }
  });
}
