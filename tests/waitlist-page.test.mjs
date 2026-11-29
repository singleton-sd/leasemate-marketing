import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

const { waitlistClosingDateAnnouncement } = await import(
  pathToFileURL(new URL("src/lib/waitlist-closing-date.ts", root).pathname).href
);
const { WAITLIST_OFFER_FOOTNOTE, WAITLIST_OFFER_LINE } = await import(
  pathToFileURL(new URL("src/lib/waitlist-offer.ts", root).pathname).href
);

test("waitlist page uses shared chrome and the waitlist form island", async () => {
  const page = await readFile(
    new URL("src/pages/waitlist.astro", root),
    "utf8",
  );
  const content = await readFile(
    new URL("src/content/pages/waitlist.md", root),
    "utf8",
  );
  const island = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );
  const form = await readFile(
    new URL("src/components/WaitlistForm.astro", root),
    "utf8",
  );

  assert.match(page, /BaseLayout/);
  assert.match(page, /WaitlistForm/);
  assert.match(page, /TrustStrip/);
  assert.match(page, /WAITLIST_OFFER_LINE/);
  assert.match(page, /data-waitlist-offer/);
  assert.match(page, /data-waitlist-calculator-link/);
  assert.match(page, /PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT/);
  assert.match(page, /\/tools\/rent-calculator/);
  assert.match(content, /^template: waitlist$/m);
  assert.match(content, /LeaseMate is being built for house and room leases/);
  assert.match(content, /Waitlist opening soon/);
  assert.match(content, /Join the waitlist/);
  assert.match(island, /formType: "waitlist"/);
  assert.match(island, /TurnstileWidget/);
  assert.match(island, /marketingOptIn/);
  assert.match(island, /from ["']@singleton-sd\/analytics-kit["']/);
  assert.match(island, /submitLead\(/);
  assert.match(island, /aria-busy=\{submitting \|\| undefined\}/);
  assert.match(
    island,
    /I have read the[\s\S]*LeaseMate Waitlist Privacy Notice/,
  );
  assert.match(island, /founding member discount/);
  assert.match(island, /Optional: send me occasional updates about LeaseMate/);
  assert.match(island, /Company \(optional\)/);
  assert.doesNotMatch(island, /Unchecked by default/);
  assert.match(island, /data-waitlist-form-notice/);
  assert.match(
    island,
    /Unsubscribing does\s+not cancel the founding member discount/,
  );
  assert.match(
    content,
    /We will email the address you entered when early access is ready/,
  );
  assert.match(form, /withBase\("\/waitlist-privacy\/"/);
  assert.match(form, /PUBLIC_TURNSTILE_SITE_KEY/);
  assert.match(form, /PUBLIC_LEAD_INTAKE_ENABLED/);
  assert.match(form, /data-waitlist-opening-soon/);
  assert.doesNotMatch(island, /sessionStorage/);
  assert.doesNotMatch(island, /utm_source/);
  assert.doesNotMatch(island, /PostKit/);
  assert.doesNotMatch(form, /resolve-postkit-api-base-url/);
  assert.doesNotMatch(page, /hello@|mailto:|support@/);
  assert.doesNotMatch(content, /hello@|mailto:|support@/);
  assert.doesNotMatch(island, /hello@|mailto:|support@/);
  assert.doesNotMatch(form, /hello@|mailto:|support@/);
  assert.doesNotMatch(island, /409/);
});

test("waitlist closing-date slot collapses when empty", () => {
  assert.equal(waitlistClosingDateAnnouncement(undefined), "");
  assert.equal(waitlistClosingDateAnnouncement(""), "");
  assert.equal(waitlistClosingDateAnnouncement("   "), "");
  assert.equal(
    waitlistClosingDateAnnouncement(" The waitlist closes on 1 June 2027. "),
    "The waitlist closes on 1 June 2027.",
  );
});

test("founding-member offer copy is the signed-off figures set", () => {
  assert.match(WAITLIST_OFFER_LINE, /first 3 months free/);
  assert.match(WAITLIST_OFFER_LINE, /25% off the standard price/);
  assert.match(WAITLIST_OFFER_LINE, /until 12 months from the day you start/);
  assert.doesNotMatch(WAITLIST_OFFER_LINE, /\$\d/);
  assert.match(WAITLIST_OFFER_FOOTNOTE, /optional news box/);
  assert.match(WAITLIST_OFFER_FOOTNOTE, /It is not a permanent price/);
});

test("closing-date announcement is documented and unset by default", async () => {
  const envExample = await readFile(new URL(".env.example", root), "utf8");
  const envTypes = await readFile(new URL("src/env.d.ts", root), "utf8");
  const deployment = await readFile(
    new URL("docs/deployment.md", root),
    "utf8",
  );
  assert.match(envExample, /PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT=/);
  assert.match(envTypes, /PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT/);
  assert.match(deployment, /PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT/);
});
