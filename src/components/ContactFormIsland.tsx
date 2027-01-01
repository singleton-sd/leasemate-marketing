import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldErrors } from "react-hook-form";
import {
  CONTACT_ROLE_OPTIONS,
  SAFE_COMPANY_MAX,
  SAFE_EMAIL_MAX,
  SAFE_MESSAGE_MAX,
  SAFE_NAME_MAX,
  SAFE_PHONE_MAX,
  contactFormQuerySchema,
  contactFormQuerySerializers,
  contactFormSchema,
  type ContactFormDefaultValues,
  type ContactFormQueryValues,
  type ContactFormValues,
  type ContactRole,
} from "../lib/contact-form-schema";
import { stripPiiQueryParams } from "../lib/form-query-sync";
import {
  LEAD_VERIFICATION_REFRESHED,
  buildLeadRequest,
  leadAttemptFingerprint,
  leadRetryDisposition,
  newSubmissionId,
  sourcePageFromLocation,
  submissionIdForAttempt,
  submitLeadRequest,
} from "../lib/lead-intake";
import {
  reportSubmitFailed,
  reportTurnstileLoadFailed,
} from "../lib/faro-config";
import { useZodFormQuerySync } from "../hooks/useZodFormQuerySync";
import { useFormSteps } from "../hooks/useFormSteps";
import { useSingleFlight } from "../hooks/useSingleFlight";
import { FormStep, FormStepButtons } from "./FormStep";
import {
  Field,
  FieldError,
  HoneypotField,
  fieldErrorId,
} from "./LeadFormFields";
import TurnstileWidget, { type TurnstileWidgetHandle } from "./TurnstileWidget";

type ContactStep = {
  name: string;
  question: string;
  /** In the order they are on screen: the first wrong one gets the focus. */
  fields: readonly (keyof ContactFormValues)[];
};

const CONTACT_STEPS: readonly ContactStep[] = [
  { name: "role", question: "Who are you?", fields: ["role"] },
  { name: "message", question: "How can we help?", fields: ["message"] },
  {
    name: "details",
    question: "How can we reach you?",
    fields: ["name", "company", "email", "phone", "consent", "marketingOptIn"],
  },
];

const CONTACT_NOT_CONFIGURED =
  "Contact delivery is not configured. Check back here soon.";

export type ContactFormIslandProps = {
  successTitle?: string;
  successBody?: string;
  submitLabel?: string;
  privacyHref: string;
  waitlistHref: string;
  turnstileSiteKey?: string;
  initialRole?: string;
  initialName?: string;
  initialEmail?: string;
};

type SubmitState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "success" }
  | { status: "error"; message: string };

type SubmitAction =
  | { type: "submit" }
  | { type: "success" }
  | { type: "error"; message: string }
  | { type: "resetError" };

