import { useSearch } from "wouter";
import {
  matrixcoreNav,
  nettbutikkNav,
  innholdNav,
  markedNav,
  koblingerNav,
} from "./_shell";

export type HubName = "matrixcore" | "nettbutikk" | "innhold" | "marked" | "koblinger";

const VALID: HubName[] = ["matrixcore", "nettbutikk", "innhold", "marked", "koblinger"];

function isHub(v: string | null | undefined): v is HubName {
  return !!v && (VALID as string[]).includes(v);
}

export function useHubFromQuery(): HubName | null {
  const search = useSearch();
  const v = new URLSearchParams(search).get("hub");
  return isHub(v) ? v : null;
}

type NavHelper = (id: string) => ReturnType<typeof matrixcoreNav>;

const NAV_BY_HUB: Record<HubName, NavHelper> = {
  matrixcore: matrixcoreNav,
  nettbutikk: nettbutikkNav,
  innhold: innholdNav,
  marked: markedNav,
  koblinger: koblingerNav,
};

export function navForHub(hub: HubName, activeId: string) {
  return NAV_BY_HUB[hub](activeId);
}
