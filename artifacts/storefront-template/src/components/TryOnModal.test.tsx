import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const createTryOnSessionMock = vi.fn();
const getTryOnSessionMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    createTryOnSession: (...args: unknown[]) => createTryOnSessionMock(...args),
    getTryOnSession: (...args: unknown[]) => getTryOnSessionMock(...args),
  },
}));

import { TryOnModal } from "./TryOnModal";

function pngFile(name = "me.png", size = 1024) {
  // Minimal PNG-magic + padding så `File` har riktig størrelse og MIME.
  const head = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const padding = new Uint8Array(Math.max(0, size - head.length));
  return new File([head, padding], name, { type: "image/png" });
}

describe("<TryOnModal />", () => {
  beforeEach(() => {
    createTryOnSessionMock.mockReset();
    getTryOnSessionMock.mockReset();
  });
  afterEach(() => cleanup());

  it("rendrer tittel og er disabled inntil bilde og samtykke er satt", () => {
    render(<TryOnModal productId="p1" onClose={() => {}} />);
    expect(screen.getByTestId("text-try-on-title")).toBeInTheDocument();
    const generate = screen.getByTestId("button-try-on-generate") as HTMLButtonElement;
    expect(generate.disabled).toBe(true);
  });

  it("validerer filstørrelse og MIME på klient-siden uten å kalle SDK", async () => {
    render(<TryOnModal productId="p1" onClose={() => {}} />);
    const tooBig = pngFile("big.png", 5 * 1024 * 1024 + 10);
    const fileInput = screen.getByTestId("input-try-on-file") as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [tooBig] } });
    expect(await screen.findByTestId("text-try-on-error")).toHaveTextContent(/for stort/i);
    expect(createTryOnSessionMock).not.toHaveBeenCalled();
  });

  it("kaller SDK.createTryOnSession og poller til ready, så viser etter-bilde", async () => {
    createTryOnSessionMock.mockResolvedValue({
      id: "sess-1",
      productId: "p1",
      colorHex: "#E2B58A",
      status: "pending",
      inputImageUrl: null,
      outputImageUrl: null,
      errorMessage: null,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });
    getTryOnSessionMock.mockResolvedValue({
      id: "sess-1",
      productId: "p1",
      colorHex: "#E2B58A",
      status: "ready",
      inputImageUrl: "https://signed/in.png",
      outputImageUrl: "https://signed/out.png",
      errorMessage: null,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });

    render(<TryOnModal productId="p1" onClose={() => {}} />);
    fireEvent.change(screen.getByTestId("input-try-on-file"), {
      target: { files: [pngFile()] },
    });
    fireEvent.click(screen.getByTestId("checkbox-try-on-consent"));
    fireEvent.click(screen.getByTestId("button-try-on-generate"));

    await waitFor(() => expect(createTryOnSessionMock).toHaveBeenCalledTimes(1));
    const call = createTryOnSessionMock.mock.calls[0][0] as {
      productId: string;
      consent: boolean;
      imageMime: string;
    };
    expect(call.productId).toBe("p1");
    expect(call.consent).toBe(true);
    expect(call.imageMime).toBe("image/png");

    await waitFor(
      () => expect(screen.getByTestId("img-try-on-after")).toBeInTheDocument(),
      { timeout: 5000 },
    );
    expect(screen.getByTestId("button-try-on-add-to-cart")).toBeInTheDocument();
  });

  it("viser feilmelding når createTryOnSession kaster (rate-limited)", async () => {
    createTryOnSessionMock.mockRejectedValue(new Error("rate_limited: maks 3 per time"));

    render(<TryOnModal productId="p1" onClose={() => {}} />);
    fireEvent.change(screen.getByTestId("input-try-on-file"), { target: { files: [pngFile()] } });
    fireEvent.click(screen.getByTestId("checkbox-try-on-consent"));
    fireEvent.click(screen.getByTestId("button-try-on-generate"));

    expect(await screen.findByTestId("text-try-on-error")).toHaveTextContent(/3 forsøk/i);
  });
});
