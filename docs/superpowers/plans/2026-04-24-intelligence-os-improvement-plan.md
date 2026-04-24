# Duki Intelligence OS Improvement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reposition Duki from a generic AI news app to a daily intelligence product with measurable activation and retention improvements, while enforcing EN/VI i18n quality, safe schema evolution, deployment correctness, and reliable web UI validation.

**Architecture:** Implement in vertical slices: messaging and onboarding first (activation), then retention loops, then Preference Graph and ranking. Use backend API + Celery + Postgres as source of truth for behavior signals; web app handles progressive disclosure UI and i18n rendering. Treat migrations and deployment docs as first-class deliverables in every schema-affecting task.

**Tech Stack:** FastAPI, SQLAlchemy async, PostgreSQL/pgvector, Celery, Redis, React + Vite + TypeScript, i18next, Playwright/Puppeteer scripts, Docker Compose production stack.

---

## Scope and Plan Boundaries

This plan covers one integrated initiative with three delivery waves:
1. Wave A (Weeks 1-2): Positioning + activation (value-first onboarding + digest preview)
2. Wave B (Weeks 3-6): Retention loops (daily/weekly/alerts)
3. Wave C (Weeks 7-10): Preference Graph + ranking + trust UX hardening

Each task below is independently testable and has explicit migration/deployment handling rules.

---

## File Structure and Responsibilities

### Web app
- Modify: `web/src/app/pages/LandingPage.tsx` (positioning copy + CTA strategy)
- Modify: `web/src/app/pages/OnboardingPage.tsx` (interest-first onboarding flow)
- Modify: `web/src/app/pages/FeedPage.tsx` (digest preview and activation prompts)
- Modify: `web/src/app/pages/AgentChatPage.tsx` (support value-first prompts and grounded outcomes)
- Modify: `web/src/lib/locales/en.ts` (EN strings for all new UX copy)
- Modify: `web/src/lib/locales/vi.ts` (VI strings for all new UX copy)
- Modify: `web/src/lib/analytics.ts` (funnel event taxonomy)
- Create: `web/src/app/components/OnboardingIntentStep.tsx`
- Create: `web/src/app/components/OnboardingPurposeStep.tsx`
- Create: `web/src/app/components/DigestPreviewPanel.tsx`
- Create: `web/src/app/components/TrustExplainCard.tsx`

### Backend API/services
- Modify: `backend/app/api/personalization.py` (new onboarding intent endpoints)
- Modify: `backend/app/api/articles.py` (digest preview and ranking parameters)
- Modify: `backend/app/api/notifications.py` (retention loop payload shape)
- Modify: `backend/app/services/notification_service.py` (daily/weekly/alert generation)
- Modify: `backend/app/services/agent_service.py` (topic relevance and trust-aware context)
- Modify: `backend/app/services/discovery_service.py` (topic/goal aligned source suggestions)
- Modify: `backend/app/models/user_preference.py` (Preference Graph fields)
- Modify: `backend/app/schemas/personalization.py` (request/response schema updates)
- Modify: `backend/app/database.py` (migration policy cleanup; avoid drift)

### Migration and deployment
- Create: `backend/migrations/010_add_preference_graph_v1.sql`
- Create: `backend/migrations/011_add_retention_rule_tables.sql`
- Create: `backend/migrations/012_add_relevance_event_log.sql`
- Modify: `deployment/deploy.sh` (migration order and validation checks)
- Modify: `deployment/README.md` (new env vars and rollout checklist)
- Modify: `deployment/.env.example` (feature flags, retention schedule, analytics keys)

### Tests and verification
- Create: `backend/tests/test_onboarding_intent_flow.py`
- Create: `backend/tests/test_digest_preview_activation.py`
- Create: `backend/tests/test_preference_graph_updates.py`
- Create: `backend/tests/test_retention_weekly_digest.py`
- Create: `backend/tests/test_ranking_relevance_signals.py`
- Create: `web/scripts/check-i18n-parity.mjs`
- Create: `scripts/test_onboarding_flow.py`
- Modify: `scripts/test_feed_page.py` (new activation assertions)
- Modify: `scripts/test_lp_ui.py` (new messaging assertions)

---

### Task 1: Baseline Metrics and Guardrails

**Files:**
- Modify: `web/src/lib/analytics.ts`
- Modify: `web/src/app/pages/LandingPage.tsx`
- Modify: `web/src/app/pages/OnboardingPage.tsx`
- Modify: `web/src/app/pages/FeedPage.tsx`
- Test: `scripts/test_lp_ui.py`
- Test: `scripts/test_feed_page.py`

