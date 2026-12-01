from dotenv import load_dotenv

load_dotenv()
from pathlib import Path
from static_file_middleware import StaticFileMiddleware

import os
import pathlib
from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from shared import sharedRouter
from hosted import hostedRouter
from direct import directRouter
from trinsic_api.exceptions import ApiException
from trinsic_api.configuration import Configuration
from trinsic_api.api_client import ApiClient
from trinsic_api.api.sessions_api import SessionsApi

token = os.getenv("TRINSIC_ACCESS_TOKEN") or ""
base_url = os.getenv("TRINSIC_API_BASE_URL", "").strip().rstrip("/")
configuration = Configuration(host=base_url or None)
# Set to true if you want debug request logging
configuration.debug = False
configuration.access_token = token

api_client = ApiClient(configuration=configuration)

sessions_api = SessionsApi(api_client)

def get_sessions_api():
    return sessions_api

app = FastAPI()

app.dependency_overrides[SessionsApi] = get_sessions_api
app.include_router(sharedRouter)
app.include_router(hostedRouter)
app.include_router(directRouter)

# Absolute path to our static files
static_dir = Path(__file__).parent.parent.parent.parent / "ui-web" / "samples" / "dist"
print(f"Serving static files from {static_dir}")

app.add_middleware(StaticFileMiddleware, static_dir=str(static_dir))

# === Error Handlers ===

@app.exception_handler(ApiException)
async def trinsic_api_exception_handler(request: Request, exc: ApiException):
    print(f"[Trinsic API error] {exc}")

    return JSONResponse(
        status_code=exc.status if isinstance(exc.status, int) and 400 <= exc.status <= 599 else 500,
        content={
            "message": "Request failed: check logs for details.",
            "error": str(exc)
        }
    )

@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    print(f"[Unhandled exception] {exc}")

    return JSONResponse(
        status_code=500,
        content={
            "message": "An unexpected error occurred.",
            "error": str(exc)
        }
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=os.getenv("SAMPLE_HOST", "localhost"), port=int(os.getenv("PORT", "3000")))
