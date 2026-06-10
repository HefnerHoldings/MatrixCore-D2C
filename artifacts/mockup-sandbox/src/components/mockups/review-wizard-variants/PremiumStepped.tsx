import { useState } from "react";
import { Star, Check, Camera, Video, ArrowRight, ArrowLeft, Image as ImageIcon, CheckCircle2, Award, Gift, FileVideo, Sparkles } from "lucide-react";

export function PremiumStepped() {
  const [step, setStep] = useState(2);

  // Step 1
  const [farge, setFarge] = useState(5);
  const [hudkvalitet, setHudkvalitet] = useState(4);
  const [hastighet, setHastighet] = useState("1-2 uker");
  const [beste, setBeste] = useState("Gir en fantastisk dyp og naturlig glød uten skjolder. Magen tåler det også veldig bra.");

  // Step 2
  const [totalRating, setTotalRating] = useState(5);
  const [tittel, setTittel] = useState("Fantastisk produkt!");
  const [anmeldelse, setAnmeldelse] = useState("Jeg har brukt Ditt Produkt i noen uker nå og ser en tydelig forskjell. Fargen er dypere og ser veldig naturlig ut.");
  const [anbefalt, setAnbefalt] = useState<boolean | null>(true);

  // Step 3
  const [bestilling, setBestilling] = useState(5);
  const [abonnement, setAbonnement] = useState(5);
  const [verdi, setVerdi] = useState(4);
  const [enkel, setEnkel] = useState(5);
  const [kommentar, setKommentar] = useState("");

  // Step 4
  const [videoType, setVideoType] = useState<"none" | "video">("none");
  const [vgIntervju, setVgIntervju] = useState(false);
  const [telefon, setTelefon] = useState("");
  const [kontaktTid, setKontaktTid] = useState("");

  const nextStep = () => setStep(Math.min(5, step + 1));
  const prevStep = () => setStep(Math.max(1, step - 1));

  const StarRatingInput = ({ value, onChange, label, size = "large" }: { value: number, onChange: (v: number) => void, label?: string, size?: "medium" | "large" }) => {
    const [hover, setHover] = useState(0);
    const starSize = size === "large" ? 36 : 28;
    return (
      <div className="flex flex-col gap-3">
        {label && <label className="text-stone-300 text-sm tracking-wide uppercase">{label}</label>}
        <div className="flex items-center gap-2">
          {[1, 2, 3, 4, 5].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(s)}
              onMouseEnter={() => setHover(s)}
              onMouseLeave={() => setHover(0)}
              className="transition-transform hover:scale-110 focus:outline-none"
            >
              <Star
                size={starSize}
                strokeWidth={1}
                className={s <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-600"}
              />
            </button>
          ))}
        </div>
      </div>
    );
  };

  const steps = [
    { num: 1, title: "Produktopplevelse" },
    { num: 2, title: "Totalvurdering" },
    { num: 3, title: "Kundeservice" },
    { num: 4, title: "Belønninger" },
    { num: 5, title: "Oppsummering" }
  ];

  return (
    <div className="min-h-[100dvh] bg-[#0C0C0C] text-white flex flex-col font-sans selection:bg-[#D4AF37] selection:text-[#0C0C0C]">
      {/* Header */}
      <header className="p-6 text-center border-b border-white/5 relative z-10">
        <h1 className="font-['Playfair_Display'] text-2xl tracking-widest text-[#D4AF37]">Ditt Produkt</h1>
        <p className="text-[10px] uppercase tracking-[0.3em] text-stone-500 mt-1">By Ditt Selskap</p>
      </header>

      {/* Progress */}
      <div className="px-6 pt-8 pb-4 max-w-lg mx-auto w-full relative z-10">
        <div className="flex justify-between items-center relative">
          <div className="absolute left-0 top-1/2 -translate-y-1/2 w-full h-[1px] bg-white/10 z-0"></div>
          <div className="absolute left-0 top-1/2 -translate-y-1/2 h-[1px] bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] z-0 transition-all duration-500" style={{ width: `${((step - 1) / 4) * 100}%` }}></div>
          
          {steps.map((s) => (
            <div key={s.num} className={`relative z-10 flex flex-col items-center gap-2 transition-all duration-300 ${step === s.num ? "scale-110" : ""}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs border transition-colors ${
                s.num < step ? "bg-[#D4AF37] border-[#D4AF37] text-[#0C0C0C]" :
                s.num === step ? "bg-[#1C1C1C] border-[#D4AF37] text-[#D4AF37] shadow-[0_0_15px_rgba(212,175,55,0.3)]" :
                "bg-[#0C0C0C] border-white/10 text-stone-600"
              }`}>
                {s.num < step ? <Check size={14} strokeWidth={3} /> : s.num}
              </div>
            </div>
          ))}
        </div>
        <div className="text-center mt-6">
          <p className="text-[#D4AF37] text-xs font-semibold uppercase tracking-widest">Steg {step} av 5</p>
          <h2 className="font-['Playfair_Display'] text-2xl mt-2">{steps[step - 1].title}</h2>
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col px-6 pb-24 max-w-lg mx-auto w-full relative z-10">
        
        {/* Step 1: Produktopplevelse */}
        {step === 1 && (
          <div className="flex flex-col gap-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="bg-[#151515] p-8 rounded-2xl border border-white/5 shadow-2xl">
              <div className="flex flex-col gap-8">
                <StarRatingInput label="Hvor fornøyd er du med den solbrune fargen?" value={farge} onChange={setFarge} size="medium" />
                
                <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                
                <StarRatingInput label="Merker du forskjell på hudkvaliteten?" value={hudkvalitet} onChange={setHudkvalitet} size="medium" />
                
                <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                
                <div className="flex flex-col gap-4">
                  <label className="text-stone-300 text-sm tracking-wide uppercase">Hvor raskt merket du resultater?</label>
                  <div className="grid grid-cols-2 gap-3">
                    {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map((opt) => (
                      <button
                        key={opt}
                        onClick={() => setHastighet(opt)}
                        className={`py-3 px-4 rounded-xl text-sm border transition-all ${
                          hastighet === opt 
                          ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#D4AF37]" 
                          : "bg-[#0C0C0C] border-white/5 text-stone-400 hover:border-white/20"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                
                <div className="flex flex-col gap-4">
                  <label className="text-stone-300 text-sm tracking-wide uppercase">Hva var det beste med Ditt Produkt?</label>
                  <textarea 
                    value={beste}
                    onChange={(e) => setBeste(e.target.value)}
                    placeholder="Fortell oss hva du likte aller best..."
                    className="w-full bg-[#0C0C0C] border border-white/10 rounded-xl p-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none h-32"
                  ></textarea>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Totalvurdering */}
        {step === 2 && (
          <div className="flex flex-col gap-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="bg-[#151515] p-8 rounded-2xl border border-white/5 shadow-2xl flex flex-col items-center text-center">
              <h3 className="text-stone-400 text-sm mb-6 uppercase tracking-widest">Din totalvurdering</h3>
              <StarRatingInput value={totalRating} onChange={setTotalRating} size="large" />
            </div>

            <div className="bg-[#151515] p-8 rounded-2xl border border-white/5 shadow-2xl flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <label className="text-stone-400 text-xs uppercase tracking-widest">Tittel på anmeldelsen</label>
                <input 
                  type="text" 
                  value={tittel}
                  onChange={(e) => setTittel(e.target.value)}
                  className="w-full bg-transparent border-b border-white/10 py-2 text-lg text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors font-['Playfair_Display']"
                  placeholder="Oppsummer opplevelsen din"
                />
              </div>

              <div className="flex flex-col gap-2 mt-4">
                <label className="text-stone-400 text-xs uppercase tracking-widest">Din opplevelse</label>
                <textarea 
                  value={anmeldelse}
                  onChange={(e) => setAnmeldelse(e.target.value)}
                  className="w-full bg-[#0C0C0C] border border-white/5 rounded-xl p-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none h-40 leading-relaxed"
                  placeholder="Fortell om resultatene du fikk..."
                ></textarea>
              </div>

              <div className="flex flex-col gap-4 mt-4">
                <label className="text-stone-400 text-xs uppercase tracking-widest">Ville du anbefalt Ditt Produkt til en venn?</label>
                <div className="flex gap-4">
                  <button 
                    onClick={() => setAnbefalt(true)}
                    className={`flex-1 py-4 rounded-xl flex items-center justify-center gap-2 border transition-all ${
                      anbefalt === true 
                      ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#D4AF37]" 
                      : "bg-[#0C0C0C] border-white/5 text-stone-500 hover:border-white/20"
                    }`}
                  >
                    <CheckCircle2 size={18} /> Ja, absolutt
                  </button>
                  <button 
                    onClick={() => setAnbefalt(false)}
                    className={`flex-1 py-4 rounded-xl flex items-center justify-center gap-2 border transition-all ${
                      anbefalt === false 
                      ? "bg-white/5 border-white/20 text-white" 
                      : "bg-[#0C0C0C] border-white/5 text-stone-500 hover:border-white/20"
                    }`}
                  >
                    Nei
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-3 mt-4">
                <label className="text-stone-400 text-xs uppercase tracking-widest">Legg til bilder (Valgfritt)</label>
                <div className="border border-dashed border-white/10 rounded-xl p-8 text-center bg-[#0C0C0C] hover:border-[#D4AF37]/50 transition-colors cursor-pointer group">
                  <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform group-hover:bg-[#D4AF37]/10 group-hover:text-[#D4AF37]">
                    <Camera size={20} />
                  </div>
                  <p className="text-sm text-stone-400">Dra og slipp bilder her, eller klikk</p>
                  <p className="text-xs text-stone-600 mt-2">Maks 5 bilder (JPG, PNG, WebP)</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Kundeservice & Abonnement */}
        {step === 3 && (
          <div className="flex flex-col gap-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="bg-[#151515] p-8 rounded-2xl border border-white/5 shadow-2xl flex flex-col gap-8">
              <StarRatingInput label="Hvordan opplevde du bestillingsprosessen?" value={bestilling} onChange={setBestilling} size="medium" />
              <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <StarRatingInput label="Hvordan er din opplevelse med abonnementet?" value={abonnement} onChange={setAbonnement} size="medium" />
              <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <StarRatingInput label="Verdi for pengene?" value={verdi} onChange={setVerdi} size="medium" />
              <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <StarRatingInput label="Enkel å bruke (tabletter)?" value={enkel} onChange={setEnkel} size="medium" />
              
              <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <div className="flex flex-col gap-2">
                <label className="text-stone-400 text-xs uppercase tracking-widest">Andre kommentarer (Valgfritt)</label>
                <textarea 
                  value={kommentar}
                  onChange={(e) => setKommentar(e.target.value)}
                  className="w-full bg-[#0C0C0C] border border-white/5 rounded-xl p-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none h-24"
                  placeholder="Noe mer du vil legge til?"
                ></textarea>
              </div>
            </div>
          </div>
        )}

        {/* Step 4: Ekstra */}
        {step === 4 && (
          <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            
            <div className="bg-gradient-to-br from-[#D4AF37]/10 to-transparent border border-[#D4AF37]/30 rounded-2xl p-6 text-center shadow-lg shadow-[#D4AF37]/5">
              <Gift className="mx-auto text-[#D4AF37] mb-3" size={32} strokeWidth={1.5} />
              <h3 className="font-['Playfair_Display'] text-xl text-[#D4AF37] mb-2">Gjør mer ut av anmeldelsen din</h3>
              <p className="text-sm text-stone-300 leading-relaxed max-w-sm mx-auto">
                Velg hvordan du vil dele din opplevelse. Alle gavekort er gyldige hos både Ditt Selskap og Virena.
              </p>
            </div>

            <div className="flex flex-col gap-4">
              <button 
                onClick={() => setVideoType("none")}
                className={`text-left p-5 rounded-xl border transition-all ${
                  videoType === "none" 
                  ? "bg-[#1C1C1C] border-[#D4AF37] shadow-[0_0_15px_rgba(212,175,55,0.1)]" 
                  : "bg-[#151515] border-white/5 hover:border-white/20"
                }`}
              >
                <div className="flex justify-between items-center mb-2">
                  <h4 className={`font-semibold ${videoType === "none" ? "text-[#D4AF37]" : "text-white"}`}>Kun tekstanmeldelse</h4>
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${videoType === "none" ? "border-[#D4AF37] bg-[#D4AF37]/20" : "border-stone-600"}`}>
                    {videoType === "none" && <div className="w-2.5 h-2.5 rounded-full bg-[#D4AF37]" />}
                  </div>
                </div>
                <p className="text-sm text-stone-400 mb-3">Du har allerede skrevet en flott anmeldelse.</p>
                <div className="inline-block px-3 py-1 bg-white/5 rounded-full text-xs font-medium text-stone-300 border border-white/10">
                  Gavekort: 100 kr
                </div>
              </button>

              <button 
                onClick={() => setVideoType("video")}
                className={`text-left p-5 rounded-xl border transition-all relative overflow-hidden ${
                  videoType === "video" 
                  ? "bg-gradient-to-b from-[#1C1C1C] to-[#0C0C0C] border-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.15)]" 
                  : "bg-[#151515] border-white/5 hover:border-white/20"
                }`}
              >
                {videoType !== "video" && (
                  <div className="absolute top-0 right-0 px-3 py-1 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] text-[10px] font-bold uppercase tracking-wider rounded-bl-lg">
                    Anbefalt
                  </div>
                )}
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-2">
                    <Video size={18} className={videoType === "video" ? "text-[#D4AF37]" : "text-stone-500"} />
                    <h4 className={`font-semibold ${videoType === "video" ? "text-white" : "text-white"}`}>Legg til videoanmeldelse</h4>
                  </div>
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${videoType === "video" ? "border-[#D4AF37] bg-[#D4AF37]/20" : "border-stone-600"}`}>
                    {videoType === "video" && <div className="w-2.5 h-2.5 rounded-full bg-[#D4AF37]" />}
                  </div>
                </div>
                <p className="text-sm text-stone-400 mb-4 pr-6">Spill inn en kort video hvor du deler din erfaring. Det tar bare et par minutter!</p>
                <div className="inline-block px-3 py-1 bg-gradient-to-r from-[#D4AF37]/20 to-[#E5C76B]/10 border border-[#D4AF37]/50 rounded-full text-xs font-medium text-[#E5C76B]">
                  Gavekort: 500 kr
                </div>
              </button>

              {videoType === "video" && (
                <div className="animate-in fade-in slide-in-from-top-2 p-5 bg-[#151515] rounded-xl border border-white/5">
                  <div className="border border-dashed border-white/20 rounded-xl p-8 text-center bg-[#0C0C0C] hover:border-[#D4AF37]/50 transition-colors cursor-pointer group mb-4">
                    <FileVideo className="mx-auto text-stone-500 group-hover:text-[#D4AF37] transition-colors mb-3" size={32} />
                    <p className="text-sm text-white mb-1">Last opp video (30-120 sekunder)</p>
                    <p className="text-xs text-stone-500">MP4, max 200 MB</p>
                  </div>
                  <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 p-4 rounded-lg">
                    <h5 className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider mb-2 flex items-center gap-2">
                      <Sparkles size={14} /> Tips for godkjent video
                    </h5>
                    <ul className="text-xs text-stone-300 space-y-2 list-disc pl-4">
                      <li>Vis ansiktet ditt tydelig i godt lys</li>
                      <li>Snakk klart om din ærlige opplevelse</li>
                      <li>Videoen vurderes av AI for å sikre en upartisk anmeldelse</li>
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-[#151515] p-6 rounded-2xl border border-white/5 mt-4">
              <div className="flex items-start gap-4">
                <Award className="text-[#D4AF37] mt-1 shrink-0" size={24} />
                <div>
                  <h4 className="font-['Playfair_Display'] text-lg mb-1">Eksklusivt tilbud</h4>
                  <p className="text-sm text-stone-400 mb-4 leading-relaxed">Kunne du tenke deg å delta i et intervju med VG om din opplevelse med Ditt Produkt? Honoreres med 5000 kr gavekort eller et årsforbruk.</p>
                  
                  <div className="flex gap-3 mb-5">
                    <button 
                      onClick={() => setVgIntervju(true)}
                      className={`px-6 py-2.5 rounded-lg text-sm transition-all ${vgIntervju ? "bg-[#D4AF37] text-[#1C1C1C] font-medium" : "bg-white/5 text-stone-300 hover:bg-white/10"}`}
                    >
                      Ja, gjerne
                    </button>
                    <button 
                      onClick={() => setVgIntervju(false)}
                      className={`px-6 py-2.5 rounded-lg text-sm transition-all ${!vgIntervju ? "bg-white/10 text-white" : "bg-white/5 text-stone-400 hover:bg-white/10"}`}
                    >
                      Nei takk
                    </button>
                  </div>

                  {vgIntervju && (
                    <div className="animate-in fade-in slide-in-from-top-2 space-y-4">
                      <div>
                        <label className="text-stone-400 text-xs uppercase tracking-widest block mb-2">Ditt telefonnummer</label>
                        <input 
                          type="tel" 
                          value={telefon}
                          onChange={(e) => setTelefon(e.target.value)}
                          className="w-full bg-[#0C0C0C] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37]"
                          placeholder="+47 000 00 000"
                        />
                      </div>
                      <div>
                        <label className="text-stone-400 text-xs uppercase tracking-widest block mb-2">Når passer det best at vi ringer?</label>
                        <input 
                          type="text" 
                          value={kontaktTid}
                          onChange={(e) => setKontaktTid(e.target.value)}
                          className="w-full bg-[#0C0C0C] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37]"
                          placeholder="F.eks: Hverdager etter 16:00"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

          </div>
        )}

        {/* Step 5: Oppsummering */}
        {step === 5 && (
          <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="bg-gradient-to-br from-[#1C1C1C] to-[#111111] p-8 rounded-2xl border border-[#D4AF37]/20 shadow-2xl">
              <h3 className="font-['Playfair_Display'] text-2xl text-center mb-8">Oppsummering</h3>
              
              <div className="space-y-6">
                <div className="flex items-start justify-between border-b border-white/5 pb-4">
                  <div>
                    <p className="text-xs text-stone-500 uppercase tracking-widest mb-1">Din Vurdering</p>
                    <p className="font-medium text-lg">{tittel}</p>
                  </div>
                  <div className="flex">
                    {[1,2,3,4,5].map(s => <Star key={s} size={16} className={s <= totalRating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"} />)}
                  </div>
                </div>

                <div className="border-b border-white/5 pb-4">
                  <p className="text-xs text-stone-500 uppercase tracking-widest mb-2">Anmeldelse</p>
                  <p className="text-stone-300 text-sm italic leading-relaxed">"{anmeldelse}"</p>
                </div>

                <div className="border-b border-white/5 pb-4">
                  <p className="text-xs text-stone-500 uppercase tracking-widest mb-2">Detaljer</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] text-stone-500 uppercase">Hudkvalitet</p>
                      <div className="flex mt-1">
                        {[1,2,3,4,5].map(s => <Star key={s} size={12} className={s <= hudkvalitet ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"} />)}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] text-stone-500 uppercase">Solbrun farge</p>
                      <div className="flex mt-1">
                        {[1,2,3,4,5].map(s => <Star key={s} size={12} className={s <= farge ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"} />)}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] text-stone-500 uppercase">Anbefaler</p>
                      <p className="text-sm text-stone-300">{anbefalt ? "Ja" : "Nei"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-stone-500 uppercase">Resultater</p>
                      <p className="text-sm text-stone-300">{hastighet}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-xl p-5 text-center mt-6">
                  <p className="text-xs text-stone-400 uppercase tracking-widest mb-1">Din Belønning</p>
                  <p className="text-2xl font-['Playfair_Display'] text-[#D4AF37]">
                    {videoType === "video" ? "500 kr" : "100 kr"}
                  </p>
                  <p className="text-[10px] text-stone-500 uppercase tracking-wider mt-1">Gavekort hos Ditt Selskap & Virena</p>
                </div>
              </div>
            </div>
            
            <p className="text-center text-xs text-stone-500 px-4">
              Ved å sende inn samtykker du til at anmeldelsen vurderes av AI for en upartisk gjennomgang.
            </p>
          </div>
        )}

      </main>

      {/* Footer Navigation */}
      <footer className="fixed bottom-0 left-0 w-full bg-gradient-to-t from-[#000000] via-[#0C0C0C] to-transparent pt-12 pb-6 px-6 z-20">
        <div className="max-w-lg mx-auto flex gap-4">
          {step > 1 && (
            <button 
              onClick={prevStep}
              className="px-6 py-4 rounded-full border border-white/10 text-white font-medium hover:bg-white/5 transition-colors flex items-center justify-center"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <button 
            onClick={nextStep}
            className="flex-1 py-4 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] font-bold rounded-full shadow-[0_0_30px_rgba(212,175,55,0.3)] hover:shadow-[0_0_40px_rgba(212,175,55,0.5)] transition-all flex items-center justify-center gap-2 text-lg"
          >
            {step === 5 ? "Send anmeldelse" : "Neste steg"}
            {step < 5 && <ArrowRight size={20} />}
          </button>
        </div>
      </footer>

      {/* Decorative background elements */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#D4AF37]/5 blur-[120px] rounded-full translate-x-1/2 -translate-y-1/2"></div>
        <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-[#D4AF37]/5 blur-[100px] rounded-full -translate-x-1/2 translate-y-1/2"></div>
      </div>
    </div>
  );
}
