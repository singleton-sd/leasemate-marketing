/* eslint-disable no-undef */
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { formStepPayload, trackFormStep } from "../src/lib/form-step-event.ts";
import { waitlistAnswersMessage } from "../src/lib/waitlist-answers.ts";
import { waitlistFormSchema } from "../src/lib/waitlist-form-schema.ts";

const PAGE = "https://leasemate.singletonsd.com/contact/";

afterEach(() => {
  mock.timers.reset();
  delete globalThis.window;
});

test("the first two answers go in the message, and a skipped one is left out", () => {
  assert.equal(
    waitlistAnswersMessage({ role: "Renter", headache: "Bond disputes" }),
    "Who are you? Renter\nWhat is your biggest share-house headache? Bond disputes",
  );
  assert.equal(
    waitlistAnswersMessage({ role: "Renter", headache: "" }),
    "Who are you? Renter",
  );
  assert.equal(waitlistAnswersMessage({ role: null, headache: "" }), undefined);
});

test("the waitlist needs a name, email and consent, and nothing else", () => {
  const values = {
    role: "",
    headache: null,
    name: "Ada",
    email: "ada@example.com",
    company: "",
    phone: "",
    consent: true,
    marketingOptIn: false,
    website: "",
  };
  assert.equal(waitlistFormSchema.safeParse(values).success, true);
  for (const wrong of [
    { name: "" },
    { email: "" },
    { consent: false },
    { role: "Landlord" },
    { phone: "1".repeat(41) },
  ]) {
    assert.equal(
      waitlistFormSchema.safeParse({ ...values, ...wrong }).success,
      false,
      JSON.stringify(wrong),
    );
  }
});

test("a step event has the form and the step, and no answer from the address", () => {
  globalThis.window = { location: { href: PAGE } };
  const payload = formStepPayload(
    {
      website: "site",
      url: `${PAGE}?role=owner&utm_source=x`,
      referrer: `${PAGE}?role=agent`,
    },
    "form_step_seen",
    { form: "contact", step: "message", answer: "never sent" },
  );
  assert.deepEqual(payload, {
    website: "site",
    url: `${PAGE}?utm_source=x`,
    referrer: PAGE,
    name: "form_step_seen",
    data: { form: "contact", step: "message" },
  });
});

test("step events wait for the tracker, in order", () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  globalThis.window = { location: { href: PAGE } };
  trackFormStep("form_step_seen", { form: "contact", step: "role" });
  trackFormStep("form_step_completed", { form: "contact", step: "role" });
  const sent = [];
  window.umami = { track: (build) => sent.push(build({ url: PAGE }).name) };
  mock.timers.tick(250);
  assert.deepEqual(sent, ["form_step_seen", "form_step_completed"]);
  mock.timers.tick(5_000);
  assert.equal(sent.length, 2);
});

test("without a tracker the events are dropped, and a broken one is harmless", () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  globalThis.window = { location: { href: PAGE } };
  const sent = [];
  trackFormStep("form_step_seen", { form: "contact", step: "role" });
  mock.timers.tick(16_000);
  window.umami = { track: (build) => sent.push(build({}).data.step) };
  trackFormStep("form_step_seen", { form: "contact", step: "message" });
  assert.deepEqual(sent, ["message"]);
  window.umami = {
    track() {
      throw new Error("blocked");
    },
  };
  trackFormStep("form_step_seen", { form: "contact", step: "details" });
});
