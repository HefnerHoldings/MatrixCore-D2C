// PII-maskering for Lexi-kontekst. Fjerner/maskerer e-post, telefon, adresse
// før kunde-/ordre-objekter sendes inn i OpenAI-prompten. Behold nok info til
// at modellen kan resonnere (f.eks. siste 3 sifre av telefon, navn, by).

const EMAIL_RE = /([\w.+-]{1,3})[\w.+-]*(@[\w.-]+\.[\w]{2,})/g;
const PHONE_RE = /(\+?\d[\d\s().-]{6,}\d)/g;

export function maskEmail(s: string): string {
  return s.replace(EMAIL_RE, (_m, head, domain) => `${head}••${domain}`);
}

export function maskPhone(input: string): string {
  return input.replace(PHONE_RE, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 4) return m;
    const last3 = digits.slice(-3);
    const cc = digits.length > 8 ? `+${digits.slice(0, 2)} ` : "";
    return `${cc}••• •• ${last3}`;
  });
}

export function maskAddress(s: string): string {
  // behold by + land, fjern husnr og gatenavn-detaljer
  return s.replace(/\b\d{1,4}[a-zA-Z]?\b/g, "•••");
}

const SENSITIVE_KEYS = new Set([
  "email", "customerEmail", "recipientEmail", "supplierEmail",
  "phone", "phoneNumber", "mobile", "customerPhone", "recipientPhone",
  "address", "addressLine1", "addressLine2", "shippingAddress", "billingAddress",
  "personalIdNumber", "ssn", "fnr", "personnummer",
  "ipAddress", "ip",
]);

export function maskPiiDeep(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[…]";
  if (value == null) return value;
  if (typeof value === "string") {
    return maskPhone(maskEmail(value));
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((v) => maskPiiDeep(v, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k) && typeof v === "string") {
        if (k.toLowerCase().includes("email")) out[k] = maskEmail(v);
        else if (k.toLowerCase().includes("phone") || k === "mobile") out[k] = maskPhone(v);
        else if (k.toLowerCase().includes("address")) out[k] = maskAddress(v);
        else out[k] = "•••";
      } else {
        out[k] = maskPiiDeep(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}
