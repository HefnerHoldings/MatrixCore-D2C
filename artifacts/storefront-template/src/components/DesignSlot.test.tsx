// Task #772 — Tester for DesignSlot, DesignChecklistOverlay og de nye
// "tom-skinn"-sidene (Quiz/Landing/OmOss/Kontakt).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect, useState } from "react";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import {
  DesignSlot,
  isDesignMode,
  listDesignSlots,
} from "./DesignSlot";
import { DesignChecklistOverlay } from "./DesignChecklistOverlay";

const submitQuizAnswersMock = vi.fn(async (_body: unknown) => ({
  answerId: "qa-123",
  quizSlug: "skintype",
}));

const getQuizMock = vi.fn(async (_slug: string) => ({
  slug: "skintype",
  title: "Finn riktig produkt",
  intro: "Test-intro",
  questions: [
    {
      id: "skin-type",
      prompt: "Hudtype?",
      options: [
        { value: "dry", label: "Tørr" },
        { value: "normal", label: "Normal" },
      ],
    },
    {
      id: "tan-shade",
      prompt: "Ønsket tan?",
      options: [
        { value: "light", label: "Lys" },
        { value: "medium", label: "Medium" },
      ],
    },
    {
      id: "frequency",
      prompt: "Hvor ofte?",
      options: [
        { value: "weekly", label: "Ukentlig" },
        { value: "monthly", label: "Månedlig" },
      ],
    },
    {
      id: "scent",
      prompt: "Med duft?",
      options: [
        { value: "yes", label: "Ja" },
        { value: "no", label: "Nei" },
      ],
    },
  ],
}));

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getCapabilities: vi.fn(async () => ({
      frontId: "f1",
      frontSlug: "demo",
      features: { quiz: true },
      disabledMessages: {},
    })),
    getQuiz: (slug: string) => getQuizMock(slug),
    submitQuizAnswers: (body: unknown) => submitQuizAnswersMock(body),
  },
}));

import Quiz from "../pages/Quiz";
import Landing from "../pages/Landing";
import OmOss from "../pages/OmOss";
import Kontakt from "../pages/Kontakt";

function setSearch(search: string) {
  // DesignSlot leser window.location.search via useState-initializer, så
  // den må settes FØR render. pushState muterer kun URL — ingen nav.
  window.history.pushState({}, "", `/${search ? `?${search}` : ""}`);
}

function renderAt(path: string, ui: React.ReactNode) {
  const { hook } = memoryLocation({ path, static: true });
  return render(<Router hook={hook}>{ui}</Router>);
}

afterEach(() => {
  cleanup();
  setSearch("");
  vi.restoreAllMocks();
});

