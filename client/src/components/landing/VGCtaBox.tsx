import { useABTest } from "@/hooks/useABTest";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { getUtmData } from "@/hooks/useUtmCapture";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";

interface VGCtaBoxProps {
  ctaId: string;
  position: "top" | "mid" | "bottom";
  forceText?: string;
  scrollTargetId?: string;
  href?: string;
  heading?: string;
}

const DEFAULT_CTA_TEXTS: Record<string, string> = {
  a: "Kom i gang nå",
  b: "Kjøp Ditt Produkt her",
  c: "Bestill i dag — fri frakt",
};

export function VGCtaBox({ ctaId, position, forceText, scrollTargetId, href, heading }: VGCtaBoxProps) {
  const { content: abCtaText, variant } = useABTest("vg_native", "cta_text");

  const ctaText = forceText || abCtaText || DEFAULT_CTA_TEXTS.a;
  const variantKey = variant || "a";

  const handleClick = () => {
    trackCTA(ctaId);
    fbTrackInitiateCheckout(228);

    if (scrollTargetId) {
      const el = document.getElementById(scrollTargetId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
    }

    if (href) {
      window.location.href = href;
      return;
    }

    const utmData = getUtmData();
    const utmContent = `vg_${variantKey}_${position}`;
    const params = new URLSearchParams({
      utm_source: "vg",
      utm_medium: "native",
      utm_campaign: "vg_native",
      utm_content: utmContent,
    });
    if (utmData.utmTerm) params.set("utm_term", utmData.utmTerm);
    window.location.href = `/bestill?${params.toString()}`;
  };

  return (
    <div
      className="bg-white border border-stone-200 p-6 md:p-8 my-8"
      data-testid={`cta-box-${position}-${ctaId}`}
    >
      <div className="flex flex-col sm:flex-row items-center gap-6">
        <img
          src={bottleImage}
          alt="Ditt Produkt"
          className="w-24 h-24 sm:w-32 sm:h-32 object-contain shrink-0"
          loading="lazy"
        />
        <div className="flex-1 text-center sm:text-left">
          <p className="text-xs font-bold uppercase tracking-widest text-stone-500 mb-2">
            Over 50 000 nordmenn har valgt Ditt Produkt
          </p>
          {heading && (
            <h3 className="text-lg md:text-xl font-serif text-[#1C1C1C] mb-3 leading-snug">
              {heading}
            </h3>
          )}
          <button
            onClick={handleClick}
            className="w-full sm:w-auto bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-8 py-3.5 text-base transition-colors"
            data-testid={`button-cta-${ctaId}`}
          >
            {ctaText}
          </button>
          <p className="text-xs text-stone-500 mt-2">
            50 000+ norske kunder · Ingen bindingstid · Fri frakt
          </p>
        </div>
      </div>
    </div>
  );
}
