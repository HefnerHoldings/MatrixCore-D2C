import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { OrderSection } from "@/components/landing/OrderSection";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { motion } from "framer-motion";
import { Star, Clock, ShieldCheck, Truck, Tag, Zap, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { useState, useEffect } from "react";
import bottleBoxImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";

function CountdownTimer() {
  const [timeLeft, setTimeLeft] = useState({ hours: 23, minutes: 59, seconds: 59 });

  useEffect(() => {
    const stored = sessionStorage.getItem("rt_countdown_end");
    let endTime: number;
    if (stored) {
      endTime = parseInt(stored);
    } else {
      endTime = Date.now() + 24 * 60 * 60 * 1000;
      sessionStorage.setItem("rt_countdown_end", endTime.toString());
    }

    const tick = () => {
      const diff = Math.max(0, endTime - Date.now());
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      setTimeLeft({ hours, minutes, seconds });
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex gap-3 justify-center" data-testid="countdown-timer">
      {[
        { value: timeLeft.hours, label: "Timer" },
        { value: timeLeft.minutes, label: "Min" },
        { value: timeLeft.seconds, label: "Sek" },
      ].map((unit, idx) => (
        <div key={idx} className="flex flex-col items-center">
          <span className="text-3xl md:text-4xl font-mono font-bold text-white bg-[#1C1C1C] rounded-lg px-4 py-2 min-w-[70px] text-center border border-[#D4AF37]/30">
            {String(unit.value).padStart(2, "0")}
          </span>
          <span className="text-xs text-stone-500 mt-1 uppercase tracking-wider">{unit.label}</span>
        </div>
      ))}
    </div>
  );
}

const trustPoints = [
  { icon: ShieldCheck, text: "14 dagers angrerett" },
  { icon: Truck, text: "Rask levering med Posten" },
  { icon: Tag, text: "Ingen bindingstid" },
];

function TilbudPage() {
  useUtmCapture();

  const scrollToOrder = () => {
    const el = document.getElementById("order-form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <SEOHead
        title="Tilbud - 40% rabatt på Royal Tan betakaroten"
        description="Spar 40% på Royal Tan betakaroten i dag. Norges mest populære kosttilskudd for naturlig brunfarge. Gratis frakt og 100 dagers åpent kjøp."
        canonicalPath="/lp/tilbud"
        keywords="betakaroten tilbud, Royal Tan rabatt, kosttilskudd tilbud, betakaroten pris, Royal Tan kampanje"
        noIndex
      />
      <Header />

      <section className="relative pt-32 pb-16 md:pt-44 md:pb-24 bg-gradient-to-b from-[#1C1C1C] via-[#1C1C1C] to-[#2A2A2A]" data-testid="section-hero-tilbud">
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute top-20 left-10 w-64 h-64 bg-[#D4AF37]/5 rounded-full blur-3xl" />
          <div className="absolute bottom-20 right-10 w-80 h-80 bg-[#D4AF37]/5 rounded-full blur-3xl" />
        </div>

        <div className="container mx-auto px-4 max-w-5xl relative z-10">
          <div className="text-center">
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <div className="inline-flex items-center gap-2 bg-red-600/20 text-red-400 text-sm font-bold uppercase tracking-widest px-5 py-2 rounded-full mb-6 border border-red-500/30" data-testid="badge-tilbud">
                <Zap className="w-4 h-4" />
                Begrenset tilbud
              </div>

              <h1 className="text-5xl md:text-7xl font-serif text-white mb-2 leading-tight" data-testid="heading-tilbud">
                SPAR <span className="text-[#D4AF37]">40%</span>
              </h1>
              <p className="text-xl md:text-2xl text-stone-400 mb-8">på Royal Tan — Norges mest komplette skjønnhetstilskudd</p>

              <div className="flex items-center justify-center gap-6 mb-8">
                <div className="text-center">
                  <span className="text-stone-500 line-through text-2xl">kr 299,-</span>
                  <span className="block text-xs text-stone-600 mt-1">Ordinær pris</span>
                </div>
                <div className="w-16 h-16 rounded-full bg-[#D4AF37] flex items-center justify-center shadow-xl shadow-[#D4AF37]/30" data-testid="badge-discount-circle">
                  <span className="text-black font-black text-lg">-40%</span>
                </div>
                <div className="text-center">
                  <span className="text-[#D4AF37] text-4xl font-black">kr 179,-</span>
                  <span className="block text-xs text-stone-400 mt-1">Din pris i dag</span>
                </div>
              </div>

              <div className="flex justify-center gap-1 mb-6">
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} className="w-5 h-5 fill-[#D4AF37] text-[#D4AF37]" />
                ))}
                <span className="ml-2 text-white text-sm font-medium">4.9/5 — 200+ anmeldelser</span>
              </div>

              <Button
                size="lg"
                onClick={() => { trackCTA("tilbud_hero_cta"); scrollToOrder(); }}
                className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-12 py-5 text-xl rounded-full shadow-xl shadow-[#D4AF37]/30 hover:scale-105 transition-all"
                data-testid="button-hero-cta"
              >
                Hent tilbudet nå — kr 179,-
              </Button>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="mt-12 bg-[#0D0D0D] border border-[#D4AF37]/20 rounded-2xl p-8 max-w-md mx-auto"
          >
            <div className="flex items-center gap-2 justify-center mb-4">
              <Clock className="w-5 h-5 text-[#D4AF37]" />
              <span className="text-white font-bold uppercase tracking-wider text-sm">Tilbudet utløper om</span>
            </div>
            <CountdownTimer />
          </motion.div>
        </div>
      </section>

      <section className="py-16 bg-white border-b border-stone-100" data-testid="section-trust">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="flex flex-wrap justify-center gap-8 md:gap-16">
            {trustPoints.map((tp, idx) => (
              <div key={idx} className="flex items-center gap-3" data-testid={`trust-${idx}`}>
                <tp.icon className="w-6 h-6 text-[#D4AF37]" />
                <span className="text-stone-700 font-medium">{tp.text}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 bg-[#FDFCF8]" data-testid="section-what-you-get">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <motion.div initial={{ opacity: 0, x: -30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
              <img src={bottleBoxImage} alt="Royal Tan flaske og eske" className="max-w-[380px] mx-auto" loading="lazy" />
            </motion.div>
            <div>
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-6">Dette får du</h2>
              <ul className="space-y-4 mb-8">
                {[
                  "60 høykonsentrerte tabletter (30 dagers forbruk)",
                  "21 aktive virkestoffer i én tablett",
                  "20 mg betakaroten — Norges høyeste dose",
                  "Kollagen, Biotin & Sink for hud, hår og negler",
                  "Piperin for opptil 150% bedre opptak",
                  "Produsert under GMP-standard i EU",
                ].map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3" data-testid={`feature-${idx}`}>
                    <CheckCircle className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
                    <span className="text-stone-700">{item}</span>
                  </li>
                ))}
              </ul>
              <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/20 rounded-xl p-5">
                <div className="flex items-center gap-3">
                  <Tag className="w-5 h-5 text-[#D4AF37]" />
                  <div>
                    <p className="font-bold text-[#1C1C1C]">Velkomsttilbud: Spar kr 120,-</p>
                    <p className="text-sm text-stone-600">Første pakke kun kr 179,- + 49 kr frakt. Ingen bindingstid.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <OrderSection />
      <Footer />
    </div>
  );
}

export default TilbudPage;
