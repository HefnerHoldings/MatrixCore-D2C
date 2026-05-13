import { createContext, useContext } from "react";

export type OrbStateAnim = "idle" | "listening" | "thinking" | "speaking" | "dreaming" | "alert";
export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "dreaming" | "alert";
export type OrbMode = "live" | "text";

/**
 * STATE_CFG — luksus-palett forankret i MatrixCore-temaet (gull, champagne,
 * varm bronse, salvie, burgunder). Tidligere neon-farger (himmelblå #38bdf8,
 * fuchsia #a855f7, smaragd #34d399) bryt med admin-luksusprofilen og var
 * vanskelige å lese på lyse paneler — derfor erstattet med dempede,
 * høy-kontrast varianter mot mørk vignett.
 *
 * Halo: `haloIntensity` 0–1 styrer hvor sterkt halo-ringen utenfor sværmen
 * tegnes. `haloPulseHz` styrer pulsfrekvens (ticks per syklus, 0 = statisk).
 * I idle står halo lavt (nær usynlig periferi-syn); ved alert pulser den
 * taktfast for å fange øyekroken uten å være visuelt stressende.
 */
export const STATE_CFG: Record<OrbStateAnim, {
  colors: string[];
  speedMult: number;
  spreadMult: number;
  connectDist: number;
  ringOut: boolean;
  ringIn: boolean;
  glow: string;
  glowAlpha: number;
  swirlDir: number;
  haloIntensity: number;
  haloPulseHz: number;
}> = {
  idle: {
    colors: ["#D4AF37", "#c8930a", "#f0d060", "#e8c030"],
    speedMult: 0.55, spreadMult: 1.0, connectDist: 0,
    ringOut: false, ringIn: false,
    glow: "#D4AF37", glowAlpha: 0.22, swirlDir: 1,
    haloIntensity: 0.32, haloPulseHz: 0.006,
  },
  listening: {
    colors: ["#F2E2BD", "#E6CE92", "#D4B673", "#C9A75A"],
    speedMult: 1.1, spreadMult: 0.70, connectDist: 0,
    ringOut: false, ringIn: true,
    glow: "#E6CE92", glowAlpha: 0.30, swirlDir: -1,
    haloIntensity: 0.55, haloPulseHz: 0.018,
  },
  thinking: {
    colors: ["#C9986B", "#B8865B", "#A4734A", "#8B5E37"],
    speedMult: 2.2, spreadMult: 1.28, connectDist: 999,
    ringOut: false, ringIn: false,
    glow: "#B8865B", glowAlpha: 0.36, swirlDir: 1,
    haloIntensity: 0.60, haloPulseHz: 0.024,
  },
  speaking: {
    colors: ["#B7C2A4", "#A8B89A", "#94A684", "#7E9170"],
    speedMult: 1.3, spreadMult: 1.30, connectDist: 0,
    ringOut: true, ringIn: false,
    glow: "#A8B89A", glowAlpha: 0.34, swirlDir: -1,
    haloIntensity: 0.62, haloPulseHz: 0.020,
  },
  dreaming: {
    colors: ["#1e293b", "#334155", "#475569", "#64748b"],
    speedMult: 0.18, spreadMult: 0.92, connectDist: 0,
    ringOut: false, ringIn: false,
    glow: "#475569", glowAlpha: 0.08, swirlDir: 1,
    haloIntensity: 0.12, haloPulseHz: 0.003,
  },
  alert: {
    colors: ["#8B2942", "#6B1E33", "#A33A55", "#732236"],
    speedMult: 1.4, spreadMult: 1.05, connectDist: 0,
    ringOut: true, ringIn: false,
    glow: "#8B2942", glowAlpha: 0.22, swirlDir: -1,
    haloIntensity: 0.85, haloPulseHz: 0.030,
  },
};

/**
 * Hub-palett: holder orben i farge med aktivt hub. Kun idle/dreaming
 * tintes — listening/thinking/speaking/alert beholder de dempede
 * premium-tonene fra STATE_CFG (champagne/bronse/salvie/burgunder)
 * som kommuniserer AI-status uten å bryte luksus-paletten.
 *
 * Fargene speiler MatrixCore-strip i `_shell.tsx` linje 340-344.
 */
export const HUB_PALETTE: Record<string, { glow: string; idle: string[] }> = {
  matrixcore: {
    glow: "#2491b0",
    idle: ["#5cc8e0", "#2491b0", "#106a85", "#0a4a5e"],
  },
  nettbutikk: {
    glow: "#3B82F6",
    idle: ["#3B82F6", "#1d4ed8", "#60a5fa", "#93c5fd"],
  },
  innhold: {
    glow: "#8B5CF6",
    idle: ["#8B5CF6", "#6d28d9", "#a78bfa", "#c4b5fd"],
  },
  marked: {
    glow: "#EC4899",
    idle: ["#EC4899", "#be185d", "#f472b6", "#fbcfe8"],
  },
  koblinger: {
    glow: "#10B981",
    idle: ["#10B981", "#047857", "#34d399", "#6ee7b7"],
  },
};

