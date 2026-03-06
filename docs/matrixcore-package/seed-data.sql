-- ============================================================================
-- MatrixCORE Seed Data — Comprehensive baseline for a fresh database
-- Run this AFTER Drizzle migrations have created all tables.
-- All monetary values are in NOK (kroner, integers).
-- ============================================================================

BEGIN;

-- ──────────────────────────────────────────────────────────────────────────────
-- 1. Admin user (superadmin)
-- Password: hashed "admin123" with bcrypt — replace in production!
-- The app also seeds via ADMIN_USERNAME / ADMIN_PASSWORD env vars at boot.
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO users (id, username, email, password, role, display_name, active)
VALUES (
  'seed-superadmin-001',
  'admin@matrixcore.no',
  'admin@matrixcore.no',
  '$2a$12$LJ3m4yv3Gp1k7a6QjKdOYOQz0h0W0NpF3vX2Pq8R5tUwY1sZ9xG2y',
  'superadmin',
  'Super Admin',
  true
)
ON CONFLICT (email) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 2. Categories
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO categories (id, name, slug, description, sort_order, show_in_nav, meta_title, meta_description, template)
VALUES
  ('cat-hudpleie',   'Hudpleie',   'hudpleie',   'Alt om hudpleie, rutiner og produkter for vakrere hud',           1, true, 'Hudpleie — Royal Tan Magasin',       'Les våre beste tips for hudpleie, rutiner og ingredienser som gir resultater.',        'default'),
  ('cat-forskning',  'Forskning',  'forskning',  'Vitenskapelig dokumentasjon og studier bak ingrediensene',        2, true, 'Forskning — Royal Tan Magasin',      'Forskning og vitenskap bak betakaroten, kollagen og andre aktive ingredienser.',       'default'),
  ('cat-ernaering',  'Ernæring',   'ernaering',  'Kosthold, næringsstoffer og mat for vakrere hud og hår',         3, true, 'Ernæring — Royal Tan Magasin',       'Lær hvilke næringsstoffer, vitaminer og mineraler som gir glødende hud innenfra.',    'default'),
  ('cat-livsstil',   'Livsstil',   'livsstil',   'Livsstil, trening og vaner for et sunnere og vakrere utseende',  4, true, 'Livsstil — Royal Tan Magasin',       'Livsstilstips for bedre hud, hår og generell velvære.',                                'default'),
  ('cat-solbrun',    'Solbrun',    'solbrun',    'Solbruning, selvbruning og naturlig glød uten solskader',        5, true, 'Solbrun — Royal Tan Magasin',        'Alt om naturlig solbruning, betakaroten og trygg glød uten UV-skader.',               'default'),
  ('cat-ingredienser', 'Ingredienser', 'ingredienser', 'Dybdedykk i de aktive ingrediensene i Royal Tan',         6, true, 'Ingredienser — Royal Tan Magasin',   'Lær alt om betakaroten, kollagen, kobber, sink og de andre aktive ingrediensene.',     'default'),
  ('cat-kundehistorier', 'Kundehistorier', 'kundehistorier', 'Ekte historier fra Royal Tan-brukere',              7, true, 'Kundehistorier — Royal Tan Magasin', 'Les ekte historier og resultater fra Royal Tan-brukere.',                              'default'),
  ('cat-nyheter',    'Nyheter',    'nyheter',    'Produktnyheter, oppdateringer og lanseringer',                    8, false, 'Nyheter — Royal Tan',                'Siste nytt fra Royal Tan — nye produkter, oppdateringer og lanseringer.',              'default')
