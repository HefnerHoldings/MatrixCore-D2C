import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { fbTrackLead } from "@/lib/fbTracking";
import { CheckCircle, Loader2, Sparkles } from "lucide-react";

const CONSENT_TEXT = "Jeg samtykker til å motta nyhetsbrev og markedsføring fra Hefner Group og tilknyttede selskaper, inkludert Vita Pura, Virena og Hardworkout. Jeg kan når som helst melde meg av.";

interface NewsletterFooterCompactProps {
  source?: string;
}

export function NewsletterFooterCompact({ source = "footer" }: NewsletterFooterCompactProps) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [utmParams, setUtmParams] = useState<{
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
  }>({});

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setUtmParams({
      utmSource: params.get("utm_source") || undefined,
      utmMedium: params.get("utm_medium") || undefined,
      utmCampaign: params.get("utm_campaign") || undefined,
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    
    setStatus("loading");
    
    try {
      await apiRequest("POST", "/api/newsletter/subscribe", {
        email,
        source,
        consentGiven: true,
        consentText: CONSENT_TEXT,
        interests: ["solbrun", "hudpleie"],
        ...utmParams,
      });
      
      setStatus("success");
      fbTrackLead({ email });
      setEmail("");
    } catch {
      setStatus("error");
    }
  };

  const contentItems = [
    "Tips for naturlig solbrun glød",
    "Eksklusive tilbud og rabatter",
    "Nyheter om hudpleie og helse",
  ];

  if (status === "success") {
    return (
      <div className="flex items-center gap-3 py-4" data-testid="newsletter-compact-success">
        <div className="w-10 h-10 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0">
          <CheckCircle className="h-5 w-5 text-[#D4AF37]" />
        </div>
        <p className="text-white/80 text-sm">Takk! Du er nå påmeldt nyhetsbrevet.</p>
      </div>
    );
  }

  return (
    <div className="py-6" data-testid="newsletter-compact-form">
      <div className="flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-10">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-white font-medium">Få eksklusive tips og tilbud</h3>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400">
            {contentItems.map((item, idx) => (
              <li key={idx} className="flex items-center gap-1.5">
                <span className="w-1 h-1 bg-[#D4AF37]/60 rounded-full" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        
        <form onSubmit={handleSubmit} className="flex gap-2 w-full lg:w-auto">
          <Input
            type="email"
            placeholder="Din e-postadresse"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="h-10 w-full lg:w-64 bg-white/5 border-white/10 text-white placeholder:text-white/40 rounded-lg text-sm focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
            data-testid="newsletter-compact-email"
          />
          <Button 
            type="submit" 
            disabled={status === "loading" || !email}
            className="h-10 px-5 bg-[#D4AF37] hover:bg-[#E5C76B] text-black font-medium rounded-lg text-sm whitespace-nowrap shrink-0"
            data-testid="newsletter-compact-submit"
          >
            {status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Meld på"}
          </Button>
        </form>
      </div>
      
      <p className="text-[10px] text-gray-500 mt-3 leading-relaxed max-w-2xl">
        Ved å melde deg på godtar du å motta nyhetsbrev fra Vita Pura og Hefner Group. Du kan melde deg av når som helst.
      </p>
    </div>
  );
}
