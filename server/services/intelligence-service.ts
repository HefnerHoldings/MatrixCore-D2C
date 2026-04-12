import { storage } from "../storage";
import { db } from "../db";
import { orders, articles, contentPlans, customers, customerHistory, fraudProfiles } from "@shared/schema";
import { eq, sql, count, gte, and, desc } from "drizzle-orm";
import { createSubscriptionOrder } from "../woocommerce";
import { recordFraudSignal, computeAddressHash } from "../fraud-engine";
import { createPendingConversion as createPendingConversionFn } from "../delayed-conversion";
import { unblockFraudOrder } from "../routes/orders";
import Anthropic from "@anthropic-ai/sdk";
import crypto from "crypto";

export async function handleFraudReviewApprove(order: any, baseUrl: string) {
  if (!order.phone) {
    throw { statusCode: 400, message: "Ordre mangler telefonnummer, kan ikke godkjennes" };
  }
  const orderWithUtm = {
    firstName: order.firstName,
    lastName: order.lastName,
    address: order.address || '',
    zipCode: order.zipCode || '',
    city: order.city || '',
    email: order.email,
    phone: order.phone,
  };
  const wooResult = await createSubscriptionOrder(orderWithUtm);
  if (wooResult.success && wooResult.orderId) {
    await storage.updateOrderStatus(order.id, 'woo_created');
    await storage.updateOrderWooStatus(order.id, 'processing');
    await storage.markOrderFraudReviewed(order.id);
    unblockFraudOrder(order.id);
    await createPendingConversionFn({
      orderId: order.id,
      wooOrderId: wooResult.orderId.toString(),
      eventSourceUrl: `${baseUrl}/bestill`,
      email: order.email,
      phone: order.phone,
      firstName: order.firstName,
      lastName: order.lastName,
      city: order.city || undefined,
      zipCode: order.zipCode || undefined,
      clientIpAddress: order.ipAddress || undefined,
      clientUserAgent: order.userAgent || undefined,
      orderValue: order.orderValue || 228,
      fraudScore: order.fraudScore || 0,
      fraudBlocked: false,
    });
    return { success: true, action: 'approved' };
  } else {
    await storage.updateOrderStatus(order.id, 'woo_failed');
    try {
      const { createAdminNotification } = await import('../notifications');
      await createAdminNotification(
        'woo_error',
        `WooCommerce-feil ved godkjenning: ordre ${order.id}`,
        `Kunne ikke opprette ordre i WooCommerce etter svindelgodkjenning: ${wooResult.error || 'ukjent feil'}`,
        `/admin/system?sub=drift&orderId=${order.id}`,
      );
    } catch {}
    throw { statusCode: 500, message: wooResult.error || "WooCommerce-opprettelse feilet ved godkjenning" };
  }
}

export async function handleFraudReviewReject(order: any) {
  await storage.updateOrderStatus(order.id, 'cancelled');
  await storage.markOrderFraudReviewed(order.id);
  unblockFraudOrder(order.id);
  const pending = await storage.getPendingConversionByOrderId(order.id);
  if (pending) {
    await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: 'Fraud review rejected' });
  }
  if (order.phone) {
    await recordFraudSignal(
      order.phone,
      order.email,
      order.ipAddress || undefined,
      order.address && order.zipCode && order.city
        ? computeAddressHash(order.address, order.zipCode, order.city) : '',
      'admin_rejected',
      'high',
      'admin_review',
      order.wooOrderId || undefined,
      `Admin rejected order ${order.id}`,
    );
  }
  return { success: true, action: 'rejected' };
}

