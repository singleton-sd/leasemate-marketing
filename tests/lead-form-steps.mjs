/* eslint-disable no-undef */
/**
 * The steps of the waitlist and contact forms: helpers that walk through them,
 * and the checks that `lead-forms.mjs` runs on its lead-intake-on build.
 */
import assert from "node:assert/strict";

const LEADS_URL = "https://api.singletonsd.com/v1/leads";

export const FORM_STEPS = {
  waitlist: ["role", "headache", "email", "consent", "details"],
  contact: ["role", "message", "details"],
};

const ANSWERS = {
  waitlist: {
    role: "House owner",
    headache: "Chasing rent",
    email: "ada@example.com",
    consent: true,
    name: "Ada Lovelace",
  },
  contact: {
    role: "House owner",
    message: "A question about a lease.",
    name: "Ada Lovelace",
    company: "Example House",
    email: "ada@example.com",
    consent: true,
  },
};

const STEP_FIELDS = {
  waitlist: {
    role: ["role"],
    headache: ["headache"],
    email: ["email"],
    consent: ["consent", "marketing"],
    details: ["name", "company", "phone"],
  },
  contact: {
    role: ["role"],
    message: ["message"],
    details: ["name", "company", "email", "phone", "consent", "marketing"],
  },
};

export function formStep(page, form, step) {
  return page.locator(`[data-form-step="${form}-${step}"]`);
}

/**
 * For half a second after a step change, the form ignores a second press in the
 * same place. No visitor reads and answers a question faster; a script does.
 */
const AFTER_PRESS_MS = 550;

export async function pressNext(page, form) {
  await page.locator(`[data-${form}-form-next]:not([disabled])`).click();
  await page.waitForTimeout(AFTER_PRESS_MS);
}

export async function pressBack(page, form) {
  await page.locator(`[data-${form}-form-back]`).click();
  await page.waitForTimeout(AFTER_PRESS_MS);
}

/** Fills the fields of the step on screen. An answer of `null` leaves it empty. */
export async function answerStep(page, form, step, answers = {}) {
  const all = { ...ANSWERS[form], ...answers };
  await formStep(page, form, step).waitFor();
  for (const field of STEP_FIELDS[form][step]) {
    const value = all[field];
    if (value === undefined || value === null) continue;
    if (form === "waitlist" && ["role", "headache"].includes(field)) {
      await formStep(page, form, step)
        .getByLabel(value, { exact: true })
        .check();
    } else if (field === "role") {
      await page.locator("#contact-role").selectOption(value);
    } else if (typeof value === "boolean") {
      await page.locator(`#${form}-${field}`).setChecked(value);
    } else {
      await page.locator(`#${form}-${field}`).fill(value);
    }
  }
}

/** From the first step to `until` (the last one by default), without leaving it. */
export async function fillLeadForm(page, form, answers = {}, until) {
  const steps = FORM_STEPS[form];
  const end = until === undefined ? steps.length - 1 : steps.indexOf(until);
  // Before React runs, Next is disabled and an answer would be lost.
  await page.locator(`[data-${form}-form-next]:not([disabled])`).waitFor();
  for (const [index, step] of steps.slice(0, end + 1).entries()) {
    await answerStep(page, form, step, answers);
    if (index < end) await pressNext(page, form);
  }
}

/** From the last step back to `step`. */
export async function goBackTo(page, form, step) {
  const steps = FORM_STEPS[form];
  for (let index = steps.length - 1; index > steps.indexOf(step); index -= 1) {
    await pressBack(page, form);
  }
  await formStep(page, form, step).waitFor();
}

export async function submitLeadForm(page, form) {
  await page.locator(`[data-${form}-form-submit]:not([disabled])`).click();
}

