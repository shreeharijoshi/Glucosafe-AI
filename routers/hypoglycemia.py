"""FastAPI route for Model A hypoglycemia-risk estimates."""

from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, FiniteFloat

from services.hypoglycemia import ModelUnavailableError, predict_model_a


class JSONSafeValidationRoute(APIRoute):
    def get_route_handler(self):
        original_route_handler = super().get_route_handler()

        async def route_handler(request: Request):
            try:
                return await original_route_handler(request)
            except RequestValidationError as error:
                details = [
                    {
                        "type": item["type"],
                        "loc": item["loc"],
                        "msg": item["msg"],
                    }
                    for item in error.errors()
                ]
                return JSONResponse(status_code=422, content={"detail": details})

        return route_handler


router = APIRouter(
    prefix="/hypoglycemia",
    tags=["hypoglycemia"],
    route_class=JSONSafeValidationRoute,
)


class ModelAFeatures(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    current_glucose_mg_dl: FiniteFloat
    current_glucose_age_minutes: FiniteFloat
    glucose_5min_before_mg_dl: FiniteFloat
    glucose_10min_before_mg_dl: FiniteFloat
    glucose_15min_before_mg_dl: FiniteFloat
    glucose_change_5min_mg_dl: FiniteFloat
    glucose_change_10min_mg_dl: FiniteFloat
    glucose_change_15min_mg_dl: FiniteFloat


class ModelAPrediction(BaseModel):
    status: Literal["success"]
    risk_probability: FiniteFloat
    prediction: Literal[0, 1]
    threshold: FiniteFloat


@router.post("/predict", response_model=ModelAPrediction)
def predict_hypoglycemia(features: ModelAFeatures) -> ModelAPrediction:
    try:
        result = predict_model_a(features.model_dump())
    except ModelUnavailableError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    return ModelAPrediction.model_validate(result)
