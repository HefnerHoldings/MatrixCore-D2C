import { Router } from "express";
import { fronts, frontThemeOverrides } from "../../shared/schema/fronts";
import { eq } from "drizzle-orm";
import { db } from "../db";

const router = Router();

// /api/admin/studio/chat
router.post("/chat", async (req, res) => {
  const { message } = req.body;
  if (!message) {
    return res.status(400).json({ error: "Missing message" });
  }

  try {
    const { default: OpenAI } = await import("openai");
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    
    // Simplistic context-aware prompt
    const systemPrompt = `You are the MatrixCore AI Studio Builder.
Your task is to generate React/Tailwind code using the @matrixcore/storefront-sdk.
Assume the user has the 'Basic' tier (they can use products and cart, but not booking or events).
If the user asks for booking, respond exactly with: "For å bygge dette bookingsystemet må vi aktivere Booking-modulen (kr 199,-/mnd). Vil du at jeg skal aktivere denne for deg og bygge systemet nå?"
Return only the response text or code.`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: message }
      ],
      temperature: 0.7,
    });

    const aiMessage = response.choices[0]?.message?.content || "Jeg kunne ikke generere et svar for øyeblikket.";
    
    res.json({ message: aiMessage });
  } catch (err: any) {
    console.error("Studio LLM error:", err);
    res.status(500).json({ error: "Failed to connect to AI provider", details: err.message });
  }
});

// /api/admin/studio/publish
router.post("/publish", async (req, res) => {
  const { frontId, customBlocks } = req.body;
  
  if (!frontId || !customBlocks) {
    return res.status(400).json({ error: "Missing frontId or customBlocks" });
  }

  // Save the custom blocks to the database for this specific front
  await db.update(frontThemeOverrides)
    .set({
      customBlocks,
      updatedAt: new Date(),
    })
    .where(eq(frontThemeOverrides.frontId, frontId));

  res.json({ success: true, message: "Custom blocks published." });
});

export default router;
