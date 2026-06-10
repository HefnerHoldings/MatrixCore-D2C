import type { GeneratedAngle } from './angle-engine';

export interface VisualInput {
  angle: GeneratedAngle;
  platform: string;
  mediaLibrary: Array<{
    id: string;
    name: string;
    url: string;
    type: 'image' | 'video';
    angle?: string;
    tags?: string[];
  }>;
  brandRules: {
    primaryColor: string;
    secondaryColor: string;
    fontFamily: string;
    productTopRule: boolean;
  };
  winningPatterns?: string[];
}

export interface HeroAssetSelection {
  assetId: string | null;
  assetUrl: string | null;
  assetName: string | null;
  reason: string;
  needsGeneration: boolean;
}

export interface ScenePlan {
  description: string;
  mood: string;
  lighting: string;
  background: string;
  productPlacement: string;
  generationPrompt: string;
}

export interface LayoutPlan {
  productPosition: 'top' | 'center' | 'bottom-left' | 'bottom-right';
  textPosition: 'bottom' | 'top' | 'left' | 'right';
  overlayOpacity: number;
  brandColor: string;
  ctaPosition: 'bottom-center' | 'bottom-right';
}

export interface VisualPlan {
  heroAsset: HeroAssetSelection;
  scenePlan: ScenePlan;
  layoutPlan: LayoutPlan;
  productTopEnforced: boolean;
}

const VISUAL_PRIORITY_RULE = 'product_top';

export function selectHeroAsset(input: VisualInput): HeroAssetSelection {
  if (!input.mediaLibrary || input.mediaLibrary.length === 0) {
    return {
      assetId: null,
      assetUrl: null,
      assetName: null,
      reason: 'Ingen assets i mediebiblioteket — generering nødvendig',
      needsGeneration: true,
    };
  }

  const angleKeywords = input.angle.hookCategory.toLowerCase().split('_');
  let bestMatch = input.mediaLibrary[0];
  let bestScore = 0;

  for (const asset of input.mediaLibrary) {
    let score = 0;
    const tags = (asset.tags || []).map(t => t.toLowerCase());
    const name = asset.name.toLowerCase();

    for (const keyword of angleKeywords) {
      if (tags.includes(keyword) || name.includes(keyword)) score += 2;
    }

    if (asset.angle === 'front' || asset.angle === 'hero') score += 3;
    if (asset.type === 'image') score += 1;

    if (score > bestScore) {
      bestScore = score;
      bestMatch = asset;
    }
  }

  return {
    assetId: bestMatch.id,
    assetUrl: bestMatch.url,
    assetName: bestMatch.name,
    reason: bestScore > 0
      ? `Valgt basert på match med vinkling "${input.angle.hookCategory}"`
      : 'Valgt som standard hero-asset (ingen spesifikk match)',
    needsGeneration: false,
  };
}

export function buildScenePlan(input: VisualInput): ScenePlan {
  const moodMap: Record<string, { mood: string; lighting: string; background: string }> = {
    education: { mood: 'clean, trustworthy', lighting: 'bright, even studio lighting', background: 'minimal white/light gradient' },
    social_proof: { mood: 'warm, relatable', lighting: 'natural golden hour', background: 'lifestyle setting, beach or cafe' },
    problem_solution: { mood: 'transformative, hopeful', lighting: 'before/after contrast', background: 'split scene — dull vs vibrant' },
    aspiration: { mood: 'luxurious, aspirational', lighting: 'soft golden glow', background: 'premium lifestyle, resort setting' },
    ugc: { mood: 'authentic, casual', lighting: 'natural phone-style', background: 'everyday setting, home or mirror selfie' },
    emotional: { mood: 'empowering, confident', lighting: 'warm, flattering', background: 'soft focus, person-centered' },
    fear_of_missing_out: { mood: 'urgent, exciting', lighting: 'high contrast, dynamic', background: 'bold colors, countdown feel' },
    news: { mood: 'fresh, modern', lighting: 'clean studio', background: 'editorial layout, magazine feel' },
  };

  const settings = moodMap[input.angle.hookCategory] || moodMap.education;

  const productPlacement = input.brandRules.productTopRule
    ? 'Product prominently displayed at TOP of frame — visual_priority_rule: product_top'
    : 'Product centered or naturally integrated';

  const generationPrompt = `Create a marketing scene for ${input.angle.title}. 
Mood: ${settings.mood}. Lighting: ${settings.lighting}. Background: ${settings.background}.
Product (Ditt Produkt bottle) ${productPlacement}.
Style: premium supplement brand photography, Norwegian aesthetic.
No text overlays in the generated image.`;

  return {
    description: `Scene for "${input.angle.title}" — ${settings.mood}`,
    mood: settings.mood,
    lighting: settings.lighting,
    background: settings.background,
    productPlacement,
    generationPrompt,
  };
}

export function buildLayoutPlan(input: VisualInput): LayoutPlan {
  const productPosition = input.brandRules.productTopRule ? 'top' : 'center';

  const textPositionMap: Record<string, 'bottom' | 'top' | 'left' | 'right'> = {
    education: 'bottom',
    social_proof: 'bottom',
    problem_solution: 'bottom',
    aspiration: 'bottom',
    ugc: 'top',
    emotional: 'bottom',
    fear_of_missing_out: 'top',
    news: 'bottom',
  };

  return {
    productPosition,
    textPosition: textPositionMap[input.angle.hookCategory] || 'bottom',
    overlayOpacity: 0.6,
    brandColor: input.brandRules.primaryColor || '#D4AF37',
    ctaPosition: 'bottom-center',
  };
}

export function enforceProductTop(plan: VisualPlan): VisualPlan {
  return {
    ...plan,
    layoutPlan: {
      ...plan.layoutPlan,
      productPosition: 'top',
    },
    scenePlan: {
      ...plan.scenePlan,
      productPlacement: 'Product prominently displayed at TOP of frame — visual_priority_rule: product_top',
    },
    productTopEnforced: true,
  };
}

export function buildVisualPlan(input: VisualInput): VisualPlan {
  const heroAsset = selectHeroAsset(input);
  const scenePlan = buildScenePlan(input);
  const layoutPlan = buildLayoutPlan(input);

  let plan: VisualPlan = {
    heroAsset,
    scenePlan,
    layoutPlan,
    productTopEnforced: false,
  };

  if (input.brandRules.productTopRule || VISUAL_PRIORITY_RULE === 'product_top') {
    plan = enforceProductTop(plan);
  }

  return plan;
}
