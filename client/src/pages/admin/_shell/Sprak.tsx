// Task #882 — "Språk-tekster" under Innhold-huben.
//
// Lar admin redigere alle storefront-strenger per (front, locale, key)
// uten å gå via koden. Viser hele DEFAULT_I18N_STRINGS-katalogen som
// rader; tomme felt arves fra default-katalogen (samme oppførsel som i
// dag — DEFAULT brukes som fallback i /api/storefront/v1/i18n).
//
// Backend-endepunkter brukes uendret (alle finnes fra Task #821):
//   GET    /api/admin/i18n/fronts/:frontId/strings?locale=...
//   PUT    /api/admin/i18n/fronts/:frontId/strings   (upsert én rad)
//   DELETE /api/admin/i18n/strings/:id
//   GET    /api/admin/fronts                          (front-listen)
//
// Scope-velger:
//   * "Kun denne fronten" — overstyrer for valgt front. Storefronten
//     leser front-rad først, deretter global, deretter DEFAULT.
//   * "Global fallback" — krever superadmin uten egen frontId. Brukes
//     når en endring skal gjelde alle fronter.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, innholdNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";
import { apiRequest } from "@/lib/queryClient";
import { DEFAULT_I18N_STRINGS, SUPPORTED_LOCALES, type SupportedLocale } from "@shared/schema";

const accent = ACCENTS.violet;

interface FrontLite { id: string; slug: string; name: string; isDefault: boolean }
interface I18nRow {
  id: string;
  frontId: string | null;
  locale: string;
  key: string;
  value: string;
  updatedAt: string;
}

export default function Sprak() {
  const [selectedFrontId, setSelectedFrontId] = useState<string>("");
  const [scope, setScope] = useState<"front" | "global">("front");
  const [locale, setLocale] = useState<SupportedLocale>("nb-NO");

  const { user } = useAdminMe();
  // Global fallback krever superadmin uten egen frontId (samme regel som
  // server-siden i registerI18nRoutes). Skjul UI-knappen ellers — backend
  // håndhever fortsatt 403 hvis noen prøver å gjette URL-en.
  const canEditGlobal = user?.role === "superadmin" && !user?.frontId;

  const frontsQuery = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });
  const fronts = frontsQuery.data ?? [];
  const activeFrontId =
    selectedFrontId || fronts.find((f) => f.isDefault)?.id || fronts[0]?.id || "";
  const targetId = scope === "global" ? "global" : activeFrontId;

  return (
    <NerveShell
      brand="MatrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Språk-tekster"]}
      pageTitle="Språk-tekster"
      pageSubtitle="Rediger alle storefront-strenger per språk. Tomme felt arves fra default-katalogen."
      nav={innholdNav("sprak")}
      accent={accent}
      activeHub="innhold"
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title="Velg front" className="col-span-3">
          {frontsQuery.isLoading ? (
            <LoadingPanel />
          ) : frontsQuery.error ? (
            <ErrorBanner detail={describeError(frontsQuery.error)} />
          ) : (
            <ul className="space-y-1" data-testid="list-fronts">
              {fronts.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    data-testid={`button-select-front-${f.id}`}
                    onClick={() => {
                      setSelectedFrontId(f.id);
                      setScope("front");
                    }}
                    className={`w-full text-left px-3 py-2 rounded ${
                      activeFrontId === f.id && scope === "front"
                        ? "bg-violet-900/40 text-violet-100"
                        : "hover:bg-zinc-800/40 text-zinc-300"
                    }`}
                  >
                    <div className="text-sm font-medium">{f.name}</div>
                    <div className="text-xs opacity-60">
                      {f.slug}
                      {f.isDefault ? " · default" : ""}
                    </div>
                  </button>
                </li>
              ))}
              {canEditGlobal && (
                <li>
                  <button
                    type="button"
                    data-testid="button-select-global"
                    onClick={() => setScope("global")}
                    className={`w-full text-left px-3 py-2 rounded mt-2 border-t border-zinc-800 pt-3 ${
                      scope === "global"
                        ? "bg-violet-900/40 text-violet-100"
                        : "hover:bg-zinc-800/40 text-zinc-300"
                    }`}
                  >
                    <div className="text-sm font-medium">Global fallback</div>
                    <div className="text-xs opacity-60">Gjelder alle fronter (kun super-admin)</div>
                  </button>
                </li>
              )}
            </ul>
          )}
        </Card>

        <div className="col-span-9 space-y-4">
          <Card title="Språk">
            <div className="flex items-center gap-3 text-sm">
              <label className="text-xs text-zinc-400">Locale</label>
              <select
                data-testid="select-locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value as SupportedLocale)}
                className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
              >
                {SUPPORTED_LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <span className="text-xs text-zinc-500">
                {scope === "global"
                  ? "Endringer her gjelder alle fronter."
                  : "Endringer her gjelder kun valgt front."}
              </span>
            </div>
          </Card>

          {targetId && (
            <StringsEditor
              targetId={targetId}
              locale={locale}
              scope={scope}
            />
          )}
        </div>
      </div>
    </NerveShell>
  );
}

