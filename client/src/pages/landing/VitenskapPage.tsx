import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { OrderSection } from "@/components/landing/OrderSection";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { motion } from "framer-motion";
import { FlaskConical, ShieldCheck, Award, Microscope, ArrowRight, Beaker } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { productConfig } from "@/lib/productConfig";
import labImage from "@assets/generated_images/scientists_working_in_research_lab.webp";
import absorptionImage from "@assets/generated_images/golden_molecular_absorption_visualization.webp";

const fullIngredientsList = [
  { name: "Kollagen (bovint)", amount: "300 mg", category: "Hud & Struktur" },
  { name: "Vitamin C", amount: "200 mg (250%*)", category: "Antioksidant" },
  { name: "Betakaroten", amount: "20 mg", category: "Pigment & Glød" },
  { name: "Vitamin E", amount: "12 mg (100%*)", category: "Antioksidant" },
  { name: "Sink", amount: "10 mg (100%*)", category: "Hud & Hår" },
  { name: "Vitamin B3 (Niacin)", amount: "16 mg (100%*)", category: "Energi" },
  { name: "Vitamin B5 (Pantotensyre)", amount: "6 mg (100%*)", category: "Energi" },
  { name: "Vitamin B6", amount: "1.4 mg (100%*)", category: "Metabolisme" },
  { name: "Vitamin B2 (Riboflavin)", amount: "1.4 mg (100%*)", category: "Hud" },
  { name: "Vitamin B1 (Tiamin)", amount: "1.1 mg (100%*)", category: "Energi" },
  { name: "Folat (Vitamin B9)", amount: "200 µg (100%*)", category: "Celledeling" },
  { name: "Biotin", amount: "200 µg (400%*)", category: "Hår & Negler" },
  { name: "Selen", amount: "100 µg (182%*)", category: "Antioksidant" },
  { name: "Jod", amount: "150 µg (100%*)", category: "Stoffskifte" },
  { name: "Krom", amount: "40 µg (100%*)", category: "Metabolisme" },
  { name: "Mangan", amount: "2 mg (100%*)", category: "Bindevev" },
  { name: "Kobber", amount: "1 mg (100%*)", category: "Pigmentering" },
  { name: "Vitamin B12", amount: "2.5 µg (100%*)", category: "Nervesystem" },
  { name: "Gurkemeieekstrakt", amount: "50 mg", category: "Bio-enhancer" },
  { name: "Piperin (sort pepper)", amount: "1.5 mg", category: "Absorpsjon" },
  { name: "Svart gulrot-ekstrakt", amount: "30 mg", category: "Pigment" },
];

const sciencePoints = [
  {
    icon: FlaskConical,
    title: "21 aktive virkestoffer",
    description: "Hver tablett inneholder en synergistisk blanding av vitaminer, mineraler, antioksidanter og bio-enhancers.",
  },
  {
    icon: Microscope,
    title: "Opptil 150% bedre absorpsjon",
    description: "Piperin fra sort pepper og gurkemeieekstrakt øker biotilgjengeligheten av fettløselige vitaminer dramatisk.",
  },
  {
    icon: ShieldCheck,
    title: "EU GMP-sertifisert produksjon",
    description: "Produsert i EU-godkjent fabrikk under strengeste Good Manufacturing Practice-standarder.",
  },
  {
    icon: Award,
    title: "Norges høyeste dose betakaroten",
    description: "20 mg naturlig betakaroten per daglig dose — den høyeste lovlige doseringen i Norge.",
  },
];

const categoryColors: Record<string, string> = {
  "Hud & Struktur": "bg-amber-100 text-amber-700",
  "Antioksidant": "bg-green-100 text-green-700",
  "Pigment & Glød": "bg-orange-100 text-orange-700",
  "Hud & Hår": "bg-blue-100 text-blue-700",
  "Energi": "bg-yellow-100 text-yellow-700",
  "Metabolisme": "bg-purple-100 text-purple-700",
  "Hud": "bg-pink-100 text-pink-700",
  "Celledeling": "bg-teal-100 text-teal-700",
  "Hår & Negler": "bg-indigo-100 text-indigo-700",
  "Stoffskifte": "bg-cyan-100 text-cyan-700",
  "Bindevev": "bg-lime-100 text-lime-700",
  "Pigmentering": "bg-rose-100 text-rose-700",
  "Nervesystem": "bg-violet-100 text-violet-700",
  "Bio-enhancer": "bg-emerald-100 text-emerald-700",
  "Absorpsjon": "bg-red-100 text-red-700",
  "Pigment": "bg-orange-100 text-orange-700",
};

