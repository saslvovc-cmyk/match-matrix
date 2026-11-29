import {
  fetchCalcioH2h,
  fetchCalcioStandings,
  fetchTennisH2h,
} from "../_lib/flashscore.mjs";
import {
  analyzeCalcioMatch,
  analyzeTennisMatch,
  buildQuotistaOutput,
} from "../_lib/models.mjs";

export async function POST(request) {
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const matchId = parts[parts.length - 1];
  if (!matchId || matchId === "analyze") {
    return Response.json({ error: "match_id mancante" }, { status: 400 });
  }

  let match = {};
  try {
    match = await request.json();
  } catch {
    match = {};
  }

  const marginPct = parseFloat(url.searchParams.get("margin_pct") || match.margin_pct || "0") || 0;
  const sport = match.sport === "tennis" ? "tennis" : "calcio";

  let rawAnalysis;
  if (sport === "calcio") {
    const [h2h, standings] = await Promise.all([
      fetchCalcioH2h(matchId),
      match.stage_id ? fetchCalcioStandings(match.stage_id) : Promise.resolve({}),
    ]);
    rawAnalysis = analyzeCalcioMatch(match, h2h, standings);
  } else {
    const h2h = await fetchTennisH2h(matchId, match.home_name || "", match.away_name || "");
    rawAnalysis = analyzeTennisMatch(match, h2h);
  }

  return Response.json({
    ...match,
    id: matchId,
    sport,
    analyzed: 1,
    analysis: buildQuotistaOutput(rawAnalysis, marginPct),
  });
}
