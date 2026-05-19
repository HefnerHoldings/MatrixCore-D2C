// Task #2501 — Helpdesk-eskaleringer: regler + chat-widget-konfig +
// kanal-credentials (Instagram/TikTok DM).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;

interface Action { type: "reassign" | "set_priority" | "notify_email"; value: string }
interface Rule {
  id: string;
  name: string;
  trigger: "sla_breach" | "negative_csat" | "high_clv_priority";
  config: Record<string, unknown>;
  actions: Action[];
  isActive: boolean;
  cooldownMinutes: number;
  lastRunAt: string | null;
}
interface WidgetConfig {
  id: string;
  frontId: string;
  enabled: boolean;
  primaryColor: string;
  position: "bottom-right" | "bottom-left";
  greeting: string | null;
  offlineMessage: string | null;
  consentText: string | null;
  showOutsideHours: boolean;
}
interface ChannelCred {
  id: string;
  provider: "instagram_dm" | "facebook_dm" | "tiktok_dm";
  externalAccountId: string;
  displayName: string | null;
  isActive: boolean;
  testMode: boolean;
  webhookVerifyToken: string | null;
  tokenExpiresAt: string | null;
}

// Task #2854 — fargekoding for token-utløp så agenten kan rotere før det
// smeller. <7 d = rødt, <30 d = gult, ellers nøytralt. Allerede utløpt
// behandles som rødt (mest kritisk).
type TokenExpiryStatus = "expired" | "soon" | "warn" | "ok" | "none";
function tokenExpiryStatus(iso: string | null, now: Date = new Date()): { status: TokenExpiryStatus; daysLeft: number | null } {
  if (!iso) return { status: "none", daysLeft: null };
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return { status: "none", daysLeft: null };
  const days = Math.floor((t - now.getTime()) / 86_400_000);
  if (days < 0) return { status: "expired", daysLeft: days };
  if (days < 7) return { status: "soon", daysLeft: days };
  if (days < 30) return { status: "warn", daysLeft: days };
  return { status: "ok", daysLeft: days };
}
const EXPIRY_CLASS: Record<TokenExpiryStatus, string> = {
  expired: "text-rose-300 font-semibold",
  soon: "text-rose-300 font-semibold",
  warn: "text-amber-300 font-semibold",
  ok: "text-amber-200/70",
  none: "text-amber-200/40",
};
function formatExpiry(iso: string | null, status: TokenExpiryStatus, daysLeft: number | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  const date = d.toLocaleDateString("nb-NO", { year: "numeric", month: "short", day: "numeric" });
  if (status === "expired") return `${date} (utløpt for ${Math.abs(daysLeft ?? 0)} d siden)`;
  if (daysLeft === null) return date;
  return `${date} (om ${daysLeft} d)`;
}

interface RuleDraft {
  id?: string;
  name: string;
  trigger: Rule["trigger"];
  configJson: string;
  actionsJson: string;
  cooldownMinutes: number;
  isActive: boolean;
}
const EMPTY_RULE: RuleDraft = {
  name: "",
  trigger: "sla_breach",
  configJson: '{ "scope": "first_response" }',
  actionsJson: '[ { "type": "set_priority", "value": "high" } ]',
  cooldownMinutes: 60,
  isActive: true,
};

