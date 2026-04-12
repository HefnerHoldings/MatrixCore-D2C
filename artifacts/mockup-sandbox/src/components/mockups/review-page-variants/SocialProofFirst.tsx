import React, { useState } from "react";
import { Star, CheckCircle, Video, ThumbsUp, Quote, Camera, FileVideo, Gift, ChevronDown, Check } from "lucide-react";

function StarRating({ rating, size = 16, className = "" }: { rating: number; size?: number; className?: string }) {
  return (
    <div className={`flex items-center gap-0.5 ${className}`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300"}
        />
      ))}
    </div>
  );
}

function DimensionScore({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between items-center text-sm">
        <span className="text-stone-500 font-medium uppercase tracking-widest text-[10px]">{label}</span>
        <span className="text-[#1C1C1C] font-semibold">{value.toFixed(1)}</span>
      </div>
      <div className="h-1 bg-stone-100 w-full rounded-none overflow-hidden">
        <div 
          className="h-full bg-[#1C1C1C]" 
          style={{ width: `${(value / 5) * 100}%` }}
        />
      </div>
    </div>
  );
}

const MOCK_REVIEWS = [
  { 
    id: "1", 
    customerName: "Kristine S.", 
    rating: 5, 
    title: "Fantastisk resultat!", 
    content: "Etter 3 uker med Royal Tan merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Mye bedre enn forventet.", 
    verifiedPurchase: true, 
    gyllenGlod: 5, 
    hudkvalitet: 4, 
    opplevdVerdi: 5,
    brukervennlighet: 5, 
    helpfulCount: 12, 
    createdAt: "2026-03-15", 
    hasVideo: false 
  },
  { 
    id: "2", 
    customerName: "Thomas M.", 
    rating: 4, 
    title: "God start, fin farge", 
    content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, og den gyldne fargen kommer snikende. Gleder meg til fortsettelsen.", 
    verifiedPurchase: true, 
    gyllenGlod: 4, 
    hudkvalitet: 4, 
    opplevdVerdi: 4, 
    brukervennlighet: 5,
    helpfulCount: 5, 
    createdAt: "2026-03-20", 
    hasVideo: true 
  },
  { 
    id: "3", 
    customerName: "Ida K.", 
    rating: 5, 
    title: "Beste tilskuddet!", 
    content: "Har prøvd mange betakarotentilskudd, men Royal Tan er det beste. Magen tåler det godt og resultatet kommer raskt. Utrolig fornøyd.", 
    verifiedPurchase: true, 
    gyllenGlod: 5, 
    hudkvalitet: 5, 
    opplevdVerdi: 4, 
    brukervennlighet: 5,
    helpfulCount: 8, 
    createdAt: "2026-03-28", 
    hasVideo: false 
  },
];

const STATS = {
  averageRating: 4.7,
  approvedReviews: 24,
  attributeAverages: { gyllenGlod: 4.6, hudkvalitet: 4.5, opplevdVerdi: 4.4, brukervennlighet: 4.8 },
};

const RATING_DISTRIBUTION = [
  { star: 5, count: 18 }, 
  { star: 4, count: 4 }, 
  { star: 3, count: 2 }, 
  { star: 2, count: 0 }, 
  { star: 1, count: 0 }
];

