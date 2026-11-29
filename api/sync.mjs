import { fetchCalcioSchedule, fetchTennisSchedule } from "./_lib/flashscore.mjs";

export async function POST(request) {
  const url = new URL(request.url);
  const sport = url.searchParams.get("sport") === "tennis" ? "tennis" : "calcio";
  const dayzone = Math.max(-2, Math.min(2, parseInt(url.searchParams.get("dayzone") || "0", 10) || 0));

  const matches =
    sport === "calcio" ? await fetchCalcioSchedule(dayzone) : await fetchTennisSchedule(dayzone);

  return Response.json({
    sport,
    dayzone,
    synced: matches.length,
    matches,
  });
}

export async function GET(request) {
  return POST(request);
}
