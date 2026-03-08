---
name: backend
description: "Backend engineering skill for duki-ai-news. Use when: implementing or reviewing FastAPI services, article ingestion pipelines, unseen-feed logic, Redis bloom/bitmap seen tracking, pgvector semantic dedup or search, OpenAI summarization or embeddings, multi-angle summary generation, anchor mapping, source health scoring, NewsForge generation pipeline, provenance storage, Celery/BackgroundTasks workers, JWT auth, Pydantic schemas, SQLAlchemy async models, or any server-side feature from the PRD. Follows patterns from the memory-ai reference backend."
argument-hint: "Describe the feature or service to implement (e.g., 'article ingestion worker', 'unseen feed endpoint', 'multi-angle summarizer', 'source health score service')"
---

# Backend Engineering — duki-ai-news

## Reference Codebase

Adapted from the **memory-ai** FastAPI backend. Mirror its conventions unless a news-specific reason exists to diverge.

| Concern | memory-ai pattern | duki-ai-news adaptation |
|---------|-------------------|------------------------|
| Web framework | FastAPI + Uvicorn | Same |
| ORM | SQLAlchemy 2.0 async + asyncpg | Same |
| Vector store | pgvector `Vector(1536)` | Same — used for semantic dedup AND article search |
| AI provider | OpenAI SDK (GPT-4-turbo, gpt-4o, text-embedding-3-large, Whisper) | Same SDK; add multi-angle + anchor prompts |
| Auth | JWT access (15 min) + refresh (7 days) + Google OAuth | Same |
| File storage | S3/MinIO via boto3 | Same — for article HTML snapshots + media |
| Cache | Redis | Extended: also used for Bloom/bitmap seen tracking |
| Background jobs | FastAPI `BackgroundTasks` (dev) → Celery + Redis (prod) | **Celery required in prod** — ingestion is high-volume |
| Config | Pydantic `BaseSettings` | Same |
| Validation | Pydantic v2 schemas | Same |
| Testing | pytest + pytest-asyncio + ASGI transport | Same |

---

## Project Structure

```
backend/
├── app/
│   ├── api/
│   │   ├── auth.py            # JWT + Google OAuth (from memory-ai)
│   │   ├── articles.py        # Unseen feed, mark-seen, article detail
│   │   ├── sources.py         # Source CRUD, health, crawl settings
│   │   ├── summaries.py       # Multi-angle summaries, anchor endpoints
│   │   ├── newsforge.py       # Draft generation, editorial queue, publish
│   │   ├── digest.py          # SmartDigest, personalization
│   │   ├── preferences.py     # User settings, quiet hours, trust filters
│   │   ├── insights.py        # Analytics, reading patterns
│   │   └── deps.py            # Shared auth/DB dependencies
│   ├── models/
│   │   ├── user.py
│   │   ├── article.py         # Core content model — see Data Models
│   │   ├── source.py          # Feed source + health
│   │   ├── summary.py         # Summaries + provenance
│   │   ├── anchor.py          # Summary-sentence → snapshot offset mapping
│   │   ├── generation_job.py  # NewsForge pipeline state
│   │   └── seen.py            # Exact seen log (bloom is in Redis)
│   ├── services/
│   │   ├── ai_service.py      # OpenAI wrapper (summaries, embeddings, generation)
│   │   ├── ingestion_service.py  # RSS fetch, normalize, dedup, snapshot
│   │   ├── seen_service.py    # Bloom filter + exact DB check
│   │   ├── anchor_service.py  # Summary → snapshot offset mapping
│   │   ├── trust_service.py   # Source health score computation
│   │   ├── newsforge_service.py  # Draft generation + provenance
│   │   └── link_service.py    # Rich URL extraction (from memory-ai)
│   ├── workers/
│   │   ├── ingestion_worker.py   # Celery: fetch → normalize → dedup → store
│   │   ├── summary_worker.py     # Celery: abstractive summary + anchors
│   │   ├── embedding_worker.py   # Celery: generate + store vectors
│   │   └── trust_worker.py       # Celery: periodic source health recompute
│   ├── schemas/               # Pydantic request/response schemas
│   ├── config.py
│   ├── database.py            # Async engine + pgvector setup
│   └── main.py
├── Dockerfile
├── docker-compose.yml         # postgres+pgvector, redis, celery worker
└── tests/
```

---

## Data Models

### Article

