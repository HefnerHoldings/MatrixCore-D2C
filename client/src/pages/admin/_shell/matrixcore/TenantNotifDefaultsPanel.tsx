// Task #3094 — Standard-preferanser for nye admins pr. tenant.
// Vises kun for admin/superadmin på /admin/matrixcore/varsel-preferanser.
// Lagrer i system_settings via /api/admin/drift-inbox/tenant-defaults.
// dispatch() i resolveRecipients() bruker disse som fallback for
// brukere uten eksplisitte pref-rader.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { PREF_CATEGORIES, PREF_CHANNELS } from "./NotificationPreferencesPanel";

type TenantDefaultsMap = Record<string, Record<string, boolean>>;

interface TenantDefaultsResponse {
  defaults: TenantDefaultsMap;
  tenantId: string | null;
}

const CHANNEL_LABEL: Record<string, string> = {
  inbox: "Innboks",
  email: "E-post",
  push: "Push",
};

const HARDCODED_FALLBACK: Record<string, boolean> = {
  inbox: true,
  email: false,
  push: true,
};

export function TenantNotifDefaultsPanel() {
  const qc = useQueryClient();

  const defaultsQuery = useQuery<TenantDefaultsResponse>({
    queryKey: ["drift-inbox-tenant-defaults"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/drift-inbox/tenant-defaults");
      return (await res.json()) as TenantDefaultsResponse;
    },
  });

  const savedDefaults = defaultsQuery.data?.defaults ?? {};

  const [draft, setDraft] = useState<TenantDefaultsMap>({});

  const getEffective = (cat: string, channel: string): boolean => {
    return (
      draft[cat]?.[channel]
      ?? savedDefaults[cat]?.[channel]
      ?? HARDCODED_FALLBACK[channel]
      ?? false
    );
  };

  const hasDraft = useMemo(() => {
    for (const cat of Object.keys(draft)) {
      for (const ch of Object.keys(draft[cat])) {
        const saved = savedDefaults[cat]?.[ch] ?? HARDCODED_FALLBACK[ch] ?? false;
        if (draft[cat][ch] !== saved) return true;
      }
    }
    return false;
  }, [draft, savedDefaults]);

  const update = (cat: string, channel: string, val: boolean) => {
    setDraft((d) => ({
      ...d,
      [cat]: { ...(d[cat] ?? {}), [channel]: val },
    }));
  };

  const save = useMutation({
    mutationFn: async () => {
      const merged: TenantDefaultsMap = { ...savedDefaults };
      for (const cat of Object.keys(draft)) {
        merged[cat] = { ...(merged[cat] ?? {}), ...draft[cat] };
      }
      await apiRequest("PUT", "/api/admin/drift-inbox/tenant-defaults", { defaults: merged });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["drift-inbox-tenant-defaults"] });
      setDraft({});
    },
  });

  return (
    <section
      className="border border-blue-200 rounded-md p-4 bg-blue-50/40"
      data-testid="region-tenant-defaults"
    >
      <h2 className="text-sm font-semibold text-slate-900 mb-1" data-testid="text-tenant-defaults-title">
        Standard-preferanser for nye admins i denne tenanten
      </h2>
      <p className="text-xs text-slate-500 mb-4 max-w-2xl">
        Disse verdiene brukes som standard for brukere som ikke selv har satt preferanser.
        Hardkodet systemstandard er innboks=på, push=på, e-post=av. Her kan du endre det
        for hele tenanten — for eksempel slå på e-post for «Sikkerhet» som standard.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3">Kategori</th>
              {PREF_CHANNELS.map((ch) => (
                <th key={ch} className="py-1 pr-3">
                  {CHANNEL_LABEL[ch] ?? ch}
                  <span className="ml-1 text-slate-400">(standard)</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PREF_CATEGORIES.map((cat) => (
              <tr key={cat.value} className="border-t border-slate-200">
                <td className="py-1 pr-3 font-medium text-slate-700">{cat.label}</td>
                {PREF_CHANNELS.map((ch) => {
                  const effective = getEffective(cat.value, ch);
                  const inDraft =
                    draft[cat.value]?.[ch] !== undefined &&
                    draft[cat.value][ch] !== (savedDefaults[cat.value]?.[ch] ?? HARDCODED_FALLBACK[ch] ?? false);
                  return (
                    <td key={ch} className="py-1 pr-3">
                      <input
                        type="checkbox"
                        checked={effective}
                        onChange={(e) => update(cat.value, ch, e.target.checked)}
                        className={inDraft ? "accent-blue-600" : ""}
                        data-testid={`checkbox-tenant-default-${cat.value}-${ch}`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={!hasDraft || save.isPending}
          className="px-3 py-1.5 text-xs bg-blue-700 text-white rounded-md disabled:opacity-50"
          data-testid="button-save-tenant-defaults"
        >
          Lagre standard-preferanser
        </button>
        {hasDraft && (
          <button
            type="button"
            onClick={() => setDraft({})}
            className="px-3 py-1.5 text-xs border border-slate-300 text-slate-600 rounded-md"
            data-testid="button-cancel-tenant-defaults"
          >
            Avbryt
          </button>
        )}
        {save.isSuccess && (
          <span className="text-xs text-emerald-700" data-testid="text-tenant-defaults-saved">
            Lagret.
          </span>
        )}
        {defaultsQuery.isLoading && (
          <span className="text-xs text-slate-500" data-testid="text-tenant-defaults-loading">
            Laster…
          </span>
        )}
        {save.isError && (
          <span className="text-xs text-red-600" data-testid="text-tenant-defaults-error">
            Noe gikk galt — prøv igjen.
          </span>
        )}
      </div>

      <p className="mt-3 text-xs text-slate-400">
        Lagres i <code className="px-1 bg-slate-100 rounded">system_settings</code> som{" "}
        <code className="px-1 bg-slate-100 rounded">notif_tenant_defaults_&lt;tenantId&gt;</code>.
        Individuelle bruker-preferanser har alltid prioritet over disse standardene.
      </p>
    </section>
  );
}