function VitenskapPage() {
  useUtmCapture();

  const scrollToOrder = () => {
    const el = document.getElementById("order-form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <SEOHead
        title="Vitenskapen bak Royal Tan betakaroten"
        description="Les om forskningen bak Royal Tan. Klinisk dokumenterte ingredienser, EFSA-godkjente påstander og avansert bio-enhancer-teknologi for maksimalt opptak."
        canonicalPath="/lp/vitenskap"
        keywords="betakaroten forskning, Royal Tan vitenskap, EFSA betakaroten, bio-enhancer, piperin opptak, klinisk dokumentert"
        noIndex
      />
      <Header />

      <section className="relative pt-32 pb-20 md:pt-44 md:pb-28 bg-[#1C1C1C]" data-testid="section-hero-vitenskap">
        <div className="absolute inset-0 opacity-20">
          <img src={labImage} alt="Laboratorium" className="w-full h-full object-cover" loading="eager" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/80 to-[#1C1C1C]" />

        <div className="container mx-auto px-4 max-w-5xl relative z-10 text-center">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex items-center gap-2 bg-[#D4AF37]/10 text-[#D4AF37] text-xs font-bold uppercase tracking-widest px-5 py-2 rounded-full mb-6 border border-[#D4AF37]/20" data-testid="badge-science">
              <FlaskConical className="w-4 h-4" />
              Vitenskapelig formulert
            </div>
            <h1 className="text-4xl md:text-6xl font-serif text-white mb-4 leading-tight" data-testid="heading-vitenskap">
              <span className="text-[#D4AF37]">21 virkestoffer</span> i perfekt synergi
            </h1>
            <p className="text-lg text-stone-400 max-w-2xl mx-auto mb-8">
              Royal Tan er ikke bare et betakarotentilskudd — det er en komplett skjønnhetsformel utviklet med vitenskapelig presisjon for maksimal effekt.
            </p>
            <Button
              size="lg"
              onClick={() => { trackCTA("vitenskap_hero_cta"); scrollToOrder(); }}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg rounded-full shadow-lg"
              data-testid="button-hero-cta"
            >
              Bestill Royal Tan — kr 179,-
              <ArrowRight className="w-5 h-5 ml-2" />
            </Button>
          </motion.div>
        </div>
      </section>

      <section className="py-20 bg-white" data-testid="section-science-points">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            {sciencePoints.map((point, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.1 }}
                viewport={{ once: true }}
                className="bg-[#FDFCF8] border border-stone-200 rounded-2xl p-6 text-center hover:shadow-lg transition-shadow"
                data-testid={`science-point-${idx}`}
              >
                <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
                  <point.icon className="w-7 h-7 text-[#D4AF37]" />
                </div>
                <h3 className="font-serif text-lg text-[#1C1C1C] mb-2">{point.title}</h3>
                <p className="text-stone-600 text-sm leading-relaxed">{point.description}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 bg-[#FDFCF8]" data-testid="section-ingredient-table">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-4">Komplett innholdstabell</h2>
            <p className="text-stone-600 text-lg">Innhold per daglig dose (2 tabletter). *% av referanseverdi (RI).</p>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
            <table className="w-full" data-testid="table-ingredients">
              <thead>
                <tr className="bg-[#1C1C1C]">
                  <th className="text-left py-4 px-6 text-sm text-[#D4AF37] uppercase tracking-wider font-medium">Virkestoff</th>
                  <th className="text-right py-4 px-6 text-sm text-[#D4AF37] uppercase tracking-wider font-medium">Mengde</th>
                  <th className="text-right py-4 px-6 text-sm text-[#D4AF37] uppercase tracking-wider font-medium hidden md:table-cell">Kategori</th>
                </tr>
              </thead>
              <tbody>
                {fullIngredientsList.map((ing, idx) => (
                  <tr key={idx} className="border-b border-stone-100 last:border-0 hover:bg-stone-50 transition-colors" data-testid={`ingredient-row-${idx}`}>
                    <td className="py-3.5 px-6 text-stone-800 text-sm font-medium">{ing.name}</td>
                    <td className="py-3.5 px-6 text-right text-stone-600 text-sm font-mono">{ing.amount}</td>
                    <td className="py-3.5 px-6 text-right hidden md:table-cell">
                      <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-medium ${categoryColors[ing.category] || "bg-stone-100 text-stone-600"}`}>
                        {ing.category}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="py-20 bg-[#1C1C1C]" data-testid="section-absorption">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <motion.div initial={{ opacity: 0, x: -30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
              <h2 className="text-3xl md:text-4xl font-serif text-white mb-6">Maksimal absorpsjon</h2>
              <p className="text-stone-400 leading-relaxed mb-6">
                De fleste kosttilskudd har lav biotilgjengelighet — kroppen absorberer bare en brøkdel av innholdet. Royal Tan løser dette med to bio-enhancers:
              </p>
              <div className="space-y-6">
                <div className="bg-white/5 border border-[#D4AF37]/20 rounded-xl p-5">
                  <h3 className="text-[#D4AF37] font-bold mb-2">Piperin (Sort pepper-ekstrakt)</h3>
                  <p className="text-stone-400 text-sm">Øker opptaket av betakaroten, vitamin C og andre fettløselige vitaminer med opptil 150%. Hemmer enzymer som bryter ned næringsstoffer for tidlig.</p>
                </div>
                <div className="bg-white/5 border border-[#D4AF37]/20 rounded-xl p-5">
                  <h3 className="text-[#D4AF37] font-bold mb-2">Gurkemeieekstrakt (Curcumin)</h3>
                  <p className="text-stone-400 text-sm">Kraftig antioksidant som forbedrer absorpsjonen av fettløselige næringsstoffer og har anti-inflammatoriske egenskaper.</p>
                </div>
              </div>
            </motion.div>
            <motion.div initial={{ opacity: 0, scale: 0.95 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}>
              <img src={absorptionImage} alt="Absorpsjon" className="rounded-2xl shadow-xl w-full" loading="lazy" />
            </motion.div>
          </div>
        </div>
      </section>

      <section className="py-16 bg-white border-b border-stone-100" data-testid="section-gmp">
        <div className="container mx-auto px-4 max-w-4xl text-center">
          <div className="flex flex-wrap justify-center gap-8 md:gap-16">
            {[
              { icon: ShieldCheck, label: "EU GMP-sertifisert" },
              { icon: Award, label: "ISO 9001:2015" },
              { icon: FlaskConical, label: "Tredjepartstestet" },
              { icon: Beaker, label: "Dokumentert kvalitet" },
            ].map((badge, idx) => (
              <div key={idx} className="flex items-center gap-3" data-testid={`gmp-badge-${idx}`}>
                <badge.icon className="w-6 h-6 text-[#D4AF37]" />
                <span className="text-stone-700 font-medium text-sm">{badge.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <OrderSection />
      <Footer />
    </div>
  );
}

export default VitenskapPage;
