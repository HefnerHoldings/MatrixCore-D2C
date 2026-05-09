import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscClose, StatusPill } from "./_shell";
import { fetchJson, useSupportThread } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
interface KbArticle {
  id: string;
  title: string;
  body: string;
  tags: string[] | null;
  usageCount: number;
}

interface CloseCaseResult {
  ok: boolean;
  ticketRef: string;
  csatPath: string;
  expiresAt: number;
}

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type SakRecord = {
  id: string;
  navn: string;
  initialer: string;
  kanal: string;
  preview: string;
  tag: string;
  ventet: string;
  prioritet: "Høy" | "Middels" | "Lav";
  tildelt: string;
};

const standardRecord: SakRecord = {
  id: "S-9821",
  navn: "—",
  initialer: "—",
  kanal: "Chat",
  preview: "—",
  tag: "Frakt",
  ventet: "—",
  prioritet: "Middels",
  tildelt: "—",
};

const prioTone: Record<SakRecord["prioritet"], "crit" | "warn" | "info"> = {
  "Høy":     "crit",
  "Middels": "warn",
  "Lav":     "info",
};

function fullSideUrl(r: SakRecord) {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/KundeserviceInnboks?sak=${encodeURIComponent(r.id)}`;
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

function fmtOreToKr(ore: number): string {
  return `kr ${Math.round(ore / 100).toLocaleString("nb-NO")}`;
}

export function SakDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: SakRecord }) {
  useEscClose(onClose);
  const r: SakRecord = record ?? standardRecord;
  const detailQ = useSupportThread(record?.id);
  const qc = useQueryClient();
  const [closeStatus, setCloseStatus] = useState<{ kind: "ok" | "err"; msg: string; csatUrl?: string } | null>(null);

  const detail = detailQ.data;
  const messages = detail?.messages ?? [];
  const customer = detail?.customer ?? null;
  const lastInbound = messages.filter((m) => m.direction === "in").slice(-1)[0];
  const sisteKundeMelding = lastInbound?.body ?? r.preview;

  const kbQ = useQuery<{ rows: KbArticle[] }>({
    queryKey: ["/api/admin/kb/search", sisteKundeMelding],
    queryFn: () => fetchJson(`/api/admin/kb/search?q=${encodeURIComponent(sisteKundeMelding)}&limit=3`),
    enabled: sisteKundeMelding.trim().length > 0,
    staleTime: 30_000,
  });

  const closeM = useMutation<CloseCaseResult>({
    mutationFn: async () => {
      // Task #1891 — bruk nye support_threads-route. Drawer.id er nå
      // tråd-id (KundeserviceInnboks setter id = thread.id).
      const resp = await apiRequest("POST", `/api/admin/support/threads/${encodeURIComponent(r.id)}/close`);
      return resp.json();
    },
    onSuccess: (res) => {
      const fullUrl = window.location.origin + res.csatPath;
      setCloseStatus({ kind: "ok", msg: "Sak markert som løst — CSAT-link generert.", csatUrl: fullUrl });
      qc.invalidateQueries({ queryKey: ["/api/admin/inbox/sla-status"] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("/api/admin/support/threads") });
    },
    onError: (err) => setCloseStatus({ kind: "err", msg: (err as Error).message || "Kunne ikke lukke sak" }),
  });

  const customerName = customer
    ? [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim() || r.navn
    : r.navn;
  const customerEmail = customer?.email ?? "—";
  const customerPhone = customer?.phone ?? "—";
  const klubb = customer?.club ?? "—";
  const ordreAntall = customer?.orderCount ?? 0;
  const clv = customer ? fmtOreToKr(customer.totalSpentOre) : "—";

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-sak-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-sak-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-sak-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] tracking-wider text-slate-500" data-testid="text-sak-id">{r.id}</span>
              <StatusPill tone={prioTone[r.prioritet]}>{r.prioritet}</StatusPill>
            </div>
            <div className="text-base font-semibold text-slate-900 mt-1 truncate" data-testid="text-sak-navn">{customerName}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">{r.kanal} · {r.tag} · ventet {r.ventet}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl(r)}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              {"Åpne full side ↗"}
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="rounded-md border border-slate-200 p-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-100 grid place-items-center text-blue-700 text-xs font-semibold shrink-0">{r.initialer}</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 truncate">{customerName}</div>
                <div className="text-[11px] text-slate-500 truncate" data-testid="text-kontakt-info">{customerEmail} · {customerPhone}</div>
              </div>
              <span className="text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded bg-amber-50 text-amber-700">{klubb === "Platina" ? "VIP" : String(klubb).toUpperCase()}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center">
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Klubb</div>
                <div className="text-sm font-semibold text-slate-800 mt-0.5" data-testid="text-klubb">{klubb}</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5" data-testid="text-ordre-antall">{ordreAntall}</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">CLV</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5" data-testid="text-clv">{clv}</div>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <span className="text-slate-500">Tildelt: <span className="font-semibold text-slate-700">{r.tildelt}</span></span>
              <span className="text-slate-500 flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{r.tag}</span>
                {detail?.thread?.status === "resolved" && <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Løst</span>}
              </span>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Samtale</div>
            {detailQ.isLoading && (
              <div className="text-[12px] text-slate-500" data-testid="state-samtale-loading">Henter samtale…</div>
            )}
            {detailQ.isError && (
              <div className="text-[12px] text-rose-600" data-testid="state-samtale-error">
                Feil: {(detailQ.error as Error).message}
              </div>
            )}
            {detailQ.isSuccess && messages.length === 0 && (
              <div className="text-[12px] text-slate-500" data-testid="state-samtale-empty">Ingen meldinger ennå.</div>
            )}
            {messages.length > 0 && (
              <ul className="space-y-2" data-testid="list-samtale">
                {messages.map((m, i) => {
                  const fra = m.direction === "in" ? "kunde" : "agent";
                  return (
                    <li
                      key={m.id}
                      className={`flex ${fra === "kunde" ? "justify-start" : "justify-end"}`}
                      data-testid={`msg-${fra}-${i}`}
                    >
                      <div className={`max-w-[78%] rounded-md px-3 py-2 text-[13px] leading-relaxed ${fra === "kunde" ? "bg-slate-100 text-slate-800" : "bg-blue-600 text-white"}`}>
                        <div className="whitespace-pre-wrap">{m.body}</div>
                        <div className={`text-[10px] mt-1 tabular-nums ${fra === "kunde" ? "text-slate-500" : "text-blue-100"}`}>{fmtTime(m.createdAt)}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-md border border-blue-200 bg-blue-50 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-semibold tracking-wider text-blue-700 uppercase flex items-center gap-1.5">
                <span>★</span> AI-utkast
              </span>
              <span className="text-[10px] text-slate-500">Sonnet · varm tone</span>
            </div>
            <p className="text-[13px] text-slate-800 leading-relaxed bg-white border border-blue-100 rounded-md p-2.5" data-testid="text-ai-utkast">
              {sisteKundeMelding ? `Vi har mottatt henvendelsen din: «${sisteKundeMelding.slice(0, 120)}». En agent svarer snart.` : "Ingen kundemelding å svare på ennå."}
            </p>

            <div className="mt-3 pt-3 border-t border-blue-100">
              <div className="text-[10px] font-semibold tracking-wider text-blue-700 uppercase mb-1.5 flex items-center gap-1.5">
                <span>📚</span> {"Foreslåtte artikler fra kunnskapsbasen"}
              </div>
              {kbQ.isLoading && (
                <div className="text-[11px] text-slate-500" data-testid="state-kb-loading">{"Søker i kunnskapsbasen…"}</div>
              )}
              {kbQ.isError && (
                <div className="text-[11px] text-rose-600" data-testid="state-kb-error">Feil: {(kbQ.error as Error).message}</div>
              )}
              {kbQ.isSuccess && (kbQ.data.rows.length === 0 ? (
                <div className="text-[11px] text-slate-500" data-testid="state-kb-empty">{"Ingen matchende artikler — vurder å opprette en."}</div>
              ) : (
                <ul className="space-y-1.5" data-testid="list-kb-suggestions">
                  {kbQ.data.rows.map((art) => (
                    <li key={art.id} className="bg-white border border-blue-100 rounded-md p-2" data-testid={`kb-suggestion-${art.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-semibold text-slate-800 truncate">{art.title}</div>
                          <div className="text-[11px] text-slate-500 line-clamp-2">{art.body}</div>
                        </div>
                        <span className="text-[10px] text-slate-400 tabular-nums shrink-0">×{art.usageCount}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ))}
            </div>

            <div className="flex items-center justify-end gap-1.5 mt-2">
              <button className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-1" data-testid="btn-ai-avvis">Avvis</button>
              <button className="text-[11px] text-slate-700 hover:text-slate-900 px-2 py-1" data-testid="btn-ai-rediger">{"Rediger"}</button>
              <button className="text-[11px] bg-blue-600 text-white rounded px-2.5 py-1 hover:bg-blue-700" data-testid="btn-ai-bruk">Bruk svar →</button>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Skriv svar</div>
            <textarea
              rows={3}
              placeholder="Skriv svar til kunden …"
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-sak-svar"
            />
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Interne notater</div>
            {(detail?.notes ?? []).length === 0 ? (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-[12px] text-slate-500" data-testid="text-internt-notat-empty">
                Ingen notater ennå.
              </div>
            ) : (
              <ul className="space-y-1.5" data-testid="list-interne-notater">
                {(detail?.notes ?? []).map((n) => (
                  <li key={n.id} className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900">
                    <span className="font-semibold">{n.authorName ?? "Agent"}</span> {fmtTime(n.createdAt)} — {n.body}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {closeStatus && (
          <div className="px-6 pt-3" data-testid="state-close-status">
            {closeStatus.kind === "ok" ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-[12px] text-emerald-900">
                <div className="font-semibold">{closeStatus.msg}</div>
                {closeStatus.csatUrl && (
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      readOnly
                      value={closeStatus.csatUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 text-[11px] font-mono bg-white border border-emerald-200 rounded px-2 py-1 truncate"
                      data-testid="input-csat-url"
                    />
                    <button
                      type="button"
                      className="text-[11px] bg-emerald-700 text-white rounded px-2 py-1 hover:bg-emerald-800"
                      onClick={() => navigator.clipboard?.writeText(closeStatus.csatUrl!)}
                      data-testid="btn-copy-csat-url"
                    >
                      Kopier
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-2.5 text-[12px] text-rose-900" data-testid="text-close-error">
                {closeStatus.msg}
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eskaler">Eskaler</button>
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-marker-lost"
            disabled={closeM.isPending || closeStatus?.kind === "ok"}
            onClick={() => closeM.mutate()}
          >
            {closeM.isPending ? "Lukker…" : closeStatus?.kind === "ok" ? "Løst" : "Marker som løst"}
          </button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-send-svar">Send svar</button>
        </div>
      </div>
    </div>
  );
}

export default function SakDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <SakDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
