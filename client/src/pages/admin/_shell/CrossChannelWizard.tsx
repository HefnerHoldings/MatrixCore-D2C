// Task #452 — Wizard for å sette opp en kryss-kanal-utsendelse.
// Trinn: 1) målgruppe, 2) meldinger, 3) kanal-prioritet, 4) preview/send.
import { useEffect, useMemo, useState } from "react";
import { adminModulesApi, type CrossChannelPreview } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { useEscClose } from "./_shell";

import { useTranslation } from "react-i18next";
type Channel = "push" | "email" | "sms";

type Segment = { id: string; name: string; estimatedSize?: number | null };

const CHANNEL_LABEL: Record<Channel, string> = { push: "Push", email: "E-post", sms: "SMS" };

async function fetchSegments(): Promise<Segment[]> {
  const res = await fetch("/api/admin/segments", { credentials: "include" });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data.map((s: { id: string; name: string; estimatedSize?: number | null }) => ({ id: s.id, name: s.name, estimatedSize: s.estimatedSize })) : [];
}

export function CrossChannelWizard({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  useEscClose(onClose);
  const { toast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState("Ny kryss-kanal-send");
  const [segments, setSegments] = useState<Segment[]>([]);
  const [audienceSegmentId, setAudienceSegmentId] = useState<string | null>(null);
  const [pushOn, setPushOn] = useState(true);
  const [emailOn, setEmailOn] = useState(true);
  const [smsOn, setSmsOn] = useState(false);
  const [pushTitle, setPushTitle] = useState("Royal Tan");
  const [pushBody, setPushBody] = useState("Ny kampanje slipper kl. 17 ✦");
  const [pushUrl, setPushUrl] = useState("/");
  const [emailSubject, setEmailSubject] = useState("Royal Tan: Ny kampanje");
  const [emailText, setEmailText] = useState("Hei! Vi har en ny kampanje du vil like.");
  const [smsBody, setSmsBody] = useState("Royal Tan: Ny kampanje, sjekk e-post for detaljer.");
  const [priority, setPriority] = useState<Channel[]>(["push", "email", "sms"]);
  const [preview, setPreview] = useState<CrossChannelPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetchSegments().then(setSegments).catch(() => setSegments([]));
  }, []);

  const enabledPriority = useMemo(
    () => priority.filter((c) => (c === "push" ? pushOn : c === "email" ? emailOn : smsOn)),
    [priority, pushOn, emailOn, smsOn],
  );

  function moveChannel(idx: number, dir: -1 | 1) {
    setPriority((prev) => {
      const arr = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return arr;
    });
  }

  async function runPreview() {
    setPreviewing(true);
    try {
      const res = await adminModulesApi.previewCrossChannel({
        audienceSegmentId,
        priority: enabledPriority,
      });
      setPreview(res);
    } catch (err) {
      toast({ title: t("crossChannelWizard:forhaandsvisningFeilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setPreviewing(false);
    }
  }

  async function send() {
    setSending(true);
    try {
      const message: Record<string, unknown> = {};
      if (pushOn) message.push = { title: pushTitle, body: pushBody, url: pushUrl };
      if (emailOn) message.email = { subject: emailSubject, text: emailText };
      if (smsOn) message.sms = { body: smsBody };
      const res = await adminModulesApi.sendCrossChannel({
        name,
        audienceSegmentId,
        message,
        priority: enabledPriority,
        status: "draft",
      });
      toast({ title: "Utsendelse startet", description: `${res.totalReached ?? 0} mottakere via push.` });
      onSent();
    } catch (err) {
      toast({ title: "Sending feilet", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-cross-wizard">
      <div className="flex-1 bg-black/40" onClick={onClose} data-testid="backdrop-cross-wizard" />
      <div className="w-[640px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase">Trinn {step} av 4</div>
            <h2 className="text-lg font-semibold">Kryss-kanal-utsendelse</h2>
          </div>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-wizard">✕</button>
        </div>

        {step === 1 && (
          <div className="space-y-4" data-testid="step-1">
            <div>
              <label className="text-[10px] tracking-wider uppercase text-slate-500">{t("crossChannelWizard:navnPaaUtsendelse")}</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                data-testid="input-wizard-name"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider uppercase text-slate-500">{t("crossChannelWizard:maalgruppe")}</label>
              <select
                value={audienceSegmentId ?? ""}
                onChange={(e) => setAudienceSegmentId(e.target.value || null)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                data-testid="select-wizard-segment"
              >
                <option value="">{t("crossChannelWizard:alleKunder")}</option>
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.estimatedSize ? ` (${s.estimatedSize})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4" data-testid="step-2">
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-[12px]">
                <input type="checkbox" checked={pushOn} onChange={(e) => setPushOn(e.target.checked)} data-testid="check-push" />
                Push-melding
              </label>
              {pushOn && (
                <div className="space-y-2 pl-6">
                  <input value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder="Tittel" className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-push-title" />
                  <input value={pushBody} onChange={(e) => setPushBody(e.target.value)} placeholder="Kort tekst" className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-push-body" />
                  <input value={pushUrl} onChange={(e) => setPushUrl(e.target.value)} placeholder="Lenke" className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-push-url" />
                </div>
              )}
            </div>
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-[12px]">
                <input type="checkbox" checked={emailOn} onChange={(e) => setEmailOn(e.target.checked)} data-testid="check-email" />
                E-post
              </label>
              {emailOn && (
                <div className="space-y-2 pl-6">
                  <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} placeholder="Emne" className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-email-subject" />
                  <textarea value={emailText} onChange={(e) => setEmailText(e.target.value)} placeholder="Tekst-versjon" rows={3} className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-email-text" />
                </div>
              )}
            </div>
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-[12px]">
                <input type="checkbox" checked={smsOn} onChange={(e) => setSmsOn(e.target.checked)} data-testid="check-sms" />
                SMS
              </label>
              {smsOn && (
                <div className="pl-6">
                  <textarea value={smsBody} onChange={(e) => setSmsBody(e.target.value)} rows={2} className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-sms-body" />
                </div>
              )}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3" data-testid="step-3">
            <div className="text-[12px] text-slate-600">
              {t("crossChannelWizard:bestemRekkefoelgenHverMottakerFaar")}
            </div>
            <ul className="space-y-2">
              {priority.map((c, idx) => {
                const enabled = c === "push" ? pushOn : c === "email" ? emailOn : smsOn;
                return (
                  <li
                    key={c}
                    className={`flex items-center justify-between border rounded-md px-3 py-2 ${
                      enabled ? "border-slate-200 bg-white" : "border-slate-100 bg-slate-50 text-slate-400"
                    }`}
                    data-testid={`row-priority-${c}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] tabular-nums w-5 text-slate-400">{idx + 1}.</span>
                      <span className="text-sm">{CHANNEL_LABEL[c]}</span>
                      {!enabled && <span className="text-[10px] text-slate-400">(deaktivert)</span>}
                    </div>
                    <div className="flex gap-1">
                      <button
                        disabled={idx === 0}
                        onClick={() => moveChannel(idx, -1)}
                        className="text-[12px] border border-slate-200 rounded px-2 disabled:opacity-30"
                        data-testid={`btn-up-${c}`}
                      >
                        ↑
                      </button>
                      <button
                        disabled={idx === priority.length - 1}
                        onClick={() => moveChannel(idx, 1)}
                        className="text-[12px] border border-slate-200 rounded px-2 disabled:opacity-30"
                        data-testid={`btn-down-${c}`}
                      >
                        ↓
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4" data-testid="step-4">
            <button
              onClick={runPreview}
              disabled={previewing}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5"
              data-testid="btn-run-preview"
            >
              {previewing ? "Beregner …" : preview ? t("crossChannelWizard:oppdaterForhaandsvisning") : t("crossChannelWizard:beregnForhaandsvisning")}
            </button>
            {preview && (
              <div className="border border-slate-200 rounded-md p-3 space-y-2 text-[12px]" data-testid="preview-result">
                <div className="flex justify-between"><span>{t("crossChannelWizard:maalgruppe")}</span><span className="tabular-nums font-semibold">{preview.audienceSize.toLocaleString("nb-NO")}</span></div>
                <div className="border-t border-slate-100 pt-2 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Push</div>
                    <div className="font-semibold tabular-nums">{preview.fanout.push}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">E-post</div>
                    <div className="font-semibold tabular-nums">{preview.fanout.email}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">SMS</div>
                    <div className="font-semibold tabular-nums">{preview.fanout.sms}</div>
                  </div>
                </div>
                {preview.unreached > 0 && (
                  <div className="text-[11px] text-amber-600 border-t border-slate-100 pt-2">
                    {t("crossChannelWizard:mottakereIkkeNaad", { count: preview.unreached })}
                  </div>
                )}
              </div>
            )}
            <button
              onClick={send}
              disabled={sending || enabledPriority.length === 0}
              className="w-full text-[12px] bg-pink-600 text-white rounded-md px-3 py-2 disabled:opacity-50"
              data-testid="btn-wizard-send"
            >
              {sending ? "Sender …" : t("crossChannelWizard:sendNaa")}
            </button>
          </div>
        )}

        <div className="flex justify-between mt-6 pt-4 border-t border-slate-200">
          <button
            onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
            disabled={step === 1}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 disabled:opacity-30"
            data-testid="btn-wizard-back"
          >
            {t("crossChannelWizard:tilbake")}
          </button>
          <button
            onClick={() => setStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4)}
            disabled={step === 4}
            className="text-[12px] bg-slate-900 text-white rounded-md px-3 py-1.5 disabled:opacity-30"
            data-testid="btn-wizard-next"
          >
            Neste
          </button>
        </div>
      </div>
    </div>
  );
}
