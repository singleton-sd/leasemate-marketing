import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("generated CMS config matches the committed file", async () => {
  const configPath = new URL("public/admin/config.yml", root);
  const committed = await readFile(configPath, "utf8");

  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "scripts/generate-cms-config.ts"],
    { cwd: fileURLToPath(root), stdio: "pipe" },
  );
  execFileSync(
    "pnpm",
    ["exec", "prettier", "--write", "public/admin/config.yml"],
    {
      cwd: fileURLToPath(root),
      stdio: "pipe",
    },
  );

  const generated = await readFile(configPath, "utf8");
  assert.equal(generated, committed);
});

test("Sveltia CMS admin script is version-pinned with SRI", async () => {
  const html = await readFile(new URL("public/admin/index.html", root), "utf8");
  assert.match(
    html,
    /unpkg\.com\/@sveltia\/cms@5\.23\.0\/dist\/sveltia-cms\.js/,
  );
  assert.match(
    html,
    /integrity="sha384-ThohpFBpEmrOG2gLSeeAkWxPu\+\/9ZeNPYpz1p5\/RTZgmOrfAbTf3YyvPuVbB1T9J"/,
  );
  assert.match(html, /crossorigin="anonymous"/);
});

test("files that the CMS imports later are version-pinned with SRI", async () => {
  const html = await readFile(new URL("public/admin/index.html", root), "utf8");
  const cms = html.match(/src="(.+@sveltia\/cms@[\d.]+\/dist\/)/)[1];
  const map = html.match(/<script type="importmap">([\s\S]+?)<\/script>/);
  assert.ok(map.index < html.indexOf(`src="${cms}`), "the map comes first");
  const { integrity } = JSON.parse(map[1]);
  assert.ok(integrity[`${cms}chunks/workflow.js`]);
  for (const [url, hash] of Object.entries(integrity)) {
    assert.match(
      url,
      /^https:\/\/unpkg\.com\/(@[\w-]+\/)?[\w-]+@\d+\.\d+\.\d+\//,
    );
    assert.match(hash, /^sha384-[\w+/]{64}$/);
    if (url.includes("@sveltia/cms@")) assert.ok(url.startsWith(cms), url);
  }
});

test("CMS pages collection is generated per page file", async () => {
  const config = await readFile(
    new URL("public/admin/config.yml", root),
    "utf8",
  );

  assert.match(config, /name: pages/);
  assert.match(config, /repo: singleton-sd\/leasemate-marketing/);
  assert.match(config, /file: src\/content\/pages\/home\.md/);
  assert.match(config, /file: src\/content\/pages\/contact\.md/);
  assert.match(config, /file: src\/content\/pages\/waitlist\.md/);
  assert.match(config, /file: src\/content\/pages\/privacy\.md/);
  assert.match(config, /file: src\/content\/pages\/terms\.md/);
  assert.match(config, /file: src\/content\/pages\/waitlist-privacy\.md/);
  assert.match(config, /type: editorial_workflow/);
  assert.match(config, /allow_incomplete_drafts: false/);
  assert.match(config, /slugify_filename: true/);
  assert.match(config, /omit_empty_optional_fields: true/);
  assert.match(config, /name: template/);
  assert.match(config, /widget: hidden/);
  assert.doesNotMatch(config, /poc-inkads-marketing/);
  assert.doesNotMatch(config, /hello@/);
  assert.doesNotMatch(config, /mailto:/);
});
