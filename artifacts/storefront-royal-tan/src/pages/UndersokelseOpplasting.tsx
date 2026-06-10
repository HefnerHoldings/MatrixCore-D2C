// Tilbake-komme-flyt: opplastings-side for åpne survey-tilbud.
//
// Token-låst — ingen sesjon. Kunden kommer hit fra epost-link etter å ha
// svart på en undersøkelse hvor en action-node tilbød UGC eller intervju.

import { useEffect, useState } from "react";
import { useRoute } from "wouter";

const baseUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MATRIXCORE_BASE_URL ?? "";

interface OfferInfo {
  id: string;
  offerType: "image" | "video" | "interview";
  rewardOre: number;
  status: string;
  expiresAt: string;
  surveyTitle: string;
}

async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export default function UndersokelseOpplasting(): JSX.Element {
  const [, params] = useRoute("/undersokelse/opplasting/:token");
  const token = params?.token ?? "";
  const [offer, setOffer] = useState<OfferInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // UGC state
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);

  // Interview state
  const [channel, setChannel] = useState<"phone" | "video" | "inperson">("phone");
  const [availability, setAvailability] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`${baseUrl}/api/storefront/v1/survey-offer/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        return j as { offer: OfferInfo };
      })
      .then((d) => { if (!cancelled) setOffer(d.offer); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token]);

  async function submitUgc() {
    if (!file || !offer) return;
    if (!consent) { setError("Du må bekrefte samtykket først"); return; }
    setSubmitting(true);
    setError(null);
    try {
      const r1 = await fetch(`${baseUrl}/api/storefront/v1/survey-offer/${encodeURIComponent(token)}/upload-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const j1 = await r1.json();
      if (!r1.ok) throw new Error(j1.error ?? `HTTP ${r1.status}`);
      const uploadUrl = j1.uploadUrl as string;
      // Task #2230 — `requiredHeaders` (typisk `x-goog-meta-source`) er
      // bundet til signaturen og MÅ med i PUT — ellers svarer GCS 403.
      const requiredHeaders = (j1.requiredHeaders ?? {}) as Record<string, string>;

      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          ...requiredHeaders,
        },
        body: file,
      });
      if (!putRes.ok) throw new Error(`Opplasting feilet (HTTP ${putRes.status})`);

      let imageDataUrl: string | undefined;
      if (offer.offerType === "image") {
        try { imageDataUrl = await readFileAsDataUrl(file); } catch { /* ignorer */ }
      }

      const r2 = await fetch(`${baseUrl}/api/storefront/v1/survey-offer/${encodeURIComponent(token)}/submit-ugc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uploadUrl,
          kind: offer.offerType,
          mimeType: file.type || undefined,
          fileSizeBytes: file.size,
          consentText: consent,
          imageDataUrl,
        }),
      });
      const j2 = await r2.json();
      if (!r2.ok) throw new Error(j2.error ?? `HTTP ${r2.status}`);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitInterview() {
    if (!offer) return;
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch(`${baseUrl}/api/storefront/v1/survey-offer/${encodeURIComponent(token)}/submit-interview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredChannel: channel,
          availability: availability || undefined,
          notes: notes || undefined,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="rt-card" data-testid="text-status-loading">Laster …</div>;
  if (error && !offer) return <div className="rt-card" data-testid="text-status-error">Feil: {error}</div>;
  if (!offer) return <div className="rt-card" data-testid="text-status-error">Tilbudet finnes ikke</div>;
  if (done) {
    return (
      <div className="rt-card" data-testid="text-status-done">
        <h1>Takk!</h1>
        <p>Innsendingen din er mottatt. Du hører fra oss innen 7 dager.</p>
      </div>
    );
  }

  const rewardLabel = offer.rewardOre > 0 ? `gavekort ${Math.round(offer.rewardOre / 100)} kr` : "";

  return (
    <div className="rt-card" data-testid="page-survey-opplasting">
      <h1>{offer.surveyTitle}</h1>
      <p data-testid="text-offer-type">
        Tilbud: <strong>{offer.offerType === "image" ? "Bildeopplasting" : offer.offerType === "video" ? "Videoopplasting" : "Intervju"}</strong>
        {rewardLabel ? ` — ${rewardLabel}` : ""}
      </p>
      <p style={{ fontSize: "0.85rem", color: "#666" }}>
        Gyldig til {new Date(offer.expiresAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}
      </p>

      {error && <p style={{ color: "crimson" }} data-testid="text-error">{error}</p>}

      {(offer.offerType === "image" || offer.offerType === "video") && (
        <div style={{ marginTop: 16 }}>
          <label htmlFor="file-input" style={{ display: "block", marginBottom: 8 }}>Velg fil</label>
          <input
            id="file-input"
            data-testid="input-file"
            type="file"
            accept={offer.offerType === "image" ? "image/*" : "video/*"}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <label style={{ display: "block", marginTop: 16 }}>
            <input
              type="checkbox"
              data-testid="checkbox-consent"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />{" "}
            Jeg samtykker til at Ditt Produkt kan bruke denne {offer.offerType === "image" ? "bildet" : "videoen"} i markedsføring og at gavekortet kun utstedes etter godkjenning.
          </label>
          <button
            type="button"
            data-testid="button-submit-ugc"
            onClick={submitUgc}
            disabled={!file || !consent || submitting}
            className="rt-button"
            style={{ marginTop: 16 }}
          >
            {submitting ? "Sender …" : "Send inn"}
          </button>
        </div>
      )}

      {offer.offerType === "interview" && (
        <div style={{ marginTop: 16 }}>
          <label style={{ display: "block", marginBottom: 8 }}>Foretrukket kanal</label>
          <select
            data-testid="select-channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as "phone" | "video" | "inperson")}
          >
            <option value="phone">Telefon</option>
            <option value="video">Video-samtale</option>
            <option value="inperson">Personlig møte</option>
          </select>
          <label style={{ display: "block", marginTop: 16 }}>Når passer det best?</label>
          <input
            type="text"
            data-testid="input-availability"
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
            placeholder="F.eks. ettermiddager mandag–onsdag"
            style={{ width: "100%" }}
          />
          <label style={{ display: "block", marginTop: 16 }}>Notat (valgfritt)</label>
          <textarea
            data-testid="textarea-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            style={{ width: "100%" }}
          />
          <button
            type="button"
            data-testid="button-submit-interview"
            onClick={submitInterview}
            disabled={submitting}
            className="rt-button"
            style={{ marginTop: 16 }}
          >
            {submitting ? "Sender …" : "Meld interesse"}
          </button>
        </div>
      )}
    </div>
  );
}
