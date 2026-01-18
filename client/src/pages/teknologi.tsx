import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Sun, Sparkles, Zap, Shield, Leaf, FlaskConical } from "lucide-react";
import { Link } from "wouter";
import { BuyModal } from "@/components/landing/BuyModal";
import { Button } from "@/components/ui/button";
import heroImage from "@assets/generated_images/golden_beta-carotene_science_visual.png";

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
      
      <main className="pt-24">
        {/* Hero */}
        <section className="relative py-16 md:py-24 text-white overflow-hidden">
          <div 
            className="absolute inset-0 z-0"
            style={{
              backgroundImage: `url(${heroImage})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#1C1C1C]/95 via-[#1C1C1C]/80 to-[#1C1C1C]/60 z-10" />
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
                <h3 className="font-semibold text-stone-900 mb-3">Pigmentering</h3>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Betakaroten (Gold Source)</li>
                  <li>• Black Carrot-ekstrakt</li>
                  <li>• Kobber (melaninproduksjon)</li>
                  <li>• Lykopin</li>
                </ul>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="bg-stone-50 rounded-xl p-6 border border-stone-200"
              >
                <h3 className="font-semibold text-stone-900 mb-3">Hudpleie</h3>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Biotin (vitamin B7)</li>
                  <li>• Sink</li>
                  <li>• Vitamin E</li>
                  <li>• Vitamin C</li>
                </ul>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.2 }}
                className="bg-stone-50 rounded-xl p-6 border border-stone-200"
              >
                <h3 className="font-semibold text-stone-900 mb-3">Antioksidanter</h3>
                <ul className="text-sm text-stone-600 space-y-2">
                  <li>• Selen</li>
                  <li>• Astaxantin</li>
                  <li>• Antocyaniner</li>
                  <li>• Vitamin A</li>
                </ul>
              </motion.div>
            </div>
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
                    Royal Tan produseres i EU under strenge kvalitetskontroller. Alle ingredienser er godkjent av EFSA (European Food Safety Authority) og oppfyller de høyeste standardene for kosttilskudd.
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
                      <span className="text-stone-700 text-sm">100% vegansk formulering</span>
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

        {/* CTA */}
        <section className="py-16 md:py-20 bg-[#1C1C1C] text-white">
          <div className="container mx-auto px-4 max-w-2xl text-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <h2 className="font-serif text-3xl md:text-4xl mb-4">
                Klar til å prøve <span className="text-[#D4AF37]">Royal Tan?</span>
              </h2>
              <p className="text-stone-400 mb-8">
                Start din reise mot en naturlig, gyllen glød i dag. 40% rabatt på første pakke.
              </p>
              <BuyModal>
                <Button size="lg" className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold h-14 px-10 text-lg rounded-full">
                  Bestill nå – 179,-
                </Button>
              </BuyModal>
            </motion.div>
          </div>
        </section>
      </main>
      
      <Footer />
    </div>
  );
}
