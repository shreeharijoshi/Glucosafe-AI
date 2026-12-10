### Entry file ###

from fastapi import FastAPI
from routers import auth, carb_count, hypoglycemia, prediction
from starlette import status

app = FastAPI()

@app.get("/healthy", status_code=status.HTTP_200_OK)
def test_health():
    return {"status":"healthy"}

app.include_router(carb_count.router)
app.include_router(hypoglycemia.router)
app.include_router(auth.router)
app.include_router(prediction.router)
