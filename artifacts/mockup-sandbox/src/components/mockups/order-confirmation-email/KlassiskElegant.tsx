export function KlassiskElegant() {
  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#f0ebe3", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", fontFamily: "'Helvetica Neue', Helvetica, Arial, sans-serif" }}>
      <div style={{ maxWidth: 600, width: "100%", backgroundColor: "#ffffff", borderRadius: "12px", overflow: "hidden", boxShadow: "0 10px 40px rgba(0,0,0,0.08)" }}>
        
        {/* Header */}
        <div style={{ backgroundColor: "#1C1C1C", padding: "32px 40px 24px", textAlign: "center" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "12px", marginBottom: "8px" }}>
            <div style={{ width: "40px", height: "1px", background: "linear-gradient(to right, transparent, #D4AF37)" }} />
            <h1 style={{ margin: 0, fontSize: "24px", letterSpacing: "0.15em", fontWeight: 400 }}>
              <span style={{ color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span>{" "}
              <span style={{ color: "#fff", fontFamily: "'Playfair Display', Georgia, serif" }}>TAN</span>
            </h1>
            <div style={{ width: "40px", height: "1px", background: "linear-gradient(to left, transparent, #D4AF37)" }} />
          </div>
          <p style={{ color: "#777", margin: 0, fontSize: "10px", letterSpacing: "0.3em", textTransform: "uppercase" }}>by Ditt Selskap</p>
        </div>

        {/* Hero Image */}
        <div style={{ width: "100%", height: "200px", overflow: "hidden" }}>
          <img 
            src="/__mockup/images/email-hero-poolside.png" 
            alt="Ditt Produkt Lifestyle" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        </div>

        <div style={{ padding: "40px", backgroundColor: "#ffffff" }}>
          <h2 style={{ color: "#1C1C1C", margin: "0 0 16px", fontSize: "28px", fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif", textAlign: "center" }}>
            Takk for din bestilling, Kristine!
          </h2>
          <p style={{ color: "#666", lineHeight: 1.6, margin: "0 0 32px", fontSize: "15px", textAlign: "center" }}>
            Vi har mottatt din bestilling, og den er nå under behandling. Du vil snarlig motta en ordrebekreftelse på e-post.
          </p>

          <div style={{ borderTop: "1px solid #E5C76B", borderBottom: "1px solid #E5C76B", padding: "24px 0", marginBottom: "32px" }}>
            <h3 style={{ margin: "0 0 16px", fontSize: "14px", textTransform: "uppercase", letterSpacing: "0.1em", color: "#1C1C1C", fontWeight: 600 }}>Ordresammendrag</h3>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", fontSize: "13px", color: "#666" }}>
              <span>Ordrenummer:</span>
              <span style={{ color: "#1C1C1C", fontWeight: 500 }}>RT-2026-04138</span>
            </div>
            
            <div style={{ display: "flex", gap: "16px", marginTop: "24px", alignItems: "center" }}>
              <div style={{ width: "80px", height: "80px", backgroundColor: "#f9f9f9", borderRadius: "8px", padding: "8px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <img src="/__mockup/images/rt-bottle-box.png" alt="Ditt Produkt" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
              </div>
              <div style={{ flex: 1 }}>
                <h4 style={{ margin: "0 0 4px", fontSize: "15px", color: "#1C1C1C", fontFamily: "'Playfair Display', Georgia, serif", fontWeight: 600 }}>Ditt Produkt — 30 dagers forbruk</h4>
                <p style={{ margin: "0 0 8px", fontSize: "13px", color: "#666" }}>Velkomstpakke</p>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "13px", color: "#666" }}>kr 179,- + frakt 49 kr</span>
                  <span style={{ fontSize: "16px", color: "#1C1C1C", fontWeight: 600 }}>Totalt kr 228,-</span>
                </div>
              </div>
            </div>
          </div>

          <div style={{ marginBottom: "32px" }}>
            <h3 style={{ margin: "0 0 12px", fontSize: "14px", textTransform: "uppercase", letterSpacing: "0.1em", color: "#1C1C1C", fontWeight: 600 }}>Leveringsinformasjon</h3>
            <p style={{ margin: "0", fontSize: "14px", color: "#666", lineHeight: 1.6 }}>
              Din velkomstpakke leveres rett i postkassen din innen 1-2 uker.
            </p>
          </div>

          <div style={{ backgroundColor: "#FAF8F5", padding: "24px", borderRadius: "8px", border: "1px solid #f0ebe3", marginBottom: "40px" }}>
            <h3 style={{ margin: "0 0 12px", fontSize: "14px", textTransform: "uppercase", letterSpacing: "0.1em", color: "#1C1C1C", fontWeight: 600 }}>Ditt Abonnement</h3>
            <p style={{ margin: "0 0 16px", fontSize: "14px", color: "#666", lineHeight: 1.6 }}>
              Etter velkomsttilbudet mottar du 3 måneders forbruk hver 3. måned for kr 299/mnd (kr 897 + frakt 49 = kr 946 per forsendelse).
            </p>
            <ul style={{ margin: 0, padding: "0 0 0 16px", fontSize: "13px", color: "#666", lineHeight: 1.6 }}>
              <li style={{ marginBottom: "8px" }}>Helt uten bindingstid</li>
              <li>14 dagers angrerett på første forsendelse</li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div style={{ backgroundColor: "#1C1C1C", padding: "32px 40px", color: "#999", fontSize: "12px", lineHeight: 1.6, textAlign: "center" }}>
          <p style={{ margin: "0 0 16px" }}>
            For å si opp abonnementet, vennligst kontakt kundeservice innen 14 dager fra fakturadato.
          </p>
          
          <div style={{ borderTop: "1px solid #333", paddingTop: "16px", marginBottom: "16px" }}>
            <h4 style={{ color: "#D4AF37", margin: "0 0 8px", fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.1em" }}>Kundeservice</h4>
            <p style={{ margin: "0 0 4px", color: "#ccc" }}>E-post: support@vitapura.com</p>
            <p style={{ margin: "0 0 4px", color: "#ccc" }}>Tlf: 37 00 59 23</p>
            <p style={{ margin: 0 }}>Åpningstider: Man-Tor 09-15</p>
          </div>
          
          <p style={{ margin: "24px 0 0", fontSize: "10px", color: "#555" }}>
            © 2026 Ditt Produkt — Ditt Selskap AS
          </p>
        </div>

      </div>
    </div>
  );
}
