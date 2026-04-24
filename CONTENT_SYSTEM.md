# AI Content Production System v2 - Development Documentation

## System Overview

Automated AI-powered content production pipeline for Royal Tan (betakaroten.plus). The system generates SEO-optimized Norwegian articles, manages editorial review workflows, and tracks content ROI. Built on Anthropic Claude with a three-layer AI memory system for continuous improvement.

## Architecture

### Data Flow

```
Pipeline Settings (admin config)
        ↓
Search Term Engine (Claude generates long-tail keywords with data)
        ↓
Monthly Publishing Plan (auto-generated, admin-approved)
        ↓
Article Generation (3 days before publish date, before 07:00)
  ├── Claude generates article (with memory context)
  ├── Stock images fetched automatically
  └── Quality score calculated
        ↓
Review Email (sent immediately via Resend with magic link)
        ↓
Review Page (preview, edit, section-based feedback)
  ├── Approve → publishes on scheduled date
  ├── Edit directly → save changes
  └── Request changes → section feedback → Claude revises → new email
        ↓
Publication (automatic on scheduled date if approved)
        ↓
Budget & ROI Tracking (cost vs traffic vs conversions)
        ↓
AI Memory Update (feedback rules + performance data)
```

### AI Memory System (Three Layers)

**Layer 1: Editorial Knowledge Base (permanent)**
- Stored in `pipeline_settings.style_guide`
- Admin-editable rich text: tone, vocabulary, brand rules, EFSA compliance
- Always included as system context in all Claude prompts

**Layer 2: Episodic Feedback Memory (growing)**
- Table: `ai_feedback_rules`
- Every review comment/feedback is compressed by Claude into a compact rule
- Example: "Unngå salgsspråk i innledningen" from feedback "Dette avsnittet er for salgspreget"
- Last 15-20 rules included in prompt
- Admin can view, edit, delete rules

**Layer 3: Performance Memory (data-driven)**
- Analyzed from `page_views`, `orders`, `conversions` linked to article slugs
- Periodic summary: "Articles about X get 40% more views than Y"
- Top-performing article patterns extracted and included in prompt

### Prompt Structure

```
[System] Style guide from pipeline_settings
[System] Last 15-20 compressed feedback rules from ai_feedback_rules
[System] Performance insights from top articles
[System] Category context and brand rules
[User] Full search phrase + target audience + tone + length + image instructions
```

## Database Schema

### New Tables

#### `content_plans` - Monthly publishing plans
| Column | Type | Description |
|--------|------|-------------|
| id | varchar (UUID) | Primary key |
| month | integer | Month number (1-12) |
| year | integer | Year |
| status | text | draft/pending_approval/approved/active/completed |
| total_articles | integer | Total articles planned |
| approved_by | varchar | User who approved |
| approved_at | timestamp | When approved |
| notes | text | Admin notes |
| created_at | timestamp | Auto |

#### `content_plan_items` - Individual articles in a plan
| Column | Type | Description |
|--------|------|-------------|
| id | varchar (UUID) | Primary key |
| plan_id | varchar | FK → content_plans |
| keyword_id | varchar | FK → keyword_suggestions |
| search_phrase | text | Full search phrase |
| category_id | varchar | FK → categories |
| publish_date | timestamp | Scheduled publish date |
| day_of_week | text | e.g. "monday" |
| status | text | planned/generating/generated/pending_review/approved/published/rejected |
| article_id | varchar | FK → articles (after generation) |
| estimated_volume | integer | Monthly search volume |
| estimated_traffic | integer | Expected clicks |
| competition | text | low/medium/high |
| relevance_score | integer | 1-10 for Royal Tan customers |
| notes | text | Admin notes |
| created_at | timestamp | Auto |

#### `review_comments` - Section-based feedback on articles
| Column | Type | Description |
|--------|------|-------------|
| id | varchar (UUID) | Primary key |
| article_id | varchar | FK → articles |
| section_index | integer | Which section (0-based) |
| section_type | text | h2/p/figure/blockquote |
| section_preview | text | First 100 chars of section |
| comment | text | Admin's feedback text |
| action_taken | text | revised/ignored/manual_edit |
| reviewer_email | text | Who commented |
| created_at | timestamp | Auto |

#### `ai_feedback_rules` - Compressed learning from feedback
| Column | Type | Description |
|--------|------|-------------|
| id | varchar (UUID) | Primary key |
| rule | text | Compressed instruction |
| source_type | text | review_comment/rejection/edit/performance |
| source_id | varchar | Reference to source |
| category | text | tone/structure/content/images/seo |
| weight | integer | Importance (1-10) |
| is_active | boolean | Can be disabled |
| created_at | timestamp | Auto |

#### `magic_links` - Secure review tokens
| Column | Type | Description |
|--------|------|-------------|
| id | varchar (UUID) | Primary key |
| token | text | 64-char hex token (unique) |
| user_id | varchar | FK → users |
| article_id | varchar | FK → articles |
| expires_at | timestamp | 72 hours from creation |
| used_at | timestamp | Null until used |
| created_at | timestamp | Auto |

#### `content_costs` - Budget tracking per article
| Column | Type | Description |
|--------|------|-------------|
| id | varchar (UUID) | Primary key |
| article_id | varchar | FK → articles |
| cost_type | text | ai_generation/ai_revision/stock_image/ai_image |
| amount_tokens | integer | Claude tokens used |
| amount_nok | integer | Cost in øre |
| description | text | What was done |
| created_at | timestamp | Auto |

### Extended Tables

