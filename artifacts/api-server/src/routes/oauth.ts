import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Response } from "express";
import { and, eq, gt, lt } from "drizzle-orm";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import {
  allowedUsers,
  db,
  loginCodes,
  oauthTransactions,
  type AllowedUser,
} from "@workspace/db";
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
  const configured =
    !!clientId &&
    !!clientSecret &&
    !!sessionSecret &&
    hasValidAdminEmails(adminEmails) &&
    !!origin;

  return {
    configured,
    message: configured ? null : SIGN_IN_SETUP_MESSAGE,
    clientId,
    clientSecret,
    origin,
    companyDomain: process.env["COMPANY_DOMAIN"],
    adminEmails,
  };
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

async function consumeOAuthTransaction(
  state: string,
): Promise<
  | { kind: "valid"; record: typeof oauthTransactions.$inferSelect }
  | { kind: "expired"; clientType: OAuthClientType }
  | { kind: "invalid" }
> {
  return db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(oauthTransactions)
      .where(eq(oauthTransactions.stateHash, hash(state)))
      .for("update")
      .limit(1);

    if (!record) return { kind: "invalid" as const };
    if (record.expiresAt.getTime() <= Date.now()) {
      await tx
        .delete(oauthTransactions)
        .where(eq(oauthTransactions.id, record.id));
      return { kind: "expired" as const, clientType: record.clientType };
    }

    const [consumed] = await tx
      .delete(oauthTransactions)
      .where(
        and(
          eq(oauthTransactions.id, record.id),
          gt(oauthTransactions.expiresAt, new Date()),
        ),
      )
      .returning();
    return consumed
      ? { kind: "valid" as const, record: consumed }
      : { kind: "expired" as const, clientType: record.clientType };
  });
}

const accountRepository = {
  async findByEmail(email: string) {
    const [user] = await db
      .select()
      .from(allowedUsers)
      .where(eq(allowedUsers.email, email))
      .limit(1);
    return user ?? null;
  },
  async createPending(email: string, displayName: string) {
    const [created] = await db
      .insert(allowedUsers)
      .values({
        email,
        displayName,
        role: "staff",
        active: true,
        status: "pending",
        requestedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    const [concurrent] = await db
      .select()
      .from(allowedUsers)
      .where(eq(allowedUsers.email, email))
      .limit(1);
    return concurrent ?? null;
  },
  async promoteAdmin(email: string, displayName: string) {
    const [admin] = await db
      .insert(allowedUsers)
      .values({
        email,
        displayName,
        role: "admin",
        active: true,
        status: "approved",
      })
      .onConflictDoUpdate({
        target: allowedUsers.email,
        set: {
          displayName,
          role: "admin",
          active: true,
          status: "approved",
          decidedAt: null,
          decidedBy: null,
          decisionReason: null,
        },
      })
      .returning();
    return admin ?? null;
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
  if (
    !config.configured ||
    !config.clientId ||
    !config.clientSecret ||
    !config.origin
  ) {
    authError(res, 503, SIGN_IN_SETUP_MESSAGE, "AUTH_NOT_CONFIGURED");
    return;
  }

  try {
    const now = new Date();
    await db
      .delete(oauthTransactions)
      .where(lt(oauthTransactions.expiresAt, now));
    await db.delete(loginCodes).where(lt(loginCodes.expiresAt, now));

    const state = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const googleCodeVerifier = randomBytes(48).toString("base64url");
    const client = new OAuth2Client(
      config.clientId,
      config.clientSecret,
      callbackUri(config.origin),
    );
    await db.insert(oauthTransactions).values({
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
    await db.delete(loginCodes).where(lt(loginCodes.expiresAt, now));
    await db.insert(loginCodes).values({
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
        const [record] = await db
          .select({
            userId: loginCodes.userId,
            challenge: loginCodes.challenge,
            expiresAt: loginCodes.expiresAt,
          })
          .from(loginCodes)
          .where(eq(loginCodes.codeHash, codeHash))
          .limit(1);
        return record ?? null;
      },
      async consumeIfValid(codeHash, now) {
        const [record] = await db
          .delete(loginCodes)
          .where(
            and(
              eq(loginCodes.codeHash, codeHash),
              gt(loginCodes.expiresAt, now),
            ),
          )
          .returning({
            userId: loginCodes.userId,
            challenge: loginCodes.challenge,
            expiresAt: loginCodes.expiresAt,
          });
        return record ?? null;
      },
    });
    const [user] = await db
      .select()
      .from(allowedUsers)
      .where(eq(allowedUsers.id, userId))
      .limit(1);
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
