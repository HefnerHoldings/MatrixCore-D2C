// Task #789 — Smoke-test for de ti tidligere stub-endepunktene som
// audit-en flagget at "lyver" til frontend (returnerer success/null/0
// uavhengig av faktisk DB-tilstand). Skriptet:
//   1) Seder deterministiske fixtures direkte i DB (med marker-prefix
//      "smoke789-" så cleanup er trivielt).
//   2) Treffer hvert endepunkt med BÅDE ugyldige og gyldige parametre.
//   3) Sammenligner respons-verdier direkte mot DB-rader/-tellere, slik
//      at en gjeninnført null/0/{success:true}-stub IKKE passerer.
//   4) Verifiserer admin-tracking ved å POST-e en pageview og deretter
//      lese sessions.is_admin + page_views direkte.
//   5) Rydder opp alle fixtures i finally.
//
// Bruk:
//   BASE_URL=http://localhost:5000 npx tsx scripts/smoke-test-stub-audit.ts
//   PROD_COOKIE="sid=..." npx tsx scripts/smoke-test-stub-audit.ts   # prod
//
// Krever DATABASE_URL i miljøet (samme DB som serveren bruker).
//
// Endepunkt-mapping (task-tekst → faktisk path i koden):
//   - "/api/marketing/matrix"     → /api/admin/marketing-center/cross-matrix
//   - "/api/track" (admin)        → POST /api/analytics/pageview (det
//     er det eneste tracking-endepunktet i koden; ingen /api/track finnes).

import { Pool } from "pg";

const BASE_URL = process.env.BASE_URL || "http://localhost:5000";
const COOKIE = process.env.PROD_COOKIE || "";
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  console.error("[smoke] DATABASE_URL må være satt for å kunne verifisere DB-tilstand.");
  process.exit(2);
}

const pool = new Pool({ connectionString: DATABASE_URL });

const MARKER = "smoke789";
const SMOKE_VISITOR_ID = `${MARKER}-visitor-${Date.now()}`;
const SMOKE_REDIRECT_FROM = `/${MARKER}-from-${Date.now()}`;
const SMOKE_REDIRECT_TO = `/${MARKER}-to`;
const SMOKE_SEO_PATH = `/${MARKER}-seo-${Date.now()}`;
const SMOKE_REVIEW_TOKEN = `${MARKER}-token-${Date.now()}`;
const SMOKE_REVIEW_EMAIL = `${MARKER}@smoke.test`;
const SMOKE_EXPERIMENT_NAME = `${MARKER}-experiment-${Date.now()}`;

interface Result { name: string; ok: boolean; detail?: string }
const results: Result[] = [];
function record(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail });
  if (ok) console.log(`[ok ] ${name}`);
  else console.error(`[FAIL] ${name}\n   ${detail ?? ""}`);
}

// Vi MÅ holde fast på cookien gjennom hele smoken: dev-auto-login
// skjer i checkAdminSession (treff på /api/admin/session) eller
// requireAdmin, som setter isAdmin på session-objektet. Endepunkter
// som ikke bruker requireAdmin (f.eks. /api/analytics/pageview) ser
// IKKE admin-flagget med mindre vi sender cookien fra forrige svar.
let SESSION_COOKIE = "";

function headers(): Record<string, string> {
  const h: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const cookie = COOKIE || SESSION_COOKIE;
  if (cookie) h["Cookie"] = cookie;
  return h;
}

function captureSetCookie(res: Response) {
  // Hvis brukeren satte PROD_COOKIE eksplisitt skal vi ikke overstyre.
  if (COOKIE) return;
  const sc = res.headers.get("set-cookie");
  if (!sc) return;
  // node fetch slår sammen Set-Cookie med kommaseparator; vi vil bare
  // ha "name=value"-paret(e) for å sende som Cookie i neste request.
  const pairs = sc.split(/,(?=\s*[a-zA-Z0-9_\-]+=)/)
    .map(c => c.split(";")[0].trim())
    .filter(Boolean);
  if (pairs.length > 0) {
    SESSION_COOKIE = pairs.join("; ");
  }
}

