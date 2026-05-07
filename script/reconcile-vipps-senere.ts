/**
 * Task #1365 — CLI for å reconcile Vipps Senere-rader mot Vipps' ePayment v1.
 *
 * Plukker opp alle `payments`-rader (`provider='vipps_senere'`) som står i
 * `pending`/`requires_action`, slår opp ePayment-statusen mot Vipps, og
 * speiler endringer til intern status. Avvik logges i `payment_events`.
 *
 * Kjør med:
 *   tsx script/reconcile-vipps-senere.ts            # gjør faktisk korrigering
 *   tsx script/reconcile-vipps-senere.ts --dry-run  # bare rapporter
 *
 * Trygt å re-kjøre — alle skritt er idempotente.
 */

import { reconcileVippsSenerePayments } from "../server/services/payments/vipps-senere-reconcile";

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  if (dryRun) {
    console.log("[reconcile-vipps-senere] DRY RUN — ingen endringer skrives");
  }

  const result = await reconcileVippsSenerePayments({ dryRun });

  console.log("");
  console.log("=== Vipps Senere Payment Reconciliation ===");
  console.log(`Sjekket:        ${result.checked}`);
  console.log(`Korrigert:      ${result.corrected}${dryRun ? "  (dry-run, ikke skrevet)" : ""}`);
  console.log(`Ikke funnet:    ${result.notFound}  (404 fra Vipps)`);
  console.log(`Hoppet over:    ${result.skipped}  (stub/ikke konfigurert)`);
  console.log(`Feil:           ${result.errors}`);
  console.log("");

  if (result.details.length > 0) {
    const updated = result.details.filter((d) => d.action === "updated");
    const errors = result.details.filter((d) => d.action === "error");

    if (updated.length > 0) {
      console.log("--- Korrigert ---");
      for (const d of updated) {
        console.log(
          `  payment=${d.paymentId}  reference=${d.reference}  ${d.fromStatus} → ${d.toStatus}  vippsState=${d.vippsState}`,
        );
      }
    }
    if (errors.length > 0) {
      console.log("");
      console.log("--- Feilet ---");
      for (const d of errors) {
        console.log(`  payment=${d.paymentId}  reference=${d.reference}  error=${d.error}`);
      }
    }
  }

  process.exit(result.errors > 0 ? 1 : 0);
}

main().catch((err: unknown) => {
  console.error("[reconcile-vipps-senere] FATAL:", err);
  process.exit(2);
});
