import { isCalcioLeagueAllowed, isTennisTournamentAllowed } from "./leagues.mjs";

// MATCH MATRIX - Connettore Flashscore Ninja Puro (Zero Bookmaker)
const SOURCER = "flashscore.ninja/5/";
const TIMEZONE = "2";
const SIGN = "SW9D1eZo";
const SEP1 = "\u00ac"; // ¬
const SEP2 = "\u00f7"; // ÷

const HEADERS = {
  "X-Fsign": SIGN,
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  Accept: "*/*",
  Referer: "https://www.flashscore.com/",
};

async function fetchFeed(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { headers: HEADERS, signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseRow(row) {
  const f = {};
  for (const part of row.split(SEP1)) {
    const idx = part.indexOf(SEP2);
    if (idx !== -1) {
      f[part.slice(0, idx)] = part.slice(idx + 1);
    }
  }
  return f;
}

function safeInt(val, def = 0) {
  const n = parseInt(val, 10);
  return Number.isFinite(n) ? n : def;
}

function cleanName(name) {
  return (name || "").replace(/\s*\([A-Za-z0-9]+\)\s*$/, "").trim();
}

function dayzoneDate(dayzone) {
  const now = new Date(Date.now() + Number(TIMEZONE) * 3600 * 1000 + dayzone * 86400 * 1000);
  return now.toISOString().slice(0, 10);
}

function formatTimeFromTs(ts) {
  if (!ts || ts <= 0) return "";
  try {
    const d = new Date((ts + Number(TIMEZONE) * 3600) * 1000);
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "";
  }
}

function detectSurface(leagueName) {
  const low = (leagueName || "").toLowerCase();
  if (low.includes("clay") || low.includes("terra")) return "Clay";
  if (low.includes("grass") || low.includes("erba")) return "Grass";
  if (low.includes("indoor")) return "Indoor";
  if (low.includes("hard") || low.includes("cemento")) return "Hard";
  return "Hard";
}

function detectCircuit(leagueName) {
  const up = (leagueName || "").toUpperCase();
  if (up.includes("CHALLENGER")) return "CHALLENGER";
  if (up.includes("WTA")) return "WTA";
  if (up.includes("ATP")) return "ATP";
  if (up.includes("ITF")) return "ITF";
  if (up.includes("DAVIS") || up.includes("UNITED CUP") || up.includes("BILLIE")) return "INT";
  return "ALTRO";
}

export async function fetchCalcioSchedule(dayzone = 0) {
  const url = `https://global.${SOURCER}x/feed/f_1_${dayzone}_${TIMEZONE}_it_1_`;
  const matches = [];
  const targetDate = dayzoneDate(dayzone);

  try {
    const raw = await fetchFeed(url);
    let currCountry = "";
    let currLeague = "Generale";
    let currStageId = "";

    for (const row of raw.split("~")) {
      const f = parseRow(row);
      if ("ZY" in f) currCountry = f.ZY;
      if ("ZA" in f) {
        currLeague = f.ZA;
        if (currCountry && !currLeague.toLowerCase().startsWith(currCountry.toLowerCase())) {
          currLeague = `${currCountry}: ${currLeague}`;
        }
      }
      if ("ZC" in f) currStageId = f.ZC;
      if ("AA" in f) {
        if (!isCalcioLeagueAllowed(currCountry, currLeague)) continue;
      } else {
        continue;
      }

      const mid = f.AA;
      const home = cleanName(f.AE || f.FH || f.CX || "Casa");
      const away = cleanName(f.AF || f.FK || f.CO || "Ospite");
      const matchTs = safeInt(f.AD, 0);
      const matchTime = formatTimeFromTs(matchTs);
      const statusCode = f.AC || "1";

      const scoreH = f.AG !== undefined && /^\d+$/.test(String(f.AG)) ? String(f.AG) : "";
      const scoreA = f.AH !== undefined && /^\d+$/.test(String(f.AH)) ? String(f.AH) : "";

      let status = "DA GIOCARE";
      if (["3", "10", "11", "12", "13"].includes(statusCode) || (scoreH !== "" && scoreA !== "" && !["1", "2", "6", "7", "8", "9"].includes(statusCode))) {
        status = "FINITA";
      } else if (["2", "6", "7", "8", "9"].includes(statusCode)) {
        status = "IN CORSO";
      } else if (["4", "5"].includes(statusCode)) {
        status = "RINVIATA";
      }

      if (status === "FINITA") continue;

      matches.push({
        id: mid,
        sport: "calcio",
        dayzone,
        source_order: matches.length,
        match_date: targetDate,
        match_time: matchTime,
        match_ts: matchTs,
        league: currLeague,
        country_or_circuit: currCountry,
        surface: "",
        best_of: 0,
        stage_id: currStageId,
        home_name: home,
        away_name: away,
        status,
        score_home: scoreH,
        score_away: scoreA,
        analyzed: 0,
        analysis: null,
      });
    }
  } catch (e) {
    console.error("[FLASHSCORE CALCIO]", e);
  }
  return matches;
}

export async function fetchTennisSchedule(dayzone = 0) {
  const url = `https://global.${SOURCER}x/feed/f_2_${dayzone}_${TIMEZONE}_en_1_`;
  const matches = [];
  const targetDate = dayzoneDate(dayzone);

  try {
    const raw = await fetchFeed(url);
    let currLeague = "Tennis";
    let currSurface = "Hard";
    let currCircuit = "ALTRO";

    for (const row of raw.split("~")) {
      const f = parseRow(row);
      if ("ZA" in f) {
        currLeague = f.ZA;
        currSurface = detectSurface(currLeague);
        currCircuit = detectCircuit(currLeague);
      }
      if (!("AA" in f)) continue;

      if (!isTennisTournamentAllowed(currLeague, f.AE || "", f.AF || "")) {
        continue;
      }

      const mid = f.AA;
      const p1 = cleanName(f.AE || f.FH || "Player 1");
      const p2 = cleanName(f.AF || f.FK || "Player 2");
      const matchTs = safeInt(f.AD, 0);
      const matchTime = formatTimeFromTs(matchTs);
      const statusCode = f.AC || "1";

      const scoreH = f.AG !== undefined && /^\d+$/.test(String(f.AG)) ? String(f.AG) : "";
      const scoreA = f.AH !== undefined && /^\d+$/.test(String(f.AH)) ? String(f.AH) : "";

      let status = "DA GIOCARE";
      if (["3", "10", "11", "12", "13"].includes(statusCode)) status = "FINITA";
      else if (["2", "6", "7", "8", "9"].includes(statusCode)) status = "IN CORSO";
      else if (["4", "5"].includes(statusCode)) status = "RINVIATA";

      if (status === "FINITA") continue;

      const upL = currLeague.toUpperCase();
      const isGs = ["AUSTRALIAN OPEN", "FRENCH OPEN", "ROLAND GARROS", "WIMBLEDON", "US OPEN"].some((g) => upL.includes(g));
      const bestOf = isGs && upL.includes("ATP") ? 5 : 3;

      matches.push({
        id: mid,
        sport: "tennis",
        dayzone,
        source_order: matches.length,
        match_date: targetDate,
        match_time: matchTime,
        match_ts: matchTs,
        league: currLeague,
        country_or_circuit: currCircuit,
        surface: currSurface,
        best_of: bestOf,
        stage_id: "",
        home_name: p1,
        away_name: p2,
        status,
        score_home: scoreH,
        score_away: scoreA,
        analyzed: 0,
        analysis: null,
      });
    }
  } catch (e) {
    console.error("[FLASHSCORE TENNIS]", e);
  }
  return matches;
}

export async function fetchCalcioH2h(matchId) {
  const url = `https://global.${SOURCER}x/feed/df_hh_1_${matchId}_it_1_`;
  const res = { home_all: [], away_all: [], home_venue: [], away_venue: [], h2h: [] };
  try {
    const raw = await fetchFeed(url, 8000);
    if (raw.length < 50) return res;

    let currSec = -1;
    const secMatches = {};
    for (const row of raw.split("~")) {
      const f = parseRow(row);
      if ("KB" in f) {
        currSec += 1;
        secMatches[currSec] = [];
      } else if (currSec >= 0 && "KP" in f) {
        const scoreStr = f.KL || "";
        if (!scoreStr.includes(":")) continue;
        const parts = scoreStr.split(":");
        const gh = parseInt(parts[0], 10);
        const gaRaw = parseInt(parts[1], 10);
        if (!Number.isFinite(gh) || !Number.isFinite(gaRaw)) continue;

        const isHome = (f.KS || "").toLowerCase() === "home";
        const gf = isHome ? gh : gaRaw;
        const ga = isHome ? gaRaw : gh;
        let wis = (f.WIS || "").toLowerCase();
        if (!["w", "d", "l"].includes(wis)) {
          wis = gf > ga ? "w" : gf === ga ? "d" : "l";
        }
        secMatches[currSec].push({
          id: f.KP || "",
          league: f.KF || "",
          ts: safeInt(f.KC, 0),
          is_home: isHome,
          gf,
          ga,
          res: wis,
        });
      }
    }

    res.home_all = secMatches[0] || [];
    res.away_all = secMatches[1] || [];
    if (secMatches[2]?.length) res.h2h = secMatches[2];
    if (secMatches[3]?.length) res.home_venue = secMatches[3];
    if (secMatches[5]?.length) res.away_venue = secMatches[5];
    if (!res.home_venue.length) res.home_venue = res.home_all.filter((m) => m.is_home);
    if (!res.away_venue.length) res.away_venue = res.away_all.filter((m) => !m.is_home);
  } catch (e) {
    console.error(`[CALCIO H2H] ${matchId}:`, e);
  }
  return res;
}

export async function fetchCalcioStandings(stageId) {
  if (!stageId) return {};
  const url = `https://global.${SOURCER}x/feed/df_to_1_${stageId}_1`;
  const standings = {};
  try {
    const raw = await fetchFeed(url, 8000);
    for (const row of raw.split("~")) {
      const f = parseRow(row);
      if ("TN" in f) {
        const team = cleanName(f.TN).toLowerCase();
        const tg = f.TG || "0:0";
        const [gfStr, gaStr] = tg.includes(":") ? tg.split(":") : ["0", "0"];
        standings[team] = {
          rank: safeInt(f.TR, 0),
          played: safeInt(f.TP, 0),
          wins: safeInt(f.TW, 0),
          draws: safeInt(f.TD, 0),
          losses: safeInt(f.TL, 0),
          gf: safeInt(gfStr, 0),
          ga: safeInt(gaStr, 0),
          pts: safeInt(f.TPO, 0),
        };
      }
    }
  } catch {
    // ignore
  }
  return standings;
}

export async function fetchTennisH2h(matchId, g1Name = "", g2Name = "") {
  const url = `https://global.${SOURCER}x/feed/df_hh_1_${matchId}`;
  const res = { p1_matches: [], p2_matches: [], h2h: [] };
  try {
    const raw = await fetchFeed(url, 8000);
    if (raw.length < 80) return res;

    const g1Last = g1Name ? g1Name.split(" ").pop().toLowerCase() : "";
    const g2Last = g2Name ? g2Name.split(" ").pop().toLowerCase() : "";
    let currTarget = null;

    for (const row of raw.split("~")) {
      const f = parseRow(row);
      if ("KB" in f) {
        const kb = f.KB.toLowerCase();
        if (kb.includes("last matches")) {
          if (g1Last && kb.includes(g1Last)) currTarget = "p1";
          else if (g2Last && kb.includes(g2Last)) currTarget = "p2";
          else if (currTarget === null) currTarget = "p1";
          else if (currTarget === "p1") currTarget = "p2";
        } else if (kb.includes("head-to-head") || kb.includes("scontri")) {
          currTarget = "h2h";
        }
      }
      if ("WIS" in f && ["p1", "p2", "h2h"].includes(currTarget)) {
        const wis = (f.WIS || "").toLowerCase();
        const ku = safeInt(f.KU, 0);
        const kt = safeInt(f.KT, 0);
        const sv = wis === "w" ? Math.max(ku, kt) : Math.min(ku, kt);
        const sc = wis === "w" ? Math.min(ku, kt) : Math.max(ku, kt);
        const item = {
          surface: detectSurface(f.KD || ""),
          won: wis === "w",
          sets_won: sv,
          sets_lost: sc,
          ts: safeInt(f.KC, 0),
          tournament: f.KF || "",
        };
        if (currTarget === "p1") res.p1_matches.push(item);
        else if (currTarget === "p2") res.p2_matches.push(item);
        else res.h2h.push(item);
      }
    }
  } catch (e) {
    console.error(`[TENNIS H2H] ${matchId}:`, e);
  }
  return res;
}
