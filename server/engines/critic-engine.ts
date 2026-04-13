import { routeModelCall, parseJsonObject } from './model-router';

export interface CriticInput {
  texts: Record<string, string>;
  angle: {
    hookCategory: string;
    trigger: string;
    title: string;
  };
  funnelStage: 'cold' | 'warm' | 'hot';
  platform: string;
}

export interface CriticResult {
  overallScore: number;
  hookStrength: number;
  genericityScore: number;
  clarityScore: number;
  funnelFitScore: number;
  weaknessReport: string[];
  improvementSuggestions: string[];
  verdict: 'excellent' | 'good' | 'needs_work' | 'weak';
}

export function detectGenericOutput(texts: Record<string, string>): {
  isGeneric: boolean;
  genericityScore: number;
  genericPhrases: string[];
} {
  const genericPhrases = [
    'perfekt for deg', 'prøv i dag', 'ikke gå glipp av', 'handle nå',
    'unik formel', 'fantastisk resultat', 'den beste', 'alle elsker',
    'du fortjener', 'ta vare på deg selv', 'se forskjellen',
    'naturlig skjønnhet', 'fra innsiden', 'premium kvalitet',
  ];

  const allText = Object.values(texts).join(' ').toLowerCase();
  const found = genericPhrases.filter(p => allText.includes(p));
  const genericityScore = Math.min(100, (found.length / genericPhrases.length) * 100 * 3);

  return {
    isGeneric: genericityScore > 50,
    genericityScore: Math.round(genericityScore),
    genericPhrases: found,
  };
}

export function scoreHookStrength(texts: Record<string, string>): number {
  const allText = Object.values(texts).join(' ');
  let score = 50;

  if (/[?]/.test(allText)) score += 10;
  if (/\d+/.test(allText)) score += 8;
  if (/visste du|stopp|obs|sjokk|hemmelighet/i.test(allText)) score += 12;
  if (allText.split(' ').length <= 15) score += 5;
  if (/!/.test(allText)) score += 5;
  if (/du |deg |din |ditt /i.test(allText)) score += 8;

  const genericResult = detectGenericOutput(texts);
  score -= genericResult.genericityScore * 0.3;

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function scoreFunnelFit(texts: Record<string, string>, funnelStage: 'cold' | 'warm' | 'hot'): number {
  const allText = Object.values(texts).join(' ').toLowerCase();
  let score = 50;

  const stageSignals: Record<string, { positive: RegExp[]; negative: RegExp[] }> = {
    cold: {
      positive: [/visste du/i, /forskning/i, /nyhet/i, /les mer/i, /oppdag/i],
      negative: [/kjøp nå/i, /bestill/i, /siste sjanse/i],
    },
    warm: {
      positive: [/prøv/i, /se tilbud/i, /kunder/i, /anmeld/i, /fordel/i],
      negative: [/forskning viser/i],
    },
    hot: {
      positive: [/kjøp/i, /bestill/i, /nå/i, /rabatt/i, /tilbud/i, /siste/i],
      negative: [/les mer/i, /oppdag/i],
    },
  };

  const signals = stageSignals[funnelStage];
  if (signals) {
    for (const p of signals.positive) {
      if (p.test(allText)) score += 10;
    }
    for (const n of signals.negative) {
      if (n.test(allText)) score -= 15;
    }
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export async function suggestImprovements(input: CriticInput): Promise<string[]> {
  const response = await routeModelCall({
    tier: 'reasoning',
    userPrompt: `Du er en senior kreativ direktør. Analyser denne annonseteksten og gi 3-5 konkrete forbedringsforslag.

**Tekster:**
${Object.entries(input.texts).map(([k, v]) => `${k}: "${v}"`).join('\n')}

**Vinkling:** ${input.angle.title} (${input.angle.hookCategory})
**Funnel-steg:** ${input.funnelStage}
**Plattform:** ${input.platform}

Fokuser på:
1. Er hooken sterk nok? Stopper den scrolling?
2. Er teksten for generisk? Kunne den vært for et hvilket som helst produkt?
3. Passer teksten til funnel-steget (${input.funnelStage})?
4. Er budskapet klart og tydelig?
5. Er CTAen riktig for plattformen?

Returner kun JSON:
{
  "suggestions": ["Forslag 1", "Forslag 2", "Forslag 3"]
}`,
    maxTokens: 1024,
  });

  const parsed = parseJsonObject(response.text);
  return (parsed.suggestions as string[]) || [];
}

export async function runFullCritic(input: CriticInput): Promise<CriticResult> {
  const hookStrength = scoreHookStrength(input.texts);
  const genericResult = detectGenericOutput(input.texts);
  const funnelFitScore = scoreFunnelFit(input.texts, input.funnelStage);
  const clarityScore = Math.max(0, 100 - genericResult.genericityScore);

  let improvements: string[] = [];
  try {
    improvements = await suggestImprovements(input);
  } catch {
    improvements = ['Kunne ikke generere AI-forbedringsforslag'];
  }

  const weaknessReport: string[] = [];
  if (hookStrength < 60) weaknessReport.push('Svak hook — mangler oppmerksomhetsfanger');
  if (genericResult.isGeneric) weaknessReport.push(`For generisk tekst — funnet: ${genericResult.genericPhrases.join(', ')}`);
  if (funnelFitScore < 50) weaknessReport.push(`Dårlig match med funnel-steg "${input.funnelStage}"`);
  if (clarityScore < 50) weaknessReport.push('Uklar kommunikasjon — budskapet drukner i klisjeer');

  const overallScore = Math.round((hookStrength + clarityScore + funnelFitScore) / 3);

  const verdict: CriticResult['verdict'] =
    overallScore >= 80 ? 'excellent' :
    overallScore >= 60 ? 'good' :
    overallScore >= 40 ? 'needs_work' : 'weak';

  return {
    overallScore,
    hookStrength,
    genericityScore: genericResult.genericityScore,
    clarityScore,
    funnelFitScore,
    weaknessReport,
    improvementSuggestions: improvements,
    verdict,
  };
}
