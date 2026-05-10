// Task #1972 — Transport-modus-defaults + strategi-simulator.
//
// Norge importerer mest fra Asia/Kina. To dimensjoner styrer valg:
//   1) Hastighet (ledetid i kalenderdager) — fly er raskt, båt er tregt.
//   2) Pris pr. kg — fly er dyrt, båt er billig.
// Disse defaultene brukes som fallback når leverandøren ikke har egne
// tall registrert. Tallene er konservative bransje-estimater fra Asia →
// Norge dør-til-dør og kan overstyres pr. supplier i en senere task.

import type { TransportMode } from "@shared/schema/inventory-ext";

export interface TransportModeDefaults {
  mode: TransportMode;
  label: string;
  leadTimeDays: number;       // typisk dør-til-dør lead-time
  costPerKgOre: number;       // ÅRER pr. kg (1 NOK = 100 øre)
  baseHandlingOre: number;    // fast håndteringskost pr. forsendelse
  description: string;
}

export const TRANSPORT_DEFAULTS: Record<TransportMode, TransportModeDefaults> = {
  air_express: {
    mode: "air_express",
    label: "Fly express",
    leadTimeDays: 5,
    costPerKgOre: 8000,
    baseHandlingOre: 50000,
    description: "DHL/FedEx — raskest, dyrest. Bruk ved utsolgt-risiko.",
  },
  air_freight: {
    mode: "air_freight",
    label: "Flyfrakt",
    leadTimeDays: 10,
    costPerKgOre: 2500,
    baseHandlingOre: 30000,
    description: "Konsolidert luftfrakt — middels rask, middels pris.",
  },
  sea_freight: {
    mode: "sea_freight",
    label: "Sjøfrakt",
    leadTimeDays: 45,
    costPerKgOre: 500,
    baseHandlingOre: 80000,
    description: "Container fra Asia — billigst pr. kg, lang lead-time.",
  },
  truck_eu: {
    mode: "truck_eu",
    label: "Lastebil (EU)",
    leadTimeDays: 7,
    costPerKgOre: 1000,
    baseHandlingOre: 20000,
    description: "Vegtransport innen EU/EØS. Ingen toll.",
  },
};

export interface SupplierTransportContext {
  defaultTransportModes?: TransportMode[] | null;
  leadTimeMinDays?: number | null;
  leadTimeMaxDays?: number | null;
}

/**
 * Foreslår transport-modus basert på "trenger varen om N dager" og hva
 * leverandøren støtter. Velger den BILLIGSTE moden som rekker fram i
 * tide. Hvis ingen modus rekker, returneres `air_express` som "panikk-
 * løsning" sammen med et `feasible: false`-flagg.
 */
export function suggestTransportMode(
  needByDays: number,
  supplier?: SupplierTransportContext | null,
): { mode: TransportMode; feasible: boolean; reason: string } {
  const allowed = (supplier?.defaultTransportModes && supplier.defaultTransportModes.length > 0)
    ? supplier.defaultTransportModes
    : (Object.keys(TRANSPORT_DEFAULTS) as TransportMode[]);

  // Sorter etter pris pr. kg (lavest først) blant de som rekker fram.
  const candidates = allowed
    .map((m) => TRANSPORT_DEFAULTS[m])
    .filter((m): m is TransportModeDefaults => Boolean(m))
    .sort((a, b) => a.costPerKgOre - b.costPerKgOre);

  for (const c of candidates) {
    if (c.leadTimeDays <= needByDays) {
      return {
        mode: c.mode,
        feasible: true,
        reason: `${c.label} rekker (${c.leadTimeDays}d ≤ ${needByDays}d) til lavest kost`,
      };
    }
  }

  // Ingen modus rekker — returner raskest tilgjengelig.
  const fastest = candidates.sort((a, b) => a.leadTimeDays - b.leadTimeDays)[0]
    ?? TRANSPORT_DEFAULTS.air_express;
  return {
    mode: fastest.mode,
    feasible: false,
    reason: `Ingen modus rekker innen ${needByDays}d — raskest er ${fastest.label} (${fastest.leadTimeDays}d)`,
  };
}

export interface StrategyScenario {
  name: string;
  mode: TransportMode | "split";
  legs: Array<{
    mode: TransportMode;
    qty: number;
    weightKg: number;
    leadTimeDays: number;
    costOre: number;
    arrivalDate: string; // ISO YYYY-MM-DD
  }>;
  totalCostOre: number;
  earliestArrivalDays: number;
  latestArrivalDays: number;
  feasible: boolean;
  notes: string;
}

