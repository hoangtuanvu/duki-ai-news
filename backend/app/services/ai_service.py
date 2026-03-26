"""OpenAI wrapper — summaries, embeddings, generation. Graceful degradation: returns None on failure."""

import json
import logging
from typing import Optional
from openai import AsyncOpenAI, RateLimitError
from app.config import settings
from app.models.summary import SummaryAngle

logger = logging.getLogger(__name__)

# Map ISO codes to full language names for clearer prompts
LANGUAGE_NAMES: dict[str, str] = {
    "en": "English",
    "vi": "Vietnamese",
    "zh": "Simplified Chinese",
    "zh-TW": "Traditional Chinese",
    "ja": "Japanese",
    "ko": "Korean",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "pt": "Portuguese",
    "ru": "Russian",
    "ar": "Arabic",
    "hi": "Hindi",
    "th": "Thai",
    "id": "Indonesian",
    "it": "Italian",
    "nl": "Dutch",
    "pl": "Polish",
    "tr": "Turkish",
    "uk": "Ukrainian",
}


def _lang_name(code: str) -> str:
    """Resolve an ISO language code to a full language name for prompts."""
    return LANGUAGE_NAMES.get(code, code)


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
        system=f"Extract the 2–3 most important sentences verbatim from the article. You MUST write entirely in {_lang_name(language)}.",
        user=plaintext[:6000],
        temperature=0.1,
        max_tokens=200,
    )


