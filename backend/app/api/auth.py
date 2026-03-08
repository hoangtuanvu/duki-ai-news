import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from passlib.context import CryptContext
from jose import jwt
import httpx
import logging
from app.database import get_db
from app.config import settings
from app.models.user import User, AuthProvider
from app.schemas.auth import (
    UserCreate,
    UserLogin,
    UserProfileUpdate,
    OnboardingRequest,
    GoogleAuthRequest,
    ChangePasswordRequest,
)
from app.api.deps import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter()
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def _hash_password(password: str) -> str:
    return pwd_context.hash(password)


def _verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def _create_token(user_id: str, token_type: str, expires: timedelta) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "type": token_type,
        "iat": now,
        "exp": now + expires,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def _issue_tokens(user_id: str) -> dict:
    return {
        "access_token": _create_token(
            user_id,
            "access",
            timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        ),
        "refresh_token": _create_token(
            user_id,
            "refresh",
            timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        ),
        "token_type": "bearer",
    }


def _user_response(user: User) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "name": user.name,
        "is_admin": user.is_admin or False,
        "onboarding_completed": user.onboarding_completed or False,
        "plan": user.plan or "free",
        "ai_usage_count": user.ai_usage_count or 0,
        "qa_usage_count": user.qa_usage_count or 0,
        "auth_provider": user.auth_provider or "local",
        "avatar_url": user.avatar_url,
        "email_verified": user.email_verified or False,
        "locale": user.locale or "en",
        "theme": user.theme or "system",
    }


@router.post("/register")
async def register(body: UserCreate, db: AsyncSession = Depends(get_db)):
    existing = await db.execute(select(User).where(User.email == body.email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered")

    verification_token = secrets.token_urlsafe(32)
    user = User(
        email=body.email,
        password_hash=_hash_password(body.password),
        name=body.name,
        auth_provider=AuthProvider.LOCAL.value,
        email_verified=not settings.EMAIL_VERIFICATION_ENABLED,
        email_verification_token=verification_token
        if settings.EMAIL_VERIFICATION_ENABLED
        else None,
        email_verification_expires=(
            datetime.now(timezone.utc) + timedelta(hours=24)
            if settings.EMAIL_VERIFICATION_ENABLED
            else None
        ),
    )
    db.add(user)
    await db.flush()

    # Send verification email if enabled
    if settings.EMAIL_VERIFICATION_ENABLED and settings.SMTP_HOST:
        try:
            from app.services import email_service

            await email_service.send_verification_email(
                user.email, verification_token, user.name
            )
        except Exception as e:
            logger.error("Failed to send verification email: %s", e)

    # Send welcome notification
    from app.services import notification_service
    await notification_service.create_welcome_notification(user.id, db)

    tokens = _issue_tokens(str(user.id))
    return {
        "user": _user_response(user),
        **tokens,
    }


@router.post("/login")
async def login(body: UserLogin, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == body.email))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")

    # OAuth users cannot login with password
    if user.auth_provider == AuthProvider.GOOGLE.value and not user.password_hash:
        raise HTTPException(
            status_code=400,
            detail="This account uses Google sign-in. Please use the Google login button.",
        )

    if not user.password_hash or not _verify_password(
        body.password, user.password_hash
    ):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    tokens = _issue_tokens(str(user.id))
    return {
        "user": _user_response(user),
        **tokens,
    }


@router.post("/google")
async def google_auth(body: GoogleAuthRequest, db: AsyncSession = Depends(get_db)):
    """Authenticate via Google OAuth2. Exchange auth code for tokens, then
    create or login the user."""
    if not settings.GOOGLE_CLIENT_ID or not settings.GOOGLE_CLIENT_SECRET:
        raise HTTPException(status_code=503, detail="Google OAuth not configured")

    # Exchange code for tokens
    redirect_uri = body.redirect_uri or settings.GOOGLE_REDIRECT_URI
    async with httpx.AsyncClient() as client:
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": body.code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise HTTPException(
                status_code=400, detail="Failed to exchange Google auth code"
            )
        token_data = token_resp.json()

        # Get user info from Google
        userinfo_resp = await client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {token_data['access_token']}"},
        )
        if userinfo_resp.status_code != 200:
            raise HTTPException(
                status_code=400, detail="Failed to get Google user info"
            )
        google_user = userinfo_resp.json()

    google_id = google_user["id"]
    email = google_user.get("email", "")
    name = google_user.get("name", "")
    avatar = google_user.get("picture", "")

    # Check if user exists by google_id or email
    result = await db.execute(
        select(User).where((User.google_id == google_id) | (User.email == email))
    )
    user = result.scalar_one_or_none()

    if user:
        # Update Google info if needed
        if not user.google_id:
            user.google_id = google_id
        if not user.avatar_url and avatar:
            user.avatar_url = avatar
        if not user.name and name:
            user.name = name
        user.email_verified = True
        await db.flush()
    else:
        # Create new user
        user = User(
            email=email,
            name=name,
            google_id=google_id,
            avatar_url=avatar,
            auth_provider=AuthProvider.GOOGLE.value,
            email_verified=True,
            password_hash=None,
        )
        db.add(user)
        await db.flush()

        # Send welcome notification for new Google users
        from app.services import notification_service
        await notification_service.create_welcome_notification(user.id, db)

    tokens = _issue_tokens(str(user.id))
    return {
        "user": _user_response(user),
        **tokens,
        "is_new_user": not user.onboarding_completed,
    }