- [ ] **Step 1: Write failing analytics contract tests**

~~~python
# scripts/test_lp_ui.py (add assertions)
assert_event("landing_view")
assert_event("cta_digest_preview_click")
assert_event("signup_start")
~~~

- [ ] **Step 2: Run test to verify failure**

Run: `python3 scripts/test_lp_ui.py`
Expected: FAIL with missing event names or event payload assertion mismatch.

- [ ] **Step 3: Implement canonical funnel taxonomy**

~~~ts
// web/src/lib/analytics.ts
export const FUNNEL_EVENTS = {
  LANDING_VIEW: "landing_view",
  CTA_DIGEST_PREVIEW_CLICK: "cta_digest_preview_click",
  ONBOARDING_INTENT_SELECTED: "onboarding_intent_selected",
  ONBOARDING_PURPOSE_SELECTED: "onboarding_purpose_selected",
  FIRST_DIGEST_VIEWED: "first_digest_viewed",
  FIRST_THREE_ARTICLES_CLICKED: "first_three_articles_clicked",
  FIRST_SAVE: "first_save",
  D1_RETURN: "d1_return",
  D7_RETURN: "d7_return",
} as const
~~~

- [ ] **Step 4: Run tests and build**

Run: `npm --prefix /Users/brian/Projects/Startups/duki-ai-news/web run build`
Expected: PASS, no TypeScript errors.

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_lp_ui.py`
Expected: PASS, events emitted.

- [ ] **Step 5: Commit**

~~~bash
git add web/src/lib/analytics.ts web/src/app/pages/LandingPage.tsx web/src/app/pages/OnboardingPage.tsx web/src/app/pages/FeedPage.tsx scripts/test_lp_ui.py scripts/test_feed_page.py
git commit -m "feat: add canonical activation funnel events"
~~~

---

### Task 2: Positioning Rewrite with EN/VI Coverage

**Files:**
- Modify: `web/src/app/pages/LandingPage.tsx`
- Modify: `web/src/lib/locales/en.ts`
- Modify: `web/src/lib/locales/vi.ts`
- Create: `web/scripts/check-i18n-parity.mjs`
- Test: `scripts/test_lp_ui.py`

- [ ] **Step 1: Write failing i18n parity test**

~~~js
// web/scripts/check-i18n-parity.mjs
import en from "../src/lib/locales/en"
import vi from "../src/lib/locales/vi"
const enKeys = Object.keys(en)
const viKeys = Object.keys(vi)
const onlyEn = enKeys.filter((k) => !viKeys.includes(k))
const onlyVi = viKeys.filter((k) => !enKeys.includes(k))
if (onlyEn.length || onlyVi.length) {
  console.error({ onlyEn, onlyVi })
  process.exit(1)
}
~~~

- [ ] **Step 2: Run test to verify it fails first**

Run: `node /Users/brian/Projects/Startups/duki-ai-news/web/scripts/check-i18n-parity.mjs`
Expected: FAIL after adding EN-only keys for new positioning copy.

- [ ] **Step 3: Add EN and VI keys together and bind in UI**

~~~ts
// en.ts and vi.ts
"landing.outcomePrimary": "Read 100 sources in 5 minutes",
"landing.outcomeSecondary": "Only what matters, from sources you trust",
"landing.ctaPreviewDigest": "See today brief for free",
~~~

~~~tsx
// LandingPage.tsx
<h1>{t("landing.outcomePrimary")}</h1>
<p>{t("landing.outcomeSecondary")}</p>
<button>{t("landing.ctaPreviewDigest")}</button>
~~~

- [ ] **Step 4: Run parity + build + UI smoke**

Run: `node /Users/brian/Projects/Startups/duki-ai-news/web/scripts/check-i18n-parity.mjs`
Expected: PASS.

Run: `npm --prefix /Users/brian/Projects/Startups/duki-ai-news/web run build`
Expected: PASS.

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_lp_ui.py`
Expected: PASS with updated copy checks in both locales.

- [ ] **Step 5: Commit**

~~~bash
git add web/src/app/pages/LandingPage.tsx web/src/lib/locales/en.ts web/src/lib/locales/vi.ts web/scripts/check-i18n-parity.mjs scripts/test_lp_ui.py
git commit -m "feat: update outcome-first positioning with strict EN/VI parity"
~~~

---