export async function processBulkOrderAction(orderIds: string[], action: string, baseUrl: string) {
  const results: { orderId: string; success: boolean; error?: string }[] = [];

  for (const orderId of orderIds) {
    try {
      const order = await storage.getOrderById(orderId);
      if (!order) {
        results.push({ orderId, success: false, error: "Ordre ikke funnet" });
        continue;
      }

      if (action === "approve") {
        if (order.status !== "fraud_held") {
          results.push({ orderId, success: false, error: "Ordre er ikke i svindelsjekk-status" });
          continue;
        }
        if (!order.phone) {
          results.push({ orderId, success: false, error: "Ordre mangler telefonnummer" });
          continue;
        }
        const orderWithUtm = {
          firstName: order.firstName,
          lastName: order.lastName,
          address: order.address || '',
          zipCode: order.zipCode || '',
          city: order.city || '',
          email: order.email,
          phone: order.phone,
        };
        const wooResult = await createSubscriptionOrder(orderWithUtm);
        if (wooResult.success && wooResult.orderId) {
          await storage.updateOrderStatus(order.id, 'woo_created');
          await storage.updateOrderWooStatus(order.id, 'processing');
          await storage.markOrderFraudReviewed(order.id);
          unblockFraudOrder(order.id);
          await createPendingConversionFn({
            orderId: order.id,
            wooOrderId: wooResult.orderId.toString(),
            eventSourceUrl: `${baseUrl}/bestill`,
            email: order.email,
            phone: order.phone,
            firstName: order.firstName,
            lastName: order.lastName,
            city: order.city || undefined,
            zipCode: order.zipCode || undefined,
            clientIpAddress: order.ipAddress || undefined,
            clientUserAgent: order.userAgent || undefined,
            orderValue: order.orderValue || 228,
            fraudScore: order.fraudScore || 0,
            fraudBlocked: false,
          });
          results.push({ orderId, success: true });
        } else {
          await storage.updateOrderStatus(order.id, 'woo_failed');
          results.push({ orderId, success: false, error: wooResult.error || "WooCommerce feilet" });
        }
      } else if (action === "reject") {
        if (order.status !== "fraud_held") {
          results.push({ orderId, success: false, error: "Ordre er ikke i svindelsjekk-status" });
          continue;
        }
        await storage.updateOrderStatus(order.id, 'cancelled');
        await storage.markOrderFraudReviewed(order.id);
        unblockFraudOrder(order.id);
        const pending = await storage.getPendingConversionByOrderId(order.id);
        if (pending) {
          await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: 'Bulk fraud review rejected' });
        }
        if (order.phone) {
          await recordFraudSignal(
            order.phone,
            order.email,
            order.ipAddress || undefined,
            order.address && order.zipCode && order.city
              ? computeAddressHash(order.address, order.zipCode, order.city) : '',
            'admin_rejected',
            'high',
            'admin_review',
            order.wooOrderId || undefined,
            `Bulk reject order ${order.id}`,
          );
        }
        results.push({ orderId, success: true });
      } else if (action === "retry") {
        if (order.status !== "woo_failed" && order.status !== "woo_failed_permanent") {
          results.push({ orderId, success: false, error: "Ordre har ikke feilet WooCommerce-status" });
          continue;
        }
        const orderData = {
          firstName: order.firstName,
          lastName: order.lastName,
          address: order.address || "",
          zipCode: order.zipCode || "",
          city: order.city || "",
          email: order.email,
          phone: order.phone,
          utmSource: order.utmSource,
          utmMedium: order.utmMedium,
          utmCampaign: order.utmCampaign,
          utmTerm: order.utmTerm,
          utmContent: order.utmContent,
          referrer: order.referrer,
          landingPage: order.landingPage,
          gclid: order.gclid,
          fbclid: order.fbclid,
        };
        const wooResult = await createSubscriptionOrder(orderData);
        if (wooResult.success && wooResult.orderId) {
          await storage.updateOrderStatus(order.id, "woo_created");
          await storage.updateOrderWooId(order.id, wooResult.orderId.toString());
          await createPendingConversionFn({
            orderId: order.id,
            wooOrderId: wooResult.orderId.toString(),
            eventSourceUrl: `${baseUrl}/bestill`,
            email: order.email,
            phone: order.phone,
            firstName: order.firstName,
            lastName: order.lastName,
            city: order.city || undefined,
            zipCode: order.zipCode || undefined,
            clientIpAddress: order.ipAddress || undefined,
            clientUserAgent: order.userAgent || undefined,
            orderValue: order.orderValue || 228,
            fraudScore: order.fraudScore || 0,
            fraudBlocked: false,
          });
          results.push({ orderId, success: true });
        } else {
          results.push({ orderId, success: false, error: wooResult.error || "WooCommerce feilet" });
        }
      }
    } catch (err: any) {
      console.error(`Bulk action error for order ${orderId}:`, err);
      results.push({ orderId, success: false, error: err.message || "Ukjent feil" });
    }
  }

  const successCount = results.filter(r => r.success).length;
  const failCount = results.filter(r => !r.success).length;
  return { results, summary: { total: orderIds.length, succeeded: successCount, failed: failCount } };
}

