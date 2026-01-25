import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { CheckCircle, Loader2, Sun, Dumbbell, Apple, Sparkles, Moon, Brain, Scale, Heart, ArrowRight } from "lucide-react";
import newsletterBg from "@/assets/images/newsletter-bg.png";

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
      <div 
        className={`relative overflow-hidden rounded-2xl ${className}`}
        style={{ backgroundImage: `url(${newsletterBg})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
        data-testid="newsletter-success"
      >
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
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
    <>
      <div 
        className={`relative overflow-hidden rounded-2xl ${className}`}
        style={{ backgroundImage: `url(${newsletterBg})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
        data-testid="newsletter-enhanced-form"
      >
        <div className="absolute inset-0 bg-gradient-to-br from-black/80 via-black/70 to-black/80 backdrop-blur-[2px]" />
        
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
              Velg temaer du er interessert i for å motta tilpasset innhold, eksklusive tilbud og de siste nyhetene.
            </p>
            
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8" data-testid="interest-grid">
              {INTEREST_OPTIONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggleInterest(id)}
                  className={`group relative flex flex-col items-center gap-2 p-4 rounded-xl transition-all duration-300 ${
                    selectedInterests.includes(id)
                      ? "bg-[#D4AF37]/20 border-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.2)]"
                      : "bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20"
                  } border`}
                  data-testid={`interest-${id}`}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 ${
                    selectedInterests.includes(id)
                      ? "bg-[#D4AF37]/30 text-[#D4AF37]"
                      : "bg-white/10 text-white/60 group-hover:text-white/80"
                  }`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className={`text-xs md:text-sm font-medium text-center leading-tight transition-colors duration-300 ${
                    selectedInterests.includes(id) ? "text-[#D4AF37]" : "text-white/70 group-hover:text-white"
                  }`}>
                    {label}
                  </span>
                  {selectedInterests.includes(id) && (
                    <div className="absolute -top-1 -right-1 w-5 h-5 bg-[#D4AF37] rounded-full flex items-center justify-center">
                      <CheckCircle className="w-3 h-3 text-black" />
                    </div>
                  )}
                </button>
              ))}
            </div>
            
            <form onSubmit={handleInitialSubmit} className="max-w-md mx-auto space-y-4">
              <div className="relative">
                <Input
                  type="email"
                  placeholder="Din e-postadresse"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="h-14 pl-5 pr-14 bg-white/10 border-white/20 text-white placeholder:text-white/40 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-base"
                  data-testid="newsletter-email-input"
                />
                <Button 
                  type="submit" 
                  disabled={status === "loading" || !consentGiven || !email}
                  size="icon"
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-10 w-10 bg-[#D4AF37] hover:bg-[#E5C76B] text-black rounded-lg disabled:opacity-50"
                  data-testid="newsletter-submit-button"
                >
                  {status === "loading" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <ArrowRight className="h-5 w-5" />
                  )}
                </Button>
              </div>
              
              <div className="flex items-start gap-3 text-left">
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
            </form>
            
            {status === "error" && (
              <p className="text-red-400 text-sm mt-4">{message}</p>
            )}
          </div>
        </div>
      </div>

      <Dialog open={showDemographicsModal} onOpenChange={setShowDemographicsModal}>
        <DialogContent className="bg-[#0C0C0C] border-[#D4AF37]/30 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#D4AF37] font-serif text-xl">Vil du tilpasse innholdet?</DialogTitle>
            <DialogDescription className="text-white/60">
              Legg til litt informasjon om deg selv for å få mer relevant innhold. Dette er helt valgfritt.
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="firstName" className="text-white/70 text-sm">Fornavn</Label>
                <Input
                  id="firstName"
                  type="text"
                  placeholder="Fornavn"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="bg-white/5 border-white/20 text-white placeholder:text-white/40"
                  data-testid="newsletter-firstname-input"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lastName" className="text-white/70 text-sm">Etternavn</Label>
                <Input
                  id="lastName"
                  type="text"
                  placeholder="Etternavn"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="bg-white/5 border-white/20 text-white placeholder:text-white/40"
                  data-testid="newsletter-lastname-input"
                />
              </div>
            </div>
            
            <div className="space-y-1.5">
              <Label htmlFor="phone" className="text-white/70 text-sm">Telefon</Label>
              <Input
                id="phone"
                type="tel"
                placeholder="+47 xxx xx xxx"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="bg-white/5 border-white/20 text-white placeholder:text-white/40"
                data-testid="newsletter-phone-input"
              />
            </div>
            
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-white/70 text-sm">Kjønn</Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger className="bg-white/5 border-white/20 text-white" data-testid="newsletter-gender-select">
                    <SelectValue placeholder="Velg kjønn" />
                  </SelectTrigger>
                  <SelectContent className="bg-[#0C0C0C] border-white/20">
                    <SelectItem value="male" className="text-white">Mann</SelectItem>
                    <SelectItem value="female" className="text-white">Kvinne</SelectItem>
                    <SelectItem value="other" className="text-white">Annet</SelectItem>
                    <SelectItem value="prefer_not_to_say" className="text-white">Vil ikke oppgi</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-white/70 text-sm">Aldersgruppe</Label>
                <Select value={ageGroup} onValueChange={setAgeGroup}>
                  <SelectTrigger className="bg-white/5 border-white/20 text-white" data-testid="newsletter-age-select">
                    <SelectValue placeholder="Velg alder" />
                  </SelectTrigger>
                  <SelectContent className="bg-[#0C0C0C] border-white/20">
                    <SelectItem value="18-24" className="text-white">18-24</SelectItem>
                    <SelectItem value="25-34" className="text-white">25-34</SelectItem>
                    <SelectItem value="35-44" className="text-white">35-44</SelectItem>
                    <SelectItem value="45-54" className="text-white">45-54</SelectItem>
                    <SelectItem value="55-64" className="text-white">55-64</SelectItem>
                    <SelectItem value="65+" className="text-white">65+</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            <div className="flex gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleSkipDemographics}
                className="flex-1 border-white/20 text-white hover:bg-white/10"
                data-testid="newsletter-skip-button"
              >
                Hopp over
              </Button>
              <Button 
                type="submit"
                disabled={status === "loading"}
                className="flex-1 bg-[#D4AF37] hover:bg-[#E5C76B] text-black font-semibold"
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
