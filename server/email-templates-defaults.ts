export interface DefaultTemplate {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  variables: string[];
}

const HEADER = `<div style="background:#1C1C1C;padding:32px 40px 24px;text-align:center">
  <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">
    <table cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="width:40px;height:1px;background:linear-gradient(to right,transparent,#D4AF37)"></td>
      <td style="padding:0 12px">
        <h1 style="margin:0;font-size:22px;letter-spacing:0.15em;font-weight:400;font-family:Georgia,serif">
          <span style="color:#D4AF37">ROYAL</span> <span style="color:#fff">TAN</span>
        </h1>
      </td>
      <td style="width:40px;height:1px;background:linear-gradient(to left,transparent,#D4AF37)"></td>
    </tr></table>
  </td></tr></table>
  <p style="color:#777;margin:6px 0 0;font-size:9px;letter-spacing:0.3em;text-transform:uppercase">by Vita Pura</p>
</div>`;

const FOOTER_CUSTOMER = `<div style="background:#1C1C1C;padding:20px 40px 24px;text-align:center">
  <p style="color:#555;font-size:11px;margin:0 0 6px">{{brandName}} — Betakaroten for en naturlig, gylden glød</p>
  <p style="color:#444;font-size:10px;margin:0">&copy; 2026 {{brandName}} — Vita Pura AS</p>
</div>`;

const FOOTER_ADMIN = `<div style="background:#1C1C1C;padding:18px 40px 22px;text-align:center">
  <p style="color:#555;font-size:10px;margin:0;letter-spacing:0.05em">MatrixCORE Admin · {{brandName}}</p>
</div>`;

const wrap = (inner: string, footer = FOOTER_CUSTOMER) =>
  `<div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:600px;margin:0 auto;overflow:hidden;border-radius:12px;background:#fff">${HEADER}${inner}${footer}</div>`;

