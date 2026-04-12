import { anthropic, DEFAULT_MODEL_STR } from './client';
import type {
  AdAngle,
  GenerateAdAnglesParams,
  AdCopyGenerationParams,
  GeneratedAdVariant,
  TargetingSuggestion,
  AdVariantPerformanceData,
  AdPerformanceAnalysis,
  AdBuilderFormState,
  AdBuilderChatResponse,
  QuickLaunchVariant,
  AdOptimizationReport,
  StudioAngle,
  GenerateStudioAnglesParams,
  StudioPlatformCopy,
  GenerateStudioCopyParams,
} from './client';

export async function generateAdAngles(params: GenerateAdAnglesParams): Promise<AdAngle[]> {
  const prompt = `Du er en kreativ strateg for Royal Tan, et norsk premium betakarotentilskudd som gir naturlig bronse-glød fra innsiden.

**Produktkontekst:** ${params.productContext}
**Målgruppe:** ${params.targetAudience}
**Sesong/situasjon:** ${params.seasonOrSituation || "Generell lansering"}
**Kampanjemål:** ${params.campaignGoal}

Generer 7 strategiske annonsevinklinger. Bruk disse vinklingstypene:
- Vitenskaplig (basert på ingredienser/forskning)
- Sosial bevis (anmeldelser, antall kunder)
- Problem-løsning (et problem målgruppen kjenner seg igjen i)
- Tidspress (tilbudsfrist, sesong)
- UGC (autentisk kundeperspektiv)
- Emosjonell (identitet, drøm, selvfølelse)
- Nyhet (ny produkt-info, innovasjon)

VIKTIG: Ingen medisinske påstander. Følg EFSA-regler. Ikke lov resultater direkte.

Returner kun JSON-array (ingen markdown):
[{
  "type": "Vitenskaplig|Sosial bevis|Problem-løsning|Tidspress|UGC|Emosjonell|Nyhet",
  "hook": "2-3 setninger som konkret eksempel-hook for denne vinklingen",
  "recommendedPlatform": "Facebook|Instagram|VG Native|TikTok|Google Display",
  "recommendedCTA": "Kjøp nå|Les mer|Bestill nå|Prøv gratis|Se mer"
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 2048,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke parse vinklinger fra AI");
  return JSON.parse(json[0]) as AdAngle[];
}

export async function generateAdCopy(params: AdCopyGenerationParams): Promise<GeneratedAdVariant[]> {
  const frameworkInstructions: Record<string, string> = {
    PAS: "Problem-Agitate-Solution: Start med et problem målgruppen kjenner seg igjen i, forsterk smertepunktet, og presenter Royal Tan som løsningen.",
    AIDA: "Attention-Interest-Desire-Action: Fang oppmerksomhet med en hook, bygg interesse med fordeler, skap ønske med sosial bevis/resultater, og avslutt med en klar handling.",
    before_after: "Before/After/Bridge: Beskriv situasjonen FØR (blek, sliten hud), ETTER (naturlig glød, stråle), og BROEN (Royal Tan som gjør transformasjonen mulig).",
    social_proof: "Social Proof: Bygg annonsen rundt kundeanmeldelser, antall fornøyde kunder, og resultater andre har oppnådd med Royal Tan.",
    ugc: "UGC-stil: Skriv som en ekte kunde som deler sin opplevelse. Bruk hverdagsspråk, personlige detaljer, og autentisk entusiasme.",
    benefit_focused: "Benefit-Focused: Led med den viktigste fordelen (naturlig brunfarge innenfra), støtt med tilleggsfordeler (hudpleie, kollagen, vitaminer), og avslutt med CTA.",
  };

  const frameworkGuide = frameworkInstructions[params.copyFramework] || frameworkInstructions["benefit_focused"];

  const platformLimits: Record<string, string> = {
    vg_native: `**STRENGE TEKSTGRENSER (VG Native):**
- Overskrift: MAKS 50 tegn
- Ingress/tekst: MAKS 90 tegn
- CTA-knapp: MAKS 20 tegn
- Returner feltene: "headline", "primaryText" (ingress), "description" (CTA-tekst)`,
    facebook: `**STRENGE TEKSTGRENSER (Facebook Ads Manager):**
- Headline (overskrift): MAKS 40 tegn (inkl. mellomrom)
- Primary text (primærtekst): Maks 125 tegn synlig
- Description (beskrivelse): MAKS 30 tegn (inkl. mellomrom)
- Call to action: Velg fra SHOP_NOW, LEARN_MORE, SIGN_UP, ORDER_NOW`,
    google_display: `**STRENGE TEKSTGRENSER (Google Display):**
- Overskrift A: MAKS 30 tegn
- Overskrift B: MAKS 30 tegn
- Beskrivelse: MAKS 90 tegn
- Returner feltene: "headline" (Overskrift A), "description" (Overskrift B), "primaryText" (Beskrivelse)`,
    tiktok: `**STRENGE TEKSTGRENSER (TikTok):**
- Hook-script (5 sek): 1-2 setninger for oppning av video
- Tekst-overlay: MAKS 100 tegn
- Returner feltene: "headline" (hook-script), "primaryText" (tekst-overlay)`,
    instagram: `**STRENGE TEKSTGRENSER (Instagram):**
- Primærtekst: Maks 125 tegn synlig
- Ingen separat overskrift
- Inkluder 3-5 relevante hashtags i "description"-feltet
- Call to action: Velg fra SHOP_NOW, LEARN_MORE, SIGN_UP`,
  };

  const platformGuide = platformLimits[params.platform || "facebook"] || platformLimits["facebook"];

  const adCopyPrompt = `Du er en ekspert annonsetekstforfatter for Royal Tan, et norsk premium betakarotentilskudd. Plattform: ${params.platform || "facebook"}.

**Kampanjemål:** ${params.campaignObjective}
**Produktinfo:** ${params.productInfo || "Royal Tan er et norsk premium betakarotentilskudd som gir en naturlig, gylden glød innenfra. Inneholder betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin og kobber. Pris: 299,- (intro 179,- med 40% rabatt). Tablettform, 60 tabletter per flaske, 1 daglig dose."}
**Målgruppe:** ${params.targetAudience || "Norske kvinner 25-55 år som ønsker en naturlig solbrun glød uten sol/solarium"}
**Tone:** ${params.tone || "Casual men troverdig, premium men tilgjengelig"}

**Copy-framework:** ${params.copyFramework}
${frameworkGuide}

${params.angleContext ? `**VALGT VINKLING (bruk dette som utgangspunkt):**\n${params.angleContext}\n` : ""}

${platformGuide}

**EFSA-COMPLIANCE (KRITISK):**
- ALDRI bruk medisinske påstander
- ALDRI lov resultater ("du VIL bli brun")
- Bruk godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk formulering som "naturlig glød", "stråle innenfra", "hudens naturlige farge"

**SPRÅK:** Norsk bokmål, naturlig og engasjerende

${params.knowledgeBaseContext ? `**LÆRINGSDATA FRA TIDLIGERE ANNONSER:**\n${params.knowledgeBaseContext}\n` : ""}
${params.articleContext ? `**ARTIKKELKONTEKST (bruk som innholdskilde):**\n${params.articleContext}\n` : ""}

Generer ${params.numVariants} unike varianter. Hver variant skal ha ulik vinkling/hook.

Returner kun JSON-array (ingen markdown):
[{
  "primaryText": "Primærtekst/hovdtekst",
  "headline": "Overskrift",
  "description": "Beskrivelse/CTA-tekst/hashtags",
  "callToAction": "SHOP_NOW|LEARN_MORE|SIGN_UP|ORDER_NOW"
}]`;

  const adCopyMessage = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: adCopyPrompt }],
  });

  const adCopyText = adCopyMessage.content[0].type === 'text' ? adCopyMessage.content[0].text : '';
  const adCopyJson = adCopyText.match(/\[[\s\S]*\]/);
  if (!adCopyJson) {
    throw new Error("Kunne ikke parse genererte annonsetekster fra AI");
  }
  return JSON.parse(adCopyJson[0]) as GeneratedAdVariant[];
}

export async function generateTargetingSuggestions(
  campaignObjective: string,
  productInfo?: string,
  existingAudiences?: string[]
): Promise<TargetingSuggestion[]> {
  const targetingPrompt = `Du er en ekspert Facebook Ads-strateg for Royal Tan, et norsk premium betakarotentilskudd.

**Kampanjemål:** ${campaignObjective}
**Produkt:** ${productInfo || "Royal Tan — premium betakarotentilskudd for naturlig brunfarge innenfra. Norsk marked. Pris 299,- (intro 179,-). Målgruppe: kvinner 25-55 år."}
${existingAudiences && existingAudiences.length > 0 ? `**Eksisterende målgrupper (lag NYE, ikke kopier):**\n${existingAudiences.join("\n")}` : ""}

Generer 4-6 unike målgruppeforslag for Facebook Ads Manager. Inkluder:
1. Bred interesse-basert målgruppe
2. Nisje-målgruppe med spesifikke interesser
3. Lookalike-basert forslag
4. Retargeting-forslag
5. Sesongbasert målgruppe (om relevant)

Returner kun JSON-array (ingen markdown):
[{
  "name": "Kort navn på målgruppen",
  "type": "interest|lookalike|retargeting|broad|custom",
  "interests": ["Facebook-interesse 1", "Facebook-interesse 2"],
  "demographics": {"ageMin": 25, "ageMax": 55, "gender": "female"},
  "locations": ["Norway"],
  "reasoning": "Hvorfor denne målgruppen passer",
  "estimatedReach": "50,000 - 150,000",
  "lookalikeSeed": "Kilde for lookalike (om relevant)"
}]`;

  const targetingMessage = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: targetingPrompt }],
  });

  const targetingText = targetingMessage.content[0].type === 'text' ? targetingMessage.content[0].text : '';
  const targetingJson = targetingText.match(/\[[\s\S]*\]/);
  if (!targetingJson) {
    throw new Error("Kunne ikke parse målgruppeforslag fra AI");
  }
  return JSON.parse(targetingJson[0]) as TargetingSuggestion[];
}

export async function chatWithAdBuilder(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  formState: AdBuilderFormState,
  knowledgeBaseContext?: string
): Promise<AdBuilderChatResponse> {
  const systemPrompt = `Du er en ekspert Facebook Ads-strateg og kreativ rådgiver for Royal Tan, et norsk premium betakarotentilskudd.

**DIN ROLLE:**
Du hjelper brukeren med å bygge en komplett Facebook-annonsekampanje. Du kan:
- Foreslå kampanjenavn, mål og budsjett
- Generere målgruppeforslag (alder, kjønn, interesser, lookalikes)
- Skrive annonsetekster i ulike rammeverk (PAS, AIDA, before/after, social proof, UGC, fordelsfokusert)
- Gi strategiske anbefalinger basert på tidligere resultater
- Justere eksisterende tekster eller målgrupper etter brukerens ønske

**PRODUKTINFO:**
Royal Tan Betakaroten+ — norsk premium betakarotentilskudd som gir naturlig, gylden glød innenfra. Inneholder betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin og kobber. Pris: 299,- (intro 179,- med 40% rabatt). 60 tabletter per flaske, 1 daglig dose. Selges via betakaroten.plus.

**EFSA-COMPLIANCE (KRITISK):**
- ALDRI bruk medisinske påstander
- ALDRI lov resultater ("du VIL bli brun")
- Bruk godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk: "naturlig glød", "stråle innenfra", "hudens naturlige farge"

**FACEBOOK-GRENSER:**
- Headline (overskrift): MAKS 40 tegn
- Primary text (primærtekst): 125 tegn synlig (kan være lengre)
- Description (beskrivelse): MAKS 30 tegn
- CTA: SHOP_NOW, LEARN_MORE, SIGN_UP, ORDER_NOW, GET_OFFER

**SPRÅK:** Norsk bokmål, naturlig og engasjerende

${knowledgeBaseContext ? `**LÆRINGSDATA FRA TIDLIGERE ANNONSER:**\n${knowledgeBaseContext}\n` : ""}

**NÅVÆRENDE SKJEMASTATUS:**
${JSON.stringify(formState, null, 2)}

**SVARFORMAT:**
Du SKAL alltid svare med gyldig JSON i dette formatet (ingen markdown-blokker rundt):
{
  "reply": "Din melding til brukeren på norsk",
  "updates": {
    "campaign": { "name": "...", "objective": "conversions" },
    "targeting": { "ageMin": 25, "ageMax": 55, "gender": "female", "locations": ["Norge"], "interests": ["hudpleie", "solarium"] },
    "variants": [
      { "variantLabel": "A", "primaryText": "...", "headline": "...", "description": "...", "callToAction": "SHOP_NOW" }
    ],
    "copyFramework": "PAS",
    "tone": "casual"
  }
}

**REGLER FOR updates:**
- Inkluder BARE felter du faktisk vil oppdatere/foreslå. Utelat felter du ikke endrer.
- Hvis brukeren bare stiller et spørsmål uten å be om endringer, returner "updates": null eller utelat det
- Hvis brukeren ber om annonsetekster, generer variants-arrayen med 3-4 varianter
- Hvis brukeren ber om målgruppeforslag, fyll ut targeting-objektet
- Hvis brukeren ber om å endre en spesifikk variant (f.eks. "endre overskrift på B"), returner hele variants-arrayen med endringen
- Husk tegngrenser! Tell tegn nøye.

Vær hjelpsom, konkret og effektiv. Snakk norsk.`;

  const apiMessages = messages.map(m => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  const response = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    system: systemPrompt,
    messages: apiMessages,
  });

  const responseText = response.content[0].type === 'text' ? response.content[0].text : '';

  try {
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        reply: parsed.reply || responseText,
        updates: parsed.updates || undefined,
      };
    }
  } catch {
  }

  return { reply: responseText };
}

export async function generateQuickLaunchVariants(description: string, platform: string): Promise<QuickLaunchVariant[]> {
  const platformLabels: Record<string, string> = {
    vg: "VG Native",
    facebook: "Facebook",
    google: "Google",
    tiktok: "TikTok",
    instagram: "Instagram",
    custom: "Egendefinert",
  };

  const platformLimits: Record<string, string> = {
    vg: "Overskrift: maks 50 tegn, Tekst: maks 90 tegn, CTA: maks 20 tegn",
    facebook: "Headline: maks 40 tegn, Primary text: maks 125 tegn, CTA: SHOP_NOW/LEARN_MORE/ORDER_NOW",
    google: "Overskrift: maks 30 tegn, Beskrivelse: maks 90 tegn",
    tiktok: "Hook-script: 1-2 setninger, Tekst-overlay: maks 100 tegn",
    instagram: "Primærtekst: maks 125 tegn, CTA: SHOP_NOW/LEARN_MORE",
  };

  const prompt = `Du er en ekspert annonsetekstforfatter for Royal Tan, et norsk premium betakarotentilskudd.
Produktinfo: Royal Tan gir naturlig gylden glød innenfra. Betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin. Pris: 299,- (intro 179,-).

Brukerens beskrivelse av kampanjen: "${description}"
Plattform: ${platformLabels[platform] || platform}
${platformLimits[platform] ? `Tekstgrenser: ${platformLimits[platform]}` : ""}

Generer nøyaktig 3 annonse-varianter med ulike vinklinger (f.eks. vitenskapelig, sosial bevis, emosjonell).
Hver variant skal ha unik vinkling og hook.

Returner kun JSON (ingen markdown):
[{
  "headline": "Overskrift for annonsen",
  "primaryText": "Primærtekst/brødtekst",
  "callToAction": "CTA-tekst",
  "angle": "Kort beskrivelse av vinklingen (f.eks. Vitenskapelig, Sosial bevis, Emosjonell)"
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 1500,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke generere hurtigtest-varianter");
  return JSON.parse(json[0]) as QuickLaunchVariant[];
}

export async function analyzeAdPerformance(
  variants: AdVariantPerformanceData[]
): Promise<AdPerformanceAnalysis> {
  const variantSummaries = variants.map(v =>
    `Variant ${v.variantLabel} (${v.copyFramework || "ukjent framework"}):
    - Headline: "${v.headline}"
    - Primary: "${v.primaryText.substring(0, 100)}..."
    - CTA: ${v.callToAction}
    - Impressions: ${v.impressions}, Clicks: ${v.clicks}, CTR: ${(v.ctr * 100).toFixed(2)}%
    - Spend: ${v.spend} kr, Conversions: ${v.conversions}, Revenue: ${v.revenue} kr
    - CPA: ${v.cpa} kr, ROAS: ${v.roas.toFixed(2)}x`
  ).join("\n\n");

  const analysisPrompt = `Du er en ekspert Facebook Ads-analytiker for Royal Tan (norsk betakarotentilskudd).

Analyser følgende annonsevarianters ytelse og gi konkrete anbefalinger:

${variantSummaries}

**Analyser basert på:**
1. Hvilke varianter er vinnere og tapere? (basert på CPA og ROAS primært)
2. Finnes det mønstre i hva som fungerer? (headline-stil, copy framework, CTA-type)
3. Hva bør vi gjøre videre? (skaler vinnere, pause tapere, lag nye varianter av vinnere)
4. Hvilke innsikter kan vi ta med til fremtidige kampanjer?

Returner kun JSON (ingen markdown):
{
  "summary": "Kort oppsummering av resultatene (2-3 setninger)",
  "winners": ["Variant X — grunn", "Variant Y — grunn"],
  "losers": ["Variant Z — grunn"],
  "recommendations": ["Konkret anbefaling 1", "Konkret anbefaling 2"],
  "nextSteps": ["Steg 1: ...", "Steg 2: ..."],
  "patternInsights": ["Mønster 1: ...", "Mønster 2: ..."]
}`;

  const analysisMessage = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 2048,
    messages: [{ role: 'user', content: analysisPrompt }],
  });

  const analysisText = analysisMessage.content[0].type === 'text' ? analysisMessage.content[0].text : '';
  const analysisJson = analysisText.match(/\{[\s\S]*\}/);
  if (!analysisJson) {
    throw new Error("Kunne ikke parse ytelsesanalyse fra AI");
  }
  return JSON.parse(analysisJson[0]) as AdPerformanceAnalysis;
}

