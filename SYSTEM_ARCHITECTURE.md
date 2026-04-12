# Royal Tan (betakaroten.plus) — Complete System Architecture

> **Formål**: Denne dokumentasjonen gir en fullstendig oversikt over hele systemet slik at en LLM, utvikler eller arkitekt kan forstå hver komponent, dataflyt, integrasjon og beslutning i prosjektet.

---

## 1. Prosjektoversikt

**Royal Tan** er en norsk luksus e-handelsplattform som selger betakaroten-tilskuddet "Royal Tan" via abonnement. Plattformen består av:

- **Offentlig nettside** — Konverteringsfokusert produktside med luksus dark/gold-estetikk
- **MatrixCORE** — Komplett admin-panel for alle forretningsoperasjoner
- **Vita Pura Ads Portal** — Partnerportal for eksterne annonsepartnere
- **Mobilportal** — Forenklet admin-grensesnitt på `/app/`

**Merkevareprofil (Royal Tan)**:
- Bakgrunn: `#1C1C1C` / `#0C0C0C`
- Gull: `#D4AF37` / `#E5C76B` / `#C9A432`
- Font: Playfair Display (serif)
- Valuta: NOK, hele kroner (ingen øre-divisjon)

**Admin-design (MatrixCORE)**:
- Hvit/stone-palett (`stone-100` bakgrunn)
- Ingen `rounded-xl/lg/2xl/full`, ingen skygger, ingen blå aksenter
- Flate KPI-kort
- Mørk `#1C1C1C` kun for Orb-widget og varsler

---

## 2. Teknisk Stack

### Frontend
| Komponent | Teknologi |
|---|---|
| Rammeverk | React 19 + TypeScript |
| Bundler | Vite 7 |
| Styling | Tailwind CSS v4 + shadcn/ui (Radix-basert) |
| State management | TanStack React Query |
| Routing | wouter |
| Animasjoner | Framer Motion |
| Grafer/Diagrammer | Recharts |
| Rik tekst-editor | Tiptap (med 15+ extensions) |
| Bildeeditor | react-filerobot-image-editor |
| Drag & Drop | @dnd-kit |
| Video | Remotion |

### Backend
| Komponent | Teknologi |
|---|---|
| Runtime | Node.js + Express |
| Språk | TypeScript (tsx runner) |
| ORM | Drizzle ORM |
| Database | PostgreSQL |
| Sanntid | WebSocket (ws) |
| PDF | PDFKit |
| Bildeprosessering | Sharp |
| Geo-lokasjon | geoip-lite |
| User Agent | ua-parser-js |
| Maskinlæring | TensorFlow.js, ml-kmeans |
| Web scraping | Puppeteer |
| Video rendering | Remotion + FFmpeg |

### TypeScript-aliaser
```
@/ → client/src/
@shared/ → shared/
```

### Scripts
```bash
npm run dev          # Utviklingsserver (tsx server/index.ts)
npm run build        # Produksjonsbygg (script/build.ts)
npm run start        # Produksjon (node dist/index.cjs)
npm run db:push      # Synk Drizzle-skjema til PostgreSQL
npm run check        # TypeScript typesjekk
```

---

## 3. Prosjektstruktur

