/* eslint-disable no-undef */
/**
 * Playwright: Umami tracker is injected on every built page when
 * PUBLIC_UMAMI_WEBSITE_ID is set, and is absent (with no tracker errors) when
 * empty. Every non-local request is stubbed or aborted so CI App Config
 * (Turnstile, Chatwoot, lead intake) cannot reach the network.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import http from "node:http";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { answerStep, FORM_STEPS, pressNext } from "./lead-form-steps.mjs";
import {
  TEST_UMAMI_WEBSITE_ID,
  UMAMI_DOMAINS,
  UMAMI_SCRIPT_FIXTURE,
  UMAMI_SCRIPT_SRC,
} from "./umami-fixtures.mjs";
import {
  assertPreviewDistExcludesProductionUmami,
  assertProductionDistIncludesUmami,
} from "./umami-dist-assert.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const defaultDistDir = path.join(rootDir, "dist");
const ATTRIBUTION_KEY = "ssd:attribution";
const ATTRIBUTION_FIXTURE = JSON.stringify({
  v: 1,
  capturedAt: "2026-11-28T02:11:00.000Z",
  utmSource: "keep",
});
const SCRIPT_STUB = "window.umami={track:function(){}};";
const USERINFO_PAGEVIEW_URL = "https://u:pw@host/?utm_source=x";
const UMAMI_SEND_ORIGIN = "https://analytics.singletonsd.com";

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

function stripUrlPrefix(urlPath, prefix) {
  if (!prefix) return urlPath;
  const normalized = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  if (urlPath === normalized || urlPath === `${normalized}/`) return "/";
  if (urlPath.startsWith(`${normalized}/`)) {
    return urlPath.slice(normalized.length);
  }
  return urlPath;
}

function createStaticServer(root, urlPrefix = "") {
  return http.createServer(async (req, res) => {
    try {
      if (!req.url) {
        res.statusCode = 400;
        res.end("Bad request");
        return;
      }

      const requestUrl = stripUrlPrefix(req.url, urlPrefix);
      const { pathname, fsPath } = resolveFsPath(root, requestUrl);
      const notFoundPath = path.join(root, "404.html");

      if (!existsSync(fsPath) || statSync(fsPath).isDirectory()) {
        if (existsSync(notFoundPath)) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(await readFile(notFoundPath));
          return;
        }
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

function isLocalUrl(url, origin) {
  return url === origin || url.startsWith(`${origin}/`);
}

function isUmamiScriptUrl(url) {
  return url.split("?")[0] === UMAMI_SCRIPT_SRC;
}

function isUmamiSendUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.origin === UMAMI_SEND_ORIGIN && parsed.pathname === "/api/send"
    );
  } catch {
    return false;
  }
}

function isUmamiSendRequest(request) {
  return request.method() === "POST" && isUmamiSendUrl(request.url());
}

async function loadUmamiTrackerSource() {
  const body = await readFile(UMAMI_SCRIPT_FIXTURE, "utf8");
  assert.match(
    body,
    /\/api\/send/,
    "Umami tracker source must post to /api/send",
  );
  return body;
}

function isTrackerError(text) {
  const lower = text.toLowerCase();
  return (
    lower.includes("umami") ||
    lower.includes("analytics-kit") ||
    lower.includes("analytics.singletonsd.com") ||
    lower.includes("data-website-id") ||
    lower.includes("initanalytics")
  );
}

async function installOfflineNetwork(page, origin) {
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (isLocalUrl(url, origin)) {
      await route.continue();
      return;
    }
    if (
      new URL(url).hostname === "analytics.singletonsd.com" &&
      isUmamiScriptUrl(url)
    ) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: SCRIPT_STUB,
      });
      return;
    }
    await route.abort();
  });
}

async function installTrackerSendCapture(page, origin, trackerSource) {
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (isLocalUrl(url, origin)) {
      await route.continue();
      return;
    }
    if (isUmamiScriptUrl(url)) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: trackerSource,
      });
      return;
    }
    if (isUmamiSendUrl(url)) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{}",
      });
      return;
    }
    await route.abort();
  });
}

function payloadUrlFromSend(body) {
  assert.equal(
    body?.type,
    "event",
    `expected event /api/send, got ${JSON.stringify(body)}`,
  );
  assert.equal(
    typeof body?.payload?.url,
    "string",
    `missing payload.url: ${JSON.stringify(body)}`,
  );
  return body.payload.url;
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

function collectHtmlRoutes(dir, prefix = "") {
  const entries = readdirSync(dir, { withFileTypes: true });
  const routes = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "admin" || entry.name === "visual") continue;
      routes.push(...collectHtmlRoutes(full, `${prefix}${entry.name}/`));
      continue;
    }
    if (!entry.name.endsWith(".html")) continue;
    if (entry.name === "404.html") {
      routes.push("/missing-page-for-404");
      continue;
    }
    if (entry.name === "index.html") {
      routes.push(prefix.length === 0 ? "/" : `/${prefix}`);
      continue;
    }
    const slug = entry.name.replace(/\.html$/, "");
    routes.push(`/${prefix}${slug}/`);
  }
  return routes;
}

function parseSitemapRoutes(xml) {
  const routes = [];
  const pattern = /<loc>https:\/\/leasemate\.singletonsd\.com(\/[^<]*)<\/loc>/g;
  let match;
  while ((match = pattern.exec(xml)) !== null) {
    routes.push(match[1] === "" ? "/" : match[1]);
  }
  return routes;
}

function buildUmamiDist(label, websiteId, extraEnv = {}) {
  const out = path.join(rootDir, "test-results", `dist-umami-${label}`);
  mkdirSync(path.dirname(out), { recursive: true });
  const env = {
    ...process.env,
    PUBLIC_UMAMI_WEBSITE_ID: websiteId,
    ...extraEnv,
  };
  const result = spawnSync(
    "pnpm",
    ["exec", "astro", "build", "--outDir", out],
    {
      cwd: rootDir,
      env,
      stdio: "inherit",
    },
  );
  if (result.status !== 0) {
    throw new Error(`Failed to build umami-${label} dist.`);
  }
  return out;
}

async function assertTrackerPresent(page, origin, urlPath) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => {
    const text = String(error);
    if (isTrackerError(text)) pageErrors.push(text);
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (isTrackerError(text)) consoleErrors.push(text);
  });
  await installOfflineNetwork(page, origin);
  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
    },
    { key: ATTRIBUTION_KEY, value: ATTRIBUTION_FIXTURE },
  );
  await page.goto(`${origin}${urlPath}`, { waitUntil: "domcontentloaded" });
  await page.locator("#main-content").waitFor();
  await page.waitForFunction(
    () => document.querySelectorAll("script[data-website-id]").length === 1,
    null,
    { timeout: 5_000 },
  );
  const tags = await page
    .locator("script[data-website-id]")
    .evaluateAll((scripts) =>
      scripts.map((script) => ({
        src: script.getAttribute("src"),
        websiteId: script.getAttribute("data-website-id"),
        domains: script.getAttribute("data-domains"),
        defer: script.defer,
        beforeSend: script.getAttribute("data-before-send"),
        excludeSearch: script.getAttribute("data-exclude-search"),
        excludeHash: script.getAttribute("data-exclude-hash"),
      })),
    );
  assert.equal(
    tags.length,
    1,
    `${urlPath} expected exactly one Umami script, got ${tags.length}`,
  );
  assert.equal(tags[0]?.src, UMAMI_SCRIPT_SRC, `${urlPath} src`);
  assert.equal(tags[0]?.websiteId, TEST_UMAMI_WEBSITE_ID, `${urlPath} id`);
  assert.equal(tags[0]?.domains, UMAMI_DOMAINS, `${urlPath} domains`);
  assert.equal(tags[0]?.defer, true, `${urlPath} defer`);
  const beforeSend = tags[0]?.beforeSend;
  if (beforeSend) {
    const hookType = await page.evaluate(
      (name) => typeof window[name],
      beforeSend,
    );
    assert.equal(
      hookType,
      "function",
      `${urlPath} data-before-send=${beforeSend} must name a registered hook`,
    );
    assert.equal(
      tags[0]?.excludeSearch,
      null,
      `${urlPath} hook path must not set data-exclude-search`,
    );
    assert.equal(
      tags[0]?.excludeHash,
      null,
      `${urlPath} hook path must not set data-exclude-hash`,
    );
  } else {
    assert.equal(
      tags[0]?.excludeSearch,
      "true",
      `${urlPath} fallback data-exclude-search`,
    );
    assert.equal(
      tags[0]?.excludeHash,
      "true",
      `${urlPath} fallback data-exclude-hash`,
    );
  }
  const stored = await page.evaluate(
    (key) => window.localStorage.getItem(key),
    ATTRIBUTION_KEY,
  );
  assert.equal(
    stored,
    ATTRIBUTION_FIXTURE,
    `${urlPath} must not rewrite first-touch attribution`,
  );
  assert.equal(
    pageErrors.length,
    0,
    `${urlPath} pageerror: ${pageErrors.join("\n")}`,
  );
  assert.equal(
    consoleErrors.length,
    0,
    `${urlPath} console error: ${consoleErrors.join("\n")}`,
  );
}

const PII_PAGEVIEW_QUERY = "?email=a@b.com&utm_source=x#email=a@b.com";

async function assertPageviewStripsPii(page, origin) {
  await installOfflineNetwork(page, origin);
  await page.goto(`${origin}/${PII_PAGEVIEW_QUERY}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator("#main-content").waitFor();
  await page.waitForFunction(
    () => document.querySelectorAll("script[data-website-id]").length === 1,
    null,
    { timeout: 5_000 },
  );
  const sent = await page.evaluate(() => {
    const script = document.querySelector("script[data-website-id]");
    const hookName = script?.getAttribute("data-before-send");
    const hook =
      hookName === null || hookName === "" ? undefined : window[hookName];
    if (typeof hook !== "function") {
      return {
        mode: "missing-hook",
        hookName,
        excludeSearch: script?.getAttribute("data-exclude-search"),
        excludeHash: script?.getAttribute("data-exclude-hash"),
      };
    }
    const next = hook("event", {
      url: window.location.href,
      referrer:
        "https://referrer.example/?email=a@b.com&utm_source=x#email=a@b.com",
    });
    return {
      mode: "hook",
      hookName,
      url: next.url,
      referrer: next.referrer,
    };
  });
  assert.equal(
    sent.mode,
    "hook",
    `expected data-before-send hook, got ${JSON.stringify(sent)}`,
  );
  const expected = new URL(origin);
  expected.searchParams.set("utm_source", "x");
  assert.equal(sent.url, expected.toString());
  assert.equal(sent.referrer, "https://referrer.example/?utm_source=x");
  assert.doesNotMatch(String(sent.url), /email/i);
  assert.doesNotMatch(String(sent.referrer), /email/i);
  assert.match(String(sent.url), /utm_source=x/);
}

async function assertOutboundPageviewStripsPii(page, publicOrigin) {
  const trackerSource = await loadUmamiTrackerSource();
  await installTrackerSendCapture(page, publicOrigin, trackerSource);
  const pending = page.waitForRequest(isUmamiSendRequest, { timeout: 10_000 });
  await page.goto(`${publicOrigin}/${PII_PAGEVIEW_QUERY}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator("#main-content").waitFor();
  const sentUrl = payloadUrlFromSend((await pending).postDataJSON());
  const expected = new URL(publicOrigin);
  expected.searchParams.set("utm_source", "x");
  assert.equal(sentUrl, expected.toString());
  assert.doesNotMatch(sentUrl, /email/i);
  assert.doesNotMatch(sentUrl, /#/);
  assert.match(sentUrl, /utm_source=x/);
}

/** The address bar is clean too, and cleaning it adds no second page view. */
async function assertWaitlistDropsPiiParams(page, publicOrigin) {
  const trackerSource = await loadUmamiTrackerSource();
  await installTrackerSendCapture(page, publicOrigin, trackerSource);
  const sentUrls = [];
  page.on("request", (request) => {
    if (isUmamiSendRequest(request)) {
      sentUrls.push(payloadUrlFromSend(request.postDataJSON()));
    }
  });
  await page.goto(
    `${publicOrigin}/waitlist/?email=ada%40example.com&name=Ada&utm_source=x&ref=y`,
    { waitUntil: "networkidle" },
  );
  const expected = `${publicOrigin}/waitlist/?utm_source=x&ref=y`;
  assert.equal(await page.evaluate(() => window.location.href), expected);
  // The tracker sends a page view 300 ms after a URL change.
  await page.waitForTimeout(1_000);
  assert.deepEqual(sentUrls, [expected]);
}

