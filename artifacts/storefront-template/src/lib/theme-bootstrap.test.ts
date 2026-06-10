// Task #2176 — Verifiserer at theme-bootstrap setter CSS-variabler
// på :root basert på respons fra `/api/storefront/v1/theme`, og at
// fall-back er stille (ingen kast) når SDK-kallet feiler.

import { describe, expect, it, beforeEach } from "vitest";
import { JSDOM } from "jsdom";
import { applyTheme, applyBrandingExtra } from "./theme-bootstrap";
import type { Theme } from "@matrixcore/storefront-sdk";

function makeDoc(): Document {
  const dom = new JSDOM("<!doctype html><html><head><title>storefront-template</title></head><body></body></html>");
  return dom.window.document as unknown as Document;
}

const baseTheme: Theme = {
  frontId: "00000000-0000-0000-0000-000000000001",
  frontSlug: "vita-pura",
  frontName: "Ditt Selskap",
  primaryColor: "#9b8a6b",
  logoUrl: "https://cdn.example/logo.svg",
  faviconUrl: "https://cdn.example/favicon.ico",
  fonts: { heading: "Cormorant", body: "Inter" },
  portalBg: "#0d0a08",
  portalCard: "#1a1612",
  portalCardDeep: "#231d18",
  portalText: "#ffffff",
  portalTextMuted: "#a8a29e",
  portalBorder: "#292524",
  brandingExtra: {},
};

describe("applyTheme (Task #2176)", () => {
  let doc: Document;
  beforeEach(() => {
    doc = makeDoc();
  });

  it("setter primær-farge, logo-URL og fonter som CSS-variabler på :root", () => {
    applyTheme(baseTheme, doc);
    const root = doc.documentElement;
    expect(root.style.getPropertyValue("--mc-primary")).toBe("#9b8a6b");
    expect(root.style.getPropertyValue("--mc-logo-url")).toBe('url("https://cdn.example/logo.svg")');
    expect(root.style.getPropertyValue("--mc-font-heading")).toBe("Cormorant");
    expect(root.style.getPropertyValue("--mc-font-body")).toBe("Inter");
  });

  it("setter portal-farge-variabler når de er konfigurert", () => {
    applyTheme(baseTheme, doc);
    const root = doc.documentElement;
    expect(root.style.getPropertyValue("--mc-portal-bg")).toBe("#0d0a08");
    expect(root.style.getPropertyValue("--mc-portal-card")).toBe("#1a1612");
    expect(root.style.getPropertyValue("--mc-portal-text")).toBe("#ffffff");
    expect(root.style.getPropertyValue("--mc-portal-border")).toBe("#292524");
  });

  it("hopper over null/tomme felter (defaulter beholdes)", () => {
    applyTheme(
      {
        ...baseTheme,
        primaryColor: null,
        logoUrl: null,
        fonts: null,
        portalBg: null,
        portalText: null,
      },
      doc,
    );
    const root = doc.documentElement;
    expect(root.style.getPropertyValue("--mc-primary")).toBe("");
    expect(root.style.getPropertyValue("--mc-logo-url")).toBe("");
    expect(root.style.getPropertyValue("--mc-font-heading")).toBe("");
    expect(root.style.getPropertyValue("--mc-portal-bg")).toBe("");
    expect(root.style.getPropertyValue("--mc-portal-text")).toBe("");
  });

  it("oppdaterer <link rel='icon'> når faviconUrl er satt", () => {
    applyTheme(baseTheme, doc);
    const link = doc.querySelector<HTMLLinkElement>("link[rel='icon']");
    expect(link).not.toBeNull();
    expect(link!.href).toBe("https://cdn.example/favicon.ico");
  });

  it("erstatter placeholder-tittel med frontName, men rører ikke kunde-satt tittel", () => {
    applyTheme(baseTheme, doc);
    expect(doc.title).toBe("Ditt Selskap");

    const customDoc = (new JSDOM("<!doctype html><html><head><title>Ditt Produkt</title></head><body></body></html>").window.document) as unknown as Document;
    applyTheme(baseTheme, customDoc);
    expect(customDoc.title).toBe("Ditt Produkt");
  });

  it("applikerer brandingExtra som --mc-extra-* CSS-variabler (kebab-case)", () => {
    applyTheme(
      {
        ...baseTheme,
        brandingExtra: {
          accentColor: "#ff5577",
          radiusLg: "24px",
          enabledFeature: true,
          weight: 700,
        },
      },
      doc,
    );
    const root = doc.documentElement;
    expect(root.style.getPropertyValue("--mc-extra-accent-color")).toBe("#ff5577");
    expect(root.style.getPropertyValue("--mc-extra-radius-lg")).toBe("24px");
    expect(root.style.getPropertyValue("--mc-extra-enabled-feature")).toBe("true");
    expect(root.style.getPropertyValue("--mc-extra-weight")).toBe("700");
  });
});

describe("applyBrandingExtra (Task #2176)", () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = (new JSDOM("<!doctype html><html><head></head><body></body></html>").window.document.documentElement) as unknown as HTMLElement;
  });

  it("hopper over objekter, arrays, null/undefined og tomme verdier", () => {
    applyBrandingExtra(
      {
        ok: "x",
        nested: { foo: "bar" },
        list: [1, 2],
        empty: "",
        nullish: null,
        undef: undefined,
      },
      root,
    );
    expect(root.style.getPropertyValue("--mc-extra-ok")).toBe("x");
    expect(root.style.getPropertyValue("--mc-extra-nested")).toBe("");
    expect(root.style.getPropertyValue("--mc-extra-list")).toBe("");
    expect(root.style.getPropertyValue("--mc-extra-empty")).toBe("");
    expect(root.style.getPropertyValue("--mc-extra-nullish")).toBe("");
  });

  it("normaliserer ugyldige tegn i nøkler så vi ikke bryter ut av CSS-syntaksen", () => {
    applyBrandingExtra({ "weird key!@#": "ok" }, root);
    expect(root.style.getPropertyValue("--mc-extra-weird-key")).toBe("ok");
  });

  it("ignorerer null/undefined extra-input uten å kaste", () => {
    expect(() => applyBrandingExtra(null, root)).not.toThrow();
    expect(() => applyBrandingExtra(undefined, root)).not.toThrow();
  });
});
