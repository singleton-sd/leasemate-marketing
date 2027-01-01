import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import { newVisualContext, VISUAL_TIME } from "./visual-context.mjs";

const LOCAL = "http://127.0.0.1:4321";

async function recordContext() {
  const calls = { routes: [], scripts: [] };
  const context = {
    addInitScript: async (script, arg) => calls.scripts.push({ script, arg }),
    route: async (matches, handler) => calls.routes.push({ matches, handler }),
  };
  const browser = {
    newContext: async (options) => {
      calls.options = options;
      return context;
    },
  };
  const result = await newVisualContext(browser, {
    viewport: { name: "mobile", width: 390, height: 844 },
    allowedOrigins: [LOCAL],
  });
  assert.equal(result, context);
  return calls;
}

/** Runs the init scripts as a page would. */
function runScripts(scripts, sandbox) {
  vm.createContext(sandbox);
  for (const { script, arg } of scripts) {
    vm.runInContext(`(${script})(${JSON.stringify(arg)})`, sandbox);
  }
}

test("visual captures use a fixed date and no smooth scrolling", async () => {
  const { scripts, options } = await recordContext();
  const requestAnimationFrame = () => {};
  const window = { requestAnimationFrame };
  runScripts(scripts, { window });
  const fixed = Date.parse(VISUAL_TIME);
  assert.equal(window.Date.now(), fixed);
  assert.equal(new window.Date().getTime(), fixed);
  assert.equal(new window.Date(0).getTime(), 0);
  assert.equal(typeof window.Date(), "string");
  // The captures wait for real frames.
  assert.equal(window.requestAnimationFrame, requestAnimationFrame);
  assert.equal(options.reducedMotion, "reduce");
  assert.deepEqual(options.viewport, { width: 390, height: 844 });
});

test("visual captures abort every request outside the captured sites", async () => {
  const { routes } = await recordContext();
  assert.equal(routes.length, 1);
  const [{ matches, handler }] = routes;
  for (const href of [
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    "https://support.singletonsd.com/packs/js/sdk.js",
    "https://analytics.singletonsd.com/script.js",
    "http://127.0.0.1:9999/",
  ]) {
    assert.equal(matches(new URL(href)), true, href);
  }
  assert.equal(matches(new URL(`${LOCAL}/waitlist/`)), false);
  let aborted = 0;
  await handler({ abort: () => (aborted += 1) });
  assert.equal(aborted, 1);
});

test("the Turnstile stub always gives a token and marks its container", async () => {
  const { scripts } = await recordContext();
  class HTMLElement {
    dataset = {};
  }
  const sandbox = { window: {}, HTMLElement, queueMicrotask };
  runScripts(scripts, sandbox);
  const container = new HTMLElement();
  const token = await new Promise((resolve) => {
    sandbox.window.turnstile.render(container, { callback: resolve });
  });
  assert.equal(token, "visual-turnstile-token");
  assert.equal(container.dataset.turnstileStub, "true");
});

test("the harness takes every screenshot in that context", async () => {
  const visual = await readFile(
    new URL("./visual.mjs", import.meta.url),
    "utf8",
  );
  assert.match(visual, /await newVisualContext\(browser, \{/);
  assert.doesNotMatch(visual, /\.newContext\(|\.clock\b/);
  // Both forms open their last step here and wait for the stub, so a real
  // widget fails the capture.
  assert.equal(visual.match(/await waitForTurnstileStub\(page\);/g)?.length, 1);
  assert.match(visual, /await openFormStep\(page, form, last\);/);
});
