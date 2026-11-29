"""
MATCH MATRIX - Gestione Database SQLite locale.
Archivia palinsesti, storico partite e rating Elo puri (zero quote bookmaker).
"""
import os
import sqlite3
import json
from datetime import datetime

from backend.leagues import is_calcio_league_allowed, is_tennis_tournament_allowed

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_IS_READONLY = not os.access(BASE_DIR, os.W_OK)
DB_PATH = "/tmp/match_matrix.db" if (os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV") or _IS_READONLY) else os.path.join(BASE_DIR, "match_matrix.db")


def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=30.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        sport TEXT NOT NULL,              -- 'calcio' | 'tennis'
        dayzone INTEGER NOT NULL,         -- -1, 0, 1
        match_date TEXT,                  -- YYYY-MM-DD
        match_time TEXT,                  -- HH:MM
        match_ts INTEGER DEFAULT 0,
        league TEXT,
        country_or_circuit TEXT,
        surface TEXT DEFAULT '',          -- per tennis: Hard, Clay, Grass, Indoor
        best_of INTEGER DEFAULT 3,        -- per tennis: 3 o 5
        stage_id TEXT DEFAULT '',
        home_name TEXT NOT NULL,
        away_name TEXT NOT NULL,
        status TEXT DEFAULT 'DA GIOCARE',
        score_home TEXT DEFAULT '',
        score_away TEXT DEFAULT '',
        analyzed INTEGER DEFAULT 0,
        analysis_json TEXT DEFAULT '',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS elo_ratings (
        entity_key TEXT PRIMARY KEY,      -- 'calcio::team_norm' | 'tennis::player_norm::surface'
        sport TEXT NOT NULL,
        name TEXT NOT NULL,
        surface TEXT DEFAULT 'ALL',
        elo REAL DEFAULT 1500.0,
        elo_att REAL DEFAULT 1500.0,
        elo_def REAL DEFAULT 1500.0,
        matches_count INTEGER DEFAULT 0,
        last_match_ts INTEGER DEFAULT 0,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )
    """)

    cur.execute("CREATE INDEX IF NOT EXISTS idx_matches_sport_dz ON matches(sport, dayzone)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_matches_date ON matches(sport, match_date)")
    conn.commit()
    conn.close()


def get_setting(key: str, default: str = "") -> str:
    conn = get_conn()
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    conn.close()
    return row["value"] if row else default


def set_setting(key: str, value: str):
    conn = get_conn()
    conn.execute(
        "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, str(value)),
    )
    conn.commit()
    conn.close()


def upsert_matches(matches_list, sport: str = None, dayzone: int = None):
    conn = get_conn()
    cur = conn.cursor()
    if sport is not None and dayzone is not None:
        keep_ids = {m["id"] for m in (matches_list or [])}
        existing_rows = cur.execute(
            "SELECT id, analyzed FROM matches WHERE sport = ? AND dayzone = ?",
            (sport, dayzone),
        ).fetchall()
        for r in existing_rows:
            if r["id"] not in keep_ids and not r["analyzed"]:
                cur.execute("DELETE FROM matches WHERE id = ?", (r["id"],))
    if not matches_list:
        conn.commit()
        conn.close()
        return
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    for m in matches_list:
        cur.execute("""
        INSERT INTO matches (
            id, sport, dayzone, match_date, match_time, match_ts,
            league, country_or_circuit, surface, best_of, stage_id,
            home_name, away_name, status, score_home, score_away, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            dayzone = excluded.dayzone,
            match_date = excluded.match_date,
            match_time = excluded.match_time,
            match_ts = excluded.match_ts,
            league = excluded.league,
            country_or_circuit = excluded.country_or_circuit,
            surface = CASE WHEN excluded.surface != '' THEN excluded.surface ELSE matches.surface END,
            stage_id = CASE WHEN excluded.stage_id != '' THEN excluded.stage_id ELSE matches.stage_id END,
            status = excluded.status,
            score_home = excluded.score_home,
            score_away = excluded.score_away,
            updated_at = excluded.updated_at
        """, (
            m["id"], m["sport"], m["dayzone"], m.get("match_date", ""),
            m.get("match_time", ""), m.get("match_ts", 0),
            m.get("league", ""), m.get("country_or_circuit", ""),
            m.get("surface", ""), m.get("best_of", 3), m.get("stage_id", ""),
            m["home_name"], m["away_name"], m.get("status", "DA GIOCARE"),
            str(m.get("score_home", "")), str(m.get("score_away", "")), now_str
        ))
    conn.commit()
    conn.close()


def save_match_analysis(match_id: str, analysis: dict):
    conn = get_conn()
    conn.execute(
        "UPDATE matches SET analyzed = 1, analysis_json = ?, updated_at = ? WHERE id = ?",
        (json.dumps(analysis, ensure_ascii=False), datetime.now().strftime("%Y-%m-%d %H:%M:%S"), match_id)
    )
    conn.commit()
    conn.close()


def clear_match_analysis(match_id: str):
    conn = get_conn()
    conn.execute(
        "UPDATE matches SET analyzed = 0, analysis_json = '', updated_at = ? WHERE id = ?",
        (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), match_id)
    )
    conn.commit()
    conn.close()


def delete_match(match_id: str):
    conn = get_conn()
    conn.execute("DELETE FROM matches WHERE id = ?", (match_id,))
    conn.commit()
    conn.close()


def get_matches(sport: str, dayzone: int):
    conn = get_conn()
    rows = conn.execute(
        """SELECT * FROM matches
           WHERE sport = ? AND dayzone = ? AND status != 'FINITA'
           ORDER BY rowid ASC""",
        (sport, dayzone)
    ).fetchall()
    result = []
    disallowed_ids = []
    for r in rows:
        d = dict(r)
        allowed = (
            is_tennis_tournament_allowed(d.get("league", ""), d.get("home_name", ""), d.get("away_name", ""))
            if sport == "tennis"
            else is_calcio_league_allowed(d.get("country_or_circuit", ""), d.get("league", ""))
        )
        if not allowed:
            disallowed_ids.append(d["id"])
            continue
        if d.get("analysis_json"):
            try:
                d["analysis"] = json.loads(d["analysis_json"])
            except Exception:
                d["analysis"] = None
        else:
            d["analysis"] = None
        d.pop("analysis_json", None)
        result.append(d)
    if disallowed_ids:
        conn.executemany("DELETE FROM matches WHERE id = ?", [(mid,) for mid in disallowed_ids])
        conn.commit()
    conn.close()
    return result


def get_match_by_id(match_id: str):
    conn = get_conn()
    row = conn.execute("SELECT * FROM matches WHERE id = ?", (match_id,)).fetchone()
    conn.close()
    if not row:
        return None
    d = dict(row)
    if d.get("analysis_json"):
        try:
            d["analysis"] = json.loads(d["analysis_json"])
        except Exception:
            d["analysis"] = None
    else:
        d["analysis"] = None
    d.pop("analysis_json", None)
    return d
