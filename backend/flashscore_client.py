"""
MATCH MATRIX - Connettore Flashscore Ninja Puro.
Scarica esclusivamente palinsesti, risultati, classifiche e storici H2H.
Nessuna richiesta o lettura di quote bookmaker (fo_1_ / fo_2_ esclusi).
"""
import datetime
import re
import ssl
import time
import urllib.request

from backend.leagues import is_calcio_league_allowed, is_tennis_tournament_allowed

try:
    ssl._create_default_https_context = ssl._create_unverified_context
except AttributeError:
    pass

SOURCER = "flashscore.ninja/5/"
TIMEZONE = "2"
SIGN = "SW9D1eZo"
SEP1 = "\u00ac"  # ¬
SEP2 = "\u00f7"  # ÷

HEADERS = {
    "X-Fsign": SIGN,
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Accept": "*/*",
    "Referer": "https://www.flashscore.com/",
}


def _fetch(url: str, timeout: float = 12.0) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def _parse_row(row: str) -> dict:
    f = {}
    for part in row.split(SEP1):
        kv = part.split(SEP2)
        if len(kv) == 2:
            f[kv[0]] = kv[1]
    return f


def _safe_int(val, default=0) -> int:
    try:
        return int(val)
    except Exception:
        return default


def _clean_name(name: str) -> str:
    return re.sub(r"\s*\([A-Za-z0-9]+\)\s*$", "", name or "").strip()


def _dayzone_date(dayzone: int) -> str:
    now_local = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=int(TIMEZONE))
    return (now_local.date() + datetime.timedelta(days=dayzone)).strftime("%Y-%m-%d")


def _detect_surface(league_name: str) -> str:
    low = (league_name or "").lower()
    if "clay" in low or "terra" in low:
        return "Clay"
    if "grass" in low or "erba" in low:
        return "Grass"
    if "indoor" in low:
        return "Indoor"
    if "hard" in low or "cemento" in low:
        return "Hard"
    return "Hard"


def _detect_circuit(league_name: str) -> str:
    up = (league_name or "").upper()
    if "CHALLENGER" in up:
        return "CHALLENGER"
    if "WTA" in up:
        return "WTA"
    if "ATP" in up:
        return "ATP"
    if "ITF" in up:
        return "ITF"
    if "DAVIS" in up or "UNITED CUP" in up or "BILLIE" in up:
        return "INT"
    return "ALTRO"


def fetch_calcio_schedule(dayzone: int = 0) -> list:
    """Scarica il palinsesto Calcio per il dayzone (-1, 0, 1) senza alcuna quota."""
    url = f"https://global.{SOURCER}x/feed/f_1_{dayzone}_{TIMEZONE}_it_1_"
    matches = []
    target_date = _dayzone_date(dayzone)

    try:
        raw = _fetch(url)
        curr_country = ""
        curr_league = "Generale"
        curr_stage_id = ""

        for row in raw.split("~"):
            f = _parse_row(row)
            if "ZY" in f:
                curr_country = f["ZY"]
            if "ZA" in f:
                curr_league = f["ZA"]
                if curr_country and not curr_league.lower().startswith(curr_country.lower()):
                    curr_league = f"{curr_country}: {curr_league}"
            if "ZC" in f:
                curr_stage_id = f["ZC"]

            if "AA" not in f:
                continue
            if not is_calcio_league_allowed(curr_country, curr_league):
                continue

            mid = f["AA"]
            home = _clean_name(f.get("AE", f.get("FH", f.get("CX", "Casa"))))
            away = _clean_name(f.get("AF", f.get("FK", f.get("CO", "Ospite"))))

            ts_raw = f.get("AD", "")
            match_ts = _safe_int(ts_raw, 0)
            match_time = ""
            if match_ts > 0:
                try:
                    match_time = time.strftime("%H:%M", time.localtime(match_ts))
                except Exception:
                    match_time = ""

            status_code = f.get("AC", "1")
            sh_raw = f.get("AG")
            sa_raw = f.get("AH")
            score_h = str(sh_raw) if (sh_raw is not None and str(sh_raw).isdigit()) else ""
            score_a = str(sa_raw) if (sa_raw is not None and str(sa_raw).isdigit()) else ""

            if status_code in ("3", "10", "11", "12", "13") or (score_h != "" and score_a != "" and status_code not in ("1", "2", "6", "7", "8", "9")):
                status = "FINITA"
            elif status_code in ("2", "6", "7", "8", "9"):
                status = "IN CORSO"
            elif status_code in ("4", "5"):
                status = "RINVIATA"
            else:
                status = "DA GIOCARE"

            if status == "FINITA":
                continue

            matches.append({
                "id": mid,
                "sport": "calcio",
                "dayzone": dayzone,
                "match_date": target_date,
                "match_time": match_time,
                "match_ts": match_ts,
                "league": curr_league,
                "country_or_circuit": curr_country,
                "surface": "",
                "best_of": 0,
                "stage_id": curr_stage_id,
                "home_name": home,
                "away_name": away,
                "status": status,
                "score_home": score_h,
                "score_away": score_a,
            })
    except Exception as e:
        print(f"[FLASHSCORE CALCIO] Errore fetch palinsesto: {e}")

    return matches


def fetch_tennis_schedule(dayzone: int = 0, include_doubles: bool = False) -> list:
    """Scarica il palinsesto Tennis per il dayzone (-1, 0, 1) senza alcuna quota."""
    url = f"https://global.{SOURCER}x/feed/f_2_{dayzone}_{TIMEZONE}_en_1_"
    matches = []
    target_date = _dayzone_date(dayzone)

    try:
        raw = _fetch(url)
        curr_league = "Tennis"
        curr_surface = "Hard"
        curr_circuit = "ALTRO"

        for row in raw.split("~"):
            f = _parse_row(row)
            if "ZA" in f:
                curr_league = f["ZA"]
                curr_surface = _detect_surface(curr_league)
                curr_circuit = _detect_circuit(curr_league)

            if "AA" not in f:
                continue

            if not is_tennis_tournament_allowed(curr_league, f.get("AE", ""), f.get("AF", "")):
                continue

            mid = f["AA"]
            p1 = _clean_name(f.get("AE", f.get("FH", "Player 1")))
            p2 = _clean_name(f.get("AF", f.get("FK", "Player 2")))

            ts_raw = f.get("AD", "")
            match_ts = _safe_int(ts_raw, 0)
            match_time = ""
            if match_ts > 0:
                try:
                    match_time = time.strftime("%H:%M", time.localtime(match_ts))
                except Exception:
                    match_time = ""

            status_code = f.get("AC", "1")
            sh_raw = f.get("AG")
            sa_raw = f.get("AH")
            score_h = str(sh_raw) if (sh_raw is not None and str(sh_raw).isdigit()) else ""
            score_a = str(sa_raw) if (sa_raw is not None and str(sa_raw).isdigit()) else ""

            if status_code in ("3", "10", "11", "12", "13"):
                status = "FINITA"
            elif status_code in ("2", "6", "7", "8", "9"):
                status = "IN CORSO"
            elif status_code in ("4", "5"):
                status = "RINVIATA"
            else:
                status = "DA GIOCARE"

            if status == "FINITA":
                continue

            up_l = curr_league.upper()
            best_of = 5 if any(gs in up_l for gs in ("AUSTRALIAN OPEN", "FRENCH OPEN", "ROLAND GARROS", "WIMBLEDON", "US OPEN")) and "ATP" in up_l else 3

            matches.append({
                "id": mid,
                "sport": "tennis",
                "dayzone": dayzone,
                "match_date": target_date,
                "match_time": match_time,
                "match_ts": match_ts,
                "league": curr_league,
                "country_or_circuit": curr_circuit,
                "surface": curr_surface,
                "best_of": best_of,
                "stage_id": "",
                "home_name": p1,
                "away_name": p2,
                "status": status,
                "score_home": score_h,
                "score_away": score_a,
            })
    except Exception as e:
        print(f"[FLASHSCORE TENNIS] Errore fetch palinsesto: {e}")

    return matches


def fetch_calcio_h2h(match_id: str) -> dict:
    """
    Scarica storico partite e scontri diretti (df_hh_1) per un match di calcio.
    Restituisce: home_all, away_all, home_venue, away_venue, h2h.
    """
    url = f"https://global.{SOURCER}x/feed/df_hh_1_{match_id}_it_1_"
    res = {"home_all": [], "away_all": [], "home_venue": [], "away_venue": [], "h2h": []}
    try:
        raw = _fetch(url, timeout=8.0)
        if len(raw) < 50:
            return res

        curr_sec = -1
        sec_matches = {}
        for row in raw.split("~"):
            f = _parse_row(row)
            if "KB" in f:
                curr_sec += 1
                sec_matches[curr_sec] = []
            elif curr_sec >= 0 and "KP" in f:
                score_str = f.get("KL", "")
                if ":" not in score_str:
                    continue
                try:
                    p = score_str.split(":")
                    g_h, g_a = int(p[0].strip()), int(p[1].strip())
                except Exception:
                    continue

                ks = f.get("KS", "").lower()
                is_home = (ks == "home")
                gf = g_h if is_home else g_a
                ga = g_a if is_home else g_h
                wis = f.get("WIS", "").lower()
                if wis not in ("w", "d", "l"):
                    wis = "w" if gf > ga else ("d" if gf == ga else "l")

                sec_matches[curr_sec].append({
                    "id": f.get("KP", ""),
                    "league": f.get("KF", ""),
                    "ts": _safe_int(f.get("KC", 0), 0),
                    "is_home": is_home,
                    "gf": gf,
                    "ga": ga,
                    "res": wis,
                })

        # Sezioni standard Flashscore df_hh_1:
        # 0: Home overall, 1: Away overall, 2: H2H (o 3/5 venue)
        res["home_all"] = sec_matches.get(0, [])
        res["away_all"] = sec_matches.get(1, [])
        # Troviamo H2H e venue in modo robusto
        for idx, items in sec_matches.items():
            if idx == 2 and items:
                res["h2h"] = items
            elif idx == 3 and items:
                res["home_venue"] = items
            elif idx == 5 and items:
                res["away_venue"] = items

        if not res["home_venue"]:
            res["home_venue"] = [m for m in res["home_all"] if m["is_home"]]
        if not res["away_venue"]:
            res["away_venue"] = [m for m in res["away_all"] if not m["is_home"]]
    except Exception as e:
        print(f"[FLASHSCORE CALCIO H2H] Errore {match_id}: {e}")
    return res


def fetch_calcio_standings(stage_id: str) -> dict:
    """Scarica la classifica ufficiale Flashscore (df_to_1) per un torneo di calcio."""
    if not stage_id:
        return {}
    url = f"https://global.{SOURCER}x/feed/df_to_1_{stage_id}_1"
    standings = {}
    try:
        raw = _fetch(url, timeout=8.0)
        for row in raw.split("~"):
            f = _parse_row(row)
            if "TN" in f:
                team = _clean_name(f["TN"]).lower()
                standings[team] = {
                    "rank": _safe_int(f.get("TR", 0)),
                    "played": _safe_int(f.get("TP", 0)),
                    "wins": _safe_int(f.get("TW", 0)),
                    "draws": _safe_int(f.get("TD", 0)),
                    "losses": _safe_int(f.get("TL", 0)),
                    "gf": _safe_int(f.get("TG", "0:0").split(":")[0]) if ":" in f.get("TG", "") else 0,
                    "ga": _safe_int(f.get("TG", "0:0").split(":")[1]) if ":" in f.get("TG", "") else 0,
                    "pts": _safe_int(f.get("TPO", 0)),
                }
    except Exception:
        pass
    return standings


def fetch_tennis_h2h(match_id: str, g1_name: str = "", g2_name: str = "") -> dict:
    """
    Scarica storico partite e H2H (df_hh_1) per un match di tennis.
    Restituisce liste strutturate per G1, G2 e H2H.
    """
    url = f"https://global.{SOURCER}x/feed/df_hh_1_{match_id}"
    res = {"p1_matches": [], "p2_matches": [], "h2h": []}
    try:
        raw = _fetch(url, timeout=8.0)
        if len(raw) < 80:
            return res

        g1_last = g1_name.split()[-1].lower() if g1_name else ""
        g2_last = g2_name.split()[-1].lower() if g2_name else ""
        curr_target = None

        for row in raw.split("~"):
            f = _parse_row(row)
            if "KB" in f:
                kb = f["KB"].lower()
                if "last matches" in kb:
                    if g1_last and g1_last in kb:
                        curr_target = "p1"
                    elif g2_last and g2_last in kb:
                        curr_target = "p2"
                    elif curr_target is None:
                        curr_target = "p1"
                    elif curr_target == "p1":
                        curr_target = "p2"
                elif "head-to-head" in kb or "scontri" in kb:
                    curr_target = "h2h"

            if "WIS" in f and curr_target in ("p1", "p2", "h2h"):
                ks = f.get("KS", "").lower()
                wis = f.get("WIS", "").lower()
                ku = _safe_int(f.get("KU", 0))
                kt = _safe_int(f.get("KT", 0))
                if wis == "w":
                    sv, sc = max(ku, kt), min(ku, kt)
                else:
                    sv, sc = min(ku, kt), max(ku, kt)

                item = {
                    "surface": _detect_surface(f.get("KD", "")),
                    "won": (wis == "w"),
                    "sets_won": sv,
                    "sets_lost": sc,
                    "ts": _safe_int(f.get("KC", 0), 0),
                    "tournament": f.get("KF", ""),
                    "is_p1_home": (ks == "home"),
                }
                if curr_target == "p1":
                    res["p1_matches"].append(item)
                elif curr_target == "p2":
                    res["p2_matches"].append(item)
                else:
                    res["h2h"].append(item)
    except Exception as e:
        print(f"[FLASHSCORE TENNIS H2H] Errore {match_id}: {e}")
    return res
