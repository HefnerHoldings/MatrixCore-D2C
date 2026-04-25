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

type EntityRecord = Record<string, unknown>;
type EntityStore = Record<string, EntityRecord>;
type FieldErrors = Record<string, string>;
type Validator = (id: string, body: unknown) => FieldErrors;

type MiddlewareServer = ViteDevServer | PreviewServer;

const memoryStore: EntityStore = {};

function getEntityData(root: string, entity: string): EntityRecord | null {
  const fileName = ENTITY_FILES[entity];
  if (!fileName) return null;
  if (!memoryStore[entity]) {
    const raw = readFileSync(path.join(root, MOCK_API_DIR, fileName), "utf-8");
    memoryStore[entity] = JSON.parse(raw) as EntityRecord;
  }
  return memoryStore[entity];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown, min = 1): boolean {
  return typeof v === "string" && v.trim().length >= min;
}

const validators: Record<string, Validator> = {
  articles: (_id, body) => {
    const errors: FieldErrors = {};
    if (!isPlainObject(body)) {
      errors._root = "Forventet et objekt med artikkel-data.";
      return errors;
    }
    if (!isNonEmptyString(body.tittel, 3)) {
      errors.tittel = "Tittelen må være minst 3 tegn.";
    }
    if (!Array.isArray(body.avsnitt) || body.avsnitt.length === 0) {
      errors.avsnitt = "Artikkelen må ha minst ett avsnitt.";
    } else {
      const tomme = (body.avsnitt as unknown[]).every(
        (p) => typeof p !== "string" || p.trim().length === 0,
      );
      if (tomme) errors.avsnitt = "Alle avsnitt er tomme.";
    }
    return errors;
  },
  refunds: (_id, body) => {
    const errors: FieldErrors = {};
    if (!isPlainObject(body)) {
      errors._root = "Forventet et objekt med refusjons-data.";
      return errors;
    }
    if (!Array.isArray(body.linjer) || body.linjer.length === 0) {
      errors.linjer = "Minst én linje må være valgt for refusjon.";
    } else {
      const valgt = (body.linjer as unknown[]).some(
        (l) =>
          isPlainObject(l) &&
          l.valgt === true &&
          typeof l.antall === "string" &&
          Number(l.antall) > 0,
      );
      if (!valgt) errors.linjer = "Velg minst én linje med antall over 0.";
    }
    if (!isNonEmptyString(body.kommentar, 5)) {
      errors.kommentar = "Skriv en kommentar (minst 5 tegn) til kunden.";
    }
    if (
      typeof body.arsakValgt !== "string" ||
      body.arsakValgt === "Velg årsak"
    ) {
      errors.arsakValgt = "Velg en refusjonsårsak.";
    }
    return errors;
  },
  customers: (_id, body) => {
    const errors: FieldErrors = {};
    if (!isPlainObject(body)) {
      errors._root = "Forventet et objekt med kunde-data.";
      return errors;
    }
    if (Array.isArray(body.interaksjoner)) {
      const ugyldig = (body.interaksjoner as unknown[]).find(
        (it) => isPlainObject(it) && !isNonEmptyString(it.tekst, 2),
      );
      if (ugyldig) {
        errors.interaksjoner = "Notatet må være minst 2 tegn.";
      }
    }
    return errors;
  },
  orders: (_id, body) => {
    const errors: FieldErrors = {};
    if (!isPlainObject(body)) {
      errors._root = "Forventet et objekt med ordre-data.";
    }
    return errors;
  },
};

function readJsonBody(req: Connect.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve(null);
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString("utf-8");
        resolve(raw.length === 0 ? null : JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: Parameters<Connect.NextHandleFunction>[1], status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function handleWrite(
  req: Connect.IncomingMessage,
  res: Parameters<Connect.NextHandleFunction>[1],
  data: EntityRecord,
  entity: string,
  id: string | undefined,
  method: string,
) {
  if (id === undefined) {
    sendJson(res, 400, { error: "Missing id in path" });
    return;
  }

  if (method === "DELETE") {
    if (!(id in data)) {
      sendJson(res, 404, { error: "Not found", entity, id });
      return;
    }
    delete data[id];
    sendJson(res, 200, { ok: true, entity, id });
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: "Ugyldig JSON i forespørselen", detail: String(err) });
    return;
  }

  const validate = validators[entity];
  if (validate) {
    const fieldErrors = validate(id, body);
    if (Object.keys(fieldErrors).length > 0) {
      sendJson(res, 400, { error: "Validation failed", fieldErrors });
      return;
    }
  }

  if (method === "POST" && id in data) {
    sendJson(res, 409, {
      error: "Konflikt — id finnes allerede",
      fieldErrors: { _root: `«${id}» finnes allerede. Bruk PUT for å oppdatere.` },
    });
    return;
  }

  data[id] = body as EntityRecord[string];
  sendJson(res, method === "POST" ? 201 : 200, data[id]);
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

    let data: EntityRecord | null;
    try {
      data = getEntityData(root, entity);
    } catch (err) {
      sendJson(res, 500, { error: `Failed to read ${entity} data`, detail: String(err) });
      return;
    }

    if (!data) {
      sendJson(res, 404, { error: "Unknown entity" });
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();
    const id = rawId === undefined ? undefined : decodeURIComponent(rawId);

    if (method === "GET" || method === "HEAD") {
      if (id === undefined) {
        sendJson(res, 200, { ids: Object.keys(data) });
        return;
      }
      const record = data[id];
      if (record === undefined) {
        sendJson(res, 404, { error: "Not found", entity, id });
        return;
      }
      sendJson(res, 200, record);
      return;
    }

    if (method === "POST" || method === "PUT" || method === "DELETE") {
      void handleWrite(req, res, data, entity, id, method);
      return;
    }

    res.setHeader("Allow", "GET, HEAD, POST, PUT, DELETE");
    sendJson(res, 405, { error: `Method ${method} not allowed` });
  };

  server.middlewares.use(middleware);
}

export interface MockApiPluginOptions {
  /** Absolute path to directory containing mock-api/ subfolder. Defaults to vite root. */
  mockApiRoot?: string;
}

export function mockApiPlugin(options: MockApiPluginOptions = {}): Plugin {
  let root = options.mockApiRoot ?? "";

  return {
    name: "mockup-mock-api",
    enforce: "pre",

    configResolved(config) {
      if (!options.mockApiRoot) {
        root = config.root;
      }
    },

    configureServer(viteServer) {
      attachMiddleware(viteServer, root);
    },

    configurePreviewServer(previewServer) {
      attachMiddleware(previewServer, root);
    },
  };
}
