import assert from "node:assert/strict";
import test from "node:test";
import { buildOAuthReturnUrl } from "./oauth-return.ts";

test("web OAuth returns only to the fixed same-origin web callback", () => {
  const target = new URL(
    buildOAuthReturnUrl("web", "https://logo-watermark.replit.app", {
      kind: "code",
      code: "c".repeat(43),
    }),
  );

  assert.equal(target.origin, "https://logo-watermark.replit.app");
  assert.equal(target.pathname, "/web-auth/callback");
  assert.equal(target.searchParams.has("code"), true);
  assert.equal(target.searchParams.has("token"), false);
});

test("web OAuth errors return to the same fixed callback", () => {
  const target = new URL(
    buildOAuthReturnUrl("web", "https://logo-watermark.replit.app", {
      kind: "error",
      error: "cancelled",
    }),
  );

  assert.equal(target.origin, "https://logo-watermark.replit.app");
  assert.equal(target.pathname, "/web-auth/callback");
  assert.equal(target.searchParams.get("error"), "cancelled");
});

test("mobile OAuth keeps the existing fixed deep link", () => {
  const target = new URL(
    buildOAuthReturnUrl("mobile", null, {
      kind: "error",
      error: "cancelled",
    }),
  );

  assert.equal(target.protocol, "photowatermarker:");
  assert.equal(target.hostname, "auth");
  assert.equal(target.pathname, "/callback");
  assert.equal(target.searchParams.get("error"), "cancelled");
});

test("web OAuth rejects an origin containing a path or non-HTTPS scheme", () => {
  assert.throws(() =>
    buildOAuthReturnUrl("web", "https://example.invalid/untrusted", {
      kind: "error",
      error: "sign_in_failed",
    }),
  );
  assert.throws(() =>
    buildOAuthReturnUrl("web", "http://example.invalid", {
      kind: "error",
      error: "sign_in_failed",
    }),
  );
});
