/* eslint-disable no-undef */
/**
 * Playwright: contact + waitlist POST /v1/leads (mocked).
 * Flag-off and flag-on dists are built here so CI can bake App Config into
 * workspace dist/ without breaking the opening-soon path.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import http from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { sanitiseLandingPage } from "@singleton-sd/analytics-kit";
import { assertNoContactPii } from "./pii-url-assert.mjs";

const WAITLIST_UTM_URL =
  "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio";
const WAITLIST_CONSENT_TEXT_VERSION = "leasemate-waitlist-notice-2026-11-29c";
const leadRequestSchema = JSON.parse(
  await readFile(
    new URL("./fixtures/lead-request.draft7.json", import.meta.url),
    "utf8",
  ),
);
const waitlistSchemaProperties = leadRequestSchema.oneOf.find(
  (branch) => branch.properties?.formType?.const === "waitlist",
)?.properties;

function assertWaitlistPostKeys(body) {
  assert.ok(waitlistSchemaProperties, "waitlist schema branch is missing");
  for (const key of Object.keys(body)) {
    assert.ok(
      Object.hasOwn(waitlistSchemaProperties, key),
      `unexpected waitlist POST key: ${key}`,
    );
  }
  assert.equal("capturedAt" in body, false);
  assert.equal("v" in body, false);
  assert.equal("marketingConsentTextVersion" in body, false);
}

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.LEAD_FORMS_PORT ?? 0);
const TURNSTILE_LOAD_ERROR =
  "Verification failed to load. Check your connection and try again.";
const VERIFICATION_REFRESHED =
  "Your details changed, so we refreshed the verification check. Please submit again.";
const TURNSTILE_STUB_SCRIPT = `
window.turnstile = {
  render(container, options) {
    if (container instanceof HTMLElement) {
      container.dataset.turnstileReady = "true";
    }
    queueMicrotask(() => options?.callback?.("test-turnstile-token"));
    return "widget-retry";
  },
  reset() {},
  remove() {},
};
`;

// Baked into both builds, so that no test can reach the real collector.
const FARO_COLLECTOR_URL = "https://faro.example.test/collect/lead-forms";
const FARO_APP_NAME = "lead-forms-test";

function contentTypeForPath(pathname) {
  if (pathname.endsWith(".html")) return "text/html; charset=utf-8";
  if (pathname.endsWith(".css")) return "text/css; charset=utf-8";
  if (pathname.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (pathname.endsWith(".svg")) return "image/svg+xml";
  if (pathname.endsWith(".ico")) return "image/x-icon";
  if (pathname.endsWith(".xml")) return "application/xml; charset=utf-8";
  if (pathname.endsWith(".txt")) return "text/plain; charset=utf-8";
  if (pathname.endsWith(".woff2")) return "font/woff2";
  return "application/octet-stream";
}

function normalizePathname(urlPath) {
  const cleaned = urlPath.replace(/\?.*$/, "").replace(/\/+$/, "");
  if (cleaned === "") return "/index.html";
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

function resolveFsPath(root, urlPath) {
  const pathname = normalizePathname(urlPath);
  let fsPath = `${root}${pathname}`;
  if (existsSync(fsPath) && statSync(fsPath).isDirectory()) {
    fsPath = `${fsPath.replace(/\/$/, "")}/index.html`;
  }
  return {
    pathname: fsPath.startsWith(root) ? fsPath.slice(root.length) : pathname,
    fsPath,
  };
}

function createStaticServer(root) {
  return http.createServer(async (req, res) => {
    try {
      if (!req.url) {
        res.statusCode = 400;
        res.end("Bad request");
        return;
      }

      const { pathname, fsPath } = resolveFsPath(root, req.url);

      if (!existsSync(fsPath) || statSync(fsPath).isDirectory()) {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }

      res.setHeader("Content-Type", contentTypeForPath(pathname));

      if (
        pathname.endsWith(".html") ||
        pathname.endsWith(".css") ||
        pathname.endsWith(".js") ||
        pathname.endsWith(".xml") ||
        pathname.endsWith(".txt")
      ) {
        res.end(await readFile(fsPath, "utf8"));
        return;
      }

      createReadStream(fsPath).pipe(res);
    } catch (err) {
      res.statusCode = 500;
      res.end(String(err));
    }
  });
}

function listen(server, preferredPort = 0) {
  return new Promise((resolve) => {
    server.listen(preferredPort, "127.0.0.1", () => {
      const address = server.address();
      assert.ok(
        address && typeof address === "object" && address.port > 0,
        "Failed to pick an available port",
      );
      resolve(address.port);
    });
  });
}

async function runContactPiiProbe(browser, origin) {
  const piiName = "Pii Probe Ada";
  const piiEmail = "pii-probe-ada@example.com";
  const piiContext = await browser.newContext();
  await piiContext.route("https://support.singletonsd.com/**", (route) =>
    route.abort(),
  );
  await piiContext.addInitScript(() => {
    let lastOptions;
    window.__umamiTrackedHrefs = [];
    const record = () => {
      window.__umamiTrackedHrefs.push(location.href);
    };
    record();
    const wrap = (method) => {
      const original = history[method].bind(history);
      history[method] = (...args) => {
        const result = original(...args);
        record();
        return result;
      };
    };
    wrap("replaceState");
    wrap("pushState");
    window.turnstile = {
      render(container, options) {
        lastOptions = options;
        if (container instanceof HTMLElement) {
          container.dataset.turnstileReady = "true";
        }
        queueMicrotask(() => options?.callback?.("test-turnstile-token"));
        return "widget-pii";
      },
      reset() {
        queueMicrotask(() => lastOptions?.callback?.("test-turnstile-token"));
      },
      remove() {},
    };
  });
  const piiPage = await piiContext.newPage();
  try {
    await piiPage.route(
      "https://api.singletonsd.com/v1/leads",
      async (route) => {
        await route.fulfill({
          status: 202,
          contentType: "application/json",
          body: JSON.stringify({
            id: "550e8400-e29b-41d4-a716-446655440077",
          }),
        });
      },
    );
    await piiPage.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
    await piiPage.locator("#contact-name").fill(piiName);
    await piiPage.locator("#contact-email").fill(piiEmail);
    await piiPage.waitForTimeout(400);
    await piiPage.locator("#contact-company").fill("Example House");
    await piiPage.locator("#contact-role").selectOption("House owner");
    await piiPage
      .locator("#contact-message")
      .fill("Please follow up about a house lease.");
    await piiPage.locator("#contact-consent").check();
    await piiPage.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await piiPage.locator("[data-contact-form-submit]").click();
    await piiPage.waitForSelector("[data-contact-form-success]:not([hidden])");
    const tracked = await piiPage.evaluate(() => window.__umamiTrackedHrefs);
    const currentHref = piiPage.url();
    const referrer = await piiPage.evaluate(() => document.referrer);
    const assertPii = (url, label) =>
      assertNoContactPii(url, {
        origin,
        probeName: piiName,
        probeEmail: piiEmail,
        label,
      });
    assert.ok(Array.isArray(tracked) && tracked.length > 0);
    for (const href of tracked) {
      assertPii(href, "history URL");
    }
    assertPii(currentHref, "location.href after submit");
    if (referrer) {
      assertPii(referrer, "document.referrer");
    }
  } finally {
    await piiContext.close();
  }
}

function ensureLeadFormsDist(enabled) {
  const out = path.join(
    rootDir,
    "test-results",
    enabled ? "dist-lead-forms-on" : "dist-lead-forms-off",
  );
  mkdirSync(path.dirname(out), { recursive: true });
  const result = spawnSync(
    "pnpm",
    ["exec", "astro", "build", "--outDir", out],
    {
      cwd: rootDir,
      env: {
        ...process.env,
        PUBLIC_LEAD_INTAKE_ENABLED: enabled ? "true" : "false",
        PUBLIC_TURNSTILE_SITE_KEY:
          process.env.PUBLIC_TURNSTILE_SITE_KEY || "1x00000000000000000000AA",
        PUBLIC_FARO_COLLECTOR_URL: FARO_COLLECTOR_URL,
        PUBLIC_FARO_APP_NAME: FARO_APP_NAME,
      },
      stdio: "inherit",
    },
  );
  if (result.status !== 0) {
    throw new Error(
      enabled
        ? "Failed to build lead-forms-on dist."
        : "Failed to build lead-forms-off dist.",
    );
  }
  return out;
}

const piiOnly = process.env.LEAD_FORMS_PII_ONLY === "1";
const leadOffDist = piiOnly ? "" : ensureLeadFormsDist(false);
const leadOnDist = ensureLeadFormsDist(true);
const leadOnServer = createStaticServer(leadOnDist);
const leadOnPort = await listen(leadOnServer, port);
const origin = `http://127.0.0.1:${leadOnPort}`;

const browser = await chromium.launch();
// Failed submits report to Faro. Tests must not reach the real collector.
const realCollectorCalls = [];
const newContext = browser.newContext.bind(browser);
browser.newContext = async (options) => {
  const created = await newContext(options);
  await created.route(
    (url) => url.hostname.endsWith(".grafana.net"),
    (route) => {
      realCollectorCalls.push(route.request().url());
      return route.abort();
    },
  );
  await created.route(FARO_COLLECTOR_URL, (route) => route.abort());
  return created;
};
const context = await browser.newContext();
await context.route("https://support.singletonsd.com/**", (route) =>
  route.abort(),
);
await context.addInitScript(() => {
  let lastOptions;
  window.__turnstileResetCount = 0;
  window.turnstile = {
    render(container, options) {
      lastOptions = options;
      if (container instanceof HTMLElement) {
        container.dataset.turnstileReady = "true";
      }
      queueMicrotask(() => options?.callback?.("test-turnstile-token"));
      return "widget-test";
    },
    reset() {
      window.__turnstileResetCount += 1;
      queueMicrotask(() => lastOptions?.callback?.("test-turnstile-token"));
    },
    remove() {},
  };
});
const page = await context.newPage();

async function mockLeads(handler) {
  const posts = [];
  await page.route("https://api.singletonsd.com/v1/leads", async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    posts.push({
      url: request.url(),
      method: request.method(),
      contentType: request.headers()["content-type"],
      body,
    });
    const response = await handler(body);
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: JSON.stringify(response.json),
    });
  });
  return posts;
}

/** Two submits before React can disable the button: one lead, one event. */
async function assertDoubleSubmitPostsOnce(form) {
  const isWaitlist = form === "waitlist";
  const ctx = await browser.newContext();
  await ctx.route(/singletonsd\.com/, (route) => route.abort());
  await ctx.addInitScript(() => {
    window.__events = [];
    window.umami = { track: (...args) => window.__events.push(args) };
    window.__turnstileResets = 0;
    let options;
    window.turnstile = {
      render(_container, renderOptions) {
        options = renderOptions;
        queueMicrotask(() => options.callback("token-0"));
        return "widget-double";
      },
      reset() {
        window.__turnstileResets += 1;
        const token = `token-${window.__turnstileResets}`;
        setTimeout(() => options.callback(token), 50);
      },
      remove() {},
    };
  });
  const tab = await ctx.newPage();
  tab.setDefaultTimeout(10_000);
  const posts = [];
  let status = 202;
  await tab.route("https://api.singletonsd.com/v1/leads", async (route) => {
    posts.push(route.request().postDataJSON());
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(status === 202 ? { id: "double" } : {}),
    });
  });
  const submitTwice = async () => {
    await tab.locator(`[data-${form}-form-submit]:not([disabled])`).waitFor();
    await tab.evaluate(async (name) => {
      const element = document.querySelector(`[data-${name}-form-fields]`);
      element.requestSubmit();
      // The first call can settle, but React cannot render yet.
      for (let i = 0; i < 50; i += 1) await Promise.resolve();
      element.requestSubmit();
    }, form);
  };
  try {
    await tab.goto(`${origin}/${form}/`, { waitUntil: "networkidle" });
    await tab.locator(`#${form}-name`).fill("Ada Lovelace");
    await tab.locator(`#${form}-email`).fill("ada@example.com");
    if (!isWaitlist) {
      await tab.locator("#contact-company").fill("Example House");
      await tab.locator("#contact-role").selectOption("Other");
      await tab.locator("#contact-message").fill("Double submit.");
    }
    await tab.locator(`#${form}-consent`).check();

    // A failed submit posts once and leaves the form usable.
    status = 500;
    await submitTwice();
    await tab.locator(`[data-${form}-form-error]:not([hidden])`).waitFor();
    await tab.waitForTimeout(300);
    assert.equal(posts.length, 1, `${form}: failed double submit posts once`);

    // An edit after a failure resets Turnstile. The second submit must not post
    // the new id with the old token.
    status = 202;
    await tab.locator(`#${form}-name`).fill("Ada King");
    await submitTwice();
    await tab.waitForFunction(() => window.__turnstileResets === 1);
    await tab.waitForTimeout(300);
    assert.equal(posts.length, 1, `${form}: no post with the old token`);
    assert.equal(await tab.locator(`#${form}-consent-error`).count(), 0);
    posts.length = 0;

    await submitTwice();
    await tab.locator(`[data-${form}-form-success]:not([hidden])`).waitFor();
    await tab.waitForTimeout(300);
    assert.equal(posts.length, 1, `${form}: double submit posts once`);
    assert.equal(posts[0].name, "Ada King");
    assert.equal(posts[0].turnstileToken, "token-1");
    const signups = (await tab.evaluate(() => window.__events)).filter(
      ([name]) => name === "waitlist_signup",
    );
    assert.equal(signups.length, isWaitlist ? 1 : 0);
  } finally {
    await ctx.close();
  }
}

