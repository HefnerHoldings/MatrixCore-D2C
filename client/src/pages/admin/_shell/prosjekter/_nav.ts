// Task #2965 — Sidebar-nav for Prosjekter-huben. Holdes lokal til
// prosjekter-mappen så vi ikke blåser opp `shared/_shell.tsx` med
// hub-spesifikk nav-logikk på dette stadiet. Når påfølgende tasks
// legger til kanban/matrix/gantt-flatene vil denne vokse.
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
  ];
}
