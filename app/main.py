import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.core.rate_limit import limiter
from app.modules.auth.router import router as auth_router
from app.modules.patients.router import router as patients_router
from app.modules.laboratory.router import router as laboratory_router
from app.modules.users.router import router as users_router
from app.modules.departments.router import router as departments_router
from app.modules.appointments.router import router as appointments_router
from app.modules.consultations.router import router as consultations_router
from app.modules.doctors.router import router as doctors_router
from app.modules.doctor_queue.router import router as doctor_queue_router
from app.modules.visits.router import router as visits_router
from app.modules.billing.router import router as billing_router
from app.modules.pharmacy.medicines.router import router as medicine_router
from app.modules.pharmacy.stock.router import (
    router as pharmacy_stock_router,
    purchase_order_router,
    stock_batch_router,
)

from app.db.session import engine

app = FastAPI(
    title="Hospital Management & Laboratory Workflow System",
    version="0.1.0",
)

# CORS configuration for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(patients_router, prefix="/api/v1")
app.include_router(laboratory_router, prefix="/api/v1")
app.include_router(users_router, prefix="/api/v1")
app.include_router(departments_router, prefix="/api/v1")
app.include_router(appointments_router, prefix="/api/v1")
app.include_router(consultations_router, prefix="/api/v1")
app.include_router(doctors_router, prefix="/api/v1")
app.include_router(doctor_queue_router, prefix="/api/v1")
app.include_router(visits_router, prefix="/api/v1")
app.include_router(billing_router, prefix="/api/v1")
app.include_router(medicine_router, prefix="/api/v1",)
app.include_router(pharmacy_stock_router, prefix="/api/v1")
app.include_router(purchase_order_router,prefix="/api/v1")
app.include_router(stock_batch_router,prefix="/api/v1")

app.state.limiter = limiter
app.add_exception_handler(
    RateLimitExceeded,
    _rate_limit_exceeded_handler,
)

app.include_router(auth_router, prefix="/api/v1")


@app.get("/health/live", tags=["System"])
def liveness():
    return {"status": "alive"}


@app.get("/health/ready", tags=["System"])
def readiness():
    try:
        with engine.connect() as connection:
            database_name = connection.execute(
                text("SELECT current_database()")
            ).scalar_one()

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database connection failed",
        ) from None

    return {
        "status": "ready",
        "database": database_name,
    }


# Serve built SPA frontend if available
dist_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")
if os.path.isdir(dist_dir):
    assets_dir = os.path.join(dist_dir, "assets")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="spa-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("health/"):
            raise HTTPException(status_code=404, detail="Endpoint not found")
        file_path = os.path.join(dist_dir, full_path)
        if os.path.isfile(file_path):
            return FileResponse(file_path)
        return FileResponse(os.path.join(dist_dir, "index.html"))
