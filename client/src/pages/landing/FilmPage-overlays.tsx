import type { SceneConfig } from "./FilmPage-scenes";

interface SceneOverlayContentProps {
  scene: SceneConfig;
  skinImg: string;
  productImg: string;
  trackCTA: (label: string) => void;
  fbTrackInitiateCheckout: (value: number) => void;
  scrollToOrder: () => void;
}

export function SceneOverlayContent({
  scene, skinImg, productImg, trackCTA, fbTrackInitiateCheckout, scrollToOrder,
}: SceneOverlayContentProps) {
  return (
    <>
      {scene.id === 0 && (
        <div className="scene-content" data-testid="scene-content-0">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-4 font-mono">
            Scène 1 · 0:00–0:06
          </p>
          <h2 className="text-4xl md:text-6xl font-serif text-white font-bold leading-tight mb-6">
            {scene.overlayTitle}
          </h2>
          <div className="flex items-center justify-center gap-6 mt-4">
            <div className="text-center">
              <div className="w-20 h-20 md:w-28 md:h-28 rounded-full border-2 border-white/20 bg-stone-200/30" />
              <p className="text-white/40 text-xs mt-2">Norsk vinterhud</p>
            </div>
            <span className="text-[#D4AF37] text-2xl">↔</span>
            <div className="text-center">
              <div className="w-20 h-20 md:w-28 md:h-28 rounded-full border-2 border-[#D4AF37]/50 overflow-hidden">
                <img src={skinImg} alt="Gyllen hud" className="w-full h-full object-cover" />
              </div>
              <p className="text-[#D4AF37] text-xs mt-2">Gyllen glød</p>
            </div>
          </div>
        </div>
      )}

      {scene.id === 1 && (
        <div className="scene-content" data-testid="scene-content-1">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
            Scène 2 · 0:06–0:14
          </p>
          <div className="inline-block bg-red-500/20 border border-red-400/30 px-4 py-1.5 mb-6">
            <span className="text-red-300 text-xs font-bold uppercase tracking-widest">
              Gjenkjenner du deg?
            </span>
          </div>
          <h2 className="text-3xl md:text-5xl font-serif text-white font-bold leading-tight mb-4">
            {scene.overlayTitle}
          </h2>
          {scene.overlaySubtitle && (
            <p className="text-xl text-[#D4AF37] font-light">{scene.overlaySubtitle}</p>
          )}
          <div className="mt-8 flex items-center gap-3 bg-white/5 border border-white/10 px-5 py-3">
            <span className="text-2xl">❌</span>
            <span className="text-white/70 text-sm">
              Vanlig billig betakaroten → Oransje skjær
            </span>
          </div>
        </div>
      )}

      {scene.id === 2 && (
        <div className="w-full max-w-lg scene-content" data-testid="scene-content-2">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
            Scène 3 · 0:14–0:26 · Vitenskapsdelen
          </p>
          <h2 className="text-2xl md:text-3xl font-serif text-white font-bold mb-5">
            Melanin + Betakaroten
          </h2>
          <div className="space-y-3">
            {scene.scienceSteps?.map((step, idx) => (
              <div
                key={idx}
                className="flex items-center gap-4 bg-white/5 border border-white/10 px-4 py-3"
                data-testid={`science-step-${idx}`}
              >
                <span className="text-xl flex-shrink-0">{step.icon}</span>
                <span className="text-white text-sm font-medium">{step.text}</span>
                {step.badge && (
                  <span className="ml-auto text-[#D4AF37] text-xs font-bold bg-[#D4AF37]/10 px-2 py-0.5 flex-shrink-0">
                    {step.badge}
                  </span>
                )}
              </div>
            ))}
          </div>
          <p className="mt-4 text-white/40 text-xs italic">
            PLOS ONE: Karotenoid-glød = Like attraktivt som solbrenthet
          </p>
        </div>
      )}

      {scene.id === 3 && (
        <div className="scene-content" data-testid="scene-content-3">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
            Scène 4 · 0:26–0:32
          </p>
          <img
            src={productImg}
            alt="Royal Tan"
            className="w-40 md:w-56 mx-auto mb-6 drop-shadow-2xl"
            style={{ animation: "floatUp 3s ease-in-out infinite" }}
          />
          <h2 className="text-3xl md:text-5xl font-serif text-white font-bold mb-3 tracking-widest uppercase">
            {scene.overlayTitle}
          </h2>
          <p className="text-[#D4AF37] text-lg font-light mb-6">{scene.overlaySubtitle}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {["Betakaroten 20 mg", "Black Carrot", "Kobber 1 mg", "Piperin 1,5 mg"].map(
              (item) => (
                <span
                  key={item}
                  className="text-xs bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37] px-3 py-1"
                >
                  {item}
                </span>
              )
            )}
          </div>
        </div>
      )}

      {scene.id >= 4 && scene.id <= 7 && (
        <div className="scene-content" data-testid={`scene-content-${scene.id}`}>
          <p className="text-white/60 text-xs uppercase tracking-widest mb-4 font-mono">
            {scene.label}
          </p>
          <h2 className="text-3xl md:text-5xl font-serif text-white font-bold mb-3">
            {scene.overlayTitle}
          </h2>
          {scene.overlaySubtitle && (
            <p className="text-[#D4AF37] text-lg font-light mt-2">{scene.overlaySubtitle}</p>
          )}
          {scene.ingredients && (
            <div className="mt-6 space-y-3 w-full max-w-md">
              {scene.ingredients.map((ing, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-4 bg-[#D4AF37]/5 border border-[#D4AF37]/20 px-4 py-3"
                  data-testid={`ingredient-card-${scene.id}-${idx}`}
                >
                  <span className="text-2xl flex-shrink-0">{ing.icon}</span>
                  <div className="text-left">
                    <p className="text-white text-sm font-bold">{ing.name}</p>
                    <p className="text-[#D4AF37]/70 text-xs">{ing.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {scene.id === 8 && (
        <div className="w-full max-w-lg scene-content" data-testid="scene-content-8">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
            Scène 6 · 0:43–0:50 · Kundeanbefalinger
          </p>
          {scene.socialProof && (
            <div className="mb-4" data-testid="social-proof">
              <p className="text-5xl md:text-7xl font-serif text-[#D4AF37] font-bold">
                {scene.socialProof.count}
              </p>
              <p className="text-white/60 text-sm uppercase tracking-widest">nordmenn</p>
            </div>
          )}
          <div className="flex justify-center gap-1 mb-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <span key={i} className="text-[#D4AF37] text-xl">★</span>
            ))}
          </div>
          {scene.testimonial && (
            <div className="bg-white/5 border border-white/10 px-6 py-4" data-testid="testimonial">
              <p className="text-white/90 text-base font-serif italic leading-relaxed mb-3">
                {scene.testimonial.text}
              </p>
              <p className="text-[#D4AF37]/70 text-xs font-medium">{scene.testimonial.name}</p>
            </div>
          )}
        </div>
      )}

      {scene.id === 9 && (
        <div className="w-full max-w-lg scene-content" data-testid="scene-content-9">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
            Scène 7 · 0:50–0:55 · Tidslinje
          </p>
          <h2 className="text-2xl md:text-3xl font-serif text-white font-bold mb-6">
            Når ser du resultater?
          </h2>
          <div className="space-y-3">
            {scene.timeline?.map((step, idx) => (
              <div key={idx} className="flex items-center gap-4" data-testid={`timeline-step-${idx}`}>
                <div className="w-16 flex-shrink-0 text-right">
                  <span className="text-[#D4AF37] text-xs font-bold">{step.week}</span>
                </div>
                <div className="w-px h-8 bg-[#D4AF37]/30" />
                <div className="flex-1">
                  <p className="text-white text-sm font-medium">{step.label}</p>
                </div>
                <span className="text-[#D4AF37] text-xs font-mono">{step.check}</span>
              </div>
            ))}
          </div>
          {scene.overlaySubtitle && (
            <div className="mt-6 bg-[#D4AF37] text-black text-center py-3 px-6 font-bold">
              {scene.overlaySubtitle}
            </div>
          )}
        </div>
      )}

      {scene.id === 10 && (
        <div className="scene-content" data-testid="scene-content-10">
          <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
            Scène 8 · 0:55–1:00 · Bestill nå
          </p>
          <div className="space-y-3 mb-8">
            {scene.ctaItems?.map((item, idx) => (
              <div key={idx} data-testid={`cta-item-${idx}`}>
                {idx === 0 ? (
                  <p className="text-4xl md:text-6xl font-serif text-[#D4AF37] font-bold">{item}</p>
                ) : idx === (scene.ctaItems?.length ?? 0) - 1 ? (
                  <p className="text-white/60 text-lg underline">{item}</p>
                ) : (
                  <p className="text-white text-base">{item}</p>
                )}
              </div>
            ))}
          </div>
          <button
            onClick={() => {
              trackCTA("film_scene8_cta");
              fbTrackInitiateCheckout(228);
              scrollToOrder();
            }}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg transition-all"
            data-testid="button-film-cta"
          >
            Bestill Royal Tan — fri frakt
          </button>
        </div>
      )}
    </>
  );
}
