const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** A request that never answers fires neither `load` nor `error`. */
export const TURNSTILE_LOAD_TIMEOUT_MS = 15_000;

export type TurnstileRenderOptions = {
  sitekey: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
};

export type TurnstileApi = {
  render: (
    container: HTMLElement | string,
    options: TurnstileRenderOptions,
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;
let timedOutLoads = 0;

/**
 * The browser joins a script to a pending request for the same URL, so a retry
 * after a timeout needs a new URL. Turnstile ignores the extra parameter, with
 * a console warning.
 */
function scriptSrc(): string {
  return timedOutLoads === 0
    ? TURNSTILE_SCRIPT_SRC
    : `${TURNSTILE_SCRIPT_SRC}&retry=${timedOutLoads}`;
}

function scriptSelector(): HTMLScriptElement | null {
  return document.querySelector<HTMLScriptElement>(
    "script[data-lead-turnstile-script]",
  );
}

export function loadTurnstile(): Promise<TurnstileApi> {
  if (typeof window !== "undefined" && window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      scriptPromise = null;
      reject(new Error("Turnstile requires a browser."));
      return;
    }

    scriptSelector()?.remove();

    const script = document.createElement("script");
    script.src = scriptSrc();
    script.async = true;
    script.dataset.leadTurnstileScript = "";

    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      script.remove();
      scriptPromise = null;
      reject(new Error("Turnstile failed to load."));
    };

    const timeoutId = setTimeout(() => {
      timedOutLoads += 1;
      fail();
    }, TURNSTILE_LOAD_TIMEOUT_MS);

    script.addEventListener(
      "load",
      () => {
        if (settled) return;
        if (window.turnstile) {
          settled = true;
          clearTimeout(timeoutId);
          resolve(window.turnstile);
          return;
        }
        fail();
      },
      { once: true },
    );
    script.addEventListener("error", fail, { once: true });
    document.head.appendChild(script);
  });

  return scriptPromise;
}