```
betakaroten.plus/
├── client/                          # React frontend
│   ├── index.html                   # HTML shell med Meta Pixel + gtag
│   └── src/
│       ├── App.tsx                  # Router, alle routes
│       ├── main.tsx                 # React entry point
│       ├── index.css                # Tailwind + globale stiler
│       ├── contexts/
│       │   ├── AdminDataContext.tsx  # Admin-data provider
│       │   └── VisitorScoreContext.tsx # Besøkerscoring provider
│       ├── hooks/
│       │   ├── useAnalytics.ts      # Sidevisninger, konverteringer, funnel
│       │   ├── useABTest.ts         # A/B-testing logikk
│       │   ├── useEnhancedTracking.ts # Utvidet sporing
│       │   ├── useUtmCapture.ts     # UTM-parameterfangst
│       │   ├── useVisitorScore.ts   # Sanntids besøkerscoring
│       │   ├── useWebSocket.ts      # WebSocket-tilkobling
│       │   ├── usePageContent.ts    # Sideinnhold-hook
│       │   ├── usePermissions.ts    # Tilgangskontroll
│       │   ├── use-mobile.tsx       # Mobildeteksjon
│       │   ├── use-toast.ts         # Toast-varsler
│       │   └── use-upload.ts        # Filopplasting
│       ├── lib/
│       │   ├── visitor.ts           # Besøker-ID, fingerprinting, UTM
│       │   ├── fbTracking.ts        # Facebook Pixel + CAPI
│       │   ├── gadsTracking.ts      # Google Ads + GA4 + Enhanced Conv.
│       │   ├── queryClient.ts       # TanStack Query klient
│       │   ├── productConfig.ts     # Produktkonfigurasjon
│       │   ├── admin-utils.ts       # Admin-hjelpefunksjoner
│       │   ├── admin-tooltips.ts    # Admin tooltip-tekster
│       │   ├── article-styles.ts    # Artikkel CSS-stiler
│       │   ├── article-widgets.ts   # Editor-widgets definisjon
│       │   ├── sanitize.ts          # HTML-sanitering (DOMPurify)
│       │   └── utils.ts             # Generelle hjelpefunksjoner
│       ├── pages/
│       │   ├── admin/               # Admin-panel (MatrixCORE)
│       │   ├── landing/             # Landingssider (7 varianter)
│       │   ├── partner/             # Vita Pura partnerportal
│       │   ├── portal/              # Mobilportal
│       │   ├── home.tsx             # Forside
│       │   ├── bestill.tsx          # Bestillingsside
│       │   ├── blogg.tsx            # Blogg/artikler
│       │   ├── article.tsx          # Enkeltartikkel
│       │   ├── erfaringer.tsx       # Kundeanmeldelser
│       │   ├── takk.tsx             # Takk-side (etter kjøp)
│       │   └── ... (20+ sider)
│       └── components/
│           ├── admin/               # 120+ admin-komponenter
│           ├── landing/             # Landingsside-komponenter
│           ├── ui/                  # shadcn/ui base-komponenter
│           ├── editor-widgets/      # Tiptap editor-widgets
│           ├── AICopilotChat.tsx    # Orb AI chat-grensesnitt
│           ├── ExitIntentChat.tsx   # Exit-intent AI-chat
│           ├── ReviewSection.tsx    # Anmeldelsesseksjon
│           ├── RichTextEditor.tsx   # Tiptap-editor wrapper
│           ├── MediaLibrary.tsx     # Mediebibliotek
│           ├── ContentCalendar.tsx  # Innholdskalender
│           └── ... (15+ komponenter)
│
├── server/                          # Express backend
│   ├── index.ts                     # Server entry, middleware setup
│   ├── routes.ts                    # Route-registrering
│   ├── db.ts                        # Database-tilkobling (Drizzle + pg)
│   ├── storage.ts                   # IStorage interface + implementasjon
│   ├── auth.ts                      # Autentisering (admin + partner)
│   ├── logger.ts                    # Strukturert logging
│   ├── vite.ts                      # Vite dev-server integrasjon
│   ├── static.ts                    # Statisk filservering
│   ├── compression.ts              # Response-komprimering
│   │
│   ├── routes/                      # 45 route-moduler
│   │   ├── tracking.ts             # Sidevisninger, konverteringer, FB/Google
│   │   ├── analytics.ts            # Dashbord-data, trafikk, funnel
│   │   ├── orders.ts               # Ordrebehandling, WooCommerce
│   │   ├── ads.ts                  # Kampanjer, kreativ studio
│   │   ├── ad-tracking.ts          # Piksel + klikk-redirect
│   │   ├── ads-partner-reports.ts  # Partnerrapporter + AI
│   │   ├── partner.ts              # Partnerportal-API
│   │   ├── orb.ts                  # Orb AI-assistent
│   │   ├── orb-transcribe.ts       # Stemme-til-tekst
│   │   ├── orb-tts.ts              # Tekst-til-stemme
│   │   ├── reports.ts              # Rapportverkstedet (AI)
│   │   ├── content-articles.ts     # Artikkel-CRUD
│   │   ├── content-plans.ts        # Innholdsplaner
│   │   ├── content-intelligence.ts # Innholds-AI
│   │   ├── creative-studio.ts      # Kreativt Verksted
│   │   ├── marketing-platform.ts   # Google/Meta OAuth
│   │   ├── marketing-center.ts     # Markedsføringsdashbord
│   │   ├── marketing-admin.ts      # Annonseadministrasjon
│   │   ├── marketing-ai.ts         # AI markedsføringsverktøy
│   │   ├── seo-tools.ts            # SEO-verktøy
│   │   ├── reviews.ts              # Anmeldelsesadministrasjon
│   │   ├── prediction.ts           # Prediksjonsmotor-API
│   │   ├── experiments.ts          # A/B-testing
│   │   ├── hypothesis.ts           # Hypotesemotor
│   │   ├── intelligence.ts         # Kundeintelligens
│   │   ├── notifications.ts        # Varslinger
│   │   ├── portal.ts               # Mobilportal-API
│   │   ├── kaptein.ts              # Kaptein (eldre AI-chat)
│   │   ├── command-chat.ts         # Kommandolinje-chat
│   │   └── ... (20+ andre)
│   │
│   ├── services/                    # 9 forretningslogikk-tjenester
│   │   ├── analytics-service.ts         # Analyse, attribusjon
│   │   ├── analytics-advanced-service.ts # Avansert analyse
│   │   ├── ads-service.ts               # Kampanjeadministrasjon
│   │   ├── ads-creative-service.ts      # Kreativ produksjon
│   │   ├── ads-partner-report-service.ts # Partnerrapporter
│   │   ├── ads-ai-analysis-service.ts   # AI-analyse av kampanjer
│   │   ├── intelligence-service.ts      # Kundeintelligens
│   │   ├── sales-dashboard-service.ts   # Salgsdashbord
│   │   └── segment-service.ts          # Segmentering
│   │
│   ├── scheduler/                   # Bakgrunnsjobber
│   │   ├── index.ts                 # Hovedscheduler
│   │   ├── analytics-jobs.ts        # GA4/GSC-synk, modelltrening
│   │   ├── content-generation.ts    # AI artikkelgenerering
│   │   ├── content-pipeline.ts      # Innholdspipeline
│   │   ├── ecommerce-jobs.ts        # WooCommerce-synk, svindel
│   │   └── marketing-jobs.ts        # Annonsesynk
│   │
│   ├── anthropic/                   # Claude AI-integrasjon
│   │   ├── client.ts                # Anthropic SDK-klient
│   │   ├── index.ts                 # Eksportmodul
│   │   ├── article-generation.ts    # Artikkelgenerering
│   │   ├── article-complete.ts      # Artikkelfullføring
│   │   ├── article-tools.ts         # Artikkel-AI-verktøy
│   │   └── ad-generation.ts         # Annonsegenerering
│   │
│   ├── storage/                     # Databaseoperasjoner per domene
│   │   ├── core.ts                  # Bruker, sesjon, sidevisning
│   │   ├── orders.ts               # Ordre, kunder
│   │   ├── content.ts              # Artikler, kategorier
│   │   ├── marketing.ts            # Kampanjer, varianter
│   │   ├── system.ts               # System, logging
│   │   └── types.ts                # TypeScript-typer
│   │
│   ├── video/                       # Videoproduksjon
│   │   ├── Root.tsx                 # Remotion root
│   │   ├── renderer.ts             # Video-rendering
│   │   └── compositions/           # Remotion-komposisjoner
│   │
│   ├── replit_integrations/         # Replit-tjenester
│   │   └── object_storage/         # Objektlagring
│   │
│   ├── facebook.ts                  # Meta CAPI-integrasjon
│   ├── google-ads.ts                # Google Ads API + Enhanced Conv.
│   ├── google-analytics.ts          # GA4 Data API
│   ├── google-search-console.ts     # GSC API
│   ├── google-indexing-api.ts       # Google Indexing API
│   ├── woocommerce.ts              # WooCommerce REST API
│   ├── woo-webhook.ts              # WooCommerce webhooks
│   ├── woo-retry.ts                # WooCommerce retry-logikk
│   ├── prediction-engine.ts        # ML prediksjonsmotor
│   ├── rfm-engine.ts               # RFM-analyse
│   ├── customer-intelligence.ts    # Kundeintelligens
│   ├── fraud-engine.ts             # Svindeldeteksjon
│   ├── traffic-classifier.ts      # Trafikklassifisering
│   ├── seo-audit.ts                # SEO-revisjon
│   ├── seo-scorer.ts               # SEO-scoring
│   ├── sitemap.ts                  # Dynamisk sitemap
│   ├── keyword-research.ts         # Søkeordsforskning
│   ├── dataforseo.ts               # DataForSEO API
│   ├── internal-linker.ts          # Intern lenking
│   ├── cannibalization-analyzer.ts # Kannibaliseringsanalyse
│   ├── image-pipeline.ts           # AI bildegenerering
│   ├── email.ts                    # Resend e-post
│   ├── sms.ts                      # Twilio SMS
│   ├── orb-memory.ts               # Orb AI-hukommelse
│   ├── orb-realtime.ts             # Orb sanntid (WebSocket/WebRTC)
│   ├── orb-tools.ts                # Orb-verktøy (18+ verktøy)
│   ├── command-tools.ts            # Kommandoverktøy
│   ├── kaptein-context.ts          # Kontekstbygging for AI
│   ├── kaptein-proactive.ts        # Proaktive AI-forslag
│   ├── kaptein-tools.ts            # Kaptein-verktøy
│   ├── marketing-strategist.ts     # AI markedsføringsstrateg
│   ├── meta-ads.ts                 # Meta Ads API
│   ├── webhook-service.ts          # Utgående webhooks
│   ├── web-search-helper.ts        # Brave Search
│   ├── websocket.ts                # WebSocket-server
│   ├── notifications.ts            # Varslingssystem
│   ├── export.ts                   # Eksportfunksjonalitet
│   ├── audit.ts                    # Revisjonslogging
│   ├── job-queue.ts                # Jobbkø
│   ├── indexnow.ts                 # IndexNow-protokoll
│   ├── ai-citation-monitor.ts     # AI-sitatovervåking
│   ├── auto-tuning.ts              # Automatisk tuning
│   ├── cold-start-strategy.ts     # Kaldstartstrategi
│   ├── delayed-conversion.ts      # Forsinkede konverteringer
│   ├── dropout-analyzer.ts        # Frafall-analyse
│   └── abandoned-cart-scheduler.ts # Forlatt handlekurv
│
├── shared/                          # Delt kode (frontend + backend)
│   ├── schema.ts                    # Schema-eksport (barrel file)
│   ├── schema/
│   │   ├── core.ts                  # Brukere, sesjoner, sidevisninger
│   │   ├── orders.ts               # Ordrer, kunder, besøkerprofiler
│   │   ├── content.ts              # Artikler, planer, kategorier
│   │   ├── marketing.ts            # Kampanjer, annonsesett, varianter
│   │   └── system.ts               # Partnere, anmeldelser, logging
│   ├── permissions.ts              # RBAC-definisjoner
│   └── faq-data.ts                 # Statisk FAQ-data
│
├── migrations/                      # Drizzle database-migrasjoner
├── docs/                           # API-dokumentasjon
├── scripts/                        # Byggeskript, seeding
├── drizzle.config.ts               # Drizzle-konfigurasjon
├── vite.config.ts                  # Vite-konfigurasjon
├── tsconfig.json                   # TypeScript-konfigurasjon
└── package.json                    # Avhengigheter (144 pakker)
```

