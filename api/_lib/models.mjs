// MATCH MATRIX - Motore Previsionale Puro Calcio & Tennis + Quotista (No Poisson, No EV, No Bookmaker)

function sigmoid(x) {
  const c = Math.max(-15, Math.min(15, x));
  return 1 / (1 + Math.exp(-c));
}

function round(v, d = 2) {
  const p = 10 ** d;
  return Math.round(v * p) / p;
}

function ewmaTeamMetrics(matches, decay = 0.88) {
  if (!matches || !matches.length) {
    return {
      n: 0,
      win_rate: 0.38,
      draw_rate: 0.26,
      loss_rate: 0.36,
      gf_avg: 1.25,
      ga_avg: 1.25,
      btts_rate: 0.5,
      over25_rate: 0.48,
      clean_sheet_rate: 0.28,
      last_ts: 0,
    };
  }
  let wSum = 0, wWin = 0, wDraw = 0, wLoss = 0, wGf = 0, wGa = 0, wBtts = 0, wOver = 0, wCs = 0, lastTs = 0;
  const slice = matches.slice(0, 20);
  slice.forEach((m, i) => {
    const w = decay ** i;
    wSum += w;
    const gf = m.gf || 0;
    const ga = m.ga || 0;
    if ((m.ts || 0) > lastTs) lastTs = m.ts;
    if (m.res === "w") wWin += w;
    else if (m.res === "d") wDraw += w;
    else wLoss += w;
    wGf += w * gf;
    wGa += w * ga;
    if (gf > 0 && ga > 0) wBtts += w;
    if (gf + ga >= 3) wOver += w;
    if (ga === 0) wCs += w;
  });
  return {
    n: matches.length,
    win_rate: wWin / wSum,
    draw_rate: wDraw / wSum,
    loss_rate: wLoss / wSum,
    gf_avg: wGf / wSum,
    ga_avg: wGa / wSum,
    btts_rate: wBtts / wSum,
    over25_rate: wOver / wSum,
    clean_sheet_rate: wCs / wSum,
    last_ts: lastTs,
  };
}

function findStanding(standings, teamName) {
  if (!standings || !teamName) return null;
  const key = teamName.toLowerCase().trim();
  if (standings[key]) return standings[key];
  for (const [k, v] of Object.entries(standings)) {
    if (key.includes(k) || k.includes(key)) return v;
  }
  return null;
}

