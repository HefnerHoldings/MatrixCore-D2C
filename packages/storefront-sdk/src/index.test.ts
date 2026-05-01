import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FeatureDisabledError,
  StorefrontApiError,
  createStorefrontClient,
  isFeatureDisabled,
  readRuntimeStorefrontConfig,
} from "./index";

describe("isFeatureDisabled", () => {
  it("returnerer true for ekte FeatureDisabledError-instans", () => {
    const err = new FeatureDisabledError("reviews", "demo-front");
    expect(isFeatureDisabled(err)).toBe(true);
  });

  it("returnerer true for plain object med riktig name og feature", () => {
    const errLike = {
      name: "FeatureDisabledError",
      feature: "reviews",
      front: "demo-front",
      message: "Funksjon er av",
    };
    expect(isFeatureDisabled(errLike)).toBe(true);
  });

  it("matcher når scoped feature stemmer overens", () => {
    const err = new FeatureDisabledError("reviews", "demo-front");
    expect(isFeatureDisabled(err, "reviews")).toBe(true);
  });

  it("matcher ikke når scoped feature er en annen", () => {
    const err = new FeatureDisabledError("reviews", "demo-front");
    expect(isFeatureDisabled(err, "checkout")).toBe(false);
  });

  it("returnerer false for vanlig Error", () => {
    expect(isFeatureDisabled(new Error("noe annet"))).toBe(false);
  });

  it("returnerer false for null/undefined/primitiver", () => {
    expect(isFeatureDisabled(null)).toBe(false);
    expect(isFeatureDisabled(undefined)).toBe(false);
    expect(isFeatureDisabled("FeatureDisabledError")).toBe(false);
    expect(isFeatureDisabled(42)).toBe(false);
  });

  it("returnerer false for objekt med riktig name men uten feature-string", () => {
    expect(isFeatureDisabled({ name: "FeatureDisabledError" })).toBe(false);
    expect(
      isFeatureDisabled({ name: "FeatureDisabledError", feature: 123 }),
    ).toBe(false);
  });

  it("returnerer false for objekt med riktig feature men feil name", () => {
    expect(
      isFeatureDisabled({ name: "SomethingElse", feature: "reviews" }),
    ).toBe(false);
  });
});

describe("readRuntimeStorefrontConfig (Task #568)", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  function setWindow(matrixcore: unknown): void {
    (globalThis as { window?: unknown }).window = { __MATRIXCORE__: matrixcore };
  }

  it("returnerer undefined når window mangler (node/SSR)", () => {
    expect(readRuntimeStorefrontConfig()).toBeUndefined();
  });

  it("returnerer undefined når window.__MATRIXCORE__ ikke er satt", () => {
    (globalThis as { window?: unknown }).window = {};
    expect(readRuntimeStorefrontConfig()).toBeUndefined();
  });

  it("plukker baseUrl og frontSlug fra window.__MATRIXCORE__", () => {
    setWindow({ baseUrl: "https://admin.example", frontSlug: "royal-tan" });
    expect(readRuntimeStorefrontConfig()).toEqual({
      baseUrl: "https://admin.example",
      frontSlug: "royal-tan",
    });
  });

  it("ignorerer ukjente felter — bare baseUrl/frontSlug eksponeres", () => {
    setWindow({
      baseUrl: "https://admin.example",
      frontSlug: "royal-tan",
      adminPassword: "skal_ikke_lekke",
    });
    const out = readRuntimeStorefrontConfig();
    expect(out).toEqual({
      baseUrl: "https://admin.example",
      frontSlug: "royal-tan",
    });
    expect(out).not.toHaveProperty("adminPassword");
  });

  it("dropper tomstreng / ikke-string-verdier", () => {
    setWindow({ baseUrl: "", frontSlug: 42 });
    expect(readRuntimeStorefrontConfig()).toEqual({});
  });

  it("returnerer delvis config når bare ett felt er satt", () => {
    setWindow({ baseUrl: "https://admin.example" });
    expect(readRuntimeStorefrontConfig()).toEqual({
      baseUrl: "https://admin.example",
    });
  });

  it("plukker adminPreview når satt strikt til true (Task #583)", () => {
    setWindow({
      baseUrl: "https://admin.example",
      frontSlug: "royal-tan",
      adminPreview: true,
    });
    expect(readRuntimeStorefrontConfig()).toEqual({
      baseUrl: "https://admin.example",
      frontSlug: "royal-tan",
      adminPreview: true,
    });
  });

  it("dropper adminPreview når den er false eller usatt", () => {
    setWindow({ baseUrl: "https://admin.example", adminPreview: false });
    const out = readRuntimeStorefrontConfig();
    expect(out).toEqual({ baseUrl: "https://admin.example" });
    expect(out).not.toHaveProperty("adminPreview");
  });

  it("dropper adminPreview når den er truthy men ikke strikt true", () => {
    setWindow({ adminPreview: "true" });
    const out = readRuntimeStorefrontConfig();
    expect(out).not.toHaveProperty("adminPreview");

    setWindow({ adminPreview: 1 });
    expect(readRuntimeStorefrontConfig()).not.toHaveProperty("adminPreview");
  });
});

