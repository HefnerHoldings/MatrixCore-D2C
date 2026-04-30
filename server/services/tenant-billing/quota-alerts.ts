// Task #486 — kvote-varsler. Sjekker hver fronts forbruk vs kvote og sender
// e-post til front-eier ved 80%, 95% og 100%. Idempotent via dedup-rad i
// `tenant_quota_alerts` (én rad per (front, metric, periode, terskel)).

import { db } from "../../db";
import { eq, and, inArray } from "drizzle-orm";
import {
  fronts,
  tenantQuotaAlerts,
  frontUsers,
  users,
  TENANT_USAGE_METRICS,
  TENANT_USAGE_METRIC_LABELS,
  TENANT_QUOTA_ALERT_THRESHOLDS,
  type TenantUsageMetric,
} from "@shared/schema";
import { logger } from "../../logger";
import { ensureDefaultPlans, getOrCreateSubscription, getPlanByCode, currentPeriod } from "./plans";
import { getUsageForPeriod } from "./meters";
import { sendGenericEmail } from "../../email";

const TAG = "TenantQuotaAlerts";

async function getOwnerEmails(frontId: string): Promise<string[]> {
  const grants = await db.select({ userId: frontUsers.userId, role: frontUsers.role })
    .from(frontUsers).where(eq(frontUsers.frontId, frontId));
  const ownerIds = grants.filter((g) => g.role === "owner").map((g) => g.userId);
  if (ownerIds.length === 0) return [];
  const rows = await db.select({ email: users.email, active: users.active })
    .from(users).where(and(inArray(users.id, ownerIds), eq(users.active, true)));
  return rows.map((r) => r.email).filter((e): e is string => Boolean(e));
}

function thresholdReached(used: number, quota: number, threshold: number): boolean {
  if (quota <= 0) return false;
  const pct = (used / quota) * 100;
  return pct >= threshold;
}

function alertSeverity(threshold: number): "info" | "warn" | "critical" {
  if (threshold >= 100) return "critical";
  if (threshold >= 95) return "warn";
  return "info";
}

function renderAlertHtml(args: {
  frontName: string;
  metricLabel: string;
  threshold: number;
  used: number;
  quota: number;
  period: string;
}): string {
  const sev = alertSeverity(args.threshold);
  const headerColor = sev === "critical" ? "#dc2626" : sev === "warn" ? "#f59e0b" : "#0ea5e9";
  const headline = args.threshold >= 100
    ? "Kvote-grense nådd"
    : `Kvote ${args.threshold}% brukt opp`;
  return `<!doctype html><html lang="nb"><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:32px;color:#0f172a">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e2e8f0;overflow:hidden">
<tr><td style="background:${headerColor};color:#fff;padding:16px 24px;font-weight:bold;font-size:16px">${headline}</td></tr>
<tr><td style="padding:24px">
  <p style="margin:0 0 12px">Front <strong>${args.frontName}</strong> har brukt <strong>${args.used.toLocaleString("nb-NO")}</strong> av kvoten på <strong>${args.quota.toLocaleString("nb-NO")}</strong> for <strong>${args.metricLabel}</strong> i perioden ${args.period}.</p>
  <p style="margin:0 0 16px;color:#475569">Når kvoten overskrides faktureres overstigning på neste plattform-faktura. Du kan oppgradere planen i admin-panelet under «Plattform-fakturering».</p>
  <p style="margin:0;color:#94a3b8;font-size:12px">Dette varselet sendes ved 80%, 95% og 100% av kvoten — én gang per måned per metric.</p>
</td></tr>
</table>
</body></html>`;
}

export interface QuotaAlertResult {
  checked: number;
  alertsSent: number;
  alertsSkipped: number;
}

export async function runQuotaAlertCheck(opts?: { period?: string }): Promise<QuotaAlertResult> {
  await ensureDefaultPlans();
  const period = opts?.period ?? currentPeriod();
  const result: QuotaAlertResult = { checked: 0, alertsSent: 0, alertsSkipped: 0 };

  const frontRows = await db.select().from(fronts).where(eq(fronts.isActive, true));
  for (const front of frontRows) {
    result.checked++;
    try {
      const sub = await getOrCreateSubscription(front.id);
      const plan = await getPlanByCode(sub.planCode);
      if (!plan) continue;
      const usageRows = await getUsageForPeriod(front.id, period);
      const usageMap = new Map<string, number>(usageRows.map((r) => [r.metric, Number(r.value)]));

      for (const metric of TENANT_USAGE_METRICS) {
        const quota = plan.limits[metric] ?? 0;
        if (quota <= 0) continue; // ubegrenset eller ikke målt
        const used = usageMap.get(metric) ?? 0;
        // Sjekk høyeste terskel som er nådd, men ikke allerede varslet
        for (const threshold of TENANT_QUOTA_ALERT_THRESHOLDS) {
          if (!thresholdReached(used, quota, threshold)) continue;
          // Allerede varslet?
          const [existing] = await db.select().from(tenantQuotaAlerts).where(and(
            eq(tenantQuotaAlerts.frontId, front.id),
            eq(tenantQuotaAlerts.metric, metric),
            eq(tenantQuotaAlerts.period, period),
            eq(tenantQuotaAlerts.threshold, threshold),
          ));
          if (existing) { result.alertsSkipped++; continue; }
          // Send mail
          const owners = await getOwnerEmails(front.id);
          let sentEmails: string[] = [];
          if (owners.length > 0) {
            const subject = `[${threshold === 100 ? "Grense nådd" : `${threshold}% kvote`}] ${TENANT_USAGE_METRIC_LABELS[metric]} — ${front.name}`;
            const html = renderAlertHtml({
              frontName: front.name,
              metricLabel: TENANT_USAGE_METRIC_LABELS[metric],
              threshold,
              used,
              quota,
              period,
            });
            for (const to of owners) {
              const { ok } = await sendGenericEmail({
                to,
                subject,
                html,
                type: "tenant_quota_alert",
                relatedEntityType: "front",
                relatedEntityId: front.id,
                metadata: { metric, threshold, period },
              });
              if (ok) sentEmails.push(to);
            }
          }
          // Skriv dedup-rad uavhengig av om mail gikk gjennom (unngå spam-loop)
          await db.insert(tenantQuotaAlerts).values({
            frontId: front.id,
            metric,
            period,
            threshold,
            usageValue: used,
            quotaValue: quota,
            notifiedEmails: sentEmails,
          }).onConflictDoNothing({
            target: [tenantQuotaAlerts.frontId, tenantQuotaAlerts.metric, tenantQuotaAlerts.period, tenantQuotaAlerts.threshold],
          });
          if (sentEmails.length > 0) result.alertsSent++;
          else result.alertsSkipped++;
        }
      }
    } catch (err) {
      logger.warn(TAG, "Front quota check failed", { frontId: front.id, error: String(err) });
    }
  }

  if (result.alertsSent > 0 || result.alertsSkipped > 0) {
    logger.info(TAG, `Quota check ${period}: ${result.alertsSent} alerts sent, ${result.alertsSkipped} skipped, ${result.checked} fronts checked`);
  }
  return result;
}
