# Creative Intelligence Engines

## What & Why
Build the remaining creative engines (Angle, Copy, Visual, Compliance, Critic) and integrate the full engine pipeline into Kreativt Verksted. This transforms the existing 5-step workflow from ad-hoc AI prompts into a structured, orchestrated pipeline where each engine has a defined contract and every variant gets tagged with Creative DNA.

Currently Kreativt Verksted calls Claude directly for angle generation and uses local templates for copy. This task replaces that with proper engines that use product profiles, brand rules, and playbook data from the foundation layer.

## Done looks like
- Angle Engine: generates strategic angles/hooks with hook classification, trigger mapping, and scoring — uses product profile + strategy brief + brand rules + performance patterns
- Copy Engine: generates platform-specific text (Meta, Google, VG Native, TikTok) with proper character limits — uses selected angles + product profile + tone rules + funnel stage
- Visual Engine: determines visual direction, selects hero assets, builds scene prompts, enforces `product_top` rule — uses media library + brand rules + winning patterns
- Compliance Engine: checks claims against EFSA rules and forbidden claims list, generates safe rewrites, flags manual review — uses product rules + platform policies
- Critic Engine: scores hook strength, genericity, clarity, funnel fit — suggests improvements before publish
- Production Engine enhancements: composites product assets onto AI-generated scenes, enforces product_top layout constraint
- Kreativt Verksted integration: all 5 steps now use the engine pipeline via orchestrator — Brief builds strategy brief, Vinkler uses Angle Engine, Innhold uses Copy+Visual engines, Produksjon uses Production Engine, Review runs Compliance+Critic
- Every variant saved with full Creative DNA tags (mandatory, not optional)
- Orchestrator runs the full creative flow: Product → Brand → Strategy → Angles → Copy → Visual → Production → Compliance → Critic → Save with DNA

## Out of scope
- Analysis Engine and performance-to-learning feedback loop (Task C)
- Playbook auto-update (Task C)
- Performance data ingestion from Meta/Google (Task C)
- Semi-autonomous optimization loops (future)

## Tasks
1. **Angle Engine** — Create `server/engines/angle-engine.ts` with functions: `generateAngles()`, `scoreAngles()`, `classifyAngles()`. Each angle gets: id, title, hook category, trigger, summary, recommended platform. Uses large reasoning model.
2. **Copy Engine** — Create `server/engines/copy-engine.ts` with functions: `generatePlatformCopy()`, `rewriteCopy()`, `compressCopy()`, `classifyCopy()`. Outputs: headlines, primary text, CTA suggestions, short/long variants per platform. Uses fast/cheap model for variations. Enforces existing platform character limits from ad-generation.ts.
3. **Visual Engine** — Create `server/engines/visual-engine.ts` with functions: `selectHeroAsset()`, `buildScenePlan()`, `buildLayoutPlan()`, `enforceProductTop()`. Selects from existing media library, determines if generation is needed, builds scene prompts. Hardcoded rule: `visual_priority_rule: "product_top"` for Ditt Produkt.
4. **Compliance Engine** — Create `server/engines/compliance-engine.ts` with functions: `runClaimsCheck()`, `runPolicyCheck()`, `generateSafeRewrite()`. Uses forbidden_claims from product profile + existing EFSA rules from productConfig.ts. Outputs: compliance_score, warnings, blocked_claims, safe_rewrites, manual_review_required.
5. **Critic Engine** — Create `server/engines/critic-engine.ts` with functions: `detectGenericOutput()`, `scoreHookStrength()`, `scoreFunnelFit()`, `suggestImprovements()`. Outputs: weakness_report, genericity_score, clarity_score, funnel_fit_score, improvement_suggestions. Uses large reasoning model.
6. **Kreativt Verksted integration** — Rewire all 5 steps to use orchestrated engine calls instead of direct Claude prompts. Step 1 (Brief) creates strategy_brief via Strategy Engine. Step 2 (Vinkler) uses Angle Engine. Step 3 (Innhold) uses Copy + Visual engines. Step 4 (Produksjon) uses Production Engine with product_top compositing. Step 5 (Review) runs Compliance + Critic before save.
7. **Creative DNA enforcement** — When saving any variant (from Kreativt Verksted or Annonsestudio), automatically classify and store Creative DNA. Make this mandatory — variants without DNA cannot be published.

## Relevant files
- `server/engines/product-engine.ts`
- `server/engines/brandbook-engine.ts`
- `server/engines/strategy-engine.ts`
- `server/engines/orchestrator.ts`
- `server/engines/model-router.ts`
- `server/anthropic/ad-generation.ts`
- `server/routes/creative-intelligence.ts`
- `server/routes/ads.ts`
- `client/src/components/admin/KreativtVerkstedTab.tsx`
- `client/src/lib/productConfig.ts`
- `shared/schema/marketing.ts`
