import type { Express } from "express";
import OpenAI from "openai";
import { getFaqs, topicToCategoryMap, calculateFaqMatchScore, type FaqItem, type FaqBrandContext } from "../../shared/faq-data";
import { resolveFrontBrand } from "../services/front-brand";

const LOCAL_MATCH_THRESHOLD = 0.35;

function findLocalMatches(question: string, topic: string, faqs: FaqItem[]): { faqIndex: number; score: number; faq: FaqItem }[] {
  const relevantCategories = topicToCategoryMap[topic] || Object.values(topicToCategoryMap).flat();

  const scored = faqs
    .map((faq, index) => ({
      faqIndex: index,
      score: calculateFaqMatchScore(question, faq),
      faq,
      categoryMatch: relevantCategories.includes(faq.category),
    }))
    .filter(item => item.categoryMatch || topic === "other")
    .map(item => ({
      ...item,
      score: item.categoryMatch ? item.score * 1.2 : item.score,
    }))
    .sort((a, b) => b.score - a.score);

  return scored.filter(s => s.score >= LOCAL_MATCH_THRESHOLD);
}

async function aiMatchFaq(question: string, topic: string, faqs: FaqItem[], brandName: string): Promise<{
  matched: boolean;
  faqIndex: number | null;
  aiSuggestion: string | null;
}> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { matched: false, faqIndex: null, aiSuggestion: "Vi fant ikke et eksakt svar i FAQ-en vår. Kontakt oss gjerne direkte, så hjelper vi deg." };
  }

  const openai = new OpenAI({ apiKey });

  const faqList = faqs
    .map((faq, i) => `[${i}] Spørsmål: "${faq.question}" — Svar: "${faq.answer}" (kategori: ${faq.category})`)
    .join("\n");

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 300,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `Du er en kundeservice-assistent for ${brandName}. Svar alltid på norsk. Svar KUN med JSON.`
        },
        {
          role: "user",
          content: `En kunde spør: "${question}"
Kundens valgte tema: ${topic}

Her er FAQ-svarene våre:
${faqList}

Oppgave: Finn det mest relevante FAQ-svaret for kundens spørsmål. 

Svar i JSON-format:
- Hvis et FAQ-svar er relevant: {"matched": true, "faqIndex": <nummer>, "aiSuggestion": "<kort, vennlig melding på norsk som forklarer at dette svaret kan hjelpe>"}
- Hvis ingen FAQ-svar passer: {"matched": false, "faqIndex": null, "aiSuggestion": "<kort, vennlig melding på norsk om at vi ikke fant svar i FAQ>"}`
        }
      ]
    });

    const text = response.choices[0]?.message?.content || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        matched: !!parsed.matched,
        faqIndex: parsed.faqIndex !== undefined ? parsed.faqIndex : null,
        aiSuggestion: parsed.aiSuggestion || null,
      };
    }
  } catch (err: any) {
    console.error("[FAQ-AI] OpenAI Error:", err.message);
  }

  return { matched: false, faqIndex: null, aiSuggestion: null };
}

export function registerSupportRoutes(app: Express) {
  app.post("/api/support/faq-match", async (req, res) => {
    try {
      const { question, topic, frontId } = req.body;

      if (!question || typeof question !== "string" || question.trim().length < 3) {
        return res.status(400).json({ error: "Spørsmålet må være minst 3 tegn" });
      }
      if (!topic || typeof topic !== "string") {
        return res.status(400).json({ error: "Tema er påkrevd" });
      }

      const brand = await resolveFrontBrand(frontId);
      
      let supportEmail = "support@vitapura.com";
      try {
        const url = new URL(brand.brandUrl);
        supportEmail = `support@${url.hostname.replace(/^www\./, '')}`;
      } catch (e) {}

      const ctx: FaqBrandContext = {
        brandName: brand.brandName,
        supportEmail,
        returnAddress: `${brand.brandName}, Direct House Arendal AS, Bjørumsvegen 15, 4820 Froland`,
        returnFee: "150 kr",
      };

      const faqs = getFaqs(ctx);
      const localMatches = findLocalMatches(question.trim(), topic, faqs);

      if (localMatches.length > 0 && localMatches[0].score >= 0.5) {
        const best = localMatches[0];
        return res.json({
          matched: true,
          faqIndex: best.faqIndex,
          faqQuestion: best.faq.question,
          faqAnswer: best.faq.answer,
          aiSuggestion: null,
          method: "local",
        });
      }

      const aiResult = await aiMatchFaq(question.trim(), topic, faqs, brand.brandName);

      if (aiResult.matched && aiResult.faqIndex !== null && aiResult.faqIndex >= 0 && aiResult.faqIndex < faqs.length) {
        const matchedFaq = faqs[aiResult.faqIndex];
        return res.json({
          matched: true,
          faqIndex: aiResult.faqIndex,
          faqQuestion: matchedFaq.question,
          faqAnswer: matchedFaq.answer,
          aiSuggestion: aiResult.aiSuggestion,
          method: "ai",
        });
      }

      return res.json({
        matched: false,
        faqIndex: null,
        faqQuestion: null,
        faqAnswer: null,
        aiSuggestion: aiResult.aiSuggestion || "Vi fant dessverre ikke svar på dette i vår FAQ. Du kan kontakte oss direkte nedenfor.",
        method: aiResult.matched ? "ai" : "none",
      });
    } catch (err: any) {
      console.error("[FAQ-Match] Error:", err.message);
      return res.status(500).json({ error: "Intern feil" });
    }
  });
}

