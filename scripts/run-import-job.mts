#!/usr/bin/env tsx
import "dotenv/config";
import { processPendingImportJobs } from "../server/services/store-import/index.js";

async function main() {
  console.log("Starter behandling av ventende import-jobber...");
  await processPendingImportJobs();
  console.log("Ferdig med én runde.");
}

main().catch((err) => {
  console.error("Feil:", err);
  process.exit(1);
});
