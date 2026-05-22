// Task #3064 — Drift-innboks: alle system-/drift-varsler i admin
// med filter (kategori/alvorsgrad/status/tenant), handlinger
// (markér lest, håndtert, utsett) og per-bruker varsel-preferanser.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { apiRequest } from "@/lib/queryClient";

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

const CHANNELS = ["inbox", "email", "push"] as const;
const PREF_CATEGORIES = CATEGORIES.filter((c) => c.value !== "");

interface PrefRow {
  category: string;
  channel: (typeof CHANNELS)[number];
  enabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  quietOverrideCritical: boolean | null;
}

function fmtTimestamp(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso;
  }
}

function sevPillClass(s: Severity): string {
  if (s === "critical") return "bg-red-100 text-red-800 border-red-300";
  if (s === "warning") return "bg-amber-100 text-amber-800 border-amber-300";
  return "bg-slate-100 text-slate-700 border-slate-300";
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

  return (
    <div className="p-6 space-y-6">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold text-slate-900" data-testid="text-page-title">Drift-innboks</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-xl">
            Alle system- og drift-varsler samles her. E-post sendes som default kun
            ved kritiske hendelser. Endre dine varsel-preferanser under.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPrefs((v) => !v)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
            data-testid="button-toggle-preferences"
          >
            {showPrefs ? "Skjul preferanser" : "Varsel-preferanser"}
          </button>
          <button
            type="button"
            onClick={() => setShowMobilePair(true)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
            data-testid="button-mobile-pair"
          >
            Koble mobil-app
          </button>
          <button
            type="button"
            onClick={() => readAll.mutate()}
            disabled={readAll.isPending || items.length === 0}
            className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-md disabled:opacity-50"
            data-testid="button-read-all"
          >
            Markér alle som lest
          </button>
        </div>
      </header>

      <section className="flex flex-wrap gap-2 items-center">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="text-sm border border-slate-300 rounded-md px-2 py-1.5"
          data-testid="select-category"
        >
          {CATEGORIES.map((c) => (
            <option key={c.value || "all"} value={c.value}>{c.label}</option>
          ))}
        </select>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value as "" | Severity)}
          className="text-sm border border-slate-300 rounded-md px-2 py-1.5"
          data-testid="select-severity"
        >
          <option value="">Alle alvorsgrader</option>
          <option value="info">Info</option>
          <option value="warning">Advarsel</option>
          <option value="critical">Kritisk</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as Status)}
          className="text-sm border border-slate-300 rounded-md px-2 py-1.5"
          data-testid="select-status"
        >
          <option value="unread">Ulest</option>
          <option value="all">Alle</option>
          <option value="snoozed">Utsatt</option>
          <option value="resolved">Håndtert</option>
        </select>
        <label className="text-sm flex items-center gap-2 ml-auto">
          <input
            type="checkbox"
            checked={tenant === "all"}
            onChange={(e) => setTenant(e.target.checked ? "all" : "mine")}
            data-testid="checkbox-superadmin-cross-tenant"
          />
          <span>Vis på tvers av alle tenanter (kun superadmin)</span>
        </label>
      </section>

      {showPrefs && <PreferencesPanel />}

      <section data-testid="region-drift-inbox-list">
        <div className="text-xs text-slate-500 mb-2" data-testid="text-total-count">
          {total} varsel{total === 1 ? "" : "er"}{isSuperadmin ? " (alle tenanter)" : ""}
        </div>
        {listQuery.isLoading ? (
          <div className="text-sm text-slate-500" data-testid="text-loading">Laster…</div>
        ) : items.length === 0 ? (
          <div className="text-sm text-slate-500 border border-dashed border-slate-200 rounded-md p-6 text-center" data-testid="text-empty">
            Ingen varsler å vise.
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((it) => (
              <li
                key={it.id}
                className={`border rounded-md p-3 ${it.read ? "border-slate-200 bg-white" : "border-slate-300 bg-slate-50"}`}
                data-testid={`row-drift-${it.id}`}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 border rounded ${sevPillClass(it.severity)}`}
                    data-testid={`badge-severity-${it.id}`}
                  >
                    {it.severity}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <h3 className="text-sm font-medium text-slate-900 truncate" data-testid={`text-title-${it.id}`}>
                        {it.title}
                      </h3>
                      {it.groupCount > 1 && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded-full"
                          title="Antall like varsler siste 24t"
                          data-testid={`badge-group-count-${it.id}`}
                        >
                          × {it.groupCount}
                        </span>
                      )}
                      {it.category && (
                        <span className="text-[10px] text-slate-500" data-testid={`text-category-${it.id}`}>
                          {it.category}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-400 ml-auto" data-testid={`text-created-${it.id}`}>
                        {fmtTimestamp(it.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap" data-testid={`text-body-${it.id}`}>
                      {it.body}
                    </p>
                    {it.snoozedUntil && (
                      <p className="text-[11px] text-amber-700 mt-1" data-testid={`text-snoozed-${it.id}`}>
                        Utsatt til {fmtTimestamp(it.snoozedUntil)}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      {it.sourceUrl && (
                        <a
                          href={it.sourceUrl}
                          className="text-xs text-blue-600 hover:underline"
                          data-testid={`link-source-${it.id}`}
                        >
                          Åpne kilde
                        </a>
                      )}
                      {!it.read && (
                        <button
                          type="button"
                          onClick={() => markRead.mutate(it.id)}
                          className="text-xs px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                          data-testid={`button-mark-read-${it.id}`}
                        >
                          Markér lest
                        </button>
                      )}
                      {!it.resolvedAt && (
                        <button
                          type="button"
                          onClick={() => resolve.mutate(it.id)}
                          className="text-xs px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                          data-testid={`button-resolve-${it.id}`}
                        >
                          Håndtert
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => snooze.mutate({ id: it.id, hours: 1 })}
                        className="text-xs px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                        data-testid={`button-snooze-1h-${it.id}`}
                      >
                        Utsett 1t
                      </button>
                      <button
                        type="button"
                        onClick={() => snooze.mutate({ id: it.id, hours: 24 })}
                        className="text-xs px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                        data-testid={`button-snooze-24h-${it.id}`}
                      >
                        Utsett 24t
                      </button>
                      <button
                        type="button"
                        onClick={() => snooze.mutate({ id: it.id, hours: 168 })}
                        className="text-xs px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                        data-testid={`button-snooze-7d-${it.id}`}
                      >
                        Utsett 7d
                      </button>
                      <button
                        type="button"
                        onClick={() => snooze.mutate({ id: it.id, permanent: true })}
                        className="text-xs px-2 py-1 border border-slate-300 text-slate-500 rounded hover:bg-slate-100"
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

function PreferencesPanel() {
  const qc = useQueryClient();
  const prefsQuery = useQuery<{ preferences: PrefRow[]; categories: string[]; channels: string[] }>({
    queryKey: ["drift-inbox-prefs"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/drift-inbox/preferences");
      return (await res.json()) as { preferences: PrefRow[]; categories: string[]; channels: string[] };
    },
  });

  // Bygg en map for rask oppslag, faller tilbake til defaults.
  const prefMap = useMemo(() => {
    const m = new Map<string, PrefRow>();
    for (const p of prefsQuery.data?.preferences ?? []) {
      m.set(`${p.category}:${p.channel}`, p);
    }
    return m;
  }, [prefsQuery.data]);

  const [draft, setDraft] = useState<Map<string, PrefRow>>(new Map());

  const save = useMutation({
    mutationFn: async (rows: PrefRow[]) =>
      apiRequest("PUT", "/api/admin/drift-inbox/preferences", { preferences: rows }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["drift-inbox-prefs"] });
      setDraft(new Map());
    },
  });

  const getEffective = (cat: string, channel: (typeof CHANNELS)[number]): PrefRow => {
    const key = `${cat}:${channel}`;
    return (
      draft.get(key)
      ?? prefMap.get(key)
      ?? {
        category: cat,
        channel,
        enabled: channel === "email" ? false : true,
        quietHoursStart: null,
        quietHoursEnd: null,
        quietOverrideCritical: true,
      }
    );
  };

  const update = (cat: string, channel: (typeof CHANNELS)[number], patch: Partial<PrefRow>) => {
    const key = `${cat}:${channel}`;
    setDraft((d) => {
      const next = new Map(d);
      next.set(key, { ...getEffective(cat, channel), ...patch });
      return next;
    });
  };

  return (
    <section
      className="border border-slate-200 rounded-md p-4 bg-slate-50/60"
      data-testid="region-preferences"
    >
      <h2 className="text-sm font-semibold text-slate-900 mb-3">Mine varsel-preferanser</h2>
      <p className="text-xs text-slate-500 mb-3">
        E-post er som standard av for ikke-kritiske varsler. Stille tid stopper push,
        men kritiske varsler kan overstyre stille tid.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3">Kategori</th>
              {CHANNELS.map((ch) => (
                <th key={ch} className="py-1 pr-3 capitalize">{ch}</th>
              ))}
              <th className="py-1 pr-3">Stille tid (push)</th>
            </tr>
          </thead>
          <tbody>
            {PREF_CATEGORIES.map((cat) => {
              const pushPref = getEffective(cat.value, "push");
              return (
                <tr key={cat.value} className="border-t border-slate-200">
                  <td className="py-1 pr-3 font-medium text-slate-700">{cat.label}</td>
                  {CHANNELS.map((ch) => {
                    const pref = getEffective(cat.value, ch);
                    return (
                      <td key={ch} className="py-1 pr-3">
                        <input
                          type="checkbox"
                          checked={pref.enabled}
                          onChange={(e) => update(cat.value, ch, { enabled: e.target.checked })}
                          data-testid={`checkbox-pref-${cat.value}-${ch}`}
                        />
                      </td>
                    );
                  })}
                  <td className="py-1 pr-3">
                    <div className="flex items-center gap-1">
                      <input
                        type="time"
                        value={pushPref.quietHoursStart ?? ""}
                        onChange={(e) => update(cat.value, "push", { quietHoursStart: e.target.value || null })}
                        className="border border-slate-300 rounded px-1 py-0.5"
                        data-testid={`input-quiet-start-${cat.value}`}
                      />
                      <span>–</span>
                      <input
                        type="time"
                        value={pushPref.quietHoursEnd ?? ""}
                        onChange={(e) => update(cat.value, "push", { quietHoursEnd: e.target.value || null })}
                        className="border border-slate-300 rounded px-1 py-0.5"
                        data-testid={`input-quiet-end-${cat.value}`}
                      />
                      <label className="flex items-center gap-1 ml-2">
                        <input
                          type="checkbox"
                          checked={pushPref.quietOverrideCritical ?? true}
                          onChange={(e) => update(cat.value, "push", { quietOverrideCritical: e.target.checked })}
                          data-testid={`checkbox-quiet-override-${cat.value}`}
                        />
                        <span>kritisk overstyrer</span>
                      </label>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => save.mutate(Array.from(draft.values()))}
          disabled={draft.size === 0 || save.isPending}
          className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-md disabled:opacity-50"
          data-testid="button-save-preferences"
        >
          Lagre endringer ({draft.size})
        </button>
        {save.isSuccess && (
          <span className="text-xs text-emerald-700" data-testid="text-prefs-saved">Lagret.</span>
        )}
      </div>
    </section>
  );
}
