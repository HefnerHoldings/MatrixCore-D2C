import React, { useState, useEffect } from "react";
import { Star, Upload, FileVideo, CheckCircle, Camera, PlayCircle, Quote, ThumbsUp, ChevronRight, ChevronLeft, Award, Gift, Video, Mic } from "lucide-react";

export function WarmConversationDesktop() {
  const [step, setStep] = useState(1);
  const [isAnimating, setIsAnimating] = useState(false);

  // Step 1 State
  const [solbrunFarge, setSolbrunFarge] = useState<number>(5);
  const [hudHaarNegler, setHudHaarNegler] = useState<number>(4);
  const [merketForskjell, setMerketForskjell] = useState<string[]>(["Dypere, naturlig brunfarge", "Sterkere negler"]);
  const [resultathastighet, setResultathastighet] = useState<string>("2-4 uker");
  const [besteMedRoyalTan, setBesteMedRoyalTan] = useState<string>("Den jevne, fine gløden jeg fikk uten å sole meg, og at neglene mine ble så mye sterkere.");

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
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 300);
  };

  const prevStep = () => {
    setIsAnimating(true);
    setTimeout(() => {
      setStep(Math.max(1, step - 1));
      setIsAnimating(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 300);
  };

  const images = [
    "/__mockup/images/summer-poolside-luxury.png", // Step 1 - Opplevelse
    "/__mockup/images/golden-skin-closeup.png",    // Step 2 - Tjeneste
    "/__mockup/images/review-hero-sunbathing.png", // Step 3 - Vurdering
    "/__mockup/images/summer-poolside-luxury.png", // Step 4 - Bonus
    "/__mockup/images/rt-bottle-box.png"           // Step 5 - Oppsummering
  ];

  const StarRating = ({ value, onChange, size = 28 }: { value: number, onChange?: (v: number) => void, size?: number }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex items-center gap-1.5">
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

  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const stepLabels = ["Opplevelse", "Tjeneste", "Vurdering", "Bonus", "Takk"];

  const ProgressHeader = () => (
    <div className="w-full flex items-center justify-between mb-12">
      <div className="flex items-center space-x-2">
        {stepLabels.map((label, i) => {
          const s = i + 1;
          const isCompleted = s < step;
          const isCurrent = s === step;
          return (
            <React.Fragment key={s}>
              <div className="flex flex-col items-center">
                <div 
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm transition-all duration-500 ${
                    isCurrent ? "bg-[#1C1C1C] text-[#D4AF37] shadow-lg scale-110" :
                    isCompleted ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-400"
                  }`}
                >
                  {isCompleted ? <CheckCircle size={16} className="text-white" /> : s}
                </div>
                <span className={`text-[10px] uppercase tracking-wider mt-2 transition-all duration-300 ${
                  isCurrent ? "text-[#1C1C1C] font-medium" : "text-stone-400"
                }`}>
                  {label}
                </span>
              </div>
              {s < 5 && (
                <div className={`w-12 h-[1px] mb-6 transition-all duration-500 ${
                  isCompleted ? "bg-[#D4AF37]" : "bg-stone-200"
                }`} />
              )}
            </React.Fragment>
          );
        })}
      </div>
      <div className="text-sm font-['Playfair_Display'] text-stone-500 italic">
        Steg {step} av 5
      </div>
    </div>
  );

  const renderStep1 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Hei! Så koselig å se deg her.</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-xl">
          Vi vil gjerne høre om din opplevelse med Ditt Produkt. Alle tilbakemeldinger setter vi stor pris på — og som takk gir vi deg noe tilbake.
        </p>
      </div>

      <div className="bg-gradient-to-br from-[#1C1C1C] to-[#2a2a2a] p-8 rounded-2xl text-white relative overflow-hidden">
        <div className="absolute top-0 right-0 w-40 h-40 bg-gradient-to-bl from-[#D4AF37]/15 to-transparent rounded-bl-full pointer-events-none"></div>
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-6">
            <Gift className="text-[#D4AF37]" size={22} />
            <h3 className="font-['Playfair_Display'] text-xl text-[#D4AF37]">Vår takk til deg</h3>
          </div>
          <div className="space-y-4">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Camera className="text-[#D4AF37]" size={18} />
              </div>
              <div>
                <p className="text-white font-medium">Fyll ut skjema med tekst + bilder</p>
                <p className="text-stone-400 text-sm">Gavekort på <span className="text-[#D4AF37] font-semibold">100 kr</span></p>
              </div>
            </div>
            <div className="h-px bg-stone-700/50"></div>
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Video className="text-[#D4AF37]" size={18} />
              </div>
              <div>
                <p className="text-white font-medium">Videoanmeldelse</p>
                <p className="text-stone-400 text-sm">Gavekort på <span className="text-[#D4AF37] font-semibold">500 kr</span></p>
              </div>
            </div>
            <div className="h-px bg-stone-700/50"></div>
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Mic className="text-[#D4AF37]" size={18} />
              </div>
              <div>
                <p className="text-white font-medium">Stille til intervju</p>
                <p className="text-stone-400 text-sm">Velg mellom <span className="text-[#D4AF37] font-semibold">1 år gratis</span> Ditt Selskap/Virena-produkt eller gavekort på <span className="text-[#D4AF37] font-semibold">5 000 kr</span></p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-12">
        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">
            Hvor fornøyd er du med den naturlige brunfargen?
          </label>
          <p className="text-stone-400 text-sm font-light">Betakaroten og black carrot gir en dyp, naturlig glød</p>
          <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={36} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent"></div>

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">
            Merker du forskjell på hud, hår og negler?
          </label>
          <p className="text-stone-400 text-sm font-light">Kollagen, biotin, sink og kobber styrker hud, hår og negler</p>
          <StarRating value={hudHaarNegler} onChange={setHudHaarNegler} size={36} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent"></div>

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">
            Hvilke forbedringer har du merket?
          </label>
          <p className="text-stone-400 text-sm font-light">Velg alle som passer</p>
          <div className="grid grid-cols-2 gap-3">
            {[
              "Dypere, naturlig brunfarge",
              "Friskere og mer glødende hud",
              "Sterkere negler",
              "Tykkere og sunnere hår",
              "Færre fine linjer/rynker",
              "Jevnere hudtone",
              "Mer smidig hud",
              "Bedre pigmentering"
            ].map(opt => (
              <button
                key={opt}
                data-testid={`checkbox-improvement-${opt}`}
                onClick={() => setMerketForskjell(prev => 
                  prev.includes(opt) ? prev.filter(v => v !== opt) : [...prev, opt]
                )}
                className={`py-3 px-4 rounded-xl text-sm text-left transition-all duration-300 ${
                  merketForskjell.includes(opt) 
                    ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border-2 font-medium" 
                    : "bg-white border-stone-200 text-stone-500 border hover:border-[#D4AF37] hover:bg-stone-50"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent"></div>

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">
            Hvor raskt merket du resultater?
          </label>
          <div className="grid grid-cols-4 gap-4">
            {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map(opt => (
              <button
                key={opt}
                data-testid={`button-speed-${opt}`}
                onClick={() => setResultathastighet(opt)}
                className={`py-4 px-6 rounded-xl text-sm transition-all duration-300 whitespace-nowrap ${
                  resultathastighet === opt 
                    ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border-2 font-medium" 
                    : "bg-white border-stone-200 text-stone-500 border hover:border-[#D4AF37] hover:bg-stone-50"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent"></div>

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">
            Hva var det BESTE med Ditt Produkt for deg?
          </label>
          <textarea 
            data-testid="textarea-best-thing"
            value={besteMedRoyalTan}
            onChange={(e) => setBesteMedRoyalTan(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl p-6 text-[#1C1C1C] text-lg focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all resize-none font-light shadow-sm"
            rows={4}
            placeholder="F.eks. gløden i huden, sterkere negler, dypere farge..."
          />
        </div>
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Nå til selve produktet.</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-xl">
          Takk for tilbakemeldingen om tjenesten! Nå handler det kun om Ditt Produkt — hvordan liker du produktet? Denne anmeldelsen kan bli delt med andre.
        </p>
      </div>

      <div className="bg-white p-10 rounded-3xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] border border-stone-100 space-y-10">
        
        <div className="space-y-4">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Totalvurdering
          </label>
          <StarRating value={overallRating} onChange={setOverallRating} size={48} />
        </div>

        <div className="space-y-4">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Tittel på anmeldelsen
          </label>
          <input 
            type="text"
            value={reviewTitle}
            onChange={(e) => setReviewTitle(e.target.value)}
            className="w-full bg-transparent border-b-2 border-stone-200 py-3 text-[#1C1C1C] text-2xl font-['Playfair_Display'] focus:outline-none focus:border-[#D4AF37] transition-all placeholder-stone-300"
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
            className="w-full bg-stone-50/50 border border-stone-200 rounded-xl p-6 text-[#1C1C1C] text-lg focus:outline-none focus:border-[#D4AF37] transition-all resize-none font-light leading-relaxed min-h-[160px]"
            placeholder="Del gjerne mer om hvordan huden din føles, fargen du oppnådde, eller om noen har bemerket gløden din..."
          />
        </div>

        <div className="grid grid-cols-2 gap-10">
          <div className="space-y-4">
            <label className="block text-[#1C1C1C] text-xl font-['Playfair_Display']">
              Ville du anbefalt Ditt Produkt til en venn?
            </label>
            <div className="flex gap-4 pt-2">
              <button 
                onClick={() => setRecommend(true)}
                className={`flex-1 py-4 rounded-xl text-sm font-medium transition-all duration-300 ${
                  recommend === true 
                    ? "bg-[#1C1C1C] text-[#D4AF37] shadow-lg" 
                    : "bg-white text-stone-500 border border-stone-200 hover:border-stone-300"
                }`}
              >
                Ja, absolutt
              </button>
              <button 
                onClick={() => setRecommend(false)}
                className={`flex-1 py-4 rounded-xl text-sm font-medium transition-all duration-300 ${
                  recommend === false 
                    ? "bg-stone-200 text-stone-600 shadow-inner" 
                    : "bg-white text-stone-500 border border-stone-200 hover:border-stone-300"
                }`}
              >
                Nei, kanskje ikke
              </button>
            </div>
          </div>

          <div className="space-y-4 border-l border-stone-100 pl-10">
            <label className="block text-stone-500 text-sm tracking-widest uppercase">
              Bilder (Valgfritt)
            </label>
            <div className="border-2 border-dashed border-stone-300 rounded-xl p-8 text-center hover:border-[#D4AF37] transition-colors bg-stone-50/30 cursor-pointer group flex flex-col items-center justify-center h-[120px]">
              <Camera className="text-stone-300 mb-3 group-hover:text-[#D4AF37] transition-colors" size={32} strokeWidth={1.5} />
              <p className="text-stone-600 text-sm">Dra & slipp bilder her</p>
              <p className="text-stone-400 text-xs mt-1">Maks 5 bilder (JPG, PNG, WebP)</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderStep3 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Hvordan opplever du tjenesten?</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-xl">
          Vi vet at abonnement krever tillit. Vær helt ærlig — din tilbakemelding om det praktiske hjelper oss å bli bedre.
        </p>
      </div>

      <div className="space-y-10 bg-white p-10 rounded-3xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] border border-stone-100">
        <div className="grid grid-cols-2 gap-12">
          <div className="space-y-10">
            <div className="space-y-4">
              <label className="block text-[#1C1C1C] text-xl font-['Playfair_Display']">
                Hvordan opplevde du bestillingsprosessen?
              </label>
              <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} size={32} />
            </div>

            <div className="h-px w-full bg-stone-100"></div>

            <div className="space-y-4">
              <label className="block text-[#1C1C1C] text-xl font-['Playfair_Display']">
                Hvordan er din opplevelse med abonnementet?
              </label>
              <StarRating value={abonnementOpplevelse} onChange={setAbonnementOpplevelse} size={32} />
            </div>
          </div>

          <div className="space-y-10">
            <div className="space-y-4">
              <label className="block text-[#1C1C1C] text-xl font-['Playfair_Display']">
                Føler du at du får verdi for pengene?
              </label>
              <StarRating value={verdiForPengene} onChange={setVerdiForPengene} size={32} />
            </div>
            
            <div className="h-px w-full bg-stone-100"></div>

            <div className="space-y-4">
              <label className="block text-[#1C1C1C] text-xl font-['Playfair_Display']">
                Er tablettene enkle å ta?
              </label>
              <StarRating value={brukervennlighet} onChange={setBrukervennlighet} size={32} />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-6 border-t border-stone-100">
          <label className="block text-stone-500 text-sm tracking-widest uppercase">
            Noe annet du vil nevne? (Valgfritt)
          </label>
          <textarea 
            value={ekstraKommentar}
            onChange={(e) => setEkstraKommentar(e.target.value)}
            className="w-full bg-stone-50/50 border border-stone-200 rounded-xl p-6 text-[#1C1C1C] text-lg focus:outline-none focus:border-[#D4AF37] transition-all resize-none font-light shadow-sm"
            rows={3}
            placeholder="Dine tanker om kundeservice, levering..."
          />
        </div>
      </div>
    </div>
  );

  const renderStep4 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <div className="flex items-center gap-3 mb-2">
          <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-2 rounded-full text-sm font-medium flex items-center gap-2">
            <CheckCircle size={16} /> Anmeldelsen din er registrert — tusen takk!
          </div>
        </div>
        <h2 className="text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Vil du tjene enda mer?</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-xl">
          Du har allerede sikret deg 100 kr i gavekort. Her kan du legge til video eller melde interesse for intervju — du kan når som helst komme tilbake til denne siden via lenken i e-posten din.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-8">
        <div className="bg-[#1C1C1C] text-white p-10 rounded-3xl relative overflow-hidden flex flex-col h-full">
          <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-[#D4AF37]/20 to-transparent rounded-bl-full pointer-events-none"></div>
          
          <div className="flex items-start gap-6 relative z-10 flex-1 flex-col">
            <div className="flex items-center gap-4 w-full border-b border-stone-800 pb-6">
              <div className="w-14 h-14 rounded-full bg-[#D4AF37]/20 flex items-center justify-center flex-shrink-0">
                <FileVideo className="text-[#D4AF37]" size={28} />
              </div>
              <div>
                <h3 className="font-['Playfair_Display'] text-2xl">Videoanmeldelse</h3>
                <p className="text-[#D4AF37] font-medium">+500 kr gavekort</p>
              </div>
            </div>
            
            <p className="text-stone-300 font-light leading-relaxed text-lg mt-2">
              Spill inn en kort video (30-120 sek) hvor du forteller om din opplevelse med Ditt Produkt. Du får gavekortet som kan brukes hos Ditt Selskap & Virena.
            </p>
            
            <div className="mt-auto pt-8 w-full">
              {!includeVideo ? (
                <button 
                  onClick={() => setIncludeVideo(true)}
                  className="w-full py-4 rounded-xl border border-[#D4AF37] text-[#D4AF37] text-lg font-medium hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-colors"
                >
                  Legg til video for 500 kr
                </button>
              ) : (
                <div className="space-y-6 bg-stone-900/50 rounded-2xl p-6 border border-stone-800">
                  <div className="flex items-center justify-between">
                    <span className="text-[#D4AF37] text-sm font-medium flex items-center gap-2">
                      <CheckCircle size={18} /> Video valgt
                    </span>
                    <button onClick={() => setIncludeVideo(false)} className="text-stone-500 hover:text-white transition-colors">Fjern</button>
                  </div>
                  
                  <div className="border border-dashed border-stone-600 rounded-xl p-8 text-center hover:border-[#D4AF37] transition-colors bg-black/20 cursor-pointer">
                    <PlayCircle className="mx-auto text-stone-400 mb-3" size={36} strokeWidth={1.5} />
                    <p className="text-stone-300 font-medium">Last opp MP4-video</p>
                    <p className="text-stone-500 text-sm mt-1">Maks 200 MB. Vurderes av AI.</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white p-10 rounded-3xl border border-stone-200 shadow-[0_8px_30px_rgba(0,0,0,0.04)] flex flex-col h-full">
          <div className="flex items-start gap-6 flex-1 flex-col">
            <div className="flex items-center gap-4 w-full border-b border-stone-100 pb-6">
              <div className="w-14 h-14 rounded-full bg-stone-50 flex items-center justify-center flex-shrink-0 border border-stone-100">
                <Award className="text-stone-600" size={28} />
              </div>
              <div>
                <h3 className="font-['Playfair_Display'] text-2xl text-[#1C1C1C]">Intervju med VG?</h3>
                <p className="text-stone-500 font-medium">+5000 kr ELLER årsforbruk</p>
              </div>
            </div>
            
            <p className="text-stone-600 font-light leading-relaxed text-lg mt-2">
              Kunne du tenke deg å delta i en redaksjonell artikkel med VG om din opplevelse? En sjelden sjanse til å dele din historie.
            </p>
            
            <div className="mt-auto pt-8 w-full space-y-6">
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setVgInterview(true)}
                  className={`flex-1 py-4 rounded-xl text-lg font-medium transition-all ${
                    vgInterview 
                      ? "bg-[#1C1C1C] text-[#D4AF37] shadow-lg" 
                      : "bg-stone-50 text-stone-500 border border-stone-200 hover:border-stone-300"
                  }`}
                >
                  Ja, gjerne
                </button>
                <button 
                  onClick={() => setVgInterview(false)}
                  className={`flex-1 py-4 rounded-xl text-lg font-medium transition-all ${
                    !vgInterview 
                      ? "bg-stone-200 text-stone-600" 
                      : "bg-stone-50 text-stone-500 border border-stone-200 hover:border-stone-300"
                  }`}
                >
                  Nei takk
                </button>
              </div>

              {vgInterview && (
                <div className="space-y-6 pt-6 border-t border-stone-100 animate-in fade-in slide-in-from-top-4">
                  <div className="grid grid-cols-2 gap-6">
                    <div>
                      <label className="block text-stone-500 text-xs tracking-widest uppercase mb-2">
                        Telefonnummer
                      </label>
                      <input 
                        type="tel"
                        value={vgPhone}
                        onChange={(e) => setVgPhone(e.target.value)}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-3 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] transition-all"
                        placeholder="F.eks. 987 65 432"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-500 text-xs tracking-widest uppercase mb-2">
                        Når passer det best?
                      </label>
                      <select 
                        value={vgContactTime}
                        onChange={(e) => setVgContactTime(e.target.value)}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-3 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] transition-all appearance-none"
                      >
                        <option>Formiddag (09-12)</option>
                        <option>Ettermiddag (12-16)</option>
                        <option>Kveld (16-20)</option>
                      </select>
                    </div>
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
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Tusen takk, du er fantastisk!</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-xl">
          Anmeldelsen din er lagret og gavekortet ditt er på vei til e-posten din. Her er en oppsummering av det du delte.
        </p>
      </div>

      <div className="bg-white p-12 rounded-3xl border border-[#D4AF37]/30 shadow-[0_10px_50px_rgba(212,175,55,0.08)] relative">
        <Quote className="absolute top-10 right-10 text-[#D4AF37]/10" size={100} />
        
        <div className="relative z-10 space-y-10">
          <div className="flex items-center gap-6 border-b border-stone-100 pb-8">
            <StarRating value={overallRating} size={32} />
            <div className="flex flex-col">
              <span className="text-[#1C1C1C] font-['Playfair_Display'] text-2xl">{reviewTitle}</span>
              <span className="text-stone-400 text-sm">Din vurdering</span>
            </div>
          </div>
          
          <div className="pl-4 border-l-2 border-[#D4AF37]">
            <p className="text-stone-600 text-xl font-light leading-relaxed italic">"{reviewContent}"</p>
          </div>
          
          <div className="bg-stone-50 p-6 rounded-2xl">
            <div className="space-y-2">
              <p className="text-stone-400 text-xs uppercase tracking-wider">Din produktopplevelse</p>
              <div className="grid grid-cols-3 gap-3">
                <div className="flex justify-between items-center bg-white px-4 py-2 rounded-lg border border-stone-100">
                  <span className="text-sm">Brunfarge:</span>
                  <span className="font-medium">{solbrunFarge}/5</span>
                </div>
                <div className="flex justify-between items-center bg-white px-4 py-2 rounded-lg border border-stone-100">
                  <span className="text-sm">Hud/hår/negler:</span>
                  <span className="font-medium">{hudHaarNegler}/5</span>
                </div>
                <div className="flex justify-between items-center bg-white px-4 py-2 rounded-lg border border-stone-100">
                  <span className="text-sm">Resultater:</span>
                  <span className="font-medium text-xs">{resultathastighet}</span>
                </div>
              </div>
              {merketForskjell.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {merketForskjell.map(f => (
                    <span key={f} className="text-xs bg-[#D4AF37]/10 text-[#1C1C1C] px-3 py-1 rounded-full border border-[#D4AF37]/20">{f}</span>
                  ))}
                </div>
              )}
            </div>
          </div>
          
          <div className="flex items-center gap-4 flex-wrap">
            {recommend && (
              <span className="flex items-center gap-2 text-sm font-medium text-[#1C1C1C] bg-[#D4AF37]/10 px-4 py-2 rounded-full border border-[#D4AF37]/20">
                <ThumbsUp size={16} className="text-[#D4AF37]" /> Anbefaler produktet
              </span>
            )}
            {includeVideo && (
              <span className="flex items-center gap-2 text-sm font-medium text-white bg-[#1C1C1C] px-4 py-2 rounded-full shadow-md">
                <FileVideo size={16} className="text-[#D4AF37]" /> +500 kr gavekort for video
              </span>
            )}
            {vgInterview && (
              <span className="flex items-center gap-2 text-sm font-medium text-[#1C1C1C] bg-stone-100 px-4 py-2 rounded-full border border-stone-200">
                <Award size={16} className="text-stone-600" /> Aktuell for VG-intervju
              </span>
            )}
            <span className="flex items-center gap-2 text-sm font-medium text-[#1C1C1C] bg-stone-100 px-4 py-2 rounded-full border border-stone-200">
                <Award size={16} className="text-stone-600" /> +100 kr for tekst
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-50 flex font-sans w-full max-w-[1280px] mx-auto overflow-hidden shadow-2xl">
      {/* Left Panel: Image */}
      <div className="w-[45%] relative hidden md:block">
        {images.map((src, index) => (
          <div
            key={src}
            className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${
              step === index + 1 ? "opacity-100 z-10" : "opacity-0 z-0"
            }`}
          >
            <img 
              src={src} 
              alt="Ditt Produkt Lifestyle" 
              className="w-full h-full object-cover object-center"
            />
            {/* Elegant overlay for text readability if needed, or just a subtle vignette */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent"></div>
          </div>
        ))}
        
        <div className="absolute bottom-12 left-12 right-12 z-20 text-white">
          <h1 className="font-['Playfair_Display'] text-4xl mb-4 drop-shadow-md">
            Din mening betyr alt.
          </h1>
          <p className="text-white/80 font-light text-lg max-w-sm drop-shadow-sm">
            Hjelp oss å gjøre Ditt Produkt enda bedre. Din erfaring inspirerer andre til å finne sin glød.
          </p>
        </div>
      </div>

      {/* Right Panel: Form */}
      <div className="w-full md:w-[55%] flex flex-col h-screen overflow-y-auto custom-scrollbar">
        <div className="flex-1 px-12 py-16 xl:px-20 xl:py-20 flex flex-col">
          <ProgressHeader />
          
          <div className="flex-1">
            {step === 1 && renderStep1()}
            {step === 2 && renderStep3()}
            {step === 3 && renderStep2()}
            {step === 4 && renderStep4()}
            {step === 5 && renderStep5()}
          </div>
        </div>

        {/* Footer Navigation */}
        <div className="sticky bottom-0 bg-white/80 backdrop-blur-xl border-t border-stone-200 px-12 xl:px-20 py-6 flex items-center justify-between z-30">
          <button 
            onClick={prevStep}
            className={`flex items-center gap-2 text-stone-500 hover:text-[#1C1C1C] transition-colors text-lg font-medium px-4 py-2 ${step === 1 || step === 4 && reviewSubmitted ? 'invisible' : ''}`}
          >
            <ChevronLeft size={24} />
            Tilbake
          </button>
          
          {step === 3 ? (
            <button 
              onClick={() => { setReviewSubmitted(true); nextStep(); }}
              className="flex items-center gap-2 bg-[#D4AF37] text-[#1C1C1C] px-10 py-4 rounded-full text-lg font-medium hover:bg-[#E5C76B] transition-all duration-300 shadow-[0_0_20px_rgba(212,175,55,0.4)]"
            >
              <CheckCircle size={20} />
              Send inn anmeldelse
            </button>
          ) : step === 4 ? (
            <div className="flex items-center gap-4">
              <button 
                onClick={nextStep}
                className="flex items-center gap-2 text-stone-500 hover:text-[#1C1C1C] transition-colors text-lg font-medium px-4 py-2"
              >
                Hopp over for nå
              </button>
              <button 
                onClick={nextStep}
                className="flex items-center gap-2 bg-[#1C1C1C] text-white px-10 py-4 rounded-full text-lg font-medium hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-all duration-300 shadow-lg group"
              >
                Lagre og fullfør
                <ChevronRight size={24} className="group-hover:translate-x-1 transition-transform" />
              </button>
            </div>
          ) : step === 5 ? (
            <button 
              className="flex items-center gap-2 bg-[#1C1C1C] text-white px-10 py-4 rounded-full text-lg font-medium hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-all duration-300 shadow-lg"
            >
              Tilbake til Ditt Produkt
            </button>
          ) : (
            <button 
              onClick={nextStep}
              className="flex items-center gap-2 bg-[#1C1C1C] text-white px-10 py-4 rounded-full text-lg font-medium hover:bg-[#D4AF37] hover:text-[#1C1C1C] transition-all duration-300 shadow-lg group"
            >
              Neste steg
              <ChevronRight size={24} className="group-hover:translate-x-1 transition-transform" />
            </button>
          )}
        </div>
      </div>
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background-color: #e5e7eb;
          border-radius: 20px;
        }
      `}</style>
    </div>
  );
}