/** A request that times out keeps the values, so the next submit sends them. */
async function assertWaitlistRetriesAfterTimeout() {
  const ctx = await browser.newContext();
  await ctx.route(/singletonsd\.com/, (route) => route.abort());
  await ctx.addInitScript(TURNSTILE_STUB_SCRIPT);
  const tab = await ctx.newPage();
  tab.setDefaultTimeout(10_000);
  await tab.clock.install();
  const posts = [];
  await tab.route("https://api.singletonsd.com/v1/leads", async (route) => {
    posts.push(route.request().postDataJSON());
    if (posts.length === 1) return; // Never answers.
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({ id: "after-timeout" }),
    });
  });
  const submit = tab.locator("[data-waitlist-form-submit]:not([disabled])");
  try {
    await tab.goto(`${origin}/waitlist/`, { waitUntil: "networkidle" });
    await tab.locator("#waitlist-name").fill("Ada Lovelace");
    await tab.locator("#waitlist-email").fill("ada@example.com");
    await submit.click();
    await tab.locator("#waitlist-consent-error").waitFor();
    assert.equal(posts.length, 0, "nothing is sent without consent");

    await tab.locator("#waitlist-consent").check();
    // Enter on a checkbox keeps the focus in the fields during the request.
    await tab.locator("#waitlist-marketing").check();
    await Promise.all([
      tab.waitForRequest("https://api.singletonsd.com/v1/leads"),
      tab.locator("#waitlist-marketing").press("Enter"),
    ]);
    // Real time, for the browser to react to the submitting state.
    await tab.locator("[data-waitlist-form-fields][aria-busy]").waitFor();
    await tab.waitForTimeout(300);
    await tab.clock.runFor(15_500);
    await tab.locator("[data-waitlist-form-error]:not([hidden])").waitFor();
    await submit.click();
    await tab.locator("[data-waitlist-form-success]:not([hidden])").waitFor();
    assert.equal(posts.length, 2);
    assert.deepEqual(posts[1], posts[0]);
  } finally {
    await ctx.close();
  }
}

