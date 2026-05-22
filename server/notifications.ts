import { storage } from "./storage";
import { broadcast } from "./websocket";

export type NotificationType =
  | "fraud_flag"
  | "woo_error"
  | "order_approval"
  | "article_review"
  | "goal_reached"
  | "pipeline_stop"
  | "ai_credit_exhausted"
  | "ai_service_error"
  | "ai_visibility_alert"
  | "campaign_draft_ready"
  | "ad_data_reminder"
  | "automation_failed"
  | "support_sla_breach"
  // Task #900 — Storefront-prosessen svarer ikke på `/healthz` etter X
  // mislykkede prober på rad. Behandles som kritisk så drift får rød
  // venstre-rail-pil + websocket-broadcast.
  | "storefront_down"
  // Task #713 — En tracking-integrasjon (Meta CAPI, GA4, VAPID, PostNord,
  // Bring) gikk uventet over til feilstatus i den hourly health-check'en.
  // Behandles som kritisk så drift får rød venstre-rail-pil + websocket-
  // broadcast.
  | "tracking_integration_error"
  // Task #941 — ECB-feeden har vært utilgjengelig så lenge at nyeste kurs
  // i `currency_rates` er > 24t gammel. Kunder ser potensielt utdaterte
  // konverterte priser. Varsel kommer fra `processEcbRateStaleWatch`,
  // throttlet til ett alert per stale-vindu.
  | "currency_rate_stale"
  // Task #987 — En klient (tredjeparts-integrasjon, cachet bot eller
  // regress i nyutrullet front) treffer fortsatt et legacy-endepunkt
  // som er hard 410 Gone (`/api/order/create`, `/api/reviews`,
  // `/api/consent`). Throttlet til ett alert per sti per 24t fra
  // `processLegacySunsetWatch`.
  | "legacy_endpoint_hit"
  // Task #2000 (S-4) — En segments-størrelse har avveket > z-terskel
  // (default 3σ) fra rullerende 14-dagers gjennomsnitt. Anomaly-jobben
  // i `server/scheduler/segment-anomaly.ts` lager varsel hver gang en
  // ny anomali er funnet for et segment.
  | "audience_anomaly"
  // Task #2124 — En annonse publisert til Meta/Google har blitt avvist
  // (DISAPPROVED) ved review. Sendes fra `ad-publish-status-sync`-jobben
  // én gang per kreativ-id når statusen overgår til "rejected".
  | "ad_publish_rejected"
  // Task #2359 — En CDP-modell har falt markant i treffsikkerhet sammenlignet
  // med rullerende baseline (default siste 30 d). Sendes fra
  // `cdp-accuracy-regression-alert`-jobben pr. (tenant, model) med cooldown.
  | "cdp_model_drift"
  // Task #2231 — `video_review_uploads_cleanup` (Task #2222) har ikke
  // fullført vellykket på over et døgn. Orphan video-objekter under
  // `uploads/` hoper seg opp og koster ekte penger. Sendes fra
  // `processVideoReviewUploadsCleanupStaleWatch` med 24t throttle pr.
  // Node-prosess.
  | "video_review_uploads_cleanup_stale"
  // Task #2610 — `studio_legacy_videos_cleanup` (Task #2609) har ikke
  // fullført vellykket på over et døgn. Gamle Studio-video-objekter
  // under `videos/` hoper seg opp og koster ekte penger. Sendes fra
  // `processStudioLegacyVideosCleanupStaleWatch` med 24t throttle pr.
  // Node-prosess.
  | "studio_legacy_videos_cleanup_stale"
  // Task #2815 — En installert tredjeparts-app (marketplace) har blitt
  // auto-suspendert av sandbox-runneren etter brudd på timeout/minne/
  // rate-limit. Sendes fra `sandbox-runner.suspendInstallation` med
  // throttle (én pr installasjon pr time) slik at samme app ikke
  // spammer admin-panelet.
  | "app_installation_suspended"
  // Task #2966 — En bruker ble @-nevnt i en task-kommentar.
  | "task_mention"
  // Task #3068 — Den nattlige eval-suiten har kjørt cases gjennom den
  // ekte `helpdesk_agent_decide`-prompten og oppdaget at live-LLM-en
  // tar andre beslutninger enn mock-fixturen i for mange cases (drift
  // > terskel) eller har bommet på minst én "must_not_execute"-sak.
  // Sendes fra `processHelpdeskEvalNightly` med én rad pr Oslo-dato.
  | "helpdesk_eval_drift"
  // Task #3018 — En CDP-aktiverings-destinasjon (Meta CAPI / TikTok /
  // Google / Klaviyo …) har drift: drop-rate > 10%, success-rate < 80%
  // eller p95-latens > 5000 ms i siste 60 min. Sendes fra
  // `processCdpDestinationDriftAlerts` med cooldown og per-destinasjon
  // snooze i `system_settings.cdp_activation_alert_snoozes`.
  | "cdp_destination_drift";

const CRITICAL_TYPES: NotificationType[] = ["fraud_flag", "woo_error", "pipeline_stop", "ai_credit_exhausted", "ai_service_error", "automation_failed", "storefront_down", "tracking_integration_error", "ad_publish_rejected"];

export async function createAdminNotification(
  type: NotificationType,
  title: string,
  message: string,
  link?: string,
): Promise<{ id: string } | null> {
  try {
    const notif = await storage.createAdminNotification({
      type,
      title,
      message,
      link: link ?? null,
      isRead: false,
    });

    if (CRITICAL_TYPES.includes(type)) {
      broadcast("notification:critical", {
        id: notif.id,
        type,
        title,
        message,
        link: link ?? null,
      });
    }

    return { id: notif.id };
  } catch (err) {
    console.error("[Notifications] Failed to create notification:", err);
    return null;
  }
}
