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

export { skinImg, skinImg2, productImg, blackCarrotImg, copperImg, piperinImg, moleculeImg, goldSourceImg };

export interface SceneConfig {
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

export const SCENES: SceneConfig[] = [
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
      "Mange nordmenn bruker timer i solen — uten å bli skikkelig brune. Andre har brukt betakaroten, men endte opp med oransje skjær. Problemet er ikke mangelen på sol. Det er hva som skjer inne i huden din.",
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
      "Over 50 000 nordmenn har allerede valgt Royal Tan. Mange rapporterer dypere brunfarge, bedre toleranse mot sol, og sterkere hår og negler — allerede etter 4 til 6 uker.",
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

export const TOTAL_STORYBOARD_DURATION = SCENES.reduce((sum, s) => sum + s.storyboardDuration, 0);

export const secondsBeforeScene = (idx: number) =>
  SCENES.slice(0, idx).reduce((sum, s) => sum + s.storyboardDuration, 0);
