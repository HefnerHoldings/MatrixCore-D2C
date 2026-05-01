import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const getCookieBannerMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCookieBanner: (...args: unknown[]) => getCookieBannerMock(...args),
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
    setAdminPreviewFlag(undefined);
  });

  afterEach(() => {
    cleanup();
    setAdminPreviewFlag(undefined);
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
    setAdminPreviewFlag(undefined);
  });

  afterEach(() => {
    cleanup();
    setAdminPreviewFlag(undefined);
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
