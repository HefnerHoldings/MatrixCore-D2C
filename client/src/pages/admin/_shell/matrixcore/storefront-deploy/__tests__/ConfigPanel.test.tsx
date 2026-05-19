// Task #2268 — Render-test for ConfigPanel.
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

import { ConfigPanel } from "../ConfigPanel";
import { makeDeployData } from "./fixtures";

afterEach(() => cleanup());

describe("ConfigPanel", () => {
  it("viser lagret konfig", () => {
    render(
      <ConfigPanel
        data={makeDeployData({
          config: {
            ...makeDeployData().config,
            adminBaseUrl: "https://admin.example.no",
            frontSlug: "royal-tan",
          },
        })}
        testResult={null}
        testPending={false}
        savePending={false}
        onTest={() => {}}
        onSave={() => {}}
        onResetTestResult={() => {}}
      />,
    );
    expect(screen.getByTestId("text-saved-admin-base-url")).toHaveTextContent(
      "https://admin.example.no",
    );
    expect(screen.getByTestId("text-saved-front-slug")).toHaveTextContent("royal-tan");
  });

  it("kaller onSave når brukeren endrer URL og lagrer", () => {
    const onSave = vi.fn();
    render(
      <ConfigPanel
        data={makeDeployData()}
        testResult={null}
        testPending={false}
        savePending={false}
        onTest={() => {}}
        onSave={onSave}
        onResetTestResult={() => {}}
      />,
    );
    fireEvent.change(screen.getByTestId("input-admin-base-url"), {
      target: { value: "https://ny-admin.example.no" },
    });
    fireEvent.click(screen.getByTestId("button-save-config"));
    expect(onSave).toHaveBeenCalledWith({
      adminBaseUrl: "https://ny-admin.example.no",
      frontSlug: "royal-tan",
      distDir: "",
    });
  });

  it("kaller onTest når brukeren tester forbindelse", () => {
    const onTest = vi.fn();
    render(
      <ConfigPanel
        data={makeDeployData({
          config: { ...makeDeployData().config, adminBaseUrl: "https://admin.example.no" },
        })}
        testResult={null}
        testPending={false}
        savePending={false}
        onTest={onTest}
        onSave={() => {}}
        onResetTestResult={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId("button-test-connection"));
    expect(onTest).toHaveBeenCalledWith({
      adminBaseUrl: "https://admin.example.no",
      frontSlug: "royal-tan",
    });
  });
});
