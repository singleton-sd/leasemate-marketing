import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

const FAKE_COLLECTOR_URL = "https://faro-collector.test.example/collect/fake";
const FAKE_PAGE = "leasemate-waitlist";
const FORBIDDEN_PAYLOAD_KEYS = [
  "email",
  "name",
  "company",
  "phone",
  "message",
  "website",
  "turnstileToken",
  "token",
  "submissionId",
  "id",
];

const FAIL_KIND_CASES = [
  {
    label: "network from fetch reject",
    result: { status: 0, code: "network" },
    kind: "network",
    status: "0",
  },
  {
    label: "network from 15s abort",
    result: { status: 0, code: "timeout" },
    kind: "network",
    status: "0",
  },
  {
    label: "rate_limit from HTTP 429",
    result: { status: 429, code: "rate_limited" },
    kind: "rate_limit",
    status: "429",
  },
  {
    label: "validation from HTTP 400",
    result: { status: 400, code: "payload_invalid" },
    kind: "validation",
    status: "400",
  },
  {
    label: "validation from HTTP 413",
    result: { status: 413, code: "payload_too_large" },
    kind: "validation",
    status: "413",
  },
  {
    label: "turnstile from HTTP 403 turnstile_failed",
    result: { status: 403, code: "turnstile_failed" },
    kind: "turnstile",
    status: "403",
  },
  {
    label: "server from HTTP 403 origin_not_allowed",
    result: { status: 403, code: "origin_not_allowed" },
    kind: "server",
    status: "403",
  },
  {
    label: "server from HTTP 404",
    result: { status: 404, code: "not_found" },
    kind: "server",
    status: "404",
  },
  {
    label: "server from HTTP 415",
    result: { status: 415, code: "unsupported_media_type" },
    kind: "server",
    status: "415",
  },
  {
    label: "server from HTTP 500",
    result: { status: 500, code: "upstream" },
    kind: "server",
    status: "500",
  },
];

function faroHref() {
  return pathToFileURL(new URL("src/lib/faro.ts", root).pathname).href;
}

async function loadFaro() {
  return import(faroHref());
}

function countCalls(source, name) {
  return (source.match(new RegExp(`${name}\\(`, "g")) ?? []).length;
}

function onValidSubmitSource(island) {
  const start = island.indexOf("async function onValidSubmit");
  const end = island.indexOf("const submitting =");
  assert.ok(start >= 0, "onValidSubmit must exist");
  assert.ok(end > start, "submitting marker must follow onValidSubmit");
  return island.slice(start, end);
}

function islandSuccessBlock(onValid) {
  const successBlock = onValid.match(
    /if \(result\.ok\) \{[\s\S]*?return;\s*\}/,
  );
  assert.ok(successBlock, "result.ok success block must exist");
  return successBlock[0];
}

function assertPayloadShape(attributes) {
  assert.deepEqual(Object.keys(attributes).sort(), ["kind", "page", "status"]);
  for (const key of FORBIDDEN_PAYLOAD_KEYS) {
    assert.equal(key in attributes, false, `must omit ${key}`);
  }
  assert.equal(typeof attributes.kind, "string");
  assert.equal(typeof attributes.page, "string");
  assert.equal(typeof attributes.status, "string");
  assert.notEqual(attributes.page, "test");
}

function mockFaroClient(events) {
  return {
    api: {
      pushEvent(name, attributes, _domain, options) {
        events.push({ name, attributes, options });
      },
    },
  };
}

function createFaroHarness(faro, overrides = {}) {
  const events = [];
  const inits = [];

  class SessionInstrumentation {
    name = "session";
  }

  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    environment: "dev",
    SessionInstrumentation,
    initializeFaro(config) {
      inits.push(config);
      return mockFaroClient(events);
    },
    ...overrides,
  });

  return { events, inits, SessionInstrumentation };
}

function createAsyncFaroHarness(faro, overrides = {}) {
  const events = [];
  const inits = [];
  let releaseImport = () => {};
  const importReady = new Promise((resolve) => {
    releaseImport = resolve;
  });

  class SessionInstrumentation {
    name = "session";
  }

  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    environment: "dev",
    SessionInstrumentation,
    async importSdk() {
      await importReady;
      return {
        SessionInstrumentation,
        initializeFaro(config) {
          inits.push(config);
          return mockFaroClient(events);
        },
      };
    },
    ...overrides,
  });

  return { events, inits, SessionInstrumentation, releaseImport };
}

