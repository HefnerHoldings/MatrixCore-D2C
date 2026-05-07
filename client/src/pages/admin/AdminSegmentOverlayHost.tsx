import { useCallback, useMemo } from "react";
import { useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import {
  MalgruppeSegmentDetaljDrawerOverlay,
  type MalgruppeSegmentRecord,
} from "@admin-nerve/MalgruppeSegmentDetaljDrawer";

const SEGMENTER: MalgruppeSegmentRecord[] = [
  { id: "0", navn: t("adminSegmentOverlayHost:vIPKunder"), regel: t("adminSegmentOverlayHost:kjoept5GangerOgOrdresum"), antall: 412, plattformer: ["M", "G", "K"], sist: "for 8 min" },
  { id: "1", navn: t("adminSegmentOverlayHost:repeatKjoepere"), regel: t("adminSegmentOverlayHost:kjoeptMellom2Og5"), antall: 1840, plattformer: ["M", "G", "K"], sist: "for 12 min" },
  { id: "2", navn: t("adminSegmentOverlayHost:vinnTilbake60d"), regel: "ingen ordre siste 60 dager", antall: 4220, plattformer: ["M", "K"], sist: "for 22 min" },
  { id: "3", navn: t("adminSegmentOverlayHost:bronzeGlowKjoepere"), regel: t("adminSegmentOverlayHost:kjoeptBronzeGlowDropsSiste"), antall: 1268, plattformer: ["M", "G"], sist: "for 14 min" },
];

function resolveSegment(id: string): MalgruppeSegmentRecord | null {
  const idx = parseInt(id, 10);
  if (isNaN(idx) || idx < 0 || idx >= SEGMENTER.length) return null;
  return SEGMENTER[idx];
}

/**
 * Hub-lokal segment-drawer som mountes på admin-shell-nivå. Lytter til
 * `?segment=`-parameteren og åpner Målgruppe-segment-drawer over hvilken
 * som helst nettbutikk-side. Brukes når brukeren klikker «Segmenter» i
 * nettbutikk-hubens sidebar. Bruker wouter sin useSearch slik at overlay
 * reagerer både ved popstate (back/forward) OG ved programmatisk
 * setLocation/pushState — ingen monkey-patching av history globals.
 */
export default function AdminSegmentOverlayHost() {
  const search = useSearch();
  const segmentId = useMemo<string | null>(
    () => new URLSearchParams(search).get("segment"),
    [search],
  );

  const close = useCallback(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("segment")) return;
    const state = window.history.state as { __overlayOwned?: string } | null;
    if (state && state.__overlayOwned === "segment") {
      window.history.back();
    } else {
      url.searchParams.delete("segment");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }, []);

  if (!segmentId) return null;
  const record = resolveSegment(segmentId);
  if (!record) return null;
  return <MalgruppeSegmentDetaljDrawerOverlay record={record} onClose={close} />;
}
