import { readFileSync } from "fs";
import path from "path";
import type { Connect, Plugin, ViteDevServer, PreviewServer } from "vite";

const MOCK_API_DIR = "mock-api";
const ROUTE_PREFIX = "/__mock-api/";
const RESET_PATH = "__reset";
const CONFIG_PATH = "__config";

const ENTITY_FILES: Record<string, string> = {
  orders: "orders.json",
  refunds: "refunds.json",
  customers: "customers.json",
  articles: "articles.json",
  invoices: "invoices.json",
};

type EntityRecord = Record<string, unknown>;
type EntityStore = Record<string, EntityRecord>;
type FieldErrors = Record<string, string>;
type Validator = (id: string, body: unknown) => FieldErrors;

type MiddlewareServer = ViteDevServer | PreviewServer;

const memoryStore: EntityStore = {};

// Task #2385 — global slowness/feil-simulering for prototype-API-et.
// Settes via PUT /__mock-api/__config { delayMs, failRate, failStatus } eller
// per-request via header `x-mock-delay` / `x-mock-fail` / query `?_delay`/`?_fail`.
const simConfig = { delayMs: 0, failRate: 0, failStatus: 500 };

function loadEntityFromDisk(root: string, entity: string): EntityRecord {
  const fileName = ENTITY_FILES[entity];
  const raw = readFileSync(path.join(root, MOCK_API_DIR, fileName), "utf-8");
  return JSON.parse(raw) as EntityRecord;
}

function getEntityData(root: string, entity: string): EntityRecord | null {
  const fileName = ENTITY_FILES[entity];
  if (!fileName) return null;
  if (!memoryStore[entity]) {
    memoryStore[entity] = loadEntityFromDisk(root, entity);
  }
  return memoryStore[entity];
}

function resetMemoryStore(root: string, entity?: string) {
  if (entity) {
    if (ENTITY_FILES[entity]) memoryStore[entity] = loadEntityFromDisk(root, entity);
    return;
  }
  for (const key of Object.keys(memoryStore)) delete memoryStore[key];
  for (const e of Object.keys(ENTITY_FILES)) memoryStore[e] = loadEntityFromDisk(root, e);
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.max(0, Math.min(ms, 10_000))));
}