---

## 4. Database-skjema

### 4.1 Kjernetabeller (`shared/schema/core.ts`)

#### `users`
Admin-brukere med rollebasert tilgangskontroll.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| username | text UNIQUE | |
| passwordHash | text | bcrypt |
| role | text | 'admin', 'editor', 'viewer' |
| permissions | jsonb | Granulære tilganger |
| createdAt | timestamp | |

#### `sessions`
Besøkersesjoner med UTM og enhetsinformasjon.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| visitorId | text | rt_visitor_id fra klienten |
| utmSource/Medium/Campaign/Term/Content/Id | text | Alle UTM-parametere |
| referrer | text | HTTP referrer |
| landingPage | text | Første side besøkt |
| device | text | mobile/desktop/tablet |
| browser | text | Chrome, Safari, etc. |
| country | text | Via geoip-lite |
| trafficType | text | paid, organic, social, direct, ai_search, referral |
| firstSeen/lastSeen | timestamp | |

#### `page_views`
Individuelle sidevisninger.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| sessionId | FK → sessions | |
| visitorId | text | |
| url | text | Full URL |
| title | text | Sidetittel |
| referrer | text | |
| duration | integer | Sekunder på siden |
| trafficType | text | |
| createdAt | timestamp | |

#### `conversions`
Konverteringshendelser.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| sessionId | FK → sessions | |
| visitorId | text | |
| orderId | text | |
| value | integer | NOK (hele kroner) |
| currency | text | 'NOK' |
| utmSource/Medium/Campaign | text | |
| landingPage | text | |
| createdAt | timestamp | |

#### `funnel_events`
Traktsteg for konverteringsanalyse.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| sessionId | text | |
| visitorId | text | |
| step | text | 'landing', 'product_view', 'checkout_start', 'purchase' |
| page | text | URL |
| utmSource/Medium/Campaign | text | |
| createdAt | timestamp | |

### 4.2 Ordre- og kundetabeller (`shared/schema/orders.ts`)

#### `customers`
Kundedata med livstidsverdi og svindelscoring.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| phone | text UNIQUE | Primærnøkkel for identifisering |
| email | text | |
| firstName/lastName | text | |
| totalOrders | integer | |
| totalRevenue | integer | NOK hele kroner |
| cancelledOrders | integer | |
| clv | integer | Customer Lifetime Value |
| fraudScore | integer | 0-100 |
| fraudFlags | text | |
| isBlocked | boolean | |
| firstUtmSource/Medium/Campaign | text | First-touch attribusjon |
| lastUtmSource/Medium/Campaign | text | Last-touch attribusjon |
| firstLandingPage/firstReferrer | text | |
| rfmRecency/Frequency/Monetary | integer | RFM-scores |
| rfmSegment | text | 'champion', 'loyal', 'at_risk', 'lost' |
| subscriptionStatus | text | |
| subscriptionStartDate/CancelledDate | timestamp | |
| subscriptionDurationDays | integer | |
| totalRenewals | integer | |
| nextPaymentDate | timestamp | |
| firstOrderAt/lastOrderAt | timestamp | |
| createdAt/updatedAt | timestamp | |

#### `orders`
Alle ordrer med komplett sporingsdata.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| wooOrderId | integer | WooCommerce-referanse |
| firstName/lastName/email/phone | text | Kundeinfo |
| address/zipCode/city | text | Leveringsadresse |
| orderValue | integer | NOK hele kroner (IKKE divider med 100) |
| currency | text | 'NOK' |
| status | text | Se inntektsregel under |
| utmSource/Medium/Campaign/Term/Content/Id | text | Alle UTM |
| referrer/landingPage | text | |
| sessionId/visitorId | text | Kobling til sesjon |
| gclid/fbclid | text | Plattform-klikk-IDer |
| ipAddress/userAgent/deviceType | text | |
| fraudScore | integer | 0-100 |
| fraudFlags | text | Årsaker til flagging |
| fraudReviewed | boolean | |
| fraudReviewedBy/fraudReviewedAt | text/timestamp | |
| wooStatus/wooSyncedAt/wooNotes | text/timestamp/text | WooCommerce-synk |
| sessionPages/sessionEntry/sessionDuration | integer/text/integer | Sesjonskontekst |
| screenWidth/scrollDepthOnCheckout | integer | UX-data |
| fbEventId | text | Dedupliserings-ID for Meta |
| fbPurchaseFired/fbPurchaseFiredAt | boolean/timestamp | |
| customerId | FK → customers | |
| retryCount | integer | WooCommerce retry-forsøk |
| reviewRequestSentAt | timestamp | |
| processingStartedAt | timestamp | |
| createdAt | timestamp | |

**Inntektsregel**: Tell ALLE ordrer UNNTATT: `cancelled`, `refunded`, `fraud_held`, `failed`, `woo_failed`, `woo_failed_permanent`. CLV = totalRevenue.

#### `visitor_profiles`
Detaljert besøkerprofil med fingerprinting-data.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| visitorId | text | |
| language/languages/timezone | text | Nettleserinnstillinger |
| os/platform | text | |
| screenWidth/Height/ColorDepth | integer | |
| viewportWidth/Height | integer | |
| devicePixelRatio | real | |
| connectionType/Downlink/Rtt | text/real/integer | Nettverksinformasjon |
| cpuCores/deviceMemory | integer | Maskinvare |
| touchSupport/maxTouchPoints | boolean/integer | |
| cookiesEnabled/doNotTrack | boolean | |
| gpuVendor/gpuRenderer | text | GPU-info |
| adBlocker | boolean | Ad-blocker deteksjon |
| visitCount | integer | |
| pluginCount | integer | |
| ipAddress/ipCity/ipRegion/ipCountry/ipIsp | text | GeoIP |
| ipTimezone/ipLat/ipLon | text/real/real | |
| browserName/Version/osVersion | text | ua-parser-js |
| deviceBrand/Model | text | |
| userAgent | text | |
| vpnSuspected | boolean | |
| vpnReason | text | Tidssone-mismatch etc. |
| createdAt/updatedAt | timestamp | |

### 4.3 Innholdstabeller (`shared/schema/content.ts`)

