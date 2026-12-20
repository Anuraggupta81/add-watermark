import { constantTimeEqual, sha256Base64Url, sha256Hex } from "./crypto";
import type { LoginCodeRecord } from "./types";

export type LoginCodeRepository = {
  findByHash: (codeHash: string) => Promise<LoginCodeRecord | null>;
  consumeIfValid: (
    codeHash: string,
    now: Date,
  ) => Promise<LoginCodeRecord | null>;
};

export class LoginCodeError extends Error {
  readonly code: "LOGIN_CODE_INVALID" | "LOGIN_CODE_EXPIRED" | "PKCE_MISMATCH";

  constructor(code: LoginCodeError["code"]) {
    super(
      code === "PKCE_MISMATCH"
        ? "The sign-in verifier did not match."
        : "The sign-in code is invalid, expired, or already used.",
    );
    this.name = "LoginCodeError";
    this.code = code;
  }
}

export function hashLoginCode(code: string): Promise<string> {
  return sha256Hex(code);
}

export function challengeForVerifier(verifier: string): Promise<string> {
  return sha256Base64Url(verifier);
}

export async function redeemLoginCode(
  code: string,
  verifier: string,
  repository: LoginCodeRepository,
  now = new Date(),
): Promise<number> {
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(code) ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
  ) {
    throw new LoginCodeError("LOGIN_CODE_INVALID");
  }

  const codeHash = await hashLoginCode(code);
  const record = await repository.findByHash(codeHash);
  if (!record) throw new LoginCodeError("LOGIN_CODE_EXPIRED");
  if (record.expiresAt.getTime() <= now.getTime()) {
    throw new LoginCodeError("LOGIN_CODE_EXPIRED");
  }

  const expectedChallenge = await challengeForVerifier(verifier);
  if (!constantTimeEqual(record.challenge, expectedChallenge)) {
    throw new LoginCodeError("PKCE_MISMATCH");
  }

  const consumed = await repository.consumeIfValid(codeHash, now);
  if (!consumed) throw new LoginCodeError("LOGIN_CODE_EXPIRED");
  return consumed.userId;
}
