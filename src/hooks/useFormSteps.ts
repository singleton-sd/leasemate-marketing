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
    questionRef.current?.focus();
  }, [count, name]);

  return {
    index,
    step: steps[index],
    ready,
    isLast: index === steps.length - 1,
    questionRef,
    /** `focusQuestion: false` when the caller puts the focus on a field. */
    goTo(next: number, { focusQuestion = true } = {}) {
      moveFocus.current = focusQuestion && next !== index;
      setIndex(next);
    },
    complete() {
      count(FORM_STEP_COMPLETED_EVENT, name);
    },
  };
}
