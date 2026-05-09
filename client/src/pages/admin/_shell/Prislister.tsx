// B2B-prislister (Task #451). Lar admin opprette navngitte prislister
// (per kunde-type/valuta), legge til produktlinjer (slug/sku + enhetspris)
// og knytte dem til kunder eller hele org.nr-er.

import { useEffect, useRef, useState, useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { formatCurrency } from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("prislister");

interface PriceList {
  id: string;
  name: string;
  currency: string;
  customerType: string;
  isActive: boolean;
  itemCount: number;
  assignmentCount: number;
}

interface PriceListItem {
  id: string;
  productSlug: string | null;
  sku: string | null;
  productName: string;
  unitPriceExVat: number;
  minQty: number;
}

interface Assignment {
  id: string;
  customerId: string | null;
  orgNumber: string | null;
  customerName: string | null;
  companyName: string | null;
}

export default function Prislister() {
  const { t } = useTranslation();
  const [lists, setLists] = useState<PriceList[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [items, setItems] = useState<PriceListItem[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [feedback, setFeedbackState] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setFeedback = useCallback((next: { kind: "ok" | "err"; msg: string } | null) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedbackState(next);
    if (next) {
      feedbackTimerRef.current = setTimeout(() => {
        setFeedbackState(null);
        feedbackTimerRef.current = null;
      }, 4000);
    }
  }, []);
  useEffect(() => () => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
  }, []);

  const selectedList = lists.find((l) => l.id === selectedId) ?? null;

  const [newListName, setNewListName] = useState("");
  const [newListType, setNewListType] = useState<"b2c" | "b2b">("b2b");
  const [newItemName, setNewItemName] = useState("");
  const [newItemSlug, setNewItemSlug] = useState("");
  const [newItemSku, setNewItemSku] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [newAssignOrg, setNewAssignOrg] = useState("");
  const [newAssignCustomer, setNewAssignCustomer] = useState("");

  const loadLists = async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/admin/sales/price-lists", { credentials: "include" });
      if (r.ok) {
        const j = await r.json();
        setLists(j.priceLists ?? []);
      }
    } finally { setLoading(false); }
  };

  const loadDetail = async (id: string) => {
    setSelectedId(id);
    const r = await fetch(`/api/admin/sales/price-lists/${id}`, { credentials: "include" });
    if (r.ok) {
      const j = await r.json();
      setItems(j.items ?? []);
      setAssignments(j.assignments ?? []);
    }
  };

  useEffect(() => { void loadLists(); }, []);

  const onCreate = async () => {
    if (!newListName.trim()) return;
    const r = await fetch("/api/admin/sales/price-lists", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newListName, currency: "NOK", customerType: newListType, isActive: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setFeedback({ kind: "ok", msg: "Prisliste opprettet" });
      setNewListName("");
      await loadLists();
      if (j.priceList?.id) await loadDetail(j.priceList.id);
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onAddItem = async () => {
    if (!selectedId || !newItemPrice.trim() || !newItemName.trim()) {
      setFeedback({ kind: "err", msg: t("prislister.feedbackProduktnavnOgPrisErPaakrevd", "Produktnavn og pris er påkrevd") });
      return;
    }
    const ore = Math.round(Number(newItemPrice) * 100);
    if (!Number.isFinite(ore) || ore < 0) {
      setFeedback({ kind: "err", msg: "Ugyldig pris" });
      return;
    }
    const r = await fetch(`/api/admin/sales/price-lists/${selectedId}/items`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productName: newItemName.trim(),
        productSlug: newItemSlug.trim() || null,
        sku: newItemSku.trim() || null,
        unitPriceExVat: ore,
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setNewItemName(""); setNewItemSlug(""); setNewItemSku(""); setNewItemPrice("");
      await loadDetail(selectedId);
      await loadLists();
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onDeleteItem = async (id: string) => {
    if (!selectedId) return;
    const r = await fetch(`/api/admin/sales/price-list-items/${id}`, { method: "DELETE", credentials: "include" });
    if (r.ok) {
      await loadDetail(selectedId);
      await loadLists();
    }
  };

  const onAddAssignment = async () => {
    if (!selectedId) return;
    const body: Record<string, string | null> = {};
    if (newAssignCustomer.trim()) body.customerId = newAssignCustomer.trim();
    if (newAssignOrg.trim()) body.orgNumber = newAssignOrg.trim();
    if (!body.customerId && !body.orgNumber) {
      setFeedback({ kind: "err", msg: "Oppgi enten kunde-ID eller org.nr" });
      return;
    }
    const r = await fetch(`/api/admin/sales/price-lists/${selectedId}/assignments`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setNewAssignCustomer(""); setNewAssignOrg("");
      await loadDetail(selectedId);
      await loadLists();
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onDeleteAssignment = async (id: string) => {
    if (!selectedId) return;
    const r = await fetch(`/api/admin/sales/price-list-assignments/${id}`, { method: "DELETE", credentials: "include" });
    if (r.ok) {
      await loadDetail(selectedId);
      await loadLists();
    }
  };

  return (
    <NerveShell activeHub="nettbutikk" sidebar={nav} title="Prislister (B2B)" subtitle="Egne priser per kunde eller org.nr (Task #451)">
      <div className="grid grid-cols-3 gap-3 mb-4">
        <KpiCard label={t("adminPages.prislister.kpiCount")} value={String(lists.length)} accent={accent} testId="kpi-list-count" />
        <KpiCard label={t("adminPages.prislister.kpiItems")} value={String(lists.reduce((s, l) => s + l.itemCount, 0))} accent={accent} testId="kpi-item-count" />
        <KpiCard label={t("adminPages.prislister.kpiAssignments")} value={String(lists.reduce((s, l) => s + l.assignmentCount, 0))} accent={accent} testId="kpi-assignment-count" />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("adminPages.prislister.listTitle")} subtitle={loading ? t("common.loading") : t("adminPages.prislister.subtitlePcs", { count: lists.length })} className="col-span-5">
          <div className="flex gap-2 mb-3">
            <input
              data-testid="input-new-list-name"
              placeholder={t("adminPages.prislister.newListPlaceholder")}
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded text-sm flex-1"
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
            <button data-testid="button-create-list" onClick={onCreate} className="text-sm bg-blue-600 text-white rounded px-3 py-1.5">{t("adminPages.prislister.newBtn")}</button>
          </div>
          <div className="space-y-1">
            {lists.map((l) => (
              <button
                key={l.id}
                data-testid={`row-list-${l.id}`}
                onClick={() => void loadDetail(l.id)}
                className={`w-full text-left text-sm px-3 py-2 rounded border ${selectedId === l.id ? "border-blue-400 bg-blue-50" : "border-slate-200 hover:bg-slate-50"}`}
              >
                <div className="font-medium text-slate-800">{l.name}</div>
                <div className="text-xs text-slate-500">
                  {l.customerType.toUpperCase()} · {l.currency} · {l.itemCount} linjer · {l.assignmentCount} tildelinger
                </div>
              </button>
            ))}
            {lists.length === 0 && !loading && <div className="text-xs text-slate-400 text-center py-4">{t("adminPages.prislister.noLists")}</div>}
          </div>
        </Card>

        <Card title={t("adminPages.prislister.detailsTitle")} subtitle={selectedId ? t("adminPages.prislister.linesAssignSubtitle") : t("adminPages.prislister.selectListSubtitle")} className="col-span-7">
          {!selectedId ? (
            <div className="text-sm text-slate-400 text-center py-8">{t("adminPages.prislister.selectHint")}</div>
          ) : (
            <>
              <div className="mb-4">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("adminPages.prislister.productLines")}</div>
                <div className="grid grid-cols-12 gap-2 mb-2">
                  <input data-testid="input-item-name" placeholder={t("adminPages.prislister.productNamePlaceholder")} value={newItemName} onChange={(e) => setNewItemName(e.target.value)} className="col-span-4 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-slug" placeholder="slug" value={newItemSlug} onChange={(e) => setNewItemSlug(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-sku" placeholder="SKU" value={newItemSku} onChange={(e) => setNewItemSku(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-item-price" placeholder={t("adminPages.prislister.colPriceExVat")} value={newItemPrice} onChange={(e) => setNewItemPrice(e.target.value)} className="col-span-2 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <button data-testid="button-add-item" onClick={onAddItem} className="col-span-2 text-xs bg-blue-600 text-white rounded">{t("adminPages.prislister.addItemBtn")}</button>
                </div>
                <table className="w-full text-xs">
                  <thead className="text-[10px] text-slate-500 border-b border-slate-100">
                    <tr><th className="text-left py-1">{t("adminPages.prislister.colProduct")}</th><th className="text-left">{t("adminPages.prislister.colSlug")}</th><th className="text-left">{t("adminPages.prislister.colSku")}</th><th className="text-right">{t("adminPages.prislister.colPriceExVat")}</th><th></th></tr>
                  </thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.id} className="border-b border-slate-50" data-testid={`row-item-${it.id}`}>
                        <td className="py-1">{it.productName}</td>
                        <td className="font-mono text-slate-500">{it.productSlug ?? "—"}</td>
                        <td className="font-mono text-slate-500">{it.sku ?? "—"}</td>
                        <td className="text-right font-mono">{formatCurrency(it.unitPriceExVat, selectedList?.currency ?? "NOK")}</td>
                        <td className="text-right"><button data-testid={`button-delete-item-${it.id}`} onClick={() => void onDeleteItem(it.id)} className="text-red-600 text-[11px]">{t("adminPages.prislister.delete")}</button></td>
                      </tr>
                    ))}
                    {items.length === 0 && <tr><td colSpan={5} className="text-center py-3 text-slate-400">{t("adminPages.prislister.noItems")}</td></tr>}
                  </tbody>
                </table>
              </div>

              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("adminPages.prislister.assignments")}</div>
                <div className="grid grid-cols-12 gap-2 mb-2">
                  <input data-testid="input-assign-customer" placeholder={t("adminPages.prislister.customerIdPlaceholder")} value={newAssignCustomer} onChange={(e) => setNewAssignCustomer(e.target.value)} className="col-span-5 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <input data-testid="input-assign-org" placeholder={t("adminPages.prislister.orgNrPlaceholder")} value={newAssignOrg} onChange={(e) => setNewAssignOrg(e.target.value)} className="col-span-5 px-2 py-1 border border-slate-200 rounded text-xs" />
                  <button data-testid="button-add-assignment" onClick={onAddAssignment} className="col-span-2 text-xs bg-blue-600 text-white rounded">{t("adminPages.prislister.assignBtn")}</button>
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

      {feedback && (
        <div className={`mt-3 text-xs ${feedback.kind === "ok" ? "text-green-700" : "text-red-700"}`} data-testid={`text-feedback-${feedback.kind}`}>{feedback.msg}</div>
      )}
    </NerveShell>
  );
}
