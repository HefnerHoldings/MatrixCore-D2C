export function PremiumKvittering() {
  return (
    <div className="min-h-screen bg-[#f0ebe3] flex items-center justify-center p-4 font-sans">
      <div style={{ maxWidth: 600, width: "100%", fontFamily: "'Helvetica Neue', Arial, sans-serif", overflow: "hidden", borderRadius: 8, boxShadow: "0 20px 60px rgba(0,0,0,0.15)", background: "#fff" }}>
        
        {/* Dark Header / Hero Area */}
        <div style={{ background: "#1C1C1C", color: "#fff", position: "relative" }}>
          
          <div style={{ padding: "32px 40px 24px", textAlign: "center", position: "relative", zIndex: 2 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 8 }}>
              <div style={{ width: 40, height: 1, background: "linear-gradient(to right, transparent, #D4AF37)" }} />
              <h1 style={{ margin: 0, fontSize: 22, letterSpacing: "0.15em", fontWeight: 400 }}>
                <span style={{ color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span>{" "}
                <span style={{ color: "#fff", fontFamily: "'Playfair Display', Georgia, serif" }}>TAN</span>
              </h1>
              <div style={{ width: 40, height: 1, background: "linear-gradient(to left, transparent, #D4AF37)" }} />
            </div>
            <p style={{ color: "#777", margin: 0, fontSize: 9, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Ditt Selskap</p>
          </div>

          <div style={{ position: "relative", width: "100%", height: 180, overflow: "hidden" }}>
            <img 
              src="/__mockup/images/email-hero-poolside.png" 
              alt="Summer lifestyle" 
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", opacity: 0.6 }}
            />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, rgba(28,28,28,1) 0%, transparent 40%, rgba(28,28,28,0.9) 100%)" }} />
            
            <div style={{ position: "absolute", bottom: 20, left: 40, right: 40, textAlign: "center" }}>
              <h2 style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: 28, margin: "0 0 8px", fontWeight: 400, color: "#fff" }}>
                Takk for din bestilling
              </h2>
              <p style={{ margin: 0, color: "#D4AF37", fontSize: 13, letterSpacing: "0.05em", textTransform: "uppercase" }}>
                Ordre <span style={{ color: "#fff" }}>#RT-2026-04138</span>
              </p>
            </div>
          </div>
        </div>

        {/* Clean White Receipt Section */}
        <div style={{ padding: "40px", background: "#fff" }}>
          
          <p style={{ fontSize: 16, margin: "0 0 16px", color: "#1C1C1C", lineHeight: 1.5 }}>
            Kjære Kristine,<br/><br/>
            Vi har mottatt din bestilling, og pakken din vil snart bli gjort klar. Du vil snarlig motta en ordrebekreftelse på e-post.
          </p>

          {/* Visual Timeline */}
          <div style={{ margin: "40px 0", borderTop: "1px solid #f0ebe3", paddingTop: 30, paddingBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", position: "relative" }}>
              <div style={{ position: "absolute", top: 12, left: 20, right: 20, height: 1, background: "#f0ebe3", zIndex: 0 }} />
              <div style={{ position: "absolute", top: 12, left: 20, width: "30%", height: 1, background: "#D4AF37", zIndex: 0 }} />
              
              {[
                { label: "Bestilt", active: true },
                { label: "Behandles", active: false },
                { label: "Sendes", active: false },
                { label: "Levert", active: false }
              ].map((step, i) => (
                <div key={i} style={{ textAlign: "center", position: "relative", zIndex: 1, width: 60 }}>
                  <div style={{ 
                    width: 24, height: 24, borderRadius: 12, margin: "0 auto 8px", 
                    background: step.active ? "#D4AF37" : "#fff",
                    border: step.active ? "2px solid #fff" : "2px solid #f0ebe3",
                    boxShadow: step.active ? "0 0 0 1px #D4AF37" : "none"
                  }} />
                  <p style={{ margin: 0, fontSize: 10, color: step.active ? "#1C1C1C" : "#999", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: step.active ? 600 : 400 }}>
                    {step.label}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Order Summary */}
          <div style={{ background: "#FAF8F5", borderRadius: 8, padding: "24px", marginBottom: 30, border: "1px solid #f0ebe3" }}>
            <h3 style={{ margin: "0 0 20px", fontSize: 14, textTransform: "uppercase", letterSpacing: "0.1em", color: "#1C1C1C", borderBottom: "1px solid #e8e4de", paddingBottom: 12 }}>
              Ordresammendrag
            </h3>
            
            <div style={{ display: "flex", gap: 20, marginBottom: 20 }}>
              <div style={{ width: 60, height: 80, background: "#fff", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid #f0ebe3" }}>
                <img src="/__mockup/images/rt-bottle-box.png" alt="Ditt Produkt" style={{ width: "80%", height: "auto" }} />
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 600, color: "#1C1C1C", fontFamily: "'Playfair Display', Georgia, serif" }}>
                  Ditt Produkt — 30 dagers forbruk
                </p>
                <p style={{ margin: "0 0 8px", fontSize: 13, color: "#666" }}>Velkomstpakke</p>
                <p style={{ margin: 0, fontSize: 14, color: "#1C1C1C" }}>kr 179,-</p>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12, fontSize: 13, color: "#666" }}>
              <span>Frakt</span>
              <span>kr 49,-</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #e8e4de", paddingTop: 12, marginTop: 4, fontSize: 16, fontWeight: 600, color: "#1C1C1C" }}>
              <span>Totalt</span>
              <span style={{ color: "#C9A432" }}>kr 228,-</span>
            </div>
          </div>

          {/* Subscription Info */}
          <div style={{ marginBottom: 30 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 13, textTransform: "uppercase", letterSpacing: "0.05em", color: "#1C1C1C", fontWeight: 600 }}>
              Ditt abonnement
            </h3>
            <div style={{ fontSize: 13, color: "#666", lineHeight: 1.6 }}>
              <p style={{ margin: "0 0 8px" }}>
                Etter velkomsttilbudet vil du motta 3 måneders forbruk hver 3. måned for kr 299/mnd. 
                Totalt kr 897 + frakt 49 kr = kr 946 per forsendelse.
              </p>
              <p style={{ margin: "0 0 8px" }}>
                <strong style={{ color: "#1C1C1C" }}>Levering:</strong> Rett i postkassen innen 1-2 uker.
              </p>
              <p style={{ margin: 0 }}>
                <strong style={{ color: "#1C1C1C" }}>Ingen bindingstid.</strong> Ønsker du å avslutte? 
                Kontakt kundeservice innen 14 dager etter fakturadato. Du har også 14 dagers angrerett på første forsendelse.
              </p>
            </div>
          </div>

          {/* Customer Service */}
          <div style={{ background: "#1C1C1C", color: "#fff", borderRadius: 8, padding: "24px", textAlign: "center" }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 16, fontFamily: "'Playfair Display', Georgia, serif", fontWeight: 400, color: "#D4AF37" }}>
              Trenger du hjelp?
            </h3>
            <p style={{ margin: "0 0 16px", fontSize: 13, color: "#aaa" }}>
              Vårt kundesenter er åpent Mandag - Torsdag: 09:00 - 15:00
            </p>
            <div style={{ fontSize: 13 }}>
              <a href="mailto:support@vitapura.com" style={{ color: "#fff", textDecoration: "none", display: "inline-block", marginRight: "12px" }}>
                support@vitapura.com
              </a>
              <span style={{ color: "#555", marginRight: "12px" }}>|</span>
              <span style={{ color: "#fff" }}>
                Tlf: 37 00 59 23
              </span>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div style={{ background: "#FAF8F5", padding: "24px 40px", textAlign: "center", borderTop: "1px solid #e8e4de" }}>
          <p style={{ color: "#999", fontSize: 11, margin: "0 0 8px", lineHeight: 1.5 }}>
            Denne e-posten ble sendt til deg i forbindelse med din bestilling hos Ditt Produkt.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 16, marginBottom: 12 }}>
            <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Kjøpsbetingelser</a>
            <span style={{ color: "#dcdcdc" }}>·</span>
            <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Personvern</a>
            <span style={{ color: "#dcdcdc" }}>·</span>
            <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Angrerett</a>
          </div>
          <p style={{ color: "#999", fontSize: 10, margin: 0, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            © 2026 Ditt Produkt — Ditt Selskap AS
          </p>
        </div>

      </div>
    </div>
  );
}