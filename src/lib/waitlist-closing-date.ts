/** Empty or whitespace-only values collapse the closing-date announcement slot. */
export function waitlistClosingDateAnnouncement(
  value: string | undefined,
): string {
  return (value ?? "").trim();
}
