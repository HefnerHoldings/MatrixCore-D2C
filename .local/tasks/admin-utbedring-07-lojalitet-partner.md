# Lojalitet og partner-vekst

## What & Why
Admin har segment- og RFM-data, men kunden ser ingenting av et lojalitets-program på fronten — ingen poeng-saldo, tier-status eller historikk. Affiliate/partner-modulen sporer klikk, men har ingen kommisjons-utbetaling, og refer-a-friend mangler helt. Denne bolken bygger et fullverdig poeng/tier-program synlig på fronten, en kommisjons-pipeline med utbetaling, og en refer-a-friend-flyt med dobbel belønning. Resultatet er økt retention og ny vekst-kanal direkte fra admin.

## Done looks like
- Min-side viser kundens poeng-saldo, nåværende tier (Bronse/Sølv/Gull/Platina), neste-tier-progresjon og full opptjeningshistorikk
- Poeng tjenes automatisk på kjøp, anmeldelser, refer-a-friend, og brukes ved checkout som rabatt eller gratis frakt
- Min-side har "Verv en venn" med personlig lenke, dele-knapper, og dobbel belønning ved konvertering
- Admin → Marked → Lojalitet lar drift sette opptjenings- og innløsnings-regler per tier
- Admin → Marked → Affiliates viser kommisjon per partner per periode og har utbetalings-flyt med org.nr/personnr og automatisk faktura-grunnlag
- Partner-portalen viser samme tall i sann tid

## Out of scope
- Bonus-rom og spillifisering utover progress-bar (egen senere bolk)
- Internasjonal kommisjons-skatt (norsk og svensk håndtering først)
- Multi-tier affiliate (sub-affiliate) — kun direkte partnere først

## Steps
1. **Datamodell** — Tabeller `loyalty_points` (kundeId, hendelse, poeng, balanse_etter), `loyalty_tiers` (config), `referrals` (kunde, ven, status, belønning), `affiliate_commissions` (partner, ordreId, beløp, status, utbetalt-i).
2. **Opptjenings-regler** — Engine som lytter på order_completed, review_submitted, referral_converted og legger til poeng. Config-redaktør i admin.
3. **Innløsnings-regler** — Checkout-extension som lar kunde bruke poeng som rabatt/gratis frakt, med konfigurerbare omregningsfaktorer.
4. **Min-side: lojalitet-vy** — Saldo, tier-progresjon, historikk, neste-tier-belønninger.
5. **Min-side: refer-a-friend** — Personlig dele-lenke, sosiale dele-knapper, status på vervede venner, dobbel belønning ved første kjøp.
6. **Affiliate-utbetaling** — Beregn månedlig kommisjons-grunnlag, generer utbetalings-rapport per partner, skap utgående faktura-grunnlag som kobler til regnskap.

## Relevant files
- `client/src/pages/min-side/MinSideApp.tsx`
- `client/src/pages/portal`
- `client/src/pages/partner`
- `server/routes/customer-portal.ts`
- `server/routes/admin-modules.ts`
- `server/services/segment-service.ts`
- `shared/schema/orders.ts`
- `shared/schema/admin-modules.ts`
- `shared/schema/marketing.ts`
- `client/src/pages/admin/_routes.ts`
