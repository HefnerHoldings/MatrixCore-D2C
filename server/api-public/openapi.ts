// Auto-generated OpenAPI 3.1 spec for /api/v1/*. Hand-rolled to avoid
// adding a new build-time dependency; mirrors the Zod schemas in the
// route files. Served at /api/v1/docs/openapi.json + Scalar viewer at
// /api/v1/docs.
import type { Express, Request, Response } from "express";
import { BAAS_EVENT_TYPES, BAAS_SCOPES } from "@shared/schema";

function buildOpenApi(baseUrl: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "MatrixCORE Public API",
      version: "1.0.0-mvp",
      description:
        "Tenant-scoped REST API. Authenticate with `Authorization: Bearer mck_live_…` (or `mck_test_…`). " +
        "Mutating endpoints require an `Idempotency-Key` header. Errors follow RFC 7807 (`application/problem+json`).",
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        ApiKeyBearer: { type: "http", scheme: "bearer", bearerFormat: "mck_live_…" },
        OAuth2: {
          type: "oauth2",
          description:
            "OAuth 2.0 authorization-code flow med PKCE (RFC 7636) + refresh-rotation " +
            "(RFC 6749/6750/7009). Client_credentials støttes for confidential klienter. " +
            "Tokens revokeres ved /api/v1/oauth/revoke. Refresh-token replay revokerer hele chainet.",
          flows: {
            authorizationCode: {
              authorizationUrl: "/api/v1/oauth/authorize",
              tokenUrl: "/api/v1/oauth/token",
              refreshUrl: "/api/v1/oauth/token",
              scopes: Object.fromEntries(BAAS_SCOPES.map((s) => [s, s])),
            },
            clientCredentials: {
              tokenUrl: "/api/v1/oauth/token",
              scopes: Object.fromEntries(BAAS_SCOPES.map((s) => [s, s])),
            },
          },
        },
      },
      schemas: {
        Problem: {
          type: "object",
          properties: {
            type: { type: "string" },
            title: { type: "string" },
            status: { type: "integer" },
            code: { type: "string" },
            detail: { type: "string" },
            instance: { type: "string" },
            errors: {
              type: "array",
              items: {
                type: "object",
                properties: { field: { type: "string" }, message: { type: "string" } },
              },
            },
          },
        },
        Order: {
          type: "object",
          properties: {
            id: { type: "string" },
            tenant_id: { type: "string" },
            status: { type: "string" },
            email: { type: "string" },
            phone: { type: "string" },
            first_name: { type: "string" },
            last_name: { type: "string" },
            currency: { type: "string" },
            order_value_ore: { type: "integer" },
            created_at: { type: "string", format: "date-time" },
          },
        },
        OrderInput: {
          type: "object",
          required: ["email", "phone", "firstName", "lastName", "orderValueOre"],
          properties: {
            email: { type: "string", format: "email" },
            phone: { type: "string" },
            firstName: { type: "string" },
            lastName: { type: "string" },
            address: { type: "string" },
            zipCode: { type: "string" },
            city: { type: "string" },
            currency: { type: "string", default: "NOK" },
            orderValueOre: { type: "integer", minimum: 0 },
            status: { type: "string", enum: ["pending", "processing", "completed", "cancelled"] },
            items: {
              type: "array",
              items: {
                type: "object",
                required: ["name", "quantity", "priceOre"],
                properties: {
                  productId: { type: "string" },
                  sku: { type: "string" },
                  name: { type: "string" },
                  quantity: { type: "integer", minimum: 1 },
                  priceOre: { type: "integer", minimum: 0 },
                },
              },
            },
          },
        },
        Product: {
          type: "object",
          properties: {
            id: { type: "string" },
            tenant_id: { type: "string" },
            brand_id: { type: "string" },
            name: { type: "string" },
            slug: { type: "string" },
            status: { type: "string" },
            base_price_ore: { type: "integer" },
            currency: { type: "string" },
          },
        },
        Customer: {
          type: "object",
          properties: {
            id: { type: "string" },
            tenant_id: { type: "string" },
            email: { type: "string" },
            phone: { type: "string" },
            first_name: { type: "string" },
            last_name: { type: "string" },
          },
        },
        Inventory: {
          type: "object",
          properties: {
            sku: { type: "string" },
            stock_quantity: { type: "integer" },
            low_stock_threshold: { type: "integer" },
            stock_status: { type: "string" },
            version: { type: "integer" },
          },
        },
        WebhookEndpoint: {
          type: "object",
          properties: {
            id: { type: "string" },
            url: { type: "string", format: "uri" },
            event_types: { type: "array", items: { type: "string", enum: ["*", ...BAAS_EVENT_TYPES] } },
            enabled: { type: "boolean" },
          },
        },
      },
      parameters: {
        Limit: { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
        Cursor: { name: "cursor", in: "query", schema: { type: "string" } },
        Fields: { name: "fields", in: "query", schema: { type: "string" }, description: "Comma-separated sparse fieldset" },
        Expand: { name: "expand", in: "query", schema: { type: "string" } },
        IdempotencyKey: { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string" } },
      },
      responses: {
        Problem: {
          description: "RFC 7807 problem details",
          content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } },
        },
      },
    },
    security: [
      { ApiKeyBearer: [] },
      { OAuth2: [...BAAS_SCOPES] },
    ],
    tags: [
      { name: "Orders" }, { name: "Products" }, { name: "Customers" }, { name: "Inventory" },
      { name: "Webhooks" }, { name: "OAuth" },
    ],
    paths: {
      "/api/v1/orders": {
        get: {
          tags: ["Orders"], summary: "List orders",
          parameters: [
            { $ref: "#/components/parameters/Limit" },
            { $ref: "#/components/parameters/Cursor" },
            { $ref: "#/components/parameters/Fields" },
            { name: "filter[status]", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "OK" }, "401": { $ref: "#/components/responses/Problem" } },
        },
        post: {
          tags: ["Orders"], summary: "Create order (idempotent)",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/OrderInput" } } } },
          responses: {
            "201": { description: "Created", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } },
            "409": { $ref: "#/components/responses/Problem" },
            "422": { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/api/v1/orders/{id}": {
        get: {
          tags: ["Orders"], summary: "Get order",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" }, "404": { $ref: "#/components/responses/Problem" } },
        },
      },
      "/api/v1/products": {
        get: { tags: ["Products"], summary: "List products", responses: { "200": { description: "OK" } } },
        post: {
          tags: ["Products"], summary: "Create product (idempotent)",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "201": { description: "Created" } },
        },
      },
      "/api/v1/products/{id}": {
        get: {
          tags: ["Products"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" }, "404": { $ref: "#/components/responses/Problem" } },
        },
        patch: {
          tags: ["Products"], parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { $ref: "#/components/parameters/IdempotencyKey" },
          ],
          responses: { "200": { description: "OK" } },
        },
      },
      "/api/v1/customers": {
        get: { tags: ["Customers"], summary: "List customers", responses: { "200": { description: "OK" } } },
        post: {
          tags: ["Customers"], summary: "Create customer",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "201": { description: "Created" } },
        },
      },
      "/api/v1/customers/{id}": {
        get: {
          tags: ["Customers"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
      },
      "/api/v1/inventory": {
        get: { tags: ["Inventory"], summary: "List inventory", responses: { "200": { description: "OK" } } },
      },
      "/api/v1/inventory/{sku}": {
        get: {
          tags: ["Inventory"], parameters: [{ name: "sku", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
        patch: {
          tags: ["Inventory"], summary: "Adjust stock",
          parameters: [
            { name: "sku", in: "path", required: true, schema: { type: "string" } },
            { $ref: "#/components/parameters/IdempotencyKey" },
          ],
          responses: { "200": { description: "OK" } },
        },
      },
      "/api/v1/webhooks": {
        get: { tags: ["Webhooks"], responses: { "200": { description: "OK" } } },
        post: {
          tags: ["Webhooks"], summary: "Register endpoint",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          responses: { "201": { description: "Created — secret returned ONCE" } },
        },
      },
      "/api/v1/webhooks/{id}": {
        patch: {
          tags: ["Webhooks"], summary: "Update endpoint",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { $ref: "#/components/parameters/IdempotencyKey" },
          ],
          responses: { "200": { description: "Updated" } },
        },
        delete: {
          tags: ["Webhooks"], parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { $ref: "#/components/parameters/IdempotencyKey" },
          ],
          responses: { "204": { description: "Deleted" } },
        },
      },
      "/api/v1/webhooks/{id}/test": {
        post: {
          tags: ["Webhooks"], summary: "Send a webhook.test event to endpoint",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { $ref: "#/components/parameters/IdempotencyKey" },
          ],
          responses: { "202": { description: "Delivery enqueued" }, "404": { description: "Endpoint not found" } },
        },
      },
      "/api/v1/oauth/authorize": {
        get: {
          tags: ["OAuth"],
          summary: "Authorization-code endpoint (RFC 6749 §4.1) med PKCE (RFC 7636)",
          security: [],
          description:
            "Brukeren må være innlogget i admin/min-side. Vis consent-skjerm; ved samtykke " +
            "redirectes det tilbake til `redirect_uri` med `?code=…&state=…`.",
          parameters: [
            { name: "response_type", in: "query", required: true, schema: { type: "string", enum: ["code"] } },
            { name: "client_id", in: "query", required: true, schema: { type: "string" } },
            { name: "redirect_uri", in: "query", required: true, schema: { type: "string", format: "uri" } },
            { name: "scope", in: "query", required: false, schema: { type: "string", description: "Mellomrom-separert scope-liste (default: tom = klientens registrerte scopes)" } },
            { name: "state", in: "query", required: false, schema: { type: "string" } },
            { name: "code_challenge", in: "query", required: true, schema: { type: "string" } },
            { name: "code_challenge_method", in: "query", required: true, schema: { type: "string", enum: ["S256", "plain"] } },
          ],
          responses: {
            "302": { description: "Redirect til redirect_uri med ?code= eller ?error=" },
            "200": { description: "Consent-skjerm (HTML)" },
          },
        },
      },
      "/api/v1/oauth/token": {
        post: {
          tags: ["OAuth"],
          summary: "Token endpoint (RFC 6749 §4.1.3 / §4.4 / §6)",
          security: [],
          description:
            "Bytter `code` (authorization_code), `refresh_token` (med rotation), " +
            "eller utsteder client_credentials-token. Confidential klienter må sende " +
            "`client_secret` via Basic-auth eller form-body. Refresh-replay revokerer hele chainet.",
          requestBody: {
            required: true,
            content: {
              "application/x-www-form-urlencoded": {
                schema: {
                  type: "object",
                  required: ["grant_type", "client_id"],
                  properties: {
                    grant_type: { type: "string", enum: ["authorization_code", "refresh_token", "client_credentials"] },
                    code: { type: "string" },
                    redirect_uri: { type: "string", format: "uri" },
                    code_verifier: { type: "string" },
                    refresh_token: { type: "string" },
                    client_id: { type: "string" },
                    client_secret: { type: "string" },
                    scope: { type: "string" },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Token utstedt",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      access_token: { type: "string" },
                      refresh_token: { type: "string" },
                      token_type: { type: "string", enum: ["Bearer"] },
                      expires_in: { type: "integer" },
                      scope: { type: "string" },
                    },
                  },
                },
              },
            },
            "400": { description: "invalid_grant / invalid_request / unsupported_grant_type" },
            "401": { description: "invalid_client" },
          },
        },
      },
      "/api/v1/oauth/introspect": {
        post: {
          tags: ["OAuth"],
          summary: "Token introspection (RFC 7662)",
          security: [],
          responses: { "200": { description: "{ active: bool, … }" } },
        },
      },
      "/api/v1/oauth/revoke": {
        post: {
          tags: ["OAuth"],
          summary: "Token revocation (RFC 7009)",
          security: [],
          responses: { "200": { description: "Revoked (idempotent)" } },
        },
      },
    },
    "x-matrixcore": {
      scopes: BAAS_SCOPES,
      eventTypes: BAAS_EVENT_TYPES,
      keyPrefixes: ["mck_live_", "mck_test_"],
      idempotencyTtlHours: 24,
      defaultRateLimitPerMin: 600,
      webhookRetrySchedule: ["5m", "30m", "2h", "6h", "16h"],
      webhookSignature: {
        header: "X-Matrixcore-Signature",
        format: "t=<unix-timestamp>,v1=<hex-hmac-sha256>",
        algorithm: "HMAC-SHA256",
        signedPayload: "`${t}.${rawRequestBody}`",
        description:
          "Verifiser signaturen ved å beregne HMAC-SHA256 av `${t}.${body}` med endpointets secret " +
          "(returnert KUN ved opprettelse). Avvis requests hvor `t` er mer enn 5 minutter gammelt for å " +
          "hindre replay. Maks 5 forsøk med backoff 5m → 30m → 2h → 6h → 16h, deretter dead-letter.",
      },
      oauth: {
        accessTokenTtlSeconds: 3600,
        refreshTokenTtlSeconds: 60 * 60 * 24 * 30,
        authCodeTtlSeconds: 600,
        pkce: { required: true, methods: ["S256", "plain"] },
        refreshRotation: true,
        replayDetection: "Reuse av et revokert refresh-token revokerer hele token-chainet.",
      },
    },
  };
}

export function registerOpenApiAndDocs(app: Express): void {
  app.get("/api/v1/docs/openapi.json", (req: Request, res: Response) => {
    const proto = (req.headers["x-forwarded-proto"] as string)?.split(",")[0] ?? req.protocol;
    const host = req.headers["x-forwarded-host"] ?? req.headers.host;
    const baseUrl = `${proto}://${host}`;
    res.json(buildOpenApi(baseUrl));
  });

  app.get("/api/v1/docs", (_req: Request, res: Response) => {
    // Scalar viewer — embedded via CDN; spec served from same origin so
    // no CORS dance needed.
    res.type("html").send(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>MatrixCORE API — Reference</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
  <script id="api-reference" data-url="/api/v1/docs/openapi.json"></script>
  <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
</body>
</html>`);
  });
}