let badgeCache: { data: any; timestamp: number } | null = null;
const BADGE_CACHE_TTL = 30_000;

export async function getBadgeCounts() {
  if (badgeCache && Date.now() - badgeCache.timestamp < BADGE_CACHE_TTL) {
    return badgeCache.data;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [orderCount] = await db.select({ count: count() }).from(orders).where(
    and(eq(orders.status, 'pending'), gte(orders.createdAt, today))
  );
  const [fraudCount] = await db.select({ count: count() }).from(orders).where(
    eq(orders.status, 'fraud_held')
  );
  const [customerCount] = await db.select({ count: count() }).from(orders).where(
    gte(orders.createdAt, today)
  );
  const [reviewCount] = await db.select({ count: count() }).from(articles).where(
    eq(articles.reviewStatus, 'pending_review')
  );

  const result = {
    orders: orderCount?.count || 0,
    fraud: fraudCount?.count || 0,
    customers: customerCount?.count || 0,
    pendingReviews: reviewCount?.count || 0,
  };
  badgeCache = { data: result, timestamp: Date.now() };
  return result;
}

export async function getActionItems() {
  const pendingReviewArticles = await db.select({
    id: articles.id,
    title: articles.title,
    slug: articles.slug,
    createdAt: articles.createdAt,
    updatedAt: articles.updatedAt,
    categoryId: articles.categoryId,
  }).from(articles).where(
    eq(articles.reviewStatus, 'pending_review')
  ).orderBy(desc(articles.createdAt)).limit(10);

  const fraudHeldOrders = await db.select({
    id: orders.id,
    firstName: orders.firstName,
    lastName: orders.lastName,
    email: orders.email,
    phone: orders.phone,
    fraudScore: orders.fraudScore,
    fraudFlags: orders.fraudFlags,
    orderValue: orders.orderValue,
    createdAt: orders.createdAt,
  }).from(orders).where(
    and(
      eq(orders.status, 'fraud_held'),
      eq(orders.fraudReviewed, false)
    )
  ).orderBy(desc(orders.createdAt)).limit(10);

  const pendingContentPlans = await db.select({
    id: contentPlans.id,
    month: contentPlans.month,
    year: contentPlans.year,
    status: contentPlans.status,
    totalArticles: contentPlans.totalArticles,
    createdAt: contentPlans.createdAt,
  }).from(contentPlans).where(
    eq(contentPlans.status, 'draft')
  ).orderBy(desc(contentPlans.createdAt)).limit(5);

  return { pendingReviewArticles, fraudHeldOrders, pendingContentPlans };
}

export function mapVisitorProfile(p: any) {
  return {
    id: p.id,
    visitorId: p.visitorId,
    deviceType: p.os === 'Android' || p.os === 'iOS' ? (p.touchSupport ? 'mobile' : 'tablet') : 'desktop',
    screenResolution: p.screenWidth && p.screenHeight ? `${p.screenWidth}x${p.screenHeight}` : null,
    viewportSize: p.viewportWidth && p.viewportHeight ? `${p.viewportWidth}x${p.viewportHeight}` : null,
    pixelRatio: p.devicePixelRatio ? parseFloat(p.devicePixelRatio) : null,
    colorDepth: p.screenColorDepth,
    touchSupport: p.touchSupport,
    gpu: [p.gpuVendor, p.gpuRenderer].filter(Boolean).join(' — ') || null,
    browserName: p.browserName,
    browserVersion: p.browserVersion,
    osName: p.os,
    osVersion: p.osVersion,
    platform: p.platform,
    language: p.language,
    timezone: p.timezone,
    cookiesEnabled: p.cookiesEnabled,
    doNotTrack: p.doNotTrack,
    plugins: p.pluginCount != null ? `${p.pluginCount} plugins` : null,
    adBlocker: p.adBlocker,
    connectionType: p.connectionType,
    downlink: p.connectionDownlink ? parseFloat(p.connectionDownlink) : null,
    rtt: p.connectionRtt,
    cpuCores: p.cpuCores,
    deviceMemory: p.deviceMemory ? parseFloat(p.deviceMemory) : null,
    ipAddress: p.ipAddress,
    city: p.ipCity,
    region: p.ipRegion,
    country: p.ipCountry,
    ipTimezone: p.ipTimezone,
    latitude: p.ipLat ? parseFloat(p.ipLat) : null,
    longitude: p.ipLon ? parseFloat(p.ipLon) : null,
    isp: p.ipIsp,
    userAgent: p.userAgent,
    visitCount: p.visitCount,
    deviceBrand: p.deviceBrand,
    deviceModel: p.deviceModel,
    vpnSuspected: p.vpnSuspected,
    vpnReason: p.vpnReason,
    lastSeenAt: p.updatedAt,
    createdAt: p.createdAt,
  };
}

export async function generateCustomerInsights() {
  const stats = await storage.getCustomerStats();
  const customerList = await storage.getCustomers({ limit: 100 });
  const segments: Record<string, number> = {};
  customerList.forEach(c => {
    const seg = c.rfmSegment || 'unknown';
    segments[seg] = (segments[seg] || 0) + 1;
  });
  const topCustomers = customerList
    .filter(c => (c.totalRevenue || 0) > 0)
    .sort((a, b) => (b.totalRevenue || 0) - (a.totalRevenue || 0))
    .slice(0, 5)
    .map(c => ({ name: `${c.firstName || ''} ${c.lastName || ''}`.trim(), orders: c.totalOrders, revenue: c.totalRevenue || 0, segment: c.rfmSegment }));

  const anthropic = new Anthropic();
  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 800,
    messages: [{
      role: "user",
      content: `Du er en e-handelsanalytiker for Royal Tan (norsk kosttilskudd). Gi en kort kundeanalyse på norsk (maks 200 ord).

Data:
- Totalt: ${stats.total} kunder
- Champions: ${stats.champions}, Lojale: ${stats.loyal}, I fare: ${stats.atRisk}, Blokkert: ${stats.blocked}
- RFM-segmenter: ${JSON.stringify(segments)}
- Topp 5 kunder: ${JSON.stringify(topCustomers)}

Inkluder: 1) Oppsummering av kundebasen, 2) Anbefalinger for å beholde "at risk" kunder, 3) Vekstmuligheter. Bruk norsk.`
    }]
  });
  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  return { analysis: text, stats, segments };
}

