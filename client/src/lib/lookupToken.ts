// Henter et signert engangs-token for /api/order/lookup. Token må være med
// for å få ut PII (telefonoppslag) når brukeren ikke er innlogget.
// Cacher tokenet i minne til det er nær utløp; ber om nytt ved første lookup
// etter utløp.

let cached: { token: string; expiresAt: number } | null = null;
let inflight: Promise<string | null> | null = null;

async function fetchToken(): Promise<string | null> {
  try {
    const res = await fetch("/api/order/lookup-token", {
      method: "POST",
      credentials: "include",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { token?: string; expiresAt?: number };
    if (!data?.token || !data?.expiresAt) return null;
    cached = { token: data.token, expiresAt: data.expiresAt };
    return data.token;
  } catch {
    return null;
  }
}

export async function getLookupToken(): Promise<string | null> {
  const now = Date.now();
  if (cached && cached.expiresAt - now > 5_000) {
    const t = cached.token;
    // engangs-bruk: invalider lokal cache så vi ikke prøver å gjenbruke
    cached = null;
    return t;
  }
  if (inflight) return inflight;
  inflight = fetchToken().finally(() => {
    inflight = null;
  });
  const t = await inflight;
  if (t) {
    // engangs: ikke gjenbruk; tøm cache for neste gang
    cached = null;
  }
  return t;
}
