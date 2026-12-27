/* eslint-disable no-undef */
/** Any fixed time works; the PR and the base only need the same one. */
export const VISUAL_TIME = "2026-01-15T01:00:00.000Z";

/**
 * Only `Date` stops. Playwright's `clock` also fakes `requestAnimationFrame`,
 * and the captures wait for real frames.
 */
function installFixedDate(time) {
  const fixed = Date.parse(time);
  window.Date = new Proxy(Date, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length ? args : [fixed], newTarget),
    apply: (target) => new target(fixed).toString(),
    get: (target, key) =>
      key === "now" ? () => fixed : Reflect.get(target, key),
  });
}

function installTurnstileStub() {
  window.turnstile = {
    render(container, options) {
      if (container instanceof HTMLElement) {
        container.dataset.turnstileStub = "true";
      }
      const callback = options?.callback;
      if (typeof callback === "function") {
        queueMicrotask(() => callback("visual-turnstile-token"));
      }
      return "visual-stub";
    },
    reset() {},
    remove() {},
  };
}

/**
 * Browser context in which the same build always gives the same pixels: a stub
 * for the Turnstile widget, a fixed date, no smooth scrolling, and no requests
 * outside `allowedOrigins` (live widgets such as Turnstile and Chatwoot).
 */
export async function newVisualContext(browser, { viewport, allowedOrigins }) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    // No smooth scrolling: a screenshot could catch the page half way.
    reducedMotion: "reduce",
  });
  await context.addInitScript(installFixedDate, VISUAL_TIME);
  await context.addInitScript(installTurnstileStub);
  await context.route(
    (url) => !allowedOrigins.includes(url.origin),
    (route) => route.abort(),
  );
  return context;
}
