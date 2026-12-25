import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

const {
  WAITLIST_SIGNUP_ALLOWED_KEYS,
  WAITLIST_SIGNUP_EVENT,
  trackWaitlistSignupIfOk,
  waitlistSignupConsent,
  waitlistSignupEventData,
} = await import(
  pathToFileURL(new URL("src/lib/waitlist-signup-event.ts", root).pathname).href
);

const INSTAGRAM_RECORD = {
  v: 1,
  capturedAt: "2026-11-28T02:11:00.000Z",
  utmSource: "instagram",
  utmMedium: "social",
  utmCampaign: "waitlist-launch",
  utmContent: "bio",
  landingPage:
    "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio",
};

const KIT_CONTRACT_RECORD = {
  v: 1,
  capturedAt: "2026-11-28T02:11:00.000Z",
  utmSource: "instagram",
  utmMedium: "social",
  utmCampaign: "waitlist-launch",
  utmContent: "bio",
  utmTerm: "lease-management",
  landingPage:
    "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio&utm_term=lease-management",
  referrer: "https://www.instagram.com/p/AbC123",
};

const SOURCE_ONLY_RECORD = {
  v: 1,
  capturedAt: "2026-11-28T02:11:00.000Z",
  utmSource: "instagram",
  landingPage:
    "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram",
};

const NO_UTM_RECORD = {
  v: 1,
  capturedAt: "2026-11-28T02:11:00.000Z",
  landingPage: "https://leasemate.singletonsd.com/waitlist/",
};

const MUST_OMIT = [
  "v",
  "capturedAt",
  "utmMedium",
  "utm_medium",
  "utmContent",
  "utm_content",
  "utmTerm",
  "utm_term",
  "landingPage",
  "referrer",
  "email",
  "name",
  "company",
  "submissionId",
  "ip",
];

const SUCCESS_RESULT = { ok: true, id: "accepted-id" };
const SUCCESS_FALLBACK_RESULT = {
  ok: true,
  id: "11111111-1111-4111-8111-111111111111",
};
const VALIDATION_RESULT = {
  ok: false,
  kind: "validation",
  message: "Please check: Email.",
  fields: ["email"],
};
const RETRY_RESULT = {
  ok: false,
  kind: "retry",
  message: "We could not send your request. Please try again shortly.",
  fields: [],
};
const UNAVAILABLE_RESULT = {
  ok: false,
  kind: "unavailable",
  message:
    "We could not reach the server. Check your connection and try again.",
  fields: [],
};

function createTracker(record) {
  const events = [];
  return {
    events,
    tracker: {
      get() {
        return record;
      },
      trackEvent(name, data) {
        events.push({ name, data });
      },
    },
  };
}

function assertAllowedKeysOnly(data) {
  for (const key of Object.keys(data)) {
    assert.ok(
      WAITLIST_SIGNUP_ALLOWED_KEYS.includes(key),
      `unexpected waitlist_signup key: ${key}`,
    );
  }
  for (const key of MUST_OMIT) {
    assert.equal(key in data, false, `must omit ${key}`);
  }
  assert.equal("id" in data, false);
  assert.equal("submissionId" in data, false);
}

test("consent maps from marketingOptIn, not the required privacy checkbox", () => {
  assert.equal(waitlistSignupConsent(true), "opted_in");
  assert.equal(waitlistSignupConsent(false), "not_opted_in");
});

test("Instagram attribution copies only snake_case source and campaign", () => {
  const optedOut = waitlistSignupEventData(false, INSTAGRAM_RECORD);
  assert.deepEqual(optedOut, {
    consent: "not_opted_in",
    utm_source: "instagram",
    utm_campaign: "waitlist-launch",
  });
  assertAllowedKeysOnly(optedOut);

  const optedIn = waitlistSignupEventData(true, INSTAGRAM_RECORD);
  assert.equal(optedIn.consent, "opted_in");
  assert.equal(optedIn.utm_source, "instagram");
  assert.equal(optedIn.utm_campaign, "waitlist-launch");
  assertAllowedKeysOnly(optedIn);
});