```python
class ArticleStatus(str, enum.Enum):
    PENDING    = "pending"    # fetched, not yet summarized
    READY      = "ready"      # summaries + embeddings done
    FLAGGED    = "flagged"    # low-trust or fact-check needed
    REMOVED    = "removed"    # DMCA/takedown

class Article(Base):
    __tablename__ = "articles"

    id              = Column(UUID, primary_key=True, default=uuid4)
    source_id       = Column(UUID, ForeignKey("sources.id"), nullable=False, index=True)
    url             = Column(Text, nullable=False, unique=True, index=True)
    canonical_url   = Column(Text, index=True)        # normalized for dedup
    content_hash    = Column(String(64), index=True)  # sha256 of normalized plaintext
    embedding       = Column(Vector(1536))             # for semantic dedup + search
    title           = Column(Text)
    published_at    = Column(DateTime(timezone=True), index=True)
    ingested_at     = Column(DateTime(timezone=True), server_default=func.now())
    snapshot_path   = Column(Text)                    # S3 key for HTML snapshot
    plaintext       = Column(Text)                    # extracted body, mapped to offsets
    status          = Column(Enum(ArticleStatus), default=ArticleStatus.PENDING, index=True)
    trust_score     = Column(Float)                   # inherited from source at ingest time
    metadata_       = Column("metadata", JSONB)       # fetch headers, paywall flag, etc.
    is_paywalled    = Column(Boolean, default=False)
    is_deleted      = Column(Boolean, default=False)  # soft-delete (DMCA)
```

### Source

```python
class Source(Base):
    __tablename__ = "sources"

    id              = Column(UUID, primary_key=True, default=uuid4)
    user_id         = Column(UUID, ForeignKey("users.id"), index=True)  # null = global
    url             = Column(Text, nullable=False, unique=True)
    feed_url        = Column(Text)
    name            = Column(Text)
    health_score    = Column(Float, default=1.0)   # 0–1; computed by TrustService
    fetch_success_rate  = Column(Float, default=1.0)
    last_fetched_at = Column(DateTime(timezone=True))
    last_success_at = Column(DateTime(timezone=True))
    error_count     = Column(Integer, default=0)
    paywall_flag    = Column(Boolean, default=False)
    is_active       = Column(Boolean, default=True)
```

### Summary & Provenance

```python
class SummaryAngle(str, enum.Enum):
    SUMMARY      = "summary"
    CONTEXT      = "context"
    IMPLICATIONS = "implications"
    COUNTERPOINT = "counterpoint"

class Summary(Base):
    __tablename__ = "summaries"

    id              = Column(UUID, primary_key=True, default=uuid4)
    article_id      = Column(UUID, ForeignKey("articles.id"), nullable=False, index=True)
    angle           = Column(Enum(SummaryAngle), nullable=False)
    text            = Column(Text, nullable=False)
    # provenance
    model           = Column(String(64))
    prompt_template = Column(String(128))
    token_usage     = Column(JSONB)           # {"prompt": N, "completion": N}
    source_offsets  = Column(ARRAY(Integer))  # paragraph indices used
    confidence      = Column(Float)
    created_at      = Column(DateTime(timezone=True), server_default=func.now())
```

### Anchor (explainability)

```python
class Anchor(Base):
    __tablename__ = "anchors"

    id              = Column(UUID, primary_key=True, default=uuid4)
    summary_id      = Column(UUID, ForeignKey("summaries.id"), nullable=False, index=True)
    sentence_index  = Column(Integer)         # position in summary text
    source_offsets  = Column(ARRAY(Integer))  # char offsets into article.plaintext
    snippet         = Column(Text)            # actual quoted text from original
    confidence      = Column(Float)
```

### GenerationJob (NewsForge)

```python
class JobStatus(str, enum.Enum):
    PENDING    = "pending"
    GENERATED  = "generated"
    IN_REVIEW  = "in_review"
    APPROVED   = "approved"
    PUBLISHED  = "published"
    REJECTED   = "rejected"

class GenerationJob(Base):
    __tablename__ = "generation_jobs"

    id              = Column(UUID, primary_key=True, default=uuid4)
    user_id         = Column(UUID, ForeignKey("users.id"), nullable=False)
    prompt          = Column(Text)
    draft           = Column(Text)
    status          = Column(Enum(JobStatus), default=JobStatus.PENDING, index=True)
    editor_id       = Column(UUID, ForeignKey("users.id"), nullable=True)
    # provenance — mandatory, always stored
    model           = Column(String(64))
    temperature     = Column(Float)
    source_article_ids = Column(ARRAY(UUID))   # articles cited
    prompt_template = Column(String(128))
    token_usage     = Column(JSONB)
    ai_watermark    = Column(String(128))       # deterministic hash of job+model+timestamp
    diff_from_draft = Column(Text)              # editor delta (if modified)
    published_at    = Column(DateTime(timezone=True))
```

