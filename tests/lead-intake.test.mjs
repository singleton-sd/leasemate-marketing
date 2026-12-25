import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

const {
  FETCH_TIMEOUT_MS,
  LEAD_BODY_MAX_BYTES,
  LEAD_CONSENT_TEXT_VERSION,
  LEAD_INTAKE_URL,
  LEAD_MESSAGE_MAX,
  LEAD_PRODUCT,
  LEAD_SOURCE_SITE,
  LEAD_WAITLIST_FEATURE,
  buildLeadRequest,
  contactRolePrefix,
  leadAttemptFingerprint,
  leadRequestBytes,
  mapLeadHttpError,
  leadRetryDisposition,
  sourcePageFromLocation,
  submissionIdForAttempt,
  submitLeadRequest,
} = await import(
  pathToFileURL(new URL("src/lib/lead-intake.ts", root).pathname).href
);

const { SAFE_MESSAGE_MAX } = await import(
  pathToFileURL(new URL("src/lib/contact-form-schema.ts", root).pathname).href
);

const SUBMISSION_ID = "550e8400-e29b-41d4-a716-446655440000";

function contactInput(overrides = {}) {
  return {
    formType: "contact",
    submissionId: SUBMISSION_ID,
    name: "Ada Lovelace",
    email: "Ada@Example.com",
    company: "Analytical Engines",
    phone: "+61 400 000 000",
    message: "Please get in touch about a house lease.",
    role: "House owner",
    consent: true,
    marketingOptIn: false,
    turnstileToken: "test-turnstile-token",
    website: "",
    sourcePage: "/contact",
    ...overrides,
  };
}

function waitlistInput(overrides = {}) {
  return contactInput({
    formType: "waitlist",
    message: "",
    role: undefined,
    phone: "",
    sourcePage: "/waitlist",
    ...overrides,
  });
}

test("contact payload matches the job-kit lead schema fields", () => {
  const body = buildLeadRequest(contactInput());

  assert.equal(body.sourceSite, LEAD_SOURCE_SITE);
  assert.equal(body.sourceSite, "https://leasemate.singletonsd.com");
  assert.equal(body.sourcePage, "/contact");
  assert.equal(body.submissionId, SUBMISSION_ID);
  assert.equal(body.name, "Ada Lovelace");
  assert.equal(body.email, "ada@example.com");
  assert.equal(body.company, "Analytical Engines");
  assert.equal(body.phone, "+61 400 000 000");
  assert.equal(body.consent, true);
  assert.equal(body.consentTextVersion, LEAD_CONSENT_TEXT_VERSION);
  assert.equal(body.consentTextVersion, "leasemate-privacy-2026-11-23");
  assert.equal(body.marketingOptIn, false);
  assert.equal(body.turnstileToken, "test-turnstile-token");
  assert.equal(body.formType, "contact");
  assert.equal(body.product, LEAD_PRODUCT);
  assert.equal(body.product, "leasemate");
  assert.match(body.message, /I am a… House owner/);
  assert.match(body.message, /Please get in touch about a house lease\./);
  assert.equal("role" in body, false);
  assert.equal("website" in body && body.website !== undefined, false);
  assert.equal("feature" in body && body.feature !== undefined, false);
  assert.ok(leadRequestBytes(body) < LEAD_BODY_MAX_BYTES);
});

test("waitlist payload requires product and feature", () => {
  const body = buildLeadRequest(waitlistInput({ company: "" }));

  assert.equal(body.formType, "waitlist");
  assert.equal(body.product, "leasemate");
  assert.equal(body.feature, LEAD_WAITLIST_FEATURE);
  assert.equal(body.feature, "waitlist");
  assert.equal(body.sourcePage, "/waitlist");
  assert.equal(body.message, undefined);
  assert.equal(body.company, undefined);
  assert.equal(body.phone, undefined);
  assert.deepEqual(
    Object.keys(body).sort(),
    [
      "consent",
      "consentTextVersion",
      "email",
      "feature",
      "formType",
      "marketingOptIn",
      "name",
      "product",
      "sourcePage",
      "sourceSite",
      "submissionId",
      "turnstileToken",
    ].sort(),
  );
});

