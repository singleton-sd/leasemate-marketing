import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";

const {
  canonicalUrlForBuild,
  isPreviewBase,
  robotsContentForBuild,
  stripMatchingBasePrefix,
} = await import(
  pathToFileURL(new URL("../src/lib/base-path.ts", import.meta.url).pathname)
    .href
);

const SITE = "https://leasemate.singletonsd.com";

test("isPreviewBase is true only when BASE_URL is not /", () => {
  assert.equal(isPreviewBase("/"), false);
  assert.equal(isPreviewBase(""), false);
  assert.equal(isPreviewBase(undefined), false);
  assert.equal(isPreviewBase("/pr-preview/pr-12/"), true);
  assert.equal(isPreviewBase("/pr-preview/pr-12"), true);
});

test("stripMatchingBasePrefix does not treat /pr-9 as a prefix of /pr-90", () => {
  assert.equal(
    stripMatchingBasePrefix("/pr-preview/pr-90/contact/", "/pr-preview/pr-9/"),
    "/pr-preview/pr-90/contact/",
  );
  assert.equal(
    stripMatchingBasePrefix("/pr-preview/pr-9/contact/", "/pr-preview/pr-9/"),
    "/contact/",
  );
  assert.equal(stripMatchingBasePrefix("/contact/", "/"), "/contact/");
});

test("preview builds emit noindex,nofollow and a production canonical", () => {
  assert.equal(
    robotsContentForBuild("index,follow", "/pr-preview/pr-12/"),
    "noindex,nofollow",
  );
  assert.equal(
    robotsContentForBuild("noindex,follow", "/pr-preview/pr-12/"),
    "noindex,nofollow",
  );
  assert.equal(robotsContentForBuild("index,follow", "/"), "index,follow");
  assert.equal(
    canonicalUrlForBuild(
      "/pr-preview/pr-12/contact/",
      "/pr-preview/pr-12/",
      SITE,
    ),
    `${SITE}/contact/`,
  );
  assert.equal(
    canonicalUrlForBuild("/pr-preview/pr-12/", "/pr-preview/pr-12/", SITE),
    `${SITE}/`,
  );
  assert.equal(
    canonicalUrlForBuild("/contact/", "/", SITE),
    `${SITE}/contact/`,
  );
});
