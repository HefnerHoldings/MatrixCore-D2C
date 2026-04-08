import { Router, type Express } from "express";
import OpenAI from "openai";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import multer from "multer";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

router.use(requireAdmin);

router.post("/transcribe", upload.single("audio"), async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    if (!req.file) {
      return res.status(400).json({ error: "Ingen lydfil mottatt" });
    }

    const openai = new OpenAI({ apiKey });

    const audioFile = new File([req.file.buffer], req.file.originalname || "audio.webm", {
      type: req.file.mimetype || "audio/webm",
    });

    const transcription = await openai.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-1",
      language: "no",
    });

    res.json({ text: transcription.text });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbTranscribe", `Transcribe error: ${msg}`);
    res.status(500).json({ error: "Feil ved transkripsjon" });
  }
});

export function registerOrbTranscribeRoutes(app: Express) {
  app.use("/api/orb", router);
}
