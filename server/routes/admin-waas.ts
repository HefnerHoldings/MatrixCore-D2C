import { Router } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { tenantHostingContracts, tenantPlans, tenantSubscriptions } from "@shared/schema";
import { fronts } from "@shared/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";
import { adminServicesRouter } from "./admin-services"; // We won't use it but need express type

export function registerAdminWaasRoutes(app: any) {
  const router = Router();

  router.post("/build", requireAdmin, async (req, res) => {
    const { domain, prompt, hubs, tier } = req.body;
    if (!domain || !prompt) {
      return res.status(400).json({ error: "Domene og prompt er påkrevd." });
    }

    try {
      // 1. Opprett front
      const frontId = `front_${randomUUID().slice(0, 8)}`;
      const orgId = req.session.orgId || "org_001"; // Fallback for dev

      const [newFront] = await db.insert(fronts).values({
        id: frontId,
        orgId,
        slug: domain.split(".")[0],
        name: `Generated: ${domain}`,
        active: true,
      }).returning();

      // 2. Opprett Tenant Plan & Subscription
      const [plan] = await db.insert(tenantPlans).values({
        id: `plan_${randomUUID().slice(0, 8)}`,
        planCode: tier === "enterprise" ? "skala" : tier === "pro" ? "vekst" : "start",
        displayName: `WaaS ${tier}`,
        priceMilli: tier === "enterprise" ? 49900 : tier === "pro" ? 14900 : 4900,
        limits: {
          unlocked_hubs: hubs || []
        }
      }).returning();

      await db.insert(tenantSubscriptions).values({
        id: `sub_${randomUUID().slice(0, 8)}`,
        frontId,
        planId: plan.id,
        status: "active",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      });

      // 3. Provisjoner hosting contract automatisk via HetznerProvisioner
      const { HetznerProvisioner } = await import("../services/provisioning/hetzner");
      const provisioner = new HetznerProvisioner();
      await provisioner.provisionServer({
        tenantId: orgId,
        frontId: frontId,
        plan: tier as "basic" | "pro" | "enterprise",
      });
      // 4. Generer struktur med AI (Epic 7)
      const { AiSiteGenerator } = await import("../services/ai/site-generator");
      const aiGen = new AiSiteGenerator();
      const generatedContent = await aiGen.generateSiteFromPrompt(prompt);
      await aiGen.applyToFront(frontId, generatedContent);

      return res.json({ 
        success: true, 
        frontId, 
        message: "WaaS generering startet! Server provisjoneres og AI designer butikken." 
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  app.use("/api/admin/waas", router);
}
