"""OpenAI wrapper — summaries, embeddings, generation. Graceful degradation: returns None on failure."""

import json
import logging
from typing import Optional
from openai import AsyncOpenAI, RateLimitError
from app.config import settings
from app.models.summary import SummaryAngle

logger = logging.getLogger(__name__)

client = (
    AsyncOpenAI(api_key=settings.OPENAI_API_KEY) if settings.OPENAI_API_KEY else None
)


def _has_valid_key() -> bool:
    return bool(
        settings.OPENAI_API_KEY and not settings.OPENAI_API_KEY.startswith("sk-your-")
    )


async def _chat(
    system: str, user: str, temperature: float = 0.3, max_tokens: int = 200
) -> Optional[str]:
    if not _has_valid_key():
        return None
    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=temperature,
            max_tokens=max_tokens,
        )
        return resp.choices[0].message.content
    except RateLimitError:
        raise
    except Exception as e:
        logger.warning("OpenAI chat error: %s", e)
        return None


async def _chat_json(
    system: str, user: str, temperature: float = 0.3, max_tokens: int = 300
) -> Optional[dict]:
    if not _has_valid_key():
        return None
    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=temperature,
            max_tokens=max_tokens,
            response_format={"type": "json_object"},
        )
        content = resp.choices[0].message.content
        return json.loads(content) if content else None
    except RateLimitError:
        raise
    except Exception as e:
        logger.warning("OpenAI JSON chat error: %s", e)
        return None


async def embed(text: str) -> Optional[list[float]]:
    """Generate embedding vector for text."""
    if not _has_valid_key():
        return None
    try:
        resp = await client.embeddings.create(
            model=settings.OPENAI_EMBEDDING_MODEL,
            input=text[:8000],
            dimensions=settings.EMBEDDING_DIM,
        )
        return resp.data[0].embedding
    except Exception as e:
        logger.warning("OpenAI embedding error: %s", e)
        return None


async def extractive_summary(plaintext: str, language: str = "en") -> Optional[str]:
    """Extract the 2-3 most important sentences verbatim. Fast, run on ingest."""
    return await _chat(
        system=f"Extract the 2–3 most important sentences verbatim from the article. Language: {language}.",
        user=plaintext[:6000],
        temperature=0.1,
        max_tokens=200,
    )


async def multi_angle_summary(
    plaintext: str, angle: SummaryAngle, language: str = "en"
) -> Optional[tuple[str, list[int]]]:
    """Returns (summary_text, source_paragraph_indices_used)."""
    angle_instructions = {
        SummaryAngle.SUMMARY: "Write a neutral 2–3 sentence summary.",
        SummaryAngle.CONTEXT: "In 2–3 sentences, explain the background context a reader needs.",
        SummaryAngle.IMPLICATIONS: "In 2–3 sentences, explain what this means and why it matters.",
        SummaryAngle.COUNTERPOINT: "In 2–3 sentences, present the strongest alternative or opposing perspective.",
    }
    system = (
        f"{angle_instructions[angle]} "
        f'Return JSON: {{"summary": "...", "paragraphs_used": [0, 2, 5]}}. '
        f"Language: {language}."
    )
    result = await _chat_json(
        system=system, user=plaintext[:6000], temperature=0.3, max_tokens=300
    )
    if not result:
        return None
    return result.get("summary", ""), result.get("paragraphs_used", [])


async def build_anchors(
    summary_sentences: list[str], plaintext: str
) -> Optional[list[dict]]:
    """Map each summary sentence to source paragraph offsets + snippet."""
    system = (
        "For each summary sentence, find the paragraph(s) in the article that best support it. "
        'Return JSON: {"anchors": [{"sentence_index": 0, "source_offsets": [120, 450], "snippet": "...", "confidence": 0.92}]}. '
        "source_offsets are character offsets into the article text."
    )
    user = f"SUMMARY:\n{json.dumps(summary_sentences)}\n\nARTICLE:\n{plaintext[:8000]}"
    result = await _chat_json(system=system, user=user, temperature=0.1, max_tokens=800)
    if not result:
        return None
    return result.get("anchors", [])


async def generate_draft(prompt: str, context: str) -> Optional[tuple[str, dict]]:
    """Generate a NewsForge article draft. Returns (draft_text, token_usage)."""
    if not _has_valid_key():
        return None
    try:
        system = (
            "You are an AI newsroom assistant. Write a well-structured, factual article based on the user's brief and "
            "the provided source material. Always cite sources. Be balanced and accurate."
        )
        user_msg = f"BRIEF:\n{prompt}\n\nSOURCE MATERIAL:\n{context[:8000]}"
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user_msg},
            ],
            temperature=0.5,
            max_tokens=2000,
        )
        draft = resp.choices[0].message.content
        usage = {
            "prompt": resp.usage.prompt_tokens,
            "completion": resp.usage.completion_tokens,
        }
        return draft, usage
    except Exception as e:
        logger.warning("OpenAI draft generation error: %s", e)
        return None


async def answer_question(plaintext: str, question: str) -> Optional[str]:
    """Answer a user question grounded in an article's content."""
    return await _chat(
        system=(
            "You are a helpful assistant that answers questions about a news article. "
            "Base your answer ONLY on the article text provided. "
            "If the article does not contain enough information to answer, say so. "
            "Be concise and cite relevant parts of the article."
        ),
        user=f"ARTICLE:\n{plaintext[:6000]}\n\nQUESTION:\n{question}",
        temperature=0.2,
        max_tokens=500,
    )


async def answer_question_stream(plaintext: str, question: str):
    """Stream an answer to a user question about an article. Yields text chunks."""
    if not _has_valid_key():
        return
    try:
        stream = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a helpful assistant that answers questions about a news article. "
                        "Base your answer ONLY on the article text provided. "
                        "If the article does not contain enough information to answer, say so. "
                        "Be concise and cite relevant parts of the article."
                    ),
                },
                {
                    "role": "user",
                    "content": f"ARTICLE:\n{plaintext[:6000]}\n\nQUESTION:\n{question}",
                },
            ],
            temperature=0.2,
            max_tokens=500,
            stream=True,
        )
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    except Exception as e:
        logger.warning("OpenAI streaming error: %s", e)
        raise


async def multi_angle_summary_stream(plaintext: str, angle, language: str = "en"):
    """Stream a multi-angle summary. Yields text chunks."""
    if not _has_valid_key():
        return
    angle_instructions = {
        SummaryAngle.SUMMARY: "Write a neutral 2–3 sentence summary.",
        SummaryAngle.CONTEXT: "In 2–3 sentences, explain the background context a reader needs.",
        SummaryAngle.IMPLICATIONS: "In 2–3 sentences, explain what this means and why it matters.",
        SummaryAngle.COUNTERPOINT: "In 2–3 sentences, present the strongest alternative or opposing perspective.",
    }
    system = f"{angle_instructions[angle]} Language: {language}."
    try:
        stream = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": plaintext[:6000]},
            ],
            temperature=0.3,
            max_tokens=300,
            stream=True,
        )
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    except Exception as e:
        logger.warning("OpenAI streaming summary error: %s", e)
        raise
