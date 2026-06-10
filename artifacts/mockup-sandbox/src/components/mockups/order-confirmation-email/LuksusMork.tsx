import React from 'react';

export function LuksusMork() {
  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#0a0a0a", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px", fontFamily: "'Helvetica Neue', Arial, sans-serif" }}>
      <div style={{ maxWidth: 600, width: "100%", backgroundColor: "#1C1C1C", overflow: "hidden", borderRadius: 16, boxShadow: "0 20px 60px rgba(0,0,0,0.5)", border: "1px solid #333" }}>
        
        {/* Header */}
        <div style={{ padding: "32px 40px 24px", textAlign: "center", borderBottom: "1px solid rgba(212,175,55,0.15)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 8 }}>
            <div style={{ width: 40, height: 1, background: "linear-gradient(to right, transparent, #D4AF37)" }} />
            <h1 style={{ margin: 0, fontSize: 24, letterSpacing: "0.15em", fontWeight: 400 }}>
              <span style={{ color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span>{" "}
              <span style={{ color: "#fff", fontFamily: "'Playfair Display', Georgia, serif" }}>TAN</span>
            </h1>
            <div style={{ width: 40, height: 1, background: "linear-gradient(to left, transparent, #D4AF37)" }} />
          </div>
          <p style={{ color: "#999", margin: 0, fontSize: 10, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Ditt Selskap</p>
        </div>

        {/* Hero Image */}
        <div style={{ position: "relative", width: "100%", height: 240, overflow: "hidden" }}>
          <img 
            src="/__mockup/images/email-hero-poolside.png" 
            alt="Ditt Produkt Lifestyle" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, rgba(28,28,28,0.4) 0%, transparent 30%, rgba(28,28,28,0.8) 80%, #1C1C1C 100%)" }} />
        </div>

        {/* Main Content */}
        <div style={{ padding: "0 40px 32px", position: "relative", zIndex: 10 }}>
          <h2 style={{ color: "#D4AF37", margin: "0 0 16px", fontSize: 28, fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif", textAlign: "center" }}>
            Takk for din bestilling, Kristine
          </h2>
          <p style={{ color: "#bbb", lineHeight: 1.6, margin: "0 0 32px", fontSize: 15, textAlign: "center" }}>
            Vi har mottatt din bestilling og gjør den klar for sending. Du vil snarlig motta en ordrebekreftelse på e-post.
          </p>

          {/* Order Details Card */}
          <div style={{ background: "rgba(255,255,255,0.02)", borderRadius: 12, padding: "32px", border: "1px solid rgba(212,175,55,0.2)", marginBottom: 32 }}>
            <div style={{ textAlign: "center", marginBottom: 24 }}>
              <p style={{ color: "#777", margin: "0 0 4px", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em" }}>Ordrenummer</p>
              <p style={{ color: "#fff", margin: 0, fontSize: 16, fontFamily: "monospace", letterSpacing: "0.05em" }}>RT-2026-04138</p>
            </div>

            <div style={{ height: 1, background: "linear-gradient(to right, transparent, rgba(212,175,55,0.3), transparent)", marginBottom: 24 }} />

            <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 24 }}>
              <div style={{ width: 80, height: 80, background: "#111", borderRadius: 8, padding: 8, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid #333" }}>
                <img src="/__mockup/images/rt-bottle-box.png" alt="Ditt Produkt Product" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{ color: "#fff", margin: "0 0 4px", fontSize: 15, fontWeight: 500 }}>Ditt Produkt — 30 dagers forbruk</h3>
                <p style={{ color: "#D4AF37", margin: "0 0 8px", fontSize: 13 }}>Velkomstpakke</p>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: "#999", fontSize: 13 }}>Pris</span>
                  <span style={{ color: "#fff", fontSize: 14 }}>kr 179,-</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
                  <span style={{ color: "#999", fontSize: 13 }}>Frakt</span>
                  <span style={{ color: "#fff", fontSize: 14 }}>kr 49,-</span>
                </div>
              </div>
            </div>

            <div style={{ height: 1, background: "rgba(255,255,255,0.05)", marginBottom: 16 }} />

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ color: "#fff", fontSize: 16, fontWeight: 500 }}>Totalt</span>
              <span style={{ color: "#D4AF37", fontSize: 20, fontWeight: 600, fontFamily: "'Playfair Display', Georgia, serif" }}>kr 228,-</span>
            </div>
          </div>

          {/* Info Blocks */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ padding: "20px", borderLeft: "2px solid #D4AF37", background: "rgba(212,175,55,0.03)" }}>
              <h4 style={{ color: "#fff", margin: "0 0 8px", fontSize: 14, fontWeight: 500, letterSpacing: "0.05em" }}>ABONNEMENT</h4>
              <p style={{ color: "#999", margin: 0, fontSize: 13, lineHeight: 1.6 }}>
                Etter velkomsttilbudet mottar du 3 måneders forbruk hver 3. måned for kr 299/mnd (kr 897 + frakt 49 = kr 946 per forsendelse). 
                <span style={{ color: "#D4AF37" }}> Helt uten bindingstid.</span>
              </p>
            </div>
            
            <div style={{ padding: "20px", borderLeft: "2px solid #555", background: "rgba(255,255,255,0.02)" }}>
              <h4 style={{ color: "#fff", margin: "0 0 8px", fontSize: 14, fontWeight: 500, letterSpacing: "0.05em" }}>LEVERING</h4>
              <p style={{ color: "#999", margin: 0, fontSize: 13, lineHeight: 1.6 }}>
                Pakken leveres direkte i din postkasse innen 1-2 uker.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ background: "#111", padding: "32px 40px", textAlign: "center", borderTop: "1px solid #222" }}>
          <p style={{ color: "#D4AF37", fontSize: 14, margin: "0 0 16px", fontFamily: "'Playfair Display', Georgia, serif" }}>
            Kundeservice
          </p>
          <p style={{ color: "#888", fontSize: 13, margin: "0 0 24px", lineHeight: 1.6 }}>
            For å avbryte abonnementet, kontakt kundeservice innen 14 dager etter fakturadato.<br/>
            Du har 14 dagers angrerett på første forsendelse.<br/><br/>
            E-post: support@vitapura.com<br/>
            Tlf: 37 00 59 23 (Man-Tor 09-15)
          </p>
          
          <div style={{ height: 1, background: "#222", margin: "0 auto 24px", width: "50%" }} />
          
          <p style={{ color: "#444", fontSize: 11, margin: 0 }}>© 2026 Ditt Produkt — Ditt Selskap AS</p>
        </div>
      </div>
    </div>
  );
}
