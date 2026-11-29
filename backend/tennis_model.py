"""
MATCH MATRIX - Motore Previsionale Puro Tennis.
Nessun Poisson, nessun EV, nessuna quota bookmaker.
Usa:
1. Surface-Weighted EWMA (peso maggiore ai match sulla stessa superficie + decadimento temporale)
2. Dominio nei set (rapporto set vinti/persi) e forma recente
3. Catena di Markov esatta per Best-of-3 / Best-of-5 (probabilità Set -> Match & Set Betting)
4. Fattore fatica (match ravvicinati) + H2H
"""
import math
import time


def _sigmoid(x: float) -> float:
    x = max(-15.0, min(15.0, x))
    return 1.0 / (1.0 + math.exp(-x))


def _surface_ewma_metrics(matches: list, target_surface: str, decay: float = 0.88) -> dict:
    if not matches:
        return {
            "n": 0,
            "n_surf": 0,
            "win_rate": 0.50,
            "set_win_rate": 0.50,
            "surf_win_rate": 0.50,
            "recent_5": [],
            "last_ts": 0,
            "matches_last_4d": 0,
        }

    target = (target_surface or "Hard").lower()
    w_tot = 0.0
    w_win = 0.0
    w_sv = 0.0
    w_sc = 0.0
    surf_w_tot = 0.0
    surf_w_win = 0.0
    n_surf = 0
    last_ts = 0
    recent_5 = []
    now_ts = int(time.time())
    matches_last_4d = 0

    for i, m in enumerate(matches[:20]):
        surf = (m.get("surface") or "Hard").lower()
        same_surf = (surf == target) or (target in surf)
        if same_surf:
            n_surf += 1

        # Peso combinato: decadimento temporale * affinità superficie
        surf_mult = 2.2 if same_surf else 0.65
        w = (decay ** i) * surf_mult
        w_tot += w

        won = bool(m.get("won"))
        if won:
            w_win += w
        if i < 5:
            recent_5.append("W" if won else "L")

        sv = m.get("sets_won", 0)
        sc = m.get("sets_lost", 0)
        w_sv += w * sv
        w_sc += w * sc

        if same_surf:
            ws = decay ** i
            surf_w_tot += ws
            if won:
                surf_w_win += ws

        ts = m.get("ts", 0)
        if ts > last_ts:
            last_ts = ts
        if ts > 0 and (now_ts - ts) <= 4 * 86400:
            matches_last_4d += 1

    set_tot = w_sv + w_sc
    return {
        "n": len(matches),
        "n_surf": n_surf,
        "win_rate": (w_win / w_tot) if w_tot > 0 else 0.50,
        "set_win_rate": (w_sv / set_tot) if set_tot > 0 else 0.50,
        "surf_win_rate": (surf_w_win / surf_w_tot) if surf_w_tot > 0 else ((w_win / w_tot) if w_tot > 0 else 0.50),
        "recent_5": recent_5,
        "last_ts": last_ts,
        "matches_last_4d": matches_last_4d,
    }


def _markov_bo3(p_set: float) -> dict:
    """Probabilità esatte al meglio dei 3 set data la probabilità p_set di vincere un singolo set."""
    q = 1.0 - p_set
    p20 = p_set * p_set
    p21 = 2.0 * p_set * p_set * q
    p02 = q * q
    p12 = 2.0 * q * q * p_set
    return {
        "p1": p20 + p21,
        "p2": p02 + p12,
        "set_betting": {"2-0": p20, "2-1": p21, "0-2": p02, "1-2": p12},
        "over25_sets": p21 + p12,
        "under25_sets": p20 + p02,
    }


def _markov_bo5(p_set: float) -> dict:
    """Probabilità esatte al meglio dei 5 set data la probabilità p_set di vincere un singolo set."""
    q = 1.0 - p_set
    p30 = p_set ** 3
    p31 = 3.0 * (p_set ** 3) * q
    p32 = 6.0 * (p_set ** 3) * (q ** 2)
    p03 = q ** 3
    p13 = 3.0 * (q ** 3) * p_set
    p23 = 6.0 * (q ** 3) * (p_set ** 2)
    return {
        "p1": p30 + p31 + p32,
        "p2": p03 + p13 + p23,
        "set_betting": {"3-0": p30, "3-1": p31, "3-2": p32, "0-3": p03, "1-3": p13, "2-3": p23},
        "over25_sets": 1.0 - (p30 + p03),
        "under25_sets": p30 + p03,
    }


