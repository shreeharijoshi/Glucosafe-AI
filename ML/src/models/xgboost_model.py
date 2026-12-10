"""Model A prediction implementation from Jyotiraditya's ML contribution."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Mapping

import numpy as np
import pandas as pd
from xgboost import XGBClassifier


MODEL_FILENAME = "model_a_xgboost_final.json"
METADATA_FILENAME = "model_a_xgboost_final_metadata.json"


class XGBoostPredictor:
    """Predict one observation using the saved Model A artifact."""

    def __init__(self, model_path: str | Path, metadata_path: str | Path) -> None:
        self.model_path = Path(model_path)
        self.metadata_path = Path(metadata_path)
        self.metadata = json.loads(self.metadata_path.read_text(encoding="utf-8"))
        self.feature_columns = tuple(self.metadata["feature_columns"])
        self.threshold = float(self.metadata["threshold"])
        self.model = XGBClassifier()
        self.model.load_model(self.model_path)

    def predict(self, features: Mapping[str, object]) -> dict[str, object]:
        """Return risk probability and thresholded prediction."""

        if not isinstance(features, Mapping):
            raise TypeError("features must be a mapping of Model A feature names to values")

        supplied = set(features)
        required = set(self.feature_columns)
        missing = sorted(required - supplied)
        extra = sorted(supplied - required)
        if missing:
            raise ValueError(f"missing required Model A features: {missing}")
        if extra:
            raise ValueError(f"unexpected Model A features: {extra}")

        frame = pd.DataFrame(
            [[features[column] for column in self.feature_columns]],
            columns=self.feature_columns,
        )
        numeric = frame.apply(pd.to_numeric, errors="coerce")
        values = numeric.to_numpy(dtype=float)
        if not np.isfinite(values).all():
            raise ValueError("Model A features must be finite numeric values")

        probability = float(self.model.predict_proba(numeric)[:, 1][0])
        return {
            "status": "success",
            "risk_probability": probability,
            "prediction": int(probability >= self.threshold),
            "threshold": self.threshold,
        }


def load_final_predictor(artifact_dir: str | Path) -> XGBoostPredictor:
    """Load the saved Model A artifact and its metadata."""

    directory = Path(artifact_dir)
    return XGBoostPredictor(
        directory / MODEL_FILENAME,
        directory / METADATA_FILENAME,
    )