/**
 * A visitor who leaves halfway: one event for each step seen and completed, with
 * the form and the step only.
 */
async function assertFormStepsAreCounted(page, publicOrigin, form, answers) {
  const trackerSource = await loadUmamiTrackerSource();
  await installTrackerSendCapture(page, publicOrigin, trackerSource);
  // The live site is on HTTPS. This one is not, so the browser leaves out
  // crypto.randomUUID, and without it the forms cannot start.
  await page.addInitScript(() => {
    crypto.randomUUID ??= () => "00000000-0000-4000-8000-000000000000";
  });
  const sent = [];
  page.on("request", (request) => {
    if (isUmamiSendRequest(request)) sent.push(request.postDataJSON().payload);
  });
  const stepEvents = () =>
    sent.filter((payload) => payload.name?.startsWith("form_step_"));
  await page.goto(`${publicOrigin}/${form}/?utm_source=x`, {
    waitUntil: "networkidle",
  });
  const steps = FORM_STEPS[form];
  // All but the last step, then back and forward once: no step counts twice.
  for (const step of steps.slice(0, -1)) {
    await answerStep(page, form, step, answers);
    await pressNext(page, form);
  }
  await page.locator(`[data-${form}-form-back]`).click();
  await pressNext(page, form);
  await page.locator(`[data-form-step="${form}-${steps.at(-1)}"]`).waitFor();
  // The tracker sends a page view 300 ms after a URL change.
  await page.waitForTimeout(1_000);

  const expected = steps.flatMap((step, index) => [
    ["form_step_seen", { form, step }],
    ...(index < steps.length - 1
      ? [["form_step_completed", { form, step }]]
      : []),
  ]);
  assert.deepEqual(
    stepEvents().map(({ name, data }) => [name, data]),
    expected,
  );
  for (const { url } of stepEvents()) {
    assert.equal(url, `${publicOrigin}/${form}/?utm_source=x`);
  }
  // The contact form keeps the role in the address, which page views have and
  // the privacy policy says. Step events never have it.
  const mustBeClean = form === "contact" ? stepEvents() : sent;
  assert.doesNotMatch(
    JSON.stringify(mustBeClean),
    /owner|chasing|\brent\b|\bada\b|example\.com|secret question/i,
  );
}