export function analyzeCalcioMatch(match, h2hData, standings = null) {
  const hAll = ewmaTeamMetrics(h2hData.home_all);
  const aAll = ewmaTeamMetrics(h2hData.away_all);
  const hVen = ewmaTeamMetrics(h2hData.home_venue);
  const aVen = ewmaTeamMetrics(h2hData.away_venue);

  const hw = hVen.n >= 3 ? 0.45 : 0.2;
  const aw = aVen.n >= 3 ? 0.45 : 0.2;

  const hWr = 0.80 * ((1 - hw) * hAll.win_rate + hw * hVen.win_rate) + 0.20 * 0.38;
  const hDr = 0.60 * ((1 - hw) * hAll.draw_rate + hw * hVen.draw_rate) + 0.40 * 0.27;
  const hGf = 0.82 * ((1 - hw) * hAll.gf_avg + hw * hVen.gf_avg) + 0.18 * 1.30;
  const hGa = 0.82 * ((1 - hw) * hAll.ga_avg + hw * hVen.ga_avg) + 0.18 * 1.25;

  const aWr = 0.80 * ((1 - aw) * aAll.win_rate + aw * aVen.win_rate) + 0.20 * 0.34;
  const aDr = 0.60 * ((1 - aw) * aAll.draw_rate + aw * aVen.draw_rate) + 0.40 * 0.27;
  const aGf = 0.82 * ((1 - aw) * aAll.gf_avg + aw * aVen.gf_avg) + 0.18 * 1.20;
  const aGa = 0.82 * ((1 - aw) * aAll.ga_avg + aw * aVen.ga_avg) + 0.18 * 1.30;

  let hPower = (hWr * 3 + hDr) / 3 + 0.11 * (hGf - hGa);
  let aPower = (aWr * 3 + aDr) / 3 + 0.11 * (aGf - aGa);

  const hSt = findStanding(standings, match.home_name);
  const aSt = findStanding(standings, match.away_name);
  if (hSt && aSt && hSt.played >= 4 && aSt.played >= 4) {
    const hPpg = hSt.pts / hSt.played / 3;
    const aPpg = aSt.pts / aSt.played / 3;
    const hGd = (hSt.gf - hSt.ga) / hSt.played;
    const aGd = (aSt.gf - aSt.ga) / aSt.played;
    hPower = 0.68 * hPower + 0.32 * (hPpg + 0.09 * hGd);
    aPower = 0.68 * aPower + 0.32 * (aPpg + 0.09 * aGd);
  }

  const h2hList = h2hData.h2h || [];
  let h2hBonus = 0;
  if (h2hList.length >= 2) {
    const slice = h2hList.slice(0, 6);
    const sc = slice.reduce((acc, g) => acc + (g.res === "w" ? 1 : g.res === "l" ? -1 : 0), 0);
    h2hBonus = 0.06 * (sc / slice.length);
  }

  const nowTs = match.match_ts || Math.floor(Date.now() / 1000);
  const hRestDays = hAll.last_ts > 0 ? Math.max(1, (nowTs - hAll.last_ts) / 86400) : 6;
  const aRestDays = aAll.last_ts > 0 ? Math.max(1, (nowTs - aAll.last_ts) / 86400) : 6;
  let fatigueAdj = 0;
  if (hRestDays <= 3.2 && aRestDays >= 5.5) fatigueAdj -= 0.03;
  else if (aRestDays <= 3.2 && hRestDays >= 5.5) fatigueAdj += 0.03;

  const diff = hPower - aPower + 0.075 + h2hBonus + fatigueAdj;
  const scale = 1.70;
  const thetaH = Math.exp(scale * diff * 0.5);
  const thetaA = Math.exp(-scale * diff * 0.5);

  const avgDraw = Math.max(0.21, Math.min(0.35, 0.55 * 0.27 + 0.45 * (0.5 * (hDr + aDr))));
  const nu = (2 * avgDraw) / Math.max(0.05, 1 - avgDraw);
  const denom = thetaH + thetaA + nu * Math.sqrt(thetaH * thetaA);
  const p1 = thetaH / denom;
  const px = (nu * Math.sqrt(thetaH * thetaA)) / denom;
  const p2 = thetaA / denom;

  const hScores = sigmoid(0.65 * (hGf - 1.15) + 0.45 * (aGa - 1.15) - 0.55 * (aAll.clean_sheet_rate - 0.28) + 0.50);
  const aScores = sigmoid(0.65 * (aGf - 1.05) + 0.45 * (hGa - 1.05) - 0.55 * (hAll.clean_sheet_rate - 0.28) + 0.30);
  const empBtts = 0.5 * (hAll.btts_rate + aAll.btts_rate);
  const pGol = Math.max(0.24, Math.min(0.76, 0.65 * (hScores * aScores) + 0.35 * empBtts));
  const pNogol = 1 - pGol;

  const expectedTempo = 0.5 * (hGf + aGa) + 0.5 * (aGf + hGa);
  const empOver = 0.5 * (hAll.over25_rate + aAll.over25_rate);
  const pOver25 = Math.max(0.22, Math.min(0.76, 0.62 * sigmoid(1.00 * (expectedTempo - 2.60)) + 0.38 * empOver));
  const pUnder25 = 1 - pOver25;

  const sampleQuality = Math.min(1, (Math.min(hAll.n, 12) + Math.min(aAll.n, 12)) / 24);
  const clarity = Math.min(1, Math.max(0, (Math.max(p1, px, p2) - 0.34) / 0.34));
  const confidence = Math.min(85, Math.round(85 * (0.5 * sampleQuality + 0.5 * clarity)));
  const stars = confidence >= 74 ? 5 : confidence >= 60 ? 4 : confidence >= 45 ? 3 : confidence >= 30 ? 2 : 1;

  return {
    sport: "calcio",
    probs: {
      "1": round(p1, 4),
      X: round(px, 4),
      "2": round(p2, 4),
      "1X": round(p1 + px, 4),
      X2: round(px + p2, 4),
      "12": round(p1 + p2, 4),
      GOL: round(pGol, 4),
      NOGOL: round(pNogol, 4),
      OVER_25: round(pOver25, 4),
      UNDER_25: round(pUnder25, 4),
    },
    confidence,
    stars,
    factors: {
      home_samples: hAll.n,
      away_samples: aAll.n,
      home_power: round(hPower, 3),
      away_power: round(aPower, 3),
      home_gf_ewma: round(hGf, 2),
      home_ga_ewma: round(hGa, 2),
      away_gf_ewma: round(aGf, 2),
      away_ga_ewma: round(aGa, 2),
      expected_tempo: round(expectedTempo, 2),
      home_rest_days: round(hRestDays, 1),
      away_rest_days: round(aRestDays, 1),
      h2h_count: h2hList.length,
    },
  };
}

