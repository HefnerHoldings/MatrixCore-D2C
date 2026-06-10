// Task #2005 (RR-3) — Tilstandskontroll og kreditering-gate.
//
// Inspector-skjerm for lager. Viser ankomne returer, lar lager-medarbeider
// velge tilstand (as_new/used/damaged/incomplete), beregner refund i
// realtid via /api/admin/return-inspection/preview, og finaliserer
// inspeksjonen slik at admin kan kreditere via Returbehandling.
//
// Policy-fanen lar admin justere restocking-fee per condition-code og
// retur-frakt-policy. Ingen mock-data — alt går via REST.

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card, ACCENTS, StatusPill } from "../shared/_shell";
import { fetchJson, formatCurrency } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useUpload } from "@/hooks/use-upload";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rma");

const CONDITION_CODES = ["as_new", "used", "damaged", "incomplete"] as const;
type ConditionCode = (typeof CONDITION_CODES)[number];

type InspectionRow = {
  id: string;
  withdrawalRequestId: string;
  orderId: string;
  conditionCode: string;
  status: string;
  calculatedRefundOre: number;
  restockingFeeOre: number;
  returnShippingDeductionOre: number;
  notes: string | null;
  inspectedAt: string | null;
  photos: Array<{ url: string; uploadedAt: string }>;
};

type QueueItem = {
  request: { id: string; orderId: string; status: string; receivedAt: string | null; reason: string | null };
  order: { id: string; wooOrderId: string | null; orderValue: number | null; currency: string | null } | null;
  customer: { id: string; firstName: string | null; lastName: string | null } | null;
  inspection: InspectionRow | null;
};

type PreviewResponse = {
  preview: {
    baseAmountOre: number;
    refundPct: number;
    restockingFeePct: number;
    restockingFeeOre: number;
    returnShippingDeductionOre: number;
    calculatedRefundOre: number;
    appliedPolicy: {
      conditionCode: string;
      productCategory: string | null;
      restockingFeePct: number;
      refundPct: number;
      returnShippingPolicy: string;
      returnShippingFlatOre: number;
      freeReturnThresholdOre: number;
    };
  };
  orderId: string;
};

type PolicyRow = {
  id: string;
  conditionCode: string;
  productCategory: string | null;
  restockingFeePct: number;
  refundPct: number;
  active: boolean;
};

type PolicySettings = {
  withdrawalWindowDays: number;
  warrantyWindowDays: number;
  returnShippingPolicy: "we_pay" | "customer_pays" | "conditional_above_amount";
  returnShippingFlatOre: number;
  freeReturnThresholdOre: number;
  refundIdempotencyTtlHours: number;
};

// Task #2007 (RR-5) — Registrer service worker + manifest for PWA-bruk på
// håndholdt utstyr. Best-effort: feil her skal aldri påvirke admin-flyten.
function useInspectorPwa(): void {
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!document.querySelector('link[rel="manifest"][data-rma="1"]')) {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = "/manifest-inspector.webmanifest";
      link.dataset.rma = "1";
      document.head.appendChild(link);
    }
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw-inspector.js", { scope: "/admin/nettbutikk/rma/" })
        .catch(() => {});
    }
  }, []);
}

