import { z } from "zod";
import { LEAD_EMAIL_MAX } from "./lead-intake.ts";

export const SAFE_EMAIL_MAX = LEAD_EMAIL_MAX;

/**
 * Same pipeline as job-kit `src/leads/lead-schema.ts`:
 * `z.string().trim().toLowerCase().pipe(z.email().max(254))`.
 */
export const jobKitEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(SAFE_EMAIL_MAX));

/** Form field: required, then the job-kit email rule. */
export const leadEmailFieldSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .toLowerCase()
  .pipe(
    z
      .email("Enter a valid email address.")
      .max(
        SAFE_EMAIL_MAX,
        `Email must be at most ${SAFE_EMAIL_MAX} characters.`,
      ),
  );

export function isSafeEmail(raw: string): boolean {
  return jobKitEmailSchema.safeParse(raw).success;
}
