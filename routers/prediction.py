from datetime import datetime, timedelta, timezone
from functools import lru_cache
import logging
import math
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from models import Readings, Users
from routers.auth import db_dependency, get_current_user

router = APIRouter(
    prefix="/prediction",
    tags=["prediction"]
)

current_user_dependency = Annotated[Users, Depends(get_current_user)]
logger = logging.getLogger(__name__)

MODEL_NAME = "model_a_xgboost_final"
DISCLAIMER = ("Research risk estimate from user-entered glucose readings. "
              "Not a diagnosis, and not insulin-dosing or treatment advice.")

# ASSUMPTIONS: confirm all of these with the ML team before relying on them.
CURRENT_MAX_AGE = timedelta(minutes=5)     # oldest "current" reading allowed
LOOKUP_TOLERANCE = timedelta(minutes=5)    # max age of a reading found for a lookback target
LOOKBACK_MINUTES = (5, 10, 15)
MIN_VALID_MG_DL = 20.0
MAX_VALID_MG_DL = 600.0

# Exact order required by the model's input contract.
FEATURE_ORDER = [
    "current_glucose_mg_dl",
    "current_glucose_age_minutes",
    "glucose_5min_before_mg_dl",
    "glucose_10min_before_mg_dl",
    "glucose_15min_before_mg_dl",
    "glucose_change_5min_mg_dl",
    "glucose_change_10min_mg_dl",
    "glucose_change_15min_mg_dl",
]

GlucoseMgDl = Annotated[
    float, Field(allow_inf_nan=False, ge=MIN_VALID_MG_DL, le=MAX_VALID_MG_DL)
]


@lru_cache(maxsize=1)
def get_predictor():
    # Verify this import path works: the handoff imports from `src.models...`,
    # and that module may itself import siblings via `src.`.
    from ML.src.models.xgboost_model import load_final_predictor

    model_dir = Path(__file__).resolve().parent.parent / "ML" / "models"
    return load_final_predictor(str(model_dir))


def utc_now() -> datetime:
    """Naive UTC (MySQL DATETIME has no timezone), truncated to whole seconds.

    Truncating means a stored timestamp is never ahead of the clock, even if the
    column rounds fractional seconds.
    """
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


def unavailable(reason: str, message: str) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail={"status": "unavailable", "reason": reason, "message": message},
    )


def recent_readings(user: Users, db, as_of: datetime):
    """The user's readings in the window the lookups can possibly need, oldest first."""
    since = as_of - timedelta(minutes=max(LOOKBACK_MINUTES)) - LOOKUP_TOLERANCE
    return (db.query(Readings)
            .filter(Readings.user_id == user.user_id,
                    Readings.reading.isnot(None),
                    Readings.recorded_at.isnot(None),
                    Readings.recorded_at >= since,
                    Readings.recorded_at <= as_of)
            .order_by(Readings.recorded_at.asc(), Readings.reading_id.asc())
            .all())


def pick_latest(readings, target: datetime, tolerance: timedelta):
    """Latest reading at or before `target`, no older than `tolerance`; else None.

    `readings` must be sorted oldest to newest. Ties on timestamp resolve to the
    newest row. No interpolation, averaging or defaults.
    """
    for reading in reversed(readings):
        if reading.recorded_at <= target:
            return reading if target - reading.recorded_at <= tolerance else None
    return None


def build_features(readings, as_of: datetime) -> dict:
    current = pick_latest(readings, as_of, CURRENT_MAX_AGE)
    if current is None:
        raise unavailable("no_recent_reading",
                          "A glucose reading from the last 5 minutes is required.")

    current_value = float(current.reading)
    values = {
        "current_glucose_mg_dl": current_value,
        "current_glucose_age_minutes": (as_of - current.recorded_at).total_seconds() / 60,
    }
    for lag in LOOKBACK_MINUTES:
        earlier = pick_latest(readings, as_of - timedelta(minutes=lag), LOOKUP_TOLERANCE)
        if earlier is None:
            raise unavailable(f"missing_{lag}min_reading",
                              f"No reading found for about {lag} minutes ago.")
        earlier_value = float(earlier.reading)
        values[f"glucose_{lag}min_before_mg_dl"] = earlier_value
        values[f"glucose_change_{lag}min_mg_dl"] = current_value - earlier_value

    features = {key: values[key] for key in FEATURE_ORDER}
    if not all(math.isfinite(v) for v in features.values()):
        raise unavailable("invalid_stored_reading", "A stored reading is not a valid number.")
    return features


@router.post("/predict")
def predict(user: current_user_dependency, db: db_dependency):
    as_of = utc_now()
    features = build_features(recent_readings(user, db, as_of), as_of)
    try:
        result = get_predictor().predict(features)
    except Exception:
        logger.exception("Glucose model prediction failed")
        raise HTTPException(status_code=503, detail="Glucose prediction is unavailable")
    return {
        **result,
        "prediction_timestamp": as_of.isoformat() + "Z",
        "model": MODEL_NAME,
        "features_used": features,
        "disclaimer": DISCLAIMER,
    }


class SingleRequest(BaseModel):
    reading: GlucoseMgDl


class FullRequest(BaseModel):
    reading: GlucoseMgDl
    earlier_5: GlucoseMgDl
    earlier_10: GlucoseMgDl
    earlier_15: GlucoseMgDl


def reading_response(reading: Readings):
    return {
        "reading_id": reading.reading_id,
        "reading": float(reading.reading),
        "user_id": reading.user_id,
        "recorded_at": reading.recorded_at.isoformat() + "Z",
    }


@router.post("/single", status_code=status.HTTP_201_CREATED)
def save_single(request: SingleRequest, user: current_user_dependency, db: db_dependency):
    reading = Readings(reading=request.reading, user_id=user.user_id, recorded_at=utc_now())
    db.add(reading)
    db.commit()
    db.refresh(reading)
    return reading_response(reading)


@router.post("/full", status_code=status.HTTP_201_CREATED)
def save_full(request: FullRequest, user: current_user_dependency, db: db_dependency):
    now = utc_now()
    values = [
        (request.reading, 0),
        (request.earlier_5, 5),
        (request.earlier_10, 10),
        (request.earlier_15, 15),
    ]
    entries = [
        (value, now - timedelta(minutes=minutes))
        for value, minutes in values
    ]
    values_by_timestamp = {
        recorded_at: float(value)
        for value, recorded_at in entries
    }

    existing_rows = (
        db.query(Readings)
        .filter(
            Readings.user_id == user.user_id,
            Readings.recorded_at.in_(list(values_by_timestamp.keys())),
            Readings.reading.isnot(None),
        )
        .all()
    )
    for row in existing_rows:
        if float(row.reading) != values_by_timestamp[row.recorded_at]:
            raise HTTPException(
                status_code=422,
                detail="Conflicting glucose reading already exists for this user at the same timestamp.",
            )

    readings = [
        Readings(reading=value, user_id=user.user_id, recorded_at=recorded_at)
        for value, recorded_at in entries
    ]
    db.add_all(readings)
    db.commit()
    for reading in readings:
        db.refresh(reading)
    return [reading_response(reading) for reading in readings]