---

## Service Implementations

### SeenService — unseen guarantee

```python
# services/seen_service.py
class SeenService:
    """Two-layer seen check: Redis Bloom (fast/approximate) → Postgres (exact)."""

    BLOOM_KEY = "seen:{user_id}"
    BLOOM_CAPACITY = 1_000_000
    BLOOM_ERROR_RATE = 0.001

    async def is_seen(self, user_id: UUID, article_id: UUID, url: str) -> bool:
        """Returns True if the article is definitely seen. False = probably unseen."""
        # 1. Fast path: Redis Bloom filter
        if await self.redis.bf().exists(self.BLOOM_KEY.format(user_id=user_id), url):
            return True  # bloom says seen — trust it (no false negatives)
        # 2. Exact path: Postgres
        return await self._db_check(user_id, article_id)

    async def mark_seen(self, user_id: UUID, article_id: UUID, url: str):
        """Add to bloom AND exact log."""
        await self.redis.bf().add(self.BLOOM_KEY.format(user_id=user_id), url)
        # also persist exact record for revision tracking
        await self._db_insert_seen(user_id, article_id)
```

**Key rules:**
- Bloom filter lives in Redis; exact `user_article_seen` table in Postgres
- Bloom error rate ≤ 0.1% (false positives = rare re-delivery, acceptable)
- False negatives = impossible with Bloom (never delivers seen as unseen)
- `mark_seen` is called from: app "mark seen" action + browser extension webhook + read-catcher SDK

### IngestionService — article pipeline

```python
# services/ingestion_service.py — called by ingestion_worker (Celery)
class IngestionService:
    async def ingest(self, source: Source) -> list[Article]:
        entries = await self._fetch_feed(source.feed_url)
        articles = []
        for entry in entries:
            # 1. URL normalize + content hash
            canonical = self._normalize_url(entry.url)
            html, plaintext = await self._fetch_snapshot(canonical)
            content_hash = sha256(plaintext.encode()).hexdigest()

            # 2. Fast dedup: URL exact match
            if await self._url_exists(canonical):
                continue

            # 3. Semantic dedup: embedding cosine distance
            embedding = await ai_service.embed(plaintext[:8000])
            if await self._semantic_duplicate(embedding, threshold=0.97):
                continue

            # 4. Persist article + snapshot
            article = await self._save(canonical, html, plaintext, content_hash, embedding, source)
            articles.append(article)

            # 5. Fire async workers (Celery)
            summary_worker.delay(article.id)
            trust_worker.update_source.delay(source.id)

        return articles
```

**Dedup strategy:**
1. Exact URL match (O(1), index lookup)
2. Content hash match (O(1), index lookup) — catches same content at different URLs
3. Semantic embedding cosine distance > 0.97 (pgvector `<=>` operator) — catches near-duplicates

### AI Service — OpenAI patterns (extended from memory-ai)

```python
# services/ai_service.py

# --- Embedding (same as memory-ai) ---
async def embed(self, text: str) -> list[float] | None:
    if not self._has_valid_key(): return None
    resp = await self.client.embeddings.create(
        model="text-embedding-3-large",
        input=text[:8000]
    )
    return resp.data[0].embedding

# --- Extractive summary (fast, on-ingest) ---
async def extractive_summary(self, plaintext: str, language="en") -> str | None:
    return await self._chat(
        system=f"Extract the 2–3 most important sentences verbatim. Language: {language}.",
        user=plaintext[:6000],
        temperature=0.1, max_tokens=200
    )

# --- Multi-angle abstractive summary ---
async def multi_angle_summary(
    self, plaintext: str, angle: SummaryAngle, language="en"
) -> tuple[str, list[int]] | None:
    """Returns (summary_text, source_paragraph_indices_used)."""
    angle_instructions = {
        SummaryAngle.SUMMARY:      "Write a neutral 2–3 sentence summary.",
        SummaryAngle.CONTEXT:      "In 2–3 sentences, explain the background context a reader needs.",
        SummaryAngle.IMPLICATIONS: "In 2–3 sentences, explain what this means and why it matters.",
        SummaryAngle.COUNTERPOINT: "In 2–3 sentences, present the strongest alternative or opposing perspective.",
    }
    system = (
        f"{angle_instructions[angle]} "
        f"Return JSON: {{\"summary\": \"...\", \"paragraphs_used\": [0, 2, 5]}}. "
        f"Language: {language}."
    )
    # temperature=0.3, response_format=json_object (same pattern as memory-ai grouping)
    result = await self._chat_json(system=system, user=plaintext[:6000], temperature=0.3, max_tokens=300)
    if not result: return None
    return result["summary"], result["paragraphs_used"]

# --- Anchor mapping ---
async def build_anchors(
    self, summary_sentences: list[str], plaintext: str
) -> list[dict] | None:
    """Map each summary sentence to source paragraph offsets + snippet."""
    system = (
        "For each summary sentence, find the paragraph(s) in the article that best support it. "
        "Return JSON array: [{\"sentence_index\": 0, \"source_offsets\": [120, 450], \"snippet\": \"...\", \"confidence\": 0.92}]. "
        "source_offsets are character offsets into the article text."
    )
    user = f"SUMMARY:\n{json.dumps(summary_sentences)}\n\nARTICLE:\n{plaintext[:8000]}"
    return await self._chat_json(system=system, user=user, temperature=0.1, max_tokens=800)

# --- Graceful degradation (same rule as memory-ai) ---
# All methods return None on failure — callers treat None as "not yet available"
```