describe("DesignSlot", () => {
  beforeEach(() => setSearch(""));

  it("1) setter data-design-slot og data-design-status=configured når children finnes", () => {
    setSearch("design=1");
    render(
      <DesignSlot id="hero" label="Hero">
        <p>Innhold</p>
      </DesignSlot>,
    );
    const slot = screen.getByTestId("design-slot-hero");
    expect(slot).toHaveAttribute("data-design-slot", "hero");
    expect(slot).toHaveAttribute("data-design-status", "configured");
  });

  it("2) markerer placeholder når slot er tom og viser dashed-rammen i ?design=1", () => {
    setSearch("design=1");
    render(<DesignSlot id="usp" label="USP-stripe" hint="3-5 fordeler" />);
    const slot = screen.getByTestId("design-slot-usp");
    expect(slot).toHaveAttribute("data-design-status", "placeholder");
    // dashed border tegnes via inline-style i design-modus
    expect(slot.getAttribute("style") ?? "").toContain("dashed");
    // label/hint vises i overlayet
    expect(screen.getByText("USP-stripe")).toBeInTheDocument();
    expect(screen.getByText("3-5 fordeler")).toBeInTheDocument();
  });

  it("3) i design-modus rendres både label, hint og children-innhold", () => {
    setSearch("design=1");
    render(
      <DesignSlot id="hero2" label="Hero-banner" hint="Hovedbudskap øverst">
        <p data-testid="content-hero2">Faktisk hero-innhold</p>
      </DesignSlot>,
    );
    expect(screen.getByText("Hero-banner")).toBeInTheDocument();
    expect(screen.getByText("Hovedbudskap øverst")).toBeInTheDocument();
    expect(screen.getByTestId("content-hero2")).toBeInTheDocument();
    expect(screen.getByTestId("design-slot-status-hero2")).toHaveTextContent("konfigurert");
  });

  it("4) listDesignSlots samler opp alle slots med riktig status", () => {
    setSearch("design=1");
    const { container } = render(
      <div>
        <DesignSlot id="a" label="A">
          <p>fyll</p>
        </DesignSlot>
        <DesignSlot id="b" label="B" />
        <DesignSlot id="c" label="C" />
      </div>,
    );
    const slots = listDesignSlots(container);
    expect(slots).toHaveLength(3);
    expect(slots.find((s) => s.id === "a")?.status).toBe("configured");
    expect(slots.find((s) => s.id === "b")?.status).toBe("placeholder");
    expect(slots.find((s) => s.id === "c")?.status).toBe("placeholder");
  });

  it("5) isDesignMode returnerer true for ?design=1 (URL-flagget gjelder uavhengig av DEV)", () => {
    setSearch("design=1");
    expect(isDesignMode()).toBe(true);
    setSearch("design=0");
    // Når URL-flagget ikke er "1" faller vi tilbake på DEV-flagget;
    // i Vitest er det typisk true, så her sjekker vi kun at funksjonen
    // returnerer en boolean uten å kaste.
    expect(typeof isDesignMode()).toBe("boolean");
  });
});

describe("DesignChecklistOverlay", () => {
  beforeEach(() => setSearch(""));

  it("6) teller configured/total og lister manglende slots", async () => {
    render(
      <div>
        <DesignChecklistOverlay forceDesignMode />
        <DesignSlot id="hero" label="Hero">
          <p>fyll</p>
        </DesignSlot>
        <DesignSlot id="usp" label="USP" />
        <DesignSlot id="footer" label="Footer" />
      </div>,
    );
    await waitFor(() => {
      const overlay = screen.getByTestId("design-checklist-overlay");
      expect(overlay).toHaveAttribute("data-design-total", "3");
      expect(overlay).toHaveAttribute("data-design-configured", "1");
    });
    expect(screen.getByTestId("design-checklist-counter")).toHaveTextContent("1/3 designet");
    expect(screen.getByTestId("design-checklist-item-usp")).toBeInTheDocument();
    expect(screen.getByTestId("design-checklist-item-footer")).toBeInTheDocument();
  });

  it("7) viser 'alle slots designet' når ingen er placeholder", async () => {
    render(
      <div>
        <DesignChecklistOverlay forceDesignMode />
        <DesignSlot id="x" label="X"><p>a</p></DesignSlot>
        <DesignSlot id="y" label="Y"><p>b</p></DesignSlot>
      </div>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("design-checklist-done")).toBeInTheDocument();
    });
  });
});

