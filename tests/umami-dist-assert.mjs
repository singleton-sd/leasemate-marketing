import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { TEST_UMAMI_WEBSITE_ID } from "./umami-fixtures.mjs";

const SCRIPT_WITH_WEBSITE_ID = /<script\b[^>]*\bdata-website-id\b/i;

function listFiles(dir, acc = []) {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listFiles(full, acc);
      continue;
    }
    if (entry.isFile() || statSync(full).isFile()) {
      acc.push(full);
    }
  }
  return acc;
}

function fileContains(file, needle) {
  return readFileSync(file).includes(needle);
}

export function assertPreviewDistExcludesProductionUmami(
  distDir,
  websiteId = TEST_UMAMI_WEBSITE_ID,
) {
  const files = listFiles(distDir);
  const idHits = files.filter((file) => fileContains(file, websiteId));
  assert.equal(
    idHits.length,
    0,
    `preview dist must not contain the production Umami website id (found in ${
      idHits.map((file) => path.relative(distDir, file)).join(", ") || "none"
    })`,
  );

  const htmlFiles = files.filter((file) => file.endsWith(".html"));
  assert.ok(htmlFiles.length > 0, `expected HTML in ${distDir}`);
  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    assert.doesNotMatch(
      html,
      SCRIPT_WITH_WEBSITE_ID,
      `${path.relative(distDir, file)} must not contain script[data-website-id]`,
    );
  }
}

export function assertProductionDistIncludesUmami(
  distDir,
  websiteId = TEST_UMAMI_WEBSITE_ID,
) {
  const astroDir = path.join(distDir, "_astro");
  const files = listFiles(astroDir);
  const chunk = files.find((file) => {
    const name = path.basename(file);
    return name.includes("UmamiAnalytics") && name.endsWith(".js");
  });
  assert.ok(
    chunk,
    `production dist must include an UmamiAnalytics chunk under ${astroDir}`,
  );
  const source = readFileSync(chunk, "utf8");
  const found = /websiteId:\s*[`"']([^`"']*)[`"']/.exec(source)?.[1];
  assert.equal(
    found,
    websiteId,
    `${path.relative(distDir, chunk)} must pass the production website id into initAnalytics: found ${
      found ? `another id, ${found}` : "no id"
    }`,
  );
}
