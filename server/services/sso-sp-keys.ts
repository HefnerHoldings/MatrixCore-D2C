// Task #2697 — Tjeneste for SP-side nøkkelpar brukt til å dekryptere
// `<saml:EncryptedAssertion>` fra IdP-er (Azure AD, Okta m.fl.) og for å
// eksponere offentlig X.509 i SP-metadata.
//
// Nøkkelparet genereres lazily: første gang en tenant trenger nøkkel,
// genererer vi RSA 2048 + selvsignert sertifikat og lagrer i databasen.
// `tenantId = null` representerer global default; brukes som fallback når
// en spesifikk tenant ikke har egen nøkkel.
import forge from "node-forge";
import { eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { ssoSpKeys, type SsoSpKey } from "@shared/schema";
import { logger } from "../logger";

const TAG = "SsoSpKeys";

/**
 * Idempotent oppretting av `sso_sp_keys`-tabellen. Kjøres ved oppstart for
 * å unngå at vi må vente på en full `db:push` for at krypterte SAML-
 * assertions skal virke. Trygt å kjøre flere ganger.
 */
export async function ensureSsoSpKeysTable(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sso_sp_keys (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      certificate_pem text NOT NULL,
      private_key_pem text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS sso_sp_keys_tenant_uq ON sso_sp_keys (tenant_id)
  `);
}

function generateKeyPairAndCert(commonName: string): { publicCertPem: string; privateKeyPem: string } {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  // Serial: tilfeldig hex (positiv).
  cert.serialNumber = "00" + forge.util.bytesToHex(forge.random.getBytesSync(16));
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60 * 1000);
  // 10 års gyldighet — SAML SP-cert roteres svært sjelden.
  cert.validity.notAfter = new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000);
  const attrs = [
    { name: "commonName", value: commonName },
    { name: "organizationName", value: "MatrixCORE" },
    { shortName: "OU", value: "SAML SP" },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, keyEncipherment: true, dataEncipherment: true },
    { name: "extKeyUsage", serverAuth: false, clientAuth: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const privateKeyPem = forge.pki.privateKeyToPem(keys.privateKey);
  const publicCertPem = forge.pki.certificateToPem(cert);
  return { publicCertPem, privateKeyPem };
}

async function selectForTenant(tenantId: string | null): Promise<SsoSpKey | null> {
  const where = tenantId === null ? isNull(ssoSpKeys.tenantId) : eq(ssoSpKeys.tenantId, tenantId);
  const [row] = await db.select().from(ssoSpKeys).where(where).limit(1);
  return row ?? null;
}

/**
 * Henter SP-nøkkel for en tenant. Genererer og lagrer en ny hvis den ikke
 * finnes. Bruk `tenantId = null` for global default.
 */
export async function getOrCreateSpKey(tenantId: string | null): Promise<SsoSpKey> {
  const existing = await selectForTenant(tenantId);
  if (existing) return existing;

  const cn = tenantId ? `matrixcore-sp-${tenantId}` : "matrixcore-sp-global";
  const { publicCertPem, privateKeyPem } = generateKeyPairAndCert(cn);
  try {
    const [row] = await db
      .insert(ssoSpKeys)
      .values({ tenantId, certificatePem: publicCertPem, privateKeyPem })
      .returning();
    return row;
  } catch (err) {
    // Race: en parallell request rakk å sette inn først (unique-violation).
    // Hent den eksisterende raden i stedet for å feile.
    const after = await selectForTenant(tenantId);
    if (after) return after;
    logger.error(TAG, "Klarte ikke å lagre SP-nøkkel", { error: String(err) });
    throw err;
  }
}

/**
 * Tenant-spesifikk nøkkel hvis den finnes; ellers global default. Brukes
 * av ACS-callback når vi skal dekryptere en innkommende assertion.
 */
export async function getSpKeyForTenantWithFallback(tenantId: string): Promise<SsoSpKey> {
  const own = await selectForTenant(tenantId);
  if (own) return own;
  return getOrCreateSpKey(null);
}

/**
 * Returnerer kun base64 av sertifikatets DER-body (uten PEM-headere) —
 * formatet som SAML-metadata krever inni `<ds:X509Certificate>`.
 */
export function certPemToBase64(pem: string): string {
  return pem
    .replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "")
    .replace(/\s+/g, "");
}

/**
 * Bygger SAML 2.0 SP-metadata-XML for et gitt SP entityID + ACS-URL +
 * sertifikat. Eksponerer både signing- og encryption-bruk for samme cert
 * (vanlig praksis for én-nøkkels SP).
 */
export function buildSpMetadataXml(args: {
  entityId: string;
  acsUrl: string;
  certPem: string;
}): string {
  const certB64 = certPemToBase64(args.certPem);
  const validUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" ` +
    `xmlns:ds="http://www.w3.org/2000/09/xmldsig#" ` +
    `entityID="${escapeXmlAttr(args.entityId)}" validUntil="${validUntil}">` +
    `<md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" ` +
    `protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">` +
    `<md:KeyDescriptor use="signing">` +
    `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>` +
    `</md:KeyDescriptor>` +
    `<md:KeyDescriptor use="encryption">` +
    `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>` +
    `<md:EncryptionMethod Algorithm="http://www.w3.org/2009/xmlenc11#aes256-gcm"/>` +
    `<md:EncryptionMethod Algorithm="http://www.w3.org/2009/xmlenc11#aes128-gcm"/>` +
    `<md:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/>` +
    `<md:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>` +
    `</md:KeyDescriptor>` +
    `<md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>` +
    `<md:AssertionConsumerService ` +
    `Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" ` +
    `Location="${escapeXmlAttr(args.acsUrl)}" index="0" isDefault="true"/>` +
    `</md:SPSSODescriptor>` +
    `</md:EntityDescriptor>`
  );
}

function escapeXmlAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
