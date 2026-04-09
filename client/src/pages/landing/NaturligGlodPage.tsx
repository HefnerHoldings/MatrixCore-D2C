import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { OrderSection } from "@/components/landing/OrderSection";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { motion } from "framer-motion";
import { Sun, Droplets, Shield, Sparkles, X, Check, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import bottleImage from "@assets/RT_Flaske_2024_PNG_5_1768361390655.webp";
import glowImage from "@assets/generated_images/natural_beauty_portrait_glowing_skin.webp";

const comparisonData = [
  { feature: "Naturlig utseende", royalTan: true, solarium: false, selvbruning: false },
  { feature: "Ingen UV-skade", royalTan: true, solarium: false, selvbruning: true },
  { feature: "Styrker hud, hår & negler", royalTan: true, solarium: false, selvbruning: false },
  { feature: "Langvarig resultat", royalTan: true, solarium: false, selvbruning: false },
  { feature: "Enkelt — bare 2 tabletter", royalTan: true, solarium: false, selvbruning: false },
  { feature: "Ingen flekker eller striper", royalTan: true, solarium: false, selvbruning: false },
  { feature: "Inneholder antioksidanter", royalTan: true, solarium: false, selvbruning: false },
];

const ingredientHighlights = [
  { icon: Sun, name: "Betakaroten", dose: "20 mg", description: "Naturlig pigmentoppbygging innenfra" },
  { icon: Droplets, name: "Kollagen", dose: "300 mg", description: "Styrker hudstrukturen og gir elastisitet" },
  { icon: Shield, name: "Vitamin C & E", dose: "200 mg + 12 mg", description: "Kraftige antioksidanter for sunn hud" },
  { icon: Sparkles, name: "Biotin & Sink", dose: "200 µg + 10 mg", description: "For sterkere hår og negler" },
];

function NaturligGlodPage() {
  useUtmCapture();

  const scrollToOrder = () => {
    const el = document.getElementById("order-form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <SEOHead
        title="Naturlig glød med Royal Tan betakaroten"
        description="Oppnå en naturlig, sunn glød uten sol eller solarium. Royal Tan med 21 aktive ingredienser gir huden en gylden undertone innenfra."
        canonicalPath="/lp/naturlig-glod"
        keywords="naturlig glød, betakaroten, gylden hud, uten solarium, Royal Tan, hudglød innenfra"
        noIndex
      />
      <Header />

      <section className="relative pt-32 pb-20 md:pt-44 md:pb-28 overflow-hidden bg-[#1C1C1C]" data-testid="section-hero-naturlig-glod">
        <div className="container mx-auto px-4 max-w-6xl relative z-10">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }}>
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] text-xs font-bold uppercase tracking-widest px-4 py-1.5 rounded-full mb-6 border border-[#D4AF37]/30" data-testid="badge-naturlig">
                Uten solarium
              </span>
              <h1 className="text-4xl md:text-5xl font-serif text-white mb-4 leading-tight" data-testid="heading-naturlig-glod">
                Naturlig gylden glød <span className="text-[#D4AF37]">uten solarium</span>
              </h1>
              <p className="text-lg text-stone-400 mb-8 leading-relaxed">
                Glem UV-stråler og klissete selvbruning. Royal Tan gir deg en dyp, naturlig brunfarge innenfra — trygt og enkelt med bare 2 tabletter daglig.
              </p>
              <Button
                size="lg"
                onClick={() => { trackCTA("naturlig_glod_hero_cta"); scrollToOrder(); }}
                className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg rounded-full shadow-lg"
                data-testid="button-hero-cta"
              >
                Bestill Royal Tan — kr 179,-
                <ArrowRight className="w-5 h-5 ml-2" />
              </Button>
            </motion.div>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2 }}>
              <img src={bottleImage} alt="Royal Tan" className="max-w-[320px] mx-auto drop-shadow-2xl" loading="eager" />
            </motion.div>
          </div>
        </div>
      </section>

      <section className="py-20 md:py-28 bg-white" data-testid="section-comparison">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="text-center mb-14">
            <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-4">Hvorfor velge Royal Tan?</h2>
            <p className="text-stone-600 text-lg">Se hvordan Royal Tan sammenlignes med alternativene.</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full" data-testid="table-comparison">
              <thead>
                <tr className="border-b-2 border-[#D4AF37]/30">
                  <th className="text-left py-4 px-4 text-sm text-stone-500 uppercase tracking-wider font-medium" />
                  <th className="py-4 px-4 text-center">
                    <span className="text-[#D4AF37] font-serif text-lg font-bold">Royal Tan</span>
                  </th>
                  <th className="py-4 px-4 text-center text-stone-500 text-sm">Solarium</th>
                  <th className="py-4 px-4 text-center text-stone-500 text-sm">Selvbruning</th>
                </tr>
              </thead>
              <tbody>
                {comparisonData.map((row, idx) => (
                  <tr key={idx} className="border-b border-stone-100 hover:bg-stone-50 transition-colors" data-testid={`row-comparison-${idx}`}>
                    <td className="py-4 px-4 text-stone-700 text-sm font-medium">{row.feature}</td>
                    <td className="py-4 px-4 text-center">
                      {row.royalTan ? <Check className="w-5 h-5 text-[#D4AF37] mx-auto" /> : <X className="w-5 h-5 text-stone-300 mx-auto" />}
                    </td>
                    <td className="py-4 px-4 text-center">
                      {row.solarium ? <Check className="w-5 h-5 text-green-500 mx-auto" /> : <X className="w-5 h-5 text-red-400 mx-auto" />}
                    </td>
                    <td className="py-4 px-4 text-center">
                      {row.selvbruning ? <Check className="w-5 h-5 text-green-500 mx-auto" /> : <X className="w-5 h-5 text-red-400 mx-auto" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="py-20 bg-[#FDFCF8]" data-testid="section-ingredients">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-6">Nøkkelingredienser for naturlig glød</h2>
              <p className="text-stone-600 mb-8 leading-relaxed">Hver tablett inneholder en nøye sammensatt blanding av 21 aktive virkestoffer som jobber sammen for å gi deg den perfekte gløden.</p>
              <div className="space-y-6">
                {ingredientHighlights.map((ing, idx) => (
                  <div key={idx} className="flex items-start gap-4" data-testid={`ingredient-${idx}`}>
                    <div className="w-12 h-12 rounded-xl bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                      <ing.icon className="w-6 h-6 text-[#D4AF37]" />
                    </div>
                    <div>
                      <div className="flex items-baseline gap-2">
                        <h3 className="font-bold text-[#1C1C1C]">{ing.name}</h3>
                        <span className="text-xs text-[#D4AF37] font-mono">{ing.dose}</span>
                      </div>
                      <p className="text-stone-600 text-sm">{ing.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <motion.div initial={{ opacity: 0, scale: 0.95 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}>
              <img src={glowImage} alt="Naturlig glød" className="rounded-2xl shadow-xl w-full" loading="lazy" />
            </motion.div>
          </div>
        </div>
      </section>

      <OrderSection />
      <Footer />
    </div>
  );
}

export default NaturligGlodPage;
