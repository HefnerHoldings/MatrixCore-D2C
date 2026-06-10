import { Star } from "lucide-react";

export function ReviewEmail() {
  return (
    <div className="min-h-screen bg-[#f0ebe3] flex items-center justify-center p-4 font-sans">
      <div style={{ maxWidth: 600, width: "100%", fontFamily: "'Helvetica Neue', Arial, sans-serif", overflow: "hidden", borderRadius: 16, boxShadow: "0 20px 60px rgba(0,0,0,0.15)" }}>
        
        <div style={{ background: "#1C1C1C", padding: "28px 40px 20px", textAlign: "center" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 6 }}>
            <div style={{ width: 40, height: 1, background: "linear-gradient(to right, transparent, #D4AF37)" }} />
            <h1 style={{ margin: 0, fontSize: 22, letterSpacing: "0.15em", fontWeight: 400 }}>
              <span style={{ color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span>{" "}
              <span style={{ color: "#fff", fontFamily: "'Playfair Display', Georgia, serif" }}>TAN</span>
            </h1>
            <div style={{ width: 40, height: 1, background: "linear-gradient(to left, transparent, #D4AF37)" }} />
          </div>
          <p style={{ color: "#777", margin: 0, fontSize: 9, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Ditt Selskap</p>
        </div>

        <div style={{ position: "relative", width: "100%", height: 200, overflow: "hidden" }}>
          <img 
            src="/__mockup/images/email-hero-poolside.png" 
            alt="Summer lifestyle" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, rgba(28,28,28,0.3) 0%, transparent 30%, transparent 50%, rgba(250,248,245,1) 100%)" }} />
        </div>

        <div style={{ background: "#FAF8F5", padding: "0 40px 28px", position: "relative" }}>
          <h2 style={{ color: "#1C1C1C", margin: "0 0 8px", fontSize: 24, fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif" }}>
            Hei Kristine!
          </h2>
          <p style={{ color: "#666", lineHeight: 1.7, margin: "0 0 24px", fontSize: 14 }}>
            Du har nå brukt Ditt Produkt en stund, og vi er nysgjerrige — hvordan går det med gløden? Din ærlige tilbakemelding betyr utrolig mye for oss, uansett om den er positiv eller negativ.
          </p>

          <div style={{ background: "#fff", borderRadius: 12, padding: "28px", border: "1px solid #e8e4de", marginBottom: 20 }}>
            <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 12 }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} size={32} fill="#D4AF37" color="#D4AF37" strokeWidth={1} />
              ))}
            </div>
            <h3 style={{ color: "#1C1C1C", margin: "0 0 6px", fontSize: 20, fontWeight: 600, textAlign: "center", fontFamily: "'Playfair Display', Georgia, serif" }}>
              Hvordan liker du Ditt Produkt?
            </h3>
            <p style={{ color: "#999", margin: "0 0 20px", fontSize: 13, textAlign: "center" }}>
              Det tar bare 2-3 minutter
            </p>
            <div style={{ textAlign: "center" }}>
              <a href="#" style={{
                display: "inline-block",
                background: "#1C1C1C",
                color: "#D4AF37",
                padding: "14px 44px",
                borderRadius: 50,
                textDecoration: "none",
                fontWeight: 700,
                fontSize: 15,
                letterSpacing: "0.03em",
              }}>
                Del din opplevelse
              </a>
            </div>
          </div>

          <div style={{ background: "linear-gradient(135deg, #1C1C1C, #2a2a2a)", borderRadius: 12, padding: "24px 28px", marginBottom: 0 }}>
            <p style={{ color: "#D4AF37", margin: "0 0 16px", fontSize: 13, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "center" }}>
              🎁 Vår takk til deg
            </p>
            
            <div style={{ display: "flex", gap: 12 }}>
              <div style={{ flex: 1, background: "rgba(212,175,55,0.08)", borderRadius: 10, padding: "16px 14px", textAlign: "center", border: "1px solid rgba(212,175,55,0.15)" }}>
                <p style={{ color: "#D4AF37", margin: "0 0 4px", fontSize: 20, fontWeight: 700, fontFamily: "'Playfair Display', Georgia, serif" }}>100 kr</p>
                <p style={{ color: "#999", margin: 0, fontSize: 10, lineHeight: 1.4, textTransform: "uppercase", letterSpacing: "0.05em" }}>Tekst + bilder</p>
              </div>
              <div style={{ flex: 1, background: "rgba(212,175,55,0.08)", borderRadius: 10, padding: "16px 14px", textAlign: "center", border: "1px solid rgba(212,175,55,0.15)" }}>
                <p style={{ color: "#D4AF37", margin: "0 0 4px", fontSize: 20, fontWeight: 700, fontFamily: "'Playfair Display', Georgia, serif" }}>500 kr</p>
                <p style={{ color: "#999", margin: 0, fontSize: 10, lineHeight: 1.4, textTransform: "uppercase", letterSpacing: "0.05em" }}>Videoanmeldelse</p>
              </div>
              <div style={{ flex: 1, background: "rgba(212,175,55,0.08)", borderRadius: 10, padding: "16px 14px", textAlign: "center", border: "1px solid rgba(212,175,55,0.15)" }}>
                <p style={{ color: "#D4AF37", margin: "0 0 4px", fontSize: 20, fontWeight: 700, fontFamily: "'Playfair Display', Georgia, serif" }}>5 000 kr</p>
                <p style={{ color: "#999", margin: 0, fontSize: 10, lineHeight: 1.4, textTransform: "uppercase", letterSpacing: "0.05em" }}>Intervju*</p>
              </div>
            </div>

            <p style={{ color: "#666", margin: "14px 0 0", fontSize: 11, textAlign: "center", lineHeight: 1.5 }}>
              *Eller 1 års gratis forbruk av valgfritt Ditt Selskap / Virena-produkt
            </p>
          </div>
        </div>

        <div style={{ background: "#1C1C1C", padding: "20px 40px 24px" }}>
          <div style={{ display: "flex", justifyContent: "center", gap: 32, marginBottom: 16 }}>
            {[
              { icon: "☀️", label: "Naturlig glød" },
              { icon: "✨", label: "21 virkestoffer" },
              { icon: "🛡️", label: "14 dagers angrerett" },
            ].map((item, i) => (
              <div key={i} style={{ textAlign: "center" }}>
                <span style={{ fontSize: 16, display: "block", marginBottom: 4 }}>{item.icon}</span>
                <p style={{ color: "#666", margin: 0, fontSize: 9, textTransform: "uppercase", letterSpacing: "0.1em" }}>{item.label}</p>
              </div>
            ))}
          </div>

          <div style={{ borderTop: "1px solid #2a2a2a", paddingTop: 14, textAlign: "center" }}>
            <p style={{ color: "#555", fontSize: 11, margin: "0 0 8px" }}>
              Denne e-posten ble sendt fordi du er kunde hos Ditt Produkt.
            </p>
            <div style={{ display: "flex", justifyContent: "center", gap: 16, marginBottom: 10 }}>
              <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Personvern</a>
              <span style={{ color: "#333" }}>·</span>
              <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Vilkår</a>
              <span style={{ color: "#333" }}>·</span>
              <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Avmeld</a>
            </div>
            <p style={{ color: "#444", fontSize: 10, margin: 0 }}>© 2026 Ditt Produkt™ — Ditt Selskap AS</p>
          </div>
        </div>
      </div>
    </div>
  );
}
