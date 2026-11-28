/**
 * Helpers so SEO/a11y checks can inspect a dist built with PREVIEW_BASE_PATH
 * (the shared Pages App Configuration workflow builds the deployable preview
 * artifact with that base, then runs pnpm test:seo and pnpm test:a11y).
 */

export function normalizePreviewBasePath(raw = process.env.PREVIEW_BASE_PATH) {
  const value = String(raw ?? "").trim();
  if (value === "" || value === "/") {
    return "";
  }
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

export function withPreviewBase(path, rawBase = process.env.PREVIEW_BASE_PATH) {
  if (path.startsWith("http") || path.startsWith("#")) {
    return path;
  }
  const base = normalizePreviewBasePath(rawBase);
  if (!base) {
    return path;
  }
  if (path === "/") {
    return `${base}/`;
  }
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function stripPreviewBasePrefix(
  urlPath,
  rawBase = process.env.PREVIEW_BASE_PATH,
) {
  const prefix = normalizePreviewBasePath(rawBase);
  if (!prefix) {
    return urlPath;
  }
  if (urlPath === prefix || urlPath === `${prefix}/`) {
    return "/";
  }
  if (urlPath.startsWith(`${prefix}/`)) {
    return urlPath.slice(prefix.length);
  }
  return urlPath;
}

/**
 * Infer the Astro `base` from a built `index.html` when PREVIEW_BASE_PATH is
 * not in the test process env (the shared Pages workflow sets it only on the
 * build step).
 */
export function detectPreviewBaseFromHtml(html) {
  const match = html.match(/rel="icon"[^>]+href="([^"]+favicon\.svg)"/i);
  if (!match) {
    return "";
  }
  const href = match[1] ?? "";
  const suffix = "/favicon.svg";
  if (!href.endsWith(suffix)) {
    return "";
  }
  const prefix = href.slice(0, -suffix.length);
  if (prefix === "" || prefix === "/") {
    return "";
  }
  return prefix;
}

export function previewAbsoluteAsset(
  assetPath,
  siteOrigin,
  rawBase = process.env.PREVIEW_BASE_PATH,
) {
  const trimmed = assetPath.replace(/^\//, "");
  const base = normalizePreviewBasePath(rawBase);
  const origin = siteOrigin.endsWith("/")
    ? siteOrigin.slice(0, -1)
    : siteOrigin;
  if (!base) {
    return `${origin}/${trimmed}`;
  }
  return `${origin}${base}/${trimmed}`;
}
