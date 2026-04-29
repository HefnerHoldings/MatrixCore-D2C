/**
 * Task #267 — Engangs-script som rydder opp i Vipps-abonnementer som
 * henger fast som `active` internt fordi `RECURRING.AGREEMENT.EXPIRED.V1`-
 * webhooks ble droppet stille før Task #259 fikset det.
 *
 * Kjør med:
 *   tsx script/reconcile-vipps-agreements.ts            # gjør faktisk korrigering
 *   tsx script/reconcile-vipps-agreements.ts --dry-run  # bare rapporter
 *
 * Trygt å re-kjøre — alle skritt er idempotente (subscription-update er
 * status-betinget, payment_events bruker UNIQUE-constraint).
 */

import { reconcileVippsAgreements } from "../server/services/payments/vipps-reconcile";

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  if (dryRun) {
    console.log("[reconcile-vipps] DRY RUN — ingen endringer skrives");
  }

  const result = await reconcileVippsAgreements({ dryRun });

  console.log("");
  console.log("=== Vipps Agreement Reconciliation ===");
  console.log(`Sjekket:        ${result.checked}`);
  console.log(`Korrigert:      ${result.corrected}${dryRun ? "  (dry-run, ikke skrevet)" : ""}`);
  console.log(`Ikke funnet:    ${result.notFound}  (404 fra Vipps)`);
  console.log(`Feil:           ${result.errors}`);
  console.log("");

  if (result.details.length > 0) {
    const corrected = result.details.filter((d) => d.action === "cancelled");
    const errors = result.details.filter((d) => d.action === "error");

    if (corrected.length > 0) {
      console.log("--- Korrigert (satt til cancelled) ---");
      for (const d of corrected) {
        console.log(`  sub=${d.subscriptionId}  agreement=${d.agreementId}  vippsStatus=${d.vippsStatus}`);
      }
    }
    if (errors.length > 0) {
      console.log("");
      console.log("--- Feilet ---");
      for (const d of errors) {
        console.log(`  sub=${d.subscriptionId}  agreement=${d.agreementId}  error=${d.error}`);
      }
    }
  }

  // Exit-koden er antall feil — > 0 lar CI/cron-runnere oppdage problemer.
  process.exit(result.errors > 0 ? 1 : 0);
}

main().catch((err: unknown) => {
  console.error("[reconcile-vipps] FATAL:", err);
  process.exit(2);
});