test("kit contract record still omits medium, content, term, landingPage, referrer", () => {
  const data = waitlistSignupEventData(true, KIT_CONTRACT_RECORD);
  assert.deepEqual(data, {
    consent: "opted_in",
    utm_source: "instagram",
    utm_campaign: "waitlist-launch",
  });
  assertAllowedKeysOnly(data);
});

test("source-only attribution omits utm_campaign", () => {
  const data = waitlistSignupEventData(false, SOURCE_ONLY_RECORD);
  assert.deepEqual(data, {
    consent: "not_opted_in",
    utm_source: "instagram",
  });
  assert.equal("utm_campaign" in data, false);
  assertAllowedKeysOnly(data);
});

test("no-utm attribution is only consent", () => {
  const data = waitlistSignupEventData(true, NO_UTM_RECORD);
  assert.deepEqual(data, { consent: "opted_in" });
  assert.equal("utm_source" in data, false);
  assert.equal("utm_campaign" in data, false);
  assertAllowedKeysOnly(data);
});

test("null get() and empty UTM strings omit those keys", () => {
  assert.deepEqual(waitlistSignupEventData(false, null), {
    consent: "not_opted_in",
  });
  assert.deepEqual(waitlistSignupEventData(false, undefined), {
    consent: "not_opted_in",
  });
  const empty = waitlistSignupEventData(false, {
    v: 1,
    capturedAt: "2026-11-28T02:11:00.000Z",
    utmSource: "",
    utmCampaign: "",
  });
  assert.deepEqual(empty, { consent: "not_opted_in" });
});

test("submitLead HTTP 202 success fires waitlist_signup once", () => {
  const { events, tracker } = createTracker(INSTAGRAM_RECORD);
  trackWaitlistSignupIfOk(SUCCESS_RESULT, false, tracker);
  assert.equal(events.length, 1);
  assert.equal(events[0].name, WAITLIST_SIGNUP_EVENT);
  assert.deepEqual(events[0].data, {
    consent: "not_opted_in",
    utm_source: "instagram",
    utm_campaign: "waitlist-launch",
  });
  assertAllowedKeysOnly(events[0].data);
});

test("HTTP 202 fallback submission id is not copied onto the event", () => {
  const { events, tracker } = createTracker(NO_UTM_RECORD);
  trackWaitlistSignupIfOk(SUCCESS_FALLBACK_RESULT, true, tracker);
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "waitlist_signup");
  assert.deepEqual(events[0].data, { consent: "opted_in" });
  assert.equal("id" in events[0].data, false);
  assert.doesNotMatch(
    JSON.stringify(events[0].data),
    /11111111-1111-4111-8111-111111111111/,
  );
});

test("4xx validation result does not fire waitlist_signup", () => {
  const { events, tracker } = createTracker(INSTAGRAM_RECORD);
  trackWaitlistSignupIfOk(VALIDATION_RESULT, true, tracker);
  assert.equal(events.length, 0);
});

test("5xx retry result does not fire waitlist_signup", () => {
  const { events, tracker } = createTracker(INSTAGRAM_RECORD);
  trackWaitlistSignupIfOk(RETRY_RESULT, true, tracker);
  assert.equal(events.length, 0);
});

test("network unavailable result does not fire waitlist_signup", () => {
  const { events, tracker } = createTracker(INSTAGRAM_RECORD);
  trackWaitlistSignupIfOk(UNAVAILABLE_RESULT, false, tracker);
  assert.equal(events.length, 0);
});

function countCalls(source, name) {
  return (source.match(new RegExp(`${name}\\(`, "g")) ?? []).length;
}

function islandSuccessBlock(island) {
  const successBlock = island.match(/if \(result\.ok\) \{[\s\S]*?return;\s*\}/);
  assert.ok(successBlock, "result.ok success block must exist");
  return successBlock[0];
}

test("client validation never calls submitLead or waitlist_signup", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const onInvalid = island.slice(
    island.indexOf("function onInvalid"),
    island.indexOf("async function onValidSubmit"),
  );
  assert.match(onInvalid, /function onInvalid/);
  assert.doesNotMatch(
    onInvalid,
    /submitLead|trackWaitlistSignupIfOk|trackEvent\(|waitlist_signup/,
  );
});

