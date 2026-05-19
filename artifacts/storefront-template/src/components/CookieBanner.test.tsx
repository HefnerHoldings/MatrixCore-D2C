import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";
import {
  __COOKIE_CONSENT_STORAGE_KEY__,
  loadCookieConsent,
  deriveCookieConsentVersion,
} from "@/lib/cookie-consent";

const getCookieBannerMock = vi.fn();
const recordCookieConsentMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCookieBanner: (...args: unknown[]) => getCookieBannerMock(...args),
    recordCookieConsent: (...args: unknown[]) => recordCookieConsentMock(...args),
  },
}));

import { CookieBanner } from "./CookieBanner";

function setAdminPreviewFlag(value: boolean | undefined): void {
  const w = window as unknown as {
    __MATRIXCORE__?: { adminPreview?: boolean };
  };
  if (value === undefined) {
    delete w.__MATRIXCORE__;
    return;
  }
  w.__MATRIXCORE__ = { ...(w.__MATRIXCORE__ ?? {}), adminPreview: value };
}

const sampleConfig = {
  enabled: true,
  position: "bottom" as const,
  acceptAllLabel: "Godta alle",
  rejectAllLabel: "Avvis",
  customizeLabel: "Tilpass",
  categories: [
    { key: "necessary", label: "Nødvendig", description: "", required: true },
    { key: "marketing", label: "Markedsføring", description: "", required: false },
  ],
};

