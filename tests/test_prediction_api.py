from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from routers import prediction


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE readings (reading_id INTEGER PRIMARY KEY, "
                                "reading FLOAT, user_id INTEGER, recorded_at DATETIME)"))
    with Session(engine) as session:
        yield session
    engine.dispose()


def add_reading(db, user_id, value, timestamp):
    db.execute(text("INSERT INTO readings (user_id, reading, recorded_at) "
                    "VALUES (:user, :value, :timestamp)"),
               {"user": user_id, "value": value, "timestamp": timestamp})
    db.commit()


def test_prediction_uses_only_current_users_history_and_correct_features(db, monkeypatch):
    now = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    for index, value in enumerate([112, 118, 124, 129]):
        add_reading(db, 1, value, now - timedelta(minutes=index * 5))
    add_reading(db, 2, 900, now + timedelta(microseconds=1))
    model = Mock()
    model.predict.return_value = {"status": "success", "risk_probability": 0.2,
                                  "prediction": 0, "threshold": 0.5}
    monkeypatch.setattr(prediction, "get_predictor", lambda: model)
    monkeypatch.setattr(prediction, "utc_now", lambda: now)

    result = prediction.predict(SimpleNamespace(user_id=1), db)

    model.predict.assert_called_once_with({
        "current_glucose_mg_dl": 112.0,
        "current_glucose_age_minutes": 0.0,
        "glucose_5min_before_mg_dl": 118.0,
        "glucose_10min_before_mg_dl": 124.0,
        "glucose_15min_before_mg_dl": 129.0,
        "glucose_change_5min_mg_dl": -6.0,
        "glucose_change_10min_mg_dl": -12.0,
        "glucose_change_15min_mg_dl": -17.0,
    })
    assert result["prediction"] == 0
    assert result["prediction_timestamp"] == now.isoformat() + "Z"


def test_prediction_rejects_missing_or_stale_history(db):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for index in range(4):
        add_reading(db, 1, 100, now - timedelta(minutes=6 + index * 5))
    with pytest.raises(HTTPException) as exc:
        prediction.build_features(
            prediction.recent_readings(SimpleNamespace(user_id=1), db, now),
            now,
        )
    assert exc.value.status_code == 422


def test_prediction_requires_authentication_in_openapi():
    from main import app

    operation = app.openapi()["paths"]["/prediction/predict"]["post"]
    assert operation["security"] == [{"OAuth2PasswordBearer": []}]


def test_save_full_generates_fixed_timestamp_offsets_and_feeds_predict(db, monkeypatch):
    now = datetime(2026, 12, 9, 10, 30, 0)
    now_provider = Mock(return_value=now)
    monkeypatch.setattr(prediction, "utc_now", now_provider)

    request = prediction.FullRequest(
        reading=82.0,
        earlier_5=90.0,
        earlier_10=96.0,
        earlier_15=104.0,
    )

    saved = prediction.save_full(request, SimpleNamespace(user_id=7), db)
    now_provider.assert_called_once_with()

    assert [row["user_id"] for row in saved] == [7, 7, 7, 7]
    assert [row["recorded_at"] for row in saved] == [
        now.isoformat() + "Z",
        (now - timedelta(minutes=5)).isoformat() + "Z",
        (now - timedelta(minutes=10)).isoformat() + "Z",
        (now - timedelta(minutes=15)).isoformat() + "Z",
    ]

    model = Mock()
    model.predict.return_value = {"status": "success", "risk_probability": 0.4,
                                  "prediction": 0, "threshold": 0.5}
    monkeypatch.setattr(prediction, "get_predictor", lambda: model)

    result = prediction.predict(SimpleNamespace(user_id=7), db)
    model.predict.assert_called_once_with({
        "current_glucose_mg_dl": 82.0,
        "current_glucose_age_minutes": 0.0,
        "glucose_5min_before_mg_dl": 90.0,
        "glucose_10min_before_mg_dl": 96.0,
        "glucose_15min_before_mg_dl": 104.0,
        "glucose_change_5min_mg_dl": -8.0,
        "glucose_change_10min_mg_dl": -14.0,
        "glucose_change_15min_mg_dl": -22.0,
    })
    assert result["status"] == "success"


def test_save_full_accepts_four_glucose_fields_and_rejects_invalid_readings():
    payload = {
        "reading": 100.0,
        "earlier_5": 102.0,
        "earlier_10": 104.0,
        "earlier_15": 106.0,
    }
    assert set(prediction.FullRequest.model_fields) == set(payload)
    prediction.FullRequest.model_validate(payload)

    with pytest.raises(ValidationError):
        prediction.FullRequest.model_validate({
            key: value for key, value in payload.items() if key != "earlier_15"
        })

    with pytest.raises(ValidationError):
        prediction.FullRequest.model_validate({**payload, "reading": 10.0})


def test_save_full_rejects_conflicting_values_at_identical_timestamps_per_user(db, monkeypatch):
    now = datetime(2026, 12, 9, 10, 30, 0)
    monkeypatch.setattr(prediction, "utc_now", lambda: now)

    # Another user (user_id=2) having a different value at the same timestamp must NOT block user_id=1
    add_reading(db, 2, 190.0, now)
    valid_for_user1 = prediction.FullRequest(
        reading=100.0,
        earlier_5=102.0,
        earlier_10=104.0,
        earlier_15=106.0,
    )
    saved = prediction.save_full(valid_for_user1, SimpleNamespace(user_id=1), db)
    assert len(saved) == 4

    # Same user (user_id=1) submitting a conflicting value at `now` must be rejected
    conflicting_existing = prediction.FullRequest(
        reading=125.0,
        earlier_5=102.0,
        earlier_10=104.0,
        earlier_15=106.0,
    )
    with pytest.raises(HTTPException) as exc2:
        prediction.save_full(conflicting_existing, SimpleNamespace(user_id=1), db)
    assert exc2.value.status_code == 422
