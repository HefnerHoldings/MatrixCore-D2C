import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";
import type { Connect, Plugin, ViteDevServer } from "vite";
import { MOCKUP_HUB_TABLE_DDL_SQL } from "../../shared/schema/mockup-hub";

const RESOURCES = new Set(["order-notes", "refund-comments", "article-drafts"]);
const ID_PATTERN = /^[A-Za-z0-9#._-]{1,128}$/;
const MAX_BODY_BYTES = 256 * 1024;

// pg ligger i ROT-prosjektets node_modules. Vite-pluginen kjører i Node-
// prosessen til dev-serveren, så vi kan laste det via createRequire selv om
// `artifacts/mockup-sandbox/package.json` ikke lister `pg` som dependency.
const require = createRequire(
  path.resolve(fileURLToPath(import.meta.url), "..", "..", "..", "package.json"),
);

type PgPool = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
  end: () => Promise<void>;
  on: (event: string, listener: (err: Error) => void) => void;
};

let pool: PgPool | null = null;
let schemaReady: Promise<void> | null = null;

function getPool(): PgPool {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is required for hub-api persistence but was not provided.",
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Pool } = require("pg") as { Pool: new (cfg: { connectionString: string }) => PgPool };
  const created = new Pool({ connectionString });
  created.on("error", (err) => {
    // eslint-disable-next-line no-console
    console.error("[hub-api] postgres pool error:", err.message);
  });
  pool = created;
  return created;
}

function ensureSchema(): Promise<void> {
  if (schemaReady) return schemaReady;
  schemaReady = getPool()
    .query(MOCKUP_HUB_TABLE_DDL_SQL)
    .then(() => undefined)
    .catch((err) => {
      schemaReady = null;
      throw err;
    });
  return schemaReady;
}

async function readRecord(resource: string, id: string): Promise<unknown> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT payload FROM mockup_hub_records WHERE resource = $1 AND record_id = $2",
    [resource, id],
  );
  if (result.rows.length === 0) return null;
  return result.rows[0].payload ?? null;
}

async function writeRecord(resource: string, id: string, value: unknown): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO mockup_hub_records (resource, record_id, payload, updated_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (resource, record_id)
     DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [resource, id, JSON.stringify(value ?? null)],
  );
}

function readJsonBody(req: Connect.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf-8");
      if (!text) return resolve(null);
      try {
        resolve(JSON.parse(text));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

export function hubApiPlugin(): Plugin {
  return {
    name: "hub-api",

    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/__hub/")) return next();

        const parsed = new URL(url, "http://127.0.0.1");
        const segments = parsed.pathname.split("/").filter(Boolean);
        if (segments.length !== 3 || segments[0] !== "__hub") {
          res.statusCode = 404;
          return res.end();
        }

        const resource = segments[1];
        let id: string;
        try {
          id = decodeURIComponent(segments[2]);
        } catch {
          res.statusCode = 400;
          return res.end();
        }

        if (!RESOURCES.has(resource) || !ID_PATTERN.test(id)) {
          res.statusCode = 400;
          return res.end();
        }

        const handle = async () => {
          if (req.method === "GET") {
            const value = await readRecord(resource, id);
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.statusCode = 200;
            return res.end(JSON.stringify(value));
          }
          if (req.method === "PUT") {
            const body = await readJsonBody(req);
            await writeRecord(resource, id, body);
            res.statusCode = 204;
            return res.end();
          }
          res.statusCode = 405;
          res.setHeader("Allow", "GET, PUT");
          return res.end();
        };

        handle().catch((err) => {
          server.config.logger.error(
            `[hub-api] ${(err as Error).message ?? String(err)}`,
          );
          if (!res.headersSent) {
            res.statusCode = 500;
          }
          res.end();
        });
      });
    },
  };
}
