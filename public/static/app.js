const state = {
  sport: "calcio",
  dayzone: 0,
  matches: [],
  marginPct: 0,
};

const els = {
  sportTabs: document.getElementById("sportTabs"),
  dayTabs: document.getElementById("dayTabs"),
  searchInput: document.getElementById("searchInput"),
  leagueFilter: document.getElementById("leagueFilter"),
  starsFilter: document.getElementById("starsFilter"),
  sortMode: document.getElementById("sortMode"),
  viewMode: document.getElementById("viewMode"),
  onlyAnalyzed: document.getElementById("onlyAnalyzed"),
  btnSync: document.getElementById("btnSync"),
  btnAnalyzeBatch: document.getElementById("btnAnalyzeBatch"),
  marginSelect: document.getElementById("marginSelect"),
  statusBanner: document.getElementById("statusBanner"),
  container: document.getElementById("matchesContainer"),
  modal: document.getElementById("detailModal"),
  modalLeague: document.getElementById("modalLeague"),
  modalTitle: document.getElementById("modalTitle"),
  modalBody: document.getElementById("modalBody"),
  closeModal: document.getElementById("closeModal"),
};

function cacheKey(sport, dayzone) {
  return `mm_matches_${sport}_${dayzone}`;
}

function getTodayStr() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
}

function loadAnalyzedMap() {
  try {
    return JSON.parse(localStorage.getItem("mm_analyzed_map") || "{}");
  } catch {
    return {};
  }
}

function saveAnalyzedEntry(matchId, analysis) {
  try {
    const map = loadAnalyzedMap();
    if (analysis) map[matchId] = analysis;
    else delete map[matchId];
    localStorage.setItem("mm_analyzed_map", JSON.stringify(map));
  } catch {}
}

function applyAnalyzedMap(list) {
  const map = loadAnalyzedMap();
  return (list || []).map((m) => {
    if (!m.analyzed && map[m.id]) {
      return { ...m, analyzed: 1, analysis: map[m.id] };
    }
    return m;
  });
}

function saveMatchesCache() {
  try {
    localStorage.setItem(
      cacheKey(state.sport, state.dayzone),
      JSON.stringify({ savedDate: getTodayStr(), matches: state.matches })
    );
  } catch {}
}

function loadMatchesCache() {
  try {
    const raw = localStorage.getItem(cacheKey(state.sport, state.dayzone));
    if (!raw) return { matches: [], isFresh: false };
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { matches: applyAnalyzedMap(parsed), isFresh: parsed.length > 0 };
    }
    const isFresh = parsed.savedDate === getTodayStr() && Array.isArray(parsed.matches) && parsed.matches.length > 0;
    return { matches: applyAnalyzedMap(parsed.matches || []), isFresh };
  } catch {
    return { matches: [], isFresh: false };
  }
}

function showBanner(msg, timeoutMs = 4000) {
  els.statusBanner.textContent = msg;
  els.statusBanner.classList.remove("hidden");
  if (timeoutMs > 0) {
    setTimeout(() => els.statusBanner.classList.add("hidden"), timeoutMs);
  }
}

