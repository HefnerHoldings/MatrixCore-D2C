// Task #2334 — Test at CDP-nøkler aldri lekker ut av admin-API-et.
//
// Den nye SecretStore-flyten for CDP-destinasjoner (Task #2324) hadde
// ingen automatiserte tester. Denne suiten dekker tre ting:
//
//   1. POST /api/admin/cdp/destinations med credentials lagrer dem i
//      SecretStore og GET tilbake returnerer ALDRI klartekst — kun
//      `hasCredentials` + `credentialsInSecretStore`-flagg. Vi
//      verifiserer også at `cdp_destinations.credentials`-JSON-en er
//      tom i DB slik at en evt. dump ikke eksponerer noe.
//
//   2. `migrateCdpDestinationCredentials()` er idempotent — to kall på
//      samme rad gir `migrated` første gang og `alreadyMigrated` andre
//      gang, og SecretStore-radene endres ikke mellom kjøringene.
//
//   3. `resolveDestinationCredentials()` foretrekker SecretStore-
//      verdier over legacy JSON. Selv når raden har gammel klartekst i
//      `credentials`-kolonnen skal resolveren returnere SecretStore-
//      verdiene så lenge `credentialsRef` peker dit.
//
// Mønster: bygg en mini-Express-app, mount admin-cdp-v2-routene,
// stub auth + tenant-context i en pre-middleware, kjør HTTP mot dem.
// Følger samme HAS_DB-gating som migrate-secrets-e2e.test.ts.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { cdpDestinations } from "@shared/schema";
import { connectorSecrets, connectorAuditLog } from "@shared/schema/connectors";
import { registerAdminCdpV2Routes } from "../../routes/admin-cdp-v2";
import {
  migrateCdpDestinationCredentials,
  resolveDestinationCredentials,
  buildCredentialsRef,
  isSecretStoreRef,
} from "./destination-credentials";
import {
  getSecrets,
  setSecret,
  deleteAllSecretsFor,
  _resetCachedKeyForTests,
} from "../connectors/secret-store";
import { ensureCdpTables } from "./ensure-tables";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `t2334_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const TENANT_ID = `tenant_${RUN_ID}`;
const TEST_USER = `user_${RUN_ID}`;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: TEST_USER,
      role: "admin",
    };
    req.tenantContext = {
      userId: TEST_USER,
      tenantId: TENANT_ID,
      organizationId: null,
      brandId: null,
      roles: ["tenant_owner"],
      crossOrgPermissions: [],
      crossOrgGrants: [],
      hasImplicitCrossOrg: true,
    };
    next();
  });
  registerAdminCdpV2Routes(app);
  return app;
}

interface CallResult { status: number; body: any }
async function call(
  app: express.Express,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<CallResult> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try { resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null }); }
            catch { resolve({ status: res.statusCode ?? 0, body: buf }); }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("Task #2334 — CDP-nøkler lekker aldri ut av admin-API-et", { skip: SKIP }, () => {
  const createdDestinationIds: string[] = [];

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();
    await ensureCdpTables();
  });

  after(async () => {
    for (const id of createdDestinationIds) {
      try { await deleteAllSecretsFor(id); } catch { /* noop */ }
      try { await db.delete(connectorSecrets).where(sql`${connectorSecrets.connectorId} = ${id}`); } catch { /* noop */ }
      try { await db.delete(connectorAuditLog).where(sql`${connectorAuditLog.connectorId} = ${id}`); } catch { /* noop */ }
      try { await db.execute(sql`DELETE FROM cdp_destinations WHERE id = ${id}`); } catch { /* noop */ }
    }
  });

  // -------------------------------------------------------------------
  // 1) Admin-API: credentials lekker aldri ut
  // -------------------------------------------------------------------
  describe("admin-API redaksjon", () => {
    it("POST + GET returnerer aldri klartekst-credentials, kun flagg", async () => {
      const app = makeApp();
      const SECRET = `klaviyo_apikey_${RUN_ID}`;

      // 1) Opprett destinasjon med credentials.
      const created = await call(app, "POST", "/api/admin/cdp/destinations", {
        type: "klaviyo",
        name: `Lekkasje-test ${RUN_ID}`,
        syncFrequency: "daily",
        status: "active",
        settings: { listId: "list_xyz" },
        credentials: { apiKey: SECRET },
        respectSuppression: true,
      });
      assert.equal(created.status, 200, `forventet 200 ved create, fikk ${created.status}: ${JSON.stringify(created.body)}`);
      const destId = created.body.id as string;
      assert.ok(destId, "create-svaret må inneholde id");
      createdDestinationIds.push(destId);

      // POST-svaret skal være redaktet.
      assert.equal(
        Object.prototype.hasOwnProperty.call(created.body, "credentials"),
        false,
        "POST-svaret skal IKKE inneholde `credentials`-feltet",
      );
      assert.equal(created.body.hasCredentials, true, "POST-svaret skal rapportere hasCredentials=true");
      assert.equal(created.body.credentialsInSecretStore, true, "POST-svaret skal rapportere credentialsInSecretStore=true");

      // Sanity: ingen verdi i serialisert payload skal lekke selve hemmeligheten.
      assert.equal(
        JSON.stringify(created.body).includes(SECRET),
        false,
        "POST-svaret skal ikke inneholde klartekst-hemmeligheten noen steder",
      );

      // 2) GET enkeltrad — samme redaksjon.
      const fetched = await call(app, "GET", `/api/admin/cdp/destinations/${destId}`);
      assert.equal(fetched.status, 200);
      assert.equal(
        Object.prototype.hasOwnProperty.call(fetched.body, "credentials"),
        false,
        "GET-svaret skal IKKE inneholde `credentials`-feltet",
      );
      assert.equal(fetched.body.hasCredentials, true);
      assert.equal(fetched.body.credentialsInSecretStore, true);
      assert.equal(
        JSON.stringify(fetched.body).includes(SECRET),
        false,
        "GET-svaret skal ikke inneholde klartekst-hemmeligheten",
      );

      // 3) GET liste — også redaktet for vår rad.
      const list = await call(app, "GET", "/api/admin/cdp/destinations");
      assert.equal(list.status, 200);
      const ours = (list.body.destinations as any[]).find((d) => d.id === destId);
      assert.ok(ours, "vår destinasjon skal være med i lista");
      assert.equal(
        Object.prototype.hasOwnProperty.call(ours, "credentials"),
        false,
        "list-svaret skal IKKE inneholde `credentials`-feltet pr. rad",
      );
      assert.equal(
        JSON.stringify(list.body).includes(SECRET),
        false,
        "list-svaret skal ikke inneholde klartekst-hemmeligheten",
      );

      // 4) DB-rå sjekk: `credentials`-JSON-kolonnen er tom, og
      //    `credentials_ref` peker inn i SecretStore.
      const [row] = await db
        .select()
        .from(cdpDestinations)
        .where(sql`${cdpDestinations.id} = ${destId}`);
      assert.deepEqual(
        row.credentials,
        {},
        "cdp_destinations.credentials skal være tom JSON etter at SecretStore har overtatt",
      );
      assert.equal(
        isSecretStoreRef(row.credentialsRef),
        true,
        "cdp_destinations.credentials_ref skal peke inn i SecretStore",
      );

      // 5) SecretStore har faktisk verdien — ellers er admin-API-et
      //    redaktet på falske premisser og adapterne ville feilet.
      const stored = await getSecrets(destId, ["apiKey"]);
      assert.equal(stored.apiKey, SECRET, "SecretStore skal ha eksakt klartekst-verdien vi sendte inn");
    });
  });

  // -------------------------------------------------------------------
  // 2) Idempotent migrering
  // -------------------------------------------------------------------
  describe("migrateCdpDestinationCredentials idempotens", () => {
    it("to kall på samme rad: andre kjøring rapporterer alreadyMigrated", async () => {
      // Seed en rad med klartekst-credentials direkte i JSON-kolonnen
      // (simulerer pre-2324-rad).
      const destId = `dest_${RUN_ID}_idem`;
      const SECRET = `mailchimp_apikey_${RUN_ID}_idem`;
      await db.execute(sql`
        INSERT INTO cdp_destinations
          (id, tenant_id, type, name, settings, credentials, credentials_ref, sync_frequency, status, respect_suppression)
        VALUES
          (${destId}, ${TENANT_ID}, 'mailchimp', ${`Idem ${RUN_ID}`},
           '{}'::jsonb,
           ${JSON.stringify({ apiKey: SECRET })}::jsonb,
           NULL, 'daily', 'active', true)
      `);
      createdDestinationIds.push(destId);

      // Første kjøring skal flytte til SecretStore.
      const first = await migrateCdpDestinationCredentials();
      const firstDetail = first.details.find((d) => d.destinationId === destId);
      assert.ok(firstDetail, "første kjøring skal ha sett vår rad");
      assert.equal(firstDetail!.status, "migrated", "første kjøring skal markeres migrated");

      // DB skal nå være tømt for klartekst.
      const [afterFirst] = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${destId}`);
      assert.deepEqual(afterFirst.credentials, {}, "credentials-JSON skal være nullet etter første migrering");
      assert.equal(afterFirst.credentialsRef, buildCredentialsRef(destId));

      const secretsAfterFirst = await getSecrets(destId, ["apiKey"]);
      assert.equal(secretsAfterFirst.apiKey, SECRET);

      // Andre kjøring skal være no-op for vår rad.
      const second = await migrateCdpDestinationCredentials();
      const secondDetail = second.details.find((d) => d.destinationId === destId);
      assert.ok(secondDetail, "andre kjøring skal også se raden");
      assert.equal(
        secondDetail!.status,
        "already",
        "andre kjøring skal markeres already (= idempotent), ikke re-migreres",
      );

      // SecretStore-verdien skal være uendret etter andre kjøring.
      const secretsAfterSecond = await getSecrets(destId, ["apiKey"]);
      assert.equal(
        secretsAfterSecond.apiKey,
        SECRET,
        "SecretStore-verdien skal være identisk etter andre migrering",
      );

      // DB-raden skal også være uendret.
      const [afterSecond] = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${destId}`);
      assert.deepEqual(afterSecond.credentials, {});
      assert.equal(afterSecond.credentialsRef, buildCredentialsRef(destId));
    });
  });

  // -------------------------------------------------------------------
  // 3) Resolver foretrekker SecretStore over legacy JSON
  // -------------------------------------------------------------------
  describe("resolveDestinationCredentials prioritet", () => {
    it("returnerer SecretStore-verdier når credentialsRef peker dit, selv om legacy JSON har andre verdier", async () => {
      const destId = `dest_${RUN_ID}_resolve`;
      const STORE_VALUE = `store_apikey_${RUN_ID}`;
      const LEGACY_VALUE = `LEGACY_PLAINTEXT_${RUN_ID}`;

      // Seed en rad der BÅDE legacy JSON og SecretStore har en verdi
      // — men ulike. Reverse-ETL-resolveren skal velge SecretStore.
      await db.execute(sql`
        INSERT INTO cdp_destinations
          (id, tenant_id, type, name, settings, credentials, credentials_ref, sync_frequency, status, respect_suppression)
        VALUES
          (${destId}, ${TENANT_ID}, 'klaviyo', ${`Resolve ${RUN_ID}`},
           '{}'::jsonb,
           ${JSON.stringify({ apiKey: LEGACY_VALUE })}::jsonb,
           ${buildCredentialsRef(destId)}, 'daily', 'active', true)
      `);
      createdDestinationIds.push(destId);
      await setSecret(destId, "apiKey", STORE_VALUE);

      const [row] = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${destId}`);
      const resolved = await resolveDestinationCredentials(row);
      assert.equal(
        resolved.apiKey,
        STORE_VALUE,
        "resolveren skal foretrekke SecretStore-verdien — ellers kan en gammel klartekst i JSON overstyre roterte nøkler",
      );
      assert.notEqual(resolved.apiKey, LEGACY_VALUE);
    });

    it("faller tilbake til legacy JSON når credentialsRef ikke er satt", async () => {
      const destId = `dest_${RUN_ID}_legacy`;
      const LEGACY_VALUE = `legacy_only_${RUN_ID}`;
      await db.execute(sql`
        INSERT INTO cdp_destinations
          (id, tenant_id, type, name, settings, credentials, credentials_ref, sync_frequency, status, respect_suppression)
        VALUES
          (${destId}, ${TENANT_ID}, 'klaviyo', ${`Legacy ${RUN_ID}`},
           '{}'::jsonb,
           ${JSON.stringify({ apiKey: LEGACY_VALUE })}::jsonb,
           NULL, 'daily', 'active', true)
      `);
      createdDestinationIds.push(destId);

      const [row] = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${destId}`);
      const resolved = await resolveDestinationCredentials(row);
      assert.equal(
        resolved.apiKey,
        LEGACY_VALUE,
        "uten credentialsRef skal resolveren fortsatt levere legacy-verdien (bakoverkompatibilitet)",
      );
    });
  });
});
