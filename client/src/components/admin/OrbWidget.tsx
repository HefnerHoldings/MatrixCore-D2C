import { useState, useEffect, useRef, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic, MicOff, Send, X, Minimize2, Maximize2, Volume2, VolumeX, ChevronDown, ChevronUp, Check, XCircle, Loader2, Bell } from "lucide-react";

type OrbStateAnim = "idle" | "listening" | "thinking" | "speaking";

interface RingParticle {
  angle: number;
  angSpeed: number;
  rOffset: number;
  phase: number;
  pSize: number;
  bright: boolean;
}

interface FlameParticle {
  angle: number;
  r: number;
  vr: number;
  vAngle: number;
  opacity: number;
  pSize: number;
  life: number;
  lifeSpeed: number;
}

const STATE_CFG: Record<OrbStateAnim, {
  colors: string[];
  speedMult: number;
  spreadMult: number;
  connectDist: number;
  ringOut: boolean;
  ringIn: boolean;
  glow: string;
  glowAlpha: number;
  swirlDir: number;
}> = {
  idle: {
    colors: ["#D4AF37", "#c8930a", "#f0d060", "#e8c030"],
    speedMult: 0.55, spreadMult: 1.0, connectDist: 0,
    ringOut: false, ringIn: false,
    glow: "#D4AF37", glowAlpha: 0.14, swirlDir: 1,
  },
  listening: {
    colors: ["#38bdf8", "#7dd3fc", "#0ea5e9", "#60a5fa"],
    speedMult: 1.1, spreadMult: 0.70, connectDist: 0,
    ringOut: false, ringIn: true,
    glow: "#38bdf8", glowAlpha: 0.22, swirlDir: -1,
  },
  thinking: {
    colors: ["#c084fc", "#a855f7", "#e879f9", "#d946ef"],
    speedMult: 2.2, spreadMult: 1.28, connectDist: 999,
    ringOut: false, ringIn: false,
    glow: "#a855f7", glowAlpha: 0.30, swirlDir: 1,
  },
  speaking: {
    colors: ["#34d399", "#6ee7b7", "#10b981", "#059669"],
    speedMult: 1.3, spreadMult: 1.30, connectDist: 0,
    ringOut: true, ringIn: false,
    glow: "#34d399", glowAlpha: 0.28, swirlDir: -1,
  },
};

