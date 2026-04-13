from contextlib import asynccontextmanager
import asyncio
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api import (
    auth,
    articles,
    sources,
    newsforge,
    personalization,
    admin,
    payment,
    notifications,
    public,
    feedback,
    discovery,
    agent,
    trends,
    dashboard,
    reasoning,
    referral,
)
from app.database import init_db, AsyncSessionLocal
from app.config import settings
from sqlalchemy import select
import app.models  # noqa: F401

logger = logging.getLogger(__name__)


async def _fetch_source(source_id, *, latest_only: bool = True):
    """Ingest one source in its own isolated session and transaction."""
    from uuid import UUID as _UUID
    from app.models.source import Source
    from app.services import ingestion_service

    async with AsyncSessionLocal() as session:
        try:
            result = await session.execute(
                select(Source).where(Source.id == _UUID(str(source_id)))
            )
            src = result.scalar_one_or_none()
            if not src:
                return 0
            articles = await ingestion_service.ingest_source(
                src, session, latest_only=latest_only
            )
            await session.commit()
            return len(articles)
        except Exception as e:
            await session.rollback()
            logger.error("Auto-fetch failed for source %s: %s", source_id, e)
            return 0


async def _auto_fetch_loop():
    """Periodic background loop to fetch latest news from all active sources.

    Starts immediately on launch (no initial delay) so newly seeded sources
    are ingested right away.  Each source runs in its own DB session so a
    failure on one source never rolls back another source's articles.
    """
    from datetime import timedelta, datetime, timezone
    from app.models.source import Source

    first_run = True
    while True:
        if not first_run:
            await asyncio.sleep(60)  # Check every minute after the first pass
        first_run = False

        logger.info("Auto-fetch: checking sources for scheduled ingestion")
        try:
            # Read the list of due sources in a short-lived read session
            async with AsyncSessionLocal() as db:
                result = await db.execute(
                    select(Source).where(Source.is_active == True)
                )
                sources_list = result.scalars().all()

            now = datetime.now(timezone.utc)
            due_ids = []
            for source in sources_list:
                interval = (
                    source.fetch_interval_minutes
                    or settings.AUTO_FETCH_INTERVAL_MINUTES
                )
                if source.last_fetched_at:
                    next_fetch = source.last_fetched_at + timedelta(minutes=interval)
                    if now < next_fetch:
                        continue  # Not due yet
                due_ids.append(source.id)

            total_articles = 0
            for sid in due_ids:
                total_articles += await _fetch_source(sid, latest_only=True)

            if total_articles:
                logger.info(
                    "Auto-fetch: ingested %d articles from %d sources",
                    total_articles,
                    len(due_ids),
                )
        except Exception as e:
            logger.error("Auto-fetch loop error: %s", e)


async def _notification_loop():
    """Periodic loop to generate automated notifications (digest, re-engagement)."""
    from app.services import notification_service

    while True:
        # Run daily at ~8 AM UTC check (every hour, only processes if not already sent)
        await asyncio.sleep(3600)
        try:
            async with AsyncSessionLocal() as db:
                await notification_service.run_scheduled_notifications(db)
                await db.commit()
        except Exception as e:
            logger.error("Notification loop error: %s", e)


async def _trend_computation_loop():
    """Periodic loop to compute trending topics — runs immediately, then every 2 hours."""
    from app.services.agent_service import compute_trends

    while True:
        try:
            async with AsyncSessionLocal() as db:
                trends = await compute_trends(db)
                await db.commit()
                if trends:
                    logger.info("Trend computation: %d topics updated", len(trends))
                else:
                    logger.info("Trend computation: no trending topics found")
        except Exception as e:
            logger.error("Trend computation loop error: %s", e)
        await asyncio.sleep(7200)  # Every 2 hours


async def _seed_discovery_pool():
    """Seed the source discovery pool on startup (idempotent)."""
    from app.services.discovery_service import seed_discovery_pool

    async with AsyncSessionLocal() as db:
        try:
            added = await seed_discovery_pool(db)
            await db.commit()
            if added > 0:
                logger.info("Discovery pool: %d new sources seeded", added)
        except Exception as e:
            await db.rollback()
            logger.warning("Discovery pool seed failed (non-fatal): %s", e)


