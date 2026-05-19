import twilio from 'twilio';

// Twilio integration - connection:conn_twilio

// Task #448 — Twilio StatusCallback URL. Settes som env-overstyring i drift,
// faller tilbake til PUBLIC_BASE_URL/BASE_URL (samme avtale som webhooks-resend).
function getTwilioStatusCallbackUrl(): string | undefined {
  const explicit = process.env.TWILIO_STATUS_CALLBACK_URL;
  if (explicit) return explicit;
  const base = process.env.PUBLIC_BASE_URL || process.env.BASE_URL;
  if (!base) return undefined;
  return `${base.replace(/\/+$/, "")}/api/webhooks/twilio-dlr`;
}

// Task #448 — felles wrapper rundt twilio messages.create. Legger på
// statusCallback for DLR-mottak (webhooks-twilio.ts) og skriver en rad i
// sms_log med providerSid + initial status. Returnerer Twilio-message-objektet
// slik at kalleren kan logge sid/segments hvis ønsket.
async function sendTwilioMessageWithLog(args: {
  client: ReturnType<typeof twilio>;
  body: string;
  from: string;
  to: string;
  type: string;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  // Task #486 — front-id for tenant-billing-måling. Best-effort.
  frontId?: string | null;
}): Promise<{ sid: string; status: string }> {
  if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
    console.warn(`[OUTBOUND BLOCKED] SMS ikke sendt (dev-modus) → ${args.to}`);
    const { storage } = await import("./storage");
    try {
      await storage.upsertSmsLogOnSend({
        providerSid: "blocked_dev",
        fromNumber: args.from,
        toNumber: args.to,
        type: args.type,
        body: args.body,
        initialStatus: "blocked_dev",
        segmentCount: null,
        relatedEntityType: args.relatedEntityType ?? null,
        relatedEntityId: args.relatedEntityId ?? null,
      });
    } catch (err) {
      console.error("[SMS] sms_log insert failed:", err);
    }
    return { sid: "blocked_dev", status: "blocked_dev" };
  }
  const { storage } = await import("./storage");
  const callbackUrl = getTwilioStatusCallbackUrl();
  const msg = await args.client.messages.create({
    body: args.body,
    from: args.from,
    to: args.to,
    ...(callbackUrl ? { statusCallback: callbackUrl } : {}),
  });
  try {
    await storage.upsertSmsLogOnSend({
      providerSid: msg.sid,
      fromNumber: args.from,
      toNumber: args.to,
      type: args.type,
      body: args.body,
      initialStatus: msg.status ?? "queued",
      segmentCount: msg.numSegments ? Number(msg.numSegments) : null,
      relatedEntityType: args.relatedEntityType ?? null,
      relatedEntityId: args.relatedEntityId ?? null,
    });
  } catch (err) {
    console.error("[SMS] sms_log insert failed:", err);
  }
  // Task #486 — meter SMS-bruk per front. Tell antall segmenter (fakturert
  // per segment, ikke per melding). Best-effort.
  const segments = msg.numSegments ? Number(msg.numSegments) : 1;
  if (args.frontId) {
    try {
      const { recordUsage } = await import("./services/tenant-billing/meters");
      await recordUsage(args.frontId, "sms", segments > 0 ? segments : 1);
    } catch { /* ignore */ }
  }
  // Task #2866 — unified cost-attribution. Best-effort.
  try {
    const { recordTenantCost } = await import("./services/observability/tenant-cost-emitter");
    let tenantId: string | null = null;
    if (args.frontId) {
      const { db } = await import("./db");
      const { fronts } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [row] = await db.select({ tenantId: fronts.tenantId }).from(fronts).where(eq(fronts.id, args.frontId)).limit(1);
      tenantId = row?.tenantId ?? null;
    }
    if (tenantId) {
      await recordTenantCost({
        tenantId,
        frontId: args.frontId ?? null,
        category: "sms",
        subCategory: args.type,
        quantity: segments > 0 ? segments : 1,
        unit: "segments",
        refType: "sms_log",
        refId: msg.sid,
      });
    }
  } catch { /* ignore */ }
  return { sid: msg.sid, status: msg.status ?? "queued" };
}

async function getCredentials() {
  const { requireConnectorSettings } = await import('./lib/replit-connector');
  const settings = await requireConnectorSettings('twilio');
  if (!settings.account_sid || !settings.api_key || !settings.api_key_secret) {
    throw new Error('Twilio not connected');
  }
  return {
    accountSid: settings.account_sid,
    apiKey: settings.api_key,
    apiKeySecret: settings.api_key_secret,
    phoneNumber: settings.phone_number,
  };
}

