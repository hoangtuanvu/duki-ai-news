# DukiNews — Product Strategy Canvas
> Version 1.0 · March 2026 · Living document — revisit quarterly

---

## TL;DR

DukiNews is building the **world's first truly personalized, explainable, and trust-anchored AI news intelligence platform** — starting with the underserved Vietnamese-English bilingual market and growing into the global professional knowledge-worker segment. Our core promise: **you will never read the same story twice, and every AI summary can be traced back to its exact source**.

---

## 1. Vision

### How do we inspire people?
> *"Read what matters. Trust what you read. Never miss what's new."*

We believe the news should work for the reader — not for advertisers, not for algorithms chasing clicks. A world with DukiNews means every person wakes up to the exact stories they haven't seen yet, explained from multiple angles, with complete source transparency — in their own language.

### What are we aspiring to achieve?
- Become the **default AI news intelligence layer** for knowledge workers, researchers, and informed citizens in Vietnam and Southeast Asia — and eventually globally.
- Make AI-assisted journalism **fully transparent** — every AI claim traceable to a real source, every generated article provenance-stamped.
- Eliminate news duplication noise globally. No one should waste time re-reading the same story from a different outlet.

### What values do we uphold?
- **Transparency first** — every AI action is explainable and source-backed.
- **Reader sovereignty** — the user controls their feed, their sources, their seen history.
- **Signal over noise** — we surface less, but what we surface is always more relevant.
- **Trust as infrastructure** — source credibility is a first-class product feature, not a policy footnote.

---

## 2. Market Segments

> Market defined by the *problem users are trying to solve* — not by demographics.

### Segment 1 — The Overwhelmed Professional (Primary Beachhead)
**JTBD:** *"When I start my workday, I want to quickly understand what's new and relevant in my domain — without wasting time on stories I've already seen or that don't matter to me."*

- **Who:** Technology professionals, developers, product managers, researchers, startup founders, investors — aged 25–45.
- **Pain:** Information overload. They follow 10–20 sources, get duplicate stories constantly, and can't separate signal from noise in under 10 minutes.
- **Desired outcome:** Start each day with 5–10 truly new, high-signal stories — already understood, not just listed.
- **Constraint:** No time to filter. Needs AI to do the curation work.
- **Why first:** Highest willingness to pay for tools that save time. They reference news in meetings, decisions, and work output. They evangelize great tools within their networks. Already comfortable paying for Feedly, Perplexity, or Notion.

### Segment 2 — The Vietnamese Bilingual News Reader (Geographic Wedge)
**JTBD:** *"When I want to understand global news from an AI perspective, I need it in Vietnamese — or at least explained with Vietnamese context — because English-only AI tools feel distant and imprecise."*

- **Who:** Vietnamese professionals, students, journalists, and internationally-aware citizens — Vietnam's 25M+ internet users aged 18–40.
- **Pain:** No AI news product speaks their language with full depth. Google News and Feedly exist but have no AI intelligence layer in Vietnamese. Perplexity is English-heavy.
- **Desired outcome:** International-quality AI news analysis, delivered in Vietnamese, grounded in trusted local and global sources.
- **Constraint:** Language. Budget sensitivity — price sensitivity higher than Segment 1.
- **Why first/second:** Greenfield with no credible AI-native competitor. DukiNews already has EN/VI i18n. First-mover advantage creates a durable localization moat.

### Segment 3 — The Digital-First Media Team / Solo Journalist (B2B Expansion)
**JTBD:** *"When I need to draft breaking coverage quickly, I want an AI co-pilot that helps me structure the story, cites the right sources, and keeps an audit trail for editorial accountability."*

- **Who:** Vietnamese digital newsrooms, independent journalists, content writers, and media startups needing speed-to-publish without sacrificing credibility.
- **Pain:** High time-to-publish pressure, lack of editorial tools that include AI assistance with provenance.
- **Desired outcome:** AI-assisted draft in minutes, with full source attribution built in — ready for human editing and publish.
- **Constraint:** Must have human oversight; cannot publish AI hallucinations. Budget tied to editorial outcomes.
- **Why third:** Requires more sales motion (B2B). But NewsForge is already built — it's a fast second segment to monetize once core feed product has traction.

