import React, { useState, useEffect } from "react";
import { Star, CheckCircle, Upload, X, Quote, ThumbsUp, ShoppingCart, Pen, Sun, Sparkles, Droplets, Gem, Video, Gift, FileVideo, Camera, ChevronDown, Filter, ChevronRight, Play } from "lucide-react";

// --- Types & Mock Data ---
interface Review {
  id: string;
  customerName: string;
  rating: number;
  title: string;
  content: string;
  verifiedPurchase: boolean;
  gyllenGlod: number;
  hudkvalitet: number;
  opplevdVerdi: number;
  brukervennlighet: number;
  helpfulCount: number;
  createdAt: string;
  hasVideo: boolean;
}

const MOCK_REVIEWS: Review[] = [
  { 
    id: "1", customerName: "Kristine S.", rating: 5, title: "Fantastisk resultat!", 
    content: "Etter 3 uker med Royal Tan merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Det føles som jeg har vært en helg i syden. Anbefaler sterkt!", 
    verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, brukervennlighet: 5, helpfulCount: 12, createdAt: "2024-03-15", hasVideo: true 
  },
  { 
    id: "2", customerName: "Thomas M.", rating: 4, title: "God start", 
    content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, men den dype gløden har ikke kommet helt ennå. Gir det litt mer tid, men magen tåler det i hvert fall veldig bra.", 
    verifiedPurchase: true, gyllenGlod: 3, hudkvalitet: 4, opplevdVerdi: 4, brukervennlighet: 5, helpfulCount: 5, createdAt: "2024-03-20", hasVideo: false 
  },
  { 
    id: "3", customerName: "Ida K.", rating: 5, title: "Beste tilskuddet!", 
    content: "Har prøvd mange betakarotentilskudd, men Royal Tan er det beste. Fargen blir ikke oransje, men en dyp gyldenbrun tone. Elsker at den også inneholder ingredienser for huden generelt.", 
    verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 4, brukervennlighet: 5, helpfulCount: 8, createdAt: "2024-03-28", hasVideo: false 
  },
  { 
    id: "4", customerName: "Silje R.", rating: 5, title: "Imponert over kvaliteten", 
    content: "Føler at dette er et skikkelig premium produkt. Emballasjen er lekker, og effekten er akkurat som lovet. Har fått mange komplimenter for gløden min i det siste.", 
    verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 4, brukervennlighet: 5, helpfulCount: 3, createdAt: "2024-04-02", hasVideo: false 
  },
];

const STATS = {
  averageRating: 4.7,
  approvedReviews: 124,
  attributeAverages: { gyllenGlod: 4.6, hudkvalitet: 4.5, opplevdVerdi: 4.2, brukervennlighet: 4.8 },
};

// --- Components ---
function StarRating({ rating, size = 16, className = "" }: { rating: number; size?: number, className?: string }) {
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star 
          key={star} 
          size={size} 
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700/30"} 
        />
      ))}
    </div>
  );
}

function StatRing({ label, value, max = 5 }: { label: string; value: number; max?: number }) {
  const percentage = (value / max) * 100;
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-20 h-20 flex items-center justify-center">
        <svg className="transform -rotate-90 w-20 h-20">
          <circle cx="40" cy="40" r={radius} stroke="currentColor" strokeWidth="4" fill="transparent" className="text-stone-800" />
          <circle cx="40" cy="40" r={radius} stroke="currentColor" strokeWidth="4" fill="transparent" strokeDasharray={circumference} strokeDashoffset={strokeDashoffset} className="text-[#D4AF37] transition-all duration-1000 ease-out" />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-[#D4AF37] font-semibold text-lg">{value.toFixed(1)}</span>
        </div>
      </div>
      <span className="text-stone-400 text-xs font-medium uppercase tracking-wider text-center">{label}</span>
    </div>
  );
}

