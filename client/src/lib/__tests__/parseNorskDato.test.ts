// Task #2965 — Unit-test for norsk dato-parser brukt i quick-add.
import { describe, it, expect } from "vitest";
import { parseNorskDato } from "../parseNorskDato";

describe("parseNorskDato", () => {
  const now = new Date("2026-05-20T10:00:00"); // Onsdag

  it("returnerer tom dueAt for ren tekst", () => {
    const r = parseNorskDato("Skrive notat", now);
    expect(r.title).toBe("Skrive notat");
    expect(r.dueAt).toBeNull();
  });

  it("parser «i morgen kl 9»", () => {
    const r = parseNorskDato("Ringe Anders i morgen kl 9", now);
    expect(r.title).toBe("Ringe Anders");
    expect(r.dueAt).not.toBeNull();
    expect(r.dueAt!.getDate()).toBe(21);
    expect(r.dueAt!.getHours()).toBe(9);
    expect(r.dueAt!.getMinutes()).toBe(0);
  });

  it("parser «fredag 14:30»", () => {
    const r = parseNorskDato("Levere rapport fredag 14:30", now);
    expect(r.title).toBe("Levere rapport");
    expect(r.dueAt).not.toBeNull();
    expect(r.dueAt!.getDay()).toBe(5);
    expect(r.dueAt!.getHours()).toBe(14);
    expect(r.dueAt!.getMinutes()).toBe(30);
  });

  it("parser «i dag» til kl 17:00", () => {
    const r = parseNorskDato("Lese epost i dag", now);
    expect(r.title).toBe("Lese epost");
    expect(r.dueAt!.getDate()).toBe(20);
    expect(r.dueAt!.getHours()).toBe(17);
  });

  it("parser «overmorgen»", () => {
    const r = parseNorskDato("Møte i overmorgen", now);
    expect(r.title).toBe("Møte");
    expect(r.dueAt!.getDate()).toBe(22);
  });

  it("rullerer tid som allerede har passert til neste dag", () => {
    const r = parseNorskDato("Trene kl 8", now);
    expect(r.dueAt!.getDate()).toBe(21);
    expect(r.dueAt!.getHours()).toBe(8);
  });
});
