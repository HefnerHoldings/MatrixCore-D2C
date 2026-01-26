import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { apiRequest } from "@/lib/queryClient";
import { fbTrackLead } from "@/lib/fbTracking";
import { CheckCircle, Loader2, Mail, Gift, Sparkles } from "lucide-react";

const CONSENT_TEXT = "Jeg samtykker til å motta nyhetsbrev og markedsføring fra Hefner Group og tilknyttede selskaper, inkludert Vita Pura, Virena og Hardworkout. Jeg kan når som helst melde meg av.";

interface NewsletterFooterCompactProps {
  source?: string;
}

export function NewsletterFooterCompact({ source = "footer" }: NewsletterFooterCompactProps) {
  const [email, setEmail] = useState("");
  const [consentGiven, setConsentGiven] = useState(false);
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
    if (!email || !consentGiven) return;
    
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

  if (status === "success") {
    return (
      <div className="py-10 text-center" data-testid="newsletter-compact-success">
        <div className="w-14 h-14 rounded-full bg-[#D4AF37]/20 flex items-center justify-center mx-auto mb-4">
          <CheckCircle className="h-7 w-7 text-[#D4AF37]" />
        </div>
        <h3 className="text-xl font-serif text-white mb-2">Velkommen!</h3>
        <p className="text-white/60 text-sm">Takk for påmeldingen. Du vil snart motta vårt nyhetsbrev.</p>
      </div>
    );
  }

  return (
    <div className="py-10" data-testid="newsletter-compact-form">
      <div className="grid md:grid-cols-2 gap-8 items-center">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/20 mb-4">
            <Gift className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="text-[#D4AF37] text-xs font-medium">10% rabatt på første bestilling</span>
          </div>
          
          <h3 className="text-xl md:text-2xl font-serif text-white mb-3">
            Hold deg oppdatert
          </h3>
          
          <p className="text-gray-400 text-sm mb-4">
            Meld deg på for å motta tilpasset innhold basert på dine interesser.
          </p>
          
          <ul className="space-y-2 text-sm text-gray-400">
            <li className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D4AF37]/70" />
              Tips for naturlig solbrun glød og hudpleie
            </li>
            <li className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#D4AF37]/70" />
              Eksklusive tilbud og rabatter
            </li>
            <li className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#D4AF37]/70" />
              Nyheter om helse, trening og kosthold
            </li>
          </ul>
        </div>
        
        <form onSubmit={handleSubmit} className="space-y-3">
          <Input
            type="email"
            placeholder="Din e-postadresse"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="h-12 bg-white/5 border-white/10 text-white placeholder:text-white/40 rounded-lg focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
            data-testid="newsletter-compact-email"
          />
          
          <div className="flex items-start gap-2">
            <Checkbox
              id="consent-footer"
              checked={consentGiven}
              onCheckedChange={(checked) => setConsentGiven(checked === true)}
              className="mt-0.5 border-white/30 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
              data-testid="newsletter-compact-consent"
            />
            <label htmlFor="consent-footer" className="text-[11px] text-gray-500 leading-relaxed cursor-pointer">
              Jeg godtar å motta nyhetsbrev fra Vita Pura og Hefner Group. Avmelding når som helst.
            </label>
          </div>
          
          <Button 
            type="submit" 
            disabled={status === "loading" || !consentGiven || !email}
            className="w-full h-11 bg-[#D4AF37] hover:bg-[#E5C76B] text-black font-semibold rounded-lg disabled:opacity-50"
            data-testid="newsletter-compact-submit"
          >
            {status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Meld meg på"}
          </Button>
        </form>
      </div>
    </div>
  );
}
