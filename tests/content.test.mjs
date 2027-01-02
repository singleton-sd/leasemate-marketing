import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  WAITLIST_HEADACHE_QUESTION,
  WAITLIST_ROLE_QUESTION,
} from "../src/lib/waitlist-answers.ts";

const homePath = new URL("../src/content/pages/home.md", import.meta.url);
const contactPath = new URL("../src/content/pages/contact.md", import.meta.url);
const waitlistPath = new URL(
  "../src/content/pages/waitlist.md",
  import.meta.url,
);
const featuresPath = new URL(
  "../src/content/pages/features.md",
  import.meta.url,
);
const pricingPath = new URL("../src/content/pages/pricing.md", import.meta.url);
const privacyPath = new URL("../src/pages/privacy.astro", import.meta.url);
const termsPath = new URL("../src/pages/terms.astro", import.meta.url);
const privacyContentPath = new URL(
  "../src/content/pages/privacy.md",
  import.meta.url,
);
const termsContentPath = new URL(
  "../src/content/pages/terms.md",
  import.meta.url,
);

test("home content contains the required public fields", async () => {
  const content = await readFile(homePath, "utf8");
  for (const field of [
    "template",
    "title",
    "description",
    "headline",
    "summary",
  ]) {
    assert.match(content, new RegExp(`^${field}: .+`, "m"));
  }
  assert.match(content, /^template: home$/m);
  assert.match(content, /house owners and lease holders in Victoria/);
  assert.doesNotMatch(content, /\b(guaranteed|proven roi|industry-leading)\b/i);
});

test("features content uses the Victoria product cards", async () => {
  const content = await readFile(featuresPath, "utf8");
  assert.match(content, /house owners and lease holders in Victoria/);
  assert.match(content, /Being built in Victoria\. Not a live app yet\./);
  assert.match(content, /Properties and rooms/);
  assert.match(content, /Let a whole house, or let it room by room/);
  assert.match(content, /Victorian contracts/);
  assert.match(content, /official CAV Form 1 for up to six renters/);
  assert.match(content, /prescribed wording stays locked/);
  assert.match(
    content,
    /Room sublets use a room agreement for one or two occupants/,
  );
  assert.match(content, /From lead to agreement/);
  assert.match(content, /Electronic signing is planned, not live yet/);
  assert.match(content, /an owner or admin approves it before it goes out/);
  assert.match(content, /ID before signing/);
  assert.match(
    content,
    /Every occupant's ID is verified before the agreement can be sent for signing/,
  );
  assert.match(content, /Bond lodging/);
  assert.match(content, /marked as lodged/);
  assert.match(content, /links out to the RTBA/);
  assert.match(content, /Lodging happens on the RTBA site, not in the app/);
  assert.match(content, /Waitlist, not self-serve yet/);
  assert.doesNotMatch(content, /Copy will tighten as the product owner/);
  assert.doesNotMatch(content, /Shared lease record/);
  assert.doesNotMatch(content, /Tenant and landlord paths/);
  assert.doesNotMatch(content, /Identity documents later/);
});

test("marketing pages do not overstate the 23 Nov MVP", async () => {
  const files = [homePath, featuresPath, pricingPath];
  const banned = [
    /\broom or bed\b/i,
    /\bbeds?\b/i,
    /Bed agreement/i,
    /\blet a bed\b/i,
    /\binspection/i,
    /condition[ -]?report/i,
    /Documenso/i,
    /Form 7/i,
    /rooming[ -]house/i,
    /Identity documents are collected/i,
    /RTBA integration/i,
  ];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const pattern of banned) {
      assert.doesNotMatch(
        source,
        pattern,
        `${file.pathname} still matches ${pattern}`,
      );
    }
  }
});

test("contact content exposes opening-soon copy and no mailbox", async () => {
  const content = await readFile(contactPath, "utf8");
  assert.match(content, /^template: contact$/m);
  assert.match(content, /Talk to us about LeaseMate\./);
  assert.match(content, /Contact form opening soon/);
  assert.match(
    content,
    /The contact form is temporarily closed\. Check back here soon\./,
  );
  assert.doesNotMatch(content, /hello@/);
  assert.doesNotMatch(content, /mailto:/);
});