ON CONFLICT (slug) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 3. Pipeline settings (default content pipeline config)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO pipeline_settings (
  id, articles_per_week, focus_keywords, focus_topics,
  default_tone, default_audience, default_length,
  auto_generate_proposals, style_guide, publish_days,
  category_distribution, reviewer_email, reviewer_name,
  brand_mention_level, image_preference, max_revision_rounds,
  generation_hour, days_before_publish, research_enabled,
  research_frequency, pillar_frequency, content_phase
)
VALUES (
  'pipeline-default',
  3,
  'betakaroten,solbrun uten sol,naturlig glød,hudpleie innenfra,kollagen tilskudd,betakaroten dosering,solbrun tilskudd,antioksidanter hud',
  'Betakaroten og naturlig glød,Kollagen for hud,Kosttilskudd for hår og negler,Solbeskyttelse innenfra,Ernæring for vakker hud',
  'informativ',
  'Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet',
  'medium',
  true,
  'Skriv i en varm, troverdig og informativ tone. Bruk norsk bokmål. Referer til forskning der det er mulig. Unngå hardselg — la fakta og brukernes erfaringer tale for seg. Brand (Royal Tan) kan nevnes subtilt 1-2 ganger i artikkelen.',
  'mandag,onsdag,fredag',
  '{"hudpleie":25,"forskning":20,"ernaering":20,"livsstil":15,"solbrun":10,"ingredienser":10}',
  'redaktor@matrixcore.no',
  'Redaktør',
  'subtle',
  'ai_generated',
  3,
  6,
  3,
  true,
  1,
  2,
  'mofu'
)
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 4. Sample keyword suggestions
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO keyword_suggestions (id, keyword, search_volume, difficulty, trend, suggested, used, relevance_score, category_id, search_intent, estimated_traffic, is_long_tail, source, approved)
VALUES
  ('kw-001', 'betakaroten tilskudd',       2400, 35, 'rising',  true, false, 92, 'cat-ingredienser', 'commercial',     1200, false, 'ai_generated', true),
  ('kw-002', 'naturlig solbrun uten sol',   1800, 28, 'rising',  true, false, 95, 'cat-solbrun',      'informational',   900, true,  'ai_generated', true),
  ('kw-003', 'kollagen for hud',            3200, 42, 'stable',  true, false, 88, 'cat-hudpleie',     'informational',  1600, false, 'ai_generated', true),
  ('kw-004', 'betakaroten dosering',         880, 22, 'rising',  true, false, 90, 'cat-forskning',    'informational',   440, true,  'ai_generated', true),
  ('kw-005', 'antioksidanter i mat',        1400, 38, 'stable',  true, false, 75, 'cat-ernaering',    'informational',   700, false, 'ai_generated', true),
  ('kw-006', 'kobber for hud og hår',        520, 18, 'rising',  true, false, 82, 'cat-ingredienser', 'informational',   260, true,  'ai_generated', false),
  ('kw-007', 'biotin for negler',           1600, 34, 'stable',  true, false, 78, 'cat-ernaering',    'commercial',      800, false, 'ai_generated', false),
  ('kw-008', 'selvbruning vs betakaroten',   320, 15, 'rising',  true, false, 96, 'cat-solbrun',      'comparison',      160, true,  'ai_generated', true),
  ('kw-009', 'hudpleie rutine morgen',      2800, 45, 'stable',  true, false, 70, 'cat-hudpleie',     'informational',  1400, false, 'ai_generated', false),
  ('kw-010', 'sink for akne',              1200, 30, 'stable',  true, false, 72, 'cat-ingredienser', 'informational',   600, false, 'ai_generated', false),
  ('kw-011', 'vitamin c for hud',           4200, 52, 'stable',  true, false, 80, 'cat-ingredienser', 'informational',  2100, false, 'ai_generated', false),
  ('kw-012', 'glødende hud tips',            960, 25, 'rising',  true, false, 88, 'cat-livsstil',     'informational',   480, true,  'ai_generated', true)
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 5. Sample content plan (current month)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO content_plans (id, month, year, status, total_articles, notes)
VALUES (
  'plan-current',
  EXTRACT(MONTH FROM NOW())::int,
  EXTRACT(YEAR FROM NOW())::int,
  'active',
  12,
  'Automatisk generert innholdsplan for inneværende måned'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO content_plan_items (id, plan_id, keyword_id, search_phrase, category_id, publish_date, day_of_week, status, track, estimated_volume, estimated_traffic, competition, relevance_score, search_intent, notes)
VALUES
  ('cpi-001', 'plan-current', 'kw-001', 'betakaroten tilskudd',       'cat-ingredienser', NOW() + INTERVAL '2 days',  'mandag',  'planned', 'pillar',    2400, 1200, 'medium', 92, 'commercial',     'Pillar-artikkel om betakaroten'),
  ('cpi-002', 'plan-current', 'kw-002', 'naturlig solbrun uten sol',   'cat-solbrun',      NOW() + INTERVAL '4 days',  'onsdag',  'planned', 'support',   1800,  900, 'low',    95, 'informational',  'Support-artikkel solbruning uten sol'),
  ('cpi-003', 'plan-current', 'kw-003', 'kollagen for hud',            'cat-hudpleie',     NOW() + INTERVAL '6 days',  'fredag',  'planned', 'pillar',    3200, 1600, 'high',   88, 'informational',  'Pillar-artikkel kollagen'),
  ('cpi-004', 'plan-current', 'kw-004', 'betakaroten dosering',        'cat-forskning',    NOW() + INTERVAL '9 days',  'mandag',  'planned', 'support',    880,  440, 'low',    90, 'informational',  'Doseringguide betakaroten'),
  ('cpi-005', 'plan-current', 'kw-005', 'antioksidanter i mat',        'cat-ernaering',    NOW() + INTERVAL '11 days', 'onsdag',  'planned', 'support',   1400,  700, 'medium', 75, 'informational',  'Ernæringsartikkel antioksidanter'),
  ('cpi-006', 'plan-current', 'kw-012', 'glødende hud tips',           'cat-livsstil',     NOW() + INTERVAL '13 days', 'fredag',  'planned', 'support',    960,  480, 'low',    88, 'informational',  'Livsstilstips glødende hud'),
  ('cpi-007', 'plan-current', 'kw-008', 'selvbruning vs betakaroten',  'cat-solbrun',      NOW() + INTERVAL '16 days', 'mandag',  'planned', 'pillar',     320,  160, 'low',    96, 'comparison',     'Sammenligning selvbruning vs betakaroten'),
  ('cpi-008', 'plan-current', 'kw-006', 'kobber for hud og hår',       'cat-ingredienser', NOW() + INTERVAL '18 days', 'onsdag',  'planned', 'support',    520,  260, 'low',    82, 'informational',  'Ingrediensartikkel kobber')
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 6. Product economics
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO product_economics (product_name, product_slug, intro_price, monthly_price, shipping_cost_intro, shipping_cost_recurring, cogs_per_unit, platform_fee_percent, expected_retention_months, notes)
VALUES
  ('Royal Tan',   'royal-tan',   179, 299, 49, 0, 45, 3.5, 5, 'Hovedprodukt — betakaroten-abonnement'),
  ('OptiSleep',   'optisleep',   199, 349, 49, 0, 52, 3.5, 4, 'Søvn-supplement med melatonin og magnesium'),
  ('Royal Beauty', 'royal-beauty', 199, 329, 49, 0, 48, 3.5, 5, 'Kollagen + biotin skjønnhetsprodukt')
ON CONFLICT (product_slug) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 7. Dashboard goals
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO dashboard_goals (id, name, metric, target_value, current_value, period, active, description, category, ai_suggested,
  milestones, tactics)
VALUES
  (
    'goal-monthly-revenue',
    'Månedlig omsetning',
    'revenue',
    150000,
    0,
    'monthly',
    true,
    'Mål for total månedlig omsetning fra alle kanaler',
    'revenue',
    false,
    '[{"value":50000,"label":"50K","reached":false},{"value":100000,"label":"100K","reached":false},{"value":150000,"label":"150K","reached":false}]',
    '[{"title":"Øk Meta-budsjett","description":"Skalér Meta-annonser til 500 kr/dag","status":"planned","priority":"high"},{"title":"Optimaliser landingssider","description":"A/B-test hero-seksjonen","status":"planned","priority":"medium"}]'
  ),
  (
    'goal-monthly-orders',
    'Månedlige ordrer',
    'orders',
    500,
    0,
    'monthly',
    true,
    'Mål for antall nye ordrer per måned',
    'orders',
    false,
    '[{"value":100,"label":"100 ordrer","reached":false},{"value":250,"label":"250 ordrer","reached":false},{"value":500,"label":"500 ordrer","reached":false}]',
    '[{"title":"Retargeting-kampanje","description":"Sett opp retargeting for besøkende som ikke konverterer","status":"planned","priority":"high"}]'
  ),
  (
    'goal-organic-traffic',
    'Organisk trafikk',
    'organic_sessions',
    10000,
    0,
    'monthly',
    true,
    'Mål for månedlige organiske besøk fra søkemotorer',
    'traffic',
    true,
    '[{"value":2500,"label":"2.5K","reached":false},{"value":5000,"label":"5K","reached":false},{"value":10000,"label":"10K","reached":false}]',
    '[{"title":"Publiser 12 artikler/mnd","description":"Følg innholdsplanen med 3 artikler per uke","status":"in_progress","priority":"high"},{"title":"Intern-lenking","description":"Sørg for minst 3 interne lenker per artikkel","status":"planned","priority":"medium"}]'
  ),
  (
    'goal-conversion-rate',
    'Konverteringsrate',
    'conversion_rate',
    3.5,
    0,
    'monthly',
    true,
    'Mål for konverteringsrate fra besøk til bestilling',
    'conversion',
    true,
    '[{"value":1.5,"label":"1.5%","reached":false},{"value":2.5,"label":"2.5%","reached":false},{"value":3.5,"label":"3.5%","reached":false}]',
    '[{"title":"Exit-intent chat","description":"Aktiver AI-drevet exit-intent chat for å fange opp avhoppere","status":"active","priority":"high"}]'
  )
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 8. Marketing knowledge base entries
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO marketing_knowledge_base (category, title, content, source, tags, confidence, is_active, hypothesis_status)
VALUES
  ('best_practice', 'Video-ads konverterer bedre for Royal Tan',
   'Basert på initial testing viser video-annonser 30-50% høyere CTR enn statiske bilder for Royal Tan på Meta.',
   'internal_data', ARRAY['video', 'meta', 'creative'], 0.7, true, 'untested'),

  ('hypothesis', 'Sommerklar-vinkling fungerer best i april-juni',
   'Hypotese: "Sommerklar"-messaging vil ha høyere CR i april-juni pga. sesongmessig relevans.',
   'ai_analysis', ARRAY['sesong', 'messaging', 'timing'], 0.5, true, 'untested'),

  ('market_trend', 'Betakaroten-markedet vokser i Norden',
   'Interesse for naturlige kosttilskudd og "glow from within"-produkter vokser med 15% YoY i Norden.',
   'web_research', ARRAY['marked', 'vekst', 'norden'], 0.8, true, NULL),

  ('internal_learning', 'Fri frakt øker konvertering med ~20%',
   'Basert på historiske data: ordrer med fri frakt har ca. 20% høyere konverteringsrate.',
   'internal_data', ARRAY['frakt', 'konvertering', 'pris'], 0.75, true, 'confirmed'),

  ('theory', 'Tre-stegs kjøpsreise for Royal Tan',
   'Typisk kjøper besøker 2-3 ganger over 3-7 dager. Første besøk: informasjon. Andre: ingredienser/vitenskap. Tredje: bestilling.',
   'ai_analysis', ARRAY['kjøpsreise', 'atferd', 'konvertering'], 0.65, true, NULL),

  ('best_practice', 'Sosial proof øker tillit',
   'Annonser som inkluderer ekte kundebilder og omtaler har 25% lavere CPA enn rene produktbilder.',
   'internal_data', ARRAY['sosial_proof', 'creative', 'cpa'], 0.72, true, 'confirmed'),

  ('market_trend', 'Ingrediens-transparens er forventet',
   'Forbrukere forventer full transparens om ingredienser og dosering. Produkter som viser dette tydelig konverterer bedre.',
   'web_research', ARRAY['transparens', 'ingredienser', 'tillit'], 0.8, true, NULL),

  ('internal_learning', 'Morgenkjøpere har høyere LTV',
   'Kunder som bestiller mellom 06-10 har 15% høyere gjennomsnittlig abonnementslengde enn resten.',
   'internal_data', ARRAY['tidspunkt', 'ltv', 'kunde'], 0.6, true, 'untested'),

  ('best_practice', 'Retargeting via artikler',
   'Besøkende som leser minst 2 artikler før kjøp har 40% lavere churn-rate enn de som kjøper direkte fra annonse.',
   'internal_data', ARRAY['retargeting', 'innhold', 'churn'], 0.68, true, NULL),

  ('hypothesis', 'TikTok kan fungere for yngre segment',
   'TikTok viser voksende interesse for beauty/wellness i Norge. Demografien 18-30 kan nås kostnadseffektivt.',
   'ai_analysis', ARRAY['tiktok', 'kanal', 'demografisk'], 0.45, true, 'untested')
ON CONFLICT DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 9. Marketing experiments
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO marketing_experiments (name, description, status, product_slug, platforms, landing_pages, ad_types, weekly_budget, total_budget, utm_campaign, planned_duration_weeks, goal_description, goal_metric, goal_target, created_by)
VALUES
  (
    'Solklar LP vs Standard',
    'Teste om /lp/solklar konverterer bedre enn / for Meta-trafikk',
    'planned',
    'royal-tan',
    ARRAY['meta'],
    ARRAY['/', '/lp/solklar'],
    ARRAY['image', 'video'],
    1000,
    4000,
    'exp_solklar-vs-standard_test1',
    4,
    'Finne beste landingsside for Meta-kampanjer',
    'conversion_rate',
    3.0,
    'human'
  ),
  (
    'Video vs Bilde — Meta',
    'Sammenligne video-annonser mot statiske bilder på Meta for Royal Tan',
    'planned',
    'royal-tan',
    ARRAY['meta'],
    ARRAY['/lp/naturlig-glod'],
    ARRAY['image', 'video'],
    800,
    3200,
    'exp_video-vs-bilde_meta',
    4,
    'Bekrefte om video gir lavere CPA enn bilder',
    'cpa',
    150.0,
    'human'
  )
ON CONFLICT DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 10. AI strategy proposals
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO ai_strategy_proposals (proposal_type, title, rationale, proposed_action, supporting_evidence, priority, status, proposed_by)
VALUES
  (
    'new_experiment',
    'Test TikTok som ny kanal',
    'Basert på markedstrender viser TikTok voksende interesse for helse/beauty-produkter i Norden. Demografien matcher Royal Tan (kvinner 25-45). Foreslår å teste med lavt budsjett (500kr/uke) i 4 uker.',
    '{"type": "experiment", "name": "TikTok kanal-test", "platforms": ["tiktok"], "landingPages": ["/lp/naturlig-glod", "/lp/tilbud"], "adTypes": ["video"], "weeklyBudget": 500, "durationWeeks": 4}',
    '{"kbEntries": [3], "reasoning": "Markedstrend + demografimatch + lavrisiko budsjett"}',
    'medium',
    'proposed',
    'ai_strategist'
  ),
  (
    'budget_reallocation',
    'Øk Meta-budsjett for video-annonser',
    'Video-annonser viser konsekvent 30-50% høyere CTR. Foreslår å flytte 20% av budsjett fra statiske bilder til video.',
    '{"type": "budget_change", "from": "static_images", "to": "video", "percentage": 20}',
    '{"kbEntries": [1, 6], "reasoning": "Historisk CTR-data + sosial proof-effekt"}',
    'high',
    'proposed',
    'ai_strategist'
  )
ON CONFLICT DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 11. Sample article templates
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO article_templates (id, name, description, content, is_default)
VALUES
  (
    'tpl-standard',
    'Standard artikkel',
    'Standardmal for informative artikler med intro, hoveddel og konklusjon',
    '<h2>Introduksjon</h2><p>[Skriv en engasjerende introduksjon som fanger leserens oppmerksomhet]</p><h2>Hoveddel</h2><p>[Hovedinnholdet med underoverskrifter og fakta]</p><h2>Konklusjon</h2><p>[Oppsummer nøkkelpunktene]</p>',
    true
  ),
  (
    'tpl-listicle',
    'Listicle',
    'Listet format med nummererte punkter — populært for tips-artikler',
    '<h2>[Tittel: X tips/grunner/måter…]</h2><p>[Kort intro]</p><h3>1. [Punkt 1]</h3><p>[Beskrivelse]</p><h3>2. [Punkt 2]</h3><p>[Beskrivelse]</p><h3>3. [Punkt 3]</h3><p>[Beskrivelse]</p><h2>Oppsummering</h2><p>[Sammendrag]</p>',
    false
  ),
  (
    'tpl-guide',
    'Dybdeguide',
    'Lang, detaljert guide med innholdsfortegnelse og FAQ',
    '<h2>Innledning</h2><p>[Hva guiden dekker og hvem den er for]</p><h2>Bakgrunn</h2><p>[Kontekst og grunnleggende info]</p><h2>Steg-for-steg</h2><p>[Detaljert veiledning]</p><h2>Ofte stilte spørsmål</h2><p>[FAQ-seksjon]</p><h2>Konklusjon</h2><p>[Oppsummering og neste steg]</p>',
    false
  ),
  (
    'tpl-comparison',
    'Sammenligning',
    'Mal for sammenligningsartikler med tabeller og vurderinger',
    '<h2>[Produkt A vs Produkt B]</h2><p>[Intro om hva som sammenlignes]</p><h2>Oversikt</h2><table><tr><th>Egenskap</th><th>A</th><th>B</th></tr></table><h2>Detaljert sammenligning</h2><p>[Analyse]</p><h2>Vår vurdering</h2><p>[Konklusjon]</p>',
    false
  )
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 12. Sample content schedule (weekly automatic generation)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO content_schedules (id, name, description, frequency, cron_expression, category_ids, keywords, target_audience, tone, article_length, generate_image, publish_immediately, max_articles_per_run, is_active, next_run_at)
VALUES (
  'sched-weekly',
  'Ukentlig artikkelproduksjon',
  'Genererer 3 artikler per uke basert på godkjente nøkkelord',
  'custom',
  '0 6 * * 1,3,5',
  'cat-hudpleie,cat-forskning,cat-ernaering,cat-livsstil,cat-solbrun,cat-ingredienser',
  'betakaroten,kollagen,naturlig glød,hudpleie innenfra,antioksidanter',
  'Norske kvinner 25-55 år',
  'informativ',
  'medium',
  true,
  false,
  1,
  true,
  (NOW() + INTERVAL '1 day')::timestamp
)
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 13. Sample dashboard settings
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO dashboard_settings (id, key, value)
VALUES
  ('ds-currency', 'currency', '"NOK"'),
  ('ds-timezone', 'timezone', '"Europe/Oslo"'),
  ('ds-conversion-window', 'conversion_window_hours', '48'),
  ('ds-fraud-threshold', 'fraud_auto_hold_threshold', '70'),
  ('ds-delayed-purchase-minutes', 'delayed_purchase_minutes', '45')
ON CONFLICT (key) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 14. AI feedback rules (learned style preferences)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO ai_feedback_rules (id, rule, rule_type, category, weight, is_active)
VALUES
  ('afr-001', 'Bruk norsk bokmål, ikke nynorsk', 'language', 'general', 10, true),
  ('afr-002', 'Unngå overbruk av utropstegn', 'style', 'tone', 7, true),
  ('afr-003', 'Skriv korte avsnitt (maks 3-4 setninger)', 'style', 'readability', 8, true),
  ('afr-004', 'Inkluder minst én faktaboks eller fremhevet sitat', 'structure', 'engagement', 6, true),
  ('afr-005', 'Bruk H2 og H3 for å strukturere innholdet', 'structure', 'seo', 9, true),
  ('afr-006', 'Lenke til minst 2 andre artikler på nettstedet', 'seo', 'internal_linking', 8, true),
  ('afr-007', 'Nevn Royal Tan maksimalt 2 ganger i artikkelen', 'brand', 'tone', 9, true),
  ('afr-008', 'Inkluder alltid en call-to-action i siste avsnitt', 'structure', 'conversion', 7, true)
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 15. Sample structured data (Organization schema)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO structured_data (id, page_type, page_path, schema_type, json_ld, is_active)
VALUES (
  'sd-org',
  'organization',
  '/',
  'Organization',
  '{
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "Royal Tan",
    "url": "https://betakaroten.plus",
    "logo": "https://betakaroten.plus/og-image.png",
    "description": "Premium kosttilskudd med betakaroten for naturlig glød innenfra",
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "customer service",
      "email": "hei@betakaroten.plus"
    },
    "sameAs": [
      "https://www.instagram.com/royaltan.no",
      "https://www.facebook.com/royaltan.no"
    ]
  }',
  true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO structured_data (id, page_type, page_path, schema_type, json_ld, is_active)
