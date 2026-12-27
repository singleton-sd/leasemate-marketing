/**
 * Compares the live Umami tracker with the copy in tests/fixtures.
 * `umami-drift.yml` runs it every day. It never gates a deploy.
 */
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { UMAMI_SCRIPT_FIXTURE, UMAMI_SCRIPT_SRC } from "./umami-fixtures.mjs";

const ATTEMPTS = 3;
const TIMEOUT_MS = 15_000;

async function fetchScript(url, retryDelayMs) {
  let reason;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      reason = `HTTP ${response.status}`;
    } catch (err) {
      reason = String(err);
    }
    if (attempt < ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  throw new Error(`Could not read ${url}: ${reason}`);
}

/** Throws when the live script differs from the fixture or cannot be read. */
export async function checkUmamiDrift({
  url = UMAMI_SCRIPT_SRC,
  fixture = UMAMI_SCRIPT_FIXTURE,
  retryDelayMs = 5_000,
} = {}) {
  const live = await fetchScript(url, retryDelayMs);
  const pinned = await readFile(fixture);
  if (!live.equals(pinned)) {
    throw new Error(
      `${url} (${live.length} bytes) differs from the test fixture (${pinned.length} bytes). ` +
        `Update it, then run pnpm test:umami: curl -fsS ${url} -o tests/fixtures/umami-script.txt`,
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await checkUmamiDrift();
    console.log("umami-drift: the live script matches the fixture.");
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exitCode = 1;
  }
}