#### `articles`
AI-genererte og manuelle artikler med full SEO-støtte.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | UUID PK | |
| title/slug | text | Tittel + URL-slug (unique) |
| excerpt/content | text | Sammendrag + HTML-innhold |
| metaTitle/metaDescription | text | SEO meta-tagger |
| keywords | text | Søkeord |
| categoryId | FK → categories | |
| status | text | 'draft', 'review', 'published', 'scheduled' |
| publishedAt/scheduledAt/unpublishAt | timestamp | |
| views | integer | |
| authorId/editedBy | FK → users | |
| version | integer | Versjonsnummer |
| ctaHeadline/ctaSubheadline/ctaCallToAction | text | CTA-innhold |
| featuredImageUrl/Alt | text | Fremhevet bilde |
| canonicalUrl/noIndex/noFollow | text/boolean | SEO-kontroll |
| ogTitle/ogDescription/ogImage | text | Open Graph |
| twitterTitle/twitterDescription/twitterImage | text | Twitter Cards |
| reviewStatus/reviewToken/reviewTokenExpires | text/text/timestamp | Innholdsgjennomgang |
| aiQualityScore | integer | AI-kvalitetsvurdering |
| contentCostTokens | integer | AI-tokenforbruk |
| planItemId | FK → content_plan_items | |
| searchPhrase | text | Primært søkeord |
| faqSchema | jsonb | Strukturert FAQ (JSON-LD) |
| shortAnswer | text | GEO-optimalisert svar |
| definitions/howToSteps/citations | jsonb | Strukturert data |
| articleInternalLinks/articleExternalLinks | jsonb | Lenkeanalyse |
| seoScore/readabilityScore/llmScore | integer | Kvalitetsscores |
| seoDetails/llmDetails | jsonb | Detaljerte analyserapporter |
| lastScoredAt/refreshedAt | timestamp | |
| refreshCount | integer | |
| imageStatus | text | 'pending', 'generated', 'failed' |
| deletedAt | timestamp | Soft delete |

#### `categories`
Artikkelkategorier med hierarki.

#### `content_plans`
Månedlige innholdsplaner.

#### `content_plan_items`
Individuelle artikler i planen med søkeord, status, AI-generering.

### 4.4 Markedsføringstabeller (`shared/schema/marketing.ts`)

#### `ad_campaigns`
Annonsekampanjer (Meta, Google, partnere).
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| name | text | |
| objective | text | 'conversion', 'traffic', 'brand' |
| status | text | 'active', 'paused', 'completed' |
| platform | text | 'meta', 'google', 'partner', 'vg' |
| targetAudience | jsonb | Segmenteringsregler |
| budget/budgetType | integer/text | Budsjett + type (daily/lifetime) |
| startDate/endDate | timestamp | |
| totalSpend/totalConversions/totalRevenue | integer | Aggregert ytelse |
| goalType/goalValue | text/integer | Mål (CPA, ROAS) |
| utmSource/utmMedium | text | Standard UTM |
| shareToken | text | Delingslenke |
| pricingModel | text | 'cpc', 'cpm', 'cpa', 'flat' |
| partnerId | FK → partners | For partnerkampanjer |
| costPerUnit | integer | Pris per enhet |
| createdAt/updatedAt | timestamp | |

#### `ad_sets`
Annonsesett innenfor kampanjer.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| campaignId | FK → ad_campaigns | |
| name | text | |
| format | text | 'native', 'display', 'content' |
| bannerSizes | text[] | ['300x250', '728x90', etc.] |
| placementTypes | text[] | ['sidebar', 'inline', 'header'] |
| status | text | |
| targeting | jsonb | Målgruppeinnstillinger |
| budget | integer | |
| createdAt/updatedAt | timestamp | |

#### `ad_creatives`
Annonsemaler opprettet i Kreativt Verksted.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| campaignId | FK → ad_campaigns | |
| name | text | |
| copyFramework | text | 'AIDA', 'PAS', 'BAB' |
| primaryText/headline/description/callToAction | text | Annonsetekst |
| imageUrl/imagePath | text | |
| landingPageUrl | text | |
| aiGenerated | boolean | |
| generationPrompt | text | AI-prompt brukt |
| generationContext | jsonb | AI-kontekst |
| studioProjectId | FK → creative_projects | |
| createdAt/updatedAt | timestamp | |

#### `ad_creative_variants`
Individuelle annonsevarianter med sporing.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| creativeId | FK → ad_creatives | |
| campaignId | FK → ad_campaigns | |
| variantLabel | text | 'A', 'B', 'C' |
| utmId/utmSource/utmMedium/utmContent | text | Unike UTM per variant |
| primaryText/headline/description/callToAction | text | Variantspesifikk tekst |
| imageUrl/imagePath/logoUrl | text | |
| trackingUrl | text | Generert sporings-URL |
| impressions/clicks/spend | integer | Ytelsesdata |
| conversions/revenue | integer | |
| cpa/roas/ctr | real | Beregnede metrikker |
| adSetId | FK → ad_sets | |
| landingPageId | text | |
| adFormat | text | 'native', 'display', 'content' |
| bannerSize/placementType | text | |
| createdAt/updatedAt | timestamp | |

#### `creative_projects`
Kreativt Verksted-prosjekter.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| name | text | |
| brief | jsonb | Kampanjebrief |
| objective/targetAudience/message | text | |
| platforms | text[] | ['meta', 'google', 'tiktok', 'vg'] |
| mediaType/tone | text | |
| numVariants | integer | |
| angles | jsonb | AI-genererte vinkler |
| status | text | |
| createdAt/updatedAt | timestamp | |

#### `creative_assets`
Genererte ressurser (bilder, video) for prosjekter.

### 4.5 Systemtabeller (`shared/schema/system.ts`)

#### `partners`
Eksterne annonsepartnere (Vita Pura-portalen).
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| name | text | |
| email | text UNIQUE | Innlogging |
| passwordHash | text | bcrypt |
| utmSources | text[] | Tildelte UTM-kilder |
| campaignIds | integer[] | Tildelte kampanjer |
| campaignAccess | jsonb | Lese/skrive per kampanje |
| isActive | boolean | |
| createdAt | timestamp | |

#### `product_reviews`
Kundeanmeldelser med flerdimensjonal vurdering.
| Kolonne | Type | Beskrivelse |
|---|---|---|
| id | serial PK | |
| orderId | FK → orders | |
| customerEmail/customerName | text | |
| rating | integer | 1-5 |
| title/content | text | |
| gyllenGlod/hudkvalitet/opplevdVerdi/brukervennlighet | integer | Spesifikke vurderinger |
| villeAnbefalt | boolean | |
| reviewToken | text | Unik lenke |
| images | text | |
| status | text | 'pending', 'approved', 'rejected' |
| verifiedPurchase | boolean | |
| helpfulCount/notHelpfulCount | integer | |
| rewardCode/rewardSent/rewardSentAt | text/boolean/timestamp | Belønning |
| createdAt/approvedAt | timestamp | |

#### `video_reviews`
Video-anmeldelser fra kunder.

---

## 5. Komplett API-oversikt

### 5.1 Offentlige endepunkter (ingen autentisering)

#### Sporing
| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/analytics/pageview` | Registrerer sidevisning med geo, enhet, UTM |
| POST | `/api/analytics/conversion` | Registrerer konvertering |
| POST | `/api/analytics/funnel` | Registrerer traktsteg |
| POST | `/api/analytics/duration` | Oppdaterer tid på side |
| POST | `/api/touchpoint` | Registrerer scrolldybde, CTA-klikk, exit intent |
| POST | `/api/fb/track` | Proxy til Facebook CAPI (også trigger Google Enhanced Conv.) |
| GET | `/api/t/px/:variantId` | Annonsepiksel (1x1 GIF) |
| GET | `/api/t/c/:clickId` | Klikk-redirect (302) med UTM |
| GET | `/api/pixel/:variantId.gif` | Alternativ piksel-endepunkt |

#### Ordre
| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/order/create` | Oppretter ordre (svindelsjekk + WooCommerce-synk) |
| POST | `/api/order/lookup` | Oppslag via telefonnummer |
| POST | `/api/abandoned-cart` | Lagrer forlatt handlekurv |
| GET | `/api/abandoned-cart/recover/:token` | Gjenopprett handlekurv |

