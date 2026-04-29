import React, { useState } from "react";
import { Star, ChevronRight, ChevronLeft, Upload, CheckCircle, Video, Gift, Smartphone, Sun, ShieldCheck, Camera, Sparkles, Check } from "lucide-react";

export function VisualJourneyDesktop() {
  const [step, setStep] = useState(2);
  // Lokal "submitted"-tilstand: prototypen har ingen backend, men vi viser
  // i det minste en ekte UI-overgang i stedet for en stille console.log.
  const [submitted, setSubmitted] = useState(false);

  // Step 1 Data
  const [solbrunFarge, setSolbrunFarge] = useState(5);
  const [hudkvalitet, setHudkvalitet] = useState(4);
  const [resultatHastighet, setResultatHastighet] = useState("1-2 uker");
  const [besteTing, setBesteTing] = useState("Fikk en veldig dyp og jevn farge mye raskere enn forventet.");

  // Step 2 Data
  const [totalVurdering, setTotalVurdering] = useState(5);
  const [tittel, setTittel] = useState("Fantastisk glød på kort tid!");
  const [anmeldelse, setAnmeldelse] = useState("Jeg har prøvd mange forskjellige betakaroten-produkter, men Royal Tan er uten tvil det beste. Magen tåler det kjempegodt, og fargen er utrolig fin og naturlig.");
  const [anbefale, setAnbefale] = useState<boolean | null>(true);
  const [bilder, setBilder] = useState<string[]>([]);

  // Step 3 Data
  const [bestillingsprosess, setBestillingsprosess] = useState(5);
  const [abonnement, setAbonnement] = useState(5);
  const [verdi, setVerdi] = useState(4);
  const [enkelBruk, setEnkelBruk] = useState(5);
  const [kommentar, setKommentar] = useState("");

  // Step 4 Data
  const [videoOpplastet, setVideoOpplastet] = useState(false);
  const [vgIntervju, setVgIntervju] = useState<boolean | null>(null);
  const [telefon, setTelefon] = useState("");
  const [kontaktTid, setKontaktTid] = useState("");

  const nextStep = () => setStep((s) => Math.min(5, s + 1));
  const prevStep = () => setStep((s) => Math.max(1, s - 1));

  const steps = [
    { id: 1, title: "Opplevelse", icon: Sun, img: "/__mockup/images/summer-poolside-luxury.png", imgClass: "object-cover object-center" },
    { id: 2, title: "Vurdering", icon: Sparkles, img: "/__mockup/images/golden-skin-closeup.png", imgClass: "object-cover object-center" },
    { id: 3, title: "Service", icon: ShieldCheck, img: "/__mockup/images/rt-bottle-box.png", imgClass: "object-cover object-center bg-stone-50" },
    { id: 4, title: "Ekstra", icon: Camera, img: "/__mockup/images/review-hero-sunbathing.png", imgClass: "object-cover object-center" },
    { id: 5, title: "Ferdig", icon: CheckCircle, img: "/__mockup/images/review-hero-sunbathing.png", imgClass: "object-cover object-center" },
  ];

  const currentStepInfo = steps.find(s => s.id === step) || steps[0];

  const StarRating = ({ value, onChange, size = 28 }: { value: number; onChange?: (v: number) => void; size?: number }) => (
    <div className="flex gap-2">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange && onChange(star)}
          disabled={!onChange}
          className={`${onChange ? "cursor-pointer hover:scale-110 transition-transform" : "cursor-default"}`}
        >
          <Star
            size={size}
            className={`${star <= value ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-200"} transition-colors`}
          />
        </button>
      ))}
    </div>
  );

  return (
    <div className="w-full h-screen bg-[#FDFBF7] text-[#1C1C1C] flex font-sans overflow-hidden">
      
      {/* Left Panel: Visual Story */}
      <div className="w-[45%] h-full relative hidden lg:block bg-stone-100">
        <div className="absolute inset-0 z-0">
          {steps.map((s) => (
            <div
              key={s.id}
              className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${s.id === step ? "opacity-100 z-10" : "opacity-0 z-0"}`}
            >
              <img src={s.img} alt={s.title} className={`w-full h-full ${s.imgClass}`} />
              <div className="absolute inset-0 bg-gradient-to-r from-black/40 via-transparent to-transparent opacity-60" />
            </div>
          ))}
        </div>
        
        {/* Brand Overlay */}
        <div className="absolute top-12 left-12 z-20">
          <h1 className="text-2xl tracking-[0.2em] font-['Playfair_Display'] text-white drop-shadow-md">
            <span className="text-[#D4AF37]">ROYAL</span> TAN
          </h1>
        </div>
        
        <div className="absolute bottom-16 left-12 z-20 max-w-sm">
          <p className="text-white/80 text-sm tracking-widest uppercase mb-3">Din Reise</p>
          <h2 className="text-4xl font-['Playfair_Display'] text-white mb-4 drop-shadow-md">
            {step === 1 && "Din opplevelse i fokus."}
            {step === 2 && "Hver detalj teller."}
            {step === 3 && "Service og verdi."}
            {step === 4 && "Del mer, få mer."}
            {step === 5 && "Takk for din stemme."}
          </h2>
        </div>
      </div>

      {/* Right Panel: Form Content */}
      <div className="w-full lg:w-[55%] h-full flex flex-col relative overflow-y-auto">
        
        {/* Header / Progress Indicator */}
        <header className="sticky top-0 bg-[#FDFBF7]/90 backdrop-blur-md z-30 px-12 pt-12 pb-6 border-b border-stone-100">
          <div className="flex justify-between items-center relative max-w-2xl mx-auto">
            <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-stone-200 -z-10" />
            <div 
              className="absolute left-0 top-1/2 -translate-y-1/2 h-px bg-[#D4AF37] transition-all duration-700 ease-in-out -z-10"
              style={{ width: `calc(${(step - 1) * 25}%)` }}
            />
            
            {steps.map((s) => {
              const Icon = s.icon;
              const isActive = s.id === step;
              const isPast = s.id < step;
              
              return (
                <div key={s.id} className="flex flex-col items-center gap-3">
                  <div 
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-500 shadow-sm
                      \${isActive ? "bg-[#1C1C1C] text-[#D4AF37] scale-110 shadow-md ring-4 ring-[#1C1C1C]/10" : 
                        isPast ? "bg-[#D4AF37] text-white" : "bg-white border border-stone-200 text-stone-300"}`}
                  >
                    <Icon size={18} />
                  </div>
                  <span className={`text-xs tracking-wider uppercase font-medium transition-colors duration-300 \${isActive ? "text-[#1C1C1C]" : isPast ? "text-stone-600" : "text-stone-400"}`}>
                    {s.title}
                  </span>
                </div>
              );
            })}
          </div>
        </header>

        {/* Form Body */}
        <main className="flex-1 px-12 py-16">
          <div className="max-w-2xl mx-auto relative">
            
            {/* STEP 1: Produktopplevelse */}
            {step === 1 && (
              <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                <div className="mb-12">
                  <h2 className="text-3xl font-['Playfair_Display'] font-semibold mb-3">Din produktopplevelse</h2>
                  <p className="text-stone-500 text-lg">Hva likte du best med Royal Tan?</p>
                </div>

                <div className="space-y-10">
                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 hover:border-stone-200 transition-colors">
                    <label className="block text-base font-medium mb-4 text-[#1C1C1C]">Hvor fornøyd er du med den solbrune fargen?</label>
                    <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={36} />
                  </div>

                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 hover:border-stone-200 transition-colors">
                    <label className="block text-base font-medium mb-4 text-[#1C1C1C]">Merker du forskjell på hudkvaliteten?</label>
                    <StarRating value={hudkvalitet} onChange={setHudkvalitet} size={36} />
                  </div>

                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 hover:border-stone-200 transition-colors">
                    <label className="block text-base font-medium mb-5 text-[#1C1C1C]">Hvor raskt merket du resultater?</label>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map((opt) => (
                        <button
                          key={opt}
                          onClick={() => setResultatHastighet(opt)}
                          className={`py-3 px-4 rounded-xl text-sm font-medium border transition-all duration-200 \${
                            resultatHastighet === opt 
                              ? "bg-[#1C1C1C] text-[#D4AF37] border-[#1C1C1C] shadow-md" 
                              : "bg-white text-stone-600 border-stone-200 hover:border-[#D4AF37] hover:text-[#1C1C1C]"
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/30 bg-gradient-to-b from-white to-[#D4AF37]/5">
                    <label className="block text-base font-medium mb-4 text-[#1C1C1C]">Hva var det BESTE med Royal Tan?</label>
                    <textarea
                      value={besteTing}
                      onChange={(e) => setBesteTing(e.target.value)}
                      className="w-full bg-white border border-stone-200 rounded-xl focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] p-5 text-base resize-none h-32 placeholder-stone-400 outline-none transition-shadow"
                      placeholder="Fortell oss hva du likte best..."
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: Totalvurdering */}
            {step === 2 && (
              <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                <div className="mb-12 flex justify-between items-end">
                  <div>
                    <h2 className="text-3xl font-['Playfair_Display'] font-semibold mb-3">Din totalvurdering</h2>
                    <p className="text-stone-500 text-lg">Hva er helhetsinntrykket ditt?</p>
                  </div>
                  <div className="hidden md:block w-16 h-16 opacity-50 mix-blend-multiply">
                    <img src="/__mockup/images/bottle.png" alt="Royal Tan" className="w-full h-full object-contain" />
                  </div>
                </div>

                <div className="space-y-10">
                  <div className="flex justify-center bg-white p-10 rounded-2xl shadow-sm border border-stone-100">
                    <div className="text-center">
                      <p className="text-sm tracking-widest uppercase text-stone-400 mb-6">Gi stjerner</p>
                      <StarRating value={totalVurdering} onChange={setTotalVurdering} size={56} />
                    </div>
                  </div>

                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 space-y-8">
                    <div>
                      <label className="block text-sm font-medium text-stone-500 mb-2.5 uppercase tracking-wider">Tittel på anmeldelse</label>
                      <input
                        type="text"
                        value={tittel}
                        onChange={(e) => setTittel(e.target.value)}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-5 py-4 text-base focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] focus:bg-white transition-all outline-none"
                        placeholder="Eks: Fantastisk glød!"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-stone-500 mb-2.5 uppercase tracking-wider">Din anmeldelse</label>
                      <textarea
                        value={anmeldelse}
                        onChange={(e) => setAnmeldelse(e.target.value)}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-5 py-4 text-base h-40 resize-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] focus:bg-white transition-all outline-none"
                        placeholder="Del dine erfaringer med andre..."
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white rounded-2xl p-8 border border-stone-100 shadow-sm flex flex-col justify-center">
                      <p className="text-base font-medium mb-5 text-[#1C1C1C]">Ville du anbefalt Royal Tan til en venn?</p>
                      <div className="flex gap-4">
                        <button
                          onClick={() => setAnbefale(true)}
                          className={`flex-1 py-3.5 rounded-xl text-sm font-medium border transition-all \${
                            anbefale === true ? "bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-md" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                          }`}
                        >
                          Ja
                        </button>
                        <button
                          onClick={() => setAnbefale(false)}
                          className={`flex-1 py-3.5 rounded-xl text-sm font-medium border transition-all \${
                            anbefale === false ? "bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-md" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                          }`}
                        >
                          Nei
                        </button>
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-8 border border-stone-100 shadow-sm">
                      <p className="text-base font-medium mb-5 text-[#1C1C1C]">Legg til bilder (valgfritt)</p>
                      <div className="border-2 border-dashed border-stone-200 rounded-xl p-8 text-center bg-stone-50 hover:bg-white hover:border-[#D4AF37]/50 transition-all cursor-pointer group h-[100px] flex flex-col items-center justify-center">
                        <Upload size={28} className="mx-auto text-stone-300 mb-3 group-hover:text-[#D4AF37] transition-colors" />
                        <p className="text-sm text-stone-600 font-medium group-hover:text-[#1C1C1C]">Slipp filer her eller klikk</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: Kundeservice & Abonnement */}
            {step === 3 && (
              <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                <div className="mb-12">
                  <h2 className="text-3xl font-['Playfair_Display'] font-semibold mb-3">Service & Abonnement</h2>
                  <p className="text-stone-500 text-lg">Hvordan har opplevelsen vært utover selve produktet?</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-5 hover:border-stone-200 transition-colors">
                    <span className="text-base font-medium text-[#1C1C1C]">Hvordan opplevde du bestillingsprosessen?</span>
                    <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} size={36} />
                  </div>
                  
                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-5 hover:border-stone-200 transition-colors">
                    <span className="text-base font-medium text-[#1C1C1C]">Hvordan er din opplevelse med abonnementet?</span>
                    <StarRating value={abonnement} onChange={setAbonnement} size={36} />
                  </div>
                  
                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-5 hover:border-stone-200 transition-colors">
                    <span className="text-base font-medium text-[#1C1C1C]">Verdi for pengene?</span>
                    <StarRating value={verdi} onChange={setVerdi} size={36} />
                  </div>
                  
                  <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-5 hover:border-stone-200 transition-colors">
                    <span className="text-base font-medium text-[#1C1C1C]">Enkel å bruke (tabletter)?</span>
                    <StarRating value={enkelBruk} onChange={setEnkelBruk} size={36} />
                  </div>
                </div>

                <div className="bg-white p-8 rounded-2xl shadow-sm border border-stone-100">
                  <label className="block text-sm font-medium text-stone-500 mb-3 uppercase tracking-wider">Kommentar (Valgfritt)</label>
                  <textarea
                    value={kommentar}
                    onChange={(e) => setKommentar(e.target.value)}
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl px-5 py-4 text-base h-32 resize-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] focus:bg-white outline-none transition-all"
                    placeholder="Har du noe mer på hjertet angående service?"
                  />
                </div>
              </div>
            )}

            {/* STEP 4: Video & Ekstra */}
            {step === 4 && (
              <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                <div className="mb-12">
                  <h2 className="text-3xl font-['Playfair_Display'] font-semibold mb-3">Ekstra muligheter</h2>
                  <p className="text-stone-500 text-lg">Du er sikret 100 kr, men vil du ha mer?</p>
                </div>

                <div className="space-y-8">
                  {/* Belønningsoversikt */}
                  <div className="bg-[#1C1C1C] text-white rounded-2xl p-8 relative overflow-hidden shadow-xl">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37]/20 blur-3xl rounded-full translate-x-1/4 -translate-y-1/4 pointer-events-none" />
                    
                    <h3 className="font-medium text-sm text-[#D4AF37] mb-8 tracking-widest uppercase flex items-center gap-2">
                      <Sparkles size={16} /> Dine belønninger
                    </h3>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                          <CheckCircle className="text-[#D4AF37]" size={20} />
                        </div>
                        <div>
                          <p className="font-semibold text-lg">Tekstanmeldelse</p>
                          <p className="text-sm text-stone-400 mt-1">Du har sikret 100 kr gavekort til Vita Pura & Virena</p>
                        </div>
                      </div>
                      
                      <div className="flex items-start gap-4 relative">
                        <div className="absolute -left-4 top-0 bottom-0 w-px bg-white/10 hidden md:block" />
                        <div className="w-10 h-10 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0">
                          <Gift className="text-[#D4AF37]" size={20} />
                        </div>
                        <div>
                          <p className="font-semibold text-lg text-white">Videoanmeldelse</p>
                          <p className="text-sm text-stone-400 mt-1">Tjen totalt <span className="text-[#D4AF37] font-medium text-base">500 kr</span> gavekort ved å laste opp en kort video</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Video Opplastning */}
                  <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm transition-all hover:shadow-md">
                    <div className="flex items-center gap-4 mb-6">
                      <div className="w-14 h-14 rounded-full bg-stone-100 flex items-center justify-center">
                        <Video className="text-[#1C1C1C]" size={28} />
                      </div>
                      <div>
                        <h4 className="font-semibold text-xl text-[#1C1C1C]">Last opp video</h4>
                        <p className="text-sm text-[#D4AF37] font-medium">+ 400 kr ekstra gavekort</p>
                      </div>
                    </div>
                    
                    <div className="border-2 border-dashed border-stone-200 rounded-xl p-12 text-center hover:border-[#D4AF37]/60 hover:bg-stone-50/50 transition-all cursor-pointer">
                      <Upload size={36} className="mx-auto text-stone-300 mb-4" />
                      <p className="text-lg font-medium text-[#1C1C1C]">Dra & slipp filen her</p>
                      <p className="text-sm text-stone-500 mt-2">MP4 (maks 200 MB, 30-120 sek)</p>
                    </div>
                    
                    <div className="mt-6 bg-stone-50 rounded-xl p-5 text-sm text-stone-600 flex gap-4 items-start">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] mt-2 shrink-0" />
                      <div className="space-y-2">
                        <p><strong>Tips:</strong> Vis ansiktet ditt, snakk tydelig, og fortell ærlig om din opplevelse med produktet.</p>
                        <p className="text-stone-400 text-xs">Videoen vurderes av AI for å sikre en upartisk og saklig anmeldelse før belønning utstedes.</p>
                      </div>
                    </div>
                  </div>

                  {/* VG Intervju */}
                  <div className="bg-gradient-to-br from-white to-stone-50 rounded-2xl p-8 border border-stone-200 shadow-sm relative overflow-hidden">
                    <div className="absolute -right-10 -bottom-10 opacity-5">
                      <Smartphone size={160} />
                    </div>
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8 relative z-10">
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-full bg-[#1C1C1C] flex items-center justify-center text-white shrink-0 shadow-md">
                          <Smartphone size={28} />
                        </div>
                        <div>
                          <h4 className="font-semibold text-xl text-[#1C1C1C]">Vil du i VG?</h4>
                          <p className="text-sm text-stone-500 mt-1">Kunne du tenke deg å delta i et kort intervju med VG?</p>
                          <p className="text-sm font-medium text-[#D4AF37] mt-2">Belønning: 5000 kr gavekort ELLER årsforbruk</p>
                        </div>
                      </div>
                      
                      <div className="flex gap-3 md:w-64 shrink-0">
                        <button
                          onClick={() => setVgIntervju(true)}
                          className={`flex-1 py-3 rounded-xl text-sm font-medium border transition-all \${
                            vgIntervju === true ? "bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-md" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300 hover:bg-stone-50"
                          }`}
                        >
                          Ja, gjerne
                        </button>
                        <button
                          onClick={() => setVgIntervju(false)}
                          className={`flex-1 py-3 rounded-xl text-sm font-medium border transition-all \${
                            vgIntervju === false ? "bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-md" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300 hover:bg-stone-50"
                          }`}
                        >
                          Nei takk
                        </button>
                      </div>
                    </div>

                    {vgIntervju && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-4 duration-500 relative z-10 pt-4 border-t border-stone-200/60">
                        <div>
                          <label className="block text-xs font-medium text-stone-500 mb-2 uppercase tracking-wider">Telefonnummer</label>
                          <input
                            type="tel"
                            value={telefon}
                            onChange={(e) => setTelefon(e.target.value)}
                            placeholder="+47 000 00 000"
                            className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-base focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] outline-none shadow-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-stone-500 mb-2 uppercase tracking-wider">Foretrukket kontakttid</label>
                          <input
                            type="text"
                            value={kontaktTid}
                            onChange={(e) => setKontaktTid(e.target.value)}
                            placeholder="F.eks. Hverdager etter 16:00"
                            className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-base focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] outline-none shadow-sm"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 5: Oppsummering */}
            {step === 5 && (
              <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                <div className="mb-12 flex items-center gap-6">
                  <div className="w-20 h-20 bg-[#1C1C1C] rounded-full flex items-center justify-center text-[#D4AF37] shadow-xl shrink-0">
                    <Check size={40} />
                  </div>
                  <div>
                    <h2 className="text-3xl font-['Playfair_Display'] font-semibold mb-2">Klar til å sende</h2>
                    <p className="text-stone-500 text-lg">Se over din tilbakemelding før innsending</p>
                  </div>
                </div>

                <div className="bg-white rounded-3xl shadow-sm border border-stone-100 overflow-hidden mb-10">
                  <div className="p-10 border-b border-stone-100 bg-stone-50/50">
                    <div className="flex justify-between items-start mb-6">
                      <div>
                        <h3 className="font-semibold text-2xl font-['Playfair_Display'] text-[#1C1C1C] mb-3">{tittel || "Uten tittel"}</h3>
                        <StarRating value={totalVurdering} size={20} />
                      </div>
                    </div>
                    <p className="text-lg text-stone-600 italic leading-relaxed">"{anmeldelse}"</p>
                  </div>

                  <div className="p-10 grid grid-cols-1 md:grid-cols-2 gap-y-6 gap-x-12">
                    <div className="flex justify-between items-center py-3 border-b border-stone-100">
                      <span className="text-stone-500">Anbefaler til venn:</span>
                      <span className="font-medium text-[#1C1C1C]">{anbefale ? "Ja" : "Nei"}</span>
                    </div>
                    <div className="flex justify-between items-center py-3 border-b border-stone-100">
                      <span className="text-stone-500">Resultat hastighet:</span>
                      <span className="font-medium text-[#1C1C1C]">{resultatHastighet}</span>
                    </div>
                    <div className="flex justify-between items-center py-3 border-b border-stone-100">
                      <span className="text-stone-500">Video lastet opp:</span>
                      <span className="font-medium text-[#1C1C1C]">{videoOpplastet ? "Ja" : "Nei"}</span>
                    </div>
                    <div className="flex justify-between items-center py-3 border-b border-stone-100">
                      <span className="text-stone-500">VG-intervju interesse:</span>
                      <span className="font-medium text-[#1C1C1C]">{vgIntervju ? "Ja" : "Nei"}</span>
                    </div>
                    
                    <div className="col-span-1 md:col-span-2 mt-4 bg-[#1C1C1C] rounded-xl p-6 flex justify-between items-center shadow-md">
                      <div>
                        <p className="text-stone-400 text-sm uppercase tracking-wider mb-1">Opptjent belønning</p>
                        <p className="text-white font-medium">Gavekort hos Vita Pura & Virena</p>
                      </div>
                      <span className="text-3xl font-semibold text-[#D4AF37] font-['Playfair_Display']">
                        {videoOpplastet ? "500 kr" : "100 kr"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-center bg-[#D4AF37]/10 rounded-xl p-6 border border-[#D4AF37]/20">
                  <p className="text-sm text-[#1C1C1C] font-medium mb-1">Din tilbakemelding er verdifull</p>
                  <p className="text-sm text-stone-600">Alle anmeldelser vurderes av AI for en upartisk og saklig gjennomgang før publisering og belønning.</p>
                </div>
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="mt-16 flex gap-4 pt-8 border-t border-stone-100 pb-20">
              {step > 1 && (
                <button
                  onClick={prevStep}
                  className="px-8 py-4 rounded-xl font-medium text-stone-600 bg-white border border-stone-200 hover:bg-stone-50 hover:text-[#1C1C1C] transition-all flex items-center gap-2"
                >
                  <ChevronLeft size={20} /> Tilbake
                </button>
              )}
              <div className="flex-1" />
              {step < 5 ? (
                <button
                  onClick={nextStep}
                  className="px-10 py-4 rounded-xl font-medium text-white bg-[#1C1C1C] hover:bg-black hover:shadow-lg transition-all flex items-center gap-2"
                >
                  Neste <ChevronRight size={20} />
                </button>
              ) : (
                <button
                  onClick={() => setSubmitted(true)}
                  disabled={submitted}
                  className="px-10 py-4 rounded-xl font-medium text-[#1C1C1C] bg-[#D4AF37] hover:bg-[#E5C76B] hover:shadow-lg hover:shadow-[#D4AF37]/20 transition-all flex items-center gap-2 text-lg disabled:opacity-60 disabled:cursor-not-allowed"
                  data-testid="btn-send-anmeldelse"
                >
                  {submitted ? "Anmeldelse sendt" : "Send anmeldelse"} <CheckCircle size={20} />
                </button>
              )}
            </div>
            {submitted && (
              <div
                className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
                role="status"
                data-testid="status-anmeldelse-sendt"
              >
                Takk! Anmeldelsen er mottatt og vil bli vurdert før publisering.
              </div>
            )}
            
          </div>
        </main>
      </div>
    </div>
  );
}
