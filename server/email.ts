import { Resend } from 'resend';

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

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
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=resend',
    {
      headers: {
        'Accept': 'application/json',
        'X-Replit-Token': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  if (!connectionSettings || !connectionSettings.settings.api_key) {
    throw new Error('Resend not connected');
  }
  return { apiKey: connectionSettings.settings.api_key, fromEmail: connectionSettings.settings.from_email };
}

async function getResendClient() {
  const { apiKey, fromEmail } = await getCredentials();
  return { client: new Resend(apiKey), fromEmail };
}

export async function sendFraudAlert(order: {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  fraudScore: number;
  fraudFlags: string | null;
  orderValue: number;
  createdAt: Date | string;
}, adminEmail: string): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const flags = order.fraudFlags ? JSON.parse(order.fraudFlags) : [];
    const flagsList = flags.map((f: string) => `<li style="color:#dc2626;margin:4px 0">${escapeHtml(f)}</li>`).join('');
    
    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: adminEmail,
      subject: `⚠️ Svindelvarsel: Ordre holdt (Score: ${order.fraudScore}/100)`,
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">⚠️ Svindelvarsel</h1>
            <p style="color:#999;margin:8px 0">Royal Tan Fraud Engine</p>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;border-left:4px solid #dc2626;margin-bottom:16px">
            <h2 style="color:#fff;margin:0 0 12px">Ordre holdt automatisk</h2>
            <table style="width:100%;color:#ccc">
              <tr><td style="padding:4px 0;color:#999">Ordre-ID:</td><td style="padding:4px 0">${order.id}</td></tr>
              <tr><td style="padding:4px 0;color:#999">Kunde:</td><td style="padding:4px 0">${escapeHtml(order.firstName)} ${escapeHtml(order.lastName)}</td></tr>
              <tr><td style="padding:4px 0;color:#999">Telefon:</td><td style="padding:4px 0">${escapeHtml(order.phone)}</td></tr>
              <tr><td style="padding:4px 0;color:#999">E-post:</td><td style="padding:4px 0">${escapeHtml(order.email)}</td></tr>
              <tr><td style="padding:4px 0;color:#999">Beløp:</td><td style="padding:4px 0;color:#D4AF37;font-weight:bold">${order.orderValue} kr</td></tr>
              <tr><td style="padding:4px 0;color:#999">Svindelscore:</td><td style="padding:4px 0;color:#dc2626;font-weight:bold;font-size:18px">${order.fraudScore}/100</td></tr>
            </table>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px">
            <h3 style="color:#dc2626;margin:0 0 8px">Utløsende flagg:</h3>
            <ul style="padding-left:20px;margin:0">${flagsList}</ul>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#999;font-size:14px">Logg inn på admin-panelet for å godkjenne eller avvise ordren.</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Fraud alert sent for order ${order.id}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send fraud alert:', error);
    return false;
  }
}

export async function sendOrderPendingEmail(customerEmail: string, firstName: string): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    
    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: customerEmail,
      subject: 'Vi har mottatt bestillingen din — Royal Tan',
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
            <p style="color:#999;margin:8px 0">Gylden hud fra innsiden</p>
          </div>
          <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
            <h2 style="color:#fff;margin:0 0 12px">Hei ${escapeHtml(firstName)}!</h2>
            <p style="color:#ccc;line-height:1.6">Takk for din bestilling! Vi har mottatt den og behandler den nå.</p>
            <p style="color:#ccc;line-height:1.6">Du vil motta en bekreftelse på e-post så snart bestillingen er klargjort for sending.</p>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;border-left:4px solid #D4AF37">
            <p style="color:#ccc;margin:0">Har du spørsmål? Kontakt oss på <a href="mailto:kontakt@royaltan.no" style="color:#D4AF37">kontakt@royaltan.no</a></p>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#666;font-size:12px">Royal Tan — Betakaroten for en naturlig, gylden glød</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Order pending email sent to ${customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send order pending email:', error);
    return false;
  }
}

