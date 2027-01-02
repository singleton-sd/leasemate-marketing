import { z } from "zod";
import {
  LEAD_COMPANY_MAX,
  LEAD_NAME_MAX,
  LEAD_PHONE_MAX,
  LEAD_WEBSITE_MAX,
} from "./lead-intake.ts";
import { leadEmailFieldSchema, SAFE_EMAIL_MAX } from "./lead-email.ts";
import {
  WAITLIST_HEADACHE_OPTIONS,
  WAITLIST_ROLE_OPTIONS,
} from "./waitlist-answers.ts";

export const SAFE_NAME_MAX = LEAD_NAME_MAX;
export { SAFE_EMAIL_MAX };
export const SAFE_COMPANY_MAX = LEAD_COMPANY_MAX;
export const SAFE_PHONE_MAX = LEAD_PHONE_MAX;
export const SAFE_WEBSITE_MAX = LEAD_WEBSITE_MAX;

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

const optionalPlainText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters.`)
    .refine(
      (value) => !CONTROL_CHARS_RE.test(value),
      `${label} contains invalid characters.`,
    );

/** A question that the visitor may skip: "" or null without an answer. */
const optionalChoice = <const Options extends readonly string[]>(
  options: Options,
) => z.enum(options).or(z.literal("")).nullable();

export const waitlistFormSchema = z.object({
  role: optionalChoice(WAITLIST_ROLE_OPTIONS),
  headache: optionalChoice(WAITLIST_HEADACHE_OPTIONS),
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(SAFE_NAME_MAX, `Name must be at most ${SAFE_NAME_MAX} characters.`)
    .refine(
      (value) => !CONTROL_CHARS_RE.test(value),
      "Name contains invalid characters.",
    ),
  email: leadEmailFieldSchema,
  company: optionalPlainText(SAFE_COMPANY_MAX, "Organisation"),
  phone: optionalPlainText(SAFE_PHONE_MAX, "Phone"),
  consent: z.literal(true, {
    error:
      "Please confirm you have read the LeaseMate Waitlist Privacy Notice.",
  }),
  marketingOptIn: z.boolean(),
  website: optionalPlainText(SAFE_WEBSITE_MAX, "Website"),
});

export type WaitlistFormValues = z.infer<typeof waitlistFormSchema>;

export type WaitlistFormDefaultValues = Omit<WaitlistFormValues, "consent"> & {
  consent: boolean;
};