#### Konfigurasjon
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/config/tracking` | Tracking-IDer (Google Ads, GA4, konv.label) |
| GET | `/api/health` | Serverstatus |

#### Innhold
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/articles` | Publiserte artikler |
| GET | `/api/articles/:slug` | Enkeltartikkel |
| GET | `/api/categories` | Kategorier |
| GET | `/api/reviews` | Godkjente anmeldelser |
| GET | `/sitemap.xml` | Dynamisk sitemap |
| GET | `/robots.txt` | Robots.txt |
| GET | `/llms.txt` | LLM-instruksjoner |

#### Besøkerscoring
| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/visitor/score` | Sanntids konverteringssannsynlighet |

### 5.2 Admin-endepunkter (`requireAdmin` middleware)

#### Dashboard & Analyse
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/analytics/overview` | Besøk, konverteringer, inntekt |
| GET | `/api/analytics/page-performance` | Ytelse per URL |
| GET | `/api/analytics/funnel` | Konverteringstrakt |
| GET | `/api/analytics/purchase-journeys` | Kjøpsreiser |
| GET | `/api/analytics/geo` | Geografisk fordeling |
| GET | `/api/analytics/cohorts` | Kohorter og retensjon |
| GET | `/api/analytics/visitors` | Besøkeroversikt |

#### Ordrer & Kunder
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/orders` | Ordreliste med filtrering |
| GET | `/api/orders/:id` | Ordredetaljer |
| GET | `/api/customers` | Kundeliste |
| GET | `/api/customers/:id` | Kundedetaljer med RFM |

#### Innholdsadministrasjon
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET/POST | `/api/admin/articles` | CRUD for artikler |
| PUT/DELETE | `/api/admin/articles/:id` | Oppdater/slett artikkel |
| POST | `/api/admin/articles/generate` | AI-generer artikkel |
| POST | `/api/admin/articles/:id/seo-score` | Beregn SEO-score |
| GET/POST | `/api/admin/content-plans` | Innholdsplaner |
| POST | `/api/admin/indexnow/push-all` | Push til IndexNow |
| POST | `/api/admin/google-indexing/push-all` | Push til Google Indexing |

#### Kampanjer & Annonser
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET/POST | `/api/admin/ads/campaigns` | Kampanje-CRUD |
| GET | `/api/admin/ads/variants` | Alle annonsevarianter |
| POST | `/api/admin/ads/generate-copy` | AI-generer annonsetekst |
| POST | `/api/admin/ads/generate-angles` | AI-generer markedsføringsvinkler |
| POST | `/api/admin/ads/generate-copy-platform` | Plattformspesifikk kopi |
| POST | `/api/admin/ads/generate-image` | AI bildegenerering |
| POST | `/api/admin/ads/analyze-performance` | AI ytelsesanalyse |
| POST | `/api/admin/ads/sync-performance` | Synk fra Meta/Google |

#### Markedsføringsplattformer
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/auth/google-ads/authorize` | Google Ads OAuth start |
| GET | `/api/auth/google-ads/callback` | Google Ads OAuth callback |
| GET | `/api/marketing/google-ads/config-status` | API-tilkoblingsstatus |
| GET | `/api/marketing/ad-performance` | Ytelsesdata fra Google Ads API |
| GET | `/api/marketing/ad-spend` | Forbruksoversikt |
| POST | `/api/admin/segments/:id/sync` | Synk segment til Meta/Google |

#### Partnerrapporter (admin-nivå)
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/ads-reports/overview` | Samlet rapportoversikt |
| GET | `/api/ads-reports/performance` | Detaljert ytelse |
| POST | `/api/ads-reports/ai-analysis` | AI-analyse av partnerkampanjer |

#### Orb AI
| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/orb/chat` | Hovedchat (GPT-4o med 18+ verktøy) |
| POST | `/api/orb/execute-action` | Utfør systemhandling |
| GET | `/api/orb/notifications` | Proaktive AI-varsler |

#### Rapportverkstedet
| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/reports/generate` | Generer AI-rapport (SSE-streaming) |
| GET | `/api/reports` | Lagrede rapporter |

#### SEO-verktøy
| Metode | Sti | Beskrivelse |
|---|---|---|
| GET | `/api/admin/seo-audit` | Full SEO-revisjon |
| GET | `/api/admin/cannibalization` | Kannibaliseringsanalyse |
| GET | `/api/admin/keywords` | Søkeordssporing |

### 5.3 Partnerendepunkter (`requirePartnerAuth` middleware)

| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/partner/login` | Partnerinnlogging |
| GET | `/api/partner/overview` | Partnerdashbord |
| GET | `/api/partner/campaigns` | Partnerkampanjer |
| GET | `/api/partner/funnel` | Partnertrakt |
| POST | `/api/partner/portal/variants` | Opprett annonsevariant |
| GET | `/api/partner/ads-reports/overview` | Partnerrapporter |
| POST | `/api/partner/ads-reports/ai-analysis` | Partner AI-analyse |

### 5.4 Webhooks (innkommende)

| Metode | Sti | Beskrivelse |
|---|---|---|
| POST | `/api/webhooks/woocommerce` | WooCommerce ordre/abonnement-oppdateringer |
| POST | `/api/webhooks/ad-spend` | Plattformforbruk-synk (Meta, Google) |

---

## 6. Frontend-ruter og navigasjon

### 6.1 Offentlige sider

```
/                          → Forside (luxury dark/gold)
/bestill                   → Bestillingsside
/maksimal-opptak           → Upsell-side
/takk                      → Takk-side (etter kjøp)
/slik-fungerer-det         → Slik fungerer det
/virkestoffer              → Virkestoffer
/teknologi                 → Teknologi
/support                   → Kundesupport
/erfaringer                → Kundeanmeldelser
/historier                 → Kundehistorier
/historier/marianne         → Marianne's historie
/historier/lene             → Lene's historie
/blogg                     → Blogg
/blogg/:slug               → Enkeltartikkel
/artikkel/:slug            → Enkeltartikkel (alternativ)
/kategori/:slug            → Kategoriside
/vilkar                    → Vilkår og betingelser
/integritetspolicy         → Personvernerklæring
/angrerett-retur           → Angrerett og retur
/logos                     → Logoer
/retarget                  → Retargeting-side
/rapport/:token            → Delt rapport
```

### 6.2 Landingssider (`/lp/`)
Alle med spesialtilpassede konverteringsflyter:
```
/lp/solklar                → Sol-fokusert LP
/lp/naturlig-glod          → Naturlig glød LP
/lp/tilbud                 → Tilbuds-LP
/lp/vitenskap              → Vitenskaps-LP
/lp/vg-artikel             → VG-artikkelformat LP
/lp/vg-video               → VG-videoformat LP
/lp/film                   → Film-LP
```

### 6.3 Admin-panel (MatrixCORE) — `/admin`

| Hovedseksjon | Underseksjoner |
|---|---|
| **Dashboard** | Oversikt, KPI-widgets (drag & drop) |
| **Salg** | Oversikt, Ordreliste, Kunder, UTM & Attribusjon, Svindel |
| **Artikler** | Bibliotek, Kalender, SEO, Sider |
| **Autopilot** | Pipeline, Kø & Status, Søkeord & Planer, Innstillinger |
| **Markedsføring** | Oversikt, Kampanjer, Kreativt Verksted, AB-Testing, Målgrupper, Nyhetsbrev |
| **Ads Partners** | Oversikt, Partnere & Kampanjer, URL Builder, Sporingsrapporter, AI Analyse |
| **Analyse** | Trafikk, Innholdsytelse, Besøkere, Sporing, Anmeldelser, Rapporter |
| **System** | Drift, Innstillinger, Portal |
| **Content Review** | Direkte gjennomgangsgrensesnitt |

### 6.4 Partnerportal (Vita Pura) — `/partner`

