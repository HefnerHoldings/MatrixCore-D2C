// Task #3064 — Drift-innboks: alle system-/drift-varsler i admin
// med filter (kategori/alvorsgrad/status/tenant), handlinger
// (markér lest, håndtert, utsett) og per-bruker varsel-preferanser.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { apiRequest } from "@/lib/queryClient";
import { NotificationPreferencesPanel } from "./NotificationPreferencesPanel";

type Severity = "info" | "warning" | "critical";
type Status = "all" | "unread" | "snoozed" | "resolved";

interface DriftItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  severity: Severity;
  category: string | null;
  tenantId: string | null;
  read: boolean;
  resolvedAt: string | null;
  snoozedUntil: string | null;
  sourceUrl: string | null;
  createdAt: string;
  dedupKey: string | null;
  groupCount: number;
}

interface ListResponse {
  items: DriftItem[];
  total: number;
  isSuperadminView: boolean;
}

const CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "", label: "Alle kategorier" },
  { value: "system", label: "System" },
  { value: "drift", label: "Drift" },
  { value: "sikkerhet", label: "Sikkerhet" },
  { value: "betaling", label: "Betaling" },
  { value: "kundeservice", label: "Kundeservice" },
  { value: "innhold", label: "Innhold" },
  { value: "marked", label: "Marked" },
];

function fmtTimestamp(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso;
  }
}

function sevPillClass(s: Severity): string {
  if (s === "critical")
    return "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900/60";
  if (s === "warning")
    return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60";
  return "bg-zinc-50 text-zinc-600 border-zinc-200 dark:bg-zinc-900/40 dark:text-zinc-400 dark:border-zinc-800/60";
}

function sevAccentClass(s: Severity): string {
  if (s === "critical") return "bg-red-400/80 dark:bg-red-500/70";
  if (s === "warning") return "bg-amber-400/80 dark:bg-amber-500/70";
  return "bg-zinc-300 dark:bg-zinc-700";
}

function sevLabel(s: Severity): string {
  if (s === "critical") return "Kritisk";
  if (s === "warning") return "Advarsel";
  return "Info";
}

function categoryLabel(value: string | null): string {
  if (!value) return "";
  const found = CATEGORIES.find((c) => c.value === value);
  return found ? found.label : value;
}

