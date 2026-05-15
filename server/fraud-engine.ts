import crypto from 'crypto';
import { storage } from './storage';
import { db } from './db';
import { orders, customers, customerAddresses, fraudProfiles } from '@shared/schema';
import { eq, and, gte, ne, sql, desc } from 'drizzle-orm';
import { logger } from './logger';

export interface FraudCheckInput {
  phone: string;
  email: string;
  firstName: string;
  lastName: string;
  address: string;
  zipCode: string;
  city: string;
  ipAddress?: string;
  paymentMethod?: string;
  orderValue: number;
  visitorId?: string;
  vpnSuspected?: boolean;
}

export interface FraudCheckResult {
  score: number;
  flags: string[];
  shouldHold: boolean;
  details: Record<string, number>;
}

// Task #2380 — fallback hvis system_settings-oppslag feiler. Verdien matcher
// den tidligere hardkodede konstanten. Faktisk live-terskel hentes via
// `getFraudScoreThreshold()` (system_settings.fraud_score_threshold) med 30 s
// cache så admin kan justere uten restart.
const FRAUD_THRESHOLD_FALLBACK = 31;

export function normalizeEmail(email: string): string {
  if (!email) return '';
  let normalized = email.toLowerCase().trim();

  const atIdx = normalized.indexOf('@');
  if (atIdx === -1) return normalized;

  let localPart = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);

  const plusIdx = localPart.indexOf('+');
  if (plusIdx !== -1) {
    localPart = localPart.slice(0, plusIdx);
  }

  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    localPart = localPart.replace(/\./g, '');
  }

  return `${localPart}@${domain}`;
}

export function normalizeNorwegianAddress(address: string, zipCode: string, city: string): string {
  if (!address) return '';
  let norm = address.toLowerCase().trim();

  norm = norm.replace(/\b(gata|gaten|gate)\b/g, 'gt');
  norm = norm.replace(/\b(veien|vegen|vei|veg)\b/g, 'vn');
  norm = norm.replace(/\b(plassen|plass)\b/g, 'pl');
  norm = norm.replace(/\ballé(en)?\b/g, 'alle');
  norm = norm.replace(/\b(stien|sti)\b/g, 'st');
  norm = norm.replace(/\b(bakken|bakke)\b/g, 'bk');
  norm = norm.replace(/\b(torget|torg)\b/g, 'tg');
  norm = norm.replace(/\b(tunet|tun)\b/g, 'tn');

  norm = norm.replace(/\s+[huk]\d{2,4}\b/gi, '');
  norm = norm.replace(/\s+(leil|apt|boenhet)\s*\.?\s*\d+/gi, '');

  norm = norm.replace(/\s+/g, ' ').trim();

  const zip = (zipCode || '').replace(/\D/g, '').slice(0, 4).padStart(4, '0');
  const c = (city || '').toLowerCase().trim();

  return `${norm}|${zip}|${c}`;
}

