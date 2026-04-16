import { Resend } from 'resend';
import type { InsertCommunicationLog } from '@shared/schema';

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function logCommunication(data: InsertCommunicationLog): Promise<void> {
  try {
    const { storage } = await import('./storage');
    await storage.createCommunicationLog(data);
  } catch (err) {
    console.error('[CommLog] Failed to log communication:', err);
  }
}

interface LogAndSendOptions {
  type: string;
  to: string;
  recipientName?: string;
  from: string;
  subject: string;
  html: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  metadata?: Record<string, unknown>;
}

async function logAndSend(client: Resend, options: LogAndSendOptions): Promise<void> {
  try {
    await client.emails.send({
      from: options.from,
      to: options.to,
      subject: options.subject,
      html: options.html,
    });
    await logCommunication({
      channel: "email",
      type: options.type,
      recipientAddress: options.to,
      recipientName: options.recipientName || null,
      senderAddress: options.from,
      subject: options.subject,
      htmlContent: options.html,
      status: "sent",
      relatedEntityType: options.relatedEntityType || null,
      relatedEntityId: options.relatedEntityId || null,
      metadata: options.metadata || null,
    });
  } catch (error) {
    await logCommunication({
      channel: "email",
      type: options.type,
      recipientAddress: options.to,
      recipientName: options.recipientName || null,
      senderAddress: options.from,
      subject: options.subject,
      htmlContent: options.html,
      status: "failed",
      errorMessage: error instanceof Error ? error.message : String(error),
      relatedEntityType: options.relatedEntityType || null,
      relatedEntityId: options.relatedEntityId || null,
      metadata: options.metadata || null,
    });
    throw error;
  }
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
    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = `⚠️ Svindelvarsel: Ordre holdt (Score: ${order.fraudScore}/100)`;
    const html = `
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
      `;
    await logAndSend(client, { type: "fraud_alert", to: adminEmail, from, subject, html, relatedEntityType: "order", relatedEntityId: order.id });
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
    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = 'Vi har mottatt bestillingen din — Royal Tan';
    const html = `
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
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px;border-left:4px solid #D4AF37">
            <p style="color:#D4AF37;margin:0 0 8px;font-weight:bold;font-size:14px">🎁 Vi setter pris på din mening!</p>
            <p style="color:#ccc;margin:0;font-size:13px;line-height:1.6">Etter at du har prøvd produktet, kan du dele din erfaring og motta en rabattkode på <strong style="color:#D4AF37">100 kr</strong>. Vi sender deg en invitasjon etter noen uker.</p>
          </div>
          <div style="background:#2a2a3e;padding:20px;border-radius:8px;border-left:4px solid #D4AF37">
            <p style="color:#ccc;margin:0">Har du spørsmål? Kontakt oss på <a href="mailto:kontakt@royaltan.no" style="color:#D4AF37">kontakt@royaltan.no</a></p>
          </div>
          <div style="text-align:center;margin-top:24px">
            <p style="color:#666;font-size:12px">Royal Tan — Betakaroten for en naturlig, gylden glød</p>
          </div>
        </div>
      `;
    await logAndSend(client, { type: "order_pending", to: customerEmail, recipientName: firstName, from, subject, html });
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
    
    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = `Ny artikkel klar for gjennomgang: ${params.articleTitle}`;
    const html = `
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
      `;
    await logAndSend(client, { type: "article_review", to: params.adminEmail, from, subject, html, relatedEntityType: "article" });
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

    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = `Innholdsplan ${params.monthName} ${params.year} klar for godkjenning`;
    const html = `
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
      `;
    await logAndSend(client, { type: "content_plan", to: params.adminEmail, from, subject, html });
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
    
    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = 'Fullfør din Royal Tan-bestilling';
    const html = `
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
      `;
    await logAndSend(client, { type: "abandoned_cart", to: cart.email, recipientName: cart.firstName, from, subject, html, relatedEntityType: "abandoned_cart" });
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

    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = `[Advarsel] ${platform} annonse-sync feilet ${consecutiveErrors}x`;
    const html = `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px">
          <h2 style="color:#dc2626">Annonse-sync feil: ${escapeHtml(platform)}</h2>
          <p>Sync mot ${escapeHtml(platform)} har feilet <strong>${consecutiveErrors} ganger på rad</strong>.</p>
          <p><strong>Feilmelding:</strong></p>
          <pre style="background:#f5f5f5;padding:12px;border-radius:8px;font-size:13px;overflow-x:auto">${escapeHtml(errorMsg)}</pre>
          <p style="color:#666;font-size:13px;margin-top:16px">Sjekk API-nøklene i admin-panelet under Markedsføring → Plattformtilkoblinger.</p>
        </div>
      `;
    await logAndSend(client, { type: "ad_sync_error", to: adminEmail, from, subject, html, metadata: { platform, consecutiveErrors } });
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

    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject = `[${label}] ${params.kpiType.toUpperCase()} ${operatorLabel} terskel — ${params.campaignName}`;
    const html = `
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
      `;
    await logAndSend(client, { type: "portal_alert", to: params.recipientEmail, recipientName: params.recipientName, from, subject, html, relatedEntityType: "campaign", metadata: { campaignName: params.campaignName, alertLevel: params.alertLevel } });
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

    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subject2 = `Hei ${escapeHtml(params.firstName)} — hvordan går det med gløden?`;
    const html2 = `
        <div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:16px">
          <div style="background:#1C1C1C;padding:28px 40px 20px;text-align:center">
            <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              <td align="center">
                <table cellpadding="0" cellspacing="0" border="0"><tr>
                  <td style="width:40px;height:1px;background:linear-gradient(to right,transparent,#D4AF37)"></td>
                  <td style="padding:0 12px">
                    <h1 style="margin:0;font-size:22px;letter-spacing:0.15em;font-weight:400;font-family:Georgia,serif">
                      <span style="color:#D4AF37">ROYAL</span> <span style="color:#fff">TAN</span>
                    </h1>
                  </td>
                  <td style="width:40px;height:1px;background:linear-gradient(to left,transparent,#D4AF37)"></td>
                </tr></table>
              </td>
            </tr></table>
            <p style="color:#777;margin:6px 0 0;font-size:9px;letter-spacing:0.3em;text-transform:uppercase">by Vita Pura</p>
          </div>
          <div style="background:#FAF8F5;padding:0 40px 28px;position:relative">
            <h2 style="color:#1C1C1C;margin:0 0 8px;padding-top:28px;font-size:24px;font-weight:400;font-family:Georgia,serif">
              Hei ${escapeHtml(params.firstName)}!
            </h2>
            <p style="color:#666;line-height:1.7;margin:0 0 24px;font-size:14px">
              Du har nå brukt Royal Tan en stund, og vi er nysgjerrige — hvordan går det med gløden? Din ærlige tilbakemelding betyr utrolig mye for oss, uansett om den er positiv eller negativ.
            </p>
            <div style="background:#fff;border-radius:12px;padding:24px 28px;border:1px solid #e8e4de;margin-bottom:20px;text-align:center">
              <p style="margin:0 0 14px;font-size:28px;letter-spacing:4px">⭐⭐⭐⭐⭐</p>
              <h3 style="color:#1C1C1C;margin:0 0 6px;font-size:18px;font-weight:600;font-family:Georgia,serif">
                Hvordan var opplevelsen din?
              </h3>
              <p style="color:#999;margin:0 0 16px;font-size:13px">
                Din tilbakemelding hjelper andre kunder
              </p>
              <a href="${params.reviewUrl}" style="display:inline-block;background:linear-gradient(135deg,#D4AF37,#E5C76B,#D4AF37);color:#1C1C1C;padding:13px 36px;border-radius:50px;text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0.03em">Skriv din anmeldelse</a>
              <p style="color:#aaa;margin:14px 0 0;font-size:12px">
                Det tar kun 2 minutter
              </p>
            </div>
            <div style="background:#1C1C1C;border-radius:12px;padding:20px 24px;margin-bottom:12px">
              <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
                <td style="width:44px;vertical-align:top">
                  <div style="width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#D4AF37,#E5C76B);text-align:center;line-height:44px;font-size:20px">🎁</div>
                </td>
                <td style="padding-left:16px;vertical-align:top">
                  <p style="color:#D4AF37;margin:0 0 2px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase">Tekstanmeldelse — 100 kr rabattkode</p>
                  <p style="color:#ccc;margin:0;font-size:13px;line-height:1.5">
                    Del din ærlige erfaring og motta en rabattkode på <strong style="color:#D4AF37">100 kr</strong> — uansett om den er positiv eller negativ.
                  </p>
                </td>
              </tr></table>
            </div>

            <div style="background:linear-gradient(135deg,#1C1C1C,#2a2a2a);border-radius:12px;padding:24px 28px">
              <p style="color:#D4AF37;margin:0 0 16px;font-size:13px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;text-align:center">
                Vår takk til deg
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                <td width="33%" style="padding:0 6px;text-align:center;vertical-align:top">
                  <div style="background:rgba(212,175,55,0.08);border-radius:10px;padding:16px 10px;border:1px solid rgba(212,175,55,0.15)">
                    <p style="color:#D4AF37;margin:0 0 4px;font-size:20px;font-weight:700;font-family:Georgia,serif">100 kr</p>
                    <p style="color:#999;margin:0;font-size:10px;line-height:1.4;text-transform:uppercase;letter-spacing:0.05em">Tekst + bilder</p>
                  </div>
                </td>
                <td width="33%" style="padding:0 6px;text-align:center;vertical-align:top">
                  <div style="background:rgba(212,175,55,0.08);border-radius:10px;padding:16px 10px;border:1px solid rgba(212,175,55,0.15)">
                    <p style="color:#D4AF37;margin:0 0 4px;font-size:20px;font-weight:700;font-family:Georgia,serif">500 kr</p>
                    <p style="color:#999;margin:0;font-size:10px;line-height:1.4;text-transform:uppercase;letter-spacing:0.05em">Videoanmeldelse</p>
                  </div>
                </td>
                <td width="33%" style="padding:0 6px;text-align:center;vertical-align:top">
                  <div style="background:rgba(212,175,55,0.08);border-radius:10px;padding:16px 10px;border:1px solid rgba(212,175,55,0.15)">
                    <p style="color:#D4AF37;margin:0 0 4px;font-size:20px;font-weight:700;font-family:Georgia,serif">5 000 kr</p>
                    <p style="color:#999;margin:0;font-size:10px;line-height:1.4;text-transform:uppercase;letter-spacing:0.05em">Intervju*</p>
                  </div>
                </td>
              </tr></table>
              <p style="color:#666;margin:14px 0 0;font-size:11px;text-align:center;line-height:1.5">
                *Eller 1 års gratis forbruk av valgfritt Vita Pura / Virena-produkt
              </p>
            </div>
            <div style="background:#1C1C1C;border-radius:12px;padding:20px 24px">
              <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
                <td style="width:44px;vertical-align:top">
                  <div style="width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#D4AF37,#E5C76B);text-align:center;line-height:44px;font-size:20px">🎬</div>
                </td>
                <td style="padding-left:16px;vertical-align:top">
                  <p style="color:#D4AF37;margin:0 0 2px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase">Videoanmeldelse — 500 kr gavekort</p>
                  <p style="color:#ccc;margin:0 0 8px;font-size:13px;line-height:1.5">
                    Lag en kort videoanmeldelse og motta et gavekort på <strong style="color:#D4AF37">500 kr</strong> hos Vita Pura & Virena!
                  </p>
                  <a href="${process.env.SITE_URL || 'https://betakaroten.plus'}/videoomtale" style="color:#D4AF37;font-size:12px;text-decoration:underline">Les mer og last opp video →</a>
                </td>
              </tr></table>
            </div>
          </div>

          <div style="background:#1C1C1C;padding:20px 40px 24px">
            <div style="border-top:1px solid #2a2a2a;padding-top:14px;text-align:center">
              <p style="color:#555;font-size:11px;margin:0 0 8px">
                Denne e-posten ble sendt fordi du er kunde hos Royal Tan.
              </p>
              <p style="color:#666;font-size:11px;margin:0">
                <a href="https://betakaroten.plus/integritetspolicy" style="color:#666;text-decoration:none">Personvern</a> &middot;
                <a href="https://betakaroten.plus/vilkar" style="color:#666;text-decoration:none">Vilkår</a> &middot;
                <a href="https://betakaroten.plus/angrerett-retur" style="color:#666;text-decoration:none">Avmeld</a>
              </p>
              <p style="color:#444;font-size:10px;margin:12px 0 0">&copy; 2026 Royal Tan &mdash; Vita Pura AS</p>
            </div>
          </div>
        </div>
      `;
    await logAndSend(client, { type: "review_request", to: params.customerEmail, recipientName: params.firstName, from, subject: subject2, html: html2 });
    console.log(`[Email] Review request email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send review request email:', error);
    return false;
  }
}

export async function sendOrderConfirmationEmail(params: {
  customerEmail: string;
  firstName: string;
  orderNumber: string;
  productName: string;
  productDescription: string;
  productPrice: number;
  shippingPrice: number;
  totalPrice: number;
  subscriptionInfo?: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();

    const subscriptionBlock = params.subscriptionInfo ? `
      <div style="margin-bottom:30px">
        <h3 style="margin:0 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:0.05em;color:#1C1C1C;font-weight:600">Ditt abonnement</h3>
        <div style="font-size:13px;color:#666;line-height:1.6">
          <p style="margin:0 0 8px">${escapeHtml(params.subscriptionInfo)}</p>
          <p style="margin:0 0 8px"><strong style="color:#1C1C1C">Levering:</strong> Rett i postkassen innen 1-2 uker.</p>
          <p style="margin:0"><strong style="color:#1C1C1C">Ingen bindingstid.</strong> Kontakt kundeservice innen 14 dager etter fakturadato for å avslutte. Du har også 14 dagers angrerett på første forsendelse.</p>
        </div>
      </div>
    ` : '';

    const from = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subjectOC = `Takk for din bestilling, ${escapeHtml(params.firstName)}!`;
    const htmlOC = `
        <div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:8px;background:#fff">
          <div style="background:#1C1C1C;color:#fff;position:relative">
            <div style="padding:32px 40px 24px;text-align:center;position:relative;z-index:2">
              <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                <td align="center">
                  <table cellpadding="0" cellspacing="0" border="0"><tr>
                    <td style="width:40px;height:1px;background:linear-gradient(to right,transparent,#D4AF37)"></td>
                    <td style="padding:0 12px">
                      <h1 style="margin:0;font-size:22px;letter-spacing:0.15em;font-weight:400;font-family:Georgia,serif">
                        <span style="color:#D4AF37">ROYAL</span> <span style="color:#fff">TAN</span>
                      </h1>
                    </td>
                    <td style="width:40px;height:1px;background:linear-gradient(to left,transparent,#D4AF37)"></td>
                  </tr></table>
                </td>
              </tr></table>
              <p style="color:#777;margin:6px 0 0;font-size:9px;letter-spacing:0.3em;text-transform:uppercase">by Vita Pura</p>
            </div>
            <div style="padding:0 40px 30px;text-align:center">
              <h2 style="font-family:Georgia,serif;font-size:28px;margin:0 0 8px;font-weight:400;color:#fff">Takk for din bestilling</h2>
              <p style="margin:0;color:#D4AF37;font-size:13px;letter-spacing:0.05em;text-transform:uppercase">
                Ordre <span style="color:#fff">#${escapeHtml(params.orderNumber)}</span>
              </p>
            </div>
          </div>

          <div style="padding:40px;background:#fff">
            <p style="font-size:16px;margin:0 0 16px;color:#1C1C1C;line-height:1.5">
              Kjære ${escapeHtml(params.firstName)},<br><br>
              Vi har mottatt din bestilling, og pakken din vil snart bli gjort klar. Du vil snarlig motta en ordrebekreftelse på e-post.
            </p>

            <div style="margin:40px 0;border-top:1px solid #f0ebe3;padding-top:30px;padding-bottom:10px">
              <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                ${['Bestilt', 'Behandles', 'Sendes', 'Levert'].map((label, i) => `
                  <td width="25%" style="text-align:center;vertical-align:top">
                    <div style="width:24px;height:24px;border-radius:12px;margin:0 auto 8px;background:${i === 0 ? '#D4AF37' : '#fff'};border:2px solid ${i === 0 ? '#D4AF37' : '#f0ebe3'}"></div>
                    <p style="margin:0;font-size:10px;color:${i === 0 ? '#1C1C1C' : '#999'};text-transform:uppercase;letter-spacing:0.05em;font-weight:${i === 0 ? '600' : '400'}">${label}</p>
                  </td>
                `).join('')}
              </tr></table>
            </div>

            <div style="background:#FAF8F5;border-radius:8px;padding:24px;margin-bottom:30px;border:1px solid #f0ebe3">
              <h3 style="margin:0 0 20px;font-size:14px;text-transform:uppercase;letter-spacing:0.1em;color:#1C1C1C;border-bottom:1px solid #e8e4de;padding-bottom:12px">Ordresammendrag</h3>
              <div style="margin-bottom:20px">
                <p style="margin:0 0 4px;font-size:15px;font-weight:600;color:#1C1C1C;font-family:Georgia,serif">${escapeHtml(params.productName)}</p>
                <p style="margin:0 0 8px;font-size:13px;color:#666">${escapeHtml(params.productDescription)}</p>
                <p style="margin:0;font-size:14px;color:#1C1C1C">kr ${params.productPrice},-</p>
              </div>
              <div style="display:flex;justify-content:space-between;margin-bottom:12px;font-size:13px;color:#666">
                <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                  <td style="padding:4px 0;color:#666;font-size:13px">Frakt</td>
                  <td style="padding:4px 0;color:#666;font-size:13px;text-align:right">kr ${params.shippingPrice},-</td>
                </tr></table>
              </div>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e8e4de;padding-top:12px"><tr>
                <td style="padding-top:12px;font-size:16px;font-weight:600;color:#1C1C1C">Totalt</td>
                <td style="padding-top:12px;font-size:16px;font-weight:600;color:#C9A432;text-align:right">kr ${params.totalPrice},-</td>
              </tr></table>
            </div>

            ${subscriptionBlock}

            <div style="background:#1C1C1C;color:#fff;border-radius:8px;padding:24px;text-align:center">
              <h3 style="margin:0 0 12px;font-size:16px;font-family:Georgia,serif;font-weight:400;color:#D4AF37">Trenger du hjelp?</h3>
              <p style="margin:0 0 16px;font-size:13px;color:#aaa">Vårt kundesenter er åpent Mandag - Torsdag: 09:00 - 15:00</p>
              <p style="font-size:13px;margin:0">
                <a href="mailto:support@vitapura.com" style="color:#fff;text-decoration:none">support@vitapura.com</a>
                <span style="color:#555;margin:0 12px">|</span>
                <span style="color:#fff">Tlf: 37 00 59 23</span>
              </p>
            </div>
          </div>

          <div style="background:#FAF8F5;padding:24px 40px;text-align:center;border-top:1px solid #e8e4de">
            <p style="color:#999;font-size:11px;margin:0 0 8px;line-height:1.5">
              Denne e-posten ble sendt til deg i forbindelse med din bestilling hos Royal Tan.
            </p>
            <p style="color:#666;font-size:11px;margin:0 0 12px">
              <a href="https://betakaroten.plus/vilkar" style="color:#666;text-decoration:none">Kjøpsbetingelser</a> &middot;
              <a href="https://betakaroten.plus/integritetspolicy" style="color:#666;text-decoration:none">Personvern</a> &middot;
              <a href="https://betakaroten.plus/angrerett-retur" style="color:#666;text-decoration:none">Angrerett</a>
            </p>
            <p style="color:#999;font-size:10px;margin:0;text-transform:uppercase;letter-spacing:0.05em">&copy; 2026 Royal Tan &mdash; Vita Pura AS</p>
          </div>
        </div>
      `;
    await logAndSend(client, { type: "order_confirmation", to: params.customerEmail, recipientName: params.firstName, from, subject: subjectOC, html: htmlOC, relatedEntityType: "order", relatedEntityId: params.orderNumber });
    console.log(`[Email] Order confirmation email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send order confirmation email:', error);
    return false;
  }
}

