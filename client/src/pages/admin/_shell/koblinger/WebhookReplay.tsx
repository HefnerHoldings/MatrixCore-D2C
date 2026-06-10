import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, StatusPill } from "../shared/_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { AdminEmptyState } from "../shared/_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

type Provider = "vipps" | "klarna";

interface FrontRow {
  id: string;
  slug: string;
  name: string;
}

interface ReplayFixture {
  id: string;
  provider: Provider;
  name: string;
  description: string;
  body: Record<string, unknown>;
  mockKlarnaOrder?: {
    status?: string;
    captured_amount?: number;
    refunded_amount?: number;
    fraud_status?: string;
  };
}

interface FixturesResponse {
  ok: boolean;
  fixtures: ReplayFixture[];
}

interface EventWritten {
  id: string;
  eventType: string;
  providerEventId: string | null;
  reference: string | null;
  createdAt: string | null;
}

interface ReplayResponse {
  ok: boolean;
  error?: string;
  replay?: {
    tag: string;
    provider: Provider;
    frontId: string | null;
    signature: { checked: "skipped" | "ok" | "failed"; error: string | null };
    handler:
      | { ok: true; deduped: boolean; eventType: string }
      | { ok: false; error: string };
    eventsWritten: EventWritten[];
  };
}

interface MockKlarnaForm {
  status: string;
  captured_amount: string;
  refunded_amount: string;
  fraud_status: string;
}

const EMPTY_MOCK: MockKlarnaForm = {
  status: "",
  captured_amount: "",
  refunded_amount: "",
  fraud_status: "",
};

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    try {
      const parsed = JSON.parse(text) as { error?: string };
      throw new Error(parsed.error ?? `HTTP ${res.status}: ${text}`);
    } catch {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
  }
  return text ? (JSON.parse(text) as T) : ({} as T);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