async function apiFetch(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function loadSettings() {
  const localM = localStorage.getItem("mm_margin_pct");
  if (localM !== null) {
    state.marginPct = Number(localM) || 0;
    els.marginSelect.value = String(state.marginPct);
  }
  const savedOnly = localStorage.getItem("mm_only_analyzed");
  if (savedOnly === "1") els.onlyAnalyzed.checked = true;
  const savedView = localStorage.getItem("mm_view_mode");
  if (savedView) els.viewMode.value = savedView;
  const savedSort = localStorage.getItem("mm_sort_mode");
  if (savedSort) els.sortMode.value = savedSort;

  try {
    const data = await apiFetch("/api/settings");
    state.marginPct = data.margin_pct || 0;
    els.marginSelect.value = String(state.marginPct);
  } catch {}
}

async function loadMatches() {
  // Prova prima dal backend locale (se presente), altrimenti usa cache localStorage (Vercel)
  try {
    const data = await apiFetch(`/api/matches?sport=${state.sport}&dayzone=${state.dayzone}`);
    state.matches = applyAnalyzedMap(data.matches || []);
    if (state.matches.length > 0) {
      saveMatchesCache();
      renderMatches();
      return;
    }
    // Se il DB locale per questo sport/giorno è vuoto, scarica in automatico una volta
    await syncSchedule();
    return;
  } catch {
    const cached = loadMatchesCache();
    if (cached.isFresh) {
      state.matches = cached.matches;
      renderMatches();
    } else {
      // Prima apertura o giorno nuovo: scarica automaticamente senza dover cliccare
      await syncSchedule();
    }
  }
}

async function syncSchedule() {
  els.btnSync.disabled = true;
  showBanner("Scaricamento palinsesto puro da Flashscore (zero bookmaker)...", 0);
  try {
    const data = await apiFetch(`/api/sync?sport=${state.sport}&dayzone=${state.dayzone}`, { method: "POST" });
    const prevMap = new Map(state.matches.map((m) => [m.id, m]));
    state.matches = applyAnalyzedMap(
      (data.matches || []).map((m) => {
        const old = prevMap.get(m.id);
        return old && old.analyzed && !m.analyzed ? { ...m, analyzed: 1, analysis: old.analysis } : m;
      })
    );
    saveMatchesCache();
    renderMatches();
    showBanner(`Palinsesto aggiornato: ${data.synced} incontri caricati.`);
  } catch (e) {
    showBanner("Errore aggiornamento palinsesto: " + e.message);
  } finally {
    els.btnSync.disabled = false;
  }
}

async function analyzeBatch() {
  els.btnAnalyzeBatch.disabled = true;
  const targets = state.matches.filter((m) => !m.analyzed && m.status !== "FINITA").slice(0, 25);
  if (!targets.length) {
    showBanner("Nessuna gara da analizzare (aggiorna il palinsesto o ricalcola singolarmente).");
    els.btnAnalyzeBatch.disabled = false;
    return;
  }
  showBanner(`Analisi in corso per ${targets.length} incontri con motore matematico puro...`, 0);
  try {
    const data = await apiFetch("/api/analyze-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sport: state.sport,
        dayzone: state.dayzone,
        match_ids: targets.map((t) => t.id),
        targets,
        limit: 25,
        margin_pct: state.marginPct,
      }),
    });
    if (Array.isArray(data.matches)) {
      state.matches = data.matches;
    } else if (Array.isArray(data.updated)) {
      const updMap = new Map(data.updated.map((u) => [u.id, u]));
      state.matches = state.matches.map((m) => updMap.get(m.id) || m);
    }
    state.matches.forEach((m) => {
      if (m.analyzed && m.analysis) saveAnalyzedEntry(m.id, m.analysis);
    });
    saveMatchesCache();
    renderMatches();
    showBanner(`Analisi completata per ${data.analyzed} incontri.`);
  } catch (e) {
    showBanner("Errore analisi batch: " + e.message);
  } finally {
    els.btnAnalyzeBatch.disabled = false;
  }
}

