import { useState, useEffect, useRef, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic, MicOff, Send, X, Minimize2, Maximize2, Volume2, VolumeX, ChevronDown, ChevronUp, Check, XCircle, Loader2, Bell, Radio, MessageSquare } from "lucide-react";

type OrbStateAnim = "idle" | "listening" | "thinking" | "speaking";

interface RingParticle {
  angle: number;
  speed: number;
  rJitter: number;
  phase: number;
  pSize: number;
  bright: boolean;
  opacity: number;
}

interface SmokeParticle {
  angle: number;
  life: number;
  lifeSpeed: number;
  riseSpeed: number;
  driftX: number;
  offsetX: number;
  pSize: number;
}

interface InnerTrail {
  a1: number;
  a2: number;
  aCtrl: number;
  ctrlR: number;
  opacity: number;
  phase: number;
  speed: number;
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
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = size;
    const cx = W / 2;
    const cy = W / 2;
    const BASE_R = W * 0.385;

    const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
    const PI2 = Math.PI * 2;

    const NP = Math.max(50, Math.round(W * 1.6));
    const rParticles = Array.from({ length: NP }, (_, i) => ({
      angle: (i / NP) * PI2 + (Math.random() - 0.5) * 0.25,
      speed: 0.002 + Math.random() * 0.004,
      rJitter: (Math.random() - 0.5) * W * 0.028,
      phase: Math.random() * PI2,
      pSize: 0.35 + Math.random() * 1.0,
      bright: Math.random() > 0.78,
      opacity: 0.35 + Math.random() * 0.65,
    }));

    const NS = Math.max(6, Math.round(W * 0.28));
    const smoke = Array.from({ length: NS }, () => ({
      angle: -Math.PI / 2 + (Math.random() - 0.5) * 0.5,
      life: Math.random(),
      lifeSpeed: 0.006 + Math.random() * 0.012,
      riseSpeed: 0.18 + Math.random() * 0.22,
      driftX: (Math.random() - 0.5) * 0.22,
      offsetX: (Math.random() - 0.5) * W * 0.035,
      pSize: 0.9 + Math.random() * 1.8,
    }));

    const NT = Math.max(3, Math.round(W * 0.11));
    const trails = Array.from({ length: NT }, () => ({
      a1: Math.random() * PI2,
      a2: Math.random() * PI2,
      aCtrl: Math.random() * PI2,
      ctrlR: W * (0.08 + Math.random() * 0.18),
      opacity: 0.08 + Math.random() * 0.2,
      phase: Math.random() * PI2,
      speed: 0.0015 + Math.random() * 0.0025,
    }));

    let t = 0;
    let hotAngle = -Math.PI * 0.5;

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      const col0 = s.colors[0];
      const col1 = s.colors[1] ?? col0;
      const ringR = BASE_R * s.spreadMult;
      const speedM = s.speedMult;

      hotAngle += 0.007 * speedM * s.swirlDir;

