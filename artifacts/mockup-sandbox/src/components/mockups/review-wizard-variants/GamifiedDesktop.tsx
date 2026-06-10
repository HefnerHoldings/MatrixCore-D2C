import React, { useState } from "react";
import { Star, CheckCircle, ChevronRight, Camera, Video, Gift, Trophy, Lock, Unlock, ChevronLeft, Upload, Send } from "lucide-react";

export function GamifiedDesktop() {
  const [step, setStep] = useState(2);
  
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

  const calculateReward = () => {
    let reward = 0;
    if (step > 1) reward += 100;
    if (step > 3 && hasVideo) reward += 400; // Total 500
    if (step > 3 && wantsVgInterview) reward += 4500; // Total 5000
    return reward;
  };

  const steps = [
    { id: 1, name: "Opplevelse" },
    { id: 2, name: "Totalvurdering" },
    { id: 3, name: "Kundeservice" },
    { id: 4, name: "Bonus" },
    { id: 5, name: "Oppsummering" }
  ];

  const handleNext = () => setStep(Math.min(5, step + 1));
  const handlePrev = () => setStep(Math.max(1, step - 1));

  const StarRating = ({ value, onChange, size = 32 }: { value: number; onChange: (v: number) => void; size?: number }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex gap-2">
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

  return (
    <div className="w-full h-screen bg-[#0C0C0C] text-stone-200 font-sans flex overflow-hidden selection:bg-[#D4AF37] selection:text-[#1C1C1C]">
      {/* Background Image Setup */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <img 
          src="/__mockup/images/summer-poolside-luxury.png" 
          className="w-full h-full object-cover opacity-10 object-center mix-blend-overlay"
          alt=""
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C0C0C] via-[#0C0C0C]/95 to-[#0C0C0C]/80" />
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col relative z-10 max-w-[1280px] mx-auto w-full">
        {/* Header Navigation */}
        <header className="h-24 px-12 flex items-center justify-between border-b border-white/5 bg-[#0C0C0C]/50 backdrop-blur-xl">
          <div className="flex items-center gap-12">
            <h1 className="font-['Playfair_Display'] text-2xl text-white tracking-widest">
              <span className="text-[#D4AF37]">ROYAL</span> TAN
            </h1>
            
            <div className="hidden lg:flex items-center gap-8">
              {steps.map((s, i) => (
                <div key={s.id} className="flex items-center gap-3">
                  <div className={`flex items-center gap-2 ${step >= s.id ? 'text-[#D4AF37]' : 'text-stone-600'}`}>
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      step > s.id ? 'bg-[#D4AF37] text-[#1C1C1C]' : 
                      step === s.id ? 'border-2 border-[#D4AF37] text-[#D4AF37]' : 
                      'border border-stone-700 text-stone-600'
                    }`}>
                      {step > s.id ? <CheckCircle size={14} /> : s.id}
                    </div>
                    <span className="text-sm font-medium tracking-wide uppercase">{s.name}</span>
                  </div>
                  {i < steps.length - 1 && <ChevronRight size={16} className="text-stone-800 ml-4" />}
                </div>
              ))}
            </div>
          </div>
        </header>

        {/* Split Layout */}
        <div className="flex-1 flex overflow-hidden">
          
          {/* Left Form Area */}
          <div className="flex-1 overflow-y-auto px-12 py-10 flex justify-center custom-scrollbar">
            <div className="w-full max-w-[640px] pt-4 pb-20">
              
              {/* Step 1 */}
              {step === 1 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="mb-10">
                    <h2 className="text-4xl font-['Playfair_Display'] text-white mb-3">Din opplevelse</h2>
                    <p className="text-stone-400 text-lg">Hva synes du om resultatene dine?</p>
                  </div>

                  <div className="space-y-10">
                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-6 font-['Playfair_Display']">Hvor fornøyd er du med den solbrune fargen?</label>
                      <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={40} />
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-6 font-['Playfair_Display']">Merker du forskjell på hudkvaliteten?</label>
                      <StarRating value={hudkvalitet} onChange={setHudkvalitet} size={40} />
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-6 font-['Playfair_Display']">Hvor raskt merket du resultater?</label>
                      <div className="grid grid-cols-2 gap-4">
                        {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map(opt => (
                          <button 
                            key={opt}
                            onClick={() => setResultathastighet(opt)}
                            className={`py-4 px-6 rounded-xl text-base font-medium transition-all duration-300 ${resultathastighet === opt ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#D4AF37] border shadow-[0_0_20px_rgba(212,175,55,0.1)]" : "bg-stone-900/50 border-transparent text-stone-400 border hover:bg-stone-800 hover:text-stone-200"}`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-6 font-['Playfair_Display']">Hva var det <span className="text-[#D4AF37] italic">beste</span> med Ditt Produkt?</label>
                      <textarea 
                        value={besteMedRoyalTan}
                        onChange={(e) => setBesteMedRoyalTan(e.target.value)}
                        className="w-full bg-stone-900/50 border border-stone-800 rounded-xl p-5 text-stone-200 placeholder-stone-600 focus:outline-none focus:border-[#D4AF37]/50 focus:ring-1 focus:ring-[#D4AF37]/20 min-h-[140px] resize-none text-base"
                        placeholder="Fortell oss hva du likte aller best..."
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step 2 */}
              {step === 2 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="mb-10 flex items-center gap-8">
                    <div>
                      <h2 className="text-4xl font-['Playfair_Display'] text-white mb-3">Totalvurdering</h2>
                      <p className="text-stone-400 text-lg">Del din opplevelse med andre</p>
                    </div>
                    <div className="hidden md:block w-24 h-24 rounded-full overflow-hidden border-2 border-[#D4AF37]/30">
                      <img src="/__mockup/images/golden-skin-closeup.png" className="w-full h-full object-cover" alt="Golden skin" />
                    </div>
                  </div>

                  <div className="space-y-8">
                    <div className="bg-gradient-to-br from-[#141414] to-[#1C1C1C] p-10 rounded-2xl border border-[#D4AF37]/20 flex flex-col items-center justify-center text-center shadow-[0_0_30px_rgba(212,175,55,0.05)]">
                      <p className="text-stone-400 text-lg mb-6 font-['Playfair_Display']">Din helhetsvurdering</p>
                      <StarRating value={overallRating} onChange={setOverallRating} size={56} />
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-4 font-['Playfair_Display']">Overskrift for anmeldelsen din</label>
                      <input 
                        type="text"
                        value={reviewTitle}
                        onChange={(e) => setReviewTitle(e.target.value)}
                        className="w-full bg-stone-900/50 border border-stone-800 rounded-xl p-5 text-stone-200 focus:outline-none focus:border-[#D4AF37]/50 text-lg"
                        placeholder="Skriv en kort tittel..."
                      />
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-4 font-['Playfair_Display']">Din erfaring</label>
                      <textarea 
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        className="w-full bg-stone-900/50 border border-stone-800 rounded-xl p-5 text-stone-200 focus:outline-none focus:border-[#D4AF37]/50 min-h-[160px] resize-none text-base leading-relaxed"
                        placeholder="Gå i detalj om hva som gjorde opplevelsen god..."
                      />
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm flex items-center justify-between">
                      <span className="text-lg text-white font-['Playfair_Display']">Ville du anbefalt Ditt Produkt til en venn?</span>
                      <div className="flex bg-stone-900 rounded-xl p-1.5 border border-stone-800">
                        <button 
                          onClick={() => setWouldRecommend(true)}
                          className={`px-8 py-2.5 rounded-lg text-sm font-bold uppercase tracking-wider transition-all duration-300 ${wouldRecommend === true ? "bg-[#D4AF37] text-[#1C1C1C] shadow-[0_0_15px_rgba(212,175,55,0.3)]" : "text-stone-400 hover:text-stone-200"}`}
                        >
                          Ja
                        </button>
                        <button 
                          onClick={() => setWouldRecommend(false)}
                          className={`px-8 py-2.5 rounded-lg text-sm font-bold uppercase tracking-wider transition-all duration-300 ${wouldRecommend === false ? "bg-stone-700 text-white" : "text-stone-400 hover:text-stone-200"}`}
                        >
                          Nei
                        </button>
                      </div>
                    </div>

                    <div className="bg-[#141414]/80 p-8 rounded-2xl border border-white/5 backdrop-blur-sm hover:border-[#D4AF37]/30 transition-colors">
                      <label className="block text-lg text-white mb-4 font-['Playfair_Display']">Legg til bilder (valgfritt)</label>
                      <button className="w-full border-2 border-dashed border-stone-700 hover:border-[#D4AF37] bg-stone-900/30 rounded-2xl p-12 flex flex-col items-center justify-center transition-all duration-300 group">
                        <div className="w-16 h-16 rounded-full bg-stone-800 group-hover:bg-[#D4AF37]/20 flex items-center justify-center mb-4 transition-colors">
                          <Camera size={28} className="text-stone-400 group-hover:text-[#D4AF37] transition-colors" />
                        </div>
                        <span className="text-base font-medium text-white mb-2 group-hover:text-[#D4AF37] transition-colors">Dra og slipp bilder her</span>
                        <span className="text-sm text-stone-500">Maks 5 bilder (JPG, PNG, WebP)</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3 */}
              {step === 3 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="mb-10 flex items-center justify-between">
                    <div>
                      <h2 className="text-4xl font-['Playfair_Display'] text-white mb-3">Praktisk opplevelse</h2>
                      <p className="text-stone-400 text-lg">Hjelp oss å bli enda bedre</p>
                    </div>
                    <div className="hidden md:block w-32 h-32 rounded-xl overflow-hidden bg-[#141414] border border-white/10 p-2">
                      <img src="/__mockup/images/rt-bottle-box.png" className="w-full h-full object-contain" alt="Ditt Produkt Box" />
                    </div>
                  </div>

                  <div className="space-y-6 bg-[#141414]/80 p-10 rounded-2xl border border-white/5 backdrop-blur-sm">
                    <div className="flex items-center justify-between">
                      <label className="text-lg text-white font-['Playfair_Display']">Hvordan opplevde du bestillingsprosessen?</label>
                      <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} size={32} />
                    </div>

                    <div className="h-[1px] bg-stone-800/50 w-full my-6" />

                    <div className="flex items-center justify-between">
                      <label className="text-lg text-white font-['Playfair_Display']">Hvordan er din opplevelse med abonnementet?</label>
                      <StarRating value={abonnement} onChange={setAbonnement} size={32} />
                    </div>

                    <div className="h-[1px] bg-stone-800/50 w-full my-6" />

                    <div className="flex items-center justify-between">
                      <label className="text-lg text-white font-['Playfair_Display']">Verdi for pengene?</label>
                      <StarRating value={verdiForPengene} onChange={setVerdiForPengene} size={32} />
                    </div>

                    <div className="h-[1px] bg-stone-800/50 w-full my-6" />

                    <div className="flex items-center justify-between">
                      <label className="text-lg text-white font-['Playfair_Display']">Enkel å bruke (tabletter)?</label>
                      <StarRating value={enkelABruke} onChange={setEnkelABruke} size={32} />
                    </div>

                    <div className="h-[1px] bg-stone-800/50 w-full my-6" />

                    <div>
                      <label className="block text-lg text-white mb-4 font-['Playfair_Display']">Har du andre kommentarer til kundeservice? (valgfritt)</label>
                      <textarea 
                        value={csComment}
                        onChange={(e) => setCsComment(e.target.value)}
                        className="w-full bg-stone-900/50 border border-stone-800 rounded-xl p-5 text-stone-200 focus:outline-none focus:border-[#D4AF37]/50 min-h-[120px] resize-none"
                        placeholder="Noe vi kan gjøre bedre?"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step 4 */}
              {step === 4 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="mb-10">
                    <h2 className="text-4xl font-['Playfair_Display'] text-white mb-3">Lås opp ekstra belønninger</h2>
                    <p className="text-[#D4AF37] text-lg font-medium">Du har allerede sikret 100 kr i gavekort hos Ditt Selskap & Virena!</p>
                  </div>

                  <div className="space-y-8">
                    
                    {/* Video Option */}
                    <div className={`p-[1px] rounded-2xl transition-all duration-500 shadow-xl ${hasVideo ? "bg-gradient-to-b from-[#D4AF37] to-[#C9A432] shadow-[0_10px_30px_rgba(212,175,55,0.15)]" : "bg-stone-800"}`}>
                      <div className="bg-[#111] p-8 rounded-[15px]">
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex items-start gap-5">
                            <div className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 transition-colors duration-500 ${hasVideo ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-stone-900 text-stone-400"}`}>
                              <Video size={24} />
                            </div>
                            <div>
                              <h3 className="text-2xl font-['Playfair_Display'] text-white mb-1">Videoanmeldelse</h3>
                              <p className="text-stone-400 text-base mb-2">Last opp en kort video om din opplevelse.</p>
                              <div className="inline-flex items-center gap-2 bg-[#1C1C1C] border border-[#D4AF37]/30 px-3 py-1 rounded-full text-[#D4AF37] text-sm font-bold tracking-wide">
                                <span>+ 500 kr gavekort</span>
                              </div>
                            </div>
                          </div>
                          <button 
                            onClick={() => setHasVideo(!hasVideo)}
                            className={`w-16 h-8 rounded-full flex items-center transition-all duration-300 px-1 mt-2 shrink-0 ${hasVideo ? "bg-[#D4AF37]" : "bg-stone-700"}`}
                          >
                            <div className={`w-6 h-6 rounded-full bg-white transition-transform duration-300 shadow-md ${hasVideo ? "translate-x-8" : "translate-x-0"}`} />
                          </button>
                        </div>
                        
                        {hasVideo && (
                          <div className="mt-8 pt-6 border-t border-stone-800/80 animate-in fade-in slide-in-from-top-4 duration-500">
                            <div className="grid grid-cols-2 gap-6">
                              <div>
                                <button className="w-full h-full min-h-[140px] bg-[#1C1C1C] border-2 border-dashed border-[#D4AF37]/30 hover:border-[#D4AF37] hover:bg-[#D4AF37]/5 rounded-xl p-6 flex flex-col items-center justify-center gap-3 transition-all group">
                                  <Upload size={24} className="text-[#D4AF37] group-hover:scale-110 transition-transform" />
                                  <span className="text-base text-white font-medium">Last opp MP4</span>
                                  <span className="text-xs text-stone-500">Maks 200 MB</span>
                                </button>
                              </div>
                              <div className="bg-[#1C1C1C] rounded-xl p-6 border border-white/5">
                                <h4 className="text-white text-sm font-bold uppercase tracking-wider mb-3">Retningslinjer</h4>
                                <ul className="text-sm text-stone-400 space-y-2.5 list-disc pl-4 marker:text-[#D4AF37]">
                                  <li>Varighet: 30-120 sekunder</li>
                                  <li>Vis ansiktet ditt og snakk tydelig</li>
                                  <li>Fortell ærlig om din opplevelse</li>
                                  <li>Videoen vurderes automatisk av AI for godkjenning</li>
                                </ul>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* VG Interview Option */}
                    <div className={`p-[1px] rounded-2xl transition-all duration-500 shadow-xl ${wantsVgInterview ? "bg-gradient-to-b from-[#D4AF37] to-[#C9A432] shadow-[0_10px_30px_rgba(212,175,55,0.15)]" : "bg-stone-800"}`}>
                      <div className="bg-[#111] p-8 rounded-[15px]">
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex items-start gap-5">
                            <div className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 transition-colors duration-500 ${wantsVgInterview ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-stone-900 text-stone-400"}`}>
                              <Gift size={24} />
                            </div>
                            <div>
                              <h3 className="text-2xl font-['Playfair_Display'] text-white mb-1">Eksklusivt VG-intervju</h3>
                              <p className="text-stone-400 text-base max-w-md mb-3">Kunne du tenke deg å delta i et intervju med VG om din opplevelse med Ditt Produkt?</p>
                              <div className="inline-flex items-center gap-2 bg-[#1C1C1C] border border-[#D4AF37]/30 px-3 py-1.5 rounded-full text-[#D4AF37] text-sm font-bold tracking-wide">
                                <span>5000 kr gavekort <span className="text-stone-500 font-normal mx-1">ELLER</span> årsforbruk</span>
                              </div>
                            </div>
                          </div>
                          <button 
                            onClick={() => setWantsVgInterview(!wantsVgInterview)}
                            className={`w-16 h-8 rounded-full flex items-center transition-all duration-300 px-1 mt-2 shrink-0 ${wantsVgInterview ? "bg-[#D4AF37]" : "bg-stone-700"}`}
                          >
                            <div className={`w-6 h-6 rounded-full bg-white transition-transform duration-300 shadow-md ${wantsVgInterview ? "translate-x-8" : "translate-x-0"}`} />
                          </button>
                        </div>

                        {wantsVgInterview && (
                          <div className="mt-8 pt-6 border-t border-stone-800/80 animate-in fade-in slide-in-from-top-4 duration-500">
                            <div className="grid grid-cols-2 gap-6">
                              <div>
                                <label className="block text-sm text-stone-400 mb-2 uppercase tracking-wider font-medium">Telefonnummer</label>
                                <input 
                                  type="tel"
                                  value={phoneNumber}
                                  onChange={(e) => setPhoneNumber(e.target.value)}
                                  className="w-full bg-[#1C1C1C] border border-stone-800 rounded-xl px-5 py-4 text-base text-white focus:outline-none focus:border-[#D4AF37]/50 focus:ring-1 focus:ring-[#D4AF37]/20 transition-all"
                                  placeholder="+47 XXX XX XXX"
                                />
                              </div>
                              <div>
                                <label className="block text-sm text-stone-400 mb-2 uppercase tracking-wider font-medium">Når passer det å ringe?</label>
                                <input 
                                  type="text"
                                  value={contactTime}
                                  onChange={(e) => setContactTime(e.target.value)}
                                  className="w-full bg-[#1C1C1C] border border-stone-800 rounded-xl px-5 py-4 text-base text-white focus:outline-none focus:border-[#D4AF37]/50 focus:ring-1 focus:ring-[#D4AF37]/20 transition-all"
                                  placeholder="F.eks. hverdager etter 16:00"
                                />
                              </div>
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
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="text-center mb-12">
                    <div className="w-24 h-24 mx-auto bg-gradient-to-br from-[#D4AF37] to-[#C9A432] rounded-full flex items-center justify-center mb-6 shadow-[0_0_50px_rgba(212,175,55,0.4)]">
                      <CheckCircle size={40} className="text-[#1C1C1C]" />
                    </div>
                    <h2 className="text-5xl font-['Playfair_Display'] text-white mb-4">Tusen takk!</h2>
                    <p className="text-stone-400 text-xl">Din opplevelse er gull verdt for oss.</p>
                  </div>

                  <div className="bg-[#141414]/90 backdrop-blur-md rounded-2xl border border-[#D4AF37]/20 overflow-hidden shadow-2xl">
                    <div className="bg-gradient-to-r from-[#1A1A1A] to-[#141414] py-5 px-8 border-b border-[#D4AF37]/20 flex justify-between items-center">
                      <span className="text-lg font-['Playfair_Display'] text-white">Oppsummering</span>
                      <button onClick={() => setStep(2)} className="text-sm font-bold uppercase tracking-wider text-[#D4AF37] hover:text-white transition-colors">Rediger</button>
                    </div>
                    
                    <div className="p-8 space-y-8">
                      <div>
                        <div className="flex items-center gap-4 mb-3">
                          <h4 className="text-white text-lg font-medium">Totalvurdering</h4>
                          <div className="flex gap-1">
                            {[1, 2, 3, 4, 5].map(s => (
                               <Star key={s} size={16} className={s <= overallRating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700 fill-stone-700"} />
                            ))}
                          </div>
                        </div>
                        <div className="bg-[#1C1C1C] p-6 rounded-xl border border-white/5">
                          <h5 className="text-white font-bold text-lg mb-2">"{reviewTitle}"</h5>
                          <p className="text-stone-400 text-base leading-relaxed italic">"{reviewText}"</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-6">
                        <div className="bg-[#1C1C1C] p-5 rounded-xl border border-white/5">
                          <span className="block text-sm text-stone-500 uppercase tracking-wider mb-1">Resultater</span>
                          <span className="text-white font-medium">{resultathastighet}</span>
                        </div>
                        <div className="bg-[#1C1C1C] p-5 rounded-xl border border-white/5">
                          <span className="block text-sm text-stone-500 uppercase tracking-wider mb-1">Anbefaling</span>
                          <span className="text-white font-medium">{wouldRecommend ? 'Ja, vil anbefale' : 'Nei'}</span>
                        </div>
                      </div>

                      <div className="bg-gradient-to-br from-[#1C1C1C] to-[#141414] p-6 rounded-xl border border-[#D4AF37]/30">
                         <div className="flex justify-between items-center mb-4">
                           <span className="text-sm text-stone-400 uppercase tracking-wider font-bold">Opptjent Belønning:</span>
                           <span className="text-2xl font-['Playfair_Display'] text-[#D4AF37]">{calculateReward()} kr</span>
                         </div>
                         
                         <div className="space-y-2">
                           <div className="flex items-center gap-3 text-sm text-stone-300">
                             <CheckCircle size={16} className="text-[#D4AF37]" />
                             <span>Tekstanmeldelse (100 kr gavekort)</span>
                           </div>
                           {hasVideo && (
                             <div className="flex items-center gap-3 text-sm text-stone-300">
                               <Video size={16} className="text-[#D4AF37]" />
                               <span>Videoanmeldelse (400 kr ekstra)</span>
                             </div>
                           )}
                           {wantsVgInterview && (
                             <div className="flex items-center gap-3 text-sm text-stone-300">
                               <Gift size={16} className="text-[#D4AF37]" />
                               <span>Eksklusivt VG-intervju (4500 kr ekstra)</span>
                             </div>
                           )}
                           <div className="text-xs text-stone-500 mt-4 pt-4 border-t border-stone-800">
                             Gavekort gjelder hos Ditt Selskap & Virena
                           </div>
                         </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Navigation Footer within left pane */}
              <div className="flex justify-between items-center mt-12 pt-8 border-t border-white/5">
                {step > 1 && step < 5 ? (
                  <button 
                    onClick={handlePrev}
                    className="flex items-center gap-2 text-stone-400 hover:text-white px-6 py-3 rounded-xl transition-colors font-medium tracking-wide uppercase text-sm"
                  >
                    <ChevronLeft size={18} />
                    Tilbake
                  </button>
                ) : <div />}
                
                {step < 5 ? (
                  <button 
                    onClick={handleNext}
                    className="flex items-center gap-2 bg-white text-[#1C1C1C] hover:bg-[#D4AF37] px-10 py-4 rounded-xl font-bold tracking-widest uppercase text-sm transition-colors shadow-lg"
                  >
                    Neste
                    <ChevronRight size={18} />
                  </button>
                ) : (
                  <button 
                    className="flex items-center gap-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] text-[#1C1C1C] hover:opacity-90 px-10 py-4 rounded-xl font-bold tracking-widest uppercase text-sm transition-all shadow-[0_10px_30px_rgba(212,175,55,0.3)] hover:scale-105 w-full justify-center"
                  >
                    <Send size={18} />
                    Send Anmeldelse
                  </button>
                )}
              </div>

            </div>
          </div>

          {/* Right Sidebar - Reward Tracker */}
          <div className="w-[420px] bg-[#111]/80 backdrop-blur-xl border-l border-white/5 relative hidden lg:flex flex-col">
            <div className="absolute inset-0 bg-gradient-to-b from-[#D4AF37]/5 to-transparent pointer-events-none" />
            
            <div className="p-10 flex-1 flex flex-col relative z-10">
              
              <div className="mb-12">
                <h3 className="text-white font-['Playfair_Display'] text-3xl mb-2">Din Bonus</h3>
                <p className="text-stone-400 text-sm">Lås opp gaver mens du deler din opplevelse.</p>
              </div>

              <div className="bg-[#1C1C1C] rounded-2xl p-8 border border-[#D4AF37]/20 shadow-[0_0_30px_rgba(212,175,55,0.05)] mb-12 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-[#D4AF37]/10 blur-3xl rounded-full" />
                <div className="relative z-10 flex items-center justify-between mb-2">
                  <span className="text-sm font-bold uppercase tracking-widest text-stone-500">Opptjent</span>
                  <Trophy size={20} className="text-[#D4AF37]" />
                </div>
                <div className="relative z-10 text-5xl font-['Playfair_Display'] text-[#D4AF37]">
                  {calculateReward()} <span className="text-2xl text-stone-500 font-sans">kr</span>
                </div>
              </div>

              <div className="flex-1 relative pl-6">
                {/* Vertical Line */}
                <div className="absolute left-[39px] top-4 bottom-8 w-[2px] bg-stone-800" />
                
                {/* Progress Fill Line */}
                <div 
                  className="absolute left-[39px] top-4 w-[2px] bg-gradient-to-b from-[#D4AF37] to-[#C9A432] transition-all duration-700 ease-out z-10"
                  style={{ 
                    height: step >= 4 && wantsVgInterview ? '100%' : 
                            step >= 4 && hasVideo ? '66%' : 
                            step >= 2 ? '33%' : '0%' 
                  }}
                />

                <div className="space-y-12 relative z-20">
                  {/* Tier 1 */}
                  <div className={`flex gap-6 items-start transition-all duration-500 ${step >= 2 ? "opacity-100" : "opacity-40"}`}>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-1 transition-colors duration-500 ${step >= 2 ? "bg-[#D4AF37] text-[#1C1C1C] shadow-[0_0_15px_rgba(212,175,55,0.5)]" : "bg-stone-800 text-stone-500"}`}>
                      {step >= 2 ? <CheckCircle size={16} /> : <Lock size={14} />}
                    </div>
                    <div>
                      <h4 className="text-lg font-bold text-white mb-1">100 kr Gavekort</h4>
                      <p className="text-sm text-stone-400 mb-2">Fullfør tekstanmeldelsen</p>
                      <span className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">Låst opp</span>
                    </div>
                  </div>

                  {/* Tier 2 */}
                  <div className={`flex gap-6 items-start transition-all duration-500 ${step >= 4 && hasVideo ? "opacity-100" : "opacity-40"}`}>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-1 transition-colors duration-500 ${step >= 4 && hasVideo ? "bg-[#D4AF37] text-[#1C1C1C] shadow-[0_0_15px_rgba(212,175,55,0.5)]" : "bg-stone-800 text-stone-500"}`}>
                       {step >= 4 && hasVideo ? <CheckCircle size={16} /> : <Lock size={14} />}
                    </div>
                    <div>
                      <h4 className="text-lg font-bold text-white mb-1">500 kr Gavekort</h4>
                      <p className="text-sm text-stone-400 mb-2">Legg til en kort video</p>
                      {step >= 4 && hasVideo && <span className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">Låst opp</span>}
                    </div>
                  </div>

                  {/* Tier 3 */}
                  <div className={`flex gap-6 items-start transition-all duration-500 ${step >= 4 && wantsVgInterview ? "opacity-100" : "opacity-40"}`}>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-1 transition-colors duration-500 ${step >= 4 && wantsVgInterview ? "bg-[#D4AF37] text-[#1C1C1C] shadow-[0_0_15px_rgba(212,175,55,0.5)]" : "bg-stone-800 text-stone-500"}`}>
                      {step >= 4 && wantsVgInterview ? <CheckCircle size={16} /> : <Lock size={14} />}
                    </div>
                    <div>
                      <h4 className="text-lg font-bold text-white mb-1">5000 kr Gavekort</h4>
                      <p className="text-sm text-stone-400 mb-2">Takk ja til VG-intervju</p>
                      {step >= 4 && wantsVgInterview && <span className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">Låst opp</span>}
                    </div>
                  </div>
                </div>
              </div>

              {/* Floating Product Image in Sidebar */}
              <div className="absolute bottom-10 right-0 w-64 h-64 pointer-events-none opacity-30 mix-blend-screen overflow-hidden">
                 <img src="/__mockup/images/bottle.png" className="w-full h-full object-contain translate-x-12 translate-y-12" alt="" />
              </div>

            </div>
          </div>
          
        </div>
      </div>
    </div>
  );
}
