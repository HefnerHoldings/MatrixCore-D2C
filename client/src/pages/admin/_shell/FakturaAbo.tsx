import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { FakturaDetaljDrawerOverlay, FakturaRecord, apiInvoiceToFakturaRecord } from "./FakturaDetaljDrawer";
import { usePlatformInvoices } from "@/hooks/useAdminApi";
import { useOverlayParam } from "./useOverlayParam";
import { formatHendelseTidKort, useAlleFakturaHendelser } from "./fakturaHendelser";
import {
  useOrgSettings,
  useUpdateInvoiceRecipientsMutation,
  usePlatformBilling,
  usePlatformUsage,
  useUpdatePlatformUsageLimitsMutation,
  type InvoiceRecipient,
  type PlatformUsageLimits,
} from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.cyan;


const TAB_KEYS = ["overview", "orgProfile", "billing", "domains", "audit", "aiPolicies", "team"] as const;
const ACTIVE_TAB_KEY: (typeof TAB_KEYS)[number] = "billing";

const betalingsmetoder = [
  { type: "Visa **** 4242",   subKey: "expiresPrimary",   primary: true  },
  { type: "Apple Pay",        subKey: "backupAdmin",      primary: false },
  { type: "Faktura-EHF",      subKey: "businessInvoice",  primary: false },
] as const;

