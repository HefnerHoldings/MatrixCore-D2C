// Task #485 — Provider-registrering. Importerer hver runde-1-connector
// (Shopify, HubSpot, Klaviyo, Slack, Notion, Shipmondo, DocuSign) og
// melder dem inn i base-registry-en + action-katalogen ved boot.

import { registerConnector } from "../registry";
import {
  registerActions,
  registerActionHandler,
  type ActionHandler,
} from "../action-catalog";

import { shopifyConnector, shopifyActions, shopifyHandlers } from "./shopify";
import { woocommerceConnector, woocommerceActions, woocommerceHandlers } from "./woocommerce";
import { hubspotConnector, hubspotActions, hubspotHandlers } from "./hubspot";
import { klaviyoConnector, klaviyoActions, klaviyoHandlers } from "./klaviyo";
import { slackConnector, slackActions, slackHandlers } from "./slack";
import { notionConnector, notionActions, notionHandlers } from "./notion";
import { shipmondoConnector, shipmondoActions, shipmondoHandlers } from "./shipmondo";
import { docusignConnector, docusignActions, docusignHandlers } from "./docusign";

interface ProviderBundle {
  connector: Parameters<typeof registerConnector>[0];
  actions: Parameters<typeof registerActions>[0];
  handlers: Record<string, ActionHandler>;
}

const PROVIDERS: ProviderBundle[] = [
  { connector: shopifyConnector, actions: shopifyActions, handlers: shopifyHandlers },
  { connector: woocommerceConnector, actions: woocommerceActions, handlers: woocommerceHandlers },
  { connector: hubspotConnector, actions: hubspotActions, handlers: hubspotHandlers },
  { connector: klaviyoConnector, actions: klaviyoActions, handlers: klaviyoHandlers },
  { connector: slackConnector, actions: slackActions, handlers: slackHandlers },
  { connector: notionConnector, actions: notionActions, handlers: notionHandlers },
  { connector: shipmondoConnector, actions: shipmondoActions, handlers: shipmondoHandlers },
  { connector: docusignConnector, actions: docusignActions, handlers: docusignHandlers },
];

/** Registrer alle runde-1-providere i base-registry + action-katalog
 *  (metadata + runtime-handlers). Idempotent — trygt å kalle to ganger. */
export function registerRoundOneProviders(): void {
  for (const p of PROVIDERS) {
    registerConnector(p.connector);
    registerActions(p.actions);
    for (const [actionId, handler] of Object.entries(p.handlers)) {
      registerActionHandler(actionId, handler);
    }
  }
}