function buildMockPayload(form: MockKlarnaForm): ReplayFixture["mockKlarnaOrder"] | undefined {
  const out: NonNullable<ReplayFixture["mockKlarnaOrder"]> = {};
  if (form.status.trim()) out.status = form.status.trim();
  if (form.fraud_status.trim()) out.fraud_status = form.fraud_status.trim();
  if (form.captured_amount.trim()) {
    const n = Number(form.captured_amount);
    if (Number.isFinite(n)) out.captured_amount = n;
  }
  if (form.refunded_amount.trim()) {
    const n = Number(form.refunded_amount);
    if (Number.isFinite(n)) out.refunded_amount = n;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export function WebhookReplayPanel() {
  const [provider, setProvider] = useState<Provider>("vipps");
  const [frontId, setFrontId] = useState<string>("");
  const [bodyText, setBodyText] = useState<string>("");
  const [signature, setSignature] = useState<string>("");
  const [mock, setMock] = useState<MockKlarnaForm>(EMPTY_MOCK);
  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(null);
  const [result, setResult] = useState<ReplayResponse | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fixturesQ = useQuery<FixturesResponse>({
    queryKey: ["/api/admin/payments/replay/fixtures"],
    queryFn: () => fetchJson<FixturesResponse>("/api/admin/payments/replay/fixtures"),
  });
  const frontsQ = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontRow[]>("/api/admin/fronts").catch(() => []),
  });

  const fixtures = useMemo(
    () => (fixturesQ.data?.fixtures ?? []).filter((f) => f.provider === provider),
    [fixturesQ.data, provider],
  );
  const fronts = frontsQ.data ?? [];

  const qc = useQueryClient();
  const replayM = useMutation<ReplayResponse, Error, void>({
    mutationFn: async () => {
      setSubmitError(null);
      const mockPayload = provider === "klarna" ? buildMockPayload(mock) : undefined;
      return postJson<ReplayResponse>("/api/admin/payments/replay", {
        provider,
        frontId: frontId || null,
        body: bodyText,
        signature: signature.trim() || undefined,
        mockKlarnaOrder: mockPayload ?? undefined,
      });
    },
    onSuccess: (data) => {
      setResult(data);
      qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
    onError: (err) => {
      setSubmitError(err.message);
      setResult(null);
    },
  });

  const handleLoadFixture = (fx: ReplayFixture) => {
    setActiveFixtureId(fx.id);
    setBodyText(JSON.stringify(fx.body, null, 2));
    setSignature("");
    if (fx.provider === "klarna" && fx.mockKlarnaOrder) {
      setMock({
        status: fx.mockKlarnaOrder.status ?? "",
        captured_amount: fx.mockKlarnaOrder.captured_amount?.toString() ?? "",
        refunded_amount: fx.mockKlarnaOrder.refunded_amount?.toString() ?? "",
        fraud_status: fx.mockKlarnaOrder.fraud_status ?? "",
      });
    } else {
      setMock(EMPTY_MOCK);
    }
    setResult(null);
    setSubmitError(null);
  };

  const handleProviderChange = (p: Provider) => {
    setProvider(p);
    setActiveFixtureId(null);
    setBodyText("");
    setSignature("");
    setMock(EMPTY_MOCK);
    setResult(null);
    setSubmitError(null);
  };

  const handleClear = () => {
    setActiveFixtureId(null);
    setBodyText("");
    setSignature("");
    setMock(EMPTY_MOCK);
    setResult(null);
    setSubmitError(null);
  };

  const canSubmit = bodyText.trim().length > 0 && !replayM.isPending;
  const handler = result?.replay?.handler;
  const events = result?.replay?.eventsWritten ?? [];

  return (
    <div className="grid grid-cols-12 gap-4" data-testid="webhook-replay-panel">
      {/* Venstre kolonne — input */}
      <div className="col-span-12 lg:col-span-8 space-y-4">
        <Card title="Replay-konfigurasjon" subtitle={"Velg PSP, front og lim inn rå JSON-body fra et tidligere webhook-kall"}>
          <div className="grid grid-cols-2 gap-4">
            <label className="block text-xs">
              <span className="text-slate-600 font-medium">PSP</span>
              <select
                className="mt-1 block w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm bg-white"
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as Provider)}
                data-testid="select-replay-provider"
              >
                <option value="vipps">Vipps (ePayment + Recurring)</option>
                <option value="klarna">Klarna (Order Management)</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="text-slate-600 font-medium">Front</span>
              <select
                className="mt-1 block w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm bg-white"
                value={frontId}
                onChange={(e) => setFrontId(e.target.value)}
                data-testid="select-replay-front"
              >
                <option value="">(ingen — system-default)</option>
                {fronts.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} · {f.slug}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block mt-4 text-xs">
            <span className="text-slate-600 font-medium">{"Rå webhook-body (JSON)"}</span>
            <textarea
              className="mt-1 block w-full border border-slate-300 rounded-md px-3 py-2 text-[12px] font-mono bg-slate-50 min-h-[260px]"
              placeholder={
                provider === "vipps"
                  ? '{ "name": "AUTHORIZED", "reference": "...", "amount": { "value": 19900, "currency": "NOK" } }'
                  : '{ "order_id": "...", "event_type": "ORDER.FRAUD_STATUS_ACCEPTED" }'
              }
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              spellCheck={false}
              data-testid="textarea-replay-body"
            />
          </label>

          <label className="block mt-4 text-xs">
            <span className="text-slate-600 font-medium">
              Signatur <span className="text-slate-400">(valgfritt — verifiseres mot konfigurert webhook-secret)</span>
            </span>
            <input
              type="text"
              className="mt-1 block w-full border border-slate-300 rounded-md px-3 py-1.5 text-[12px] font-mono bg-white"
              placeholder={provider === "vipps" ? "HMAC <base64>" : "<base64-hmac-sha256>"}
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              spellCheck={false}
              data-testid="input-replay-signature"
            />
          </label>

          {provider === "klarna" && (
            <div className="mt-4 border border-slate-200 rounded-md p-3 bg-slate-50">
              <div className="text-[11px] uppercase tracking-wider text-slate-600 font-medium mb-2">
                Mock Klarna Order Management-respons
              </div>
              <div className="text-[11px] text-slate-500 mb-3">
                Klarna-handleren ringer normalt Klarna API for ordre-detaljer. I replay-modus kan vi i stedet
                {"levere en simulert respons her — slik at handleren går gjennom uten å treffe playground."}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="text-slate-600">status</span>
                  <input
                    type="text"
                    className="mt-1 block w-full border border-slate-300 rounded-md px-2 py-1 text-[12px] font-mono bg-white"
                    placeholder="AUTHORIZED / CAPTURED / CANCELLED"
                    value={mock.status}
                    onChange={(e) => setMock((m) => ({ ...m, status: e.target.value }))}
                    data-testid="input-mock-klarna-status"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">fraud_status</span>
                  <input
                    type="text"
                    className="mt-1 block w-full border border-slate-300 rounded-md px-2 py-1 text-[12px] font-mono bg-white"
                    placeholder="ACCEPTED / REJECTED / PENDING"
                    value={mock.fraud_status}
                    onChange={(e) => setMock((m) => ({ ...m, fraud_status: e.target.value }))}
                    data-testid="input-mock-klarna-fraud"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">captured_amount (minor)</span>
                  <input
                    type="number"
                    className="mt-1 block w-full border border-slate-300 rounded-md px-2 py-1 text-[12px] font-mono bg-white"
                    placeholder="0"
                    value={mock.captured_amount}
                    onChange={(e) => setMock((m) => ({ ...m, captured_amount: e.target.value }))}
                    data-testid="input-mock-klarna-captured"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600">refunded_amount (minor)</span>
                  <input
                    type="number"
                    className="mt-1 block w-full border border-slate-300 rounded-md px-2 py-1 text-[12px] font-mono bg-white"
                    placeholder="0"
                    value={mock.refunded_amount}
                    onChange={(e) => setMock((m) => ({ ...m, refunded_amount: e.target.value }))}
                    data-testid="input-mock-klarna-refunded"
                  />
                </label>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 mt-4">
            <button
              type="button"
              className="px-4 py-2 text-xs text-white rounded-md font-mono tracking-wider disabled:opacity-50"
              style={{ background: accent.hex }}
              onClick={() => replayM.mutate()}
              disabled={!canSubmit}
              data-testid="btn-run-replay"
            >
              {replayM.isPending ? "↻ KJØRER REPLAY …" : "▶ KJØR REPLAY"}
            </button>
            <button
              type="button"
              className="px-3 py-2 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
              onClick={handleClear}
              data-testid="btn-clear-replay"
            >
              {"✕ TØM"}
            </button>
            <span className="text-[11px] text-slate-500 ml-2">
              Hendelsen merkes <code className="bg-slate-100 px-1.5 py-0.5 rounded">replay:&lt;tag&gt;:</code> i payment_events
            </span>
          </div>
        </Card>

        {/* Resultat-panel */}
        {(submitError || result) && (
          <Card title="Resultat" subtitle={"Output fra handler-pipeline + DB-rader skrevet i denne replay-kjøringen"}>
            {submitError && (
              <div
                className="mb-3 px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-[12px] text-rose-800 font-mono"
                data-testid="text-replay-submit-error"
              >
                {submitError}
              </div>
            )}
            {result?.replay && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wider">Replay-tag</div>
                    <div className="font-mono mt-0.5" data-testid="text-replay-tag">{result.replay.tag}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wider">PSP / Front</div>
                    <div className="font-mono mt-0.5" data-testid="text-replay-psp">
                      {result.replay.provider} / {result.replay.frontId ?? "default"}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wider">Handler-status</div>
                    <div className="mt-1" data-testid="text-handler-status">
                      {handler && handler.ok ? (
                        <StatusPill tone={handler.deduped ? "info" : "ok"}>
                          {handler.deduped
                            ? `↺ DEDUPE-TREFF · ${handler.eventType}`
                            : `✓ OK · ${handler.eventType}`}
                        </StatusPill>
                      ) : (
                        <StatusPill tone="crit">
                          ! FEIL · {handler && !handler.ok ? handler.error : "—"}
                        </StatusPill>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wider">Signatur-sjekk</div>
                    <div className="mt-1" data-testid="text-signature-status">
                      {result.replay.signature.checked === "ok" && (
                        <StatusPill tone="ok">✓ verifisert</StatusPill>
                      )}
                      {result.replay.signature.checked === "failed" && (
                        <StatusPill tone="crit">! ugyldig signatur</StatusPill>
                      )}
                      {result.replay.signature.checked === "skipped" && (
                        <StatusPill tone="neutral">○ hoppet over</StatusPill>
                      )}
                      {result.replay.signature.error && (
                        <div className="text-[11px] text-rose-700 font-mono mt-1">
                          {result.replay.signature.error}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-slate-500 text-[11px] uppercase tracking-wider mb-2">
                    DB-rader skrevet ({events.length})
                  </div>
                  {events.length === 0 ? (
                    <div
                      className="text-[12px] text-slate-500 italic px-3 py-2 bg-slate-50 rounded-md border border-slate-200"
                      data-testid="text-no-events-written"
                    >
                      {"Ingen nye payment_events-rader. Dette er forventet ved dedupe-treff eller når handleren"}
                      tidlig-returnerer (ukjent event-type, missing reference, osv.).
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-md">
                      <table className="w-full text-[12px]" data-testid="table-events-written">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="text-left px-3 py-2 font-medium">eventType</th>
                            <th className="text-left px-3 py-2 font-medium">providerEventId</th>
                            <th className="text-left px-3 py-2 font-medium">reference</th>
                            <th className="text-left px-3 py-2 font-medium">tidspunkt</th>
                          </tr>
                        </thead>
                        <tbody>
                          {events.map((ev) => (
                            <tr key={ev.id} className="border-t border-slate-100" data-testid={`row-event-${ev.id}`}>
                              <td className="px-3 py-2 font-mono">{ev.eventType}</td>
                              <td className="px-3 py-2 font-mono text-[11px] break-all">{ev.providerEventId ?? "—"}</td>
                              <td className="px-3 py-2 font-mono">{ev.reference ?? "—"}</td>
                              <td className="px-3 py-2 text-slate-600">{formatDateTime(ev.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
        )}
      </div>

      {/* Høyre kolonne — fixtures + dokumentasjon */}
      <div className="col-span-12 lg:col-span-4 space-y-4">
        <Card
          title={`Fixtures · ${provider}`}
          subtitle="Lagrede sandbox-payloads, klare for én-klikks replay"
        >
          {fixturesQ.isLoading && (
            <div className="text-[12px] text-slate-500" data-testid="text-fixtures-loading">↻ laster fixtures …</div>
          )}
          {fixturesQ.isError && (
            <div className="text-[12px] text-rose-700" data-testid="text-fixtures-error">
              {"Klarte ikke å hente fixtures"}: {(fixturesQ.error as Error).message}
            </div>
          )}
          {!fixturesQ.isLoading && fixtures.length === 0 && (
            <AdminEmptyState />
          )}
          <ul className="space-y-2">
            {fixtures.map((fx) => {
              const isActive = activeFixtureId === fx.id;
              return (
                <li key={fx.id}>
                  <button
                    type="button"
                    onClick={() => handleLoadFixture(fx)}
                    className={`w-full text-left border rounded-md px-3 py-2 transition-colors ${
                      isActive
                        ? "border-violet-400 bg-violet-50"
                        : "border-slate-200 bg-white hover:border-slate-400"
                    }`}
                    data-testid={`btn-load-fixture-${fx.id}`}
                  >
                    <div className="text-[12px] font-medium text-slate-800">{fx.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{fx.description}</div>
                    <div className="text-[10px] text-slate-400 font-mono mt-1">{fx.id}</div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title="Hva replay dekker" subtitle="…og hva den IKKE dekker">
          <ul className="text-[12px] text-slate-700 space-y-1.5 list-disc list-inside">
            <li>Payload-parsing i handlerne</li>
            <li>Idempotens / dedupe via <code className="bg-slate-100 px-1 rounded">payment_events.providerEventId</code></li>
            <li>{"DB-skriving til payment_events + tilhørende oppdateringer"}</li>
          </ul>
          <div className="text-[11px] uppercase tracking-wider text-slate-500 mt-3 mb-1">
            Dekkes IKKE av replay
          </div>
          <ul className="text-[12px] text-slate-700 space-y-1.5 list-disc list-inside">
            <li>Ekte signaturverifisering mot live-secret (med mindre du limer inn signaturen)</li>
            <li>Faktiske PSP-API-kall (Vipps capture, Klarna fetchOrder)</li>
            <li>Telefon-/MT-app-flyten i Vipps sandbox</li>
          </ul>
          <div className="text-[11px] text-slate-500 mt-3">
            Se <code className="bg-slate-100 px-1 rounded">docs/architecture/12-vipps-klarna-sandbox-runbook.md</code>{" "}
            {"for hvordan ekte sandbox-kjøring gjennomføres."}
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function WebhookReplay() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Betalinger", "Webhook-replay"]}
      pageTitle="Webhook-replay"
      pageSubtitle={"Kjør lagrede Vipps/Klarna-payloads gjennom handler-pipeline uten å trekke fram telefonen"}
      nav={useKoblingerNav("betalinger/replay")}
      accent={accent}
    >
      <WebhookReplayPanel />
    </NerveShell>
  );
}