VALUES (
  'sd-product',
  'product',
  '/bestill',
  'Product',
  '{
    "@context": "https://schema.org",
    "@type": "Product",
    "name": "Royal Tan — Betakaroten-tilskudd",
    "description": "Premium betakaroten-tilskudd med 20 mg betakaroten, kollagen, kobber, sink og B-vitaminer for naturlig glød innenfra.",
    "brand": {"@type": "Brand", "name": "Royal Tan"},
    "offers": {
      "@type": "Offer",
      "price": "179",
      "priceCurrency": "NOK",
      "availability": "https://schema.org/InStock"
    }
  }',
  true
)
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 16. Sample content proposals (in pipeline)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO content_proposals (id, keyword, title, reasoning, intro_preview, status, category_id, target_audience, tone, article_length, search_intent, content_goal)
VALUES
  (
    'prop-001',
    'betakaroten tilskudd',
    'Betakaroten tilskudd: Alt du trenger å vite i 2025',
    'Høyt søkevolum (2400/mnd), stigende trend, direkte relevant for produktet. Kan rangere på side 1 med godt innhold.',
    'Betakaroten er et naturlig pigment som finnes i gulrøtter, søtpoteter og andre oransje grønnsaker. Som tilskudd kan det gi en naturlig, sunn glød innenfra...',
    'approved',
    'cat-ingredienser',
    'Norske kvinner 25-55 år',
    'informativ',
    'long',
    'commercial',
    'Konvertering + organisk trafikk'
  ),
  (
    'prop-002',
    'naturlig solbrun uten sol',
    'Slik får du naturlig solbrun hud — uten sol',
    'Populært søkeord (1800/mnd) med lav konkurranse. Perfekt for å forklare hvordan betakaroten gir glød uten UV-eksponering.',
    'Drømmer du om en vakker, gyllen glød uten å tilbringe timer i sola? Med riktig tilskudd av betakaroten kan du...',
    'suggested',
    'cat-solbrun',
    'Norske kvinner 25-45 år',
    'inspirerende',
    'medium',
    'informational',
    'Organisk trafikk + merkekjennskap'
  ),
  (
    'prop-003',
    'kollagen for hud',
    'Kollagen for hud: Virker det virkelig?',
    'Svært høyt søkevolum (3200/mnd). Informasjonsartikkel som kan bygge autoritet. Kollagen er en nøkkelingrediens i Royal Tan.',
    'Kollagen er kroppens mest utbredte protein og spiller en avgjørende rolle for hudens elastisitet og fasthet. Men virker kollagen-tilskudd?',
    'suggested',
    'cat-hudpleie',
    'Kvinner 30-55 år',
    'informativ',
    'long',
    'informational',
    'SEO-autoritet + organisk trafikk'
  )
