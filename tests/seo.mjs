import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { getNamedMetaContent } from "./seo-helpers.mjs";
import {
  detectPreviewBaseFromHtml,
  previewAbsoluteAsset,
  withPreviewBase,
} from "./preview-base.mjs";

const repoRoot = new URL("..", import.meta.url);

const { isPreviewBase } = await import(
  new URL("src/lib/base-path.ts", repoRoot).href
);
const { getChatwootConfig } = await import(
  new URL("src/lib/chatwoot.ts", repoRoot).href
);
const { isLeadIntakeEnabled } = await import(
  new URL("src/lib/lead-intake-flag.ts", repoRoot).href
);

const envLeadIntakeSpecified = Object.hasOwn(
  process.env,
  "PUBLIC_LEAD_INTAKE_ENABLED",
);
const envLeadIntakeOn = isLeadIntakeEnabled(
  process.env.PUBLIC_LEAD_INTAKE_ENABLED,
);
const distDir = new URL("dist/", repoRoot);

const indexHtmlPath = new URL("index.html", distDir);
const notFoundHtmlPath = new URL("404.html", distDir);
const robotsTxtPath = new URL("robots.txt", distDir);
const sitemapXmlPath = new URL("sitemap.xml", distDir);
const ogImagePath = new URL("og-image.png", distDir);
const emailLockupRels = [
  "brand/email/leasemate-lockup-on-light@2x.png",
  "brand/email/leasemate-lockup-on-dark@2x.png",
];
const nojekyllPath = new URL(".nojekyll", distDir);
const contactHtmlPath = new URL("contact/index.html", distDir);
const waitlistHtmlPath = new URL("waitlist/index.html", distDir);
const rentCalculatorHtmlPath = new URL(
  "tools/rent-calculator/index.html",
  distDir,
);
const privacyHtmlPath = new URL("privacy/index.html", distDir);
const waitlistPrivacyHtmlPath = new URL("waitlist-privacy/index.html", distDir);
const termsHtmlPath = new URL("terms/index.html", distDir);
const privacyMdPath = new URL("src/content/pages/privacy.md", repoRoot);
const waitlistPrivacyMdPath = new URL(
  "src/content/pages/waitlist-privacy.md",
  repoRoot,
);
const termsMdPath = new URL("src/content/pages/terms.md", repoRoot);

const homeMdPath = new URL("src/content/pages/home.md", repoRoot);

const SITE_DOMAIN = "https://leasemate.singletonsd.com";

function getTextBetween(haystack, startRegex, endRegex) {
  const start = haystack.match(startRegex);
  assert(start, `Could not find start marker: ${startRegex}`);
  const sliced = haystack.slice(start.index + start[0].length);
  const end = sliced.match(endRegex);
  assert(end, `Could not find end marker: ${endRegex}`);
  return end.index === undefined ? "" : sliced.slice(0, end.index);
}

const home = await readFile(homeMdPath, "utf8");
const homeFrontmatterDescription = getTextBetween(
  home,
  /description:\s*/i,
  /\nheadline:/i,
).trim();

assert.ok(
  homeFrontmatterDescription.length <= 160,
  `Home meta description should be ≤160 chars (got ${homeFrontmatterDescription.length})`,
);

if (!existsSync(fileURLToPath(indexHtmlPath))) {
  throw new Error(
    `Missing ${indexHtmlPath.pathname}. Run pnpm build before pnpm test:seo.`,
  );
}

const [
  indexHtml,
  notFoundHtml,
  robotsTxt,
  sitemapXml,
  contactHtml,
  waitlistHtml,
  rentCalculatorHtml,
  privacyHtml,
  waitlistPrivacyHtml,
  termsHtml,
  privacyMd,
  waitlistPrivacyMd,
  termsMd,
] = await Promise.all([
  readFile(indexHtmlPath, "utf8"),
  readFile(notFoundHtmlPath, "utf8"),
  readFile(robotsTxtPath, "utf8"),
  readFile(sitemapXmlPath, "utf8"),
  readFile(contactHtmlPath, "utf8"),
  readFile(waitlistHtmlPath, "utf8"),
  readFile(rentCalculatorHtmlPath, "utf8"),
  readFile(privacyHtmlPath, "utf8"),
  readFile(waitlistPrivacyHtmlPath, "utf8"),
  readFile(termsHtmlPath, "utf8"),
  readFile(privacyMdPath, "utf8"),
  readFile(waitlistPrivacyMdPath, "utf8"),
  readFile(termsMdPath, "utf8"),
]);

const previewBase =
  process.env.PREVIEW_BASE_PATH || detectPreviewBaseFromHtml(indexHtml);
const isPreview = isPreviewBase(previewBase);

