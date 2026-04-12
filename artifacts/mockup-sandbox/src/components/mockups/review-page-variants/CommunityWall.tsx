import React, { useState } from "react";
import { Star, CheckCircle, Video, ThumbsUp, Plus, Camera, FileVideo, Gift, X, Filter, ChevronDown, Sparkles } from "lucide-react";

function StarRating({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300 dark:text-stone-700"}
        />
      ))}
    </div>
  );
}

const MOCK_REVIEWS = [
  { id: "1", type: "review", customerName: "Kristine S.", rating: 5, title: "Fantastisk resultat!", content: "Etter 3 uker med Royal Tan merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Anbefaler sterkt!", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, helpfulCount: 12, createdAt: "2026-03-15", hasVideo: false },
  { id: "2", type: "review", customerName: "Thomas M.", rating: 4, title: "God start", content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, men gløden har ikke kommet helt ennå. Gir det litt mer tid.", verifiedPurchase: true, gyllenGlod: 3, hudkvalitet: 4, opplevdVerdi: 4, helpfulCount: 5, createdAt: "2026-03-20", hasVideo: true, videoThumbnail: "/__mockup/images/review-hero-sunbathing.png" },
  { id: "3", type: "review", customerName: "Ida K.", rating: 5, title: "Beste tilskuddet!", content: "Har prøvd mange betakarotentilskudd, men Royal Tan er det beste. Magen tåler det godt og resultatet kommer raskt.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 4, helpfulCount: 8, createdAt: "2026-03-28", hasVideo: false },
  { id: "4", type: "review", customerName: "Malin H.", rating: 5, title: "Utrolig glød før ferien", content: "Begynte på disse en måned før turen til Spania. Aldri hatt et så jevnt og fint grunnlag før! Spesielt fornøyd med hvordan det hjalp mot soleksem som jeg pleier å få.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 5, helpfulCount: 24, createdAt: "2026-04-02", hasVideo: false },
  { id: "5", type: "review", customerName: "Camilla R.", rating: 4, title: "Fungerer bra", content: "Lett å svelge og gir fine resultater etter hvert. Skulle ønske pakken var litt større, men abonnement løser jo det. Huden kjennes mer fuktet ut også.", verifiedPurchase: true, gyllenGlod: 4, hudkvalitet: 5, opplevdVerdi: 4, helpfulCount: 3, createdAt: "2026-04-10", hasVideo: false },
  { id: "6", type: "review", customerName: "Silje E.", rating: 5, title: "Elsker det!", content: "Får så mange komplimenter for huden min om dagen. Folk tror jeg har vært i syden!", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, helpfulCount: 19, createdAt: "2026-04-15", hasVideo: true, videoThumbnail: "/__mockup/images/hero.png" },
];

function AttributeBarometer({ label, value, max = 5 }: { label: string; value: number; max?: number }) {
  const percentage = (value / max) * 100;
  return (
    <div className="flex flex-col gap-1.5 mb-3">
      <div className="flex items-center justify-between text-xs">
        <span className="text-stone-400">{label}</span>
        <span className="font-medium text-[#D4AF37]">{value.toFixed(1)}</span>
      </div>
      <div className="h-1.5 w-full bg-stone-800 rounded-full overflow-hidden">
        <div className="h-full bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] rounded-full" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex items-center justify-between py-2 border-b border-stone-800/50 last:border-0">
      <span className="text-stone-300 text-sm">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            onMouseEnter={() => setHover(s)}
            onMouseLeave={() => setHover(0)}
            className="p-1 transition-transform hover:scale-110"
          >
            <Star
              size={20}
              className={s <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export function CommunityWall() {
  const [activeFilter, setActiveFilter] = useState("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [includeVideo, setIncludeVideo] = useState(false);

  // Form State
  const [ratings, setRatings] = useState({
    gyllenGlod: 0,
    hudkvalitet: 0,
    opplevdVerdi: 0,
    brukervennlighet: 0,
    total: 0
  });
  const [villeAnbefalt, setVilleAnbefalt] = useState<boolean | null>(null);

  const stats = {
    averageRating: 4.7,
    approvedReviews: 24,
    attributeAverages: { gyllenGlod: 4.3, hudkvalitet: 4.5, opplevdVerdi: 4.2, brukervennlighet: 4.8, villeAnbefalt: 4.6 },
  };

  const filteredReviews = activeFilter === "all" 
    ? MOCK_REVIEWS 
    : activeFilter === "video" 
      ? MOCK_REVIEWS.filter(r => r.hasVideo)
      : MOCK_REVIEWS.filter(r => r.rating === parseInt(activeFilter));

  const submitForm = () => {
    // mock submission
    setIsFormOpen(false);
    setStep(1);
    setRatings({ gyllenGlod: 0, hudkvalitet: 0, opplevdVerdi: 0, brukervennlighet: 0, total: 0 });
    setIncludeVideo(false);
    setVilleAnbefalt(null);
  };

  return (
    <div className="min-h-screen bg-[#0C0C0C] text-stone-200 selection:bg-[#D4AF37]/30 selection:text-white font-sans">
      {/* Navbar Placeholder */}
      <header className="sticky top-0 z-50 bg-[#0C0C0C]/80 backdrop-blur-md border-b border-stone-800/60">
        <div className="container mx-auto px-4 max-w-7xl flex items-center justify-between h-16">
          <div className="flex items-center gap-2">
            <span className="text-xl font-['Playfair_Display'] tracking-wide">
              <span className="text-[#D4AF37]">ROYAL</span>{" "}
              <span className="text-white">TAN</span>
            </span>
          </div>
          <button 
            onClick={() => setIsFormOpen(true)}
            className="hidden md:flex items-center gap-2 px-5 py-2 bg-stone-900 border border-stone-700 text-stone-200 text-sm font-medium rounded-full hover:border-[#D4AF37]/50 hover:text-white transition-all"
          >
            <Plus size={16} />
            Del din opplevelse
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section className="pt-20 pb-16 px-4">
        <div className="container mx-auto max-w-7xl">
          <div className="flex flex-col md:flex-row items-end justify-between gap-8 mb-12">
            <div className="max-w-2xl">
              <h1 className="text-5xl md:text-6xl font-['Playfair_Display'] text-white mb-4 tracking-tight leading-tight">
                Vårt <span className="text-[#D4AF37] italic">Community</span>
              </h1>
              <p className="text-stone-400 text-lg leading-relaxed">
                Ekte historier fra kvinner som har oppdaget hemmeligheten bak en dyp, varig glød. Utforsk anmeldelser, resultater og erfaringer.
              </p>
            </div>
            <div className="flex items-center gap-4 bg-stone-900/50 border border-stone-800 rounded-2xl p-2 backdrop-blur-sm">
              <button 
                onClick={() => setActiveFilter("all")}
                className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${activeFilter === "all" ? "bg-[#D4AF37] text-black shadow-lg shadow-[#D4AF37]/20" : "text-stone-400 hover:text-white hover:bg-stone-800"}`}
              >
                Alle
              </button>
              <button 
                onClick={() => setActiveFilter("video")}
                className={`px-4 py-2 rounded-xl text-sm font-medium transition-all flex items-center gap-2 ${activeFilter === "video" ? "bg-[#D4AF37] text-black shadow-lg shadow-[#D4AF37]/20" : "text-stone-400 hover:text-white hover:bg-stone-800"}`}
              >
                <Video size={14} />
                Video
              </button>
              <button 
                onClick={() => setActiveFilter("5")}
                className={`px-4 py-2 rounded-xl text-sm font-medium transition-all flex items-center gap-1 ${activeFilter === "5" ? "bg-[#D4AF37] text-black shadow-lg shadow-[#D4AF37]/20" : "text-stone-400 hover:text-white hover:bg-stone-800"}`}
              >
                5 <Star size={12} className={activeFilter === "5" ? "fill-black" : "fill-current"} />
              </button>
            </div>
          </div>

          {/* Masonry Grid */}
          <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-6 space-y-6">
            
            {/* Stats Widget (Takes up a spot in the masonry) */}
            <div className="break-inside-avoid bg-gradient-to-br from-stone-900 to-stone-950 border border-stone-800 rounded-3xl p-6 shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-32 bg-[#D4AF37]/5 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none group-hover:bg-[#D4AF37]/10 transition-colors duration-700" />
              <div className="relative z-10">
                <div className="flex items-end gap-3 mb-2">
                  <span className="text-6xl font-['Playfair_Display'] text-white leading-none">{stats.averageRating}</span>
                  <span className="text-stone-400 mb-1">av 5</span>
                </div>
                <div className="mb-6">
                  <StarRating rating={Math.round(stats.averageRating)} size={20} />
                  <p className="text-stone-400 text-sm mt-2">{stats.approvedReviews} verifiserte anmeldelser</p>
                </div>
                
                <div className="space-y-4">
                  <AttributeBarometer label="Gyllen glød" value={stats.attributeAverages.gyllenGlod} />
                  <AttributeBarometer label="Hudkvalitet" value={stats.attributeAverages.hudkvalitet} />
                  <AttributeBarometer label="Opplevd verdi" value={stats.attributeAverages.opplevdVerdi} />
                </div>
              </div>
            </div>

            {/* Form Call To Action Card */}
            <div className="break-inside-avoid bg-[#D4AF37] text-black rounded-3xl p-6 shadow-xl shadow-[#D4AF37]/10 flex flex-col justify-between aspect-[4/3] sm:aspect-auto sm:min-h-[280px]">
              <div>
                <Sparkles className="mb-4" size={28} strokeWidth={1.5} />
                <h3 className="text-2xl font-['Playfair_Display'] font-medium mb-2">Hva er din opplevelse?</h3>
                <p className="text-black/70 text-sm leading-relaxed">
                  Del din historie med oss og andre. Få 100 kr i rabatt, eller 500 kr gavekort for en videoanmeldelse.
                </p>
              </div>
              <button 
                onClick={() => setIsFormOpen(true)}
                className="mt-6 w-full py-3 bg-black text-white rounded-xl font-medium text-sm flex items-center justify-center gap-2 hover:bg-stone-900 transition-colors"
              >
                Skriv anmeldelse <Plus size={16} />
              </button>
            </div>

            {/* Review Cards */}
            {filteredReviews.map((review) => (
              <div key={review.id} className="break-inside-avoid bg-stone-900/40 border border-stone-800 rounded-3xl overflow-hidden hover:border-stone-700 hover:bg-stone-900/60 transition-all duration-300">
                {review.hasVideo && review.videoThumbnail && (
                  <div className="relative aspect-[4/5] overflow-hidden group cursor-pointer">
                    <img src={review.videoThumbnail} alt="Review thumbnail" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-14 h-14 rounded-full bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center text-white group-hover:bg-[#D4AF37] group-hover:border-[#D4AF37] group-hover:text-black transition-all">
                        <Video size={24} className="ml-1" />
                      </div>
                    </div>
                    <div className="absolute bottom-4 left-4 right-4">
                      <div className="flex items-center gap-2 mb-2">
                        <StarRating rating={review.rating} size={14} />
                      </div>
                      <h4 className="text-white font-medium text-lg leading-tight line-clamp-2">{review.title}</h4>
                    </div>
                  </div>
                )}
                
                <div className="p-6">
                  {!review.hasVideo && (
                    <>
                      <div className="flex items-center gap-2 mb-3">
                        <StarRating rating={review.rating} size={14} />
                      </div>
                      <h4 className="text-white font-medium text-lg mb-3 leading-tight">{review.title}</h4>
                    </>
                  )}
                  
                  <p className="text-stone-300 text-sm leading-relaxed mb-6 line-clamp-6">
                    {review.content}
                  </p>
                  
                  <div className="flex items-center justify-between mt-auto pt-4 border-t border-stone-800/50">
                    <div>
                      <p className="text-white font-medium text-sm">{review.customerName}</p>
                      <div className="flex items-center gap-1.5 mt-1">
                        {review.verifiedPurchase && <CheckCircle size={12} className="text-[#D4AF37]" />}
                        <span className="text-stone-500 text-xs">Verifisert kjøp</span>
                      </div>
                    </div>
                    {review.helpfulCount > 0 && (
                      <button className="flex items-center gap-1.5 text-stone-400 hover:text-[#D4AF37] transition-colors text-xs bg-stone-800/50 px-3 py-1.5 rounded-full">
                        <ThumbsUp size={12} /> {review.helpfulCount}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          
          <div className="mt-16 text-center">
            <button className="px-8 py-3 bg-transparent border border-stone-700 text-white rounded-full font-medium text-sm hover:bg-stone-900 transition-colors inline-flex items-center gap-2">
              Last inn flere <ChevronDown size={16} />
            </button>
          </div>
        </div>
      </section>

      {/* Floating Action Button for mobile */}
      <button 
        onClick={() => setIsFormOpen(true)}
        className="md:hidden fixed bottom-6 right-6 w-14 h-14 bg-[#D4AF37] text-black rounded-full shadow-lg shadow-[#D4AF37]/30 flex items-center justify-center z-40 hover:scale-105 transition-transform"
      >
        <Plus size={24} />
      </button>

      {/* Modal Overlay Form */}
      {isFormOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setIsFormOpen(false)} />
          
          <div className="relative w-full max-w-2xl bg-[#111111] border border-stone-800 rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-800 bg-[#0C0C0C]">
              <h2 className="text-xl font-['Playfair_Display'] text-white">Din opplevelse</h2>
              <button onClick={() => setIsFormOpen(false)} className="p-2 text-stone-400 hover:text-white rounded-full hover:bg-stone-800 transition-colors">
                <X size={20} />
              </button>
            </div>
            
            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-6 md:p-8 custom-scrollbar">
              
              {step === 1 && (
                <div className="space-y-8 animate-in slide-in-from-right-4 duration-300">
                  <div className="text-center mb-8">
                    <div className="w-20 h-20 mx-auto mb-6">
                      <img src="/__mockup/images/rt-bottle-box.png" alt="Royal Tan" className="w-full h-full object-contain drop-shadow-[0_10px_20px_rgba(212,175,55,0.15)]" />
                    </div>
                    <h3 className="text-2xl font-['Playfair_Display'] text-white mb-2">Hva synes du om Royal Tan?</h3>
                    <p className="text-stone-400 text-sm">Din tilbakemelding hjelper oss med å bli bedre, og hjelper andre kvinner med å ta et godt valg.</p>
                  </div>
                  
                  <div>
                    <label className="block text-sm text-stone-300 mb-3 font-medium">Totalvurdering</label>
                    <div className="flex items-center justify-center gap-2 p-6 bg-stone-900/50 rounded-2xl border border-stone-800">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button 
                          key={star} 
                          onClick={() => {
                            setRatings({...ratings, total: star});
                            setTimeout(() => setStep(2), 400); // auto advance
                          }}
                          className="p-1 hover:scale-110 transition-transform group"
                        >
                          <Star size={40} className={`transition-colors ${star <= ratings.total ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700 group-hover:text-stone-500"}`} />
                        </button>
                      ))}
                    </div>
                  </div>
                  
                  <div className="flex items-start gap-4 p-4 rounded-2xl bg-[#D4AF37]/5 border border-[#D4AF37]/20">
                    <Gift className="text-[#D4AF37] mt-1 shrink-0" size={20} />
                    <div className="text-sm">
                      <p className="text-white mb-1">Få belønning for anmeldelsen!</p>
                      <p className="text-stone-400 leading-relaxed">
                        <strong className="text-[#D4AF37] font-medium">100 kr rabattkode</strong> for tekstanmeldelse, eller <strong className="text-[#D4AF37] font-medium">500 kr gavekort</strong> for videoanmeldelse.
                      </p>
                    </div>
                  </div>
                </div>
              )}
              
              {step === 2 && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                  <h3 className="text-xl font-['Playfair_Display'] text-white mb-6">Utdyp din vurdering</h3>
                  
                  <div className="bg-stone-900/50 border border-stone-800 rounded-2xl p-5 mb-8">
                    <StarInput label="Solbrun farge" value={ratings.gyllenGlod} onChange={(v) => setRatings({...ratings, gyllenGlod: v})} />
                    <StarInput label="Hudkvalitet" value={ratings.hudkvalitet} onChange={(v) => setRatings({...ratings, hudkvalitet: v})} />
                    <StarInput label="Verdi for pengene" value={ratings.opplevdVerdi} onChange={(v) => setRatings({...ratings, opplevdVerdi: v})} />
                    <StarInput label="Brukervennlighet" value={ratings.brukervennlighet} onChange={(v) => setRatings({...ratings, brukervennlighet: v})} />
                  </div>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm text-stone-300 mb-2 font-medium">Tittel</label>
                      <input 
                        type="text" 
                        placeholder="Oppsummer opplevelsen din..." 
                        className="w-full bg-stone-900 border border-stone-800 rounded-xl px-4 py-3 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-all" 
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-stone-300 mb-2 font-medium">Din historie</label>
                      <textarea 
                        rows={4} 
                        placeholder="Fortell om resultatene du har opplevd..." 
                        className="w-full bg-stone-900 border border-stone-800 rounded-xl px-4 py-3 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-all resize-none" 
                      />
                    </div>
                  </div>
                  
                  <div className="pt-4 flex items-center justify-between border-t border-stone-800">
                    <span className="text-sm text-stone-300">Ville du anbefalt oss?</span>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => setVilleAnbefalt(true)} 
                        className={`px-4 py-2 rounded-lg text-sm transition-all ${villeAnbefalt === true ? "bg-[#D4AF37] text-black font-medium" : "bg-stone-900 text-stone-400 hover:text-white border border-stone-800"}`}
                      >
                        Ja
                      </button>
                      <button 
                        onClick={() => setVilleAnbefalt(false)} 
                        className={`px-4 py-2 rounded-lg text-sm transition-all ${villeAnbefalt === false ? "bg-stone-700 text-white font-medium" : "bg-stone-900 text-stone-400 hover:text-white border border-stone-800"}`}
                      >
                        Nei
                      </button>
                    </div>
                  </div>
                </div>
              )}
              
              {step === 3 && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                  <h3 className="text-xl font-['Playfair_Display'] text-white mb-2">Vis resultatene dine</h3>
                  <p className="text-stone-400 text-sm mb-6">Velg hvordan du vil dokumentere resultatene. Bilder og video hjelper andre mest!</p>
                  
                  <div 
                    onClick={() => setIncludeVideo(true)}
                    className={`p-5 rounded-2xl border-2 cursor-pointer transition-all ${includeVideo ? "bg-[#D4AF37]/5 border-[#D4AF37]" : "bg-stone-900/50 border-stone-800 hover:border-stone-700"}`}
                  >
                    <div className="flex gap-4">
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${includeVideo ? "bg-[#D4AF37] text-black" : "bg-stone-800 text-stone-400"}`}>
                        <Video size={20} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-white font-medium">Videoanmeldelse</h4>
                          <span className="text-[10px] uppercase tracking-wider bg-[#D4AF37] text-black px-2 py-0.5 rounded-full font-bold">500 kr gavekort</span>
                        </div>
                        <p className="text-sm text-stone-400 mb-4">Ta opp eller last opp en kort video hvor du forteller om opplevelsen.</p>
                        
                        {includeVideo && (
                          <div className="border-2 border-dashed border-stone-700 rounded-xl p-6 text-center hover:border-[#D4AF37]/50 transition-all bg-black/20">
                            <FileVideo size={32} className="mx-auto text-[#D4AF37] mb-3" strokeWidth={1.5} />
                            <p className="text-white text-sm font-medium mb-1">Klikk for å laste opp video</p>
                            <p className="text-stone-500 text-xs">MP4, maks 200 MB (30-120 sekunder)</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  
                  <div 
                    onClick={() => setIncludeVideo(false)}
                    className={`p-5 rounded-2xl border-2 cursor-pointer transition-all ${!includeVideo ? "bg-stone-800/50 border-stone-600" : "bg-stone-900/50 border-stone-800 hover:border-stone-700"}`}
                  >
                    <div className="flex gap-4">
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${!includeVideo ? "bg-stone-700 text-white" : "bg-stone-800 text-stone-400"}`}>
                        <Camera size={20} />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-white font-medium">Bilde & Tekst</h4>
                          <span className="text-[10px] uppercase tracking-wider bg-stone-700 text-white px-2 py-0.5 rounded-full font-bold">100 kr kode</span>
                        </div>
                        <p className="text-sm text-stone-400 mb-4">Last opp opptil 5 bilder av resultatene dine.</p>
                        
                        {!includeVideo && (
                          <div className="border-2 border-dashed border-stone-700 rounded-xl p-6 text-center hover:border-stone-500 transition-all bg-black/20">
                            <Camera size={32} className="mx-auto text-stone-500 mb-3" strokeWidth={1.5} />
                            <p className="text-white text-sm font-medium mb-1">Last opp bilder</p>
                            <p className="text-stone-500 text-xs">JPG eller PNG</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            
            {/* Footer / Actions */}
            <div className="p-6 border-t border-stone-800 bg-[#0C0C0C] flex items-center justify-between">
              <div className="flex gap-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? "w-8 bg-[#D4AF37]" : i < step ? "w-4 bg-stone-500" : "w-4 bg-stone-800"}`} />
                ))}
              </div>
              
              <div className="flex gap-3">
                {step > 1 && (
                  <button 
                    onClick={() => setStep(step - 1)}
                    className="px-5 py-2.5 rounded-xl text-sm font-medium text-stone-300 hover:text-white transition-colors"
                  >
                    Tilbake
                  </button>
                )}
                {step < 3 ? (
                  <button 
                    onClick={() => setStep(step + 1)}
                    disabled={step === 1 && ratings.total === 0}
                    className="px-6 py-2.5 bg-[#D4AF37] text-black rounded-xl text-sm font-medium hover:bg-[#E5C76B] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Neste steg
                  </button>
                ) : (
                  <button 
                    onClick={submitForm}
                    className="px-6 py-2.5 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-black rounded-xl text-sm font-medium hover:shadow-lg hover:shadow-[#D4AF37]/20 transition-all"
                  >
                    Send inn
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}