async function assertOutboundPageviewStripsUserinfo(page) {
  await page.waitForFunction(
    () => typeof window.umami?.track === "function",
    null,
    { timeout: 5_000 },
  );
  const pending = page.waitForRequest(isUmamiSendRequest, { timeout: 10_000 });
  await page.evaluate((url) => {
    window.umami.track((payload) => ({ ...payload, url }));
  }, USERINFO_PAGEVIEW_URL);
  const sentUrl = payloadUrlFromSend((await pending).postDataJSON());
  assert.equal(sentUrl, "https://host/?utm_source=x");
  assert.doesNotMatch(sentUrl, /u:pw/);
  assert.doesNotMatch(sentUrl, /u@/);
  assert.match(sentUrl, /utm_source=x/);
}

async function assertTrackerAbsent(page, origin, urlPath) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => {
    const text = String(error);
    if (isTrackerError(text)) pageErrors.push(text);
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (isTrackerError(text)) consoleErrors.push(text);
  });
  await installOfflineNetwork(page, origin);
  await page.goto(`${origin}${urlPath}`, { waitUntil: "domcontentloaded" });
  await page.locator("#main-content").waitFor();
  await page.waitForTimeout(500);
  const count = await page.locator("script[data-website-id]").count();
  assert.equal(count, 0, `${urlPath} expected no Umami script`);
  assert.equal(
    await page.locator(`script[src="${UMAMI_SCRIPT_SRC}"]`).count(),
    0,
    `${urlPath} expected no Umami src`,
  );
  assert.equal(
    pageErrors.length,
    0,
    `${urlPath} pageerror: ${pageErrors.join("\n")}`,
  );
  assert.equal(
    consoleErrors.length,
    0,
    `${urlPath} console error: ${consoleErrors.join("\n")}`,
  );
}

