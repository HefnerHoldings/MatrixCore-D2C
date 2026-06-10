// Front-administrasjon — opprett, rediger, slett, sett som default.
// Full T1-versjon med branding, profil-bindinger (firma/tracking/avsender),
// tillatte betalingsmetoder og default-checkout-type.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, Card, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { LoadingPanel, ErrorBanner, describeError, AdminEmptyState } from "../shared/_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { FrontUsageHistoryChart } from "@/components/admin/FrontUsageHistoryChart";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  hostAliases: string[] | null;
  primaryColor: string | null;
  logoUrl: string | null;
  brandingExtra: Record<string, unknown> | null;
  companyProfileId: string | null;
  trackingProfileId: string | null;
  emailSenderProfileId: string | null;
  smsSenderProfileId: string | null;
  allowedPaymentMethods: string[] | null;
  defaultCheckoutType: string | null;
  isDefault: boolean;
  isActive: boolean;
  // Task #2175 — eksplisitt «catch-all»-flagg for default-fronten.
  isCatchAll?: boolean;
  sslStatus?: string | null;
  createdAt: string;
  // Task #1496 — DNS-status hentes fra `provisioningProgress.dns_subdomain.data.status`
  // slik at admin ser auto-DNS-tilstanden direkte i front-listen uten å åpne wizarden.
  provisioningProgress: Record<string, {
    done?: boolean;
    skipped?: boolean;
    completedAt?: string;
    data?: Record<string, unknown>;
  }> | null;
}

// Task #1496 — Tolker `dns_subdomain.data.status` til et lite badge i tabellen.
// `skipped` (noop / dev) returnerer null så det ikke støyer i lista.
type DnsBadgeStatus = "ok" | "failed" | "mismatch" | "pending";
function readDnsStatus(f: FrontRow): { status: DnsBadgeStatus; raw: string } | null {
  const entry = f.provisioningProgress?.dns_subdomain;
  if (!entry) return null;
  const raw = typeof entry.data?.status === "string" ? (entry.data.status as string) : "";
  if (raw === "skipped") return null;
  if (raw === "created" || raw === "exists") return { status: "ok", raw };
  if (raw === "failed") return { status: "failed", raw };
  if (raw === "mismatch") return { status: "mismatch", raw };
  // Har en oppføring (f.eks. patch uten data.status enda) — vis som pending.
  return { status: "pending", raw: raw || "ukjent" };
}

interface ProfileLite { id: string; name: string; isDefault?: boolean | null }
interface PaymentMethodLite { id: string; code: string; label: string; isActive: boolean | null }

const CHECKOUT_TYPES: Array<{ v: string; label: string; desc: string }> = [
  { v: "standard", label: "Standard checkout", desc: "Full kassen med alle steg." },
  { v: "express",  label: "Ekspress",          desc: "1-klikk for gjenkjente kunder." },
  { v: "embedded", label: "Innebygd",          desc: "Iframe/widget på landingsside." },
];

interface FrontFormState {
  name: string;
  slug: string;
  domain: string;
  hostAliases: string;            // komma-separert i UI
  primaryColor: string;
  logoUrl: string;
  // Task #710 — Portal-shell-farger lagres på `brandingExtra` i jsonb.
  // Tom streng = ikke satt (arver default-mørk i portal-bundlen).
  portalBg: string;
  portalCard: string;
  portalCardDeep: string;
  // Task #1032 — Tekst-/muted-/border-farger så lys-shell får riktig
  // kontrast. Samme «tom = arver default-mørk»-konvensjon som over.
  portalText: string;
  portalTextMuted: string;
  portalBorder: string;
  // Holder hele brandingExtra-objektet så vi ikke mister felt vi ikke
  // kjenner til (f.eks. headingFont, fonts, faviconUrl) når vi lagrer.
  brandingExtra: Record<string, unknown>;
  companyProfileId: string;       // "" = arv default
  trackingProfileId: string;
  emailSenderProfileId: string;
  smsSenderProfileId: string;
  allowedPaymentMethods: string[]; // tom = arv default
  defaultCheckoutType: string;
  isActive: boolean;
  // Task #2175 — eksplisitt «catch-all»-flagg for default-fronten.
  isCatchAll: boolean;
}

// Task #710 + #1032 — Preset-paletter for portal-shell. Admin kan velge
// "Mørk"/"Lys" med ett klikk eller skrive inn egne hex-verdier. Lys-
// preset-en fyller også inn passende tekst-/muted-/border-farger så
// lys bakgrunn ikke ender med default-hvit tekst (lavkontrast).
const PORTAL_SHELL_PRESETS: Record<"dark" | "light", {
  bg: string; card: string; deep: string;
  text: string; textMuted: string; border: string;
}> = {
  dark:  {
    bg: "#0C0C0C", card: "#242424", deep: "#1A1A1A",
    text: "#FFFFFF", textMuted: "#A8A29E", border: "#292524",
  },
  light: {
    bg: "#F7F6F2", card: "#FFFFFF", deep: "#EFEDE7",
    text: "#1F2937", textMuted: "#64748B", border: "#E5E7EB",
  },
};

const EMPTY_FORM: FrontFormState = {
  name: "", slug: "", domain: "", hostAliases: "",
  primaryColor: "#0891B2", logoUrl: "",
  portalBg: "", portalCard: "", portalCardDeep: "",
  portalText: "", portalTextMuted: "", portalBorder: "",
  brandingExtra: {},
  companyProfileId: "", trackingProfileId: "",
  emailSenderProfileId: "", smsSenderProfileId: "",
  allowedPaymentMethods: [],
  defaultCheckoutType: "standard",
  isActive: true,
  isCatchAll: false,
};

function readHexFromExtra(extra: Record<string, unknown> | null, key: string): string {
  const v = extra?.[key];
  return typeof v === "string" ? v : "";
}

