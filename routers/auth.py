"""User registration and JWT-based authentication."""

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import SessionLocal
from models import Users

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

router = APIRouter(
    prefix="/auth",
    tags=["auth"]
)

ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = 30
oauth2_bearer = OAuth2PasswordBearer(tokenUrl="auth/token")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


db_dependency = Annotated[Session, Depends(get_db)]


def signing_key() -> str:
    key = os.environ.get("JWT_SECRET_KEY")
    if not key or len(key.encode("utf-8")) < 32:
        raise RuntimeError("JWT_SECRET_KEY must be set to at least 32 bytes")
    return key


def authenticate_user(username: str, password: str, db: Session):
    user = db.query(Users).filter(Users.username == username).first()
    password_bytes = password.encode("utf-8")
    try:
        valid = bool(user and user.hash_password and len(password_bytes) <= 72 and
                     bcrypt.checkpw(password_bytes, user.hash_password.encode("ascii")))
    except (ValueError, UnicodeError):
        valid = False
    return user if valid else False


def create_access_token(user_id: int, expires_delta: timedelta):
    expires = datetime.now(timezone.utc) + expires_delta
    return jwt.encode({"sub": str(user_id), "exp": expires}, signing_key(), algorithm=ALGORITHM)


class CreateUserRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1)
    email: str | None = Field(default=None, max_length=254)


class UserResponse(BaseModel):
    user_id: int
    username: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(create_user_request: CreateUserRequest, db: db_dependency):
    password = create_user_request.password.encode("utf-8")
    if len(password) > 72:
        raise HTTPException(status_code=422, detail="Password must be at most 72 UTF-8 bytes")
    if db.query(Users).filter(Users.username == create_user_request.username).first():
        raise HTTPException(status_code=409, detail="Username already registered")
    db_user = Users(username=create_user_request.username, email=create_user_request.email,
                    hash_password=bcrypt.hashpw(password, bcrypt.gensalt()).decode("ascii"))
    db.add(db_user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username already registered")
    db.refresh(db_user)
    return UserResponse(user_id=db_user.user_id, username=db_user.username)


@router.post("/token", response_model=Token)
def login_for_access_token(form_data: Annotated[OAuth2PasswordRequestForm, Depends()], db: db_dependency):
    user = authenticate_user(form_data.username, form_data.password, db)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Incorrect username or password",
                            headers={"WWW-Authenticate": "Bearer"})
    token = create_access_token(user.user_id, timedelta(minutes=ACCESS_TOKEN_MINUTES))
    return Token(access_token=token)


def get_current_user(token: Annotated[str, Depends(oauth2_bearer)], db: db_dependency) -> Users:
    credentials_error = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                                      detail="Invalid or expired authentication token",
                                      headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(token, signing_key(), algorithms=[ALGORITHM], options={"require": ["exp", "sub"]})
        subject = payload["sub"]
        if not isinstance(subject, str) or not subject.isascii() or not subject.isdigit():
            raise credentials_error
        user_id = int(subject)
    except (jwt.InvalidTokenError, ValueError, KeyError):
        raise credentials_error
    user = db.query(Users).filter(Users.user_id == user_id).first()
    if user is None:
        raise credentials_error
    return user


@router.get("/me", response_model=UserResponse)
def read_current_user(user: Annotated[Users, Depends(get_current_user)]):
    return UserResponse(user_id=user.user_id, username=user.username)
