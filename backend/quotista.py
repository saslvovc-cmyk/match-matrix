"""
MATCH MATRIX - Motore Quotista Personale.
Trasforma il picchetto probabilistico puro in Quote Personali (Fair Odds o con aggio personale)
e genera il Pronostico Principale e Secondario.
"""


def _to_odd(prob: float, margin: float = 0.0) -> float:
    p = max(0.01, min(0.99, prob))
    adj_p = p * (1.0 + margin)
    return round(max(1.01, 1.0 / adj_p), 2)


def build_quotista_output(analysis: dict, margin_pct: float = 0.0) -> dict:
    """
    Arricchisce l'analisi con:
    - picchetto_pct: probabilità in %
    - quote_personali: quote calcolate dal quotista (0% aggio = Fair Odds pure)
    - pronostico_principale e pronostico_secondario
    """
    margin = max(0.0, min(0.15, margin_pct / 100.0))
    sport = analysis["sport"]
    probs = analysis["probs"]

    if sport == "calcio":
        p1, px, p2 = probs["1"], probs["X"], probs["2"]
        picchetto_pct = {
            "1": round(p1 * 100, 1),
            "X": round(px * 100, 1),
            "2": round(p2 * 100, 1),
            "1X": round(probs["1X"] * 100, 1),
            "X2": round(probs["X2"] * 100, 1),
            "GOL": round(probs["GOL"] * 100, 1),
            "NOGOL": round(probs["NOGOL"] * 100, 1),
            "OVER_25": round(probs["OVER_25"] * 100, 1),
            "UNDER_25": round(probs["UNDER_25"] * 100, 1),
        }
        quote = {k: _to_odd(v / 100.0, margin) for k, v in picchetto_pct.items()}

        # Pronostico Principale 1X2 / Doppia Chance
        if p1 >= 0.50:
            prono_main = "1"
            prono_main_prob = picchetto_pct["1"]
            prono_main_odd = quote["1"]
        elif p2 >= 0.50:
            prono_main = "2"
            prono_main_prob = picchetto_pct["2"]
            prono_main_odd = quote["2"]
        elif (p1 + px) >= (px + p2):
            prono_main = "1X"
            prono_main_prob = picchetto_pct["1X"]
            prono_main_odd = quote["1X"]
        else:
            prono_main = "X2"
            prono_main_prob = picchetto_pct["X2"]
            prono_main_odd = quote["X2"]

        # Pronostico Secondario (miglior confidenza tra Gol/NoGol e Over/Under 2.5)
        sec_candidates = [
            ("GOL", picchetto_pct["GOL"], quote["GOL"]),
            ("NOGOL", picchetto_pct["NOGOL"], quote["NOGOL"]),
            ("OVER 2.5", picchetto_pct["OVER_25"], quote["OVER_25"]),
            ("UNDER 2.5", picchetto_pct["UNDER_25"], quote["UNDER_25"]),
        ]
        sec_best = max(sec_candidates, key=lambda x: x[1])

        return {
            **analysis,
            "margin_pct": margin_pct,
            "picchetto_pct": picchetto_pct,
            "quote_personali": quote,
            "pronostico": {
                "principale": prono_main,
                "principale_pct": prono_main_prob,
                "principale_quota": prono_main_odd,
                "secondario": sec_best[0],
                "secondario_pct": sec_best[1],
                "secondario_quota": sec_best[2],
            },
        }

    else:  # tennis
        p1, p2 = probs["1"], probs["2"]
        picchetto_pct = {
            "1": round(p1 * 100, 1),
            "2": round(p2 * 100, 1),
            "OVER_25_SETS": round(probs["OVER_25_SETS"] * 100, 1),
            "UNDER_25_SETS": round(probs["UNDER_25_SETS"] * 100, 1),
            "set_betting": {k: round(v * 100, 1) for k, v in probs["set_betting"].items()},
        }
        quote = {
            "1": _to_odd(p1, margin),
            "2": _to_odd(p2, margin),
            "OVER_25_SETS": _to_odd(probs["OVER_25_SETS"], margin),
            "UNDER_25_SETS": _to_odd(probs["UNDER_25_SETS"], margin),
            "set_betting": {k: _to_odd(v, margin) for k, v in probs["set_betting"].items()},
        }

        if p1 >= p2:
            prono_main = "1"
            prono_main_prob = picchetto_pct["1"]
            prono_main_odd = quote["1"]
        else:
            prono_main = "2"
            prono_main_prob = picchetto_pct["2"]
            prono_main_odd = quote["2"]

        best_sb = max(picchetto_pct["set_betting"].items(), key=lambda x: x[1])

        return {
            **analysis,
            "margin_pct": margin_pct,
            "picchetto_pct": picchetto_pct,
            "quote_personali": quote,
            "pronostico": {
                "principale": prono_main,
                "principale_pct": prono_main_prob,
                "principale_quota": prono_main_odd,
                "secondario": f"Set {best_sb[0]}",
                "secondario_pct": best_sb[1],
                "secondario_quota": quote["set_betting"][best_sb[0]],
            },
        }