function assertSkipDedupe(event) {
  assert.equal(event.options?.skipDedupe, true);
}

const DIRTY_WAITLIST_URL =
  "https://leasemate.test/waitlist/?role=owner&email=victim%40example.com&utm_source=ig#frag";
const PII_EMAIL = /victim%40example\.com|victim@example\.com/i;

function stringLeaves(value, acc = []) {
  if (typeof value === "string") {
    acc.push(value);
    return acc;
  }
  if (Array.isArray(value)) {
    for (const entry of value) stringLeaves(entry, acc);
    return acc;
  }
  if (value && typeof value === "object") {
    for (const entry of Object.values(value)) stringLeaves(entry, acc);
  }
  return acc;
}

function assertWireUrlHasNoQueryHashOrEmail(item) {
  const url = item?.meta?.page?.url;
  assert.equal(typeof url, "string");
  assert.equal(url.includes("?"), false, `page.url must drop query: ${url}`);
  assert.equal(url.includes("#"), false, `page.url must drop hash: ${url}`);
  assert.doesNotMatch(url, PII_EMAIL);
  const parsed = new URL(url);
  assert.equal(url, `${parsed.origin}${parsed.pathname}`);
  const wire = JSON.stringify(item);
  assert.doesNotMatch(wire, PII_EMAIL);
  for (const leaf of stringLeaves(item.meta)) {
    assert.equal(leaf.includes("?"), false, `meta query leak: ${leaf}`);
    assert.equal(leaf.includes("#"), false, `meta hash leak: ${leaf}`);
    assert.doesNotMatch(leaf, PII_EMAIL);
  }
}

