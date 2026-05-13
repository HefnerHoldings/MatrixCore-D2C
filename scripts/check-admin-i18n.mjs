#!/usr/bin/env node
// Task #1726 — Lint-guard: fanger opp norsk hardkodet tekst (æ/ø/å) i
// admin .tsx-filer som ikke er pakket inn i t("...") i18n-kall.
//
// Kjøres som del av `npm run check:admin-i18n` og er inkludert i
// `npm run check`. Kan også kjøres direkte:
//   node scripts/check-admin-i18n.mjs
//
// Whitelist-kategorier:
//  A) Bevisst norske: filer der norsk tekst er innholdet per design
//     (e-post-maler, demo-data, mockups). Disse skal aldri trenge i18n.
//  B) Trenger oversettelse: eksisterende filer med hardkodet norsk tekst
//     som ennå ikke er migrert til t("..."). Fjern fra listen etter
//     migrering for å gjenopprette lint-kontrollen fil for fil.
//
// NB: Nye filer som ikke er i whitelist og inneholder norsk tekst utenfor
// t("...") vil føre til at `npm run check` feiler.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");

// ---------------------------------------------------------------------------
// Konfigurasjon
// ---------------------------------------------------------------------------

const SCAN_DIRS = [
  "client/src/pages/admin",
  "client/src/components/admin",
];

// ---------------------------------------------------------------------------
// WHITELIST — relativ sti fra repo-rot
// ---------------------------------------------------------------------------

// Kategori A: Bevisst norske filer (innholdet er norsk per design)
const WHITELIST_INTENTIONAL = new Set([
  "client/src/pages/admin/AdminSegmentOverlayHost.tsx",
  "client/src/pages/admin/_shell/AbTestOppsetter.tsx",
  "client/src/pages/admin/_shell/AltTekstKatalog.tsx",
  "client/src/pages/admin/_shell/AdVariantDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/AiPolicyDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/ApiNokkelDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/AutomatiseringRegelDrawer.tsx",
  "client/src/pages/admin/_shell/ChurnRisikoDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/EpostFlowDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/MalgruppeSegmentDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/Malgrupper.tsx",
  "client/src/pages/admin/_shell/Publiseringsplan.tsx",
  "client/src/pages/admin/_shell/_demoRolle.tsx",
  "client/src/pages/admin/_shell/RabattKodeDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/GavekortDetaljDrawer.tsx",
  // E-post / faktura / kvittering-maler — norsk innhold per design
  "client/src/pages/admin/_shell/FakturaPdfMal.tsx",
  "client/src/pages/admin/_shell/KvitteringMal.tsx",
  "client/src/pages/admin/_shell/EpostMalerSide.tsx",
  "client/src/pages/admin/_shell/MalBibliotek.tsx",
  "client/src/pages/admin/_shell/EpostForhaandsvisningModal.tsx",
  // Andre bevisst norske filer
  "client/src/pages/admin/_shell/MediebibliotekFeilTilstand.tsx",
  "client/src/pages/admin/_shell/OrdreTomTilstand.tsx",
  "client/src/pages/admin/_shell/Sider.tsx",
  "client/src/pages/admin/_shell/BulkVelgVerktoyrad.tsx",
  "client/src/pages/admin/_shell/_BulkOpplasterOverlay.tsx",
  "client/src/pages/admin/_shell/_IdentitetsGraf.tsx",
  "client/src/pages/admin/_shell/WebhookSkaperModal.tsx",
  "client/src/pages/admin/_shell/NettbutikkInnstillinger.tsx",
  "client/src/pages/admin/_shell/Mediebibliotek.tsx",
  "client/src/pages/admin/_shell/KampanjeDetalj.tsx",
]);

