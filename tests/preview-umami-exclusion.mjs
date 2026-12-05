import path from "node:path";
import { fileURLToPath } from "node:url";

import { assertPreviewDistExcludesProductionUmami } from "./umami-dist-assert.mjs";

const distDir = path.resolve(
  process.argv[2] ??
    path.join(fileURLToPath(new URL("..", import.meta.url)), "dist"),
);

assertPreviewDistExcludesProductionUmami(distDir);
console.log("preview-umami-exclusion: ok");
