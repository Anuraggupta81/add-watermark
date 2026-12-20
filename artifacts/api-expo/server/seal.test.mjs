import assert from "node:assert/strict";
import test from "node:test";
import { seal, unseal } from "./seal.ts";

test("sealed values round-trip with the same secret", async () => {
  const token = await seal({ u: "a@example.com", e: 1 }, "secret-one");
  assert.deepEqual(await unseal(token, "secret-one"), { u: "a@example.com", e: 1 });
});

test("sealed values do not open with another secret or when altered", async () => {
  const token = await seal({ u: "a@example.com" }, "secret-one");
  assert.equal(await unseal(token, "secret-two"), null);
  const altered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
  assert.equal(await unseal(altered, "secret-one"), null);
  assert.equal(await unseal("not-a-token", "secret-one"), null);
});
