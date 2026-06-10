import OpenAI from "openai";

const openai = new OpenAI();

interface ReportData {
  summary: string;
  topVariants: Array<{ id: string; label: string; roas: number; cpa: number; impressions: number }>;
  bottomVariants: Array<{ id: string; label: string; roas: number; cpa: number; impressions: number }>;
  demographicInsights: Array<{ dimension: string; value: string; roas: number; ctr: number; impressions: number }>;
  fatigueAlerts: Array<{ variantId: string; label: string; peakRoas: number; currentRoas: number; daysSincePeak: number }>;
  targetingSuggestions: Array<{ creative: string; suggestion: string; rationale: string }>;
  totalSpend: number;
  totalRevenue: number;
  totalConversions: number;
}

export async function generateCampaignReportAI(data: ReportData): Promise<string> {
  const topSection = data.topVariants.length > 0
    ? `Topp-varianter:\n${data.topVariants.map(v => `- "${v.label}": ROAS ${v.roas}x, CPA ${v.cpa} kr, ${v.impressions} visninger`).join("\n")}`
    : "Ingen topp-varianter identifisert.";

  const bottomSection = data.bottomVariants.length > 0
    ? `Svakeste varianter:\n${data.bottomVariants.map(v => `- "${v.label}": ROAS ${v.roas}x, CPA ${v.cpa} kr, ${v.impressions} visninger`).join("\n")}`
    : "";

  const demoSection = data.demographicInsights.length > 0
    ? `Demografiske funn:\n${data.demographicInsights.map(d => `- ${d.value}: ROAS ${d.roas}x, CTR ${d.ctr}%, ${d.impressions} visninger`).join("\n")}`
    : "";

  const fatigueSection = data.fatigueAlerts.length > 0
    ? `Creative fatigue-varsler:\n${data.fatigueAlerts.map(f => `- "${f.label}": ROAS falt fra ${f.peakRoas}x til ${f.currentRoas}x (${f.daysSincePeak} dager siden peak)`).join("\n")}`
    : "";

  const targetingSection = data.targetingSuggestions.length > 0
    ? `Targeting-forslag:\n${data.targetingSuggestions.map(t => `- ${t.creative}: ${t.suggestion} (${t.rationale})`).join("\n")}`
    : "";

  const prompt = `Du er en senior performance marketing-analytiker for et norsk kosttilskudd-selskap (Ditt Produkt / Ditt Selskap).
Generer en ukentlig kampanjerapport på norsk basert på følgende data.

${data.summary}

${topSection}

${bottomSection}

${demoSection}

${fatigueSection}

${targetingSection}

Totalt forbruk: ${data.totalSpend} kr
Total inntekt: ${data.totalRevenue} kr
Totale konverteringer: ${data.totalConversions}

Skriv en konkret, handlingsorientert rapport med:
1. Oppsummering av ukens ytelse (2-3 setninger)
2. Hva fungerte best og hvorfor
3. Hva bør forbedres
4. 5+ konkrete handlingsanbefalinger med prioritet
5. Demografiske innsikter og targeting-forslag
6. Creative fatigue-vurdering

Bruk et profesjonelt men direkte språk. Fokuser på handlinger, ikke bare observasjoner.`;

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      max_tokens: 2000,
      temperature: 0.7,
    });

    return response.choices[0]?.message?.content || data.summary;
  } catch (err) {
    console.error("[PerformanceAnalyticsAI] Report generation failed:", err);
    return data.summary;
  }
}
