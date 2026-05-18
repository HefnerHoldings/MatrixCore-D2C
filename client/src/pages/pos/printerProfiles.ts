// Task #2342 — Modell-spesifikke profiler for Bluetooth- og WebUSB-
// kvitteringsskrivere. Generic-profilen er en BLE-ESC/POS-skriver à la
// no-name 58/80 mm. Star/Epson/Zebra bruker hver sine service-/char-
// UUID-er og delvis ulik ESC/POS-dialekt (cut/init/font). Zebra-serien
// (ZQ) bruker CPCL i stedet for ESC/POS.
//
// Settings lagres på `pos_terminals.settings.printer`:
//   {
//     profile: "generic" | "star" | "epson" | "zebra",
//     transport?: "bluetooth" | "usb",
//     widthChars?: number,   // tegn-bredde for høyre-justering
//   }
//
// Test-utskrift kalles fra admin-konfig og kvittering-modalen.

export type PrinterProfileId = "generic" | "star" | "epson" | "zebra";
export type PrinterTransport = "bluetooth" | "usb";

export interface PrinterSettings {
  profile?: PrinterProfileId;
  transport?: PrinterTransport;
  widthChars?: number;
}

interface BleSpec {
  service: string;
  writeChar: string;
}

interface UsbSpec {
  vendorId: number;
  // null = first OUT bulk endpoint
  endpoint?: number;
}

interface PrinterProfile {
  id: PrinterProfileId;
  label: string;
  description: string;
  widthChars: number;
  ble: BleSpec;
  usb: UsbSpec;
  // Bytes pre-pended til kvitterings-payloaden (init/codepage).
  init: number[];
  // Bytes lagt til etter teksten (feed + cut).
  cut: number[];
  // Kodet kvittering — for Zebra (CPCL) overstyrer vi default
  // tekst-til-ESC/POS-koding helt.
  encode?: (text: string) => Uint8Array;
}

const enc = new TextEncoder();

// ESC/POS dialekt — felles for Generic/Star/Epson, men cut-kommando varierer.
const ESCPOS_INIT = [
  0x1b, 0x40,                   // ESC @  init
  0x1b, 0x74, 0x10,             // ESC t 16  codepage CP1252 (latin-1)
];

const PROFILES: Record<PrinterProfileId, PrinterProfile> = {
  generic: {
    id: "generic",
    label: "Generisk ESC/POS (no-name BLE)",
    description: "58/80 mm BLE-skrivere med standard ESC/POS-tjeneste.",
    widthChars: 32,
    ble: {
      service: "000018f0-0000-1000-8000-00805f9b34fb",
      writeChar: "00002af1-0000-1000-8000-00805f9b34fb",
    },
    usb: { vendorId: 0x0416 },
    init: ESCPOS_INIT,
    // LF×3 + GS V 66 0 (partial cut with feed)
    cut: [0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00],
  },
  star: {
    id: "star",
    label: "Star TSP100/650/SM-serie",
    description: "Star Line Mode (TSP143/TSP650/SM-S/T). ESC d for cut.",
    widthChars: 48,
    ble: {
      // Microchip transparent UART — Star Bluetooth-mobile (SM-S210/SM-T300).
      service: "49535343-fe7d-4ae5-8fa9-9fafd205e455",
      writeChar: "49535343-8841-43f4-a8d4-ecbe34729bb3",
    },
    usb: { vendorId: 0x0519 },
    init: [
      0x1b, 0x40,                 // ESC @ init
      0x1b, 0x1d, 0x61, 0x01,     // ESC GS a 1 — Star Line Mode alignment-reset
    ],
    // LF×3 + ESC d 3 (Star full cut)
    cut: [0x0a, 0x0a, 0x0a, 0x1b, 0x64, 0x03],
  },
  epson: {
    id: "epson",
    label: "Epson TM-m30 / TM-T-serie",
    description: "Epson ePOS standard ESC/POS. GS V 65 for cut.",
    widthChars: 42,
    ble: {
      // Epson ePOS BLE serial service (TM-m30, TM-P20/80).
      service: "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
      writeChar: "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
    },
    usb: { vendorId: 0x04b8 },
    init: ESCPOS_INIT,
    // LF×3 + GS V 65 3 (cut with 3 dots feed)
    cut: [0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x41, 0x03],
  },
  zebra: {
    id: "zebra",
    label: "Zebra ZQ-serien (CPCL)",
    description: "Zebra mobile (ZQ310/520/630). Bruker CPCL, ikke ESC/POS.",
    widthChars: 32,
    ble: {
      // Zebra serial-port-profile-over-LE.
      service: "38eb4a80-c570-11e3-9507-0002a5d5c51b",
      writeChar: "38eb4a82-c570-11e3-9507-0002a5d5c51b",
    },
    usb: { vendorId: 0x0a5f },
    init: [],
    cut: [],
    encode: (text: string) => {
      // Minimal CPCL-jobb: høyde proporsjonal med antall linjer, fast 8-pt
      // monospace font, en linje pr. text-rad, PRINT for å rive.
      const lines = text.split("\n");
      const heightDots = Math.max(200, 30 + lines.length * 28);
      const header = `! 0 200 200 ${heightDots} 1\r\nPAGE-WIDTH 576\r\n`;
      const body = lines
        .map((ln, i) => `TEXT 4 0 20 ${20 + i * 28} ${ln.replace(/[\r\n]/g, " ")}\r\n`)
        .join("");
      const footer = "FORM\r\nPRINT\r\n";
      return enc.encode(header + body + footer);
    },
  },
};

