// Task #2965 — Sidebar-nav for Prosjekter-huben. Holdes lokal til
// prosjekter-mappen så vi ikke blåser opp `shared/_shell.tsx` med
// hub-spesifikk nav-logikk på dette stadiet.
// Task #2967 — utvidet med Innboks, Agenter, Møte-notater for PM-agent.
import { createElement } from "react";
import type { NavSection } from "../shared/_shell";

type ActiveMatch = { id?: string };

export function prosjekterNav(active?: ActiveMatch): NavSection[] {
  const isActive = (id: string) => active?.id === id;
  return [
    {
      label: "Mitt arbeid",
      items: [
        { id: "mine", label: "Mine oppgaver", icon: createElement("span", null, "☑"), active: isActive("mine") },
      ],
    },
    {
      label: "Prosjekter",
      items: [
        { id: "start", label: "Alle prosjekter", icon: createElement("span", null, "▤"), active: isActive("start") },
      ],
    },
    {
      label: "PM-agent",
      items: [
        { id: "innboks", label: "Innboks", icon: createElement("span", null, "✉"), active: isActive("innboks") },
        { id: "agenter", label: "Agenter", icon: createElement("span", null, "◆"), active: isActive("agenter") },
        { id: "mote-notater", label: "Møte-notater", icon: createElement("span", null, "✎"), active: isActive("mote-notater") },
      ],
    },
  ];
}
