import React, { useState } from "react";
import { Star, ChevronRight, ChevronLeft, Upload, CheckCircle, Video, Gift, Smartphone, Sun, ShieldCheck, Camera, Sparkles, Check } from "lucide-react";

export function VisualJourney() {
  const [step, setStep] = useState(2);

  // Step 1 Data
  const [solbrunFarge, setSolbrunFarge] = useState(5);
  const [hudkvalitet, setHudkvalitet] = useState(4);
  const [resultatHastighet, setResultatHastighet] = useState("1-2 uker");
  const [besteTing, setBesteTing] = useState("Fikk en veldig dyp og jevn farge mye raskere enn forventet.");

  // Step 2 Data
  const [totalVurdering, setTotalVurdering] = useState(5);
  const [tittel, setTittel] = useState("Fantastisk glød på kort tid!");
  const [anmeldelse, setAnmeldelse] = useState("Jeg har prøvd mange forskjellige betakaroten-produkter, men Ditt Produkt er uten tvil det beste. Magen tåler det kjempegodt, og fargen er utrolig fin og naturlig.");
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
    { id: 1, title: "Opplevelse", icon: Sun },
    { id: 2, title: "Vurdering", icon: Sparkles },
    { id: 3, title: "Service", icon: ShieldCheck },
    { id: 4, title: "Ekstra", icon: Camera },
    { id: 5, title: "Ferdig", icon: CheckCircle },
  ];

  const StarRating = ({ value, onChange, size = 28 }: { value: number; onChange?: (v: number) => void; size?: number }) => (
    <div className="flex gap-1.5">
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
            className={`${star <= value ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300"} transition-colors`}
          />
        </button>
      ))}
    </div>
  );

  return (
    <div className="w-full max-w-[420px] mx-auto min-h-screen bg-[#FDFBF7] text-[#1C1C1C] flex flex-col font-sans relative overflow-hidden">
      {/* Visual Background Elements based on step */}
      <div className="absolute top-0 left-0 w-full h-64 overflow-hidden pointer-events-none">
        {step === 1 && (
          <div className="absolute -top-20 -right-20 w-80 h-80 bg-gradient-to-bl from-[#D4AF37]/20 to-transparent rounded-full blur-3xl opacity-60" />
        )}
        {step === 2 && (
          <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-b from-[#1C1C1C]/5 to-transparent opacity-80" />
        )}
        {step === 3 && (
          <div className="absolute -top-10 -left-20 w-72 h-72 bg-gradient-to-br from-stone-400/10 to-transparent rounded-full blur-3xl" />
        )}
        {step === 4 && (
          <div className="absolute -top-10 right-0 w-64 h-64 bg-gradient-to-bl from-[#D4AF37]/15 to-transparent rounded-full blur-2xl" />
        )}
      </div>

      {/* Header */}
      <header className="pt-8 pb-4 px-6 relative z-10 flex flex-col items-center">
        <h1 className="text-xl tracking-widest font-['Playfair_Display']">
          <span className="text-[#D4AF37]">ROYAL</span> TAN
        </h1>
        
        {/* Progress Indicator */}
        <div className="w-full mt-8 flex justify-between items-center relative px-2">
          <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-0.5 bg-stone-200 -z-10" />
          <div 
            className="absolute left-6 top-1/2 -translate-y-1/2 h-0.5 bg-[#D4AF37] transition-all duration-500 ease-in-out -z-10"
            style={{ width: `calc(${(step - 1) * 25}% - 12px)` }}
          />
          
          {steps.map((s) => {
            const Icon = s.icon;
            const isActive = s.id === step;
            const isPast = s.id < step;
            
            return (
              <div key={s.id} className="flex flex-col items-center gap-1.5">
                <div 
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 shadow-sm
                    ${isActive ? "bg-[#1C1C1C] text-[#D4AF37] scale-110" : 
                      isPast ? "bg-[#D4AF37] text-white" : "bg-white border border-stone-200 text-stone-400"}`}
                >
                  <Icon size={14} />
                </div>
              </div>
            );
          })}
        </div>
      </header>

      {/* Content Area */}
      <main className="flex-1 px-6 pb-24 pt-4 relative z-10">
        
        {/* STEP 1: Produktopplevelse */}
        {step === 1 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] font-semibold mb-2">Din produktopplevelse</h2>
              <p className="text-sm text-stone-500">Hva likte du best med Ditt Produkt?</p>
            </div>

            <div className="space-y-8">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-stone-100 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-bl from-[#D4AF37]/10 to-transparent rounded-bl-full" />
                <label className="block text-sm font-medium mb-3">Hvor fornøyd er du med den solbrune fargen?</label>
                <StarRating value={solbrunFarge} onChange={setSolbrunFarge} />
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm border border-stone-100">
                <label className="block text-sm font-medium mb-3">Merker du forskjell på hudkvaliteten?</label>
                <StarRating value={hudkvalitet} onChange={setHudkvalitet} />
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm border border-stone-100">
                <label className="block text-sm font-medium mb-3">Hvor raskt merket du resultater?</label>
                <div className="grid grid-cols-2 gap-2">
                  {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map((opt) => (
                    <button
                      key={opt}
                      onClick={() => setResultatHastighet(opt)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-medium border transition-colors ${
                        resultatHastighet === opt 
                          ? "bg-[#1C1C1C] text-[#D4AF37] border-[#1C1C1C]" 
                          : "bg-white text-stone-600 border-stone-200 hover:border-[#D4AF37]"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm border border-[#D4AF37]/30 bg-gradient-to-b from-white to-[#D4AF37]/5">
                <label className="block text-sm font-medium mb-2">Hva var det BESTE med Ditt Produkt?</label>
                <textarea
                  value={besteTing}
                  onChange={(e) => setBesteTing(e.target.value)}
                  className="w-full bg-transparent border-none focus:ring-0 p-0 text-sm resize-none h-20 placeholder-stone-400"
                  placeholder="Fortell oss hva du likte best..."
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Totalvurdering */}
        {step === 2 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-6 relative">
              <div className="w-20 h-20 mx-auto mb-4 relative">
                <div className="absolute inset-0 bg-[#D4AF37]/20 rounded-full blur-xl" />
                <img src="/__mockup/images/bottle.png" alt="Ditt Produkt Bottle" className="w-full h-full object-contain relative z-10" />
              </div>
              <h2 className="text-2xl font-['Playfair_Display'] font-semibold mb-2">Din totalvurdering</h2>
              <p className="text-sm text-stone-500">Nå som du har tenkt på det beste, hva er helhetsinntrykket ditt?</p>
            </div>

            <div className="space-y-6">
              <div className="flex justify-center mb-8">
                <StarRating value={totalVurdering} onChange={setTotalVurdering} size={40} />
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-stone-500 mb-1.5 uppercase tracking-wider">Tittel på anmeldelse</label>
                  <input
                    type="text"
                    value={tittel}
                    onChange={(e) => setTittel(e.target.value)}
                    className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-sm focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] transition-shadow shadow-sm outline-none"
                    placeholder="Eks: Fantastisk glød!"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-500 mb-1.5 uppercase tracking-wider">Din anmeldelse</label>
                  <textarea
                    value={anmeldelse}
                    onChange={(e) => setAnmeldelse(e.target.value)}
                    className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-sm h-32 resize-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] transition-shadow shadow-sm outline-none"
                    placeholder="Del dine erfaringer med andre..."
                  />
                </div>

                <div className="bg-stone-50 rounded-xl p-5 border border-stone-200">
                  <p className="text-sm font-medium mb-3 text-center">Ville du anbefalt Ditt Produkt til en venn?</p>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setAnbefale(true)}
                      className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                        anbefale === true ? "bg-[#1C1C1C] text-white border-[#1C1C1C]" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                      }`}
                    >
                      Ja
                    </button>
                    <button
                      onClick={() => setAnbefale(false)}
                      className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                        anbefale === false ? "bg-[#1C1C1C] text-white border-[#1C1C1C]" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                      }`}
                    >
                      Nei
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-500 mb-1.5 uppercase tracking-wider">Legg til bilder (valgfritt)</label>
                  <div className="border-2 border-dashed border-stone-200 rounded-xl p-6 text-center bg-white hover:border-[#D4AF37]/50 transition-colors cursor-pointer group">
                    <Upload size={24} className="mx-auto text-stone-300 mb-2 group-hover:text-[#D4AF37] transition-colors" />
                    <p className="text-sm text-stone-600 font-medium">Last opp bilder</p>
                    <p className="text-xs text-stone-400 mt-1">Maks 5 bilder. JPG, PNG, WebP</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Kundeservice & Abonnement */}
        {step === 3 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] font-semibold mb-2">Service & Abonnement</h2>
              <p className="text-sm text-stone-500">Hvordan har opplevelsen vært utover selve produktet?</p>
            </div>

            <div className="space-y-4">
              <div className="bg-white p-5 rounded-xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-3">
                <span className="text-sm font-medium">Hvordan opplevde du bestillingsprosessen?</span>
                <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} size={32} />
              </div>
              
              <div className="bg-white p-5 rounded-xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-3">
                <span className="text-sm font-medium">Hvordan er din opplevelse med abonnementet?</span>
                <StarRating value={abonnement} onChange={setAbonnement} size={32} />
              </div>
              
              <div className="bg-white p-5 rounded-xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-3">
                <span className="text-sm font-medium">Verdi for pengene?</span>
                <StarRating value={verdi} onChange={setVerdi} size={32} />
              </div>
              
              <div className="bg-white p-5 rounded-xl shadow-sm border border-stone-100 flex flex-col items-center text-center gap-3">
                <span className="text-sm font-medium">Enkel å bruke (tabletter)?</span>
                <StarRating value={enkelBruk} onChange={setEnkelBruk} size={32} />
              </div>

              <div className="pt-2">
                <label className="block text-xs font-medium text-stone-500 mb-1.5 uppercase tracking-wider">Kommentar (Valgfritt)</label>
                <textarea
                  value={kommentar}
                  onChange={(e) => setKommentar(e.target.value)}
                  className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-sm h-24 resize-none focus:border-[#D4AF37] outline-none shadow-sm"
                  placeholder="Har du noe mer på hjertet angående service?"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Video & Ekstra */}
        {step === 4 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-['Playfair_Display'] font-semibold mb-2">Ekstra muligheter</h2>
              <p className="text-sm text-stone-500">Du er sikret 100 kr, men vil du ha mer?</p>
            </div>

            <div className="space-y-6">
              {/* Belønningsoversikt */}
              <div className="bg-[#1C1C1C] text-white rounded-2xl p-6 relative overflow-hidden shadow-lg">
                <div className="absolute top-0 right-0 w-32 h-32 bg-[#D4AF37]/20 blur-2xl rounded-full" />
                <h3 className="font-medium text-sm text-[#D4AF37] mb-4 tracking-widest uppercase">Dine belønninger</h3>
                
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle className="text-[#D4AF37] mt-0.5" size={18} />
                    <div>
                      <p className="font-semibold">Tekstanmeldelse</p>
                      <p className="text-xs text-stone-400">Sikret 100 kr gavekort</p>
                    </div>
                  </div>
                  
                  <div className="h-px w-full bg-stone-800" />
                  
                  <div className="flex items-start gap-3">
                    <Gift className="text-stone-500 mt-0.5" size={18} />
                    <div>
                      <p className="font-semibold text-stone-300">Videoanmeldelse</p>
                      <p className="text-xs text-stone-400">Tjen totalt <span className="text-[#D4AF37] font-medium">500 kr</span> gavekort</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Video Opplastning */}
              <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-stone-100 flex items-center justify-center">
                    <Video className="text-[#1C1C1C]" size={20} />
                  </div>
                  <div>
                    <h4 className="font-semibold">Last opp video</h4>
                    <p className="text-xs text-stone-500">+ 400 kr ekstra gavekort</p>
                  </div>
                </div>
                
                <div className="border-2 border-dashed border-stone-200 rounded-xl p-6 text-center hover:border-[#D4AF37]/50 transition-colors cursor-pointer bg-stone-50">
                  <Upload size={24} className="mx-auto text-stone-400 mb-2" />
                  <p className="text-sm font-medium text-[#1C1C1C]">Last opp MP4 (maks 200 MB)</p>
                  <p className="text-xs text-stone-500 mt-1">30-120 sekunder</p>
                </div>
                
                <div className="mt-4 bg-stone-100/50 rounded-lg p-3 text-xs text-stone-600 space-y-1.5">
                  <p><strong>Tips:</strong> Vis ansiktet ditt, snakk tydelig, fortell om din ærlige opplevelse.</p>
                  <p className="text-stone-400 text-[10px]">Videoen vurderes av AI for å sikre en upartisk og saklig anmeldelse.</p>
                </div>
              </div>

              {/* VG Intervju */}
              <div className="bg-gradient-to-br from-white to-stone-50 rounded-2xl p-5 border border-stone-200 shadow-sm relative overflow-hidden">
                <div className="flex items-start gap-3 mb-4 relative z-10">
                  <div className="w-10 h-10 rounded-full bg-[#1C1C1C] flex items-center justify-center text-white shrink-0">
                    <Smartphone size={20} />
                  </div>
                  <div>
                    <h4 className="font-semibold text-sm">Vil du i VG?</h4>
                    <p className="text-xs text-stone-500 mt-1">Kunne du tenke deg å delta i et intervju med VG om din opplevelse?</p>
                    <p className="text-[11px] font-medium text-[#D4AF37] mt-1.5">Belønning: 5000 kr gavekort ELLER årsforbruk</p>
                  </div>
                </div>

                <div className="flex gap-2 mb-4 relative z-10">
                  <button
                    onClick={() => setVgIntervju(true)}
                    className={`flex-1 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      vgIntervju === true ? "bg-[#1C1C1C] text-white border-[#1C1C1C]" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                    }`}
                  >
                    Ja, gjerne
                  </button>
                  <button
                    onClick={() => setVgIntervju(false)}
                    className={`flex-1 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      vgIntervju === false ? "bg-[#1C1C1C] text-white border-[#1C1C1C]" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                    }`}
                  >
                    Nei takk
                  </button>
                </div>

                {vgIntervju && (
                  <div className="space-y-3 animate-in fade-in slide-in-from-top-2 relative z-10">
                    <div>
                      <input
                        type="tel"
                        value={telefon}
                        onChange={(e) => setTelefon(e.target.value)}
                        placeholder="Ditt telefonnummer"
                        className="w-full bg-white border border-stone-200 rounded-lg px-3 py-2 text-sm focus:border-[#1C1C1C] outline-none"
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        value={kontaktTid}
                        onChange={(e) => setKontaktTid(e.target.value)}
                        placeholder="Når passer det best at vi ringer?"
                        className="w-full bg-white border border-stone-200 rounded-lg px-3 py-2 text-sm focus:border-[#1C1C1C] outline-none"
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
          <div className="animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-[#1C1C1C] rounded-full flex items-center justify-center mx-auto mb-4 text-[#D4AF37] shadow-lg">
                <Check size={32} />
              </div>
              <h2 className="text-2xl font-['Playfair_Display'] font-semibold mb-2">Klar til å sende</h2>
              <p className="text-sm text-stone-500">Se over anmeldelsen din</p>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-stone-100 overflow-hidden mb-6">
              <div className="p-5 border-b border-stone-100 bg-stone-50/50">
                <div className="flex justify-between items-center mb-3">
                  <h3 className="font-semibold text-lg font-['Playfair_Display']">{tittel || "Uten tittel"}</h3>
                  <StarRating value={totalVurdering} size={16} />
                </div>
                <p className="text-sm text-stone-600 italic">"{anmeldelse}"</p>
              </div>

              <div className="p-5 space-y-3">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-stone-500">Anbefaler til venn:</span>
                  <span className="font-medium">{anbefale ? "Ja" : "Nei"}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-stone-500">Farge:</span>
                  <div className="flex items-center gap-1">
                    <span className="font-medium">{solbrunFarge}</span> <Star size={12} className="text-[#D4AF37] fill-[#D4AF37]" />
                  </div>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-stone-500">Video lastet opp:</span>
                  <span className="font-medium">{videoOpplastet ? "Ja" : "Nei"}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-stone-500">Opptjent belønning:</span>
                  <span className="font-medium text-[#D4AF37]">{videoOpplastet ? "500 kr" : "100 kr"} gavekort</span>
                </div>
              </div>
            </div>

            <p className="text-center text-[11px] text-stone-400 mb-6 px-4">
              Alle anmeldelser vurderes av AI for en upartisk og saklig gjennomgang før publisering.
            </p>
          </div>
        )}
      </main>

      {/* Footer Navigation */}
      <footer className="fixed bottom-0 left-0 right-0 p-6 bg-white border-t border-stone-100 max-w-[420px] mx-auto z-50">
        <div className="flex gap-3">
          {step > 1 && (
            <button
              onClick={prevStep}
              className="w-12 h-12 flex items-center justify-center rounded-full border border-stone-200 text-stone-500 hover:bg-stone-50 transition-colors shrink-0"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          
          <button
            onClick={step === 5 ? () => alert("Anmeldelse sendt!") : nextStep}
            className="flex-1 h-12 bg-[#1C1C1C] text-white rounded-full font-medium flex items-center justify-center gap-2 hover:bg-black transition-colors shadow-lg shadow-black/10"
          >
            {step === 5 ? "Send anmeldelse" : "Neste steg"}
            {step < 5 && <ChevronRight size={18} />}
          </button>
        </div>
      </footer>
    </div>
  );
}
