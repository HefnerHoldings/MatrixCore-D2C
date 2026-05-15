// Task #2439 — Pluggbar tagger-adapter for DAM.
//
// Adapter-mønster så vi kan bytte fra GPT-4o vision til CLIP eller en
// annen model uten å endre asset-uploader / tag-worker. Default-adapter
// er gpt-4o-vision; CLIP-stub-adapter brukes i tester og som fallback
// når OPENAI_API_KEY mangler. registerTaggerAdapter() lar tester pushe
// inn deterministiske mock-adaptere.
import OpenAI from "openai";
import { logger } from "../../logger";

const TAG = "DAM/TaggerAdapter";

export interface TaggerInput {
  imageUrl: string;       // absolutt URL eller /public-objects/...
  locale: string;         // mål-locale for alt-text
  productContext?: string;
}

export interface TaggerOutput {
  tags: string[];
  altText: string;
  // Embedding for semantisk søk; tom array hvis adapteren ikke produserer en.
  embedding: number[];
  embeddingModel: string;
  adapter: string;        // identifikator (gpt-4o-vision | clip-stub | ...)
}

export interface DamTaggerAdapter {
  name: string;
  isAvailable(): boolean;
  tag(input: TaggerInput): Promise<TaggerOutput>;
}

const registry = new Map<string, DamTaggerAdapter>();

export function registerTaggerAdapter(adapter: DamTaggerAdapter): void {
  registry.set(adapter.name, adapter);
}

export function getTaggerAdapter(name?: string): DamTaggerAdapter {
  if (name) {
    const found = registry.get(name);
    if (found) return found;
  }
  // Velg første tilgjengelige; fall tilbake til stub.
  for (const a of registry.values()) {
    if (a.isAvailable()) return a;
  }
  return clipStubAdapter;
}

// ---------------------------------------------------------------------
// CLIP-stub: deterministisk hash-basert embedding (256 dim) + tomme tags.
// Brukes i tester og når ingen ekte adapter er tilgjengelig — slik at
// pipelinen ikke krasjer i utviklingsmiljø uten OpenAI-nøkkel.
// ---------------------------------------------------------------------
function hashStringToVector(s: string, dim: number): number[] {
  const out = new Array<number>(dim).fill(0);
  for (let i = 0; i < s.length; i++) {
    out[i % dim] += s.charCodeAt(i);
  }
  // Normaliser til unit-vector så kosinus-likhet er meningsfull.
  let norm = 0;
  for (const v of out) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return out.map((v) => v / norm);
}

export const clipStubAdapter: DamTaggerAdapter = {
  name: "clip-stub",
  isAvailable: () => true,
  async tag(input) {
    return {
      tags: [],
      altText: "",
      embedding: hashStringToVector(input.imageUrl, 256),
      embeddingModel: "stub-hash-256",
      adapter: "clip-stub",
    };
  },
};

// ---------------------------------------------------------------------
// GPT-4o vision: produser tags + alt-text. Embedding hentes via separat
// text-embedding-3-small-kall på "tags + alt-text"-strengen — en enkel,
// rimelig tilnærming uten å laste opp bildet to ganger.
// ---------------------------------------------------------------------
function langName(locale: string): string {
  return locale === "nb" || locale === "no" ? "Norwegian (Bokmål)"
    : locale === "en" ? "English"
    : locale === "sv" ? "Swedish"
    : locale === "da" ? "Danish"
    : locale;
}

function absUrl(imageUrl: string): string {
  return imageUrl.startsWith("/")
    ? `${process.env.STOREFRONT_PUBLIC_URL ?? "http://localhost:5000"}${imageUrl}`
    : imageUrl;
}

export const gpt4oVisionAdapter: DamTaggerAdapter = {
  name: "gpt-4o-vision",
  isAvailable: () => Boolean(process.env.OPENAI_API_KEY),
  async tag(input) {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const fullUrl = absUrl(input.imageUrl);
    const resp = await client.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 400,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: `You analyze product photography. Reply with strict JSON: {"tags": string[], "alt_text": string}. tags = up to 12 single-word lowercase descriptors (objects, colors, scene, mood). alt_text in ${langName(input.locale)}, max 140 chars, describes the image for screen readers and SEO.`,
        },
        {
          role: "user",
          content: [
            { type: "text", text: input.productContext ? `Product context: ${input.productContext}` : "Analyze this image." },
            { type: "image_url", image_url: { url: fullUrl } },
          ],
        },
      ],
      response_format: { type: "json_object" },
    });
    const raw = resp.choices[0]?.message?.content ?? "";
    const parsed = JSON.parse(raw) as { tags?: unknown; alt_text?: unknown };
    const tags = Array.isArray(parsed.tags) ? parsed.tags.filter((t) => typeof t === "string").slice(0, 12) : [];
    const altText = typeof parsed.alt_text === "string" ? parsed.alt_text.slice(0, 140) : "";

    // Embedding fra tags + alt-text. Best-effort — feiler vi her,
    // returner tags uten embedding (worker tåler tom embedding).
    let embedding: number[] = [];
    let embeddingModel = "none";
    try {
      const text = `${tags.join(" ")} ${altText}`.trim();
      if (text) {
        const emb = await client.embeddings.create({ model: "text-embedding-3-small", input: text });
        embedding = emb.data[0]?.embedding ?? [];
        embeddingModel = "text-embedding-3-small";
      }
    } catch (err) {
      logger.warn(TAG, "Embedding-kall feilet", { err: String(err instanceof Error ? err.message : err).slice(0, 200) });
    }

    return { tags, altText, embedding, embeddingModel, adapter: "gpt-4o-vision" };
  },
};

// Auto-register default-adaptere ved modul-import.
registerTaggerAdapter(gpt4oVisionAdapter);
registerTaggerAdapter(clipStubAdapter);