export function ProgressiveReveal() {
  const [activeTab, setActiveTab] = useState<"all" | "photo" | "video">("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "highest" | "lowest">("newest");
  
  // Form State
  const [formStep, setFormStep] = useState(1);
  const [formRating, setFormRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [formAttrs, setFormAttrs] = useState({
    gyllenGlod: 0, hudkvalitet: 0, opplevdVerdi: 0, brukervennlighet: 0
  });
  const [includeVideo, setIncludeVideo] = useState(false);
  const [villeAnbefalt, setVilleAnbefalt] = useState<boolean | null>(null);
  
  // Reveal animations
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleNextStep = () => {
    if (formStep < 4) setFormStep(formStep + 1);
  };

  const filteredReviews = MOCK_REVIEWS.filter(r => {
    if (activeTab === "video") return r.hasVideo;
    return true;
  }).sort((a, b) => {
    if (sortOrder === "highest") return b.rating - a.rating;
    if (sortOrder === "lowest") return a.rating - b.rating;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return (
    <div className="min-h-screen bg-[#0C0C0C] text-stone-300 selection:bg-[#D4AF37]/30 selection:text-[#D4AF37] font-sans overflow-x-hidden">
      {/* Header */}
      <header className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${scrolled ? 'bg-[#0C0C0C]/90 backdrop-blur-md py-4 border-b border-white/5' : 'bg-transparent py-6'}`}>
        <div className="container mx-auto px-6 max-w-6xl flex items-center justify-between">
          <div className="flex flex-col">
            <span className="text-2xl font-['Playfair_Display'] tracking-wide">
              <span className="text-[#D4AF37]">ROYAL</span>{" "}
              <span className="text-white">TAN</span>
            </span>
          </div>
          <a href="#" className="hidden md:flex text-sm text-stone-400 hover:text-white transition-colors items-center gap-2">
            <ShoppingCart size={16} />
            Bestill nå
          </a>
        </div>
      </header>

      {/* Act 1: The Result (Stats Hero) */}
      <section className="relative min-h-[90vh] flex flex-col items-center justify-center pt-24 pb-12">
        <div className="absolute inset-0 z-0">
          <img src="/__mockup/images/review-hero-sunbathing.png" alt="Background" className="w-full h-full object-cover opacity-20 object-center mix-blend-luminosity" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0C0C0C] via-[#0C0C0C]/80 to-[#0C0C0C]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(212,175,55,0.05)_0%,transparent_70%)]" />
        </div>

        <div className="container mx-auto px-6 max-w-4xl relative z-10 text-center flex flex-col items-center">
          <span className="text-[#D4AF37] text-sm font-semibold tracking-[0.2em] uppercase mb-4 opacity-0 animate-[fadeIn_1s_ease-out_forwards]">Bevist Effekt</span>
          <h1 className="text-5xl md:text-7xl font-['Playfair_Display'] text-white mb-8 leading-tight opacity-0 animate-[fadeInUp_1s_ease-out_0.2s_forwards]">
            Resultater som <span className="italic text-[#E5C76B]">taler</span> for seg selv
          </h1>
          
          <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-8 md:p-12 w-full max-w-3xl opacity-0 animate-[fadeInUp_1s_ease-out_0.4s_forwards]">
            <div className="flex flex-col md:flex-row items-center justify-between gap-12">
              <div className="text-center md:text-left flex-1">
                <div className="flex items-center justify-center md:justify-start gap-4 mb-2">
                  <span className="text-6xl md:text-7xl font-['Playfair_Display'] text-white">{STATS.averageRating}</span>
                  <div className="flex flex-col items-start gap-1">
                    <StarRating rating={5} size={24} />
                    <span className="text-stone-400 text-sm">{STATS.approvedReviews} verifiserte omtaler</span>
                  </div>
                </div>
                <p className="text-stone-400 mt-4 max-w-sm">
                  Basert på tilbakemeldinger fra ekte kunder som har brukt Royal Tan over tid.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-6 md:gap-8 flex-1">
                <StatRing label="Glød" value={STATS.attributeAverages.gyllenGlod} />
                <StatRing label="Kvalitet" value={STATS.attributeAverages.hudkvalitet} />
              </div>
            </div>
          </div>

          <div className="mt-16 animate-bounce opacity-0 animate-[fadeIn_1s_ease-out_1s_forwards]">
            <ChevronDown size={32} className="text-stone-600" />
          </div>
        </div>
      </section>

      {/* Act 2: The Stories (Reviews Feed) */}
      <section className="py-24 relative bg-[#0C0C0C]">
        <div className="container mx-auto px-6 max-w-5xl">
          <div className="flex flex-col md:flex-row items-center justify-between mb-16 gap-6">
            <div>
              <h2 className="text-3xl md:text-4xl font-['Playfair_Display'] text-white mb-2">Ekte erfaringer</h2>
              <p className="text-stone-400">Les historiene til de som allerede har funnet gløden.</p>
            </div>
            
            <div className="flex items-center gap-4 bg-white/5 p-1 rounded-xl border border-white/10">
              <button 
                onClick={() => setActiveTab("all")}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === "all" ? "bg-white/10 text-white shadow-sm" : "text-stone-400 hover:text-stone-200"}`}
              >
                Alle
              </button>
              <button 
                onClick={() => setActiveTab("video")}
                className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-all ${activeTab === "video" ? "bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20" : "text-stone-400 hover:text-stone-200"}`}
              >
                <Video size={14} />
                Video
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8">
            {filteredReviews.map((review, i) => (
              <div 
                key={review.id} 
                className="group relative bg-gradient-to-br from-white/5 to-transparent border border-white/10 hover:border-[#D4AF37]/30 rounded-2xl p-6 md:p-10 transition-all duration-500 overflow-hidden"
              >
                {/* Decorative background glow on hover */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37]/5 blur-[100px] rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none" />

                <div className="flex flex-col md:flex-row gap-8 md:gap-12 relative z-10">
                  {/* Left Column: Author & Meta */}
                  <div className="md:w-1/3 flex flex-col gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#1a1a1a] to-[#0c0c0c] border border-white/10 flex items-center justify-center font-['Playfair_Display'] text-xl text-[#D4AF37]">
                        {review.customerName.charAt(0)}
                      </div>
                      <div>
                        <h4 className="text-white font-medium text-lg">{review.customerName}</h4>
                        <div className="flex items-center gap-2 mt-1">
                          {review.verifiedPurchase && (
                            <span className="text-xs text-[#D4AF37] flex items-center gap-1">
                              <CheckCircle size={12} /> Verifisert
                            </span>
                          )}
                          <span className="text-stone-600 text-xs">•</span>
                          <span className="text-stone-500 text-xs">
                            {new Date(review.createdAt).toLocaleDateString("nb-NO", { month: "short", year: "numeric" })}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-black/30 rounded-xl p-4 mt-2">
                      <div className="space-y-3">
                        {[
                          { label: "Glød", value: review.gyllenGlod },
                          { label: "Kvalitet", value: review.hudkvalitet },
                          { label: "Verdi", value: review.opplevdVerdi }
                        ].map((attr) => (
                          <div key={attr.label} className="flex items-center justify-between text-xs">
                            <span className="text-stone-400">{attr.label}</span>
                            <div className="flex items-center gap-1">
                              <span className="text-white font-medium mr-2">{attr.value}</span>
                              <div className="w-16 h-1 bg-stone-800 rounded-full overflow-hidden">
                                <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(attr.value/5)*100}%` }} />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Content */}
                  <div className="md:w-2/3 flex flex-col justify-center">
                    <div className="flex items-center gap-3 mb-4">
                      <StarRating rating={review.rating} size={18} />
                      <h3 className="text-xl md:text-2xl font-['Playfair_Display'] text-white">{review.title}</h3>
                    </div>
                    
                    <p className="text-stone-300 text-base md:text-lg leading-relaxed font-light mb-6">
                      <Quote className="inline text-stone-700 w-5 h-5 -mt-2 mr-2 rotate-180" />
                      {review.content}
                    </p>

                    {review.hasVideo && (
                      <div className="mt-auto inline-flex items-center gap-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-full pl-2 pr-4 py-2 cursor-pointer transition-colors w-max group/video">
                        <div className="w-8 h-8 rounded-full bg-[#D4AF37] text-black flex items-center justify-center group-hover/video:scale-110 transition-transform">
                          <Play size={14} className="ml-0.5" />
                        </div>
                        <span className="text-sm font-medium text-white">Se video</span>
                        <span className="text-xs text-stone-500">1:24</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          
          <div className="mt-12 text-center">
            <button className="px-8 py-3 rounded-full border border-white/20 text-stone-300 hover:text-white hover:bg-white/5 transition-all text-sm font-medium">
              Last inn flere erfaringer
            </button>
          </div>
        </div>
      </section>

      {/* Act 3: The Invitation (Review Form) */}
      <section className="py-32 relative bg-[#111111] overflow-hidden border-t border-white/5">
        <div className="absolute right-0 top-1/2 -translate-y-1/2 w-[500px] h-[500px] opacity-20 pointer-events-none hidden lg:block">
          <img src="/__mockup/images/rt-bottle-box.png" alt="Product" className="w-full h-full object-contain drop-shadow-[0_0_100px_rgba(212,175,55,0.4)] blur-sm" />
        </div>

        <div className="container mx-auto px-6 max-w-3xl relative z-10">
          <div className="text-center mb-12">
            <span className="text-[#D4AF37] mb-4 inline-block"><Pen size={32} strokeWidth={1} /></span>
            <h2 className="text-4xl font-['Playfair_Display'] text-white mb-4">Din tur til å stråle</h2>
            <p className="text-stone-400 text-lg">Del din ærlige opplevelse og bli belønnet.</p>
          </div>

          <div className="bg-[#0C0C0C] rounded-3xl border border-white/10 shadow-2xl p-6 md:p-10 relative overflow-hidden">
            {/* Form Progress */}
            <div className="flex items-center justify-between mb-12 relative">
              <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-stone-800 -translate-y-1/2 z-0" />
              <div className="absolute top-1/2 left-0 h-0.5 bg-[#D4AF37] -translate-y-1/2 z-0 transition-all duration-500" style={{ width: `${((formStep - 1) / 3) * 100}%` }} />
              
              {[1, 2, 3, 4].map(step => (
                <div key={step} className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium transition-all duration-300 ${step < formStep ? 'bg-[#D4AF37] text-black shadow-[0_0_15px_rgba(212,175,55,0.4)]' : step === formStep ? 'bg-[#1a1a1a] border-2 border-[#D4AF37] text-[#D4AF37]' : 'bg-[#1a1a1a] border-2 border-stone-800 text-stone-600'}`}>
                  {step < formStep ? <CheckCircle size={18} /> : step}
                </div>
              ))}
            </div>

            <div className="min-h-[360px] flex flex-col">
              {/* Step 1: Overall Rating & Dimension Rating */}
              {formStep === 1 && (
                <div className="animate-[fadeIn_0.4s_ease-out]">
                  <h3 className="text-2xl font-['Playfair_Display'] text-white text-center mb-8">Hvordan var din opplevelse?</h3>
                  
                  <div className="flex justify-center mb-10">
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button 
                          key={s}
                          type="button"
                          onMouseEnter={() => setHoverRating(s)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={() => setFormRating(s)}
                          className="p-1 transition-transform hover:scale-110"
                        >
                          <Star 
                            size={48} 
                            className={s <= (hoverRating || formRating) ? "text-[#D4AF37] fill-[#D4AF37] drop-shadow-[0_0_10px_rgba(212,175,55,0.3)]" : "text-stone-800"} 
                            strokeWidth={1}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  {formRating > 0 && (
                    <div className="space-y-6 animate-[fadeInUp_0.4s_ease-out]">
                      <div className="h-px w-full bg-white/5 my-6" />
                      <p className="text-center text-stone-400 text-sm mb-4">Vurder spesifikke områder (valgfritt)</p>
                      
                      {[
                        { key: 'gyllenGlod', label: 'Solbrun farge & glød' },
                        { key: 'hudkvalitet', label: 'Hudkvalitet' },
                        { key: 'opplevdVerdi', label: 'Verdi for pengene' },
                        { key: 'brukervennlighet', label: 'Brukervennlighet' }
                      ].map((attr) => (
                        <div key={attr.key} className="flex items-center justify-between">
                          <span className="text-stone-300">{attr.label}</span>
                          <div className="flex gap-1">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <button 
                                key={s}
                                type="button"
                                onClick={() => setFormAttrs(prev => ({ ...prev, [attr.key]: s }))}
                                className="p-1"
                              >
                                <Star 
                                  size={20} 
                                  className={s <= formAttrs[attr.key as keyof typeof formAttrs] ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-800 hover:text-stone-600"} 
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: Text Review */}
              {formStep === 2 && (
                <div className="animate-[fadeIn_0.4s_ease-out]">
                  <h3 className="text-2xl font-['Playfair_Display'] text-white text-center mb-8">Fortell mer</h3>
                  
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm text-stone-400 mb-2">Tittel på anmeldelse</label>
                      <input 
                        type="text" 
                        placeholder="Eks: Fantastisk glød på kort tid" 
                        className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-5 py-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-sm text-stone-400 mb-2">Din opplevelse</label>
                      <textarea 
                        rows={4} 
                        placeholder="Hvor lenge har du brukt produktet? Hvilke resultater merket du? Hva likte du best?" 
                        className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-5 py-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none"
                      />
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex items-start gap-4">
                      <Gift size={20} className="text-[#D4AF37] flex-shrink-0 mt-1" />
                      <div>
                        <h4 className="text-white text-sm font-medium mb-1">Gave som takk</h4>
                        <p className="text-stone-400 text-xs leading-relaxed">Når du fullfører anmeldelsen mottar du en rabattkode på <strong className="text-[#D4AF37]">100 kr</strong> til ditt neste kjøp.</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3: Media & Video Incentive */}
              {formStep === 3 && (
                <div className="animate-[fadeIn_0.4s_ease-out]">
                  <h3 className="text-2xl font-['Playfair_Display'] text-white text-center mb-8">Gjør det personlig</h3>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
                    {/* Option 1: Standard / Photos */}
                    <div 
                      className={`border ${!includeVideo ? 'border-[#D4AF37] bg-[#D4AF37]/5' : 'border-white/10 bg-[#1a1a1a] opacity-60'} rounded-2xl p-6 cursor-pointer transition-all hover:border-[#D4AF37]/50`}
                      onClick={() => setIncludeVideo(false)}
                    >
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <Camera className={!includeVideo ? 'text-[#D4AF37]' : 'text-stone-500'} />
                          <h4 className="text-white font-medium">Bilder</h4>
                        </div>
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${!includeVideo ? 'border-[#D4AF37] bg-[#D4AF37]' : 'border-stone-600'}`}>
                          {!includeVideo && <div className="w-2 h-2 bg-black rounded-full" />}
                        </div>
                      </div>
                      <p className="text-stone-400 text-sm mb-4">Last opp før/etter bilder av resultatet ditt.</p>
                      <span className="text-xs text-stone-500 px-3 py-1 bg-white/5 rounded-full inline-block">Behold 100 kr rabatt</span>
                    </div>

                    {/* Option 2: Video (Premium) */}
                    <div 
                      className={`border ${includeVideo ? 'border-[#D4AF37] bg-[#D4AF37]/5 shadow-[0_0_30px_rgba(212,175,55,0.15)]' : 'border-white/10 bg-[#1a1a1a]'} rounded-2xl p-6 cursor-pointer transition-all hover:border-[#D4AF37]/50 relative overflow-hidden`}
                      onClick={() => setIncludeVideo(true)}
                    >
                      <div className="absolute top-0 right-0 bg-[#D4AF37] text-black text-[10px] font-bold px-3 py-1 uppercase tracking-wider rounded-bl-lg">
                        Anbefalt
                      </div>
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <Video className={includeVideo ? 'text-[#D4AF37]' : 'text-stone-500'} />
                          <h4 className="text-white font-medium">Video</h4>
                        </div>
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${includeVideo ? 'border-[#D4AF37] bg-[#D4AF37]' : 'border-stone-600'}`}>
                          {includeVideo && <div className="w-2 h-2 bg-black rounded-full" />}
                        </div>
                      </div>
                      <p className="text-stone-400 text-sm mb-4">Ta opp en kort video (30-120s) om din opplevelse.</p>
                      <span className="text-xs font-semibold text-black px-3 py-1 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] rounded-full inline-block">Oppgrader til 500 kr gavekort</span>
                    </div>
                  </div>

                  <div className="border-2 border-dashed border-white/10 rounded-xl p-8 text-center bg-[#1a1a1a] hover:bg-[#222] hover:border-white/20 transition-all cursor-pointer">
                    {includeVideo ? (
                      <>
                        <FileVideo size={32} className="mx-auto text-[#D4AF37] mb-3" />
                        <p className="text-white font-medium">Klikk for å laste opp video</p>
                        <p className="text-stone-500 text-sm mt-1">MP4, maks 200MB</p>
                      </>
                    ) : (
                      <>
                        <Upload size={32} className="mx-auto text-stone-500 mb-3" />
                        <p className="text-white font-medium">Klikk for å laste opp bilder</p>
                        <p className="text-stone-500 text-sm mt-1">JPG, PNG (maks 5 bilder)</p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Step 4: Final Details */}
              {formStep === 4 && (
                <div className="animate-[fadeIn_0.4s_ease-out]">
                  <h3 className="text-2xl font-['Playfair_Display'] text-white text-center mb-8">Siste detaljer</h3>
                  
                  <div className="space-y-8">
                    <div>
                      <p className="text-center text-white mb-4">Vil du anbefale Royal Tan til en venn?</p>
                      <div className="flex justify-center gap-4">
                        <button 
                          onClick={() => setVilleAnbefalt(true)}
                          className={`px-8 py-3 rounded-full text-sm font-medium transition-all ${villeAnbefalt === true ? 'bg-[#D4AF37] text-black' : 'bg-[#1a1a1a] text-stone-400 border border-white/10 hover:border-white/30'}`}
                        >
                          Ja, absolutt
                        </button>
                        <button 
                          onClick={() => setVilleAnbefalt(false)}
                          className={`px-8 py-3 rounded-full text-sm font-medium transition-all ${villeAnbefalt === false ? 'bg-white/20 text-white' : 'bg-[#1a1a1a] text-stone-400 border border-white/10 hover:border-white/30'}`}
                        >
                          Nei
                        </button>
                      </div>
                    </div>

                    <div className="bg-[#1a1a1a] p-6 rounded-xl border border-white/5 space-y-4">
                      <div>
                        <label className="block text-sm text-stone-400 mb-2">Ditt navn</label>
                        <input type="text" className="w-full bg-[#0c0c0c] border border-white/10 rounded-lg px-4 py-3 text-white focus:border-[#D4AF37] outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm text-stone-400 mb-2">E-postadresse (for å motta gavekort)</label>
                        <input type="email" className="w-full bg-[#0c0c0c] border border-white/10 rounded-lg px-4 py-3 text-white focus:border-[#D4AF37] outline-none" />
                      </div>
                    </div>
                    
                    <p className="text-xs text-stone-600 text-center">
                      Ved å sende inn samtykker du til våre vilkår for brukeranmeldelser. Din e-postadresse vil ikke bli publisert.
                    </p>
                  </div>
                </div>
              )}

              {/* Navigation Actions */}
              <div className="mt-auto pt-10 flex items-center justify-between">
                {formStep > 1 ? (
                  <button 
                    onClick={() => setFormStep(formStep - 1)}
                    className="text-stone-400 hover:text-white transition-colors text-sm px-4 py-2"
                  >
                    Tilbake
                  </button>
                ) : <div />}
                
                <button 
                  onClick={formStep < 4 ? handleNextStep : undefined}
                  disabled={formStep === 1 && formRating === 0}
                  className={`flex items-center gap-2 px-8 py-3 rounded-full font-semibold transition-all ${formStep === 1 && formRating === 0 ? 'bg-stone-800 text-stone-600 cursor-not-allowed' : 'bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-black shadow-[0_0_20px_rgba(212,175,55,0.3)] hover:shadow-[0_0_30px_rgba(212,175,55,0.5)]'}`}
                >
                  {formStep < 4 ? 'Neste steg' : 'Send inn'}
                  {formStep < 4 && <ChevronRight size={16} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
