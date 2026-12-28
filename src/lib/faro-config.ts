/**
 * What this site reports to Grafana Faro when a form fails (ADR-024). The
 * client is in `@singleton-sd/analytics-kit`, which loads the Faro SDK on the
 * first failure only.
 */

import {
  configureFaroReporting,
  mapStatusToKind,
  reportFormSubmitFailed,
  type FaroReportingOptions,
} from "@singleton-sd/analytics-kit";

export type FaroForm = "waitlist" | "contact";

export const FARO_PAGES = {
  waitlist: "leasemate-waitlist",
  contact: "leasemate-contact",
} as const satisfies Record<FaroForm, string>;

/** Identifies the public Faro app. Not a secret. */
export const DEFAULT_FARO_COLLECTOR_URL =
  "https://faro-collector-prod-au-southeast-1.grafana.net/collect/13ce93700c0f307fc898502f318bb2d3";
export const DEFAULT_FARO_APP_NAME = "singletonsd-marketing-waitlist";

export type FaroEnv = {
  collectorUrl?: string;
  appName?: string;
  isProductionBuild?: boolean;
};

export function faroReportingOptions(env: FaroEnv): FaroReportingOptions {
  return {
    collectorUrl: env.collectorUrl?.trim() || DEFAULT_FARO_COLLECTOR_URL,
    appName: env.appName?.trim() || DEFAULT_FARO_APP_NAME,
    // PR previews share this hostname. The kit reports `/pr-preview/` as preview.
    productionHostnames: ["leasemate.singletonsd.com"],
    isProductionBuild: env.isProductionBuild === true,
  };
}

function readEnv(): FaroEnv {
  try {
    return {
      collectorUrl: import.meta.env.PUBLIC_FARO_COLLECTOR_URL,
      appName: import.meta.env.PUBLIC_FARO_APP_NAME,
      isProductionBuild: import.meta.env.PROD,
    };
  } catch {
    // Node tests have no `import.meta.env`.
    return {};
  }
}

configureFaroReporting(faroReportingOptions(readEnv()));

let turnstileLoadFailed = false;

/** A failed request, or one that was refused before it was sent. */
export function reportSubmitFailed(
  form: FaroForm,
  result: { status: number; code?: string },
): void {
  reportFormSubmitFailed(form, {
    kind: mapStatusToKind(result.status, result.code),
    page: FARO_PAGES[form],
    status: result.status,
  });
}

function reportTurnstile(form: FaroForm): void {
  reportFormSubmitFailed(form, {
    kind: "turnstile",
    page: FARO_PAGES[form],
    status: 0,
  });
}

/**
 * The widget did not load, so the submit button stays disabled. Reported once
 * per page load, also when the visitor never submits.
 */
export function reportTurnstileLoadFailed(form: FaroForm): void {
  if (turnstileLoadFailed) return;
  turnstileLoadFailed = true;
  reportTurnstile(form);
}

/** A submit without a token. Silent when the load failure was reported. */
export function reportTurnstileMissing(form: FaroForm): void {
  if (!turnstileLoadFailed) reportTurnstile(form);
}
