"""
MATCH MATRIX - Motore Previsionale Puro Calcio.
Nessun Poisson, nessun EV, nessuna quota bookmaker.
Usa:
1. EWMA (media pesata esponenzialmente) su rendimento globale e casa/trasferta
2. Forza offensiva / difensiva + Classifica ufficiale (se disponibile)
3. Modello probabilistico Davidson (estensione Bradley-Terry per il pareggio)
4. Regressione logistica calibrata per Gol/NoGol e Over/Under 2.5
"""
import math
import time


def _sigmoid(x: float) -> float:
    x = max(-15.0, min(15.0, x))
    return 1.0 / (1.0 + math.exp(-x))


def _ewma_team_metrics(matches: list, decay: float = 0.88) -> dict:
    """Calcola metriche pesate esponenzialmente (più peso alle partite recenti)."""
    if not matches:
        return {
            "n": 0,
            "win_rate": 0.38,
            "draw_rate": 0.26,
            "loss_rate": 0.36,
            "gf_avg": 1.25,
            "ga_avg": 1.25,
            "btts_rate": 0.50,
            "over25_rate": 0.48,
            "clean_sheet_rate": 0.28,
            "failed_to_score_rate": 0.28,
            "last_ts": 0,
        }

    w_sum = 0.0
    w_win = w_draw = w_loss = 0.0
    w_gf = w_ga = 0.0
    w_btts = w_over25 = w_cs = w_fts = 0.0
    last_ts = 0

    for i, m in enumerate(matches[:20]):
        w = decay ** i
        w_sum += w
        gf = m.get("gf", 0)
        ga = m.get("ga", 0)
        res = m.get("res", "d")
        ts = m.get("ts", 0)
        if ts > last_ts:
            last_ts = ts

        if res == "w":
            w_win += w
        elif res == "d":
            w_draw += w
        else:
            w_loss += w

        w_gf += w * gf
        w_ga += w * ga
        if gf > 0 and ga > 0:
            w_btts += w
        if (gf + ga) >= 3:
            w_over25 += w
        if ga == 0:
            w_cs += w
        if gf == 0:
            w_fts += w

    return {
        "n": len(matches),
        "win_rate": w_win / w_sum,
        "draw_rate": w_draw / w_sum,
        "loss_rate": w_loss / w_sum,
        "gf_avg": w_gf / w_sum,
        "ga_avg": w_ga / w_sum,
        "btts_rate": w_btts / w_sum,
        "over25_rate": w_over25 / w_sum,
        "clean_sheet_rate": w_cs / w_sum,
        "failed_to_score_rate": w_fts / w_sum,
        "last_ts": last_ts,
    }


def _find_team_standing(standings: dict, team_name: str) -> dict | None:
    if not standings or not team_name:
        return None
    key = team_name.lower().strip()
    if key in standings:
        return standings[key]
    for k, v in standings.items():
        if key in k or k in key:
            return v
    return None


