// Task #483 — Tester for brand-kit ZIP-eksport.
//
// Vi bygger ZIP-en i minnet og verifiserer at alle obligatoriske filer er der
// (colors.json, branding.json, fonts.json, README.txt, guidelines.pdf,
// logos/README.txt, email-templates/welcome.html, email-templates/order-confirmation.html).
// Vi treffer ikke nettet (logo-URL er null) — `fetchLogoBinary` blir derfor
// hoppet over uten å feile testen.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { extractBrandColors, extractBrandFonts, buildBrandKitStream } from "./brand-kit-export";
import type { Front, CompanyProfile } from "@shared/schema";

function makeFront(overrides: Partial<Front> = {}): Front {
  return {
    id: "front-test-1",
    slug: "test-front",
    name: "Test Front",
    domain: "test.example.no",
    hostAliases: [],
    isActive: true,
    isDefault: false,
    primaryColor: "#0891B2",
    logoUrl: null,
    brandingExtra: { accentColor: "#FF0066", headingFont: "Cormorant Garamond, serif" },
    allowedPaymentMethods: null,
    defaultCheckoutType: "standard",
    emailSenderProfileId: null,
    smsSenderProfileId: null,
    companyProfileId: null,
    trackingProfileId: null,
    customAdminDomain: null,
    sslStatus: "pending",
    sslCertExpiresAt: null,
    provisioningProgress: null,
    whiteLabelConfig: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as unknown as Front;
}

test("extractBrandColors: leser primær + extra-felter", () => {
  const f = makeFront();
  const c = extractBrandColors(f);
  assert.equal(c.primary, "#0891B2");
  assert.equal(c.accent, "#FF0066");
  assert.equal(c.text, null);
  assert.equal(c.background, null);
});

test("extractBrandFonts: faller tilbake til Inter når ikke satt", () => {
  const f = makeFront({ brandingExtra: {} as any });
  const fonts = extractBrandFonts(f);
  assert.equal(fonts.heading.family, "Inter, sans-serif");
  assert.equal(fonts.body.family, "Inter, sans-serif");
  assert.ok(fonts.mono.family.includes("monospace"));
});

test("extractBrandFonts: bruker brandingExtra.headingFont når satt", () => {
  const f = makeFront();
  const fonts = extractBrandFonts(f);
  assert.equal(fonts.heading.family, "Cormorant Garamond, serif");
});

async function readStreamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks);
}

// Mini-ZIP-leser: finner sentrale fil-navn ved å scanne etter "PK\x03\x04"-headers
// og lese filename-feltet. Vi unngår å trekke inn en ny dependency for testen.
function listZipFiles(buf: Buffer): string[] {
  const names = new Set<string>();
  let i = 0;
  while (i < buf.length - 30) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const name = buf.slice(i + 30, i + 30 + nameLen).toString("utf8");
      names.add(name);
      const compSize = buf.readUInt32LE(i + 18);
      i += 30 + nameLen + extraLen + compSize;
    } else {
      i++;
    }
  }
  return [...names];
}

test("buildBrandKitStream: ZIP inneholder alle obligatoriske artefakter", async () => {
  const front = makeFront();
  const company: CompanyProfile = {
    id: "comp-1",
    name: "Akme AS",
    legalName: "Akme AS",
    orgNumber: "999999999",
    vatNumber: null,
    address: "Akmegata 1",
    postalCode: "0150",
    city: "Oslo",
    country: "NO",
    phone: null,
    email: "post@akme.no",
    isDefault: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as CompanyProfile;

  const { stream, filename } = await buildBrandKitStream({ front, company });
  const buf = await readStreamToBuffer(stream);
  const files = listZipFiles(buf);

  assert.match(filename, /^brand-kit-test-front-\d{4}-\d{2}-\d{2}\.zip$/);
  for (const required of [
    "colors.json",
    "branding.json",
    "fonts.json",
    "README.txt",
    "guidelines.pdf",
    "logos/README.txt",
    "email-templates/welcome.html",
    "email-templates/order-confirmation.html",
    "email-templates/README.txt",
  ]) {
    assert.ok(files.includes(required), `forventet "${required}" i ZIP, fant: ${files.join(", ")}`);
  }
  // Logo-binær skal IKKE være med (logoUrl=null).
  assert.ok(!files.some((f) => f.startsWith("logos/logo-original.")), "ingen logo-binær når logoUrl er null");
});
