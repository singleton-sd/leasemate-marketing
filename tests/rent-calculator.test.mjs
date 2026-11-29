import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

const {
  CAV_RENT_CALCULATOR_URL,
  CAV_WORKING_LINE,
  convertRent,
  formatAud,
  parseRentAmount,
  roundToCent,
} = await import(
  pathToFileURL(new URL("src/lib/rent-calculator.ts", root).pathname).href
);

test("weekly $450.00 pins the signed-off CAV worked example", () => {
  const result = convertRent(450, "weekly");
  assert.equal(result.dailyRounded, 64.29);
  assert.equal(result.weekly, 450);
  assert.equal(result.fortnightly, 900);
  assert.equal(result.monthly, 1955.36);
  assert.equal(result.yearly, 23464.29);
  assert.equal(formatAud(result.monthly), "$1,955.36");
  assert.equal(formatAud(result.yearly), "$23,464.29");
});

test("fortnightly, monthly and yearly invert the same daily method", () => {
  const fromFortnightly = convertRent(900, "fortnightly");
  assert.equal(fromFortnightly.weekly, 450);
  assert.equal(fromFortnightly.fortnightly, 900);
  assert.equal(fromFortnightly.monthly, 1955.36);
  assert.equal(fromFortnightly.yearly, 23464.29);

  const monthly = convertRent(1200, "monthly");
  const daily = (1200 * 12) / 365;
  assert.equal(monthly.weekly, roundToCent(daily * 7));
  assert.equal(monthly.fortnightly, roundToCent(daily * 14));
  assert.equal(monthly.monthly, 1200);
  assert.equal(monthly.yearly, roundToCent(daily * 365));

  const yearly = convertRent(3650, "yearly");
  const yearlyDaily = 3650 / 365;
  assert.equal(yearly.weekly, roundToCent(yearlyDaily * 7));
  assert.equal(yearly.fortnightly, roundToCent(yearlyDaily * 14));
  assert.equal(yearly.monthly, roundToCent((yearlyDaily * 365) / 12));
  assert.equal(yearly.yearly, 3650);
});

test("$100,000.00 is accepted and 100000.01 and 100001 are over cap", () => {
  assert.deepEqual(parseRentAmount("100000"), {
    status: "ok",
    amount: 100000,
  });
  assert.deepEqual(parseRentAmount("100000.00"), {
    status: "ok",
    amount: 100000,
  });
  assert.equal(parseRentAmount("100000.01").status, "over-cap");
  assert.equal(parseRentAmount("100001").status, "over-cap");
});

test("empty, non-numeric and negative amounts are not accepted", () => {
  assert.equal(parseRentAmount("").status, "empty");
  assert.equal(parseRentAmount("   ").status, "empty");
  assert.equal(parseRentAmount("abc").status, "invalid");
  assert.equal(parseRentAmount("-1").status, "invalid");
  assert.equal(parseRentAmount("450.123").status, "invalid");
  assert.equal(parseRentAmount("$450").status, "invalid");
});

test("exact half-cents round half-up independently", () => {
  assert.equal(roundToCent(0.005), 0.01);
  assert.equal(roundToCent(1.015), 1.02);
  assert.equal(roundToCent(2.225), 2.23);
});

test("fortnightly yearly half-cent ties round up from the exact daily rate", () => {
  const underTie = convertRent(99999.13, "fortnightly");
  assert.equal(formatAud(underTie.yearly), "$2,607,120.18");
  const aboveTie = convertRent(99999.27, "fortnightly");
  assert.equal(formatAud(aboveTie.yearly), "$2,607,123.83");
});

test("converted results may exceed the $100,000 typed-amount cap", () => {
  const result = convertRent(2000, "weekly");
  assert.ok(result.yearly > 100000);
  assert.equal(formatAud(result.yearly), "$104,285.71");
});

test("calculator page is browser-only and does not send rent values", async () => {
  const page = await readFile(
    new URL("src/pages/tools/rent-calculator.astro", root),
    "utf8",
  );
  const island = await readFile(
    new URL("src/components/RentCalculatorIsland.tsx", root),
    "utf8",
  );
  const lib = await readFile(
    new URL("src/lib/rent-calculator.ts", root),
    "utf8",
  );

  assert.match(
    page,
    /import BaseLayout from ["']\.\.\/\.\.\/layouts\/BaseLayout\.astro["']/,
  );
  assert.match(page, /Rent calculator/);
  assert.match(page, /<noscript>/);
  assert.match(page, /still collects nothing/);
  assert.match(page, /Join the waitlist/);
  assert.match(page, /\/waitlist/);
  assert.doesNotMatch(page, /\$450|\$1,955/);
  assert.match(island, /trackEvent\("rent_calc_used"\)/);
  assert.doesNotMatch(island, /trackEvent\("[^"]+",\s*\{/);
  assert.doesNotMatch(island, /submitLead/);
  assert.doesNotMatch(island, /utm_/);
  assert.match(island, /aria-live="polite"/);
  assert.match(island, /aria-invalid=\{overCap \? "true" : undefined\}/);
  assert.ok(lib.includes(CAV_WORKING_LINE));
  assert.ok(lib.includes(CAV_RENT_CALCULATOR_URL));
  assert.match(island, /Consumer Affairs Victoria rent calculator/);
});
