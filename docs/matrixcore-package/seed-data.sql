-- MatrixCORE Seed Data for Testing
-- Bruk dette for å populere testmiljøet med realistisk data

-- Produktøkonomi
INSERT INTO product_economics (product_name, product_slug, intro_price, monthly_price, shipping_cost_intro, shipping_cost_recurring, cogs_per_unit, platform_fee_percent, expected_retention_months, notes)
VALUES ('Royal Tan', 'royal-tan', 179, 299, 49, 0, 45, 3.5, 5, 'Hovedprodukt — betakaroten-abonnement')
ON CONFLICT (product_slug) DO NOTHING;

-- Eksempel-eksperiment
INSERT INTO marketing_experiments (name, description, status, product_slug, platforms, landing_pages, ad_types, weekly_budget, total_budget, utm_campaign, planned_duration_weeks, goal_description, goal_metric, goal_target, created_by)
VALUES (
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
);

-- Eksempel-kunnskapsbase
INSERT INTO marketing_knowledge_base (category, title, content, source, tags, confidence, is_active, hypothesis_status)
VALUES
  ('best_practice', 'Video-ads konverterer bedre for Royal Tan', 'Basert på initial testing viser video-annonser 30-50% høyere CTR enn statiske bilder for Royal Tan på Meta.', 'internal_data', ARRAY['video', 'meta', 'creative'], 0.7, true, 'untested'),
  ('hypothesis', 'Sommerklar-vinkling fungerer best i april-juni', 'Hypotese: "Sommerklar"-messaging vil ha høyere CR i april-juni pga. sesongmessig relevans.', 'ai_analysis', ARRAY['sesong', 'messaging', 'timing'], 0.5, true, 'untested'),
  ('market_trend', 'Betakaroten-markedet vokser i Norden', 'Interesse for naturlige kosttilskudd og "glow from within"-produkter vokser med 15% YoY i Norden.', 'web_research', ARRAY['marked', 'vekst', 'norden'], 0.8, true, null),
  ('internal_learning', 'Fri frakt øker konvertering med ~20%', 'Basert på historiske data: ordrer med fri frakt har ca. 20% høyere konverteringsrate.', 'internal_data', ARRAY['frakt', 'konvertering', 'pris'], 0.75, true, 'confirmed'),
  ('theory', 'Tre-stegs kjøpsreise for Royal Tan', 'Typisk kjøper besøker 2-3 ganger over 3-7 dager. Første besøk: informasjon. Andre: ingredienser/vitenskap. Tredje: bestilling.', 'ai_analysis', ARRAY['kjøpsreise', 'atferd', 'konvertering'], 0.65, true, null);

-- Eksempel AI-forslag
INSERT INTO ai_strategy_proposals (proposal_type, title, rationale, proposed_action, supporting_evidence, priority, status, proposed_by)
VALUES (
  'new_experiment',
  'Test TikTok som ny kanal',
  'Basert på markedstrender viser TikTok voksende interesse for helse/beauty-produkter i Norden. Demografien matcher Royal Tan (kvinner 25-45). Foreslår å teste med lavt budsjett (500kr/uke) i 4 uker.',
  '{"type": "experiment", "name": "TikTok kanal-test", "platforms": ["tiktok"], "landingPages": ["/lp/naturlig-glod", "/lp/tilbud"], "adTypes": ["video"], "weeklyBudget": 500, "durationWeeks": 4}',
  '{"kbEntries": [3], "reasoning": "Markedstrend + demografimatch + lavrisiko budsjett"}',
  'medium',
  'proposed',
  'ai_strategist'
);
