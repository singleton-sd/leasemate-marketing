import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import http from "node:http";
import test from "node:test";

import { checkUmamiDrift } from "./umami-drift.mjs";
import { UMAMI_SCRIPT_FIXTURE } from "./umami-fixtures.mjs";

const root = new URL("../", import.meta.url);
const pinned = await readFile(UMAMI_SCRIPT_FIXTURE);

/** Serves the given responses in order, then repeats the last one. */
async function withServer(responses, run) {
  let requests = 0;
  const server = http.createServer((_req, res) => {
    const next = responses[Math.min(requests, responses.length - 1)];
    requests += 1;
    res.statusCode = next.status;
    res.end(next.body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/script.js`;
  try {
    await run(url);
    return requests;
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("drift check passes when the live script is the fixture", async () => {
  const requests = await withServer([{ status: 200, body: pinned }], (url) =>
    checkUmamiDrift({ url, retryDelayMs: 0 }),
  );
  assert.equal(requests, 1);
});

test("drift check fails when one byte differs", async () => {
  await withServer([{ status: 200, body: `${pinned} ` }], (url) =>
    assert.rejects(
      checkUmamiDrift({ url, retryDelayMs: 0 }),
      /differs from the test fixture/,
    ),
  );
});

test("drift check retries, then says the script could not be read", async () => {
  const down = { status: 503, body: "" };
  const requests = await withServer([down], (url) =>
    assert.rejects(
      checkUmamiDrift({ url, retryDelayMs: 0 }),
      /Could not read .*HTTP 503/,
    ),
  );
  assert.equal(requests, 3);
  await withServer([down, { status: 200, body: pinned }], (url) =>
    checkUmamiDrift({ url, retryDelayMs: 0 }),
  );
});

test("the deploy-gating Umami test reads the fixture, not the network", async () => {
  const source = await readFile(new URL("tests/umami.mjs", root), "utf8");
  assert.match(source, /readFile\(UMAMI_SCRIPT_FIXTURE/);
  assert.doesNotMatch(source, /\bfetch\(/);
});

test("only the scheduled workflow runs the drift check", async () => {
  const dir = new URL(".github/workflows/", root);
  const users = [];
  for (const name of await readdir(dir)) {
    const yaml = await readFile(new URL(name, dir), "utf8");
    if (yaml.includes("umami-drift.mjs")) users.push(name);
  }
  assert.deepEqual(users, ["umami-drift.yml"]);

  const workflow = await readFile(new URL("umami-drift.yml", dir), "utf8");
  assert.match(workflow, /^on:\n {2}schedule:\n {4}- cron: /m);
  assert.doesNotMatch(workflow, /pull_request|push:|workflow_run/);
  assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
  assert.match(workflow, /actions\/checkout@[0-9a-f]{40} # v7/);
  assert.match(workflow, /persist-credentials: false/);
});
