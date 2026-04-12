import React, { useState } from "react";
import { Star, CheckCircle, Video, Play, ArrowRight, Camera, Upload, ArrowRight as ArrowRightIcon } from "lucide-react";

// Helper components
const StarRating = ({ rating, size = 16, className = "" }: { rating: number; size?: number; className?: string }) => {
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-200"}
          strokeWidth={1}
        />
      ))}
    </div>
  );
};

const MOCK_REVIEWS = [
  {
    id: "1",
    customerName: "Kristine Solberg",
    rating: 5,
    title: "Den dype, naturlige gløden jeg alltid har lett etter.",
    content: "Etter bare tre uker med Royal Tan opplevde jeg en bemerkelsesverdig forvandling. Huden har fått en naturlig, gylden glød som ser ut som jeg nettopp kom hjem fra Rivieraen, uten en eneste soltime. Det er ikke bare fargen – huden føles fastere, sunnere og mer hydrert innenfra. Dette har blitt mitt absolutte must-have i skjønnhetsrutinen.",
    verifiedPurchase: true,
    gyllenGlod: 5,
    hudkvalitet: 5,
    opplevdVerdi: 5,
    brukervennlighet: 5,
    helpfulCount: 24,
    createdAt: "2026-03-15",
    hasVideo: true,
    image: "/__mockup/images/lene.png"
  },
  {
    id: "2",
    customerName: "Amalie H.",
    rating: 4,
    title: "En investering i huden min.",
    content: "Jeg var skeptisk i starten, men de tørre flekkene jeg pleide å ha på leggene er borte, og ansiktet mitt har en jevn, fin tone. Resultatet kom gradvis og elegant. Trekker én stjerne fordi jeg skulle ønske jeg visste om dette før sommeren startet.",
    verifiedPurchase: true,
    gyllenGlod: 4,
    hudkvalitet: 5,
    opplevdVerdi: 4,
    brukervennlighet: 5,
    helpfulCount: 12,
    createdAt: "2026-02-28",
    hasVideo: false,
    image: null
  },
  {
    id: "3",
    customerName: "Cecilie T.",
    rating: 5,
    title: "Komplimenter hver dag.",
    content: "Folk spør meg stadig hvilken foundation jeg bruker, og blir overrasket når jeg sier at gløden kommer innenfra. Det beste er at fargen ikke falmer skjoldete slik selvbruning gjør. Royal Tan gir en ekte, dyp brunfarge som holder seg jevn og vakker.",
    verifiedPurchase: true,
    gyllenGlod: 5,
    hudkvalitet: 4,
    opplevdVerdi: 5,
    brukervennlighet: 5,
    helpfulCount: 38,
    createdAt: "2026-01-10",
    hasVideo: true,
    image: "/__mockup/images/marianne.png"
  }
];