function OrbCanvas({
  state,
  size,
  onClick,
  onPointerDown,
  onPointerUp,
  style,
  title,
  "data-testid": dataTestId,
}: {
  state: OrbStateAnim;
  size: number;
  onClick?: () => void;
  onPointerDown?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLCanvasElement>) => void;
  style?: React.CSSProperties;
  title?: string;
  "data-testid"?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const animRef = useRef<number>(0);

  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = size;
    const cx = W / 2;
    const cy = W / 2;
    const BASE_RING_R = W * 0.36;

    const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

    // Ring particles — orbit at ring radius, organic wobble
    const NR = Math.max(28, Math.round(W * 1.1));
    const ring: RingParticle[] = Array.from({ length: NR }, (_, i) => ({
      angle: (i / NR) * Math.PI * 2 + (Math.random() - 0.5) * 0.4,
      angSpeed: (0.004 + Math.random() * 0.006) * (Math.random() > 0.5 ? 1 : -1) * 0.5 + 0.005,
      rOffset: (Math.random() - 0.5) * W * 0.07,
      phase: Math.random() * Math.PI * 2,
      pSize: 0.6 + Math.random() * 1.5,
      bright: Math.random() > 0.72,
    }));

    // Flame particles — spawn at ring radius, drift outward and fade
    const NF = Math.max(12, Math.round(W * 0.45));
    const flames: FlameParticle[] = Array.from({ length: NF }, (_, i) => ({
      angle: (i / NF) * Math.PI * 2 + Math.random(),
      r: BASE_RING_R * (0.9 + Math.random() * 0.3),
      vr: 0.04 + Math.random() * 0.1,
      vAngle: (Math.random() - 0.5) * 0.025,
      opacity: 0.5 + Math.random() * 0.5,
      pSize: 0.5 + Math.random() * 1.2,
      life: Math.random(),
      lifeSpeed: 0.007 + Math.random() * 0.014,
    }));

    let t = 0;

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      const col0 = s.colors[0];
      const col1 = s.colors[1] ?? col0;
      const ringR = BASE_RING_R * s.spreadMult;

      // ── Layer 1: Interior soft fill glow ──────────────────────────────
      const intG = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR * 0.92);
      intG.addColorStop(0,   col0 + hex2(s.glowAlpha * 120));
      intG.addColorStop(0.5, col0 + hex2(s.glowAlpha * 55));
      intG.addColorStop(1,   col0 + "00");
      ctx.fillStyle = intG;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 0.92, 0, Math.PI * 2);
      ctx.fill();

      // ── Layer 2: Ring halo (donut glow) ───────────────────────────────
      const ringG = ctx.createRadialGradient(cx, cy, ringR * 0.6, cx, cy, ringR * 1.45);
      ringG.addColorStop(0,   col0 + "00");
      ringG.addColorStop(0.35, col0 + hex2(s.glowAlpha * 210));
      ringG.addColorStop(0.65, col1 + hex2(s.glowAlpha * 140));
      ringG.addColorStop(1,   col0 + "00");
      ctx.fillStyle = ringG;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 1.5, 0, Math.PI * 2);
      ctx.fill();

      // ── Layer 3: Flame tendrils (outward drift) ───────────────────────
      flames.forEach(fp => {
        fp.life += fp.lifeSpeed * s.speedMult;
        if (fp.life >= 1) {
          fp.angle = Math.random() * Math.PI * 2;
          fp.r = ringR * (0.88 + Math.random() * 0.24);
          fp.life = 0;
          fp.vr = 0.04 + Math.random() * 0.10;
          fp.vAngle = (Math.random() - 0.5) * 0.025;
        }
        fp.r += fp.vr * s.speedMult * 0.55;
        fp.angle += fp.vAngle;

        const fx = cx + Math.cos(fp.angle) * fp.r;
        const fy = cy + Math.sin(fp.angle) * fp.r;
        const a = (1 - fp.life) * fp.opacity * 0.75;
        if (a < 0.015) return;

        const col_f = s.colors[Math.floor(fp.life * s.colors.length) % s.colors.length];
        const pg = ctx.createRadialGradient(fx, fy, 0, fx, fy, fp.pSize * 5);
        pg.addColorStop(0,   col_f + hex2(a * 220));
        pg.addColorStop(0.5, col_f + hex2(a * 70));
        pg.addColorStop(1,   col_f + "00");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(fx, fy, fp.pSize * 5, 0, Math.PI * 2);
        ctx.fill();
      });

      // ── Layer 4: Thinking — inner web lines ──────────────────────────
      if (s.connectDist > 0 && t % 2 === 0) {
        const i1 = Math.floor(Math.random() * NR);
        const i2 = Math.floor(Math.random() * NR);
        const p1 = ring[i1], p2 = ring[i2];
        const x1 = cx + Math.cos(p1.angle) * ringR;
        const y1 = cy + Math.sin(p1.angle) * ringR;
        const x2 = cx + Math.cos(p2.angle) * ringR;
        const y2 = cy + Math.sin(p2.angle) * ringR;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = col0 + "55";
        ctx.lineWidth = 0.45;
        ctx.stroke();
      }

      // ── Layer 5: Ring particles ───────────────────────────────────────
      ring.forEach((rp, i) => {
        rp.angle += rp.angSpeed * s.speedMult * s.swirlDir;
        const wobble = Math.sin(t * 0.035 + rp.phase) * W * 0.045;
        const r = ringR + rp.rOffset + wobble;
        const x = cx + Math.cos(rp.angle) * r;
        const y = cy + Math.sin(rp.angle) * r;
        const flicker = 0.5 + 0.5 * Math.sin(t * 0.065 + rp.phase * 2.7);
        const col_r = s.colors[i % s.colors.length];
        const ps = rp.pSize * (1 + 0.2 * Math.sin(t * 0.042 + rp.phase));

        if (rp.bright) {
          // White-hot sparkle
          const pg = ctx.createRadialGradient(x, y, 0, x, y, ps * 4.5);
          pg.addColorStop(0,   "#ffffff" + hex2(flicker * 240));
          pg.addColorStop(0.25, col_r + hex2(flicker * 160));
          pg.addColorStop(1,   col_r + "00");
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, ps * 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const pg = ctx.createRadialGradient(x, y, 0, x, y, ps * 3.2);
          pg.addColorStop(0,   col_r + hex2(flicker * 210));
          pg.addColorStop(0.5, col_r + hex2(flicker * 80));
          pg.addColorStop(1,   col_r + "00");
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, ps * 3.2, 0, Math.PI * 2);
          ctx.fill();
          // Core dot
          ctx.globalAlpha = flicker * 0.85;
          ctx.fillStyle = col_r;
          ctx.beginPath();
          ctx.arc(x, y, ps * 0.65, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      });

      // ── Layer 6: Central star glow ────────────────────────────────────
      const pulse = 1 + 0.18 * Math.sin(t * 0.048);
      const starR = W * 0.085 * pulse;
      const starG = ctx.createRadialGradient(cx, cy, 0, cx, cy, starR);
      starG.addColorStop(0,    "#ffffff");
      starG.addColorStop(0.25, col0 + "ee");
      starG.addColorStop(0.7,  col0 + "44");
      starG.addColorStop(1,    col0 + "00");
      ctx.fillStyle = starG;
      ctx.beginPath();
      ctx.arc(cx, cy, starR, 0, Math.PI * 2);
      ctx.fill();

      // ── Layer 7: Cross lens flare arms ───────────────────────────────
      const flareBright = (0.38 + 0.14 * Math.sin(t * 0.038)) * s.glowAlpha * 5.5;
      const arms: [number, number, number][] = [
        [1, 0, ringR * 0.92], [-1, 0, ringR * 0.92],
        [0, 1, ringR * 0.72], [0, -1, ringR * 0.72],
      ];
      for (const [dx, dy, len] of arms) {
        const lg = ctx.createLinearGradient(cx, cy, cx + dx * len, cy + dy * len);
        lg.addColorStop(0,   "#ffffff" + hex2(flareBright * 200));
        lg.addColorStop(0.3, col0    + hex2(flareBright * 120));
        lg.addColorStop(1,   col0    + "00");
        ctx.strokeStyle = lg;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx * len, cy + dy * len);
        ctx.stroke();
      }

      // ── Layer 8: Speaking — outward pulse rings ───────────────────────
      if (s.ringOut) {
        for (let k = 0; k < 3; k++) {
          const ph = ((t * 0.030) + k * 0.333) % 1;
          const r = ringR * 0.85 + ph * W * 0.18;
          const a = (1 - ph) * 0.60;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = col0 + hex2(a * 255);
          ctx.lineWidth = 1.8 - ph * 1.5;
          ctx.stroke();
        }
      }

      // ── Layer 9: Listening — inward convergence rings ─────────────────
      if (s.ringIn) {
        for (let k = 0; k < 3; k++) {
          const ph = ((t * 0.026) + k * 0.333) % 1;
          const r = W * 0.50 - ph * (W * 0.50 - ringR * 0.5);
          const a = ph * 0.55;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = col0 + hex2(a * 255);
          ctx.lineWidth = 1.2 - ph * 0.9;
          ctx.stroke();
        }
      }

      animRef.current = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animRef.current);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      title={title}
      data-testid={dataTestId}
      style={{ display: "block", cursor: (onClick || onPointerDown) ? "pointer" : "default", userSelect: "none", touchAction: "none", ...style }}
    />
  );
}