async function openForm(
  browser,
  origin,
  form,
  { status = 202, ...options } = {},
) {
  const context = await browser.newContext(options);
  await context.route(/singletonsd\.com/, (route) => route.abort());
  await context.addInitScript(() => {
    window.turnstile = {
      render(_container, renderOptions) {
        queueMicrotask(() => renderOptions.callback("step-token"));
        return "widget-steps";
      },
      reset() {},
      remove() {},
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const posts = [];
  const answer = { status };
  await page.route(LEADS_URL, async (route) => {
    posts.push(route.request().postDataJSON());
    await route.fulfill({
      status: answer.status,
      contentType: "application/json",
      body: JSON.stringify(answer.status === 202 ? { id: "steps" } : {}),
    });
  });
  await page.goto(`${origin}/${form}/`, { waitUntil: "networkidle" });
  await page.locator(`[data-${form}-form-next]:not([disabled])`).waitFor();
  return { context, page, posts, answer };
}

async function assertOnQuestion(page, form, step, label = step) {
  await formStep(page, form, step).waitFor();
  assert.equal(
    await page.locator("[data-form-step]:visible").count(),
    1,
    `${form}: one step on screen at ${label}`,
  );
  const focused = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    step: document.activeElement?.closest("[data-form-step]")?.dataset.formStep,
    text: document.activeElement?.textContent,
  }));
  assert.equal(focused.tag, "LEGEND", `${form}: focus at ${label}`);
  assert.equal(focused.step, `${form}-${step}`);
  const position = FORM_STEPS[form].indexOf(step) + 1;
  assert.match(
    focused.text,
    new RegExp(`^Step ${position} of ${FORM_STEPS[form].length} `),
  );
}

/** A phone-sized visitor answers every step: one request with every answer. */
async function assertWaitlistSendsEverythingOnce(browser, origin, version) {
  const { context, page, posts } = await openForm(browser, origin, "waitlist", {
    viewport: { width: 375, height: 812 },
  });
  try {
    await fillLeadForm(page, "waitlist", {
      company: "Example House",
      phone: "+61 400 000 000",
    });
    assert.equal(posts.length, 0, "nothing is sent before the submit");
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      true,
      "no sideways scroll at 375 px",
    );
    await submitLeadForm(page, "waitlist");
    await page.locator("[data-waitlist-form-success]:not([hidden])").waitFor();
    assert.equal(posts.length, 1);
    const [sent] = posts;
    assert.equal(
      sent.message,
      "Who are you? House owner\nWhat is your biggest share-house headache? Chasing rent",
    );
    assert.equal(sent.email, "ada@example.com");
    assert.equal(sent.name, "Ada Lovelace");
    assert.equal(sent.company, "Example House");
    assert.equal(sent.phone, "+61 400 000 000");
    assert.equal(sent.consent, true);
    assert.equal(sent.consentTextVersion, version);
    assert.equal(sent.marketingOptIn, false);
    assert.equal(new URL(page.url()).search, "");
  } finally {
    await context.close();
  }
}

/** Like `assertDoubleClickOnNextDoesNotSend`, with taps that count as single. */
async function assertDoubleTapMovesOneStep(browser, origin) {
  const { context, page, posts } = await openForm(browser, origin, "waitlist", {
    viewport: { width: 820, height: 1180 },
  });
  const tapTwice = async (gap) => {
    const next = page.locator("[data-waitlist-form-next]");
    await next.scrollIntoViewIfNeeded();
    const box = await next.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(x, y, { clickCount: 1 });
    await page.waitForTimeout(gap);
    await page.mouse.click(x + 3, y + 3, { clickCount: 1 });
    await page.waitForTimeout(AFTER_PRESS_MS);
  };
  try {
    await tapTwice(80);
    await assertOnQuestion(page, "waitlist", "headache", "a double tap");
    await pressBack(page, "waitlist");
    // A quick press in another place is an answer, not a second tap.
    await page.locator("[data-waitlist-form-next]").click();
    await page.getByLabel("Chasing rent", { exact: true }).click();
    assert.equal(await page.getByLabel("Chasing rent").isChecked(), true);
    await pressBack(page, "waitlist");
    await fillLeadForm(page, "waitlist");
    const submit = page.locator("[data-waitlist-form-submit]:not([disabled])");
    for (const gap of [0, 30, 80, 150]) {
      await submit.waitFor();
      await pressBack(page, "waitlist");
      await tapTwice(gap);
      await assertOnQuestion(page, "waitlist", "details", `a gap of ${gap} ms`);
      assert.equal(posts.length, 0, `a double tap sends at ${gap} ms`);
    }
    // A slow second press: down within half a second, up after it.
    await submit.waitFor();
    await pressBack(page, "waitlist");
    const next = page.locator("[data-waitlist-form-next]");
    await next.scrollIntoViewIfNeeded();
    await next.click();
    await page.waitForTimeout(250);
    await page.mouse.down({ clickCount: 2 });
    await page.waitForTimeout(400);
    await page.mouse.up({ clickCount: 2 });
    await page.waitForTimeout(AFTER_PRESS_MS);
    assert.equal(posts.length, 0, "a slow double click sends");
  } finally {
    await context.close();
  }
}

