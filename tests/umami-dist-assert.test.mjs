import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertPreviewDistExcludesProductionUmami,
  assertProductionDistIncludesUmami,
} from "./umami-dist-assert.mjs";
import { TEST_UMAMI_WEBSITE_ID } from "./umami-fixtures.mjs";

function withTempDist(files, fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "umami-dist-"));
  try {
    for (const [rel, contents] of Object.entries(files)) {
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, contents);
    }
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CLEAN_PREVIEW_HTML = "<html><body><h1>waitlist</h1></body></html>";
const CLEAN_PREVIEW_CHUNK =
  'initAnalytics({websiteId:"",domains:"leasemate.singletonsd.com"})';
const VALID_PRODUCTION_CHUNK = `initAnalytics({websiteId:\`${TEST_UMAMI_WEBSITE_ID}\`,domains:"leasemate.singletonsd.com"})`;

test("clean preview dist is accepted", () => {
  withTempDist(
    {
      "index.html": CLEAN_PREVIEW_HTML,
      "_astro/UmamiAnalytics.preview.js": CLEAN_PREVIEW_CHUNK,
    },
    (dir) => {
      assert.doesNotThrow(() => assertPreviewDistExcludesProductionUmami(dir));
    },
  );
});

test("valid production UmamiAnalytics chunk is accepted", () => {
  withTempDist(
    {
      "_astro/UmamiAnalytics.astro_astro_type_script_index_0_lang.D9hD.js":
        VALID_PRODUCTION_CHUNK,
    },
    (dir) => {
      assert.doesNotThrow(() => assertProductionDistIncludesUmami(dir));
    },
  );
});

test("preview dist with leaked website id in JS is rejected", () => {
  withTempDist(
    {
      "index.html": CLEAN_PREVIEW_HTML,
      "_astro/chunk.js": `const id="${TEST_UMAMI_WEBSITE_ID}";`,
    },
    (dir) => {
      assert.throws(
        () => assertPreviewDistExcludesProductionUmami(dir),
        /production Umami website id/,
      );
    },
  );
});

test("preview dist with script[data-website-id] is rejected", () => {
  withTempDist(
    {
      "index.html":
        '<html><script data-website-id="" src="/script.js"></script></html>',
    },
    (dir) => {
      assert.throws(
        () => assertPreviewDistExcludesProductionUmami(dir),
        /data-website-id/,
      );
    },
  );
});

test("preview dist leaking the production id in HTML is rejected", () => {
  withTempDist(
    {
      "index.html": `<html><p>${TEST_UMAMI_WEBSITE_ID}</p></html>`,
    },
    (dir) => {
      assert.throws(
        () => assertPreviewDistExcludesProductionUmami(dir),
        /production Umami website id/,
      );
    },
  );
});

test("production dist missing the UmamiAnalytics chunk is rejected", () => {
  withTempDist(
    {
      "_astro/other.js": "console.log(1)",
    },
    (dir) => {
      assert.throws(
        () => assertProductionDistIncludesUmami(dir),
        /UmamiAnalytics chunk/,
      );
    },
  );
});

test("production dist missing the website id is rejected", () => {
  withTempDist(
    {
      "_astro/UmamiAnalytics.missing.js": CLEAN_PREVIEW_CHUNK,
    },
    (dir) => {
      assert.throws(
        () => assertProductionDistIncludesUmami(dir),
        /production website id/,
      );
    },
  );
});

test("production dist with the wrong website id is rejected", () => {
  withTempDist(
    {
      "_astro/UmamiAnalytics.wrong.js":
        'initAnalytics({websiteId:"00000000-0000-4000-8000-000000000000",domains:"leasemate.singletonsd.com"})',
    },
    (dir) => {
      assert.throws(
        () => assertProductionDistIncludesUmami(dir),
        /production website id/,
      );
    },
  );
});
