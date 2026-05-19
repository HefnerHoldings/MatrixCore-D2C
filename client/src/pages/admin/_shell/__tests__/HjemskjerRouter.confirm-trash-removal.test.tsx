// Task #1654 — Tester bekreftelses-flyten for fjerning av widgets via
// søppelkasse-dra (Task #1648). Dekker:
//   1) Når preferansen er på (default) skal et drag-end-event mot
//      søppelkasse-sonen åpne `dialog-confirm-trash-removal` i stedet for
//      å fjerne widgeten umiddelbart.
//   2) Enter i dialogen bekrefter (kjører `removeWidget` slik at tile-en
//      forsvinner fra grid-en), og Esc avbryter (dialog lukkes, tile
//      bevares).
//   3) Bryteren i HjemskjermOppsett toggler localStorage og påvirker en
//      samtidig montert HjemskjermRouter umiddelbart — slått av betyr at
//      drag-end-event mot trash bypasser dialogen og fjerner direkte.
//
// dnd-kit's pointer-/touch-/keyboard-sensorer fungerer ikke meningsfullt i
// jsdom. Vi mocker derfor `@dnd-kit/*` slik at `DndContext` eksponerer sine
// callbacks (onDragStart/Over/End) via en modul-lokal ref. Testen kan da
// kalle `onDragEnd` direkte med en syntetisk DragEndEvent som matcher det
// dnd-kit ville sendt ved et trash-drop. All annen oppførsel
// (state, dialog, modal-tastatur-håndtering) er ekte React-kode.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import {
  HOME_CONFIRM_TRASH_REMOVAL_KEY,
  readHomeConfirmTrashRemoval,
} from "../shared/homeRemovePref";

type DndProps = {
  onDragStart?: (e: any) => void;
  onDragOver?: (e: any) => void;
  onDragEnd?: (e: any) => void;
  onDragCancel?: (e: any) => void;
};
const dndCtx: { props: DndProps | null } = { props: null };

vi.mock("@dnd-kit/core", () => ({
  DndContext: ({ children, ...props }: any) => {
    dndCtx.props = props;
    return children;
  },
  DragOverlay: () => null,
  closestCenter: () => null,
  KeyboardSensor: class {},
  PointerSensor: class {},
  TouchSensor: class {},
  defaultDropAnimationSideEffects: () => () => {},
  useDroppable: () => ({ setNodeRef: () => {}, isOver: false }),
  useSensor: () => null,
  useSensors: () => [],
}));

vi.mock("@dnd-kit/sortable", () => ({
  SortableContext: ({ children }: any) => children,
  arrayMove: <T,>(arr: T[], from: number, to: number) => {
    const next = [...arr];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
  },
  rectSortingStrategy: () => null,
  sortableKeyboardCoordinates: () => null,
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: () => {},
    transform: null,
    transition: undefined,
    isDragging: false,
  }),
}));

vi.mock("@dnd-kit/utilities", () => ({
  CSS: { Transform: { toString: () => "" } },
}));

vi.mock("@/hooks/useAdminMe", () => ({
  useAdminMe: () => ({
    user: {
      id: "u1",
      name: "Test Admin",
      email: "admin@royaltan.test",
      initials: "TA",
      role: "admin",
      roleLabel: "Admin",
      frontId: null,
    },
  }),
}));

