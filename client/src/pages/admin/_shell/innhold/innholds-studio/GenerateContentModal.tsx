import i18n from "@/i18n";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useEscClose } from "../../shared/_shell";
import {
  useTriggerAutopilot,
  useGenerateCampaignPage,
  useGenerateStandaloneImage,
  useProducts,
  useProductProfile,
  useDefaultFront,
  formatCurrency,
} from "@/hooks/useAdminApi";
import type { GenerateLandingPageInput } from "@/hooks/useAdminApi";

type GenerateKind = "article" | "landing" | "image";

interface KindOption {
  value: GenerateKind;
  label: string;
  sub: string;
}

const KIND_OPTIONS: KindOption[] = [
  {
    value: "article",
    label: "Artikkel",
    sub: "Full SEO-artikkel via autopilot-pipelinen (SEO-radar → utkast → review).",
  },
  {
    value: "landing",
    label: "Landingsside",
    sub: "Konverterende kampanje-side med tone, vinkel og produkt-profil.",
  },
  {
    value: "image",
    label: "Bilde / hero",
    sub: "@@subHeroBilde@@",
  },
];

function resolveKindOptionSub(sub: string): string {
  if (sub === "@@subHeroBilde@@") return i18n.t("adminI18n.generateContentModal.subHeroBilde", "AI-generert hero-bilde basert p\u00e5 et emne \u2014 lagres i media-biblioteket.");
  return sub;
}

const PAGE_TYPES: { value: "conversion_lp" | "native_advertorial" | "editorial_review"; label: string }[] = [
  { value: "conversion_lp", label: "Konverterings-LP" },
  { value: "native_advertorial", label: "Native advertorial" },
  { value: "editorial_review", label: "Redaksjonell test" },
];

// Task #2106 — Brukes som fall-back når aktiv front er Ditt Produkt og det
// ikke finnes et eksplisitt produkt-valg. Andre fronter får et minimal
// profil-skjelett bygget av front-navnet (se `buildFrontFallbackProfile`).
// Funksjon (ikke konstant) så `i18n.t` evalueres etter at oversettelses-
// ressursene er lastet inn.
const getRoyalTanDefaultProfile = (): GenerateLandingPageInput["productProfile"] => ({
  name: "Ditt Produkt",
  description: i18n.t("adminI18n.generateContentModal.premiumDescription", "Premium beta-karoten-tilskudd som gir hud en naturlig varm gl\u00f8d. Norsk produsert, vegansk, og levert som m\u00e5nedlig abonnement."),
  ingredients: "Beta-karoten 15 mg, naturlige antioksidanter, kaldpresset olje",
  usp: i18n.t("adminI18n.generateContentModal.uspText", "Naturlig gl\u00f8d uten sol \u2014 m\u00e5nedlig abonnement med fri frakt"),
});

function buildFrontFallbackProfile(
  frontName: string | null | undefined,
): GenerateLandingPageInput["productProfile"] {
  const name = (frontName ?? "").trim();
  if (!name || /royal\s*tan/i.test(name)) return getRoyalTanDefaultProfile();
  return {
    name,
    description: `Premium-tilskudd fra ${name}.`,
    usp: "",
    ingredients: "",
  };
}

