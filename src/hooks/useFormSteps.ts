import { useCallback, useEffect, useRef, useState } from "react";
import {
  FORM_STEP_COMPLETED_EVENT,
  FORM_STEP_SEEN_EVENT,
  trackFormStep,
  type FormStepEventName,
} from "../lib/form-step-event";

export type FormStepDefinition = {
  /** Sent to Umami with the form name. Never put an answer here. */
  name: string;
  /** The fields checked before the visitor can go on. */
  fields: readonly string[];
};

/** The longest time between the clicks of a double click, in most systems. */
const DOUBLE_CLICK_MS = 500;
/** How far apart, in pixels, the two taps of a double tap can be. */
const DOUBLE_CLICK_PX = 30;

/**
 * Shows the steps of a form one at a time, moves the focus to the question of
 * each new step, and counts each step once per page load.
 */
export function useFormSteps<Step extends FormStepDefinition>(
  form: string,
  steps: readonly Step[],
) {
  const [index, setIndex] = useState(0);
  // Before React runs, a press on Next would send the form as a page load, with
  // the answers in the address.
  const [ready, setReady] = useState(false);
  const questionRef = useRef<HTMLLegendElement>(null);
  const moveFocus = useRef(false);
  const changedAt = useRef(-Infinity);
  const counted = useRef(new Set<string>());

  const count = useCallback(
    (event: FormStepEventName, step: string) => {
      const key = `${event}:${step}`;
      if (counted.current.has(key)) return;
      counted.current.add(key);
      trackFormStep(event, { form, step });
    },
    [form],
  );

  const name = steps[index].name;

  useEffect(() => setReady(true), []);

  useEffect(() => {
    count(FORM_STEP_SEEN_EVENT, name);
    if (!moveFocus.current) return;
    moveFocus.current = false;
    // The focus alone can leave the question under the sticky header.
    questionRef.current?.focus({ preventScroll: true });
    questionRef.current?.scrollIntoView({ block: "nearest" });
  }, [count, name]);

  // The second click of a double click on Next lands on the new step. It would
  // send the form, tick a box or take the focus away from the question. It is
  // known by its place and time: `detail` may stay 1 for the taps of a phone.
  useEffect(() => {
    // Where the press was that changed the step. None for the keyboard.
    let press: { x: number; y: number } | null = null;
    let ignoredPress = false;
    const ignore = (event: MouseEvent) => {
      const byPointer = event.detail > 0;
      // A slow second press can be released after the time is over.
      const released = event.type === "click" && byPointer && ignoredPress;
      if (byPointer) ignoredPress = false;
      if (released) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (performance.now() - changedAt.current > DOUBLE_CLICK_MS) {
        press = byPointer ? { x: event.clientX, y: event.clientY } : null;
        return;
      }
      if (!byPointer || press === null) return;
      const distance = Math.hypot(
        event.clientX - press.x,
        event.clientY - press.y,
      );
      if (distance > DOUBLE_CLICK_PX) return;
      ignoredPress = event.type === "mousedown";
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("mousedown", ignore, true);
    window.addEventListener("click", ignore, true);
    return () => {
      window.removeEventListener("mousedown", ignore, true);
      window.removeEventListener("click", ignore, true);
    };
  }, []);

  return {
    index,
    step: steps[index],
    ready,
    isLast: index === steps.length - 1,
    questionRef,
    /** `focusQuestion: false` when the caller puts the focus on a field. */
    goTo(next: number, { focusQuestion = true } = {}) {
      moveFocus.current = focusQuestion && next !== index;
      changedAt.current = performance.now();
      setIndex(next);
    },
    complete() {
      count(FORM_STEP_COMPLETED_EVENT, name);
    },
  };
}
