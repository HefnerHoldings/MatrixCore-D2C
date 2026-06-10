import React, { useState } from "react";
import { Star, Check, Camera, Video, ArrowRight, ArrowLeft, Image as ImageIcon, CheckCircle2, Award, Gift, FileVideo, Sparkles } from "lucide-react";

export function PremiumSteppedDesktop() {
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
    const starSize = size === "large" ? 44 : 32;
    return (
      <div className="flex flex-col gap-3">
        {label && <label className="text-stone-300 text-sm tracking-wide uppercase font-medium">{label}</label>}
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
    { num: 1, title: "Produktopplevelse", desc: "Dine resultater" },
    { num: 2, title: "Totalvurdering", desc: "Din dom" },
    { num: 3, title: "Kundeservice", desc: "Din opplevelse" },
    { num: 4, title: "Belønninger", desc: "Gavekort & bonus" },
    { num: 5, title: "Oppsummering", desc: "Send inn" }
  ];

  // Images for the left panel based on step
  const leftImage = step === 1 || step === 5 
    ? "/__mockup/images/summer-poolside-luxury.png"
    : step === 2 || step === 3
    ? "/__mockup/images/review-hero-sunbathing.png"
    : "/__mockup/images/golden-skin-closeup.png";

  return (
    <div className="min-h-screen bg-[#0C0C0C] text-white flex font-sans selection:bg-[#D4AF37] selection:text-[#0C0C0C]">
      
      {/* Left Panel - Lifestyle Imagery */}
      <div className="hidden lg:flex w-2/5 relative flex-col justify-between overflow-hidden border-r border-white/5 shadow-[0_0_50px_rgba(0,0,0,0.5)] z-20">
        <div className="absolute inset-0 z-0">
          <img 
            src={leftImage} 
            alt="Luxury lifestyle" 
            className="w-full h-full object-cover transition-opacity duration-1000"
            style={{ opacity: 0.6 }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0C0C0C]/80 via-transparent to-[#0C0C0C] mix-blend-multiply"></div>
          <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#0C0C0C]/90"></div>
        </div>

        <div className="relative z-10 p-12">
          <h1 className="font-['Playfair_Display'] text-3xl tracking-widest text-[#D4AF37] drop-shadow-lg">Ditt Produkt</h1>
          <p className="text-[11px] uppercase tracking-[0.4em] text-stone-300 mt-2">By Ditt Selskap</p>
        </div>

        <div className="relative z-10 p-12 pb-16">
          <div className="max-w-sm">
            <h2 className="font-['Playfair_Display'] text-4xl mb-4 leading-tight drop-shadow-xl text-white">
              Din mening <br/><span className="text-[#D4AF37] italic">betyr alt</span> for oss.
            </h2>
            <p className="text-stone-300 text-sm leading-relaxed drop-shadow-md">
              Vi setter stor pris på at du tar deg tid til å dele din opplevelse. Som takk tilbyr vi eksklusive gavekort og muligheter.
            </p>
          </div>
        </div>
      </div>

      {/* Right Panel - Form Area */}
      <div className="w-full lg:w-3/5 flex flex-col relative z-10 min-h-screen overflow-y-auto">
        
        {/* Subtle background bottle */}
        <div className="absolute -right-20 top-40 z-0 opacity-10 pointer-events-none mix-blend-screen scale-150">
           <img src="/__mockup/images/rt-bottle-box.png" alt="Bottle" className="w-[500px]" />
        </div>

        {/* Top Progress Bar */}
        <div className="w-full pt-16 px-12 lg:px-24 xl:px-32 relative z-20">
          <div className="flex justify-between items-start relative max-w-4xl mx-auto">
            <div className="absolute left-0 top-5 w-full h-[1px] bg-white/10 z-0"></div>
            <div className="absolute left-0 top-5 h-[1px] bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] z-0 transition-all duration-700 ease-in-out" style={{ width: `${((step - 1) / 4) * 100}%` }}></div>
            
            {steps.map((s) => (
              <div key={s.num} className="relative z-10 flex flex-col items-center gap-4 transition-all duration-500 w-24">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm border transition-all duration-500 ${
                  s.num < step ? "bg-[#D4AF37] border-[#D4AF37] text-[#0C0C0C] scale-100" :
                  s.num === step ? "bg-[#1C1C1C] border-[#D4AF37] text-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.4)] scale-110" :
                  "bg-[#0C0C0C] border-white/10 text-stone-600 scale-90"
                }`}>
                  {s.num < step ? <Check size={18} strokeWidth={3} /> : s.num}
                </div>
                <div className="text-center">
                  <p className={`text-xs font-semibold uppercase tracking-wider transition-colors duration-300 ${s.num === step ? "text-[#D4AF37]" : "text-stone-500"}`}>{s.title}</p>
                  <p className={`text-[10px] mt-1 transition-colors duration-300 ${s.num === step ? "text-stone-300" : "text-stone-600"}`}>{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Form Content */}
        <main className="flex-1 w-full px-12 lg:px-24 xl:px-32 py-16 flex flex-col justify-center relative z-20 max-w-5xl mx-auto">
          
          <div className="bg-[#151515]/90 backdrop-blur-md p-10 lg:p-14 rounded-2xl border border-white/5 shadow-2xl relative overflow-hidden group transition-all duration-500 hover:border-white/10">
            {/* Subtle glow effect */}
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#D4AF37]/5 via-transparent to-transparent"></div>

            {/* Step 1 */}
            {step === 1 && (
              <div className="flex flex-col gap-12 animate-in fade-in slide-in-from-right-8 duration-700">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                  <div className="space-y-10">
                    <StarRatingInput label="Hvor fornøyd er du med den solbrune fargen?" value={farge} onChange={setFarge} size="medium" />
                    <div className="h-px w-full bg-white/5" />
                    <StarRatingInput label="Merker du forskjell på hudkvaliteten?" value={hudkvalitet} onChange={setHudkvalitet} size="medium" />
                  </div>
                  
                  <div className="space-y-6">
                    <label className="text-stone-300 text-sm tracking-wide uppercase font-medium">Hvor raskt merket du resultater?</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map((opt) => (
                        <button
                          key={opt}
                          onClick={() => setHastighet(opt)}
                          className={`py-4 px-6 rounded-xl text-sm border transition-all duration-300 ${
                            hastighet === opt 
                            ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#D4AF37] shadow-[0_0_15px_rgba(212,175,55,0.15)] transform scale-[1.02]" 
                            : "bg-[#0C0C0C] border-white/5 text-stone-400 hover:border-white/20 hover:bg-white/5"
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="h-px w-full bg-white/5" />
                
                <div className="flex flex-col gap-4">
                  <label className="text-stone-300 text-sm tracking-wide uppercase font-medium">Hva var det beste med Ditt Produkt?</label>
                  <textarea 
                    value={beste}
                    onChange={(e) => setBeste(e.target.value)}
                    placeholder="Fortell oss hva du likte aller best..."
                    className="w-full bg-[#0C0C0C]/50 border border-white/10 rounded-xl p-5 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] focus:bg-[#0C0C0C] transition-all resize-none h-32 text-lg"
                  ></textarea>
                </div>
              </div>
            )}

            {/* Step 2 */}
            {step === 2 && (
              <div className="flex flex-col gap-10 animate-in fade-in slide-in-from-right-8 duration-700">
                <div className="flex flex-col items-center text-center pb-8 border-b border-white/5">
                  <h3 className="text-stone-400 text-sm mb-6 uppercase tracking-widest font-medium">Din totalvurdering</h3>
                  <StarRatingInput value={totalRating} onChange={setTotalRating} size="large" />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-5 gap-10">
                  <div className="lg:col-span-3 space-y-6">
                    <div className="flex flex-col gap-3">
                      <label className="text-stone-400 text-xs uppercase tracking-widest font-medium">Tittel på anmeldelsen</label>
                      <input 
                        type="text" 
                        value={tittel}
                        onChange={(e) => setTittel(e.target.value)}
                        className="w-full bg-transparent border-b border-white/10 py-3 text-2xl text-white placeholder-stone-700 focus:outline-none focus:border-[#D4AF37] transition-colors font-['Playfair_Display']"
                        placeholder="Oppsummer opplevelsen din"
                      />
                    </div>

                    <div className="flex flex-col gap-3 mt-6">
                      <label className="text-stone-400 text-xs uppercase tracking-widest font-medium">Din opplevelse</label>
                      <textarea 
                        value={anmeldelse}
                        onChange={(e) => setAnmeldelse(e.target.value)}
                        className="w-full bg-[#0C0C0C]/50 border border-white/5 rounded-xl p-5 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] focus:bg-[#0C0C0C] transition-all resize-none h-48 text-lg leading-relaxed"
                        placeholder="Fortell om resultatene du fikk..."
                      ></textarea>
                    </div>
                  </div>

                  <div className="lg:col-span-2 space-y-8 pl-0 lg:pl-8 lg:border-l lg:border-white/5">
                    <div className="flex flex-col gap-4">
                      <label className="text-stone-400 text-xs uppercase tracking-widest font-medium">Anbefale til en venn?</label>
                      <div className="flex gap-4">
                        <button 
                          onClick={() => setAnbefalt(true)}
                          className={`flex-1 py-4 rounded-xl flex items-center justify-center gap-2 border transition-all duration-300 ${
                            anbefalt === true 
                            ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#D4AF37] shadow-[0_0_15px_rgba(212,175,55,0.15)]" 
                            : "bg-[#0C0C0C] border-white/5 text-stone-500 hover:border-white/20"
                          }`}
                        >
                          <CheckCircle2 size={18} /> Ja
                        </button>
                        <button 
                          onClick={() => setAnbefalt(false)}
                          className={`flex-1 py-4 rounded-xl flex items-center justify-center gap-2 border transition-all duration-300 ${
                            anbefalt === false 
                            ? "bg-white/5 border-white/30 text-white" 
                            : "bg-[#0C0C0C] border-white/5 text-stone-500 hover:border-white/20"
                          }`}
                        >
                          Nei
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-3">
                      <label className="text-stone-400 text-xs uppercase tracking-widest font-medium">Legg til bilder (Valgfritt)</label>
                      <div className="border border-dashed border-white/10 rounded-xl p-8 text-center bg-[#0C0C0C]/50 hover:bg-[#0C0C0C] hover:border-[#D4AF37]/50 transition-all cursor-pointer group">
                        <div className="w-14 h-14 rounded-full bg-white/5 flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform duration-300 group-hover:bg-[#D4AF37]/10 group-hover:text-[#D4AF37]">
                          <Camera size={24} />
                        </div>
                        <p className="text-sm text-stone-300 font-medium">Dra og slipp bilder her</p>
                        <p className="text-xs text-stone-500 mt-2">Maks 5 bilder (JPG, PNG, WebP)</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3 */}
            {step === 3 && (
              <div className="flex flex-col gap-10 animate-in fade-in slide-in-from-right-8 duration-700">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                  <div className="space-y-10">
                    <StarRatingInput label="Hvordan opplevde du bestillingsprosessen?" value={bestilling} onChange={setBestilling} size="medium" />
                    <div className="h-px w-full bg-white/5" />
                    <StarRatingInput label="Hvordan er din opplevelse med abonnementet?" value={abonnement} onChange={setAbonnement} size="medium" />
                  </div>
                  <div className="space-y-10">
                    <StarRatingInput label="Verdi for pengene?" value={verdi} onChange={setVerdi} size="medium" />
                    <div className="h-px w-full bg-white/5" />
                    <StarRatingInput label="Enkel å bruke (tabletter)?" value={enkel} onChange={setEnkel} size="medium" />
                  </div>
                </div>
                
                <div className="h-px w-full bg-white/5" />
                <div className="flex flex-col gap-3">
                  <label className="text-stone-400 text-xs uppercase tracking-widest font-medium">Andre kommentarer (Valgfritt)</label>
                  <textarea 
                    value={kommentar}
                    onChange={(e) => setKommentar(e.target.value)}
                    className="w-full bg-[#0C0C0C]/50 border border-white/10 rounded-xl p-5 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] focus:bg-[#0C0C0C] transition-all resize-none h-32 text-lg"
                    placeholder="Er det noe mer du vil legge til om din opplevelse med kundeservice eller bestilling?"
                  ></textarea>
                </div>
              </div>
            )}

            {/* Step 4 */}
            {step === 4 && (
              <div className="flex flex-col gap-10 animate-in fade-in slide-in-from-right-8 duration-700">
                
                <div className="bg-gradient-to-r from-[#D4AF37]/10 via-transparent to-[#D4AF37]/5 border border-[#D4AF37]/30 rounded-2xl p-8 flex items-center gap-8 shadow-[0_0_30px_rgba(212,175,55,0.05)]">
                  <div className="w-16 h-16 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0 border border-[#D4AF37]/40">
                    <Gift className="text-[#D4AF37]" size={32} strokeWidth={1.5} />
                  </div>
                  <div>
                    <h3 className="font-['Playfair_Display'] text-2xl text-[#D4AF37] mb-2">Belønn deg selv</h3>
                    <p className="text-base text-stone-300 leading-relaxed">
                      Del din erfaring med andre og bli belønnet. Velg alternativet som passer deg best.
                      Alle gavekort er gyldige hos både Ditt Selskap og Virena.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <button 
                    onClick={() => setVideoType("none")}
                    className={`text-left p-8 rounded-2xl border transition-all duration-300 group ${
                      videoType === "none" 
                      ? "bg-[#1C1C1C] border-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.15)] ring-1 ring-[#D4AF37]/50" 
                      : "bg-[#0C0C0C]/50 border-white/5 hover:border-white/20 hover:bg-[#151515]"
                    }`}
                  >
                    <div className="flex justify-between items-start mb-4">
                      <h4 className={`font-['Playfair_Display'] text-xl ${videoType === "none" ? "text-[#D4AF37]" : "text-white"}`}>Tekstanmeldelse</h4>
                      <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${videoType === "none" ? "border-[#D4AF37] bg-[#D4AF37]/20" : "border-stone-600 group-hover:border-stone-400"}`}>
                        {videoType === "none" && <div className="w-3 h-3 rounded-full bg-[#D4AF37]" />}
                      </div>
                    </div>
                    <p className="text-base text-stone-400 mb-6">Standard innsending av din skriftlige anmeldelse og stjernerangering.</p>
                    <div className="inline-flex items-center px-4 py-2 bg-white/5 rounded-full text-sm font-medium text-stone-200 border border-white/10">
                      Gavekort: 100 kr
                    </div>
                  </button>

                  <button 
                    onClick={() => setVideoType("video")}
                    className={`text-left p-8 rounded-2xl border transition-all duration-300 relative overflow-hidden group ${
                      videoType === "video" 
                      ? "bg-gradient-to-b from-[#1C1C1C] to-[#0C0C0C] border-[#D4AF37] shadow-[0_0_30px_rgba(212,175,55,0.2)] ring-1 ring-[#D4AF37]/50" 
                      : "bg-[#0C0C0C]/50 border-white/5 hover:border-white/20 hover:bg-[#151515]"
                    }`}
                  >
                    {videoType !== "video" && (
                      <div className="absolute top-0 right-0 px-4 py-1.5 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] text-xs font-bold uppercase tracking-wider rounded-bl-xl shadow-md">
                        Anbefalt
                      </div>
                    )}
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-center gap-3">
                        <Video size={24} className={videoType === "video" ? "text-[#D4AF37]" : "text-stone-500 group-hover:text-stone-300 transition-colors"} />
                        <h4 className={`font-['Playfair_Display'] text-xl ${videoType === "video" ? "text-white" : "text-white"}`}>Videoanmeldelse</h4>
                      </div>
                      <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${videoType === "video" ? "border-[#D4AF37] bg-[#D4AF37]/20" : "border-stone-600 group-hover:border-stone-400"}`}>
                        {videoType === "video" && <div className="w-3 h-3 rounded-full bg-[#D4AF37]" />}
                      </div>
                    </div>
                    <p className="text-base text-stone-400 mb-6 pr-4">Spill inn en kort video (30-120s) hvor du deler din erfaring. Raskt og enkelt!</p>
                    <div className="inline-flex items-center px-4 py-2 bg-gradient-to-r from-[#D4AF37]/20 to-[#E5C76B]/10 border border-[#D4AF37]/50 rounded-full text-sm font-medium text-[#E5C76B] shadow-[0_0_10px_rgba(212,175,55,0.2)]">
                      Gavekort: 500 kr
                    </div>
                  </button>
                </div>

                {videoType === "video" && (
                  <div className="animate-in fade-in slide-in-from-top-4 p-8 bg-[#0C0C0C]/80 rounded-2xl border border-[#D4AF37]/30 flex gap-8">
                    <div className="flex-1 border border-dashed border-white/20 rounded-xl p-10 text-center hover:border-[#D4AF37]/50 hover:bg-white/5 transition-all cursor-pointer group">
                      <FileVideo className="mx-auto text-stone-500 group-hover:text-[#D4AF37] transition-colors mb-4 scale-110" size={40} strokeWidth={1.5} />
                      <p className="text-base text-white mb-2 font-medium">Last opp din video</p>
                      <p className="text-sm text-stone-500">MP4, max 200 MB</p>
                    </div>
                    <div className="flex-1 bg-[#D4AF37]/5 border border-[#D4AF37]/20 p-6 rounded-xl flex flex-col justify-center">
                      <h5 className="text-sm font-semibold text-[#D4AF37] uppercase tracking-wider mb-4 flex items-center gap-2">
                        <Sparkles size={16} /> Slik lykkes du
                      </h5>
                      <ul className="text-sm text-stone-300 space-y-3 list-disc pl-5 marker:text-[#D4AF37]">
                        <li>Fil i godt dagslys, gjerne foran et vindu</li>
                        <li>Vis ansiktet ditt tydelig</li>
                        <li>Snakk ærlig om resultatene du har fått</li>
                        <li>Videoen vurderes automatisk av AI</li>
                      </ul>
                    </div>
                  </div>
                )}

                <div className="bg-gradient-to-br from-[#151515] to-[#0C0C0C] p-8 rounded-2xl border border-white/5 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37]/5 rounded-full blur-3xl pointer-events-none"></div>
                  <div className="flex flex-col lg:flex-row items-start gap-8 relative z-10">
                    <div className="w-14 h-14 rounded-full bg-white/5 flex items-center justify-center shrink-0 border border-white/10">
                      <Award className="text-white" size={28} strokeWidth={1.5} />
                    </div>
                    <div className="flex-1">
                      <div className="inline-block px-3 py-1 bg-white/10 rounded-md text-[10px] uppercase tracking-widest font-bold mb-3">Eksklusiv Mulighet</div>
                      <h4 className="font-['Playfair_Display'] text-2xl mb-3 text-white">Bli intervjuet i VG</h4>
                      <p className="text-base text-stone-400 mb-6 leading-relaxed max-w-2xl">
                        Vi ser etter fornøyde kunder til å dele sin historie i en artikkel i VG. 
                        Som takk for hjelpen tilbyr vi et <strong className="text-white font-medium">5000 kr gavekort</strong> eller et årsforbruk av valgfrie produkter.
                      </p>
                      
                      <div className="flex flex-wrap gap-4 mb-6">
                        <button 
                          onClick={() => setVgIntervju(true)}
                          className={`px-8 py-3.5 rounded-xl text-base font-medium transition-all duration-300 ${
                            vgIntervju 
                            ? "bg-[#D4AF37] text-[#1C1C1C] shadow-[0_0_15px_rgba(212,175,55,0.4)]" 
                            : "bg-white/5 text-stone-300 hover:bg-white/10 hover:text-white"
                          }`}
                        >
                          Ja, jeg er interessert
                        </button>
                        <button 
                          onClick={() => setVgIntervju(false)}
                          className={`px-8 py-3.5 rounded-xl text-base font-medium transition-all duration-300 ${
                            !vgIntervju && vgIntervju !== null
                            ? "bg-white/10 text-white" 
                            : "bg-transparent border border-white/10 text-stone-500 hover:border-white/30"
                          }`}
                        >
                          Ellers takk
                        </button>
                      </div>

                      {vgIntervju && (
                        <div className="animate-in fade-in slide-in-from-top-4 grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-white/10">
                          <div>
                            <label className="text-stone-400 text-xs uppercase tracking-widest font-medium block mb-2">Ditt telefonnummer</label>
                            <input 
                              type="tel" 
                              value={telefon}
                              onChange={(e) => setTelefon(e.target.value)}
                              className="w-full bg-[#0C0C0C] border border-white/10 rounded-xl px-5 py-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] focus:bg-[#0C0C0C]/80 transition-colors text-lg"
                              placeholder="+47 ••• •• •••"
                            />
                          </div>
                          <div>
                            <label className="text-stone-400 text-xs uppercase tracking-widest font-medium block mb-2">Foretrukket kontakttid</label>
                            <input 
                              type="text" 
                              value={kontaktTid}
                              onChange={(e) => setKontaktTid(e.target.value)}
                              className="w-full bg-[#0C0C0C] border border-white/10 rounded-xl px-5 py-4 text-white placeholder-stone-600 focus:outline-none focus:border-[#D4AF37] focus:bg-[#0C0C0C]/80 transition-colors text-lg"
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

            {/* Step 5 */}
            {step === 5 && (
              <div className="flex flex-col gap-8 animate-in fade-in slide-in-from-right-8 duration-700">
                <div className="text-center mb-4">
                  <h3 className="font-['Playfair_Display'] text-3xl mb-3 text-white">Klar til å sende?</h3>
                  <p className="text-stone-400">Se over anmeldelsen din før du sender den inn.</p>
                </div>
                
                <div className="bg-[#0C0C0C]/60 p-10 rounded-2xl border border-[#D4AF37]/20 shadow-[0_0_40px_rgba(212,175,55,0.05)]">
                  <div className="space-y-8">
                    <div className="flex items-start justify-between border-b border-white/10 pb-6">
                      <div>
                        <p className="text-xs text-stone-500 uppercase tracking-widest font-medium mb-2">Din Vurdering</p>
                        <p className="font-['Playfair_Display'] text-2xl text-white">{tittel}</p>
                      </div>
                      <div className="flex bg-[#1C1C1C] px-4 py-2 rounded-full border border-white/5">
                        {[1,2,3,4,5].map(s => <Star key={s} size={20} className={s <= totalRating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"} />)}
                      </div>
                    </div>

                    <div className="border-b border-white/10 pb-6">
                      <p className="text-xs text-stone-500 uppercase tracking-widest font-medium mb-3">Anmeldelse</p>
                      <p className="text-stone-200 text-lg italic leading-relaxed">"{anmeldelse}"</p>
                    </div>

                    <div className="border-b border-white/10 pb-6">
                      <p className="text-xs text-stone-500 uppercase tracking-widest font-medium mb-4">Detaljer</p>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                        <div className="bg-[#151515] p-4 rounded-xl border border-white/5">
                          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-bold mb-2">Hudkvalitet</p>
                          <div className="flex">
                            {[1,2,3,4,5].map(s => <Star key={s} size={14} className={s <= hudkvalitet ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"} />)}
                          </div>
                        </div>
                        <div className="bg-[#151515] p-4 rounded-xl border border-white/5">
                          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-bold mb-2">Solbrun farge</p>
                          <div className="flex">
                            {[1,2,3,4,5].map(s => <Star key={s} size={14} className={s <= farge ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-700"} />)}
                          </div>
                        </div>
                        <div className="bg-[#151515] p-4 rounded-xl border border-white/5">
                          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-bold mb-2">Resultater</p>
                          <p className="text-sm font-medium text-white">{hastighet}</p>
                        </div>
                        <div className="bg-[#151515] p-4 rounded-xl border border-white/5">
                          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-bold mb-2">Anbefaler</p>
                          <p className="text-sm font-medium text-white">{anbefalt ? "Ja" : "Nei"}</p>
                        </div>
                      </div>
                    </div>

                    <div className="bg-gradient-to-r from-[#D4AF37]/10 to-transparent p-6 rounded-xl border border-[#D4AF37]/20 flex justify-between items-center">
                      <div>
                        <p className="text-xs text-[#D4AF37] uppercase tracking-widest font-bold mb-1">Din Belønning</p>
                        <p className="text-stone-300 text-sm">Gavekort gyldig hos Ditt Selskap & Virena</p>
                      </div>
                      <div className="text-2xl font-bold text-[#D4AF37] bg-[#1C1C1C] px-6 py-2 rounded-lg border border-[#D4AF37]/30 shadow-lg">
                        {videoType === "video" ? "500 kr" : "100 kr"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Navigation Footer */}
          <div className="flex justify-between items-center mt-10">
            <button 
              onClick={prevStep}
              disabled={step === 1}
              className={`flex items-center gap-2 px-6 py-3 rounded-full text-sm font-medium transition-colors ${
                step === 1 
                ? "text-stone-700 cursor-not-allowed opacity-50" 
                : "text-stone-400 hover:text-white hover:bg-white/5"
              }`}
            >
              <ArrowLeft size={16} /> Tilbake
            </button>

            {step < 5 ? (
              <button 
                onClick={nextStep}
                className="flex items-center gap-3 bg-[#D4AF37] hover:bg-[#E5C76B] text-[#1C1C1C] px-10 py-4 rounded-full font-semibold transition-all duration-300 hover:scale-105 shadow-[0_0_20px_rgba(212,175,55,0.3)]"
              >
                Neste steg <ArrowRight size={18} strokeWidth={2.5} />
              </button>
            ) : (
              <button 
                onClick={() => alert("Review submitted!")}
                className="flex items-center gap-3 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:brightness-110 text-[#1C1C1C] px-12 py-4 rounded-full font-bold transition-all duration-300 hover:scale-105 shadow-[0_0_30px_rgba(212,175,55,0.4)] text-lg"
              >
                <Check size={20} strokeWidth={3} /> Send anmeldelse
              </button>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