**Temperature & token guide:**

| Task | Model | Temp | Max tokens |
|------|-------|------|----------|
| Extractive summary | gpt-4-turbo | 0.1 | 200 |
| Multi-angle abstractive | gpt-4-turbo | 0.3 | 300 |
| Anchor mapping | gpt-4-turbo | 0.1 | 800 |
| NewsForge draft | gpt-4-turbo | 0.5 | 2000 |
| Source health reason text | gpt-4-turbo | 0.2 | 150 |
| Weekly digest narrative | gpt-4-turbo | 0.4 | 500 |
| Embeddings | text-embedding-3-large | — | — |

### TrustService — source health score

```python
# services/trust_service.py
class TrustService:
    """Compute a 0–1 health score for a source from automated signals."""

    WEIGHTS = {
        "fetch_success_rate": 0.35,
        "update_cadence":     0.20,  # freshness: publishes ≥ 1 item/day = 1.0
        "paywall_frequency":  0.20,  # 0 paywall = 1.0, all paywall = 0.0
        "spam_similarity":    0.15,  # cosine distance to known spam embeddings
        "user_report_ratio":  0.10,  # user reports / total deliveries
    }

    async def compute(self, source_id: UUID) -> float:
        signals = await self._collect_signals(source_id)
        score = sum(signals[k] * w for k, w in self.WEIGHTS.items())
        await self._persist(source_id, score, signals)
        return round(score, 3)
```

### NewsForgeService — generation pipeline

```python
# services/newsforge_service.py
class NewsForgeService:
    async def generate_draft(
        self,
        user_id: UUID,
        prompt: str,
        source_article_ids: list[UUID]
    ) -> GenerationJob:
        # 1. Fetch source articles + summaries
        context = await self._build_context(source_article_ids)

        # 2. Generate draft (temp=0.5 for creative, but grounded)
        draft, token_usage = await ai_service.generate_draft(prompt, context)

        # 3. Build provenance (mandatory — never skip)
        watermark = self._watermark(user_id, draft)

        job = GenerationJob(
            user_id=user_id,
            prompt=prompt,
            draft=draft,
            model="gpt-4-turbo",
            temperature=0.5,
            source_article_ids=source_article_ids,
            prompt_template="newsforge_v1",
            token_usage=token_usage,
            ai_watermark=watermark,
            status=JobStatus.GENERATED,
        )
        await db.save(job)
        return job

    def _watermark(self, user_id: UUID, draft: str) -> str:
        """Deterministic, non-secret watermark for audit trail."""
        payload = f"{user_id}:{sha256(draft.encode()).hexdigest()}:{datetime.utcnow().isoformat()}"
        return sha256(payload.encode()).hexdigest()[:32]
```

---

## API Endpoints

### Unseen Feed

```
GET  /api/v1/articles/unseen
  ?limit=20&offset=0
  &trust_min=0.5          # filter by source health score
  &angle=summary          # preload a specific summary angle
  &realtime=true          # include articles from last 5 min only
```

Response includes: `id`, `title`, `source`, `trust_score`, `published_at`, `extractive_summary`, `angles_available[]`

### Article Detail

```
GET  /api/v1/articles/{id}
GET  /api/v1/articles/{id}/anchors           # sentence→offset map for explainability UI
GET  /api/v1/articles/{id}/summary?angle=context
POST /api/v1/articles/{id}/mark-seen         # body: {device, method: "app"|"extension"}
```

### Sources

