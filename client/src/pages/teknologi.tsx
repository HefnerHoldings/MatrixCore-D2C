import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Sun, Sparkles, Zap, Shield, Leaf, FlaskConical, ChevronUp, ChevronDown } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import heroImage from "@assets/generated_images/royal_tan_production_facility_line.png";
import { OrderSection } from "@/components/landing/OrderSection";

function ProductInfoAccordion() {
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
                <p className="text-sm text-stone-600 mb-4 font-medium">Innhold per daglig dose:</p>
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
                <p className="text-sm text-stone-600 font-medium">Allergener: Ingen.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Anbefalt bruk */}
      <div>
        <button
          onClick={() => toggleSection('usage')}
          className="w-full px-6 py-4 flex items-center justify-center gap-2 hover:bg-stone-50 transition-colors"
        >
          <span className="font-semibold text-stone-900">Anbefalt bruk</span>
          {openSection === 'usage' ? (
            <ChevronUp className="w-5 h-5 text-[#D4AF37]" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#D4AF37]" />
          )}
        </button>
        <AnimatePresence>
          {openSection === 'usage' && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="px-6 pb-6 space-y-4">
                <p className="text-sm text-stone-600 leading-relaxed">
                  Anbefalt daglig dose: 2 tabletter. Tas med mat. Anbefalt daglig dose bør ikke overskrides. Boksen inneholder 60 tabletter som tilsvarer en måneds forbruk.
                </p>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Kosttilskudd skal ikke brukes som en erstatning for et variert og balansert kosthold og en sunn livsstil. Ikke anbefalt for bruk av gravide eller ammende kvinner. Hvis du tar noen medisiner, ta kontakt med lege før bruk. Avslutt bruken og kontakt lege hvis bivirkninger oppstår. Ikke beregnet for bruk av personer under 18 år. Oppbevares på et kjølig og tørt sted, som er utilgjengelig for barn.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export default function Teknologi() {
  return (
    <div className="min-h-screen bg-background">
      <SEOHead 
        title="Teknologien bak Royal Tan | Betakaroten.pro"
        description="Oppdag den avanserte formuleringen bak Royal Tan. Lær om Black Carrot-ekstrakt, Gold Source betakaroten og de 21 aktive ingrediensene som gir deg en naturlig, gyllen glød."
        keywords="betakaroten teknologi, black carrot ekstrakt, gold source betakaroten, naturlig brunfarge, royal tan ingredienser"
        canonicalPath="/teknologi"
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
                Vitenskap & Teknologi
              </span>
              <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl mb-6">
                Teknologien bak <span className="text-[#D4AF37]">Royal Tan</span>
              </h1>
              <p className="text-xl text-stone-300 leading-relaxed max-w-2xl">
                En unik formulering med 21 aktive ingredienser, utviklet for å gi deg en dyp, naturlig glød – helt uten sol.
              </p>
            </motion.div>
          </div>
        </section>

        {/* Gold Source */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="grid md:grid-cols-2 gap-12 items-center"
            >
              <div>
                <div className="w-14 h-14 rounded-xl bg-[#D4AF37]/10 flex items-center justify-center mb-6">
                  <Sun className="w-7 h-7 text-[#D4AF37]" />
                </div>
                <h2 className="font-serif text-3xl text-stone-900 mb-4">Gold Source Betakaroten</h2>
                <p className="text-stone-600 leading-relaxed mb-4">
                  Vi bruker kun betakaroten fra «Gold Source»-kvalitet – de reneste og mest bioaktive kildene tilgjengelig. Dette sikrer optimal opptak i kroppen og gir en jevn, naturlig farge.
                </p>
                <p className="text-stone-600 leading-relaxed">
                  I motsetning til billigere syntetiske alternativer, gir Gold Source-betakaroten en varm, gyllen tone uten den karakteristiske oransje fargen.
                </p>
              </div>
              <div className="bg-gradient-to-br from-[#F9F6F0] to-[#F5F0E6] rounded-2xl p-8 border border-stone-200">
                <h3 className="font-semibold text-stone-900 mb-4">Fordeler med Gold Source:</h3>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-[#D4AF37] mt-0.5 shrink-0" />
                    <span className="text-stone-700">Høyere biotilgjengelighet enn syntetiske kilder</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-[#D4AF37] mt-0.5 shrink-0" />
                    <span className="text-stone-700">Naturlig brunfarge uten oransje skjær</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-[#D4AF37] mt-0.5 shrink-0" />
                    <span className="text-stone-700">Jevnere og mer varig resultat</span>
                  </li>
                </ul>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Black Carrot */}
        <section className="py-16 md:py-20 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="grid md:grid-cols-2 gap-12 items-center"
            >
              <div className="order-2 md:order-1 bg-gradient-to-br from-[#2A2A2A] to-[#1C1C1C] rounded-2xl p-8 text-white">
                <h3 className="font-semibold text-white mb-4">Hvorfor Black Carrot?</h3>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">1</span>
                    </div>
                    <span className="text-stone-300">Mørkere pigmentering enn vanlig betakaroten</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">2</span>
                    </div>
                    <span className="text-stone-300">Rike på antocyaniner (antioksidanter)</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-5 h-5 rounded-full bg-[#D4AF37] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="text-xs text-black font-bold">3</span>
                    </div>
                    <span className="text-stone-300">Forhindrer det uønskede oransjeskjæret</span>
                  </li>
                </ul>
              </div>
              <div className="order-1 md:order-2">
                <div className="w-14 h-14 rounded-xl bg-[#1C1C1C] flex items-center justify-center mb-6">
                  <Leaf className="w-7 h-7 text-[#D4AF37]" />
                </div>
                <h2 className="font-serif text-3xl text-stone-900 mb-4">Black Carrot-ekstrakt</h2>
                <p className="text-stone-600 leading-relaxed mb-4">
                  Black Carrot (sort gulrot) er hemmeligheten bak Royal Tans dype, naturlige brunfarge. Dette unike ekstraktet har en mørkere og rikere pigmentering enn tradisjonelle betakaroten-kilder.
                </p>
                <p className="text-stone-600 leading-relaxed">
                  Kombinasjonen av Gold Source-betakaroten og Black Carrot-ekstrakt gir en perfekt balanse som resulterer i en gyllen, soldrektig glød.
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* 21 Ingredients */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="text-center mb-12"
            >
              <div className="w-14 h-14 rounded-xl bg-[#D4AF37]/10 flex items-center justify-center mb-6 mx-auto">
                <FlaskConical className="w-7 h-7 text-[#D4AF37]" />
              </div>
              <h2 className="font-serif text-3xl text-stone-900 mb-4">21 Aktive Ingredienser</h2>
              <p className="text-stone-600 max-w-2xl mx-auto">
                Royal Tan inneholder en komplett formulering med vitaminer, mineraler og naturlige ekstrakter som jobber sammen for optimal effekt.
              </p>
            </motion.div>

            <div className="grid md:grid-cols-3 gap-6">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0 }}
                className="bg-stone-50 rounded-xl p-6 border border-stone-200"
              >
                <h3 className="font-semibold text-stone-900 mb-3">Pigmentering & Glød</h3>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Betakaroten (20 mg)</li>
                  <li>• Svart gulrotjuicepulver</li>
                  <li>• Kobber (1 mg)</li>
                  <li>• Piperin (1.5 mg)</li>
                </ul>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="bg-stone-50 rounded-xl p-6 border border-stone-200"
              >
                <h3 className="font-semibold text-stone-900 mb-3">Hud, Hår & Negler</h3>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Kollagen (300 mg)</li>
                  <li>• Biotin (200 µg)</li>
                  <li>• Sink (10 mg)</li>
                  <li>• Vitamin C (200 mg)</li>
                </ul>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.2 }}
                className="bg-stone-50 rounded-xl p-6 border border-stone-200"
              >
                <h3 className="font-semibold text-stone-900 mb-3">Vitaminer & Mineraler</h3>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Vitamin E (12 mg)</li>
                  <li>• Selen (100 µg)</li>
                  <li>• B-vitaminkompleks</li>
                  <li>• Mangan (2 mg)</li>
                </ul>
              </motion.div>
            </div>

            {/* Product Info Accordion */}
            <ProductInfoAccordion />
          </div>
        </section>

        {/* Quality & Safety */}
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
                  <Shield className="w-7 h-7 text-black" />
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-stone-900 mb-4">EU-godkjent kvalitet</h2>
                  <p className="text-stone-600 leading-relaxed mb-6">
                    Royal Tan produseres under strenge kvalitetskontroller ved en GMP-sertifisert fasilitet. Alle ingredienser er godkjent av EFSA (European Food Safety Authority) og oppfyller de høyeste standardene for kosttilskudd i EU.
                  </p>
                  <ul className="grid md:grid-cols-2 gap-4">
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <Zap className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">GMP-sertifisert produksjon</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <Zap className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">EFSA-godkjente ingredienser</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <Zap className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">Produsert i henhold til gjeldende EU-regelverk</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <Zap className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">Gluten- og laktosefri</span>
                    </li>
                  </ul>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        <OrderSection />
      </main>
      
      <Footer />
    </div>
  );
}