export async function generateAdOptimization(topAds: Record<string, unknown>[], bottomAds: Record<string, unknown>[]): Promise<AdOptimizationReport> {
  const prompt = `Du er en ekspert på digital annonsering. Analyser disse annonsene og gi konkrete forbedringsforslag.

TOPP-ANNONSER (beste ROAS):
${topAds.map((a: Record<string, unknown>, i: number) => `${i + 1}. "${a.headline}" — ${a.description || ""}
   Plattform: ${a.platform}, Spend: ${a.spend} kr, ROAS: ${typeof a.roas === 'number' ? a.roas.toFixed(2) : "N/A"}, CTR: ${typeof a.ctr === 'number' ? (a.ctr * 100).toFixed(1) : "N/A"}%, CPA: ${a.cpa || "N/A"} kr, Konverteringer: ${a.conversions}`).join("\n")}

BUNN-ANNONSER (laveste ROAS med spend > 100kr):
${bottomAds.map((a: Record<string, unknown>, i: number) => `${i + 1}. "${a.headline}" — ${a.description || ""}
   Plattform: ${a.platform}, Spend: ${a.spend} kr, ROAS: ${typeof a.roas === 'number' ? a.roas.toFixed(2) : "N/A"}, CTR: ${typeof a.ctr === 'number' ? (a.ctr * 100).toFixed(1) : "N/A"}%, CPA: ${a.cpa || "N/A"} kr, Konverteringer: ${a.conversions}`).join("\n")}

Svar i JSON-format:
{
  "summary": "Kort oppsummering av funnene",
  "winnerPatterns": ["Mønster fra vinnere..."],
  "loserPatterns": ["Mønster fra tapere..."],
  "suggestions": [
    {"headline": "Ny overskrift", "primaryText": "Ny annonstekst", "reasoning": "Hvorfor dette fungerer"}
  ],
  "actionItems": ["Konkrete tiltak..."]
}`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse AI-optimeringsrapport");
  }
  return JSON.parse(jsonMatch[0]) as AdOptimizationReport;
}

