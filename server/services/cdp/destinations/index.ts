// Task #2305 — Adapter-registry for CDP destinasjoner.
import type { DestinationAdapter } from "./types";
import { metaAudiencesAdapter } from "./meta-audiences";
import { googleCustomerMatchAdapter } from "./google-customer-match";
import { tiktokAudiencesAdapter } from "./tiktok-audiences";
import { klaviyoAdapter } from "./klaviyo";
import { mailchimpAdapter } from "./mailchimp";
import { brevoAdapter } from "./brevo";
import { webhookAdapter } from "./webhook";

const ADAPTERS: Record<string, DestinationAdapter> = {
  meta_audiences: metaAudiencesAdapter,
  google_customer_match: googleCustomerMatchAdapter,
  tiktok_audiences: tiktokAudiencesAdapter,
  klaviyo: klaviyoAdapter,
  mailchimp: mailchimpAdapter,
  brevo: brevoAdapter,
  webhook: webhookAdapter,
};

export function getDestinationAdapter(type: string): DestinationAdapter | null {
  return ADAPTERS[type] ?? null;
}

export function listDestinationTypes(): string[] {
  return Object.keys(ADAPTERS);
}

export type { DestinationAdapter, AudienceMember, SyncResult } from "./types";
