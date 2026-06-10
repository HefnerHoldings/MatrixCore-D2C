// Task #2296 — Produkt-feeds. Liste over signerte feed-endepunkter
// (Google Shopping XML / Meta Catalog CSV) per tenant. Endepunktene
// genereres av server/services/feed-generator/index.ts og leveres
// via /feeds/:tenantSlug/:feedSlug.{xml,csv}?d=&sig=.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;
// Egen nav-id for feed-siden — ikke "prod" (som er Produkter-listen).
const nav = nettbutikkNav("produkt-feeds");

interface FeedRow {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  format: "google_shopping_xml" | "meta_catalog_csv";
  locale: string;
  currency: string;
  filterStatus: string | null;
  publicUrl: string;
  lastBuiltAt: string | null;
  createdAt: string;
}

const FORMAT_LABEL: Record<string, string> = {
  google_shopping_xml: "Google Shopping (XML)",
  meta_catalog_csv: "Meta Catalog (CSV)",
};

export default function ProduktFeeds() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    slug: "",
    format: "google_shopping_xml" as "google_shopping_xml" | "meta_catalog_csv",
    locale: "nb",
    currency: "NOK",
  });

  const feedsQ = useQuery<{ feeds: FeedRow[] }>({
    queryKey: ["/api/admin/product-feeds"],
  });

  const createM = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", `/api/admin/product-feeds`, form);
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Feed opprettet" });
      setForm({ name: "", slug: "", format: "google_shopping_xml", locale: "nb", currency: "NOK" });
      qc.invalidateQueries({ queryKey: ["/api/admin/product-feeds"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const rebuildM = useMutation({
    mutationFn: async (feedId: string) => {
      const r = await apiRequest("POST", `/api/admin/product-feeds/${feedId}/rebuild`);
      return r.json();
    },
    onSuccess: (data: { itemCount?: number }) => {
      toast({ title: "Re-bygget", description: `${data.itemCount ?? 0} produkter` });
      qc.invalidateQueries({ queryKey: ["/api/admin/product-feeds"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const deleteM = useMutation({
    mutationFn: async (feedId: string) => {
      const r = await apiRequest("DELETE", `/api/admin/product-feeds/${feedId}`);
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Slettet" });
      qc.invalidateQueries({ queryKey: ["/api/admin/product-feeds"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const feeds = feedsQ.data?.feeds ?? [];

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "Produkt-feeds"]}
      pageTitle="Produkt-feeds"
      pageSubtitle="Signerte produkt-feeds for Google Shopping og Meta Catalog"
      nav={nav}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-produkt-feeds">
        <Card className="col-span-12">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Ny feed</div>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Navn</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Hovedfeed"
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="input-feed-name"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Slug</span>
              <input
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                placeholder="hovedfeed"
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="input-feed-slug"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Format</span>
              <select
                value={form.format}
                onChange={(e) =>
                  setForm({
                    ...form,
                    format: e.target.value as "google_shopping_xml" | "meta_catalog_csv",
                  })
                }
                className="px-2 py-1 border border-stone-300 rounded text-sm"
                data-testid="select-feed-format"
              >
                <option value="google_shopping_xml">Google Shopping (XML)</option>
                <option value="meta_catalog_csv">Meta Catalog (CSV)</option>
              </select>
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Språk</span>
              <input
                value={form.locale}
                onChange={(e) => setForm({ ...form, locale: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm w-16"
                data-testid="input-feed-locale"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Valuta</span>
              <input
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                className="px-2 py-1 border border-stone-300 rounded text-sm w-20"
                data-testid="input-feed-currency"
              />
            </label>
            <button
              onClick={() => createM.mutate()}
              disabled={createM.isPending || !form.slug || !form.name}
              className="px-3 py-1.5 text-sm rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
              data-testid="button-create-feed"
            >
              Opprett
            </button>
          </div>
        </Card>

        <Card className="col-span-12">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Aktive feeds</div>
          {feedsQ.isLoading && <div className="text-sm text-stone-500">Laster…</div>}
          {!feedsQ.isLoading && feeds.length === 0 && (
            <div className="text-sm text-stone-500">Ingen feeds enda.</div>
          )}
          <ul className="divide-y divide-stone-200">
            {feeds.map((f) => (
              <li key={f.id} className="py-3 flex items-center justify-between gap-3" data-testid={`row-feed-${f.id}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium flex items-center gap-2">
                    {f.name}
                    <StatusPill tone="ok">{FORMAT_LABEL[f.format] ?? f.format}</StatusPill>
                    <span className="text-xs text-stone-400">{f.locale} · {f.currency}</span>
                  </div>
                  <a
                    href={f.publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-sky-600 underline truncate block"
                    data-testid={`link-feed-url-${f.id}`}
                  >
                    {f.publicUrl}
                  </a>
                  <div className="text-xs text-stone-500">
                    {f.lastBuiltAt
                      ? `Sist bygget ${new Date(f.lastBuiltAt).toLocaleString("nb-NO")}`
                      : "Aldri bygget"}
                  </div>
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => rebuildM.mutate(f.id)}
                    disabled={rebuildM.isPending}
                    className="px-2 py-1 text-xs rounded bg-stone-100 hover:bg-stone-200"
                    data-testid={`button-rebuild-feed-${f.id}`}
                  >
                    Re-bygg
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`Slette feed "${f.name}"?`)) deleteM.mutate(f.id);
                    }}
                    disabled={deleteM.isPending}
                    className="px-2 py-1 text-xs rounded bg-rose-100 hover:bg-rose-200 text-rose-700"
                    data-testid={`button-delete-feed-${f.id}`}
                  >
                    Slett
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