export function listProfiles(): PrinterProfile[] {
  return Object.values(PROFILES);
}

export function getProfile(id?: string | null): PrinterProfile {
  if (id && (id as PrinterProfileId) in PROFILES) {
    return PROFILES[id as PrinterProfileId];
  }
  return PROFILES.generic;
}

export function readPrinterSettings(settings: unknown): PrinterSettings {
  if (!settings || typeof settings !== "object") return {};
  const raw = (settings as { printer?: unknown }).printer;
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  return {
    profile: typeof r.profile === "string" ? (r.profile as PrinterProfileId) : undefined,
    transport: r.transport === "usb" || r.transport === "bluetooth" ? r.transport : undefined,
    widthChars: typeof r.widthChars === "number" ? r.widthChars : undefined,
  };
}

function buildPayload(profile: PrinterProfile, text: string): Uint8Array {
  if (profile.encode) return profile.encode(text);
  const init = new Uint8Array(profile.init);
  const body = enc.encode(text);
  const cut = new Uint8Array(profile.cut);
  const out = new Uint8Array(init.length + body.length + cut.length);
  out.set(init, 0);
  out.set(body, init.length);
  out.set(cut, init.length + body.length);
  return out;
}

// --- Web Bluetooth -------------------------------------------------------

interface BluetoothLite {
  requestDevice: (opts: unknown) => Promise<{
    gatt?: {
      connect: () => Promise<{
        getPrimaryService: (s: string) => Promise<{
          getCharacteristic: (c: string) => Promise<{
            writeValue: (v: Uint8Array) => Promise<void>;
          }>;
        }>;
        disconnect: () => void;
      }>;
    };
  }>;
}

export async function printViaBluetoothProfile(
  text: string,
  profile: PrinterProfile,
): Promise<void> {
  const nav = navigator as Navigator & { bluetooth?: BluetoothLite };
  if (!nav.bluetooth) {
    throw new Error("Web Bluetooth støttes ikke i denne nettleseren");
  }
  const { service, writeChar } = profile.ble;
  const device = await nav.bluetooth.requestDevice({
    filters: [{ services: [service] }],
    optionalServices: [service],
  });
  const server = await device.gatt!.connect();
  const svc = await server.getPrimaryService(service);
  const characteristic = await svc.getCharacteristic(writeChar);
  const payload = buildPayload(profile, text);
  // BLE MTU ~ 100–185 B avhengig av forhandling. 100 er trygt minste.
  for (let i = 0; i < payload.length; i += 100) {
    await characteristic.writeValue(payload.slice(i, i + 100));
  }
  server.disconnect();
}

// --- WebUSB fallback -----------------------------------------------------

