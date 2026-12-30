import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldErrors } from "react-hook-form";
import { buildLeadRequest, get, trackEvent } from "@singleton-sd/analytics-kit";
import {
  LEAD_PRODUCT,
  LEAD_SOURCE_SITE,
  LEAD_VERIFICATION_REFRESHED,
  LEAD_WAITLIST_FEATURE,
  leadAttemptFingerprint,
  leadRetryDisposition,
  newSubmissionId,
  sourcePageFromLocation,
  submissionIdForAttempt,
  submitLeadRequest,
} from "../lib/lead-intake";
import { WAITLIST_CONSENT_TEXT_VERSION } from "../lib/waitlist-consent";
import {
  SAFE_COMPANY_MAX,
  SAFE_EMAIL_MAX,
  SAFE_NAME_MAX,
  waitlistFormSchema,
  type WaitlistFormDefaultValues,
  type WaitlistFormValues,
} from "../lib/waitlist-form-schema";
import {
  reportSubmitFailed,
  reportTurnstileLoadFailed,
  reportTurnstileMissing,
} from "../lib/faro-config";
import { trackWaitlistSignupIfOk } from "../lib/waitlist-signup-event";
import { useSingleFlight } from "../hooks/useSingleFlight";
import {
  Field,
  FieldError,
  HoneypotField,
  fieldErrorId,
} from "./LeadFormFields";
import TurnstileWidget, { type TurnstileWidgetHandle } from "./TurnstileWidget";

const WAITLIST_FOCUS_ORDER = ["name", "email", "company", "consent"] as const;