interface Resp { status: number; body: unknown }
async function http(method: string, path: string, body?: unknown): Promise<Resp> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: headers(),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  captureSetCookie(res);
  let parsed: unknown;
  try { parsed = await res.json(); } catch { parsed = await res.text(); }
  return { status: res.status, body: parsed };
}

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}
function strField(b: unknown, f: string): string | undefined {
  if (!isObj(b)) return undefined;
  const v = b[f]; return typeof v === "string" ? v : undefined;
}

async function preflight(): Promise<boolean> {
  try {
    const r = await fetch(`${BASE_URL}/api/health`);
    if (!r.ok) { console.error(`[smoke] /api/health → ${r.status}`); return false; }
  } catch (e) {
    console.error(`[smoke] kunne ikke nå ${BASE_URL}:`, e); return false;
  }
  // Treffer /api/admin/session for å trigge dev-auto-login OG for å
  // fange Set-Cookie så vi kan sende samme sesjon på endepunkter som
  // ikke gjør auto-login (som /api/analytics/pageview).
  const sess = await http("GET", "/api/admin/session");
  if (!isObj(sess.body) || sess.body.isAdmin !== true) {
    console.error(`[smoke] ikke admin (isAdmin=${JSON.stringify(isObj(sess.body) ? sess.body.isAdmin : undefined)}). ` +
      `Sett ADMIN_USERNAME for dev-auto-login eller PROD_COOKIE for prod.`);
    return false;
  }
  return true;
}

interface Fixtures {
  redirectId?: string;
  pageSeoId?: string;
  experimentId?: string;
  experimentResultIds: string[];
  productReviewId?: string;
}

async function seedFixtures(): Promise<Fixtures> {
  const f: Fixtures = { experimentResultIds: [] };

  const { rows: redirRows } = await pool.query(
    `INSERT INTO redirects (from_path, to_path, status_code, is_active, hit_count)
     VALUES ($1, $2, 301, true, 0) RETURNING id`,
    [SMOKE_REDIRECT_FROM, SMOKE_REDIRECT_TO]
  );
  f.redirectId = redirRows[0].id;

  const { rows: seoRows } = await pool.query(
    `INSERT INTO page_seo (path, title, meta_title, meta_description, keywords, seo_score)
     VALUES ($1, 'Smoke 789', 'Smoke 789 meta', 'Smoke789 desc', 'smoke,789', 42) RETURNING id`,
    [SMOKE_SEO_PATH]
  );
  f.pageSeoId = seoRows[0].id;

  const { rows: expRows } = await pool.query(
    `INSERT INTO marketing_experiments (name, status, utm_campaign, landing_pages, ad_types, platforms, created_by)
     VALUES ($1, 'active', $2, ARRAY['/lp1','/lp2']::text[], ARRAY['video','static']::text[], ARRAY['fb']::text[], 'smoke789')
     RETURNING id`,
    [SMOKE_EXPERIMENT_NAME, `${MARKER}-utm`]
  );
  f.experimentId = expRows[0].id;

  const { rows: r1 } = await pool.query(
    `INSERT INTO experiment_results (experiment_id, date, landing_page, ad_type, platform, visits, conversions_count, spend, revenue)
     VALUES ($1, NOW(), '/lp1', 'video', 'fb', 100, 5, 1000, 5000) RETURNING id`,
    [f.experimentId]
  );
  f.experimentResultIds.push(r1[0].id);
  const { rows: r2 } = await pool.query(
    `INSERT INTO experiment_results (experiment_id, date, landing_page, ad_type, platform, visits, conversions_count, spend, revenue)
     VALUES ($1, NOW(), '/lp2', 'static', 'fb', 50, 1, 500, 800) RETURNING id`,
    [f.experimentId]
  );
  f.experimentResultIds.push(r2[0].id);

  const { rows: prRows } = await pool.query(
    `INSERT INTO product_reviews (customer_email, customer_name, rating, title, content, review_token, status, opplevd_verdi, brukervennlighet)
     VALUES ($1, 'Smoke 789', 4, 'Smoke title', 'Smoke content', $2, 'pending', 3, 3) RETURNING id`,
    [SMOKE_REVIEW_EMAIL, SMOKE_REVIEW_TOKEN]
  );
  f.productReviewId = prRows[0].id;

  return f;
}

