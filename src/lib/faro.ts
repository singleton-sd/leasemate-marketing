/**
 * Minimal Grafana Faro client for form submit failures (ADR-024).
 * The collector URL identifies the public Faro app and is not a secret.
 */

import type { BrowserConfig, Instrumentation } from "@grafana/faro-web-sdk";

export const WAITLIST_SUBMIT_FAILED_EVENT = "waitlist_submit_failed" as const;
export const CONTACT_SUBMIT_FAILED_EVENT = "contact_submit_failed" as const;
export const WAITLIST_FARO_PAGE = "leasemate-waitlist" as const;
export const CONTACT_FARO_PAGE = "leasemate-contact" as const;
export const WAITLIST_FARO_APP_NAME = "singletonsd-marketing-waitlist" as const;

export type FormFailEvent = "waitlist_submit_failed" | "contact_submit_failed";

export const DEFAULT_FARO_COLLECTOR_URL =
  "https://faro-collector-prod-au-southeast-1.grafana.net/collect/13ce93700c0f307fc898502f318bb2d3";

export type WaitlistFailKind =
  "network" | "rate_limit" | "validation" | "server" | "turnstile";

export type FaroAppEnvironment = "production" | "preview" | "dev";

type WaitlistFaroPushEvent = (
  name: string,
  attributes?: Record<string, string>,
  domain?: string,
  options?: { skipDedupe?: boolean },
) => void;

type WaitlistFaroClient = {
  api: {
    pushEvent: WaitlistFaroPushEvent;
  };
};

type SessionInstrumentationCtor = new () => Instrumentation | object;

type WaitlistFaroInitConfig = {
  url: string;
  app: {
    name: string;
    environment: FaroAppEnvironment;
  };
  instrumentations: Instrumentation[];
  beforeSend: (item: { meta?: { page?: { url?: string } } }) => unknown;
  sessionTracking: {
    enabled: true;
    persistent: false;
    samplingRate: 1;
  };
};

type FaroSdkModule = {
  initializeFaro: (config: BrowserConfig) => WaitlistFaroClient;
  SessionInstrumentation: SessionInstrumentationCtor;
};

export type WaitlistFaroTestHooks = {
  collectorUrl?: string;
  appName?: string;
  environment?: FaroAppEnvironment;
  initializeFaro?: (config: WaitlistFaroInitConfig) => WaitlistFaroClient;
  SessionInstrumentation?: SessionInstrumentationCtor;
  importSdk?: () => Promise<FaroSdkModule>;
};

const FARO_SESSION_TRACKING = {
  enabled: true,
  persistent: false,
  samplingRate: 1,
} as const;

let testHooks: WaitlistFaroTestHooks | undefined;
let faroClient: WaitlistFaroClient | undefined;
let faroPending: Promise<WaitlistFaroClient | null> | undefined;

function readPublicEnv(
  key: "PUBLIC_FARO_COLLECTOR_URL" | "PUBLIC_FARO_APP_NAME",
): string {
  try {
    switch (key) {
      case "PUBLIC_FARO_COLLECTOR_URL": {
        const value = import.meta.env.PUBLIC_FARO_COLLECTOR_URL;
        return typeof value === "string" ? value.trim() : "";
      }
      case "PUBLIC_FARO_APP_NAME": {
        const value = import.meta.env.PUBLIC_FARO_APP_NAME;
        return typeof value === "string" ? value.trim() : "";
      }
      default: {
        const _exhaustive: never = key;
        return _exhaustive;
      }
    }
  } catch {
    return "";
  }
}

function resolveCollectorUrl(): string {
  if (testHooks && Object.hasOwn(testHooks, "collectorUrl")) {
    return (testHooks.collectorUrl ?? "").trim();
  }
  const fromEnv = readPublicEnv("PUBLIC_FARO_COLLECTOR_URL");
  if (fromEnv) return fromEnv;
  return DEFAULT_FARO_COLLECTOR_URL;
}

function resolveAppName(): string {
  if (testHooks?.appName) return testHooks.appName;
  const fromEnv = readPublicEnv("PUBLIC_FARO_APP_NAME");
  if (fromEnv) return fromEnv;
  return WAITLIST_FARO_APP_NAME;
}

export function resolveFaroAppEnvironment(): FaroAppEnvironment {
  if (testHooks?.environment) return testHooks.environment;
  try {
    if (import.meta.env.DEV) return "dev";
    if (import.meta.env.PROD) {
      return (import.meta.env.BASE_URL || "/") === "/"
        ? "production"
        : "preview";
    }
    return "dev";
  } catch {
    return "dev";
  }
}

