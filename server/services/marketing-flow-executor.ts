// Task #1999 (S-3) — Felles eksekvering av marketing-flows for en gitt
// liste kunde-id-er. Brukes både fra `/api/admin/marketing/flows/:id/run`-
// route-handleren (manuell kjøring) og fra segment-trigger-dispatchen
// (automatisk kjøring når kunder enter/exit-er et segment).
//
// Walken speiler den eksisterende inline-versjonen i
// `marketing-orchestration.ts`, men i denne v1 hopper vi over edge-
// graf-traversering og betingelses/splitt-noder for trigger-startede
// flows og kjører bare epost/sms/push-noder i node-array-rekkefølge.
// Dette er bevisst konservativt: trigger-flows i praksis er korte
// "velkommen"/"farvel"-sekvenser, og full graf-runner er allerede
// dekket av den manuelle "Kjør nå"-knappen.

import { db } from "../db";
import { customers, marketingFlows, automationFlows, pushSubscriptions } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import webpush from "web-push";

type FlowNode = { id: string; kind: string; config?: Record<string, unknown> };
type FlowDef = { nodes?: FlowNode[]; edges?: Array<{ from: string; to: string; branch?: string }> };

interface SendStats {
  email: { ok: number; failed: number; skipped: number };
  sms: { ok: number; failed: number; skipped: number };
  push: { ok: number; failed: number; skipped: number };
}

const emptyStats = (): SendStats => ({
  email: { ok: 0, failed: 0, skipped: 0 },
  sms: { ok: 0, failed: 0, skipped: 0 },
  push: { ok: 0, failed: 0, skipped: 0 },
});

