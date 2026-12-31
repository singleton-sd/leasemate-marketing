# Site decisions

What was decided for this site, what it took from the InkAds template, and who
reviews changes. Setup and deploys are in [`deployment.md`](deployment.md).

## Decided

Pato, 14 Nov 2026, recorded on issues #62 and #63:

| Topic   | Decision                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------- |
| Repo    | Its own repo, based on `singleton-sd/poc-inkads-marketing`. Not `singleton-sd/marketing`                |
| Domain  | `leasemate.singletonsd.com`                                                                             |
| Stack   | Astro, Tailwind, `@singleton-sd/tokens` and a Git-based CMS                                             |
| Hosting | GitHub Pages                                                                                            |
| Leads   | Contact and waitlist forms POST to `https://api.singletonsd.com/v1/leads`, which passes them to the CRM |
| Pricing | Stays a placeholder                                                                                     |

The CMS started as Decap and has been Sveltia since #80.

## What came from the InkAds template

Compared with `poc-inkads-marketing` at `7cb5da3` (24 Dec 2026).

| InkAds feature                                                 | Here                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Fixed pages as Markdown, checked by a schema at build time     | Yes, `src/content/pages` and `src/content/schemas`; not the rent calculator    |
| CMS at `/admin/`, its config generated from the schemas        | Yes                                                                            |
| Contact and waitlist forms with Turnstile and a honeypot field | Yes, plus waitlist attribution and a separate consent version for the waitlist |
| Shared header, footer, hero, feature and call-to-action blocks | Yes                                                                            |
| Sitemap, page metadata, SEO and accessibility checks           | Yes                                                                            |
| Pull request previews and visual review                        | Visual review yes, see [`deployment.md`](deployment.md); previews no (#75)     |
| Semantic colour variables over a dark theme                    | Yes, but from the `@singleton-sd/tokens` package, not values kept in the repo  |
| Logos loaded from an assets CDN                                | No, copied into `public/`, see [`brand-assets.md`](brand-assets.md)            |
| CMS-made marketing pages (`[slug].astro` and its layouts)      | No, every page here is a fixed page                                            |
| FAQ, about, support and how-it-works pages                     | No, not in the scope of #62                                                    |
| Venue, advertiser, places, e-paper preview and QR pages        | No, InkAds product pages                                                       |
| Email template sources                                         | No, LeaseMate emails are not built in this repo                                |

Added here and not in the template: the Chatwoot widget, Umami analytics, Faro
failure reports, the trust strip and the rent calculator.

## Design conventions

- Brand rules (logo, colours, wordmark): `BRAND.md` in
  [`leasemate-assets`](https://github.com/singleton-sd/leasemate-assets).
- Dark theme first. Gold `#FFB300` is the only accent, with black text on it.
- Plus Jakarta Sans, self-hosted.
- Components use the `--lm-*` variables in `src/styles/global.css`, which map to
  `@singleton-sd/tokens`. New code does not use raw colours.
- Copy rules are in [`AGENTS.md`](../AGENTS.md), under "Copy".

## Who reviews

| Change                                                  | Reviewer                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Flagged visual changes in a PR that touches site source | A person, through the visual report and the `visual-accepted` label (`AGENTS.md`) |
| Pricing                                                 | The product owner, Pato                                                           |
| Product claims                                          | Not named yet: #103                                                               |
| Privacy notice and terms                                | A Victorian tenancy lawyer, before the drafts come into force                     |
| Waitlist privacy notice                                 | LeaseMate product and Legal Counsel (#54)                                         |
| Screens and flows                                       | Not named yet: #103                                                               |