@router.get("/google/url")
async def google_auth_url(redirect_uri: str = Query(None)):
    """Return the Google OAuth2 authorization URL for the frontend to redirect to."""
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=501,
            detail="Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID in .env.",
        )

    uri = redirect_uri or settings.GOOGLE_REDIRECT_URI
    url = (
        "https://accounts.google.com/o/oauth2/v2/auth?"
        f"client_id={settings.GOOGLE_CLIENT_ID}"
        f"&redirect_uri={uri}"
        "&response_type=code"
        "&scope=openid%20email%20profile"
        "&access_type=offline"
        "&prompt=consent"
    )
    return {"url": url}


@router.post("/verify-email")
async def verify_email(token: str = Query(...), db: AsyncSession = Depends(get_db)):
    """Verify user email with the token sent via email."""
    result = await db.execute(
        select(User).where(User.email_verification_token == token)
    )
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid verification token")

    if (
        user.email_verification_expires
        and datetime.now(timezone.utc) > user.email_verification_expires
    ):
        raise HTTPException(status_code=400, detail="Verification token expired")

    user.email_verified = True
    user.email_verification_token = None
    user.email_verification_expires = None
    await db.flush()
    return {"message": "Email verified successfully"}


@router.post("/resend-verification")
async def resend_verification(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Resend email verification link."""
    if current_user.email_verified:
        return {"message": "Email already verified"}

    token = secrets.token_urlsafe(32)
    current_user.email_verification_token = token
    current_user.email_verification_expires = datetime.now(timezone.utc) + timedelta(
        hours=24
    )
    await db.flush()

    if settings.SMTP_HOST:
        try:
            from app.services import email_service

            await email_service.send_verification_email(
                current_user.email, token, current_user.name
            )
        except Exception as e:
            logger.error("Failed to send verification email: %s", e)

    return {"message": "Verification email sent"}


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Change user password."""
    if not current_user.password_hash:
        raise HTTPException(
            status_code=400,
            detail="This account uses Google sign-in and has no password set",
        )
    if not _verify_password(body.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    current_user.password_hash = _hash_password(body.new_password)
    await db.flush()
    return {"message": "Password changed successfully"}


@router.post("/refresh")
async def refresh_token(refresh_token: str, db: AsyncSession = Depends(get_db)):
    from jose import JWTError

    try:
        payload = jwt.decode(
            refresh_token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        if payload.get("type") != "refresh":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user_id: str = payload["sub"]
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")

    access_token = _create_token(
        user_id,
        "access",
        timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    return {"access_token": access_token}


@router.post("/logout")
async def logout():
    return {"message": "Logged out successfully"}


@router.get("/me")
async def get_me(
    current_user: User = Depends(get_current_user),
):
    """Get current user profile."""
    return _user_response(current_user)


@router.put("/profile")
async def update_profile(
    body: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update user profile."""
    if body.name is not None:
        current_user.name = body.name
    if body.email is not None:
        existing = await db.execute(
            select(User).where(User.email == body.email, User.id != current_user.id)
        )
        if existing.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Email already in use")
        current_user.email = body.email
    if body.locale is not None:
        current_user.locale = body.locale
    if body.theme is not None:
        current_user.theme = body.theme
    await db.flush()
    return _user_response(current_user)


@router.post("/onboarding")
async def complete_onboarding(
    body: OnboardingRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Complete user onboarding — saves initial topics and marks onboarding done."""
    from app.services import personalization_service

    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    if body.preferred_topics:
        pref.preferred_topics = body.preferred_topics
    if body.blocked_topics:
        pref.blocked_topics = body.blocked_topics
    current_user.onboarding_completed = True
    await db.flush()
    return _user_response(current_user)


@router.post("/make-admin")
async def make_admin(
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Promote the authenticated user to admin using the ADMIN_SETUP_KEY."""
    provided_key = body.get("admin_key", "")
    if not provided_key or provided_key != settings.ADMIN_SETUP_KEY:
        raise HTTPException(status_code=403, detail="Invalid admin setup key")

    if current_user.is_admin:
        return {**_user_response(current_user), "message": "Already an admin"}

    current_user.is_admin = True
    await db.flush()
    return {**_user_response(current_user), "message": "Admin access granted"}