def analyze_tennis_match(match: dict, h2h_data: dict) -> dict:
    """
    Elabora il picchetto puro Tennis (1, 2, Set Betting, Over/Under Set) senza quote bookmaker.
    """
    surface = match.get("surface", "Hard")
    best_of = int(match.get("best_of", 3) or 3)

    p1 = _surface_ewma_metrics(h2h_data.get("p1_matches", []), surface)
    p2 = _surface_ewma_metrics(h2h_data.get("p2_matches", []), surface)

    # Indice di forza composito (50% win rate pesato su superficie, 35% dominio set, 15% win rate puro superficie)
    power_1 = 0.50 * p1["win_rate"] + 0.35 * p1["set_win_rate"] + 0.15 * p1["surf_win_rate"]
    power_2 = 0.50 * p2["win_rate"] + 0.35 * p2["set_win_rate"] + 0.15 * p2["surf_win_rate"]

    # H2H diretto (peso max 8%)
    h2h_list = h2h_data.get("h2h", [])
    h2h_adj = 0.0
    if h2h_list:
        wins_p1 = 0.0
        for g in h2h_list[:6]:
            w = 1.4 if (g.get("surface", "").lower() == surface.lower()) else 0.8
            wins_p1 += w if g.get("won") else -w
        h2h_adj = 0.06 * (wins_p1 / max(1.0, len(h2h_list[:6])))

    # Fatica da calendario ravvicinato
    fatigue_adj = 0.0
    if p1["matches_last_4d"] >= 3 and p2["matches_last_4d"] <= 1:
        fatigue_adj -= 0.035
    elif p2["matches_last_4d"] >= 3 and p1["matches_last_4d"] <= 1:
        fatigue_adj += 0.035

    diff = (power_1 - power_2) + h2h_adj + fatigue_adj

    # Probabilità di vincere un singolo set (Bradley-Terry logistico)
    p_set_1 = max(0.14, min(0.86, _sigmoid(3.2 * diff)))

    markov = _markov_bo5(p_set_1) if best_of == 5 else _markov_bo3(p_set_1)

    sample_quality = min(1.0, (min(p1["n"], 12) + min(p2["n"], 12)) / 24.0)
    surf_quality = min(1.0, (min(p1["n_surf"], 5) + min(p2["n_surf"], 5)) / 10.0)
    clarity = min(1.0, abs(markov["p1"] - 0.50) / 0.35)
    confidence = min(88, int(round(88 * (0.35 * sample_quality + 0.20 * surf_quality + 0.45 * clarity))))
    stars = 5 if confidence >= 75 else (4 if confidence >= 60 else (3 if confidence >= 45 else (2 if confidence >= 30 else 1)))

    return {
        "sport": "tennis",
        "surface": surface,
        "best_of": best_of,
        "probs": {
            "1": round(markov["p1"], 4),
            "2": round(markov["p2"], 4),
            "OVER_25_SETS": round(markov["over25_sets"], 4),
            "UNDER_25_SETS": round(markov["under25_sets"], 4),
            "set_betting": {k: round(v, 4) for k, v in markov["set_betting"].items()},
        },
        "confidence": confidence,
        "stars": stars,
        "factors": {
            "p1_samples": p1["n"],
            "p2_samples": p2["n"],
            "p1_surf_samples": p1["n_surf"],
            "p2_surf_samples": p2["n_surf"],
            "p1_power": round(power_1, 3),
            "p2_power": round(power_2, 3),
            "p_set_1": round(p_set_1, 3),
            "p1_recent5": p1["recent_5"],
            "p2_recent5": p2["recent_5"],
            "p1_matches_4d": p1["matches_last_4d"],
            "p2_matches_4d": p2["matches_last_4d"],
            "h2h_count": len(h2h_list),
        },
    }
