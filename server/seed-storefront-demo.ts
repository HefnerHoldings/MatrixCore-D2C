// Task #487 — Idempotent oppstart-seed for demo-fronten.
//
// Sørger for at det alltid finnes én "demo"-front i databasen som vi kan
// teste storefront-kontrakten mot uten å påvirke Ditt Produkt eller andre
// faktiske fronter. Trygt å kjøre flere ganger — sjekker først om den
// finnes.
import { db } from "./db";
import { eq } from "drizzle-orm";
import { fronts, frontFeatureFlags } from "@shared/schema";
import { logger } from "./logger";

const DEMO_SLUG = "storefront-demo-merke";

export async function ensureStorefrontDemoFront(): Promise<void> {
  try {
    const [existing] = await db.select().from(fronts).where(eq(fronts.slug, DEMO_SLUG));
    if (existing) {
      logger.info("StorefrontDemoSeed", "Demo-front finnes allerede", { id: existing.id });
      return;
    }
    const [created] = await db.insert(fronts).values({
      slug: DEMO_SLUG,
      name: "Storefront Demo Merke",
      domain: null,
      hostAliases: [],
      primaryColor: "#0891B2",
      logoUrl: null,
      brandingExtra: {},
      defaultCheckoutType: "standard",
      isDefault: false,
      isActive: true,
    }).returning();
    logger.info("StorefrontDemoSeed", "Opprettet demo-front", {
      id: created.id,
      slug: created.slug,
    });

    // Vi setter eksplisitt overrides slik at QA kan se
    // OVERRIDE-pillen i admin-UI uten å måtte trykke noe først.
    // Disse matcher default i katalogen — det er meningen.
    await db.insert(frontFeatureFlags).values([
      { frontId: created.id, featureKey: "subscriptions", isEnabled: true },
      { frontId: created.id, featureKey: "reviews",       isEnabled: true },
      { frontId: created.id, featureKey: "customer_portal", isEnabled: true },
      { frontId: created.id, featureKey: "cookie_banner",   isEnabled: true },
      { frontId: created.id, featureKey: "tracking_pixels", isEnabled: true },
    ]);
  } catch (err) {
    logger.warn("StorefrontDemoSeed", "Kunne ikke seede demo-fronten", {
      error: String(err),
    });
  }
}
