import { Star, Sun, Sparkles, ShieldCheck } from "lucide-react";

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
          <p style={{ color: "#777", margin: 0, fontSize: 9, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Vita Pura</p>
        </div>

        <div style={{ position: "relative", width: "100%", height: 220, overflow: "hidden" }}>
          <img 
            src="/__mockup/images/email-hero-poolside.png" 
            alt="Summer lifestyle" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, rgba(28,28,28,0.3) 0%, transparent 30%, transparent 60%, rgba(28,28,28,0.6) 100%)" }} />
        </div>

        <div style={{ background: "#FAF8F5", padding: "32px 40px 24px", position: "relative" }}>
          <div style={{ position: "absolute", top: -80, right: 20, width: 200, height: 280, zIndex: 10 }}>
            <img 
              src="/__mockup/images/rt-bottle-box.png" 
              alt="Royal Tan" 
              style={{ width: "100%", height: "100%", objectFit: "contain", filter: "drop-shadow(0 8px 20px rgba(0,0,0,0.25))" }}
            />
          </div>

          <h2 style={{ color: "#1C1C1C", margin: "0 0 6px", fontSize: 22, fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif" }}>
            Hei Kristine,
          </h2>
          <p style={{ color: "#666", lineHeight: 1.7, margin: "0 0 20px", fontSize: 14, maxWidth: "75%" }}>
            Nå som du har brukt Royal Tan en stund, vil vi gjerne høre hva du synes.
          </p>

          <div style={{ background: "#fff", borderRadius: 12, padding: "24px 28px", border: "1px solid #e8e4de", marginBottom: 20 }}>
            <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 14 }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} size={28} fill="#D4AF37" color="#D4AF37" strokeWidth={1} />
              ))}
            </div>
            <h3 style={{ color: "#1C1C1C", margin: "0 0 6px", fontSize: 18, fontWeight: 600, textAlign: "center", fontFamily: "'Playfair Display', Georgia, serif" }}>
              Hvordan var opplevelsen din?
            </h3>
            <p style={{ color: "#999", margin: "0 0 16px", fontSize: 13, textAlign: "center" }}>
              Din tilbakemelding hjelper andre kunder
            </p>
            <div style={{ textAlign: "center" }}>
              <a href="#" style={{
                display: "inline-block",
                background: "linear-gradient(135deg, #D4AF37, #E5C76B, #D4AF37)",
                color: "#1C1C1C",
                padding: "13px 36px",
                borderRadius: 50,
                textDecoration: "none",
                fontWeight: 700,
                fontSize: 14,
                letterSpacing: "0.03em",
                boxShadow: "0 4px 20px rgba(212,175,55,0.3)",
              }}>
                Skriv din anmeldelse
              </a>
            </div>
            <p style={{ color: "#aaa", margin: "14px 0 0", fontSize: 12, textAlign: "center" }}>
              Det tar kun 2 minutter
            </p>
          </div>

          <div style={{ background: "linear-gradient(135deg, #1C1C1C, #2a2a2a)", borderRadius: 12, padding: "20px 24px", display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 44, height: 44, borderRadius: "50%", background: "linear-gradient(135deg, #D4AF37, #E5C76B)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <span style={{ fontSize: 20 }}>🎁</span>
            </div>
            <div>
              <p style={{ color: "#D4AF37", margin: "0 0 2px", fontSize: 12, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" }}>
                Belønning
              </p>
              <p style={{ color: "#ccc", margin: 0, fontSize: 13, lineHeight: 1.5 }}>
                Del din ærlige erfaring og motta en rabattkode på <strong style={{ color: "#D4AF37" }}>100 kr</strong> — uansett om den er positiv eller negativ.
              </p>
            </div>
          </div>
        </div>

        <div style={{ background: "#1C1C1C", padding: "24px 40px 28px" }}>
          <div style={{ display: "flex", justifyContent: "center", gap: 32, marginBottom: 20 }}>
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

          <div style={{ borderTop: "1px solid #2a2a2a", paddingTop: 16, textAlign: "center" }}>
            <p style={{ color: "#555", fontSize: 11, margin: "0 0 8px" }}>
              Denne e-posten ble sendt fordi du har bestilt fra Royal Tan.
            </p>
            <div style={{ display: "flex", justifyContent: "center", gap: 16, marginBottom: 10 }}>
              <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Personvern</a>
              <span style={{ color: "#333" }}>·</span>
              <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Vilkår</a>
              <span style={{ color: "#333" }}>·</span>
              <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Avmeld</a>
            </div>
            <p style={{ color: "#444", fontSize: 10, margin: 0 }}>© 2026 Royal Tan™ — Vita Pura AS</p>
          </div>
        </div>
      </div>
    </div>
  );
}
