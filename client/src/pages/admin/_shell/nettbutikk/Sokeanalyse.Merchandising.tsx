// Task #2499 — Admin-fane for merchandising-regler (pin/boost/bury).
// Mountes som egen tab i `Sokeanalyse.tsx`. CRUD via
// `/api/admin/search/merchandising-rules`. Service-laget audit-logger
// alle endringer + invaliderer cache i `searchStorefrontProducts`.

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";

type Action = "pin" | "boost" | "bury";

interface Rule {
  id: string;
  frontId: string | null;
  queryNorm: string;
  action: Action;
  productIds: string[];
  categoryIds: string[];
  weight: number;
  priority: number;
  validFrom: string | null;
  validTo: string | null;
  note: string | null;
  updatedAt: string;
}
interface ListResponse { rules: Rule[] }

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ error: "ukjent" }));
    throw new Error(e.error || `HTTP ${r.status}`);
  }
  return r.json() as Promise<T>;
}
async function patchJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ error: "ukjent" }));
    throw new Error(e.error || `HTTP ${r.status}`);
  }
  return r.json() as Promise<T>;
}
async function deleteJson(url: string): Promise<void> {
  const r = await fetch(url, { method: "DELETE", credentials: "include" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

const ACTION_LABELS: Record<Action, string> = {
  pin: "Pin (på topp)",
  boost: "Boost (løft)",
  bury: "Bury (skjul ned)",
};

function actionTone(a: Action): string {
  switch (a) {
    case "pin": return "bg-amber-100 text-amber-800";
    case "boost": return "bg-emerald-100 text-emerald-800";
    case "bury": return "bg-slate-100 text-slate-700";
  }
}

export default function MerchandisingTab() {
  const qc = useQueryClient();
  const [filterFront, setFilterFront] = useState<string>("all");
  const [filterQuery, setFilterQuery] = useState<string>("");

  // Task #2499 — Globalt-filteret må sendes som "null" (ikke tom streng)
  // for at backend skal vite at vi bare vil se regler uten front_id.
  const params = new URLSearchParams();
  if (filterFront === "global") params.set("frontId", "null");
  else if (filterFront && filterFront !== "all") params.set("frontId", filterFront);
  if (filterQuery.trim()) params.set("queryNorm", filterQuery.trim());

  const list = useQuery<ListResponse>({
    queryKey: ["/api/admin/search/merchandising-rules", params.toString()],
    queryFn: () => fetchJson<ListResponse>(`/api/admin/search/merchandising-rules?${params.toString()}`),
  });

  const rules = list.data?.rules ?? [];
  const sorted = useMemo(
    () => rules.slice().sort((a, b) => a.priority - b.priority || a.queryNorm.localeCompare(b.queryNorm)),
    [rules],
  );

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/search/merchandising-rules"] });

  const createMut = useMutation({
    mutationFn: (body: Partial<Rule> & { queryNorm: string; action: Action; productIds: string[] }) =>
      postJson<{ rule: Rule }>("/api/admin/search/merchandising-rules", body),
    onSuccess: refresh,
  });

  const patchMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Rule> }) =>
      patchJson<{ rule: Rule }>(`/api/admin/search/merchandising-rules/${id}`, patch),
    onSuccess: refresh,
  });

  const delMut = useMutation({
    mutationFn: (id: string) => deleteJson(`/api/admin/search/merchandising-rules/${id}`),
    onSuccess: refresh,
  });

  return (
    <>
      <Card
        title="Ny merchandising-regel"
        subtitle="Pin et produkt på topp for et søkeord, eller boost/bury per kampanjeperiode."
      >
        <NewRuleForm
          submitting={createMut.isPending}
          onSubmit={(input) => createMut.mutate(input)}
          error={createMut.error ? String((createMut.error as Error).message) : null}
        />
      </Card>

      <Card title="Aktive regler" subtitle={`${sorted.length} regler`} className="mt-4">
        <div className="flex items-center gap-2 mb-3 text-[12px]">
          <label>Front</label>
          <select
            value={filterFront}
            onChange={(e) => setFilterFront(e.target.value)}
            className="border border-slate-200 rounded px-2 py-1"
            data-testid="select-merch-front"
          >
            <option value="all">Alle</option>
            <option value="global">Globalt (uten front)</option>
          </select>
          <input
            type="text"
            placeholder="Filtrer på spørring …"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            className="border border-slate-200 rounded px-2 py-1 flex-1"
            data-testid="input-merch-query-filter"
          />
        </div>
        {list.isLoading && (
          <div className="text-[12px] text-slate-500" data-testid="state-merch-loading">Henter …</div>
        )}
        {!list.isLoading && sorted.length === 0 && (
          <div className="text-[12px] text-slate-500" data-testid="state-merch-empty">
            Ingen regler matcher filteret.
          </div>
        )}
        {sorted.length > 0 && (
          <table className="w-full text-[12px]" data-testid="table-merch-rules">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="pb-1">Spørring</th>
                <th className="pb-1">Handling</th>
                <th className="pb-1">Produkter</th>
                <th className="pb-1">Kategorier</th>
                <th className="pb-1">Vekt</th>
                <th className="pb-1">Prioritet</th>
                <th className="pb-1">Periode</th>
                <th className="pb-1"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr
                  key={r.id}
                  className="border-t border-slate-100"
                  data-testid={`row-merch-${r.id}`}
                >
                  <td className="py-1 font-mono">{r.queryNorm}</td>
                  <td className="py-1">
                    <span className={`px-2 py-0.5 rounded ${actionTone(r.action)}`}>
                      {ACTION_LABELS[r.action]}
                    </span>
                  </td>
                  <td className="py-1 text-slate-600" data-testid={`text-merch-products-${r.id}`}>{r.productIds.length}</td>
                  <td className="py-1 text-slate-600" data-testid={`text-merch-categories-${r.id}`}>{r.categoryIds?.length ?? 0}</td>
                  <td className="py-1 tabular-nums">{r.weight.toFixed(1)}</td>
                  <td className="py-1 tabular-nums">{r.priority}</td>
                  <td className="py-1 text-slate-500">
                    {r.validFrom || r.validTo
                      ? `${r.validFrom?.slice(0, 10) ?? "—"} → ${r.validTo?.slice(0, 10) ?? "—"}`
                      : "Alltid"}
                  </td>
                  <td className="py-1 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        const next = prompt("Ny prioritet (lavere = først)", String(r.priority));
                        const v = Number(next);
                        if (Number.isFinite(v)) patchMut.mutate({ id: r.id, patch: { priority: Math.floor(v) } });
                      }}
                      className="text-blue-700 hover:underline mr-2"
                      data-testid={`button-merch-priority-${r.id}`}
                    >Prioritet</button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Slette regel for «${r.queryNorm}»?`)) delMut.mutate(r.id);
                      }}
                      className="text-red-700 hover:underline"
                      data-testid={`button-merch-delete-${r.id}`}
                    >Slett</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function NewRuleForm({
  submitting,
  onSubmit,
  error,
}: {
  submitting: boolean;
  onSubmit: (input: { frontId: string | null; queryNorm: string; action: Action; productIds: string[]; categoryIds?: string[]; weight?: number; priority?: number; validFrom?: string | null; validTo?: string | null; note?: string | null }) => void;
  error: string | null;
}) {
  const [queryNorm, setQueryNorm] = useState("");
  const [action, setAction] = useState<Action>("pin");
  const [productIds, setProductIds] = useState("");
  const [categoryIds, setCategoryIds] = useState("");
  const [weight, setWeight] = useState<string>("1.5");
  const [priority, setPriority] = useState<string>("100");
  const [validFrom, setValidFrom] = useState<string>("");
  const [validTo, setValidTo] = useState<string>("");
  const [note, setNote] = useState<string>("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const ids = productIds.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    const cats = categoryIds.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (!queryNorm.trim() || (ids.length === 0 && cats.length === 0)) return;
    onSubmit({
      frontId: null,
      queryNorm: queryNorm.trim().toLowerCase(),
      action,
      productIds: ids,
      categoryIds: cats.length > 0 ? cats : undefined,
      weight: action === "pin" ? 1 : Number(weight) || 1,
      priority: Number(priority) || 100,
      validFrom: validFrom ? new Date(validFrom).toISOString() : null,
      validTo: validTo ? new Date(validTo).toISOString() : null,
      note: note.trim() || null,
    });
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-2 text-[12px]" data-testid="form-merch-new">
      <label className="col-span-2">
        Søkeord (normalisert)
        <input
          type="text"
          value={queryNorm}
          onChange={(e) => setQueryNorm(e.target.value)}
          required
          placeholder="f.eks. brun"
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="input-merch-query"
        />
      </label>
      <label>
        Handling
        <select
          value={action}
          onChange={(e) => setAction(e.target.value as Action)}
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="select-merch-action"
        >
          <option value="pin">Pin på topp</option>
          <option value="boost">Boost (løft)</option>
          <option value="bury">Bury (skjul)</option>
        </select>
      </label>
      <label>
        Vekt
        <input
          type="number"
          step="0.1"
          min="0"
          max="10"
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
          disabled={action === "pin"}
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="input-merch-weight"
        />
      </label>
      <label className="col-span-2">
        Produkt-IDer (kommaseparert)
        <textarea
          value={productIds}
          onChange={(e) => setProductIds(e.target.value)}
          placeholder="uuid-1, uuid-2 …"
          rows={2}
          className="border border-slate-200 rounded px-2 py-1 w-full font-mono"
          data-testid="input-merch-products"
        />
      </label>
      <label className="col-span-2">
        Kategori-IDer (kommaseparert) — regelen gjelder alle produkter i kategoriene
        <textarea
          value={categoryIds}
          onChange={(e) => setCategoryIds(e.target.value)}
          placeholder="kategori-uuid-1, kategori-uuid-2 …"
          rows={2}
          className="border border-slate-200 rounded px-2 py-1 w-full font-mono"
          data-testid="input-merch-categories"
        />
      </label>
      <label>
        Prioritet
        <input
          type="number"
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="input-merch-priority"
        />
      </label>
      <label>
        Notat (valgfritt)
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="input-merch-note"
        />
      </label>
      <label>
        Gyldig fra
        <input
          type="date"
          value={validFrom}
          onChange={(e) => setValidFrom(e.target.value)}
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="input-merch-from"
        />
      </label>
      <label>
        Gyldig til
        <input
          type="date"
          value={validTo}
          onChange={(e) => setValidTo(e.target.value)}
          className="border border-slate-200 rounded px-2 py-1 w-full"
          data-testid="input-merch-to"
        />
      </label>
      <div className="col-span-2 flex items-center gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="bg-amber-600 hover:bg-amber-700 disabled:bg-slate-400 text-white text-[12px] px-3 py-1.5 rounded"
          data-testid="button-merch-create"
        >
          {submitting ? "Lagrer …" : "Opprett regel"}
        </button>
        {error && (
          <span className="text-red-700 text-[12px]" data-testid="text-merch-error">{error}</span>
        )}
      </div>
    </form>
  );
}
