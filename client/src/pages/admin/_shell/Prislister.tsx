// Task #2411 — Unified prislister-admin (Steg 6 fra Task #2375).
//
// Erstatter både den gamle Sales-Engine-prisliste-siden og B2B-tabens
// prisliste-panel. Viser alle unified_price_lists (B2C, B2B, abo,
// kampanje, wholesale-cross-org) med:
//   - filter på kanal/organisasjon/brand
//   - CRUD på lister (navn, kanal, prioritet, default-rabatt, valuta)
//   - CRUD på items (inkl. cycle-index- og fulfillment-felter)
//   - CRUD på assignments (kunde/konto/segment/orgnummer)
//   - pricing-rules-status (mustBlock/hasWarn) pr. linje

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { AdminEmptyState } from "./_states";
import {
  formatCurrency,
  useUnifiedPriceLists,
  useUnifiedPriceListDetail,
  useCreateUnifiedPriceList,
  useUpdateUnifiedPriceList,
  useDeleteUnifiedPriceList,
  useCreateUnifiedItem,
  useUpdateUnifiedItem,
  useDeleteUnifiedItem,
  useCreateUnifiedAssignment,
  useDeleteUnifiedAssignment,
  useSearchSalesCustomers,
  type UnifiedPriceListRow,
  type UnifiedPriceListChannel,
  type SalesCustomerSuggestion,
} from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { Pencil, Trash2, Power, X, Check, AlertTriangle, ShieldAlert } from "lucide-react";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("prislister");

const CURRENCIES = ["NOK", "EUR", "SEK", "USD"] as const;
type Currency = (typeof CURRENCIES)[number];

const CHANNELS: Array<{ value: UnifiedPriceListChannel; label: string }> = [
  { value: "all", label: "Alle kanaler" },
  { value: "b2c", label: "B2C" },
  { value: "b2b", label: "B2B" },
  { value: "subscription", label: "Abonnement" },
  { value: "campaign", label: "Kampanje" },
  { value: "wholesale_cross_org", label: "Wholesale (cross-org)" },
];

const FULFILLMENTS = [
  { value: "all", label: "Alle" },
  { value: "own_warehouse", label: "Eget lager" },
  { value: "threepl", label: "3PL" },
  { value: "dropship_supplier", label: "Dropship leverandør" },
  { value: "dropship_production", label: "Dropship produksjon" },
  { value: "cross_dock", label: "Cross-dock" },
];

function channelLabel(c: UnifiedPriceListChannel): string {
  return CHANNELS.find((x) => x.value === c)?.label ?? c;
}