async function analyzeOne(matchId, btnEl) {
  if (btnEl) btnEl.disabled = true;
  const matchObj = state.matches.find((m) => m.id === matchId) || { id: matchId, sport: state.sport };
  try {
    const updated = await apiFetch(`/api/analyze/${matchId}?margin_pct=${state.marginPct}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(matchObj),
    });
    const idx = state.matches.findIndex((m) => m.id === matchId);
    if (idx !== -1) state.matches[idx] = updated;
    if (updated.analyzed && updated.analysis) saveAnalyzedEntry(matchId, updated.analysis);
    saveMatchesCache();
    renderMatches();
  } catch (e) {
    showBanner("Errore analisi match: " + e.message);
  } finally {
    if (btnEl) btnEl.disabled = false;
  }
}

function renderStars(n) {
  return "★".repeat(n || 0) + "☆".repeat(Math.max(0, 5 - (n || 0)));
}

async function removeMatch(matchId) {
  state.matches = state.matches.filter((m) => m.id !== matchId);
  saveMatchesCache();
  renderMatches();
  try {
    await apiFetch("/api/remove-match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: matchId, sport: state.sport, dayzone: state.dayzone }),
    });
  } catch {}
}

async function clearAnalysis(matchId) {
  saveAnalyzedEntry(matchId, null);
  const idx = state.matches.findIndex((m) => m.id === matchId);
  if (idx !== -1) {
    state.matches[idx] = { ...state.matches[idx], analyzed: 0, analysis: null };
    saveMatchesCache();
    renderMatches();
  }
  try {
    await apiFetch("/api/clear-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: matchId, sport: state.sport, dayzone: state.dayzone }),
    });
  } catch {}
}

function populateLeagueFilter() {
  const prev = els.leagueFilter.value;
  const seen = new Set();
  const leagues = [];
  for (const m of state.matches) {
    if (m.status === "FINITA") continue;
    const lg = m.league || "";
    if (lg && !seen.has(lg)) {
      seen.add(lg);
      leagues.push(lg);
    }
  }
  els.leagueFilter.innerHTML = `<option value="">Tutti i campionati / tornei (${leagues.length})</option>` +
    leagues.map((lg) => `<option value="${lg.replace(/"/g, "&quot;")}">${lg}</option>`).join("");
  if (prev && seen.has(prev)) els.leagueFilter.value = prev;
}

