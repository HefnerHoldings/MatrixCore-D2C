// Task #1516 — Tester for scroll-baserte målgruppe-forslag i KampanjeWizard.
//
// Verifiserer at kampanjeveiviseren:
//   1) Viser de tre seedede scroll-segmentene som forhåndsvalgte forslag
//      ("Engasjerte produktlesere", "Dyptlesende interesserte", "Glansere")
//      med riktig inkluder/ekskluder-rolle og kanoniske segmentKeys.
//   2) Lar markedsføreren av-/på-velge segmenter, og oppdaterer payload-
//      oppsummeringen som senere routes til Meta + Google sync.
//   3) Lenker til scroll-engasjement-doks med en absolutt sti
//      (/docs/architecture/...), ikke en relativ sti som ville feilet i
//      nestede admin-ruter.
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { KampanjeWizardOverlay } from "../marked/KampanjeWizard";

afterEach(() => cleanup());

describe("KampanjeWizard — scroll-baserte målgruppe-forslag", () => {
  it("viser de tre seedede scroll-segmentene som forhåndsvalgte forslag", () => {
    render(<KampanjeWizardOverlay onClose={() => {}} />);
    const seksjon = screen.getByTestId("seksjon-malgruppe-forslag");
    expect(seksjon).toBeInTheDocument();

    const engasjerte = screen.getByTestId("forslag-engasjerte-produktlesere");
    expect(engasjerte.getAttribute("data-segment-key")).toBe(
      "scroll_engaged_product_readers_50",
    );
    expect(engasjerte.getAttribute("data-rolle")).toBe("inkluder");
    expect(engasjerte.getAttribute("data-valgt")).toBe("true");

    const dypt = screen.getByTestId("forslag-dyptlesende-interesserte");
    expect(dypt.getAttribute("data-segment-key")).toBe("scroll_deep_readers_90");
    expect(dypt.getAttribute("data-rolle")).toBe("inkluder");

    const glansere = screen.getByTestId("forslag-glansere");
    expect(glansere.getAttribute("data-segment-key")).toBe(
      "scroll_skimmers_under_25",
    );
    expect(glansere.getAttribute("data-rolle")).toBe("ekskluder");
  });

  it("oppdaterer kampanjens målgruppe-payload når brukeren av-velger et segment", () => {
    render(<KampanjeWizardOverlay onClose={() => {}} />);
    const oppsummering = screen.getByTestId("oppsummering-malgruppe");
    expect(oppsummering.getAttribute("data-inkluder")).toBe(
      "scroll_engaged_product_readers_50,scroll_deep_readers_90",
    );
    expect(oppsummering.getAttribute("data-ekskluder")).toBe(
      "scroll_skimmers_under_25",
    );

    fireEvent.click(screen.getByTestId("checkbox-glansere"));
    expect(
      screen.getByTestId("oppsummering-malgruppe").getAttribute("data-ekskluder"),
    ).toBe("");

    fireEvent.click(screen.getByTestId("checkbox-glansere"));
    expect(
      screen.getByTestId("oppsummering-malgruppe").getAttribute("data-ekskluder"),
    ).toBe("scroll_skimmers_under_25");
  });

  it("lenker til scroll-engasjement-doks med absolutt sti", () => {
    render(<KampanjeWizardOverlay onClose={() => {}} />);
    const lenke = screen.getByTestId("lenke-scroll-doks") as HTMLAnchorElement;
    expect(lenke.getAttribute("href")).toBe(
      "/docs/architecture/scroll-engagement-signal.md",
    );
  });
});
