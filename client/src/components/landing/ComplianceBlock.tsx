import { productConfig } from "@/lib/productConfig";
import { AlertCircle } from "lucide-react";

export function ComplianceBlock() {
  if (!productConfig.compliance.showDisclaimer) return null;

  return (
    <div className="py-12 bg-background border-t border-border">
      <div className="container mx-auto px-4">
        <div className="max-w-3xl mx-auto bg-secondary/50 p-6 rounded-lg border border-secondary">
          <div className="flex gap-4 items-start">
            <AlertCircle className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
            <div className="text-sm text-muted-foreground space-y-2">
              <p className="font-medium text-foreground">Viktig informasjon</p>
              <p>{productConfig.compliance.disclaimerText}</p>
              <div className="pt-2">
                <p className="font-medium text-foreground mb-1">Vi lover ikke:</p>
                <ul className="list-disc list-inside space-y-1 ml-1">
                  {productConfig.compliance.cantPromise.map((item, idx) => (
                    <li key={idx}>{item}</li>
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
