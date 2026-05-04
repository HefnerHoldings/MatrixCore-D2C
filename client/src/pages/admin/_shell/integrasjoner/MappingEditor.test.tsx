// Task #1059 — Komponent-tester for `MappingEditor` (visuell editor for
// webhook-mappinger). Backend-laget for `/evaluate-path`, `/test` og
// CRUD på mappinger er allerede dekket av server-side integration-
// tester, men selve UI-flyten — at "Last preset"-velgeren faktisk
// laster JSON-en inn i textareaen og parser den (slik at klikk i
// JSON-treet og live-evaluator overhodet skrur seg på), at lagring av
// en ny mapping POST-er drafta vår, og at sletting kaller riktig
// endpoint — har til nå bare vært verifisert manuelt. Denne suiten
// dekker disse flytene direkte mot komponenten.
//
// Vi mocker `fetch` globalt slik at vi kan asserte både hvilke URL-er
// som kalles og hvilke bodies som sendes med — uten å laste hele
// admin-shell-en (som drar inn NerveShell og hele page-katalogen i et
// jsdom-miljø).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MappingEditor, SAMPLE_PAYLOADS } from "./MappingEditor";
import type { InboxItem, MappingHealthRow, WebhookMapping } from "./types";

// ----------------------------------------------------------------------
// Test-fixtures
// ----------------------------------------------------------------------
const CONNECTOR_ID = "conn-1";

const STORED_MAPPING: WebhookMapping = {
  id: "map-1",
  connectorId: CONNECTOR_ID,
  sourceEventType: "*",
  sourcePath: "$.data.email_id",
  targetEvent: "email.delivered.id",
  transform: "identity",
  isActive: true,
};

const HEALTH: MappingHealthRow[] = [
  {
    mappingId: STORED_MAPPING.id,
    evaluated: 10,
    hits: 9,
    hitRate: 0.9,
    failureExample: null,
  },
];

const INBOX: InboxItem[] = [];

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

interface FetchCall {
  url: string;
  method: string;
  body: string | null;
}

function makeFetchStub() {
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: (init?.method ?? "GET").toUpperCase(),
      body: typeof init?.body === "string" ? init.body : null,
    });

    // /evaluate-path — brukes av live-evaluatoren mens admin skriver.
    if (url.includes("/api/admin/connectors/mappings/evaluate-path")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, raw: "em_abc123", value: "em_abc123" }),
      } as unknown as Response;
    }

    // POST/DELETE /mappings — vi bryr oss bare om at riktig URL
    // og body ble sendt; selve responsen har ingen rolle i UI-en.
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    } as unknown as Response;
  });
  return { fetchMock, calls };
}

function renderEditor(overrides?: Partial<{ mappings: WebhookMapping[] }>) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <MappingEditor
        connectorId={CONNECTOR_ID}
        mappings={overrides?.mappings ?? [STORED_MAPPING]}
        health={HEALTH}
        totalInbox={10}
        inbox={INBOX}
      />
    </QueryClientProvider>,
  );
}

// ----------------------------------------------------------------------

describe("<MappingEditor /> — preset-laster, lagre, slett", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("starter med Resend-presetens JSON i textareaen (default)", () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderEditor();

    const textarea = screen.getByTestId(
      "textarea-test-payload",
    ) as HTMLTextAreaElement;
    expect(textarea.value).toBe(SAMPLE_PAYLOADS[0].value);
    // Default-payloaden er gyldig JSON, så ingen parse-feil skal vises.
    expect(
      screen.queryByTestId("text-payload-parse-error"),
    ).not.toBeInTheDocument();
  });

  it("å velge Shopify-preset bytter ut payload-textareaen og holder JSON gyldig", () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderEditor();

    const textarea = screen.getByTestId(
      "textarea-test-payload",
    ) as HTMLTextAreaElement;
    const select = screen.getByTestId(
      "select-sample-payload",
    ) as HTMLSelectElement;

    const shopify = SAMPLE_PAYLOADS.find((p) => p.label === "Shopify ordre");
    expect(shopify).toBeDefined();

    fireEvent.change(select, { target: { value: shopify!.value } });

    // Textareaen skal nå inneholde Shopify-presetens JSON ordrett.
    expect(textarea.value).toBe(shopify!.value);
    // Og parse-banneret må fortsatt være borte (preset er gyldig JSON).
    expect(
      screen.queryByTestId("text-payload-parse-error"),
    ).not.toBeInTheDocument();
  });

  it("viser parse-feil-banneret når admin limer inn ugyldig JSON", () => {
    const { fetchMock } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderEditor();

    const textarea = screen.getByTestId(
      "textarea-test-payload",
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "{ ikke gyldig" } });

    // Banneret er den eneste signaleringen til admin om at JSON-en
    // ikke kan parses — uten den blir live-verdien stående og
    // forvirre.
    expect(
      screen.getByTestId("text-payload-parse-error"),
    ).toBeInTheDocument();
  });

  it("POST-er ny mapping til /api/admin/connectors/{id}/mappings når 'Legg til' klikkes", async () => {
    const { fetchMock, calls } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderEditor();

    // Bygg et utkast: source-path og target-event må være satt for at
    // "Legg til"-knappen skal være aktiv.
    fireEvent.change(screen.getByTestId("input-mapping-source-path"), {
      target: { value: "$.data.email_id" },
    });
    fireEvent.change(screen.getByTestId("input-mapping-target"), {
      target: { value: "email.delivered.id" },
    });

    const addButton = screen.getByTestId(
      "button-add-mapping",
    ) as HTMLButtonElement;
    expect(addButton.disabled).toBe(false);

    await act(async () => {
      fireEvent.click(addButton);
    });

    // Vent på at POST-kallet har gått igjennom mutate-løypen.
    await waitFor(() => {
      const postCall = calls.find(
        (c) =>
          c.method === "POST" &&
          c.url === `/api/admin/connectors/${CONNECTOR_ID}/mappings`,
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(postCall!.body!);
      expect(body).toMatchObject({
        sourceEventType: "*",
        sourcePath: "$.data.email_id",
        targetEvent: "email.delivered.id",
        transform: "identity",
        isActive: true,
      });
    });
  });

  it("DELETE-er mapping på riktig endpoint når Slett klikkes", async () => {
    const { fetchMock, calls } = makeFetchStub();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    renderEditor();

    const deleteBtn = screen.getByTestId(
      `button-delete-mapping-${STORED_MAPPING.id}`,
    );
    await act(async () => {
      fireEvent.click(deleteBtn);
    });

    await waitFor(() => {
      const del = calls.find(
        (c) =>
          c.method === "DELETE" &&
          c.url === `/api/admin/connectors/mappings/${STORED_MAPPING.id}`,
      );
      expect(del).toBeDefined();
    });
  });
});
