// Remote-config-binding mot `/api/v1/app-config`.
//
// Appen henter config ved oppstart, cacher i minne (og evt. på disk via
// AsyncStorage utenfor SDK-skjelettet) til `ttl_seconds` har gått. Caller
// kan selv bygge en `useRemoteConfig`-hook oppå dette.

import type { MobileClient } from "./client";

export interface RemoteConfigResponse {
  data: Record<string, unknown>;
  ttl_seconds: number;
  fetched_at: string;
}

export async function fetchRemoteConfig(client: MobileClient): Promise<RemoteConfigResponse> {
  const qs = new URLSearchParams({
    app_version: client.options.appVersion,
    app_bundle_id: client.options.appBundleId,
  });
  if (client.options.os) qs.set("os", client.options.os);
  return client.request<RemoteConfigResponse>(`/api/v1/app-config?${qs.toString()}`);
}
