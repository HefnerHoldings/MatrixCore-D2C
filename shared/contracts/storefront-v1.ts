// Task #487 — Storefront-kontrakt v1.
//
// Dette er DEN ENESTE måten en storefront-front (Royal Tan, Vita Pura,
// Nova Dea, OptiSleep, hvilken som helst kunde) snakker med MatrixCORE-
// admin på. Alt er Zod-typet så både SDK-en og server-routene deler én
// felles sannhet. Hvis du legger til et nytt felt: gjør det her, så
// "renner" typen ut til både klient og server.
//
// Versjons-kontrakten er `v1`. Brytende endringer skal lage `v2` ved
// siden av; gamle ruter beholdes så lenge en eneste front fortsatt
// peker på dem.
//
// Reglene:
//  - Alle ruter ligger under `/api/storefront/v1/*`.
//  - Alle ruter er per-front: middleware bruker `front-resolver` for å
//    finne ut hvilken front klienten kaller på vegne av.
//  - En av-feature returnerer `404 Not Found` med JSON
//    `{ error: "feature_disabled", feature: "<key>", front: "<slug>" }`,
//    aldri 500 og aldri en tom 200. Det gjør at SDK-klienten kan ta en
//    deterministisk avgjørelse om å gjemme UI for den featuren.
//  - Idempotens: alle POST som lager noe i admin (checkout-draft,
//    submit, consent) skal akseptere `Idempotency-Key` header. Server
//    deduper på (frontId, idempotencyKey).

import { z } from "zod";
import {
  STOREFRONT_FEATURE_KEYS,
  STOREFRONT_FEATURE_CATALOG,
  type StorefrontFeatureKey,
  type StorefrontFeatureMeta,
} from "@shared/schema/fronts";

export {
  STOREFRONT_FEATURE_KEYS,
  STOREFRONT_FEATURE_CATALOG,
  type StorefrontFeatureKey,
  type StorefrontFeatureMeta,
};

// ---------------------------------------------------------------------
// Felles primitiver
// ---------------------------------------------------------------------
export const moneyMinor = z.number().int().nonnegative();
export const isoDate = z.string().datetime({ offset: true }).or(z.string());
export const slug = z.string().min(1).max(160);
export const uuid = z.string().min(1);

export const errorResponse = z.object({
  error: z.string(),
  message: z.string().optional(),
  feature: z.enum(STOREFRONT_FEATURE_KEYS as unknown as [string, ...string[]]).optional(),
  front: slug.optional(),
  details: z.unknown().optional(),
});
export type ErrorResponse = z.infer<typeof errorResponse>;

// ---------------------------------------------------------------------
// (a) Visnings-data — produkter, kategorier, artikler, tema, frontkort
// ---------------------------------------------------------------------
// Task #899 — Galleri-bilder per produkt. `gallery` er hele billed-
// listen i sortert rekkefølge (primær-bildet først, deretter etter
// `sortOrder`/`createdAt`). `imageUrl`/`imageAlt` beholdes som
// "primær-bildet" og er typisk lik `gallery[0]` når det finnes
// bilder — det gjør at klienter som ikke kjenner til galleriet
// fortsatt ser samme hovedbilde som før. Default `[]` så eldre
// klienter og test-stubber som ikke setter feltet validerer.
// Task #930 — galleriet kan inneholde tre typer media:
//   * `image`  — vanlig statisk produktbilde (default for eldre rader)
//   * `video`  — kort produktvideo (mp4/webm). `posterUrl` brukes som
//                thumbnail før avspilling.
//   * `spin360` — 360°-rigg. `url` peker på en sprite/sequence-ressurs
//                 (vi rendrer den som en drag-roterbar sekvens i fronten);
//                 `posterUrl` brukes som thumbnail i strip-en.
// `posterUrl` er valgfritt for `image`. Default `image` holder eldre
// klienter bakoverkompatible.
// Task #1432 — `frameCount` er et valgfritt felt for `spin360`-media:
// antall jevne frames i sprite-stripen. Når satt kan klienten snappe
// til nærmeste frame (jevnere rotasjon, ingen kant-hopp). Når feltet
// mangler utleder klienten frame-størrelsen fra `naturalWidth/naturalHeight`
// (kvadratiske frames antas), så eldre rader fortsatt fungerer.
export const productGalleryImage = z.object({
  url: z.string().url(),
  alt: z.string().nullable(),
  kind: z.enum(["image", "video", "spin360"]).default("image"),
  posterUrl: z.string().url().nullable().optional(),
  frameCount: z.number().int().positive().max(360).nullable().optional(),
});
export type ProductGalleryImage = z.infer<typeof productGalleryImage>;

export const product = z.object({
  id: uuid,
  slug,
  name: z.string(),
  shortDescription: z.string().nullable(),
  longDescription: z.string().nullable(),
  priceMinor: moneyMinor,
  comparePriceMinor: moneyMinor.nullable(),
  currency: z.string().length(3).default("NOK"),
  imageUrl: z.string().url().nullable(),
  imageAlt: z.string().nullable(),
  gallery: z.array(productGalleryImage).default([]),
  inStock: z.boolean(),
  rating: z.object({
    average: z.number().min(0).max(5),
    count: z.number().int().nonnegative(),
  }).nullable(),
  // Task #1622 — Verdiproposisjon for abonnement-valget på produktsiden.
  // `discountPercent` er hvor mye kunden sparer ved å velge abonnement
  // i stedet for engangskjøp (heltall, 0–100). Når `null` (eller hele
  // objektet er `null`) faller fronten tilbake til ren "Abonnement"-tekst
  // — samme oppførsel som før dette feltet ble innført.
  // `cadenceLabel` er en kort fri-tekst om hvor ofte ordren gjentas
  // (f.eks. "hver måned"). Server kan returnere `null` hvis fronten ikke
  // har konfigurert noen cadence-tekst; UI skal da utelate under-teksten.
  subscription: z.object({
    discountPercent: z.number().int().min(0).max(100).nullable(),
    cadenceLabel: z.string().nullable(),
  }).nullable().default(null),
  // Task #1952 — eksplisitt markør for at `priceMinor` ble overstyrt av en
  // kunde-spesifikk prisliste (Task #1949). Når feltet er satt vet fronten
  // at "spar X kr"-merket faktisk er en personlig avtalepris og kan vise et
  // tydelig "Din avtalepris"-badge i stedet for et generisk salgsmerke.
  // `priceListName` propagerer det navn admin har gitt prislisten slik at
  // B2B-kunden ser hvilken avtale som gjelder. Optional/nullable så eldre
  // klienter og B2C-kunder uten override fortsetter uendret.
  priceSource: z.object({
    kind: z.literal("price_list"),
    priceListName: z.string(),
  }).nullable().optional(),
});
export type Product = z.infer<typeof product>;

export const productListResponse = z.object({
  products: z.array(product),
  total: z.number().int().nonnegative(),
});
export type ProductListResponse = z.infer<typeof productListResponse>;

export const category = z.object({
  id: uuid,
  slug,
  name: z.string(),
  description: z.string().nullable(),
  parentId: uuid.nullable(),
  template: z.string().nullable(),
  ogImage: z.string().nullable(),
});
export type Category = z.infer<typeof category>;

export const categoryListResponse = z.object({
  categories: z.array(category),
});
export type CategoryListResponse = z.infer<typeof categoryListResponse>;

export const article = z.object({
  id: uuid,
  slug,
  title: z.string(),
  excerpt: z.string().nullable(),
  contentHtml: z.string(),
  publishedAt: isoDate.nullable(),
  featuredImageUrl: z.string().nullable(),
  featuredImageAlt: z.string().nullable(),
  category: z.object({ slug, name: z.string() }).nullable(),
});
export type Article = z.infer<typeof article>;

export const articleSummary = article.pick({
  id: true, slug: true, title: true, excerpt: true, publishedAt: true,
  featuredImageUrl: true, featuredImageAlt: true,
});
export type ArticleSummary = z.infer<typeof articleSummary>;

export const articleListResponse = z.object({
  articles: z.array(articleSummary),
  total: z.number().int().nonnegative(),
});
export type ArticleListResponse = z.infer<typeof articleListResponse>;

