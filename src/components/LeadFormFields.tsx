import type { ChangeEvent, FocusEvent, ReactNode } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";

export function fieldErrorId(fieldId: string): string {
  return `${fieldId}-error`;
}

/** HTML name/id token browsers and password managers will not autofill. */
export const HONEYPOT_INPUT_NAME = "lm_hp_trap";

/** JSON key posted to job-kit; must stay `website` regardless of HTML name. */
export const HONEYPOT_JSON_KEY = "website";

export const HONEYPOT_AUTOFILL_TOKENS = [
  "name",
  "email",
  "username",
  "password",
  "organization",
  "company",
  "tel",
  "phone",
  "url",
  "website",
  "address",
] as const;

export function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="contact-form__error" role="alert">
      {message}
    </p>
  );
}

function honeypotFieldEvent(
  event: ChangeEvent<HTMLInputElement> | FocusEvent<HTMLInputElement>,
) {
  return {
    type: event.type,
    target: {
      name: HONEYPOT_JSON_KEY,
      value: event.currentTarget.value,
    },
  };
}

export function HoneypotField({
  id,
  register,
  error,
}: {
  id: string;
  register: UseFormRegisterReturn;
  error?: string;
}) {
  const errorId = fieldErrorId(id);
  const { onChange, onBlur, ref } = register;

  return (
    <div className="lead-form__honeypot" aria-hidden="true">
      <label htmlFor={id}>Leave blank</label>
      <input
        type="text"
        id={id}
        name={HONEYPOT_INPUT_NAME}
        autoComplete="off"
        tabIndex={-1}
        ref={ref}
        onChange={(event) => {
          void onChange(honeypotFieldEvent(event));
        }}
        onBlur={(event) => {
          void onBlur(honeypotFieldEvent(event));
        }}
        aria-describedby={error ? errorId : undefined}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}
