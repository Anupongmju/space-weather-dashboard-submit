import os
import json
from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/solar-event", tags=["solar-event"])

DATA_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "jan2026_event_study.json")
_cache = None
_cache_mtime = 0

def get_event_data():
    global _cache, _cache_mtime
    if os.path.exists(DATA_PATH):
        try:
            mtime = os.path.getmtime(DATA_PATH)
            if _cache is not None and mtime == _cache_mtime:
                return _cache
            with open(DATA_PATH, "r", encoding="utf-8") as f:
                _cache = json.load(f)
                _cache_mtime = mtime
                return _cache
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to read event data: {str(e)}")
    raise HTTPException(status_code=404, detail="Event data file not found")

@router.get("")
@router.get("/")
@router.get("/jan-2026")
def get_solar_event():
    """
    Returns full multi-instrument dataset for January 15-25, 2026 Solar Event:
    - Synchronized LASCO C2 & C3 image frames
    - GOES-18 SGPS Proton Flux (P>1, P>5, P>10, P>30, P>50, P>100)
    - GOES X-ray Flux (XRS Long & Short)
    - ACE SWEPAM Solar Wind Speed & Density
    - ACE MAG IMF Total (Bt) & Southward (Bz) Field
    - Thule Neutron Monitor Count Rate & Forbush Decrease
    """
    return get_event_data()

@router.get("/meta")
@router.get("/jan-2026/meta")
def get_solar_event_meta():
    data = get_event_data()
    return data.get("event_meta", {})

@router.get("/realtime")
async def get_solar_event_realtime(days: int = 1):
    from fetchers.realtime_solar_event import fetch_realtime_solar_event_data
    try:
        return await fetch_realtime_solar_event_data(days=days)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch realtime event data: {str(e)}")

@router.get("/realtime/meta")
async def get_solar_event_realtime_meta(days: int = 1):
    from fetchers.realtime_solar_event import fetch_realtime_solar_event_data
    try:
        data = await fetch_realtime_solar_event_data(days=days)
        return data.get("event_meta", {})
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch realtime meta: {str(e)}")

