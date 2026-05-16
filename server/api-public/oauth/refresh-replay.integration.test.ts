// Task #2504 — Sikkerhets-regresjon: refresh-token-replay må revokere
// hele rotasjons-chainen.
//
// `server/api-public/oauth/index.ts` har en kritisk security-mekanisme:
// hvis et allerede-rotert refresh-token brukes på nytt, skal vi tolke
// det som potensielt stjålet og revokere BÅDE den gamle noden OG den
// roterte noden (samt resten av chainen). Uten dette kan en angriper
// med et stjålet refresh-token holde liv i en parallell session selv
// etter at offeret har rotert det.
//
// Testen kjører hele flyten via /api/v1/oauth/token mot en ekte test-DB:
//   1. Lager en public OAuth-klient og en authorization-rad direkte i
//      DB (vi hopper over /authorize-rendringen — den krever admin-
//      session og er ikke i scope for denne replay-testen).
//   2. Bytter authorization_code + PKCE-verifier mot access+refresh.
//   3. Bruker refresh-tokenet én gang (rotasjon → ny chain-node).
//   4. Replayer det GAMLE refresh-tokenet → forventer 400 invalid_grant.
//   5. Verifiserer at både den opprinnelige noden OG den roterte noden
//      har `revoked_at != null`.
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke satt.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import express from "express";

import { db } from "../../db";
import { sql, eq } from "drizzle-orm";
import { baasOauthClients, baasOauthAuthorizations, baasOauthTokens } from "@shared/schema";
import { registerOauthV1 } from "./index";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TENANT_ID = "tenant-test-2504";
const USER_ID = "user-test-2504";
const REDIRECT_URI = "https://example.test/cb";

interface TokenResponse {
  status: number;
  body: Record<string, unknown>;
}

function tokenRequest(
  app: express.Express,
  form: Record<string, string>,
): Promise<TokenResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = new URLSearchParams(form).toString();
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path: "/api/v1/oauth/token",
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Content-Length": String(Buffer.byteLength(data)),
          },
        },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({
                status: res.statusCode ?? 0,
                body: buf ? JSON.parse(buf) : {},
              });
            } catch (err) {
              reject(err);
            }
          });
        },
      );
      req.on("error", (err) => {
        server.close();
        reject(err);
      });
      req.write(data);
      req.end();
    });
  });
}

