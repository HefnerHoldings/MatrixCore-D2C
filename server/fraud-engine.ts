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
}

export interface FraudCheckResult {
  score: number;
  flags: string[];
  shouldHold: boolean;
  details: Record<string, number>;
}

const FRAUD_THRESHOLD = 60;

export function computeAddressHash(address: string, zipCode: string, city: string): string {
  const normalized = `${address.toLowerCase().trim()}|${zipCode.trim()}|${city.toLowerCase().trim()}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export async function runFraudCheck(input: FraudCheckInput): Promise<FraudCheckResult> {
  const flags: string[] = [];
  const details: Record<string, number> = {};
  let score = 0;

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

  if (input.paymentMethod === 'invoice' || input.paymentMethod === 'faktura') {
    const pts = 15;
    score += pts;
    details['invoice_payment'] = pts;
    flags.push('Fakturabasert betaling (høyere risiko)');
  }

  const failedOrders = recentOrders.filter(o => o.status === 'failed');
  if (failedOrders.length >= 2) {
    const pts = 20;
    score += pts;
    details['repeated_failures'] = pts;
    flags.push(`${failedOrders.length} feilede ordrer nylig`);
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
