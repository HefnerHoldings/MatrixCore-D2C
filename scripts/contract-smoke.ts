// Task #638 — Smoke-test for storefront-kontrakten.
//
// Iterer over rutene i `STOREFRONT_ROUTES` (alle `/api/storefront/v1/*`),
// kall dem mot en kjørende admin-server med `X-Front-Slug`-header, og
// verifisér at svaret matcher Zod-skjemaet i `shared/contracts/storefront-v1`.
//
// Bruk:
//   npx tsx scripts/contract-smoke.ts                    # alle aktive fronter
//   npx tsx scripts/contract-smoke.ts --slug=hello-front # kun én front
//   BASE_URL=http://localhost:5000 npx tsx scripts/contract-smoke.ts
//
// Exit-kode 0 = grønt, 1 = minst én rute feilet kontrakts-sjekken.
// Skriptet brukes både fra `create-front` (rollback ved rødt), fra
// `Temaer.tsx`-fanen i admin via `/api/admin/temaer/contract-check`, og
// som siste steg i `scripts/run-tests.sh`.
//
// Strategi for parameteriserte GET-ruter (productBySlug, articleBySlug …):
// vi henter først list-endepunktet, plukker første element-slug, og bruker
// den. Hvis listen er tom hopper vi over rutene med en dokumentert grunn.
//
// Strategi for POST-ruter:
//   - checkoutDraft, consentSubmit, trackingEvent, reviewSubmit, portalAuthRequest:
//     vi sender en validerings-snill body og verifiserer at responsen enten
//     matcher schema (200/201) eller er en strukturert errorResponse (4xx).
//     Begge deler beviser at kontrakten holder.
//   - checkoutSubmit, portalAuthVerify, portalMe, orderConfirmation:
//     krever ekte sesjon/draft/order-id og hopper over (skipReason).

import { z } from "zod";
import {
  STOREFRONT_API_BASE,
  productListResponse,
  categoryListResponse,
  articleListResponse,
  theme,
  frontCapabilities,
  cookieBannerConfig,
  reviewListResponse,
  product,
  category,
  article,
  landingPage,
  errorResponse,
  checkoutDraftResponse,
} from "../shared/contracts/storefront-v1";

const HEADERS = (frontSlug: string): Record<string, string> => ({
  "X-Front-Slug": frontSlug,
  "Accept": "application/json",
  "Content-Type": "application/json",
});

export interface RouteResult {
  route: string;
  path: string;
  method: string;
  status: number;
  ok: boolean;
  error?: string;
  durationMs: number;
}

export interface ContractSmokeReport {
  baseUrl: string;
  frontSlug: string;
  passed: number;
  failed: number;
  skipped: number;
  results: RouteResult[];
}

/**
 * Verifiserer en respons mot et schema. Aksepterer også en strukturert
 * errorResponse (4xx) som "passert" — det betyr at kontrakten holder selv
 * når featuren er av eller validering feiler. Det vi IKKE aksepterer er en
 * tom body, en HTML-feilside, eller et 200-svar med uventet struktur.
 */
function validateResponse(
  status: number,
  body: unknown,
  schema: z.ZodTypeAny,
  acceptError = true,
): { ok: true } | { ok: false; reason: string } {
  // 204 No Content: kontrakten tillater tom body (brukt av tracking-beacon).
  if (status === 204) return { ok: true };
  if (status >= 200 && status < 300) {
    const r = schema.safeParse(body);
    if (r.success) return { ok: true };
    const issues = r.error.issues.slice(0, 3)
      .map(i => `${i.path.join(".") || "<root>"}: ${i.message}`).join("; ");
    return { ok: false, reason: `Zod-feil: ${issues}` };
  }
  if (acceptError && status >= 400 && status < 500) {
    const r = errorResponse.safeParse(body);
    if (r.success) return { ok: true };
    return { ok: false, reason: `Ikke-strukturert ${status}-feil` };
  }
  return { ok: false, reason: `HTTP ${status}` };
}

