// Task #2302 — Kanal-detaljer: konfigurasjon (settings JSON), test-kobling,
// manuell sync-trigger, sync-jobb-historikk, kanal-ordre.
// Task #2353 — Credentials-fane for å sette plattform-spesifikke secrets
// (eBay/Amazon/Etsy/TikTok/Meta/Pinterest/Komplett) via det krypterte
// `POST /api/admin/channels/:id/secrets`-endepunktet, med list/slett-støtte
// og "Test kobling"-knapp som kaller adapter-testen.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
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
  rejectedFirstSeenAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

// Task #2735 — Samme 24t-vindu som den daglige summary-e-posten i
// task #2724, slik at "NY"-merket i UI og e-posten stemmer overens.
const NEW_REJECTION_WINDOW_MS = 24 * 60 * 60 * 1000;
function isNewRejection(firstSeenAt: string | null): boolean {
  if (!firstSeenAt) return false;
  const ts = new Date(firstSeenAt).getTime();
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < NEW_REJECTION_WINDOW_MS;
}

const SYNC_TYPES = ["products", "inventory", "prices", "orders", "feed_rebuild"] as const;

// Task #2353 — Hvilke secret-nøkler som forventes pr. plattform. Speilet etter
// `loadSecrets(...)`-kallene i hver adapter, så lagring her dekker det
// adapterne faktisk leser ved sync / testConnection.
interface CredentialField {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
}
const CREDENTIAL_FIELDS: Record<string, CredentialField[]> = {
  amazon: [
    { key: "lwa_client_id", label: "LWA client_id", required: true },
    { key: "lwa_client_secret", label: "LWA client_secret", required: true },
    { key: "lwa_refresh_token", label: "LWA refresh_token", required: true, hint: "Login with Amazon refresh-token fra SP-API-app." },
  ],
  ebay: [
    { key: "client_id", label: "client_id", required: true },
    { key: "client_secret", label: "client_secret", required: true },
    { key: "refresh_token", label: "refresh_token", required: true, hint: "OAuth refresh-token fra eBay Developer-konto." },
  ],
  etsy: [
    { key: "api_key", label: "api_key", required: true },
    { key: "client_id", label: "client_id" },
    { key: "refresh_token", label: "refresh_token" },
  ],
  tiktok_shop: [
    { key: "app_key", label: "app_key", required: true },
    { key: "app_secret", label: "app_secret", required: true },
    { key: "access_token", label: "access_token", required: true },
    { key: "refresh_token", label: "refresh_token", hint: "Brukes til å fornye access_token før utløp." },
    { key: "shop_id", label: "shop_id", required: true, hint: "TikTok Shop-ID. Speil verdien til `settings.shop_id` i konfigurasjons-fanen — adapteren leser settings, ikke secrets." },
    { key: "shop_cipher", label: "shop_cipher", hint: "Brukes til signering. Speil til `settings.shop_cipher`." },
  ],
  meta_commerce: [
    { key: "access_token", label: "access_token", required: true, hint: "Long-lived Meta Graph-token (Catalog Management-scope)." },
  ],
  pinterest: [
    { key: "client_id", label: "client_id", required: true },
    { key: "client_secret", label: "client_secret", required: true },
    { key: "access_token", label: "access_token", required: true },
    { key: "refresh_token", label: "refresh_token" },
  ],
  komplett: [
    { key: "api_key", label: "api_key", required: true, hint: "Bearer-token fra Komplett-partnerportalen." },
    { key: "webhook_secret", label: "webhook_secret", hint: "Valgfri — signaturverifisering for innkommende webhooks." },
  ],
};

interface SecretRow { key: string; lastRotatedAt: string; keyVersion: number; preview: string; }

