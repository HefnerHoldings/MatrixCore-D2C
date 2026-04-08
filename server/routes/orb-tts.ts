import { Router, type Express } from "express";
import OpenAI from "openai";
import { logger } from "../logger";
import { requireAdmin } from "../auth";

const router = Router();

router.use(requireAdmin);

const ALLOWED_VOICES = new Set(["alloy", "echo", "fable", "onyx", "nova", "shimmer"]);

router.post("/speak", async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    const { text, voice = "onyx" } = req.body as { text: string; voice?: string };

    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Tekst er påkrevd" });
    }

    const safeVoice = ALLOWED_VOICES.has(voice) ? voice : "onyx";
    const truncated = text.substring(0, 4096);

    const openai = new OpenAI({ apiKey });

    const response = await openai.audio.speech.create({
      model: "tts-1-hd",
      voice: safeVoice as "alloy" | "echo" | "fable" | "onyx" | "nova" | "shimmer",
      input: truncated,
      response_format: "mp3",
    });

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-cache");

    const buffer = Buffer.from(await response.arrayBuffer());
    res.send(buffer);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbTTS", `TTS error: ${msg}`);
    res.status(500).json({ error: "Feil ved talesyntese" });
  }
});

export function registerOrbTtsRoutes(app: Express) {
  app.use("/api/orb", router);
}
