import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Zap, Check, ChevronDown, Beaker, Atom, Sparkles, Shield } from "lucide-react";
import { Link } from "wouter";
import absorptionImage from "@assets/generated_images/golden_molecular_absorption_visualization.webp";
import heroBgImage from "@assets/generated_images/subtle_golden_light_rays_luxury.webp";

export default function MaksimalOpptakPage() {
  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead
        title="Maksimal Opptak | Høykonsentrert Betakaroten - Royal Tan"
        description="Oppdag hvordan Royal Tan sin unike formel med høykonsentrert betakaroten og kobber gir optimal pigmentering og maksimalt opptak i kroppen."
        keywords="betakaroten opptak, kobber pigmentering, høykonsentrert betakaroten, royal tan formel, bioavailability"
        canonicalPath="/maksimal-opptak"
      />

      <Header />

      <main className="pt-32">
        {/* Hero Section */}
        <section className="relative bg-gradient-to-b from-[#1C1C1C] to-[#2A2A2A] text-white py-20 md:py-32 overflow-hidden">
          <div className="absolute inset-0 opacity-25">
            <img 
              src={heroBgImage} 
              alt="" 
              className="w-full h-full object-cover"
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/60 via-transparent to-[#1C1C1C]/70" />
          
          <div className="container mx-auto px-4 relative z-10">
            <Link href="/" className="inline-flex items-center gap-2 text-stone-400 hover:text-white mb-8 transition-colors">
              <ArrowLeft size={16} />
              <span className="text-sm">Tilbake til forsiden</span>
            </Link>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-3xl"
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Premium Egenskap
              </span>
              <h1 className="font-serif text-4xl md:text-6xl mb-6 leading-tight">
                Maksimal <span className="text-[#D4AF37]">Opptak</span>
              </h1>
              <p className="text-xl text-stone-300 leading-relaxed">
                Høykonsentrert kilde til betakaroten kombinert med kobber for optimal pigmentering. Vår unike formel sikrer at kroppen din absorberer og utnytter hvert milligram.
              </p>
            </motion.div>
          </div>
        </section>

        {/* Main Content */}
        <section className="py-16 md:py-24 bg-white">
          <div className="container mx-auto px-4">
            <div className="grid lg:grid-cols-2 gap-16 items-center">
              <motion.div
                initial={{ opacity: 0, x: -30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
              >
                <img 
                  src={absorptionImage} 
                  alt="Molekylær absorpsjon visualisering" 
                  className="rounded-2xl shadow-xl w-full"
                />
              </motion.div>

              <motion.div
                initial={{ opacity: 0, x: 30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                className="space-y-8"
              >
                <div>
                  <h2 className="font-serif text-3xl md:text-4xl text-[#1C1C1C] mb-4">
                    Hvorfor opptak er viktig
                  </h2>
                  <p className="text-stone-600 text-lg leading-relaxed">
                    Det handler ikke bare om hvor mye betakaroten du tar inn – det handler om hvor mye kroppen din faktisk absorberer. Royal Tan er utviklet med fokus på bioavailability, slik at du får maksimal effekt av hver eneste tablett.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="flex items-start gap-4 p-4 bg-stone-50 rounded-xl">
                    <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0">
                      <Beaker className="text-[#D4AF37]" size={20} />
                    </div>
                    <div>
                      <h3 className="font-medium text-[#1C1C1C] mb-1">20 mg Betakaroten</h3>
                      <p className="text-stone-600 text-sm">Høykonsentrert dose fra naturlige kilder for optimal effekt.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-4 p-4 bg-stone-50 rounded-xl">
                    <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0">
                      <Atom className="text-[#D4AF37]" size={20} />
                    </div>
                    <div>
                      <h3 className="font-medium text-[#1C1C1C] mb-1">Kobber for pigmentering</h3>
                      <p className="text-stone-600 text-sm">Kobber bidrar til normal pigmentering av hud og hår ifølge EFSA.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-4 p-4 bg-stone-50 rounded-xl">
                    <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0">
                      <Zap className="text-[#D4AF37]" size={20} />
                    </div>
                    <div>
                      <h3 className="font-medium text-[#1C1C1C] mb-1">Synergistisk formel</h3>
                      <p className="text-stone-600 text-sm">Ingrediensene jobber sammen for å maksimere absorpsjon og effekt.</p>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Science Section */}
        <section className="py-16 md:py-24 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="text-center mb-12"
            >
              <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Vitenskapelig Grunnlag</span>
              <h2 className="font-serif text-3xl md:text-4xl text-[#1C1C1C] mb-6">
                Slik fungerer optimal absorpsjon
              </h2>
            </motion.div>

            <div className="grid md:grid-cols-3 gap-10">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="bg-white p-8 rounded-2xl shadow-sm text-center"
              >
                <div className="w-16 h-16 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-5">
                  <span className="font-serif text-3xl text-[#D4AF37]">1</span>
                </div>
                <h3 className="font-medium text-lg text-[#1C1C1C] mb-3">Fettløselig opptak</h3>
                <p className="text-stone-600">
                  Betakaroten er fettløselig. Royal Tan er formulert for å tas med måltider for maksimal absorpsjon.
                </p>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.2 }}
                className="bg-white p-8 rounded-2xl shadow-sm text-center"
              >
                <div className="w-16 h-16 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-5">
                  <span className="font-serif text-3xl text-[#D4AF37]">2</span>
                </div>
                <h3 className="font-medium text-lg text-[#1C1C1C] mb-3">Lagring i huden</h3>
                <p className="text-stone-600">
                  Betakaroten lagres i hudcellene og bidrar til en naturlig, gyllen farge over tid.
                </p>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.3 }}
                className="bg-white p-8 rounded-2xl shadow-sm text-center"
              >
                <div className="w-16 h-16 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-5">
                  <span className="font-serif text-3xl text-[#D4AF37]">3</span>
                </div>
                <h3 className="font-medium text-lg text-[#1C1C1C] mb-3">Kobberstøtte</h3>
                <p className="text-stone-600">
                  Kobber støtter produksjonen av melanin, som gir huden dens naturlige pigment.
                </p>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Benefits List */}
        <section className="py-16 md:py-24 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="text-center mb-12"
            >
              <h2 className="font-serif text-3xl md:text-4xl text-[#1C1C1C] mb-6">
                Fordeler med høy bioavailability
              </h2>
            </motion.div>

            <div className="grid md:grid-cols-2 gap-6">
              {[
                "Raskere synlige resultater",
                "Mer økonomisk – kroppen utnytter mer",
                "Jevnere og mer naturlig farge",
                "Langvarig effekt selv etter pause",
                "Støtter hudens naturlige prosesser",
                "Ingen sløsing med virkestoffer"
              ].map((benefit, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, x: -20 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.1 }}
                  className="flex items-center gap-3 p-4 bg-stone-50 rounded-xl"
                >
                  <Check className="text-[#D4AF37] flex-shrink-0" size={20} />
                  <span className="text-stone-700">{benefit}</span>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="bg-stone-50 py-20">
          <div className="container mx-auto px-4 text-center">
            <p className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4">Over 50 000 nordmenn har allerede valgt Royal Tan</p>
            <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-6">Klar til å oppleve forskjellen?</h2>
            <p className="text-stone-600 mb-4 max-w-xl mx-auto">
              Bestill Royal Tan og kjenn hvordan maksimal absorpsjon gir deg synlige resultater raskere.
            </p>
            <p className="text-stone-500 max-w-xl mx-auto mb-6">
              Fyll inn mobilnummeret ditt under for å bestille
            </p>
            <ChevronDown size={32} className="mx-auto text-[#D4AF37] animate-bounce" />
          </div>
        </section>

        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