function frontToForm(f: FrontRow): FrontFormState {
  const extra = (f.brandingExtra ?? {}) as Record<string, unknown>;
  return {
    name: f.name,
    slug: f.slug,
    domain: f.domain ?? "",
    hostAliases: (f.hostAliases ?? []).join(", "),
    primaryColor: f.primaryColor ?? "#0891B2",
    logoUrl: f.logoUrl ?? "",
    portalBg: readHexFromExtra(extra, "portalBg"),
    portalCard: readHexFromExtra(extra, "portalCard"),
    portalCardDeep: readHexFromExtra(extra, "portalCardDeep"),
    portalText: readHexFromExtra(extra, "portalText"),
    portalTextMuted: readHexFromExtra(extra, "portalTextMuted"),
    portalBorder: readHexFromExtra(extra, "portalBorder"),
    brandingExtra: extra,
    companyProfileId: f.companyProfileId ?? "",
    trackingProfileId: f.trackingProfileId ?? "",
    emailSenderProfileId: f.emailSenderProfileId ?? "",
    smsSenderProfileId: f.smsSenderProfileId ?? "",
    allowedPaymentMethods: f.allowedPaymentMethods ?? [],
    defaultCheckoutType: f.defaultCheckoutType ?? "standard",
    isActive: f.isActive,
    isCatchAll: f.isCatchAll === true,
  };
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function mergedBrandingExtra(form: FrontFormState): Record<string, unknown> {
  // Behold alle ukjente brandingExtra-felt og oppdater bare shell-fargene
  // basert på form-state. Tom streng eller ugyldig hex => fjern feltet
  // slik at portalen faller tilbake til default-mørk.
  const out: Record<string, unknown> = { ...(form.brandingExtra ?? {}) };
  for (const [key, raw] of [
    ["portalBg", form.portalBg],
    ["portalCard", form.portalCard],
    ["portalCardDeep", form.portalCardDeep],
    ["portalText", form.portalText],
    ["portalTextMuted", form.portalTextMuted],
    ["portalBorder", form.portalBorder],
  ] as const) {
    const trimmed = raw.trim();
    if (trimmed && HEX_RE.test(trimmed)) {
      out[key] = trimmed;
    } else {
      delete out[key];
    }
  }
  return out;
}

function formToBody(form: FrontFormState) {
  return {
    name: form.name,
    slug: form.slug,
    domain: form.domain.trim() || null,
    hostAliases: form.hostAliases.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    primaryColor: form.primaryColor || null,
    logoUrl: form.logoUrl.trim() || null,
    brandingExtra: mergedBrandingExtra(form),
    companyProfileId: form.companyProfileId || null,
    trackingProfileId: form.trackingProfileId || null,
    emailSenderProfileId: form.emailSenderProfileId || null,
    smsSenderProfileId: form.smsSenderProfileId || null,
    allowedPaymentMethods: form.allowedPaymentMethods,
    defaultCheckoutType: form.defaultCheckoutType,
    isActive: form.isActive,
    isCatchAll: form.isCatchAll,
  };
}

export default function Fronts() {
  const qc = useQueryClient();
  const fronts = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontRow[]>("/api/admin/fronts"),
  });
  const companies = useQuery<ProfileLite[]>({
    queryKey: ["/api/admin/company-profiles"],
    queryFn: () => fetchJson<ProfileLite[]>("/api/admin/company-profiles"),
  });
  const trackings = useQuery<ProfileLite[]>({
    queryKey: ["/api/admin/tracking-profiles"],
    queryFn: () => fetchJson<ProfileLite[]>("/api/admin/tracking-profiles"),
  });
  const senders = useQuery<ProfileLite[]>({
    queryKey: ["/api/admin/email-sender-profiles"],
    queryFn: () => fetchJson<ProfileLite[]>("/api/admin/email-sender-profiles"),
  });
  const paymentMethods = useQuery<PaymentMethodLite[]>({
    queryKey: ["/api/admin/payment-methods"],
    queryFn: () => fetchJson<PaymentMethodLite[]>("/api/admin/payment-methods"),
  });

  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [usageFrontId, setUsageFrontId] = useState<string | null>(null);
  const [form, setForm] = useState<FrontFormState>(EMPTY_FORM);
  // Task #2175 — Slett-flow viser FK-preview før admin må bekrefte med ?force=true.
  const [deletingFront, setDeletingFront] = useState<FrontRow | null>(null);

  // Task #2175 — Helse-sammendrag.
  const health = useQuery<FrontHealthSummary>({
    queryKey: ["/api/admin/fronts/health-summary"],
    queryFn: () => fetchJson<FrontHealthSummary>("/api/admin/fronts/health-summary"),
  });
  // Task #2251 — Avsenderprofil-helse per front (advarer når en
  // ikke-default-front faller tilbake til Ditt Produkt-avsender).
  const brandHealth = useQuery<FrontBrandHealth>({
    queryKey: ["/api/admin/health/front-brand"],
    queryFn: () => fetchJson<FrontBrandHealth>("/api/admin/health/front-brand"),
  });
  const cleanupOverridesMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/fronts/cleanup-feature-overrides", {});
      return res.json() as Promise<{ removed: number; perKey: Array<{ key: string; removed: number }> }>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts/health-summary"] });
    },
  });
  const editing = useMemo(() => {
    if (editingId && editingId !== "new") return fronts.data?.find((f) => f.id === editingId) ?? null;
    return null;
  }, [editingId, fronts.data]);

  // Sync form state when opening modal
  useEffect(() => {
    if (editingId === "new") setForm(EMPTY_FORM);
    else if (editing) setForm(frontToForm(editing));
  }, [editingId, editing]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const body = formToBody(form);
      if (editingId === "new") {
        const res = await apiRequest("POST", "/api/admin/fronts", body);
        return res.json();
      } else if (editingId) {
        const res = await apiRequest("PATCH", `/api/admin/fronts/${editingId}`, body);
        return res.json();
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/health/front-brand"] });
      setEditingId(null);
    },
  });

  const setDefaultMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/fronts/${id}/set-default`, {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/health/front-brand"] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (args: { id: string }) => {
      const res = await apiRequest("DELETE", `/api/admin/fronts/${args.id}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts/health-summary"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/health/front-brand"] });
      setDeletingFront(null);
    },
  });

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Fronter"]}
      pageTitle="Fronter"
      pageSubtitle="Kunde-vendte enheter (nettbutikk, landings-merker, partnere)"
      nav={matrixcoreNav("fronts")}
      accent={accent}
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: null } }));
              }
            }}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-create-front"
          >
            + Ny front (wizard)
          </button>
          <button
            type="button"
            onClick={() => setEditingId("new")}
            className="text-sm border border-slate-300 text-slate-700 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-create-front-flat"
          >
            {"Hurtig-opprett"}
          </button>
        </div>
      }
    >
      {fronts.isLoading && <LoadingPanel label={"Laster fronter …"} />}
      {fronts.error && <ErrorBanner title="Kunne ikke hente fronter" detail={describeError(fronts.error)} onRetry={() => fronts.refetch()} />}

      {/* Task #2175 — Helse-widget for fronter (mangler domene, ssl=failed,
           override-tellinger). Vises øverst så admin ser oppryddingsbehov med en gang. */}
      {health.data && (
        <FrontHealthCard
          summary={health.data}
          onCleanupOverrides={() => cleanupOverridesMut.mutate()}
          cleanupPending={cleanupOverridesMut.isPending}
          cleanupResult={cleanupOverridesMut.data ?? null}
        />
      )}

      {/* Task #2251 — Advarsel for fronter uten egen avsenderprofil.
           Task #2255 — "Koble avsender" åpner en inline-velger (kun
           emailSenderProfileId) i stedet for hele front-redigeringsmodalen. */}
      {brandHealth.data && (
        <FrontBrandHealthCard
          data={brandHealth.data}
          senders={senders.data ?? []}
          onEdit={(id) => setEditingId(id)}
        />
      )}

      {/* Task #2175 — FK-aware slett-bekreftelse. */}
      {deletingFront && (
        <FrontDeleteModal
          front={deletingFront}
          onCancel={() => setDeletingFront(null)}
          onConfirm={() => deleteMut.mutate({ id: deletingFront.id })}
          pending={deleteMut.isPending}
          error={deleteMut.error ? describeError(deleteMut.error as Error) : null}
        />
      )}

      {usageFrontId && (
        <FrontUsageModal
          frontId={usageFrontId}
          frontName={fronts.data?.find((f) => f.id === usageFrontId)?.name}
          frontSlug={fronts.data?.find((f) => f.id === usageFrontId)?.slug}
          onClose={() => setUsageFrontId(null)}
        />
      )}

      {editingId !== null && (
        <FrontEditorModal
          form={form}
          setForm={setForm}
          isNew={editingId === "new"}
          frontId={editingId && editingId !== "new" ? editingId : null}
          companies={companies.data ?? []}
          trackings={trackings.data ?? []}
          senders={senders.data ?? []}
          paymentMethods={paymentMethods.data ?? []}
          saving={saveMut.isPending}
          error={saveMut.error ? describeError(saveMut.error as Error) : null}
          onCancel={() => setEditingId(null)}
          onSubmit={() => saveMut.mutate()}
        />
      )}

      {fronts.data && (
        <Card title="Alle fronter" subtitle={`${fronts.data.length} totalt`}>
          {fronts.data.length === 0 ? (
            <AdminEmptyState />
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Navn</th>
                  <th className="text-left">Slug</th>
                  <th className="text-left">Domene</th>
                  <th className="text-left">DNS</th>
                  <th className="text-left">Checkout</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {fronts.data.map((f) => (
                  <tr key={f.id} className="border-b border-slate-50 last:border-0" data-testid={`row-front-${f.id}`}>
                    <td className="py-3 font-medium text-slate-800">
                      <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ background: f.primaryColor ?? "#94a3b8" }} />
                      {f.name}
                    </td>
                    <td className="font-mono text-[11px] text-slate-500">{f.slug}</td>
                    <td className="text-[12px] text-slate-600">
                      {f.domain ?? "—"}
                      {(f.hostAliases?.length ?? 0) > 0 && (
                        <div className="text-[10px] text-slate-400 mt-0.5">+{f.hostAliases!.length} alias</div>
                      )}
                    </td>
                    <td className="text-[12px]">
                      {(() => {
                        const dns = readDnsStatus(f);
                        if (!dns) {
                          return <span className="text-[10px] text-slate-300">—</span>;
                        }
                        const tone =
                          dns.status === "ok" ? "ok"
                          : dns.status === "failed" ? "crit"
                          : dns.status === "mismatch" ? "warn"
                          : "neutral";
                        const label =
                          dns.status === "ok" ? "DNS OK"
                          : dns.status === "failed" ? "DNS feilet"
                          : dns.status === "mismatch" ? "DNS mismatch"
                          : "DNS venter";
                        const title =
                          dns.status === "ok" ? "Auto-DNS er på plass. Klikk for å åpne wizarden."
                          : dns.status === "failed" ? "Auto-DNS feilet. Klikk for å åpne wizarden og re-trigge."
                          : dns.status === "mismatch" ? "Auto-DNS-record peker feil. Klikk for å åpne wizarden og re-trigge."
                          : "Auto-DNS er ikke fullført ennå. Klikk for å åpne wizarden.";
                        return (
                          <button
                            type="button"
                            title={title}
                            onClick={() => {
                              if (typeof window !== "undefined") {
                                window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: f.id, focusStep: "dns_subdomain" } }));
                              }
                            }}
                            className="inline-flex items-center hover:opacity-80"
                            data-testid={`btn-dns-status-${f.id}`}
                          >
                            <StatusPill tone={tone}>{label}</StatusPill>
                          </button>
                        );
                      })()}
                    </td>
                    <td className="text-[12px] text-slate-600 font-mono">{f.defaultCheckoutType ?? "standard"}</td>
                    <td>
                      {f.isDefault && <StatusPill tone="warn">Default</StatusPill>}
                      {!f.isDefault && f.isActive && <StatusPill tone="ok">Aktiv</StatusPill>}
                      {!f.isActive && <StatusPill tone="neutral">Inaktiv</StatusPill>}
                    </td>
                    <td className="text-right space-x-2">
                      {/* Task #2177 — "Fortsett oppsett" vises kun når
                          fronten har faktiske uferdige steg i
                          `provisioningProgress` (minst ett steg er
                          påbegynt, og minst ett steg er hverken `done`
                          eller `skipped`). Det skiller "halvferdig
                          wizard" fra fronter som er bevisst inaktive
                          (f.eks. midlertidig pauset). */}
                      {(() => {
                        const progress = f.provisioningProgress ?? {};
                        const entries = Object.values(progress);
                        if (entries.length === 0) return false;
                        const hasIncomplete = entries.some((e) => !e.done && !e.skipped);
                        const hasAnyTouch = entries.some((e) => e.done || e.skipped);
                        return hasIncomplete && hasAnyTouch;
                      })() && (
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof window !== "undefined") {
                              window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: f.id } }));
                            }
                          }}
                          className="text-[11px] bg-cyan-600 text-white rounded px-2 py-1 hover:bg-cyan-700"
                          data-testid={`btn-resume-wizard-${f.id}`}
                        >
                          Fortsett oppsett
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof window !== "undefined") {
                            window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: f.id } }));
                          }
                        }}
                        className="text-[11px] border border-cyan-200 text-cyan-700 rounded px-2 py-1 hover:bg-cyan-50"
                        data-testid={`btn-wizard-${f.id}`}
                      >
                        Wizard
                      </button>
                      <a
                        href={`/api/admin/fronts/${f.id}/brand-kit`}
                        download
                        className="inline-block text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                        data-testid={`btn-brand-kit-${f.id}`}
                      >
                        Brand-kit
                      </a>
                      <button
                        type="button"
                        onClick={() => setUsageFrontId(f.id)}
                        className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                        data-testid={`btn-usage-${f.id}`}
                      >
                        Forbruk 12 md
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(f.id)}
                        className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                        data-testid={`btn-edit-${f.id}`}
                      >
                        {"Rediger"}
                      </button>
                      {!f.isDefault && (
                        <>
                          <button
                            type="button"
                            onClick={() => setDefaultMut.mutate(f.id)}
                            disabled={setDefaultMut.isPending}
                            className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                            data-testid={`btn-set-default-${f.id}`}
                          >
                            Sett som default
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingFront(f)}
                            disabled={deleteMut.isPending}
                            className="text-[11px] border border-red-200 text-red-700 rounded px-2 py-1 hover:bg-red-50"
                            data-testid={`btn-delete-${f.id}`}
                          >
                            {"Slett"}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </NerveShell>
  );
}