// Kategori B: Eksisterende filer som trenger i18n-migrering.
// Fjern en fil herfra etter at norsk tekst er pakket inn i t("...").
const WHITELIST_NEEDS_I18N = new Set([
  "client/src/components/admin/AdsManagerTab-builder.tsx",
  "client/src/components/admin/AdsManagerTab-helpers.tsx",
  "client/src/components/admin/AuditLogTab.tsx",
  "client/src/components/admin/AutomationWizard.tsx",
  "client/src/components/admin/BildeloggTab.tsx",
  "client/src/components/admin/DriftslederChat.tsx",
  "client/src/components/admin/KreativtVerkstedTab.tsx",
  "client/src/components/admin/PagesTab.tsx",
  "client/src/components/admin/YtelseDashboard.tsx",
  "client/src/components/admin/article-hub/QualityReport.tsx",
  "client/src/pages/admin/_shell/InboxSignalInfo.tsx",
  "client/src/pages/admin/_shell/Kunde360Drawer.tsx",
  "client/src/pages/admin/_shell/MatrixCorePanelTilgangNektet.tsx",
  "client/src/pages/admin/_shell/PrisImport.tsx",
  "client/src/pages/admin/_shell/Vedlikehold.tsx",
  "client/src/pages/admin/_shell/__tests__/FunksjonerPerFront.severity-filter.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/AuditLogDrawer.tsx",
  "client/src/pages/admin/_shell/integrasjoner/ConnectorsTab.tsx",
  // components/admin
  "client/src/components/admin/AbonnementDetaljDrawer.tsx",
  "client/src/components/admin/ABTestingTab.tsx",
  "client/src/components/admin/AdCreativeStudioTab-cards.tsx",
  "client/src/components/admin/AdCreativeStudioTab-helpers.tsx",
  "client/src/components/admin/AdCreativeStudioTab-overview.tsx",
  "client/src/components/admin/AdCreativeStudioTab-preview.tsx",
  "client/src/components/admin/AdCreativeStudioTab-projects.tsx",
  "client/src/components/admin/AdCreativeStudioTab-steps.tsx",
  "client/src/components/admin/AdCreativeStudioTab.tsx",
  "client/src/components/admin/AdPlatformSection-performance.tsx",
  "client/src/components/admin/AdPlatformSection-tracking.tsx",
  "client/src/components/admin/AdsManagerTab-builder.tsx",
  "client/src/components/admin/AdsManagerTab-helpers.tsx",
  "client/src/components/admin/AdsPartnersSeksjon-analytics.tsx",
  "client/src/components/admin/AdsPartnersSeksjon-sections.tsx",
  "client/src/components/admin/AdvancedAnalyticsTab.tsx",
  "client/src/components/admin/AiCitationPanel.tsx",
  "client/src/components/admin/AIGenerateTab.tsx",
  "client/src/components/admin/AiMemoryTab.tsx",
  "client/src/components/admin/AiVisibilityDashboard.tsx",
  "client/src/components/admin/AnalyseDashboard.tsx",
  "client/src/components/admin/ArticleFixTab.tsx",
  "client/src/components/admin/article-hub/QualityDashboardTab.tsx",
  "client/src/components/admin/article-hub/QualityReport.tsx",
  "client/src/components/admin/AudiencesTab-audiences.tsx",
  "client/src/components/admin/AuditLogTab.tsx",
  "client/src/components/admin/AutomationWizard.tsx",
  "client/src/components/admin/AutopilotDashboardWidget.tsx",
  "client/src/components/admin/AutopilotReviewQueue.tsx",
  "client/src/components/admin/AutopilotSeksjon.tsx",
  "client/src/components/admin/BegreperTab.tsx",
  "client/src/components/admin/BehaviorScoreWhyPopover.tsx",
  "client/src/components/admin/BildeloggTab.tsx",
  "client/src/components/admin/BrandbookPage.tsx",
  "client/src/components/admin/CampaignAnalysisTab-detail.tsx",
  "client/src/components/admin/CampaignAnalysisTab.tsx",
  "client/src/components/admin/CampaignAnalysisTab-wizard.tsx",
  "client/src/components/admin/CampaignPackGenerator.tsx",
  "client/src/components/admin/CampaignPageWizard.tsx",
  "client/src/components/admin/CannibalizationPanel.tsx",
  "client/src/components/admin/CategoriesTab.tsx",
  "client/src/components/admin/CommandChat.tsx",
  "client/src/components/admin/ContentAnalyticsTab-charts.tsx",
  "client/src/components/admin/ContentAnalyticsTab-sections.tsx",
  "client/src/components/admin/ContentPlanTab-dialogs.tsx",
  "client/src/components/admin/ContentPlanTab-health.tsx",
  "client/src/components/admin/ContentPlanTab-keywords.tsx",
  "client/src/components/admin/ContentPlanTab-plans.tsx",
  "client/src/components/admin/ContentReviewPage.tsx",
  "client/src/components/admin/ContentSettingsTab-forms.tsx",
  "client/src/components/admin/ContentSettingsTab-sections.tsx",
  "client/src/components/admin/ContentSettingsTab.tsx",
  "client/src/components/admin/CrossFrontPublishDialog.tsx",
  "client/src/components/admin/CustomersTab.tsx",
  "client/src/components/admin/dashboard-charts.tsx",
  "client/src/components/admin/DashboardTab-actions.tsx",
  "client/src/components/admin/DashboardTab-dialogs.tsx",
  "client/src/components/admin/DashboardTab-sections.tsx",
  "client/src/components/admin/DashboardTab.tsx",
  "client/src/components/admin/DashboardTab-widgets.tsx",
  "client/src/components/admin/DriftDashboard.tsx",
  "client/src/components/admin/DriftsKoTabell.tsx",
  "client/src/components/admin/DriftslederChat.tsx",
  "client/src/components/admin/DriftsoversiktPage.tsx",
  "client/src/components/admin/EpostMalerTab.tsx",
  "client/src/components/admin/ExtendedRoiPanel.tsx",
  "client/src/components/admin/FraudTab-detail.tsx",
  "client/src/components/admin/FraudTab-intelligence.tsx",
  "client/src/components/admin/FraudTab.tsx",
  "client/src/components/admin/FrontUsageHistoryChart.tsx",
  "client/src/components/admin/GlobalSearch.tsx",
  "client/src/components/admin/ImageEditorModal.tsx",
  "client/src/components/admin/InnholdTab-helpers.tsx",
  "client/src/components/admin/InnstillingerTab.tsx",
  "client/src/components/admin/IntelligenceDashboard.tsx",
  "client/src/components/admin/InternalLinksOverview.tsx",
  "client/src/components/admin/JobsPanel.tsx",
  "client/src/components/admin/KampanjeHub.tsx",
  "client/src/components/admin/KampanjerDashboard.tsx",
  "client/src/components/admin/KapteinChat.tsx",
  "client/src/components/admin/KeywordsTab.tsx",
  "client/src/components/admin/KeywordTracker.tsx",
  "client/src/components/admin/KommunikasjonsloggTab.tsx",
  "client/src/components/admin/KreativIntelligensTab.tsx",
  "client/src/components/admin/KreativtVerkstedTab-production.tsx",
  "client/src/components/admin/KreativtVerkstedTab-steps.tsx",
  "client/src/components/admin/KreativtVerkstedTab.tsx",
  "client/src/components/admin/KreativtVerkstedTab-types.tsx",
  "client/src/components/admin/LLMRapportPage.tsx",
  "client/src/components/admin/marketing-center/AdTestSection.tsx",
  "client/src/components/admin/marketing-center/AIStrategistSection.tsx",
  "client/src/components/admin/marketing-center/ArticlesSection.tsx",
  "client/src/components/admin/marketing-center/BudgetSection.tsx",
  "client/src/components/admin/marketing-center/ExperimentsSection.tsx",
  "client/src/components/admin/marketing-center/index.tsx",
  "client/src/components/admin/marketing-center/KnowledgeBaseSection.tsx",
  "client/src/components/admin/marketing-center/LandingPagesSection.tsx",
  "client/src/components/admin/marketing-center/OverviewSection.tsx",
  "client/src/components/admin/MarketingTab-helpers.tsx",
  "client/src/components/admin/MarketingTab-sections.tsx",
  "client/src/components/admin/MarketingTab.tsx",
  "client/src/components/admin/NotificationBell.tsx",
  "client/src/components/admin/OrbWidget-panel.tsx",
  "client/src/components/admin/OrbWidget.tsx",
  "client/src/components/admin/OrdersTab-channels.tsx",
  "client/src/components/admin/OrdersTab-detail.tsx",
  "client/src/components/admin/OrdersTab-sales.tsx",
  "client/src/components/admin/OrdersTab.tsx",
  "client/src/components/admin/OrdreTab.tsx",
  "client/src/components/admin/PagesTab.tsx",
  "client/src/components/admin/PartnereTab.tsx",
  "client/src/components/admin/PerformanceAnalyticsTab.tsx",
  "client/src/components/admin/PexelsPanel.tsx",
  "client/src/components/admin/PipelineKanbanBoard.tsx",
  "client/src/components/admin/PipelineResultsTab.tsx",
  "client/src/components/admin/PlatformCopyEditor.tsx",
  "client/src/components/admin/PortalUsersTab.tsx",
  "client/src/components/admin/ProductImagesPanel.tsx",
  "client/src/components/admin/ProductionWizard-steps2.tsx",
  "client/src/components/admin/ProductionWizard-steps.tsx",
  "client/src/components/admin/ProductionWizard.tsx",
  "client/src/components/admin/ProductionWizard-types.tsx",
  "client/src/components/admin/RedirectsTab.tsx",
  "client/src/components/admin/ReportBuilder.tsx",
  "client/src/components/admin/SchedulesTab.tsx",
  "client/src/components/admin/SEOAuditTab.tsx",
  "client/src/components/admin/SEORapportPage.tsx",
  "client/src/components/admin/SEOScorePanel.tsx",
  "client/src/components/admin/SiteSettingsTab.tsx",
  "client/src/components/admin/SmartReportingPanel.tsx",
  "client/src/components/admin/TopicClustersTab.tsx",
  "client/src/components/admin/TrackingTab.tsx",
  "client/src/components/admin/UsersTab.tsx",
  "client/src/components/admin/VisitorsTab.tsx",
  "client/src/components/admin/WooCommerceTab.tsx",
  "client/src/components/admin/WooConnectionPanel.tsx",
  "client/src/components/admin/YtelseDashboard.tsx",
  // pages/admin
  "client/src/pages/admin/ArticleStudio-panels.tsx",
  "client/src/pages/admin/BlueprintEditor.tsx",
  "client/src/pages/admin/CustomerHub.tsx",
  "client/src/pages/admin/matrixcore-logos/WordmarkRuleDark.tsx",
  "client/src/pages/admin/PageStudio.tsx",
  "client/src/pages/admin/Page.tsx",
  "client/src/pages/admin/_shell/Abokampanjer.tsx",
  "client/src/pages/admin/_shell/AbonnementsMotoren.tsx",
  "client/src/pages/admin/_shell/Abonnementsplaner.tsx",
  "client/src/pages/admin/_shell/AdCreativeStudio.tsx",
  "client/src/pages/admin/_shell/Affiliates.tsx",
  "client/src/pages/admin/_shell/AiAssistent.tsx",
  "client/src/pages/admin/_shell/AiCopilotWidget.tsx",
  "client/src/pages/admin/_shell/AiPolicies.tsx",
  "client/src/pages/admin/_shell/AiPrompts.tsx",
  "client/src/pages/admin/_shell/AiStemme.tsx",
  "client/src/pages/admin/_shell/AktivitetsPeek.tsx",
  "client/src/pages/admin/_shell/Aktivitet.tsx",
  "client/src/pages/admin/_shell/AnmeldelseDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/Anmeldelser.tsx",
  "client/src/pages/admin/_shell/Annonser.tsx",
  "client/src/pages/admin/_shell/ApiNokler.tsx",
  "client/src/pages/admin/_shell/ArtikkelEditorFullskjerm.tsx",
  "client/src/pages/admin/_shell/Artikler.tsx",
  "client/src/pages/admin/_shell/Attribusjon.tsx",
  "client/src/pages/admin/_shell/AuditLogg.tsx",
  "client/src/pages/admin/_shell/Automatiseringer.tsx",
  "client/src/pages/admin/_shell/AutomatiseringsBygger.tsx",
  "client/src/pages/admin/_shell/Avstemming.tsx",
  "client/src/pages/admin/_shell/Backup.tsx",
  "client/src/pages/admin/_shell/BankImportMatching.tsx",
  "client/src/pages/admin/_shell/BlokkBibliotek.tsx",
  "client/src/pages/admin/_shell/BlokkGalleri.tsx",
  "client/src/pages/admin/_shell/_BrandbookBruksPanel.tsx",
  "client/src/pages/admin/_shell/Bundles.tsx",
  "client/src/pages/admin/_shell/CacheStatistikk.tsx",
  "client/src/pages/admin/_shell/CheckoutMigrasjon.tsx",
  "client/src/pages/admin/_shell/ConversionConfigEditor.tsx",
  "client/src/pages/admin/_shell/CookieBannerEditor.tsx",
  "client/src/pages/admin/_shell/CrossChannel.tsx",
  "client/src/pages/admin/_shell/CrossChannelWizard.tsx",
  "client/src/pages/admin/_shell/CrossFrontAutoPauseInnsikt.tsx",
  "client/src/pages/admin/_shell/CrossFrontAutoSkipped.tsx",
  "client/src/pages/admin/_shell/DelbetalingOgSenere.tsx",
  "client/src/pages/admin/_shell/DesignerOversikt.tsx",
  "client/src/pages/admin/_shell/DesignSlotInnhold.tsx",
  "client/src/pages/admin/_shell/DomenerLokaler.tsx",
  "client/src/pages/admin/_shell/Driftsko.tsx",
  "client/src/pages/admin/_shell/EcomKommandoSentral.tsx",
  "client/src/pages/admin/_shell/EngineTenants.tsx",
  "client/src/pages/admin/_shell/EpostFlowBygger.tsx",
  "client/src/pages/admin/_shell/EpostFlows.tsx",
  "client/src/pages/admin/_shell/EpostOutbox.tsx",
  "client/src/pages/admin/_shell/FakturaAbo.tsx",
  "client/src/pages/admin/_shell/Fakturaer.tsx",
  "client/src/pages/admin/_shell/FeatureFlags.tsx",
  "client/src/pages/admin/_shell/Feilrapport.tsx",
  "client/src/pages/admin/_shell/FraudProfiles.tsx",
  "client/src/pages/admin/_shell/FraudSignatures.tsx",
  "client/src/pages/admin/_shell/FrontProvisioningWizard.tsx",
  "client/src/pages/admin/_shell/Fronts.tsx",
  "client/src/pages/admin/_shell/FunksjonerPerFront.tsx",
  "client/src/pages/admin/_shell/Funksjoner.tsx",
  "client/src/pages/admin/_shell/Ga4Konfig.tsx",
  "client/src/pages/admin/_shell/GavekortAdministrasjon.tsx",
  "client/src/pages/admin/_shell/GavekortPaminnelser.tsx",
  "client/src/pages/admin/_shell/Gavekort.tsx",
  "client/src/pages/admin/_shell/GdprSaker.tsx",
  "client/src/pages/admin/_shell/_GenererteAnnonserPanel.tsx",
  "client/src/pages/admin/_shell/GodkjenningsKo.tsx",
  "client/src/pages/admin/_shell/_HjelpTour.tsx",
  "client/src/pages/admin/_shell/HjemskjermOppsett.tsx",
  "client/src/pages/admin/_shell/HjemskjermRouter.tsx",
  "client/src/pages/admin/_shell/HubTabs.tsx",
  "client/src/pages/admin/_shell/InboxAlt.tsx",
  "client/src/pages/admin/_shell/InboxSignalInfo.tsx",
  "client/src/pages/admin/_shell/InkassoOversikt.tsx",
  "client/src/pages/admin/_shell/InnboksMakroer.tsx",
  "client/src/pages/admin/_shell/InnholdsAutomatikk.tsx",
  "client/src/pages/admin/_shell/InnholdsStudio.tsx",
  "client/src/pages/admin/_shell/Innkjopsordrer.tsx",
  "client/src/pages/admin/_shell/Innlogging.tsx",
  "client/src/pages/admin/_shell/InntektsPrognose.tsx",
  "client/src/pages/admin/_shell/integrasjoner/AckDialog.tsx",
  "client/src/pages/admin/_shell/integrasjoner/AuditLogDrawer.tsx",
  "client/src/pages/admin/_shell/integrasjoner/ConnectorDetail.tsx",
  "client/src/pages/admin/_shell/integrasjoner/ConnectorHealthIcon.tsx",
  "client/src/pages/admin/_shell/integrasjoner/ConnectorsTab.tsx",
  "client/src/pages/admin/_shell/integrasjoner/FailurePayloadModal.tsx",
  "client/src/pages/admin/_shell/integrasjoner/InstalledRow.tsx",
  "client/src/pages/admin/_shell/integrasjoner/MappingEditor.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/MappingEditor.tsx",
  "client/src/pages/admin/_shell/integrasjoner/MappingHealthAlertsPanel.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/MappingHealthAlertsPanel.tsx",
  "client/src/pages/admin/_shell/integrasjoner/MappingHealthBadge.tsx",
  "client/src/pages/admin/_shell/integrasjoner/PayloadBlock.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/PayloadBlock.tsx",
  "client/src/pages/admin/_shell/integrasjoner/RecurringAlertsSection.tsx",
  "client/src/pages/admin/_shell/Integrasjoner.recurring-alerts.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/ResolvedAlertsHistorySection.tsx",
  "client/src/pages/admin/_shell/Integrasjoner.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/WebhookInboxPanel.test.tsx",
  "client/src/pages/admin/_shell/integrasjoner/WebhookInboxPanel.tsx",
  "client/src/pages/admin/_shell/integrasjoner/WeeklyReportSettingsCard.tsx",
  "client/src/pages/admin/_shell/InviterMedlemModal.tsx",
  "client/src/pages/admin/_shell/Jobber.tsx",
  "client/src/pages/admin/_shell/KampanjeDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/KampanjeWizard.tsx",
  "client/src/pages/admin/_shell/_KapteinSiteSvarPanel.tsx",
  "client/src/pages/admin/_shell/KildeDetalj.tsx",
  "client/src/pages/admin/_shell/KlarnaBetalinger.tsx",
  "client/src/pages/admin/_shell/KoblingerActions.tsx",
  "client/src/pages/admin/_shell/KoblingerHub.tsx",
  "client/src/pages/admin/_shell/KommandoPalett.tsx",
  "client/src/pages/admin/_shell/Kunde360Drawer.tsx",
  "client/src/pages/admin/_shell/KundeserviceInnboks.tsx",
  "client/src/pages/admin/_shell/Kunnskapsbase.tsx",
  "client/src/pages/admin/_shell/KvalitetsDashboard.tsx",
  "client/src/pages/admin/_shell/LagerDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/Lager.tsx",
  "client/src/pages/admin/_shell/LandingBlocksEditor.tsx",
  "client/src/pages/admin/_shell/LandingsBygger.tsx",
  "client/src/pages/admin/_shell/LiveShopping.tsx",
  "client/src/pages/admin/_shell/Lojalitetsprogram.tsx",
  "client/src/pages/admin/_shell/AiLatencyRetensjon.tsx",
  "client/src/pages/admin/_shell/LpDagRetensjon.tsx",
  "client/src/pages/admin/_shell/StorefrontEventsRetensjon.tsx",
  "client/src/pages/admin/_shell/MatrixCorePanelTilgangNektet.tsx",
  "client/src/pages/admin/_shell/MatrixCorePanel.tsx",
  "client/src/pages/admin/_shell/McpKlienter.tsx",
  "client/src/pages/admin/_shell/MedlemDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/_MerkevareKontekst.tsx",
  "client/src/pages/admin/_shell/MvaLand.tsx",
  "client/src/pages/admin/_shell/NattRapporter.tsx",
  "client/src/pages/admin/_shell/NettbutikkRapport.tsx",
  "client/src/pages/admin/_shell/NetworkAdmin.tsx",
  "client/src/pages/admin/_shell/NotifPanel.tsx",
  "client/src/pages/admin/_shell/NyOrdreModal.tsx",
  "client/src/pages/admin/_shell/OnboardingVeiviser.tsx",
  "client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/Ordre.tsx",
  "client/src/pages/admin/_shell/OrgProfil.tsx",
  "client/src/pages/admin/_shell/PlattformFakturering.tsx",
  "client/src/pages/admin/_shell/PrisImport.tsx",
  "client/src/pages/admin/_shell/Prislister.tsx",
  "client/src/pages/admin/_shell/ProduktDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/Produkter.tsx",
  "client/src/pages/admin/_shell/_PulseToppen.tsx",
  "client/src/pages/admin/_shell/PushFlows.tsx",
  "client/src/pages/admin/_shell/QuizConfigEditor.tsx",
  "client/src/pages/admin/_shell/QuizTrakt.tsx",
  "client/src/pages/admin/_shell/Rabatter.tsx",
  "client/src/pages/admin/_shell/RabattSkaper.tsx",
  "client/src/pages/admin/_shell/RapportBygger.tsx",
  "client/src/pages/admin/_shell/RebestillingsInvitasjoner.tsx",
  "client/src/pages/admin/_shell/Refusjoner.tsx",
  "client/src/pages/admin/_shell/RefusjonsWizard.tsx",
  "client/src/pages/admin/_shell/RegnskapsKonnektor.tsx",
  "client/src/pages/admin/_shell/RegnskapsRapport.tsx",
  "client/src/pages/admin/_shell/Returbehandling.tsx",
  "client/src/pages/admin/_shell/ReviewKo.tsx",
  "client/src/pages/admin/_shell/SakDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/SegmentBygger.tsx",
  "client/src/pages/admin/_shell/SeoRadar.tsx",
  "client/src/pages/admin/_shell/Setup.tsx",
  "client/src/pages/admin/_shell/_shell.tsx",
  "client/src/pages/admin/_shell/SignifikansTerskler.tsx",
  "client/src/pages/admin/_shell/SmsFlows.tsx",
  "client/src/pages/admin/_shell/Sokeanalyse.tsx",
  "client/src/pages/admin/_shell/SporingsSnippets.tsx",
  "client/src/pages/admin/_shell/Sprak.tsx",
  "client/src/pages/admin/_shell/SsoKonfig.tsx",
  "client/src/pages/admin/_shell/_states.tsx",
  "client/src/pages/admin/_shell/StatusIncidenter.tsx",
  "client/src/pages/admin/_shell/StorefrontDeploy.tsx",
  "client/src/pages/admin/_shell/StoreImports.tsx",
  "client/src/pages/admin/_shell/StripeBetalinger.tsx",
  "client/src/pages/admin/_shell/StudioRenderKo.tsx",
  "client/src/pages/admin/_shell/SvindelSenter.tsx",
  "client/src/pages/admin/_shell/SyncLogg.tsx",
  "client/src/pages/admin/_shell/TeamMedlemDetaljDrawer.tsx",
  "client/src/pages/admin/_shell/TeamRoller.tsx",
  "client/src/pages/admin/_shell/Temaer.tsx",
  "client/src/pages/admin/_shell/Tema.tsx",
  "client/src/pages/admin/_shell/__tests__/EcomKommandoSentral.dashboard-pulse.test.tsx",
  "client/src/pages/admin/_shell/__tests__/FunksjonerPerFront.severity-filter.test.tsx",
  "client/src/pages/admin/_shell/__tests__/Funksjoner.test.tsx",
  "client/src/pages/admin/_shell/__tests__/HjemskjerRouter.confirm-trash-removal.test.tsx",
  "client/src/pages/admin/_shell/__tests__/InnholdsStudio.test.tsx",
  "client/src/pages/admin/_shell/__tests__/KampanjeWizard.scroll-audiences.test.tsx",
  "client/src/pages/admin/_shell/__tests__/KommandoPalett.favorite-reorder.test.tsx",
  "client/src/pages/admin/_shell/__tests__/MatrixCorePanel.rollout-gap.test.tsx",
  "client/src/pages/admin/_shell/__tests__/RapportBygger.filter-editor.test.tsx",
  "client/src/pages/admin/_shell/__tests__/_shell.favorite-reorder.test.tsx",
  "client/src/pages/admin/_shell/__tests__/_shell.feature-toggles.test.tsx",
  "client/src/pages/admin/_shell/Tilbud.tsx",
  "client/src/pages/admin/_shell/TilfredshetsRapport.tsx",
  "client/src/pages/admin/_shell/TilfredshetsUndersokelse.tsx",
  "client/src/pages/admin/_shell/TilgangsLogg.tsx",
  "client/src/pages/admin/_shell/Tjenester.tsx",
  "client/src/pages/admin/_shell/ToastStack.tsx",
  "client/src/pages/admin/_shell/TomtSnart.tsx",
  "client/src/pages/admin/_shell/TrackingVeiviser.tsx",
  "client/src/pages/admin/_shell/TrafikkKonvertering.tsx",
  "client/src/pages/admin/_shell/Tvister.tsx",
  "client/src/pages/admin/_shell/UndersokelseBygger.tsx",
  "client/src/pages/admin/_shell/UndersokelseStatus.tsx",
  "client/src/pages/admin/_shell/useKoblingerNav.test.tsx",
  "client/src/pages/admin/_shell/ValutaSprak.tsx",
  "client/src/pages/admin/_shell/Varsler.tsx",
  "client/src/pages/admin/_shell/Vedlikehold.tsx",
  "client/src/pages/admin/_shell/VippsBetalinger.tsx",
  "client/src/pages/admin/_shell/WebhookReplay.tsx",
  "client/src/pages/admin/_shell/Webhooks.tsx",
  "client/src/pages/admin/_shell/WorkflowBygger.tsx",
  "client/src/pages/admin/_shell/WorkflowKjoringer.tsx",
  "client/src/pages/admin/_shell/Workflows.tsx",
  "client/src/pages/admin/__tests__/navBridge.dead-shortcuts.test.tsx",
]);

