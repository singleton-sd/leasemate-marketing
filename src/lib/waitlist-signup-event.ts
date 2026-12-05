import {
  get as getAttribution,
  trackEvent as kitTrackEvent,
  type AttributionRecord,
  type TrackEventData,
} from "@singleton-sd/analytics-kit";

export const WAITLIST_SIGNUP_EVENT = "waitlist_signup" as const;

export const WAITLIST_SIGNUP_ALLOWED_KEYS = [
  "consent",
  "utm_source",
  "utm_campaign",
] as const;

export type WaitlistSignupConsent = "opted_in" | "not_opted_in";

export type WaitlistSignupTracker = {
  get: typeof getAttribution;
  trackEvent: typeof kitTrackEvent;
};

export type WaitlistSignupLeadResult = {
  ok: boolean;
};

function presentUtm(value: string | undefined): string | undefined {
  if (typeof value !== "string" || value.length === 0) {
    return undefined;
  }
  return value;
}

export function waitlistSignupConsent(
  marketingOptIn: boolean,
): WaitlistSignupConsent {
  return marketingOptIn ? "opted_in" : "not_opted_in";
}

export function waitlistSignupEventData(
  marketingOptIn: boolean,
  attribution: AttributionRecord | null | undefined,
): TrackEventData {
  const data: TrackEventData = {
    consent: waitlistSignupConsent(marketingOptIn),
  };
  const utmSource = presentUtm(attribution?.utmSource);
  if (utmSource !== undefined) {
    data.utm_source = utmSource;
  }
  const utmCampaign = presentUtm(attribution?.utmCampaign);
  if (utmCampaign !== undefined) {
    data.utm_campaign = utmCampaign;
  }
  return data;
}

export function trackWaitlistSignupIfOk(
  result: WaitlistSignupLeadResult,
  marketingOptIn: boolean,
  tracker: WaitlistSignupTracker = {
    get: getAttribution,
    trackEvent: kitTrackEvent,
  },
): void {
  if (!result.ok) {
    return;
  }
  tracker.trackEvent(
    WAITLIST_SIGNUP_EVENT,
    waitlistSignupEventData(marketingOptIn, tracker.get()),
  );
}