/** With every answer and the bot-check token kept, Submit comes up under Next. */
async function assertDoubleClickOnNextDoesNotSend(browser, origin) {
  for (const form of Object.keys(FORM_STEPS)) {
    const { context, page, posts } = await openForm(browser, origin, form, {
      viewport: { width: 375, height: 812 },
    });
    try {
      await fillLeadForm(page, form);
      await page
        .locator(`[data-${form}-form-submit]:not([disabled])`)
        .waitFor();
      await pressBack(page, form);
      await page.locator(`[data-${form}-form-next]`).dblclick();
      await assertOnQuestion(page, form, FORM_STEPS[form].at(-1));
      await page.waitForTimeout(300);
      assert.equal(posts.length, 0, `${form}: a double click on Next sends`);
    } finally {
      await context.close();
    }
  }
}

/** The sticky header must not cover the question that gets the focus. */
async function assertQuestionIsNotCovered(browser, origin) {
  for (const width of [375, 1280]) {
    const { context, page } = await openForm(browser, origin, "waitlist", {
      viewport: { width, height: 812 },
      // No smooth scroll, which would still run when the next step is answered.
      reducedMotion: "reduce",
    });
    try {
      for (const step of FORM_STEPS.waitlist.slice(0, -1)) {
        await answerStep(page, "waitlist", step);
        // Scrolled so that the question is under the header.
        await formStep(page, "waitlist", step)
          .locator("legend")
          .evaluate((legend) => {
            window.scrollBy({
              top: legend.getBoundingClientRect().top - 5,
              behavior: "instant",
            });
            document.querySelector("[data-waitlist-form-next]").click();
          });
        await page.waitForFunction(
          (previous) => {
            const legend = document.activeElement;
            const current = legend?.closest("[data-form-step]");
            if (legend?.tagName !== "LEGEND") return false;
            if (current.dataset.formStep === `waitlist-${previous}`)
              return false;
            const header = document.querySelector(".site-header");
            const { top, bottom } = legend.getBoundingClientRect();
            return (
              top >= header.getBoundingClientRect().bottom &&
              bottom <= window.innerHeight
            );
          },
          step,
          { timeout: 5_000 },
        );
      }
    } finally {
      await context.close();
    }
  }
}

/** The privacy notice names only three things that a visitor must give. */
async function assertQuestionsCanBeSkipped(browser, origin) {
  const { context, page, posts } = await openForm(browser, origin, "waitlist");
  const next = page.locator("[data-waitlist-form-next]");
  try {
    assert.equal(await next.innerText(), "Skip");
    // The second click of a double click must not pass the next question.
    await next.dblclick();
    await assertOnQuestion(page, "waitlist", "headache");
    await page.getByLabel("Vacant rooms").check();
    assert.equal(await next.innerText(), "Next");
    await pressBack(page, "waitlist");
    await fillLeadForm(page, "waitlist", { role: null, headache: null });
    await submitLeadForm(page, "waitlist");
    await page.locator("[data-waitlist-form-success]:not([hidden])").waitFor();
    assert.equal(
      posts[0].message,
      "What is your biggest share-house headache? Vacant rooms",
    );

    await page.reload({ waitUntil: "networkidle" });
    await fillLeadForm(page, "waitlist", { role: null, headache: null });
    await submitLeadForm(page, "waitlist");
    await page.locator("[data-waitlist-form-success]:not([hidden])").waitFor();
    assert.equal("message" in posts[1], false);
  } finally {
    await context.close();
  }
}

