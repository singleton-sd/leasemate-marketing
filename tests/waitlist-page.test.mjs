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
  assert.match(island, /submitLeadRequest\(/);
  assert.match(island, /leadRetryDisposition/);
  assert.match(island, /next\.rotated/);
  assert.match(island, /aria-busy=\{submitting \|\| undefined\}/);
  assert.match(
    island,
    /I have read the[\s\S]*LeaseMate Waitlist Privacy Notice/,
  );
  assert.match(island, /founding member discount/);
  assert.match(
    island,
    /until 12 months from the day my\s+account is\s+created/,
  );
  assert.match(island, /until 12 months from the day your account is created/);
  assert.doesNotMatch(island, /the day I start/);
  assert.doesNotMatch(island, /the day you start/);
  assert.doesNotMatch(island, /500 places/);
  assert.match(island, /Optional: send me occasional updates about LeaseMate/);
  assert.match(island, /Organisation \(optional\)/);
  assert.doesNotMatch(island, /Unchecked by default/);
  assert.match(island, /data-waitlist-form-notice/);
  assert.match(
    island,
    /Unsubscribing\s+does\s+not\s+cancel\s+the\s+founding\s+member\s+discount/,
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
  assert.doesNotMatch(island, /location\.search|URLSearchParams/);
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
  assert.equal(
    WAITLIST_OFFER_LINE,
    "Join the waitlist for early access, and for a founding member discount: your first 3 months free, then 25% off the standard price until 12 months from the day your account is created. Everyone who joins the waitlist before it closes will get this discount. We will announce the closing date on this page at least 7 days before it closes.",
  );
  assert.equal(
    WAITLIST_OFFER_FOOTNOTE,
    "You do not need to tick the optional news box to get the founding member discount. The standard price at launch will be published on this site before we send early-access invitations. The offer is per account. From the day your LeaseMate account is created, your first 3 months are free, then you get 25% off the standard price until 12 months from that day, counted in calendar months. The 25% off also applies to extra properties or rooms you add on that account during those 12 months. You do not need to enter a card or other payment method to create your account or to use the 3 free months. We will not charge you automatically when the 3 free months end. Instead, your account will be blocked until you pay. You can cancel at any time; there is no minimum term. It is not a permanent price. To get this discount you need to create your account during early access. Early access will close 7 days before our first release. We will announce that closing date and time (Australia/Sydney) in your invitation, and on this site, at least 7 days before it closes. We will confirm these terms, including the standard price, in your early-access invitation. Unsubscribing stops our waitlist and marketing emails, including the invitation email; it does not cancel this discount if you create your account before early access closes. If we send invitations without giving at least 7 days' notice of a waitlist closing date, or we close the list earlier than the date we announced, everyone who has joined by the later of that announced date and the time the invitations are sent will still get the discount.",
  );
  assert.doesNotMatch(WAITLIST_OFFER_LINE, /\$\d/);
  assert.doesNotMatch(
    WAITLIST_OFFER_LINE,
    /the day I start|the day you start|500 places/,
  );
  assert.doesNotMatch(
    WAITLIST_OFFER_FOOTNOTE,
    /the day I start|the day you start|500 places/,
  );
  assert.doesNotMatch(
    WAITLIST_OFFER_FOOTNOTE,
    /If your account is blocked, you can still view and export your records/,
  );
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