function surfaceEwmaMetrics(matches, targetSurface, decay = 0.88) {
  if (!matches || !matches.length) {
    return { n: 0, n_surf: 0, win_rate: 0.5, set_win_rate: 0.5, surf_win_rate: 0.5, recent_5: [], matches_last_4d: 0 };
  }
  const target = (targetSurface || "Hard").toLowerCase();
  const nowTs = Math.floor(Date.now() / 1000);
  let wTot = 0, wWin = 0, wSv = 0, wSc = 0, sWTot = 0, sWWin = 0, nSurf = 0, matches4d = 0;
  const recent5 = [];

  matches.slice(0, 20).forEach((m, i) => {
    const surf = (m.surface || "Hard").toLowerCase();
    const sameSurf = surf === target || surf.includes(target);
    if (sameSurf) nSurf += 1;

    const w = (decay ** i) * (sameSurf ? 2.2 : 0.65);
    wTot += w;
    if (m.won) wWin += w;
    if (i < 5) recent5.push(m.won ? "W" : "L");

    wSv += w * (m.sets_won || 0);
    wSc += w * (m.sets_lost || 0);

    if (sameSurf) {
      const ws = decay ** i;
      sWTot += ws;
      if (m.won) sWWin += ws;
    }
    if ((m.ts || 0) > 0 && nowTs - m.ts <= 4 * 86400) matches4d += 1;
  });

  const setTot = wSv + wSc;
  const winRate = wTot > 0 ? wWin / wTot : 0.5;
  return {
    n: matches.length,
    n_surf: nSurf,
    win_rate: winRate,
    set_win_rate: setTot > 0 ? wSv / setTot : 0.5,
    surf_win_rate: sWTot > 0 ? sWWin / sWTot : winRate,
    recent_5: recent5,
    matches_last_4d: matches4d,
  };
}