test("Turnstile failure never calls submitLead or waitlist_signup", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const onValid = island.slice(
    island.indexOf("async function onValidSubmit"),
    island.indexOf("const submitting ="),
  );
  const turnstileBlock = onValid.slice(
    onValid.indexOf("if (!turnstileToken)"),
    onValid.indexOf('dispatch({ type: "submit" })'),
  );
  assert.match(turnstileBlock, /Please complete the verification check/);
  assert.match(turnstileBlock, /return;/);
  assert.doesNotMatch(
    turnstileBlock,
    /submitLead|trackWaitlistSignupIfOk|trackEvent\(/,
  );
  assert.equal(countCalls(turnstileBlock, "trackWaitlistSignupIfOk"), 0);
});

test("island production path fires the helper once on success only", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const onValid = island.slice(
    island.indexOf("async function onValidSubmit"),
    island.indexOf("const submitting ="),
  );
  assert.equal(
    countCalls(island, "trackWaitlistSignupIfOk"),
    1,
    "island must call the tested helper exactly once",
  );
  assert.equal(countCalls(onValid, "trackWaitlistSignupIfOk"), 1);

  const beforeSubmit = onValid.slice(
    0,
    onValid.indexOf("const result = await submitLeadRequest"),
  );
  assert.equal(countCalls(beforeSubmit, "trackWaitlistSignupIfOk"), 0);
  assert.doesNotMatch(beforeSubmit, /trackEvent\(/);

  const successBlock = islandSuccessBlock(onValid);
  assert.equal(
    countCalls(successBlock, "trackWaitlistSignupIfOk"),
    1,
    "success block must fire waitlist_signup exactly once",
  );
  assert.equal(
    countCalls(successBlock, "trackEvent"),
    0,
    "success block must not call trackEvent directly",
  );
  assert.match(
    successBlock,
    /trackWaitlistSignupIfOk\(result, values\.marketingOptIn, \{\s*get,\s*trackEvent,\s*\}\)/,
  );

  const afterSuccess = onValid.slice(
    onValid.indexOf(successBlock) + successBlock.length,
  );
  assert.equal(countCalls(afterSuccess, "trackWaitlistSignupIfOk"), 0);
  assert.doesNotMatch(afterSuccess, /trackEvent\(/);

  const withSecondCall = successBlock.replace(
    "trackWaitlistSignupIfOk(",
    "trackWaitlistSignupIfOk(result, true, tracker);\n      trackWaitlistSignupIfOk(",
  );
  assert.equal(
    countCalls(withSecondCall, "trackWaitlistSignupIfOk"),
    2,
    "a second event call in the success block must fail the exact-once check",
  );
});

test("waitlist island imports kit get/trackEvent and does not parse UTMs inline", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const helper = await readFile(
    new URL("src/lib/waitlist-signup-event.ts", root),
    "utf8",
  );
  assert.match(island, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(island, /\bbuildLeadRequest\b/);
  assert.match(island, /\bget\b/);
  assert.match(island, /\btrackEvent\b/);
  assert.match(island, /\bmapStatusToKind\b/);
  assert.match(island, /\breportFormSubmitFailed\b/);
  assert.match(
    island,
    /import \{ trackWaitlistSignupIfOk \} from ["']\.\.\/lib\/waitlist-signup-event["']/,
  );
  assert.doesNotMatch(island, /waitlistSignupEventData\(/);
  assert.doesNotMatch(island, /sessionStorage/);
  assert.doesNotMatch(island, /location\.search|URLSearchParams/);
  assert.doesNotMatch(island, /capture\(/);
  assert.doesNotMatch(island, /\bsubmitLead\(/);
  assert.doesNotMatch(helper, /sessionStorage/);
  assert.doesNotMatch(helper, /location\.search|URLSearchParams/);
  assert.doesNotMatch(helper, /capture\(/);
  assert.match(helper, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(
    helper,
    /tracker\.trackEvent\(\s*WAITLIST_SIGNUP_EVENT,\s*waitlistSignupEventData\(marketingOptIn, tracker\.get\(\)\),\s*\)/,
  );
});