export function MagazineEditorial() {
  const [activeTab, setActiveTab] = useState<"stories" | "share">("stories");
  const [formStep, setFormStep] = useState(1);
  
  // Form State
  const [rating, setRating] = useState(0);
  const [dimensions, setDimensions] = useState({
    gyllenGlod: 0,
    hudkvalitet: 0,
    opplevdVerdi: 0,
    brukervennlighet: 0
  });

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#1C1C1C] font-sans selection:bg-[#D4AF37] selection:text-white">
      {/* Minimalist Navigation */}
      <nav className="border-b border-[#1C1C1C]/10 bg-[#FDFBF7] sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="text-2xl font-['Playfair_Display'] tracking-wider">
            ROYAL<span className="text-[#D4AF37]">TAN</span>
          </div>
          <div className="hidden md:flex items-center gap-12 text-xs uppercase tracking-widest font-semibold text-[#1C1C1C]/60">
            <a href="#" className="hover:text-[#1C1C1C] transition-colors">Produkter</a>
            <a href="#" className="hover:text-[#1C1C1C] transition-colors">Vitenskapen</a>
            <a href="#" className="text-[#1C1C1C] border-b border-[#1C1C1C] pb-1">Erfaringer</a>
          </div>
          <button className="bg-[#1C1C1C] text-white px-8 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-[#D4AF37] transition-colors">
            Kjøp Nå
          </button>
        </div>
      </nav>

      {/* Editorial Hero */}
      <header className="pt-24 pb-16 px-6 max-w-7xl mx-auto text-center">
        <h1 className="text-5xl md:text-7xl font-['Playfair_Display'] leading-tight mb-6 max-w-4xl mx-auto">
          Virkelige historier.<br />
          <span className="italic text-[#D4AF37]">Naturlige resultater.</span>
        </h1>
        <p className="text-lg md:text-xl text-[#1C1C1C]/60 max-w-2xl mx-auto font-light leading-relaxed mb-12">
          Oppdag hvordan norske kvinner oppnår en varig, gylden glød og forbedret hudkvalitet med vår premium formulering.
        </p>

        {/* Tab Navigation */}
        <div className="flex justify-center items-center gap-8 border-b border-[#1C1C1C]/10 max-w-md mx-auto">
          <button 
            onClick={() => setActiveTab("stories")}
            className={`pb-4 text-sm uppercase tracking-widest font-semibold transition-all ${
              activeTab === "stories" 
                ? "text-[#1C1C1C] border-b-2 border-[#1C1C1C]" 
                : "text-[#1C1C1C]/40 hover:text-[#1C1C1C]/70"
            }`}
          >
            Les Historier
          </button>
          <button 
            onClick={() => setActiveTab("share")}
            className={`pb-4 text-sm uppercase tracking-widest font-semibold transition-all ${
              activeTab === "share" 
                ? "text-[#1C1C1C] border-b-2 border-[#1C1C1C]" 
                : "text-[#1C1C1C]/40 hover:text-[#1C1C1C]/70"
            }`}
          >
            Del Din Opplevelse
          </button>
        </div>
      </header>

      {/* Content Area */}
      <main className="max-w-7xl mx-auto px-6 pb-32">
        {activeTab === "stories" ? (
          <div className="space-y-32">
            
            {/* The First Review - Large Editorial Feature */}
            <article className="grid md:grid-cols-12 gap-12 items-center">
              <div className="md:col-span-7 relative h-[600px]">
                <img 
                  src="/__mockup/images/review-hero-sunbathing.png" 
                  alt="Kristine Solberg" 
                  className="w-full h-full object-cover"
                />
                {MOCK_REVIEWS[0].hasVideo && (
                  <button className="absolute inset-0 m-auto w-24 h-24 bg-white/20 backdrop-blur-md rounded-full flex items-center justify-center border border-white/40 hover:scale-105 transition-transform group">
                    <Play className="text-white ml-2 group-hover:text-[#D4AF37] transition-colors" size={32} />
                  </button>
                )}
                <div className="absolute top-6 left-6 bg-white/90 backdrop-blur-sm px-4 py-2 text-xs uppercase tracking-widest font-semibold">
                  Månedens Historie
                </div>
              </div>
              <div className="md:col-span-5 flex flex-col justify-center">
                <div className="flex items-center gap-4 mb-6">
                  <StarRating rating={MOCK_REVIEWS[0].rating} size={20} />
                  <span className="text-[#1C1C1C]/40 text-sm">/ {MOCK_REVIEWS[0].createdAt}</span>
                </div>
                <h2 className="text-4xl font-['Playfair_Display'] leading-tight mb-8">
                  "{MOCK_REVIEWS[0].title}"
                </h2>
                <p className="text-lg leading-relaxed text-[#1C1C1C]/80 mb-10">
                  {MOCK_REVIEWS[0].content}
                </p>
                
                <div className="border-t border-[#1C1C1C]/10 pt-8 mb-8">
                  <div className="grid grid-cols-2 gap-y-4 text-sm">
                    <div className="flex flex-col">
                      <span className="text-[#1C1C1C]/50 mb-1 uppercase tracking-wider text-[10px]">Solbrun Farge</span>
                      <div className="flex gap-1">
                        {[1,2,3,4,5].map(i => <div key={i} className={`h-1 w-6 ${i <= MOCK_REVIEWS[0].gyllenGlod ? 'bg-[#D4AF37]' : 'bg-[#1C1C1C]/10'}`} />)}
                      </div>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[#1C1C1C]/50 mb-1 uppercase tracking-wider text-[10px]">Hudkvalitet</span>
                      <div className="flex gap-1">
                        {[1,2,3,4,5].map(i => <div key={i} className={`h-1 w-6 ${i <= MOCK_REVIEWS[0].hudkvalitet ? 'bg-[#D4AF37]' : 'bg-[#1C1C1C]/10'}`} />)}
                      </div>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[#1C1C1C]/50 mb-1 uppercase tracking-wider text-[10px]">Verdi</span>
                      <div className="flex gap-1">
                        {[1,2,3,4,5].map(i => <div key={i} className={`h-1 w-6 ${i <= MOCK_REVIEWS[0].opplevdVerdi ? 'bg-[#D4AF37]' : 'bg-[#1C1C1C]/10'}`} />)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-['Playfair_Display'] text-xl italic">{MOCK_REVIEWS[0].customerName}</div>
                    {MOCK_REVIEWS[0].verifiedPurchase && (
                      <div className="flex items-center gap-1.5 text-[#1C1C1C]/60 text-xs mt-1">
                        <CheckCircle size={12} className="text-[#D4AF37]" />
                        Verifisert Kjøp
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </article>

            {/* Statistics Banner */}
            <div className="bg-[#1C1C1C] text-white py-16 px-8 flex flex-col items-center justify-center text-center">
              <h3 className="font-['Playfair_Display'] text-3xl mb-8">Konsensusen</h3>
              <div className="flex items-center gap-6 mb-12">
                <div className="text-6xl font-light">4.7</div>
                <div className="flex flex-col items-start gap-2">
                  <StarRating rating={5} size={24} className="gap-1.5" />
                  <span className="text-white/60 text-sm uppercase tracking-widest">Basert på 24 Omtaler</span>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-12 w-full max-w-4xl">
                <div className="flex flex-col items-center">
                  <div className="text-3xl font-light text-[#D4AF37] mb-2">4.3</div>
                  <div className="text-xs uppercase tracking-widest text-white/60">Gyllen Glød</div>
                </div>
                <div className="flex flex-col items-center">
                  <div className="text-3xl font-light text-[#D4AF37] mb-2">4.5</div>
                  <div className="text-xs uppercase tracking-widest text-white/60">Hudkvalitet</div>
                </div>
                <div className="flex flex-col items-center">
                  <div className="text-3xl font-light text-[#D4AF37] mb-2">4.2</div>
                  <div className="text-xs uppercase tracking-widest text-white/60">Opplevd Verdi</div>
                </div>
                <div className="flex flex-col items-center">
                  <div className="text-3xl font-light text-[#D4AF37] mb-2">4.8</div>
                  <div className="text-xs uppercase tracking-widest text-white/60">Brukervennlighet</div>
                </div>
              </div>
            </div>

            {/* Secondary Reviews Grid */}
            <div className="grid md:grid-cols-2 gap-16">
              {MOCK_REVIEWS.slice(1).map((review) => (
                <article key={review.id} className="flex flex-col">
                  {review.image && (
                    <div className="h-[400px] mb-8 relative">
                      <img src={review.image} alt={review.customerName} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="flex-1 flex flex-col justify-center bg-white p-10 border border-[#1C1C1C]/5 shadow-xl shadow-[#1C1C1C]/5">
                    <StarRating rating={review.rating} size={16} className="mb-6" />
                    <h3 className="text-2xl font-['Playfair_Display'] leading-snug mb-4">"{review.title}"</h3>
                    <p className="text-[#1C1C1C]/70 leading-relaxed mb-8 flex-1">{review.content}</p>
                    <div className="flex items-center justify-between border-t border-[#1C1C1C]/10 pt-6">
                      <div>
                        <div className="font-semibold text-sm uppercase tracking-widest">{review.customerName}</div>
                        {review.verifiedPurchase && (
                          <div className="flex items-center gap-1.5 text-[#1C1C1C]/50 text-xs mt-1">
                            <CheckCircle size={12} className="text-[#D4AF37]" />
                            Verifisert Kjøp
                          </div>
                        )}
                      </div>
                      <span className="text-[#1C1C1C]/30 text-xs">{review.createdAt}</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="text-center">
              <button className="border border-[#1C1C1C] text-[#1C1C1C] px-10 py-4 text-xs uppercase tracking-widest font-semibold hover:bg-[#1C1C1C] hover:text-white transition-colors">
                Last Inn Flere Historier
              </button>
            </div>
          </div>
        ) : (
          /* Form Area */
          <div className="max-w-4xl mx-auto">
            <div className="grid md:grid-cols-12 gap-16">
              
              <div className="md:col-span-7">
                <h2 className="text-4xl font-['Playfair_Display'] mb-8">Fortell oss din historie.</h2>
                <p className="text-lg text-[#1C1C1C]/60 mb-12 font-light">
                  Din opplevelse betyr noe. Del din ærlige tilbakemelding med oss, og hjelp andre kvinner med å ta et informert valg.
                </p>

                <div className="space-y-12">
                  {/* Step 1: Overall Rating */}
                  <section>
                    <div className="flex items-baseline justify-between mb-4">
                      <h3 className="text-sm uppercase tracking-widest font-semibold">1. Din Totalvurdering</h3>
                      <span className="text-[#1C1C1C]/40 text-xs">Påkrevd</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button 
                          key={star}
                          onClick={() => setRating(star)}
                          className="hover:scale-110 transition-transform"
                        >
                          <Star 
                            size={40} 
                            strokeWidth={1}
                            className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-200"} 
                          />
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Step 2: Dimensions */}
                  <section>
                    <div className="flex items-baseline justify-between mb-6">
                      <h3 className="text-sm uppercase tracking-widest font-semibold">2. Detaljene</h3>
                      <span className="text-[#1C1C1C]/40 text-xs">Påkrevd</span>
                    </div>
                    <div className="space-y-6 bg-white p-8 border border-[#1C1C1C]/10 shadow-sm">
                      {[
                        { key: "gyllenGlod", label: "Solbrun farge & glød" },
                        { key: "hudkvalitet", label: "Forbedring av hudkvalitet" },
                        { key: "opplevdVerdi", label: "Verdi for pengene" },
                        { key: "brukervennlighet", label: "Enkelhet i rutinen" }
                      ].map((dim) => (
                        <div key={dim.key} className="flex justify-between items-center">
                          <span className="text-sm text-[#1C1C1C]/80">{dim.label}</span>
                          <div className="flex gap-1">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                onClick={() => setDimensions(prev => ({ ...prev, [dim.key]: star }))}
                                className={`w-8 h-8 rounded-full border border-[#1C1C1C]/10 flex items-center justify-center text-xs transition-colors ${
                                  star <= dimensions[dim.key as keyof typeof dimensions] 
                                    ? "bg-[#D4AF37] text-white border-[#D4AF37]" 
                                    : "hover:bg-[#1C1C1C]/5"
                                }`}
                              >
                                {star}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Step 3: Text */}
                  <section>
                    <div className="flex items-baseline justify-between mb-4">
                      <h3 className="text-sm uppercase tracking-widest font-semibold">3. Din Historie</h3>
                      <span className="text-[#1C1C1C]/40 text-xs">Påkrevd</span>
                    </div>
                    <div className="space-y-4">
                      <input 
                        type="text" 
                        placeholder="En kort tittel for anmeldelsen..." 
                        className="w-full border-b border-[#1C1C1C]/20 bg-transparent py-4 text-xl font-['Playfair_Display'] placeholder:text-[#1C1C1C]/30 focus:outline-none focus:border-[#D4AF37] transition-colors"
                      />
                      <textarea 
                        rows={5} 
                        placeholder="Fortell oss om din opplevelse. Hva fungerte bra? Var det noe du ikke likte?"
                        className="w-full border border-[#1C1C1C]/20 bg-white p-4 placeholder:text-[#1C1C1C]/30 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none"
                      />
                    </div>
                  </section>

                  {/* Submit Button */}
                  <div className="pt-6 border-t border-[#1C1C1C]/10">
                    <button className="w-full bg-[#1C1C1C] text-white px-8 py-5 text-sm uppercase tracking-widest font-semibold hover:bg-[#D4AF37] transition-colors flex items-center justify-center gap-3">
                      Send Inn Historie <ArrowRightIcon size={18} />
                    </button>
                  </div>

                </div>
              </div>

              {/* Form Sidebar */}
              <div className="md:col-span-5 space-y-8">
                
                {/* Product Image used tastefully once */}
                <div className="bg-[#1C1C1C] p-8 text-center text-white relative overflow-hidden h-[400px] flex flex-col justify-end">
                  <div className="absolute inset-0 flex justify-center -top-12">
                    <img 
                      src="/__mockup/images/rt-bottle-box.png" 
                      alt="Royal Tan" 
                      className="h-[120%] w-auto object-contain opacity-90 drop-shadow-2xl"
                    />
                  </div>
                  <div className="relative z-10 bg-gradient-to-t from-[#1C1C1C] via-[#1C1C1C]/80 to-transparent pt-24 pb-4">
                    <h4 className="font-['Playfair_Display'] text-2xl mb-2 text-[#D4AF37]">Takk for at du deler</h4>
                    <p className="text-white/60 text-sm font-light">Din mening er uvurderlig for oss.</p>
                  </div>
                </div>

                {/* Incentives */}
                <div className="bg-white border border-[#1C1C1C]/10 p-8 shadow-sm">
                  <h4 className="text-sm uppercase tracking-widest font-semibold mb-6">Belønninger</h4>
                  
                  <div className="space-y-6">
                    <div className="flex gap-4">
                      <div className="w-10 h-10 bg-[#1C1C1C]/5 rounded-full flex items-center justify-center flex-shrink-0">
                        <Upload size={18} className="text-[#1C1C1C]" />
                      </div>
                      <div>
                        <div className="font-semibold mb-1">Tekstanmeldelse</div>
                        <p className="text-sm text-[#1C1C1C]/60 mb-2 font-light">Del din ærlige mening og motta en rabattkode.</p>
                        <div className="inline-block bg-[#1C1C1C] text-white text-xs px-3 py-1 font-semibold uppercase tracking-wider">
                          100 kr Rabatt
                        </div>
                      </div>
                    </div>

                    <div className="w-full h-px bg-[#1C1C1C]/10"></div>

                    <div className="flex gap-4">
                      <div className="w-10 h-10 bg-[#D4AF37]/10 rounded-full flex items-center justify-center flex-shrink-0">
                        <Video size={18} className="text-[#D4AF37]" />
                      </div>
                      <div>
                        <div className="font-semibold mb-1 text-[#D4AF37]">Videoanmeldelse</div>
                        <p className="text-sm text-[#1C1C1C]/60 mb-3 font-light">Last opp en kort video (30-120 sek) hvor du forteller om din opplevelse. Ved godkjenning mottar du et eksklusivt gavekort.</p>
                        
                        <div className="bg-[#1C1C1C]/5 border border-[#1C1C1C]/10 p-4 text-center cursor-pointer hover:bg-[#1C1C1C]/10 transition-colors mb-3">
                          <Camera size={24} className="mx-auto text-[#1C1C1C]/40 mb-2" />
                          <span className="text-xs uppercase tracking-widest font-semibold text-[#1C1C1C]/60">Legg Til Video</span>
                        </div>

                        <div className="inline-block bg-[#D4AF37] text-white text-xs px-3 py-1 font-semibold uppercase tracking-wider">
                          500 kr Gavekort
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

              </div>

            </div>
          </div>
        )}
      </main>
    </div>
  );
}
