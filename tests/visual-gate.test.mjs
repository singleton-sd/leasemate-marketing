import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const gate = fileURLToPath(new URL("./visual-gate.mjs", import.meta.url));
const CAPTURED_AT = "2026-12-27T09:00:00.000Z";
const CHANGED = {
  headSha: "head",
  capturedAt: CAPTURED_AT,
  summary: {
    total: 2,
    unchanged: 1,
    changed: 1,
    new: 0,
    changedRoutes: ["/pricing"],
    newRoutes: [],
    hasDiffs: true,
  },
};

async function runGate(manifest, env = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "visual-gate-"));
  try {
    const file = path.join(dir, "manifest.json");
    await writeFile(file, JSON.stringify(manifest));
    const { status, stdout, stderr } = spawnSync(process.execPath, [gate], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, VISUAL_MANIFEST: file, ...env },
    });
    return { status, output: stdout + stderr };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("changed pages fail the gate until someone accepts them", async () => {
  const pending = await runGate(CHANGED);
  assert.equal(pending.status, 1);
  assert.match(pending.output, /Visual review required.*\/pricing/);

  const accepted = await runGate(CHANGED, {
    VISUAL_ACCEPTED_AT: "2026-12-27T09:10:00Z",
  });
  assert.equal(accepted.status, 0, accepted.output);
});

test("an acceptance from before the screenshots does not count", async () => {
  const stale = await runGate(CHANGED, {
    VISUAL_ACCEPTED_AT: "2026-12-27T08:44:26Z",
  });
  assert.equal(stale.status, 1);
  assert.match(stale.output, /older than these screenshots/);
  assert.match(stale.output, /remove the label and add it again/);
});

test("an acceptance fails closed when a time is missing or unreadable", async () => {
  const undated = { ...CHANGED, capturedAt: undefined };
  const label = { VISUAL_ACCEPTED_AT: "2026-12-27T09:10:00Z" };
  assert.equal((await runGate(undated, label)).status, 1);
  assert.equal(
    (await runGate(CHANGED, { VISUAL_ACCEPTED_AT: "true" })).status,
    1,
  );
  // The old switch no longer works.
  assert.equal((await runGate(CHANGED, { VISUAL_ACCEPTED: "1" })).status, 1);
});

test("an accepted artifact of another head still fails", async () => {
  const result = await runGate(CHANGED, {
    VISUAL_ACCEPTED_AT: "2026-12-27T09:10:00Z",
    VISUAL_HEAD_SHA: "other",
  });
  assert.equal(result.status, 1);
  assert.match(result.output, /does not match current head/);
});

test("no visual changes pass without a label", async () => {
  const summary = { ...CHANGED.summary, changed: 0, hasDiffs: false };
  assert.equal((await runGate({ ...CHANGED, summary })).status, 0);
});

test("CI gives the gate the time of the last visual-accepted label", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/preview.yml", import.meta.url),
    "utf8",
  );
  assert.match(
    workflow,
    /VISUAL_ACCEPTED_AT: \$\{\{ steps\.accept\.outputs\.accepted_at \}\}/,
  );
  assert.match(workflow, /e\.event === "labeled"/);
  assert.match(workflow, /times\.at\(-1\)/);
  assert.doesNotMatch(workflow, /VISUAL_ACCEPTED:/);
  const visual = await readFile(
    new URL("./visual.mjs", import.meta.url),
    "utf8",
  );
  // Taken once every capture is done, not when they start.
  const captured = visual.indexOf("capturedAt: new Date().toISOString()");
  assert.ok(captured > visual.lastIndexOf("await screenshotPage("));
  assert.ok(captured > visual.indexOf("await browser.close()"));
});
