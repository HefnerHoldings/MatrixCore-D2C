import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import type { Connect, Plugin, ViteDevServer, PreviewServer } from "vite";

const RESOURCES = new Set(["order-notes", "refund-comments", "article-drafts"]);
const ID_PATTERN = /^[A-Za-z0-9#._-]{1,128}$/;
const MAX_BODY_BYTES = 256 * 1024;
const STORAGE_SUBPATH = "node_modules/.cache/mockup-hub/state.json";

type Resource = string;
type RecordId = string;
type Store = Record<Resource, Record<RecordId, unknown>>;

function readStore(file: string): Store {
  if (!existsSync(file)) return {};
  try {
    const raw = readFileSync(file, "utf-8");
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Store;
    }
    return {};
  } catch {
    return {};
  }
}

function writeStore(file: string, store: Store): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(store, null, 2));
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

export interface HubApiPluginOptions {
  /** Absolute path to project root that contains node_modules/. Defaults to vite root. */
  storageRoot?: string;
}

export function hubApiPlugin(options: HubApiPluginOptions = {}): Plugin {
  let storageFile = path.resolve(options.storageRoot ?? process.cwd(), STORAGE_SUBPATH);

  return {
    name: "hub-api",

    configResolved(config) {
      if (!options.storageRoot) {
        storageFile = path.resolve(config.root, STORAGE_SUBPATH);
      }
    },

    configureServer(server: ViteDevServer) {
      attachHubMiddleware(server, () => storageFile);
    },

    configurePreviewServer(server: PreviewServer) {
      attachHubMiddleware(server, () => storageFile);
    },
  };
}

function attachHubMiddleware(
  server: ViteDevServer | PreviewServer,
  getStorageFile: () => string,
): void {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = req.url ?? "";
    if (!url.startsWith("/__hub/")) return next();
    const storageFile = getStorageFile();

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
        const store = readStore(storageFile);
        const value = store[resource]?.[id] ?? null;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.statusCode = 200;
        return res.end(JSON.stringify(value));
      }
      if (req.method === "PUT") {
        const body = await readJsonBody(req);
        const store = readStore(storageFile);
        if (!store[resource]) store[resource] = {};
        store[resource][id] = body;
        writeStore(storageFile, store);
        res.statusCode = 204;
        return res.end();
      }
      res.statusCode = 405;
      res.setHeader("Allow", "GET, PUT");
      return res.end();
    };

    handle().catch((err) => {
      const logger = "config" in server ? server.config.logger : undefined;
      logger?.error(`[hub-api] ${(err as Error).message ?? String(err)}`);
      if (!res.headersSent) {
        res.statusCode = 500;
      }
      res.end();
    });
  };

  server.middlewares.use(middleware);
}
