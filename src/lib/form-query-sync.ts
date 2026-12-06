/** Generic URL search-param helpers for form ↔ query sync. */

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
  for (const key of PII_QUERY_PARAM_NAMES) {
    url.searchParams.delete(key);
  }
  mutate(url.searchParams);

  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) {
    history.replaceState(history.state, "", next);
  }
}

export function replaceUrlSearchParam(key: string, value: string | null): void {
  syncLocationSearch((params) => {
    if (PII_QUERY_PARAM_SET.has(key)) return;
    if (value == null || value === "") params.delete(key);
    else params.set(key, value);
  });
}

/** Drop name/email/phone/company/message from the current URL if present. */
export function stripPiiQueryParams(): void {
  syncLocationSearch(() => {
    /* PII keys are always deleted in syncLocationSearch. */
  });
}

export function readSearchParams(): URLSearchParams {
  if (typeof window === "undefined") return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}
