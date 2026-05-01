// Task #643 — test-injection-registry for automatiserings-runtime.
//
// Produksjons-kall til SMS, e-post, Resend og innholds-generering går
// vanligvis rett til den faktiske implementasjonen. For
// integrasjonstestene i `automation-runners.integration.test.ts`
// trenger vi imidlertid å verifisere at runnerne faktisk kjører
// jobbene de lover, uten å sende ekte SMS-meldinger eller
// LLM-generere artikler. Denne modulen tilbyr et eksplisitt
// dependency-injection-seam: testene kaller `setRuntimeStub(...)` før
// de starter en runner, og produksjons-koden konsulterer registeret.
//
// Ingen prod-kode skal AVHENGIG av at en stub finnes — registret er
// no-op med mindre tester eksplisitt installerer noe. Default-verdiene
// er null, og helperne returnerer null. Dette gir minimalt fotavtrykk
// i produksjons-stien (én registry-oppslag per side-effect-kall).

export type SmsStub = (
  p: { to: string; body: string; type?: string; relatedEntityType?: string; relatedEntityId?: string; frontId?: string | null },
) => Promise<{ ok: boolean; error?: string }>;

export type EmailStub = (
  p: { to: string; subject: string; html: string; attachments?: Array<{ filename: string; contentBase64: string }> },
) => Promise<{ ok: boolean; error?: string }>;

export type ContentGenStub = (
  planItemId: string,
) => Promise<{ success: boolean; articleId?: string; error?: string }>;

export type ReportSendStub = (
  p: { to: string; subject: string; html: string; format: string; attachments?: Array<{ filename: string; content: string }> },
) => Promise<{ ok: boolean; error?: string }>;

interface RuntimeStubs {
  sms: SmsStub | null;
  email: EmailStub | null;
  contentGen: ContentGenStub | null;
  reportSend: ReportSendStub | null;
}

const stubs: RuntimeStubs = {
  sms: null,
  email: null,
  contentGen: null,
  reportSend: null,
};

export function setRuntimeStub<K extends keyof RuntimeStubs>(key: K, value: RuntimeStubs[K]): void {
  stubs[key] = value;
}

export function getRuntimeStub<K extends keyof RuntimeStubs>(key: K): RuntimeStubs[K] {
  return stubs[key];
}

export function resetRuntimeStubs(): void {
  stubs.sms = null;
  stubs.email = null;
  stubs.contentGen = null;
  stubs.reportSend = null;
}