describe("<CookieBanner /> — feature_disabled-banner", () => {
  beforeEach(() => {
    getCookieBannerMock.mockReset();
    recordCookieConsentMock.mockReset();
    recordCookieConsentMock.mockResolvedValue({});
    window.localStorage.clear();
    setAdminPreviewFlag(undefined);
  });

  afterEach(() => {
    cleanup();
    setAdminPreviewFlag(undefined);
    window.localStorage.clear();
  });

  it("rendrer ingenting (default) når sdk.getCookieBanner kaster FeatureDisabledError('cookie_banner')", async () => {
    getCookieBannerMock.mockRejectedValue(
      new FeatureDisabledError("cookie_banner", "demo-front", "Av"),
    );

    const { container } = render(<CookieBanner />);

    await waitFor(() => expect(getCookieBannerMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-cookie_banner-disabled"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("viser banner-cookie_banner-disabled når previewDisabled=true og feature er av", async () => {
    getCookieBannerMock.mockRejectedValue(
      new FeatureDisabledError("cookie_banner", "demo-front", "Av"),
    );

    render(<CookieBanner previewDisabled />);

    expect(
      await screen.findByTestId("banner-cookie_banner-disabled"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument();
  });

  it("viser banner også når feilen er et plain object (cross-bundle)", async () => {
    getCookieBannerMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "cookie_banner",
      front: "demo-front",
      message: "Av",
    });

    render(<CookieBanner previewDisabled />);

    expect(
      await screen.findByTestId("banner-cookie_banner-disabled"),
    ).toBeInTheDocument();
  });

  it("viser ikke disabled-banneret når feature_disabled gjelder en annen feature", async () => {
    getCookieBannerMock.mockRejectedValue(
      new FeatureDisabledError("reviews", "demo-front"),
    );

    const { container } = render(<CookieBanner previewDisabled />);

    await waitFor(() => expect(getCookieBannerMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-cookie_banner-disabled"),
    ).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("viser cookie-banner-innholdet når sdk.getCookieBanner lykkes og enabled=true", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);

    render(<CookieBanner />);

    expect(await screen.findByTestId("banner-cookie-content")).toBeInTheDocument();
    expect(screen.getByTestId("button-cookie-accept")).toHaveTextContent("Godta alle");
    expect(screen.getByTestId("button-cookie-reject")).toHaveTextContent("Avvis");
    expect(
      screen.queryByTestId("banner-cookie_banner-disabled"),
    ).not.toBeInTheDocument();
  });

  it("rendrer ingenting når config kommer tilbake med enabled=false", async () => {
    getCookieBannerMock.mockResolvedValue({ ...sampleConfig, enabled: false });

    const { container } = render(<CookieBanner />);

    await waitFor(() => expect(getCookieBannerMock).toHaveBeenCalled());
    expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });
});

describe("<CookieBanner /> — auto-detekt admin-preview (Task #583)", () => {
  beforeEach(() => {
    getCookieBannerMock.mockReset();
    recordCookieConsentMock.mockReset();
    recordCookieConsentMock.mockResolvedValue({});
    window.localStorage.clear();
    setAdminPreviewFlag(undefined);
  });

  afterEach(() => {
    cleanup();
    setAdminPreviewFlag(undefined);
    window.localStorage.clear();
  });

  it("viser disabled-banneret automatisk når window.__MATRIXCORE__.adminPreview = true", async () => {
    setAdminPreviewFlag(true);
    getCookieBannerMock.mockRejectedValue(
      new FeatureDisabledError("cookie_banner", "demo-front", "Av"),
    );

    render(<CookieBanner />);

    expect(
      await screen.findByTestId("banner-cookie_banner-disabled"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument();
  });

  it("rendrer ingenting når flagget er false (live storefront)", async () => {
    setAdminPreviewFlag(false);
    getCookieBannerMock.mockRejectedValue(
      new FeatureDisabledError("cookie_banner", "demo-front", "Av"),
    );

    const { container } = render(<CookieBanner />);

    await waitFor(() => expect(getCookieBannerMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-cookie_banner-disabled"),
    ).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("eksplisitt previewDisabled={false} vinner over runtime-flagget", async () => {
    setAdminPreviewFlag(true);
    getCookieBannerMock.mockRejectedValue(
      new FeatureDisabledError("cookie_banner", "demo-front", "Av"),
    );

    const { container } = render(<CookieBanner previewDisabled={false} />);

    await waitFor(() => expect(getCookieBannerMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-cookie_banner-disabled"),
    ).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });
});

describe("<CookieBanner /> — persistens av samtykke (Task #862)", () => {
  beforeEach(() => {
    getCookieBannerMock.mockReset();
    recordCookieConsentMock.mockReset();
    recordCookieConsentMock.mockResolvedValue({});
    window.localStorage.clear();
    setAdminPreviewFlag(undefined);
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    setAdminPreviewFlag(undefined);
  });

  it("lagrer 'accepted' og rapporterer til back-end når brukeren klikker Godta alle", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    render(<CookieBanner />);

    fireEvent.click(await screen.findByTestId("button-cookie-accept"));

    await waitFor(() =>
      expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument(),
    );
    const stored = loadCookieConsent(deriveCookieConsentVersion(sampleConfig.categories));
    expect(stored).not.toBeNull();
    expect(stored!.choice).toBe("accepted");
    expect(stored!.categories).toEqual({ necessary: true, marketing: true });
    expect(recordCookieConsentMock).toHaveBeenCalledWith({
      accepted: true,
      categories: { necessary: true, marketing: true },
      bannerVersion: null,
    });
  });

  it("lagrer 'rejected' med kun nødvendige kategorier når brukeren klikker Avvis", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    render(<CookieBanner />);

    fireEvent.click(await screen.findByTestId("button-cookie-reject"));

    await waitFor(() =>
      expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument(),
    );
    const stored = loadCookieConsent(deriveCookieConsentVersion(sampleConfig.categories));
    expect(stored!.choice).toBe("rejected");
    expect(stored!.categories).toEqual({ necessary: true, marketing: false });
    expect(recordCookieConsentMock).toHaveBeenCalledWith({
      accepted: false,
      categories: { necessary: true, marketing: false },
      bannerVersion: null,
    });
  });

  it("Tilpass åpner kategori-panel og lagrer per-kategori-valg", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    render(<CookieBanner />);

    fireEvent.click(await screen.findByTestId("button-cookie-customize"));
    expect(screen.getByTestId("panel-cookie-customize")).toBeInTheDocument();

    const necessary = screen.getByTestId("checkbox-cookie-category-necessary") as HTMLInputElement;
    const marketing = screen.getByTestId("checkbox-cookie-category-marketing") as HTMLInputElement;
    expect(necessary.disabled).toBe(true);
    expect(marketing.checked).toBe(false);

    fireEvent.click(marketing);
    fireEvent.click(screen.getByTestId("button-cookie-save"));

    await waitFor(() =>
      expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument(),
    );
    const stored = loadCookieConsent(deriveCookieConsentVersion(sampleConfig.categories));
    expect(stored!.choice).toBe("customized");
    expect(stored!.categories).toEqual({ necessary: true, marketing: true });
    expect(recordCookieConsentMock).toHaveBeenCalledWith({
      accepted: true,
      categories: { necessary: true, marketing: true },
      bannerVersion: null,
    });
  });

  it("vises ikke ved neste mount når besøkeren allerede har lagret et gyldig valg", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    const version = deriveCookieConsentVersion(sampleConfig.categories);
    window.localStorage.setItem(
      __COOKIE_CONSENT_STORAGE_KEY__,
      JSON.stringify({
        choice: "accepted",
        categories: { necessary: true, marketing: true },
        version,
        savedAt: Date.now(),
        expiresAt: Date.now() + 60_000,
      }),
    );

    const { container } = render(<CookieBanner />);

    await waitFor(() => expect(getCookieBannerMock).toHaveBeenCalled());
    // Etter at konfigen kommer tilbake skal komponenten umiddelbart skjule banneret.
    await waitFor(() =>
      expect(screen.queryByTestId("banner-cookie-content")).not.toBeInTheDocument(),
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("vises på nytt når lagret valg har en annen kategori-versjon", async () => {
    getCookieBannerMock.mockResolvedValue(sampleConfig);
    window.localStorage.setItem(
      __COOKIE_CONSENT_STORAGE_KEY__,
      JSON.stringify({
        choice: "accepted",
        categories: { necessary: true },
        version: "necessary:1", // gammel konfig uten marketing-kategorien
        savedAt: Date.now(),
        expiresAt: Date.now() + 60_000,
      }),
    );

    render(<CookieBanner />);

    expect(await screen.findByTestId("banner-cookie-content")).toBeInTheDocument();
  });
});
