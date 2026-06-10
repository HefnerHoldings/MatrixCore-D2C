import React from "react";

export function VarmPersonlig() {
  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#F7F5F0", padding: "40px 20px", display: "flex", justifyContent: "center", fontFamily: "'Helvetica Neue', Arial, sans-serif" }}>
      <div style={{ maxWidth: 600, width: "100%", backgroundColor: "#FFFFFF", borderRadius: 12, overflow: "hidden", boxShadow: "0 10px 40px rgba(0,0,0,0.05)" }}>
        
        {/* Header */}
        <div style={{ backgroundColor: "#FAF8F5", padding: "30px 40px 20px", textAlign: "center", borderBottom: "1px solid #EAE5D9" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 8 }}>
            <div style={{ width: 40, height: 1, background: "linear-gradient(to right, transparent, #D4AF37)" }} />
            <h1 style={{ margin: 0, fontSize: 22, letterSpacing: "0.15em", fontWeight: 400 }}>
              <span style={{ color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span>{" "}
              <span style={{ color: "#1C1C1C", fontFamily: "'Playfair Display', Georgia, serif" }}>TAN</span>
            </h1>
            <div style={{ width: 40, height: 1, background: "linear-gradient(to left, transparent, #D4AF37)" }} />
          </div>
          <p style={{ color: "#777", margin: 0, fontSize: 9, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Ditt Selskap</p>
        </div>

        {/* Hero Image */}
        <div style={{ position: "relative", width: "100%", height: 240, overflow: "hidden" }}>
          <img 
            src="/__mockup/images/email-hero-poolside.png" 
            alt="Warm lifestyle" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, transparent 60%, rgba(255,255,255,1) 100%)" }} />
        </div>

        {/* Main Content */}
        <div style={{ padding: "0 40px 40px", backgroundColor: "#FFFFFF" }}>
          <h2 style={{ color: "#1C1C1C", margin: "0 0 16px", fontSize: 28, fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif", textAlign: "center" }}>
            Tusen takk, Kristine
          </h2>
          
          <p style={{ color: "#4A4A4A", fontSize: 15, lineHeight: 1.8, margin: "0 0 24px", textAlign: "center" }}>
            Vi setter utrolig stor pris på at du har valgt Ditt Produkt. Din bestilling er nå registrert hos oss, og vi gleder oss til å sende din velkomstpakke. Du vil snarlig motta en formell ordrebekreftelse på e-post.
          </p>

          <div style={{ borderTop: "1px solid #F0EBE1", borderBottom: "1px solid #F0EBE1", padding: "24px 0", margin: "32px 0" }}>
            <p style={{ color: "#D4AF37", fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", margin: "0 0 16px", textAlign: "center" }}>
              Din bestilling (RT-2026-04138)
            </p>
            
            <div style={{ display: "flex", alignItems: "center", gap: 20, backgroundColor: "#FAF8F5", padding: "20px", borderRadius: 8 }}>
              <img src="/__mockup/images/rt-bottle-box.png" alt="Ditt Produkt Produkt" style={{ width: 60, height: "auto", objectFit: "contain" }} />
              <div style={{ flex: 1 }}>
                <p style={{ margin: "0 0 4px", fontSize: 15, color: "#1C1C1C", fontWeight: 500 }}>Ditt Produkt velkomstpakke</p>
                <p style={{ margin: "0 0 8px", fontSize: 13, color: "#666" }}>30 dagers forbruk</p>
                <p style={{ margin: 0, fontSize: 14, color: "#1C1C1C" }}>kr 179,- <span style={{ color: "#888", fontSize: 12 }}>+ frakt 49 kr</span></p>
              </div>
              <div style={{ textAlign: "right" }}>
                <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "#1C1C1C" }}>kr 228,-</p>
                <p style={{ margin: "4px 0 0", fontSize: 11, color: "#888" }}>Totalt</p>
              </div>
            </div>
            
            <p style={{ color: "#666", fontSize: 13, lineHeight: 1.6, margin: "16px 0 0", textAlign: "center", fontStyle: "italic" }}>
              Forventet levert i din postkasse innen 1-2 uker.
            </p>
          </div>

          <div style={{ backgroundColor: "#FDFBF7", padding: "24px", borderRadius: 8, margin: "0 0 32px" }}>
            <h3 style={{ color: "#1C1C1C", fontSize: 16, margin: "0 0 12px", fontFamily: "'Playfair Display', Georgia, serif", fontWeight: 500 }}>
              Ditt abonnement
            </h3>
            <p style={{ color: "#555", fontSize: 14, lineHeight: 1.7, margin: "0 0 12px" }}>
              Som avtalt mottar du neste forsendelse (3 måneders forbruk) etter velkomstpakken, for kr 299,- per måned. Dette faktureres hver tredje måned (kr 897,- + frakt kr 49,- = kr 946,- per levering).
            </p>
            <p style={{ color: "#555", fontSize: 14, lineHeight: 1.7, margin: 0 }}>
              Du har <strong>ingen bindingstid</strong>, og 14 dagers angrerett på første forsendelse. Ønsker du å gjøre endringer eller avslutte, gir du oss bare beskjed innen 14 dager fra fakturadato.
            </p>
          </div>

          <div style={{ textAlign: "center" }}>
            <p style={{ color: "#1C1C1C", fontSize: 15, margin: "0 0 24px", fontFamily: "'Playfair Display', Georgia, serif", fontStyle: "italic" }}>
              Med varm hilsen,<br />Teamet i Ditt Selskap
            </p>
          </div>
        </div>

        {/* Footer */}
        <div style={{ backgroundColor: "#1C1C1C", padding: "32px 40px", textAlign: "center", color: "#999" }}>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>Vi er her for deg</p>
          <p style={{ margin: "0 0 8px", fontSize: 12, lineHeight: 1.6 }}>
            Har du spørsmål? Kontakt vår kundeservice på<br />
            <a href="mailto:support@vitapura.com" style={{ color: "#fff", textDecoration: "none" }}>support@vitapura.com</a> eller ring oss på <a href="tel:37005923" style={{ color: "#fff", textDecoration: "none" }}>37 00 59 23</a>.
          </p>
          <p style={{ margin: "0 0 24px", fontSize: 11 }}>
            Åpningstider: Mandag - Torsdag 09:00 - 15:00
          </p>
          
          <div style={{ borderTop: "1px solid #333", paddingTop: 20 }}>
            <p style={{ margin: "0", fontSize: 10 }}>
              © 2026 Ditt Selskap AS. Alle rettigheter reservert.
            </p>
          </div>
        </div>

      </div>
    </div>
  );
}
