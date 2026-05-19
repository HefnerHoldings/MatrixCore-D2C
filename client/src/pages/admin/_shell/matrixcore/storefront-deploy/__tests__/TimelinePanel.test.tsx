// Task #2268 — Render-test + rollback-test for TimelinePanel.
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

import { TimelinePanel } from "../TimelinePanel";
import type { AuditEvent } from "../types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const updateEvent: AuditEvent = {
  id: "ev-1",
  action: "storefront_deploy.update",
  adminUser: "admin",
  details: { adminBaseUrl: "https://gammel.example.no", frontSlug: "royal-tan" },
  createdAt: "2026-05-14T10:00:00.000Z",
};

const restartEvent: AuditEvent = {
  id: "ev-2",
  action: "storefront_deploy.restart_confirmed",
  adminUser: "admin",
  details: null,
  createdAt: "2026-05-14T11:00:00.000Z",
};

describe("TimelinePanel", () => {
  it("viser tom-tekst når ingen hendelser finnes", () => {
    render(
      <TimelinePanel
        events={[]}
        restartEvents={[]}
        onRollback={() => {}}
        rollbackPending={false}
      />,
    );
    expect(screen.getByTestId("text-no-timeline-events")).toBeInTheDocument();
  });

  it("rendrer rader for både config- og restart-hendelser", () => {
    render(
      <TimelinePanel
        events={[updateEvent]}
        restartEvents={[restartEvent]}
        onRollback={() => {}}
        rollbackPending={false}
      />,
    );
    expect(screen.getByTestId(`row-timeline-${updateEvent.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`row-timeline-${restartEvent.id}`)).toBeInTheDocument();
  });

  it("kaller onRollback med eventId når brukeren bekrefter rull tilbake", () => {
    const onRollback = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <TimelinePanel
        events={[updateEvent]}
        restartEvents={[]}
        onRollback={onRollback}
        rollbackPending={false}
      />,
    );
    fireEvent.click(screen.getByTestId(`button-rollback-${updateEvent.id}`));
    expect(onRollback).toHaveBeenCalledWith(updateEvent.id);
  });

  it("filtrerer på restart-chip", () => {
    render(
      <TimelinePanel
        events={[updateEvent]}
        restartEvents={[restartEvent]}
        onRollback={() => {}}
        rollbackPending={false}
      />,
    );
    fireEvent.click(screen.getByTestId("chip-filter-restart"));
    expect(screen.queryByTestId(`row-timeline-${updateEvent.id}`)).toBeNull();
    expect(screen.getByTestId(`row-timeline-${restartEvent.id}`)).toBeInTheDocument();
  });
});
