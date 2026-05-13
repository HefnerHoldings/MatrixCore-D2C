import { useRef, useEffect } from "react";
import { STATE_CFG, hexToHsl, hslToHex, lerpHsl } from "./OrbWidget-types";
import type { OrbStateAnim } from "./OrbWidget-types";

// Lexi-orb: én organisme bygget av tusenvis av små hvite mikro-prikker
// fordelt i et 3D-volum, som danner en sfærisk sværm. Stilen er
// monokrom hvit; state-fargen vises kun som subtil vignett bak og
// som kjerne-glød — partiklene selv er alltid lyse, så orben føles
// som "lysstøv i et kuleformet rom".

interface SwarmDot {
  // Sfæriske koordinater. r ∈ [0.55, 1.0] gir en hul sfærisk skall
  // (med litt volum) i stedet for en helt fylt kule, akkurat som
  // Lexi-bildet viser.
  r: number;
  theta: number;
  phi: number;
  // Per-partikkel flicker.
  phase: number;
  // Mikrostørrelse — de fleste 0.4–1.1 px-skala.
  size: number;
  // ~3 % er sterke highlights med liten glow.
  bright: boolean;
}

export interface OrbPulseRef {
  id: string;
  ts: number;
  color: string;
  severity: number;
}

export function OrbCanvas({
  state,
  size,
  style,
  title,
  "data-testid": dataTestId,
  dragDeltaRef,
  audioLevelRef,
  idleColors,
  haloIntensityRef,
  haloSeverityRef,
  pulseQueueRef,
  tempoBpmRef,
  personaTintRef,
  welcomeBackRef,
  initialsRef,
  isHoveringRef,
  transientHaloRef,
  ringInPulseRef,
}: {
  state: OrbStateAnim;
  size: number;
  style?: React.CSSProperties;
  title?: string;
  "data-testid"?: string;
  dragDeltaRef?: React.MutableRefObject<{ x: number; y: number }>;
  audioLevelRef?: React.MutableRefObject<number>;
  idleColors?: string[];
  // Eksterne overrides for halo. `haloIntensityRef` (0–1) overstyrer
  // STATE_CFG-basisverdien om satt > 0; gir OrbWidget-laget mulighet
  // til å vise periferi-syn uavhengig av tilstanden (f.eks. "stille
  // varsel"). `haloSeverityRef` (0–1) tilfører ekstra puls-amplitude
  // for kritiske hendelser. Default-verdier (0) holder dagens look ved
  // første mount — refs er valgfrie og bakoverkompatible.
  haloIntensityRef?: React.MutableRefObject<number>;
  haloSeverityRef?: React.MutableRefObject<number>;
  // Task #2183 — Telemetri- og persona-refs.
  // `pulseQueueRef` leveres av useOrbTelemetry og inneholder kø av
  // event-pulser (gull/burgunder/blå ringer). Vi tegner ringer for de
  // pulsene som er < 1500 ms gamle, slik at canvas slipper å holde
  // egen state. `tempoBpmRef` (60 = base) modulerer rotasjonshastighet.
  // `personaTintRef` overstyrer `idleColors` i idle/dreaming og lar
  // tinten skifte uten re-mount. `welcomeBackRef` (timestamp) trigger
  // én bølge når satt < 4000 ms siden. `initialsRef` + `isHoveringRef`
  // tegner brukerens initialer som mykt fade i kjernen ved hover.
  pulseQueueRef?: React.MutableRefObject<OrbPulseRef[]>;
  tempoBpmRef?: React.MutableRefObject<number>;
  personaTintRef?: React.MutableRefObject<string[]>;
  welcomeBackRef?: React.MutableRefObject<number>;
  initialsRef?: React.MutableRefObject<string>;
  isHoveringRef?: React.MutableRefObject<boolean>;
  // Task #2183 — Per-event tids-scoped overrides fra `useOrbEventVisuals`.
  // `transientHaloRef` overstyrer halo-FARGE og legger til intensity-boost
  // mens `Date.now() < until`. Brukes for order.failed (3 s burgunder),
  // notification.new (~1.2 s i severity-farge) og fraud.flagged.
  // `ringInPulseRef` trigger en innover-fallende ring-in (~800 ms) for
  // sms.delivered, gjenbrukbar logikk fra STATE_CFG.ringIn.
  transientHaloRef?: React.MutableRefObject<{ color: string; intensityBoost: number; until: number } | null>;
  ringInPulseRef?: React.MutableRefObject<{ color: string; until: number } | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const animRef = useRef<number>(0);
  const idleColorsRef = useRef<string[] | undefined>(idleColors);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { idleColorsRef.current = idleColors; }, [idleColors]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = size;

    // FORBEDRING 1 — Retina/DPR-skarphet.
    // Tidligere ble canvas tegnet på `size×size` device-pixels, så på retina-skjermer
    // (DPR ≥ 2) ble svermen blurry. Vi skalerer backing store til DPR (kappet på 2
    // for å unngå render-kost-eksplosjon på 3×-skjermer) og lar CSS holde visuell
    // størrelse. ctx.scale(DPR, DPR) gjør at all eksisterende tegnekode fortsatt
    // bruker logiske piksler — ingen andre koordinater må endres.
    const DPR = Math.min(
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      2,
    );
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(W * DPR);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${W}px`;
    ctx.scale(DPR, DPR);

    const cx = W / 2;
    const cy = W / 2;
    const BASE_R = W * 0.40;
    const PI2 = Math.PI * 2;
    const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

    // Veldig tett pakket sværm — målet er en synlig sky av lyspunkter.
    const COUNT = Math.min(3500, Math.max(1500, Math.round(W * 28)));
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));

    const dots: SwarmDot[] = Array.from({ length: COUNT }, (_, i) => {
      // Hul-volum: bias til ytre 70 % så vi får sfærisk skall med litt
      // dybde, ikke en fylt ball.
      const u = Math.random();
      const r = 0.58 + Math.pow(u, 0.45) * 0.42;
      const phi = GOLDEN * i + Math.random() * 0.5;
      const cosTheta = 1 - 2 * Math.random();
      const theta = Math.acos(cosTheta);
      return {
        r,
        theta,
        phi,
        phase: Math.random() * PI2,
        // Litt større basis-spredning for variasjon: bittesmå støvkorn
        // blandet med tydeligere "stjerner" så svermen får tekstur.
        size: 0.45 + Math.random() * 0.95,
        // Flere highlights (~7%) så svermen har synlige lyspunkter
        // som blinker på tvers — det er disse som driver «levende»-følelsen.
        bright: Math.random() > 0.93,
      };
    });

    const currentHsl: [number, number, number][] = STATE_CFG.idle.colors.map(c => hexToHsl(c));
    let currentGlowAlpha = STATE_CFG.idle.glowAlpha;
    let currentSpreadMult = STATE_CFG.idle.spreadMult;
    let currentSpeedMult = STATE_CFG.idle.speedMult;
    let currentSwirlDir = STATE_CFG.idle.swirlDir;
    let currentHaloIntensity = STATE_CFG.idle.haloIntensity;
    let currentHaloPulseHz = STATE_CFG.idle.haloPulseHz;

    let smoothDragX = 0;
    let smoothDragY = 0;
    // Task #2183 — Smooth fade for initials-overlay ved hover.
    let initialsAlpha = 0;

    // Cursor-magnetisme — orben «snur seg mot deg» når musepekeren er nær.
    // Vi tracker rå offset fra orb-senter og smoother i draw-loopen så
    // bevegelsen blir myk istedet for sprety. Maks lean = ~8 px slik at
    // svermen tydelig hint mot cursor uten å bryte sfærisk silhuett.
    let cursorTargetX = 0;
    let cursorTargetY = 0;
    let cursorLeanX = 0;
    let cursorLeanY = 0;
    const MAGNET_RADIUS = 200; // px — innenfor denne avstanden begynner orben å reagere
    const MAGNET_MAX_LEAN = 8; // px — maks horisontal/vertikal partikkel-shift
    const onPointerMove = (e: PointerEvent) => {
      if (disposed) return;
      const rect = canvas.getBoundingClientRect();
      const cxScreen = rect.left + rect.width / 2;
      const cyScreen = rect.top + rect.height / 2;
      const dx = e.clientX - cxScreen;
      const dy = e.clientY - cyScreen;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > MAGNET_RADIUS) {
        cursorTargetX = 0;
        cursorTargetY = 0;
        return;
      }
      // Falloff: full styrke på avstand 0, null på MAGNET_RADIUS.
      // Kvadratisk falloff føles mer naturlig enn lineær.
      const strength = (1 - dist / MAGNET_RADIUS) ** 2;
      // Normaliser retning og skaler med styrke + max lean.
      const nx = dist > 0.001 ? dx / dist : 0;
      const ny = dist > 0.001 ? dy / dist : 0;
      cursorTargetX = nx * strength * MAGNET_MAX_LEAN;
      cursorTargetY = ny * strength * MAGNET_MAX_LEAN;
    };

    let t = 0;
    let yaw = 0;

    type Projected = {
      x: number; y: number; z: number;
      size: number; phase: number; bright: boolean;
      depth01: number;
      wave: number;
    };
    const projected: Projected[] = Array.from({ length: COUNT }, () => ({
      x: 0, y: 0, z: 0, size: 0, phase: 0, bright: false, depth01: 0, wave: 0,
    }));
    const order: number[] = Array.from({ length: COUNT }, (_, i) => i);

    // FORBEDRING 2 — Insertion sort som utnytter frame-koherens.
    // Forrige versjon brukte Array.prototype.sort() (TimSort, O(n log n)) på opptil
    // 3500 prikker hver eneste frame — selv om rekkefølgen kun endres marginalt
    // mellom frames pga svært liten yaw-økning per tick. Insertion sort på et
    // nesten-sortert array er O(n) i praksis, så dette kutter sortering-kost
    // betraktelig på maks-størrelse uten å endre tegne-rekkefølgen.
    const sortByZ = () => {
      for (let i = 1; i < order.length; i++) {
        const v = order[i];
        const z = projected[v].z;
        let j = i - 1;
        while (j >= 0 && projected[order[j]].z > z) {
          order[j + 1] = order[j];
          j--;
        }
        order[j + 1] = v;
      }
    };

    // FORBEDRING 3 — prefers-reduced-motion.
    // For brukere som har skrudd på «redusert bevegelse» i OS-en (vestibulære plager
    // o.l.) tegner vi ETT enkelt frame med default-state og hopper over rAF-loopen.
    // Orben blir et statisk symbol i stedet for et roterende element.
    const reduceMotion = typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // FORBEDRING 4 — Pauser når orben er off-screen.
    // rAF lever for hele tab-en, så vi kjører ekstra render-arbeid også når orben
    // f.eks. er bak en lukket modal eller scrollet ut av viewport. IO gir oss
    // gratis pause/resume basert på faktisk synlighet.
    //
    // `disposed`-flag: IO-callback kan trigge etter at React har kjørt cleanup
    // (rask unmount, StrictMode dobbel-mount, eller size-endring som rebooter
    // effect-en). Uten flaggen ville en sen IO-callback kunne starte en ny
    // rAF-loop på et avhengighets-snapshot som ikke lenger er gyldig — en ekte
    // ghost-loop-lekkasje. Flagget guarder også selve draw så vi ikke
    // re-scheduler etter cleanup.
    let visible = true;
    let disposed = false;
    const io = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          if (disposed) return;
          const wasVisible = visible;
          visible = entries[0]?.isIntersecting ?? true;
          // Resume bare hvis vi gikk fra usynlig → synlig OG ikke i reduce-motion.
          // cancelAnimationFrame før ny scheduling forhindrer dobbel-loop hvis
          // draw allerede har en pending frame (defense in depth).
          if (!wasVisible && visible && !reduceMotion) {
            cancelAnimationFrame(animRef.current);
            animRef.current = requestAnimationFrame(draw);
          }
        }, { threshold: 0 })
      : null;
    io?.observe(canvas);

    // Cursor-magnetisme: registrer global pointermove. Vi bruker passive
    // listener for null perf-impact, og guarder mot disposed for trygg
    // unmount. Bevegelsen styres helt fra refs så vi unngår re-renders.
    if (!reduceMotion && typeof window !== "undefined") {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
    }

    const draw = () => {
      if (disposed) return;
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      // Persona-tint (fra useOrbPersona) overstyrer hub-tint i idle/dreaming.
      // Faller tilbake til `idleColors`-prop, og deretter STATE_CFG.
      const personaTint = personaTintRef?.current;
      const tintCandidate = personaTint && personaTint.length > 0
        ? personaTint
        : (idleColorsRef.current && idleColorsRef.current.length > 0
          ? idleColorsRef.current
          : null);
      const tinted = (stateRef.current === "idle" || stateRef.current === "dreaming") && tintCandidate;
      const activeColors = tinted ? tintCandidate! : s.colors;
      const lerpSpeed = 0.04;
      for (let i = 0; i < 4; i++) {
        const targetHsl = hexToHsl(activeColors[i % activeColors.length]);
        currentHsl[i] = lerpHsl(currentHsl[i], targetHsl, lerpSpeed);
      }
      currentGlowAlpha += (s.glowAlpha - currentGlowAlpha) * lerpSpeed;
      currentSpreadMult += (s.spreadMult - currentSpreadMult) * lerpSpeed;
      currentSpeedMult += (s.speedMult - currentSpeedMult) * lerpSpeed;
      currentSwirlDir += (s.swirlDir - currentSwirlDir) * lerpSpeed;

      // Halo-mål: tar utgangspunkt i tilstand, men `haloIntensityRef` (om
      // satt > 0) overstyrer slik at OrbWidget kan signalisere
      // periferi-varsel uavhengig av animasjonstilstand. `haloSeverityRef`
      // legger på ekstra intensitet for kritiske hendelser.
      const overrideIntensity = haloIntensityRef?.current ?? 0;
      const severity = Math.max(0, Math.min(1, haloSeverityRef?.current ?? 0));
      // Task #2183 — Per-event transient halo (order.failed/notification.new/
      // fraud.flagged) tids-scoped via `transientHaloRef`. Mens den er aktiv
      // overstyrer den halo-fargen og legger til intensity-boost.
      const transient = transientHaloRef?.current ?? null;
      const transientActive = !!transient && Date.now() < transient.until;
      const transientBoost = transientActive ? transient!.intensityBoost : 0;
      const targetHaloIntensity = Math.min(1, Math.max(
        overrideIntensity > 0 ? overrideIntensity : s.haloIntensity,
        severity * 0.9,
      ) + transientBoost);
      const targetHaloPulseHz = severity > 0 || transientActive
        ? Math.max(s.haloPulseHz, 0.012 + Math.max(severity, transientBoost) * 0.030)
        : s.haloPulseHz;
      currentHaloIntensity += (targetHaloIntensity - currentHaloIntensity) * lerpSpeed;
      currentHaloPulseHz += (targetHaloPulseHz - currentHaloPulseHz) * lerpSpeed;

      const col0 = hslToHex(...currentHsl[0]);
      // Halo-fargen er normalt state-tinten (col0). Hvis transient er aktiv
      // bytter vi til event-fargen så f.eks. burgunder for order.failed eller
      // gult for notification.new tar over hele halo-strålen.
      const haloCol = transientActive ? transient!.color : col0;

      // Partikkel-farge: hub-fargen beholdt med kraftig mettning og høy luminans.
      // Tidligere wash-out (S cap 0.6, L floor 0.86) ga nesten-hvit sverm. Nå:
      // S floor 0.55, L floor 0.72 — fargen kommer tydelig fram mens partiklene
      // fortsatt leser klart på mørk dybde-kjerne.
      // Hue tvinges 4° mot blå (sub-cyan) for å motvirke at semi-
      // transparente partikler stables additivt mot grønn på små canvas.
      // S clamp 0.35-0.55 gir tydelig blå-tint uten neon-effekt; L 0.78
      // holder partiklene luminøse så de leser klart på svart kjerne.
      const particleHsl: [number, number, number] = [
        Math.min(360, currentHsl[0][0] + 4),
        Math.max(0.35, Math.min(0.55, currentHsl[0][1])),
        Math.max(0.78, Math.min(0.85, currentHsl[0][2])),
      ];
      const particleCol = hslToHex(...particleHsl);

      const audioLvl = audioLevelRef?.current ?? 0;
      const breathe = 1 + audioLvl * 0.12 + Math.sin(t * 0.022) * 0.010;
      const ringR = BASE_R * currentSpreadMult * breathe;
      // Lexi-bevegelsen er ROLIG — saktere spinn enn forrige versjoner.
      // Tempo-ref (60 = base) modulerer hastighet — clampet til [0.6x, 2.4x]
      // så orben aldri stopper helt eller spinner ukomfortabelt fort.
      const tempoBpm = tempoBpmRef?.current ?? 60;
      const tempoMult = Math.max(0.6, Math.min(2.4, tempoBpm / 60));
      const speedM = currentSpeedMult * 0.55 * tempoMult;

      const rawDX = dragDeltaRef?.current.x ?? 0;
      const rawDY = dragDeltaRef?.current.y ?? 0;
      smoothDragX += (rawDX - smoothDragX) * 0.12;
      smoothDragY += (rawDY - smoothDragY) * 0.12;

      // Smooth cursor-lean toward target — myk fjær gir naturlig «snur seg»-følelse.
      cursorLeanX += (cursorTargetX - cursorLeanX) * 0.08;
      cursorLeanY += (cursorTargetY - cursorLeanY) * 0.08;

      // Offset-budsjett: drag + lean*1.6 (worst-case leanScale) må aldri
      // dytte ytterste partikkel forbi canvas-kanten. Vi beregner ledig
      // rom basert på faktisk ringR + ring-envelope (1.10) + dot-buffer,
      // og skalerer drag + lean proporsjonalt ned hvis summen er for stor.
      // Resultat: ingen hard clipping, men drag-følelsen bevares opp til
      // budsjettet er tomt.
      const offsetBudget = Math.max(0, W * 0.5 - ringR * 1.10 - 4);
      const totalOffsetX = Math.abs(smoothDragX) + Math.abs(cursorLeanX) * 1.6;
      const totalOffsetY = Math.abs(smoothDragY) + Math.abs(cursorLeanY) * 1.6;
      const offScaleX = totalOffsetX > offsetBudget && totalOffsetX > 0.001
        ? offsetBudget / totalOffsetX : 1;
      const offScaleY = totalOffsetY > offsetBudget && totalOffsetY > 0.001
        ? offsetBudget / totalOffsetY : 1;
      const effDragX = smoothDragX * offScaleX;
      const effDragY = smoothDragY * offScaleY;
      const effLeanX = cursorLeanX * offScaleX;
      const effLeanY = cursorLeanY * offScaleY;

      yaw += 0.0022 * speedM * currentSwirlDir;
      const tiltX = Math.sin(t * 0.0020) * 0.16;
      const cosTilt = Math.cos(tiltX);
      const sinTilt = Math.sin(tiltX);

      // Mørk kuleformet vignett bak svermen — gir Lexi sin
      // karakteristiske "rom"-følelse. State-farge tinter vignetten.
      const vignR = ringR * 1.25;
      const vignG = ctx.createRadialGradient(cx, cy, ringR * 0.25, cx, cy, vignR);
      vignG.addColorStop(0, col0 + hex2(currentGlowAlpha * 35));
      vignG.addColorStop(0.55, col0 + hex2(currentGlowAlpha * 16));
      vignG.addColorStop(0.92, col0 + hex2(currentGlowAlpha * 5));
      vignG.addColorStop(1, col0 + "00");
      ctx.fillStyle = vignG;
      ctx.beginPath();
      ctx.arc(cx, cy, vignR, 0, PI2);
      ctx.fill();

      // Svart dybde-kjerne — gir orben en bunnløs indre brønn-følelse.
      // Tegnes BAK partiklene; front-vendte partikler blokkerer naturlig,
      // mens bak-vendte (alpha ~0.18) lar svartheten skinne gjennom.
      // Skaper kontrast mellom luminøse petrol-prikker og kosmisk dyp.
      const depthR = ringR * 0.62;
      const depthG = ctx.createRadialGradient(cx, cy, 0, cx, cy, depthR);
      depthG.addColorStop(0, "#000000f2");
      depthG.addColorStop(0.45, "#000000bb");
      depthG.addColorStop(0.78, "#00000055");
      depthG.addColorStop(1, "#00000000");
      ctx.fillStyle = depthG;
      ctx.beginPath();
      ctx.arc(cx, cy, depthR, 0, PI2);
      ctx.fill();

      // Halo-ring — tynn ekstern ring akkurat utenfor sværmen som gir
      // periferi-syn. I idle står den nær usynlig (haloIntensity ~0.10);
      // ved alert/severity pulser den taktfast (haloPulseHz). Pulsen
      // modulerer alpha og litt bredde for taktfast øye-fang. Tegnes
      // som radiell gradient så ringen toner mykt ut mot bakgrunnen.
      if (currentHaloIntensity > 0.01) {
        const pulse = currentHaloPulseHz > 0
          ? 0.5 + 0.5 * Math.sin(t * currentHaloPulseHz * PI2)
          : 1;
        const haloAlpha = currentHaloIntensity * (0.55 + 0.45 * pulse);
        // Ytre myk glød — fyller hele canvas-rammen for periferi-syn uten å bli klippet.
        // Maks radius fra senter er W/2; vi bruker W*0.48 så vi har en piksel margin.
        const outerR = Math.min(ringR * 1.22, W * 0.48);
        const outerInner = ringR * 1.02;
        const outerG = ctx.createRadialGradient(cx, cy, outerInner, cx, cy, outerR);
        outerG.addColorStop(0, haloCol + hex2(haloAlpha * 90));
        outerG.addColorStop(0.45, haloCol + hex2(haloAlpha * 160));
        outerG.addColorStop(0.80, haloCol + hex2(haloAlpha * 60));
        outerG.addColorStop(1, haloCol + "00");
        ctx.save();
        ctx.fillStyle = outerG;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, PI2);
        ctx.fill();
        // Tynn skarp ring rett utenfor sværmen — gir orben en tydelig kontur.
        // Kappes til canvas-rammen så den ikke klippes på små størrelser
        // i states med høy spread (thinking 1.28 / speaking 1.30 + breathe).
        const lineW = Math.max(0.9, W * 0.017);
        const ringRad = Math.min(ringR * 1.10, W * 0.5 - lineW * 0.5 - 0.5);
        const ringAlpha = haloAlpha * (0.6 + 0.4 * pulse);
        ctx.beginPath();
        ctx.arc(cx, cy, ringRad, 0, PI2);
        ctx.strokeStyle = haloCol + hex2(Math.min(1, ringAlpha) * 220);
        ctx.lineWidth = lineW;
        ctx.stroke();
        ctx.restore();
      }

      // Levende form-morfing — svært lavfrekvent squash/stretch på X/Y
      // gir hele svermen en organisk «pust» mellom oval og sirkel.
      // Holdes på ±4.5 %; max envelope (morph * liveR) blir ~1.093,
      // godt innenfor halo-konturen ved ringR*1.10.
      const morphX = 1 + Math.sin(t * 0.0029) * 0.030;
      const morphY = 1 + Math.cos(t * 0.0035 + 1.3) * 0.030;

      // Bølgefront som vandrer rundt overflaten — gir følelsen av at noe
      // forsøker å forme seg. Hastighet skalerer med state (lytter/tenker/
      // snakker = raskere bølge) og audio-nivå, så orben føles mer aktiv
      // når den jobber. Idle: ~0.006/t (rolig). Peak: ~0.022/t (energisk).
      const waveSpeed = 0.006 * (0.7 + currentSpeedMult * 0.6 + audioLvl * 1.2);
      const waveAngle = (t * waveSpeed) % PI2;
      const waveCos = Math.cos(waveAngle);
      const waveSin = Math.sin(waveAngle);

      // Konstellasjons-buffer — vi samler indekser av front-vendte
      // highlights mens vi projiserer, og kobler nære par etter rendering.
      // Cap på 80 så vi aldri sprenger O(n²)-budsjettet selv ved mange brights.
      const constIdx: number[] = [];
      const CONST_CAP = 80;

      // Projiser alle dots in-place.
      for (let i = 0; i < COUNT; i++) {
        const d = dots[i];

        // Per-partikkel tangentiell drift i phi — partiklene «sklir» rundt
        // skallet i tillegg til den globale yaw-rotasjonen, så svermen
        // krøller seg organisk istedet for å spinne stivt.
        const phiDrift = Math.sin(t * 0.009 + d.phase * 1.1) * 0.14;
        const effPhi = d.phi + yaw + phiDrift;

        // Per-partikkel radiell pust — overflaten rippler som hud som
        // puster. To frekvenser blandet for ikke-mekanisk rytme.
        const liveR = d.r
          + Math.sin(t * 0.024 + d.phase * 1.7) * 0.028
          + Math.sin(t * 0.011 + d.phase * 0.6) * 0.018;

        const sinTheta = Math.sin(d.theta);
        const sx = sinTheta * Math.cos(effPhi);
        const sy = Math.cos(d.theta);
        const sz = sinTheta * Math.sin(effPhi);
        const ry = sy * cosTilt - sz * sinTilt;
        const rz = sy * sinTilt + sz * cosTilt;
        const r = ringR * liveR;
        // Cursor-lean: front-vendte partikler bidrar mest så svermen
        // tydelig «snur seg» mot pekeren istedet for å gli i blokk.
        // depth01 = (rz+1)/2; bak ≈ 0.4x, front ≈ 1.6x av lean-vektor.
        const depth01Now = (rz + 1) * 0.5;
        const leanScale = 0.4 + depth01Now * 1.2;
        const px = cx + sx * r * morphX + effDragX + effLeanX * leanScale;
        const py = cy + ry * r * morphY + effDragY + effLeanY * leanScale;

        // Bølgefront-bidrag: dot product mellom partikkelens overflate-
        // normal og bølgens retning gir et glidende «highlight-belte»
        // som vandrer rundt orben. Verdiområde 0..1, klemt.
        const waveDot = sx * waveCos + sz * waveSin;
        const waveBoost = Math.max(0, waveDot) ** 3;

        const p = projected[i];
        p.x = px; p.y = py; p.z = rz;
        p.size = d.size;
        p.phase = d.phase;
        p.bright = d.bright;
        p.depth01 = (rz + 1) * 0.5;
        p.wave = waveBoost;

        // Samle front-vendte highlights for konstellasjons-linjer.
        if (d.bright && p.depth01 > 0.60 && constIdx.length < CONST_CAP) {
          constIdx.push(i);
        }
      }

      // Z-sorter index-array (insertion sort — se FORBEDRING 2).
      sortByZ();

      // Tegn hver partikkel som en liten hvit prikk.
      // Bumpet basisstørrelse ~25% så svermen leses tydelig på 76 px-orben.
      const baseSize = Math.max(0.85, W * 0.0185);

      for (let oi = 0; oi < order.length; oi++) {
        const i = order[oi];
        const p = projected[i];

        const flk = 0.72 + 0.28 * Math.sin(t * 0.045 + p.phase * 2.4);
        // Front mye sterkere; bak fortsatt synlig så volumet føles ekte.
        // Bumpet rekkevidde (0.32 → 0.92) for tettere, mer sammenhengende sverm:
        // bak-partikler er tydelig synlige istedet for å fade bort, mens
        // front-partikler er tilnærmet opake — gir massivt sfærisk inntrykk.
        const baseAlpha = 0.32 + p.depth01 * 0.60;
        // Bølgefront-boost: partikler i bølgens retning lyser opp opptil
        // 50% sterkere — dette er det som driver «noe forsøker å forme seg».
        const waveBoost = 1 + p.wave * 0.50;
        const alpha = baseAlpha * flk * waveBoost
          * (0.90 + currentGlowAlpha * 0.35)
          * (1 + audioLvl * 0.18);
        if (alpha < 0.03) continue;

        const dotR = baseSize * p.size * (0.85 + p.depth01 * 0.45)
          // Bølgefronten gjør dotten litt større også — kombinasjonen
          // av størrelse + alpha gir ekte lys-belte-følelse.
          * (1 + p.wave * 0.35);

        // Partikler bærer hub-tinten (gull/blå/lilla/rosa/grønn) men er
        // luminøse nok til å lese som «lysstøv». Highlights får varm glow
        // i ren state-farge så de skinner gjennom svermen.
        if (p.bright && p.depth01 > 0.55) {
          ctx.save();
          ctx.shadowColor = col0;
          ctx.shadowBlur = dotR * (6 + p.wave * 4);
          ctx.fillStyle = particleCol + hex2(Math.min(alpha * 1.3, 1) * 255);
          ctx.beginPath();
          ctx.arc(p.x, p.y, dotR * 1.3, 0, PI2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = particleCol + hex2(Math.min(alpha, 1) * 235);
          ctx.beginPath();
          ctx.arc(p.x, p.y, dotR, 0, PI2);
          ctx.fill();
        }
      }

      // Konstellasjons-linjer mellom nære front-vendte highlights.
      // Effekten skal antyde at noe inne forsøker å koble seg sammen,
      // ikke et fast nettverk — vi limiterer per highlight til de få
      // nærmeste naboene og fader sterkt med avstand så det blir mykt.
      if (constIdx.length > 1) {
        const maxDist = W * 0.22;
        const maxDist2 = maxDist * maxDist;
        ctx.save();
        ctx.lineWidth = Math.max(0.5, W * 0.006);
        for (let a = 0; a < constIdx.length; a++) {
          const pa = projected[constIdx[a]];
          // Sjekk bare neste ~6 indeks-naboer — gir varierte par over tid
          // siden constIdx-rekkefølgen følger partikkel-IDen, ikke posisjon.
          const bMax = Math.min(constIdx.length, a + 7);
          for (let b = a + 1; b < bMax; b++) {
            const pb = projected[constIdx[b]];
            const dx = pa.x - pb.x;
            const dy = pa.y - pb.y;
            const d2 = dx * dx + dy * dy;
            if (d2 > maxDist2) continue;
            const dist = Math.sqrt(d2);
            const proximity = 1 - dist / maxDist;
            // Linjer pulserer med bølgefronten — sterkere når begge endene
            // ligger i bølgens highlight-belte, så koblingene oppstår og
            // forsvinner i takt med at bølgen feier rundt orben.
            const pairWave = (pa.wave + pb.wave) * 0.5;
            const lineAlpha = proximity * proximity * (0.32 + pairWave * 0.55);
            if (lineAlpha < 0.02) continue;
            ctx.strokeStyle = particleCol + hex2(Math.min(1, lineAlpha) * 255);
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.lineTo(pb.x, pb.y);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Sentralt lyspunkt — diskret kjerne med state-farget glød.
      const corePulse = 1 + 0.16 * Math.sin(t * 0.04) + audioLvl * 0.4;
      const coreR = Math.max(1.0, W * 0.022) * corePulse;
      const coreG = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 5);
      coreG.addColorStop(0, "#ffffff");
      coreG.addColorStop(0.18, col0 + "cc");
      coreG.addColorStop(0.55, col0 + "33");
      coreG.addColorStop(1, col0 + "00");
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 5, 0, PI2);
      ctx.fill();

      // State-spesifikke ringer (listening/thinking signal).
      if (s.ringOut) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.025) + k * 0.5) % 1;
          const r2 = ringR + ph * W * 0.13;
          const a2 = (1 - ph) * 0.45;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      }

      // Task #2183 — Puls-kø rendering. Hver puls < 1500 ms tegnes som
      // en ekspanderende ring fra senter, med farge fra event.color
      // (gull for order.created, burgunder for fraud, blå for sms osv.).
      const pulses = pulseQueueRef?.current;
      if (pulses && pulses.length > 0) {
        const nowMs = Date.now();
        const PULSE_LIFE = 1500;
        for (let pi = 0; pi < pulses.length; pi++) {
          const p = pulses[pi];
          const age = nowMs - p.ts;
          if (age < 0 || age > PULSE_LIFE) continue;
          const ph = age / PULSE_LIFE;
          const r2 = ringR * 0.85 + ph * (W * 0.20);
          const a2 = (1 - ph) * (0.45 + p.severity * 0.10);
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = p.color + hex2(a2 * 255);
          ctx.lineWidth = 1.0 + p.severity * 0.4;
          ctx.stroke();
        }
      }

      // Task #2183 — Welcome-back-bølge. Én ekspanderende ring i 1500 ms
      // etter at welcomeBackRef.current ble satt (timestamp).
      const wb = welcomeBackRef?.current ?? 0;
      if (wb > 0) {
        const wbAge = Date.now() - wb;
        if (wbAge >= 0 && wbAge < 1500) {
          const ph = wbAge / 1500;
          const r2 = ringR * 0.6 + ph * (W * 0.30);
          const a2 = (1 - ph) * 0.55;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      // Task #2183 — Per-event ring-in for sms.delivered. Tegnes som
      // én innover-fallende ring i event-fargen. ~800 ms livstid.
      const rip = ringInPulseRef?.current ?? null;
      if (rip && Date.now() < rip.until) {
        const RIP_LIFE = 800;
        const ageRip = RIP_LIFE - (rip.until - Date.now());
        const ph = Math.max(0, Math.min(1, ageRip / RIP_LIFE));
        const r2 = W * 0.48 - ph * (W * 0.48 - ringR * 0.55);
        const a2 = (1 - ph) * 0.65;
        ctx.beginPath();
        ctx.arc(cx, cy, r2, 0, PI2);
        ctx.strokeStyle = rip.color + hex2(a2 * 255);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if (s.ringIn) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.022) + k * 0.5) % 1;
          const r2 = W * 0.48 - ph * (W * 0.48 - ringR * 0.65);
          const a2 = ph * 0.45;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }

      // Task #2183 — Initialer i kjernen ved hover. Soft fade inn/ut.
      const initials = initialsRef?.current ?? "";
      const wantInitials = !!isHoveringRef?.current && initials.length > 0;
      const initialsTarget = wantInitials ? 1 : 0;
      initialsAlpha += (initialsTarget - initialsAlpha) * 0.10;
      if (initialsAlpha > 0.02 && initials) {
        ctx.save();
        ctx.font = `600 ${Math.max(9, W * 0.18)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff" + hex2(Math.min(1, initialsAlpha) * 220);
        ctx.shadowColor = col0;
        ctx.shadowBlur = W * 0.06;
        ctx.fillText(initials.slice(0, 2).toUpperCase(), cx, cy);
        ctx.restore();
      }

      // FORBEDRING 3 + 4 — Stopp loopen ved reduce-motion eller off-screen.
      // Reduce-motion: vi har tegnet ett frame, det er nok.
      // !visible: IO-callback kaller rAF igjen når orben kommer tilbake i viewport.
      if (reduceMotion || !visible) return;

      animRef.current = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      disposed = true;
      cancelAnimationFrame(animRef.current);
      io?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("pointermove", onPointerMove);
      }
    };
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      title={title}
      data-testid={dataTestId}
      style={{ display: "block", userSelect: "none", touchAction: "none", ...style }}
    />
  );
}
