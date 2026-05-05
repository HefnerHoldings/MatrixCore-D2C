import { describe, it, expect, beforeEach } from "vitest";
import {
  __COOKIE_CONSENT_STORAGE_KEY__,
  clearCookieConsent,
  deriveCookieConsentVersion,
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
});
