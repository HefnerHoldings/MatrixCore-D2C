-- Betakaroten.plus API Seed Data
-- Eksempeldata for testing av External API v1

-- Opprett en test API-nøkkel (hash av "btk_test1234_abcdefghijklmnopqrstuvwxyz123456")
-- MERK: I produksjon bør du bruke admin-panelet for å opprette API-nøkler
INSERT INTO api_keys (id, name, key_hash, key_prefix, permissions, rate_limit, is_active, created_at)
VALUES (
  'test-api-key-1',
  'Test Integrasjon',
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', -- Eksempel hash
  'btk_test1234',
  ARRAY['*'],
  1000,
  true,
  NOW()
) ON CONFLICT (id) DO NOTHING;

-- Opprett en eksempel webhook
INSERT INTO webhooks (id, name, url, secret, events, is_active, created_at)
VALUES (
  'test-webhook-1',
  'Test Webhook',
  'https://webhook.site/your-test-url',
  'test_webhook_secret_12345',
  ARRAY['order.created', 'article.published'],
  true,
  NOW()
) ON CONFLICT (id) DO NOTHING;

-- Opprett en eksempel side
INSERT INTO sites (id, name, display_name, site_type, base_url, theme_color, is_active, created_at, updated_at)
VALUES (
  'site-betakaroten-plus',
  'Betakaroten.plus',
  'Betakaroten Plus',
  'woocommerce',
  'https://betakaroten.plus',
  '#D4A574',
  true,
  NOW(),
  NOW()
) ON CONFLICT (id) DO NOTHING;

-- Eksempel på å opprette en API-nøkkel med begrensede tillatelser
INSERT INTO api_keys (id, name, key_hash, key_prefix, permissions, rate_limit, is_active, created_at)
VALUES (
  'readonly-api-key',
  'Les-kun Integrasjon',
  'readonly_hash_example',
  'btk_readonly',
  ARRAY['analytics:read', 'orders:read', 'content:read'],
  500,
  true,
  NOW()
) ON CONFLICT (id) DO NOTHING;

-- Vis opprettede poster
SELECT 'API Keys:' AS info;
SELECT id, name, key_prefix, permissions, is_active FROM api_keys;

SELECT 'Webhooks:' AS info;
SELECT id, name, url, events, is_active FROM webhooks;

SELECT 'Sites:' AS info;
SELECT id, name, display_name, base_url, is_active FROM sites;
