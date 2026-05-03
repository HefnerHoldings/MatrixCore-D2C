//
// Flyt:
//   1) Hent prefill-payload via signert token i URL-en.
//   2) Vis kort sammendrag ("Vi har lagt X i kurven").
//   3) Marker tokenet som brukt og legg produktet i sessionStorage-kurven.
//   4) Redirect til /kasse — kunden ser handlekurven og fullfører selv.
//
// Hvis tokenet er ugyldig / utgått / brukt: vis informativ feilmelding
// med lenke tilbake til vanlig produktside.

import { useEffect, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { addProductToCart } from "../lib/cart";

interface PrefillPayload {
  ok: true;
  predictionId: string;
  product: {
    id: string;
    slug: string;
    name: string;
    priceMinor: number;
    currency: string;
    imageUrl: string | null;
  };
  quantity: number;
  predictedRunoutAt: string;
  expiresAt: string;
}

interface FetchError {
  status: number;
  code: string;
}

function fmt(minor: number, currency = "NOK"): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

async function consumeToken(token: string): Promise<PrefillPayload> {
  // Atomisk consume: server-en setter used_at i samme spørring som den
  // returnerer payload. Det er KUN denne ruten som tør å legge produkt
  // i kurv — to samtidige klikk kan ikke begge "vinne".
  const res = await fetch(
    `/api/storefront/v1/replenishment/prefill/${encodeURIComponent(token)}/used`,
    { method: "POST" },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const err: FetchError = { status: res.status, code: body.error ?? "unknown" };
    throw err;
  }
  return (await res.json()) as PrefillPayload;
}

function ErrorState({ code }: { code: string }) {
  const text =
    code === "expired"
      ? "Lenken har gått ut. Du kan gjerne handle som vanlig."
      : code === "already_used"
        ? "Lenken er allerede brukt — handlekurven er klar til kassen."
        : code === "skipped"
          ? "Denne påminnelsen er kansellert."
          : "Vi finner ikke denne lenken. Den kan ha utløpt eller blitt brukt.";
  return (
    <div data-testid="forhandsfyll-error" style={{ padding: 24, border: "1px solid #eee" }}>
      <h2 style={{ marginTop: 0 }}>Forhåndsutfyllingen kunne ikke fullføres</h2>
      <p data-testid="text-error-message">{text}</p>
      <p>
        <Link href="/" data-testid="link-back-to-shop">
          Til butikken
        </Link>
      </p>
    </div>
  );
}

export default function Forhandsfyll() {
  const [, params] = useRoute<{ token: string }>("/forhandsfyll/:token");
  const [, setLocation] = useLocation();
  const [data, setData] = useState<PrefillPayload | null>(null);
  const [err, setErr] = useState<FetchError | null>(null);

  const token = params?.token ?? "";

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    consumeToken(token)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        addProductToCart({
          productId: d.product.id,
          sku: d.product.slug,
          name: d.product.name,
          unitPriceMinor: d.product.priceMinor,
          qty: Math.max(1, d.quantity),
        });
        // Liten forsinkelse så brukeren rekker å se "Lagt i kurv"-bekreftelsen.
        const t = setTimeout(() => {
          if (!cancelled) setLocation("/kasse");
        }, 1200);
        return () => clearTimeout(t);
      })
      .catch((e: FetchError) => !cancelled && setErr(e));
    return () => {
      cancelled = true;
    };
  }, [token, setLocation]);

  if (err) return <ErrorState code={err.code} />;
  if (!data) {
    return (
      <div data-testid="forhandsfyll-loading" style={{ padding: 24 }}>
        Henter ditt forhåndsutfylte tilbud …
      </div>
    );
  }

  return (
    <div data-testid="forhandsfyll-success" style={{ padding: 24, border: "1px solid #eee" }}>
      <h2 style={{ marginTop: 0 }}>Tomt snart? Vi har gjort jobben for deg.</h2>
      <p data-testid="text-product-name">
        Lagt i kurven: <strong>{data.product.name}</strong> × {data.quantity}
      </p>
      <p data-testid="text-product-price">{fmt(data.product.priceMinor, data.product.currency)}</p>
      <p>Du sendes nå til kassen …</p>
      <p>
        <Link href="/kasse" data-testid="link-go-to-checkout">
          Gå til kassen nå
        </Link>
      </p>
    </div>
  );
}
