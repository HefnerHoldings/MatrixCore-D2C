// Task #488 — Slå sammen SecretStore-hemmeligheter inn i en
// `accounting_connectors`-rads `config`-objekt før vi gir det videre
// til en connector-implementasjon (testConnection / pushJournal /
// fetchPayments / syncCustomer / attachVoucherFile osv.).
//
// Bakgrunn: Migreringen i `migrate-existing-secrets.ts` flytter
// password-felter ut av `accounting_connectors.config` og inn i
// SecretStore. De legacy-runtimestiene som henter `row.config` direkte
// må re-hydreres fra hvelven, ellers står de igjen uten tokens etter
// migrering. Denne resolveren er en tynn merge: SecretStore primært,
// gjenværende `config`-felt som fallback (under overgangsperioden hvor
// migreringen ikke nødvendigvis har kjørt enda).
//
// Identitetsmapping: SecretStore-nøkkelen er `accounting_connectors.id`
// — samme nøkkel som migreringen bruker, og samme nøkkel som
// `connectorRowId` i de gamle runtimestiene. Dette er bevisst forskjellig
// fra `connectors_installed.id` som brukes av den nye Bro-flyten.

import { logger } from "../../logger";
import { getConnector as getAccountingConnector } from "./connectors/registry";
import { getSecrets } from "../connectors/secret-store";

const TAG = "AccountingResolveConfig";

/** Slå sammen SecretStore-hemmeligheter inn i `row.config`. SecretStore
 *  vinner over `config` for samme nøkkel — slik at en gammel klartekst-
 *  verdi som henger igjen i config (f.eks. fordi migreringen ikke har
 *  kjørt enda) overstyres av den nye, krypterte verdien straks den
 *  finnes. Returnerer alltid et nytt objekt; muterer aldri input. */
export async function resolveAccountingConnectorConfig(row: {
  id: string;
  connectorId: string;
  config: unknown;
}): Promise<Record<string, unknown>> {
  const baseConfig: Record<string, unknown> = (row.config && typeof row.config === "object")
    ? { ...(row.config as Record<string, unknown>) }
    : {};

  const impl = getAccountingConnector(row.connectorId);
  if (!impl) {
    // Ukjent connector — vi kan ikke vite hvilke felter som er secrets.
    // Returner config-en som den er; en manglende SecretStore-oppslag
    // her er ikke et brudd så lenge legacy-config fortsatt har verdiene.
    return baseConfig;
  }

  const secretKeys = impl.requiredConfigFields
    .filter((f) => f.type === "password")
    .map((f) => f.key);

  if (secretKeys.length === 0) return baseConfig;

  try {
    const secrets = await getSecrets(row.id, secretKeys);
    // SecretStore primær: la `secrets`-verdier overstyre alt fra config.
    return { ...baseConfig, ...secrets };
  } catch (err: unknown) {
    // Hvis SecretStore-oppslaget feiler (f.eks. dekrypteringsfeil),
    // logger vi og faller tilbake til legacy-config — bedre å la
    // operasjonen forsøke med gammel verdi enn å hardstoppe alt.
    logger.warn(TAG, "SecretStore-oppslag feilet, faller tilbake til legacy-config", {
      rowId: row.id,
      connectorId: row.connectorId,
      error: err instanceof Error ? err.message : String(err),
    });
    return baseConfig;
  }
}
