// Sikker lagring av session-token + base-URL via expo-secure-store.
// Token er sensitiv (gir tilgang til drift-innboks i 90 dager) og må
// aldri ligge i AsyncStorage eller logs.

import * as SecureStore from "expo-secure-store";

const KEY_TOKEN = "matrixcore.drift.sessionToken";
const KEY_BASE_URL = "matrixcore.drift.baseUrl";
const KEY_DEVICE_ID = "matrixcore.drift.deviceId";
const KEY_TENANT_ID = "matrixcore.drift.tenantId";

export interface Session {
  token: string;
  baseUrl: string;
  deviceId: string;
  tenantId: string;
}

function rand(): string {
  const arr = new Uint8Array(16);
  (globalThis.crypto as Crypto | undefined)?.getRandomValues?.(arr);
  let s = "";
  for (let i = 0; i < arr.length; i++) s += arr[i]!.toString(16).padStart(2, "0");
  return s || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_DEVICE_ID);
  if (existing) return existing;
  const id = `mc-drift-${rand()}`;
  await SecureStore.setItemAsync(KEY_DEVICE_ID, id);
  return id;
}

export async function loadSession(): Promise<Session | null> {
  const [token, baseUrl, deviceId, tenantId] = await Promise.all([
    SecureStore.getItemAsync(KEY_TOKEN),
    SecureStore.getItemAsync(KEY_BASE_URL),
    SecureStore.getItemAsync(KEY_DEVICE_ID),
    SecureStore.getItemAsync(KEY_TENANT_ID),
  ]);
  if (!token || !baseUrl || !deviceId || !tenantId) return null;
  return { token, baseUrl, deviceId, tenantId };
}

export async function saveSession(s: Session): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(KEY_TOKEN, s.token),
    SecureStore.setItemAsync(KEY_BASE_URL, s.baseUrl),
    SecureStore.setItemAsync(KEY_DEVICE_ID, s.deviceId),
    SecureStore.setItemAsync(KEY_TENANT_ID, s.tenantId),
  ]);
}

export async function clearSession(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_TOKEN),
    SecureStore.deleteItemAsync(KEY_BASE_URL),
    SecureStore.deleteItemAsync(KEY_TENANT_ID),
  ]);
}