export type WaitlistFormIslandProps = {
  successTitle?: string;
  successBody?: string;
  submitLabel?: string;
  privacyHref: string;
  contactHref: string;
  turnstileSiteKey?: string;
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

export default function WaitlistFormIsland({
  successTitle = "You're on the waitlist.",
  successBody = "Thank you. We will email the address you entered when early access is ready. We will confirm the founding member terms, including the standard price, in that invitation.",
  submitLabel = "Join the waitlist",
  privacyHref,
  contactHref,
  turnstileSiteKey = "",
}: WaitlistFormIslandProps) {
  const successRef = useRef<HTMLDivElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  const submissionIdRef = useRef(newSubmissionId());
  const fingerprintRef = useRef<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState("");
  const [submitState, dispatch] = useReducer(submitReducer, {
    status: "idle",
  });

  const defaultValues = useMemo<WaitlistFormDefaultValues>(
    () => ({
      name: "",
      email: "",
      company: "",
      consent: false,
      marketingOptIn: false,
      website: "",
    }),
    [],
  );

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<WaitlistFormValues>({
    resolver: zodResolver(waitlistFormSchema),
    defaultValues: defaultValues as WaitlistFormValues,
    mode: "onSubmit",
  });

  const submitted = submitState.status === "success";

  useEffect(() => {
    if (submitted) successRef.current?.focus();
  }, [submitted]);

  useEffect(() => {
    if (submitState.status === "error") {
      alertRef.current?.focus();
    }
  }, [submitState]);

  const siteKey = turnstileSiteKey.trim();
  const deliveryConfigured = siteKey.length > 0;
  const configError = !deliveryConfigured
    ? "Waitlist signup is not configured. Check back here soon."
    : "";
  const submitError = submitState.status === "error" ? submitState.message : "";
  const formAlert = submitError || configError || turnstileError;

  function onInvalid(formErrors: FieldErrors<WaitlistFormValues>) {
    for (const name of WAITLIST_FOCUS_ORDER) {
      if (formErrors[name]) {
        setFocus(name);
        return;
      }
    }
  }

  async function onValidSubmit(values: WaitlistFormValues) {
    dispatch({ type: "resetError" });

    if (!deliveryConfigured) {
      dispatch({
        type: "error",
        message: "Waitlist signup is not configured. Check back here soon.",
      });
      return;
    }

    if (!turnstileToken) {
      reportTurnstileMissing("waitlist");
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
      formType: "waitlist",
      name: values.name,
      email: values.email,
      company: values.company,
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

    const website = values.website.trim();
    const payload = buildLeadRequest({
      sourceSite: LEAD_SOURCE_SITE,
      sourcePage,
      submissionId: next.submissionId,
      name: values.name,
      email: values.email,
      company: values.company,
      consent: true,
      consentTextVersion: WAITLIST_CONSENT_TEXT_VERSION,
      marketingOptIn: values.marketingOptIn,
      turnstileToken,
      ...(website ? { website } : {}),
      formType: "waitlist",
      product: LEAD_PRODUCT,
      feature: LEAD_WAITLIST_FEATURE,
    });
    const result = await submitLeadRequest(payload);

    if (result.ok) {
      trackWaitlistSignupIfOk(result, values.marketingOptIn, {
        get,
        trackEvent,
      });
      submissionIdRef.current = newSubmissionId();
      fingerprintRef.current = null;
      dispatch({ type: "success" });
      return;
    }

    const disposition = leadRetryDisposition(result);
    reportSubmitFailed("waitlist", result);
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
  // Never disable the fields while submitting: react-hook-form drops the value
  // of a focused checkbox that becomes disabled, and the retry then fails.
  const submitting = submitState.status === "submitting";
  const canSubmit =
    deliveryConfigured && Boolean(turnstileToken) && !submitting;

  return (
    <div className="contact-form-shell" data-waitlist-form="">
      {!submitted ? (
        <form
          className="contact-form"
          data-waitlist-form-fields=""
          noValidate
          aria-busy={submitting || undefined}
          onSubmit={handleSubmit(submitOnce, onInvalid)}
        >
          <h2 className="waitlist-form__title">Join the waitlist</h2>
          <Field id="waitlist-name" label="Name">
            <input
              className="field-control"
              id="waitlist-name"
              type="text"
              autoComplete="name"
              maxLength={SAFE_NAME_MAX}
              {...register("name")}
              aria-invalid={errors.name ? "true" : undefined}
              aria-describedby={
                errors.name ? fieldErrorId("waitlist-name") : undefined
              }
            />
            <FieldError
              id={fieldErrorId("waitlist-name")}
              message={errors.name?.message}
            />
          </Field>
          <Field id="waitlist-email" label="Email">
            <input
              className="field-control"
              id="waitlist-email"
              type="email"
              autoComplete="email"
              maxLength={SAFE_EMAIL_MAX}
              {...register("email")}
              aria-invalid={errors.email ? "true" : undefined}
              aria-describedby={
                errors.email ? fieldErrorId("waitlist-email") : undefined
              }
            />
            <FieldError
              id={fieldErrorId("waitlist-email")}
              message={errors.email?.message}
            />
          </Field>
          <Field id="waitlist-company" label="Company (optional)">
            <input
              className="field-control"
              id="waitlist-company"
              type="text"
              autoComplete="organization"
              maxLength={SAFE_COMPANY_MAX}
              {...register("company")}
              aria-invalid={errors.company ? "true" : undefined}
              aria-describedby={
                errors.company ? fieldErrorId("waitlist-company") : undefined
              }
            />
            <FieldError
              id={fieldErrorId("waitlist-company")}
              message={errors.company?.message}
            />
          </Field>
          <HoneypotField
            id="waitlist-hp-trap"
            register={register("website")}
            error={errors.website?.message}
          />
          <label className="lead-form__check">
            <input
              id="waitlist-consent"
              type="checkbox"
              {...register("consent")}
              aria-invalid={errors.consent ? "true" : undefined}
              aria-describedby={
                errors.consent ? fieldErrorId("waitlist-consent") : undefined
              }
            />
            <span>
              I have read the{" "}
              <a className="text-link" href={privacyHref}>
                LeaseMate Waitlist Privacy Notice
              </a>{" "}
              and agree to join the LeaseMate waitlist. LeaseMate will email me
              at the address I entered when early access is ready, including the
              founding member discount (my first 3 months free, then 25% off the
              standard price until 12 months from the day my account is
              created), which applies to everyone who joins the waitlist before
              it closes.
            </span>
          </label>
          <FieldError
            id={fieldErrorId("waitlist-consent")}
            message={errors.consent?.message}
          />
          <label className="lead-form__check">
            <input
              id="waitlist-marketing"
              type="checkbox"
              {...register("marketingOptIn")}
            />
            <span>Optional: send me occasional updates about LeaseMate.</span>
          </label>
          <p className="contact-form__privacy" data-waitlist-form-notice="">
            LeaseMate is run by Singleton Software Pty Ltd as trustee for the
            Singleton Trust (ABN 80 117 420 830). We use your email address to
            tell you when early access is ready, including the founding member
            discount of your first 3 months free, then 25% off the standard
            price until 12 months from the day your account is created, which
            applies to everyone who joins the waitlist before it closes, and,
            only if you tick the optional box, to send you news, tips and offers
            about LeaseMate, until you unsubscribe. We also record which link or
            post brought you here, and your IP address and browser details when
            you submit the form. You can unsubscribe at any time. Unsubscribing
            does not cancel the founding member discount. See our{" "}
            <a className="text-link" href={privacyHref}>
              LeaseMate Waitlist Privacy Notice
            </a>
            .
          </p>
          {deliveryConfigured ? (
            <TurnstileWidget
              ref={turnstileRef}
              siteKey={siteKey}
              onToken={setTurnstileToken}
              onError={setTurnstileError}
              onLoadFailed={() => reportTurnstileLoadFailed("waitlist")}
            />
          ) : null}
          <p className="contact-form__privacy">
            Prefer to send a longer enquiry?{" "}
            <a className="text-link" href={contactHref}>
              <span>Contact us</span>
              <span aria-hidden="true">→</span>
            </a>
          </p>
          <p
            ref={alertRef}
            className="contact-form__error"
            hidden={!formAlert}
            role="alert"
            tabIndex={-1}
            data-waitlist-form-error=""
          >
            {formAlert}
          </p>
          <button
            className="button-link button-link--primary button-link--block"
            type="submit"
            data-waitlist-form-submit=""
            disabled={!canSubmit}
          >
            {submitting ? "Sending…" : submitLabel}
          </button>
        </form>
      ) : null}
      <div
        ref={successRef}
        className="contact-form__success"
        hidden={!submitted}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        data-waitlist-form-success=""
      >
        <h2>{successTitle}</h2>
        <p>{successBody}</p>
      </div>
    </div>
  );
}