test("waitlist island reports one waitlist_submit_failed on failed POST", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const onValid = onValidSubmitSource(island);

  assert.match(island, /from ["']\.\.\/lib\/faro["']/);
  assert.match(island, /\bmapFailKind\b/);
  assert.match(island, /\breportWaitlistSubmitFailed\b/);
  assert.match(island, /\bWAITLIST_FARO_PAGE\b/);
  assert.equal(countCalls(island, "reportWaitlistSubmitFailed"), 2);
  assert.equal(countCalls(onValid, "reportWaitlistSubmitFailed"), 2);

  const successBlock = islandSuccessBlock(onValid);
  assert.equal(countCalls(successBlock, "reportWaitlistSubmitFailed"), 0);
  assert.doesNotMatch(successBlock, /waitlist_submit_failed/);

  const afterSuccess = onValid.slice(
    onValid.indexOf(successBlock) + successBlock.length,
  );
  assert.equal(countCalls(afterSuccess, "reportWaitlistSubmitFailed"), 1);
  assert.match(
    afterSuccess,
    /reportWaitlistSubmitFailed\(\s*mapFailKind\(result\),\s*WAITLIST_FARO_PAGE,\s*result\.status,?\s*\)/,
  );
});

test("blocked Turnstile submit reports turnstile once; widget load errors do not", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const widget = await readFile(
    new URL("src/components/TurnstileWidget.tsx", root),
    "utf8",
  );
  const onValid = onValidSubmitSource(island);
  const turnstileBlock = onValid.slice(
    onValid.indexOf("if (!turnstileToken)"),
    onValid.indexOf('dispatch({ type: "submit" })'),
  );

  assert.match(turnstileBlock, /Please complete the verification check/);
  assert.match(
    turnstileBlock,
    /reportWaitlistSubmitFailed\(\s*["']turnstile["'],\s*WAITLIST_FARO_PAGE,\s*0\s*\)/,
  );
  assert.equal(countCalls(turnstileBlock, "reportWaitlistSubmitFailed"), 1);
  assert.match(turnstileBlock, /return;/);

  assert.doesNotMatch(
    widget,
    /reportWaitlistSubmitFailed|reportFormSubmitFailed/,
  );
  assert.doesNotMatch(widget, /waitlist_submit_failed|contact_submit_failed/);
  assert.doesNotMatch(widget, /from ["'].*lib\/faro["']/);
});

test("client-side field validation and submissionId rotation do not report Faro", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const onInvalid = island.slice(
    island.indexOf("function onInvalid"),
    island.indexOf("async function onValidSubmit"),
  );
  assert.match(onInvalid, /function onInvalid/);
  assert.doesNotMatch(onInvalid, /reportWaitlistSubmitFailed/);
  assert.doesNotMatch(onInvalid, /submitLeadRequest/);

  const onValid = onValidSubmitSource(island);
  const rotatedBlock = onValid.slice(
    onValid.indexOf("if (next.rotated)"),
    onValid.indexOf("const website ="),
  );
  assert.match(rotatedBlock, /if \(next\.rotated\)/);
  assert.match(rotatedBlock, /return;/);
  assert.doesNotMatch(rotatedBlock, /reportWaitlistSubmitFailed/);
  assert.doesNotMatch(rotatedBlock, /submitLeadRequest/);
});

test("success analytics stay off the Faro path", async () => {
  const signup = await readFile(
    new URL("src/lib/waitlist-signup-event.ts", root),
    "utf8",
  );
  const umami = await readFile(
    new URL("src/components/UmamiAnalytics.astro", root),
    "utf8",
  );

  assert.doesNotMatch(
    signup,
    /faro|waitlist_submit_failed|contact_submit_failed/,
  );
  assert.doesNotMatch(
    umami,
    /faro|waitlist_submit_failed|contact_submit_failed/,
  );
});

test("contact island reports one contact_submit_failed on failed POST", async () => {
  const island = await readFile(
    new URL("src/components/ContactFormIsland.tsx", root),
    "utf8",
  );
  const onValid = onValidSubmitSource(island);

  assert.match(island, /from ["']\.\.\/lib\/faro["']/);
  assert.match(island, /\bmapFailKind\b/);
  assert.match(island, /\breportFormSubmitFailed\b/);
  assert.match(island, /\bCONTACT_FARO_PAGE\b|["']leasemate-contact["']/);
  assert.match(
    island,
    /CONTACT_SUBMIT_FAILED_EVENT|["']contact_submit_failed["']/,
  );
  assert.doesNotMatch(island, /reportWaitlistSubmitFailed/);
  assert.doesNotMatch(island, /waitlist_submit_failed/);
  assert.equal(countCalls(island, "reportFormSubmitFailed"), 1);
  assert.equal(countCalls(onValid, "reportFormSubmitFailed"), 1);

  const successBlock = islandSuccessBlock(onValid);
  assert.equal(countCalls(successBlock, "reportFormSubmitFailed"), 0);
  assert.doesNotMatch(successBlock, /contact_submit_failed/);

  const afterSuccess = onValid.slice(
    onValid.indexOf(successBlock) + successBlock.length,
  );
  assert.equal(countCalls(afterSuccess, "reportFormSubmitFailed"), 1);
  assert.match(
    afterSuccess,
    /reportFormSubmitFailed\(\s*(?:CONTACT_SUBMIT_FAILED_EVENT|["']contact_submit_failed["'])\s*,\s*mapFailKind\(result\),\s*(?:CONTACT_FARO_PAGE|["']leasemate-contact["'])\s*,\s*result\.status,?\s*\)/,
  );
  assert.doesNotMatch(
    afterSuccess,
    /values\.(message|email|name|phone|company)/,
  );
});

test("contact opening-soon panel emits no Faro events", async () => {
  const form = await readFile(
    new URL("src/components/ContactForm.astro", root),
    "utf8",
  );
  const openingSoon = form.slice(
    form.indexOf("data-contact-opening-soon"),
    form.lastIndexOf("</div>"),
  );

  assert.match(form, /isLeadIntakeEnabled/);
  assert.match(form, /data-contact-opening-soon/);
  assert.match(form, /leadIntakeOn \? \(/);
  assert.doesNotMatch(form, /from ["'].*lib\/faro["']/);
  assert.doesNotMatch(
    form,
    /reportFormSubmitFailed|reportWaitlistSubmitFailed/,
  );
  assert.doesNotMatch(form, /contact_submit_failed|waitlist_submit_failed/);
  assert.match(openingSoon, /data-contact-opening-soon/);
  assert.doesNotMatch(openingSoon, /faro|reportFormSubmitFailed/);
});

test("contact client-side validation and submissionId rotation do not report Faro", async () => {
  const island = await readFile(
    new URL("src/components/ContactFormIsland.tsx", root),
    "utf8",
  );
  const onInvalid = island.slice(
    island.indexOf("function onInvalid"),
    island.indexOf("async function onValidSubmit"),
  );
  assert.match(onInvalid, /function onInvalid/);
  assert.doesNotMatch(onInvalid, /reportFormSubmitFailed/);
  assert.doesNotMatch(onInvalid, /submitLeadRequest/);

  const onValid = onValidSubmitSource(island);
  const rotatedBlock = onValid.slice(
    onValid.indexOf("if (next.rotated)"),
    onValid.indexOf("const payload ="),
  );
  assert.match(rotatedBlock, /if \(next\.rotated\)/);
  assert.match(rotatedBlock, /return;/);
  assert.doesNotMatch(rotatedBlock, /reportFormSubmitFailed/);
  assert.doesNotMatch(rotatedBlock, /submitLeadRequest/);

  const turnstileBlock = onValid.slice(
    onValid.indexOf("if (!turnstileToken)"),
    onValid.indexOf('dispatch({ type: "submit" })'),
  );
  assert.match(turnstileBlock, /Please complete the verification check/);
  assert.equal(countCalls(turnstileBlock, "reportFormSubmitFailed"), 0);
});

test("contact_submit_failed payload is kind/page/status only and omits message", async () => {
  const faro = await loadFaro();
  const { events } = createFaroHarness(faro);
  const secretMessage = "Secret lease question about 12 Main St";

  faro.reportFormSubmitFailed(
    "contact_submit_failed",
    "validation",
    "leasemate-contact",
    400,
  );

  assert.equal(events.length, 1);
  assert.equal(events[0].name, "contact_submit_failed");
  assert.equal(events[0].attributes.kind, "validation");
  assert.equal(events[0].attributes.page, "leasemate-contact");
  assert.equal(events[0].attributes.status, "400");
  assertPayloadShape(events[0].attributes);
  assertSkipDedupe(events[0]);
  assert.doesNotMatch(JSON.stringify(events[0]), new RegExp(secretMessage));
  assert.doesNotMatch(JSON.stringify(events[0].attributes), /message/i);
  assert.notEqual(events[0].attributes.page, "test");
  faro.setWaitlistFaroTestHooks();
});

test("faro module keeps auto-instrumentation off and never uses page test", async () => {
  const source = await readFile(new URL("src/lib/faro.ts", root), "utf8");

  assert.match(source, /@grafana\/faro-web-sdk/);
  assert.match(source, /import\(["']@grafana\/faro-web-sdk["']\)/);
  assert.doesNotMatch(
    source,
    /^import \{[^}]*initializeFaro[^}]*\} from ["']@grafana\/faro-web-sdk["']/m,
  );
  assert.match(source, /SessionInstrumentation/);
  assert.match(source, /waitlist_submit_failed/);
  assert.match(source, /contact_submit_failed/);
  assert.match(source, /FormFailEvent/);
  assert.match(source, /reportFormSubmitFailed/);
  assert.match(source, /leasemate-contact/);
  assert.match(source, /persistent:\s*false/);
  assert.match(source, /samplingRate:\s*1/);
  assert.match(source, /singletonsd-marketing-waitlist/);
  assert.match(source, /leasemate-waitlist/);
  assert.doesNotMatch(source, /getWebInstrumentations/);
  assert.doesNotMatch(source, /ErrorsInstrumentation/);
  assert.doesNotMatch(source, /TracingInstrumentation/);
  assert.doesNotMatch(source, /WebVitalsInstrumentation/);
  assert.doesNotMatch(source, /ConsoleInstrumentation/);
  assert.doesNotMatch(source, /ViewInstrumentation/);
  assert.doesNotMatch(source, /faro-web-tracing/);
  assert.doesNotMatch(source, /sessionReplay|ReplayInstrumentation/);
  assert.doesNotMatch(source, /["']waitlist_failed["']/);
  assert.doesNotMatch(
    source,
    /page:\s*["']test["']|["']test["']\s*,\s*WAITLIST_FARO_PAGE/,
  );
  assert.match(source, /skipDedupe:\s*true/);
  assert.match(source, /beforeSend/);
  assert.match(source, /import\.meta\.env\.PUBLIC_FARO_COLLECTOR_URL/);
  assert.match(source, /import\.meta\.env\.PUBLIC_FARO_APP_NAME/);
  assert.doesNotMatch(source, /const env = import\.meta\.env/);
  assert.doesNotMatch(source, /import\.meta\.env as /);
});

test("mapFailKind covers each Faro kind including origin_not_allowed as server", async () => {
  const faro = await loadFaro();
  for (const example of FAIL_KIND_CASES) {
    assert.equal(faro.mapFailKind(example.result), example.kind, example.label);
  }
});

test("exactly one waitlist_submit_failed event per failed attempt for each kind", async () => {
  const faro = await loadFaro();
  test.afterEach(() => {
    faro.setWaitlistFaroTestHooks();
  });

  for (const example of FAIL_KIND_CASES) {
    const { events, inits } = createFaroHarness(faro);
    faro.reportWaitlistSubmitFailed(
      faro.mapFailKind(example.result),
      FAKE_PAGE,
      example.result.status,
    );

    assert.equal(inits.length, 1, `${example.label} inits once`);
    assert.equal(events.length, 1, `${example.label} pushes once`);
    assert.equal(events[0].name, "waitlist_submit_failed");
    assert.equal(events[0].attributes.kind, example.kind);
    assert.equal(events[0].attributes.page, FAKE_PAGE);
    assert.equal(events[0].attributes.status, example.status);
    assertPayloadShape(events[0].attributes);
    assertSkipDedupe(events[0]);
    faro.setWaitlistFaroTestHooks();
  }
});

test("identical consecutive failures each emit waitlist_submit_failed with skipDedupe", async () => {
  const faro = await loadFaro();
  const { events } = createFaroHarness(faro);

  faro.reportWaitlistSubmitFailed("network", FAKE_PAGE, 0);
  faro.reportWaitlistSubmitFailed("network", FAKE_PAGE, 0);

  assert.equal(events.length, 2);
  for (const event of events) {
    assert.equal(event.name, "waitlist_submit_failed");
    assert.equal(event.attributes.kind, "network");
    assert.equal(event.attributes.page, FAKE_PAGE);
    assert.equal(event.attributes.status, "0");
    assertPayloadShape(event.attributes);
    assertSkipDedupe(event);
  }
  faro.setWaitlistFaroTestHooks();
});

test("async SDK import shares one pending init and pushes once per report", async () => {
  const faro = await loadFaro();
  const { events, inits, releaseImport } = createAsyncFaroHarness(faro);

  assert.doesNotThrow(() => {
    faro.reportWaitlistSubmitFailed("network", FAKE_PAGE, 0);
    faro.reportWaitlistSubmitFailed("rate_limit", FAKE_PAGE, 429);
  });
  assert.equal(events.length, 0);
  assert.equal(inits.length, 0);

  releaseImport();
  await faro.flushWaitlistFaroForTests();

  assert.equal(inits.length, 1);
  assert.equal(events.length, 2);
  assert.equal(events[0].attributes.kind, "network");
  assert.equal(events[0].attributes.status, "0");
  assert.equal(events[1].attributes.kind, "rate_limit");
  assert.equal(events[1].attributes.status, "429");
  for (const event of events) {
    assert.equal(event.name, "waitlist_submit_failed");
    assert.equal(event.attributes.page, FAKE_PAGE);
    assertPayloadShape(event.attributes);
    assertSkipDedupe(event);
  }
  faro.setWaitlistFaroTestHooks();
});

test("async SDK import rejection does not throw and a later report retries", async () => {
  const faro = await loadFaro();
  const events = [];
  let shouldFail = true;
  const inits = [];

  class SessionInstrumentation {
    name = "session";
  }

  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    environment: "dev",
    SessionInstrumentation,
    async importSdk() {
      if (shouldFail) throw new Error("chunk load failed");
      return {
        SessionInstrumentation,
        initializeFaro(config) {
          inits.push(config);
          return mockFaroClient(events);
        },
      };
    },
  });

  assert.doesNotThrow(() => {
    faro.reportWaitlistSubmitFailed("server", FAKE_PAGE, 500);
  });
  await faro.flushWaitlistFaroForTests();
  assert.equal(events.length, 0);
  assert.equal(inits.length, 0);

  shouldFail = false;
  assert.doesNotThrow(() => {
    faro.reportWaitlistSubmitFailed("server", FAKE_PAGE, 500);
  });
  await faro.flushWaitlistFaroForTests();
  assert.equal(inits.length, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "waitlist_submit_failed");
  assert.equal(events[0].attributes.kind, "server");
  assert.equal(events[0].attributes.status, "500");
  assertPayloadShape(events[0].attributes);
  assertSkipDedupe(events[0]);
  faro.setWaitlistFaroTestHooks();
});

test("successful submit and unused reporter push zero Faro events", async () => {
  const faro = await loadFaro();
  const { events } = createFaroHarness(faro);
  const success = { ok: true, id: "accepted-id" };
  if (!success.ok) {
    faro.reportWaitlistSubmitFailed(faro.mapFailKind(success), FAKE_PAGE, 202);
  }
  assert.equal(events.length, 0);
  faro.setWaitlistFaroTestHooks();
});

test("CORS fetch reject and timeout report network with string status 0", async () => {
  const faro = await loadFaro();
  const { submitLeadRequest } = await import(
    pathToFileURL(new URL("src/lib/lead-intake.ts", root).pathname).href
  );

  const corsResult = await submitLeadRequest(
    { formType: "waitlist", name: "Ada Test", email: "ada@example.test" },
    async () => {
      throw new TypeError("Failed to fetch");
    },
  );
  assert.equal(corsResult.ok, false);
  if (!corsResult.ok) {
    assert.equal(corsResult.status, 0);
    assert.equal(faro.mapFailKind(corsResult), "network");
  }

  const { events } = createFaroHarness(faro);
  faro.reportWaitlistSubmitFailed(
    faro.mapFailKind(corsResult),
    FAKE_PAGE,
    corsResult.status,
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "waitlist_submit_failed");
  assert.equal(events[0].attributes.kind, "network");
  assert.equal(events[0].attributes.status, "0");
  assert.equal(events[0].attributes.status, String(0));
  assertPayloadShape(events[0].attributes);
  assertSkipDedupe(events[0]);
  assert.doesNotMatch(
    JSON.stringify(events[0].attributes),
    /ada@example\.test/,
  );
  assert.doesNotMatch(JSON.stringify(events[0].attributes), /Ada Test/);
  faro.setWaitlistFaroTestHooks();
});

test("failed submit wire payload page URL has no query, hash, or email", async () => {
  const faro = await loadFaro();
  const items = [];
  const inits = [];

  class SessionInstrumentation {
    name = "session";
  }

  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    environment: "dev",
    SessionInstrumentation,
    initializeFaro(config) {
      inits.push(config);
      return {
        api: {
          pushEvent(name, attributes, domain, options) {
            const item = {
              type: "event",
              payload: { name, attributes, domain },
              meta: {
                page: { url: DIRTY_WAITLIST_URL },
                browser: { userAgent: "test-agent" },
                session: { id: "sess-1" },
              },
              options,
            };
            const sent = config.beforeSend
              ? config.beforeSend(structuredClone(item))
              : item;
            items.push(sent);
          },
        },
      };
    },
  });

  faro.reportWaitlistSubmitFailed("network", FAKE_PAGE, 0);

  assert.equal(inits.length, 1);
  assert.equal(typeof inits[0].beforeSend, "function");
  assert.equal(items.length, 1);
  assert.equal(items[0].meta.page.url, "https://leasemate.test/waitlist/");
  assertWireUrlHasNoQueryHashOrEmail(items[0]);
  assert.equal(items[0].payload.name, "waitlist_submit_failed");
  assert.equal(items[0].payload.attributes.kind, "network");
  faro.setWaitlistFaroTestHooks();
});

test("contact failed submit wire payload page URL has no query, hash, email, or message", async () => {
  const faro = await loadFaro();
  const items = [];
  const inits = [];
  const secretMessage = "Secret lease question about 12 Main St";
  const dirtyContactUrl =
    "https://leasemate.test/contact/?name=Ada&email=victim%40example.com&message=Secret%20lease%20question%20about%2012%20Main%20St#frag";

  class SessionInstrumentation {
    name = "session";
  }

  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    environment: "dev",
    SessionInstrumentation,
    initializeFaro(config) {
      inits.push(config);
      return {
        api: {
          pushEvent(name, attributes, domain, options) {
            const item = {
              type: "event",
              payload: { name, attributes, domain },
              meta: {
                page: { url: dirtyContactUrl },
                browser: { userAgent: "test-agent" },
                session: { id: "sess-1" },
              },
              options,
            };
            const sent = config.beforeSend
              ? config.beforeSend(structuredClone(item))
              : item;
            items.push(sent);
          },
        },
      };
    },
  });

  faro.reportFormSubmitFailed(
    "contact_submit_failed",
    "server",
    "leasemate-contact",
    500,
  );

  assert.equal(inits.length, 1);
  assert.equal(items.length, 1);
  assert.equal(items[0].meta.page.url, "https://leasemate.test/contact/");
  assertWireUrlHasNoQueryHashOrEmail(items[0]);
  assert.equal(items[0].payload.name, "contact_submit_failed");
  assert.equal(items[0].payload.attributes.page, "leasemate-contact");
  assertPayloadShape(items[0].payload.attributes);
  assert.doesNotMatch(JSON.stringify(items[0]), new RegExp(secretMessage));
  assert.doesNotMatch(JSON.stringify(items[0].payload.attributes), /message/i);
  faro.setWaitlistFaroTestHooks();
});

test("initializeFaro config is session-only, non-persistent, sampled in, and not production", async () => {
  const faro = await loadFaro();
  const { events, inits, SessionInstrumentation } = createFaroHarness(faro);

  faro.reportWaitlistSubmitFailed("server", FAKE_PAGE, 500);

  assert.equal(inits.length, 1);
  assert.equal(events.length, 1);
  const config = inits[0];
  assert.equal(config.url, FAKE_COLLECTOR_URL);
  assert.equal(config.app.name, "singletonsd-marketing-waitlist");
  assert.equal(config.app.environment, "dev");
  assert.notEqual(config.app.environment, "production");
  assert.equal(config.instrumentations.length, 1);
  assert.equal(
    config.instrumentations[0] instanceof SessionInstrumentation,
    true,
  );
  assert.deepEqual(config.sessionTracking, {
    enabled: true,
    persistent: false,
    samplingRate: 1,
  });
  assert.equal("instrumentations" in config, true);
  assert.doesNotMatch(JSON.stringify(config), /getWebInstrumentations/);
  faro.setWaitlistFaroTestHooks();
});

test("missing collector URL or initializeFaro throw never break the submit path", async () => {
  const faro = await loadFaro();

  faro.setWaitlistFaroTestHooks({
    collectorUrl: "",
    environment: "dev",
    initializeFaro() {
      throw new Error("collector must not be called");
    },
  });
  assert.doesNotThrow(() => {
    faro.reportWaitlistSubmitFailed("network", FAKE_PAGE, 0);
  });

  const events = [];
  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    environment: "dev",
    initializeFaro() {
      throw new Error("faro init failed");
    },
  });
  assert.doesNotThrow(() => {
    faro.reportWaitlistSubmitFailed("server", FAKE_PAGE, 503);
  });

  faro.setWaitlistFaroTestHooks({
    collectorUrl: FAKE_COLLECTOR_URL,
    environment: "dev",
    initializeFaro() {
      return {
        api: {
          pushEvent() {
            throw new Error("push failed");
          },
        },
      };
    },
  });
  assert.doesNotThrow(() => {
    faro.reportWaitlistSubmitFailed("validation", FAKE_PAGE, 400);
  });
  assert.doesNotThrow(() => {
    faro.reportFormSubmitFailed(
      "contact_submit_failed",
      "validation",
      "leasemate-contact",
      400,
    );
  });
  assert.equal(events.length, 0);
  faro.setWaitlistFaroTestHooks();
});

test("resolved app environment in tests is never production", async () => {
  const faro = await loadFaro();
  faro.setWaitlistFaroTestHooks();
  assert.notEqual(faro.resolveFaroAppEnvironment(), "production");
  assert.equal(
    ["dev", "preview"].includes(faro.resolveFaroAppEnvironment()),
    true,
  );
});

test("public Faro env is documented as config not a secret", async () => {
  const envExample = await readFile(new URL(".env.example", root), "utf8");
  const envTypes = await readFile(new URL("src/env.d.ts", root), "utf8");
  assert.match(envExample, /PUBLIC_FARO_COLLECTOR_URL=/);
  assert.match(envExample, /PUBLIC_FARO_APP_NAME=/);
  assert.match(envExample, /not a secret|public config/i);
  assert.match(envTypes, /PUBLIC_FARO_COLLECTOR_URL\?:/);
  assert.match(envTypes, /PUBLIC_FARO_APP_NAME\?:/);
});
