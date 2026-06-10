import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { useEscClose, NerveShell, KpiCard, AiInsightRow, Card, ACCENTS, innholdNav, useNerveNavSelect } from "../shared/_shell";
import { useExperiments, useCreateExperiment, useActivateExperiment, useProducts, useDefaultFront, useExperimentUtmLinks, formatRelative, type MarketingExperiment, type CreateExperimentInput } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function statusLabel(status: string): string {
  switch (status) {
    case "running": return "Kjører";
    case "active": return "Kjører";
    case "completed": return "Avsluttet";
    case "concluded": return "Avsluttet";
    case "paused": return "Pauset";
    case "planned": return "Planlagt";
    case "draft": return "Utkast";
    default: return status;
  }
}

function isRunning(status: string): boolean {
  return status === "running" || status === "active";
}

function daysRunning(exp: MarketingExperiment): number {
  if (!exp.startDate) return 0;
  const start = new Date(exp.startDate).getTime();
  const end = exp.endDate ? new Date(exp.endDate).getTime() : Date.now();
  return Math.max(0, Math.round((end - start) / 86400000));
}

const GOAL_METRIC_OPTIONS: { value: CreateExperimentInput["goalMetric"]; label: string }[] = [
  { value: "conversion_rate", label: "Konverteringsrate" },
  { value: "aov", label: "Snittordre (AOV)" },
  { value: "revenue_per_visit", label: "Inntekt per besøk" },
  { value: "cpa", label: "CPA" },
  { value: "roas", label: "ROAS" },
  { value: "revenue", label: "Inntekt" },
];

// Task #2094 — landingsside-felter må være gyldige URLer (eller tomme).
// Vi godtar tom streng i UI, men krever URL når noe er fylt inn.
const optionalUrl = z.string().trim().max(500, "Maks 500 tegn").refine(
  (v) => v === "" || /^https?:\/\/.+/i.test(v),
  { message: "Må starte med http:// eller https://" },
);

const formSchema = z.object({
  name: z.string().trim().min(2, "Testnavn må ha minst 2 tegn"),
  description: z.string().trim().max(500, "Maks 500 tegn").optional(),
  goalDescription: z.string().trim().max(1000, "Maks 1000 tegn").optional(),
  variantALabel: z.string().trim().min(1, "Variant A må ha en tittel"),
  variantBLabel: z.string().trim().min(1, "Variant B må ha en tittel"),
  trafficSplitA: z.number().int().min(1, "1–99 %").max(99, "1–99 %"),
  goalMetric: z.enum(["conversion_rate", "aov", "revenue_per_visit", "cpa", "roas", "revenue"]),
  minSampleSize: z.number().int().min(1, "Min 1 sesjon").max(10_000_000, "For stort tall"),
  runtimeDays: z.number().int().min(1, "Min 1 dag").max(365, "Maks 365 dager"),
  significancePct: z.number().int().min(50, "50–99 %").max(99, "50–99 %"),
  productSlug: z.string().trim().max(200).optional().or(z.literal("")),
  landingPageA: optionalUrl,
  landingPageB: optionalUrl,
}).superRefine((val, ctx) => {
  // Task #2094 — bevar A/B-posisjonen: enten må begge landingsside-felter
  // være tomme, eller begge må være fylt ut. Hvis bare ett er fylt
  // ville vi ellers ha mistet hvilken variant URL-en hører til når vi
  // pakker dem til `string[]` for serveren.
  const aFilled = val.landingPageA.trim().length > 0;
  const bFilled = val.landingPageB.trim().length > 0;
  if (aFilled !== bFilled) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [aFilled ? "landingPageB" : "landingPageA"],
      message: "Fyll inn landingsside for begge varianter, eller la begge stå tomme",
    });
  }
});

interface FormState {
  name: string;
  description: string;
  goalDescription: string;
  variantALabel: string;
  variantBLabel: string;
  trafficSplitA: number;
  goalMetric: CreateExperimentInput["goalMetric"];
  minSampleSize: number;
  runtimeDays: number;
  significancePct: number;
  productSlug: string;
  landingPageA: string;
  landingPageB: string;
}

