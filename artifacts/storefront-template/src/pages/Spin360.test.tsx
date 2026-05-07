import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getProduct: vi.fn(),
    listReviews: vi.fn(),
    getCapabilities: vi.fn(),
    listBundles: vi.fn(),
  },
}));

import { Spin360, wrapFrame } from "./Product";

describe("wrapFrame", () => {
  it("returnerer 0 når frame-count er 1 eller mindre", () => {
    expect(wrapFrame(0, 1)).toBe(0);
    expect(wrapFrame(5, 1)).toBe(0);
    expect(wrapFrame(-3, 0)).toBe(0);
  });

  it("mapper positive verdier inn i [0, frameCount)", () => {
    expect(wrapFrame(0, 36)).toBe(0);
    expect(wrapFrame(35, 36)).toBe(35);
    expect(wrapFrame(36, 36)).toBe(0);
    expect(wrapFrame(37, 36)).toBe(1);
    expect(wrapFrame(360, 36)).toBe(0);
    expect(wrapFrame(7203, 36)).toBe(3);
  });

  it("mapper negative verdier inn i [0, frameCount)", () => {
    expect(wrapFrame(-1, 36)).toBe(35);
    expect(wrapFrame(-36, 36)).toBe(0);
    expect(wrapFrame(-37, 36)).toBe(35);
    expect(wrapFrame(-7203, 36)).toBe(33);
  });

  it("runder av desimaler før modulo så ingen kant-hopp oppstår", () => {
    expect(wrapFrame(0.49, 36)).toBe(0);
    expect(wrapFrame(0.5, 36)).toBe(1);
    expect(wrapFrame(35.6, 36)).toBe(0);
    expect(wrapFrame(-0.5, 36)).toBe(0);
    expect(wrapFrame(-0.51, 36)).toBe(35);
  });
});

const CONTAINER_WIDTH = 360;
let clientWidthSpy: PropertyDescriptor | undefined;

beforeEach(() => {
  clientWidthSpy = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return CONTAINER_WIDTH;
    },
  });
  if (!(HTMLElement.prototype as unknown as { setPointerCapture?: () => void }).setPointerCapture) {
    (HTMLElement.prototype as unknown as { setPointerCapture: () => void }).setPointerCapture =
      () => {};
  }
  if (
    !(HTMLElement.prototype as unknown as { releasePointerCapture?: () => void })
      .releasePointerCapture
  ) {
    (HTMLElement.prototype as unknown as { releasePointerCapture: () => void }).releasePointerCapture =
      () => {};
  }
});

afterEach(() => {
  cleanup();
  if (clientWidthSpy) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidthSpy);
  }
});

function getStage(container: HTMLElement): HTMLElement {
  const stage = container.querySelector("[data-testid='spin360-product-test-spin']");
  if (!stage) throw new Error("Spin360 stage ikke funnet");
  return stage as HTMLElement;
}

describe("<Spin360 /> — drag oppdaterer data-frame-index uten kant-hopp", () => {
  it("snapper jevnt rundt 0 ved drag forbi venstre kant", () => {
    const { container } = render(
      <Spin360
        src="/spin.jpg"
        poster={null}
        alt="360°-spinn"
        productSlug="test-spin"
        frameCount={36}
      />,
    );
    const stage = getStage(container);
    expect(stage.getAttribute("data-frame-count")).toBe("36");
    expect(stage.getAttribute("data-frame-index")).toBe("0");

    // pixelsPerFrame = 360 / 36 = 10. Dra 30 px til venstre fra startFrame 0
    // → delta -3 → wrapFrame(-3, 36) = 33 (snapper rundt uten å hoppe).
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 70 });
    expect(stage.getAttribute("data-frame-index")).toBe("33");

    // Fortsett å dra forbi en hel runde: dx = -380 → delta -38 → 35 - (-2) ish
    // Konkret: wrapFrame(-38, 36) = ((-38 % 36) + 36) % 36 = ((-2) + 36) % 36 = 34.
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: -280 });
    expect(stage.getAttribute("data-frame-index")).toBe("34");

    fireEvent.pointerUp(stage, { pointerId: 1, clientX: -280 });
  });

  it("snapper jevnt ved drag forbi høyre kant", () => {
    const { container } = render(
      <Spin360
        src="/spin.jpg"
        poster={null}
        alt="360°-spinn"
        productSlug="test-spin"
        frameCount={36}
      />,
    );
    const stage = getStage(container);

    // dx = +400 → delta 40 → wrapFrame(40, 36) = 4.
    fireEvent.pointerDown(stage, { pointerId: 2, clientX: 0 });
    fireEvent.pointerMove(stage, { pointerId: 2, clientX: 400 });
    expect(stage.getAttribute("data-frame-index")).toBe("4");
    fireEvent.pointerUp(stage, { pointerId: 2, clientX: 400 });
  });
});

describe("<Spin360 /> — fallback-utleding av frameCount", () => {
  it("utleder frameCount fra naturalWidth/naturalHeight når kontrakten ikke gir verdien", () => {
    const { container } = render(
      <Spin360
        src="/spin.jpg"
        poster={null}
        alt="360°-spinn"
        productSlug="test-spin"
        frameCount={null}
      />,
    );
    const stage = getStage(container);
    expect(stage.getAttribute("data-frame-count")).toBe("1");

    const img = stage.querySelector("img");
    if (!img) throw new Error("Sprite-img ikke funnet");

    Object.defineProperty(img, "naturalWidth", { configurable: true, value: 1440 });
    Object.defineProperty(img, "naturalHeight", { configurable: true, value: 60 });

    act(() => {
      fireEvent.load(img);
    });

    // 1440 / 60 = 24 frames.
    expect(stage.getAttribute("data-frame-count")).toBe("24");

    // Sjekk at drag nå bruker den utledede frame-count: pixelsPerFrame = 360/24 = 15.
    // dx = -15 → delta -1 → wrapFrame(-1, 24) = 23.
    fireEvent.pointerDown(stage, { pointerId: 3, clientX: 100 });
    fireEvent.pointerMove(stage, { pointerId: 3, clientX: 85 });
    expect(stage.getAttribute("data-frame-index")).toBe("23");
    fireEvent.pointerUp(stage, { pointerId: 3, clientX: 85 });
  });

  it("faller tilbake til 1 frame når sprite-bildet er kvadratisk", () => {
    const { container } = render(
      <Spin360
        src="/spin.jpg"
        poster={null}
        alt="360°-spinn"
        productSlug="test-spin"
        frameCount={null}
      />,
    );
    const stage = getStage(container);
    const img = stage.querySelector("img");
    if (!img) throw new Error("Sprite-img ikke funnet");

    Object.defineProperty(img, "naturalWidth", { configurable: true, value: 600 });
    Object.defineProperty(img, "naturalHeight", { configurable: true, value: 600 });

    act(() => {
      fireEvent.load(img);
    });

    expect(stage.getAttribute("data-frame-count")).toBe("1");
    expect(stage.getAttribute("data-frame-index")).toBe("0");
  });
});