/**
 * Opens a page of the built site with a fake collector. `turnstile` is the body
 * of the Turnstile script, or null when the script is blocked.
 */
async function openReportingPage(url, { turnstile }) {
  const ctx = await browser.newContext();
  const payloads = [];
  await ctx.route(/^https:\/\/[^/]*singletonsd\.com\//, async (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    const file = pathname.replace(/^\/pr-preview\/[^/]+/, "");
    if (hostname !== "leasemate.singletonsd.com") return route.abort();
    await route.fulfill({
      response: await route.fetch({ url: `${origin}${file}` }),
    });
  });
  await ctx.route("https://challenges.cloudflare.com/**", (route) =>
    turnstile === null
      ? route.abort("failed")
      : route.fulfill({
          contentType: "application/javascript",
          body: turnstile,
        }),
  );
  await ctx.route(FARO_COLLECTOR_URL, async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, body: "" });
  });
  const tab = await ctx.newPage();
  tab.setDefaultTimeout(10_000);
  await tab.goto(url, { waitUntil: "load" });

  const failures = () =>
    payloads
      .flatMap((payload) => payload.events ?? [])
      .filter((event) => !event.name.startsWith("session_"))
      .map((event) => [event.name, event.attributes]);
  return {
    ctx,
    tab,
    payloads,
    /** The failure events so far, after time for an unwanted extra one. */
    async settledFailures(count) {
      const deadline = Date.now() + 10_000;
      while (failures().length < count && Date.now() < deadline) {
        await tab.waitForTimeout(50);
      }
      await tab.waitForTimeout(600);
      return failures();
    },
  };
}

async function fillLeadForm(tab, form) {
  await tab.locator(`#${form}-name`).fill("Ada Lovelace");
  await tab.locator(`#${form}-email`).fill("ada@example.com");
  if (form === "contact") {
    await tab.locator("#contact-company").fill("Example House");
    await tab.locator("#contact-role").selectOption("House owner");
    await tab.locator("#contact-message").fill("A question about a lease.");
  }
  await tab.locator(`#${form}-consent`).check();
}

/** Each failed request sends one event, with the right environment and no PII. */
async function assertFailedSubmitsReportOnce() {
  const site = "https://leasemate.singletonsd.com";
  const query = "?email=ada%40example.com&utm_source=ig#frag";
  await Promise.all(
    [
      ["waitlist", site, "production"],
      ["contact", `${site}/pr-preview/pr-1`, "preview"],
      ["waitlist", origin, "dev"],
    ].map(async ([form, base, environment]) => {
      const pageUrl = `${base}/${form}/`;
      const { ctx, tab, payloads, settledFailures } = await openReportingPage(
        `${pageUrl}${query}`,
        {
          turnstile: TURNSTILE_STUB_SCRIPT.replace(
            "reset() {}",
            "reset() { queueMicrotask(() => window.__token()); }",
          ).replace(
            "queueMicrotask(() =>",
            "window.__token = () => options.callback('test-turnstile-token'); queueMicrotask(() =>",
          ),
        },
      );
      try {
        const answers = [
          [422, "payload_invalid", "validation"],
          [500, "upstream", "server"],
          [500, "upstream", "server"],
          [403, "turnstile_failed", "turnstile"],
          [429, "rate_limited", "rate_limit"],
          // No answer at all, as with a CORS block.
          [0, "", "network"],
        ];
        let posts = 0;
        await tab.route(
          "https://api.singletonsd.com/v1/leads",
          async (route) => {
            const [status, error] = answers[posts];
            posts += 1;
            if (status === 0) return route.abort("failed");
            await route.fulfill({
              status,
              contentType: "application/json",
              body: JSON.stringify({ error }),
            });
          },
        );
        await fillLeadForm(tab, form);
        for (let sent = 1; sent <= answers.length; sent += 1) {
          await tab
            .locator(`[data-${form}-form-submit]:not([disabled])`)
            .click();
          assert.equal((await settledFailures(sent)).length, sent);
        }
        assert.equal(posts, answers.length);
        assert.deepEqual(
          await settledFailures(answers.length),
          answers.map(([status, , kind]) => [
            `${form}_submit_failed`,
            { kind, page: `leasemate-${form}`, status: String(status) },
          ]),
        );
        const sessionStarts = payloads
          .flatMap((payload) => payload.events ?? [])
          .filter((event) => event.name === "session_start");
        assert.ok(sessionStarts.length <= 1, "at most one session_start");
        for (const { meta } of payloads) {
          assert.equal(meta.app.name, FARO_APP_NAME);
          assert.equal(meta.app.environment, environment);
          assert.equal(meta.page.url, pageUrl);
        }
        assert.doesNotMatch(
          JSON.stringify(payloads),
          /ada|lovelace|example\.com|example house|a lease|utm_source|test-turnstile-token/i,
        );
        assert.equal(await tab.evaluate(() => "faro" in window), false);
      } finally {
        await ctx.close();
      }
    }),
  );
}

/** A widget that never loads is reported once per page load. */
async function assertTurnstileFailuresReportOnce() {
  const turnstileEvent = (form) => [
    `${form}_submit_failed`,
    { kind: "turnstile", page: `leasemate-${form}`, status: "0" },
  ];
  // The button is disabled without a token, so this skips it.
  const forceSubmit = async (tab, form) => {
    await fillLeadForm(tab, form);
    await tab
      .locator(`[data-${form}-form-fields]`)
      .evaluate((element) => element.requestSubmit());
    await tab.getByText("Please complete the verification check.").waitFor();
  };
  await Promise.all(
    ["waitlist", "contact"].flatMap((form) => [
      (async () => {
        const { ctx, tab, settledFailures } = await openReportingPage(
          `${origin}/${form}/`,
          { turnstile: null },
        );
        try {
          assert.deepEqual(await settledFailures(1), [turnstileEvent(form)]);
          await tab.locator("[data-lead-turnstile-retry]").click();
          await tab.locator("[data-lead-turnstile-retry]").waitFor();
          await forceSubmit(tab, form);
          assert.equal((await settledFailures(1)).length, 1, "still one");
          await tab.reload();
          assert.equal((await settledFailures(2)).length, 2, "a new page load");
        } finally {
          await ctx.close();
        }
      })(),
      (async () => {
        // Loaded, but it never gives a token.
        const { ctx, tab, settledFailures } = await openReportingPage(
          `${origin}/${form}/`,
          {
            turnstile:
              "window.turnstile = { render: () => 'w', reset() {}, remove() {} };",
          },
        );
        try {
          assert.deepEqual(await settledFailures(0), []);
          await forceSubmit(tab, form);
          const expected = form === "waitlist" ? [turnstileEvent(form)] : [];
          assert.deepEqual(await settledFailures(expected.length), expected);
        } finally {
          await ctx.close();
        }
      })(),
    ]),
  );
}

