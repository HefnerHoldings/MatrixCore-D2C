// Task #741 — Felles typer + secret-håndtering for import-jobben.

import { setSecret, getSecrets, deleteAllSecretsFor } from "../connectors/secret-store";
import type { StoreImportPlatform, StoreImportPreview } from "@shared/schema";

export interface WooImportCredentials {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

export interface ShopifyImportCredentials {
  shopDomain: string;
  accessToken: string;
  apiVersion?: string;
}

export type ImportCredentials =
  | { platform: "woocommerce"; creds: WooImportCredentials }
  | { platform: "shopify"; creds: ShopifyImportCredentials };

/**
 * connectorId-konvensjon for credentials knyttet til en gitt import-jobb
 * eller preview-cache-entry. Alle nøkler under denne id-en slettes ved
 * jobbslutt eller cache-utløp.
 */
export function credentialsRefForJob(jobId: string): string {
  return `store-import:${jobId}`;
}

export function credentialsRefForPreview(previewId: string): string {
  return `store-import-preview:${previewId}`;
}

const KEYS_WOO = ["baseUrl", "consumerKey", "consumerSecret"];
const KEYS_SHOPIFY = ["shopDomain", "accessToken", "apiVersion"];

export async function persistCredentials(
  ref: string,
  payload: ImportCredentials,
): Promise<void> {
  if (payload.platform === "woocommerce") {
    await setSecret(ref, "baseUrl", payload.creds.baseUrl);
    await setSecret(ref, "consumerKey", payload.creds.consumerKey);
    await setSecret(ref, "consumerSecret", payload.creds.consumerSecret);
  } else {
    await setSecret(ref, "shopDomain", payload.creds.shopDomain);
    await setSecret(ref, "accessToken", payload.creds.accessToken);
    if (payload.creds.apiVersion) {
      await setSecret(ref, "apiVersion", payload.creds.apiVersion);
    }
  }
}

export async function loadCredentials(
  ref: string,
  platform: StoreImportPlatform,
): Promise<ImportCredentials | null> {
  const keys = platform === "woocommerce" ? KEYS_WOO : KEYS_SHOPIFY;
  const map = await getSecrets(ref, keys);
  if (platform === "woocommerce") {
    if (!map.baseUrl || !map.consumerKey || !map.consumerSecret) return null;
    return {
      platform: "woocommerce",
      creds: {
        baseUrl: map.baseUrl,
        consumerKey: map.consumerKey,
        consumerSecret: map.consumerSecret,
      },
    };
  }
  if (!map.shopDomain || !map.accessToken) return null;
  return {
    platform: "shopify",
    creds: {
      shopDomain: map.shopDomain,
      accessToken: map.accessToken,
      apiVersion: map.apiVersion,
    },
  };
}

export async function purgeCredentials(ref: string): Promise<void> {
  await deleteAllSecretsFor(ref);
}

export type { StoreImportPlatform, StoreImportPreview };