/**
 * Resolver hub-nøkkel fra `activeTab`-strengen som OrbWidget får inn.
 * Faller tilbake til `matrixcore` (gull) for ukjente / dashbord-ruter.
 */
export function resolveHubKey(activeTab?: string): string {
  if (!activeTab) return "matrixcore";
  if (HUB_PALETTE[activeTab]) return activeTab;
  if (activeTab === "dashboard" || activeTab === "start") return "matrixcore";
  return "matrixcore";
}

export const DRAG_THRESHOLD = 10;
export const EDGE_PADDING = 24;
// Versjonert nøkkel: når vi endrer størrelse / margin-regler vil gamle
// lagrede posisjoner kunne plassere orben delvis utenfor synlig område.
// Bumpes ved hver endring som påvirker plassering.
export const ORB_STORAGE_KEY = "orb_position_v2";
export const ORB_SIZE = 76;

/**
 * Returnerer synlig viewport-bredde/-høyde som ekskluderer scroll-baren.
 * `window.innerWidth` inkluderer scroll-baren og fører til at orben kan
 * plasseres delvis under den vertikale scroll-baren.
 */
export function getViewport(): { w: number; h: number } {
  if (typeof window === "undefined") return { w: 1200, h: 800 };
  const docEl = document.documentElement;
  return {
    w: Math.max(0, docEl?.clientWidth ?? window.innerWidth),
    h: Math.max(0, docEl?.clientHeight ?? window.innerHeight),
  };
}

/**
 * Klemme orb-posisjon så den alltid har EDGE_PADDING + ORB_SIZE/2 margin
 * til alle kanter. Brukes både ved lasting fra localStorage, drag, snap
 * og programmatisk flytting.
 */
export function clampOrbPosition(x: number, y: number): { x: number; y: number } {
  const { w, h } = getViewport();
  const minX = EDGE_PADDING + ORB_SIZE / 2;
  const maxX = Math.max(minX, w - EDGE_PADDING - ORB_SIZE / 2);
  const minY = EDGE_PADDING + ORB_SIZE / 2;
  const maxY = Math.max(minY, h - EDGE_PADDING - ORB_SIZE / 2);
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}

export interface OrbApiConfirmAction {
  type: string;
  message: string;
  payload: unknown;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  navigation?: Array<{ tab: string; expandedView?: string; filter?: unknown }>;
  confirmActions?: Array<OrbApiConfirmAction & { status: "pending" | "approved" | "rejected" }>;
  toolsUsed?: string[];
}

export interface OrbWidgetProps {
  activeTab?: string;
  expandedView?: string;
  onNavigate?: (tab: string, filter?: unknown, briefData?: unknown) => void;
  snapToEdge?: boolean;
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

export const OrbControlContext = createContext<{ moveOrbTo: (x: number, y: number) => void }>({
  moveOrbTo: () => {},
});

export function useOrbControls() {
  return useContext(OrbControlContext);
}

export const orbControls = { moveOrbTo: (_x: number, _y: number) => {} };

export function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (x: number) => Math.round(Math.max(0, Math.min(255, x * 255))).toString(16).padStart(2, "0");
  return "#" + toHex(r) + toHex(g) + toHex(b);
}

export function lerpHsl(from: [number, number, number], to: [number, number, number], t: number): [number, number, number] {
  let dh = to[0] - from[0];
  if (dh > 0.5) dh -= 1;
  if (dh < -0.5) dh += 1;
  return [
    ((from[0] + dh * t) % 1 + 1) % 1,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
}

export function floatTo16BitPCM(float32Array: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

// Task #2183 — Mapping fra orb-event til transient orb-state.
// Returnerer state-en og hvor lenge den skal holdes (ms). Trekkes ut som
// pure helper for å kunne unit-teste mapping-en uten å mounte hele widgeten.
export interface TransientStateMap {
  state: OrbState;
  durationMs: number;
}
export function mapEventToTransientOrbState(
  type: string,
  severity: number,
): TransientStateMap | null {
  if (type === "fraud.flagged" && severity >= 3) {
    return { state: "alert", durationMs: 2000 };
  }
  if (type === "order.failed") {
    return { state: "alert", durationMs: 1500 };
  }
  return null;
}

// Task #2183 — Severity (0–3) til halo-intensity (0–1) og severity-ref (0–1).
export function severityToHalo(severity: number): { intensity: number; severityNorm: number } {
  if (severity <= 0) return { intensity: 0, severityNorm: 0 };
  const sev = Math.min(3, severity);
  return {
    intensity: Math.min(1, 0.30 + 0.20 * sev),
    severityNorm: sev / 3,
  };
}

export function getDefaultPosition() {
  const { w, h } = getViewport();
  return clampOrbPosition(
    w - EDGE_PADDING - ORB_SIZE / 2,
    h - EDGE_PADDING - ORB_SIZE / 2,
  );
}
