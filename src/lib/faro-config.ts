/**
 * Site adapter for Grafana Faro failure reporting via analytics-kit.
 * Collector URL identifies the public Faro app and is not a secret.
 * This module contains no Faro SDK code.
 */

import { configureFaroReporting } from "@singleton-sd/analytics-kit";

export const WAITLIST_FARO_PAGE = "leasemate-waitlist" as const;
export const CONTACT_FARO_PAGE = "leasemate-contact" as const;
export const WAITLIST_FARO_APP_NAME = "singletonsd-marketing-waitlist" as const;
export const FARO_PRODUCTION_HOSTNAME = "leasemate.singletonsd.com" as const;

export const DEFAULT_FARO_COLLECTOR_URL =
  "https://faro-collector-prod-au-southeast-1.grafana.net/collect/13ce93700c0f307fc898502f318bb2d3";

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

function isProductionBuild(): boolean {
  try {
    return import.meta.env.PROD === true;
  } catch {
    return false;
  }
}

export function configureLeaseMateFaroReporting(): void {
  const fromCollector = readPublicEnv("PUBLIC_FARO_COLLECTOR_URL");
  const fromAppName = readPublicEnv("PUBLIC_FARO_APP_NAME");
  configureFaroReporting({
    collectorUrl: fromCollector || DEFAULT_FARO_COLLECTOR_URL,
    appName: fromAppName || WAITLIST_FARO_APP_NAME,
    productionHostnames: [FARO_PRODUCTION_HOSTNAME],
    isProductionBuild: isProductionBuild(),
  });
}

configureLeaseMateFaroReporting();