export function GenerateContentModal({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  const [, navigate] = useLocation();
  const [kind, setKind] = useState<GenerateKind>("article");
  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState("Overbevisende, varm og tillitvekkende");
  const [pageType, setPageType] =
    useState<"conversion_lp" | "native_advertorial" | "editorial_review">("conversion_lp");
  // Task #2106 — Tom streng = "Bruk aktiv front (default)". Ellers er det
  // produkt-id-en redaktøren har valgt fra katalogen.
  const [productId, setProductId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<React.ReactNode | null>(null);

  const triggerAutopilot = useTriggerAutopilot();
  const generateLanding = useGenerateCampaignPage();
  const generateImage = useGenerateStandaloneImage();

  // Task #2106 — Henter aktiv front så default-valget kan vise navnet
  // («Aktiv front: Ditt Produkt») og bygge fall-back-profilen ut fra fronten.
  const { front: defaultFront } = useDefaultFront();
  const productsQuery = useProducts({ status: "active", limit: 200 });
  const products = productsQuery.data ?? [];
  const selectedProduct = useMemo(
    () => (productId ? products.find((p) => p.id === productId) ?? null : null),
    [productId, products],
  );
  const profileQuery = useProductProfile(productId || null);

  const productProfile = useMemo<GenerateLandingPageInput["productProfile"]>(() => {
    if (!selectedProduct) return buildFrontFallbackProfile(defaultFront?.name);
    const profile = profileQuery.data ?? null;
    const ingredientsList = profile?.ingredients ?? [];
    const ingredientsStr = ingredientsList.length
      ? ingredientsList
          .map((i) => (i.amount ? `${i.name} ${i.amount}` : i.name))
          .join(", ")
      : "";
    const uspStr = (profile?.usps ?? []).filter((u) => u && u.trim()).join(" • ");
    const priceStr = selectedProduct.basePriceOre
      ? formatCurrency(selectedProduct.basePriceOre, selectedProduct.currency ?? "NOK")
      : "";
    return {
      name: selectedProduct.name,
      description:
        profile?.summary?.trim() ||
        selectedProduct.description?.trim() ||
        `Premium-tilskudd: ${selectedProduct.name}.`,
      ingredients: ingredientsStr,
      usp: uspStr,
      price: priceStr,
    };
  }, [selectedProduct, profileQuery.data, defaultFront?.name]);

  const isPending =
    triggerAutopilot.isPending || generateLanding.isPending || generateImage.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    try {
      if (kind === "article") {
        await triggerAutopilot.mutateAsync();
        setSuccess("Autopilot startet — pipeline plukker neste emne fra SEO-radar.");
        return;
      }

      if (!topic.trim()) {
        setError(i18n.t("adminI18n.generateContentModal.skrivInnEmne", "Skriv inn et emne før du starter genereringen."));
        return;
      }

      if (kind === "landing") {
        // Task #2151 — Når redaktøren har valgt et produkt med en lagret
        // profil, arver vi `allowedClaims`/`forbiddenClaims` til
        // `brandRules` slik at AI-generatoren slipper å finne på
        // forbudte helsepåstander. Når aktiv front brukes (ingen
        // produkt valgt) eller profilen mangler compliance-felter,
        // sender vi ingen brandRules — samme oppførsel som før.
        const profile = profileQuery.data ?? null;
        const approved = selectedProduct ? profile?.allowedClaims ?? null : null;
        const forbidden = selectedProduct ? profile?.forbiddenClaims ?? null : null;
        const brandRules =
          (approved && approved.length) || (forbidden && forbidden.length)
            ? {
                ...(approved && approved.length ? { approvedClaims: approved } : {}),
                ...(forbidden && forbidden.length ? { forbiddenClaims: forbidden } : {}),
              }
            : undefined;
        const page = await generateLanding.mutateAsync({
          pageType,
          angle: topic.trim(),
          tone: tone.trim() || "Overbevisende",
          productProfile,
          ...(brandRules ? { brandRules } : {}),
        });
        setSuccess(
          <span>
            Landingsside opprettet som utkast:{" "}
            <button
              type="button"
              onClick={() => {
                navigate(`/admin/innhold/lp?id=${encodeURIComponent(page.id)}`);
                onClose();
              }}
              className="underline font-medium"
              data-testid="link-generate-landing-result"
            >
              {page.title || page.slug}
            </button>
            . {i18n.t("adminI18n.generateContentModal.apnesDirekteILandingsBygger", "Åpnes direkte i LandingsBygger for redigering og publisering.")}
          </span>,
        );
        return;
      }

      if (kind === "image") {
        const result = await generateImage.mutateAsync({ subject: topic.trim() });
        setSuccess(
          <span>
            Hero-bilde lagret i media-biblioteket.{" "}
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-medium"
              data-testid="link-generate-image-result"
            >
              {i18n.t("adminI18n.generateContentModal.apneBildet", "Åpne bildet")}
            </a>{" "}
            (alt: «{result.alt}»).
          </span>,
        );
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-generate-content">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-generate-content"
      />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div
          className="bg-white rounded-lg shadow-2xl w-full max-w-lg border border-slate-200 pointer-events-auto"
          data-testid="modal-generate-content"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Generer innhold</div>
              <div className="text-[12px] text-slate-500 mt-0.5">
                {i18n.t("adminI18n.generateContentModal.velgType", "Velg type og start en pipeline-kjøring.")}
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-close-generate-content"
            >
              Lukk
            </button>
          </div>

          <form onSubmit={submit} className="p-6 space-y-4" data-testid="form-generate-content">
            <div>
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Type</span>
              <div className="mt-2 grid grid-cols-1 gap-2">
                {KIND_OPTIONS.map((opt) => {
                  const active = kind === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setKind(opt.value);
                        setError(null);
                        setSuccess(null);
                      }}
                      className={`text-left border rounded-md px-3 py-2 transition-colors ${
                        active
                          ? "border-violet-500 bg-violet-50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                      data-testid={`btn-generate-kind-${opt.value}`}
                      aria-pressed={active}
                    >
                      <div className="text-sm font-medium text-slate-800">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{resolveKindOptionSub(opt.sub)}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {(kind === "landing" || kind === "image") && (
              <div>
                <label
                  className="text-[11px] tracking-wider text-slate-500 uppercase"
                  htmlFor="generate-topic"
                >
                  {kind === "landing" ? "Vinkling / emne" : "Emne for hero-bildet"}
                </label>
                <input
                  id="generate-topic"
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder={
                    kind === "landing"
                      ? i18n.t("adminI18n.generateContentModal.phEksGlod", "F.eks. «Naturlig glød til sommeren»")
                      : i18n.t("adminI18n.generateContentModal.phEksKvinne", "F.eks. «Kvinne på strand i gyllent kveldslys»")
                  }
                  className="mt-1 w-full border border-slate-200 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
                  data-testid="input-generate-topic"
                />
              </div>
            )}

            {kind === "landing" && (
              <>
                <div>
                  <label
                    className="text-[11px] tracking-wider text-slate-500 uppercase"
                    htmlFor="generate-product"
                  >
                    Produkt-profil
                  </label>
                  <select
                    id="generate-product"
                    value={productId}
                    onChange={(e) => setProductId(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
                    data-testid="select-generate-product-profile"
                  >
                    <option value="">
                      {defaultFront?.name
                        ? `Aktiv front: ${defaultFront.name}`
                        : "Aktiv front (default)"}
                    </option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id} data-testid={`option-generate-product-${p.id}`}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <div
                    className="mt-1 text-[11px] text-slate-500"
                    data-testid="text-generate-product-profile-hint"
                  >
                    {selectedProduct
                      ? profileQuery.isLoading
                        ? "Henter produkt-profil…"
                        : profileQuery.data
                          ? `Bruker profil for ${productProfile.name}.`
                          : `Ingen lagret profil — bruker grunndata fra ${productProfile.name}.`
                      : "Genererer med default-profil for valgt front."}
                  </div>
                </div>
                <div>
                  <label
                    className="text-[11px] tracking-wider text-slate-500 uppercase"
                    htmlFor="generate-pagetype"
                  >
                    Sidetype
                  </label>
                  <select
                    id="generate-pagetype"
                    value={pageType}
                    onChange={(e) =>
                      setPageType(
                        e.target.value as "conversion_lp" | "native_advertorial" | "editorial_review",
                      )
                    }
                    className="mt-1 w-full border border-slate-200 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
                    data-testid="select-generate-pagetype"
                  >
                    {PAGE_TYPES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    className="text-[11px] tracking-wider text-slate-500 uppercase"
                    htmlFor="generate-tone"
                  >
                    Tone
                  </label>
                  <input
                    id="generate-tone"
                    type="text"
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
                    data-testid="input-generate-tone"
                  />
                </div>
              </>
            )}

            {error && (
              <div
                className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2"
                data-testid="text-generate-error"
              >
                {error}
              </div>
            )}
            {success && (
              <div
                className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2"
                data-testid="text-generate-success"
              >
                {success}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="text-sm text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded hover:bg-slate-100"
                data-testid="btn-cancel-generate"
              >
                Avbryt
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="text-sm bg-violet-600 text-white px-3 py-1.5 rounded disabled:opacity-50"
                data-testid="btn-submit-generate"
              >
                {isPending ? "Starter…" : "Start generering"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
