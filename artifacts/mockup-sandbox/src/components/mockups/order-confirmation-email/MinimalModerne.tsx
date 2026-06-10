export function MinimalModerne() {
  return (
    <div style={{ backgroundColor: "#F7F5F0", minHeight: "100vh", display: "flex", justifyContent: "center", padding: "40px 20px", fontFamily: "'Helvetica Neue', Helvetica, Arial, sans-serif" }}>
      <div style={{ maxWidth: 600, width: "100%", backgroundColor: "#FFFFFF", padding: "60px 40px", boxSizing: "border-box" }}>
        
        {/* Header */}
        <div style={{ textAlign: "center", marginBottom: 60 }}>
          <h1 style={{ margin: 0, fontSize: 18, letterSpacing: "0.2em", fontWeight: 400, color: "#1C1C1C", textTransform: "uppercase" }}>
            <span style={{ fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span> TAN
          </h1>
          <p style={{ color: "#999999", margin: "8px 0 0", fontSize: 9, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Ditt Selskap</p>
        </div>

        {/* Hero Image */}
        <div style={{ marginBottom: 40, width: "100%", height: 300, overflow: "hidden" }}>
          <img 
            src="/__mockup/images/email-hero-poolside.png" 
            alt="Ditt Produkt Lifestyle" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        </div>

        {/* Greeting & Intro */}
        <div style={{ marginBottom: 50, textAlign: "center" }}>
          <h2 style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: 28, color: "#1C1C1C", margin: "0 0 16px", fontWeight: 400 }}>
            Takk for din bestilling, Kristine.
          </h2>
          <p style={{ fontSize: 14, color: "#666666", lineHeight: 1.6, margin: "0 auto", maxWidth: 400 }}>
            Din bestilling er bekreftet og blir nå behandlet. Du vil snarlig motta en formell ordrebekreftelse på e-post.
          </p>
        </div>

        {/* Order Details - Receipt Style */}
        <div style={{ marginBottom: 60 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "1px solid #EAEAEA", paddingBottom: 16, marginBottom: 24 }}>
            <span style={{ fontSize: 12, color: "#999999", textTransform: "uppercase", letterSpacing: "0.1em" }}>Ordrenummer</span>
            <span style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: 16, color: "#1C1C1C" }}>RT-2026-04138</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 24, marginBottom: 32 }}>
            <div style={{ width: 80, height: 80, flexShrink: 0 }}>
              <img 
                src="/__mockup/images/rt-bottle-box.png" 
                alt="Ditt Produkt Product" 
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
            </div>
            <div style={{ flex: 1 }}>
              <h3 style={{ margin: "0 0 4px", fontSize: 15, color: "#1C1C1C", fontWeight: 500 }}>Ditt Produkt — 30 dagers forbruk</h3>
              <p style={{ margin: "0", fontSize: 13, color: "#666666" }}>Velkomstpakke</p>
            </div>
            <div style={{ textAlign: "right" }}>
              <span style={{ fontSize: 15, color: "#1C1C1C", fontWeight: 500 }}>kr 179,-</span>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
            <span style={{ fontSize: 14, color: "#666666" }}>Frakt</span>
            <span style={{ fontSize: 14, color: "#666666" }}>kr 49,-</span>
          </div>
          
          <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 16, borderTop: "1px solid #EAEAEA" }}>
            <span style={{ fontSize: 14, color: "#1C1C1C", fontWeight: 600 }}>Totalt</span>
            <span style={{ fontSize: 18, color: "#1C1C1C", fontWeight: 600 }}>kr 228,-</span>
          </div>
        </div>

        {/* Subscription & Delivery Info */}
        <div style={{ marginBottom: 60 }}>
          <h4 style={{ margin: "0 0 16px", fontSize: 11, color: "#999999", textTransform: "uppercase", letterSpacing: "0.1em" }}>Abonnementsdetaljer</h4>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "#1C1C1C", lineHeight: 1.6 }}>
            Etter velkomsttilbudet mottar du 3 måneders forbruk hver 3. måned for kr 299 per måned. (Totalt kr 897,- pluss frakt kr 49,- = kr 946,- per forsendelse).
          </p>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "#1C1C1C", lineHeight: 1.6 }}>
            <span style={{ color: "#D4AF37", fontWeight: 500 }}>Ingen bindingstid.</span> For å avbestille, kontakt kundeservice innen 14 dager fra fakturadato. Du har 14 dagers angrerett på din første forsendelse.
          </p>
          <p style={{ margin: "0", fontSize: 13, color: "#1C1C1C", lineHeight: 1.6 }}>
            Leveres direkte til din postkasse innen 1-2 uker.
          </p>
        </div>

        {/* Footer */}
        <div style={{ borderTop: "1px solid #EAEAEA", paddingTop: 40, textAlign: "center" }}>
          <p style={{ margin: "0 0 12px", fontSize: 12, color: "#666666" }}>Har du spørsmål?</p>
          <p style={{ margin: "0 0 24px", fontSize: 12, color: "#1C1C1C", fontWeight: 500 }}>
            support@vitapura.com | tlf 37 00 59 23<br />
            <span style={{ color: "#999999", fontWeight: 400 }}>Mandag-torsdag 09-15</span>
          </p>
          <p style={{ margin: 0, fontSize: 10, color: "#999999", letterSpacing: "0.05em" }}>
            © 2026 Ditt Produkt — Ditt Selskap AS
          </p>
        </div>

      </div>
    </div>
  );
}