/** A script request that never answers must end in the retry button. */
async function assertHungTurnstileTimesOut() {
  const ctx = await browser.newContext();
  await ctx.route(/singletonsd\.com/, (route) => route.abort());
  const tab = await ctx.newPage();
  tab.setDefaultTimeout(10_000);
  await tab.clock.install();
  let hang = true;
  let requests = 0;
  await tab.route("https://challenges.cloudflare.com/**", async (route) => {
    requests += 1;
    if (hang) return;
    await route.fulfill({
      contentType: "application/javascript",
      body: TURNSTILE_STUB_SCRIPT,
    });
  });
  const retry = tab.locator("[data-lead-turnstile-retry]");
  try {
    await tab.goto(`${origin}/waitlist/`, { waitUntil: "domcontentloaded" });
    await tab.locator("script[data-lead-turnstile-script]").waitFor({
      state: "attached",
    });
    await tab.clock.runFor(14_000);
    assert.equal(await retry.count(), 0, "no error before the timeout");
    await tab.clock.runFor(1_500);
    await retry.waitFor();
    assert.equal(
      (await tab.locator("[data-waitlist-form-error]").innerText()).trim(),
      TURNSTILE_LOAD_ERROR,
    );
    hang = false;
    await retry.click();
    await tab.locator("[data-waitlist-form-submit]:not([disabled])").waitFor();
    assert.equal(requests, 2);
    // The timer of the first load must not break the second one.
    await tab.clock.runFor(20_000);
    assert.equal(await retry.count(), 0);
  } finally {
    await ctx.close();
  }
}