/** Back and Next keep the answers and put the focus on the question. */
async function assertBackKeepsAnswers(browser, origin, form) {
  const { context, page, posts } = await openForm(browser, origin, form);
  const steps = FORM_STEPS[form];
  try {
    assert.equal(await page.locator(`[data-${form}-form-back]`).count(), 0);
    for (const step of steps.slice(0, -1)) {
      await answerStep(page, form, step, { marketing: true });
      await pressNext(page, form);
      await assertOnQuestion(page, form, steps[steps.indexOf(step) + 1]);
    }
    await answerStep(page, form, steps.at(-1), { marketing: true });
    for (const step of steps.slice(0, -1).reverse()) {
      await pressBack(page, form);
      await assertOnQuestion(page, form, step, `back at ${step}`);
    }
    if (form === "waitlist") {
      assert.equal(await page.getByLabel("House owner").isChecked(), true);
    } else {
      assert.equal(
        await page.locator("#contact-role").inputValue(),
        "House owner",
      );
    }
    for (const step of steps.slice(1)) {
      await pressNext(page, form);
      await assertOnQuestion(page, form, step, `again at ${step}`);
    }
    await submitLeadForm(page, form);
    await page.locator(`[data-${form}-form-success]:not([hidden])`).waitFor();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].name, "Ada Lovelace");
    assert.equal(posts[0].email, "ada@example.com");
    assert.equal(posts[0].marketingOptIn, true);
    assert.match(posts[0].message, /House owner/);
  } finally {
    await context.close();
  }
}

/**
 * Reading the privacy page that the consent box links to keeps the step and the
 * answers: Back from another page would start the form again.
 */
async function assertPrivacyLinkKeepsTheForm(browser, origin, form) {
  const { context, page, posts } = await openForm(browser, origin, form);
  const step = form === "waitlist" ? "consent" : "details";
  try {
    await fillLeadForm(page, form, {}, step);
    await formStep(page, form, step).waitFor();
    const links = formStep(page, form, step).locator('a[href*="privacy"]');
    assert.equal(await links.count(), form === "waitlist" ? 2 : 1);
    for (const link of await links.all()) {
      const opened = context.waitForEvent("page", { timeout: 5_000 });
      await link.click();
      const tab = await opened;
      await tab.waitForURL(/privacy/);
      await tab.close();
      const hint = await link.getAttribute("aria-describedby");
      assert.match(
        await page.locator(`#${hint}`).textContent(),
        /Opens in a new tab/,
      );
      assert.equal(await formStep(page, form, step).isVisible(), true);
    }
    for (const rest of FORM_STEPS[form].slice(FORM_STEPS[form].indexOf(step))) {
      await answerStep(page, form, rest);
      if (rest !== FORM_STEPS[form].at(-1)) await pressNext(page, form);
    }
    await submitLeadForm(page, form);
    await page.locator(`[data-${form}-form-success]:not([hidden])`).waitFor();
    assert.equal(posts.length, 1);
    assert.match(posts[0].message, /House owner/);
  } finally {
    await context.close();
  }
}