---

## 3. Cost Position

**DukiNews is a Premium Value product — NOT a low-cost competitor.**

| Cost Dimension | Our Stance |
|---|---|
| AI inference (summaries, Q&A) | Tiered: extractive on free, LLM on Pro/Enterprise — control cost without degrading free UX |
| Infrastructure (Postgres, Redis, Celery) | Optimize for scale on modest infra (current: DO Droplet 4GB RAM, 2 vCPU) |
| Customer acquisition | Primarily product-led and community-led; minimize paid CAC in early stage |
| Pricing vs. market | $9/mo Pro — competitive with Feedly ($8/mo), dramatically cheaper than Perplexity ($20/mo) for equivalent AI research value |

**We optimize for: value delivered per AI query, retention, and ARPU — not raw user volume at low cost.**

The unit economics goal: LTV > 5× CAC, with target payback period under 6 months for Pro subscribers.

**Starbucks not Southwest:** We are NOT trying to be the cheapest news aggregator. We charge for intelligence, transparency, and time saved — not for content volume.

---

## 4. Value Propositions

### For Segment 1 — The Overwhelmed Professional

| | |
|---|---|
| **What before** | Drowning in 50+ unread articles across Feedly, email newsletters, and Twitter. Wastes 30+ min each morning and still misses important stories. Re-reads the same story from 3 different outlets. |
| **How** | DukiNews delivers only the articles the user *hasn't seen yet*, ranked by their actual interest profile — with a multi-angle AI summary (Summary / Context / Implications / Debate) and every claim traced to its source sentence. Morning brief in under 5 minutes. |
| **What after** | Arrives at meetings informed, not overwhelmed. Catches genuinely new developments every day. Trusts the summary because they can click through to the exact source paragraph. Stops second-guessing whether they missed something important. |
| **Alternatives today** | Feedly (no true dedup, single-angle summaries) · Perplexity (no personalized feed, cold-start every query) · Twitter/X (high noise, zero trust signals) · Email newsletters (too slow, no dedup, inbox overload) |

---

### For Segment 2 — The Vietnamese Bilingual Reader

| | |
|---|---|
| **What before** | Relegated to VnExpress or Tuoi Tre for Vietnamese content — good for local news but no AI analysis, no multi-angle context, no global source integration. Or struggles with English-only AI tools that feel foreign and imprecise. |
| **How** | DukiNews delivers Vietnamese AND English news intelligence in a single bilingual feed — with AI summaries in the user's preferred language, sourced from both trusted local Vietnamese outlets and global publications. Full UI in Vietnamese. |
| **What after** | Feels like a truly global knowledge citizen — understanding international AI/tech/finance developments in their own language, with local context. Shares DukiNews summaries in Vietnamese WhatsApp/Zalo groups, driving organic growth. |
| **Alternatives today** | VnExpress / Tuoi Tre (Vietnamese but no AI intelligence) · Google News (no AI depth) · Perplexity (English-centric) · Nothing that does both well simultaneously |

---

### For Segment 3 — The Digital-First Media Team

| | |
|---|---|
| **What before** | Journalist/editor spends 3–4 hours researching, structuring, and drafting a breaking story — manually citing sources, with no audit trail if an error is found later. AI tools like ChatGPT generate plausible-sounding drafts with no provenance. |
| **How** | NewsForge gives the editorial team an AI co-pilot that drafts from real, cited articles — with mandatory provenance panel (prompt, sources, model, timestamp), human-review gate before publish, and AI watermarking. Built-in hallucination flags. |
| **What after** | Draft-to-publish time drops from 4 hours to 45 minutes. Every published piece has an auditable AI contribution log. Editorial accountability is preserved. The newsroom moves faster without sacrificing credibility. |
| **Alternatives today** | ChatGPT / Claude (no provenance, no editorial workflow) · Manual research (slow) · Perplexity Pages (no editorial workflow, no watermarking) |