export function mapFailKind(result: {
  status: number;
  code?: string;
}): WaitlistFailKind {
  if (result.status === 0) return "network";
  if (result.status === 429) return "rate_limit";
  if (result.status === 400 || result.status === 413) return "validation";
  if (result.status === 403 && result.code === "turnstile_failed") {
    return "turnstile";
  }
  return "server";
}

export function setWaitlistFaroTestHooks(hooks?: WaitlistFaroTestHooks): void {
  testHooks = hooks;
  faroClient = undefined;
  faroPending = undefined;
}

function createWaitlistFaro(
  initialize: (config: WaitlistFaroInitConfig) => WaitlistFaroClient,
  SessionCtor: SessionInstrumentationCtor,
): WaitlistFaroClient | null {
  const url = resolveCollectorUrl();
  if (!url) return null;

  const config: WaitlistFaroInitConfig = {
    url,
    app: {
      name: resolveAppName(),
      environment: resolveFaroAppEnvironment(),
    },
    instrumentations: [new SessionCtor() as Instrumentation],
    // Faro's default page meta sends location.href (query + hash) with every item.
    beforeSend: (item) => {
      const page = item.meta?.page;
      if (page?.url) {
        try {
          const u = new URL(page.url);
          page.url = u.origin + u.pathname;
        } catch {
          page.url = "";
        }
      }
      return item;
    },
    sessionTracking: FARO_SESSION_TRACKING,
  };
  return initialize(config);
}

function getWaitlistFaroSync(): WaitlistFaroClient | null {
  if (faroClient) return faroClient;
  const initialize = testHooks?.initializeFaro;
  if (!initialize) return null;
  try {
    const SessionCtor = testHooks?.SessionInstrumentation ?? class {};
    const client = createWaitlistFaro(initialize, SessionCtor);
    if (client) faroClient = client;
    return client;
  } catch {
    return null;
  }
}

async function getWaitlistFaroAsync(): Promise<WaitlistFaroClient | null> {
  if (faroClient) return faroClient;
  if (faroPending) return faroPending;

  faroPending = (async () => {
    try {
      if (!testHooks?.importSdk && typeof globalThis.window === "undefined") {
        return null;
      }
      const url = resolveCollectorUrl();
      if (!url) return null;
      // Dynamic import keeps @grafana/faro-web-sdk off form islands
      // until a failed submit so the page gzip delta stays under 20 KB (ADR-024).
      const sdk = testHooks?.importSdk
        ? await testHooks.importSdk()
        : await import("@grafana/faro-web-sdk");
      return createWaitlistFaro(
        (config) => sdk.initializeFaro(config as BrowserConfig),
        sdk.SessionInstrumentation,
      );
    } catch {
      return null;
    }
  })();

  try {
    const client = await faroPending;
    if (client) faroClient = client;
    return client;
  } finally {
    faroPending = undefined;
  }
}

function formFailEventName(event: FormFailEvent): FormFailEvent {
  switch (event) {
    case "waitlist_submit_failed":
    case "contact_submit_failed":
      return event;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
}

function pushFailedEvent(
  client: WaitlistFaroClient,
  event: FormFailEvent,
  kind: WaitlistFailKind,
  page: string,
  status: number,
): void {
  client.api.pushEvent(
    formFailEventName(event),
    {
      kind,
      page,
      status: String(status),
    },
    undefined,
    { skipDedupe: true },
  );
}

export function reportFormSubmitFailed(
  event: FormFailEvent,
  kind: WaitlistFailKind,
  page: string,
  status: number,
): void {
  try {
    if (testHooks?.initializeFaro) {
      const client = getWaitlistFaroSync();
      if (!client) return;
      pushFailedEvent(client, event, kind, page, status);
      return;
    }
    if (faroClient) {
      pushFailedEvent(faroClient, event, kind, page, status);
      return;
    }
    void getWaitlistFaroAsync().then((client) => {
      try {
        if (!client) return;
        pushFailedEvent(client, event, kind, page, status);
      } catch {
        // Faro must never break form submit.
      }
    });
  } catch {
    // Faro must never break form submit.
  }
}

export function reportWaitlistSubmitFailed(
  kind: WaitlistFailKind,
  page: string,
  status: number,
): void {
  reportFormSubmitFailed(WAITLIST_SUBMIT_FAILED_EVENT, kind, page, status);
}

export async function flushWaitlistFaroForTests(): Promise<void> {
  const pending = faroPending;
  if (pending) {
    try {
      await pending;
    } catch {
      // Import rejection is swallowed inside getWaitlistFaroAsync.
    }
  }
  await Promise.resolve();
  await Promise.resolve();
}