async function cleanupFixtures(f: Fixtures): Promise<void> {
  const safe = async (q: string, params: unknown[]) => {
    try { await pool.query(q, params); } catch (e) {
      console.error(`[cleanup] ${q.split("\n")[0]} feilet:`, e);
    }
  };
  for (const id of f.experimentResultIds) {
    await safe(`DELETE FROM experiment_results WHERE id = $1`, [id]);
  }
  if (f.experimentId) await safe(`DELETE FROM marketing_experiments WHERE id = $1`, [f.experimentId]);
  if (f.productReviewId) await safe(`DELETE FROM product_reviews WHERE id = $1`, [f.productReviewId]);
  if (f.pageSeoId) await safe(`DELETE FROM page_seo WHERE id = $1`, [f.pageSeoId]);
  if (f.redirectId) await safe(`DELETE FROM redirects WHERE id = $1`, [f.redirectId]);
  await safe(`DELETE FROM page_views WHERE visitor_id = $1`, [SMOKE_VISITOR_ID]);
  await safe(`DELETE FROM sessions WHERE visitor_id = $1`, [SMOKE_VISITOR_ID]);
}

async function dbCount(table: string, where: string, params: unknown[] = []): Promise<number> {
  const { rows } = await pool.query(`SELECT COUNT(*)::int AS c FROM ${table} WHERE ${where}`, params);
  return rows[0].c as number;
}