test("omits empty optional fields and keeps honeypot only when filled", () => {
  const emptyHoneypot = buildLeadRequest(
    contactInput({ company: "  ", phone: " ", website: "" }),
  );
  assert.equal(emptyHoneypot.company, undefined);
  assert.equal(emptyHoneypot.phone, undefined);
  assert.equal(emptyHoneypot.website, undefined);

  const spam = buildLeadRequest(
    contactInput({ website: "https://spam.example" }),
  );
  assert.equal(spam.website, "https://spam.example");
});

test("prefixed contact message stays within LEAD_MESSAGE_MAX", () => {
  const role = "Agent / house manager";
  const prefix = contactRolePrefix(role);
  const body = buildLeadRequest(
    contactInput({
      role,
      message: "x".repeat(LEAD_MESSAGE_MAX),
    }),
  );

  assert.ok(body.message);
  assert.equal(body.message.length, LEAD_MESSAGE_MAX);
  assert.equal(body.message.startsWith(prefix), true);
  assert.equal(SAFE_MESSAGE_MAX + prefix.length, LEAD_MESSAGE_MAX);
  assert.ok(SAFE_MESSAGE_MAX < LEAD_MESSAGE_MAX);
});

test("sourcePage strips Astro preview base and trailing slashes", () => {
  assert.equal(sourcePageFromLocation("/contact/", "/"), "/contact");
  assert.equal(
    sourcePageFromLocation("/pr-preview/pr-9/contact/", "/pr-preview/pr-9/"),
    "/contact",
  );
  assert.equal(sourcePageFromLocation("/waitlist/", "/"), "/waitlist");
  assert.equal(sourcePageFromLocation("/", "/"), "/");
});

test("sourcePageFromLocation requires a slash boundary on the base prefix", () => {
  assert.equal(
    sourcePageFromLocation("/pr-preview/pr-90/contact/", "/pr-preview/pr-9/"),
    "/pr-preview/pr-90/contact",
  );
  assert.equal(
    sourcePageFromLocation("/pr-preview/pr-9/contact/", "/pr-preview/pr-9/"),
    "/contact",
  );
});

test("maps 400 field paths, 404 function_disabled, and retry statuses", () => {
  const invalid = mapLeadHttpError(400, {
    error: "payload_invalid",
    details: ["email", "consent"],
  });
  assert.equal(invalid.kind, "validation");
  assert.match(invalid.message, /Email/);
  assert.match(invalid.message, /Consent/);
  assert.deepEqual(invalid.fields, ["email", "consent"]);

  const tooLarge = mapLeadHttpError(413, { error: "payload_too_large" });
  assert.equal(tooLarge.kind, "validation");
  assert.match(tooLarge.message, /shorten the message/i);
  assert.deepEqual(tooLarge.fields, ["message"]);

  const media = mapLeadHttpError(415, { error: "unsupported_media_type" });
  assert.equal(media.kind, "retry");
  assert.match(media.message, /try again/i);

  const disabled = mapLeadHttpError(404, { error: "function_disabled" });
  assert.equal(disabled.kind, "unavailable");
  assert.match(disabled.message, /temporarily unavailable/i);

  for (const status of [403, 409, 429, 500, 503]) {
    const retry = mapLeadHttpError(status, { error: "turnstile_failed" });
    assert.equal(retry.kind, "retry", `status ${status}`);
    assert.match(retry.message, /try again/i);
    assert.equal(retry.status, status, `status ${status}`);
    assert.equal(retry.code, "turnstile_failed", `status ${status}`);
  }
});

