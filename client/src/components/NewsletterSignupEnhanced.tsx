import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { CheckCircle, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import newsletterBg from "@/assets/images/newsletter-bg.png";

const INTEREST_OPTIONS = [
  { id: "solbrun", label: "Solbrun hud" },
  { id: "hudpleie", label: "Hudpleie" },
  { id: "trening", label: "Trening" },
  { id: "kosthold", label: "Kosthold" },
  { id: "har_hud_negler", label: "Hår, Hud & Negler" },
  { id: "slanking", label: "Slanking" },
  { id: "sovn", label: "Søvn" },
  { id: "mental_helse", label: "Mental helse" },
];

const CONSENT_TEXT = "Jeg samtykker til å motta nyhetsbrev og markedsføring fra Hefner Group AS og tilknyttede selskaper, inkludert Vita Pura, Virena og Hardworkout. Jeg kan når som helst melde meg av.";

interface NewsletterSignupEnhancedProps {
  source?: string;
  className?: string;
  showIncentive?: boolean;
}

export function NewsletterSignupEnhanced({ 
  source = "footer",
  className = "",
  showIncentive = true
}: NewsletterSignupEnhancedProps) {
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [gender, setGender] = useState("");
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [consentGiven, setConsentGiven] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [showInterests, setShowInterests] = useState(false);
  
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

  const toggleInterest = (id: string) => {
    setSelectedInterests(prev => 
      prev.includes(id) 
        ? prev.filter(i => i !== id) 
        : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!email || !consentGiven) return;
    
    setStatus("loading");
    
    try {
      const response = await apiRequest("POST", "/api/newsletter/subscribe", {
        email,
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        gender: gender || undefined,
        interests: selectedInterests.length > 0 ? selectedInterests : undefined,
        source,
        consentGiven: true,
        consentText: CONSENT_TEXT,
        ...utmParams,
      });
      
      const data = await response.json();
      
      if (data.alreadySubscribed) {
        setMessage("Du er allerede påmeldt nyhetsbrevet!");
      } else if (data.resubscribed) {
        setMessage("Velkommen tilbake! Du er nå påmeldt igjen.");
      } else {
        setMessage("Takk for påmeldingen! Du vil snart motta vårt nyhetsbrev.");
      }
      
      setStatus("success");
      setEmail("");
      setFirstName("");
      setLastName("");
      setGender("");
      setSelectedInterests([]);
    } catch (error) {
      setStatus("error");
      setMessage("Noe gikk galt. Vennligst prøv igjen.");
    }
  };

  if (status === "success") {
    return (
      <div 
        className={`relative overflow-hidden rounded-2xl ${className}`}
        style={{ backgroundImage: `url(${newsletterBg})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
        data-testid="newsletter-success"
      >
        <div className="absolute inset-0 bg-black/70" />
        <div className="relative z-10 flex flex-col items-center justify-center text-center py-16 px-8">
          <div className="w-16 h-16 rounded-full bg-[#D4AF37]/20 flex items-center justify-center mb-6">
            <CheckCircle className="h-8 w-8 text-[#D4AF37]" />
          </div>
          <h3 className="text-2xl font-serif text-white mb-3">Velkommen!</h3>
          <p className="text-white/80 max-w-md">{message}</p>
        </div>
      </div>
    );
  }

  return (
    <div 
      className={`relative overflow-hidden rounded-2xl ${className}`}
      style={{ backgroundImage: `url(${newsletterBg})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
      data-testid="newsletter-enhanced-form"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-black/80 via-black/70 to-black/80" />
      
      <div className="relative z-10 py-12 md:py-16 px-6 md:px-12">
        <div className="text-center max-w-3xl mx-auto">
          {showIncentive && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 mb-6">
              <span className="text-[#D4AF37] text-sm font-medium tracking-wide">Få 10% rabatt på din første bestilling</span>
            </div>
          )}
          
          <div className="mb-2">
            <span className="text-[10px] uppercase tracking-[0.3em] text-[#D4AF37]/70">Vita Pura Nyhetsbrev</span>
          </div>
          
          <h2 className="text-2xl md:text-3xl lg:text-4xl font-serif text-white mb-4">
            Hold deg oppdatert på <span className="text-[#D4AF37]">helse & skjønnhet</span>
          </h2>
          
          <p className="text-white/60 text-sm md:text-base mb-8 max-w-xl mx-auto">
            Meld deg på for å motta tilpasset innhold, eksklusive tilbud og de siste nyhetene.
          </p>
          
          <form onSubmit={handleSubmit} className="max-w-lg mx-auto space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                type="text"
                placeholder="Fornavn"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="h-12 bg-white/10 border-white/20 text-white placeholder:text-white/40 rounded-lg focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
                data-testid="newsletter-firstname-input"
              />
              <Input
                type="text"
                placeholder="Etternavn"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="h-12 bg-white/10 border-white/20 text-white placeholder:text-white/40 rounded-lg focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
                data-testid="newsletter-lastname-input"
              />
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                type="email"
                placeholder="E-postadresse *"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-12 bg-white/10 border-white/20 text-white placeholder:text-white/40 rounded-lg focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
                data-testid="newsletter-email-input"
              />
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger 
                  className="h-12 bg-white/10 border-white/20 text-white rounded-lg focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 [&>span]:text-white/40 [&[data-state=open]>span]:text-white data-[state=open]:border-[#D4AF37]" 
                  data-testid="newsletter-gender-select"
                >
                  <SelectValue placeholder="Kjønn" />
                </SelectTrigger>
                <SelectContent className="bg-[#0C0C0C] border-white/20">
                  <SelectItem value="female" className="text-white focus:bg-white/10 focus:text-white">Kvinne</SelectItem>
                  <SelectItem value="male" className="text-white focus:bg-white/10 focus:text-white">Mann</SelectItem>
                  <SelectItem value="other" className="text-white focus:bg-white/10 focus:text-white">Annet</SelectItem>
                  <SelectItem value="prefer_not_to_say" className="text-white focus:bg-white/10 focus:text-white">Vil ikke oppgi</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowInterests(!showInterests)}
                className="flex items-center gap-2 text-white/60 hover:text-white/80 text-sm transition-colors mx-auto"
                data-testid="toggle-interests"
              >
                <span>Velg interesser (valgfritt)</span>
                {showInterests ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              
              {showInterests && (
                <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2 text-left" data-testid="interest-grid">
                  {INTEREST_OPTIONS.map(({ id, label }) => (
                    <div key={id} className="flex items-center gap-2">
                      <Checkbox
                        id={`interest-${id}`}
                        checked={selectedInterests.includes(id)}
                        onCheckedChange={() => toggleInterest(id)}
                        className="border-white/30 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
                        data-testid={`interest-${id}`}
                      />
                      <Label 
                        htmlFor={`interest-${id}`} 
                        className="text-white/70 text-sm cursor-pointer hover:text-white/90 transition-colors"
                      >
                        {label}
                      </Label>
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            <div className="flex items-start gap-3 text-left pt-2">
              <Checkbox
                id="consent"
                checked={consentGiven}
                onCheckedChange={(checked) => setConsentGiven(checked === true)}
                className="mt-0.5 border-white/30 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
                data-testid="newsletter-consent-checkbox"
              />
              <Label htmlFor="consent" className="text-white/50 text-xs leading-relaxed cursor-pointer">
                {CONSENT_TEXT}
              </Label>
            </div>
            
            <Button 
              type="submit" 
              disabled={status === "loading" || !consentGiven || !email}
              className="w-full h-12 bg-[#D4AF37] hover:bg-[#E5C76B] text-black font-semibold rounded-lg text-base disabled:opacity-50"
              data-testid="newsletter-submit-button"
            >
              {status === "loading" ? (
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
              ) : null}
              Meld meg på
            </Button>
            
            {status === "error" && (
              <p className="text-red-400 text-sm">{message}</p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
