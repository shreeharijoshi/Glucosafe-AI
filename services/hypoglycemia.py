"""Load and call the Model A predictor."""

from functools import lru_cache
from pathlib import Path
from typing import Mapping, Protocol


MODEL_DIRECTORY = Path(__file__).resolve().parents[1] / "ML" / "models"
MODEL_FILES = (
    "model_a_xgboost_final.json",
    "model_a_xgboost_final_metadata.json",
)


class Predictor(Protocol):
    def predict(self, features: Mapping[str, object]) -> dict[str, object]: ...


class ModelUnavailableError(RuntimeError):
    """Raised when the model artifact or its runtime dependencies are missing."""


@lru_cache(maxsize=1)
def get_predictor() -> Predictor:
    missing_files = [
        filename
        for filename in MODEL_FILES
        if not (MODEL_DIRECTORY / filename).is_file()
    ]
    if missing_files:
        raise ModelUnavailableError(
            f"Model A files are missing from {MODEL_DIRECTORY}: "
            f"{', '.join(missing_files)}"
        )

    try:
        from ML.src.models.xgboost_model import load_final_predictor

        return load_final_predictor(MODEL_DIRECTORY)
    except ModuleNotFoundError as error:
        missing_module = error.name or "unknown Python module"
        raise ModelUnavailableError(
            f"Model A dependency '{missing_module}' is not installed. "
            "Install the runtime dependencies listed in requirements.txt."
        ) from error
    except FileNotFoundError as error:
        raise ModelUnavailableError(
            f"A Model A file could not be opened in {MODEL_DIRECTORY}."
        ) from error


def predict_model_a(features: Mapping[str, object]) -> dict[str, object]:
    return get_predictor().predict(features)
