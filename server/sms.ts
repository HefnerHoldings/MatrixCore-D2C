import twilio from 'twilio';

// Twilio integration - connection:conn_twilio
let connectionSettings: any;

async function getCredentials() {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY 
    ? 'repl ' + process.env.REPL_IDENTITY 
    : process.env.WEB_REPL_RENEWAL 
    ? 'depl ' + process.env.WEB_REPL_RENEWAL 
    : null;

  if (!xReplitToken) {
    throw new Error('X_REPLIT_TOKEN not found');
  }

  connectionSettings = await fetch(
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=twilio',
    {
      headers: {
        'Accept': 'application/json',
        'X_REPLIT_TOKEN': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  if (!connectionSettings || !connectionSettings.settings.account_sid || !connectionSettings.settings.api_key || !connectionSettings.settings.api_key_secret) {
    throw new Error('Twilio not connected');
  }
  return {
    accountSid: connectionSettings.settings.account_sid,
    apiKey: connectionSettings.settings.api_key,
    apiKeySecret: connectionSettings.settings.api_key_secret,
    phoneNumber: connectionSettings.settings.phone_number,
  };
}

async function getTwilioClient() {
  const { accountSid, apiKey, apiKeySecret } = await getCredentials();
  return twilio(apiKey, apiKeySecret, { accountSid });
}

async function getFromNumber() {
  const { phoneNumber } = await getCredentials();
  return phoneNumber;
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

async function logSms(data: { type: string; recipientAddress: string; recipientName?: string; senderAddress: string; textContent: string; status: string; errorMessage?: string; relatedEntityType?: string; relatedEntityId?: string }): Promise<void> {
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
      metadata: null,
    });
  } catch (err) {
    console.error('[CommLog] Failed to log SMS:', err);
  }
}

export async function sendLoginCodeSMS(phone: string, code: string): Promise<boolean> {
  const toNumber = formatNorwegianPhone(phone);
  const sanitizedCode = code.replace(/[^0-9]/g, "");
  const body = `Din innloggingskode til Min side hos Royal Tan: ${sanitizedCode}. Koden er gyldig i 10 minutter.`;
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    await client.messages.create({ body, from: fromNumber, to: toNumber });
    await logSms({ type: "customer_portal_login_code", recipientAddress: toNumber, senderAddress: fromNumber, textContent: body, status: "sent", relatedEntityType: "customer_portal" });
    console.log(`[SMS] Login code sent to ${toNumber}`);
    return true;
  } catch (error) {
    await logSms({ type: "customer_portal_login_code", recipientAddress: toNumber, senderAddress: "unknown", textContent: body, status: "failed", errorMessage: error instanceof Error ? error.message : String(error), relatedEntityType: "customer_portal" });
    console.error("[SMS] Failed to send login code:", error);
    return false;
  }
}

export async function sendOrderConfirmationSMS(phone: string, firstName: string, orderNumber: string, minSideUrl: string): Promise<boolean> {
  const toNumber = formatNorwegianPhone(phone);
  const safeName = firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '');
  const body = `Takk for bestillingen, ${safeName}! Ordre ${orderNumber} er mottatt. På Min side kan du endre dato, hoppe over, pause eller kansellere abonnementet: ${minSideUrl}`;
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    await client.messages.create({ body, from: fromNumber, to: toNumber });
    await logSms({ type: "order_confirmation_sms", recipientAddress: toNumber, recipientName: firstName, senderAddress: fromNumber, textContent: body, status: "sent", relatedEntityType: "order", relatedEntityId: orderNumber });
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
    await client.messages.create({ body: message, from: fromNumber, to: toNumber });
    await logSms({ type, recipientAddress: toNumber, senderAddress: fromNumber, textContent: message, status: "sent", relatedEntityType: "customer_portal" });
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
    const body = `Hei ${firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '')}! Din Royal Tan-bestilling venter. Fullfør her: ${recoveryUrl}`;
    
    await client.messages.create({ body, from: fromNumber, to: toNumber });
    await logSms({ type: "abandoned_cart_sms", recipientAddress: toNumber, recipientName: firstName, senderAddress: fromNumber, textContent: body, status: "sent", relatedEntityType: "abandoned_cart" });
    console.log(`[SMS] Abandoned cart SMS sent to ${toNumber}`);
    return true;
  } catch (error) {
    const toNumber = formatNorwegianPhone(phone);
    const body = `Hei ${firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '')}! Din Royal Tan-bestilling venter. Fullfør her: ${recoveryUrl}`;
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
    await client.messages.create({ body, from: fromNumber, to: toNumber });
    await logSms({
      type,
      recipientAddress: toNumber,
      senderAddress: fromNumber,
      textContent: body,
      status: "sent",
      relatedEntityType: "driftsko_alert",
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