      const atmoG = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR * 0.88);
      atmoG.addColorStop(0,   col0 + hex2(s.glowAlpha * 55));
      atmoG.addColorStop(0.6, col0 + hex2(s.glowAlpha * 22));
      atmoG.addColorStop(1,   col0 + '00');
      ctx.fillStyle = atmoG;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 0.88, 0, PI2);
      ctx.fill();

      trails.forEach(tr => {
        tr.a1    += tr.speed * speedM * s.swirlDir * 1.0;
        tr.a2    += tr.speed * speedM * s.swirlDir * 0.65;
        tr.aCtrl += tr.speed * speedM * s.swirlDir * 1.35;
        const r1 = ringR * 0.88, r2 = ringR * 0.84;
        const x1 = cx + Math.cos(tr.a1) * r1;
        const y1 = cy + Math.sin(tr.a1) * r1;
        const x2 = cx + Math.cos(tr.a2) * r2;
        const y2 = cy + Math.sin(tr.a2) * r2;
        const xc = cx + Math.cos(tr.aCtrl) * tr.ctrlR;
        const yc = cy + Math.sin(tr.aCtrl) * tr.ctrlR;
        const flk = 0.4 + 0.6 * Math.sin(t * 0.038 + tr.phase);
        const a = tr.opacity * flk;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(xc, yc, x2, y2);
        ctx.strokeStyle = col1 + hex2(a * 190);
        ctx.lineWidth = 0.55;
        ctx.stroke();
      });

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, PI2);
      ctx.strokeStyle = col0 + hex2(s.glowAlpha * 110);
      ctx.lineWidth = 1.3;
      ctx.shadowColor = col0;
      ctx.shadowBlur = W * 0.045;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();

      rParticles.forEach((rp, i) => {
        rp.angle += rp.speed * speedM * s.swirlDir;
        const diff = Math.abs(((rp.angle - hotAngle) % PI2 + PI2 * 1.5) % PI2 - Math.PI);
        const hotness = Math.max(0, 1 - diff / (Math.PI * 0.30));
        const r = ringR + rp.rJitter * (1 + 0.2 * Math.sin(t * 0.028 + rp.phase));
        const x = cx + Math.cos(rp.angle) * r;
        const y = cy + Math.sin(rp.angle) * r;
        const flk = 0.45 + 0.55 * Math.sin(t * 0.062 + rp.phase * 2.4);
        const alpha = rp.opacity * flk + hotness * 0.55;
        const ps = rp.pSize * (1 + hotness * 1.0);
        const col_r = s.colors[i % s.colors.length];
        if (rp.bright || hotness > 0.45) {
          const pg = ctx.createRadialGradient(x, y, 0, x, y, ps * 4.5);
          pg.addColorStop(0,    '#ffffff' + hex2(Math.min(alpha, 1) * 240));
          pg.addColorStop(0.2,  col0     + hex2(alpha * 190));
          pg.addColorStop(1,    col0     + '00');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, ps * 4.5, 0, PI2);
          ctx.fill();
        } else {
          const pg = ctx.createRadialGradient(x, y, 0, x, y, ps * 2.8);
          pg.addColorStop(0, col_r + hex2(alpha * 200));
          pg.addColorStop(1, col_r + '00');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, ps * 2.8, 0, PI2);
          ctx.fill();
        }
      });

      const hx = cx + Math.cos(hotAngle) * ringR;
      const hy = cy + Math.sin(hotAngle) * ringR;
      const hPulse = 1 + 0.22 * Math.sin(t * 0.055);
      const hR = W * 0.10 * hPulse;
      const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, hR);
      hg.addColorStop(0,    '#ffffff');
      hg.addColorStop(0.18, col0 + 'ee');
      hg.addColorStop(0.55, col0 + '55');
      hg.addColorStop(1,    col0 + '00');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(hx, hy, hR, 0, PI2);
      ctx.fill();

      smoke.forEach(sp => {
        sp.life += sp.lifeSpeed * speedM;
        if (sp.life >= 1) {
          sp.angle  = hotAngle + (Math.random() - 0.5) * 0.55;
          sp.life   = 0;
          sp.offsetX = (Math.random() - 0.5) * W * 0.035;
          sp.driftX  = (Math.random() - 0.5) * 0.22;
        }
        const sx0 = cx + Math.cos(sp.angle) * ringR;
        const sy0 = cy + Math.sin(sp.angle) * ringR;
        const riseY = sp.life * W * 0.50 * sp.riseSpeed;
        const sx = sx0 + sp.offsetX + sp.driftX * sp.life * W * 0.28;
        const sy = sy0 - riseY;
        const a = (1 - sp.life) * 0.42 * s.glowAlpha * 4.5;
        if (a < 0.01) return;
        const ss = sp.pSize * (1 + sp.life * 2.5);
        const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, ss * 4);
        sg.addColorStop(0,   col0 + hex2(a * 180));
        sg.addColorStop(0.5, col0 + hex2(a * 55));
        sg.addColorStop(1,   col0 + '00');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, ss * 4, 0, PI2);
        ctx.fill();
      });

      if (s.ringOut) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.027) + k * 0.5) % 1;
          const r2 = ringR + ph * W * 0.14;
          const a2 = (1 - ph) * 0.6;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      if (s.ringIn) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.023) + k * 0.5) % 1;
          const r2 = W * 0.48 - ph * (W * 0.48 - ringR * 0.65);
          const a2 = ph * 0.55;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      }

      if (s.connectDist > 0 && t % 3 === 0) {
        const ia = Math.random() * PI2;
        const ib = Math.random() * PI2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ia) * ringR * 0.86, cy + Math.sin(ia) * ringR * 0.86);
        ctx.lineTo(cx + Math.cos(ib) * ringR * 0.82, cy + Math.sin(ib) * ringR * 0.82);
        ctx.strokeStyle = col0 + '55';
        ctx.lineWidth = 0.4;
        ctx.stroke();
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
type OrbMode = "live" | "text";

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
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

