"""Discovery service — curated pool seed data and matching logic.

CURATED_SOURCES is the hand-picked source pool (~120 entries) seeded on
startup via seed_discovery_pool().  No external API calls are required;
everything runs from this in-process database.

For optional periodic feed-URL validation see the Celery task
``refresh_discovery_pool_task`` in ``ingestion_worker.py``.
"""

from __future__ import annotations

import logging
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Curated seed list (~120 high-quality RSS-enabled sources)
# Quality score: 0.0–1.0  (editorial judgement, not real-time metrics)
# Topics: must match OnboardingPage topic list exactly (case-sensitive)
# Language: 'en' | 'vi' | 'multi'
# ---------------------------------------------------------------------------
CURATED_SOURCES: list[dict] = [
    # ── AI / Machine Learning ───────────────────────────────────────────────
    {
        "url": "https://www.technologyreview.com",
        "feed_url": "https://www.technologyreview.com/feed/",
        "name": "MIT Technology Review",
        "description": "Authoritative coverage of emerging technology and AI research",
        "topics": ["AI", "Machine Learning", "Technology", "Science"],
        "quality_score": 0.95,
        "language": "en",
    },
    {
        "url": "https://venturebeat.com",
        "feed_url": "https://venturebeat.com/feed/",
        "name": "VentureBeat",
        "description": "Enterprise technology, AI and startup news",
        "topics": [
            "AI",
            "Machine Learning",
            "Technology",
            "Startups",
            "Cloud Computing",
        ],
        "quality_score": 0.87,
        "language": "en",
    },
    {
        "url": "https://www.marktechpost.com",
        "feed_url": "https://www.marktechpost.com/feed/",
        "name": "MarkTechPost",
        "description": "AI research papers explained for practitioners",
        "topics": ["AI", "Machine Learning", "Data Science"],
        "quality_score": 0.78,
        "language": "en",
    },
    {
        "url": "https://thegradient.pub",
        "feed_url": "https://thegradient.pub/rss/",
        "name": "The Gradient",
        "description": "Deep technical perspectives on ML research",
        "topics": ["AI", "Machine Learning", "Data Science", "Science"],
        "quality_score": 0.86,
        "language": "en",
    },
    {
        "url": "https://syncedreview.com",
        "feed_url": "https://syncedreview.com/feed/",
        "name": "Synced",
        "description": "AI and ML research news from China and globally",
        "topics": ["AI", "Machine Learning", "Robotics"],
        "quality_score": 0.80,
        "language": "en",
    },
    {
        "url": "https://spectrum.ieee.org",
        "feed_url": "https://spectrum.ieee.org/feeds/feed.rss",
        "name": "IEEE Spectrum",
        "description": "Engineering, technology and AI news from IEEE",
        "topics": ["Technology", "AI", "Robotics", "Energy", "Science"],
        "quality_score": 0.91,
        "language": "en",
    },
    {
        "url": "https://singularityhub.com",
        "feed_url": "https://singularityhub.com/feed/",
        "name": "Singularity Hub",
        "description": "Exponential technology and AI futures",
        "topics": ["AI", "Technology", "Science", "Robotics", "Healthcare"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://ai.googleblog.com",
        "feed_url": "https://ai.googleblog.com/feeds/posts/default",
        "name": "Google AI Blog",
        "description": "Research and applications from Google AI",
        "topics": ["AI", "Machine Learning", "Technology", "Science"],
        "quality_score": 0.90,
        "language": "en",
    },
    # ── Technology ──────────────────────────────────────────────────────────
    {
        "url": "https://arstechnica.com",
        "feed_url": "https://feeds.arstechnica.com/arstechnica/index",
        "name": "Ars Technica",
        "description": "In-depth technology news and analysis",
        "topics": ["Technology", "Science", "AI", "Security", "Space", "Gaming"],
        "quality_score": 0.91,
        "language": "en",
    },
    {
        "url": "https://www.theverge.com",
        "feed_url": "https://www.theverge.com/rss/index.xml",
        "name": "The Verge",
        "description": "Technology, science, art and culture",
        "topics": ["Technology", "AI", "Mobile", "Gaming", "Social Media"],
        "quality_score": 0.88,
        "language": "en",
    },
    {
        "url": "https://www.wired.com",
        "feed_url": "https://www.wired.com/feed/rss",
        "name": "Wired",
        "description": "Technology, science and culture magazine",
        "topics": ["Technology", "AI", "Science", "Privacy", "Security", "Business"],
        "quality_score": 0.92,
        "language": "en",
    },
    {
        "url": "https://www.engadget.com",
        "feed_url": "https://www.engadget.com/rss.xml",
        "name": "Engadget",
        "description": "Consumer tech news and reviews",
        "topics": ["Technology", "Mobile", "Gaming", "AI"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://www.zdnet.com",
        "feed_url": "https://www.zdnet.com/news/rss.xml",
        "name": "ZDNet",
        "description": "Business technology news and analysis",
        "topics": ["Technology", "Business", "Security", "Cloud Computing", "AI"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://thenextweb.com",
        "feed_url": "https://thenextweb.com/feed/",
        "name": "The Next Web",
        "description": "Internet culture, technology and startups",
        "topics": ["Technology", "AI", "Startups", "Social Media"],
        "quality_score": 0.83,
        "language": "en",
    },
    # ── Startups / Business ─────────────────────────────────────────────────
    {
        "url": "https://techcrunch.com",
        "feed_url": "https://techcrunch.com/feed/",
        "name": "TechCrunch",
        "description": "Startup and technology news",
        "topics": ["Startups", "Technology", "AI", "Business", "Finance"],
        "quality_score": 0.91,
        "language": "en",
    },
    {
        "url": "https://fortune.com",
        "feed_url": "https://fortune.com/feed/",
        "name": "Fortune",
        "description": "Business, technology and leadership news",
        "topics": ["Business", "Finance", "Technology", "Startups"],
        "quality_score": 0.86,
        "language": "en",
    },
    {
        "url": "https://hbr.org",
        "feed_url": "https://feeds.hbr.org/harvardbusiness",
        "name": "Harvard Business Review",
        "description": "Management, innovation and leadership",
        "topics": ["Business", "Education", "Technology", "AI"],
        "quality_score": 0.90,
        "language": "en",
    },
    {
        "url": "https://www.fastcompany.com",
        "feed_url": "https://www.fastcompany.com/rss",
        "name": "Fast Company",
        "description": "Business innovation and design",
        "topics": [
            "Business",
            "Technology",
            "Startups",
            "Sustainability",
            "Social Media",
        ],
        "quality_score": 0.84,
        "language": "en",
    },
    {
        "url": "https://a16z.com",
        "feed_url": "https://a16z.com/feed/",
        "name": "a16z Blog",
        "description": "VC insights on technology, startups and markets",
        "topics": [
            "Startups",
            "AI",
            "Cryptocurrency",
            "Technology",
            "Finance",
            "Business",
        ],
        "quality_score": 0.86,
        "language": "en",
    },
    {
        "url": "https://stratechery.com",
        "feed_url": "https://stratechery.com/feed/",
        "name": "Stratechery",
        "description": "Technology business strategy and analysis",
        "topics": ["Business", "Technology", "Startups", "AI", "Social Media"],
        "quality_score": 0.89,
        "language": "en",
    },
    # ── Finance / Crypto ────────────────────────────────────────────────────
    {
        "url": "https://www.coindesk.com",
        "feed_url": "https://www.coindesk.com/arc/outboundfeeds/rss/",
        "name": "CoinDesk",
        "description": "Cryptocurrency, blockchain and DeFi news",
        "topics": ["Cryptocurrency", "Finance", "Technology", "Business"],
        "quality_score": 0.85,
        "language": "en",
    },
    {
        "url": "https://cointelegraph.com",
        "feed_url": "https://cointelegraph.com/rss",
        "name": "CoinTelegraph",
        "description": "Crypto, blockchain and Web3 news",
        "topics": ["Cryptocurrency", "Finance", "Technology"],
        "quality_score": 0.83,
        "language": "en",
    },
    {
        "url": "https://decrypt.co",
        "feed_url": "https://decrypt.co/feed",
        "name": "Decrypt",
        "description": "Crypto, Web3, metaverse and digital assets",
        "topics": ["Cryptocurrency", "Technology", "Privacy", "Social Media"],
        "quality_score": 0.80,
        "language": "en",
    },
    {
        "url": "https://www.investopedia.com",
        "feed_url": "https://www.investopedia.com/feedbuilder/feed/getfeed/?feedName=rss_articles",
        "name": "Investopedia",
        "description": "Finance education, news and investing guides",
        "topics": ["Finance", "Education", "Business", "Cryptocurrency"],
        "quality_score": 0.84,
        "language": "en",
    },
    {
        "url": "https://www.bloomberg.com/technology",
        "feed_url": "https://feeds.bloomberg.com/technology/news.rss",
        "name": "Bloomberg Technology",
        "description": "Business, markets and technology news",
        "topics": ["Finance", "Business", "Technology", "AI", "Startups"],
        "quality_score": 0.90,
        "language": "en",
    },
    # ── Science ─────────────────────────────────────────────────────────────
    {
        "url": "https://www.nature.com",
        "feed_url": "https://www.nature.com/nature.rss",
        "name": "Nature",
        "description": "World-leading peer-reviewed scientific journal",
        "topics": ["Science", "Healthcare", "AI", "Climate", "Space"],
        "quality_score": 0.97,
        "language": "en",
    },
    {
        "url": "https://www.scientificamerican.com",
        "feed_url": "https://rss.sciam.com/ScientificAmerican-Global",
        "name": "Scientific American",
        "description": "Accessible science journalism for broad audiences",
        "topics": ["Science", "Healthcare", "Climate", "AI", "Space", "Energy"],
        "quality_score": 0.93,
        "language": "en",
    },
    {
        "url": "https://www.quantamagazine.org",
        "feed_url": "https://api.quantamagazine.org/feed/",
        "name": "Quanta Magazine",
        "description": "Illuminating science and mathematics",
        "topics": ["Science", "AI", "Technology"],
        "quality_score": 0.95,
        "language": "en",
    },
    {
        "url": "https://phys.org",
        "feed_url": "https://phys.org/rss-feed/",
        "name": "Phys.org",
        "description": "Physics and technology research news",
        "topics": ["Science", "Technology", "Space", "Energy"],
        "quality_score": 0.86,
        "language": "en",
    },
    {
        "url": "https://www.newscientist.com",
        "feed_url": "https://www.newscientist.com/subject/technology/feed/",
        "name": "New Scientist",
        "description": "Science and technology news weekly",
        "topics": ["Science", "Technology", "Healthcare", "AI", "Space", "Climate"],
        "quality_score": 0.89,
        "language": "en",
    },
    # ── Healthcare ──────────────────────────────────────────────────────────
    {
        "url": "https://www.statnews.com",
        "feed_url": "https://www.statnews.com/feed/",
        "name": "STAT News",
        "description": "Health, medicine and life science reporting",
        "topics": ["Healthcare", "Science", "AI", "Technology"],
        "quality_score": 0.89,
        "language": "en",
    },
    {
        "url": "https://medcitynews.com",
        "feed_url": "https://medcitynews.com/feed/",
        "name": "MedCity News",
        "description": "Healthcare innovation and digital health",
        "topics": ["Healthcare", "Technology", "Startups", "AI"],
        "quality_score": 0.80,
        "language": "en",
    },
    {
        "url": "https://www.healthcareitnews.com",
        "feed_url": "https://www.healthcareitnews.com/taxonomy/term/93/feed",
        "name": "Healthcare IT News",
        "description": "Technology and AI applied in healthcare",
        "topics": ["Healthcare", "Technology", "AI", "Data Science"],
        "quality_score": 0.80,
        "language": "en",
    },
    {
        "url": "https://mobihealthnews.com",
        "feed_url": "https://www.mobihealthnews.com/feed",
        "name": "MobiHealthNews",
        "description": "Mobile and digital health trends",
        "topics": ["Healthcare", "Mobile", "Technology", "AI"],
        "quality_score": 0.78,
        "language": "en",
    },
    # ── Security / Privacy ──────────────────────────────────────────────────
    {
        "url": "https://krebsonsecurity.com",
        "feed_url": "https://krebsonsecurity.com/feed/",
        "name": "Krebs on Security",
        "description": "Investigative cybersecurity reporting",
        "topics": ["Security", "Privacy", "Technology"],
        "quality_score": 0.93,
        "language": "en",
    },
    {
        "url": "https://www.darkreading.com",
        "feed_url": "https://www.darkreading.com/rss.xml",
        "name": "Dark Reading",
        "description": "Enterprise and infosec security news",
        "topics": ["Security", "Technology", "Privacy", "Cloud Computing"],
        "quality_score": 0.83,
        "language": "en",
    },
    {
        "url": "https://www.schneier.com",
        "feed_url": "https://www.schneier.com/blog/atom.xml",
        "name": "Schneier on Security",
        "description": "Expert commentary on security and privacy from Bruce Schneier",
        "topics": ["Security", "Privacy", "Technology", "Politics"],
        "quality_score": 0.88,
        "language": "en",
    },
    {
        "url": "https://www.eff.org",
        "feed_url": "https://www.eff.org/rss/updates.xml",
        "name": "EFF Deeplinks",
        "description": "Digital rights, privacy and civil liberties",
        "topics": ["Privacy", "Security", "Technology", "Politics"],
        "quality_score": 0.87,
        "language": "en",
    },
    {
        "url": "https://techpolicy.press",
        "feed_url": "https://techpolicy.press/feed/",
        "name": "Tech Policy Press",
        "description": "Technology policy, regulation and accountability",
        "topics": ["Privacy", "Politics", "Technology", "Social Media", "AI"],
        "quality_score": 0.82,
        "language": "en",
    },
    # ── Space ────────────────────────────────────────────────────────────────
    {
        "url": "https://www.space.com",
        "feed_url": "https://www.space.com/feeds/all",
        "name": "Space.com",
        "description": "Space exploration, astronomy and rockets",
        "topics": ["Space", "Science", "Technology"],
        "quality_score": 0.86,
        "language": "en",
    },
    {
        "url": "https://spacenews.com",
        "feed_url": "https://spacenews.com/feed/",
        "name": "SpaceNews",
        "description": "Commercial spaceflight and aerospace industry",
        "topics": ["Space", "Business", "Technology", "Energy"],
        "quality_score": 0.84,
        "language": "en",
    },
    {
        "url": "https://www.nasaspaceflight.com",
        "feed_url": "https://www.nasaspaceflight.com/feed/",
        "name": "NASASpaceFlight",
        "description": "In-depth launch and spaceflight coverage",
        "topics": ["Space", "Technology", "Science"],
        "quality_score": 0.83,
        "language": "en",
    },
    {
        "url": "https://skyandtelescope.org",
        "feed_url": "https://skyandtelescope.org/feed/",
        "name": "Sky & Telescope",
        "description": "Amateur astronomy and astrophysics",
        "topics": ["Space", "Science"],
        "quality_score": 0.80,
        "language": "en",
    },
    # ── Climate / Energy / Sustainability ────────────────────────────────────
    {
        "url": "https://grist.org",
        "feed_url": "https://grist.org/feed/",
        "name": "Grist",
        "description": "Solutions-oriented climate journalism",
        "topics": ["Climate", "Sustainability", "Energy", "Politics", "Business"],
        "quality_score": 0.85,
        "language": "en",
    },
    {
        "url": "https://cleantechnica.com",
        "feed_url": "https://cleantechnica.com/feed/",
        "name": "CleanTechnica",
        "description": "Clean energy, EV and sustainability news",
        "topics": ["Energy", "Climate", "Technology", "Sustainability", "Business"],
        "quality_score": 0.83,
        "language": "en",
    },
    {
        "url": "https://insideclimatenews.org",
        "feed_url": "https://insideclimatenews.org/feed/",
        "name": "Inside Climate News",
        "description": "Pulitzer-winning climate journalism",
        "topics": ["Climate", "Energy", "Politics", "Science"],
        "quality_score": 0.88,
        "language": "en",
    },
    {
        "url": "https://www.carbonbrief.org",
        "feed_url": "https://www.carbonbrief.org/feed/",
        "name": "Carbon Brief",
        "description": "In-depth climate science and policy analysis",
        "topics": ["Climate", "Science", "Energy", "Sustainability", "Politics"],
        "quality_score": 0.87,
        "language": "en",
    },
    {
        "url": "https://www.theguardian.com/environment",
        "feed_url": "https://www.theguardian.com/environment/rss",
        "name": "The Guardian Environment",
        "description": "Environment and climate change reporting",
        "topics": ["Climate", "Sustainability", "Energy", "Science", "Politics"],
        "quality_score": 0.88,
        "language": "en",
    },
    # ── Politics / World News ────────────────────────────────────────────────
    {
        "url": "https://foreignpolicy.com",
        "feed_url": "https://foreignpolicy.com/feed/",
        "name": "Foreign Policy",
        "description": "Global affairs, geopolitics and foreign policy",
        "topics": ["Politics", "Business", "Security", "Climate"],
        "quality_score": 0.88,
        "language": "en",
    },
    {
        "url": "https://www.politico.com",
        "feed_url": "https://www.politico.com/rss/politics08.xml",
        "name": "Politico",
        "description": "US and EU political news",
        "topics": ["Politics", "Business", "Technology"],
        "quality_score": 0.87,
        "language": "en",
    },
    {
        "url": "https://www.aljazeera.com",
        "feed_url": "https://www.aljazeera.com/xml/rss/all.xml",
        "name": "Al Jazeera",
        "description": "Multi-perspective global news",
        "topics": ["Politics", "Business", "Climate", "Science"],
        "quality_score": 0.84,
        "language": "en",
    },
    {
        "url": "https://www.bbc.com/news",
        "feed_url": "https://feeds.bbci.co.uk/news/world/rss.xml",
        "name": "BBC World News",
        "description": "International news and features from BBC",
        "topics": ["Politics", "Business", "Technology", "Science", "Healthcare"],
        "quality_score": 0.90,
        "language": "en",
    },
    {
        "url": "https://theintercept.com",
        "feed_url": "https://theintercept.com/feed/?rss",
        "name": "The Intercept",
        "description": "Investigative journalism on power, politics and technology",
        "topics": ["Politics", "Security", "Privacy", "Technology"],
        "quality_score": 0.83,
        "language": "en",
    },
    # ── Education ────────────────────────────────────────────────────────────
    {
        "url": "https://www.edutopia.org",
        "feed_url": "https://www.edutopia.org/rss.xml",
        "name": "Edutopia",
        "description": "Evidence-based approaches in K-12 education",
        "topics": ["Education", "Technology", "AI"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://elearningindustry.com",
        "feed_url": "https://elearningindustry.com/feed",
        "name": "eLearning Industry",
        "description": "Online learning and educational technology",
        "topics": ["Education", "Technology", "AI", "Business"],
        "quality_score": 0.79,
        "language": "en",
    },
    {
        "url": "https://www.insidehighered.com",
        "feed_url": "https://www.insidehighered.com/rss/all",
        "name": "Inside Higher Ed",
        "description": "Higher education news and career advice",
        "topics": ["Education", "Technology", "AI", "Privacy"],
        "quality_score": 0.81,
        "language": "en",
    },
    # ── Gaming ───────────────────────────────────────────────────────────────
    {
        "url": "https://www.eurogamer.net",
        "feed_url": "https://www.eurogamer.net/?format=rss",
        "name": "Eurogamer",
        "description": "Game reviews and news from Europe",
        "topics": ["Gaming", "Technology"],
        "quality_score": 0.80,
        "language": "en",
    },
    {
        "url": "https://kotaku.com",
        "feed_url": "https://kotaku.com/rss",
        "name": "Kotaku",
        "description": "Games culture, news and criticism",
        "topics": ["Gaming", "Technology", "Social Media"],
        "quality_score": 0.79,
        "language": "en",
    },
    {
        "url": "https://www.gamedeveloper.com",
        "feed_url": "https://www.gamedeveloper.com/rss.xml",
        "name": "Game Developer",
        "description": "Game development industry and craft",
        "topics": ["Gaming", "Technology", "AI", "Business"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://www.pcgamer.com",
        "feed_url": "https://www.pcgamer.com/rss/",
        "name": "PC Gamer",
        "description": "PC gaming news, reviews and features",
        "topics": ["Gaming", "Technology"],
        "quality_score": 0.81,
        "language": "en",
    },
    # ── Open Source / Cloud / Data Science ──────────────────────────────────
    {
        "url": "https://thenewstack.io",
        "feed_url": "https://thenewstack.io/blog/feed/",
        "name": "The New Stack",
        "description": "Cloud-native, DevOps and developer platform news",
        "topics": [
            "Cloud Computing",
            "Open Source",
            "Technology",
            "AI",
            "Data Science",
        ],
        "quality_score": 0.83,
        "language": "en",
    },
    {
        "url": "https://www.infoq.com",
        "feed_url": "https://feed.infoq.com/",
        "name": "InfoQ",
        "description": "Software development knowledge and news",
        "topics": [
            "Technology",
            "AI",
            "Cloud Computing",
            "Open Source",
            "Data Science",
        ],
        "quality_score": 0.83,
        "language": "en",
    },
    {
        "url": "https://towardsdatascience.com",
        "feed_url": "https://towardsdatascience.com/feed",
        "name": "Towards Data Science",
        "description": "Data science, ML and applied AI tutorials",
        "topics": ["Data Science", "AI", "Machine Learning", "Cloud Computing"],
        "quality_score": 0.87,
        "language": "en",
    },
    {
        "url": "https://opensource.com",
        "feed_url": "https://opensource.com/feed",
        "name": "Opensource.com",
        "description": "Community-driven open source news and how-tos",
        "topics": ["Open Source", "Technology", "Cloud Computing", "Education"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://news.ycombinator.com",
        "feed_url": "https://news.ycombinator.com/rss",
        "name": "Hacker News",
        "description": "Tech and startup community link aggregator",
        "topics": [
            "Technology",
            "Startups",
            "AI",
            "Open Source",
            "Cloud Computing",
            "Data Science",
            "Security",
        ],
        "quality_score": 0.89,
        "language": "en",
    },
    # ── Robotics ────────────────────────────────────────────────────────────
    {
        "url": "https://spectrum.ieee.org/robotics",
        "feed_url": "https://spectrum.ieee.org/feeds/category/robotics.rss",
        "name": "IEEE Spectrum Robotics",
        "description": "Robotics engineering and research news",
        "topics": ["Robotics", "AI", "Technology", "Science"],
        "quality_score": 0.88,
        "language": "en",
    },
    {
        "url": "https://www.therobotreport.com",
        "feed_url": "https://www.therobotreport.com/feed/",
        "name": "The Robot Report",
        "description": "Robotics industry news and case studies",
        "topics": ["Robotics", "AI", "Technology", "Machine Learning", "Business"],
        "quality_score": 0.81,
        "language": "en",
    },
    # ── Mobile ───────────────────────────────────────────────────────────────
    {
        "url": "https://www.androidauthority.com",
        "feed_url": "https://www.androidauthority.com/feed/",
        "name": "Android Authority",
        "description": "Android devices, apps and ecosystem news",
        "topics": ["Mobile", "Technology", "AI"],
        "quality_score": 0.82,
        "language": "en",
    },
    {
        "url": "https://9to5google.com",
        "feed_url": "https://9to5google.com/feed/",
        "name": "9to5Google",
        "description": "Google, Android and Chrome ecosystem coverage",
        "topics": ["Mobile", "Technology", "AI", "Cloud Computing"],
        "quality_score": 0.81,
        "language": "en",
    },
    {
        "url": "https://9to5mac.com",
        "feed_url": "https://9to5mac.com/feed/",
        "name": "9to5Mac",
        "description": "Apple, iOS and macOS news",
        "topics": ["Mobile", "Technology"],
        "quality_score": 0.82,
        "language": "en",
    },
    # ── Social Media / Privacy ───────────────────────────────────────────────
    {
        "url": "https://www.socialmediatoday.com",
        "feed_url": "https://www.socialmediatoday.com/rss.xml",
        "name": "Social Media Today",
        "description": "Social media strategy and platform news",
        "topics": ["Social Media", "Business", "Technology", "AI"],
        "quality_score": 0.77,
        "language": "en",
    },
    {
        "url": "https://www.popularmechanics.com",
        "feed_url": "https://www.popularmechanics.com/rss/all.xml/",
        "name": "Popular Mechanics",
        "description": "Technology, science and engineering for everyone",
        "topics": ["Technology", "Science", "Space", "Energy", "Robotics"],
        "quality_score": 0.80,
        "language": "en",
    },
    # ── Multi-language / International ──────────────────────────────────────
    {
        "url": "https://www.reuters.com/technology",
        "feed_url": "https://feeds.reuters.com/reuters/technologyNews",
        "name": "Reuters Technology",
        "description": "Global technology news from Reuters",
        "topics": ["Technology", "AI", "Business", "Finance", "Politics"],
        "quality_score": 0.90,
        "language": "en",
    },
    {
        "url": "https://www.sciencedaily.com",
        "feed_url": "https://www.sciencedaily.com/rss/all.xml",
        "name": "Science Daily",
        "description": "Latest science research news and discoveries",
        "topics": ["Science", "Healthcare", "AI", "Climate", "Space", "Energy"],
        "quality_score": 0.85,
        "language": "en",
    },
    # ── Vietnamese language sources ──────────────────────────────────────────
    {
        "url": "https://vnexpress.net",
        "feed_url": "https://vnexpress.net/rss/tin-moi-nhat.rss",
        "name": "VnExpress",
        "description": "Tin tức Việt Nam hàng đầu",
        "topics": ["Technology", "Business", "Politics", "Science", "Social Media"],
        "quality_score": 0.86,
        "language": "vi",
    },
    {
        "url": "https://tuoitre.vn",
        "feed_url": "https://tuoitre.vn/rss/tin-moi-nhat.rss",
        "name": "Tuổi Trẻ",
        "description": "Báo Tuổi Trẻ — tin tức xã hội",
        "topics": ["Politics", "Business", "Technology", "Education", "Healthcare"],
        "quality_score": 0.85,
        "language": "vi",
    },
    {
        "url": "https://thanhnien.vn",
        "feed_url": "https://thanhnien.vn/rss/home.rss",
        "name": "Thanh Niên",
        "description": "Báo Thanh Niên — tin tức toàn diện",
        "topics": ["Politics", "Business", "Technology", "Education", "Science"],
        "quality_score": 0.84,
        "language": "vi",
    },
    {
        "url": "https://dantri.com.vn",
        "feed_url": "https://dantri.com.vn/dantri.rss",
        "name": "Dân Trí",
        "description": "Tin tức xã hội và công nghệ",
        "topics": ["Technology", "Social Media", "Business", "Education", "Healthcare"],
        "quality_score": 0.82,
        "language": "vi",
    },
    {
        "url": "https://genk.vn",
        "feed_url": "https://genk.vn/rss/trang-chu.rss",
        "name": "Genk",
        "description": "Công nghệ, game và giải trí",
        "topics": ["Technology", "Gaming", "AI", "Mobile", "Social Media"],
        "quality_score": 0.79,
        "language": "vi",
    },
    {
        "url": "https://cafef.vn",
        "feed_url": "https://cafef.vn/rss/home.rss",
        "name": "CafeF",
        "description": "Tài chính và kinh doanh Việt Nam",
        "topics": ["Finance", "Business", "Cryptocurrency", "Technology"],
        "quality_score": 0.81,
        "language": "vi",
    },
    {
        "url": "https://tinhte.vn",
        "feed_url": "https://tinhte.vn/rss",
        "name": "Tinh Tế",
        "description": "Cộng đồng công nghệ Việt Nam",
        "topics": ["Technology", "Mobile", "Gaming", "AI", "Open Source"],
        "quality_score": 0.80,
        "language": "vi",
    },
    {
        "url": "https://ictnews.vietnamnet.vn",
        "feed_url": "https://ictnews.vietnamnet.vn/rss",
        "name": "ICTNews Vietnam",
        "description": "Tin tức công nghệ thông tin và viễn thông",
        "topics": ["Technology", "AI", "Startups", "Mobile", "Cloud Computing"],
        "quality_score": 0.79,
        "language": "vi",
    },
    {
        "url": "https://baomoi.com",
        "feed_url": "https://baomoi.com/rss.epi",
        "name": "Báo Mới",
        "description": "Tổng hợp tin tức Việt Nam",
        "topics": ["Politics", "Business", "Technology", "Social Media", "Climate"],
        "quality_score": 0.77,
        "language": "vi",
    },
    {
        "url": "https://nhandan.vn",
        "feed_url": "https://nhandan.vn/rss/all.rss",
        "name": "Nhân Dân",
        "description": "Báo Nhân Dân — chính trị và xã hội",
        "topics": ["Politics", "Business", "Education", "Science"],
        "quality_score": 0.78,
        "language": "vi",
    },
]


async def seed_discovery_pool(db: AsyncSession) -> int:
    """Upsert CURATED_SOURCES into the source_pool table.

    Uses PostgreSQL INSERT ... ON CONFLICT DO NOTHING so existing rows
    (including manually-added or previously-validated ones) are preserved.

    Returns the number of newly inserted rows.
    """
    from app.models.source_pool import SourcePool

    if not CURATED_SOURCES:
        return 0

    stmt = (
        pg_insert(SourcePool)
        .values(CURATED_SOURCES)
        .on_conflict_do_nothing(index_elements=["url"])
    )
    result = await db.execute(stmt)
    inserted = result.rowcount or 0
    logger.info("Discovery pool seed: %d new entries inserted", inserted)
    return inserted


async def validate_pool_feeds(db: AsyncSession, batch_size: int = 20) -> dict:
    """Validate feed_url for unverified pool entries via HTTP HEAD.

    Marks entries verified=True / is_active=False based on HTTP response.
    Processes `batch_size` entries per call to avoid long-running tasks.
    Returns {"verified": N, "deactivated": N}.
    """
    import httpx
    from datetime import datetime, timezone
    from app.models.source_pool import SourcePool

    result = await db.execute(
        select(SourcePool)
        .where(SourcePool.verified == False, SourcePool.feed_url.isnot(None))
        .limit(batch_size)
    )
    entries = result.scalars().all()

    verified = 0
    deactivated = 0
    now = datetime.now(timezone.utc)

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(8.0), follow_redirects=True
    ) as client:
        for entry in entries:
            try:
                resp = await client.head(entry.feed_url)
                if resp.status_code < 400:
                    entry.verified = True
                    entry.last_verified_at = now
                    verified += 1
                else:
                    entry.is_active = False
                    entry.last_verified_at = now
                    deactivated += 1
            except Exception:
                # Network error — don't deactivate yet, just skip
                pass

    logger.info(
        "Pool feed validation: verified=%d deactivated=%d",
        verified,
        deactivated,
    )
    return {"verified": verified, "deactivated": deactivated}


async def get_matching_pool_sources(
    user_top_topics: list[str],
    excluded_urls: set[str],
    db: AsyncSession,
    limit: int = 8,
    language: Optional[str] = None,
) -> list[dict]:
    """Return scored pool sources matching user_top_topics.

    Args:
        user_top_topics: ordered list of topics the user cares about most
        excluded_urls: URLs already in the sources table (to skip)
        db: async DB session
        limit: max results
        language: if set, restrict to this language ('en' or 'vi')
    """
    from app.models.source_pool import SourcePool

    query = select(SourcePool).where(SourcePool.is_active == True).limit(600)
    if language:
        query = query.where(SourcePool.language == language)

    result = await db.execute(query)
    pool = result.scalars().all()

    top_topic_set = set(user_top_topics)
    scored: list[dict] = []

    for entry in pool:
        if entry.url in excluded_urls:
            continue
        if not isinstance(entry.topics, list):
            continue
        matched = [t for t in entry.topics if t in top_topic_set]
        if not matched:
            continue
        # Score: topic overlap × quality, boosted by position in top_topics
        position_bonus = sum(
            1.0 / (user_top_topics.index(t) + 1)
            for t in matched
            if t in user_top_topics
        )
        score = (len(matched) + position_bonus) * (entry.quality_score or 0.5)
        scored.append(
            {
                "id": str(entry.id),
                "url": entry.url,
                "feed_url": entry.feed_url,
                "name": entry.name,
                "description": entry.description,
                "topics": entry.topics,
                "matched_topics": matched,
                "quality_score": entry.quality_score,
                "language": entry.language,
                "verified": entry.verified,
                "_score": score,
            }
        )

    scored.sort(key=lambda x: x["_score"], reverse=True)
    return [{k: v for k, v in s.items() if k != "_score"} for s in scored[:limit]]