function renderMatches() {
  populateLeagueFilter();
  const q = els.searchInput.value.trim().toLowerCase();
  const selectedLeague = els.leagueFilter.value;
  const minStars = Number(els.starsFilter.value || 0);
  const onlyAn = els.onlyAnalyzed.checked;
  const sortMode = els.sortMode.value;
  const viewMode = els.viewMode.value;

  const filtered = state.matches
    .filter((m) => {
      if (m.status === "FINITA") return false;
      if (onlyAn && !m.analyzed) return false;
      if (selectedLeague && m.league !== selectedLeague) return false;
      if (minStars > 0 && (!m.analysis || (m.analysis.stars || 0) < minStars)) return false;
      if (q) {
        const hay = `${m.home_name} ${m.away_name} ${m.league} ${m.surface}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortMode === "time") {
        const ta = a.match_ts || 9999999999;
        const tb = b.match_ts || 9999999999;
        if (ta !== tb) return ta - tb;
        return (a.match_time || "99:99").localeCompare(b.match_time || "99:99");
      }
      return (a.source_order ?? 999999) - (b.source_order ?? 999999);
    });

  if (!filtered.length) {
    els.container.className = "matches-grid";
    els.container.innerHTML = `<div class="match-card"><p style="color:var(--muted)">Nessun incontro trovato. Premi <strong>Aggiorna Palinsesto</strong> per scaricare le gare ammesse.</p></div>`;
    return;
  }

  if (viewMode === "excel") {
    els.container.className = "";
    els.container.style.padding = "0 16px";
    const isCalcio = state.sport === "calcio";
    const rowsHtml = filtered
      .map((m) => {
        const a = m.analysis;
        const scoreOrTime = m.score_home !== "" && m.score_away !== "" ? `${m.score_home}-${m.score_away}` : (m.match_time || "--:--");
        const surf = m.surface ? ` (${m.surface})` : "";
        let picCell = `<td class="excel-num" style="color:var(--muted)">-</td>`;
        let quoCell = `<td class="excel-num" style="color:var(--muted)">-</td>`;
        let pronoCell = `<td style="color:var(--muted)">-</td>`;
        let secCell = `<td style="color:var(--muted)">-</td>`;
        let solCell = `<td class="excel-num" style="color:var(--muted)">-</td>`;

        if (a) {
          const pic = a.picchetto_pct;
          const quo = a.quote_personali;
          const pr = a.pronostico;
          if (isCalcio) {
            picCell = `<td class="excel-num">${pic["1"]}% / ${pic["X"]}% / ${pic["2"]}%</td>`;
            quoCell = `<td class="excel-num"><strong>${quo["1"]}</strong> / ${quo["X"]} / <strong>${quo["2"]}</strong></td>`;
          } else {
            picCell = `<td class="excel-num">${pic["1"]}% / ${pic["2"]}%</td>`;
            quoCell = `<td class="excel-num"><strong>${quo["1"]}</strong> / <strong>${quo["2"]}</strong></td>`;
          }
          pronoCell = `<td><span class="prono-pill">${pr.principale} @ ${pr.principale_quota}</span></td>`;
          secCell = `<td>${pr.secondario} @ ${pr.secondario_quota} (${pr.secondario_pct}%)</td>`;
          solCell = `<td class="excel-num"><span class="stars">${renderStars(a.stars)}</span> <small>${a.confidence}%</small></td>`;
        }

        return `
          <tr>
            <td class="excel-num">${scoreOrTime}<br><small style="color:var(--muted)">${m.status}</small></td>
            <td><span class="league-tag" title="${m.league}">${m.league}${surf}</span></td>
            <td><strong>${m.home_name}</strong><br>${m.away_name}</td>
            ${picCell}
            ${quoCell}
            ${pronoCell}
            ${secCell}
            ${solCell}
            <td>
              <div class="excel-actions">
                <button class="xs-btn primary" onclick="analyzeOne('${m.id}', this)">${a ? "↻" : "⚡"}</button>
                ${a ? `<button class="xs-btn" onclick="openDetail('${m.id}')">Dett</button><button class="xs-btn danger" title="Togli da Solo analizzate" onclick="clearAnalysis('${m.id}')">🗑</button>` : ""}
                <button class="xs-btn" title="Rimuovi riga" onclick="removeMatch('${m.id}')">&times;</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    els.container.innerHTML = `
      <div class="excel-wrap">
        <table class="excel-table">
          <thead>
            <tr>
              <th>Ora</th>
              <th>Campionato / Torneo</th>
              <th>Incontro</th>
              <th>Picchetto ${isCalcio ? "1/X/2" : "1/2"}</th>
              <th>Quote Pers.</th>
              <th>Prono</th>
              <th>Secondario</th>
              <th>Solidità</th>
              <th>Azioni</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
    return;
  }

  els.container.className = "matches-grid";
  els.container.style.padding = "";

  els.container.innerHTML = filtered
    .map((m) => {
      const a = m.analysis;
      const scoreText = m.score_home !== "" && m.score_away !== "" ? `${m.score_home} - ${m.score_away}` : m.match_time || "--:--";
      const surfTag = m.surface ? ` • ${m.surface}` : "";

      let analysisHtml = "";
      if (a) {
        const pic = a.picchetto_pct;
        const quo = a.quote_personali;
        const pr = a.pronostico;

        if (m.sport === "calcio") {
          analysisHtml = `
            <div class="picchetto-bar">
              <div class="bar-1" style="width:${pic["1"]}%"></div>
              <div class="bar-x" style="width:${pic["X"]}%"></div>
              <div class="bar-2" style="width:${pic["2"]}%"></div>
            </div>
            <div class="odds-grid">
              <div class="odd-cell"><span class="odd-label">1</span><span class="odd-val">${quo["1"]}</span><span class="odd-pct">${pic["1"]}%</span></div>
              <div class="odd-cell"><span class="odd-label">X</span><span class="odd-val">${quo["X"]}</span><span class="odd-pct">${pic["X"]}%</span></div>
              <div class="odd-cell"><span class="odd-label">2</span><span class="odd-val">${quo["2"]}</span><span class="odd-pct">${pic["2"]}%</span></div>
            </div>
            <div class="prono-footer">
              <span class="prono-pill">Prono: ${pr.principale} @ ${pr.principale_quota} • ${pr.secondario} @ ${pr.secondario_quota}</span>
              <span class="stars" title="Confidenza ${a.confidence}%">${renderStars(a.stars)}</span>
            </div>
          `;
        } else {
          analysisHtml = `
            <div class="picchetto-bar">
              <div class="bar-1" style="width:${pic["1"]}%"></div>
              <div class="bar-2" style="width:${pic["2"]}%"></div>
            </div>
            <div class="odds-grid two-cols">
              <div class="odd-cell"><span class="odd-label">1 (${m.home_name.split(" ").pop()})</span><span class="odd-val">${quo["1"]}</span><span class="odd-pct">${pic["1"]}%</span></div>
              <div class="odd-cell"><span class="odd-label">2 (${m.away_name.split(" ").pop()})</span><span class="odd-val">${quo["2"]}</span><span class="odd-pct">${pic["2"]}%</span></div>
            </div>
            <div class="prono-footer">
              <span class="prono-pill">Prono: ${pr.principale} @ ${pr.principale_quota} • ${pr.secondario} @ ${pr.secondario_quota}</span>
              <span class="stars" title="Confidenza ${a.confidence}%">${renderStars(a.stars)}</span>
            </div>
          `;
        }
      }

      return `
        <article class="match-card">
          <div class="card-top">
            <span class="league-tag">${m.league}${surfTag}</span>
            <span class="card-top-right">
              <span>${m.status}</span>
              <button class="remove-btn" title="Rimuovi dalla lista" onclick="removeMatch('${m.id}')">&times;</button>
            </span>
          </div>
          <div class="teams-row">
            <div class="teams-names">${m.home_name}<br>${m.away_name}</div>
            <div class="score-pill">${scoreText}</div>
          </div>
          ${analysisHtml}
          <div class="card-actions">
            <button class="btn-sm analyze" onclick="analyzeOne('${m.id}', this)">${a ? "↻ Ricalcola" : "⚡ Analizza"}</button>
            ${a ? `<button class="btn-sm" onclick="openDetail('${m.id}')">Dettagli</button><button class="btn-sm danger" onclick="clearAnalysis('${m.id}')">🗑 Elimina</button>` : ""}
          </div>
        </article>
      `;
    })
    .join("");
}

function openDetail(matchId) {
  const m = state.matches.find((x) => x.id === matchId);
  if (!m || !m.analysis) return;
  const a = m.analysis;
  const f = a.factors;
  const pic = a.picchetto_pct;
  const quo = a.quote_personali;

  els.modalLeague.textContent = `${m.league}${m.surface ? " • " + m.surface : ""}`;
  els.modalTitle.textContent = `${m.home_name} vs ${m.away_name}`;

  if (m.sport === "calcio") {
    els.modalBody.innerHTML = `
      <div class="detail-section">
        <h3>Quote Personali & Picchetto Completo</h3>
        <div class="kv-grid">
          <div class="kv-item"><span>1 / X / 2</span><strong>${quo["1"]} / ${quo["X"]} / ${quo["2"]}</strong> (${pic["1"]}% / ${pic["X"]}% / ${pic["2"]}%)</div>
          <div class="kv-item"><span>Doppia Chance 1X / X2</span><strong>${quo["1X"]} / ${quo["X2"]}</strong> (${pic["1X"]}% / ${pic["X2"]}%)</div>
          <div class="kv-item"><span>Gol / NoGol</span><strong>${quo["GOL"]} / ${quo["NOGOL"]}</strong> (${pic["GOL"]}% / ${pic["NOGOL"]}%)</div>
          <div class="kv-item"><span>Over / Under 2.5</span><strong>${quo["OVER_25"]} / ${quo["UNDER_25"]}</strong> (${pic["OVER_25"]}% / ${pic["UNDER_25"]}%)</div>
        </div>
      </div>
      <div class="detail-section">
        <h3>Fattori Puri (Zero Bookmaker)</h3>
        <div class="kv-grid">
          <div class="kv-item"><span>Forza Latente (Casa vs Ospite)</span><strong>${f.home_power} vs ${f.away_power}</strong></div>
          <div class="kv-item"><span>Media Gol EWMA (Casa)</span><strong>${f.home_gf_ewma} fatti / ${f.home_ga_ewma} subiti</strong></div>
          <div class="kv-item"><span>Media Gol EWMA (Ospite)</span><strong>${f.away_gf_ewma} fatti / ${f.away_ga_ewma} subiti</strong></div>
          <div class="kv-item"><span>Giorni Riposo</span><strong>Casa ${f.home_rest_days}gg • Ospite ${f.away_rest_days}gg</strong></div>
          <div class="kv-item"><span>Campione Storico</span><strong>${f.home_samples} vs ${f.away_samples} gare (+${f.h2h_count} H2H)</strong></div>
          <div class="kv-item"><span>Solidità Dati</span><strong>${a.confidence}% (${renderStars(a.stars)})</strong></div>
        </div>
      </div>
    `;
  } else {
    const sbRows = Object.entries(pic.set_betting)
      .map(([k, v]) => `<div class="kv-item"><span>Set ${k}</span><strong>${quo.set_betting[k]}</strong> (${v}%)</div>`)
      .join("");
    els.modalBody.innerHTML = `
      <div class="detail-section">
        <h3>Quote Personali & Set Betting (Markov)</h3>
        <div class="kv-grid">
          <div class="kv-item"><span>Vincente 1 / 2</span><strong>${quo["1"]} / ${quo["2"]}</strong> (${pic["1"]}% / ${pic["2"]}%)</div>
          <div class="kv-item"><span>Over / Under 2.5 Set</span><strong>${quo["OVER_25_SETS"]} / ${quo["UNDER_25_SETS"]}</strong> (${pic["OVER_25_SETS"]}% / ${pic["UNDER_25_SETS"]}%)</div>
          ${sbRows}
        </div>
      </div>
      <div class="detail-section">
        <h3>Fattori Puri (Superficie: ${a.surface})</h3>
        <div class="kv-grid">
          <div class="kv-item"><span>Forza Composita (G1 vs G2)</span><strong>${f.p1_power} vs ${f.p2_power}</strong></div>
          <div class="kv-item"><span>Prob. Singolo Set (G1)</span><strong>${Math.round(f.p_set_1 * 100)}%</strong></div>
          <div class="kv-item"><span>Ultime 5 G1 / G2</span><strong>${(f.p1_recent5 || []).join("")} vs ${(f.p2_recent5 || []).join("")}</strong></div>
          <div class="kv-item"><span>Campione Superficie</span><strong>${f.p1_surf_samples}/${f.p1_samples} vs ${f.p2_surf_samples}/${f.p2_samples}</strong></div>
          <div class="kv-item"><span>Gare ultimi 4gg</span><strong>G1: ${f.p1_matches_4d} • G2: ${f.p2_matches_4d}</strong></div>
          <div class="kv-item"><span>Solidità Dati</span><strong>${a.confidence}% (${renderStars(a.stars)})</strong></div>
        </div>
      </div>
    `;
  }
  els.modal.classList.remove("hidden");
}

els.sportTabs.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn) return;
  els.sportTabs.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  state.sport = btn.dataset.sport;
  loadMatches();
});

els.dayTabs.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn) return;
  els.dayTabs.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  state.dayzone = Number(btn.dataset.dz);
  loadMatches();
});

els.marginSelect.addEventListener("change", async () => {
  state.marginPct = Number(els.marginSelect.value || 0);
  localStorage.setItem("mm_margin_pct", String(state.marginPct));
  try {
    await apiFetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ margin_pct: state.marginPct }),
    });
  } catch {}
  showBanner(`Aggio personale impostato al ${state.marginPct}%. Ricalcola le gare per aggiornare le quote.`);
});

els.searchInput.addEventListener("input", renderMatches);
els.leagueFilter.addEventListener("change", renderMatches);
els.starsFilter.addEventListener("change", renderMatches);
els.sortMode.addEventListener("change", () => {
  localStorage.setItem("mm_sort_mode", els.sortMode.value);
  renderMatches();
});
els.viewMode.addEventListener("change", () => {
  localStorage.setItem("mm_view_mode", els.viewMode.value);
  renderMatches();
});
els.onlyAnalyzed.addEventListener("change", () => {
  localStorage.setItem("mm_only_analyzed", els.onlyAnalyzed.checked ? "1" : "0");
  renderMatches();
});
els.btnSync.addEventListener("click", syncSchedule);
els.btnAnalyzeBatch.addEventListener("click", analyzeBatch);
els.closeModal.addEventListener("click", () => els.modal.classList.add("hidden"));
els.modal.addEventListener("click", (e) => {
  if (e.target === els.modal) els.modal.classList.add("hidden");
});

window.analyzeOne = analyzeOne;
window.openDetail = openDetail;
window.removeMatch = removeMatch;
window.clearAnalysis = clearAnalysis;

(async function init() {
  await loadSettings();
  await loadMatches();
})();
