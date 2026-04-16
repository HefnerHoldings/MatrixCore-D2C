export interface DefaultTemplate {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  variables: string[];
}

export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  {
    type: "order_pending",
    name: "Ordre mottatt",
    subject: "Vi har mottatt bestillingen din — Royal Tan",
    variables: ["firstName"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
  <div style="text-align:center;margin-bottom:24px">
    <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
    <p style="color:#999;margin:8px 0">Gylden hud fra innsiden</p>
  </div>
  <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
    <h2 style="color:#fff;margin:0 0 12px">Hei {{firstName}}!</h2>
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
</div>`,
  },
  {
    type: "order_confirmation",
    name: "Ordrebekreftelse",
    subject: "Takk for din bestilling, {{firstName}}!",
    variables: ["firstName", "orderNumber", "productName", "productDescription", "productPrice", "shippingPrice", "totalPrice", "subscriptionInfo"],
    htmlContent: `<div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:8px;background:#fff">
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
        Ordre <span style="color:#fff">#{{orderNumber}}</span>
      </p>
    </div>
  </div>
  <div style="padding:40px;background:#fff">
    <p style="font-size:16px;margin:0 0 16px;color:#1C1C1C;line-height:1.5">
      Kjære {{firstName}},<br><br>
      Vi har mottatt din bestilling, og pakken din vil snart bli gjort klar.
    </p>
    <div style="background:#FAF8F5;border-radius:8px;padding:24px;margin-bottom:30px;border:1px solid #f0ebe3">
      <h3 style="margin:0 0 20px;font-size:14px;text-transform:uppercase;letter-spacing:0.1em;color:#1C1C1C;border-bottom:1px solid #e8e4de;padding-bottom:12px">Ordresammendrag</h3>
      <p style="margin:0 0 4px;font-size:15px;font-weight:600;color:#1C1C1C;font-family:Georgia,serif">{{productName}}</p>
      <p style="margin:0 0 8px;font-size:13px;color:#666">{{productDescription}}</p>
      <p style="margin:0;font-size:14px;color:#1C1C1C">kr {{productPrice}},-</p>
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px"><tr>
        <td style="padding:4px 0;color:#666;font-size:13px">Frakt</td>
        <td style="padding:4px 0;color:#666;font-size:13px;text-align:right">kr {{shippingPrice}},-</td>
      </tr></table>
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e8e4de;padding-top:12px"><tr>
        <td style="padding-top:12px;font-size:16px;font-weight:600;color:#1C1C1C">Totalt</td>
        <td style="padding-top:12px;font-size:16px;font-weight:600;color:#C9A432;text-align:right">kr {{totalPrice}},-</td>
      </tr></table>
    </div>
    <div style="background:#1C1C1C;color:#fff;border-radius:8px;padding:24px;text-align:center">
      <h3 style="margin:0 0 12px;font-size:16px;font-family:Georgia,serif;font-weight:400;color:#D4AF37">Trenger du hjelp?</h3>
      <p style="margin:0;font-size:13px;color:#aaa">support@vitapura.com | Tlf: 37 00 59 23</p>
    </div>
  </div>
  <div style="background:#FAF8F5;padding:24px 40px;text-align:center;border-top:1px solid #e8e4de">
    <p style="color:#999;font-size:10px;margin:0">&copy; 2026 Royal Tan — Vita Pura AS</p>
  </div>
</div>`,
  },
  {
    type: "fraud_alert",
    name: "Svindelvarsel",
    subject: "⚠️ Svindelvarsel: Ordre holdt (Score: {{fraudScore}}/100)",
    variables: ["orderId", "firstName", "lastName", "phone", "email", "orderValue", "fraudScore", "fraudFlags"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
  <div style="text-align:center;margin-bottom:24px">
    <h1 style="color:#D4AF37;margin:0">⚠️ Svindelvarsel</h1>
    <p style="color:#999;margin:8px 0">Royal Tan Fraud Engine</p>
  </div>
  <div style="background:#2a2a3e;padding:20px;border-radius:8px;border-left:4px solid #dc2626;margin-bottom:16px">
    <h2 style="color:#fff;margin:0 0 12px">Ordre holdt automatisk</h2>
    <table style="width:100%;color:#ccc">
      <tr><td style="padding:4px 0;color:#999">Ordre-ID:</td><td style="padding:4px 0">{{orderId}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">Kunde:</td><td style="padding:4px 0">{{firstName}} {{lastName}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">Telefon:</td><td style="padding:4px 0">{{phone}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">E-post:</td><td style="padding:4px 0">{{email}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">Beløp:</td><td style="padding:4px 0;color:#D4AF37;font-weight:bold">{{orderValue}} kr</td></tr>
      <tr><td style="padding:4px 0;color:#999">Svindelscore:</td><td style="padding:4px 0;color:#dc2626;font-weight:bold;font-size:18px">{{fraudScore}}/100</td></tr>
    </table>
  </div>
  <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px">
    <h3 style="color:#dc2626;margin:0 0 8px">Utløsende flagg:</h3>
    <div>{{fraudFlags}}</div>
  </div>
  <div style="text-align:center;margin-top:24px">
    <p style="color:#999;font-size:14px">Logg inn på admin-panelet for å godkjenne eller avvise ordren.</p>
  </div>
</div>`,
  },
  {
    type: "abandoned_cart",
    name: "Forlatt handlekurv",
    subject: "Fullfør din Royal Tan-bestilling",
    variables: ["firstName", "recoveryLink"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
  <div style="text-align:center;margin-bottom:24px">
    <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
    <p style="color:#999;margin:8px 0">Gylden hud fra innsiden</p>
  </div>
  <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
    <h2 style="color:#fff;margin:0 0 12px">Hei {{firstName}}!</h2>
    <p style="color:#ccc;line-height:1.6">Vi la merke til at du ikke fullførte bestillingen din. Din Royal Tan venter fortsatt på deg!</p>
    <p style="color:#ccc;line-height:1.6">Klikk knappen under for å fortsette der du slapp:</p>
  </div>
  <div style="text-align:center;margin:24px 0">
    <a href="{{recoveryLink}}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Fullfør bestillingen →</a>
  </div>
  <div style="text-align:center;margin-top:24px">
    <p style="color:#666;font-size:12px">Hvis du ikke startet en bestilling hos oss, kan du se bort fra denne e-posten.</p>
  </div>
</div>`,
  },
  {
    type: "review_request",
    name: "Anmeldelsesforespørsel",
    subject: "Hei {{firstName}} — hvordan går det med gløden?",
    variables: ["firstName", "reviewUrl"],
    htmlContent: `<div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:16px">
  <div style="background:#1C1C1C;padding:28px 40px 20px;text-align:center">
    <h1 style="margin:0;font-size:22px;letter-spacing:0.15em;font-weight:400;font-family:Georgia,serif">
      <span style="color:#D4AF37">ROYAL</span> <span style="color:#fff">TAN</span>
    </h1>
    <p style="color:#777;margin:6px 0 0;font-size:9px;letter-spacing:0.3em;text-transform:uppercase">by Vita Pura</p>
  </div>
  <div style="background:#FAF8F5;padding:28px 40px">
    <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}}!</h2>
    <p style="color:#666;line-height:1.7;margin:0 0 24px;font-size:14px">
      Du har nå brukt Royal Tan en stund, og vi er nysgjerrige — hvordan går det med gløden? Din ærlige tilbakemelding betyr utrolig mye for oss.
    </p>
    <div style="background:#fff;border-radius:12px;padding:24px 28px;border:1px solid #e8e4de;margin-bottom:20px;text-align:center">
      <p style="margin:0 0 14px;font-size:28px;letter-spacing:4px">⭐⭐⭐⭐⭐</p>
      <h3 style="color:#1C1C1C;margin:0 0 6px;font-size:18px;font-weight:600;font-family:Georgia,serif">Hvordan var opplevelsen din?</h3>
      <p style="color:#999;margin:0 0 16px;font-size:13px">Din tilbakemelding hjelper andre kunder</p>
      <a href="{{reviewUrl}}" style="display:inline-block;background:linear-gradient(135deg,#D4AF37,#E5C76B,#D4AF37);color:#1C1C1C;padding:13px 36px;border-radius:50px;text-decoration:none;font-weight:700;font-size:14px">Skriv din anmeldelse</a>
    </div>
    <div style="background:#1C1C1C;border-radius:12px;padding:20px 24px;margin-bottom:12px">
      <p style="color:#D4AF37;margin:0 0 2px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase">Tekstanmeldelse — 100 kr rabattkode</p>
      <p style="color:#ccc;margin:0;font-size:13px;line-height:1.5">Del din ærlige erfaring og motta en rabattkode på <strong style="color:#D4AF37">100 kr</strong>.</p>
    </div>
  </div>
  <div style="background:#1C1C1C;padding:20px 40px 24px;text-align:center">
    <p style="color:#555;font-size:11px;margin:0 0 8px">Denne e-posten ble sendt fordi du er kunde hos Royal Tan.</p>
    <p style="color:#444;font-size:10px;margin:0">&copy; 2026 Royal Tan — Vita Pura AS</p>
  </div>
</div>`,
  },
  {
    type: "article_review",
    name: "Artikkelgjennomgang",
    subject: "Ny artikkel klar for gjennomgang: {{articleTitle}}",
    variables: ["articleTitle", "articleExcerpt", "publishDate", "sectionCount", "magicLinkUrl"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
  <div style="text-align:center;margin-bottom:24px">
    <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
    <p style="color:#999;margin:8px 0">Innholdsproduksjon</p>
  </div>
  <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
    <h2 style="color:#fff;margin:0 0 12px">Ny artikkel klar for gjennomgang</h2>
    <table style="width:100%;color:#ccc">
      <tr><td style="padding:6px 0;color:#999;width:120px">Tittel:</td><td style="padding:6px 0;font-weight:bold;color:#D4AF37">{{articleTitle}}</td></tr>
      <tr><td style="padding:6px 0;color:#999">Publiseres:</td><td style="padding:6px 0">{{publishDate}}</td></tr>
      <tr><td style="padding:6px 0;color:#999">Seksjoner:</td><td style="padding:6px 0">{{sectionCount}} seksjoner</td></tr>
    </table>
    <p style="color:#ccc;line-height:1.6;margin-top:16px">{{articleExcerpt}}</p>
  </div>
  <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px;border-left:4px solid #D4AF37">
    <p style="color:#ccc;margin:0 0 8px">Du kan gi tilbakemelding per seksjon.</p>
    <p style="color:#999;font-size:13px;margin:0">Artikkelen publiseres automatisk kl 07:00 dersom den er godkjent.</p>
  </div>
  <div style="text-align:center;margin:24px 0">
    <a href="{{magicLinkUrl}}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Gjennomgang artikkel</a>
  </div>
  <div style="text-align:center;margin-top:24px">
    <p style="color:#666;font-size:12px">Denne lenken utløper om 72 timer.</p>
  </div>
</div>`,
  },
  {
    type: "content_plan",
    name: "Innholdsplan klar",
    subject: "Innholdsplan {{monthName}} {{year}} klar for godkjenning",
    variables: ["monthName", "year", "itemCount", "pillarCount", "researchCount", "adminUrl"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
  <div style="text-align:center;margin-bottom:24px">
    <h1 style="color:#D4AF37;margin:0">Royal Tan™</h1>
    <p style="color:#999;margin:8px 0">Innholdsproduksjon</p>
  </div>
  <div style="background:#2a2a3e;padding:24px;border-radius:8px;margin-bottom:16px">
    <h2 style="color:#fff;margin:0 0 12px">Ny innholdsplan klar</h2>
    <p style="color:#ccc;line-height:1.6">Autopiloten har foreslått en innholdsplan for <strong style="color:#D4AF37">{{monthName}} {{year}}</strong>.</p>
    <table style="width:100%;color:#ccc;margin-top:16px">
      <tr><td style="padding:6px 0;color:#999;width:160px">Artikler totalt:</td><td style="padding:6px 0;font-weight:bold">{{itemCount}}</td></tr>
      <tr><td style="padding:6px 0;color:#999">Kjerneord (pillar):</td><td style="padding:6px 0">{{pillarCount}}</td></tr>
      <tr><td style="padding:6px 0;color:#999">Research-artikler:</td><td style="padding:6px 0">{{researchCount}}</td></tr>
    </table>
  </div>
  <div style="background:#2a2a3e;padding:20px;border-radius:8px;margin-bottom:16px;border-left:4px solid #D4AF37">
    <p style="color:#ccc;margin:0">Ingen artikler genereres før du har godkjent planen.</p>
  </div>
  <div style="text-align:center;margin:24px 0">
    <a href="{{adminUrl}}" style="display:inline-block;background:#D4AF37;color:#1a1a2e;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">Se og godkjenn planen</a>
  </div>
  <div style="text-align:center;margin-top:24px">
    <p style="color:#666;font-size:12px">Royal Tan — Automatisk innholdsproduksjon</p>
  </div>
</div>`,
  },
  {
    type: "portal_alert",
    name: "KPI-varsel (portal)",
    subject: "[{{alertLabel}}] {{kpiType}} {{operatorLabel}} terskel — {{campaignName}}",
    variables: ["campaignName", "kpiType", "actualValue", "threshold", "operatorLabel", "alertLabel", "alertColor"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;background:#1a1a2e;color:#e0e0e0;padding:32px;border-radius:12px">
  <div style="text-align:center;margin-bottom:24px">
    <h1 style="color:#D4AF37;margin:0">Royal Tan Portal</h1>
    <p style="color:#999;margin:8px 0">KPI-varsel</p>
  </div>
  <div style="background:#2a2a3e;padding:20px;border-radius:8px;border-left:4px solid {{alertColor}};margin-bottom:16px">
    <h2 style="color:{{alertColor}};margin:0 0 12px;font-size:16px">{{alertLabel}}: {{kpiType}} {{operatorLabel}} terskel</h2>
    <table style="width:100%;color:#ccc">
      <tr><td style="padding:4px 0;color:#999">Kampanje:</td><td style="padding:4px 0">{{campaignName}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">KPI:</td><td style="padding:4px 0;font-weight:bold">{{kpiType}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">Faktisk verdi:</td><td style="padding:4px 0;color:{{alertColor}};font-weight:bold;font-size:18px">{{actualValue}}</td></tr>
      <tr><td style="padding:4px 0;color:#999">Terskel:</td><td style="padding:4px 0">{{operatorLabel}} {{threshold}}</td></tr>
    </table>
  </div>
  <div style="text-align:center;margin-top:24px">
    <p style="color:#999;font-size:14px">Logg inn på portalen for mer detaljer.</p>
  </div>
</div>`,
  },
  {
    type: "ad_sync_error",
    name: "Annonse-sync feil",
    subject: "[Advarsel] {{platform}} annonse-sync feilet {{consecutiveErrors}}x",
    variables: ["platform", "errorMsg", "consecutiveErrors"],
    htmlContent: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px">
  <h2 style="color:#dc2626">Annonse-sync feil: {{platform}}</h2>
  <p>Sync mot {{platform}} har feilet <strong>{{consecutiveErrors}} ganger på rad</strong>.</p>
  <p><strong>Feilmelding:</strong></p>
  <pre style="background:#f5f5f5;padding:12px;border-radius:8px;font-size:13px;overflow-x:auto">{{errorMsg}}</pre>
  <p style="color:#666;font-size:13px;margin-top:16px">Sjekk API-nøklene i admin-panelet under Markedsføring → Plattformtilkoblinger.</p>
</div>`,
  },
  {
    type: "video_approved",
    name: "Video godkjent",
    subject: "Din videoanmeldelse er godkjent — Her er ditt gavekort på 500 kr! 🎬",
    variables: ["firstName", "giftCardCode"],
    htmlContent: `<div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:16px">
  <div style="background:#1C1C1C;padding:28px 40px 20px;text-align:center">
    <h1 style="margin:0;font-size:22px;letter-spacing:0.15em;font-weight:400;font-family:Georgia,serif">
      <span style="color:#D4AF37">ROYAL</span> <span style="color:#fff">TAN</span>
    </h1>
    <p style="color:#777;margin:6px 0 0;font-size:9px;letter-spacing:0.3em;text-transform:uppercase">by Vita Pura</p>
  </div>
  <div style="background:#FAF8F5;padding:32px 40px 24px">
    <h2 style="color:#1C1C1C;margin:0 0 6px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
    <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Tusen takk for din fantastiske videoanmeldelse! Vi har gjennomgått og godkjent den.</p>
    <div style="background:#1C1C1C;border-radius:12px;padding:28px 24px;text-align:center;margin-bottom:20px">
      <p style="color:#D4AF37;margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Ditt gavekort</p>
      <p style="color:#fff;margin:0 0 8px;font-size:32px;font-weight:700;font-family:Georgia,serif">500 kr</p>
      <div style="background:#2a2a2a;border-radius:8px;padding:12px 20px;display:inline-block;margin-bottom:12px">
        <p style="color:#D4AF37;margin:0;font-size:18px;font-weight:700;letter-spacing:0.15em;font-family:monospace">{{giftCardCode}}</p>
      </div>
      <p style="color:#999;margin:0;font-size:12px;line-height:1.5">Bruk koden ved neste bestilling på vitapura.com eller virena.no</p>
    </div>
  </div>
  <div style="background:#1C1C1C;padding:24px 40px 28px;text-align:center">
    <p style="color:#555;font-size:11px;margin:0 0 8px">Denne e-posten ble sendt fordi du lastet opp en videoanmeldelse.</p>
    <p style="color:#444;font-size:10px;margin:0">&copy; 2026 Royal Tan — Vita Pura AS</p>
  </div>
</div>`,
  },
  {
    type: "abandoned_cart_sms",
    name: "Forlatt handlekurv (SMS)",
    subject: "SMS-melding",
    variables: ["firstName", "recoveryUrl"],
    htmlContent: `Hei {{firstName}}! Din Royal Tan-bestilling venter. Fullfør her: {{recoveryUrl}}`,
  },
];

export function getDefaultTemplate(type: string): DefaultTemplate | undefined {
  return DEFAULT_TEMPLATES.find(t => t.type === type);
}

export function interpolateTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? variables[key] : match;
  });
}

export const SAMPLE_DATA: Record<string, Record<string, string>> = {
  order_pending: { firstName: "Ola" },
  order_confirmation: { firstName: "Ola", orderNumber: "RT-1234", productName: "Royal Tan 60 kapsler", productDescription: "Betakaroten-tilskudd for gylden glød", productPrice: "399", shippingPrice: "0", totalPrice: "399", subscriptionInfo: "" },
  fraud_alert: { orderId: "RT-9999", firstName: "Test", lastName: "Bruker", phone: "+47 123 45 678", email: "test@example.com", orderValue: "1599", fraudScore: "85", fraudFlags: "<li style='color:#dc2626;margin:4px 0'>Mismatch mellom IP og leveringsadresse</li><li style='color:#dc2626;margin:4px 0'>Nylig opprettet e-postadresse</li>" },
  abandoned_cart: { firstName: "Kari", recoveryLink: "https://betakaroten.plus/bestill?recover=abc123" },
  review_request: { firstName: "Ola", reviewUrl: "https://betakaroten.plus/anmeldelse?token=abc123" },
  article_review: { articleTitle: "5 fordeler med betakaroten", articleExcerpt: "Betakaroten er et kraftig antioksidant som kan gi huden en naturlig gylden glød...", publishDate: "2026-04-20", sectionCount: "5", magicLinkUrl: "https://betakaroten.plus/admin/review/abc123" },
  content_plan: { monthName: "Mai", year: "2026", itemCount: "8", pillarCount: "3", researchCount: "2", adminUrl: "https://betakaroten.plus/admin?tab=autopilot" },
  portal_alert: { campaignName: "Sommer-kampanje 2026", kpiType: "CPA", actualValue: "285", threshold: "200", operatorLabel: "over", alertLabel: "ADVARSEL", alertColor: "#f59e0b" },
  ad_sync_error: { platform: "Facebook", errorMsg: "Error: Invalid access token", consecutiveErrors: "3" },
  video_approved: { firstName: "Kari", giftCardCode: "RT-GAVE-500-XYZ" },
  abandoned_cart_sms: { firstName: "Ola", recoveryUrl: "https://betakaroten.plus/bestill?recover=abc" },
};
