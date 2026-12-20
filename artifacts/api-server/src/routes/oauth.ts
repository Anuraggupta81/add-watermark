import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Response } from "express";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import {
  deleteLoginCode,
  deleteOAuthTransaction,
  findUserByEmail,
  findUserById,
  getLoginCode,
  getOAuthTransaction,
  insertLoginCode,
  insertOAuthTransaction,
  insertUser,
  purgeExpired,
  updateUser,
  type AllowedUser,
  type OAuthTransactionRecord,
} from "../lib/store";
import {
  BeginGoogleOAuthQueryParams,
  ExchangeOAuthLoginCodeBody,
  type AppUser,
} from "@workspace/api-zod";
import {
  AccountAccessRemoved,
  GoogleIdentityRejected,
  hasValidAdminEmails,
  resolveGoogleAccount,
} from "../lib/oauth-policy";
import {
  LoginCodeError,
  hashLoginCode,
  redeemLoginCode,
} from "../lib/login-codes";
import { approvedRequired, currentUser } from "../lib/auth";
import {
  buildOAuthReturnUrl,
  type OAuthClientType,
  type OAuthReturnResult,
} from "../lib/oauth-return";
import { issueSession } from "../lib/session";

const router = Router();
const GOOGLE_TRANSACTION_TTL_MS = 5 * 60 * 1000;
const LOGIN_CODE_TTL_MS = 60 * 1000;
const SIGN_IN_SETUP_MESSAGE =
  "Google sign-in isn't configured. Ask your administrator to check the server settings.";

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function hashesMatch(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function publicApiOrigin(): string | null {
  const configuredOrigin = process.env["API_PUBLIC_ORIGIN"]?.trim();
  if (configuredOrigin) {
    try {
      const parsed = new URL(configuredOrigin);
      if (
        parsed.protocol === "https:" &&
        parsed.username === "" &&
        parsed.password === "" &&
        parsed.pathname === "/" &&
        !parsed.search &&
        !parsed.hash
      ) {
        return parsed.origin;
      }
    } catch {
      return null;
    }
    return null;
  }

  if (process.env["NODE_ENV"] !== "production") {
    const devDomain = process.env["REPLIT_DEV_DOMAIN"]?.trim();
    if (devDomain && /^[a-zA-Z0-9.-]+$/.test(devDomain)) {
      return `https://${devDomain}`;
    }
  }
  return null;
}

function googleConfig() {
  const clientId = process.env["GOOGLE_CLIENT_ID"]?.trim();
  const clientSecret = process.env["GOOGLE_CLIENT_SECRET"]?.trim();
  const sessionSecret = process.env["SESSION_SECRET"]?.trim();
  const adminEmails = process.env["ADMIN_EMAILS"];
  const origin = publicApiOrigin();
  const webCallbackUri = validWebCallbackUri(
    process.env["WEB_OAUTH_CALLBACK_URI"],
  );
  const configured =
    !!clientId &&
    !!clientSecret &&
    !!sessionSecret &&
    hasValidAdminEmails(adminEmails) &&
    (!!webCallbackUri || !!origin);

  return {
    configured,
    message: configured ? null : SIGN_IN_SETUP_MESSAGE,
    clientId,
    clientSecret,
    origin,
    webCallbackUri,
    companyDomain: process.env["COMPANY_DOMAIN"],
    adminEmails,
  };
}

// Web sign-in: Google redirects the browser to this web app URL (for example
// http://localhost:5173/callback in development).
function validWebCallbackUri(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocal) return null;
    if (parsed.username || parsed.password || parsed.hash) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function callbackUri(origin: string): string {
  return `${origin}/auth/google/callback`;
}

function authError(
  res: Response,
  status: number,
  message: string,
  code: string,
): void {
  res.status(status).json({ error: message, code });
}

function toAppUser(user: AllowedUser): AppUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    reason: user.decisionReason,
  };
}

