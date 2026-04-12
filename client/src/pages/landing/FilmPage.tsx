import { useEffect, useRef, useState, useCallback } from "react";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackViewContent, fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { Play, Pause, SkipForward, Volume2, VolumeX, ChevronRight } from "lucide-react";

import {
  SCENES,
  TOTAL_STORYBOARD_DURATION,
  secondsBeforeScene,
  skinImg,
  skinImg2,
  productImg,
} from "./FilmPage-scenes";
import type { SceneConfig } from "./FilmPage-scenes";
import {
  StoryboardSection,
  ScienceDetailSection,
  MidCtaSection,
  FilmOrderSection,
  FilmFooter,
  MobileStickyCtaFilm,
} from "./FilmPage-sections";
import { SceneOverlayContent } from "./FilmPage-overlays";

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

      {hasStarted && (
        <div
          className="relative w-full bg-black"
          style={{ minHeight: "100svh" }}
          data-testid="film-player"
        >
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

          {scene.tag && (
            <div className="absolute top-16 left-0 right-0 z-10 flex justify-center">
              <span className="bg-[#D4AF37] text-black text-xs font-bold px-3 py-1 uppercase tracking-widest">
                {scene.tag}
              </span>
            </div>
          )}

          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center"
            style={{ paddingTop: "60px", paddingBottom: "130px" }}
          >
            <SceneOverlayContent
              scene={scene}
              skinImg={skinImg}
              productImg={productImg}
              trackCTA={trackCTA}
              fbTrackInitiateCheckout={fbTrackInitiateCheckout}
              scrollToOrder={scrollToOrder}
            />
          </div>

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

          <div className="absolute bottom-0 left-0 right-0 z-30 bg-black/80 backdrop-blur-sm px-4 py-3">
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

      <StoryboardSection goToScene={goToScene} />
      <ScienceDetailSection />
      <MidCtaSection scrollToOrder={scrollToOrder} />
      <FilmOrderSection />
      <FilmFooter />
      <MobileStickyCtaFilm scrollToOrder={scrollToOrder} />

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
