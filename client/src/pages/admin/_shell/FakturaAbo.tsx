import { useCallback, useEffect, useState } from "react";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { FakturaDetaljDrawerOverlay, FakturaRecord, fakturaer, fakturaerByNr } from "./FakturaDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { formatHendelseTidKort, useAlleFakturaHendelser } from "./fakturaHendelser";
import { useOrgSettings, useUpdateInvoiceRecipientsMutation, type InvoiceRecipient } from "@/hooks/useAdminApi";
import { MockDataDisclaimer } from "./_states";
import { usePlatformBilling, usePlatformUsage, useUpdatePlatformUsageLimitsMutation, type PlatformUsageLimits } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.cyan;


const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Faktura & abo";

const betalingsmetoder = [
  { type: "Visa **** 4242",   sub: "Utløper 12/27 · primær",       primary: true  },
  { type: "Apple Pay",        sub: "Backup · primær admin-konto",  primary: false },
  { type: "Faktura-EHF",      sub: "Bedrifts-faktura · 14 dgr",    primary: false },
];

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
      return { value: null, error: `${label} må være et positivt tall (eller tomt for «ingen tak»)` };
    }
    if (integer && !Number.isInteger(num)) {
      return { value: null, error: `${label} må være et heltall` };
    }
    return { value: num };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ai = parseField(form.aiGenerations, "AI-genereringer", true);
    const api = parseField(form.apiCalls, "API-kall", true);
    const storage = parseField(form.storageGb, "Lagring (GB)", false);
    const users = parseField(form.users, "Brukere", true);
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
    { key: "aiGenerations", label: "AI-genereringer / mnd", placeholder: "f.eks. 50000" },
    { key: "apiCalls", label: "API-kall / mnd", placeholder: "f.eks. 1000000" },
    { key: "storageGb", label: "Lagring", placeholder: "f.eks. 250", suffix: "GB" },
    { key: "users", label: "Aktive brukere", placeholder: "f.eks. 25" },
  ];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" data-testid="modal-forbrukstak">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-lg shadow-xl w-full max-w-md p-5 space-y-4"
      >
        <div>
          <div className="text-[16px] font-semibold text-slate-900">Rediger forbruks-tak</div>
          <div className="text-[12px] text-slate-500 mt-0.5">
            Lagres i <span className="font-mono">system_settings.platform_billing.usageLimits</span> og brukes av Faktura &amp; abo for å vise prosent-fyllgrad. La feltet stå tomt for «ingen tak».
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
            Avbryt
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
            data-testid="btn-save-forbrukstak"
          >
            {saving ? "Lagrer …" : "Lagre tak"}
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
      setError("E-post er påkrevd");
      return;
    }
    // simple email check; backend validates with zod email()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Ugyldig e-postadresse");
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
            {isEdit ? "Rediger mottaker" : "Ny faktura-mottaker"}
          </div>
          <div className="text-[12px] text-slate-500 mt-0.5">
            Lagres på org-innstillingene og brukes ved utsending av faktura/kvittering.
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1" htmlFor="input-mottaker-navn">Navn</label>
            <input
              id="input-mottaker-navn"
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Kari Nordmann"
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="input-mottaker-navn"
            />
          </div>
          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1" htmlFor="input-mottaker-epost">E-post *</label>
            <input
              id="input-mottaker-epost"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              placeholder="faktura@firma.no"
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="input-mottaker-epost"
            />
          </div>
          <div>
            <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1" htmlFor="select-mottaker-type">Type</label>
            <select
              id="select-mottaker-type"
              value={form.type}
              onChange={(e) => setForm((p) => ({ ...p, type: e.target.value as "Faktura" | "Kvittering" }))}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="select-mottaker-type"
            >
              <option value="Faktura">Faktura</option>
              <option value="Kvittering">Kvittering</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
              data-testid="checkbox-mottaker-aktiv"
            />
            Aktiv (skal motta utsendelser)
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
            Avbryt
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
            data-testid="btn-save-mottaker"
          >
            {saving ? "Lagrer …" : isEdit ? "Lagre endringer" : "Legg til"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function FakturaAbo() {
  const { t } = useTranslation();
  const resolveFaktura = useCallback((id: string): FakturaRecord | null => {
    return fakturaerByNr[id] ?? null;
  }, []);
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
  const usagePeriodLabel = usageData
    ? `Periode ${formatNorskDato(usageData.periodStart)} — ${formatNorskDato(
        new Date(new Date(usageData.periodEnd).getTime() - 24 * 60 * 60 * 1000).toISOString(),
      )}`
    : "Henter periode…";
  const planValue = billingLoading ? "—" : billing?.plan ?? "Ikke konfigurert";
  const priceValue = billingLoading
    ? "—"
    : formatPrisOre(billing?.monthlyAmountOre ?? null, billing?.currency ?? "NOK");
  const nextInvoiceValue = billingLoading
    ? "—"
    : billing?.nextInvoiceAt
    ? formatNorskDato(billing.nextInvoiceAt)
    : "Ikke konfigurert";
  const nextInvoiceSub = billingLoading
    ? ""
    : billing?.nextInvoiceAt
    ? daysUntil(billing.nextInvoiceAt)
    : "ingen plan registrert";
  const cardValue = billingLoading
    ? "—"
    : billing?.cardExpiry ?? (billing?.cardLast4 ? `**** ${billing.cardLast4}` : "—");
  const cardSub =
    billing?.cardBrand && billing?.cardLast4
      ? `${billing.cardBrand} **** ${billing.cardLast4}`
      : "ingen kort registrert";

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
        toast({ title: "Forbruks-tak lagret" });
        setLimitsModalOpen(false);
      },
      onError: (err) => {
        toast({
          title: "Kunne ikke lagre forbruks-tak",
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
            title: "Kunne ikke lagre faktura-mottakere",
            description: err instanceof Error ? err.message : String(err),
            variant: "destructive",
          });
        },
      });
    },
    [updateRecipientsMut, toast],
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
      persist(next, "Mottaker oppdatert");
    } else {
      const next = [...fakturaMottakere, recipient];
      persist(next, "Mottaker lagt til");
    }
  };

  const handleToggle = (idx: number) => {
    const next = fakturaMottakere.map((m, i) => (i === idx ? { ...m, enabled: !m.enabled } : m));
    persist(next, "Mottaker oppdatert");
  };

  const handleRemove = (idx: number) => {
    const target = fakturaMottakere[idx];
    if (!target) return;
    const label = target.name || target.email;
    if (typeof window !== "undefined" && !window.confirm(`Fjerne mottaker "${label}"?`)) return;
    const next = fakturaMottakere.filter((_, i) => i !== idx);
    persist(next, "Mottaker fjernet");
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
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-download-all">↧ Last ned alle PDF</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-change-plan">Endre plan</button>
        </>
      }
    >
      <HubTabs activeId="fakt-abo" tabs={ORG_HUB_TABS} />
      <MockDataDisclaimer accent={accent}>
        Plan, faktura-historikk og betalingsmetoder er eksempel-data — det finnes ikke et fakturerings-modul i denne backenden ennå.
      </MockDataDisclaimer>

      <div>
        <div className="text-[22px] font-semibold text-slate-900">Faktura & abo</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-billing-summary">
          {planValue} · neste faktura {nextInvoiceValue.toLowerCase()}
          {billing?.cardBrand && billing?.cardLast4 ? ` · ${billing.cardBrand} **** ${billing.cardLast4}` : ""}
        </div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIV PLAN"    value={planValue}        sub={billing?.configured ? "fra system_settings" : "system_settings.platform_billing mangler"} delta=""               deltaTone="neutral" icon="◈" />
        <KpiCard accent={accent} label="MND.PRIS"      value={priceValue}       sub="ekskl. AI-bruk og MVA"                                                                  delta=""               deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="NESTE FAKTURA" value={nextInvoiceValue} sub={nextInvoiceSub}                                                                          delta=""               deltaTone="neutral" icon="≡" />
        <KpiCard accent={accent} label="KORT-UTLØP"    value={cardValue}        sub={cardSub}                                                                                 delta=""               deltaTone="neutral" icon="◎" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · ÅRLIG BETALING", text: "Bytt til årlig betaling og spar 12% — kr 26 496 i året",                       sub: "Anbefales for alle planer over kr 10 000/mnd. Krever bekreftelse fra fakturaansvarlig." },
          { tone: "advarsel", label: "ADVARSEL · AI-FORBRUK",     text: "AI-genereringer 84% av plan-tak — overskridelse koster kr 0,18 per ekstra kall", sub: "Vurder å oppgradere til Enterprise+ eller justere policies for auto-godkjenning." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Faktura-historikk" subtitle="Siste 8 perioder · 6 betalt · 1 skyldig · 1 forfalt" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-invoices">Se alle 24 fakturaer →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Faktura-nr</th>
                <th className="text-left">Periode</th>
                <th className="text-right">Beløp</th>
                <th className="text-left pl-3">Status</th>
                <th className="text-left">Forfall</th>
                <th className="text-right">PDF</th>
              </tr>
            </thead>
            <tbody>
              {fakturaer.map((f, i) => {
                const radHendelser = alleHendelser[f.nr] ?? [];
                const senesteHendelse = radHendelser[0];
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
                      <StatusPill tone={f.status}>{f.statusLabel}</StatusPill>
                      {senesteHendelse && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setValgtFaktura(f, f.nr); }}
                          title={`${radHendelser.length} hendelse${radHendelser.length === 1 ? "" : "r"} · siste ${senesteHendelse.tekst}`}
                          className="inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5 hover:bg-emerald-100 transition"
                          data-testid={`badge-hendelse-${i}`}
                        >
                          <span aria-hidden>✓</span>
                          <span>Sendt {formatHendelseTidKort(senesteHendelse.tidspunkt)}</span>
                          {radHendelser.length > 1 && (
                            <span className="text-emerald-600/80 tabular-nums">·{radHendelser.length}</span>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="text-[11px] text-slate-500 font-mono">{f.forfall}</td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-download-pdf-${i}`}>Last ned PDF →</button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title="Plan & forbruk" subtitle={usagePeriodLabel} className="col-span-5"
          action={
            <button
              type="button"
              onClick={() => setLimitsModalOpen(true)}
              disabled={billingLoading || updateLimitsMut.isPending}
              className={`text-[11px] ${accent.text} disabled:opacity-50`}
              data-testid="btn-edit-forbrukstak"
            >
              Rediger tak
            </button>
          }
        >
          <div className="border border-slate-200 rounded-md p-4 mb-4 bg-slate-50">
            <div className="flex items-start justify-between mb-2">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Aktiv plan</div>
                <div className="text-lg font-semibold text-slate-900 mt-1" data-testid="text-aktiv-plan">{planValue}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Mnd.pris</div>
                <div className="text-lg font-semibold text-slate-900 mt-1" data-testid="text-mnd-pris">{priceValue}</div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              {billingLoading
                ? "Henter plan-detaljer…"
                : billing?.configured
                ? `Neste faktura ${nextInvoiceValue.toLowerCase()}${nextInvoiceSub ? ` · ${nextInvoiceSub}` : ""}`
                : "system_settings.platform_billing er ikke konfigurert ennå."}
            </div>
          </div>

          <div className="space-y-3.5">
            {usageLoading ? (
              <div className="text-[12px] text-slate-500 py-4" data-testid="forbruk-loading">
                Henter forbruks-tall…
              </div>
            ) : usageError ? (
              <div className="text-[12px] text-rose-600 py-4" data-testid="forbruk-error">
                Klarte ikke hente forbruks-tall.
              </div>
            ) : !usageData || usageData.items.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-4" data-testid="forbruk-empty">
                Ingen forbruks-data tilgjengelig for denne perioden.
              </div>
            ) : (
              usageData.items.map((f, i) => {
                const hasQuota = f.quota != null && f.quota > 0;
                const pct = hasQuota ? Math.round((f.used / (f.quota as number)) * 100) : null;
                const usedLabel = `${f.used.toLocaleString("nb-NO")}${f.unit}`;
                const quotaLabel = hasQuota
                  ? `${(f.quota as number).toLocaleString("nb-NO")}${f.unit}`
                  : "ingen tak";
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
            <button className="flex-1 text-[12px] border border-slate-200 rounded-md py-2 hover:bg-slate-50" data-testid="btn-compare-plans">Sammenlign planer</button>
            <button className={`flex-1 text-[12px] ${accent.bg} text-white rounded-md py-2`} data-testid="btn-upgrade-plan">Endre plan</button>
          </div>
        </Card>

        <Card title="Betalingsmetoder" subtitle="3 registrerte metoder" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-payment">+ Legg til metode</button>}
        >
          <ul className="divide-y divide-slate-100">
            {betalingsmetoder.map((m, i) => (
              <li key={i} className="py-3 flex items-center gap-3" data-testid={`payment-row-${i}`}>
                <div className="w-10 h-7 rounded bg-slate-100 grid place-items-center text-[10px] font-bold text-slate-600">{m.type.split(" ")[0].slice(0, 4).toUpperCase()}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800">{m.type}</div>
                  <div className="text-[11px] text-slate-500">{m.sub}</div>
                </div>
                {m.primary
                  ? <StatusPill tone="ok">Primær</StatusPill>
                  : <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-set-primary-${i}`}>Sett som primær</button>
                }
                <button className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-payment-${i}`}>Slett</button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Faktura-mottakere" subtitle={`${fakturaMottakere.length} mottakere · ${aktiveAntall} aktive`} className="col-span-5"
          action={
            <button
              type="button"
              onClick={() => setModalState({ mode: "create" })}
              disabled={updateRecipientsMut.isPending}
              className={`text-[11px] ${accent.text} disabled:opacity-50`}
              data-testid="btn-add-recipient"
            >
              + Legg til
            </button>
          }
        >
          {fakturaMottakere.length === 0 ? (
            <div className="text-[12px] text-slate-500 py-4" data-testid="empty-faktura-mottakere">
              Ingen faktura-mottakere registrert ennå. Trykk «+ Legg til» for å opprette.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {fakturaMottakere.map((m, i) => (
                <li key={`${m.email}-${i}`} className="py-3 flex items-center gap-3" data-testid={`mottaker-row-${i}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate" data-testid={`text-mottaker-navn-${i}`}>{m.name || m.email}</div>
                    <div className="text-[11px] text-slate-500 truncate" data-testid={`text-mottaker-epost-${i}`}>{m.email}</div>
                  </div>
                  <StatusPill tone={m.type === "Faktura" ? "info" : "neutral"}>{m.type}</StatusPill>
                  <Switch on={m.enabled} idx={i} onToggle={() => handleToggle(i)} disabled={updateRecipientsMut.isPending} />
                  <button
                    type="button"
                    onClick={() => setModalState({ mode: "edit", index: i })}
                    disabled={updateRecipientsMut.isPending}
                    className={`text-[11px] ${accent.text} hover:underline disabled:opacity-50`}
                    data-testid={`btn-edit-mottaker-${i}`}
                  >
                    Rediger
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(i)}
                    disabled={updateRecipientsMut.isPending}
                    className="text-[11px] text-rose-600 hover:underline disabled:opacity-50"
                    data-testid={`btn-delete-mottaker-${i}`}
                  >
                    Slett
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