test("403 turnstile_failed and 409 reset the widget and rotate submissionId; 500 keeps both", () => {
  const failed = leadRetryDisposition(
    mapLeadHttpError(403, { error: "turnstile_failed" }),
  );
  assert.equal(failed.resetTurnstile, true);
  assert.equal(failed.rotateSubmissionId, true);

  const conflict = leadRetryDisposition(
    mapLeadHttpError(409, { error: "idempotency_payload_conflict" }),
  );
  assert.equal(conflict.resetTurnstile, true);
  assert.equal(conflict.rotateSubmissionId, true);

  for (const status of [500, 503]) {
    const kept = leadRetryDisposition(
      mapLeadHttpError(status, { error: "upstream" }),
    );
    assert.equal(kept.resetTurnstile, false, `status ${status}`);
    assert.equal(kept.rotateSubmissionId, false, `status ${status}`);
  }

  const other403 = leadRetryDisposition(
    mapLeadHttpError(403, { error: "forbidden" }),
  );
  assert.equal(other403.resetTurnstile, false);
  assert.equal(other403.rotateSubmissionId, false);

  const blank403 = leadRetryDisposition(mapLeadHttpError(403, {}));
  assert.equal(blank403.resetTurnstile, false);
  assert.equal(blank403.rotateSubmissionId, false);

  const failed500 = leadRetryDisposition(
    mapLeadHttpError(500, { error: "turnstile_failed" }),
  );
  assert.equal(failed500.resetTurnstile, false);
  assert.equal(failed500.rotateSubmissionId, false);
});

test("leadAttemptFingerprint omits Turnstile token and submissionId", () => {
  const first = leadAttemptFingerprint(contactInput());
  const retokened = leadAttemptFingerprint(
    contactInput({
      turnstileToken: "a-different-token",
      submissionId: "11111111-1111-4111-8111-111111111111",
    }),
  );
  assert.equal(first, retokened);
  assert.doesNotMatch(first, /test-turnstile-token|a-different-token/);
  assert.doesNotMatch(first, /550e8400-e29b-41d4-a716-446655440000/);
  assert.doesNotMatch(first, /11111111-1111-4111-8111-111111111111/);
});

test("retries reuse submissionId until the form payload changes", () => {
  const first = leadAttemptFingerprint(contactInput());
  const kept = submissionIdForAttempt(SUBMISSION_ID, null, first);
  assert.equal(kept.submissionId, SUBMISSION_ID);
  assert.equal(kept.rotated, false);

  const retry = submissionIdForAttempt(SUBMISSION_ID, first, first);
  assert.equal(retry.submissionId, SUBMISSION_ID);
  assert.equal(retry.rotated, false);

  const edited = leadAttemptFingerprint(
    contactInput({ message: "A different enquiry." }),
  );
  const rotated = submissionIdForAttempt(SUBMISSION_ID, first, edited);
  assert.notEqual(rotated.submissionId, SUBMISSION_ID);
  assert.match(rotated.submissionId, /^[0-9a-f-]{36}$/i);
  assert.equal(rotated.rotated, true);
});

test("submitLeadRequest posts JSON under 16 KB to the shared API", async () => {
  const posts = [];
  const fetchImpl = async (url, init) => {
    posts.push({ url, init });
    return new Response(JSON.stringify({ id: SUBMISSION_ID }), {
      status: 202,
      headers: { "Content-Type": "application/json" },
    });
  };

  const body = buildLeadRequest(contactInput());
  const result = await submitLeadRequest(body, fetchImpl);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.id, SUBMISSION_ID);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, LEAD_INTAKE_URL);
  assert.equal(posts[0].init.method, "POST");
  assert.equal(posts[0].init.credentials, "omit");
  assert.equal(posts[0].init.headers["Content-Type"], "application/json");
  const sent = JSON.parse(posts[0].init.body);
  assert.equal(sent.formType, "contact");
  assert.equal(sent.sourceSite, LEAD_SOURCE_SITE);
  assert.ok(
    Buffer.byteLength(posts[0].init.body, "utf8") < LEAD_BODY_MAX_BYTES,
  );
});

test("submitLeadRequest treats 409 as a retry error", async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ error: "idempotency_payload_conflict" }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    });
  const result = await submitLeadRequest(
    buildLeadRequest(contactInput()),
    fetchImpl,
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.kind, "retry");
    assert.match(result.message, /try again/i);
  }
});

