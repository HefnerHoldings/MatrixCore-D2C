import { routeModelCall, parseJsonObject } from './model-router';

export interface ComplianceInput {
  texts: Record<string, string>;
  platform: string;
  productRules: {
    forbiddenClaims: string[];
    approvedClaims: string[];
    disclaimerRequired: boolean;
    disclaimerText: string;
  };
  platformPolicies?: string[];
}

export interface ComplianceResult {
  complianceScore: number;
  passed: boolean;
  warnings: ComplianceWarning[];
  blockedClaims: string[];
  safeRewrites: Record<string, string>;
  manualReviewRequired: boolean;
  checkedFields: string[];
}

export interface ComplianceWarning {
  field: string;
  text: string;
  severity: 'low' | 'medium' | 'high' | 'blocked';
  reason: string;
  suggestion: string;
}

const EFSA_FORBIDDEN_PATTERNS = [
  { pattern: /vil bli brun|garantert brun|sikker brun/i, reason: 'Lovnad om garantert resultat', severity: 'blocked' as const },
  { pattern: /kurerer|helbreder|behandler|medisinsk/i, reason: 'Medisinsk påstand', severity: 'blocked' as const },
  { pattern: /forebygger sykdom|beskytter mot kreft|hindrer|forhindrer/i, reason: 'Sykdomspåstand', severity: 'blocked' as const },
  { pattern: /klinisk bevist|vitenskapelig bevist|100% effektiv/i, reason: 'Uverifisert vitenskapelig påstand', severity: 'high' as const },
  { pattern: /mirakel|revolusjonerende|banebrytende/i, reason: 'Overdrevet markedsføringsspråk', severity: 'medium' as const },
  { pattern: /erstatter solkrem|trenger ikke solkrem/i, reason: 'Farlig helsepåstand', severity: 'blocked' as const },
  { pattern: /ingen bivirkninger|helt ufarlig|100% trygt/i, reason: 'Absolutt sikkerhetspåstand', severity: 'high' as const },
  { pattern: /før og etter|dramatisk forskjell|transformasjon/i, reason: 'Implisert resultatgaranti', severity: 'medium' as const },
  { pattern: /lege.anbefal|doktor.anbefal/i, reason: 'Uspesifisert medisinsk anbefaling', severity: 'high' as const },
];

export function runClaimsCheck(input: ComplianceInput): ComplianceWarning[] {
  const warnings: ComplianceWarning[] = [];

  for (const [field, text] of Object.entries(input.texts)) {
    if (!text) continue;

    for (const rule of EFSA_FORBIDDEN_PATTERNS) {
      if (rule.pattern.test(text)) {
        warnings.push({
          field,
          text: text.substring(0, 80),
          severity: rule.severity,
          reason: rule.reason,
          suggestion: '',
        });
      }
    }

    for (const forbidden of input.productRules.forbiddenClaims) {
      if (text.toLowerCase().includes(forbidden.toLowerCase())) {
        warnings.push({
          field,
          text: text.substring(0, 80),
          severity: 'blocked',
          reason: `Forbudt påstand: "${forbidden}"`,
          suggestion: '',
        });
      }
    }
  }

  return warnings;
}

export function runPolicyCheck(input: ComplianceInput): ComplianceWarning[] {
  const warnings: ComplianceWarning[] = [];

  const platformRules: Record<string, Array<{ pattern: RegExp; reason: string }>> = {
    meta: [
      { pattern: /før og etter/i, reason: 'Meta forbyr før/etter-bilder i helseannonser' },
      { pattern: /gratis.*(?:prøve|sample)/i, reason: 'Meta har restriksjoner på "gratis"-tilbud' },
    ],
    google: [
      { pattern: /beste|billigste|nummer 1/i, reason: 'Google krever dokumentasjon for superlativ-påstander' },
    ],
    tiktok: [
      { pattern: /svelg|ta tabletten/i, reason: 'TikTok har restriksjoner på direkte inntak-instruksjoner i annonser' },
    ],
  };

  const rules = platformRules[input.platform] || [];
  for (const [field, text] of Object.entries(input.texts)) {
    if (!text) continue;
    for (const rule of rules) {
      if (rule.pattern.test(text)) {
        warnings.push({
          field,
          text: text.substring(0, 80),
          severity: 'medium',
          reason: rule.reason,
          suggestion: '',
        });
      }
    }
  }

  return warnings;
}

export async function generateSafeRewrite(text: string, warning: ComplianceWarning): Promise<string> {
  const response = await routeModelCall({
    tier: 'fast',
    userPrompt: `Omskriv følgende annonsetekst for å fjerne compliance-problemet.

Original tekst: "${text}"
Problem: ${warning.reason} (alvorlighetsgrad: ${warning.severity})

Regler:
- Behold kjernebudskapet
- Bruk EFSA-godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk trygge formuleringer: "naturlig glød", "stråle innenfra", "hudens naturlige farge"
- ALDRI medisinske påstander eller resultatgarantier
- Norsk bokmål

Returner kun den omskrevne teksten, ingen forklaring.`,
    maxTokens: 300,
  });

  return response.text.trim().replace(/^["']|["']$/g, '');
}

export async function runFullComplianceCheck(input: ComplianceInput): Promise<ComplianceResult> {
  const claimsWarnings = runClaimsCheck(input);
  const policyWarnings = runPolicyCheck(input);
  const allWarnings = [...claimsWarnings, ...policyWarnings];

  const blockedClaims = allWarnings
    .filter(w => w.severity === 'blocked')
    .map(w => w.reason);

  const safeRewrites: Record<string, string> = {};
  for (const warning of allWarnings.filter(w => w.severity === 'blocked' || w.severity === 'high')) {
    const originalText = input.texts[warning.field];
    if (originalText && !safeRewrites[warning.field]) {
      try {
        safeRewrites[warning.field] = await generateSafeRewrite(originalText, warning);
      } catch {
        safeRewrites[warning.field] = `[Krever manuell omskriving] ${originalText}`;
      }
    }
  }

  const severityScores: Record<string, number> = { low: 5, medium: 15, high: 30, blocked: 50 };
  const totalPenalty = allWarnings.reduce((sum, w) => sum + (severityScores[w.severity] || 0), 0);
  const complianceScore = Math.max(0, 100 - totalPenalty);

  return {
    complianceScore,
    passed: blockedClaims.length === 0 && complianceScore >= 70,
    warnings: allWarnings,
    blockedClaims,
    safeRewrites,
    manualReviewRequired: allWarnings.some(w => w.severity === 'high') || complianceScore < 50,
    checkedFields: Object.keys(input.texts),
  };
}