const INITIAL_FORM: FormState = {
  name: "VELKOMST20 vs FORSTE10",
  description: "Sammenligne to velkomst-rabatter for nye kunder",
  goalDescription: "En tydelig produkt-fremhevet CTA med -20 % vil øke konverteringsraten med minst 15 % sammenlignet med generisk «Kjøp nå».",
  variantALabel: "Original — Kjøp nå",
  variantBLabel: "Ny CTA — Få første flaske -20 %",
  trafficSplitA: 50,
  goalMetric: "conversion_rate",
  minSampleSize: 1200,
  runtimeDays: 14,
  significancePct: 95,
  productSlug: "",
  landingPageA: "",
  landingPageB: "",
};

export function AbTestOppsetterOverlay({
  onClose,
  prefilledAdCampaignId,
  prefilledCampaignName,
}: {
  onClose: () => void;
  // Task #2118 — når satt, kobles eksperimentet automatisk til en konkret
  // ad-kampanje (prefilt fra KampanjeDetalj). Vises som en låst chip i
  // overskriften så det er tydelig hva eksperimentet hører til.
  prefilledAdCampaignId?: string | null;
  prefilledCampaignName?: string | null;
}) {
  useEscClose(onClose);
  const { toast } = useToast();
  const createExp = useCreateExperiment();
  const activateExp = useActivateExperiment();
  // Task #2190 — bygg landings-side-placeholders fra valgt front i stedet
  // for å hardkode `royaltan.no`. Default-fronten brukes som basis-domene
  // og produkt-slug appendes når admin har valgt et produkt.
  const { front: defaultFront } = useDefaultFront();
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Task #2094 — søk i produktkatalogen så admin kan velge hvilket
  // produkt eksperimentet gjelder. Vi debounce'r ikke her — useProducts
  // går mot et indeks-spørringspunkt og listen er kort (max 20 treff).
  const [productSearch, setProductSearch] = useState("");
  const productsQ = useProducts({ limit: 20, status: "active", search: productSearch });
  const productOptions = useMemo(() => productsQ.data ?? [], [productsQ.data]);
  const selectedProduct = useMemo(
    () => productOptions.find((p) => p.slug === form.productSlug) ?? null,
    [productOptions, form.productSlug],
  );
  // Task #2095 — la brukeren velge om eksperimentet skal aktiveres umiddelbart
  // eller bare lagres som utkast (planned).
  const [startMode, setStartMode] = useState<"draft" | "now">("now");

  // Task #2190 — bygg URL-prefix fra valgt front. Faller tilbake på
  // `https://example.com/` om fronten ikke har et eksternt domene satt
  // (typisk dev-front), så placeholderen aldri lyver om en konkret merkevare.
  const frontBaseUrl = useMemo(() => {
    const domain = defaultFront?.domain?.trim();
    if (!domain) return "https://example.com";
    if (/^https?:\/\//i.test(domain)) return domain.replace(/\/$/, "");
    return `https://${domain.replace(/\/$/, "")}`;
  }, [defaultFront?.domain]);
  const productSlugForUrl = (form.productSlug.trim() || selectedProduct?.slug || "produkt").toLowerCase();
  const placeholderA = `${frontBaseUrl}/${productSlugForUrl}?variant=a`;
  const placeholderB = `${frontBaseUrl}/${productSlugForUrl}?variant=b`;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((s) => ({ ...s, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setSubmitError(null);
  };

  const isPending = createExp.isPending || activateExp.isPending;

  const onSubmit = async () => {
    const parsed = formSchema.safeParse(form);
    if (!parsed.success) {
      const fieldErrors: Partial<Record<keyof FormState, string>> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as keyof FormState | undefined;
        if (k) fieldErrors[k] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    try {
      const { productSlug, landingPageA, landingPageB, ...rest } = parsed.data;
      const landingPages = [landingPageA, landingPageB]
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const created = await createExp.mutateAsync({
        ...rest,
        description: parsed.data.description || null,
        goalDescription: parsed.data.goalDescription || null,
        productSlug: productSlug && productSlug.length > 0 ? productSlug : null,
        landingPages: landingPages.length > 0 ? landingPages : null,
        adCampaignId: prefilledAdCampaignId ?? null,
      });
      if (startMode === "now") {
        try {
          await activateExp.mutateAsync(created.id);
          toast({ title: "Eksperiment startet", description: `«${created.name}» kjører nå.` });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Ukjent feil";
          toast({
            title: "Lagret, men kunne ikke starte",
            description: `«${created.name}» ligger som planlagt. ${message}`,
            variant: "destructive",
          });
        }
      } else {
        toast({ title: "Eksperiment lagret som utkast", description: `«${created.name}» ligger klar til å starte.` });
      }
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ukjent feil";
      setSubmitError(message);
    }
  };

  const trafficB = 100 - form.trafficSplitA;

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-abtest-oppsetter">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-abtest-oppsetter" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl border border-slate-200 pointer-events-auto" data-testid="modal-abtest-oppsetter">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Opprett A/B-test</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Mål to varianter mot hverandre — vinn med data, ikke magefølelse.</div>
              {prefilledAdCampaignId && (
                <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded bg-pink-50 text-pink-700 border border-pink-200" data-testid="chip-prefilled-campaign">
                  <span className="font-semibold">Knyttes til kampanje:</span>
                  <span className="font-mono">{prefilledCampaignName ?? prefilledAdCampaignId}</span>
                </div>
              )}
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Testnavn</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-testnavn"
                />
                {errors.name && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-testnavn">{errors.name}</div>}
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Beskrivelse</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => set("description", e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-beskrivelse"
                />
                {errors.description && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-beskrivelse">{errors.description}</div>}
              </div>
            </div>
            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Hypotese</label>
              <textarea
                rows={2}
                value={form.goalDescription}
                onChange={(e) => set("goalDescription", e.target.value)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-hypotese"
              />
              {errors.goalDescription && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-hypotese">{errors.goalDescription}</div>}
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Produkt</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Søk i produktkatalogen…"
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-produkt-sok"
                />
                <select
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                  value={form.productSlug}
                  onChange={(e) => set("productSlug", e.target.value)}
                  data-testid="select-produkt"
                >
                  <option value="">— Ikke knyttet til produkt —</option>
                  {form.productSlug && !selectedProduct && (
                    <option value={form.productSlug}>{form.productSlug}</option>
                  )}
                  {productOptions.map((p) => (
                    <option key={p.id} value={p.slug}>{p.name} ({p.slug})</option>
                  ))}
                </select>
              </div>
              {productsQ.isLoading && (
                <div className="text-[11px] text-slate-500 mt-1" data-testid="state-produkt-laster">Henter produkter…</div>
              )}
              {productsQ.isSuccess && productOptions.length === 0 && productSearch.trim().length > 0 && (
                <div className="text-[11px] text-slate-500 mt-1" data-testid="state-produkt-tom">Ingen treff på «{productSearch}».</div>
              )}
              {selectedProduct && (
                <div className="text-[11px] text-slate-600 mt-1" data-testid="text-produkt-valgt">
                  Valgt: <span className="font-medium">{selectedProduct.name}</span>
                </div>
              )}
              {errors.productSlug && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-produkt">{errors.productSlug}</div>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-3" data-testid="card-variant-a">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-slate-700 uppercase">Variant A</span>
                  <span className="text-[11px] font-semibold text-slate-700 tabular-nums">{form.trafficSplitA} %</span>
                </div>
                <input
                  type="text"
                  value={form.variantALabel}
                  onChange={(e) => set("variantALabel", e.target.value)}
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-variant-a"
                />
                {errors.variantALabel && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-variant-a">{errors.variantALabel}</div>}
                <label className="text-[10px] tracking-wider text-slate-500 uppercase block mt-3">Landingsside A</label>
                <input
                  type="url"
                  value={form.landingPageA}
                  onChange={(e) => set("landingPageA", e.target.value)}
                  placeholder={placeholderA}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono"
                  data-testid="input-landing-a"
                />
                {errors.landingPageA && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-landing-a">{errors.landingPageA}</div>}
              </div>
              <div className="border-2 border-emerald-300 rounded-lg p-3 bg-emerald-50/30" data-testid="card-variant-b">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-emerald-700 uppercase">Variant B</span>
                  <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">{trafficB} %</span>
                </div>
                <input
                  type="text"
                  value={form.variantBLabel}
                  onChange={(e) => set("variantBLabel", e.target.value)}
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-variant-b"
                />
                {errors.variantBLabel && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-variant-b">{errors.variantBLabel}</div>}
                <label className="text-[10px] tracking-wider text-emerald-700 uppercase block mt-3">Landingsside B</label>
                <input
                  type="url"
                  value={form.landingPageB}
                  onChange={(e) => set("landingPageB", e.target.value)}
                  placeholder={placeholderB}
                  className="mt-1 w-full text-sm border border-emerald-200 rounded-md px-3 py-2 font-mono bg-white"
                  data-testid="input-landing-b"
                />
                {errors.landingPageB && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-landing-b">{errors.landingPageB}</div>}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Trafikkfordeling</label>
                <span className="text-[11px] text-slate-700 tabular-nums">A {form.trafficSplitA} % — B {trafficB} %</span>
              </div>
              <input
                type="range"
                min={1}
                max={99}
                value={form.trafficSplitA}
                onChange={(e) => set("trafficSplitA", Number(e.target.value))}
                className="w-full accent-slate-900"
                data-testid="slider-trafikk"
              />
              {errors.trafficSplitA && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-trafikk">{errors.trafficSplitA}</div>}
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Måling</label>
                <select
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                  data-testid="select-maling"
                  value={form.goalMetric}
                  onChange={(e) => set("goalMetric", e.target.value as CreateExperimentInput["goalMetric"])}
                >
                  {GOAL_METRIC_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                {errors.goalMetric && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-maling">{errors.goalMetric}</div>}
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Min utvalg / variant</label>
                <input
                  type="number"
                  min={1}
                  value={form.minSampleSize}
                  onChange={(e) => set("minSampleSize", Number.parseInt(e.target.value, 10) || 0)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-utvalg"
                />
                {errors.minSampleSize && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-utvalg">{errors.minSampleSize}</div>}
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kjøretid (dager)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={form.runtimeDays}
                  onChange={(e) => set("runtimeDays", Number.parseInt(e.target.value, 10) || 0)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-kjoretid"
                />
                {errors.runtimeDays && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-kjoretid">{errors.runtimeDays}</div>}
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Signifikans (%)</label>
                <input
                  type="number"
                  min={50}
                  max={99}
                  value={form.significancePct}
                  onChange={(e) => set("significancePct", Number.parseInt(e.target.value, 10) || 0)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                  data-testid="input-signifikans"
                />
                {errors.significancePct && <div className="text-[11px] text-rose-600 mt-1" data-testid="err-signifikans">{errors.significancePct}</div>}
              </div>
            </div>

            {submitError && (
              <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2" data-testid="err-submit">
                Kunne ikke lagre eksperiment: {submitError}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-1 text-[12px]" data-testid="group-startmodus">
              <span className="text-slate-500 mr-1">Når jeg lagrer:</span>
              <button
                type="button"
                onClick={() => setStartMode("draft")}
                disabled={isPending}
                className={`px-2.5 py-1 rounded-md border ${startMode === "draft" ? "bg-white border-slate-300 text-slate-900 font-medium" : "bg-transparent border-transparent text-slate-500 hover:text-slate-800"}`}
                data-testid="radio-startmodus-draft"
              >Lagre som utkast</button>
              <button
                type="button"
                onClick={() => setStartMode("now")}
                disabled={isPending}
                className={`px-2.5 py-1 rounded-md border ${startMode === "now" ? "bg-white border-emerald-300 text-emerald-700 font-medium" : "bg-transparent border-transparent text-slate-500 hover:text-slate-800"}`}
                data-testid="radio-startmodus-now"
              >Start nå</button>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                disabled={isPending}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
                data-testid="btn-avbryt"
              >Avbryt</button>
              <button
                onClick={onSubmit}
                disabled={isPending}
                className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 disabled:opacity-60"
                data-testid="btn-start-test"
              >{isPending
                ? (startMode === "now" ? "Starter…" : "Lagrer…")
                : (startMode === "now" ? "Start nå ●" : "Lagre som utkast")}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Task #2168 — Popover som henter UTM-lenker for ett eksperiment og lar
// admin kopiere én lenke eller alle på én gang, uten å åpne KampanjeDetalj
// eller MarketingCenter. Landingsside merkes A/B basert på rekkefølgen
// i `experiment.landingPages` (samme rekkefølge som modalen lagrer dem).
function UtmLinksPopover({
  experiment,
  onClose,
}: {
  experiment: MarketingExperiment;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const utmQ = useExperimentUtmLinks(experiment.id);
  const ref = useRef<HTMLDivElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const variantFor = (landingPage: string): "A" | "B" | null => {
    const pages = experiment.landingPages ?? [];
    const idx = pages.indexOf(landingPage);
    if (idx === 0) return "A";
    if (idx === 1) return "B";
    return null;
  };

  const copy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
      toast({ title: "Kopiert", description: label });
    } catch {
      toast({ title: "Kunne ikke kopiere", description: "Utklippstavlen er ikke tilgjengelig.", variant: "destructive" });
    }
  };

  const copyAll = () => {
    const links = utmQ.data?.links ?? [];
    if (links.length === 0) return;
    const text = links
      .map((l) => {
        const v = variantFor(l.landingPage);
        const tag = v ? `Variant ${v}` : l.landingPage;
        return `${tag} · ${l.platform} · ${l.adType}\n${l.url}`;
      })
      .join("\n\n");
    void copy(text, "__all", `${links.length} lenker kopiert`);
  };

  return (
    <div
      ref={ref}
      className="absolute right-0 top-7 z-20 w-[440px] bg-white border border-slate-200 rounded-md shadow-xl"
      data-testid={`popover-utm-${experiment.id}`}
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100">
        <div>
          <div className="text-[11px] font-semibold text-slate-800">UTM-lenker</div>
          {utmQ.data?.utmCampaign && (
            <div className="text-[10px] text-slate-500 font-mono" data-testid={`text-utm-campaign-${experiment.id}`}>
              utm_campaign: {utmQ.data.utmCampaign}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyAll}
            disabled={!utmQ.data || utmQ.data.links.length === 0}
            className="text-[11px] px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-50"
            data-testid={`btn-utm-copy-all-${experiment.id}`}
          >{copiedKey === "__all" ? "Kopierte ✓" : "Kopier alle"}</button>
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] px-2 py-1 text-slate-500 hover:text-slate-800"
            data-testid={`btn-utm-close-${experiment.id}`}
          >Lukk</button>
        </div>
      </div>
      <div className="max-h-[320px] overflow-y-auto p-2 space-y-1">
        {utmQ.isLoading && (
          <div className="text-[11px] text-slate-500 px-2 py-3" data-testid={`state-utm-loading-${experiment.id}`}>Henter UTM-lenker…</div>
        )}
        {utmQ.isError && (
          <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-2" data-testid={`state-utm-error-${experiment.id}`}>
            Kunne ikke hente UTM-lenker: {String((utmQ.error as Error)?.message ?? "ukjent feil")}
          </div>
        )}
        {utmQ.isSuccess && utmQ.data.links.length === 0 && (
          <div className="text-[11px] text-slate-500 px-2 py-3" data-testid={`state-utm-empty-${experiment.id}`}>
            Ingen UTM-lenker generert ennå — fyll inn landingssider, plattformer og annonsetyper på eksperimentet.
          </div>
        )}
        {utmQ.isSuccess && utmQ.data.links.map((link, i) => {
          const v = variantFor(link.landingPage);
          const key = `${i}-${link.url}`;
          return (
            <div
              key={key}
              className="px-2 py-1.5 rounded border border-slate-100 bg-slate-50/60"
              data-testid={`row-utm-${experiment.id}-${i}`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                {v && (
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${v === "A" ? "bg-slate-200 text-slate-800" : "bg-emerald-100 text-emerald-800"}`}
                    data-testid={`badge-utm-variant-${experiment.id}-${i}`}
                  >Variant {v}</span>
                )}
                <span className="text-[10px] text-slate-600" data-testid={`text-utm-landing-${experiment.id}-${i}`}>{link.landingPage}</span>
                <span className="text-[10px] text-slate-400">·</span>
                <span className="text-[10px] text-slate-600">{link.platform}</span>
                <span className="text-[10px] text-slate-400">·</span>
                <span className="text-[10px] text-slate-600">{link.adType}</span>
                <button
                  type="button"
                  onClick={() => copy(link.url, key, `Variant ${v ?? "?"} · ${link.platform}`)}
                  className="ml-auto text-[10px] px-1.5 py-0.5 border border-slate-200 rounded hover:bg-white"
                  data-testid={`btn-utm-copy-${experiment.id}-${i}`}
                >{copiedKey === key ? "Kopiert ✓" : "Kopier"}</button>
              </div>
              <div className="text-[10px] font-mono text-slate-700 break-all" data-testid={`text-utm-url-${experiment.id}-${i}`}>{link.url}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AbTestOppsetter() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const [showOverlay, setShowOverlay] = useState(false);
  // Task #2168 — id på eksperimentet hvis UTM-popover skal vises i raden.
  const [utmOpenFor, setUtmOpenFor] = useState<string | null>(null);
  const expQ = useExperiments();
  const all = useMemo(() => expQ.data ?? [], [expQ.data]);

  const stats = useMemo(() => {
    const running = all.filter((e) => isRunning(e.status));
    const completed = all.filter((e) => e.status === "completed" || e.status === "concluded");
    const planned = all.filter((e) => e.status === "planned");
    const avgDays = running.length > 0
      ? Math.round(running.reduce((s, e) => s + daysRunning(e), 0) / running.length)
      : null;
    return { running: running.length, completed: completed.length, planned: planned.length, avgDays };
  }, [all]);
  return (
    <>
      <NerveShell
        activeHub="innhold"
        brand="Ditt Produkt"
        productName="MATRIX"
        pageCrumbs={["Innhold & SEO", "A/B-test-oppsetter"]}
        pageTitle="A/B-test-oppsetter"
        pageSubtitle={expQ.isSuccess
          ? `${stats.running} eksperimenter kjører · ${stats.completed} avsluttet · ${stats.planned} planlagt`
          : "Henter eksperimenter…"}
        nav={innholdNav("abtest")}
        accent={accent}
        headerActions={
          <button onClick={() => setShowOverlay(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-abtest">+ Ny A/B-test</button>
        }
      >
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Test varianter mot hverandre</div>
          <div className="text-sm text-slate-500 mt-0.5">Velg et eksperiment fra listen, eller start et nytt — vinn med data, ikke magefølelse.</div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="AKTIVE EKSPERIMENTER" value={expQ.isSuccess ? String(stats.running) : "—"} sub="kjører nå" icon="◐" />
          <KpiCard accent={accent} label="AVSLUTTET" value={expQ.isSuccess ? String(stats.completed) : "—"} sub="totalt" icon="✓" />
          <KpiCard accent={accent} label="SNITT KJØRETID" value={expQ.isSuccess && stats.avgDays !== null ? `${stats.avgDays} d` : "—"} sub="for aktive eksperimenter" icon="↻" />
          <KpiCard accent={accent} label="PLANLAGT" value={expQ.isSuccess ? String(stats.planned) : "—"} sub="venter på start" icon="◎" />
        </div>

        {expQ.isSuccess && stats.running === 0 && stats.completed === 0 && (
          <AiInsightRow
            items={[
              { tone: "mulighet", label: "INGEN EKSPERIMENTER", text: "Du har ingen aktive A/B-eksperimenter ennå.", sub: "Start ditt første eksperiment for å validere kampanje-hypoteser med ekte data.", onClick: () => setShowOverlay(true), testId: "ai-abtest-empty" },
            ]}
          />
        )}

        <Card
          title="Eksperimenter"
          subtitle={expQ.isSuccess ? `${all.length} eksperimenter totalt` : "Henter eksperimenter…"}
          action={<button onClick={() => setShowOverlay(true)} className={`text-[11px] ${accent.text}`} data-testid="btn-new-abtest-from-list">+ Start nytt eksperiment →</button>}
        >
          {expQ.isLoading && <StateNote testId="state-abtest-loading">Henter eksperimenter…</StateNote>}
          {expQ.isError && <StateNote testId="state-abtest-error">Kunne ikke hente eksperimenter: {String((expQ.error as Error).message)}</StateNote>}
          {expQ.isSuccess && all.length === 0 && (
            <StateNote testId="state-abtest-empty">Ingen eksperimenter i databasen ennå.</StateNote>
          )}
          {expQ.isSuccess && all.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Eksperiment</th>
                  <th className="text-left">Produkt</th>
                  <th className="text-left">Landingssider</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Dager</th>
                  <th className="text-left">Mål</th>
                  <th className="text-right">Sist endret</th>
                  <th className="text-right">UTM</th>
                </tr>
              </thead>
              <tbody>
                {all.map((t) => {
                  const lab = statusLabel(t.status);
                  const running = isRunning(t.status);
                  const utmOpen = utmOpenFor === t.id;
                  return (
                    <tr key={t.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50" data-testid={`row-abtest-${t.id}`}>
                      <td className="py-2.5 text-slate-800 font-medium" data-testid={`text-abtest-navn-${t.id}`}>{t.name}</td>
                      <td className="text-slate-500 font-mono text-[11px]">{t.productSlug ?? "—"}</td>
                      <td className="text-slate-500 font-mono text-[11px] max-w-[260px] truncate" data-testid={`text-abtest-landing-${t.id}`} title={(t.landingPages ?? []).join("\n")}>
                        {t.landingPages && t.landingPages.length > 0 ? t.landingPages.join(" · ") : "—"}
                      </td>
                      <td>
                        <span className={`text-[10px] px-2 py-0.5 rounded ${running ? "bg-emerald-50 text-emerald-700" : t.status === "completed" || t.status === "concluded" ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-700"}`} data-testid={`text-abtest-status-${t.id}`}>{lab}</span>
                      </td>
                      <td className="text-right tabular-nums text-slate-600" data-testid={`text-abtest-dager-${t.id}`}>{daysRunning(t)}</td>
                      <td className="text-[12px] text-slate-700" data-testid={`text-abtest-mal-${t.id}`}>
                        {t.goalMetric ? <><span className="font-medium">{t.goalMetric}</span>{t.goalTarget !== null ? <span className="text-slate-500"> · mål {t.goalTarget}</span> : null}</> : "—"}
                      </td>
                      <td className="text-right tabular-nums text-slate-500 text-[11px]">{formatRelative(t.updatedAt)}</td>
                      <td className="text-right relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setUtmOpenFor((cur) => (cur === t.id ? null : t.id));
                          }}
                          className={`text-[11px] px-2 py-1 border rounded ${utmOpen ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 text-slate-700 hover:bg-slate-100"}`}
                          data-testid={`btn-abtest-utm-${t.id}`}
                          title="Vis UTM-lenker"
                        >UTM</button>
                        {utmOpen && (
                          <UtmLinksPopover experiment={t} onClose={() => setUtmOpenFor(null)} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </NerveShell>
      {showOverlay && <AbTestOppsetterOverlay onClose={() => setShowOverlay(false)} />}
    </>
  );
}
