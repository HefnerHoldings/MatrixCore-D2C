// Task #735 — Splitt nattens lavt-lager-rapport pr. partner-front.
//
// Bygger og sender én lavt-lager-varsling pr. aktiv front i 06:xx Oslo-
// vinduet. Lager grupperes via `warehouses.front_id` (Task #717/#727):
//   - warehouses.front_id = X  → varsel til front X
//   - warehouses.front_id IS NULL → arves til default-fronten (eksisterende
//     bakoverkompatibel oppførsel)
//
// Mottakerlisten hentes fra `fronts`-tabellen i stedet for en hardkodet
// liste / generisk natt-rapport-abonnement, slik at en partner-front KUN
// får sine egne lavlager-varsler:
//   1. Front-kontakt (companyProfiles.email via fronts.companyProfileId)
//   2. Admin-eiere/redaktører tildelt fronten (front_users → users.email)
//   3. Aktive portal-brukere (partner-portal) med modul "varsler" som har
//      kampanje-grants på en kampanje med matching front_id, eller en
//      "unscoped" portal-bruker på default-fronten.
//
// Fallback: hvis vi ikke finner én eneste mottaker for en front, sendes
// rapporten til ADMIN_EMAIL slik at varselet aldri forsvinner stille.
//
// Per-SKU terskel hentes fra `product_inventory.low_stock_threshold` slik
// at varselet matcher den per-produkt-konfigurerte terskelen Woo synker.
// SKU-er uten product_inventory-rad faller tilbake til en konservativ
// terskel (≤ 5) for å unngå at varsel forsvinner for SKU-er som finnes på
// lager men ikke i product_inventory ennå.
//
// Idempotens via automation_runs (kind='low_stock_report', referenceId=
// frontId, ett innslag pr Oslo-dato). Selve jobben gates til Oslo-time
// === 6 (samme vindu som natt-rapporten) — `runHourlyTasks` kaller den
// hver time og den no-op'er utenfor vinduet.

import { logger } from "../logger";

const FALLBACK_LOW_STOCK_THRESHOLD = 5;
const SKU_LIMIT_PER_FRONT = 50;

interface LowStockSku {
  sku: string;
  productName: string | null;
  qty: number;
  threshold: number;
}

interface FrontLowStockReport {
  frontId: string;
  frontName: string;
  isDefault: boolean;
  lowSkus: LowStockSku[];
}

export interface LowStockReportResult {
  fronts: number;
  reportsBuilt: number;
  emailsSent: number;
  emailsFailed: number;
  skipped: number;
  noRecipients: number;
}

let lastLowStockReportRunDate: string | null = null;
let osloClockOverride: { osloDate: string; osloHour: number } | null = null;

type SendGenericEmailFn = (params: {
  to: string;
  subject: string;
  html?: string;
  text?: string;
  type?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  metadata?: Record<string, unknown>;
  frontId?: string | null;
}) => Promise<{ ok: boolean; error?: string }>;
let sendEmailOverride: SendGenericEmailFn | null = null;

