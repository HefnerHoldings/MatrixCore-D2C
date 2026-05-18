// Task #483 — Front-provisjonerings-wizard.
//
// 6-stegs overlay-wizard som åpnes fra "+ Ny front" i site-switcher (eller
// fra Fronts-siden). Steg 1 (Firma) oppretter en ny inaktiv front; deretter
// patcher hvert steg fronten + lagrer status i `provisioningProgress`-jsonb.
//
// Stegene:
//   1. Firma     — navn, slug, org-nr (oppretter front + company-profile)
//   2. Domene    — custom domain + admin-domain m/ DNS-verifisering + SSL-stub
//   3. Design    — primærfarge, logo-URL, hvit-merket admin-config
//   4. Betalinger — velg tillatte betalingsmetoder
//   5. Mail/SMS  — velg avsender-profil
//   6. Regnskap  — placeholder for kobling til regnskapssystem
//
// Når alle steg er fullført eller hoppet over, aktiveres fronten.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
type StepId = "company" | "domain" | "design" | "payments" | "mail" | "import" | "accounting" | "deploy" | "smoke";

const STEPS: Array<{ id: StepId; label: string; required: boolean }> = [
  { id: "company",    label: "Firma",                required: true },
  { id: "domain",     label: "Domene",               required: false },
  { id: "design",     label: "Design",               required: false },
  { id: "payments",   label: "Betalinger",           required: false },
  { id: "mail",       label: "Mail / SMS",           required: false },
  { id: "import",     label: "Importer butikk",      required: false },
  { id: "accounting", label: "Kobling til regnskap", required: false },
  // Task #2177 — Deploy-instruks + røyk-test mot capabilities-API.
  // Deploy genererer en ferdig kopierbar bash-snippet basert på
  // storefront_deploy_config og front-slug. Smoke kaller serverens
  // /smoke-test som internt speiler GET /api/storefront/v1/capabilities
  // med X-Front-Slug-headeren. Etter et OK smoke-resultat aktiveres
  // fronten (finalizeMut) og wizarden lukker seg.
  { id: "deploy",     label: "Deploy",               required: false },
  { id: "smoke",      label: "Røyk-test",            required: false },
];

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  customAdminDomain: string | null;
  primaryColor: string | null;
  logoUrl: string | null;
  sslStatus: string | null;
  allowedPaymentMethods: string[] | null;
  emailSenderProfileId: string | null;
  smsSenderProfileId: string | null;
  companyProfileId: string | null;
  whiteLabelConfig: Record<string, unknown> | null;
  provisioningProgress: Record<string, {
    done?: boolean;
    skipped?: boolean;
    completedAt?: string;
    data?: Record<string, unknown>;
  }> | null;
}

// Task #1033 — Form på DNS-provisjoneringsresultatet som lagres på fronten
// (provisioningProgress.dns_subdomain.data). Speiler `DnsProvisionResult` fra
// server/services/dns-provisioner.ts.
type DnsSubdomainStatus = "created" | "exists" | "mismatch" | "skipped" | "failed";
interface DnsSubdomainData {
  provider?: string;
  status?: DnsSubdomainStatus;
  fqdn?: string;
  target?: string;
  recordId?: string;
  error?: string;
}
interface DnsProvisionerStatus {
  provider: "cloudflare" | "vercel" | "noop";
  configured: boolean;
  sampleFqdn: string;
}
interface CompanyProfileRow { id: string; name: string; orgNumber?: string | null; isDefault?: boolean | null }
interface ProfileLite { id: string; name: string }
interface PaymentMethodLite { id: string; code: string; label: string; isActive: boolean | null }

interface Props {
  /** Eksisterende front-id (resume-modus), eller null/undefined for ny. */
  initialFrontId?: string | null;
  /**
   * Task #1496 — Hopp direkte til et bestemt steg ved åpning. Aksepterer
   * enten en `StepId` ("domain", "design", …) eller en `provisioningProgress`-
   * nøkkel ("dns_subdomain" mappes til "domain" siden DNS-re-trigger-panelet
   * lever inne i Domene-steget). Ignoreres når vi oppretter en ny front (uten
   * frontId) — wizarden må starte på "company" da.
   */
  focusStep?: string | null;
  onClose: () => void;
  /** Kalles når en helt ny front er opprettet, slik at parent kan refetche. */
  onCreated?: (frontId: string) => void;
}

// Task #1496 — Map fra `focusStep`-strenger som callers bruker til faktiske
// `StepId`-er i wizarden. `dns_subdomain` peker mot "domain"-steget der
// `DnsProvisioningPanel` (re-trigger-knappen) finnes.
const FOCUS_STEP_MAP: Record<string, StepId> = {
  company: "company",
  domain: "domain",
  dns_subdomain: "domain",
  design: "design",
  payments: "payments",
  mail: "mail",
  import: "import",
  accounting: "accounting",
  deploy: "deploy",
  smoke: "smoke",
};

function stepProgress(front: FrontRow | null, stepId: StepId): { done: boolean; skipped: boolean } {
  const map = front?.provisioningProgress ?? {};
  const entry = map[stepId] ?? {};
  return { done: Boolean(entry.done), skipped: Boolean(entry.skipped) };
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60);
}

