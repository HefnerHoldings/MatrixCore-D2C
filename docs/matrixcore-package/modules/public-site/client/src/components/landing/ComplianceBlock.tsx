import { productConfig } from "@/lib/productConfig";
import { AlertCircle } from "lucide-react";

export function ComplianceBlock() {
  if (!productConfig.compliance.showDisclaimer) return null;

  return (
    <div className="py-12 bg-black border-t border-primary/10">
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="max-w-4xl mx-auto bg-card/30 p-8 rounded-xl border border-primary/5">
          <div className="flex flex-col md:flex-row gap-6 items-start">
            <AlertCircle className="w-6 h-6 text-primary shrink-0 mt-1" />
            <div className="text-sm text-muted-foreground space-y-4">
              <div className="space-y-2">
                <p className="font-serif font-bold text-foreground text-lg">Viktig informasjon</p>
                <p className="leading-relaxed">{productConfig.compliance.disclaimerText}</p>
              </div>
              <div className="pt-2 border-t border-primary/10 mt-4">
                <p className="font-medium text-foreground mb-2">Presisering av effekt:</p>
                <ul className="grid md:grid-cols-2 gap-2">
                  {productConfig.compliance.cantPromise.map((item, idx) => (
                    <li key={idx} className="flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary/50" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
