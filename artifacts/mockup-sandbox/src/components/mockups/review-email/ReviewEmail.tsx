import { Star, Sun, Sparkles } from "lucide-react";

export function ReviewEmail() {
  return (
    <div className="min-h-screen bg-[#e8e6e1] flex items-center justify-center p-4 font-sans">
      <div style={{ maxWidth: 600, width: "100%", fontFamily: "'Helvetica Neue', Arial, sans-serif" }}>
        
        <div style={{ background: "#1C1C1C", borderRadius: "16px 16px 0 0", padding: "40px 40px 0" }}>
          <div style={{ textAlign: "center", marginBottom: 32 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 8 }}>
              <div style={{ width: 40, height: 1, background: "linear-gradient(to right, transparent, #D4AF37)" }} />
              <h1 style={{ margin: 0, fontSize: 24, letterSpacing: "0.15em", fontWeight: 400 }}>
                <span style={{ color: "#D4AF37", fontFamily: "'Playfair Display', Georgia, serif" }}>ROYAL</span>{" "}
                <span style={{ color: "#fff", fontFamily: "'Playfair Display', Georgia, serif" }}>TAN</span>
              </h1>
              <div style={{ width: 40, height: 1, background: "linear-gradient(to left, transparent, #D4AF37)" }} />
            </div>
            <p style={{ color: "#888", margin: 0, fontSize: 10, letterSpacing: "0.3em", textTransform: "uppercase" }}>by Vita Pura</p>
          </div>

          <div style={{ background: "linear-gradient(135deg, #D4AF37 0%, #E5C76B 50%, #D4AF37 100%)", borderRadius: 12, padding: "28px 32px", marginBottom: 28, textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center", gap: 4, marginBottom: 12 }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} size={22} fill="#1C1C1C" color="#1C1C1C" strokeWidth={1.5} />
              ))}
            </div>
            <h2 style={{ color: "#1C1C1C", margin: "0 0 6px", fontSize: 22, fontWeight: 700, fontFamily: "'Playfair Display', Georgia, serif" }}>
              Hvordan var opplevelsen din?
            </h2>
            <p style={{ color: "#1C1C1C", margin: 0, fontSize: 13, opacity: 0.7 }}>Vi setter stor pris på din tilbakemelding</p>
          </div>

          <div style={{ padding: "0 8px 28px" }}>
            <h3 style={{ color: "#fff", margin: "0 0 12px", fontSize: 18, fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif" }}>
              Hei Kristine,
            </h3>
            <p style={{ color: "#a8a8a8", lineHeight: 1.7, margin: "0 0 16px", fontSize: 14 }}>
              Nå som du har brukt Royal Tan en stund, vil vi gjerne høre hva du synes. Din ærlige tilbakemelding hjelper oss med å bli bedre — og gir andre kunder trygghet i sitt valg.
            </p>
            
            <div style={{ borderLeft: "2px solid #D4AF37", paddingLeft: 16, margin: "20px 0" }}>
              <p style={{ color: "#D4AF37", margin: "0 0 4px", fontSize: 13, fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase" }}>
                Belønning
              </p>
              <p style={{ color: "#ccc", margin: 0, fontSize: 14, lineHeight: 1.6 }}>
                Som takk sender vi deg en rabattkode på <strong style={{ color: "#D4AF37" }}>100 kr</strong> etter at anmeldelsen er godkjent.
              </p>
            </div>
          </div>
        </div>

        <div style={{ background: "#151515", padding: "28px 40px", textAlign: "center" }}>
          <a href="#" style={{
            display: "inline-block",
            background: "linear-gradient(to right, #D4AF37, #E5C76B, #D4AF37)",
            color: "#1C1C1C",
            padding: "14px 40px",
            borderRadius: 50,
            textDecoration: "none",
            fontWeight: 700,
            fontSize: 15,
            letterSpacing: "0.05em",
            boxShadow: "0 4px 24px rgba(212,175,55,0.35)",
          }}>
            Skriv din anmeldelse
          </a>
          <p style={{ color: "#666", margin: "16px 0 0", fontSize: 12 }}>
            Det tar kun 2 minutter — skjemaet er forhåndsutfylt
          </p>
        </div>

        <div style={{ background: "#1C1C1C", borderRadius: "0 0 16px 16px", padding: "24px 40px 32px" }}>
          <div style={{ borderTop: "1px solid #2a2a2a", paddingTop: 24 }}>
            <div style={{ display: "flex", justifyContent: "center", gap: 24, marginBottom: 16 }}>
              <div style={{ textAlign: "center" }}>
                <Sun size={18} color="#D4AF37" style={{ marginBottom: 4 }} />
                <p style={{ color: "#666", margin: 0, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em" }}>Naturlig glød</p>
              </div>
              <div style={{ textAlign: "center" }}>
                <Sparkles size={18} color="#D4AF37" style={{ marginBottom: 4 }} />
                <p style={{ color: "#666", margin: 0, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em" }}>21 virkestoffer</p>
              </div>
            </div>

            <div style={{ textAlign: "center" }}>
              <p style={{ color: "#555", fontSize: 11, margin: "0 0 4px" }}>
                Denne e-posten ble sendt fordi du har bestilt fra Royal Tan.
              </p>
              <div style={{ display: "flex", justifyContent: "center", gap: 16, marginTop: 12 }}>
                <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Personvern</a>
                <span style={{ color: "#333" }}>·</span>
                <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Vilkår</a>
                <span style={{ color: "#333" }}>·</span>
                <a href="#" style={{ color: "#666", fontSize: 11, textDecoration: "none" }}>Avmeld</a>
              </div>
              <p style={{ color: "#444", fontSize: 10, margin: "12px 0 0" }}>© 2026 Royal Tan™ — Vita Pura AS</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
