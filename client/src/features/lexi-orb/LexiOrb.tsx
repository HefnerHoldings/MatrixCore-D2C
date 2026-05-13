import React, { useEffect, useRef } from "react";

export type LexiMode =
  | "manifold"
  | "listening"
  | "reasoning"
  | "exploring"
  | "searching"
  | "analyzing"
  | "structuring"
  | "revealing"
  | "orchestrating"
  | "executing"
  | "broadcasting"
  | "confirmed";

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  bx: number; by: number; bz: number;
  i: number;
  phi: number;
  theta: number;
  flash: number;
  seed: number;
}

// --- Icosahedron-toppunkter for "Avdekker"-konstellasjonen ---
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO_RAW: [number, number, number][] = [
  [0, 1, PHI], [0, 1, -PHI], [0, -1, PHI], [0, -1, -PHI],
  [1, PHI, 0], [1, -PHI, 0], [-1, PHI, 0], [-1, -PHI, 0],
  [PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, 1], [-PHI, 0, -1],
];
const ICO_LEN = Math.sqrt(1 + PHI * PHI);
const ICO_VERTS: [number, number, number][] = ICO_RAW.map(
  ([a, b, c]) => [a / ICO_LEN, b / ICO_LEN, c / ICO_LEN]
);
// Edges: par av toppunkter med korteste avstand (12 toppunkter, 30 kanter)
const ICO_EDGES: [number, number][] = (() => {
  const dists: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) {
    const dx = ICO_VERTS[i][0] - ICO_VERTS[j][0];
    const dy = ICO_VERTS[i][1] - ICO_VERTS[j][1];
    const dz = ICO_VERTS[i][2] - ICO_VERTS[j][2];
    dists.push({ i, j, d: Math.sqrt(dx * dx + dy * dy + dz * dz) });
  }
  dists.sort((a, b) => a.d - b.d);
  return dists.slice(0, 30).map(({ i, j }) => [i, j] as [number, number]);
})();

// Smoothstep
const ss = (k: number) => k * k * (3 - 2 * k);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

// Voice envelope — simulert "stemme" med varierende amplitude og toneleie
const voiceEnv = (t: number) => {
  const amp = Math.max(0, 0.45 + 0.30 * Math.sin(t * 0.85) + 0.18 * Math.sin(t * 2.7) + 0.12 * Math.sin(t * 5.3 + 1.2));
  // tone: 0 = rolig (blå), 0.5 = oppspilt (gul), 1 = aggressiv (rød)
  const tone = (Math.sin(t * 0.32) * 0.5 + 0.5) * 0.6 + amp * 0.4;
  return { amp, tone: Math.max(0, Math.min(1, tone)) };
};

const toneToRGB = (tone: number, amp: number): [number, number, number] => {
  // 0..0.5: blå (125,211,252) → gul (253,224,71)
  // 0.5..1: gul (253,224,71) → rød (252,113,133)
  const blu: [number, number, number] = [125, 211, 252];
  const yel: [number, number, number] = [253, 224, 71];
  const red: [number, number, number] = [252, 113, 133];
  let c: [number, number, number];
  if (tone < 0.5) {
    const k = tone / 0.5;
    c = [lerp(blu[0], yel[0], k), lerp(blu[1], yel[1], k), lerp(blu[2], yel[2], k)];
  } else {
    const k = (tone - 0.5) / 0.5;
    c = [lerp(yel[0], red[0], k), lerp(yel[1], red[1], k), lerp(yel[2], red[2], k)];
  }
  // demp mot hvit ved lav amp
  const wash = 1 - amp * 0.6;
  return [
    lerp(230, c[0], 1 - wash * 0.4),
    lerp(240, c[1], 1 - wash * 0.4),
    lerp(250, c[2], 1 - wash * 0.4),
  ];
};

// --- Emosjonssystem ---
// Hvordan Lexi oppfatter samtalen: tema + hvem som snakker → emosjon.
// Emosjonen styrer farger, halo, jitter, pust og glitter — uavhengig av modus.
export type LexiEmotion =
  | "calm"        // hvilende, nøytral
  | "curious"     // nysgjerrig, åpen
  | "concerned"   // bekymret, tar problem på alvor
  | "urgent"      // kritisk, høy puls
  | "joyful"      // glad, lett
  | "empathetic"  // varsom, varm
  | "serious"     // konsentrert, formell
  | "celebratory"; // feirende, sterkt positiv

interface EmotionDef {
  palette: [number, number, number]; // partikkelfargen blendes mot denne
  halo: [number, number, number];    // halo-fargen
  arousal: number;   // 0..1 — driver puste-takt og jitter
  warmth: number;    // 0..1 — hvor sterkt fargen overstyrer kald basis
  spread: number;    // -0.06..+0.06 — radial bias (innover/utover)
  flashRate: number; // sparkles per partikkel per frame
  breathHz: number;  // pust-frekvens for halo
}

const EMOTION: Record<LexiEmotion, EmotionDef> = {
  calm:        { palette: [220, 232, 245], halo: [186, 230, 253], arousal: 0.10, warmth: 0.15, spread:  0.000, flashRate: 0.0008, breathHz: 0.6 },
  curious:     { palette: [200, 210, 250], halo: [165, 180, 252], arousal: 0.50, warmth: 0.45, spread:  0.020, flashRate: 0.004,  breathHz: 1.2 },
  concerned:   { palette: [225, 215, 195], halo: [253, 224, 138], arousal: 0.55, warmth: 0.55, spread: -0.020, flashRate: 0.002,  breathHz: 1.0 },
  urgent:      { palette: [250, 195, 180], halo: [252, 113, 133], arousal: 0.90, warmth: 0.75, spread:  0.040, flashRate: 0.006,  breathHz: 2.4 },
  joyful:      { palette: [225, 245, 220], halo: [134, 239, 172], arousal: 0.65, warmth: 0.60, spread:  0.025, flashRate: 0.010,  breathHz: 1.6 },
  empathetic:  { palette: [248, 220, 230], halo: [240, 180, 200], arousal: 0.30, warmth: 0.80, spread:  0.005, flashRate: 0.002,  breathHz: 0.7 },
  serious:     { palette: [200, 215, 235], halo: [120, 150, 200], arousal: 0.35, warmth: 0.25, spread: -0.020, flashRate: 0.0008, breathHz: 0.9 },
  celebratory: { palette: [250, 235, 200], halo: [253, 224, 71],  arousal: 0.95, warmth: 0.75, spread:  0.045, flashRate: 0.014,  breathHz: 2.0 },
};