// Tema for fronten — frontend slår opp logo, farge og typografi her.
//
// Task #710 — `portalBg`/`portalCard`/`portalCardDeep` lar tenant
// overstyre portalens shell-farger (lys/mørk/egendefinert). Alle tre er
// nullable; portalen faller tilbake til default-mørk hvis de mangler.
//
// Task #1032 — `portalText`/`portalTextMuted`/`portalBorder` følger
// samme mønster slik at lys-shell ikke ender med default-hvit tekst på
// lys bakgrunn. Alle nullable; portalen faller tilbake til default-mørk
// kontrastsett (#FFFFFF / #A8A29E / #292524) når de mangler.
export const theme = z.object({
  frontId: uuid,
  frontSlug: slug,
  frontName: z.string(),
  primaryColor: z.string().nullable(),
  logoUrl: z.string().nullable(),
  faviconUrl: z.string().nullable(),
  fonts: z.object({
    heading: z.string(),
    body: z.string(),
  }).nullable(),
  portalBg: z.string().nullable().default(null),
  portalCard: z.string().nullable().default(null),
  portalCardDeep: z.string().nullable().default(null),
  portalText: z.string().nullable().default(null),
  portalTextMuted: z.string().nullable().default(null),
  portalBorder: z.string().nullable().default(null),
  brandingExtra: z.record(z.unknown()).default({}),
});
export type Theme = z.infer<typeof theme>;

// "Hvilke features er på for denne fronten" — SDK-en bruker dette til å
// gjemme UI før den prøver å kalle på et 404-disabled endepunkt.
//
// Task #537: `disabledMessages` lar butikkeier overstyre default-banneret
// (f.eks. "Anmeldelser er ikke tilgjengelig …") med en mykere variant
// per feature. Nøkler er feature-keys, verdier er ferdig-formatert tekst.
// Tomme/ukjente nøkler betyr at fronten skal falle tilbake til default-tekst.
export const frontCapabilities = z.object({
  frontId: uuid,
  frontSlug: slug,
  features: z.record(z.boolean()),
  disabledMessages: z.record(z.string()).default({}),
  // Task #574 — butikk-spesifikk under-tekst per feature, parallelt med
  // `disabledMessages`. Tomme/ukjente nøkler betyr at fronten skal falle
  // tilbake til default-fallback ("Butikken har slått av denne funksjonen.").
  disabledDescriptions: z.record(z.string()).default({}),
});
export type FrontCapabilities = z.infer<typeof frontCapabilities>;

// ---------------------------------------------------------------------
// (b) Checkout / ordre
// ---------------------------------------------------------------------
export const cartLine = z.object({
  productId: uuid,
  variantId: uuid.nullable().optional(),
  qty: z.number().int().positive(),
  // Snapshot brukt på klient — server gjør re-prising.
  unitPriceMinor: moneyMinor.optional(),
  // Settes når linjen kommer fra et bundle-tillegg ("Legg alle i kurv").
  // Server bruker bundleId for å re-prise mot bundles.priceOre i stedet
  // for å stole på klientens unitPriceMinor.
  bundleId: uuid.nullable().optional(),
  bundleSku: z.string().nullable().optional(),
  // Klient-generert UUID per "Legg alle i kurv"-trykk. Server bruker
  // den til å gruppere komponent-linjer som ett kjøp av samme bundle, så
  // to instanser av samme bundle prises to ganger.
  bundleInstanceId: z.string().min(1).nullable().optional(),
  // Task #1977 — Bundle B-4: id på bundle_components-raden linjen kommer
  // fra (server bruker den til å validere at variantSku faktisk er en
  // gyldig variant for komponenten, og til å persistere koblingen på
  // order_items.bundle_component_id).
  bundleComponentId: uuid.nullable().optional(),
  // Task #1977 — Bundle B-4: når komponenten har varianter (bundle_variants),
  // er dette den valgte SKU-en. Server bruker den i stedet for komponentens
  // default-SKU når lager dekrementeres og når 3PL-pakkseddel genereres.
  variantSku: z.string().nullable().optional(),
});

