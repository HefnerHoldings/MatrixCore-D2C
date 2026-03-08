import crypto from 'crypto';
import { storage } from './storage';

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

const FRAUD_THRESHOLD = 31;

export function computeAddressHash(address: string, zipCode: string, city: string): string {
  const normalized = `${address.toLowerCase().trim()}|${zipCode.trim()}|${city.toLowerCase().trim()}`;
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

  if (emailProfiles.length > 0) {
    const pts = 20;
    score += pts;
    details['flagged_email'] = pts;
    flags.push(`E-post flagget i svindelprofil`);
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
        } catch {}
      }
    }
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
    }
  } catch (err) {
    // Customer history lookup failed — continue without it
  }

  score = Math.min(score, 100);

  return {
    score,
    flags,
    shouldHold: score >= FRAUD_THRESHOLD,
    details,
  };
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
