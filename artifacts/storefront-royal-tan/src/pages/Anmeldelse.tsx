import { useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";

export default function Anmeldelse() {
  const [, params] = useRoute<{ token: string }>("/anmeldelse/:token");
  const token = params?.token;
  const [rating, setRating] = useState(5);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await sdk.submitReview({
        customerName: name,
        customerEmail: email,
        rating,
        title: title || null,
        body,
        orderToken: token ?? null,
      });
      setDone(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section data-testid="page-anmeldelse-done">
        <h1>Tusen takk!</h1>
        <p>Anmeldelsen din er sendt og blir publisert etter en kort gjennomgang.</p>
        <Link href="/" className="rt-button rt-button-secondary">Tilbake til forsiden</Link>
      </section>
    );
  }

  return (
    <section data-testid="page-anmeldelse">
      <h1>Skriv en anmeldelse</h1>
      <p className="rt-muted">Hjelp andre med ærlige tilbakemeldinger om Royal Tan.</p>

      <form onSubmit={submit} className="rt-card">
        <div className="rt-form-row">
          <label>Vurdering</label>
          <div style={{ display: "flex", gap: 8 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                type="button"
                key={n}
                onClick={() => setRating(n)}
                className="rt-button"
                style={{
                  background: n <= rating ? "var(--rt-bronze)" : "transparent",
                  color: n <= rating ? "white" : "var(--rt-bronze-dark)",
                  border: "1px solid var(--rt-bronze-dark)",
                  width: 44,
                  padding: "8px 0",
                }}
                data-testid={`button-rating-${n}`}
                aria-label={`${n} av 5 stjerner`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="rt-form-row">
          <label htmlFor="name">Navn</label>
          <input id="name" required className="rt-input" value={name} onChange={(e) => setName(e.target.value)}
            data-testid="input-name" />
        </div>
        <div className="rt-form-row">
          <label htmlFor="email">E-post</label>
          <input id="email" type="email" required className="rt-input" value={email} onChange={(e) => setEmail(e.target.value)}
            data-testid="input-email" />
        </div>
        <div className="rt-form-row">
          <label htmlFor="title">Overskrift (valgfritt)</label>
          <input id="title" className="rt-input" value={title} onChange={(e) => setTitle(e.target.value)}
            data-testid="input-title" />
        </div>
        <div className="rt-form-row">
          <label htmlFor="body">Anmeldelse</label>
          <textarea id="body" required className="rt-textarea" rows={5} value={body} onChange={(e) => setBody(e.target.value)}
            data-testid="textarea-body" />
        </div>

        {error && <div className="rt-error" data-testid="text-anmeldelse-error">{error}</div>}

        <button type="submit" disabled={busy || body.length < 2 || !name || !email} className="rt-button"
          data-testid="button-submit-review">
          {busy ? "Sender …" : "Send anmeldelse"}
        </button>
      </form>
    </section>
  );
}
