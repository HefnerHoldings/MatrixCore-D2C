// B2B-prislister (Task #451 + UX-løft Task #1943 + Task #1944).
//
// Task #1943 — løft til samme nivå som resten av NerveShell:
//   - useAdminApi/React Query istedenfor rå fetch
//   - kunde-autosuggest (skriv navn → få kunde, lagrer UUID under panseret)
//   - rediger / slett / aktiver-toggle per prisliste
//   - CSV-import (drag-drop, headers, dry-run, confirm)
//   - EmptyState når katalogen er tom
//   - lucide-ikon i navet (se _shell.tsx)
//   - radio "tildel via kunde / org.nr" + valuta-dropdown på opprett
//
// Task #1944 — defaultDiscountPct (standardrabatt for hele lista), minQty
// per linje, og produktslug-autosuggest mot /api/admin/products?search=.
// defaultDiscountPct og minQty enforces i checkout / manuell ordre /
// fornyelse via `lookupPriceListItemPrice`.

import { useEffect, useRef, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { AdminEmptyState } from "./_states";
import { formatCurrency } from "@/hooks/useAdminApi";
import {
  usePriceLists,
  usePriceListDetail,
  useCreatePriceList,
  useUpdatePriceList,
  useDeletePriceList,
  useCreatePriceListItem,
  useUpdatePriceListItem,
  useDeletePriceListItem,
  useCreatePriceListAssignment,
  useDeletePriceListAssignment,
  useBulkImportPriceListItems,
  useSearchSalesCustomers,
  useBundlesForPriceList,
  type SalesCustomerSuggestion,
  type PriceListRow,
  type PriceListBulkResult,
  type BundleSummary,
} from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import { Pencil, Trash2, Power, Upload, X, Check } from "lucide-react";
import { ApiError } from "@/lib/queryClient";

// Task #1959 — backend (Task #1945) returnerer 409 med
// `{ error: "duplicate_item", field: "sku" | "productSlug", message }`
// når en SKU/slug allerede finnes i samme prisliste. Vi parser
// `ApiError.rawBody` slik at UI kan vise inline-feil ved riktig felt
// uten å miste skjema-verdiene brukeren skrev inn.
interface DuplicateItemError {
  field: "sku" | "productSlug";
  message: string;
}
function parseDuplicateItemError(err: unknown): DuplicateItemError | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  try {
    const body = JSON.parse(err.rawBody) as { error?: string; field?: string; message?: string } | null;
    if (!body || body.error !== "duplicate_item") return null;
    if (body.field !== "sku" && body.field !== "productSlug") return null;
    return { field: body.field, message: typeof body.message === "string" ? body.message : "" };
  } catch {
    return null;
  }
}

const accent = ACCENTS.blue;
const nav = nettbutikkNav("prislister");

const CURRENCIES = ["NOK", "EUR", "SEK", "USD"] as const;
type Currency = (typeof CURRENCIES)[number];

interface CsvRow {
  productName: string;
  productSlug: string | null;
  sku: string | null;
  unitPriceExVatOre: number;
  minQty: number;
}

function parseCsv(text: string): { rows: CsvRow[]; errors: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { rows: [], errors: ["CSV-fil er tom"] };
  const headerLine = lines[0];
  const sep = headerLine.includes(";") ? ";" : ",";
  const headers = headerLine.split(sep).map((h) => h.trim());
  const required = ["productName", "unitPriceExVatOre"];
  const missing = required.filter((r) => !headers.includes(r));
  if (missing.length) return { rows: [], errors: [`Mangler kolonne(r): ${missing.join(", ")}`] };

  const idx = (name: string) => headers.indexOf(name);
  const iName = idx("productName");
  const iSlug = idx("productSlug");
  const iSku = idx("sku");
  const iPrice = idx("unitPriceExVatOre");
  const iMin = idx("minQty");

  const rows: CsvRow[] = [];
  const errors: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(sep).map((c) => c.trim());
    const name = cols[iName] ?? "";
    const priceRaw = cols[iPrice] ?? "";
    if (!name) { errors.push(`Linje ${i + 1}: mangler productName`); continue; }
    const price = parseInt(priceRaw, 10);
    if (!Number.isFinite(price) || price < 0) { errors.push(`Linje ${i + 1}: ugyldig unitPriceExVatOre "${priceRaw}"`); continue; }
    rows.push({
      productName: name,
      productSlug: iSlug >= 0 && cols[iSlug] ? cols[iSlug] : null,
      sku: iSku >= 0 && cols[iSku] ? cols[iSku] : null,
      unitPriceExVatOre: price,
      minQty: iMin >= 0 && cols[iMin] ? Math.max(1, parseInt(cols[iMin], 10) || 1) : 1,
    });
  }
  return { rows, errors };
}

interface ProductSuggestion {
  id: string;
  name: string;
  slug: string;
  sku?: string | null;
  basePriceOre?: number | null;
}

