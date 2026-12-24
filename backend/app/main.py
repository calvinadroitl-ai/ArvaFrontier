from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import psycopg

from .config import settings
from .db import close_pool, ensure_schema_extensions
from .routes import admin, auth, marketplace, operations, orders


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.upload_path
    settings.private_upload_path
    try:
        ensure_schema_extensions()
    except psycopg.OperationalError:
        pass
    yield
    close_pool()


app = FastAPI(
    title="ArvaFrontier API",
    version="2.0.0",
    description="Backend FastAPI + psycopg3 + PostgreSQL untuk platform B2B ArvaFrontier",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    path = request.url.path
    if path.startswith("/uploads/"):
        response.headers["Content-Security-Policy"] = "default-src 'none'"
    elif path.startswith("/api/auth/verification-docs/"):
        response.headers["Content-Security-Policy"] = "default-src 'none'"
        response.headers["Cache-Control"] = "private, no-store"
    elif path == "/" or path.endswith((".html", ".js", ".css", ".svg")):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.exception_handler(psycopg.OperationalError)
async def handle_db_connection_error(_request: Request, _exc: psycopg.OperationalError):
    return JSONResponse(
        status_code=503,
        content={"detail": "Koneksi ke database PostgreSQL gagal. Periksa layanan PostgreSQL dan berkas .env Anda."},
    )


app.include_router(auth.router)
app.include_router(marketplace.router)
app.include_router(orders.router)
app.include_router(operations.router)
app.include_router(admin.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok"}


# Serve foto hasil unggahan lokal
app.mount("/uploads", StaticFiles(directory=str(settings.upload_path)), name="uploads")

# Serve frontend HTML/CSS/JavaScript murni
FRONTEND_DIR = (Path(__file__).resolve().parent.parent.parent / "frontend").resolve()
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


@app.get("/")
def serve_root():
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Frontend index.html tidak ditemukan.")
    return FileResponse(str(index_file))