export async function sendReviewEmail(params: {
  adminEmail: string;
  articleTitle: string;
  articleExcerpt: string;
  publishDate: string;
  magicLinkUrl: string;
  sectionCount: number;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    
    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: params.adminEmail,
      subject: `Ny artikkel klar for gjennomgang: ${params.articleTitle}`,
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
            <p style="color:#999;margin:8px 0">Innholdsproduksjon</p>
          </div>
          <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
            <h2 style="color:#fff;margin:0 0 12px">Ny artikkel klar for gjennomgang</h2>
            <table style="width:100%;color:#ccc">
              <tr><td style="padding:6px 0;color:#999;width:120px">Tittel:</td><td style="padding:6px 0;font-weight:bold;color:#D4AF37">${escapeHtml(params.articleTitle)}</td></tr>
              <tr><td style="padding:6px 0;color:#999">Publiseres:</td><td style="padding:6px 0">${escapeHtml(params.publishDate)}</td></tr>
              <tr><td style="padding:6px 0;color:#999">Seksjoner:</td><td style="padding:6px 0">${params.sectionCount} seksjoner</td></tr>
            </table>
            <p style="color:#ccc;line-height:1.6;margin-top:16px">${escapeHtml(params.articleExcerpt)}</p>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px;border-left:4px solid #D4AF37">
            <p style="color:#ccc;margin:0 0 8px">Du kan gi tilbakemelding per seksjon - kommentere direkte på overskrifter, avsnitt og bilder.</p>
            <p style="color:#999;font-size:13px;margin:0">Artikkelen publiseres automatisk kl 07:00 dersom den er godkjent.</p>
          </div>
          <div style="text-align:center;margin:24px 0">
            <a href="${params.magicLinkUrl}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Gjennomgang artikkel</a>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#666;font-size:12px">Denne lenken utloper om 72 timer. Ikke del den med andre.</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Review email sent for article: ${params.articleTitle}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send review email:', error);
    return false;
  }
}

export async function sendContentPlanReadyEmail(params: {
  adminEmail: string;
  monthName: string;
  year: number;
  itemCount: number;
  pillarCount: number;
  researchCount: number;
  adminUrl: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();

    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: params.adminEmail,
      subject: `Innholdsplan ${params.monthName} ${params.year} klar for godkjenning`,
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
            <p style="color:#999;margin:8px 0">Innholdsproduksjon</p>
          </div>
          <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
            <h2 style="color:#fff;margin:0 0 12px">Ny innholdsplan klar</h2>
            <p style="color:#ccc;line-height:1.6">Autopiloten har foreslatt en innholdsplan for <strong style="color:#D4AF37">${escapeHtml(params.monthName)} ${params.year}</strong>.</p>
            <table style="width:100%;color:#ccc;margin-top:16px">
              <tr><td style="padding:6px 0;color:#999;width:160px">Artikler totalt:</td><td style="padding:6px 0;font-weight:bold">${params.itemCount}</td></tr>
              <tr><td style="padding:6px 0;color:#999">Kjerneord (pillar):</td><td style="padding:6px 0">${params.pillarCount}</td></tr>
              <tr><td style="padding:6px 0;color:#999">Research-artikler:</td><td style="padding:6px 0">${params.researchCount}</td></tr>
            </table>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px;border-left:4px solid #D4AF37">
            <p style="color:#ccc;margin:0">Ingen artikler genereres for du har godkjent planen. Du kan fjerne, endre, eller legge til artikler.</p>
          </div>
          <div style="text-align:center;margin:24px 0">
            <a href="${params.adminUrl}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Se og godkjenn planen</a>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#666;font-size:12px">Royal Tan — Automatisk innholdsproduksjon</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Content plan ready email sent for ${params.monthName} ${params.year}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send content plan ready email:', error);
    return false;
  }
}

export async function sendAbandonedCartEmail(cart: {
  email: string;
  firstName: string;
  phone: string;
  recoveryToken: string;
}, baseUrl: string): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const recoveryLink = `${baseUrl}/bestill?recover=${cart.recoveryToken}`;
    
    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: cart.email,
      subject: 'Fullfør din Royal Tan-bestilling',
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
            <p style="color:#999;margin:8px 0">Gylden hud fra innsiden</p>
          </div>
          <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
            <h2 style="color:#fff;margin:0 0 12px">Hei ${escapeHtml(cart.firstName)}!</h2>
            <p style="color:#ccc;line-height:1.6">Vi la merke til at du ikke fullførte bestillingen din. Din Royal Tan venter fortsatt på deg!</p>
            <p style="color:#ccc;line-height:1.6">Klikk knappen under for å fortsette der du slapp:</p>
          </div>
          <div style="text-align:center;margin:24px 0">
            <a href="${recoveryLink}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Fullfør bestillingen →</a>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#666;font-size:12px">Hvis du ikke startet en bestilling hos oss, kan du se bort fra denne e-posten.</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Abandoned cart email sent to ${cart.email}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send abandoned cart email:', error);
    return false;
  }
}

