import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { ArrowRight, Sun, Zap, Droplets, Gem, ShieldCheck } from "lucide-react";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { useConversionTracking } from "@/hooks/useAnalytics";
import { useABTest } from "@/hooks/useABTest";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";
import mobileBottleImage from "@assets/RT_Flaske_2024_PNG_5_1768361390655.webp";
import heroVideo1 from "@assets/generated_videos/long_nordic_poolside_relaxation.mp4";
import heroVideo2 from "@assets/generated_videos/long_beach_sunset_walk_opt.mp4";
import heroVideo3 from "@assets/generated_videos/long_yacht_celebration_clip.mp4";
import heroVideo4 from "@assets/generated_videos/tanned_women_relaxing_poolside_video.mp4";
import heroVideo5 from "@assets/generated_videos/nordic_women_poolside_loop_video.mp4";
import heroVideo6 from "@assets/generated_videos/tanned_skin_close-up_beauty.mp4";
import heroVideo7 from "@assets/generated_videos/nordic_friends_yacht_celebration.mp4";
import heroVideo8 from "@assets/generated_videos/golden_sunlight_rays_opt.mp4";
import heroVideo9 from "@assets/generated_videos/tanned_skin_sunlight.mp4";
import heroVideo10 from "@assets/generated_videos/golden_summer_beach_slow_motion_opt.mp4";
import heroVideo11 from "@assets/generated_videos/seamless_nordic_poolside_loop.mp4";

const heroVideos = [
  heroVideo1, heroVideo2, heroVideo3,
  heroVideo4, heroVideo5, heroVideo6,
  heroVideo7, heroVideo8, heroVideo9,
  heroVideo10, heroVideo11,
];

const benefits = [
  {
    icon: Sun,
    title: "Naturlig Glød",
    description: "Betakaroten gir naturlig glød & farge uten sol"
  },
  {
    icon: Droplets,
    title: "Hudstruktur",
    description: "Kollagen styrker hudens struktur, elastisitet og fuktighet"
  },
  {
    icon: Zap,
    title: "Maksimalt Opptak",
    description: "Piperin øker opptaket med opptil 150%"
  },
  {
    icon: Gem,
    title: "Skjønnhet",
    description: "Biotin & Sink for sterkere hår og negler"
  }
];

