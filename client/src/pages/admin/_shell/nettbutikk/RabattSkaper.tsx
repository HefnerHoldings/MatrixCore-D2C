import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEscClose, ACCENTS } from "../shared/_shell";
import { useFronts, useProducts, useProductCategories, type DiscountCodeRow } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;

// Task #1966 — Avanserte typer (R-4) er tilgjengelige via SkaperState
// (full backend-støtte), men eksponeres pr. nå primært gjennom
// batch-generering / eksplisitt API. UI-vrideren her holder seg til
// de tre grunntypene for at det ikke skal være risiko for halv-utfylte
// avanserte rader fra denne dialogen.
const typer: Array<{ id: SkaperState["discountType"]; label: string }> = [
  { id: "percentage",    label: "% rabatt" },
  { id: "fixed_amount",  label: "kr av" },
  { id: "free_shipping", label: "Frakt gratis" },
];

const KANALER = [
  { id: "nettsted", label: "Nettsted" },
  { id: "klarna",   label: "Klarna" },
  { id: "vipps",    label: "Vipps" },
];

const MALGRUPPER = ["Nye kunder", "VIP-kunder", "Vinn-tilbake", "Alle"];

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-4">
          <div className="h-6 w-48 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

interface SkaperState {
  code: string;
  description: string;
  discountType: "percentage" | "fixed_amount" | "free_shipping" | "tiered" | "bxgy" | "bundle_fixed";
  discountValue: string;
  minOrderValue: string;
  maxUses: string;
  maxUsesPerCustomer: string;
  startsAt: string;
  expiresAt: string;
  audience: string;
  isActive: boolean;
  stackable: boolean;
  channels: Set<string>;
  frontId: string;
  scope: "all" | "products" | "categories";
  scopeIds: Set<string>;
  // Task #1965 — Promotion-paraply (R-3).
  triggerKind: "code" | "auto";
  appliesTo: "all" | "subscription" | "one_time";
  priority: string;
  stackWith: Set<string>;
  audFirstOrderOnly: boolean;
  audHasActiveSubscription: "any" | "yes" | "no";
  audMinOrderCount: string;
  audGeoCountry: string;
  audCustomerTags: string;
  audRfmTier: string;
}

const buildInitial = (record?: DiscountCodeRow): SkaperState => ({
  code: record?.code ?? "",
  description: record?.description ?? "",
  discountType: record?.discountType ?? "percentage",
  discountValue: record ? String(record.discountValue) : "",
  minOrderValue: record?.minOrderValue != null ? String(record.minOrderValue) : "",
  maxUses: record?.maxUses != null ? String(record.maxUses) : "",
  maxUsesPerCustomer: record?.maxUsesPerCustomer != null ? String(record.maxUsesPerCustomer) : "1",
  startsAt: record?.startsAt ? record.startsAt.slice(0, 10) : "",
  expiresAt: record?.expiresAt ? record.expiresAt.slice(0, 10) : "",
  audience: record?.audience ?? "Alle",
  isActive: record?.isActive ?? true,
  stackable: record?.stackable ?? false,
  channels: new Set(record?.channels ?? ["nettsted"]),
  frontId: record?.frontId ?? "",
  scope: record?.scope ?? "all",
  scopeIds: new Set(record?.scopeIds ?? []),
  triggerKind: (record?.triggerKind as "code" | "auto") ?? "code",
  appliesTo: (record?.appliesTo as SkaperState["appliesTo"]) ?? "all",
  priority: record?.priority != null ? String(record.priority) : "0",
  stackWith: new Set(record?.stackWith ?? []),
  audFirstOrderOnly: record?.audienceRules?.firstOrderOnly === true,
  audHasActiveSubscription:
    record?.audienceRules?.hasActiveSubscription === true
      ? "yes"
      : record?.audienceRules?.hasActiveSubscription === false
        ? "no"
        : "any",
  audMinOrderCount: record?.audienceRules?.minOrderCount != null
    ? String(record.audienceRules.minOrderCount)
    : "",
  audGeoCountry: (record?.audienceRules?.geoCountry ?? []).join(", "),
  audCustomerTags: (record?.audienceRules?.customerTags ?? []).join(", "),
  audRfmTier: (record?.audienceRules?.rfmTier ?? []).join(", "),
});

