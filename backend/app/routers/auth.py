import httpx
from fastapi import APIRouter, HTTPException
from sqlmodel import Session, select

from app.core.config import settings
from app.core.database import engine
from app.models import User
from app.schemas import GoogleConfigResponse, GoogleLogin, UserResponse

router = APIRouter()


@router.get("/api/config/google", response_model=GoogleConfigResponse)
def google_config():
    google_client_id = settings.GOOGLE_CLIENT_ID
    if not google_client_id:
        raise HTTPException(503, "Google OAuth is not configured")
    return {"client_id": google_client_id}


@router.post("/api/auth/google", response_model=UserResponse)
async def google_login(payload: GoogleLogin):
    google_client_id = settings.GOOGLE_CLIENT_ID
    if not google_client_id:
        raise HTTPException(503, "Google OAuth is not configured")

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": payload.credential},
        )
    if response.status_code != 200:
        raise HTTPException(401, "Invalid Google credential")

    profile = response.json()
    if profile.get("aud") != google_client_id:
        raise HTTPException(401, "Google credential was issued for another application")
    if profile.get("email_verified") not in (True, "true"):
        raise HTTPException(401, "Google email is not verified")

    email = profile["email"]
    name = profile.get("name") or email.split("@")[0]
    avatar = profile.get("picture") or name[:1]

    with Session(engine) as db:
        user = db.exec(select(User).where(User.email == email)).first()
        if not user:
            user = User(name=name, email=email, avatar=avatar)
            db.add(user)
            db.commit()
            db.refresh(user)
        else:
            user.name = name
            user.avatar = avatar
            db.add(user)
            db.commit()
            db.refresh(user)
        return user


@router.get("/api/users", response_model=list[UserResponse])
def users():
    with Session(engine) as db:
        return db.exec(select(User).order_by(User.xp.desc())).all()