function queryString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function redirectToClient(
  res: Response,
  clientType: OAuthClientType,
  origin: string | null,
  result: OAuthReturnResult,
): void {
  const safeClient = clientType === "web" && origin ? "web" : "mobile";
  const target = buildOAuthReturnUrl(
    safeClient,
    safeClient === "web" ? origin : null,
    result,
  );
  res.redirect(302, target);
}

// Single-process store: the lookup and delete below run without awaiting in
// between, so a transaction is consumed at most once.
async function consumeOAuthTransaction(
  state: string,
): Promise<
  | { kind: "valid"; record: OAuthTransactionRecord }
  | { kind: "expired"; clientType: OAuthClientType }
  | { kind: "invalid" }
> {
  const record = getOAuthTransaction(hash(state));
  if (!record) return { kind: "invalid" as const };
  deleteOAuthTransaction(record.stateHash);
  if (record.expiresAt.getTime() <= Date.now()) {
    return { kind: "expired" as const, clientType: record.clientType };
  }
  return { kind: "valid" as const, record };
}

// Any verified Google account is approved automatically with staff access.
// Configured ADMIN_EMAILS are promoted to admin by resolveGoogleAccount.
const accountRepository = {
  async findByEmail(email: string) {
    return findUserByEmail(email);
  },
  async createPending(email: string, displayName: string) {
    const existing = findUserByEmail(email);
    if (existing) return existing;
    return insertUser({
      email,
      displayName,
      role: "staff",
      active: true,
      status: "approved",
    });
  },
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
    const existing = findUserByEmail(email);
    if (existing) return updateUser(existing.id, patch);
    return insertUser({ email, ...patch });
  },
};

router.get("/config", (_req, res) => {
  const config = googleConfig();
  res.json({ configured: config.configured, message: config.message });
});

