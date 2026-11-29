"""
MATCH MATRIX - Server API FastAPI & Web App Multi-Dispositivo.
"""
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend import database as db
from backend import flashscore_client as fs
from backend.calcio_model import analyze_calcio_match
from backend.tennis_model import analyze_tennis_match
from backend.quotista import build_quotista_output

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")

db.init_db()

app = FastAPI(title="MATCH MATRIX - Quotista Personale Puro")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class BatchAnalyzeRequest(BaseModel):
    sport: str
    dayzone: int = 0
    match_ids: Optional[List[str]] = None
    limit: int = 25
    margin_pct: Optional[float] = None


class SettingsRequest(BaseModel):
    margin_pct: float = 0.0


class MatchIdRequest(BaseModel):
    id: str
    sport: Optional[str] = None
    dayzone: Optional[int] = None


def _get_margin(override: Optional[float] = None) -> float:
    if override is not None:
        return max(0.0, min(15.0, float(override)))
    try:
        return float(db.get_setting("margin_pct", "0.0"))
    except Exception:
        return 0.0


def _analyze_single_match(match: dict, margin_pct: float, standings_cache: dict = None) -> dict:
    sport = match["sport"]
    mid = match["id"]

    if sport == "calcio":
        h2h = fs.fetch_calcio_h2h(mid)
        stage_id = match.get("stage_id", "")
        standings = None
        if stage_id:
            if standings_cache is not None and stage_id in standings_cache:
                standings = standings_cache[stage_id]
            else:
                standings = fs.fetch_calcio_standings(stage_id)
                if standings_cache is not None:
                    standings_cache[stage_id] = standings
        raw_analysis = analyze_calcio_match(match, h2h, standings=standings)
    else:
        h2h = fs.fetch_tennis_h2h(mid, match["home_name"], match["away_name"])
        raw_analysis = analyze_tennis_match(match, h2h)

    final_analysis = build_quotista_output(raw_analysis, margin_pct=margin_pct)
    db.save_match_analysis(mid, final_analysis)
    match["analyzed"] = 1
    match["analysis"] = final_analysis
    return match


@app.get("/api/health")
def health():
    return {"status": "ok", "app": "MATCH MATRIX", "mode": "pure_oddsmaker_no_bookmaker"}


@app.get("/api/settings")
def get_settings():
    return {"margin_pct": _get_margin()}


@app.post("/api/settings")
def update_settings(req: SettingsRequest):
    m = max(0.0, min(15.0, float(req.margin_pct)))
    db.set_setting("margin_pct", str(m))
    return {"margin_pct": m}


@app.get("/api/matches")
def list_matches(
    sport: str = Query("calcio", pattern="^(calcio|tennis)$"),
    dayzone: int = Query(0, ge=-2, le=2),
):
    matches = db.get_matches(sport, dayzone)
    return {"sport": sport, "dayzone": dayzone, "count": len(matches), "matches": matches}


@app.post("/api/sync")
def sync_schedule(
    sport: str = Query("calcio", pattern="^(calcio|tennis)$"),
    dayzone: int = Query(0, ge=-2, le=2),
):
    if sport == "calcio":
        items = fs.fetch_calcio_schedule(dayzone)
    else:
        items = fs.fetch_tennis_schedule(dayzone)

    db.upsert_matches(items, sport=sport, dayzone=dayzone)
    matches = db.get_matches(sport, dayzone)
    return {"sport": sport, "dayzone": dayzone, "synced": len(items), "matches": matches}


@app.post("/api/analyze/{match_id}")
def analyze_one(match_id: str, margin_pct: Optional[float] = None):
    match = db.get_match_by_id(match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Match non trovato nel database")
    m_pct = _get_margin(margin_pct)
    updated = _analyze_single_match(match, m_pct)
    return updated


@app.post("/api/analyze-batch")
def analyze_batch(req: BatchAnalyzeRequest):
    all_matches = db.get_matches(req.sport, req.dayzone)
    if req.match_ids:
        id_set = set(req.match_ids)
        targets = [m for m in all_matches if m["id"] in id_set]
    else:
        targets = [m for m in all_matches if not m.get("analyzed") and m.get("status") != "FINITA"][: req.limit]

    m_pct = _get_margin(req.margin_pct)
    standings_cache = {}
    analyzed_count = 0

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(_analyze_single_match, m, m_pct, standings_cache) for m in targets]
        for fut in as_completed(futures):
            try:
                fut.result()
                analyzed_count += 1
            except Exception as e:
                print(f"[ANALYZE BATCH] Errore: {e}")

    return {"analyzed": analyzed_count, "matches": db.get_matches(req.sport, req.dayzone)}


@app.post("/api/clear-analysis")
def clear_analysis_endpoint(req: MatchIdRequest):
    db.clear_match_analysis(req.id)
    return {"ok": True}


@app.post("/api/remove-match")
def remove_match_endpoint(req: MatchIdRequest):
    db.delete_match(req.id)
    return {"ok": True}


if os.path.isdir(WEB_DIR):
    app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


@app.get("/")
def root():
    index_path = os.path.join(WEB_DIR, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return {"message": "MATCH MATRIX API attiva. Frontend non trovato in /web."}
