/** Generic URL search-param helpers for form ↔ query sync. */

import { PII_QUERY_PARAM_STRIP_LIST } from "@singleton-sd/analytics-kit";

export type QueryParamSerializer = (value: string) => string | null;

/** Must never appear in location.search (Umami auto-tracks replaceState). */
export const PII_QUERY_PARAM_NAMES = [
  "name",
  "email",
  "phone",
  "company",
  "message",
] as const;

export type PiiQueryParamName = (typeof PII_QUERY_PARAM_NAMES)[number];

const PII_QUERY_PARAM_SET: ReadonlySet<string> = new Set(PII_QUERY_PARAM_NAMES);

function syncLocationSearch(mutate: (params: URLSearchParams) => void): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const before = url.searchParams.toString();
  for (const key of PII_QUERY_PARAM_NAMES) {
    url.searchParams.delete(key);
  }
  mutate(url.searchParams);

  // Compare the params, not the href: any edit re-encodes the whole query
  // (`%20` to `+`, `?ref` to `?ref=`), which is not a change worth writing.
  if (url.searchParams.toString() === before) return;
  history.replaceState(
    history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}

export function replaceUrlSearchParam(key: string, value: string | null): void {
  syncLocationSearch((params) => {
    if (PII_QUERY_PARAM_SET.has(key)) return;
    if (value == null || value === "") params.delete(key);
    else params.set(key, value);
  });
}

const INBOUND_PII_PARAM_SET: ReadonlySet<string> = new Set([
  ...PII_QUERY_PARAM_NAMES,
  ...PII_QUERY_PARAM_STRIP_LIST,
]);

/**
 * Drop inbound PII from the current URL if present: the form field names, the
 * analytics-kit key list in any case, and any value with an `@`. The kit also
 * drops spellings such as `firstName` before it sends a URL. Other params (UTMs,
 * role) and the hash stay.
 */
export function stripPiiQueryParams(): void {
  syncLocationSearch((params) => {
    for (const [key, value] of [...params]) {
      if (INBOUND_PII_PARAM_SET.has(key.toLowerCase()) || hasAtSign(value)) {
        params.delete(key);
      }
    }
  });
}

/** Also catches a double-encoded `%2540`, as the analytics-kit hook does. */
function hasAtSign(value: string): boolean {
  try {
    return decodeURIComponent(value).includes("@");
  } catch {
    return value.includes("@");
  }
}

export function readSearchParams(): URLSearchParams {
  if (typeof window === "undefined") return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}