export async function generateFraudInsights() {
  const profiles = await storage.getFraudProfiles({ limit: 50 });
  const highRiskOrders = await storage.getHighRiskOrders(20);
  const totalProfiles = profiles.length;
  const severityCounts: Record<string, number> = {};
  profiles.forEach(p => {
    const sev = p.severity || 'unknown';
    severityCounts[sev] = (severityCounts[sev] || 0) + 1;
  });
  const activeCount = profiles.filter(p => p.isActive).length;

  const riskTypeSummary: Record<string, number> = {};
  profiles.forEach(p => {
    if (p.riskType) {
      riskTypeSummary[p.riskType] = (riskTypeSummary[p.riskType] || 0) + 1;
    }
  });

  const anthropic = new Anthropic();
  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 800,
    messages: [{
      role: "user",
      content: `Du er en svindelanalytiker for Royal Tan (norsk kosttilskudd, faktura-betaling). Gi en svindelanalyse på norsk (maks 200 ord).

Data:
- ${totalProfiles} svindelprofiler, ${activeCount} aktive
- Alvorlighetsfordeling: ${JSON.stringify(severityCounts)}
- ${highRiskOrders.length} høyrisiko-ordrer
- Risikotyper: ${JSON.stringify(riskTypeSummary)}

Inkluder: 1) Risikovurdering, 2) Vanligste svindelmønstre, 3) Anbefalte tiltak. Bruk norsk.`
    }]
  });
  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  return { analysis: text, stats: { totalProfiles, activeCount, severityCounts, riskTypeSummary } };
}

