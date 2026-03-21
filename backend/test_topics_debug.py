"""Debug script to test SQLAlchemy ARRAY mutation tracking for preferred_topics."""
import asyncio
import sys
sys.path.insert(0, '.')

async def test_array_update():
    from app.database import AsyncSessionLocal
    from app.models.user_preference import UserPreference
    from sqlalchemy import select, inspect as sqla_inspect
    import uuid

    async with AsyncSessionLocal() as session:
        # Use the known user
        result = await session.execute(
            select(UserPreference).where(
                UserPreference.user_id == uuid.UUID('9f661cd7-a00e-4f17-b3fc-b614b4f3ea3b')
            )
        )
        pref = result.scalar_one_or_none()
        if not pref:
            print("User preference not found!")
            return

        print(f"Before - preferred_topics: {pref.preferred_topics}")
        print(f"Before - topic_priorities: {pref.topic_priorities}")

        # Test 1: Assign a new list (like updatePreferences does)
        new_topics = list(pref.preferred_topics or []) + ['TestTopic123']
        pref.preferred_topics = new_topics
        
        ins = sqla_inspect(pref)
        print(f"\nAfter assignment:")
        print(f"  History added: {ins.attrs.preferred_topics.history.added}")
        print(f"  History deleted: {ins.attrs.preferred_topics.history.deleted}")
        print(f"  Modified: {ins.modified}")

        # Test 2: Try to set topic_priorities
        new_priorities = dict(pref.topic_priorities or {})
        new_priorities['TestTopic123'] = 2
        pref.topic_priorities = new_priorities

        ins2 = sqla_inspect(pref)
        print(f"\nAfter priority assignment:")
        print(f"  topic_priorities history added: {ins2.attrs.topic_priorities.history.added}")
        print(f"  Modified: {ins2.modified}")

        # Flush to see what SQL is generated
        print("\nFlushing...")
        await session.flush()
        print("Flushed successfully!")

        # Rollback - don't actually save
        await session.rollback()
        print("Rolled back (test mode)")

if __name__ == "__main__":
    asyncio.run(test_array_update())
