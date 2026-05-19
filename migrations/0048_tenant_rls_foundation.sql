-- Task #2867 — Row-Level Security foundation.
--
-- Speilet av `server/services/tenant-rls-ensure.ts`. Migrasjonen er
-- skrevet defensivt (IF NOT EXISTS, DROP+CREATE) slik at den kan
-- kjøres på prod uten å konflikte med ensure-funksjonen ved oppstart.
--
-- Permissive-mode by default: RLS aktiveres, men ikke FORCE — så
-- table-owner (matrixcore-rollen) bypasser policy. Skift til
-- `FORCE ROW LEVEL SECURITY` (via RLS_ENFORCED=true + restart, eller
-- manuelt) etter at alle ruter setter `app.current_tenant_id` i
-- transaksjonen.

-- 1. Mangler tenant_id på audit/comm-tabellene.
ALTER TABLE audit_logs           ADD COLUMN IF NOT EXISTS tenant_id varchar;
ALTER TABLE communication_logs   ADD COLUMN IF NOT EXISTS tenant_id varchar;

CREATE INDEX IF NOT EXISTS audit_logs_tenant_idx         ON audit_logs(tenant_id);
CREATE INDEX IF NOT EXISTS communication_logs_tenant_idx ON communication_logs(tenant_id);
CREATE INDEX IF NOT EXISTS orders_tenant_id_idx          ON orders(tenant_id);
CREATE INDEX IF NOT EXISTS customers_tenant_id_idx       ON customers(tenant_id);
CREATE INDEX IF NOT EXISTS dsar_requests_tenant_id_idx   ON dsar_requests(tenant_id);

-- 2. Policies. Felles mønster:
--   - tenant_id IS NULL                  → synlig (legacy/global)
--   - current_setting() = '*'            → platform-superadmin
--   - current_setting() = ''             → fallback (ikke satt — permissive)
--   - tenant_id = current_setting()      → samme tenant
DO $$
DECLARE
  t text;
  tables text[] := ARRAY['orders','customers','communication_logs','audit_logs','dsar_requests'];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_isolation', t);
    EXECUTE format($p$
      CREATE POLICY %I ON %I
      USING (
        tenant_id IS NULL
        OR current_setting('app.current_tenant_id', true) = '*'
        OR current_setting('app.current_tenant_id', true) = ''
        OR tenant_id = current_setting('app.current_tenant_id', true)
      )
      WITH CHECK (
        tenant_id IS NULL
        OR current_setting('app.current_tenant_id', true) = '*'
        OR current_setting('app.current_tenant_id', true) = ''
        OR tenant_id = current_setting('app.current_tenant_id', true)
      )
    $p$, t || '_tenant_isolation', t);

    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    -- FORCE styres av RLS_ENFORCED-flagget i ensure-funksjonen. La
    -- migrasjonen være permissive så kjøring på prod ikke endrer
    -- atferd uten eksplisitt operator-handling.
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