interface EditorProps {
  form: FrontFormState;
  setForm: React.Dispatch<React.SetStateAction<FrontFormState>>;
  isNew: boolean;
  // Task #2797 — Front-id sendes inn så vi kan hente tilgjengelighets-
  // historikk for eksisterende fronter. Null for nye fronter.
  frontId: string | null;
  companies: ProfileLite[];
  trackings: ProfileLite[];
  senders: ProfileLite[];
  paymentMethods: PaymentMethodLite[];
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: () => void;
}

function FrontEditorModal(props: EditorProps) {
  const { form, setForm, isNew, frontId, companies, trackings, senders, paymentMethods, saving, error, onCancel, onSubmit } = props;

  const togglePm = (code: string) => {
    setForm((f) => ({
      ...f,
      allowedPaymentMethods: f.allowedPaymentMethods.includes(code)
        ? f.allowedPaymentMethods.filter((c) => c !== code)
        : [...f.allowedPaymentMethods, code],
    }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm grid place-items-center p-6 overflow-y-auto" onClick={onCancel}>
      <div className="bg-white rounded-lg max-w-3xl w-full shadow-xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900" data-testid="text-editor-title">
            {isNew ? "Opprett ny front" : "Rediger front"}
          </h2>
          <button type="button" onClick={onCancel} className="text-slate-400 hover:text-slate-700" data-testid="btn-close-editor">✕</button>
        </div>

        <form className="p-4 space-y-5" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          {/* ----- Identitet ----- */}
          <section className="space-y-2">
            <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Identitet</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[12px] text-slate-600">
                Navn
                <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-sm" data-testid="input-front-name" />
              </label>
              <label className="text-[12px] text-slate-600">
                Slug
                <input value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }))} required
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-sm font-mono" data-testid="input-front-slug" />
              </label>
              <label className="text-[12px] text-slate-600">
                {"Primærdomene"}
                <input value={form.domain} onChange={(e) => setForm((f) => ({ ...f, domain: e.target.value }))}
                  placeholder="butikk.example.com"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-sm" data-testid="input-front-domain" />
              </label>
              <label className="text-[12px] text-slate-600">
                Host-aliaser (komma-separert)
                <input value={form.hostAliases} onChange={(e) => setForm((f) => ({ ...f, hostAliases: e.target.value }))}
                  placeholder="www.example.com, eksempel.no"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-sm" data-testid="input-front-aliases" />
              </label>
            </div>
          </section>

          {/* ----- Branding ----- */}
          <section className="space-y-2">
            <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Branding</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[12px] text-slate-600">
                {"Primærfarge"}
                <div className="flex items-center gap-2 mt-1">
                  <input type="color" value={form.primaryColor} onChange={(e) => setForm((f) => ({ ...f, primaryColor: e.target.value }))}
                    className="h-9 w-14 rounded border border-slate-200" data-testid="input-front-color" />
                  <input value={form.primaryColor} onChange={(e) => setForm((f) => ({ ...f, primaryColor: e.target.value }))}
                    className="flex-1 rounded border border-slate-200 px-2 py-1 text-sm font-mono" data-testid="input-front-color-hex" />
                </div>
              </label>
              <label className="text-[12px] text-slate-600">
                Logo-URL
                <input value={form.logoUrl} onChange={(e) => setForm((f) => ({ ...f, logoUrl: e.target.value }))}
                  placeholder="https://…"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-sm" data-testid="input-front-logo" />
              </label>
            </div>

            {/* Task #710 — Portal-shell-farger */}
            <div className="mt-3 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <div className="text-[12px] font-medium text-slate-700">Portal-shell</div>
                  <div className="text-[11px] text-slate-500">{"Bakgrunns-, kort-, tekst- og border-farger i partner-portalen. La feltene stå tomme for å bruke default-mørk."}</div>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({
                      ...f,
                      portalBg: PORTAL_SHELL_PRESETS.dark.bg,
                      portalCard: PORTAL_SHELL_PRESETS.dark.card,
                      portalCardDeep: PORTAL_SHELL_PRESETS.dark.deep,
                      portalText: PORTAL_SHELL_PRESETS.dark.text,
                      portalTextMuted: PORTAL_SHELL_PRESETS.dark.textMuted,
                      portalBorder: PORTAL_SHELL_PRESETS.dark.border,
                    }))}
                    className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                    data-testid="btn-shell-preset-dark"
                  >
                    {"Mørk"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({
                      ...f,
                      portalBg: PORTAL_SHELL_PRESETS.light.bg,
                      portalCard: PORTAL_SHELL_PRESETS.light.card,
                      portalCardDeep: PORTAL_SHELL_PRESETS.light.deep,
                      portalText: PORTAL_SHELL_PRESETS.light.text,
                      portalTextMuted: PORTAL_SHELL_PRESETS.light.textMuted,
                      portalBorder: PORTAL_SHELL_PRESETS.light.border,
                    }))}
                    className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                    data-testid="btn-shell-preset-light"
                  >
                    Lys
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({
                      ...f,
                      portalBg: "", portalCard: "", portalCardDeep: "",
                      portalText: "", portalTextMuted: "", portalBorder: "",
                    }))}
                    className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                    data-testid="btn-shell-preset-clear"
                  >
                    {"Tøm"}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <ShellColorField
                  label="Bakgrunn"
                  value={form.portalBg}
                  onChange={(v) => setForm((f) => ({ ...f, portalBg: v }))}
                  placeholder="#0C0C0C"
                  testId="input-shell-bg"
                />
                <ShellColorField
                  label="Kort"
                  value={form.portalCard}
                  onChange={(v) => setForm((f) => ({ ...f, portalCard: v }))}
                  placeholder="#242424"
                  testId="input-shell-card"
                />
                <ShellColorField
                  label="Kort (dyp)"
                  value={form.portalCardDeep}
                  onChange={(v) => setForm((f) => ({ ...f, portalCardDeep: v }))}
                  placeholder="#1A1A1A"
                  testId="input-shell-card-deep"
                />
              </div>
              {/* Task #1032 — Tekst-/muted-/border-farger. Egen rad så
                  presentasjonen står klart adskilt fra bakgrunns-/kort-feltene. */}
              <div className="grid grid-cols-3 gap-3 mt-2">
                <ShellColorField
                  label="Tekst"
                  value={form.portalText}
                  onChange={(v) => setForm((f) => ({ ...f, portalText: v }))}
                  placeholder="#FFFFFF"
                  testId="input-shell-text"
                />
                <ShellColorField
                  label="Tekst (svak)"
                  value={form.portalTextMuted}
                  onChange={(v) => setForm((f) => ({ ...f, portalTextMuted: v }))}
                  placeholder="#A8A29E"
                  testId="input-shell-text-muted"
                />
                <ShellColorField
                  label="Border"
                  value={form.portalBorder}
                  onChange={(v) => setForm((f) => ({ ...f, portalBorder: v }))}
                  placeholder="#292524"
                  testId="input-shell-border"
                />
              </div>
              {/* Task #1031 — Live forhåndsvisning av portal-shell */}
              <ShellPreview
                bg={form.portalBg}
                card={form.portalCard}
                deep={form.portalCardDeep}
                accent={form.primaryColor}
                logoUrl={form.logoUrl}
                name={form.name}
              />
            </div>
          </section>

          {/* ----- Profil-bindinger ----- */}
          <section className="space-y-2">
            <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Profiler</h3>
            <div className="text-[11px] text-slate-500 mb-1">«Arver default» = bruker default-profilen fra setup-wizardet.</div>
            <div className="grid grid-cols-2 gap-3">
              <ProfileSelect label="Firma-profil" value={form.companyProfileId} options={companies}
                onChange={(v) => setForm((f) => ({ ...f, companyProfileId: v }))} testId="select-front-company" />
              <ProfileSelect label="Tracking-profil" value={form.trackingProfileId} options={trackings}
                onChange={(v) => setForm((f) => ({ ...f, trackingProfileId: v }))} testId="select-front-tracking" />
              <div id="front-email-sender-field">
                <ProfileSelect label="E-post-avsender" value={form.emailSenderProfileId} options={senders}
                  onChange={(v) => setForm((f) => ({ ...f, emailSenderProfileId: v }))} testId="select-front-email" />
              </div>
              <ProfileSelect label="SMS-avsender" value={form.smsSenderProfileId} options={[]}
                onChange={(v) => setForm((f) => ({ ...f, smsSenderProfileId: v }))} testId="select-front-sms"
                emptyHint="Ingen SMS-avsendere konfigurert ennå." />
            </div>
            {/* Task #2258 — Inline-varsel når aktiv ikke-default front mangler egen
                e-post-avsender. Speiler drifts-varselet fra task #2254 så redaktøren
                ikke blir overrasket etter lagring. */}
            {form.isActive && !form.isDefault && !form.emailSenderProfileId && (
              <div
                className="mt-2 text-[12px] rounded border border-amber-300 bg-amber-50 text-amber-900 p-2 flex items-start gap-2"
                data-testid="banner-front-missing-email-sender"
              >
                <span aria-hidden className="font-semibold">!</span>
                <div className="flex-1">
                  <div className="font-medium">Drifts-varsel vil utløses ved lagring</div>
                  <div className="mt-0.5">
                    Denne fronten vil sende e-post som Ditt Produkt til en avsender er valgt.{" "}
                    <a
                      href="#front-email-sender-field"
                      className="underline font-medium"
                      data-testid="link-front-pick-email-sender"
                      onClick={(e) => {
                        e.preventDefault();
                        const el = document.getElementById("front-email-sender-field");
                        if (el) {
                          el.scrollIntoView({ behavior: "smooth", block: "center" });
                          const select = el.querySelector<HTMLSelectElement>("select");
                          if (select) select.focus();
                        }
                      }}
                    >
                      Velg e-post-avsender
                    </a>
                    {" eller "}
                    <a
                      href="/admin/matrixcore/setup/email"
                      className="underline font-medium"
                      data-testid="link-front-create-email-sender"
                    >
                      opprett en ny profil
                    </a>
                    {"."}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* ----- Betaling + Checkout ----- */}
          <section className="space-y-2">
            <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Betaling & checkout</h3>
            <div>
              <div className="text-[12px] text-slate-600 mb-1">Tillatte betalingsmetoder (tom liste = arver default)</div>
              {paymentMethods.length === 0 ? (
                <div className="text-[12px] text-slate-500 italic" data-testid="state-no-payment-methods">
                  {"Ingen betalingsmetoder registrert ennå."}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2" data-testid="checkbox-payment-methods">
                  {paymentMethods.map((m) => {
                    const checked = form.allowedPaymentMethods.includes(m.code);
                    return (
                      <button
                        key={m.code}
                        type="button"
                        onClick={() => togglePm(m.code)}
                        className={`text-[12px] px-3 py-1.5 rounded border ${
                          checked ? `${accent.bg} text-white border-transparent` : "border-slate-200 hover:bg-slate-50"
                        }`}
                        data-testid={`btn-pm-${m.code}`}
                      >
                        {m.label} <span className="opacity-60">— {m.code}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <label className="text-[12px] text-slate-600 block mt-3">
              Default checkout-type
              <select value={form.defaultCheckoutType} onChange={(e) => setForm((f) => ({ ...f, defaultCheckoutType: e.target.value }))}
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" data-testid="select-front-checkout-type">
                {CHECKOUT_TYPES.map((c) => (
                  <option key={c.v} value={c.v}>{c.label} — {c.desc}</option>
                ))}
              </select>
            </label>
          </section>

          {/* Task #2797 — Tilgjengelighet (WCAG-skann + varslings-historikk).
               Vises kun for eksisterende fronter (etter at de er opprettet). */}
          {!isNew && frontId && (
            <WcagAccessibilityPanel frontId={frontId} />
          )}

          {/* ----- Aktiv/inaktiv + catch-all ----- */}
          <section className="space-y-2">
            <label className="text-[12px] text-slate-600 flex items-center gap-2">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                data-testid="checkbox-front-active" />
              Aktiv (deaktiverte fronter er fortsatt resolvable, men flagges i admin)
            </label>
            {/* Task #2175 — Catch-all-merking for default-fronten. */}
            <label className="text-[12px] text-slate-600 flex items-start gap-2">
              <input type="checkbox" checked={form.isCatchAll} onChange={(e) => setForm((f) => ({ ...f, isCatchAll: e.target.checked }))}
                className="mt-0.5"
                data-testid="checkbox-front-catch-all" />
              <span>
                Catch-all (fanger alle ikke-matchede host-headere)
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Påkrevd for default-fronter uten eget domene/host-alias. Sett bevisst — gjelder alle ukjente domener som treffer serveren.
                </div>
              </span>
            </label>
          </section>

          {error && <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-2" data-testid="text-editor-error">{error}</div>}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={onCancel}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5" data-testid="btn-cancel-editor">
              {"Avbryt"}
            </button>
            <button type="submit" disabled={saving}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`} data-testid="btn-submit-editor">
              {saving ? "Lagrer …" : (isNew ? "Opprett front" : "Lagre endringer")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Task #2797 — Liten "Tilgjengelighet"-blokk inne i front-redigeringen.
// Viser siste WCAG-score, sist sendte varsel, og hvem som ville fått det.
// "Send varsel på nytt" overstyrer ukentlig throttling for én utsendelse.
interface WcagRunSummary {
  id: string;
  status: string;
  score: number;
  violationCount: number;
  criticalCount: number;
  startedAt: string;
  completedAt: string | null;
  alertEmailSentAt: string | null;
}
interface WcagFrontSummary {
  latest: WcagRunSummary | null;
  lastAlerted: WcagRunSummary | null;
  recipients: string[];
}
type WcagResendResult =
  | { status: "sent"; recipients: string[] }
  | { status: "skipped"; reason: string };

function formatScanTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function scoreTone(score: number): { color: string; label: string } {
  if (score >= 90) return { color: "text-emerald-700 bg-emerald-50 border-emerald-200", label: "God" };
  if (score >= 70) return { color: "text-amber-700 bg-amber-50 border-amber-200", label: "Middels" };
  return { color: "text-red-700 bg-red-50 border-red-200", label: "Lav" };
}

function describeResendReason(reason: string): string {
  switch (reason) {
    case "no_recipients": return "Ingen aktive eiere er knyttet til fronten.";
    case "no_resend": return "Resend-tjenesten er ikke konfigurert.";
    case "send_failed": return "Resend rapporterte feil ved utsending.";
    case "above_threshold": return "Skannet ligger over varslings-terskelen.";
    case "throttled": return "Et varsel ble nylig sendt (ukentlig grense).";
    default: return reason;
  }
}

function WcagAccessibilityPanel(props: { frontId: string }) {
  const qc = useQueryClient();
  const summary = useQuery<WcagFrontSummary>({
    queryKey: ["/api/admin/compliance/wcag-front-summary", props.frontId],
    queryFn: () => fetchJson<WcagFrontSummary>(
      `/api/admin/compliance/wcag-front-summary?frontId=${encodeURIComponent(props.frontId)}`,
    ),
  });

  const resendMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/compliance/wcag-alert/resend", {
        frontId: props.frontId,
      });
      return res.json() as Promise<WcagResendResult>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/compliance/wcag-front-summary", props.frontId] });
    },
  });

  const latest = summary.data?.latest ?? null;
  const lastAlerted = summary.data?.lastAlerted ?? null;
  const recipients = summary.data?.recipients ?? [];
  const tone = latest ? scoreTone(latest.score) : null;

  return (
    <section className="space-y-2" data-testid="section-wcag-accessibility">
      <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Tilgjengelighet (WCAG)</h3>

      {summary.isLoading && (
        <div className="text-[12px] text-slate-500">Laster historikk …</div>
      )}
      {summary.error && (
        <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-2" data-testid="text-wcag-error">
          Kunne ikke hente WCAG-historikk. {describeError(summary.error as Error)}
        </div>
      )}

      {!summary.isLoading && !summary.error && (
        <div className="rounded border border-slate-200 bg-slate-50/50 p-3 space-y-3">
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Siste score</div>
              {latest && tone ? (
                <div className="mt-1 flex items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded px-2 py-0.5 text-[12px] font-semibold border ${tone.color}`}
                    data-testid="text-wcag-score"
                  >
                    {latest.score}/100
                  </span>
                  <span className="text-slate-500">
                    {tone.label} · {latest.violationCount} avvik
                    {latest.criticalCount > 0 ? ` (${latest.criticalCount} kritisk)` : ""}
                  </span>
                </div>
              ) : (
                <div className="mt-1 text-slate-400" data-testid="text-wcag-no-scan">Ingen skann registrert ennå.</div>
              )}
              {latest && (
                <div className="text-[10px] text-slate-400 mt-1" data-testid="text-wcag-scan-time">
                  Skannet {formatScanTime(latest.completedAt ?? latest.startedAt)}
                </div>
              )}
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Sist sendt varsel</div>
              {lastAlerted ? (
                <div className="mt-1 text-slate-700" data-testid="text-wcag-last-alert">
                  {formatScanTime(lastAlerted.alertEmailSentAt)}
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Score {lastAlerted.score}/100 · throttling: maks én pr. uke
                  </div>
                </div>
              ) : (
                <div className="mt-1 text-slate-400" data-testid="text-wcag-no-alert">
                  Ingen varsel sendt ennå.
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">
              Mottakere ({recipients.length})
            </div>
            {recipients.length === 0 ? (
              <div className="mt-1 text-[12px] text-amber-700" data-testid="text-wcag-no-recipients">
                Ingen aktive eiere på fronten. Legg til en eier under «Medlemmer» for å motta varsler.
              </div>
            ) : (
              <ul className="mt-1 flex flex-wrap gap-1.5" data-testid="list-wcag-recipients">
                {recipients.map((email) => (
                  <li
                    key={email}
                    className="text-[11px] font-mono bg-white border border-slate-200 rounded px-2 py-0.5 text-slate-700"
                    data-testid={`text-wcag-recipient-${email}`}
                  >
                    {email}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1 border-t border-slate-200">
            <button
              type="button"
              onClick={() => resendMut.mutate()}
              disabled={resendMut.isPending || !latest || recipients.length === 0}
              className="text-[12px] border border-slate-300 text-slate-700 rounded px-2.5 py-1 hover:bg-white disabled:opacity-50"
              data-testid="btn-wcag-resend-alert"
              title={
                !latest ? "Ingen skann å sende varsel for"
                : recipients.length === 0 ? "Ingen mottakere registrert"
                : "Sender varsel basert på siste fullførte skann — overstyrer ukentlig throttling"
              }
            >
              {resendMut.isPending ? "Sender …" : "Send varsel på nytt"}
            </button>
            {resendMut.data && resendMut.data.status === "sent" && (
              <span className="text-[11px] text-emerald-700" data-testid="text-wcag-resend-ok">
                Sendt til {resendMut.data.recipients.length} mottaker(e).
              </span>
            )}
            {resendMut.data && resendMut.data.status === "skipped" && (
              <span className="text-[11px] text-amber-700" data-testid="text-wcag-resend-skipped">
                Ikke sendt: {describeResendReason(resendMut.data.reason)}
              </span>
            )}
            {resendMut.error && (
              <span className="text-[11px] text-red-600" data-testid="text-wcag-resend-error">
                {describeError(resendMut.error as Error)}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// Task #710 — Hex-input m/ farge-picker for portal-shell. Tom verdi
// betyr "ikke satt" — portalen faller tilbake til default-mørk i runtime.
function ShellColorField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  testId: string;
}) {
  const valid = !props.value || HEX_RE.test(props.value);
  // Color-input krever et gyldig hex; bruk placeholderen som "neutral"
  // visning når feltet er tomt så vi ikke pusher en falsk verdi inn.
  const swatch = props.value && valid ? props.value : props.placeholder;
  return (
    <label className="text-[11px] text-slate-600 block">
      {props.label}
      <div className="flex items-center gap-2 mt-1">
        <input
          type="color"
          value={swatch}
          onChange={(e) => props.onChange(e.target.value)}
          className="h-9 w-12 rounded border border-slate-200 shrink-0"
          data-testid={`${props.testId}-picker`}
          aria-label={`${props.label} — fargevelger`}
        />
        <input
          type="text"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder={props.placeholder}
          className={`flex-1 rounded border px-2 py-1 text-sm font-mono ${valid ? "border-slate-200" : "border-red-300 text-red-700"}`}
          data-testid={props.testId}
        />
      </div>
      {!valid && (
        <div className="text-[10px] text-red-600 mt-1">{"Forventer hex på formen #RRGGBB"}</div>
      )}
    </label>
  );
}

// Task #1031 — Live forhåndsvisning av portal-shell. Viser typisk shell-layout
// (header + sidekort + dyp-kort) med admin-valgte farger i sanntid. Tomme felt
// faller tilbake til default-mørk slik at preview matcher det portalen vil
// rendre med samme tilstand.
function ShellPreview(props: {
  bg: string;
  card: string;
  deep: string;
  accent: string;
  logoUrl: string;
  name: string;
}) {
  const bg = props.bg && HEX_RE.test(props.bg) ? props.bg : PORTAL_SHELL_PRESETS.dark.bg;
  const card = props.card && HEX_RE.test(props.card) ? props.card : PORTAL_SHELL_PRESETS.dark.card;
  const deep = props.deep && HEX_RE.test(props.deep) ? props.deep : PORTAL_SHELL_PRESETS.dark.deep;
  const accent = HEX_RE.test(props.accent) ? props.accent : "#0891B2";
  const text = isDarkHex(bg) ? "#F5F5F4" : "#1F2937";
  const cardText = isDarkHex(card) ? "#F5F5F4" : "#1F2937";
  const muted = isDarkHex(bg) ? "rgba(245,245,244,0.55)" : "rgba(31,41,55,0.55)";
  const cardMuted = isDarkHex(card) ? "rgba(245,245,244,0.55)" : "rgba(31,41,55,0.55)";
  const border = isDarkHex(card) ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)";
  const portalName = props.name.trim() || "Partner-portal";
  return (
    <div className="mt-3" data-testid="preview-shell">
      <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">{"Forhåndsvisning"}</div>
      <div
        className="rounded-lg border border-slate-200 overflow-hidden"
        style={{ background: bg, color: text }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-3 py-2"
          style={{ borderBottom: `1px solid ${border}` }}
          data-testid="preview-shell-header"
        >
          <div className="flex items-center gap-2 min-w-0">
            {props.logoUrl ? (
              <img src={props.logoUrl} alt="" className="h-5 w-5 rounded object-cover" />
            ) : (
              <div
                className="h-5 w-5 rounded grid place-items-center text-[10px] font-semibold text-white shrink-0"
                style={{ background: accent }}
              >
                {portalName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="text-[12px] font-semibold truncate">{portalName}</div>
          </div>
          <div
            className="text-[10px] px-2 py-0.5 rounded-full font-medium"
            style={{ background: accent, color: "#fff" }}
          >
            Pro
          </div>
        </div>
        {/* Body: sidekort + dyp-kort */}
        <div className="grid grid-cols-3 gap-2 p-3">
          <div
            className="col-span-1 rounded-md p-2 space-y-1.5"
            style={{ background: card, color: cardText }}
            data-testid="preview-shell-side"
          >
            <div className="text-[10px] font-semibold opacity-80">Meny</div>
            {["Oversikt", "Kampanjer", "Rapporter"].map((label, i) => (
              <div
                key={label}
                className="flex items-center gap-1.5 text-[10px] rounded px-1.5 py-1"
                style={i === 0 ? { background: accent, color: "#fff" } : { color: cardText }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: i === 0 ? "#fff" : accent }}
                />
                {label}
              </div>
            ))}
          </div>
          <div
            className="col-span-2 rounded-md p-2.5 flex flex-col gap-2"
            style={{ background: deep, color: isDarkHex(deep) ? "#F5F5F4" : "#1F2937" }}
            data-testid="preview-shell-deep"
          >
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-semibold">{"Kampanje-resultater"}</div>
              <div
                className="text-[9px] px-1.5 py-0.5 rounded"
                style={{ background: accent, color: "#fff" }}
              >
                Live
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { k: "Visninger", v: "12,4k" },
                { k: "Klikk", v: "842" },
                { k: "CR", v: "6,8%" },
              ].map((m) => (
                <div
                  key={m.k}
                  className="rounded px-1.5 py-1"
                  style={{ background: card, color: cardText }}
                >
                  <div className="text-[8px] uppercase tracking-wider" style={{ color: cardMuted }}>{m.k}</div>
                  <div className="text-[11px] font-semibold">{m.v}</div>
                </div>
              ))}
            </div>
            <div className="flex gap-1.5">
              <div
                className="text-[10px] px-2 py-1 rounded font-medium"
                style={{ background: accent, color: "#fff" }}
              >
                {"Ny kampanje"}
              </div>
              <div
                className="text-[10px] px-2 py-1 rounded"
                style={{ background: card, color: cardText, border: `1px solid ${border}` }}
              >
                Eksporter
              </div>
            </div>
          </div>
        </div>
        <div className="px-3 pb-2 text-[9px]" style={{ color: muted }}>
          Demo-data — preview oppdateres mens du endrer fargene.
        </div>
      </div>
    </div>
  );
}

function isDarkHex(hex: string): boolean {
  // Standard relativ luminans (sRGB) — under 0.5 anses som mørkt slik at vi
  // kan velge lys tekst-farge for tilstrekkelig kontrast i preview-en.
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return true;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L < 0.5;
}

function ProfileSelect(props: {
  label: string;
  value: string;
  options: ProfileLite[];
  onChange: (v: string) => void;
  testId: string;
  emptyHint?: string;
}) {
  return (
    <label className="text-[12px] text-slate-600">
      {props.label}
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)}
        className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm" data-testid={props.testId}>
        <option value="">— Arver default —</option>
        {props.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}{o.isDefault ? " (default)" : ""}
          </option>
        ))}
      </select>
      {props.options.length === 0 && props.emptyHint && (
        <div className="text-[10px] text-slate-400 mt-1">{props.emptyHint}</div>
      )}
    </label>
  );
}

function FrontUsageModal(props: { frontId: string; frontName?: string; frontSlug?: string; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm grid place-items-center p-6 overflow-y-auto"
      onClick={props.onClose}
      data-testid="modal-front-usage"
    >
      <div className="bg-white rounded-lg max-w-3xl w-full shadow-xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900" data-testid="text-usage-title">
              {"12-måneders forbruk"}
            </h2>
            {props.frontName && (
              <div className="text-[12px] text-slate-500 mt-0.5">{props.frontName}</div>
            )}
          </div>
          <button
            type="button"
            onClick={props.onClose}
            className="text-slate-400 hover:text-slate-700"
            data-testid="btn-close-usage"
          >
            ✕
          </button>
        </div>
        <div className="p-4">
          <FrontUsageHistoryChart frontId={props.frontId} frontName={props.frontName} frontSlug={props.frontSlug} months={12} />
          <div className="text-[10px] text-slate-400 mt-3 leading-relaxed">
            {"Kvote-linjen er nåværende plan-grense; røde stolper er måneder hvor forbruket gikk over kvoten."}
            {"Historiske perioder kan ha vært på andre planer — markeringen er en nåtids-referanse for vurdering av planen."}
          </div>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Task #2175 — Helse-widget for Multi-front-siden.
// =====================================================================
interface FrontHealthSummaryRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
  isCatchAll: boolean;
  sslStatus: string | null;
  hostAliasCount: number;
  featureOverrideCount: number;
}
interface FrontHealthSummary {
  fronts: FrontHealthSummaryRow[];
  missingDomain: string[];
  sslFailed: string[];
  totalOverrides: number;
}

function FrontHealthCard(props: {
  summary: FrontHealthSummary;
  onCleanupOverrides: () => void;
  cleanupPending: boolean;
  cleanupResult: { removed: number; perKey: Array<{ key: string; removed: number }> } | null;
}) {
  const { summary, onCleanupOverrides, cleanupPending, cleanupResult } = props;
  const missing = summary.fronts.filter((r) => summary.missingDomain.includes(r.id));
  const failed = summary.fronts.filter((r) => summary.sslFailed.includes(r.id));
  return (
    <Card title="Front-helse" subtitle="Oversikt over tilstand og oppryddingsbehov">
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="rounded border border-slate-200 p-3" data-testid="health-missing-domain">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Uten domene/alias</div>
          <div className="text-2xl font-semibold text-slate-800 mt-1">{missing.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Aktive fronter uten domene, host-alias eller catch-all</div>
        </div>
        <div className="rounded border border-slate-200 p-3" data-testid="health-ssl-failed">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">SSL feilet</div>
          <div className="text-2xl font-semibold text-slate-800 mt-1">{failed.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Fronter med ssl_status = failed</div>
        </div>
        <div className="rounded border border-slate-200 p-3" data-testid="health-total-overrides">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Funksjons-overstyringer</div>
          <div className="text-2xl font-semibold text-slate-800 mt-1">{summary.totalOverrides}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Totalt antall rader i front_feature_flags</div>
        </div>
      </div>

      {(missing.length > 0 || failed.length > 0) && (
        <div className="space-y-2 mb-3">
          {missing.length > 0 && (
            <div className="text-[12px]">
              <div className="font-medium text-slate-700 mb-1">Mangler domene/catch-all</div>
              <ul className="text-slate-600 list-disc pl-5 space-y-0.5">
                {missing.map((r) => (
                  <li key={r.id} data-testid={`health-missing-${r.id}`}>
                    <span className="font-mono text-[11px]">{r.slug}</span> — {r.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {failed.length > 0 && (
            <div className="text-[12px]">
              <div className="font-medium text-slate-700 mb-1">SSL feilet</div>
              <ul className="text-slate-600 list-disc pl-5 space-y-0.5">
                {failed.map((r) => (
                  <li key={r.id} data-testid={`health-ssl-${r.id}`}>
                    <span className="font-mono text-[11px]">{r.slug}</span> — {r.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="border-t border-slate-100 pt-3">
        <div className="text-[12px] font-medium text-slate-700 mb-1">Overstyringer per front</div>
        <table className="w-full text-[12px]">
          <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-100">
            <tr>
              <th className="text-left py-1">Front</th>
              <th className="text-left">Domene</th>
              <th className="text-right">Overstyringer</th>
            </tr>
          </thead>
          <tbody>
            {summary.fronts.map((r) => (
              <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`health-row-${r.id}`}>
                <td className="py-1.5 text-slate-700">
                  {r.name}
                  {r.isDefault && <span className="ml-1 text-[10px] text-amber-700">[default]</span>}
                  {r.isCatchAll && <span className="ml-1 text-[10px] text-slate-500">[catch-all]</span>}
                  {!r.isActive && <span className="ml-1 text-[10px] text-slate-400">[inaktiv]</span>}
                </td>
                <td className="text-slate-500 font-mono text-[11px]">{r.domain ?? (r.hostAliasCount > 0 ? `${r.hostAliasCount} alias` : "—")}</td>
                <td className="text-right text-slate-700" data-testid={`health-overrides-${r.id}`}>{r.featureOverrideCount}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex items-center justify-between mt-3">
          <div className="text-[11px] text-slate-500">
            Rydd vekk overstyringer som dupliserer katalog-defaulten (samme verdi, ingen butikk-spesifikk tekst).
            {cleanupResult && (
              <span className="ml-2 text-emerald-700" data-testid="text-cleanup-result">
                Fjernet {cleanupResult.removed} rad(er).
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onCleanupOverrides}
            disabled={cleanupPending}
            className="text-[11px] border border-slate-300 text-slate-700 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-cleanup-overrides"
          >
            {cleanupPending ? "Rydder …" : "Rydd opp i overstyringer"}
          </button>
        </div>
      </div>
    </Card>
  );
}

// =====================================================================
// Task #2251 — Helse-widget for front-spesifikk avsenderprofil.
// =====================================================================
interface FrontBrandHealthRow {
  frontId: string;
  slug: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  hasOwnSender: boolean;
  brandFromEmail: string;
}
interface FrontBrandHealth {
  fronts: FrontBrandHealthRow[];
}

// Task #2259 — Snooze-rad fra `/api/admin/driftsko-alerts/snoozes?kind=front_brand_fallback`.
interface FrontBrandSnoozeRow {
  kind: string;
  entityKey: string;
  expiresAt: string;
  reason: string | null;
  snoozedBy: string | null;
  snoozedAt: string;
}

// Task #2260 — Historikk-rad fra `/api/admin/driftsko-alerts/snooze-history`.
interface SnoozeHistoryRow {
  id: string;
  kind: string;
  entityKey: string;
  action: "snoozed" | "unsnoozed";
  status: "active" | "expired" | "cancelled";
  expiresAt: string | null;
  reason: string | null;
  actor: string | null;
  snoozedAt: string;
}

const SNOOZE_DAY_OPTIONS = [3, 7, 14, 30] as const;

function formatSnoozeDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("nb-NO", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
}

function formatSnoozeDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function snoozeStatusLabel(status: SnoozeHistoryRow["status"]): string {
  if (status === "active") return "Aktiv";
  if (status === "expired") return "Utløpt";
  return "Avbrutt";
}

function snoozeStatusClass(status: SnoozeHistoryRow["status"]): string {
  if (status === "active") return "bg-emerald-100 text-emerald-700 border-emerald-200";
  if (status === "expired") return "bg-slate-100 text-slate-600 border-slate-200";
  return "bg-amber-100 text-amber-700 border-amber-200";
}

function FrontBrandHealthCard(props: {
  data: FrontBrandHealth;
  senders: ProfileLite[];
  onEdit: (frontId: string) => void;
}) {
  const { data, senders, onEdit } = props;
  const qc = useQueryClient();
  // Task #2255 — Inline-velger: når satt åpner vi en liten popover med kun
  // emailSenderProfileId-feltet i stedet for hele front-editoren.
  const [bindingFrontId, setBindingFrontId] = useState<string | null>(null);
  const [pickedSenderId, setPickedSenderId] = useState<string>("");
  const [bindError, setBindError] = useState<string | null>(null);
  // Task #2259 — Snooze-popover for "kvitter ut midlertidig".
  const [snoozingFrontId, setSnoozingFrontId] = useState<string | null>(null);
  const [snoozeDays, setSnoozeDays] = useState<number>(7);
  const [snoozeReason, setSnoozeReason] = useState<string>("");
  const [snoozeError, setSnoozeError] = useState<string | null>(null);
  // Task #2260 — Snooze-logg-tab. Skjult som standard så drift må klikke
  // for å se historikken (unngår støy i den primære advarsels-listen).
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const history = useQuery<{ rows: SnoozeHistoryRow[] }>({
    queryKey: ["/api/admin/driftsko-alerts/snooze-history", "front_brand_fallback"],
    queryFn: () => fetchJson<{ rows: SnoozeHistoryRow[] }>(
      "/api/admin/driftsko-alerts/snooze-history?kind=front_brand_fallback&limit=100",
    ),
    enabled: showHistory,
  });

  const snoozes = useQuery<{ rows: FrontBrandSnoozeRow[] }>({
    queryKey: ["/api/admin/driftsko-alerts/snoozes", "front_brand_fallback"],
    queryFn: () => fetchJson<{ rows: FrontBrandSnoozeRow[] }>(
      "/api/admin/driftsko-alerts/snoozes?kind=front_brand_fallback",
    ),
  });
  const snoozeByFrontId = useMemo(() => {
    const map = new Map<string, FrontBrandSnoozeRow>();
    for (const r of snoozes.data?.rows ?? []) map.set(r.entityKey, r);
    return map;
  }, [snoozes.data]);

  const snoozeMut = useMutation({
    mutationFn: async (args: { frontId: string; days: number; reason: string }) => {
      const res = await apiRequest("POST", "/api/admin/driftsko-alerts/snooze", {
        kind: "front_brand_fallback",
        entityKey: args.frontId,
        days: args.days,
        reason: args.reason.trim() ? args.reason.trim() : null,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/driftsko-alerts/snoozes", "front_brand_fallback"] });
      // Task #2260 — sørg for at snooze-loggen oppdateres umiddelbart
      // hvis drift har historikk-tab'en åpen.
      qc.invalidateQueries({ queryKey: ["/api/admin/driftsko-alerts/snooze-history", "front_brand_fallback"] });
      setSnoozingFrontId(null);
      setSnoozeReason("");
      setSnoozeDays(7);
      setSnoozeError(null);
    },
    onError: (e: unknown) => setSnoozeError(describeError(e as Error)),
  });

  const unsnoozeMut = useMutation({
    mutationFn: async (frontId: string) => {
      const res = await apiRequest("DELETE", "/api/admin/driftsko-alerts/snooze", {
        kind: "front_brand_fallback",
        entityKey: frontId,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/driftsko-alerts/snoozes", "front_brand_fallback"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/driftsko-alerts/snooze-history", "front_brand_fallback"] });
    },
  });

  function openSnoozer(frontId: string) {
    setSnoozingFrontId(frontId);
    setSnoozeDays(7);
    setSnoozeReason("");
    setSnoozeError(null);
  }

  const bindMut = useMutation({
    mutationFn: async (args: { frontId: string; emailSenderProfileId: string }) => {
      // Sender BARE emailSenderProfileId — server gjør partial update så
      // ingen andre felt på fronten røres.
      const res = await apiRequest("PATCH", `/api/admin/fronts/${args.frontId}`, {
        emailSenderProfileId: args.emailSenderProfileId,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/health/front-brand"] });
      setBindingFrontId(null);
      setPickedSenderId("");
      setBindError(null);
    },
    onError: (e: unknown) => {
      setBindError(describeError(e as Error));
    },
  });

  function openBinder(frontId: string) {
    setBindingFrontId(frontId);
    // Velg default-avsender hvis tilgjengelig, ellers første i lista.
    const def = senders.find((s) => s.isDefault) ?? senders[0];
    setPickedSenderId(def?.id ?? "");
    setBindError(null);
  }

  // Bare aktive ikke-default-fronter trigger advarsel — default-fronten
  // er per definisjon Ditt Produkt-avsenderen.
  const missing = data.fronts.filter((r) => r.isActive && !r.isDefault && !r.hasOwnSender);
  const bindingRow = bindingFrontId ? missing.find((r) => r.frontId === bindingFrontId) ?? null : null;
  const snoozingRow = snoozingFrontId ? missing.find((r) => r.frontId === snoozingFrontId) ?? null : null;
  // Task #2259 — Snoozede fronter teller ikke som "aktiv advarsel"; drift
  // har bevisst kvittert dem ut. De vises fortsatt i listen, men markert
  // og ekskludert fra advarsels-banneret.
  const activeMissing = missing.filter((r) => !snoozeByFrontId.has(r.frontId));

  // Task #2260 — bygger en lookup fra frontId → name så historikken kan
  // vise et menneskelig navn i stedet for en uuid.
  const frontNameByEntityKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of data.fronts) map.set(r.frontId, r.name);
    return map;
  }, [data.fronts]);

  const historySection = (
    <div className="mt-4 pt-3 border-t border-slate-100" data-testid="snooze-history-section">
      <button
        type="button"
        onClick={() => setShowHistory((v) => !v)}
        className="text-[11px] text-slate-500 hover:text-slate-700 underline underline-offset-2"
        data-testid="btn-toggle-snooze-history"
      >
        {showHistory ? "Skjul snooze-logg" : "Vis snooze-logg"}
      </button>
      {showHistory && (
        <div className="mt-2" data-testid="snooze-history-list">
          {history.isLoading ? (
            <div className="text-[11px] text-slate-500">Laster historikk …</div>
          ) : (history.data?.rows ?? []).length === 0 ? (
            <div className="text-[11px] text-slate-500" data-testid="text-snooze-history-empty">
              Ingen snooze-historikk ennå.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {(history.data?.rows ?? []).map((h) => {
                const frontName = frontNameByEntityKey.get(h.entityKey) ?? h.entityKey;
                return (
                  <li
                    key={h.id}
                    className="border border-slate-200 rounded p-2 text-[11px] flex items-start justify-between gap-3"
                    data-testid={`snooze-history-row-${h.id}`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 truncate">
                        {frontName}
                        <span
                          className={`ml-2 inline-flex items-center text-[10px] uppercase tracking-wider rounded px-1.5 py-0.5 border ${snoozeStatusClass(h.status)}`}
                          data-testid={`badge-snooze-history-status-${h.id}`}
                        >
                          {snoozeStatusLabel(h.status)}
                        </span>
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {h.action === "snoozed" ? "Snoozet" : "Avbrutt"} {formatSnoozeDateTime(h.snoozedAt)}
                        {h.expiresAt && (
                          <>
                            {" "}· {h.action === "unsnoozed" ? "var planlagt til" : "utløp"} {formatSnoozeDateTime(h.expiresAt)}
                          </>
                        )}
                      </div>
                      {h.actor && (
                        <div className="text-slate-500 mt-0.5">
                          Av: <span className="font-mono">{h.actor}</span>
                        </div>
                      )}
                      {h.reason && (
                        <div className="text-slate-500 mt-0.5" data-testid={`text-snooze-history-reason-${h.id}`}>
                          Begrunnelse: {h.reason}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  if (missing.length === 0) {
    return (
      <Card title="Avsenderprofil per front" subtitle="Alle aktive fronter har egen e-postavsender">
        <div className="text-[12px] text-emerald-700" data-testid="text-brand-health-ok">
          Ingen fronter faller tilbake til Ditt Produkt-avsenderen.
        </div>
        {historySection}
      </Card>
    );
  }
  return (
    <>
      <Card title="Avsenderprofil per front" subtitle="Fronter som faller tilbake til Ditt Produkt-avsenderen">
        {activeMissing.length === 0 ? (
          <div className="text-[12px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2 mb-3" data-testid="text-brand-health-all-snoozed">
            Alle {missing.length} fallback-front(er) er snoozet av drift. Drifts-varselet er undertrykt til snoozen utløper.
          </div>
        ) : (
          <div className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mb-3" data-testid="text-brand-health-warning">
            {activeMissing.length} aktive front(er) mangler egen avsenderprofil og sender e-post som Ditt Produkt. Koble en avsenderprofil til hver front for å unngå at kunder mottar feil avsender-navn.
          </div>
        )}
        <ul className="space-y-2" data-testid="list-brand-health-missing">
          {missing.map((r) => {
            const snooze = snoozeByFrontId.get(r.frontId) ?? null;
            const isSnoozed = snooze !== null;
            return (
              <li
                key={r.frontId}
                className={`flex items-center justify-between border rounded p-2 ${
                  isSnoozed ? "border-slate-200 bg-slate-50" : "border-slate-200"
                }`}
                data-testid={`brand-health-row-${r.frontId}`}
                data-snoozed={isSnoozed ? "true" : "false"}
              >
                <div className="text-[12px]">
                  <div className="font-medium text-slate-800">
                    {r.name}
                    <span className="ml-2 font-mono text-[11px] text-slate-500">{r.slug}</span>
                    {isSnoozed && (
                      <span
                        className="ml-2 inline-flex items-center gap-1 text-[10px] uppercase tracking-wider bg-slate-200 text-slate-700 rounded px-1.5 py-0.5"
                        data-testid={`badge-snoozed-${r.frontId}`}
                      >
                        Snoozet til {formatSnoozeDate(snooze.expiresAt)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Sender nå som: <span className="font-mono">{r.brandFromEmail}</span>
                  </div>
                  {isSnoozed && snooze.reason && (
                    <div className="text-[11px] text-slate-500 mt-0.5" data-testid={`text-snooze-reason-${r.frontId}`}>
                      Begrunnelse: {snooze.reason}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openBinder(r.frontId)}
                    className="text-[11px] border border-slate-300 text-slate-700 rounded px-2 py-1 hover:bg-slate-50"
                    data-testid={`btn-bind-sender-${r.frontId}`}
                  >
                    Koble avsender
                  </button>
                  {isSnoozed ? (
                    <button
                      type="button"
                      onClick={() => unsnoozeMut.mutate(r.frontId)}
                      disabled={unsnoozeMut.isPending}
                      className="text-[11px] border border-slate-300 text-slate-700 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
                      data-testid={`btn-unsnooze-${r.frontId}`}
                    >
                      Aktiver varsel
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openSnoozer(r.frontId)}
                      className="text-[11px] border border-slate-300 text-slate-700 rounded px-2 py-1 hover:bg-slate-50"
                      data-testid={`btn-snooze-${r.frontId}`}
                      title="Undertrykk drifts-varselet midlertidig (f.eks. ved white-label-pilot)"
                    >
                      Snooze
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEdit(r.frontId)}
                    className="text-[11px] text-slate-500 underline-offset-2 hover:underline px-1"
                    data-testid={`btn-open-front-editor-${r.frontId}`}
                    title="Åpne hele front-redigeringen"
                  >
                    Rediger front
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        {historySection}
      </Card>
      {snoozingRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm grid place-items-center p-6"
          onClick={() => !snoozeMut.isPending && setSnoozingFrontId(null)}
          data-testid="modal-snooze-front-brand"
        >
          <div
            className="bg-white rounded-lg max-w-sm w-full shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900" data-testid="text-snooze-title">
                Snooze drifts-varsel: {snoozingRow.name}
              </h2>
              <button
                type="button"
                onClick={() => setSnoozingFrontId(null)}
                className="text-slate-400 hover:text-slate-700"
                data-testid="btn-close-snooze"
                disabled={snoozeMut.isPending}
              >
                ✕
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-[12px] text-slate-600">
                Drift slipper hourly-varselet for <span className="font-mono">{snoozingRow.slug}</span> i valgt periode.
                Selve fallbacken til Ditt Produkt-avsenderen fortsetter — bruk dette kun når fronten bevisst skal sende uten egen avsender.
              </div>
              <label className="block text-[12px] text-slate-700">
                <span className="block mb-1">Varighet</span>
                <select
                  value={snoozeDays}
                  onChange={(e) => setSnoozeDays(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                  data-testid="select-snooze-days"
                  disabled={snoozeMut.isPending}
                >
                  {SNOOZE_DAY_OPTIONS.map((d) => (
                    <option key={d} value={d}>{d} dager</option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] text-slate-700">
                <span className="block mb-1">Begrunnelse (valgfri)</span>
                <textarea
                  value={snoozeReason}
                  onChange={(e) => setSnoozeReason(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="F.eks. white-label-pilot — sender bevisst som Ditt Produkt."
                  className="w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                  data-testid="input-snooze-reason"
                  disabled={snoozeMut.isPending}
                />
              </label>
              {snoozeError && (
                <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-2" data-testid="text-snooze-error">
                  {snoozeError}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 p-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSnoozingFrontId(null)}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5"
                data-testid="btn-cancel-snooze"
                disabled={snoozeMut.isPending}
              >
                Avbryt
              </button>
              <button
                type="button"
                onClick={() => snoozeMut.mutate({ frontId: snoozingRow.frontId, days: snoozeDays, reason: snoozeReason })}
                disabled={snoozeMut.isPending}
                className="text-sm bg-cyan-600 hover:bg-cyan-700 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
                data-testid="btn-confirm-snooze"
              >
                {snoozeMut.isPending ? "Snoozer …" : "Snooze"}
              </button>
            </div>
          </div>
        </div>
      )}
      {bindingRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm grid place-items-center p-6"
          onClick={() => !bindMut.isPending && setBindingFrontId(null)}
          data-testid="modal-bind-sender"
        >
          <div
            className="bg-white rounded-lg max-w-sm w-full shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900" data-testid="text-bind-sender-title">
                Koble avsender til {bindingRow.name}
              </h2>
              <button
                type="button"
                onClick={() => setBindingFrontId(null)}
                className="text-slate-400 hover:text-slate-700"
                data-testid="btn-close-bind-sender"
                disabled={bindMut.isPending}
              >
                ✕
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-[12px] text-slate-600">
                Velg hvilken avsenderprofil <span className="font-mono">{bindingRow.slug}</span> skal sende e-post fra. Ingen andre felt på fronten endres.
              </div>
              {senders.length === 0 ? (
                <div className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2" data-testid="text-bind-sender-empty">
                  Ingen avsenderprofiler tilgjengelig. Opprett en under MatrixCore → Avsenderprofiler først.
                </div>
              ) : (
                <label className="block text-[12px] text-slate-700">
                  <span className="block mb-1">Avsenderprofil</span>
                  <select
                    value={pickedSenderId}
                    onChange={(e) => setPickedSenderId(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                    data-testid="select-bind-sender"
                    disabled={bindMut.isPending}
                  >
                    {senders.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.isDefault ? " (default)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {bindError && (
                <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-2" data-testid="text-bind-sender-error">
                  {bindError}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 p-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setBindingFrontId(null)}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5"
                data-testid="btn-cancel-bind-sender"
                disabled={bindMut.isPending}
              >
                Avbryt
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!pickedSenderId) return;
                  bindMut.mutate({ frontId: bindingRow.frontId, emailSenderProfileId: pickedSenderId });
                }}
                disabled={bindMut.isPending || !pickedSenderId || senders.length === 0}
                className="text-sm bg-cyan-600 hover:bg-cyan-700 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
                data-testid="btn-confirm-bind-sender"
              >
                {bindMut.isPending ? "Lagrer …" : "Lagre"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// =====================================================================
// Task #2175 — Slett-bekreftelse med FK-preview.
// =====================================================================
interface DeletePreview {
  frontId: string;
  blockers: Array<{ table: string; label: string; count: number }>;
  totalBlocking: number;
  isDefault: boolean;
}

function FrontDeleteModal(props: {
  front: FrontRow;
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
  error: string | null;
}) {
  const { front, onCancel, onConfirm, pending, error } = props;
  const preview = useQuery<DeletePreview>({
    queryKey: ["/api/admin/fronts", front.id, "delete-preview"],
    queryFn: () => fetchJson<DeletePreview>(`/api/admin/fronts/${front.id}/delete-preview`),
  });
  // Task #2175 — Hard-blokker når referanser finnes. Ingen "force"-utvei
  // i UI-en — admin må reassigne data eller deaktivere fronten i stedet.
  const blocked = (preview.data?.totalBlocking ?? 0) > 0;
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm grid place-items-center p-6" onClick={onCancel}>
      <div className="bg-white rounded-lg max-w-lg w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900" data-testid="text-delete-title">Slett front: {front.name}</h2>
          <button type="button" onClick={onCancel} className="text-slate-400 hover:text-slate-700" data-testid="btn-close-delete">✕</button>
        </div>
        <div className="p-4 space-y-3">
          {preview.isLoading && <div className="text-[12px] text-slate-500">Sjekker referanser …</div>}
          {preview.error && (
            <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-2">
              Kunne ikke hente referanser: {describeError(preview.error)}
            </div>
          )}
          {preview.data && !blocked && (
            <div className="text-[12px] text-slate-600" data-testid="text-delete-clean">
              Ingen ordre, abonnement eller fakturaer peker på denne fronten. Trygt å slette.
            </div>
          )}
          {preview.data && blocked && (
            <>
              <div className="text-[12px] text-red-800 bg-red-50 border border-red-200 rounded p-2" data-testid="text-delete-blocked">
                Kan ikke slette: fronten har {preview.data.totalBlocking} referanse(r) i andre tabeller. Reassigner eller arkiver dataen først, eller deaktiver fronten i stedet (Rediger → Aktiv av).
              </div>
              <ul className="text-[12px] text-slate-700 border border-slate-200 rounded p-2 space-y-1" data-testid="list-delete-blockers">
                {preview.data.blockers.map((b) => (
                  <li key={b.table} className="flex justify-between" data-testid={`blocker-${b.table}`}>
                    <span>{b.label}</span>
                    <span className="font-mono">{b.count}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {error && <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-2" data-testid="text-delete-error">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 p-3 border-t border-slate-100">
          <button type="button" onClick={onCancel} className="text-sm border border-slate-200 rounded-md px-3 py-1.5" data-testid="btn-cancel-delete">
            Avbryt
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending || preview.isLoading || blocked}
            className="text-sm bg-red-600 hover:bg-red-700 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
            data-testid="btn-confirm-delete"
          >
            {pending ? "Sletter …" : "Slett"}
          </button>
        </div>
      </div>
    </div>
  );
}