export const customerInput = z.object({
  email: z.string().email(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  phone: z.string().min(4),
  address: z.string().min(1),
  zipCode: z.string().min(1),
  city: z.string().min(1),
  country: z.string().length(2).default("NO"),
});

export const utmBundle = z.object({
  utmSource: z.string().nullable().optional(),
  utmMedium: z.string().nullable().optional(),
  utmCampaign: z.string().nullable().optional(),
  utmTerm: z.string().nullable().optional(),
  utmContent: z.string().nullable().optional(),
  referrer: z.string().nullable().optional(),
  landingPage: z.string().nullable().optional(),
  gclid: z.string().nullable().optional(),
  fbclid: z.string().nullable().optional(),
});

export const checkoutDraftRequest = z.object({
  lines: z.array(cartLine).min(1),
  customer: customerInput.partial(),
  utm: utmBundle.optional(),
  campaignSlug: slug.nullable().optional(),
  // Task #813 — rabattkode kunden har skrevet inn i kassen. Kun rå-koden
  // sendes — discountAmount og freeShipping beregnes alltid server-side
  // ut fra autoritativ discount_codes-rad. UI bruker
  // /api/discount-codes/apply for preview-visning av samme verdier.
  discountCode: z.string().min(1).max(50).nullable().optional(),
  // gavekort-kode klienten har validert via /gift-card/apply.
  // Faktisk debet skjer atomisk i ordre-tx på submit; her bare videresendt
  // for at draft-prising skal kunne reflektere trekket.
  giftCardCode: z.string().min(1).max(64).nullable().optional(),
  appliedAmountOre: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  // Task #822 — valgt BNPL-metode (Klarna pay_later/pay_over_time/Vipps Senere).
  // Server bekrefter mot front_bnpl_config + bnpl_methods-feature før den
  // brukes; ukjente verdier blir ignorert i checkout-pipelinen.
  bnplMethod: z.enum(["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"]).nullable().optional(),
  // Task #828 — valutaen og locale-en kunden så i kassen. Lagres som
  // `display_currency`/`display_locale` på ordren så kvitteringer kan
  // gjenta opprinnelig valg, mens regnskap forblir i NOK.
  displayCurrency: z.string().length(3).nullable().optional(),
  displayLocale: z.string().min(2).max(10).nullable().optional(),
});
export type CheckoutDraftRequest = z.infer<typeof checkoutDraftRequest>;

export const checkoutDraftResponse = z.object({
  draftId: uuid,
  totalMinor: moneyMinor,
  currency: z.string().length(3).default("NOK"),
  expiresAt: isoDate,
});
export type CheckoutDraftResponse = z.infer<typeof checkoutDraftResponse>;

export const checkoutSubmitRequest = z.object({
  draftId: uuid.optional(),
  lines: z.array(cartLine).min(1),
  customer: customerInput,
  utm: utmBundle.optional(),
  campaignSlug: slug.nullable().optional(),
  acceptedTermsVersionId: uuid.nullable().optional(),
  // Task #813 — rabattkode innløses atomisk i checkout-pipelinen, ikke
  // klient-side. Klienten sender bare den rå koden; server-siden henter
  // discount_codes-raden, validerer scope/min/max og kaller
  // incrementDiscountCodeUsesAtomic inni samme transaksjon som
  // ordre-inserten. Hvis koden er ugyldig avvises hele submit.
  discountCode: z.string().min(1).max(50).nullable().optional(),
  // gavekort-kode kunden vil bruke. Server re-validerer
  // (status, scope, balance) og kjører redeemGiftCardInTx atomisk
  // sammen med ordre-inserten. `appliedAmountOre` er klientens hint
  // om ønsket trekk; serveren tar min(hint, balance, ordretotal).
  giftCardCode: z.string().min(1).max(64).nullable().optional(),
  appliedAmountOre: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  // Task #820 — når en ordre starter fra en live-sending forwarder
  // klienten slug-en hit. Server slår opp showet for samme front,
  // verifiserer at det er aktivt og skriver `buy_completed` med
  // verifisert orderId/totalMinor (klienten kan aldri gjøre det selv).
  liveShowSlug: z.string().min(1).max(160).nullable().optional(),
  // Task #828 + #829 — valutaen og locale-en kunden så i kassen (kan
  // avvike fra bokført `currency`). Server lagrer `display_currency` /
  // `display_locale` på ordren; faktisk regnskap er fortsatt i NOK så
  // kvitteringer/admin kan vise den opprinnelige visningsvalutaen.
  displayCurrency: z.string().length(3).nullable().optional(),
  displayLocale: z.string().min(2).max(10).nullable().optional(),
  // Task #836 — kundens valgte BNPL-metode (Klarna pay_now/pay_later/
  // pay_over_time eller Vipps Senere). Klienten sendte den allerede med
  // i `checkoutDraftRequest` for prising; vi tar imot den her også slik
  // at submit-pipelinen + den påfølgende `psp-session`-kallet kan
  // persistere valget i `payments.metadata.bnplMethod`. Server
  // revaliderer alltid mot `front_bnpl_config` + `bnpl_methods`-feature
  // før det brukes — ukjente verdier blir ignorert i pipelinen.
  bnplMethod: z.enum(["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"]).nullable().optional(),
  // Task #758 — antall lojalitets-poeng kunden ønsker å innløse på
  // engangskjøpet. Klient sender hele tallet etter live-preview mot
  // /api/customer-portal/loyalty/preview-redemption. Server re-validerer
  // saldo + max-prosent, og avviser dersom kunden ikke har gyldig
  // session eller ordren er en abo-fornyelse.
  redeemPoints: z.number().int().min(0).max(1_000_000).nullable().optional(),
  // 2-stegs faktura-verifisering: når fronten har skrudd på
  // `invoice_verification`-featuren krever serveren et signert engangs-
  // token herfra (mintes av POST /api/checkout/sms/confirm). Token-en
  // bindes til kundens telefonnummer og forfaller etter 5 min. Klienten
  // viser PhoneVerificationPanel som første steg i kassen og putter
  // resultatet hit på siste submit. Bypass siste 90 dager + andre
  // payment-metoder ignorerer feltet.
  verificationToken: z.string().min(8).max(256).nullable().optional(),
});
export type CheckoutSubmitRequest = z.infer<typeof checkoutSubmitRequest>;

// Task #766 — Express-kasse start. Klienten sender de samme line-radene
// (med `unitPriceMinor`/`bundleId`) som en checkout-draft, sammen med
// `expectedTotalMinor` fra det forrige draft-svaret. Server re-priser med
// nøyaktig samme logikk som /checkout/drafts og avviser hvis totalen
// ikke matcher — slik at Vipps-arket ALDRI viser et beløp som avviker
// fra det kunden så i kassen. Server oppretter en placeholder-ordre +
// order_items (Vipps fyller inn ekte kundedata via webhook ved
// completion) og initierer Vipps eCom v2 redirect-flyt.
export const expressCheckoutStartRequest = z.object({
  lines: z.array(cartLine).min(1),
  provider: z.enum(["vipps"]),
  // Autoritativ totalsum fra forrige checkoutDraft-svar. Server avviser
  // requesten hvis re-prising ikke gir nøyaktig samme beløp.
  expectedTotalMinor: moneyMinor,
  // Relativ path på storefronten — server bygger absolutt URL via
  // konfigurert front-domene (ikke fra request-Origin) for å hindre
  // open-redirect via forfalsket header. `:orderId` byttes ut med
  // faktisk ordre-id før den sendes til PSP.
  successPath: z.string().min(1).max(500),
  cancelPath: z.string().min(1).max(500),
  displayCurrency: z.string().length(3).nullable().optional(),
  displayLocale: z.string().min(2).max(10).nullable().optional(),
});
export type ExpressCheckoutStartRequest = z.infer<typeof expressCheckoutStartRequest>;

export const expressCheckoutStartResponse = z.object({
  orderId: uuid,
  redirectUrl: z.string().url(),
  provider: z.string(),
  amountMinor: moneyMinor,
  currency: z.string().length(3),
});
export type ExpressCheckoutStartResponse = z.infer<typeof expressCheckoutStartResponse>;

export const checkoutSubmitResponse = z.object({
  orderId: uuid,
  orderNumber: z.string(),
  status: z.enum(["pending", "fraud_held", "confirmed"]),
  totalMinor: moneyMinor,
  currency: z.string().length(3),
  // Task #829 — valutaen kunden så i kassen (= `orders.display_currency`).
  // Returneres så takkesiden kan vise samme valuta som var aktiv
  // når ordren ble lagt inn, uavhengig av bokført currency.
  displayCurrency: z.string().length(3).nullable().optional(),
  receiptUrl: z.string().url().nullable().optional(),
  // Task #758 — surfacer faktisk innløst rabatt så kvitterings-siden
  // kan vise verdien uten å kalle /orders/:id på nytt. 0 når ingen
  // poeng ble brukt; positivt tall (i øre) når innløsning lyktes.
  loyaltyDiscountMinor: moneyMinor.optional(),
  loyaltyPointsRedeemed: z.number().int().nonnegative().optional(),
});
export type CheckoutSubmitResponse = z.infer<typeof checkoutSubmitResponse>;

// Task #767 — same-order-add-anbefaling vist på Takk-siden. Bygges
// server-side fra top-sellere i samme periode, eksklusive produkter
// som allerede ligger på ordren. Brukes både til å rendre forslagene
// og til å validere POST /orders/:id/add-line (klienten må sende en
// productId som faktisk er foreslått).
export const orderRecommendation = z.object({
  productId: uuid,
  productSlug: slug.nullable(),
  name: z.string(),
  priceMinor: moneyMinor,
  reason: z.string(),
});
export type OrderRecommendation = z.infer<typeof orderRecommendation>;

export const orderConfirmationResponse = z.object({
  orderId: uuid,
  orderNumber: z.string(),
  status: z.string(),
  totalMinor: moneyMinor,
  currency: z.string().length(3),
  // Task #829 — valutaen kunden så i kassen (= `orders.display_currency`).
  // Optional fordi gamle ordrer (før Task #829) ikke har feltet utfylt.
  displayCurrency: z.string().length(3).nullable().optional(),
  customer: z.object({
    customerId: uuid.nullable(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
  }),
  referralToken: z.string().min(1).optional(),
  // Task #805 — kundens permanente verve-kode opprettet ved ordre-
  // fullføring. Klienten kan vise koden direkte uten ekstra
  // /referral/me-kall. Optional fordi gamle ordrer (før hooken) eller
  // ordrer uten kjent customerId ikke har en kode tilgjengelig.
  referralCode: z.string().min(1).optional(),
  lines: z.array(z.object({
    productSlug: slug.nullable(),
    name: z.string(),
    qty: z.number().int().positive(),
    unitPriceMinor: moneyMinor,
  })),
  // Task #758 — kvitterings-siden viser brukt lojalitets-rabatt slik at
  // kunden ser sammenhengen mellom poeng-innløsning og betalt total.
  // 0/undefined betyr at ingen poeng ble innløst på ordren.
  loyaltyDiscountMinor: moneyMinor.optional(),
  loyaltyPointsRedeemed: z.number().int().nonnegative().optional(),
  // Task #767 — om ordren fortsatt kan endres av kunden via add-line.
  // Settes false når status er ut av "kunde-redigerbar"-vinduet
  // (shipped, cancelled, refunded, …).
  canAddLines: z.boolean().default(false),
  // Task #767 — same-order-add-forslag (0–N varer kunden kan slå på
  // samme faktura uten ny kasse). Tom liste betyr ingen forslag.
  recommendations: z.array(orderRecommendation).default([]),
  // Task #284 — fronten ordren tilhører. Lar takkesiden tilpasse
  // branding (navn, primærfarge, logo, hjem-lenke) per facade slik at
  // en ordre fra en annen front enn den lokalt-rendrede storefront-
  // appen får riktig visning i stedet for hardkodet Royal Tan-ramme.
  // `confirmationContent` er valgfri facade-driven konfig som styrer
  // hero-bilde, FAQ-seksjon, kryss-salgs-produkter og frakt-/betalings-
  // logoer på selve takkesiden. Lagres i `fronts.brandingExtra.
  // confirmationContent` (JSONB) — ingen DDL nødvendig.
  front: z
    .object({
      id: uuid,
      slug: slug,
      name: z.string(),
      domain: z.string().nullable().optional(),
      primaryColor: z.string().nullable().optional(),
      logoUrl: z.string().nullable().optional(),
      confirmationContent: z
        .object({
          hero: z
            .object({
              imageUrl: z.string().nullable().optional(),
              title: z.string().nullable().optional(),
              subtitle: z.string().nullable().optional(),
            })
            .nullable()
            .optional(),
          faq: z
            .array(
              z.object({
                question: z.string(),
                answer: z.string(),
              }),
            )
            .default([]),
          crossSell: z
            .array(
              z.object({
                productSlug: z.string(),
                name: z.string(),
                imageUrl: z.string().nullable().optional(),
                href: z.string().nullable().optional(),
              }),
            )
            .default([]),
          paymentLogos: z
            .array(z.object({ url: z.string(), alt: z.string().default("") }))
            .default([]),
          shippingLogos: z
            .array(z.object({ url: z.string(), alt: z.string().default("") }))
            .default([]),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});
export type OrderConfirmationResponse = z.infer<typeof orderConfirmationResponse>;

// Task #767 — POST /orders/:orderId/add-line
export const orderAddLineRequest = z.object({
  productId: uuid,
  qty: z.number().int().positive().max(10).default(1),
});
export type OrderAddLineRequest = z.infer<typeof orderAddLineRequest>;

// ---------------------------------------------------------------------
// (c) Kunde-data / portal
// ---------------------------------------------------------------------
export const portalAuthRequest = z.object({
  channel: z.enum(["sms", "email"]),
  identifier: z.string().min(3),
});
export const portalAuthVerify = z.object({
  channel: z.enum(["sms", "email"]),
  identifier: z.string().min(3),
  code: z.string().min(3).max(8),
});

export const portalCustomer = z.object({
  customerId: uuid,
  email: z.string().email(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  hasActiveSubscription: z.boolean(),
});
export type PortalCustomer = z.infer<typeof portalCustomer>;

// ---------------------------------------------------------------------
// (d) Anmeldelser
// ---------------------------------------------------------------------
export const reviewListItem = z.object({
  id: uuid,
  customerName: z.string(),
  rating: z.number().int().min(1).max(5),
  title: z.string().nullable(),
  body: z.string(),
  isVerifiedBuyer: z.boolean(),
  publishedAt: isoDate,
});
export const reviewListResponse = z.object({
  reviews: z.array(reviewListItem),
  total: z.number().int().nonnegative(),
  averageRating: z.number().min(0).max(5),
});
export type ReviewListResponse = z.infer<typeof reviewListResponse>;

export const reviewSubmitRequest = z.object({
  productId: uuid.optional(),
  // Task #622 — Storefronten skal helst sende slug i tillegg til (eller
  // i stedet for) productId, slik at aggregatoren kan koble på en
  // stabil nøkkel når katalogen re-importeres med nye id-er.
  productSlug: slug.optional(),
  customerName: z.string().min(1),
  customerEmail: z.string().email(),
  rating: z.number().int().min(1).max(5),
  title: z.string().nullable().optional(),
  body: z.string().min(2),
  orderToken: z.string().nullable().optional(),
});
export type ReviewSubmitRequest = z.infer<typeof reviewSubmitRequest>;

// ---------------------------------------------------------------------
// (e) Samtykker / GDPR
// ---------------------------------------------------------------------
export const consentRequest = z.object({
  customerId: uuid.nullable().optional(),
  orderId: uuid.nullable().optional(),
  termsVersionId: uuid.nullable().optional(),
  kind: z.enum([
    "terms",
    "privacy",
    "marketing",
    "subscription_terms",
    "cookies",
  ]),
  granted: z.boolean(),
});
export type ConsentRequest = z.infer<typeof consentRequest>;

// ---------------------------------------------------------------------
// (f) Tracking / pixel-relay
// ---------------------------------------------------------------------
export const trackingEventRequest = z.object({
  eventName: z.string().min(1),
  eventId: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  customerId: uuid.nullable().optional(),
  orderId: uuid.nullable().optional(),
  valueMinor: moneyMinor.nullable().optional(),
  currency: z.string().length(3).optional(),
  payload: z.record(z.unknown()).optional(),
});
export type TrackingEventRequest = z.infer<typeof trackingEventRequest>;

// ---------------------------------------------------------------------
// (g) Landing-pages / kampanje-innhold
// ---------------------------------------------------------------------
// Task #765 — Per-segment overstyring av blokk-props. `props` er Standard
// (anonymous), og `propsBySegment` kan inneholde fulle prop-sett for
// returning/subscriber. Render-laget faller tilbake til `props` når et
// segment mangler. Stilfeltene følger basis-blokken.
export const landingPageBlock = z.object({
  kind: z.string(),
  props: z.record(z.unknown()),
  styling: z.record(z.unknown()).optional(),
  propsBySegment: z.object({
    returning: z.record(z.unknown()).nullable().optional(),
    subscriber: z.record(z.unknown()).nullable().optional(),
  }).optional(),
});
export type LandingPageBlock = z.infer<typeof landingPageBlock>;

export const landingPage = z.object({
  slug,
  title: z.string(),
  blocks: z.array(landingPageBlock),
  seo: z.object({
    metaTitle: z.string().nullable(),
    metaDescription: z.string().nullable(),
    ogImage: z.string().nullable(),
  }),
});
export type LandingPage = z.infer<typeof landingPage>;

// ---------------------------------------------------------------------
// (h) Cookie-banner / CMP-konfigurasjon
// ---------------------------------------------------------------------
export const cookieBannerConfig = z.object({
  enabled: z.boolean(),
  position: z.enum(["bottom", "top", "modal"]).default("bottom"),
  acceptAllLabel: z.string().default("Godta alle"),
  rejectAllLabel: z.string().default("Avvis"),
  customizeLabel: z.string().default("Tilpass"),
  categories: z.array(z.object({
    key: z.string(),
    label: z.string(),
    description: z.string(),
    required: z.boolean(),
  })),
});
export type CookieBannerConfig = z.infer<typeof cookieBannerConfig>;

// Task #780 — Per-front design-slot innhold. Returneres som et map per
// surface (én side om gangen) slik at storefront-template kan lese det
// enkelt og pages bare trenger ett SDK-kall per side.
export const designSlotContent = z.object({
  title: z.string().max(200).optional(),
  body: z.string().max(4000).optional(),
  ctaLabel: z.string().max(80).optional(),
  ctaHref: z.string().max(500).optional(),
});
export type DesignSlotContent = z.infer<typeof designSlotContent>;
export const designSlotsResponse = z.object({
  surface: z.string(),
  slots: z.record(z.string(), designSlotContent),
});
export type DesignSlotsResponse = z.infer<typeof designSlotsResponse>;

// ---------------------------------------------------------------------
// (h2) I18n — språk- og valuta-velger på fronten (Task #828)
// ---------------------------------------------------------------------
//
// To ressurser:
//   * `i18nStringsResponse` — tekst-katalog for én locale, sammenslått
//     fra DEFAULT_I18N_STRINGS + per-front overrides server-side. Brukes
//     som fallback for hardkodede strenger i fronten.
//   * `localesResponse` — front-konfig (støttede språk/valutaer + base-
//     valuta) pluss en flat kurs-liste klienten kan mate inn i
//     `formatPrice` for visuell omregning.
//
// Server-implementasjonene ligger i `server/routes/i18n.ts` og er
// allerede aktive — denne kontrakten dokumenterer bare formen så SDK
// og fronter kan dele samme typer.
export const i18nStringsResponse = z.object({
  locale: z.string().min(2).max(10),
  strings: z.record(z.string(), z.string()),
});
export type I18nStringsResponse = z.infer<typeof i18nStringsResponse>;

export const localesRate = z.object({
  base: z.string().length(3),
  quote: z.string().length(3),
  rate: z.number().positive(),
  source: z.string(),
  effectiveDate: z.string().nullable(),
  // ISO-8601 tidspunkt for når kursen ble hentet/skrevet til DB. Brukes
  // av storefronten til å vise hvor ferske kursene er i tooltip ved
  // valuta-velgeren (Task #883). `null` for manuell rateMode der vi
  // ikke har en hente-tid (admin-konfigurert faktor).
  fetchedAt: z.string().datetime().nullable(),
});
export type LocalesRate = z.infer<typeof localesRate>;

export const localesResponse = z.object({
  supportedLocales: z.array(z.string().min(2).max(10)).min(1),
  defaultLocale: z.string().min(2).max(10),
  supportedCurrencies: z.array(z.string().length(3)).min(1),
  baseCurrency: z.string().length(3),
  rateMode: z.enum(["manual", "ecb_daily"]),
  priceSuffix: z.record(z.string(), z.string()),
  rates: z.array(localesRate),
  // Task #883 — den nyeste fetched_at på tvers av alle kursene som
  // serveren returnerer. Brukes som én samlet "sist oppdatert"-markør
  // i fronten uten at klienten må iterere over hele rate-listen.
  // `null` for fronter med rateMode='manual' (kursene er admin-konfig
  // og har ingen hente-tid).
  ratesFetchedAt: z.string().datetime().nullable(),
  catalog: z.object({
    currencies: z.array(z.string().length(3)),
    locales: z.array(z.string().min(2).max(10)),
  }),
});
export type LocalesResponse = z.infer<typeof localesResponse>;

// ---------------------------------------------------------------------
// (i) Bundles — "Kjøpes ofte sammen" (Task #750)
// ---------------------------------------------------------------------
export const bundleComponent = z.object({
  componentSku: z.string(),
  quantity: z.number().int().positive(),
  productId: uuid.nullable(),
  // Task #939: katalog-slug for komponenten — gjør det mulig for fronten
  // å rendre /produkt/:slug-lenker direkte uten ekstra `listProducts`-
  // oppslag. NULL hvis komponenten ikke er knyttet til et katalog-produkt.
  productSlug: z.string().nullable(),
  name: z.string().nullable(),
  unitPriceMinor: moneyMinor.nullable(),
  // Task #1974 — Additive felter for B-4 dynamic-render. Eksisterende
  // klienter (B-2 før) ignorerer dem trygt; nye klienter kan rendre
  // optional-toggle og min/max-quantity-stepper.
  isOptional: z.boolean().optional(),
  minQuantity: z.number().int().nonnegative().optional(),
  maxQuantity: z.number().int().positive().optional(),
  // Task #1977 — Bundle B-4: id på bundle_components-raden så klient kan
  // sende `bundleComponentId` per cart-line ved checkout.
  bundleComponentId: uuid.optional(),
  // Task #1977 — Bundle B-4: variant-valg per komponent. Tom liste når
  // komponenten ikke har varianter (defaulteres til komponent-SKU-en).
  variants: z.array(z.object({
    id: uuid,
    variantSku: z.string(),
    label: z.string(),
    productId: uuid.nullable().optional(),
    priceAdjustmentMinor: moneyMinor.nullable().optional(),
    isDefault: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  })).optional(),
});
export type BundleComponent = z.infer<typeof bundleComponent>;

export const bundle = z.object({
  id: uuid,
  bundleSku: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  bundlePriceMinor: moneyMinor.nullable(),
  currency: z.string().length(3).default("NOK"),
  components: z.array(bundleComponent),
  // Task #1974 — Additive felter. Alle valgfrie så kontrakten er
  // bakover-kompatibel med eksisterende storefront-klienter.
  kind: z.enum(["static", "dynamic", "seasonal", "gift_set"]).optional(),
  productId: uuid.nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  pickInstructions: z.string().nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validTo: z.string().datetime().nullable().optional(),
});
export type Bundle = z.infer<typeof bundle>;

export const bundleListResponse = z.object({
  bundles: z.array(bundle),
});
export type BundleListResponse = z.infer<typeof bundleListResponse>;

// ---------------------------------------------------------------------
// (j) Exit-intent-tilbud (Task #750)
// ---------------------------------------------------------------------
export const exitIntentConfig = z.object({
  enabled: z.boolean(),
  title: z.string(),
  body: z.string(),
  kind: z.enum(["discount", "ai"]),
  ctaLabel: z.string(),
  dismissLabel: z.string().default("Nei takk"),
  discountCode: z.string().nullable(),
  aiHandlerUrl: z.string().nullable(),
});
export type ExitIntentConfig = z.infer<typeof exitIntentConfig>;

// ---------------------------------------------------------------------
// (k) Segment-personalisering — hero per segment (Task #750)
// ---------------------------------------------------------------------
export const segmentKey = z.enum(["anonymous", "returning", "subscriber"]);
export type SegmentKey = z.infer<typeof segmentKey>;

export const segmentHeroVariant = z.object({
  title: z.string(),
  body: z.string(),
  ctaLabel: z.string(),
  ctaHref: z.string(),
  trust: z.string().nullable(),
});
export type SegmentHeroVariant = z.infer<typeof segmentHeroVariant>;

export const segmentHeroResponse = z.object({
  segment: segmentKey,
  enabled: z.boolean(),
  variants: z.object({
    anonymous: segmentHeroVariant,
    returning: segmentHeroVariant.nullable(),
    subscriber: segmentHeroVariant.nullable(),
  }),
});
export type SegmentHeroResponse = z.infer<typeof segmentHeroResponse>;

// Task #1511 — Kampanje-LP fra LandingsBygger (`/api/lp/:slug`).
// Storefront/preview velger riktig segment-variant per request og merger
// `contentBySegment[returning|subscriber]` over base-`content`. I responsen
// er `content` allerede den resolvede varianten (anonymous = base), og
// `_resolvedSegment` viser hvilket segment som ble valgt — slik at fronten
// kan rendre uten å gjenta valget. `contentBySegment` ekskluderes fra
// responsen for å unngå at sensitive segment-tekster lekker til feil
// publikum.
export const campaignPageSection = z.object({
  id: z.string(),
  type: z.string(),
  order: z.number(),
  content: z.record(z.unknown()),
});
export type CampaignPageSectionResponse = z.infer<typeof campaignPageSection>;

export const campaignPageResponse = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  status: z.string(),
  pageType: z.string(),
  sections: z.array(campaignPageSection),
  _resolvedSegment: segmentKey,
});
export type CampaignPageResponse = z.infer<typeof campaignPageResponse>;

// ---------------------------------------------------------------------
// (l) Quiz — produktquiz med svar-persist (Task #772) + admin-konfig
// (Task #781). Spørsmål, svar-alternativer og resultat-mapping styres
// fra admin-panelet (front_conversion_config.payload).
// ---------------------------------------------------------------------
export const quizAnswerEntry = z.object({
  questionId: z.string().min(1).max(120),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
});
export type QuizAnswerEntry = z.infer<typeof quizAnswerEntry>;

export const quizQuestionOption = z.object({
  value: z.string().min(1).max(120),
  label: z.string().min(1).max(200),
});
export type QuizQuestionOption = z.infer<typeof quizQuestionOption>;

export const quizQuestion = z.object({
  id: z.string().min(1).max(120),
  prompt: z.string().min(1).max(400),
  options: z.array(quizQuestionOption).min(2).max(10),
});
export type QuizQuestion = z.infer<typeof quizQuestion>;

// Resultat-regel: alle "match"-paret i `when` må være sanne for at
// regelen treffer. Første treff vinner. Bruk tom `when`-array for en
// generell fallback-regel.
// Task #824 — Per-regel rabatt-konfig for Quiz-konverterings-trakten.
// `kind=percent` → `value` er prosent (0-100). `kind=fixed_ore` → `value`
// er øre (heltall). `kind=free_shipping` → `value` ignoreres (sett 0).
// `hours` styrer hvor lenge den auto-genererte koden gjelder fra
// utstedelse. `scope=recommended_product` snevrer koden inn til det
// anbefalte produktet; `scope=all` tillater bruk på hele kassen.
//
// Task #839 — A/B-test av tilbud: hvis `variants` er satt og ikke-tom,
// velger backend en variant deterministisk basert på sessionToken-hash
// (vektet etter `weight`). De ytre kind/value/hours/scope-feltene
// brukes som default når variants mangler. variantKey persisteres på
// quiz_recommendation_offers.variant_key så admin-rapporten kan bryte
// ned konverteringen per variant.
export const quizDiscountKind = z.enum(["percent", "fixed_ore", "free_shipping"]);
export type QuizDiscountKind = z.infer<typeof quizDiscountKind>;

export const quizDiscountVariant = z.object({
  key: z.string().min(1).max(60),
  weight: z.number().int().positive().max(1000),
  kind: quizDiscountKind,
  value: z.number().int().nonnegative().max(1_000_000),
  hours: z.number().int().min(1).max(168),
  scope: z.enum(["recommended_product", "all"]).default("recommended_product"),
});
export type QuizDiscountVariant = z.infer<typeof quizDiscountVariant>;

export const quizDiscount = z.object({
  kind: quizDiscountKind,
  value: z.number().int().nonnegative().max(1_000_000),
  hours: z.number().int().min(1).max(168),
  scope: z.enum(["recommended_product", "all"]).default("recommended_product"),
  variants: z.array(quizDiscountVariant).max(8).optional(),
});
export type QuizDiscount = z.infer<typeof quizDiscount>;

export const quizResultRule = z.object({
  when: z.array(z.object({
    questionId: z.string().min(1).max(120),
    value: z.string().min(1).max(120),
  })).max(20),
  productSlug: slug,
  headline: z.string().max(200).nullable().optional(),
  body: z.string().max(800).nullable().optional(),
  // Task #824 — valgfri rabatt-konfig som genererer one-shot-kode + e-post
  // når regelen treffer (krever `quiz_conversion_funnel`-feature).
  discount: quizDiscount.nullable().optional(),
});
export type QuizResultRule = z.infer<typeof quizResultRule>;

export const quizDefinition = z.object({
  slug,
  title: z.string().min(1).max(200),
  intro: z.string().max(800).nullable().optional(),
  questions: z.array(quizQuestion).min(1).max(20),
  results: z.array(quizResultRule).max(40),
  defaultProductSlug: slug.nullable().optional(),
});
export type QuizDefinition = z.infer<typeof quizDefinition>;

export const quizConfig = z.object({
  enabled: z.boolean(),
  quizzes: z.array(quizDefinition).max(20),
});
export type QuizConfig = z.infer<typeof quizConfig>;

// Public storefront-respons for én quiz. `results` er bevisst utelatt —
// vi vil ikke avsløre mapping-tabellen i klienten. Anbefalingen
// returneres av POST /quiz/answers etter innsending.
export const quizPublicResponse = z.object({
  slug,
  title: z.string(),
  intro: z.string().nullable(),
  questions: z.array(quizQuestion),
});
export type QuizPublicResponse = z.infer<typeof quizPublicResponse>;

export const quizRecommendation = z.object({
  productSlug: slug,
  headline: z.string().nullable(),
  body: z.string().nullable(),
});
export type QuizRecommendation = z.infer<typeof quizRecommendation>;

export const quizStartRequest = z.object({
  quizSlug: slug,
  sessionToken: z.string().min(1).max(120).nullable().optional(),
});
export type QuizStartRequest = z.infer<typeof quizStartRequest>;

export const quizStartResponse = z.object({ ok: z.literal(true) });
export type QuizStartResponse = z.infer<typeof quizStartResponse>;

export const quizAnswerSubmitRequest = z.object({
  quizSlug: slug,
  sessionToken: z.string().min(1).max(120).nullable().optional(),
  answers: z.array(quizAnswerEntry).min(1).max(20),
  // Frivillig e-post for å motta auto-generert rabatt-kode.
  customerEmail: z.string().email().max(200).nullable().optional(),
  // Frivillig telefonnummer. Krever samme markedsføring-samtykke som e-post.
  customerPhone: z.string().min(4).max(32).nullable().optional(),
  // Eksplisitt markedsføring-samtykke. Må være true for at vi skal sende
  // den umiddelbare e-posten/SMS-en ELLER 2-timers-påminnelsen. Null/false
  // → koden returneres i HTTP-responsen, men ingen e-post/SMS sendes.
  marketingConsent: z.boolean().nullable().optional(),
});
export type QuizAnswerSubmitRequest = z.infer<typeof quizAnswerSubmitRequest>;

// Task #824 — Personalisert engangs-rabatt-kode utstedt til kunden når
// regelen som matchet hadde `discount`-konfig + funnel-featuren er på.
export const quizDiscountAward = z.object({
  code: z.string().min(1).max(64),
  kind: quizDiscountKind,
  value: z.number().int().nonnegative(),
  expiresAt: z.string(),
  emailStatus: z.enum(["sent", "skipped", "failed", "queued"]),
  // Task #839 — variantKey er satt når regelen hadde A/B-varianter.
  variantKey: z.string().min(1).max(60).nullable().optional(),
  smsStatus: z.enum(["sent", "skipped", "failed", "queued"]).nullable().optional(),
});
export type QuizDiscountAward = z.infer<typeof quizDiscountAward>;

export const quizAnswerSubmitResponse = z.object({
  ok: z.literal(true),
  answerId: uuid,
  recommendation: quizRecommendation.nullable().optional(),
  discount: quizDiscountAward.nullable().optional(),
});
export type QuizAnswerSubmitResponse = z.infer<typeof quizAnswerSubmitResponse>;

// ---------------------------------------------------------------------
// (m) Verve-bilde-kort — personlig delbart kort med kode (Task #787)
// ---------------------------------------------------------------------
export const referralSharePayloadResponse = z.object({
  code: z.string().min(1),
  url: z.string(),
  title: z.string(),
  body: z.string(),
  imageUrl: z.string(),
});
export type ReferralSharePayloadResponse = z.infer<typeof referralSharePayloadResponse>;

export const referralMyCodeResponse = z.object({
  code: z.string().min(1),
  firstName: z.string().nullable(),
  source: z.enum(["order", "portal_session"]),
});
export type ReferralMyCodeResponse = z.infer<typeof referralMyCodeResponse>;

// ---------------------------------------------------------------------
// Rute-katalog — én sannhet for både SDK og server-routes.
// ---------------------------------------------------------------------
export const STOREFRONT_API_BASE = "/api/storefront/v1" as const;

export const STOREFRONT_ROUTES = {
  // Visnings-data (a)
  productList:        { method: "GET",  path: "/products" },
  productBySlug:      { method: "GET",  path: "/products/:slug" },
  categoryList:       { method: "GET",  path: "/categories" },
  categoryBySlug:     { method: "GET",  path: "/categories/:slug" },
  articleList:        { method: "GET",  path: "/articles" },
  articleBySlug:      { method: "GET",  path: "/articles/:slug" },
  theme:              { method: "GET",  path: "/theme" },
  capabilities:       { method: "GET",  path: "/capabilities" },
  landingPage:        { method: "GET",  path: "/landing/:slug" },
  cookieBanner:       { method: "GET",  path: "/cookie-banner" },
  bundleList:         { method: "GET",  path: "/bundles" },
  exitIntent:         { method: "GET",  path: "/exit-intent" },
  segmentHero:        { method: "GET",  path: "/segment-hero" },

  // I18n / locale-velger (Task #828)
  i18nStrings:        { method: "GET",  path: "/i18n" },
  localesList:        { method: "GET",  path: "/locales" },

  // Checkout / ordre (b)
  checkoutDraft:      { method: "POST", path: "/checkout/drafts" },
  checkoutSubmit:     { method: "POST", path: "/checkout/submit" },
  // Task #766 — express-kasse (Vipps redirect). Apple Pay går helt
  // klient-side via PaymentRequest + checkoutSubmit, så vi trenger ingen
  // egen rute for det.
  checkoutExpressStart: { method: "POST", path: "/checkout/express-start" },
  orderConfirmation:  { method: "GET",  path: "/orders/:orderId" },
  // Task #767 — same-order-add: legg en vare til en eksisterende ordre
  // i samme fakturagrunnlag (uten ny kasse, uten nytt fraktgebyr).
  orderAddLine:       { method: "POST", path: "/orders/:orderId/add-line" },

  // Kunde-portal (c)
  portalAuthRequest:  { method: "POST", path: "/portal/auth/request" },
  portalAuthVerify:   { method: "POST", path: "/portal/auth/verify" },
  portalMe:           { method: "GET",  path: "/portal/me" },

  // Anmeldelser (d)
  reviewList:         { method: "GET",  path: "/reviews" },
  reviewSubmit:       { method: "POST", path: "/reviews" },

  // Samtykker (e)
  consentSubmit:      { method: "POST", path: "/consent" },

  // Exit-intent lead-capture (e2) — gated på exit_intent
  exitIntentLead:     { method: "POST", path: "/exit-intent/lead" },

  // Tracking (f)
  trackingEvent:      { method: "POST", path: "/tracking/event" },

  // Søk (h) — Task #2011 (SS-1)
  search:             { method: "GET",  path: "/search" },
  searchSuggest:      { method: "GET",  path: "/search/suggest" },

  // Quiz (l)
  quizAnswers:        { method: "POST", path: "/quiz/answers" },
  quizBySlug:         { method: "GET",  path: "/quiz/:slug" },
  quizStart:          { method: "POST", path: "/quiz/start" },

  // Verve-bilde-kort (m)
  referralCardImage:    { method: "GET", path: "/referral/card/:code.png" },
  referralSharePayload: { method: "GET", path: "/referral/share-payload" },
  referralMyCode:       { method: "GET", path: "/referral/me" },

  // Re-bestilling (n) — Task #786
  reorderLookup:        { method: "GET",  path: "/reorder/:nonce" },
  reorderConfirm:       { method: "POST", path: "/reorder/:nonce/confirm" },

  // Try-on / "Se på meg" (m) — Task #785
  tryOnCreate:        { method: "POST", path: "/try-on/session" },
  tryOnGet:           { method: "GET",  path: "/try-on/session/:id" },

  // Live-shopping (n) — Task #820
  liveShowBySlug:     { method: "GET",  path: "/live/:slug" },
  liveShowEvent:      { method: "POST", path: "/live/:slug/event" },
  // Task #826 — sanntids-tilstand: deltakerteller, reaksjoner, chat.
  liveShowLive:       { method: "GET",  path: "/live/:slug/live" },

  // Task #780 — Per-front design-slot innhold (admin-styrt tekst per side).
  designSlots:        { method: "GET",  path: "/design-slots/:surface" },

  // Task #2003 (RR-1) — Selvbetjent retur-skjema.
  returnLookup:       { method: "POST", path: "/returns/lookup" },
  returnSubmit:       { method: "POST", path: "/returns" },
  returnUploadUrl:    { method: "POST", path: "/returns/upload-url" },
} as const;

export type StorefrontRouteName = keyof typeof STOREFRONT_ROUTES;

// Hvilke ruter er gated av hvilke feature-flags. Brukes både av server-
// middleware og av SDK-en når den bygger `getCapabilities()`-svaret.
export const ROUTE_FEATURE_GATES: Partial<Record<StorefrontRouteName, string>> = {
  portalAuthRequest:  "customer_portal",
  portalAuthVerify:   "customer_portal",
  portalMe:           "customer_portal",
  reviewList:         "reviews",
  reviewSubmit:       "reviews",
  cookieBanner:       "cookie_banner",
  trackingEvent:      "tracking_pixels",
  bundleList:         "bundles",
  exitIntent:         "exit_intent",
  exitIntentLead:     "exit_intent",
  segmentHero:        "segment_personalization",
  quizAnswers:        "quiz",
  quizBySlug:         "quiz",
  quizStart:          "quiz",
  tryOnCreate:        "try_on",
  tryOnGet:           "try_on",
  liveShowBySlug:     "live_shopping",
  liveShowEvent:      "live_shopping",
  liveShowLive:       "live_shopping",
};

// ---------------------------------------------------------------------
// Task #786 — Forhåndsutfylt re-bestilling fra e-post / SMS.
// ---------------------------------------------------------------------
export const reorderAddress = z.object({
  fullName: z.string().nullable(),
  address: z.string().nullable(),
  zipCode: z.string().nullable(),
  city: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
});
export type ReorderAddress = z.infer<typeof reorderAddress>;

export const reorderPaymentMethod = z.object({
  kind: z.string(),
  label: z.string().nullable(),
  saved: z.boolean(),
});
export type ReorderPaymentMethod = z.infer<typeof reorderPaymentMethod>;

export const reorderLookupResponse = z.object({
  ok: z.literal(true),
  product: z.object({
    id: uuid,
    slug,
    name: z.string(),
    priceMinor: moneyMinor,
    currency: z.string().length(3).default("NOK"),
    imageUrl: z.string().url().nullable(),
  }),
  quantity: z.number().int().min(1).max(10).default(1),
  intervalDays: z.number().int().positive(),
  shippingTo: reorderAddress,
  paymentMethod: reorderPaymentMethod.nullable(),
  expiresAt: isoDate,
});
export type ReorderLookupResponse = z.infer<typeof reorderLookupResponse>;

export const reorderConfirmRequest = z.object({
  // Valgfrie overstyringer fra UI-en (små redigeringsknapper).
  shippingTo: reorderAddress.partial().optional(),
  quantity: z.number().int().min(1).max(10).optional(),
});
export type ReorderConfirmRequest = z.infer<typeof reorderConfirmRequest>;

export const reorderConfirmResponse = z.object({
  ok: z.literal(true),
  orderId: uuid,
  orderNumber: z.string(),
});
export type ReorderConfirmResponse = z.infer<typeof reorderConfirmResponse>;

// Exit-intent lead-capture: e-post + valgfri kode-referanse. Server
// validerer e-posten, persisterer marketing-samtykke og returnerer den
// kode-en admin har konfigurert (eller bekrefter at det er sendt).
export const exitIntentLeadRequest = z.object({
  email: z.string().email(),
  code: z.string().max(64).nullable().optional(),
});
export type ExitIntentLeadRequest = z.infer<typeof exitIntentLeadRequest>;

export const exitIntentLeadResponse = z.object({
  ok: z.literal(true),
  code: z.string().nullable(),
  consentId: z.string().nullable(),
});
export type ExitIntentLeadResponse = z.infer<typeof exitIntentLeadResponse>;

// ---------------------------------------------------------------------
// (m) AR-lett "Se på meg" / try-on (Task #785)
//
// Klienten laster opp et bilde (base64-PNG/JPEG) sammen med ønsket
// nyanse-hex og produktets id. Server validerer GDPR-samtykke, sjekker
// rate-limit per IP (3/time), persisterer rad i `try_on_sessions`,
// kaller OpenAI image-edit asynkront og returnerer session-id som
// klienten kan polle på via GET. Bilder lagres i private object
// storage og slettes etter 24 timer av en cron-jobb.
// ---------------------------------------------------------------------
export const tryOnSessionStatus = z.enum(["pending", "ready", "failed"]);
export type TryOnSessionStatus = z.infer<typeof tryOnSessionStatus>;

export const tryOnCreateRequest = z.object({
  productId: uuid,
  // 6-sifret hex med #-prefiks, f.eks. "#C68A5B".
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  // base64-encoded image (uten data:-prefiks). Server validerer størrelse
  // (≤ 5 MB) og MIME (kun PNG/JPEG).
  imageBase64: z.string().min(64),
  imageMime: z.enum(["image/png", "image/jpeg"]),
  // GDPR — eksplisitt samtykke til at bildet brukes til generering og
  // slettes etter 24t. Server avviser uten dette flagget.
  consent: z.literal(true),
});
export type TryOnCreateRequest = z.infer<typeof tryOnCreateRequest>;

export const tryOnSessionView = z.object({
  id: uuid,
  productId: uuid,
  colorHex: z.string(),
  status: tryOnSessionStatus,
  inputImageUrl: z.string().nullable(),
  outputImageUrl: z.string().nullable(),
  errorMessage: z.string().nullable(),
  expiresAt: isoDate,
});
export type TryOnSessionView = z.infer<typeof tryOnSessionView>;

export const tryOnCreateResponse = tryOnSessionView;
export type TryOnCreateResponse = z.infer<typeof tryOnCreateResponse>;

// ---------------------------------------------------------------------
// (n) Live-shopping (Task #820)
//
// Storefront henter live-show-konfigen via slug, rendrer video-spilleren
// (HLS / YouTube / Vimeo) og en produkt-overlay-kø. Hvert overlay har
// `cueAtSec` (offset i sekunder fra `startAt`) og `durationSec` slik at
// klienten kan time visningen mot den lokale video-tidslinjen. Klienten
// rapporterer interaksjons-events via `liveShowEvent` slik at admin kan
// generere en post-show-rapport.
// ---------------------------------------------------------------------
export const liveShowVideoKind = z.enum(["hls", "youtube", "vimeo"]);
export type LiveShowVideoKindContract = z.infer<typeof liveShowVideoKind>;

export const liveShowStatus = z.enum(["draft", "scheduled", "live", "ended", "archived"]);
export type LiveShowStatusContract = z.infer<typeof liveShowStatus>;

export const liveShowOverlay = z.object({
  id: uuid,
  productId: uuid.nullable(),
  productSlug: slug,
  productName: z.string(),
  priceMinor: moneyMinor,
  imageUrl: z.string().nullable(),
  cueAtSec: z.number().int().nonnegative(),
  durationSec: z.number().int().positive(),
  pinned: z.boolean(),
});
export type LiveShowOverlay = z.infer<typeof liveShowOverlay>;

export const liveShowPublic = z.object({
  id: uuid,
  slug,
  title: z.string(),
  description: z.string().nullable(),
  videoKind: liveShowVideoKind,
  videoUrl: z.string(),
  posterUrl: z.string().nullable(),
  startAt: isoDate,
  endAt: isoDate,
  status: liveShowStatus,
  // Aktiv rabattkode under sendingen (rå kode — apply-validering kjører
  // server-side ved checkout). Null = ingen kampanjekode.
  discountCode: z.string().nullable(),
  products: z.array(liveShowOverlay),
});
export type LiveShowPublic = z.infer<typeof liveShowPublic>;

export const LIVE_SHOW_EVENT_KINDS_CONTRACT = [
  "view",
  "product_view",
  "product_click",
  "buy_started",
  "buy_completed",
  "heartbeat",
  "reaction",
  "chat",
] as const;
export const liveShowEventKind = z.enum(LIVE_SHOW_EVENT_KINDS_CONTRACT);
export type LiveShowEventKindContract = z.infer<typeof liveShowEventKind>;

// Maks lengder for chat/reaction-payload — håndheves også serverside.
export const LIVE_SHOW_CHAT_MAX = 200;
export const LIVE_SHOW_EMOJI_MAX = 8;

export const liveShowEventRequest = z.object({
  kind: liveShowEventKind,
  productSlug: slug.nullable().optional(),
  visitorId: z.string().nullable().optional(),
  orderId: uuid.nullable().optional(),
  amountMinor: moneyMinor.nullable().optional(),
  // For `chat`: { text: string }. For `reaction`: { emoji: string }.
  metadata: z.record(z.unknown()).nullable().optional(),
});
export type LiveShowEventRequest = z.infer<typeof liveShowEventRequest>;

export const liveShowEventResponse = z.object({
  ok: z.literal(true),
});
export type LiveShowEventResponse = z.infer<typeof liveShowEventResponse>;

// Live-tilstand under sending: deltakerteller + ferskeste reaksjoner og
// chat-meldinger. Polles av storefront og admin under sending.
export const liveShowChatMessage = z.object({
  id: z.string(),
  text: z.string(),
  visitorId: z.string().nullable(),
  createdAt: isoDate,
});
export type LiveShowChatMessage = z.infer<typeof liveShowChatMessage>;

export const liveShowReactionItem = z.object({
  id: z.string(),
  emoji: z.string(),
  visitorId: z.string().nullable(),
  createdAt: isoDate,
});
export type LiveShowReactionItem = z.infer<typeof liveShowReactionItem>;

export const liveShowLiveResponse = z.object({
  // Antall unike visitorIds som har sendt en hendelse de siste 60 sek.
  participants: z.number().int().nonnegative(),
  messages: z.array(liveShowChatMessage),
  reactions: z.array(liveShowReactionItem),
  serverTime: isoDate,
});
export type LiveShowLiveResponse = z.infer<typeof liveShowLiveResponse>;

// ---------------------------------------------------------------------
// (h) Søk — Task #2011 (SS-1)
// ---------------------------------------------------------------------
// Server-side full-text-søk + fuzzy fall-back. SS-2 monterer UI mot
// disse rutene; klient-substring-matching i Sok.tsx fjernes der.
export const searchProductHit = z.object({
  id: uuid,
  slug,
  name: z.string(),
  description: z.string().nullable(),
  imageUrl: z.string().nullable(),
  priceMinor: moneyMinor.nullable(),
  rank: z.number(),
  matchKind: z.enum(["fts", "trigram"]),
});
export type SearchProductHit = z.infer<typeof searchProductHit>;

export const searchResponse = z.object({
  query: z.string(),
  // Task #2014 (SS-4) — server-tildelt UUID som binder denne søke-økten
  // (impression → click → refined → abandoned). Klienten må sende
  // `queryId` i payload på alle etterfølgende tracking-events.
  queryId: z.string(),
  products: z.array(searchProductHit),
  totalCount: z.number().int().nonnegative(),
  tookMs: z.number().int().nonnegative(),
  hadTypoCorrection: z.boolean(),
});
export type SearchResponse = z.infer<typeof searchResponse>;

export const searchSuggestion = z.object({
  kind: z.enum(["product", "query"]),
  text: z.string(),
  slug: z.string().nullable(),
});
export type SearchSuggestion = z.infer<typeof searchSuggestion>;

export const searchSuggestResponse = z.object({
  suggestions: z.array(searchSuggestion),
});
export type SearchSuggestResponse = z.infer<typeof searchSuggestResponse>;

// ---------------------------------------------------------------------
// Task #2003 (RR-1) — Selvbetjent retur-skjema.
// Standardisert årsak-taksonomi (matcher RETURN_REASON_CODES i
// shared/schema/billing.ts) + multi-felt ordre-oppslag + linje-utvalg
// + bilde-vedlegg via signed PUT mot object storage.
// ---------------------------------------------------------------------
export const returnReasonCode = z.enum([
  "not_as_described",
  "damaged",
  "wrong_item",
  "changed_mind",
  "too_late",
  "quality",
  "other",
]);
export type ReturnReasonCode = z.infer<typeof returnReasonCode>;

export const returnRequestType = z.enum([
  "angrerett",
  "reklamasjon",
  "bytt",
  "annet",
]);
export type ReturnRequestType = z.infer<typeof returnRequestType>;

// Multi-modus oppslag — kunden velger én av fire identifikasjons-modi:
//   1. orderRef + (email|phone|zipCode)   — direkte oppslag, single match
//   2. email + approxDate                 — ingen ordre-nr, fuzzy dato
//   3. phone + approxDate                 — ingen ordre-nr, fuzzy dato
//   4. name + zipCode                     — fallback uten kontakt-info
//
// Server normaliserer (case/trim/digits-only) og kan returnere én av
// to respons-varianter: `single` (eksakt match) eller `multiMatch`
// (flere kandidater — viser maskerte stubs så kunden bekrefter hvilken
// ordre uten at vi lekker andre kunders data).
export const returnLookupRequest = z.object({
  orderRef: z.string().trim().min(1).max(64).optional(),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().min(4).max(32).optional(),
  zipCode: z.string().trim().min(2).max(16).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  // ISO-dato (YYYY-MM-DD) — server matcher ±7 dager rundt orderDate.
  approxDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).refine(
  (v) => {
    const hasOrderRef = Boolean(v.orderRef);
    const hasContactWithRef = hasOrderRef && Boolean(v.email || v.phone || v.zipCode);
    const hasEmailDate = Boolean(v.email && v.approxDate);
    const hasPhoneDate = Boolean(v.phone && v.approxDate);
    const hasNameZip = Boolean(v.name && v.zipCode);
    return hasContactWithRef || hasEmailDate || hasPhoneDate || hasNameZip;
  },
  {
    message:
      "Bruk én av: ordrenummer + e-post/telefon/postnr, e-post + dato, telefon + dato, eller navn + postnr",
  },
);
export type ReturnLookupRequest = z.infer<typeof returnLookupRequest>;

export const returnLookupLine = z.object({
  orderItemId: z.string(),
  productName: z.string(),
  sku: z.string().nullable(),
  quantity: z.number().int().positive(),
  unitPriceOre: z.number().int().nonnegative(),
});

export const returnLookupSingleMatch = z.object({
  matchType: z.literal("single"),
  orderId: z.string(),
  wooOrderId: z.string().nullable(),
  customerName: z.string(),
  orderDate: isoDate,
  withinWithdrawalWindow: z.boolean(),
  withdrawalDeadline: isoDate.nullable(),
  totalOre: z.number().int().nonnegative(),
  currency: z.string(),
  lines: z.array(returnLookupLine),
  // Eksisterende åpne saker mot ordren — UI-en bruker dette til å
  // hindre dobbel-innsending mens en sak er pending/approved.
  hasOpenWithdrawal: z.boolean(),
});

// Maskert kandidat — viser nok info til at kunden gjenkjenner ordren
// uten å eksponere andres PII. UI viser "ordre fra <dato>, slutter på
// e@d***.no, sum 449,- ".
export const returnLookupCandidate = z.object({
  orderId: z.string(),
  wooOrderId: z.string().nullable(),
  orderDate: isoDate,
  // Maskerte stubs — server bygger disse, klient viser dem rått.
  emailMasked: z.string().nullable(),
  phoneMasked: z.string().nullable(),
  nameMasked: z.string().nullable(),
  zipMasked: z.string().nullable(),
  totalOre: z.number().int().nonnegative(),
  currency: z.string(),
});

export const returnLookupMultiMatch = z.object({
  matchType: z.literal("multi"),
  candidates: z.array(returnLookupCandidate).max(10),
});

export const returnLookupResponse = z.discriminatedUnion("matchType", [
  returnLookupSingleMatch,
  returnLookupMultiMatch,
]);
export type ReturnLookupResponse = z.infer<typeof returnLookupResponse>;

export const returnSubmitRequest = z.object({
  orderId: z.string().min(1),
  // Identifikator-feltene fra lookup — server re-validerer identitet
  // i tilfelle klient hopper over lookup-steget eller orderId er
  // gjettet.
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().min(4).max(32).optional(),
  zipCode: z.string().trim().min(2).max(16).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  requestType: returnRequestType,
  reasonCode: returnReasonCode,
  reasonText: z.string().trim().max(1000).optional(),
  lines: z.array(z.object({
    orderItemId: z.string().min(1),
    quantity: z.number().int().positive(),
  })).min(1).max(50),
  // Sti returnert fra /returns/upload-url etter at kunden lastet opp
  // bildet direkte til signed PUT-URL-en. Server normaliserer til
  // /objects/<id>-format før lagring. OBLIGATORISK når
  // requestType='reklamasjon' og return_policy.requirePhotoForReklamasjon
  // er true (default).
  customerPhotoPath: z.string().max(512).optional(),
  // Klient-generert UUID — server dedupliserer på (orderId, idempotencyKey)
  // i 24t så dobbel-klikk / nettverks-retry ikke produserer to saker.
  idempotencyKey: z.string().trim().min(8).max(128),
});
export type ReturnSubmitRequest = z.infer<typeof returnSubmitRequest>;

export const returnSubmitResponse = z.object({
  ok: z.literal(true),
  withdrawalRequestId: z.string(),
  status: z.string(),
  // Foreslått refusjon i øre (auto-beregnet fra valgte linjer; admin
  // kan justere ved godkjenning).
  proposedRefundAmountOre: z.number().int().nonnegative(),
  // RR-1 logger fraud-signaler men enforcer ingenting; UI viser kun
  // bekreftelse. RR-2 vil bytte til `requiresReview: boolean`.
  flaggedForReview: z.boolean(),
});
export type ReturnSubmitResponse = z.infer<typeof returnSubmitResponse>;

export const returnUploadUrlRequest = z.object({
  contentType: z.string().trim().max(128).optional(),
});
export type ReturnUploadUrlRequest = z.infer<typeof returnUploadUrlRequest>;

export const returnUploadUrlResponse = z.object({
  uploadUrl: z.string().url(),
  // Sti UI-en sender tilbake i /returns body — server normaliserer
  // signed-URL-en til en /objects/<id>-sti før den persisteres.
  objectPath: z.string(),
  expiresInSeconds: z.number().int().positive(),
});
export type ReturnUploadUrlResponse = z.infer<typeof returnUploadUrlResponse>;