export async function generateFraudAssessment(order: any, customerOrders: any[]) {
  const orderHistory = (customerOrders || []).map((o: any) => ({
    date: o.createdAt,
    name: `${o.firstName} ${o.lastName}`,
    address: `${o.address || ""}, ${o.zipCode || ""} ${o.city || ""}`.trim(),
    ip: o.ipAddress || "ukjent",
    score: o.fraudScore || 0,
    status: o.status || "ukjent",
    value: o.orderValue || 0,
    flags: o.fraudFlags || "ingen",
  }));

  const nameMismatch = new Set(orderHistory.map((o: any) => o.name.toLowerCase())).size > 1;
  const addrMismatch = new Set(orderHistory.map((o: any) => o.address.toLowerCase())).size > 1;
  const ipMismatch = new Set(orderHistory.map((o: any) => o.ip)).size > 1;

  const anthropic = new Anthropic();
  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1000,
    messages: [{
      role: "user",
      content: `Du er en svindelanalytiker for Royal Tan (norsk betakaroten-kosttilskudd, faktura-betaling, 228 kr/mnd).

Analyser denne spesifikke ordren og kundens historikk. Svar ALLTID med dette JSON-formatet (ingen annen tekst):
{
  "riskLevel": "lav" | "medium" | "høy" | "kritisk",
  "summary": "1-2 setninger oppsummering",
  "concerns": ["bekymring 1", "bekymring 2"],
  "recommendation": "godkjenn" | "avvis" | "undersøk nærmere",
  "reasoning": "Detaljert begrunnelse for anbefalingen (2-4 setninger)"
}

ORDRE UNDER VURDERING:
- Navn: ${order.firstName} ${order.lastName}
- Telefon: ${order.phone}
- E-post: ${order.email || "ingen"}
- Adresse: ${order.address || "ingen"}, ${order.zipCode || ""} ${order.city || ""}
- IP: ${order.ipAddress || "ukjent"}
- Svindelscore: ${order.fraudScore}
- Svindelflagg: ${order.fraudFlags || "ingen"}
- Status: ${order.status}
- Opprettet: ${order.createdAt}

KUNDEHISTORIKK (${orderHistory.length} ordrer totalt):
${JSON.stringify(orderHistory, null, 2)}

AVVIK OPPDAGET:
- Ulike navn brukt: ${nameMismatch ? "JA" : "NEI"}
- Ulike adresser: ${addrMismatch ? "JA" : "NEI"}  
- Ulike IP-adresser: ${ipMismatch ? "JA" : "NEI"}

Vurder: ordrefrekvens, avvik mellom ordrer, flagg-alvorlighet, VPN-bruk, gjentatte avvisninger.`
    }]
  });

  const text = message.content[0].type === 'text' ? message.content[0].text : '{}';
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    return jsonMatch ? JSON.parse(jsonMatch[0]) : { riskLevel: "medium", summary: text, concerns: [], recommendation: "undersøk nærmere", reasoning: text };
  } catch {
    return { riskLevel: "medium", summary: text, concerns: [], recommendation: "undersøk nærmere", reasoning: text };
  }
}

