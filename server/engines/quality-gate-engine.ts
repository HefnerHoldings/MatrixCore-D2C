import OpenAI from "openai";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export interface QualityGateInput {
  imageBuffer: Buffer;
  originalPrompt: string;
  currentPrompt: string;
  contentType?: string;
  brandRules?: Record<string, unknown>;
  productReferences?: string[];
  targetAudience?: string;
  intendedMessage?: string;
}

export interface QualityGateScores {
  composition: number;
  brandMatch: number;
  productAccuracy: number;
  technicalQuality: number;
  audienceRelevance: number;
  messageMatch: number;
}

export interface QualityGateResult {
  overallScore: number;
  passed: boolean;
  scores: QualityGateScores;
  feedback: {
    strengths: string[];
    weaknesses: string[];
    suggestions: string[];
    improvedPrompt?: string;
  };
  perspectiveMatch?: string;
}

const QUALITY_THRESHOLD = 70;

export async function evaluateQualityGate(input: QualityGateInput, threshold?: number): Promise<QualityGateResult> {
  try {
    const brandContext = input.brandRules
      ? `\nBrand Guidelines:\n${JSON.stringify(input.brandRules, null, 2)}`
      : "";

    const productRefContext = input.productReferences?.length
      ? `\nProduct Reference Images: ${input.productReferences.join(", ")}`
      : "";

    const audienceContext = input.targetAudience
      ? `\nTarget Audience: ${input.targetAudience}`
      : "";

    const messageContext = input.intendedMessage
      ? `\nIntended Message: ${input.intendedMessage}`
      : "";

    const base64Image = input.imageBuffer.toString("base64");

    const systemPrompt = `You are an expert creative director evaluating generated marketing images.
Score the image on 6 criteria (0-100 each):

1. **Composition** (komposisjon): Layout balance, visual hierarchy, rule of thirds, negative space usage
2. **Brand Match** (merkevaresamsvar): How well the image aligns with brand guidelines (colors, style, premium feel)
3. **Product Accuracy** (produktnøyaktighet): Product representation accuracy, correct angles, details, labels
4. **Technical Quality** (teknisk kvalitet): Resolution sharpness, artifact-free, lighting quality, no AI glitches
5. **Audience Relevance** (målgrupperelevans): Appeal to the target demographic, lifestyle fit, emotional resonance
6. **Message Match** (budskapsamsvar): How well the image communicates the intended marketing message

Also evaluate the product perspective/angle if a product is visible.

Return ONLY valid JSON in this exact format:
{
  "scores": {
    "composition": <number>,
    "brandMatch": <number>,
    "productAccuracy": <number>,
    "technicalQuality": <number>,
    "audienceRelevance": <number>,
    "messageMatch": <number>
  },
  "strengths": ["<strength1>", "<strength2>"],
  "weaknesses": ["<weakness1>", "<weakness2>"],
  "suggestions": ["<suggestion1>", "<suggestion2>"],
  "improvedPrompt": "<an improved generation prompt addressing the weaknesses>",
  "perspectiveMatch": "<front|side|detail|top|angle|unknown>"
}`;

    const userPrompt = `Evaluate this generated image.

Original Prompt: ${input.originalPrompt}
Current Prompt: ${input.currentPrompt}
Content Type: ${input.contentType || "ad_creative"}${brandContext}${productRefContext}${audienceContext}${messageContext}

Score each of the 6 criteria (0-100) and provide detailed feedback.`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            { type: "text", text: userPrompt },
            {
              type: "image_url",
              image_url: {
                url: `data:image/png;base64,${base64Image}`,
                detail: "high",
              },
            },
          ],
        },
      ],
      max_tokens: 2000,
      temperature: 0.3,
    });

    const text = response.choices[0]?.message?.content || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("[QualityGate] Could not parse AI response:", text);
      return createFallbackResult(input);
    }

    const parsed = JSON.parse(jsonMatch[0]);
    const scores: QualityGateScores = {
      composition: clampScore(parsed.scores?.composition),
      brandMatch: clampScore(parsed.scores?.brandMatch),
      productAccuracy: clampScore(parsed.scores?.productAccuracy),
      technicalQuality: clampScore(parsed.scores?.technicalQuality),
      audienceRelevance: clampScore(parsed.scores?.audienceRelevance),
      messageMatch: clampScore(parsed.scores?.messageMatch),
    };

    const overallScore = Math.round(
      (scores.composition + scores.brandMatch + scores.productAccuracy +
       scores.technicalQuality + scores.audienceRelevance + scores.messageMatch) / 6
    );

    return {
      overallScore,
      passed: overallScore >= (threshold ?? QUALITY_THRESHOLD),
      scores,
      feedback: {
        strengths: parsed.strengths || [],
        weaknesses: parsed.weaknesses || [],
        suggestions: parsed.suggestions || [],
        improvedPrompt: parsed.improvedPrompt,
      },
      perspectiveMatch: parsed.perspectiveMatch || "unknown",
    };
  } catch (error) {
    console.error("[QualityGate] Evaluation failed:", error);
    return createFallbackResult(input);
  }
}

function clampScore(val: unknown): number {
  const num = typeof val === "number" ? val : 50;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function createFallbackResult(_input: QualityGateInput): QualityGateResult {
  return {
    overallScore: 0,
    passed: false,
    scores: {
      composition: 0,
      brandMatch: 0,
      productAccuracy: 0,
      technicalQuality: 0,
      audienceRelevance: 0,
      messageMatch: 0,
    },
    feedback: {
      strengths: [],
      weaknesses: ["Quality gate evaluation failed — unable to score image. Treating as failed for safety."],
      suggestions: ["Retry generation or check API connectivity."],
    },
    perspectiveMatch: "unknown",
  };
}

export function formatScoreBreakdown(scores: QualityGateScores): string {
  return [
    `Komposisjon: ${scores.composition}/100`,
    `Merkevaresamsvar: ${scores.brandMatch}/100`,
    `Produktnøyaktighet: ${scores.productAccuracy}/100`,
    `Teknisk kvalitet: ${scores.technicalQuality}/100`,
    `Målgrupperelevans: ${scores.audienceRelevance}/100`,
    `Budskapsamsvar: ${scores.messageMatch}/100`,
  ].join("\n");
}