function generateCode(): string {
  const a = ["VELKOMST", "SOMMER", "VINTER", "VIP", "TAKK", "BONUS", "NY"];
  const n = Math.floor(Math.random() * 90 + 10);
  return `${a[Math.floor(Math.random() * a.length)]}${n}`;
}

function buildPayload(s: SkaperState) {
  return {
    // Task #1965 — Auto-promotions: server genererer en sentinel-kode.
    // Send `undefined` slik at Zod-validatoren bare krever code for
    // 'code'-trigger.
    code: s.triggerKind === "auto" && !s.code.trim()
      ? undefined
      : s.code.trim().toUpperCase(),
    description: s.description.trim() || null,
    discountType: s.discountType,
    discountValue: Number(s.discountValue || 0),
    minOrderValue: s.minOrderValue ? Number(s.minOrderValue) : null,
    maxUses: s.maxUses ? Number(s.maxUses) : null,
    maxUsesPerCustomer: s.maxUsesPerCustomer ? Number(s.maxUsesPerCustomer) : 1,
    startsAt: s.startsAt || null,
    expiresAt: s.expiresAt || null,
    isActive: s.isActive,
    stackable: s.stackable,
    channels: Array.from(s.channels),
    audience: s.audience || null,
    frontId: s.frontId || null,
    scope: s.scope,
    scopeIds: Array.from(s.scopeIds),
    triggerKind: s.triggerKind,
    appliesTo: s.appliesTo,
    priority: s.priority ? Number(s.priority) : 0,
    stackWith: Array.from(s.stackWith),
    audienceRules: buildAudienceRules(s),
  };
}

