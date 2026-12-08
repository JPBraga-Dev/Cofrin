import { vi } from "vitest";
import { database } from "../src/data/databaseContext.js";
import { demoDatabase } from "./fixtures/demoSeed.js";

// Legacy file/media adapters exist only in isolated regression tests, never in the application.
vi.mock("../src/services/avatarStorage.js", async () => import("./helpers/legacyMedia.js"));
Object.assign(database, structuredClone(demoDatabase));
