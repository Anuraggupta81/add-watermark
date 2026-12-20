import assert from "node:assert/strict";
import test from "node:test";
import {
  accessSnapshotMatches,
  canAccessRoute,
  canAdminister,
  canEditSettings,
  canRemoveOrDemoteAdmin,
  canViewBatch,
} from "./access.ts";

test("only admins can edit organization settings", () => {
  assert.equal(canEditSettings("admin"), true);
  assert.equal(canEditSettings("staff"), false);
});

test("admins see all batches and staff see only their own", () => {
  assert.equal(canViewBatch("admin", 1, 2), true);
  assert.equal(canViewBatch("staff", 1, 1), true);
  assert.equal(canViewBatch("staff", 1, 2), false);
});

test("pending and denied users can only read their own status", () => {
  assert.equal(canAccessRoute("limited", "pending", true, "me"), true);
  assert.equal(canAccessRoute("limited", "denied", true, "me"), true);
  assert.equal(canAccessRoute("limited", "pending", true, "protected"), false);
  assert.equal(canAccessRoute("limited", "denied", true, "protected"), false);
  assert.equal(canAccessRoute("limited", "approved", true, "protected"), false);
  assert.equal(canAccessRoute("full", "denied", true, "protected"), false);
  assert.equal(canAccessRoute("full", "approved", true, "protected"), true);
  assert.equal(canAccessRoute("full", "removed", true, "me"), false);
  assert.equal(canAccessRoute("full", "approved", false, "me"), false);
});

test("only active approved admins can manage access", () => {
  assert.equal(canAdminister("admin", "approved", true), true);
  assert.equal(canAdminister("staff", "approved", true), false);
  assert.equal(canAdminister("admin", "pending", true), false);
  assert.equal(canAdminister("admin", "approved", false), false);
});

test("full sessions are revoked when a user's access snapshot changes", () => {
  assert.equal(
    accessSnapshotMatches("admin", "approved", "admin", "approved"),
    true,
  );
  assert.equal(
    accessSnapshotMatches("admin", "approved", "staff", "approved"),
    false,
  );
  assert.equal(
    accessSnapshotMatches("admin", "approved", "admin", "denied"),
    false,
  );
});

test("the last approved admin cannot be removed or demoted", () => {
  assert.equal(canRemoveOrDemoteAdmin("admin", "approved", 1), false);
  assert.equal(canRemoveOrDemoteAdmin("admin", "approved", 2), true);
  assert.equal(canRemoveOrDemoteAdmin("staff", "approved", 1), true);
  assert.equal(canRemoveOrDemoteAdmin("admin", "pending", 1), true);
});