---

## 5. Trade-offs — What We Will NOT Do

Strategic focus requires saying no. These are firm out-of-scope decisions:

| We Will NOT | Why This Creates Focus |
|---|---|
| ❌ Build a social/comments layer | Increases moderation complexity, shifts identity to "social network" — dilutes the intelligence brand |
| ❌ Create or publish original journalism without human oversight | Legal, trust, and hallucination risk. NewsForge always requires a human publish gate |
| ❌ Chase general consumer / entertainment news | The market is SmartNews / Flipboard territory. We focus on professional-grade signal and intelligence |
| ❌ Go ad-supported (free for all) | Ad incentives misalign with our "signal over noise" brand. Every ad optimizes for clicks, not reader value |
| ❌ Aggregate from paywalled content without authorization | Legal risk + publisher relationship damage. We flag paywalls, drive traffic to originals |
| ❌ Expand beyond EN/VI until Vietnam + Pro segment is validated | Premature language expansion drains engineering; win the wedge first |
| ❌ Build general-purpose Q&A (compete with Perplexity head-on) | Our AI Agent is grounded in the user's personalized source set — that's the moat. We are NOT a web-search alternative |
| ❌ Enterprise team features before individual Pro is proven | Sequencing matters: prove ARPU on individual, then layer enterprise |

---

## 6. Key Metrics

### North Star Metric
> **Weekly Active Readers (WAR)** — unique users who open DukiNews and read ≥1 article in a 7-day window.

**Why:** WAR captures the core loop — if we're delivering real daily/weekly value (right articles, unseen, well-summarized), WAR grows. It's a downstream composite of acquisition + retention + engagement. Every product decision should move WAR.

---

### OMTM — Q2 2026 (One Metric That Matters This Quarter)
> **7-Day Retention Rate for new Pro subscribers — target: ≥ 60%**

**Why this quarter:** We have users signing up but need to prove the product earns *daily habit formation*. If users return reliably in the first 7 days, LTV is predictable and paid acquisition becomes viable. At <60% 7-day retention, fixing the loop is more valuable than any other initiative.

---

### Supporting Metrics Dashboard

| Metric | Target (Q2 2026) | Why It Matters |
|---|---|---|
| Dedup accuracy (false re-delivery rate) | < 2% | Core product promise — "never re-read" |
| AI Agent query satisfaction (thumbs up rate) | ≥ 70% | Trust in AI quality |
| Summary helpfulness rating | ≥ 80% | Perceived value of AI work |
| Morning Brief open rate | ≥ 40% | Digest engagement = habit signal |
| Source anchor click-through rate | ≥ 15% | Explainability feature adoption |
| NewsForge draft-to-publish conversion | ≥ 30% | B2B segment validation |
| MRR growth | ≥ 20% MoM | Business viability |
| Vietnamese-language session % | ≥ 35% of sessions | Market penetration signal |

---

## 7. Growth Strategy

### Growth Model: Product-Led Growth (PLG) → Community-Led → Sales-Assisted for B2B

**Phase 1 — PLG Core (Now → Q3 2026)**

The product itself is the primary acquisition mechanism:

- **Free tier as the funnel:** Free users get the unseen feed + limited AI summaries. The quality of the unseen-first experience is the demo — users hit limits and upgrade.
- **Viral loop 1 — Morning Brief sharing:** When a user shares a Morning Brief summary, it links back to DukiNews with an invitation prompt (guest trial). The content itself is marketing.
- **Viral loop 2 — Explainable summary links:** Share a specific article with its multi-angle analysis. Recipient sees value, signs up.
- **Guest Trial:** Non-registered visitors get 5 free AI summaries (already implemented). Reduces friction to first value moment.

**Phase 2 — Community-Led Growth (Q3–Q4 2026)**