def analyze_calcio_match(match: dict, h2h_data: dict, standings: dict = None) -> dict:
    """
    Elabora il picchetto puro (1, X, 2, Gol/NoGol, Over/Under 2.5) e i fattori esplicativi.
    """
    h_all = _ewma_team_metrics(h2h_data.get("home_all", []))
    a_all = _ewma_team_metrics(h2h_data.get("away_all", []))
    h_ven = _ewma_team_metrics(h2h_data.get("home_venue", []))
    a_ven = _ewma_team_metrics(h2h_data.get("away_venue", []))

    # Combina rendimento generale (55%) + rendimento casa/trasferta (45% se >= 3 gare)
    hw = 0.45 if h_ven["n"] >= 3 else 0.20
    aw = 0.45 if a_ven["n"] >= 3 else 0.20

    h_wr = (1 - hw) * h_all["win_rate"] + hw * h_ven["win_rate"]
    h_dr = (1 - hw) * h_all["draw_rate"] + hw * h_ven["draw_rate"]
    h_lr = (1 - hw) * h_all["loss_rate"] + hw * h_ven["loss_rate"]
    h_gf = (1 - hw) * h_all["gf_avg"] + hw * h_ven["gf_avg"]
    h_ga = (1 - hw) * h_all["ga_avg"] + hw * h_ven["ga_avg"]

    a_wr = (1 - aw) * a_all["win_rate"] + aw * a_ven["win_rate"]
    a_dr = (1 - aw) * a_all["draw_rate"] + aw * a_ven["draw_rate"]
    a_lr = (1 - aw) * a_all["loss_rate"] + aw * a_ven["loss_rate"]
    a_gf = (1 - aw) * a_all["gf_avg"] + aw * a_ven["gf_avg"]
    a_ga = (1 - aw) * a_all["ga_avg"] + aw * a_ven["ga_avg"]

    # Regressione verso la media (shrinkage bayesiano) per evitare picchi irreali su strisce brevi
    h_wr = 0.80 * h_wr + 0.20 * 0.38
    h_dr = 0.60 * h_dr + 0.40 * 0.27
    h_gf = 0.82 * h_gf + 0.18 * 1.30
    h_ga = 0.82 * h_ga + 0.18 * 1.25

    a_wr = 0.80 * a_wr + 0.20 * 0.34
    a_dr = 0.60 * a_dr + 0.40 * 0.27
    a_gf = 0.82 * a_gf + 0.18 * 1.20
    a_ga = 0.82 * a_ga + 0.18 * 1.30

    # Forza latente (punti attesi pesati + differenziale reti)
    h_power = (h_wr * 3.0 + h_dr * 1.0) / 3.0 + 0.11 * (h_gf - h_ga)
    a_power = (a_wr * 3.0 + a_dr * 1.0) / 3.0 + 0.11 * (a_gf - a_ga)

    # Integrazione classifica ufficiale (se disponibile)
    h_st = _find_team_standing(standings, match.get("home_name", ""))
    a_st = _find_team_standing(standings, match.get("away_name", ""))
    if h_st and a_st and h_st["played"] >= 4 and a_st["played"] >= 4:
        h_ppg = h_st["pts"] / h_st["played"] / 3.0
        a_ppg = a_st["pts"] / a_st["played"] / 3.0
        h_gd = (h_st["gf"] - h_st["ga"]) / h_st["played"]
        a_gd = (a_st["gf"] - a_st["ga"]) / a_st["played"]
        h_power = 0.68 * h_power + 0.32 * (h_ppg + 0.09 * h_gd)
        a_power = 0.68 * a_power + 0.32 * (a_ppg + 0.09 * a_gd)

    # Integrazione H2H (peso contenuto 6% se ci sono almeno 2 scontri diretti)
    h2h_list = h2h_data.get("h2h", [])
    h2h_bonus = 0.0
    if len(h2h_list) >= 2:
        h2h_score = 0.0
        for g in h2h_list[:6]:
            if g.get("res") == "w":
                h2h_score += 1.0
            elif g.get("res") == "l":
                h2h_score -= 1.0
        h2h_bonus = 0.06 * (h2h_score / min(len(h2h_list), 6))

    # Fattore riposo / fatica
    match_ts = match.get("match_ts", 0) or int(time.time())
    h_rest_days = max(1.0, (match_ts - h_all["last_ts"]) / 86400.0) if h_all["last_ts"] > 0 else 6.0
    a_rest_days = max(1.0, (match_ts - a_all["last_ts"]) / 86400.0) if a_all["last_ts"] > 0 else 6.0
    fatigue_adj = 0.0
    if h_rest_days <= 3.2 and a_rest_days >= 5.5:
        fatigue_adj -= 0.03
    elif a_rest_days <= 3.2 and h_rest_days >= 5.5:
        fatigue_adj += 0.03

    # Fattore campo strutturale (+0.075) e scala calibrata (1.70) per evitare quote estreme
    home_adv = 0.075
    diff = (h_power - a_power) + home_adv + h2h_bonus + fatigue_adj

    # Modello Davidson (Bradley-Terry con pareggio calibrato)
    scale = 1.70
    theta_h = math.exp(scale * diff * 0.5)
    theta_a = math.exp(-scale * diff * 0.5)

    # Propensione al pareggio ancorata alla baseline reale (~27%)
    avg_draw = 0.55 * 0.27 + 0.45 * (0.5 * (h_dr + a_dr))
    avg_draw = max(0.21, min(0.35, avg_draw))
    nu = (2.0 * avg_draw) / max(0.05, (1.0 - avg_draw))

    denom = theta_h + theta_a + nu * math.sqrt(theta_h * theta_a)
    p1 = theta_h / denom
    px = (nu * math.sqrt(theta_h * theta_a)) / denom
    p2 = theta_a / denom

    # Gol / NoGol (senza Poisson: incrocio attacco vs difesa + frequenza BTTS)
    h_scores_prob = _sigmoid(0.65 * (h_gf - 1.15) + 0.45 * (a_ga - 1.15) - 0.55 * (a_all["clean_sheet_rate"] - 0.28) + 0.50)
    a_scores_prob = _sigmoid(0.65 * (a_gf - 1.05) + 0.45 * (h_ga - 1.05) - 0.55 * (h_all["clean_sheet_rate"] - 0.28) + 0.30)
    emp_btts = 0.5 * (h_all["btts_rate"] + a_all["btts_rate"])
    p_gol = max(0.24, min(0.76, 0.65 * (h_scores_prob * a_scores_prob) + 0.35 * emp_btts))
    p_nogol = 1.0 - p_gol

    # Over / Under 2.5 (pendenza calibrata per evitare Over troppo spinti)
    expected_tempo = 0.5 * (h_gf + a_ga) + 0.5 * (a_gf + h_ga)
    emp_over = 0.5 * (h_all["over25_rate"] + a_all["over25_rate"])
    p_over25 = max(0.22, min(0.76, 0.62 * _sigmoid(1.00 * (expected_tempo - 2.60)) + 0.38 * emp_over))
    p_under25 = 1.0 - p_over25

    # Solidità dati & margine statistico (mai 100%, massimo realistico 85%)
    sample_quality = min(1.0, (min(h_all["n"], 12) + min(a_all["n"], 12)) / 24.0)
    max_p = max(p1, px, p2)
    clarity = min(1.0, max(0.0, (max_p - 0.34) / 0.34))
    confidence = min(85, int(round(85 * (0.50 * sample_quality + 0.50 * clarity))))
    stars = 5 if confidence >= 74 else (4 if confidence >= 60 else (3 if confidence >= 45 else (2 if confidence >= 30 else 1)))

    return {
        "sport": "calcio",
        "probs": {
            "1": round(p1, 4),
            "X": round(px, 4),
            "2": round(p2, 4),
            "1X": round(p1 + px, 4),
            "X2": round(px + p2, 4),
            "12": round(p1 + p2, 4),
            "GOL": round(p_gol, 4),
            "NOGOL": round(p_nogol, 4),
            "OVER_25": round(p_over25, 4),
            "UNDER_25": round(p_under25, 4),
        },
        "confidence": confidence,
        "stars": stars,
        "factors": {
            "home_samples": h_all["n"],
            "away_samples": a_all["n"],
            "home_power": round(h_power, 3),
            "away_power": round(a_power, 3),
            "home_gf_ewma": round(h_gf, 2),
            "home_ga_ewma": round(h_ga, 2),
            "away_gf_ewma": round(a_gf, 2),
            "away_ga_ewma": round(a_ga, 2),
            "expected_tempo": round(expected_tempo, 2),
            "home_rest_days": round(h_rest_days, 1),
            "away_rest_days": round(a_rest_days, 1),
            "h2h_count": len(h2h_list),
            "home_rank": h_st["rank"] if h_st else None,
            "away_rank": a_st["rank"] if a_st else None,
        },
    }
