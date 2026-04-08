import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { OrderSection } from "@/components/landing/OrderSection";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { motion } from "framer-motion";
import { Sun, Calendar, Sparkles, CheckCircle, Star, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";
import beachImage from "@assets/generated_images/golden_summer_beach_sunset_scene.webp";

const timeline = [
  {
    week: "Uke 1",
    title: "Oppbygging",
    description: "Betakaroten begynner å lagres i hudens ytterste lag. Du legger grunnlaget for en dypere, varigere farge.",
    icon: Calendar,
  },
  {
    week: "Uke 2",
    title: "Synlige resultater",
    description: "Huden får en varmere undertone. Kollagen og biotin styrker hudstrukturen og gir naturlig glød.",
    icon: Sun,
  },
  {
    week: "Uke 3",
    title: "Sommerklar",
    description: "Full effekt. Du har nå en gylden, naturlig glød — klar for sommeren uten solarium eller selvbruning.",
    icon: Sparkles,
  },
];

const testimonials = [
  {
    name: "Camilla R.",
    text: "Startet i mai og var klar til ferien i juni. Aldri fått så mange komplimenter på fargen min!",
    rating: 5,
  },
  {
    name: "Silje M.",
    text: "Etter 3 uker så jeg virkelig forskjell. Huden var gylden og sunn — helt uten sol.",
    rating: 5,
  },
  {
    name: "Marie L.",
    text: "Perfekt å starte med i god tid før sydentur. Fikk raskere farge enn noen gang.",
    rating: 5,
  },
];

function SolklarPage() {
  useUtmCapture();

  const scrollToOrder = () => {
    const el = document.getElementById("order-form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <SEOHead
        title="Solklar med Royal Tan - Bli klar for sommeren"
        description="Forbered huden til sommeren med Royal Tan betakaroten. Naturlig gylden glød uten solarium. Se tidslinje for resultater og bestill med 40% rabatt."
        canonicalPath="/lp/solklar"
        keywords="betakaroten, solklar, sommerbrun, naturlig brunfarge, Royal Tan, forbered huden til sommeren"
        noIndex
      />
      <Header />

      <section className="relative pt-32 pb-20 md:pt-44 md:pb-28 overflow-hidden" data-testid="section-hero-solklar">
        <div className="absolute inset-0 z-0">
          <img src={beachImage} alt="Sommerstrand" className="w-full h-full object-cover" loading="eager" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/70 via-[#1C1C1C]/50 to-[#1C1C1C]/80" />
        </div>

        <div className="container mx-auto px-4 max-w-5xl relative z-10 text-center">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] text-xs font-bold uppercase tracking-widest px-4 py-1.5 rounded-full mb-6 border border-[#D4AF37]/30" data-testid="badge-summer">
              Sommerens favoritt
            </span>
            <h1 className="text-4xl md:text-6xl font-serif text-white mb-4 leading-tight" data-testid="heading-solklar">
              Sommerklar på <span className="text-[#D4AF37]">3 uker</span>
            </h1>
            <p className="text-lg md:text-xl text-stone-300 max-w-2xl mx-auto mb-8">
              Start nå — og møt sommeren med en naturlig, gylden glød. Royal Tan bygger opp pigmentlagrene innenfra, uten solarium eller selvbruning.
            </p>
            <Button
              size="lg"
              onClick={() => { trackCTA("solklar_hero_cta"); scrollToOrder(); }}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg rounded-full shadow-lg"
              data-testid="button-hero-cta"
            >
              Start din forvandling — kr 179,-
            </Button>
          </motion.div>
        </div>

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10 animate-bounce">
          <ArrowDown className="w-6 h-6 text-[#D4AF37]" />
        </div>
      </section>

      <section className="py-20 md:py-28 bg-white" data-testid="section-timeline">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-4">Din 3-ukers reise</h2>
            <p className="text-stone-600 text-lg max-w-xl mx-auto">Fra første tablett til sommerklar glød — slik virker Royal Tan, uke for uke.</p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {timeline.map((item, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.15 }}
                viewport={{ once: true }}
                className="relative bg-[#FDFCF8] border border-stone-200 rounded-2xl p-8 text-center shadow-sm hover:shadow-lg transition-shadow"
                data-testid={`card-timeline-${idx}`}
              >
                <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
                  <item.icon className="w-7 h-7 text-[#D4AF37]" />
                </div>
                <span className="text-xs font-bold text-[#D4AF37] uppercase tracking-widest">{item.week}</span>
                <h3 className="text-xl font-serif text-[#1C1C1C] mt-2 mb-3">{item.title}</h3>
                <p className="text-stone-600 text-sm leading-relaxed">{item.description}</p>
                {idx < timeline.length - 1 && (
                  <div className="hidden md:block absolute top-1/2 -right-4 w-8 h-px bg-[#D4AF37]/30" />
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 bg-[#1C1C1C]" data-testid="section-product-highlight">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <motion.div initial={{ opacity: 0, x: -30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
              <img src={bottleImage} alt="Royal Tan" className="max-w-[350px] mx-auto" loading="lazy" />
            </motion.div>
            <motion.div initial={{ opacity: 0, x: 30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
              <h2 className="text-3xl font-serif text-white mb-6">Hvorfor Royal Tan virker</h2>
              <ul className="space-y-4">
                {[
                  "20 mg betakaroten — Norges mest potente dose",
                  "Kollagen for sterkere hudstruktur",
                  "Piperin øker opptaket med opptil 150%",
                  "Biotin & Sink for hår og negler",
                  "21 aktive virkestoffer i én tablett",
                ].map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-stone-300" data-testid={`benefit-${idx}`}>
                    <CheckCircle className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </div>
        </div>
      </section>

      <section className="py-20 bg-[#FDFCF8]" data-testid="section-testimonials">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-4">Ekte resultater</h2>
            <p className="text-stone-600">Fra kunder som startet med Royal Tan før sommeren.</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {testimonials.map((t, idx) => (
              <div key={idx} className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm" data-testid={`testimonial-${idx}`}>
                <div className="flex gap-1 mb-4">
                  {[...Array(t.rating)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-[#D4AF37] text-[#D4AF37]" />
                  ))}
                </div>
                <p className="text-stone-700 italic mb-4 leading-relaxed">"{t.text}"</p>
                <p className="text-sm font-bold text-[#D4AF37]">{t.name}</p>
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

export default SolklarPage;
