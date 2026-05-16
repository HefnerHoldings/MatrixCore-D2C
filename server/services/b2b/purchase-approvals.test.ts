// Task #2552 — Race-condition-test for `decideApproval`.
// Verifiserer at samtidige godkjennings-kall mot samme approval lager
// MAKS én ordre, takket være SELECT ... FOR UPDATE-låsen i tx-en.
//
// Krever DATABASE_URL.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

import { db } from "../../db";
import {
  businessAccounts,
  customers,
  orders,
  purchaseApprovals,
} from "@shared/schema";
import { ensureB2BTables } from "../b2b-ensure";
import { decideApproval } from "./purchase-approvals";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TENANT = `test-tenant-approval-race-${Date.now()}`;

describe("b2b/purchase-approvals — dobbel-godkjenning", { skip: SKIP }, () => {
  let accountId = "";
  let requesterId = "";
  let approverId = "";
  const approvalIds: string[] = [];

  before(async () => {
    await ensureB2BTables();

    const [acc] = await db.insert(businessAccounts).values({
      tenantId: TENANT,
      name: "Race AS",
      orgNumber: "111222333",
      countryCode: "NO",
      creditLimitOre: 1_000_000_00,
      paymentTermsDays: 30,
      status: "active",
      billingEmail: "race@test.local",
      billingAddress: { address: "Testveien 1", zipCode: "0001", city: "Oslo", country: "NO" },
    }).returning();
    accountId = acc.id;

    const [req] = await db.insert(customers).values({
      tenantId: TENANT,
      email: `race-req-${Date.now()}@test.local`,
      phone: `+4790000${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`,
      firstName: "Reidar",
      lastName: "Rekvirent",
    }).returning();
    requesterId = req.id;

    const [appr] = await db.insert(customers).values({
      tenantId: TENANT,
      email: `race-appr-${Date.now()}@test.local`,
      phone: `+4790001${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`,
      firstName: "Anne",
      lastName: "Approver",
    }).returning();
    approverId = appr.id;
  });

  after(async () => {
    if (approvalIds.length > 0) {
      // Rydd ordrer + approvals.
      for (const id of approvalIds) {
        await db.delete(orders).where(eq(orders.sourceId, id));
        await db.delete(purchaseApprovals).where(eq(purchaseApprovals.id, id));
      }
    }
    if (requesterId) await db.delete(customers).where(eq(customers.id, requesterId));
    if (approverId) await db.delete(customers).where(eq(customers.id, approverId));
    if (accountId) await db.delete(businessAccounts).where(eq(businessAccounts.id, accountId));
  });

  it("samtidige godkjenninger lager maks én ordre per approval", async () => {
    const [approval] = await db.insert(purchaseApprovals).values({
      businessAccountId: accountId,
      amountOre: 50_000_00,
      currency: "NOK",
      requestedByCustomerId: requesterId,
      status: "pending",
      cartSnapshot: { lines: [{ description: "Test-vare", quantity: 1, unitPriceOre: 50_000_00 }] },
    }).returning();
    approvalIds.push(approval.id);

    // Fyr av to parallelle decision-kall mot samme approval. Med
    // FOR UPDATE-låsen skal én bli den effektive vinneren (status går
    // pending→approved + ordre opprettes). Den andre serialiseres bak
    // låsen, ser status='approved' og returnerer null.
    const N = 5;
    const results = await Promise.allSettled(
      Array.from({ length: N }, () =>
        decideApproval({
          approvalId: approval.id,
          tenantId: TENANT,
          decidedByCustomerId: approverId,
          approve: true,
        }),
      ),
    );

    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(
      rejected.length, 0,
      `ingen kall skal kaste — fikk ${rejected.length}: ${rejected.map((r) => String((r as PromiseRejectedResult).reason)).join("; ")}`,
    );
    const fulfilled = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const winners = fulfilled.filter((v) => v !== null);
    assert.equal(winners.length, 1, `forventet 1 vinner, fikk ${winners.length}`);
    assert.ok(winners[0]?.orderId, "vinner skal ha orderId satt");

    const orderRows = await db.select().from(orders).where(eq(orders.sourceId, approval.id));
    assert.equal(orderRows.length, 1, `forventet 1 ordre, fikk ${orderRows.length}`);

    const [reload] = await db.select().from(purchaseApprovals).where(eq(purchaseApprovals.id, approval.id));
    assert.equal(reload.status, "approved");
    assert.equal(reload.orderId, orderRows[0].id);
  });

  it("godkjenning etterfulgt av avvisning ignoreres (status låst)", async () => {
    const [approval] = await db.insert(purchaseApprovals).values({
      businessAccountId: accountId,
      amountOre: 25_000_00,
      currency: "NOK",
      requestedByCustomerId: requesterId,
      status: "pending",
      cartSnapshot: { lines: [{ description: "Annen vare", quantity: 2, unitPriceOre: 12_500_00 }] },
    }).returning();
    approvalIds.push(approval.id);

    const first = await decideApproval({
      approvalId: approval.id, tenantId: TENANT,
      decidedByCustomerId: approverId, approve: true,
    });
    assert.ok(first, "første kall skal lykkes");

    const second = await decideApproval({
      approvalId: approval.id, tenantId: TENANT,
      decidedByCustomerId: approverId, approve: false,
    });
    assert.equal(second, null, "andre kall skal returnere null");

    const orderRows = await db.select().from(orders).where(eq(orders.sourceId, approval.id));
    assert.equal(orderRows.length, 1);
  });
});
