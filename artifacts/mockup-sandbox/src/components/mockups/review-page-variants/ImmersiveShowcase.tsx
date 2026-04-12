import React, { useState } from "react";
import { Star, CheckCircle, Video, FileVideo, Camera, Play, ThumbsUp, ChevronDown, Award, Sparkles, Filter, ChevronRight, X } from "lucide-react";

function StarRating({ rating, size = 16, className = "" }: { rating: number; size?: number; className?: string }) {
  return (
    <div className={`flex items-center gap-0.5 ${className}`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"}
        />
      ))}
    </div>
  );
}

function AttributeLine({ label, value, max = 5 }: { label: string; value: number; max?: number }) {
  const percentage = (value / max) * 100;
  return (
    <div className="flex items-center gap-4">
      <span className="w-32 text-stone-400 text-sm tracking-wide">{label}</span>
      <div className="flex-1 h-0.5 bg-stone-800 rounded-full overflow-hidden">
        <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${percentage}%` }} />
      </div>
      <span className="w-8 text-right text-sm font-medium text-[#D4AF37]">{value.toFixed(1)}</span>
    </div>
  );
}

const MOCK_REVIEWS = [
  { id: "1", customerName: "Kristine S.", rating: 5, title: "Fantastisk resultat!", content: "Etter 3 uker med Royal Tan merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Anbefaler sterkt!", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, brukervennlighet: 5, helpfulCount: 12, createdAt: "2026-03-15", hasVideo: true, videoThumbnail: "/__mockup/images/review-hero-sunbathing.png" },
  { id: "2", customerName: "Thomas M.", rating: 4, title: "God start", content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, men gløden har ikke kommet helt ennå. Gir det litt mer tid før jeg gir full pott, men absolutt lovende.", verifiedPurchase: true, gyllenGlod: 3, hudkvalitet: 4, opplevdVerdi: 4, brukervennlighet: 5, helpfulCount: 5, createdAt: "2026-03-20", hasVideo: false },
  { id: "3", customerName: "Ida K.", rating: 5, title: "Beste tilskuddet!", content: "Har prøvd mange betakarotentilskudd, men Royal Tan er det beste. Magen tåler det godt og resultatet kommer raskt.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 4, brukervennlighet: 5, helpfulCount: 8, createdAt: "2026-03-28", hasVideo: true, videoThumbnail: "/__mockup/images/hero.png" },
  { id: "4", customerName: "Emilie R.", rating: 5, title: "Får alltid komplimenter", content: "Elsker denne! Har brukt den fast i over 6 måneder, og jeg får stadig spørsmål om hvor jeg har vært på ferie.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 5, brukervennlighet: 5, helpfulCount: 24, createdAt: "2026-04-02", hasVideo: false },
  { id: "5", customerName: "Sofie L.", rating: 4, title: "Veldig fornøyd", content: "Enkel å svelge, ingen ettersmak. Synes huden min ser mye jevnere ut etter en måneds bruk.", verifiedPurchase: true, gyllenGlod: 4, hudkvalitet: 5, opplevdVerdi: 4, brukervennlighet: 5, helpfulCount: 2, createdAt: "2026-04-10", hasVideo: false },
];

export function ImmersiveShowcase() {
  const [showFormModal, setShowFormModal] = useState(false);
  const [step, setStep] = useState(1);
  const [includeVideo, setIncludeVideo] = useState(false);
  const [ratings, setRatings] = useState({
    overall: 0,
    gyllenGlod: 0,
    hudkvalitet: 0,
    opplevdVerdi: 0,
    brukervennlighet: 0,
  });
  const [villeAnbefalt, setVilleAnbefalt] = useState<boolean | null>(null);

  const stats = {
    averageRating: 4.7,
    approvedReviews: 124,
    attributeAverages: { gyllenGlod: 4.6, hudkvalitet: 4.5, opplevdVerdi: 4.3, brukervennlighet: 4.8 },
  };

  const InteractiveStarRating = ({ value, onChange, label, description }: { value: number; onChange: (v: number) => void; label: string; description?: string }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex flex-col gap-2 p-4 bg-stone-900/50 rounded-xl border border-stone-800">
        <div className="flex justify-between items-center">
          <div>
            <span className="text-stone-200 font-medium block">{label}</span>
            {description && <span className="text-stone-500 text-xs">{description}</span>}
          </div>
          <div className="flex items-center gap-1 cursor-pointer" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((s) => (
              <Star
                key={s}
                size={28}
                onClick={() => onChange(s)}
                onMouseEnter={() => setHover(s)}
                className={`transition-all ${s <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37] scale-110 drop-shadow-[0_0_8px_rgba(212,175,55,0.5)]" : "text-stone-700 hover:text-stone-500"}`}
              />
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-stone-300 font-sans selection:bg-[#D4AF37] selection:text-black">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-[#0A0A0A]/80 backdrop-blur-md border-b border-stone-800">
        <div className="container mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex flex-col">
            <span className="text-2xl font-['Playfair_Display'] tracking-wider text-white">
              ROYAL <span className="text-[#D4AF37]">TAN</span>
            </span>
          </div>
          <button 
            onClick={() => setShowFormModal(true)}
            className="px-6 py-2.5 bg-transparent border border-[#D4AF37] text-[#D4AF37] text-sm font-medium tracking-wide uppercase hover:bg-[#D4AF37] hover:text-black transition-all duration-500"
          >
            Del Din Erfaring
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative min-h-[90vh] flex items-center pt-20 overflow-hidden">
        <div className="absolute inset-0 z-0">
          <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A0A] via-[#0A0A0A]/80 to-transparent z-10" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0A] via-transparent to-transparent z-10" />
          <img 
            src="/__mockup/images/review-hero-sunbathing.png" 
            alt="Royal Tan Experience" 
            className="w-full h-full object-cover object-right opacity-60 mix-blend-luminosity"
          />
        </div>

        <div className="container mx-auto px-6 relative z-20">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#D4AF37] text-xs font-semibold tracking-widest uppercase mb-8">
              <Award size={14} />
              <span>Verifiserte Erfaringer</span>
            </div>
            <h1 className="text-6xl md:text-7xl font-['Playfair_Display'] text-white leading-tight mb-6">
              Virkeligheten er <br />
              <span className="italic text-[#D4AF37]">gyllen.</span>
            </h1>
            <p className="text-xl text-stone-400 mb-12 max-w-lg leading-relaxed">
              Hør historiene fra kvinner som har funnet sin dypeste, mest naturlige glød med Royal Tan. Ekte resultater, ekte mennesker.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-8 items-start sm:items-center">
              <div className="flex items-center gap-4">
                <p className="text-5xl font-['Playfair_Display'] text-white">{stats.averageRating}</p>
                <div>
                  <StarRating rating={Math.round(stats.averageRating)} size={20} />
                  <p className="text-sm text-stone-400 mt-1 uppercase tracking-wider">{stats.approvedReviews} Anmeldelser</p>
                </div>
              </div>
              <div className="h-12 w-px bg-stone-800 hidden sm:block" />
              <div className="flex -space-x-4">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className="w-12 h-12 rounded-full border-2 border-[#0A0A0A] bg-stone-800 overflow-hidden flex items-center justify-center text-xs">
                    <img src={MOCK_REVIEWS[i]?.videoThumbnail || "/__mockup/images/bottle.png"} className="w-full h-full object-cover opacity-50" alt="" />
                  </div>
                ))}
                <div className="w-12 h-12 rounded-full border-2 border-[#0A0A0A] bg-[#D4AF37] text-black flex items-center justify-center font-bold text-sm">
                  +120
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Video Reviews Section */}
      <section className="py-24 bg-[#0A0A0A] relative border-t border-stone-900">
        <div className="container mx-auto px-6">
          <div className="flex justify-between items-end mb-16">
            <div>
              <h2 className="text-4xl font-['Playfair_Display'] text-white mb-4">Se Forskjellen</h2>
              <p className="text-stone-400">Videoer fra våre mest fornøyde kunder</p>
            </div>
            <button className="flex items-center gap-2 text-[#D4AF37] hover:text-white transition-colors text-sm uppercase tracking-widest font-medium">
              Se alle videoer <ChevronRight size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {MOCK_REVIEWS.filter(r => r.hasVideo).concat(MOCK_REVIEWS[0]).slice(0,3).map((review, idx) => (
              <div key={idx} className="group relative aspect-[9/16] rounded-2xl overflow-hidden bg-stone-900 cursor-pointer">
                <img src={review.videoThumbnail} alt="" className="w-full h-full object-cover opacity-60 group-hover:opacity-40 transition-opacity duration-700" />
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/20 to-black/90" />
                
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-500 scale-90 group-hover:scale-100">
                  <div className="w-16 h-16 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37] backdrop-blur-sm flex items-center justify-center">
                    <Play className="text-[#D4AF37] ml-1" fill="currentColor" size={24} />
                  </div>
                </div>

                <div className="absolute bottom-0 left-0 right-0 p-6 translate-y-2 group-hover:translate-y-0 transition-transform duration-500">
                  <div className="flex items-center gap-2 mb-3">
                    <StarRating rating={review.rating} size={14} />
                  </div>
                  <h3 className="text-white font-['Playfair_Display'] text-xl mb-2">{review.title}</h3>
                  <div className="flex items-center justify-between">
                    <p className="text-stone-300 text-sm">{review.customerName}</p>
                    <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[#D4AF37] bg-[#D4AF37]/10 px-2 py-1 rounded">
                      <CheckCircle size={10} /> Verifisert
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Stats & All Reviews Grid */}
      <section className="py-24 bg-[#0F0F0F]">
        <div className="container mx-auto px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16">
            
            {/* Left Sidebar: Sticky Stats */}
            <div className="lg:col-span-4 space-y-12">
              <div className="sticky top-32">
                <div className="mb-12">
                  <h2 className="text-3xl font-['Playfair_Display'] text-white mb-8">Vurderinger</h2>
                  <div className="space-y-5">
                    <AttributeLine label="Gyllen glød" value={stats.attributeAverages.gyllenGlod} />
                    <AttributeLine label="Hudkvalitet" value={stats.attributeAverages.hudkvalitet} />
                    <AttributeLine label="Verdi for pengene" value={stats.attributeAverages.opplevdVerdi} />
                    <AttributeLine label="Enkel å bruke" value={stats.attributeAverages.brukervennlighet} />
                  </div>
                </div>

                <div className="bg-gradient-to-b from-stone-900 to-stone-950 border border-stone-800 rounded-2xl p-8 relative overflow-hidden">
                  <div className="absolute -right-12 -bottom-12 opacity-10">
                    <Sparkles size={120} className="text-[#D4AF37]" />
                  </div>
                  <h3 className="text-xl font-['Playfair_Display'] text-white mb-3">Vil du dele din erfaring?</h3>
                  <p className="text-stone-400 text-sm mb-6 leading-relaxed">
                    Legg igjen en tekst- eller videoanmeldelse og motta en eksklusiv gave som takk.
                  </p>
                  <ul className="space-y-3 mb-8">
                    <li className="flex items-center gap-3 text-sm">
                      <div className="w-6 h-6 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                        <Camera size={12} className="text-[#D4AF37]" />
                      </div>
                      <span><strong>100 kr</strong> rabatt for tekstanmeldelse</span>
                    </li>
                    <li className="flex items-center gap-3 text-sm">
                      <div className="w-6 h-6 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                        <Video size={12} className="text-[#D4AF37]" />
                      </div>
                      <span><strong>500 kr</strong> gavekort for video</span>
                    </li>
                  </ul>
                  <button 
                    onClick={() => setShowFormModal(true)}
                    className="w-full py-4 bg-[#D4AF37] text-black font-semibold tracking-wide uppercase text-sm hover:bg-white transition-colors"
                  >
                    Skriv Anmeldelse
                  </button>
                </div>
              </div>
            </div>

            {/* Right Side: Reviews List */}
            <div className="lg:col-span-8">
              <div className="flex justify-between items-center mb-8 border-b border-stone-800 pb-4">
                <span className="text-stone-400">{stats.approvedReviews} anmeldelser</span>
                <button className="flex items-center gap-2 text-stone-300 hover:text-white transition-colors text-sm">
                  <Filter size={16} /> Sorter etter: Nyeste
                </button>
              </div>

              <div className="space-y-8">
                {MOCK_REVIEWS.map((review) => (
                  <div key={review.id} className="group border-b border-stone-800/50 pb-8 last:border-0">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-full bg-stone-900 border border-stone-800 flex items-center justify-center text-lg font-['Playfair_Display'] text-[#D4AF37]">
                          {review.customerName.charAt(0)}
                        </div>
                        <div>
                          <div className="flex items-center gap-3">
                            <span className="font-medium text-white">{review.customerName}</span>
                            {review.verifiedPurchase && (
                              <span className="text-[10px] text-[#D4AF37] uppercase tracking-wider flex items-center gap-1">
                                <CheckCircle size={10} /> Verifisert
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-stone-500">{new Date(review.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}</span>
                        </div>
                      </div>
                      <StarRating rating={review.rating} size={14} />
                    </div>

                    <h4 className="text-xl font-['Playfair_Display'] text-white mb-3">{review.title}</h4>
                    <p className="text-stone-300 leading-relaxed mb-6">{review.content}</p>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 p-4 bg-stone-900/30 rounded-xl border border-stone-800/50">
                      <div>
                        <span className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Solbrun Farge</span>
                        <div className="text-[#D4AF37] font-medium">{review.gyllenGlod}/5</div>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Hudkvalitet</span>
                        <div className="text-[#D4AF37] font-medium">{review.hudkvalitet}/5</div>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Verdi</span>
                        <div className="text-[#D4AF37] font-medium">{review.opplevdVerdi}/5</div>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Bruk</span>
                        <div className="text-[#D4AF37] font-medium">{review.brukervennlighet}/5</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <button className="flex items-center gap-2 text-stone-500 hover:text-[#D4AF37] transition-colors text-xs uppercase tracking-wider">
                        <ThumbsUp size={14} /> Hjalp denne anmeldelsen? ({review.helpfulCount})
                      </button>
                    </div>
                  </div>
                ))}
                
                <div className="pt-8 text-center">
                  <button className="px-8 py-3 border border-stone-700 text-stone-300 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-all text-sm uppercase tracking-widest">
                    Last inn flere
                  </button>
                </div>
              </div>
            </div>
            
          </div>
        </div>
      </section>

      {/* Review Submission Modal (Immersive) */}
      {showFormModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-black/90 backdrop-blur-xl overflow-y-auto">
          <div className="bg-[#0A0A0A] w-full max-w-4xl border border-stone-800 rounded-2xl overflow-hidden relative flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="p-6 border-b border-stone-800 flex justify-between items-center bg-[#0A0A0A] sticky top-0 z-10">
              <h2 className="text-2xl font-['Playfair_Display'] text-white">Din Opplevelse</h2>
              <button onClick={() => setShowFormModal(false)} className="p-2 hover:bg-stone-900 rounded-full transition-colors text-stone-400 hover:text-white">
                <X size={24} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 sm:p-10 overflow-y-auto flex-1">
              {step === 1 ? (
                <div className="max-w-2xl mx-auto space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="text-center space-y-4">
                    <p className="text-[#D4AF37] uppercase tracking-widest text-sm font-semibold">Steg 1 av 2</p>
                    <h3 className="text-3xl font-['Playfair_Display'] text-white">Vurder Royal Tan</h3>
                  </div>

                  <div className="space-y-4">
                    <InteractiveStarRating 
                      label="Totalvurdering" 
                      description="Hva er ditt generelle inntrykk?"
                      value={ratings.overall} 
                      onChange={(v) => setRatings({...ratings, overall: v})} 
                    />
                    <InteractiveStarRating 
                      label="Solbrun Farge" 
                      description="Hvor god og naturlig ble fargen?"
                      value={ratings.gyllenGlod} 
                      onChange={(v) => setRatings({...ratings, gyllenGlod: v})} 
                    />
                    <InteractiveStarRating 
                      label="Hudkvalitet" 
                      description="Har du merket forskjell på huden?"
                      value={ratings.hudkvalitet} 
                      onChange={(v) => setRatings({...ratings, hudkvalitet: v})} 
                    />
                    <InteractiveStarRating 
                      label="Verdi for pengene" 
                      value={ratings.opplevdVerdi} 
                      onChange={(v) => setRatings({...ratings, opplevdVerdi: v})} 
                    />
                    <InteractiveStarRating 
                      label="Brukervennlighet" 
                      description="Var produktet lett å inkludere i hverdagen?"
                      value={ratings.brukervennlighet} 
                      onChange={(v) => setRatings({...ratings, brukervennlighet: v})} 
                    />
                  </div>

                  <div className="p-6 bg-stone-900/50 rounded-xl border border-stone-800">
                    <p className="text-stone-300 font-medium mb-4">Ville du anbefalt Royal Tan til en venn?</p>
                    <div className="flex gap-4">
                      <button 
                        onClick={() => setVilleAnbefalt(true)}
                        className={`flex-1 py-3 border rounded-lg transition-colors ${villeAnbefalt === true ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-[#D4AF37]' : 'border-stone-700 text-stone-400 hover:border-stone-500'}`}
                      >
                        Ja, absolutt
                      </button>
                      <button 
                        onClick={() => setVilleAnbefalt(false)}
                        className={`flex-1 py-3 border rounded-lg transition-colors ${villeAnbefalt === false ? 'border-white bg-white/10 text-white' : 'border-stone-700 text-stone-400 hover:border-stone-500'}`}
                      >
                        Nei
                      </button>
                    </div>
                  </div>

                  <button 
                    onClick={() => setStep(2)}
                    disabled={ratings.overall === 0}
                    className="w-full py-4 bg-[#D4AF37] text-black font-bold uppercase tracking-widest disabled:opacity-50 disabled:cursor-not-allowed hover:bg-white transition-colors"
                  >
                    Gå Videre
                  </button>
                </div>
              ) : (
                <div className="max-w-2xl mx-auto space-y-10 animate-in fade-in slide-in-from-right-8 duration-500">
                  <div className="text-center space-y-4">
                    <p className="text-[#D4AF37] uppercase tracking-widest text-sm font-semibold">Steg 2 av 2</p>
                    <h3 className="text-3xl font-['Playfair_Display'] text-white">Del Din Historie</h3>
                  </div>

                  <div className="space-y-6">
                    <div>
                      <label className="block text-stone-400 text-sm mb-2">Tittel på anmeldelse</label>
                      <input 
                        type="text" 
                        placeholder="F.eks. Fikk fantastisk glød etter 2 uker" 
                        className="w-full bg-stone-900 border border-stone-800 rounded-xl px-5 py-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-400 text-sm mb-2">Din erfaring</label>
                      <textarea 
                        rows={5}
                        placeholder="Fortell oss mer detaljert om din opplevelse..." 
                        className="w-full bg-stone-900 border border-stone-800 rounded-xl px-5 py-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none"
                      />
                    </div>
                  </div>

                  {/* Video Incentive Section */}
                  <div className="relative overflow-hidden rounded-2xl border border-[#D4AF37]/30 bg-gradient-to-br from-[#1C1C1C] to-black p-1">
                    <div className={`absolute inset-0 bg-[#D4AF37]/5 transition-opacity ${includeVideo ? 'opacity-100' : 'opacity-0'}`} />
                    <div className="relative bg-[#0A0A0A] rounded-xl p-6 sm:p-8">
                      <div className="flex flex-col sm:flex-row gap-6 items-start">
                        <div className="w-16 h-16 rounded-full bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0 border border-[#D4AF37]/20">
                          <Video size={28} className="text-[#D4AF37]" />
                        </div>
                        <div className="flex-1">
                          <h4 className="text-xl font-['Playfair_Display'] text-white mb-2">Få 500 kr i gavekort</h4>
                          <p className="text-stone-400 text-sm leading-relaxed mb-6">
                            Legg ved en kort video (30-120 sekunder) hvor du forteller om din erfaring med Royal Tan. Ved godkjent video mottar du et gavekort på 500 kr.
                          </p>
                          
                          <label className="flex items-center gap-3 cursor-pointer group">
                            <div className={`w-6 h-6 rounded border flex items-center justify-center transition-colors ${includeVideo ? 'bg-[#D4AF37] border-[#D4AF37]' : 'border-stone-600 group-hover:border-[#D4AF37]'}`}>
                              {includeVideo && <CheckCircle size={16} className="text-black" />}
                            </div>
                            <span className="text-stone-200 font-medium select-none">Ja, jeg vil laste opp en video!</span>
                          </label>

                          {includeVideo && (
                            <div className="mt-6 pt-6 border-t border-stone-800 animate-in fade-in slide-in-from-top-2">
                              <div className="border-2 border-dashed border-stone-700 rounded-xl p-8 text-center hover:border-[#D4AF37]/50 transition-colors cursor-pointer bg-stone-900/50">
                                <FileVideo size={32} className="mx-auto text-stone-500 mb-3" />
                                <p className="text-stone-300 font-medium mb-1">Dra og slipp video her</p>
                                <p className="text-stone-500 text-xs">MP4, MOV (Maks 200 MB)</p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-4 pt-4">
                    <button 
                      onClick={() => setStep(1)}
                      className="px-8 py-4 border border-stone-700 text-stone-300 hover:text-white transition-colors uppercase tracking-widest font-semibold text-sm"
                    >
                      Tilbake
                    </button>
                    <button 
                      className="flex-1 py-4 bg-[#D4AF37] text-black font-bold uppercase tracking-widest hover:bg-white transition-colors text-sm shadow-[0_0_20px_rgba(212,175,55,0.3)]"
                      onClick={() => setShowFormModal(false)}
                    >
                      Send Anmeldelse
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
