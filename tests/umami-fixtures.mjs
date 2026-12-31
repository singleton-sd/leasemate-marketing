/**
 * Public Umami website id for LeaseMate marketing, the same as in production.
 * If `PUBLIC_UMAMI_WEBSITE_ID` changes in App Configuration, change it here and in
 * docs/deployment.md too: `pages.yml` does not deploy a build with another id.
 */
export const TEST_UMAMI_WEBSITE_ID = "728cb391-3289-40bc-b3f0-6230ecc412b5";
export const UMAMI_SCRIPT_SRC = "https://analytics.singletonsd.com/script.js";
export const UMAMI_DOMAINS = "leasemate.singletonsd.com";
/**
 * Byte-for-byte copy of UMAMI_SCRIPT_SRC, so the tests that gate a deploy do not
 * need the analytics host. `umami-drift.yml` compares it with the live script.
 */
export const UMAMI_SCRIPT_FIXTURE = new URL(
  "./fixtures/umami-script.txt",
  import.meta.url,
);
