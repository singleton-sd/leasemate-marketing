// Checks the site in dist/ before it is deployed: the analytics file must have
// the production Umami website id. `pages.yml` runs it on the downloaded build.
// Give another folder as the first argument to check that one.
import { fileURLToPath } from "node:url";

import { assertProductionDistIncludesUmami } from "./umami-dist-assert.mjs";

assertProductionDistIncludesUmami(
  process.argv[2] ?? fileURLToPath(new URL("../dist", import.meta.url)),
);
console.log("The production build has the Umami website id.");
