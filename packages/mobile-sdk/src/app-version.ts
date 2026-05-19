// App-versjon-policy. Kalles ved hver oppstart. Hvis `action === "block"`
// må appen vise tving-oppgraderings-skjerm. `"upgrade"` vises som myk
// banner med "ikke nå"-knapp. `"ok"` ⇒ ingenting.

import type { MobileClient } from "./client";

export type AppVersionAction = "ok" | "upgrade" | "block";

export interface AppVersionResponse {
  action: AppVersionAction;
  app_version: string;
  min_supported_version?: string;
  latest_version?: string | null;
  upgrade_url?: string | null;
  message?: string | null;
  checked_at: string;
}

export async function checkAppVersion(client: MobileClient): Promise<AppVersionResponse> {
  if (!client.options.os) {
    throw new Error("checkAppVersion krever client.options.os");
  }
  const qs = new URLSearchParams({
    app_version: client.options.appVersion,
    os: client.options.os,
    app_bundle_id: client.options.appBundleId,
  });
  return client.request<AppVersionResponse>(`/api/v1/app-version-check?${qs.toString()}`);
}
