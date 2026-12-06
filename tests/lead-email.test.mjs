import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const root = new URL("../", import.meta.url);

const { isSafeEmail, jobKitEmailSchema, leadEmailFieldSchema } = await import(
  pathToFileURL(new URL("src/lib/lead-email.ts", root).pathname).href
);
const { contactFormSchema } = await import(
  pathToFileURL(new URL("src/lib/contact-form-schema.ts", root).pathname).href
);
const { waitlistFormSchema } = await import(
  pathToFileURL(new URL("src/lib/waitlist-form-schema.ts", root).pathname).href
);

/** job-kit `src/leads/lead-schema.ts` email rule. */
const jobKitLeadEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

function contactEmail(email) {
  return contactFormSchema.shape.email.safeParse(email).success;
}

function waitlistEmail(email) {
  return waitlistFormSchema.shape.email.safeParse(email).success;
}

test("client email rule matches job-kit z.email() for accepted addresses", () => {
  for (const email of [
    "ada@example.com",
    "Ada@Example.COM",
    "user+tag@example.com",
    "user.name@example.com",
  ]) {
    assert.equal(jobKitLeadEmail.safeParse(email).success, true, email);
    assert.equal(jobKitEmailSchema.safeParse(email).success, true, email);
    assert.equal(isSafeEmail(email), true, email);
    assert.equal(leadEmailFieldSchema.safeParse(email).success, true, email);
    assert.equal(contactEmail(email), true, email);
    assert.equal(waitlistEmail(email), true, email);
  }
});

test("form email field normalizes input and enforces the 254-character limit", () => {
  const trimmed = leadEmailFieldSchema.safeParse("  Ada@Example.COM  ");
  assert.equal(trimmed.success, true);
  if (trimmed.success) assert.equal(trimmed.data, "ada@example.com");

  const blank = leadEmailFieldSchema.safeParse("   ");
  assert.equal(blank.success, false);
  if (!blank.success) {
    assert.match(blank.error.issues[0]?.message ?? "", /Email is required/);
  }

  const atLimit = `${"a".repeat(242)}@example.com`;
  const overLimit = `${"a".repeat(243)}@example.com`;
  assert.equal(atLimit.length, 254);
  assert.equal(overLimit.length, 255);
  assert.equal(leadEmailFieldSchema.safeParse(atLimit).success, true);
  assert.equal(jobKitLeadEmail.safeParse(atLimit).success, true);
  assert.equal(leadEmailFieldSchema.safeParse(overLimit).success, false);
  assert.equal(jobKitLeadEmail.safeParse(overLimit).success, false);
});

test("client rejects addresses job-kit rejects that the old regex accepted", () => {
  for (const email of [
    "user@example..com",
    "user@.example.com",
    "user@example.com.",
    "user@-example.com",
    "user@exa_mple.com",
    "a@b.c",
    "user@127.0.0.1",
  ]) {
    assert.equal(jobKitLeadEmail.safeParse(email).success, false, email);
    assert.equal(isSafeEmail(email), false, email);
    assert.equal(contactEmail(email), false, email);
    assert.equal(waitlistEmail(email), false, email);
  }
});
