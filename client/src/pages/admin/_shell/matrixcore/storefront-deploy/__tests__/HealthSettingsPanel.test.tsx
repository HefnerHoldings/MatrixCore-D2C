// Task #2268 — Render-test for HealthSettingsPanel.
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

import { HealthSettingsPanel } from "../HealthSettingsPanel";
import { makeDeployData } from "./fixtures";

afterEach(() => cleanup());

describe("HealthSettingsPanel", () => {
  it("rendrer block-health og default-verdier i input-felt", () => {
    render(
      <HealthSettingsPanel
        data={makeDeployData()}
        onSave={() => {}}
        savePending={false}
        onRunNow={() => {}}
        runNowPending={false}
      />,
    );
    expect(screen.getByTestId("block-health")).toBeInTheDocument();
    expect(screen.getByTestId("input-health-interval")).toHaveValue(5);
    expect(screen.getByTestId("input-health-threshold")).toHaveValue(3);
  });

  it("kaller onSave med nye verdier etter endring", () => {
    const onSave = vi.fn();
    render(
      <HealthSettingsPanel
        data={makeDeployData()}
        onSave={onSave}
        savePending={false}
        onRunNow={() => {}}
        runNowPending={false}
      />,
    );
    const interval = screen.getByTestId("input-health-interval");
    fireEvent.change(interval, { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("button-save-health"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ intervalMinutes: 10, failureThreshold: 3, enabled: true }),
    );
  });

  it("kaller onRunNow når 'Sjekk nå' klikkes", () => {
    const onRunNow = vi.fn();
    render(
      <HealthSettingsPanel
        data={makeDeployData()}
        onSave={() => {}}
        savePending={false}
        onRunNow={onRunNow}
        runNowPending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("button-health-run-now"));
    expect(onRunNow).toHaveBeenCalledTimes(1);
  });
});
