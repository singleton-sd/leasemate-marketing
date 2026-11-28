import assert from "node:assert/strict";
import test from "node:test";

import {
  detectPreviewBaseFromHtml,
  normalizePreviewBasePath,
  previewAbsoluteAsset,
  stripPreviewBasePrefix,
  withPreviewBase,
} from "./preview-base.mjs";

test("normalizePreviewBasePath treats empty and slash as no prefix", () => {
  assert.equal(normalizePreviewBasePath(""), "");
  assert.equal(normalizePreviewBasePath("/"), "");
  assert.equal(normalizePreviewBasePath("  "), "");
  assert.equal(
    normalizePreviewBasePath("/pr-preview/pr-12/"),
    "/pr-preview/pr-12",
  );
  assert.equal(
    normalizePreviewBasePath("/pr-preview/pr-12"),
    "/pr-preview/pr-12",
  );
});

test("withPreviewBase matches site withBase for rooted paths", () => {
  assert.equal(withPreviewBase("/favicon.svg", ""), "/favicon.svg");
  assert.equal(withPreviewBase("/favicon.svg", "/"), "/favicon.svg");
  assert.equal(
    withPreviewBase("/favicon.svg", "/pr-preview/pr-12/"),
    "/pr-preview/pr-12/favicon.svg",
  );
  assert.equal(
    withPreviewBase("/", "/pr-preview/pr-12/"),
    "/pr-preview/pr-12/",
  );
  assert.equal(
    withPreviewBase("#main-content", "/pr-preview/pr-12/"),
    "#main-content",
  );
});

test("stripPreviewBasePrefix maps preview URLs back onto dist files", () => {
  assert.equal(stripPreviewBasePrefix("/features/", ""), "/features/");
  assert.equal(
    stripPreviewBasePrefix("/pr-preview/pr-12/", "/pr-preview/pr-12/"),
    "/",
  );
  assert.equal(
    stripPreviewBasePrefix("/pr-preview/pr-12/features/", "/pr-preview/pr-12/"),
    "/features/",
  );
});

test("detectPreviewBaseFromHtml reads Astro base from the favicon href", () => {
  assert.equal(
    detectPreviewBaseFromHtml('<link rel="icon" href="/favicon.svg" />'),
    "",
  );
  assert.equal(
    detectPreviewBaseFromHtml(
      '<link rel="icon" type="image/svg+xml" href="/pr-preview/pr-12/favicon.svg" />',
    ),
    "/pr-preview/pr-12",
  );
});

test("previewAbsoluteAsset matches BaseLayout absoluteAsset URLs", () => {
  const site = "https://leasemate.singletonsd.com";
  assert.equal(
    previewAbsoluteAsset("og-image.png", site, ""),
    `${site}/og-image.png`,
  );
  assert.equal(
    previewAbsoluteAsset("og-image.png", site, "/pr-preview/pr-12/"),
    `${site}/pr-preview/pr-12/og-image.png`,
  );
});
