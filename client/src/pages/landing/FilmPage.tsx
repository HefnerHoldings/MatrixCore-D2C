import { useEffect, useRef, useState, useCallback } from "react";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackViewContent, fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { OrderSection } from "@/components/landing/OrderSection";
import { Play, Pause, SkipForward, Volume2, VolumeX, ChevronRight } from "lucide-react";

import blackCarrotImg from "@assets/generated_images/luxury_black_carrot_betacarotene_texture.webp";
import copperImg from "@assets/generated_images/luxury_copper_mineral_texture.webp";
import scienceImg from "@assets/generated_images/golden_beta-carotene_science_visual.webp";
import productImg from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";
import skinImg from "@assets/generated_images/golden_tanned_skin_close_up.webp";
import skinImg2 from "@assets/generated_images/tanned_skin_with_water_droplets_golden_hour.webp";
import moleculeImg from "@assets/generated_images/abstract_golden_molecules_absorption.webp";
import goldSourceImg from "@assets/generated_images/golden_molecular_absorption_background.webp";
import piperinImg from "@assets/generated_images/abstract_black_carrot_and_beta_carotene_liquid_texture.webp";
import womanImg from "@assets/generated_images/happy_fit_woman_in_bikini_holding_royal_tan_bottle.webp";

import videoHook from "@assets/generated_videos/blog_hero_golden_skin.mp4";
import videoProblem from "@assets/generated_videos/long_beach_sunset_walk.mp4";
import videoScience from "@assets/generated_videos/laboratory_science.mp4";
import videoProduct from "@assets/generated_videos/royal_tan_tablet_bottling.mp4";
import videoIng05a from "@assets/generated_videos/ingredients/blackcarrot_anthocyanin.mp4";
import videoIng05b from "@assets/generated_videos/ingredients/pepper_piperin.mp4";
import videoIng05c from "@assets/generated_videos/ingredients/copper_kobber.mp4";
import videoIng05d from "@assets/generated_videos/ingredients/carrots_betacarotene.mp4";
import videoTestimonial from "@assets/generated_videos/long_nordic_poolside_relaxation.mp4";
import videoTimeline from "@assets/generated_videos/golden_sunlight_rays.mp4";
import videoCta from "@assets/generated_videos/golden_summer_beach_slow_motion.mp4";

interface SceneConfig {
  id: number;
  label: string;
  clipSrc: string;
  fallbackPoster: string;
  storyboardDuration: number;
  voiceOver: string;
  overlayTitle?: string;
  overlaySubtitle?: string;
  tag?: string;
  scienceSteps?: { icon: string; text: string; badge?: string }[];
  ingredients?: { icon: string; name: string; sub: string }[];
  timeline?: { week: string; label: string; check: string }[];
  ctaItems?: string[];
  socialProof?: { count: string; quote: string };
  testimonial?: { text: string; name: string };
}

