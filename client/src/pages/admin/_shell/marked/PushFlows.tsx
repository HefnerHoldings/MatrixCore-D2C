// Task #452 — Push-kanal-side under Marked → Meldinger.
// Viser VAPID-status, abonnenter, push-flows og test-send.
import { useState } from "react";
import { NerveShell, KpiCard, Card, StatusPill, ACCENTS, markedNav } from "../shared/_shell";
import { useMarketingFlows, useMarketingPushStatus, adminModulesApi } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { subscribePush, unsubscribePush, getActiveSubscription } from "@/lib/pushClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" | "ok" }) {
  const cls =
    tone === "warn"
      ? "bg-amber-50 border-amber-200 text-amber-800"
      : tone === "ok"
        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
        : "bg-slate-50 border-slate-100 text-slate-500";
  return (
    <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>
      {children}
    </div>
  );
}

export default function PushFlows() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const status = useMarketingPushStatus();
  const flowsQ = useMarketingFlows({ channel: "push" });

  const [testTitle, setTestTitle] = useState("Hei fra Ditt Produkt");
  const [testBody, setTestBody] = useState("Bestillingen din er sendt ✦");
  const [sending, setSending] = useState(false);
  const [subBusy, setSubBusy] = useState(false);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);

  async function refreshSubState() {
    const sub = await getActiveSubscription();
    setSubscribed(!!sub);
  }

  async function handleSubscribe() {
    setSubBusy(true);
    const res = await subscribePush();
    setSubBusy(false);
    if (res.ok) {
      toast({ title: "Abonnement registrert" });
      status.refetch();
      refreshSubState();
    } else {
      toast({ title: "Kunne ikke abonnere", description: res.error, variant: "destructive" });
    }
  }

  async function handleUnsubscribe() {
    setSubBusy(true);
    const res = await unsubscribePush();
    setSubBusy(false);
    if (res.ok) {
      toast({ title: "Abonnement avsluttet" });
      status.refetch();
      refreshSubState();
    } else {
      toast({ title: "Kunne ikke avslutte", description: res.error, variant: "destructive" });
    }
  }

  async function sendTest() {
    setSending(true);
    try {
      const res = await adminModulesApi.sendTestPush({ title: testTitle, body: testBody });
      toast({ title: "Test-push sendt", description: `Til: ${res.endpoint.slice(0, 60)}…` });
    } catch (err) {
      toast({
        title: "Kunne ikke sende test-push",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  }

  // Trigge sub-state én gang ved mount.
  if (subscribed === null) {
    refreshSubState().catch(() => setSubscribed(false));
  }

  const cfg = status.data;
  const subscribers = cfg?.activeSubscribers ?? 0;
  const flows = flowsQ.data?.rows ?? [];

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Marked", "Push-flows"]}
      pageTitle="Push-flows"
      pageSubtitle="Web push og PWA-meldinger"
      nav={markedNav("push")}
      accent={accent}
    >
      <div className="space-y-6 py-6 px-6">
        {!cfg ? (
          <StateNote testId="status-loading">Henter push-status …</StateNote>
        ) : !cfg.configured ? (
          <StateNote tone="warn" testId="status-banner">
            Push er ikke konfigurert. {cfg.reason ?? "Sett VAPID_PUBLIC_KEY og VAPID_PRIVATE_KEY."}
          </StateNote>
        ) : (
          <StateNote tone="ok" testId="status-banner">
            {t("pushFlows.vapidOk", { count: subscribers })}
          </StateNote>
        )}

        <div className="grid grid-cols-3 gap-3">
          <KpiCard label={"Aktive abonnenter"} value={String(subscribers)} hint="Aktive nettlesere" tone="positive" />
          <KpiCard label="Flows" value={String(flows.length)} hint="Med push-blokk" />
          <KpiCard label="Status" value={cfg?.configured ? "Klar" : "Mangler nøkkel"} tone={cfg?.configured ? "positive" : "warning"} />
        </div>

        <Card title="Abonner denne nettleseren" subtitle={"Bruk knappene for å teste fra din egen enhet"}>
          <div className="flex items-center gap-2">
            <button
              disabled={subBusy || !cfg?.configured}
              onClick={handleSubscribe}
              className="text-[12px] bg-pink-600 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-subscribe-self"
            >
              {subBusy ? "Jobber …" : subscribed ? "Re-abonner" : "Abonner"}
            </button>
            <button
              disabled={subBusy || !subscribed}
              onClick={handleUnsubscribe}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-unsubscribe-self"
            >
              Avslutt
            </button>
            {subscribed !== null && (
              <span className="text-[11px] text-slate-500" data-testid="text-sub-state">
                {subscribed ? "Du er abonnert" : "Ikke abonnert i denne nettleseren"}
              </span>
            )}
          </div>
        </Card>

        <Card title="Send test-push" subtitle="Sendes til siste aktive abonnent">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] tracking-wider uppercase text-slate-500">Tittel</label>
              <input
                value={testTitle}
                onChange={(e) => setTestTitle(e.target.value)}
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                data-testid="input-test-title"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider uppercase text-slate-500">Tekst</label>
              <input
                value={testBody}
                onChange={(e) => setTestBody(e.target.value)}
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
                data-testid="input-test-body"
              />
            </div>
          </div>
          <div className="mt-3">
            <button
              disabled={sending || subscribers === 0 || !cfg?.configured}
              onClick={sendTest}
              className="text-[12px] bg-slate-900 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-send-test-push"
            >
              {sending ? "Sender …" : "Send test-push"}
            </button>
          </div>
        </Card>

        <Card title="Push-flows" subtitle="Flows som inneholder en push-blokk">
          {flowsQ.isLoading && <StateNote testId="flows-loading">Henter flows …</StateNote>}
          {flowsQ.isError && <StateNote tone="warn" testId="flows-error">Kunne ikke hente flows.</StateNote>}
          {flowsQ.isSuccess && flows.length === 0 && (
            <StateNote testId="flows-empty">Ingen push-flows enda. Lag et i flow-bygger.</StateNote>
          )}
          {flowsQ.isSuccess && flows.length > 0 && (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {flows.map((f) => (
                <li key={f.id} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-push-flow-${f.id}`}>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{f.name}</div>
                    <div className="text-[11px] text-slate-500">{f.channels.join(" + ")} · v{f.version}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone={f.isActive ? "ok" : "warn"}>{f.isActive ? "Aktiv" : "Utkast"}</StatusPill>
                    <a
                      href={`/admin/marked/epost-bygger?id=${f.id}`}
                      className="text-[12px] text-pink-600 hover:underline"
                      data-testid={`link-edit-flow-${f.id}`}
                    >
                      {"Rediger"}
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
