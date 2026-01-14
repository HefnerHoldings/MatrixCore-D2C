import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { 
  Sun, 
  ShieldCheck, 
  Sparkles, 
  Clock, 
  CheckCircle2, 
  ArrowRight,
  FlaskConical,
  Zap,
  Leaf,
  Info
} from "lucide-react";
import sandBackgroundVideo from "@assets/generated_videos/super_slow_motion_gentle_wave_on_golden_sand_beach_seamless_loop_style.mp4";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";

export default function HowItWorksPage() {
  
  const steps = [
    {
      step: "01",
      title: "Daglig rutine",
      description: "Ta 2 tabletter daglig sammen med et måltid. Ingrediensene som betakaroten og vitamin E er fettløselige, så litt matfett øker opptaket betraktelig.",
      icon: Clock
    },
    {
      step: "02",
      title: "Oppbyggingsfase",
      description: "De første 3-4 ukene lagres fargestoffene gradvis i underhuden. Dette er grunnmuren for den gylne gløden som varer.",
      icon: Leaf
    },
    {
      step: "03",
      title: "Vedlikehold",
      description: "For å beholde fargen og hudkvaliteten, fortsett med daglig dosering. Mange bruker Royal Tan året rundt for en konstant frisk glød.",
      icon: Sun
    }
  ];

  const scienceBreakdown = [
    {
      category: "Brunfarge & Pigmentering",
      ingredients: [
        {
          name: "Betakaroten",
          dose: "20 mg",
          details: "Et provitamin A som lagres i hudens fettlag. Forskning viser at jevnlig inntak over tid gir huden en gyllen undertone (" + '"golden glow"' + ") som oppfattes som sunnere enn solbrenthet. Vi bruker en kilde fra sort gulrot for en dypere fargenyanse."
        },
        {
          name: "Kobber",
          dose: "1 mg",
          details: "Kobber er helt avgjørende for enzymet tyrosinase, som kroppen bruker for å produsere melanin – ditt naturlige brune pigment. Uten nok kobber stopper pigmenteringen opp."
        },
        {
          name: "L-Tyrosin",
          dose: "Inkludert i kollagen",
          details: "En aminosyre som er selve byggesteinen i melaninproduksjonen. Sammen med kobber gir dette kroppen 'råvarene' den trenger for å bli brun."
        }
      ]
    },
    {
      category: "Opptak & Biotilgjengelighet",
      ingredients: [
        {
          name: "Piperin (Sort pepper)",
          dose: "1.5 mg",
          details: "Kroppen kan ha vanskelig for å ta opp nok næring alene. Piperin er en 'bio-enhancer' som i studier har vist seg å øke opptaket av stoffer som betakaroten med opptil 150-200%."
        },
        {
          name: "MCT-olje & Lecithin",
          dose: "40 mg",
          details: "Betakaroten er fettløselig. Vi har tilsatt lecithin for å sikre at virkestoffene emulgeres og tas opp i tarmen, selv om du spiser et magert måltid."
        }
      ]
    },
    {
      category: "Hudstruktur & Anti-Age",
      ingredients: [
        {
          name: "Kollagen (Type I & III)",
          dose: "300 mg",
          details: "Hydrolysert kollagen fra storfe som bidrar med aminosyrer til hudens bindevev. Hjelper med å opprettholde hudens fuktighet og elastisitet innenfra."
        },
        {
          name: "Vitamin C",
          dose: "200 mg",
          details: "Nødvendig for at kroppen skal kunne danne nytt kollagen. Fungerer også som en kraftig antioksidant som beskytter huden mot skader fra UV-stråler."
        },
        {
          name: "Sink",
          dose: "10 mg",
          details: "Bidrar til normal proteinsyntese og vedlikehold av normal hud. Viktig for hudens evne til å reparere seg selv."
        }
      ]
    }
  ];

  const faqs = [
    {
      question: "Hvor lang tid tar det før jeg ser effekt?",
      answer: "De fleste opplever en synlig endring i hudtonen etter 3-4 uker med daglig bruk. Hudens fornyelsesprosess tar ca. 28 dager, så tålmodighet i starten er nøkkelen."
    },
    {
      question: "Erstatter dette solkrem?",
      answer: "Nei. Betakaroten gir en viss grunnleggende beskyttelse mot oksidativt stress fra solen, men det erstatter ikke SPF. Du må alltid bruke solkrem for å unngå solskader."
    },
    {
      question: "Kan jeg ta mer enn 2 tabletter for raskere effekt?",
      answer: "Vi anbefaler å holde seg til dagsdosen på 2 tabletter. Dette gir optimale nivåer av vitaminer og mineraler. Høyere doser vil ikke nødvendigvis gi raskere farge, men kan føre til at huden får en mer oransje tone."
    },
    {
      question: "Er betakarotenet naturlig?",
      answer: "Ja, vi bruker naturlig betakaroten fra sort gulrot og andre kilder, fremfor billig syntetisk betakaroten. Dette sikrer et bredere spekter av karotenoider."
    },
    {
      question: "Inneholder det allergener?",
      answer: "Produktet er fritt for de vanligste allergenene som gluten, laktose, fisk og skalldyr. Se full ingrediensliste for detaljer."
    }
  ];

  return (
    <div className="min-h-screen bg-stone-50 font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Slik fungerer betakaroten - Vitenskap bak naturlig solbrun hud"
        description="Lær hvordan betakaroten gir deg naturlig gylden brunfarge. Forstå vitenskapen bak Royal Tan, dosering og når du kan forvente resultater. Ta 2 tabletter daglig."
        keywords="hvordan virker betakaroten, betakaroten dosering, betakaroten effekt, naturlig brunfarge vitenskap, Royal Tan hvordan"
        canonicalPath="/slik-fungerer-det"
      />
      <Header />
      
      <main>
        {/* HERO SECTION */}
        <section className="relative pt-32 pb-20 lg:pt-40 lg:pb-32 bg-[#1C1C1C] text-white overflow-hidden">
          <div className="absolute inset-0 opacity-20">
             <video 
               src={sandBackgroundVideo} 
               autoPlay
               loop
               muted
               playsInline
               className="w-full h-full object-cover grayscale"
             />
          </div>
          
          <div className="container mx-auto px-4 relative z-10">
            <div className="max-w-3xl">
              <motion.span 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block"
              >
                Slik fungerer det
              </motion.span>
              <motion.h1 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="text-4xl md:text-6xl font-serif mb-6 leading-tight"
              >
                Optimalisert for <br/> <span className="text-[#D4AF37] italic">maksimalt opptak</span>
              </motion.h1>
              <motion.p 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="text-lg text-gray-400 max-w-xl leading-relaxed"
              >
                Royal Tan™ er ikke bare betakaroten. Det er et komplett system designet for å gi kroppen nøyaktig det den trenger for å bygge farge, beskytte cellene og bevare gløden.
              </motion.p>
            </div>
          </div>
        </section>

        {/* RITUAL SECTION */}
        <section className="py-20 bg-white relative z-20 -mt-10 rounded-t-[2.5rem] border-t border-white/10">
          <div className="container mx-auto px-4">
            <div className="text-center mb-16">
              <h2 className="text-3xl font-serif text-[#1C1C1C]">Din daglige rutine</h2>
              <p className="text-stone-500 mt-2">Enkelt, effektivt og trygt.</p>
            </div>

            <div className="grid md:grid-cols-3 gap-8 max-w-6xl mx-auto">
              {steps.map((step, idx) => (
                <div key={idx} className="relative p-8 rounded-2xl bg-stone-50 border border-stone-100 hover:shadow-lg transition-all group">
                  <div className="absolute top-6 right-6 text-6xl font-serif text-stone-200/50 group-hover:text-[#D4AF37]/10 transition-colors font-bold select-none">
                    {step.step}
                  </div>
                  <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center text-[#D4AF37] shadow-sm mb-6 relative z-10">
                    <step.icon size={24} />
                  </div>
                  <h3 className="text-xl font-bold text-[#1C1C1C] mb-3 relative z-10">{step.title}</h3>
                  <p className="text-stone-600 text-sm leading-relaxed relative z-10">{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SCIENCE DEEP DIVE */}
        <section className="py-24 bg-stone-100">
          <div className="container mx-auto px-4">
            <div className="flex flex-col lg:flex-row gap-16 max-w-7xl mx-auto">
              <div className="lg:w-1/3">
                <div className="sticky top-32">
                  <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Virkestoffer</span>
                  <h2 className="text-4xl font-serif text-[#1C1C1C] mb-6">Hva skjer i kroppen?</h2>
                  <p className="text-stone-600 mb-8 leading-relaxed">
                    Hver ingrediens i Royal Tan er valgt ut basert på dokumentert effekt. Vi bruker biotilgjengelige former som kroppen faktisk klarer å nyttiggjøre seg av.
                  </p>
                  
                  <div className="bg-[#1C1C1C] text-white p-6 rounded-2xl shadow-xl">
                    <div className="flex items-start gap-4">
                      <Zap className="text-[#D4AF37] shrink-0 mt-1" />
                      <div>
                        <h4 className="font-bold text-sm mb-1">Piperin-effekten</h4>
                        <p className="text-xs text-gray-400 leading-relaxed">
                          Vi har tilsatt sort pepper-ekstrakt (Piperin) fordi studier viser at det kan øke opptaket av betakaroten med opptil 150%. Det betyr at du får mer effekt ut av hver milligram.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:w-2/3 space-y-8">
                {scienceBreakdown.map((category, idx) => (
                  <div key={idx} className="bg-white rounded-2xl shadow-sm border border-stone-200 overflow-hidden">
                    <div className="bg-stone-50 px-8 py-4 border-b border-stone-200 flex items-center gap-3">
                      <FlaskConical size={18} className="text-[#D4AF37]" />
                      <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide text-sm">{category.category}</h3>
                    </div>
                    <div className="divide-y divide-stone-100">
                      {category.ingredients.map((ing, i) => (
                        <div key={i} className="p-8 hover:bg-stone-50/50 transition-colors">
                          <div className="flex justify-between items-baseline mb-2">
                            <h4 className="font-serif text-xl text-[#1C1C1C] font-bold">{ing.name}</h4>
                            <span className="text-xs font-mono font-medium text-stone-400 bg-stone-100 px-2 py-1 rounded">{ing.dose}</span>
                          </div>
                          <p className="text-stone-600 text-sm leading-relaxed">
                            {ing.details}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="py-24 bg-white" id="faq">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-16">
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Ofte stilte spørsmål</h2>
              <p className="text-stone-500">Om ingredienser, bruk og effekt.</p>
            </div>

            <div className="grid gap-4">
              {faqs.map((faq, idx) => (
                <div key={idx} className="border border-stone-200 rounded-xl p-6 hover:border-[#D4AF37]/50 transition-colors bg-stone-50/30">
                  <h3 className="font-bold text-[#1C1C1C] mb-2 flex items-center gap-2">
                    <Info size={16} className="text-[#D4AF37]" />
                    {faq.question}
                  </h3>
                  <p className="text-stone-600 text-sm leading-relaxed ml-6">
                    {faq.answer}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
