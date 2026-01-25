import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { Mail, CheckCircle, Loader2, Gift, Sun, Dumbbell, Apple, Sparkles, Moon, Brain, Scale, Heart } from "lucide-react";

const INTEREST_OPTIONS = [
  { id: "solbrun", label: "Solbrun hud", icon: Sun },
  { id: "hudpleie", label: "Hudpleie", icon: Sparkles },
  { id: "trening", label: "Trening", icon: Dumbbell },
  { id: "kosthold", label: "Kosthold", icon: Apple },
  { id: "har_hud_negler", label: "Hår, Hud & Negler", icon: Heart },
  { id: "slanking", label: "Slanking", icon: Scale },
  { id: "sovn", label: "Søvn", icon: Moon },
  { id: "mental_helse", label: "Mental helse", icon: Brain },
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
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [consentGiven, setConsentGiven] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [showDemographicsModal, setShowDemographicsModal] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [gender, setGender] = useState("");
  const [ageGroup, setAgeGroup] = useState("");
  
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
        phone: phone || undefined,
        gender: gender || undefined,
        ageGroup: ageGroup || undefined,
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
      setSelectedInterests([]);
      setShowDemographicsModal(false);
    } catch (error) {
      setStatus("error");
      setMessage("Noe gikk galt. Vennligst prøv igjen.");
    }
  };

  const handleInitialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !consentGiven) return;
    setShowDemographicsModal(true);
  };

  const handleSkipDemographics = () => {
    handleSubmit(new Event('submit') as unknown as React.FormEvent);
  };

  if (status === "success") {
    return (
      <div className={`flex items-center gap-3 p-4 bg-gold/10 rounded-lg border border-gold/30 ${className}`} data-testid="newsletter-success">
        <CheckCircle className="h-5 w-5 text-gold flex-shrink-0" />
        <p className="text-cream">{message}</p>
      </div>
    );
  }

  return (
    <>
      <div className={`space-y-4 ${className}`} data-testid="newsletter-enhanced-form">
        {showIncentive && (
          <div className="flex items-center gap-2 text-gold mb-4">
            <Gift className="h-5 w-5" />
            <span className="font-semibold">Få 10% rabatt på din første bestilling!</span>
          </div>
        )}
        
        <div className="flex items-center gap-2 text-gold">
          <Mail className="h-5 w-5" />
          <h3 className="font-semibold text-lg">Meld deg på nyhetsbrevet</h3>
        </div>
        
        <p className="text-cream/80 text-sm">
          Velg temaer du er interessert i for å få tilpasset innhold fra oss.
        </p>
        
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" data-testid="interest-grid">
          {INTEREST_OPTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => toggleInterest(id)}
              className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border transition-all text-sm ${
                selectedInterests.includes(id)
                  ? "bg-gold/20 border-gold text-gold"
                  : "bg-charcoal/30 border-gold/20 text-cream/70 hover:border-gold/50"
              }`}
              data-testid={`interest-${id}`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-center leading-tight">{label}</span>
            </button>
          ))}
        </div>
        
        <form onSubmit={handleInitialSubmit} className="space-y-3">
          <Input
            type="email"
            placeholder="Din e-postadresse"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
            data-testid="newsletter-email-input"
          />
          
          <div className="flex items-start gap-2">
            <Checkbox
              id="consent"
              checked={consentGiven}
              onCheckedChange={(checked) => setConsentGiven(checked === true)}
              className="mt-1 border-gold/50 data-[state=checked]:bg-gold data-[state=checked]:border-gold"
              data-testid="newsletter-consent-checkbox"
            />
            <Label htmlFor="consent" className="text-cream/70 text-xs leading-relaxed cursor-pointer">
              {CONSENT_TEXT}
            </Label>
          </div>
          
          <Button 
            type="submit" 
            disabled={status === "loading" || !consentGiven || !email}
            className="w-full bg-gold hover:bg-gold/90 text-charcoal font-semibold"
            data-testid="newsletter-submit-button"
          >
            {status === "loading" ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            Meld meg på
          </Button>
        </form>
        
        {status === "error" && (
          <p className="text-red-400 text-sm">{message}</p>
        )}
      </div>

      <Dialog open={showDemographicsModal} onOpenChange={setShowDemographicsModal}>
        <DialogContent className="bg-charcoal border-gold/30 text-cream max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gold">Vil du tilpasse innholdet?</DialogTitle>
            <DialogDescription className="text-cream/70">
              Legg til litt informasjon om deg selv for å få mer relevant innhold. Dette er helt valgfritt.
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="firstName" className="text-cream/80 text-sm">Fornavn</Label>
                <Input
                  id="firstName"
                  type="text"
                  placeholder="Fornavn"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
                  data-testid="newsletter-firstname-input"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lastName" className="text-cream/80 text-sm">Etternavn</Label>
                <Input
                  id="lastName"
                  type="text"
                  placeholder="Etternavn"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
                  data-testid="newsletter-lastname-input"
                />
              </div>
            </div>
            
            <div className="space-y-1.5">
              <Label htmlFor="phone" className="text-cream/80 text-sm">Telefon</Label>
              <Input
                id="phone"
                type="tel"
                placeholder="+47 xxx xx xxx"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
                data-testid="newsletter-phone-input"
              />
            </div>
            
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-cream/80 text-sm">Kjønn</Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger className="bg-charcoal/50 border-gold/30 text-cream" data-testid="newsletter-gender-select">
                    <SelectValue placeholder="Velg kjønn" />
                  </SelectTrigger>
                  <SelectContent className="bg-charcoal border-gold/30">
                    <SelectItem value="male" className="text-cream">Mann</SelectItem>
                    <SelectItem value="female" className="text-cream">Kvinne</SelectItem>
                    <SelectItem value="other" className="text-cream">Annet</SelectItem>
                    <SelectItem value="prefer_not_to_say" className="text-cream">Vil ikke oppgi</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-cream/80 text-sm">Aldersgruppe</Label>
                <Select value={ageGroup} onValueChange={setAgeGroup}>
                  <SelectTrigger className="bg-charcoal/50 border-gold/30 text-cream" data-testid="newsletter-age-select">
                    <SelectValue placeholder="Velg alder" />
                  </SelectTrigger>
                  <SelectContent className="bg-charcoal border-gold/30">
                    <SelectItem value="18-24" className="text-cream">18-24</SelectItem>
                    <SelectItem value="25-34" className="text-cream">25-34</SelectItem>
                    <SelectItem value="35-44" className="text-cream">35-44</SelectItem>
                    <SelectItem value="45-54" className="text-cream">45-54</SelectItem>
                    <SelectItem value="55-64" className="text-cream">55-64</SelectItem>
                    <SelectItem value="65+" className="text-cream">65+</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            <div className="flex gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleSkipDemographics}
                className="flex-1 border-gold/30 text-cream hover:bg-gold/10"
                data-testid="newsletter-skip-button"
              >
                Hopp over
              </Button>
              <Button 
                type="submit"
                disabled={status === "loading"}
                className="flex-1 bg-gold hover:bg-gold/90 text-charcoal font-semibold"
                data-testid="newsletter-save-button"
              >
                {status === "loading" ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : null}
                Lagre
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