async def _seed_default_sources():
    """Seed default sources on first startup if none exist."""
    from app.models.source import Source
    from app.api.admin import DEFAULT_SOURCES

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(Source).limit(1))
        if result.scalar_one_or_none() is not None:
            return  # Sources already exist

        logger.info("Seeding %d default news sources", len(DEFAULT_SOURCES))
        for src_data in DEFAULT_SOURCES:
            source = Source(
                url=src_data["url"],
                feed_url=src_data["feed_url"],
                name=src_data["name"],
            )
            db.add(source)
        await db.commit()
        logger.info("Default sources seeded successfully")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Create database tables on startup, seed sources, start auto-fetch."""
    if (
        settings.ENVIRONMENT.lower() == "production"
        and "localhost" in settings.FRONTEND_URL
    ):
        logger.warning(
            "FRONTEND_URL is set to %s in production; email verification links will point to localhost. "
            "Set FRONTEND_URL to your public web domain (for example: https://dukiai-news.com).",
            settings.FRONTEND_URL,
        )

    # Warn loudly when default secrets are used (critical in production)
    _DEFAULT_SECRET = "your-secret-key-change-in-production-use-openssl-rand-hex-32"
    _DEFAULT_ADMIN_KEY = "change-me-admin-setup-key"
    if settings.SECRET_KEY == _DEFAULT_SECRET:
        logger.warning(
            "SECRET_KEY is the placeholder default — JWT tokens can be forged! "
            "Set SECRET_KEY to a random 32-byte hex value (openssl rand -hex 32) in .env."
        )
    if settings.ADMIN_SETUP_KEY == _DEFAULT_ADMIN_KEY:
        logger.warning(
            "ADMIN_SETUP_KEY is the well-known default value — any user could promote "
            "themselves to admin. Change ADMIN_SETUP_KEY in .env before going to production."
        )

    await init_db()
    await _seed_default_sources()
    await _seed_discovery_pool()

    # Start auto-fetch background task
    fetch_task = asyncio.create_task(_auto_fetch_loop())
    # Start notification scheduler
    notif_task = asyncio.create_task(_notification_loop())
    # Start trend computation
    trend_task = asyncio.create_task(_trend_computation_loop())
    yield
    fetch_task.cancel()
    notif_task.cancel()
    trend_task.cancel()
    try:
        await fetch_task
    except asyncio.CancelledError:
        pass
    try:
        await notif_task
    except asyncio.CancelledError:
        pass
    try:
        await trend_task
    except asyncio.CancelledError:
        pass


app = FastAPI(
    lifespan=lifespan,
    title="Duki AI News API",
    description="Backend API for Duki AI News — unseen-first news delivery",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# Build a specific list of allowed origins — "*" with credentials is rejected by browsers.
_allowed_origins: list[str] = [settings.FRONTEND_URL.rstrip("/")]
if settings.ENVIRONMENT.lower() != "production":
    # Permit common local dev ports when not in production
    for _dev_port in ["5173", "5174", "3000", "8080"]:
        _origin = f"http://localhost:{_dev_port}"
        if _origin not in _allowed_origins:
            _allowed_origins.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/auth", tags=["Authentication"])
app.include_router(articles.router, prefix="/api/v1/articles", tags=["Articles"])
app.include_router(sources.router, prefix="/api/v1/sources", tags=["Sources"])
app.include_router(newsforge.router, prefix="/api/v1", tags=["NewsForge"])
app.include_router(
    personalization.router, prefix="/api/v1/personalization", tags=["Personalization"]
)
app.include_router(admin.router, prefix="/api/v1/admin", tags=["Admin"])
app.include_router(payment.router, prefix="/api/v1/payment", tags=["Payment"])
app.include_router(
    notifications.router, prefix="/api/v1/notifications", tags=["Notifications"]
)
app.include_router(public.router, prefix="/api/v1/public", tags=["Public"])
app.include_router(feedback.router, prefix="/api/v1/feedback", tags=["Feedback"])
app.include_router(discovery.router, prefix="/api/v1/discovery", tags=["Discovery"])
app.include_router(agent.router, prefix="/api/v1/agent", tags=["Agent Chatbot"])
app.include_router(trends.router, prefix="/api/v1/trends", tags=["Trends"])
app.include_router(dashboard.router, prefix="/api/v1/dashboard", tags=["Dashboard"])
app.include_router(reasoning.router, prefix="/api/v1/reasoning", tags=["Deep Analysis"])
app.include_router(referral.router, prefix="/api/v1/referral", tags=["Referral"])


@app.get("/")
async def root():
    return {"message": "Duki AI News API", "status": "running", "version": "1.0.0"}


@app.get("/health")
async def health():
    return {"status": "healthy"}


@app.get("/api/v1/pricing")
async def public_pricing():
    """Public pricing endpoint."""
    return await admin.get_pricing()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