async function getTwilioClient() {
  const { accountSid, apiKey, apiKeySecret } = await getCredentials();
  return twilio(apiKey, apiKeySecret, { accountSid });
}

// Task #996 — eksportert lavnivå-send for retry fra utboks/Kunde-Hub.
// Sender via Twilio MessageAPI uten å skrive en ny rad i communication_logs
// (kalleren — `/api/admin/communication-log/:id/retry` — oppdaterer den
// eksisterende raden via markCommunicationLogResult). Returnerer providerSid
// hvis Twilio aksepterte meldingen.
export async function sendSmsRaw(params: {
  to: string;
  body: string;
  from?: string;
}): Promise<{ providerSid: string | null }> {
  const client = await getTwilioClient();
  const fromNumber = params.from ?? (await getFromNumber());
  if (!fromNumber) throw new Error("Twilio from-number ikke konfigurert");
  const toFormatted = formatNorwegianPhone(params.to);
  if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
    console.warn(`[OUTBOUND BLOCKED] SMS (raw) ikke sendt (dev-modus) → ${toFormatted}`);
    return { providerSid: null };
  }
  const callbackUrl = getTwilioStatusCallbackUrl();
  const sent = await client.messages.create({
    body: params.body,
    from: fromNumber,
    to: toFormatted,
    ...(callbackUrl ? { statusCallback: callbackUrl } : {}),
  });
  return { providerSid: sent?.sid ?? null };
}

// Task #448 — auth-token brukes til X-Twilio-Signature-verifisering på
// StatusCallback (DLR). Vi henter fra samme connector som SMS-utsending,
// med env-fallback. Returnerer null hvis ingen er konfigurert — kalleren
// må fail-close.
export async function getTwilioAuthToken(): Promise<string | null> {
  try {
    const { fetchConnectorSettings } = await import('./lib/replit-connector');
    const settings = await fetchConnectorSettings('twilio');
    const fromConnector = settings?.auth_token;
    if (typeof fromConnector === "string" && fromConnector.length > 0) {
      return fromConnector;
    }
  } catch {
    // Connector ikke koblet — fortsett til env-fallback.
  }
  const fromEnv = process.env.TWILIO_AUTH_TOKEN;
  return typeof fromEnv === "string" && fromEnv.length > 0 ? fromEnv : null;
}

async function getFromNumber() {
  const { phoneNumber } = await getCredentials();
  return phoneNumber;
}

// Task #452 — generisk SMS-send for cross-channel og marketing-flows.
// Returnerer ok/feil. `body` brukes uten template-rendering.
export async function sendGenericSms(params: {
  to: string;
  body: string;
  recipientName?: string;
  type?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  // Task #486 — front-id for tenant-billing-måling.
  frontId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  // Task #643 — test-injection-seam. Integrasjonstester for
  // automation-runtime installerer en stub via test-stubs-registret
  // for å unngå å sende ekte SMS. No-op i produksjon.
  //
  // Vi catch-er BARE selve dynamiske importen — hvis modulen mangler
  // (f.eks. i en lean prod-bundle) faller vi trygt tilbake til ekte
  // Twilio-stien. Når stuben først er hentet og kalt, skal en feil i
  // selve stub-kallet bli kastet videre slik at testen tydelig viser
  // at stub-en feilet (i stedet for å maskere feilen og late som om
  // SMS-en faktisk gikk gjennom Twilio).
  let stub: ReturnType<typeof import("./services/automation/test-stubs").getRuntimeStub<"sms">> = null;
  try {
    const mod = await import("./services/automation/test-stubs");
    stub = mod.getRuntimeStub("sms");
  } catch { /* registry-modulen kunne ikke lastes — fall through */ }
  if (stub) {
    return await stub({
      to: params.to,
      body: params.body,
      type: params.type,
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
      frontId: params.frontId,
    });
  }
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    if (!fromNumber) return { ok: false, error: "Twilio from-number ikke konfigurert" };
    const toFormatted = formatNorwegianPhone(params.to);
    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      console.warn(`[OUTBOUND BLOCKED] SMS (generic) ikke sendt (dev-modus) → ${toFormatted}`);
      await logSms({
        type: params.type ?? "marketing_generic",
        recipientAddress: toFormatted,
        recipientName: params.recipientName,
        senderAddress: fromNumber,
        textContent: params.body,
        status: "blocked_dev",
        relatedEntityType: params.relatedEntityType,
        relatedEntityId: params.relatedEntityId,
      });
      return { ok: true };
    }
    const sent = await client.messages.create({ body: params.body, from: fromNumber, to: toFormatted });
    await logSms({
      type: params.type ?? "marketing_generic",
      recipientAddress: toFormatted,
      recipientName: params.recipientName,
      senderAddress: fromNumber,
      textContent: params.body,
      status: "sent",
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
    });
    if (params.frontId) {
      try {
        const segs = sent?.numSegments ? Number(sent.numSegments) : 1;
        const { recordUsage } = await import("./services/tenant-billing/meters");
        await recordUsage(params.frontId, "sms", segs > 0 ? segs : 1);
      } catch { /* ignore */ }
    }
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, error: msg };
  }
}

