import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { dependencies, devDependencies } = JSON.parse(read("package.json"));

// The npm entry only, without comment lines.
const npm = read(".github/dependabot.yml")
  .replace(/^\s*#.*\n/gm, "")
  .split(/^ {2}- package-ecosystem: /m)
  .find((entry) => /^["']?npm["']?\n/.test(entry));
const ignore = npm.match(/^ {4}ignore:\n((?: {5,}.*\n)+)/m)[1];
const ignored = [...ignore.matchAll(/dependency-name: "(.+)"/g)].map(
  (match) => match[1],
);

test("Dependabot: no allow for npm, it also blocks security updates", () => {
  assert.doesNotMatch(npm, /^\s*["']?allow["']?\s*:/m);
});

test("Dependabot: every third-party package is ignored for version updates", () => {
  const missing = Object.keys({ ...dependencies, ...devDependencies }).filter(
    (name) =>
      !name.startsWith("@singleton-sd/") &&
      !ignored.includes(name) &&
      !ignored.includes(name.replace(/\/.*/, "/*")),
  );
  assert.deepEqual(missing, [], "add these to `ignore` in dependabot.yml");
});

test("Dependabot: ignore blocks third-party version updates only", () => {
  // Anything else, such as `versions`, can block security updates too.
  const entries = ignored.map(
    (name) => `      - dependency-name: "${name}"
        update-types:
          - version-update:semver-major
          - version-update:semver-minor
          - version-update:semver-patch
`,
  );
  assert.equal(ignore, entries.join(""));
  assert.doesNotMatch(ignored.join(" "), /(^| )(\*|@singleton-sd\/)/);
});