#### `keyword_suggestions` - Additional columns
| Column | Type | Description |
|--------|------|-------------|
| relevance_score | integer | 1-10 for Royal Tan customers |
| category_id | varchar | FK → categories |
| search_intent | text | informational/commercial/transactional |
| estimated_traffic | integer | Expected monthly clicks |
| is_long_tail | boolean | 3+ words |
| source | text | ai_generated/manual/imported |
| approved | boolean | Admin approved for use |

#### `articles` - Additional columns
| Column | Type | Description |
|--------|------|-------------|
| review_status | text | null/pending_review/changes_requested/approved |
| review_token | text | Current magic link token |
| review_token_expires | timestamp | Token expiry |
| ai_quality_score | integer | 0-100 from Claude evaluation |
| content_cost_tokens | integer | Total Claude tokens used |
| plan_item_id | varchar | FK → content_plan_items |
| search_phrase | text | Original search phrase targeted |

#### `pipeline_settings` - Additional columns
| Column | Type | Description |
|--------|------|-------------|
| style_guide | text | Rich text editorial style guide |
| publish_days | text | JSON array of weekdays ["monday","wednesday","friday"] |
| category_distribution | text | JSON: {"hudpleie":30,"forskning":20,...} percentages |
| reviewer_email | text | Who receives review emails |
| reviewer_name | text | Display name |
| brand_mention_level | text | none/subtle/moderate/prominent |
| image_preference | text | stock/ai/none |
| max_revision_rounds | integer | Default 3 |
| generation_hour | integer | Hour to generate (default 6 = 06:00) |
| days_before_publish | integer | Generate N days before (default 3) |

## API Endpoints

### Content Settings
- `GET /api/admin/pipeline-settings` - Get current settings
- `PUT /api/admin/pipeline-settings` - Update settings

### Search Terms
- `POST /api/admin/search-terms/generate` - Generate new search phrases with data
- `GET /api/admin/search-terms` - List all with data
- `PUT /api/admin/search-terms/:id` - Edit/approve
- `DELETE /api/admin/search-terms/:id` - Remove

### Content Plans
- `POST /api/admin/content-plans/generate` - **DEPRECATED** (erstattet av AutomationWizard; bruk `/api/admin/content-plans/bulk-plan` eller `/api/admin/content-plan/generate-week`)
- `POST /api/admin/content-plans/bulk-plan` - Generate plan for date range (preview/save)
- `GET /api/admin/content-plans` - List plans
- `GET /api/admin/content-plans/:id` - Plan with items
- `PUT /api/admin/content-plans/:id/approve` - Approve plan
- `PUT /api/admin/content-plan-items/:id` - Edit plan item
- `DELETE /api/admin/content-plan-items/:id` - Remove item

### Review Flow
- `GET /api/admin/review/:articleId` - Get article for review
- `POST /api/admin/review/:articleId/approve` - Approve and publish
- `POST /api/admin/review/:articleId/feedback` - Submit section feedback
- `PUT /api/admin/review/:articleId/edit` - Save direct edits
- `GET /api/auth/magic/:token` - Magic link authentication

### AI Memory
- `GET /api/admin/ai-memory/rules` - List feedback rules
- `PUT /api/admin/ai-memory/rules/:id` - Edit rule
- `DELETE /api/admin/ai-memory/rules/:id` - Delete rule
- `GET /api/admin/ai-memory/performance` - Performance insights

### Budget & ROI
- `GET /api/admin/content-budget` - Budget overview
- `GET /api/admin/content-budget/by-period` - Per period breakdown
- `GET /api/admin/content-budget/by-category` - Per category
- `GET /api/admin/content-budget/roi` - ROI per article

## Scheduler Logic

### Timing
- Scheduler runs every minute (existing)
- At configured `generation_hour` (default 06:00):
  1. Check `content_plan_items` where `publish_date` is in `days_before_publish` days
  2. Filter items with `status = 'approved'`
  3. For each: generate article with full prompt context
  4. Fetch stock images
  5. Calculate quality score
  6. Set `article.review_status = 'pending_review'`
  7. Send review email with magic link
  8. Log everything

### Publication
- At 09:00 daily: check articles where `scheduledAt <= now` AND `review_status = 'approved'`
- Publish automatically
- Articles not approved by publish date remain as draft

## Security

### Magic Links
- Generated with `crypto.randomBytes(32).toString('hex')` (64 chars)
- Stored hashed in DB (SHA256)
- 72-hour expiry
- Single-use (marked used after first access)
- Rate limited: 5 attempts per 15 minutes per IP
- Creates full admin session on use
- Only sent to configured reviewer email

### Review Page Access
- Accessible via magic link (no login needed)
- Accessible via normal admin login
- All actions logged with user identity

## File Structure

```
server/
  routes/
    content.ts          - Article CRUD, categories, AI generation
    content-plans.ts    - NEW: Monthly plans, plan items
    content-review.ts   - NEW: Review page API, magic links, feedback
    content-budget.ts   - NEW: Budget and ROI tracking
  scheduler.ts          - Extended: plan-based generation, review emails
  anthropic.ts          - Extended: memory-enhanced prompts

client/src/
  components/admin/
    ContentSettingsTab.tsx   - NEW: Pipeline settings UI
    ContentPlanTab.tsx       - NEW: Monthly plan management
    ContentReviewPage.tsx    - NEW: Review page with section feedback
    ContentBudgetTab.tsx     - NEW: Budget and ROI dashboard
    AiMemoryTab.tsx          - NEW: View/edit AI feedback rules
  pages/
    article.tsx              - UPDATED: ToC, featured image, improved CSS
    review.tsx               - NEW: Public review page (magic link entry)

shared/
  schema.ts                  - UPDATED: New tables and columns
```
