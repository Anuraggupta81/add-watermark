import assert from "node:assert/strict";
import test from "node:test";
import {
  AccountAccessRemoved,
  GoogleIdentityRejected,
  hasValidAdminEmails,
  normalizeAdminEmails,
  resolveGoogleAccount,
  verifyGoogleProfile,
} from "./oauth-policy.ts";

const verifiedProfile = {
  email: "Priya@company.example",
  email_verified: true,
  hd: "company.example",
  name: "Priya Shah",
};

test("unverified Google email is rejected", () => {
  assert.throws(
    () =>
      verifyGoogleProfile(
        { ...verifiedProfile, email_verified: false },
        undefined,
      ),
    GoogleIdentityRejected,
  );
});

test("configured company domain is matched case-insensitively", () => {
  assert.equal(
    verifyGoogleProfile(verifiedProfile, " COMPANY.EXAMPLE ").email,
    "priya@company.example",
  );
  assert.throws(
    () =>
      verifyGoogleProfile(
        { ...verifiedProfile, hd: "outside.example" },
        "company.example",
      ),
    GoogleIdentityRejected,
  );
});

test("without a configured domain, any verified Google account can request access", () => {
  const { email } = verifyGoogleProfile(
    { email: "guest@example.net", email_verified: true },
    undefined,
  );
  assert.equal(email, "guest@example.net");
});

test("admin email parsing is case-insensitive and validates configured values", () => {
  assert.deepEqual(
    [...normalizeAdminEmails(" ADMIN@Example.com, staff@example.com , ")],
    ["admin@example.com", "staff@example.com"],
  );
  assert.equal(hasValidAdminEmails("admin@example.com"), true);
  assert.equal(hasValidAdminEmails("not-an-email"), false);
});

test("configured admins are promoted to approved admin on login", async () => {
  let account = {
    id: 2,
    email: "priya@company.example",
    displayName: "Priya Shah",
    role: "staff",
    status: "pending",
    active: true,
  };
  const repository = {
    async findByEmail() {
      return account;
    },
    async createPending() {
      throw new Error("Existing admin should not be inserted as pending.");
    },
    async promoteAdmin(email, displayName) {
      account = {
        ...account,
        email,
        displayName,
        role: "admin",
        status: "approved",
        active: true,
      };
      return account;
    },
  };

  const result = await resolveGoogleAccount(
    verifiedProfile,
    { adminEmails: "PRIYA@company.example" },
    repository,
  );
  assert.equal(result.role, "admin");
  assert.equal(result.status, "approved");
});

test("removed non-admin account cannot obtain a login code", async () => {
  const repository = {
    async findByEmail() {
      return {
        id: 3,
        email: "priya@company.example",
        displayName: "Priya Shah",
        role: "staff",
        status: "removed",
        active: false,
      };
    },
    async createPending() {
      throw new Error("Removed account should not be recreated.");
    },
    async promoteAdmin() {
      throw new Error("This account is not a configured admin.");
    },
  };

  await assert.rejects(
    resolveGoogleAccount(verifiedProfile, {}, repository),
    AccountAccessRemoved,
  );
});
