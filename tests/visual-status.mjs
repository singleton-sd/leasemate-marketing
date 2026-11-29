/**
 * Visual comparison outcome for one viewport capture.
 * A capture is `new` only when the baseline was not compared or could not be
 * produced. Pixel differences against a successful baseline stay `changed`.
 *
 * @param {{
 *   compared: boolean;
 *   baseOk: boolean;
 *   baseMissing: boolean;
 *   mismatched: number;
 * }} input
 * @returns {"new" | "changed" | "unchanged"}
 */
export function visualCaptureStatus({
  compared,
  baseOk,
  baseMissing,
  mismatched,
}) {
  if (!compared || !baseOk || baseMissing) {
    return "new";
  }
  if (mismatched > 0) {
    return "changed";
  }
  return "unchanged";
}
