import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { 
  Sun, 
  ShieldCheck, 
  Sparkles, 
  Droplets, 
  Clock, 
  CheckCircle2, 
  ArrowRight,
  Star,
  Users
} from "lucide-react";
import sandBackgroundVideo from "@assets/generated_videos/super_slow_motion_gentle_wave_on_golden_sand_beach_seamless_loop_style.mp4";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";
import bgCarrot from "@assets/generated_images/black_carrot_betacarotene_texture.png";
import bgCopper from "@assets/generated_images/copper_mineral_luxury_texture.png";
import bgCollagen from "@assets/generated_images/collagen_hydration_texture.png";
import bgZinc from "@assets/generated_images/zinc_and_biotin_texture.png";
import bgVitaminCE from "@assets/generated_images/vitamin_c_and_e_texture.png";
import bgVitaminB from "@assets/generated_images/vitamin_b_complex_texture.png";

export default function BenefitsPage() {
  const ingredients = [
    {
      name: "Betakaroten",
      source: "Fra sort gulrot",
      benefit: "Dypere, varig brunfarge",
      description: "Omdannes til vitamin A i kroppen og stimulerer pigmentproduksjonen (melanin). Kilden fra sort gulrot motvirker den oransje tonen mange frykter.",
      efsa: "Bidrar til å opprettholde normal hud.",
      icon: Sun,
      color: "bg-orange-100/80 text-orange-700",
      bgImage: bgCarrot
    },
    {
      name: "Kobber",
      source: "Cupric gluconate",
      benefit: "Normal hudpigmentering",
      description: "Et essensielt mineral som spiller en nøkkelrolle i kroppens produksjon av melanin – pigmentet som gjør huden brun.",
      efsa: "Bidrar til normal hudpigmentering.",
      icon: Sparkles,
      color: "bg-amber-100/80 text-amber-800",
      bgImage: bgCopper
    },
    {
      name: "Kollagen",
      source: "Type I & III",
      benefit: "Færre rynker & mer spenst",
      description: "Hudens viktigste byggestein. Hjelper med å holde huden stram, fuktig og ungdommelig, og motvirker aldringstegn.",
      efsa: "Strukturell byggestein for hudens styrke.",
      icon: Droplets,
      color: "bg-blue-100/80 text-blue-700",
      bgImage: bgCollagen
    },
    {
      name: "Sink & Biotin",
      source: "Høykonsentrert",
      benefit: "Sterkere hår & negler",
      description: "Den ultimate kombinasjonen for skjønnhet. Styrker håret fra roten og gjør neglene mindre utsatt for å knekke.",
      efsa: "Bidrar til å opprettholde normalt hår og negler.",
      icon: ShieldCheck,
      color: "bg-purple-100/80 text-purple-700",
      bgImage: bgZinc
    },
    {
      name: "Vitamin C & E",
      source: "Antioksidanter",
      benefit: "Beskytter mot solskader",
      description: "Beskytter cellene mot oksidativt stress (frie radikaler) fra UV-stråling, som er hovedårsaken til tidlig aldring av huden.",
      efsa: "Beskytter cellene mot oksidativt stress.",
      icon: ShieldCheck,
      color: "bg-green-100/80 text-green-700",
      bgImage: bgVitaminCE
    },
    {
      name: "B-Vitaminer",
      source: "Fullspekket kompleks",
      benefit: "Energi & hudhelse",
      description: "Inneholder B1, B2, B3, B5, B6, B12 og Folsyre som jobber sammen for sunn hud og normal energiomsetning.",
      efsa: "Bidrar til å redusere tretthet og utmattelse.",
      icon: Clock,
      color: "bg-pink-100/80 text-pink-700",
      bgImage: bgVitaminB
    }
  ];

  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Slik fungerer Royal Tan - 21 aktive ingredienser for hud, hår og negler"
        description="Oppdag hvordan Royal Tan betakaroten fungerer. Fra Black Carrot for naturlig brunfarge til kollagen, sink og biotin for sterkere hår og negler. Vitenskapelig dokumentert."
        keywords="slik fungerer betakaroten, betakaroten ingredienser, black carrot, kollagen kosttilskudd, biotin hår, sink hud, naturlig brunfarge"
        canonicalPath="/fordeler"
      />
      <Header />
      
      <main>
        {/* HERO SECTION */}
        <section className="relative pt-32 pb-20 lg:pt-48 lg:pb-32 overflow-hidden">
          <div className="absolute inset-0 z-0">
             <video 
               src={sandBackgroundVideo} 
               autoPlay
               loop
               muted
               playsInline
               className="w-full h-full object-cover opacity-60"
             />
             <div className="absolute inset-0 bg-gradient-to-b from-white/90 via-white/40 to-white" />
          </div>

          <div className="container mx-auto px-4 relative z-10 text-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2 bg-[#D4AF37]/10 text-[#D4AF37] px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest mb-6"
            >
              <Star size={12} fill="currentColor" />
              <span>Norges mest komplette solprodukt</span>
            </motion.div>
            
            <motion.h1 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-4xl md:text-6xl lg:text-7xl font-serif text-[#1C1C1C] mb-6 leading-[1.1]"
            >
              Mer enn bare <br/> <span className="text-[#D4AF37] italic">brunfarge</span>
            </motion.h1>
            
            <motion.p 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="text-lg md:text-xl text-stone-600 max-w-2xl mx-auto mb-10 leading-relaxed"
            >
              Royal Tan™ er utviklet for deg som ikke vil velge mellom en dyp brunfarge og sunn hud. 
              Vi har samlet <strong>12 aktive ingredienser</strong> i én kraftig tablett.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="flex flex-col sm:flex-row items-center justify-center gap-4 text-sm font-medium text-stone-500"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-[#D4AF37]" />
                <span>Dokumentert effekt</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-[#D4AF37]" />
                <span>Norskprodusert</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-[#D4AF37]" />
                <span>100% Vegansk</span>
              </div>
            </motion.div>
          </div>
        </section>

        {/* INGREDIENT BREAKDOWN - HIGH END REDESIGN */}
        <section className="py-24 bg-stone-50" id="ingredients">
          <div className="container mx-auto px-4">
            <div className="flex flex-col lg:flex-row gap-16 max-w-7xl mx-auto">
              
              {/* Sticky Left Column */}
              <div className="lg:w-1/3 lg:h-[calc(100vh-100px)] lg:sticky lg:top-24 flex flex-col justify-center">
                <motion.div
                  initial={{ opacity: 0, x: -20 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                >
                  <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Formuleringen</span>
                  <h2 className="text-4xl md:text-5xl font-serif text-[#1C1C1C] mb-6 leading-tight">
                    Vitenskapen <br/> bak <span className="italic text-[#D4AF37]">gløden</span>
                  </h2>
                  <p className="text-stone-600 mb-8 text-lg leading-relaxed">
                    Vi har samlet markedets mest potente ingredienser i én tablett. Sammensatt av ernæringseksperter for maksimalt opptak og dokumentert effekt.
                  </p>
                  
                  <div className="hidden lg:block">
                    <button 
                      onClick={() => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' })}
                      className="bg-[#1C1C1C] text-white px-8 py-4 rounded-full font-bold text-sm tracking-widest uppercase hover:bg-[#D4AF37] transition-all duration-300 shadow-xl hover:shadow-2xl hover:-translate-y-1 flex items-center gap-2"
                    >
                      Start din reise <ArrowRight size={16} />
                    </button>
                    <p className="mt-4 text-xs text-stone-400">14 dagers angrerett • Fri frakt</p>
                  </div>
                </motion.div>
              </div>

              {/* Scrollable Right Column */}
              <div className="lg:w-2/3">
                <div className="grid gap-6">
                  {ingredients.map((item, idx) => (
                    <motion.div
                      key={item.name}
                      initial={{ opacity: 0, y: 30 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.1, duration: 0.5 }}
                      viewport={{ once: true, margin: "-100px" }}
                      className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-white via-white to-stone-50/50 border border-stone-200/60 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.08)] hover:shadow-[0_20px_50px_-12px_rgba(212,175,55,0.25)] hover:border-[#D4AF37]/40 transition-all duration-700"
                    >
                      {/* Premium gold accent line */}
                      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#D4AF37]/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                      
                      {/* Subtle corner glow on hover */}
                      <div className="absolute -top-20 -right-20 w-40 h-40 bg-[#D4AF37]/10 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-700" />
                      
                      <div className="relative z-10 p-8 md:p-10">
                        <div className="flex flex-col md:flex-row gap-6 md:gap-8 items-start">
                          {/* Icon Box - Refined */}
                          <div className={`w-14 h-14 md:w-16 md:h-16 rounded-xl ${item.color} flex items-center justify-center shrink-0 shadow-lg group-hover:shadow-xl group-hover:scale-105 transition-all duration-500 ring-2 ring-white/50`}>
                            <item.icon size={28} strokeWidth={1.5} />
                          </div>
                          
                          <div className="flex-1 min-w-0">
                            {/* Header row */}
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
                              <div>
                                <h3 className="text-xl md:text-2xl font-bold text-[#1C1C1C] font-serif tracking-tight">{item.name}</h3>
                                <p className="text-[#D4AF37] font-semibold text-sm mt-1">{item.benefit}</p>
                              </div>
                              <span className="inline-flex items-center self-start px-3 py-1.5 rounded-lg bg-[#1C1C1C]/5 text-[10px] font-bold text-stone-600 uppercase tracking-wider border border-stone-200/50 group-hover:bg-[#D4AF37]/10 group-hover:text-[#1C1C1C] group-hover:border-[#D4AF37]/30 transition-all duration-300">
                                {item.source}
                              </span>
                            </div>
                            
                            <p className="text-stone-600 leading-relaxed text-[15px] mb-5">
                              {item.description}
                            </p>

                            {/* EFSA claim box - Premium styling */}
                            <div className="relative bg-gradient-to-r from-green-50/80 to-emerald-50/50 rounded-xl p-4 border border-green-200/50 group-hover:border-green-300/60 transition-colors">
                              <div className="flex items-start gap-3">
                                <div className="bg-gradient-to-br from-green-500 to-emerald-600 p-1.5 rounded-full shadow-sm">
                                  <CheckCircle2 size={12} className="text-white" />
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-green-700/70 uppercase tracking-wider block mb-1">EFSA Godkjent Helsepåstand</span>
                                  <p className="text-sm font-medium text-green-900/80 leading-relaxed">
                                    "{item.efsa}"
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>
                
                {/* Mobile CTA */}
                <div className="mt-12 lg:hidden text-center">
                  <button 
                    onClick={() => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' })}
                    className="w-full bg-[#1C1C1C] text-white px-8 py-4 rounded-full font-bold text-sm tracking-widest uppercase hover:bg-[#D4AF37] transition-all duration-300 shadow-xl"
                  >
                    Bestill Nå
                  </button>
                </div>
              </div>

            </div>
          </div>
        </section>

        {/* PRODUCT SHOWCASE (Replacing TabletShowcase with something more integrated) */}
        <section className="py-24 bg-white overflow-hidden">
          <div className="container mx-auto px-4">
            <div className="flex flex-col md:flex-row items-center gap-16 max-w-6xl mx-auto">
              <div className="w-full md:w-1/2 relative">
                <div className="absolute inset-0 bg-[#D4AF37]/5 rounded-full blur-3xl transform scale-90" />
                <img 
                  src={tabletImage} 
                  alt="Royal Tan Tablet" 
                  className="relative z-10 w-full max-w-md mx-auto rounded-3xl shadow-2xl rotate-3 hover:rotate-0 transition-transform duration-700"
                />
              </div>
              
              <div className="w-full md:w-1/2 space-y-8">
                <div>
                   <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm block mb-2">Hvorfor velge oss?</span>
                   <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] leading-tight">
                     En enklere vei til <br/>drømmehud
                   </h2>
                </div>

                <div className="space-y-6">
                  <div className="flex gap-4">
                    <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center shrink-0 text-[#1C1C1C] font-bold text-xl font-serif">1</div>
                    <div>
                      <h4 className="font-bold text-[#1C1C1C] mb-1">Kun 1 tablett daglig</h4>
                      <p className="text-stone-600 text-sm">Glem kompliserte rutiner. En liten tablett om dagen er alt som skal til for å dekke dagsbehovet.</p>
                    </div>
                  </div>
                  
                  <div className="flex gap-4">
                    <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center shrink-0 text-[#1C1C1C] font-bold text-xl font-serif">2</div>
                    <div>
                      <h4 className="font-bold text-[#1C1C1C] mb-1">Synlig effekt på 4 uker</h4>
                      <p className="text-stone-600 text-sm">De fleste av våre kunder rapporterer om en dypere glød og mykere hud allerede etter første måned.</p>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center shrink-0 text-[#1C1C1C] font-bold text-xl font-serif">3</div>
                    <div>
                      <h4 className="font-bold text-[#1C1C1C] mb-1">Trygghet i hver pakke</h4>
                      <p className="text-stone-600 text-sm">Produsert under strenge kvalitetskrav i Norge. Ingen skjulte tilsetningsstoffer.</p>
                    </div>
                  </div>
                </div>

                <div className="pt-4">
                  <button onClick={() => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' })} className="inline-flex items-center gap-2 text-[#1C1C1C] font-bold border-b-2 border-[#D4AF37] pb-1 hover:text-[#D4AF37] transition-colors">
                    Bestill din prøvepakke i dag <ArrowRight size={18} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SOCIAL PROOF BANNER */}
        <section className="bg-[#1C1C1C] py-16 text-white text-center">
          <div className="container mx-auto px-4">
             <div className="flex flex-col items-center gap-4 mb-8">
               <div className="flex gap-1 text-[#D4AF37]">
                 {[1,2,3,4,5].map(i => <Star key={i} size={24} fill="currentColor" />)}
               </div>
               <h3 className="text-2xl font-serif">"Endelig et produkt som holder det det lover"</h3>
             </div>
             
             <div className="grid grid-cols-2 md:grid-cols-4 gap-8 max-w-4xl mx-auto border-t border-white/10 pt-8">
                <div className="text-center">
                  <div className="text-3xl font-bold text-[#D4AF37] mb-1">4.8/5</div>
                  <div className="text-xs text-gray-400 uppercase tracking-widest">Gjennomsnitt</div>
                </div>
                <div className="text-center">
                  <div className="text-3xl font-bold text-[#D4AF37] mb-1">15k+</div>
                  <div className="text-xs text-gray-400 uppercase tracking-widest">Fornøyde kunder</div>
                </div>
                <div className="text-center">
                  <div className="text-3xl font-bold text-[#D4AF37] mb-1">100%</div>
                  <div className="text-xs text-gray-400 uppercase tracking-widest">Fornøydgaranti</div>
                </div>
                <div className="text-center">
                  <div className="text-3xl font-bold text-[#D4AF37] mb-1">24t</div>
                  <div className="text-xs text-gray-400 uppercase tracking-widest">Levering</div>
                </div>
             </div>
          </div>
        </section>

        {/* ORDER SECTION */}
        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
