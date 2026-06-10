import { db } from "../../db";
import { tenantHostingContracts } from "@shared/schema";
import { eq } from "drizzle-orm";
import crypto from "crypto";

export interface ProvisioningConfig {
  tenantId: string;
  frontId: string;
  plan: "basic" | "pro" | "enterprise";
}

export class HetznerProvisioner {
  private apiToken: string;

  constructor() {
    this.apiToken = process.env.HETZNER_API_TOKEN || "mock_token";
  }

  async provisionServer(config: ProvisioningConfig) {
    console.log(`[HetznerProvisioner] Starting provisioning for front ${config.frontId} on plan ${config.plan}`);

    // Map plans to Hetzner server types
    const planMapping = {
      basic: { type: "cx11", costMilli: 40000 }, // ~40 NOK/month
      pro: { type: "cx21", costMilli: 80000 }, // ~80 NOK/month
      enterprise: { type: "cpx31", costMilli: 180000 }, // ~180 NOK/month
    };
    
    const serverType = planMapping[config.plan].type;
    const sshKeyName = `ssh_${config.frontId}_${Date.now()}`;
    const serverName = `matrixcore-node-${config.frontId.substring(0, 8)}`;

    // Generate mocked SSH Keys
    const privateKey = crypto.randomBytes(32).toString('hex'); // Mocked
    const publicKey = crypto.randomBytes(32).toString('hex'); // Mocked

    // Simulated API Call to Hetzner: POST /v1/servers
    const mockedResponse = {
      id: Math.floor(Math.random() * 1000000),
      ipv4: `116.203.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`,
      status: "initializing"
    };

    console.log(`[HetznerProvisioner] Spun up server ${serverName} (${mockedResponse.ipv4})`);

    // We will save this into the tenantHostingContracts
    const contractId = `contract_${crypto.randomUUID().substring(0, 16)}`;
    
    await db.insert(tenantHostingContracts).values({
      id: contractId,
      frontId: config.frontId,
      provider: "hetzner",
      instanceType: serverType,
      region: "fsn1", // Falkenstein
      costPriceMilli: planMapping[config.plan].costMilli,
      retailPriceMilli: planMapping[config.plan].costMilli * 2.5, // 2.5x margin logic
      status: "active",
      meta: {
        serverId: mockedResponse.id,
        ipv4: mockedResponse.ipv4,
        sshKeyName,
        privateKey, // In reality, encrypt this
      }
    });

    console.log(`[HetznerProvisioner] Provisioning completed. Contract ${contractId} active.`);
    return {
      contractId,
      ipv4: mockedResponse.ipv4,
    };
  }

  async terminateServer(contractId: string) {
    console.log(`[HetznerProvisioner] Terminating server for contract ${contractId}`);
    
    const contract = await db.select().from(tenantHostingContracts).where(eq(tenantHostingContracts.id, contractId)).limit(1);
    if (!contract || contract.length === 0) throw new Error("Contract not found");

    const meta = contract[0].meta as any;
    
    // Simulated API Call to Hetzner: DELETE /v1/servers/{id}
    console.log(`[HetznerProvisioner] Sent DELETE request for server ${meta.serverId}`);

    await db.update(tenantHostingContracts)
      .set({ status: "cancelled", deletedAt: new Date() })
      .where(eq(tenantHostingContracts.id, contractId));
      
    console.log(`[HetznerProvisioner] Contract ${contractId} cancelled.`);
  }
}
