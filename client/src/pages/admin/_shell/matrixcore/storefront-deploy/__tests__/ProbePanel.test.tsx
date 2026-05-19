// Task #2268 — Render-test for ProbePanel.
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

import { ProbePanel } from "../ProbePanel";
import { makeDeployData } from "./fixtures";

afterEach(() => cleanup());

describe("ProbePanel", () => {
  it("viser noenv-fallback når STOREFRONT_PUBLIC_URL mangler", () => {
    render(
      <ProbePanel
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
        refetch={() => {}}
        isFetching={false}
      />,
    );
    expect(screen.getByTestId("text-live-noenv")).toBeInTheDocument();
  });

  it("viser live status og felter når storefront svarer", () => {
    render(
      <ProbePanel
        data={makeDeployData({
          config: {
            ...makeDeployData().config,
            adminBaseUrl: "https://admin.example.no",
          },
          live: {
            ok: true,
            url: "https://royal-tan.no/config.json",
            config: { baseUrl: "https://admin.example.no", frontSlug: "royal-tan" },
            health: { status: "ok" },
            error: null,
          },
        })}
        refetch={() => {}}
        isFetching={false}
      />,
    );
    expect(screen.getByTestId("text-live-storefront-url")).toHaveTextContent(
      "https://royal-tan.no/config.json",
    );
    expect(screen.getByTestId("text-live-admin-base-url")).toHaveTextContent(
      "https://admin.example.no",
    );
  });

  it("kaller refetch når oppdater-knapp klikkes", () => {
    const refetch = vi.fn();
    render(<ProbePanel data={makeDeployData()} refetch={refetch} isFetching={false} />);
    fireEvent.click(screen.getByTestId("button-refresh-live"));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