const WHITELIST = new Set([...WHITELIST_INTENTIONAL, ...WHITELIST_NEEDS_I18N]);

// ---------------------------------------------------------------------------
// Regulære uttrykk
// ---------------------------------------------------------------------------

const NOR_RE = /[æøåÆØÅ]/;

// Regex-literaler med norske tegn er bevisste (f.eks. /[æå]/g i slugify-kode)
const REGEX_LITERAL_NOR_RE = /\/\[[^\]]*[æøåÆØÅ][^\]]*\]\//g;

// Unicode-escape-bypass: `"\u00f8"` osv. Vi avkoder disse til faktiske tegn
// før vi kjører NOR_RE, slik at man ikke kan omgå guarden ved å bytte
// `ø` → `\u00f8`. Hex case-insensitive.
const UNICODE_NOR_ESCAPE_RE = /\\\u00(?:[eE]6|[fF]8|[eE]5|[cC]6|[dD]8|[cC]5)/g;
function decodeNorEscapes(s) {
  return s.replace(UNICODE_NOR_ESCAPE_RE, (m) =>
    String.fromCharCode(parseInt(m.slice(4), 16)),
  );
}

// ---------------------------------------------------------------------------
// Hjelpefunksjoner
// ---------------------------------------------------------------------------

/**
 * Fjerner inline // kommentarer og JSX-blokk-kommentarer {/* ... *\/}
 * fra en linje uten å kutte inne i strenger.
 */
