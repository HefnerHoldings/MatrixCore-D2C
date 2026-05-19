// Task #2189 — live pulsband stripe.
// Verifiserer at hver AI-aktivitet og kommende-element vises som en prikk i
// stripen, og at fersk hendelse får flash-state (animate-pulse).
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { LivePulseBand } from "../LivePulseBand";

describe("LivePulseBand", () => {
  it("viser tom-state når ingen hendelser er registrert", () => {
    render(<LivePulseBand aiActivity={[]} upcoming={[]} />);
    expect(screen.getByTestId("live-pulse-band")).toBeInTheDocument();
    expect(screen.getByTestId("pulse-empty")).toHaveTextContent(/Venter/);
  });

  it("rendrer én prikk per AI-aktivitet og flagger den som flash", () => {
    render(
      <LivePulseBand
        aiActivity={[
          {
            id: "a1",
            type: "ai.publish",
            title: "Publisert artikkel X",
            consequenceText: "",
            executedAt: new Date().toISOString(),
            revertedAt: null,
            status: "ok",
            reversalToken: null,
            revertable: false,
            revertWindowRemainingMs: 0,
          },
          {
            id: "a2",
            type: "ai.quality_check",
            title: "Lav kvalitet på Y",
            consequenceText: "",
            executedAt: new Date().toISOString(),
            revertedAt: null,
            status: "ok",
            reversalToken: null,
            revertable: false,
            revertWindowRemainingMs: 0,
          },
        ]}
        upcoming={[]}
      />,
    );
    // Vi skal ha minst én scheduled-prikk (publish-event) og én risk-prikk (quality).
    expect(screen.getByTestId("pulse-dot-scheduled-0")).toHaveAttribute("data-flash", "true");
    expect(screen.getByTestId("pulse-dot-risk-1")).toBeInTheDocument();
  });

  it("teller hendelser per kategori i header", () => {
    render(
      <LivePulseBand
        aiActivity={[
          {
            id: "a1",
            type: "ai.publish",
            title: "Publisert",
            consequenceText: "",
            executedAt: new Date().toISOString(),
            revertedAt: null,
            status: "ok",
            reversalToken: null,
            revertable: false,
            revertWindowRemainingMs: 0,
          },
        ]}
        upcoming={[]}
      />,
    );
    expect(screen.getByTestId("pulse-count-scheduled")).toHaveTextContent("1");
    expect(screen.getByTestId("pulse-count-ai")).toHaveTextContent("0");
  });
});
