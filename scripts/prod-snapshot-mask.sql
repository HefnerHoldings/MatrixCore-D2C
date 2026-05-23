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

-- communication_logs ------------------------------------------------------
-- Task #3135 — utgående/inngående e-post + SMS-payload. recipient_address
-- er NOT NULL i schema; vi maskerer alle rader uavhengig av kanal. Innhold
-- (subject/html/text) blankes til ren placeholder så fritekst-PII (navn,
-- ordre-nr, lenker, kunde-svar) ikke følger med shadow-DB-en. metadata er
-- jsonb og kan inneholde Resend/Twilio-response med mottaker-felter —
-- normaliseres til tomt objekt når satt.
UPDATE communication_logs
SET
  recipient_address = CASE
    WHEN channel = 'sms' THEN '+4700' || lpad((abs(hashtext(id)) % 100000000)::text, 8, '0')
    ELSE 'masked-' || id || '@example.invalid'
  END,
  recipient_name = CASE
    WHEN recipient_name IS NULL THEN NULL
    ELSE 'Maskert mottaker'
  END,
  sender_address = CASE
    WHEN sender_address IS NULL THEN NULL
    WHEN channel = 'sms' THEN '+4700' || lpad((abs(hashtext('sender:' || id)) % 100000000)::text, 8, '0')
    ELSE 'masked-sender@example.invalid'
  END,
  subject = CASE WHEN subject IS NULL THEN NULL ELSE 'Maskert emne' END,
  html_content = CASE WHEN html_content IS NULL THEN NULL ELSE '<p>Maskert innhold</p>' END,
  text_content = CASE WHEN text_content IS NULL THEN NULL ELSE 'Maskert innhold' END,
  error_message = CASE WHEN error_message IS NULL THEN NULL ELSE 'Maskert feilmelding' END,
  metadata = CASE WHEN metadata IS NULL THEN NULL ELSE '{}'::jsonb END;

-- invoices ----------------------------------------------------------------
-- Task #3135 — faktura-snapshot. PII-feltene på `invoices` er org-nummer
-- på B2B-mottaker og fritekst-notater (kan inneholde mottaker-navn /
-- adresse i klartekst). PDF-en selv (pdf_url) peker til object-storage som
-- ekskluderes av snapshot-jobben; her tømmes bare DB-feltene.
UPDATE invoices
SET
  customer_org_number = CASE
    WHEN customer_org_number IS NULL THEN NULL
    ELSE lpad((abs(hashtext(id)) % 1000000000)::text, 9, '0')
  END,
  notes = CASE WHEN notes IS NULL THEN NULL ELSE 'Maskert notat' END;

-- invoice_extra: free_text_note og void_reason kan inneholde mottaker-
-- referanser i fritekst.
UPDATE invoice_extra
SET
  free_text_note = CASE WHEN free_text_note IS NULL THEN NULL ELSE 'Maskert notat' END,
  void_reason = CASE WHEN void_reason IS NULL THEN NULL ELSE 'Maskert grunn' END;

-- sales_offers ------------------------------------------------------------
-- Task #3135 — B2B-tilbud med snapshot av kontakt-info. customer_name er
-- NOT NULL; resten er nullable og maskeres bare når satt. notes/
-- internal_notes er fritekst og blankes til placeholder.
UPDATE sales_offers
SET
  customer_name = 'Maskert Kunde-' || substr(id, 1, 8),
  customer_email = CASE
    WHEN customer_email IS NULL THEN NULL
    ELSE 'masked-' || id || '@example.invalid'
  END,
  customer_phone = CASE
    WHEN customer_phone IS NULL THEN NULL
    ELSE '+4700' || lpad((abs(hashtext(id)) % 100000000)::text, 8, '0')
  END,
  customer_company_name = CASE
    WHEN customer_company_name IS NULL THEN NULL
    ELSE 'Maskert Firma ' || substr(id, 1, 8)
  END,
  customer_org_number = CASE
    WHEN customer_org_number IS NULL THEN NULL
    ELSE lpad((abs(hashtext(id)) % 1000000000)::text, 9, '0')
  END,
  customer_address = CASE
    WHEN customer_address IS NULL THEN NULL
    ELSE 'Maskert vei ' || substr(id, 1, 4)
  END,
  customer_zip_code = CASE WHEN customer_zip_code IS NULL THEN NULL ELSE '0000' END,
  customer_city = CASE WHEN customer_city IS NULL THEN NULL ELSE 'Maskert by' END,
  notes = CASE WHEN notes IS NULL THEN NULL ELSE 'Maskert notat' END,
  internal_notes = CASE WHEN internal_notes IS NULL THEN NULL ELSE 'Maskert intern notat' END;

-- dsar_requests -----------------------------------------------------------
-- Task #3135 — GDPR-forespørsler inneholder snapshot av kunde-kontakt
-- (email/phone) som overlever sletting av kunden, pluss fritekst i
-- admin_note/reject_reason og full audit-payload i jsonb. audit_payload
-- inneholder typisk eksportert/slettet kundedata — tømmes til tomt objekt.
UPDATE dsar_requests
SET
  email = CASE
    WHEN email IS NULL THEN NULL
    ELSE 'masked-' || id || '@example.invalid'
  END,
  phone = CASE
    WHEN phone IS NULL THEN NULL
    ELSE '+4700' || lpad((abs(hashtext(id)) % 100000000)::text, 8, '0')
  END,
  admin_note = CASE WHEN admin_note IS NULL THEN NULL ELSE 'Maskert notat' END,
  reject_reason = CASE WHEN reject_reason IS NULL THEN NULL ELSE 'Maskert grunn' END,
  audit_payload = CASE WHEN audit_payload IS NULL THEN NULL ELSE '{}'::jsonb END;

COMMIT;