```
POST /api/v1/sources                         # onboard new source (URL/RSS/sitemap)
GET  /api/v1/sources/{id}/health             # score + signals breakdown
PUT  /api/v1/sources/{id}                    # crawl settings, active toggle
```

### NewsForge

```
POST /api/v1/generate                        # {prompt, source_article_ids[]}
GET  /api/v1/generation_jobs/{id}            # status + draft + provenance
PUT  /api/v1/generation_jobs/{id}/review     # editor: {action: approve|reject|modify, diff?}
POST /api/v1/generation_jobs/{id}/publish    # sets status=published, stamps published_at
```

### Semantic Search

```
GET  /api/v1/articles/search?q=...&stream=true   # SSE streaming (same pattern as memory-ai)
```

---

## Worker Architecture (Celery)

```python
# workers/ingestion_worker.py
@celery.task(bind=True, max_retries=3, default_retry_delay=60)
async def ingest_source(self, source_id: str):
    """Fetch + dedup + store new articles for one source."""
    try:
        await ingestion_service.ingest(UUID(source_id))
    except Exception as exc:
        raise self.retry(exc=exc)

# workers/summary_worker.py
@celery.task
async def generate_summaries(article_id: str):
    """Generate all 3 angles + extractive + anchors for one article."""
    for angle in SummaryAngle:
        text, offsets = await ai_service.multi_angle_summary(plaintext, angle)
        anchors = await ai_service.build_anchors(sentences, plaintext)
        await db.save_summary_and_anchors(...)
```

**Celery schedule (beat):**

| Task | Schedule |
|------|----------|
| Ingest all active sources | Every 5 min |
| Recompute source health scores | Every 30 min |
| Generate missed summaries (backfill) | Every 10 min |
| Expire old article snapshots | Daily |
| Send SmartDigest notifications | Per user/schedule |

**Dev fallback**: Use FastAPI `BackgroundTasks` for single-process dev mode. Switch to Celery for any load testing or staging.

---

## Auth Pattern (from memory-ai, unchanged)

- JWT access token: 15 min, `sub` = user_id (UUID)
- Refresh token: 7 day, stored in `refresh_tokens` table
- Google OAuth: ID token verification via `google-auth`
- `get_current_user` dependency in `deps.py` — used on all authenticated routes
- Enterprise: add SSO via SAML/OIDC as separate auth provider (v2)

---

## Error Handling Conventions

| Scenario | Response |
|----------|----------|
| Article not found | 404 `HTTPException` |
| Not authorized (wrong user) | 403 `HTTPException` |
| AI service unavailable | 200 with `summary: null` — never fail the request |
| Ingestion fetch error | Log WARN; increment `source.error_count`; do not surface to user |
| Generation job failure | Set `status=rejected`, store error in `metadata_`; surface to editor |
| Takedown request | Soft-delete (`is_deleted=True`), log to audit table, return 204 |

---

## Testing Conventions (from memory-ai)

- `pytest` + `pytest-asyncio` + `httpx` ASGI transport — no live server needed
- Tests use live PostgreSQL (no mocking DB); Redis stub via `fakeredis`
- Test order: register → login → feature under test (no shared state)
- Cover all three dedup paths in `test_ingestion.py`
- Cover both bloom and exact seen paths in `test_seen_service.py`
- Cover all `SummaryAngle` values in `test_ai_service.py`

---

## Procedure: Implementing a New Feature

1. **Identify the PRD section** (see [prd.md](../../prd.md)) and clarify the data shape
2. **Add model** in `app/models/` (async SQLAlchemy, UUID PK, soft-delete if content)
3. **Add Pydantic schema** in `app/schemas/` (separate request/response shapes)
4. **Add service** in `app/services/` — business logic only, no HTTP concerns
5. **Add API route** in `app/api/` — thin handler: validate → call service → return schema
6. **Add Celery task** in `app/workers/` if the operation is async/long-running
7. **Register route** in `main.py`
8. **Write tests**: one happy path + one error path per endpoint; one per service method

---

## Key Constraints

- **Provenance is mandatory for all AI-generated content** — never publish a `GenerationJob` without `ai_watermark`, `model`, `source_article_ids`, and `token_usage` populated
- **Soft-delete only for articles** — hard-delete only on explicit GDPR/CCPA user data request
- **Never serve full paywalled content** — store snapshot for internal anchor resolution only; serve excerpt + original link to user
- **Graceful AI degradation** — all AI calls return `None` on failure; API responses always succeed with nullable AI fields
- **Bloom filter is append-only** — never remove entries from user bloom; use exact DB table for revision/update re-delivery decisions
