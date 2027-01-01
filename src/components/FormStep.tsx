import type { MouseEvent, ReactNode, RefObject } from "react";

type FormStepProps = {
  form: string;
  name: string;
  position: number;
  total: number;
  /** The step on screen. The others keep their fields, but nobody can reach them. */
  current: number;
  question: string;
  questionRef: RefObject<HTMLLegendElement | null>;
  children: ReactNode;
};

/** One question of a form. Only the current step is on screen. */
export function FormStep({
  form,
  name,
  position,
  total,
  current,
  question,
  questionRef,
  children,
}: FormStepProps) {
  const active = position === current;
  return (
    <fieldset
      className="form-step"
      hidden={!active}
      data-form-step={`${form}-${name}`}
    >
      <legend
        className="form-step__question"
        ref={active ? questionRef : undefined}
        tabIndex={-1}
      >
        <span className="form-step__progress">
          Step {position + 1} of {total}
        </span>{" "}
        <span>{question}</span>
      </legend>
      <div className="form-step__bar" aria-hidden="true">
        <span style={{ width: `${((position + 1) / total) * 100}%` }} />
      </div>
      {children}
    </fieldset>
  );
}

/**
 * The second click of a double click, when it comes before the next step is on
 * screen. `useFormSteps` ignores one that comes after.
 */
function ignoreSecondClick(event: MouseEvent<HTMLButtonElement>) {
  if (event.detail > 1) event.preventDefault();
}

type FormStepButtonsProps = {
  form: string;
  isFirst: boolean;
  isLast: boolean;
  ready: boolean;
  nextLabel?: string;
  submitLabel: string;
  submitting: boolean;
  canSubmit: boolean;
  onBack: () => void;
};

export function FormStepButtons({
  form,
  isFirst,
  isLast,
  ready,
  nextLabel = "Next",
  submitLabel,
  submitting,
  canSubmit,
  onBack,
}: FormStepButtonsProps) {
  return (
    <div className="form-step__buttons">
      {isFirst ? null : (
        <button
          className="button-link button-link--secondary"
          type="button"
          disabled={submitting}
          onClick={onBack}
          {...{ [`data-${form}-form-back`]: "" }}
        >
          Back
        </button>
      )}
      {isLast ? (
        <button
          key="submit"
          className="button-link button-link--primary"
          type="submit"
          disabled={!canSubmit}
          {...{ [`data-${form}-form-submit`]: "" }}
        >
          {submitting ? "Sending…" : submitLabel}
        </button>
      ) : (
        <button
          key="next"
          className="button-link button-link--primary"
          type="submit"
          disabled={!ready}
          onMouseDown={ignoreSecondClick}
          onClick={ignoreSecondClick}
          {...{ [`data-${form}-form-next`]: "" }}
        >
          {nextLabel}
        </button>
      )}
    </div>
  );
}
