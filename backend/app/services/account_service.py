from uuid import UUID

from sqlalchemy import delete as sa_delete
from sqlalchemy import update as sa_update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.analysis_job import AnalysisJob
from app.models.bookmark import Bookmark
from app.models.chat import ChatSession
from app.models.feedback import Feedback
from app.models.generation_job import GenerationJob
from app.models.notification import Notification
from app.models.reading_streak import ReadingStreak
from app.models.seen import UserArticleSeen
from app.models.source import Source
from app.models.subscription import UserSourceSubscription
from app.models.user import User
from app.models.user_preference import UserPreference


async def delete_user_account(user_id: UUID, db: AsyncSession) -> None:
    """Delete a user and related data while preserving referential integrity."""
    # Null out editor_id on generation jobs where this user was the editor
    # (these are other users' jobs, so we keep the job but remove the editor ref)
    await db.execute(
        sa_update(GenerationJob)
        .where(GenerationJob.editor_id == user_id)
        .values(editor_id=None)
    )

    await db.execute(sa_delete(Bookmark).where(Bookmark.user_id == user_id))
    await db.execute(
        sa_delete(UserArticleSeen).where(UserArticleSeen.user_id == user_id)
    )
    await db.execute(sa_delete(GenerationJob).where(GenerationJob.user_id == user_id))
    await db.execute(sa_delete(UserPreference).where(UserPreference.user_id == user_id))
    await db.execute(
        sa_delete(UserSourceSubscription).where(
            UserSourceSubscription.user_id == user_id
        )
    )
    await db.execute(sa_delete(ReadingStreak).where(ReadingStreak.user_id == user_id))
    await db.execute(sa_delete(Notification).where(Notification.user_id == user_id))
    await db.execute(sa_delete(Feedback).where(Feedback.user_id == user_id))
    await db.execute(sa_delete(AnalysisJob).where(AnalysisJob.user_id == user_id))
    await db.execute(sa_delete(ChatSession).where(ChatSession.user_id == user_id))

    # Keep source records but remove ownership.
    await db.execute(
        sa_update(Source).where(Source.user_id == user_id).values(user_id=None)
    )

    await db.execute(sa_delete(User).where(User.id == user_id))
    await db.flush()
