import assert from "node:assert/strict";
import test from "node:test";
import {
  challengeForVerifier,
  hashLoginCode,
  LoginCodeError,
  redeemLoginCode,
} from "./login-codes.ts";

const verifier = "v".repeat(43);
const code = "c".repeat(43);

function createMemoryRepository(expiresAt) {
  const codes = new Map([
    [
      hashLoginCode(code),
      { userId: 42, challenge: challengeForVerifier(verifier), expiresAt },
    ],
  ]);
  return {
    async findByHash(codeHash) {
      return codes.get(codeHash) ?? null;
    },
    async consumeIfValid(codeHash, now) {
      const record = codes.get(codeHash);
      if (!record || record.expiresAt.getTime() <= now.getTime()) return null;
      codes.delete(codeHash);
      return record;
    },
  };
}

test("login code can be exchanged only once", async () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const repository = createMemoryRepository(new Date(now.getTime() + 60_000));
  assert.equal(await redeemLoginCode(code, verifier, repository, now), 42);
  await assert.rejects(
    redeemLoginCode(code, verifier, repository, now),
    (error) =>
      error instanceof LoginCodeError && error.code === "LOGIN_CODE_EXPIRED",
  );
});

test("expired login code is rejected", async () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const repository = createMemoryRepository(new Date(now.getTime() - 1));
  await assert.rejects(
    redeemLoginCode(code, verifier, repository, now),
    (error) =>
      error instanceof LoginCodeError && error.code === "LOGIN_CODE_EXPIRED",
  );
});

test("wrong verifier does not consume a valid login code", async () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const repository = createMemoryRepository(new Date(now.getTime() + 60_000));
  await assert.rejects(
    redeemLoginCode(code, "w".repeat(43), repository, now),
    (error) =>
      error instanceof LoginCodeError && error.code === "PKCE_MISMATCH",
  );
  assert.equal(await redeemLoginCode(code, verifier, repository, now), 42);
});
