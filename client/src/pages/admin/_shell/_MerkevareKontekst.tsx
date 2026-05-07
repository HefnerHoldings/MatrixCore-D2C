// Task #609 — Samlet Merkevare-kontekst-flate.
//
// Felles UI-helpers for de tre Merkevare-flatene (Brandbook, AI-stemme,
// Annonse-DNA). Disse settes alltid øverst i innholdet på hver av de tre
// undersidene slik at brukeren forstår sammenhengen og kan hoppe direkte
// mellom systemene.
import { Link } from "wouter";
import { BookOpen, Mic, Sparkles, Info, ArrowRight } from "lucide-react";

import { useTranslation } from "react-i18next";
export type MerkevareSlug = "brandbook" | "ai-stemme" | "annonse-dna";

interface MerkevareSurface {
  slug: MerkevareSlug;
  label: string;
  shortLabel: string;
  description: string;
  href: string;
  icon: typeof BookOpen;
}

export const MERKEVARE_SURFACES: ReadonlyArray<MerkevareSurface> = [
  {
    slug: "brandbook",
    label: "Brandbook",
    shortLabel: "Brandbook",
    description: "Merkevare-DNA, fargesystem, typografi, stemme og kreativ-matrise.",
    href: "/admin/matrixcore/brandbook",
    icon: BookOpen,
  },
  {
    slug: "ai-stemme",
    label: "AI-stemme",
    shortLabel: "AI-stemme",
    description: "Kaptein-system-prompt + tone-overstyringer som styrer AI-chat-svar.",
    href: "/admin/matrixcore/ai-stemme",
    icon: Mic,
  },
  {
    slug: "annonse-dna",
    label: "Annonse-DNA",
    shortLabel: "Annonse-DNA",
    description: "Kreativ-DNA-katalog (hook, vinkel, format, tone) som driver annonse-genereringen.",
    href: "/admin/matrixcore/annonse-dna",
    icon: Sparkles,
  },
];

export function getMerkevareSurface(slug: MerkevareSlug): MerkevareSurface {
  const found = MERKEVARE_SURFACES.find((s) => s.slug === slug);
  if (!found) throw new Error(`Unknown Merkevare slug: ${slug}`);
  return found;
}

/**
 * Felles forklaringsbanner for de tre Merkevare-flatene. Forklarer i én
 * setning hvordan systemene henger sammen og hvorfor de er samlet.
 */
export function MerkevareInfoBanner() {
  return (
    <div
      className="flex items-start gap-3 border border-stone-200 bg-stone-50 p-4 mb-6"
      data-testid="banner-merkevare-info"
    >
      <Info size={16} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
      <div className="text-xs text-stone-700 leading-relaxed">
        <span className="font-medium text-stone-800">Merkevare-kontekst.</span>{" "}
        {t("_merkevareKontekst:treSystemeStyrerAllAiGenering")}{" "}
        <span className="font-medium">Brandbook</span> definerer det visuelle og
        verbale rammeverket.{" "}
        <span className="font-medium">AI-stemme</span> overstyrer Kaptein-chatens
        tone og rolle.{" "}
        <span className="font-medium">Annonse-DNA</span> {t("_merkevareKontekst:materKreativeMonster")}
        {t("_MerkevareKontekst:innIAnnonseOgKampanje")}
        plattformen — fra produkttekster og e-post-flows til ad creative-studio.
      </div>
    </div>
  );
}

/**
 * Krysslenke-blokk som vises på hver Merkevare-flate. Viser de to andre
 * flatene som tydelige, klikkbare kort med kort forklaring av hva de
 * påvirker. `currentSlug` er den siden brukeren står på nå og blir filtrert
 * bort så de bare ser "Se også"-flatene.
 */
export function MerkevareCrossLinks({ currentSlug }: { currentSlug: MerkevareSlug }) {
  const others = MERKEVARE_SURFACES.filter((s) => s.slug !== currentSlug);
  return (
    <div
      className="border border-stone-200 bg-white p-4 mt-8"
      data-testid="block-merkevare-cross-links"
    >
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[10px] uppercase tracking-wide text-stone-500 font-medium">
          {t("_MerkevareKontekst:seOgsaa")}
        </span>
        <span className="text-[10px] text-stone-400">
          {t("_MerkevareKontekst:disseInnstillingenePaavirkerOgsaaAi")}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {others.map((surface) => {
          const Icon = surface.icon;
          return (
            <Link
              key={surface.slug}
              href={surface.href}
              className="group flex items-start gap-3 border border-stone-200 hover:border-[#D4AF37] bg-stone-50 hover:bg-white p-3 transition-colors"
              data-testid={`link-merkevare-${surface.slug}`}
            >
              <Icon size={16} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-stone-800 group-hover:text-stone-900">
                    {surface.label}
                  </span>
                  <ArrowRight size={11} className="text-stone-400 group-hover:text-[#D4AF37] transition-colors" />
                </div>
                <p className="text-[11px] text-stone-500 mt-0.5 leading-relaxed">
                  {surface.description}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
