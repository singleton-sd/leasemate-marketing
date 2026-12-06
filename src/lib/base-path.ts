/** True when Astro `BASE_URL` is a PR-preview (or other non-root) prefix. */
export function isPreviewBase(base: string | undefined): boolean {
  const value = base || "/";
  return value !== "/";
}

/**
 * Strip `baseUrl` from `pathname` only on a `/` boundary, so `/pr-9` does
 * not match `/pr-90`.
 */
export function stripMatchingBasePrefix(
  pathname: string,
  baseUrl: string,
): string {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const path = pathname || "/";
  if (!normalizedBase) return path;
  if (path === normalizedBase) return "/";
  if (path.startsWith(`${normalizedBase}/`)) {
    return path.slice(normalizedBase.length) || "/";
  }
  return path;
}

export function robotsContentForBuild(
  pageRobots: string,
  base: string | undefined,
): string {
  return isPreviewBase(base) ? "noindex,nofollow" : pageRobots;
}

export function canonicalUrlForBuild(
  pathname: string,
  base: string | undefined,
  siteRoot: string,
): string {
  const path = isPreviewBase(base)
    ? stripMatchingBasePrefix(pathname, base || "/")
    : pathname;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return new URL(normalized, siteRoot).toString();
}
