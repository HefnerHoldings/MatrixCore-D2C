// Task #2981 — E-post-signal-adapter med AI-klassifisering.
//
// Erstatter fase-1-heuristikk (regex) med GPT-4o-klassifisering som
// returnerer { actionable, suggestedAssignee, urgency } per e-post.
// Lager inbox-oppgave med source_kind='email_action_required' kun for
// e-poster som faktisk krever handling (actionable=true). Én oppgave per
// e-post — ikke per mail-rad.

import OpenAI from "openai";
import { db } from "../../../db";
import { sql } from "drizzle-orm";
import { tasks } from "@shared/schema";
import { logger } from "../../../logger";

const TAG = "pm-agent/signals/email";

export interface SignalRunResult { scanned: number; created: number; errors: number }

interface AiClassification {
  actionable: boolean;
  suggestedAssignee: string | null;
  urgency: "low" | "medium" | "high";
  summary: string | null;
}

function openaiClientOrNull(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

async function classifyEmail(args: {
  subject: string;
  from: string;
  body: string;
}): Promise<AiClassification> {
  const client = openaiClientOrNull();

  if (!client) {
    logger.warn(TAG, "OPENAI_API_KEY ikke satt — faller tilbake til null-klassifisering");
    return { actionable: false, suggestedAssignee: null, urgency: "low", summary: null };
  }

  const systemPrompt = `Du er en AI-assistent som klassifiserer innkommende e-poster for et e-handelsteam.
Returner alltid valid JSON med nøyaktig disse feltene:
{
  "actionable": boolean,          // true hvis e-posten krever svar eller handling
  "suggestedAssignee": string | null,  // "support", "sales", "logistics", "accounting" eller null
  "urgency": "low" | "medium" | "high",
  "summary": string | null        // 1-setnings oppsummering av hva som må gjøres (norsk), eller null
}

Handlingskrevende e-poster: klager, reklamasjoner, spørsmål om ordre, tilbudsforespørsler,
fakturahenvendelser, ordrer som haster, leveringsproblemer, refusjonskrav.
Ikke handlingskrevende: nyhetsbrev, automatiske bekreftelser, spam, markedsføringsmail.`;

  const userPrompt = `Fra: ${args.from}
Emne: ${args.subject}
Innhold:
${args.body.slice(0, 3000)}`;

  try {
    const resp = await client.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 300,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    const raw = resp.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as Partial<AiClassification>;

    return {
      actionable: Boolean(parsed.actionable),
      suggestedAssignee: typeof parsed.suggestedAssignee === "string" ? parsed.suggestedAssignee : null,
      urgency: (["low", "medium", "high"].includes(parsed.urgency ?? "") ? parsed.urgency : "low") as AiClassification["urgency"],
      summary: typeof parsed.summary === "string" ? parsed.summary : null,
    };
  } catch (err) {
    logger.warn(TAG, `AI-klassifisering feilet: ${String(err)}`);
    return { actionable: false, suggestedAssignee: null, urgency: "low", summary: null };
  }
}

function urgencyToLabels(urgency: AiClassification["urgency"]): string[] {
  const base = ["epost"];
  if (urgency === "high") return [...base, "haster"];
  if (urgency === "medium") return [...base, "medium-prioritet"];
  return base;
}

export async function runEmailSignal(): Promise<SignalRunResult> {
  const result: SignalRunResult = { scanned: 0, created: 0, errors: 0 };
  try {
    const rows = (
      await db.execute(sql`
        SELECT id, tenant_id, from_address, to_address, subject, payload, created_at
        FROM resend_inbound_emails
        WHERE created_at > NOW() - INTERVAL '24 hours'
          AND id NOT IN (
            SELECT source_ref FROM tasks
            WHERE source_kind = 'email_action_required' AND source_ref IS NOT NULL
          )
        LIMIT 50
      `)
    ).rows as Array<{
      id: string;
      tenant_id: string | null;
      from_address: string | null;
      to_address: string | null;
      subject: string | null;
      payload: Record<string, unknown>;
      created_at: string;
    }>;

    result.scanned = rows.length;

    for (const row of rows) {
      try {
        const payload = row.payload ?? {};
        const subject = row.subject ?? String(payload.subject ?? "");
        const from = row.from_address ?? String((payload.from as Record<string, unknown> | undefined)?.email ?? payload.from_email ?? "ukjent");
        const body = String(payload.body ?? payload.text ?? payload.html ?? "");

        const classification = await classifyEmail({ subject, from, body });

        if (!classification.actionable) continue;

        const title = classification.summary
          ? classification.summary
          : `E-post fra ${from}: ${subject.slice(0, 180)}`;

        const tenantId = row.tenant_id ?? "system";

        await db.insert(tasks).values({
          tenantId,
          ownerUserId: classification.suggestedAssignee
            ? `team:${classification.suggestedAssignee}`
            : "system:pm-agent",
          title: title.slice(0, 255),
          description: body.slice(0, 2000),
          status: "todo",
          kind: "support",
          sourceKind: "email_action_required",
          sourceRef: row.id,
          sourceMeta: {
            from,
            subject,
            receivedAt: row.created_at,
            suggestedAssignee: classification.suggestedAssignee,
            urgency: classification.urgency,
          },
          labels: urgencyToLabels(classification.urgency),
        });

        result.created++;
      } catch (e) {
        result.errors++;
        logger.warn(TAG, `Klarte ikke ingeste mail ${row.id}: ${String(e)}`);
      }
    }
  } catch (e) {
    logger.info(TAG, `Skipper email-signal: ${String(e).slice(0, 200)}`);
  }
  return result;
}