vi.mock("@/hooks/useAdminApi", () => ({
  fetchJson: vi.fn(async () => ({ widgets: [], hidden: [], isDefault: true })),
  formatNok: () => "0",
  formatRelative: () => "",
  useActivityStream: () => ({ data: [], isLoading: false }),
  useChannelSplit: () => ({ data: { channels: [] }, isLoading: false }),
  useContentStats: () => ({ data: undefined }),
  useIntegrationsStats: () => ({ data: undefined }),
  useInventoryAlerts: () => ({ data: { alerts: [] } }),
  useMarketingStats: () => ({ data: undefined }),
  useOrderStats: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("../nettbutikk/EcomKommandoSentral", () => ({
  SmartInboxSection: () => null,
}));

vi.mock("../shared/_shell", () => ({
  ACCENTS: { cyan: { fg: "", bg: "", border: "" } },
  Card: ({ title, children, action }: any) =>
    createElement("div", { "data-testid": `card-${title ?? "untitled"}` }, action, children),
  StatusPill: ({ children }: any) => createElement("span", null, children),
  NerveShell: ({ children, headerActions }: any) =>
    createElement("div", null, headerActions, children),
  matrixcoreNav: () => [],
  useNerveHubSelect: () => null,
  useNerveNavSelect: () => null,
}));

vi.mock("@shared/permissions", () => ({
  ROLE_LABELS: {
    superadmin: "Superadmin",
    admin: "Admin",
    marketer: "Marketer",
    editor: "Editor",
    viewer: "Viewer",
  },
}));

import HjemskjermRouter from "../matrixcore/HjemskjermRouter";
import HjemskjermOppsett from "../matrixcore/HjemskjermOppsett";

const TRASH_DROPPABLE_ID = "__trash__";

function makeQueryClient() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  // Pre-seed layout slik at HjemskjermRouter rendrer ferdig med widgets,
  // ikke "henter…"-loading-state. Vi velger admin-rollen og en kjent layout
  // med flere widgets så vi kan verifisere at akkurat én blir fjernet.
  qc.setQueryData(["/api/admin/home/layout/admin"], {
    role: "admin",
    frontId: null,
    widgets: ["kpi-omsetning", "kpi-ordre", "kpi-konvertering"],
    hidden: [],
    isDefault: false,
    updatedAt: null,
    source: "personal",
    hasPersonal: true,
    hasRoleDefault: false,
  });
  return qc;
}

function renderRouter() {
  const qc = makeQueryClient();
  return render(
    createElement(
      QueryClientProvider,
      { client: qc } as any,
      createElement(HjemskjermRouter),
    ),
  );
}

function renderBoth() {
  const qc = makeQueryClient();
  // HjemskjermOppsett henter også layout — pre-seed sin egen query-key for
  // ro i spørringen.
  qc.setQueryData(["/api/admin/home/layout/admin"], {
    role: "admin",
    frontId: null,
    widgets: ["kpi-omsetning", "kpi-ordre", "kpi-konvertering"],
    hidden: [],
    isDefault: false,
    updatedAt: null,
    source: "personal",
    hasPersonal: true,
    hasRoleDefault: false,
  });
  return render(
    createElement(
      QueryClientProvider,
      { client: qc } as any,
      createElement(
        "div",
        null,
        createElement(HjemskjermOppsett),
        createElement(HjemskjermRouter),
      ),
    ),
  );
}

function enterEditMode() {
  const btn = screen.getAllByTestId("btn-edit-enter")[0];
  act(() => {
    fireEvent.click(btn);
  });
}

function fireDropOnTrash(widgetKey: string) {
  if (!dndCtx.props?.onDragEnd) {
    throw new Error("DndContext.onDragEnd har ikke blitt registrert");
  }
  act(() => {
    dndCtx.props!.onDragStart?.({ active: { id: widgetKey } });
    dndCtx.props!.onDragEnd?.({
      active: { id: widgetKey },
      over: { id: TRASH_DROPPABLE_ID },
    });
  });
}

beforeEach(() => {
  dndCtx.props = null;
  try {
    window.localStorage.removeItem(HOME_CONFIRM_TRASH_REMOVAL_KEY);
  } catch {
    /* jsdom */
  }
});

afterEach(() => {
  cleanup();
});

describe("HjemskjermRouter — bekreftelses-flyt for fjerning via søppelkasse-dra (Task #1654)", () => {
  it("åpner dialog-confirm-trash-removal når preferansen er på (default)", () => {
    expect(readHomeConfirmTrashRemoval()).toBe(true);
    renderRouter();
    enterEditMode();
    expect(screen.queryByTestId("dialog-confirm-trash-removal")).toBeNull();

    fireDropOnTrash("kpi-omsetning");

    const dialog = screen.getByTestId("dialog-confirm-trash-removal");
    expect(dialog).toBeInTheDocument();
    // Tittelen viser widget-label-en, ikke nøkkelen.
    expect(screen.getByTestId("text-confirm-trash-title")).toHaveTextContent(
      /Omsetning i dag/,
    );
    // Widgeten skal fortsatt være i grid-en — bekreftelse mangler.
    expect(screen.getByTestId("widget-kpi-omsetning")).toBeInTheDocument();
  });

  it("Enter bekrefter fjerning, Esc avbryter", () => {
    renderRouter();
    enterEditMode();

    // --- Esc-banen først: dialog lukkes, widget bevares.
    fireDropOnTrash("kpi-ordre");
    expect(screen.getByTestId("dialog-confirm-trash-removal")).toBeInTheDocument();
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByTestId("dialog-confirm-trash-removal")).toBeNull();
    expect(screen.getByTestId("widget-kpi-ordre")).toBeInTheDocument();

    // --- Enter-banen: removeWidget kjøres, tile forsvinner fra grid-en.
    fireDropOnTrash("kpi-omsetning");
    const dialog = screen.getByTestId("dialog-confirm-trash-removal");
    act(() => {
      // Enter håndteres av dialogens onKeyDown.
      fireEvent.keyDown(dialog, { key: "Enter" });
    });
    expect(screen.queryByTestId("dialog-confirm-trash-removal")).toBeNull();
    expect(screen.queryByTestId("widget-kpi-omsetning")).toBeNull();
    // De andre widgetsene er fortsatt der.
    expect(screen.getByTestId("widget-kpi-ordre")).toBeInTheDocument();
    expect(screen.getByTestId("widget-kpi-konvertering")).toBeInTheDocument();
  });

  it("preferanse-bryteren toggler localStorage og påvirker samtidig montert Router umiddelbart", () => {
    renderBoth();
    // Edit-modus i Router-en (det kan finnes to btn-edit-enter pga.
    // mock-NerveShell — den første tilhører Router-en, andre er null).
    enterEditMode();

    const checkbox = screen.getByTestId(
      "checkbox-confirm-trash-removal",
    ) as HTMLInputElement;
    // Default-state: bekreftelse på.
    expect(checkbox.checked).toBe(true);
    expect(readHomeConfirmTrashRemoval()).toBe(true);

    // Slå av bryteren.
    act(() => {
      fireEvent.click(checkbox);
    });
    expect(checkbox.checked).toBe(false);
    expect(window.localStorage.getItem(HOME_CONFIRM_TRASH_REMOVAL_KEY)).toBe(
      "false",
    );
    expect(readHomeConfirmTrashRemoval()).toBe(false);

    // Drag-end mot trash skal nå fjerne widgeten umiddelbart, uten dialog.
    fireDropOnTrash("kpi-konvertering");
    expect(screen.queryByTestId("dialog-confirm-trash-removal")).toBeNull();
    expect(screen.queryByTestId("widget-kpi-konvertering")).toBeNull();

    // Slå på igjen — Router skal raskt reflektere ny verdi via custom-event.
    act(() => {
      fireEvent.click(checkbox);
    });
    expect(checkbox.checked).toBe(true);
    expect(readHomeConfirmTrashRemoval()).toBe(true);

    fireDropOnTrash("kpi-omsetning");
    expect(screen.getByTestId("dialog-confirm-trash-removal")).toBeInTheDocument();
    // Widgeten skal fortsatt være i grid-en før brukeren bekrefter.
    expect(screen.getByTestId("widget-kpi-omsetning")).toBeInTheDocument();
  });
});