function channelTone(c: UnifiedPriceListChannel): string {
  switch (c) {
    case "b2c": return "bg-sky-100 text-sky-800 border-sky-200";
    case "b2b": return "bg-violet-100 text-violet-800 border-violet-200";
    case "subscription": return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "campaign": return "bg-amber-100 text-amber-800 border-amber-200";
    case "wholesale_cross_org": return "bg-rose-100 text-rose-800 border-rose-200";
    default: return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export default function Prislister() {
  const { toast } = useToast();

  const listsQ = useUnifiedPriceLists();
  const lists = listsQ.data?.lists ?? [];

  const [filterChannel, setFilterChannel] = useState<"all-channels" | UnifiedPriceListChannel>("all-channels");
  const [filterOrg, setFilterOrg] = useState<string>("all");
  const [filterBrand, setFilterBrand] = useState<string>("all");

  const orgOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of lists) {
      if (l.organizationId && l.organizationName) seen.set(l.organizationId, l.organizationName);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [lists]);

  const brandOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of lists) {
      if (l.brandId && l.brandName) seen.set(l.brandId, l.brandName);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [lists]);

  const filteredLists = useMemo(() => lists.filter((l) => {
    if (filterChannel !== "all-channels" && l.channel !== filterChannel) return false;
    if (filterOrg !== "all" && l.organizationId !== filterOrg) return false;
    if (filterBrand !== "all" && l.brandId !== filterBrand) return false;
    return true;
  }), [lists, filterChannel, filterOrg, filterBrand]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => {
    if (selectedId && !lists.find((l) => l.id === selectedId)) setSelectedId(null);
    if (!selectedId && filteredLists.length > 0) setSelectedId(filteredLists[0].id);
  }, [filteredLists, lists, selectedId]);

  const detailQ = useUnifiedPriceListDetail(selectedId);
  const detail = detailQ.data;
  const items = detail?.items ?? [];
  const assignments = detail?.assignments ?? [];

  // ---- Create list form ----
  const [newName, setNewName] = useState("");
  const [newChannel, setNewChannel] = useState<UnifiedPriceListChannel>("b2c");
  const [newCurrency, setNewCurrency] = useState<Currency>("NOK");
  const [newPriority, setNewPriority] = useState("100");
  const [newDiscountPct, setNewDiscountPct] = useState("0");

  // ---- Add item form ----
  const [itemSlug, setItemSlug] = useState("");
  const [itemSku, setItemSku] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemPriceKr, setItemPriceKr] = useState("");
  const [itemMinQty, setItemMinQty] = useState("1");
  const [itemFulfillment, setItemFulfillment] = useState("all");
  const [itemCycleMin, setItemCycleMin] = useState("");
  const [itemCycleMax, setItemCycleMax] = useState("");

  // ---- Add assignment form ----
  const [assignMode, setAssignMode] = useState<"customer" | "org" | "segment">("customer");
  const [customerSearch, setCustomerSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [assignCustomer, setAssignCustomer] = useState<SalesCustomerSuggestion | null>(null);
  const [assignOrg, setAssignOrg] = useState("");
  const [assignSegment, setAssignSegment] = useState("");
  useEffect(() => {
    const tm = setTimeout(() => setDebouncedSearch(customerSearch), 220);
    return () => clearTimeout(tm);
  }, [customerSearch]);
  const customerSuggestQ = useSearchSalesCustomers(debouncedSearch);
  const customerSuggestions = customerSuggestQ.data?.customers ?? [];

  // ---- Edit drawer ----
  const [editingList, setEditingList] = useState<UnifiedPriceListRow | null>(null);

  // ---- Inline item edit ----
  const [editItemId, setEditItemId] = useState<string | null>(null);
  const [editItemPrice, setEditItemPrice] = useState("");
  const [editItemMinQty, setEditItemMinQty] = useState("1");
  useEffect(() => { setEditItemId(null); }, [selectedId]);

  // Mutations
  const createList = useCreateUnifiedPriceList();
  const updateList = useUpdateUnifiedPriceList();
  const deleteList = useDeleteUnifiedPriceList();
  const createItem = useCreateUnifiedItem();
  const updateItem = useUpdateUnifiedItem();
  const deleteItem = useDeleteUnifiedItem();
  const createAssignment = useCreateUnifiedAssignment();
  const deleteAssignment = useDeleteUnifiedAssignment();

  const onCreateList = async () => {
    if (!newName.trim()) return;
    const pct = Number(newDiscountPct) || 0;
    if (pct < 0 || pct > 100) {
      toast({ title: "Rabatt må være 0–100", variant: "destructive" });
      return;
    }
    try {
      const r = await createList.mutateAsync({
        name: newName.trim(),
        channel: newChannel,
        currency: newCurrency,
        priority: Math.max(1, Number(newPriority) || 100),
        defaultDiscountPct: Math.round(pct),
        active: true,
      });
      toast({ title: "Prisliste opprettet" });
      setNewName(""); setNewDiscountPct("0"); setNewPriority("100");
      setSelectedId(r.list.id);
    } catch (err) {
      toast({ title: "Kunne ikke opprette", description: (err as Error).message, variant: "destructive" });
    }
  };

  const onAddItem = async () => {
    if (!selectedId) return;
    if (!itemPriceKr.trim()) {
      toast({ title: "Pris er påkrevd", variant: "destructive" });
      return;
    }
    const ore = Math.round(Number(itemPriceKr) * 100);
    if (!Number.isFinite(ore) || ore < 0) {
      toast({ title: "Ugyldig pris", variant: "destructive" });
      return;
    }
    if (!itemSlug.trim() && !itemSku.trim() && !itemName.trim()) {
      toast({ title: "Oppgi minst slug, sku eller produktnavn", variant: "destructive" });
      return;
    }
    try {
      await createItem.mutateAsync({
        priceListId: selectedId,
        body: {
          productSlug: itemSlug.trim() || null,
          sku: itemSku.trim() || null,
          productName: itemName.trim() || null,
          priceOre: ore,
          minQuantity: Math.max(1, Number(itemMinQty) || 1),
          fulfillmentMethod: itemFulfillment,
          cycleIndexMin: itemCycleMin.trim() ? Number(itemCycleMin) : null,
          cycleIndexMax: itemCycleMax.trim() ? Number(itemCycleMax) : null,
        },
      });
      setItemSlug(""); setItemSku(""); setItemName(""); setItemPriceKr(""); setItemMinQty("1");
      setItemCycleMin(""); setItemCycleMax(""); setItemFulfillment("all");
    } catch (err) {
      toast({ title: "Kunne ikke legge til linje", description: (err as Error).message, variant: "destructive" });
    }
  };

  const startEditItem = (id: string, priceOre: number, minQ: number) => {
    setEditItemId(id);
    setEditItemPrice((priceOre / 100).toString());
    setEditItemMinQty(String(minQ));
  };
  const saveEditItem = async () => {
    if (!selectedId || !editItemId) return;
    const ore = Math.round(Number(editItemPrice) * 100);
    if (!Number.isFinite(ore) || ore < 0) {
      toast({ title: "Ugyldig pris", variant: "destructive" });
      return;
    }
    try {
      await updateItem.mutateAsync({
        priceListId: selectedId,
        itemId: editItemId,
        patch: { priceOre: ore, minQuantity: Math.max(1, Number(editItemMinQty) || 1) },
      });
      setEditItemId(null);
    } catch (err) {
      toast({ title: "Oppdatering feilet", description: (err as Error).message, variant: "destructive" });
    }
  };

  const onAddAssignment = async () => {
    if (!selectedId) return;
    const body: { customerId?: string; orgNumber?: string; segmentKey?: string } = {};
    if (assignMode === "customer") {
      if (!assignCustomer) {
        toast({ title: "Velg en kunde", variant: "destructive" });
        return;
      }
      body.customerId = assignCustomer.id;
    } else if (assignMode === "org") {
      const org = assignOrg.replace(/\D/g, "");
      if (org.length !== 9) { toast({ title: "Org.nr må være 9 siffer", variant: "destructive" }); return; }
      body.orgNumber = org;
    } else {
      if (!assignSegment.trim()) { toast({ title: "Segment-nøkkel påkrevd", variant: "destructive" }); return; }
      body.segmentKey = assignSegment.trim();
    }
    try {
      await createAssignment.mutateAsync({ priceListId: selectedId, body });
      setAssignCustomer(null); setCustomerSearch(""); setAssignOrg(""); setAssignSegment("");
      toast({ title: "Tildeling opprettet" });
    } catch (err) {
      toast({ title: "Tildeling feilet", description: (err as Error).message, variant: "destructive" });
    }
  };

  const onSaveEdit = async () => {
    if (!editingList) return;
    try {
      await updateList.mutateAsync({
        id: editingList.id,
        patch: {
          name: editingList.name,
          channel: editingList.channel,
          currency: editingList.currency,
          priority: editingList.priority,
          defaultDiscountPct: editingList.defaultDiscountPct,
          active: editingList.active,
          description: editingList.description,
        },
      });
      toast({ title: "Prisliste oppdatert" });
      setEditingList(null);
    } catch (err) {
      toast({ title: "Oppdatering feilet", description: (err as Error).message, variant: "destructive" });
    }
  };

  const onToggleActive = async (l: UnifiedPriceListRow) => {
    try {
      await updateList.mutateAsync({ id: l.id, patch: { active: !l.active } });
    } catch (err) {
      toast({ title: "Oppdatering feilet", description: (err as Error).message, variant: "destructive" });
    }
  };

  const onDeleteList = async (l: UnifiedPriceListRow) => {
    if (!confirm(`Slett prisliste "${l.name}"? Linjer og tildelinger forsvinner.`)) return;
    try {
      await deleteList.mutateAsync(l.id);
      if (selectedId === l.id) setSelectedId(null);
      toast({ title: "Prisliste slettet" });
    } catch (err) {
      toast({ title: "Sletting feilet", description: (err as Error).message, variant: "destructive" });
    }
  };

  const totalItems = lists.reduce((s, l) => s + l.itemCount, 0);
  const totalAssignments = lists.reduce((s, l) => s + l.assignmentCount, 0);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Prislister"]}
      pageTitle="Prislister"
      pageSubtitle="Felles oversikt for B2C, B2B, abonnement, kampanje og wholesale"
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-3 gap-3 mb-4">
        <KpiCard label="Antall lister" value={String(lists.length)} accent={accent} testId="kpi-list-count" />
        <KpiCard label="Linjer totalt" value={String(totalItems)} accent={accent} testId="kpi-item-count" />
        <KpiCard label="Tildelinger totalt" value={String(totalAssignments)} accent={accent} testId="kpi-assignment-count" />
      </div>

      {/* Filtre */}
      <Card title="Filter" className="mb-3">
        <div className="flex flex-wrap gap-2 items-end">
          <label className="text-xs">
            Kanal
            <select
              data-testid="filter-channel"
              value={filterChannel}
              onChange={(e) => setFilterChannel(e.target.value as typeof filterChannel)}
              className="block px-2 py-1 border border-slate-200 rounded text-sm"
            >
              <option value="all-channels">Alle kanaler</option>
              {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="text-xs">
            Organisasjon
            <select
              data-testid="filter-org"
              value={filterOrg}
              onChange={(e) => setFilterOrg(e.target.value)}
              className="block px-2 py-1 border border-slate-200 rounded text-sm"
            >
              <option value="all">Alle</option>
              {orgOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label className="text-xs">
            Brand
            <select
              data-testid="filter-brand"
              value={filterBrand}
              onChange={(e) => setFilterBrand(e.target.value)}
              className="block px-2 py-1 border border-slate-200 rounded text-sm"
            >
              <option value="all">Alle</option>
              {brandOptions.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <div className="text-xs text-slate-500 ml-auto">
            Viser {filteredLists.length} av {lists.length}
          </div>
        </div>
      </Card>

      {!listsQ.isLoading && lists.length === 0 ? (
        <AdminEmptyState
          pageKey="Prislister"
          primaryAction={{
            label: "Opprett din første prisliste",
            onClick: () => document.querySelector<HTMLInputElement>("[data-testid=input-new-list-name]")?.focus(),
            testId: "button-empty-create",
          }}
        />
      ) : null}

      <div className="grid grid-cols-12 gap-4">
        {/* List of price lists */}
        <Card title="Prislister" subtitle={listsQ.isLoading ? "Laster…" : `${filteredLists.length} stk.`} className="col-span-5">
          <div className="flex flex-wrap gap-2 mb-3">
            <input
              data-testid="input-new-list-name"
              placeholder="Navn på prisliste"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded text-sm flex-1 min-w-[160px]"
            />
            <select
              data-testid="select-new-list-channel"
              value={newChannel}
              onChange={(e) => setNewChannel(e.target.value as UnifiedPriceListChannel)}
              className="px-2 py-1.5 border border-slate-200 rounded text-sm"
            >
              {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <select
              data-testid="select-new-list-currency"
              value={newCurrency}
              onChange={(e) => setNewCurrency(e.target.value as Currency)}
              className="px-2 py-1.5 border border-slate-200 rounded text-sm"
            >
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              data-testid="input-new-list-priority"
              type="number"
              min="1"
              max="999"
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value)}
              className="w-20 px-2 py-1.5 border border-slate-200 rounded text-sm"
              title="Lavere = vinner ved konflikt (1=topp, 100=default)"
            />
            <input
              data-testid="input-new-list-discount-pct"
              type="number"
              min="0"
              max="100"
              placeholder="Rabatt %"
              value={newDiscountPct}
              onChange={(e) => setNewDiscountPct(e.target.value)}
              className="w-24 px-2 py-1.5 border border-slate-200 rounded text-sm"
              title="Standard rabatt for hele listen"
            />
            <button
              data-testid="button-create-list"
              onClick={onCreateList}
              disabled={createList.isPending || !newName.trim()}
              className="text-sm bg-blue-600 text-white rounded px-3 py-1.5 disabled:opacity-50"
            >
              + Opprett
            </button>
          </div>

          <div className="space-y-1 max-h-[600px] overflow-y-auto">
            {filteredLists.map((l) => (
              <div
                key={l.id}
                data-testid={`row-list-${l.id}`}
                className={`group flex items-center gap-2 text-sm px-3 py-2 rounded border ${selectedId === l.id ? "border-blue-400 bg-blue-50" : "border-slate-200 hover:bg-slate-50"} ${!l.active ? "opacity-60" : ""}`}
              >
                <button onClick={() => setSelectedId(l.id)} className="flex-1 text-left">
                  <div className="font-medium text-slate-800 flex items-center gap-2 flex-wrap">
                    {l.name}
                    <span className={`text-[10px] uppercase tracking-wider border px-1.5 rounded ${channelTone(l.channel)}`}>
                      {channelLabel(l.channel)}
                    </span>
                    {!l.active && (
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 border border-slate-300 px-1.5 rounded">Inaktiv</span>
                    )}
                    {l.legacySource && (
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 border border-slate-200 px-1.5 rounded" title={`Migrert fra ${l.legacySource}`}>
                        {l.legacySource === "sales_engine" ? "B2C-migrert" : l.legacySource === "b2b" ? "B2B-migrert" : l.legacySource}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    {l.currency} · prio {l.priority} · {l.itemCount} linjer · {l.assignmentCount} tildelinger
                    {l.defaultDiscountPct > 0 ? ` · −${l.defaultDiscountPct}% standard` : ""}
                    {l.organizationName ? ` · ${l.organizationName}` : ""}
                    {l.brandName ? ` · ${l.brandName}` : ""}
                  </div>
                </button>
                <button data-testid={`button-toggle-active-${l.id}`} onClick={() => void onToggleActive(l)} title={l.active ? "Deaktiver" : "Aktiver"} className="text-slate-400 hover:text-slate-700 p-1 opacity-0 group-hover:opacity-100">
                  <Power size={14} />
                </button>
                <button data-testid={`button-edit-list-${l.id}`} onClick={() => setEditingList(l)} title="Rediger" className="text-slate-400 hover:text-slate-700 p-1 opacity-0 group-hover:opacity-100">
                  <Pencil size={14} />
                </button>
                <button data-testid={`button-delete-list-${l.id}`} onClick={() => void onDeleteList(l)} title="Slett" className="text-red-500 hover:text-red-700 p-1 opacity-0 group-hover:opacity-100">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {filteredLists.length === 0 && !listsQ.isLoading && (
              <div className="text-xs text-slate-400 text-center py-4">Ingen prislister matcher filter.</div>
            )}
          </div>
        </Card>

        {/* Detail panel */}
        <Card
          title="Detaljer"
          subtitle={selectedId ? "Linjer og tildelinger" : "Velg en prisliste til venstre"}
          className="col-span-7"
        >
          {!selectedId ? (
            <div className="text-sm text-slate-400 text-center py-8">Velg en prisliste for å se linjer og tildelinger</div>
          ) : (
            <>
              {/* Items */}
              <div className="mb-4">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Produkt-linjer</div>

                <div className="grid grid-cols-12 gap-2 mb-2">
                  <input data-testid="input-item-name" placeholder="Produktnavn" value={itemName} onChange={(e) => setItemName(e.target.value)} className="col-span-3 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-slug" placeholder="slug" value={itemSlug} onChange={(e) => setItemSlug(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-sku" placeholder="SKU" value={itemSku} onChange={(e) => setItemSku(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-price" placeholder="Pris (kr)" value={itemPriceKr} onChange={(e) => setItemPriceKr(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-min-qty" type="number" min="1" placeholder="Min" value={itemMinQty} onChange={(e) => setItemMinQty(e.target.value)} className="col-span-1 px-2 py-1 border border-slate-200 rounded text-xs" title="Minimumsantall" />
                  <button data-testid="button-add-item" onClick={onAddItem} disabled={createItem.isPending} className="col-span-2 text-xs bg-blue-600 text-white rounded disabled:opacity-50">+ Linje</button>
                  <select data-testid="select-item-fulfillment" value={itemFulfillment} onChange={(e) => setItemFulfillment(e.target.value)} className="col-span-3 px-2 py-1 border border-slate-200 rounded text-xs" title="Fulfillment-metode">
                    {FULFILLMENTS.map((f) => <option key={f.value} value={f.value}>Fulfillment: {f.label}</option>)}
                  </select>
                  <input data-testid="input-item-cycle-min" type="number" placeholder="Cycle min" value={itemCycleMin} onChange={(e) => setItemCycleMin(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" title="Abo-cycleIndex (intro=1, recurring=2+)" />
                  <input data-testid="input-item-cycle-max" type="number" placeholder="Cycle max" value={itemCycleMax} onChange={(e) => setItemCycleMax(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                </div>

                <table className="w-full text-xs">
                  <thead className="text-[10px] text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="text-left py-1">Produkt</th>
                      <th className="text-left">Slug</th>
                      <th className="text-left">SKU</th>
                      <th className="text-left">Fulfillment</th>
                      <th className="text-left">Cycle</th>
                      <th className="text-right">Min</th>
                      <th className="text-right">Pris</th>
                      <th className="text-center">Regler</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => {
                      const isEditing = editItemId === it.id;
                      return (
                        <tr key={it.id} className={`group border-b border-slate-50 ${it.pricingRules?.mustBlock ? "bg-red-50/40" : it.pricingRules?.hasWarn ? "bg-amber-50/40" : ""}`} data-testid={`row-item-${it.id}`}>
                          <td className="py-1">{it.productName ?? "—"}</td>
                          <td className="font-mono text-slate-500">{it.productSlug ?? "—"}</td>
                          <td className="font-mono text-slate-500">{it.sku ?? "—"}</td>
                          <td className="text-slate-600">{it.fulfillmentMethod}</td>
                          <td className="text-slate-600">
                            {it.cycleIndexMin == null && it.cycleIndexMax == null ? "—" :
                              `${it.cycleIndexMin ?? "?"}–${it.cycleIndexMax ?? "∞"}`}
                          </td>
                          <td className="text-right font-mono">
                            {isEditing ? (
                              <input data-testid={`input-edit-min-${it.id}`} type="number" min="1" value={editItemMinQty} onChange={(e) => setEditItemMinQty(e.target.value)} className="w-14 px-1 py-0.5 border border-slate-300 rounded text-xs text-right" />
                            ) : (it.minQuantity)}
                          </td>
                          <td className="text-right font-mono">
                            {isEditing ? (
                              <input data-testid={`input-edit-price-${it.id}`} value={editItemPrice} onChange={(e) => setEditItemPrice(e.target.value)} className="w-20 px-1 py-0.5 border border-slate-300 rounded text-xs text-right" />
                            ) : formatCurrency(it.priceOre, detail?.list.currency ?? "NOK")}
                          </td>
                          <td className="text-center">
                            {it.pricingRules?.mustBlock ? (
                              <span data-testid={`pricing-block-${it.id}`} className="inline-flex items-center gap-1 text-red-700" title={it.pricingRules.blockReasons.join("\n") || "Blokkert av pricing-regel"}>
                                <ShieldAlert size={12} /> Blokk
                              </span>
                            ) : it.pricingRules?.hasWarn ? (
                              <span data-testid={`pricing-warn-${it.id}`} className="inline-flex items-center gap-1 text-amber-700" title={it.pricingRules.warnReasons.join("\n") || "Advarsel fra pricing-regel"}>
                                <AlertTriangle size={12} /> Adv.
                              </span>
                            ) : it.productId ? (
                              <span className="text-emerald-600" title="Ingen brudd">OK</span>
                            ) : (
                              <span className="text-slate-400" title="Ingen productId — pricing-regler ikke evaluert">—</span>
                            )}
                          </td>
                          <td className="text-right whitespace-nowrap">
                            {isEditing ? (
                              <>
                                <button data-testid={`button-save-edit-${it.id}`} onClick={() => void saveEditItem()} disabled={updateItem.isPending} className="text-green-700 p-1 disabled:opacity-50"><Check size={12} /></button>
                                <button data-testid={`button-cancel-edit-${it.id}`} onClick={() => setEditItemId(null)} className="text-slate-500 p-1"><X size={12} /></button>
                              </>
                            ) : (
                              <>
                                <button data-testid={`button-edit-item-${it.id}`} onClick={() => startEditItem(it.id, it.priceOre, it.minQuantity)} className="text-slate-400 hover:text-slate-700 p-1 opacity-0 group-hover:opacity-100"><Pencil size={12} /></button>
                                <button
                                  data-testid={`button-delete-item-${it.id}`}
                                  onClick={() => {
                                    if (!selectedId) return;
                                    void deleteItem.mutateAsync({ priceListId: selectedId, itemId: it.id });
                                  }}
                                  className="text-red-600 text-[11px] ml-1"
                                >Slett</button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {items.length === 0 && <tr><td colSpan={9} className="text-center py-3 text-slate-400">Ingen linjer enda.</td></tr>}
                  </tbody>
                </table>
              </div>

              {/* Assignments */}
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Tildelinger</div>

                <div className="flex gap-3 mb-2 text-xs">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={assignMode === "customer"} onChange={() => setAssignMode("customer")} data-testid="radio-assign-customer" />
                    <span>Via kunde</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={assignMode === "org"} onChange={() => setAssignMode("org")} data-testid="radio-assign-org" />
                    <span>Via org.nr</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={assignMode === "segment"} onChange={() => setAssignMode("segment")} data-testid="radio-assign-segment" />
                    <span>Via segment</span>
                  </label>
                </div>

                <div className="grid grid-cols-12 gap-2 mb-2 relative">
                  {assignMode === "customer" ? (
                    <div className="col-span-10 relative">
                      {assignCustomer ? (
                        <div className="flex items-center justify-between border border-slate-300 rounded px-2 py-1.5 text-xs bg-slate-50">
                          <div>
                            <span className="font-medium">{assignCustomer.companyName ?? `${assignCustomer.firstName ?? ""} ${assignCustomer.lastName ?? ""}`.trim() || "—"}</span>
                            <span className="text-slate-500"> · {assignCustomer.email ?? "—"}</span>
                          </div>
                          <button data-testid="button-clear-customer" onClick={() => { setAssignCustomer(null); setCustomerSearch(""); }}><X size={12} /></button>
                        </div>
                      ) : (
                        <>
                          <input
                            data-testid="input-customer-autosuggest"
                            placeholder="Skriv navn, e-post, telefon eller firma…"
                            value={customerSearch}
                            onChange={(e) => setCustomerSearch(e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-200 rounded text-xs"
                            autoComplete="off"
                          />
                          {debouncedSearch.trim().length >= 2 && customerSuggestions.length > 0 && (
                            <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-slate-200 rounded shadow max-h-56 overflow-y-auto">
                              {customerSuggestions.map((c) => (
                                <button
                                  key={c.id}
                                  data-testid={`suggestion-customer-${c.id}`}
                                  onClick={() => { setAssignCustomer(c); setCustomerSearch(""); }}
                                  className="w-full text-left px-2 py-1.5 text-xs hover:bg-slate-50 border-b border-slate-50"
                                >
                                  <div className="font-medium">{c.companyName ?? `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || "—"}</div>
                                  <div className="text-slate-500">{c.phone ?? "—"} · {c.email ?? "—"} {c.orgNumber ? `· ${c.orgNumber}` : ""}</div>
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ) : assignMode === "org" ? (
                    <input
                      data-testid="input-assign-org"
                      placeholder="Org.nr (9 siffer)"
                      value={assignOrg}
                      onChange={(e) => setAssignOrg(e.target.value.replace(/\D/g, "").slice(0, 9))}
                      className="col-span-10 px-2 py-1.5 border border-slate-200 rounded text-xs font-mono"
                    />
                  ) : (
                    <input
                      data-testid="input-assign-segment"
                      placeholder="Segment-nøkkel (f.eks. vip, wholesale_partner)"
                      value={assignSegment}
                      onChange={(e) => setAssignSegment(e.target.value)}
                      className="col-span-10 px-2 py-1.5 border border-slate-200 rounded text-xs"
                    />
                  )}
                  <button data-testid="button-add-assignment" onClick={onAddAssignment} disabled={createAssignment.isPending} className="col-span-2 text-xs bg-blue-600 text-white rounded disabled:opacity-50">Tildel</button>
                </div>

                <table className="w-full text-xs">
                  <thead className="text-[10px] text-slate-500 border-b border-slate-100">
                    <tr><th className="text-left py-1">Kunde / konto</th><th className="text-left">Org.nr / Segment</th><th className="text-right">Prio</th><th></th></tr>
                  </thead>
                  <tbody>
                    {assignments.map((a) => (
                      <tr key={a.id} className="border-b border-slate-50" data-testid={`row-assign-${a.id}`}>
                        <td className="py-1">{a.customerLabel ?? a.businessAccountLabel ?? "—"}</td>
                        <td className="font-mono">
                          {a.orgNumber ?? (a.segmentKey ? `seg:${a.segmentKey}` : "—")}
                        </td>
                        <td className="text-right font-mono text-slate-600">{a.priority}</td>
                        <td className="text-right">
                          <button
                            data-testid={`button-delete-assign-${a.id}`}
                            onClick={() => {
                              if (!selectedId) return;
                              void deleteAssignment.mutateAsync({ priceListId: selectedId, assignmentId: a.id });
                            }}
                            className="text-red-600 text-[11px]"
                          >Fjern</button>
                        </td>
                      </tr>
                    ))}
                    {assignments.length === 0 && <tr><td colSpan={4} className="text-center py-3 text-slate-400">Ingen tildelinger enda.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Edit drawer */}
      {editingList && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={() => setEditingList(null)}>
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-4" onClick={(e) => e.stopPropagation()} data-testid="dialog-edit-list">
            <div className="text-sm font-semibold mb-3">Rediger prisliste</div>
            <div className="space-y-2">
              <label className="block text-xs">
                Navn
                <input
                  data-testid="input-edit-list-name"
                  value={editingList.name}
                  onChange={(e) => setEditingList({ ...editingList, name: e.target.value })}
                  className="block w-full px-2 py-1 border border-slate-300 rounded text-sm"
                />
              </label>
              <label className="block text-xs">
                Beskrivelse
                <textarea
                  data-testid="input-edit-list-description"
                  value={editingList.description ?? ""}
                  onChange={(e) => setEditingList({ ...editingList, description: e.target.value })}
                  className="block w-full px-2 py-1 border border-slate-300 rounded text-sm"
                  rows={2}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">
                  Kanal
                  <select
                    data-testid="select-edit-list-channel"
                    value={editingList.channel}
                    onChange={(e) => setEditingList({ ...editingList, channel: e.target.value as UnifiedPriceListChannel })}
                    className="block w-full px-2 py-1 border border-slate-300 rounded text-sm"
                  >
                    {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </label>
                <label className="block text-xs">
                  Valuta
                  <select
                    data-testid="select-edit-list-currency"
                    value={editingList.currency}
                    onChange={(e) => setEditingList({ ...editingList, currency: e.target.value })}
                    className="block w-full px-2 py-1 border border-slate-300 rounded text-sm"
                  >
                    {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="block text-xs">
                  Prioritet (1=topp)
                  <input
                    data-testid="input-edit-list-priority"
                    type="number"
                    min="1"
                    max="999"
                    value={editingList.priority}
                    onChange={(e) => setEditingList({ ...editingList, priority: Number(e.target.value) || 100 })}
                    className="block w-full px-2 py-1 border border-slate-300 rounded text-sm"
                  />
                </label>
                <label className="block text-xs">
                  Standard rabatt %
                  <input
                    data-testid="input-edit-list-discount"
                    type="number"
                    min="0"
                    max="100"
                    value={editingList.defaultDiscountPct}
                    onChange={(e) => setEditingList({ ...editingList, defaultDiscountPct: Number(e.target.value) || 0 })}
                    className="block w-full px-2 py-1 border border-slate-300 rounded text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={editingList.active} onChange={(e) => setEditingList({ ...editingList, active: e.target.checked })} data-testid="checkbox-edit-list-active" />
                Aktiv
              </label>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setEditingList(null)} className="px-3 py-1.5 text-xs rounded border border-slate-300">Avbryt</button>
              <button data-testid="button-save-edit-list" onClick={() => void onSaveEdit()} disabled={updateList.isPending} className="px-3 py-1.5 text-xs rounded bg-blue-600 text-white disabled:opacity-50">Lagre</button>
            </div>
          </div>
        </div>
      )}
    </NerveShell>
  );
}