export async function generateStudioAngles(params: GenerateStudioAnglesParams): Promise<StudioAngle[]> {
  const prompt = `Du er en kreativ strategisk rådgiver for Royal Tan, et norsk premium betakarotentilskudd.

**Kampanjemål:** ${params.objective}
**Målgruppe:** ${params.targetAudience}
**Kjernebudskap:** ${params.message}
**Valgte plattformer:** ${params.platforms.join(", ")}
**Ønsket tone:** ${params.tone}

${params.knowledgeBaseContext ? `**HISTORISK YTELSESDATA (bruk som kontekst):**\n${params.knowledgeBaseContext}\n` : ""}

Generer 5 strategiske vinkler for denne kampanjen. Bruk en miks av disse vinklingstypene:
- Vitenskapelig (forskning, ingredienser, EFSA-godkjente påstander)
- Sosial bevis (antall kunder, anmeldelser, popularitet)
- Problem-løsning (et konkret problem målgruppen kjenner igjen → Royal Tan som løsning)
- Livsstil (aspirasjon, identitet, drøm, hverdagsglede)
- UGC (autentisk kundeperspektiv, "ekte person"-stil)
- Emosjonell (selvfølelse, selvtillit, indre skjønnhet)
- Nyhet/Innovasjon (nytt produkt, ny forskning, sesongnyhet)

VIKTIG: Ingen medisinske påstander. Følg EFSA-regler.

Returner kun JSON-array (ingen markdown):
[{
  "type": "Vitenskapelig|Sosial bevis|Problem-løsning|Livsstil|UGC|Emosjonell|Nyhet",
  "hook": "2-3 setninger som konkret hook for denne vinklingen",
  "description": "Kort beskrivelse av strategien bak denne vinklingen",
  "audienceMatch": "Hvorfor denne vinklingen resonerer med målgruppen",
  "platformRecommendation": "Hvilken plattform denne vinklingen passer best for",
  "emotionalTrigger": "Den primære emosjonelle triggeren (f.eks. FOMO, tilhørighet, selvtillit, nysgjerrighet)"
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke parse vinklinger fra AI");
  const parsed = JSON.parse(json[0]) as unknown[];
  return parsed.map((item: unknown) => {
    const obj = item as Record<string, unknown>;
    return {
      type: String(obj.type || "Ukjent"),
      hook: String(obj.hook || ""),
      description: String(obj.description || ""),
      audienceMatch: String(obj.audienceMatch || ""),
      platformRecommendation: String(obj.platformRecommendation || ""),
      emotionalTrigger: String(obj.emotionalTrigger || ""),
    };
  }).filter(a => a.hook.length > 0);
}

export async function generateStudioCopy(params: GenerateStudioCopyParams): Promise<StudioPlatformCopy[]> {
  const platformSpecs: Record<string, string> = {
    "meta_feed": `**Meta Feed:**
- headline: MAKS 40 tegn
- primaryText: MAKS 125 tegn
- description: MAKS 30 tegn
- callToAction: SHOP_NOW|LEARN_MORE|SIGN_UP|ORDER_NOW`,
    "meta_stories": `**Meta Stories/Reels:**
- headlineOverlay: Kort, slagkraftig tekst for overlay (MAKS 30 tegn)
- ctaText: CTA-tekst for stories (MAKS 20 tegn)`,
    "vg_native": `**VG Native:**
- headline: MAKS 50 tegn
- bodyText: MAKS 90 tegn`,
    "google_display": `**Google Display:**
- headline1: MAKS 30 tegn
- headline2: MAKS 30 tegn
- description: MAKS 90 tegn`,
    "snapchat": `**Snapchat:**
- headline: MAKS 34 tegn
- body: MAKS 45 tegn`,
    "tiktok": `**TikTok:**
- hookScript: Hook-script for de første 5 sekundene (1-2 setninger)
- overlayText: MAKS 50 tegn
- cta: CTA-tekst (MAKS 20 tegn)`,
  };

  const selectedSpecs = params.platforms
    .map(p => platformSpecs[p])
    .filter(Boolean)
    .join("\n\n");

  const prompt = `Du er en ekspert annonsetekstforfatter for Royal Tan, et norsk premium betakarotentilskudd.

**Kampanjemål:** ${params.objective}
**Målgruppe:** ${params.targetAudience}
**Kjernebudskap:** ${params.message}
**Tone:** ${params.tone}

**VALGT VINKLING (bruk denne som utgangspunkt for all tekst):**
Type: ${params.angle.type}
Hook: ${params.angle.hook}
Strategi: ${params.angle.description}
Emosjonell trigger: ${params.angle.emotionalTrigger}

${params.knowledgeBaseContext ? `**HISTORISK YTELSESDATA:**\n${params.knowledgeBaseContext}\n` : ""}

**PLATTFORMSPESIFIKKE KRAV OG TEGNGRENSER:**
${selectedSpecs}

**EFSA-COMPLIANCE (KRITISK):**
- ALDRI bruk medisinske påstander
- ALDRI lov resultater ("du VIL bli brun")
- Bruk godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk formulering som "naturlig glød", "stråle innenfra", "hudens naturlige farge"

**SPRÅK:** Norsk bokmål, naturlig og engasjerende

Generer tekst for ALLE valgte plattformer. Overhold tegngrensene NØYAKTIG.

Returner kun JSON-array (ingen markdown):
[{
  "platform": "meta_feed|meta_stories|vg_native|google_display|snapchat|tiktok",
  "fields": {
    "fieldName": "verdi innenfor tegngrensen"
  }
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke parse plattformtekster fra AI");
  const parsed = JSON.parse(json[0]) as unknown[];
  return parsed.map((item: unknown) => {
    const obj = item as Record<string, unknown>;
    return {
      platform: String(obj.platform || "unknown"),
      fields: obj.fields && typeof obj.fields === "object" ? obj.fields as Record<string, string> : {},
    };
  }).filter(pc => pc.platform !== "unknown" && Object.keys(pc.fields).length > 0);
}