export function SocialProofFirst() {
  const [activeTab, setActiveTab] = useState<"reviews" | "form">("reviews");
  const [filter, setFilter] = useState("all");
  
  // Form State
  const [formStep, setFormStep] = useState(1);
  const [scores, setScores] = useState({ gyllenGlod: 0, hudkvalitet: 0, opplevdVerdi: 0, brukervennlighet: 0 });
  const [overallRating, setOverallRating] = useState(0);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [includeVideo, setIncludeVideo] = useState(false);
  const [recommend, setRecommend] = useState<boolean | null>(null);

  const StarInput = ({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex flex-col gap-2">
        <span className="text-stone-500 text-xs uppercase tracking-widest font-medium">{label}</span>
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((s) => (
            <button 
              key={s} 
              type="button" 
              onClick={() => onChange(s)} 
              onMouseEnter={() => setHover(s)} 
              onMouseLeave={() => setHover(0)} 
              className="p-1 transition-transform hover:scale-110 focus:outline-none"
            >
              <Star size={28} strokeWidth={1.5} className={s <= (hover || value) ? "text-[#1C1C1C] fill-[#1C1C1C]" : "text-stone-200"} />
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1C1C1C] font-sans selection:bg-[#D4AF37]/30">
      {/* Header */}
      <header className="bg-white border-b border-stone-200 py-4 px-6 sticky top-0 z-50">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-2xl font-['Playfair_Display'] tracking-wide">
              <span className="text-[#D4AF37]">ROYAL</span> TAN
            </span>
          </div>
          <nav className="hidden md:flex gap-8 text-sm font-medium text-stone-500 tracking-wide uppercase">
            <span className="hover:text-[#1C1C1C] cursor-pointer transition-colors">Hjem</span>
            <span className="hover:text-[#1C1C1C] cursor-pointer transition-colors">Produkt</span>
            <span className="text-[#1C1C1C] border-b-2 border-[#D4AF37] pb-1">Erfaringer</span>
          </nav>
          <button className="bg-[#1C1C1C] text-white px-6 py-2.5 text-sm font-medium tracking-wide uppercase hover:bg-[#2A2A2A] transition-colors">
            Kjøp Nå
          </button>
        </div>
      </header>

      {/* Hero Section - Magazine Editorial Style */}
      <section className="relative py-20 px-6 overflow-hidden">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col md:flex-row items-center gap-12 lg:gap-24">
            <div className="w-full md:w-1/2 z-10">
              <h1 className="text-5xl md:text-7xl font-['Playfair_Display'] leading-[1.1] text-[#1C1C1C] mb-6">
                Resultater du kan <span className="italic text-[#D4AF37]">se & føle.</span>
              </h1>
              <p className="text-lg text-stone-500 leading-relaxed mb-10 max-w-md">
                Tusenvis av norske kvinner har oppdaget hemmeligheten bak en dyp, varig og naturlig solbrun glød fra innsiden. Les deres ærlige erfaringer.
              </p>
              
              <div className="flex flex-col sm:flex-row gap-6">
                <div className="flex items-center gap-4">
                  <div className="text-5xl font-['Playfair_Display'] font-bold text-[#1C1C1C]">{STATS.averageRating}</div>
                  <div>
                    <StarRating rating={Math.round(STATS.averageRating)} size={18} />
                    <div className="text-sm font-medium text-stone-500 mt-1 tracking-wide">BASERT PÅ {STATS.approvedReviews} OMTALER</div>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="w-full md:w-1/2 relative">
              <div className="aspect-[4/5] overflow-hidden">
                <img 
                  src="/__mockup/images/review-hero-sunbathing.png" 
                  alt="Kvinne med gyllen hud" 
                  className="w-full h-full object-cover grayscale-[20%] contrast-125"
                />
              </div>
              <div className="absolute -bottom-8 -left-8 w-48 lg:w-64">
                <img 
                  src="/__mockup/images/rt-bottle-box.png" 
                  alt="Royal Tan Produkt" 
                  className="w-full h-auto drop-shadow-2xl"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <section className="py-16 px-6 bg-white border-y border-stone-200">
        <div className="max-w-6xl mx-auto">
          
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-16">
            
            {/* Left Sidebar - Stats & Dimensions */}
            <div className="lg:col-span-4 flex flex-col gap-12 sticky top-24 self-start">
              
              <div>
                <h3 className="text-sm font-medium tracking-[0.2em] uppercase text-stone-400 mb-6 border-b border-stone-200 pb-3">Dimensjoner</h3>
                <div className="space-y-6">
                  <DimensionScore label="Solbrun farge" value={STATS.attributeAverages.gyllenGlod} />
                  <DimensionScore label="Hudkvalitet" value={STATS.attributeAverages.hudkvalitet} />
                  <DimensionScore label="Verdi for pengene" value={STATS.attributeAverages.opplevdVerdi} />
                  <DimensionScore label="Brukervennlighet" value={STATS.attributeAverages.brukervennlighet} />
                </div>
              </div>

              <div>
                <h3 className="text-sm font-medium tracking-[0.2em] uppercase text-stone-400 mb-6 border-b border-stone-200 pb-3">Fordeling</h3>
                <div className="space-y-3">
                  {RATING_DISTRIBUTION.map(({ star, count }) => (
                    <div key={star} className="flex items-center gap-3 text-sm">
                      <span className="w-8 text-stone-400 font-medium">{star} <Star size={12} className="inline text-stone-300" fill="currentColor" /></span>
                      <div className="flex-1 h-1.5 bg-stone-100 rounded-none overflow-hidden">
                        <div 
                          className="h-full bg-[#D4AF37]" 
                          style={{ width: `${(count / STATS.approvedReviews) * 100}%` }} 
                        />
                      </div>
                      <span className="w-6 text-right text-stone-500 font-medium">{count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#1C1C1C] p-8 text-white text-center">
                <h4 className="font-['Playfair_Display'] text-2xl mb-3">Del din opplevelse</h4>
                <p className="text-stone-400 text-sm leading-relaxed mb-6">
                  Motta 100 kr i rabatt for en tekstanmeldelse, eller 500 kr for en videoanmeldelse.
                </p>
                <button 
                  onClick={() => {
                    setActiveTab("form");
                    window.scrollTo({ top: document.getElementById('review-section')?.offsetTop, behavior: 'smooth' });
                  }}
                  className="w-full bg-[#D4AF37] text-[#1C1C1C] py-3 text-sm font-bold tracking-wide uppercase hover:bg-[#E5C76B] transition-colors"
                >
                  Skriv Anmeldelse
                </button>
              </div>

            </div>

            {/* Right Column - Reviews List or Form */}
            <div className="lg:col-span-8" id="review-section">
              
              {/* Tabs */}
              <div className="flex items-center gap-8 border-b border-stone-200 mb-10">
                <button 
                  onClick={() => setActiveTab("reviews")}
                  className={`pb-4 text-sm font-medium tracking-widest uppercase transition-colors relative ${activeTab === "reviews" ? "text-[#1C1C1C]" : "text-stone-400 hover:text-stone-600"}`}
                >
                  Alle Erfaringer
                  {activeTab === "reviews" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1C1C1C]" />}
                </button>
                <button 
                  onClick={() => setActiveTab("form")}
                  className={`pb-4 text-sm font-medium tracking-widest uppercase transition-colors relative flex items-center gap-2 ${activeTab === "form" ? "text-[#1C1C1C]" : "text-stone-400 hover:text-stone-600"}`}
                >
                  Skriv Anmeldelse
                  {activeTab === "form" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1C1C1C]" />}
                </button>
              </div>

              {activeTab === "reviews" ? (
                <div className="space-y-10">
                  {/* Filters */}
                  <div className="flex items-center justify-between">
                    <div className="flex gap-4">
                      <button className="text-sm font-medium text-[#1C1C1C] border border-[#1C1C1C] px-4 py-1.5 rounded-full">Alle</button>
                      <button className="text-sm font-medium text-stone-500 border border-stone-200 px-4 py-1.5 rounded-full hover:border-stone-300">Med Bilde/Video</button>
                      <button className="text-sm font-medium text-stone-500 border border-stone-200 px-4 py-1.5 rounded-full hover:border-stone-300">Verifisert</button>
                    </div>
                    <button className="flex items-center gap-2 text-sm font-medium text-stone-500 hover:text-[#1C1C1C]">
                      Siste <ChevronDown size={16} />
                    </button>
                  </div>

                  {/* Review Cards */}
                  <div className="space-y-12">
                    {MOCK_REVIEWS.map((review) => (
                      <div key={review.id} className="border-b border-stone-100 pb-12 last:border-0">
                        <div className="flex justify-between items-start mb-4">
                          <div>
                            <div className="flex items-center gap-3 mb-2">
                              <span className="font-['Playfair_Display'] text-xl font-bold text-[#1C1C1C]">{review.customerName}</span>
                              {review.verifiedPurchase && (
                                <span className="flex items-center gap-1 text-[10px] uppercase tracking-widest bg-stone-100 text-stone-600 px-2 py-0.5 font-bold">
                                  <CheckCircle size={10} className="text-emerald-600" /> Verifisert Kjøp
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              <StarRating rating={review.rating} size={14} />
                              <span className="text-stone-400 text-xs">{new Date(review.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}</span>
                            </div>
                          </div>
                          
                          {review.hasVideo && (
                            <div className="bg-[#1C1C1C] text-white px-3 py-1.5 text-xs font-medium flex items-center gap-2 cursor-pointer hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-colors">
                              <Video size={14} /> Se Video
                            </div>
                          )}
                        </div>

                        <h4 className="text-lg font-bold text-[#1C1C1C] mb-3">{review.title}</h4>
                        <p className="text-stone-600 leading-relaxed mb-6">{review.content}</p>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 bg-stone-50 p-4 border border-stone-100">
                          <div>
                            <div className="text-[10px] text-stone-400 uppercase tracking-widest mb-1">Solbrun Farge</div>
                            <div className="text-[#1C1C1C] font-semibold text-sm">{review.gyllenGlod}/5</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-stone-400 uppercase tracking-widest mb-1">Hudkvalitet</div>
                            <div className="text-[#1C1C1C] font-semibold text-sm">{review.hudkvalitet}/5</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-stone-400 uppercase tracking-widest mb-1">Verdi</div>
                            <div className="text-[#1C1C1C] font-semibold text-sm">{review.opplevdVerdi}/5</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-stone-400 uppercase tracking-widest mb-1">Brukervennlig</div>
                            <div className="text-[#1C1C1C] font-semibold text-sm">{review.brukervennlighet}/5</div>
                          </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end">
                          <button className="flex items-center gap-1.5 text-xs text-stone-400 font-medium uppercase tracking-widest hover:text-[#1C1C1C] transition-colors">
                            <ThumbsUp size={14} /> Nyttig ({review.helpfulCount})
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  
                  <div className="text-center pt-8 border-t border-stone-200">
                    <button className="text-sm font-bold uppercase tracking-widest text-[#1C1C1C] border-b-2 border-[#1C1C1C] pb-1 hover:text-[#D4AF37] hover:border-[#D4AF37] transition-colors">
                      Last inn flere erfaringer
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-white p-8 md:p-12 border border-stone-200">
                  <div className="mb-10 text-center">
                    <h2 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C] mb-4">Din Erfaring</h2>
                    <p className="text-stone-500 leading-relaxed max-w-md mx-auto">
                      Vi setter pris på din ærlige tilbakemelding. Det hjelper andre med å ta et godt valg, og oss med å bli bedre.
                    </p>
                  </div>

                  {/* Form Step 1: Ratings */}
                  <div className="space-y-12">
                    
                    <div>
                      <h3 className="text-lg font-bold text-[#1C1C1C] mb-6 font-['Playfair_Display'] border-b border-stone-100 pb-3">1. Vurdering av effekter</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <StarInput label="Solbrun farge" value={scores.gyllenGlod} onChange={(v) => setScores({...scores, gyllenGlod: v})} />
                        <StarInput label="Hudkvalitet" value={scores.hudkvalitet} onChange={(v) => setScores({...scores, hudkvalitet: v})} />
                        <StarInput label="Verdi for pengene" value={scores.opplevdVerdi} onChange={(v) => setScores({...scores, opplevdVerdi: v})} />
                        <StarInput label="Enkel i bruk" value={scores.brukervennlighet} onChange={(v) => setScores({...scores, brukervennlighet: v})} />
                      </div>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-[#1C1C1C] mb-6 font-['Playfair_Display'] border-b border-stone-100 pb-3">2. Helhetsinntrykk</h3>
                      <div className="flex flex-col items-center justify-center py-6 bg-stone-50 border border-stone-100">
                        <span className="text-stone-400 text-xs uppercase tracking-widest font-medium mb-4">Din totale vurdering</span>
                        <div className="flex items-center gap-2">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <button 
                              key={s} 
                              onClick={() => setOverallRating(s)}
                              className="focus:outline-none transition-transform hover:scale-110"
                            >
                              <Star size={40} strokeWidth={1} className={s <= overallRating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300"} />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-[#1C1C1C] mb-6 font-['Playfair_Display'] border-b border-stone-100 pb-3">3. Din opplevelse</h3>
                      <div className="space-y-6">
                        <div>
                          <label className="block text-xs uppercase tracking-widest text-stone-500 font-medium mb-2">Tittel på anmeldelse</label>
                          <input 
                            type="text" 
                            className="w-full border-b border-stone-300 py-3 bg-transparent focus:outline-none focus:border-[#1C1C1C] transition-colors text-[#1C1C1C] placeholder-stone-300"
                            placeholder="F.eks: Fantastisk glød etter to uker!"
                            value={reviewTitle}
                            onChange={(e) => setReviewTitle(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="block text-xs uppercase tracking-widest text-stone-500 font-medium mb-2">Din omtale</label>
                          <textarea 
                            rows={5}
                            className="w-full border border-stone-300 p-4 bg-transparent focus:outline-none focus:border-[#1C1C1C] transition-colors text-[#1C1C1C] placeholder-stone-300 resize-none"
                            placeholder="Fortell oss detaljert om din opplevelse med Royal Tan..."
                            value={reviewText}
                            onChange={(e) => setReviewText(e.target.value)}
                          />
                        </div>
                        <div className="flex items-center justify-between py-4 border-b border-stone-100">
                          <span className="text-sm font-medium text-[#1C1C1C]">Ville du anbefalt Royal Tan til andre?</span>
                          <div className="flex items-center gap-4">
                            <button 
                              onClick={() => setRecommend(true)}
                              className={`px-6 py-2 text-sm font-bold uppercase tracking-widest transition-colors ${recommend === true ? "bg-[#1C1C1C] text-white" : "border border-stone-300 text-stone-500 hover:border-[#1C1C1C] hover:text-[#1C1C1C]"}`}
                            >
                              Ja
                            </button>
                            <button 
                              onClick={() => setRecommend(false)}
                              className={`px-6 py-2 text-sm font-bold uppercase tracking-widest transition-colors ${recommend === false ? "bg-[#1C1C1C] text-white" : "border border-stone-300 text-stone-500 hover:border-[#1C1C1C] hover:text-[#1C1C1C]"}`}
                            >
                              Nei
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-[#1C1C1C] mb-6 font-['Playfair_Display'] border-b border-stone-100 pb-3">4. Media & Belønning</h3>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                        {/* Text Reward */}
                        <div className="border border-stone-200 p-6 flex flex-col items-center text-center bg-stone-50">
                          <Gift size={24} className="text-[#1C1C1C] mb-3" />
                          <h4 className="text-sm font-bold uppercase tracking-widest text-[#1C1C1C] mb-2">Standard Belønning</h4>
                          <div className="text-2xl font-['Playfair_Display'] text-[#D4AF37] mb-3">100 kr</div>
                          <p className="text-xs text-stone-500 leading-relaxed">Rabattkode for å fullføre en tekstanmeldelse. Sendes på e-post.</p>
                        </div>

                        {/* Video Reward */}
                        <div 
                          onClick={() => setIncludeVideo(!includeVideo)}
                          className={`border-2 p-6 flex flex-col items-center text-center cursor-pointer transition-all ${includeVideo ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-200 hover:border-[#D4AF37]/50"}`}
                        >
                          <div className="absolute top-4 right-4">
                            <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${includeVideo ? "bg-[#D4AF37] border-[#D4AF37]" : "border-stone-300"}`}>
                              {includeVideo && <Check size={12} className="text-white" />}
                            </div>
                          </div>
                          <Video size={24} className={includeVideo ? "text-[#D4AF37]" : "text-[#1C1C1C] mb-3"} />
                          <h4 className="text-sm font-bold uppercase tracking-widest text-[#1C1C1C] mb-2 mt-3">Video Belønning</h4>
                          <div className="text-2xl font-['Playfair_Display'] text-[#D4AF37] mb-3">500 kr</div>
                          <p className="text-xs text-stone-500 leading-relaxed">Gavekort for å laste opp en godkjent videoanmeldelse (30-120 sek).</p>
                        </div>
                      </div>

                      {includeVideo ? (
                        <div className="border-2 border-dashed border-[#D4AF37]/40 bg-[#D4AF37]/5 p-10 text-center cursor-pointer hover:border-[#D4AF37] transition-colors">
                          <FileVideo size={32} className="mx-auto text-[#D4AF37] mb-4" />
                          <h4 className="text-sm font-bold text-[#1C1C1C] mb-2">Last opp din videoanmeldelse</h4>
                          <p className="text-xs text-stone-500 max-w-xs mx-auto mb-4">
                            Sørg for at du er godt belyst og at du forteller ærlig om din opplevelse. Format: MP4, maks 200MB.
                          </p>
                          <button className="bg-[#1C1C1C] text-white px-6 py-2 text-xs font-bold uppercase tracking-widest">
                            Velg fil
                          </button>
                        </div>
                      ) : (
                        <div className="border-2 border-dashed border-stone-200 p-8 text-center cursor-pointer hover:border-stone-300 transition-colors">
                          <Camera size={24} className="mx-auto text-stone-400 mb-3" />
                          <h4 className="text-sm font-bold text-[#1C1C1C] mb-1">Legg til bilder (Valgfritt)</h4>
                          <p className="text-xs text-stone-500">JPG, PNG eller WebP</p>
                        </div>
                      )}
                    </div>

                    <div className="pt-8 border-t border-stone-200">
                      <button className="w-full bg-[#1C1C1C] text-white py-4 text-sm font-bold tracking-widest uppercase hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-colors">
                        Send Inn Anmeldelse
                      </button>
                      <p className="text-center text-[10px] text-stone-400 uppercase tracking-widest mt-4">
                        Ved å sende inn aksepterer du våre vilkår for brukeranmeldelser.
                      </p>
                    </div>

                  </div>
                </div>
              )}
            </div>
          </div>

        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#1C1C1C] text-white py-16 px-6">
        <div className="max-w-6xl mx-auto text-center">
          <span className="text-2xl font-['Playfair_Display'] tracking-wide mb-6 block">
            <span className="text-[#D4AF37]">ROYAL</span> TAN
          </span>
          <p className="text-stone-400 text-sm max-w-md mx-auto leading-relaxed mb-10">
            Få en dyp, gyllen og varig brunfarge fra innsiden med vår unike formulering av betakaroten og essensielle vitaminer.
          </p>
          <div className="text-xs text-stone-500 uppercase tracking-widest">
            © 2026 Vita Pura AS. Alle rettigheter reservert.
          </div>
        </div>
      </footer>
    </div>
  );
}