describe("OAuth refresh-token-replay (Task #2504)", { skip: SKIP }, () => {
  let app: express.Express;
  let clientRowId: string;
  const clientIdPub = `mco_cid_test_2504_${randomBytes(6).toString("hex")}`;

  before(async () => {
    // Klargjør test-fixturen. Opprydding skjer uansett i `after`.
    await db.delete(baasOauthClients).where(eq(baasOauthClients.clientId, clientIdPub));
    const inserted = await db
      .insert(baasOauthClients)
      .values({
        tenantId: TENANT_ID,
        clientId: clientIdPub,
        clientSecretHash: null,
        name: "Replay-test client (Task #2504)",
        description: null,
        type: "public",
        redirectUris: [REDIRECT_URI],
        scopes: ["read:profile"],
        grantTypes: ["authorization_code", "refresh_token"],
        createdByUserId: null,
      } as never)
      .returning();
    clientRowId = inserted[0].id;

    app = express();
    app.use(express.json());
    registerOauthV1(app);
  });

  after(async () => {
    if (clientRowId) {
      // FK ON DELETE CASCADE dekker tokens + authorizations.
      await db.delete(baasOauthClients).where(eq(baasOauthClients.id, clientRowId));
    }
  });

  it("replay av rotert refresh revokerer BÅDE original og rotert chain-node", async () => {
    // ---- 1. Authorization-kode med PKCE -------------------------------
    const code = randomBytes(32).toString("base64url");
    const codeHash = createHash("sha256").update(code).digest("hex");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    await db.insert(baasOauthAuthorizations).values({
      clientId: clientRowId,
      tenantId: TENANT_ID,
      userId: USER_ID,
      scopes: ["read:profile"],
      codeHash,
      codeChallenge: challenge,
      codeChallengeMethod: "S256",
      redirectUri: REDIRECT_URI,
      expiresAt: new Date(Date.now() + 600 * 1000),
    } as never);

    // ---- 2. Bytt code → første token-par ------------------------------
    const exchange = await tokenRequest(app, {
      grant_type: "authorization_code",
      client_id: clientIdPub,
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    assert.equal(exchange.status, 200, `forventet 200, fikk ${exchange.status}: ${JSON.stringify(exchange.body)}`);
    const refresh1 = exchange.body.refresh_token as string;
    const tokenId1 = exchange.body.token_id as string;
    assert.ok(refresh1, "skal returnere refresh_token");
    assert.ok(tokenId1, "skal returnere token_id");

    // ---- 3. Bruk refresh-en én gang (rotasjon) ------------------------
    const rotation = await tokenRequest(app, {
      grant_type: "refresh_token",
      client_id: clientIdPub,
      refresh_token: refresh1,
    });
    assert.equal(rotation.status, 200, `rotasjon forventet 200, fikk ${rotation.status}: ${JSON.stringify(rotation.body)}`);
    const refresh2 = rotation.body.refresh_token as string;
    const tokenId2 = rotation.body.token_id as string;
    assert.ok(refresh2, "rotasjon skal returnere nytt refresh_token");
    assert.notEqual(refresh1, refresh2, "rotert refresh skal være forskjellig fra original");

    // Sanity: original skal være revokert etter rotasjon, rotert er aktiv.
    const afterRotation = await db.select().from(baasOauthTokens).where(eq(baasOauthTokens.clientId, clientRowId));
    const orig = afterRotation.find((r) => r.id === tokenId1);
    const rot = afterRotation.find((r) => r.id === tokenId2);
    assert.ok(orig?.revokedAt, "original skal være revokert etter rotasjon");
    assert.equal(rot?.revokedAt, null, "rotert skal være aktiv før replay");
    assert.equal(rot?.parentTokenId, tokenId1, "rotert skal peke på original som parent");

    // ---- 4. REPLAY: bruk det GAMLE refresh-tokenet på nytt -----------
    const replay = await tokenRequest(app, {
      grant_type: "refresh_token",
      client_id: clientIdPub,
      refresh_token: refresh1,
    });
    assert.ok(
      replay.status === 400 || replay.status === 401,
      `replay skal feile med 400/401, fikk ${replay.status}: ${JSON.stringify(replay.body)}`,
    );
    assert.equal(replay.body.error, "invalid_grant", "feil-koden skal være invalid_grant");

    // ---- 5. Verifiser at HELE chainen er låst -------------------------
    const finalRows = await db.select().from(baasOauthTokens).where(eq(baasOauthTokens.clientId, clientRowId));
    const origAfter = finalRows.find((r) => r.id === tokenId1);
    const rotAfter = finalRows.find((r) => r.id === tokenId2);
    assert.ok(origAfter?.revokedAt, "original chain-node skal være revokert");
    assert.ok(
      rotAfter?.revokedAt,
      "rotert chain-node skal også være revokert etter replay (chain killed)",
    );

    // Bonus-sanity: et nytt refresh-forsøk med det roterte tokenet skal nå
    // også feile, siden chainen er død.
    const followup = await tokenRequest(app, {
      grant_type: "refresh_token",
      client_id: clientIdPub,
      refresh_token: refresh2,
    });
    assert.ok(
      followup.status === 400 || followup.status === 401,
      `rotert refresh skal også feile etter chain-kill, fikk ${followup.status}`,
    );
    assert.equal(followup.body.error, "invalid_grant");

    // Rydd opp authorization-raden vi opprettet for testen.
    await db.execute(sql`DELETE FROM baas_oauth_authorizations WHERE code_hash = ${codeHash}`);
  });
});
