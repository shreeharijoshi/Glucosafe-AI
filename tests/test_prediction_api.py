from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException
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
        prediction.latest_prediction_readings(SimpleNamespace(user_id=1), db)
    assert exc.value.status_code == 422


def test_prediction_requires_authentication_in_openapi():
    from main import app

    operation = app.openapi()["paths"]["/prediction/predict"]["post"]
    assert operation["security"] == [{"OAuth2PasswordBearer": []}]
