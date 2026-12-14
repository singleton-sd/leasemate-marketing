import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  mapStatusToKind,
  resolveFaroEnvironment,
} from "@singleton-sd/analytics-kit";

const root = new URL("../", import.meta.url);

const FAKE_COLLECTOR_URL = "https://faro-collector.test.example/collect/fake";
const FAKE_PAGE = "leasemate-waitlist";
const PRODUCTION_HOSTNAME = "leasemate.singletonsd.com";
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
    label: "validation from HTTP 422",
    result: { status: 422, code: "unprocessable_entity" },
    kind: "validation",
    status: "422",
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

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

function kitFaroHref() {
  const entry = import.meta.resolve("@singleton-sd/analytics-kit");
  return new URL("./faro.js", entry).href;
}

function kitFileHref(name) {
  const entry = import.meta.resolve("@singleton-sd/analytics-kit");
  return new URL(`./${name}`, entry).href;
}

async function loadKitFaro() {
  return import(kitFaroHref());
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

function ensureWindow() {
  if (typeof globalThis.window === "undefined") {
    Object.defineProperty(globalThis, "window", {
      value: globalThis,
      configurable: true,
      writable: true,
    });
  }
}

function restoreWindow() {
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, "window");
  } else {
    Object.defineProperty(globalThis, "window", originalWindow);
  }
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

async function createFaroHarness(kitFaro, overrides = {}) {
  const events = [];
  const inits = [];
  ensureWindow();
  kitFaro.resetFaroReportingForTests();
  kitFaro.setFaroSdkLoaderForTests(async () => ({
    createFaroClient(config) {
      inits.push(config);
      return mockFaroClient(events);
    },
  }));
  kitFaro.configureFaroReporting({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    productionHostnames: [PRODUCTION_HOSTNAME],
    isProductionBuild: false,
    ...overrides,
  });
  return { events, inits };
}