- **Vietnamese community channels:** Zalo groups, Facebook groups for tech professionals, YouTube reviewers. Sponsor/partner with key Vietnamese tech creators.
- **Product Hunt launch** (English market): The unseen-first + explainable AI angle is highly shareable in the PH/HN/IndieHackers communities. Target a Top Product of the Day launch.
- **Twitter/X content loop:** Share AI-generated insight clips from DukiNews (bite-sized multi-angle summaries on trending topics). Opens → signups.

**Phase 3 — Sales-Assisted B2B (Q4 2026–Q1 2027)**

- **NewsForge B2B pilot:** Identify 3–5 Vietnamese media companies (e.g., VnExpress, Báo Mới, startup-focused digital outlets). Offer white-label or team pilot.
- **API reseller channel:** Offer `unseen` feed API and AI analysis endpoint to aggregators, HR/intelligence platforms, and enterprise knowledge tools.

**Unit Economics Targets**

| Metric | Target |
|---|---|
| Free → Pro conversion rate | 8–12% |
| Pro Average ARPU | $9/mo |
| Estimated CAC (PLG, organic) | < $15 |
| Target LTV (12-mo retention × ARPU) | $72–108 |
| LTV:CAC ratio | > 5× |

---

## 8. Capabilities

### What We Must Excel At To Win

| Capability | State Today | Priority |
|---|---|---|
| **Unseen deduplication engine** (Bloom + DB) | ✅ Built | Maintain + optimize |
| **Multi-angle AI summarization** (Summary / Context / Implications / Debate) | ✅ Built | Improve quality continuously |
| **AI Agent** — grounded Q&A over personalized feed | ✅ Built | Improve answer quality; reduce hallucination |
| **Source trust scoring** | ✅ Built (basic) | Add political/ownership dimension |
| **Bilingual EN/VI support** (i18n + AI summaries) | ✅ Partial | Full AI summary quality in Vietnamese |
| **NewsForge editorial pipeline** | ✅ Built (basic) | Harden for B2B; add diff view, fact-check hooks |
| **Mobile app** (React Native / Expo) | ✅ Built | Close UX gap vs SmartNews notifications |
| **Browser extension (Read-Catcher)** | ✅ Built | Stability + cross-device sync |
| **Real-time push notifications** | ✅ Built | Smart throttling; zero-noise rules |
| **Personalization engine** (topic ranking, engagement signal) | 🔧 Improving | Upgrade to ML-based ranking (vs. simple filters) |
| **Vietnamese AI quality** (summaries, agent responses) | 🔧 Improving | Model fine-tuning or prompt engineering for VI |
| **Source Health + provenance anchors** | ✅ Built | Anchor UI needs more adoption |

### Build vs. Partner

| Function | Decision | Rationale |
|---|---|---|
| **LLM inference** | Partner (OpenAI / Anthropic) | Commoditizing fast; build the layer above, not the model |
| **Search / vector DB** | Build on top of pgvector (already in stack) | Cost-efficient at current scale; own the data moat |
| **Email delivery** | Partner (existing email transport) | Not a differentiator |
| **Payments** | Partner (LemonSqueezy) | Already integrated; low switching cost |
| **Push notifications** | Partner (FCM/APNs) | Standard; focus on smart rules layer |
| **Fact-check signals** | Partner (third-party API) optionally | Build hooks, partner for data |
| **Dedup / bloom / personalization** | Build | Core IP and moat |
| **Vietnamese NLP quality** | Build (prompt engineering + fine-tune if needed) | Geographic moat; cannot outsource |

---

## 9. Can't / Won't — Defensibility

### Why Can't Competitors Copy This Easily?

**1. Unseen-First Engine (Technical Moat)**
The combination of Redis Bloom filters + per-user Postgres seen history + semantic embedding dedup + cross-device Read-Catcher sync is non-trivial to replicate. Competitors would need 6–12 months of engineering to reach equivalent accuracy. Feedly has not shipped true per-user dedup in 15+ years of operation.

**2. Vietnamese Market Moat (Localization + First-Mover)**
Being first with a full-stack AI news intelligence product in Vietnamese creates compounding advantages: user trust, local source partnerships, SEO/ASO presence, and community. The Vietnamese market requires localization of AI summary quality (not just UI translation) — this takes months of iteration. English-only players (Perplexity, Feedly) cannot replicate this quickly at low cost.

