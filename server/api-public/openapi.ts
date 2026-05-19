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
    security: [{ ApiKeyBearer: [] }],
    tags: [
      { name: "Orders" }, { name: "Products" }, { name: "Customers" }, { name: "Inventory" }, { name: "Webhooks" },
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
    },
    "x-matrixcore": {
      scopes: BAAS_SCOPES,
      eventTypes: BAAS_EVENT_TYPES,
      keyPrefixes: ["mck_live_", "mck_test_"],
      idempotencyTtlHours: 24,
      defaultRateLimitPerMin: 600,
      webhookRetrySchedule: ["1m", "5m", "30m", "2h", "12h"],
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
