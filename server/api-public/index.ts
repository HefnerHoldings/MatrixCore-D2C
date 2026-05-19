// Mount-point for /api/v1/* (BaaS public API). Mount BEFORE legacy
// `registerApiV1Routes` so the new tenant-scoped routes win for the
// resources they own. Legacy marketing endpoints (analytics/articles/
// templates/...) keep working since they live on different paths.
import type { Express, Request, Response, NextFunction } from "express";
import { auditMiddleware } from "./middleware/audit";
import { registerOrdersV1 } from "./routes/orders";
import { registerProductsV1 } from "./routes/products";
import { registerCustomersV1 } from "./routes/customers";
import { registerProfilesV1 } from "./routes/profiles";
import { registerInventoryV1 } from "./routes/inventory";
import { registerWebhooksV1 } from "./routes/webhooks";
import { registerDevicesV1 } from "./routes/devices";
import { registerAppConfigV1 } from "./routes/app-config";
import { registerAppVersionV1 } from "./routes/app-version";
import { registerIapV1 } from "./routes/iap";
import { registerOpenApiAndDocs } from "./openapi";
import { registerOauthV1 } from "./oauth";
import { registerGraphqlV1 } from "./graphql";
import { registerRealtimeV1 } from "./realtime";

export function registerApiPublicV1(app: Express): void {
  // Task #2438 — eksponer den kanoniske mount-pathen `/api/public/v1/*` ved
  // siden av legacy `/api/v1/*`. Vi registrerer rewriteren på root-nivå
  // (ikke `app.use("/api/public/v1", ...)`) for å unngå Express sin
  // mount-prefix-stripping/restoration som ellers gir
  // `/api/public/v1/api/v1/orders` og 404. På root-nivå er `req.url`
  // den fulle pathen, så vi kan trygt erstatte prefikset med `/api/v1`.
  const PUBLIC_PREFIX = "/api/public/v1";
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url === PUBLIC_PREFIX) {
      req.url = "/api/v1";
    } else if (
      req.url.startsWith(`${PUBLIC_PREFIX}/`) ||
      req.url.startsWith(`${PUBLIC_PREFIX}?`)
    ) {
      req.url = `/api/v1${req.url.slice(PUBLIC_PREFIX.length)}`;
    }
    next();
  });

  // Audit only for /api/v1/* routes (and not docs/openapi/realtime SSE).
  app.use("/api/v1", (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/docs")) return next();
    if (req.path.startsWith("/realtime")) return next();
    return auditMiddleware(req, res, next);
  });

  registerOpenApiAndDocs(app);
  registerOauthV1(app);
  registerOrdersV1(app);
  registerProductsV1(app);
  registerCustomersV1(app);
  registerProfilesV1(app);
  registerInventoryV1(app);
  registerWebhooksV1(app);
  // Task #2491 — Mobile-app-backend MVP-1.
  registerDevicesV1(app);
  registerAppConfigV1(app);
  // Task #2871 — app-versjon-policy + native-SDK.
  registerAppVersionV1(app);
  registerIapV1(app);
  registerGraphqlV1(app);
  registerRealtimeV1(app);
}
