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
              Vi har samlet <strong>21 aktive ingredienser</strong> i én kraftig tablett.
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
                <span>Gluten- og laktosefri</span>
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
                      onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })}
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
                      className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1C1C1C] via-[#252525] to-[#1C1C1C] border border-[#D4AF37]/20 shadow-[0_8px_32px_-8px_rgba(0,0,0,0.4)] hover:shadow-[0_20px_60px_-12px_rgba(212,175,55,0.3)] hover:border-[#D4AF37]/50 transition-all duration-700"
                    >
                      {/* Decorative corner elements */}
                      <div className="absolute top-0 left-0 w-12 h-12 border-t-2 border-l-2 border-[#D4AF37]/40 rounded-tl-2xl" />
                      <div className="absolute top-0 right-0 w-12 h-12 border-t-2 border-r-2 border-[#D4AF37]/40 rounded-tr-2xl" />
                      <div className="absolute bottom-0 left-0 w-12 h-12 border-b-2 border-l-2 border-[#D4AF37]/40 rounded-bl-2xl" />
                      <div className="absolute bottom-0 right-0 w-12 h-12 border-b-2 border-r-2 border-[#D4AF37]/40 rounded-br-2xl" />
                      
                      {/* Subtle gold gradient overlay */}
                      <div className="absolute inset-0 bg-gradient-to-br from-[#D4AF37]/5 via-transparent to-[#D4AF37]/5 opacity-0 group-hover:opacity-100 transition-opacity duration-700" />
                      
                      <div className="relative z-10 p-8 md:p-10">
                        <div className="flex flex-col md:flex-row gap-6 md:gap-8 items-start">
                          {/* Icon Box - Gold accent */}
                          <div className="w-14 h-14 md:w-16 md:h-16 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#B8963C] flex items-center justify-center shrink-0 shadow-lg shadow-[#D4AF37]/20 group-hover:shadow-xl group-hover:shadow-[#D4AF37]/30 group-hover:scale-105 transition-all duration-500">
                            <item.icon size={28} strokeWidth={1.5} className="text-[#1C1C1C]" />
                          </div>
                          
                          <div className="flex-1 min-w-0">
                            {/* Header row */}
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
                              <div>
                                <h3 className="text-xl md:text-2xl font-bold text-white font-serif tracking-tight">{item.name}</h3>
                                <p className="text-[#D4AF37] font-semibold text-sm mt-1">{item.benefit}</p>
                              </div>
                              <span className="inline-flex items-center self-start px-3 py-1.5 rounded-lg bg-[#D4AF37]/10 text-[10px] font-bold text-[#D4AF37] uppercase tracking-wider border border-[#D4AF37]/30 group-hover:bg-[#D4AF37]/20 transition-all duration-300">
                                {item.source}
                              </span>
                            </div>
                            
                            <p className="text-stone-400 leading-relaxed text-[15px] mb-5">
                              {item.description}
                            </p>

                            {/* EFSA claim box - Dark luxury styling */}
                            <div className="relative bg-gradient-to-r from-[#D4AF37]/10 to-transparent rounded-xl p-4 border border-[#D4AF37]/20">
                              <div className="flex items-start gap-3">
                                <div className="bg-gradient-to-br from-[#D4AF37] to-[#B8963C] p-1.5 rounded-full shadow-sm">
                                  <CheckCircle2 size={12} className="text-[#1C1C1C]" />
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-[#D4AF37]/70 uppercase tracking-wider block mb-1">EFSA Godkjent Helsepåstand</span>
                                  <p className="text-sm font-medium text-stone-300 leading-relaxed italic">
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
                    onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })}
                    className="w-full bg-[#1C1C1C] text-white px-8 py-4 rounded-full font-bold text-sm tracking-widest uppercase hover:bg-[#D4AF37] transition-all duration-300 shadow-xl"
                  >
                    Bestill Nå
                  </button>
                </div>
              </div>

            </div>
          </div>
        </section>

        {/* PRODUCT SHOWCASE - Premium Dark Design */}
        <section className="py-24 bg-gradient-to-b from-[#1C1C1C] via-[#252525] to-[#1C1C1C] overflow-hidden relative">
          {/* Decorative elements */}
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[#D4AF37]/30 to-transparent" />
          <div className="absolute bottom-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[#D4AF37]/30 to-transparent" />
          
          <div className="container mx-auto px-4">
            <div className="flex flex-col lg:flex-row items-center gap-16 max-w-6xl mx-auto">
              <motion.div 
                initial={{ opacity: 0, x: -40 }}
                whileInView={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.7 }}
                viewport={{ once: true }}
                className="w-full lg:w-1/2 relative"
              >
                {/* Gold glow effect */}
                <div className="absolute inset-0 bg-[#D4AF37]/20 rounded-full blur-[100px] transform scale-75" />
                <div className="absolute inset-0 bg-[#D4AF37]/10 rounded-full blur-[60px] transform scale-90" />
                <img 
                  src={tabletImage} 
                  alt="Royal Tan Tablet" 
                  className="relative z-10 w-full max-w-md mx-auto rounded-3xl shadow-2xl shadow-black/40 hover:scale-105 transition-transform duration-700"
                />
              </motion.div>
              
              <motion.div 
                initial={{ opacity: 0, x: 40 }}
                whileInView={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.7, delay: 0.2 }}
                viewport={{ once: true }}
                className="w-full lg:w-1/2 space-y-8"
              >
                <div>
                   <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs block mb-3">Hvorfor velge oss?</span>
                   <h2 className="text-3xl md:text-5xl font-serif text-white leading-tight">
                     En enklere vei til <br/><span className="text-[#D4AF37]">drømmehud</span>
                   </h2>
                </div>

                <div className="space-y-5">
                  {[
                    { num: "01", title: "2 tabletter daglig med mat", desc: "En enkel rutine er alt som skal til. Ta 2 tabletter med et måltid for optimal effekt." },
                    { num: "02", title: "Synlig effekt på 4 uker", desc: "De fleste av våre kunder rapporterer om en dypere glød og mykere hud allerede etter første måned." },
                    { num: "03", title: "Trygghet i hver pakke", desc: "Produsert under strenge kvalitetskrav i EU-godkjent GMP-fabrikk. Gluten- og laktosefri." }
                  ].map((item, idx) => (
                    <div key={idx} className="group flex gap-5 p-4 rounded-xl bg-white/5 border border-[#D4AF37]/10 hover:border-[#D4AF37]/30 hover:bg-[#D4AF37]/5 transition-all duration-300">
                      <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-[#D4AF37] to-[#B8963C] flex items-center justify-center shrink-0 text-[#1C1C1C] font-bold text-sm font-mono shadow-lg shadow-[#D4AF37]/20">
                        {item.num}
                      </div>
                      <div>
                        <h4 className="font-bold text-white mb-1 group-hover:text-[#D4AF37] transition-colors">{item.title}</h4>
                        <p className="text-stone-400 text-sm leading-relaxed">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-4">
                  <button onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })} className="inline-flex items-center gap-3 bg-gradient-to-r from-[#D4AF37] to-[#B8963C] text-[#1C1C1C] font-bold px-8 py-4 rounded-full hover:shadow-lg hover:shadow-[#D4AF37]/30 transition-all duration-300 group">
                    Bestill din prøvepakke i dag 
                    <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>
              </motion.div>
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
