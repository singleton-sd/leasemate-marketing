/** The first two waitlist questions. The privacy notice quotes them. */

export const WAITLIST_ROLE_QUESTION = "Who are you?";
export const WAITLIST_HEADACHE_QUESTION =
  "What is your biggest share-house headache?";

export const WAITLIST_ROLE_OPTIONS = [
  "House owner",
  "Head tenant",
  "Renter",
  "Property manager",
] as const;

export const WAITLIST_HEADACHE_OPTIONS = [
  "Chasing rent",
  "Bond disputes",
  "No written agreement",
  "Vacant rooms",
] as const;

/**
 * The lead service has no field for these answers, so they go in `message`, as
 * the contact form does with "I am a…". A skipped question is left out.
 */
export function waitlistAnswersMessage(answers: {
  role?: string | null;
  headache?: string | null;
}): string | undefined {
  const lines = [
    answers.role ? `${WAITLIST_ROLE_QUESTION} ${answers.role}` : "",
    answers.headache ? `${WAITLIST_HEADACHE_QUESTION} ${answers.headache}` : "",
  ].filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : undefined;
}