export default function Prislister() {
  const { t } = useTranslation();
  const { toast } = useToast();

  const listsQ = usePriceLists();
  const lists = listsQ.data?.priceLists ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailQ = usePriceListDetail(selectedId);
  const detail = detailQ.data;
  const items = detail?.items ?? [];
  const assignments = detail?.assignments ?? [];

  // Auto-velg første liste når detalj-id ikke lenger eksisterer.
  useEffect(() => {
    if (!selectedId && lists.length > 0) setSelectedId(lists[0].id);
    if (selectedId && lists.length > 0 && !lists.find((l) => l.id === selectedId)) {
      setSelectedId(lists[0].id);
    }
  }, [lists, selectedId]);

  // Skjema — opprett liste
  const [newListName, setNewListName] = useState("");
  const [newListType, setNewListType] = useState<"b2c" | "b2b">("b2b");
  const [newListCurrency, setNewListCurrency] = useState<Currency>("NOK");
  // Task #1944 — standardrabatt for hele listen (% av produktets basispris).
  // Brukes som fallback når en produkt-linje ikke finnes eksplisitt.
  const [newListDiscountPct, setNewListDiscountPct] = useState("");

  // Skjema — legg til linje
  const [newItemName, setNewItemName] = useState("");
  const [newItemSlug, setNewItemSlug] = useState("");
  const [newItemSku, setNewItemSku] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  // Task #1944 — minQty per linje. Hvis kunden bestiller færre enn dette
  // i checkout/manuell ordre, faller vi tilbake til standard-pris.
  const [newItemMinQty, setNewItemMinQty] = useState("1");

  // Task #1957 — pakke vs produkt-fane. Når "pakke" er valgt henter vi en
  // liste med aktive bundles og lar admin velge én fra dropdown. Lagring
  // fyller `sku` med pakkens `bundleSku` (oppslagsnøkkel server-side) og
  // `productName` med pakkens navn — slik at server-siden i Task #1951
  // gjenkjenner linjen som en pakke-overstyring.
  const [itemKind, setItemKind] = useState<"product" | "bundle">("product");
  const [newBundleId, setNewBundleId] = useState<string>("");
  const bundlesQ = useBundlesForPriceList();
  const allBundles: BundleSummary[] = bundlesQ.data?.bundles ?? [];
  const activeBundles = allBundles.filter((b) => b.status === "active");
  const bundleSkuSet = new Set(allBundles.map((b) => b.bundleSku));

  // Task #1944 — produkt-autosuggest for slug-feltet.
  const [productSuggestions, setProductSuggestions] = useState<ProductSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [productQuery, setProductQuery] = useState("");

  // Task #1959 — inline-feil ved SKU/slug-duplikat (409 fra backend).
  const [itemFieldError, setItemFieldError] = useState<DuplicateItemError | null>(null);

  // Skjema — tildelinger
  const [assignMode, setAssignMode] = useState<"customer" | "org">("customer");
  const [assignCustomer, setAssignCustomer] = useState<SalesCustomerSuggestion | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [newAssignOrg, setNewAssignOrg] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(customerSearch), 220);
    return () => clearTimeout(t);
  }, [customerSearch]);
  const customerSuggestQ = useSearchSalesCustomers(debouncedSearch);
  const customerSuggestions = customerSuggestQ.data?.customers ?? [];

  // Edit-drawer
  const [editingList, setEditingList] = useState<PriceListRow | null>(null);

  // CSV-import
  const [csvOpen, setCsvOpen] = useState(false);

  // Mutations
  const createList = useCreatePriceList();
  const updateList = useUpdatePriceList();
  const deleteList = useDeletePriceList();
  const createItem = useCreatePriceListItem();
  const updateItem = useUpdatePriceListItem();
  const deleteItem = useDeletePriceListItem();

  // Task #1960 — inline-redigering av eksisterende linjer (pris, min antall,
  // produktnavn). Pakke-linjer (sku matcher en bundleSku) får ikke endre
  // navn — det styres av selve pakken — men pris og min antall kan endres.
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemPrice, setEditItemPrice] = useState("");
  const [editItemMinQty, setEditItemMinQty] = useState("1");

  // Nullstill inline-edit-state når brukeren bytter prisliste, så vi ikke
  // havner i en tilstand hvor vi prøver å lagre mot en linje som ikke finnes
  // i den nye listen.
  useEffect(() => {
    setEditingItemId(null);
    setEditItemName("");
    setEditItemPrice("");
    setEditItemMinQty("1");
  }, [selectedId]);

  const startEditItem = (it: { id: string; productName: string; unitPriceExVat: number; minQty: number }) => {
    setEditingItemId(it.id);
    setEditItemName(it.productName);
    setEditItemPrice((it.unitPriceExVat / 100).toString());
    setEditItemMinQty(String(it.minQty ?? 1));
  };
  const cancelEditItem = () => {
    setEditingItemId(null);
    setEditItemName("");
    setEditItemPrice("");
    setEditItemMinQty("1");
  };
  const saveEditItem = async () => {
    if (!selectedId || !editingItemId) return;
    if (!editItemPrice.trim()) {
      toast({ title: t("prislister.toast.invalidPrice", "Ugyldig pris"), variant: "destructive" });
      return;
    }
    const ore = Math.round(Number(editItemPrice) * 100);
    if (!Number.isFinite(ore) || ore < 0) {
      toast({ title: t("prislister.toast.invalidPrice", "Ugyldig pris"), variant: "destructive" });
      return;
    }
    const minQty = Math.max(1, parseInt(editItemMinQty, 10) || 1);
    const trimmedName = editItemName.trim();
    if (!trimmedName) {
      toast({ title: t("prislister.toast.itemRequired", "Produktnavn og pris er påkrevd"), variant: "destructive" });
      return;
    }
    try {
      await updateItem.mutateAsync({
        priceListId: selectedId,
        itemId: editingItemId,
        patch: { productName: trimmedName, unitPriceExVat: ore, minQty },
      });
      toast({ title: t("prislister.toast.itemUpdated", "Linjen ble oppdatert") });
      cancelEditItem();
    } catch (err) {
      toast({ title: t("prislister.toast.updateFailed", "Oppdatering feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };
  const createAssignment = useCreatePriceListAssignment();
  const deleteAssignment = useDeletePriceListAssignment();

  // Task #1944 — debouncet søk mot produkter for autosuggest av slug.
  // Gjenbruker den eksisterende /api/admin/products?search=…-routen.
  useEffect(() => {
    const q = productQuery.trim();
    if (q.length < 2) { setProductSuggestions([]); return; }
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/products?search=${encodeURIComponent(q)}`, { credentials: "include" });
        if (r.ok) {
          const j = await r.json();
          const list = Array.isArray(j) ? j : (j.products ?? []);
          setProductSuggestions(list.slice(0, 8));
        }
      } catch { /* stilltient */ }
    }, 200);
    return () => clearTimeout(timer);
  }, [productQuery]);

  const onCreate = async () => {
    if (!newListName.trim()) return;
    const pct = newListDiscountPct.trim() ? Number(newListDiscountPct) : 0;
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      toast({ title: t("prislister.toast.invalidDiscount", "Ugyldig rabatt-prosent (0–100)"), variant: "destructive" });
      return;
    }
    try {
      const r = await createList.mutateAsync({
        name: newListName.trim(),
        currency: newListCurrency,
        customerType: newListType,
        isActive: true,
        // defaultDiscountPct sendes med selv om hook-typen ikke kjenner feltet
        // — backend (Task #1944) tar imot og lagrer det.
        ...({ defaultDiscountPct: Math.round(pct) } as Record<string, unknown>),
      });
      toast({ title: t("prislister.toast.created", "Prisliste opprettet") });
      setNewListName("");
      setNewListDiscountPct("");
      setSelectedId(r.priceList.id);
    } catch (err) {
      toast({ title: t("prislister.toast.createFailed", "Kunne ikke opprette prisliste"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onAddItem = async () => {
    if (!selectedId) return;
    if (!newItemPrice.trim()) {
      toast({ title: t("prislister.toast.invalidPrice", "Ugyldig pris"), variant: "destructive" });
      return;
    }
    const ore = Math.round(Number(newItemPrice) * 100);
    if (!Number.isFinite(ore) || ore < 0) {
      toast({ title: t("prislister.toast.invalidPrice", "Ugyldig pris"), variant: "destructive" });
      return;
    }
    const minQty = Math.max(1, parseInt(newItemMinQty, 10) || 1);
    setItemFieldError(null);

    // Task #1957 — pakke-modus: hent bundle, sett sku=bundleSku og produktnavn
    // automatisk så server-siden (Task #1951) finner pakke-linjen via SKU-oppslag.
    if (itemKind === "bundle") {
      const bundle = activeBundles.find((b) => b.id === newBundleId);
      if (!bundle) {
        toast({ title: t("prislister.toast.pickBundle", "Velg en pakke fra listen"), variant: "destructive" });
        return;
      }
      try {
        await createItem.mutateAsync({
          priceListId: selectedId,
          productName: bundle.name,
          productSlug: null,
          sku: bundle.bundleSku,
          unitPriceExVat: ore,
          minQty,
        });
        setNewBundleId(""); setNewItemPrice(""); setNewItemMinQty("1");
      } catch (err) {
        toast({ title: t("prislister.toast.addItemFailed", "Kunne ikke legge til linje"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
      }
      return;
    }

    if (!newItemName.trim()) {
      toast({ title: t("prislister.toast.itemRequired", "Produktnavn og pris er påkrevd"), variant: "destructive" });
      return;
    }
    try {
      await createItem.mutateAsync({
        priceListId: selectedId,
        productName: newItemName.trim(),
        productSlug: newItemSlug.trim() || null,
        sku: newItemSku.trim() || null,
        unitPriceExVat: ore,
        minQty,
      });
      setNewItemName(""); setNewItemSlug(""); setNewItemSku(""); setNewItemPrice(""); setNewItemMinQty("1");
      setProductQuery("");
      setProductSuggestions([]);
    } catch (err) {
      // Task #1959 — 409 duplicate_item: vis inline-feil ved riktig felt
      // og behold skjema-verdiene så brukeren kan rette uten å starte på nytt.
      const dup = parseDuplicateItemError(err);
      if (dup) {
        setItemFieldError(dup);
        toast({ title: dup.message, variant: "destructive" });
        return;
      }
      toast({ title: t("prislister.toast.addItemFailed", "Kunne ikke legge til linje"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onPickSuggestion = (p: ProductSuggestion) => {
    setNewItemName(p.name);
    setNewItemSlug(p.slug);
    if (p.sku) setNewItemSku(p.sku);
    setProductQuery("");
    setProductSuggestions([]);
    setShowSuggestions(false);
  };

  const onDeleteItem = async (id: string) => {
    if (!selectedId) return;
    try {
      await deleteItem.mutateAsync({ priceListId: selectedId, itemId: id });
    } catch (err) {
      toast({ title: t("prislister.toast.deleteItemFailed", "Sletting feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onAddAssignment = async () => {
    if (!selectedId) return;
    const body: { customerId?: string; orgNumber?: string } = {};
    if (assignMode === "customer") {
      if (!assignCustomer) {
        toast({ title: t("prislister.toast.pickCustomer", "Velg en kunde fra autosuggest"), variant: "destructive" });
        return;
      }
      body.customerId = assignCustomer.id;
    } else {
      const orgClean = newAssignOrg.replace(/\D/g, "");
      if (orgClean.length !== 9) {
        toast({ title: t("prislister.toast.invalidOrg", "Org.nr må være 9 siffer"), variant: "destructive" });
        return;
      }
      body.orgNumber = orgClean;
    }
    try {
      await createAssignment.mutateAsync({ priceListId: selectedId, ...body });
      setAssignCustomer(null); setCustomerSearch(""); setNewAssignOrg("");
      toast({ title: t("prislister.toast.assignmentCreated", "Tildeling opprettet") });
    } catch (err) {
      toast({ title: t("prislister.toast.assignFailed", "Tildeling feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onDeleteAssignment = async (id: string) => {
    if (!selectedId) return;
    try { await deleteAssignment.mutateAsync({ priceListId: selectedId, assignmentId: id }); } catch (err) {
      toast({ title: t("prislister.toast.removeAssignFailed", "Fjerning feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onSaveEdit = async () => {
    if (!editingList) return;
    try {
      await updateList.mutateAsync({
        id: editingList.id,
        patch: {
          name: editingList.name,
          currency: editingList.currency,
          customerType: editingList.customerType as "b2b" | "b2c" | "wholesale",
          isActive: editingList.isActive,
        },
      });
      toast({ title: t("prislister.toast.updated", "Prislisten ble oppdatert") });
      setEditingList(null);
    } catch (err) {
      toast({ title: t("prislister.toast.updateFailed", "Oppdatering feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onToggleActive = async (l: PriceListRow) => {
    try {
      await updateList.mutateAsync({ id: l.id, patch: { isActive: !l.isActive } });
      toast({ title: l.isActive ? t("prislister.toast.deactivated", "Prisliste deaktivert") : t("prislister.toast.activated", "Prisliste aktivert") });
    } catch (err) {
      toast({ title: t("prislister.toast.updateFailed", "Oppdatering feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  const onDeleteList = async (l: PriceListRow) => {
    if (!confirm(t("prislister.confirmDelete", "Slett prisliste \"{{name}}\"? Linjer og tildelinger forsvinner.", { name: l.name }))) return;
    try {
      await deleteList.mutateAsync(l.id);
      toast({ title: t("prislister.toast.deleted", "Prisliste slettet") });
      if (selectedId === l.id) setSelectedId(null);
      setEditingList(null);
    } catch (err) {
      toast({ title: t("prislister.toast.deleteFailed", "Sletting feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Prislister"]}
      pageTitle="Prislister (B2B)"
      pageSubtitle={t("prislister.subtitle", "Egne priser per kunde eller org.nr")}
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-3 gap-3 mb-4">
        <KpiCard label={t("adminPages.prislister.kpiCount")} value={String(lists.length)} accent={accent} testId="kpi-list-count" />
        <KpiCard label={t("adminPages.prislister.kpiItems")} value={String(lists.reduce((s, l) => s + l.itemCount, 0))} accent={accent} testId="kpi-item-count" />
        <KpiCard label={t("adminPages.prislister.kpiAssignments")} value={String(lists.reduce((s, l) => s + l.assignmentCount, 0))} accent={accent} testId="kpi-assignment-count" />
      </div>

      {!listsQ.isLoading && lists.length === 0 ? (
        <AdminEmptyState
          pageKey="Prislister"
          primaryAction={{
            label: t("prislister.empty.cta", "Opprett din første prisliste"),
            onClick: () => {
              const el = document.querySelector<HTMLInputElement>("[data-testid=input-new-list-name]");
              el?.focus();
            },
            testId: "button-empty-create",
          }}
        />
      ) : null}

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("adminPages.prislister.listTitle")} subtitle={listsQ.isLoading ? t("common.loading") : t("adminPages.prislister.subtitlePcs", { count: lists.length })} className="col-span-5">
          <div className="flex flex-wrap gap-2 mb-3">
            <input
              data-testid="input-new-list-name"
              placeholder={t("adminPages.prislister.newListPlaceholder")}
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded text-sm flex-1 min-w-[160px]"
            />
            <select
              data-testid="select-new-list-type"
              value={newListType}
              onChange={(e) => setNewListType(e.target.value as "b2c" | "b2b")}
              className="px-2 py-1.5 border border-slate-200 rounded text-sm"
            >
              <option value="b2b">B2B</option>
              <option value="b2c">B2C</option>
            </select>
            <select
              data-testid="select-new-list-currency"
              value={newListCurrency}
              onChange={(e) => setNewListCurrency(e.target.value as Currency)}
              className="px-2 py-1.5 border border-slate-200 rounded text-sm"
            >
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              data-testid="input-new-list-discount-pct"
              type="number"
              min="0"
              max="100"
              placeholder="Rabatt %"
              value={newListDiscountPct}
              onChange={(e) => setNewListDiscountPct(e.target.value)}
              className="w-24 px-2 py-1.5 border border-slate-200 rounded text-sm"
              title="Standard rabatt for hele listen — brukes som fallback når en produkt-linje ikke finnes"
            />
            <button
              data-testid="button-create-list"
              onClick={onCreate}
              disabled={createList.isPending}
              className="text-sm bg-blue-600 text-white rounded px-3 py-1.5 disabled:opacity-50"
            >
              {t("adminPages.prislister.newBtn")}
            </button>
          </div>

          <div className="space-y-1">
            {lists.map((l) => (
              <div
                key={l.id}
                data-testid={`row-list-${l.id}`}
                className={`group flex items-center gap-2 text-sm px-3 py-2 rounded border ${selectedId === l.id ? "border-blue-400 bg-blue-50" : "border-slate-200 hover:bg-slate-50"} ${!l.isActive ? "opacity-60" : ""}`}
              >
                <button onClick={() => setSelectedId(l.id)} className="flex-1 text-left">
                  <div className="font-medium text-slate-800 flex items-center gap-2">
                    {l.name}
                    {!l.isActive && <span className="text-[10px] uppercase tracking-wider text-slate-500 border border-slate-300 px-1.5 rounded">{t("prislister.inactive", "Inaktiv")}</span>}
                  </div>
                  <div className="text-xs text-slate-500">
                    {l.customerType.toUpperCase()} · {l.currency} · {l.itemCount} {t("prislister.lines", "linjer")} · {l.assignmentCount} {t("prislister.assignmentsShort", "tildelinger")}
                    {l.defaultDiscountPct && l.defaultDiscountPct > 0 ? ` · −${l.defaultDiscountPct}% standard` : ""}
                  </div>
                </button>
                <button
                  data-testid={`button-toggle-active-${l.id}`}
                  onClick={() => void onToggleActive(l)}
                  title={l.isActive ? t("prislister.deactivate", "Deaktiver") : t("prislister.activate", "Aktiver")}
                  className="text-slate-400 hover:text-slate-700 p-1 opacity-0 group-hover:opacity-100"
                >
                  <Power size={14} />
                </button>
                <button
                  data-testid={`button-edit-list-${l.id}`}
                  onClick={() => setEditingList(l)}
                  title={t("prislister.edit", "Rediger")}
                  className="text-slate-400 hover:text-slate-700 p-1 opacity-0 group-hover:opacity-100"
                >
                  <Pencil size={14} />
                </button>
                <button
                  data-testid={`button-delete-list-${l.id}`}
                  onClick={() => void onDeleteList(l)}
                  title={t("prislister.delete", "Slett")}
                  className="text-red-500 hover:text-red-700 p-1 opacity-0 group-hover:opacity-100"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {lists.length === 0 && !listsQ.isLoading && (
              <div className="text-xs text-slate-400 text-center py-4">{t("adminPages.prislister.noLists")}</div>
            )}
          </div>
        </Card>

        <Card title={t("adminPages.prislister.detailsTitle")} subtitle={selectedId ? t("adminPages.prislister.linesAssignSubtitle") : t("adminPages.prislister.selectListSubtitle")} className="col-span-7">
          {!selectedId ? (
            <div className="text-sm text-slate-400 text-center py-8">{t("adminPages.prislister.selectHint")}</div>
          ) : (
            <>
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("adminPages.prislister.productLines")}</div>
                  <button
                    data-testid="button-open-csv-import"
                    onClick={() => setCsvOpen(true)}
                    className="text-xs flex items-center gap-1 text-blue-700 hover:text-blue-900"
                  >
                    <Upload size={12} /> {t("prislister.csv.openBtn", "Importer CSV")}
                  </button>
                </div>
                {/* Task #1957 — fane: produkt vs pakke. */}
                <div className="flex gap-1 mb-2">
                  <button
                    type="button"
                    data-testid="tab-item-kind-product"
                    onClick={() => setItemKind("product")}
                    className={`text-xs px-3 py-1 rounded-t border-b-2 ${itemKind === "product" ? "border-blue-600 text-blue-700 font-medium" : "border-transparent text-slate-500 hover:text-slate-700"}`}
                  >
                    {t("prislister.tab.product", "Produkt")}
                  </button>
                  <button
                    type="button"
                    data-testid="tab-item-kind-bundle"
                    onClick={() => setItemKind("bundle")}
                    className={`text-xs px-3 py-1 rounded-t border-b-2 ${itemKind === "bundle" ? "border-blue-600 text-blue-700 font-medium" : "border-transparent text-slate-500 hover:text-slate-700"}`}
                  >
                    {t("prislister.tab.bundle", "Pakke")}
                  </button>
                </div>
                {itemKind === "bundle" ? (
                  <div className="grid grid-cols-12 gap-2 mb-2">
                    <select
                      data-testid="select-bundle"
                      value={newBundleId}
                      onChange={(e) => setNewBundleId(e.target.value)}
                      className="col-span-6 px-2 py-1 border border-slate-200 rounded text-xs"
                    >
                      <option value="">{bundlesQ.isLoading ? t("common.loading", "Laster…") : t("prislister.bundle.pickPlaceholder", "Velg pakke…")}</option>
                      {activeBundles.map((b) => (
                        <option key={b.id} value={b.id} data-testid={`option-bundle-${b.id}`}>
                          {b.name} · {b.bundleSku}
                        </option>
                      ))}
                    </select>
                    <input
                      data-testid="input-bundle-min-qty"
                      type="number"
                      min="1"
                      placeholder="Min"
                      value={newItemMinQty}
                      onChange={(e) => setNewItemMinQty(e.target.value)}
                      className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs"
                    />
                    <input
                      data-testid="input-bundle-price"
                      placeholder={t("adminPages.prislister.colPriceExVat")}
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      className="col-span-3 px-2 py-1 border border-slate-200 rounded text-xs"
                    />
                    <button
                      data-testid="button-add-bundle-item"
                      onClick={onAddItem}
                      disabled={createItem.isPending}
                      className="col-span-1 text-xs bg-blue-600 text-white rounded disabled:opacity-50"
                    >
                      {t("adminPages.prislister.addItemBtn")}
                    </button>
                    {activeBundles.length === 0 && !bundlesQ.isLoading && (
                      <div className="col-span-12 text-[11px] text-slate-500">
                        {t("prislister.bundle.noneActive", "Ingen aktive pakker funnet. Opprett en pakke under Lager → Pakker først.")}
                      </div>
                    )}
                  </div>
                ) : (
                <div className="grid grid-cols-12 gap-2 mb-2">
                  <input data-testid="input-item-name" placeholder={t("adminPages.prislister.productNamePlaceholder")} value={newItemName} onChange={(e) => setNewItemName(e.target.value)} className="col-span-3 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <div className="col-span-3 relative">
                    <input
                      data-testid="input-item-slug"
                      placeholder="slug (søk produkt…)"
                      value={newItemSlug || productQuery}
                      onChange={(e) => {
                        setNewItemSlug("");
                        setProductQuery(e.target.value);
                        setShowSuggestions(true);
                        if (itemFieldError?.field === "productSlug") setItemFieldError(null);
                      }}
                      onFocus={() => setShowSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                      aria-invalid={itemFieldError?.field === "productSlug" || undefined}
                      className={`w-full px-2 py-1 border rounded text-xs ${itemFieldError?.field === "productSlug" ? "border-red-500 bg-red-50" : "border-slate-200"}`}
                    />
                    {showSuggestions && productSuggestions.length > 0 && (
                      <div data-testid="dropdown-product-suggestions" className="absolute top-full left-0 right-0 z-10 mt-0.5 bg-white border border-slate-200 rounded shadow-lg max-h-40 overflow-y-auto">
                        {productSuggestions.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            data-testid={`suggestion-product-${p.id}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => onPickSuggestion(p)}
                            className="w-full text-left px-2 py-1 text-xs hover:bg-slate-50 border-b border-slate-50 last:border-b-0"
                          >
                            <div className="font-medium text-slate-800">{p.name}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{p.slug}{p.sku ? ` · ${p.sku}` : ""}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <input
                    data-testid="input-item-sku"
                    placeholder="SKU"
                    value={newItemSku}
                    onChange={(e) => {
                      setNewItemSku(e.target.value);
                      if (itemFieldError?.field === "sku") setItemFieldError(null);
                    }}
                    aria-invalid={itemFieldError?.field === "sku" || undefined}
                    className={`col-span-2 px-2 py-1 border rounded text-xs ${itemFieldError?.field === "sku" ? "border-red-500 bg-red-50" : "border-slate-200"}`}
                  />
                  <input data-testid="input-item-price" placeholder={t("adminPages.prislister.colPriceExVat")} value={newItemPrice} onChange={(e) => setNewItemPrice(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-min-qty" type="number" min="1" placeholder="min antall" value={newItemMinQty} onChange={(e) => setNewItemMinQty(e.target.value)} className="col-span-1 px-2 py-1 border border-slate-200 rounded text-xs" title="Minimumsantall — pris gjelder bare hvis kunden bestiller minst dette" />
                  <button data-testid="button-add-item" onClick={onAddItem} disabled={createItem.isPending} className="col-span-1 text-xs bg-blue-600 text-white rounded disabled:opacity-50">{t("adminPages.prislister.addItemBtn")}</button>
                </div>
                )}
                {itemFieldError && (
                  <div
                    data-testid={`error-item-${itemFieldError.field === "sku" ? "sku" : "slug"}`}
                    role="alert"
                    className="mb-2 text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1"
                  >
                    {itemFieldError.message}
                  </div>
                )}
                <table className="w-full text-xs">
                  <thead className="text-[10px] text-slate-500 border-b border-slate-100">
                    <tr><th className="text-left py-1">{t("adminPages.prislister.colProduct")}</th><th className="text-left">{t("adminPages.prislister.colSlug")}</th><th className="text-left">{t("adminPages.prislister.colSku")}</th><th className="text-right">Min</th><th className="text-right">{t("adminPages.prislister.colPriceExVat")}</th><th></th></tr>
                  </thead>
                  <tbody>
                    {items.map((it) => {
                      const isBundle = !!it.sku && bundleSkuSet.has(it.sku);
                      const isEditing = editingItemId === it.id;
                      if (isEditing) {
                        return (
                          <tr key={it.id} className="border-b border-slate-50 bg-blue-50/40" data-testid={`row-item-${it.id}`}>
                            <td className="py-1">
                              {isBundle && (
                                <span
                                  data-testid={`badge-bundle-${it.id}`}
                                  className="inline-block mr-1 text-[9px] uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded align-middle"
                                >
                                  {t("prislister.bundle.badge", "Pakke")}
                                </span>
                              )}
                              {isBundle ? (
                                <span className="text-slate-700">{it.productName}</span>
                              ) : (
                                <input
                                  data-testid={`input-edit-item-name-${it.id}`}
                                  value={editItemName}
                                  onChange={(e) => setEditItemName(e.target.value)}
                                  className="w-full px-1.5 py-0.5 border border-slate-300 rounded text-xs"
                                />
                              )}
                            </td>
                            <td className="font-mono text-slate-500">{it.productSlug ?? "—"}</td>
                            <td className="font-mono text-slate-500">{it.sku ?? "—"}</td>
                            <td className="text-right">
                              <input
                                data-testid={`input-edit-item-min-qty-${it.id}`}
                                type="number"
                                min="1"
                                value={editItemMinQty}
                                onChange={(e) => setEditItemMinQty(e.target.value)}
                                className="w-14 px-1.5 py-0.5 border border-slate-300 rounded text-xs text-right font-mono"
                              />
                            </td>
                            <td className="text-right">
                              <input
                                data-testid={`input-edit-item-price-${it.id}`}
                                value={editItemPrice}
                                onChange={(e) => setEditItemPrice(e.target.value)}
                                className="w-20 px-1.5 py-0.5 border border-slate-300 rounded text-xs text-right font-mono"
                              />
                            </td>
                            <td className="text-right whitespace-nowrap">
                              <button
                                data-testid={`button-save-edit-item-${it.id}`}
                                onClick={() => void saveEditItem()}
                                disabled={updateItem.isPending}
                                title={t("common.save", "Lagre")}
                                className="text-green-700 hover:text-green-900 p-1 disabled:opacity-50"
                              >
                                <Check size={14} />
                              </button>
                              <button
                                data-testid={`button-cancel-edit-item-${it.id}`}
                                onClick={cancelEditItem}
                                title={t("common.cancel", "Avbryt")}
                                className="text-slate-500 hover:text-slate-800 p-1"
                              >
                                <X size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      }
                      return (
                      <tr key={it.id} className="group border-b border-slate-50" data-testid={`row-item-${it.id}`}>
                        <td className="py-1">
                          {isBundle && (
                            <span
                              data-testid={`badge-bundle-${it.id}`}
                              className="inline-block mr-1 text-[9px] uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded align-middle"
                            >
                              {t("prislister.bundle.badge", "Pakke")}
                            </span>
                          )}
                          {it.productName}
                        </td>
                        <td className="font-mono text-slate-500">{it.productSlug ?? "—"}</td>
                        <td className="font-mono text-slate-500">{it.sku ?? "—"}</td>
                        <td className="text-right font-mono text-slate-600" data-testid={`text-min-qty-${it.id}`}>{it.minQty ?? 1}</td>
                        <td className="text-right font-mono">{formatCurrency(it.unitPriceExVat, lists.find((l) => l.id === selectedId)?.currency ?? "NOK")}</td>
                        <td className="text-right whitespace-nowrap">
                          <button
                            data-testid={`button-edit-item-${it.id}`}
                            onClick={() => startEditItem(it)}
                            title={t("prislister.edit", "Rediger")}
                            className="text-slate-400 hover:text-slate-700 p-1 opacity-0 group-hover:opacity-100"
                          >
                            <Pencil size={12} />
                          </button>
                          <button data-testid={`button-delete-item-${it.id}`} onClick={() => void onDeleteItem(it.id)} className="text-red-600 text-[11px] ml-1">{t("adminPages.prislister.delete")}</button>
                        </td>
                      </tr>
                      );
                    })}
                    {items.length === 0 && <tr><td colSpan={6} className="text-center py-3 text-slate-400">{t("adminPages.prislister.noItems")}</td></tr>}
                  </tbody>
                </table>
              </div>

              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("adminPages.prislister.assignments")}</div>

                <div className="flex gap-3 mb-2 text-xs">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={assignMode === "customer"} onChange={() => setAssignMode("customer")} data-testid="radio-assign-customer" />
                    <span>{t("prislister.assign.viaCustomer", "Via kunde (søk)")}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={assignMode === "org"} onChange={() => setAssignMode("org")} data-testid="radio-assign-org" />
                    <span>{t("prislister.assign.viaOrg", "Via org.nr")}</span>
                  </label>
                </div>

                <div className="grid grid-cols-12 gap-2 mb-2 relative">
                  {assignMode === "customer" ? (
                    <div className="col-span-10 relative">
                      {assignCustomer ? (
                        <div className="flex items-center justify-between border border-slate-300 rounded px-2 py-1.5 text-xs bg-slate-50">
                          <div>
                            <span className="font-medium">{assignCustomer.companyName ?? (`${assignCustomer.firstName ?? ""} ${assignCustomer.lastName ?? ""}`.trim() || "—")}</span>
                            <span className="text-slate-500"> · {assignCustomer.phone ?? "—"} · {assignCustomer.email ?? "—"}</span>
                          </div>
                          <button data-testid="button-clear-customer" onClick={() => { setAssignCustomer(null); setCustomerSearch(""); }} className="text-slate-400 hover:text-slate-700">
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <input
                            data-testid="input-customer-autosuggest"
                            placeholder={t("prislister.assign.searchPlaceholder", "Skriv navn, e-post, telefon eller firma…")}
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
                                  <div className="font-medium">{c.companyName ?? (`${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || "—")}</div>
                                  <div className="text-slate-500">{c.phone ?? "—"} · {c.email ?? "—"} {c.orgNumber ? `· ${c.orgNumber}` : ""}</div>
                                </button>
                              ))}
                            </div>
                          )}
                          {debouncedSearch.trim().length >= 2 && !customerSuggestQ.isLoading && customerSuggestions.length === 0 && (
                            <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-slate-200 rounded shadow text-xs px-2 py-2 text-slate-500">
                              {t("prislister.assign.noResults", "Ingen treff")}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <input
                      data-testid="input-assign-org"
                      placeholder={t("adminPages.prislister.orgNrPlaceholder")}
                      value={newAssignOrg}
                      onChange={(e) => setNewAssignOrg(e.target.value.replace(/\D/g, "").slice(0, 9))}
                      className="col-span-10 px-2 py-1.5 border border-slate-200 rounded text-xs font-mono"
                    />
                  )}
                  <button
                    data-testid="button-add-assignment"
                    onClick={onAddAssignment}
                    disabled={createAssignment.isPending}
                    className="col-span-2 text-xs bg-blue-600 text-white rounded disabled:opacity-50"
                  >
                    {t("adminPages.prislister.assignBtn")}
                  </button>
                </div>

                <table className="w-full text-xs">
                  <thead className="text-[10px] text-slate-500 border-b border-slate-100">
                    <tr><th className="text-left py-1">{t("adminPages.prislister.colCustomer")}</th><th className="text-left">{t("adminPages.prislister.colOrgNr")}</th><th></th></tr>
                  </thead>
                  <tbody>
                    {assignments.map((a) => (
                      <tr key={a.id} className="border-b border-slate-50" data-testid={`row-assign-${a.id}`}>
                        <td className="py-1">{a.companyName ?? a.customerName ?? a.customerId ?? "—"}</td>
                        <td className="font-mono">{a.orgNumber ?? "—"}</td>
                        <td className="text-right"><button data-testid={`button-delete-assign-${a.id}`} onClick={() => void onDeleteAssignment(a.id)} className="text-red-600 text-[11px]">{t("adminPages.prislister.removeBtn")}</button></td>
                      </tr>
                    ))}
                    {assignments.length === 0 && <tr><td colSpan={3} className="text-center py-3 text-slate-400">{t("adminPages.prislister.noAssignments")}</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>

      {editingList && (
        <EditDrawer
          list={editingList}
          onChange={(l) => setEditingList(l)}
          onClose={() => setEditingList(null)}
          onSave={onSaveEdit}
          onDelete={() => void onDeleteList(editingList)}
          isSaving={updateList.isPending}
        />
      )}

      {csvOpen && selectedId && (
        <CsvImportModal
          priceListId={selectedId}
          onClose={() => setCsvOpen(false)}
        />
      )}
    </NerveShell>
  );
}

function EditDrawer({
  list, onChange, onClose, onSave, onDelete, isSaving,
}: {
  list: PriceListRow;
  onChange: (l: PriceListRow) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
  isSaving: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-40 bg-black/30 flex items-center justify-center p-4" onClick={onClose} data-testid="overlay-edit-list">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <div className="font-medium text-slate-800">{t("prislister.edit", "Rediger")} — {list.name}</div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-500">{t("prislister.edit.name", "Navn")}</label>
            <input
              data-testid="input-edit-name"
              value={list.name}
              onChange={(e) => onChange({ ...list, name: e.target.value })}
              className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-500">{t("prislister.edit.currency", "Valuta")}</label>
              <select
                data-testid="select-edit-currency"
                value={list.currency}
                onChange={(e) => onChange({ ...list, currency: e.target.value })}
                className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm"
              >
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-500">{t("prislister.edit.type", "Kunde-type")}</label>
              <select
                data-testid="select-edit-type"
                value={list.customerType}
                onChange={(e) => onChange({ ...list, customerType: e.target.value })}
                className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm"
              >
                <option value="b2b">B2B</option>
                <option value="b2c">B2C</option>
                <option value="wholesale">Wholesale</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="checkbox-edit-active"
              checked={list.isActive}
              onChange={(e) => onChange({ ...list, isActive: e.target.checked })}
            />
            <span>{t("prislister.edit.active", "Aktiv")}</span>
          </label>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <button data-testid="button-edit-delete" onClick={onDelete} className="text-xs text-red-600 hover:text-red-800 flex items-center gap-1">
            <Trash2 size={12} /> {t("prislister.edit.deletePermanent", "Slett permanent")}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="text-sm px-3 py-1.5 border border-slate-200 rounded">{t("common.cancel", "Avbryt")}</button>
            <button data-testid="button-edit-save" onClick={onSave} disabled={isSaving} className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded disabled:opacity-50">{t("common.save", "Lagre")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CsvImportModal({ priceListId, onClose }: { priceListId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<{ rows: CsvRow[]; errors: string[] } | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [dryRun, setDryRun] = useState<PriceListBulkResult | null>(null);
  const bulkM = useBulkImportPriceListItems();
  // Task #1961 — gjenkjenne pakke-linjer i CSV-import (samme oppslag som
  // tabellen bruker) slik at admin ser hvilke importerte linjer som vil
  // treffe en pakke server-side via `bundleSku`.
  const bundlesQ = useBundlesForPriceList();
  const bundleSkuSet = new Set((bundlesQ.data?.bundles ?? []).map((b) => b.bundleSku));

  const handleFile = async (file: File) => {
    setFileName(file.name);
    const text = await file.text();
    const result = parseCsv(text);
    setParsed(result);
    setDryRun(null);
    if (result.errors.length === 0 && result.rows.length > 0) {
      try {
        const r = await bulkM.mutateAsync({
          priceListId,
          items: result.rows.map((r) => ({ productName: r.productName, productSlug: r.productSlug, sku: r.sku, unitPriceExVat: r.unitPriceExVatOre, minQty: r.minQty })),
          dryRun: true,
        });
        setDryRun(r);
      } catch (err) {
        toast({ title: t("prislister.csv.dryRunFailed", "Forhåndsvisning feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
      }
    }
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await handleFile(file);
  };

  const onConfirm = async () => {
    if (!parsed || parsed.errors.length > 0) return;
    try {
      const r = await bulkM.mutateAsync({
        priceListId,
        items: parsed.rows.map((r) => ({ productName: r.productName, productSlug: r.productSlug, sku: r.sku, unitPriceExVat: r.unitPriceExVatOre, minQty: r.minQty })),
        dryRun: false,
      });
      toast({ title: t("prislister.csv.imported", "Importert {{inserted}} linjer ({{skipped}} duplikater hoppet over)", { inserted: r.inserted, skipped: r.skipped }) });
      onClose();
    } catch (err) {
      toast({ title: t("prislister.csv.importFailed", "Import feilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/30 flex items-center justify-center p-4" onClick={onClose} data-testid="overlay-csv-import">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
          <div className="font-medium text-slate-800 flex items-center gap-2"><Upload size={16} /> {t("prislister.csv.title", "Importer prislinjer fra CSV")}</div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3">
          <div className="text-xs text-slate-600">
            {t("prislister.csv.headers", "Forventet header (komma- eller semikolon-separert):")}
            <code className="block mt-1 p-2 bg-slate-50 rounded font-mono">productName,productSlug,sku,unitPriceExVatOre,minQty</code>
            <p className="mt-1 text-slate-500">{t("prislister.csv.priceNote", "unitPriceExVatOre er i øre (49900 = 499 kr).")}</p>
            <p className="mt-1 text-slate-500">
              {t(
                "prislister.csv.bundleNote",
                "For å overstyre prisen på en pakke: skriv pakkens bundleSku i sku-kolonnen — linjen markeres som «Pakke» i forhåndsvisningen.",
              )}
            </p>
          </div>

          <div
            data-testid="dropzone-csv"
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            className={`border-2 border-dashed rounded p-6 text-center cursor-pointer ${dragOver ? "border-blue-400 bg-blue-50" : "border-slate-200 bg-slate-50"}`}
          >
            <Upload size={20} className="mx-auto text-slate-400 mb-2" />
            <div className="text-sm text-slate-700">
              {fileName ? fileName : t("prislister.csv.dropHint", "Slipp CSV-fil her, eller klikk for å velge")}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              data-testid="input-csv-file"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); }}
            />
          </div>

          {parsed && parsed.errors.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded p-3 text-xs text-red-800" data-testid="csv-errors">
              <div className="font-semibold mb-1">{t("prislister.csv.errors", "Feil i CSV:")}</div>
              <ul className="list-disc list-inside space-y-0.5">
                {parsed.errors.slice(0, 8).map((e, i) => <li key={i}>{e}</li>)}
                {parsed.errors.length > 8 && <li>… {parsed.errors.length - 8} flere</li>}
              </ul>
            </div>
          )}

          {parsed && parsed.errors.length === 0 && parsed.rows.length > 0 && (
            <div className="space-y-2">
              <div className="bg-blue-50 border border-blue-200 rounded p-3 text-xs text-blue-900" data-testid="csv-dryrun">
                {dryRun
                  ? t("prislister.csv.dryRunSummary", "{{inserted}} nye linjer · {{skipped}} duplikater hoppes over · totalt {{total}} parsed", { inserted: dryRun.inserted, skipped: dryRun.skipped, total: dryRun.total })
                  : t("prislister.csv.dryRunPending", "Beregner forhåndsvisning…")}
              </div>
              <div className="border border-slate-200 rounded max-h-60 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1">productName</th>
                      <th className="text-left px-2 py-1">slug</th>
                      <th className="text-left px-2 py-1">sku</th>
                      <th className="text-right px-2 py-1">øre</th>
                      <th className="text-right px-2 py-1">min</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 50).map((r, i) => {
                      const isBundle = !!r.sku && bundleSkuSet.has(r.sku);
                      return (
                      <tr key={i} className="border-b border-slate-50" data-testid={`csv-row-${i}`}>
                        <td className="px-2 py-1">
                          {isBundle && (
                            <span
                              data-testid={`csv-badge-bundle-${i}`}
                              className="inline-block mr-1 text-[9px] uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded align-middle"
                            >
                              {t("prislister.bundle.badge", "Pakke")}
                            </span>
                          )}
                          {r.productName}
                        </td>
                        <td className="px-2 py-1 font-mono text-slate-500">{r.productSlug ?? "—"}</td>
                        <td className="px-2 py-1 font-mono text-slate-500">{r.sku ?? "—"}</td>
                        <td className="px-2 py-1 text-right font-mono">{r.unitPriceExVatOre}</td>
                        <td className="px-2 py-1 text-right">{r.minQty}</td>
                      </tr>
                      );
                    })}
                    {parsed.rows.length > 50 && (
                      <tr><td colSpan={5} className="text-center py-2 text-slate-400 text-[11px]">… {parsed.rows.length - 50} flere</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-end gap-2 sticky bottom-0 bg-white">
          <button onClick={onClose} className="text-sm px-3 py-1.5 border border-slate-200 rounded">{t("common.cancel", "Avbryt")}</button>
          <button
            data-testid="button-confirm-csv-import"
            disabled={!parsed || parsed.errors.length > 0 || parsed.rows.length === 0 || bulkM.isPending}
            onClick={onConfirm}
            className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded disabled:opacity-50 flex items-center gap-1"
          >
            <Check size={14} /> {t("prislister.csv.confirm", "Importer")}
          </button>
        </div>
      </div>
    </div>
  );
}