export function analyzeTennisMatch(match, h2hData) {
  const surface = match.surface || "Hard";
  const bestOf = Number(match.best_of || 3);
  const p1 = surfaceEwmaMetrics(h2hData.p1_matches, surface);
  const p2 = surfaceEwmaMetrics(h2hData.p2_matches, surface);

  const power1 = 0.5 * p1.win_rate + 0.35 * p1.set_win_rate + 0.15 * p1.surf_win_rate;
  const power2 = 0.5 * p2.win_rate + 0.35 * p2.set_win_rate + 0.15 * p2.surf_win_rate;

  const h2hList = h2hData.h2h || [];
  let h2hAdj = 0;
  if (h2hList.length) {
    const slice = h2hList.slice(0, 6);
    const wSum = slice.reduce((acc, g) => {
      const w = (g.surface || "").toLowerCase() === surface.toLowerCase() ? 1.4 : 0.8;
      return acc + (g.won ? w : -w);
    }, 0);
    h2hAdj = 0.06 * (wSum / slice.length);
  }

  let fatigueAdj = 0;
  if (p1.matches_last_4d >= 3 && p2.matches_last_4d <= 1) fatigueAdj -= 0.035;
  else if (p2.matches_last_4d >= 3 && p1.matches_last_4d <= 1) fatigueAdj += 0.035;

  const pSet1 = Math.max(0.14, Math.min(0.86, sigmoid(3.2 * (power1 - power2 + h2hAdj + fatigueAdj))));
  const q = 1 - pSet1;

  let markov;
  if (bestOf === 5) {
    const p30 = pSet1 ** 3, p31 = 3 * (pSet1 ** 3) * q, p32 = 6 * (pSet1 ** 3) * (q ** 2);
    const p03 = q ** 3, p13 = 3 * (q ** 3) * pSet1, p23 = 6 * (q ** 3) * (pSet1 ** 2);
    markov = {
      p1: p30 + p31 + p32,
      p2: p03 + p13 + p23,
      set_betting: { "3-0": p30, "3-1": p31, "3-2": p32, "0-3": p03, "1-3": p13, "2-3": p23 },
      over25_sets: 1 - (p30 + p03),
      under25_sets: p30 + p03,
    };
  } else {
    const p20 = pSet1 * pSet1, p21 = 2 * pSet1 * pSet1 * q;
    const p02 = q * q, p12 = 2 * q * q * pSet1;
    markov = {
      p1: p20 + p21,
      p2: p02 + p12,
      set_betting: { "2-0": p20, "2-1": p21, "0-2": p02, "1-2": p12 },
      over25_sets: p21 + p12,
      under25_sets: p20 + p02,
    };
  }

  const sampleQuality = Math.min(1, (Math.min(p1.n, 12) + Math.min(p2.n, 12)) / 24);
  const surfQuality = Math.min(1, (Math.min(p1.n_surf, 5) + Math.min(p2.n_surf, 5)) / 10);
  const clarity = Math.min(1, Math.abs(markov.p1 - 0.5) / 0.35);
  const confidence = Math.min(88, Math.round(88 * (0.35 * sampleQuality + 0.2 * surfQuality + 0.45 * clarity)));
  const stars = confidence >= 75 ? 5 : confidence >= 60 ? 4 : confidence >= 45 ? 3 : confidence >= 30 ? 2 : 1;

  return {
    sport: "tennis",
    surface,
    best_of: bestOf,
    probs: {
      "1": round(markov.p1, 4),
      "2": round(markov.p2, 4),
      OVER_25_SETS: round(markov.over25_sets, 4),
      UNDER_25_SETS: round(markov.under25_sets, 4),
      set_betting: Object.fromEntries(Object.entries(markov.set_betting).map(([k, v]) => [k, round(v, 4)])),
    },
    confidence,
    stars,
    factors: {
      p1_samples: p1.n,
      p2_samples: p2.n,
      p1_surf_samples: p1.n_surf,
      p2_surf_samples: p2.n_surf,
      p1_power: round(power1, 3),
      p2_power: round(power2, 3),
      p_set_1: round(pSet1, 3),
      p1_recent5: p1.recent_5,
      p2_recent5: p2.recent_5,
      p1_matches_4d: p1.matches_last_4d,
      p2_matches_4d: p2.matches_last_4d,
      h2h_count: h2hList.length,
    },
  };
}

function toOdd(prob, margin = 0) {
  const p = Math.max(0.01, Math.min(0.99, prob));
  return round(Math.max(1.01, 1 / (p * (1 + margin))), 2);
}

