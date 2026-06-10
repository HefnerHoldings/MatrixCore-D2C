import React, { useState } from "react";
import { Star, CheckCircle, ChevronRight, Camera, Video, Gift, Trophy, Lock, Unlock, ChevronLeft, Upload, ThumbsUp, Send } from "lucide-react";

export function GamifiedProgress() {
  const [step, setStep] = useState(2);
  const [earnedReward, setEarnedReward] = useState(0);

  // Step 1: Produktopplevelse
  const [solbrunFarge, setSolbrunFarge] = useState(5);
  const [hudkvalitet, setHudkvalitet] = useState(4);
  const [resultathastighet, setResultathastighet] = useState("1-2 uker");
  const [besteMedRoyalTan, setBesteMedRoyalTan] = useState("Veldig naturlig og jevn farge. Føler meg mye freshere!");

  // Step 2: Totalvurdering
  const [overallRating, setOverallRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState("Fantastisk glød, anbefales!");
  const [reviewText, setReviewText] = useState("Har brukt dette i to måneder nå og er superfornøyd. Fargen bygger seg gradvis opp og ser veldig naturlig ut.");
  const [wouldRecommend, setWouldRecommend] = useState<boolean | null>(true);
  const [photos, setPhotos] = useState<string[]>([]);

  // Step 3: Kundeservice & Abonnement
  const [bestillingsprosess, setBestillingsprosess] = useState(5);
  const [abonnement, setAbonnement] = useState(5);
  const [verdiForPengene, setVerdiForPengene] = useState(4);
  const [enkelABruke, setEnkelABruke] = useState(5);
  const [csComment, setCsComment] = useState("");

  // Step 4: Video & Ekstra muligheter
  const [hasVideo, setHasVideo] = useState(false);
  const [wantsVgInterview, setWantsVgInterview] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [contactTime, setContactTime] = useState("");

  const calculateProgress = () => {
    return ((step - 1) / 5) * 100;
  };

  const calculateReward = () => {
    let reward = 0;
    if (step > 1) reward = 100;
    if (step > 3 && hasVideo) reward = 500;
    if (step > 3 && wantsVgInterview) reward = 5000;
    return reward;
  };

  const handleNext = () => {
    setStep(Math.min(5, step + 1));
  };

  const handlePrev = () => {
    setStep(Math.max(1, step - 1));
  };

  const StarRating = ({ value, onChange, size = 32 }: { value: number; onChange: (v: number) => void; size?: number }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex gap-1.5 justify-center">
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            onClick={() => onChange(s)}
            onMouseEnter={() => setHover(s)}
            onMouseLeave={() => setHover(0)}
            className="transition-transform hover:scale-110 focus:outline-none"
          >
            <Star
              size={size}
              className={`transition-colors ${s <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-800 fill-stone-800"}`}
            />
          </button>
        ))}
      </div>
    );
  };

  const renderRewardTiers = () => {
    return (
      <div className="bg-[#141414] rounded-2xl p-4 mb-6 border border-[#D4AF37]/20 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-[#D4AF37]/5 to-transparent pointer-events-none" />
        
        <div className="flex items-center justify-between mb-4 relative z-10">
          <div>
            <h3 className="text-white font-['Playfair_Display'] text-sm mb-0.5">Dine belønninger</h3>
            <p className="text-[#D4AF37] font-bold text-xl">{calculateReward()} kr</p>
          </div>
          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#D4AF37] to-[#C9A432] flex items-center justify-center shadow-[0_0_15px_rgba(212,175,55,0.3)]">
            <Trophy size={20} className="text-[#1C1C1C]" />
          </div>
        </div>

        <div className="relative z-10 flex justify-between">
          <div className={`flex flex-col items-center ${step >= 2 ? "opacity-100" : "opacity-40"}`}>
            <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-1.5 ${step >= 2 ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-stone-800 text-stone-500"}`}>
              {step >= 2 ? <CheckCircle size={14} /> : <Lock size={14} />}
            </div>
            <span className="text-[10px] text-stone-400">100 kr</span>
            <span className="text-[9px] text-stone-500 text-center w-16">Tekst</span>
          </div>

          <div className={`w-full h-[2px] mt-4 mx-2 ${step > 3 ? "bg-gradient-to-r from-[#D4AF37] to-[#D4AF37]" : "bg-stone-800"}`} />

          <div className={`flex flex-col items-center ${step >= 4 ? "opacity-100" : "opacity-40"}`}>
            <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-1.5 ${step >= 4 && hasVideo ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-stone-800 text-stone-500"}`}>
               {step >= 4 && hasVideo ? <CheckCircle size={14} /> : <Unlock size={14} />}
            </div>
            <span className="text-[10px] text-stone-400">500 kr</span>
            <span className="text-[9px] text-stone-500 text-center w-16">Video</span>
          </div>

          <div className={`w-full h-[2px] mt-4 mx-2 ${step > 4 ? "bg-gradient-to-r from-[#D4AF37] to-[#D4AF37]" : "bg-stone-800"}`} />

          <div className={`flex flex-col items-center ${step >= 4 ? "opacity-100" : "opacity-40"}`}>
            <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-1.5 ${step >= 4 && wantsVgInterview ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-stone-800 text-stone-500"}`}>
              {step >= 4 && wantsVgInterview ? <CheckCircle size={14} /> : <Unlock size={14} />}
            </div>
            <span className="text-[10px] text-stone-400">5000 kr</span>
            <span className="text-[9px] text-stone-500 text-center w-16">Intervju</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-[420px] min-h-screen bg-[#0C0C0C] text-stone-200 mx-auto relative flex flex-col font-sans">
      {/* Header */}
      <div className="px-6 pt-8 pb-4 flex justify-between items-center sticky top-0 bg-[#0C0C0C]/90 backdrop-blur-md z-50 border-b border-white/5">
        <h1 className="font-['Playfair_Display'] text-xl text-white tracking-wide">
          <span className="text-[#D4AF37]">ROYAL</span> TAN
        </h1>
        <div className="text-xs text-stone-500 uppercase tracking-widest font-medium">Nivå {step}/5</div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1 bg-stone-900 relative">
        <div 
          className="absolute top-0 left-0 h-full bg-gradient-to-r from-[#C9A432] to-[#E5C76B] transition-all duration-500 ease-out"
          style={{ width: `${calculateProgress()}%` }}
        />
        <div className="absolute top-0 right-0 w-full h-full bg-gradient-to-r from-transparent via-white/20 to-transparent translate-x-[-100%] animate-[shimmer_2s_infinite]" />
      </div>

      <div className="flex-1 px-6 py-8 pb-32 overflow-y-auto">
        
        {renderRewardTiers()}

        {/* Step 1 */}
        {step === 1 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] text-white mb-2">Din opplevelse</h2>
              <p className="text-stone-400 text-sm">Hva synes du om resultatene dine?</p>
            </div>

            <div className="space-y-8">
              <div>
                <label className="block text-sm text-stone-300 mb-3 text-center">Hvor fornøyd er du med den solbrune fargen?</label>
                <StarRating value={solbrunFarge} onChange={setSolbrunFarge} />
              </div>

              <div>
                <label className="block text-sm text-stone-300 mb-3 text-center">Merker du forskjell på hudkvaliteten?</label>
                <StarRating value={hudkvalitet} onChange={setHudkvalitet} />
              </div>

              <div>
                <label className="block text-sm text-stone-300 mb-3">Hvor raskt merket du resultater?</label>
                <div className="grid grid-cols-2 gap-3">
                  {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map(opt => (
                    <button 
                      key={opt}
                      onClick={() => setResultathastighet(opt)}
                      className={`py-3 px-4 rounded-xl text-sm font-medium transition-all ${resultathastighet === opt ? "bg-[#D4AF37]/20 border-[#D4AF37] text-[#E5C76B] border" : "bg-stone-900 border-transparent text-stone-400 border hover:bg-stone-800"}`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm text-stone-300 mb-3">Hva var det <span className="text-[#D4AF37] italic font-['Playfair_Display']">beste</span> med Ditt Produkt?</label>
                <textarea 
                  value={besteMedRoyalTan}
                  onChange={(e) => setBesteMedRoyalTan(e.target.value)}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl p-4 text-stone-200 placeholder-stone-600 focus:outline-none focus:border-[#D4AF37]/50 focus:ring-1 focus:ring-[#D4AF37]/20 min-h-[100px] resize-none"
                  placeholder="Fortell oss hva du likte aller best..."
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 2 */}
        {step === 2 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] text-white mb-2">Totalvurdering</h2>
              <p className="text-stone-400 text-sm">Basert på din gode opplevelse</p>
            </div>

            <div className="space-y-6">
              <div className="bg-stone-900/50 p-6 rounded-2xl border border-stone-800 text-center mb-2">
                <p className="text-sm text-stone-400 mb-4">Din helhetsvurdering</p>
                <StarRating value={overallRating} onChange={setOverallRating} size={40} />
              </div>

              <div>
                <label className="block text-sm text-stone-300 mb-2">Overskrift for anmeldelsen din</label>
                <input 
                  type="text"
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl p-4 text-stone-200 focus:outline-none focus:border-[#D4AF37]/50"
                  placeholder="Skriv en kort tittel..."
                />
              </div>

              <div>
                <label className="block text-sm text-stone-300 mb-2">Din erfaring</label>
                <textarea 
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl p-4 text-stone-200 focus:outline-none focus:border-[#D4AF37]/50 min-h-[120px] resize-none"
                  placeholder="Gå i detalj om hva som gjorde opplevelsen god..."
                />
              </div>

              <div className="bg-stone-900 p-5 rounded-2xl flex items-center justify-between border border-stone-800">
                <span className="text-sm text-stone-300 w-2/3">Ville du anbefalt Ditt Produkt til en venn?</span>
                <div className="flex bg-black rounded-lg p-1 border border-stone-800">
                  <button 
                    onClick={() => setWouldRecommend(true)}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${wouldRecommend === true ? "bg-[#D4AF37] text-black" : "text-stone-500"}`}
                  >
                    Ja
                  </button>
                  <button 
                    onClick={() => setWouldRecommend(false)}
                    className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${wouldRecommend === false ? "bg-stone-800 text-white" : "text-stone-500"}`}
                  >
                    Nei
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm text-stone-300 mb-2">Legg til bilder (valgfritt)</label>
                <button className="w-full border-2 border-dashed border-stone-800 hover:border-[#D4AF37]/50 bg-stone-900/30 rounded-2xl p-8 flex flex-col items-center justify-center transition-colors group">
                  <div className="w-12 h-12 rounded-full bg-stone-900 group-hover:bg-[#D4AF37]/10 flex items-center justify-center mb-3 transition-colors">
                    <Camera size={20} className="text-stone-400 group-hover:text-[#D4AF37] transition-colors" />
                  </div>
                  <span className="text-sm font-medium text-stone-300 mb-1">Last opp bilde</span>
                  <span className="text-xs text-stone-500">Maks 5 bilder (JPG/PNG)</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Step 3 */}
        {step === 3 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] text-white mb-2">Praktisk opplevelse</h2>
              <p className="text-stone-400 text-sm">Hjelp oss å bli enda bedre</p>
            </div>

            <div className="space-y-8 bg-[#141414] p-6 rounded-2xl border border-stone-800/50">
              <div>
                <label className="block text-sm text-stone-300 mb-3 text-center">Hvordan opplevde du bestillingsprosessen?</label>
                <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} size={28} />
              </div>

              <div className="h-[1px] bg-stone-800/50 w-full" />

              <div>
                <label className="block text-sm text-stone-300 mb-3 text-center">Hvordan er din opplevelse med abonnementet?</label>
                <StarRating value={abonnement} onChange={setAbonnement} size={28} />
              </div>

              <div className="h-[1px] bg-stone-800/50 w-full" />

              <div>
                <label className="block text-sm text-stone-300 mb-3 text-center">Verdi for pengene?</label>
                <StarRating value={verdiForPengene} onChange={setVerdiForPengene} size={28} />
              </div>

              <div className="h-[1px] bg-stone-800/50 w-full" />

              <div>
                <label className="block text-sm text-stone-300 mb-3 text-center">Enkel å bruke (tabletter)?</label>
                <StarRating value={enkelABruke} onChange={setEnkelABruke} size={28} />
              </div>

              <div className="h-[1px] bg-stone-800/50 w-full" />

              <div>
                <label className="block text-sm text-stone-400 mb-2">Har du andre kommentarer til kundeservice? (valgfritt)</label>
                <textarea 
                  value={csComment}
                  onChange={(e) => setCsComment(e.target.value)}
                  className="w-full bg-stone-900 border border-stone-800 rounded-xl p-4 text-stone-200 focus:outline-none focus:border-[#D4AF37]/50 min-h-[100px] resize-none"
                  placeholder="Noe vi kan gjøre bedre?"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 4 */}
        {step === 4 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] text-white mb-2">Lås opp belønninger</h2>
              <p className="text-[#D4AF37] text-sm font-medium">Du har allerede sikret 100 kr!</p>
            </div>

            <div className="space-y-6">
              
              {/* Video Option */}
              <div className={`p-1 rounded-2xl transition-all duration-300 ${hasVideo ? "bg-gradient-to-b from-[#D4AF37] to-[#C9A432]" : "bg-stone-800"}`}>
                <div className="bg-[#141414] p-5 rounded-[14px]">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center ${hasVideo ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-stone-900 text-stone-400"}`}>
                        <Video size={18} />
                      </div>
                      <div>
                        <h3 className="text-white font-medium">Videoanmeldelse</h3>
                        <p className="text-[#D4AF37] text-sm font-bold">+ 500 kr gavekort</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setHasVideo(!hasVideo)}
                      className={`w-14 h-7 rounded-full flex items-center transition-colors px-1 ${hasVideo ? "bg-[#D4AF37]" : "bg-stone-700"}`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white transition-transform ${hasVideo ? "translate-x-7" : "translate-x-0"}`} />
                    </button>
                  </div>
                  
                  {hasVideo && (
                    <div className="mt-4 pt-4 border-t border-stone-800 animate-in fade-in slide-in-from-top-2">
                      <button className="w-full bg-[#1C1C1C] border border-[#D4AF37]/30 hover:border-[#D4AF37] rounded-xl p-4 flex items-center justify-center gap-2 transition-colors mb-3">
                        <Upload size={16} className="text-[#D4AF37]" />
                        <span className="text-sm text-stone-200">Last opp video (30-120 sek)</span>
                      </button>
                      <ul className="text-[11px] text-stone-400 space-y-1.5 list-disc pl-4">
                        <li>Vis ansiktet ditt og snakk tydelig</li>
                        <li>Fortell om din ærlige opplevelse</li>
                        <li>Videoen vurderes av AI for godkjenning</li>
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              {/* VG Interview Option */}
              <div className={`p-1 rounded-2xl transition-all duration-300 ${wantsVgInterview ? "bg-gradient-to-b from-[#D4AF37] to-[#C9A432]" : "bg-stone-800"}`}>
                <div className="bg-[#141414] p-5 rounded-[14px]">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center ${wantsVgInterview ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-stone-900 text-stone-400"}`}>
                        <Gift size={18} />
                      </div>
                      <div>
                        <h3 className="text-white font-medium text-sm pr-2">VG-intervju tilbud</h3>
                        <p className="text-[#D4AF37] text-sm font-bold leading-tight">5000 kr / Årsforbruk</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setWantsVgInterview(!wantsVgInterview)}
                      className={`w-14 h-7 rounded-full flex items-center transition-colors px-1 shrink-0 ${wantsVgInterview ? "bg-[#D4AF37]" : "bg-stone-700"}`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white transition-transform ${wantsVgInterview ? "translate-x-7" : "translate-x-0"}`} />
                    </button>
                  </div>
                  
                  <p className="text-xs text-stone-400 mb-4">Kunne du tenke deg å delta i et intervju med VG om din opplevelse med Ditt Produkt? Velg mellom 5000 kr gavekort eller et årsforbruk.</p>

                  {wantsVgInterview && (
                    <div className="mt-4 pt-4 border-t border-stone-800 animate-in fade-in slide-in-from-top-2 space-y-4">
                      <div>
                        <label className="block text-xs text-stone-400 mb-1.5">Telefonnummer</label>
                        <input 
                          type="tel"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          className="w-full bg-[#1C1C1C] border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-[#D4AF37]/50"
                          placeholder="+47 XXX XX XXX"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-stone-400 mb-1.5">Når passer det best at vi ringer?</label>
                        <input 
                          type="text"
                          value={contactTime}
                          onChange={(e) => setContactTime(e.target.value)}
                          className="w-full bg-[#1C1C1C] border border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-200 focus:outline-none focus:border-[#D4AF37]/50"
                          placeholder="F.eks. hverdager etter 16:00"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

            </div>
          </div>
        )}

        {/* Step 5 */}
        {step === 5 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <div className="w-20 h-20 mx-auto bg-gradient-to-br from-[#D4AF37] to-[#C9A432] rounded-full flex items-center justify-center mb-4 shadow-[0_0_30px_rgba(212,175,55,0.3)]">
                <CheckCircle size={32} className="text-[#1C1C1C]" />
              </div>
              <h2 className="text-3xl font-['Playfair_Display'] text-white mb-2">Tusen takk!</h2>
              <p className="text-stone-400 text-sm">Klar til å sende inn din anmeldelse?</p>
            </div>

            <div className="bg-[#141414] rounded-2xl border border-stone-800 overflow-hidden mb-6">
              <div className="bg-stone-900/50 py-3 px-5 border-b border-stone-800 flex justify-between items-center">
                <span className="text-sm font-medium text-white">Oppsummering</span>
                <button onClick={() => setStep(2)} className="text-xs text-[#D4AF37] hover:underline">Rediger</button>
              </div>
              
              <div className="p-5 space-y-4">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="text-white text-sm font-medium mb-1">Totalvurdering</h4>
                    <div className="flex gap-0.5">
                      {[1, 2, 3, 4, 5].map(s => (
                         <Star key={s} size={12} className={s <= overallRating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700 fill-stone-700"} />
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-white text-sm font-medium mb-1">"{reviewTitle}"</h4>
                  <p className="text-stone-400 text-xs italic line-clamp-2">"{reviewText}"</p>
                </div>

                <div className="pt-3 border-t border-stone-800/50">
                   <div className="flex justify-between items-center mb-2">
                     <span className="text-xs text-stone-500">Din belønning:</span>
                     <span className="text-sm font-bold text-[#D4AF37]">{calculateReward()} kr gavekort</span>
                   </div>
                   {hasVideo && <div className="text-xs text-[#D4AF37] flex items-center gap-1.5 mb-1"><Video size={12}/> Videoanmeldelse inkludert</div>}
                   {wantsVgInterview && <div className="text-xs text-[#D4AF37] flex items-center gap-1.5"><Gift size={12}/> VG-intervju inkludert</div>}
                </div>
              </div>
            </div>

            <button className="w-full py-4 bg-gradient-to-r from-[#D4AF37] via-[#E5C76B] to-[#D4AF37] text-black font-bold rounded-xl shadow-[0_0_20px_rgba(212,175,55,0.2)] flex items-center justify-center gap-2 hover:opacity-90 transition-opacity">
              <Send size={18} />
              Send inn anmeldelse
            </button>
            <p className="text-center text-[10px] text-stone-500 mt-4 leading-relaxed">
              Gavekortet er gyldig hos Ditt Selskap og Virena. <br/>
              Alle anmeldelser og videoer vurderes av AI for en upartisk gjennomgang.
            </p>
          </div>
        )}

      </div>

      {/* Footer Navigation */}
      <div className="absolute bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-[#0C0C0C] via-[#0C0C0C] to-transparent pointer-events-none">
        <div className="flex items-center justify-between gap-4 pointer-events-auto">
          {step > 1 ? (
            <button 
              onClick={handlePrev}
              className="w-12 h-12 rounded-full bg-stone-900 border border-stone-800 flex items-center justify-center text-stone-400 hover:text-white hover:bg-stone-800 transition-colors"
            >
              <ChevronLeft size={20} />
            </button>
          ) : <div className="w-12" />}

          {step < 5 && (
            <button 
              onClick={handleNext}
              className="flex-1 h-12 bg-white text-black font-semibold rounded-full flex items-center justify-center gap-2 hover:bg-stone-200 transition-colors"
            >
              Neste <ChevronRight size={18} />
            </button>
          )}
        </div>
      </div>

    </div>
  );
}