export default function FrontProvisioningWizard({ initialFrontId, focusStep, onClose, onCreated }: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  // Task #1496 — Hopp direkte til ønsket steg når wizarden åpnes for en
  // eksisterende front (typisk "domain" via DNS-badge). Ny front (uten
  // initialFrontId) må alltid starte på 0 ("company").
  const initialStepIndex = (() => {
    if (!initialFrontId || !focusStep) return 0;
    const mapped = FOCUS_STEP_MAP[focusStep];
    if (!mapped) return 0;
    const idx = STEPS.findIndex((s) => s.id === mapped);
    return idx >= 0 ? idx : 0;
  })();
  const [stepIndex, setStepIndex] = useState(initialStepIndex);
  const [frontId, setFrontId] = useState<string | null>(initialFrontId ?? null);
  const [error, setError] = useState<string | null>(null);
  // Task #2177 — Auto-resume: når wizarden åpnes for en eksisterende front
  // uten eksplisitt focusStep ("Fortsett oppsett"-knappen sender ingen),
  // hopper vi til første ikke-ferdige (og ikke-skipped) steg så fort
  // provisioningProgress er lastet. Skjer kun én gang per åpning slik at
  // admin fritt kan navigere bakover/fremover etterpå.
  const [autoJumped, setAutoJumped] = useState<boolean>(Boolean(focusStep) || !initialFrontId);

  // Last fronten (kun når frontId finnes).
  const frontQ = useQuery<FrontRow>({
    queryKey: ["/api/admin/fronts", frontId, "wizard"],
    queryFn: () => fetchJson<FrontRow>(`/api/admin/fronts/${frontId}`),
    enabled: !!frontId,
  });
  const front = frontQ.data ?? null;

  useEffect(() => {
    if (autoJumped) return;
    if (!front) return;
    const map = front.provisioningProgress ?? {};
    const firstIncomplete = STEPS.findIndex((s) => {
      const e = map[s.id] ?? {};
      return !e.done && !e.skipped;
    });
    if (firstIncomplete > 0) setStepIndex(firstIncomplete);
    setAutoJumped(true);
  }, [front, autoJumped]);

  const companies = useQuery<CompanyProfileRow[]>({
    queryKey: ["/api/admin/company-profiles"],
    queryFn: () => fetchJson<CompanyProfileRow[]>("/api/admin/company-profiles"),
  });
  const senders = useQuery<ProfileLite[]>({
    queryKey: ["/api/admin/email-sender-profiles"],
    queryFn: () => fetchJson<ProfileLite[]>("/api/admin/email-sender-profiles"),
  });
  const paymentMethods = useQuery<PaymentMethodLite[]>({
    queryKey: ["/api/admin/payment-methods"],
    queryFn: () => fetchJson<PaymentMethodLite[]>("/api/admin/payment-methods"),
  });

  // Steg 1: opprett-mutasjon (POST /api/admin/fronts).
  const [companyForm, setCompanyForm] = useState({ name: "", slug: "", orgNumber: "", companyProfileId: "" });
  useEffect(() => {
    if (!companyForm.slug && companyForm.name) {
      setCompanyForm((p) => ({ ...p, slug: slugify(p.name) }));
    }
  }, [companyForm.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const createMut = useMutation({
    mutationFn: async () => {
      const body = {
        name: companyForm.name.trim(),
        slug: companyForm.slug.trim() || slugify(companyForm.name.trim()),
        companyProfileId: companyForm.companyProfileId || null,
        isActive: false,
      };
      const res = await apiRequest("POST", "/api/admin/fronts", body);
      const created = (await res.json()) as FrontRow;
      // Marker steg "company" som done.
      await apiRequest("PATCH", `/api/admin/fronts/${created.id}/provisioning`, {
        steps: { company: { done: true, data: { ...body, orgNumber: companyForm.orgNumber || null } } },
      });
      return created;
    },
    onSuccess: (created) => {
      setFrontId(created.id);
      onCreated?.(created.id);
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      setStepIndex(1);
    },
    onError: (err: Error) => setError(err.message),
  });

  // Felles patch-mutasjon for steg 2-6.
  const patchMut = useMutation({
    mutationFn: async (input: { stepId: StepId; bodyToFront?: Record<string, unknown>; data?: Record<string, unknown>; skipped?: boolean }) => {
      if (!frontId) throw new Error("Ingen front-id");
      if (input.bodyToFront) {
        await apiRequest("PATCH", `/api/admin/fronts/${frontId}`, input.bodyToFront);
      }
      await apiRequest("PATCH", `/api/admin/fronts/${frontId}/provisioning`, {
        steps: { [input.stepId]: { done: !input.skipped, skipped: !!input.skipped, data: input.data } },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts", frontId, "wizard"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const next = () => setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
  const prev = () => setStepIndex((i) => Math.max(i - 1, 0));

  // Aktiver fronten når alle steg er ferdig + lukk wizarden.
  // Task #2177 — Kalles fra SmokeStep etter et OK røyk-test-resultat
  // (i stedet for fra AccountingStep). Det gir admin sjansen til å se at
  // fronten faktisk svarer på capabilities-kallet før den aktiveres og
  // wizarden lukkes.
  const finalizeMut = useMutation({
    mutationFn: async () => {
      if (!frontId) return;
      await apiRequest("PATCH", `/api/admin/fronts/${frontId}`, { isActive: true });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/me/fronts"] });
      onClose();
    },
  });

  const currentStep = STEPS[stepIndex];

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm grid place-items-center p-4"
      role="dialog"
      aria-modal="true"
      data-testid="modal-front-wizard"
    >
      <div className="w-full max-w-3xl bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: "92vh" }}>
        <header className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-cyan-50 to-white">
          <div>
            <div className="text-[11px] font-mono tracking-[0.18em] uppercase text-cyan-700">Front-provisjonering</div>
            <h2 className="text-lg font-semibold text-slate-800 mt-0.5" data-testid="text-wizard-title">
              {front?.name ?? "Ny front"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-slate-800 text-xl leading-none px-2"
            data-testid="btn-wizard-close"
            aria-label="Lukk"
          >
            ×
          </button>
        </header>

        {/* Task #1033 — Status på auto-DNS-konfigen, slik at admin ser om
            partner-subdomener opprettes automatisk eller om DNS må gjøres
            manuelt. */}
        <AutoDnsBanner />

        {/* Step indikator */}
        <nav className="px-6 py-3 border-b border-slate-100 flex items-center gap-2 overflow-x-auto" aria-label="Wizard-steg">
          {STEPS.map((s, i) => {
            const p = stepProgress(front, s.id);
            const active = i === stepIndex;
            const reachable = i === 0 || frontId !== null;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => reachable && setStepIndex(i)}
                disabled={!reachable}
                className={`text-[11px] px-2.5 py-1.5 rounded-md flex items-center gap-1.5 transition ${
                  active
                    ? "bg-cyan-600 text-white"
                    : p.done
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : p.skipped
                    ? "bg-slate-100 text-slate-500 border border-slate-200"
                    : "bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100"
                } ${!reachable ? "opacity-40 cursor-not-allowed" : ""}`}
                data-testid={`btn-step-${s.id}`}
              >
                <span className="font-mono tabular-nums">{i + 1}</span>
                <span>{s.label}</span>
                {p.done && !active && <span aria-hidden>✓</span>}
                {p.skipped && !active && <span aria-hidden>↷</span>}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 overflow-y-auto p-6">
          {error && (
            <div className="mb-4 text-[12px] bg-red-50 border border-red-200 text-red-700 rounded p-3" data-testid="text-wizard-error">
              {error}
            </div>
          )}

          {currentStep.id === "company" && (
            <CompanyStep
              form={companyForm}
              setForm={setCompanyForm}
              companies={companies.data ?? []}
              existing={front}
              saving={createMut.isPending || patchMut.isPending}
              onSubmit={async () => {
                setError(null);
                if (!frontId) {
                  if (!companyForm.name.trim()) { setError("Navn er påkrevd."); return; }
                  createMut.mutate();
                } else {
                  await patchMut.mutateAsync({
                    stepId: "company",
                    bodyToFront: { name: companyForm.name.trim() || front!.name, companyProfileId: companyForm.companyProfileId || null },
                    data: { ...companyForm },
                  });
                  next();
                }
              }}
            />
          )}

          {currentStep.id === "domain" && front && (
            <DomainStep
              front={front}
              saving={patchMut.isPending}
              onSave={async (data, skipped) => {
                setError(null);
                await patchMut.mutateAsync({ stepId: "domain", data, skipped });
                next();
              }}
            />
          )}

          {currentStep.id === "design" && front && (
            <DesignStep
              front={front}
              saving={patchMut.isPending}
              onSave={async (data, skipped) => {
                setError(null);
                const bodyToFront = skipped ? undefined : {
                  primaryColor: data.primaryColor,
                  logoUrl: data.logoUrl,
                };
                await patchMut.mutateAsync({ stepId: "design", bodyToFront, data, skipped });
                if (!skipped && frontId) {
                  // Patch hvit-merket admin-config separat.
                  await apiRequest("PATCH", `/api/admin/fronts/${frontId}/white-label`, {
                    adminPrimaryColor: data.primaryColor ?? null,
                    adminLogoUrl: data.logoUrl ?? null,
                    adminTagline: (data.adminTagline as string | undefined) ?? null,
                  });
                }
                next();
              }}
            />
          )}

          {currentStep.id === "payments" && front && (
            <PaymentsStep
              front={front}
              paymentMethods={paymentMethods.data ?? []}
              saving={patchMut.isPending}
              onSave={async (selected, skipped) => {
                setError(null);
                await patchMut.mutateAsync({
                  stepId: "payments",
                  bodyToFront: skipped ? undefined : { allowedPaymentMethods: selected },
                  data: { selected },
                  skipped,
                });
                next();
              }}
            />
          )}

          {currentStep.id === "mail" && front && (
            <MailStep
              front={front}
              senders={senders.data ?? []}
              saving={patchMut.isPending}
              onSave={async (senderId, smsSenderId, skipped) => {
                setError(null);
                await patchMut.mutateAsync({
                  stepId: "mail",
                  bodyToFront: skipped ? undefined : {
                    emailSenderProfileId: senderId || null,
                    smsSenderProfileId: smsSenderId || null,
                  },
                  data: { senderId, smsSenderId },
                  skipped,
                });
                next();
              }}
            />
          )}

          {currentStep.id === "import" && front && (
            <ImportStep
              front={front}
              saving={patchMut.isPending}
              onSave={async (data, skipped) => {
                setError(null);
                await patchMut.mutateAsync({ stepId: "import", data, skipped });
                next();
              }}
            />
          )}

          {currentStep.id === "accounting" && front && (
            <AccountingStep
              front={front}
              saving={patchMut.isPending}
              onFinish={async (data, skipped) => {
                setError(null);
                // Task #727 — Hvis admin har huket av "opprett standardlager",
                // lager vi det FØR vi går videre til Deploy-steget. Slik
                // har den nye fronten et lager fra dag én. Vi avbryter
                // hvis warehouse-opprettelsen feiler så admin kan korrigere
                // koden (typisk UNIQUE-conflict på `code`).
                const inv = data.inventory as
                  | { create: boolean; code: string; name: string }
                  | undefined;
                if (inv?.create && frontId) {
                  const r = await fetch("/api/admin/warehouses", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      code: inv.code,
                      name: inv.name,
                      type: "internal",
                      isActive: true,
                      frontId,
                    }),
                  });
                  if (!r.ok) {
                    setError(t("frontProvisioningWizard.kunneOpprette", { awaitrtext: await r.text() }));
                    return;
                  }
                }
                await patchMut.mutateAsync({ stepId: "accounting", data, skipped });
                // Task #2177 — Gå til Deploy-steget i stedet for å aktivere
                // fronten her. Aktivering skjer fra SmokeStep etter at admin
                // har sett at fronten faktisk svarer.
                next();
              }}
            />
          )}

          {currentStep.id === "deploy" && front && (
            <DeployStep
              frontId={front.id}
              saving={patchMut.isPending}
              onSave={async (data, skipped) => {
                setError(null);
                await patchMut.mutateAsync({ stepId: "deploy", data, skipped });
                next();
              }}
            />
          )}

          {currentStep.id === "smoke" && front && (
            <SmokeStep
              frontId={front.id}
              frontSlug={front.slug}
              saving={patchMut.isPending || finalizeMut.isPending}
              onFinish={async (data, skipped) => {
                setError(null);
                await patchMut.mutateAsync({ stepId: "smoke", data, skipped });
                finalizeMut.mutate();
              }}
            />
          )}
        </div>

        <footer className="px-6 py-3 border-t border-slate-100 flex items-center justify-between bg-slate-50">
          <button
            type="button"
            onClick={prev}
            disabled={stepIndex === 0}
            className="text-[12px] text-slate-600 hover:text-slate-900 disabled:opacity-30"
            data-testid="btn-wizard-prev"
          >
            ← Forrige
          </button>
          <div className="text-[11px] font-mono text-slate-500">
            Steg {stepIndex + 1} / {STEPS.length}
          </div>
          <div className="text-[11px] text-slate-500">
            {frontId ? <span className="font-mono">id: {frontId.slice(0, 8)}…</span> : "ikke opprettet ennå"}
          </div>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Steg-komponenter
// ---------------------------------------------------------------------------

interface CompanyForm { name: string; slug: string; orgNumber: string; companyProfileId: string }

function CompanyStep(props: {
  form: CompanyForm;
  setForm: React.Dispatch<React.SetStateAction<CompanyForm>>;
  companies: CompanyProfileRow[];
  existing: FrontRow | null;
  saving: boolean;
  onSubmit: () => void;
}) {
  const { form, setForm, companies, existing, saving, onSubmit } = props;
  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Start med navnet på fronten din (synlig i admin og som branding-tittel) og en kort slug"}
        (brukt i URL-er internt).
      </p>
      <Field label="Navn">
        <input
          type="text"
          value={form.name}
          onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
          placeholder="F.eks. Akme Helse"
          data-testid="input-front-name"
        />
      </Field>
      <Field label="Slug">
        <input
          type="text"
          value={form.slug}
          onChange={(e) => setForm((p) => ({ ...p, slug: slugify(e.target.value) }))}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
          placeholder="akme-helse"
          data-testid="input-front-slug"
        />
      </Field>
      <Field label="Org-nr (valgfritt)">
        <input
          type="text"
          value={form.orgNumber}
          onChange={(e) => setForm((p) => ({ ...p, orgNumber: e.target.value }))}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
          placeholder="999999999"
          data-testid="input-front-orgnr"
        />
      </Field>
      <Field label="Kobl til eksisterende firma-profil (valgfritt)">
        <select
          value={form.companyProfileId}
          onChange={(e) => setForm((p) => ({ ...p, companyProfileId: e.target.value }))}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="select-company-profile"
        >
          <option value="">— Bruk default —</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.isDefault ? " (default)" : ""}</option>
          ))}
        </select>
      </Field>
      <div className="pt-2">
        <button
          type="button"
          onClick={onSubmit}
          disabled={saving || !form.name.trim()}
          className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-step-company-submit"
        >
          {existing ? "Lagre & fortsett" : saving ? "Oppretter …" : "Opprett front & fortsett"}
        </button>
      </div>
    </div>
  );
}

// Backoff-skjema for DNS-polling. DNS-propagering tar typisk 5–30 min, så vi
// starter tett og slakker av; alle verdier i ms.
const DNS_POLL_DELAYS_MS = [5_000, 10_000, 15_000, 20_000, 30_000, 30_000, 60_000, 60_000, 60_000];

interface VerifyResult {
  status: "verified" | "failed" | "pending";
  domain?: string;
  expected: Array<{ type: string; value: string; host?: string }>;
  reason?: string;
  found?: { cname?: string[]; a?: string[] };
}

interface PollState {
  kind: "front" | "admin";
  domain: string;
  attempt: number;     // 0-indeksert antall sjekker fullført
  nonce: number;       // bumpes for å trigge effekt på nytt
  startedAt: number;   // Date.now() — for elapsed-visning
}

// Task #1033 — Topp-banner som viser om auto-DNS er aktivt eller om admin
// må sette opp partner-subdomenet manuelt. Brukes inne i wizard-headeren.
function AutoDnsBanner() {
  const status = useQuery<DnsProvisionerStatus>({
    queryKey: ["/api/admin/fronts/dns-provisioner/status"],
    queryFn: () => fetchJson<DnsProvisionerStatus>("/api/admin/fronts/dns-provisioner/status"),
    staleTime: 60_000,
  });
  if (status.isError) {
    return (
      <div
        className="px-6 py-2 border-b border-slate-100 text-[11px] text-slate-600 bg-slate-50 flex items-center gap-2"
        data-testid="banner-auto-dns-error"
      >
        <span aria-hidden className="inline-flex h-2 w-2 rounded-full bg-slate-400" />
        <span>
          Kunne ikke hente auto-DNS-status. <button
            type="button"
            onClick={() => void status.refetch()}
            className="underline hover:text-slate-900"
            data-testid="btn-auto-dns-retry"
          >{"Prøv igjen"}</button>
        </span>
      </div>
    );
  }
  if (status.isLoading || !status.data) {
    return (
      <div
        className="px-6 py-2 border-b border-slate-100 text-[11px] text-slate-500 bg-slate-50"
        data-testid="banner-auto-dns-loading"
      >
        Sjekker auto-DNS-status …
      </div>
    );
  }
  const { provider, configured } = status.data;
  if (configured) {
    const label = provider === "cloudflare" ? "Cloudflare" : provider === "vercel" ? "Vercel" : provider;
    return (
      <div
        className="px-6 py-2 border-b border-emerald-100 text-[11px] text-emerald-800 bg-emerald-50 flex items-center gap-2"
        data-testid="banner-auto-dns-active"
      >
        <span aria-hidden className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        <span><strong>Auto-DNS aktiv ({label})</strong> {"— partner-subdomener opprettes automatisk når du lager en ny front."}</span>
      </div>
    );
  }
  return (
    <div
      className="px-6 py-2 border-b border-amber-100 text-[11px] text-amber-800 bg-amber-50 flex items-center gap-2"
      data-testid="banner-auto-dns-manual"
    >
      <span aria-hidden className="inline-flex h-2 w-2 rounded-full bg-amber-500" />
      <span><strong>Manuell DNS</strong> — sett <code className="font-mono">DNS_PROVIDER</code> {"for å aktivere auto-opprettelse av partner-subdomener."}</span>
    </div>
  );
}

// Task #1033 — Panel som viser status på auto-DNS-provisjoneringen for
// `<slug>.partner.matrixcore.no` for denne spesifikke fronten, med en
// "Prøv på nytt"-knapp som re-trigger `POST /api/admin/fronts/:id/dns-provision`.
interface DnsProvisioningPanelProps {
  frontId: string;
  entry: { done?: boolean; skipped?: boolean; completedAt?: string; data?: Record<string, unknown> } | undefined;
}
function DnsProvisioningPanel({ frontId, entry }: DnsProvisioningPanelProps) {
  const qc = useQueryClient();
  const data = (entry?.data ?? {}) as DnsSubdomainData;
  const status = data.status;
  const provider = data.provider ?? "ukjent";
  const fqdn = data.fqdn ?? "—";

  const tone: "success" | "warn" | "error" | "neutral" =
    status === "created" || status === "exists" ? "success" :
    status === "skipped" ? "warn" :
    status === "failed" || status === "mismatch" ? "error" :
    "neutral";

  const label =
    status === "created" ? "Opprettet" :
    status === "exists" ? "Finnes allerede" :
    status === "skipped" ? "Hoppet over" :
    status === "failed" ? "Feilet" :
    status === "mismatch" ? "CNAME peker feil" :
    "Ikke kjørt";

  const toneClass =
    tone === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-800" :
    tone === "warn"    ? "bg-amber-50 border-amber-200 text-amber-800" :
    tone === "error"   ? "bg-red-50 border-red-200 text-red-800" :
    "bg-slate-50 border-slate-200 text-slate-600";
  const dotClass =
    tone === "success" ? "bg-emerald-500" :
    tone === "warn"    ? "bg-amber-500" :
    tone === "error"   ? "bg-red-500" :
    "bg-slate-400";

  const retry = useMutation<DnsSubdomainData, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/admin/fronts/${frontId}/dns-provision`);
      return (await res.json()) as DnsSubdomainData;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/api/admin/fronts", frontId, "wizard"] });
    },
  });

  return (
    <div className={`rounded border p-3 text-[12px] ${toneClass}`} data-testid="panel-dns-provisioning">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <span aria-hidden className={`inline-flex h-2.5 w-2.5 mt-1 rounded-full ${dotClass}`} data-testid={`status-dns-provision-${tone}`} />
          <div>
            <div className="font-semibold" data-testid="text-dns-provision-label">
              Auto-DNS (partner-subdomene): {label}
            </div>
            <div className="mt-0.5 opacity-80 font-mono" data-testid="text-dns-provision-fqdn">
              {fqdn} <span className="opacity-60">· provider: {provider}</span>
            </div>
            {data.target && (
              <div className="opacity-70 font-mono">peker mot {data.target}</div>
            )}
            {data.error && (
              <div className="mt-1" data-testid="text-dns-provision-error">
                {data.error}
              </div>
            )}
            {!status && (
              <div className="mt-0.5 opacity-80">
                {"Ingen auto-DNS-kjøring registrert for denne fronten ennå."}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => retry.mutate()}
          disabled={retry.isPending}
          className="text-[11px] bg-slate-800 text-white rounded px-2 py-1 hover:bg-slate-900 disabled:opacity-40 shrink-0"
          data-testid="btn-dns-provision-retry"
        >
          {retry.isPending ? "Prøver …" : "Prøv på nytt"}
        </button>
      </div>
      {retry.isError && (
        <div className="mt-2 text-red-700" data-testid="text-dns-provision-retry-error">
          Kunne ikke trigge DNS-provisjonering: {retry.error.message}
        </div>
      )}
    </div>
  );
}

function DomainStep(props: {
  front: FrontRow;
  saving: boolean;
  onSave: (data: Record<string, unknown>, skipped: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { front, saving, onSave } = props;
  const [domain, setDomain] = useState(front.domain ?? "");
  const [adminDomain, setAdminDomain] = useState(front.customAdminDomain ?? "");
  // Hold styr på HVILKEN av de to inputene som sist ble verifisert, slik at
  // "Be om SSL"-knappen ber om sertifikat for riktig domene.
  const [verifiedKind, setVerifiedKind] = useState<"front" | "admin" | null>(null);
  const [verifiedDomain, setVerifiedDomain] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState<"verify" | "ssl" | null>(null);

  // Live polling-state. Når satt → effekten under fyrer av en POST og scheduler
  // neste runde med eksponentiell backoff. null = ingen aktiv polling.
  const [poll, setPoll] = useState<PollState | null>(null);
  const [nextRunAt, setNextRunAt] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);
  // For å re-rendere countdown ("neste sjekk om Xs"). Tikker hvert sekund så
  // lenge polling er aktiv.
  const [, setTicker] = useState(0);

  const stopPolling = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPoll(null);
    setNextRunAt(null);
    // Viktig: nullstill busy også. Den pågående POSTen kan fortsatt være "in
    // flight" — effektens cleanup setter `cancelled = true` og finally-blokken
    // hopper derfor over `setBusy(null)` for å unngå å rote til UI etter
    // unmount. Når brukeren manuelt stopper polling vil det føre til at
    // verifiser-knappene blir hengende disabled inntil komponenten remountes.
    // Ved å nullstille busy her unngår vi den deadlocken.
    setBusy(null);
  }, []);

  // Rydd opp ved unmount (når brukeren forlater Domene-steget).
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  // Sekund-ticker for countdown-tekst — kun aktiv mens vi poller.
  useEffect(() => {
    if (!poll || nextRunAt === null) return;
    const id = window.setInterval(() => setTicker((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [poll, nextRunAt]);

  // Hovedeffekten: hver gang `poll` (eller .nonce) endres, kjører vi én
  // DNS-sjekk og scheduler neste hvis vi ikke ble verifisert.
  useEffect(() => {
    if (!poll) return;
    let cancelled = false;
    setBusy("verify");
    setNextRunAt(null);

    (async () => {
      try {
        const res = await apiRequest(
          "POST",
          `/api/admin/fronts/${front.id}/domain/verify`,
          { domain: poll.domain, kind: poll.kind },
        );
        const json = (await res.json()) as VerifyResult;
        if (cancelled) return;
        setVerifyResult(json);
        if (json?.status === "verified") {
          setVerifiedKind(poll.kind);
          setVerifiedDomain(poll.domain);
          setPoll(null);
          setNextRunAt(null);
          return;
        }
        // Ikke verifisert ennå — schedule neste runde.
        const idx = Math.min(poll.attempt, DNS_POLL_DELAYS_MS.length - 1);
        const delay = DNS_POLL_DELAYS_MS[idx];
        setNextRunAt(Date.now() + delay);
        timerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          setPoll((p) =>
            p ? { ...p, attempt: p.attempt + 1, nonce: p.nonce + 1 } : p,
          );
        }, delay);
      } catch (err) {
        if (cancelled) return;
        // Hvis kallet feiler hardt (nettverk/etc) — vis som feilet, men la
        // brukeren manuelt re-verifisere. Ikke schedule auto-retry, for da
        // kan vi havne i loop ved 500/timeout.
        setVerifyResult({
          status: "failed",
          expected: [],
          reason: err instanceof Error ? err.message : "Ukjent feil under DNS-sjekk",
        });
        setPoll(null);
        setNextRunAt(null);
      } finally {
        if (!cancelled) setBusy(null);
      }
    })();

    return () => {
      cancelled = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [poll, front.id]);

  // Start (eller restart) DNS-polling for et domene.
  const startVerify = (which: "front" | "admin") => {
    const target = which === "admin" ? adminDomain.trim() : domain.trim();
    if (!target) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setVerifiedKind(null);
    setVerifiedDomain(null);
    setVerifyResult(null);
    setPoll({ kind: which, domain: target, attempt: 0, nonce: 0, startedAt: Date.now() });
  };

  // Manuell "verifiser nå" — hopp over backoff-ventetiden.
  const verifyNow = () => {
    if (!poll) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPoll((p) => (p ? { ...p, nonce: p.nonce + 1 } : p));
  };

  const requestSsl = async () => {
    if (!verifiedKind || !verifiedDomain) return;
    setBusy("ssl");
    try {
      await apiRequest("POST", `/api/admin/fronts/${front.id}/domain/ssl-request`, {
        domain: verifiedDomain,
        kind: verifiedKind,
      });
    } finally {
      setBusy(null);
    }
  };

  // Avled status-badge: når polling er aktiv har vi alltid "Venter på DNS",
  // ellers reflekterer vi siste verifyResult.
  const badge: { tone: "pending" | "verified" | "failed" | "neutral"; label: string; sublabel?: string } = (() => {
    if (poll) {
      const elapsedSec = Math.floor((Date.now() - poll.startedAt) / 1000);
      const countdown = nextRunAt ? Math.max(0, Math.ceil((nextRunAt - Date.now()) / 1000)) : null;
      const sub = busy === "verify"
        ? `Sjekker ${poll.domain} …`
        : countdown !== null
          ? `Neste sjekk om ${countdown}s · ${elapsedSec}s siden start`
          : t("frontProvisioningWizard.venterNesteSjekkS", { elapsedSec: elapsedSec });
      return { tone: "pending", label: "Venter på DNS", sublabel: sub };
    }
    if (!verifyResult) return { tone: "neutral", label: "Ikke verifisert" };
    if (verifyResult.status === "verified") {
      return { tone: "verified", label: "Verifisert", sublabel: verifiedDomain ?? undefined };
    }
    if (verifyResult.status === "pending") {
      return { tone: "pending", label: "Venter på DNS", sublabel: verifyResult.reason };
    }
    return { tone: "failed", label: "Feil — sjekk records", sublabel: verifyResult.reason };
  })();

  const badgeClass =
    badge.tone === "verified" ? "bg-emerald-50 border-emerald-200 text-emerald-800" :
    badge.tone === "pending"  ? "bg-amber-50 border-amber-200 text-amber-800" :
    badge.tone === "failed"   ? "bg-red-50 border-red-200 text-red-800" :
    "bg-slate-50 border-slate-200 text-slate-600";

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        Kunde-domenet er nettsiden brukerne dine treffer. Admin-domenet er valgfritt og lar deg
        gi en hvit-merket admin-URL (f.eks. <code>admin.dittfirma.no</code>).
        {"Etter at du har lagt inn CNAME/A-recorden hos domene-leverandøren, sjekker vi automatisk"}
        med jevne mellomrom (5–60 sekunder) til DNS er ferdig propagert.
      </p>

      {/* Task #1033 — Status og re-trigging av auto-opprettet
          partner-subdomene (`<slug>.partner.matrixcore.no`). */}
      <DnsProvisioningPanel
        frontId={front.id}
        entry={front.provisioningProgress?.dns_subdomain}
      />

      {/* Task #2581 — Ett-klikks auto-DNS-oppsett: foreslår alle records
          (A/CNAME for storefront, SPF/DMARC for e-post) og publiserer
          dem via valgt domeneleverandør i én operasjon. */}
      <AutoDnsSetupPanel
        frontId={front.id}
        onApplied={() => {
          if (poll) verifyNow(); else if (verifiedKind) startVerify(verifiedKind);
        }}
      />

      <Field label="Kunde-domene (front)">
        <div className="flex gap-2">
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="butikk.dittfirma.no"
            className="flex-1 rounded border border-slate-200 px-3 py-2 text-sm font-mono"
            data-testid="input-front-domain"
          />
          <button type="button" onClick={() => startVerify("front")} disabled={!domain.trim() || busy !== null}
            className="text-[12px] bg-slate-800 text-white rounded px-3 hover:bg-slate-900 disabled:opacity-40"
            data-testid="btn-verify-domain">
            {poll?.kind === "front" ? "Polling …" : "Verifiser DNS"}
          </button>
        </div>
      </Field>

      <Field label="Admin-domene (hvit-merket admin) — valgfritt">
        <div className="flex gap-2">
          <input
            type="text"
            value={adminDomain}
            onChange={(e) => setAdminDomain(e.target.value)}
            placeholder="admin.dittfirma.no"
            className="flex-1 rounded border border-slate-200 px-3 py-2 text-sm font-mono"
            data-testid="input-admin-domain"
          />
          <button type="button" onClick={() => startVerify("admin")} disabled={!adminDomain.trim() || busy !== null}
            className="text-[12px] bg-slate-800 text-white rounded px-3 hover:bg-slate-900 disabled:opacity-40"
            data-testid="btn-verify-admin-domain">
            {poll?.kind === "admin" ? "Polling …" : "Verifiser DNS"}
          </button>
        </div>
      </Field>

      {/* Live status-badge — vises så snart vi har startet en sjekk. */}
      {(poll || verifyResult) && (
        <div className={`text-[12px] rounded p-3 border ${badgeClass}`} data-testid="text-verify-result">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <span
                className={`inline-flex h-2.5 w-2.5 mt-1 rounded-full ${
                  badge.tone === "verified" ? "bg-emerald-500" :
                  badge.tone === "pending"  ? "bg-amber-500 animate-pulse" :
                  badge.tone === "failed"   ? "bg-red-500" :
                  "bg-slate-400"
                }`}
                aria-hidden
                data-testid={`status-dns-${badge.tone}`}
              />
              <div>
                <div className="font-semibold" data-testid="text-dns-status-label">
                  {badge.label}{badge.tone === "verified" ? " ✓" : ""}
                </div>
                {badge.sublabel && (
                  <div className="mt-0.5 opacity-80" data-testid="text-dns-status-sublabel">
                    {badge.sublabel}
                  </div>
                )}
              </div>
            </div>
            {poll && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={verifyNow}
                  disabled={busy === "verify"}
                  className="text-[11px] bg-amber-700 text-white rounded px-2 py-1 hover:bg-amber-800 disabled:opacity-40"
                  data-testid="btn-verify-now"
                >
                  {"Verifiser nå"}
                </button>
                <button
                  type="button"
                  onClick={stopPolling}
                  className="text-[11px] bg-white border border-amber-300 text-amber-800 rounded px-2 py-1 hover:bg-amber-100"
                  data-testid="btn-stop-polling"
                >
                  Stopp polling
                </button>
              </div>
            )}
          </div>

          {verifyResult?.expected && verifyResult.expected.length > 0 && (
            <div className="mt-2">
              <div className="text-[11px] uppercase tracking-wider opacity-70">Forventede DNS-poster</div>
              <pre className="mt-1 text-[11px] font-mono whitespace-pre-wrap">
                {verifyResult.expected.map((e) => `${e.type}  →  ${e.value}`).join("\n")}
              </pre>

              {/* Task #2557 — Domeneshop-integrasjon. Vises kun når
                  globale credentials er satt OG records ikke allerede er
                  verifisert. Lar admin opprette/oppdatere records uten å
                  åpne Domeneshop-panelet manuelt. */}
              {verifyResult.status !== "verified" && (
                <DomainApplyPanel
                  fqdn={
                    poll?.domain
                      || verifiedDomain
                      || (domain.trim() || adminDomain.trim())
                  }
                  records={verifyResult.expected}
                  onApplied={() => {
                    if (poll) {
                      verifyNow();
                    } else {
                      startVerify(verifiedKind ?? "front");
                    }
                  }}
                />
              )}
            </div>
          )}

          {!poll && verifyResult?.status === "verified" && verifiedKind && verifiedDomain && (
            <button
              type="button"
              onClick={requestSsl}
              disabled={busy !== null}
              className="mt-2 text-[12px] bg-emerald-700 text-white rounded px-3 py-1 hover:bg-emerald-800 disabled:opacity-40"
              data-testid="btn-request-ssl"
            >
              Be om SSL for {verifiedKind === "admin" ? "admin-domene" : "front-domene"} ({verifiedDomain}) — status: {front.sslStatus ?? "pending"}
            </button>
          )}
        </div>
      )}

      <StepFooter
        canSkip
        disabled={saving}
        onSkip={() => { stopPolling(); onSave({ domain, adminDomain }, true); }}
        onContinue={() => { stopPolling(); onSave({ domain, adminDomain, verifyResult }, false); }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task #2558 — Generisk DomainApplyPanel.
//
// Henter tenantens domeneleverandør-koblinger fra
// /api/admin/domain-providers/connections. Hvis 1+ finnes: viser dropdown
// + apply-knapp. Hvis ingen: faller tilbake til Phase 1 Domeneshop-panelet
// (som selv hides hvis globale DOMENESHOP_TOKEN/SECRET ikke er satt).
// ---------------------------------------------------------------------------

interface DomainConnectionLite {
  id: string;
  provider: string;
  label: string;
  lastTestStatus: "ok" | "failed" | null;
}

interface DomainApplyResult {
  ok: boolean;
  zone?: string;
  error?: string;
  records?: Array<{ host: string; type: string; data: string; action: "created" | "updated" | "unchanged" }>;
}

function DomainApplyPanel({
  fqdn,
  records,
  onApplied,
}: {
  fqdn: string;
  records: Array<{ type: string; value: string }>;
  onApplied: () => void;
}) {
  const [connectionId, setConnectionId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DomainApplyResult | null>(null);

  const connectionsQ = useQuery<{ ok: true; connections: DomainConnectionLite[] }>({
    queryKey: ["/api/admin/domain-providers/connections"],
    queryFn: () => fetchJson<{ ok: true; connections: DomainConnectionLite[] }>("/api/admin/domain-providers/connections"),
    staleTime: 60_000,
  });

  const connections = connectionsQ.data?.connections ?? [];

  // Hold connectionId synkronisert med tilgjengelige koblinger.
  useEffect(() => {
    if (connections.length === 0) { if (connectionId) setConnectionId(""); return; }
    if (!connections.find((c) => c.id === connectionId)) setConnectionId(connections[0].id);
  }, [connections, connectionId]);

  // Nullstill resultat-boble når input endrer seg.
  const inputSig = `${fqdn}::${connectionId}::${records.map((r) => `${r.type}=${r.value}`).join("|")}`;
  useEffect(() => { setResult(null); }, [inputSig]);

  // Fallback til Phase 1 Domeneshop-panel hvis ingen tenant-koblinger er satt opp.
  if (!connectionsQ.isLoading && connections.length === 0) {
    return (
      <>
        <DomeneshopApplyPanel fqdn={fqdn} records={records} onApplied={onApplied} />
        <div className="mt-2 text-[11px] text-slate-500" data-testid="text-domain-providers-link">
          {"Bruker du Cloudflare, GoDaddy eller en annen Domeneshop-konto? "}
          <a
            href="/admin/matrixcore/domene-providere"
            target="_blank"
            rel="noreferrer"
            className="underline hover:no-underline"
          >
            Sett opp en domeneleverandør
          </a>
          {"."}
        </div>
      </>
    );
  }

  if (!fqdn || !fqdn.trim() || records.length === 0) return null;

  const selected = connections.find((c) => c.id === connectionId);

  const apply = async () => {
    if (!connectionId) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await apiRequest("POST", `/api/admin/domain-providers/connections/${connectionId}/apply-dns`, {
        fqdn: fqdn.trim(),
        records: records.map((r) => ({ type: r.type, data: r.value })),
      });
      const json = (await res.json()) as DomainApplyResult;
      setResult(json);
      if (json.ok) setTimeout(onApplied, 2000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setResult({ ok: false, error: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mt-3 border border-cyan-300 bg-cyan-50 rounded p-3"
      data-testid="panel-domain-apply"
    >
      <div className="text-[11px] uppercase tracking-wider text-cyan-900 font-semibold">
        {"Sett DNS via domeneleverandør"}
      </div>
      <div className="text-[12px] text-cyan-900 mt-1">
        {"Velg en kobling og opprett/oppdater recordene direkte fra MatrixCORE."}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select
          value={connectionId}
          onChange={(e) => setConnectionId(e.target.value)}
          className="text-[12px] rounded border border-cyan-300 px-2 py-1 bg-white"
          data-testid="select-domain-connection"
        >
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({c.provider}){c.lastTestStatus === "failed" ? " — feil" : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={apply}
          disabled={busy || !connectionId}
          className="text-[12px] bg-cyan-700 text-white rounded px-3 py-1 hover:bg-cyan-800 disabled:opacity-40"
          data-testid="btn-domain-apply"
        >
          {busy
            ? "Sender …"
            : `Opprett ${records.length} record${records.length > 1 ? "s" : ""} hos ${selected?.label ?? "leverandør"}`}
        </button>
        <a
          href="/admin/matrixcore/domene-providere"
          target="_blank"
          rel="noreferrer"
          className="text-[11px] text-cyan-800 underline hover:no-underline"
        >
          Administrer koblinger
        </a>
      </div>

      {result?.ok && result.records && (
        <div className="mt-2 text-[12px] text-emerald-900" data-testid="text-domain-result">
          <div className="font-medium">{"Ferdig i sone "}<code className="font-mono">{result.zone}</code>:</div>
          <ul className="mt-1 list-disc pl-5 space-y-0.5">
            {result.records.map((r, i) => (
              <li key={i}>
                <code className="font-mono">{r.host} {r.type} → {r.data}</code>{" · "}
                <span className={
                  r.action === "created" ? "text-emerald-700" :
                  r.action === "updated" ? "text-amber-700" :
                  "text-slate-600"
                }>
                  {r.action === "created" ? "opprettet" : r.action === "updated" ? "oppdatert" : "allerede satt"}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-1 text-cyan-900">{"Sjekker DNS på nytt om et øyeblikk …"}</div>
        </div>
      )}

      {result && !result.ok && (
        <div className="mt-2 text-[12px] text-rose-700" data-testid="text-domain-error">
          {"Feil: "}{result.error ?? "ukjent"}
          <button
            type="button"
            onClick={() => setResult(null)}
            className="ml-2 underline hover:no-underline"
            data-testid="btn-domain-reset"
          >
            {"Prøv igjen"}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task #2557 — Phase 1 Domeneshop-panel (globale env-credentials).
// Beholdes som fallback når tenant ikke har egne domeneleverandør-koblinger.
// ---------------------------------------------------------------------------

interface DomeneshopApplyResult {
  ok: boolean;
  zone?: string;
  error?: string;
  records?: Array<{
    host: string;
    type: string;
    data: string;
    action: "created" | "updated" | "unchanged";
  }>;
}

function DomeneshopApplyPanel({
  fqdn,
  records,
  onApplied,
}: {
  fqdn: string;
  records: Array<{ type: string; value: string }>;
  onApplied: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DomeneshopApplyResult | null>(null);

  const statusQ = useQuery<{ configured: boolean }>({
    queryKey: ["/api/admin/domeneshop/status"],
    queryFn: () => fetchJson<{ configured: boolean }>("/api/admin/domeneshop/status"),
    staleTime: 60_000,
  });

  // Nullstill resultat-bobla når input endrer seg slik at vi ikke viser
  // en gammel suksess- eller feilmelding for et annet domene/records-sett.
  // Signaturen er bevisst stringify-basert for å fange dype endringer.
  const inputSig = `${fqdn}::${records.map((r) => `${r.type}=${r.value}`).join("|")}`;
  useEffect(() => { setResult(null); }, [inputSig]);

  // Skjul panelet helt hvis Domeneshop ikke er satt opp eller vi mangler
  // gyldig FQDN — da har det ingen nytte.
  if (!fqdn || !fqdn.trim()) return null;
  if (statusQ.data && !statusQ.data.configured) return null;
  if (records.length === 0) return null;

  const apply = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await apiRequest("POST", "/api/admin/domeneshop/apply-dns", {
        fqdn: fqdn.trim(),
        records: records.map((r) => ({ type: r.type, data: r.value })),
      });
      const json = (await res.json()) as DomeneshopApplyResult;
      setResult(json);
      if (json.ok) {
        // Gi DNS noen sekunder før vi trigger re-verify.
        setTimeout(onApplied, 2000);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // apiRequest kaster med JSON i melding hvis responsen ikke var OK.
      // Vis den rå meldingen — admin vil se Domeneshop sin feiltekst.
      setResult({ ok: false, error: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mt-3 border border-cyan-300 bg-cyan-50 rounded p-3"
      data-testid="panel-domeneshop-apply"
    >
      <div className="text-[11px] uppercase tracking-wider text-cyan-900 font-semibold">
        {"Domeneshop — opprett records automatisk"}
      </div>
      <div className="text-[12px] text-cyan-900 mt-1">
        {"Ligger «"}<code className="font-mono">{fqdn}</code>{"» på Hefner Holdings sin Domeneshop-konto? Da kan vi sette opp DNS-recordene direkte."}
      </div>

      {!result && (
        <button
          type="button"
          onClick={apply}
          disabled={busy || statusQ.isLoading}
          className="mt-2 text-[12px] bg-cyan-700 text-white rounded px-3 py-1 hover:bg-cyan-800 disabled:opacity-40"
          data-testid="btn-domeneshop-apply"
        >
          {busy
            ? "Sender til Domeneshop …"
            : `Opprett ${records.length} record${records.length > 1 ? "s" : ""} i Domeneshop`}
        </button>
      )}

      {result?.ok && result.records && (
        <div className="mt-2 text-[12px] text-emerald-900" data-testid="text-domeneshop-result">
          <div className="font-medium">
            {"Ferdig i sone "}<code className="font-mono">{result.zone}</code>:
          </div>
          <ul className="mt-1 list-disc pl-5 space-y-0.5">
            {result.records.map((r, i) => (
              <li key={i}>
                <code className="font-mono">{r.host} {r.type} → {r.data}</code>{" · "}
                <span className={
                  r.action === "created" ? "text-emerald-700" :
                  r.action === "updated" ? "text-amber-700" :
                  "text-slate-600"
                }>
                  {r.action === "created" ? "opprettet" : r.action === "updated" ? "oppdatert" : "allerede satt"}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-1 text-cyan-900">{"Sjekker DNS på nytt om et øyeblikk …"}</div>
        </div>
      )}

      {result && !result.ok && (
        <div className="mt-2 text-[12px] text-rose-700" data-testid="text-domeneshop-error">
          {"Domeneshop feilet: "}{result.error ?? "ukjent feil"}
          <button
            type="button"
            onClick={() => setResult(null)}
            className="ml-2 underline hover:no-underline"
            data-testid="btn-domeneshop-reset"
          >
            {"Prøv igjen"}
          </button>
        </div>
      )}
    </div>
  );
}

function DesignStep(props: {
  front: FrontRow;
  saving: boolean;
  onSave: (data: Record<string, unknown>, skipped: boolean) => Promise<void>;
}) {
  const { front, saving, onSave } = props;
  const wl = (front.whiteLabelConfig ?? {}) as Record<string, string | null | undefined>;
  const [primaryColor, setPrimaryColor] = useState<string>(front.primaryColor ?? "#0891B2");
  const [logoUrl, setLogoUrl] = useState<string>(front.logoUrl ?? "");
  const [adminTagline, setAdminTagline] = useState<string>(wl.adminTagline ?? "");

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Primærfargen brukes på knapper, lenker og branding-aksenter — både i butikken og i hvit-merket admin."}
      </p>
      <Field label={"Primærfarge"}>
        <div className="flex items-center gap-2">
          <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)}
            className="w-12 h-9 rounded border border-slate-200" data-testid="input-primary-color" />
          <input type="text" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)}
            className="flex-1 rounded border border-slate-200 px-3 py-2 text-sm font-mono"
            data-testid="input-primary-color-hex" />
        </div>
      </Field>
      <Field label="Logo-URL">
        <input type="url" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://cdn.dittfirma.no/logo.svg"
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="input-logo-url" />
      </Field>
      <Field label="Tagline i hvit-merket admin (valgfritt)">
        <input type="text" value={adminTagline} onChange={(e) => setAdminTagline(e.target.value)}
          placeholder="F.eks. Drevet av Akme Helse"
          maxLength={120}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="input-admin-tagline" />
      </Field>

      {logoUrl && (
        <div className="border border-slate-200 rounded p-3 bg-slate-50">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">{"Forhåndsvisning"}</div>
          <div className="flex items-center gap-3">
            <img src={logoUrl} alt="" className="h-8" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
            <span className="text-sm font-medium" style={{ color: primaryColor }}>{front.name}</span>
          </div>
        </div>
      )}

      <StepFooter
        canSkip
        disabled={saving}
        onSkip={() => onSave({ primaryColor, logoUrl, adminTagline }, true)}
        onContinue={() => onSave({ primaryColor, logoUrl, adminTagline }, false)}
      />
    </div>
  );
}

function PaymentsStep(props: {
  front: FrontRow;
  paymentMethods: PaymentMethodLite[];
  saving: boolean;
  onSave: (selected: string[], skipped: boolean) => Promise<void>;
}) {
  const { front, paymentMethods, saving, onSave } = props;
  const [selected, setSelected] = useState<string[]>(front.allowedPaymentMethods ?? []);
  const toggle = (code: string) => setSelected((p) => p.includes(code) ? p.filter((c) => c !== code) : [...p, code]);
  const active = paymentMethods.filter((m) => m.isActive);

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        Velg hvilke betalingsmetoder denne fronten skal tilby. Tom liste = arver default.
      </p>
      {active.length === 0 ? (
        <div className="text-[12px] text-slate-500 py-2">{"Ingen aktive betalingsmetoder — sett dem opp i bakside-wizarden først."}</div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {active.map((m) => (
            <label key={m.id} className={`flex items-center gap-2 border rounded p-3 cursor-pointer ${selected.includes(m.code) ? "border-cyan-500 bg-cyan-50" : "border-slate-200"}`}
              data-testid={`option-payment-${m.code}`}>
              <input type="checkbox" checked={selected.includes(m.code)} onChange={() => toggle(m.code)} />
              <span className="text-sm">{m.label}</span>
            </label>
          ))}
        </div>
      )}
      <StepFooter
        canSkip
        disabled={saving}
        onSkip={() => onSave(selected, true)}
        onContinue={() => onSave(selected, false)}
      />
    </div>
  );
}

function MailStep(props: {
  front: FrontRow;
  senders: ProfileLite[];
  saving: boolean;
  onSave: (senderId: string, smsSenderId: string, skipped: boolean) => Promise<void>;
}) {
  const { front, senders, saving, onSave } = props;
  const [senderId, setSenderId] = useState<string>(front.emailSenderProfileId ?? "");
  const [smsSenderId, setSmsSenderId] = useState<string>(front.smsSenderProfileId ?? "");
  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Velg hvilken avsender-profil (e-post) som skal brukes når denne fronten sender ordrebekreftelser"}
        {"og påminnelser. SMS-avsender er valgfri og brukes til transaksjonelle SMS-er"}
        (f.eks. "pakken er klar til henting").
      </p>
      <Field label="E-post avsender-profil">
        <select value={senderId} onChange={(e) => setSenderId(e.target.value)}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="select-sender-profile">
          <option value="">— Bruk default —</option>
          {senders.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="SMS-avsender (Twilio sender-ID eller alfanumerisk navn) — valgfritt">
        <input
          type="text"
          value={smsSenderId}
          onChange={(e) => setSmsSenderId(e.target.value)}
          maxLength={64}
          placeholder="F.eks. AkmeHelse eller +4799999999"
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
          data-testid="input-sms-sender"
        />
        <p className="text-[11px] text-slate-500 mt-1">
          {"Norske sendere må enten være forhåndsregistrert (alfanumerisk, maks 11 tegn)"}
          {"eller et innkjøpt nummer i Twilio-konsollen."}
        </p>
      </Field>
      <StepFooter
        canSkip
        disabled={saving}
        onSkip={() => onSave(senderId, smsSenderId, true)}
        onContinue={() => onSave(senderId, smsSenderId, false)}
      />
    </div>
  );
}

function AccountingStep(props: {
  front: FrontRow;
  saving: boolean;
  onFinish: (data: Record<string, unknown>, skipped: boolean) => Promise<void>;
}) {
  const { front, saving, onFinish } = props;
  const [system, setSystem] = useState<string>("");
  // Task #727 — Standardlager for partner-fronten. Default "av"; admin kan
  // hake av og redigere kode/navn før vi sender med wizard-finalize.
  const slugBase = front.slug || (front.name ? front.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") : "front");
  const [createInventory, setCreateInventory] = useState(false);
  const [invCode, setInvCode] = useState(`${slugBase}-lager`.slice(0, 64));
  const [invName, setInvName] = useState(`${front.name || "Partner"} – Hovedlager`);
  const inventoryPayload = createInventory
    ? { create: true, code: invCode.trim(), name: invName.trim() }
    : { create: false };
  const inventoryInvalid = createInventory && (!invCode.trim() || !invName.trim());
  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Velg eventuelt regnskapssystem du vil koble til. Selve OAuth-flyten gjøres senere fra"}
        Regnskap-modulen — her registrerer vi bare valget.
      </p>
      <Field label="Regnskapssystem">
        <select value={system} onChange={(e) => setSystem(e.target.value)}
          className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
          data-testid="select-accounting-system">
          <option value="">— Ikke koble enda —</option>
          <option value="tripletex">Tripletex</option>
          <option value="fiken">Fiken</option>
          <option value="poweroffice">PowerOffice GO</option>
          <option value="visma">Visma eAccounting</option>
        </select>
      </Field>

      {/* Task #727 — Standardlager for partner-front. */}
      <div className="border border-slate-200 rounded p-3 bg-slate-50/40 space-y-3">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={createInventory}
            onChange={(e) => setCreateInventory(e.target.checked)}
            className="mt-0.5"
            data-testid="checkbox-create-inventory"
          />
          <span className="text-[12px] text-slate-700">
            <span className="font-medium">{"Opprett standardlager for denne fronten"}</span>
            <span className="block text-slate-500 mt-0.5">
              Lager opprettes med <code className="bg-slate-100 px-1 rounded">front_id</code> satt
              {"til denne fronten, så lavt-lager-varsler i nattrapporten splittes på riktig partner"}
              {"istedenfor å arves til default-fronten."}
            </span>
          </span>
        </label>
        {createInventory && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lager-kode (unik)">
              <input
                type="text"
                value={invCode}
                onChange={(e) => setInvCode(e.target.value)}
                maxLength={64}
                className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
                data-testid="input-inventory-code"
              />
            </Field>
            <Field label="Lager-navn">
              <input
                type="text"
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                maxLength={200}
                className="w-full rounded border border-slate-200 px-3 py-2 text-sm"
                data-testid="input-inventory-name"
              />
            </Field>
          </div>
        )}
      </div>

      <div className="pt-2 flex items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => onFinish({ system, inventory: inventoryPayload }, true)}
          disabled={saving || inventoryInvalid}
          className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-2"
          data-testid="btn-step-accounting-skip"
        >
          {"Hopp over & fullfør"}
        </button>
        <button
          type="button"
          onClick={() => onFinish({ system, inventory: inventoryPayload }, false)}
          disabled={saving || inventoryInvalid}
          className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-step-accounting-finish"
        >
          {saving ? "Lagrer …" : "Lagre & gå til deploy"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task #2177 — DeployStep: viser kopierbar bash-snippet for å starte
// storefront-prosessen. Vi henter snippet fra serveren slik at vi alltid
// reflekterer den lagrede `storefront_deploy_config` (admin-base, dist-dir).
// ---------------------------------------------------------------------------

interface DeploySnippetResponse {
  frontId: string;
  frontSlug: string;
  env: Record<string, string>;
  bash: string;
  envFile: string;
  adminBaseUrlConfigured: boolean;
}

function DeployStep(props: {
  frontId: string;
  saving: boolean;
  onSave: (data: Record<string, unknown>, skipped: boolean) => Promise<void>;
}) {
  const { frontId, saving, onSave } = props;
  const [copiedBash, setCopiedBash] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);
  const snippetQ = useQuery<DeploySnippetResponse>({
    queryKey: ["/api/admin/fronts", frontId, "deploy-snippet"],
    queryFn: () => fetchJson<DeploySnippetResponse>(`/api/admin/fronts/${frontId}/deploy-snippet`),
  });
  const data = snippetQ.data;

  async function copy(text: string, kind: "bash" | "env") {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === "bash") { setCopiedBash(true); setTimeout(() => setCopiedBash(false), 1500); }
      else { setCopiedEnv(true); setTimeout(() => setCopiedEnv(false), 1500); }
    } catch { /* clipboard kan være blokkert i iframe — admin kopierer manuelt */ }
  }

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Kopier denne snippet-en til drift / deployment-targetet. Variablene plukkes fra "}
        <code className="bg-slate-100 px-1 rounded">storefront_deploy_config</code>
        {" og overstyres med slugen til den nye fronten."}
      </p>

      {snippetQ.isLoading && (
        <div className="text-[12px] text-slate-500" data-testid="status-deploy-loading">{"Laster snippet …"}</div>
      )}
      {snippetQ.isError && (
        <div className="text-[12px] text-rose-600" data-testid="status-deploy-error">
          {"Kunne ikke laste deploy-snippet. Prøv igjen eller hopp over."}
        </div>
      )}

      {data && (
        <>
          {!data.adminBaseUrlConfigured && (
            <div className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2" data-testid="warn-deploy-admin-base">
              {"Admin-base-URL er ikke satt i Storefront deploy-konfigurasjonen. Sett den under Storefront → Deploy før du kjører snippet-en."}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-slate-600 uppercase tracking-wide">{"Bash-snippet"}</label>
              <button
                type="button"
                onClick={() => copy(data.bash, "bash")}
                className="text-[11px] border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
                data-testid="btn-copy-deploy-bash"
              >
                {copiedBash ? "Kopiert" : "Kopier"}
              </button>
            </div>
            <pre
              className="text-[11px] font-mono bg-slate-900 text-slate-100 rounded p-3 overflow-x-auto whitespace-pre"
              data-testid="text-deploy-bash"
            >{data.bash}</pre>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-slate-600 uppercase tracking-wide">{".env-format"}</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    // Last ned som .env-fil slik at admin kan dra rett inn i
                    // deploy-targetet uten å copy/paste fra DOM-en.
                    const blob = new Blob([data.envFile], { type: "text/plain;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${data.frontSlug}.env`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  }}
                  className="text-[11px] border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
                  data-testid="btn-download-deploy-env"
                >
                  {"Last ned .env"}
                </button>
                <button
                  type="button"
                  onClick={() => copy(data.envFile, "env")}
                  className="text-[11px] border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
                  data-testid="btn-copy-deploy-env"
                >
                  {copiedEnv ? "Kopiert" : "Kopier"}
                </button>
              </div>
            </div>
            <pre
              className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto whitespace-pre"
              data-testid="text-deploy-env"
            >{data.envFile}</pre>
          </div>
        </>
      )}

      <div className="pt-2 flex items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => onSave({ skipped: true }, true)}
          disabled={saving}
          className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-2"
          data-testid="btn-step-deploy-skip"
        >
          {"Hopp over"}
        </button>
        <button
          type="button"
          onClick={() => onSave({ confirmed: true, copiedBash, copiedEnv }, false)}
          disabled={saving || !data}
          className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-step-deploy-next"
        >
          {saving ? "Lagrer …" : "Jeg har deployet — fortsett"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task #2177 — SmokeStep: kaller serverens /smoke-test som internt speiler
// GET /api/storefront/v1/capabilities med X-Front-Slug-headeren. Viser
// resultatet (features-katalogen). Admin må trykke "Kjør test" minst én
// gang før "Fullfør & aktiver" er tilgjengelig.
// ---------------------------------------------------------------------------

interface SmokeTestResponse {
  ok: boolean;
  frontId: string;
  frontSlug: string;
  features?: Record<string, boolean>;
  enabledCount?: number;
  totalCount?: number;
  checkedAt?: string;
  error?: string;
}

function SmokeStep(props: {
  frontId: string;
  frontSlug: string;
  saving: boolean;
  onFinish: (data: Record<string, unknown>, skipped: boolean) => Promise<void>;
}) {
  const { frontId, frontSlug, saving, onFinish } = props;
  const [result, setResult] = useState<SmokeTestResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  async function runSmoke() {
    setRunning(true);
    setErrMsg(null);
    try {
      const r = await fetch(`/api/admin/fronts/${frontId}/smoke-test`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      const body = (await r.json().catch(() => null)) as SmokeTestResponse | null;
      if (!body) {
        setErrMsg("Tomt svar fra serveren");
        setResult(null);
      } else {
        setResult(body);
        if (!body.ok) setErrMsg(body.error ?? "Røyk-test feilet");
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
      setResult(null);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Vi kaller "}
        <code className="bg-slate-100 px-1 rounded">GET /api/storefront/v1/capabilities</code>
        {" med "}
        <code className="bg-slate-100 px-1 rounded">X-Front-Slug: {frontSlug}</code>
        {" for å bekrefte at fronten svarer og at features er på plass før vi aktiverer den."}
      </p>

      <div>
        <button
          type="button"
          onClick={() => { void runSmoke(); }}
          disabled={running}
          className="text-sm bg-slate-800 text-white rounded px-3 py-2 hover:bg-slate-900 disabled:opacity-40"
          data-testid="btn-run-smoke-test"
        >
          {running ? "Kjører …" : (result ? "Kjør på nytt" : "Kjør røyk-test")}
        </button>
      </div>

      {errMsg && (
        <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="status-smoke-error">
          {errMsg}
        </div>
      )}

      {result?.ok && result.features && (
        <div className="border border-emerald-200 bg-emerald-50/40 rounded p-3" data-testid="status-smoke-ok">
          <div className="text-[12px] text-emerald-800 font-medium mb-2">
            {"Fronten svarer "}
            <span className="font-mono">{`(${result.enabledCount}/${result.totalCount} features aktive)`}</span>
          </div>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
            {Object.entries(result.features).slice(0, 20).map(([k, v]) => (
              <li key={k} className="flex items-center gap-1.5" data-testid={`smoke-feature-${k}`}>
                <span className={`inline-block w-2 h-2 rounded-full ${v ? "bg-emerald-500" : "bg-slate-300"}`} aria-hidden="true" />
                <code className="text-slate-700">{k}</code>
              </li>
            ))}
          </ul>
          {Object.keys(result.features).length > 20 && (
            <div className="text-[11px] text-slate-500 mt-2">
              {`+ ${Object.keys(result.features).length - 20} flere …`}
            </div>
          )}
        </div>
      )}

      <div className="pt-2 flex items-center gap-2 justify-end">
        {/* Task #2177 — "Fullfør & aktiver" er låst til et OK smoke-resultat
            er på plass; aktivering uten verifisering er ikke mulig herfra.
            Admin kan fortsatt lukke wizarden uten å aktivere fronten;
            fronten forblir inaktiv og dukker opp under "Fortsett oppsett". */}
        <p className="text-[11px] text-slate-500 mr-auto" data-testid="text-smoke-gate-note">
          {result?.ok
            ? "Fronten svarte — du kan nå aktivere."
            : "Kjør røyk-testen og få et OK-svar før du kan aktivere."}
        </p>
        <button
          type="button"
          onClick={() => onFinish({ smokeResult: result }, false)}
          disabled={saving || !result?.ok}
          className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-step-smoke-finish"
        >
          {saving ? "Aktiverer …" : "Fullfør & aktiver front"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task #741 — ImportStep: importer fra eksisterende WooCommerce/Shopify-butikk.
// Eier-rolle på fronten kreves (eller superadmin); valideres server-side.
// ---------------------------------------------------------------------------

type ImportPlatform = "woocommerce" | "shopify";

interface ImportPreview {
  products: number;
  customers: number;
  orders: number;
  categories: number;
}

interface ImportProgress {
  productsImported: number; productsFailed: number;
  customersImported: number; customersFailed: number;
  ordersImported: number; ordersFailed: number;
  categoriesImported: number; categoriesFailed: number;
  currentStage?: string;
  currentMessage?: string;
}

interface ImportFailedRow { entity: string; externalId: string; error: string }

interface StoreImportJobView {
  id: string;
  platform: ImportPlatform;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled";
  scope: { products: boolean; customers: boolean; orders: boolean; categories: boolean };
  sourceUrl: string;
  previewSnapshot: ImportPreview | null;
  progress: ImportProgress;
  failedRowSamples: ImportFailedRow[];
  attempts: number;
  errorMessage: string | null;
  summary: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

function ImportStep(props: {
  front: FrontRow;
  saving: boolean;
  onSave: (data: Record<string, unknown>, skipped: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { front, saving, onSave } = props;
  const qc = useQueryClient();
  const [platform, setPlatform] = useState<ImportPlatform>("woocommerce");
  // Woo
  const [wooUrl, setWooUrl] = useState("");
  const [wooKey, setWooKey] = useState("");
  const [wooSecret, setWooSecret] = useState("");
  // Shopify
  const [shopDomain, setShopDomain] = useState("");
  const [shopToken, setShopToken] = useState("");

  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<"test" | "preview" | "start" | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  // `previewCacheId` er det stabile id-et serveren returnerer fra /preview.
  // Vi bruker DET når vi senere kaller /start, slik at lookup-en ikke kan
  // bomme pga. ulik URL-normalisering mellom client og server (f.eks.
  // Shopify shop-domene vs. full URL).
  const [previewCacheId, setPreviewCacheId] = useState<string | null>(null);
  const [scope, setScope] = useState({
    products: true, customers: true, orders: true, categories: true,
  });
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  // Polling-spørring for jobben (rask intervall mens den kjører).
  const jobQ = useQuery<StoreImportJobView>({
    queryKey: ["/api/admin/store-import/jobs", activeJobId],
    queryFn: () => fetchJson<StoreImportJobView>(`/api/admin/store-import/jobs/${activeJobId}`),
    enabled: !!activeJobId,
    refetchInterval: (q) => {
      const data = q.state.data as StoreImportJobView | undefined;
      if (!data) return 3000;
      return data.status === "running" || data.status === "pending" ? 3000 : false;
    },
  });
  const job = jobQ.data ?? null;

  function buildPayload() {
    if (platform === "woocommerce") {
      return {
        platform: "woocommerce" as const,
        creds: { baseUrl: wooUrl.trim(), consumerKey: wooKey.trim(), consumerSecret: wooSecret.trim() },
      };
    }
    return {
      platform: "shopify" as const,
      creds: { shopDomain: shopDomain.trim(), accessToken: shopToken.trim() },
    };
  }

  async function handleTest() {
    setTestMsg(null);
    setBusy("test");
    try {
      const r = await apiRequest("POST", "/api/admin/store-import/test", buildPayload());
      const j = await r.json() as { ok: boolean; message?: string; storeName?: string; wcVersion?: string };
      if (j.ok) {
        setTestMsg(`OK — ${j.storeName ?? "tilkobling verifisert"}${j.wcVersion ? ` (WC ${j.wcVersion})` : ""}`);
      } else {
        setTestMsg( t("frontProvisioningWizard.feilJmessageUkjentfeil", { jmessage__ukjentfeil: j.message ?? "ukjent feil" }));
      }
    } catch (e) {
      setTestMsg( t("frontProvisioningWizard.feilEinstanceoferror", { einstanceofError_eme: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  async function handlePreview() {
    setTestMsg(null);
    setBusy("preview");
    try {
      const r = await apiRequest("POST", "/api/admin/store-import/preview", { frontId: front.id, ...buildPayload() });
      const j = await r.json() as {
        ok: boolean; message?: string;
        preview?: ImportPreview; cacheId?: string; sourceUrl?: string; storeName?: string;
      };
      if (!j.ok) {
        setTestMsg( t("frontProvisioningWizard.feilJmessageKunneikkeh", { jmessage__kunneikkeh: j.message ?? "kunne ikke hente preview" }));
        return;
      }
      setPreview(j.preview ?? null);
      setPreviewCacheId(j.cacheId ?? null);
      setTestMsg(`Klar for import${j.storeName ? ` — ${j.storeName}` : ""}.`);
    } catch (e) {
      setTestMsg( t("frontProvisioningWizard.feilEinstanceoferror", { einstanceofError_eme: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  async function handleStart() {
    if (!preview || !previewCacheId) return;
    setBusy("start");
    setTestMsg(null);
    try {
      const r = await apiRequest("POST", "/api/admin/store-import/start", {
        frontId: front.id,
        platform,
        cacheId: previewCacheId,
        scope,
      });
      const j = await r.json() as StoreImportJobView;
      setActiveJobId(j.id);
      // Forhåndsfyll cache for å unngå tom 1. render.
      qc.setQueryData(["/api/admin/store-import/jobs", j.id], j);
    } catch (e) {
      setTestMsg( t("frontProvisioningWizard.feilEinstanceoferror", { einstanceofError_eme: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  async function handleRetry() {
    if (!activeJobId) return;
    try {
      const r = await apiRequest("POST", `/api/admin/store-import/jobs/${activeJobId}/retry`, {});
      const j = await r.json() as StoreImportJobView;
      qc.setQueryData(["/api/admin/store-import/jobs", activeJobId], j);
    } catch (e) {
      setTestMsg( t("frontProvisioningWizard.feilEinstanceoferror", { einstanceofError_eme: e instanceof Error ? e.message : String(e) }));
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    try {
      const r = await apiRequest("POST", `/api/admin/store-import/jobs/${activeJobId}/cancel`, {});
      const j = await r.json() as StoreImportJobView;
      qc.setQueryData(["/api/admin/store-import/jobs", activeJobId], j);
    } catch (e) {
      setTestMsg( t("frontProvisioningWizard.feilEinstanceoferror", { einstanceofError_eme: e instanceof Error ? e.message : String(e) }));
    }
  }

  const credsOk = platform === "woocommerce"
    ? wooUrl.trim().length > 0 && wooKey.trim().length > 0 && wooSecret.trim().length > 0
    : shopDomain.trim().length > 0 && shopToken.trim().length > 0;

  // Vises mens en jobb er aktiv eller akkurat fullført.
  if (activeJobId && job) {
    return <ImportJobView
      job={job}
      onRetry={handleRetry}
      onCancel={handleCancel}
      onContinue={() => onSave({ jobId: activeJobId, status: job.status }, false)}
      onSkip={() => onSave({ jobId: activeJobId, status: job.status }, true)}
      saving={saving}
    />;
  }

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">
        {"Hvis du allerede har en butikk på WooCommerce eller Shopify, kan vi importere"}
        {"produkter, kategorier, kunder og ordrer direkte. Importen kjører i bakgrunnen"}
        {"og kan følges i drift-konsollen. Importerte rader får en kilde-merkelapp slik"}
        {"at re-import oppdaterer i stedet for å duplisere."}
      </p>
      <div className="text-[11px] bg-amber-50 border border-amber-200 rounded p-2 text-amber-800">
        Bare front-eieren (eller superadmin) kan starte en import. Andre admin-roller
        ser kun status i etterkant.
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPlatform("woocommerce")}
          className={`text-[12px] px-3 py-1.5 rounded ${platform === "woocommerce" ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-700"}`}
          data-testid="btn-import-platform-woo"
        >
          WooCommerce
        </button>
        <button
          type="button"
          onClick={() => setPlatform("shopify")}
          className={`text-[12px] px-3 py-1.5 rounded ${platform === "shopify" ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-700"}`}
          data-testid="btn-import-platform-shopify"
        >
          Shopify
        </button>
      </div>

      {platform === "woocommerce" ? (
        <div className="space-y-3">
          <Field label="Butikk-URL (https://din.butikk.no)">
            <input
              type="url"
              value={wooUrl}
              onChange={(e) => setWooUrl(e.target.value)}
              className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
              placeholder="https://min-butikk.no"
              data-testid="input-import-woo-url"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Consumer key (ck_…)">
              <input
                type="text"
                value={wooKey}
                onChange={(e) => setWooKey(e.target.value)}
                className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
                data-testid="input-import-woo-key"
              />
            </Field>
            <Field label="Consumer secret (cs_…)">
              <input
                type="password"
                value={wooSecret}
                onChange={(e) => setWooSecret(e.target.value)}
                className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
                data-testid="input-import-woo-secret"
              />
            </Field>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Shop-domene (xxx.myshopify.com)">
            <input
              type="text"
              value={shopDomain}
              onChange={(e) => setShopDomain(e.target.value)}
              className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
              placeholder="min-butikk.myshopify.com"
              data-testid="input-import-shopify-domain"
            />
          </Field>
          <Field label="Admin API access token (shpat_…)">
            <input
              type="password"
              value={shopToken}
              onChange={(e) => setShopToken(e.target.value)}
              className="w-full rounded border border-slate-200 px-3 py-2 text-sm font-mono"
              data-testid="input-import-shopify-token"
            />
          </Field>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleTest}
          disabled={!credsOk || busy !== null}
          className="text-[12px] bg-slate-200 text-slate-800 rounded px-3 py-1.5 hover:bg-slate-300 disabled:opacity-40"
          data-testid="btn-import-test"
        >
          {busy === "test" ? "Tester …" : "Test tilkobling"}
        </button>
        <button
          type="button"
          onClick={handlePreview}
          disabled={!credsOk || busy !== null}
          className="text-[12px] bg-cyan-600 text-white rounded px-3 py-1.5 hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-import-preview"
        >
          {busy === "preview" ? "Henter forhåndsvisning …" : "Test og forhåndsvis"}
        </button>
        {testMsg && (
          <div className="text-[11px] text-slate-700 ml-2" data-testid="text-import-status">{testMsg}</div>
        )}
      </div>

      {preview && (
        <div className="border border-slate-200 rounded p-3 bg-slate-50">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-2">Funnet i kilde-butikken</div>
          <div className="grid grid-cols-4 gap-3 text-center text-sm">
            <ScopeCounter label={"Produkter"} count={preview.products} on={scope.products} onToggle={(v) => setScope((p) => ({ ...p, products: v }))} testId="check-import-scope-products" />
            <ScopeCounter label="Kategorier" count={preview.categories} on={scope.categories} onToggle={(v) => setScope((p) => ({ ...p, categories: v }))} testId="check-import-scope-categories" />
            <ScopeCounter label={"Kunder"} count={preview.customers} on={scope.customers} onToggle={(v) => setScope((p) => ({ ...p, customers: v }))} testId="check-import-scope-customers" />
            <ScopeCounter label="Ordrer" count={preview.orders} on={scope.orders} onToggle={(v) => setScope((p) => ({ ...p, orders: v }))} testId="check-import-scope-orders" />
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={handleStart}
              disabled={busy !== null}
              className="text-[12px] bg-emerald-600 text-white rounded px-3 py-1.5 hover:bg-emerald-700 disabled:opacity-40"
              data-testid="btn-import-start"
            >
              {busy === "start" ? "Starter import …" : "Start import"}
            </button>
          </div>
        </div>
      )}

      <div className="pt-2 flex items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => onSave({ skipped: true }, true)}
          disabled={saving}
          className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-2"
          data-testid="btn-step-import-skip"
        >
          Hopp over import
        </button>
        <button
          type="button"
          onClick={() => onSave({ skipped: false }, false)}
          disabled={saving}
          className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-step-import-continue"
        >
          {"Fortsett uten å vente"}
        </button>
      </div>
    </div>
  );
}

function ScopeCounter(props: { label: string; count: number; on: boolean; onToggle: (v: boolean) => void; testId: string }) {
  return (
    <label className={`block rounded border p-2 cursor-pointer transition ${props.on ? "border-cyan-400 bg-white" : "border-slate-200 bg-slate-100 opacity-60"}`}>
      <input
        type="checkbox"
        checked={props.on}
        onChange={(e) => props.onToggle(e.target.checked)}
        className="float-right"
        data-testid={props.testId}
      />
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{props.label}</div>
      <div className="text-lg font-mono tabular-nums text-slate-800">{props.count.toLocaleString("no-NO")}</div>
    </label>
  );
}

function ImportJobView(props: {
  job: StoreImportJobView;
  onRetry: () => void;
  onCancel: () => void;
  onContinue: () => void;
  onSkip: () => void;
  saving: boolean;
}) {
  const { t } = useTranslation();
  const { job, onRetry, onCancel, onContinue, onSkip, saving } = props;
  const total = job.previewSnapshot
    ? job.previewSnapshot.products + job.previewSnapshot.customers + job.previewSnapshot.orders + job.previewSnapshot.categories
    : 0;
  const done = job.progress.productsImported + job.progress.customersImported + job.progress.ordersImported + job.progress.categoriesImported;
  const failed = job.progress.productsFailed + job.progress.customersFailed + job.progress.ordersFailed + job.progress.categoriesFailed;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : (job.status === "succeeded" ? 100 : 0);

  return (
    <div className="space-y-3" data-testid="view-import-job">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
            {job.platform === "woocommerce" ? "WooCommerce" : "Shopify"} · {job.sourceUrl}
          </div>
          <div className="text-sm text-slate-800 mt-0.5" data-testid="text-import-job-status">
            Status: <span className="font-mono">{job.status}</span>
            {job.attempts > 1 && <span className="ml-2 text-[11px] text-slate-500">{t("frontProvisioningWizard.forsoekNr", { n: job.attempts })}</span>}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-slate-500">{done.toLocaleString("no-NO")} av {total.toLocaleString("no-NO")}</div>
          <div className="w-48 h-2 bg-slate-200 rounded mt-1 overflow-hidden">
            <div
              className={`h-full transition-all ${job.status === "failed" ? "bg-red-500" : job.status === "succeeded" ? "bg-emerald-500" : "bg-cyan-500"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>

      {job.progress.currentMessage && (
        <div className="text-[11px] text-slate-600 italic">{job.progress.currentMessage}</div>
      )}

      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        <Stat label={"Produkter"} ok={job.progress.productsImported} fail={job.progress.productsFailed} />
        <Stat label="Kategorier" ok={job.progress.categoriesImported} fail={job.progress.categoriesFailed} />
        <Stat label={"Kunder"} ok={job.progress.customersImported} fail={job.progress.customersFailed} />
        <Stat label="Ordrer" ok={job.progress.ordersImported} fail={job.progress.ordersFailed} />
      </div>

      {job.errorMessage && (
        <div className="text-[11px] bg-red-50 border border-red-200 text-red-700 rounded p-2" data-testid="text-import-job-error">
          {job.errorMessage}
        </div>
      )}

      {job.summary && (
        <div className="text-[12px] bg-emerald-50 border border-emerald-200 text-emerald-800 rounded p-2" data-testid="text-import-job-summary">
          {job.summary}
        </div>
      )}

      {failed > 0 && job.failedRowSamples.length > 0 && (
        <details className="text-[11px] bg-amber-50 border border-amber-200 rounded p-2">
          <summary className="cursor-pointer text-amber-800">Vis {Math.min(failed, job.failedRowSamples.length)} feil-eksempler</summary>
          <ul className="mt-2 space-y-1 font-mono">
            {job.failedRowSamples.map((r, i) => (
              <li key={i}><span className="text-slate-500">{r.entity} #{r.externalId}:</span> {r.error}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="pt-2 flex items-center gap-2 justify-end">
        {job.status === "failed" && (
          <button
            type="button"
            onClick={onRetry}
            className="text-[12px] bg-amber-600 text-white rounded px-3 py-1.5 hover:bg-amber-700"
            data-testid="btn-import-retry"
          >
            {"Prøv på nytt"}
          </button>
        )}
        {(job.status === "running" || job.status === "pending") && (
          <button
            type="button"
            onClick={onCancel}
            className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-1.5"
            data-testid="btn-import-cancel"
          >
            {"Avbryt"}
          </button>
        )}
        <button
          type="button"
          onClick={onSkip}
          disabled={saving}
          className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-2"
          data-testid="btn-import-skip-finish"
        >
          Hopp over og fortsett
        </button>
        <button
          type="button"
          onClick={onContinue}
          disabled={saving}
          className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
          data-testid="btn-import-continue"
        >
          {job.status === "succeeded" ? "Ferdig — fortsett" : "Fortsett (importen kjører i bakgrunnen)"}
        </button>
      </div>
    </div>
  );
}

function Stat(props: { label: string; ok: number; fail: number }) {
  return (
    <div className="border border-slate-200 rounded p-2 bg-white">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{props.label}</div>
      <div className="text-sm font-mono tabular-nums text-slate-800 mt-0.5">{props.ok.toLocaleString("no-NO")}</div>
      {props.fail > 0 && <div className="text-[10px] text-red-600 font-mono">{props.fail} feilet</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpere
// ---------------------------------------------------------------------------

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function StepFooter(props: { canSkip: boolean; disabled: boolean; onSkip: () => void; onContinue: () => void }) {
  return (
    <div className="pt-2 flex items-center gap-2 justify-end">
      {props.canSkip && (
        <button
          type="button"
          onClick={props.onSkip}
          disabled={props.disabled}
          className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-2"
          data-testid="btn-step-skip"
        >
          Hopp over
        </button>
      )}
      <button
        type="button"
        onClick={props.onContinue}
        disabled={props.disabled}
        className="bg-cyan-600 text-white rounded px-4 py-2 text-sm hover:bg-cyan-700 disabled:opacity-40"
        data-testid="btn-step-continue"
      >
        {"Lagre & fortsett"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task #2581 — AutoDnsSetupPanel: ett-klikks preview + apply av alle DNS-records
// for en front. Bruker tenantens domeneleverandør-koblinger.
// ---------------------------------------------------------------------------

interface AutoDnsPlannedRecord {
  host: string;
  type: string;
  data: string;
  ttl?: number;
  purpose: string;
  category: "storefront" | "admin" | "email";
}
interface AutoDnsPreviewGroup {
  fqdn: string;
  records: AutoDnsPlannedRecord[];
  zoneFound: boolean;
  zone: { zone: string; zoneId?: string } | null;
}
interface AutoDnsPreview {
  ok: boolean;
  provider: string;
  plan: {
    frontId: string;
    fqdn: string | null;
    adminFqdn: string | null;
    records: AutoDnsPlannedRecord[];
    byFqdn: AutoDnsPreviewGroup[];
    warnings: string[];
  };
}

function AutoDnsSetupPanel({ frontId, onApplied }: { frontId: string; onApplied: () => void }) {
  const [open, setOpen] = useState(false);
  const [connectionId, setConnectionId] = useState<string>("");
  const [includeEmail, setIncludeEmail] = useState(true);
  const [preview, setPreview] = useState<AutoDnsPreview | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applyResult, setApplyResult] = useState<{ ok: boolean; results: Array<{ fqdn: string; ok: boolean; error?: string }> } | null>(null);

  const connectionsQ = useQuery<{ ok: true; connections: DomainConnectionLite[] }>({
    queryKey: ["/api/admin/domain-providers/connections"],
    queryFn: () => fetchJson<{ ok: true; connections: DomainConnectionLite[] }>("/api/admin/domain-providers/connections"),
    staleTime: 60_000,
  });
  const connections = connectionsQ.data?.connections ?? [];

  useEffect(() => {
    if (connections.length === 0) { if (connectionId) setConnectionId(""); return; }
    if (!connections.find((c) => c.id === connectionId)) setConnectionId(connections[0].id);
  }, [connections, connectionId]);

  const runPreview = async () => {
    if (!connectionId) return;
    setBusy("preview"); setError(null); setApplyResult(null);
    try {
      const res = await apiRequest("POST", `/api/admin/domain-providers/fronts/${frontId}/auto-dns/preview`, {
        connectionId, includeEmail,
      });
      const json = (await res.json()) as AutoDnsPreview & { error?: string };
      if (!json.ok) throw new Error(json.error ?? "Klarte ikke bygge plan");
      setPreview(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(null); }
  };

  const apply = async () => {
    if (!connectionId) return;
    setBusy("apply"); setError(null);
    try {
      const res = await apiRequest("POST", `/api/admin/domain-providers/fronts/${frontId}/auto-dns/apply`, {
        connectionId, includeEmail,
      });
      const json = (await res.json()) as { ok: boolean; results: Array<{ fqdn: string; ok: boolean; error?: string }>; error?: string };
      setApplyResult(json);
      if (json.ok) setTimeout(onApplied, 1500);
      else if (!json.results) throw new Error(json.error ?? "Apply feilet");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(null); }
  };

  if (connectionsQ.isLoading) return null;
  if (connections.length === 0) {
    return (
      <div className="rounded border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-600" data-testid="panel-auto-dns-empty">
        Tips: Sett opp en{" "}
        <a href="/admin/matrixcore/domene-providere" className="underline hover:no-underline" target="_blank" rel="noreferrer">
          domeneleverandør-kobling
        </a>{" "}for å publisere alle DNS-records (A/CNAME, SPF, DMARC) med ett klikk.
      </div>
    );
  }

  return (
    <div className="rounded border border-cyan-300 bg-cyan-50 p-3" data-testid="panel-auto-dns">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <div className="text-[12px] uppercase tracking-wider text-cyan-900 font-semibold">Auto-DNS-oppsett</div>
          <div className="text-[12px] text-cyan-900 mt-0.5">
            Foreslår og publiserer A/CNAME for storefront og admin, samt SPF/DMARC for e-post — alt i én operasjon.
          </div>
        </div>
        <button
          type="button"
          onClick={() => { setOpen((v) => !v); if (!open) void runPreview(); }}
          className="text-[12px] bg-cyan-700 text-white rounded px-3 py-1.5 hover:bg-cyan-800"
          data-testid="btn-auto-dns-toggle"
        >
          {open ? "Skjul" : "Foreslå records"}
        </button>
      </div>

      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-[12px] text-cyan-900">
              Leverandør
              <select
                value={connectionId}
                onChange={(e) => { setConnectionId(e.target.value); setPreview(null); }}
                className="ml-2 rounded border border-cyan-300 bg-white px-2 py-1 text-[12px]"
                data-testid="select-auto-dns-connection"
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-cyan-900 inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={includeEmail}
                onChange={(e) => { setIncludeEmail(e.target.checked); setPreview(null); }}
                data-testid="checkbox-auto-dns-email"
              />
              Inkluder SPF/DMARC for e-post
            </label>
            <button
              type="button"
              onClick={runPreview}
              disabled={busy !== null || !connectionId}
              className="text-[12px] bg-white border border-cyan-300 text-cyan-800 rounded px-3 py-1 hover:bg-cyan-100 disabled:opacity-40"
              data-testid="btn-auto-dns-preview"
            >
              {busy === "preview" ? "Beregner …" : "Beregn på nytt"}
            </button>
          </div>

          {error && <div className="text-[12px] text-rose-700" data-testid="text-auto-dns-error">{error}</div>}

          {preview && (
            <div className="space-y-2">
              {preview.plan.warnings.length > 0 && (
                <div className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2" data-testid="text-auto-dns-warnings">
                  {preview.plan.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}
              {preview.plan.byFqdn.length === 0 && (
                <div className="text-[12px] text-slate-600">Ingen records å foreslå.</div>
              )}
              {preview.plan.byFqdn.map((g) => (
                <div key={g.fqdn} className="rounded border border-cyan-200 bg-white p-2" data-testid={`group-auto-dns-${g.fqdn}`}>
                  <div className="text-[12px] font-semibold text-slate-800">
                    {g.fqdn}{" "}
                    {g.zoneFound
                      ? <span className="text-emerald-700">— sone funnet</span>
                      : <span className="text-rose-700">— sone IKKE funnet hos {preview.provider}</span>}
                  </div>
                  <table className="mt-1 w-full text-[11px] font-mono">
                    <thead className="text-slate-500">
                      <tr><th className="text-left">Type</th><th className="text-left">Host</th><th className="text-left">Data</th><th className="text-left">Formål</th></tr>
                    </thead>
                    <tbody>
                      {g.records.map((r, i) => (
                        <tr key={i} className="align-top">
                          <td className="pr-2 py-0.5">{r.type}</td>
                          <td className="pr-2 py-0.5">{r.host}</td>
                          <td className="pr-2 py-0.5 break-all">{r.data}</td>
                          <td className="pr-2 py-0.5 text-slate-500 font-sans">{r.purpose}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

              {preview.plan.records.length > 0 && (
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={apply}
                    disabled={busy !== null || !preview.plan.byFqdn.some((g) => g.zoneFound)}
                    className="text-[12px] bg-emerald-700 text-white rounded px-3 py-1.5 hover:bg-emerald-800 disabled:opacity-40"
                    data-testid="btn-auto-dns-apply"
                  >
                    {busy === "apply" ? "Publiserer …" : "Publiser alle records"}
                  </button>
                </div>
              )}
            </div>
          )}

          {applyResult && (
            <div className="rounded border border-emerald-200 bg-emerald-50 p-2 text-[12px]" data-testid="text-auto-dns-apply-result">
              {applyResult.results.map((r) => (
                <div key={r.fqdn} className={r.ok ? "text-emerald-800" : "text-rose-800"}>
                  {r.fqdn}: {r.ok ? "OK" : `Feil — ${r.error}`}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
