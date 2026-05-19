// Task #2406 — Regresjonstest for at d3-sankey-baserte flytdiagrammet ikke
// krasjer på store datasett. Tidligere brukte vi en hjemmesnekret SVG-layout
// som ble klemt flat for 50+ noder; etter byttet til d3-sankey vil vi sikre at
// rendering håndterer både små datasett, store datasett (>50 noder) og
// edge-casen uten lenker uten å kaste.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { SankeyDiagram } from "../DriftsoversiktPage";

type SankeyNodeType = "landing" | "campaign" | "article" | "order";

interface TestNode {
  id: string;
  label: string;
  type: SankeyNodeType;
}

interface TestLink {
  source: number;
  target: number;
  value: number;
  sourceId: string;
  targetId: string;
}

const COLUMNS: SankeyNodeType[] = ["landing", "campaign", "article", "order"];

function makeData(nodesPerColumn: number) {
  const nodes: TestNode[] = [];
  const links: TestLink[] = [];
  const offsets: Record<SankeyNodeType, number[]> = {
    landing: [],
    campaign: [],
    article: [],
    order: [],
  };

  for (const type of COLUMNS) {
    for (let i = 0; i < nodesPerColumn; i++) {
      const idx = nodes.length;
      offsets[type].push(idx);
      nodes.push({ id: `${type}-${i}`, label: `${type} ${i}`, type });
    }
  }

  // Lenke hver node til én node i neste kolonne (round-robin) — dette gir
  // 3 * nodesPerColumn lenker mellom landing→campaign→article→order.
  for (let c = 0; c < COLUMNS.length - 1; c++) {
    const from = COLUMNS[c];
    const to = COLUMNS[c + 1];
    for (let i = 0; i < nodesPerColumn; i++) {
      const sourceIdx = offsets[from][i];
      const targetIdx = offsets[to][i % offsets[to].length];
      links.push({
        source: sourceIdx,
        target: targetIdx,
        value: 10 + i,
        sourceId: nodes[sourceIdx].id,
        targetId: nodes[targetIdx].id,
      });
    }
  }

  return {
    nodes,
    links,
    totals: {
      landings: nodesPerColumn,
      campaigns: nodesPerColumn,
      articles: nodesPerColumn,
      totalVisitors: 0,
      totalArticleViews: 0,
      totalOrders: 0,
      totalRevenue: 0,
    },
    days: 30,
  };
}

function renderDiagram(data: ReturnType<typeof makeData>) {
  return render(
    <SankeyDiagram data={data} onNodeClick={vi.fn()} selectedId={null} />,
  );
}

describe("SankeyDiagram", () => {
  afterEach(() => cleanup());

  it("rendrer riktig antall noder og lenker for et lite datasett", () => {
    const data = makeData(2); // 4 kolonner * 2 = 8 noder, 3 * 2 = 6 lenker
    const { container } = renderDiagram(data);
    expect(container.querySelectorAll('[data-testid^="node-"]').length).toBe(
      data.nodes.length,
    );
    expect(container.querySelectorAll('[data-testid^="link-"]').length).toBe(
      data.links.length,
    );
  });

  it("krasjer ikke og rendrer alle noder/lenker på et stort datasett (50+ noder)", () => {
    const data = makeData(16); // 64 noder, 48 lenker
    expect(data.nodes.length).toBeGreaterThan(50);
    const { container } = renderDiagram(data);
    expect(container.querySelectorAll('[data-testid^="node-"]').length).toBe(
      data.nodes.length,
    );
    expect(container.querySelectorAll('[data-testid^="link-"]').length).toBe(
      data.links.length,
    );
  });

  it("krasjer ikke når datasettet ikke har lenker", () => {
    const data = makeData(3);
    const empty = { ...data, links: [] };
    const { container } = renderDiagram(empty);
    // d3-sankey kjøres ikke uten lenker; vi rendrer da en tom SVG uten
    // node-/link-testids — det viktige er at vi ikke kaster.
    expect(container.querySelectorAll('[data-testid="sankey-container"]').length).toBe(1);
    expect(container.querySelectorAll('[data-testid^="node-"]').length).toBe(0);
    expect(container.querySelectorAll('[data-testid^="link-"]').length).toBe(0);
  });
});