export default function HelpdeskEskaleringer() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"regler" | "widget" | "kanaler">("regler");
  const [draft, setDraft] = useState<RuleDraft | null>(null);

  const rulesQ = useQuery({
    queryKey: ["/api/admin/helpdesk/escalation-rules"],
    queryFn: () => fetchJson<{ rules: Rule[] }>("/api/admin/helpdesk/escalation-rules"),
    enabled: tab === "regler",
  });
  const widgetQ = useQuery({
    queryKey: ["/api/admin/helpdesk/widget-configs"],
    queryFn: () => fetchJson<{ configs: WidgetConfig[] }>("/api/admin/helpdesk/widget-configs"),
    enabled: tab === "widget",
  });
  const credsQ = useQuery({
    queryKey: ["/api/admin/helpdesk/channel-credentials"],
    queryFn: () => fetchJson<{ credentials: ChannelCred[] }>("/api/admin/helpdesk/channel-credentials"),
    enabled: tab === "kanaler",
  });

  const saveRule = useMutation({
    mutationFn: async (d: RuleDraft) => {
      const body = {
        name: d.name,
        trigger: d.trigger,
        config: JSON.parse(d.configJson || "{}"),
        actions: JSON.parse(d.actionsJson || "[]"),
        cooldownMinutes: d.cooldownMinutes,
        isActive: d.isActive,
      };
      if (d.id) return apiRequest("PATCH", `/api/admin/helpdesk/escalation-rules/${d.id}`, body);
      return apiRequest("POST", "/api/admin/helpdesk/escalation-rules", body);
    },
    onSuccess: () => { setDraft(null); qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/escalation-rules"] }); },
  });
  const delRule = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/helpdesk/escalation-rules/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/escalation-rules"] }),
  });
  const runNow = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/helpdesk/escalation-rules/run", {}),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk","Kundeservice","Eskaleringer"]}
      pageTitle="Eskaleringer & integrasjoner"
      pageSubtitle="Regler som løfter prioritet eller varsler ved SLA-brudd, negativ CSAT eller høy CLV. Konfig for storefront-chat-widget og DM-kanaler."
      nav={nettbutikkNav("helpdesk-eskaleringer")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="flex gap-2 mb-3">
        {(["regler","widget","kanaler"] as const).map((t) => (
          <button key={t} data-testid={`tab-${t}`} onClick={() => setTab(t)} className={`px-3 py-1 text-xs rounded ${tab===t?"bg-amber-500/80 text-black":"border border-amber-700/30 text-amber-200/70"}`}>
            {t === "regler" ? "Regler" : t === "widget" ? "Chat-widget" : "DM-kanaler"}
          </button>
        ))}
      </div>

      {tab === "regler" && <RulesTab rules={rulesQ.data?.rules ?? []} draft={draft} setDraft={setDraft} saveRule={saveRule} delRule={delRule} runNow={runNow} />}
      {tab === "widget" && <WidgetTab configs={widgetQ.data?.configs ?? []} qc={qc} />}
      {tab === "kanaler" && <ChannelsTab creds={credsQ.data?.credentials ?? []} qc={qc} />}
    </NerveShell>
  );
}

function RulesTab(props: {
  rules: Rule[];
  draft: RuleDraft | null;
  setDraft: (d: RuleDraft | null) => void;
  saveRule: ReturnType<typeof useMutation<unknown, unknown, RuleDraft>>;
  delRule: ReturnType<typeof useMutation<unknown, unknown, string>>;
  runNow: ReturnType<typeof useMutation<unknown, unknown, void>>;
}) {
  const { rules, draft, setDraft, saveRule, delRule, runNow } = props;
  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 lg:col-span-7">
        <Card title="Regler" action={
          <div className="flex gap-2">
            <button data-testid="button-run-now" disabled={runNow.isPending} onClick={() => runNow.mutate()} className="text-xs rounded border border-amber-700/30 px-2 py-1">
              {runNow.isPending ? "Kjører…" : "Kjør nå"}
            </button>
            <button data-testid="button-new-rule" onClick={() => setDraft({ ...EMPTY_RULE })} className="text-xs rounded bg-amber-500/80 text-black px-2 py-1">Ny regel</button>
          </div>
        }>
          <table className="w-full text-sm">
            <thead className="text-xs text-amber-200/60 text-left">
              <tr><th className="py-1">Navn</th><th>Trigger</th><th>Aktiv</th><th>Sist kjørt</th><th></th></tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} data-testid={`rule-row-${r.id}`} className="border-t border-amber-700/10">
                  <td className="py-1.5">{r.name}</td>
                  <td>{r.trigger}</td>
                  <td>{r.isActive ? "Ja" : "Nei"}</td>
                  <td>{r.lastRunAt ? new Date(r.lastRunAt).toLocaleString("nb-NO") : "—"}</td>
                  <td className="text-right">
                    <button className="text-xs underline mr-2" onClick={() => setDraft({
                      id: r.id, name: r.name, trigger: r.trigger,
                      configJson: JSON.stringify(r.config ?? {}, null, 2),
                      actionsJson: JSON.stringify(r.actions ?? [], null, 2),
                      cooldownMinutes: r.cooldownMinutes, isActive: r.isActive,
                    })}>Rediger</button>
                    <button className="text-xs text-rose-300 underline" onClick={() => { if (confirm(`Slett "${r.name}"?`)) delRule.mutate(r.id); }}>Slett</button>
                  </td>
                </tr>
              ))}
              {rules.length === 0 && <tr><td colSpan={5} className="py-4 text-amber-200/50">Ingen regler ennå.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
      <div className="col-span-12 lg:col-span-5">
        {draft ? (
          <Card title={draft.id ? "Rediger regel" : "Ny regel"}>
            <div className="space-y-2 text-sm">
              <input data-testid="input-rule-name" placeholder="Navn" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
              <select data-testid="select-trigger" value={draft.trigger} onChange={(e) => setDraft({ ...draft, trigger: e.target.value as Rule["trigger"] })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1">
                <option value="sla_breach">SLA-brudd</option>
                <option value="negative_csat">Negativ CSAT</option>
                <option value="high_clv_priority">Høy CLV → løft prioritet</option>
              </select>
              <label className="text-xs text-amber-200/60">Config (JSON)</label>
              <textarea data-testid="input-config" value={draft.configJson} onChange={(e) => setDraft({ ...draft, configJson: e.target.value })} rows={4} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-2 font-mono text-xs" />
              <label className="text-xs text-amber-200/60">Actions (JSON-array)</label>
              <textarea data-testid="input-actions" value={draft.actionsJson} onChange={(e) => setDraft({ ...draft, actionsJson: e.target.value })} rows={4} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-2 font-mono text-xs" />
              <div className="flex gap-2 items-center">
                <label className="text-xs">Cooldown (min):
                  <input data-testid="input-cooldown" type="number" min={0} value={draft.cooldownMinutes} onChange={(e) => setDraft({ ...draft, cooldownMinutes: Number(e.target.value) })} className="ml-2 w-20 rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
                </label>
                <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} /> Aktiv</label>
              </div>
              <div className="flex gap-2">
                <button data-testid="button-save-rule" disabled={!draft.name} onClick={() => saveRule.mutate(draft)} className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">Lagre</button>
                <button onClick={() => setDraft(null)} className="rounded border border-amber-700/30 px-3 py-1 text-sm">Avbryt</button>
              </div>
            </div>
          </Card>
        ) : (
          <Card title="Eksempel-actions">
            <pre className="text-xs text-amber-200/70 whitespace-pre-wrap">{`[
  { "type": "set_priority", "value": "high" },
  { "type": "reassign", "value": "<userId>" },
  { "type": "notify_email", "value": "drift@firma.no" }
]`}</pre>
          </Card>
        )}
      </div>
    </div>
  );
}

