import { storage } from './storage';
import { sendAbandonedCartEmail } from './email';
import { sendAbandonedCartSMS } from './sms';
import { emailBindingHash } from './security/lookup-token';
import { hasActiveCartAbandonedSmsFlow } from './scheduler/sms-flows-runner';
import { claimHeavyJob, releaseHeavyJob } from './scheduler/run-claim';

const BASE_URL = process.env.SITE_URL || 'https://betakaroten.plus';

export async function processAbandonedCarts(): Promise<{ emailsSent: number; smsSent: number }> {
  const runId = await claimHeavyJob('abandoned-cart');
  if (runId === null) {
    return { emailsSent: 0, smsSent: 0 };
  }

  let emailsSent = 0;
  let smsSent = 0;

  try {
    const cartsForEmail = await storage.getCartsNeedingEmail(30);
    for (const cart of cartsForEmail) {
      if (!cart.email || !cart.firstName) continue;
      const sent = await sendAbandonedCartEmail({
        email: cart.email,
        firstName: cart.firstName,
        phone: cart.phone || '',
        recoveryToken: cart.recoveryToken,
      }, BASE_URL);
      if (sent) {
        await storage.markCartEmailSent(cart.id);
        emailsSent++;
      }
    }

    // Task #636: Hvis admin har konfigurert en aktiv sms_flows-rad
    // for cart_abandoned, eier den flyten utsendingen — vi unngår å
    // race mot den nye runnen og dobbel-sende. Email-delen kjøres
    // uansett siden flow-runneren ikke håndterer e-post-pathen.
    const flowOwnsCartSms = await hasActiveCartAbandonedSmsFlow().catch(() => false);
    if (flowOwnsCartSms) {
      if (emailsSent > 0) {
        console.log(`[AbandonedCart] Processed: ${emailsSent} emails (SMS delegated to active sms_flow)`);
      }
      await releaseHeavyJob(runId, 'completed');
      return { emailsSent, smsSent: 0 };
    }

    const cartsForSms = await storage.getCartsNeedingSms(120);
    for (const cart of cartsForSms) {
      if (!cart.phone || !cart.firstName) continue;
      // Task #332: bind token til e-post-hash så ren token-gjetting ikke
      // gir tilgang til PII via /api/abandoned-cart/recover.
      const eh = cart.email ? `&eh=${emailBindingHash(cart.email)}` : '';
      const recoveryUrl = `${BASE_URL}/bestill?recover=${cart.recoveryToken}${eh}`;
      const sent = await sendAbandonedCartSMS(cart.phone, cart.firstName, recoveryUrl);
      if (sent) {
        await storage.markCartSmsSent(cart.id);
        smsSent++;
      }
    }
  } catch (error) {
    console.error('[AbandonedCart] Scheduler error:', error);
    await releaseHeavyJob(runId, 'failed');
    return { emailsSent, smsSent };
  }

  if (emailsSent > 0 || smsSent > 0) {
    console.log(`[AbandonedCart] Processed: ${emailsSent} emails, ${smsSent} SMS sent`);
  }

  await releaseHeavyJob(runId, 'completed');
  return { emailsSent, smsSent };
}
