// Task #2298 — Billett-scan-app for inngangskontroll.
// Tar imot QR-token (manuell input eller scanner-kobling), kaller
// /api/admin/tickets/scan og viser status grønn/rødt med haptisk-vennlige
// store flater.

import { useEffect, useRef, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("event-scan");

interface ScanResult {
  ok: boolean;
  status?: "ok" | "already_scanned" | "invalid" | "cancelled" | "wrong_event";
  reason?: string;
  ticket?: { id: string; status: string; holderName: string | null };
  scannedAt?: string;
}

const STATUS_LABEL: Record<NonNullable<ScanResult["status"]>, string> = {
  ok: "Godkjent",
  already_scanned: "Allerede skannet",
  invalid: "Ukjent eller ugyldig kode",
  cancelled: "Billetten er kansellert eller refundert",
  wrong_event: "Billetten gjelder et annet event",
};

export default function EventScan() {
  const [token, setToken] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<Array<{ token: string; result: ScanResult; at: string }>>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  async function scan(qr: string) {
    if (!qr.trim()) return;
    try {
      const r = await fetch("/api/admin/tickets/scan", {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ qr: qr.trim() }),
      });
      const j: ScanResult = await r.json();
      setResult(j);
      setHistory((h) => [{ token: qr.trim(), result: j, at: new Date().toLocaleTimeString("nb-NO") }, ...h].slice(0, 20));
    } catch (err) {
      setResult({ ok: false, status: "invalid", reason: String(err) });
    } finally {
      setToken("");
      inputRef.current?.focus();
    }
  }

  const tone = result ? (result.ok ? "bg-emerald-700/30 border-emerald-500" : "bg-rose-700/30 border-rose-500") : "border-white/10";

  return (
    <NerveShell activeHub="nettbutikk" activeNavId="event-scan" pageTitle="Billett-scan" nav={nav} accent={accent}>
      <Card className="p-4 max-w-2xl">
        <p className="text-sm opacity-70 mb-3">
          Skann QR-koden eller lim inn token. Resultatet vises stort under feltet — grønt = godkjent, rødt = avvist (allerede skannet, kansellert, eller ukjent).
        </p>
        <form onSubmit={(e) => { e.preventDefault(); void scan(token); }} className="mb-4">
          <input
            ref={inputRef}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="QR-token…"
            className="w-full bg-transparent border rounded px-3 py-2 text-lg"
            data-testid="input-scan-token"
            autoComplete="off"
          />
        </form>

        {result && (
          <div className={`border rounded p-6 mb-4 ${tone}`} data-testid="scan-result">
            <div className="text-3xl font-light mb-2">{result.ok ? "GODKJENT" : "AVVIST"}</div>
            {result.ticket && (
              <div className="text-sm opacity-90">
                {result.ticket.holderName ?? "Ukjent gjest"} · status {result.ticket.status}
              </div>
            )}
            {!result.ok && (
              <div className="text-sm opacity-90 mt-1" data-testid="text-scan-reason">
                Årsak: {result.status ? STATUS_LABEL[result.status] : (result.reason ?? "Ukjent feil")}
              </div>
            )}
          </div>
        )}

        <h3 className="text-sm opacity-70 mb-2">Siste skanninger</h3>
        <ul className="text-xs space-y-1">
          {history.map((h, i) => (
            <li key={i} className="flex justify-between border-t py-1">
              <span className="opacity-80">{h.at}</span>
              <span>{h.result.ok ? "OK" : "Avvist"} {h.result.ticket?.holderName ? `· ${h.result.ticket.holderName}` : ""}</span>
            </li>
          ))}
        </ul>
      </Card>
    </NerveShell>
  );
}
