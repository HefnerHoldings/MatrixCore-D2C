import { Resend } from "resend";

export function isOutboundBlocked(): boolean {
  return process.env.BLOCK_OUTBOUND_COMMS === "true";
}

export interface ResendLike {
  emails: { send: InstanceType<typeof Resend>["emails"]["send"] };
}

export function makeResend(apiKey: string): ResendLike {
  const real = new Resend(apiKey);
  if (!isOutboundBlocked()) return real;
  const realEmails = real.emails;
  const proxiedEmails = new Proxy(realEmails, {
    get(target, prop) {
      if (prop === "send") {
        return async (opts: Parameters<typeof target.send>[0]) => {
          const to = Array.isArray(opts.to) ? opts.to.join(", ") : (opts.to ?? "?");
          console.warn(
            `[OUTBOUND BLOCKED] E-post ikke sendt (dev-modus) → ${to} | ${opts.subject ?? ""}`
          );
          return { data: { id: "blocked_dev" }, error: null } as Awaited<
            ReturnType<typeof target.send>
          >;
        };
      }
      return Reflect.get(target, prop);
    },
  });
  return { emails: proxiedEmails };
}

export function blockTwilioSend(to: string): boolean {
  if (!isOutboundBlocked()) return false;
  console.warn(`[OUTBOUND BLOCKED] SMS (Twilio) ikke sendt (dev-modus) → ${to}`);
  return true;
}
