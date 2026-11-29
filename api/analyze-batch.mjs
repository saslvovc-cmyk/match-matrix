import {
  fetchCalcioH2h,
  fetchCalcioStandings,
  fetchTennisH2h,
} from "./_lib/flashscore.mjs";
import {
  analyzeCalcioMatch,
  analyzeTennisMatch,
  buildQuotistaOutput,
} from "./_lib/models.mjs";

async function runPool(items, concurrency, fn) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try {
        results[i] = await fn(items[i]);
      } catch (e) {
        console.error("[BATCH ITEM]", e);
        results[i] = items[i];
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSON non valido" }, { status: 400 });
  }

  const targets = Array.isArray(body.targets) ? body.targets.slice(0, 25) : [];
  const marginPct = parseFloat(body.margin_pct || "0") || 0;
  const standingsCache = new Map();

  let analyzedCount = 0;
  const updated = await runPool(targets, 6, async (m) => {
    let rawAnalysis;
    if (m.sport === "calcio") {
      let standings = {};
      if (m.stage_id) {
        if (standingsCache.has(m.stage_id)) {
          standings = standingsCache.get(m.stage_id);
        } else {
          standings = await fetchCalcioStandings(m.stage_id);
          standingsCache.set(m.stage_id, standings);
        }
      }
      const h2h = await fetchCalcioH2h(m.id);
      rawAnalysis = analyzeCalcioMatch(m, h2h, standings);
    } else {
      const h2h = await fetchTennisH2h(m.id, m.home_name || "", m.away_name || "");
      rawAnalysis = analyzeTennisMatch(m, h2h);
    }
    analyzedCount += 1;
    return {
      ...m,
      analyzed: 1,
      analysis: buildQuotistaOutput(rawAnalysis, marginPct),
    };
  });

  return Response.json({ analyzed: analyzedCount, updated });
}