export default function ReturInspeksjon() {
  useInspectorPwa();
  const { t } = useTranslation();
  const [tab, setTab] = useState<"queue" | "policies">("queue");

  return (
    <NerveShell activeHub="nettbutikk" brand="Ditt Produkt" productName="MATRIX" pageCrumbs={["Nettbutikk", "Retur-inspeksjon"]} pageTitle="Retur-inspeksjon" pageSubtitle="Tilstandskontroll og kreditering-gate" nav={nav} accent={accent}>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900" data-testid="text-page-title">
              {t("returns.inspection.pageTitle", "Tilstandskontroll og kreditering-gate")}
            </h1>
            <p className="text-[12px] text-slate-500">
              {t("returns.inspection.pageSubtitle", "Lager registrerer tilstand på ankomne returer. Refusjon kan ikke kreditteres uten en gjennomført inspeksjon.")}
            </p>
          </div>
          <div className="inline-flex rounded border border-slate-200 bg-white p-0.5">
            <TabBtn active={tab === "queue"} onClick={() => setTab("queue")} testId="tab-queue">
              {t("returns.inspection.tabs.queue", "Kø")}
            </TabBtn>
            <TabBtn active={tab === "policies"} onClick={() => setTab("policies")} testId="tab-policies">
              {t("returns.inspection.tabs.policies", "Policy")}
            </TabBtn>
          </div>
        </div>

        {tab === "queue" ? <QueuePanel /> : <PolicyPanel />}
      </div>
    </NerveShell>
  );
}

