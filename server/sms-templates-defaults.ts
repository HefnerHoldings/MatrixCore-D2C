// Task #629 — SMS-grenen av default-malene. Mens e-post-defaults bor i
// `email-templates-defaults.ts`, holder denne fila tilsvarende defaults for
// transaksjonelle SMS-er som er bundet til ordre-/retur-flyten.
//
// SMS-er har én body (ingen subject, ingen html). `interpolateSmsTemplate`
// følger samme `{{var}}`-syntaks som e-post-malene, slik at vi kan
// gjenbruke variable-builder fra dispatcher uten å duplisere logikk.

export interface DefaultSmsTemplate {
  type: string;
  name: string;
  body: string;
  variables: string[];
}

export const SMS_DEFAULT_TEMPLATES: DefaultSmsTemplate[] = [
  {
    // Task #633 — variabel-listen er utvidet med `trackingNumber` og `carrier`
    // (i tillegg til de eksisterende `carrierName` og `trackingUrl`) slik at
    // admin kan flette inn rå sporings-id og rå carrier-id i SMS-teksten.
    // Sendings-flyten i `server/routes/orders.ts` populerer alle disse.
    type: "shipping_label_ready_sms",
    name: "Fraktlapp klar (utgående) — SMS",
    variables: ["firstName", "orderNumber", "carrierName", "carrier", "trackingNumber", "trackingUrl"],
    body:
      "Hei {{firstName}}! Pakken din (ordre {{orderNumber}}) fra {{brandName}} er på vei med {{carrierName}}. Spor: {{trackingUrl}}",
  },
  {
    type: "return_label_ready_sms",
    name: "Returlapp klar — SMS",
    variables: ["firstName", "orderNumber", "carrierName", "carrier", "trackingNumber", "trackingUrl"],
    body:
      "Hei {{firstName}}! Returlappen for ordre {{orderNumber}} er klar. Lever pakken hos {{carrierName}}. Spor: {{trackingUrl}}",
  },
  // Task #786 — re-bestillings-invitasjon. Brukes som SMS-grenen ved
  // siden av e-post-malen `reorder_invitation`. Telefonnumre er
  // "tørre"-kanaler — én lenke, ingen markup.
  {
    type: "reorder_invitation",
    name: "Re-bestilling — invitasjon (SMS)",
    variables: ["firstName", "intervalDays", "reorderUrl"],
    body:
      "Hei {{firstName}}! Det er {{intervalDays}} dager siden ditt forrige kjøp — bestill med ett klikk: {{reorderUrl}}",
  },
  // Task #1045 — proaktive sporings-SMS-er som speiler e-post-trigge-
  // rene i `shipment-service.ts`/`tracking-poller.ts`. Korte, lesbare
  // tekster på norsk slik at vi holder oss innenfor 1 SMS-segment.
  {
    type: "shipment_out_for_delivery_sms",
    name: "Pakke ute for levering — SMS",
    variables: ["firstName", "carrierName", "trackingUrl"],
    body:
      "{{brandName}}: Pakken din er ute for levering i dag med {{carrierName}}. Spor: {{trackingUrl}}",
  },
  {
    type: "shipment_delivered_sms",
    name: "Pakke levert — SMS",
    variables: ["firstName", "trackingUrl"],
    body:
      "{{brandName}}: Pakken din er levert. Hilsen oss.",
  },
  {
    type: "withdrawal_returned_at_warehouse_sms",
    name: "Returpakke ankommet — SMS",
    variables: ["firstName", "orderNumber"],
    body:
      "{{brandName}}: Vi har mottatt returpakken din (ordre {{orderNumber}}). Refusjon behandles snart.",
  },
  {
    type: "replenishment_prediction",
    name: "Tomt snart — proaktiv påminnelse (SMS)",
    variables: ["firstName", "productName", "daysUntilRunout", "prefillUrl"],
    body:
      "Hei {{firstName}}! Du går snart tom for {{productName}}. Klikk for å fylle handlekurven: {{prefillUrl}}",
  },
];

export function getDefaultSmsTemplate(type: string): DefaultSmsTemplate | undefined {
  return SMS_DEFAULT_TEMPLATES.find((t) => t.type === type);
}

// Task #633 — admin-aware resolver. Slår opp en eventuell admin-overstyring
// i `sms_templates` (samme `type`) før vi faller tilbake til den hard-koda
// defaulten. Returnerer `undefined` hvis verken admin-rad eller default
// finnes, eller hvis admin-raden er deaktivert (isActive = false).
export async function getResolvedSmsTemplate(type: string): Promise<DefaultSmsTemplate | undefined> {
  const def = getDefaultSmsTemplate(type);
  try {
    const { storage } = await import("./storage");
    const override = await storage.getSmsTemplateByType(type);
    if (override) {
      // Task #633 — Når admin har satt malen til inaktiv, skal SMS-en ikke
      // sendes. Returnér `undefined` slik at dispatcheren oppfører seg som
      // for ukjente kinds (status `skipped` med reason `no_template`).
      if (override.isActive === false) return undefined;
      return {
        type: override.type,
        name: override.name,
        body: override.body,
        variables: override.variables ?? def?.variables ?? [],
      };
    }
  } catch {
    // Hvis DB-oppslaget feiler (f.eks. under tester), faller vi stille
    // tilbake til defaulten.
  }
  return def;
}

// Task #633 — sample-data brukt av forhåndsvisnings-/test-endepunktet i
// `server/routes/sms-templates.ts`. Plassholder-verdiene speiler typene
// dispatcheren/reorder-service injiserer ved ekte utsendinger.
export const SMS_SAMPLE_DATA: Record<string, Record<string, string>> = {
  shipping_label_ready_sms: {
    firstName: "Anna",
    orderNumber: "RT-1042",
    carrierName: "Posten",
    carrier: "posten",
    trackingNumber: "TRK123456",
    trackingUrl: "https://sporing.posten.no/TRK123456",
  },
  return_label_ready_sms: {
    firstName: "Anna",
    orderNumber: "RT-1042",
    carrierName: "Posten",
    carrier: "posten",
    trackingNumber: "TRK987654",
    trackingUrl: "https://sporing.posten.no/TRK987654",
  },
  reorder_invitation: {
    firstName: "Anna",
    intervalDays: "45",
    reorderUrl: "{{brandUrl}}/r/abc123",
  },
  shipment_out_for_delivery_sms: {
    firstName: "Anna",
    carrierName: "Posten",
    trackingUrl: "https://sporing.posten.no/TRK123456",
  },
  shipment_delivered_sms: {
    firstName: "Anna",
    trackingUrl: "https://sporing.posten.no/TRK123456",
  },
  withdrawal_returned_at_warehouse_sms: {
    firstName: "Anna",
    orderNumber: "RT-1042",
  },
  replenishment_prediction: {
    firstName: "Anna",
    productName: "{{brandName}} Mousse 200ml",
    daysUntilRunout: "7",
    prefillUrl: "{{brandUrl}}/cart?prefill=abc",
  },
};

export function interpolateSmsTemplate(
  template: string,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? variables[key] : match;
  });
}