Mørk `#0C0C0C` bakgrunn med gull-aksenter. Vita Pura-merkevare (IKKE Royal Tan).

| Seksjon | Beskrivelse |
|---|---|
| **Oversikt** | KPI-dashbord for partnerens kampanjer |
| **Kampanjer** | Lesemodus: kampanje → annonsesett → variant |
| **Ads Builder** | Kun for partnere med skrivetilgang |
| **URL Builder** | Sporings-URLer og pikselsnippets |
| **Rapporter** | Ytelse per variant og landingsside |
| **AI Analyse** | AI-scoring (0-100) med anbefalinger |

### 6.5 Mobilportal — `/app/`

Forenklet admin med moduler: Kampanjer, Artikler, Salg, Svindel, Varsler.

---

## 7. Sporingssystem — Komplett dataflyt

### 7.1 Besøkeridentifisering

```
Bruker lander → visitor.ts genererer rt_visitor_id
├── Lagres i localStorage (persistent)
├── Fingerprint basert på:
│   ├── Skjermoppløsning
│   ├── Tidssone + språk
│   ├── CPU-kjerner + enhetsminne
│   └── Canvas-rendering hash
└── Sesjons-ID i sessionStorage (per økt)
```

### 7.2 Sidevisningssporing

```
usePageTracking hook → POST /api/analytics/pageview
├── Klient sender: URL, tittel, referrer, UTM, besøker-ID, sesjon-ID
├── Server beriker med:
│   ├── GeoIP (by, region, land, koordinater) via geoip-lite
│   ├── Enhet/nettleser via ua-parser-js
│   ├── VPN-deteksjon (tidssone-mismatch)
│   └── Trafikklassifisering (paid/organic/social/direct/ai_search/referral)
└── Lagres i: sessions, page_views, visitor_profiles
```

### 7.3 Konverteringstrakt

```
1. Landing     → POST /api/analytics/funnel {step: 'landing'}
2. Produktvisn. → POST /api/analytics/funnel {step: 'product_view'}
3. Handlekurv  → POST /api/analytics/funnel {step: 'checkout_start'}
4. Kjøp        → POST /api/analytics/funnel {step: 'purchase'}
```

### 7.4 Facebook-sporing (Dobbeltlag)

**Meta Pixel ID**: `1455176852611917`

```
Hendelse utløses (f.eks. kjøp)
├── LAG 1: Nettleser (fbq)
│   ├── fbq('track', 'Purchase', {value, currency, content_ids}, {eventID})
│   └── Blokkeres hvis ad-blocker → kun server-side
│
└── LAG 2: Server (CAPI)
    ├── POST /api/fb/track → server/facebook.ts
    ├── → POST graph.facebook.com/v22.0/{PIXEL_ID}/events
    ├── Samme eventID for deduplisering
    ├── Hashet brukerdata (SHA-256):
    │   ├── em (e-post), ph (telefon), fn (fornavn), ln (etternavn)
    │   ├── ct (by), zp (postnr.), ge (kjønn)
    │   └── external_id, fbc, fbp
    ├── Tilpasset data:
    │   ├── value (NOK), currency, content_ids
    │   └── Alle UTM-parametere
    └── Logges i fb_event_log for matchrate-overvåking

Events: PageView, ViewContent, InitiateCheckout, AddPaymentInfo,
        Purchase, Subscribe, Lead

SVINDELBLOKKERING: Purchase-event blokkeres for fraud_held ordrer
```

### 7.5 Google Ads-sporing (Dobbeltlag)

**Google Ads ID**: `AW-798362272`  
**GA4 ID**: `G-D0N8CSE2CC`

```
Hendelse utløses
├── LAG 1: Nettleser (gtag)
│   ├── gtag('event', 'conversion', {send_to, value, currency, transaction_id})
│   ├── Enhanced Conversions: gtag('set', 'user_data', {email, phone, name})
│   └── Dynamisk konverteringslabel fra /api/config/tracking
│
└── LAG 2: Server (Enhanced Conversions API)
    ├── server/google-ads.ts → uploadEnhancedConversion()
    ├── → POST googleads.googleapis.com/v23/.../uploadClickConversions
    ├── Hashet brukerdata + transaksjonsdetaljer
    └── Fallback når klient-scripts blokkeres

Events: view_item, begin_checkout, add_payment_info,
        conversion (Purchase), generate_lead

SVINDELBLOKKERING: Konverteringer blokkeres for fraud_held ordrer
```

### 7.6 Partnersporing (Ads Partners)

```
Partner publiserer annonse
├── Visningspiksel: GET /api/t/px/:variantId
│   ├── Returnerer 1x1 transparent GIF
│   ├── Logger: IP, User Agent, Referer, Publisher-domene
│   ├── Cache-busting via impressionId parameter
│   └── Deduplisering per impressionId
│
└── Klikk-redirect: GET /api/t/c/:clickId
    ├── Logger klikkhendelse
    ├── 302 redirect til landingsside
    ├── Hydrer full UTM-streng:
    │   ├── utm_source, utm_medium, utm_campaign
    │   ├── utm_content (variant-ID), utm_ad_format
    │   └── Løser Safari UTM-stripping
    └── Attribusjon via utm_content → variant → kampanje → partner
```

### 7.7 Tracking Health (overvåking)

Admin → Markedsføring → Annonserplattform → Tracking Health:
- Server vs. Monitor (CAPI vs. piksel) eventfordeling
- Helsepoeng per plattform (Meta, Google)
- Konverteringer fyrt vs. blokkert (svindel)

---

## 8. AI-systemer

### 8.1 Orb AI-assistent

**Motor**: OpenAI GPT-4o  
**Grensesnitt**: Chat + stemme (WebSocket/WebRTC)

**18+ verktøy** for:
- Svindelmitigering (blokker kunder)
- Innholdsadministrasjon (godkjenn artikler, SEO-revisjon)
- Kampanjeopprettelse og optimalisering
- Ordrehåndtering og oppslag
- Analyse og rapportering

**Kontekstbevissthet**: Vet hva admin ser på (ordre, artikkel, dashbord) og gir relevante forslag.

**Hukommelse**: `orb-memory.ts` — husker preferanser og interaksjoner på tvers av økter.

**Proaktive varsler**: AI genererer varsler basert på systemtilstand (f.eks. "3 ordrer flagget for svindel", "Artikkel X har falt i rangering").

**UI-highlighting**: Kan markere UI-elementer med pulserende gull-ramme for å veilede brukeren.

### 8.2 Innholdsproduksjon (Anthropic Claude)

**Artikkelgenerering** (`server/anthropic/article-generation.ts`):
- Norsk bokmål
- GEO-optimalisert (Answer-First for AI-søk)
- Automatiske editor-widgets (callouts, tabeller, diagrammer)
- Kontekstuelle bildeplassholdere
- Strategiske CTA-er (Subtle, Direct, Urgent)
- SEO + LLM dual-scoring

**Annonsegenerering** (`server/anthropic/ad-generation.ts`):
- Markedsføringsvinkler (Scientific, Social Proof, UGC)
- Plattformspesifikk kopi (Meta, Google, TikTok, VG)
- EFSA-compliance (ingen ulovlige helsepåstander)
- Ytelsebasert optimalisering

### 8.3 Rapportverkstedet (Claude Agent)

**Flyt**: Admin skriver naturlig språk-forespørsel → Claude-agent bruker 10 spesialiserte verktøy → Henter data autonomt → Genererer visuell rapport.

**Rapport inkluderer**: KPI-kort, grafer (linje/bar/pie via Recharts), tabeller, callouts, skriftlig analyse. Rapporter lagres og kan oppdateres. Progressiv streaming via SSE.

