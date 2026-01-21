import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Sun, Sparkles, Zap, Shield, Leaf, FlaskConical } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import heroImage from "@assets/generated_images/royal_tan_production_facility_line.png";
import { OrderSection } from "@/components/landing/OrderSection";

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

            {/* Full Nutrition Table */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="mt-12 bg-white rounded-2xl border border-stone-200 overflow-hidden"
            >
              <div className="bg-stone-100 px-6 py-4 border-b border-stone-200">
                <h3 className="font-semibold text-stone-900">Fullstendig næringsinnhold per daglig dose (2 tabletter)</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-stone-100">
                      <th className="text-left px-6 py-3 text-stone-500 font-medium">Ingrediens</th>
                      <th className="text-right px-6 py-3 text-stone-500 font-medium">Mengde</th>
                      <th className="text-right px-6 py-3 text-stone-500 font-medium">% DRV*</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    <tr><td className="px-6 py-2.5 text-stone-700">Kollagen</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">300 mg</td><td className="text-right px-6 py-2.5 text-stone-400">–</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin C</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">200 mg</td><td className="text-right px-6 py-2.5 text-[#D4AF37] font-medium">250%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Kolinbitartrat</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">83 mg</td><td className="text-right px-6 py-2.5 text-stone-400">–</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Lecithin</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">40 mg</td><td className="text-right px-6 py-2.5 text-stone-400">–</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Betakaroten</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">20 mg</td><td className="text-right px-6 py-2.5 text-stone-400">–</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin B3 (Niacin)</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">16 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin E</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">12 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Sink</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">10 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin B5 (Pantotensyre)</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">6 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Mangan</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">2 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Piperin</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">1.5 mg</td><td className="text-right px-6 py-2.5 text-stone-400">–</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin B6</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">1.4 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin B2 (Riboflavin)</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">1.4 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin B1 (Tiamin)</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">1.1 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Kobber</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">1 mg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Folsyre</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">200 µg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Biotin</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">200 µg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Selen</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">100 µg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Jod</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">100 µg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Krom</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">40 µg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                    <tr><td className="px-6 py-2.5 text-stone-700">Vitamin B12</td><td className="text-right px-6 py-2.5 text-stone-900 font-medium">10 µg</td><td className="text-right px-6 py-2.5 text-stone-600">100%</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="px-6 py-4 bg-stone-50 border-t border-stone-200">
                <p className="text-xs text-stone-500">* DRV = Daglig referanseverdi. Anbefalt daglig dose: 2 tabletter. Tas med mat. Boksen inneholder 60 tabletter (30 dagers forbruk).</p>
              </div>
            </motion.div>

            {/* Other Ingredients & Warnings */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="mt-8 grid md:grid-cols-2 gap-6"
            >
              <div className="bg-stone-50 rounded-xl p-6 border border-stone-200">
                <h4 className="font-semibold text-stone-900 mb-3">Andre ingredienser</h4>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Fyllstoffer (dikalsiumfosfat, mikrokrystallinsk cellulose), fargestoffer (svart gulrotjuicepulver, gurkemeieekstrakt), klumpeforebyggende middel, overflatebehandlingsmidler.
                </p>
                <p className="text-sm text-stone-500 mt-3 font-medium">Allergener: Ingen.</p>
              </div>
              <div className="bg-amber-50 rounded-xl p-6 border border-amber-200">
                <h4 className="font-semibold text-stone-900 mb-3">Viktig informasjon</h4>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Ikke anbefalt for gravide eller ammende</li>
                  <li>• Ikke beregnet for personer under 18 år</li>
                  <li>• Skal ikke erstatte et variert kosthold</li>
                  <li>• Oppbevares utilgjengelig for barn</li>
                </ul>
              </div>
            </motion.div>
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
