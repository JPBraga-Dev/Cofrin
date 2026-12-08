import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
// Fixed generated directory: prevents removed local adapters/fixtures remaining in dist.
await rm(fileURLToPath(new URL("../backend/dist/", import.meta.url)), { recursive: true, force: true });