function osloDateAndHour(): { osloDate: string; osloHour: number; osloWeekday: number } {
  if (osloClockOverride) {
    return { ...osloClockOverride, osloWeekday: 0 };
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  // Map weekday-kort til 0=søn..6=lør (matcher schemaets weeklyDay).
  const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const osloWeekday = wkMap[get("weekday")] ?? new Date().getUTCDay();
  return {
    osloDate: `${get("year")}-${get("month")}-${get("day")}`,
    osloHour: parseInt(get("hour"), 10),
    osloWeekday,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Henter SKU-er med samlet beholdning ≤ terskel for en spesifikk front.
 * Bruker per-SKU terskel fra product_inventory; faller tilbake til
 * FALLBACK_LOW_STOCK_THRESHOLD for SKU-er som ikke har product_inventory-
 * rad (typisk gamle/ukjente Woo-SKU-er).
 *
 * `warehouses.front_id IS NULL` arves til default-fronten ved
 * `includeNullFront=true` (sender da også null-warehouses inn i
 * default-front-rapporten).
 */
async function loadLowStockForFront(
  frontId: string,
  includeNullFront: boolean,
  minThresholdOverride: number | null,
  excludedSkus: string[] = [],
): Promise<LowStockSku[]> {
  const { db } = await import("../db");
  const { sql } = await import("drizzle-orm");

  // Aggreger pr SKU på tvers av lokasjoner som tilhører fronten. Bruk
  // COALESCE for å falle tilbake til konservativ terskel når
  // product_inventory ikke har rad for SKU-en. Task #1024: hvis fronten
  // har satt en `minThresholdOverride`, brukes GREATEST(per-sku, override)
  // som effektiv terskel — partneren får varsel tidligere uten at vi
  // dropper SKU-er med høyere per-sku-grense.
  // Task #1475: `excludedSkus` filtrerer ut SKU-er som bevisst kjøres tomme
  // (kampanje-SKU, utgående variant) slik at de ikke gir støy i varselet.
  const override = minThresholdOverride ?? 0;
  const normalizedExcluded = Array.from(
    new Set((excludedSkus ?? []).map((s) => (s ?? "").trim()).filter(Boolean)),
  );
  const excludedClause = normalizedExcluded.length > 0
    ? sql`AND s.sku NOT IN (${sql.join(normalizedExcluded.map((s) => sql`${s}`), sql`, `)})`
    : sql``;
  const rows = await db.execute(sql`
    SELECT
      s.sku AS sku,
      pi.product_name AS product_name,
      SUM(s.quantity)::int AS qty,
      GREATEST(
        COALESCE(pi.low_stock_threshold, ${FALLBACK_LOW_STOCK_THRESHOLD}),
        ${override}
      )::int AS threshold
    FROM stock_per_warehouse s
    JOIN warehouses w ON w.id = s.warehouse_id
    LEFT JOIN product_inventory pi ON pi.sku = s.sku
    WHERE w.is_active = true
      AND (
        w.front_id = ${frontId}
        OR (w.front_id IS NULL AND ${includeNullFront})
      )
      ${excludedClause}
    GROUP BY s.sku, pi.product_name, pi.low_stock_threshold
    HAVING SUM(s.quantity) <= GREATEST(
      COALESCE(pi.low_stock_threshold, ${FALLBACK_LOW_STOCK_THRESHOLD}),
      ${override}
    )
    ORDER BY SUM(s.quantity) ASC, s.sku ASC
    LIMIT ${SKU_LIMIT_PER_FRONT}
  `);
  type Row = { sku: string; product_name: string | null; qty: number; threshold: number };
  return (rows.rows as Row[]).map((r) => ({
    sku: r.sku,
    productName: r.product_name,
    qty: r.qty,
    threshold: r.threshold,
  }));
}

interface FrontRecipient {
  email: string;
  source: "front_contact" | "front_admin" | "portal_user" | "admin_fallback";
}

/**
 * Henter mottakere for en front fra `fronts`-tabellen og koblede tabeller:
 *   - companyProfiles.email (front-kontakt)
 *   - users.email via front_users (admin-eier/redaktør på fronten)
 *   - portalUsers.email med modul "varsler" og kampanje-grant som peker
 *     på en kampanje med matching front_id (partner-portal-bruker).
 *     På default-fronten regnes "unscoped" varsler-grant også som relevant.
 *
 * De-dupliseres på e-post (case-insensitive); første kilde vinner. Returnerer
 * tom liste hvis ingen treff — kalleren sender da til ADMIN_EMAIL.
 */
async function loadFrontRecipients(
  frontId: string,
  isDefault: boolean,
): Promise<FrontRecipient[]> {
  const { db } = await import("../db");
  const { eq, and, sql } = await import("drizzle-orm");
  const {
    fronts,
    companyProfiles,
    frontUsers,
    users,
    portalUsers,
    portalUserModules,
  } = await import("@shared/schema");

  const seen = new Map<string, FrontRecipient>();
  const add = (email: string | null | undefined, source: FrontRecipient["source"]) => {
    if (!email) return;
    const trimmed = email.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.set(key, { email: trimmed, source });
  };

  // 1) Front-kontakt via companyProfiles.email.
  try {
    const rows = await db.select({
      email: companyProfiles.email,
    }).from(fronts)
      .leftJoin(companyProfiles, eq(companyProfiles.id, fronts.companyProfileId))
      .where(eq(fronts.id, frontId))
      .limit(1);
    for (const r of rows) add(r.email, "front_contact");
  } catch (err) {
    logger.warn("LowStockReport", "Klarte ikke laste front-kontakt", {
      frontId, error: String(err),
    });
  }

  // 2) Admin-tildelinger pr. front (front_users → users).
  try {
    const rows = await db.select({
      email: users.email,
      active: users.active,
    }).from(frontUsers)
      .innerJoin(users, eq(users.id, frontUsers.userId))
      .where(eq(frontUsers.frontId, frontId));
    for (const r of rows) {
      if (r.active === false) continue;
      add(r.email, "front_admin");
    }
  } catch (err) {
    logger.warn("LowStockReport", "Klarte ikke laste front_users", {
      frontId, error: String(err),
    });
  }

  // 3) Partner-portal-brukere med "varsler"-modul og kampanje-grant på
  //    denne fronten. Default-fronten godtar også "unscoped" grants
  //    (campaignId = NULL) for å bevare gammel admin-bredde-oppførsel.
  try {
    if (isDefault) {
      const rows = await db.execute(sql`
        SELECT DISTINCT pu.email
        FROM portal_user_modules pum
        JOIN portal_users pu ON pu.id = pum.user_id
        LEFT JOIN ad_campaigns c ON c.id = pum.campaign_id
        WHERE pu.active = true
          AND pum.module = 'varsler'
          AND (
            pum.campaign_id IS NULL
            OR c.front_id = ${frontId}
          )
      `);
      for (const r of rows.rows as Array<{ email: string }>) {
        add(r.email, "portal_user");
      }
    } else {
      const rows = await db.execute(sql`
        SELECT DISTINCT pu.email
        FROM portal_user_modules pum
        JOIN portal_users pu ON pu.id = pum.user_id
        JOIN ad_campaigns c ON c.id = pum.campaign_id
        WHERE pu.active = true
          AND pum.module = 'varsler'
          AND c.front_id = ${frontId}
      `);
      for (const r of rows.rows as Array<{ email: string }>) {
        add(r.email, "portal_user");
      }
    }
  } catch (err) {
    logger.warn("LowStockReport", "Klarte ikke laste portal-mottakere", {
      frontId, error: String(err),
    });
  }

  return Array.from(seen.values());
}

/** Pure helper: bygger e-post-HTML for en lavlager-rapport. Eksportert
 *  for test-formål.
 *
 *  Task #1720: Hvis fronten har konfigurert `excludedSkus` (Task #1475),
 *  rendres en liten "Ekskludert"-fotnote nederst i mailen slik at
 *  mottakeren ser hvilke SKU-er som bevisst er holdt utenfor — uten
 *  fotnoten er det umulig å skille mellom "alt er fint" og "en
 *  utfasings-SKU er ekskludert".
 */
export function renderLowStockEmail(
  report: FrontLowStockReport,
  options: { excludedSkus?: string[] } = {},
): { subject: string; html: string } {
  const baseUrl = (process.env.PUBLIC_BASE_URL || "https://betakaroten.plus").replace(/\/+$/, "");
  const dateLabel = new Intl.DateTimeFormat("nb-NO", {
    timeZone: "Europe/Oslo", day: "2-digit", month: "long", year: "numeric",
  }).format(new Date());

  const rows = report.lowSkus.map((s) => `
    <tr>
      <td style="padding:6px 8px;color:#fafaf9;font-family:monospace;font-size:12px">${escapeHtml(s.sku)}</td>
      <td style="padding:6px 8px;color:#d6d3d1;font-size:12px">${escapeHtml(s.productName ?? "—")}</td>
      <td style="padding:6px 8px;text-align:right;color:#fafaf9;font-size:12px"><strong>${s.qty}</strong></td>
      <td style="padding:6px 8px;text-align:right;color:#a8a29e;font-size:12px">≤ ${s.threshold}</td>
    </tr>
  `).join("");

  const normalizedExcluded = Array.from(
    new Set((options.excludedSkus ?? []).map((s) => (s ?? "").trim()).filter(Boolean)),
  );
  const excludedSection = normalizedExcluded.length === 0
    ? ""
    : `
    <div style="margin-top:16px;padding:10px 12px;background:#0c0a09;border:1px solid #292524;font-size:11px;color:#a8a29e">
      <div style="font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:#78716c;margin-bottom:4px">Ekskludert</div>
      <div style="color:#d6d3d1;font-family:monospace;font-size:11px;line-height:1.6">${normalizedExcluded.map((s) => escapeHtml(s)).join(", ")}</div>
      <div style="margin-top:6px;font-size:10px;color:#78716c">Disse SKU-ene er bevisst holdt utenfor varselet. Juster lista i <a href="${escapeHtml(baseUrl)}/admin/lager" style="color:#D4AF37;text-decoration:none">Lager-fanen</a>.</div>
    </div>`;

  const subject = `[MatrixCORE] Lavt lager · ${escapeHtml(report.frontName)} · ${report.lowSkus.length} SKU`;
  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:640px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Lavt-lager-varsel</div>
    <h1 style="margin:0 0 4px 0;font-size:18px;color:#fafaf9">${escapeHtml(report.frontName)}</h1>
    <div style="font-size:11px;color:#78716c;margin-bottom:16px">${escapeHtml(dateLabel)} · ${report.lowSkus.length} SKU under terskel</div>
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr>
        <th style="text-align:left;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">SKU</th>
        <th style="text-align:left;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">Produkt</th>
        <th style="text-align:right;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">Beholdning</th>
        <th style="text-align:right;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">Terskel</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p style="margin:16px 0 0 0;color:#a8a29e;font-size:11px">
      Bestill påfyll fra <a href="${escapeHtml(baseUrl)}/admin/lager" style="color:#D4AF37;text-decoration:none">Lager-konsollen</a>.
    </p>${excludedSection}
    <hr style="border:none;border-top:1px solid #292524;margin:24px 0 12px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk lavt-lager-varsel pr. front. Lager uten front-tilhørighet rapporteres til default-fronten.</div>
  </div>
</body></html>`;
  return { subject, html };
}

/** Bygger og sender daglig lavt-lager-varsel pr. aktiv front. Trygg å
 *  kalle flere ganger pr. dag — automation_runs-rad pr. (front, oslo-
 *  dato) er idempotens-lås. Gates til Oslo-time === 6 for å treffe
 *  06:00-vinduet (matcher daily-night-report). */
export async function processLowStockReport(): Promise<LowStockReportResult> {
  const result: LowStockReportResult = {
    fronts: 0,
    reportsBuilt: 0,
    emailsSent: 0,
    emailsFailed: 0,
    skipped: 0,
    noRecipients: 0,
  };

  const { osloDate, osloHour, osloWeekday } = osloDateAndHour();

  try {
    const { db } = await import("../db");
    const { sql, and, eq, gte } = await import("drizzle-orm");
    const { fronts, automationRuns, frontAlertSettingsSchema, DEFAULT_FRONT_LOW_STOCK_ALERT } = await import("@shared/schema");

    const activeFronts = await db.select({
      id: fronts.id,
      name: fronts.name,
      isDefault: fronts.isDefault,
      alertSettings: fronts.alertSettings,
    }).from(fronts)
      .where(eq(fronts.isActive, true));

    result.fronts = activeFronts.length;
    const adminEmail = process.env.ADMIN_EMAIL ?? null;

    for (const front of activeFronts) {
      const isDefault = front.isDefault === true;

      // Task #1024 — Per-front varslings-konfig. Tom/manglende verdi
      // faller tilbake til `DEFAULT_FRONT_LOW_STOCK_ALERT` (06:00 daglig).
      // Ugyldig konfig logges men tar ikke ned jobben — vi bruker default.
      let lowStockCfg = DEFAULT_FRONT_LOW_STOCK_ALERT;
      try {
        const parsed = frontAlertSettingsSchema.parse(front.alertSettings ?? {});
        lowStockCfg = parsed.lowStock;
      } catch (err) {
        logger.warn("LowStockReport", `Ugyldig alert_settings for ${front.name} — bruker default`, {
          frontId: front.id, error: String(err),
        });
      }

      // Hopp av hvis fronten har skrudd av varslene helt.
      if (lowStockCfg.frequency === "off") {
        result.skipped++;
        continue;
      }

      // Time-vindu pr. front (default 6).
      if (osloHour !== lowStockCfg.osloHour) {
        result.skipped++;
        continue;
      }

      // Ukentlig: kjør kun på valgt ukedag.
      if (lowStockCfg.frequency === "weekly" && osloWeekday !== lowStockCfg.weeklyDay) {
        result.skipped++;
        continue;
      }

      // Cooldown: én rapport pr. (front, oslo-dato) for daily; for weekly
      // sjekker vi 6 dager bakover slik at en ekstra hourly-tikk ikke
      // dupliserer.
      const cooldownHours = lowStockCfg.frequency === "weekly" ? 6 * 24 + 23 : 23;
      const since = new Date(Date.now() - cooldownHours * 60 * 60 * 1000);
      const existing = await db.select({ id: automationRuns.id })
        .from(automationRuns)
        .where(and(
          eq(automationRuns.kind, "low_stock_report"),
          eq(automationRuns.frontId, front.id),
          gte(automationRuns.startedAt, since),
        ))
        .limit(1);
      if (existing.length > 0) {
        result.skipped++;
        continue;
      }

      let lowSkus: LowStockSku[];
      try {
        lowSkus = await loadLowStockForFront(
          front.id,
          isDefault,
          lowStockCfg.minThresholdOverride,
          lowStockCfg.excludedSkus,
        );
      } catch (err) {
        logger.error("LowStockReport", `Lager-aggregat feilet for ${front.name}`, { error: String(err) });
        await db.insert(automationRuns).values({
          kind: "low_stock_report",
          referenceId: front.id,
          frontId: front.id,
          status: "failed",
          errorMessage: String(err),
          details: { osloDate },
        });
        continue;
      }

      // Stille natt: ingenting under terskel — registrér en "skipped"-rad
      // for revisjonsspor, men send INGEN e-post. Mottakerne skal kun
      // bli forstyrret når det faktisk er noe å gjøre.
      if (lowSkus.length === 0) {
        result.skipped++;
        await db.insert(automationRuns).values({
          kind: "low_stock_report",
          referenceId: front.id,
          frontId: front.id,
          status: "skipped",
          details: {
            osloDate,
            frontName: front.name,
            reason: "no_low_stock",
          },
        });
        await db.execute(sql`
          UPDATE automation_runs
          SET finished_at = NOW()
          WHERE kind = 'low_stock_report'
            AND reference_id = ${front.id}
            AND finished_at IS NULL
        `);
        continue;
      }

      result.reportsBuilt++;

      // Mottakerliste fra fronts-tabellen.
      let recipients = await loadFrontRecipients(front.id, isDefault);
      let usedFallback = false;
      if (recipients.length === 0) {
        result.noRecipients++;
        if (adminEmail) {
          recipients = [{ email: adminEmail, source: "admin_fallback" }];
          usedFallback = true;
          logger.warn("LowStockReport", `Ingen mottakere for ${front.name} — faller tilbake til ADMIN_EMAIL`);
        } else {
          logger.warn("LowStockReport", `Ingen mottakere for ${front.name} og ingen ADMIN_EMAIL — varsel kastes`);
        }
      }

      const { subject, html } = renderLowStockEmail({
        frontId: front.id,
        frontName: front.name,
        isDefault,
        lowSkus,
      }, { excludedSkus: lowStockCfg.excludedSkus ?? [] });

      const sendGenericEmail = sendEmailOverride
        ?? (await import("../email")).sendGenericEmail;
      let sent = 0;
      let failed = 0;
      for (const rcpt of recipients) {
        try {
          const r = await sendGenericEmail({
            to: rcpt.email,
            subject,
            html,
            type: "low_stock_report",
            relatedEntityType: "front",
            relatedEntityId: front.id,
            frontId: front.id,
            metadata: {
              osloDate,
              frontName: front.name,
              skuCount: lowSkus.length,
              recipientSource: rcpt.source,
            },
          });
          if (r.ok) sent++;
          else {
            failed++;
            logger.warn("LowStockReport", "E-post feilet", {
              front: front.name, to: rcpt.email, error: r.error,
            });
          }
        } catch (err) {
          failed++;
          logger.warn("LowStockReport", "E-post kastet", {
            front: front.name, to: rcpt.email, error: String(err),
          });
        }
      }
      result.emailsSent += sent;
      result.emailsFailed += failed;

      try {
        await db.insert(automationRuns).values({
          kind: "low_stock_report",
          referenceId: front.id,
          frontId: front.id,
          status: failed > 0 && sent === 0 ? "failed" : "completed",
          errorMessage: failed > 0 ? `${failed} e-post(er) feilet` : null,
          details: {
            osloDate,
            frontName: front.name,
            skuCount: lowSkus.length,
            // Topp-N SKU-er for historikk; full liste i e-posten.
            skus: lowSkus.slice(0, 20).map((s) => ({ sku: s.sku, qty: s.qty, threshold: s.threshold })),
            excludedSkus: lowStockCfg.excludedSkus ?? [],
            recipientCount: recipients.length,
            recipientSources: recipients.map((r) => r.source),
            usedAdminFallback: usedFallback,
            sent,
            failed,
            subject,
            html,
          },
        });
        await db.execute(sql`
          UPDATE automation_runs
          SET finished_at = NOW()
          WHERE kind = 'low_stock_report'
            AND reference_id = ${front.id}
            AND finished_at IS NULL
        `);
      } catch (err) {
        logger.error("LowStockReport", "Kunne ikke lagre automation_runs-rad", {
          front: front.name, error: String(err),
        });
      }
    }

    // Task #1024 — pr-front cooldown ligger nå i automation_runs (sjekkes
    // pr. iterasjon over). Den globale `lastLowStockReportRunDate`-låsen
    // ville gjort det umulig for to fronter å varsles på ulike timer
    // samme dag, så den er fjernet.
    lastLowStockReportRunDate = osloDate;
    void lastLowStockReportRunDate;
    logger.info(
      "LowStockReport",
      `Ferdig: ${result.reportsBuilt}/${result.fronts} fronter med varsler, ${result.emailsSent} e-post sendt, ${result.emailsFailed} feilet, ${result.skipped} hoppet over, ${result.noRecipients} uten mottakere`,
    );
  } catch (err) {
    logger.error("LowStockReport", "Hoved-jobb feilet", { error: String(err) });
  }

  return result;
}

/** Test-only: nullstill in-process idempotens-flagget. */
export function __resetLowStockReportLastRun(): void {
  lastLowStockReportRunDate = null;
}

/** Test-only: overstyr Oslo-klokka slik at jobben kan trigges utenfor
 *  06:xx-vinduet i tester. Send `null` for å slå av overstyringen og
 *  falle tilbake til ekte klokke. */
export function __setLowStockReportOsloClockOverride(
  override: { osloDate: string; osloHour: number } | null,
): void {
  osloClockOverride = override;
}

/** Test-only: overstyr `sendGenericEmail`-implementasjonen slik at
 *  integrasjonstester kan fange e-post-payload uten ekte Resend-kall.
 *  Send `null` for å nullstille til prod-implementasjonen. */
export function __setLowStockReportSendEmailOverride(
  impl: SendGenericEmailFn | null,
): void {
  sendEmailOverride = impl;
}