const SCENES: SceneConfig[] = [
  {
    id: 0,
    label: "01 · Hook",
    clipSrc: videoHook,
    fallbackPoster: skinImg,
    storyboardDuration: 6,
    voiceOver: "Hva er egentlig forskjellen på disse to hudtonene?",
    overlayTitle: "Hva er forskjellen?",
    tag: "Beauty from Within",
  },
  {
    id: 1,
    label: "02 · Problem",
    clipSrc: videoProblem,
    fallbackPoster: skinImg2,
    storyboardDuration: 8,
    voiceOver:
      "Mange nordmenn bruker timer i solen — uten å bli skikkelig brune. Andre har prøvd betakaroten, men endte opp med oransje skjær. Problemet er ikke mangelen på sol. Det er hva som skjer inne i huden din.",
    overlayTitle: "Problemet er ikke solen.",
    overlaySubtitle: "Det er hva som skjer inne i kroppen din.",
  },
  {
    id: 2,
    label: "03 · Vitenskap",
    clipSrc: videoScience,
    fallbackPoster: moleculeImg,
    storyboardDuration: 12,
    voiceOver:
      "Brunfarge styres av enzymet tyrosinase — som er avhengig av kobber for å virke. Uten nok kobber bremses melaninproduksjonen. Betakaroten gjør noe annerledes: det lagres i hudens fettlag og gir en gyllen undertone innenfra. Forskning viser at karotenoid-glød oppfattes som like attraktivt som solbrenthet.",
    scienceSteps: [
      { icon: "☀️", text: "UV-stråler aktiverer melanocytter" },
      { icon: "⚡", text: "Tyrosinase-enzym trenger KOBBER", badge: "KOBBER" },
      { icon: "🤎", text: "Melanin produseres → Brunfarge" },
      { icon: "🥕", text: "Betakaroten lagres i fettlaget", badge: "GOLD SOURCE" },
      { icon: "✨", text: "Gyllen undertone innenfra" },
    ],
  },
  {
    id: 3,
    label: "04 · Royal Tan",
    clipSrc: videoProduct,
    fallbackPoster: productImg,
    storyboardDuration: 6,
    voiceOver:
      "Royal Tan er formulert for å adressere hele denne prosessen. Naturlig betakaroten fra Gold Source, kobber for melaninproduksjonen, og Black Carrot med antocyaniner som eliminerer oransje skjær.",
    overlayTitle: "ROYAL TAN",
    overlaySubtitle: "Naturlig glød fra innsiden",
    tag: "21 aktive ingredienser",
  },
  {
    id: 4,
    label: "05a · Black Carrot",
    clipSrc: videoIng05a,
    fallbackPoster: blackCarrotImg,
    storyboardDuration: 3,
    voiceOver: "Black Carrot fra Tyrkia — antocyaniner som dypner fargen og motvirker oransje skjær.",
    overlayTitle: "Black Carrot",
    overlaySubtitle: "Dypner fargen · Ingen oransje skjær",
    tag: "Antocyaniner",
  },
  {
    id: 5,
    label: "05b · Piperin",
    clipSrc: videoIng05b,
    fallbackPoster: piperinImg,
    storyboardDuration: 3,
    voiceOver: "Piperin — bio-enhancer som øker opptaket av betakaroten med opptil 200 prosent.",
    overlayTitle: "Piperin",
    overlaySubtitle: "+150–200% opptak av betakaroten*",
    tag: "Bio-Enhancer",
  },
  {
    id: 6,
    label: "05c · Kobber",
    clipSrc: videoIng05c,
    fallbackPoster: copperImg,
    storyboardDuration: 2,
    voiceOver: "Kobber — 100% av daglig anbefalt inntak. Aktiverer tyrosinase og melaninproduksjonen.",
    overlayTitle: "Kobber 1 mg",
    overlaySubtitle: "Aktiverer melaninproduksjonen",
    tag: "100% DRI",
    ingredients: [
      { icon: "⚗️", name: "Kobber 1 mg — 100% av dagsdose", sub: "Tyrosinase-kofaktor" },
      { icon: "💊", name: "21 aktive ingredienser", sub: "Hud · Hår · Negler · Brunfarge" },
    ],
  },
  {
    id: 7,
    label: "05d · 21 ingredienser",
    clipSrc: videoIng05d,
    fallbackPoster: goldSourceImg,
    storyboardDuration: 3,
    voiceOver:
      "Formelen inneholder 21 aktive ingredienser inkludert kollagen med vitamin C, biotin, sink og 8 B-vitaminer for hud, hår og negler.",
    overlayTitle: "21 aktive ingredienser",
    overlaySubtitle: "Hud · Hår · Negler · Brunfarge",
    tag: "Betakaroten 20 mg Gold Source",
  },
  {
    id: 8,
    label: "06 · Anbefalinger",
    clipSrc: videoTestimonial,
    fallbackPoster: womanImg,
    storyboardDuration: 7,
    voiceOver:
      "Over 50 000 nordmenn har allerede prøvd Royal Tan. Mange rapporterer dypere brunfarge, bedre toleranse mot sol, og sterkere hår og negler — allerede etter 4 til 6 uker.",
    socialProof: {
      count: "50 000+",
      quote: "For første gang i livet ble jeg faktisk brun",
    },
    testimonial: {
      text: '"Jeg trodde aldri jeg skulle oppleve å bli brun. Nå er fargen dyp og gyllen — ikke oransje som med andre produkter."',
      name: "— Marianne Svendsen, 36",
    },
  },
  {
    id: 9,
    label: "07 · Tidslinje",
    clipSrc: videoTimeline,
    fallbackPoster: scienceImg,
    storyboardDuration: 5,
    voiceOver: "Start 6 uker før ferien. Synlig glød fra uke 5. Full effekt etter 7 til 8 uker.",
    timeline: [
      { week: "Uke 1–2", label: "Opptak starter", check: "✓" },
      { week: "Uke 3–4", label: "Friskere utseende", check: "✓✓" },
      { week: "Uke 5–6", label: "Synlig glød", check: "✓✓✓" },
      { week: "Uke 7–8", label: "Full effekt", check: "✓✓✓✓" },
    ],
    overlaySubtitle: "Start nå → Klar til sommeren",
  },
  {
    id: 10,
    label: "08 · Bestill nå",
    clipSrc: videoCta,
    fallbackPoster: womanImg,
    storyboardDuration: 5,
    voiceOver:
      "Bestill Royal Tan i dag — med 40 prosent velkomstrabatt, fri frakt og 14 dagers angrerett. Ingen bindingstid. Gå til betakaroten.plus.",
    ctaItems: [
      "40% VELKOMSTRABATT",
      "Fri frakt · Ingen bindingstid",
      "14 dagers angrerett",
      "betakaroten.plus",
    ],
  },
];

const TOTAL_STORYBOARD_DURATION = SCENES.reduce((sum, s) => sum + s.storyboardDuration, 0);

