/**
 * The events themselves are checked in a browser by tests/lead-forms.mjs. The
 * client has its own tests in `@singleton-sd/analytics-kit`.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import {
  mapStatusToKind,
  resolveFaroEnvironment,
} from "@singleton-sd/analytics-kit";
import {
  DEFAULT_FARO_APP_NAME,
  DEFAULT_FARO_COLLECTOR_URL,
  FARO_PAGES,
  faroReportingOptions,
} from "../src/lib/faro-config.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const FORMS = [
  { form: "waitlist", path: "src/components/WaitlistFormIsland.tsx" },
  { form: "contact", path: "src/components/ContactFormIsland.tsx" },
];

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0, `missing: ${start}`);
  assert.ok(to > from, `missing: ${end}`);
  return source.slice(from, to);
}

test("the Faro app and page labels match the alert rule", () => {
  assert.equal(DEFAULT_FARO_APP_NAME, "singletonsd-marketing-waitlist");
  assert.equal(
    DEFAULT_FARO_COLLECTOR_URL,
    "https://faro-collector-prod-au-southeast-1.grafana.net/collect/13ce93700c0f307fc898502f318bb2d3",
  );
  assert.deepEqual(FARO_PAGES, {
    waitlist: "leasemate-waitlist",
    contact: "leasemate-contact",
  });
});

test("PUBLIC_FARO_* values replace the defaults unless they are blank", () => {
  for (const blank of [undefined, "", "  "]) {
    const options = faroReportingOptions({
      collectorUrl: blank,
      appName: blank,
    });
    assert.equal(options.collectorUrl, DEFAULT_FARO_COLLECTOR_URL);
    assert.equal(options.appName, DEFAULT_FARO_APP_NAME);
  }
  const options = faroReportingOptions({
    collectorUrl: " https://faro.example.test/collect/x ",
    appName: " other-app ",
  });
  assert.equal(options.collectorUrl, "https://faro.example.test/collect/x");
  assert.equal(options.appName, "other-app");
});

test("only the real site reports as production", () => {
  const environment = (href, isProductionBuild = true) => {
    const { hostname, pathname } = new URL(href);
    return resolveFaroEnvironment({
      ...faroReportingOptions({ isProductionBuild }),
      hostname,
      pathname,
    });
  };
  const site = "https://leasemate.singletonsd.com";
  assert.equal(environment(`${site}/waitlist/`), "production");
  assert.equal(environment(`${site}/pr-preview/pr-40/waitlist/`), "preview");
  assert.equal(environment("https://other.example/waitlist/"), "preview");
  assert.equal(environment("http://127.0.0.1:4321/waitlist/"), "dev");
  assert.equal(environment("http://localhost:4321/waitlist/"), "dev");
  assert.equal(environment(`${site}/waitlist/`, false), "dev");
  // Without a build flag, as in these tests.
  assert.equal(faroReportingOptions({}).isProductionBuild, false);
});

test("each status maps to the kind that the alerts expect", () => {
  for (const [status, code, kind] of [
    [0, "network", "network"],
    [0, "timeout", "network"],
    [429, "rate_limited", "rate_limit"],
    [400, "payload_invalid", "validation"],
    [413, "payload_too_large", "validation"],
    [422, "payload_invalid", "validation"],
    [403, "turnstile_failed", "turnstile"],
    [403, "origin_not_allowed", "server"],
    [401, "unauthorized", "server"],
    [404, "not_found", "server"],
    [415, "unsupported_media_type", "server"],
    [500, "upstream", "server"],
  ]) {
    assert.equal(mapStatusToKind(status, code), kind, `${status} ${code}`);
  }
});

for (const { form, path } of FORMS) {
  test(`${form} form reports only a failed attempt`, async () => {
    const island = await read(path);
    const calls = island.match(/reportSubmitFailed\(.*\)/g);
    assert.deepEqual(calls, [`reportSubmitFailed("${form}", result)`]);

    // Not for a success, a field error, or a new id that waits for a token.
    for (const [start, end] of [
      ["if (result.ok) {", "const disposition"],
      ["function onInvalid", "async function onValidSubmit"],
      ["if (next.rotated) {", "const payload ="],
    ]) {
      assert.doesNotMatch(between(island, start, end), /report[A-Z]\w+\(/);
    }
  });
}

test("the Faro SDK stays out of this repo's own code", async () => {
  const pkg = JSON.parse(await read("package.json"));
  assert.equal("@grafana/faro-web-sdk" in pkg.dependencies, false);
  const files = await readdir(new URL("../src", import.meta.url), {
    recursive: true,
  });
  for (const file of files.filter((name) => /\.(astro|tsx?)$/.test(name))) {
    assert.doesNotMatch(await read(`src/${file}`), /@grafana\//, file);
  }
});

test("public Faro env is documented as config not a secret", async () => {
  const envExample = await read(".env.example");
  const envTypes = await read("src/env.d.ts");
  assert.match(envExample, /PUBLIC_FARO_COLLECTOR_URL=/);
  assert.match(envExample, /PUBLIC_FARO_APP_NAME=/);
  assert.match(envExample, /not a secret|public config/i);
  assert.match(envTypes, /PUBLIC_FARO_COLLECTOR_URL\?:/);
  assert.match(envTypes, /PUBLIC_FARO_APP_NAME\?:/);
});