export interface StrategyInput {
  qty: number;
  needByDays: number;
  unitWeightGrams: number;
  supplier?: SupplierTransportContext | null;
  startDate?: Date;
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function calcLegCost(weightKg: number, mode: TransportModeDefaults): number {
  return Math.round(mode.baseHandlingOre + weightKg * mode.costPerKgOre);
}

/**
 * Genererer minst 3 scenarier (alt fly-express, alt sjø, og split) for
 * et gitt behov. Brukes av admin-UI for å sammenligne pris vs. ankomst.
 */
export function simulateStrategies(input: StrategyInput): StrategyScenario[] {
  const start = input.startDate ?? new Date();
  const totalWeightKg = (input.qty * input.unitWeightGrams) / 1000;

  const allowedModes = (input.supplier?.defaultTransportModes && input.supplier.defaultTransportModes.length > 0)
    ? input.supplier.defaultTransportModes
    : (Object.keys(TRANSPORT_DEFAULTS) as TransportMode[]);

  const buildSingleLegScenario = (mode: TransportMode, name: string): StrategyScenario => {
    const def = TRANSPORT_DEFAULTS[mode];
    const arrival = new Date(start.getTime() + def.leadTimeDays * 86400_000);
    const cost = calcLegCost(totalWeightKg, def);
    return {
      name,
      mode,
      legs: [{
        mode,
        qty: input.qty,
        weightKg: totalWeightKg,
        leadTimeDays: def.leadTimeDays,
        costOre: cost,
        arrivalDate: toIsoDate(arrival),
      }],
      totalCostOre: cost,
      earliestArrivalDays: def.leadTimeDays,
      latestArrivalDays: def.leadTimeDays,
      feasible: def.leadTimeDays <= input.needByDays,
      notes: def.description,
    };
  };

  const scenarios: StrategyScenario[] = [];

  if (allowedModes.includes("air_express")) {
    scenarios.push(buildSingleLegScenario("air_express", "Alt fly express"));
  }
  if (allowedModes.includes("air_freight")) {
    scenarios.push(buildSingleLegScenario("air_freight", "Alt flyfrakt"));
  }
  if (allowedModes.includes("sea_freight")) {
    scenarios.push(buildSingleLegScenario("sea_freight", "Alt sjøfrakt"));
  }
  if (allowedModes.includes("truck_eu")) {
    scenarios.push(buildSingleLegScenario("truck_eu", "Alt lastebil"));
  }

  // Split-scenario: fly express det vi trenger NÅ + sjøfrakt resten.
  // Heuristikk: fly så mye at vi dekker behovet i needByDays; resten på sjø.
  // For enkelhets skyld splittes 30/70 hvis både fly_express og sea_freight
  // er tillatt — gir admin et konkret "split"-utgangspunkt å justere fra.
  if (allowedModes.includes("air_express") && allowedModes.includes("sea_freight") && input.qty >= 2) {
    const airQty = Math.max(1, Math.round(input.qty * 0.3));
    const seaQty = input.qty - airQty;
    const airWeight = (airQty * input.unitWeightGrams) / 1000;
    const seaWeight = (seaQty * input.unitWeightGrams) / 1000;
    const airDef = TRANSPORT_DEFAULTS.air_express;
    const seaDef = TRANSPORT_DEFAULTS.sea_freight;
    const airCost = calcLegCost(airWeight, airDef);
    const seaCost = calcLegCost(seaWeight, seaDef);
    const airArrival = new Date(start.getTime() + airDef.leadTimeDays * 86400_000);
    const seaArrival = new Date(start.getTime() + seaDef.leadTimeDays * 86400_000);
    scenarios.push({
      name: "Split: fly + sjø",
      mode: "split",
      legs: [
        { mode: "air_express", qty: airQty, weightKg: airWeight, leadTimeDays: airDef.leadTimeDays, costOre: airCost, arrivalDate: toIsoDate(airArrival) },
        { mode: "sea_freight", qty: seaQty, weightKg: seaWeight, leadTimeDays: seaDef.leadTimeDays, costOre: seaCost, arrivalDate: toIsoDate(seaArrival) },
      ],
      totalCostOre: airCost + seaCost,
      earliestArrivalDays: airDef.leadTimeDays,
      latestArrivalDays: seaDef.leadTimeDays,
      feasible: airDef.leadTimeDays <= input.needByDays,
      notes: `${airQty} stk på fly (dekker behov), ${seaQty} stk på sjø (lager-påfyll).`,
    });
  }

  return scenarios.sort((a, b) => {
    // Foretrekk feasible først, deretter laveste pris.
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    return a.totalCostOre - b.totalCostOre;
  });
}