describe("Quiz-side", () => {
  beforeEach(() => setSearch(""));

  it("8) navigerer gjennom stegene og kaller sdk.submitQuizAnswers på siste steg", async () => {
    submitQuizAnswersMock.mockClear();
    submitQuizAnswersMock.mockResolvedValueOnce({ answerId: "qa-123", quizSlug: "skintype" });

    renderAt("/quiz", <Quiz />);

    await waitFor(() => {
      expect(screen.getByTestId("button-quiz-option-skin-type-dry")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("button-quiz-option-skin-type-dry"));
    fireEvent.click(screen.getByTestId("button-quiz-next"));
    fireEvent.click(screen.getByTestId("button-quiz-option-tan-shade-medium"));
    fireEvent.click(screen.getByTestId("button-quiz-next"));
    fireEvent.click(screen.getByTestId("button-quiz-option-frequency-weekly"));
    fireEvent.click(screen.getByTestId("button-quiz-next"));
    fireEvent.click(screen.getByTestId("button-quiz-option-scent-yes"));
    fireEvent.click(screen.getByTestId("button-quiz-submit"));

    await waitFor(() => {
      expect(submitQuizAnswersMock).toHaveBeenCalledTimes(1);
    });
    const body = submitQuizAnswersMock.mock.calls[0][0] as {
      quizSlug: string;
      sessionToken: string;
      answers: Array<{ questionId: string; value: string }>;
    };
    expect(body.quizSlug).toBe("skintype");
    expect(typeof body.sessionToken).toBe("string");
    expect(body.sessionToken.length).toBeGreaterThan(0);
    expect(body.answers).toHaveLength(4);
    expect(body.answers).toEqual(
      expect.arrayContaining([
        { questionId: "skin-type", value: "dry" },
        { questionId: "tan-shade", value: "medium" },
        { questionId: "frequency", value: "weekly" },
        { questionId: "scent", value: "yes" },
      ]),
    );

    await waitFor(() => {
      expect(screen.getByTestId("state-quiz-submitted")).toBeInTheDocument();
    });
  });

  it("8b) viser FeatureOffBanner når SDK kaster FeatureDisabledError('quiz')", async () => {
    const { FeatureDisabledError } = await import("@matrixcore/storefront-sdk");
    submitQuizAnswersMock.mockClear();
    submitQuizAnswersMock.mockRejectedValueOnce(new FeatureDisabledError("quiz", "demo"));

    renderAt("/quiz", <Quiz />);
    await waitFor(() => {
      expect(screen.getByTestId("button-quiz-option-skin-type-dry")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("button-quiz-option-skin-type-dry"));
    fireEvent.click(screen.getByTestId("button-quiz-next"));
    fireEvent.click(screen.getByTestId("button-quiz-option-tan-shade-medium"));
    fireEvent.click(screen.getByTestId("button-quiz-next"));
    fireEvent.click(screen.getByTestId("button-quiz-option-frequency-weekly"));
    fireEvent.click(screen.getByTestId("button-quiz-next"));
    fireEvent.click(screen.getByTestId("button-quiz-option-scent-yes"));
    fireEvent.click(screen.getByTestId("button-quiz-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("banner-quiz-disabled")).toBeInTheDocument();
    });
  });
});

describe("DesignChecklistOverlay — async / route-skift", () => {
  beforeEach(() => setSearch(""));

  it("oppdager slots som monteres asynkront via MutationObserver", async () => {
    function AsyncMounter() {
      const [ready, setReady] = useState(false);
      useEffect(() => {
        const t = setTimeout(() => setReady(true), 20);
        return () => clearTimeout(t);
      }, []);
      return ready ? (
        <>
          <DesignSlot id="async-a" label="A"><p>fyll</p></DesignSlot>
          <DesignSlot id="async-b" label="B" />
        </>
      ) : null;
    }

    render(
      <div>
        <DesignChecklistOverlay forceDesignMode />
        <AsyncMounter />
      </div>,
    );

    // Først finnes ingen slots — overlayet skal stå på 0/0.
    await waitFor(() => {
      expect(screen.getByTestId("design-checklist-overlay")).toHaveAttribute("data-design-total", "0");
    });

    // Etter at AsyncMounter monterer slotene må overlayet rescanne.
    await waitFor(
      () => {
        const overlay = screen.getByTestId("design-checklist-overlay");
        expect(overlay).toHaveAttribute("data-design-total", "2");
        expect(overlay).toHaveAttribute("data-design-configured", "1");
      },
      { timeout: 1000 },
    );
    expect(screen.getByTestId("design-checklist-item-async-b")).toBeInTheDocument();
  });
});

describe("Nye tom-skinn-sider", () => {
  beforeEach(() => setSearch("design=1"));

  it("9) Landing/OmOss/Kontakt rendrer uten å kaste og deklarerer minst én DesignSlot hver", () => {
    const { container: c1, unmount: u1 } = renderAt("/landing/demo", <Landing />);
    expect(listDesignSlots(c1).length).toBeGreaterThan(0);
    u1();

    const { container: c2, unmount: u2 } = renderAt("/om-oss", <OmOss />);
    expect(listDesignSlots(c2).length).toBeGreaterThan(0);
    u2();

    const { container: c3, unmount: u3 } = renderAt("/kontakt", <Kontakt />);
    expect(listDesignSlots(c3).length).toBeGreaterThan(0);
    u3();
  });
});
