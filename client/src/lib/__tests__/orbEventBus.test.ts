// Task #2181 — Tester for orb-event-bussen.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrbEventBus } from "../orbEventBus";

describe("OrbEventBus", () => {
  let now = 0;
  let bus: OrbEventBus;

  beforeEach(() => {
    now = 1_000_000;
    bus = new OrbEventBus({ ratePerSecond: 6, dedupWindowMs: 16, now: () => now });
  });

  it("emitter event til både wildcard- og typed-listeners", () => {
    const all = vi.fn();
    const typed = vi.fn();
    bus.subscribe(all);
    bus.subscribe("order.created", typed);

    bus.emit({ type: "order.created", source: "test" });

    expect(all).toHaveBeenCalledTimes(1);
    expect(typed).toHaveBeenCalledTimes(1);
    expect(all.mock.calls[0][0].type).toBe("order.created");
    expect(all.mock.calls[0][0].severity).toBe(1);
    expect(all.mock.calls[0][0].color).toMatch(/^#/);
  });

  it("rate-limiter til 6 events per sekund", () => {
    const seen = vi.fn();
    bus.subscribe(seen);

    for (let i = 0; i < 10; i++) {
      bus.emit({ type: "job.started", dedupKey: `j${i}` });
    }
    expect(seen).toHaveBeenCalledTimes(6);
    expect(bus.getStats().droppedRate).toBe(4);

    // Flytt tiden forbi vinduet — nye events skal slippe gjennom.
    now += 1100;
    bus.emit({ type: "job.started", dedupKey: "later" });
    expect(seen).toHaveBeenCalledTimes(7);
  });

  it("dropper duplikater innen dedup-vinduet", () => {
    const seen = vi.fn();
    bus.subscribe(seen);

    bus.emit({ type: "fraud.flagged", dedupKey: "x" });
    bus.emit({ type: "fraud.flagged", dedupKey: "x" });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(bus.getStats().droppedDedup).toBe(1);

    // Etter dedup-vinduet skal samme nøkkel slippe gjennom.
    now += 20;
    bus.emit({ type: "fraud.flagged", dedupKey: "x" });
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("unsubscribe stopper varsler", () => {
    const seen = vi.fn();
    const off = bus.subscribe(seen);
    off();
    bus.emit({ type: "job.started" });
    expect(seen).not.toHaveBeenCalled();
  });
});
