// Task #2302 — Kanal-detaljer: konfigurasjon (settings JSON), test-kobling,
// manuell sync-trigger, sync-jobb-historikk, kanal-ordre.
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "./_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;
const nav = nettbutikkNav("salgskanaler");

interface ChannelRow {
  id: string;
  type: string;
  name: string;
  status: string;
  feedSlug: string | null;
  settings: Record<string, unknown>;
  lastSyncAt: string | null;
  lastSyncError: string | null;
}

interface JobRow {
  id: string; type: string; status: string; itemsProcessed: number;
  itemsFailed: number; message: string | null; startedAt: string; finishedAt: string | null;
}

interface OrderRow {
  id: string; channelOrderId: string; status: string;
  amountOre: number | null; currency: string | null; receivedAt: string;
}

// Task #2455 — Avviste oppføringer fra Amazon/Google vises i egen seksjon.
interface AssignmentRow {
  id: string;
  productId: string;
  productName: string | null;
  channelSku: string | null;
  channelStatus: string;
  rejectionReason: string | null;
  rejectionNotifiedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

const SYNC_TYPES = ["products", "inventory", "prices", "orders", "feed_rebuild"] as const;

export default function KanalDetalj() {
  const [, params] = useRoute("/admin/nettbutikk/kanal/:id");
  const channelId = params?.id ?? "";
  const { toast } = useToast();
  const qc = useQueryClient();

  const channelsQ = useQuery<{ channels: ChannelRow[] }>({
    queryKey: ["/api/admin/channels"],
  });
  const channel = useMemo(
    () => channelsQ.data?.channels.find((c) => c.id === channelId),
    [channelsQ.data, channelId],
  );

  const jobsQ = useQuery<{ jobs: JobRow[] }>({
    queryKey: [`/api/admin/channels/${channelId}/jobs`],
    enabled: !!channelId,
  });
  const ordersQ = useQuery<{ orders: OrderRow[] }>({
    queryKey: [`/api/admin/channels/${channelId}/orders`],
    enabled: !!channelId,
  });
  const assignmentsQ = useQuery<{ assignments: AssignmentRow[] }>({
    queryKey: [`/api/admin/channels/${channelId}/assignments`],
    enabled: !!channelId,
  });

  const [settingsJson, setSettingsJson] = useState<string>("");
  const settingsInitialized = useMemo(() => {
    if (!channel) return false;
    if (settingsJson === "") {
      setSettingsJson(JSON.stringify(channel.settings ?? {}, null, 2));
    }
    return true;
  }, [channel, settingsJson]);

  const saveM = useMutation({
    mutationFn: async () => {
      const parsed = JSON.parse(settingsJson || "{}");
      const r = await apiRequest("PATCH", `/api/admin/channels/${channelId}`, { settings: parsed });
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Konfig lagret" });
      qc.invalidateQueries({ queryKey: ["/api/admin/channels"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const testM = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/admin/channels/${channelId}/test`)).json(),
    onSuccess: (data: { ok: boolean; message: string }) => {
      toast({ title: data.ok ? "Kobling OK" : "Mangler", description: data.message, variant: data.ok ? "default" : "destructive" });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const syncM = useMutation({
    mutationFn: async (type: string) => (await apiRequest("POST", `/api/admin/channels/${channelId}/sync`, { type })).json(),
    onSuccess: (data: { ok: boolean; message?: string }) => {
      toast({ title: data.ok ? "Sync startet" : "Hoppet over", description: data.message ?? "" });
      qc.invalidateQueries({ queryKey: [`/api/admin/channels/${channelId}/jobs`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/channels/${channelId}/assignments`] });
      qc.invalidateQueries({ queryKey: ["/api/admin/channels"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  // Task #2455 — Filtrér ut bare avviste oppføringer for varslings-kortet.
  const rejectedAssignments = useMemo(
    () => (assignmentsQ.data?.assignments ?? []).filter((a) => a.channelStatus === "rejected"),
    [assignmentsQ.data],
  );
  const supportsRejection = channel ? (channel.type === "amazon" || channel.type === "google_shopping") : false;

  const deleteM = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", `/api/admin/channels/${channelId}`)).json(),
    onSuccess: () => {
      toast({ title: "Slettet" });
      qc.invalidateQueries({ queryKey: ["/api/admin/channels"] });
      window.location.href = "/admin/nettbutikk/kanaler";
    },
  });

  if (!channel) {
    return (
      <NerveShell
        activeHub="nettbutikk"
        brand="MatrixCORE"
        productName="MATRIXCORE"
        pageCrumbs={["Nettbutikk", "Salgskanaler", "Kanal"]}
        pageTitle="Kanal"
        pageSubtitle=""
        nav={nav}
        accent={accent}
      >
        <Card className="col-span-12">
          <div className="text-sm text-stone-500">Laster eller fant ikke kanalen.</div>
        </Card>
      </NerveShell>
    );
  }

  void settingsInitialized;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "Salgskanaler", channel.name]}
      pageTitle={channel.name}
      pageSubtitle={`Type: ${channel.type} · Status: ${channel.status}`}
      nav={nav}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-kanal-detalj">
        <Card className="col-span-12 lg:col-span-7">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Konfigurasjon (JSON)</div>
          <textarea
            value={settingsJson}
            onChange={(e) => setSettingsJson(e.target.value)}
            className="w-full h-72 p-2 text-xs font-mono border border-stone-300 rounded"
            data-testid="textarea-channel-settings"
          />
          {channel.feedSlug && (
            <div className="mt-2 text-xs text-stone-500">
              Feed-slug: <code>{channel.feedSlug}</code> — full URL signeres i Google Merchant-veiviseren.
            </div>
          )}
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => saveM.mutate()}
              disabled={saveM.isPending}
              className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
              data-testid="button-save-settings"
            >
              Lagre konfig
            </button>
            <button
              onClick={() => testM.mutate()}
              disabled={testM.isPending}
              className="px-3 py-1.5 text-sm rounded bg-stone-100 hover:bg-stone-200"
              data-testid="button-test-connection"
            >
              Test kobling
            </button>
            <button
              onClick={() => { if (confirm(`Slette kanalen "${channel.name}"?`)) deleteM.mutate(); }}
              className="px-3 py-1.5 text-sm rounded bg-rose-100 hover:bg-rose-200 text-rose-700 ml-auto"
              data-testid="button-delete-channel"
            >
              Slett kanal
            </button>
          </div>
        </Card>

        <Card className="col-span-12 lg:col-span-5">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Manuell sync</div>
          <div className="flex flex-col gap-2">
            {SYNC_TYPES.map((t) => (
              <button
                key={t}
                onClick={() => syncM.mutate(t)}
                disabled={syncM.isPending}
                className="px-3 py-1.5 text-sm rounded bg-stone-100 hover:bg-stone-200 text-left"
                data-testid={`button-sync-${t}`}
              >
                {t === "products" && "Synk produkter"}
                {t === "inventory" && "Synk lager"}
                {t === "prices" && "Synk priser"}
                {t === "orders" && "Hent ordre"}
                {t === "feed_rebuild" && "Re-bygg feed"}
              </button>
            ))}
          </div>
        </Card>

        {supportsRejection && (
          <Card className="col-span-12" data-testid="card-channel-rejections">
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs uppercase tracking-wider text-stone-500">
                Avviste oppføringer ({channel.type === "amazon" ? "Amazon SP-API" : "Google Merchant Center"})
              </div>
              {rejectedAssignments.length > 0 && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-medium" data-testid="badge-rejection-count">
                  {rejectedAssignments.length} avvist
                </span>
              )}
            </div>
            {assignmentsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
            {!assignmentsQ.isLoading && rejectedAssignments.length === 0 && (
              <div className="text-sm text-stone-500" data-testid="text-no-rejections">
                Ingen avviste oppføringer. Når plattformen avviser et produkt
                (manglende GTIN, dårlig bilde, prisbrudd osv.) dukker det opp her,
                og admin får e-post første gang.
              </div>
            )}
            {rejectedAssignments.length > 0 && (
              <ul className="divide-y divide-stone-200" data-testid="list-channel-rejections">
                {rejectedAssignments.map((a) => (
                  <li key={a.id} className="py-3 text-xs" data-testid={`row-rejection-${a.id}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm text-stone-900 truncate" data-testid={`text-rejection-product-${a.id}`}>
                          {a.productName ?? "(ukjent produkt)"}
                          {a.channelSku && (
                            <span className="ml-2 font-mono text-stone-500 text-xs">{a.channelSku}</span>
                          )}
                        </div>
                        <div className="text-rose-700 mt-1" data-testid={`text-rejection-reason-${a.id}`}>
                          {a.rejectionReason ?? a.lastError ?? "Ukjent årsak"}
                        </div>
                        <div className="text-stone-500 mt-1">
                          {a.rejectionNotifiedAt
                            ? `Varsel sendt ${new Date(a.rejectionNotifiedAt).toLocaleString("nb-NO")}`
                            : "Varsel sendes ved neste sync"}
                          {a.updatedAt && ` · oppdatert ${new Date(a.updatedAt).toLocaleString("nb-NO")}`}
                        </div>
                      </div>
                      <StatusPill tone="crit">avvist</StatusPill>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <Card className="col-span-12 lg:col-span-7">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Sync-historikk</div>
          {jobsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          <ul className="divide-y divide-stone-200">
            {(jobsQ.data?.jobs ?? []).map((j) => (
              <li key={j.id} className="py-2 flex items-center justify-between gap-2 text-xs" data-testid={`row-job-${j.id}`}>
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{j.type}
                    <StatusPill tone={j.status === "completed" ? "ok" : j.status === "failed" ? "crit" : "warn"}>{j.status}</StatusPill>
                  </div>
                  <div className="text-stone-500 truncate">
                    {new Date(j.startedAt).toLocaleString("nb-NO")} · prosessert {j.itemsProcessed}, feilet {j.itemsFailed}
                    {j.message && ` · ${j.message}`}
                  </div>
                </div>
              </li>
            ))}
            {(jobsQ.data?.jobs ?? []).length === 0 && !jobsQ.isLoading && (
              <li className="py-2 text-xs text-stone-500">Ingen sync-jobber enda.</li>
            )}
          </ul>
        </Card>

        <Card className="col-span-12 lg:col-span-5">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Kanal-ordre</div>
          {ordersQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          <ul className="divide-y divide-stone-200">
            {(ordersQ.data?.orders ?? []).map((o) => (
              <li key={o.id} className="py-2 text-xs" data-testid={`row-channel-order-${o.id}`}>
                <div className="font-medium">{o.channelOrderId}
                  <StatusPill tone={o.status === "fulfilled" ? "ok" : o.status === "failed" ? "crit" : "warn"}>{o.status}</StatusPill>
                </div>
                <div className="text-stone-500">
                  {new Date(o.receivedAt).toLocaleString("nb-NO")}
                  {typeof o.amountOre === "number" && ` · ${(o.amountOre / 100).toFixed(2)} ${o.currency ?? ""}`}
                </div>
              </li>
            ))}
            {(ordersQ.data?.orders ?? []).length === 0 && !ordersQ.isLoading && (
              <li className="py-2 text-xs text-stone-500">Ingen ordre fra kanalen enda.</li>
            )}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
