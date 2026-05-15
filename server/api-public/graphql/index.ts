// Task #2304 — /api/v1/graphql endpoint.
//
// Auth: gjenbruker requireBaasKey (API-nøkkel ELLER OAuth access-token).
// Persisted queries: i prod aksepteres kun queries hvis SHA-256-hash er
// registrert i `baas_persisted_queries` for tenant-en. Klienten kan
// enten sende { query, persist: true } første gang (registrerer) eller
// { hash } for å trigge en allerede-registrert query.
import type { Express, Request, Response } from "express";
import { parse, validate, execute, specifiedRules, type DocumentNode } from "graphql";
import { sql } from "drizzle-orm";
import { createHash } from "crypto";
import { db } from "../../db";
import { requireBaasKey, requireScope as _requireScope } from "../middleware/api-key-auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { sendProblem } from "../middleware/problem-details";
import { baasGraphqlSchema, createLoaders, type GraphqlContext } from "./schema";
import { baasPersistedQueries } from "@shared/schema";

const COST_CAP_DEFAULT = 1000;
const QUERY_DEPTH_CAP = 12;

// Maks selection-set-dybde — beskytter mot pathologisk dype queries
// (cost-cap fanger bredde, depth-limit fanger dybde).
function depthLimit(max: number) {
  return (context: { reportError: (e: Error) => void; getDocument: () => DocumentNode }) => ({
    Field: {
      enter() {
        const doc = context.getDocument();
        let maxDepth = 0;
        const visit = (node: { selectionSet?: { selections: unknown[] } }, d: number): void => {
          if (d > maxDepth) maxDepth = d;
          const ss = node.selectionSet;
          if (!ss) return;
          for (const sel of ss.selections as Array<{ selectionSet?: { selections: unknown[] } }>) {
            if (sel.selectionSet) visit(sel, d + 1);
          }
        };
        for (const def of doc.definitions) {
          if ((def as { kind?: string }).kind === "OperationDefinition") {
            visit(def as never, 1);
          }
        }
        if (maxDepth > max) {
          context.reportError(new Error(`Query depth ${maxDepth} exceeds cap ${max}`));
        }
      },
    },
  });
}

function hashQuery(q: string): string {
  return createHash("sha256").update(q.trim()).digest("hex");
}

export function registerGraphqlV1(app: Express): void {
  app.post(
    "/api/v1/graphql",
    requireBaasKey,
    rateLimitMiddleware,
    async (req: Request, res: Response) => {
      try {
        const ctx = req.apiContext!;
        const isProd = process.env.NODE_ENV === "production";
        const body = (req.body ?? {}) as {
          query?: string;
          hash?: string;
          variables?: Record<string, unknown>;
          operationName?: string;
          persist?: boolean;
        };

        let query = body.query ?? null;
        const hash = body.hash ?? (query ? hashQuery(query) : null);
        if (!hash) {
          return sendProblem(res, {
            type: "https://matrixcore.app/errors/bad_request",
            title: "Missing query or hash",
            status: 400,
            code: "missing_query",
            instance: req.originalUrl,
          });
        }

        // Persisted-query-oppslag.
        const persistedRows = await db.execute(sql`
          SELECT query FROM baas_persisted_queries
          WHERE tenant_id = ${ctx.tenantId} AND hash = ${hash} LIMIT 1
        `);
        const persistedRow = ((persistedRows as unknown as { rows?: Array<{ query: string }> }).rows ?? [])[0];

        if (persistedRow) {
          query = persistedRow.query;
          db.execute(sql`
            UPDATE baas_persisted_queries SET last_used_at = NOW()
            WHERE tenant_id = ${ctx.tenantId} AND hash = ${hash}
          `).catch(() => {});
        } else {
          if (!query) {
            return sendProblem(res, {
              type: "https://matrixcore.app/errors/persisted_not_found",
              title: "Persisted query not found",
              status: 404,
              code: "persisted_query_not_found",
              instance: req.originalUrl,
            });
          }
          if (isProd && !body.persist) {
            return sendProblem(res, {
              type: "https://matrixcore.app/errors/forbidden",
              title: "Ad-hoc queries not allowed in production",
              status: 403,
              code: "ad_hoc_query_blocked",
              detail: "Register the query first by sending { query, persist: true }.",
              instance: req.originalUrl,
            });
          }
          if (body.persist) {
            // UPSERT — idempotent registrering.
            const name = body.operationName ?? null;
            await db.insert(baasPersistedQueries).values({
              tenantId: ctx.tenantId, hash, query, name,
            } as never).onConflictDoNothing();
          }
        }

        // Parse + validate.
        let document: DocumentNode;
        try {
          document = parse(query!);
        } catch (err) {
          return res.status(400).json({ errors: [{ message: (err as Error).message }] });
        }
        const validationErrors = validate(baasGraphqlSchema, document, [
          ...specifiedRules,
          depthLimit(QUERY_DEPTH_CAP) as never,
        ]);
        if (validationErrors.length) {
          return res.status(400).json({ errors: validationErrors.map((e) => ({ message: e.message })) });
        }

        const gqlCtx: GraphqlContext = {
          tenantId: ctx.tenantId,
          scopes: ctx.scopes,
          loaders: createLoaders(ctx.tenantId),
          cost: { value: 0, cap: COST_CAP_DEFAULT },
        };
        const result = await execute({
          schema: baasGraphqlSchema,
          document,
          contextValue: gqlCtx,
          variableValues: body.variables ?? {},
          operationName: body.operationName,
        });
        res.setHeader("X-Graphql-Cost", String(gqlCtx.cost.value));
        res.json(result);
      } catch (err) {
        res.status(500).json({ errors: [{ message: (err as Error).message }] });
      }
    },
  );

  // Lar klienter oppdage hvilke queries som ER persisted (debug/admin).
  app.get(
    "/api/v1/graphql/persisted",
    requireBaasKey,
    async (req: Request, res: Response) => {
      const ctx = req.apiContext!;
      const r = await db.execute(sql`
        SELECT hash, name, created_at, last_used_at FROM baas_persisted_queries
        WHERE tenant_id = ${ctx.tenantId} ORDER BY created_at DESC LIMIT 200
      `);
      res.json({ data: (r as unknown as { rows?: unknown[] }).rows ?? [] });
    },
  );
}
