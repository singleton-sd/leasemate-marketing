import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { CmsField } from "../src/content/schemas/cms.ts";
import { pageCmsEntries } from "../src/content/schemas/cms-registry.ts";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const outPath = path.join(rootDir, "public/admin/config.yml");

function yamlQuote(value: string): string {
  if (/[:#,\n]|^[\s-]/.test(value) || value.includes("'")) {
    return JSON.stringify(value);
  }
  return value;
}

function serializeField(field: CmsField, indent = 10): string {
  const pad = " ".repeat(indent);
  const lines = [
    `${pad}- label: ${yamlQuote(field.label)}`,
    `${pad}  name: ${field.name}`,
    `${pad}  widget: ${field.widget}`,
  ];

  if (field.required === false) {
    lines.push(`${pad}  required: false`);
  }
  if (field.hint) {
    lines.push(`${pad}  hint: ${yamlQuote(field.hint)}`);
  }
  if (field.default !== undefined) {
    const defaultValue =
      typeof field.default === "string"
        ? yamlQuote(field.default)
        : String(field.default);
    lines.push(`${pad}  default: ${defaultValue}`);
  }
  if (field.value_type) {
    lines.push(`${pad}  value_type: ${field.value_type}`);
  }
  if (field.min !== undefined) {
    lines.push(`${pad}  min: ${field.min}`);
  }
  if (field.options) {
    lines.push(
      `${pad}  options: [${field.options.map((o) => yamlQuote(o)).join(", ")}]`,
    );
  }
  if (field.fields) {
    lines.push(`${pad}  fields:`);
    for (const child of field.fields) {
      lines.push(serializeInlineField(child, indent + 4));
    }
  }

  return lines.join("\n");
}

function serializeInlineField(field: CmsField, indent: number): string {
  const pad = " ".repeat(indent);
  const attrs = [
    `label: ${yamlQuote(field.label)}`,
    `name: ${field.name}`,
    `widget: ${field.widget}`,
  ];
  if (field.required === false) {
    attrs.push("required: false");
  }
  if (field.hint) {
    attrs.push(`hint: ${yamlQuote(field.hint)}`);
  }
  if (field.default !== undefined) {
    attrs.push(
      `default: ${typeof field.default === "string" ? yamlQuote(field.default) : field.default}`,
    );
  }
  if (field.options) {
    attrs.push(
      `options: [${field.options.map((o) => yamlQuote(o)).join(", ")}]`,
    );
  }
  return `${pad}- { ${attrs.join(", ")} }`;
}

function serializePageFiles(): string {
  const lines = pageCmsEntries.map((entry) => {
    const fieldBlock = entry.fields
      .map((field) => serializeField(field))
      .join("\n");
    return [
      "      - label: " + yamlQuote(entry.label),
      `        file: ${entry.file}`,
      `        name: ${entry.name}`,
      "        fields:",
      fieldBlock,
      "          - label: Body",
      "            name: body",
      "            widget: markdown",
      "            hint: Press Enter for a new paragraph. A line break with Shift+Enter does not show on the site.",
    ].join("\n");
  });

  return lines.join("\n");
}

const config = `backend:
  name: github
  repo: singleton-sd/leasemate-marketing
  branch: main
  # Shared CMS login on the Singleton SD API gateway; callback https://api.singletonsd.com/v1/cms-auth/callback
  base_url: https://api.singletonsd.com
  auth_endpoint: v1/cms-auth/auth

# Saving a page opens a pull request. Some other actions still commit to main,
# such as renaming a file or deleting a folder in the media library.
publish_mode:
  type: editorial_workflow
  # Otherwise a draft without a required field fails the build.
  allow_incomplete_drafts: false

site_url: https://leasemate.singletonsd.com
display_url: https://leasemate.singletonsd.com

media_folder: public/uploads
public_folder: /uploads
# Without this, a file keeps a name such as "Photo #1.png", and "#" breaks its
# address.
media_libraries:
  default:
    config:
      slugify_filename: true

# Without this, an empty optional field is saved as "", which fails the build.
output:
  omit_empty_optional_fields: true

collections:
  - name: pages
    label: Pages
    files:
${serializePageFiles()}
`;

writeFileSync(outPath, config, "utf8");
console.log(`Generated ${outPath}`);
