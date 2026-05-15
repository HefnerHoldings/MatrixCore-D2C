// Task #2302 — Felles ChannelAdapter-grensesnitt for multi-channel salg.
//
// Hver kanal-adapter (Google Shopping, Meta, Amazon, eBay, Etsy, TikTok,
// Pinterest, POS, Live shopping) implementerer dette grensesnittet. En
// dispatcher i `index.ts` velger riktig adapter basert på `channel.type`.
//
// Adapterne kaster `ChannelAdapterError` ved konfig-/auth-/API-feil slik
// at route-laget kan oversette til norsk UI-melding uten å string-matche
// på `error.message`.

import type { Channel } from "@shared/schema";

export interface SyncResult {
  itemsProcessed: number;
  itemsFailed: number;
  message?: string;
  errors?: Array<{ sku?: string; message: string }>;
}

export interface PullOrdersResult {
  ordersReceived: number;
  ordersFailed: number;
  message?: string;
}

export interface ChannelAdapter {
  readonly type: string;

  // Push-side: speile produkter/lager/priser ut til kanalen.
  syncProducts(channel: Channel): Promise<SyncResult>;
  syncInventory(channel: Channel): Promise<SyncResult>;
  syncPrices(channel: Channel): Promise<SyncResult>;

  // Pull-side: hente nye ordre fra kanalen og lagre i `channel_orders`.
  pullOrders(channel: Channel): Promise<PullOrdersResult>;

  // Bekreft at en ordre er behandlet/sendt — kanaler som Amazon krever
  // dette for at kjøper skal se "shipped"-status.
  acknowledgeOrder(channel: Channel, channelOrderId: string): Promise<void>;
  updateFulfillment(
    channel: Channel,
    channelOrderId: string,
    payload: { trackingNumber?: string; carrier?: string; shippedAt?: Date },
  ): Promise<void>;

  // Brukes av admin "Test kobling"-knappen.
  testConnection(channel: Channel): Promise<{ ok: boolean; message: string }>;
}

export class ChannelAdapterError extends Error {
  constructor(
    public readonly code:
      | "missing_credentials"
      | "missing_config"
      | "invalid_input"
      | "api_error"
      | "rate_limited"
      | "platform_unsupported"
      | "not_implemented",
    public readonly userMessage: string,
    public readonly channelType?: string,
    public readonly platformError?: unknown,
  ) {
    super(userMessage);
    this.name = "ChannelAdapterError";
  }
}
