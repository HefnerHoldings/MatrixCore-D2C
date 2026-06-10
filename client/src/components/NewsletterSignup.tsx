import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { Mail, CheckCircle, Loader2 } from "lucide-react";

interface NewsletterSignupProps {
  source?: string;
  showName?: boolean;
  compact?: boolean;
  className?: string;
}

export function NewsletterSignup({ 
  source = "website", 
  showName = false,
  compact = false,
  className = "" 
}: NewsletterSignupProps) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!email) return;
    
    setStatus("loading");
    
    try {
      const response = await apiRequest("POST", "/api/newsletter/subscribe", {
        email,
        name: name || undefined,
        source,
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
      setName("");
    } catch (error) {
      setStatus("error");
      setMessage("Noe gikk galt. Vennligst prøv igjen.");
    }
  };

  if (status === "success") {
    return (
      <div className={`flex items-center gap-3 p-4 bg-gold/10 rounded-lg border border-gold/30 ${className}`}>
        <CheckCircle className="h-5 w-5 text-gold flex-shrink-0" />
        <p className="text-cream">{message}</p>
      </div>
    );
  }

  if (compact) {
    return (
      <form onSubmit={handleSubmit} autoComplete="on" className={`flex gap-2 ${className}`} data-testid="newsletter-form-compact">
        <Input
          type="email"
          name="email"
          autoComplete="email"
          placeholder="Din e-postadresse"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
          data-testid="newsletter-email-input"
        />
        <Button 
          type="submit" 
          disabled={status === "loading"}
          className="bg-gold hover:bg-gold/90 text-charcoal font-semibold whitespace-nowrap"
          data-testid="newsletter-submit-button"
        >
          {status === "loading" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Meld på"
          )}
        </Button>
      </form>
    );
  }

  return (
    <div className={`space-y-4 ${className}`} data-testid="newsletter-form">
      <div className="flex items-center gap-2 text-gold">
        <Mail className="h-5 w-5" />
        <h3 className="font-semibold text-lg">Få eksklusive tips og tilbud</h3>
      </div>
      <p className="text-cream/80 text-sm">
        Meld deg på vårt nyhetsbrev for å motta tips om hudpleie, eksklusive tilbud og nyheter om Ditt Produkt.
      </p>
      
      <form onSubmit={handleSubmit} autoComplete="on" className="space-y-3">
        {showName && (
          <Input
            type="text"
            name="name"
            autoComplete="name"
            placeholder="Ditt navn (valgfritt)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
            data-testid="newsletter-name-input"
          />
        )}
        <Input
          type="email"
          name="email"
          autoComplete="email"
          placeholder="Din e-postadresse"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          className="bg-charcoal/50 border-gold/30 text-cream placeholder:text-gray-400"
          data-testid="newsletter-email-input"
        />
        <Button 
          type="submit" 
          disabled={status === "loading"}
          className="w-full bg-gold hover:bg-gold/90 text-charcoal font-semibold"
          data-testid="newsletter-submit-button"
        >
          {status === "loading" ? (
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
          ) : null}
          Meld meg på nyhetsbrevet
        </Button>
      </form>
      
      {status === "error" && (
        <p className="text-red-400 text-sm">{message}</p>
      )}
      
      <p className="text-cream/50 text-xs">
        Ved å melde deg på samtykker du til å motta nyhetsbrev fra Ditt Produkt. 
        Du kan når som helst melde deg av.
      </p>
    </div>
  );
}