if (!existsSync(defaultDistDir)) {
  throw new Error(
    `Missing dist directory at ${defaultDistDir}. Run pnpm build first.`,
  );
}

const umamiOnDist = buildUmamiDist("on", TEST_UMAMI_WEBSITE_ID, {
  PUBLIC_LEAD_INTAKE_ENABLED: "true",
  PUBLIC_TURNSTILE_SITE_KEY:
    process.env.PUBLIC_TURNSTILE_SITE_KEY || "1x00000000000000000000AA",
});
const umamiOffDist = buildUmamiDist("off", "");
const previewBasePath = "/pr-preview/pr-0/";
const umamiPreviewDist = buildUmamiDist("preview", TEST_UMAMI_WEBSITE_ID, {
  PREVIEW_BASE_PATH: previewBasePath,
});
assertProductionDistIncludesUmami(umamiOnDist);
assertPreviewDistExcludesProductionUmami(umamiPreviewDist);

const sitemapXml = await readFile(
  path.join(umamiOnDist, "sitemap.xml"),
  "utf8",
);
const sitemapRoutes = parseSitemapRoutes(sitemapXml);
const builtRoutes = collectHtmlRoutes(umamiOnDist);
assert.ok(
  builtRoutes.includes("/waitlist/"),
  "waitlist must be in the built page list",
);
assert.ok(
  builtRoutes.includes("/privacy/"),
  "privacy (waitlist privacy policy) must be in the built page list",
);
assert.ok(
  builtRoutes.includes("/waitlist-privacy/"),
  "waitlist privacy notice must be in the built page list",
);
const requiredRoutes = ["/waitlist/", "/privacy/", "/waitlist-privacy/"];
const onRoutes = [
  ...new Set([...sitemapRoutes, ...builtRoutes, ...requiredRoutes]),
];
const previewRoutes = ["/", "/waitlist/", "/privacy/", "/waitlist-privacy/"];

