import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

import {
  ATTRIBUTION_STORAGE_KEY,
  buildLeadRequest,
  capture,
  sanitiseLandingPage,
} from "@singleton-sd/analytics-kit";

const { WAITLIST_CONSENT_TEXT_VERSION } = await import(
  pathToFileURL(
    new URL("../src/lib/waitlist-consent.ts", import.meta.url).pathname,
  ).href
);

const WAITLIST_UTM_URL =
  "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio";

const SUBMISSION_ID = "550e8400-e29b-41d4-a716-446655440000";

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function waitlistLeadFields() {
  return {
    sourceSite: "https://leasemate.singletonsd.com",
    sourcePage: "/waitlist",
    submissionId: SUBMISSION_ID,
    name: "Ada Lovelace",
    email: "ada@example.com",
    consent: true,
    consentTextVersion: "leasemate-waitlist-notice-2026-11-29c",
    marketingOptIn: false,
    turnstileToken: "test-turnstile-token",
    formType: "waitlist",
    product: "leasemate",
    feature: "waitlist",
  };
}

function assertNoLoneSurrogates(value, label) {
  if (typeof value === "string") {
    assert.doesNotMatch(value, LONE_SURROGATE, `${label} has a lone surrogate`);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      assertNoLoneSurrogates(nested, `${label}.${key}`);
    }
  }
}

function memoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    getItem(key) {
      return Object.hasOwn(store, key) ? store[key] : null;
    },
    setItem(key, value) {
      store[key] = String(value);
    },
    removeItem(key) {
      delete store[key];
    },
  };
}

function waitlistBranchProperties(schema) {
  const branch = schema.oneOf.find(
    (entry) => entry.properties?.formType?.const === "waitlist",
  );
  assert.ok(branch, "job-kit fixture is missing the waitlist oneOf branch");
  return branch.properties;
}

function assertWaitlistBodyKeys(body, properties) {
  for (const key of Object.keys(body)) {
    assert.ok(
      Object.hasOwn(properties, key),
      `unexpected waitlist POST key: ${key}`,
    );
  }
  assert.equal("capturedAt" in body, false);
  assert.equal("v" in body, false);
  assert.equal("marketingConsentTextVersion" in body, false);
}

test("job-kit waitlist schema fixture spells out attribution fields", async () => {
  const schema = JSON.parse(
    await readFile(
      new URL("./fixtures/lead-request.draft7.json", import.meta.url),
      "utf8",
    ),
  );
  const properties = waitlistBranchProperties(schema);
  for (const key of [
    "utmSource",
    "utmMedium",
    "utmCampaign",
    "utmContent",
    "utmTerm",
    "landingPage",
    "referrer",
  ]) {
    assert.ok(Object.hasOwn(properties, key), `missing schema field ${key}`);
  }
  assert.equal(Object.hasOwn(properties, "capturedAt"), false);
  assert.equal(Object.hasOwn(properties, "v"), false);
  assert.equal(Object.hasOwn(properties, "marketingConsentTextVersion"), false);
});

test("analytics-kit waitlist body matches the Instagram UTM URL and job-kit keys", async () => {
  const schema = JSON.parse(
    await readFile(
      new URL("./fixtures/lead-request.draft7.json", import.meta.url),
      "utf8",
    ),
  );
  const properties = waitlistBranchProperties(schema);
  const storage = memoryStorage();
  const options = { storage, href: WAITLIST_UTM_URL };
  capture(options);

  const body = buildLeadRequest(waitlistLeadFields(), options);

  assert.equal(body.utmSource, "instagram");
  assert.equal(body.utmMedium, "social");
  assert.equal(body.utmCampaign, "waitlist-launch");
  assert.equal(body.utmContent, "bio");
  assert.equal("utmTerm" in body, false);
  assert.equal(body.landingPage, sanitiseLandingPage(WAITLIST_UTM_URL));
  assert.equal(
    body.landingPage,
    "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio",
  );
  assert.equal("referrer" in body, false);
  assert.equal(body.sourcePage, "/waitlist");
  assert.equal(body.sourceSite, "https://leasemate.singletonsd.com");
  assert.equal(body.formType, "waitlist");
  assert.equal(body.product, "leasemate");
  assert.equal(body.feature, "waitlist");
  assert.equal(body.consent, true);
  assert.equal(
    body.consentTextVersion,
    "leasemate-waitlist-notice-2026-11-29c",
  );
  assert.equal(body.marketingOptIn, false);
  assertWaitlistBodyKeys(body, properties);

  const stored = JSON.parse(storage.getItem(ATTRIBUTION_STORAGE_KEY) ?? "null");
  assert.equal(stored.v, 1);
  assert.ok(stored.capturedAt);
  assert.equal("capturedAt" in body, false);
  assert.equal("v" in body, false);
});

test("utm_campaign of 149 ASCII plus an emoji yields a payload with no lone surrogates", () => {
  const campaign = `${"a".repeat(149)}😀`;
  assert.equal(campaign.length, 151);
  const href = `https://leasemate.singletonsd.com/waitlist/?utm_campaign=${encodeURIComponent(campaign)}`;
  const storage = memoryStorage();
  const options = { storage, href };
  capture(options);

  const body = buildLeadRequest(waitlistLeadFields(), options);
  const clipped = `${"a".repeat(149)}\uFFFD`;
  assert.equal(clipped.length, 150);
  assert.equal(body.utmCampaign, clipped);
  assertNoLoneSurrogates(body, "lead payload");

  const stored = JSON.parse(storage.getItem(ATTRIBUTION_STORAGE_KEY) ?? "null");
  assert.equal(stored?.utmCampaign, clipped);
  assertNoLoneSurrogates(stored, "attribution payload");
});

test("waitlist island posts through analytics-kit with no inline UTM code", async () => {
  const island = await readFile(
    new URL("../src/components/WaitlistFormIsland.tsx", import.meta.url),
    "utf8",
  );
  const captureComponent = await readFile(
    new URL("../src/components/AttributionCapture.astro", import.meta.url),
    "utf8",
  );
  assert.equal(
    WAITLIST_CONSENT_TEXT_VERSION,
    "leasemate-waitlist-notice-2026-11-29c",
  );
  assert.match(island, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(island, /buildLeadRequest\(/);
  assert.match(island, /submitLeadRequest\(/);
  assert.match(island, /WAITLIST_CONSENT_TEXT_VERSION/);
  assert.doesNotMatch(island, /sessionStorage/);
  assert.doesNotMatch(island, /location\.search|URLSearchParams/);
  assert.doesNotMatch(island, /utmSource\s*=/);
  assert.doesNotMatch(island, /marketingConsentTextVersion/);
  assert.doesNotMatch(island, /\bsubmitLead\(/);
  assert.match(island, /trackWaitlistSignupIfOk\(/);
  assert.match(island, /\bget\b/);
  assert.match(island, /\btrackEvent\b/);
  assert.match(captureComponent, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(captureComponent, /capture\(\)/);
  assert.doesNotMatch(captureComponent, /sessionStorage/);
  assert.doesNotMatch(captureComponent, /initAnalytics\(/);
});