**3. Explainable AI Journalism (Trust Brand Moat)**
No competitor has shipped full source-anchored summaries where every AI sentence links to the original paragraph. Being the *first* to build this creates a narrative moat: DukiNews = the trustworthy AI news platform. When competitors copy the feature, they will be seen as following us.

**4. Integrated Seen History (Data Moat)**
Every "mark seen" event across web, mobile, and extension generates proprietary behavioral data on reading patterns. Over time, this enables better personalization than any cold-start competitor. The longer a user is on DukiNews, the more personalized the experience becomes — creating increasing switching costs.

**5. NewsForge Editorial Workflow (B2B Stickiness)**
Once a newsroom integrates their publish workflow around NewsForge's provenance+audit trail, switching costs are high (audit logs, institutional trust, team training). This is the same stickiness that keeps teams on Notion or Figma.

### Barriers to New Entrants

| Barrier | Strength | Notes |
|---|---|---|
| Engineering complexity of seen-dedup at scale | High | Multi-layered: Bloom + DB + semantic + cross-device |
| Vietnamese language AI quality | High | Requires months of tuning and local data |
| Source relationship / RSS onboarding | Medium | Time-consuming but not technically impossible |
| User reading history data | Medium → High | Grows with more users; late entrants start cold |
| Editorial trust brand | Medium | Built over time through provenance features; hard to claim retroactively |
| Payment / compliance infrastructure | Low | Table stakes for any SaaS |

---

## 10. Strategy Coherence Check

> Does the strategy hold together? Each element should reinforce the others.

- **Vision** (unseen, trustworthy, multilingual) → directly drives **Segment 1** (professionals want signal over noise) and **Segment 2** (Vietnamese want AI news in their language). ✅
- **Premium value cost position** → consistent with **B2B and Pro pricing**, not attempting to win on lowest cost. ✅
- **Explainable AI** value prop → feeds the **trust brand moat** in defensibility. ✅
- **PLG growth** → requires **free tier quality** to be excellent — aligns with investing in AI summary quality. ✅
- **Trade-offs** (no social layer, no entertainment, no ad model) → protect the **signal-over-noise brand** and prevent distraction from core capabilities. ✅
- **North Star (WAR)** → depends on daily habit formation, which requires the **unseen-first engine** to be accurate (otherwise users churn). ✅
- **Vietnamese market** → served by **EN/VI capabilities** and **localization moat** in defensibility. ✅

**Critical coherence risk:** If AI summary quality (especially in Vietnamese) is poor, the premium value position collapses and WAR won't grow. Quality of AI output is the single most important ongoing investment.

---

## 11. Critical Hypotheses (What Must Be True)

These assumptions underpin the strategy. If any are false, the strategy must be revisited.

| # | Hypothesis | Risk Level | How to Validate |
|---|---|---|---|
| H1 | Professional users value unseen-first dedup enough to pay $9/mo | **High** | Measure free→Pro conversion on "hit limit" moments; survey churned users |
| H2 | Vietnamese professionals will pay for AI news in their language | **High** | Run focused VN-market campaign; measure sign-up, retention, and upgrade rates |
| H3 | Multi-angle summaries meaningfully reduce reading time vs. raw articles | **Medium** | A/B test: show multi-angle vs. single summary; measure time-to-decision on article |
| H4 | Source anchors increase user trust and reduce churn | **Medium** | A/B test anchor display vs. no anchors; measure retention and satisfaction NPS |
| H5 | NewsForge B2B has willingness-to-pay in Vietnamese newsrooms | **High** | Pilot with 3 newsrooms; measure time-to-publish reduction and renewal intent |
| H6 | PLG funnel converts at 8–12% free→Pro without sales effort | **High** | Track conversion funnel in detail; identify drop-off points |
| H7 | Perplexity will NOT add a personalized feed product in H1 2026 | **Medium** | Monitor product announcements quarterly; have contingency response ready |
| H8 | Read-Catcher cross-device sync meaningfully reduces false re-deliveries | **Low** | Already measurable via dedup accuracy metric; track browser extension active users |

