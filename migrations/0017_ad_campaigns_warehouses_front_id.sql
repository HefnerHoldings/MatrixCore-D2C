-- Task #717 — Knytt annonse-kampanjer og lager til riktig front så natt-
-- rapporten kan splitte tall per partner.
--
-- Inntil nå manglet `ad_campaigns` og `warehouses` en eksplisitt front-
-- kobling, så alle ad-studio render-jobber og lagre ble tilskrevet
-- default-fronten i `processDailyNightReport`. Resultatet var tomme
-- "Annonser"- og "Lager"-seksjoner i partner-rapportene.
--
-- Migrasjonen er idempotent — kjøres trygt på databaser hvor
-- `drizzle-kit push` (eller `ensureInventoryExtTables`) allerede har
-- lagt til kolonnene under utvikling.
--
-- Merk: `warehouses` opprettes ikke av tidligere SQL-migrasjoner; den
-- bygges dynamisk av `ensureInventoryExtTables()` ved oppstart (se
-- `server/services/inventory-ext-ensure.ts`). For å være trygg på en
-- fersk DB-pipeline guarder vi alle warehouse-setninger med IF EXISTS;
-- runtime-ensure-veien legger til samme FK uansett.

-- ad_campaigns.front_id (FK -> fronts.id, ON DELETE SET NULL).
ALTER TABLE ad_campaigns
  ADD COLUMN IF NOT EXISTS front_id VARCHAR;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'ad_campaigns'
      AND constraint_name = 'ad_campaigns_front_id_fronts_id_fk'
  ) THEN
    ALTER TABLE ad_campaigns
      ADD CONSTRAINT ad_campaigns_front_id_fronts_id_fk
      FOREIGN KEY (front_id) REFERENCES fronts(id) ON DELETE SET NULL;
  END IF;
END$$;

CREATE INDEX IF NOT EXISTS ad_campaigns_front_idx ON ad_campaigns (front_id);

-- Backfill ad_campaigns: alle eksisterende rader tilskrives default-
-- fronten siden vi ikke har bedre signaler å mappe på (kampanjer har
-- ikke konsistent partner-id og artikler har ikke front_id heller).
-- Dette matcher den gjeldende rapporterings-adferden — alt ble
-- tilskrevet default-fronten før migrasjonen — og kan endres manuelt
-- eller via fremtidige UI-flater (se follow-up #726/#727).
UPDATE ad_campaigns
   SET front_id = (SELECT id FROM fronts WHERE is_default = TRUE LIMIT 1)
 WHERE front_id IS NULL;

-- warehouses.front_id — guard hele blokken siden tabellen kan mangle
-- på en fersk DB der ensureInventoryExtTables() ikke har kjørt enda.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'warehouses'
  ) THEN
    EXECUTE 'ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS front_id VARCHAR';

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.table_constraints
      WHERE table_name = 'warehouses'
        AND constraint_name = 'warehouses_front_id_fronts_id_fk'
    ) THEN
      EXECUTE 'ALTER TABLE warehouses
                 ADD CONSTRAINT warehouses_front_id_fronts_id_fk
                 FOREIGN KEY (front_id) REFERENCES fronts(id) ON DELETE SET NULL';
    END IF;

    EXECUTE 'CREATE INDEX IF NOT EXISTS warehouses_front_idx ON warehouses (front_id)';

    EXECUTE 'UPDATE warehouses
                SET front_id = (SELECT id FROM fronts WHERE is_default = TRUE LIMIT 1)
              WHERE front_id IS NULL';
  END IF;
END$$;
