# GitHub Pages deployment

The production site is built from `main` by `.github/workflows/pages.yml` and
published from the root of the `gh-pages` branch to:

<https://leasemate.singletonsd.com>

## Pull requests

Pull requests are not deployed (singleton-sd/.github#277). Jobs that run their
code have a read-only token, never read App Configuration and have no cloud
login. The browser checks use public test values. The shared builds use the
public `PUBLIC_LEAD_INTAKE_ENABLED` and `PUBLIC_TURNSTILE_SITE_KEY` variables of
the repository and the organisation, so do not delete those.

- `ci.yml` builds the site and runs the SEO, accessibility, lead form, Chatwoot
  and Umami checks, then SEO and accessibility again with lead intake on.
- `visual.yml` calls the shared `pages-visual.yml@v1`. It builds the pull request
  and its base, and compares full-page screenshots (desktop 1440, mobile 390
  and 375) of every built page **and each interaction state**: hover and focus,
  the open mobile menu, and the contact and waitlist form states.
- `pages-visual-images.yml@v1` shows the screenshots in a pull request comment. It
  keeps them on a `refs/visual/` ref, not on `gh-pages`. It is the only pull
  request job that can write to the repository, and it runs no pull request code.

To see a page live, run `pnpm dev`.

## Visual review and accept

1. Look at the screenshots in the pull request comment. The full report (base,
   PR and diff) is the run artifact that the comment links.
2. **`visual / visual-review`** fails when a page is changed or new.
3. If the changes are intentional, add the **`visual-accepted`** label. The check
   runs again and clears, with no rebuild.
4. The label only counts for a report that was finished before it was added. After
   a new push with visual changes, review the new report, then remove the label
   and add it again.

`AGENTS.md` says when an agent may add the label.

## One-time GitHub Pages configuration

Configure the repository to deploy GitHub Pages from the `gh-pages` branch and
the repository root. Set the custom domain to `leasemate.singletonsd.com`.
The production build includes a matching `CNAME` file so branch deployments
retain the custom domain.

GitHub Pages from the `gh-pages` branch runs Jekyll, which hides paths that
start with `_` (including Astro's `/_astro/` assets). The build includes
an empty `.nojekyll` so those files are served.

Only the production deploy writes to `gh-pages`, with a singleton-release GitHub
App token.

GitHub provisions the TLS certificate after DNS resolves. Enable **Enforce
HTTPS** only after the certificate is available.

A production deploy deletes files on `gh-pages` that are not in the build, except
`pr-preview/`, which holds old previews and is removed later. So anything that must
stay on the site, such as `CNAME`, `.nojekyll` or `admin/`, belongs in `public/`;
never commit it to `gh-pages` directly. The deploy does not force-push: if something else is pushed at the
same time, the deploy is rebased on it and pushed again, up to three attempts in
total. If the deploy made a commit, the job then checks that this commit is on
`gh-pages`, and fails if not.

Do not change DNS from this repository. Singleton Server adds a Route 53
CNAME to `singleton-sd.github.io` only after Pato OKs.

## Build-time PUBLIC_* settings (Azure App Configuration)

Production builds read non-secret `PUBLIC_*` keys from the Azure
App Configuration store `ssd-global-appcs-build-prod-ae` over GitHub OIDC
(ADR-010) through `singleton-sd/.github` `pages-build-app-config.yml`
(pinned at floating `@v1`) and `actions/app-config-read@v1`. Unlabeled keys are the
shared default; the `leasemate-marketing` label overrides them. GitHub
repository variables are not the source of truth for these keys.

| Key                                         | Purpose                                                                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_LEAD_INTAKE_ENABLED`                | Build-time contact/waitlist POST                                                                                                             |
| `PUBLIC_TURNSTILE_SITE_KEY`                 | Cloudflare Turnstile site key baked into static JS when lead intake is on                                                                    |
| `PUBLIC_CHATWOOT_WEBSITE_TOKEN`             | Public Chatwoot website-inbox token for inbox "LeaseMate Marketing Site"                                                                     |
| `PUBLIC_CHATWOOT_BASE_URL`                  | Chatwoot origin. Production value: `https://support.singletonsd.com`                                                                         |
| `PUBLIC_UMAMI_WEBSITE_ID`                   | Public Umami website id for site "LeaseMate marketing". Production value: `728cb391-3289-40bc-b3f0-6230ecc412b5`. Tracker is off when unset. |
| `PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT` | Full closing-date announcement on `/waitlist/`. Empty or unset: the slot is not rendered. Do not invent a date; operators set this later.    |

`pages.yml` deploys only a build that has the `PUBLIC_UMAMI_WEBSITE_ID` above. To
change it, change this table and `tests/umami-fixtures.mjs` in the same pull
request, and the value in App Configuration right before the merge.

Bots change values through the Azure MCP connector (or the portal). Trigger a
production rebuild with **workflow_dispatch** or **repository_dispatch**
(`app-config-changed`) on `pages.yml` after a value change. Those events must
run on `main` so the OIDC subject stays
`repo:singleton-sd/leasemate-marketing:ref:refs/heads/main`. Never commit the
Turnstile secret; job-kit verifies tokens.

The Chatwoot widget stays off when either Chatwoot key is unset. The loader
sets `window.chatwootSettings = { darkMode: "dark" }` before the SDK script
loads. Bubble colour is configured on the Chatwoot inbox.

GitHub Pages does not ship a Content-Security-Policy today. If one is added
later, allow `https://support.singletonsd.com` for `script-src` and
`frame-src`, and both `https://support.singletonsd.com` and
`wss://support.singletonsd.com` for `connect-src`. Also allow
`https://analytics.singletonsd.com` for `script-src` and `connect-src`.
