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
          details: "Et provitamin A som lagres i hudens fettlag. Forskning viser at jevnlig inntak over tid gir huden en gyllen undertone som oppfattes som sunnere enn solbrenthet."
        },
        {
          name: "Kobber",
          dose: "1 mg (100%)",
          details: "Kobber er helt avgjørende for enzymet tyrosinase, som kroppen bruker for å produsere melanin – ditt naturlige brune pigment."
        }
      ]
    },
    {
      category: "Opptak & Biotilgjengelighet",
      ingredients: [
        {
          name: "Piperin (Sort pepper)",
          dose: "1,5 mg",
          details: "En 'bio-enhancer' som i studier har vist seg å øke opptaket av stoffer som betakaroten med opptil 150-200%."
        },
        {
          name: "Lecithin",
          dose: "40 mg",
          details: "Betakaroten er fettløselig. Lecithin sikrer at virkestoffene emulgeres og tas opp i tarmen, selv om du spiser et magert måltid."
        },
        {
          name: "Kolinbitartrat",
          dose: "83 mg",
          details: "Støtter cellemembranene og bidrar til normal fettmetabolisme i kroppen."
        }
      ]
    },
    {
      category: "Hudstruktur & Anti-Age",
      ingredients: [
        {
          name: "Kollagen",
          dose: "300 mg",
          details: "Hydrolysert kollagen som bidrar med aminosyrer til hudens bindevev. Hjelper med å opprettholde hudens fuktighet og elastisitet innenfra."
        },
        {
          name: "Vitamin C",
          dose: "200 mg (250%)",
          details: "Nødvendig for at kroppen skal kunne danne nytt kollagen. Fungerer også som en kraftig antioksidant som beskytter huden mot UV-skader."
        },
        {
          name: "Vitamin E",
          dose: "12 mg (100%)",
          details: "En kraftig antioksidant som beskytter cellene mot oksidativt stress og bidrar til å bevare hudens ungdommelighet."
        },
        {
          name: "Sink",
          dose: "10 mg (100%)",
          details: "Bidrar til normal proteinsyntese og vedlikehold av normal hud. Viktig for hudens evne til å reparere seg selv."
        }
      ]
    },
    {
      category: "B-vitaminkompleks",
      ingredients: [
        {
          name: "Vitamin B3 (Niacin)",
          dose: "16 mg (100%)",
          details: "Bidrar til normal funksjon av huden og nervesystemet. Støtter energiomsetningen i kroppen."
        },
        {
          name: "Vitamin B5 (Pantotensyre)",
          dose: "6 mg (100%)",
          details: "Viktig for syntese og metabolisme av steroidhormoner, vitamin D og nevrotransmittere."
        },
        {
          name: "Vitamin B6",
          dose: "1,4 mg (100%)",
          details: "Bidrar til normal proteinsyntese og energiomsetning. Viktig for immunforsvaret."
        },
        {
          name: "Vitamin B2 (Riboflavin)",
          dose: "1,4 mg (100%)",
          details: "Bidrar til å opprettholde normal hud og syn. Støtter cellenes energiproduksjon."
        },
        {
          name: "Vitamin B1 (Tiamin)",
          dose: "1,1 mg (100%)",
          details: "Viktig for normal energiomsetning og nervesystemets funksjon."
        },
        {
          name: "Folsyre",
          dose: "200 µg (100%)",
          details: "Bidrar til normal celledeling og aminosyresyntese. Viktig for dannelse av nye celler."
        },
        {
          name: "Biotin",
          dose: "200 µg (100%)",
          details: "Bidrar til vedlikehold av normalt hår og hud. Essensielt for hår- og negle-helse."
        },
        {
          name: "Vitamin B12",
          dose: "10 µg (100%)",
          details: "Bidrar til normal dannelse av røde blodceller og reduserer tretthet og utmattelse."
        }
      ]
    },
    {
      category: "Mineraler & Sporstoffer",
      ingredients: [
        {
          name: "Mangan",
          dose: "2 mg (100%)",
          details: "Bidrar til normal dannelse av bindevev og beskytter cellene mot oksidativt stress."
        },
        {
          name: "Selen",
          dose: "100 µg (100%)",
          details: "En viktig antioksidant som beskytter cellene mot oksidativt stress og støtter immunforsvaret."
        },
        {
          name: "Jod",
          dose: "100 µg (100%)",
          details: "Bidrar til normal funksjon av skjoldbruskkjertelen og normal hudtilstand."
        },
        {
          name: "Krom",
          dose: "40 µg (100%)",
          details: "Bidrar til normalt stoffskifte av makronæringsstoffer og opprettholdelse av normalt blodsukker."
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
        title="Virkestoffer i Royal Tan - Vitenskap bak naturlig solbrun hud"
        description="Se alle virkestoffene i Royal Tan. Forstå vitenskapen bak betakaroten, dosering og når du kan forvente resultater. Ta 2 tabletter daglig."
        keywords="virkestoffer betakaroten, betakaroten dosering, betakaroten effekt, naturlig brunfarge vitenskap, Royal Tan ingredienser"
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
               className="w-full h-full object-cover sepia"
             />
          </div>
          
          <div className="container mx-auto px-4 relative z-10">
            <div className="max-w-3xl">
              <motion.span 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block"
              >
                Virkestoffer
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

        {/* Anbefalt bruk */}
        <section className="py-20 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-12">
              <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Anbefalt bruk</span>
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Slik tar du Royal Tan</h2>
            </div>

            <div className="bg-white rounded-2xl p-8 md:p-10 border border-stone-200 shadow-sm">
              <div className="grid md:grid-cols-2 gap-8">
                <div>
                  <h3 className="font-semibold text-stone-900 mb-4 flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-[#D4AF37] flex items-center justify-center">
                      <span className="text-sm text-black font-bold">2</span>
                    </div>
                    Daglig dose
                  </h3>
                  <p className="text-stone-600 leading-relaxed mb-4">
                    Anbefalt daglig dose: <strong>2 tabletter</strong>. Tas med mat for best opptak av fettløselige vitaminer som betakaroten og vitamin E.
                  </p>
                  <p className="text-stone-600 leading-relaxed">
                    Boksen inneholder 60 tabletter som tilsvarer en måneds forbruk. Anbefalt daglig dose bør ikke overskrides.
                  </p>
                </div>
                <div>
                  <h3 className="font-semibold text-stone-900 mb-4 flex items-center gap-2">
                    <Info size={18} className="text-[#D4AF37]" />
                    Viktig informasjon
                  </h3>
                  <ul className="text-stone-600 text-sm leading-relaxed space-y-2">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 size={16} className="text-green-600 mt-0.5 shrink-0" />
                      <span>Kosttilskudd erstatter ikke et variert og balansert kosthold</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 size={16} className="text-green-600 mt-0.5 shrink-0" />
                      <span>Ikke anbefalt for gravide eller ammende uten legesamtale</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 size={16} className="text-green-600 mt-0.5 shrink-0" />
                      <span>Kontakt lege hvis du bruker medisiner</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 size={16} className="text-green-600 mt-0.5 shrink-0" />
                      <span>Ikke beregnet for personer under 18 år</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 size={16} className="text-green-600 mt-0.5 shrink-0" />
                      <span>Oppbevares kjølig og tørt, utilgjengelig for barn</span>
                    </li>
                  </ul>
                </div>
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