describe("createStorefrontClient — request/readError fetch-flyt", () => {
  function makeJsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  function makeClient(fetchImpl: typeof fetch, validate = true) {
    return createStorefrontClient({
      baseUrl: "https://admin.example.test",
      frontSlug: "demo-front",
      fetchImpl,
      validate,
    });
  }

  it("404 + feature_disabled-payload kastes som FeatureDisabledError med feature og front", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(404, {
        error: "feature_disabled",
        feature: "reviews",
        front: "annen-front",
        message: "Reviews er av for denne fronten",
      }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    await expect(client.listReviews()).rejects.toMatchObject({
      name: "FeatureDisabledError",
      feature: "reviews",
      front: "annen-front",
    });
    await expect(client.listReviews()).rejects.toBeInstanceOf(FeatureDisabledError);
  });

  it("404 + feature_disabled uten front-felt faller tilbake til klientens frontSlug", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(404, {
        error: "feature_disabled",
        feature: "reviews",
      }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    try {
      await client.listReviews();
      throw new Error("forventet kast");
    } catch (err) {
      expect(isFeatureDisabled(err, "reviews")).toBe(true);
      expect((err as FeatureDisabledError).front).toBe("demo-front");
    }
  });

  it("404 uten feature_disabled-payload kastes som StorefrontApiError med status 404", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(404, { error: "not_found", message: "Fant ikke produkt" }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    try {
      await client.getProduct("ukjent");
      throw new Error("forventet kast");
    } catch (err) {
      expect(err).toBeInstanceOf(StorefrontApiError);
      expect(err).not.toBeInstanceOf(FeatureDisabledError);
      expect((err as StorefrontApiError).status).toBe(404);
      expect((err as StorefrontApiError).code).toBe("not_found");
    }
  });

  it("404 med feature_disabled-error men uten feature-felt blir StorefrontApiError (ikke FeatureDisabledError)", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(404, { error: "feature_disabled" }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    try {
      await client.listReviews();
      throw new Error("forventet kast");
    } catch (err) {
      expect(err).toBeInstanceOf(StorefrontApiError);
      expect(err).not.toBeInstanceOf(FeatureDisabledError);
      expect((err as StorefrontApiError).status).toBe(404);
    }
  });

  it("500-respons kastes som StorefrontApiError med riktig status og kode", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(500, { error: "internal_error", message: "boom" }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    try {
      await client.listProducts();
      throw new Error("forventet kast");
    } catch (err) {
      expect(err).toBeInstanceOf(StorefrontApiError);
      expect((err as StorefrontApiError).status).toBe(500);
      expect((err as StorefrontApiError).code).toBe("internal_error");
    }
  });

  it("non-JSON feilrespons faller tilbake til non_json_response-kode", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("<html>nginx 502</html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    try {
      await client.listProducts();
      throw new Error("forventet kast");
    } catch (err) {
      expect(err).toBeInstanceOf(StorefrontApiError);
      expect((err as StorefrontApiError).status).toBe(502);
      expect((err as StorefrontApiError).code).toBe("non_json_response");
    }
  });

  it("200 med ugyldig kontrakt-form i validate-modus kastes som contract_mismatch", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(200, { products: "not-an-array", total: -1 }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl, true);

    try {
      await client.listProducts();
      throw new Error("forventet kast");
    } catch (err) {
      expect(err).toBeInstanceOf(StorefrontApiError);
      expect((err as StorefrontApiError).status).toBe(200);
      expect((err as StorefrontApiError).code).toBe("contract_mismatch");
    }
  });

  it("200 med ugyldig kontrakt-form passerer gjennom når validate=false", async () => {
    const ugyldig = { products: "not-an-array", total: -1 };
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(200, ugyldig),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl, false);

    await expect(client.listProducts()).resolves.toEqual(ugyldig);
  });

  it("sender X-Front-Slug-header og bygger riktig URL mot baseUrl + STOREFRONT_API_BASE", async () => {
    const fetchImpl = vi.fn(async () =>
      makeJsonResponse(200, { products: [], total: 0 }),
    ) as unknown as typeof fetch;
    const client = makeClient(fetchImpl);

    await client.listProducts();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(calledUrl)).toContain("https://admin.example.test");
    expect(String(calledUrl)).toContain("/storefront/v1/products");
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers["X-Front-Slug"]).toBe("demo-front");
    expect(headers.Accept).toBe("application/json");
  });
});
