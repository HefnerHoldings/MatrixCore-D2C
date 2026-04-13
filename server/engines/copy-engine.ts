import { routeModelCall, parseJsonArray } from './model-router';
import type { GeneratedAngle } from './angle-engine';

export interface CopyInput {
  angle: GeneratedAngle;
  productProfile: {
    name: string;
    description: string;
    price: string;
  };
  toneRules: {
    tone: string;
    language: string;
    approvedClaims: string[];
    forbiddenClaims: string[];
  };
  platforms: string[];
  funnelStage: 'cold' | 'warm' | 'hot';
}

export interface PlatformCopy {
  platform: string;
  fields: Record<string, string>;
  charCounts: Record<string, number>;
  withinLimits: boolean;
}

export interface GeneratedCopySet {
  angleId: string;
  angleName: string;
  platformCopies: PlatformCopy[];
}

const PLATFORM_SPECS: Record<string, { label: string; limits: Record<string, number>; spec: string }> = {
  meta: {
    label: 'Meta Feed',
    limits: { headline: 40, primaryText: 125, description: 30 },
    spec: `**Meta Feed:**
- headline: MAKS 40 tegn
- primaryText: MAKS 125 tegn
- description: MAKS 30 tegn
- callToAction: SHOP_NOW|LEARN_MORE|SIGN_UP|ORDER_NOW`,
  },
  meta_stories: {
    label: 'Meta Stories/Reels',
    limits: { headlineOverlay: 30, ctaText: 20 },
    spec: `**Meta Stories/Reels:**
- headlineOverlay: MAKS 30 tegn
- ctaText: MAKS 20 tegn`,
  },
  vg: {
    label: 'VG Native',
    limits: { headline: 50, bodyText: 90 },
    spec: `**VG Native:**
- headline: MAKS 50 tegn
- bodyText: MAKS 90 tegn`,
  },
  google: {
    label: 'Google Display',
    limits: { headline1: 30, headline2: 30, description: 90 },
    spec: `**Google Display:**
- headline1: MAKS 30 tegn
- headline2: MAKS 30 tegn
- description: MAKS 90 tegn`,
  },
  tiktok: {
    label: 'TikTok',
    limits: { hookScript: 100, overlayText: 50, cta: 20 },
    spec: `**TikTok:**
- hookScript: Hook-script for de første 5 sekundene (MAKS 100 tegn)
- overlayText: MAKS 50 tegn
- cta: MAKS 20 tegn`,
  },
  snapchat: {
    label: 'Snapchat',
    limits: { headline: 34, body: 45 },
    spec: `**Snapchat:**
- headline: MAKS 34 tegn
- body: MAKS 45 tegn`,
  },
};

export async function generatePlatformCopy(input: CopyInput): Promise<GeneratedCopySet> {
  const selectedSpecs = input.platforms
    .map(p => PLATFORM_SPECS[p]?.spec)
    .filter(Boolean)
    .join('\n\n');

  const ctaByFunnel: Record<string, string> = {
    cold: 'Les mer, Se mer, Oppdag',
    warm: 'Prøv nå, Bestill, Se tilbud',
    hot: 'Kjøp nå, Bestill nå, Siste sjanse',
  };

  const prompt = `Du er en ekspert annonsetekstforfatter for ${input.productProfile.name}.

**Produktinfo:** ${input.productProfile.description}
**Pris:** ${input.productProfile.price}

**VALGT VINKLING:**
Tittel: ${input.angle.title}
Hook: ${input.angle.hook}
Kategori: ${input.angle.hookCategory}
Trigger: ${input.angle.trigger}

**Tone:** ${input.toneRules.tone}
**Språk:** ${input.toneRules.language}
**Funnel-steg:** ${input.funnelStage} — anbefalte CTAer: ${ctaByFunnel[input.funnelStage] || ctaByFunnel.warm}

**Godkjente påstander:** ${input.toneRules.approvedClaims.join('; ')}
**Forbudte påstander (ALDRI bruk):** ${input.toneRules.forbiddenClaims.join('; ')}

**PLATTFORMSPESIFIKKE KRAV:**
${selectedSpecs}

**EFSA-COMPLIANCE:**
- ALDRI medisinske påstander
- ALDRI lov resultater direkte
- Bruk: "bidrar til normal hud", "naturlig glød", "stråle innenfra"

Generer tekst for ALLE plattformer. Overhold tegngrensene NØYAKTIG. Tell tegn nøye.

Returner kun JSON-array:
[{
  "platform": "meta|vg|google|tiktok|snapchat|meta_stories",
  "fields": {
    "fieldName": "verdi innenfor tegngrensen"
  }
}]`;

  const response = await routeModelCall({
    tier: 'fast',
    userPrompt: prompt,
    maxTokens: 4096,
  });

  const parsed = parseJsonArray(response.text) as Array<{ platform: string; fields: Record<string, string> }>;

  const platformCopies: PlatformCopy[] = parsed.map(item => {
    const spec = PLATFORM_SPECS[item.platform];
    const charCounts: Record<string, number> = {};
    let withinLimits = true;

    if (spec && item.fields) {
      for (const [field, value] of Object.entries(item.fields)) {
        charCounts[field] = value.length;
        if (spec.limits[field] && value.length > spec.limits[field]) {
          withinLimits = false;
        }
      }
    }

    return {
      platform: item.platform,
      fields: item.fields || {},
      charCounts,
      withinLimits,
    };
  }).filter(pc => Object.keys(pc.fields).length > 0);

  return {
    angleId: input.angle.id,
    angleName: input.angle.title,
    platformCopies,
  };
}

export async function rewriteCopy(text: string, instruction: string): Promise<string> {
  const response = await routeModelCall({
    tier: 'fast',
    userPrompt: `Omskriv følgende annonsetekst:\n\n"${text}"\n\nInstruksjon: ${instruction}\n\nReturner kun den nye teksten, ingen forklaring.`,
    maxTokens: 500,
  });
  return response.text.trim().replace(/^["']|["']$/g, '');
}

export async function compressCopy(text: string, maxChars: number): Promise<string> {
  const response = await routeModelCall({
    tier: 'fast',
    userPrompt: `Komprimer følgende tekst til MAKS ${maxChars} tegn uten å miste kjernebudskapet:\n\n"${text}"\n\nReturner kun den komprimerte teksten.`,
    maxTokens: 300,
  });
  return response.text.trim().replace(/^["']|["']$/g, '');
}

export function classifyCopy(fields: Record<string, string>): {
  hasHook: boolean;
  hasCta: boolean;
  sentiment: 'positive' | 'neutral' | 'urgent';
  wordCount: number;
} {
  const allText = Object.values(fields).join(' ');
  const hasHook = /[?!]|visste du|stopp|obs|ny|endelig|siste/i.test(allText);
  const hasCta = /kjøp|bestill|prøv|les mer|se|oppdag|start/i.test(allText);
  const sentiment: 'positive' | 'neutral' | 'urgent' =
    /siste sjanse|nå|begrenset|i dag/i.test(allText) ? 'urgent' :
    /elsker|fantastisk|perfekt|glød|stråle/i.test(allText) ? 'positive' : 'neutral';

  return {
    hasHook,
    hasCta,
    sentiment,
    wordCount: allText.split(/\s+/).length,
  };
}