test("waitlist content exposes opening-soon copy and no mailbox", async () => {
  const content = await readFile(waitlistPath, "utf8");
  assert.match(content, /^template: waitlist$/m);
  assert.match(
    content,
    /Join the LeaseMate waitlist for early access\. LeaseMate is being built for house owners, lease holders and agents in Australia\./,
  );
  assert.match(content, /Waitlist opening soon/);
  assert.match(
    content,
    /The waitlist form is temporarily closed\. Check back here soon\./,
  );
  assert.doesNotMatch(content, /hello@/);
  assert.doesNotMatch(content, /mailto:/);
});

test("pricing page is clearly a placeholder", async () => {
  const content = await readFile(pricingPath, "utf8");
  assert.match(content, /^placeholder: true$/m);
  assert.match(
    content,
    /Plans and packaging are still being worked out\. Nothing on this page is an offer\./,
  );
  assert.doesNotMatch(content, /self-serve billing/);
});

test("404 uses the shared page hero heading", async () => {
  const page = await readFile(
    new URL("../src/pages/404.astro", import.meta.url),
    "utf8",
  );
  assert.match(page, /PageHero/);
  assert.match(page, /Page not found/);
  assert.match(page, /eyebrow="404"/);
});

test("the privacy policy is in force and the terms are still a draft", async () => {
  const privacyPage = await readFile(privacyPath, "utf8");
  const termsPage = await readFile(termsPath, "utf8");
  const privacy = await readFile(privacyContentPath, "utf8");
  const terms = await readFile(termsContentPath, "utf8");

  assert.match(privacyPage, /getEntry\("pages", "privacy"\)/);
  assert.match(privacyPage, /noindex,follow/);
  assert.match(privacyPage, /legal-section/);
  assert.match(termsPage, /getEntry\("pages", "terms"\)/);
  assert.match(termsPage, /noindex,follow/);
  assert.match(termsPage, /legal-section/);
  assert.doesNotMatch(privacyPage, /Full text is coming soon\./);
  assert.doesNotMatch(termsPage, /Full text is coming soon\./);

  assert.match(privacy, /^template: privacy$/m);
  assert.doesNotMatch(privacy, /^draft:/m);
  assert.doesNotMatch(privacy, /PLACEHOLDER|not in force|tenancy lawyer/i);
  assert.match(
    privacy,
    /description: "How LeaseMate collects, uses, stores and protects personal information\."/,
  );
  // Pato chose these contact details, without a phone.
  for (const page of [privacy, terms]) {
    assert.match(page, /ACN 651 105 207/);
    assert.match(page, /11 Arylide Walk, Wollert VIC 3750/);
    assert.doesNotMatch(page, /contact phone/);
  }
  assert.match(
    privacy,
    /chat on this website.*Singleton SD's self-hosted support system/s,
  );
  assert.match(privacy, /Your email address, if you join the waitlist\./);
  assert.match(privacy, /### 4\.4 Waitlist and early-access emails/);
  assert.match(privacy, /### 4\.5 Optional marketing emails/);
  assert.doesNotMatch(privacy, /5 working days/);
  assert.match(terms, /> \*\*.*legal review.*\*\*/i);
  assert.doesNotMatch(terms, /tenancy lawyer/i);
  assert.match(terms, /^template: terms$/m);
  assert.match(terms, /^draft: true$/m);
  assert.match(
    terms,
    /description: "The terms that apply when you use LeaseMate\."/,
  );
  assert.match(terms, /\[Privacy Policy\]\(\/privacy\)/);
  assert.match(terms, /\[pricing page\]\(\/pricing\)/);
  assert.match(terms, /at least 90 days' notice/);
});

test("both privacy pages say the same about visit counts, error reports and the chat cookie", async () => {
  const [policy, notice] = await Promise.all(
    ["privacy", "waitlist-privacy"].map((page) =>
      readFile(
        new URL(`../src/content/pages/${page}.md`, import.meta.url),
        "utf8",
      ),
    ),
  );
  for (const start of [
    "We use Umami, which we host ourselves",
    "If a form or its bot check fails",
    "Our server logs the requests it gets",
    "The chat sets a cookie in your browser",
    "They have no fixed time limit",
    "Our own server has no fixed time limit for its log",
    "If you have a LeaseMate account, we keep your support chats",
    "If early access is not ready within 12 months",
  ]) {
    const textFrom = (page) =>
      page
        .split("\n")
        .find((line) => line.includes(start))
        ?.split(start)[1];
    assert.ok(textFrom(notice), `the notice must say: ${start}`);
    assert.equal(textFrom(policy), textFrom(notice), start);
  }
  // What the visit counts and the browser storage really hold (#54).
  for (const page of [policy, notice]) {
    assert.match(page, /the role you choose on the contact form/);
    assert.match(
      page,
      /your IP address or a code made from it\. .* Grafana Cloud stores a copy in Australia for no more than 31 days\. That copy does not show your IP address itself\./,
    );
    assert.match(
      page,
      /Cloudflare R2.* in the Oceania region, but Cloudflare does not guarantee that location, so (they|it) may be stored in another region where Cloudflare operates, including the United States and the European Economic Area\./,
    );
    assert.match(
      page,
      /If you send us an enquiry after you unsubscribe, we keep the details we need to answer it while it is open\./,
    );
    // The consent record stays after an unsubscribe (engineering#811).
    assert.match(
      page,
      /delete your waitlist details, except what we list here\. We keep your email address, and when and how you unsubscribed, so that we do not email you again\. We keep the record of your consent for 3 years after you unsubscribe, so that we can show what you agreed to: the form wording and boxes you ticked, the time and page, and your IP address and browser details\./,
    );
    assert.match(
      page,
      /We may also email you once to confirm that you are on the waitlist\. Both/,
    );
    assert.match(
      page,
      /GitHub logs and stores visitors' IP addresses for security purposes\. Its privacy statement/,
    );
    assert.match(
      page,
      /it records your browser, operating system, device type, language/,
    );
    assert.match(
      page,
      /We stop using (it|them) after 90 days\. The next time you visit after that, we delete (it|them)/,
    );
    assert.match(
      page,
      /UTM source, medium, campaign, content and term, the first page you opened and the site that sent you here/,
    );
  }
  assert.match(
    notice,
    /We also keep your name, email address and consent details in Listmonk, which sends our waitlist emails\. We host both ourselves on an Oracle Cloud server in Melbourne/,
  );
  assert.match(
    notice,
    /stored with Google Drive, which may keep them outside Australia/,
  );
  assert.match(
    notice,
    /running the chat and keeping server logs, as described/,
  );
  assert.match(
    policy,
    /the copy of our server logs at Grafana Cloud is kept for no more than 31 days/,
  );
  assert.match(policy, /\| Twenty and Listmonk \|/);
  assert.match(
    policy.split("## 9. Overseas disclosure")[1].split("## 10.")[0],
    /GitHub Pages/,
  );
  assert.match(
    notice,
    /using your IP address to limit how often our forms can be sent/,
  );
  assert.match(notice, /Error reports are kept for no more than 31 days/);
  assert.doesNotMatch(policy, /PLACEHOLDER: analytics or cookies/);
});

test("the privacy policy says what stays after a deletion and a restore", async () => {
  const policy = await readFile(privacyContentPath, "utf8");
  for (const sentence of [
    "Applications and contact details are not placed on a legal hold unless they form part of a tax, dispute, court or renter-consent record under the holds below.",
    "We do not restore that person's deleted information from backups, except as described below if we have to restore the whole service.",
    "You can ask us to delete them, and we will do so unless we need to keep a record by law, to honour an unsubscribe or to show what you agreed to.",
    "If our backups fail, we keep the older copies until we have enough new ones.",
    "if we ever have to restore the whole service from a backup, we will delete that information again as soon as reasonably practicable.",
  ]) {
    assert.ok(policy.includes(sentence), sentence);
  }
  // The waitlist notice points to the list of countries in this section.
  assert.match(policy, /^## 9\. .*overseas/im);
  const notice = await readFile(
    new URL("../src/content/pages/waitlist-privacy.md", import.meta.url),
    "utf8",
  );
  assert.match(
    notice,
    /\(see section 9 of our \[Privacy Policy\]\(\/privacy\)/,
  );
});

test("both privacy pages say what the step-by-step forms collect", async () => {
  const [policy, notice] = await Promise.all(
    ["privacy", "waitlist-privacy"].map((page) =>
      readFile(
        new URL(`../src/content/pages/${page}.md`, import.meta.url),
        "utf8",
      ),
    ),
  );
  // What we collect and why, and in the notice also that they are optional.
  for (const [page, mentions] of [
    [policy, 2],
    [notice, 3],
  ]) {
    for (const question of [WAITLIST_ROLE_QUESTION, WAITLIST_HEADACHE_QUESTION])
      assert.equal(page.split(`"${question}"`).length - 1, mentions, question);
    assert.match(page, /your organisation and phone number if you give them/);
    assert.match(
      page,
      /If you give your phone number, we keep it with your waitlist details\. We do not use it to send you marketing\./,
    );
    assert.match(
      page,
      /These counts record only the form and the step, not your answers\./,
    );
  }
  assert.match(policy, /which steps of the waitlist and contact forms you see/);
  assert.match(
    notice,
    /organisation name and your phone number are optional\./,
  );
});

test("each privacy page has the date of its consent version", async () => {
  for (const [page, source, prefix] of [
    ["privacy", "lead-intake", "leasemate-privacy-"],
    ["waitlist-privacy", "waitlist-consent", "leasemate-waitlist-notice-"],
  ]) {
    const text = await readFile(
      new URL(`../src/content/pages/${page}.md`, import.meta.url),
      "utf8",
    );
    const code = await readFile(
      new URL(`../src/lib/${source}.ts`, import.meta.url),
      "utf8",
    );
    const [, iso] = code.match(
      new RegExp(`"${prefix}(\\d{4}-\\d{2}-\\d{2})[a-z]?"`),
    );
    const date = new Intl.DateTimeFormat("en-AU", {
      dateStyle: "long",
      timeZone: "UTC",
    }).format(new Date(iso));
    assert.ok(text.includes(`updated: "${date}"`), `${page}: ${date}`);
    assert.ok(text.includes(`**Last updated:** ${date}`), `${page}: ${date}`);
  }
});

test("waitlist privacy notice is published without a draft banner", async () => {
  const page = await readFile(
    new URL("../src/pages/waitlist-privacy.astro", import.meta.url),
    "utf8",
  );
  const content = await readFile(
    new URL("../src/content/pages/waitlist-privacy.md", import.meta.url),
    "utf8",
  );

  assert.match(page, /getEntry\("pages", "waitlist-privacy"\)/);
  assert.match(page, /legal-section/);
  assert.match(page, /legal-prose/);
  assert.match(content, /^template: waitlist-privacy$/m);
  assert.doesNotMatch(content, /^draft:\s*true$/m);
  assert.doesNotMatch(content, /DRAFT — not in force/);
  assert.match(content, /# LeaseMate Waitlist Privacy Notice/);
  assert.match(content, /\*\*Last updated:\*\* 2 January 2027/);
  // Both run on the live site, so the notice must name them (#54).
  assert.match(content, /We use Umami, which we host ourselves/);
  assert.match(content, /error report to Grafana Cloud/);
  assert.match(
    content,
    /Joining the waitlist also entitles you to a founding member discount: your first 3 months free, then 25% off the standard price until 12 months from the day your account is created, counted in calendar months/,
  );
  assert.match(
    content,
    /We will announce the waitlist closing date on the waitlist page at least 7 days before it closes/,
  );
  assert.match(
    content,
    /To get the discount you need to create your account during early access/,
  );
  assert.doesNotMatch(content, /the day you start using LeaseMate/);
  assert.doesNotMatch(content, /apply the discount when you start/);
  assert.match(
    content,
    /Unsubscribing does not cancel the founding member discount if you create your account before early access closes/,
  );
  assert.doesNotMatch(content, /if you later start during early access/);
  assert.match(
    content,
    /LeaseMate is run by Singleton Software Pty Ltd as trustee for the Singleton Trust \(ABN 80 117 420 830\)/,
  );
});

test("retired audience and billing copy is gone from source pages", async () => {
  const files = [
    homePath,
    featuresPath,
    contactPath,
    waitlistPath,
    pricingPath,
    privacyPath,
    termsPath,
    new URL("../src/layouts/BaseLayout.astro", import.meta.url),
    new URL("../src/components/SiteFooter.astro", import.meta.url),
    new URL("../src/pages/contact.astro", import.meta.url),
    new URL("../src/pages/waitlist.astro", import.meta.url),
    new URL("../src/components/ContactForm.astro", import.meta.url),
    new URL("../src/components/ContactFormIsland.tsx", import.meta.url),
    new URL("../src/components/WaitlistForm.astro", import.meta.url),
    new URL("../src/components/WaitlistFormIsland.tsx", import.meta.url),
    new URL("../src/components/TurnstileWidget.tsx", import.meta.url),
    new URL("../README.md", import.meta.url),
  ];
  const banned = [
    /landlords and tenants/i,
    /Identity documents later/,
    /self-serve billing/i,
    /hello@/,
    /mailto:/,
    /[A-Za-z0-9._%+-]+@leasemate\.singletonsd\.com/,
  ];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const pattern of banned) {
      assert.doesNotMatch(
        source,
        pattern,
        `${file.pathname} still matches ${pattern}`,
      );
    }
  }
});
