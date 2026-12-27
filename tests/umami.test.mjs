import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

import { TEST_UMAMI_WEBSITE_ID, UMAMI_DOMAINS } from "./umami-fixtures.mjs";

const root = new URL("../", import.meta.url);

async function listAstroPages(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const pages = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      pages.push(
        ...(await listAstroPages(
          new URL(`${entry.name}/`, dir),
          `${prefix}${entry.name}/`,
        )),
      );
      continue;
    }
    if (entry.name.endsWith(".astro")) {
      pages.push(`${prefix}${entry.name}`);
    }
  }
  return pages;
}

test("every page under src/pages uses BaseLayout", async () => {
  const dir = new URL("src/pages/", root);
  const pages = await listAstroPages(dir);
  assert.ok(pages.length > 0, "expected Astro pages");
  for (const name of pages) {
    const source = await readFile(new URL(name, dir), "utf8");
    assert.match(
      source,
      /import BaseLayout from ["'](?:\.\.\/)+layouts\/BaseLayout\.astro["']/,
      `${name} must use BaseLayout so Umami init runs on every page`,
    );
  }
});

test("site-wide Umami init uses analytics-kit and App Config website id", async () => {
  const widget = await readFile(
    new URL("src/components/UmamiAnalytics.astro", root),
    "utf8",
  );
  const layout = await readFile(
    new URL("src/layouts/BaseLayout.astro", root),
    "utf8",
  );
  const envExample = await readFile(new URL(".env.example", root), "utf8");
  const envTypes = await readFile(new URL("src/env.d.ts", root), "utf8");
  const pkg = await readFile(new URL("package.json", root), "utf8");
  const deployment = await readFile(
    new URL("docs/deployment.md", root),
    "utf8",
  );
  const readme = await readFile(new URL("README.md", root), "utf8");
  const pagesWorkflow = await readFile(
    new URL(".github/workflows/pages.yml", root),
    "utf8",
  );
  const previewWorkflow = await readFile(
    new URL(".github/workflows/preview.yml", root),
    "utf8",
  );

  assert.match(layout, /UmamiAnalytics/);
  assert.match(widget, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(widget, /initAnalytics\(/);
  assert.doesNotMatch(widget, /data-website-id/);
  assert.doesNotMatch(widget, /data-before-send/);
  assert.doesNotMatch(widget, /script\.js/);
  assert.match(widget, /PUBLIC_UMAMI_WEBSITE_ID/);
  assert.match(widget, /BASE_URL/);
  assert.match(
    widget,
    new RegExp(`domains:\\s*["']${UMAMI_DOMAINS.replaceAll(".", "\\.")}["']`),
  );
  assert.equal(TEST_UMAMI_WEBSITE_ID, "728cb391-3289-40bc-b3f0-6230ecc412b5");
  assert.doesNotMatch(widget, /capture\(|get\(|submitLead\(/);
  assert.doesNotMatch(widget, /ssd:attribution/);
  assert.match(envExample, /PUBLIC_UMAMI_WEBSITE_ID=/);
  assert.match(envTypes, /PUBLIC_UMAMI_WEBSITE_ID/);
  // A plain exact version: Dependabot cannot read a registry name before it.
  assert.match(pkg, /"@singleton-sd\/analytics-kit":\s*"0\.2\.3"/);
  // The kit still comes from npmjs, not from the GitLab registry of the scope.
  const lockfile = await readFile(new URL("pnpm-lock.yaml", root), "utf8");
  assert.match(
    lockfile,
    /'@singleton-sd\/analytics-kit@0\.2\.3':\n\s+resolution: \{[^}]*tarball: https:\/\/registry\.npmjs\.org\//,
  );
  const workspace = await readFile(
    new URL("pnpm-workspace.yaml", root),
    "utf8",
  );
  assert.match(workspace, /"@singleton-sd\/analytics-kit@0\.2\.3"/);
  assert.match(
    pkg,
    /"test:umami": "node --experimental-strip-types tests\/umami\.mjs"/,
  );
  assert.match(pagesWorkflow, /pages-build-app-config\.yml@v1/);
  assert.match(previewWorkflow, /pages-build-app-config\.yml@v1/);
  assert.match(previewWorkflow, /actions\/app-config-read@v1/);
  assert.match(pagesWorkflow, /pnpm test:umami/);
  assert.match(previewWorkflow, /pnpm test:umami/);
  assert.doesNotMatch(pagesWorkflow, /vars\.PUBLIC_UMAMI/);
  assert.doesNotMatch(previewWorkflow, /vars\.PUBLIC_UMAMI/);
  assert.doesNotMatch(pagesWorkflow, /secrets\.PUBLIC_UMAMI/);
  assert.doesNotMatch(previewWorkflow, /secrets\.PUBLIC_UMAMI/);
  assert.match(deployment, /PUBLIC_UMAMI_WEBSITE_ID/);
  assert.match(deployment, /728cb391-3289-40bc-b3f0-6230ecc412b5/);
  assert.match(deployment, /analytics\.singletonsd\.com/);
  assert.match(readme, /PUBLIC_UMAMI_WEBSITE_ID/);
  assert.match(readme, /@singleton-sd\/analytics-kit/);
});

test("Umami website id is not hardcoded in source", async () => {
  const files = [
    "src/components/UmamiAnalytics.astro",
    "src/layouts/BaseLayout.astro",
    ".env.example",
    ".github/workflows/pages.yml",
    ".github/workflows/preview.yml",
  ];
  for (const relative of files) {
    const source = await readFile(new URL(relative, root), "utf8");
    assert.doesNotMatch(
      source,
      /728cb391-3289-40bc-b3f0-6230ecc412b5/,
      `${relative} must not hardcode the Umami website id`,
    );
  }
});

test("Umami Playwright harness stays offline and ignores third-party console noise", async () => {
  const harness = await readFile(new URL("tests/umami.mjs", root), "utf8");
  assert.match(harness, /installOfflineNetwork/);
  assert.match(harness, /page\.route\("\*\*\/\*"/);
  assert.match(harness, /isLocalUrl/);
  assert.match(harness, /route\.abort\(\)/);
  assert.match(harness, /isTrackerError/);
  assert.match(harness, /analytics\.singletonsd\.com/);
  assert.match(harness, /SCRIPT_STUB/);
  assert.match(harness, /PREVIEW_BASE_PATH/);
  assert.match(harness, /builtRoutes\.includes\("\/waitlist\/"\)/);
  assert.match(harness, /builtRoutes\.includes\("\/privacy\/"\)/);
  assert.match(harness, /\/waitlist-privacy\//);
  assert.match(harness, /assertPreviewDistExcludesProductionUmami/);
  assert.match(harness, /assertProductionDistIncludesUmami/);
  assert.match(harness, /data-before-send/);
  assert.match(harness, /data-exclude-search/);
  assert.match(harness, /data-exclude-hash/);
  assert.match(harness, /assertPageviewStripsPii/);
  assert.match(harness, /\?email=a@b\.com&utm_source=x#email=/);
  assert.match(harness, /\/api\/send/);
  assert.match(harness, /postDataJSON/);
  assert.match(harness, /https:\/\/u:pw@host\//);
  assert.match(harness, /host-resolver-rules/);
});

test("preview workflow greps the App Config-baked dist after download", async () => {
  const previewWorkflow = await readFile(
    new URL(".github/workflows/preview.yml", root),
    "utf8",
  );
  const exclusion = await readFile(
    new URL("tests/preview-umami-exclusion.mjs", root),
    "utf8",
  );
  const downloadIndex = previewWorkflow.indexOf("name: Download preview dist");
  const exclusionIndex = previewWorkflow.indexOf(
    "node tests/preview-umami-exclusion.mjs",
  );
  const visualIndex = previewWorkflow.indexOf(
    "name: Host visual report under preview",
  );
  assert.ok(downloadIndex >= 0, "preview job must download preview-dist");
  assert.ok(
    exclusionIndex > downloadIndex,
    "baked-artifact Umami grep must run after preview-dist is downloaded",
  );
  assert.ok(
    visualIndex > exclusionIndex,
    "Umami grep must run on the App Config artifact before the visual report is copied in",
  );
  assert.match(
    previewWorkflow,
    /- name: Preview dist excludes production Umami\n {8}run: node tests\/preview-umami-exclusion\.mjs\n/,
  );
  assert.doesNotMatch(
    previewWorkflow.slice(downloadIndex, visualIndex),
    /PUBLIC_[A-Z0-9_]+:/,
  );
  assert.match(exclusion, /assertPreviewDistExcludesProductionUmami/);
  assert.doesNotMatch(exclusion, /PUBLIC_UMAMI_WEBSITE_ID\s*=/);
});

test("rent calculator fires rent_calc_used with no amount or period", async () => {
  const island = await readFile(
    new URL("src/components/RentCalculatorIsland.tsx", root),
    "utf8",
  );
  assert.match(island, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(island, /trackEvent\("rent_calc_used"\)/);
  assert.doesNotMatch(island, /trackEvent\("[^"]+",/);
  assert.doesNotMatch(island, /submitLead\(/);
  assert.doesNotMatch(island, /initAnalytics\(/);
});

test("lead intake and attribution stay independent of analytics init", async () => {
  const leadIntake = await readFile(
    new URL("src/lib/lead-intake.ts", root),
    "utf8",
  );
  const waitlist = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const contact = await readFile(
    new URL("src/components/ContactFormIsland.tsx", root),
    "utf8",
  );
  const widget = await readFile(
    new URL("src/components/UmamiAnalytics.astro", root),
    "utf8",
  );
  const layout = await readFile(
    new URL("src/layouts/BaseLayout.astro", root),
    "utf8",
  );
  const captureComponent = await readFile(
    new URL("src/components/AttributionCapture.astro", root),
    "utf8",
  );
  assert.doesNotMatch(leadIntake, /@singleton-sd\/analytics-kit/);
  assert.match(waitlist, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(waitlist, /submitLeadRequest\(/);
  assert.doesNotMatch(waitlist, /sessionStorage/);
  assert.doesNotMatch(waitlist, /location\.search|URLSearchParams/);
  assert.match(waitlist, /\bget\b/);
  assert.match(waitlist, /trackWaitlistSignupIfOk\(/);
  assert.match(waitlist, /\btrackEvent\b/);
  assert.doesNotMatch(contact, /@singleton-sd\/analytics-kit/);
  assert.doesNotMatch(leadIntake, /utmSource|ssd:attribution/);
  assert.doesNotMatch(widget, /localStorage/);
  assert.doesNotMatch(widget, /capture\(|get\(|submitLead\(/);
  assert.match(layout, /AttributionCapture/);
  assert.match(captureComponent, /capture\(\)/);
  assert.doesNotMatch(captureComponent, /initAnalytics/);
});