### 8.4 Ads AI-analyse (OpenAI GPT-4o-mini)

- Scorer kampanjer/varianter 0-100
- Prioriterer ROAS/CPA (med kostdata) eller engasjement/CTR (uten)
- Genererer handlingspunkter på norsk
- Landingsside-innsikter (bounce rate, scrolldybde)
- 15-minutters cache

### 8.5 Prediksjonsmotor (TensorFlow.js + K-Means)

**ML-klynging**: K-Means grupperer besøkere i segmenter ("Mobile-Forskere", "Desktop-Besluttere") basert på 14 features.

**Nevralnettverk**: Trenet på historisk besøkerdata for konverteringsprediksjon (binary cross-entropy, sigmoid).

**Sanntidsscoring**: `scoreVisitorRealtime()` beregner konverteringssannsynlighet og anbefaler handling (vis chat, subtil påminnelse, fremhev anmeldelser).

**Dynamisk personalisering**: `getOptimalTreatment()` velger beste landingsside-variant eller annonseformat per klynge.

### 8.6 Kundeintelligens

**Risikomotor**: Scorer 0-100 basert på kanselleringsrate, refusjonshistorikk, abonnementslengde. Nivåer: low/medium/high/critical.

**RFM-analyse**: Recency, Frequency, Monetary → segmenter: champion, loyal, at_risk, lost.

**Identitetsoppløsning**: Normaliserer telefonnumre for konsistent sporing.

---

## 9. Bakgrunnsjobber (Scheduler)

### Raske jobber (hvert 5. minutt)
- Artikkelpublisering (schedulert innhold)
- Forlatt handlekurv-prosessering
- Annonsesynk (Meta/Google)
- Svindelanalyse

### Full pipeline (hver 3. time)
- AI innholdsgenerering
- SEO-rangsporing
- GA4/GSC-datasynk
- Modellretrening (prediksjonsmotor)

### Daglige jobber
- Google Ads-synk (3x daglig: 07:00, 12:00, 19:00)
- WooCommerce ordresynk
- RFM-oppdatering
- AI-sitatovervåking

---

## 10. Eksterne integrasjoner og miljøvariabler

### AI-tjenester
| Tjeneste | Miljøvariabler | Bruk |
|---|---|---|
| Anthropic (Claude) | `ANTHROPIC_API_KEY` | Artikler, annonser, rapporter |
| OpenAI (GPT-4o) | `OPENAI_API_KEY` | Orb AI, ads-analyse, prediksjon |

### Markedsføringsplattformer
| Tjeneste | Miljøvariabler | Bruk |
|---|---|---|
| Facebook CAPI | `FB_PIXEL_ID`, `FB_CONVERSIONS_API_TOKEN` | Konverteringssporing, Custom Audiences |
| Google Ads API | `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID` | Enhanced Conversions, ytelsesdata |
| Google Search Console | `GOOGLE_CREDENTIALS` (JSON), `GSC_PROPERTY_URL` | SEO-rangering, indeksering |
| Google Analytics 4 | `GA4_PROPERTY_ID` | Trafikkdata, sesjonsmetrikker |

### E-handel
| Tjeneste | Miljøvariabler | Bruk |
|---|---|---|
| WooCommerce | `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `WOOCOMMERCE_PRODUCT_ID` | Ordresynk, abonnementer |
| InTouch (oppslag) | `INTOUCH_USERNAME`, `INTOUCH_PASSWORD` | Adresseoppslag via tlf.nr. |
| NROP | `NROP_API_KEY`, `NROP_PASSWORD` | Norsk nummeroppslag |

### Kommunikasjon
| Tjeneste | Miljøvariabler | Bruk |
|---|---|---|
| Resend | Replit Connector / `RESEND_API_KEY` | Transaksjonelle e-poster |
| Twilio | Replit Connector / `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | SMS (forlatt handlekurv) |

### SEO & Data
| Tjeneste | Miljøvariabler | Bruk |
|---|---|---|
| DataForSEO | `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Søkeordsforskning, SERP |
| Brave Search | `BRAVE_SEARCH_API_KEY` | Nettsøk for Orb AI |
| Pexels | `PEXELS_API_KEY` | Stockbilder (fallback) |

### Infrastruktur
| Tjeneste | Miljøvariabler | Bruk |
|---|---|---|
| PostgreSQL | `DATABASE_URL` | Hoveddatabase |
| Object Storage | `PUBLIC_OBJECT_SEARCH_PATHS`, `PRIVATE_OBJECT_DIR` | Mediefiler |
| Sesjonshemmelighet | `SESSION_SECRET` | Express-sesjoner |
| Admin-passord | `ADMIN_PASSWORD` | Admin-innlogging |

---

## 11. Kreativt Verksted — Detaljert flyt

### 5-stegs produksjonsveiviser

```
STEG 1: BRIEF
├── Kampanjenavn
├── Målgruppe (f.eks. "Kvinner 25-55")
├── Kjernebudskap
├── Plattformer: Meta, Google, TikTok, VG Native
├── Medietype: Bilder / Video
└── Tone: Luxury, UGC, Scientific

    ↓ AI analyserer brief

STEG 2: VINKLER
├── AI genererer 6-8 markedsføringsvinkler
├── Eksempler: "Scientific proof", "Social proof", "Before/after"
├── Bruker velger 1-4 vinkler
└── Endpoint: POST /api/admin/ads/generate-angles

    ↓ AI genererer innhold per vinkel

STEG 3: INNHOLD
├── For hver vinkel + plattform:
│   ├── Overskrift (tilpasset tegngrense)
│   ├── Brødtekst
│   ├── CTA
│   └── Copy Framework (AIDA, PAS, BAB)
├── Visuell retning:
│   ├── Bildestil (minimalistisk, livsstil, produktfokus)
│   ├── Scenebeskrivelse
│   └── Produktvinkel
└── Endpoint: POST /api/admin/ads/generate-copy-platform

    ↓ Produksjon trigges

STEG 4: PRODUKSJON
├── AI genererer scenebakgrunner
├── VIKTIG: AI genererer ALDRI produktet
├── Ekte produktbilder overlegges på AI-scener
├── Kompositt → Ferdige renders
└── Statussporing per variant

    ↓ Gjennomgang

STEG 5: REVIEW & LAGRING
├── Forhåndsvisning per plattform
├── Eksporter som ZIP
├── Lagre direkte i eksisterende kampanje
└── Kobles til ad_creative_variants i databasen
```

---

## 12. Ads Partners — Komplett arkitektur

### Admin-side (MatrixCORE → Ads Partners)

```
OVERSIKT
├── KPI: Besøkende, Konverteringer, Inntekt, ROAS
├── Aktive kampanjer og partnere
├── Topp 5 partnere
└── Ytelse per type (Native/Display/Content)

PARTNERE & KAMPANJER
├── Hierarki: Partner → Kampanje → AdSet → Variant
├── Kampanjeoppretting med prismodell (CPC/CPM/CPA/Flat)
├── AdSet-konfigurasjon (format, bannerstørrelser, plassering)
└── Variantadministrasjon med UTM-generering

URL BUILDER
├── Generer sporings-URLer per variant
├── Pikselsnippets (HTML/JS)
├── Forhåndsvisning av UTM-parametere
└── Kopier-til-utklippstavle

SPORINGSRAPPORTER
├── Filtrer per partner/kampanje/adset/variant/LP/periode
├── Varianttabell med impressions/klikk/CTR/konv./inntekt
├── Landingssidesammenligning
├── Daglig trend
└── Konverteringstrakt

