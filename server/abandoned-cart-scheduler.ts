import { storage } from './storage';
import { sendAbandonedCartEmail } from './email';
import { sendAbandonedCartSMS } from './sms';

const BASE_URL = process.env.REPLIT_DEV_DOMAIN 
  ? `https://${process.env.REPLIT_DEV_DOMAIN}` 
  : process.env.REPL_SLUG 
    ? `https://${process.env.REPL_SLUG}.${process.env.REPL_OWNER}.repl.co`
    : 'https://betakaroten.plus';

export async function processAbandonedCarts(): Promise<{ emailsSent: number; smsSent: number }> {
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

    const cartsForSms = await storage.getCartsNeedingSms(120);
    for (const cart of cartsForSms) {
      if (!cart.phone || !cart.firstName) continue;
      const recoveryUrl = `${BASE_URL}/bestill?recover=${cart.recoveryToken}`;
      const sent = await sendAbandonedCartSMS(cart.phone, cart.firstName, recoveryUrl);
      if (sent) {
        await storage.markCartSmsSent(cart.id);
        smsSent++;
      }
    }
  } catch (error) {
    console.error('[AbandonedCart] Scheduler error:', error);
  }

  if (emailsSent > 0 || smsSent > 0) {
    console.log(`[AbandonedCart] Processed: ${emailsSent} emails, ${smsSent} SMS sent`);
  }

  return { emailsSent, smsSent };
}