function TabBtn({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: React.ReactNode; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={`px-3 py-1.5 text-[12px] rounded ${active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
    >
      {children}
    </button>
  );
}

function QueuePanel() {
  const { t } = useTranslation();
  const queueQ = useQuery<{ items: QueueItem[] }>({
    queryKey: ["/api/admin/return-inspection"],
    queryFn: () => fetchJson("/api/admin/return-inspection?onlyOpen=true"),
    staleTime: 30_000,
  });

  if (queueQ.isLoading) return <Card><div className="text-[12px] text-slate-500" data-testid="state-loading">{t("returns.inspection.loading", "Laster kø…")}</div></Card>;
  if (queueQ.isError) return <Card><div className="text-[12px] text-rose-600" data-testid="state-error">{t("returns.inspection.error", "Klarte ikke hente kø")}</div></Card>;

  const items = queueQ.data?.items ?? [];
  if (items.length === 0) {
    return <Card><div className="text-[12px] text-slate-500" data-testid="state-empty">{t("returns.inspection.empty", "Ingen returer venter på inspeksjon.")}</div></Card>;
  }

  return (
    <div className="space-y-3" data-testid="list-queue">
      {items.map((item) => <InspectionCard key={item.request.id} item={item} />)}
    </div>
  );
}

function InspectionCard({ item }: { item: QueueItem }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const qc = useQueryClient();

  const initial = item.inspection;
  const [conditionCode, setConditionCode] = useState<ConditionCode>(
    (initial?.conditionCode as ConditionCode) ?? "as_new",
  );
  const [notes, setNotes] = useState<string>(initial?.notes ?? "");
  const [photos, setPhotos] = useState<string[]>(initial?.photos?.map((p) => p.url) ?? []);
  const [photoInput, setPhotoInput] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const { uploadFile, isUploading, progress, error: uploadError } = useUpload({
    onSuccess: (response) => {
      setPhotos((prev) => [...prev, response.objectPath]);
    },
    onError: (err) => {
      toast({
        title: t("returns.inspection.toast.uploadError", "Klarte ikke laste opp bilde"),
        description: err.message,
        variant: "destructive",
      });
    },
  });

  async function handleFiles(files: FileList | File[] | null) {
    if (!files) return;
    const list = Array.from(files);
    for (const file of list) {
      if (!file.type.startsWith("image/")) {
        toast({
          title: t("returns.inspection.toast.notImage", "Bare bilder er tillatt"),
          description: file.name,
          variant: "destructive",
        });
        continue;
      }
      await uploadFile(file);
    }
  }

  const previewQ = useQuery<PreviewResponse>({
    queryKey: ["/api/admin/return-inspection/preview", item.request.id, conditionCode],
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/admin/return-inspection/preview", {
        withdrawalRequestId: item.request.id,
        conditionCode,
      });
      return res.json();
    },
    staleTime: 60_000,
  });

  const saveMut = useMutation({
    mutationFn: async (finalize: boolean) => {
      const res = await apiRequest("POST", "/api/admin/return-inspection", {
        withdrawalRequestId: item.request.id,
        conditionCode,
        notes: notes.trim() || null,
        photos,
        finalize,
      });
      return res.json();
    },
    onSuccess: (_, finalize) => {
      toast({
        title: finalize
          ? t("returns.inspection.toast.finalized", "Inspeksjon ferdigstilt")
          : t("returns.inspection.toast.saved", "Lagret"),
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/return-inspection"] });
    },
    onError: (err: Error) => {
      toast({ title: t("returns.inspection.toast.error", "Klarte ikke lagre"), description: err.message, variant: "destructive" });
    },
  });

  const orderLabel = item.order?.wooOrderId ?? item.order?.id ?? item.request.orderId;
  const customerLabel = [item.customer?.firstName, item.customer?.lastName].filter(Boolean).join(" ") || t("returns.unknown", "ukjent");
  const orderCcy = item.order?.currency ?? "NOK";
  const preview = previewQ.data?.preview;

  return (
    <Card>
      <div className="flex flex-col gap-3" data-testid={`inspection-card-${item.request.id}`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold text-slate-900" data-testid={`text-order-${item.request.id}`}>
              {t("returns.inspection.orderLine", "Ordre {{order}} — {{customer}}", { order: orderLabel, customer: customerLabel })}
            </div>
            <div className="text-[11px] text-slate-500">
              {t("returns.inspection.requestStatus", "Status: {{status}}", { status: item.request.status })}
              {item.request.reason ? ` · ${item.request.reason}` : ""}
            </div>
          </div>
          <StatusPill tone={initial?.status === "ready_for_refund" ? "ok" : initial?.status === "disputed" ? "crit" : "info"}>
            {initial?.status ?? t("returns.inspection.statusNew", "ny")}
          </StatusPill>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-500">
              {t("returns.inspection.condition", "Tilstand")}
            </label>
            <div className="mt-1 flex flex-wrap gap-2" role="radiogroup">
              {CONDITION_CODES.map((c) => (
                <button
                  key={c}
                  type="button"
                  data-testid={`btn-condition-${c}-${item.request.id}`}
                  onClick={() => setConditionCode(c)}
                  className={`px-2.5 py-1 text-[12px] rounded border ${
                    conditionCode === c
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {t(`returns.inspection.conditionCode.${c}`, c)}
                </button>
              ))}
            </div>

            <label className="block mt-3 text-[11px] uppercase tracking-wider text-slate-500" htmlFor={`notes-${item.request.id}`}>
              {t("returns.inspection.notes", "Notater")}
            </label>
            <textarea
              id={`notes-${item.request.id}`}
              data-testid={`input-notes-${item.request.id}`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="mt-1 w-full text-[12px] border border-slate-200 rounded p-2"
              placeholder={t("returns.inspection.notesPlaceholder", "Beskriv funn, avvik eller skader…") as string}
            />

            <label className="block mt-3 text-[11px] uppercase tracking-wider text-slate-500">
              {t("returns.inspection.photos", "Bilder")}
            </label>
            <div
              data-testid={`dropzone-photo-${item.request.id}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleFiles(e.dataTransfer.files);
              }}
              className={`mt-1 rounded border-2 border-dashed p-3 text-center text-[12px] transition-colors ${
                isDragging ? "border-slate-900 bg-slate-50" : "border-slate-200 bg-white"
              }`}
            >
              <div className="text-slate-600 mb-2">
                {t("returns.inspection.dropzone", "Dra og slipp bilder her, eller")}
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  data-testid={`btn-pick-photo-${item.request.id}`}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="px-3 py-1 text-[12px] rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {t("returns.inspection.pickPhoto", "Velg fil")}
                </button>
                <button
                  type="button"
                  data-testid={`btn-camera-photo-${item.request.id}`}
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={isUploading}
                  className="px-3 py-1 text-[12px] rounded border border-slate-200 hover:bg-slate-100 text-slate-700 disabled:opacity-50"
                >
                  {t("returns.inspection.takePhoto", "Ta bilde")}
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                data-testid={`input-file-photo-${item.request.id}`}
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                data-testid={`input-camera-photo-${item.request.id}`}
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              {isUploading && (
                <div className="mt-2 text-[11px] text-slate-500" data-testid={`status-uploading-${item.request.id}`}>
                  {t("returns.inspection.uploading", "Laster opp… {{pct}}%", { pct: progress })}
                </div>
              )}
              {uploadError && !isUploading && (
                <div className="mt-2 text-[11px] text-rose-600" data-testid={`status-upload-error-${item.request.id}`}>
                  {uploadError.message}
                </div>
              )}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="url"
                data-testid={`input-photo-${item.request.id}`}
                value={photoInput}
                onChange={(e) => setPhotoInput(e.target.value)}
                placeholder={t("returns.inspection.photoUrlPlaceholder", "…eller lim inn URL") as string}
                className="flex-1 text-[12px] border border-slate-200 rounded px-2 py-1"
              />
              <button
                type="button"
                data-testid={`btn-add-photo-${item.request.id}`}
                onClick={() => {
                  if (photoInput.trim()) {
                    setPhotos([...photos, photoInput.trim()]);
                    setPhotoInput("");
                  }
                }}
                className="px-3 py-1 text-[12px] rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                {t("returns.inspection.addPhoto", "Legg til")}
              </button>
            </div>
            {photos.length > 0 && (
              <ul className="mt-2 grid grid-cols-3 sm:grid-cols-4 gap-2" data-testid={`list-photos-${item.request.id}`}>
                {photos.map((url, i) => (
                  <li key={i} className="relative group border border-slate-200 rounded overflow-hidden bg-slate-50">
                    <img
                      src={url}
                      alt=""
                      className="w-full h-20 object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = "none";
                      }}
                      data-testid={`img-photo-${item.request.id}-${i}`}
                    />
                    <button
                      type="button"
                      data-testid={`btn-remove-photo-${item.request.id}-${i}`}
                      onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                      className="absolute top-1 right-1 bg-white/90 hover:bg-rose-600 hover:text-white text-rose-600 text-[10px] rounded px-1.5 py-0.5 shadow"
                    >
                      {t("returns.inspection.removePhoto", "Fjern")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-100 rounded p-3" data-testid={`preview-${item.request.id}`}>
            <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-2">
              {t("returns.inspection.preview", "Beregnet refusjon")}
            </div>
            {previewQ.isLoading && <div className="text-[12px] text-slate-500">…</div>}
            {preview && (
              <dl className="grid grid-cols-2 gap-y-1 text-[12px]">
                <dt className="text-slate-500">{t("returns.inspection.base", "Grunnlag")}</dt>
                <dd className="text-right" data-testid={`text-base-${item.request.id}`}>{formatCurrency(preview.baseAmountOre, orderCcy)}</dd>
                <dt className="text-slate-500">{t("returns.inspection.refundPct", "Refund %")}</dt>
                <dd className="text-right">{preview.refundPct}%</dd>
                <dt className="text-slate-500">{t("returns.inspection.restockingFee", "Restocking-fee")}</dt>
                <dd className="text-right">−{formatCurrency(preview.restockingFeeOre, orderCcy)}</dd>
                <dt className="text-slate-500">{t("returns.inspection.shippingDeduction", "Retur-frakt-trekk")}</dt>
                <dd className="text-right">−{formatCurrency(preview.returnShippingDeductionOre, orderCcy)}</dd>
                <dt className="text-slate-900 font-semibold pt-1 border-t mt-1">{t("returns.inspection.total", "Refusjon til kunde")}</dt>
                <dd className="text-right font-semibold pt-1 border-t mt-1" data-testid={`text-calculated-${item.request.id}`}>
                  {formatCurrency(preview.calculatedRefundOre, orderCcy)}
                </dd>
              </dl>
            )}
            {conditionCode === "damaged" && (
              <div className="mt-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-2" data-testid={`warn-damaged-${item.request.id}`}>
                {t("returns.inspection.damagedWarning", "Skadet retur eskaleres som tvist — det opprettes en support-tråd ved finalisering.")}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            data-testid={`btn-save-${item.request.id}`}
            onClick={() => saveMut.mutate(false)}
            disabled={saveMut.isPending}
            className="px-3 py-1.5 text-[12px] rounded border border-slate-200 hover:bg-slate-50"
          >
            {t("returns.inspection.save", "Lagre kladd")}
          </button>
          <button
            type="button"
            data-testid={`btn-finalize-${item.request.id}`}
            onClick={() => saveMut.mutate(true)}
            disabled={saveMut.isPending}
            className="px-3 py-1.5 text-[12px] rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {t("returns.inspection.finalize", "Ferdigstill inspeksjon")}
          </button>
        </div>
      </div>
    </Card>
  );
}

function PolicyPanel() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const qc = useQueryClient();

  const polQ = useQuery<{ policies: PolicyRow[] }>({
    queryKey: ["/api/admin/return-policies"],
    queryFn: () => fetchJson("/api/admin/return-policies"),
    staleTime: 60_000,
  });
  const setQ = useQuery<{ settings: PolicySettings }>({
    queryKey: ["/api/admin/return-policy/settings"],
    queryFn: () => fetchJson("/api/admin/return-policy/settings"),
    staleTime: 60_000,
  });

  const upsertMut = useMutation({
    mutationFn: async (row: { conditionCode: string; productCategory: string | null; restockingFeePct: number; refundPct: number; active: boolean }) => {
      const res = await apiRequest("PUT", "/api/admin/return-policies", row);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: t("returns.inspection.policy.saved", "Policy oppdatert") });
      qc.invalidateQueries({ queryKey: ["/api/admin/return-policies"] });
    },
    onError: (err: Error) => toast({ title: t("returns.inspection.policy.error", "Klarte ikke lagre"), description: err.message, variant: "destructive" }),
  });

  const settingsMut = useMutation({
    mutationFn: async (patch: Partial<PolicySettings>) => {
      const res = await apiRequest("PATCH", "/api/admin/return-policy/settings", patch);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: t("returns.inspection.policy.saved", "Policy oppdatert") });
      qc.invalidateQueries({ queryKey: ["/api/admin/return-policy/settings"] });
    },
    onError: (err: Error) => toast({ title: t("returns.inspection.policy.error", "Klarte ikke lagre"), description: err.message, variant: "destructive" }),
  });

  const policies = polQ.data?.policies ?? [];
  const defaults = useMemo(() => {
    const map = new Map<string, PolicyRow>();
    for (const p of policies) {
      if (!p.productCategory) map.set(p.conditionCode, p);
    }
    return map;
  }, [policies]);

  const settings = setQ.data?.settings;

  return (
    <div className="space-y-4">
      <Card>
        <div className="text-[13px] font-semibold text-slate-900 mb-3">
          {t("returns.inspection.policy.perCondition", "Restocking-fee og refund per tilstand")}
        </div>
        <table className="w-full text-[12px]">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1">{t("returns.inspection.policy.condition", "Tilstand")}</th>
              <th className="py-1">{t("returns.inspection.policy.refundPct", "Refund %")}</th>
              <th className="py-1">{t("returns.inspection.policy.restockingPct", "Restocking %")}</th>
              <th className="py-1"></th>
            </tr>
          </thead>
          <tbody>
            {CONDITION_CODES.map((cc) => {
              const row = defaults.get(cc);
              return <PolicyRowEditor key={cc} cc={cc} row={row ?? null} onSave={(r) => upsertMut.mutate(r)} />;
            })}
          </tbody>
        </table>
      </Card>

      {settings && (
        <Card>
          <div className="text-[13px] font-semibold text-slate-900 mb-3">
            {t("returns.inspection.policy.shipping", "Retur-frakt-policy")}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">{t("returns.inspection.policy.shippingMode", "Hvem betaler returfrakt")}</span>
              <select
                data-testid="select-shipping-policy"
                value={settings.returnShippingPolicy}
                onChange={(e) => settingsMut.mutate({ returnShippingPolicy: e.target.value as PolicySettings["returnShippingPolicy"] })}
                className="border border-slate-200 rounded px-2 py-1"
              >
                <option value="we_pay">{t("returns.inspection.policy.we_pay", "Vi betaler")}</option>
                <option value="customer_pays">{t("returns.inspection.policy.customer_pays", "Kunde betaler")}</option>
                <option value="conditional_above_amount">{t("returns.inspection.policy.conditional", "Vi betaler over terskel")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">{t("returns.inspection.policy.flatOre", "Flat retur-frakt (øre)")}</span>
              <input
                type="number"
                data-testid="input-flat-ore"
                defaultValue={settings.returnShippingFlatOre}
                onBlur={(e) => settingsMut.mutate({ returnShippingFlatOre: Number(e.target.value) })}
                className="border border-slate-200 rounded px-2 py-1"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">{t("returns.inspection.policy.threshold", "Gratis-retur-terskel (øre)")}</span>
              <input
                type="number"
                data-testid="input-threshold-ore"
                defaultValue={settings.freeReturnThresholdOre}
                onBlur={(e) => settingsMut.mutate({ freeReturnThresholdOre: Number(e.target.value) })}
                className="border border-slate-200 rounded px-2 py-1"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">{t("returns.inspection.policy.idemTtl", "Idempotency-TTL (timer)")}</span>
              <input
                type="number"
                data-testid="input-idem-ttl"
                defaultValue={settings.refundIdempotencyTtlHours}
                onBlur={(e) => settingsMut.mutate({ refundIdempotencyTtlHours: Number(e.target.value) })}
                className="border border-slate-200 rounded px-2 py-1"
              />
            </label>
          </div>
        </Card>
      )}
    </div>
  );
}

function PolicyRowEditor({ cc, row, onSave }: { cc: ConditionCode; row: PolicyRow | null; onSave: (r: { conditionCode: string; productCategory: string | null; restockingFeePct: number; refundPct: number; active: boolean }) => void }) {
  const { t } = useTranslation();
  const [refundPct, setRefundPct] = useState<number>(row?.refundPct ?? (cc === "damaged" || cc === "incomplete" ? 0 : 100));
  const [restockingPct, setRestockingPct] = useState<number>(row?.restockingFeePct ?? (cc === "used" ? 30 : cc === "incomplete" ? 100 : 0));
  return (
    <tr data-testid={`policy-row-${cc}`}>
      <td className="py-1 font-medium">{t(`returns.inspection.conditionCode.${cc}`, cc)}</td>
      <td className="py-1">
        <input
          type="number"
          min={0}
          max={100}
          value={refundPct}
          onChange={(e) => setRefundPct(Number(e.target.value))}
          className="w-20 border border-slate-200 rounded px-2 py-0.5"
          data-testid={`input-refund-${cc}`}
        />
      </td>
      <td className="py-1">
        <input
          type="number"
          min={0}
          max={100}
          value={restockingPct}
          onChange={(e) => setRestockingPct(Number(e.target.value))}
          className="w-20 border border-slate-200 rounded px-2 py-0.5"
          data-testid={`input-restocking-${cc}`}
        />
      </td>
      <td className="py-1 text-right">
        <button
          type="button"
          data-testid={`btn-save-policy-${cc}`}
          onClick={() => onSave({ conditionCode: cc, productCategory: null, refundPct, restockingFeePct: restockingPct, active: true })}
          className="px-2 py-0.5 text-[12px] rounded bg-slate-900 text-white"
        >
          {t("returns.inspection.policy.save", "Lagre")}
        </button>
      </td>
    </tr>
  );
}
