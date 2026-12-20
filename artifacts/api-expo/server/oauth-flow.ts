import type { ApiConfig } from "./config";
import { constantTimeEqual, randomBase64Url, sha256Hex } from "./crypto";
import { exchangeGoogleCode, readIdTokenClaims } from "./google";
import { hashLoginCode } from "./login-codes";
import { resolveGoogleAccount } from "./oauth-policy";
import {
  findUserByEmail,
  insertLoginCode,
  insertUser,
  purgeExpired,
  updateUser,
} from "./store";
import type { OAuthTransactionRecord } from "./types";

export const GOOGLE_TRANSACTION_TTL_MS = 5 * 60 * 1000;
export const LOGIN_CODE_TTL_MS = 60 * 1000;

const accountRepository = {
  async findByEmail(email: string) {
    return findUserByEmail(email);
  },
  // Any verified Google account is approved automatically with staff access.
  async createPending(email: string, displayName: string) {
    const existing = await findUserByEmail(email);
    if (existing) return existing;
    return insertUser({
      email,
      displayName,
      role: "staff",
      active: true,
      status: "approved",
    });
  },
  // Configured ADMIN_EMAILS are promoted to approved admins on sign-in.
  async promoteAdmin(email: string, displayName: string) {
    const patch = {
      displayName,
      role: "admin" as const,
      active: true,
      status: "approved" as const,
      decidedAt: null,
      decidedBy: null,
      decisionReason: null,
    };
    const existing = await findUserByEmail(email);
    if (existing) return updateUser(existing.id, patch);
    return insertUser({
      email,
      displayName,
      role: "admin",
      active: true,
      status: "approved",
    });
  },
};

// Exchanges Google's code, checks the ID token and nonce, resolves the account,
// and returns a one-time app login code. Throws GoogleIdentityRejected or
// AccountAccessRemoved for account problems; other errors mean sign-in failed.
export async function issueLoginCodeFromGoogle(
  googleCode: string,
  record: OAuthTransactionRecord,
  redirectUri: string,
  config: ApiConfig,
): Promise<string> {
  if (!config.clientId || !config.clientSecret) {
    throw new Error("Google OAuth client is not configured.");
  }
  const idToken = await exchangeGoogleCode({
    code: googleCode,
    codeVerifier: record.googleCodeVerifier,
    redirectUri,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });
  const claims = readIdTokenClaims(idToken, config.clientId);
  if (
    !claims.nonce ||
    !constantTimeEqual(await sha256Hex(claims.nonce), record.googleNonceHash)
  ) {
    throw new Error("Google sign-in nonce did not match.");
  }

  const user = await resolveGoogleAccount(
    {
      email: claims.email,
      email_verified: claims.email_verified,
      hd: claims.hd,
      name: claims.name,
    },
    config,
    accountRepository,
  );

  const loginCode = randomBase64Url(32);
  const now = new Date();
  await purgeExpired(now);
  await insertLoginCode({
    codeHash: await hashLoginCode(loginCode),
    userId: user.id,
    challenge: record.appChallenge,
    expiresAt: new Date(now.getTime() + LOGIN_CODE_TTL_MS),
  });
  return loginCode;
}