export async function sendVideoApprovedEmail(params: {
  customerEmail: string;
  firstName: string;
  giftCardCode: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();

    const fromVA = fromEmail || 'Royal Tan <noreply@betakaroten.plus>';
    const subjectVA = 'Din videoanmeldelse er godkjent — Her er ditt gavekort på 500 kr! 🎬';
    const htmlVA = `
        <div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:16px">
          <div style="background:#1C1C1C;padding:28px 40px 20px;text-align:center">
            <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              <td align="center">
                <table cellpadding="0" cellspacing="0" border="0"><tr>
                  <td style="width:40px;height:1px;background:linear-gradient(to right,transparent,#D4AF37)"></td>
                  <td style="padding:0 12px">
                    <h1 style="margin:0;font-size:22px;letter-spacing:0.15em;font-weight:400;font-family:Georgia,serif">
                      <span style="color:#D4AF37">ROYAL</span> <span style="color:#fff">TAN</span>
                    </h1>
                  </td>
                  <td style="width:40px;height:1px;background:linear-gradient(to left,transparent,#D4AF37)"></td>
                </tr></table>
              </td>
            </tr></table>
            <p style="color:#777;margin:6px 0 0;font-size:9px;letter-spacing:0.3em;text-transform:uppercase">by Vita Pura</p>
          </div>
          <div style="background:#FAF8F5;padding:32px 40px 24px">
            <h2 style="color:#1C1C1C;margin:0 0 6px;font-size:22px;font-weight:400;font-family:Georgia,serif">
              Hei ${escapeHtml(params.firstName)},
            </h2>
            <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
              Tusen takk for din fantastiske videoanmeldelse! Vi har gjennomgått og godkjent den, og den vil nå bli brukt på våre nettsider og sosiale medier.
            </p>
            <div style="background:#1C1C1C;border-radius:12px;padding:28px 24px;text-align:center;margin-bottom:20px">
              <p style="color:#D4AF37;margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Ditt gavekort</p>
              <p style="color:#fff;margin:0 0 8px;font-size:32px;font-weight:700;font-family:Georgia,serif">500 kr</p>
              <div style="background:#2a2a2a;border-radius:8px;padding:12px 20px;display:inline-block;margin-bottom:12px">
                <p style="color:#D4AF37;margin:0;font-size:18px;font-weight:700;letter-spacing:0.15em;font-family:monospace">${escapeHtml(params.giftCardCode)}</p>
              </div>
              <p style="color:#999;margin:0;font-size:12px;line-height:1.5">
                Bruk denne koden ved neste bestilling på<br>
                <a href="https://vitapura.com" style="color:#D4AF37;text-decoration:none">vitapura.com</a> eller <a href="https://virena.no" style="color:#D4AF37;text-decoration:none">virena.no</a>
              </p>
            </div>
            <p style="color:#999;line-height:1.6;margin:0;font-size:12px;text-align:center">
              Gavekortet kan brukes på hele varesortimentet hos Vita Pura og Virena.
            </p>
          </div>
          <div style="background:#1C1C1C;padding:24px 40px 28px">
            <div style="border-top:1px solid #2a2a2a;padding-top:16px;text-align:center">
              <p style="color:#555;font-size:11px;margin:0 0 8px">Denne e-posten ble sendt fordi du har lastet opp en videoanmeldelse.</p>
              <p style="color:#666;font-size:11px;margin:0">
                <a href="https://betakaroten.plus/personvern" style="color:#666;text-decoration:none">Personvern</a> · 
                <a href="https://betakaroten.plus/vilkar" style="color:#666;text-decoration:none">Vilkår</a>
              </p>
              <p style="color:#444;font-size:10px;margin:12px 0 0">© 2026 Royal Tan™ — Vita Pura AS</p>
            </div>
          </div>
        </div>
      `;
    await logAndSend(client, { type: "video_approved", to: params.customerEmail, recipientName: params.firstName, from: fromVA, subject: subjectVA, html: htmlVA });
    console.log(`[Email] Video approved email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send video approved email:', error);
    return false;
  }
}