/** The whole waitlist with the keyboard alone. */
async function assertWaitlistByKeyboard(browser, origin) {
  const { context, page, posts } = await openForm(browser, origin, "waitlist");
  const press = async (...keys) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const focusedId = () => page.evaluate(() => document.activeElement?.id);
  try {
    await page.locator("#waitlist-role-1").focus();
    await press("Space", "ArrowDown", "Enter");
    await assertOnQuestion(page, "waitlist", "headache");
    await press("Tab", "Space", "Enter");
    await assertOnQuestion(page, "waitlist", "email");
    await press("Tab");
    assert.equal(await focusedId(), "waitlist-email");
    await page.keyboard.type("ada@example.com");
    await press("Enter");
    await assertOnQuestion(page, "waitlist", "consent");
    await press("Tab");
    assert.equal(await focusedId(), "waitlist-consent");
    await press("Space", "Enter");
    await assertOnQuestion(page, "waitlist", "details");
    await page.locator("[data-waitlist-form-submit]:not([disabled])").waitFor();
    await press("Tab");
    assert.equal(await focusedId(), "waitlist-name");
    await page.keyboard.type("Ada");
    await press("Enter");
    await page.locator("[data-waitlist-form-success]:not([hidden])").waitFor();
    assert.equal(posts.length, 1);
    assert.equal(
      posts[0].message,
      "Who are you? Head tenant\nWhat is your biggest share-house headache? Chasing rent",
    );
  } finally {
    await context.close();
  }
}

/** A wrong answer keeps the step open, is announced, and sends nothing. */
async function assertWrongAnswersStay(browser, origin) {
  const wrong = async (page, form, step, field, message) => {
    await pressNext(page, form);
    const error = page.locator(`#${form}-${field}-error`);
    await error.waitFor();
    assert.equal(await error.getAttribute("role"), "alert");
    assert.match(await error.innerText(), message);
    const input = page.locator(`#${form}-${field}`);
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(
      await input.getAttribute("aria-describedby"),
      `${form}-${field}-error`,
    );
    // The focus moves just after the error is on screen.
    await page.locator(`#${form}-${field}:focus`).waitFor({ timeout: 5_000 });
    assert.equal(await formStep(page, form, step).isVisible(), true);
  };
  const waitlist = await openForm(browser, origin, "waitlist");
  try {
    const { page, posts } = waitlist;
    await fillLeadForm(page, "waitlist", { email: "not-an-email" }, "email");
    await wrong(page, "waitlist", "email", "email", /email/i);
    await page.locator("#waitlist-email").fill("ada@example.com");
    assert.equal(await page.locator("#waitlist-email-error").count(), 0);
    await pressNext(page, "waitlist");
    await wrong(page, "waitlist", "consent", "consent", /Privacy Notice/);
    assert.equal(posts.length, 0);
  } finally {
    await waitlist.context.close();
  }
  const contact = await openForm(browser, origin, "contact");
  try {
    const { page, posts } = contact;
    await wrong(page, "contact", "role", "role", /Select an option/);
    await page.locator("#contact-role").selectOption("Other");
    await pressNext(page, "contact");
    await wrong(page, "contact", "message", "message", /Message is required/);
    assert.equal(posts.length, 0);
  } finally {
    await contact.context.close();
  }
}

/** The lead service is down: the answers stay, also after going Back. */
async function assertFailedSubmitKeepsAnswers(browser, origin, form) {
  const { context, page, posts, answer } = await openForm(
    browser,
    origin,
    form,
    { status: 503 },
  );
  const error = page.locator(`[data-${form}-form-error]`);
  try {
    await fillLeadForm(page, form);
    if (form === "contact") {
      // Enter on a checkbox keeps the focus in the fields during the request,
      // which once emptied the focused field.
      await page
        .locator("[data-contact-form-submit]:not([disabled])")
        .waitFor();
      await page.locator("#contact-consent").press("Enter");
    } else {
      await submitLeadForm(page, form);
    }
    await error.waitFor();
    await goBackTo(page, form, FORM_STEPS[form][0]);
    assert.equal(await error.isHidden(), true, "no old error on other steps");
    for (let i = 1; i < FORM_STEPS[form].length; i += 1) {
      await pressNext(page, form);
    }
    answer.status = 202;
    await submitLeadForm(page, form);
    await page.locator(`[data-${form}-form-success]:not([hidden])`).waitFor();
    assert.equal(posts.length, 2);
    // The same answers, submission id and bot-check token.
    assert.deepEqual(posts[1], posts[0]);
  } finally {
    await context.close();
  }
}