export function formatNorwegianPhone(phone: string): string {
  let cleaned = phone.replace(/\s+/g, '').replace(/[^+\d]/g, '');
  if (cleaned.startsWith('00')) cleaned = '+' + cleaned.slice(2);
  if (!cleaned.startsWith('+')) {
    if (cleaned.startsWith('47')) cleaned = '+' + cleaned;
    else cleaned = '+47' + cleaned;
  }
  return cleaned;
}

async function logSms(data: { type: string; recipientAddress: string; recipientName?: string; senderAddress: string; textContent: string; status: string; errorMessage?: string; relatedEntityType?: string; relatedEntityId?: string; metadata?: Record<string, unknown> | null }): Promise<void> {
  try {
    const { storage } = await import('./storage');
    await storage.createCommunicationLog({
      channel: "sms",
      type: data.type,
      recipientAddress: data.recipientAddress,
      recipientName: data.recipientName || null,
      senderAddress: data.senderAddress,
      subject: null,
      textContent: data.textContent,
      status: data.status,
      errorMessage: data.errorMessage || null,
      relatedEntityType: data.relatedEntityType || null,
      relatedEntityId: data.relatedEntityId || null,
      metadata: data.metadata ?? null,
    });
  } catch (err) {
    console.error('[CommLog] Failed to log SMS:', err);
  }
}

export async function sendLoginCodeSMS(phone: string, code: string): Promise<boolean> {
  const toNumber = formatNorwegianPhone(phone);
  const sanitizedCode = code.replace(/[^0-9]/g, "");
  const { resolveFrontBrand } = await import("./services/front-brand");
  const brand = await resolveFrontBrand();
  const body = `Din innloggingskode til Min side hos ${brand.brandName}: ${sanitizedCode}. Koden er gyldig i 10 minutter.`;
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    const sent = await sendTwilioMessageWithLog({
      client, body, from: fromNumber, to: toNumber,
      type: "customer_portal_login_code",
      relatedEntityType: "customer_portal",
    });
    await logSms({ type: "customer_portal_login_code", recipientAddress: toNumber, senderAddress: fromNumber, textContent: body, status: sent.status, relatedEntityType: "customer_portal", metadata: { providerSid: sent.sid } });
    console.log(`[SMS] Login code sent to ${toNumber}`);
    return true;
  } catch (error) {
    await logSms({ type: "customer_portal_login_code", recipientAddress: toNumber, senderAddress: "unknown", textContent: body, status: "failed", errorMessage: error instanceof Error ? error.message : String(error), relatedEntityType: "customer_portal" });
    console.error("[SMS] Failed to send login code:", error);
    return false;
  }
}

export async function sendOrderConfirmationSMS(
  phone: string,
  firstName: string,
  orderNumber: string,
  minSideUrl: string,
  // Task #950 — valgfri pris-kontekst slik at SMS-en kan vise totalen i
  // valutaen kunden valgte i kassen, med NOK i parantes (samme mønster
  // som ordre-bekreftelses-eposten). Når `totalPrice` mangler beholder
  // SMS-en sin opprinnelige form uten beløpsfragment.
  priceCtx?: {
    totalPrice: number;
    displayCurrency?: string | null;
    displayLocale?: string | null;
    currencyRates?: import("@shared/lib/money").RatesTable;
  },
): Promise<boolean> {
  const toNumber = formatNorwegianPhone(phone);
  const safeName = firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '');
  let totalFragment = "";
  if (priceCtx) {
    const { formatOrderEmailPrice } = await import("./services/order-currency-format");
    const formatted = formatOrderEmailPrice({
      amountKr: priceCtx.totalPrice,
      baseCurrency: "NOK",
      baseLocale: "nb-NO",
      displayCurrency: priceCtx.displayCurrency ?? null,
      displayLocale: priceCtx.displayLocale ?? null,
      rates: priceCtx.currencyRates ?? {},
    });
    totalFragment = ` Total: ${formatted}.`;
  }
  const body = `Takk for bestillingen, ${safeName}! Ordre ${orderNumber} er mottatt.${totalFragment} På Min side kan du endre dato, hoppe over, pause eller kansellere abonnementet: ${minSideUrl}`;
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    const sent = await sendTwilioMessageWithLog({
      client, body, from: fromNumber, to: toNumber,
      type: "order_confirmation_sms",
      relatedEntityType: "order",
      relatedEntityId: orderNumber,
    });
    await logSms({ type: "order_confirmation_sms", recipientAddress: toNumber, recipientName: firstName, senderAddress: fromNumber, textContent: body, status: sent.status, relatedEntityType: "order", relatedEntityId: orderNumber, metadata: { providerSid: sent.sid } });
    return true;
  } catch (error) {
    await logSms({ type: "order_confirmation_sms", recipientAddress: toNumber, recipientName: firstName, senderAddress: "unknown", textContent: body, status: "failed", errorMessage: error instanceof Error ? error.message : String(error), relatedEntityType: "order", relatedEntityId: orderNumber });
    console.error("[SMS] Failed to send order confirmation SMS:", error);
    return false;
  }
}

