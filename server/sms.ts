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

function formatNorwegianPhone(phone: string): string {
  let cleaned = phone.replace(/\s+/g, '').replace(/[^+\d]/g, '');
  if (cleaned.startsWith('00')) cleaned = '+' + cleaned.slice(2);
  if (!cleaned.startsWith('+')) {
    if (cleaned.startsWith('47')) cleaned = '+' + cleaned;
    else cleaned = '+47' + cleaned;
  }
  return cleaned;
}

export async function sendAbandonedCartSMS(phone: string, firstName: string, recoveryUrl: string): Promise<boolean> {
  try {
    const client = await getTwilioClient();
    const fromNumber = await getFromNumber();
    const toNumber = formatNorwegianPhone(phone);
    
    await client.messages.create({
      body: `Hei ${firstName.replace(/[^a-zA-ZæøåÆØÅ0-9\s]/g, '')}! Din Royal Tan-bestilling venter. Fullfør her: ${recoveryUrl}`,
      from: fromNumber,
      to: toNumber,
    });
    console.log(`[SMS] Abandoned cart SMS sent to ${toNumber}`);
    return true;
  } catch (error) {
    console.error('[SMS] Failed to send abandoned cart SMS:', error);
    return false;
  }
}
