// Task #2003 (RR-1) — Selvbetjent retur-skjema for shared storefront-template.
// Speiler royal-tan-flyten: 4 lookup-modi, multi-match-velger, photo
// obligatorisk for reklamasjon, idempotency-key.

import { useEffect, useMemo, useState } from "react";
import { sdk } from "../lib/sdk";
import type {
  Article,
  ProductListResponse,
  ReturnLookupResponse,
  ReturnReasonCode,
  ReturnRequestType,
} from "@matrixcore/storefront-sdk";

type VariantOption = ProductListResponse["products"][number];

type Step = "intro" | "lookup" | "candidates" | "form" | "done";
type LookupMode = "orderRef" | "emailDate" | "phoneDate" | "nameZip";

const REASON_OPTIONS: Array<{ code: ReturnReasonCode; label: string }> = [
  { code: "not_as_described", label: "Varen var ikke som beskrevet" },
  { code: "damaged",          label: "Varen kom skadet" },
  { code: "wrong_item",       label: "Jeg fikk feil vare" },
  { code: "changed_mind",     label: "Jeg ombestemte meg" },
  { code: "quality",          label: "Kvaliteten holdt ikke mål" },
  { code: "too_late",         label: "Varen kom for sent" },
  { code: "other",            label: "Annet" },
];

