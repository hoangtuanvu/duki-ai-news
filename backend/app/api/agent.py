"""Agent Chatbot API — multi-turn conversations with AI skills."""

import json
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from openai import RateLimitError
from fastapi.responses import StreamingResponse
from sqlalchemy import select as sa_select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, check_guest_limit
from app.database import get_db, AsyncSessionLocal
from app.models.user import User
from app.schemas.agent import (
    ChatRequest,
    ChatResponse,
    ChatSessionResponse,
    ChatMessageResponse,
)
from app.services import agent_service
from app.services.usage_service import (
    check_credits,
    deduct_credits,
    _maybe_refill_monthly,
)

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
async def send_message(
    req: ChatRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a message to the AI agent. Auto-routes to the best skill."""
    session_id = None
    if req.session_id:
        try:
            session_id = uuid.UUID(req.session_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid session_id")

    result = await agent_service.chat(
        session_id=session_id,
        user_id=user.id,
        message=req.message,
        db=db,
        language=req.language,
    )
    return ChatResponse(**result)


async def _stream_with_own_session(user_id, session_id, message, language):
    """Wrapper that owns its own DB session for the full streaming lifetime."""
    async with AsyncSessionLocal() as db:
        try:
            async for chunk in agent_service.chat_stream(
                session_id=session_id,
                user_id=user_id,
                message=message,
                db=db,
                language=language,
            ):
                yield chunk
            # Deduct 1 credit after successful stream completion
            result = await db.execute(sa_select(User).where(User.id == user_id))
            stream_user = result.scalar_one_or_none()
            if stream_user:
                await deduct_credits(stream_user, "qa", db)
                credits_remaining = stream_user.credits_balance or 0
                await db.commit()
                yield f"data: {json.dumps({'type': 'credits', 'credits_remaining': credits_remaining})}\n\n"
            else:
                await db.commit()
        except RateLimitError:
            await db.rollback()
            yield f"data: {json.dumps({'type': 'error', 'code': 'rate_limit', 'message': 'AI rate limit exceeded. Please try again in a moment.'})}\n\n"
        except Exception:
            await db.rollback()
            raise


@router.post("/chat/stream")
async def send_message_stream(
    req: ChatRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream a response from the AI agent via SSE."""
    _maybe_refill_monthly(user)
    await check_credits(user, "qa", db)
    await db.commit()  # persist monthly refill if it occurred

    session_id = None
    if req.session_id:
        try:
            session_id = uuid.UUID(req.session_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid session_id")

    return StreamingResponse(
        _stream_with_own_session(
            user_id=user.id,
            session_id=session_id,
            message=req.message,
            language=req.language,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/sessions", response_model=list[ChatSessionResponse])
async def list_sessions(
    limit: int = Query(20, le=50),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List user's chat sessions."""
    sessions = await agent_service.get_sessions(user.id, db, limit, offset)
    return sessions


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageResponse])
async def get_session_messages(
    session_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all messages in a chat session."""
    try:
        sid = uuid.UUID(session_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid session_id")
    messages = await agent_service.get_session_messages(sid, user.id, db)
    if messages is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return messages


@router.delete("/sessions/{session_id}")
async def delete_session(
    session_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a chat session and all its messages."""
    try:
        sid = uuid.UUID(session_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid session_id")
    ok = await agent_service.delete_session(sid, user.id, db)
    if not ok:
        raise HTTPException(status_code=404, detail="Session not found")
    return {"status": "deleted"}


@router.get("/skills")
async def list_skills():
    """List available agent skills."""
    return {
        "skills": [
            {"id": k, "name": k.capitalize(), "description": v}
            for k, v in agent_service.SKILL_DESCRIPTIONS.items()
        ]
    }


# ── Guest (unauthenticated) chat ────────────────────────────────────────────


async def _guest_stream(message: str, language: str):
    """Stateless agent stream for guest users — no DB session, no credits."""
    async with AsyncSessionLocal() as db:
        try:
            async for chunk in agent_service.guest_chat_stream(
                message=message,
                db=db,
                language=language,
            ):
                yield chunk
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"


@router.post("/guest-chat/stream")
async def guest_send_message_stream(
    req: ChatRequest,
    request: Request,
):
    """Stream a response from the AI agent for unauthenticated (guest) users.

    No session persistence, no credits — rate-limited per IP per day.
    """
    await check_guest_limit("agent", request)

    return StreamingResponse(
        _guest_stream(message=req.message, language=req.language),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
