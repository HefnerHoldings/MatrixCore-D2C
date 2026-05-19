import { describe, it, expect, beforeEach } from "vitest";
import {
  __COOKIE_CONSENT_STORAGE_KEY__,
  __resetConsentBridge,
  clearCookieConsent,
  deriveCookieConsentVersion,
  hasConsent,
  installConsentBridge,
  loadCookieConsent,
  saveCookieConsent,
} from "./cookie-consent";

describe("cookie-consent storage helpers (Task #862)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("returnerer null når ingenting er lagret", () => {
    expect(loadCookieConsent("v1")).toBeNull();
  });

  it("lagrer og laster samme payload", () => {
    saveCookieConsent({
      choice: "accepted",
      categories: { necessary: true, marketing: true },
      version: "v1",
      now: 1_000,
    });
    const loaded = loadCookieConsent("v1", 2_000);
    expect(loaded).not.toBeNull();
    expect(loaded!.choice).toBe("accepted");
    expect(loaded!.categories).toEqual({ necessary: true, marketing: true });
    expect(loaded!.version).toBe("v1");
    expect(loaded!.savedAt).toBe(1_000);
  });

  it("ignorerer utløpt samtykke", () => {
    saveCookieConsent({
      choice: "accepted",
      categories: { necessary: true },
      version: "v1",
      ttlMs: 100,
      now: 1_000,
    });
    expect(loadCookieConsent("v1", 1_500)).toBeNull();
  });

  it("ignorerer samtykke fra en annen versjon", () => {
    saveCookieConsent({
      choice: "accepted",
      categories: { necessary: true },
      version: "v1",
    });
    expect(loadCookieConsent("v2")).toBeNull();
  });

  it("clearCookieConsent fjerner lagret valg", () => {
    saveCookieConsent({
      choice: "accepted",
      categories: { necessary: true },
      version: "v1",
    });
    clearCookieConsent();
    expect(window.localStorage.getItem(__COOKIE_CONSENT_STORAGE_KEY__)).toBeNull();
  });

  it("deriveCookieConsentVersion er stabil uavhengig av rekkefølge", () => {
    const a = deriveCookieConsentVersion([
      { key: "necessary", required: true },
      { key: "marketing", required: false },
    ]);
    const b = deriveCookieConsentVersion([
      { key: "marketing", required: false },
      { key: "necessary", required: true },
    ]);
    expect(a).toBe(b);
  });

  it("deriveCookieConsentVersion endres når kategori-oppsettet endres", () => {
    const a = deriveCookieConsentVersion([{ key: "necessary", required: true }]);
    const b = deriveCookieConsentVersion([
      { key: "necessary", required: true },
      { key: "marketing", required: false },
    ]);
    expect(a).not.toBe(b);
  });

  it("saveCookieConsent persisterer bannerVersion fra admin (Task #2887)", () => {
    saveCookieConsent({
      choice: "customized",
      categories: { necessary: true, marketing: false },
      version: "v1",
      bannerVersion: 7,
    });
    const stored = loadCookieConsent("v1");
    expect(stored?.bannerVersion).toBe(7);
  });
});

describe("MatrixConsent bridge (Task #2887)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    __resetConsentBridge();
  });

  it("hasConsent returnerer false for ikke-required kategori uten lagring", () => {
    installConsentBridge({
      categories: [
        { key: "necessary", required: true },
        { key: "marketing", required: false },
      ],
      bannerVersion: 3,
      stored: null,
    });
    expect(hasConsent("marketing")).toBe(false);
    expect(hasConsent("necessary")).toBe(true);
    expect(window.MatrixConsent.hasConsent("marketing")).toBe(false);
    expect(window.MatrixConsent.getVersion()).toBe(3);
  });

  it("hasConsent returnerer true når besøkeren har samtykket", () => {
    installConsentBridge({
      categories: [
        { key: "necessary", required: true },
        { key: "marketing", required: false },
      ],
      bannerVersion: 5,
      stored: {
        choice: "accepted",
        categories: { necessary: true, marketing: true },
        version: "v1",
        savedAt: 1,
        expiresAt: 2_000_000_000_000,
        bannerVersion: 5,
      },
    });
    expect(hasConsent("marketing")).toBe(true);
    expect(window.MatrixConsent.getCategories()).toEqual({
      necessary: true,
      marketing: true,
    });
  });

  it("required-kategorier overstyrer korrumpert localStorage-state", () => {
    installConsentBridge({
      categories: [
        { key: "necessary", required: true },
        { key: "marketing", required: false },
      ],
      bannerVersion: null,
      stored: {
        choice: "rejected",
        categories: { necessary: false, marketing: false },
        version: "v1",
        savedAt: 1,
        expiresAt: 2_000_000_000_000,
      },
    });
    expect(hasConsent("necessary")).toBe(true);
    expect(hasConsent("marketing")).toBe(false);
  });

  it("dispatcher matrixcore:consentchange-event på install", () => {
    const seen: unknown[] = [];
    const handler = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener("matrixcore:consentchange", handler);
    installConsentBridge({
      categories: [{ key: "necessary", required: true }],
      bannerVersion: 1,
      stored: null,
    });
    window.removeEventListener("matrixcore:consentchange", handler);
    expect(seen.length).toBe(1);
  });

  it("ukjent kategori returnerer false uten å kaste", () => {
    installConsentBridge({
      categories: [{ key: "necessary", required: true }],
      bannerVersion: 1,
      stored: null,
    });
    expect(hasConsent("totally-unknown")).toBe(false);
    expect(hasConsent("")).toBe(false);
  });
});

declare global {
  interface Window {
    MatrixConsent: {
      hasConsent: (c: string) => boolean;
      getVersion: () => number | null;
      getCategories: () => Record<string, boolean>;
      getSnapshot: () => unknown;
    };
  }
}