function expectedRobots(productionValue) {
  return isPreview ? "noindex,nofollow" : productionValue;
}

const privacyDescription = getTextBetween(
  privacyMd,
  /description:\s*/i,
  /\nupdated:/i,
)
  .trim()
  .replace(/^["']|["']$/g, "");
const termsDescription = getTextBetween(
  termsMd,
  /description:\s*/i,
  /\nupdated:/i,
)
  .trim()
  .replace(/^["']|["']$/g, "");

testMetadata("basic <title> + description", () => {
  assert.match(indexHtml, /<title>[^<]*LeaseMate[^<]*<\/title>/i);
  assert.match(
    indexHtml,
    new RegExp(
      homeFrontmatterDescription.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    ),
  );
});

testMetadata("canonical + robots meta", () => {
  assert.match(
    indexHtml,
    new RegExp(
      `<link\\s+rel="canonical"\\s+href="${SITE_DOMAIN.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}/`,
      "i",
    ),
  );
  assert.doesNotMatch(
    indexHtml,
    /<link\s+rel="canonical"\s+href="[^"]*\/pr-preview\//i,
  );
  assert.match(
    indexHtml,
    new RegExp(
      `<meta name="robots" content="${expectedRobots("index,follow")}"\\s*/?>`,
      "i",
    ),
  );
});

testMetadata("404 is noindex", () => {
  assert.match(
    notFoundHtml,
    new RegExp(
      `<meta name="robots" content="${expectedRobots("noindex,follow")}"\\s*/?>`,
      "i",
    ),
  );
});

testMetadata(
  "the privacy policy is indexed, the draft terms are not, and both use frontmatter descriptions",
  () => {
    assert.match(
      privacyHtml,
      new RegExp(
        `<meta name="robots" content="${expectedRobots("index,follow")}"\\s*/?>`,
        "i",
      ),
    );
    assert.match(
      termsHtml,
      new RegExp(
        `<meta name="robots" content="${expectedRobots("noindex,follow")}"\\s*/?>`,
        "i",
      ),
    );
    const privacyMetaDescription = getNamedMetaContent(
      privacyHtml,
      "description",
    );
    const termsMetaDescription = getNamedMetaContent(termsHtml, "description");
    assert.ok(
      privacyMetaDescription,
      'privacy page is missing <meta name="description">',
    );
    assert.ok(
      termsMetaDescription,
      'terms page is missing <meta name="description">',
    );
    assert.equal(privacyMetaDescription, privacyDescription);
    assert.equal(termsMetaDescription, termsDescription);
    assert.doesNotMatch(privacyHtml, /<blockquote>/i);
    assert.doesNotMatch(privacyHtml, /legal review|PLACEHOLDER/i);
    assert.match(termsHtml, /<blockquote>/i);
    assert.match(termsHtml, /legal review/i);
    assert.match(termsHtml, /href="\/privacy"/);
    assert.match(termsHtml, /href="\/pricing"/);
  },
);

testMetadata(
  "waitlist privacy notice is indexed with title and description",
  () => {
    const waitlistPrivacyDescription = getTextBetween(
      waitlistPrivacyMd,
      /description:\s*/i,
      /\nupdated:/i,
    )
      .trim()
      .replace(/^["']|["']$/g, "");
    assert.match(
      waitlistPrivacyHtml,
      /<title>[^<]*LeaseMate Waitlist Privacy Notice[^<]*<\/title>/i,
    );
    const metaDescription = getNamedMetaContent(
      waitlistPrivacyHtml,
      "description",
    );
    assert.ok(
      metaDescription,
      'waitlist privacy page is missing <meta name="description">',
    );
    assert.equal(metaDescription, waitlistPrivacyDescription);
    assert.match(
      waitlistPrivacyHtml,
      new RegExp(
        `<meta name="robots" content="${expectedRobots("index,follow")}"\\s*/?>`,
        "i",
      ),
    );
    assert.doesNotMatch(waitlistPrivacyHtml, /DRAFT — not in force/i);
    assert.doesNotMatch(waitlistPrivacyHtml, /<blockquote>/i);
  },
);

testMetadata("Open Graph and Twitter cards reference production domain", () => {
  assert.match(indexHtml, /property="og:title" content="[^"]*LeaseMate/i);
  assert.match(
    indexHtml,
    new RegExp(`property="og:url" content="${SITE_DOMAIN}[^"]*"`, "i"),
  );
  assert.match(
    indexHtml,
    new RegExp(
      `property="og:image" content="${escapeRegExp(previewAbsoluteAsset("og-image.png", SITE_DOMAIN, previewBase))}"`,
      "i",
    ),
  );
  assert.ok(
    existsSync(fileURLToPath(ogImagePath)),
    "Missing dist/og-image.png",
  );
  assert.match(indexHtml, /name="twitter:card" content="summary_large_image"/i);
});

testMetadata("email lockup PNGs are published for Listmonk", () => {
  for (const rel of emailLockupRels) {
    assert.ok(
      existsSync(fileURLToPath(new URL(rel, distDir))),
      `Missing dist/${rel}`,
    );
  }
  assert.doesNotMatch(robotsTxt, /Disallow:\s*\/brand/i);
});

testMetadata(".nojekyll is present for GitHub Pages", () => {
  assert.ok(existsSync(fileURLToPath(nojekyllPath)), "Missing dist/.nojekyll");
});

testMetadata("structured data present", () => {
  const ldTypeIdx = indexHtml.indexOf('type="application/ld+json"');
  assert.ok(ldTypeIdx >= 0, "Missing application/ld+json script tag");
  const jsonStart = indexHtml.indexOf("{", ldTypeIdx);
  const scriptEnd = indexHtml.indexOf("</script>", jsonStart);
  const parsed = JSON.parse(indexHtml.slice(jsonStart, scriptEnd).trim());
  assert.equal(parsed["@context"], "https://schema.org");
  const website = parsed["@graph"].find((n) => n["@type"] === "WebSite");
  assert.equal(website.name, "LeaseMate");
});

testMetadata("favicons included", () => {
  const faviconSvg = escapeRegExp(withPreviewBase("/favicon.svg", previewBase));
  const faviconPng = escapeRegExp(
    withPreviewBase("/favicon-32.png", previewBase),
  );
  const appleTouch = escapeRegExp(
    withPreviewBase("/apple-touch-icon.png", previewBase),
  );
  assert.match(
    indexHtml,
    new RegExp(`rel="icon"[^>]+href="${faviconSvg}"`, "i"),
  );
  assert.match(
    indexHtml,
    new RegExp(`rel="icon"[^>]+href="${faviconPng}"`, "i"),
  );
  assert.match(
    indexHtml,
    new RegExp(`rel="apple-touch-icon"[^>]+href="${appleTouch}"`, "i"),
  );
});

testMetadata("contact and waitlist follow the lead-intake flag", () => {
  const contactHasForm = /data-contact-form=/.test(contactHtml);
  const waitlistHasForm = /data-waitlist-form=/.test(waitlistHtml);
  // pages.yml runs this step without the build env, so fall back to dist.
  const leadIntakeOn = envLeadIntakeSpecified
    ? envLeadIntakeOn
    : contactHasForm && waitlistHasForm;

  if (envLeadIntakeSpecified) {
    assert.equal(
      contactHasForm,
      envLeadIntakeOn,
      "contact page does not match PUBLIC_LEAD_INTAKE_ENABLED",
    );
    assert.equal(
      waitlistHasForm,
      envLeadIntakeOn,
      "waitlist page does not match PUBLIC_LEAD_INTAKE_ENABLED",
    );
  }

  if (leadIntakeOn) {
    assert.match(contactHtml, /data-contact-form=/);
    assert.doesNotMatch(contactHtml, /data-contact-opening-soon/);
    assert.match(waitlistHtml, /data-waitlist-form=/);
    assert.doesNotMatch(waitlistHtml, /data-waitlist-opening-soon/);
    assertTurnstileMarkup(contactHtml, "contact");
    assertTurnstileMarkup(waitlistHtml, "waitlist");
    return;
  }

  assert.match(contactHtml, /Contact form opening soon/i);
  assert.match(contactHtml, /data-contact-opening-soon/);
  assert.doesNotMatch(contactHtml, /data-contact-form=/);
  assert.match(waitlistHtml, /Waitlist opening soon/i);
  assert.match(waitlistHtml, /data-waitlist-opening-soon/);
  assert.doesNotMatch(waitlistHtml, /data-waitlist-form=/);
});

testMetadata("chatwoot widget follows PUBLIC_CHATWOOT_* build env", () => {
  const chatwoot = getChatwootConfig(
    process.env.PUBLIC_CHATWOOT_WEBSITE_TOKEN,
    process.env.PUBLIC_CHATWOOT_BASE_URL,
  );
  const hasLoader = /data-chatwoot-loader/.test(indexHtml);

  if (chatwoot) {
    assert.match(indexHtml, /data-chatwoot-loader/);
    assert.match(indexHtml, /data-chatwoot-website-token=/);
    assert.match(indexHtml, new RegExp(escapeRegExp(chatwoot.websiteToken)));
    assert.doesNotMatch(indexHtml, /[?&](email|name)=/i);
    return;
  }

  assert.equal(hasLoader, false);
  assert.doesNotMatch(indexHtml, /data-chatwoot-website-token=/);
});

testMetadata(
  "waitlist and rent calculator have unique titles and descriptions",
  () => {
    const waitlistTitle = waitlistHtml.match(/<title>([^<]*)<\/title>/i)?.[1];
    const calculatorTitle = rentCalculatorHtml.match(
      /<title>([^<]*)<\/title>/i,
    )?.[1];
    const indexTitle = indexHtml.match(/<title>([^<]*)<\/title>/i)?.[1];
    assert.ok(waitlistTitle, "waitlist is missing <title>");
    assert.ok(calculatorTitle, "rent calculator is missing <title>");
    assert.notEqual(waitlistTitle, indexTitle);
    assert.notEqual(calculatorTitle, indexTitle);
    assert.notEqual(waitlistTitle, calculatorTitle);
    assert.match(waitlistTitle, /waitlist/i);
    assert.match(calculatorTitle, /Rent calculator/i);

    const waitlistDescription = getNamedMetaContent(
      waitlistHtml,
      "description",
    );
    const calculatorDescription = getNamedMetaContent(
      rentCalculatorHtml,
      "description",
    );
    assert.ok(waitlistDescription, "waitlist is missing meta description");
    assert.ok(
      calculatorDescription,
      "rent calculator is missing meta description",
    );
    assert.notEqual(waitlistDescription, calculatorDescription);
    assert.doesNotMatch(waitlistDescription, /\$\d/);
    assert.doesNotMatch(calculatorDescription, /\$\d/);
    assert.match(
      waitlistHtml,
      /property="og:title" content="[^"]*waitlist[^"]*"/i,
    );
    assert.match(
      rentCalculatorHtml,
      /property="og:title" content="[^"]*Rent calculator[^"]*"/i,
    );
    assert.match(
      rentCalculatorHtml,
      /property="og:image" content="[^"]*og-image\.png"/i,
    );
  },
);

testMetadata("built pages have no contact email or mailto links", () => {
  const mailbox = /[A-Za-z0-9._%+-]+@leasemate\.singletonsd\.com/;
  assert.doesNotMatch(indexHtml, /mailto:/i);
  assert.doesNotMatch(contactHtml, /mailto:/i);
  assert.doesNotMatch(waitlistHtml, /mailto:/i);
  assert.doesNotMatch(indexHtml, mailbox);
  assert.doesNotMatch(contactHtml, mailbox);
  assert.doesNotMatch(waitlistHtml, mailbox);
  assert.doesNotMatch(indexHtml, /hello@/i);
  assert.doesNotMatch(contactHtml, /hello@/i);
  assert.doesNotMatch(waitlistHtml, /hello@/i);
});

testMetadata("sitemap lists primary public routes", () => {
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/<\/loc>/,
  );
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/contact\/<\/loc>/,
  );
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/waitlist\/<\/loc>/,
  );
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/waitlist-privacy\/<\/loc>/,
  );
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/features\/<\/loc>/,
  );
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/tools\/rent-calculator\/<\/loc>/,
  );
  assert.match(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/privacy\/<\/loc>/,
  );
  assert.doesNotMatch(
    sitemapXml,
    /<loc>https:\/\/leasemate\.singletonsd\.com\/terms\/<\/loc>/,
  );
  assert.doesNotMatch(sitemapXml, /\/admin\//i);
});