function stripComments(line) {
  let result = "";
  let i = 0;
  let inStr = null;

  while (i < line.length) {
    const c = line[i];

    if (inStr) {
      if (c === "\\" && inStr !== "`") {
        result += c + (line[i + 1] ?? "");
        i += 2;
        continue;
      }
      if (c === inStr) inStr = null;
      result += c;
      i++;
      continue;
    }

    // JSX blokk-kommentar: {/* ... */}
    if (c === "{" && line[i + 1] === "/" && line[i + 2] === "*") {
      const end = line.indexOf("*/}", i + 3);
      if (end !== -1) {
        i = end + 3;
        continue;
      }
      break; // ikke lukket på denne linjen
    }

    // Inline kommentar //
    if (c === "/" && line[i + 1] === "/") break;

    if (c === '"' || c === "'" || c === "`") {
      inStr = c;
      result += c;
      i++;
      continue;
    }

    result += c;
    i++;
  }

  return result;
}

/**
 * Fjerner HELE innholdet av t(...)-kall (alle argumenter, inkl. defaultValue)
 * ved hjelp av paren-balansering. Erstatter hvert kall med t() slik at
 * videre sjekk ser en tom t().
 *
 * Håndterer:
 *   t("nøkkel")
 *   t("nøkkel", "norsk fallback")
 *   t("nøkkel", { defaultValue: "Norsk tekst" })
 */
