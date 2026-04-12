import { Play } from "lucide-react";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { OrderSection } from "@/components/landing/OrderSection";
import { SCENES, TOTAL_STORYBOARD_DURATION, blackCarrotImg, copperImg, piperinImg, moleculeImg, goldSourceImg } from "./FilmPage-scenes";
import type { SceneConfig } from "./FilmPage-scenes";

interface StoryboardSectionProps {
  goToScene: (idx: number) => void;
}

export function StoryboardSection({ goToScene }: StoryboardSectionProps) {
  return (
    <section className="bg-[#111] py-16 px-4" data-testid="section-storyboard">
      <div className="max-w-3xl mx-auto">
        <div className="text-center mb-10">
          <span className="text-[#D4AF37] text-xs uppercase tracking-widest font-bold">
            Fullstendig storyboard
          </span>
          <h2 className="text-2xl md:text-3xl font-serif text-white mt-2">
            Beauty from Within — Scene for scene
          </h2>
          <p className="text-white/50 text-sm mt-2">
            {SCENES.length} klipp · {TOTAL_STORYBOARD_DURATION} sekunder · Vitenskapbasert
          </p>
        </div>

        <div className="space-y-3">
          {SCENES.map((s, idx) => (
            <div
              key={s.id}
              className="group flex gap-4 bg-white/3 border border-white/8 hover:border-[#D4AF37]/30 transition-all cursor-pointer p-3"
              onClick={() => {
                goToScene(idx);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              data-testid={`storyboard-scene-${idx}`}
            >
              <div className="flex-shrink-0 w-14 h-14 overflow-hidden">
                <img
                  src={s.fallbackPoster}
                  alt={s.label}
                  className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity"
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[#D4AF37] text-xs font-mono font-bold">{s.label}</span>
                  <span className="text-white/30 text-xs">{s.storyboardDuration}s</span>
                </div>
                <p className="text-white/60 text-xs leading-relaxed line-clamp-2">{s.voiceOver}</p>
              </div>
              <div className="flex-shrink-0 self-center">
                <Play className="w-4 h-4 text-white/20 group-hover:text-[#D4AF37] transition-colors" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ScienceDetailSection() {
  const ingredients = [
    {
      img: goldSourceImg,
      name: "Betakaroten 20 mg",
      source: "Gold Source (naturlig)",
      desc: "Lagres i hudens fettlag og gir en gyllen undertone. 20 mg naturlig — mot 7–12 mg syntetisk i billige produkter.",
    },
    {
      img: blackCarrotImg,
      name: "Black Carrot",
      source: "Sort gulrot fra Tyrkia",
      desc: "Antocyaniner dypner og toner fargen. Motvirker det oransje skjæret. Finnes ikke i konkurrerende produkter.",
    },
    {
      img: copperImg,
      name: "Kobber 1 mg",
      source: "100% av daglig anbefalt inntak",
      desc: "Tyrosinase-kofaktor — absolutt nødvendig for melaninproduksjon. Uten kobber bremses brunfargeprosessen.",
    },
    {
      img: piperinImg,
      name: "Piperin 1,5 mg",
      source: "Bio-enhancer",
      desc: "Hemmer nedbrytning av betakaroten i tarmen. Øker biotilgjengeligheten med 150–200% ifølge kliniske studier.",
    },
    {
      img: moleculeImg,
      name: "Kollagen 300 mg + Vitamin C 200 mg",
      source: "250% av daglig anbefalt inntak",
      desc: "Hudens byggeklosser. Vitamin C er nødvendig for kollagensyntese. Pluss biotin, sink og 8 B-vitaminer.",
    },
  ];

  return (
    <section className="bg-[#0d0d0d] py-16 px-4 border-t border-white/10" data-testid="section-science-detail">
      <div className="max-w-3xl mx-auto">
        <div className="text-center mb-10">
          <span className="text-[#D4AF37] text-xs uppercase tracking-widest font-bold">Vitenskapsdelen</span>
          <h2 className="text-2xl md:text-3xl font-serif text-white mt-2">
            5 nøkkelingredienser — forklart
          </h2>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {ingredients.map((ing, idx) => (
            <div key={idx} className="flex gap-4 bg-white/3 border border-white/8 p-4" data-testid={`ingredient-detail-${idx}`}>
              <div className="flex-shrink-0 w-14 h-14 overflow-hidden">
                <img src={ing.img} alt={ing.name} className="w-full h-full object-cover opacity-70" />
              </div>
              <div>
                <p className="text-white text-sm font-bold mb-0.5">{ing.name}</p>
                <p className="text-[#D4AF37] text-xs mb-2">{ing.source}</p>
                <p className="text-white/50 text-xs leading-relaxed">{ing.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface CtaSectionProps {
  scrollToOrder: () => void;
}

export function MidCtaSection({ scrollToOrder }: CtaSectionProps) {
  return (
    <section className="bg-[#1a1205] py-12 px-4 text-center border-t border-[#D4AF37]/20" data-testid="section-cta-mid">
      <div className="max-w-xl mx-auto">
        <p className="text-[#D4AF37] text-xs uppercase tracking-widest font-bold mb-4">Klar til å bestille?</p>
        <h2 className="text-2xl md:text-3xl font-serif text-white font-bold mb-3">
          Start 6 uker før ferien.
        </h2>
        <p className="text-white/50 text-sm mb-8">
          Synlig glød fra uke 5. Full effekt etter 7–8 uker. Vedlikeholdes med daglig bruk.
        </p>
        <button
          onClick={() => {
            trackCTA("film_mid_cta");
            fbTrackInitiateCheckout(228);
            scrollToOrder();
          }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg transition-all"
          data-testid="button-mid-cta"
        >
          Bestill Royal Tan nå — fri frakt
        </button>
        <p className="text-white/30 text-xs mt-3">
          40% velkomstrabatt · Fri frakt · 14 dagers angrerett · Ingen bindingstid
        </p>
      </div>
    </section>
  );
}

export function FilmOrderSection() {
  return (
    <div id="film-order" data-testid="section-order">
      <OrderSection />
    </div>
  );
}

export function FilmFooter() {
  return (
    <footer className="border-t border-white/10 py-6 px-4 bg-[#0d0d0d]" data-testid="footer-film">
      <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
        <p className="text-xs text-white/30">© Royal Tan | betakaroten.plus</p>
        <div className="flex gap-4 text-xs text-white/30">
          <a href="/angrerett-retur" className="hover:text-[#D4AF37] transition-colors">Angrerett</a>
          <a href="/vilkar" className="hover:text-[#D4AF37] transition-colors">Vilkår</a>
          <a href="/personvern" className="hover:text-[#D4AF37] transition-colors">Personvern</a>
        </div>
      </div>
      <div className="max-w-3xl mx-auto mt-4">
        <p className="text-[10px] text-white/20 leading-relaxed">
          *Piperin-data basert på studier av piperinens effekt på biotilgjengelighet. Individuelle
          resultater kan variere. Royal Tan er et kosttilskudd og erstatter ikke medisinsk behandling.
          Annonsørinnhold.
        </p>
      </div>
    </footer>
  );
}

export function MobileStickyCtaFilm({ scrollToOrder }: CtaSectionProps) {
  return (
    <div
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#D4AF37] px-4 py-3 flex items-center justify-between"
      data-testid="sticky-cta-mobile-film"
    >
      <div>
        <p className="text-black text-xs font-bold leading-tight">Bestill nå — fri frakt</p>
        <p className="text-black/70 text-[10px]">40% rabatt · Ingen bindingstid</p>
      </div>
      <button
        onClick={() => {
          trackCTA("film_sticky_mobile");
          fbTrackInitiateCheckout(228);
          scrollToOrder();
        }}
        className="bg-black text-white text-xs font-bold px-4 py-2 shrink-0"
        data-testid="button-sticky-cta-film"
      >
        Bestill her
      </button>
    </div>
  );
}
