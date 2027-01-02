# AGENTS.md — LeaseMate marketing

This repository is public: anyone can read its code, docs, issues, pull
requests and CI logs. Never put secrets, credentials, customer information, or
commercially sensitive ClickUp content in any of them. The Turnstile site
key is public config and may be committed as an Actions variable name only.

## Stack and quality gate

- Astro SSG, strict TypeScript, Tailwind CSS, and Markdown content collections.
- Use semantic CSS variables from `src/styles/global.css`.
- Husky runs `pnpm format:check` + `pnpm lint` on **pre-commit**, and
  `pnpm verify` on **pre-push**.
- Keep the site fully static. Lead intake is a browser POST behind
  `PUBLIC_LEAD_INTAKE_ENABLED`.
- Do not copy `scripts/resolve-postkit-api-base-url.sh` or other PostKit
  leftovers from InkAds.

## Visual review gate

`visual / visual-review` in `visual.yml` compares PR screenshots with the PR base
and fails on changed or new routes until a reviewer adds the `visual-accepted`
label. The label only counts for screenshots taken before it was added: after a
new push with visual changes, it must be removed and added again.

An agent may add `visual-accepted` itself only when the PR touches **no site
source** (CI or docs only). It first comments on the PR with the changed paths
and the evidence (the gate's flagged routes, and that site source is identical
to the PR base). Decision: Pato, decision card, 20 Dec 2026, ~11:45 AM AEDT.

Site source is any change under:

- `src/`, `public/`, `scripts/`
- `astro.config.mjs`, `tsconfig.json`, any Tailwind or PostCSS config
- `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`
- the visual gate itself: `.github/workflows/visual.yml`, `tests/visual.mjs`,
  `tests/visual-gate.mjs`, `tests/visual-report-html.mjs`,
  `tests/visual-status.mjs`, `tests/visual-context.mjs`

If any of these change, a person reviews the visual report and adds the label.

## Copy

Keep public copy conservative. Do not claim unvalidated scale, performance,
revenue, or launch dates. Pricing stays a labelled placeholder until the
product owner publishes it. The Privacy Policy and the waitlist notice
are in force: a change needs Legal Counsel's review and Pato's merge, and a new
date and consent version. The Terms are a draft; keep their PLACEHOLDER items
as written until the product owner replaces them.