async function sendOnePush(endpoint: string, p256dh: string, auth: string, payload: { title: string; body: string; url?: string }): Promise<{ ok: boolean; error?: string }> {
  try {
    await webpush.sendNotification({ endpoint, keys: { p256dh, auth } } as any, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function runMarketingFlowForRecipients(
  flowId: string,
  customerIds: string[],
): Promise<{ ok: boolean; recipients: number; stats: SendStats; error?: string }> {
  if (customerIds.length === 0) {
    return { ok: true, recipients: 0, stats: emptyStats() };
  }
  const [flow] = await db.select().from(marketingFlows).where(eq(marketingFlows.id, flowId)).limit(1);
  if (!flow) return { ok: false, recipients: 0, stats: emptyStats(), error: "flow_not_found" };
  if (!flow.isActive && flow.status !== "active") {
    return { ok: false, recipients: 0, stats: emptyStats(), error: "flow_not_active" };
  }

  const def = (flow.definition as FlowDef | null) ?? {};
  const nodes: FlowNode[] = Array.isArray(def.nodes) ? def.nodes! : [];
  const sendNodes = nodes.filter((n) => n.kind === "epost" || n.kind === "sms" || n.kind === "push");
  if (sendNodes.length === 0) {
    return { ok: true, recipients: customerIds.length, stats: emptyStats() };
  }

  const stats = emptyStats();

  for (const cid of customerIds) {
    const [cust] = await db.select().from(customers).where(eq(customers.id, cid)).limit(1);
    if (!cust) continue;

    for (const node of sendNodes) {
      const cfg = (node.config ?? {}) as Record<string, unknown>;
      try {
        if (node.kind === "epost") {
          if (!cust.email) { stats.email.skipped += 1; continue; }
          const r = await (await import("../email")).sendGenericEmail({
            to: cust.email,
            recipientName: [cust.firstName, cust.lastName].filter(Boolean).join(" ") || undefined,
            subject: String(cfg.subject ?? flow.name),
            html: cfg.html as string | undefined,
            text: cfg.text as string | undefined,
            type: "marketing_segment_trigger",
          });
          if (r.ok) stats.email.ok += 1; else stats.email.failed += 1;
        } else if (node.kind === "sms") {
          if (!cust.phone) { stats.sms.skipped += 1; continue; }
          const r = await (await import("../sms")).sendGenericSms({
            to: cust.phone,
            body: String(cfg.body ?? ""),
            recipientName: [cust.firstName, cust.lastName].filter(Boolean).join(" ") || undefined,
            type: "marketing_segment_trigger",
          });
          if (r.ok) stats.sms.ok += 1; else stats.sms.failed += 1;
        } else if (node.kind === "push") {
          const subs = await db
            .select()
            .from(pushSubscriptions)
            .where(and(eq(pushSubscriptions.customerId, cid), eq(pushSubscriptions.isActive, true)))
            .limit(5);
          if (subs.length === 0) { stats.push.skipped += 1; continue; }
          let sentOk = false;
          for (const s of subs) {
            const r = await sendOnePush(s.endpoint, s.p256dh, s.auth, {
              title: String(cfg.title ?? flow.name),
              body: String(cfg.body ?? ""),
              url: cfg.url as string | undefined,
            });
            if (r.ok) { sentOk = true; break; }
          }
          if (sentOk) stats.push.ok += 1; else stats.push.failed += 1;
        }
      } catch (err) {
        const ch = node.kind === "epost" ? "email" : node.kind as "sms" | "push";
        stats[ch].failed += 1;
        console.warn(`[marketing-flow-executor] send ${ch} failed for ${cid}:`, err);
      }
    }
  }

  await db
    .update(marketingFlows)
    .set({ lastRunAt: new Date(), updatedAt: new Date() })
    .where(eq(marketingFlows.id, flowId));

  const totalFailed = stats.email.failed + stats.sms.failed + stats.push.failed;
  return { ok: totalFailed === 0, recipients: customerIds.length, stats };
}

/**
 * Task #1999 (S-3, code-review fix) — recipient-scoped eksekvering av en
 * automation flow for en eksplisitt liste kunde-id-er.
 *
 * VIKTIG: dette er ALTERNATIVET til `runAutomationFlowNow(flowId)` som
 * matcher mot flowens egen audience-regel og kjører for ALLE som matcher.
 * Når trigger-en kommer fra et segment-event ("kunde X enter-et segment Y")
 * skal vi BARE sende til den ene kunden — ellers blir hver liten segment-
 * delta en bred bulk-send.
 */
export async function runAutomationFlowForRecipients(
  flowId: string,
  customerIds: string[],
): Promise<{ ok: boolean; recipients: number; stats: SendStats; error?: string }> {
  if (customerIds.length === 0) return { ok: true, recipients: 0, stats: emptyStats() };
  const [flow] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
  if (!flow) return { ok: false, recipients: 0, stats: emptyStats(), error: "automation_flow_not_found" };
  if (!flow.isActive) return { ok: false, recipients: 0, stats: emptyStats(), error: "automation_flow_not_active" };

  const nodes: FlowNode[] = Array.isArray(flow.nodes as any) ? (flow.nodes as any) : [];
  // Automation-flow-noder bruker `type` (ikke `kind`) for node-typen, så vi
  // normaliserer til en felles representasjon.
  const sendNodes: FlowNode[] = nodes
    .map((n: any) => ({ id: n.id, kind: n.type ?? n.kind, config: n.config ?? n.data ?? {} }))
    .filter((n) => n.kind === "epost" || n.kind === "email" || n.kind === "sms" || n.kind === "push");
  if (sendNodes.length === 0) return { ok: true, recipients: customerIds.length, stats: emptyStats() };

  const stats = emptyStats();
  for (const cid of customerIds) {
    const [cust] = await db.select().from(customers).where(eq(customers.id, cid)).limit(1);
    if (!cust) continue;
    for (const node of sendNodes) {
      const cfg = node.config ?? {};
      const isEmail = node.kind === "epost" || node.kind === "email";
      try {
        if (isEmail) {
          if (!cust.email) { stats.email.skipped += 1; continue; }
          const r = await (await import("../email")).sendGenericEmail({
            to: cust.email,
            recipientName: [cust.firstName, cust.lastName].filter(Boolean).join(" ") || undefined,
            subject: String(cfg.subject ?? flow.name),
            html: cfg.html as string | undefined,
            text: cfg.text as string | undefined,
            type: "automation_segment_trigger",
          });
          if (r.ok) stats.email.ok += 1; else stats.email.failed += 1;
        } else if (node.kind === "sms") {
          if (!cust.phone) { stats.sms.skipped += 1; continue; }
          const r = await (await import("../sms")).sendGenericSms({
            to: cust.phone,
            body: String(cfg.body ?? ""),
            recipientName: [cust.firstName, cust.lastName].filter(Boolean).join(" ") || undefined,
            type: "automation_segment_trigger",
          });
          if (r.ok) stats.sms.ok += 1; else stats.sms.failed += 1;
        } else if (node.kind === "push") {
          const subs = await db
            .select()
            .from(pushSubscriptions)
            .where(and(eq(pushSubscriptions.customerId, cid), eq(pushSubscriptions.isActive, true)))
            .limit(5);
          if (subs.length === 0) { stats.push.skipped += 1; continue; }
          let sentOk = false;
          for (const s of subs) {
            const r = await sendOnePush(s.endpoint, s.p256dh, s.auth, {
              title: String(cfg.title ?? flow.name),
              body: String(cfg.body ?? ""),
              url: cfg.url as string | undefined,
            });
            if (r.ok) { sentOk = true; break; }
          }
          if (sentOk) stats.push.ok += 1; else stats.push.failed += 1;
        }
      } catch (err) {
        const ch = isEmail ? "email" : (node.kind as "sms" | "push");
        stats[ch].failed += 1;
        console.warn(`[automation-flow-executor] send ${ch} failed for ${cid}:`, err);
      }
    }
  }

  await db
    .update(automationFlows)
    .set({ lastRunAt: new Date(), updatedAt: new Date() })
    .where(eq(automationFlows.id, flowId));

  const totalFailed = stats.email.failed + stats.sms.failed + stats.push.failed;
  return { ok: totalFailed === 0, recipients: customerIds.length, stats };
}
