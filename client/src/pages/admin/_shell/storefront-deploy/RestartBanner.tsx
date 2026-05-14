// Task #2266 — RestartBanner: viser to advarsels-bannere som drift må handle på.
//   1. Restart kreves (etter lagret konfig som ikke er deployet ennå).
//   2. STOREFRONT_PUBLIC_URL ikke satt — peker drift til Setup-wizard.
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import {
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  Wrench,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DeployConfigResponse, RestartResult } from "./types";

interface Props {
  data: DeployConfigResponse;
  restartResult: RestartResult | null;
  restartPending: boolean;
  probePending: boolean;
  onRestart: () => void;
  onOpenConfirm: () => void;
  onProbe: () => void;
}

export function RestartBanner({
  data,
  restartResult,
  restartPending,
  probePending,
  onRestart,
  onOpenConfirm,
  onProbe,
}: Props) {
  const { t } = useTranslation();
  const cfg = data.config;
  const envMissing = !data.env.STOREFRONT_PUBLIC_URL;

  return (
    <>
      {cfg.restartPending && (
        <div
          className="flex items-start gap-3 border border-amber-300 bg-amber-50 p-4"
          data-testid="banner-restart-pending"
        >
          <AlertTriangle size={18} className="text-amber-700 mt-0.5 flex-shrink-0" />
          <div className="flex-1">
            <div className="text-sm font-semibold text-amber-900">Restart kreves</div>
            <p className="text-xs text-amber-800 mt-1">
              Du har lagret en ny admin-URL, men storefront-prosessen må startes på nytt før
              endringen får effekt.
              {data.restartHook.configured
                ? " Trykk \u201cRestart n\u00e5\u201d for at admin skal trigge deploy-hooken og verifisere via /healthz, eller bekreft selv hvis du har gjort det manuelt."
                : " Restart deploymenten manuelt og bekreft under når storefront-en er oppe igjen."}
            </p>
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              {data.restartHook.configured && (
                <Button
                  size="sm"
                  onClick={onRestart}
                  disabled={restartPending}
                  className="bg-amber-700 hover:bg-amber-800 text-white"
                  data-testid="button-restart-now"
                >
                  {restartPending ? (
                    <Loader2 size={14} className="animate-spin mr-2" />
                  ) : (
                    <Zap size={14} className="mr-2" />
                  )}
                  {restartPending ? "Restarter…" : "Restart nå"}
                </Button>
              )}
              <Button
                size="sm"
                variant={data.restartHook.configured ? "outline" : "default"}
                onClick={onOpenConfirm}
                className={
                  data.restartHook.configured
                    ? "border-amber-300 text-amber-900 hover:bg-amber-100"
                    : "bg-amber-600 hover:bg-amber-700 text-white"
                }
                data-testid="button-open-restart-confirm"
              >
                Bekreft restart utført
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={onProbe}
                disabled={probePending}
                data-testid="button-reprobe-storefront"
              >
                {probePending ? (
                  <Loader2 size={14} className="animate-spin mr-2" />
                ) : (
                  <RefreshCw size={14} className="mr-2" />
                )}
                Sjekk live-status på nytt
              </Button>
            </div>
            {!data.restartHook.configured && (
              <div
                className="flex items-start gap-2 text-[11px] text-amber-800 mt-3 pt-2 border-t border-amber-200"
                data-testid="text-restart-hook-missing"
              >
                <Info size={12} className="text-amber-700 mt-0.5" />
                <div>
                  Sett <code className="font-mono">STOREFRONT_RESTART_HOOK_URL</code> (og evt.{" "}
                  <code className="font-mono">STOREFRONT_RESTART_HOOK_TOKEN</code>) på admin-
                  serveren for å aktivere "Restart nå"-knappen — uten den må drift restarte
                  storefront-deploymenten manuelt og bekrefte her. Se drift-guiden{" "}
                  <a
                    href="/docs/architecture/15-storefront-restart-hook.md"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono underline font-medium text-amber-900 hover:text-amber-950"
                    data-testid="link-restart-hook-guide"
                  >
                    docs/architecture/15-storefront-restart-hook.md
                  </a>{" "}
                  for payload-format (
                  <code className="font-mono">{`{ reason, adminUser, adminBaseUrl, frontSlug, requestedAt }`}</code>
                  ), Replit Deployments-oppsett, end-to-end-test og sikkerhetsanbefalinger.
                </div>
              </div>
            )}
            {restartResult && (
              <div
                className={`mt-3 border p-3 text-[11px] ${
                  restartResult.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-red-200 bg-red-50 text-red-900"
                }`}
                data-testid="block-restart-result"
              >
                <div className="flex items-center gap-2 font-semibold">
                  {restartResult.ok ? (
                    <CheckCircle2 size={14} className="text-emerald-700" />
                  ) : (
                    <AlertCircle size={14} className="text-red-700" />
                  )}
                  {restartResult.ok
                    ? `Storefront restartet og verifisert (${restartResult.poll?.attempts ?? "?"} polling-forsøk, ${restartResult.poll?.totalMs ?? 0}ms)`
                    : restartResult.phase === "poll"
                      ? "Restart-hook OK, men /healthz speilet ikke ny config før timeout"
                      : "Restart-hook feilet"}
                </div>
                {restartResult.hook && (
                  <div className="mt-1">
                    Hook: HTTP {restartResult.hook.status ?? "—"} ({restartResult.hook.ms}ms)
                    {restartResult.hook.error && <> — {restartResult.hook.error}</>}
                  </div>
                )}
                {restartResult.poll && !restartResult.ok && restartResult.poll.lastError && (
                  <div className="mt-1" data-testid="text-restart-poll-error">
                    Polling: {restartResult.poll.lastError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {envMissing && (
        <div
          className="flex items-start gap-3 border border-stone-300 bg-stone-50 p-4"
          data-testid="banner-env-missing"
        >
          <Info size={18} className="text-stone-500 mt-0.5 flex-shrink-0" />
          <div className="flex-1 space-y-2 text-xs text-stone-700">
            <div className="text-sm font-semibold text-stone-900">
              STOREFRONT_PUBLIC_URL er ikke satt
            </div>
            <div>
              Sett env-variabelen{" "}
              <code className="font-mono text-stone-900" data-testid="code-set-storefront-url">
                STOREFRONT_PUBLIC_URL
              </code>{" "}
              {t("storefrontDeploy.paaAdminServerenForAa")}
            </div>
            <div className="text-[11px] text-stone-500">
              {t("storefrontDeploy.lokalKommandoStorefrontUrl")}{" "}
              <code className="font-mono text-stone-700">
                export STOREFRONT_PUBLIC_URL=https://din-front.no
              </code>
            </div>
            <Link
              href="/admin/setup-wizard"
              className="inline-flex items-center gap-1 text-cyan-700 hover:text-cyan-900 underline"
              data-testid="link-setup-wizard"
            >
              <Wrench size={12} />
              {t("storefrontDeploy.gaaTilSetupWizard")}
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
