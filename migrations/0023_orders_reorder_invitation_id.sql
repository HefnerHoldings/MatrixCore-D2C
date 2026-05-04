-- Task #1106 — Direkte kobling mellom invitasjon og ordre.
--
-- Tidligere matchet `listAdminInvitations` brukte invitasjoner mot ordrer
-- ved å lete etter en (customerId, productId, sourceKind='reorder')-ordre
-- opprettet nærmest invitasjonens `usedAt`. Heuristikken kunne i sjeldne
-- tilfeller koble feil ordre. Vi lagrer derfor invitasjons-id-en
-- direkte på ordren i samme transaksjon som `confirmReorder` setter
-- `sourceKind='reorder'`.
--
-- Migrasjonen er idempotent slik at den kan kjøres flere ganger trygt
-- (f.eks. på en database hvor `db:push` allerede har opprettet
-- kolonnen).

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS reorder_invitation_id varchar;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_reorder_invitation_id_fkey'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT orders_reorder_invitation_id_fkey
      FOREIGN KEY (reorder_invitation_id)
      REFERENCES reorder_invitations(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS orders_reorder_invitation_idx
  ON orders (reorder_invitation_id);

-- Engangs-backfill via samme heuristikk som det gamle admin-API-et brukte:
-- for hver brukte invitasjon, finn (customerId, productId, sourceKind=
-- 'reorder')-ordren med createdAt nærmest usedAt og koble dem. Vi
-- skipper rader som allerede har en kobling, slik at gjenkjøringer er
-- trygge.
WITH ranked AS (
  SELECT
    inv.id           AS invitation_id,
    o.id             AS order_id,
    ROW_NUMBER() OVER (
      PARTITION BY inv.id
      ORDER BY ABS(EXTRACT(EPOCH FROM (o.created_at - inv.used_at)))
    ) AS rn
  FROM reorder_invitations inv
  JOIN orders o          ON o.customer_id = inv.customer_id
                        AND o.source_kind = 'reorder'
                        AND o.reorder_invitation_id IS NULL
  JOIN order_items oi    ON oi.order_id = o.id
                        AND oi.product_id = inv.product_id
  WHERE inv.used_at IS NOT NULL
)
UPDATE orders o
   SET reorder_invitation_id = r.invitation_id
  FROM ranked r
 WHERE r.rn = 1
   AND o.id = r.order_id
   AND o.reorder_invitation_id IS NULL;