export async function retryWooCommerceOrder(order: any, baseUrl: string) {
  const orderData = {
    firstName: order.firstName,
    lastName: order.lastName,
    address: order.address || "",
    zipCode: order.zipCode || "",
    city: order.city || "",
    email: order.email,
    phone: order.phone,
    utmSource: order.utmSource,
    utmMedium: order.utmMedium,
    utmCampaign: order.utmCampaign,
    utmTerm: order.utmTerm,
    utmContent: order.utmContent,
    referrer: order.referrer,
    landingPage: order.landingPage,
    gclid: order.gclid,
    fbclid: order.fbclid,
  };

  const wooResult = await createSubscriptionOrder(orderData);

  if (wooResult.success && wooResult.orderId) {
    await storage.updateOrderStatus(order.id, "woo_created");
    await storage.updateOrderWooId(order.id, wooResult.orderId.toString());

    await createPendingConversionFn({
      orderId: order.id,
      wooOrderId: wooResult.orderId.toString(),
      eventSourceUrl: `${baseUrl}/bestill`,
      email: order.email,
      phone: order.phone,
      firstName: order.firstName,
      lastName: order.lastName,
      city: order.city || undefined,
      zipCode: order.zipCode || undefined,
      clientIpAddress: order.ipAddress || undefined,
      clientUserAgent: order.userAgent || undefined,
      orderValue: order.orderValue || 228,
      fraudScore: order.fraudScore || 0,
      fraudBlocked: false,
    });

    return { success: true, wooOrderId: wooResult.orderId };
  } else {
    throw new Error(wooResult.error || "WooCommerce-opprettelse feilet");
  }
}

export async function importFraudCsv(content: string) {
  const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  if (lines.length === 0) throw { statusCode: 400, message: "Filen er tom" };

  const isEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
  const isPhone = (val: string) => /^[\+\d\s\-().]{7,20}$/.test(val);
  const normalizePhone = (phone: string) => {
    let p = phone.replace(/[\s\-().]/g, "");
    if (p.startsWith("00")) p = "+" + p.slice(2);
    if (!p.startsWith("+")) {
      if (/^\d{8}$/.test(p)) p = "+47" + p;
      else if (p.startsWith("47") && p.length === 10) p = "+" + p;
    }
    return p;
  };

  let headerSkipped = false;
  const emails: string[] = [];
  const phones: string[] = [];
  let invalidLineCount = 0;

  for (const line of lines) {
    const parts = line.split(/[,;\t]/);
    const values = parts.map(p => p.trim().replace(/^["']|["']$/g, "")).filter(Boolean);

    if (!headerSkipped) {
      const isHeaderRow = values.some(v =>
        v.toLowerCase().includes("email") ||
        v.toLowerCase().includes("phone") ||
        v.toLowerCase().includes("telefon") ||
        v.toLowerCase().includes("epost")
      );
      if (isHeaderRow) { headerSkipped = true; continue; }
    }

    let foundAny = false;
    for (const val of values) {
      if (!val) continue;
      if (isEmail(val)) { emails.push(val.toLowerCase()); foundAny = true; }
      else if (isPhone(val)) { phones.push(normalizePhone(val)); foundAny = true; }
    }
    if (!foundAny) invalidLineCount++;
  }

  const uniqueEmails = [...new Set(emails)];
  const uniquePhones = [...new Set(phones)];

  let added = 0;
  let duplicates = 0;

  for (const email of uniqueEmails) {
    const existing = await db.select({ id: fraudProfiles.id })
      .from(fraudProfiles)
      .where(and(eq(fraudProfiles.email, email), eq(fraudProfiles.isActive, true)))
      .limit(1);
    if (existing.length > 0) { duplicates++; continue; }
    await db.insert(fraudProfiles).values({
      email,
      source: "manual_csv_import",
      riskType: "blacklist",
      severity: "high",
      details: "Importert via CSV-bulk-import",
      isActive: true,
    });
    added++;
  }

  for (const phone of uniquePhones) {
    const existing = await db.select({ id: fraudProfiles.id })
      .from(fraudProfiles)
      .where(and(eq(fraudProfiles.phone, phone), eq(fraudProfiles.isActive, true)))
      .limit(1);
    if (existing.length > 0) { duplicates++; continue; }
    await db.insert(fraudProfiles).values({
      phone,
      source: "manual_csv_import",
      riskType: "blacklist",
      severity: "high",
      details: "Importert via CSV-bulk-import",
      isActive: true,
    });
    added++;
  }

  console.log(`[Fraud Import] CSV import: ${added} added, ${duplicates} duplicates, ${invalidLineCount} invalid lines`);

  return {
    success: true,
    added,
    duplicates,
    invalidLines: invalidLineCount,
    totalParsed: uniqueEmails.length + uniquePhones.length,
    emails: uniqueEmails.length,
    phones: uniquePhones.length,
  };
}