function submitReducer(_state: SubmitState, action: SubmitAction): SubmitState {
  switch (action.type) {
    case "submit":
      return { status: "submitting" };
    case "success":
      return { status: "success" };
    case "error":
      return { status: "error", message: action.message };
    case "resetError":
      return { status: "idle" };
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export default function ContactFormIsland({
  successTitle = "Message sent.",
  successBody = "Thank you. We will follow up by email if your enquiry needs a response.",
  submitLabel = "Send message",
  privacyHref,
  waitlistHref,
  turnstileSiteKey = "",
  initialRole = "",
  initialName = "",
  initialEmail = "",
}: ContactFormIslandProps) {
  const successRef = useRef<HTMLDivElement>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  const submissionIdRef = useRef(newSubmissionId());
  const fingerprintRef = useRef<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState("");
  const [submitState, dispatch] = useReducer(submitReducer, {
    status: "idle",
  });

  const defaultValues = useMemo<ContactFormDefaultValues>(
    () => ({
      name: initialName,
      company: "",
      phone: "",
      email: initialEmail,
      role: (initialRole as ContactRole | "") || "",
      message: "",
      consent: false,
      marketingOptIn: false,
      website: "",
    }),
    [initialRole, initialName, initialEmail],
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setFocus,
    clearErrors,
    getFieldState,
    trigger,
    formState: { errors },
  } = useForm<ContactFormValues>({
    resolver: zodResolver(contactFormSchema),
    defaultValues: defaultValues as ContactFormValues,
    mode: "onSubmit",
  });

  const roleValue = watch("role");
  const queryValues = useMemo<ContactFormQueryValues>(
    () => ({
      role: (roleValue as ContactRole | "") || "",
    }),
    [roleValue],
  );

  useZodFormQuerySync({
    schema: contactFormQuerySchema,
    values: queryValues,
    onUrlValues: (next) => {
      setValue("role", next.role as ContactFormValues["role"], {
        shouldDirty: false,
        shouldValidate: false,
      });
    },
    serialize: contactFormQuerySerializers,
  });

  useEffect(() => {
    stripPiiQueryParams();
  }, []);

  const steps = useFormSteps("contact", CONTACT_STEPS);
  // The bot check starts at the last step and then stays, so that going Back
  // keeps its token.
  const [lastStepSeen, setLastStepSeen] = useState(false);
  useEffect(() => {
    if (steps.isLast) setLastStepSeen(true);
  }, [steps.isLast]);

  const submitted = submitState.status === "success";

  useEffect(() => {
    if (submitted) successRef.current?.focus();
  }, [submitted]);

  const siteKey = turnstileSiteKey.trim();
  const deliveryConfigured = siteKey.length > 0;
  const configError = !deliveryConfigured ? CONTACT_NOT_CONFIGURED : "";
  const submitError = submitState.status === "error" ? submitState.message : "";
  const formAlert =
    submitError || configError || (steps.isLast ? turnstileError : "");

  function onInvalid(formErrors: FieldErrors<ContactFormValues>) {
    for (const [position, { fields }] of CONTACT_STEPS.entries()) {
      const field = fields.find((name) => formErrors[name]);
      if (!field) continue;
      steps.goTo(position, { focusQuestion: position !== steps.index });
      setFocus(field);
      return;
    }
  }

  async function onNext() {
    const { fields } = steps.step;
    if (!(await trigger([...fields]))) {
      const wrong = fields.find((name) => getFieldState(name).invalid);
      if (wrong) setFocus(wrong);
      return;
    }
    dispatch({ type: "resetError" });
    steps.complete();
    steps.goTo(steps.index + 1);
  }

  function onBack() {
    dispatch({ type: "resetError" });
    steps.goTo(steps.index - 1);
  }

  async function onValidSubmit(values: ContactFormValues) {
    dispatch({ type: "resetError" });

    if (!deliveryConfigured) {
      dispatch({
        type: "error",
        message: CONTACT_NOT_CONFIGURED,
      });
      return;
    }

    if (!turnstileToken) {
      dispatch({
        type: "error",
        message: "Please complete the verification check.",
      });
      return;
    }

    dispatch({ type: "submit" });
    const sourcePage = sourcePageFromLocation(
      window.location.pathname,
      import.meta.env.BASE_URL,
    );
    const fingerprint = leadAttemptFingerprint({
      formType: "contact",
      name: values.name,
      email: values.email,
      company: values.company,
      phone: values.phone,
      message: values.message,
      role: values.role,
      consent: true,
      marketingOptIn: values.marketingOptIn,
      website: values.website,
      sourcePage,
    });
    const next = submissionIdForAttempt(
      submissionIdRef.current,
      fingerprintRef.current,
      fingerprint,
    );
    submissionIdRef.current = next.submissionId;
    fingerprintRef.current = fingerprint;
    if (next.rotated) {
      turnstileRef.current?.reset();
      dispatch({ type: "error", message: LEAD_VERIFICATION_REFRESHED });
      return;
    }

    const payload = buildLeadRequest({
      formType: "contact",
      submissionId: next.submissionId,
      name: values.name,
      email: values.email,
      company: values.company,
      phone: values.phone,
      message: values.message,
      role: values.role,
      consent: true,
      marketingOptIn: values.marketingOptIn,
      turnstileToken,
      website: values.website,
      sourcePage,
    });
    const result = await submitLeadRequest(payload);

    if (result.ok) {
      steps.complete();
      submissionIdRef.current = newSubmissionId();
      fingerprintRef.current = null;
      dispatch({ type: "success" });
      return;
    }

    const disposition = leadRetryDisposition(result);
    reportSubmitFailed("contact", result);
    if (disposition.rotateSubmissionId) {
      submissionIdRef.current = newSubmissionId();
      fingerprintRef.current = null;
    }
    if (disposition.resetTurnstile) {
      turnstileRef.current?.reset();
    }
    dispatch({ type: "error", message: result.message });
  }

  const submitOnce = useSingleFlight(onValidSubmit);
  const submitting = submitState.status === "submitting";
  const canSubmit =
    deliveryConfigured && Boolean(turnstileToken) && !submitting;

  const stepProps = (position: number) => ({
    form: "contact",
    name: CONTACT_STEPS[position].name,
    question: CONTACT_STEPS[position].question,
    position,
    total: CONTACT_STEPS.length,
    current: steps.index,
    questionRef: steps.questionRef,
  });

  return (
    <div className="contact-form-shell" data-contact-form="">
      {!submitted ? (
        <form
          className="contact-form"
          data-contact-form-fields=""
          noValidate
          onSubmit={(event) => {
            if (steps.isLast) return handleSubmit(submitOnce, onInvalid)(event);
            event.preventDefault();
            void onNext();
          }}
          onChange={(event) => {
            const { name } = event.target;
            if (name in defaultValues) {
              clearErrors(name as keyof ContactFormValues);
            }
          }}
        >
          <FormStep {...stepProps(0)}>
            <Field id="contact-role" label="I am a…">
              <select
                className="field-control"
                id="contact-role"
                {...register("role")}
                aria-invalid={errors.role ? "true" : undefined}
                aria-describedby={
                  errors.role ? fieldErrorId("contact-role") : undefined
                }
              >
                <option value="" disabled>
                  Select an option
                </option>
                {CONTACT_ROLE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <FieldError
                id={fieldErrorId("contact-role")}
                message={errors.role?.message}
              />
            </Field>
          </FormStep>
          <FormStep {...stepProps(1)}>
            <Field id="contact-message" label="Message">
              <textarea
                className="field-control"
                id="contact-message"
                rows={5}
                maxLength={SAFE_MESSAGE_MAX}
                {...register("message")}
                aria-invalid={errors.message ? "true" : undefined}
                aria-describedby={
                  errors.message ? fieldErrorId("contact-message") : undefined
                }
              />
              <FieldError
                id={fieldErrorId("contact-message")}
                message={errors.message?.message}
              />
            </Field>
          </FormStep>
          <FormStep {...stepProps(2)}>
            <div className="contact-form__row">
              <Field id="contact-name" label="Name">
                <input
                  className="field-control"
                  id="contact-name"
                  type="text"
                  autoComplete="name"
                  maxLength={SAFE_NAME_MAX}
                  {...register("name")}
                  aria-invalid={errors.name ? "true" : undefined}
                  aria-describedby={
                    errors.name ? fieldErrorId("contact-name") : undefined
                  }
                />
                <FieldError
                  id={fieldErrorId("contact-name")}
                  message={errors.name?.message}
                />
              </Field>
              <Field id="contact-company" label="Organisation">
                <input
                  className="field-control"
                  id="contact-company"
                  type="text"
                  autoComplete="organization"
                  maxLength={SAFE_COMPANY_MAX}
                  {...register("company")}
                  aria-invalid={errors.company ? "true" : undefined}
                  aria-describedby={
                    errors.company ? fieldErrorId("contact-company") : undefined
                  }
                />
                <FieldError
                  id={fieldErrorId("contact-company")}
                  message={errors.company?.message}
                />
              </Field>
            </div>
            <div className="contact-form__row">
              <Field id="contact-email" label="Email">
                <input
                  className="field-control"
                  id="contact-email"
                  type="email"
                  autoComplete="email"
                  maxLength={SAFE_EMAIL_MAX}
                  {...register("email")}
                  aria-invalid={errors.email ? "true" : undefined}
                  aria-describedby={
                    errors.email ? fieldErrorId("contact-email") : undefined
                  }
                />
                <FieldError
                  id={fieldErrorId("contact-email")}
                  message={errors.email?.message}
                />
              </Field>
              <Field id="contact-phone" label="Phone">
                <input
                  className="field-control"
                  id="contact-phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={SAFE_PHONE_MAX}
                  {...register("phone")}
                  aria-invalid={errors.phone ? "true" : undefined}
                  aria-describedby={
                    errors.phone ? fieldErrorId("contact-phone") : undefined
                  }
                />
                <FieldError
                  id={fieldErrorId("contact-phone")}
                  message={errors.phone?.message}
                />
              </Field>
            </div>
            <label className="lead-form__check">
              <input
                id="contact-consent"
                type="checkbox"
                {...register("consent")}
                aria-invalid={errors.consent ? "true" : undefined}
                aria-describedby={
                  errors.consent ? fieldErrorId("contact-consent") : undefined
                }
              />
              <span>
                I have read the{" "}
                <a
                  className="text-link"
                  href={privacyHref}
                  target="_blank"
                  rel="noopener"
                  aria-describedby="contact-new-tab"
                >
                  <span>Privacy Policy</span>
                  <span aria-hidden="true">→</span>
                </a>{" "}
                and agree to be contacted about this enquiry.
              </span>
            </label>
            <FieldError
              id={fieldErrorId("contact-consent")}
              message={errors.consent?.message}
            />
            <label className="lead-form__check">
              <input
                id="contact-marketing"
                type="checkbox"
                {...register("marketingOptIn")}
              />
              <span>
                Optional: send me occasional news, tips and offers about
                LeaseMate by email. Unchecked by default.
              </span>
            </label>
            {deliveryConfigured ? (
              <TurnstileWidget
                ref={turnstileRef}
                siteKey={siteKey}
                active={lastStepSeen}
                onToken={setTurnstileToken}
                onError={setTurnstileError}
                onLoadFailed={() => reportTurnstileLoadFailed("contact")}
              />
            ) : null}
          </FormStep>
          <HoneypotField
            id="contact-hp-trap"
            register={register("website")}
            error={errors.website?.message}
          />
          <p
            className="contact-form__error"
            hidden={!formAlert}
            role="alert"
            data-contact-form-error=""
          >
            {formAlert}
          </p>
          <FormStepButtons
            form="contact"
            isFirst={steps.index === 0}
            isLast={steps.isLast}
            ready={steps.ready}
            submitLabel={submitLabel}
            submitting={submitting}
            canSubmit={canSubmit}
            onBack={onBack}
          />
          {/* Back from another page starts the form again at step 1, so the
              notice opens in a new tab. The consent wording stays as it is. */}
          <span id="contact-new-tab" hidden>
            Opens in a new tab
          </span>
          <p className="contact-form__privacy">
            Prefer a shorter signup?{" "}
            <a className="text-link" href={waitlistHref}>
              <span>Join the waitlist</span>
              <span aria-hidden="true">→</span>
            </a>
          </p>
        </form>
      ) : null}
      <div
        ref={successRef}
        className="contact-form__success"
        hidden={!submitted}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        data-contact-form-success=""
      >
        <h2>{successTitle}</h2>
        <p>{successBody}</p>
      </div>
    </div>
  );
}
