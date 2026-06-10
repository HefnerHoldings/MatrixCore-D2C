import type { Express } from "express";
import { Router } from "express";
import { assertFrontInScope } from "./admin-multi-tenant";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { tenantHostingContracts } from "@shared/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

export function registerAdminHostingRoutes(app: Express) {
  const router = Router();

  // Hent alle hosting kontrakter for gjeldende front
  router.get("/", requireAdmin, async (req, res) => {
  const frontId = req.session.frontId;
  if (!frontId) {
    return res.status(401).json({ error: "Ingen aktiv front" });
  }
  
  try {
    await assertFrontInScope(req.user, frontId);
    const contracts = await db
      .select()
      .from(tenantHostingContracts)
      .where(eq(tenantHostingContracts.frontId, frontId));
      
    return res.json(contracts);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Bestill ny server (mock provisjonering)
  router.post("/provision", requireAdmin, async (req, res) => {
    const frontId = req.session.frontId;
    if (!frontId) {
      return res.status(401).json({ error: "Ingen aktiv front" });
    }

    const { provider, instanceType, region } = req.body;
    if (!provider || !instanceType || !region) {
      return res.status(400).json({ error: "Provider, instanceType og region er påkrevd" });
    }

    try {
      await assertFrontInScope(req.user, frontId);

      // I en ekte app ville vi her kalt f.eks. DigitalOcean API, Hetzner API
      // for å faktisk spinne opp VPS/container.
      // For å demonstrere margin/WaaS-logikk mucker vi prisene.
      
      // Anta kostnad på 50 NOK/mnd (5000 øre)
      const costPriceMilli = 5000;
      // Vi selger for 299 NOK/mnd (29900 øre) -> 249 NOK profitt
      const retailPriceMilli = 29900;

      const [contract] = await db
        .insert(tenantHostingContracts)
        .values({
          id: `contract_${randomUUID().slice(0, 8)}`,
          frontId,
          provider,
          instanceType,
          region,
          costPriceMilli,
          retailPriceMilli,
          status: "pending_provisioning", // Fanges opp av lokal simulator
          meta: {}
        })
        .returning();

      return res.json(contract);
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  app.use("/api/admin/hosting", router);
}