---

## 12. Validation Experiments (Low-Effort, High-Learning)

Run these experiments before committing large engineering resources to related features:

| Experiment | Hypothesis Tested | Effort | Metric |
|---|---|---|---|
| **VN-market landing page** — Vietnamese-copy LP with localized social proof | H2 | Low (1 week) | Sign-up rate vs EN LP; VN session retention |
| **Free tier limit gate** — Show upgrade prompt at 5 AI summaries; A/B test copy variants | H1, H6 | Low (3 days) | Upgrade CTA click rate; conversion rate |
| **Morning Brief share-to-invite** — Add "Share this brief" button with attribution tracking | H1, PLG loop | Low (2 days) | Share rate; referred sign-up conversion |
| **Source anchor prominence A/B** — Show anchors inline vs. collapsed toggle | H4 | Low (2 days) | Anchor CTR; session length; trust survey |
| **Multi-angle vs. single summary A/B** — 50% see 4 angles, 50% see summary only | H3 | Medium (1 week) | Time on article card; save/share rate; 7-day retention |
| **NewsForge demo for 3 VN newsrooms** — Manual white-glove pilot, measure time saved | H5 | Medium (2 weeks) | Hours saved per article; willingness to pay survey |
| **Pricing page clarity test** — Show explicit Feedly/Perplexity comparison table | H1, H6 | Low (1 day) | Upgrade rate on pricing page |

---

## 13. 90-Day Execution Priorities (Q2 2026)

These are the highest-leverage moves to validate the strategy immediately:

### Week 1–4: Close Retention Leaks
- [ ] Audit 7-day retention cohorts — identify top 3 drop-off moments after sign-up
- [ ] Improve onboarding flow: immediate "unseen feed" value within first 60 seconds
- [ ] Add Morning Brief share-to-invite (low-effort growth loop)

### Week 5–8: Vietnamese Market Push
- [ ] Launch Vietnamese-copy landing page
- [ ] Audit AI summary quality in Vietnamese for top 10 topic types; fix worst offenders
- [ ] Reach out to 3 Vietnamese tech/news communities for partnership or sponsorship

### Week 9–12: Pro Tier Validation
- [ ] Run free-tier limit gate experiment (A/B test upgrade prompts)
- [ ] Add explicit Feedly/Perplexity comparison to pricing page
- [ ] Source anchor A/B test — measure trust and retention impact

### Ongoing
- [ ] Monthly competitor scan (Perplexity, OpenAI News, Feedly Leo)
- [ ] Weekly OMTM review: 7-day Pro retention rate
- [ ] Quarterly strategy review against H1–H8 hypotheses

---

## Appendix: Competitive Position Summary

| Dimension | DukiNews | Feedly | Perplexity | Ground.news |
|---|---|---|---|---|
| **Core promise** | Unseen-first + explainable AI | RSS curation + Leo AI | Web-wide research synthesis | Bias transparency |
| **Personalization depth** | High (seen history, topics, trust) | Medium (topics, entities) | None (cold-start) | Low |
| **AI analysis** | Multi-angle, source-anchored | Single-angle extractive | Synthesis, no feed | None |
| **Vietnamese support** | Full (UI + AI summaries) | None | Partial (LLM) | None |
| **Dedup / unseen** | True per-user dedup | Partial | None | None |
| **Price** | $9/mo Pro | $8/mo Pro | $20/mo Pro | $9.99/mo |
| **Content creation tools** | NewsForge (full) | None | Pages (limited) | None |

**Our white space:** The top-right quadrant of the positioning map — **Deep AI Analysis + Deep Personalization** — is ours alone to claim. No competitor credibly occupies it today.

---

*Strategy owner: Brian · Next review: June 2026 · Linked to: PRD, competitive-analysis.md, agentic-workflow.md*