export async function sendAdSyncErrorEmail(platform: string, errorMsg: string, consecutiveErrors: number): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const adminEmail = process.env.ADMIN_EMAIL || 'andre@hefnerholdings.com';

    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: adminEmail,
      subject: `[Advarsel] ${platform} annonse-sync feilet ${consecutiveErrors}x`,
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px">
          <h2 style="color:#dc2626">Annonse-sync feil: ${escapeHtml(platform)}</h2>
          <p>Sync mot ${escapeHtml(platform)} har feilet <strong>${consecutiveErrors} ganger på rad</strong>.</p>
          <p><strong>Feilmelding:</strong></p>
          <pre style="background:#f5f5f5;padding:12px;border-radius:8px;font-size:13px;overflow-x:auto">${escapeHtml(errorMsg)}</pre>
          <p style="color:#666;font-size:13px;margin-top:16px">Sjekk API-nøklene i admin-panelet under Markedsføring → Plattformtilkoblinger.</p>
        </div>
      `,
    });

    console.log(`[Email] Ad sync error alert sent for ${platform}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send ad sync error email:', error);
    return false;
  }
}

export async function sendPortalAlertEmail(params: {
  recipientEmail: string;
  recipientName: string;
  campaignName: string;
  kpiType: string;
  actualValue: number;
  threshold: number;
  operator: string;
  alertLevel: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();

    const levelColors: Record<string, string> = {
      kritisk: "#dc2626",
      advarsel: "#f59e0b",
      info: "#3b82f6",
    };
    const levelLabels: Record<string, string> = {
      kritisk: "KRITISK",
      advarsel: "ADVARSEL",
      info: "INFO",
    };
    const color = levelColors[params.alertLevel] || "#3b82f6";
    const label = levelLabels[params.alertLevel] || "INFO";
    const operatorLabel = params.operator === "over" ? "over" : "under";

    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: params.recipientEmail,
      subject: `[${label}] ${params.kpiType.toUpperCase()} ${operatorLabel} terskel — ${params.campaignName}`,
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">Royal Tan Portal</h1>
            <p style="color:#999;margin:8px 0">KPI-varsel</p>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;border-left:4px solid ${color};margin-bottom:16px">
            <h2 style="color:${color};margin:0 0 12px;font-size:16px">${label}: ${params.kpiType.toUpperCase()} ${operatorLabel} terskel</h2>
            <table style="width:100%;color:#ccc">
              <tr><td style="padding:4px 0;color:#999">Kampanje:</td><td style="padding:4px 0">${escapeHtml(params.campaignName)}</td></tr>
              <tr><td style="padding:4px 0;color:#999">KPI:</td><td style="padding:4px 0;font-weight:bold">${params.kpiType.toUpperCase()}</td></tr>
              <tr><td style="padding:4px 0;color:#999">Faktisk verdi:</td><td style="padding:4px 0;color:${color};font-weight:bold;font-size:18px">${params.actualValue}</td></tr>
              <tr><td style="padding:4px 0;color:#999">Terskel:</td><td style="padding:4px 0">${operatorLabel} ${params.threshold}</td></tr>
            </table>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#999;font-size:14px">Logg inn på portalen for mer detaljer.</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Portal alert sent to ${params.recipientEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send portal alert:', error);
    return false;
  }
}

export async function sendReviewRequestEmail(params: {
  customerEmail: string;
  firstName: string;
  reviewUrl: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();

    await client.emails.send({
      from: fromEmail || 'Royal Tan <noreply@betakaroten.plus>',
      to: params.customerEmail,
      subject: 'Hvordan var opplevelsen din med Royal Tan? 🌟',
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
          <div style="text-align:center;margin-bottom:24px">
            <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
            <p style="color:#999;margin:8px 0">Gylden hud fra innsiden</p>
          </div>
          <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
            <h2 style="color:#fff;margin:0 0 12px">Hei ${escapeHtml(params.firstName)}!</h2>
            <p style="color:#ccc;line-height:1.6">Vi håper du er fornøyd med Royal Tan! Nå som du har brukt produktet en stund, vil vi gjerne høre hva du synes.</p>
            <p style="color:#ccc;line-height:1.6">Din tilbakemelding hjelper andre kunder med å ta riktig valg — og som takk sender vi deg en <strong style="color:#D4AF37">rabattkode på 100 kr</strong>, uansett om anmeldelsen er positiv eller negativ. Vi ber bare om at den er saklig og beskriver din ærlige opplevelse.</p>
          </div>
          <div style="text-align:center;margin:24px 0">
            <a href="${params.reviewUrl}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Skriv din anmeldelse</a>
          </div>
          <div style="background:#2a2a3e;padding:16px;border-radius:8px;border-left:4px solid #D4AF37;margin-bottom:16px">
            <p style="color:#ccc;margin:0;font-size:14px">Det tar kun 2 minutter — og skjemaet er forhåndsutfylt med dine opplysninger.</p>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#666;font-size:12px">Royal Tan — Betakaroten for en naturlig, gylden glød</p>
            <p style="color:#555;font-size:11px;margin-top:8px">Denne e-posten ble sendt fordi du har bestilt fra Royal Tan.</p>
          </div>
        </div>
      `,
    });
    console.log(`[Email] Review request email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send review request email:', error);
    return false;
  }
}
