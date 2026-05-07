import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LayoutDashboard, ShoppingCart, FileText, Target, TrendingUp, Cpu } from "lucide-react";

const WELCOME_KEY = "matrixcore-welcome-seen";

const featureIcons = [LayoutDashboard, ShoppingCart, FileText, Target, TrendingUp, Cpu];

export function WelcomeModal() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const features = [
    { icon: featureIcons[0], title: t("shared.welcomeModal.features.dashboard.title", "Dashboard"), desc: t("shared.welcomeModal.features.dashboard.desc", "Oversikt over KPIer, trafikk og konverteringer i sanntid.") },
    { icon: featureIcons[1], title: t("shared.welcomeModal.features.sales.title", "Salg"), desc: t("shared.welcomeModal.features.sales.desc", "Ordrebehandling, kundeoversikt, UTM-attribusjon og svindelsjekk.") },
    { icon: featureIcons[2], title: t("shared.welcomeModal.features.content.title", "Innhold"), desc: t("shared.welcomeModal.features.content.desc", "AI-drevet innholdsproduksjon, SEO-analyse og publiseringskalender.") },
    { icon: featureIcons[3], title: t("shared.welcomeModal.features.marketing.title", t("welcomeModal:markedsfoering")), desc: t("shared.welcomeModal.features.marketing.desc", "Kampanjebygging, annonsestudio, A/B-testing og nyhetsbrev.") },
    { icon: featureIcons[4], title: t("shared.welcomeModal.features.insights.title", "Innsikt"), desc: t("shared.welcomeModal.features.insights.desc", "Trafikk, SEO/AI-synlighet, innholdsytelse og rapporter.") },
    { icon: featureIcons[5], title: t("shared.welcomeModal.features.system.title", "System"), desc: t("shared.welcomeModal.features.system.desc", "Driftsstatus, innstillinger og brukeradministrasjon.") },
  ];

  useEffect(() => {
    const skip = new URLSearchParams(window.location.search).get("skipWelcome");
    if (skip === "1") {
      localStorage.setItem(WELCOME_KEY, "true");
      return;
    }
    const seen = localStorage.getItem(WELCOME_KEY);
    if (!seen) {
      setOpen(true);
    }
  }, []);

  const handleClose = () => {
    localStorage.setItem(WELCOME_KEY, "true");
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
      <DialogContent className="max-w-lg" data-testid="modal-welcome">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold flex items-center gap-2">
            <span className="text-[#D4AF37]">{t("shared.welcomeModal.title", "Velkommen til")}</span> MatrixCORE
          </DialogTitle>
          <DialogDescription className="text-stone-500 text-sm">
            {t("shared.welcomeModal.subtitle", "Her er en rask oversikt over hovedfunksjonene i admin-panelet.")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 py-4">
          {features.map((f) => (
            <div key={f.title} className="flex items-start gap-3 p-3 bg-stone-50 border border-stone-100 rounded" data-testid={`welcome-feature-${f.title.toLowerCase()}`}>
              <div className="w-8 h-8 bg-[#D4AF37]/10 flex items-center justify-center rounded flex-shrink-0 mt-0.5">
                <f.icon size={16} className="text-[#D4AF37]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-stone-800">{f.title}</p>
                <p className="text-[11px] text-stone-500 leading-relaxed">{f.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={handleClose} className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-white" data-testid="button-welcome-close">
            {t("shared.welcomeModal.getStarted", "Kom i gang")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
