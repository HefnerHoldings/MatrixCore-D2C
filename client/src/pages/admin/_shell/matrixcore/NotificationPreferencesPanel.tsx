// Task #3090 — Felles UI-komponent for per-bruker varsel-preferanser.
// Brukes både som inline-panel i DriftInnboks (quick-toggle) og som
// hoved-innhold på den dedikerte siden /admin/matrixcore/varsel-preferanser.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export const PREF_CHANNELS = ["inbox", "email", "push"] as const;
export type PrefChannel = (typeof PREF_CHANNELS)[number];

export const PREF_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "system", label: "System" },
  { value: "drift", label: "Drift" },
  { value: "sikkerhet", label: "Sikkerhet" },
  { value: "betaling", label: "Betaling" },
  { value: "kundeservice", label: "Kundeservice" },
  { value: "innhold", label: "Innhold" },
  { value: "marked", label: "Marked" },
];

export interface PrefRow {
  category: string;
  channel: PrefChannel;
  enabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  quietOverrideCritical: boolean | null;
}

export function NotificationPreferencesPanel({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const prefsQuery = useQuery<{ preferences: PrefRow[]; categories: string[]; channels: string[] }>({
    queryKey: ["drift-inbox-prefs"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/drift-inbox/preferences");
      return (await res.json()) as { preferences: PrefRow[]; categories: string[]; channels: string[] };
    },
  });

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

  const getEffective = (cat: string, channel: PrefChannel): PrefRow => {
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

  const update = (cat: string, channel: PrefChannel, patch: Partial<PrefRow>) => {
    const key = `${cat}:${channel}`;
    setDraft((d) => {
      const next = new Map(d);
      next.set(key, { ...getEffective(cat, channel), ...patch });
      return next;
    });
  };

  return (
    <section
      className={
        compact
          ? "border border-slate-200 rounded-md p-4 bg-slate-50/60"
          : "border border-slate-200 rounded-md p-4 bg-white"
      }
      data-testid="region-preferences"
    >
      {compact && (
        <>
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Mine varsel-preferanser</h2>
          <p className="text-xs text-slate-500 mb-3">
            E-post er som standard av for ikke-kritiske varsler. Stille tid stopper push,
            men kritiske varsler kan overstyre stille tid.
          </p>
        </>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3">Kategori</th>
              {PREF_CHANNELS.map((ch) => (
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
                  {PREF_CHANNELS.map((ch) => {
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
                    <div className="flex items-center gap-1 flex-wrap">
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
        {prefsQuery.isLoading && (
          <span className="text-xs text-slate-500" data-testid="text-prefs-loading">Laster…</span>
        )}
      </div>
    </section>
  );
}
