/**
 * Umami events for the steps of the waitlist and contact forms. They hold the
 * form and the step name only, never an answer.
 */

export const FORM_STEP_SEEN_EVENT = "form_step_seen";
export const FORM_STEP_COMPLETED_EVENT = "form_step_completed";

export type FormStepEventName =
  typeof FORM_STEP_SEEN_EVENT | typeof FORM_STEP_COMPLETED_EVENT;

export type FormStepEventData = { form: string; step: string };

type UmamiPayload = Record<string, unknown>;
type UmamiTrack = (build: (payload: UmamiPayload) => UmamiPayload) => void;

const TRACKER_POLL_MS = 250;
const TRACKER_WAIT_MS = 15_000;

/** The contact form keeps this answer in the page address. */
const ANSWER_QUERY_PARAM = "role";

function withoutAnswer(value: unknown): unknown {
  if (typeof value !== "string" || value === "") return value;
  try {
    const url = new URL(value, window.location.href);
    if (!url.searchParams.has(ANSWER_QUERY_PARAM)) return value;
    url.searchParams.delete(ANSWER_QUERY_PARAM);
    return url.href;
  } catch {
    return value;
  }
}

/** Umami adds the page address to every event, so the answer is taken out of it. */
export function formStepPayload(
  payload: UmamiPayload,
  name: FormStepEventName,
  data: FormStepEventData,
): UmamiPayload {
  return {
    ...payload,
    url: withoutAnswer(payload.url),
    referrer: withoutAnswer(payload.referrer),
    name,
    data: { form: data.form, step: data.step },
  };
}

type QueuedEvent = { name: FormStepEventName; data: FormStepEventData };

const queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setInterval> | undefined;
let deadline = 0;

function umamiTrack(): UmamiTrack | undefined {
  const track = (window as { umami?: { track?: unknown } }).umami?.track;
  return typeof track === "function" ? (track as UmamiTrack) : undefined;
}

function flush(): void {
  const track = umamiTrack();
  if (track) {
    for (const { name, data } of queue.splice(0)) {
      try {
        track((payload) => formStepPayload(payload, name, data));
      } catch {
        // Counting a step must never break the form.
      }
    }
  } else if (Date.now() < deadline) {
    return;
  }
  // No tracker on this page, or a blocker stopped it.
  queue.length = 0;
  clearInterval(timer);
  timer = undefined;
}

/**
 * The first step is seen before the tracker script has loaded, so events wait
 * for it, in order.
 */
export function trackFormStep(
  name: FormStepEventName,
  data: FormStepEventData,
): void {
  if (typeof window === "undefined") return;
  queue.push({ name, data });
  if (timer === undefined) {
    deadline = Date.now() + TRACKER_WAIT_MS;
    timer = setInterval(flush, TRACKER_POLL_MS);
  }
  flush();
}
