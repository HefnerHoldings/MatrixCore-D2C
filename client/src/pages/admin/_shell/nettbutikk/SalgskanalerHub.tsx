// Task #2302 — Salgskanaler-hub. Liste over koblede kanaler (Google
// Shopping, Meta, Amazon, eBay, Etsy, TikTok, Pinterest, POS, Live).
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;
const nav = nettbutikkNav("salgskanaler");

interface ChannelRow {
  id: string;
  type: string;
  name: string;
  status: "inactive" | "active" | "error" | "pending_setup";
  feedSlug: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  updatedAt: string;
}

const TYPE_LABELS: Record<string, string> = {
  google_shopping: "Google Shopping",
  meta_commerce: "Meta Commerce",
  amazon: "Amazon",
  ebay: "eBay",
  etsy: "Etsy",
  komplett: "Komplett Marketplace",
  tiktok_shop: "TikTok Shop",
  pinterest: "Pinterest",
  pos: "POS / kasse",
  live_shopping: "Live shopping",
  bambuser: "Bambuser",
};

const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "neutral"> = {
  active: "ok",
  pending_setup: "warn",
  error: "crit",
  inactive: "neutral",
};

export default function SalgskanalerHub() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({ type: "google_shopping", name: "" });

  const channelsQ = useQuery<{ channels: ChannelRow[]; supportedTypes: string[] }>({
    queryKey: ["/api/admin/channels"],
  });

  // Task #2468 — hent rejected-count pr. kanal slik at vi kan vise et
  // lite rødt merke pr. kanal-rad uten å åpne hver kanal-detalj.
  // Task #2735 — Henter også `rejectedNewByChannel` (nye avvisninger
  // siste 24t) slik at radmerket kan vise et lite "+N nye" som speiler
  // den daglige summary-e-posten i #2724.
  const summaryQ = useQuery<{ rejectedByChannel: Record<string, number>; rejectedNewByChannel?: Record<string, number> }>({
    queryKey: ["/api/admin/channels/summary"],
  });
  const rejectedByChannel = summaryQ.data?.rejectedByChannel ?? {};
  const rejectedNewByChannel = summaryQ.data?.rejectedNewByChannel ?? {};

  const createM = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", "/api/admin/channels", form);
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Kanal opprettet" });
      setForm({ type: "google_shopping", name: "" });
      qc.invalidateQueries({ queryKey: ["/api/admin/channels"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const channels = channelsQ.data?.channels ?? [];
  const supported = channelsQ.data?.supportedTypes ?? Object.keys(TYPE_LABELS);

  // Task #2723 — Innstillinger for daglig sammendrag av avviste produkter.
  // API skiller mellom mottakere admin har lagret eksplisitt
  // (`configuredRecipients`) og hva jobben faktisk ville sendt til nå
  // (`effectiveRecipients`). UI binder input til konfigurerte mottakere
  // slik at vi ikke ved et uhell persisterer fallback-adressen som om
  // den var et bevisst valg.
  const digestQ = useQuery<{ settings: {
    enabled: boolean;
    hourOslo: number;
    configuredRecipients: string[];
    effectiveRecipients: string[];
    usingFallback: boolean;
  } }>({
    queryKey: ["/api/admin/channels/digest-settings"],
  });
  const [digestForm, setDigestForm] = useState<{ enabled: boolean; recipientsText: string; hourOslo: number }>({
    enabled: true, recipientsText: "", hourOslo: 7,
  });
  useEffect(() => {
    if (digestQ.data?.settings) {
      setDigestForm({
        enabled: digestQ.data.settings.enabled,
        recipientsText: digestQ.data.settings.configuredRecipients.join(", "),
        hourOslo: digestQ.data.settings.hourOslo,
      });
    }
  }, [digestQ.data]);

  const digestM = useMutation({
    mutationFn: async () => {
      const recipients = digestForm.recipientsText
        .split(/[,;\s]+/).map((s) => s.trim()).filter((s) => s.length > 0);
      const r = await apiRequest("PUT", "/api/admin/channels/digest-settings", {
        enabled: digestForm.enabled,
        recipients,
        hourOslo: digestForm.hourOslo,
      });
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Innstillinger lagret" });
      qc.invalidateQueries({ queryKey: ["/api/admin/channels/digest-settings"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "Salgskanaler"]}
      pageTitle="Salgskanaler"
      pageSubtitle="Selg samme katalog på Google Shopping, Meta, Amazon, eBay, Etsy, TikTok, Pinterest, POS og live shopping"
      nav={nav}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-salgskanaler">
        <Card className="col-span-12">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Ny kanal</div>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Type</span>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="select-channel-type"
              >
                {supported.map((t) => (
                  <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col flex-1 min-w-[240px]">
              <span className="text-xs text-stone-500">Navn</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ditt Produkt – Google Shopping NO"
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="input-channel-name"
              />
            </label>
            <button
              onClick={() => createM.mutate()}
              disabled={createM.isPending || !form.name}
              className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
              data-testid="button-create-channel"
            >
              Opprett
            </button>
          </div>
        </Card>

        <Card className="col-span-12" data-testid="card-digest-settings">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Daglig sammendrag av avviste produkter</div>
          <p className="text-xs text-stone-500 mb-3">
            En e-post sendes hver dag på valgt tidspunkt (Europe/Oslo) med antall avviste oppføringer pr. kanal og topp-3 årsaker. Sendes bare hvis det finnes noen avviste oppføringer.
          </p>
          <div className="flex flex-wrap gap-3 items-end">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={digestForm.enabled}
                onChange={(e) => setDigestForm({ ...digestForm, enabled: e.target.checked })}
                data-testid="checkbox-digest-enabled"
              />
              Send daglig sammendrag
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Tidspunkt (Oslo)</span>
              <select
                value={digestForm.hourOslo}
                onChange={(e) => setDigestForm({ ...digestForm, hourOslo: parseInt(e.target.value, 10) })}
                disabled={!digestForm.enabled}
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="select-digest-hour"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col flex-1 min-w-[280px]">
              <span className="text-xs text-stone-500">Mottakere (komma-separert)</span>
              <input
                value={digestForm.recipientsText}
                onChange={(e) => setDigestForm({ ...digestForm, recipientsText: e.target.value })}
                placeholder="innkjop@firma.no, marked@firma.no"
                disabled={!digestForm.enabled}
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="input-digest-recipients"
              />
            </label>
            <button
              onClick={() => digestM.mutate()}
              disabled={digestM.isPending || digestQ.isLoading}
              className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
              data-testid="button-save-digest-settings"
            >
              Lagre
            </button>
          </div>
          {digestQ.data?.settings.usingFallback && (
            <div className="text-xs text-amber-700 mt-2" data-testid="text-digest-no-recipients">
              Ingen mottakere lagret enda — bruker {digestQ.data.settings.effectiveRecipients.join(", ")} som fallback.
            </div>
          )}
        </Card>

        <Card className="col-span-12">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Aktive kanaler</div>
          {channelsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          {!channelsQ.isLoading && channels.length === 0 && (
            <div className="text-sm text-stone-500">Ingen kanaler enda. Opprett din første ovenfor.</div>
          )}
          <ul className="divide-y divide-stone-200">
            {channels.map((c) => {
              const rejectedCount = rejectedByChannel[c.id] ?? 0;
              const rejectedNewCount = rejectedNewByChannel[c.id] ?? 0;
              return (
                <li key={c.id} className="py-3 flex items-center justify-between gap-3" data-testid={`row-channel-${c.id}`}>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium flex items-center gap-2 flex-wrap">
                      {c.name}
                      <StatusPill tone={STATUS_TONE[c.status] ?? "neutral"}>{c.status}</StatusPill>
                      <span className="text-xs text-stone-500">{TYPE_LABELS[c.type] ?? c.type}</span>
                      {rejectedCount > 0 && (
                        <Link
                          href={`/admin/nettbutikk/kanal/${c.id}#card-channel-rejections`}
                          className="text-xs px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-medium hover:bg-rose-200 inline-flex items-center gap-1"
                          data-testid={`badge-channel-rejected-${c.id}`}
                          title={rejectedNewCount > 0
                            ? `${rejectedCount} avvist totalt, ${rejectedNewCount} nye siste 24t`
                            : "Hopp til avviste oppføringer"}
                        >
                          <span>{rejectedCount} avvist</span>
                          {rejectedNewCount > 0 && (
                            <span
                              className="text-[10px] px-1 rounded bg-amber-200 text-amber-900 font-semibold"
                              data-testid={`badge-channel-rejected-new-${c.id}`}
                            >
                              +{rejectedNewCount} nye
                            </span>
                          )}
                        </Link>
                      )}
                    </div>
                    <div className="text-xs text-stone-500">
                      {c.lastSyncAt
                        ? `Sist synkronisert ${new Date(c.lastSyncAt).toLocaleString("nb-NO")}`
                        : "Aldri synkronisert"}
                      {c.lastSyncError && <span className="text-rose-700"> · {c.lastSyncError}</span>}
                    </div>
                  </div>
                  <Link
                    href={`/admin/nettbutikk/kanal/${c.id}`}
                    className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200"
                    data-testid={`link-channel-detail-${c.id}`}
                  >
                    Åpne
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
