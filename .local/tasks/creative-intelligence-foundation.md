# Creative Intelligence Foundation

## What & Why
Build the knowledge layer and core engines that underpin the Creative Intelligence system. This establishes the product profile, brandbook, creative DNA, and playbook data structures — the "brain" that all other engines read from and write to. Without this foundation, the system cannot learn from ad performance.

Currently the platform has ad generation (via Claude) and basic performance tracking, but no structured product knowledge, no brand rules engine, no creative DNA tagging, and no playbook learning loop. This task creates all of that.

## Done looks like
- New database tables: `products`, `product_profiles`, `brandbooks`, `brand_rules`, `creative_dna`, `product_playbooks`, `strategy_briefs`, `test_hypotheses`, `llm_runs`, `orchestration_runs`
- Product Engine: builds structured product profiles from existing `productConfig.ts` data + manual input (USPs, allowed/forbidden claims, audiences, objections, purchase drivers, visual priority rules)
- Brandbook Engine: stores and manages brand rules (tone words, avoid words, visual rules, layout rules, logo rules, platform exceptions) as machine-readable JSON
- Creative DNA system: every ad variant gets classified with `hook`, `trigger`, `tone`, `format_pattern`, `cta_type`, `funnel_stage`, `platform`, `visual_priority`, `product_prominence_score`, `education_vs_direct_score`, `trust_vs_aspiration_score`
- Product Playbook: stores winning/losing patterns per product, updated by analysis (Task C)
- Strategy Brief generator: creates testable campaign strategies from product profile + brand rules + playbook + goal/funnel stage
- API routes under `/api/creative-intelligence/` for all CRUD operations
- Admin UI: "Kreativ Intelligens" tab with Product Profile editor, Brandbook manager, Creative DNA browser, and Playbook viewer
- Orchestrator foundation: model routing config, contract validation, LLM run logging
- All new files in `server/engines/` directory (product-engine.ts, brandbook-engine.ts, strategy-engine.ts, orchestrator.ts, model-router.ts)
- Existing `product_economics` and `product_reference_images` tables remain untouched; new `products` table references them

## Out of scope
- Copy/Visual/Production engines (Task B)
- Compliance and Critic engines (Task B)
- Analysis and Playbook auto-update engines (Task C)
- Media library enhancements (Task B)
- Integration with Kreativt Verksted workflow steps (Task B)
- Performance data ingestion from platforms (Task C)

## Tasks
1. **Database schema** — Add all new tables to `shared/schema/marketing.ts` (or a new `shared/schema/intelligence.ts`): `products`, `product_profiles`, `brandbooks`, `brand_rules`, `creative_dna`, `product_playbooks`, `strategy_briefs`, `test_hypotheses`, `llm_runs`, `orchestration_runs`. Include proper relations to existing tables. Creative DNA must link to `ad_creative_variants`.
2. **Product Engine** — Create `server/engines/product-engine.ts` with functions: `buildProductProfile()`, `inferUSPs()`, `inferClaims()`, `inferObjections()`. Seed initial Ditt Produkt profile from existing `productConfig.ts` data. Product profile includes: summary, usps[], allowed_claims[], forbidden_claims[], audiences[], objections[], purchase_drivers[], visual_priority_rule.
3. **Brandbook Engine** — Create `server/engines/brandbook-engine.ts` with functions: `parseBrandbook()`, `extractToneRules()`, `extractLayoutRules()`, `extractVisualRules()`. Store brand rules as structured JSON. Seed initial Ditt Produkt brandbook from existing brand constants.
4. **Strategy Engine** — Create `server/engines/strategy-engine.ts` with functions: `buildStrategyBrief()`, `generateHypotheses()`, `selectTestVariables()`. Input: brief + product_profile + brand_rules + playbook + goal + funnel_stage. Output: strategy_brief with primary_hook, secondary_hooks, test_variables, fixed_variables, recommended_formats.
5. **Orchestrator & Model Router** — Create `server/engines/orchestrator.ts` and `server/engines/model-router.ts`. Orchestrator manages engine execution order, validates I/O contracts between engines, logs all LLM runs. Model router selects appropriate model (large reasoning vs fast/cheap vs multimodal) based on engine type.
6. **API routes** — Create `server/routes/creative-intelligence.ts` with endpoints for products, product profiles, brandbooks, brand rules, creative DNA, playbooks, strategy briefs, and orchestrator runs.
7. **Admin UI** — Create a "Kreativ Intelligens" section in admin with tabs for: Product Profiles (view/edit), Brandbook (view/edit rules), Creative DNA browser (view tagged variants), Playbook viewer (winning/losing patterns), Strategy Brief generator. Follow admin design rules (stone palette, no rounded-xl, flat cards).

## Relevant files
- `shared/schema/marketing.ts`
- `shared/schema/content.ts`
- `client/src/lib/productConfig.ts`
- `server/anthropic/ad-generation.ts`
- `server/services/ads-service.ts`
- `server/services/ads-ai-analysis-service.ts`
- `client/src/pages/admin/index.tsx`
- `client/src/components/admin/KreativtVerkstedTab.tsx`