function removeTCallContents(line) {
  let result = "";
  let i = 0;

  while (i < line.length) {
    const prevChar = i > 0 ? line[i - 1] : "";
    const isTCall =
      line[i] === "t" &&
      line[i + 1] === "(" &&
      !/[a-zA-Z0-9_$]/.test(prevChar);

    if (isTCall) {
      result += "t(";
      i += 2;

      let depth = 1;
      while (i < line.length && depth > 0) {
        const c = line[i];
        if (c === "(") {
          depth++;
          i++;
        } else if (c === ")") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
          i++;
        } else if (c === '"' || c === "'" || c === "`") {
          const q = c;
          i++;
          while (i < line.length) {
            if (line[i] === "\\" && q !== "`") { i += 2; continue; }
            if (line[i] === q) { i++; break; }
            i++;
          }
        } else {
          i++;
        }
      }

      result += ")";
      continue;
    }

    result += line[i];
    i++;
  }

  return result;
}

/**
 * Returnerer true dersom linjen inneholder norsk tekst som ikke er pakket
 * inn i t("...")-kall.
 */
function lineHasViolation(raw) {
  const trimmed = raw.trimStart();

  // Rene kommentarlinjer
  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  ) return false;

  if (!NOR_RE.test(trimmed) && !UNICODE_NOR_ESCAPE_RE.test(trimmed)) return false;
  UNICODE_NOR_ESCAPE_RE.lastIndex = 0;

  // 1. Fjern kommentarer
  let processed = stripComments(trimmed);

  // 1b. Avkod `\u00f8` osv. til faktiske tegn slik at unicode-escape-bypass
  //     fanges av samme NOR_RE-sjekk som vanlig norsk tekst.
  processed = decodeNorEscapes(processed);
  if (!NOR_RE.test(processed)) return false;

  // 2. Fjern regex-literaler med norske tegn (f.eks. /[æå]/g)
  processed = processed.replace(REGEX_LITERAL_NOR_RE, "/__/");
  if (!NOR_RE.test(processed)) return false;

  // 3. Fjern hele t()-kall inkludert alle argumenter
  processed = removeTCallContents(processed);

  return NOR_RE.test(processed);
}