### Task 3: Interest-First Onboarding Flow

**Files:**
- Modify: `web/src/app/pages/OnboardingPage.tsx`
- Create: `web/src/app/components/OnboardingIntentStep.tsx`
- Create: `web/src/app/components/OnboardingPurposeStep.tsx`
- Modify: `backend/app/api/personalization.py`
- Modify: `backend/app/schemas/personalization.py`
- Test: `backend/tests/test_onboarding_intent_flow.py`
- Test: `scripts/test_onboarding_flow.py`

- [ ] **Step 1: Write failing backend onboarding tests**

~~~python
# backend/tests/test_onboarding_intent_flow.py
async def test_save_interest_and_purpose(client, auth_headers):
    payload = {
        "interests": ["ai_products", "startup_funding"],
        "purpose": "daily_work",
        "time_budget_minutes": 5,
    }
    r = await client.post("/api/v1/personalization/onboarding-intent", json=payload, headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["saved"] is True
~~~

- [ ] **Step 2: Run backend test to verify failure**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_onboarding_intent_flow.py -q`
Expected: FAIL with missing route/schema fields.

- [ ] **Step 3: Implement API + UI flow with strict typing**

~~~python
# backend/app/schemas/personalization.py
class OnboardingIntentRequest(BaseModel):
    interests: list[str]
    purpose: Literal["daily_work", "investing", "research", "learning", "startup_ideas"]
    time_budget_minutes: int = Field(ge=3, le=30)
~~~

~~~tsx
// OnboardingPage.tsx
const [step, setStep] = useState<"interest" | "purpose" | "preview">("interest")
~~~

- [ ] **Step 4: Run backend + web smoke tests**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_onboarding_intent_flow.py -q`
Expected: PASS.

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_onboarding_flow.py`
Expected: PASS for 3-step onboarding progression.

- [ ] **Step 5: Commit**

~~~bash
git add web/src/app/pages/OnboardingPage.tsx web/src/app/components/OnboardingIntentStep.tsx web/src/app/components/OnboardingPurposeStep.tsx backend/app/api/personalization.py backend/app/schemas/personalization.py backend/tests/test_onboarding_intent_flow.py scripts/test_onboarding_flow.py
git commit -m "feat: implement interest-first onboarding with purpose and time budget"
~~~

---

### Task 4: Digest Preview Before Signup

**Files:**
- Create: `web/src/app/components/DigestPreviewPanel.tsx`
- Modify: `web/src/app/pages/OnboardingPage.tsx`
- Modify: `backend/app/api/articles.py`
- Create: `backend/tests/test_digest_preview_activation.py`

- [ ] **Step 1: Write failing digest preview API test**

~~~python
# backend/tests/test_digest_preview_activation.py
async def test_guest_digest_preview_returns_curated_cards(client):
    r = await client.get("/api/v1/articles/digest-preview?interest=ai_products&purpose=daily_work")
    assert r.status_code == 200
    body = r.json()
    assert "cards" in body
    assert 1 <= len(body["cards"]) <= 5
~~~

- [ ] **Step 2: Run test to verify failure**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_digest_preview_activation.py -q`
Expected: FAIL because endpoint is missing.

- [ ] **Step 3: Implement endpoint and UI panel**

~~~python
# backend/app/api/articles.py
@router.get("/digest-preview")
async def digest_preview(interest: str, purpose: str, db: AsyncSession = Depends(get_db)):
    cards = await article_service.get_digest_preview(db=db, interest=interest, purpose=purpose, limit=5)
    return {"cards": cards}
~~~

~~~tsx
// DigestPreviewPanel.tsx
{cards.map((card) => (
  <article key={card.id}>
    <h3>{card.title}</h3>
    <p>{card.summary}</p>
  </article>
))}
~~~

- [ ] **Step 4: Run API + web feed smoke**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_digest_preview_activation.py -q`
Expected: PASS.

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_feed_page.py`
Expected: PASS with digest preview visible and clickable.

- [ ] **Step 5: Commit**

~~~bash
git add web/src/app/components/DigestPreviewPanel.tsx web/src/app/pages/OnboardingPage.tsx backend/app/api/articles.py backend/tests/test_digest_preview_activation.py
git commit -m "feat: add guest digest preview for activation before signup"
~~~

---

### Task 5: Preference Graph v1 Data Model and Migration

**Files:**
- Create: `backend/migrations/010_add_preference_graph_v1.sql`
- Modify: `backend/app/models/user_preference.py`
- Modify: `backend/app/database.py`
- Create: `backend/tests/test_preference_graph_updates.py`
- Modify: `deployment/deploy.sh`

- [ ] **Step 1: Write failing DB behavior test**

~~~python
# backend/tests/test_preference_graph_updates.py
async def test_preference_graph_fields_persist(db_session, user_pref_factory):
    pref = user_pref_factory(
        objective="daily_work",
        preferred_depth="standard",
        trust_sensitivity=0.8,
        reading_time_budget=5,
    )
    db_session.add(pref)
    await db_session.commit()
    assert pref.objective == "daily_work"
~~~

- [ ] **Step 2: Run test to verify failure**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_preference_graph_updates.py -q`
Expected: FAIL due to missing columns.

- [ ] **Step 3: Add explicit SQL migration and model fields**

~~~sql
-- backend/migrations/010_add_preference_graph_v1.sql
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS objective VARCHAR(64);
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferred_depth VARCHAR(32);
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS trust_sensitivity DOUBLE PRECISION DEFAULT 0.5;
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS reading_time_budget INTEGER DEFAULT 5;
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferred_topics_v2 JSONB DEFAULT '[]'::jsonb;
~~~

~~~python
# backend/app/models/user_preference.py
objective = Column(String(64), nullable=True)
preferred_depth = Column(String(32), nullable=True)
trust_sensitivity = Column(Float, nullable=False, default=0.5)
reading_time_budget = Column(Integer, nullable=False, default=5)
preferred_topics_v2 = Column(JSONB, nullable=False, default=list)
~~~

- [ ] **Step 4: Run migration + tests**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_preference_graph_updates.py -q`
Expected: PASS.

Run: `cd /Users/brian/Projects/Startups/duki-ai-news && bash deployment/deploy.sh`
Expected: Migration 010 applied and app healthy.

- [ ] **Step 5: Commit**

~~~bash
git add backend/migrations/010_add_preference_graph_v1.sql backend/app/models/user_preference.py backend/app/database.py backend/tests/test_preference_graph_updates.py deployment/deploy.sh
git commit -m "feat: add preference graph v1 schema with explicit migration"
~~~

---

### Task 6: Retention Loops (Daily, Weekly, Alerts)

**Files:**
- Create: `backend/migrations/011_add_retention_rule_tables.sql`
- Modify: `backend/app/services/notification_service.py`
- Modify: `backend/app/workers/ingestion_worker.py`
- Create: `backend/tests/test_retention_weekly_digest.py`
- Modify: `deployment/.env.example`

- [ ] **Step 1: Write failing retention loop tests**

~~~python
# backend/tests/test_retention_weekly_digest.py
async def test_weekly_digest_respects_user_locale_and_goal(db_session, user_factory):
    user = user_factory(locale="vi")
    await create_weekly_digest(db_session, user_id=user.id)
    notif = await get_latest_notification(db_session, user.id)
    assert notif.type == "weekly_digest"
    assert "metadata" in notif.__dict__
~~~

- [ ] **Step 2: Run test to verify failure**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_retention_weekly_digest.py -q`
Expected: FAIL due to missing weekly digest pipeline.

- [ ] **Step 3: Implement retention rule storage and generators**

~~~sql
-- backend/migrations/011_add_retention_rule_tables.sql
CREATE TABLE IF NOT EXISTS user_watchlists (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL,
  item_type VARCHAR(32) NOT NULL,
  item_value VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS retention_delivery_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL,
  delivery_type VARCHAR(64) NOT NULL,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
~~~

~~~python
# notification_service.py
async def run_weekly_intelligence_digest(db: AsyncSession) -> int:
    # select eligible users, generate digest, store log
    return delivered_count
~~~

- [ ] **Step 4: Run backend tests and worker loop tests**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_retention_weekly_digest.py tests/test_ingestion_worker_loop.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/migrations/011_add_retention_rule_tables.sql backend/app/services/notification_service.py backend/app/workers/ingestion_worker.py backend/tests/test_retention_weekly_digest.py deployment/.env.example
git commit -m "feat: add retention loop infrastructure for weekly digests and alerts"
~~~

---

### Task 7: Relevance Event Logging and Ranking Blend

**Files:**
- Create: `backend/migrations/012_add_relevance_event_log.sql`
- Modify: `backend/app/api/articles.py`
- Modify: `backend/app/services/agent_service.py`
- Create: `backend/tests/test_ranking_relevance_signals.py`

- [ ] **Step 1: Write failing ranking signal tests**

~~~python
# backend/tests/test_ranking_relevance_signals.py
async def test_unseen_feed_ranking_uses_signal_weights(client, auth_headers):
    r = await client.get("/api/v1/articles/unseen?sort=relevance", headers=auth_headers)
    assert r.status_code == 200
    body = r.json()
    assert "ranking_meta" in body
    assert "weights" in body["ranking_meta"]
~~~

- [ ] **Step 2: Run tests to verify failure**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_ranking_relevance_signals.py -q`
Expected: FAIL due to missing ranking_meta.

- [ ] **Step 3: Add event log table and ranking blend output**

~~~sql
-- backend/migrations/012_add_relevance_event_log.sql
CREATE TABLE IF NOT EXISTS user_relevance_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL,
  article_id UUID NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  event_value DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_user_relevance_events_user_time ON user_relevance_events (user_id, created_at DESC);
~~~

~~~python
# articles.py response shape
return {
  "items": serialized_articles,
  "ranking_meta": {
    "weights": {
      "trust": 0.25,
      "recency": 0.20,
      "topic_match": 0.35,
      "behavior": 0.20,
    }
  },
}
~~~

- [ ] **Step 4: Run backend tests**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_ranking_relevance_signals.py tests/test_article_ordering.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/migrations/012_add_relevance_event_log.sql backend/app/api/articles.py backend/app/services/agent_service.py backend/tests/test_ranking_relevance_signals.py
git commit -m "feat: add relevance event logging and blended ranking metadata"
~~~

---

### Task 8: Trust Layer UX Improvements (Web)

**Files:**
- Create: `web/src/app/components/TrustExplainCard.tsx`
- Modify: `web/src/app/pages/FeedPage.tsx`
- Modify: `web/src/app/pages/ArticlePage.tsx`
- Modify: `web/src/lib/locales/en.ts`
- Modify: `web/src/lib/locales/vi.ts`
- Test: `scripts/test_feed_page.py`

- [ ] **Step 1: Write failing UI smoke assertions**

~~~python
# scripts/test_feed_page.py
assert_text("Source Trust Score")
assert_text("Why this score")
assert_text("Sources used in this analysis")
~~~

- [ ] **Step 2: Run smoke test to verify failure**

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_feed_page.py`
Expected: FAIL because explanation card is not rendered yet.

- [ ] **Step 3: Implement trust explain card with i18n keys**

~~~tsx
// TrustExplainCard.tsx
export function TrustExplainCard({ score, dimensions }: Props) {
  return (
    <section>
      <h4>{t("trust.explainTitle")}</h4>
      <p>{t("trust.explainBody")}</p>
      <ul>{dimensions.map(/* render */)}</ul>
    </section>
  )
}
~~~

- [ ] **Step 4: Run build and web smoke**

Run: `npm --prefix /Users/brian/Projects/Startups/duki-ai-news/web run build`
Expected: PASS.

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_feed_page.py`
Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add web/src/app/components/TrustExplainCard.tsx web/src/app/pages/FeedPage.tsx web/src/app/pages/ArticlePage.tsx web/src/lib/locales/en.ts web/src/lib/locales/vi.ts scripts/test_feed_page.py
git commit -m "feat: add trust explanation UX with bilingual copy"
~~~

---

### Task 9: Deployment and Runbook Updates

**Files:**
- Modify: `deployment/deploy.sh`
- Modify: `deployment/README.md`
- Modify: `deployment/.env.example`

- [ ] **Step 1: Add failing deployment checklist test (script lint-style)**

~~~bash
# quick check script command in CI
rg -n "RETENTION_|PREFERENCE_GRAPH_|ANALYTICS_" deployment/.env.example
~~~

- [ ] **Step 2: Verify failure before env updates**

Run: `rg -n "RETENTION_|PREFERENCE_GRAPH_|ANALYTICS_" /Users/brian/Projects/Startups/duki-ai-news/deployment/.env.example`
Expected: No matches (pre-change), indicating missing documented vars.

- [ ] **Step 3: Update deploy script and docs**

~~~bash
# deploy.sh additions (concept)
info "Verifying required env for retention and ranking..."
require_env RETENTION_WEEKLY_HOUR
require_env PREFERENCE_GRAPH_ENABLED
require_env ANALYTICS_WRITE_KEY
~~~

~~~md
# README.md additions
- New env vars for onboarding, retention schedules, ranking feature flags
- Migration verification steps for 010/011/012
- Post-deploy smoke checklist (health + digest preview + feed ranking)
~~~

- [ ] **Step 4: Run deploy dry validation commands**

Run: `bash -n /Users/brian/Projects/Startups/duki-ai-news/deployment/deploy.sh`
Expected: PASS.

Run: `rg -n "010_add_preference_graph_v1|011_add_retention_rule_tables|012_add_relevance_event_log" /Users/brian/Projects/Startups/duki-ai-news/deployment/README.md`
Expected: PASS with references present.

- [ ] **Step 5: Commit**

~~~bash
git add deployment/deploy.sh deployment/README.md deployment/.env.example
git commit -m "chore: update deployment runbook for preference graph and retention rollout"
~~~

---

### Task 10: End-to-End Validation Gate Before Release

**Files:**
- Modify: `changes.md` (append implementation status checklist)
- Modify: `README.md` (add quality gate commands)

- [ ] **Step 1: Add release checklist section**

~~~md
## Intelligence OS rollout quality gate
- EN/VI parity check passes
- Backend targeted tests pass
- Web build and smoke tests pass
- Migrations 010/011/012 applied in staging
- Deployment README updated
~~~

- [ ] **Step 2: Run full validation bundle**

Run: `cd /Users/brian/Projects/Startups/duki-ai-news/backend && source venv/bin/activate && pytest tests/test_onboarding_intent_flow.py tests/test_digest_preview_activation.py tests/test_preference_graph_updates.py tests/test_retention_weekly_digest.py tests/test_ranking_relevance_signals.py -q`
Expected: PASS.

Run: `node /Users/brian/Projects/Startups/duki-ai-news/web/scripts/check-i18n-parity.mjs`
Expected: PASS.

Run: `npm --prefix /Users/brian/Projects/Startups/duki-ai-news/web run build`
Expected: PASS.

Run: `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_lp_ui.py && python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_feed_page.py && python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_newsforge_smoke.py`
Expected: PASS.

- [ ] **Step 3: Run staging deploy verification**

Run: `bash /Users/brian/Projects/Startups/duki-ai-news/deployment/deploy.sh`
Expected: PASS with healthy services and applied migrations.

Run: `curl -sf http://localhost/health`
Expected: JSON contains status healthy.

- [ ] **Step 4: Capture verification evidence**

~~~md
# release-evidence.md
- command
- result
- timestamp
- owner
~~~

- [ ] **Step 5: Commit**

~~~bash
git add changes.md README.md
git commit -m "docs: add intelligence rollout quality gate and validation checklist"
~~~

---

## Database Migration Decision Rules

Apply migration only when one of these is true:
1. New columns/tables/indexes are required for product behavior, analytics, or retention workflows.
2. Existing column semantics change (data type/default/nullability) in a way not safely handled by startup auto-ALTER.
3. Query performance requires deterministic index additions with production replayability.

Do not add migration when change is UI copy only, display-only i18n key changes, or non-persistent frontend interaction changes.

Policy change in this plan: prefer explicit SQL migration files for all persistent schema evolution; keep `init_db()` idempotent for extension creation and legacy safety only.

---

## Deployment Update Decision Rules

Update deployment files when one of these is true:
1. New environment variables are required.
2. New migration files are introduced.
3. Service startup order or health checks need adjustment.
4. Celery schedules/tasks materially change runtime behavior.

If none apply, document "no deploy script change required" in PR notes.

---

## Web UI Testing Protocol (Mandatory on UI changes)

1. Build check:
- `npm --prefix /Users/brian/Projects/Startups/duki-ai-news/web run build`

2. Existing smoke scripts:
- `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_lp_ui.py`
- `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_feed_page.py`
- `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_newsforge_smoke.py`
- `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_profile_redesign.py`

3. New flow script:
- `python3 /Users/brian/Projects/Startups/duki-ai-news/scripts/test_onboarding_flow.py`

4. Locale checks:
- `node /Users/brian/Projects/Startups/duki-ai-news/web/scripts/check-i18n-parity.mjs`

Release is blocked on any failure.

---

## Execution Order Recommendation

1. Task 1 and Task 2 first (message + measurement)
2. Task 3 and Task 4 second (activation and value-before-signup)
3. Task 5 then Task 6 and Task 7 (schema and behavior evolution)
4. Task 8 after ranking data exists (trust explanation UX)
5. Task 9 and Task 10 as release hardening

This order minimizes rework and gives measurable wins in earliest iterations.