const secondsBeforeScene = (idx: number) =>
  SCENES.slice(0, idx).reduce((sum, s) => sum + s.storyboardDuration, 0);

export default function FilmPage() {
  useUtmCapture();

  const [currentScene, setCurrentScene] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [hasStarted, setHasStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [overallElapsed, setOverallElapsed] = useState(0);

  const videoRefs = useRef<(HTMLVideoElement | null)[]>(Array(SCENES.length).fill(null));
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const currentSceneIdxRef = useRef(0);

  useEffect(() => {
    fbTrackViewContent("film-page");
  }, []);

  const scrollToOrder = () => {
    const el = document.getElementById("film-order");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const stopProgressTracking = useCallback(() => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  }, []);

  const startProgressTracking = useCallback((sceneIdx: number) => {
    stopProgressTracking();
    progressTimerRef.current = setInterval(() => {
      const video = videoRefs.current[sceneIdx];
      if (!video || video.duration === 0 || isNaN(video.duration)) return;
      const prog = (video.currentTime / video.duration) * 100;
      setSceneProgress(Math.min(prog, 100));
      const elapsed =
        secondsBeforeScene(sceneIdx) +
        (video.currentTime / video.duration) * SCENES[sceneIdx].storyboardDuration;
      setOverallElapsed(Math.min(elapsed, TOTAL_STORYBOARD_DURATION));
    }, 100);
  }, [stopProgressTracking]);

  const handleSceneEnded = useCallback(() => {
    stopProgressTracking();
    const next = currentSceneIdxRef.current + 1;
    if (next < SCENES.length) {
      const video = videoRefs.current[next];
      if (video) {
        video.currentTime = 0;
        video.play().catch(() => {});
      }
      currentSceneIdxRef.current = next;
      setCurrentScene(next);
      setSceneProgress(0);
      startProgressTracking(next);
    } else {
      setIsPlaying(false);
      setFinished(true);
      setSceneProgress(100);
      setOverallElapsed(TOTAL_STORYBOARD_DURATION);
    }
  }, [stopProgressTracking, startProgressTracking]);

  const goToScene = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= SCENES.length) return;
      stopProgressTracking();

      videoRefs.current.forEach((v, i) => {
        if (v && i !== idx) {
          v.pause();
          v.currentTime = 0;
        }
      });

      currentSceneIdxRef.current = idx;
      setCurrentScene(idx);
      setSceneProgress(0);
      setOverallElapsed(secondsBeforeScene(idx));
      setFinished(false);
      setHasStarted(true);
      setIsPlaying(true);

      setTimeout(() => {
        const video = videoRefs.current[idx];
        if (video) {
          video.currentTime = 0;
          video.play().catch(() => {});
          startProgressTracking(idx);
        }
      }, 50);
    },
    [stopProgressTracking, startProgressTracking]
  );

  const handlePlayPause = () => {
    const video = videoRefs.current[currentScene];
    if (!video) return;
    if (isPlaying) {
      video.pause();
      stopProgressTracking();
      setIsPlaying(false);
    } else {
      video.play().catch(() => {});
      startProgressTracking(currentScene);
      setIsPlaying(true);
    }
  };

  const handleNext = () => {
    if (currentScene < SCENES.length - 1) {
      goToScene(currentScene + 1);
    }
  };

  const handleToggleMute = () => {
    setMuted((m) => {
      const newMuted = !m;
      videoRefs.current.forEach((v) => {
        if (v) v.muted = newMuted;
      });
      return newMuted;
    });
  };

  useEffect(() => {
    return () => stopProgressTracking();
  }, [stopProgressTracking]);

  const scene = SCENES[currentScene];
  const elapsedSec = Math.floor(overallElapsed);
  const elapsedMin = Math.floor(elapsedSec / 60);
  const elapsedRemSec = elapsedSec % 60;
  const totalProgress = Math.min((overallElapsed / TOTAL_STORYBOARD_DURATION) * 100, 100);

  return (
    <div className="min-h-screen bg-[#0d0d0d] font-sans" data-testid="page-film">
      <SEOHead
        title="Royal Tan — Beauty from Within: 1 minutt som forklarer alt"
        description="Se den komplette vitenskapsvideoen om Royal Tan. Melanin, betakaroten, Black Carrot og piperin — slik fungerer naturlig brunfarge innenfra."
        canonicalPath="/lp/film"
        noIndex
      />

      <header className="sticky top-0 z-50 bg-[#0d0d0d]/95 border-b border-white/10 px-4 py-2.5 backdrop-blur-sm">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <span className="text-xs text-white/40 font-medium tracking-wide uppercase">
            Annonsørinnhold
          </span>
          <span className="text-sm font-bold text-[#D4AF37] tracking-wide">Royal Tan</span>
          <button
            onClick={() => {
              trackCTA("film_header_cta");
              fbTrackInitiateCheckout(228);
              scrollToOrder();
            }}
            className="text-xs font-bold text-black bg-[#D4AF37] px-3 py-1.5 hidden sm:block"
            data-testid="button-header-cta"
          >
            Bestill nå
          </button>
        </div>
      </header>

      {/* Intro screen */}
      {!hasStarted && (
        <section
          className="relative overflow-hidden"
          style={{ minHeight: "100svh" }}
          data-testid="section-intro"
        >
          <div className="absolute inset-0">
            <img
              src={skinImg2}
              alt="Gyllen hud i solen"
              className="w-full h-full object-cover opacity-40"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#0d0d0d]/80 via-[#0d0d0d]/50 to-[#0d0d0d]" />
          </div>

          <div
            className="relative z-10 flex flex-col items-center justify-center text-center px-6 py-24"
            style={{ minHeight: "100svh" }}
          >
            <div className="inline-flex items-center gap-2 bg-[#D4AF37]/20 border border-[#D4AF37]/30 px-4 py-1.5 mb-8">
              <span className="w-2 h-2 rounded-full bg-[#D4AF37] animate-pulse" />
              <span className="text-[#D4AF37] text-xs font-bold uppercase tracking-widest">
                1 minutt · Beauty from Within
              </span>
            </div>

            <h1
              className="text-4xl md:text-6xl font-serif text-white leading-tight mb-6 max-w-2xl"
              data-testid="film-headline"
            >
              Hva skjer egentlig
              <span className="block text-[#D4AF37]">inne i huden din?</span>
            </h1>

            <p className="text-white/70 text-lg mb-10 max-w-lg leading-relaxed">
              Se vitenskapsvideoen om melanin, betakaroten og de 5 nøkkelingrediensene som gjør
              Royal Tan unikt. 60 sekunder. Fullstendig forklart.
            </p>

            <button
              onClick={() => goToScene(0)}
              className="group flex items-center gap-3 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-5 text-lg transition-all mb-4"
              data-testid="button-play-film"
            >
              <Play className="w-6 h-6 fill-current" />
              Se filmen nå — 1 minutt
              <ChevronRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </button>

            <p className="text-white/40 text-xs">
              Eller{" "}
              <button
                onClick={() => {
                  trackCTA("film_skip_to_order");
                  scrollToOrder();
                }}
                className="underline text-[#D4AF37]/70 hover:text-[#D4AF37]"
                data-testid="button-skip-order"
              >
                hopp direkte til bestilling ↓
              </button>
            </p>

            <div className="mt-16 grid grid-cols-4 md:grid-cols-6 gap-2 w-full max-w-2xl">
              {SCENES.map((s) => (
                <button
                  key={s.id}
                  onClick={() => goToScene(s.id)}
                  className="text-[9px] text-white/40 hover:text-[#D4AF37] transition-colors leading-tight text-center"
                  data-testid={`scene-nav-${s.id}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* VIDEO PLAYER */}
      {hasStarted && (
        <div
          className="relative w-full bg-black"
          style={{ minHeight: "100svh" }}
          data-testid="film-player"
        >
          {/* Video elements — all mounted; only active one visible */}
          <div className="absolute inset-0 overflow-hidden">
            {SCENES.map((s, idx) => (
              <video
                key={s.id}
                ref={(el) => {
                  videoRefs.current[idx] = el;
                }}
                src={s.clipSrc}
                poster={s.fallbackPoster}
                muted={muted}
                playsInline
                preload={idx <= currentScene + 1 ? "auto" : "none"}
                onEnded={idx === currentScene ? handleSceneEnded : undefined}
                className="absolute inset-0 w-full h-full object-cover"
                style={{
                  display: idx === currentScene ? "block" : "none",
                  filter: "brightness(0.35) saturate(1.2)",
                }}
                data-testid={`video-clip-${s.id}`}
              />
            ))}
            <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80" />
          </div>

          {/* Scene tag pill */}
          {scene.tag && (
            <div className="absolute top-16 left-0 right-0 z-10 flex justify-center">
              <span className="bg-[#D4AF37] text-black text-xs font-bold px-3 py-1 uppercase tracking-widest">
                {scene.tag}
              </span>
            </div>
          )}

          {/* Scene-specific overlay content */}
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center"
            style={{ paddingTop: "60px", paddingBottom: "130px" }}
          >
            {/* Scene 0: Hook */}
            {scene.id === 0 && (
              <div className="scene-content" data-testid="scene-content-0">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-4 font-mono">
                  Scène 1 · 0:00–0:06
                </p>
                <h2 className="text-4xl md:text-6xl font-serif text-white font-bold leading-tight mb-6">
                  {scene.overlayTitle}
                </h2>
                <div className="flex items-center justify-center gap-6 mt-4">
                  <div className="text-center">
                    <div className="w-20 h-20 md:w-28 md:h-28 rounded-full border-2 border-white/20 bg-stone-200/30" />
                    <p className="text-white/40 text-xs mt-2">Norsk vinterhud</p>
                  </div>
                  <span className="text-[#D4AF37] text-2xl">↔</span>
                  <div className="text-center">
                    <div className="w-20 h-20 md:w-28 md:h-28 rounded-full border-2 border-[#D4AF37]/50 overflow-hidden">
                      <img src={skinImg} alt="Gyllen hud" className="w-full h-full object-cover" />
                    </div>
                    <p className="text-[#D4AF37] text-xs mt-2">Gyllen glød</p>
                  </div>
                </div>
              </div>
            )}

            {/* Scene 1: Problem */}
            {scene.id === 1 && (
              <div className="scene-content" data-testid="scene-content-1">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
                  Scène 2 · 0:06–0:14
                </p>
                <div className="inline-block bg-red-500/20 border border-red-400/30 px-4 py-1.5 mb-6">
                  <span className="text-red-300 text-xs font-bold uppercase tracking-widest">
                    Gjenkjenner du deg?
                  </span>
                </div>
                <h2 className="text-3xl md:text-5xl font-serif text-white font-bold leading-tight mb-4">
                  {scene.overlayTitle}
                </h2>
                {scene.overlaySubtitle && (
                  <p className="text-xl text-[#D4AF37] font-light">{scene.overlaySubtitle}</p>
                )}
                <div className="mt-8 flex items-center gap-3 bg-white/5 border border-white/10 px-5 py-3">
                  <span className="text-2xl">❌</span>
                  <span className="text-white/70 text-sm">
                    Vanlig billig betakaroten → Oransje skjær
                  </span>
                </div>
              </div>
            )}

            {/* Scene 2: Science */}
            {scene.id === 2 && (
              <div className="w-full max-w-lg scene-content" data-testid="scene-content-2">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
                  Scène 3 · 0:14–0:26 · Vitenskapsdelen
                </p>
                <h2 className="text-2xl md:text-3xl font-serif text-white font-bold mb-5">
                  Melanin + Betakaroten
                </h2>
                <div className="space-y-3">
                  {scene.scienceSteps?.map((step, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-4 bg-white/5 border border-white/10 px-4 py-3"
                      data-testid={`science-step-${idx}`}
                    >
                      <span className="text-xl flex-shrink-0">{step.icon}</span>
                      <span className="text-white text-sm font-medium">{step.text}</span>
                      {step.badge && (
                        <span className="ml-auto text-[#D4AF37] text-xs font-bold bg-[#D4AF37]/10 px-2 py-0.5 flex-shrink-0">
                          {step.badge}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-white/40 text-xs italic">
                  PLOS ONE: Karotenoid-glød = Like attraktivt som solbrenthet
                </p>
              </div>
            )}

            {/* Scene 3: Product reveal */}
            {scene.id === 3 && (
              <div className="scene-content" data-testid="scene-content-3">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
                  Scène 4 · 0:26–0:32
                </p>
                <img
                  src={productImg}
                  alt="Royal Tan"
                  className="w-40 md:w-56 mx-auto mb-6 drop-shadow-2xl"
                  style={{ animation: "floatUp 3s ease-in-out infinite" }}
                />
                <h2 className="text-3xl md:text-5xl font-serif text-white font-bold mb-3 tracking-widest uppercase">
                  {scene.overlayTitle}
                </h2>
                <p className="text-[#D4AF37] text-lg font-light mb-6">{scene.overlaySubtitle}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {["Betakaroten 20 mg", "Black Carrot", "Kobber 1 mg", "Piperin 1,5 mg"].map(
                    (item) => (
                      <span
                        key={item}
                        className="text-xs bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37] px-3 py-1"
                      >
                        {item}
                      </span>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Scenes 4–7: Ingredient clips (05a–05d) */}
            {scene.id >= 4 && scene.id <= 7 && (
              <div className="scene-content" data-testid={`scene-content-${scene.id}`}>
                <p className="text-white/60 text-xs uppercase tracking-widest mb-4 font-mono">
                  {scene.label}
                </p>
                <h2 className="text-3xl md:text-5xl font-serif text-white font-bold mb-3">
                  {scene.overlayTitle}
                </h2>
                {scene.overlaySubtitle && (
                  <p className="text-[#D4AF37] text-lg font-light mt-2">{scene.overlaySubtitle}</p>
                )}
                {scene.ingredients && (
                  <div className="mt-6 space-y-3 w-full max-w-md">
                    {scene.ingredients.map((ing, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-4 bg-[#D4AF37]/5 border border-[#D4AF37]/20 px-4 py-3"
                        data-testid={`ingredient-card-${scene.id}-${idx}`}
                      >
                        <span className="text-2xl flex-shrink-0">{ing.icon}</span>
                        <div className="text-left">
                          <p className="text-white text-sm font-bold">{ing.name}</p>
                          <p className="text-[#D4AF37]/70 text-xs">{ing.sub}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Scene 8: Testimonial */}
            {scene.id === 8 && (
              <div className="w-full max-w-lg scene-content" data-testid="scene-content-8">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
                  Scène 6 · 0:43–0:50 · Kundeanbefalinger
                </p>
                {scene.socialProof && (
                  <div className="mb-4" data-testid="social-proof">
                    <p className="text-5xl md:text-7xl font-serif text-[#D4AF37] font-bold">
                      {scene.socialProof.count}
                    </p>
                    <p className="text-white/60 text-sm uppercase tracking-widest">nordmenn</p>
                  </div>
                )}
                <div className="flex justify-center gap-1 mb-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <span key={i} className="text-[#D4AF37] text-xl">★</span>
                  ))}
                </div>
                {scene.testimonial && (
                  <div className="bg-white/5 border border-white/10 px-6 py-4" data-testid="testimonial">
                    <p className="text-white/90 text-base font-serif italic leading-relaxed mb-3">
                      {scene.testimonial.text}
                    </p>
                    <p className="text-[#D4AF37]/70 text-xs font-medium">{scene.testimonial.name}</p>
                  </div>
                )}
              </div>
            )}

            {/* Scene 9: Timeline */}
            {scene.id === 9 && (
              <div className="w-full max-w-lg scene-content" data-testid="scene-content-9">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
                  Scène 7 · 0:50–0:55 · Tidslinje
                </p>
                <h2 className="text-2xl md:text-3xl font-serif text-white font-bold mb-6">
                  Når ser du resultater?
                </h2>
                <div className="space-y-3">
                  {scene.timeline?.map((step, idx) => (
                    <div key={idx} className="flex items-center gap-4" data-testid={`timeline-step-${idx}`}>
                      <div className="w-16 flex-shrink-0 text-right">
                        <span className="text-[#D4AF37] text-xs font-bold">{step.week}</span>
                      </div>
                      <div className="w-px h-8 bg-[#D4AF37]/30" />
                      <div className="flex-1">
                        <p className="text-white text-sm font-medium">{step.label}</p>
                      </div>
                      <span className="text-[#D4AF37] text-xs font-mono">{step.check}</span>
                    </div>
                  ))}
                </div>
                {scene.overlaySubtitle && (
                  <div className="mt-6 bg-[#D4AF37] text-black text-center py-3 px-6 font-bold">
                    {scene.overlaySubtitle}
                  </div>
                )}
              </div>
            )}

            {/* Scene 10: CTA */}
            {scene.id === 10 && (
              <div className="scene-content" data-testid="scene-content-10">
                <p className="text-white/60 text-xs uppercase tracking-widest mb-6 font-mono">
                  Scène 8 · 0:55–1:00 · Bestill nå
                </p>
                <div className="space-y-3 mb-8">
                  {scene.ctaItems?.map((item, idx) => (
                    <div key={idx} data-testid={`cta-item-${idx}`}>
                      {idx === 0 ? (
                        <p className="text-4xl md:text-6xl font-serif text-[#D4AF37] font-bold">{item}</p>
                      ) : idx === (scene.ctaItems?.length ?? 0) - 1 ? (
                        <p className="text-white/60 text-lg underline">{item}</p>
                      ) : (
                        <p className="text-white text-base">{item}</p>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => {
                    trackCTA("film_scene8_cta");
                    fbTrackInitiateCheckout(228);
                    scrollToOrder();
                  }}
                  className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg transition-all"
                  data-testid="button-film-cta"
                >
                  Bestill Royal Tan — fri frakt
                </button>
              </div>
            )}
          </div>

          {/* Voice-over subtitle */}
          <div className="absolute bottom-20 left-0 right-0 z-20 px-6 text-center">
            <div className="inline-block max-w-2xl">
              <p
                className="text-white text-sm md:text-base leading-relaxed bg-black/70 px-4 py-2 backdrop-blur-sm"
                data-testid="voiceover-text"
                style={{ textShadow: "0 1px 3px rgba(0,0,0,0.8)", borderLeft: "3px solid #D4AF37" }}
              >
                {scene.voiceOver}
              </p>
            </div>
          </div>

          {/* Player controls */}
          <div className="absolute bottom-0 left-0 right-0 z-30 bg-black/80 backdrop-blur-sm px-4 py-3">
            {/* Per-scene progress bars (widths proportional to storyboard durations) */}
            <div className="flex gap-0.5 mb-3 items-end" style={{ height: "6px" }}>
              {SCENES.map((s, idx) => {
                const widthPct = (s.storyboardDuration / TOTAL_STORYBOARD_DURATION) * 100;
                return (
                  <button
                    key={s.id}
                    onClick={() => goToScene(idx)}
                    className="bg-white/20 overflow-hidden rounded-sm cursor-pointer hover:bg-white/40 transition-colors h-full"
                    style={{ width: `${widthPct}%` }}
                    data-testid={`scene-progress-${idx}`}
                    title={s.label}
                  >
                    <div
                      className="h-full bg-[#D4AF37]"
                      style={{
                        width:
                          idx < currentScene ? "100%" : idx === currentScene ? `${sceneProgress}%` : "0%",
                      }}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={handlePlayPause}
                className="text-white hover:text-[#D4AF37] transition-colors"
                data-testid="button-play-pause"
              >
                {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              </button>

              <button
                onClick={handleNext}
                className="text-white/60 hover:text-white transition-colors"
                data-testid="button-next-scene"
              >
                <SkipForward className="w-4 h-4" />
              </button>

              <span className="text-white/50 text-xs font-mono">
                {elapsedMin}:{String(elapsedRemSec).padStart(2, "0")} /{" "}
                {Math.floor(TOTAL_STORYBOARD_DURATION / 60)}:
                {String(TOTAL_STORYBOARD_DURATION % 60).padStart(2, "0")}
              </span>

              <button
                onClick={handleToggleMute}
                className="ml-auto text-white/60 hover:text-white transition-colors"
                data-testid="button-mute-toggle"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <span className="text-[#D4AF37]/70 text-xs font-medium hidden sm:inline">{scene.label}</span>
            </div>

            <div className="mt-2 h-px bg-white/10 w-full rounded overflow-hidden">
              <div className="h-full bg-[#D4AF37]/40" style={{ width: `${totalProgress}%` }} />
            </div>
          </div>

          {/* Finished overlay */}
          {finished && (
            <div
              className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/90 px-6 text-center"
              data-testid="finished-overlay"
            >
              <span className="text-5xl mb-6">✨</span>
              <h2 className="text-3xl md:text-5xl font-serif text-white font-bold mb-4">
                Klar for naturlig glød?
              </h2>
              <p className="text-white/60 text-lg mb-8 max-w-md">
                40% velkomstrabatt · Fri frakt · 14 dagers angrerett · Ingen bindingstid
              </p>
              <button
                onClick={() => {
                  trackCTA("film_finished_cta");
                  fbTrackInitiateCheckout(228);
                  scrollToOrder();
                }}
                className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-5 text-lg transition-all mb-4"
                data-testid="button-finished-cta"
              >
                Bestill Royal Tan nå — fri frakt
              </button>
              <button
                onClick={() => {
                  setFinished(false);
                  goToScene(0);
                }}
                className="text-white/40 hover:text-white text-sm underline"
                data-testid="button-replay"
              >
                Se filmen igjen
              </button>
            </div>
          )}
        </div>
      )}

      {/* Storyboard overview */}
      <section className="bg-[#111] py-16 px-4" data-testid="section-storyboard">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-10">
            <span className="text-[#D4AF37] text-xs uppercase tracking-widest font-bold">
              Fullstendig storyboard
            </span>
            <h2 className="text-2xl md:text-3xl font-serif text-white mt-2">
              Beauty from Within — Scene for scene
            </h2>
            <p className="text-white/50 text-sm mt-2">
              {SCENES.length} klipp · {TOTAL_STORYBOARD_DURATION} sekunder · Vitenskapbasert
            </p>
          </div>

          <div className="space-y-3">
            {SCENES.map((s, idx) => (
              <div
                key={s.id}
                className="group flex gap-4 bg-white/3 border border-white/8 hover:border-[#D4AF37]/30 transition-all cursor-pointer p-3"
                onClick={() => {
                  goToScene(idx);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                data-testid={`storyboard-scene-${idx}`}
              >
                <div className="flex-shrink-0 w-14 h-14 overflow-hidden">
                  <img
                    src={s.fallbackPoster}
                    alt={s.label}
                    className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[#D4AF37] text-xs font-mono font-bold">{s.label}</span>
                    <span className="text-white/30 text-xs">{s.storyboardDuration}s</span>
                  </div>
                  <p className="text-white/60 text-xs leading-relaxed line-clamp-2">{s.voiceOver}</p>
                </div>
                <div className="flex-shrink-0 self-center">
                  <Play className="w-4 h-4 text-white/20 group-hover:text-[#D4AF37] transition-colors" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Science / Ingredients detail */}
      <section className="bg-[#0d0d0d] py-16 px-4 border-t border-white/10" data-testid="section-science-detail">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-10">
            <span className="text-[#D4AF37] text-xs uppercase tracking-widest font-bold">Vitenskapsdelen</span>
            <h2 className="text-2xl md:text-3xl font-serif text-white mt-2">
              5 nøkkelingredienser — forklart
            </h2>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {[
              {
                img: goldSourceImg,
                name: "Betakaroten 20 mg",
                source: "Gold Source (naturlig)",
                desc: "Lagres i hudens fettlag og gir en gyllen undertone. 20 mg naturlig — mot 7–12 mg syntetisk i billige produkter.",
              },
              {
                img: blackCarrotImg,
                name: "Black Carrot",
                source: "Sort gulrot fra Tyrkia",
                desc: "Antocyaniner dypner og toner fargen. Motvirker det oransje skjæret. Finnes ikke i konkurrerende produkter.",
              },
              {
                img: copperImg,
                name: "Kobber 1 mg",
                source: "100% av daglig anbefalt inntak",
                desc: "Tyrosinase-kofaktor — absolutt nødvendig for melaninproduksjon. Uten kobber bremses brunfargeprosessen.",
              },
              {
                img: piperinImg,
                name: "Piperin 1,5 mg",
                source: "Bio-enhancer",
                desc: "Hemmer nedbrytning av betakaroten i tarmen. Øker biotilgjengeligheten med 150–200% ifølge kliniske studier.",
              },
              {
                img: moleculeImg,
                name: "Kollagen 300 mg + Vitamin C 200 mg",
                source: "250% av daglig anbefalt inntak",
                desc: "Hudens byggeklosser. Vitamin C er nødvendig for kollagensyntese. Pluss biotin, sink og 8 B-vitaminer.",
              },
            ].map((ing, idx) => (
              <div key={idx} className="flex gap-4 bg-white/3 border border-white/8 p-4" data-testid={`ingredient-detail-${idx}`}>
                <div className="flex-shrink-0 w-14 h-14 overflow-hidden">
                  <img src={ing.img} alt={ing.name} className="w-full h-full object-cover opacity-70" />
                </div>
                <div>
                  <p className="text-white text-sm font-bold mb-0.5">{ing.name}</p>
                  <p className="text-[#D4AF37] text-xs mb-2">{ing.source}</p>
                  <p className="text-white/50 text-xs leading-relaxed">{ing.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Mid CTA */}
      <section className="bg-[#1a1205] py-12 px-4 text-center border-t border-[#D4AF37]/20" data-testid="section-cta-mid">
        <div className="max-w-xl mx-auto">
          <p className="text-[#D4AF37] text-xs uppercase tracking-widest font-bold mb-4">Klar til å bestille?</p>
          <h2 className="text-2xl md:text-3xl font-serif text-white font-bold mb-3">
            Start 6 uker før ferien.
          </h2>
          <p className="text-white/50 text-sm mb-8">
            Synlig glød fra uke 5. Full effekt etter 7–8 uker. Vedlikeholdes med daglig bruk.
          </p>
          <button
            onClick={() => {
              trackCTA("film_mid_cta");
              fbTrackInitiateCheckout(228);
              scrollToOrder();
            }}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg transition-all"
            data-testid="button-mid-cta"
          >
            Bestill Royal Tan nå — fri frakt
          </button>
          <p className="text-white/30 text-xs mt-3">
            40% velkomstrabatt · Fri frakt · 14 dagers angrerett · Ingen bindingstid
          </p>
        </div>
      </section>

      {/* Order section */}
      <div id="film-order" data-testid="section-order">
        <OrderSection />
      </div>

      <footer className="border-t border-white/10 py-6 px-4 bg-[#0d0d0d]" data-testid="footer-film">
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-white/30">© Royal Tan | betakaroten.plus</p>
          <div className="flex gap-4 text-xs text-white/30">
            <a href="/angrerett-retur" className="hover:text-[#D4AF37] transition-colors">Angrerett</a>
            <a href="/vilkar" className="hover:text-[#D4AF37] transition-colors">Vilkår</a>
            <a href="/integritetspolicy" className="hover:text-[#D4AF37] transition-colors">Personvern</a>
          </div>
        </div>
        <div className="max-w-3xl mx-auto mt-4">
          <p className="text-[10px] text-white/20 leading-relaxed">
            *Piperin-data basert på studier av piperinens effekt på biotilgjengelighet. Individuelle
            resultater kan variere. Royal Tan er et kosttilskudd og erstatter ikke medisinsk behandling.
            Annonsørinnhold.
          </p>
        </div>
      </footer>

      {/* Mobile sticky CTA */}
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#D4AF37] px-4 py-3 flex items-center justify-between"
        data-testid="sticky-cta-mobile-film"
      >
        <div>
          <p className="text-black text-xs font-bold leading-tight">Bestill nå — fri frakt</p>
          <p className="text-black/70 text-[10px]">40% rabatt · Ingen bindingstid</p>
        </div>
        <button
          onClick={() => {
            trackCTA("film_sticky_mobile");
            fbTrackInitiateCheckout(228);
            scrollToOrder();
          }}
          className="bg-black text-white text-xs font-bold px-4 py-2 shrink-0"
          data-testid="button-sticky-cta-film"
        >
          Bestill her
        </button>
      </div>

      <style>{`
        .scene-content { animation: fadeSlideIn 0.6s ease-out; }
        @keyframes fadeSlideIn {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes floatUp {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-8px); }
        }
        .line-clamp-2 {
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
      `}</style>
    </div>
  );
}
