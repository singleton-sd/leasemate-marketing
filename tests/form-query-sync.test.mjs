import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

function installLocation(href) {
  const url = new URL(href);
  const location = {
    href: url.href,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
  };
  const hrefs = [];
  globalThis.window = { location };
  globalThis.history = {
    state: null,
    replaceState(_state, _title, next) {
      const value = String(next);
      hrefs.push(value);
      const resolved = new URL(value, url.origin);
      location.href = resolved.href;
      location.pathname = resolved.pathname;
      location.search = resolved.search;
      location.hash = resolved.hash;
    },
  };
  return { location, hrefs };
}

test("replaceUrlSearchParam never writes name, email, phone, company or message", async () => {
  const { location, hrefs } = installLocation(
    "https://leasemate.singletonsd.com/contact/",
  );
  try {
    const { replaceUrlSearchParam } = await import(
      pathToFileURL(new URL("src/lib/form-query-sync.ts", root).pathname).href
    );

    replaceUrlSearchParam("email", "pii-probe-ada@example.com");
    replaceUrlSearchParam("name", "Pii Probe Ada");
    replaceUrlSearchParam("phone", "+61 400 000 000");
    replaceUrlSearchParam("company", "Example House");
    replaceUrlSearchParam("message", "Please follow up.");
    replaceUrlSearchParam("role", "owner");

    for (const href of hrefs) {
      const parsed = new URL(href, "https://leasemate.singletonsd.com");
      for (const key of ["name", "email", "phone", "company", "message"]) {
        assert.equal(parsed.searchParams.has(key), false, href);
      }
      assert.doesNotMatch(
        href,
        /(?:[?&])(?:name|email|phone|company|message)=/,
      );
      assert.doesNotMatch(href, /Pii Probe Ada|Pii\+Probe\+Ada/);
      assert.doesNotMatch(href, /pii-probe-ada(?:@|%40)example\.com/i);
      assert.doesNotMatch(href, /@|%40/);
    }
    assert.match(location.search, /role=owner/);
    assert.doesNotMatch(location.search, /email=/);
    assert.doesNotMatch(location.search, /name=/);
  } finally {
    delete globalThis.window;
    delete globalThis.history;
  }
});

test("stripPiiQueryParams removes inbound name and email while keeping role", async () => {
  const { location } = installLocation(
    "https://leasemate.singletonsd.com/contact/?name=Pii+Probe+Ada&email=pii-probe-ada%40example.com&role=owner",
  );
  try {
    const { stripPiiQueryParams } = await import(
      pathToFileURL(new URL("src/lib/form-query-sync.ts", root).pathname).href
    );
    stripPiiQueryParams();
    const parsed = new URL(location.href);
    assert.equal(parsed.searchParams.has("name"), false);
    assert.equal(parsed.searchParams.has("email"), false);
    assert.equal(parsed.searchParams.get("role"), "owner");
    assert.doesNotMatch(location.search, /name=/);
    assert.doesNotMatch(location.search, /email=/);
    assert.doesNotMatch(location.href, /@|%40/);
    assert.match(location.search, /role=owner/);
  } finally {
    delete globalThis.window;
    delete globalThis.history;
  }
});