export default function DriftInnboks() {
  const qc = useQueryClient();
  const [category, setCategory] = useState("");
  const [severity, setSeverity] = useState<"" | Severity>("");
  const [status, setStatus] = useState<Status>("unread");
  const [tenant, setTenant] = useState<"mine" | "all">("mine");
  const [showPrefs, setShowPrefs] = useState(false);
  const [showMobilePair, setShowMobilePair] = useState(false);

  const listKey = ["drift-inbox", { category, severity, status, tenant }] as const;

  const listQuery = useQuery<ListResponse>({
    queryKey: listKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (severity) params.set("severity", severity);
      params.set("status", status);
      if (tenant === "all") params.set("tenant", "all");
      const res = await apiRequest("GET", `/api/admin/drift-inbox?${params.toString()}`);
      return (await res.json()) as ListResponse;
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["drift-inbox"] });
  };

  const markRead = useMutation({
    mutationFn: async (id: string) => apiRequest("POST", `/api/admin/drift-inbox/${id}/read`),
    onSuccess: invalidate,
  });
  const resolve = useMutation({
    mutationFn: async (id: string) => apiRequest("POST", `/api/admin/drift-inbox/${id}/resolve`),
    onSuccess: invalidate,
  });
  const snooze = useMutation({
    mutationFn: async ({ id, hours, permanent }: { id: string; hours?: number; permanent?: boolean }) =>
      apiRequest("POST", `/api/admin/drift-inbox/${id}/snooze`, permanent ? { permanent: true } : { hours }),
    onSuccess: invalidate,
  });
  const readAll = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/admin/drift-inbox/read-all${tenant === "all" ? "?tenant=all" : ""}`),
    onSuccess: invalidate,
  });

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const isSuperadmin = listQuery.data?.isSuperadminView === true || tenant === "all";

  const statusOptions: { value: Status; label: string }[] = [
    { value: "unread", label: "Ulest" },
    { value: "all", label: "Alle" },
    { value: "snoozed", label: "Utsatt" },
    { value: "resolved", label: "Håndtert" },
  ];

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1400px] mx-auto">
      {/* Header — rolig label-stripe, ingen tung kort-ramme. */}
      <header className="flex items-start justify-between gap-4 flex-wrap pb-4 border-b border-zinc-200/60 dark:border-zinc-800/50">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-mono mb-1">
            MatrixCore · Drift
          </div>
          <h1
            className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
            data-testid="text-page-title"
          >
            Drift-innboks
          </h1>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-1 max-w-xl">
            Alle system- og drift-varsler samles her. E-post sendes som default
            kun ved kritiske hendelser.
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowPrefs((v) => !v)}
            className="h-7 px-2.5 text-[11px] rounded-md border border-zinc-200/70 dark:border-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-900/40"
            data-testid="button-toggle-preferences"
          >
            {showPrefs ? "Skjul preferanser" : "Hurtig-preferanser"}
          </button>
          <Link
            href="/admin/matrixcore/varsel-preferanser"
            className="h-7 px-2.5 text-[11px] rounded-md border border-zinc-200/70 dark:border-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-900/40 inline-flex items-center"
            data-testid="link-varsel-preferanser"
          >
            Varsel-preferanser
          </Link>
          <button
            type="button"
            onClick={() => setShowMobilePair(true)}
            className="h-7 px-2.5 text-[11px] rounded-md border border-zinc-200/70 dark:border-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-900/40"
            data-testid="button-mobile-pair"
          >
            Koble mobil-app
          </button>
          <button
            type="button"
            onClick={() => readAll.mutate()}
            disabled={readAll.isPending || items.length === 0}
            className="h-7 px-2.5 text-[11px] rounded-md bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-white disabled:opacity-40"
            data-testid="button-read-all"
          >
            Markér alle som lest
          </button>
        </div>
      </header>

      {/* Filter-rad — segmentert status + select-pills, samme stil som Moduler. */}
      <section
        aria-label="Filtrer drift-varsler"
        className="flex flex-wrap gap-2 items-center border-b border-zinc-200/60 dark:border-zinc-800/50 pb-4"
      >
        <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono hidden md:inline">
          Status
        </span>
        {/* Skjult select bevarer eldre data-testid="select-status" for tester/automatisering. */}
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as Status)}
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          data-testid="select-status"
        >
          {statusOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div
          className="inline-flex rounded-md border border-zinc-200/70 dark:border-zinc-800/60 overflow-hidden bg-white/40 dark:bg-zinc-900/30"
          role="group"
          aria-label="Status-filter"
        >
          {statusOptions.map((opt, i) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`filter-status-${opt.value}`}
              aria-pressed={status === opt.value}
              onClick={() => setStatus(opt.value)}
              className={`px-2.5 py-1 text-[11px] transition-colors ${
                i > 0 ? "border-l border-zinc-200/70 dark:border-zinc-800/60" : ""
              } ${
                status === opt.value
                  ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                  : "text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden />

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-7 text-[11px] rounded-md border border-zinc-200/70 dark:border-zinc-800/60 bg-white/40 dark:bg-zinc-900/30 text-zinc-700 dark:text-zinc-300 px-2"
          data-testid="select-category"
        >
          {CATEGORIES.map((c) => (
            <option key={c.value || "all"} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value as "" | Severity)}
          className="h-7 text-[11px] rounded-md border border-zinc-200/70 dark:border-zinc-800/60 bg-white/40 dark:bg-zinc-900/30 text-zinc-700 dark:text-zinc-300 px-2"
          data-testid="select-severity"
        >
          <option value="">Alle alvorsgrader</option>
          <option value="info">Info</option>
          <option value="warning">Advarsel</option>
          <option value="critical">Kritisk</option>
        </select>

        <label className="text-[11px] flex items-center gap-1.5 ml-auto text-zinc-500 dark:text-zinc-400">
          <input
            type="checkbox"
            checked={tenant === "all"}
            onChange={(e) => setTenant(e.target.checked ? "all" : "mine")}
            data-testid="checkbox-superadmin-cross-tenant"
            className="accent-zinc-700 dark:accent-zinc-300"
          />
          <span>Alle tenanter (superadmin)</span>
        </label>
      </section>

      {showPrefs && <NotificationPreferencesPanel compact />}

      <section data-testid="region-drift-inbox-list" className="space-y-2">
        <div
          className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono"
          data-testid="text-total-count"
        >
          {total} varsel{total === 1 ? "" : "er"}
          {isSuperadmin ? " · alle tenanter" : ""}
        </div>

        {listQuery.isLoading ? (
          <div className="text-[12px] text-zinc-500 py-8 text-center" data-testid="text-loading">
            Laster…
          </div>
        ) : items.length === 0 ? (
          <div
            className="text-[12px] text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800/60 rounded-md p-8 text-center"
            data-testid="text-empty"
          >
            Ingen varsler å vise. Innboksen er ren.
          </div>
        ) : (
          <ul className="divide-y divide-zinc-200/60 dark:divide-zinc-800/50 border-y border-zinc-200/60 dark:border-zinc-800/50">
            {items.map((it) => (
              <li
                key={it.id}
                className={`group relative pl-3 py-3 pr-2 transition-colors ${
                  it.read
                    ? "hover:bg-zinc-50/60 dark:hover:bg-zinc-900/30"
                    : "bg-zinc-50/40 dark:bg-zinc-900/20 hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                }`}
                data-testid={`row-drift-${it.id}`}
              >
                {/* Venstre alvorsgrad-stripe */}
                <span
                  className={`absolute left-0 top-3 bottom-3 w-[3px] rounded-full ${sevAccentClass(it.severity)}`}
                  aria-hidden
                />
                <div className="flex items-start gap-3 pl-2">
                  <span
                    className={`text-[9px] uppercase tracking-wider px-1.5 py-0.5 border rounded font-mono mt-0.5 ${sevPillClass(it.severity)}`}
                    data-testid={`badge-severity-${it.id}`}
                  >
                    {sevLabel(it.severity)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      {!it.read && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-blue-500 dark:bg-blue-400"
                          title="Ulest"
                          aria-hidden
                        />
                      )}
                      <h3
                        className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100 truncate"
                        data-testid={`text-title-${it.id}`}
                      >
                        {it.title}
                      </h3>
                      {it.groupCount > 1 && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-full font-mono"
                          title="Antall like varsler siste 24t"
                          data-testid={`badge-group-count-${it.id}`}
                        >
                          ×{it.groupCount}
                        </span>
                      )}
                      {it.category && (
                        <span
                          className="text-[10px] text-zinc-500 dark:text-zinc-500 uppercase tracking-wide font-mono"
                          data-testid={`text-category-${it.id}`}
                        >
                          {categoryLabel(it.category)}
                        </span>
                      )}
                      <span
                        className="text-[10px] text-zinc-400 dark:text-zinc-500 ml-auto font-mono shrink-0"
                        data-testid={`text-created-${it.id}`}
                      >
                        {fmtTimestamp(it.createdAt)}
                      </span>
                    </div>
                    <p
                      className="text-[12px] text-zinc-600 dark:text-zinc-400 mt-1 whitespace-pre-wrap leading-relaxed"
                      data-testid={`text-body-${it.id}`}
                    >
                      {it.body}
                    </p>
                    {it.snoozedUntil && (
                      <p
                        className="text-[11px] text-amber-600 dark:text-amber-400 mt-1.5 flex items-center gap-1"
                        data-testid={`text-snoozed-${it.id}`}
                      >
                        <span aria-hidden>›</span> Utsatt til {fmtTimestamp(it.snoozedUntil)}
                      </p>
                    )}
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap opacity-70 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                      {it.sourceUrl && (
                        <a
                          href={it.sourceUrl}
                          className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline mr-1"
                          data-testid={`link-source-${it.id}`}
                        >
                          Åpne kilde →
                        </a>
                      )}
                      {!it.read && (
                        <button
                          type="button"
                          onClick={() => markRead.mutate(it.id)}
                          className="h-6 px-2 text-[11px] rounded border border-zinc-200/70 dark:border-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800/60"
                          data-testid={`button-mark-read-${it.id}`}
                        >
                          Markér lest
                        </button>
                      )}
                      {!it.resolvedAt && (
                        <button
                          type="button"
                          onClick={() => resolve.mutate(it.id)}
                          className="h-6 px-2 text-[11px] rounded border border-zinc-200/70 dark:border-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800/60"
                          data-testid={`button-resolve-${it.id}`}
                        >
                          Håndtert
                        </button>
                      )}
                      {/* Utsett — segmentert mikro-kontroll */}
                      <div
                        className="inline-flex rounded border border-zinc-200/70 dark:border-zinc-800/60 overflow-hidden"
                        role="group"
                        aria-label="Utsett varsel"
                      >
                        <span className="px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-400 dark:text-zinc-500 font-mono bg-zinc-50/50 dark:bg-zinc-900/30 border-r border-zinc-200/70 dark:border-zinc-800/60">
                          Utsett
                        </span>
                        <button
                          type="button"
                          onClick={() => snooze.mutate({ id: it.id, hours: 1 })}
                          className="px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800/60 border-r border-zinc-200/70 dark:border-zinc-800/60"
                          data-testid={`button-snooze-1h-${it.id}`}
                        >
                          1t
                        </button>
                        <button
                          type="button"
                          onClick={() => snooze.mutate({ id: it.id, hours: 24 })}
                          className="px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800/60 border-r border-zinc-200/70 dark:border-zinc-800/60"
                          data-testid={`button-snooze-24h-${it.id}`}
                        >
                          24t
                        </button>
                        <button
                          type="button"
                          onClick={() => snooze.mutate({ id: it.id, hours: 168 })}
                          className="px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800/60"
                          data-testid={`button-snooze-7d-${it.id}`}
                        >
                          7d
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => snooze.mutate({ id: it.id, permanent: true })}
                        className="h-6 px-2 text-[11px] text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
                        title="Skjul permanent (kan endres ved å vise utsatte)"
                        data-testid={`button-snooze-permanent-${it.id}`}
                      >
                        Skjul permanent
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {showMobilePair && <MobilePairModal onClose={() => setShowMobilePair(false)} />}
    </div>
  );
}

function MobilePairModal({ onClose }: { onClose: () => void }) {
  const initQuery = useQuery<{ token: string; expiresAt: string; qrPayload: string }>({
    queryKey: ["drift-mobile-pair-init"],
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/admin/drift-inbox/mobile-pair/init");
      return res.json();
    },
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  // Genereres lokalt med qrcode-libben — pair-tokenet er en login-
  //    bootstrap-credential og må aldri sendes til en tredjepart for
  //    rendering.
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const payload = initQuery.data?.qrPayload;
    if (!payload) { setQrSrc(null); return; }
    QRCode.toDataURL(payload, { width: 280, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setQrSrc(url); })
      .catch(() => { if (!cancelled) setQrSrc(null); });
    return () => { cancelled = true; };
  }, [initQuery.data?.qrPayload]);

  const expiresIso = initQuery.data?.expiresAt;
  const expiresLabel = expiresIso ? fmtTimestamp(expiresIso) : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      data-testid="modal-mobile-pair"
    >
      <div
        className="bg-white rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Koble mobil-app</h2>
            <p className="text-sm text-slate-500 mt-1">
              Last ned MatrixCORE Drift-appen og skann koden. Sesjonen
              er gyldig i 90 dager. Tokenet under utløper om 5 minutter.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 text-xl leading-none"
            data-testid="button-close-mobile-pair"
            aria-label="Lukk"
          >×</button>
        </div>

        {initQuery.isLoading && (
          <div className="text-sm text-slate-500">Genererer kode…</div>
        )}
        {initQuery.isError && (
          <div className="text-sm text-red-600">
            Kunne ikke generere kode: {String((initQuery.error as Error)?.message ?? "ukjent")}
          </div>
        )}
        {qrSrc && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={qrSrc}
              alt="QR-kode for å pare mobil-app"
              className="border border-slate-200 rounded-md"
              width={280}
              height={280}
              data-testid="img-mobile-pair-qr"
            />
            <div className="text-xs text-slate-500">Utløper {expiresLabel}</div>
            <details className="w-full">
              <summary className="text-xs text-slate-500 cursor-pointer">Vis token (manuell innlogging)</summary>
              <code
                className="block mt-2 text-xs break-all bg-slate-50 border border-slate-200 rounded p-2"
                data-testid="text-mobile-pair-token"
              >
                {initQuery.data?.token}
              </code>
            </details>
          </div>
        )}

        <div className="flex justify-between pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={() => initQuery.refetch()}
            className="text-xs text-slate-600 hover:text-slate-900"
            data-testid="button-regenerate-pair"
          >
            Generer ny kode
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-md"
          >
            Lukk
          </button>
        </div>
      </div>
    </div>
  );
}

// Lokal PreferencesPanel er flyttet til NotificationPreferencesPanel.tsx
// og deles med den dedikerte /admin/matrixcore/varsel-preferanser-siden.
