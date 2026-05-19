// Task #2268 — Render-test for EscalationPanel.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("../../../shared/_shell", () => ({
  Card: ({
    title,
    subtitle,
    action,
    children,
  }: {
    title?: ReactNode;
    subtitle?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
  }) => (
    <section>
      {title}
      {subtitle}
      {action}
      {children}
    </section>
  ),
  StatusPill: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));

import { EscalationPanel } from "../EscalationPanel";

afterEach(() => cleanup());

describe("EscalationPanel", () => {
  it("viser tom-tilstand når ingen mottakere er konfigurert", () => {
    render(
      <EscalationPanel
        contacts={[]}
        onSave={() => {}}
        savePending={false}
        verifiedDomains={new Set()}
      />,
    );
    expect(screen.getByTestId("text-no-escalation-contacts")).toBeInTheDocument();
  });

  it("rendrer rader for eksisterende mottakere", () => {
    render(
      <EscalationPanel
        contacts={[
          { id: "c1", name: "Drift", email: "drift@royal-tan.no", phone: "" },
        ]}
        onSave={() => {}}
        savePending={false}
        verifiedDomains={new Set(["royal-tan.no"])}
      />,
    );
    expect(screen.getByTestId("row-escalation-contact-c1")).toBeInTheDocument();
    expect(screen.getByTestId("ok-domain-c1")).toBeInTheDocument();
  });

  it("varsler når domene ikke er verifisert", () => {
    render(
      <EscalationPanel
        contacts={[{ id: "c2", name: "", email: "ops@example.com", phone: "" }]}
        onSave={() => {}}
        savePending={false}
        verifiedDomains={new Set(["royal-tan.no"])}
      />,
    );
    expect(screen.getByTestId("warn-domain-c2")).toBeInTheDocument();
  });

  it("legger til ny mottaker når 'Legg til'-knappen klikkes", () => {
    render(
      <EscalationPanel
        contacts={[]}
        onSave={() => {}}
        savePending={false}
        verifiedDomains={new Set()}
      />,
    );
    fireEvent.click(screen.getByTestId("button-add-escalation-contact"));
    expect(screen.getByTestId("list-escalation-contacts")).toBeInTheDocument();
  });
});