function WidgetTab({ configs, qc }: { configs: WidgetConfig[]; qc: ReturnType<typeof useQueryClient> }) {
  const [draft, setDraft] = useState<Partial<WidgetConfig>>({ enabled: true, primaryColor: "#111111", position: "bottom-right", showOutsideHours: true });
  const save = useMutation({
    mutationFn: async (d: Partial<WidgetConfig>) => apiRequest("PUT", "/api/admin/helpdesk/widget-configs", d),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/widget-configs"] }),
  });
  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 lg:col-span-7">
        <Card title="Konfig pr. front">
          <table className="w-full text-sm">
            <thead className="text-xs text-amber-200/60 text-left">
              <tr><th className="py-1">Front-ID</th><th>Aktiv</th><th>Farge</th><th>Posisjon</th><th></th></tr>
            </thead>
            <tbody>
              {configs.map((c) => (
                <tr key={c.id} data-testid={`widget-row-${c.id}`} className="border-t border-amber-700/10">
                  <td className="py-1.5">{c.frontId}</td>
                  <td>{c.enabled ? "Ja" : "Nei"}</td>
                  <td><span className="inline-block w-4 h-4 rounded" style={{ background: c.primaryColor }} /> {c.primaryColor}</td>
                  <td>{c.position}</td>
                  <td className="text-right">
                    <button className="text-xs underline" onClick={() => setDraft(c)}>Rediger</button>
                  </td>
                </tr>
              ))}
              {configs.length === 0 && <tr><td colSpan={5} className="py-4 text-amber-200/50">Ingen widget-konfigurasjoner ennå.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
      <div className="col-span-12 lg:col-span-5">
        <Card title="Konfig">
          <div className="space-y-2 text-sm">
            <input data-testid="input-front-id" placeholder="frontId" value={draft.frontId ?? ""} onChange={(e) => setDraft({ ...draft, frontId: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <div className="flex gap-2 items-center">
              <input type="color" value={draft.primaryColor ?? "#111111"} onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })} />
              <select value={draft.position ?? "bottom-right"} onChange={(e) => setDraft({ ...draft, position: e.target.value as WidgetConfig["position"] })} className="rounded border border-amber-700/30 bg-black/20 px-2 py-1 text-xs">
                <option value="bottom-right">bottom-right</option>
                <option value="bottom-left">bottom-left</option>
              </select>
              <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={draft.enabled ?? true} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> Aktiv</label>
            </div>
            <input placeholder="Greeting" value={draft.greeting ?? ""} onChange={(e) => setDraft({ ...draft, greeting: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <input placeholder="Offline-melding" value={draft.offlineMessage ?? ""} onChange={(e) => setDraft({ ...draft, offlineMessage: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <input placeholder="Samtykke-tekst" value={draft.consentText ?? ""} onChange={(e) => setDraft({ ...draft, consentText: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <button data-testid="button-save-widget" disabled={!draft.frontId} onClick={() => save.mutate(draft)} className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">Lagre</button>
            {draft.frontId && (
              <div className="text-xs text-amber-200/60 mt-2">
                Embed-script:
                <pre className="mt-1 whitespace-pre-wrap break-all bg-black/30 p-2 rounded">{`<script async src="${(typeof window !== "undefined" ? window.location.origin : "")}/api/storefront/v1/chat/widget.js?frontId=${encodeURIComponent(draft.frontId)}"></script>`}</pre>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

interface CredDraft {
  provider: "instagram_dm" | "facebook_dm" | "tiktok_dm";
  externalAccountId: string;
  displayName: string;
  accessToken: string;
  webhookVerifyToken: string;
  tokenExpiresAt: string;
  isActive: boolean;
  testMode: boolean;
}
const EMPTY_CRED: CredDraft = { provider: "instagram_dm", externalAccountId: "", displayName: "", accessToken: "", webhookVerifyToken: "", tokenExpiresAt: "", isActive: true, testMode: false };

type ProviderFilter = "all" | "instagram_dm" | "facebook_dm" | "tiktok_dm";

function ChannelsTab({ creds, qc }: { creds: ChannelCred[]; qc: ReturnType<typeof useQueryClient> }) {
  const [draft, setDraft] = useState<CredDraft>(EMPTY_CRED);
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const save = useMutation({
    mutationFn: async (d: CredDraft) => {
      const body: Record<string, unknown> = { ...d };
      if (d.tokenExpiresAt) {
        body.tokenExpiresAt = new Date(d.tokenExpiresAt).toISOString();
      } else {
        delete body.tokenExpiresAt;
      }
      return apiRequest("POST", "/api/admin/helpdesk/channel-credentials", body);
    },
    onSuccess: () => { setDraft(EMPTY_CRED); qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/channel-credentials"] }); },
  });
  const del = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/helpdesk/channel-credentials/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/channel-credentials"] }),
  });
  const activeTestModeCreds = creds.filter((c) => c.isActive && c.testMode);
  const filteredCreds = providerFilter === "all" ? creds : creds.filter((c) => c.provider === providerFilter);
  // Task #2854 — løft utløp-advarsel øverst slik at agenten ser kritiske
  // credentials uansett hvilket filter som er valgt.
  const expiringSoon = creds.filter((c) => {
    const s = tokenExpiryStatus(c.tokenExpiresAt).status;
    return c.isActive && (s === "expired" || s === "soon");
  });
  return (
    <div className="grid grid-cols-12 gap-4">
      {activeTestModeCreds.length > 0 && (
        <div
          data-testid="banner-test-mode-warning"
          className="col-span-12 rounded border border-amber-400/60 bg-amber-500/10 px-3 py-2 text-xs text-amber-100"
        >
          <span className="font-semibold">Test-modus er på</span> for{" "}
          {activeTestModeCreds.map((c) => `${c.provider} (${c.externalAccountId})`).join(", ")}
          . Agent-svar logges men sendes ikke til ekte kunder.
        </div>
      )}
      {expiringSoon.length > 0 && (
        <div
          data-testid="banner-token-expiring"
          className="col-span-12 rounded border border-rose-500/60 bg-rose-500/10 px-3 py-2 text-xs text-rose-100"
        >
          <span className="font-semibold">Token-rotering haster</span> for{" "}
          {expiringSoon.map((c) => {
            const { status, daysLeft } = tokenExpiryStatus(c.tokenExpiresAt);
            const suffix = status === "expired"
              ? `utløpt for ${Math.abs(daysLeft ?? 0)} d siden`
              : `${daysLeft} d igjen`;
            return `${c.provider} (${c.externalAccountId}, ${suffix})`;
          }).join(", ")}
          . Roter access-tokenet før neste DM-svar feiler.
        </div>
      )}
      <div className="col-span-12 lg:col-span-7">
        <Card title="DM-kanaler" action={
          <select
            data-testid="select-provider-filter"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value as ProviderFilter)}
            className="text-xs rounded border border-amber-700/30 bg-black/20 px-2 py-1"
          >
            <option value="all">Alle kanaler</option>
            <option value="instagram_dm">Instagram DM</option>
            <option value="facebook_dm">Facebook Messenger</option>
            <option value="tiktok_dm">TikTok DM</option>
          </select>
        }>
          <table className="w-full text-sm">
            <thead className="text-xs text-amber-200/60 text-left">
              <tr><th className="py-1">Kanal</th><th>Account</th><th>Navn</th><th>Aktiv</th><th>Test-modus</th><th>Token utløper</th><th></th></tr>
            </thead>
            <tbody>
              {filteredCreds.map((c) => {
                const { status, daysLeft } = tokenExpiryStatus(c.tokenExpiresAt);
                return (
                  <tr key={c.id} data-testid={`cred-row-${c.id}`} className="border-t border-amber-700/10">
                    <td className="py-1.5">{c.provider}</td>
                    <td className="font-mono text-xs">{c.externalAccountId}</td>
                    <td>{c.displayName ?? "—"}</td>
                    <td>{c.isActive ? "Ja" : "Nei"}</td>
                    <td data-testid={`text-test-mode-${c.id}`}>
                      {c.testMode ? <span className="text-amber-300 font-semibold">PÅ</span> : <span className="text-amber-200/50">av</span>}
                    </td>
                    <td data-testid={`text-token-expires-${c.id}`} data-status={status} className={EXPIRY_CLASS[status]}>
                      {formatExpiry(c.tokenExpiresAt, status, daysLeft)}
                    </td>
                    <td className="text-right"><button className="text-xs text-rose-300 underline" onClick={() => { if (confirm("Fjern?")) del.mutate(c.id); }}>Slett</button></td>
                  </tr>
                );
              })}
              {filteredCreds.length === 0 && <tr><td colSpan={7} className="py-4 text-amber-200/50">{creds.length === 0 ? "Ingen DM-kanaler." : "Ingen kanaler matcher filteret."}</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
      <div className="col-span-12 lg:col-span-5">
        <Card title="Legg til / oppdater">
          <div className="space-y-2 text-sm">
            <select data-testid="select-provider" value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value as CredDraft["provider"] })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1">
              <option value="instagram_dm">Instagram DM</option>
              <option value="facebook_dm">Facebook Messenger</option>
              <option value="tiktok_dm">TikTok DM</option>
            </select>
            <input data-testid="input-account-id" placeholder="External account-ID" value={draft.externalAccountId} onChange={(e) => setDraft({ ...draft, externalAccountId: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <input placeholder="Display-navn (valgfritt)" value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <input data-testid="input-access-token" type="password" placeholder="Access-token" value={draft.accessToken} onChange={(e) => setDraft({ ...draft, accessToken: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <input data-testid="input-verify-token" placeholder="Webhook verify-token" value={draft.webhookVerifyToken} onChange={(e) => setDraft({ ...draft, webhookVerifyToken: e.target.value })} className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
            <label className="text-xs text-amber-200/70 flex flex-col gap-1">
              Token utløper (valgfritt)
              <input
                data-testid="input-token-expires-at"
                type="date"
                value={draft.tokenExpiresAt}
                onChange={(e) => setDraft({ ...draft, tokenExpiresAt: e.target.value })}
                className="w-full rounded border border-amber-700/30 bg-black/20 px-2 py-1"
              />
            </label>
            <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} /> Aktiv</label>
            <label className="text-xs flex items-center gap-1">
              <input
                data-testid="checkbox-test-mode"
                type="checkbox"
                checked={draft.testMode}
                onChange={(e) => setDraft({ ...draft, testMode: e.target.checked })}
              /> Test-modus (ingen ekte DM sendes)
            </label>
            {draft.testMode && (
              <div data-testid="text-test-mode-help" className="text-xs text-amber-300/80">
                Outbound svar logges som dry-run og sendes ikke til Meta/TikTok. Bruk for QA og opplæring.
              </div>
            )}
            <div className="text-xs text-amber-200/60">
              Webhook-URL:<br />
              <code>/api/webhooks/helpdesk/{draft.provider === "instagram_dm" ? "instagram" : draft.provider === "facebook_dm" ? "facebook" : "tiktok"}</code>
            </div>
            <button data-testid="button-save-cred" disabled={!draft.externalAccountId} onClick={() => save.mutate(draft)} className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">Lagre</button>
          </div>
        </Card>
      </div>
    </div>
  );
}
