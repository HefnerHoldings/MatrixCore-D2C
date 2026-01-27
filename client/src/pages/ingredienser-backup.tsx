import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Sparkles, Shield, Zap, Sun, Leaf, Check, ChevronUp, ChevronDown } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { OrderSection } from "@/components/landing/OrderSection";
import heroImage from "@assets/generated_images/premium_beauty_ingredients_composition.png";

function NutritionAccordion() {
  const [openSection, setOpenSection] = useState<string | null>(null);

  const toggleSection = (section: string) => {
    setOpenSection(openSection === section ? null : section);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="mt-12 bg-white rounded-2xl border border-stone-200 overflow-hidden divide-y divide-stone-200"
    >
      {/* Næringsinnhold */}
      <div>
        <button
          onClick={() => toggleSection('nutrition')}
          className="w-full px-6 py-4 flex items-center justify-center gap-2 hover:bg-stone-50 transition-colors"
        >
          <span className="font-semibold text-stone-900">Næringsinnhold</span>
          {openSection === 'nutrition' ? (
            <ChevronUp className="w-5 h-5 text-[#D4AF37]" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#D4AF37]" />
          )}
        </button>
        <AnimatePresence>
          {openSection === 'nutrition' && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="px-6 pb-6">
                <p className="text-sm text-stone-600 mb-4 font-medium">Innhold per daglig dose (2 tabletter):</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-2 text-stone-500 font-medium"></th>
                        <th className="text-right py-2 text-stone-500 font-medium"></th>
                        <th className="text-right py-2 text-stone-500 font-medium text-xs">1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      <tr><td className="py-2 text-stone-700">Kollagen</td><td className="text-right py-2 text-stone-900">300mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin C</td><td className="text-right py-2 text-stone-900">200mg</td><td className="text-right py-2 text-stone-600">250%</td></tr>
                      <tr><td className="py-2 text-stone-700">Kolinbitartrat</td><td className="text-right py-2 text-stone-900">83mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Lecithin</td><td className="text-right py-2 text-stone-900">40mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Betakaroten</td><td className="text-right py-2 text-stone-900">20mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B3</td><td className="text-right py-2 text-stone-900">16mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin E</td><td className="text-right py-2 text-stone-900">12mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Sink</td><td className="text-right py-2 text-stone-900">10mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B5</td><td className="text-right py-2 text-stone-900">6mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Mangan</td><td className="text-right py-2 text-stone-900">2mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Piperin</td><td className="text-right py-2 text-stone-900">1.5mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B6</td><td className="text-right py-2 text-stone-900">1,4mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B2</td><td className="text-right py-2 text-stone-900">1,4mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B1</td><td className="text-right py-2 text-stone-900">1,1mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Kobber</td><td className="text-right py-2 text-stone-900">1mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Folsyre</td><td className="text-right py-2 text-stone-900">200µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Biotin</td><td className="text-right py-2 text-stone-900">200µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Selen</td><td className="text-right py-2 text-stone-900">100µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Jod</td><td className="text-right py-2 text-stone-900">100µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Krom</td><td className="text-right py-2 text-stone-900">40µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B12</td><td className="text-right py-2 text-stone-900">10µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-stone-500 mt-4">1) % av daglig referanseverdi</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Full ingrediensliste */}
      <div>
        <button
          onClick={() => toggleSection('ingredients')}
          className="w-full px-6 py-4 flex items-center justify-center gap-2 hover:bg-stone-50 transition-colors"
        >
          <span className="font-semibold text-stone-900">Full ingrediensliste</span>
          {openSection === 'ingredients' ? (
            <ChevronUp className="w-5 h-5 text-[#D4AF37]" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#D4AF37]" />
          )}
        </button>
        <AnimatePresence>
          {openSection === 'ingredients' && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="px-6 pb-6 space-y-4">
                <div>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    <span className="font-medium text-stone-900">Aktive ingredienser:</span> kollagen (storfe), L-askorbinsyre (vitamin C), naturlig betakaroten, kolinbitartrat, lecithinpulver (<em>Helianthus annuus</em>), sinksitrat (sink), nikotinamid (vitamin B3), D-alfa-tokoferylsuccinatsyre (vitamin E), natriumselenitt (selen), kalsiumpantotenat (vitamin B5), mangansulfat (mangan), kobbersulfat (kobber), pyridoksinhydroklorid (vitamin B6), sort pepperekstrakt (<em>Piper nigrum</em>) (Piperin), riboflavin (vitamin B2), tiaminhydroklorid (vitamin B1), cyanocobalamin (vitamin B12), krom picolinate (krom), folsyre, D-biotin (biotin/vitamin B7), Kaliumjodid (jod).
                  </p>
                </div>
                <div>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    <span className="font-medium text-stone-900">Andre ingredienser:</span> Fyllstoffer (dikalsiumfosfat, mikrokrystallinsk cellulose), fargestoffer (svart gulrotjuicepulver, gurkemeieekstrakt (<em>Curcuma longa</em> L.)), klumpeforebyggende middel (kryssbundet natriumkarboksymetylcellulose, silikondioksid, magnesiumsalter av fettsyrer), overflatebehandlingsmidler (hydroksypropylmetylcellulose og glyserol).
                  </p>
                </div>
                <p className="text-sm text-stone-600 font-medium">Allergener: Inneholder kollagen fra storfe. Gluten- og laktosefri.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export default function Ingredienser() {
  return (
    <div className="min-h-screen bg-background">
      <SEOHead 
        title="Ingredienser i Royal Tan | Betakaroten.plus"
        description="Oppdag de kraftige ingrediensene i Royal Tan: biotin, sink, kobber, betakaroten og Black Carrot-ekstrakt. Les om hvordan de styrker hud, hår og gir naturlig glød."
        keywords="royal tan ingredienser, biotin, sink, kobber, betakaroten, black carrot, hudpleie, hårpleie"
        canonicalPath="/ingredienser"
      />
      
      <Header />
      
      <main>
        {/* Hero */}
        <section className="relative pt-40 pb-16 md:pt-48 md:pb-24 text-white overflow-hidden">
          <div 
            className="absolute inset-0 z-0"
            style={{
              backgroundImage: `url(${heroImage})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0D0D0D]/70 via-[#1C1C1C]/60 to-[#1C1C1C]/90 z-10" />
          <div className="container mx-auto px-4 max-w-4xl relative z-20">
            <Link href="/" className="inline-flex items-center gap-2 text-stone-400 hover:text-white mb-8 transition-colors">
              <ArrowLeft size={16} />
              <span className="text-sm">Tilbake til forsiden</span>
            </Link>
            
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Premium Ingredienser
              </span>
              <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl mb-6">
                Skjønnhet fra <span className="text-[#D4AF37]">innsiden</span>
              </h1>
              <p className="text-xl text-stone-300 leading-relaxed max-w-2xl">
                Royal Tan inneholder nøye utvalgte ingredienser som jobber sammen for å gi deg naturlig glød, sterk hud og sunt hår.
              </p>
            </motion.div>
          </div>
        </section>

        {/* Radiating Beauty Section */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <div className="grid md:grid-cols-2 gap-12 items-center mb-16">
                <div>
                  <div className="w-14 h-14 rounded-xl bg-[#D4AF37]/10 flex items-center justify-center mb-6">
                    <Sparkles className="w-7 h-7 text-[#D4AF37]" />
                  </div>
                  <h2 className="font-serif text-3xl text-stone-900 mb-4">Radiating Beauty</h2>
                  <p className="text-stone-600 leading-relaxed mb-6">
                    Royal Tan er beriket med biotin og sink som ikke bare gir farge, men styrker både hud og hår fra innsiden. Dette gjør Royal Tan til mer enn bare et bruningstilskudd – det er et komplett skjønnhetsprodukt.
                  </p>
                </div>
                <div className="bg-gradient-to-br from-[#F9F6F0] to-[#F5F0E6] rounded-2xl p-8 border border-stone-200">
                  <h3 className="font-semibold text-stone-900 mb-4">Nøkkelingredienser:</h3>
                  <ul className="space-y-4">
                    <li className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-4 h-4 text-[#D4AF37]" />
                      </div>
                      <div>
                        <span className="font-medium text-stone-900">Biotin (Vitamin B7)</span>
                        <p className="text-sm text-stone-600">Bidrar til å opprettholde normal hud og hår</p>
                      </div>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-4 h-4 text-[#D4AF37]" />
                      </div>
                      <div>
                        <span className="font-medium text-stone-900">Sink</span>
                        <p className="text-sm text-stone-600">Viktig mineral for hudhelse og cellefornyelse</p>
                      </div>
                    </li>
                  </ul>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Biotin Detail */}
        <section className="py-16 md:py-20 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <div className="text-center mb-12">
                <h2 className="font-serif text-3xl text-stone-900 mb-4">Biotin – Skjønnhetsvitaminet</h2>
                <p className="text-stone-600 max-w-2xl mx-auto">
                  Biotin, også kjent som vitamin B7 eller vitamin H, er et av de viktigste vitaminene for hud, hår og negler.
                </p>
              </div>

              <div className="grid md:grid-cols-3 gap-6">
                <div className="bg-white rounded-xl p-6 border border-stone-200 shadow-sm">
                  <div className="w-10 h-10 rounded-lg bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                    <Sparkles className="w-5 h-5 text-[#D4AF37]" />
                  </div>
                  <h3 className="font-semibold text-stone-900 mb-2">Hud</h3>
                  <p className="text-sm text-stone-600">
                    Bidrar til normal hudfunksjon og kan hjelpe mot tørr, flassende hud.
                  </p>
                </div>

                <div className="bg-white rounded-xl p-6 border border-stone-200 shadow-sm">
                  <div className="w-10 h-10 rounded-lg bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                    <Leaf className="w-5 h-5 text-[#D4AF37]" />
                  </div>
                  <h3 className="font-semibold text-stone-900 mb-2">Hår</h3>
                  <p className="text-sm text-stone-600">
                    Støtter sunt, sterkt hår og kan bidra til å redusere hårtap.
                  </p>
                </div>

                <div className="bg-white rounded-xl p-6 border border-stone-200 shadow-sm">
                  <div className="w-10 h-10 rounded-lg bg-[#D4AF37]/10 flex items-center justify-center mb-4">
                    <Shield className="w-5 h-5 text-[#D4AF37]" />
                  </div>
                  <h3 className="font-semibold text-stone-900 mb-2">Negler</h3>
                  <p className="text-sm text-stone-600">
                    Styrker neglene og kan hjelpe mot sprø, skjøre negler.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Maksimal Opptak Section */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <div className="grid md:grid-cols-2 gap-12 items-center">
                <div className="order-2 md:order-1 bg-gradient-to-br from-[#2A2A2A] to-[#1C1C1C] rounded-2xl p-8 text-white">
                  <h3 className="font-semibold text-white mb-4">Synergieffekt:</h3>
                  <ul className="space-y-4">
                    <li className="flex items-start gap-3">
                      <div className="w-6 h-6 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0 mt-0.5">
                        <span className="text-xs text-black font-bold">1</span>
                      </div>
                      <span className="text-stone-300">Betakaroten omdannes til vitamin A som støtter hudcellene</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="w-6 h-6 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0 mt-0.5">
                        <span className="text-xs text-black font-bold">2</span>
                      </div>
                      <span className="text-stone-300">Kobber aktiverer melaninproduksjonen for naturlig farge</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="w-6 h-6 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0 mt-0.5">
                        <span className="text-xs text-black font-bold">3</span>
                      </div>
                      <span className="text-stone-300">Sammen gir de en dypere, mer varig glød</span>
                    </li>
                  </ul>
                </div>
                <div className="order-1 md:order-2">
                  <div className="w-14 h-14 rounded-xl bg-[#D4AF37]/10 flex items-center justify-center mb-6">
                    <Zap className="w-7 h-7 text-[#D4AF37]" />
                  </div>
                  <h2 className="font-serif text-3xl text-stone-900 mb-4">Maksimal Opptak</h2>
                  <p className="text-stone-600 leading-relaxed mb-4">
                    Royal Tan inneholder en høykonsentrert kilde til betakaroten kombinert med kobber for optimal pigmentering. Denne unike kombinasjonen sikrer at kroppen kan utnytte ingrediensene på best mulig måte.
                  </p>
                  <p className="text-stone-600 leading-relaxed">
                    Kobber er et essensielt mineral som bidrar til normal hudpigmentering ved å støtte produksjonen av melanin – hudens naturlige fargestoff.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Kobber Detail */}
        <section className="py-16 md:py-20 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-white rounded-2xl p-8 md:p-12 border border-stone-200 shadow-sm"
            >
              <div className="flex items-start gap-6">
                <div className="w-14 h-14 rounded-xl bg-[#D4AF37] flex items-center justify-center shrink-0">
                  <Sun className="w-7 h-7 text-black" />
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-stone-900 mb-4">Kobber & Melanin</h2>
                  <p className="text-stone-600 leading-relaxed mb-6">
                    Kobber er en nøkkelkomponent i enzymet tyrosinase, som er nødvendig for produksjonen av melanin. Melanin er pigmentet som gir huden dens farge og beskytter mot UV-stråling.
                  </p>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="flex items-center gap-3 p-3 bg-stone-50 rounded-lg">
                      <Check className="w-5 h-5 text-green-600 shrink-0" />
                      <span className="text-stone-700 text-sm">EFSA-godkjent påstand: Bidrar til normal hudpigmentering</span>
                    </div>
                    <div className="flex items-center gap-3 p-3 bg-stone-50 rounded-lg">
                      <Check className="w-5 h-5 text-green-600 shrink-0" />
                      <span className="text-stone-700 text-sm">Naturlig mineral fra kvalitetskilder</span>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* All Ingredients List */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="text-center mb-12"
            >
              <h2 className="font-serif text-3xl text-stone-900 mb-4">Alle 21 Ingredienser</h2>
              <p className="text-stone-600 max-w-2xl mx-auto">
                En komplett oversikt over de aktive ingrediensene i Royal Tan.
              </p>
            </motion.div>

            <div className="grid md:grid-cols-4 gap-4">
              {[
                "Kollagen",
                "Vitamin C",
                "Kolinbitartrat",
                "Lecithin",
                "Betakaroten",
                "Vitamin B3",
                "Vitamin E",
                "Sink",
                "Vitamin B5",
                "Mangan",
                "Piperin",
                "Vitamin B6",
                "Vitamin B2",
                "Vitamin B1",
                "Kobber",
                "Folsyre",
                "Biotin",
                "Selen",
                "Jod",
                "Krom",
                "Vitamin B12"
              ].map((ingredient, idx) => (
                <motion.div
                  key={ingredient}
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.02 }}
                  className="flex items-center gap-2 p-3 bg-stone-50 rounded-lg border border-stone-100"
                >
                  <div className="w-2 h-2 rounded-full bg-[#D4AF37]" />
                  <span className="text-stone-700 text-sm">{ingredient}</span>
                </motion.div>
              ))}
            </div>

            {/* Accordion with detailed nutrition and ingredients */}
            <NutritionAccordion />
          </div>
        </section>

        {/* Order Section */}
        <OrderSection />
      </main>
      
      <Footer />
    </div>
  );
}
