// Task #2266 — ProbePanel: viser live `/config.json` + `/healthz`-snapshot
// fra storefront-prosessen. Krever `STOREFRONT_PUBLIC_URL` på admin-server.
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, StatusPill } from "../../shared/_shell";
import type { DeployConfigResponse } from "./types";

interface Props {
  data: DeployConfigResponse;
  refetch: () => void;
  isFetching: boolean;
}

export function ProbePanel({ data, refetch, isFetching }: Props) {
  const cfg = data.config;
  const live = data.live;
  const liveBaseUrlMatches =
    live?.config?.baseUrl && cfg.adminBaseUrl
      ? live.config.baseUrl.replace(/\/+$/, "") === cfg.adminBaseUrl.replace(/\/+$/, "")
      : null;

  return (
    <Card
      title="Live-status fra storefront"
      subtitle={
        data.env.STOREFRONT_PUBLIC_URL
          ? `Probet ${data.env.STOREFRONT_PUBLIC_URL}`
          : "STOREFRONT_PUBLIC_URL er ikke satt på server — kan ikke probe live"
      }
      action={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="button-refresh-live"
        >
          {isFetching ? (
            <Loader2 size={14} className="animate-spin mr-2" />
          ) : (
            <RefreshCw size={14} className="mr-2" />
          )}
          Oppdater
        </Button>
      }
    >
      {!data.env.STOREFRONT_PUBLIC_URL ? (
        <div className="text-xs text-stone-500" data-testid="text-live-noenv">
          Live-probing krever at STOREFRONT_PUBLIC_URL settes på admin-serveren. Se banneret
          øverst for konfigurasjonshjelp.
        </div>
      ) : !live ? (
        <div className="text-xs text-stone-500">Ingen live-data.</div>
      ) : (
        <div className="space-y-3" data-testid="block-live-status">
          <div className="flex items-center gap-2">
            {live.ok ? (
              <StatusPill tone="ok">Storefront svarer</StatusPill>
            ) : (
              <StatusPill tone="crit">Storefront utilgjengelig</StatusPill>
            )}
            {liveBaseUrlMatches === true && <StatusPill tone="ok">Matcher lagret konfig</StatusPill>}
            {liveBaseUrlMatches === false && (
              <StatusPill tone="warn">Avviker fra lagret konfig</StatusPill>
            )}
          </div>
          {live.ok ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
              <dt className="text-stone-500">Storefront URL</dt>
              <dd className="font-mono text-stone-800" data-testid="text-live-storefront-url">
                {live.url}
              </dd>
              <dt className="text-stone-500">Aktiv adminBaseUrl</dt>
              <dd className="font-mono text-stone-800" data-testid="text-live-admin-base-url">
                {live.config?.baseUrl ?? "—"}
              </dd>
              <dt className="text-stone-500">Aktiv frontSlug</dt>
              <dd className="font-mono text-stone-800" data-testid="text-live-front-slug">
                {live.config?.frontSlug ?? "—"}
              </dd>
              {live.health && (
                <>
                  <dt className="text-stone-500">Healthz</dt>
                  <dd
                    className="font-mono text-stone-700 text-[11px]"
                    data-testid="text-live-healthz"
                  >
                    {JSON.stringify(live.health)}
                  </dd>
                </>
              )}
            </dl>
          ) : (
            <div className="text-xs text-red-700" data-testid="text-live-error">
              {live.error ?? "Ukjent feil ved probing av storefront."}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