function floatTo16BitPCM(float32Array: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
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
  const [orbMode, setOrbMode] = useState<OrbMode>("live");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [realtimeConnecting, setRealtimeConnecting] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastTapTimeRef = useRef<number>(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoldingRef = useRef(false);

  const realtimeWsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const playbackQueueRef = useRef<Int16Array[]>([]);
  const isPlayingRef = useRef(false);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const realtimeActiveRef = useRef(false);
  const disconnectRealtimeRef = useRef<() => void>(() => {});
  const startMicrophoneRef = useRef<() => void>(() => {});
  const stopMicrophoneRef = useRef<() => void>(() => {});
  const handleRealtimeEventRef = useRef<(event: any) => void>(() => {});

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

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current || audioContextRef.current.state === "closed") {
      audioContextRef.current = new AudioContext({ sampleRate: 24000 });
    }
    return audioContextRef.current;
  }, []);

  const playAudioQueue = useCallback(() => {
    if (isPlayingRef.current || playbackQueueRef.current.length === 0) return;

    isPlayingRef.current = true;
    const ctx = getAudioContext();
    if (ctx.state === "suspended") ctx.resume();

    const chunks = playbackQueueRef.current.splice(0, playbackQueueRef.current.length);
    let totalLength = 0;
    for (const c of chunks) totalLength += c.length;
    const merged = new Int16Array(totalLength);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const float32 = new Float32Array(merged.length);
    for (let i = 0; i < merged.length; i++) {
      float32[i] = merged[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    playbackSourceRef.current = source;

    source.onended = () => {
      isPlayingRef.current = false;
      playbackSourceRef.current = null;
      if (playbackQueueRef.current.length > 0) {
        playAudioQueue();
      } else if (realtimeActiveRef.current) {
        setOrbState("idle");
      }
    };

    source.start();
  }, [getAudioContext]);

  const stopPlayback = useCallback(() => {
    playbackQueueRef.current = [];
    if (playbackSourceRef.current) {
      try { playbackSourceRef.current.stop(); } catch {}
      playbackSourceRef.current = null;
    }
    isPlayingRef.current = false;
  }, []);

  const connectRealtime = useCallback(async () => {
    if (realtimeWsRef.current) return;
    setRealtimeConnecting(true);

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/orb-realtime`);
      realtimeWsRef.current = ws;

      ws.onopen = () => {
        realtimeActiveRef.current = true;
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          handleRealtimeEventRef.current(msg);
        } catch {}
      };

      ws.onclose = () => {
        realtimeWsRef.current = null;
        realtimeActiveRef.current = false;
        setRealtimeConnected(false);
        setRealtimeConnecting(false);
        stopMicrophoneRef.current();
        stopPlayback();
        if (orbMode === "live") {
          setOrbMode("text");
        }
      };

      ws.onerror = () => {
        realtimeWsRef.current = null;
        realtimeActiveRef.current = false;
        setRealtimeConnected(false);
        setRealtimeConnecting(false);
        stopMicrophoneRef.current();
        stopPlayback();
        setOrbMode("text");
      };
    } catch {
      setRealtimeConnecting(false);
      setOrbMode("text");
    }
  }, [orbMode, stopPlayback]);

  const handleRealtimeEvent = useCallback((event: any) => {
    switch (event.type) {
      case "realtime.connected":
        setRealtimeConnected(true);
        setRealtimeConnecting(false);
        startMicrophoneRef.current();
        break;

      case "realtime.disconnected":
      case "realtime.error":
        setRealtimeConnected(false);
        setRealtimeConnecting(false);
        setOrbMode("text");
        break;

      case "session.created":
      case "session.updated":
        break;

      case "input_audio_buffer.speech_started":
        stopPlayback();
        if (realtimeWsRef.current?.readyState === WebSocket.OPEN) {
          realtimeWsRef.current.send(JSON.stringify({ type: "response.cancel" }));
        }
        setOrbState("listening");
        setTranscript("");
        break;

      case "input_audio_buffer.speech_stopped":
        setOrbState("thinking");
        break;

      case "conversation.item.input_audio_transcription.completed":
        if (event.transcript) {
          setTranscript("");
          setMessages(prev => [...prev, { role: "user", content: event.transcript }]);
        }
        break;

      case "response.created":
        setOrbState("thinking");
        break;

      case "response.audio.delta":
        if (event.delta) {
          setOrbState("speaking");
          const pcmData = base64ToInt16Array(event.delta);
          playbackQueueRef.current.push(pcmData);
          playAudioQueue();
        }
        break;

      case "response.audio_transcript.delta":
        if (event.delta) {
          setTranscript(prev => prev + event.delta);
        }
        break;

      case "response.audio_transcript.done":
        if (event.transcript) {
          setTranscript("");
          setMessages(prev => [...prev, { role: "assistant", content: event.transcript }]);
        }
        break;

      case "response.text.delta":
        if (event.delta) {
          setTranscript(prev => prev + event.delta);
        }
        break;

      case "response.text.done":
        if (event.text) {
          setTranscript("");
          setMessages(prev => [...prev, { role: "assistant", content: event.text }]);
        }
        break;

      case "response.done":
        if (!isPlayingRef.current) {
          setOrbState("idle");
        }
        setTranscript("");
        break;

      case "realtime.function_call":
        setOrbState("thinking");
        if (event.name) {
          setMessages(prev => {
            const last = prev[prev.length - 1];
            if (last?.role === "assistant") {
              return [...prev.slice(0, -1), { ...last, toolsUsed: [...(last.toolsUsed || []), event.name] }];
            }
            return prev;
          });
        }
        break;

      case "realtime.confirm_action":
        if (event.action) {
          const action = event.action;
          setMessages(prev => [...prev, {
            role: "assistant",
            content: action.message || "Handling krever bekreftelse.",
            confirmActions: [{ type: action.type, message: action.message, payload: action.payload, status: "pending" as const }],
          }]);
        }
        break;

      case "realtime.navigate":
        if (event.tab && onNavigate) {
          onNavigate(event.tab, event.filter);
        }
        break;

      case "error":
        console.warn("[Orb Realtime] Error:", event.error);
        if (event.error?.type === "invalid_request_error" || event.error?.type === "server_error" || event.error?.code === "model_not_found") {
          disconnectRealtimeRef.current();
          setOrbMode("text");
          setOrbState("idle");
        }
        break;
    }
  }, [onNavigate, playAudioQueue, stopPlayback]);

  const startMicrophone = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 24000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const ctx = getAudioContext();
      if (ctx.state === "suspended") await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      micSourceRef.current = source;

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      micProcessorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (!realtimeWsRef.current || realtimeWsRef.current.readyState !== WebSocket.OPEN) return;

        const inputData = e.inputBuffer.getChannelData(0);

        const inputSampleRate = ctx.sampleRate;
        const outputSampleRate = 24000;
        const ratio = inputSampleRate / outputSampleRate;
        const outputLength = Math.floor(inputData.length / ratio);
        const resampled = new Float32Array(outputLength);
        for (let i = 0; i < outputLength; i++) {
          resampled[i] = inputData[Math.floor(i * ratio)];
        }

        const pcm16 = floatTo16BitPCM(resampled);
        const base64 = arrayBufferToBase64(pcm16);

        realtimeWsRef.current.send(JSON.stringify({
          type: "input_audio_buffer.append",
          audio: base64,
        }));
      };

      source.connect(processor);
      processor.connect(ctx.destination);
    } catch (err) {
      console.warn("[Orb] Microphone access failed:", err);
      setOrbMode("text");
      setRealtimeConnected(false);
    }
  }, [getAudioContext]);

  startMicrophoneRef.current = startMicrophone;

  const stopMicrophone = useCallback(() => {
    if (micProcessorRef.current) {
      try { micProcessorRef.current.disconnect(); } catch {}
      micProcessorRef.current = null;
    }
    if (micSourceRef.current) {
      try { micSourceRef.current.disconnect(); } catch {}
      micSourceRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
  }, []);

  stopMicrophoneRef.current = stopMicrophone;
  handleRealtimeEventRef.current = handleRealtimeEvent;

  const disconnectRealtime = useCallback(() => {
    stopMicrophone();
    stopPlayback();
    if (realtimeWsRef.current) {
      try { realtimeWsRef.current.close(); } catch {}
      realtimeWsRef.current = null;
    }
    realtimeActiveRef.current = false;
    setRealtimeConnected(false);
    setRealtimeConnecting(false);
  }, [stopMicrophone, stopPlayback]);

  disconnectRealtimeRef.current = disconnectRealtime;

  const toggleOrbMode = useCallback(() => {
    if (orbMode === "live") {
      disconnectRealtime();
      setOrbMode("text");
      setOrbState("idle");
    } else {
      setOrbMode("live");
    }
  }, [orbMode, disconnectRealtime]);

  useEffect(() => {
    if (isOpen && orbMode === "live" && voiceMode && !realtimeConnected && !realtimeConnecting) {
      connectRealtime();
    }
    if ((!isOpen || orbMode !== "live" || !voiceMode) && realtimeConnected) {
      disconnectRealtime();
    }
  }, [isOpen, orbMode, voiceMode, realtimeConnected, realtimeConnecting, connectRealtime, disconnectRealtime]);

  useEffect(() => {
    return () => {
      disconnectRealtime();
    };
  }, [disconnectRealtime]);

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

      if (voiceMode && !isMuted && data.message && orbMode === "text") {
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

    recognition.onresult = (event: any) => {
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
    if (orbMode === "live" && realtimeConnected) return;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    const usedWebSpeech = startWebSpeech();
    if (!usedWebSpeech) {
      startWhisperRecording();
    }
  }, [orbState, orbMode, realtimeConnected, startWebSpeech]);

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
    if (orbState === "speaking") {
      if (orbMode === "live") {
        stopPlayback();
        if (realtimeWsRef.current?.readyState === WebSocket.OPEN) {
          realtimeWsRef.current.send(JSON.stringify({ type: "response.cancel" }));
        }
      } else {
        if (audioRef.current) { audioRef.current.pause(); }
      }
      setOrbState("idle");
      return;
    }
    if (orbMode === "live" && realtimeConnected) return;
    isHoldingRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      startWhisperRecording();
    }, 380);
  }, [orbState, orbMode, realtimeConnected, stopPlayback]);

  const handleOrbPointerUp = useCallback(() => {
    const wasHold = isHoldingRef.current;
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    isHoldingRef.current = false;

    if (wasHold) {
      handleVoiceStop();
      return;
    }

    if (orbMode === "live" && realtimeConnected) {
      if (!isOpen) {
        setIsOpen(true);
        setIsMinimized(false);
      }
      return;
    }

    const now = Date.now();
    const timeSinceLast = now - lastTapTimeRef.current;
    if (timeSinceLast < 320 && timeSinceLast > 0) {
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

    if (orbState === "idle") {
      const usedWeb = startWebSpeech();
      if (!usedWeb) startWhisperRecording();
    }
  }, [orbState, isOpen, isMinimized, orbMode, realtimeConnected, handleVoiceStop, startWebSpeech]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isHoldingSpace && document.activeElement?.tagName !== "TEXTAREA" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        setIsHoldingSpace(true);
        if (orbMode === "live" && realtimeConnected) {
          return;
        }
        handleVoiceStart();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && isHoldingSpace) {
        e.preventDefault();
        setIsHoldingSpace(false);
        if (orbMode === "live" && realtimeConnected) {
          return;
        }
        handleVoiceStop();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [isHoldingSpace, orbMode, realtimeConnected, handleVoiceStart, handleVoiceStop]);

  const handleSend = () => {
    const text = input.trim();
    if (!text || chatMutation.isPending) return;
    setInput("");
    setMessages(prev => [...prev, { role: "user", content: text }]);

    if (orbMode === "live" && realtimeConnected && realtimeWsRef.current?.readyState === WebSocket.OPEN) {
      realtimeWsRef.current.send(JSON.stringify({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text }],
        },
      }));
      realtimeWsRef.current.send(JSON.stringify({ type: "response.create" }));
      setOrbState("thinking");
    } else {
      chatMutation.mutate({ message: text });
    }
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
          if (orbMode === "text") {
            await speakText(summary);
          }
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
    if (opening && voiceMode && !isMuted && notifications.length > 0 && orbMode === "text") {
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
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes liveGlow {
          0%, 100% { box-shadow: 0 0 4px rgba(34, 197, 94, 0.4); }
          50% { box-shadow: 0 0 8px rgba(34, 197, 94, 0.7); }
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
        .orb-mode-live {
          background: rgba(34, 197, 94, 0.15); color: #22c55e;
          border: 1px solid rgba(34, 197, 94, 0.35);
          animation: liveGlow 2s ease-in-out infinite;
        }
        .orb-mode-text {
          background: rgba(148, 163, 184, 0.15); color: #94a3b8;
          border: 1px solid rgba(148, 163, 184, 0.25);
        }
        .notification-dot {
          position: absolute; top: -3px; right: -3px; width: 14px; height: 14px;
          background: #ef4444; border-radius: 50%; border: 2px solid #0f0f14;
          animation: orbPulse 2s ease-in-out infinite;
        }
        .live-indicator {
          position: absolute; top: -2px; left: -2px; width: 10px; height: 10px;
          background: #22c55e; border-radius: 50%; border: 2px solid #0f0f14;
          animation: orbPulse 1.5s ease-in-out infinite;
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
                {orbMode === "live" && realtimeConnected && <div className="live-indicator" />}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: "#f5c842", fontWeight: 700, fontSize: 14, letterSpacing: 0.5 }}>Orb AI</div>
                <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11 }}>
                  {orbMode === "live" && realtimeConnected
                    ? (orbState === "idle" ? "Live — klar" : orbState === "listening" ? "Live — lytter..." : orbState === "thinking" ? "Live — tenker..." : "Live — snakker...")
                    : orbMode === "live" && realtimeConnecting
                    ? "Kobler til..."
                    : (orbState === "idle" ? "Tekst — klar" : orbState === "listening" ? "Lytter..." : orbState === "thinking" ? "Tenker..." : "Snakker...")
                  }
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
                className={`orb-btn ${orbMode === "live" ? "orb-mode-live" : "orb-mode-text"}`}
                style={{ width: 28, height: 28 }}
                onClick={toggleOrbMode}
                title={orbMode === "live" ? "Bytt til tekst-modus" : "Bytt til live-modus"}
                data-testid="orb-mode-toggle"
              >
                {orbMode === "live" ? <Radio size={14} /> : <MessageSquare size={14} />}
              </button>
              <button
                className="orb-btn orb-btn-ghost"
                style={{ width: 28, height: 28 }}
                onClick={() => setVoiceMode(!voiceMode)}
                title={voiceMode ? "Demp stemme" : "Aktiver stemme"}
                data-testid="orb-voice-toggle"
              >
                {voiceMode ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              <button className="orb-btn orb-btn-ghost" style={{ width: 28, height: 28 }} onClick={() => setIsMinimized(true)} title="Minimer">
                <Minimize2 size={14} />
              </button>
              <button className="orb-btn orb-btn-ghost" style={{ width: 28, height: 28 }} onClick={() => { setIsOpen(false); if (orbMode === "live") disconnectRealtime(); }} title="Lukk" data-testid="orb-close-btn">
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

            {orbMode === "live" && realtimeConnected && (
              <div style={{ padding: "6px 14px", background: "rgba(34, 197, 94, 0.06)", borderBottom: "1px solid rgba(34, 197, 94, 0.15)", display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#22c55e", animation: "orbPulse 1.5s ease-in-out infinite" }} />
                <span style={{ color: "#22c55e", fontSize: 11, fontWeight: 500 }}>Sanntids voice-to-voice aktiv</span>
                <span style={{ color: "rgba(255,255,255,0.3)", fontSize: 10, marginLeft: "auto" }}>Snakk fritt — Orb lytter</span>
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
                <div className="orb-transcript" style={{ padding: "8px 12px", fontSize: 13, alignSelf: orbMode === "live" ? "flex-start" : "flex-end" }}>
                  {orbMode === "live" && orbState === "speaking" ? "🔊 " : "🎤 "}{transcript}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <div style={{ padding: "12px 14px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              {orbMode === "live" && realtimeConnected && (
                <div style={{ marginBottom: 8, textAlign: "center", color: "rgba(34,197,94,0.6)", fontSize: 11 }}>
                  Sanntidsmodus — snakk direkte med Orb
                </div>
              )}
              {orbMode === "text" && voiceMode && (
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
                  placeholder={orbMode === "live" && realtimeConnected ? "Skriv eller snakk..." : "Skriv til Orb..."}
                  style={{ flex: 1, padding: "9px 12px", fontSize: 13, minHeight: 40, maxHeight: 100 }}
                  rows={1}
                  data-testid="orb-input"
                />
                {orbMode === "text" && voiceMode && (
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
            {orbMode === "live" && realtimeConnected && (
              <span style={{ color: "#22c55e", fontSize: 10, fontWeight: 500 }}>LIVE</span>
            )}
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
              {orbMode === "live" && realtimeConnected
                ? (orbState === "listening" ? "Live — lytter..." : orbState === "thinking" ? "Live — tenker..." : "Live — snakker...")
                : (orbState === "listening" ? "Lytter..." : orbState === "thinking" ? "Tenker..." : "Snakker...")
              }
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
            {orbMode === "live" && realtimeConnected && (
              <div className="live-indicator" />
            )}
            <OrbCanvas
              state={orbState}
              size={56}
              onPointerDown={handleOrbPointerDown}
              onPointerUp={handleOrbPointerUp}
              title={orbMode === "live" && realtimeConnected ? "Live voice-to-voice aktiv" : "Trykk: tale | Hold: ta opp til du slipper | Dobbelklikk: tekstchat"}
              data-testid="orb-sphere"
            />
          </div>
        </div>
      </div>
    </>
  );
}