export function buildQuotistaOutput(analysis, marginPct = 0) {
  const margin = Math.max(0, Math.min(0.15, marginPct / 100));
  const { sport, probs } = analysis;

  if (sport === "calcio") {
    const picchetto_pct = {
      "1": round(probs["1"] * 100, 1),
      X: round(probs.X * 100, 1),
      "2": round(probs["2"] * 100, 1),
      "1X": round(probs["1X"] * 100, 1),
      X2: round(probs.X2 * 100, 1),
      GOL: round(probs.GOL * 100, 1),
      NOGOL: round(probs.NOGOL * 100, 1),
      OVER_25: round(probs.OVER_25 * 100, 1),
      UNDER_25: round(probs.UNDER_25 * 100, 1),
    };
    const quote_personali = Object.fromEntries(
      Object.entries(picchetto_pct).map(([k, v]) => [k, toOdd(v / 100, margin)])
    );

    let pronoMain, pronoProb, pronoOdd;
    if (probs["1"] >= 0.5) {
      pronoMain = "1"; pronoProb = picchetto_pct["1"]; pronoOdd = quote_personali["1"];
    } else if (probs["2"] >= 0.5) {
      pronoMain = "2"; pronoProb = picchetto_pct["2"]; pronoOdd = quote_personali["2"];
    } else if (probs["1"] + probs.X >= probs.X + probs["2"]) {
      pronoMain = "1X"; pronoProb = picchetto_pct["1X"]; pronoOdd = quote_personali["1X"];
    } else {
      pronoMain = "X2"; pronoProb = picchetto_pct.X2; pronoOdd = quote_personali.X2;
    }

    const secBest = [
      ["GOL", picchetto_pct.GOL, quote_personali.GOL],
      ["NOGOL", picchetto_pct.NOGOL, quote_personali.NOGOL],
      ["OVER 2.5", picchetto_pct.OVER_25, quote_personali.OVER_25],
      ["UNDER 2.5", picchetto_pct.UNDER_25, quote_personali.UNDER_25],
    ].sort((a, b) => b[1] - a[1])[0];

    return {
      ...analysis,
      margin_pct: marginPct,
      picchetto_pct,
      quote_personali,
      pronostico: {
        principale: pronoMain,
        principale_pct: pronoProb,
        principale_quota: pronoOdd,
        secondario: secBest[0],
        secondario_pct: secBest[1],
        secondario_quota: secBest[2],
      },
    };
  }

  const picchetto_pct = {
    "1": round(probs["1"] * 100, 1),
    "2": round(probs["2"] * 100, 1),
    OVER_25_SETS: round(probs.OVER_25_SETS * 100, 1),
    UNDER_25_SETS: round(probs.UNDER_25_SETS * 100, 1),
    set_betting: Object.fromEntries(Object.entries(probs.set_betting).map(([k, v]) => [k, round(v * 100, 1)])),
  };
  const quote_personali = {
    "1": toOdd(probs["1"], margin),
    "2": toOdd(probs["2"], margin),
    OVER_25_SETS: toOdd(probs.OVER_25_SETS, margin),
    UNDER_25_SETS: toOdd(probs.UNDER_25_SETS, margin),
    set_betting: Object.fromEntries(Object.entries(probs.set_betting).map(([k, v]) => [k, toOdd(v, margin)])),
  };

  const p1Wins = probs["1"] >= probs["2"];
  const bestSb = Object.entries(picchetto_pct.set_betting).sort((a, b) => b[1] - a[1])[0];

  return {
    ...analysis,
    margin_pct: marginPct,
    picchetto_pct,
    quote_personali,
    pronostico: {
      principale: p1Wins ? "1" : "2",
      principale_pct: p1Wins ? picchetto_pct["1"] : picchetto_pct["2"],
      principale_quota: p1Wins ? quote_personali["1"] : quote_personali["2"],
      secondario: `Set ${bestSb[0]}`,
      secondario_pct: bestSb[1],
      secondario_quota: quote_personali.set_betting[bestSb[0]],
    },
  };
}
