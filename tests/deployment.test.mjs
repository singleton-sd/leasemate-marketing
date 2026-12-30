import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("Astro uses the production custom domain", async () => {
  const config = await readFile(new URL("astro.config.mjs", root), "utf8");
  assert.match(config, /site:\s*["']https:\/\/leasemate\.singletonsd\.com["']/);
});

test("Astro derives preview asset and home links from its base path", async () => {
  const config = await readFile(new URL("astro.config.mjs", root), "utf8");
  const layout = await readFile(
    new URL("src/layouts/BaseLayout.astro", root),
    "utf8",
  );
  const header = await readFile(
    new URL("src/components/SiteHeader.astro", root),
    "utf8",
  );
  assert.match(config, /PREVIEW_BASE_PATH/);
  assert.match(layout, /import\.meta\.env\.BASE_URL/);
  assert.match(header, /import\.meta\.env\.BASE_URL/);
});

test("Pages workflow deploys main without deleting active previews", async () => {
  const workflow = await readFile(
    new URL(".github/workflows/pages.yml", root),
    "utf8",
  );
  assert.match(workflow, /branches:\s*\[main\]/);
  assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
  assert.match(workflow, /persist-credentials:\s*false/);
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/actions\/setup-pnpm-node@v1/,
  );
  assert.match(workflow, /actions\/download-artifact@[0-9a-f]{40} # v8\.0\.2/);
  assert.match(
    workflow,
    /actions\/create-github-app-token@[0-9a-f]{40} # v3\.4\.0/,
  );
  assert.match(workflow, /app-id:\s*\$\{\{\s*vars\.RELEASE_APP_ID\s*\}\}/);
  assert.match(
    workflow,
    /private-key:\s*\$\{\{\s*secrets\.RELEASE_APP_PRIVATE_KEY\s*\}\}/,
  );
  assert.match(workflow, /repositories:\s*leasemate-marketing/);
  assert.match(
    workflow,
    /token:\s*\$\{\{\s*steps\.app-token\.outputs\.token\s*\}\}/,
  );
  assert.match(
    workflow,
    /JamesIves\/github-pages-deploy-action@[0-9a-f]{40} # v4\.9\.0/,
  );
  assert.match(workflow, /branch:\s*gh-pages/);
  assert.match(workflow, /clean-exclude:\s*pr-preview/);
  // The action's default is true, which overwrites a preview pushed meanwhile.
  assert.match(workflow, /^ {10}force: false$/m);
  assert.match(workflow, /name: Check the deploy landed/);
  // Both name the run: the commit alone also matches an earlier deploy of it.
  assert.match(
    workflow,
    /^ {10}commit-message:.*\(run \$\{\{ github\.run_id \}\}\.\$\{\{ github\.run_attempt \}\}\)$/m,
  );
  assert.match(
    workflow,
    /grep -qF "\(run \$GITHUB_RUN_ID\.\$GITHUB_RUN_ATTEMPT\)"/,
  );
  assert.doesNotMatch(workflow, /secrets\.(?!RELEASE_APP_PRIVATE_KEY)/);
  assert.doesNotMatch(workflow, /secrets\.GITHUB_TOKEN/);
  assert.doesNotMatch(workflow, /token:\s*\$\{\{\s*github\.token\s*\}\}/);
  assert.match(workflow, /id-token:\s*write/);
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/\.github\/workflows\/pages-build-app-config\.yml@v1/,
  );
  assert.doesNotMatch(
    workflow,
    /pages-build-app-config\.yml@(main|v1\.\d+\.\d+)/,
  );
  assert.match(workflow, /turnstile_policy:\s*when-lead-intake-enabled/);
  assert.match(workflow, /artifact_name:\s*pages-dist/);
  assert.match(workflow, /repository_dispatch:/);
  assert.match(workflow, /types:\s*\[app-config-changed\]/);
  assert.match(workflow, /if:\s*github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /pnpm test:umami/);
  assert.doesNotMatch(workflow, /azure\/login/);
  assert.doesNotMatch(workflow, /az appconfig kv list/);
  assert.doesNotMatch(workflow, /apply-appconfig-public-kv/);
  assert.doesNotMatch(workflow, /clickup\.com/i);
  assert.doesNotMatch(workflow, /vars\.PUBLIC_/);
  assert.doesNotMatch(workflow, /PUBLIC_POSTKIT_API_BASE_URL/);
});

test("a failing lead-form test stops the production deploy", async () => {
  const pages = await readFile(
    new URL(".github/workflows/pages.yml", root),
    "utf8",
  );
  const jobs = Object.fromEntries(
    workflowJobs(pages).map((job) => [job.name, job.body]),
  );
  // The shared build job runs this script before it uploads the site.
  assert.match(jobs.build, /^ {6}browser_test_script: test:lead-forms$/m);
  assert.match(jobs.deploy, /^ {4}needs: \[build, umami\]$/m);
  assert.doesNotMatch(jobs.deploy, /always\(\)|failure\(\)|!cancelled\(\)/);
  const preview = await readFile(
    new URL(".github/workflows/preview.yml", root),
    "utf8",
  );
  assert.match(previewJob(preview, "preview"), /run: pnpm test:lead-forms\n/);
});

test("Husky hooks keep LF line endings", async () => {
  const attributes = await readFile(new URL(".gitattributes", root), "utf8");
  assert.match(attributes, /^\.husky\/\* text eol=lf$/m);
});

test("PR workflow publishes subpath previews and updates the PR body", async () => {
  const workflow = await readFile(
    new URL(".github/workflows/preview.yml", root),
    "utf8",
  );
  assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
  assert.match(workflow, /persist-credentials:\s*false/);
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/actions\/setup-pnpm-node@v1/,
  );
  assert.match(workflow, /actions\/download-artifact@[0-9a-f]{40} # v8\.0\.2/);
  assert.match(workflow, /actions\/upload-artifact@[0-9a-f]{40} # v7\.0\.2/);
  assert.match(workflow, /actions\/github-script@[0-9a-f]{40} # v9\.0\.0/);
  assert.match(workflow, /rossjrw\/pr-preview-action@[0-9a-f]{40} # v1\.8\.2/);
  // PR previews push with a job-scoped GITHUB_TOKEN: a pull_request run
  // cannot use the main-only release App credential (singleton-sd/.github#110).
  assert.doesNotMatch(workflow, /actions\/create-github-app-token/);
  assert.doesNotMatch(workflow, /RELEASE_APP_PRIVATE_KEY/);
  assert.match(workflow, /token:\s*\$\{\{\s*github\.token\s*\}\}/);
  assert.match(
    previewJob(workflow, "deploy-preview"),
    /^ {4}permissions:\n {6}contents: write/m,
  );
  assert.match(
    previewJob(workflow, "cleanup-preview"),
    /^ {4}permissions:\n {6}contents: write/m,
  );
  assert.doesNotMatch(
    previewJob(workflow, "preview"),
    /^ {6}contents:\s*write/m,
  );
  assert.match(workflow, /preview_base_path:\s*\/pr-preview\/pr-/);
  assert.match(workflow, /key_prefixes:\s*GHA_/);
  assert.match(workflow, /GHA_PAGES_BASE_URL/);
  assert.match(
    workflow,
    /temporary fallback https:\/\/leasemate\.singletonsd\.com/,
  );
  assert.match(
    workflow,
    /pages-base-url:\s*\$\{\{\s*steps\.pages_url\.outputs\.url\s*\}\}/,
  );
  assert.match(workflow, /pull-requests:\s*write/);
  assert.match(workflow, /leasemate-preview:start/);
  assert.match(workflow, /sticky-pull-request-comment@[0-9a-f]{40} # v3\.0\.5/);
  assert.match(workflow, /PR_NUMBER:\s*\$\{\{\s*github\.event\.number\s*\}\}/);
  assert.match(workflow, /GH_REPOSITORY:\s*\$\{\{\s*github\.repository\s*\}\}/);
  assert.match(workflow, /ARTIFACT="visual-pr-\$\{PR_NUMBER\}"/);
  assert.match(workflow, /header:\s*leasemate-preview/);
  assert.match(workflow, /pnpm test:visual/);
  assert.match(workflow, /pnpm test:seo/);
  assert.match(workflow, /pnpm test:chatwoot/);
  assert.match(workflow, /pnpm test:umami/);
  assert.match(workflow, /id-token:\s*write/);
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/\.github\/workflows\/pages-build-app-config\.yml@v1/,
  );
  assert.doesNotMatch(
    workflow,
    /pages-build-app-config\.yml@(main|v1\.\d+\.\d+)/,
  );
  assert.match(
    workflow,
    /preview_base_path:\s*\/pr-preview\/pr-\$\{\{ github\.event\.number \}\}\//,
  );
  assert.match(workflow, /artifact_name:\s*preview-dist/);
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/actions\/app-config-read@v1/,
  );
  assert.match(workflow, /node tests\/preview-umami-exclusion\.mjs/);
  assert.match(workflow, /name:\s*preview-dist-with-visual/);
  assert.doesNotMatch(workflow, /azure\/login/);
  assert.doesNotMatch(workflow, /az appconfig kv list/);
  assert.doesNotMatch(workflow, /apply-appconfig-public-kv/);
  assert.doesNotMatch(workflow, /clickup\.com/i);
  assert.doesNotMatch(workflow, /vars\.PUBLIC_/);
  assert.match(
    workflow,
    /- name: SEO metadata checks\n {8}run: pnpm test:seo\n/,
  );
  assert.doesNotMatch(
    workflow,
    /name: SEO metadata checks\n {8}env:\n {10}PUBLIC_LEAD_INTAKE_ENABLED: "false"/,
  );
  assert.match(
    workflow,
    /- name: SEO metadata checks with lead intake on\n {8}env:\n {10}PUBLIC_LEAD_INTAKE_ENABLED: "true"\n {8}run: pnpm build && pnpm test:seo/,
  );
  assert.match(workflow, /Accessibility checks with lead intake on/);
  assert.match(workflow, /name:\s*visual-review/);
  assert.match(workflow, /visual-gate\.mjs/);
  assert.match(workflow, /visual-accepted/);
  assert.match(workflow, /VISUAL_SKIP_BASE/);
  assert.match(workflow, /VISUAL_HEAD_SHA/);
  assert.match(workflow, /ARTIFACT_HEAD_SHA/);
  assert.match(workflow, /\.headSha/);
  assert.doesNotMatch(workflow, /pull_request_target/);
  assert.doesNotMatch(workflow, /secrets\.(?!RELEASE_APP_PRIVATE_KEY)/);
  assert.doesNotMatch(workflow, /secrets\.GITHUB_TOKEN/);
  assert.doesNotMatch(workflow, /resolve-postkit-api-base-url/);
});

test("visual screenshot helper is wired for hosted report and gate", async () => {
  const pkg = await readFile(new URL("package.json", root), "utf8");
  const visual = await readFile(new URL("tests/visual.mjs", root), "utf8");
  const gate = await readFile(new URL("tests/visual-gate.mjs", root), "utf8");
  const template = await readFile(
    new URL(".github/pull_request_template.md", root),
    "utf8",
  );
  const deployment = await readFile(
    new URL("docs/deployment.md", root),
    "utf8",
  );
  assert.match(pkg, /"test:visual":\s*"node tests\/visual\.mjs"/);
  assert.match(pkg, /"test:visual:gate":\s*"node tests\/visual-gate\.mjs"/);
  assert.match(visual, /leasemate\.singletonsd\.com/);
  assert.doesNotMatch(visual, /role=advertiser|role=venue/);
  assert.match(visual, /mobile-375/);
  assert.match(visual, /stateCaptures/);
  assert.doesNotMatch(visual, /compareBase:\s*false/);
  assert.match(visual, /visualCaptureStatus/);
  assert.match(visual, /prepare:\s*capture\.prepare/);
  assert.match(visual, /PUBLIC_LEAD_INTAKE_ENABLED:\s*"true"/);
  assert.match(visual, /ensureWaitlistDist/);
  assert.match(visual, /VISUAL_HEAD_SHA/);
  assert.match(gate, /VISUAL_ACCEPTED/);
  assert.match(gate, /manifest\.headSha/);
  assert.match(template, /leasemate-preview:start/);
  assert.match(template, /visual-accepted/);
  assert.match(deployment, /visual-review/);
  assert.match(deployment, /each interaction state/);
});

function previewJob(yaml, name) {
  const job = workflowJobs(yaml).find((candidate) => candidate.name === name);
  assert.ok(job, `workflow must define a ${name} job`);
  return job.body;
}

function workflowJobs(yaml) {
  const jobsSection = yaml
    .split(/^jobs:\n/m)
    .slice(1)
    .join("jobs:\n");
  const jobs = [];
  let current = null;
  for (const line of jobsSection.split("\n")) {
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (header) {
      if (current) jobs.push(current);
      current = { name: header[1], body: "" };
      continue;
    }
    if (current) current.body += `${line}\n`;
  }
  if (current) jobs.push(current);
  return jobs;
}

test("Pages push jobs check out a git workspace before JamesIves or pr-preview", async () => {
  const pages = await readFile(
    new URL(".github/workflows/pages.yml", root),
    "utf8",
  );
  const preview = await readFile(
    new URL(".github/workflows/preview.yml", root),
    "utf8",
  );
  const pushJobs = [...workflowJobs(pages), ...workflowJobs(preview)].filter(
    (job) =>
      /JamesIves\/github-pages-deploy-action/.test(job.body) ||
      /rossjrw\/pr-preview-action/.test(job.body),
  );
  assert.ok(
    pushJobs.length >= 3,
    "expected deploy, deploy-preview, and cleanup-preview push jobs",
  );
  for (const job of pushJobs) {
    assert.match(
      job.body,
      /steps:\n {6}- name: [^\n]+\n {8}uses: actions\/checkout@[0-9a-f]{40} # v7(?:\.\d+\.\d+)?\n {8}with:\n {10}persist-credentials:\s*false\n/,
      `${job.name} must check out with persist-credentials: false before the Pages push action`,
    );
  }
});

test("Pages branch includes the production custom domain", async () => {
  const cname = await readFile(new URL("public/CNAME", root), "utf8");
  assert.equal(cname.trim(), "leasemate.singletonsd.com");
});

test("the build output holds everything the deploy must not delete", async () => {
  // `clean: true` removes gh-pages files that are not in dist, except
  // pr-preview. Astro copies public/ into dist as it is.
  for (const file of [".nojekyll", "CNAME", "admin/index.html"]) {
    await access(new URL(`public/${file}`, root));
  }
});

test("Route 53 documentation names the expected CNAME target", async () => {
  const deployment = await readFile(
    new URL("docs/deployment.md", root),
    "utf8",
  );
  assert.match(deployment, /leasemate\.singletonsd\.com/);
  assert.match(deployment, /singleton-sd\.github\.io/);
});

test("CI workflow calls shared pages-build and security-scan at @v1", async () => {
  const workflow = await readFile(
    new URL(".github/workflows/ci.yml", root),
    "utf8",
  );
  assert.match(workflow, /^permissions:\s*\{\}\s*$/m);
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/\.github\/workflows\/pages-build\.yml@v1/,
  );
  assert.match(
    workflow,
    /uses:\s*singleton-sd\/\.github\/\.github\/workflows\/security-scan\.yml@v1/,
  );
  assert.doesNotMatch(workflow, /pages-build\.yml@(main|v1\.\d+\.\d+)/);
  assert.doesNotMatch(workflow, /security-scan\.yml@(main|v1\.\d+\.\d+)/);
  assert.match(workflow, /turnstile_policy:\s*when-lead-intake-enabled/);
  assert.match(workflow, /artifact_name:\s*ci-pages-dist/);
  assert.match(workflow, /pull-requests:\s*read/);
  assert.doesNotMatch(workflow, /id-token:\s*write/);
  assert.doesNotMatch(workflow, /secrets:\s*inherit/);
  assert.doesNotMatch(workflow, /pages-deploy\.yml/);
  assert.doesNotMatch(workflow, /pages-build-app-config\.yml/);
});

test("third-party Actions in caller workflows are SHA-pinned", async () => {
  const names = ["ci.yml", "pages.yml", "preview.yml"];
  const tagPin = /uses:\s*(?!singleton-sd\/)[^\s@]+@(?:v\d+|main|master)\b/;
  for (const name of names) {
    const yaml = await readFile(
      new URL(`.github/workflows/${name}`, root),
      "utf8",
    );
    assert.doesNotMatch(yaml, tagPin, `${name} still has a tag-pinned uses`);
    assert.doesNotMatch(
      yaml,
      /pnpm\/action-setup/,
      `${name} uses the shared setup action`,
    );
  }
});

test("Dependabot groups weekly GitHub Actions updates", async () => {
  const dependabot = await readFile(
    new URL(".github/dependabot.yml", root),
    "utf8",
  );
  assert.match(dependabot, /package-ecosystem:\s*github-actions/);
  assert.match(dependabot, /interval:\s*weekly/);
  assert.match(dependabot, /github-actions:\n {8}patterns:\n {10}- "\*"/);
});

test("README lists current GitHub workflows", async () => {
  const readme = await readFile(new URL("README.md", root), "utf8");
  assert.match(readme, /## Workflows/);
  assert.match(readme, /`ci\.yml`/);
  assert.match(readme, /`pages\.yml`/);
  assert.match(readme, /`preview\.yml`/);
  assert.match(readme, /pages-build\.yml@v1/);
  assert.match(readme, /security-scan\.yml@v1/);
});

test("PostKit leftovers are not present", async () => {
  const pkg = await readFile(new URL("package.json", root), "utf8");
  assert.doesNotMatch(pkg, /post-kit/);
  assert.doesNotMatch(pkg, /resolve-postkit/);
});

test("CI ignores the reusable workflow checkout directory", async () => {
  const tsconfig = await readFile(new URL("tsconfig.json", root), "utf8");
  const eslint = await readFile(new URL("eslint.config.js", root), "utf8");
  const prettierIgnore = await readFile(
    new URL(".prettierignore", root),
    "utf8",
  );
  const gitIgnore = await readFile(new URL(".gitignore", root), "utf8");
  assert.match(tsconfig, /\.github-workflows-src/);
  assert.match(eslint, /\.github-workflows-src/);
  assert.match(prettierIgnore, /\.github-workflows-src/);
  assert.match(gitIgnore, /\.github-workflows-src/);
});
