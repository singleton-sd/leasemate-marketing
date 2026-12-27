/**
 * Fail CI when visual capture found changed or new routes vs the PR base.
 *
 * Reads `test-results/visual/manifest.json` from `pnpm test:visual`.
 * VISUAL_ACCEPTED_AT is the time the `visual-accepted` label was last added. It
 * passes the gate only for screenshots taken before that time, so an acceptance
 * never carries over to a later push or baseline.
 * This backs the `visual-review` required check — a human review gate, not a
 * Playwright infrastructure failure.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const manifestEnv = process.env.VISUAL_MANIFEST;
const manifestPath = manifestEnv
  ? path.isAbsolute(manifestEnv)
    ? manifestEnv
    : path.join(rootDir, manifestEnv)
  : path.join(rootDir, "test-results/visual/manifest.json");
const acceptedAt = (process.env.VISUAL_ACCEPTED_AT ?? "").trim();

assert.ok(
  existsSync(manifestPath),
  `Missing visual manifest at ${manifestPath}. Run pnpm test:visual first.`,
);

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const expectedHead = (process.env.VISUAL_HEAD_SHA ?? "").trim();
const artifactHead = String(manifest.headSha ?? "").trim();

if (expectedHead) {
  if (!artifactHead) {
    console.error(
      `Visual artifact is missing headSha; cannot confirm it matches current head ${expectedHead}.`,
    );
    process.exit(1);
  }
  if (artifactHead !== expectedHead) {
    console.error(
      `Visual artifact headSha ${artifactHead} does not match current head ${expectedHead}.`,
    );
    process.exit(1);
  }
  console.log(`Visual artifact headSha matches current head ${expectedHead}.`);
}

const summary = manifest.summary ?? {
  total: manifest.routes?.length ?? 0,
  unchanged: 0,
  changed: 0,
  new: 0,
  changedRoutes: [],
  newRoutes: [],
  hasDiffs: false,
};

if (!manifest.summary && Array.isArray(manifest.routes)) {
  const changedRoutes = [
    ...new Set(
      manifest.routes.filter((m) => m.status === "changed").map((m) => m.route),
    ),
  ].sort();
  const newRoutes = [
    ...new Set(
      manifest.routes.filter((m) => m.status === "new").map((m) => m.route),
    ),
  ].sort();
  summary.changed = changedRoutes.length;
  summary.new = newRoutes.length;
  summary.changedRoutes = changedRoutes;
  summary.newRoutes = newRoutes;
  summary.unchanged = manifest.routes.filter(
    (m) => m.status === "unchanged",
  ).length;
  summary.hasDiffs = changedRoutes.length > 0 || newRoutes.length > 0;
}

const lines = [
  `Visual review: ${summary.total} comparisons`,
  `- unchanged viewports: ${summary.unchanged}`,
  `- changed routes (${summary.changed}): ${summary.changedRoutes.join(", ") || "—"}`,
  `- new routes (${summary.new}): ${summary.newRoutes.join(", ") || "—"}`,
];

for (const line of lines) {
  console.log(line);
}

if (!summary.hasDiffs) {
  console.log("Visual review passed: no new or changed pages vs PR base.");
  process.exit(0);
}

// An unreadable or missing time gives NaN, and the comparison is false.
if (acceptedAt && Date.parse(acceptedAt) > Date.parse(manifest.capturedAt)) {
  console.log(
    `Visual review passed: changes present, accepted at ${acceptedAt} for the screenshots of ${manifest.capturedAt}.`,
  );
  process.exit(0);
}

const reason =
  summary.changed > 0 && summary.new > 0
    ? `pixel changes (${summary.changedRoutes.join(", ") || "—"}) and new pages (${summary.newRoutes.join(", ") || "—"})`
    : summary.new > 0
      ? `new page(s): ${summary.newRoutes.join(", ") || "—"}`
      : `pixel changes: ${summary.changedRoutes.join(", ") || "—"}`;

if (acceptedAt) {
  console.error(
    `The visual-accepted label (${acceptedAt}) is older than these screenshots (${manifest.capturedAt ?? "unknown time"}). Review the new report, then remove the label and add it again.`,
  );
}
console.error(
  `Visual review required (${reason}). Open the hosted visual report, then add the visual-accepted label (that alone clears the visual-review check; no rebuild).`,
);
process.exit(1);
