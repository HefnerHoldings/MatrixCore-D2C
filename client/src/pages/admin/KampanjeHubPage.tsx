import { useParams, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { KampanjeHub } from "@/components/admin/KampanjeHub";

// Task #1606 — Kanonisk route for én enkelt kampanje-hub
// (`/admin/marked/kampanje-hub/:campaignId`). Brukes av orb-varselet
// `cross_front_repush_auto_paused` slik at lenken faktisk treffer en
// route som finnes i klient-routingen, og `#repush-audit-log` skroller
// til sporings-panelet.
export default function KampanjeHubPage() {
  const params = useParams<{ campaignId: string }>();
  const [, navigate] = useLocation();
  const { t } = useTranslation();
  const campaignId = params.campaignId;

  if (!campaignId) {
    return (
      <div className="p-8" data-testid="panel-kampanje-hub-missing-id">
        <button
          onClick={() => navigate("/admin/marked")}
          className="flex items-center gap-2 text-xs text-stone-500 hover:text-stone-800 mb-4"
          data-testid="button-back-marketing"
        >
          <ArrowLeft size={14} /> {t("kampanjeHub.page.backToMarketing", t("kampanjeHubPage:tilbakeTilMarkedsfoering"))}
        </button>
        <p className="text-sm text-red-600">{t("kampanjeHub.page.missingId", "Mangler kampanje-ID i URL-en.")}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 p-6" data-testid="page-kampanje-hub">
      <KampanjeHub campaignId={campaignId} />
    </div>
  );
}