const onServer = createStaticServer(umamiOnDist);
const offServer = createStaticServer(umamiOffDist);
const previewServer = createStaticServer(umamiPreviewDist, previewBasePath);
const onPort = await listen(onServer);
const offPort = await listen(offServer);
const previewPort = await listen(previewServer);
const onOrigin = `http://127.0.0.1:${onPort}`;
const onPublicOrigin = `http://${UMAMI_DOMAINS}:${onPort}`;
const offOrigin = `http://127.0.0.1:${offPort}`;
const previewOrigin = `http://127.0.0.1:${previewPort}`;

const browser = await chromium.launch({
  args: [`--host-resolver-rules=MAP ${UMAMI_DOMAINS} 127.0.0.1`],
});

try {
  {
    const context = await browser.newContext();
    for (const urlPath of onRoutes) {
      const page = await context.newPage();
      await assertTrackerPresent(page, onOrigin, urlPath);
      await page.close();
    }
    await context.close();
  }

  {
    const context = await browser.newContext();
    const page = await context.newPage();
    await assertPageviewStripsPii(page, onOrigin);
    await page.close();
    await context.close();
  }

  {
    const context = await browser.newContext();
    const page = await context.newPage();
    await assertOutboundPageviewStripsPii(page, onPublicOrigin);
    await assertOutboundPageviewStripsUserinfo(page);
    await page.close();
    await context.close();
  }

  {
    const context = await browser.newContext();
    const page = await context.newPage();
    await assertWaitlistDropsPiiParams(page, onPublicOrigin);
    await page.close();
    await context.close();
  }

  for (const [form, answers] of [
    ["waitlist", {}],
    ["contact", { message: "A secret question" }],
  ]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await assertFormStepsAreCounted(page, onPublicOrigin, form, answers);
    await context.close();
  }

  {
    const context = await browser.newContext();
    for (const urlPath of onRoutes) {
      const page = await context.newPage();
      await assertTrackerAbsent(page, offOrigin, urlPath);
      await page.close();
    }
    await context.close();
  }

  {
    const context = await browser.newContext();
    for (const urlPath of previewRoutes) {
      const page = await context.newPage();
      await assertTrackerAbsent(
        page,
        previewOrigin,
        `${previewBasePath.replace(/\/$/, "")}${urlPath === "/" ? "/" : urlPath}`,
      );
      await page.close();
    }
    await context.close();
  }

  console.log(`umami: ok (${onRoutes.length} routes)`);
} finally {
  await browser.close();
  await new Promise((resolve) => onServer.close(resolve));
  await new Promise((resolve) => offServer.close(resolve));
  await new Promise((resolve) => previewServer.close(resolve));
}
