// Task #2248 — Front-aware brand resolution.
// Brukes av e-post / SMS-render og scheduler-jobber for å erstatte
// hardkodede "Ditt Produkt"/"royaltan.no"/"noreply@betakaroten.plus"
// med per-front tokens. Faller tilbake på system-default front, og
// hvis det heller ikke er konfigurert: hardkodet "Ditt Produkt".

import { db } from "../db";
import { eq } from "drizzle-orm";
import { fronts, systemSettings, emailSenderProfiles, SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";

export interface FrontBrand {
  frontId: string | null;
  brandName: string;
  brandUrl: string;
  brandFromEmail: string;
}

const FALLBACK: FrontBrand = {
  frontId: null,
  brandName: "Ditt Produkt",
  brandUrl: "https://royaltan.no",
  brandFromEmail: "Ditt Produkt <noreply@betakaroten.plus>",
};

const TTL_MS = 60_000;
const cache = new Map<string, { value: FrontBrand; expiresAt: number }>();

function buildFromEmail(name: string, email: string): string {
  if (!email) return FALLBACK.brandFromEmail;
  if (email.includes("<") && email.includes(">")) return email;
  return `${name} <${email}>`;
}

function deriveBrandUrl(domain: string | null | undefined): string {
  if (!domain) return FALLBACK.brandUrl;
  const trimmed = domain.trim();
  if (!trimmed) return FALLBACK.brandUrl;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/$/, "");
  return `https://${trimmed.replace(/^\/+/, "").replace(/\/$/, "")}`;
}

async function loadDefaultFrontId(): Promise<string | null> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID))
      .limit(1);
    const v = row?.value as unknown;
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && typeof (v as { value?: string }).value === "string") {
      return (v as { value: string }).value;
    }
    return null;
  } catch {
    return null;
  }
}

function deriveFromEmailForFront(name: string, domain: string | null | undefined): string {
  // Avled noreply@<domain> fra fronts.domain når et front-navn finnes,
  // i stedet for å falle tilbake til hardkodet Ditt Produkt-avsender.
  const cleanDomain = (domain ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (cleanDomain) return `${name} <noreply@${cleanDomain}>`;
  return `${name} <noreply@matrixcore.no>`;
}

async function loadBrandForFront(frontId: string): Promise<FrontBrand | null> {
  try {
    const [front] = await db.select().from(fronts).where(eq(fronts.id, frontId)).limit(1);
    if (!front) return null;
    const brandName = front.name || FALLBACK.brandName;
    let fromEmail = deriveFromEmailForFront(brandName, front.domain);
    if (front.emailSenderProfileId) {
      try {
        const [profile] = await db
          .select()
          .from(emailSenderProfiles)
          .where(eq(emailSenderProfiles.id, front.emailSenderProfileId))
          .limit(1);
        if (profile) fromEmail = buildFromEmail(profile.fromName ?? brandName, profile.fromEmail);
      } catch {
        // hold fast på avledet from-adresse
      }
    }
    return {
      frontId: front.id,
      brandName,
      brandUrl: deriveBrandUrl(front.domain),
      brandFromEmail: fromEmail,
    };
  } catch {
    return null;
  }
}

export async function resolveFrontBrand(frontId?: string | null): Promise<FrontBrand> {
  const cacheKey = frontId ?? "__default__";
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  let resolved: FrontBrand | null = null;
  if (frontId) resolved = await loadBrandForFront(frontId);
  if (!resolved) {
    const defaultId = await loadDefaultFrontId();
    if (defaultId) resolved = await loadBrandForFront(defaultId);
  }
  const value = resolved ?? FALLBACK;
  cache.set(cacheKey, { value, expiresAt: Date.now() + TTL_MS });
  return value;
}

export function clearFrontBrandCache(): void {
  cache.clear();
}

export function brandTokens(brand: FrontBrand): Record<string, string> {
  return {
    brandName: brand.brandName,
    brandUrl: brand.brandUrl,
    brandFromEmail: brand.brandFromEmail,
  };
}

export const FRONT_BRAND_FALLBACK = FALLBACK;
