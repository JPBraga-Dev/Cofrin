// Isolated browser-test harness. Never used by npm start / npm run dev.
import { app } from "../src/app.js";
import { database } from "../src/data/databaseContext.js";
import { demoDatabase } from "./fixtures/demoSeed.js";
if (process.env.NODE_ENV !== "test") throw new Error("Este servidor só pode executar em testes.");
Object.assign(database, structuredClone(demoDatabase));
const server = app.listen(Number(process.env.PORT ?? 3001), "127.0.0.1");
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => server.close());
