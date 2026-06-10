import { db } from "@db";
import { externalSalesChannels, externalChannelProducts, orders, products } from "@db/schema";
import { eq, and, isNotNull } from "drizzle-orm";

interface MarketplaceAdapter {
  syncOrders(channel: typeof externalSalesChannels.$inferSelect): Promise<void>;
  syncProducts(channel: typeof externalSalesChannels.$inferSelect, productsToSync: any[]): Promise<void>;
}

export class AmazonAdapter implements MarketplaceAdapter {
  async syncOrders(channel: typeof externalSalesChannels.$inferSelect) {
    console.log(`[AmazonAdapter] Syncing orders for channel ${channel.name} (Tenant: ${channel.tenantId})`);
    // Simulated SP-API call: GET /orders/v0/orders
    const fakeOrders = [
      {
        externalOrderId: `114-${Math.floor(Math.random() * 10000000)}-${Math.floor(Math.random() * 10000000)}`,
        firstName: "Amazon",
        lastName: "Customer",
        email: "buyer@amazon.com",
        phone: "12345678",
        orderValue: 49900, // 499.00 NOK
        currency: "NOK",
      }
    ];

    for (const fo of fakeOrders) {
      await db.insert(orders).values({
        tenantId: channel.tenantId,
        externalChannelId: channel.id,
        externalOrderId: fo.externalOrderId,
        firstName: fo.firstName,
        lastName: fo.lastName,
        email: fo.email,
        phone: fo.phone,
        orderValue: fo.orderValue,
        currency: fo.currency,
      });
      console.log(`[AmazonAdapter] Imported order ${fo.externalOrderId} into MatrixCore`);
    }
  }

  async syncProducts(channel: typeof externalSalesChannels.$inferSelect, productsToSync: any[]) {
    console.log(`[AmazonAdapter] Syncing ${productsToSync.length} products to ${channel.name}`);
    // Simulated SP-API call: POST /listings/2021-08-01/items
    for (const p of productsToSync) {
      const asin = "B0" + Math.random().toString(36).substring(2, 10).toUpperCase();
      await db.update(externalChannelProducts)
        .set({ status: "published", externalId: asin, lastSyncedAt: new Date() })
        .where(and(eq(externalChannelProducts.channelId, channel.id), eq(externalChannelProducts.productId, p.id)));
      console.log(`[AmazonAdapter] Published ${p.id} to Amazon as ASIN ${asin}`);
    }
  }
}

export class EbayAdapter implements MarketplaceAdapter {
  async syncOrders(channel: typeof externalSalesChannels.$inferSelect) {
    console.log(`[EbayAdapter] Syncing orders for channel ${channel.name}`);
    // Simulated eBay Trading API / Fulfillment API
  }

  async syncProducts(channel: typeof externalSalesChannels.$inferSelect, productsToSync: any[]) {
    console.log(`[EbayAdapter] Syncing ${productsToSync.length} products to ${channel.name}`);
    // Simulated eBay AddFixedPriceItem API
    for (const p of productsToSync) {
      const ebayId = Math.floor(Math.random() * 1000000000000).toString();
      await db.update(externalChannelProducts)
        .set({ status: "published", externalId: ebayId, lastSyncedAt: new Date() })
        .where(and(eq(externalChannelProducts.channelId, channel.id), eq(externalChannelProducts.productId, p.id)));
    }
  }
}

export async function runMarketplaceSyncBatch() {
  console.log("[MarketplaceSync] Starting background sync job...");
  const channels = await db.select().from(externalSalesChannels).where(eq(externalSalesChannels.isActive, true));

  for (const channel of channels) {
    let adapter: MarketplaceAdapter;
    if (channel.type === "amazon") {
      adapter = new AmazonAdapter();
    } else if (channel.type === "ebay") {
      adapter = new EbayAdapter();
    } else {
      console.warn(`[MarketplaceSync] Unknown channel type: ${channel.type}`);
      continue;
    }

    try {
      // 1. Sync orders (Pull)
      await adapter.syncOrders(channel);

      // 2. Sync products (Push)
      const productsToSync = await db.select({
        id: externalChannelProducts.productId,
      })
      .from(externalChannelProducts)
      .where(and(
        eq(externalChannelProducts.channelId, channel.id),
        eq(externalChannelProducts.status, "pending")
      ));

      if (productsToSync.length > 0) {
        await adapter.syncProducts(channel, productsToSync);
      }

      // Update lastSyncedAt on channel
      await db.update(externalSalesChannels)
        .set({ lastSyncedAt: new Date() })
        .where(eq(externalSalesChannels.id, channel.id));

    } catch (e) {
      console.error(`[MarketplaceSync] Error syncing channel ${channel.name}:`, e);
    }
  }
}