try {
  if (piiOnly) {
    await runContactPiiProbe(browser, origin);
    console.log("lead-forms: pii-only ok");
  } else {
    {
      const flagOffServer = createStaticServer(leadOffDist);
      const flagOffPort = await listen(flagOffServer);
      const flagOffOrigin = `http://127.0.0.1:${flagOffPort}`;
      const flagOffPage = await context.newPage();
      try {
        await flagOffPage.goto(`${flagOffOrigin}/contact/`, {
          waitUntil: "networkidle",
        });
        await flagOffPage.waitForSelector("[data-contact-opening-soon]");
        assert.equal(
          await flagOffPage.locator("[data-contact-form]").count(),
          0,
        );
        await flagOffPage.goto(`${flagOffOrigin}/waitlist/`, {
          waitUntil: "networkidle",
        });
        await flagOffPage.waitForSelector("[data-waitlist-opening-soon]");
        assert.equal(
          await flagOffPage.locator("[data-waitlist-form]").count(),
          0,
        );
      } finally {
        await flagOffPage.close();
        flagOffServer.close();
      }
    }

    const successPosts = await mockLeads(async () => ({
      status: 202,
      json: { id: "550e8400-e29b-41d4-a716-446655440000" },
    }));

    await page.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-lead-turnstile]");
    await page.locator("#contact-name").fill("Ada Lovelace");
    await page.locator("#contact-company").fill("Example House");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-phone").fill("+61 400 000 000");
    await page.locator("#contact-role").selectOption("House owner");
    await page
      .locator("#contact-message")
      .fill("Please follow up about a house lease.");
    await page.locator("#contact-consent").check();
    assert.equal(await page.locator("#contact-marketing").isChecked(), false);
    const honeypot = page.locator(".lead-form__honeypot input");
    assert.equal(await honeypot.getAttribute("name"), "lm_hp_trap");
    assert.notEqual(await honeypot.getAttribute("name"), "website");
    assert.equal(await honeypot.getAttribute("autocomplete"), "off");
    assert.equal(await honeypot.getAttribute("tabindex"), "-1");

    const submit = page.locator("[data-contact-form-submit]");
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await submit.click();
    await page.waitForSelector("[data-contact-form-success]:not([hidden])");

    assert.equal(successPosts.length, 1);
    assert.equal(successPosts[0].url, "https://api.singletonsd.com/v1/leads");
    assert.equal(successPosts[0].method, "POST");
    assert.match(successPosts[0].contentType, /application\/json/);
    const sent = successPosts[0].body;
    assert.equal(sent.formType, "contact");
    assert.equal(sent.product, "leasemate");
    assert.equal(sent.sourceSite, "https://leasemate.singletonsd.com");
    assert.equal(sent.sourcePage, "/contact");
    assert.equal(sent.name, "Ada Lovelace");
    assert.equal(sent.email, "ada@example.com");
    assert.equal(sent.company, "Example House");
    assert.equal(sent.phone, "+61 400 000 000");
    assert.equal(sent.consent, true);
    assert.equal(sent.consentTextVersion, "leasemate-privacy-2026-11-23");
    assert.equal(sent.marketingOptIn, false);
    assert.equal(sent.turnstileToken, "test-turnstile-token");
    assert.match(sent.submissionId, /^[0-9a-f-]{36}$/i);
    assert.match(sent.message, /I am a… House owner/);
    assert.equal("role" in sent, false);
    assert.equal("website" in sent, false);
    assert.ok(JSON.stringify(sent).length < 16 * 1024);

    await page.unroute("https://api.singletonsd.com/v1/leads");

    const errorPosts = await mockLeads(async () => ({
      status: 400,
      json: { error: "payload_invalid", details: ["email"] },
    }));
    await page.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
    await page.locator("#contact-name").fill("Ada Lovelace");
    await page.locator("#contact-company").fill("Example House");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-role").selectOption("Lease holder");
    await page
      .locator("#contact-message")
      .fill("Please follow up about a room lease.");
    await page.locator("#contact-consent").check();
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await page.locator("[data-contact-form-submit]").click();
    await page.waitForSelector("[data-contact-form-error]:not([hidden])");
    const errorText = await page
      .locator("[data-contact-form-error]")
      .innerText();
    assert.match(errorText, /Email/i);
    assert.equal(errorPosts.length, 1);

    await page.unroute("https://api.singletonsd.com/v1/leads");

    await page.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await page.locator("[data-contact-form-submit]").click();
    await page.waitForSelector("#contact-name-error");
    assert.equal(
      await page.locator("#contact-name").getAttribute("aria-describedby"),
      "contact-name-error",
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "contact-name",
    );

    let retryCalls = 0;
    const retryPosts = await mockLeads(async () => {
      retryCalls += 1;
      if (retryCalls === 1) {
        return { status: 500, json: { error: "upstream" } };
      }
      return {
        status: 202,
        json: { id: "550e8400-e29b-41d4-a716-446655440002" },
      };
    });
    await page.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
    await page.locator("#contact-name").fill("Ada Lovelace");
    await page.locator("#contact-company").fill("Example House");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-role").selectOption("Other");
    await page
      .locator("#contact-message")
      .fill("Retry without changing the payload.");
    await page.locator("#contact-consent").check();
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await page.locator("[data-contact-form-submit]").click();
    await page.waitForSelector("[data-contact-form-error]:not([hidden])");
    assert.equal(
      await page.evaluate(() => window.__turnstileResetCount),
      0,
      "500 must keep the Turnstile token (no widget reset)",
    );
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await page.locator("[data-contact-form-submit]").click();
    await page.waitForSelector("[data-contact-form-success]:not([hidden])");
    assert.equal(retryPosts.length, 2);
    assert.equal(
      retryPosts[0].body.submissionId,
      retryPosts[1].body.submissionId,
    );
    assert.equal(
      retryPosts[0].body.turnstileToken,
      retryPosts[1].body.turnstileToken,
    );
    assert.match(retryPosts[0].body.submissionId, /^[0-9a-f-]{36}$/i);

    await page.unroute("https://api.singletonsd.com/v1/leads");

    let conflictCalls = 0;
    const conflictPosts = await mockLeads(async () => {
      conflictCalls += 1;
      if (conflictCalls === 1) {
        return { status: 409, json: { error: "idempotency_payload_conflict" } };
      }
      return {
        status: 202,
        json: { id: "550e8400-e29b-41d4-a716-446655440082" },
      };
    });
    await page.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
    await page.locator("#contact-name").fill("Ada Lovelace");
    await page.locator("#contact-company").fill("Example House");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-role").selectOption("Other");
    await page
      .locator("#contact-message")
      .fill("Idempotency payload conflict.");
    await page.locator("#contact-consent").check();
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await page.locator("[data-contact-form-submit]").click();
    await page.waitForSelector("[data-contact-form-error]:not([hidden])");
    const conflictText = await page
      .locator("[data-contact-form-error]")
      .innerText();
    assert.match(conflictText, /try again/i);
    assert.equal(
      await page.evaluate(() => window.__turnstileResetCount),
      1,
      "409 must reset Turnstile and rotate submissionId",
    );
    await page.waitForFunction(
      () => !document.querySelector("[data-contact-form-submit]")?.disabled,
    );
    await page.locator("[data-contact-form-submit]").click();
    await page.waitForSelector("[data-contact-form-success]:not([hidden])");
    assert.equal(conflictPosts.length, 2);
    assert.notEqual(
      conflictPosts[0].body.submissionId,
      conflictPosts[1].body.submissionId,
    );

    await page.unroute("https://api.singletonsd.com/v1/leads");

    const disabledPosts = await mockLeads(async () => ({
      status: 404,
      json: { error: "function_disabled" },
    }));
    await page.goto(`${origin}/waitlist/`, { waitUntil: "networkidle" });
    const waitlistHoneypot = page.locator(".lead-form__honeypot input");
    assert.equal(await waitlistHoneypot.getAttribute("name"), "lm_hp_trap");
    assert.notEqual(await waitlistHoneypot.getAttribute("name"), "website");
    assert.equal(await waitlistHoneypot.getAttribute("autocomplete"), "off");
    assert.equal(await waitlistHoneypot.getAttribute("tabindex"), "-1");
    await page.locator("#waitlist-name").fill("Ada Lovelace");
    await page.locator("#waitlist-email").fill("ada@example.com");
    await page.locator("#waitlist-consent").check();
    assert.equal(await page.locator("#waitlist-marketing").isChecked(), false);
    await page.waitForFunction(
      () => !document.querySelector("[data-waitlist-form-submit]")?.disabled,
    );
    await page.locator("[data-waitlist-form-submit]").click();
    await page.waitForSelector("[data-waitlist-form-error]:not([hidden])");
    const waitlistError = await page
      .locator("[data-waitlist-form-error]")
      .innerText();
    assert.match(waitlistError, /temporarily unavailable/i);
    assert.equal(disabledPosts.length, 1);
    assert.equal(disabledPosts[0].body.formType, "waitlist");
    assert.equal(disabledPosts[0].body.product, "leasemate");
    assert.equal(disabledPosts[0].body.feature, "waitlist");
    assert.equal(
      disabledPosts[0].body.sourceSite,
      "https://leasemate.singletonsd.com",
    );
    assert.equal(
      disabledPosts[0].body.consentTextVersion,
      WAITLIST_CONSENT_TEXT_VERSION,
    );
    assert.equal(disabledPosts[0].body.marketingOptIn, false);
    assertWaitlistPostKeys(disabledPosts[0].body);

    await page.unroute("https://api.singletonsd.com/v1/leads");
    const waitlistSuccess = await mockLeads(async () => ({
      status: 202,
      json: { id: "550e8400-e29b-41d4-a716-446655440001" },
    }));
    await page.goto(`${origin}/waitlist/`, { waitUntil: "networkidle" });
    await page.locator("#waitlist-name").fill("Ada Lovelace");
    await page.locator("#waitlist-email").fill("ada@example.com");
    await page.locator("#waitlist-consent").check();
    await page.waitForFunction(
      () => !document.querySelector("[data-waitlist-form-submit]")?.disabled,
    );
    await page.locator("[data-waitlist-form-submit]").click();
    await page.waitForSelector("[data-waitlist-form-success]:not([hidden])");
    assert.equal(waitlistSuccess.length, 1);
    assert.equal(waitlistSuccess[0].body.formType, "waitlist");
    assert.equal(waitlistSuccess[0].body.sourcePage, "/waitlist");
    assert.equal(
      waitlistSuccess[0].body.consentTextVersion,
      WAITLIST_CONSENT_TEXT_VERSION,
    );
    assert.equal(waitlistSuccess[0].body.marketingOptIn, false);
    assertWaitlistPostKeys(waitlistSuccess[0].body);

    {
      const utmContext = await browser.newContext({
        ignoreHTTPSErrors: true,
      });
      await utmContext.route("https://support.singletonsd.com/**", (route) =>
        route.abort(),
      );
      await utmContext.addInitScript(() => {
        let lastOptions;
        window.turnstile = {
          render(container, options) {
            lastOptions = options;
            if (container instanceof HTMLElement) {
              container.dataset.turnstileReady = "true";
            }
            queueMicrotask(() => options?.callback?.("test-turnstile-token"));
            return "widget-utm";
          },
          reset() {
            queueMicrotask(() =>
              lastOptions?.callback?.("test-turnstile-token"),
            );
          },
          remove() {},
        };
      });
      const utmPage = await utmContext.newPage();
      const utmPosts = [];
      try {
        await utmPage.route(
          "https://leasemate.singletonsd.com/**",
          async (route) => {
            const url = new URL(route.request().url());
            const localUrl = `${origin}${url.pathname}${url.search}`;
            const response = await route.fetch({ url: localUrl });
            await route.fulfill({ response });
          },
        );
        await utmPage.route("https://analytics.singletonsd.com/**", (route) =>
          route.abort(),
        );
        await utmPage.route("https://challenges.cloudflare.com/**", (route) =>
          route.abort(),
        );
        await utmPage.route(
          "https://api.singletonsd.com/v1/leads",
          async (route) => {
            const request = route.request();
            const body = request.postDataJSON();
            utmPosts.push(body);
            await route.fulfill({
              status: 202,
              contentType: "application/json",
              body: JSON.stringify({
                id: "550e8400-e29b-41d4-a716-446655440099",
              }),
            });
          },
        );
        await utmPage.goto(WAITLIST_UTM_URL, { waitUntil: "networkidle" });
        const consentLabel = await utmPage
          .locator("label:has(#waitlist-consent)")
          .innerText();
        const marketingLabel = await utmPage
          .locator("label:has(#waitlist-marketing)")
          .innerText();
        const notice = await utmPage
          .locator("[data-waitlist-form-notice]")
          .innerText();
        assert.equal(
          consentLabel.replace(/\s+/g, " ").trim(),
          "I have read the LeaseMate Waitlist Privacy Notice and agree to join the LeaseMate waitlist. LeaseMate will email me at the address I entered when early access is ready, including the founding member discount (my first 3 months free, then 25% off the standard price until 12 months from the day my account is created), which applies to everyone who joins the waitlist before it closes.",
        );
        assert.match(
          marketingLabel,
          /Optional: send me occasional updates about LeaseMate/,
        );
        assert.doesNotMatch(consentLabel, /the day I start|500 places/);
        assert.equal(
          notice.replace(/\s+/g, " ").trim(),
          "LeaseMate is run by Singleton Software Pty Ltd as trustee for the Singleton Trust (ABN 80 117 420 830). We use your email address to tell you when early access is ready, including the founding member discount of your first 3 months free, then 25% off the standard price until 12 months from the day your account is created, which applies to everyone who joins the waitlist before it closes, and, only if you tick the optional box, to send you news, tips and offers about LeaseMate, until you unsubscribe. We also record which link or post brought you here, and your IP address and browser details when you submit the form. You can unsubscribe at any time. Unsubscribing does not cancel the founding member discount. See our LeaseMate Waitlist Privacy Notice.",
        );
        assert.doesNotMatch(notice, /the day you start|500 places/);
        assert.doesNotMatch(marketingLabel, /Unchecked by default/);
        assert.equal(
          await utmPage.locator("#waitlist-marketing").isChecked(),
          false,
        );
        await utmPage.locator("#waitlist-name").fill("Ada Lovelace");
        await utmPage.locator("#waitlist-email").fill("ada@example.com");
        await utmPage.locator("#waitlist-consent").check();
        await utmPage.waitForFunction(
          () =>
            !document.querySelector("[data-waitlist-form-submit]")?.disabled,
        );
        await utmPage.locator("[data-waitlist-form-submit]").click();
        await utmPage.waitForSelector(
          "[data-waitlist-form-success]:not([hidden])",
        );
        const successText = await utmPage
          .locator("[data-waitlist-form-success]")
          .innerText();
        assert.match(successText, /early access is ready/);
        assert.equal(utmPosts.length, 1);
        const sent = utmPosts[0];
        assert.equal(sent.utmSource, "instagram");
        assert.equal(sent.utmMedium, "social");
        assert.equal(sent.utmCampaign, "waitlist-launch");
        assert.equal(sent.utmContent, "bio");
        assert.equal("utmTerm" in sent, false);
        assert.equal(sent.landingPage, sanitiseLandingPage(WAITLIST_UTM_URL));
        assert.equal(
          sent.landingPage,
          "https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio",
        );
        assert.equal("referrer" in sent, false);
        assert.equal(sent.sourcePage, "/waitlist");
        assert.equal(sent.sourceSite, "https://leasemate.singletonsd.com");
        assert.equal(sent.formType, "waitlist");
        assert.equal(sent.product, "leasemate");
        assert.equal(sent.feature, "waitlist");
        assert.equal(sent.consent, true);
        assert.equal(sent.consentTextVersion, WAITLIST_CONSENT_TEXT_VERSION);
        assert.equal(
          sent.consentTextVersion,
          "leasemate-waitlist-notice-2026-11-29c",
        );
        assert.equal(sent.marketingOptIn, false);
        assertWaitlistPostKeys(sent);
      } finally {
        await utmContext.close();
      }
    }

    const failContext = await browser.newContext();
    await failContext.route("https://support.singletonsd.com/**", (route) =>
      route.abort(),
    );
    const failPage = await failContext.newPage();
    try {
      let allowTurnstileScript = false;
      await failPage.route(
        (url) =>
          url.hostname === "challenges.cloudflare.com" &&
          url.pathname.includes("/turnstile/"),
        async (route) => {
          if (!allowTurnstileScript) {
            await route.abort("failed");
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: "application/javascript",
            body: TURNSTILE_STUB_SCRIPT,
          });
        },
      );
      await failPage.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
      await failPage.waitForSelector("[data-lead-turnstile-retry]");
      const loadError = await failPage
        .locator("[data-contact-form-error]:not([hidden])")
        .innerText();
      assert.equal(loadError.trim(), TURNSTILE_LOAD_ERROR);
      assert.equal(
        await failPage.locator("[data-contact-form-submit]").isDisabled(),
        true,
      );
      allowTurnstileScript = true;
      await failPage.locator("[data-lead-turnstile-retry]").click();
      await failPage.waitForFunction(
        () => !document.querySelector("[data-contact-form-submit]")?.disabled,
      );
    } finally {
      await failContext.close();
    }

    await runContactPiiProbe(browser, origin);

    {
      await page.goto(
        `${origin}/contact/?name=Ada%20Lovelace&email=ada%40example.com&role=owner`,
        { waitUntil: "networkidle" },
      );
      await page.waitForFunction(() => {
        const url = new URL(location.href);
        return !url.searchParams.has("name") && !url.searchParams.has("email");
      });
      assert.equal(await page.locator("#contact-name").inputValue(), "");
      assert.equal(await page.locator("#contact-email").inputValue(), "");
      assert.equal(
        await page.locator("#contact-role").inputValue(),
        "House owner",
      );
      const strippedUrl = new URL(page.url());
      assert.equal(strippedUrl.searchParams.has("name"), false);
      assert.equal(strippedUrl.searchParams.has("email"), false);
      assert.equal(strippedUrl.searchParams.get("role"), "owner");
      assertNoContactPii(page.url(), {
        origin,
        label: "stripped inbound query",
      });
    }

    {
      const tsContext = await browser.newContext();
      await tsContext.route("https://support.singletonsd.com/**", (route) =>
        route.abort(),
      );
      await tsContext.addInitScript(() => {
        let lastOptions;
        let tokenN = 0;
        window.__turnstileResetCount = 0;
        window.turnstile = {
          render(container, options) {
            lastOptions = options;
            if (container instanceof HTMLElement) {
              container.dataset.turnstileReady = "true";
            }
            tokenN += 1;
            const token = `test-turnstile-token-${tokenN}`;
            queueMicrotask(() => options?.callback?.(token));
            return "widget-403";
          },
          reset() {
            window.__turnstileResetCount += 1;
            tokenN += 1;
            const token = `test-turnstile-token-${tokenN}`;
            queueMicrotask(() => lastOptions?.callback?.(token));
          },
          remove() {},
        };
      });
      const tsPage = await tsContext.newPage();
      const posts = [];
      try {
        await tsPage.route(
          "https://api.singletonsd.com/v1/leads",
          async (route) => {
            const body = route.request().postDataJSON();
            posts.push(body);
            if (posts.length === 1) {
              await route.fulfill({
                status: 403,
                contentType: "application/json",
                body: JSON.stringify({ error: "turnstile_failed" }),
              });
              return;
            }
            await route.fulfill({
              status: 202,
              contentType: "application/json",
              body: JSON.stringify({
                id: "550e8400-e29b-41d4-a716-446655440078",
              }),
            });
          },
        );
        await tsPage.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
        await tsPage.locator("#contact-name").fill("Ada Lovelace");
        await tsPage.locator("#contact-company").fill("Example House");
        await tsPage.locator("#contact-email").fill("ada@example.com");
        await tsPage.locator("#contact-role").selectOption("Other");
        await tsPage.locator("#contact-message").fill("Turnstile retry.");
        await tsPage.locator("#contact-consent").check();
        await tsPage.waitForFunction(
          () => !document.querySelector("[data-contact-form-submit]")?.disabled,
        );
        await tsPage.locator("[data-contact-form-submit]").click();
        await tsPage.waitForSelector("[data-contact-form-error]:not([hidden])");
        assert.equal(
          await tsPage.evaluate(() => window.__turnstileResetCount),
          1,
        );
        await tsPage.waitForFunction(
          () => !document.querySelector("[data-contact-form-submit]")?.disabled,
        );
        await tsPage.locator("[data-contact-form-submit]").click();
        await tsPage.waitForSelector(
          "[data-contact-form-success]:not([hidden])",
        );
        assert.equal(posts.length, 2);
        assert.notEqual(posts[0].submissionId, posts[1].submissionId);
        assert.notEqual(posts[0].turnstileToken, posts[1].turnstileToken);
      } finally {
        await tsContext.close();
      }
    }

    {
      const editContext = await browser.newContext();
      await editContext.route("https://support.singletonsd.com/**", (route) =>
        route.abort(),
      );
      await editContext.addInitScript(() => {
        let lastOptions;
        let tokenN = 0;
        window.__turnstileResetCount = 0;
        window.turnstile = {
          render(container, options) {
            lastOptions = options;
            if (container instanceof HTMLElement) {
              container.dataset.turnstileReady = "true";
            }
            tokenN += 1;
            const token = `test-turnstile-token-${tokenN}`;
            queueMicrotask(() => options?.callback?.(token));
            return "widget-500-edit";
          },
          reset() {
            window.__turnstileResetCount += 1;
            tokenN += 1;
            const token = `test-turnstile-token-${tokenN}`;
            queueMicrotask(() => lastOptions?.callback?.(token));
          },
          remove() {},
        };
      });
      const editPage = await editContext.newPage();
      const editPosts = [];
      try {
        await editPage.route(
          "https://api.singletonsd.com/v1/leads",
          async (route) => {
            const body = route.request().postDataJSON();
            editPosts.push(body);
            if (editPosts.length === 1) {
              await route.fulfill({
                status: 500,
                contentType: "application/json",
                body: JSON.stringify({ error: "upstream" }),
              });
              return;
            }
            await route.fulfill({
              status: 202,
              contentType: "application/json",
              body: JSON.stringify({
                id: "550e8400-e29b-41d4-a716-446655440083",
              }),
            });
          },
        );
        await editPage.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
        await editPage.locator("#contact-name").fill("Ada Lovelace");
        await editPage.locator("#contact-company").fill("Example House");
        await editPage.locator("#contact-email").fill("ada@example.com");
        await editPage.locator("#contact-role").selectOption("Other");
        await editPage.locator("#contact-message").fill("Edit after 500.");
        await editPage.locator("#contact-consent").check();
        await editPage.waitForFunction(
          () => !document.querySelector("[data-contact-form-submit]")?.disabled,
        );
        await editPage.locator("[data-contact-form-submit]").click();
        await editPage.waitForSelector(
          "[data-contact-form-error]:not([hidden])",
        );
        assert.equal(
          await editPage.evaluate(() => window.__turnstileResetCount),
          0,
        );
        assert.equal(editPosts.length, 1);
        const firstId = editPosts[0].submissionId;
        const firstToken = editPosts[0].turnstileToken;
        await editPage.locator("#contact-name").fill("Ada Lovelace Edited");
        await editPage.waitForFunction(
          () => !document.querySelector("[data-contact-form-submit]")?.disabled,
        );
        await editPage.locator("[data-contact-form-submit]").click();
        await editPage.waitForFunction(
          () => window.__turnstileResetCount === 1,
        );
        assert.equal(
          editPosts.length,
          1,
          "rotated id must reset Turnstile and not POST the old token",
        );
        assert.equal(
          await editPage.locator("[data-contact-form-error]").innerText(),
          VERIFICATION_REFRESHED,
        );
        await editPage.waitForFunction(
          () => !document.querySelector("[data-contact-form-submit]")?.disabled,
        );
        await editPage.locator("[data-contact-form-submit]").click();
        await editPage.waitForSelector(
          "[data-contact-form-success]:not([hidden])",
        );
        assert.equal(editPosts.length, 2);
        assert.notEqual(editPosts[1].submissionId, firstId);
        assert.notEqual(editPosts[1].turnstileToken, firstToken);
      } finally {
        await editContext.close();
      }
    }

    {
      const waitlistTsContext = await browser.newContext();
      await waitlistTsContext.route(
        "https://support.singletonsd.com/**",
        (route) => route.abort(),
      );
      await waitlistTsContext.addInitScript(() => {
        let lastOptions;
        let tokenN = 0;
        window.__turnstileResetCount = 0;
        window.turnstile = {
          render(container, options) {
            lastOptions = options;
            if (container instanceof HTMLElement) {
              container.dataset.turnstileReady = "true";
            }
            tokenN += 1;
            const token = `test-turnstile-token-${tokenN}`;
            queueMicrotask(() => options?.callback?.(token));
            return "widget-waitlist-403";
          },
          reset() {
            window.__turnstileResetCount += 1;
            tokenN += 1;
            const token = `test-turnstile-token-${tokenN}`;
            queueMicrotask(() => lastOptions?.callback?.(token));
          },
          remove() {},
        };
      });
      const waitlistTsPage = await waitlistTsContext.newPage();
      const waitlistPosts = [];
      try {
        await waitlistTsPage.route(
          "https://api.singletonsd.com/v1/leads",
          async (route) => {
            const body = route.request().postDataJSON();
            waitlistPosts.push(body);
            if (waitlistPosts.length === 1) {
              await route.fulfill({
                status: 403,
                contentType: "application/json",
                body: JSON.stringify({ error: "turnstile_failed" }),
              });
              return;
            }
            await route.fulfill({
              status: 202,
              contentType: "application/json",
              body: JSON.stringify({
                id: "550e8400-e29b-41d4-a716-446655440080",
              }),
            });
          },
        );
        await waitlistTsPage.goto(`${origin}/waitlist/`, {
          waitUntil: "networkidle",
        });
        await waitlistTsPage.locator("#waitlist-name").fill("Ada Lovelace");
        await waitlistTsPage.locator("#waitlist-email").fill("ada@example.com");
        await waitlistTsPage.locator("#waitlist-consent").check();
        await waitlistTsPage.waitForFunction(
          () =>
            !document.querySelector("[data-waitlist-form-submit]")?.disabled,
        );
        await waitlistTsPage.locator("[data-waitlist-form-submit]").click();
        await waitlistTsPage.waitForSelector(
          "[data-waitlist-form-error]:not([hidden])",
        );
        assert.equal(
          await waitlistTsPage.evaluate(() => window.__turnstileResetCount),
          1,
        );
        await waitlistTsPage.waitForFunction(
          () =>
            !document.querySelector("[data-waitlist-form-submit]")?.disabled,
        );
        await waitlistTsPage.locator("[data-waitlist-form-submit]").click();
        await waitlistTsPage.waitForSelector(
          "[data-waitlist-form-success]:not([hidden])",
        );
        assert.equal(waitlistPosts.length, 2);
        assert.notEqual(
          waitlistPosts[0].submissionId,
          waitlistPosts[1].submissionId,
        );
        assert.notEqual(
          waitlistPosts[0].turnstileToken,
          waitlistPosts[1].turnstileToken,
        );
      } finally {
        await waitlistTsContext.close();
      }
    }

    {
      const waitlistKeepContext = await browser.newContext();
      await waitlistKeepContext.route(
        "https://support.singletonsd.com/**",
        (route) => route.abort(),
      );
      await waitlistKeepContext.addInitScript(() => {
        let lastOptions;
        window.__turnstileResetCount = 0;
        window.turnstile = {
          render(container, options) {
            lastOptions = options;
            if (container instanceof HTMLElement) {
              container.dataset.turnstileReady = "true";
            }
            queueMicrotask(() => options?.callback?.("test-turnstile-token"));
            return "widget-waitlist-500";
          },
          reset() {
            window.__turnstileResetCount += 1;
            queueMicrotask(() =>
              lastOptions?.callback?.("test-turnstile-token"),
            );
          },
          remove() {},
        };
      });
      const waitlistKeepPage = await waitlistKeepContext.newPage();
      const waitlistKeepPosts = [];
      try {
        await waitlistKeepPage.route(
          "https://api.singletonsd.com/v1/leads",
          async (route) => {
            const body = route.request().postDataJSON();
            waitlistKeepPosts.push(body);
            if (waitlistKeepPosts.length === 1) {
              // Long enough for React to render the submitting state.
              await new Promise((resolve) => setTimeout(resolve, 300));
              await route.fulfill({
                status: 500,
                contentType: "application/json",
                body: JSON.stringify({ error: "upstream" }),
              });
              return;
            }
            await route.fulfill({
              status: 202,
              contentType: "application/json",
              body: JSON.stringify({
                id: "550e8400-e29b-41d4-a716-446655440081",
              }),
            });
          },
        );
        await waitlistKeepPage.goto(`${origin}/waitlist/`, {
          waitUntil: "networkidle",
        });
        await waitlistKeepPage.locator("#waitlist-name").fill("Ada Lovelace");
        await waitlistKeepPage
          .locator("#waitlist-email")
          .fill("ada@example.com");
        await waitlistKeepPage.locator("#waitlist-company").fill("Lovelace");
        await waitlistKeepPage.locator("#waitlist-consent").check();
        await waitlistKeepPage.locator("#waitlist-marketing").check();
        await waitlistKeepPage.waitForFunction(
          () =>
            !document.querySelector("[data-waitlist-form-submit]")?.disabled,
        );
        // Enter on a checkbox keeps the focus in the fields during the request.
        await waitlistKeepPage.locator("#waitlist-consent").press("Enter");
        await waitlistKeepPage.waitForSelector(
          "[data-waitlist-form-error]:not([hidden])",
        );
        assert.equal(
          await waitlistKeepPage.evaluate(() => window.__turnstileResetCount),
          0,
        );
        await waitlistKeepPage.waitForFunction(
          () =>
            !document.querySelector("[data-waitlist-form-submit]")?.disabled,
        );
        await waitlistKeepPage.locator("[data-waitlist-form-submit]").click();
        await waitlistKeepPage.waitForSelector(
          "[data-waitlist-form-success]:not([hidden])",
        );
        assert.equal(waitlistKeepPosts.length, 2);
        assert.equal(waitlistKeepPosts[0].marketingOptIn, true);
        // The same values, submissionId and Turnstile token.
        assert.deepEqual(waitlistKeepPosts[1], waitlistKeepPosts[0]);

        // Edited after a failure: the first click only refreshes the check, and
        // says so.
        waitlistKeepPosts.length = 0;
        await waitlistKeepPage.reload({ waitUntil: "networkidle" });
        await waitlistKeepPage.locator("#waitlist-name").fill("Ada Lovelace");
        await waitlistKeepPage
          .locator("#waitlist-email")
          .fill("ada@example.com");
        await waitlistKeepPage.locator("#waitlist-consent").check();
        const submit = waitlistKeepPage.locator("[data-waitlist-form-submit]");
        const alert = waitlistKeepPage.locator("[data-waitlist-form-error]");
        await submit.click();
        await alert.waitFor();
        await waitlistKeepPage.locator("#waitlist-name").fill("Ada Edited");
        await submit.click();
        await waitlistKeepPage.waitForFunction(
          () => window.__turnstileResetCount === 1,
        );
        assert.equal(await alert.innerText(), VERIFICATION_REFRESHED);
        assert.equal(waitlistKeepPosts.length, 1);
        await submit.click();
        await waitlistKeepPage.waitForSelector(
          "[data-waitlist-form-success]:not([hidden])",
        );
        assert.equal(waitlistKeepPosts.length, 2);
        assert.equal(waitlistKeepPosts[1].name, "Ada Edited");
      } finally {
        await waitlistKeepContext.close();
      }
    }

    {
      const hpPosts = await mockLeads(async () => ({
        status: 202,
        json: { id: "550e8400-e29b-41d4-a716-446655440079" },
      }));
      await page.goto(`${origin}/contact/`, { waitUntil: "networkidle" });
      await page.locator("#contact-name").fill("Ada Lovelace");
      await page.locator("#contact-company").fill("Example House");
      await page.locator("#contact-email").fill("ada@example.com");
      await page.locator("#contact-role").selectOption("Other");
      await page.locator("#contact-message").fill("Honeypot payload key.");
      await page.locator("#contact-consent").check();
      await page
        .locator('.lead-form__honeypot input[name="lm_hp_trap"]')
        .fill("https://spam.example", { force: true });
      await page.waitForFunction(
        () => !document.querySelector("[data-contact-form-submit]")?.disabled,
      );
      await page.locator("[data-contact-form-submit]").click();
      await page.waitForSelector("[data-contact-form-success]:not([hidden])");
      assert.equal(hpPosts.length, 1);
      assert.equal(hpPosts[0].body.website, "https://spam.example");
      assert.equal(
        Object.prototype.hasOwnProperty.call(hpPosts[0].body, "website"),
        true,
      );
      await page.unroute("https://api.singletonsd.com/v1/leads");
    }

    await assertDoubleSubmitPostsOnce("contact");
    await assertDoubleSubmitPostsOnce("waitlist");
    await assertWaitlistRetriesAfterTimeout();
    await assertHungTurnstileTimesOut();
    await assertFailedSubmitsReportOnce();
    await assertTurnstileFailuresReportOnce();
    assert.deepEqual(realCollectorCalls, []);

    console.log("lead-forms: ok");
  }
} finally {
  await browser.close();
  await new Promise((resolve) => leadOnServer.close(resolve));
}