export function computeAddressHash(address: string, zipCode: string, city: string): string {
  const normalized = normalizeNorwegianAddress(address, zipCode, city);
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export async function runFraudCheck(input: FraudCheckInput): Promise<FraudCheckResult> {
  const flags: string[] = [];
  const details: Record<string, number> = {};
  let score = 0;

  const customer = await storage.getCustomerByPhone(input.phone);
  if (customer?.isBlocked) {
    const pts = 100;
    score += pts;
    details['customer_blocked'] = pts;
    flags.push('Kunden er blokkert av administrator');
  }

  const addressHash = computeAddressHash(input.address, input.zipCode, input.city);
  const normalizedInputEmail = normalizeEmail(input.email);

  const [
    existingProfiles,
    recentOrders,
    addressMatches,
    phoneProfiles,
    emailProfiles,
  ] = await Promise.all([
    input.ipAddress ? storage.getFraudProfilesByIp(input.ipAddress) : Promise.resolve([]),
    storage.getRecentOrdersByPhone(input.phone, 24),
    storage.getAddressesByHash(addressHash),
    storage.getFraudProfilesByPhone(input.phone),
    storage.getFraudProfilesByEmail(input.email),
  ]);

  let emailProfilesNorm: any[] = [];
  if (emailProfiles.length === 0 && normalizedInputEmail !== input.email.toLowerCase().trim()) {
    try {
      const allActiveProfiles = await db.select().from(fraudProfiles)
        .where(and(eq(fraudProfiles.isActive, true)));
      emailProfilesNorm = allActiveProfiles.filter(p =>
        p.email && normalizeEmail(p.email) === normalizedInputEmail
      );
    } catch (err) {
      logger.warn("FraudEngine", "Failed to query normalized email profiles", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (phoneProfiles.length > 0) {
    const highSeverity = phoneProfiles.filter(p => p.severity === 'high' || p.severity === 'critical');
    if (highSeverity.length > 0) {
      const pts = 50;
      score += pts;
      details['known_fraud_phone'] = pts;
      flags.push(`Telefon flagget som svindel (${highSeverity[0].riskType})`);
    } else {
      const pts = 20;
      score += pts;
      details['flagged_phone'] = pts;
      flags.push(`Telefon har tidligere advarsler`);
    }
  }

  if (emailProfiles.length > 0 || emailProfilesNorm.length > 0) {
    const pts = 20;
    score += pts;
    details['flagged_email'] = pts;
    if (emailProfilesNorm.length > 0 && emailProfiles.length === 0) {
      flags.push(`E-post flagget via alias-matching (${normalizedInputEmail})`);
    } else {
      flags.push(`E-post flagget i svindelprofil`);
    }
  }

  if (existingProfiles.length > 0) {
    const pts = 25;
    score += pts;
    details['flagged_ip'] = pts;
    flags.push(`IP-adresse flagget i svindelprofil`);
  }

  if (recentOrders.length >= 3) {
    const pts = 30;
    score += pts;
    details['velocity_24h'] = pts;
    flags.push(`${recentOrders.length} ordrer siste 24 timer`);
  } else if (recentOrders.length >= 2) {
    const pts = 15;
    score += pts;
    details['velocity_24h'] = pts;
    flags.push(`${recentOrders.length} ordrer siste 24 timer`);
  }

  if (input.ipAddress) {
    try {
      const oneHourAgo = new Date();
      oneHourAgo.setMinutes(oneHourAgo.getMinutes() - 60);

      const ipOrders = await db.select().from(orders)
        .where(and(
          eq(orders.ipAddress, input.ipAddress),
          gte(orders.createdAt, oneHourAgo)
        ));

      if (ipOrders.length >= 5) {
        const pts = 35;
        score += pts;
        details['ip_velocity_60m'] = pts;
        flags.push(`IP-velocity: ${ipOrders.length} ordrer fra samme IP siste time`);
      } else if (ipOrders.length >= 3) {
        const pts = 20;
        score += pts;
        details['ip_velocity_60m'] = pts;
        flags.push(`IP-velocity: ${ipOrders.length} ordrer fra samme IP siste time`);
      }

      const uniquePhones = new Set(ipOrders.map(o => o.phone).filter(Boolean));
      uniquePhones.delete(input.phone);
      if (uniquePhones.size >= 1) {
        const pts = uniquePhones.size >= 2 ? 25 : 15;
        score += pts;
        details['ip_multi_identity'] = pts;
        flags.push(`IP brukt av ${uniquePhones.size + 1} forskjellige telefonnumre`);
      }

      const ipProfiles = await db.select().from(fraudProfiles)
        .where(and(
          eq(fraudProfiles.ipAddress, input.ipAddress),
          eq(fraudProfiles.isActive, true)
        ));
      const blockedOnIp = ipProfiles.filter(p => p.severity === 'high' || p.severity === 'critical');
      if (blockedOnIp.length > 0) {
        const pts = 30;
        score += pts;
        details['ip_shared_blocked'] = pts;
        flags.push(`IP delt med blokkert kunde (${blockedOnIp[0].phone || 'ukjent'})`);
      }
    } catch (err) {
      logger.warn("FraudEngine", "Failed IP velocity/identity check", { ip: input.ipAddress, error: err instanceof Error ? err.message : String(err) });
    }
  }

  const [orders30d, orders60d, orders90d] = await Promise.all([
    storage.getRecentOrdersByPhone(input.phone, 720),
    storage.getRecentOrdersByPhone(input.phone, 1440),
    storage.getRecentOrdersByPhone(input.phone, 2160),
  ]);

  const activeOrders30d = orders30d.filter(o => o.status !== 'cancelled' && o.status !== 'failed' && o.wooStatus !== 'cancelled');
  const activeOrders60d = orders60d.filter(o => o.status !== 'cancelled' && o.status !== 'failed' && o.wooStatus !== 'cancelled');
  const activeOrders90d = orders90d.filter(o => o.status !== 'cancelled' && o.status !== 'failed' && o.wooStatus !== 'cancelled');

  const active30 = activeOrders30d.length - recentOrders.filter(o => o.status !== 'cancelled' && o.status !== 'failed').length;
  const active60 = activeOrders60d.length - activeOrders30d.length;
  const active90 = activeOrders90d.length - activeOrders60d.length;

  if (active30 > 0) {
    const pts = 20;
    score += pts;
    details['subscription_30d'] = pts;
    flags.push(`Aktiv abonnent — ${activeOrders30d.length} bestilling(er) siste 30 dager`);
  } else if (active60 > 0) {
    const pts = 15;
    score += pts;
    details['subscription_60d'] = pts;
    flags.push(`Aktiv abonnent — ${activeOrders60d.length} bestilling(er) siste 60 dager`);
  } else if (active90 > 0) {
    const pts = 10;
    score += pts;
    details['subscription_90d'] = pts;
    flags.push(`Aktiv abonnent — ${activeOrders90d.length} bestilling(er) siste 90 dager`);
  }

  if (addressMatches.length > 0) {
    for (const addr of addressMatches) {
      if (addr.names) {
        try {
          const names: string[] = JSON.parse(addr.names);
          const currentName = `${input.firstName} ${input.lastName}`.trim().toLowerCase();
          const differentNames = names.filter(n => n.toLowerCase() !== currentName);
          if (differentNames.length > 0) {
            const pts = 40;
            score += pts;
            details['same_addr_diff_name'] = pts;
            flags.push(`Samme adresse, forskjellig navn: ${differentNames[0]}`);
            break;
          }
        } catch (err) {
          logger.warn("FraudEngine", "Failed to parse address names JSON", { error: err instanceof Error ? err.message : String(err) });
        }
      }
    }
  }

  try {
    const blockedCustomers = await db.select({ phone: customers.phone }).from(customers)
      .where(eq(customers.isBlocked, true));
    const blockedPhones = new Set(blockedCustomers.map(c => c.phone));

    if (!details['same_addr_diff_name']) {
      const addrOwners = await db.select({ phone: customerAddresses.phone }).from(customerAddresses)
        .where(eq(customerAddresses.addressHash, addressHash));
      const ownerPhones = new Set(addrOwners.map(a => a.phone));
      ownerPhones.delete(input.phone);

      for (const ownerPhone of ownerPhones) {
        if (blockedPhones.has(ownerPhone)) {
          const pts = 40;
          score += pts;
          details['addr_used_by_blocked'] = pts;
          flags.push(`Adresse tidligere brukt av blokkert kunde (${ownerPhone})`);
          break;
        }
      }
    }

    const addrProfileMatches = await db.select().from(fraudProfiles)
      .where(and(
        eq(fraudProfiles.addressHash, addressHash),
        eq(fraudProfiles.isActive, true),
        ne(fraudProfiles.phone, input.phone)
      ));
    if (addrProfileMatches.length > 0 && !details['addr_used_by_blocked']) {
      const pts = 35;
      score += pts;
      details['addr_matches_fraud_profile'] = pts;
      flags.push(`Adresse matcher blokkert svindelprofil (${addrProfileMatches[0].phone || 'ukjent'})`);
    }
  } catch (err) {
    logger.warn("FraudEngine", "Failed address/blocked-customer cross-check", { error: err instanceof Error ? err.message : String(err) });
  }

  const cancelledOrders = recentOrders.filter(o => o.status === 'cancelled' || o.wooStatus === 'cancelled');
  if (cancelledOrders.length >= 2) {
    const pts = 35;
    score += pts;
    details['repeated_cancellations'] = pts;
    flags.push(`${cancelledOrders.length} kansellerte ordrer nylig`);
  }

  const failedOrders = recentOrders.filter(o => o.status === 'failed');
  if (failedOrders.length >= 2) {
    const pts = 20;
    score += pts;
    details['repeated_failures'] = pts;
    flags.push(`${failedOrders.length} feilede ordrer nylig`);
  }

  if (input.vpnSuspected) {
    const pts = 15;
    score += pts;
    details['vpn_detected'] = pts;
    flags.push('VPN/proxy mistenkt (tidssone-mismatch)');
  }

  try {
    const { getCustomerHistoryByPhone } = await import('./customer-intelligence');
    const history = await getCustomerHistoryByPhone(input.phone);
    if (history) {
      if (history.riskLevel === 'critical') {
        const pts = 50;
        score += pts;
        details['woo_history_critical'] = pts;
        flags.push(`Kritisk kundehistorikk — ${history.cancelledOrders} kanselleringer, ${history.cancellationRate}% rate`);
      } else if (history.riskLevel === 'high') {
        const pts = 25;
        score += pts;
        details['woo_history_high'] = pts;
        flags.push(`Høyrisiko kundehistorikk (score: ${history.riskScore})`);
      }

      if ((history.cancellationRate || 0) >= 60 && !details['woo_history_critical']) {
        const pts = 20;
        score += pts;
        details['woo_cancellation_rate'] = pts;
        flags.push(`Høy kanselleringsrate fra royaltan.no (${history.cancellationRate}%)`);
      }

      if ((history.subscriptionRestartCount || 0) >= 2) {
        const pts = 30;
        score += pts;
        details['woo_subscription_churn'] = pts;
        flags.push(`Gjentatt abonnementssvindel (${history.subscriptionRestartCount} ganger)`);
      }

      if ((history.refundedOrders || 0) > 0) {
        const pts = 15;
        score += pts;
        details['woo_refund_history'] = pts;
        flags.push(`${history.refundedOrders} refunderte ordrer fra royaltan.no`);

        if (history.lastOrderDate) {
          const lastOrder = new Date(history.lastOrderDate);
          const daysSinceLastOrder = Math.floor((Date.now() - lastOrder.getTime()) / (1000 * 60 * 60 * 24));
          if (daysSinceLastOrder < 30) {
            const extraPts = 15;
            score += extraPts;
            details['woo_refund_reorder'] = extraPts;
            flags.push(`Ny bestilling ${daysSinceLastOrder} dager etter refund`);
          }
        }
      }
    }
  } catch (err) {
    logger.warn("FraudEngine", "Failed WooCommerce customer history check", { error: err instanceof Error ? err.message : String(err) });
  }

  score = Math.min(score, 100);

  let threshold = FRAUD_THRESHOLD_FALLBACK;
  try {
    const { getFraudScoreThreshold } = await import("./services/auto-tuning-config");
    threshold = await getFraudScoreThreshold();
  } catch (err) {
    logger.warn("FraudEngine", "kunne ikke lese fraud_score_threshold — bruker fallback", { error: String(err) });
  }

  return {
    score,
    flags,
    shouldHold: score >= threshold,
    details,
  };
}

export async function backfillNormalizedAddressHashes(): Promise<number> {
  try {
    const allAddresses = await db.select().from(customerAddresses);
    let updated = 0;
    for (const addr of allAddresses) {
      const newHash = computeAddressHash(addr.address, addr.zipCode, addr.city);
      if (newHash !== addr.addressHash) {
        await db.update(customerAddresses)
          .set({ addressHash: newHash, normalizedAddress: normalizeNorwegianAddress(addr.address, addr.zipCode, addr.city) })
          .where(eq(customerAddresses.id, addr.id));
        updated++;
      }
    }

    const allProfiles = await db.select().from(fraudProfiles).where(eq(fraudProfiles.isActive, true));
    for (const p of allProfiles) {
      if (p.addressHash) {
        continue;
      }
    }

    logger.info("AddressBackfill", `Updated ${updated}/${allAddresses.length} address hashes`);
    return updated;
  } catch (err) {
    logger.error("AddressBackfill", "Backfill failed", { error: err instanceof Error ? err.message : String(err) });
    return 0;
  }
}

export async function recordFraudSignal(
  phone: string,
  email: string,
  ipAddress: string | undefined,
  addressHash: string,
  riskType: string,
  severity: 'low' | 'medium' | 'high' | 'critical',
  source: string,
  wooOrderId?: string,
  details?: string,
): Promise<void> {
  await storage.createFraudProfile({
    phone,
    email,
    ipAddress: ipAddress || null,
    addressHash,
    source,
    wooOrderId: wooOrderId || null,
    riskType,
    severity,
    details: details || null,
    isActive: true,
  });
}

/**
 * Task #224 (T3): Resend-webhook rapporterer at en e-post bounce-et eller
 * markerte oss som spam. Vi anser det som et tidlig fraud-signal — spesielt
 * når det skjer på `order_confirmation` (kunden oppga ugyldig e-post).
 * Logger som fraud_profile-rad så Manuell QC og scoring tar det med.
 */
export async function recordBounceSignal(args: {
  orderId: string;
  kind: string;
  bounceType: "bounced" | "complained";
}): Promise<void> {
  try {
    const order = await storage.getOrderById(args.orderId);
    if (!order) return;
    const phoneNorm = order.phone || "";
    const emailNorm = normalizeEmail(order.email || "");
    const addressHash = order.address && order.zipCode && order.city
      ? computeAddressHash(order.address, order.zipCode, order.city)
      : "";
    // 'complained' (spam-flagging) er alvorligere enn 'bounced'.
    const severity: "low" | "medium" | "high" = args.bounceType === "complained" ? "high" : "medium";
    await recordFraudSignal(
      phoneNorm,
      emailNorm,
      undefined,
      addressHash,
      "email_delivery_failed",
      severity,
      `resend_webhook:${args.bounceType}`,
      order.wooOrderId ?? undefined,
      `${args.bounceType} på ${args.kind} for ordre ${order.wooOrderId ?? order.id}`,
    );
  } catch {
    // Ikke la feil her påvirke webhook-svaret — webhook-integrasjonen er
    // best-effort for fraud-signaler.
  }
}
