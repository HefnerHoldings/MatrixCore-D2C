import { Star } from "lucide-react";

export function ReviewEmail() {
  return (
    <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center p-6 font-sans">
      <div style={{ maxWidth: 600, width: "100%", margin: "0 auto", background: "#1a1a2e", color: "#e0e0e0", padding: 32, borderRadius: 12 }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <h1 style={{ color: "#D4AF37", margin: 0, fontSize: 28, fontFamily: "'Playfair Display', serif" }}>Royal Tan™</h1>
          <p style={{ color: "#999", margin: "8px 0", fontSize: 14 }}>Gylden hud fra innsiden</p>
        </div>

        <div style={{ background: "#2a2a3e", padding: 24, borderRadius: 8, marginBottom: 16 }}>
          <h2 style={{ color: "#fff", margin: "0 0 12px", fontSize: 20 }}>Hei Kristine!</h2>
          <p style={{ color: "#ccc", lineHeight: 1.6, margin: "0 0 12px" }}>
            Vi håper du er fornøyd med Royal Tan! Nå som du har brukt produktet en stund, vil vi gjerne høre hva du synes.
          </p>
          <p style={{ color: "#ccc", lineHeight: 1.6, margin: 0 }}>
            Din tilbakemelding hjelper andre kunder med å ta riktig valg — og som takk sender vi deg en{" "}
            <strong style={{ color: "#D4AF37" }}>rabattkode på 100 kr</strong> etter at anmeldelsen er godkjent.
          </p>
        </div>

        <div style={{ textAlign: "center", margin: "24px 0" }}>
          <div style={{ display: "flex", justifyContent: "center", gap: 4, marginBottom: 16 }}>
            {[1, 2, 3, 4, 5].map((s) => (
              <Star key={s} size={28} className="text-[#D4AF37] fill-[#D4AF37]" />
            ))}
          </div>
          <a
            href="#"
            style={{
              display: "inline-block",
              background: "#D4AF37",
              color: "#1a1a2e",
              padding: "14px 32px",
              borderRadius: 8,
              textDecoration: "none",
              fontWeight: "bold",
              fontSize: 16,
            }}
          >
            Skriv din anmeldelse
          </a>
        </div>

        <div style={{ background: "#2a2a3e", padding: 16, borderRadius: 8, borderLeft: "4px solid #D4AF37", marginBottom: 16 }}>
          <p style={{ color: "#ccc", margin: 0, fontSize: 14 }}>
            Det tar kun 2 minutter — og skjemaet er forhåndsutfylt med dine opplysninger.
          </p>
        </div>

        <div style={{ textAlign: "center", marginTop: 24 }}>
          <p style={{ color: "#666", fontSize: 12 }}>Royal Tan — Betakaroten for en naturlig, gylden glød</p>
          <p style={{ color: "#555", fontSize: 11, marginTop: 8 }}>
            Denne e-posten ble sendt fordi du har bestilt fra Royal Tan.
          </p>
        </div>
      </div>
    </div>
  );
}
