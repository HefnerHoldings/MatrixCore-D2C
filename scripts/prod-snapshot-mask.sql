-- Task #3132 — Felt-nivå PII-maskering for shadow-DB-en.
--
-- Kjøres av `scripts/refresh-shadow-from-snapshot.sh` etter `pg_restore`
-- når `PROD_SNAPSHOT_MASK_SQL=scripts/prod-snapshot-mask.sql` er satt.
-- Snapshot-jobben (#3116) ekskluderer hemmelighets-tabeller helt; denne
-- fila tar PII som ikke fjernes ved exclude-table-data: kunde-emails,
-- telefon, navn, adresse, org.nr.
--
-- Idempotens: hver UPDATE skriver en deterministisk verdi som er en ren
-- funksjon av rad-id. Re-kjøring gir samme resultat uten å feile.
-- UNIQUE-constraint-en på `customers.phone` håndteres ved at vi deriverer
-- nummeret fra `abs(hashtext(id))` — kollisjons-risiko forsvinnende liten
-- i praksis, og deterministisk pr. rad.
--
-- Vi setter `ON_ERROR_STOP=1` i refresh-skriptet, så hvis en kolonne
-- mangler i shadow-DB-en (f.eks. eldre snapshot) vil hele kjøringen
-- avbryte. Det er ønsket — bedre å feile enn å la PII forbli i klartekst.

BEGIN;

-- customers ---------------------------------------------------------------
UPDATE customers
SET
  email = 'masked-' || id || '@example.invalid',
  phone = '+4700' || lpad((abs(hashtext(id)) % 100000000)::text, 8, '0'),
  first_name = 'Maskert',
  last_name = 'Kunde-' || substr(id, 1, 8),
  company_name = CASE
    WHEN company_name IS NULL THEN NULL
    ELSE 'Maskert Firma ' || substr(id, 1, 8)
  END,
  org_number = CASE
    WHEN org_number IS NULL THEN NULL
    ELSE lpad((abs(hashtext(id)) % 1000000000)::text, 9, '0')
  END;

-- orders ------------------------------------------------------------------
-- MERK: `orders` har INGEN `updated_at`-kolonne (kritisk konvensjon).
UPDATE orders
SET
  email = 'masked-' || id || '@example.invalid',
  phone = '+4700' || lpad((abs(hashtext(id)) % 100000000)::text, 8, '0'),
  first_name = 'Maskert',
  last_name = 'Ordre-' || substr(id, 1, 8),
  address = 'Maskert vei ' || substr(id, 1, 4),
  zip_code = '0000',
  city = 'Maskert by',
  ip_address = CASE WHEN ip_address IS NULL THEN NULL ELSE '0.0.0.0' END,
  user_agent = CASE WHEN user_agent IS NULL THEN NULL ELSE 'masked' END,
  org_number = CASE
    WHEN org_number IS NULL THEN NULL
    ELSE lpad((abs(hashtext(id)) % 1000000000)::text, 9, '0')
  END;

-- customer_addresses ------------------------------------------------------
-- Adresser tilhørende kunder lever i egen tabell. Indeksene
-- (`customer_addresses_hash_idx` m.fl.) er ikke UNIQUE, så vi kan trygt
-- skrive samme placeholder over alle rader.
UPDATE customer_addresses
SET
  address = 'Maskert vei ' || substr(id, 1, 4),
  zip_code = '0000',
  city = 'Maskert by',
  phone = '+4700' || lpad((abs(hashtext(id)) % 100000000)::text, 8, '0'),
  normalized_address = CASE
    WHEN normalized_address IS NULL THEN NULL
    ELSE 'maskert vei ' || substr(id, 1, 4)
  END;

COMMIT;