async function runRoute(
  baseUrl: string,
  frontSlug: string,
  method: "GET" | "POST",
  pathSuffix: string,
  schema: z.ZodTypeAny,
  body?: unknown,
): Promise<{ status: number; ok: boolean; error?: string; durationMs: number }> {
  const start = Date.now();
  const url = `${baseUrl}${STOREFRONT_API_BASE}${pathSuffix}`;
  try {
    const res = await fetch(url, {
      method,
      headers: HEADERS(frontSlug),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const durationMs = Date.now() - start;
    let parsedBody: unknown = null;
    try { parsedBody = await res.json(); }
    catch { /* allow null body for 204 */ }
    const v = validateResponse(res.status, parsedBody, schema);
    if (v.ok) return { status: res.status, ok: true, durationMs };
    return { status: res.status, ok: false, error: v.reason, durationMs };
  } catch (err) {
    return {
      status: 0, ok: false,
      error: `Nett-feil: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - start,
    };
  }
}

export async function runContractSmokeForFront(
  baseUrl: string,
  frontSlug: string,
): Promise<ContractSmokeReport> {
  const results: RouteResult[] = [];
  let passed = 0, failed = 0, skipped = 0;

  const record = (
    route: string, method: string, path: string,
    r: { status: number; ok: boolean; error?: string; durationMs: number },
  ) => {
    if (r.ok) passed += 1; else failed += 1;
    results.push({ route, method, path, ...r });
  };
  const skip = (route: string, method: string, path: string, reason: string) => {
    skipped += 1;
    results.push({ route, method, path, status: 0, ok: true, error: reason, durationMs: 0 });
  };

  // ---- (a) Visnings-data ---------------------------------------------------
  const productList = await runRoute(baseUrl, frontSlug, "GET", "/products", productListResponse);
  record("productList", "GET", "/products", productList);
  let firstProductSlug: string | null = null;
  if (productList.ok && productList.status === 200) {
    try {
      const url = `${baseUrl}${STOREFRONT_API_BASE}/products`;
      const data = await (await fetch(url, { headers: HEADERS(frontSlug) })).json() as { products: Array<{ slug: string }> };
      firstProductSlug = data.products?.[0]?.slug ?? null;
    } catch { /* ignore */ }
  }

  const categoryList = await runRoute(baseUrl, frontSlug, "GET", "/categories", categoryListResponse);
  record("categoryList", "GET", "/categories", categoryList);
  let firstCategorySlug: string | null = null;
  if (categoryList.ok && categoryList.status === 200) {
    try {
      const data = await (await fetch(`${baseUrl}${STOREFRONT_API_BASE}/categories`, { headers: HEADERS(frontSlug) })).json() as { categories: Array<{ slug: string }> };
      firstCategorySlug = data.categories?.[0]?.slug ?? null;
    } catch { /* ignore */ }
  }

  const articleList = await runRoute(baseUrl, frontSlug, "GET", "/articles", articleListResponse);
  record("articleList", "GET", "/articles", articleList);
  let firstArticleSlug: string | null = null;
  if (articleList.ok && articleList.status === 200) {
    try {
      const data = await (await fetch(`${baseUrl}${STOREFRONT_API_BASE}/articles`, { headers: HEADERS(frontSlug) })).json() as { articles: Array<{ slug: string }> };
      firstArticleSlug = data.articles?.[0]?.slug ?? null;
    } catch { /* ignore */ }
  }

  record("theme", "GET", "/theme",
    await runRoute(baseUrl, frontSlug, "GET", "/theme", theme));
  record("capabilities", "GET", "/capabilities",
    await runRoute(baseUrl, frontSlug, "GET", "/capabilities", frontCapabilities));
  record("cookieBanner", "GET", "/cookie-banner",
    await runRoute(baseUrl, frontSlug, "GET", "/cookie-banner", cookieBannerConfig));
  record("reviewList", "GET", "/reviews",
    await runRoute(baseUrl, frontSlug, "GET", "/reviews", reviewListResponse));

  // Parameteriserte GET-er — bruker første slug fra list-endepunktene.
  if (firstProductSlug) {
    record("productBySlug", "GET", `/products/${firstProductSlug}`,
      await runRoute(baseUrl, frontSlug, "GET", `/products/${firstProductSlug}`, product));
  } else {
    skip("productBySlug", "GET", "/products/:slug", "ingen produkter i list-endepunktet");
  }
  if (firstCategorySlug) {
    record("categoryBySlug", "GET", `/categories/${firstCategorySlug}`,
      await runRoute(baseUrl, frontSlug, "GET", `/categories/${firstCategorySlug}`, category));
  } else {
    skip("categoryBySlug", "GET", "/categories/:slug", "ingen kategorier i list-endepunktet");
  }
  if (firstArticleSlug) {
    record("articleBySlug", "GET", `/articles/${firstArticleSlug}`,
      await runRoute(baseUrl, frontSlug, "GET", `/articles/${firstArticleSlug}`, article));
  } else {
    skip("articleBySlug", "GET", "/articles/:slug", "ingen artikler i list-endepunktet");
  }
  // Landing-pages er valgfrie. Vi prøver en sannsynlig demo-slug og
  // aksepterer 404 med errorResponse som gyldig "ikke-finnes"-svar.
  record("landingPage", "GET", "/landing/hello-velkomst",
    await runRoute(baseUrl, frontSlug, "GET", "/landing/hello-velkomst", landingPage));

  // ---- (b) Checkout / ordre ------------------------------------------------
  if (firstProductSlug) {
    // Vi trenger product-id for checkoutDraft. Hent ett produkt for å få id.
    let productId: string | null = null;
    try {
      const data = await (await fetch(`${baseUrl}${STOREFRONT_API_BASE}/products/${firstProductSlug}`, { headers: HEADERS(frontSlug) })).json() as { id?: string };
      productId = data.id ?? null;
    } catch { /* ignore */ }
    if (productId) {
      record("checkoutDraft", "POST", "/checkout/drafts",
        await runRoute(baseUrl, frontSlug, "POST", "/checkout/drafts", checkoutDraftResponse, {
          lines: [{ productId, qty: 1 }],
          customer: {},
        }));
    } else {
      skip("checkoutDraft", "POST", "/checkout/drafts", "kunne ikke hente product-id");
    }
  } else {
    skip("checkoutDraft", "POST", "/checkout/drafts", "ingen produkter å bygge draft fra");
  }
  // Disse trenger ekte sesjon/draft/order-id og hører hjemme i integrasjons-
  // testene, ikke i en idempotent kontrakt-smoke.
  skip("checkoutSubmit",    "POST", "/checkout/submit",        "krever bekreftet draft + termsVersionId");
  skip("orderConfirmation", "GET",  "/orders/:orderId",        "krever ekte order-id");

  // ---- (c) Kunde-portal ----------------------------------------------------
  // portalAuthRequest aksepterer struktur-svar selv om gated av feature.
  record("portalAuthRequest", "POST", "/portal/auth/request",
    await runRoute(baseUrl, frontSlug, "POST", "/portal/auth/request", z.object({
      ok: z.boolean().optional(),
      sent: z.boolean().optional(),
    }).passthrough(), { channel: "email", identifier: "demo@hello-front.local" }));
  skip("portalAuthVerify", "POST", "/portal/auth/verify", "krever gyldig OTP-kode");
  skip("portalMe",         "GET",  "/portal/me",          "krever portal-sesjon");

  // ---- (d) Anmeldelser -----------------------------------------------------
  record("reviewSubmit", "POST", "/reviews",
    await runRoute(baseUrl, frontSlug, "POST", "/reviews", z.object({
      ok: z.boolean().optional(),
      reviewId: z.string().optional(),
    }).passthrough(), {
      customerName: "Smoke Test", customerEmail: "smoke@hello-front.local",
      rating: 5, body: "smoke",
    }));

  // ---- (e) Samtykker -------------------------------------------------------
  record("consentSubmit", "POST", "/consent",
    await runRoute(baseUrl, frontSlug, "POST", "/consent", z.object({
      ok: z.boolean().optional(), consentId: z.string().optional(),
    }).passthrough(), { kind: "marketing", granted: false }));

  // ---- (f) Tracking --------------------------------------------------------
  record("trackingEvent", "POST", "/tracking/event",
    await runRoute(baseUrl, frontSlug, "POST", "/tracking/event", z.object({
      ok: z.boolean().optional(),
    }).passthrough(), { eventName: "smoke_test" }));

  return { baseUrl, frontSlug, passed, failed, skipped, results };
}

async function listActiveFrontSlugs(baseUrl: string): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/api/admin/fronts`);
    if (res.ok) {
      const data = await res.json() as Array<{ slug: string; isActive?: boolean }>;
      return data.filter(f => f.isActive !== false).map(f => f.slug);
    }
  } catch {
    /* fall through */
  }
  return ["hello-front"];
}

function parseArgs(argv: string[]): { slug?: string } {
  const out: { slug?: string } = {};
  for (const a of argv) {
    const m = a.match(/^--slug=(.+)$/);
    if (m) out.slug = m[1];
  }
  return out;
}

async function main(): Promise<void> {
  const baseUrl = process.env.BASE_URL ?? "http://localhost:5000";
  const args = parseArgs(process.argv.slice(2));
  const slugs = args.slug ? [args.slug] : await listActiveFrontSlugs(baseUrl);
  if (slugs.length === 0) {
    console.error("Ingen aktive fronter funnet — avbryter.");
    process.exit(1);
  }
  console.log(`Smoke-tester ${slugs.length} front(er) mot ${baseUrl}${STOREFRONT_API_BASE}`);
  console.log();
  let totalFailed = 0;
  for (const slug of slugs) {
    const report = await runContractSmokeForFront(baseUrl, slug);
    totalFailed += report.failed;
    const tag = report.failed === 0 ? "OK " : "FEIL";
    console.log(`[${tag}] ${slug} — passed ${report.passed}, failed ${report.failed}, skipped ${report.skipped}`);
    for (const r of report.results) {
      if (!r.ok) {
        console.log(`     - ${r.method} ${r.route} (${r.path}) [${r.status}]: ${r.error}`);
      }
    }
  }
  process.exit(totalFailed === 0 ? 0 : 1);
}

const isMainModule = typeof process !== "undefined"
  && Array.isArray(process.argv)
  && process.argv[1]
  && (process.argv[1].endsWith("contract-smoke.ts") || process.argv[1].endsWith("contract-smoke.js"));

if (isMainModule) {
  main().catch(err => {
    console.error("Smoke-test krasjet:", err);
    process.exit(1);
  });
}
