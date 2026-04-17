import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LayoutDashboard, ShoppingCart, FileText, Target, TrendingUp, Cpu } from "lucide-react";

const WELCOME_KEY = "matrixcore-welcome-seen";

const features = [
  { icon: LayoutDashboard, title: "Dashboard", desc: "Oversikt over KPIer, trafikk og konverteringer i sanntid." },
  { icon: ShoppingCart, title: "Salg", desc: "Ordrebehandling, kundeoversikt, UTM-attribusjon og svindelsjekk." },
  { icon: FileText, title: "Innhold", desc: "AI-drevet innholdsproduksjon, SEO-analyse og publiseringskalender." },
  { icon: Target, title: "Markedsføring", desc: "Kampanjebygging, annonsestudio, A/B-testing og nyhetsbrev." },
  { icon: TrendingUp, title: "Analyse", desc: "Detaljert trafikkanalyse, besøkerdata og innholdsytelse." },
  { icon: Cpu, title: "System", desc: "Driftsstatus, innstillinger og brukeradministrasjon." },
];

export function WelcomeModal() {
  const [open, setOpen] = useState(false);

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
            <span className="text-[#D4AF37]">Velkommen til</span> MatrixCORE
          </DialogTitle>
          <DialogDescription className="text-stone-500 text-sm">
            Her er en rask oversikt over hovedfunksjonene i admin-panelet.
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
            Kom i gang
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
