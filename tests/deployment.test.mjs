import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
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
  // The action's default is true, which overwrites a commit pushed meanwhile.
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
  assert.match(workflow, /pnpm test:umami\n/);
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
  const ci = await readFile(new URL(".github/workflows/ci.yml", root), "utf8");
  assert.match(ciJob(ci, "site-checks"), /run: pnpm test:lead-forms\n/);
});

test("a production build without the Umami website id is not deployed", async () => {
  const pages = await readFile(
    new URL(".github/workflows/pages.yml", root),
    "utf8",
  );
  const umami = ciJob(pages, "umami");
  // On the downloaded build, before anything can build another one.
  assert.match(
    umami,
    /name: pages-dist\n {10}path: dist\n(?: {6}#.*\n)* {6}- name: .*\n {8}run: pnpm test:umami:dist\n(?= {6}- )/,
  );
  assert.doesNotMatch(umami, /continue-on-error/);
  const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
  assert.equal(
    pkg.scripts["test:umami:dist"],
    "node tests/umami-production-dist.mjs",
  );
});

test("Husky hooks keep LF line endings", async () => {
  const attributes = await readFile(new URL(".gitattributes", root), "utf8");
  assert.match(attributes, /^\.husky\/\* text eol=lf$/m);
});

test("pull requests are not deployed and read no App Configuration", async () => {
  await assert.rejects(
    access(new URL(".github/workflows/preview.yml", root)),
    /ENOENT/,
  );
  const folder = new URL(".github/workflows/", root);
  for (const name of await readdir(folder)) {
    // Without comments and quotes, so every spelling of a key looks the same.
    const workflow = (await readFile(new URL(name, folder), "utf8"))
      .replace(/(^|[ \t])#.*$/gm, "")
      .replace(/["']/g, "");
    // The only workflow that deploys. It runs on main only.
    if (name === "pages.yml") {
      assert.doesNotMatch(workflow, /\bpull_request|workflow_run/, name);
      continue;
    }
    const writes = (yaml) => yaml.match(/[\w-]+:\s*write\b|write-all/g) ?? [];
    const writers = workflowJobs(workflow).flatMap((job) =>
      writes(job.body).map((grant) => `${job.name} ${grant}`),
    );
    // The screenshots job may write: it runs no pull request code.
    assert.deepEqual(
      writers,
      name === "visual.yml"
        ? [
            "visual pull-requests: write",
            "screenshots contents: write",
            "screenshots pull-requests: write",
          ]
        : [],
      name,
    );
    // None outside a job either.
    assert.equal(writes(workflow).length, writers.length, name);
    assert.doesNotMatch(workflow, /id-token/, name);
    assert.doesNotMatch(workflow, /app-config/, name);
    assert.doesNotMatch(workflow, /preview_base_path|mode:\s*preview/, name);
    assert.doesNotMatch(
      workflow,
      /pr-preview-action|github-pages-deploy-action/,
      name,
    );
    assert.doesNotMatch(workflow, /pull_request_target/, name);
    assert.doesNotMatch(workflow, /secrets[.:]/, name);
    assert.doesNotMatch(workflow, /vars\.PUBLIC_/, name);
  }
});

test("pull requests run every browser check on test values", async () => {
  const workflow = await readFile(
    new URL(".github/workflows/ci.yml", root),
    "utf8",
  );
  const job = ciJob(workflow, "site-checks");
  assert.match(job, /^ {4}if: github\.event_name == 'pull_request'$/m);
  assert.match(job, /^ {4}permissions:\n {6}contents: read\n {4}env:/m);
  assert.match(job, /persist-credentials:\s*false/);
  assert.match(
    job,
    /uses:\s*singleton-sd\/\.github\/actions\/setup-pnpm-node@v1/,
  );
  assert.match(job, /PUBLIC_TURNSTILE_SITE_KEY: 1x00000000000000000000AA$/m);
  assert.doesNotMatch(job, /PUBLIC_UMAMI_WEBSITE_ID/);
  for (const script of ["seo", "a11y", "lead-forms", "chatwoot", "umami"]) {
    assert.match(job, new RegExp(`run: pnpm test:${script}\\n`));
  }
  assert.match(
    job,
    /- name: SEO metadata checks with lead intake on\n {8}env:\n {10}PUBLIC_LEAD_INTAKE_ENABLED: "true"\n {8}run: pnpm build && pnpm test:seo\n {6}- name: Accessibility checks with lead intake on\n {8}run: pnpm test:a11y/,
  );
});

test("visual review uses the shared workflows at @v1", async () => {
  const workflow = await readFile(
    new URL(".github/workflows/visual.yml", root),
    "utf8",
  );
  assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
  // Labels must start a run, or visual-accepted would never clear the gate.
  assert.match(
    workflow,
    /types: \[opened, reopened, synchronize, closed, labeled, unlabeled\]/,
  );
  // A filter would skip the gate for some changes.
  assert.doesNotMatch(workflow, /^ {4}(paths|branches)(-ignore)?:/m);
  const visual = ciJob(workflow, "visual");
  assert.match(
    visual,
    /uses: singleton-sd\/\.github\/\.github\/workflows\/pages-visual\.yml@v1$/m,
  );
  // No inputs: dry_run would let the gate pass on any change.
  assert.doesNotMatch(visual, /^ {4}(with|if|continue-on-error):/m);
  const screenshots = ciJob(workflow, "screenshots");
  assert.match(screenshots, /^ {4}needs: visual$/m);
  // The images are needed most when the gate fails.
  assert.match(screenshots, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m);
  assert.match(
    screenshots,
    /uses: singleton-sd\/\.github\/\.github\/workflows\/pages-visual-images\.yml@v1$/m,
  );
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
  assert.match(template, /visual-accepted/);
  assert.match(deployment, /visual-review/);
  assert.match(deployment, /each interaction state/);
});

function ciJob(yaml, name) {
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

test("Pages push jobs check out a git workspace before JamesIves", async () => {
  const pages = await readFile(
    new URL(".github/workflows/pages.yml", root),
    "utf8",
  );
  const pushJobs = workflowJobs(pages).filter((job) =>
    /JamesIves\/github-pages-deploy-action/.test(job.body),
  );
  assert.equal(pushJobs.length, 1, "expected one deploy job");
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
  const names = ["ci.yml", "pages.yml", "visual.yml"];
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
  assert.match(readme, /`visual\.yml`/);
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
