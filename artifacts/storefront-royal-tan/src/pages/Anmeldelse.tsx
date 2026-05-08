import { useEffect, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";

interface OrderProduct {
  productSlug: string;
  productName: string;
}

interface VerifyTokenResponse {
  valid: boolean;
  alreadySubmitted: boolean;
  customerName?: string | null;
  customerEmail?: string | null;
  orderId?: string | null;
  reviewId?: string | null;
  products?: OrderProduct[];
}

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
  const [products, setProducts] = useState<OrderProduct[]>([]);
  const [productSlug, setProductSlug] = useState<string>("");
  const [tokenLoading, setTokenLoading] = useState(true);

  // Task #1058 — Hent ordrelinjene koblet til token-en så vi vet om
  // anmelderen må velge hvilket produkt anmeldelsen gjelder. Server-
  // siden krever uansett `productSlug` ved POST når ordren har > 1
  // distinkt slug; vi gjør det også synlig i UI så bruker ikke får
  // 400 etter å ha trykket "Send".
  useEffect(() => {
    let cancelled = false;
    if (!token) { setTokenLoading(false); return; }
    (async () => {
      try {
        const res = await fetch(`/api/reviews/verify-token/${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const data = (await res.json()) as VerifyTokenResponse;
        if (cancelled) return;
        if (data.customerName && !name) setName(data.customerName);
        if (data.customerEmail && !email) setEmail(data.customerEmail);
        const list = Array.isArray(data.products) ? data.products : [];
        setProducts(list);
        // For én-produkts-ordrer lar vi server auto-utlede sluggen så
        // SDK-payloaden er minimal — vi sender kun productSlug når
        // brukeren faktisk har valgt mellom flere alternativer.
      } catch {
        // Stille fallback — formet vil fortsatt fungere for single-
        // produkt-ordrer (auto-utleding på server).
      } finally {
        if (!cancelled) setTokenLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const needsProductChoice = products.length > 1;
  const productChoiceMissing = needsProductChoice && !productSlug;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (productChoiceMissing) {
      setError("Velg hvilket produkt anmeldelsen gjelder.");
      return;
    }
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
        productSlug: productSlug || undefined,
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
        {needsProductChoice && (
          <div className="rt-form-row" data-testid="group-product-choice">
            <label>Hvilket produkt gjelder anmeldelsen?</label>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {products.map((p) => (
                <label key={p.productSlug} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="radio"
                    name="productSlug"
                    value={p.productSlug}
                    checked={productSlug === p.productSlug}
                    onChange={() => setProductSlug(p.productSlug)}
                    data-testid={`radio-product-${p.productSlug}`}
                    required
                  />
                  <span data-testid={`text-product-name-${p.productSlug}`}>{p.productName}</span>
                </label>
              ))}
            </div>
          </div>
        )}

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

        <button type="submit"
          disabled={busy || tokenLoading || body.length < 2 || !name || !email || productChoiceMissing}
          className="rt-button"
          data-testid="button-submit-review">
          {busy ? "Sender …" : "Send anmeldelse"}
        </button>
      </form>
    </section>
  );
}
