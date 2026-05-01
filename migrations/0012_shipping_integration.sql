-- Task #611 — PostNord/Bring frakt-integrasjon.
--
-- Bakgrunn: Vi byttet ut stub-fraktlappen i customer-portal med en ekte
-- PostNord/Bring-bestilling og la til admin-endepunkt for utgående
-- forsendelser. For å vise sporings-URL og fraktlapp-PDF i admin/min-side
-- og for å aggregere riktig parcel-vekt fra produktdata trenger
-- `shipments` og `products` noen nye kolonner.
--
-- Migrasjonen er idempotent (ADD COLUMN IF NOT EXISTS) slik at den kan
-- kjøres trygt på databaser hvor `drizzle-kit push` allerede har lagt
-- til kolonnene under utvikling.

ALTER TABLE shipments
  ADD COLUMN IF NOT EXISTS tracking_url   text,
  ADD COLUMN IF NOT EXISTS label_url      text,
  ADD COLUMN IF NOT EXISTS label_id       text,
  ADD COLUMN IF NOT EXISTS service_code   text,
  ADD COLUMN IF NOT EXISTS weight_grams   integer;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS weight_grams           integer,
  ADD COLUMN IF NOT EXISTS length_cm              integer,
  ADD COLUMN IF NOT EXISTS width_cm               integer,
  ADD COLUMN IF NOT EXISTS height_cm              integer,
  ADD COLUMN IF NOT EXISTS shipping_service_code  text;
