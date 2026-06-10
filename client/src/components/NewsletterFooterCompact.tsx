import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { apiRequest } from "@/lib/queryClient";
import { fbTrackLead } from "@/lib/fbTracking";
import { gadsTrackGenerateLead } from "@/lib/gadsTracking";
import { CheckCircle, Loader2, Mail, Gift, Sparkles } from "lucide-react";

const CONSENT_TEXT = "Jeg samtykker til å motta nyhetsbrev og markedsføring fra Hefner Group og tilknyttede selskaper, inkludert Ditt Selskap, Virena og Hardworkout. Jeg kan når som helst melde meg av.";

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
      gadsTrackGenerateLead(email);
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
    <div className="py-12" data-testid="newsletter-compact-form">
      <div className="bg-gradient-to-br from-[#D4AF37]/10 via-[#D4AF37]/5 to-transparent border border-[#D4AF37]/20 rounded-2xl p-8 md:p-10">
        <div className="grid md:grid-cols-2 gap-10 items-center">
          <div>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#D4AF37] mb-5">
              <Gift className="w-4 h-4 text-black" />
              <span className="text-black text-sm font-semibold">10% rabatt på første bestilling</span>
            </div>
            
            <h3 className="text-2xl md:text-3xl font-serif text-white mb-4">
              Bli med i fellesskapet
            </h3>
            
            <p className="text-gray-300 text-base mb-6">Over 40 000 nordmenn får allerede våre beste tips for naturlig glød og velvære.</p>
            
            <ul className="space-y-3 text-base">
              <li className="flex items-center gap-3 text-gray-300">
                <div className="w-6 h-6 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0">
                  <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                </div>
                Tips for naturlig solbrun glød og hudpleie
              </li>
              <li className="flex items-center gap-3 text-gray-300">
                <div className="w-6 h-6 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0">
                  <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                </div>
                Eksklusive tilbud og rabatter
              </li>
              <li className="flex items-center gap-3 text-gray-300">
                <div className="w-6 h-6 rounded-full bg-[#D4AF37]/20 flex items-center justify-center shrink-0">
                  <Gift className="w-3.5 h-3.5 text-[#D4AF37]" />
                </div>
                Nyheter om helse, trening og kosthold
              </li>
            </ul>
          </div>
          
          <form onSubmit={handleSubmit} autoComplete="on" className="space-y-4">
            <Input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="Din e-postadresse"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="h-14 bg-white/10 border-white/20 text-white placeholder:text-white/50 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-base"
              data-testid="newsletter-compact-email"
            />
            
            <div className="flex items-start gap-3">
              <Checkbox
                id="consent-footer"
                checked={consentGiven}
                onCheckedChange={(checked) => setConsentGiven(checked === true)}
                className="mt-0.5 border-white/40 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
                data-testid="newsletter-compact-consent"
              />
              <label htmlFor="consent-footer" className="text-xs text-gray-400 leading-relaxed cursor-pointer">
                Jeg godtar å motta nyhetsbrev fra Ditt Selskap og Hefner Group. Avmelding når som helst.
              </label>
            </div>
            
            <Button 
              type="submit" 
              disabled={status === "loading" || !consentGiven || !email}
              className="w-full h-12 bg-[#D4AF37] hover:bg-[#E5C76B] text-black font-semibold rounded-xl disabled:opacity-50 text-base"
              data-testid="newsletter-compact-submit"
            >
              {status === "loading" ? <Loader2 className="h-5 w-5 animate-spin" /> : "Meld meg på"}
            </Button>
            
            <p className="text-center text-xs text-gray-500">
              Ingen spam. Du kan melde deg av når som helst.
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
