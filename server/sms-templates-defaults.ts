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
    type: "shipping_label_ready_sms",
    name: "Fraktlapp klar (utgående) — SMS",
    variables: ["firstName", "orderNumber", "carrierName", "trackingUrl"],
    body:
      "Hei {{firstName}}! Pakken din (ordre {{orderNumber}}) fra Royal Tan er på vei med {{carrierName}}. Spor: {{trackingUrl}}",
  },
  {
    type: "return_label_ready_sms",
    name: "Returlapp klar — SMS",
    variables: ["firstName", "orderNumber", "carrierName", "trackingUrl"],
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
      "Royal Tan: Pakken din er ute for levering i dag med {{carrierName}}. Spor: {{trackingUrl}}",
  },
  {
    type: "shipment_delivered_sms",
    name: "Pakke levert — SMS",
    variables: ["firstName", "trackingUrl"],
    body:
      "Royal Tan: Pakken din er levert. Hilsen oss.",
  },
  {
    type: "withdrawal_returned_at_warehouse_sms",
    name: "Returpakke ankommet — SMS",
    variables: ["firstName", "orderNumber"],
    body:
      "Royal Tan: Vi har mottatt returpakken din (ordre {{orderNumber}}). Refusjon behandles snart.",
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

export function interpolateSmsTemplate(
  template: string,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? variables[key] : match;
  });
}
