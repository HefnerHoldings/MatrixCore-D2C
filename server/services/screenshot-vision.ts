import OpenAI from "openai";
import type { ParsedAdRow } from "./paste-parser";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export interface ScreenshotParseResult {
  success: boolean;
  rows: ParsedAdRow[];
  platform?: string;
  errors: string[];
}

export async function parseScreenshotWithVision(imageBase64: string, mimeType: string): Promise<ScreenshotParseResult> {
  if (!process.env.OPENAI_API_KEY) {
    return { success: false, rows: [], errors: ["OPENAI_API_KEY er ikke konfigurert"] };
  }

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 4096,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `Du er en ekspert på å lese data fra skjermbilder av annonseplattformer (Facebook Ads Manager, Google Ads, TikTok Ads, etc.).

Ekstraher følgende data fra skjermbildet:
- Kampanjenavn (campaign)
- Visninger (impressions) 
- Klikk (clicks)
- Kostnad/spend i kroner (spend) — returner som øre (multipliser med 100)
- Konverteringer (conversions)
- Dato hvis synlig (date i YYYY-MM-DD format)
- Plattform hvis gjenkjennbar (platform: "meta", "google", "tiktok", "snapchat")

Returner ALLTID et gyldig JSON-objekt med denne strukturen:
{
  "platform": "meta" | "google" | "tiktok" | "snapchat" | null,
  "rows": [
    {
      "campaign": "Kampanjenavn",
      "impressions": 1000,
      "clicks": 50,
      "spend": 15000,
      "conversions": 5,
      "date": "2025-04-15"
    }
  ]
}

Viktig:
- spend skal være i øre (hele kroner * 100)
- Tall uten desimaler skal være heltall
- Hvis du ikke finner en verdi, bruk 0
- Dato er valgfri, utelat feltet hvis ikke synlig
- Prøv å identifisere plattformen fra UI-designet`,
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Les tallene fra dette skjermbildet av en annonseplattform og returner strukturerte data som JSON.",
            },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${imageBase64}`,
                detail: "high",
              },
            },
          ],
        },
      ],
    });

    const content = response.choices[0]?.message?.content || "";

    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { success: false, rows: [], errors: ["AI kunne ikke finne strukturerte data i bildet"] };
    }

    const parsed = JSON.parse(jsonMatch[0]);

    if (!parsed.rows || !Array.isArray(parsed.rows)) {
      return { success: false, rows: [], errors: ["AI returnerte ugyldig format"] };
    }

    const rows: ParsedAdRow[] = parsed.rows.map((row: any) => ({
      campaign: String(row.campaign || "Ukjent kampanje"),
      impressions: Math.round(Number(row.impressions) || 0),
      clicks: Math.round(Number(row.clicks) || 0),
      spend: Math.round(Number(row.spend) || 0),
      conversions: Math.round(Number(row.conversions) || 0),
      date: row.date || undefined,
      platform: parsed.platform || undefined,
    }));

    return {
      success: rows.length > 0,
      rows,
      platform: parsed.platform || undefined,
      errors: rows.length === 0 ? ["Ingen rader funnet i bildet"] : [],
    };
  } catch (error: any) {
    console.error("[ScreenshotVision] Error:", error.message);
    return {
      success: false,
      rows: [],
      errors: [`AI-analyse feilet: ${error.message}`],
    };
  }
}