const TYPE_OPTIONS: Array<{ code: ReturnRequestType; label: string }> = [
  { code: "angrerett",   label: "Angrerett (uåpnet, innen 14 dager)" },
  { code: "reklamasjon", label: "Reklamasjon (feil/skade)" },
  { code: "bytt",        label: "Bytte" },
  { code: "annet",       label: "Annet" },
];

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `rr-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function AngrerettRetur() {
  const [article, setArticle] = useState<Article | null>(null);
  const [step, setStep] = useState<Step>("intro");
  const [mode, setMode] = useState<LookupMode>("orderRef");
  const [orderRef, setOrderRef] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [name, setName] = useState("");
  const [approxDate, setApproxDate] = useState("");
  const [lookupErr, setLookupErr] = useState<string | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookup, setLookup] = useState<Extract<ReturnLookupResponse, { matchType: "single" }> | null>(null);
  const [candidates, setCandidates] = useState<Extract<ReturnLookupResponse, { matchType: "multi" }>["candidates"] | null>(null);
  const [requestType, setRequestType] = useState<ReturnRequestType>("angrerett");
  const [reasonCode, setReasonCode] = useState<ReturnReasonCode>("changed_mind");
  const [reasonText, setReasonText] = useState("");
  const [qtyByLine, setQtyByLine] = useState<Record<string, number>>({});
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [idempotencyKey] = useState(() => newIdempotencyKey());
  // Task #2060 — bytte-variant-velger.
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [exchangeVariantId, setExchangeVariantId] = useState<string>("");
  const [confirmation, setConfirmation] = useState<{
    id: string;
    refundOre: number;
    flagged: boolean;
  } | null>(null);

  useEffect(() => {
    sdk.getArticle("angrerett-retur").then(setArticle).catch(() => { /* fallback */ });
    sdk.listProducts({ inStock: true, perPage: 50 })
      .then((r) => setVariants(r.products))
      .catch(() => { /* tom liste = ingen bytte-valg tilgjengelig */ });
  }, []);

  useEffect(() => {
    if (requestType !== "bytt") setExchangeVariantId("");
  }, [requestType]);

  const proposedRefundOre = useMemo(() => {
    if (!lookup) return 0;
    return lookup.lines.reduce((sum, l) => sum + l.unitPriceOre * (qtyByLine[l.orderItemId] ?? 0), 0);
  }, [lookup, qtyByLine]);

  const exchangeVariant = useMemo(
    () => variants.find((v) => v.id === exchangeVariantId) ?? null,
    [variants, exchangeVariantId],
  );
  const exchangePriceDiffOre = exchangeVariant
    ? exchangeVariant.priceMinor - proposedRefundOre
    : 0;

  const photoRequired = requestType === "reklamasjon";

  function buildLookupPayload() {
    const trim = (s: string) => s.trim() || undefined;
    if (mode === "orderRef") return { orderRef: trim(orderRef), email: trim(email), phone: trim(phone), zipCode: trim(zipCode) };
    if (mode === "emailDate") return { email: trim(email), approxDate: trim(approxDate) };
    if (mode === "phoneDate") return { phone: trim(phone), approxDate: trim(approxDate) };
    return { name: trim(name), zipCode: trim(zipCode) };
  }

  async function runLookup(extra?: Partial<ReturnType<typeof buildLookupPayload>>) {
    setLookupErr(null);
    setLookupBusy(true);
    try {
      const res = await sdk.lookupReturnOrder({ ...buildLookupPayload(), ...extra });
      if (res.matchType === "multi") {
        setCandidates(res.candidates);
        setLookup(null);
        setStep("candidates");
      } else {
        setLookup(res);
        setCandidates(null);
        const initial: Record<string, number> = {};
        for (const l of res.lines) initial[l.orderItemId] = 0;
        setQtyByLine(initial);
        setStep("form");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLookupErr(
        msg.includes("not_found") ? "Vi fant ingen ordre som matcher."
        : msg.includes("rate_limited") ? "For mange forsøk — vent noen minutter."
        : "Noe gikk galt. Prøv igjen om litt.",
      );
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    await runLookup();
  }

  async function handlePickCandidate(orderId: string) {
    await runLookup({ orderRef: orderId });
  }

  async function handlePhotoUpload(file: File) {
    setPhotoBusy(true);
    try {
      const { uploadUrl, objectPath, requiredHeaders } = await sdk.requestReturnUploadUrl({ contentType: file.type });
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        body: file,
        // Task #2230 — `requiredHeaders` er bundet til signaturen.
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          ...(requiredHeaders ?? {}),
        },
      });
      if (!putRes.ok) throw new Error(`opplasting feilet: ${putRes.status}`);
      setPhotoPath(objectPath);
    } catch (err) {
      setSubmitErr(err instanceof Error ? err.message : String(err));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!lookup) return;
    setSubmitErr(null);
    const lines = Object.entries(qtyByLine)
      .filter(([, q]) => q > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (lines.length === 0) {
      setSubmitErr("Velg minst én vare.");
      return;
    }
    if (photoRequired && !photoPath) {
      setSubmitErr("Reklamasjon krever at du laster opp bilde av varen.");
      return;
    }
    if (requestType === "bytt" && !exchangeVariantId) {
      setSubmitErr("Velg hvilken variant du vil bytte til.");
      return;
    }
    setSubmitBusy(true);
    try {
      const res = await sdk.submitReturn({
        orderId: lookup.orderId,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        zipCode: zipCode.trim() || undefined,
        name: name.trim() || undefined,
        requestType,
        reasonCode,
        reasonText: reasonText.trim() || undefined,
        lines,
        customerPhotoPath: photoPath ?? undefined,
        idempotencyKey,
        exchangeRequestedVariantId: requestType === "bytt" ? exchangeVariantId : undefined,
      });
      setConfirmation({
        id: res.withdrawalRequestId,
        refundOre: res.proposedRefundAmountOre,
        flagged: res.flaggedForReview,
      });
      setStep("done");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSubmitErr(
        msg.includes("photo_required") ? "Reklamasjon krever bilde — last opp og prøv igjen."
        : msg.includes("withdrawal_exists") ? "Det finnes allerede en aktiv returforespørsel for denne ordren."
        : msg.includes("identity_mismatch") ? "Identitetsbekreftelsen stemmer ikke."
        : "Noe gikk galt — prøv igjen.",
      );
    } finally {
      setSubmitBusy(false);
    }
  }

  function fmtKr(ore: number) {
    return `${(ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr`;
  }

  return (
    <article data-testid="page-angrerett">
      <h1>Angrerett &amp; retur</h1>

      {step === "intro" && (
        <>
          {article ? (
            <div dangerouslySetInnerHTML={{ __html: article.contentHtml }} />
          ) : (
            <p>Du har 14 dagers angrerett fra du mottar varen.</p>
          )}
          <button type="button" onClick={() => setStep("lookup")} data-testid="btn-start-return">
            Start returforespørsel
          </button>
        </>
      )}

      {step === "lookup" && (
        <form onSubmit={handleLookup} data-testid="form-return-lookup">
          <h2>Finn ordren din</h2>
          <fieldset>
            <legend>Hva vet du om ordren?</legend>
            <label><input type="radio" name="lookup-mode" checked={mode === "orderRef"} onChange={() => setMode("orderRef")} data-testid="radio-mode-orderRef" /> Jeg har ordrenummer</label>
            <label><input type="radio" name="lookup-mode" checked={mode === "emailDate"} onChange={() => setMode("emailDate")} data-testid="radio-mode-emailDate" /> E-post + omtrentlig dato</label>
            <label><input type="radio" name="lookup-mode" checked={mode === "phoneDate"} onChange={() => setMode("phoneDate")} data-testid="radio-mode-phoneDate" /> Telefon + omtrentlig dato</label>
            <label><input type="radio" name="lookup-mode" checked={mode === "nameZip"} onChange={() => setMode("nameZip")} data-testid="radio-mode-nameZip" /> Navn + postnummer</label>
          </fieldset>

          {mode === "orderRef" && (<>
            <label>Ordrenummer
              <input value={orderRef} onChange={(e) => setOrderRef(e.target.value)} required data-testid="input-order-ref" />
            </label>
            <label>E-post
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="input-email" />
            </label>
            <label>Telefon
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} data-testid="input-phone" />
            </label>
            <label>Postnummer
              <input value={zipCode} onChange={(e) => setZipCode(e.target.value)} data-testid="input-zip" />
            </label>
          </>)}
          {mode === "emailDate" && (<>
            <label>E-post
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="input-email" />
            </label>
            <label>Omtrentlig dato
              <input type="date" value={approxDate} onChange={(e) => setApproxDate(e.target.value)} required data-testid="input-approx-date" />
            </label>
          </>)}
          {mode === "phoneDate" && (<>
            <label>Telefon
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required data-testid="input-phone" />
            </label>
            <label>Omtrentlig dato
              <input type="date" value={approxDate} onChange={(e) => setApproxDate(e.target.value)} required data-testid="input-approx-date" />
            </label>
          </>)}
          {mode === "nameZip" && (<>
            <label>Navn
              <input value={name} onChange={(e) => setName(e.target.value)} required data-testid="input-name" />
            </label>
            <label>Postnummer
              <input value={zipCode} onChange={(e) => setZipCode(e.target.value)} required data-testid="input-zip" />
            </label>
          </>)}

          {lookupErr && <p role="alert" data-testid="text-lookup-error">{lookupErr}</p>}
          <button type="submit" disabled={lookupBusy} data-testid="btn-lookup-submit">
            {lookupBusy ? "Søker …" : "Finn ordre"}
          </button>
        </form>
      )}

      {step === "candidates" && candidates && (
        <div data-testid="candidate-list">
          <h2>Vi fant flere ordrer — velg én</h2>
          {candidates.map((c) => (
            <button
              key={c.orderId}
              type="button"
              onClick={() => handlePickCandidate(c.orderId)}
              data-testid={`btn-candidate-${c.orderId}`}
            >
              <div>{c.wooOrderId ?? c.orderId.slice(0, 8)} — {new Date(c.orderDate).toLocaleDateString("nb-NO")}</div>
              <div>{[c.nameMasked, c.emailMasked, c.phoneMasked, c.zipMasked].filter(Boolean).join(" · ")} · {fmtKr(c.totalOre)}</div>
            </button>
          ))}
          <button type="button" onClick={() => setStep("lookup")} data-testid="btn-back-from-candidates">Tilbake</button>
        </div>
      )}

      {step === "form" && lookup && (
        <form onSubmit={handleSubmit} data-testid="form-return-submit">
          <h2>{lookup.customerName} — ordre {lookup.wooOrderId ?? lookup.orderId.slice(0, 8)}</h2>
          {!lookup.withinWithdrawalWindow && (
            <p data-testid="text-deadline-warning">Angrefristen er passert.</p>
          )}
          {lookup.hasOpenWithdrawal && (
            <p data-testid="text-existing-warning">Det finnes allerede en aktiv returforespørsel.</p>
          )}

          <fieldset>
            <legend>Hva slags retur?</legend>
            {TYPE_OPTIONS.map((opt) => (
              <label key={opt.code}>
                <input type="radio" name="requestType" value={opt.code}
                  checked={requestType === opt.code}
                  onChange={() => setRequestType(opt.code)}
                  data-testid={`radio-type-${opt.code}`} /> {opt.label}
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>Hvilke varer?</legend>
            {lookup.lines.map((line) => (
              <div key={line.orderItemId}>
                <strong>{line.productName}</strong> — {fmtKr(line.unitPriceOre)} / stk
                <label>{" "}Antall:{" "}
                  <input type="number" min={0} max={line.quantity}
                    value={qtyByLine[line.orderItemId] ?? 0}
                    onChange={(e) => setQtyByLine((prev) => ({
                      ...prev,
                      [line.orderItemId]: Math.max(0, Math.min(line.quantity, Number(e.target.value) || 0)),
                    }))}
                    data-testid={`input-qty-${line.orderItemId}`} />
                </label>
              </div>
            ))}
            <p data-testid="text-proposed-refund">Foreslått refusjon: {fmtKr(proposedRefundOre)}</p>
          </fieldset>

          {requestType === "bytt" && (
            <fieldset data-testid="fieldset-exchange-variant">
              <legend>Bytt til</legend>
              {variants.length === 0 ? (
                <p data-testid="text-exchange-empty">Ingen varianter tilgjengelig akkurat nå.</p>
              ) : (
                <>
                  <label>Velg variant
                    <select
                      value={exchangeVariantId}
                      onChange={(e) => setExchangeVariantId(e.target.value)}
                      data-testid="select-exchange-variant"
                      required
                    >
                      <option value="">— Velg —</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} — {fmtKr(v.priceMinor)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {exchangeVariant && (
                    <p data-testid="text-exchange-price-diff">
                      {exchangePriceDiffOre === 0
                        ? "Ingen prisforskjell."
                        : exchangePriceDiffOre > 0
                          ? `Du må betale ${fmtKr(exchangePriceDiffOre)} ekstra.`
                          : `Du får ${fmtKr(Math.abs(exchangePriceDiffOre))} tilbake.`}
                    </p>
                  )}
                </>
              )}
            </fieldset>
          )}

          <label>Årsak
            <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value as ReturnReasonCode)}
              data-testid="select-reason-code">
              {REASON_OPTIONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
            </select>
          </label>

          <label>Utdyping (valgfritt)
            <textarea value={reasonText} onChange={(e) => setReasonText(e.target.value)} maxLength={1000}
              data-testid="textarea-reason-text" />
          </label>

          <label>{photoRequired ? "Bilde (obligatorisk for reklamasjon)" : "Bilde (valgfritt)"}
            <input type="file" accept="image/*"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handlePhotoUpload(f); }}
              disabled={photoBusy}
              required={photoRequired}
              data-testid="input-photo" />
            {photoBusy && " Laster opp …"}
            {photoPath && <span data-testid="text-photo-uploaded"> ✓ Bilde lastet opp</span>}
            {photoRequired && !photoPath && (
              <p data-testid="text-photo-required-hint">Last opp bilde av varen for å sende inn reklamasjon.</p>
            )}
          </label>

          {submitErr && <p role="alert" data-testid="text-submit-error">{submitErr}</p>}

          <button type="button" onClick={() => setStep("lookup")} data-testid="btn-back">Tilbake</button>
          <button type="submit" disabled={submitBusy || lookup.hasOpenWithdrawal || (photoRequired && !photoPath)}
            data-testid="btn-submit-return">
            {submitBusy ? "Sender …" : "Send returforespørsel"}
          </button>
        </form>
      )}

      {step === "done" && confirmation && (
        <div data-testid="return-confirmation">
          <h2>Takk — vi har mottatt forespørselen din</h2>
          <p>Saksnummer: <code data-testid="text-confirmation-id">{confirmation.id}</code></p>
          <p>Foreslått refusjon: <strong>{fmtKr(confirmation.refundOre)}</strong></p>
          {confirmation.flagged && (
            <p data-testid="text-flagged-notice">Saken vil bli gjennomgått manuelt før godkjenning.</p>
          )}
        </div>
      )}
    </article>
  );
}
