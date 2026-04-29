// Task #260 — Webhook-replay fixtures.
//
// Små, kuraterte JSON-fixtures hentet fra ekte Vipps/Klarna sandbox-events,
// strippet for sensitive felter. Brukes av admin-replay-siden for å kjøre
// handler-pipeline mot kjente payloads uten å måtte trekke fram telefon
// + Vipps MT-app eller klikke gjennom Klarna playground.
//
// Hver fixture har:
//   - id:          stabil slug (filenavn uten ".json")
//   - provider:    "vipps" | "klarna"
//   - name:        kort menneske-lesbar tittel
//   - description: hva fixturen tester
//   - body:        rå JSON-body (det som ville stått i POST-body fra PSP)
//   - mockKlarnaOrder?: kun for Klarna — simulert Order Management-respons
//                       som handleren ville hentet via adapter.fetchOrder()

import { promises as fs } from "node:fs";
import * as path from "node:path";

const DIR = path.join(import.meta.dirname ?? __dirname, ".");

export interface ReplayFixture {
  id: string;
  provider: "vipps" | "klarna";
  name: string;
  description: string;
  body: Record<string, unknown>;
  mockKlarnaOrder?: {
    status?: string;
    captured_amount?: number;
    refunded_amount?: number;
    fraud_status?: string;
  };
}

let cache: ReplayFixture[] | null = null;

export async function loadFixtures(): Promise<ReplayFixture[]> {
  if (cache) return cache;
  const files = await fs.readdir(DIR);
  const out: ReplayFixture[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const raw = await fs.readFile(path.join(DIR, f), "utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const obj = parsed as Partial<ReplayFixture>;
    if (!obj.provider || !obj.body || !obj.name) continue;
    out.push({
      id: f.replace(/\.json$/, ""),
      provider: obj.provider,
      name: obj.name,
      description: obj.description ?? "",
      body: obj.body as Record<string, unknown>,
      mockKlarnaOrder: obj.mockKlarnaOrder,
    });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  cache = out;
  return out;
}

export function clearFixtureCache(): void { cache = null; }
