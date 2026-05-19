// Task #2268 — Render-test for RestartBanner.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

vi.mock("../../../shared/_shell", () => ({
  Card: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  StatusPill: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));

import { RestartBanner } from "../RestartBanner";
import { makeDeployData } from "./fixtures";

afterEach(() => cleanup());

function renderWithRouter(ui: ReactNode) {
  const { hook } = memoryLocation({ path: "/admin/matrixcore/storefront-deploy" });
  return render(<Router hook={hook}>{ui}</Router>);
}

describe("RestartBanner", () => {
  it("rendrer ingen bannere når restart ikke trengs og env er satt", () => {
    renderWithRouter(
      <RestartBanner
        data={makeDeployData()}
        restartResult={null}
        restartPending={false}
        probePending={false}
        onRestart={() => {}}
        onOpenConfirm={() => {}}
        onProbe={() => {}}
      />,
    );
    expect(screen.queryByTestId("banner-restart-pending")).toBeNull();
    expect(screen.queryByTestId("banner-env-missing")).toBeNull();
  });

  it("viser restart-pending-banner og kaller onRestart når man klikker", () => {
    const onRestart = vi.fn();
    renderWithRouter(
      <RestartBanner
        data={makeDeployData({
          config: { ...makeDeployData().config, restartPending: true },
        })}
        restartResult={null}
        restartPending={false}
        probePending={false}
        onRestart={onRestart}
        onOpenConfirm={() => {}}
        onProbe={() => {}}
      />,
    );
    expect(screen.getByTestId("banner-restart-pending")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-restart-now"));
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it("viser env-missing-banner når STOREFRONT_PUBLIC_URL mangler", () => {
    renderWithRouter(
      <RestartBanner
        data={makeDeployData({
          env: {
            STOREFRONT_PUBLIC_URL: null,
            STOREFRONT_ADMIN_BASE_URL: null,
            STOREFRONT_FRONT_SLUG: null,
            STOREFRONT_BOOTSTRAP_ADMIN_URL: null,
            STOREFRONT_HEALTH_INTERVAL_MIN: null,
            STOREFRONT_HEALTH_FAILURE_THRESHOLD: null,
            STOREFRONT_HEALTH_ENABLED: null,
          },
        })}
        restartResult={null}
        restartPending={false}
        probePending={false}
        onRestart={() => {}}
        onOpenConfirm={() => {}}
        onProbe={() => {}}
      />,
    );
    expect(screen.getByTestId("banner-env-missing")).toBeInTheDocument();
  });
});
