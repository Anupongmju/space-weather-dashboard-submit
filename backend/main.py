from contextlib import asynccontextmanager
import os
from typing import Optional
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.openapi.docs import get_swagger_ui_html
from database import init_db, get_db_backend
from routers import ace, goes, cosmic, maw, psnm, news, enlil, archive_ace, radiation, sunspot, mars, moon, geomag, events, solar_event
from scheduler import start_scheduler
 
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    moon._load_moon_cache()
    start_scheduler()
    yield

app = FastAPI(title="Space Weather API", version="1.0", lifespan=lifespan, docs_url=None, redoc_url=None)

app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/docs", include_in_schema=False)
async def custom_swagger_ui_html():
    return get_swagger_ui_html(
        openapi_url=app.openapi_url or "/openapi.json",
        title=app.title + " - Swagger UI",
        oauth2_redirect_url=app.swagger_ui_oauth2_redirect_url,
        swagger_js_url="/static/swagger-ui/swagger-ui-bundle.js",
        swagger_css_url="/static/swagger-ui/swagger-ui.css",
        swagger_favicon_url="/static/swagger-ui/favicon-32x32.png",
    )

from fastapi.middleware.gzip import GZipMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1000)


app.include_router(ace.router)
app.include_router(goes.router)
app.include_router(cosmic.router)
app.include_router(maw.router)
app.include_router(psnm.router)
app.include_router(news.router)
app.include_router(enlil.router)
app.include_router(archive_ace.router)
app.include_router(radiation.router)
app.include_router(sunspot.router)
app.include_router(mars.router)
app.include_router(moon.router)
app.include_router(geomag.router)
app.include_router(events.router)
app.include_router(solar_event.router)

@app.api_route("/", methods=["GET", "HEAD"])
def root():
    return {"status": "ok", "db_backend": get_db_backend(), "message": "Space Weather API running"}

@app.post("/fetch/all")
def fetch_all():
    from fetchers.ace_fetcher import fetch_all_ace
    from fetchers.goes_fetcher import fetch_all_goes
    from fetchers.cosmic_fetcher import fetch_all_cosmic
    from fetchers.stereo_fetcher import fetch_stereo_particles
    from fetchers.solar1_fetcher import fetch_solar1_rtsw
    from fetchers.crater_fetcher import fetch_crater_doserates
    from fetchers.mars_rad_fetcher import fetch_mars_rad
    from fetchers.kp_fetcher import fetch_kp_index
    return {
        "ace":       fetch_all_ace(),
        "goes":      fetch_all_goes(),
        "cosmic":    fetch_all_cosmic(),
        "stereo":    fetch_stereo_particles(),
        "solar1":    fetch_solar1_rtsw(),
        "crater":    fetch_crater_doserates(),
        "mars":      fetch_mars_rad(),
        "kp":        fetch_kp_index()
    }


@app.post("/admin/downsample")
def trigger_downsampling(
    dry_run: bool = True,
    raw_days: Optional[int] = None,
    bucket_minutes: Optional[int] = None,
    retention_days: Optional[int] = None,
    force: bool = False,
    x_admin_password: Optional[str] = Header(None),
):
    """
    Preview (dry_run=true) or execute (dry_run=false) downsampling of old time-series rows.
    Protected by ADMIN_PASSWORD header and requires ENABLE_DOWNSAMPLING=true (or force=true) for writes.
    """
    admin_password = os.getenv("ADMIN_PASSWORD", "admin123")
    if not x_admin_password or x_admin_password != admin_password:
        raise HTTPException(status_code=401, detail="Unauthorized: invalid admin password")

    from downsampler import is_downsampling_enabled, run_downsampling

    if not dry_run and not is_downsampling_enabled() and not force:
        raise HTTPException(
            status_code=403,
            detail="Downsampling writes are disabled (ENABLE_DOWNSAMPLING=false). Set ENABLE_DOWNSAMPLING=true or pass force=true.",
        )

    try:
        return run_downsampling(
            raw_days=raw_days,
            bucket_minutes=bucket_minutes,
            retention_days=retention_days,
            dry_run=dry_run,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
