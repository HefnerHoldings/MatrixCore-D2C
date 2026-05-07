// WooCommerce-tilkoblingspanel for KoblingerHub.
//
// Viser status (tilkoblet via DB / env / ikke koblet), gir admin
// "Koble fra"-handling for aktiv tilkobling, og en "Koble til ny butikk"-
// wizard som tester credentials før lagring.
//
// All credential-håndtering går via /api/admin/woo/* endepunktene som
// snakker med credentials-loaderen og SecretStore. Ingen klartekst-
// secret blir noen gang hentet ned hit fra server.

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface WooStatus {
  connected: boolean;
  source: "db" | "env" | null;
  siteId: string | null;
  baseUrl: string | null;
  consumerKeyMasked: string | null;
  hasWebhookSecret: boolean;
  envDisabled: boolean;
  envAvailable: boolean;
}

interface TestResult {
  ok: boolean;
  status: number;
  storeName?: string;
  wcVersion?: string;
  message?: string;
}

async function fetchWooStatus(): Promise<WooStatus> {
  const res = await fetch("/api/admin/woo/status", { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function statusLabel(s: WooStatus): { label: string; tone: "ok" | "warn" | "off" } {
  if (s.connected && s.source === "db") return { label: "TILKOBLET (database)", tone: "ok" };
  if (s.connected && s.source === "env") return { label: "TILKOBLET (env-variabler)", tone: "ok" };
  return { label: "IKKE TILKOBLET", tone: "off" };
}

export function WooConnectionPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [wizardOpen, setWizardOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const statusQ = useQuery<WooStatus>({
    queryKey: ["/api/admin/woo/status"],
    queryFn: fetchWooStatus,
    refetchInterval: 30_000,
  });

  const disconnectMut = useMutation<unknown, Error, void>({
    mutationFn: async () => {
      const status = statusQ.data;
      if (!status) throw new Error("Status ikke lastet");
      if (status.source === "db" && status.siteId) {
        const res = await apiRequest(
          "POST",
          `/api/admin/woo/sites/${status.siteId}/disconnect`,
        );
        if (!res.ok) throw new Error( t("wooConnectionPanel:disconnectFeiletHttpResstatus", { resstatus: res.status }));
        return;
      }
      if (status.source === "env") {
        const res = await apiRequest("POST", "/api/admin/woo/disconnect-env");
        if (!res.ok) throw new Error( t("wooConnectionPanel:disconnectFeiletHttpResstatus", { resstatus: res.status }));
        return;
      }
      throw new Error(t("wooConnectionPanel:ingenAktivTilkoblingAaKoble"));
    },
    onSuccess: async () => {
      toast({
        title: "Koblet fra",
        description: "WooCommerce-tilkoblingen er deaktivert. Historisk data er beholdt.",
      });
      await qc.invalidateQueries({ queryKey: ["/api/admin/woo/status"] });
      await qc.invalidateQueries({ queryKey: ["/api/admin/sites"] });
      await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health-summary"] });
    },
    onError: (err) => {
      toast({
        title: "Feil",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const status = statusQ.data;
  const tone = status ? statusLabel(status) : { label: t("wooConnectionPanel:lASTER"), tone: "off" as const };
  const dot =
    tone.tone === "ok" ? "#10B981" : tone.tone === "warn" ? "#F59E0B" : "#94A3B8";

  return (
    <>
      <div
        className="bg-white rounded-md border border-slate-200 p-4 mb-4"
        data-testid="woo-connection-panel"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span
              className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
              style={{
                background: dot,
                boxShadow: `0 0 6px ${dot}`,
              }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span
                  className="text-[10px] font-mono tracking-wider text-slate-500"
                  data-testid="text-woo-status"
                >
                  WOOCOMMERCE — {tone.label}
                </span>
                {status?.envDisabled && status?.envAvailable && status.source !== "env" && (
                  <span
                    className="text-[10px] font-mono tracking-wider text-slate-400 px-1.5 py-0.5 border border-slate-200 rounded"
                    title="Env-variabler er fortsatt satt, men er deaktivert i admin"
                  >
                    ENV TILGJENGELIG
                  </span>
                )}
              </div>
              <div className="mt-1 text-sm text-slate-800 font-medium">
                {status?.connected ? (
                  <span data-testid="text-woo-baseurl">{status.baseUrl}</span>
                ) : (
                  <span className="text-slate-500">
                    {t("wooConnectionPanel:ingenButikkErKobletTil")}
                  </span>
                )}
              </div>
              {status?.connected && status.consumerKeyMasked && (
                <div className="mt-1 text-[11px] font-mono text-slate-500">
                  Consumer key: {status.consumerKeyMasked}
                  {status.hasWebhookSecret ? " · webhook-secret satt" : " · ingen webhook-secret"}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {status?.connected ? (
              <button
                onClick={() => setConfirmOpen(true)}
                disabled={disconnectMut.isPending}
                className="px-3 py-1.5 text-xs border border-rose-300 text-rose-700 rounded-md hover:bg-rose-50 font-mono tracking-wider disabled:opacity-50"
                data-testid="btn-woo-disconnect"
              >
                {disconnectMut.isPending ? "KOBLER FRA…" : "✕ KOBLE FRA"}
              </button>
            ) : null}
            <button
              onClick={() => setWizardOpen(true)}
              className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider bg-emerald-600 hover:bg-emerald-700"
              data-testid="btn-woo-connect"
            >
              + KOBLE TIL NY BUTIKK
            </button>
          </div>
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent data-testid="dialog-woo-disconnect-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>Koble fra WooCommerce?</AlertDialogTitle>
            <AlertDialogDescription>
              Tilkoblingen deaktiveres umiddelbart. Du beholder all historisk
              {t("wooConnectionPanel:dataOrdrerProdukterSyncLogger")}
              {t("wooConnectionPanel:tilEnNyButikkNaar")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="btn-disconnect-cancel">
              {t("wooConnectionPanel:avbryt")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                disconnectMut.mutate();
                setConfirmOpen(false);
              }}
              className="bg-rose-600 hover:bg-rose-700"
              data-testid="btn-disconnect-confirm"
            >
              Ja, koble fra
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <WooConnectionWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onConnected={async () => {
          setWizardOpen(false);
          await qc.invalidateQueries({ queryKey: ["/api/admin/woo/status"] });
          await qc.invalidateQueries({ queryKey: ["/api/admin/sites"] });
          await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health-summary"] });
        }}
      />
    </>
  );
}

interface WizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConnected: () => void | Promise<void>;
}

type WizardStep = "intro" | "creds" | "test" | "done";

function WooConnectionWizard({ open, onOpenChange, onConnected }: WizardProps) {
  const { toast } = useToast();
  const [step, setStep] = useState<WizardStep>("intro");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://");
  const [consumerKey, setConsumerKey] = useState("");
  const [consumerSecret, setConsumerSecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  function reset() {
    setStep("intro");
    setName("");
    setBaseUrl("https://");
    setConsumerKey("");
    setConsumerSecret("");
    setWebhookSecret("");
    setTestResult(null);
    setTesting(false);
    setSaving(false);
  }

  function handleClose(next: boolean) {
    onOpenChange(next);
    if (!next) setTimeout(reset, 300);
  }

  async function runTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiRequest("POST", "/api/admin/woo/test", {
        baseUrl,
        consumerKey,
        consumerSecret,
      });
      const data = (await res.json()) as TestResult;
      setTestResult(data);
      if (data.ok) setStep("test");
    } catch (err) {
      setTestResult({
        ok: false,
        status: 0,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  }

  async function runConnect() {
    setSaving(true);
    try {
      const res = await apiRequest("POST", "/api/admin/woo/connect", {
        name: name.trim(),
        displayName: name.trim(),
        baseUrl,
        consumerKey,
        consumerSecret,
        webhookSecret: webhookSecret.trim() || undefined,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setStep("done");
      toast({
        title: "Tilkoblet",
        description: `${name} er koblet til.`,
      });
      await onConnected();
    } catch (err) {
      toast({
        title: t("wooConnectionPanel:klarteIkkeAaKobleTil"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  const canTest =
    name.trim().length >= 2 &&
    baseUrl.startsWith("http") &&
    consumerKey.startsWith("ck_") &&
    consumerSecret.startsWith("cs_");

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        className="max-w-xl"
        data-testid="dialog-woo-connect-wizard"
      >
        <DialogHeader>
          <DialogTitle>Koble til ny WooCommerce-butikk</DialogTitle>
          <DialogDescription>
            {step === "intro" && t("wooConnectionPanel:duMaaGenerereEtNoekkelpar")}
            {step === "creds" && t("wooConnectionPanel:limInnNoekleneFraWordpress")}
            {step === "test" && "Bekreft og lagre tilkoblingen."}
            {step === "done" && "Tilkoblingen er aktiv."}
          </DialogDescription>
        </DialogHeader>

        {step === "intro" && (
          <div className="space-y-3 text-sm text-slate-700">
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                {t("wooConnectionPanel:loggInnIWordpressAdmin")}
              </li>
              <li>
                {t("wooConnectionPanel:gaaT")} <span className="font-mono text-[12px] bg-slate-100 px-1 rounded">{t("wooConnectionPanel:wooCommerceInnstillingerAvansertRestApi")}</span>.
              </li>
              <li>
                {t("wooConnectionPanel:klikkLeggTil")} <span className="font-semibold">{t("wooConnectionPanel:leggTilNoekkel")}</span>{t("wooConnectionPanel:giNavnVelgBrukerSett")} <span className="font-semibold">{t("wooConnectionPanel:tillatelser")}</span>.
              </li>
              <li>
                Klikk <span className="font-semibold">{t("wooConnectionPanel:genererApiNoekkel")}</span>{t("wooConnectionPanel:wordPressViserNoeklene")} <span className="italic">kun én gang</span> — kopier dem til neste steg.
              </li>
            </ol>
            <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded p-2">
              Tips: Vil du også motta sanntids-hendelser? Sett opp en webhook i WP under <span className="font-mono">{t("wooConnectionPanel:wooCommerceInnstillingerAvansertWebhooks")}</span> som peker til <span className="font-mono">/api/woo/webhook</span> på denne admin-en, og lim inn webhook-secret i neste steg.
            </div>
          </div>
        )}

        {(step === "creds" || step === "test") && (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-mono tracking-wider text-slate-500">
                NAVN (intern referanse)
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="f.eks. royaltan-prod"
                className="w-full mt-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500"
                data-testid="input-woo-name"
              />
            </div>
            <div>
              <label className="text-[11px] font-mono tracking-wider text-slate-500">
                BUTIKK-URL
              </label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://royaltan.no"
                className="w-full mt-1 px-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                data-testid="input-woo-url"
              />
            </div>
            <div>
              <label className="text-[11px] font-mono tracking-wider text-slate-500">
                CONSUMER KEY
              </label>
              <input
                value={consumerKey}
                onChange={(e) => setConsumerKey(e.target.value)}
                placeholder="ck_…"
                className="w-full mt-1 px-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                data-testid="input-woo-key"
              />
            </div>
            <div>
              <label className="text-[11px] font-mono tracking-wider text-slate-500">
                CONSUMER SECRET
              </label>
              <input
                type="password"
                value={consumerSecret}
                onChange={(e) => setConsumerSecret(e.target.value)}
                placeholder="cs_…"
                className="w-full mt-1 px-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                data-testid="input-woo-secret"
              />
            </div>
            <div>
              <label className="text-[11px] font-mono tracking-wider text-slate-500">
                WEBHOOK-SECRET (valgfritt)
              </label>
              <input
                type="password"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder="Hvis tom, brukes consumer secret som fallback"
                className="w-full mt-1 px-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                data-testid="input-woo-webhook"
              />
            </div>

            {testResult && (
              <div
                className={`text-[12px] px-3 py-2 rounded border ${
                  testResult.ok
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-rose-50 border-rose-200 text-rose-800"
                }`}
                data-testid="text-woo-test-result"
              >
                {testResult.ok ? (
                  <>
                    <strong>OK</strong> — koblet til
                    {testResult.storeName ? ` «${testResult.storeName}»` : ""}{" "}
                    (WooCommerce {testResult.wcVersion ?? "?"})
                  </>
                ) : (
                  <>
                    <strong>Feil</strong> — {testResult.message ?? `HTTP ${testResult.status}`}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {step === "done" && (
          <div className="text-sm text-slate-700 space-y-2">
            <p>
              Tilkoblingen er aktiv. Lagersynk og webhook-mottak vil bruke
              {t("wooConnectionPanel:deNyeNoekleneFraOg")}
            </p>
            <p className="text-[12px] text-slate-500">
              {t("wooConnectionPanel:duKanAdministrereTilkoblingenFra")}
            </p>
          </div>
        )}

        <DialogFooter>
          {step === "intro" && (
            <>
              <button
                onClick={() => handleClose(false)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
                data-testid="btn-wizard-cancel"
              >
                {t("wooConnectionPanel:aVBRYT")}
              </button>
              <button
                onClick={() => setStep("creds")}
                className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider bg-emerald-600 hover:bg-emerald-700"
                data-testid="btn-wizard-next"
              >
                NESTE →
              </button>
            </>
          )}
          {step === "creds" && (
            <>
              <button
                onClick={() => setStep("intro")}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
                data-testid="btn-wizard-back"
              >
                {t("wooConnectionPanel:tILBAKE")}
              </button>
              <button
                onClick={runTest}
                disabled={!canTest || testing}
                className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="btn-wizard-test"
              >
                {testing ? "TESTER…" : "⟳ TEST KOBLING"}
              </button>
            </>
          )}
          {step === "test" && (
            <>
              <button
                onClick={() => setStep("creds")}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
                data-testid="btn-wizard-back-2"
              >
                {t("wooConnectionPanel:tILBAKE")}
              </button>
              <button
                onClick={runConnect}
                disabled={saving}
                className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50"
                data-testid="btn-wizard-connect"
              >
                {saving ? t("wooConnectionPanel:lAGRER") : t("wooConnectionPanel:lAGREOgKobleTil")}
              </button>
            </>
          )}
          {step === "done" && (
            <button
              onClick={() => handleClose(false)}
              className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider bg-emerald-600 hover:bg-emerald-700"
              data-testid="btn-wizard-done"
            >
              FERDIG
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
