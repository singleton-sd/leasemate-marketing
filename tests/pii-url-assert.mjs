import assert from "node:assert/strict";

/** Same keys as `src/lib/form-query-sync.ts` `PII_QUERY_PARAM_NAMES`. */
export const PII_QUERY_PARAM_NAMES = [
  "name",
  "email",
  "phone",
  "company",
  "message",
];

const DEFAULT_PROBE_NAME = "Pii Probe Ada";
const DEFAULT_PROBE_EMAIL = "pii-probe-ada@example.com";

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Fail if a history/location URL contains contact PII query keys or values.
 * `?role=` is allowed. Encoded leaks (`Pii+Probe+Ada`, `%40`) must fail.
 */
export function assertNoContactPii(url, options = {}) {
  const {
    origin = "https://leasemate.singletonsd.com",
    probeName = DEFAULT_PROBE_NAME,
    probeEmail = DEFAULT_PROBE_EMAIL,
    label = "URL",
  } = typeof options === "string" ? { label: options } : options;
  const u = new URL(String(url), origin);
  for (const key of PII_QUERY_PARAM_NAMES) {
    assert.equal(u.searchParams.has(key), false, `${label} has ${key}=`);
  }
  const decodedValues = [...u.searchParams.values()];
  const nameRe = new RegExp(escapeRegExp(probeName), "i");
  const emailRe = new RegExp(escapeRegExp(probeEmail), "i");
  for (const value of decodedValues) {
    assert.doesNotMatch(value, nameRe, `${label} leaked name in query value`);
    assert.doesNotMatch(value, emailRe, `${label} leaked email in query value`);
  }
}
