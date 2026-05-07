// Task #970 — Tester for PayloadBlock: trunkering av store payloads,
// "Vis hele payloaden"-modal, og at Kopier alltid kopierer hele
// (ikke det trunkerte) payload-innholdet.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";

import { PayloadBlock } from "./PayloadBlock";

import { useTranslation } from "react-i18next";
function makeBigPayload(): { items: Array<{ id: number; blob: string }>; marker: string } {
  // ~120 kB stringified — godt over 50 kB-terskelen.
  const items = Array.from({ length: 1500 }, (_, i) => ({
    id: i,
    blob: "x".repeat(60),
  }));
  return { items, marker: "DEEP_MARKER_42" };
}

describe("<PayloadBlock />", () => {
  let originalClipboard: typeof navigator.clipboard;
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeTextMock = vi.fn().mockResolvedValue(undefined);
    originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(navigator, "clipboard", {
      value: originalClipboard,
      writable: true,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it(t("payloadBlock.test:rendrerHelePayloadenUtenTrunkering"), () => {
    render(<PayloadBlock value={{ id: 1, name: "lite" }} testId="t1" label="Liten" />);
    const pre = screen.getByTestId("pre-t1");
    expect(pre.textContent).toContain('"name": "lite"');
    // Ingen "Vis hele"-knapp og ingen trunkert-markør.
    expect(screen.queryByTestId("button-payload-show-full-t1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("payload-truncated-marker-t1")).not.toBeInTheDocument();
  });

  it("trunkerer store payloads og tilbyr 'Vis hele payloaden'-knapp", () => {
    const big = makeBigPayload();
    render(<PayloadBlock value={big} testId="t2" label="Stor" />);

    const pre = screen.getByTestId("pre-t2");
    // Den trunkerte preview-pre skal IKKE inneholde markøren bakerst i
    // payloaden (den ligger lengre uti enn 4000 tegn).
    expect(pre.textContent).not.toContain("DEEP_MARKER_42");
    expect(screen.getByTestId("payload-truncated-marker-t2")).toBeInTheDocument();
    expect(screen.getByTestId("button-payload-show-full-t2")).toBeInTheDocument();
    // Byte-størrelse vises i header-raden.
    expect(screen.getByTestId("payload-bytes-t2").textContent).toMatch(/kB|MB/);
  });

  it(t("payloadBlock.test:aapnerFullPayloadModalMed"), () => {
    const big = makeBigPayload();
    render(<PayloadBlock value={big} testId="t3" label="Stor" />);

    fireEvent.click(screen.getByTestId("button-payload-show-full-t3"));

    const modalPre = screen.getByTestId("pre-payload-modal-t3");
    // Hele payloaden — inkludert den dype markøren — skal nå være i DOM.
    expect(modalPre.textContent).toContain("DEEP_MARKER_42");

    // Lukk-knappen skal fjerne modalen.
    fireEvent.click(screen.getByTestId("button-payload-modal-close-t3"));
    expect(screen.queryByTestId("pre-payload-modal-t3")).not.toBeInTheDocument();
  });

  it("Kopier-knappen kopierer hele payloaden (ikke det trunkerte)", async () => {
    const big = makeBigPayload();
    render(<PayloadBlock value={big} testId="t4" label="Stor" />);

    fireEvent.click(screen.getByTestId("button-payload-copy-t4"));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    const copied = writeTextMock.mock.calls[0][0] as string;
    // Hele payloaden — markøren ligger langt uti, og må være med.
    expect(copied).toContain("DEEP_MARKER_42");
    // Sanity: lengden er langt større enn preview-vinduet (4000 tegn).
    expect(copied.length).toBeGreaterThan(50_000);
  });
});
