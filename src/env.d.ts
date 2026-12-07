/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  readonly PUBLIC_LEAD_INTAKE_ENABLED?: string;
  readonly PUBLIC_CHATWOOT_WEBSITE_TOKEN?: string;
  readonly PUBLIC_CHATWOOT_BASE_URL?: string;
  readonly PUBLIC_UMAMI_WEBSITE_ID?: string;
  readonly PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT?: string;
  /** Public Faro collector URL (not a secret). Empty uses the baked-in default. */
  readonly PUBLIC_FARO_COLLECTOR_URL?: string;
  /** Public Faro app name override (not a secret). Empty uses the waitlist app name. */
  readonly PUBLIC_FARO_APP_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
