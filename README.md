# LeaseMate marketing

Public marketing site for LeaseMate, a Singleton SD product.

Production: <https://leasemate.singletonsd.com>

## Local development

Requirements: Node.js 22.12 or newer and pnpm 11.

```sh
pnpm install
pnpm dev
```

Run the full local quality gate with `pnpm verify`.

## Architecture

- Astro static-site generation
- strict TypeScript
- Tailwind CSS with a LeaseMate semantic token layer
- Markdown content collections under `src/content/pages`
- Sveltia CMS at `/admin/`
- GitHub Pages at `leasemate.singletonsd.com`

What was decided for the site, what came from the InkAds template and who
reviews changes: [`docs/site-decisions.md`](docs/site-decisions.md).

The shared `@singleton-sd/tokens` 1.8.0 package is installed from the
GitLab npm registry (`@singleton-sd` scope in `.npmrc`). LeaseMate aliases
(`--lm-*`) in `src/styles/global.css` map to those token roles. Primary
button labels stay black on gold.

Logos in `public/` are copied from
[`leasemate-assets`](https://github.com/singleton-sd/leasemate-assets)
PR #1 (`feature/leasemate-brand-assets-44bb`) and should be re-synced from
`main` once that PR merges.

Contact and waitlist POST to `https://api.singletonsd.com/v1/leads` is gated by
`PUBLIC_LEAD_INTAKE_ENABLED` (baked from Azure App Configuration).

The Chatwoot live-chat widget is gated by `PUBLIC_CHATWOOT_WEBSITE_TOKEN` and
`PUBLIC_CHATWOOT_BASE_URL` (off when either is unset). Umami page analytics are
gated by `PUBLIC_UMAMI_WEBSITE_ID` (off when unset) via
`@singleton-sd/analytics-kit` from the public npm registry. The waitlist
closing-date announcement is gated by
`PUBLIC_WAITLIST_CLOSING_DATE_ANNOUNCEMENT` (the slot is omitted when unset).
CI bakes `PUBLIC_*` values from Azure App Configuration, not GitHub repository
variables.

`.npmrc` sends every `@singleton-sd/*` package to GitLab. That registry does not
have `@singleton-sd/analytics-kit`, so it redirects to the public npm registry,
and `pnpm-lock.yaml` records the npm address. Keep its version plain in
`package.json`: Dependabot cannot update a version with pnpm's `npmjs:` prefix.

## Workflows

Reusable workflows stay pinned at floating `@v1`. Third-party Actions are
SHA-pinned.

| Workflow          | Purpose                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`          | Shared `pages-build.yml@v1` (no deploy) and `security-scan.yml@v1` on pull requests and `main`; browser checks on pull requests. |
| `pages.yml`       | Production App Configuration build, browser checks, and JamesIves deploy from `main` only.                                       |
| `visual.yml`      | Desktop and mobile screenshots of each pull request against its base (`pages-visual.yml@v1`).                                    |
| `umami-drift.yml` | Daily check that `tests/fixtures/umami-script.txt` still matches the live Umami script.                                          |
