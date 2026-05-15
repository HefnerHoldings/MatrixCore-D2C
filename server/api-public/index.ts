// Mount-point for /api/v1/* (BaaS public API). Mount BEFORE legacy
// `registerApiV1Routes` so the new tenant-scoped routes win for the
// resources they own. Legacy marketing endpoints (analytics/articles/
// templates/...) keep working since they live on different paths.
import type { Express, Request, Response, NextFunction } from "express";
import { auditMiddleware } from "./middleware/audit";
import { registerOrdersV1 } from "./routes/orders";
import { registerProductsV1 } from "./routes/products";
import { registerCustomersV1 } from "./routes/customers";
import { registerInventoryV1 } from "./routes/inventory";
import { registerWebhooksV1 } from "./routes/webhooks";
import { registerOpenApiAndDocs } from "./openapi";

export function registerApiPublicV1(app: Express): void {
  // Audit only for /api/v1/* routes (and not docs/openapi).
  app.use("/api/v1", (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/docs")) return next();
    return auditMiddleware(req, res, next);
  });

  registerOpenApiAndDocs(app);
  registerOrdersV1(app);
  registerProductsV1(app);
  registerCustomersV1(app);
  registerInventoryV1(app);
  registerWebhooksV1(app);
}