export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  {
    type: "order_pending",
    name: "Ordre mottatt",
    subject: "Vi har mottatt bestillingen din — {{brandName}}",
    // Task #950 — `totalPriceFormatted` flettes inn av sendOrderPendingEmail
    // og inneholder beløpet i kundens valgte valuta + NOK i parantes
    // (eller tom streng for kallere uten pris-kontekst).
    variables: ["firstName", "totalPriceFormatted"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 24px;font-size:14px">
    Takk for din bestilling{{totalPriceFormatted}}! Vi har mottatt den og behandler den nå. Du vil motta en bekreftelse så snart pakken er klargjort for sending.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:20px 24px;margin-bottom:16px">
    <p style="color:#D4AF37;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Vi setter pris på din mening</p>
    <p style="color:#555;margin:0;font-size:13px;line-height:1.6">Etter at du har prøvd produktet, kan du dele din erfaring og motta en rabattkode på <strong style="color:#C9A432">100 kr</strong>.</p>
  </div>
  <div style="background:#1C1C1C;border-radius:8px;padding:18px 24px;text-align:center">
    <p style="color:#aaa;margin:0;font-size:12px">Spørsmål? <a href="mailto:support@vitapura.com" style="color:#D4AF37;text-decoration:none">support@vitapura.com</a></p>
  </div>
</div>`),
  },
  {
    type: "order_confirmation",
    name: "Ordrebekreftelse",
    subject: "Takk for din bestilling, {{firstName}}!",
    variables: ["firstName", "orderNumber", "productName", "productDescription", "productPrice", "shippingPrice", "totalPrice", "productPriceFormatted", "shippingPriceFormatted", "totalPriceFormatted", "subscriptionInfo", "minSideUrl", "referralCode", "referralUrl", "recommendedProducts"],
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
      <p style="margin:0;font-size:14px;color:#1C1C1C">{{productPriceFormatted}}</p>
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px"><tr>
        <td style="padding:4px 0;color:#666;font-size:13px">Frakt</td>
        <td style="padding:4px 0;color:#666;font-size:13px;text-align:right">{{shippingPriceFormatted}}</td>
      </tr></table>
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e8e4de;padding-top:12px"><tr>
        <td style="padding-top:12px;font-size:16px;font-weight:600;color:#1C1C1C">Totalt</td>
        <td style="padding-top:12px;font-size:16px;font-weight:600;color:#C9A432;text-align:right">{{totalPriceFormatted}}</td>
      </tr></table>
    </div>
    <div style="background:#FAF8F5;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:24px;margin-bottom:20px">
      <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Administrer abonnementet ditt</p>
      <p style="margin:0 0 14px;font-size:14px;color:#1C1C1C;line-height:1.6">
        På <strong>Min side</strong> kan du selv styre abonnementet ditt — når som helst, uten å kontakte kundeservice:
      </p>
      <ul style="margin:0 0 18px;padding-left:20px;color:#444;font-size:13px;line-height:1.8">
        <li>Endre leveringsdato</li>
        <li>Hoppe over neste forsendelse</li>
        <li>Pause abonnementet</li>
        <li>Kansellere når du ønsker</li>
      </ul>
      <div style="text-align:center">
        <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;padding:12px 28px;border-radius:6px">Logg inn på Min side</a>
      </div>
      <p style="margin:14px 0 0;font-size:11px;color:#999;text-align:center;word-break:break-all">betakaroten.plus/min-side</p>
    </div>
    <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:22px 24px;margin-bottom:20px">
      <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Inviter en venn — 100 kr til dere begge</p>
      <p style="margin:0 0 14px;font-size:14px;color:#1C1C1C;line-height:1.6">
        Del din personlige verve-kode <strong style="font-family:Georgia,serif;color:#C9A432;font-size:16px">{{referralCode}}</strong>. Når en venn handler første gang får begge <strong>100 kr i kreditt</strong>.
      </p>
      <div style="text-align:center"><a href="{{referralUrl}}" style="display:inline-block;background:#C9A432;color:#fff;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.05em;padding:11px 24px;border-radius:6px">Inviter en venn →</a></div>
    </div>
    <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:18px 22px;margin-bottom:20px">
      <p style="margin:0 0 10px;color:#666;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Andre liker også</p>
      {{recommendedProducts}}
    </div>
    <div style="background:#1C1C1C;color:#fff;border-radius:8px;padding:24px;text-align:center">
      <h3 style="margin:0 0 12px;font-size:16px;font-family:Georgia,serif;font-weight:400;color:#D4AF37">Trenger du hjelp?</h3>
      <p style="margin:0;font-size:13px;color:#aaa">support@vitapura.com | Tlf: 37 00 59 23</p>
    </div>
  </div>
  <div style="background:#FAF8F5;padding:24px 40px;text-align:center;border-top:1px solid #e8e4de">
    <p style="color:#999;font-size:10px;margin:0">&copy; 2026 {{brandName}} — Vita Pura AS</p>
  </div>
</div>`,
  },
  {
    // Task #1717 — kvittering for gavekort-bruk på e-post.
    // Selve PDF-en sendes som vedlegg via `sendGiftCardReceiptEmail`
    // i `server/email.ts`; denne malen er bare følgebrev-en.
    type: "gift_card_receipt",
    name: "Gavekort-kvittering",
    subject: "Kvittering for gavekort {{maskedCode}} — {{brandName}}",
    variables: ["firstName", "maskedCode", "currentBalanceFormatted", "initialBalanceFormatted", "txCount", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Her er kvitteringen for gavekortet ditt. PDF-en med full transaksjonshistorikk ligger som vedlegg i denne e-posten — du kan arkivere den eller videresende den til regnskap eller gave-mottaker.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:20px 24px;margin-bottom:20px">
    <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Gavekort</p>
    <p style="margin:0 0 12px;font-family:monospace;font-size:15px;color:#1C1C1C;letter-spacing:0.05em">{{maskedCode}}</p>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;color:#444">
      <tr><td style="padding:4px 0;color:#888;width:160px">Nåværende saldo</td><td style="padding:4px 0;color:#C9A432;font-weight:600">{{currentBalanceFormatted}}</td></tr>
      <tr><td style="padding:4px 0;color:#888">Opprinnelig saldo</td><td style="padding:4px 0;color:#1C1C1C">{{initialBalanceFormatted}}</td></tr>
      <tr><td style="padding:4px 0;color:#888">Transaksjoner</td><td style="padding:4px 0;color:#1C1C1C">{{txCount}}</td></tr>
    </table>
  </div>
  <div style="text-align:center;margin-bottom:8px">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;padding:12px 28px;border-radius:6px">Se gavekortet på Min side</a>
  </div>
  <p style="color:#999;font-size:11px;margin:18px 0 0;text-align:center;line-height:1.5">Du har bedt om denne kvitteringen fra Min side. Hvis du ikke gjorde det, kontakt support@vitapura.com.</p>
</div>`),
  },
  {
    // Task #2615 — kort transaksjons-e-post når booking/billett-utstedelse
    // feilet ETTER betaling og pengene ble automatisk refundert. Vi sender
    // beløp, årsak, og lenke til Min Side hvor full historikk vises.
    type: "auto_refund_receipt",
    name: "Automatisk refusjon",
    subject: "Vi har refundert {{amountFormatted}} — {{brandName}}",
    variables: ["firstName", "amountFormatted", "reasonLabel", "kindLabel", "intentRef", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi kunne dessverre ikke fullføre {{kindLabel}}, så betalingen er refundert automatisk. Du skal se beløpet tilbake på kortet i løpet av noen virkedager.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:20px 24px;margin-bottom:20px">
    <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Refundert</p>
    <p style="margin:0 0 12px;font-family:Georgia,serif;font-size:22px;color:#1C1C1C">{{amountFormatted}}</p>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;color:#444">
      <tr><td style="padding:4px 0;color:#888;width:160px">Årsak</td><td style="padding:4px 0;color:#1C1C1C">{{reasonLabel}}</td></tr>
      <tr><td style="padding:4px 0;color:#888">Referanse</td><td style="padding:4px 0;font-family:monospace;color:#1C1C1C">{{intentRef}}</td></tr>
    </table>
  </div>
  <div style="text-align:center;margin-bottom:8px">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;padding:12px 28px;border-radius:6px">Se refusjonen på Min side</a>
  </div>
  <p style="color:#999;font-size:11px;margin:18px 0 0;text-align:center;line-height:1.5">Hvis du har spørsmål om refusjonen, kontakt support og oppgi referansen over.</p>
</div>`),
  },
  {
    type: "fraud_alert",
    name: "Svindelvarsel",
    subject: "⚠️ Svindelvarsel: Ordre holdt (Score: {{fraudScore}}/100)",
    variables: ["orderId", "firstName", "lastName", "phone", "email", "orderValue", "fraudScore", "fraudFlags"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:28px 40px">
  <div style="background:#fff;border:1px solid #e8e4de;border-left:4px solid #dc2626;border-radius:8px;padding:20px 24px;margin-bottom:16px">
    <p style="color:#dc2626;margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Svindelvarsel — ordre holdt</p>
    <h2 style="color:#1C1C1C;margin:0 0 16px;font-size:20px;font-weight:400;font-family:Georgia,serif">Ordre #{{orderId}}</h2>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;color:#333">
      <tr><td style="padding:5px 0;color:#888;width:130px">Kunde</td><td style="padding:5px 0">{{firstName}} {{lastName}}</td></tr>
      <tr><td style="padding:5px 0;color:#888">Telefon</td><td style="padding:5px 0">{{phone}}</td></tr>
      <tr><td style="padding:5px 0;color:#888">E-post</td><td style="padding:5px 0">{{email}}</td></tr>
      <tr><td style="padding:5px 0;color:#888">Beløp</td><td style="padding:5px 0;color:#C9A432;font-weight:600">kr {{orderValue}},-</td></tr>
      <tr><td style="padding:5px 0;color:#888">Svindelscore</td><td style="padding:5px 0;color:#dc2626;font-weight:700;font-size:18px">{{fraudScore}}/100</td></tr>
    </table>
  </div>
  <div style="background:#1C1C1C;border-radius:8px;padding:18px 24px">
    <p style="color:#D4AF37;margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Utløsende flagg</p>
    <ul style="color:#ccc;margin:0;padding-left:18px;font-size:13px;line-height:1.7">{{fraudFlags}}</ul>
  </div>
  <p style="color:#666;font-size:12px;margin:18px 0 0;text-align:center">Logg inn på MatrixCORE for å godkjenne eller avvise ordren.</p>
</div>`, FOOTER_ADMIN),
  },
  {
    type: "abandoned_cart",
    name: "Forlatt handlekurv",
    subject: "Fullfør din {{brandName}}-bestilling",
    variables: ["firstName", "recoveryLink"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 24px;font-size:14px">
    Vi la merke til at du ikke fullførte bestillingen din. {{brandName}} venter fortsatt på deg — fortsett der du slapp.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:12px;padding:28px 24px;text-align:center;margin-bottom:20px">
    <p style="color:#D4AF37;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Din handlekurv</p>
    <h3 style="color:#1C1C1C;margin:0 0 18px;font-size:18px;font-weight:600;font-family:Georgia,serif">{{brandName}} — Beta-karoten</h3>
    <a href="{{recoveryLink}}" style="display:inline-block;background:linear-gradient(135deg,#D4AF37,#E5C76B,#D4AF37);color:#1C1C1C;padding:14px 36px;border-radius:50px;text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0.05em">Fullfør bestillingen →</a>
  </div>
  <p style="color:#999;font-size:12px;margin:0;text-align:center">Hvis du ikke startet en bestilling hos oss, kan du se bort fra denne e-posten.</p>
</div>`),
  },
  {
    type: "review_request",
    name: "Anmeldelsesforespørsel",
    subject: "Hei {{firstName}} — del din erfaring og få inntil 500 kr i kreditt",
    variables: ["firstName", "reviewUrl", "videoReviewUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:28px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}}!</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Du har brukt {{brandName}} i fire uker — vi er nysgjerrige på hva du synes. Velg formatet som passer deg, så takker vi med kreditt du kan bruke ved neste kjøp.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:10px;padding:22px 24px;margin-bottom:14px">
    <p style="margin:0 0 4px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Skriv anmeldelse — 100 kr i kreditt</p>
    <p style="color:#555;margin:0 0 14px;font-size:13px;line-height:1.6">Bruk noen minutter på å dele din ærlige erfaring. Når anmeldelsen er godkjent, registreres <strong>100 kr i kreditt</strong> på kontoen din automatisk.</p>
    <a href="{{reviewUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:11px 26px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.05em">Skriv anmeldelse →</a>
  </div>
  <div style="background:#1C1C1C;border-radius:10px;padding:22px 24px;color:#fff">
    <p style="margin:0 0 4px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Spill inn videoanmeldelse — 500 kr i kreditt</p>
    <p style="color:#ccc;margin:0 0 14px;font-size:13px;line-height:1.6">Hold opp telefonen og fortell hva du synes på 30–60 sekunder. Godkjent video gir <strong style="color:#D4AF37">500 kr i kreditt</strong>.</p>
    <a href="{{videoReviewUrl}}" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:11px 26px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.05em">Spill inn video →</a>
  </div>
  <p style="color:#999;font-size:11px;margin:18px 0 0;line-height:1.5">Kreditten kan brukes ved neste kjøp i kassen — den brukes ikke til abonnements-fornying.</p>
</div>`),
  },
  {
    type: "article_review",
    name: "Artikkelgjennomgang",
    subject: "Ny artikkel klar for gjennomgang: {{articleTitle}}",
    variables: ["articleTitle", "articleExcerpt", "publishDate", "sectionCount", "magicLinkUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:28px 40px">
  <p style="color:#D4AF37;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Innholdsproduksjon</p>
  <h2 style="color:#1C1C1C;margin:0 0 18px;font-size:22px;font-weight:400;font-family:Georgia,serif">Ny artikkel klar for gjennomgang</h2>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin-bottom:16px">
    <h3 style="color:#C9A432;margin:0 0 10px;font-size:16px;font-family:Georgia,serif;font-weight:600">{{articleTitle}}</h3>
    <p style="color:#666;line-height:1.6;margin:0 0 14px;font-size:13px">{{articleExcerpt}}</p>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;color:#777;border-top:1px solid #f0ebe3;padding-top:10px">
      <tr><td style="padding:4px 0;width:120px">Publiseres</td><td style="padding:4px 0;color:#1C1C1C">{{publishDate}}</td></tr>
      <tr><td style="padding:4px 0">Seksjoner</td><td style="padding:4px 0;color:#1C1C1C">{{sectionCount}} seksjoner</td></tr>
    </table>
  </div>
  <p style="color:#666;font-size:13px;margin:0 0 18px;line-height:1.6">Du kan gi tilbakemelding per seksjon. Artikkelen publiseres automatisk kl 07:00 dersom den er godkjent.</p>
  <div style="text-align:center;margin-bottom:6px">
    <a href="{{magicLinkUrl}}" style="display:inline-block;background:linear-gradient(135deg,#D4AF37,#E5C76B,#D4AF37);color:#1C1C1C;padding:13px 32px;border-radius:50px;text-decoration:none;font-weight:700;font-size:13px">Gjennomgå artikkel</a>
  </div>
  <p style="color:#999;font-size:11px;margin:14px 0 0;text-align:center">Lenken utløper om 72 timer.</p>
</div>`, FOOTER_ADMIN),
  },
  {
    type: "content_plan",
    name: "Innholdsplan klar",
    subject: "Innholdsplan {{monthName}} {{year}} klar for godkjenning",
    variables: ["monthName", "year", "itemCount", "pillarCount", "researchCount", "adminUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:28px 40px">
  <p style="color:#D4AF37;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Autopilot</p>
  <h2 style="color:#1C1C1C;margin:0 0 18px;font-size:22px;font-weight:400;font-family:Georgia,serif">Innholdsplan {{monthName}} {{year}}</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Autopiloten har foreslått en innholdsplan for <strong style="color:#C9A432">{{monthName}} {{year}}</strong>. Ingen artikler genereres før du har godkjent planen.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin-bottom:20px">
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px">
      <tr><td style="padding:6px 0;color:#888;width:170px">Artikler totalt</td><td style="padding:6px 0;color:#1C1C1C;font-weight:600;font-size:18px;font-family:Georgia,serif">{{itemCount}}</td></tr>
      <tr><td style="padding:6px 0;color:#888;border-top:1px solid #f0ebe3">Kjerneord (pillar)</td><td style="padding:6px 0;color:#1C1C1C;border-top:1px solid #f0ebe3">{{pillarCount}}</td></tr>
      <tr><td style="padding:6px 0;color:#888;border-top:1px solid #f0ebe3">Research-artikler</td><td style="padding:6px 0;color:#1C1C1C;border-top:1px solid #f0ebe3">{{researchCount}}</td></tr>
    </table>
  </div>
  <div style="text-align:center">
    <a href="{{adminUrl}}" style="display:inline-block;background:linear-gradient(135deg,#D4AF37,#E5C76B,#D4AF37);color:#1C1C1C;padding:13px 32px;border-radius:50px;text-decoration:none;font-weight:700;font-size:13px">Se og godkjenn planen</a>
  </div>
</div>`, FOOTER_ADMIN),
  },
  {
    type: "portal_alert",
    name: "KPI-varsel (portal)",
    subject: "[{{alertLabel}}] {{kpiType}} {{operatorLabel}} terskel — {{campaignName}}",
    variables: ["campaignName", "kpiType", "actualValue", "threshold", "operatorLabel", "alertLabel", "alertColor"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:28px 40px">
  <p style="color:#D4AF37;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">{{brandName}} Portal</p>
  <h2 style="color:#1C1C1C;margin:0 0 18px;font-size:22px;font-weight:400;font-family:Georgia,serif">KPI-varsel</h2>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:4px solid {{alertColor}};border-radius:8px;padding:20px 24px;margin-bottom:16px">
    <p style="color:{{alertColor}};margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">{{alertLabel}}</p>
    <h3 style="color:#1C1C1C;margin:0 0 16px;font-size:17px;font-weight:600;font-family:Georgia,serif">{{kpiType}} {{operatorLabel}} terskel</h3>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px">
      <tr><td style="padding:5px 0;color:#888;width:140px">Kampanje</td><td style="padding:5px 0;color:#1C1C1C">{{campaignName}}</td></tr>
      <tr><td style="padding:5px 0;color:#888">KPI</td><td style="padding:5px 0;color:#1C1C1C;font-weight:600">{{kpiType}}</td></tr>
      <tr><td style="padding:5px 0;color:#888">Faktisk verdi</td><td style="padding:5px 0;color:{{alertColor}};font-weight:700;font-size:18px;font-family:Georgia,serif">{{actualValue}}</td></tr>
      <tr><td style="padding:5px 0;color:#888">Terskel</td><td style="padding:5px 0;color:#1C1C1C">{{operatorLabel}} {{threshold}}</td></tr>
    </table>
  </div>
  <p style="color:#666;font-size:12px;margin:0;text-align:center">Logg inn på portalen for mer detaljer.</p>
</div>`, FOOTER_ADMIN),
  },
  {
    type: "ad_sync_error",
    name: "Annonse-sync feil",
    subject: "[Advarsel] {{platform}} annonse-sync feilet {{consecutiveErrors}}x",
    variables: ["platform", "errorMsg", "consecutiveErrors"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:28px 40px">
  <p style="color:#dc2626;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Annonse-sync feil</p>
  <h2 style="color:#1C1C1C;margin:0 0 18px;font-size:22px;font-weight:400;font-family:Georgia,serif">{{platform}} sync feilet</h2>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:4px solid #dc2626;border-radius:8px;padding:20px 24px;margin-bottom:16px">
    <p style="color:#333;margin:0 0 12px;font-size:14px;line-height:1.6">
      Sync mot <strong style="color:#1C1C1C">{{platform}}</strong> har feilet <strong style="color:#dc2626">{{consecutiveErrors}} ganger på rad</strong>.
    </p>
    <p style="color:#888;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase">Feilmelding</p>
    <pre style="background:#FAF8F5;border:1px solid #f0ebe3;padding:12px 14px;border-radius:6px;font-size:12px;color:#1C1C1C;overflow-x:auto;margin:0;white-space:pre-wrap;font-family:Menlo,monospace">{{errorMsg}}</pre>
  </div>
  <p style="color:#666;font-size:12px;margin:0;text-align:center">Sjekk API-nøklene under Markedsføring → Plattformtilkoblinger.</p>
</div>`, FOOTER_ADMIN),
  },
  {
    type: "video_approved",
    name: "Video godkjent",
    subject: "Din videoanmeldelse er godkjent — Her er ditt gavekort på 500 kr! 🎬",
    variables: ["firstName", "giftCardCode"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px 24px">
  <h2 style="color:#1C1C1C;margin:0 0 6px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Tusen takk for din fantastiske videoanmeldelse! Vi har gjennomgått og godkjent den.</p>
  <div style="background:#1C1C1C;border-radius:12px;padding:28px 24px;text-align:center;margin-bottom:20px">
    <p style="color:#D4AF37;margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Ditt gavekort</p>
    <p style="color:#fff;margin:0 0 12px;font-size:36px;font-weight:700;font-family:Georgia,serif">500 kr</p>
    <div style="background:#2a2a2a;border-radius:8px;padding:12px 20px;display:inline-block;margin-bottom:12px">
      <p style="color:#D4AF37;margin:0;font-size:18px;font-weight:700;letter-spacing:0.15em;font-family:Menlo,monospace">{{giftCardCode}}</p>
    </div>
    <p style="color:#999;margin:0;font-size:12px;line-height:1.5">Bruk koden ved neste bestilling på vitapura.com</p>
  </div>
</div>`),
  },
  {
    type: "abandoned_cart_sms",
    name: "Forlatt handlekurv (SMS)",
    subject: "SMS-melding",
    variables: ["firstName", "recoveryUrl"],
    htmlContent: `Hei {{firstName}}! Din {{brandName}}-bestilling venter. Fullfør her: {{recoveryUrl}}`,
  },
  {
    type: "portal_login_code",
    name: "Min side: Innloggingskode (e-post)",
    subject: "Din innloggingskode til Min side",
    variables: ["firstName", "code"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Bruk koden under for å logge inn på Min side. Koden er gyldig i 10 minutter.</p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:24px;text-align:center;margin-bottom:20px">
    <p style="color:#999;margin:0 0 8px;font-size:11px;letter-spacing:0.15em;text-transform:uppercase">Innloggingskode</p>
    <p style="color:#1C1C1C;margin:0;font-size:28px;font-weight:700;letter-spacing:0.4em;font-family:Menlo,monospace">{{code}}</p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Har du ikke bedt om denne koden? Du kan trygt ignorere e-posten.</p>
</div>`),
  },
  {
    // Task #2461 — B2B-invitasjon fra bedrifts-admin til ny kollega.
    type: "b2b_invitation",
    name: "B2B: Invitasjon fra kollega",
    subject: "{{inviterName}} har invitert deg til {{companyName}}",
    variables: ["inviterName", "companyName", "roleLabel", "acceptUrl", "expiresAt"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Du er invitert</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    <strong style="color:#1C1C1C">{{inviterName}}</strong> har invitert deg til å bli med på bedriftskontoen for <strong style="color:#1C1C1C">{{companyName}}</strong> hos {{brandName}}.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:20px 24px;margin-bottom:20px">
    <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Din rolle</p>
    <p style="margin:0;color:#1C1C1C;font-size:15px;font-family:Georgia,serif">{{roleLabel}}</p>
  </div>
  <div style="text-align:center;margin-bottom:16px">
    <a href="{{acceptUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.08em;text-transform:uppercase">Aksepter invitasjon</a>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0;text-align:center">Lenken utløper {{expiresAt}}. Hvis du ikke kjenner avsenderen, kan du trygt ignorere e-posten.</p>
</div>`),
  },
  {
    // Task #2699 — påminnelse til mottaker når B2B-invitasjon nærmer seg
    // utløp (typisk 48 t). Original aksept-token ligger kun i mottakerens
    // første invitasjon-e-post (vi lagrer bare hash), så denne malen peker
    // tilbake til opprinnelig mail og inviterer kollegaen om hjelp.
    type: "b2b_invitation_reminder",
    name: "B2B: Påminnelse om invitasjon (utløper snart)",
    subject: "Påminnelse: Din invitasjon til {{companyName}} utløper snart",
    variables: ["inviterName", "companyName", "roleLabel", "expiresAt"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Påminnelse</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Du har en åpen invitasjon fra <strong style="color:#1C1C1C">{{inviterName}}</strong> til bedriftskontoen for <strong style="color:#1C1C1C">{{companyName}}</strong> hos {{brandName}}. Invitasjonen utløper <strong style="color:#1C1C1C">{{expiresAt}}</strong>.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:20px 24px;margin-bottom:20px">
    <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Tildelt rolle</p>
    <p style="margin:0;color:#1C1C1C;font-size:15px;font-family:Georgia,serif">{{roleLabel}}</p>
  </div>
  <p style="color:#666;line-height:1.7;margin:0 0 14px;font-size:14px">
    Finn den opprinnelige invitasjons-e-posten fra oss og trykk på "Aksepter invitasjon"-knappen før fristen. Trenger du en ny invitasjon, kan {{inviterName}} sende deg en oppdatert lenke fra bedrifts-portalen.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Hvis du ikke kjenner avsenderen, kan du trygt ignorere e-posten.</p>
</div>`),
  },
  {
    type: "subscription_date_changed",
    name: "Min side: Neste leveranse flyttet",
    subject: "Vi har flyttet neste leveranse — {{brandName}}",
    variables: ["firstName", "newDate"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Du har flyttet din neste leveranse. Den nye datoen er <strong style="color:#1C1C1C">{{newDate}}</strong>.</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du kan endre datoen når som helst på Min side.</p>
</div>`),
  },
  {
    type: "subscription_skip_next",
    name: "Min side: Hoppet over neste leveranse",
    subject: "Vi hopper over neste leveranse — {{brandName}}",
    variables: ["firstName", "newDate"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Vi hopper over din neste leveranse som planlagt. Neste leveranse blir <strong style="color:#1C1C1C">{{newDate}}</strong>.</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du kan endre eller starte abonnementet når som helst på Min side.</p>
</div>`),
  },
  {
    type: "subscription_paused",
    name: "Min side: Abonnement pauset",
    subject: "Abonnementet ditt er pauset — {{brandName}}",
    variables: ["firstName", "untilLine"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Vi har pauset abonnementet ditt. {{untilLine}}</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du kan starte abonnementet igjen når du ønsker på Min side.</p>
</div>`),
  },
  {
    type: "subscription_resumed",
    name: "Min side: Abonnement gjenstartet",
    subject: "Abonnementet ditt er aktivt igjen — {{brandName}}",
    variables: ["firstName", "newDate"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Velkommen tilbake, {{firstName}}!</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Abonnementet ditt er aktivt igjen. Neste leveranse er planlagt <strong style="color:#1C1C1C">{{newDate}}</strong>.</p>
</div>`),
  },
  {
    type: "subscription_swapped",
    name: "Min side: Plan byttet",
    subject: "Vi har byttet abonnements-planen din — {{brandName}}",
    variables: ["firstName", "newPlanName", "timingLine", "newDate"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Du har byttet abonnementet ditt til <strong style="color:#1C1C1C">{{newPlanName}}</strong>. {{timingLine}}</p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 4px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Neste leveranse</p>
    <p style="color:#1C1C1C;margin:0;font-size:14px"><strong>{{newDate}}</strong></p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du kan endre eller si opp abonnementet når som helst på Min side.</p>
</div>`),
  },
  {
    type: "subscription_cancelled",
    name: "Min side: Abonnement sagt opp",
    subject: "Abonnementet ditt er sagt opp — {{brandName}}",
    variables: ["firstName", "endingLine"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Vi har registrert din oppsigelse. {{endingLine}}</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du er alltid velkommen tilbake. Vi setter pris på at du har vært kunde hos oss.</p>
</div>`),
  },
  // Task #1867 — dunning-flyt + tilhørende livsløps-varsler.
  {
    type: "subscription_payment_failed_1",
    name: "Min side: Mislykket betaling — forsøk 1",
    subject: "Vi fikk ikke trukket betaling — {{brandName}}",
    variables: ["firstName", "newDate", "failureReason"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 12px;font-size:14px">Vi fikk dessverre ikke trukket betaling for ditt neste abonnement-uttak. Det kan skyldes utløpt kort, manglende dekning eller en midlertidig feil hos banken.</p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 4px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Nytt forsøk</p>
    <p style="color:#1C1C1C;margin:0;font-size:14px"><strong>{{newDate}}</strong></p>
  </div>
  <p style="color:#666;line-height:1.7;margin:0 0 8px;font-size:14px">Oppdater betalingsmetoden din på Min side så slipper du å miste leveranser.</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Trenger du hjelp? Bare svar på denne e-posten.</p>
</div>`),
  },
  {
    type: "subscription_payment_failed_2",
    name: "Min side: Mislykket betaling — forsøk 2",
    subject: "Andre forsøk på betaling feilet — {{brandName}}",
    variables: ["firstName", "newDate", "failureReason"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 12px;font-size:14px">Vi har fortsatt ikke fått trukket betaling for abonnementet ditt. Vi gjør ett forsøk til den <strong style="color:#1C1C1C">{{newDate}}</strong>.</p>
  <p style="color:#666;line-height:1.7;margin:0 0 8px;font-size:14px">Vennligst sjekk og oppdater betalingskortet på Min side så vi kan fortsette leveransene som vanlig.</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Hvis betalingen ikke går igjennom, vil abonnementet bli kansellert etter neste forsøk.</p>
</div>`),
  },
  {
    type: "subscription_payment_failed_3",
    name: "Min side: Mislykket betaling — siste forsøk",
    subject: "Siste forsøk før kansellering — {{brandName}}",
    variables: ["firstName", "newDate", "failureReason"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 12px;font-size:14px">Dette er vårt siste forsøk på å trekke betaling for abonnementet ditt. Hvis det fortsatt feiler vil abonnementet bli avsluttet automatisk.</p>
  <div style="background:#fff;border:1px solid #f3d4d4;border-left:3px solid #c0392b;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 4px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Siste forsøk</p>
    <p style="color:#1C1C1C;margin:0;font-size:14px"><strong>{{newDate}}</strong></p>
  </div>
  <p style="color:#666;line-height:1.7;margin:0 0 8px;font-size:14px">Oppdater kortet ditt på Min side innen den datoen så holder vi abonnementet i gang.</p>
</div>`),
  },
  {
    type: "subscription_payment_recovered",
    name: "Min side: Betaling gjenopprettet",
    subject: "Betalingen gikk i orden — {{brandName}}",
    variables: ["firstName", "newDate"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Takk, {{firstName}}!</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 12px;font-size:14px">Betalingen for abonnementet ditt gikk i orden. Alt er som det skal igjen.</p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #2ecc71;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 4px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Neste leveranse</p>
    <p style="color:#1C1C1C;margin:0;font-size:14px"><strong>{{newDate}}</strong></p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du kan endre eller pause abonnementet når som helst på Min side.</p>
</div>`),
  },
  {
    type: "subscription_card_expiring_30d",
    name: "Min side: Kort utløper snart",
    subject: "Kortet ditt utløper snart — {{brandName}}",
    variables: ["firstName", "expiryMonth", "expiryYear"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 12px;font-size:14px">Betalingskortet vi har lagret for abonnementet ditt utløper <strong style="color:#1C1C1C">{{expiryMonth}}/{{expiryYear}}</strong>.</p>
  <p style="color:#666;line-height:1.7;margin:0 0 8px;font-size:14px">Oppdater kortet på Min side så vi kan fortsette leveransene uten avbrudd.</p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Det tar mindre enn ett minutt.</p>
</div>`),
  },
  {
    type: "subscription_pause_ending_7d",
    name: "Min side: Pause snart over",
    subject: "Pausen din er snart over — {{brandName}}",
    variables: ["firstName", "newDate"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 12px;font-size:14px">Pausen på abonnementet ditt avsluttes <strong style="color:#1C1C1C">{{newDate}}</strong>, og vi gjenopptar leveransene som planlagt.</p>
  <p style="color:#666;line-height:1.7;margin:0 0 8px;font-size:14px">Trenger du å forlenge pausen eller endre detaljer? Det fikser du på Min side.</p>
</div>`),
  },
  {
    type: "shipping_confirmation",
    name: "Pakken er sendt",
    subject: "Pakken din er på vei — {{brandName}}",
    variables: ["firstName", "orderNumber", "trackingNumber", "trackingUrl", "carrierName", "withdrawalDeadline"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har sendt pakken din. Det vanlige er at den ankommer i løpet av 1–3 virkedager.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Sporing</p>
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:14px"><strong>Ordre {{orderNumber}}</strong></p>
    <p style="color:#666;margin:0 0 10px;font-size:13px">{{carrierName}} · {{trackingNumber}}</p>
    <p style="margin:0"><a href="{{trackingUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;letter-spacing:0.05em">Spor pakken</a></p>
  </div>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:13px;font-weight:600">Du har 14 dagers angrerett</p>
    <p style="color:#666;margin:0;font-size:12px;line-height:1.6">
      Fristen løper fra dagen pakken er mottatt. Siste dag for å gi beskjed: <strong>{{withdrawalDeadline}}</strong>.
      Standardisert angreskjema følger som vedlegg, og du finner det også på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.
    </p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Spørsmål? Kontakt oss på <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    type: "shipping_label_ready",
    name: "Fraktlapp klar (utgående)",
    subject: "Fraktlappen er klar — {{brandName}} ordre {{orderNumber}}",
    variables: ["firstName", "orderNumber", "trackingNumber", "trackingUrl", "carrierName", "supportEmail", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har klargjort fraktlappen for ordre <strong>{{orderNumber}}</strong>. Pakken din er på vei ut — du kan følge forsendelsen med sporings-lenken under.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Sporing</p>
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:14px"><strong>Ordre {{orderNumber}}</strong></p>
    <p style="color:#666;margin:0 0 10px;font-size:13px">{{carrierName}} · {{trackingNumber}}</p>
    <p style="margin:0"><a href="{{trackingUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;letter-spacing:0.05em">Spor pakken</a></p>
  </div>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:13px;font-weight:600">Fraktlapp som vedlegg</p>
    <p style="color:#666;margin:0;font-size:12px;line-height:1.6">
      PDF-en med fraktlappen er vedlagt denne e-posten. Du finner også sporings-lenken på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.
    </p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Spørsmål? Kontakt oss på <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    type: "return_label_ready",
    name: "Returlapp klar",
    subject: "Returlappen er klar — {{brandName}} ordre {{orderNumber}}",
    variables: ["firstName", "orderNumber", "trackingNumber", "trackingUrl", "carrierName", "supportEmail", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har klargjort returlappen din for ordre <strong>{{orderNumber}}</strong>. Skriv ut lappen som ligger som PDF-vedlegg, fest den utenpå pakken og lever den hos nærmeste {{carrierName}}-utleveringssted.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Returforsendelse</p>
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:14px"><strong>Ordre {{orderNumber}}</strong></p>
    <p style="color:#666;margin:0 0 10px;font-size:13px">{{carrierName}} · {{trackingNumber}}</p>
    <p style="margin:0"><a href="{{trackingUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;letter-spacing:0.05em">Spor returen</a></p>
  </div>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0 0 6px;font-size:13px;font-weight:600">Slik gjør du</p>
    <ol style="color:#666;font-size:12px;line-height:1.7;margin:0;padding-left:18px">
      <li>Skriv ut PDF-vedlegget med returlappen.</li>
      <li>Pakk varen forsvarlig og fest fraktlappen utenpå pakken.</li>
      <li>Lever pakken hos nærmeste {{carrierName}}-utleveringssted.</li>
    </ol>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du følger returen på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>. Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    type: "invoice_issued",
    name: "Faktura utstedt",
    subject: "Faktura {{invoiceNumber}} — {{brandName}}",
    // Task #935 — `invoiceTotalFormatted` rendrer beløpet i ordrens
    // displayCurrency med NOK i parens (samme mønster som
    // order_confirmation). Beholder `invoiceTotal` for bakoverkompat
    // med admin-tilpassede maler som fortsatt har «kr {{invoiceTotal}}».
    variables: ["firstName", "invoiceNumber", "invoiceTotal", "invoiceTotalFormatted", "dueDate", "kid", "accountNumber", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Faktura for din bestilling er vedlagt som PDF. Du finner detaljene under.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;color:#333">
      <tr><td style="padding:4px 0;color:#888">Fakturanummer</td><td style="padding:4px 0;text-align:right"><strong>{{invoiceNumber}}</strong></td></tr>
      <tr><td style="padding:4px 0;color:#888">Beløp</td><td style="padding:4px 0;text-align:right"><strong>{{invoiceTotalFormatted}}</strong></td></tr>
      <tr><td style="padding:4px 0;color:#888">Forfall</td><td style="padding:4px 0;text-align:right">{{dueDate}}</td></tr>
      <tr><td style="padding:4px 0;color:#888">KID</td><td style="padding:4px 0;text-align:right;font-family:monospace">{{kid}}</td></tr>
      <tr><td style="padding:4px 0;color:#888">Kontonummer</td><td style="padding:4px 0;text-align:right;font-family:monospace">{{accountNumber}}</td></tr>
    </table>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du finner alltid fakturaen på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>. Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    type: "withdrawal_received",
    name: "Angrerett mottatt",
    subject: "Vi har mottatt din angremelding — {{brandName}}",
    variables: ["firstName", "orderNumber", "minSideUrl", "trackingSection"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har mottatt din melding om bruk av angreretten for ordre <strong>{{orderNumber}}</strong>.
    Vi behandler saken og kommer tilbake til deg så snart vi har mer informasjon — vanligvis innen 1–2 virkedager.
  </p>
  {{trackingSection}}
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0 0 6px;font-size:13px;font-weight:600">Hva skjer nå?</p>
    <ol style="color:#666;font-size:12px;line-height:1.7;margin:0;padding-left:18px">
      <li>Vi bekrefter saken og sender deg returinformasjon hvis du har mottatt produktet.</li>
      <li>Når varen er returnert (eller dokumentert sendt), refunderer vi kjøpesummen senest 14 dager etter mottatt erklæring.</li>
      <li>Refusjonen går tilbake til samme betalingsmiddel du brukte ved kjøp.</li>
    </ol>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du følger saken på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    // Task #2006 (RR-4) — sendes når lager flytter saken til
    // 'received_inspecting' (pakken er ankommet, blir vurdert).
    type: "withdrawal_received_inspecting",
    name: "Retur under inspeksjon",
    subject: "Vi inspiserer returen din — {{brandName}}",
    variables: ["firstName", "orderNumber", "statusUrl", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Pakken knyttet til ordre <strong>{{orderNumber}}</strong> er ankommet vårt lager og er nå under inspeksjon.
    Vi behandler refusjonen så snart inspeksjonen er ferdig — vanligvis innen 2 virkedager.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Følg saken her: <a href="{{statusUrl}}" style="color:#C9A432">{{statusUrl}}</a>. Spørsmål? <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    // Task #2006 (RR-4) — auto-utløp av godkjent retur som ikke er
    // sendt innen fristen. Kunden får mulighet til å gjenåpne via
    // support.
    type: "withdrawal_expired",
    name: "Returfrist utløpt",
    subject: "Returfristen for ordre {{orderNumber}} har utløpt — {{brandName}}",
    variables: ["firstName", "orderNumber", "approvedAt", "supportEmail", "statusUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har ikke registrert pakken i retur for ordre <strong>{{orderNumber}}</strong>.
    Saken ble godkjent {{approvedAt}}, og fristen for å sende varen er nå utløpt.
    Vi har derfor lukket saken automatisk.
  </p>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Hvis du allerede har sendt varen, eller ønsker å gjenåpne saken, kontakt oss på <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Status: <a href="{{statusUrl}}" style="color:#C9A432">{{statusUrl}}</a>.</p>
</div>`),
  },
  {
    // Task #2006 (RR-4) — printable PDF-fraktlapp.
    type: "withdrawal_method_printable_label",
    name: "Retur-metode: printbar fraktlapp",
    subject: "Slik returnerer du ordre {{orderNumber}} — {{brandName}}",
    variables: ["firstName", "orderNumber", "statusUrl", "deadlineDate", "carrierName", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Din angremelding for ordre <strong>{{orderNumber}}</strong> er godkjent. Slik returnerer du varen:
  </p>
  <ol style="color:#1C1C1C;font-size:14px;line-height:1.8;margin:0 0 20px;padding-left:20px">
    <li>Skriv ut fraktlappen vi sender deg som PDF (kommer i egen e-post).</li>
    <li>Pakk varen forsvarlig — gjerne i originalemballasjen.</li>
    <li>Lever pakken på nærmeste {{carrierName}}-utleveringssted innen <strong>{{deadlineDate}}</strong>.</li>
    <li>Vi refunderer beløpet senest 14 dager etter at varen er mottatt og inspisert.</li>
  </ol>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Følg saken: <a href="{{statusUrl}}" style="color:#C9A432">{{statusUrl}}</a>. Spørsmål? <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    // Task #2006 (RR-4) — QR-kode på utleveringssted, ingen utskrift.
    type: "withdrawal_method_dropoff_qr",
    name: "Retur-metode: QR-kode på utlevering",
    subject: "Returnér ordre {{orderNumber}} med QR-kode — {{brandName}}",
    variables: ["firstName", "orderNumber", "statusUrl", "deadlineDate", "carrierName", "qrUrl", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Din angremelding for ordre <strong>{{orderNumber}}</strong> er godkjent. Du slipper å skrive ut noe — bare ta med pakken og QR-koden under.
  </p>
  <ol style="color:#1C1C1C;font-size:14px;line-height:1.8;margin:0 0 20px;padding-left:20px">
    <li>Vis QR-koden på telefonen din: <a href="{{qrUrl}}" style="color:#C9A432">Åpne QR-kode</a></li>
    <li>Lever pakken på nærmeste {{carrierName}}-utleveringssted — de skanner koden og skriver ut fraktlappen for deg.</li>
    <li>Frist: <strong>{{deadlineDate}}</strong>.</li>
    <li>Vi refunderer beløpet senest 14 dager etter at varen er mottatt.</li>
  </ol>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Følg saken: <a href="{{statusUrl}}" style="color:#C9A432">{{statusUrl}}</a>. Spørsmål? <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    // Task #2006 (RR-4) — transportør henter hjemme.
    type: "withdrawal_method_pickup_at_home",
    name: "Retur-metode: henting hjemme",
    subject: "Vi henter pakken din — ordre {{orderNumber}}",
    variables: ["firstName", "orderNumber", "statusUrl", "pickupDateLine", "carrierName", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Din angremelding for ordre <strong>{{orderNumber}}</strong> er godkjent. Vi har bestilt henting hjemme hos deg gjennom {{carrierName}}.
  </p>
  <ol style="color:#1C1C1C;font-size:14px;line-height:1.8;margin:0 0 20px;padding-left:20px">
    <li>{{pickupDateLine}}</li>
    <li>Pakk varen forsvarlig og sett pakken godt synlig før hentetidspunktet.</li>
    <li>Du trenger ikke skrive ut noe — sjåføren har fraktlappen.</li>
    <li>Vi refunderer beløpet senest 14 dager etter at varen er mottatt.</li>
  </ol>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Følg saken: <a href="{{statusUrl}}" style="color:#C9A432">{{statusUrl}}</a>. Spørsmål? <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    // Task #2006 (RR-4) — kunde sender selv via vanlig post.
    type: "withdrawal_method_mail_to_address",
    name: "Retur-metode: send til vår adresse",
    subject: "Slik returnerer du ordre {{orderNumber}} — {{brandName}}",
    variables: ["firstName", "orderNumber", "statusUrl", "deadlineDate", "returnAddressBlock", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Din angremelding for ordre <strong>{{orderNumber}}</strong> er godkjent. Send pakken via vanlig post til:
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:16px 20px;margin:0 0 20px;font-size:13px;line-height:1.6;color:#1C1C1C">
    {{returnAddressBlock}}
  </div>
  <ol style="color:#1C1C1C;font-size:14px;line-height:1.8;margin:0 0 20px;padding-left:20px">
    <li>Pakk varen forsvarlig og legg ved en lapp med ordrenummer <strong>{{orderNumber}}</strong>.</li>
    <li>Send pakken så vi har den senest <strong>{{deadlineDate}}</strong>.</li>
    <li>Ta vare på sporings-/innleverings-kvitteringen til pengene er på konto.</li>
  </ol>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Følg saken: <a href="{{statusUrl}}" style="color:#C9A432">{{statusUrl}}</a>. Spørsmål? <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    type: "withdrawal_approved",
    name: "Angrerett godkjent",
    subject: "Din angremelding er godkjent — {{brandName}}",
    // Task #935 — `refundAmountFormatted` rendrer beløpet i ordrens
    // displayCurrency med NOK i parens. `refundAmount` beholdes for
    // bakoverkompat med admin-redigerte maler.
    variables: ["firstName", "orderNumber", "refundAmount", "refundAmountFormatted", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Din angremelding for ordre <strong>{{orderNumber}}</strong> er godkjent.
    Vi refunderer <strong>{{refundAmountFormatted}}</strong> til samme betalingsmiddel du brukte ved kjøp.
    Refusjonen kan ta 3–10 virkedager før den er synlig på kontoen din, avhengig av bank.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du finner saken på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    type: "withdrawal_rejected",
    name: "Angrerett avslått",
    subject: "Oppdatering på din angremelding — {{brandName}}",
    variables: ["firstName", "orderNumber", "rejectionReason", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har gjennomgått din melding om bruk av angreretten for ordre <strong>{{orderNumber}}</strong> og har dessverre ikke kunnet godkjenne saken.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#888;margin:0 0 4px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Begrunnelse</p>
    <p style="color:#1C1C1C;margin:0;font-size:13px;line-height:1.6">{{rejectionReason}}</p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Hvis du er uenig i avgjørelsen, ta kontakt med oss på <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>. Du kan også klage til Forbrukertilsynet eller Forbrukerklageutvalget.</p>
</div>`),
  },
  {
    type: "refund_receipt",
    name: "Refusjons-kvittering",
    subject: "Refusjon utført — {{brandName}}",
    // Task #935 — `refundAmountFormatted` rendrer beløpet i ordrens
    // displayCurrency med NOK i parens. `refundAmount` beholdes for
    // bakoverkompat med admin-redigerte maler.
    // Task #1619 — `refundBreakdownHtml` viser linje-for-linje + total i
    // begge valutaer ("kr 698 ≈ €60,72") når orderCurrency ≠
    // displayCurrency, basert på samme rateId (`kursPaaOrdreDato`) som
    // detalj-drawer-en og refusjons-modalen. Tom streng når valutaene
    // er like — da rendres bare det enkle Beløp-feltet under.
    variables: ["firstName", "orderNumber", "refundAmount", "refundAmountFormatted", "refundBreakdownHtml", "refundReference", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har gjennomført refusjonen knyttet til ordre <strong>{{orderNumber}}</strong>.
  </p>
  {{refundBreakdownHtml}}
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;color:#333">
      <tr><td style="padding:4px 0;color:#888">Beløp</td><td style="padding:4px 0;text-align:right"><strong>{{refundAmountFormatted}}</strong></td></tr>
      <tr><td style="padding:4px 0;color:#888">Referanse</td><td style="padding:4px 0;text-align:right;font-family:monospace">{{refundReference}}</td></tr>
    </table>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Beløpet kan ta 3–10 virkedager før det er synlig på kontoen din. Detaljene finnes på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    // Task #1093 — refusjons-flyten i `refunds`-tabellen sender egne
    // varsler (ikke samme rad som `withdrawal_requests`). Vi har en
    // status pr admin-action: approve, receive_restock, mark_done,
    // reject. `refund_receipt` over gjenbrukes for `mark_done`.
    type: "refund_approved",
    name: "Refusjon godkjent",
    subject: "Refusjonen din er godkjent — {{brandName}}",
    variables: ["firstName", "orderNumber", "refundAmount", "refundAmountFormatted", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har godkjent refusjonen knyttet til ordre <strong>{{orderNumber}}</strong>.
    Beløpet på <strong>{{refundAmountFormatted}}</strong> tilbakeføres til samme betalingsmiddel du brukte ved kjøp.
    Du får en ny e-post når selve utbetalingen er gjennomført.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du følger saken på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    type: "refund_rejected",
    name: "Refusjon avslått",
    subject: "Oppdatering på din refusjonssak — {{brandName}}",
    variables: ["firstName", "orderNumber", "refundAmount", "refundAmountFormatted", "rejectionReason", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har gjennomgått refusjonssaken for ordre <strong>{{orderNumber}}</strong> (<strong>{{refundAmountFormatted}}</strong>) og har dessverre ikke kunnet godkjenne den.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#888;margin:0 0 4px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Begrunnelse</p>
    <p style="color:#1C1C1C;margin:0;font-size:13px;line-height:1.6">{{rejectionReason}}</p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Hvis du er uenig i avgjørelsen, ta kontakt med oss på <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
  },
  {
    type: "refund_received",
    name: "Returvare mottatt",
    subject: "Vi har mottatt returen din — {{brandName}}",
    variables: ["firstName", "orderNumber", "refundAmount", "refundAmountFormatted", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Takk! Vi har mottatt returen knyttet til ordre <strong>{{orderNumber}}</strong> og registrert varen i lageret.
    Vi behandler refusjonen på <strong>{{refundAmountFormatted}}</strong> nå og sender deg en ny e-post når beløpet er overført.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du følger saken på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    type: "customer_address_changed",
    name: "Min side: Leveringsadresse oppdatert",
    subject: "Vi har oppdatert leveringsadressen din — {{brandName}}",
    variables: ["firstName", "address", "zipCode", "city", "fullAddress"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">Vi har oppdatert leveringsadressen for fremtidige leveranser:</p>
  <div style="background:#FFF;border:1px solid #EAE6DD;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0;line-height:1.6;font-size:14px"><strong>{{address}}</strong><br>{{zipCode}} {{city}}</p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Endringen gjelder fra og med din neste leveranse. Du kan endre adressen igjen når som helst på Min side.</p>
</div>`),
  },
  {
    type: "winback_step1",
    name: "Win-back steg 1 — påminnelse om verdi (dag 7)",
    subject: "Hei {{firstName}}, vi savner deg allerede",
    variables: ["firstName", "minSideUrl", "reactivateUrl", "recommendedProducts"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    Du sa nylig opp abonnementet ditt — det er helt greit, og vi setter pris på tiden du har vært kunde. Vi ville bare minne om hva du går glipp av:
  </p>
  <ul style="color:#444;font-size:13px;line-height:1.8;margin:0 0 18px;padding-left:20px">
    <li>Daglig betakaroten for naturlig, gylden glød</li>
    <li>Levering rett til døra hver 30. dag — ingen påminnelser</li>
    <li>Pause, hopp over eller endre når du vil</li>
  </ul>
  <div style="text-align:center;margin:18px 0">
    <a href="{{reactivateUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Aktiver abonnementet på nytt</a>
  </div>
  <div style="margin:18px 0 12px">
    <p style="color:#1C1C1C;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;margin:0 0 8px">Anbefalt for deg</p>
    {{recommendedProducts}}
  </div>
  <p style="color:#999;font-size:12px;margin:0">Du kan også styre kontoen din på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    type: "winback_step2",
    name: "Win-back steg 2 — sosial proof / nytt produkt (dag 21)",
    subject: "{{firstName}}, dette sier andre etter 60 dager",
    variables: ["firstName", "minSideUrl", "reactivateUrl", "recommendedProducts"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    De fleste av kundene våre rapporterer den synlige forskjellen først etter 4–6 uker — det er da betakaroten har bygget seg opp i huden.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin-bottom:18px">
    <p style="color:#1C1C1C;margin:0 0 6px;font-size:14px;font-style:italic;line-height:1.6">
      "Tok flere uker før jeg så det selv, men nå kommenterer alle hudfargen min. Holder meg gylden hele året."
    </p>
    <p style="color:#999;margin:0;font-size:12px">— Maria, kunde i 9 måneder</p>
  </div>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Vi har også oppgradert formelen og pakker nå pakkene i mørkere kapsler som beskytter virkestoffene bedre.
  </p>
  <div style="text-align:center;margin:18px 0">
    <a href="{{reactivateUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Prøv igjen — nye {{brandName}}</a>
  </div>
  <div style="margin:18px 0 12px">
    <p style="color:#1C1C1C;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;margin:0 0 8px">Andre favoritter</p>
    {{recommendedProducts}}
  </div>
  <p style="color:#999;font-size:12px;margin:0;text-align:center">Du finner oss alltid på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
  },
  {
    type: "winback_step3",
    name: "Win-back steg 3 — rabatt-tilbud (dag 45)",
    subject: "{{firstName}} — {{discountAmount}} kr i kreditt hvis du kommer tilbake",
    variables: ["firstName", "discountAmount", "discountCode", "reactivateUrl", "minSideUrl", "recommendedProducts"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Vi vil veldig gjerne ha deg tilbake. Som takk for at du har vært kunde, har vi reservert <strong>{{discountAmount}} kr i kreditt</strong> til neste bestilling.
  </p>
  <div style="background:#1C1C1C;color:#fff;border-radius:10px;padding:24px;margin-bottom:18px;text-align:center">
    <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Din kreditt</p>
    <p style="margin:0 0 4px;font-size:36px;font-family:Georgia,serif;color:#fff">{{discountAmount}} kr</p>
    <p style="margin:0;font-size:12px;color:#999">Bruk koden <strong style="color:#D4AF37">{{discountCode}}</strong> i kassen</p>
  </div>
  <div style="text-align:center;margin:18px 0">
    <a href="{{reactivateUrl}}" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Hent tilbudet</a>
  </div>
  <div style="margin:18px 0 12px">
    <p style="color:#1C1C1C;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;margin:0 0 8px">Plukket ut til deg</p>
    {{recommendedProducts}}
  </div>
  <p style="color:#999;font-size:11px;margin:0;text-align:center">Tilbudet er personlig og gjelder de neste 14 dagene. <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a></p>
</div>`),
  },
];

// Task #1892 — Innboks P2: auto-kvittering ved ny inbound-tråd.
DEFAULT_TEMPLATES.push({
  type: "support_auto_ack",
  name: "Auto-kvittering — innboks (e-post)",
  subject: "Re: {{originalSubject}} — vi har mottatt henvendelsen din",
  variables: ["firstName", "originalSubject", "supportEmail"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Takk for at du tok kontakt. Vi har mottatt henvendelsen din og kommer tilbake til deg så snart som mulig — vanligvis innen én virkedag.
  </p>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Trenger du å legge til informasjon? Bare svar på denne e-posten — så havner svaret i samme sak.</p>
</div>`),
});

// Task #845 — Vita Pura tilfredshets-undersøkelse 2026.
DEFAULT_TEMPLATES.push({
  type: "survey_invitation_satisfaction",
    name: "Vita Pura — Tilfredshets-undersøkelse 2026 (invitasjon)",
    subject: "Hei {{firstName}}, vi vil gjerne høre din mening 🌿",
    variables: ["firstName", "surveyTitle", "surveyUrl", "rewardDescription"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi i Vita Pura jobber kontinuerlig for å bli bedre, og vi setter veldig pris på om du vil dele din erfaring med produktene du har prøvd. Det tar bare 2-3 minutter.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin-bottom:24px">
    <p style="color:#D4AF37;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Som takk</p>
    <p style="color:#555;margin:0;font-size:13px;line-height:1.6">{{rewardDescription}}</p>
  </div>
  <div style="text-align:center;margin:24px 0">
    <a href="{{surveyUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:14px;letter-spacing:0.1em;text-transform:uppercase">Start undersøkelsen</a>
  </div>
  <p style="color:#888;font-size:12px;line-height:1.6;margin:0 0 8px">
    Lenken er personlig og kan kun brukes én gang. Du kan se vilkårene for undersøkelsen <a href="https://vitapura.com/vilkar/tilfredshets-undersokelse" style="color:#C9A432">her</a>.
  </p>
  <p style="color:#888;font-size:12px;margin:0">Spørsmål? Svar på denne e-posten eller kontakt <a href="mailto:support@vitapura.com" style="color:#C9A432">support@vitapura.com</a>.</p>
</div>`),
  },
  {
    type: "survey_thank_you_satisfaction",
    name: "Vita Pura — Takk for undersøkelsen + 100 kr gavekort",
    subject: "Takk! Her er ditt 100 kr gavekort 🎁",
    variables: ["firstName", "giftCardCode", "giftCardAmount", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Tusen takk, {{firstName}}!</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 20px;font-size:14px">
    Svaret ditt hjelper oss å forbedre Vita Pura. Som lovet — her er ditt gavekort på <strong>{{giftCardAmount}}</strong> som kan brukes på alle våre fronter (vitapura.com, virena.no og jerngryter.no).
  </p>
  <div style="background:#fff;border:2px dashed #D4AF37;border-radius:8px;padding:24px;text-align:center;margin-bottom:24px">
    <p style="color:#888;margin:0 0 8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Din gavekort-kode</p>
    <p style="color:#1C1C1C;font-family:'Courier New',monospace;font-size:22px;letter-spacing:0.15em;margin:0;font-weight:700">{{giftCardCode}}</p>
  </div>
  <p style="color:#555;line-height:1.6;font-size:13px;margin:0 0 16px">
    Vi sender deg snart en oppfølging med valgfrie ekstra-tilbud (300/500 kr for bilder eller video). Følg med i e-postkassen.
  </p>
  <div style="text-align:center;margin:16px 0">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:12px 28px;text-decoration:none;border-radius:6px;font-size:13px;letter-spacing:0.05em">Se saldo på Min side</a>
  </div>
</div>`),
  },
  {
    type: "survey_followup_negative",
    name: "Vita Pura — Oppfølging ved negativt svar",
    subject: "Vi vil gjerne hjelpe — kan vi ringe deg?",
    variables: ["firstName", "supportPhone", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Takk for ærligheten i svarene dine. Vi tar tilbakemeldingen på alvor og vil gjerne høre mer om hva som ikke fungerte for deg, slik at vi kan rette det opp.
  </p>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    En kunde-rådgiver kontakter deg innen 2 virkedager. Hvis det haster kan du nå oss på <a href="tel:{{supportPhone}}" style="color:#C9A432">{{supportPhone}}</a> eller <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.
  </p>
</div>`),
  },
  {
    type: "survey_reminder_satisfaction",
    name: "Vita Pura — Påminnelse: tilfredshets-undersøkelsen venter",
    subject: "Vi venter fortsatt på din mening, {{firstName}} 🌿",
    variables: ["firstName", "surveyUrl", "rewardDescription"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi sendte deg en undersøkelse for en uke siden, men har ikke hørt fra deg ennå. Det tar bare 2-3 minutter å svare, og vi setter stor pris på din tilbakemelding.
  </p>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">{{rewardDescription}}</p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{surveyUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:14px;letter-spacing:0.1em;text-transform:uppercase">Svar nå</a>
  </div>
</div>`),
  },
  {
    type: "survey_offer_step2_image",
    name: "Vita Pura — Tilbud: Del bilde og få 300 kr",
    subject: "Del et bilde — få 300 kr i gavekort 📸",
    variables: ["firstName", "resumeUrl", "expiresAt"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Tusen takk, {{firstName}}!</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vil du dele et bilde av resultatene dine med Vita Pura? Vi gir deg <strong>300 kr i gavekort</strong> for ett godkjent bilde som vi kan bruke i markedsføring (etter din godkjenning).
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{resumeUrl}}" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:14px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Last opp bilde</a>
  </div>
  <p style="color:#888;font-size:12px;margin:0">Tilbudet utløper {{expiresAt}}.</p>
</div>`),
  },
  {
    type: "survey_offer_step2_video",
    name: "Vita Pura — Tilbud: Del video og få 500 kr",
    subject: "Del en kort video — få 500 kr i gavekort 🎬",
    variables: ["firstName", "resumeUrl", "expiresAt"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    En kort video (15-60 sek) av din erfaring med Vita Pura gir deg <strong>500 kr i gavekort</strong>. Behøver ikke være polert — det viktigste er at det er ekte.
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{resumeUrl}}" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:14px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Last opp video</a>
  </div>
  <p style="color:#888;font-size:12px;margin:0">Tilbudet utløper {{expiresAt}}.</p>
</div>`),
  },
  {
    type: "survey_offer_step3_interview",
    name: "Vita Pura — Tilbud: Intervju (5 000 kr/årsforbruk)",
    subject: "Vi vil intervjue deg — gavekort tilsvarende ett års forbruk",
    variables: ["firstName", "resumeUrl", "expiresAt"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi vil gjerne intervjue deg (ca. 30 min, video) om din erfaring med Vita Pura. Som takk gir vi deg et gavekort på <strong>5 000 kr eller ett års forbruk</strong> av ditt favorittprodukt — du velger.
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{resumeUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:14px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Meld interesse</a>
  </div>
  <p style="color:#888;font-size:12px;margin:0">Tilbudet utløper {{expiresAt}}. Vi kontakter deg innen 5 virkedager etter påmelding.</p>
</div>`),
  },
  {
    type: "survey_ugc_image_approved",
    name: "Vita Pura — Bilde godkjent (300 kr utstedt)",
    subject: "Tusen takk! 300 kr gavekort for bilde-bidraget 📸",
    variables: ["firstName", "giftCardCode", "giftCardAmount", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Tusen takk, {{firstName}}!</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 20px;font-size:14px">
    Bildet ditt er godkjent og kan brukes i Vita Puras markedsføring. Som lovet — her er ditt gavekort på <strong>{{giftCardAmount}}</strong>.
  </p>
  <div style="background:#fff;border:2px dashed #D4AF37;border-radius:8px;padding:24px;text-align:center;margin-bottom:24px">
    <p style="color:#888;margin:0 0 8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Din gavekort-kode</p>
    <p style="color:#1C1C1C;font-family:'Courier New',monospace;font-size:22px;letter-spacing:0.15em;margin:0;font-weight:700">{{giftCardCode}}</p>
  </div>
  <div style="text-align:center;margin:16px 0">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:12px 28px;text-decoration:none;border-radius:6px;font-size:13px;letter-spacing:0.05em">Se saldo på Min side</a>
  </div>
</div>`),
  },
  {
    type: "survey_ugc_image_rejected",
    name: "Vita Pura — Bilde ikke godkjent",
    subject: "Bildet ditt — vi måtte dessverre takke nei",
    variables: ["firstName", "rejectionReason", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Tusen takk for at du sendte inn et bilde — vi setter pris på engasjementet. Dessverre kunne vi ikke godkjenne dette bidraget.
  </p>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px"><strong>Begrunnelse:</strong> {{rejectionReason}}</p>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Du er hjertelig velkommen til å sende inn et nytt bilde via samme lenke. Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.
  </p>
</div>`),
  },
  {
    type: "survey_ugc_video_approved",
    name: "Vita Pura — Video godkjent (500 kr utstedt)",
    subject: "Tusen takk! 500 kr gavekort for video-bidraget 🎬",
    variables: ["firstName", "giftCardCode", "giftCardAmount", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Tusen takk, {{firstName}}!</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 20px;font-size:14px">
    Videoen din er godkjent og kan brukes i Vita Puras markedsføring. Som lovet — her er ditt gavekort på <strong>{{giftCardAmount}}</strong>.
  </p>
  <div style="background:#fff;border:2px dashed #D4AF37;border-radius:8px;padding:24px;text-align:center;margin-bottom:24px">
    <p style="color:#888;margin:0 0 8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Din gavekort-kode</p>
    <p style="color:#1C1C1C;font-family:'Courier New',monospace;font-size:22px;letter-spacing:0.15em;margin:0;font-weight:700">{{giftCardCode}}</p>
  </div>
  <div style="text-align:center;margin:16px 0">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:12px 28px;text-decoration:none;border-radius:6px;font-size:13px;letter-spacing:0.05em">Se saldo på Min side</a>
  </div>
</div>`),
  },
  {
    type: "survey_ugc_video_rejected",
    name: "Vita Pura — Video ikke godkjent",
    subject: "Videoen din — vi måtte dessverre takke nei",
    variables: ["firstName", "rejectionReason", "supportEmail"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Tusen takk for at du sendte inn en video — vi setter pris på innsatsen. Dessverre kunne vi ikke godkjenne dette bidraget.
  </p>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px"><strong>Begrunnelse:</strong> {{rejectionReason}}</p>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Du er hjertelig velkommen til å sende inn en ny video via samme lenke. Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.
  </p>
</div>`),
  },
  {
    type: "survey_reminder_satisfaction_14d",
    name: "Vita Pura — Påminnelse 14 dager (siste sjanse nærmer seg)",
    subject: "Vi har ikke hørt fra deg, {{firstName}} — 7 dager igjen",
    variables: ["firstName", "surveyUrl", "rewardDescription"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 16px;font-size:14px">
    Det er to uker siden vi sendte deg undersøkelsen, og lenken utløper om 7 dager. {{rewardDescription}}
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{surveyUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:14px;letter-spacing:0.1em;text-transform:uppercase">Svar nå</a>
  </div>
</div>`),
  },
  {
    type: "survey_interview_thank_you",
    name: "Vita Pura — Takk for intervjuet (5 000 kr utstedt)",
    subject: "Tusen takk for intervjuet — her er ditt gavekort 🎁",
    variables: ["firstName", "giftCardCode", "giftCardAmount", "minSideUrl"],
    htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Tusen takk, {{firstName}}!</h2>
  <p style="color:#555;line-height:1.7;margin:0 0 20px;font-size:14px">
    Som lovet — her er ditt gavekort på <strong>{{giftCardAmount}}</strong> som takk for at du tok deg tid til intervjuet.
  </p>
  <div style="background:#fff;border:2px dashed #D4AF37;border-radius:8px;padding:24px;text-align:center;margin-bottom:24px">
    <p style="color:#888;margin:0 0 8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Din gavekort-kode</p>
    <p style="color:#1C1C1C;font-family:'Courier New',monospace;font-size:22px;letter-spacing:0.15em;margin:0;font-weight:700">{{giftCardCode}}</p>
  </div>
  <div style="text-align:center;margin:16px 0">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#fff;padding:12px 28px;text-decoration:none;border-radius:6px;font-size:13px;letter-spacing:0.05em">Se saldo på Min side</a>
  </div>
</div>`),
  },
  {
  type: "reorder_invitation",
  name: "Re-bestilling — invitasjon (e-post)",
  subject: "Det er {{intervalDays}} dager siden — bestill med ett klikk",
  variables: ["firstName", "intervalDays", "reorderUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Det er <strong>{{intervalDays}} dager</strong> siden ditt forrige kjøp — kanskje på tide å fylle på? Vi har gjort det enkelt: ett trykk og du får varen sendt til samme adresse, betalt med samme metode som sist.
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{reorderUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Bestill med ett klikk</a>
  </div>
  <p style="color:#999;font-size:11px;margin:0;text-align:center">Lenken er personlig og gjelder i 7 dager.</p>
</div>`),
});

// proaktiv "Tomt-snart"-prognose. Sendes ~5–10 dager før
// kundens forventede utløp, med en signert engangs-lenke som åpner en
// ferdig handlekurv på storefrontet.
DEFAULT_TEMPLATES.push({
  type: "replenishment_prediction",
  name: "Tomt snart — proaktiv påminnelse (e-post)",
  subject: "Du går snart tom for {{productName}} — vi har gjort jobben",
  variables: ["firstName", "productName", "daysUntilRunout", "prefillUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Basert på dine tidligere bestillinger ser det ut som du går tom for <strong>{{productName}}</strong> om cirka <strong>{{daysUntilRunout}} dager</strong>. Vi har gjort handlekurven klar — ett trykk og du sendes rett til kassen.
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{prefillUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Åpne min handlekurv</a>
  </div>
  <p style="color:#999;font-size:11px;margin:0;text-align:center">Lenken er personlig og gjelder i 14 dager.</p>
</div>`),
});

// Task #631 — proaktive sporings-varsler. Sendes når carrier-event
// `out_for_delivery` registreres på en utgående shipment. Idempotent
// via UNIQUE INDEX (related_order_id, kind) i email_outbox.
DEFAULT_TEMPLATES.push({
  type: "shipment_out_for_delivery",
  name: "Pakken er ute for levering",
  subject: "Pakken din er ute for levering i dag — {{brandName}}",
  variables: ["firstName", "orderNumber", "trackingNumber", "trackingUrl", "carrierName", "supportEmail", "minSideUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Gode nyheter — pakken din for ordre <strong>{{orderNumber}}</strong> er ute for levering i dag.
    Sørg gjerne for at noen er tilgjengelig på leveringsadressen.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Sporing</p>
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:14px"><strong>Ordre {{orderNumber}}</strong></p>
    <p style="color:#666;margin:0 0 10px;font-size:13px">{{carrierName}} · {{trackingNumber}}</p>
    <p style="margin:0"><a href="{{trackingUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;letter-spacing:0.05em">Følg pakken live</a></p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du finner alltid status på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>. Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
});

// Task #631 — bekreftelse når carrier rapporterer at pakken er
// levert. Reduserer "hvor er pakken min?"-henvendelser fordi kunden
// får aktiv beskjed i stedet for å måtte sjekke selv.
DEFAULT_TEMPLATES.push({
  type: "shipment_delivered",
  name: "Pakken er levert",
  subject: "Pakken din er levert — {{brandName}}",
  variables: ["firstName", "orderNumber", "trackingNumber", "trackingUrl", "carrierName", "supportEmail", "minSideUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Pakken din for ordre <strong>{{orderNumber}}</strong> er levert. Vi håper du blir fornøyd med {{brandName}}!
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:20px 24px;margin:0 0 20px">
    <p style="color:#999;margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Leveransedetaljer</p>
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:14px"><strong>Ordre {{orderNumber}}</strong></p>
    <p style="color:#666;margin:0 0 10px;font-size:13px">{{carrierName}} · {{trackingNumber}}</p>
    <p style="margin:0"><a href="{{trackingUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;letter-spacing:0.05em">Se leveringsbevis</a></p>
  </div>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0 0 4px;font-size:13px;font-weight:600">Mangler du pakken?</p>
    <p style="color:#666;margin:0;font-size:12px;line-height:1.6">
      Hvis du ikke har mottatt pakken, sjekk først med naboer og leveringssted. Får du den fortsatt ikke til rette,
      ta kontakt med oss på <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a> innen 7 dager.
    </p>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du finner ordren på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
});

// Task #631 — bekreftelse til kunden når retur-pakken er ankommet
// lager. Setter forventning om at refusjon vil bli behandlet.
DEFAULT_TEMPLATES.push({
  type: "withdrawal_returned_at_warehouse",
  name: "Returpakken er mottatt på lager",
  subject: "Vi har mottatt returen din — {{brandName}}",
  variables: ["firstName", "orderNumber", "supportEmail", "minSideUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Returpakken din for ordre <strong>{{orderNumber}}</strong> er nå ankommet vårt lager.
    Vi går gjennom innholdet og behandler refusjonen — du får en ny e-post så snart pengene er på vei tilbake.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:16px 20px;margin:0 0 20px">
    <p style="color:#1C1C1C;margin:0 0 6px;font-size:13px;font-weight:600">Hva skjer nå?</p>
    <ol style="color:#666;font-size:12px;line-height:1.7;margin:0;padding-left:18px">
      <li>Vi kontrollerer returen mot din angremelding (1–2 virkedager).</li>
      <li>Refusjonen sendes til samme betalingsmiddel du brukte ved kjøp.</li>
      <li>Du får en bekreftelse på e-post når refusjonen er gjennomført.</li>
    </ol>
  </div>
  <p style="color:#999;font-size:12px;line-height:1.5;margin:0">Du følger saken på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>. Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a>.</p>
</div>`),
});

// Task #1129 — bekreftelse til kunden når de legger en linje til på en
// allerede eksisterende ordre via Takk-sidens "Vil du ha mer?"-blokk.
// Vi viser den nye linjen, gammel og ny totalsum, og minner om at
// ordren fortsatt sendes som én pakke (ingen ekstra fraktgebyr).
DEFAULT_TEMPLATES.push({
  type: "order_addition",
  name: "Vare lagt til ordren",
  subject: "Vi har lagt {{addedProductName}} til ordre #{{orderNumber}}",
  variables: [
    "firstName",
    "orderNumber",
    "addedProductName",
    "addedQuantity",
    "addedLineTotalFormatted",
    "previousTotalFormatted",
    "newTotalFormatted",
    "supportEmail",
    "minSideUrl",
  ],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Vi har lagt en ny vare til ordre <strong>#{{orderNumber}}</strong>. Den blir sendt sammen med resten av bestillingen — du betaler ikke ekstra frakt.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin-bottom:16px">
    <p style="margin:0 0 4px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Ny linje</p>
    <p style="margin:0 0 6px;color:#1C1C1C;font-size:15px;font-family:Georgia,serif">{{addedQuantity}} × {{addedProductName}}</p>
    <p style="margin:0;color:#666;font-size:13px">Sum for tilleggslinjen: <strong style="color:#1C1C1C">{{addedLineTotalFormatted}}</strong></p>
  </div>
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff;border:1px solid #e8e4de;border-radius:8px;margin-bottom:16px">
    <tr><td style="padding:12px 22px;color:#666;font-size:13px">Tidligere total</td><td style="padding:12px 22px;text-align:right;color:#666;font-size:13px;text-decoration:line-through">{{previousTotalFormatted}}</td></tr>
    <tr><td style="padding:12px 22px;color:#1C1C1C;font-size:14px;font-weight:600;border-top:1px solid #e8e4de">Ny total</td><td style="padding:12px 22px;text-align:right;color:#C9A432;font-size:16px;font-weight:600;border-top:1px solid #e8e4de">{{newTotalFormatted}}</td></tr>
  </table>
  <div style="background:#1C1C1C;border-radius:8px;padding:16px 22px;text-align:center">
    <p style="color:#aaa;margin:0;font-size:12px">Spørsmål? <a href="mailto:{{supportEmail}}" style="color:#D4AF37;text-decoration:none">{{supportEmail}}</a> · <a href="{{minSideUrl}}" style="color:#D4AF37;text-decoration:none">Min side</a></p>
  </div>
</div>`),
});

// Task #1939 — Tilbud sendt til kunde. Inneholder kort sammendrag og
// public-lenken til /tilbud/:token. Sendes via `sendOfferEmail` etter at
// admin-trykker "Send" og status er satt til 'sent'. Selve aksept skjer
// på public-siden — denne malen er kun "her er tilbudet ditt".
DEFAULT_TEMPLATES.push({
  type: "offer_sent",
  name: "Tilbud sendt",
  subject: "Tilbud fra {{brandName}} — {{totalKr}}",
  variables: ["customerName", "totalKr", "expiresAt", "publicUrl", "notes"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{customerName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 20px;font-size:14px">
    Du har mottatt et tilbud fra oss. Trykk på knappen under for å se detaljene og akseptere tilbudet på nettsiden.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:22px 24px;margin-bottom:18px">
    <p style="margin:0 0 4px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Totalbeløp</p>
    <p style="margin:0 0 14px;color:#1C1C1C;font-size:22px;font-family:Georgia,serif">{{totalKr}}</p>
    <p style="margin:0;color:#666;font-size:13px">Gyldig til: <strong style="color:#1C1C1C">{{expiresAt}}</strong></p>
  </div>
  {{notes}}
  <div style="text-align:center;margin:24px 0 8px">
    <a href="{{publicUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Se og aksepter tilbud</a>
  </div>
  <p style="color:#999;font-size:11px;margin:14px 0 0;text-align:center;word-break:break-all">{{publicUrl}}</p>
</div>`),
});

// Task #1127 — AI-copilot-handlingen `reactivate_cancelled_subscription`
// (server/ai-copilot.ts) køer en `communication_logs`-rad med
// `type='subscription_winback'` og status='queued'. Outbox-flushen i
// `server/jobs/outbox-flush.ts` plukker disse opp og renderer denne
// malen før sending. Skiller seg fra `winback_step3` ved at rabatt-
// prosenten er bestemt av AI-forslaget (default 15%) og at det kun
// finnes én utsending pr. kansellert abonnement (ikke en sekvens).
DEFAULT_TEMPLATES.push({
  type: "subscription_winback",
  name: "Vinn-tilbake (AI-copilot bulk-utsending)",
  subject: "Hei {{firstName}}, vi vil gjerne ha deg tilbake — {{discountPct}}% rabatt",
  variables: ["firstName", "discountPct", "reactivateUrl", "minSideUrl", "recommendedProducts"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Du sa nylig opp {{brandName}}-abonnementet ditt. Vi setter pris på tiden du har vært kunde — og vi vil veldig gjerne ha deg tilbake.
  </p>
  <p style="color:#666;line-height:1.7;margin:0 0 18px;font-size:14px">
    Som takk får du <strong>{{discountPct}}% rabatt</strong> på din neste leveranse hvis du aktiverer abonnementet på nytt.
  </p>
  <div style="background:#1C1C1C;color:#fff;border-radius:10px;padding:24px;margin-bottom:18px;text-align:center">
    <p style="margin:0 0 6px;color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Din rabatt</p>
    <p style="margin:0;font-size:36px;font-family:Georgia,serif;color:#fff">{{discountPct}}%</p>
    <p style="margin:6px 0 0;font-size:12px;color:#999">Trekkes automatisk på neste leveranse</p>
  </div>
  <div style="text-align:center;margin:18px 0">
    <a href="{{reactivateUrl}}" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Aktiver abonnementet på nytt</a>
  </div>
  <div style="margin:18px 0 12px">
    <p style="color:#1C1C1C;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;margin:0 0 8px">Anbefalt for deg</p>
    {{recommendedProducts}}
  </div>
  <p style="color:#999;font-size:11px;margin:0;text-align:center">Du kan også styre kontoen din på <a href="{{minSideUrl}}" style="color:#C9A432">Min side</a>.</p>
</div>`),
});

// Task #1127 — Reminder-flushen (`server/jobs/invoice-reminders.ts`)
// renderer denne malen for hver `invoice_reminders`-rad med
// `kind='inkasso_notice'` som ikke har emailMessageId enda. Tilfreds-
// stiller Inkassoloven §9 — varsler kunden 14 dager før eventuell
// videresending til inkasso-partner.
// Task #950 — vennlig betalings-påminnelse (kind='reminder_1') sendes av
// `processInvoiceRemindersFlush` på e-post-stien. Bruker `{{invoiceTotalFormatted}}`
// så beløpet vises i kundens valgte valuta + NOK i parentes når
// `orders.display_currency != NOK` — samme mønster som ordrekvitteringen.
DEFAULT_TEMPLATES.push({
  type: "reminder_1",
  name: "Påminnelse — faktura forfalt",
  subject: "Vennlig påminnelse — faktura {{invoiceNumber}}",
  variables: [
    "firstName",
    "invoiceNumber",
    "invoiceTotalFormatted",
    "dueDate",
    "kid",
    "accountNumber",
    "supportEmail",
    "minSideUrl",
    "invoicePdfUrl",
    "invoicePdfDownloadBlock",
  ],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi vil bare minne deg vennlig om at faktura <strong>{{invoiceNumber}}</strong> forfalt <strong>{{dueDate}}</strong> og foreløpig står som ubetalt. Har du allerede betalt — se bort fra denne påminnelsen.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin-bottom:18px">
    <p style="margin:0 0 4px;color:#1C1C1C;font-size:14px">Faktura: <strong>{{invoiceNumber}}</strong></p>
    <p style="margin:0 0 4px;color:#1C1C1C;font-size:14px">Beløp: <strong>{{invoiceTotalFormatted}}</strong></p>
    <p style="margin:0 0 4px;color:#666;font-size:13px">KID: {{kid}}</p>
    <p style="margin:0;color:#666;font-size:13px">Konto: {{accountNumber}}</p>
  </div>
  {{invoicePdfDownloadBlock}}
  <div style="text-align:center;margin:18px 0">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Se faktura på Min side</a>
  </div>
  <p style="color:#999;font-size:12px;margin:0;text-align:center">Spørsmål? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a> så hjelper vi deg.</p>
</div>`),
});

DEFAULT_TEMPLATES.push({
  type: "inkasso_notice",
  name: "Inkassovarsel (§9)",
  subject: "Inkassovarsel — faktura {{invoiceNumber}}",
  // Task #992 — `invoiceTotalFormatted` rendrer beløpet i ordrens
  // displayCurrency med NOK i parens (samme mønster som
  // invoice_issued/order_confirmation). Beholder `invoiceTotal` som
  // ufarlig back-compat-token for admin-redigerte maler som fortsatt
  // bruker «kr {{invoiceTotal}}».
  variables: [
    "firstName",
    "invoiceNumber",
    "invoiceTotal",
    "invoiceTotalFormatted",
    "dueDate",
    "noticeDeadline",
    "kid",
    "accountNumber",
    "supportEmail",
    "minSideUrl",
    "invoicePdfUrl",
    "invoicePdfDownloadBlock",
  ],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Hei {{firstName}},</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi har dessverre ikke registrert betaling for faktura <strong>{{invoiceNumber}}</strong>, som forfalt <strong>{{dueDate}}</strong>. Dette er et inkassovarsel etter Inkassoloven §9.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #B22222;border-radius:8px;padding:18px 22px;margin-bottom:18px">
    <p style="margin:0 0 6px;color:#B22222;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase">Betal innen {{noticeDeadline}}</p>
    <p style="margin:0 0 4px;color:#1C1C1C;font-size:14px">Faktura: <strong>{{invoiceNumber}}</strong></p>
    <p style="margin:0 0 4px;color:#1C1C1C;font-size:14px">Beløp: <strong>{{invoiceTotalFormatted}}</strong></p>
    <p style="margin:0 0 4px;color:#666;font-size:13px">KID: {{kid}}</p>
    <p style="margin:0;color:#666;font-size:13px">Konto: {{accountNumber}}</p>
  </div>
  {{invoicePdfDownloadBlock}}
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:13px">
    Hvis betaling ikke er mottatt innen <strong>{{noticeDeadline}}</strong>, vil saken bli sendt til vår inkasso-partner. Det vil medføre ytterligere gebyrer for deg.
  </p>
  <div style="text-align:center;margin:18px 0">
    <a href="{{minSideUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Se faktura på Min side</a>
  </div>
  <p style="color:#999;font-size:12px;margin:0;text-align:center">Allerede betalt? Kontakt <a href="mailto:{{supportEmail}}" style="color:#C9A432">{{supportEmail}}</a> så krysser vi av.</p>
</div>`),
});

// Task #2471 — påminnelse hvis kunden ikke har svart på CSAT-invitasjonen
// 3–5 dager etter første utsending. Egen mal (mykere tone, "påminnelse")
// så kunden ikke tror vi har glemt at vi allerede har spurt.
DEFAULT_TEMPLATES.push({
  type: "helpdesk_csat_reminder",
  name: "CSAT — påminnelse om undersøkelse",
  subject: "Liten påminnelse: hvordan opplevde du saken vår, {{firstName}}?",
  variables: ["firstName", "ticketNumber", "subject", "csatUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Vi vil gjerne høre fra deg, {{firstName}}.</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    For noen dager siden lukket vi saken din (#{{ticketNumber}} — {{subject}}) og spurte hvordan vi gjorde det. Hvis du har 30 sekunder til overs setter vi stor pris på en kort tilbakemelding — den hjelper oss å bli bedre.
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{csatUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Gi tilbakemelding</a>
  </div>
  <p style="color:#999;font-size:11px;margin:14px 0 0;text-align:center;word-break:break-all">{{csatUrl}}</p>
  <p style="color:#999;font-size:12px;margin:18px 0 0;text-align:center">Linken er fortsatt gyldig, men utløper snart. Dette er den eneste påminnelsen vi sender.</p>
</div>`),
});

// Task #2465 — CSAT-invitasjon ved lukking av helpdesk-sak.
DEFAULT_TEMPLATES.push({
  type: "helpdesk_csat_invite",
  name: "CSAT — undersøkelse etter lukket sak",
  subject: "Hvordan opplevde du saken vår, {{firstName}}?",
  variables: ["firstName", "ticketNumber", "subject", "csatUrl"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Takk for at du tok kontakt, {{firstName}}.</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    Saken din (#{{ticketNumber}} — {{subject}}) er nå lukket. Vi setter stor pris på om du tar 30 sekunder til å fortelle oss hvordan vi gjorde det.
  </p>
  <div style="text-align:center;margin:24px 0">
    <a href="{{csatUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:13px 32px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Gi tilbakemelding</a>
  </div>
  <p style="color:#999;font-size:11px;margin:14px 0 0;text-align:center;word-break:break-all">{{csatUrl}}</p>
  <p style="color:#999;font-size:12px;margin:18px 0 0;text-align:center">Linken er gyldig i 14 dager.</p>
</div>`),
});

// Task #2772 — Medlemskaps-gave + overføring. Mottakeren får en
// innløsings-lenke, avsender får en kopi som bekreftelse.
DEFAULT_TEMPLATES.push({
  type: "membership_gift_invite",
  name: "Medlemskaps-gave — invitasjon til mottaker",
  subject: "Du har fått et medlemskap i gave fra {{senderName}}",
  variables: ["recipientName", "senderName", "tierName", "claimUrl", "expiresAt", "personalMessage"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">En liten gave til deg, {{recipientName}}.</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    {{senderName}} har gitt deg et medlemskap på <strong style="color:#1C1C1C">{{tierName}}</strong>. For å aktivere det, logg inn (eller opprett en konto med samme e-postadresse) og klikk lenken under.
  </p>
  {{personalMessage}}
  <div style="text-align:center;margin:28px 0">
    <a href="{{claimUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:14px 36px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.08em;text-transform:uppercase">Løs inn medlemskap</a>
  </div>
  <p style="color:#999;font-size:11px;margin:14px 0 0;text-align:center;word-break:break-all">{{claimUrl}}</p>
  <p style="color:#999;font-size:12px;margin:18px 0 0;text-align:center">Gaven er gyldig frem til {{expiresAt}}.</p>
</div>`),
});

DEFAULT_TEMPLATES.push({
  type: "membership_gift_sender_confirmation",
  name: "Medlemskaps-gave — bekreftelse til avsender",
  subject: "Gaven til {{recipientEmail}} er sendt",
  variables: ["senderName", "recipientEmail", "tierName", "claimUrl", "expiresAt"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Gaven er på vei, {{senderName}}.</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi har sendt en e-post til <strong>{{recipientEmail}}</strong> med innløsings-lenken til <strong>{{tierName}}</strong>. Hvis mottakeren ikke ser e-posten kan du sende dem lenken direkte.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin:18px 0">
    <p style="color:#777;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Innløsings-lenke</p>
    <p style="color:#1C1C1C;margin:0;font-size:13px;word-break:break-all"><a href="{{claimUrl}}" style="color:#1C1C1C">{{claimUrl}}</a></p>
  </div>
  <p style="color:#999;font-size:12px;margin:18px 0 0">Gaven er gyldig frem til {{expiresAt}}.</p>
</div>`),
});

DEFAULT_TEMPLATES.push({
  type: "membership_transfer_invite",
  name: "Medlemskaps-overføring — invitasjon til mottaker",
  subject: "{{senderName}} har overført et medlemskap til deg",
  variables: ["recipientEmail", "senderName", "tierName", "claimUrl", "expiresAt"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:24px;font-weight:400;font-family:Georgia,serif">Et medlemskap venter på deg.</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    {{senderName}} har overført sitt aktive medlemskap på <strong style="color:#1C1C1C">{{tierName}}</strong> til denne e-postadressen. Logg inn (eller opprett konto med samme e-post) og bekreft overføringen for å ta det i bruk.
  </p>
  <div style="text-align:center;margin:28px 0">
    <a href="{{claimUrl}}" style="display:inline-block;background:#1C1C1C;color:#D4AF37;padding:14px 36px;border-radius:6px;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.08em;text-transform:uppercase">Ta over medlemskap</a>
  </div>
  <p style="color:#999;font-size:11px;margin:14px 0 0;text-align:center;word-break:break-all">{{claimUrl}}</p>
  <p style="color:#999;font-size:12px;margin:18px 0 0;text-align:center">Overføringen er gyldig frem til {{expiresAt}}. Etter dette går medlemskapet tilbake til avsender.</p>
</div>`),
});

DEFAULT_TEMPLATES.push({
  type: "membership_transfer_sender_confirmation",
  name: "Medlemskaps-overføring — bekreftelse til avsender",
  subject: "Overføringen til {{recipientEmail}} er igangsatt",
  variables: ["senderName", "recipientEmail", "tierName", "claimUrl", "expiresAt"],
  htmlContent: wrap(`<div style="background:#FAF8F5;padding:32px 40px">
  <h2 style="color:#1C1C1C;margin:0 0 8px;font-size:22px;font-weight:400;font-family:Georgia,serif">Overføringen er sendt, {{senderName}}.</h2>
  <p style="color:#666;line-height:1.7;margin:0 0 16px;font-size:14px">
    Vi har sendt en innløsings-lenke til <strong>{{recipientEmail}}</strong>. Medlemskapet på <strong>{{tierName}}</strong> blir flyttet idet mottakeren bekrefter. Inntil det skjer beholder du tilgangen.
  </p>
  <div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin:18px 0">
    <p style="color:#777;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Lenke (til kopiering)</p>
    <p style="color:#1C1C1C;margin:0;font-size:13px;word-break:break-all"><a href="{{claimUrl}}" style="color:#1C1C1C">{{claimUrl}}</a></p>
  </div>
  <p style="color:#999;font-size:12px;margin:18px 0 0">Overføringen er gyldig frem til {{expiresAt}}. Du kan kansellere fra Min side så lenge den er ventende.</p>
</div>`),
});

export function getDefaultTemplate(type: string): DefaultTemplate | undefined {
  return DEFAULT_TEMPLATES.find(t => t.type === type);
}

export function interpolateTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? variables[key] : match;
  });
}

// Task #993 — `*Formatted`-strenger nedenfor er PLACEHOLDERS i NOK/nb-NO
// for at preview/test-send fra mal-editoren skal kunne rendre noe
// fornuftig uten ekstra parametere. Når admin velger en annen
// visnings-valuta i editoren, blir disse strengene overskrevet
// dynamisk via `buildSingleAmountVar`/`buildOrderPriceVars` i
// `server/routes/email-templates.ts` (se `applyCurrencyToSampleVars`).
// Endrer du beløpet i en `*Formatted`-streng her må du også oppdatere
// `SAMPLE_AMOUNT_MAP_MINOR` i samme rute-fil.
export const SAMPLE_DATA: Record<string, Record<string, string>> = {
  order_pending: { firstName: "Ola", totalPriceFormatted: "" },
  order_confirmation: { firstName: "Ola", orderNumber: "RT-1234", productName: "{{brandName}} 60 kapsler", productDescription: "Betakaroten-tilskudd for gylden glød", productPrice: "399", shippingPrice: "0", totalPrice: "399", productPriceFormatted: "kr 399", shippingPriceFormatted: "kr 0", totalPriceFormatted: "kr 399", subscriptionInfo: "", minSideUrl: "https://betakaroten.plus/min-side", referralCode: "OLA-7K2P", referralUrl: "https://betakaroten.plus/verv?code=OLA-7K2P", recommendedProducts: "<p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• {{brandName}} Gold (90 kapsler) — kr 549</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• After Sun Glow Serum — kr 299</p>" },
  fraud_alert: { orderId: "RT-9999", firstName: "Test", lastName: "Bruker", phone: "+47 123 45 678", email: "test@example.com", orderValue: "1599", fraudScore: "85", fraudFlags: "<li style='color:#ccc;margin:4px 0'>Mismatch mellom IP og leveringsadresse</li><li style='color:#ccc;margin:4px 0'>Nylig opprettet e-postadresse</li>" },
  abandoned_cart: { firstName: "Kari", recoveryLink: "https://betakaroten.plus/bestill?recover=abc123" },
  review_request: { firstName: "Ola", reviewUrl: "https://betakaroten.plus/anmeldelse?token=abc123", videoReviewUrl: "https://betakaroten.plus/videoanmeldelse?token=abc123" },
  winback_step1: { firstName: "Ola", minSideUrl: "https://betakaroten.plus/min-side", reactivateUrl: "https://betakaroten.plus/min-side/abonnement?reaktiver=1", recommendedProducts: "<p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• {{brandName}} Gold (90 kapsler) — kr 549</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• After Sun Glow Serum — kr 299</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• Daily Glow Multivitamin — kr 379</p>" },
  winback_step2: { firstName: "Ola", minSideUrl: "https://betakaroten.plus/min-side", reactivateUrl: "https://betakaroten.plus/min-side/abonnement?reaktiver=1", recommendedProducts: "<p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• {{brandName}} Gold (90 kapsler) — kr 549</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• After Sun Glow Serum — kr 299</p>" },
  winback_step3: { firstName: "Ola", discountAmount: "200", discountCode: "VELKOMMEN-TILBAKE", reactivateUrl: "https://betakaroten.plus/min-side/abonnement?reaktiver=1&kode=VELKOMMEN-TILBAKE", minSideUrl: "https://betakaroten.plus/min-side", recommendedProducts: "<p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• {{brandName}} Gold (90 kapsler) — kr 549</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• After Sun Glow Serum — kr 299</p>" },
  article_review: { articleTitle: "5 fordeler med betakaroten", articleExcerpt: "Betakaroten er et kraftig antioksidant som kan gi huden en naturlig gylden glød...", publishDate: "2026-04-20", sectionCount: "5", magicLinkUrl: "https://betakaroten.plus/admin/review/abc123" },
  content_plan: { monthName: "Mai", year: "2026", itemCount: "8", pillarCount: "3", researchCount: "2", adminUrl: "https://betakaroten.plus/admin?tab=autopilot" },
  portal_alert: { campaignName: "Sommer-kampanje 2026", kpiType: "CPA", actualValue: "285", threshold: "200", operatorLabel: "over", alertLabel: "ADVARSEL", alertColor: "#f59e0b" },
  ad_sync_error: { platform: "Facebook", errorMsg: "Error: Invalid access token (expires_at: 2026-04-15T12:00:00Z)", consecutiveErrors: "3" },
  video_approved: { firstName: "Kari", giftCardCode: "RT-GAVE-500-XYZ" },
  abandoned_cart_sms: { firstName: "Ola", recoveryUrl: "https://betakaroten.plus/bestill?recover=abc" },
  portal_login_code: { firstName: "Ola", code: "482913" },
  b2b_invitation: { inviterName: "Kari Hansen", companyName: "Eksempel AS", roleLabel: "Innkjøper", acceptUrl: "https://betakaroten.plus/b2b/invitasjon?token=abc123", expiresAt: "26. mai 2026" },
  b2b_invitation_reminder: { inviterName: "Kari Hansen", companyName: "Eksempel AS", roleLabel: "Innkjøper", expiresAt: "26. mai 2026" },
  subscription_date_changed: { firstName: "Ola", newDate: "20. mai 2026" },
  subscription_skip_next: { firstName: "Ola", newDate: "15. juni 2026" },
  subscription_paused: { firstName: "Ola", untilLine: "Vi starter den igjen 1. juli 2026." },
  subscription_resumed: { firstName: "Ola", newDate: "5. juli 2026" },
  subscription_cancelled: { firstName: "Ola", endingLine: "Vi sender én siste leveranse 5. mai før vi avslutter." },
  subscription_swapped: { firstName: "Ola", newPlanName: "{{brandName}} 90 kapsler", timingLine: "Endringen trer i kraft umiddelbart.", newDate: "5. juni 2026" },
  subscription_payment_failed_1: { firstName: "Ola", newDate: "10. mai 2026", failureReason: "card_declined" },
  subscription_payment_failed_2: { firstName: "Ola", newDate: "13. mai 2026", failureReason: "insufficient_funds" },
  subscription_payment_failed_3: { firstName: "Ola", newDate: "20. mai 2026", failureReason: "expired_card" },
  subscription_payment_recovered: { firstName: "Ola", newDate: "5. juni 2026" },
  subscription_card_expiring_30d: { firstName: "Ola", expiryMonth: "06", expiryYear: "2026" },
  subscription_pause_ending_7d: { firstName: "Ola", newDate: "16. mai 2026" },
  customer_address_changed: { firstName: "Ola", address: "Karl Johans gate 1", zipCode: "0154", city: "Oslo", fullAddress: "Karl Johans gate 1, 0154 Oslo" },
  shipping_confirmation: { firstName: "Ola", orderNumber: "RT-1234", trackingNumber: "PB-NO-998877", trackingUrl: "https://sporing.posten.no/sporing?KOLLINUMMER=PB-NO-998877", carrierName: "Posten", withdrawalDeadline: "13. mai 2026", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  shipping_label_ready: { firstName: "Ola", orderNumber: "RT-1234", trackingNumber: "PB-NO-998877", trackingUrl: "https://sporing.posten.no/sporing?KOLLINUMMER=PB-NO-998877", carrierName: "PostNord", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  return_label_ready: { firstName: "Ola", orderNumber: "RT-1234", trackingNumber: "PB-NO-RET-123", trackingUrl: "https://sporing.posten.no/sporing?KOLLINUMMER=PB-NO-RET-123", carrierName: "PostNord", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  invoice_issued: { firstName: "Ola", invoiceNumber: "F-2026-000123", invoiceTotal: "399,00", invoiceTotalFormatted: "kr 399,00", dueDate: "20. mai 2026", kid: "1234567890", accountNumber: "1503 12 34567", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  withdrawal_received: { firstName: "Ola", orderNumber: "RT-1234", minSideUrl: "https://betakaroten.plus/min-side", trackingSection: "" },
  withdrawal_received_inspecting: { firstName: "Ola", orderNumber: "RT-1234", statusUrl: "https://betakaroten.plus/retur/status/eyJ", supportEmail: "support@vitapura.com" },
  withdrawal_expired: { firstName: "Ola", orderNumber: "RT-1234", approvedAt: "10. april 2026", supportEmail: "support@vitapura.com", statusUrl: "https://betakaroten.plus/retur/status/eyJ" },
  withdrawal_method_printable_label: { firstName: "Ola", orderNumber: "RT-1234", statusUrl: "https://betakaroten.plus/retur/status/eyJ", deadlineDate: "1. juni 2026", carrierName: "PostNord", supportEmail: "support@vitapura.com" },
  withdrawal_method_dropoff_qr: { firstName: "Ola", orderNumber: "RT-1234", statusUrl: "https://betakaroten.plus/retur/status/eyJ", deadlineDate: "1. juni 2026", carrierName: "PostNord", qrUrl: "https://betakaroten.plus/retur/qr/eyJ", supportEmail: "support@vitapura.com" },
  withdrawal_method_pickup_at_home: { firstName: "Ola", orderNumber: "RT-1234", statusUrl: "https://betakaroten.plus/retur/status/eyJ", pickupDateLine: "Vi henter pakken hos deg torsdag 14. mai mellom kl. 09–17.", carrierName: "Bring", supportEmail: "support@vitapura.com" },
  withdrawal_method_mail_to_address: { firstName: "Ola", orderNumber: "RT-1234", statusUrl: "https://betakaroten.plus/retur/status/eyJ", deadlineDate: "1. juni 2026", returnAddressBlock: "Vita Pura AS<br>Returavdeling<br>Karl Johans gate 1<br>0154 Oslo", supportEmail: "support@vitapura.com" },
  withdrawal_approved: { firstName: "Ola", orderNumber: "RT-1234", refundAmount: "399,00", refundAmountFormatted: "kr 399,00", minSideUrl: "https://betakaroten.plus/min-side" },
  withdrawal_rejected: { firstName: "Ola", orderNumber: "RT-1234", rejectionReason: "Vi har ikke mottatt varen i retur innen rimelig tid.", supportEmail: "support@vitapura.com" },
  refund_receipt: { firstName: "Ola", orderNumber: "RT-1234", refundAmount: "399,00", refundAmountFormatted: "kr 399,00", refundBreakdownHtml: "", refundReference: "REF-2026-000123", minSideUrl: "https://betakaroten.plus/min-side" },
  refund_approved: { firstName: "Ola", orderNumber: "RT-1234", refundAmount: "399,00", refundAmountFormatted: "kr 399,00", minSideUrl: "https://betakaroten.plus/min-side" },
  refund_rejected: { firstName: "Ola", orderNumber: "RT-1234", refundAmount: "399,00", refundAmountFormatted: "kr 399,00", rejectionReason: "Returen kom utenfor 14-dagers fristen.", supportEmail: "support@vitapura.com" },
  refund_received: { firstName: "Ola", orderNumber: "RT-1234", refundAmount: "399,00", refundAmountFormatted: "kr 399,00", minSideUrl: "https://betakaroten.plus/min-side" },
  reorder_invitation: { firstName: "Ola", intervalDays: "28", reorderUrl: "https://betakaroten.plus/rebestill/abc123def456" },
  replenishment_prediction: { firstName: "Ola", productName: "{{brandName}} 60 kapsler", daysUntilRunout: "7", prefillUrl: "https://betakaroten.plus/forhandsfyll/abc123def456" },
  shipment_out_for_delivery: { firstName: "Ola", orderNumber: "RT-1234", trackingNumber: "PB-NO-998877", trackingUrl: "https://sporing.posten.no/sporing?KOLLINUMMER=PB-NO-998877", carrierName: "Posten", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  shipment_delivered: { firstName: "Ola", orderNumber: "RT-1234", trackingNumber: "PB-NO-998877", trackingUrl: "https://sporing.posten.no/sporing?KOLLINUMMER=PB-NO-998877", carrierName: "Posten", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  withdrawal_returned_at_warehouse: { firstName: "Ola", orderNumber: "RT-1234", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  gift_card_receipt: { firstName: "Ola", maskedCode: "GC-1234-••••-••••", currentBalanceFormatted: "kr 350,00", initialBalanceFormatted: "kr 500,00", txCount: "3", minSideUrl: "https://betakaroten.plus/min-side" },
  order_addition: { firstName: "Ola", orderNumber: "RT-1234", addedProductName: "{{brandName}} Gold (90 kapsler)", addedQuantity: "1", addedLineTotalFormatted: "kr 549", previousTotalFormatted: "kr 399", newTotalFormatted: "kr 948", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side" },
  subscription_winback: { firstName: "Ola", discountPct: "15", reactivateUrl: "https://betakaroten.plus/min-side/abonnement?reaktiver=1", minSideUrl: "https://betakaroten.plus/min-side", recommendedProducts: "<p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• {{brandName}} Gold (90 kapsler) — kr 549</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• After Sun Glow Serum — kr 299</p><p style='margin:6px 0;color:#1C1C1C;font-size:13px'>• Daily Glow Multivitamin — kr 379</p>" },
  reminder_1: { firstName: "Ola", invoiceNumber: "F-2026-000123", invoiceTotal: "399,00", invoiceTotalFormatted: "kr 399,00", dueDate: "20. april 2026", kid: "1234567890", accountNumber: "1503 12 34567", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side", invoicePdfUrl: "", invoicePdfDownloadBlock: "" },
  inkasso_notice: { firstName: "Ola", invoiceNumber: "F-2026-000123", invoiceTotal: "644,00", invoiceTotalFormatted: "kr 644,00", dueDate: "20. april 2026", noticeDeadline: "19. mai 2026", kid: "1234567890", accountNumber: "1503 12 34567", supportEmail: "support@vitapura.com", minSideUrl: "https://betakaroten.plus/min-side", invoicePdfUrl: "https://example.com/signed/F-2026-000123.pdf", invoicePdfDownloadBlock: `<div style="text-align:center;margin:0 0 18px"><a href="https://example.com/signed/F-2026-000123.pdf" style="display:inline-block;background:#fff;color:#1C1C1C;border:1px solid #1C1C1C;padding:11px 26px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Last ned faktura (PDF)</a></div>` },
};
