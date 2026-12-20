import { createHash, timingSafeEqual } from "node:crypto";

export type LoginCodeRecord = {
  userId: number;
  challenge: string;
  expiresAt: Date;
};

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

export function hashLoginCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

export function challengeForVerifier(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function constantTimeMatch(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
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

  const codeHash = hashLoginCode(code);
  const record = await repository.findByHash(codeHash);
  if (!record) throw new LoginCodeError("LOGIN_CODE_EXPIRED");
  if (record.expiresAt.getTime() <= now.getTime()) {
    throw new LoginCodeError("LOGIN_CODE_EXPIRED");
  }

  const expectedChallenge = challengeForVerifier(verifier);
  if (!constantTimeMatch(record.challenge, expectedChallenge)) {
    throw new LoginCodeError("PKCE_MISMATCH");
  }

  const consumed = await repository.consumeIfValid(codeHash, now);
  if (!consumed) throw new LoginCodeError("LOGIN_CODE_EXPIRED");
  return consumed.userId;
}
