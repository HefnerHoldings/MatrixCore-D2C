import { routeModelCall, parseJsonArray } from './model-router';

export interface AngleInput {
  productProfile: {
    name: string;
    description: string;
    ingredients: string;
    price: string;
    usp: string;
  };
  strategyBrief: {
    objective: string;
    targetAudience: string;
    message: string;
    tone: string;
    platforms: string[];
  };
  brandRules: {
    tone: string;
    forbiddenClaims: string[];
    approvedClaims: string[];
  };
  performancePatterns?: string;
}

export interface GeneratedAngle {
  id: string;
  title: string;
  hook: string;
  hookCategory: 'education' | 'fear_of_missing_out' | 'social_proof' | 'problem_solution' | 'aspiration' | 'ugc' | 'news' | 'emotional';
  trigger: string;
  summary: string;
  recommendedPlatform: string;
  score: number;
  audienceMatch: string;
}

export interface AngleClassification {
  hookCategory: string;
  trigger: string;
  funnelStage: 'cold' | 'warm' | 'hot';
  emotionalWeight: number;
}

export async function generateAngles(input: AngleInput): Promise<GeneratedAngle[]> {
  const prompt = `Du er en kreativ strategisk rådgiver. Generer strategiske annonsevinklinger basert på følgende:

**Produkt:** ${input.productProfile.name}
${input.productProfile.description}
Ingredienser: ${input.productProfile.ingredients}
Pris: ${input.productProfile.price}
USP: ${input.productProfile.usp}

**Strategi:**
Mål: ${input.strategyBrief.objective}
Målgruppe: ${input.strategyBrief.targetAudience}
Kjernebudskap: ${input.strategyBrief.message}
Tone: ${input.strategyBrief.tone}
Plattformer: ${input.strategyBrief.platforms.join(', ')}

**Merkevareregler:**
Tone: ${input.brandRules.tone}
Godkjente påstander: ${input.brandRules.approvedClaims.join('; ')}
Forbudte påstander: ${input.brandRules.forbiddenClaims.join('; ')}

${input.performancePatterns ? `**Ytelsesmønstre fra tidligere annonser:**\n${input.performancePatterns}` : ''}

Generer 7 strategiske vinklinger. Hver vinkling skal ha:
- Unik hook-kategori (education, fear_of_missing_out, social_proof, problem_solution, aspiration, ugc, news, emotional)
- Konkret emosjonell trigger
- Score (1-10) basert på forventet effekt
- Anbefalt plattform

VIKTIG: Ingen medisinske påstander. Følg EFSA-regler.

Returner kun JSON-array:
[{
  "title": "Kort tittel for vinklingen",
  "hook": "2-3 setninger som konkret hook",
  "hookCategory": "education|fear_of_missing_out|social_proof|problem_solution|aspiration|ugc|news|emotional",
  "trigger": "Primær emosjonell trigger (f.eks. nysgjerrighet, tilhørighet, selvtillit)",
  "summary": "Kort strategibeskrivelse",
  "recommendedPlatform": "Meta|Google|VG Native|TikTok|Snapchat",
  "score": 8,
  "audienceMatch": "Hvorfor denne resonerer med målgruppen"
}]`;

  const response = await routeModelCall({
    tier: 'reasoning',
    userPrompt: prompt,
    maxTokens: 4096,
  });

  const parsed = parseJsonArray(response.text) as Record<string, unknown>[];
  return parsed.map((item, i) => ({
    id: `angle-${Date.now()}-${i}`,
    title: String(item.title || ''),
    hook: String(item.hook || ''),
    hookCategory: (item.hookCategory as GeneratedAngle['hookCategory']) || 'education',
    trigger: String(item.trigger || ''),
    summary: String(item.summary || ''),
    recommendedPlatform: String(item.recommendedPlatform || 'Meta'),
    score: typeof item.score === 'number' ? item.score : 5,
    audienceMatch: String(item.audienceMatch || ''),
  })).filter(a => a.hook.length > 0);
}

export function scoreAngles(angles: GeneratedAngle[]): GeneratedAngle[] {
  return [...angles].sort((a, b) => b.score - a.score);
}

export function classifyAngles(angles: GeneratedAngle[]): Array<GeneratedAngle & { classification: AngleClassification }> {
  return angles.map(angle => {
    const funnelStage: AngleClassification['funnelStage'] =
      ['education', 'news'].includes(angle.hookCategory) ? 'cold' :
      ['social_proof', 'aspiration', 'ugc'].includes(angle.hookCategory) ? 'warm' : 'hot';

    const emotionalWeight =
      ['emotional', 'fear_of_missing_out', 'aspiration'].includes(angle.hookCategory) ? 0.8 :
      ['ugc', 'social_proof'].includes(angle.hookCategory) ? 0.6 : 0.4;

    return {
      ...angle,
      classification: {
        hookCategory: angle.hookCategory,
        trigger: angle.trigger,
        funnelStage,
        emotionalWeight,
      },
    };
  });
}