export function Hero() {
  const videoARef = useRef<HTMLVideoElement>(null);
  const videoBRef = useRef<HTMLVideoElement>(null);
  const activeSlotRef = useRef<"a" | "b">("a");
  const [activeSlot, setActiveSlot] = useState<"a" | "b">("a");
  const [fading, setFading] = useState(false);
  const nextQueueIdx = useRef(2);
  const isFadingRef = useRef(false);
  const videoPlayTracked = useRef(false);
  const { trackConversion } = useConversionTracking();

  const heroHeadline = useABTest('/', 'Overskrift');
  const heroCta = useABTest('/', 'CTA-knapp');

  const scrollToOrderForm = () => {
    const orderForm = document.getElementById('order-form');
    if (orderForm) {
      orderForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    const a = videoARef.current;
    const b = videoBRef.current;
    if (a) {
      a.src = heroVideos[0];
      a.load();
      a.play().catch(() => {});
    }
    if (b) {
      b.src = heroVideos[1];
      b.load();
    }
  }, []);

  const getActiveEl = () =>
    activeSlotRef.current === "a" ? videoARef.current : videoBRef.current;
  const getInactiveEl = () =>
    activeSlotRef.current === "a" ? videoBRef.current : videoARef.current;

  const handleTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const video = e.currentTarget;
    if (!videoPlayTracked.current && video.duration && video.currentTime / video.duration > 0.5) {
      videoPlayTracked.current = true;
      trackConversion("video_play", { videoId: "hero_video", page: "/" });
    }
    if (video !== getActiveEl() || isFadingRef.current || !video.duration) return;
    if (video.duration - video.currentTime <= 1.5) {
      isFadingRef.current = true;
      getInactiveEl()?.play().catch(() => {});
      setFading(true);
    }
  };

  const handleEnded = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    // Only the currently active slot should trigger a slot swap
    if (e.currentTarget !== getActiveEl()) return;

    const newActive = activeSlotRef.current === "a" ? "b" : "a";
    const nowInactiveEl = activeSlotRef.current === "a" ? videoARef.current : videoBRef.current;

    const nextSrc = heroVideos[nextQueueIdx.current % heroVideos.length];
    nextQueueIdx.current++;

    if (nowInactiveEl) {
      nowInactiveEl.src = nextSrc;
      nowInactiveEl.load();
    }

    activeSlotRef.current = newActive;
    setActiveSlot(newActive);
    setFading(false);
    isFadingRef.current = false;
  };

  const isAVisible = fading ? activeSlot !== "a" : activeSlot === "a";
  const isBVisible = fading ? activeSlot !== "b" : activeSlot === "b";

  return (
    <section className="relative pt-32 pb-20 md:pt-40 md:pb-28 overflow-hidden bg-[#FAF9F6]">
      {/* Background Videos with Crossfade */}
      <div className="absolute inset-0 z-0 overflow-hidden">
        <video
          ref={videoARef}
          muted
          playsInline
          preload="auto"
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[1500ms] ease-in-out ${isAVisible ? "opacity-100" : "opacity-0"}`}
        />
        <video
          ref={videoBRef}
          muted
          playsInline
          preload="metadata"
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[1500ms] ease-in-out ${isBVisible ? "opacity-100" : "opacity-0"}`}
        />
      </div>
      {/* Dark overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/75 via-[#1C1C1C]/65 to-[#2A2A2A]/80 z-0" />
      <div className="container mx-auto px-4 max-w-7xl relative z-10">
        {/* Header Section */}
        <div className="text-center mb-10">
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-4xl md:text-6xl font-serif leading-[1.1] text-primary mb-4 max-w-3xl mx-auto drop-shadow-sm"
          >
            <span className="block text-white text-2xl md:text-3xl font-normal mb-2">{heroHeadline.content ? '' : 'Slik får du den'}</span>
            {heroHeadline.content || 'Solbrune Sommergløden'}
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-lg text-stone-300 max-w-xl mx-auto"
          >Ditt Produkt kombinerer 21 potente virkestoffer for å gi deg en dypere farge + sunnere hud, hår og negler.</motion.p>
        </div>

        {/* Product with Benefits Layout */}
        <div className="relative max-w-5xl mx-auto mb-10">
          <div className="flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-16">
            
            {/* Left Benefits */}
            <motion.div 
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="hidden lg:flex flex-col gap-12"
            >
              {benefits.slice(0, 2).map((benefit, idx) => (
                <div key={idx} className="flex items-start gap-4 max-w-[280px]">
                  <div className="flex flex-col items-end text-right flex-1">
                    <h3 className="font-bold text-white text-base uppercase tracking-wide mb-1.5">{benefit.title}</h3>
                    <p className="text-base text-stone-300 leading-snug">{benefit.description}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 mt-0.5">
                    <benefit.icon size={24} strokeWidth={1.5} className="text-[#D4AF37] drop-shadow-[0_2px_4px_rgba(212,175,55,0.3)]" />
                    <div className="w-12 h-px bg-gradient-to-r from-[#D4AF37]/60 to-[#D4AF37]/20" />
                  </div>
                </div>
              ))}
            </motion.div>

            {/* Center Product Image */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="relative z-10 w-full max-w-[380px] lg:max-w-[500px]"
            >
              <img 
                src={mobileBottleImage} 
                alt="Ditt Produkt Bottle" 
                loading="eager"
                decoding="async"
                fetchPriority="high"
                className="object-contain w-full h-auto max-h-[440px] drop-shadow-2xl hover:scale-105 transition-transform duration-700 md:hidden block mx-auto"
              />
              <img 
                src={bottleImage} 
                alt="Ditt Produkt Bottle and Box" 
                loading="eager"
                decoding="async"
                fetchPriority="high"
                className="object-contain w-full h-auto max-h-[480px] drop-shadow-2xl hover:scale-105 transition-transform duration-700 hidden md:block mx-auto"
              />
            </motion.div>

            {/* Right Benefits */}
            <motion.div 
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="hidden lg:flex flex-col gap-12"
            >
              {benefits.slice(2, 4).map((benefit, idx) => (
                <div key={idx} className="flex items-start gap-4 max-w-[280px]">
                  <div className="flex items-center gap-3 shrink-0 mt-0.5">
                    <div className="w-12 h-px bg-gradient-to-l from-[#D4AF37]/60 to-[#D4AF37]/20" />
                    <benefit.icon size={24} strokeWidth={1.5} className="text-[#D4AF37] drop-shadow-[0_2px_4px_rgba(212,175,55,0.3)]" />
                  </div>
                  <div className="flex flex-col items-start text-left flex-1">
                    <h3 className="font-bold text-white text-base uppercase tracking-wide mb-1.5">{benefit.title}</h3>
                    <p className="text-base text-stone-300 leading-snug">{benefit.description}</p>
                  </div>
                </div>
              ))}
            </motion.div>
          </div>
          
          {/* Mobile Benefits - horizontal scroll */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="lg:hidden grid grid-cols-2 gap-4 mt-8"
          >
            {benefits.map((benefit, idx) => (
              <div key={idx} className="flex flex-col items-center text-center p-4 bg-black/40 backdrop-blur-sm rounded-xl border border-white/10">
                <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#D4AF37]/30 via-[#D4AF37]/20 to-[#D4AF37]/10 flex items-center justify-center mb-2 border border-[#D4AF37]/30 shadow-md shadow-[#D4AF37]/10">
                  <benefit.icon size={20} strokeWidth={1.5} className="text-[#D4AF37]" />
                </div>
                <h3 className="font-bold text-white text-xs uppercase tracking-wide mb-1">{benefit.title}</h3>
                <p className="text-xs text-stone-300 leading-snug">{benefit.description}</p>
              </div>
            ))}
          </motion.div>
        </div>

        {/* CTA Section */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="flex flex-col items-center justify-center"
        >
          <Button 
            size="lg" 
            onClick={() => { trackCTA('hero_bestill'); scrollToOrderForm(); }}
            className="group relative bg-gradient-to-r from-[#D4AF37] via-[#E5C76B] to-[#D4AF37] hover:from-[#C9A432] hover:via-[#DAB85C] hover:to-[#C9A432] text-[#1C1C1C] font-bold h-auto py-4 px-10 text-lg rounded-full shadow-[0_4px_30px_rgba(212,175,55,0.5)] hover:shadow-[0_6px_40px_rgba(212,175,55,0.7)] hover:scale-[1.02] transition-all duration-300 mb-5 border border-[#D4AF37]/30 overflow-hidden"
          >
            <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
            <span className="flex items-center gap-4 relative z-10">
              <span className="flex flex-col items-start leading-tight">
                <span className="text-lg font-bold tracking-wide">{heroCta.content || 'Bestill Ditt Produkt nå'}</span>
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span className="line-through opacity-60">299,-</span>
                  <span className="bg-black/20 px-2 py-0.5 rounded-full text-xs font-bold">-40%</span>
                  <span className="font-bold">179,-</span>
                </span>
              </span>
              <span className="w-10 h-10 rounded-full bg-black/20 flex items-center justify-center group-hover:bg-black/30 transition-colors">
                <ArrowRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </span>
          </Button>
          
          {/* Trust badges */}
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-stone-300 text-sm">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>14 dagers angrerett</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 bg-[#D4AF37] rounded-full" />
              <span>Ingen bindingstid</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 bg-[#D4AF37] rounded-full" />
              <span>Trygt levert av Posten</span>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
