// Google sign-in. The OAuth state and the app login code are encrypted values
// (see seal.ts). Accounts are stored in Supabase: a new non-admin account starts
// as a pending request; configured admins are approved on sign-in.
import type { ApiConfig } from "./config";
import { constantTimeEqual } from "./crypto";
import { exchangeGoogleCode, readIdTokenClaims } from "./google";
import { normalizeAdminEmails, verifyGoogleProfile, GoogleIdentityRejected, AccountAccessRemoved } from "./oauth-policy";
import { seal, unseal } from "./seal";
import { createUser, findUserByEmail, updateUser } from "./store";
import type { AllowedUser } from "./types";


export const GOOGLE_TRANSACTION_TTL_MS = 5 * 60 * 1000;
export const LOGIN_CODE_TTL_MS = 60 * 1000;

// Carried in the Google `state` parameter.
export type OAuthState = {
  c: "mobile" | "web";
  ch: string; // app PKCE challenge
  n: string; // Google nonce
  v: string; // Google PKCE verifier
  e: number; // expiry, epoch ms
};

// Carried in the app login code handed back to the client.
export type LoginCodePayload = {
  u: string; // email
  ch: string; // app PKCE challenge
  e: number; // expiry, epoch ms
};

export function sealOAuthState(state: OAuthState, secret: string): Promise<string> {
  return seal(state, secret);
}

export async function openOAuthState(value: string, secret: string): Promise<OAuthState | null> {
  const state = await unseal<OAuthState>(value, secret);
  if (!state || state.e <= Date.now()) return null;
  if (state.c !== "mobile" && state.c !== "web") return null;
  return state;
}

// Find or create the account for a verified Google identity.
async function ensureAccount(email: string, displayName: string, isAdmin: boolean): Promise<AllowedUser> {
  const existing = await findUserByEmail(email);
  if (isAdmin) {
    if (existing) {
      const updated = await updateUser(existing.id, {
        displayName,
        role: "admin",
        active: true,
        status: "approved",
        decidedAt: new Date().toISOString(),
        decisionReason: null,
      });
      if (updated) return updated;
    }
    return createUser({ email, displayName, role: "admin", status: "approved" });
  }
  if (existing) return existing;
  return createUser({ email, displayName, role: "staff", status: "pending" });
}

// Exchanges Google's code, checks the ID token and nonce, makes sure the account
// exists, and returns an app login code. Throws GoogleIdentityRejected (not
// allowed or denied) or AccountAccessRemoved (removed account).
export async function issueLoginCodeFromGoogle(
  googleCode: string,
  state: OAuthState,
  redirectUri: string,
  config: ApiConfig,
): Promise<string> {
  if (!config.clientId || !config.clientSecret || !config.sessionSecret) {
    throw new Error("Google OAuth client is not configured.");
  }
  const idToken = await exchangeGoogleCode({
    code: googleCode,
    codeVerifier: state.v,
    redirectUri,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });
  const claims = readIdTokenClaims(idToken, config.clientId);
  if (!claims.nonce || !constantTimeEqual(claims.nonce, state.n)) {
    throw new Error("Google sign-in nonce did not match.");
  }

  const identity = verifyGoogleProfile(
    { email: claims.email, email_verified: claims.email_verified, hd: claims.hd, name: claims.name },
    config.companyDomain,
  );
  const isAdmin = normalizeAdminEmails(config.adminEmails).has(identity.email);
  const account = await ensureAccount(identity.email, identity.displayName, isAdmin);
  if (!account.active || account.status === "removed") throw new AccountAccessRemoved();
  if (account.status === "denied") throw new GoogleIdentityRejected();

  const payload: LoginCodePayload = {
    u: identity.email,
    ch: state.ch,
    e: Date.now() + LOGIN_CODE_TTL_MS,
  };
  return seal(payload, config.sessionSecret);
}

export async function openLoginCode(value: string, secret: string): Promise<LoginCodePayload | null> {
  const payload = await unseal<LoginCodePayload>(value, secret);
  if (!payload || typeof payload.e !== "number") return null;
  return payload;
}

