import { readFileSync } from "fs";
import path from "path";
import type { Connect, Plugin, ViteDevServer, PreviewServer } from "vite";

const MOCK_API_DIR = "mock-api";
const ROUTE_PREFIX = "/__mock-api/";

const ENTITY_FILES: Record<string, string> = {
  orders: "orders.json",
  refunds: "refunds.json",
  customers: "customers.json",
  articles: "articles.json",
};

type MiddlewareServer = ViteDevServer | PreviewServer;

function loadEntity(root: string, entity: string): Record<string, unknown> | null {
  const fileName = ENTITY_FILES[entity];
  if (!fileName) return null;
  const fullPath = path.join(root, MOCK_API_DIR, fileName);
  const raw = readFileSync(fullPath, "utf-8");
  return JSON.parse(raw) as Record<string, unknown>;
}

function attachMiddleware(server: MiddlewareServer, root: string) {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const rawUrl = req.url ?? "/";
    const idx = rawUrl.indexOf(ROUTE_PREFIX);
    if (idx === -1) {
      next();
      return;
    }

    const after = rawUrl.slice(idx + ROUTE_PREFIX.length).split("?")[0];
    const segments = after.split("/").filter(Boolean);
    if (segments.length < 1 || segments.length > 2) {
      next();
      return;
    }

    const [entity, rawId] = segments;

    if (!ENTITY_FILES[entity]) {
      next();
      return;
    }

    let data: Record<string, unknown> | null;
    try {
      data = loadEntity(root, entity);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: `Failed to read ${entity} data`, detail: String(err) }));
      return;
    }

    if (!data) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Unknown entity" }));
      return;
    }

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");

    if (rawId === undefined) {
      res.statusCode = 200;
      res.end(JSON.stringify({ ids: Object.keys(data) }));
      return;
    }

    const id = decodeURIComponent(rawId);
    const record = (data as Record<string, unknown>)[id];

    if (record === undefined) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "Not found", entity, id }));
      return;
    }

    res.statusCode = 200;
    res.end(JSON.stringify(record));
  };

  server.middlewares.use(middleware);
}

export function mockApiPlugin(): Plugin {
  let root = "";

  return {
    name: "mockup-mock-api",
    enforce: "pre",

    configResolved(config) {
      root = config.root;
    },

    configureServer(viteServer) {
      attachMiddleware(viteServer, root);
    },

    configurePreviewServer(previewServer) {
      attachMiddleware(previewServer, root);
    },
  };
}
