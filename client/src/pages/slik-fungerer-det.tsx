import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { Link } from "wouter";
import { 
  Sun, 
  Clock, 
  CheckCircle2, 
  Leaf,
  Info,
  Calendar,
  Droplets,
  Sparkles,
  Zap
} from "lucide-react";
import tannedSkinVideo from "@assets/generated_videos/tanned_skin_sunlight.mp4";
import { PageContentSection } from "@/components/PageContentSection";

export default function SlikFungererDetPage() {
  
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

  const timeline = [
    {
      week: "Uke 1-2",
      title: "Oppstart",
      description: "Kroppen begynner å absorbere og lagre betakaroten i underhuden. Kobber støtter oppbyggingen av melaninlagre. Du vil kanskje ikke se synlige endringer ennå, men mange merker at neglene føles sterkere."
    },
    {
      week: "Uke 3-4",
      title: "Første resultater",
      description: "De fleste opplever en merkbar endring i hudtonen. Huden får en varmere, mer gyllen undertone. Mange rapporterer også om sterkere og mer glansfullt hår."
    },
    {
      week: "Uke 5-6",
      title: "Full effekt",
      description: "Betakarotenlagrene i huden er fullt oppbygget, og melaninproduksjonen er optimalisert. Du har nå en naturlig, jevn glød – og ved soleksponering blir du raskere og dypere brun."
    },
    {
      week: "Vedlikehold",
      title: "Kontinuerlig bruk",
      description: "Fortsett med daglig dosering for å opprettholde fargen, sterkere negler og glansfullt hår. Mange bruker Royal Tan hele året for en konstant sunn glød."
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
      question: "Hva skjer hvis jeg glemmer å ta tablettene en dag?",
      answer: "Ingen fare! Ta bare den vanlige dosen neste dag. Betakaroten lagres i kroppen, så en dag uten påvirker ikke resultatet nevneverdig."
    },
    {
      question: "Kan jeg bruke Royal Tan hele året?",
      answer: "Ja, absolutt! Mange bruker Royal Tan gjennom hele året for å opprettholde en sunn glød, spesielt gjennom vinterhalvåret når huden ofte blir blek."
    }
  ];

  return (
    <div className="min-h-screen bg-stone-50 font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Slik fungerer Royal Tan - Daglig rutine og forventet resultat"
        description="Lær hvordan du bruker Royal Tan for best resultat. Ta 2 tabletter daglig med mat. Se når du kan forvente synlige resultater og hvordan du vedlikeholder gløden."
        keywords="hvordan bruke royal tan, betakaroten dosering, når ser jeg effekt, daglig rutine kosttilskudd"
        canonicalPath="/slik-fungerer-det"
      />
      <Header />
      
      <main>
        {/* HERO SECTION */}
        <section className="relative pt-32 pb-20 lg:pt-40 lg:pb-32 bg-[#1C1C1C] text-white overflow-hidden">
          <div className="absolute inset-0 opacity-20">
             <video 
               src={tannedSkinVideo} 
               autoPlay
               loop
               muted
               playsInline
               className="w-full h-full object-cover"
             />
          </div>
          
          <div className="container mx-auto px-4 relative z-10">
            <div className="max-w-3xl">
              <motion.span 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block"
              >
                Din guide
              </motion.span>
              <motion.h1 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="text-4xl md:text-6xl font-serif mb-6 leading-tight"
              >
                Slik fungerer <br/> <span className="text-[#D4AF37] italic">Royal Tan</span>
              </motion.h1>
              <motion.p 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="text-lg text-gray-400 max-w-xl leading-relaxed"
              >
                En enkel daglig rutine som gir deg naturlig glød – og raskere, dypere brunfarge når du er i solen. Lær hvordan du får best mulig resultat.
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
                <div key={idx} data-testid={`step-card-${idx}`} className="relative p-8 rounded-2xl bg-stone-50 border border-stone-100 hover:shadow-lg transition-all group">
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

        {/* Timeline */}
        <section className="py-20 bg-stone-100">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-16">
              <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Forventet resultat</span>
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Når ser du effekt?</h2>
              <p className="text-stone-600">En realistisk tidslinje for din transformasjon</p>
            </div>

            <div className="space-y-6">
              {timeline.map((item, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, x: -20 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.1 }}
                  className="flex gap-6 items-start"
                >
                  <div className="shrink-0 w-24 text-right">
                    <span className="text-sm font-bold text-[#D4AF37]">{item.week}</span>
                  </div>
                  <div className="w-4 h-4 rounded-full bg-[#D4AF37] shrink-0 mt-1 relative">
                    {idx < timeline.length - 1 && (
                      <div className="absolute top-4 left-1/2 -translate-x-1/2 w-0.5 h-16 bg-[#D4AF37]/20" />
                    )}
                  </div>
                  <div className="bg-white rounded-xl p-6 border border-stone-200 flex-1">
                    <h3 className="font-bold text-stone-900 mb-2">{item.title}</h3>
                    <p className="text-stone-600 text-sm leading-relaxed">{item.description}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Anbefalt bruk */}
        <section className="py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-12">
              <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Anbefalt bruk</span>
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Slik tar du Royal Tan</h2>
            </div>

            <div className="bg-stone-50 rounded-2xl p-8 md:p-10 border border-stone-200">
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

        {/* Sun exposure section */}
        <section className="py-16 bg-[#1C1C1C] text-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="grid md:grid-cols-2 gap-12 items-center">
              <div>
                <div className="w-14 h-14 rounded-xl bg-[#D4AF37]/20 flex items-center justify-center mb-6">
                  <Sun className="w-7 h-7 text-[#D4AF37]" />
                </div>
                <h2 className="font-serif text-3xl mb-4">Raskere og dypere brun i solen</h2>
                <p className="text-stone-300 leading-relaxed mb-4">
                  Når huden eksponeres for solstråler, aktiveres melaninproduksjonen. Royal Tan forsterker denne effekten: Kobber bidrar til normal hudpigmentering, mens betakaroten lagres i huden og gir en gyllen undertone.
                </p>
                <p className="text-stone-300 leading-relaxed mb-4">
                  Resultatet? Du blir raskere brun, fargen blir dypere og mer jevn – og holder seg lenger. Bruk alltid solkrem for å beskytte huden.
                </p>
                <Link href="/teknologi">
                  <span data-testid="link-teknologi-science" className="inline-flex items-center gap-2 text-[#D4AF37] text-sm font-medium hover:underline cursor-pointer">
                    Les mer om vitenskapen bak Royal Tan →
                  </span>
                </Link>
              </div>
              <div className="bg-gradient-to-br from-[#2A2A2A] to-[#1C1C1C] rounded-2xl p-8 border border-stone-700">
                <h3 className="font-semibold text-white mb-4 flex items-center gap-2">
                  <Zap className="w-5 h-5 text-[#D4AF37]" />
                  Slik bygges melaninlagrene
                </h3>
                <ul className="space-y-3 text-sm">
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">1</span>
                    </div>
                    <span className="text-stone-300">Kobber aktiverer enzymet tyrosinase</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">2</span>
                    </div>
                    <span className="text-stone-300">Tyrosinase omdanner tyrosin til melanin</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">3</span>
                    </div>
                    <span className="text-stone-300">Melanin lagres i huden og gir naturlig brunfarge</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">4</span>
                    </div>
                    <span className="text-stone-300">Solstråler forsterker og aktiverer prosessen</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Tips */}
        <section className="py-16 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-12">
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Tips for best resultat</h2>
            </div>

            <div className="grid md:grid-cols-4 gap-6">
              <div className="bg-white rounded-xl p-6 border border-stone-200">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                  <Droplets className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <h3 className="font-bold text-stone-900 mb-2">Ta med mat</h3>
                <p className="text-stone-600 text-sm">Betakaroten er fettløselig. Et måltid med litt fett øker opptaket betydelig.</p>
              </div>
              <div className="bg-white rounded-xl p-6 border border-stone-200">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                  <Calendar className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <h3 className="font-bold text-stone-900 mb-2">Vær konsekvent</h3>
                <p className="text-stone-600 text-sm">Daglig inntak er nøkkelen. Sett en påminnelse hvis du glemmer.</p>
              </div>
              <div className="bg-white rounded-xl p-6 border border-stone-200">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                  <Sun className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <h3 className="font-bold text-stone-900 mb-2">Sol forsterker</h3>
                <p className="text-stone-600 text-sm">Soleksponering aktiverer melaninproduksjonen og gir dypere farge.</p>
              </div>
              <div className="bg-white rounded-xl p-6 border border-stone-200">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                  <Sparkles className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <h3 className="font-bold text-stone-900 mb-2">Gi det tid</h3>
                <p className="text-stone-600 text-sm">Full effekt tar 4-6 uker. Resultatene er verdt ventetiden.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Link to Virkestoffer */}
        <section className="py-16 bg-white">
          <div className="container mx-auto px-4 max-w-4xl text-center">
            <h2 className="font-serif text-2xl text-stone-900 mb-4">Mer enn bare brunfarge</h2>
            <p className="text-stone-600 mb-6 max-w-2xl mx-auto">
              Royal Tan inneholder hele <Link href="/virkestoffer"><span className="text-[#D4AF37] font-semibold hover:underline cursor-pointer">21 aktive virkestoffer</span></Link> for helhetlig finere hud, sterkere hår og negler. Biotin, sink og kollagen jobber sammen for synlige resultater innenfra.
            </p>
            <Link href="/virkestoffer">
              <span data-testid="link-virkestoffer-cta" className="inline-flex items-center gap-2 bg-[#D4AF37] text-black font-semibold px-6 py-3 rounded-full hover:bg-[#C4A035] transition-colors cursor-pointer">
                Se alle virkestoffer
                <Sparkles className="w-4 h-4" />
              </span>
            </Link>
          </div>
        </section>

        {/* FAQ */}
        <section className="py-24 bg-white" id="faq">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-16">
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Ofte stilte spørsmål</h2>
              <p className="text-stone-500">Om bruk og forventet resultat.</p>
            </div>

            <div className="grid gap-4">
              {faqs.map((faq, idx) => (
                <div key={idx} data-testid={`faq-item-${idx}`} className="border border-stone-200 rounded-xl p-6 hover:border-[#D4AF37]/50 transition-colors bg-stone-50/30">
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
            
            <div className="mt-12 text-center">
              <p className="text-stone-600 mb-4">
                Mange starter med en prøvepakke av <a href="https://royaltan.no" className="text-[#D4AF37] font-semibold hover:underline">betakaroten fra Royal Tan</a> for å teste effekten selv.
              </p>
            </div>
          </div>
        </section>

        <OrderSection />
        <PageContentSection path="/slik-fungerer-det" />
      </main>

      <Footer />
    </div>
  );
}