// ---------------------------------------------------------------------------
// Fil-skanning
// ---------------------------------------------------------------------------

function collectFiles(dir) {
  const results = [];
  function walk(current) {
    let entries;
    try { entries = readdirSync(current); } catch { return; }
    for (const entry of entries) {
      const full = join(current, entry);
      let stat;
      try { stat = statSync(full); } catch { continue; }
      if (stat.isDirectory()) {
        walk(full);
      } else if (extname(entry) === ".tsx") {
        results.push(full);
      }
    }
  }
  walk(dir);
  return results;
}

// ---------------------------------------------------------------------------
// Hovedlogikk
// ---------------------------------------------------------------------------

const violations = [];
let scannedFiles = 0;
let skippedWhitelist = 0;

for (const dir of SCAN_DIRS) {
  const absDir = join(ROOT, dir);
  const files = collectFiles(absDir);

  for (const absFile of files) {
    const relFile = relative(ROOT, absFile);

    if (WHITELIST.has(relFile)) {
      skippedWhitelist++;
      continue;
    }

    scannedFiles++;
    const lines = readFileSync(absFile, "utf8").split("\n");
    lines.forEach((line, idx) => {
      if (lineHasViolation(line)) {
        violations.push({ file: relFile, line: idx + 1, text: line.trim() });
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

if (violations.length > 0) {
  const fileCount = new Set(violations.map((v) => v.file)).size;
  console.error(
    `\n✗ check-admin-i18n: Fant ${violations.length} linje(r) med norsk tekst (æ/ø/å) utenfor t("...")-kall` +
    ` i ${fileCount} admin-fil(er).\n\n` +
    `  Pakk inn teksten i t("nøkkel") og legg til oversettelsen i i18n-filene.\n` +
    `  Dersom filen er bevisst norsk (demo-data, mal-filer o.l.), legg den til\n` +
    `  i WHITELIST_INTENTIONAL i scripts/check-admin-i18n.mjs.\n`
  );
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}`);
    console.error(`    ${v.text.slice(0, 120)}`);
  }
  console.error("");
  process.exit(1);
}

const needsI18nCount = WHITELIST_NEEDS_I18N.size;
console.log(
  `check-admin-i18n: OK — ${scannedFiles} admin-filer sjekket, ingen nye norske tekst-brudd.` +
  ` (${needsI18nCount} filer i i18n-migreringskøen, ${WHITELIST_INTENTIONAL.size} bevisst norske)`
);