function splitCsv(input: string): string[] {
  return input
    .split(/[,;\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function buildAudienceRules(s: SkaperState) {
  const rules: Record<string, unknown> = {};
  if (s.audFirstOrderOnly) rules.firstOrderOnly = true;
  if (s.audHasActiveSubscription === "yes") rules.hasActiveSubscription = true;
  if (s.audHasActiveSubscription === "no") rules.hasActiveSubscription = false;
  if (s.audMinOrderCount && Number(s.audMinOrderCount) > 0) {
    rules.minOrderCount = Number(s.audMinOrderCount);
  }
  const countries = splitCsv(s.audGeoCountry).map((c) => c.toUpperCase());
  if (countries.length > 0) rules.geoCountry = countries;
  const tags = splitCsv(s.audCustomerTags);
  if (tags.length > 0) rules.customerTags = tags;
  // Task #1965 — RFM holdes som-skrevet; resolveren normaliserer både
  // sider case-insensitivt så admin slipper å huske eksakt format.
  const rfm = splitCsv(s.audRfmTier);
  if (rfm.length > 0) rules.rfmTier = rfm;
  return rules;
}

export function RabattSkaperOverlay({
  onClose,
  record,
  onSaved,
}: {
  onClose: () => void;
  record?: DiscountCodeRow;
  onSaved?: (saved: DiscountCodeRow) => void;
}) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const queryClient = useQueryClient();
  const [state, setState] = useState<SkaperState>(() => buildInitial(record));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const isEdit = Boolean(record);
  const frontsQ = useFronts();
  const fronts = frontsQ.data ?? [];
  // Last produkter/kategorier KUN når aktuelt scope er valgt — sparer
  // unødvendige queries når koden gjelder hele katalogen.
  const productsQ = useProducts({ limit: 500 });
  const categoriesQ = useProductCategories();
  const products = productsQ.data ?? [];
  const categories = categoriesQ.data?.categories ?? [];
  const [scopeSearch, setScopeSearch] = useState("");

  const update = <K extends keyof SkaperState>(key: K, value: SkaperState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const toggleChannel = (id: string) => {
    setState((prev) => {
      const next = new Set(prev.channels);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, channels: next };
    });
  };

  const toggleScopeId = (id: string) => {
    setState((prev) => {
      const next = new Set(prev.scopeIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, scopeIds: next };
    });
  };

  const filteredScopeOptions = useMemo(() => {
    const q = scopeSearch.trim().toLowerCase();
    if (state.scope === "products") {
      return products
        .filter((p) => !q || p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, label: p.name, sub: p.slug }));
    }
    if (state.scope === "categories") {
      return categories
        .filter((c) => !q || c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q))
        .map((c) => ({ id: c.id, label: c.name, sub: `${c.slug} · ${c.productCount} produkter` }));
    }
    return [];
  }, [state.scope, products, categories, scopeSearch]);

  // Task #793 — RabattSkaper bruker `/api/admin/discount-codes` (legacy
  // `discount_codes`-tabell) og IKKE den nyere `/api/admin/discounts`
  // (`discount_definitions`). Begrunnelse: discount_codes er den kanoniske
  // tabellen for kupongkoder med unik `code`-constraint, audit-logging via
  // `logAudit`, og role/section-permissions (`requireSection("salg")` +
  // `requireEditPermission`/`requireDeletePermission`) som vi vil beholde
  // for kasse-integrasjonen. discount_definitions er en parallell, mer
  // multi-tenant orientert modell som per nå kun brukes av admin-CRUD og
  // ikke er koblet inn i checkout-flyten.
  const saveMutation = useMutation({
    mutationFn: async (payload: ReturnType<typeof buildPayload>) => {
      const url = isEdit ? `/api/admin/discount-codes/${record!.id}` : "/api/admin/discount-codes";
      const method = isEdit ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Kunne ikke lagre rabatt-kode");
      }
      return data as DiscountCodeRow;
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      onSaved?.(saved);
      onClose();
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const handleSubmit = () => {
    setErrorMsg(null);
    // Task #1965 — Auto-promotions trenger ikke at admin skriver inn
    // en kode; serveren genererer en sentinel `_AUTO_<id>` som ikke
    // kan tastes inn i checkout. For code-trigger er feltet fortsatt
    // påkrevd.
    if (state.triggerKind !== "auto" && !state.code.trim()) {
      setErrorMsg("Kode er påkrevd");
      return;
    }
    if (state.discountType !== "free_shipping" && !state.discountValue) {
      setErrorMsg("Verdi er påkrevd");
      return;
    }
    saveMutation.mutate(buildPayload(state));
  };

  const previewDiscount = () => {
    const v = Number(state.discountValue || 0);
    const orderTotal = 690;
    if (state.discountType === "percentage") return Math.round(orderTotal * (v / 100));
    if (state.discountType === "fixed_amount") return v;
    return 49;
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-rabattskaper">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-rabattskaper" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200 pointer-events-auto" data-testid="modal-rabattskaper">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{isEdit ? "Rediger rabattkode" : "Ny rabattkode"}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{"Sett opp en kupong-kode med regler og forhåndsvisning"}</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
            {errorMsg && (
              <div className="text-[12px] px-3 py-2 border border-rose-200 bg-rose-50 text-rose-700 rounded" data-testid="text-skaper-error">{errorMsg}</div>
            )}

            {state.triggerKind === "auto" ? (
              <div className="border border-blue-200 bg-blue-50/40 rounded-md px-3 py-2 text-[12px] text-blue-800" data-testid="text-auto-no-code">
                {t("rabatt.autoNoCodeHint")}
              </div>
            ) : (
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kode</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={state.code}
                    onChange={(e) => update("code", e.target.value.toUpperCase())}
                    placeholder="VELKOMST20"
                    className="flex-1 text-sm font-mono border border-slate-200 rounded-md px-3 py-2 uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    data-testid="input-kode"
                  />
                  <button
                    type="button"
                    onClick={() => update("code", generateCode())}
                    className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50"
                    data-testid="btn-generer-kode"
                  >Generer ↻</button>
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Beskrivelse</label>
              <input
                type="text"
                value={state.description}
                onChange={(e) => update("description", e.target.value)}
                placeholder="Intern notat (valgfritt)"
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                data-testid="input-beskrivelse"
              />
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Type</label>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {typer.map((t) => {
                  const active = state.discountType === t.id;
                  return (
                    <label
                      key={t.id}
                      onClick={() => update("discountType", t.id)}
                      className={`flex items-center gap-2 border rounded-md px-3 py-2 cursor-pointer text-[12px] transition-colors ${active ? "border-blue-500 bg-blue-50 text-blue-900" : "border-slate-200 hover:bg-slate-50"}`}
                      data-testid={`radio-type-${t.id}`}
                    >
                      <span className={`w-3 h-3 rounded-full border ${active ? "bg-blue-600 border-blue-600" : "border-slate-300"}`} />
                      {t.label}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">
                  {state.discountType === "percentage" ? "Verdi (%)" : state.discountType === "fixed_amount" ? "Verdi (kr)" : "—"}
                </label>
                <input
                  type="number"
                  min={0}
                  value={state.discountValue}
                  onChange={(e) => update("discountValue", e.target.value)}
                  disabled={state.discountType === "free_shipping"}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums disabled:bg-slate-50 disabled:text-slate-400"
                  data-testid="input-verdi"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">{"Min kjøp (kr)"}</label>
                <input
                  type="number"
                  min={0}
                  value={state.minOrderValue}
                  onChange={(e) => update("minOrderValue", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums"
                  data-testid="input-min-kjop"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Maks bruk total</label>
                <input
                  type="number"
                  min={1}
                  value={state.maxUses}
                  onChange={(e) => update("maxUses", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums"
                  data-testid="input-maks-total"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Maks per kunde</label>
                <input
                  type="number"
                  min={1}
                  value={state.maxUsesPerCustomer}
                  onChange={(e) => update("maxUsesPerCustomer", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums"
                  data-testid="input-maks-kunde"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Gyldig fra</label>
                <input
                  type="date"
                  value={state.startsAt}
                  onChange={(e) => update("startsAt", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-gyldig-fra"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Gyldig til</label>
                <input
                  type="date"
                  value={state.expiresAt}
                  onChange={(e) => update("expiresAt", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-gyldig-til"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">{"Målgruppe"}</label>
                <select
                  value={state.audience}
                  onChange={(e) => update("audience", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                  data-testid="select-malgruppe"
                >
                  {MALGRUPPER.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between border border-slate-200 rounded-md px-3 py-2.5">
              <div>
                <div className="text-[12px] font-medium text-slate-800">Stables med andre rabatter</div>
                <div className="text-[11px] text-slate-500">Tillat at koden brukes sammen med andre tilbud</div>
              </div>
              <button
                type="button"
                onClick={() => update("stackable", !state.stackable)}
                className={`w-9 h-5 rounded-full relative ${state.stackable ? "bg-emerald-500" : "bg-slate-200"}`}
                data-testid="toggle-stables"
                aria-pressed={state.stackable}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${state.stackable ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </div>

            <div className="flex items-center justify-between border border-slate-200 rounded-md px-3 py-2.5">
              <div>
                <div className="text-[12px] font-medium text-slate-800">Aktiv ved opprettelse</div>
                <div className="text-[11px] text-slate-500">{"Slå av for å lagre som utkast"}</div>
              </div>
              <button
                type="button"
                onClick={() => update("isActive", !state.isActive)}
                className={`w-9 h-5 rounded-full relative ${state.isActive ? "bg-emerald-500" : "bg-slate-200"}`}
                data-testid="toggle-aktiv"
                aria-pressed={state.isActive}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${state.isActive ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </div>

            {/* Målretting: bind koden til en front og/eller utvalgte produkter/kategorier */}
            <div className="grid grid-cols-2 gap-3" data-testid="section-rabatt-targeting">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Front</label>
                <select
                  value={state.frontId}
                  onChange={(e) => update("frontId", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                  data-testid="select-front"
                >
                  <option value="">Alle fronter</option>
                  {fronts.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Gjelder for</label>
                <select
                  value={state.scope}
                  onChange={(e) => {
                    // Tøm scopeIds når scope-domene endres så
                    // produkt-IDer ikke lekker inn i en kategori-kode
                    // (eller omvendt) og bryter checkout-validering.
                    const next = e.target.value as SkaperState["scope"];
                    setState((prev) => ({ ...prev, scope: next, scopeIds: new Set() }));
                    setScopeSearch("");
                  }}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                  data-testid="select-scope"
                >
                  <option value="all">{"Alle produkter"}</option>
                  <option value="products">{"Utvalgte produkter"}</option>
                  <option value="categories">Utvalgte kategorier</option>
                </select>
              </div>
            </div>
            {state.scope !== "all" && (
              <div data-testid="section-scope-multiselect">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">
                    {state.scope === "products" ? t("rabatt.velgProdukter") : t("rabatt.velgKategorier")}
                  </label>
                  <span className="text-[11px] text-slate-500" data-testid="text-scope-selected-count">
                    {t("rabatt.valgtAntall", { count: state.scopeIds.size })}
                  </span>
                </div>
                <input
                  type="text"
                  value={scopeSearch}
                  onChange={(e) => setScopeSearch(e.target.value)}
                  placeholder={t("rabatt.soekIScope")}
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 mb-2"
                  data-testid="input-scope-search"
                />
                <div className="border border-slate-200 rounded-md max-h-48 overflow-y-auto bg-white">
                  {(state.scope === "products" ? productsQ.isLoading : categoriesQ.isLoading) && (
                    <div className="text-[12px] text-slate-500 p-3" data-testid="text-scope-loading">{t("rabatt.henterScope")}</div>
                  )}
                  {filteredScopeOptions.length === 0 && !(state.scope === "products" ? productsQ.isLoading : categoriesQ.isLoading) && (
                    <div className="text-[12px] text-slate-500 p-3" data-testid="text-scope-empty">{t("rabatt.ingenScopeFunnet")}</div>
                  )}
                  {filteredScopeOptions.map((opt) => {
                    const checked = state.scopeIds.has(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-center gap-2 px-3 py-2 cursor-pointer text-[12px] border-b border-slate-50 last:border-0 ${checked ? "bg-blue-50" : "hover:bg-slate-50"}`}
                        data-testid={`scope-option-${opt.id}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleScopeId(opt.id)}
                          className="rounded border-slate-300"
                          data-testid={`scope-checkbox-${opt.id}`}
                        />
                        <span className="flex-1 truncate">
                          <span className="text-slate-800">{opt.label}</span>
                          {opt.sub && <span className="text-slate-400 ml-2">{opt.sub}</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kanaler</label>
              <div className="mt-1 flex gap-2 flex-wrap">
                {KANALER.map((k) => {
                  const on = state.channels.has(k.id);
                  return (
                    <label
                      key={k.id}
                      onClick={() => toggleChannel(k.id)}
                      className={`flex items-center gap-2 border rounded-md px-3 py-1.5 text-[12px] cursor-pointer ${on ? "border-emerald-300 bg-emerald-50/50 text-emerald-800" : "border-slate-200 text-slate-600"}`}
                      data-testid={`checkbox-kanal-${k.id}`}
                    >
                      <span className={`inline-grid place-items-center w-4 h-4 rounded border ${on ? "bg-emerald-600 border-emerald-600 text-white" : "border-slate-300"}`}>
                        {on && <span className="text-[10px] leading-none">✓</span>}
                      </span>
                      {k.label}
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Task #1965 — Promotion-paraply (R-3) */}
            <div className="border border-slate-200 bg-slate-50/40 rounded-md p-3 space-y-3" data-testid="card-promotion-paraply">
              <div className="text-[10px] tracking-wider text-slate-600 uppercase font-semibold">{t("rabatt.promotionTittel")}</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("rabatt.trigger")}</label>
                  <select
                    value={state.triggerKind}
                    onChange={(e) => update("triggerKind", e.target.value as SkaperState["triggerKind"])}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-trigger-kind"
                  >
                    <option value="code">{t("rabatt.triggerCode")}</option>
                    <option value="auto">{t("rabatt.triggerAuto")}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("rabatt.appliesTo")}</label>
                  <select
                    value={state.appliesTo}
                    onChange={(e) => update("appliesTo", e.target.value as SkaperState["appliesTo"])}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-applies-to"
                  >
                    <option value="all">{t("rabatt.appliesAll")}</option>
                    <option value="one_time">{t("rabatt.appliesOneTime")}</option>
                    <option value="subscription">{t("rabatt.appliesSubscription")}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("rabatt.priority")}</label>
                  <input
                    type="number"
                    value={state.priority}
                    onChange={(e) => update("priority", e.target.value)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                    data-testid="input-priority"
                  />
                  <div className="text-[10px] text-slate-500 mt-1">{t("rabatt.priorityHint")}</div>
                </div>
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("rabatt.stackWith")}</label>
                <div className="mt-1 flex gap-2 flex-wrap">
                  {(["loyalty", "multi_sub", "phase", "code", "auto"] as const).map((sk) => {
                    const on = state.stackWith.has(sk);
                    return (
                      <label
                        key={sk}
                        onClick={() => setState((prev) => {
                          const next = new Set(prev.stackWith);
                          if (next.has(sk)) next.delete(sk);
                          else next.add(sk);
                          return { ...prev, stackWith: next };
                        })}
                        className={`flex items-center gap-2 border rounded-md px-3 py-1.5 text-[12px] cursor-pointer ${on ? "border-blue-300 bg-blue-50/50 text-blue-800" : "border-slate-200 text-slate-600"}`}
                        data-testid={`checkbox-stack-${sk}`}
                      >
                        <span className={`inline-grid place-items-center w-4 h-4 rounded border ${on ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300"}`}>
                          {on && <span className="text-[10px] leading-none">✓</span>}
                        </span>
                        {t(`rabatt.stack${sk === "multi_sub" ? "MultiSub" : sk.charAt(0).toUpperCase() + sk.slice(1)}`)}
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="border-t border-slate-200 pt-3">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("rabatt.audienceTittel")}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 text-[12px] text-slate-700">
                    <input
                      type="checkbox"
                      checked={state.audFirstOrderOnly}
                      onChange={(e) => update("audFirstOrderOnly", e.target.checked)}
                      data-testid="checkbox-aud-first-order"
                    />
                    {t("rabatt.audienceFirstOrder")}
                  </label>
                  <div>
                    <select
                      value={state.audHasActiveSubscription}
                      onChange={(e) => update("audHasActiveSubscription", e.target.value as SkaperState["audHasActiveSubscription"])}
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                      data-testid="select-aud-has-sub"
                    >
                      <option value="any">—</option>
                      <option value="yes">{t("rabatt.audienceHasSub")}</option>
                      <option value="no">{t("rabatt.audienceNoSub")}</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.audienceMinOrders")}</label>
                    <input
                      type="number"
                      value={state.audMinOrderCount}
                      onChange={(e) => update("audMinOrderCount", e.target.value)}
                      className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                      data-testid="input-aud-min-orders"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.audienceCountries")}</label>
                    <input
                      type="text"
                      value={state.audGeoCountry}
                      onChange={(e) => update("audGeoCountry", e.target.value)}
                      placeholder="NO, SE, DK"
                      className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                      data-testid="input-aud-countries"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.audienceTags")}</label>
                    <input
                      type="text"
                      value={state.audCustomerTags}
                      onChange={(e) => update("audCustomerTags", e.target.value)}
                      className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                      data-testid="input-aud-tags"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] tracking-wider text-slate-500 uppercase">{t("rabatt.audienceRfm")}</label>
                    <input
                      type="text"
                      value={state.audRfmTier}
                      onChange={(e) => update("audRfmTier", e.target.value)}
                      placeholder="champion, loyal, at_risk"
                      className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                      data-testid="input-aud-rfm"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="border border-amber-200 bg-amber-50/60 rounded-md p-3" data-testid="card-forhandsvisning">
              <div className="text-[10px] tracking-wider text-amber-700 uppercase font-semibold mb-1">{"Forhåndsvisning"}</div>
              <div className="text-[13px] text-slate-800">
                {t("rabattSkaper.annaFaar")} <span className="font-semibold tabular-nums text-emerald-700">-kr {previewDiscount()}</span> {"på en ordre på"} <span className="font-semibold tabular-nums">kr 690</span>
                {state.minOrderValue && Number(state.minOrderValue) > 690 ? (
                  <span className="text-rose-600"> · krav om min. kr {state.minOrderValue} ikke oppfylt</span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button
              type="button"
              onClick={onClose}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="btn-avbryt"
            >{"Avbryt"}</button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saveMutation.isPending}
              className="text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-md px-3 py-1.5 transition-colors disabled:opacity-50 disabled:hover:bg-blue-600"
              style={{ boxShadow: `0 1px 0 rgba(0,0,0,0.04), 0 4px 14px -6px ${accent.hex}80` }}
              data-testid="btn-opprett-rabatt"
            >{saveMutation.isPending ? "Lagrer …" : (isEdit ? "Lagre endringer" : "Opprett kode")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RabattSkaper() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <RabattSkaperOverlay onClose={() => {}} />
    </div>
  );
}
