"""Personalization service — manages user interest profiles and article relevance scoring."""

import logging
from typing import Optional
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user_preference import UserPreference
from app.models.article import Article
from app.services import ai_service

logger = logging.getLogger(__name__)


async def get_or_create_preferences(user_id: UUID, db: AsyncSession) -> UserPreference:
    """Get user preferences, creating default if not exists."""
    result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == user_id)
    )
    pref = result.scalar_one_or_none()
    if not pref:
        pref = UserPreference(user_id=user_id)
        db.add(pref)
        await db.flush()
    return pref


async def update_interest_embedding(user_id: UUID, article: Article, db: AsyncSession):
    """Update user's interest embedding using exponential moving average of engaged article embeddings."""
    if article.embedding is None:
        return

    pref = await get_or_create_preferences(user_id, db)
    article_emb = list(article.embedding)
    n = pref.embedding_sample_count or 0

    if pref.interest_embedding is None or n == 0:
        pref.interest_embedding = article_emb
        pref.embedding_sample_count = 1
    else:
        # Exponential moving average with decay — recent interests matter more
        # Alpha decays from 1.0 toward 0.05 as sample count grows
        alpha = max(0.05, 1.0 / (n + 1))
        current = list(pref.interest_embedding)
        new_emb = [(1 - alpha) * c + alpha * a for c, a in zip(current, article_emb)]
        pref.interest_embedding = new_emb
        pref.embedding_sample_count = n + 1

    await db.flush()


_TOPIC_KEYWORDS: dict[str, list[str]] = {
    "AI": [
        "artificial intelligence",
        " ai ",
        "openai",
        "chatgpt",
        "gpt",
        "llm",
        "large language model",
        "generative ai",
    ],
    "Machine Learning": [
        "machine learning",
        "deep learning",
        "neural network",
        "training data",
        "model training",
        "reinforcement learning",
    ],
    "Robotics": ["robot", "autonomous vehicle", "self-driving", "drone", "automation"],
    "Healthcare": [
        "health",
        "medical",
        "hospital",
        "patient",
        "drug",
        "vaccine",
        "cancer",
        "disease",
        "surgery",
        "clinical",
    ],
    "Finance": [
        "stock",
        "market",
        "invest",
        "fund",
        "bank",
        "economic",
        "inflation",
        "interest rate",
        "ipo",
        "fintech",
        "revenue",
        "profit",
    ],
    "Climate": [
        "climate",
        "carbon",
        "emission",
        "renewable",
        "solar",
        "wind energy",
        "electric vehicle",
        "sustainability",
        "green energy",
    ],
    "Science": [
        "research",
        "study",
        "scientist",
        "laboratory",
        "discover",
        "experiment",
        "physics",
        "chemistry",
        "biology",
    ],
    "Technology": [
        "software",
        "hardware",
        "chip",
        "semiconductor",
        "tech",
        "developer",
        "engineering",
        "platform",
    ],
    "Business": [
        "company",
        "startup",
        "enterprise",
        "ceo",
        "acquisition",
        "merger",
        "strategy",
        "product launch",
    ],
    "Education": [
        "school",
        "university",
        "student",
        "education",
        "learning",
        "teacher",
        "curriculum",
        "college",
    ],
    "Security": [
        "hack",
        "cyber",
        "vulnerability",
        "malware",
        "breach",
        "ransomware",
        "phishing",
        "exploit",
        "security",
    ],
    "Space": [
        "nasa",
        "spacex",
        "rocket",
        "satellite",
        "orbit",
        "astronaut",
        "moon",
        "mars",
        "space",
    ],
    "Energy": [
        "oil",
        "gas",
        "nuclear",
        "electricity",
        "power grid",
        "battery",
        "energy storage",
    ],
    "Politics": [
        "election",
        "government",
        "congress",
        "senate",
        "president",
        "policy",
        "legislation",
        "democrat",
        "republican",
        "parliament",
    ],
    "Startups": [
        "startup",
        "seed round",
        "series a",
        "venture capital",
        "vc ",
        "founder",
        "fundraising",
        "valuation",
    ],
    "Gaming": [
        "game",
        "gaming",
        "playstation",
        "xbox",
        "nintendo",
        "esports",
        "steam",
        "unity",
        "unreal",
    ],
    "Cryptocurrency": [
        "bitcoin",
        "ethereum",
        "crypto",
        "blockchain",
        "nft",
        "defi",
        "web3",
        "token",
        "wallet",
    ],
    "Social Media": [
        "twitter",
        "facebook",
        "instagram",
        "tiktok",
        "youtube",
        "social media",
        "influencer",
        "content creator",
    ],
    "Cloud Computing": [
        "cloud",
        "aws",
        "azure",
        "google cloud",
        "kubernetes",
        "docker",
        "serverless",
        "saas",
    ],
    "Data Science": [
        "data science",
        "analytics",
        "dataset",
        "visualization",
        "pandas",
        "jupyter",
        "sql",
        "big data",
    ],
    "Mobile": [
        "ios",
        "android",
        "smartphone",
        "app store",
        "mobile app",
        "iphone",
        "pixel",
    ],
    "Open Source": [
        "open source",
        "github",
        "open-source",
        "linux",
        "apache",
        "mit license",
    ],
    "Privacy": [
        "privacy",
        "gdpr",
        "data protection",
        "surveillance",
        "tracking",
        "personal data",
    ],
    "Sustainability": [
        "sustainable",
        "eco-friendly",
        "recycl",
        "biodegradable",
        "net zero",
        "carbon neutral",
    ],
}


def extract_topics_rule_based(plaintext: str) -> Optional[list[str]]:
    """Keyword-based topic extraction — no AI cost."""
    if not plaintext:
        return None
    text_lower = plaintext[:5000].lower()
    matched: list[str] = []
    for topic, keywords in _TOPIC_KEYWORDS.items():
        if any(kw in text_lower for kw in keywords):
            matched.append(topic)
        if len(matched) >= 5:
            break
    return matched if matched else None


async def extract_topics(plaintext: str) -> Optional[list[str]]:
    """Use AI to extract topic tags from article text."""
    result = await ai_service._chat_json(
        system=(
            "You are a topic classifier. Extract 2-5 topic tags from the article text. "
            "Return a JSON object with a single key 'topics' containing an array of short topic strings. "
            "Use broad categories like: AI, Machine Learning, Robotics, Healthcare, Finance, Climate, "
            "Politics, Science, Technology, Business, Education, Security, Space, Energy, etc. "
            "Only return topics that are clearly relevant to the article."
        ),
        user=plaintext[:3000],
        temperature=0.1,
        max_tokens=100,
    )
    if result and "topics" in result:
        topics = result["topics"]
        if isinstance(topics, list):
            return [t for t in topics if isinstance(t, str)][:5]
    return None


def normalize_topic_priorities(raw: Optional[dict]) -> dict[str, int]:
    """Normalize priority map to scores 1..3 (low..high)."""
    if not isinstance(raw, dict):
        return {}

    normalized: dict[str, int] = {}
    for topic, priority in raw.items():
        topic_name = str(topic).strip()
        if not topic_name:
            continue
        try:
            score = int(priority)
        except (TypeError, ValueError):
            continue
        normalized[topic_name] = max(1, min(3, score))
    return normalized