function CredentialsCard({ channelId, channelType }: { channelId: string; channelType: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const fields = CREDENTIAL_FIELDS[channelType] ?? [];
  const knownKeys = useMemo(() => new Set(fields.map((f) => f.key)), [fields]);

  const secretsQ = useQuery<{ secrets: SecretRow[] }>({
    queryKey: [`/api/admin/channels/${channelId}/secrets`],
  });
  const stored = useMemo(() => {
    const map: Record<string, SecretRow> = {};
    (secretsQ.data?.secrets ?? []).forEach((s) => { map[s.key] = s; });
    return map;
  }, [secretsQ.data]);

  const [values, setValues] = useState<Record<string, string>>({});
  const [customKey, setCustomKey] = useState("");
  const [customValue, setCustomValue] = useState("");

  const setM = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => {
      const r = await apiRequest("POST", `/api/admin/channels/${channelId}/secrets`, { key, value });
      return r.json();
    },
    onSuccess: (_d, vars) => {
      toast({ title: "Lagret", description: `Secret "${vars.key}" oppdatert.` });
      setValues((v) => ({ ...v, [vars.key]: "" }));
      qc.invalidateQueries({ queryKey: [`/api/admin/channels/${channelId}/secrets`] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke lagre", description: e.message, variant: "destructive" }),
  });

  const deleteM = useMutation({
    mutationFn: async (key: string) => (await apiRequest("DELETE", `/api/admin/channels/${channelId}/secrets/${key}`)).json(),
    onSuccess: (_d, key) => {
      toast({ title: "Slettet", description: `Secret "${key}" fjernet.` });
      qc.invalidateQueries({ queryKey: [`/api/admin/channels/${channelId}/secrets`] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke slette", description: e.message, variant: "destructive" }),
  });

  const testM = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/admin/channels/${channelId}/test`)).json(),
    onSuccess: (data: { ok: boolean; message: string }) => {
      toast({
        title: data.ok ? "Kobling OK" : "Kobling feilet",
        description: data.message,
        variant: data.ok ? "default" : "destructive",
      });
    },
    onError: (e: Error) => toast({ title: "Test feilet", description: e.message, variant: "destructive" }),
  });

  const orphanSecrets = (secretsQ.data?.secrets ?? []).filter((s) => !knownKeys.has(s.key));

  return (
    <Card className="col-span-12" data-testid="card-credentials">
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-xs uppercase tracking-wider text-stone-500">Credentials</div>
          <div className="text-sm text-stone-700 mt-0.5">
            Plattform: <span className="font-mono">{channelType}</span> · Verdier krypteres og vises aldri i klartekst etter lagring.
          </div>
        </div>
        <button
          onClick={() => testM.mutate()}
          disabled={testM.isPending}
          className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
          data-testid="button-credentials-test"
        >
          {testM.isPending ? "Tester…" : "Test forbindelse"}
        </button>
      </div>

      {fields.length === 0 && (
        <div className="text-sm text-stone-500 mb-3" data-testid="text-credentials-none-required">
          Denne plattformen krever ingen egne secrets her — bruk konfigurasjon (JSON) eller egne env-vars.
        </div>
      )}

      {fields.length > 0 && (
        <div className="space-y-3" data-testid="list-credential-fields">
          {fields.map((f) => {
            const existing = stored[f.key];
            return (
              <div key={f.key} className="border border-stone-200 rounded p-3" data-testid={`field-credential-${f.key}`}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-sm font-medium text-stone-800">
                    {f.label}
                    {f.required && <span className="text-rose-600 ml-1">*</span>}
                  </label>
                  <div className="flex items-center gap-2">
                    {existing ? (
                      <>
                        <span className="text-xs text-stone-500" data-testid={`text-credential-status-${f.key}`}>
                          Lagret · ••••••  · v{existing.keyVersion} · {new Date(existing.lastRotatedAt).toLocaleDateString("nb-NO")}
                        </span>
                        <button
                          onClick={() => { if (confirm(`Slette "${f.key}"?`)) deleteM.mutate(f.key); }}
                          className="text-xs px-2 py-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-700"
                          data-testid={`button-delete-credential-${f.key}`}
                        >
                          Slett
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-stone-400" data-testid={`text-credential-empty-${f.key}`}>Ikke satt</span>
                    )}
                  </div>
                </div>
                {f.hint && <div className="text-xs text-stone-500 mb-2">{f.hint}</div>}
                <div className="flex gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={values[f.key] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    placeholder={existing ? "Ny verdi for å rotere…" : "Lim inn verdi…"}
                    className="flex-1 px-2 py-1.5 text-sm font-mono border border-stone-300 rounded"
                    data-testid={`input-credential-${f.key}`}
                  />
                  <button
                    onClick={() => {
                      const value = (values[f.key] ?? "").trim();
                      if (!value) {
                        toast({ title: "Tom verdi", description: "Skriv inn en verdi før du lagrer.", variant: "destructive" });
                        return;
                      }
                      setM.mutate({ key: f.key, value });
                    }}
                    disabled={setM.isPending}
                    className="px-3 py-1.5 text-sm rounded bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50"
                    data-testid={`button-save-credential-${f.key}`}
                  >
                    Lagre
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-stone-200">
        <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Egendefinert nøkkel</div>
        <div className="text-xs text-stone-500 mb-2">
          For ekstra secrets adapteren leser (f.eks. shop-ID, region). Kun små bokstaver, tall og <code>_</code> (maks 64 tegn).
        </div>
        <div className="flex gap-2">
          <input
            value={customKey}
            onChange={(e) => setCustomKey(e.target.value.toLowerCase())}
            placeholder="nokkel_navn"
            className="w-48 px-2 py-1.5 text-sm font-mono border border-stone-300 rounded"
            data-testid="input-custom-credential-key"
          />
          <input
            type="password"
            autoComplete="new-password"
            value={customValue}
            onChange={(e) => setCustomValue(e.target.value)}
            placeholder="verdi"
            className="flex-1 px-2 py-1.5 text-sm font-mono border border-stone-300 rounded"
            data-testid="input-custom-credential-value"
          />
          <button
            onClick={() => {
              if (!/^[a-z0-9_]{1,64}$/.test(customKey)) {
                toast({ title: "Ugyldig nøkkel", description: "Kun a-z, 0-9 og _ (maks 64 tegn).", variant: "destructive" });
                return;
              }
              if (!customValue.trim()) {
                toast({ title: "Tom verdi", variant: "destructive" });
                return;
              }
              setM.mutate({ key: customKey, value: customValue.trim() }, {
                onSuccess: () => { setCustomKey(""); setCustomValue(""); },
              });
            }}
            disabled={setM.isPending}
            className="px-3 py-1.5 text-sm rounded bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50"
            data-testid="button-add-custom-credential"
          >
            Legg til
          </button>
        </div>
      </div>

      {orphanSecrets.length > 0 && (
        <div className="mt-5 pt-4 border-t border-stone-200" data-testid="list-orphan-credentials">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Andre lagrede secrets</div>
          <ul className="divide-y divide-stone-200">
            {orphanSecrets.map((s) => (
              <li key={s.key} className="py-2 flex items-center justify-between text-xs" data-testid={`row-orphan-credential-${s.key}`}>
                <div>
                  <span className="font-mono text-stone-800">{s.key}</span>
                  <span className="text-stone-500 ml-2">•••••• · v{s.keyVersion} · {new Date(s.lastRotatedAt).toLocaleDateString("nb-NO")}</span>
                </div>
                <button
                  onClick={() => { if (confirm(`Slette "${s.key}"?`)) deleteM.mutate(s.key); }}
                  className="px-2 py-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-700"
                  data-testid={`button-delete-orphan-${s.key}`}
                >
                  Slett
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {secretsQ.isLoading && <div className="mt-3 text-xs text-stone-500">Laster secrets…</div>}
    </Card>
  );
}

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

  const [activeTab, setActiveTab] = useState<"oversikt" | "credentials">("oversikt");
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
  // Task #2735 — Tell hvor mange av de avviste oppføringene som er nye
  // siste 24t (samme vindu som den daglige summary-e-posten i #2724).
  const newRejectedCount = useMemo(
    () => rejectedAssignments.filter((a) => isNewRejection(a.rejectedFirstSeenAt)).length,
    [rejectedAssignments],
  );
  const supportsRejection = channel ? (channel.type === "amazon" || channel.type === "google_shopping") : false;

  // Task #2468 — scroll til hash-anker (f.eks. #card-channel-rejections)
  // når man hopper inn fra SalgskanalerHub-merket. Vente til både
  // channel og assignments er lastet slik at kortet er rendret.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    if (!channel || assignmentsQ.isLoading) return;
    const el = document.getElementById(hash);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [channel, assignmentsQ.isLoading]);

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
        <div className="col-span-12 flex gap-1 border-b border-stone-200" data-testid="tabs-kanal-detalj">
          {([
            { id: "oversikt", label: "Oversikt" },
            { id: "credentials", label: "Credentials" },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2 text-sm -mb-px border-b-2 ${
                activeTab === t.id
                  ? "border-amber-600 text-stone-900 font-medium"
                  : "border-transparent text-stone-500 hover:text-stone-700"
              }`}
              data-testid={`tab-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === "credentials" && (
          <CredentialsCard channelId={channelId} channelType={channel.type} />
        )}

        {activeTab === "oversikt" && (<>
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
          <Card id="card-channel-rejections" className="col-span-12" data-testid="card-channel-rejections">
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs uppercase tracking-wider text-stone-500">
                Avviste oppføringer ({channel.type === "amazon" ? "Amazon SP-API" : "Google Merchant Center"})
              </div>
              {rejectedAssignments.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-medium" data-testid="badge-rejection-count">
                    {rejectedAssignments.length} avvist
                  </span>
                  {newRejectedCount > 0 && (
                    <span
                      className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium"
                      data-testid="badge-rejection-new-count"
                      title="Nye avvisninger siste 24 timer"
                    >
                      +{newRejectedCount} nye siste 24t
                    </span>
                  )}
                </div>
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
                {rejectedAssignments.map((a) => {
                  const isNew = isNewRejection(a.rejectedFirstSeenAt);
                  return (
                  <li key={a.id} className="py-3 text-xs" data-testid={`row-rejection-${a.id}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm text-stone-900 truncate flex items-center gap-2" data-testid={`text-rejection-product-${a.id}`}>
                          <span className="truncate">{a.productName ?? "(ukjent produkt)"}</span>
                          {a.channelSku && (
                            <span className="font-mono text-stone-500 text-xs">{a.channelSku}</span>
                          )}
                          {isNew && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold uppercase tracking-wider"
                              data-testid={`badge-rejection-new-${a.id}`}
                              title="Først avvist innen siste 24 timer"
                            >
                              NY
                            </span>
                          )}
                        </div>
                        <div className="text-rose-700 mt-1" data-testid={`text-rejection-reason-${a.id}`}>
                          {a.rejectionReason ?? a.lastError ?? "Ukjent årsak"}
                        </div>
                        <div className="text-stone-500 mt-1">
                          {a.rejectedFirstSeenAt
                            ? `Først avvist ${new Date(a.rejectedFirstSeenAt).toLocaleString("nb-NO")}`
                            : (a.rejectionNotifiedAt
                                ? `Varsel sendt ${new Date(a.rejectionNotifiedAt).toLocaleString("nb-NO")}`
                                : "Varsel sendes ved neste sync")}
                          {a.updatedAt && ` · oppdatert ${new Date(a.updatedAt).toLocaleString("nb-NO")}`}
                        </div>
                      </div>
                      <StatusPill tone="crit">avvist</StatusPill>
                    </div>
                  </li>
                  );
                })}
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
        </>)}
      </div>
    </NerveShell>
  );
}