function ProgressBar({ brukt, tak }: { brukt: number; tak: number | null }) {
  if (tak == null || tak <= 0) {
    return (
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
        <div className="h-full bg-slate-300 rounded-full" style={{ width: `0%` }} />
      </div>
    );
  }
  const pct = Math.min(100, Math.round((brukt / tak) * 100));
  const tone = pct >= 90 ? "bg-rose-500" : pct >= 75 ? "bg-amber-500" : accent.bg;
  return (
    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
      <div className={`h-full ${tone} rounded-full transition-all`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Switch({ on, idx, onToggle, disabled }: { on: boolean; idx: number; onToggle: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      className={`relative w-8 h-4 rounded-full transition ${on ? accent.bg : "bg-slate-300"} disabled:opacity-50`}
      data-testid={`toggle-mottaker-${idx}`}
      aria-pressed={on}
    >
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function formatPrisOre(amountOre: number | null, currency: string): string {
  if (amountOre == null) return "—";
  const v = (amountOre / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 });
  return currency === "NOK" ? `kr ${v}` : `${currency} ${v}`;
}

function formatNorskDato(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
}

function daysUntil(iso: string | null): string {
  if (!iso) return "—";
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return "—";
  const days = Math.ceil((target - Date.now()) / (24 * 60 * 60 * 1000));
  if (days < 0) return `${Math.abs(days)} dager siden`;
  if (days === 0) return "i dag";
  if (days === 1) return "om 1 dag";
  return `om ${days} dager`;
}

type RecipientFormState = {
  name: string;
  email: string;
  type: "Faktura" | "Kvittering";
  enabled: boolean;
};

const EMPTY_RECIPIENT: RecipientFormState = { name: "", email: "", type: "Faktura", enabled: true };

type LimitsFormState = {
  aiGenerations: string;
  apiCalls: string;
  storageGb: string;
  users: string;
};

function limitsToForm(limits: PlatformUsageLimits | undefined): LimitsFormState {
  return {
    aiGenerations: limits?.aiGenerations != null ? String(limits.aiGenerations) : "",
    apiCalls: limits?.apiCalls != null ? String(limits.apiCalls) : "",
    storageGb: limits?.storageGb != null ? String(limits.storageGb) : "",
    users: limits?.users != null ? String(limits.users) : "",
  };
}

function ForbrukstakModal({
  initial,
  onClose,
  onSubmit,
  saving,
}: {
  initial: PlatformUsageLimits | undefined;
  onClose: () => void;
  onSubmit: (limits: PlatformUsageLimits) => void;
  saving: boolean;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<LimitsFormState>(() => limitsToForm(initial));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(limitsToForm(initial));
    setError(null);
  }, [initial]);

  const parseField = (
    raw: string,
    label: string,
    integer: boolean,
  ): { value: number | null; error?: string } => {
    const trimmed = raw.trim();
    if (trimmed === "") return { value: null };
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) {
      return { value: null, error: t("invoices.limitsModal.errorPositive", { label }) };
    }
    if (integer && !Number.isInteger(num)) {
      return { value: null, error: t("invoices.limitsModal.errorInteger", { label }) };
    }
    return { value: num };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ai = parseField(form.aiGenerations, t("invoices.limitsModal.labelAi"), true);
    const api = parseField(form.apiCalls, t("invoices.limitsModal.labelApi"), true);
    const storage = parseField(form.storageGb, t("invoices.limitsModal.labelStorage"), false);
    const users = parseField(form.users, t("invoices.limitsModal.labelUsers"), true);
    const firstError = ai.error ?? api.error ?? storage.error ?? users.error;
    if (firstError) {
      setError(firstError);
      return;
    }
    setError(null);
    onSubmit({
      aiGenerations: ai.value,
      apiCalls: api.value,
      storageGb: storage.value,
      users: users.value,
    });
  };

  const fields: Array<{ key: keyof LimitsFormState; label: string; placeholder: string; suffix?: string }> = [
    { key: "aiGenerations", label: t("invoices.limitsModal.fieldAi"), placeholder: t("invoices.limitsModal.placeholderAi") },
    { key: "apiCalls", label: t("invoices.limitsModal.fieldApi"), placeholder: t("invoices.limitsModal.placeholderApi") },
    { key: "storageGb", label: t("invoices.limitsModal.fieldStorage"), placeholder: t("invoices.limitsModal.placeholderStorage"), suffix: "GB" },
    { key: "users", label: t("invoices.limitsModal.fieldUsers"), placeholder: t("invoices.limitsModal.placeholderUsers") },
  ];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" data-testid="modal-forbrukstak">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-lg shadow-xl w-full max-w-md p-5 space-y-4"
      >
        <div>
          <div className="text-[16px] font-semibold text-slate-900">{t("invoices.limitsModal.title")}</div>
          <div className="text-[12px] text-slate-500 mt-0.5">
            {t("invoices.limitsModal.description1")}<span className="font-mono">{t("invoices.limitsModal.descriptionCode")}</span>{t("invoices.limitsModal.description2")}
          </div>
        </div>

        <div className="space-y-3">
          {fields.map((f) => (
            <div key={f.key}>
              <label
                className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1"
                htmlFor={`input-limit-${f.key}`}
              >
                {f.label}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={`input-limit-${f.key}`}
                  type="number"
                  min="0"
                  step={f.key === "storageGb" ? "0.1" : "1"}
                  value={form[f.key]}
                  onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                  placeholder={f.placeholder}
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid={`input-limit-${f.key}`}
                />
                {f.suffix && <span className="text-[11px] text-slate-500">{f.suffix}</span>}
              </div>
            </div>
          ))}
        </div>

        {error && (
          <div className="text-[12px] text-rose-600 bg-rose-50 border border-rose-100 rounded px-2 py-1.5" data-testid="error-forbrukstak">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-cancel-forbrukstak"
          >
            {t("invoices.limitsModal.cancel")}
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
            data-testid="btn-save-forbrukstak"
          >
            {saving ? t("invoices.limitsModal.saving") : t("invoices.limitsModal.save")}
          </button>
        </div>
      </form>
    </div>
  );
}

function MottakerModal({
  initial,
  isEdit,
  onClose,
  onSubmit,
  saving,
}: {
  initial: RecipientFormState;
  isEdit: boolean;
  onClose: () => void;
  onSubmit: (r: RecipientFormState) => void;
  saving: boolean;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<RecipientFormState>(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(initial);
    setError(null);
  }, [initial]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = form.email.trim();
    if (!trimmedEmail) {
      setError(t("invoices.recipientModal.errorEmailRequired"));
      return;
    }
    // simple email check; backend validates with zod email()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError(t("invoices.recipientModal.errorEmailInvalid"));
      return;
    }
    setError(null);
    onSubmit({ ...form, name: form.name.trim(), email: trimmedEmail });
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" data-testid="modal-mottaker">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-lg shadow-xl w-full max-w-md p-5 space-y-4"
      >
        <div>
          <div className="text-[16px] font-semibold text-slate-900">
            {isEdit ? t("invoices.recipientModal.titleEdit") : t("invoices.recipientModal.titleCreate")}
          </div>
          <div className="text-[12px] text-slate-500 mt-0.5">
            {t("invoices.recipientModal.description")}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1" htmlFor="input-mottaker-navn">{t("invoices.recipientModal.name")}</label>
            <input
              id="input-mottaker-navn"
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder={t("invoices.recipientModal.namePlaceholder")}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="input-mottaker-navn"
            />
          </div>
          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1" htmlFor="input-mottaker-epost">{t("invoices.recipientModal.email")}</label>
            <input
              id="input-mottaker-epost"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              placeholder={t("invoices.recipientModal.emailPlaceholder")}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="input-mottaker-epost"
            />
          </div>
          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1" htmlFor="select-mottaker-type">{t("invoices.recipientModal.type")}</label>
            <select
              id="select-mottaker-type"
              value={form.type}
              onChange={(e) => setForm((p) => ({ ...p, type: e.target.value as "Faktura" | "Kvittering" }))}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="select-mottaker-type"
            >
              <option value="Faktura">{t("invoices.recipientModal.typeFaktura")}</option>
              <option value="Kvittering">{t("invoices.recipientModal.typeKvittering")}</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
              data-testid="checkbox-mottaker-aktiv"
            />
            {t("invoices.recipientModal.activeLabel")}
          </label>
        </div>

        {error && (
          <div className="text-[12px] text-rose-600 bg-rose-50 border border-rose-100 rounded px-2 py-1.5" data-testid="error-mottaker">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-cancel-mottaker"
          >
            {t("invoices.recipientModal.cancel")}
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
            data-testid="btn-save-mottaker"
          >
            {saving ? t("invoices.recipientModal.saving") : isEdit ? t("invoices.recipientModal.saveEdit") : t("invoices.recipientModal.saveCreate")}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function FakturaAbo() {
  const { t } = useTranslation();
  const platformInvoicesQuery = usePlatformInvoices();
  const fakturaer = useMemo<FakturaRecord[]>(
    () => (platformInvoicesQuery.data?.invoices ?? []).map(apiInvoiceToFakturaRecord),
    [platformInvoicesQuery.data],
  );
  const fakturaerByNr = useMemo<Record<string, FakturaRecord>>(
    () => fakturaer.reduce<Record<string, FakturaRecord>>((acc, f) => { acc[f.nr] = f; return acc; }, {}),
    [fakturaer],
  );
  const resolveFaktura = useCallback((id: string): FakturaRecord | null => {
    return fakturaerByNr[id] ?? null;
  }, [fakturaerByNr]);
  const [valgtFaktura, setValgtFaktura] = useOverlayParam<FakturaRecord>("faktura", resolveFaktura);
  const alleHendelser = useAlleFakturaHendelser();
  const { data: org } = useOrgSettings();
  const fakturaMottakere = org?.invoiceRecipients ?? [];
  const aktiveAntall = fakturaMottakere.filter((m) => m.enabled).length;
  const billingQuery = usePlatformBilling();
  const billing = billingQuery.data;
  const billingLoading = billingQuery.isLoading;
  const usageQuery = usePlatformUsage();
  const usageData = usageQuery.data;
  const usageLoading = usageQuery.isLoading;
  const usageError = usageQuery.isError;
  const daysUntilLabel = (iso: string | null): string => {
    if (!iso) return "—";
    const target = new Date(iso).getTime();
    if (Number.isNaN(target)) return "—";
    const days = Math.ceil((target - Date.now()) / (24 * 60 * 60 * 1000));
    if (days < 0) return t("invoices.subscription.days.past", { days: Math.abs(days) });
    if (days === 0) return t("invoices.subscription.days.today");
    if (days === 1) return t("invoices.subscription.days.tomorrow");
    return t("invoices.subscription.days.future", { days });
  };
  const usagePeriodLabel = usageData
    ? t("invoices.subscription.periodRange", {
        start: formatNorskDato(usageData.periodStart),
        end: formatNorskDato(new Date(new Date(usageData.periodEnd).getTime() - 24 * 60 * 60 * 1000).toISOString()),
      })
    : t("invoices.subscription.fetchingPeriod");
  const planValue = billingLoading ? "—" : billing?.plan ?? t("invoices.subscription.notConfigured");
  const priceValue = billingLoading
    ? "—"
    : formatPrisOre(billing?.monthlyAmountOre ?? null, billing?.currency ?? "NOK");
  const nextInvoiceValue = billingLoading
    ? "—"
    : billing?.nextInvoiceAt
    ? formatNorskDato(billing.nextInvoiceAt)
    : t("invoices.subscription.notConfigured");
  const nextInvoiceSub = billingLoading
    ? ""
    : billing?.nextInvoiceAt
    ? daysUntilLabel(billing.nextInvoiceAt)
    : t("invoices.subscription.noPlanRegistered");
  const cardValue = billingLoading
    ? "—"
    : billing?.cardExpiry ?? (billing?.cardLast4 ? `**** ${billing.cardLast4}` : "—");
  const cardSub =
    billing?.cardBrand && billing?.cardLast4
      ? `${billing.cardBrand} **** ${billing.cardLast4}`
      : t("invoices.subscription.noCardRegistered");

  const updateRecipientsMut = useUpdateInvoiceRecipientsMutation();
  const updateLimitsMut = useUpdatePlatformUsageLimitsMutation();
  const { toast } = useToast();
  const [modalState, setModalState] = useState<
    | { mode: "closed" }
    | { mode: "create" }
    | { mode: "edit"; index: number }
  >({ mode: "closed" });
  const [limitsModalOpen, setLimitsModalOpen] = useState(false);

  const handleSaveLimits = (limits: PlatformUsageLimits) => {
    updateLimitsMut.mutate(limits, {
      onSuccess: () => {
        toast({ title: t("invoices.subscription.limits.toastSaved") });
        setLimitsModalOpen(false);
      },
      onError: (err) => {
        toast({
          title: t("invoices.subscription.limits.toastError"),
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      },
    });
  };

  const persist = useCallback(
    (next: InvoiceRecipient[], successMessage: string) => {
      updateRecipientsMut.mutate(next, {
        onSuccess: () => {
          toast({ title: successMessage });
          setModalState({ mode: "closed" });
        },
        onError: (err) => {
          toast({
            title: t("invoices.subscription.recipients.toastError"),
            description: err instanceof Error ? err.message : String(err),
            variant: "destructive",
          });
        },
      });
    },
    [updateRecipientsMut, toast, t],
  );

  const handleAddOrEdit = (form: RecipientFormState) => {
    const recipient: InvoiceRecipient = {
      name: form.name,
      email: form.email,
      type: form.type,
      enabled: form.enabled,
    };
    if (modalState.mode === "edit") {
      const next = fakturaMottakere.map((m, i) => (i === modalState.index ? recipient : m));
      persist(next, t("invoices.subscription.recipients.toastUpdated"));
    } else {
      const next = [...fakturaMottakere, recipient];
      persist(next, t("invoices.subscription.recipients.toastAdded"));
    }
  };

  const handleToggle = (idx: number) => {
    const next = fakturaMottakere.map((m, i) => (i === idx ? { ...m, enabled: !m.enabled } : m));
    persist(next, t("invoices.subscription.recipients.toastUpdated"));
  };

  const handleRemove = (idx: number) => {
    const target = fakturaMottakere[idx];
    if (!target) return;
    const label = target.name || target.email;
    if (typeof window !== "undefined" && !window.confirm(t("invoices.subscription.recipients.confirmDelete", { label }))) return;
    const next = fakturaMottakere.filter((_, i) => i !== idx);
    persist(next, t("invoices.subscription.recipients.toastRemoved"));
  };

  const modalInitial: RecipientFormState =
    modalState.mode === "edit"
      ? {
          name: fakturaMottakere[modalState.index]?.name ?? "",
          email: fakturaMottakere[modalState.index]?.email ?? "",
          type: fakturaMottakere[modalState.index]?.type ?? "Faktura",
          enabled: fakturaMottakere[modalState.index]?.enabled ?? true,
        }
      : EMPTY_RECIPIENT;

  return (
    <>
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Faktura & abo"]}
      pageTitle={t("accounting.subscription.title")}
      pageSubtitle={t("accounting.subscription.subtitle")}
      nav={matrixcoreNav("fakt-abo")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-download-all">{t("invoices.subscription.downloadAllPdf")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-change-plan">{t("invoices.subscription.changePlan")}</button>
        </>
      }
    >
      <HubTabs activeId="fakt-abo" tabs={ORG_HUB_TABS} />

      <div>
        <div className="text-[22px] font-semibold text-slate-900">{t("invoices.subscription.title")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-billing-summary">
          {t("invoices.subscription.headerSummary", { plan: planValue, nextInvoice: nextInvoiceValue.toLowerCase() })}
          {billing?.cardBrand && billing?.cardLast4 ? ` · ${billing.cardBrand} **** ${billing.cardLast4}` : ""}
        </div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {TAB_KEYS.map((tabKey) => {
            const active = tabKey === ACTIVE_TAB_KEY;
            const label = t(`invoices.subscription.tabs.${tabKey}`);
            return (
              <button
                key={tabKey}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${tabKey}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("invoices.subscription.kpi.activePlan")}    value={planValue}        sub={billing?.configured ? t("invoices.subscription.kpi.activePlanSub") : t("invoices.subscription.kpi.activePlanSubMissing")} delta=""               deltaTone="neutral" icon="◈" />
        <KpiCard accent={accent} label={t("invoices.subscription.kpi.monthlyPrice")}  value={priceValue}       sub={t("invoices.subscription.kpi.priceSub")}                                                                  delta=""               deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label={t("invoices.subscription.kpi.nextInvoice")}   value={nextInvoiceValue} sub={nextInvoiceSub}                                                                          delta=""               deltaTone="neutral" icon="≡" />
        <KpiCard accent={accent} label={t("invoices.subscription.kpi.cardExpiry")}    value={cardValue}        sub={cardSub}                                                                                 delta=""               deltaTone="neutral" icon="◎" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: t("invoices.subscription.insight.opportunityLabel"), text: t("invoices.subscription.insight.opportunityText"), sub: t("invoices.subscription.insight.opportunitySub") },
          { tone: "advarsel", label: t("invoices.subscription.insight.warningLabel"),     text: t("invoices.subscription.insight.warningText"),     sub: t("invoices.subscription.insight.warningSub") },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("invoices.subscription.history.title")} subtitle={t("invoices.subscription.history.subtitle")} className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-invoices">{t("invoices.subscription.history.seeAll")}</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">{t("invoices.subscription.history.colInvoice")}</th>
                <th className="text-left">{t("invoices.subscription.history.colPeriod")}</th>
                <th className="text-right">{t("invoices.subscription.history.colAmount")}</th>
                <th className="text-left pl-3">{t("invoices.subscription.history.colStatus")}</th>
                <th className="text-left">{t("invoices.subscription.history.colDue")}</th>
                <th className="text-right">{t("invoices.subscription.history.colPdf")}</th>
              </tr>
            </thead>
            <tbody>
              {fakturaer.map((f, i) => {
                const radHendelser = alleHendelser[f.nr] ?? [];
                const senesteHendelse = radHendelser[0];
                const translatedStatusLabel = t(`invoices.dataLabel.${f.statusLabel}`, f.statusLabel);
                return (
                <tr
                  key={i}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtFaktura(f, f.nr)}
                  data-testid={`row-faktura-${i}`}
                >
                  <td className="py-2.5 font-mono text-[12px] text-slate-700">{f.nr}</td>
                  <td className="text-slate-600 text-[12px]">{f.periode}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{f.belop}</td>
                  <td className="pl-3">
                    <div className="flex items-center gap-1.5">
                      <StatusPill tone={f.status}>{translatedStatusLabel}</StatusPill>
                      {senesteHendelse && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setValgtFaktura(f, f.nr); }}
                          title={t("invoices.subscription.history.eventTooltip", { count: radHendelser.length, text: senesteHendelse.tekst })}
                          className="inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5 hover:bg-emerald-100 transition"
                          data-testid={`badge-hendelse-${i}`}
                        >
                          <span aria-hidden>✓</span>
                          <span>{t("invoices.subscription.history.sentAt", { time: formatHendelseTidKort(senesteHendelse.tidspunkt) })}</span>
                          {radHendelser.length > 1 && (
                            <span className="text-emerald-600/80 tabular-nums">·{radHendelser.length}</span>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="text-[11px] text-slate-500 font-mono">{f.forfall}</td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-download-pdf-${i}`}>{t("invoices.subscription.history.downloadPdf")}</button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title={t("invoices.subscription.plan.title")} subtitle={usagePeriodLabel} className="col-span-5"
          action={
            <button
              type="button"
              onClick={() => setLimitsModalOpen(true)}
              disabled={billingLoading || updateLimitsMut.isPending}
              className={`text-[11px] ${accent.text} disabled:opacity-50`}
              data-testid="btn-edit-forbrukstak"
            >
              {t("invoices.subscription.plan.editLimits")}
            </button>
          }
        >
          <div className="border border-slate-200 rounded-md p-4 mb-4 bg-slate-50">
            <div className="flex items-start justify-between mb-2">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("invoices.subscription.plan.activePlan")}</div>
                <div className="text-lg font-semibold text-slate-900 mt-1" data-testid="text-aktiv-plan">{planValue}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("invoices.subscription.plan.monthlyPrice")}</div>
                <div className="text-lg font-semibold text-slate-900 mt-1" data-testid="text-mnd-pris">{priceValue}</div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              {billingLoading
                ? t("invoices.subscription.plan.fetching")
                : billing?.configured
                ? (nextInvoiceSub
                    ? t("invoices.subscription.plan.nextInvoiceWithSub", { date: nextInvoiceValue.toLowerCase(), sub: nextInvoiceSub })
                    : t("invoices.subscription.plan.nextInvoice", { date: nextInvoiceValue.toLowerCase() }))
                : t("invoices.subscription.plan.notConfigured")}
            </div>
          </div>

          <div className="space-y-3.5">
            {usageLoading ? (
              <div className="text-[12px] text-slate-500 py-4" data-testid="forbruk-loading">
                {t("invoices.subscription.plan.usageLoading")}
              </div>
            ) : usageError ? (
              <div className="text-[12px] text-rose-600 py-4" data-testid="forbruk-error">
                {t("invoices.subscription.plan.usageError")}
              </div>
            ) : !usageData || usageData.items.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-4" data-testid="forbruk-empty">
                {t("invoices.subscription.plan.usageEmpty")}
              </div>
            ) : (
              usageData.items.map((f, i) => {
                const hasQuota = f.quota != null && f.quota > 0;
                const pct = hasQuota ? Math.round((f.used / (f.quota as number)) * 100) : null;
                const usedLabel = `${f.used.toLocaleString("nb-NO")}${f.unit}`;
                const quotaLabel = hasQuota
                  ? `${(f.quota as number).toLocaleString("nb-NO")}${f.unit}`
                  : t("invoices.subscription.plan.noQuota");
                return (
                  <div key={f.key} data-testid={`forbruk-row-${i}`}>
                    <div className="flex items-center justify-between text-[12px] mb-1">
                      <span className="text-slate-700 font-medium" title={f.source}>{f.label}</span>
                      <span className="text-slate-500 tabular-nums">
                        {usedLabel} / {quotaLabel}
                        {pct != null && <span className="text-slate-400 ml-1">({pct}%)</span>}
                      </span>
                    </div>
                    <ProgressBar brukt={f.used} tak={f.quota} />
                  </div>
                );
              })
            )}
          </div>

          <div className="flex gap-2 mt-5">
            <button className="flex-1 text-[12px] border border-slate-200 rounded-md py-2 hover:bg-slate-50" data-testid="btn-compare-plans">{t("invoices.subscription.plan.comparePlans")}</button>
            <button className={`flex-1 text-[12px] ${accent.bg} text-white rounded-md py-2`} data-testid="btn-upgrade-plan">{t("invoices.subscription.plan.changePlan")}</button>
          </div>
        </Card>

        <Card title={t("invoices.subscription.payments.title")} subtitle={t("invoices.subscription.payments.subtitle")} className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-payment">{t("invoices.subscription.payments.add")}</button>}
        >
          <ul className="divide-y divide-slate-100">
            {betalingsmetoder.map((m, i) => {
              const subKeyMap = {
                expiresPrimary: "subExpiresPrimary",
                backupAdmin: "subBackupAdmin",
                businessInvoice: "subBusinessInvoice",
              } as const;
              return (
              <li key={i} className="py-3 flex items-center gap-3" data-testid={`payment-row-${i}`}>
                <div className="w-10 h-7 rounded bg-slate-100 grid place-items-center text-[10px] font-bold text-slate-600">{m.type.split(" ")[0].slice(0, 4).toUpperCase()}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800">{m.type}</div>
                  <div className="text-[11px] text-slate-500">{t(`invoices.subscription.payments.${subKeyMap[m.subKey]}`)}</div>
                </div>
                {m.primary
                  ? <StatusPill tone="ok">{t("invoices.subscription.payments.primary")}</StatusPill>
                  : <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-set-primary-${i}`}>{t("invoices.subscription.payments.setPrimary")}</button>
                }
                <button className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-payment-${i}`}>{t("invoices.subscription.payments.delete")}</button>
              </li>
              );
            })}
          </ul>
        </Card>

        <Card title={t("invoices.subscription.recipients.title")} subtitle={t("invoices.subscription.recipients.subtitle", { count: fakturaMottakere.length, active: aktiveAntall })} className="col-span-5"
          action={
            <button
              type="button"
              onClick={() => setModalState({ mode: "create" })}
              disabled={updateRecipientsMut.isPending}
              className={`text-[11px] ${accent.text} disabled:opacity-50`}
              data-testid="btn-add-recipient"
            >
              {t("invoices.subscription.recipients.add")}
            </button>
          }
        >
          {fakturaMottakere.length === 0 ? (
            <div className="text-[12px] text-slate-500 py-4" data-testid="empty-faktura-mottakere">
              {t("invoices.subscription.recipients.empty")}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {fakturaMottakere.map((m, i) => (
                <li key={`${m.email}-${i}`} className="py-3 flex items-center gap-3" data-testid={`mottaker-row-${i}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate" data-testid={`text-mottaker-navn-${i}`}>{m.name || m.email}</div>
                    <div className="text-[11px] text-slate-500 truncate" data-testid={`text-mottaker-epost-${i}`}>{m.email}</div>
                  </div>
                  <StatusPill tone={m.type === "Faktura" ? "info" : "neutral"}>{m.type === "Faktura" ? t("invoices.subscription.recipients.typeFaktura") : t("invoices.subscription.recipients.typeKvittering")}</StatusPill>
                  <Switch on={m.enabled} idx={i} onToggle={() => handleToggle(i)} disabled={updateRecipientsMut.isPending} />
                  <button
                    type="button"
                    onClick={() => setModalState({ mode: "edit", index: i })}
                    disabled={updateRecipientsMut.isPending}
                    className={`text-[11px] ${accent.text} hover:underline disabled:opacity-50`}
                    data-testid={`btn-edit-mottaker-${i}`}
                  >
                    {t("invoices.subscription.recipients.edit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(i)}
                    disabled={updateRecipientsMut.isPending}
                    className="text-[11px] text-rose-600 hover:underline disabled:opacity-50"
                    data-testid={`btn-delete-mottaker-${i}`}
                  >
                    {t("invoices.subscription.recipients.delete")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
    {valgtFaktura && <FakturaDetaljDrawerOverlay record={valgtFaktura} onClose={() => setValgtFaktura(null)} />}
    {limitsModalOpen && (
      <ForbrukstakModal
        initial={billing?.usageLimits}
        onClose={() => setLimitsModalOpen(false)}
        onSubmit={handleSaveLimits}
        saving={updateLimitsMut.isPending}
      />
    )}
    {modalState.mode !== "closed" && (
      <MottakerModal
        initial={modalInitial}
        isEdit={modalState.mode === "edit"}
        onClose={() => setModalState({ mode: "closed" })}
        onSubmit={handleAddOrEdit}
        saving={updateRecipientsMut.isPending}
      />
    )}
    </>
  );
}