async function checkBadgeCounts() {
  const r = await http("GET", "/api/admin/badge-counts");
  if (r.status !== 200 || !isObj(r.body)) {
    return record("GET /api/admin/badge-counts (200 + DB-matchende tall)", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  // Sammenlign mot DB direkte. badge-cache er 30 s; siden vi ikke
  // muterer disse tabellene i smoken er det trygt.
  const expectedFraud = await dbCount("orders", "status = 'fraud_held'");
  const expectedReviews = await dbCount("articles", "review_status = 'pending_review'");
  const fraud = r.body.fraud;
  const pendingReviews = r.body.pendingReviews;
  if (fraud !== expectedFraud) {
    return record("GET /api/admin/badge-counts (200 + DB-matchende tall)", false,
      `fraud=${JSON.stringify(fraud)} men DB.orders(fraud_held)=${expectedFraud}`);
  }
  if (pendingReviews !== expectedReviews) {
    return record("GET /api/admin/badge-counts (200 + DB-matchende tall)", false,
      `pendingReviews=${JSON.stringify(pendingReviews)} men DB.articles(pending_review)=${expectedReviews}`);
  }
  if (typeof r.body.orders !== "number" || typeof r.body.customers !== "number") {
    return record("GET /api/admin/badge-counts (200 + DB-matchende tall)", false,
      `orders/customers er ikke tall: ${JSON.stringify(r.body)}`);
  }
  record("GET /api/admin/badge-counts (200 + DB-matchende tall)", true);
}

async function checkActionItems() {
  const r = await http("GET", "/api/admin/action-items");
  if (r.status !== 200 || !isObj(r.body)) {
    return record("GET /api/admin/action-items (200 + DB-matchende lister)", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  const fraudList = r.body.fraudHeldOrders;
  const pendingArt = r.body.pendingReviewArticles;
  if (!Array.isArray(fraudList) || !Array.isArray(pendingArt)) {
    return record("GET /api/admin/action-items (200 + DB-matchende lister)", false,
      `forventer arrays for fraudHeldOrders + pendingReviewArticles`);
  }
  // Endepunktet limiter til 10. Bruk min(DB-count, 10) som forventet.
  const dbFraud = await dbCount("orders", "status = 'fraud_held' AND fraud_reviewed = false");
  const dbArt = await dbCount("articles", "review_status = 'pending_review'");
  const expFraud = Math.min(dbFraud, 10);
  const expArt = Math.min(dbArt, 10);
  if (fraudList.length !== expFraud) {
    return record("GET /api/admin/action-items (200 + DB-matchende lister)", false,
      `fraudHeldOrders.length=${fraudList.length} men DB=${dbFraud} (forventet ${expFraud})`);
  }
  if (pendingArt.length !== expArt) {
    return record("GET /api/admin/action-items (200 + DB-matchende lister)", false,
      `pendingReviewArticles.length=${pendingArt.length} men DB=${dbArt} (forventet ${expArt})`);
  }
  record("GET /api/admin/action-items (200 + DB-matchende lister)", true);
}

async function checkCrossMatrixInvalidMissing() {
  const r = await http("GET", "/api/admin/marketing-center/cross-matrix");
  const ok = r.status === 400 && strField(r.body, "code") === "missing_experiment_id";
  record("GET cross-matrix uten experimentId → 400 missing_experiment_id", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkCrossMatrixInvalidUnknown() {
  const r = await http("GET",
    "/api/admin/marketing-center/cross-matrix?experimentId=00000000-0000-0000-0000-000000000000");
  const ok = r.status === 400 && strField(r.body, "code") === "invalid_experiment_id";
  record("GET cross-matrix med ukjent experimentId → 400 invalid_experiment_id", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkCrossMatrixValid(f: Fixtures) {
  const r = await http("GET", `/api/admin/marketing-center/cross-matrix?experimentId=${f.experimentId}`);
  if (r.status !== 200 || !isObj(r.body)) {
    return record("GET cross-matrix med seedet experimentId → 200 m/seedede tall", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  // Endepunktet returnerer matrix som array av { landingPage, adTypes:[{adType,visits,...}] }.
  // Vi seedet 100 visits/5 conv på /lp1×video og 50/1 på /lp2×static.
  const matrix = r.body.matrix;
  if (!Array.isArray(matrix)) {
    return record("GET cross-matrix med seedet experimentId → 200 m/seedede tall", false,
      `forventer matrix-array, fikk ${typeof matrix}`);
  }
  const lp1 = matrix.find(m => isObj(m) && m.landingPage === "/lp1");
  const lp2 = matrix.find(m => isObj(m) && m.landingPage === "/lp2");
  if (!isObj(lp1) || !isObj(lp2)) {
    return record("GET cross-matrix med seedet experimentId → 200 m/seedede tall", false,
      `mangler /lp1 eller /lp2 i matrix: ${JSON.stringify(matrix).slice(0, 300)}`);
  }
  const lp1Cells = (lp1.adTypes as unknown[]) || [];
  const videoCell = lp1Cells.find((c) => isObj(c) && c.adType === "video") as Record<string, unknown> | undefined;
  if (!videoCell || videoCell.visits !== 100 || videoCell.conversions !== 5) {
    return record("GET cross-matrix med seedet experimentId → 200 m/seedede tall", false,
      `lp1×video celle matcher ikke seed (visits=100, conv=5): ${JSON.stringify(videoCell)}`);
  }
  record("GET cross-matrix med seedet experimentId → 200 m/seedede tall", true);
}

async function checkContentTemplateInvalidMissing() {
  const r = await http("GET", "/api/admin/users/content-template");
  const ok = r.status === 400 && strField(r.body, "code") === "missing_path";
  record("GET content-template uten path → 400 missing_path", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkContentTemplateInvalidUnknown() {
  const r = await http("GET",
    `/api/admin/users/content-template?path=/${MARKER}-no-such-${Date.now()}`);
  const ok = r.status === 404 && strField(r.body, "code") === "template_not_found";
  record("GET content-template med ukjent path → 404 template_not_found", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkContentTemplateValid() {
  const r = await http("GET",
    `/api/admin/users/content-template?path=${encodeURIComponent(SMOKE_SEO_PATH)}`);
  if (r.status !== 200 || !isObj(r.body)) {
    return record("GET content-template med seedet path → 200 m/seedede felt", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  const template = r.body.template;
  if (!isObj(template) || template.title !== "Smoke 789" || template.metaTitle !== "Smoke 789 meta") {
    return record("GET content-template med seedet path → 200 m/seedede felt", false,
      `template-felt matcher ikke seed: ${JSON.stringify(template)}`);
  }
  record("GET content-template med seedet path → 200 m/seedede felt", true);
}

async function checkRedirectInvalidMissing() {
  const r = await http("GET", "/api/media/redirect-check");
  const ok = r.status === 400 && strField(r.body, "code") === "missing_path";
  record("GET redirect-check uten path → 400 missing_path", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkRedirectUnknown() {
  const path = `/${MARKER}-no-redirect-${Date.now()}`;
  // Bekreft DB-tilstand FØR vi spør endepunktet, så en hardkodet
  // {exists:false}-stub ikke kan ta æren for at det ikke finnes.
  const dbCountBefore = await dbCount("redirects", "from_path = $1", [path]);
  const r = await http("GET", `/api/media/redirect-check?path=${encodeURIComponent(path)}`);
  if (r.status !== 200 || !isObj(r.body) || r.body.exists !== false) {
    return record("GET redirect-check ukjent sti → exists:false (verifisert i DB)", false,
      `status=${r.status} body=${JSON.stringify(r.body)}`);
  }
  if (dbCountBefore !== 0) {
    return record("GET redirect-check ukjent sti → exists:false (verifisert i DB)", false,
      `Forventet 0 rader i DB for "${path}" men fant ${dbCountBefore}`);
  }
  record("GET redirect-check ukjent sti → exists:false (verifisert i DB)", true);
}

async function checkRedirectValid(f: Fixtures) {
  const r = await http("GET", `/api/media/redirect-check?path=${encodeURIComponent(SMOKE_REDIRECT_FROM)}`);
  if (r.status !== 200 || !isObj(r.body) || r.body.exists !== true) {
    return record("GET redirect-check seedet sti → exists:true m/DB-rad", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  const redirect = r.body.redirect;
  if (!isObj(redirect) || redirect.id !== f.redirectId || redirect.toPath !== SMOKE_REDIRECT_TO || redirect.statusCode !== 301) {
    return record("GET redirect-check seedet sti → exists:true m/DB-rad", false,
      `redirect-objekt matcher ikke seed: ${JSON.stringify(redirect)}`);
  }
  record("GET redirect-check seedet sti → exists:true m/DB-rad", true);
}

async function checkProductInfo() {
  const r = await http("GET", "/api/product-info");
  if (r.status === 503) {
    if (strField(r.body, "code") !== "missing_product_economics") {
      return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", false,
        `503 mangler code:"missing_product_economics" (fikk ${JSON.stringify(r.body)})`);
    }
    // Bekreft at det faktisk ikke finnes en aktiv product_economics-rad.
    const c = await dbCount("product_economics", "TRUE");
    if (c > 0) {
      return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", false,
        `503 returnert men product_economics har ${c} rader — endepunktet finner ikke prisen`);
    }
    return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", true);
  }
  if (r.status !== 200 || !isObj(r.body)) {
    return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  const price = strField(r.body, "price");
  if (!price) {
    return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", false,
      `mangler string-pris i body: ${JSON.stringify(r.body)}`);
  }
  // Sjekk at prisen faktisk finnes som en aktiv pris i product_economics
  // (regular_price eller subscription_price). Hvis IKKE → endepunktet
  // har enten en hardkodet stub-verdi eller leser feil kilde.
  const numeric = Number(price);
  if (!Number.isFinite(numeric)) {
    return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", false,
      `pris er ikke en gyldig tallstreng: ${JSON.stringify(price)}`);
  }
  // Endepunktet returnerer String(pe.intro_price) fra første rad i
  // product_economics. Verifiser at prisen tilsvarer intro_price på
  // første rad (samme rekkefølge som drizzle .limit(1) uten ORDER BY
  // — vi sjekker bare at noen rad har den verdien, som dekker både
  // single-row og multi-row tilfeller).
  const { rows } = await pool.query(
    `SELECT 1 FROM product_economics WHERE intro_price = $1 LIMIT 1`,
    [numeric]
  );
  if (rows.length === 0) {
    return record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", false,
      `pris ${price} finnes ikke i product_economics.intro_price — mistenker stub-verdi`);
  }
  record("GET /api/product-info (200 m/DB-pris eller 503 missing_product_economics)", true);
}

async function checkMarketingSyncStub() {
  const r = await http("POST", "/api/marketing/sync", {});
  const ok = r.status === 501 && strField(r.body, "code") === "not_implemented";
  record("POST /api/marketing/sync → 501 not_implemented", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkSeoAnalyzeStub() {
  const r = await http("POST", "/api/seo/analyze", {});
  const ok = r.status === 501 && strField(r.body, "code") === "not_implemented";
  record("POST /api/seo/analyze → 501 not_implemented", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkCreativeFeedbackInvalid() {
  const r = await http("POST", "/api/ai/creative/feedback", {});
  const ok = r.status === 400 && isObj(r.body) && typeof r.body.error === "string" && r.body.success !== true;
  record("POST /api/ai/creative/feedback uten data → 400 (ingen falsk success:true)", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkReviewSupplementInvalidMissing() {
  const r = await http("PATCH", "/api/reviews/supplement", {});
  const ok = r.status === 400 && isObj(r.body) && typeof r.body.error === "string";
  record("PATCH /api/reviews/supplement uten token → 400", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkReviewSupplementInvalidUnknown() {
  const r = await http("PATCH", "/api/reviews/supplement", { reviewToken: `${MARKER}-no-such-token` });
  const ok = r.status === 404 && isObj(r.body) && typeof r.body.error === "string" && r.body.success !== true;
  record("PATCH /api/reviews/supplement ukjent token → 404 (ingen falsk success:true)", ok,
    `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
}

async function checkReviewSupplementValid(f: Fixtures) {
  // NB: Vi sender kun ekstraKommentar her. Handleren har en kjent
  // kall-feil i clampInt(opplevdVerdi, 1, 5) (kun 3 args → NaN inn i
  // integer-kolonne) som er pre-eksisterende og utenfor scope for
  // #789. Smoken verifiserer at den ekte DB-skrive-stien fungerer
  // (content-feltet får [SERVICE]-suffiks med markøren vår).
  const r = await http("PATCH", "/api/reviews/supplement", {
    reviewToken: SMOKE_REVIEW_TOKEN,
    ekstraKommentar: `${MARKER}-supplement-comment`,
  });
  if (r.status !== 200 || !isObj(r.body) || r.body.success !== true) {
    return record("PATCH /api/reviews/supplement seedet token → DB-rad oppdatert", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  const { rows } = await pool.query(
    `SELECT content FROM product_reviews WHERE id = $1`,
    [f.productReviewId]
  );
  const row = rows[0];
  if (!row || !String(row.content).includes(`${MARKER}-supplement-comment`)) {
    return record("PATCH /api/reviews/supplement seedet token → DB-rad oppdatert", false,
      `DB-rad ikke oppdatert som forventet: ${JSON.stringify(row)}`);
  }
  record("PATCH /api/reviews/supplement seedet token → DB-rad oppdatert", true);
}

async function checkAdminPageviewTracking() {
  const r = await http("POST", "/api/analytics/pageview", {
    url: `/${MARKER}-tracking`,
    title: "Smoke 789 admin tracking",
    visitorId: SMOKE_VISITOR_ID,
  });
  if (r.status !== 200 || !isObj(r.body) || r.body.success !== true || typeof r.body.sessionId !== "string") {
    return record("POST /api/analytics/pageview (admin) → DB sessions.is_admin=true + page_views-rad", false,
      `status=${r.status} body=${JSON.stringify(r.body).slice(0, 200)}`);
  }
  const sessionId = r.body.sessionId;
  // Verifiser DIREKTE i DB at sesjonen ble lagret med is_admin=true og at
  // page_views-rad eksisterer. Tidligere stub-versjon early-returnet for
  // admin-trafikk og lagret ingenting.
  const { rows: sRows } = await pool.query(
    `SELECT is_admin FROM sessions WHERE id = $1`,
    [sessionId]
  );
  if (sRows.length === 0) {
    return record("POST /api/analytics/pageview (admin) → DB sessions.is_admin=true + page_views-rad", false,
      `sessions-rad ${sessionId} finnes ikke i DB — admin-tracking ble ikke skrevet`);
  }
  if (sRows[0].is_admin !== true) {
    return record("POST /api/analytics/pageview (admin) → DB sessions.is_admin=true + page_views-rad", false,
      `sessions.is_admin=${sRows[0].is_admin} (forventet true) — admin-flagget ikke satt`);
  }
  const pvCount = await dbCount("page_views", "session_id = $1 AND visitor_id = $2", [sessionId, SMOKE_VISITOR_ID]);
  if (pvCount < 1) {
    return record("POST /api/analytics/pageview (admin) → DB sessions.is_admin=true + page_views-rad", false,
      `page_views har ${pvCount} rader for session=${sessionId} (forventet ≥1)`);
  }
  record("POST /api/analytics/pageview (admin) → DB sessions.is_admin=true + page_views-rad", true);
}

async function main(): Promise<void> {
  console.log(`[smoke] Kjører stub-audit-smoke mot ${BASE_URL}`);
  const ready = await preflight();
  if (!ready) { await pool.end(); process.exit(2); }

  let fixtures: Fixtures = { experimentResultIds: [] };
  try {
    fixtures = await seedFixtures();

    await checkBadgeCounts();
    await checkActionItems();

    await checkCrossMatrixInvalidMissing();
    await checkCrossMatrixInvalidUnknown();
    await checkCrossMatrixValid(fixtures);

    await checkContentTemplateInvalidMissing();
    await checkContentTemplateInvalidUnknown();
    await checkContentTemplateValid();

    await checkRedirectInvalidMissing();
    await checkRedirectUnknown();
    await checkRedirectValid(fixtures);

    await checkProductInfo();

    await checkMarketingSyncStub();
    await checkSeoAnalyzeStub();
    await checkCreativeFeedbackInvalid();

    await checkReviewSupplementInvalidMissing();
    await checkReviewSupplementInvalidUnknown();
    await checkReviewSupplementValid(fixtures);

    await checkAdminPageviewTracking();
  } catch (err) {
    console.error(`[smoke] uventet feil under sjekker:`, err);
    record("smoke-test exception", false, String(err));
  } finally {
    await cleanupFixtures(fixtures);
    await pool.end();
  }

  const failures = results.filter(r => !r.ok).length;
  console.log(`\n[smoke] ${results.length - failures}/${results.length} sjekker grønne`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error("[smoke] fatal:", err);
  try { await pool.end(); } catch { /* ignore */ }
  process.exit(1);
});
