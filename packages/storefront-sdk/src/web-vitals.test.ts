// Task #2533 — enhetstester for Web Vitals-rapportør.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { sendPerfReport, __resetWebVitalsReporterForTests } from "./web-vitals";

describe("sendPerfReport", () => {
  beforeEach(() => {
    __resetWebVitalsReporterForTests();
  });

  it("POST-er payload til /api/storefront/v1/perf med X-Front-Slug-header", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    sendPerfReport(
      { baseUrl: "https://admin.example.com/", frontSlug: "royal-tan", fetchImpl },
      { metric: "lcp", value: 1234, pageUrl: "/" },
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toBe("https://admin.example.com/api/storefront/v1/perf");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Front-Slug"]).toBe("royal-tan");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(init.body as string)).toEqual({ metric: "lcp", value: 1234, pageUrl: "/" });
  });

  it("svelger fetch-feil stille (fail-open)", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(() =>
      sendPerfReport(
        { baseUrl: "https://admin.example.com", frontSlug: "x", fetchImpl },
        { metric: "cls", value: 0.05 },
      ),
    ).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});
