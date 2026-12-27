import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { PII_QUERY_PARAM_STRIP_LIST } from "@singleton-sd/analytics-kit";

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

async function stripped(href) {
  const { location, hrefs } = installLocation(href);
  try {
    const { stripPiiQueryParams } = await import(
      new URL("src/lib/form-query-sync.ts", root).href
    );
    stripPiiQueryParams();
    return { href: location.href, writes: hrefs.length };
  } finally {
    delete globalThis.window;
    delete globalThis.history;
  }
}

test("stripPiiQueryParams drops every param the analytics-kit hook strips", async () => {
  const waitlist = "https://leasemate.singletonsd.com/waitlist/";
  const keys = [...PII_QUERY_PARAM_STRIP_LIST, "company", "message"];
  assert.ok(keys.includes("email") && keys.includes("name"));
  for (const key of [...keys, "Email", "NAME"]) {
    const result = await stripped(
      `${waitlist}?utm_source=x&${key}=Ada&utm_campaign=y&ref=z`,
    );
    assert.equal(
      result.href,
      `${waitlist}?utm_source=x&utm_campaign=y&ref=z`,
      key,
    );
  }
});

test("stripPiiQueryParams drops an email under any param name", async () => {
  const waitlist = "https://leasemate.singletonsd.com/waitlist/";
  for (const value of ["ada@b.com", "ada%40b.com", "ada%2540b.com"]) {
    const result = await stripped(
      `${waitlist}?contact=${value}&utm_source=x#form`,
    );
    assert.equal(result.href, `${waitlist}?utm_source=x#form`, value);
  }
});

test("stripPiiQueryParams does not touch history when there is no PII", async () => {
  for (const query of ["utm_source=x&bad=%25zz", "utm_campaign=a%20b", "ref"]) {
    const href = `https://leasemate.singletonsd.com/waitlist/?${query}`;
    assert.deepEqual(await stripped(href), { href, writes: 0 });
  }
});
