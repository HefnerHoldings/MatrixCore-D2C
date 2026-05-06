import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  // Task #605: `migrations/`-mappen er fjernet og migrasjonsbasert flyt
  // er skrudd av — `shared/schema/*` + `npm run db:push` er eneste
  // synkkanal. Vi må fortsatt sette `out` til en ekte path siden
  // drizzle-kit dropper diff-artefakter dit under `push`; pek den til
  // en gitignored tmp-mappe slik at autogenererte SQL-filer ikke
  // pollerer kildetreet på nytt.
  out: "./.drizzle-tmp",
  schema: "./shared/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