async function createAsyncFaroHarness(kitFaro) {
  const events = [];
  const inits = [];
  let releaseImport = () => {};
  const importReady = new Promise((resolve) => {
    releaseImport = resolve;
  });
  ensureWindow();
  kitFaro.resetFaroReportingForTests();
  kitFaro.setFaroSdkLoaderForTests(async () => {
    await importReady;
    return {
      createFaroClient(config) {
        inits.push(config);
        return mockFaroClient(events);
      },
    };
  });
  kitFaro.configureFaroReporting({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    productionHostnames: [PRODUCTION_HOSTNAME],
    isProductionBuild: false,
  });
  return { events, inits, releaseImport };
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

function assertFakeCollectorOnly(url) {
  assert.equal(url.includes("grafana.net"), false);
  assert.equal(url.includes("api.singletonsd.com"), false);
  assert.match(url, /^https:\/\/faro-collector\.test\.example\//);
}

test("waitlist island reports one waitlist_submit_failed on failed POST", async () => {
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const onValid = onValidSubmitSource(island);

  assert.match(island, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(island, /from ["']\.\.\/lib\/faro-config["']/);
  assert.doesNotMatch(island, /from ["']\.\.\/lib\/faro["']/);
  assert.match(island, /\bmapStatusToKind\b/);
  assert.match(island, /\breportFormSubmitFailed\b/);
  assert.match(island, /\bWAITLIST_FARO_PAGE\b/);
  assert.doesNotMatch(island, /\bmapFailKind\b/);
  assert.doesNotMatch(island, /\breportWaitlistSubmitFailed\b/);
  assert.doesNotMatch(island, /\bfetchWithFailureReporting\b/);
  assert.equal(countCalls(island, "reportFormSubmitFailed"), 2);
  assert.equal(countCalls(onValid, "reportFormSubmitFailed"), 2);

  const successBlock = islandSuccessBlock(onValid);
  assert.equal(countCalls(successBlock, "reportFormSubmitFailed"), 0);
  assert.doesNotMatch(successBlock, /waitlist_submit_failed/);

  const afterSuccess = onValid.slice(
    onValid.indexOf(successBlock) + successBlock.length,
  );
  assert.equal(countCalls(afterSuccess, "reportFormSubmitFailed"), 1);
  assert.match(
    afterSuccess,
    /reportFormSubmitFailed\(\s*["']waitlist["']\s*,\s*\{\s*kind:\s*mapStatusToKind\(result\.status,\s*result\.code\)\s*,\s*page:\s*WAITLIST_FARO_PAGE\s*,\s*status:\s*result\.status,?\s*\}\s*\)/,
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
    /reportFormSubmitFailed\(\s*["']waitlist["']\s*,\s*\{\s*kind:\s*["']turnstile["']\s*,\s*page:\s*WAITLIST_FARO_PAGE\s*,\s*status:\s*0,?\s*\}\s*\)/,
  );
  assert.equal(countCalls(turnstileBlock, "reportFormSubmitFailed"), 1);
  assert.match(turnstileBlock, /return;/);

  assert.doesNotMatch(
    widget,
    /reportWaitlistSubmitFailed|reportFormSubmitFailed/,
  );
  assert.doesNotMatch(widget, /waitlist_submit_failed|contact_submit_failed/);
  assert.doesNotMatch(widget, /from ["'].*lib\/faro(?:-config)?["']/);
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
  assert.doesNotMatch(onInvalid, /reportFormSubmitFailed/);
  assert.doesNotMatch(onInvalid, /submitLeadRequest/);

  const onValid = onValidSubmitSource(island);
  const rotatedBlock = onValid.slice(
    onValid.indexOf("if (next.rotated)"),
    onValid.indexOf("const website ="),
  );
  assert.match(rotatedBlock, /if \(next\.rotated\)/);
  assert.match(rotatedBlock, /return;/);
  assert.doesNotMatch(rotatedBlock, /reportFormSubmitFailed/);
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

  assert.match(island, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(island, /from ["']\.\.\/lib\/faro-config["']/);
  assert.doesNotMatch(island, /from ["']\.\.\/lib\/faro["']/);
  assert.match(island, /\bmapStatusToKind\b/);
  assert.match(island, /\breportFormSubmitFailed\b/);
  assert.match(island, /\bCONTACT_FARO_PAGE\b|["']leasemate-contact["']/);
  assert.doesNotMatch(island, /CONTACT_SUBMIT_FAILED_EVENT/);
  assert.doesNotMatch(island, /reportWaitlistSubmitFailed/);
  assert.doesNotMatch(island, /waitlist_submit_failed/);
  assert.doesNotMatch(island, /\bfetchWithFailureReporting\b/);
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
    /reportFormSubmitFailed\(\s*["']contact["']\s*,\s*\{\s*kind:\s*mapStatusToKind\(result\.status,\s*result\.code\)\s*,\s*page:\s*(?:CONTACT_FARO_PAGE|["']leasemate-contact["'])\s*,\s*status:\s*result\.status,?\s*\}\s*\)/,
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
  assert.doesNotMatch(form, /from ["'].*lib\/faro(?:-config)?["']/);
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
  const kitFaro = await loadKitFaro();
  const { events } = await createFaroHarness(kitFaro);
  const secretMessage = "Secret lease question about 12 Main St";

  kitFaro.reportFormSubmitFailed("contact", {
    kind: "validation",
    page: "leasemate-contact",
    status: 400,
  });
  await kitFaro.flushFaroReportingForTests();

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
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("adapter and library keep auto-instrumentation off and never use page test", async () => {
  assert.equal(
    existsSync(fileURLToPath(new URL("src/lib/faro.ts", root))),
    false,
  );
  const adapter = await readFile(
    new URL("src/lib/faro-config.ts", root),
    "utf8",
  );
  const sdk = await readFile(new URL(kitFileHref("faro-sdk.js")), "utf8");
  const faro = await readFile(new URL(kitFileHref("faro.js")), "utf8");
  const leadIntake = await readFile(
    new URL("src/lib/lead-intake.ts", root),
    "utf8",
  );

  assert.doesNotMatch(adapter, /@grafana\/faro/);
  assert.doesNotMatch(adapter, /initializeFaro/);
  assert.doesNotMatch(adapter, /SessionInstrumentation/);
  assert.match(adapter, /configureFaroReporting/);
  assert.match(adapter, /waitlist_submit_failed|leasemate-waitlist/);
  assert.match(adapter, /leasemate-contact/);
  assert.match(adapter, /singletonsd-marketing-waitlist/);
  assert.match(adapter, /leasemate\.singletonsd\.com/);
  assert.match(adapter, /import\.meta\.env\.PUBLIC_FARO_COLLECTOR_URL/);
  assert.match(adapter, /import\.meta\.env\.PUBLIC_FARO_APP_NAME/);
  assert.doesNotMatch(adapter, /const env = import\.meta\.env/);
  assert.doesNotMatch(adapter, /import\.meta\.env as /);
  assert.doesNotMatch(
    adapter,
    /page:\s*["']test["']|["']test["']\s*,\s*WAITLIST_FARO_PAGE/,
  );

  assert.match(sdk, /SessionInstrumentation/);
  assert.match(sdk, /persistent:\s*!1|persistent:\s*false/);
  assert.doesNotMatch(sdk, /getWebInstrumentations\(/);
  assert.doesNotMatch(sdk, /ErrorsInstrumentation/);
  assert.doesNotMatch(sdk, /TracingInstrumentation/);
  assert.doesNotMatch(sdk, /WebVitalsInstrumentation/);
  assert.doesNotMatch(sdk, /ConsoleInstrumentation/);
  assert.doesNotMatch(sdk, /ViewInstrumentation/);
  assert.doesNotMatch(sdk, /faro-web-tracing/);
  assert.doesNotMatch(sdk, /sessionReplay|ReplayInstrumentation/);

  assert.match(faro, /skipDedupe:\s*!0|skipDedupe:\s*true/);
  assert.match(faro, /waitlist_submit_failed|\$\{flowName\}_failed/);
  assert.match(faro, /reportFormSubmitFailed/);
  assert.doesNotMatch(faro, /["']waitlist_failed["']/);

  assert.match(leadIntake, /typeof AbortSignal\.timeout === ["']function["']/);
  assert.match(leadIntake, /AbortSignal\.timeout\(/);
  assert.match(
    leadIntake,
    /controller\.abort\(new DOMException\(["']Timeout["'],\s*["']TimeoutError["']\)\)/,
  );
  assert.doesNotMatch(leadIntake, /fetchWithFailureReporting/);
});

test("mapStatusToKind covers each Faro kind including origin_not_allowed as server", () => {
  for (const example of FAIL_KIND_CASES) {
    assert.equal(
      mapStatusToKind(example.result.status, example.result.code),
      example.kind,
      example.label,
    );
  }
});

test("exactly one waitlist_submit_failed event per failed attempt for each kind", async () => {
  const kitFaro = await loadKitFaro();
  test.afterEach(() => {
    kitFaro.resetFaroReportingForTests();
    restoreWindow();
  });

  for (const example of FAIL_KIND_CASES) {
    const { events, inits } = await createFaroHarness(kitFaro);
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: mapStatusToKind(example.result.status, example.result.code),
      page: FAKE_PAGE,
      status: example.result.status,
    });
    await kitFaro.flushFaroReportingForTests();

    assert.equal(inits.length, 1, `${example.label} inits once`);
    assert.equal(events.length, 1, `${example.label} pushes once`);
    assert.equal(events[0].name, "waitlist_submit_failed");
    assert.equal(events[0].attributes.kind, example.kind);
    assert.equal(events[0].attributes.page, FAKE_PAGE);
    assert.equal(events[0].attributes.status, example.status);
    assertPayloadShape(events[0].attributes);
    assertSkipDedupe(events[0]);
    assert.equal("endpoint" in events[0].attributes, false);
    kitFaro.resetFaroReportingForTests();
  }
});

test("identical consecutive failures each emit waitlist_submit_failed with skipDedupe", async () => {
  const kitFaro = await loadKitFaro();
  const { events } = await createFaroHarness(kitFaro);

  kitFaro.reportFormSubmitFailed("waitlist", {
    kind: "network",
    page: FAKE_PAGE,
    status: 0,
  });
  kitFaro.reportFormSubmitFailed("waitlist", {
    kind: "network",
    page: FAKE_PAGE,
    status: 0,
  });
  await kitFaro.flushFaroReportingForTests();

  assert.equal(events.length, 2);
  for (const event of events) {
    assert.equal(event.name, "waitlist_submit_failed");
    assert.equal(event.attributes.kind, "network");
    assert.equal(event.attributes.page, FAKE_PAGE);
    assert.equal(event.attributes.status, "0");
    assertPayloadShape(event.attributes);
    assertSkipDedupe(event);
  }
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("async SDK import shares one pending init and pushes once per report", async () => {
  const kitFaro = await loadKitFaro();
  const { events, inits, releaseImport } =
    await createAsyncFaroHarness(kitFaro);

  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "network",
      page: FAKE_PAGE,
      status: 0,
    });
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "rate_limit",
      page: FAKE_PAGE,
      status: 429,
    });
  });
  assert.equal(events.length, 0);
  assert.equal(inits.length, 0);

  releaseImport();
  await kitFaro.flushFaroReportingForTests();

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
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("async SDK import rejection does not throw and a later report retries", async () => {
  const kitFaro = await loadKitFaro();
  const events = [];
  let shouldFail = true;
  const inits = [];
  ensureWindow();
  kitFaro.resetFaroReportingForTests();
  kitFaro.setFaroSdkLoaderForTests(async () => {
    if (shouldFail) throw new Error("chunk load failed");
    return {
      createFaroClient(config) {
        inits.push(config);
        return mockFaroClient(events);
      },
    };
  });
  kitFaro.configureFaroReporting({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    productionHostnames: [PRODUCTION_HOSTNAME],
    isProductionBuild: false,
  });

  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "server",
      page: FAKE_PAGE,
      status: 500,
    });
  });
  await kitFaro.flushFaroReportingForTests();
  assert.equal(events.length, 0);
  assert.equal(inits.length, 0);

  shouldFail = false;
  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "server",
      page: FAKE_PAGE,
      status: 500,
    });
  });
  await kitFaro.flushFaroReportingForTests();
  assert.equal(inits.length, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "waitlist_submit_failed");
  assert.equal(events[0].attributes.kind, "server");
  assert.equal(events[0].attributes.status, "500");
  assertPayloadShape(events[0].attributes);
  assertSkipDedupe(events[0]);
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("successful submit and unused reporter push zero Faro events", async () => {
  const kitFaro = await loadKitFaro();
  const { events } = await createFaroHarness(kitFaro);
  const success = { ok: true, id: "accepted-id" };
  if (!success.ok) {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: mapStatusToKind(202),
      page: FAKE_PAGE,
      status: 202,
    });
  }
  await kitFaro.flushFaroReportingForTests();
  assert.equal(events.length, 0);
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("CORS fetch reject and timeout report network with string status 0", async () => {
  const kitFaro = await loadKitFaro();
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
    assert.equal(
      mapStatusToKind(corsResult.status, corsResult.code),
      "network",
    );
  }

  const { events } = await createFaroHarness(kitFaro);
  kitFaro.reportFormSubmitFailed("waitlist", {
    kind: mapStatusToKind(corsResult.status, corsResult.code),
    page: FAKE_PAGE,
    status: corsResult.status,
  });
  await kitFaro.flushFaroReportingForTests();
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
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("timeout via AbortSignal.timeout reports network status 0", async () => {
  const kitFaro = await loadKitFaro();
  const { submitLeadRequest } = await import(
    pathToFileURL(new URL("src/lib/lead-intake.ts", root).pathname).href
  );

  const timeoutResult = await submitLeadRequest(
    { formType: "waitlist", name: "Ada Test", email: "ada@example.test" },
    async () => {
      throw new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      );
    },
  );
  assert.equal(timeoutResult.ok, false);
  if (!timeoutResult.ok) {
    assert.equal(timeoutResult.status, 0);
    assert.equal(timeoutResult.code, "timeout");
    assert.equal(
      mapStatusToKind(timeoutResult.status, timeoutResult.code),
      "network",
    );
  }

  const { events } = await createFaroHarness(kitFaro);
  kitFaro.reportFormSubmitFailed("waitlist", {
    kind: mapStatusToKind(timeoutResult.status, timeoutResult.code),
    page: FAKE_PAGE,
    status: timeoutResult.status,
  });
  await kitFaro.flushFaroReportingForTests();
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "waitlist_submit_failed");
  assert.equal(events[0].attributes.kind, "network");
  assert.equal(events[0].attributes.status, "0");
  assertPayloadShape(events[0].attributes);
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("failed submit wire payload page URL has no query, hash, or email", async () => {
  const { faroBeforeSend } = await import(kitFileHref("faro-before-send.js"));
  const item = {
    type: "event",
    payload: {
      name: "waitlist_submit_failed",
      attributes: { kind: "network", page: FAKE_PAGE, status: "0" },
    },
    meta: {
      page: { url: DIRTY_WAITLIST_URL },
      browser: { userAgent: "test-agent" },
      session: { id: "sess-1" },
    },
  };
  const sent = faroBeforeSend(structuredClone(item));
  assert.equal(sent.meta.page.url, "https://leasemate.test/waitlist/");
  assertWireUrlHasNoQueryHashOrEmail(sent);
  assert.equal(sent.payload.name, "waitlist_submit_failed");
  assert.equal(sent.payload.attributes.kind, "network");
});

test("contact failed submit wire payload page URL has no query, hash, email, or message", async () => {
  const { faroBeforeSend } = await import(kitFileHref("faro-before-send.js"));
  const secretMessage = "Secret lease question about 12 Main St";
  const dirtyContactUrl =
    "https://leasemate.test/contact/?name=Ada&email=victim%40example.com&message=Secret%20lease%20question%20about%2012%20Main%20St#frag";
  const item = {
    type: "event",
    payload: {
      name: "contact_submit_failed",
      attributes: { kind: "server", page: "leasemate-contact", status: "500" },
    },
    meta: {
      page: { url: dirtyContactUrl },
      browser: { userAgent: "test-agent" },
      session: { id: "sess-1" },
    },
  };
  const sent = faroBeforeSend(structuredClone(item));
  assert.equal(sent.meta.page.url, "https://leasemate.test/contact/");
  assertWireUrlHasNoQueryHashOrEmail(sent);
  assert.equal(sent.payload.name, "contact_submit_failed");
  assert.equal(sent.payload.attributes.page, "leasemate-contact");
  assertPayloadShape(sent.payload.attributes);
  assert.doesNotMatch(JSON.stringify(sent), new RegExp(secretMessage));
  assert.doesNotMatch(JSON.stringify(sent.payload.attributes), /message/i);
});

test("SDK init input is session-only, not production, and uses the fake collector", async () => {
  const kitFaro = await loadKitFaro();
  const { events, inits } = await createFaroHarness(kitFaro);

  kitFaro.reportFormSubmitFailed("waitlist", {
    kind: "server",
    page: FAKE_PAGE,
    status: 500,
  });
  await kitFaro.flushFaroReportingForTests();

  assert.equal(inits.length, 1);
  assert.equal(events.length, 1);
  const config = inits[0];
  assertFakeCollectorOnly(config.collectorUrl);
  assert.equal(config.collectorUrl, FAKE_COLLECTOR_URL);
  assert.equal(config.appName, "singletonsd-marketing-waitlist");
  assert.equal(config.environment, "dev");
  assert.notEqual(config.environment, "production");
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("missing collector URL or initializeFaro throw never break the submit path", async () => {
  const kitFaro = await loadKitFaro();
  ensureWindow();

  kitFaro.resetFaroReportingForTests();
  kitFaro.setFaroSdkLoaderForTests(async () => {
    throw new Error("collector must not be called");
  });
  kitFaro.configureFaroReporting({
    collectorUrl: "",
    appName: "singletonsd-marketing-waitlist",
    productionHostnames: [PRODUCTION_HOSTNAME],
    isProductionBuild: false,
  });
  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "network",
      page: FAKE_PAGE,
      status: 0,
    });
  });

  kitFaro.resetFaroReportingForTests();
  kitFaro.setFaroSdkLoaderForTests(async () => {
    throw new Error("faro init failed");
  });
  kitFaro.configureFaroReporting({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    productionHostnames: [PRODUCTION_HOSTNAME],
    isProductionBuild: false,
  });
  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "server",
      page: FAKE_PAGE,
      status: 503,
    });
  });

  kitFaro.resetFaroReportingForTests();
  kitFaro.setFaroSdkLoaderForTests(async () => ({
    createFaroClient() {
      return {
        api: {
          pushEvent() {
            throw new Error("push failed");
          },
        },
      };
    },
  }));
  kitFaro.configureFaroReporting({
    collectorUrl: FAKE_COLLECTOR_URL,
    appName: "singletonsd-marketing-waitlist",
    productionHostnames: [PRODUCTION_HOSTNAME],
    isProductionBuild: false,
  });
  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("waitlist", {
      kind: "validation",
      page: FAKE_PAGE,
      status: 400,
    });
  });
  assert.doesNotThrow(() => {
    kitFaro.reportFormSubmitFailed("contact", {
      kind: "validation",
      page: "leasemate-contact",
      status: 400,
    });
  });
  await kitFaro.flushFaroReportingForTests();
  kitFaro.resetFaroReportingForTests();
  restoreWindow();
});

test("resolved app environment in tests is never production", async () => {
  const kitFaro = await loadKitFaro();
  assert.equal(kitFaro.isFaroTestRuntime(), true);
  assert.equal(
    resolveFaroEnvironment({
      hostname: "localhost",
      pathname: "/",
      productionHostnames: [PRODUCTION_HOSTNAME],
    }),
    "dev",
  );
});

test("production hostname with / is production; /pr-preview/ is preview; localhost is dev", () => {
  assert.equal(
    resolveFaroEnvironment({
      hostname: PRODUCTION_HOSTNAME,
      pathname: "/",
      productionHostnames: [PRODUCTION_HOSTNAME],
      isProductionBuild: true,
    }),
    "production",
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: PRODUCTION_HOSTNAME,
      pathname: "/pr-preview/pr-1/",
      productionHostnames: [PRODUCTION_HOSTNAME],
      isProductionBuild: true,
    }),
    "preview",
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: "localhost",
      pathname: "/",
      productionHostnames: [PRODUCTION_HOSTNAME],
      isProductionBuild: true,
    }),
    "dev",
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: PRODUCTION_HOSTNAME,
      pathname: "/",
      productionHostnames: [PRODUCTION_HOSTNAME],
      isProductionBuild: false,
    }),
    "dev",
  );
});

test("public Faro env is documented as config not a secret", async () => {
  const envExample = await readFile(new URL(".env.example", root), "utf8");
  const envTypes = await readFile(new URL("src/env.d.ts", root), "utf8");
  const adapter = await readFile(
    new URL("src/lib/faro-config.ts", root),
    "utf8",
  );
  assert.match(envExample, /PUBLIC_FARO_COLLECTOR_URL=/);
  assert.match(envExample, /PUBLIC_FARO_APP_NAME=/);
  assert.match(envExample, /not a secret|public config/i);
  assert.match(envExample, /faro-config|analytics-kit/);
  assert.match(envTypes, /PUBLIC_FARO_COLLECTOR_URL\?:/);
  assert.match(envTypes, /PUBLIC_FARO_APP_NAME\?:/);
  assert.match(adapter, /configureFaroReporting/);
});

test("emitted payloads match waitlist and contact contracts without api_call_failed", async () => {
  const kitFaro = await loadKitFaro();
  const cases = [
    {
      formType: "waitlist",
      kind: "server",
      page: "leasemate-waitlist",
      status: 500,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "rate_limit",
      page: "leasemate-waitlist",
      status: 429,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "validation",
      page: "leasemate-waitlist",
      status: 400,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "validation",
      page: "leasemate-waitlist",
      status: 413,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "turnstile",
      page: "leasemate-waitlist",
      status: 403,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "server",
      page: "leasemate-waitlist",
      status: 403,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "network",
      page: "leasemate-waitlist",
      status: 0,
      event: "waitlist_submit_failed",
    },
    {
      formType: "waitlist",
      kind: "turnstile",
      page: "leasemate-waitlist",
      status: 0,
      event: "waitlist_submit_failed",
    },
    {
      formType: "contact",
      kind: "server",
      page: "leasemate-contact",
      status: 500,
      event: "contact_submit_failed",
    },
  ];

  for (const example of cases) {
    const { events } = await createFaroHarness(kitFaro);
    kitFaro.reportFormSubmitFailed(example.formType, {
      kind: example.kind,
      page: example.page,
      status: example.status,
    });
    await kitFaro.flushFaroReportingForTests();
    assert.equal(events.length, 1, example.event);
    assert.equal(events[0].name, example.event);
    assert.deepEqual(events[0].attributes, {
      kind: example.kind,
      page: example.page,
      status: String(example.status),
    });
    assert.equal(
      events.some((event) => event.name === "api_call_failed"),
      false,
    );
    kitFaro.resetFaroReportingForTests();
  }
  restoreWindow();
});

test("islands report once and do not also wrap fetch", async () => {
  const waitlist = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const contact = await readFile(
    new URL("src/components/ContactFormIsland.tsx", root),
    "utf8",
  );
  const leadIntake = await readFile(
    new URL("src/lib/lead-intake.ts", root),
    "utf8",
  );
  assert.doesNotMatch(waitlist, /fetchWithFailureReporting/);
  assert.doesNotMatch(contact, /fetchWithFailureReporting/);
  assert.doesNotMatch(leadIntake, /fetchWithFailureReporting/);
  assert.equal(
    countCalls(onValidSubmitSource(waitlist), "reportFormSubmitFailed"),
    2,
  );
  assert.equal(
    countCalls(onValidSubmitSource(contact), "reportFormSubmitFailed"),
    1,
  );
});