type OrbState = "idle" | "listening" | "thinking" | "speaking";

interface OrbApiConfirmAction {
  type: string;
  message: string;
  payload: unknown;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  navigation?: Array<{ tab: string; expandedView?: string; filter?: unknown }>;
  confirmActions?: Array<OrbApiConfirmAction & { status: "pending" | "approved" | "rejected" }>;
  toolsUsed?: string[];
}

interface OrbWidgetProps {
  activeTab?: string;
  expandedView?: string;
  onNavigate?: (tab: string, filter?: unknown) => void;
  articleContext?: {
    id?: string;
    title?: string;
    excerpt?: string | null;
    status?: string;
  };
}

declare global {
  interface Window {
    SpeechRecognition: typeof SpeechRecognition;
    webkitSpeechRecognition: typeof SpeechRecognition;
  }
}

export function OrbWidget({ activeTab = "dashboard", expandedView, onNavigate, articleContext }: OrbWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(() => {
    try { return localStorage.getItem("orb_session_id"); } catch { return null; }
  });
  const [voiceMode, setVoiceMode] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [isHoldingSpace, setIsHoldingSpace] = useState(false);
  const [showNotificationDot, setShowNotificationDot] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; severity: string }>>([]);
  const [showNotifications, setShowNotifications] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastTapTimeRef = useRef<number>(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoldingRef = useRef(false);

  const queryClient = useQueryClient();

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const res = await fetch("/api/orb/notifications", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (data.count > 0) {
            setNotifications(data.notifications);
            setShowNotificationDot(true);
          }
        }
      } catch {}
    };
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (isOpen && messages.length === 0) {
      const greeting = getGreeting();
      setMessages([{ role: "assistant", content: greeting }]);
    }
  }, [isOpen]);

  function getGreeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return "God morgen! Jeg er Orb — din AI-assistent. Hva kan jeg hjelpe deg med i dag?";
    if (hour < 17) return "God ettermiddag! Jeg er Orb. Hva trenger du hjelp med?";
    return "God kveld! Jeg er Orb. Hva kan jeg gjøre for deg?";
  }

  const chatMutation = useMutation({
    mutationFn: async ({ message, voice }: { message: string; voice?: boolean }) => {
      const res = await fetch("/api/orb/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          message,
          activeTab,
          expandedView,
          sessionId,
          voiceMode: voice || voiceMode,
          ...(articleContext ? { articleContext } : {}),
        }),
      });
      if (!res.ok) throw new Error("Chat feilet");
      return res.json();
    },
    onMutate: () => {
      setOrbState("thinking");
    },
    onSuccess: async (data) => {
      const newMsg: ChatMessage = {
        role: "assistant",
        content: data.message || "",
        navigation: data.navigation,
        confirmActions: (data.confirmActions as OrbApiConfirmAction[] | undefined)?.map(a => ({ ...a, status: "pending" as const })),
        toolsUsed: data.toolsUsed,
      };

      setMessages(prev => [...prev, newMsg]);

      if (data.sessionId && !sessionId) {
        setSessionId(data.sessionId);
        try { localStorage.setItem("orb_session_id", data.sessionId); } catch {}
      }

      if (data.navigation?.length > 0 && onNavigate) {
        const nav = data.navigation[0];
        onNavigate(nav.tab, nav.filter);
      }

      if (voiceMode && !isMuted && data.message) {
        await speakText(data.message);
      } else {
        setOrbState("idle");
      }
    },
    onError: () => {
      setOrbState("idle");
      setMessages(prev => [...prev, { role: "assistant", content: "Beklager, noe gikk galt. Prøv igjen." }]);
    },
  });

  const speakText = async (text: string) => {
    if (isMuted) return;
    try {
      setOrbState("speaking");
      const plainText = text.replace(/#{1,6}\s/g, "").replace(/\*{1,2}([^*]+)\*{1,2}/g, "$1").replace(/`[^`]+`/g, "").substring(0, 600);

      const res = await fetch("/api/orb/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text: plainText, voice: "onyx" }),
      });

      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        if (audioRef.current) {
          audioRef.current.src = url;
          audioRef.current.onended = () => {
            setOrbState("idle");
            URL.revokeObjectURL(url);
          };
          await audioRef.current.play();
        }
      } else {
        setOrbState("idle");
      }
    } catch {
      setOrbState("idle");
    }
  };

  const startWebSpeech = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      return false;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "nb-NO";
    recognition.continuous = false;
    recognition.interimResults = true;

    let resultReceived = false;

    recognition.onstart = () => {
      setOrbState("listening");
      setTranscript("");
    };

    recognition.onresult = (event) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }
      setTranscript(interim || final);
      if (final) {
        resultReceived = true;
        setTranscript("");
        setMessages(prev => [...prev, { role: "user", content: final }]);
        chatMutation.mutate({ message: final, voice: true });
      }
    };

    recognition.onerror = () => {
      setOrbState("idle");
      setTranscript("");
    };

    recognition.onend = () => {
      if (!resultReceived) {
        setOrbState("idle");
        setTranscript("");
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
    return true;
  }, [chatMutation]);

  const startWhisperRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        if (blob.size < 1000) {
          setOrbState("idle");
          return;
        }
        const formData = new FormData();
        formData.append("audio", blob, "audio.webm");
        try {
          const res = await fetch("/api/orb/transcribe", {
            method: "POST",
            credentials: "include",
            body: formData,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.text) {
              setMessages(prev => [...prev, { role: "user", content: data.text }]);
              chatMutation.mutate({ message: data.text, voice: true });
            } else {
              setOrbState("idle");
            }
          } else {
            setOrbState("idle");
          }
        } catch {
          setOrbState("idle");
        }
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setOrbState("listening");
    } catch {
      setOrbState("idle");
    }
  };

  const handleVoiceStart = useCallback(() => {
    if (orbState !== "idle") return;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    const usedWebSpeech = startWebSpeech();
    if (!usedWebSpeech) {
      startWhisperRecording();
    }
  }, [orbState, startWebSpeech]);

  const handleVoiceStop = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
      setOrbState("thinking");
    }
  }, []);

  const handleOrbPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    // If AI is speaking, tap interrupts it
    if (orbState === "speaking") {
      if (audioRef.current) { audioRef.current.pause(); }
      setOrbState("idle");
      return;
    }
    isHoldingRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      // Hold threshold reached — start Whisper recording (manual stop on release)
      startWhisperRecording();
    }, 380);
  }, [orbState, startWhisperRecording]);

  const handleOrbPointerUp = useCallback(() => {
    const wasHold = isHoldingRef.current;
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    isHoldingRef.current = false;

    if (wasHold) {
      // Release hold → stop recording and send
      handleVoiceStop();
      return;
    }

    // Quick tap — detect double-tap
    const now = Date.now();
    const timeSinceLast = now - lastTapTimeRef.current;
    if (timeSinceLast < 320 && timeSinceLast > 0) {
      // Double tap → toggle chat panel
      lastTapTimeRef.current = 0;
      if (!isOpen) {
        setIsOpen(true);
        setIsMinimized(false);
      } else if (isMinimized) {
        setIsMinimized(false);
      } else {
        setIsOpen(false);
      }
      return;
    }
    lastTapTimeRef.current = now;

    // Single tap → voice recording (auto-stop via WebSpeech)
    if (orbState === "idle") {
      const usedWeb = startWebSpeech();
      if (!usedWeb) startWhisperRecording();
    }
  }, [orbState, isOpen, isMinimized, handleVoiceStop, startWebSpeech]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isHoldingSpace && document.activeElement?.tagName !== "TEXTAREA" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        setIsHoldingSpace(true);
        handleVoiceStart();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && isHoldingSpace) {
        e.preventDefault();
        setIsHoldingSpace(false);
        handleVoiceStop();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [isHoldingSpace, handleVoiceStart, handleVoiceStop]);

  const handleSend = () => {
    const text = input.trim();
    if (!text || chatMutation.isPending) return;
    setInput("");
    setMessages(prev => [...prev, { role: "user", content: text }]);
    chatMutation.mutate({ message: text });
  };

  const handleConfirmAction = async (msgIdx: number, actionIdx: number, approved: boolean) => {
    setMessages(prev => prev.map((msg, i) => {
      if (i !== msgIdx) return msg;
      const updatedConfirm = (msg.confirmActions || []).map((a, j) =>
        j === actionIdx ? { ...a, status: approved ? "approved" as const : "rejected" as const } : a
      );
      return { ...msg, confirmActions: updatedConfirm };
    }));

    if (!approved) return;

    const action = messages[msgIdx]?.confirmActions?.[actionIdx];
    if (!action) return;

    try {
      await fetch("/api/orb/execute-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type: action.type, payload: action.payload }),
      });
    } catch {}
  };

  const handleOrbOpen = async () => {
    if (!isOpen) {
      setIsOpen(true);
      setIsMinimized(false);
      if (voiceMode && !isMuted && showNotificationDot && notifications.length > 0) {
        const urgent = notifications.filter(n => n.severity === "error" || n.severity === "warning");
        if (urgent.length > 0) {
          const summary = urgent.length === 1
            ? `Proaktivt varsel: ${urgent[0].title}. ${urgent[0].message}`
            : `${urgent.length} proaktive varsler: ${urgent.map(n => n.title).join(", ")}`;
          await speakText(summary);
        }
      }
    } else if (isMinimized) {
      setIsMinimized(false);
    } else {
      setIsMinimized(true);
    }
  };

  const handleNotificationsClick = async () => {
    const opening = !showNotifications;
    setShowNotifications(opening);
    if (showNotificationDot) {
      setShowNotificationDot(false);
      try {
        await fetch("/api/orb/notifications/mark-read", { method: "POST", credentials: "include" });
      } catch (e) {
        console.warn("[Orb] Failed to mark notifications read:", e);
      }
    }
    if (opening && voiceMode && !isMuted && notifications.length > 0) {
      const highSeverity = notifications.filter(n => n.severity === "error" || n.severity === "warning");
      if (highSeverity.length > 0) {
        const summary = highSeverity.length === 1
          ? `Proaktivt varsel: ${highSeverity[0].title}. ${highSeverity[0].message}`
          : `${highSeverity.length} proaktive varsler: ${highSeverity.map(n => n.title).join(", ")}`;
        await speakText(summary);
      }
    }
  };

  return (
    <>
      <style>{`
        @keyframes orbPulse {
          0%, 100% { opacity: 0.85; }
          50% { opacity: 1; }
        }
        @keyframes orbListenPulse {
          0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.6); }
          50% { transform: scale(1.12); box-shadow: 0 0 0 12px rgba(59, 130, 246, 0); }
        }

        .orb-container { position: relative; display: flex; align-items: center; justify-content: center; }

        .orb-panel {
          background: rgba(15, 15, 20, 0.96); backdrop-filter: blur(20px);
          border: 1px solid rgba(245, 200, 66, 0.2); border-radius: 16px;
          box-shadow: 0 20px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05);
        }
        .orb-message-user {
          background: rgba(245, 200, 66, 0.12); border: 1px solid rgba(245, 200, 66, 0.2);
          border-radius: 12px 12px 4px 12px; color: #f5e8c0; padding: 10px 14px; max-width: 85%; align-self: flex-end;
        }
        .orb-message-assistant {
          background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1);
          border-radius: 4px 12px 12px 12px; color: #e2e8f0; padding: 10px 14px; max-width: 90%; align-self: flex-start;
        }
        .orb-transcript {
          background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.3);
          border-radius: 8px; color: #93c5fd; font-style: italic;
        }
        .orb-input {
          background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15);
          border-radius: 10px; color: #e2e8f0; resize: none; outline: none;
          transition: border-color 0.2s;
        }
        .orb-input:focus { border-color: rgba(245, 200, 66, 0.4); }
        .orb-input::placeholder { color: rgba(255,255,255,0.3); }
        .orb-btn {
          border-radius: 8px; border: none; cursor: pointer; transition: all 0.2s;
          display: flex; align-items: center; justify-content: center;
        }
        .orb-btn-gold {
          background: linear-gradient(135deg, #f5c842, #c8a200);
          color: #1a0f00; font-weight: 600;
        }
        .orb-btn-gold:hover { background: linear-gradient(135deg, #ffd44d, #dbb300); }
        .orb-btn-ghost {
          background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.7);
        }
        .orb-btn-ghost:hover { background: rgba(255,255,255,0.15); color: #fff; }
        .orb-btn-voice-active {
          background: rgba(59, 130, 246, 0.25); color: #60a5fa;
          border: 1px solid rgba(59, 130, 246, 0.4);
          animation: orbListenPulse 1s ease-in-out infinite;
        }
        .notification-dot {
          position: absolute; top: -3px; right: -3px; width: 14px; height: 14px;
          background: #ef4444; border-radius: 50%; border: 2px solid #0f0f14;
          animation: orbPulse 2s ease-in-out infinite;
        }
      `}</style>

      <audio ref={audioRef} style={{ display: "none" }} />

      <div
        style={{ position: "fixed", bottom: 28, right: 28, zIndex: 9999, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 12 }}
        data-testid="orb-widget-container"
      >
        {isOpen && !isMinimized && (
          <div
            className="orb-panel"
            style={{ width: 400, height: 560, display: "flex", flexDirection: "column", overflow: "hidden" }}
            data-testid="orb-panel"
          >
            <div style={{ padding: "14px 16px", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", gap: 10 }}>
              <div className="orb-container" style={{ position: "relative" }}>
                <OrbCanvas state={orbState} size={32} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: "#f5c842", fontWeight: 700, fontSize: 14, letterSpacing: 0.5 }}>Orb AI</div>
                <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11 }}>
                  {orbState === "idle" ? "Klar" : orbState === "listening" ? "Lytter..." : orbState === "thinking" ? "Tenker..." : "Snakker..."}
                </div>
              </div>
              <button
                className="orb-btn orb-btn-ghost"
                style={{ width: 28, height: 28 }}
                onClick={handleNotificationsClick}
                data-testid="orb-notifications-btn"
                title="Varsler"
              >
                <div style={{ position: "relative" }}>
                  <Bell size={14} />
                  {showNotificationDot && <div className="notification-dot" />}
                </div>
              </button>
              <button
                className="orb-btn orb-btn-ghost"
                style={{ width: 28, height: 28 }}
                onClick={() => setVoiceMode(!voiceMode)}
                title={voiceMode ? "Tekst-modus" : "Stemme-modus"}
                data-testid="orb-voice-toggle"
              >
                {voiceMode ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              <button className="orb-btn orb-btn-ghost" style={{ width: 28, height: 28 }} onClick={() => setIsMinimized(true)} title="Minimer">
                <Minimize2 size={14} />
              </button>
              <button className="orb-btn orb-btn-ghost" style={{ width: 28, height: 28 }} onClick={() => setIsOpen(false)} title="Lukk" data-testid="orb-close-btn">
                <X size={14} />
              </button>
            </div>

            {showNotifications && notifications.length > 0 && (
              <div style={{ padding: "10px 14px", borderBottom: "1px solid rgba(255,255,255,0.08)", maxHeight: 140, overflowY: "auto" }}>
                <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 }}>Proaktive varsler</div>
                {notifications.map((n, i) => (
                  <div key={i} style={{ marginBottom: 6, padding: "8px 10px", background: n.severity === "error" ? "rgba(239,68,68,0.1)" : n.severity === "warning" ? "rgba(245,158,11,0.1)" : "rgba(59,130,246,0.1)", border: `1px solid ${n.severity === "error" ? "rgba(239,68,68,0.3)" : n.severity === "warning" ? "rgba(245,158,11,0.3)" : "rgba(59,130,246,0.3)"}`, borderRadius: 8 }}>
                    <div style={{ color: "#f1f5f9", fontSize: 12, fontWeight: 600 }}>{n.title}</div>
                    <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 11 }}>{n.message}</div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ flex: 1, overflowY: "auto", padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
              {messages.map((msg, i) => (
                <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: msg.role === "user" ? "flex-end" : "flex-start" }}>
                  <div className={msg.role === "user" ? "orb-message-user" : "orb-message-assistant"} style={{ fontSize: 13, lineHeight: 1.55 }}>
                    <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>{msg.content}</pre>
                  </div>

                  {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                      {msg.toolsUsed.slice(0, 4).map((t, j) => (
                        <span key={j} style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", background: "rgba(255,255,255,0.06)", padding: "2px 6px", borderRadius: 4 }}>
                          ⚙ {t.replace(/_/g, " ")}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.confirmActions?.map((action, j) => (
                    <div key={j} style={{ marginTop: 8, padding: "10px 12px", background: "rgba(245,200,66,0.08)", border: "1px solid rgba(245,200,66,0.25)", borderRadius: 10, maxWidth: "90%" }}>
                      <div style={{ color: "#f5e8c0", fontSize: 12, marginBottom: 8 }}>{action.message}</div>
                      {action.status === "pending" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            className="orb-btn orb-btn-gold"
                            style={{ padding: "4px 12px", fontSize: 12, gap: 4 }}
                            onClick={() => handleConfirmAction(i, j, true)}
                            data-testid={`orb-confirm-approve-${i}-${j}`}
                          >
                            <Check size={12} /> Bekreft
                          </button>
                          <button
                            className="orb-btn orb-btn-ghost"
                            style={{ padding: "4px 12px", fontSize: 12, gap: 4 }}
                            onClick={() => handleConfirmAction(i, j, false)}
                            data-testid={`orb-confirm-reject-${i}-${j}`}
                          >
                            <XCircle size={12} /> Avbryt
                          </button>
                        </div>
                      )}
                      {action.status === "approved" && (
                        <span style={{ color: "#22c55e", fontSize: 12 }}>✓ Utført</span>
                      )}
                      {action.status === "rejected" && (
                        <span style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>Avbrutt</span>
                      )}
                    </div>
                  ))}
                </div>
              ))}

              {chatMutation.isPending && (
                <div className="orb-message-assistant" style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6, color: "rgba(255,255,255,0.5)" }}>
                  <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Tenker...
                </div>
              )}

              {transcript && (
                <div className="orb-transcript" style={{ padding: "8px 12px", fontSize: 13, alignSelf: "flex-end" }}>
                  🎤 {transcript}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <div style={{ padding: "12px 14px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              {voiceMode && (
                <div style={{ marginBottom: 8, textAlign: "center", color: "rgba(255,255,255,0.3)", fontSize: 11 }}>
                  Hold mellomrom for å snakke
                </div>
              )}
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <textarea
                  ref={inputRef}
                  className="orb-input"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Skriv til Orb..."
                  style={{ flex: 1, padding: "9px 12px", fontSize: 13, minHeight: 40, maxHeight: 100 }}
                  rows={1}
                  data-testid="orb-input"
                />
                {voiceMode && (
                  <button
                    className={`orb-btn ${orbState === "listening" ? "orb-btn-voice-active" : "orb-btn-ghost"}`}
                    style={{ width: 40, height: 40, flexShrink: 0 }}
                    onMouseDown={handleVoiceStart}
                    onMouseUp={handleVoiceStop}
                    onTouchStart={handleVoiceStart}
                    onTouchEnd={handleVoiceStop}
                    disabled={orbState === "thinking" || orbState === "speaking"}
                    title="Hold for å snakke"
                    data-testid="orb-voice-btn"
                  >
                    {orbState === "listening" ? <MicOff size={16} /> : <Mic size={16} />}
                  </button>
                )}
                <button
                  className="orb-btn orb-btn-gold"
                  style={{ width: 40, height: 40, flexShrink: 0 }}
                  onClick={handleSend}
                  disabled={chatMutation.isPending || !input.trim()}
                  data-testid="orb-send-btn"
                >
                  {chatMutation.isPending ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : <Send size={16} />}
                </button>
              </div>
            </div>
          </div>
        )}

        {isOpen && isMinimized && (
          <div
            style={{ padding: "8px 14px", display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
            className="orb-panel"
            onClick={() => setIsMinimized(false)}
            data-testid="orb-minimized-bar"
          >
            <OrbCanvas state={orbState} size={24} />
            <span style={{ color: "#f5c842", fontSize: 13, fontWeight: 600 }}>Orb AI</span>
            <Maximize2 size={13} style={{ color: "rgba(255,255,255,0.4)" }} />
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          {orbState !== "idle" && (
            <div style={{
              background: "rgba(10,10,15,0.85)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 6,
              padding: "3px 10px",
              fontSize: 11,
              color: orbState === "listening" ? "#60a5fa" : orbState === "thinking" ? "#c084fc" : "#34d399",
              letterSpacing: 0.5,
              whiteSpace: "nowrap",
            }}>
              {orbState === "listening" ? "Lytter..." : orbState === "thinking" ? "Tenker..." : "Snakker..."}
            </div>
          )}
          {orbState === "idle" && !isOpen && (
            <div style={{
              background: "rgba(10,10,15,0.70)",
              border: "1px solid rgba(255,255,255,0.07)",
              borderRadius: 6,
              padding: "2px 8px",
              fontSize: 10,
              color: "rgba(255,255,255,0.3)",
              letterSpacing: 0.3,
              whiteSpace: "nowrap",
            }}>
              trykk · hold · ×2 chat
            </div>
          )}
          <div style={{ position: "relative" }} className="orb-container">
            {showNotificationDot && !isOpen && (
              <div className="notification-dot" />
            )}
            <OrbCanvas
              state={orbState}
              size={56}
              onPointerDown={handleOrbPointerDown}
              onPointerUp={handleOrbPointerUp}
              title="Trykk: tale | Hold: ta opp til du slipper | Dobbelklikk: tekstchat"
              data-testid="orb-sphere"
            />
          </div>
        </div>
      </div>
    </>
  );
}
