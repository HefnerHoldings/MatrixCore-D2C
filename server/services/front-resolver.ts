// front-resolver — slår sammen front-spesifikk konfigurasjon med default fra
// system_settings. Resultatet er én flat "FrontContext" som downstream-kode
// kan lese uten å vite hvor verdien kom fra. Cacher per-front i 60 sekunder
// (in-memory) — invalidate-funksjonen kalles fra fronts-CRUD-rutene.
//
// Se docs/architecture/01-multi-front.md for design og rationale.
import * as frontsStore from "../storage/fronts";
import type {
  Front, CompanyProfile, TrackingProfile, EmailSenderProfile,
} from "@shared/schema";
import { SYSTEM_SETTING_KEYS, type PlatformMode } from "@shared/schema";

export interface FrontContext {
  front: Front;
  company: CompanyProfile | null;
  tracking: TrackingProfile | null;
  emailSender: EmailSenderProfile | null;
  allowedPaymentMethods: string[];
  platformMode: PlatformMode;
}

interface CacheEntry {
  ctx: FrontContext;
  expiresAt: number;
}

const TTL_MS = 60_000;
const cache = new Map<string, CacheEntry>();
let defaultFrontIdCache: { id: string; expiresAt: number } | null = null;

export function invalidateFrontCache(frontId?: string): void {
  if (frontId) cache.delete(frontId);
  else cache.clear();
  defaultFrontIdCache = null;
}

async function getDefaultFrontId(): Promise<string | null> {
  if (defaultFrontIdCache && defaultFrontIdCache.expiresAt > Date.now()) {
    return defaultFrontIdCache.id;
  }
  const setting = await frontsStore.getSystemSetting<{ id: string }>(SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID);
  if (setting?.id) {
    defaultFrontIdCache = { id: setting.id, expiresAt: Date.now() + TTL_MS };
    return setting.id;
  }
  const front = await frontsStore.getDefaultFront();
  if (front) {
    defaultFrontIdCache = { id: front.id, expiresAt: Date.now() + TTL_MS };
    return front.id;
  }
  return null;
}

async function loadPlatformMode(): Promise<PlatformMode> {
  const setting = await frontsStore.getSystemSetting<{ mode: PlatformMode }>(SYSTEM_SETTING_KEYS.PLATFORM_MODE);
  return setting?.mode ?? "hybrid";
}

async function buildContext(front: Front): Promise<FrontContext> {
  const [company, tracking, emailSender, defaultCompany, defaultTracking, defaultSender, platformMode] = await Promise.all([
    front.companyProfileId ? frontsStore.getCompanyProfileById(front.companyProfileId) : Promise.resolve(undefined),
    front.trackingProfileId ? frontsStore.getTrackingProfileById(front.trackingProfileId) : Promise.resolve(undefined),
    front.emailSenderProfileId ? frontsStore.getEmailSenderProfileById(front.emailSenderProfileId) : Promise.resolve(undefined),
    frontsStore.getDefaultCompanyProfile(),
    frontsStore.getDefaultTrackingProfile(),
    frontsStore.getDefaultEmailSenderProfile(),
    loadPlatformMode(),
  ]);
  const allowedFromFront = front.allowedPaymentMethods ?? [];
  const allowedFromDefault = (await frontsStore.getSystemSetting<{ methods: string[] }>(SYSTEM_SETTING_KEYS.CREDIT_RULES))?.methods ?? [];
  return {
    front,
    company: company ?? defaultCompany ?? null,
    tracking: tracking ?? defaultTracking ?? null,
    emailSender: emailSender ?? defaultSender ?? null,
    allowedPaymentMethods: allowedFromFront.length ? allowedFromFront : allowedFromDefault,
    platformMode,
  };
}