AI ANALYSE
├── GPT-4o-mini scorer 0-100
├── Rangering av varianter og kampanjer
├── Handlingspunkter på norsk
└── 15-minutters cache
```

### Partnerportal (Vita Pura — `/partner`)

```
Innlogging: e-post + passord → /api/partner/login
├── Sjekker partnerId + isActive
├── campaignAccess JSONB: {kampanjeId: "read" | "write"}
│
├── OVERSIKT: KPI for egne kampanjer
├── KAMPANJER: Lesevisning av tildelte kampanjer
├── ADS BUILDER: Kun med "write"-tilgang
│   └── Opprett varianter innenfor godkjente AdSets
├── URL BUILDER: Egne sporings-URLer
├── RAPPORTER: Ytelse per variant/LP
└── AI ANALYSE: Partnerspesifikke AI-innsikter
```

### Sporingsinfrastruktur

```
VISNINGSPIKSEL (/api/t/px/:variantId)
├── Returnerer: 1x1 transparent GIF
├── Logger: impression_event
│   ├── variant_id, IP, User Agent
│   ├── Referer, Publisher-domene
│   └── Tidsstempel
├── Cache-busting: ?iid=<impressionId>
└── Deduplisering per impressionId

KLIKK-REDIRECT (/api/t/c/:clickId)
├── Logger: click_event
│   ├── click_id, variant_id, IP
│   └── User Agent, Tidsstempel
├── 302 redirect → landingsside
├── UTM-hydrering:
│   ├── utm_source (partner)
│   ├── utm_medium (format)
│   ├── utm_campaign (kampanjenavn)
│   ├── utm_content (variant-ID)
│   └── utm_ad_format (native/display/content)
└── Løser Safari ITP UTM-stripping

ATTRIBUSJON
├── Sesjon fanges med UTM via useUtmCapture
├── Konvertering kobles til variant via utm_content
├── Aggregering: variant → adset → kampanje → partner
└── Rapportering per nivå i hierarkiet
```

---

## 13. Sikkerhet

### Autentisering
- **Admin**: Passord + express-session med `connect-pg-simple`
- **Partner**: E-post/passord + sesjon med partnerId
- **Rate limiting**: `express-rate-limit` på innlogging og API

### Svindelbeskyttelse
- **Fraud Engine**: Scorer 0-100 basert på IP-mønstre, enhetsinformasjon, bestillingshastighet
- **Flaggingsårsaker**: Dokumentert i `fraudFlags`
- **Automatisk blokkering**: Høyrisikoordrer stoppes
- **Konverteringsblokkering**: Svindelordrer sender IKKE konverteringsevents til Meta/Google
- **Admin-gjennomgang**: Manuell review med godkjenn/avvis

### Databeskyttelse
- SHA-256 hashing av PII før sending til Meta/Google
- DOMPurify for HTML-sanitering
- CSRF-beskyttelse
- Sikkerhets-headers

---

## 14. Sanntidssystem

### WebSocket-server
Kringkaster live-hendelser:
- `order:new` — Ny ordre
- `visitor:new` — Ny besøkende
- `content:published` — Artikkel publisert
- `fraud:alert` — Svindelvarsling
- `orb:notification` — AI-varsel

### Orb Realtime (Voice)
- WebSocket + WebRTC for stemme
- OpenAI Realtime API
- Voice Activity Detection (VAD)
- Funksjonskall under samtale (18+ verktøy)

---

## 15. Viktige forretningsregler

1. **Inntektsberegning**: Tell ALLE ordrer unntatt `cancelled`, `refunded`, `fraud_held`, `failed`, `woo_failed`, `woo_failed_permanent`
2. **CLV**: `totalRevenue` (ingen kompleks beregning)
3. **Valuta**: Alltid NOK, hele kroner. `formatCurrency` deler IKKE med 100. DB-kolonne er `orderValue`
4. **Logger-signatur**: `logger.warn/info/error(tag, message, context?)` — TRE separate argumenter
5. **Produktbilder**: AI genererer ALDRI produktet. Ekte produktbilder overlegges AI-scener
6. **Admin-design**: Ingen rounded-xl/lg/2xl/full, ingen skygger, stone-palett, flate KPI-kort
7. **Partnerportal**: Vita Pura-merkevare, IKKE Royal Tan
8. **EFSA-compliance**: Annonsegenerering overholder europeisk matsikkerhetsmyndighet-regler

---

## 16. Filreferanse — Rask oppslagstabell

### Sporing
| Fil | Innhold |
|---|---|
| `client/src/lib/visitor.ts` | Besøker-ID, fingerprinting, UTM-fangst |
| `client/src/lib/fbTracking.ts` | Facebook Pixel + CAPI-klient |
| `client/src/lib/gadsTracking.ts` | Google Ads + GA4 + Enhanced Conversions |
| `client/src/hooks/useAnalytics.ts` | Sidevisning, konvertering, funnel-hooks |
| `server/routes/tracking.ts` | Alle sporingsendepunkter |
| `server/routes/ad-tracking.ts` | Piksel + klikk-redirect |
| `server/facebook.ts` | Meta CAPI-integrasjon |
| `server/google-ads.ts` | Google Ads API |
| `server/traffic-classifier.ts` | Trafikklassifisering |

### Admin-panel
| Fil | Innhold |
|---|---|
| `client/src/pages/admin/index.tsx` | Admin-ramme, navigasjon, SECTION_SUB_ITEMS |
| `client/src/components/admin/DashboardTab.tsx` | Hoveddashbord |
| `client/src/components/admin/SalgSeksjon.tsx` | Salgsseksjon |
| `client/src/components/admin/MarkedsforingSeksjon.tsx` | Markedsføringsseksjon |
| `client/src/components/admin/AdsPartnersSeksjon.tsx` | Ads Partners |
| `client/src/components/admin/AnalyseSeksjon.tsx` | Analyseseksjon |
| `client/src/components/admin/InnholdSeksjon.tsx` | Innholdsseksjon |
| `client/src/components/admin/SystemSeksjon.tsx` | Systemseksjon |

### AI
| Fil | Innhold |
|---|---|
| `server/routes/orb.ts` | Orb AI chat-endepunkt |
| `server/orb-tools.ts` | Orb-verktøy (18+) |
| `server/orb-memory.ts` | AI-hukommelse |
| `server/orb-realtime.ts` | Stemme-til-stemme |
| `server/anthropic/article-generation.ts` | Artikkelgenerering |
| `server/anthropic/ad-generation.ts` | Annonsegenerering |
| `server/prediction-engine.ts` | ML prediksjonsmotor |
| `server/services/ads-ai-analysis-service.ts` | AI kampanjeanalyse |
| `server/routes/reports.ts` | Rapportverkstedet |

### E-handel
| Fil | Innhold |
|---|---|
| `server/routes/orders.ts` | Ordrebehandling |
| `server/woocommerce.ts` | WooCommerce API |
| `server/woo-webhook.ts` | WooCommerce webhooks |
| `server/fraud-engine.ts` | Svindeldeteksjon |
| `server/rfm-engine.ts` | RFM-analyse |
| `server/customer-intelligence.ts` | Kundeintelligens |

### Innhold
| Fil | Innhold |
|---|---|
| `server/routes/content-articles.ts` | Artikkel-CRUD |
| `server/routes/content-plans.ts` | Innholdsplaner |
| `server/anthropic/article-generation.ts` | AI artikkelgenerering |
| `server/seo-audit.ts` | SEO-revisjon |
| `server/seo-scorer.ts` | SEO + LLM scoring |
| `server/internal-linker.ts` | Automatisk intern lenking |
| `server/sitemap.ts` | Dynamisk sitemap |