export function LexiOrb({
  mode = "manifold",
  emotion = "calm",
  size = 200,
  theme = "dark",
}: { mode?: LexiMode; emotion?: LexiEmotion; size?: number; theme?: "dark" | "light" }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<LexiMode>(mode);
  modeRef.current = mode;
  const emotionRef = useRef<LexiEmotion>(emotion);
  emotionRef.current = emotion;
  const themeRef = useRef<"dark" | "light">(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const N = 460;
    const R = size * 0.36;
    const cx = size / 2, cy = size / 2;

    const particles: Particle[] = Array.from({ length: N }, (_, i) => {
      const phi = Math.acos(1 - 2 * (i + 0.5) / N);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const bx = Math.sin(phi) * Math.cos(theta);
      const by = Math.sin(phi) * Math.sin(theta);
      const bz = Math.cos(phi);
      return { x: bx, y: by, z: bz, vx: 0, vy: 0, vz: 0, bx, by, bz, i, phi, theta, flash: 0, seed: Math.random() };
    });

    // Kart fra particle-index → icosahedron-vertex (de første 12 går til toppunkter)
    const ICO_PARTICLE_FOR_VERTEX: number[] = Array.from({ length: 12 }, (_, k) => k * 20);

    const computeTarget = (p: Particle, m: LexiMode, t: number) => {
      switch (m) {
        case "manifold":
        case "confirmed":
          return { x: p.bx, y: p.by, z: p.bz };

        case "listening": {
          const { amp } = voiceEnv(t);
          const vibFreq = 4 + amp * 8;
          const vib = amp * 0.18 * Math.sin(t * vibFreq + p.phi * 5 + p.seed * 4);
          // azimuthal sway proporsjonalt med amp
          const sway = amp * 0.06 * Math.sin(t * 1.6 + p.theta * 2 + p.seed * 3);
          const r = 1 + vib;
          return { x: p.bx * r + sway * p.by, y: p.by * r - sway * p.bx, z: p.bz * r + vib * 0.3 * p.bz };
        }

        case "reasoning": {
          const ringCount = 5;
          const baseRing = p.i % ringCount;
          // krysning: noen partikler vandrer mellom naboring
          const drift = Math.sin(t * 0.45 + p.seed * 9);
          const offset = drift > 0.75 ? 1 : drift < -0.75 ? -1 : 0;
          const ringIdx = (baseRing + offset + ringCount) % ringCount;
          const ringR = 0.34 + ringIdx * 0.15;
          const rotSpeed = (ringIdx % 2 === 0 ? 1 : -1) * (0.5 + ringIdx * 0.18);
          const ang = p.theta + t * rotSpeed;
          const tilt = ringIdx * 0.32 + 0.1;
          return {
            x: Math.cos(ang) * ringR,
            y: Math.sin(ang) * ringR * Math.sin(tilt + 0.25),
            z: Math.sin(ang) * ringR * Math.cos(tilt),
          };
        }

        case "exploring": {
          // 4 former i syklus: sfære → kube-hjørner → spiral → grid → sfære
          const cycleLen = 11; // sek totalt
          const ph = ((t % cycleLen) / cycleLen) * 4; // 0..4
          const idx = Math.floor(ph);
          const k = ss(ph - idx);
          const shape = (s: number) => {
            if (s === 0) return { x: p.bx, y: p.by, z: p.bz };
            if (s === 1) {
              const corners: [number, number, number][] = [
                [1,1,1],[1,1,-1],[1,-1,1],[1,-1,-1],
                [-1,1,1],[-1,1,-1],[-1,-1,1],[-1,-1,-1],
              ];
              const c = corners[p.i % 8];
              return { x: c[0] * 0.55 + p.bx * 0.10, y: c[1] * 0.55 + p.by * 0.10, z: c[2] * 0.55 + p.bz * 0.10 };
            }
            if (s === 2) {
              const u = (p.i / N) * 5 * Math.PI + t * 0.6;
              const r = 0.25 + (p.i / N) * 0.7;
              return { x: Math.cos(u) * r, y: ((p.i / N) - 0.5) * 1.5, z: Math.sin(u) * r };
            }
            // s === 3: grid plan
            const cols = 16;
            const col = (p.i % cols) - cols / 2 + 0.5;
            const row = Math.floor(p.i / cols) - 7.5;
            return { x: col * 0.10, y: row * 0.10, z: 0 };
          };
          const a = shape(idx);
          const b = shape((idx + 1) % 4);
          return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) };
        }

        case "searching": {
          // syklus: samle → spre → roter → ring → samle ...
          const cycleLen = 10;
          const ph = ((t % cycleLen) / cycleLen) * 4;
          const idx = Math.floor(ph);
          const k = ss(ph - idx);
          const shape = (s: number) => {
            if (s === 0) {
              // tett sfære
              const r = 0.32;
              return { x: p.bx * r, y: p.by * r, z: p.bz * r };
            }
            if (s === 1) {
              // spre i volum
              const r = 0.4 + p.seed * 0.6;
              return { x: p.bx * r, y: p.by * r, z: p.bz * r };
            }
            if (s === 2) {
              // skall (rotasjon skjer i render)
              return { x: p.bx, y: p.by, z: p.bz };
            }
            // ring ved ekvator
            const ang = p.theta + t * 1.2;
            return { x: Math.cos(ang) * 0.95, y: Math.sin(ang) * 0.12 * (p.i % 2 ? 1 : -1), z: Math.sin(ang) * 0.95 };
          };
          const a = shape(idx);
          const b = shape((idx + 1) % 4);
          return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) };
        }

        case "analyzing": {
          // 2 ringer (membraner) + flytende partikler som passerer gjennom
          // periodisk kaos-burst
          const cycle = ((t % 6) / 6); // 6s syklus
          const chaos = cycle > 0.78 ? Math.min(1, (cycle - 0.78) / 0.12) * (1 - Math.max(0, (cycle - 0.90) / 0.10)) : 0;
          const isMembrane = (p.i % 5) < 2;
          if (isMembrane) {
            const ringIdx = p.i % 2;
            const ringZ = ringIdx === 0 ? 0.40 : -0.40;
            const ringR = 0.92;
            const ang = p.theta + t * (ringIdx === 0 ? 0.5 : -0.5);
            const jit = chaos * Math.sin(t * 14 + p.seed * 25) * 0.25;
            return { x: Math.cos(ang) * (ringR + jit), y: ringZ + jit * 0.5, z: Math.sin(ang) * (ringR + jit) };
          } else {
            // flow gjennom z-aksen, sinusbevegelse — passerer mellom ringene
            const flowZ = Math.sin(t * 1.1 + p.seed * 6) * 0.95;
            const r = 0.65 * Math.sqrt(Math.max(0.01, 1 - flowZ * flowZ));
            const ang = p.theta + t * 0.35 + p.seed * 2;
            const jit = chaos * Math.cos(t * 16 + p.seed * 30) * 0.30;
            return { x: Math.cos(ang) * r + jit, y: flowZ, z: Math.sin(ang) * r + jit };
          }
        }

        case "structuring": {
          // tett hex-pakking, alle partikler inn, småboble innenfor sin slot
          const cols = 17;
          const sp = 0.095;
          const colN = (p.i % cols) - cols / 2 + 0.5;
          const rowN = Math.floor(p.i / cols) - cols / 2 + 0.5;
          const stagger = (Math.floor(p.i / cols) % 2) * 0.5;
          let x = (colN + stagger) * sp;
          let y = rowN * sp * 0.866;
          // mikro-bobling: hver partikkel skifter mellom 2 nære slots
          const bub = 0.018 * Math.sin(t * 1.6 + p.seed * 12);
          x += bub;
          y -= bub * 0.7;
          const d = Math.sqrt(x * x + y * y);
          if (d > 0.97) { x = x / d * 0.97; y = y / d * 0.97; }
          return { x, y, z: 0 };
        }

        case "revealing": {
          // Eureka-syklus: samle → utbrudd → konstellasjon → oppløsning
          const cycleLen = 9;
          const ph = ((t % cycleLen) / cycleLen) * 4;
          const idx = Math.floor(ph);
          const k = ss(ph - idx);
          const vertexIdx = ICO_PARTICLE_FOR_VERTEX.indexOf(p.i);
          const isVertex = vertexIdx >= 0;

          const shape = (s: number) => {
            if (s === 0) {
              // samle tett
              const r = 0.95 - 0.65 * 1.0; // 0.30
              return { x: p.bx * r, y: p.by * r, z: p.bz * r };
            }
            if (s === 1) {
              // konstellasjon: toppunkter til icosahedron, andre dimme på sentralring
              if (isVertex) {
                const v = ICO_VERTS[vertexIdx];
                return { x: v[0] * 0.88, y: v[1] * 0.88, z: v[2] * 0.88 };
              }
              // resten danner et tynt skall litt innenfor
              return { x: p.bx * 0.55, y: p.by * 0.55, z: p.bz * 0.55 };
            }
            if (s === 2) {
              // hold konstellasjonen, lett rotasjon
              if (isVertex) {
                const v = ICO_VERTS[vertexIdx];
                const ang = t * 0.4;
                const c = Math.cos(ang), si = Math.sin(ang);
                return { x: v[0] * c + v[2] * si, y: v[1], z: -v[0] * si + v[2] * c };
              }
              return { x: p.bx * 0.55, y: p.by * 0.55, z: p.bz * 0.55 };
            }
            // s === 3: oppløs til normal sfære
            return { x: p.bx, y: p.by, z: p.bz };
          };
          const a = shape(idx);
          const b = shape((idx + 1) % 4);
          return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) };
        }

        case "orchestrating": {
          const groupCount = 7;
          const groupIdx = p.i % groupCount;
          const groupAng = (groupIdx / groupCount) * Math.PI * 2 + t * 0.40;
          const groupTilt = Math.sin(t * 0.25 + groupIdx) * 0.4;
          const groupR = 0.72;
          const gx = Math.cos(groupAng) * groupR;
          const gy = Math.sin(groupAng) * groupR * Math.cos(groupTilt);
          const gz = Math.sin(groupAng) * groupR * Math.sin(groupTilt);
          const localR = 0.20;
          const localPhase = p.seed * Math.PI * 2 + t * (groupIdx % 2 ? 1.5 : -1.5);
          // hver flokk varierer mellom samling og spredning
          const breathe = 0.7 + 0.5 * Math.sin(t * 0.5 + groupIdx * 1.3);
          return {
            x: gx + Math.cos(localPhase) * localR * breathe,
            y: gy + Math.sin(localPhase) * localR * breathe * 0.7,
            z: gz + Math.sin(localPhase * 0.7) * localR * breathe,
          };
        }

        case "executing": {
          // tett rotasjon i kjernen — selve skala-pulsen håndteres i render
          const r = 0.16;
          const ang = p.theta + t * 1.8;
          return { x: Math.cos(ang) * r, y: Math.sin(ang * 1.3) * r * 0.5, z: Math.cos(ang * 0.7) * r };
        }

        case "broadcasting": {
          const { amp } = voiceEnv(t);
          const wob = amp * 0.15 * Math.sin(t * (2 + amp * 4) - p.phi * 5);
          const r = 1 + wob;
          return { x: p.bx * r, y: p.by * r, z: p.bz * r };
        }
      }
    };

    let raf = 0;
    let t = 0;
    let rotY = 0;
    const rings: { age: number; amp: number }[] = [];
    // overflate-bølger: vannringer som vandrer langs kuleflaten fra et nedslagspunkt
    const ripples: { x: number; y: number; z: number; age: number; amp: number; r: number; g: number; b: number }[] = [];
    const spawnRipple = (amp: number, rgb: [number, number, number], focus = 0) => {
      // focus 0 = jevnt fordelt over kula, 1 = konsentrert mot fronten (mot betrakter)
      const u = focus > 0 ? (Math.random() - 0.5) * (1 - focus * 0.6) : Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      const zBias = focus * 0.6;
      const rx = s * Math.cos(phi);
      const rzRaw = s * Math.sin(phi);
      const rz = focus > 0 ? lerp(rzRaw, Math.abs(rzRaw), zBias) : rzRaw;
      ripples.push({ x: rx, y: u, z: rz, age: 0, amp, r: rgb[0], g: rgb[1], b: rgb[2] });
    };
    let lastBroadcastAmp = 0;
    let confirmFlashTimer = 0;
    let lastMode: LexiMode = mode;
    let prevMode: LexiMode = mode;
    let modeBlendStart = -100;
    const MODE_BLEND_DUR = 2.4; // sek — myk omforming mellom tilstander
    let lastEmotion: LexiEmotion = emotion;
    let prevEmotion: LexiEmotion = emotion;
    let emotionBlendStart = -100;
    const EMO_BLEND_DUR = 2.0;

    // FAKTER — små partikkel-koreografier som spilles av tilfeldig for å holde Lexi levende.
    // Alle i samme kalde sølv-stil; subtile (små krefter) så de ikke overstyrer modus.
    type Flourish = "wave" | "pinch" | "shimmer" | "spiral" | "breath" | "twist";
    const FLOURISH_TYPES: Flourish[] = ["wave", "pinch", "shimmer", "spiral", "breath", "twist"];
    let flourish: { type: Flourish; start: number; dur: number; axis: number; dir: number } | null = null;
    let nextFlourishAt = 3 + Math.random() * 4;
    const pickFlourish = () => {
      const types = FLOURISH_TYPES;
      flourish = {
        type: types[Math.floor(Math.random() * types.length)],
        start: t,
        dur: 2.2 + Math.random() * 1.8,
        axis: Math.random() * Math.PI * 2,
        dir: Math.random() < 0.5 ? -1 : 1,
      };
      nextFlourishAt = t + flourish.dur + 2.5 + Math.random() * 4;
    };

    const render = () => {
      t += 0.016;
      const cur = modeRef.current;
      if (cur !== lastMode) {
        prevMode = lastMode;
        modeBlendStart = t;
        if (cur === "confirmed") confirmFlashTimer = 80;
        lastMode = cur;
        // tilstandsskifte = stor dråpe i kuleflaten
        spawnRipple(0.95, EMOTION[emotionRef.current].halo, 0.5);
      }
      const blendK = Math.min(1, Math.max(0, (t - modeBlendStart) / MODE_BLEND_DUR));
      const blendE = ss(blendK);

      const curEmo = emotionRef.current;
      if (curEmo !== lastEmotion) {
        prevEmotion = lastEmotion;
        emotionBlendStart = t;
        lastEmotion = curEmo;
      }
      const eK = ss(Math.min(1, Math.max(0, (t - emotionBlendStart) / EMO_BLEND_DUR)));
      const eA = EMOTION[prevEmotion], eB = EMOTION[curEmo];
      const eArousal = lerp(eA.arousal, eB.arousal, eK);
      const eWarmth = lerp(eA.warmth, eB.warmth, eK);
      const eSpread = lerp(eA.spread, eB.spread, eK);
      const eFlash = lerp(eA.flashRate, eB.flashRate, eK);
      const eBreath = lerp(eA.breathHz, eA.breathHz === eB.breathHz ? eB.breathHz : eB.breathHz, eK);
      const ePalette: [number, number, number] = [
        lerp(eA.palette[0], eB.palette[0], eK),
        lerp(eA.palette[1], eB.palette[1], eK),
        lerp(eA.palette[2], eB.palette[2], eK),
      ];
      const eHaloRGB: [number, number, number] = [
        lerp(eA.halo[0], eB.halo[0], eK),
        lerp(eA.halo[1], eB.halo[1], eK),
        lerp(eA.halo[2], eB.halo[2], eK),
      ];
      const eBreathPulse = 1 + eArousal * 0.22 * Math.sin(t * eBreath);

      // velg ny fakter når det er tid (skip i de mest "kjernekoreograferte" modi for å unngå støy)
      const flourishMuted = cur === "executing" || cur === "revealing" || cur === "structuring";
      if (!flourish && t > nextFlourishAt) pickFlourish();
      if (flourish && t - flourish.start > flourish.dur) flourish = null;
      const flourishK = flourish ? Math.min(1, (t - flourish.start) / flourish.dur) : 0;
      const flourishEnv = flourish ? Math.sin(flourishK * Math.PI) : 0; // myk inn/ut: 0→1→0
      const flourishGain = flourishMuted ? 0.35 : 1.0;

      if (confirmFlashTimer > 0) confirmFlashTimer--;

      // trail (litt lengre for confirmed for "glinser mer") — adaptiv for tema
      const isLight = themeRef.current === "light";
      const trailAlpha = cur === "confirmed" ? 0.14 : 0.20;
      ctx.fillStyle = isLight
        ? `rgba(248,250,253,${trailAlpha})`
        : `rgba(10,14,26,${trailAlpha})`;
      ctx.fillRect(0, 0, size, size);

      // Tema-tilpassing av RGB-paletter: i lys modus darkner vi pastellene
      // (samme hue, mye lavere lyshet) så partikler/halo/linjer leser på hvit bg.
      // Bruker eksponentiell mørkning per kanal for å holde fargenyansen.
      const themeRGB = (rgb: [number, number, number]): [number, number, number] => {
        if (!isLight) return rgb;
        const k = 0.28; // 0..1 → hvor mye av pastell-kanalen som beholdes
        const floor = 12; // gulv så ingen kanal blir helt 0
        return [
          Math.max(floor, rgb[0] * k),
          Math.max(floor, rgb[1] * k),
          Math.max(floor, rgb[2] * k + 18), // litt blå-bias så det får et indigo-uttrykk
        ];
      };
      // Sentrum-fargen i kjernen er nær-hvit i mørk modus, dyp indigo i lys modus
      const themeCenterRGB: [number, number, number] = isLight ? [22, 28, 60] : [255, 253, 240];

      // utfører — pulserende skala på hele orbet
      const pulse = cur === "executing" ? (1 + 0.18 * Math.sin(t * 2.6)) : 1;
      const renderR = R * pulse;

      // halo — modus-basert intensitet ganget med emosjons-pust, farge blendet mot emosjon
      const haloIBase =
        cur === "executing" ? 1.0 + 0.4 * Math.sin(t * 2.6) :
        cur === "broadcasting" ? 0.6 + voiceEnv(t).amp * 0.7 :
        cur === "listening" ? 0.4 + voiceEnv(t).amp * 0.6 :
        cur === "confirmed" ? 0.95 :
        cur === "revealing" ? 0.75 : 0.4;
      const haloI = haloIBase * eBreathPulse;
      const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, renderR * 1.6);
      const haloModeRGB =
        cur === "listening" ? toneToRGB(voiceEnv(t).tone, voiceEnv(t).amp) :
        cur === "broadcasting" ? [134, 239, 172] as [number, number, number] :
        cur === "confirmed" ? [110, 231, 183] as [number, number, number] :
        cur === "executing" ? [253, 224, 138] as [number, number, number] :
        [186, 230, 253] as [number, number, number];
      // emosjonen overstyrer halo-fargen proporsjonalt med varmen
      const wHalo = eWarmth * 0.7;
      const haloRGBraw: [number, number, number] = [
        lerp(haloModeRGB[0], eHaloRGB[0], wHalo),
        lerp(haloModeRGB[1], eHaloRGB[1], wHalo),
        lerp(haloModeRGB[2], eHaloRGB[2], wHalo),
      ];
      const haloRGB = themeRGB(haloRGBraw);
      // I lys modus skrur vi opp halo-alfaen siden mørke farger på lys bg trenger mer "kropp"
      const haloAlphaScale = isLight ? 1.7 : 1.0;
      halo.addColorStop(0, `rgba(${haloRGB[0]|0},${haloRGB[1]|0},${haloRGB[2]|0},${0.10 * haloI * haloAlphaScale})`);
      halo.addColorStop(1, `rgba(${haloRGB[0]|0},${haloRGB[1]|0},${haloRGB[2]|0},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      // rotasjon — raskere ved søk/resonnering/orchestrating, og under «roter»-fasen i søk
      const rotBoost =
        cur === "searching" ? 0.020 :
        cur === "reasoning" ? 0.011 :
        cur === "orchestrating" ? 0.006 :
        cur === "exploring" ? 0.008 :
        cur === "executing" ? 0.012 : 0;
      rotY += 0.003 + rotBoost;
      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);

      // BROADCASTING — emit ringer på amplitude-toppene
      if (cur === "broadcasting") {
        const { amp } = voiceEnv(t);
        if (amp > 0.65 && lastBroadcastAmp <= 0.65) rings.push({ age: 0, amp });
        lastBroadcastAmp = amp;
      } else {
        lastBroadcastAmp = 0;
      }
      // EXECUTING — hum-ringer på pulsene
      if (cur === "executing") {
        if (Math.abs(Math.sin(t * 2.6)) > 0.98 && Math.random() < 0.5) rings.push({ age: 0, amp: 0.7 });
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        rings[i].age += 1;
        if (rings[i].age > 75) rings.splice(i, 1);
      }
      for (const r of rings) {
        const u = r.age / 75;
        const alpha = (1 - u) * 0.40 * r.amp;
        const radius = renderR * (0.5 + u * 1.1);
        const ringRGB =
          cur === "broadcasting" ? "134,239,172" :
          cur === "executing" ? "253,224,138" : "186,230,253";
        const ringRGBthemed = isLight
          ? (() => { const [r,g,b] = themeRGB(ringRGB.split(",").map(Number) as [number,number,number]); return `${r|0},${g|0},${b|0}`; })()
          : ringRGB;
        ctx.strokeStyle = `rgba(${ringRGBthemed},${alpha})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // OVERFLATE-BØLGER — vannringer fra dråpenedslag på kuleflaten
      // Spawner: ambient (sjelden), oftere ved høy arousal, på voice-topper, ved rev/conf-glimt
      {
        const ambientRate = 0.004 + eArousal * 0.018 + (cur === "manifold" ? 0.006 : 0);
        if (Math.random() < ambientRate) {
          spawnRipple(0.25 + Math.random() * 0.35, eHaloRGB);
        }
        if (cur === "listening") {
          const env = voiceEnv(t);
          if (env.amp > 0.72 && Math.random() < 0.18) {
            spawnRipple(0.45 + env.amp * 0.4, toneToRGB(env.tone, env.amp), 0.7);
          }
        }
        if (cur === "broadcasting") {
          if (lastBroadcastAmp > 0.65 && Math.random() < 0.35) {
            spawnRipple(0.55, [134, 239, 172], 0.4);
          }
        }
        if (cur === "revealing") {
          const ph = ((t % 9) / 9) * 4;
          const idx = Math.floor(ph);
          if (idx === 1 && Math.random() < 0.06) spawnRipple(0.7, [255, 250, 220], 0.2);
        }
        if (confirmFlashTimer > 60 && Math.random() < 0.25) {
          spawnRipple(0.65, [134, 239, 172], 0.3);
        }
      }
      // oppdater + tegn ringer (klippet til kuleomriss så de føles som overflate)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, renderR + 1, 0, Math.PI * 2);
      ctx.clip();
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.age += 0.014;
        if (rp.age >= 1) { ripples.splice(i, 1); continue; }
        // roter nedslagspunkt med kula
        const x1 = rp.x * cosY + rp.z * sinY;
        const z1 = -rp.x * sinY + rp.z * cosY;
        const px = cx + x1 * renderR;
        const py = cy + rp.y * renderR;
        const depth = (z1 + 1) / 2; // 0=bak, 1=front
        const grow = ss(rp.age);
        const radius = grow * renderR * (0.55 + rp.amp * 0.55);
        const fade = (1 - rp.age) * (1 - rp.age);
        const a = fade * 0.55 * rp.amp * (0.25 + depth * 0.75);
        if (a > 0.01) {
          const [rR, rG, rB] = themeRGB([rp.r, rp.g, rp.b]);
          ctx.strokeStyle = `rgba(${rR|0},${rG|0},${rB|0},${a})`;
          ctx.lineWidth = 0.7 + (1 - rp.age) * 1.1;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.stroke();
          // sekundær, svakere bølge bak hovedringen — gir vann-følelse
          if (rp.age > 0.15) {
            const r2 = grow * renderR * (0.55 + rp.amp * 0.55) * 0.65;
            ctx.strokeStyle = `rgba(${rR|0},${rG|0},${rB|0},${a * 0.45})`;
            ctx.lineWidth = 0.5;
            ctx.beginPath();
            ctx.arc(px, py, r2, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
      ctx.restore();

      // beregn alle partikkelposisjoner først (trenger projeksjon for konstellasjons-linjer)
      type Rendered = { x: number; y: number; depth: number; flash: number; pi: number };
      const rendered: Rendered[] = [];
      // mykere fjær — partiklene tar lengre tid på å nå målet, så vi får ekte omforming
      const stiffness =
        (cur === "structuring" || cur === "executing" || cur === "revealing") ? 0.028 :
        (cur === "exploring" || cur === "searching") ? 0.022 :
        (cur === "reasoning") ? 0.020 :
        0.018;
      const damping = 0.90;

      for (const p of particles) {
        let target;
        if (blendK < 1) {
          // omforming: blend mellom forrige og nåværende tilstand
          const tA = computeTarget(p, prevMode, t);
          const tB = computeTarget(p, cur, t);
          target = {
            x: lerp(tA.x, tB.x, blendE),
            y: lerp(tA.y, tB.y, blendE),
            z: lerp(tA.z, tB.z, blendE),
          };
        } else {
          target = computeTarget(p, cur, t);
        }
        p.vx += (target.x - p.x) * stiffness;
        p.vy += (target.y - p.y) * stiffness;
        p.vz += (target.z - p.z) * stiffness;
        // emosjons-spread: dyttes utover (positive verdier) eller innover (negative)
        if (eSpread !== 0) {
          const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
          if (r > 0.02) {
            const f = eSpread * 0.0035;
            p.vx += (p.x / r) * f;
            p.vy += (p.y / r) * f;
            p.vz += (p.z / r) * f;
          }
        }
        p.vx *= damping; p.vy *= damping; p.vz *= damping;
        p.x += p.vx; p.y += p.vy; p.z += p.vz;
        // mikro-jitter fra arousal — får orbet til å "skjelve" når den er opprørt
        if (eArousal > 0.05) {
          const j = eArousal * 0.0030;
          p.x += (Math.random() - 0.5) * j;
          p.y += (Math.random() - 0.5) * j;
        }

        // INDRE KJERNE — partiklene reagerer på en levende kraft i sentrum.
        // Svak radial puls (kjernen "puster" og dytter dem rytmisk inn/ut).
        // Når de er nær kjernen får de en tangentiell svingning (orbital lek).
        // Veldig nær kjernen får de en mild repulsjon — kjernen er ikke et svart hull.
        {
          const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
          if (r > 0.001) {
            const ux = p.x / r, uy = p.y / r, uz = p.z / r;
            // pust-bølge fra kjernen — synkronisert med halo-pust, drevet av arousal
            const corePulse = Math.sin(t * eBreath + p.seed * 6) * (0.0006 + eArousal * 0.0014);
            p.vx += ux * corePulse;
            p.vy += uy * corePulse;
            p.vz += uz * corePulse;
            // tangentiell virvel når nær kjernen — partiklene "danser" rundt
            if (r < 0.35) {
              const swirl = (0.35 - r) * 0.012 * (0.4 + eArousal * 0.8);
              // tangent i xy-planet (z-aksen som spinn-akse)
              p.vx += -uy * swirl;
              p.vy +=  ux * swirl;
            }
            // myk repulsjon ved svært nær avstand — hindrer kollaps
            if (r < 0.10) {
              const push = (0.10 - r) * 0.04;
              p.vx += ux * push;
              p.vy += uy * push;
              p.vz += uz * push;
            }
          }
        }

        // FAKTER — small ambient choreographies layered on top of mode
        if (flourish && flourishEnv > 0.01) {
          const env = flourishEnv * flourishGain;
          const fT = t - flourish.start;
          switch (flourish.type) {
            case "wave": {
              // sinusbølge som vandrer langs en akse — partikler dyttes på tvers
              const ax = Math.cos(flourish.axis), ay = Math.sin(flourish.axis);
              const along = p.x * ax + p.y * ay;
              const phase = along * 5 - fT * 4;
              const w = Math.sin(phase);
              p.vz += w * 0.0035 * env;
              break;
            }
            case "pinch": {
              // mild klemme langs en akse — partikler beveges mot perpendikulær akse
              const ax = Math.cos(flourish.axis), ay = Math.sin(flourish.axis);
              const proj = p.x * ax + p.y * ay;
              p.vx -= ax * proj * 0.0040 * env;
              p.vy -= ay * proj * 0.0040 * env;
              break;
            }
            case "shimmer": {
              // bånd av lys vandrer over orbet — bare flash, ingen kraft
              const ax = Math.cos(flourish.axis), ay = Math.sin(flourish.axis);
              const proj = p.x * ax + p.y * ay;
              const bandPos = (flourishK - 0.5) * 2.4 * flourish.dir;
              const dist = Math.abs(proj - bandPos);
              if (dist < 0.18) {
                const k = 1 - dist / 0.18;
                p.flash = Math.max(p.flash, k * 0.55 * env);
              }
              break;
            }
            case "spiral": {
              // tangentiell virvel i én halvkule — partikler i den halvdelen "snurrer"
              const side = flourish.dir;
              if (p.y * side > -0.1) {
                const r2 = Math.sqrt(p.x * p.x + p.z * p.z);
                if (r2 > 0.02) {
                  const tx = -p.z / r2, tz = p.x / r2;
                  const k = (p.y * side + 0.1) / 1.1;
                  p.vx += tx * 0.0030 * env * k;
                  p.vz += tz * 0.0030 * env * k;
                }
              }
              break;
            }
            case "breath": {
              // hel-orbet ekspanderer/kontrakterer mykt — én full syklus over varigheten
              const r2 = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
              if (r2 > 0.02) {
                const breath = Math.sin(flourishK * Math.PI * 2);
                const f = breath * 0.0035 * env;
                p.vx += (p.x / r2) * f;
                p.vy += (p.y / r2) * f;
                p.vz += (p.z / r2) * f;
              }
              break;
            }
            case "twist": {
              // hele orbet vrir seg om en akse — sterkere på "ekvator", svakere ved polene
              const r2 = Math.sqrt(p.x * p.x + p.z * p.z);
              if (r2 > 0.02) {
                const tx = -p.z / r2, tz = p.x / r2;
                const eqWeight = 1 - Math.abs(p.y); // sterkere ved ekvator
                p.vx += tx * 0.0028 * env * flourish.dir * eqWeight;
                p.vz += tz * 0.0028 * env * flourish.dir * eqWeight;
              }
              break;
            }
          }
        }

        if (p.flash > 0) p.flash *= cur === "confirmed" ? 0.96 : 0.93;
        if (cur === "exploring" && Math.random() < 0.006) p.flash = 1;
        // emosjons-sparkles (joyful/celebratory glitrer mer)
        if (eFlash > 0 && Math.random() < eFlash) p.flash = Math.max(p.flash, 0.55);
        if (cur === "revealing") {
          const ph = ((t % 9) / 9) * 4;
          const idx = Math.floor(ph);
          if (idx === 1 && Math.random() < 0.04) p.flash = 1; // utbrudd
          if (idx === 2 && ICO_PARTICLE_FOR_VERTEX.indexOf(p.i) >= 0 && Math.random() < 0.10) p.flash = 1;
        }
        if (confirmFlashTimer > 0 && Math.random() < 0.06) p.flash = 1;
        if (cur === "confirmed" && Math.random() < 0.012) p.flash = 0.7; // glinser mer

        const x1 = p.x * cosY + p.z * sinY;
        const z1 = -p.x * sinY + p.z * cosY;
        const px = cx + x1 * renderR;
        const py = cy + p.y * renderR;
        const depth = (z1 + 1) / 2;
        rendered.push({ x: px, y: py, depth, flash: p.flash, pi: p.i });
      }

      // KONSTELLASJON for revealing (fase 1/2): tegn linjer mellom toppunkt-partikler
      if (cur === "revealing") {
        const ph = ((t % 9) / 9) * 4;
        const idx = Math.floor(ph);
        const k = ph - idx;
        let lineAlpha = 0;
        if (idx === 1) lineAlpha = ss(k) * 0.6;
        else if (idx === 2) lineAlpha = 0.6;
        else if (idx === 3) lineAlpha = (1 - ss(k)) * 0.6;
        if (lineAlpha > 0.01) {
          const vertexPos: { x: number; y: number; depth: number }[] = [];
          for (let v = 0; v < 12; v++) {
            const r = rendered.find(r => r.pi === ICO_PARTICLE_FOR_VERTEX[v]);
            if (r) vertexPos.push({ x: r.x, y: r.y, depth: r.depth });
          }
          for (const [a, b] of ICO_EDGES) {
            const A = vertexPos[a], B = vertexPos[b];
            if (!A || !B) continue;
            const avgDepth = (A.depth + B.depth) / 2;
            const al = lineAlpha * (0.30 + avgDepth * 0.70);
            const [lR, lG, lB] = themeRGB([186, 230, 253]);
            ctx.strokeStyle = `rgba(${lR|0},${lG|0},${lB|0},${al})`;
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(A.x, A.y);
            ctx.lineTo(B.x, B.y);
            ctx.stroke();
          }
        }
      }

      rendered.sort((a, b) => a.depth - b.depth);

      // partikkelfarger — modus-basis blendet med emosjons-palett (varmen styrer mengden)
      const modeRGB: [number, number, number] =
        cur === "listening" ? toneToRGB(voiceEnv(t).tone, voiceEnv(t).amp) :
        cur === "broadcasting" ? [200, 245, 220] :
        cur === "confirmed" ? [180, 235, 220] :
        cur === "executing" ? [253, 240, 200] :
        cur === "structuring" ? [220, 220, 240] :
        [230, 240, 250];
      const wPart = eWarmth * 0.55;
      const baseRGBraw: [number, number, number] = [
        lerp(modeRGB[0], ePalette[0], wPart),
        lerp(modeRGB[1], ePalette[1], wPart),
        lerp(modeRGB[2], ePalette[2], wPart),
      ];
      const baseRGB = themeRGB(baseRGBraw);
      // Flash er hvit i mørk modus, dyp amber/indigo i lys modus så glimtene leser på hvit bg
      const flashRGB = isLight ? [60, 45, 110] : [255, 255, 255];
      const partAlphaBoost = isLight ? 1.25 : 1.0;

      for (const r of rendered) {
        const a = (0.30 + r.depth * 0.65) * partAlphaBoost;
        const rad = 0.4 + r.depth * 1.0;
        const tint = baseRGB;
        if (r.flash > 0.05) {
          ctx.fillStyle = `rgba(${flashRGB[0]},${flashRGB[1]},${flashRGB[2]},${0.85 * r.flash + a * 0.25})`;
          ctx.beginPath();
          ctx.arc(r.x, r.y, rad + r.flash * 1.3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(${tint[0]|0},${tint[1]|0},${tint[2]|0},${a})`;
          ctx.beginPath();
          ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // INDRE KJERNE — alltid synlig, modus styrer styrken, emosjon styrer farge + pust
      {
        const coreModeAmp =
          cur === "executing" ? 0.95 :
          cur === "confirmed" ? 0.70 :
          cur === "broadcasting" ? 0.55 + voiceEnv(t).amp * 0.30 :
          cur === "listening" ? 0.30 + voiceEnv(t).amp * 0.30 :
          cur === "revealing" ? 0.55 :
          cur === "orchestrating" ? 0.45 :
          cur === "manifold" ? 0.32 :
          0.38;
        // pust 0..1 → 0.55..1.10 — kjernen ekspanderer på inhal
        const breathK = (Math.sin(t * eBreath) + 1) / 2;
        const coreScale = 0.55 + breathK * 0.55 + eArousal * 0.10;
        const coreI = coreModeAmp * (0.85 + 0.30 * Math.sin(t * eBreath * 1.3));
        const coreR = renderR * 0.22 * coreScale;
        // varm hvit/dyp indigo innerst, emosjons-halo utover (tema-tilpasset)
        const haloThemed = themeRGB(eHaloRGB);
        const cR = haloThemed[0] | 0, cG = haloThemed[1] | 0, cB = haloThemed[2] | 0;
        const ctR = themeCenterRGB[0], ctG = themeCenterRGB[1], ctB = themeCenterRGB[2];
        const coreAlphaBoost = isLight ? 1.4 : 1.0;
        const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
        core.addColorStop(0,    `rgba(${ctR},${ctG},${ctB},${0.55 * coreI * coreAlphaBoost})`);
        core.addColorStop(0.30, `rgba(${cR},${cG},${cB},${0.40 * coreI * coreAlphaBoost})`);
        core.addColorStop(0.65, `rgba(${cR},${cG},${cB},${0.15 * coreI * coreAlphaBoost})`);
        core.addColorStop(1,    `rgba(${cR},${cG},${cB},0)`);
        ctx.fillStyle = core;
        ctx.fillRect(0, 0, size, size);
        // tett lyspunkt i midten — hvitt på mørk bg, dyp navy på lys bg
        const pinR = isLight ? 18 : 255, pinG = isLight ? 24 : 255, pinB = isLight ? 56 : 255;
        const pin = ctx.createRadialGradient(cx, cy, 0, cx, cy, renderR * 0.05);
        pin.addColorStop(0, `rgba(${pinR},${pinG},${pinB},${0.85 * coreI})`);
        pin.addColorStop(1, `rgba(${pinR},${pinG},${pinB},0)`);
        ctx.fillStyle = pin;
        ctx.fillRect(0, 0, size, size);
      }

      // REVEALING — bright burst i fase 1 (eller dyp burst i lys modus)
      if (cur === "revealing") {
        const ph = ((t % 9) / 9) * 4;
        const idx = Math.floor(ph);
        const k = ph - idx;
        if (idx === 1) {
          const burst = (1 - k) * 0.9;
          const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, renderR * 1.2);
          if (isLight) {
            core.addColorStop(0, `rgba(30,40,90,${burst * 0.55})`);
            core.addColorStop(0.4, `rgba(50,70,140,${burst * 0.20})`);
            core.addColorStop(1, "rgba(80,110,180,0)");
          } else {
            core.addColorStop(0, `rgba(255,255,255,${burst * 0.45})`);
            core.addColorStop(0.4, `rgba(220,235,255,${burst * 0.15})`);
            core.addColorStop(1, "rgba(186,230,253,0)");
          }
          ctx.fillStyle = core;
          ctx.fillRect(0, 0, size, size);
        }
      }

      raf = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return <canvas ref={canvasRef} style={{ width: size, height: size }} />;
}