/** On a slow connection the visitor can answer before React runs. */
async function assertEarlyAnswerIsKept(browser, origin) {
  const { context, page, posts } = await openForm(browser, origin, "waitlist");
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  let release;
  const held = new Promise((resolve) => (release = resolve));
  try {
    await page.route(/\/_astro\/.*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    const answer = page.getByLabel("House owner", { exact: true });
    await answer.check();
    const next = page.locator("[data-waitlist-form-next]");
    assert.equal(await next.isDisabled(), true, "React runs already");
    release();
    await page.locator("[data-waitlist-form-next]:not([disabled])").waitFor();
    assert.equal(await answer.isChecked(), true, "the early answer is gone");
    assert.equal(await next.innerText(), "Next");
    await pressNext(page, "waitlist");
    for (const step of FORM_STEPS.waitlist.slice(1)) {
      await answerStep(page, "waitlist", step);
      if (step !== "details") await pressNext(page, "waitlist");
    }
    await submitLeadForm(page, "waitlist");
    await page.locator("[data-waitlist-form-success]:not([hidden])").waitFor();
    assert.equal(posts.length, 1);
    assert.match(posts[0].message, /House owner/);
    assert.deepEqual(pageErrors, []);
  } finally {
    release();
    await context.close();
  }
}

/**
 * After a visit to another page, Back must not show an answer that is not sent.
 * The browser puts answers back at a moment that differs, so this runs often.
 */
async function assertBackShowsNoOldAnswer(browser, origin) {
  const { context, page } = await openForm(browser, origin, "waitlist");
  try {
    for (let run = 0; run < 10; run += 1) {
      await page.goto(`${origin}/waitlist/`, { waitUntil: "networkidle" });
      await page.getByLabel("House owner", { exact: true }).check();
      await page.goto(`${origin}/privacy/`);
      await page.goBack({ waitUntil: "networkidle" });
      const next = page.locator("[data-waitlist-form-next]:not([disabled])");
      await next.waitFor();
      assert.equal(
        await page
          .locator('[data-waitlist-form] [type="radio"]:checked')
          .count(),
        0,
        `run ${run}: an old answer is on screen`,
      );
      assert.equal(await next.innerText(), "Skip");
    }
  } finally {
    await context.close();
  }
}

/** Without React, a press on Next would put the answers in the address. */
async function assertNextWaitsForReact(browser, origin) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    for (const form of Object.keys(FORM_STEPS)) {
      await page.goto(`${origin}/${form}/`);
      const next = page.locator(`[data-${form}-form-next]`);
      assert.equal(await next.isDisabled(), true, form);
      assert.equal(
        await page.locator("[data-form-step]:visible").count(),
        1,
        form,
      );
    }
  } finally {
    await context.close();
  }
}

/** `version` is the waitlist consent version that the request must have. */
export async function assertLeadFormSteps(browser, origin, version) {
  await assertWaitlistSendsEverythingOnce(browser, origin, version);
  await assertDoubleClickOnNextDoesNotSend(browser, origin);
  await assertDoubleTapMovesOneStep(browser, origin);
  await assertQuestionIsNotCovered(browser, origin);
  await assertQuestionsCanBeSkipped(browser, origin);
  await assertBackKeepsAnswers(browser, origin, "waitlist");
  await assertBackKeepsAnswers(browser, origin, "contact");
  await assertPrivacyLinkKeepsTheForm(browser, origin, "waitlist");
  await assertPrivacyLinkKeepsTheForm(browser, origin, "contact");
  await assertWaitlistByKeyboard(browser, origin);
  await assertWrongAnswersStay(browser, origin);
  await assertFailedSubmitKeepsAnswers(browser, origin, "waitlist");
  await assertFailedSubmitKeepsAnswers(browser, origin, "contact");
  await assertNextWaitsForReact(browser, origin);
  await assertEarlyAnswerIsKept(browser, origin);
  await assertBackShowsNoOldAnswer(browser, origin);
}