router.get("/google", async (req, res) => {
  const params = BeginGoogleOAuthQueryParams.safeParse(req.query);
  if (!params.success) {
    authError(
      res,
      400,
      "The sign-in request is invalid. Start again.",
      "PKCE_INVALID",
    );
    return;
  }
  const { client: clientType, challenge } = params.data;

  const config = googleConfig();
  const redirectUri =
    clientType === "web"
      ? config.webCallbackUri
      : config.origin
        ? callbackUri(config.origin)
        : null;
  if (!config.configured || !config.clientId || !config.clientSecret || !redirectUri) {
    authError(res, 503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    return;
  }

  try {
    const now = new Date();
    purgeExpired(now);

    const state = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const googleCodeVerifier = randomBytes(48).toString("base64url");
    const client = new OAuth2Client(
      config.clientId,
      config.clientSecret,
      redirectUri,
    );
    insertOAuthTransaction({
      stateHash: hash(state),
      clientType,
      appChallenge: challenge,
      googleNonceHash: hash(nonce),
      googleCodeVerifier,
      expiresAt: new Date(now.getTime() + GOOGLE_TRANSACTION_TTL_MS),
    });

    const authorizationUrl = client.generateAuthUrl({
      access_type: "online",
      scope: ["openid", "email", "profile"],
      state,
      nonce,
      code_challenge: createHash("sha256")
        .update(googleCodeVerifier)
        .digest("base64url"),
      code_challenge_method: CodeChallengeMethod.S256,
      ...(config.companyDomain?.trim()
        ? { hd: config.companyDomain.trim().toLowerCase() }
        : {}),
    });
    res.redirect(302, authorizationUrl);
  } catch {
    authError(
      res,
      503,
      "Google sign-in could not start. Try again in a moment.",
      "AUTH_START_FAILED",
    );
  }
});

router.get("/google/callback", async (req, res) => {
  const state = queryString(req.query["state"]);
  if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) {
    redirectToClient(res, "mobile", publicApiOrigin(), {
      kind: "error",
      error: "sign_in_expired",
    });
    return;
  }

  let clientType: OAuthClientType = "mobile";
  const origin = publicApiOrigin();
  try {
    const transaction = await consumeOAuthTransaction(state);
    if (transaction.kind !== "valid") {
      if (transaction.kind === "expired") {
        clientType = transaction.clientType;
      }
      redirectToClient(res, clientType, origin, {
        kind: "error",
        error:
          transaction.kind === "expired"
            ? "sign_in_expired"
            : "sign_in_failed",
      });
      return;
    }
    clientType = transaction.record.clientType;

    if (queryString(req.query["error"])) {
      redirectToClient(res, clientType, origin, {
        kind: "error",
        error: "cancelled",
      });
      return;
    }
    const googleCode = queryString(req.query["code"]);
    const config = googleConfig();
    if (
      !googleCode ||
      !config.configured ||
      !config.clientId ||
      !config.clientSecret ||
      !config.origin
    ) {
      redirectToClient(res, clientType, config.origin, {
        kind: "error",
        error: "sign_in_failed",
      });
      return;
    }

    const client = new OAuth2Client(
      config.clientId,
      config.clientSecret,
      callbackUri(config.origin),
    );
    const { tokens } = await client.getToken({
      code: googleCode,
      codeVerifier: transaction.record.googleCodeVerifier,
      redirect_uri: callbackUri(config.origin),
    });
    if (!tokens.id_token) {
      redirectToClient(res, clientType, config.origin, {
        kind: "error",
        error: "sign_in_failed",
      });
      return;
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.clientId,
    });
    const payload = ticket.getPayload();
    const nonce = (payload as (typeof payload & { nonce?: string }) | undefined)
      ?.nonce;
    if (
      !nonce ||
      !hashesMatch(hash(nonce), transaction.record.googleNonceHash)
    ) {
      redirectToClient(res, clientType, config.origin, {
        kind: "error",
        error: "sign_in_failed",
      });
      return;
    }

    const user = await resolveGoogleAccount(
      {
        email: payload?.email,
        email_verified: payload?.email_verified,
        hd: payload?.hd,
        name: payload?.name,
      },
      config,
      accountRepository,
    );
    const loginCode = randomBytes(32).toString("base64url");
    const now = new Date();
    purgeExpired(now);
    insertLoginCode({
      codeHash: hashLoginCode(loginCode),
      userId: user.id,
      challenge: transaction.record.appChallenge,
      expiresAt: new Date(now.getTime() + LOGIN_CODE_TTL_MS),
    });
    redirectToClient(res, clientType, config.origin, {
      kind: "code",
      code: loginCode,
    });
  } catch (error) {
    if (error instanceof GoogleIdentityRejected) {
      redirectToClient(res, clientType, origin, {
        kind: "error",
        error: "not_allowed",
      });
      return;
    }
    if (error instanceof AccountAccessRemoved) {
      redirectToClient(res, clientType, origin, {
        kind: "error",
        error: "access_removed",
      });
      return;
    }
    redirectToClient(res, clientType, origin, {
      kind: "error",
      error: "sign_in_failed",
    });
  }
});

// Exchanges Google's authorization code (PKCE + nonce checked), approves or
// looks up the account, and returns a one-time app login code.
async function issueLoginCodeFromGoogle(
  googleCode: string,
  record: OAuthTransactionRecord,
  redirectUri: string,
  config: ReturnType<typeof googleConfig>,
): Promise<string> {
  if (!config.clientId || !config.clientSecret) {
    throw new Error("Google OAuth client is not configured.");
  }
  const client = new OAuth2Client(
    config.clientId,
    config.clientSecret,
    redirectUri,
  );
  const { tokens } = await client.getToken({
    code: googleCode,
    codeVerifier: record.googleCodeVerifier,
    redirect_uri: redirectUri,
  });
  if (!tokens.id_token) throw new Error("Google returned no identity token.");

  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: config.clientId,
  });
  const payload = ticket.getPayload();
  const nonce = (payload as (typeof payload & { nonce?: string }) | undefined)
    ?.nonce;
  if (!nonce || !hashesMatch(hash(nonce), record.googleNonceHash)) {
    throw new Error("Google sign-in nonce did not match.");
  }

  const user = await resolveGoogleAccount(
    {
      email: payload?.email,
      email_verified: payload?.email_verified,
      hd: payload?.hd,
      name: payload?.name,
    },
    config,
    accountRepository,
  );
  const loginCode = randomBytes(32).toString("base64url");
  const now = new Date();
  purgeExpired(now);
  insertLoginCode({
    codeHash: hashLoginCode(loginCode),
    userId: user.id,
    challenge: record.appChallenge,
    expiresAt: new Date(now.getTime() + LOGIN_CODE_TTL_MS),
  });
  return loginCode;
}

