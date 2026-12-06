import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("honeypot HTML name is not an autofill token and JSON key stays website", async () => {
  const fields = await readFile(
    new URL("src/components/LeadFormFields.tsx", root),
    "utf8",
  );
  const contact = await readFile(
    new URL("src/components/ContactFormIsland.tsx", root),
    "utf8",
  );
  const waitlist = await readFile(
    new URL("src/components/WaitlistFormIsland.tsx", root),
    "utf8",
  );

  assert.match(fields, /export const HONEYPOT_INPUT_NAME = "lm_hp_trap"/);
  assert.match(fields, /export const HONEYPOT_JSON_KEY = "website"/);
  assert.match(fields, /name: HONEYPOT_JSON_KEY/);
  assert.match(
    fields,
    /export const HONEYPOT_AUTOFILL_TOKENS = \[[\s\S]*"website"[\s\S]*\] as const/,
  );
  assert.doesNotMatch(
    fields,
    /HONEYPOT_AUTOFILL_TOKENS = \[[\s\S]*"lm_hp_trap"/,
  );
  assert.match(fields, /name=\{HONEYPOT_INPUT_NAME\}/);
  assert.match(fields, /autoComplete="off"/);
  assert.match(fields, /tabIndex=\{-1\}/);
  assert.doesNotMatch(fields, /name="website"/);

  assert.match(contact, /register\("website"\)/);
  assert.match(waitlist, /register\("website"\)/);
  assert.match(contact, /id="contact-hp-trap"/);
  assert.match(waitlist, /id="waitlist-hp-trap"/);
  assert.match(contact, /website: values\.website/);
  assert.match(waitlist, /website \? \{ website \}/);
});