function StringsEditor({
  targetId,
  locale,
  scope,
}: {
  targetId: string;
  locale: SupportedLocale;
  scope: "front" | "global";
}) {
  const qc = useQueryClient();

  const stringsQuery = useQuery({
    queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
    queryFn: () =>
      fetchJson<I18nRow[]>(
        `/api/admin/i18n/fronts/${targetId}/strings?locale=${locale}`,
      ),
  });

  // key -> existing override row (if any)
  const overrides = useMemo(() => {
    const map = new Map<string, I18nRow>();
    for (const r of stringsQuery.data ?? []) map.set(r.key, r);
    return map;
  }, [stringsQuery.data]);

  // Default-katalog for valgt locale (alle nøkler skal vises som rader).
  const defaults = DEFAULT_I18N_STRINGS[locale] ?? DEFAULT_I18N_STRINGS["nb-NO"];
  const allKeys = useMemo(() => {
    // Inkluder også custom keys som finnes som overrides men ikke i defaults
    // (kan ha blitt lagt inn fra et annet sted), så de er synlige/redigerbare.
    const set = new Set<string>(Object.keys(defaults));
    for (const r of stringsQuery.data ?? []) set.add(r.key);
    return Array.from(set).sort();
  }, [defaults, stringsQuery.data]);

  // Lokal draft per key (ulagrede endringer).
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  // Nullstill ulagrede endringer når brukeren bytter locale eller front —
  // ellers kunne en draft skrevet inn for nb-NO bli lagret mot sv-SE eller
  // mot en annen front. Code review (Task #882) flagget dette som UX-/data-
  // integritetsrisiko.
  useEffect(() => {
    setDrafts({});
    setSavingKey(null);
  }, [locale, targetId]);

  const upsert = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => {
      const res = await apiRequest(
        "PUT",
        `/api/admin/i18n/fronts/${targetId}/strings`,
        { key, value, locale },
      );
      return res.json();
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({
        queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
      });
      setDrafts((d) => {
        const { [vars.key]: _, ...rest } = d;
        return rest;
      });
      setSavingKey(null);
    },
    onError: () => setSavingKey(null),
  });

  const remove = useMutation({
    mutationFn: async (id: string) =>
      apiRequest("DELETE", `/api/admin/i18n/strings/${id}`, {}),
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
      });
      setSavingKey(null);
    },
    onError: () => setSavingKey(null),
  });

  if (stringsQuery.isLoading) return <LoadingPanel />;
  if (stringsQuery.error)
    return <ErrorBanner detail={describeError(stringsQuery.error)} />;

  const filtered = filter
    ? allKeys.filter(
        (k) =>
          k.toLowerCase().includes(filter.toLowerCase()) ||
          (defaults[k] ?? "").toLowerCase().includes(filter.toLowerCase()),
      )
    : allKeys;

  function handleSave(key: string) {
    const draft = drafts[key];
    const existing = overrides.get(key);
    const trimmed = (draft ?? "").trim();
    setSavingKey(key);
    if (trimmed === "") {
      // Tom verdi → slett override-raden (faller tilbake til default).
      if (existing) {
        remove.mutate(existing.id);
      } else {
        // Ingen rad å slette — bare nullstill draft.
        setDrafts((d) => {
          const { [key]: _, ...rest } = d;
          return rest;
        });
        setSavingKey(null);
      }
      return;
    }
    upsert.mutate({ key, value: draft });
  }

  return (
    <Card
      title={`Tekster (${scope === "global" ? "Global fallback" : "Front"} · ${locale})`}
    >
      <div className="flex items-center gap-2 mb-3">
        <input
          data-testid="input-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filtrer på nøkkel eller default-tekst …"
          className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-sm"
        />
        <span className="text-xs text-zinc-500" data-testid="text-count">
          {filtered.length} / {allKeys.length} nøkler
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="table-strings">
          <thead className="text-xs text-zinc-400">
            <tr>
              <th className="text-left p-2 w-1/3">Nøkkel</th>
              <th className="text-left p-2 w-1/3">Default</th>
              <th className="text-left p-2 w-1/3">Verdi (overstyring)</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((key) => {
              const existing = overrides.get(key);
              const defaultValue = defaults[key] ?? "";
              const draftValue = drafts[key];
              const currentValue =
                draftValue !== undefined ? draftValue : existing?.value ?? "";
              const dirty = draftValue !== undefined && draftValue !== (existing?.value ?? "");
              const isSaving =
                savingKey === key && (upsert.isPending || remove.isPending);
              return (
                <tr
                  key={key}
                  className="border-t border-zinc-800 align-top"
                  data-testid={`row-string-${key}`}
                >
                  <td className="p-2 font-mono text-xs text-zinc-300">{key}</td>
                  <td className="p-2 text-xs text-zinc-500 whitespace-pre-wrap">
                    {defaultValue || <span className="italic">(ingen default)</span>}
                  </td>
                  <td className="p-2">
                    <textarea
                      data-testid={`input-value-${key}`}
                      value={currentValue}
                      onChange={(e) =>
                        setDrafts((d) => ({ ...d, [key]: e.target.value }))
                      }
                      placeholder={defaultValue || "(arver fra default når tom)"}
                      rows={1}
                      className={`w-full bg-zinc-900 border rounded px-2 py-1 text-sm font-mono resize-y ${
                        dirty ? "border-violet-500" : "border-zinc-700"
                      }`}
                    />
                    {existing ? (
                      <div className="text-[10px] text-zinc-500 mt-1">
                        Sist endret: {new Date(existing.updatedAt).toLocaleString("nb-NO")}
                      </div>
                    ) : null}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      data-testid={`button-save-${key}`}
                      disabled={!dirty || isSaving}
                      onClick={() => handleSave(key)}
                      className="px-3 py-1 bg-violet-700 hover:bg-violet-600 rounded text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isSaving ? "Lagrer …" : "Lagre"}
                    </button>
                    {existing && (
                      <button
                        type="button"
                        data-testid={`button-reset-${key}`}
                        disabled={isSaving}
                        onClick={() => {
                          setSavingKey(key);
                          remove.mutate(existing.id);
                          setDrafts((d) => {
                            const { [key]: _, ...rest } = d;
                            return rest;
                          });
                        }}
                        className="ml-2 px-2 py-1 text-xs text-zinc-400 hover:text-red-300"
                        title="Slett overstyring og fall tilbake til default"
                      >
                        Tilbakestill
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-zinc-500">
                  Ingen nøkler matcher filteret.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(upsert.error || remove.error) && (
        <div className="mt-3">
          <ErrorBanner detail={describeError(upsert.error || remove.error)} />
        </div>
      )}

      <p className="text-[11px] text-zinc-500 mt-3">
        Tomt felt = arver fra default-katalogen. Storefronten plukker opp endringer ved neste
        sidelaste.
      </p>
    </Card>
  );
}
