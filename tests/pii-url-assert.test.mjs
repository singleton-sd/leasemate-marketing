import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
  PII_QUERY_PARAM_NAMES,
  assertNoContactPii,
} from "./pii-url-assert.mjs";

test("role-only URLs are allowed", () => {
  assertNoContactPii("https://leasemate.singletonsd.com/contact/?role=owner", {
    label: "role-only",
  });
});

test("decoded query values must not contain the probe name or email", () => {
  assert.throws(
    () =>
      assertNoContactPii(
        "https://leasemate.singletonsd.com/contact/?role=Pii+Probe+Ada",
        { label: "role value" },
      ),
    /leaked name/,
  );
});

test("encoded name/email query keys fail (main ContactFormIsland leak shape)", () => {
  const leaked =
    "https://leasemate.singletonsd.com/contact/?name=Pii+Probe+Ada&email=pii-probe-ada%40example.com&role=owner";
  assert.equal(new URL(leaked).searchParams.get("name"), "Pii Probe Ada");
  assert.equal(
    new URL(leaked).searchParams.get("email"),
    "pii-probe-ada@example.com",
  );
  assert.throws(
    () => assertNoContactPii(leaked, { label: "encoded leak" }),
    /has name=/,
  );
});

test("PII_QUERY_PARAM_NAMES is the contact PII set", async () => {
  const lib = await import(
    pathToFileURL(
      new URL("../src/lib/form-query-sync.ts", import.meta.url).pathname,
    ).href
  );
  assert.deepEqual(
    [...PII_QUERY_PARAM_NAMES],
    ["name", "email", "phone", "company", "message"],
  );
  assert.deepEqual([...lib.PII_QUERY_PARAM_NAMES], [...PII_QUERY_PARAM_NAMES]);
});
