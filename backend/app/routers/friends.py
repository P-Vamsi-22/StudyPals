from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, or_
from sqlmodel import Session, select

from app.core.database import engine
from app.core.utils import iso_utc, utc_now
from app.models import Friendship, User
from app.schemas import (
    DeleteResponse,
    FriendRequestCreate,
    FriendshipResponse,
    FriendWithUserResponse,
)

router = APIRouter()


def get_friend_user_ids(db: Session, user_id: int) -> set[int]:
    friendships = db.exec(select(Friendship).where(
        or_(Friendship.requester_id == user_id, Friendship.addressee_id == user_id),
        Friendship.status == "accepted",
    )).all()
    return {user_id} | {
        f.addressee_id if f.requester_id == user_id else f.requester_id
        for f in friendships
    }


@router.post("/api/friends/request", response_model=FriendshipResponse)
def create_friend_request(payload: FriendRequestCreate):
    with Session(engine) as db:
        target = db.exec(select(User).where(func.lower(User.email) == payload.target_email.strip().lower())).first()
        if not target:
            raise HTTPException(404, "User not found")
        if not db.get(User, payload.user_id):
            raise HTTPException(404, "Requesting user not found")
        if target.id == payload.user_id:
            raise HTTPException(400, "You cannot add yourself")
        pair = or_(
            (Friendship.requester_id == payload.user_id) & (Friendship.addressee_id == target.id),
            (Friendship.requester_id == target.id) & (Friendship.addressee_id == payload.user_id),
        )
        existing = db.exec(select(Friendship).where(pair)).all()
        if any(item.status == "accepted" for item in existing):
            raise HTTPException(409, "You are already friends")
        if any(item.status == "pending" for item in existing):
            raise HTTPException(409, "A friend request is already pending")
        now = iso_utc(utc_now())
        item = Friendship(requester_id=payload.user_id, addressee_id=target.id, status="pending", created_at=now, updated_at=now)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.get("/api/friends/requests", response_model=list[FriendWithUserResponse])
def incoming_friend_requests(user_id: int):
    with Session(engine) as db:
        requests = db.exec(select(Friendship).where(
            Friendship.addressee_id == user_id,
            Friendship.status == "pending",
        ).order_by(Friendship.created_at.desc())).all()
        return [
            {"id": item.id, "user": db.get(User, item.requester_id), "status": item.status, "created_at": item.created_at}
            for item in requests
        ]


@router.get("/api/friends/sent", response_model=list[FriendWithUserResponse])
def sent_friend_requests(user_id: int):
    with Session(engine) as db:
        requests = db.exec(select(Friendship).where(
            Friendship.requester_id == user_id,
            Friendship.status == "pending",
        ).order_by(Friendship.created_at.desc())).all()
        return [
            {"id": item.id, "user": db.get(User, item.addressee_id), "status": item.status, "created_at": item.created_at}
            for item in requests
        ]


def _respond_friend_request(request_id: int, user_id: int, status: str):
    with Session(engine) as db:
        item = db.get(Friendship, request_id)
        if not item:
            raise HTTPException(404, "Friend request not found")
        if item.addressee_id != user_id:
            raise HTTPException(403, "Only the recipient can respond to this request")
        if item.status != "pending":
            raise HTTPException(409, "Friend request is no longer pending")
        item.status = status
        item.updated_at = iso_utc(utc_now())
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.post("/api/friends/requests/{request_id}/accept", response_model=FriendshipResponse)
def accept_friend_request(request_id: int, user_id: int):
    return _respond_friend_request(request_id, user_id, "accepted")


@router.post("/api/friends/requests/{request_id}/reject", response_model=FriendshipResponse)
def reject_friend_request(request_id: int, user_id: int):
    return _respond_friend_request(request_id, user_id, "rejected")


@router.get("/api/friends", response_model=list[FriendWithUserResponse])
def get_friends(user_id: int):
    with Session(engine) as db:
        friendships = db.exec(select(Friendship).where(
            or_(Friendship.requester_id == user_id, Friendship.addressee_id == user_id),
            Friendship.status == "accepted",
        ).order_by(Friendship.created_at.desc())).all()
        return [
            {
                "id": item.id,
                "user": db.get(User, item.addressee_id if item.requester_id == user_id else item.requester_id),
                "status": item.status,
                "created_at": item.created_at,
            }
            for item in friendships
        ]


@router.delete("/api/friends/{friendship_id}", response_model=DeleteResponse)
def delete_friendship(friendship_id: int, user_id: int):
    with Session(engine) as db:
        item = db.get(Friendship, friendship_id)
        if not item:
            raise HTTPException(404, "Friendship not found")
        if user_id not in {item.requester_id, item.addressee_id}:
            raise HTTPException(403, "You are not part of this friendship")
        db.delete(item)
        db.commit()
        return {"deleted": True}