export async function sendCustomerPortalActionSMS(phone: string, message: string, type: string): Promise<boolean> {
  const toNumber = formatNorwegianPhone(phone);
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    const sent = await sendTwilioMessageWithLog({
      client, body: message, from: fromNumber, to: toNumber,
      type,
      relatedEntityType: "customer_portal",
    });
    await logSms({ type, recipientAddress: toNumber, senderAddress: fromNumber, textContent: message, status: sent.status, relatedEntityType: "customer_portal", metadata: { providerSid: sent.sid } });
    return true;
  } catch (error) {
    await logSms({ type, recipientAddress: toNumber, senderAddress: "unknown", textContent: message, status: "failed", errorMessage: error instanceof Error ? error.message : String(error), relatedEntityType: "customer_portal" });
    console.error("[SMS] Failed to send portal action SMS:", error);
    return false;
  }
}

export async function sendAbandonedCartSMS(phone: string, firstName: string, recoveryUrl: string): Promise<boolean> {
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    const toNumber = formatNorwegianPhone(phone);
    const body = `Hei ${firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '')}! Din ${(await (await import('./services/front-brand')).resolveFrontBrand()).brandName}-bestilling venter. Fullfør her: ${recoveryUrl}`;
    
    const sent = await sendTwilioMessageWithLog({
      client, body, from: fromNumber, to: toNumber,
      type: "abandoned_cart_sms",
      relatedEntityType: "abandoned_cart",
    });
    await logSms({ type: "abandoned_cart_sms", recipientAddress: toNumber, recipientName: firstName, senderAddress: fromNumber, textContent: body, status: sent.status, relatedEntityType: "abandoned_cart", metadata: { providerSid: sent.sid } });
    console.log(`[SMS] Abandoned cart SMS sent to ${toNumber}`);
    return true;
  } catch (error) {
    const toNumber = formatNorwegianPhone(phone);
    const body = `Hei ${firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '')}! Din ${(await (await import('./services/front-brand')).resolveFrontBrand()).brandName}-bestilling venter. Fullfør her: ${recoveryUrl}`;
    await logSms({ type: "abandoned_cart_sms", recipientAddress: toNumber, recipientName: firstName, senderAddress: "unknown", textContent: body, status: "failed", errorMessage: error instanceof Error ? error.message : String(error), relatedEntityType: "abandoned_cart" });
    console.error('[SMS] Failed to send abandoned cart SMS:', error);
    return false;
  }
}

// Task #437 — generisk admin-varsel for driftskø-overvåker. Bruker
// `kindLabel` som communication-log-type-suffix slik at vi kan filtrere på
// hvilken type drifts-alarm som ble sendt.
export async function sendDriftskoAlertSms(
  phone: string,
  body: string,
  kindLabel: string,
): Promise<boolean> {
  const toNumber = formatNorwegianPhone(phone);
  const type = `driftsko_alert_${kindLabel}`;
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    const sent = await sendTwilioMessageWithLog({
      client, body, from: fromNumber, to: toNumber,
      type,
      relatedEntityType: "driftsko_alert",
    });
    await logSms({
      type,
      recipientAddress: toNumber,
      senderAddress: fromNumber,
      textContent: body,
      status: sent.status,
      relatedEntityType: "driftsko_alert",
      metadata: { providerSid: sent.sid },
    });
    return true;
  } catch (error) {
    await logSms({
      type,
      recipientAddress: toNumber,
      senderAddress: "unknown",
      textContent: body,
      status: "failed",
      errorMessage: error instanceof Error ? error.message : String(error),
      relatedEntityType: "driftsko_alert",
    });
    console.error('[SMS] Failed to send driftskø alert SMS:', error);
    return false;
  }
}