ON CONFLICT (id) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 17. Sample site configuration
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO sites (id, name, display_name, site_type, base_url, theme_color, is_active)
VALUES (
  'site-royal-tan',
  'royal-tan',
  'Royal Tan — Betakaroten.plus',
  'woocommerce',
  'https://betakaroten.plus',
  '#D4AF37',
  true
)
ON CONFLICT (name) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 18. Sample redirects
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO redirects (id, from_path, to_path, status_code, is_active, created_by)
VALUES
  ('redir-001', '/lp/summer',          '/lp/solklar',         301, true, 'auto'),
  ('redir-002', '/artikkel/gammel-url', '/artikkel/ny-url',   301, true, 'auto'),
  ('redir-003', '/old-page',            '/',                   301, true, 'admin')
ON CONFLICT (from_path) DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 19. Visitor clusters (initial baseline)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO visitor_clusters (cluster_id, cluster_name, size, conversion_rate, dominant_hypothesis, best_treatment, description)
VALUES
  (0, 'Rask-kjøpere',           0, 0, 'ready_to_buy',      'direct_cta',          'Besøkende som konverterer raskt, ofte fra betalt trafikk'),
  (1, 'Forskere',               0, 0, 'needs_information',  'article_retarget',     'Besøkende som leser mye innhold før de eventuelt kjøper'),
  (2, 'Prisbevisste',           0, 0, 'price_sensitive',    'discount_offer',       'Besøkende som reagerer på tilbud og fri frakt'),
  (3, 'Sosial-proof-søkere',    0, 0, 'needs_social_proof', 'review_retarget',      'Besøkende som trenger å se andres resultater'),
  (4, 'Tilfeldig-trafikk',      0, 0, 'low_intent',         'awareness_content',    'Besøkende med lav kjøpsintensjon, ofte organisk trafikk')
ON CONFLICT DO NOTHING;

-- ──────────────────────────────────────────────────────────────────────────────
-- 20. System events (initial bootstrap event)
-- ──────────────────────────────────────────────────────────────────────────────
INSERT INTO system_events (type, title, detail, severity)
VALUES ('system', 'Seed data loaded', 'Initial seed data loaded into database', 'info');

COMMIT;
