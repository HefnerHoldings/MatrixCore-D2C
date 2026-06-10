import { db } from "../db";
import { tenantHostingContracts, fronts } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "DeploymentSimulator";

async function simulateDeploy(contractId: string, frontId: string) {
  try {
    // 1. Provisioning Infra (3 sekunder)
    await db.update(tenantHostingContracts)
      .set({ status: "provisioning_infra" })
      .where(eq(tenantHostingContracts.id, contractId));
    logger.info(TAG, `[${contractId}] Provisioning infra...`);
    await new Promise(r => setTimeout(r, 3000));

    // 2. Deploying Code (4 sekunder)
    await db.update(tenantHostingContracts)
      .set({ status: "deploying_code" })
      .where(eq(tenantHostingContracts.id, contractId));
    logger.info(TAG, `[${contractId}] Deploying codebase...`);
    await new Promise(r => setTimeout(r, 4000));

    // 3. Database migrations / final setup (2 sekunder)
    await db.update(tenantHostingContracts)
      .set({ status: "running_migrations" })
      .where(eq(tenantHostingContracts.id, contractId));
    logger.info(TAG, `[${contractId}] Running migrations...`);
    await new Promise(r => setTimeout(r, 2000));

    // Fetch the front slug to build the local URL
    const [front] = await db.select({ slug: fronts.slug }).from(fronts).where(eq(fronts.id, frontId));
    const localUrl = `http://localhost:5000/?simulate_front=${front?.slug || frontId}`;

    // 4. Active
    await db.update(tenantHostingContracts)
      .set({ 
        status: "active",
        meta: {
          ipAddress: `127.0.0.${Math.floor(Math.random() * 200) + 10}`,
          deployedAt: new Date().toISOString(),
          localUrl,
          simulated: true
        }
      })
      .where(eq(tenantHostingContracts.id, contractId));
      
    logger.info(TAG, `[${contractId}] Deploy completed! Local URL: ${localUrl}`);
  } catch (err) {
    logger.error(TAG, "Simulator failed", { error: String(err) });
    await db.update(tenantHostingContracts)
      .set({ status: "failed" })
      .where(eq(tenantHostingContracts.id, contractId));
  }
}

// Start watching for deployments in the background
export function startDeploymentSimulator() {
  setInterval(async () => {
    try {
      const pending = await db
        .select()
        .from(tenantHostingContracts)
        .where(eq(tenantHostingContracts.status, "pending_provisioning"));

      for (const contract of pending) {
        // Run simulator asynchronously for each pending contract
        simulateDeploy(contract.id, contract.frontId);
      }
    } catch (err) {
      logger.error(TAG, "Watch loop failed", { error: String(err) });
    }
  }, 2000); // Check every 2 seconds
}
