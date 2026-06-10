# Creative Intelligence Analysis & Learning Loop

## What & Why
Build the Analysis Engine and Playbook Engine that close the feedback loop — the "last link" that most ad platforms never build. This transforms the system from "producing ads" into "learning how each product should be sold better over time."

Currently the platform tracks ad performance (impressions, clicks, conversions, ROAS) per variant, and has a basic AI analysis service. But there is no mapping from performance data back to creative structure (Creative DNA), no pattern detection across hooks/triggers/visuals, and no automatic playbook updates. This task adds all of that.

## Done looks like
- Analysis Engine: maps campaign performance to Creative DNA tags, detects winning patterns (which hooks, triggers, CTAs, visual patterns, tones work best), detects losing patterns, recommends next tests
- Playbook Engine: automatically updates product playbooks from analysis results — winning hooks, winning CTAs, winning visual patterns, losing patterns, do_not_repeat list
- Intelligence Dashboard in admin: shows per-product learning summary, winning/losing patterns visualization, hook performance heatmap, CTA performance comparison, visual pattern analysis, next-test recommendations
- Performance → DNA mapping: when performance data is synced (from Meta, Google, VG, or manual CSV), the system automatically links it to Creative DNA tags on each variant
- Next-test recommendation engine: based on playbook + current test gaps, suggests what to test next (e.g., "Same hook but stronger offer", "Same layout but shorter headline")
- Strategy Engine now reads playbook data: when generating new strategy briefs, the Strategy Engine incorporates lessons learned from previous campaigns
- Orchestrator supports analysis flow: `runCampaignAnalysisFlow()` that fetches performance, runs Analysis Engine, updates playbook, generates recommendations
- Admin can trigger analysis manually per campaign or per product, or it runs automatically when performance data is synced

## Out of scope
- Semi-autonomous optimization (auto-pausing losing variants, auto-scaling winners)
- Multimodal quality scoring of creative assets (future)
- Automated asset ranking by AI (future)
- Cross-product learning (each product has its own playbook)

## Tasks
1. **Analysis Engine** — Create `server/engines/analysis-engine.ts` with functions: `mapPerformanceToDNA()`, `detectWinningPatterns()`, `detectFailurePatterns()`, `recommendNextTests()`. Input: campaign performance data + creative DNA tags + attribution data. Output: winning_patterns[], losing_patterns[], hook_performance map, cta_performance map, visual_pattern_performance map, next_test_recommendations[].
2. **Playbook Engine** — Create `server/engines/playbook-engine.ts` with functions: `applyPlaybookUpdate()`, `buildProductLearningSummary()`. Takes analysis results and updates the product_playbook table: winning_hooks, winning_triggers, winning_ctas, winning_visual_patterns, losing_patterns, do_not_repeat, notes. Playbook is updated only from actual analysis results, never from model guessing.
3. **Performance-to-DNA linking** — When performance data is synced via existing ads-service.ts sync functions, automatically look up Creative DNA for each variant and store the linked data. Variants without Creative DNA are flagged but not excluded from basic reporting.
4. **Strategy Engine playbook integration** — Update the Strategy Engine to read the product playbook when generating new strategy briefs. If playbook says "education hook wins on cold traffic," the strategy engine should favor that. If playbook says "hard_sell_cold is a losing pattern," avoid it.
5. **Campaign analysis flow** — Add `runCampaignAnalysisFlow()` to orchestrator: fetch performance data → run Analysis Engine → update playbook → generate recommendations. Can be triggered manually or automatically.
6. **Intelligence Dashboard** — Create admin UI section showing: product learning summary, winning/losing pattern cards, hook performance comparison chart, CTA performance chart, visual pattern analysis, recommended next tests list. Follow admin design rules (stone palette, flat cards, no rounded corners).
7. **API endpoints** — Add routes for: run analysis per campaign, run analysis per product, get playbook, get recommendations, get learning summary.

## Relevant files
- `server/engines/orchestrator.ts`
- `server/engines/strategy-engine.ts`
- `server/services/ads-service.ts`
- `server/services/ads-ai-analysis-service.ts`
- `server/services/ads-creative-service.ts`
- `server/routes/creative-intelligence.ts`
- `server/routes/ads.ts`
- `shared/schema/marketing.ts`
- `client/src/pages/admin/index.tsx`