export async function resolveFrontById(frontId: string): Promise<FrontContext | null> {
  const cached = cache.get(frontId);
  if (cached && cached.expiresAt > Date.now()) return cached.ctx;
  const front = await frontsStore.getFrontById(frontId);
  if (!front) return null;
  const ctx = await buildContext(front);
  cache.set(frontId, { ctx, expiresAt: Date.now() + TTL_MS });
  return ctx;
}

export async function resolveFrontBySlug(slug: string): Promise<FrontContext | null> {
  const front = await frontsStore.getFrontBySlug(slug);
  if (!front) return null;
  return resolveFrontById(front.id);
}

export async function resolveFrontByDomain(domain: string): Promise<FrontContext | null> {
  const front = await frontsStore.getFrontByDomain(domain);
  if (!front) return null;
  return resolveFrontById(front.id);
}

export async function resolveDefaultFront(): Promise<FrontContext | null> {
  const id = await getDefaultFrontId();
  if (!id) return null;
  return resolveFrontById(id);
}

// Hovedinngang: utleder front fra request-konteksten. Brukes av middleware.
export interface FrontResolveInput {
  host?: string | null;
  subdomain?: string | null;
  headerFrontId?: string | null;
  headerFrontSlug?: string | null;
  // Task #480 — sesjons-valgt aktiv front fra site-switcher i top-bar.
  sessionFrontId?: string | null;
  // Task #480 — i admin-kontekst (admin-shell + /api/admin/*) skal sesjons-
  // valget vinne over host-mapping. Dette er nødvendig for at site-switcher
  // skal kunne bytte effektiv `req.front` selv når admin-domenet mapper til
  // en bestemt front. På kunde-vendte ruter beholder vi host > session
  // (så fronten kunden besøker bestemmer datakontekst).
  adminContext?: boolean;
}

// Pure helper for testing — returnerer hvilken kilde-rekkefølge resolveren
// vil prøve, gitt input. Speiler logikken i resolveFrontFromRequest, slik
// at vi kan unit-teste host-vs-session-presedensen uten å treffe DB.
export type FrontResolutionStep =
  | "headerFrontId"
  | "headerFrontSlug"
  | "sessionFrontId"
  | "host"
  | "subdomain"
  | "default";
export function pickFrontResolutionOrder(input: FrontResolveInput): FrontResolutionStep[] {
  const order: FrontResolutionStep[] = [];
  if (input.headerFrontId) order.push("headerFrontId");
  if (input.headerFrontSlug) order.push("headerFrontSlug");
  // Admin-kontekst: session før host. Ellers: host først, session som fallback.
  if (input.adminContext && input.sessionFrontId) order.push("sessionFrontId");
  if (input.host) order.push("host");
  if (input.subdomain) order.push("subdomain");
  if (!input.adminContext && input.sessionFrontId) order.push("sessionFrontId");
  order.push("default");
  return order;
}

export async function resolveFrontFromRequest(input: FrontResolveInput): Promise<FrontContext | null> {
  // Eksplisitt header-id/slug vinner alltid (per-request override).
  if (input.headerFrontId) {
    const byId = await resolveFrontById(input.headerFrontId);
    if (byId) return byId;
  }
  if (input.headerFrontSlug) {
    const bySlug = await resolveFrontBySlug(input.headerFrontSlug);
    if (bySlug) return bySlug;
  }
  // Admin-kontekst: prøv session før host, så switcher-valget gjelder.
  if (input.adminContext && input.sessionFrontId) {
    const bySession = await resolveFrontById(input.sessionFrontId);
    if (bySession) return bySession;
  }
  if (input.host) {
    const byHost = await resolveFrontByDomain(input.host);
    if (byHost) return byHost;
  }
  if (input.subdomain) {
    const bySub = await resolveFrontBySlug(input.subdomain);
    if (bySub) return bySub;
  }
  // Fall tilbake til sesjons-front (kunde-rute eller hvis host ikke matchet).
  if (input.sessionFrontId) {
    const bySession = await resolveFrontById(input.sessionFrontId);
    if (bySession) return bySession;
  }
  return resolveDefaultFront();
}