async def multi_angle_summary(
    plaintext: str, angle: SummaryAngle, language: str = "en"
) -> Optional[tuple[str, list[int]]]:
    """Returns (summary_text, source_paragraph_indices_used)."""
    word_count = len(plaintext.split())
    if word_count < 200:
        length_hint = "2–3 sentences"
    elif word_count < 600:
        length_hint = "4–5 sentences"
    else:
        length_hint = "6–8 sentences"
    third_person = "Always write in the third person (he/she/they/it). Never use 'I', 'we', or 'you'."
    angle_instructions = {
        SummaryAngle.SUMMARY: (
            f"Write a well-structured summary of the article in {length_hint}. "
            f"{third_person} "
            "Use **bold** for key entities, dates, numbers, and critical facts. "
            "If the article references URLs or links, include them as Markdown links [text](url). "
            "Use bullet points (•) for lists of 3+ items."
        ),
        SummaryAngle.CONTEXT: (
            f"In {length_hint}, explain the background context a reader needs to understand this article. "
            f"{third_person} "
            "Use **bold** for key names, organizations, and dates. "
            "Reference any relevant URLs from the article as Markdown links."
        ),
        SummaryAngle.IMPLICATIONS: (
            f"In {length_hint}, explain what this means and why it matters. "
            f"{third_person} "
            "Use **bold** for key consequences and stakeholders. "
            "If applicable, mention relevant sources or links from the article."
        ),
        SummaryAngle.COUNTERPOINT: (
            f"In {length_hint}, present the strongest alternative or opposing perspective. "
            f"{third_person} "
            "Use **bold** for key counterarguments and sources. "
            "Be fair and balanced — present the counterpoint without dismissing it."
        ),
    }
    system = (
        f"{angle_instructions[angle]} "
        f"Use Markdown formatting throughout. "
        f'Return JSON: {{"summary": "...", "paragraphs_used": [0, 2, 5]}}. '
        f"You MUST write the summary entirely in {_lang_name(language)}."
    )
    result = await _chat_json(
        system=system, user=plaintext[:6000], temperature=0.3, max_tokens=800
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


async def suggest_titles(draft: str, count: int = 5) -> Optional[list[str]]:
    """Generate compelling headline options for a NewsForge draft."""
    result = await _chat_json(
        system=(
            "You are an expert news editor specialising in headline writing. "
            "Given an article draft, generate compelling, accurate, and SEO-friendly headline options. "
            "Vary the style: include a factual headline, a question-based headline, a 'how/why' headline, "
            "and one with an emotional hook. Never use clickbait or misleading phrasing. "
            f"Return ONLY valid JSON: {{\"titles\": [\"...\", ...]}} with exactly {count} strings."
        ),
        user=f"ARTICLE DRAFT:\n{draft[:4000]}",
        temperature=0.7,
        max_tokens=400,
    )
    if not result:
        return None
    titles = result.get("titles", [])
    return [str(t) for t in titles if isinstance(t, str)][:count]


async def generate_seo_description(draft: str) -> Optional[str]:
    """Generate a concise SEO meta description (≤160 chars) for a NewsForge draft."""
    return await _chat(
        system=(
            "You are an SEO specialist. Write a concise, compelling meta description for the following article. "
            "Rules: ≤ 160 characters, no quotes, active voice, include the core topic and a mild call to action. "
            "Return ONLY the description text, nothing else."
        ),
        user=f"ARTICLE DRAFT:\n{draft[:3000]}",
        temperature=0.3,
        max_tokens=80,
    )


async def answer_question(
    plaintext: str, question: str, language: str = "en"
) -> Optional[str]:
    """Answer a user question grounded in an article's content."""
    return await _chat(
        system=(
            "You are a helpful assistant that answers questions about a news article. "
            "Base your answer ONLY on the article text provided. "
            "If the article does not contain enough information to answer, say so. "
            "Use **bold** for key facts, names, and numbers. "
            "Use Markdown formatting for readability — bullet points for lists, "
            "and [links](url) when referencing URLs from the article. "
            f"You MUST respond entirely in {_lang_name(language)}."
        ),
        user=f"ARTICLE:\n{plaintext[:6000]}\n\nQUESTION:\n{question}",
        temperature=0.2,
        max_tokens=500,
    )


async def answer_question_stream(plaintext: str, question: str, language: str = "en"):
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
                        "Use **bold** for key facts, names, and numbers. "
                        "Use Markdown formatting for readability — bullet points for lists, "
                        "and [links](url) when referencing URLs from the article. "
                        f"You MUST respond entirely in {_lang_name(language)}."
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
    word_count = len(plaintext.split())
    if word_count < 200:
        length_hint = "2–3 sentences"
    elif word_count < 600:
        length_hint = "4–5 sentences"
    else:
        length_hint = "6–8 sentences"
    third_person = "Always write in the third person (he/she/they/it). Never use 'I', 'we', or 'you'."
    formatting = (
        "Use **bold** for key entities, dates, and numbers. "
        "Include Markdown links [text](url) when the article mentions specific URLs. "
        "Use bullet points (- ) when listing 3 or more items."
    )
    angle_instructions = {
        SummaryAngle.SUMMARY: (
            f"Write a neutral summary ({length_hint}) of the article. "
            f"{third_person} "
            "Highlight the **who**, **what**, **when**, **where**, and **why**. "
            + formatting
        ),
        SummaryAngle.CONTEXT: (
            f"Explain the background context a reader needs to understand this article ({length_hint}). "
            f"{third_person} "
            "Reference relevant history, prior events, or related developments. "
            + formatting
        ),
        SummaryAngle.IMPLICATIONS: (
            f"Explain what this means going forward and why it matters ({length_hint}). "
            f"{third_person} "
            "Highlight potential consequences, affected stakeholders, and broader significance. "
            + formatting
        ),
        SummaryAngle.COUNTERPOINT: (
            f"Present the strongest alternative or opposing perspective ({length_hint}). "
            f"{third_person} "
            "Fairly represent dissenting views, caveats, or criticisms. " + formatting
        ),
    }
    system = f"{angle_instructions[angle]} You MUST write entirely in {_lang_name(language)}."
    try:
        stream = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": plaintext[:6000]},
            ],
            temperature=0.3,
            max_tokens=500,
            stream=True,
        )
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    except Exception as e:
        logger.warning("OpenAI streaming summary error: %s", e)
        raise


async def suggest_questions_ai(
    article_title: str, article_context: str, language: str = "en"
) -> Optional[list[str]]:
    """Generate context-aware Q&A suggestions from article content or summary."""
    result = await _chat_json(
        system=(
            "You are a curious reader of a news article. Based on the title and excerpt provided, "
            "generate exactly 4 thoughtful, specific questions that an engaged reader would want answered. "
            "Questions must be specific to this article — not generic. "
            "Mix factual, analytical, and forward-looking questions. "
            f"Respond in {_lang_name(language)}. "
            'Return JSON: {"questions": ["...", "...", "...", "..."] }'
        ),
        user=f"TITLE: {article_title}\n\nCONTEXT: {article_context[:1500]}",
        temperature=0.5,
        max_tokens=350,
    )
    if not result:
        return None
    questions = result.get("questions", [])
    return questions[:4] if isinstance(questions, list) else None
