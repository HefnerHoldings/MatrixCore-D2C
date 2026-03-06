# Communication

Email delivery via Resend, SMS via Twilio, outgoing webhook service, newsletter management with subscriber handling, and support chat.

## Depends On

- Core (database, storage, auth)

## Files Included

### Server

- `server/email.ts` — Email connector using Resend for transactional and marketing emails
- `server/sms.ts` — SMS connector using Twilio for text message delivery
- `server/webhook-service.ts` — Outgoing webhook service for external system notifications
- `server/routes/support.ts` — Support ticket and exit-intent chat endpoints

### Client

- `client/src/components/admin/InnstillingerTab.tsx` — Settings tab with communication configuration
- `client/src/components/admin/UsersTab.tsx` — User management tab
- `client/src/components/IntegrationsTab.tsx` — Integration management (email, SMS, webhooks)
- `client/src/components/NewsletterFooterCompact.tsx` — Compact newsletter signup for footer
- `client/src/components/NewsletterSignup.tsx` — Standard newsletter signup form
- `client/src/components/NewsletterSignupEnhanced.tsx` — Enhanced newsletter signup with additional fields
- `client/src/components/NewsletterTab.tsx` — Newsletter management tab (subscriber list, send campaigns)

## Environment Variables

| Variable | Description |
|----------|-------------|
| — | No manual API keys needed. Uses Replit integrations for Resend and Twilio which are automatically configured. |

## Setup

1. Ensure the Core module is installed and configured.
2. Copy the server files into `server/` and client files into `client/src/`.
3. Register the support route module in `server/routes.ts`.
4. Enable the Resend integration in your Replit project settings for email delivery.
5. Enable the Twilio integration in your Replit project settings for SMS delivery.
6. Add newsletter signup components to your public-facing pages.
7. Configure outgoing webhooks via the Admin Panel > Integrations tab.

## Features

- Email delivery via Resend connector (transactional and marketing emails)
- SMS delivery via Twilio connector
- Outgoing webhook service for notifying external systems
- Newsletter subscriber management (add, remove, list)
- Multiple newsletter signup components (standard, enhanced, compact footer)
- Newsletter campaign management and sending
- Support ticket handling
- Exit-intent chat support
- User management interface
- Integration settings and configuration
- No manual API key management — leverages Replit's built-in integrations