function parseSimFromUrl(rawUrl: string): { delayMs: number; failStatus: number | null } {
  const q = rawUrl.includes("?") ? new URLSearchParams(rawUrl.slice(rawUrl.indexOf("?") + 1)) : new URLSearchParams();
  const d = Number(q.get("_delay") ?? "");
  const f = Number(q.get("_fail") ?? "");
  return {
    delayMs: Number.isFinite(d) && d > 0 ? d : 0,
    failStatus: Number.isFinite(f) && f >= 400 && f <= 599 ? f : null,
  };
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
  invoices: (_id, body) => {
    const errors: FieldErrors = {};
    if (!isPlainObject(body)) {
      errors._root = "Forventet et objekt med faktura-data.";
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

async function applySimulation(req: Connect.IncomingMessage, res: Parameters<Connect.NextHandleFunction>[1]): Promise<boolean> {
  const rawUrl = req.url ?? "/";
  const fromUrl = parseSimFromUrl(rawUrl);
  const headerDelay = Number(req.headers["x-mock-delay"]);
  const headerFail = Number(req.headers["x-mock-fail"]);

  const totalDelay = (fromUrl.delayMs || 0) + (Number.isFinite(headerDelay) && headerDelay > 0 ? headerDelay : 0) + simConfig.delayMs;
  if (totalDelay > 0) await delay(totalDelay);

  const explicitFail = fromUrl.failStatus ?? (Number.isFinite(headerFail) && headerFail >= 400 && headerFail <= 599 ? headerFail : null);
  if (explicitFail !== null) {
    sendJson(res, explicitFail, { error: "Simulert feil", status: explicitFail, simulated: true });
    return true;
  }
  if (simConfig.failRate > 0 && Math.random() < simConfig.failRate) {
    sendJson(res, simConfig.failStatus, { error: "Simulert feil", status: simConfig.failStatus, simulated: true, failRate: simConfig.failRate });
    return true;
  }
  return false;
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

    // Task #2385 — kontroll-endepunkter: tøm prototype-data + konfigurer
    // slowness/feil-simulering uten å starte serveren på nytt.
    if (segments.length === 1 && segments[0] === RESET_PATH) {
      const method = (req.method ?? "GET").toUpperCase();
      if (method !== "POST" && method !== "DELETE") {
        res.setHeader("Allow", "POST, DELETE");
        sendJson(res, 405, { error: `Method ${method} not allowed` });
        return;
      }
      const q = rawUrl.includes("?") ? new URLSearchParams(rawUrl.slice(rawUrl.indexOf("?") + 1)) : new URLSearchParams();
      const entity = q.get("entity") ?? undefined;
      if (entity !== undefined && !ENTITY_FILES[entity]) {
        sendJson(res, 400, { error: "Unknown entity", entity, known: Object.keys(ENTITY_FILES) });
        return;
      }
      try {
        resetMemoryStore(root, entity);
        sendJson(res, 200, { ok: true, reset: entity ?? "all", entities: Object.keys(ENTITY_FILES) });
      } catch (err) {
        sendJson(res, 500, { error: "Reset failed", detail: String(err) });
      }
      return;
    }

    if (segments.length === 1 && segments[0] === CONFIG_PATH) {
      const method = (req.method ?? "GET").toUpperCase();
      if (method === "GET") {
        sendJson(res, 200, { ...simConfig });
        return;
      }
      if (method === "PUT" || method === "POST") {
        void readJsonBody(req)
          .then((body) => {
            if (isPlainObject(body)) {
              if (typeof body.delayMs === "number" && body.delayMs >= 0) simConfig.delayMs = Math.min(body.delayMs, 10_000);
              if (typeof body.failRate === "number" && body.failRate >= 0 && body.failRate <= 1) simConfig.failRate = body.failRate;
              if (typeof body.failStatus === "number" && body.failStatus >= 400 && body.failStatus <= 599) simConfig.failStatus = body.failStatus;
            }
            sendJson(res, 200, { ...simConfig });
          })
          .catch((err) => sendJson(res, 400, { error: "Bad config", detail: String(err) }));
        return;
      }
      res.setHeader("Allow", "GET, PUT, POST");
      sendJson(res, 405, { error: `Method ${method} not allowed` });
      return;
    }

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

    void (async () => {
      if (await applySimulation(req, res)) return;

      if (method === "GET" || method === "HEAD") {
        if (id === undefined) {
          sendJson(res, 200, { ids: Object.keys(data!) });
          return;
        }
        const record = data![id];
        if (record === undefined) {
          sendJson(res, 404, { error: "Not found", entity, id });
          return;
        }
        sendJson(res, 200, record);
        return;
      }

      if (method === "POST" || method === "PUT" || method === "DELETE") {
        await handleWrite(req, res, data!, entity, id, method);
        return;
      }

      res.setHeader("Allow", "GET, HEAD, POST, PUT, DELETE");
      sendJson(res, 405, { error: `Method ${method} not allowed` });
    })();
  };

  server.middlewares.use(middleware);
}

/**
 * Task #2402 — Sandbox-proxy-laget mot `/__mock-api/` skal kunne slås
 * helt av i produksjonsbygget. Standard er at plugin-en er aktiv i dev
 * og preview, men ved `MOCK_API_DISABLED=1` (eller når plugin-en kalles
 * med `{ enabled: false }`) registreres ingen middleware — dvs.
 * `/__mock-api/*` returnerer 404 og bundle-en inneholder ingen
 * mock-data-veier.
 */
export function mockApiPlugin(options: { enabled?: boolean } = {}): Plugin {
  let root = "";
  const envDisabled = process.env.MOCK_API_DISABLED === "1";
  const enabled = options.enabled ?? !envDisabled;

  return {
    name: "mockup-mock-api",
    enforce: "pre",

    configResolved(config) {
      root = config.root;
    },

    configureServer(viteServer) {
      if (!enabled) return;
      attachMiddleware(viteServer, root);
    },

    configurePreviewServer(previewServer) {
      if (!enabled) return;
      attachMiddleware(previewServer, root);
    },
  };
}