testMetadata("sitemap and robots reference production domain", () => {
  assert.match(robotsTxt, /User-agent:\s*\*/i);
  assert.match(robotsTxt, /Disallow:\s*\/admin\//i);
  assert.doesNotMatch(robotsTxt, /Disallow:\s*\/pr-preview\//i);
  assert.match(
    robotsTxt,
    /Sitemap:\s*https:\/\/leasemate\.singletonsd\.com\/sitemap\.xml/,
  );
});

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertTurnstileMarkup(html, pageLabel) {
  assert.match(
    html,
    /data-lead-turnstile=/,
    `${pageLabel} page is missing the Turnstile widget host`,
  );
  const turnstileSiteKey = (process.env.PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();
  if (turnstileSiteKey) {
    assert.match(
      html,
      new RegExp(
        `turnstileSiteKey&quot;:\\[0,&quot;${escapeRegExp(turnstileSiteKey)}&quot;\\]`,
      ),
      `${pageLabel} page is missing the Turnstile site key in island props`,
    );
    return;
  }
  assert.match(
    html,
    /turnstileSiteKey&quot;:\[0,&quot;[^&]+&quot;\]/,
    `${pageLabel} page is missing serialized Turnstile site-key markup`,
  );
}

function testMetadata(label, fn) {
  try {
    fn();
  } catch (err) {
    err.message = `${label} failed: ${err.message}`;
    throw err;
  }
}

console.log("SEO + metadata checks passed");