interface UsbDeviceLite {
  open: () => Promise<void>;
  selectConfiguration: (n: number) => Promise<void>;
  claimInterface: (n: number) => Promise<void>;
  releaseInterface: (n: number) => Promise<void>;
  close: () => Promise<void>;
  transferOut: (ep: number, data: Uint8Array) => Promise<{ status: string }>;
  configuration?: {
    interfaces: Array<{
      interfaceNumber: number;
      alternate: {
        endpoints: Array<{ direction: "in" | "out"; endpointNumber: number; type: string }>;
      };
    }>;
  };
}

interface UsbLite {
  requestDevice: (opts: { filters: Array<{ vendorId: number }> }) => Promise<UsbDeviceLite>;
}

export async function printViaUsbProfile(
  text: string,
  profile: PrinterProfile,
): Promise<void> {
  const nav = navigator as Navigator & { usb?: UsbLite };
  if (!nav.usb) {
    throw new Error("WebUSB støttes ikke i denne nettleseren");
  }
  const device = await nav.usb.requestDevice({
    filters: [{ vendorId: profile.usb.vendorId }],
  });
  await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const iface = device.configuration?.interfaces[0];
  if (!iface) {
    await device.close();
    throw new Error("Fant ingen USB-interface på skriveren");
  }
  await device.claimInterface(iface.interfaceNumber);
  let ep = profile.usb.endpoint;
  if (typeof ep !== "number") {
    const out = iface.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    if (!out) {
      await device.releaseInterface(iface.interfaceNumber).catch(() => null);
      await device.close();
      throw new Error("Fant ingen OUT-endpoint på skriveren");
    }
    ep = out.endpointNumber;
  }
  const payload = buildPayload(profile, text);
  try {
    for (let i = 0; i < payload.length; i += 1024) {
      await device.transferOut(ep, payload.slice(i, i + 1024));
    }
  } finally {
    await device.releaseInterface(iface.interfaceNumber).catch(() => null);
    await device.close().catch(() => null);
  }
}

// --- Felles entry-point --------------------------------------------------

export async function printReceipt(
  text: string,
  settings: PrinterSettings,
): Promise<{ transport: PrinterTransport; profile: PrinterProfileId }> {
  const profile = getProfile(settings.profile);
  const transport: PrinterTransport = settings.transport ?? "bluetooth";
  if (transport === "usb") {
    await printViaUsbProfile(text, profile);
  } else {
    try {
      await printViaBluetoothProfile(text, profile);
    } catch (err) {
      // Auto-fallback til WebUSB KUN når browser/maskin mangler BLE-stack
      // (typisk desktop uten BLE-radio). Vi ser på DOMException.name når
      // det finnes — `NotSupportedError` indikerer at Web Bluetooth ikke
      // er tilgjengelig. Bruker-avbrudd (NotFoundError fra cancel) skal
      // IKKE trigge en ny enhets-dialog mot USB — staff må aktivt velge
      // USB-profil eller trykke knappen på nytt.
      const hasUsb = typeof navigator !== "undefined" && "usb" in navigator;
      const name = (err as { name?: string })?.name ?? "";
      const msg = err instanceof Error ? err.message : String(err);
      const isUnsupported = name === "NotSupportedError"
        || /web bluetooth støttes ikke|web bluetooth.*not supported|bluetooth adapter (not available|er ikke)/i.test(msg);
      if (hasUsb && isUnsupported) {
        await printViaUsbProfile(text, profile);
        return { transport: "usb", profile: profile.id };
      }
      throw err;
    }
  }
  return { transport, profile: profile.id };
}

export function buildTestReceipt(terminalName: string, profileLabel: string): string {
  const now = new Date().toLocaleString("nb-NO");
  return [
    "        TEST-UTSKRIFT",
    "------------------------------",
    `Terminal: ${terminalName}`,
    `Profil:   ${profileLabel}`,
    `Tid:      ${now}`,
    "",
    "Hvis du leser dette på papir,",
    "er skriveren riktig konfigurert.",
    "",
    "1 x Testvare        99,00 kr",
    "------------------------------",
    "Totalt              99,00 kr",
    "",
  ].join("\n");
}
