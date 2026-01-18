import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Sparkles, Shield, Zap, Sun, Leaf, Check } from "lucide-react";
import { Link } from "wouter";
import { BuyModal } from "@/components/landing/BuyModal";
import { Button } from "@/components/ui/button";
import heroImage from "@assets/generated_images/premium_beauty_ingredients_composition.png";

export default function Ingredienser() {
  return (
    <div className="min-h-screen bg-background">
      <SEOHead 
        title="Ingredienser i Royal Tan | Betakaroten.pro"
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
                "Betakaroten",
                "Black Carrot-ekstrakt",
                "Kobber",
                "Biotin",
                "Sink",
                "Vitamin E",
                "Vitamin C",
                "Vitamin A",
                "Selen",
                "Lykopin",
                "Astaxantin",
                "Lutein",
                "Zeaxantin",
                "Vitamin B2",
                "Vitamin B3",
                "Vitamin B6",
                "Folat",
                "Jern",
                "Mangan",
                "Krom",
                "Molybden"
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
                Opplev forskjellen med <span className="text-[#D4AF37]">Royal Tan</span>
              </h2>
              <p className="text-stone-400 mb-8">
                Premium ingredienser for naturlig glød, sterk hud og sunt hår.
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