router.post("/google/complete", async (req, res) => {
  const config = googleConfig();
  if (!config.configured || !config.clientId || !config.clientSecret || !config.webCallbackUri) {
    authError(res, 503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    return;
  }

  const body = req.body as { code?: unknown; state?: unknown } | undefined;
  const googleCode = queryString(body?.code);
  const state = queryString(body?.state);
  if (
    !googleCode ||
    googleCode.length > 2048 ||
    !state ||
    !/^[A-Za-z0-9_-]{43}$/.test(state)
  ) {
    authError(
      res,
      400,
      "The sign-in request is invalid. Start again.",
      "AUTH_INVALID",
    );
    return;
  }

  const transaction = await consumeOAuthTransaction(state);
  if (transaction.kind !== "valid" || transaction.record.clientType !== "web") {
    authError(
      res,
      410,
      "This sign-in request expired. Start again.",
      "SIGN_IN_EXPIRED",
    );
    return;
  }

  try {
    const code = await issueLoginCodeFromGoogle(
      googleCode,
      transaction.record,
      config.webCallbackUri,
      config,
    );
    res.json({ code });
  } catch (error) {
    if (error instanceof GoogleIdentityRejected) {
      authError(
        res,
        403,
        "This account isn't allowed. Use your company Google account.",
        "NOT_ALLOWED",
      );
      return;
    }
    if (error instanceof AccountAccessRemoved) {
      authError(
        res,
        403,
        "Access to this account was removed. Contact your admin.",
        "ACCESS_REMOVED",
      );
      return;
    }
    authError(
      res,
      401,
      "Google sign-in could not be completed. Try again.",
      "SIGN_IN_FAILED",
    );
  }
});

router.post("/exchange", async (req, res) => {
  const config = googleConfig();
  if (!config.configured) {
    authError(res, 503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    return;
  }

  let input: ReturnType<typeof ExchangeOAuthLoginCodeBody.parse>;
  try {
    input = ExchangeOAuthLoginCodeBody.parse(req.body);
  } catch {
    authError(
      res,
      400,
      "The sign-in request is invalid. Start again.",
      "AUTH_INVALID",
    );
    return;
  }

  try {
    const userId = await redeemLoginCode(input.code, input.verifier, {
      async findByHash(codeHash) {
        const record = getLoginCode(codeHash);
        return record
          ? {
              userId: record.userId,
              challenge: record.challenge,
              expiresAt: record.expiresAt,
            }
          : null;
      },
      async consumeIfValid(codeHash, now) {
        const record = getLoginCode(codeHash);
        if (!record || record.expiresAt.getTime() <= now.getTime()) {
          return null;
        }
        deleteLoginCode(codeHash);
        return {
          userId: record.userId,
          challenge: record.challenge,
          expiresAt: record.expiresAt,
        };
      },
    });
    const user = findUserById(userId);
    if (!user || !user.active || user.status === "removed") {
      authError(
        res,
        401,
        "Access to this account was removed. Sign in again.",
        "SESSION_REVOKED",
      );
      return;
    }
    res.json({ ...issueSession(user), user: toAppUser(user) });
  } catch (error) {
    if (error instanceof LoginCodeError) {
      const status = error.code === "PKCE_MISMATCH" ? 400 : 410;
      authError(res, status, error.message, error.code);
      return;
    }
    authError(
      res,
      500,
      "Sign-in could not finish. Check your connection and try again.",
      "AUTH_EXCHANGE_FAILED",
    );
  }
});

router.post("/refresh", approvedRequired, (req, res) => {
  const user = currentUser(req);
  res.json({ ...issueSession(user), user: toAppUser(user) });
});

export default router;