test("submitLeadRequest treats function_disabled as unavailable", async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ error: "function_disabled" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  const result = await submitLeadRequest(
    buildLeadRequest(contactInput()),
    fetchImpl,
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.kind, "unavailable");
    assert.match(result.message, /temporarily unavailable/i);
  }
});

test("submitLeadRequest times out with AbortSignal.timeout and TimeoutError", async () => {
  const source = await readFile(
    new URL("src/lib/lead-intake.ts", root),
    "utf8",
  );
  assert.match(source, /typeof AbortSignal\.timeout === ["']function["']/);
  assert.match(source, /AbortSignal\.timeout\(/);
  assert.match(
    source,
    /controller\.abort\(new DOMException\(["']Timeout["'],\s*["']TimeoutError["']\)\)/,
  );
  assert.equal(FETCH_TIMEOUT_MS, 15_000);

  const result = await submitLeadRequest(
    buildLeadRequest(contactInput()),
    async (_url, init) => {
      assert.equal(init.signal instanceof AbortSignal, true);
      assert.notEqual(init.signal, null);
      throw new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      );
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 0);
    assert.equal(result.code, "timeout");
    assert.match(result.message, /temporarily unavailable/i);
  }
});

test("submitLeadRequest still treats AbortError as a timeout", async () => {
  const result = await submitLeadRequest(
    buildLeadRequest(contactInput()),
    async () => {
      throw new DOMException("The operation was aborted", "AbortError");
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 0);
    assert.equal(result.code, "timeout");
    assert.match(result.message, /temporarily unavailable/i);
  }
});

test("submitLeadRequest still treats TimeoutError on error.cause as a timeout", async () => {
  const result = await submitLeadRequest(
    buildLeadRequest(contactInput()),
    async () => {
      throw new Error("fetch failed", {
        cause: new DOMException("Timeout", "TimeoutError"),
      });
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 0);
    assert.equal(result.code, "timeout");
    assert.match(result.message, /temporarily unavailable/i);
  }
});

test("submitLeadRequest falls back when AbortSignal.timeout is missing", async () => {
  const originalTimeout = AbortSignal.timeout;
  const originalSetTimeout = globalThis.setTimeout;
  let fetchCalls = 0;

  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  assert.notEqual(typeof AbortSignal.timeout, "function");

  globalThis.setTimeout = (handler, _ms, ...args) =>
    originalSetTimeout(handler, 0, ...args);

  try {
    const success = await submitLeadRequest(
      buildLeadRequest(contactInput()),
      async (_url, init) => {
        fetchCalls += 1;
        assert.equal(init.signal instanceof AbortSignal, true);
        assert.notEqual(init.signal, null);
        return new Response(JSON.stringify({ id: SUBMISSION_ID }), {
          status: 202,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    assert.equal(fetchCalls, 1);
    assert.equal(success.ok, true);
    if (success.ok) assert.equal(success.id, SUBMISSION_ID);

    const hang = await submitLeadRequest(
      buildLeadRequest(contactInput()),
      async (_url, init) => {
        fetchCalls += 1;
        assert.equal(init.signal instanceof AbortSignal, true);
        assert.notEqual(init.signal, null);
        return new Promise((_, reject) => {
          const onAbort = () => {
            const reason = init.signal.reason;
            reject(
              reason instanceof Error
                ? reason
                : new DOMException("Timeout", "TimeoutError"),
            );
          };
          if (init.signal.aborted) {
            onAbort();
            return;
          }
          init.signal.addEventListener("abort", onAbort, { once: true });
        });
      },
    );
    assert.equal(fetchCalls, 2);
    assert.equal(hang.ok, false);
    if (!hang.ok) {
      assert.equal(hang.status, 0);
      assert.equal(hang.code, "timeout");
      assert.match(hang.message, /temporarily unavailable/i);
    }
  } finally {
    Object.defineProperty(AbortSignal, "timeout", {
      configurable: true,
      writable: true,
      value: originalTimeout,
    });
    globalThis.setTimeout = originalSetTimeout;
  }
});
