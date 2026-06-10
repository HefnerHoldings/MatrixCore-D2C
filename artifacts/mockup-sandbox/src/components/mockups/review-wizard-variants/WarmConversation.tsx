import React, { useState, useEffect } from "react";
import { Star, Upload, FileVideo, CheckCircle, Camera, PlayCircle, Quote, ThumbsUp, ChevronRight, ChevronLeft, Award } from "lucide-react";

export function WarmConversation() {
  const [step, setStep] = useState(2);
  const [isAnimating, setIsAnimating] = useState(false);

  // Step 1 State
  const [solbrunFarge, setSolbrunFarge] = useState<number>(5);
  const [hudkvalitet, setHudkvalitet] = useState<number>(4);
  const [resultathastighet, setResultathastighet] = useState<string>("2-4 uker");
  const [besteMedRoyalTan, setBesteMedRoyalTan] = useState<string>("Den jevne, fine gløden jeg fikk uten å sole meg, og at magen tålte det så godt.");

  // Step 2 State
  const [overallRating, setOverallRating] = useState<number>(5);
  const [reviewTitle, setReviewTitle] = useState<string>("Fantastisk naturlig glød");
  const [reviewContent, setReviewContent] = useState<string>("Jeg har brukt Ditt Produkt i snart to måneder nå, og resultatet er utrolig. Huden ser sunn og frisk ut, og jeg føler meg så mye mer vel.");
  const [recommend, setRecommend] = useState<boolean | null>(true);

  // Step 3 State
  const [bestillingsprosess, setBestillingsprosess] = useState<number>(5);
  const [abonnementOpplevelse, setAbonnementOpplevelse] = useState<number>(5);
  const [verdiForPengene, setVerdiForPengene] = useState<number>(4);
  const [brukervennlighet, setBrukervennlighet] = useState<number>(5);
  const [ekstraKommentar, setEkstraKommentar] = useState<string>("");

  // Step 4 State
  const [includeVideo, setIncludeVideo] = useState<boolean>(false);
  const [vgInterview, setVgInterview] = useState<boolean>(false);
  const [vgPhone, setVgPhone] = useState<string>("");
  const [vgContactTime, setVgContactTime] = useState<string>("Ettermiddag (16-18)");

  const nextStep = () => {
    setIsAnimating(true);
    setTimeout(() => {
      setStep(Math.min(5, step + 1));
      setIsAnimating(false);
      window.scrollTo(0, 0);
    }, 300);
  };

  const prevStep = () => {
    setIsAnimating(true);
    setTimeout(() => {
      setStep(Math.max(1, step - 1));
      setIsAnimating(false);
      window.scrollTo(0, 0);
    }, 300);
  };

  const StarRating = ({ value, onChange, size = 28 }: { value: number, onChange?: (v: number) => void, size?: number }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex items-center gap-1.5 justify-center">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            onClick={() => onChange?.(star)}
            onMouseEnter={() => onChange && setHover(star)}
            onMouseLeave={() => onChange && setHover(0)}
            className={`transition-all duration-300 ${onChange ? "cursor-pointer hover:scale-110" : "cursor-default"}`}
            disabled={!onChange}
          >
            <Star
              size={size}
              strokeWidth={1.5}
              className={`transition-colors duration-300 ${
                star <= (hover || value) 
                  ? "text-[#D4AF37] fill-[#D4AF37]" 
                  : "text-stone-200"
              }`}
            />
          </button>
        ))}
      </div>
    );
  };

  const ProgressSteps = () => {
    const steps = ["Opplevelse", "Vurdering", "Tjeneste", "Bonus", "Send inn"];
    return (
      <div className="flex flex-col items-center justify-center mb-8 px-4">
        <div className="flex items-center w-full max-w-[280px] justify-between relative">
          <div className="absolute top-1/2 left-0 w-full h-[1px] bg-stone-200 -z-10 -translate-y-1/2"></div>
          <div 
            className="absolute top-1/2 left-0 h-[1px] bg-[#D4AF37] -z-10 -translate-y-1/2 transition-all duration-700 ease-in-out" 
            style={{ width: `${((step - 1) / 4) * 100}%` }}
          ></div>
          
          {[1, 2, 3, 4, 5].map((s) => (
            <div 
              key={s} 
              className={`w-2.5 h-2.5 rounded-full transition-all duration-500 flex items-center justify-center
                ${s === step ? "scale-150 bg-[#D4AF37] shadow-[0_0_10px_rgba(212,175,55,0.5)]" : 
                  s < step ? "bg-[#D4AF37]" : "bg-stone-200"}`}
            />
          ))}
        </div>
        <span className="text-[#D4AF37] text-xs font-['Playfair_Display'] tracking-widest uppercase mt-4 opacity-80">
          Steg {step} av 5
        </span>
      </div>
    );
  };

  const renderStep1 = () => (
    <div className={`space-y-8 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="text-center space-y-3 mb-10">
        <h2 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C]">Hei! Så koselig å se deg her.</h2>
        <p className="text-stone-500 font-light max-w-[280px] mx-auto text-[15px] leading-relaxed">
          Vi vil gjerne høre om din opplevelse med Ditt Produkt. La oss starte med det viktigste — gløden din.
        </p>
      </div>

      <div className="space-y-10 bg-white p-6 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.03)] border border-stone-100">
        <div className="space-y-4 text-center">
          <label className="block text-lg font-['Playfair_Display'] text-[#1C1C1C]">
            Hvor fornøyd er du med den solbrune fargen?
          </label>
          <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={32} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-transparent via-stone-200 to-transparent"></div>

        <div className="space-y-4 text-center">
          <label className="block text-lg font-['Playfair_Display'] text-[#1C1C1C]">
            Merker du forskjell på hudkvaliteten?
          </label>
          <StarRating value={hudkvalitet} onChange={setHudkvalitet} size={32} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-transparent via-stone-200 to-transparent"></div>

        <div className="space-y-4 text-center">
          <label className="block text-lg font-['Playfair_Display'] text-[#1C1C1C]">
            Hvor raskt merket du resultater?
          </label>
          <div className="grid grid-cols-2 gap-3">
            {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map(opt => (
              <button
                key={opt}
                onClick={() => setResultathastighet(opt)}
                className={`py-3 px-4 rounded-xl text-sm transition-all duration-300 ${
                  resultathastighet === opt 
                    ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border" 
                    : "bg-stone-50 border-transparent text-stone-500 border hover:bg-stone-100"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        <div className="h-px w-full bg-gradient-to-r from-transparent via-stone-200 to-transparent"></div>

        <div className="space-y-4">
          <label className="block text-lg font-['Playfair_Display'] text-[#1C1C1C] text-center">
            Hva var det BESTE med Ditt Produkt for deg?
          </label>
          <textarea 
            value={besteMedRoyalTan}
            onChange={(e) => setBesteMedRoyalTan(e.target.value)}
            className="w-full bg-stone-50/50 border border-stone-200 rounded-xl p-4 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all resize-none font-light"
            rows={3}
            placeholder="Fortell gjerne om din favoritt-ting..."
          />
        </div>
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className={`space-y-8 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="text-center space-y-3 mb-8">
        <h2 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C]">Tusen takk for at du deler.</h2>
        <p className="text-stone-500 font-light max-w-[280px] mx-auto text-[15px] leading-relaxed">
          Hvordan vil du oppsummere din helhetlige opplevelse?
        </p>
      </div>

      <div className="space-y-8 bg-white p-6 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.03)] border border-stone-100 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-[#D4AF37]/10 to-transparent rounded-bl-full -z-10"></div>
        
        <div className="space-y-4 text-center">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Totalvurdering
          </label>
          <StarRating value={overallRating} onChange={setOverallRating} size={40} />
        </div>

        <div className="space-y-4">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Tittel på anmeldelsen
          </label>
          <input 
            type="text"
            value={reviewTitle}
            onChange={(e) => setReviewTitle(e.target.value)}
            className="w-full bg-transparent border-b border-stone-200 py-2 text-[#1C1C1C] text-lg font-['Playfair_Display'] focus:outline-none focus:border-[#D4AF37] transition-all placeholder-stone-300"
            placeholder="Kort og presist..."
          />
        </div>

        <div className="space-y-4">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Din erfaring
          </label>
          <textarea 
            value={reviewContent}
            onChange={(e) => setReviewContent(e.target.value)}
            className="w-full bg-stone-50/50 border border-stone-200 rounded-xl p-4 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] transition-all resize-none font-light leading-relaxed min-h-[120px]"
            placeholder="Del gjerne mer om hvordan huden din føles, fargen du oppnådde, eller om noen har bemerket gløden din..."
          />
        </div>

        <div className="space-y-4 text-center">
          <label className="block text-[#1C1C1C] text-lg font-['Playfair_Display']">
            Ville du anbefalt Ditt Produkt til en venn?
          </label>
          <div className="flex items-center justify-center gap-4 pt-2">
            <button 
              onClick={() => setRecommend(true)}
              className={`px-8 py-2.5 rounded-full text-sm font-medium transition-all duration-300 ${
                recommend === true 
                  ? "bg-[#1C1C1C] text-[#D4AF37] shadow-lg" 
                  : "bg-stone-50 text-stone-400 border border-stone-200 hover:bg-stone-100"
              }`}
            >
              Ja, absolutt
            </button>
            <button 
              onClick={() => setRecommend(false)}
              className={`px-8 py-2.5 rounded-full text-sm font-medium transition-all duration-300 ${
                recommend === false 
                  ? "bg-stone-200 text-stone-600 shadow-inner" 
                  : "bg-stone-50 text-stone-400 border border-stone-200 hover:bg-stone-100"
              }`}
            >
              Nei, kanskje ikke
            </button>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-stone-100">
          <label className="block text-stone-500 text-sm tracking-widest uppercase text-center">
            Bilder (Valgfritt)
          </label>
          <div className="border border-dashed border-stone-300 rounded-xl p-6 text-center hover:border-[#D4AF37]/50 transition-colors bg-stone-50/30 cursor-pointer group">
            <Camera className="mx-auto text-stone-300 mb-3 group-hover:text-[#D4AF37] transition-colors" size={28} strokeWidth={1.5} />
            <p className="text-stone-500 text-sm font-light">Legg til bilder for å vise gløden din</p>
            <p className="text-stone-400 text-xs mt-1">(Maks 5 bilder)</p>
          </div>
        </div>
      </div>
    </div>
  );

  const renderStep3 = () => (
    <div className={`space-y-8 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="text-center space-y-3 mb-8">
        <h2 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C]">Bak kulissene.</h2>
        <p className="text-stone-500 font-light max-w-[280px] mx-auto text-[15px] leading-relaxed">
          Vi streber etter å gi deg den beste servicen. Hvordan opplever du det praktiske?
        </p>
      </div>

      <div className="space-y-8 bg-white p-6 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.03)] border border-stone-100">
        <div className="space-y-4 text-center">
          <label className="block text-[#1C1C1C] text-lg font-['Playfair_Display']">
            Hvordan opplevde du bestillingsprosessen?
          </label>
          <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} size={28} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-transparent via-stone-200 to-transparent"></div>

        <div className="space-y-4 text-center">
          <label className="block text-[#1C1C1C] text-lg font-['Playfair_Display']">
            Hvordan er din opplevelse med abonnementet?
          </label>
          <StarRating value={abonnementOpplevelse} onChange={setAbonnementOpplevelse} size={28} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-transparent via-stone-200 to-transparent"></div>

        <div className="space-y-4 text-center">
          <label className="block text-[#1C1C1C] text-lg font-['Playfair_Display']">
            Føler du at du får verdi for pengene?
          </label>
          <StarRating value={verdiForPengene} onChange={setVerdiForPengene} size={28} />
        </div>
        
        <div className="h-px w-full bg-gradient-to-r from-transparent via-stone-200 to-transparent"></div>

        <div className="space-y-4 text-center">
          <label className="block text-[#1C1C1C] text-lg font-['Playfair_Display']">
            Er tablettene enkle å ta?
          </label>
          <StarRating value={brukervennlighet} onChange={setBrukervennlighet} size={28} />
        </div>

        <div className="space-y-4 pt-4 border-t border-stone-100">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Noe annet du vil nevne? (Valgfritt)
          </label>
          <textarea 
            value={ekstraKommentar}
            onChange={(e) => setEkstraKommentar(e.target.value)}
            className="w-full bg-stone-50/50 border border-stone-200 rounded-xl p-4 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] transition-all resize-none font-light"
            rows={2}
            placeholder="Dine tanker..."
          />
        </div>
      </div>
    </div>
  );

  const renderStep4 = () => (
    <div className={`space-y-8 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="text-center space-y-3 mb-6">
        <h2 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C]">Vil du fortelle mer?</h2>
        <p className="text-stone-500 font-light max-w-[280px] mx-auto text-[15px] leading-relaxed">
          Autentiske erfaringer er det kjæreste vi har. Del din historie og la oss gi noe tilbake.
        </p>
      </div>

      <div className="space-y-4">
        <div className="bg-[#1C1C1C] text-white p-6 rounded-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-40 h-40 bg-gradient-to-bl from-[#D4AF37]/20 to-transparent rounded-bl-full"></div>
          
          <div className="flex items-start gap-4 relative z-10">
            <div className="w-10 h-10 rounded-full bg-[#D4AF37]/20 flex items-center justify-center flex-shrink-0 mt-1">
              <FileVideo className="text-[#D4AF37]" size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h3 className="font-['Playfair_Display'] text-xl">Videoanmeldelse</h3>
              </div>
              <p className="text-stone-300 text-sm font-light leading-relaxed mb-4">
                Spill inn en kort video hvor du forteller om din opplevelse med Ditt Produkt, og motta et <span className="text-[#D4AF37] font-medium">gavekort på 500 kr</span> hos Ditt Selskap & Virena.
              </p>
              
              {!includeVideo ? (
                <button 
                  onClick={() => setIncludeVideo(true)}
                  className="px-5 py-2 rounded-full border border-[#D4AF37] text-[#D4AF37] text-sm hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-colors"
                >
                  Legg til video (+500 kr)
                </button>
              ) : (
                <div className="space-y-4 bg-stone-900/50 rounded-xl p-4 border border-stone-800">
                  <div className="flex items-center justify-between">
                    <span className="text-[#D4AF37] text-sm font-medium flex items-center gap-1.5">
                      <CheckCircle size={14} /> Video valgt
                    </span>
                    <button onClick={() => setIncludeVideo(false)} className="text-stone-500 text-xs hover:text-white">Fjern</button>
                  </div>
                  
                  <div className="border border-dashed border-stone-600 rounded-xl p-6 text-center hover:border-[#D4AF37]/50 transition-colors bg-black/20 cursor-pointer">
                    <PlayCircle className="mx-auto text-stone-400 mb-2" size={28} strokeWidth={1.5} />
                    <p className="text-stone-300 text-sm">Last opp din video</p>
                    <p className="text-stone-500 text-xs mt-1">MP4, 30-120 sekunder. Maks 200 MB.</p>
                  </div>
                  
                  <div className="bg-[#D4AF37]/10 rounded-lg p-3 border border-[#D4AF37]/20">
                    <p className="text-stone-300 text-xs leading-relaxed font-light">
                      <strong className="text-[#D4AF37] font-normal">Tips:</strong> Vis ansiktet ditt, snakk tydelig og vær ærlig. Videoen vurderes av AI for å sikre en saklig anmeldelse.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-stone-100 shadow-[0_4px_20px_rgba(0,0,0,0.02)]">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-full bg-stone-50 flex items-center justify-center flex-shrink-0 mt-1 border border-stone-100">
              <Award className="text-stone-600" size={20} />
            </div>
            <div>
              <h3 className="font-['Playfair_Display'] text-xl text-[#1C1C1C] mb-1">Vil du i VG?</h3>
              <p className="text-stone-500 text-sm font-light leading-relaxed mb-4">
                Kunne du tenke deg å delta i en redaksjonell artikkel med VG om din opplevelse? Som takk tilbyr vi et <span className="text-[#D4AF37] font-medium">gavekort på 5000 kr</span> eller et årsforbruk.
              </p>
              
              <div className="flex items-center gap-3 mb-4">
                <button 
                  onClick={() => setVgInterview(true)}
                  className={`flex-1 py-2 rounded-full text-sm transition-all ${
                    vgInterview 
                      ? "bg-[#1C1C1C] text-[#D4AF37]" 
                      : "bg-stone-50 text-stone-500 border border-stone-200"
                  }`}
                >
                  Ja, gjerne
                </button>
                <button 
                  onClick={() => setVgInterview(false)}
                  className={`flex-1 py-2 rounded-full text-sm transition-all ${
                    !vgInterview 
                      ? "bg-stone-200 text-stone-600" 
                      : "bg-stone-50 text-stone-500 border border-stone-200"
                  }`}
                >
                  Nei takk
                </button>
              </div>

              {vgInterview && (
                <div className="space-y-4 pt-2 border-t border-stone-100 animate-in fade-in slide-in-from-top-2">
                  <div>
                    <label className="block text-stone-500 text-xs tracking-widest uppercase mb-2">
                      Telefonnummer
                    </label>
                    <input 
                      type="tel"
                      value={vgPhone}
                      onChange={(e) => setVgPhone(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] transition-all"
                      placeholder="F.eks. 987 65 432"
                    />
                  </div>
                  <div>
                    <label className="block text-stone-500 text-xs tracking-widest uppercase mb-2">
                      Når passer det best å bli kontaktet?
                    </label>
                    <select 
                      value={vgContactTime}
                      onChange={(e) => setVgContactTime(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] transition-all appearance-none"
                    >
                      <option>Formiddag (09-12)</option>
                      <option>Ettermiddag (12-16)</option>
                      <option>Kveld (16-20)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderStep5 = () => (
    <div className={`space-y-8 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="text-center space-y-3 mb-6">
        <h2 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C]">Klar for å dele?</h2>
        <p className="text-stone-500 font-light max-w-[280px] mx-auto text-[15px] leading-relaxed">
          Se over din anmeldelse før du sender den inn.
        </p>
      </div>

      <div className="bg-white p-8 rounded-2xl border border-[#D4AF37]/30 shadow-[0_10px_40px_rgba(212,175,55,0.08)] relative">
        <Quote className="absolute top-6 right-6 text-[#D4AF37]/10" size={60} />
        
        <div className="relative z-10 space-y-6">
          <div className="flex justify-center">
            <StarRating value={overallRating} size={24} />
          </div>
          
          <div className="text-center space-y-2">
            <h3 className="font-['Playfair_Display'] text-xl text-[#1C1C1C] font-semibold">{reviewTitle}</h3>
            <p className="text-stone-600 font-light leading-relaxed italic">"{reviewContent}"</p>
          </div>
          
          <div className="flex items-center justify-center gap-2 pt-4">
            {recommend ? (
              <span className="flex items-center gap-1.5 text-xs font-medium text-[#1C1C1C] bg-[#D4AF37]/10 px-3 py-1 rounded-full">
                <ThumbsUp size={12} className="text-[#D4AF37]" /> Anbefaler produktet
              </span>
            ) : null}
            {includeVideo && (
              <span className="flex items-center gap-1.5 text-xs font-medium text-white bg-[#1C1C1C] px-3 py-1 rounded-full">
                <FileVideo size={12} className="text-[#D4AF37]" /> Inkluderer video
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="bg-stone-50 p-6 rounded-2xl border border-stone-100 text-center space-y-4">
        <p className="text-stone-500 text-sm">Din belønning for å dele:</p>
        <div className="inline-flex flex-col items-center justify-center">
          <span className="font-['Playfair_Display'] text-4xl text-[#1C1C1C]">
            {includeVideo ? "500" : "100"} kr
          </span>
          <span className="text-xs uppercase tracking-widest text-[#D4AF37] font-medium mt-1">
            Gavekort
          </span>
        </div>
        <p className="text-xs text-stone-400 font-light px-4">
          Kan brukes hos Ditt Selskap og Virena. Alle anmeldelser vurderes av AI for en upartisk gjennomgang.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1C1C] font-sans pb-24 w-[420px] mx-auto overflow-hidden shadow-2xl relative">
      {/* Soft gradient background elements */}
      <div className="absolute top-0 left-0 w-full h-[300px] bg-gradient-to-b from-[#E5C76B]/10 to-transparent -z-10 pointer-events-none"></div>
      <div className="absolute top-40 -right-20 w-64 h-64 bg-[#D4AF37]/5 rounded-full blur-3xl -z-10 pointer-events-none"></div>
      
      <div className="px-6 pt-12 pb-6 flex items-center justify-center">
        <span className="text-xl font-['Playfair_Display']">
          <span className="text-[#D4AF37]">ROYAL</span>{" "}
          <span className="text-[#1C1C1C]">TAN</span>
        </span>
      </div>

      <ProgressSteps />

      <main className="px-5">
        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
        {step === 4 && renderStep4()}
        {step === 5 && renderStep5()}
      </main>

      {/* Navigation Footer */}
      <div className="fixed bottom-0 w-[420px] bg-white/80 backdrop-blur-md border-t border-stone-100 p-4 z-50">
        <div className="flex gap-3">
          {step > 1 && (
            <button 
              onClick={prevStep}
              className="flex items-center justify-center w-14 h-14 rounded-full border border-stone-200 text-stone-500 hover:bg-stone-50 transition-colors flex-shrink-0"
            >
              <ChevronLeft size={20} strokeWidth={1.5} />
            </button>
          )}
          
          {step < 5 ? (
            <button 
              onClick={nextStep}
              className="flex-1 flex items-center justify-center gap-2 h-14 rounded-full bg-[#1C1C1C] text-[#D4AF37] font-medium hover:bg-black transition-colors"
            >
              Neste steg <ChevronRight size={18} strokeWidth={1.5} />
            </button>
          ) : (
            <button 
              className="flex-1 flex items-center justify-center gap-2 h-14 rounded-full bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] font-semibold hover:opacity-90 transition-opacity shadow-[0_4px_14px_rgba(212,175,55,0.4)]"
            >
              Send anmeldelse
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
