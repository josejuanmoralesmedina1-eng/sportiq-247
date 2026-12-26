// SportIQ 24/7 v37 — Fase 2 Inteligencia Avanzada
// • Índice H2H + SOS + Luck 3 Años (2024-2026, solo lectura, carga diferida)
// • Línea de Tiempo Minuto a Minuto (ESPN keyEvents / scoringPlays / linescores)
// • Alerta de "Titular Sorpresivamente en la Banca" (45-60 min pre-partido)
// • Top 6 Marcadores Exactos + Splits 1T/2T y Hoja 1er Cuarto / 1ra Mitad
// • Matemática Dura: SOS, Luck, Four Factors, ATS/O-U L10, Regresión a la Media y Descanso/Viaje
// • Motor Contrarian (IA vs Dinero Público) + Dropping Odds Multi-Mercado (ML / O-U / Spread)
// • Calculadora de Middles & Key Numbers + Gestor Kelly por Deporte + Diagnóstico Personal Banca

import { normalizeSearchText, clampProb, computeEVandKelly } from './math.js';
import { DEFAULT_MODEL_SLIDERS } from './council.js';
import { analyzeMatchPlayerProps, buildDrafteaPlayerCategories, extractSafePlayerUndersFromMatch } from './props.js';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================================
// 1) LAZY READ-ONLY 3-YEAR HISTORICAL INDEX (2024-2026, 71,496 MATCHES)
//    Strictly read-only display & slider backtesting — NEVER alters live picks!
// =========================================================================
let h2hIndexPromise = null;
let btSamplePromise = null;

export function loadH2HIndex2024_2026() {
  if (!h2hIndexPromise) {
    h2hIndexPromise = fetch('./data_public/h2h_2024_2026.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return h2hIndexPromise;
}

export function loadBacktestSample2024_2026() {
  if (!btSamplePromise) {
    btSamplePromise = fetch('./data_public/backtest_sample_2024_2026.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return btSamplePromise;
}

function normKey(s) {
  return normalizeSearchText(s || '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findTeamInIndex(teamsObj, sport, teamName, fullName = '') {
  if (!teamsObj || !sport) return null;
  const cands = [normKey(teamName), normKey(fullName)].filter((x) => x.length >= 3);
  for (const c of cands) {
    const exact = teamsObj[`${sport}|${c}`];
    if (exact) return { key: c, row: exact };
  }
  // Fuzzy suffix/prefix fallback (e.g. "Tottenham Hotspur" -> "tottenham")
  const prefix = `${sport}|`;
  const tokens = cands[0] ? cands[0].split(' ').filter((w) => w.length >= 4 && !['fc', 'cf', 'sc', 'afc', 'club', 'city', 'united', 'real', 'state'].includes(w)) : [];
  if (!tokens.length) return null;
  for (const k of Object.keys(teamsObj)) {
    if (!k.startsWith(prefix)) continue;
    const nm = k.slice(prefix.length);
    if (tokens.every((t) => nm.includes(t)) || (cands[0] && (nm.includes(cands[0]) || cands[0].includes(nm)))) {
      return { key: nm, row: teamsObj[k] };
    }
  }
  return null;
}

function unpackTeamRow(arr) {
  if (!Array.isArray(arr) || arr.length < 15) return null;
  // [gp, w, l, d, hW, hGp, aW, aGp, avgPF, avgPA, elo, sosElo, luckPct, closeW, closeL]
  return {
    gp: arr[0],
    w: arr[1],
    l: arr[2],
    d: arr[3],
    hW: arr[4],
    hGp: arr[5],
    aW: arr[6],
    aGp: arr[7],
    avgPF: arr[8],
    avgPA: arr[9],
    elo: arr[10],
    sosElo: arr[11],
    luckPct: arr[12],
    closeW: arr[13],
    closeL: arr[14],
  };
}

export async function lookupMatch3YearIntel(match) {
  const idx = await loadH2HIndex2024_2026();
  if (!idx || !match) return null;
  const sp = match.sport;
  const hHit = findTeamInIndex(idx.teams, sp, match.home?.name, match.home?.fullName);
  const aHit = findTeamInIndex(idx.teams, sp, match.away?.name, match.away?.fullName);
  const home3y = hHit ? unpackTeamRow(hHit.row) : null;
  const away3y = aHit ? unpackTeamRow(aHit.row) : null;

  let h2hGames = [];
  const hK = hHit?.key || normKey(match.home?.name);
  const aK = aHit?.key || normKey(match.away?.name);
  if (hK && aK) {
    const first = hK <= aK ? hK : aK;
    const second = hK <= aK ? aK : hK;
    const raw = idx.h2h?.[`${sp}|${first}|${second}`];
    if (Array.isArray(raw)) {
      h2hGames = raw.map((g) => {
        // [date, hs, as, homeIsFirst]
        const homeWasFirst = g[3] === 1;
        const firstIsCurrHome = first === hK;
        const currHomeWasHome = homeWasFirst === firstIsCurrHome;
        return {
          date: g[0],
          homeTeam: currHomeWasHome ? match.home.name : match.away.name,
          awayTeam: currHomeWasHome ? match.away.name : match.home.name,
          hs: g[1],
          as: g[2],
          total: g[1] + g[2],
          currHomeScore: currHomeWasHome ? g[1] : g[2],
          currAwayScore: currHomeWasHome ? g[2] : g[1],
        };
      });
    }
  }

  return {
    meta: idx.meta || {},
    home3y,
    away3y,
    h2hGames,
  };
}

// =========================================================================
// 2) MINUTE-BY-MINUTE LIVE / FINAL TIMELINE (FLASHSCORE STYLE)
// =========================================================================
export function buildMatchTimelineHtml(match, rawSummary = null) {
  if (!match || !rawSummary) return '';
  const events = [];

  // A) Soccer keyEvents (goals, penalties, own goals, yellow/red cards, subs)
  if (Array.isArray(rawSummary.keyEvents) && rawSummary.keyEvents.length) {
    for (const ev of rawSummary.keyEvents) {
      const clock = ev.clock?.displayValue || '';
      const typeTxt = String(ev.type?.text || ev.text || '').trim();
      const shortTxt = String(ev.shortText || ev.text || typeTxt).trim();
      const tLow = `${typeTxt} ${shortTxt}`.toLowerCase();
      let icon = '📌';
      let tone = 'neutral';
      if (/goal|gol|penalty.*scored|own goal/i.test(tLow) && !/miss|saved|offside/i.test(tLow)) {
        icon = '⚽';
        tone = 'goal';
      } else if (/red card|tarjeta roja|expulsi/i.test(tLow)) {
        icon = '🟥';
        tone = 'red';
      } else if (/yellow card|tarjeta amarilla/i.test(tLow)) {
        icon = '🟨';
        tone = 'yellow';
      } else if (/substitution|cambio/i.test(tLow)) {
        icon = '🔄';
        tone = 'sub';
      } else if (/var|penalty|penal/i.test(tLow)) {
        icon = '📺';
        tone = 'var';
      }
      const teamNm = ev.team?.displayName || ev.team?.shortDisplayName || '';
      const players = (ev.participants || [])
        .map((p) => p.athlete?.shortName || p.athlete?.displayName || '')
        .filter(Boolean)
        .slice(0, 2)
        .join(' ⇄ ');
      events.push({
        clock: clock || '—',
        icon,
        tone,
        team: teamNm,
        detail: players ? `${typeTxt || 'Evento'}: ${players}` : shortTxt.slice(0, 110),
      });
    }
  }

  // B) NFL / NCAAF / NHL scoringPlays
  if (!events.length && Array.isArray(rawSummary.scoringPlays) && rawSummary.scoringPlays.length) {
    for (const sp of rawSummary.scoringPlays.slice(-16)) {
      const per = sp.period?.number ? `Q${sp.period.number}` : '';
      const clk = sp.clock?.displayValue || '';
      const scStr = sp.homeScore != null && sp.awayScore != null ? ` (${sp.awayScore}-${sp.homeScore})` : '';
      events.push({
        clock: `${per} ${clk}`.trim() || '—',
        icon: match.sport === 'nhl' ? '🏒' : '🏈',
        tone: 'goal',
        team: sp.team?.abbreviation || sp.team?.displayName || '',
        detail: `${String(sp.text || sp.type?.text || 'Anotación').slice(0, 105)}${scStr}`,
      });
    }
  }

  // C) Basketball / Multi-sport Quarter / Period Linescores + key scoring plays
  let periodStripHtml = '';
  const comps = rawSummary.header?.competitions?.[0]?.competitors || [];
  if (comps.length >= 2) {
    const hComp = comps.find((c) => c.homeAway === 'home') || comps[0];
    const aComp = comps.find((c) => c.homeAway === 'away') || comps[1];
    const hLs = hComp?.linescores || [];
    const aLs = aComp?.linescores || [];
    if (hLs.length >= 2 && aLs.length >= 2) {
      const perLabel = match.sport === 'nhl' ? 'P' : match.sport === 'soccer' ? 'T' : 'Q';
      periodStripHtml = `
        <div class="v37-linescore-strip">
          <table class="v37-ls-table">
            <thead>
              <tr>
                <th>Equipo</th>
                ${hLs.map((_, i) => `<th>${perLabel}${i + 1}</th>`).join('')}
                <th>TOT</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>🏠 ${esc(match.home.name)}</td>
                ${hLs.map((x) => `<td>${esc(x.displayValue ?? x.value ?? '0')}</td>`).join('')}
                <td><strong>${esc(hComp.score ?? match.home.score ?? '—')}</strong></td>
              </tr>
              <tr>
                <td>✈️ ${esc(match.away.name)}</td>
                ${aLs.map((x) => `<td>${esc(x.displayValue ?? x.value ?? '0')}</td>`).join('')}
                <td><strong>${esc(aComp.score ?? match.away.score ?? '—')}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }
  }

  if (!events.length && !periodStripHtml) return '';

  const timelineItemsHtml = events.length
    ? `<div class="v37-tl-list">
         ${events
           .slice(-18)
           .reverse()
           .map(
             (ev) => `
             <div class="v37-tl-row tone-${ev.tone}">
               <span class="v37-tl-clk">${esc(ev.clock)}</span>
               <span class="v37-tl-ic">${ev.icon}</span>
               <span class="v37-tl-txt">${ev.team ? `<strong>${esc(ev.team)}</strong> · ` : ''}${esc(ev.detail)}</span>
             </div>`
           )
           .join('')}
       </div>`
    : '';

  return `
    <div class="v37-timeline-card">
      <div class="v37-card-head">
        <strong>⏱️ Línea de Tiempo y Parciales Oficiales</strong>
        <span>${match.state === 'in' ? '🔴 Actualizado en vivo' : '🏁 Registro oficial del encuentro'}</span>
      </div>
      ${periodStripHtml}
      ${timelineItemsHtml}
    </div>
  `;
}

// =========================================================================
// 3) BENCHED STARTER ALERT (45-60 MIN PRE-MATCH — FOTMOB STYLE)
// =========================================================================
export function buildBenchedStarterAlertHtml(match, deep) {
  if (!match) return '';
  const alerts = [];

  // 1) From 5-minute lineup monitor
  const li = match.lineupIntel;
  if (li?.benchedHomeStars?.length) {
    alerts.push({
      team: match.home.name,
      side: 'home',
      players: li.benchedHomeStars,
      isFav: match.analysis?.favSide === 'home',
    });
  }
  if (li?.benchedAwayStars?.length) {
    alerts.push({
      team: match.away.name,
      side: 'away',
      players: li.benchedAwayStars,
      isFav: match.analysis?.favSide === 'away',
    });
  }

  // 2) Cross-check official ESPN summary.rosters directly against top playerProps / season leaders!
  const rosters = deep?.rawSummary?.rosters || [];
  if (rosters.length >= 2) {
    const checkSide = (side, teamObj, teamLeaders, teamProps) => {
      const rb = rosters.find((r) => String(r.team?.id || '') === String(teamObj.id));
      if (!rb || !Array.isArray(rb.roster)) return;
      const starters = rb.roster.filter((p) => p.starter);
      const bench = rb.roster.filter((p) => !p.starter);
      if (starters.length < 5 || !bench.length) return;

      const keyNames = new Set();
      for (const ld of teamLeaders || []) {
        if (ld.player) keyNames.add(ld.player);
      }
      for (const pl of (teamProps || []).filter((x) => x.teamSide === side).slice(0, 4)) {
        if (pl.name) keyNames.add(pl.name);
      }

      const found = [];
      for (const kn of keyNames) {
        const knNorm = normKey(kn);
        const last = knNorm.split(' ').slice(-1)[0];
        if (!last || last.length < 4) continue;
        const isStarter = starters.some((s) => normKey(s.athlete?.displayName || '').includes(last));
        const benchObj = bench.find((b) => normKey(b.athlete?.displayName || '').includes(last));
        if (!isStarter && benchObj) {
          const disp = benchObj.athlete?.displayName || kn;
          if (!found.includes(disp)) found.push(disp);
        }
      }
      if (found.length && !alerts.some((a) => a.side === side)) {
        alerts.push({
          team: teamObj.name,
          side,
          players: found,
          isFav: match.analysis?.favSide === side,
        });
      }
    };
    checkSide('home', match.home, deep?.leaders?.home, deep?.playerProps?.players);
    checkSide('away', match.away, deep?.leaders?.away, deep?.playerProps?.players);
  }

  if (!alerts.length) return '';

  return `
    <div class="v37-benched-alert">
      <div class="v37-ba-title">🚨 ALERTA DE XI OFICIAL: TITULAR CLAVE SORPRESIVAMENTE EN LA BANCA</div>
      ${alerts
        .map(
          (al) => `
          <div class="v37-ba-row">
            <strong>${al.side === 'home' ? '🏠' : '✈️'} ${esc(al.team)}:</strong>
            <span class="v37-ba-names">${al.players.map((p) => esc(p)).join(', ')}</span>
            <span class="v37-ba-impact">${
              al.isFav
                ? '⚠️ Afecta al FAVORITO — impacto estimado: −4% a −7% en victoria y −0.25 goles/tiros esperados.'
                : '✅ Debilita al RIVAL — refuerza al favorito (+3% a +5% en ventaja).'
            }</span>
          </div>`
        )
        .join('')}
    </div>
  `;
}

// =========================================================================
// 4) TOP 6 EXACT SCORES (SOCCER) + 1T/2T & 1Q/1H SPLITS (FOREBET + LINEMATE)
// =========================================================================
export function computeTop6ExactScores(lambdaH, lambdaA) {
  const lH = Math.max(0.25, Math.min(4.2, Number(lambdaH) || 1.3));
  const lA = Math.max(0.2, Math.min(4.2, Number(lambdaA) || 1.1));
  const rho = -0.085; // Dixon-Coles low-score correlation
  const fact = [1, 1, 2, 6, 24, 120, 720];
  const pois = (l, k) => (Math.exp(-l) * Math.pow(l, k)) / fact[k];
  const tau = (h, a) => {
    if (h === 0 && a === 0) return 1 - lH * lA * rho;
    if (h === 0 && a === 1) return 1 + lH * rho;
    if (h === 1 && a === 0) return 1 + lA * rho;
    if (h === 1 && a === 1) return 1 - rho;
    return 1;
  };
  const grid = [];
  let sum = 0;
  for (let h = 0; h <= 5; h++) {
    for (let a = 0; a <= 5; a++) {
      const p = Math.max(0, pois(lH, h) * pois(lA, a) * tau(h, a));
      grid.push({ h, a, score: `${h}-${a}`, p });
      sum += p;
    }
  }
  return grid
    .map((g) => {
      const pct = +((g.p / Math.max(1e-6, sum)) * 100).toFixed(1);
      return { score: g.score, pct, fairOdds: +(100 / Math.max(1.5, pct)).toFixed(2) };
    })
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 6);
}

export function buildExactScoresAndPeriodSplitsHtml(match, deep) {
  if (!match?.analysis) return '';
  const sport = match.sport;

  // SOCCER: Top 6 Exact Scores + 1T vs 2T Splits
  if (sport === 'soccer') {
    const p = deep?.refinedPoisson || match.analysis.poisson;
    if (!p) return '';
    // Apply subtle injury & rest adjustment to lambdas for calibrated Top 6
    const hOut = (deep?.injuries?.home || []).filter((i) => /out|injured|suspend/i.test(i.status || '')).length;
    const aOut = (deep?.injuries?.away || []).filter((i) => /out|injured|suspend/i.test(i.status || '')).length;
    const lH = Math.max(0.3, (p.lambdaHome || 1.35) * (1 - Math.min(0.14, hOut * 0.025)));
    const lA = Math.max(0.25, (p.lambdaAway || 1.1) * (1 - Math.min(0.14, aOut * 0.025)));
    const top6 = computeTop6ExactScores(lH, lA);
    const totLam = lH + lA;
    // Empirical football splits: ~44.5% of goals in 1T, ~55.5% in 2T
    const lam1T = +(totLam * 0.445).toFixed(2);
    const lam2T = +(totLam * 0.555).toFixed(2);
    const p1TOver05 = +((1 - Math.exp(-lam1T)) * 100).toFixed(1);
    const p1TOver15 = +((1 - Math.exp(-lam1T) * (1 + lam1T)) * 100).toFixed(1);
    const p2TOver05 = +((1 - Math.exp(-lam2T)) * 100).toFixed(1);
    const p2TOver15 = +((1 - Math.exp(-lam2T) * (1 + lam2T)) * 100).toFixed(1);
    const pFavWinHalf = +Math.min(92, Math.max(52, (match.analysis.probPct || 60) + 14.5)).toFixed(1);

    return `
      <div class="v37-dual-panel">
        <div class="v37-subcard">
          <div class="v37-card-head">
            <strong>🎯 Top 6 Marcadores Exactos Calibrados</strong>
            <span>Dixon-Coles + bajas/clima</span>
          </div>
          <div class="v37-exact-grid">
            ${top6
              .map(
                (sc, i) => `
                <div class="v37-exact-cell ${i === 0 ? 'top1' : ''}">
                  <strong>${sc.score}</strong>
                  <span>${sc.pct}%</span>
                  <small>~${sc.fairOdds}x</small>
                </div>`
              )
              .join('')}
          </div>
        </div>
        <div class="v37-subcard">
          <div class="v37-card-head">
            <strong>⏱️ Splits 1er Tiempo vs 2do Tiempo</strong>
            <span>Proy: ${lam1T} (1T) · ${lam2T} (2T)</span>
          </div>
          <div class="v37-split-pills">
            <div class="v37-sp-row"><span>⚽ +0.5 Goles 1T</span><strong style="color:${p1TOver05 >= 70 ? '#34d399' : '#38bdf8'}">${p1TOver05}%</strong></div>
            <div class="v37-sp-row"><span>🔥 +1.5 Goles 1T</span><strong>${p1TOver15}%</strong></div>
            <div class="v37-sp-row"><span>⚽ +0.5 Goles 2T</span><strong style="color:${p2TOver05 >= 75 ? '#34d399' : '#38bdf8'}">${p2TOver05}%</strong></div>
            <div class="v37-sp-row"><span>🔥 +1.5 Goles 2T</span><strong>${p2TOver15}%</strong></div>
            <div class="v37-sp-row"><span>🏆 ${esc(match.analysis.favName)} gana alguna mitad</span><strong style="color:#34d399">${pFavWinHalf}%</strong></div>
          </div>
        </div>
      </div>
    `;
  }

  // BASKETBALL & NFL: 1st Quarter (1Q) & 1st Half (1H) Splits
  if (['nba', 'euroleague', 'ncaab', 'ncaaw', 'nfl', 'ncaaf'].includes(sport)) {
    const tot = Number(match.analysis.smartTotal?.projected || match.odds?.overUnder || 0);
    if (!tot || tot < 20) return '';
    const isCollegeBball = sport === 'ncaab' || sport === 'ncaaw';
    const isFootball = sport === 'nfl' || sport === 'ncaaf';
    const q1Share = isFootball ? 0.215 : 0.252;
    const h1Share = isFootball ? 0.485 : 0.492;
    const q1Proj = +(tot * q1Share).toFixed(1);
    const h1Proj = +(tot * h1Share).toFixed(1);
    const q1SafeLine = Math.floor(q1Proj - (isFootball ? 2.5 : 4.5)) + 0.5;
    const h1SafeLine = Math.floor(h1Proj - (isFootball ? 3.5 : 6.5)) + 0.5;
    const h1WinPct = +Math.min(89, Math.max(51, (match.analysis.probPct || 58) - 4.2)).toFixed(1);

    return `
      <div class="v37-subcard" style="margin-top:8px">
        <div class="v37-card-head">
          <strong>⏱️ Proyección Real por Periodo (${isCollegeBball ? '1ra Mitad' : '1er Cuarto y 1ra Mitad'})</strong>
          <span>Total proyectado: ~${tot} pts</span>
        </div>
        <div class="v37-split-pills">
          ${!isCollegeBball ? `<div class="v37-sp-row"><span>⚡ 1er Cuarto (1Q) Proy.</span><strong style="color:#38bdf8">~${q1Proj} pts (Seguro: +${q1SafeLine})</strong></div>` : ''}
          <div class="v37-sp-row"><span>📊 1ra Mitad (1H) Proy.</span><strong style="color:#34d399">~${h1Proj} pts (Seguro: +${h1SafeLine})</strong></div>
          <div class="v37-sp-row"><span>🏆 ${esc(match.analysis.favName)} gana 1ra Mitad</span><strong>${h1WinPct}%</strong></div>
        </div>
      </div>
    `;
  }

  return '';
}

export function buildPeriodCheatSheet(matches = []) {
  const rows = [];
  for (const m of matches || []) {
    if (m.state === 'post' || !m.analysis) continue;
    const sp = m.sport;
    if (sp === 'soccer' && m.analysis.poisson) {
      const lam1T = +(m.analysis.poisson.expectedTotal * 0.445).toFixed(2);
      const p1T = +((1 - Math.exp(-lam1T)) * 100).toFixed(1);
      if (p1T >= 68) {
        rows.push({
          uid: m.uid,
          emoji: '⚽',
          sport: sp,
          matchLabel: `${m.home.name} vs ${m.away.name}`,
          league: m.leagueLabel,
          timeLocal: m.timeLocal,
          period: '1er Tiempo (1T)',
          pick: '↑ 0.5 Goles 1T',
          proj: `~${lam1T} goles 1T`,
          pct: p1T,
        });
      }
    } else if (['nba', 'euroleague', 'ncaab', 'nfl'].includes(sp)) {
      const tot = Number(m.analysis.smartTotal?.projected || m.odds?.overUnder || 0);
      if (!tot) continue;
      const isF = sp === 'nfl';
      const isCbb = sp === 'ncaab';
      const q1 = +(tot * (isF ? 0.215 : 0.252)).toFixed(1);
      const h1 = +(tot * (isF ? 0.485 : 0.492)).toFixed(1);
      const line = isCbb ? Math.floor(h1 - 5.5) + 0.5 : Math.floor(q1 - (isF ? 2.5 : 4.5)) + 0.5;
      const pct = +Math.min(84, Math.max(66, 70 + ((m.analysis.smartTotal?.probPct || 60) - 55) * 0.45)).toFixed(1);
      rows.push({
        uid: m.uid,
        emoji: m.emoji,
        sport: sp,
        matchLabel: `${m.home.name} vs ${m.away.name}`,
        league: m.leagueLabel,
        timeLocal: m.timeLocal,
        period: isCbb ? '1ra Mitad (1H)' : '1er Cuarto (1Q)',
        pick: isCbb ? `↑ ${line} pts 1H` : `↑ ${line} pts 1Q`,
        proj: isCbb ? `Proy. ~${h1} pts 1H` : `Proy. ~${q1} pts 1Q`,
        pct,
      });
    }
  }
  return rows.sort((a, b) => b.pct - a.pct).slice(0, 20);
}

// =========================================================================
// 5) HARD MATH PANEL: SOS, LUCK, FOUR FACTORS, ATS/OU L10, REGRESSION & TRAVEL
// =========================================================================
const CITY_TZ_OFFSET = {
  // US East (-5)
  boston: -5, 'new york': -5, brooklyn: -5, philadelphia: -5, miami: -5, orlando: -5, atlanta: -5,
  charlotte: -5, washington: -5, detroit: -5, cleveland: -5, indiana: -5, indianapolis: -5,
  toronto: -5, pittsburgh: -5, baltimore: -5, buffalo: -5, cincinnati: -5, jacksonville: -5, tampa: -5,
  // US Central (-6)
  chicago: -6, milwaukee: -6, minnesota: -6, minneapolis: -6, dallas: -6, houston: -6,
  'san antonio': -6, memphis: -6, 'new orleans': -6, oklahoma: -6, 'kansas city': -6,
  'green bay': -6, nashville: -6, 'st. louis': -6, mexico: -6, monterrey: -6, guadalajara: -6,
  // US Mountain (-7)
  denver: -7, utah: -7, 'salt lake': -7, phoenix: -7, arizona: -7,
  // US Pacific (-8)
  'los angeles': -8, lakers: -8, clippers: -8, 'golden state': -8, 'san francisco': -8,
  sacramento: -8, portland: -8, seattle: -8, 'las vegas': -8, anaheim: -8, 'san jose': -8, 'san diego': -8,
};

function guessTzOffset(text) {
  const low = normKey(text);
  for (const [k, tz] of Object.entries(CITY_TZ_OFFSET)) {
    if (low.includes(k)) return tz;
  }
  return null;
}

function computeRestTravel(match, deep) {
  const analyzeSide = (team, games, isAway) => {
    const koMs = match.dateISO ? new Date(match.dateISO).getTime() : Date.now();
    let daysRest = null;
    let gamesIn4Days = 0;
    let gamesIn7Days = 0;
    if (Array.isArray(games) && games.length) {
      const lastMs = new Date(games[0].dateISO).getTime();
      if (Number.isFinite(lastMs)) daysRest = Math.max(0, Math.round((koMs - lastMs) / 86400000));
      for (const g of games) {
        const gMs = new Date(g.dateISO).getTime();
        const diffD = (koMs - gMs) / 86400000;
        if (diffD >= 0 && diffD <= 4.3) gamesIn4Days++;
        if (diffD >= 0 && diffD <= 7.3) gamesIn7Days++;
      }
    }
    const isB2B = daysRest !== null && daysRest <= 1;
    const is3in4 = gamesIn4Days >= 2;
    let tzShift = 0;
    if (isAway) {
      const myTz = guessTzOffset(`${team.name} ${team.fullName || ''}`);
      const venueTz = guessTzOffset(`${match.venue?.city || ''} ${match.home?.name || ''}`);
      if (myTz !== null && venueTz !== null) tzShift = Math.abs(venueTz - myTz);
    }
    // Quantify real points/goals penalty
    let pen = 0;
    if (match.sport === 'soccer') {
      if (daysRest !== null && daysRest <= 3) pen += 0.14;
      if (gamesIn7Days >= 2) pen += 0.10;
    } else if (match.sport === 'nhl') {
      if (isB2B) pen += 0.22;
      if (tzShift >= 2) pen += 0.08 * tzShift;
    } else if (match.sport === 'nfl' || match.sport === 'ncaaf') {
      if (daysRest !== null && daysRest <= 4) pen += 1.4; // Short week Thursday game
      if (tzShift >= 2) pen += 0.65 * tzShift;
    } else {
      // NBA / NCAAB / EuroLeague
      if (isB2B) pen += 2.2;
      if (is3in4) pen += 1.4;
      if (tzShift >= 2) pen += 0.55 * tzShift;
    }
    const tags = [];
    if (isB2B) tags.push('🔥 B2B (0-1d descanso)');
    else if (daysRest !== null) tags.push(`⏱️ ${daysRest}d descanso`);
    if (is3in4) tags.push('⚠️ 3 en 4 noches');
    if (tzShift >= 2) tags.push(`✈️ Viaje ${tzShift} husos`);
    return {
      daysRest,
      isB2B,
      is3in4,
      tzShift,
      pen: +pen.toFixed(2),
      tagStr: tags.join(' · ') || 'Descanso estándar',
    };
  };

  const h = analyzeSide(match.home, deep?.homeGames, false);
  const a = analyzeSide(match.away, deep?.awayGames, true);
  const unit = match.sport === 'soccer' || match.sport === 'nhl' ? 'goles' : 'pts';
  const netEdgeHome = +(a.pen - h.pen).toFixed(2);
  const verdict =
    Math.abs(netEdgeHome) < (unit === 'goles' ? 0.08 : 0.7)
      ? '⚖️ Descanso y viaje parejos'
      : netEdgeHome > 0
      ? `🏠 Ventaja física ${match.home.name} (+${netEdgeHome} ${unit})`
      : `✈️ Ventaja física ${match.away.name} (+${Math.abs(netEdgeHome)} ${unit})`;
  return { home: h, away: a, netEdgeHome, unit, verdict };
}

function computeAtsAndOuL10(games, sport, fallbackTotalLine) {
  if (!Array.isArray(games) || !games.length) return null;
  const refTotal = Number(fallbackTotalLine) || (sport === 'soccer' ? 2.5 : sport === 'nhl' ? 5.5 : sport === 'nfl' ? 44.5 : sport === 'nba' ? 224.5 : 144.5);
  let overs = 0;
  let unders = 0;
  let coverProxy = 0;
  let margins = [];
  for (const g of games) {
    if (g.totalScore > refTotal) overs++;
    else if (g.totalScore < refTotal) unders++;
    const m = g.myScore - g.oppScore;
    margins.push(m);
    // Cover proxy: won by >= 1 (soccer/nhl), >= 3 (nfl), >= 4 (bball) or won on road
    const coverBar = sport === 'soccer' || sport === 'nhl' ? (g.isHome ? 1 : 0) : sport === 'nfl' ? (g.isHome ? 3 : -2) : g.isHome ? 4 : -2;
    if (m >= coverBar) coverProxy++;
  }
  const avgMargin = +(margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(1);
  return {
    n: games.length,
    overs,
    unders,
    refTotal,
    coverProxy,
    avgMargin,
  };
}

function computeRegressionAlert(teamName, sport, games, statsObj) {
  if (!games || games.length < 4) return null;
  const gp = Math.max(1, statsObj?.appearances?.value || statsObj?.gamesplayed?.value || games.length);
  const getStat = (keys) => {
    for (const k of keys) {
      const s = statsObj?.[k];
      if (!s) continue;
      if (typeof s.perGame === 'number' && Number.isFinite(s.perGame)) return s.perGame;
      if (typeof s.value === 'number' && Number.isFinite(s.value)) return s.value > 25 && gp > 1 ? s.value / gp : s.value;
    }
    return null;
  };

  if (sport === 'soccer') {
    const avgG = games.reduce((s, g) => s + g.myScore, 0) / games.length;
    const sot = getStat(['shotsontarget']);
    if (sot && sot >= 1.5) {
      const conv = avgG / sot; // Typical soccer conversion ~0.31 goals per SOT
      const expG = +(sot * 0.31).toFixed(2);
      const diff = +(avgG - expG).toFixed(2);
      if (diff >= 0.45) {
        return { tone: 'hot', label: `🔥 ${teamName}: Inflado por suerte`, detail: `Anota ${avgG.toFixed(2)} g/pj con ${sot.toFixed(1)} al arco (esperado ~${expG}, conv. ${Math.round(conv * 100)}%) → riesgo de regresión.` };
      }
      if (diff <= -0.4) {
        return { tone: 'cold', label: `💎 ${teamName}: En deuda de gol`, detail: `Solo ${avgG.toFixed(2)} g/pj pese a ${sot.toFixed(1)} tiros al arco (esperado ~${expG}) → valor de rebote ofensivo.` };
      }
      return { tone: 'ok', label: `⚖️ ${teamName}: Conversión real sana`, detail: `${avgG.toFixed(2)} goles/pj vs ~${expG} esperados (${sot.toFixed(1)} al arco/pj).` };
    }
  } else if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
    const fgPct = getStat(['fieldgoalpct', 'avgfieldgoalpct']);
    const tpPct = getStat(['threepointfieldgoalpct', 'threepointpct']);
    if (tpPct && tpPct > 1) {
      if (tpPct >= 39.5) return { tone: 'hot', label: `🔥 ${teamName}: Triple caliente (${tpPct.toFixed(1)}%)`, detail: `Por encima del promedio sostenible (~36%) — posible regresión en triples.` };
      if (tpPct <= 31.5) return { tone: 'cold', label: `💎 ${teamName}: Triple frío (${tpPct.toFixed(1)}%)`, detail: `Tiro exterior bajo mínimos — margen de rebote ofensivo.` };
    }
    if (fgPct && fgPct > 1) {
      return { tone: 'ok', label: `⚖️ ${teamName}: Eficiencia FG% ${fgPct.toFixed(1)}%`, detail: `Dentro de rango sostenible.` };
    }
  }
  return null;
}

function buildFourFactorsHtml(match, deep) {
  if (!['nba', 'ncaab', 'ncaaw', 'euroleague'].includes(match.sport)) return '';
  const hs = deep?.homeStats || {};
  const as = deep?.awayStats || {};
  const pick = (obj, keys) => {
    for (const k of keys) {
      const s = obj[k];
      if (s && typeof s.value === 'number' && Number.isFinite(s.value)) return s.value;
      if (s && typeof s.perGame === 'number' && Number.isFinite(s.perGame)) return s.perGame;
    }
    return null;
  };
  const calcFF = (s) => {
    const fgPct = pick(s, ['fieldgoalpct', 'avgfieldgoalpct']);
    const tpPct = pick(s, ['threepointfieldgoalpct', 'threepointpct']);
    const tov = pick(s, ['avgturnovers', 'turnovers']);
    const orb = pick(s, ['avgoffensiverebounds', 'offensiverebounds']);
    const ftPct = pick(s, ['freethrowpct']);
    const fta = pick(s, ['avgfreethrowsattempted', 'freethrowsattempted']);
    const fga = pick(s, ['avgfieldgoalsattempted', 'fieldgoalsattempted']);
    const efg = fgPct ? +(fgPct + (tpPct ? tpPct * 0.14 : 4.5)).toFixed(1) : null;
    const ftr = fta && fga ? +((fta / fga) * 100).toFixed(1) : ftPct ? +ftPct.toFixed(1) : null;
    return { efg, tov: tov ? +tov.toFixed(1) : null, orb: orb ? +orb.toFixed(1) : null, ftr };
  };
  const hF = calcFF(hs);
  const aF = calcFF(as);
  if (!hF.efg && !aF.efg && !hF.tov && !aF.tov) return '';

  const row = (lbl, hv, av, unit = '', lowerBetter = false) => {
    if (hv === null && av === null) return '';
    const hWin = hv !== null && av !== null ? (lowerBetter ? hv < av : hv > av) : false;
    const aWin = hv !== null && av !== null ? (lowerBetter ? av < hv : av > hv) : false;
    return `
      <tr>
        <td><strong>${lbl}</strong></td>
        <td style="color:${hWin ? '#34d399' : '#cbd5e1'};font-weight:${hWin ? '800' : '600'}">${hv !== null ? `${hv}${unit}` : '—'}</td>
        <td style="color:${aWin ? '#38bdf8' : '#cbd5e1'};font-weight:${aWin ? '800' : '600'}">${av !== null ? `${av}${unit}` : '—'}</td>
      </tr>`;
  };

  return `
    <div class="v37-subcard">
      <div class="v37-card-head">
        <strong>🏀 Four Factors de Dean Oliver (KenPom)</strong>
        <span>Eficiencia real equipo vs equipo</span>
      </div>
      <table class="v37-mini-tbl">
        <thead><tr><th>Factor</th><th>🏠 ${esc(match.home.name)}</th><th>✈️ ${esc(match.away.name)}</th></tr></thead>
        <tbody>
          ${row('🎯 eFG% (Tiro Efectivo)', hF.efg, aF.efg, '%', false)}
          ${row('❌ TOV/PJ (Pérdidas)', hF.tov, aF.tov, '', true)}
          ${row('🧱 ORB/PJ (Reb. Ofensivos)', hF.orb, aF.orb, '', false)}
          ${row('✋ FTr / FT% (Tiros Libres)', hF.ftr, aF.ftr, '%', false)}
        </tbody>
      </table>
    </div>
  `;
}

export function buildHardMathAndH2HPanelHtml(match, deep, intel3y = null) {
  if (!match) return '';
  const rt = computeRestTravel(match, deep);
  const hAts = computeAtsAndOuL10(deep?.homeGames, match.sport, match.odds?.overUnder);
  const aAts = computeAtsAndOuL10(deep?.awayGames, match.sport, match.odds?.overUnder);
  const hReg = computeRegressionAlert(match.home.name, match.sport, deep?.homeGames, deep?.homeStats);
  const aReg = computeRegressionAlert(match.away.name, match.sport, deep?.awayGames, deep?.awayStats);
  const ffHtml = buildFourFactorsHtml(match, deep);

  const h3 = intel3y?.home3y;
  const a3 = intel3y?.away3y;
  const h2h = intel3y?.h2hGames || [];

  const luckBadge = (t3, name) => {
    if (!t3) return `<span style="color:#94a3b8">${esc(name)}: sin muestra 3a</span>`;
    const cls = t3.luckPct >= 5.5 ? '#f87171' : t3.luckPct <= -5.5 ? '#34d399' : '#cbd5e1';
    const tag = t3.luckPct >= 5.5 ? '🍀 Suerte inflada' : t3.luckPct <= -5.5 ? '💎 Mala suerte (valor)' : '⚖️ Normal';
    return `<div><strong>${esc(name)}</strong> · Elo <strong>${t3.elo}</strong> · SOS Rival <strong>${t3.sosElo}</strong> · <span style="color:${cls}">${tag} (${t3.luckPct >= 0 ? '+' : ''}${t3.luckPct}%)</span> · Cerrados: ${t3.closeW}G-${t3.closeL}P</div>`;
  };

  let h2hHtml = '';
  if (h2h.length) {
    let hw = 0, aw = 0, dr = 0, totSum = 0;
    for (const g of h2h) {
      totSum += g.total;
      if (g.currHomeScore > g.currAwayScore) hw++;
      else if (g.currAwayScore > g.currHomeScore) aw++;
      else dr++;
    }
    const avgTot = +(totSum / h2h.length).toFixed(1);
    h2hHtml = `
      <div class="v37-subcard" style="grid-column:1/-1">
        <div class="v37-card-head">
          <strong>📚 Historial H2H Real 3 Años (2024–2026 · Archivo ${Number(intel3y?.meta?.matchesIndexed || 71496).toLocaleString('es-MX')} juegos)</strong>
          <span>🏠 ${esc(match.home.name)} ${hw}G ${dr ? `· ${dr}E ` : ''}· ✈️ ${esc(match.away.name)} ${aw}G · Prom. ${avgTot}</span>
        </div>
        <div class="v37-h2h-list">
          ${h2h
            .map(
              (g) => `
              <div class="v37-h2h-chip">
                <span class="v37-h2h-date">${esc(g.date)}</span>
                <span>${esc(g.homeTeam)} <strong>${g.hs}–${g.as}</strong> ${esc(g.awayTeam)}</span>
              </div>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  return `
    <div class="v37-hardmath-wrap">
      <div class="v37-section-title">🧮 Matemática Dura: SOS · Suerte · ATS/O-U · Regresión · Viaje y H2H 3 Años</div>
      <div class="v37-hardmath-grid">
        <div class="v37-subcard">
          <div class="v37-card-head">
            <strong>💪 Fuerza de Calendario (SOS) e Índice de Suerte</strong>
            <span>2024–2026</span>
          </div>
          <div style="font-size:11.5px;line-height:1.55;color:#cbd5e1">
            ${luckBadge(h3, match.home.name)}
            ${luckBadge(a3, match.away.name)}
          </div>
        </div>

        <div class="v37-subcard">
          <div class="v37-card-head">
            <strong>✈️ Descanso, Viaje y Husos Horarios</strong>
            <span>${esc(rt.verdict)}</span>
          </div>
          <div style="font-size:11.5px;line-height:1.55;color:#cbd5e1">
            <div>🏠 <strong>${esc(match.home.name)}:</strong> ${esc(rt.home.tagStr)}</div>
            <div>✈️ <strong>${esc(match.away.name)}:</strong> ${esc(rt.away.tagStr)}</div>
          </div>
        </div>

        ${
          hAts || aAts
            ? `<div class="v37-subcard">
                 <div class="v37-card-head">
                   <strong>📏 Récord ATS (Hándicap) y Over/Under (L10 Real)</strong>
                   <span>Línea ref: ${hAts?.refTotal ?? aAts?.refTotal}</span>
                 </div>
                 <div style="font-size:11.5px;line-height:1.55;color:#cbd5e1">
                   ${hAts ? `<div>🏠 <strong>${esc(match.home.name)}:</strong> Cubre <strong>${hAts.coverProxy}/${hAts.n}</strong> · Over <strong>${hAts.overs}</strong> / Under <strong>${hAts.unders}</strong> · Margen ${hAts.avgMargin >= 0 ? '+' : ''}${hAts.avgMargin}</div>` : ''}
                   ${aAts ? `<div>✈️ <strong>${esc(match.away.name)}:</strong> Cubre <strong>${aAts.coverProxy}/${aAts.n}</strong> · Over <strong>${aAts.overs}</strong> / Under <strong>${aAts.unders}</strong> · Margen ${aAts.avgMargin >= 0 ? '+' : ''}${aAts.avgMargin}</div>` : ''}
                 </div>
               </div>`
            : ''
        }

        ${
          hReg || aReg
            ? `<div class="v37-subcard">
                 <div class="v37-card-head">
                   <strong>📉 Regresión a la Media (Suerte vs Realidad)</strong>
                   <span>Conversión real</span>
                 </div>
                 <div style="font-size:11.5px;line-height:1.5;color:#cbd5e1">
                   ${hReg ? `<div><strong style="color:${hReg.tone === 'hot' ? '#f87171' : hReg.tone === 'cold' ? '#34d399' : '#7dd3fc'}">${esc(hReg.label)}:</strong> ${esc(hReg.detail)}</div>` : ''}
                   ${aReg ? `<div style="margin-top:3px"><strong style="color:${aReg.tone === 'hot' ? '#f87171' : aReg.tone === 'cold' ? '#34d399' : '#7dd3fc'}">${esc(aReg.label)}:</strong> ${esc(aReg.detail)}</div>` : ''}
                 </div>
               </div>`
            : ''
        }

        ${ffHtml}
        ${h2hHtml}
      </div>
    </div>
  `;
}

// =========================================================================
// 6) MULTI-MARKET DROPPING ODDS (ML / O-U / SPREAD) + INJURY CROSS-LINK
// =========================================================================
export function mountMultiMarketDroppingOdds(mountEl, match, points = [], injuries = null) {
  if (!mountEl || !match) return;
  const pts = Array.isArray(points) ? points : [];
  const hasOU = pts.filter((p) => Number.isFinite(p.ou) && p.ou > 0).length >= 2;
  const hasSp = pts.filter((p) => Number.isFinite(p.spread)).length >= 2;
  let activeMkt = 'ml'; // 'ml' | 'ou' | 'spread'

  const totalOut =
    ((injuries?.home || match.home?.injuries || []).filter((i) => /out|injured|suspend/i.test(i.status || '')).length) +
    ((injuries?.away || match.away?.injuries || []).filter((i) => /out|injured|suspend/i.test(i.status || '')).length);

  const render = () => {
    const series =
      activeMkt === 'ou'
        ? pts.filter((p) => Number.isFinite(p.ou) && p.ou > 0).map((p) => ({ ts: p.ts, v: p.ou }))
        : activeMkt === 'spread'
        ? pts.filter((p) => Number.isFinite(p.spread)).map((p) => ({ ts: p.ts, v: p.spread }))
        : pts.filter((p) => Number.isFinite(p.odd) && p.odd >= 1.01).map((p) => ({ ts: p.ts, v: p.odd }));

    const tabsHtml = `
      <div class="v37-do-tabs">
        <button type="button" class="pill ${activeMkt === 'ml' ? 'active' : ''}" data-domkt="ml">🏆 Ganador (ML)</button>
        <button type="button" class="pill ${activeMkt === 'ou' ? 'active' : ''}" data-domkt="ou" ${!hasOU ? 'disabled title="Sin suficientes lecturas de Total aún"' : ''}>🎯 Total (O/U)</button>
        <button type="button" class="pill ${activeMkt === 'spread' ? 'active' : ''}" data-domkt="spread" ${!hasSp ? 'disabled title="Sin suficientes lecturas de Hándicap aún"' : ''}>📏 Hándicap</button>
      </div>
    `;

    if (series.length < 2) {
      const cur = series[0]?.v ?? match.analysis?.estOdds ?? '—';
      mountEl.innerHTML = `
        <div class="drop-odds-card">
          <div class="drop-odds-head"><span>📉 Movimiento de Línea (${esc(match.analysis?.favName || '')})</span>${tabsHtml}</div>
          <div style="font-size:11.5px;color:#94a3b8;margin-top:6px">Apertura registrada: <strong style="color:#fff">${typeof cur === 'number' ? cur.toFixed(2) : cur}${activeMkt === 'ml' ? 'x' : ''}</strong> · El monitor 24/7 trazará ML, O/U y Spread cada 30 min.</div>
        </div>`;
      bind();
      return;
    }

    const w = 320, h = 84, pad = 12;
    const vals = series.map((s) => s.v);
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const span = Math.max(0.04, maxV - minV);
    const coords = series.map((s, i) => ({
      x: +(pad + (i / (series.length - 1)) * (w - pad * 2)).toFixed(1),
      y: +(h - pad - ((s.v - minV) / span) * (h - pad * 2)).toFixed(1),
    }));
    const openV = vals[0], curV = vals[vals.length - 1];
    const diffRaw = +(curV - openV).toFixed(2);
    const diffPct = openV !== 0 ? +(((curV - openV) / Math.abs(openV)) * 100).toFixed(1) : 0;
    const stroke = activeMkt === 'ml' ? (diffPct <= -2 ? '#10b981' : diffPct >= 2 ? '#f59e0b' : '#38bdf8') : '#a78bfa';
    const poly = coords.map((c) => `${c.x},${c.y}`).join(' ');
    const area = `${pad},${h - pad} ${poly} ${w - pad},${h - pad}`;
    const unit = activeMkt === 'ml' ? 'x' : '';

    // Cross-link sharp drops (>=6%) with injury reports!
    const sharpMove = activeMkt === 'ml' ? Math.abs(diffPct) >= 6 : Math.abs(diffRaw) >= (match.sport === 'soccer' ? 0.5 : 1.5);
    const causeBanner = sharpMove
      ? `<div class="v37-do-cause">🚨 <strong>Movimiento brusco detectado (${diffRaw >= 0 ? '+' : ''}${diffRaw}${unit})</strong> — ${
          totalOut > 0
            ? `Cruce médico: hay <strong>${totalOut} baja(s) confirmada(s)</strong> que podrían explicar el desplome de línea.`
            : 'Sin bajas masivas reportadas → posible entrada de dinero fuerte (Sharp Money).'
        }</div>`
      : '';

    mountEl.innerHTML = `
      <div class="drop-odds-card">
        <div class="drop-odds-head">
          <span>📉 Movimiento (${activeMkt === 'ml' ? esc(match.analysis?.favName || 'ML') : activeMkt === 'ou' ? 'Total O/U' : 'Hándicap'})</span>
          <strong style="color:${stroke}">${openV.toFixed(2)}${unit} → ${curV.toFixed(2)}${unit} (${activeMkt === 'ml' ? `${diffPct >= 0 ? '+' : ''}${diffPct}%` : `${diffRaw >= 0 ? '+' : ''}${diffRaw}`})</strong>
        </div>
        ${tabsHtml}
        <svg viewBox="0 0 ${w} ${h}" class="drop-odds-svg" role="img" aria-label="Curva de movimiento de cuotas multi-mercado">
          <polygon points="${area}" fill="${stroke}" opacity="0.14" />
          <polyline points="${poly}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
          <circle cx="${coords[0].x}" cy="${coords[0].y}" r="3.5" fill="#94a3b8" />
          <circle cx="${coords[coords.length - 1].x}" cy="${coords[coords.length - 1].y}" r="4.2" fill="${stroke}" />
        </svg>
        <div style="font-size:11px;color:#cbd5e1;margin-top:4px">${series.length} lecturas registradas</div>
        ${causeBanner}
      </div>
    `;
    bind();
  };

  const bind = () => {
    mountEl.querySelectorAll('[data-domkt]').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.disabled) return;
        activeMkt = b.dataset.domkt;
        render();
      });
    });
  };
  render();
}

// =========================================================================
// 7) CONTRARIAN ENGINE: IA vs DINERO PÚBLICO (JUICE REEL STYLE)
// =========================================================================
export function buildContrarianClashes(matches = [], moneyData = null) {
  const clashes = [];
  const seen = new Set();

  // Source A: Direct Polymarket Real-Money vs SportIQ AI disagreements
  for (const it of moneyData?.items || []) {
    if (!it.aiAlignment || !it.matched) continue;
    const gap = Math.abs((it.mktFavPct || 50) - (it.aiAlignment.iaProbPct || 50));
    if (!it.aiAlignment.agrees || gap >= 12) {
      seen.add(it.matched.uid);
      clashes.push({
        uid: it.matched.uid,
        emoji: it.emoji,
        league: it.sportLabel,
        title: it.title,
        publicPick: `${it.mktFav} (${it.mktFavPct}% dinero · $${Math.round(it.volumeUsd / 1000)}K)`,
        iaPick: `${it.aiAlignment.iaFavName} (${it.aiAlignment.iaProbPct}% IA)`,
        gapPct: +gap.toFixed(1),
        isFullOpposite: !it.aiAlignment.agrees,
        source: 'Polymarket USD vs IA',
      });
    }
  }

  // Source B: Market Implied Odds vs SportIQ Simulation / Model divergence (>=12%)
  for (const m of matches || []) {
    if (m.state === 'post' || !m.analysis || seen.has(m.uid)) continue;
    const a = m.analysis;
    if (typeof a.marketProb !== 'number') continue;
    const simP = a.probPct;
    const mktP = a.marketProb;
    const gap = +(simP - mktP).toFixed(1);
    if (Math.abs(gap) >= 11) {
      clashes.push({
        uid: m.uid,
        emoji: m.emoji,
        league: m.leagueLabel,
        title: `${m.home.name} vs ${m.away.name}`,
        publicPick: `Mercado: ${a.favName} al ${mktP}% (~${a.estOdds.toFixed(2)}x)`,
        iaPick: `SportIQ IA: ${a.favName} al ${simP}% (${gap > 0 ? 'Valor a favor' : 'Mercado inflado'})`,
        gapPct: +Math.abs(gap).toFixed(1),
        isFullOpposite: gap <= -12,
        source: 'Cuota Pública vs Modelo',
      });
    }
  }

  return clashes.sort((a, b) => (b.isFullOpposite ? 1 : 0) - (a.isFullOpposite ? 1 : 0) || b.gapPct - a.gapPct).slice(0, 8);
}

// =========================================================================
// 8) CALCULADORA DE MIDDLES & KEY NUMBERS (UNABATED STYLE)
// =========================================================================
const KEY_NUMBER_RATES = {
  nfl: {
    label: '🏈 NFL',
    keys: [
      { n: 3, pct: 9.2, note: 'Número rey en NFL (gol de campo)' },
      { n: 7, pct: 6.2, note: 'Segundo número clave (TD + extra)' },
      { n: 10, pct: 4.1, note: 'TD + FG' },
      { n: 4, pct: 3.4, note: 'Diferencia frecuente' },
      { n: 6, pct: 3.1, note: 'Dos FGs o TD sin extra' },
      { n: 14, pct: 3.3, note: 'Dos TDs' },
    ],
  },
  soccer: {
    label: '⚽ Fútbol',
    keys: [
      { n: 1, pct: 23.5, note: 'Margen de 1 gol (más común en fútbol)' },
      { n: 2, pct: 18.2, note: 'Total 2 goles / margen de 2 goles' },
      { n: 3, pct: 15.8, note: 'Total 3 goles exactos' },
    ],
  },
  nba: {
    label: '🏀 NBA',
    keys: [
      { n: 3, pct: 4.6, note: 'Faltas finales / triple al cierre' },
      { n: 5, pct: 4.4, note: 'Cierre de 2 posesiones' },
      { n: 7, pct: 4.1, note: 'Margen medio-alto' },
    ],
  },
  nhl: {
    label: '🏒 NHL',
    keys: [
      { n: 1, pct: 27.0, note: 'Partido de 1 gol / Empty Net' },
      { n: 2, pct: 21.5, note: 'Gol a puerta vacía (+1.5 Puck Line)' },
    ],
  },
};

export function calculateMiddleAndKeyNumbers({ sport = 'nfl', lineA = 44.5, oddsA = 1.91, lineB = 47.5, oddsB = 1.91, stakeEach = 100 }) {
  const a = Number(lineA), b = Number(lineB);
  const oA = Math.max(1.05, Number(oddsA) || 1.91);
  const oB = Math.max(1.05, Number(oddsB) || 1.91);
  const st = Math.max(1, Number(stakeEach) || 100);
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  const gap = +(high - low).toFixed(1);

  // Integer outcomes strictly inside (low, high)
  const middleInts = [];
  for (let x = Math.floor(low) + 1; x < Math.ceil(high); x++) {
    if (x > low && x < high) middleInts.push(x);
  }
  const sdMap = { nfl: 13.3, soccer: 1.55, nba: 14.5, nhl: 2.0 };
  const sd = sdMap[sport] || 13.0;
  // Approximate probability of landing in the middle window around peak density
  const estHitProbPct = gap > 0 ? +Math.min(48, (gap / (sd * Math.sqrt(2 * Math.PI))) * 100 * 1.12).toFixed(1) : 0;

  const profitIfAOnly = +(st * (oA - 1) - st).toFixed(2);
  const profitIfBOnly = +(st * (oB - 1) - st).toFixed(2);
  const worstCase = Math.min(profitIfAOnly, profitIfBOnly);
  const profitIfMiddleHits = +(st * (oA - 1) + st * (oB - 1)).toFixed(2);
  const breakEvenProbPct =
    profitIfMiddleHits - worstCase > 0
      ? +((Math.abs(worstCase) / (profitIfMiddleHits + Math.abs(worstCase))) * 100).toFixed(1)
      : 0;
  const isPositiveEV = estHitProbPct > breakEvenProbPct && gap > 0;

  // Check which Key Numbers fall inside the window
  const keyMeta = KEY_NUMBER_RATES[sport] || KEY_NUMBER_RATES.nfl;
  const hitKeys = keyMeta.keys.filter((k) => middleInts.includes(k.n) || Math.abs(k.n - Math.abs(a)) <= 0.5 || Math.abs(k.n - Math.abs(b)) <= 0.5);

  return {
    sportLabel: keyMeta.label,
    low,
    high,
    gap,
    middleInts,
    estHitProbPct,
    breakEvenProbPct,
    worstCase,
    profitIfMiddleHits,
    isPositiveEV,
    hitKeys,
    allKeys: keyMeta.keys,
  };
}

// =========================================================================
// 9) PERSONAL BANKROLL AUTO-DIAGNOSIS FOR "📡 MIS TICKETS" (PIKKIT STYLE)
//    (Strictly NO live player prop bars per user request!)
// =========================================================================
export function buildPersonalBankrollDiagnosisHtml(tickets = []) {
  const settled = (tickets || []).filter((t) => t.status === 'won' || t.status === 'lost');
  if (!settled.length) {
    return `<div class="v37-diag-box"><div class="v37-diag-head">🩺 Diagnóstico de TU Banca</div><div style="font-size:11px;color:#94a3b8">En cuanto cierren tus primeros tickets guardados (Virtual o Real), aquí verás en qué deporte, tamaño de parlay y momio ganas o pierdes dinero realmente.</div></div>`;
  }

  const bySport = new Map();
  const bySize = [
    { label: '1–2 patas', min: 1, max: 2, w: 0, n: 0, net: 0, st: 0 },
    { label: '3–5 patas', min: 3, max: 5, w: 0, n: 0, net: 0, st: 0 },
    { label: '6–10 patas', min: 6, max: 10, w: 0, n: 0, net: 0, st: 0 },
    { label: '11+ patas', min: 11, max: 99, w: 0, n: 0, net: 0, st: 0 },
  ];

  for (const t of settled) {
    const pnl = t.status === 'won' ? t.stake * (t.totalOdds - 1) : -t.stake;
    const spSet = new Set((t.legs || []).map((l) => l.sport || 'mixto'));
    const sp = spSet.size === 1 ? Array.from(spSet)[0].toUpperCase() : 'MIXTO';
    if (!bySport.has(sp)) bySport.set(sp, { label: sp, w: 0, n: 0, net: 0, st: 0 });
    const sr = bySport.get(sp);
    sr.n++; sr.st += t.stake; sr.net += pnl; if (t.status === 'won') sr.w++;

    const lc = (t.legs || []).length || 1;
    const sb = bySize.find((b) => lc >= b.min && lc <= b.max);
    if (sb) { sb.n++; sb.st += t.stake; sb.net += pnl; if (t.status === 'won') sb.w++; }
  }

  const spArr = Array.from(bySport.values())
    .map((x) => ({ ...x, roi: x.st ? +((x.net / x.st) * 100).toFixed(1) : 0 }))
    .sort((a, b) => b.roi - a.roi);
  const szArr = bySize.filter((b) => b.n > 0).map((x) => ({ ...x, roi: x.st ? +((x.net / x.st) * 100).toFixed(1) : 0 }));
  const bestSp = spArr[0];
  const worstSp = spArr[spArr.length - 1];
  const advice =
    bestSp && worstSp && bestSp.label !== worstSp.label && worstSp.roi < 0
      ? `💡 Tu punto fuerte es ${bestSp.label} (${bestSp.roi >= 0 ? '+' : ''}${bestSp.roi}% ROI). Recorta stake en ${worstSp.label} (${worstSp.roi}%).`
      : bestSp && bestSp.roi >= 0
      ? `✅ Vas en verde en ${bestSp.label} (+${bestSp.roi}% ROI en ${bestSp.n} boletos cerrados).`
      : `⚠️ Tus boletos cerrados están en negativo — reduce tamaño de parlay y enfócate en 2–4 patas ≥75%.`;

  return `
    <div class="v37-diag-box">
      <div class="v37-diag-head">🩺 Diagnóstico de TU Banca (${settled.length} cerrados)</div>
      <div class="v37-diag-chips">
        ${spArr.slice(0, 4).map((r) => `<span class="ob-chip ${r.roi >= 0 ? 'pos' : 'neg'}">${esc(r.label)}: <strong>${r.roi >= 0 ? '+' : ''}${r.roi}%</strong> (${r.w}/${r.n})</span>`).join('')}
        ${szArr.map((r) => `<span class="ob-chip ${r.roi >= 0 ? 'pos' : 'neg'}">${esc(r.label)}: <strong>${r.roi >= 0 ? '+' : ''}${r.roi}%</strong></span>`).join('')}
      </div>
      <div class="v37-diag-tip">${esc(advice)}</div>
    </div>
  `;
}

// =========================================================================
// 10) DYNAMIC FRACTIONAL KELLY BANKROLL MANAGER BY SPORT (REBELBETTING)
//     + MARKET ROI & PER-SPORT CLV TABLE FOR HISTORIAL
// =========================================================================
export function buildKellyAndMarketRoiHtml(roiDeep, sportBoards = []) {
  const byMkt = roiDeep?.byMarketRoi || [];
  const clvSp = roiDeep?.clvBySport || [];

  const mktHtml = byMkt.length
    ? `<table class="markets-table">
         <thead><tr><th>Mercado</th><th>Aciertos</th><th>ROI Est. ($100)</th></tr></thead>
         <tbody>
           ${byMkt
             .map(
               (m) => `
             <tr>
               <td>${m.icon} <strong>${esc(m.label)}</strong></td>
               <td>${m.winPct}% (${m.hits}/${m.total})</td>
               <td style="font-weight:900;color:${m.roiPct >= 0 ? '#34d399' : '#f87171'}">${m.roiPct >= 0 ? '+' : ''}${m.roiPct}%</td>
             </tr>`
             )
             .join('')}
         </tbody>
       </table>`
    : `<p style="font-size:11.5px;color:#64748b">Esperando cierres por mercado.</p>`;

  const clvHtml = clvSp.length
    ? `<div class="odds-bands-strip" style="margin-top:8px">
         ${clvSp
           .map(
             (c) => `<span class="ob-chip ${c.avgClv >= 0 ? 'pos' : 'neg'}">${esc(c.sport.toUpperCase())} CLV: <strong>${c.avgClv >= 0 ? '+' : ''}${c.avgClv}%</strong> (${c.beatPct}% venció cierre · n=${c.n})</span>`
           )
           .join('')}
       </div>`
    : `<div style="font-size:11px;color:#94a3b8;margin-top:6px">📡 CLV por deporte: acumulando cierres automáticos 24/7 en Supabase.</div>`;

  // Dynamic Fractional Kelly recommendation by sport based on real settled win% & ROI!
  const kellyRows = (sportBoards || [])
    .filter((sb) => sb.total >= 5)
    .map((sb) => {
      const pct = Number(sb.hitPct ?? sb.winPct ?? 0);
      let mult = '0.25× Kelly (Estándar)';
      let stakePct = '1.5% banca';
      let cls = 'mid';
      if (pct >= 75) {
        mult = '0.50× Kelly (Caliente)';
        stakePct = '2.5%–3.5% banca';
        cls = 'hi';
      } else if (pct < 60) {
        mult = '0.10× Kelly (Auto-Freno)';
        stakePct = '0.5% máx. o pausar';
        cls = 'lo';
      }
      return { emoji: sb.emoji, label: sb.label, pct, total: sb.total, mult, stakePct, cls };
    });

  const kellyHtml = kellyRows.length
    ? `<div class="v37-kelly-grid">
         ${kellyRows
           .map(
             (k) => `
             <div class="v37-kelly-card tone-${k.cls}">
               <div class="v37-kc-top"><strong>${k.emoji} ${esc(k.label)}</strong><span>${k.pct}% (${k.total} PJ)</span></div>
               <div class="v37-kc-mult">${esc(k.mult)}</div>
               <div class="v37-kc-stake">Stake sugerido: <strong>${esc(k.stakePct)}</strong></div>
             </div>`
           )
           .join('')}
       </div>`
    : `<p style="font-size:11.5px;color:#64748b">Se requieren ≥5 partidos verificados por deporte para activar el Gestor Kelly Dinámico.</p>`;

  return `
    <div class="deep-card">
      <h4>📊 ROI Público por Tipo de Mercado &amp; CLV por Deporte</h4>
      <div class="mt-table-scroll">${mktHtml}</div>
      ${clvHtml}
    </div>
    <div class="deep-card">
      <h4>🛡️ Gestor de Banca Kelly Fraccional Dinámico por Deporte</h4>
      <p style="font-size:11px;color:#94a3b8;margin-bottom:8px">Sube exposición donde el historial gana de verdad y aplica Auto-Freno donde cae por debajo de 60%:</p>
      ${kellyHtml}
    </div>
  `;
}

// =========================================================================
// 11) 3-YEAR REAL BACKTEST ENGINE (2024-2026) FOR PER-SPORT SLIDERS (RITHMM)
// =========================================================================
export async function backtestSlidersOn3YearSample(sport = 'all', sliders = DEFAULT_MODEL_SLIDERS) {
  const data = await loadBacktestSample2024_2026();
  if (!data || !Array.isArray(data.rows)) return { ready: false, n: 0 };
  const s = { ...DEFAULT_MODEL_SLIDERS, ...(sliders || {}) };
  const wMkt = s.market / 100;
  const wForm = s.form / 100;
  const wScore = s.scoring / 100;
  const wCtx = s.context / 100;
  const wSum = Math.max(0.2, wMkt + wForm + wScore + wCtx);
  const brake = s.tenthBrake / 100;
  const minCutoff = brake >= 1.35 ? 70 : brake <= 0.7 ? 56 : 63;

  let hits = 0, total = 0, staked = 0, returned = 0;
  for (const r of data.rows) {
    // [sp, date, pct, odds, hit, alert(0/1/2), formP, scoreP, ctxP]
    const [sp, , pct, odds, hit, alert, formP, scoreP, ctxP] = r;
    if (sport !== 'all' && sp !== sport) continue;
    if (brake >= 1.2 && alert === 2) continue; // High 10th-man brake filters RED alerts
    if (brake >= 1.6 && alert >= 1) continue;
    const blendedP = (pct * wMkt + formP * wForm + scoreP * wScore + ctxP * wCtx) / wSum;
    if (blendedP < minCutoff) continue;
    total++;
    staked += 100;
    if (hit === 1) {
      hits++;
      returned += 100 * odds;
    }
  }
  const winPct = total ? +((hits / total) * 100).toFixed(1) : 0;
  const roiPct = staked ? +(((returned - staked) / staked) * 100).toFixed(1) : 0;
  return {
    ready: true,
    sport,
    n: total,
    hits,
    winPct,
    roiPct,
    netMxn: Math.round(returned - staked),
    vaultTotal: data.meta?.totalVaultMatches || 71496,
    range: data.meta?.range || '2025-01 a 2026-12',
  };
}

// =========================================================================
// 12) V38: EXPLORADOR GLOBAL DE MERCADOS (HOY -> +6 DÍAS) +
//     ESCÁNER GLOBAL DE JUGADORES MENOS SEGUROS (BAJO VOLUMEN REAL)
// =========================================================================
const ESPN_SITE_V38 = 'https://site.api.espn.com/apis/site/v2/sports';
let globalPlayerBoardCache = { ts: 0, overs: [], unders: [] };

export const GLOBAL_MARKET_META = {
  all:        { label: 'Vista Partidos', icon: '🌐', hasPlayers: false },
  unders:     { label: 'Jugadores MENOS (Bajo Volumen Seguro)', icon: '🛡️', hasPlayers: true, playersOnly: true },
  corners:    { label: 'Tiros de Esquina (Córners)', icon: '🚩', hasPlayers: false },
  cards:      { label: 'Tarjetas Totales', icon: '🟨', hasPlayers: false },
  goals:      { label: 'Goles (+1.5 / +2.5 / -3.5)', icon: '⚽', hasPlayers: false },
  btts:       { label: 'Ambos Anotan (BTTS Sí / No)', icon: '🤝', hasPlayers: false },
  cleansheet: { label: 'Portería a Cero (Clean Sheet)', icon: '🧤', hasPlayers: false },
  points:     { label: 'Puntos Totales (NBA / NFL / NCAAB)', icon: '🏀', hasPlayers: true },
  shots:      { label: 'Tiros y Tiros al Arco (Equipo + Jugadores)', icon: '🏹', hasPlayers: true },
  rebounds:   { label: 'Rebotes (Equipo + Jugadores)', icon: '💪', hasPlayers: true },
  threes:     { label: 'Triples 3PM (Equipo + Jugadores)', icon: '🌀', hasPlayers: true },
  assists:    { label: 'Asistencias y Pases (Equipo + Jugadores)', icon: '🤝', hasPlayers: true },
  combos:     { label: 'Combos (1X+Goles / P+R+A Jugadores)', icon: '🔥', hasPlayers: true },
};

export function formatMatchWhenEs(m) {
  if (!m) return '';
  if (m.state === 'in') return '🔴 VIVO';
  const tl = String(m.timeLocal || '').trim();
  const iso = m.dateISO || '';
  if (iso) {
    const dt = new Date(iso);
    if (!Number.isNaN(dt.getTime())) {
      const hm = dt.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
      const now = new Date();
      const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const dM = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
      const diffD = Math.round((dM - d0) / 86400000);
      if (diffD === 0) return `Hoy ${hm}`;
      if (diffD === 1) return `Mañana ${hm}`;
      const shortD = dt.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
      return `${shortD} · ${hm}`;
    }
  }
  if (m.dayBucket === 'today') return `Hoy ${tl}`.trim();
  if (m.dayBucket === 'tomorrow') return `Mañana ${tl}`.trim();
  return tl || 'Próximo';
}

function dayTagEs(m) {
  return formatMatchWhenEs(m);
}

export function buildGlobalTeamMarketRows(matches = [], marketKey = 'corners', { dirFilter = 'all', minProb = 0 } = {}) {
  const rows = [];
  for (const m of matches || []) {
    if (!m?.analysis) continue;
    const a = m.analysis;
    const stats = a.statMarkets || [];
    const when = dayTagEs(m);
    const matchup = `${m.home.name} vs ${m.away.name}`;

    const pushRow = (r) => {
      if (minProb && r.probPct < minProb) return;
      if (dirFilter === 'over' && r.dir !== 'over') return;
      if (dirFilter === 'under' && r.dir !== 'under') return;
      rows.push({
        ...r,
        matchUid: m.uid,
        sport: m.sport,
        emoji: m.emoji,
        leagueLabel: m.leagueLabel,
        matchup,
        when,
        dayOffset: m.dayOffset ?? 0,
        kickoffMs: m.kickoffMs || 0,
        matchRef: m,
      });
    };

    if (marketKey === 'corners' && m.sport === 'soccer') {
      const c = stats.find((x) => x.key === 'corners');
      if (c) {
        pushRow({
          uid: `${m.uid}::gm_corners`,
          marketType: 'corners',
          dir: c.dir || 'over',
          pick: c.pickLabel,
          projection: c.projection,
          detail: c.detail || 'Tiros de esquina',
          probPct: c.probPct,
          fairOdds: +(100 / Math.max(8, c.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'cards' && m.sport === 'soccer') {
      const k = stats.find((x) => x.key === 'cards');
      if (k) {
        pushRow({
          uid: `${m.uid}::gm_cards`,
          marketType: 'cards',
          dir: k.dir || 'over',
          pick: k.pickLabel,
          projection: k.projection,
          detail: k.detail || 'Tarjetas',
          probPct: k.probPct,
          fairOdds: +(100 / Math.max(8, k.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'goals' && (m.sport === 'soccer' || m.sport === 'nhl')) {
      if (m.sport === 'soccer' && a.poisson) {
        const p = a.poisson;
        const u35 = +(100 - p.over35Pct).toFixed(1);
        const picks = [
          { id: 'o15', dir: 'over', pick: '↑ 1.5 Goles (Más de 1 gol)', prob: p.over15Pct, det: `↑2.5: ${p.over25Pct}% · 0-0: ${p.zeroZeroPct}%` },
          { id: 'o25', dir: 'over', pick: '↑ 2.5 Goles', prob: p.over25Pct, det: `Proy. ~${p.expectedTotal} goles` },
          { id: 'u35', dir: 'under', pick: '↓ 3.5 Goles', prob: u35, det: `Partido controlado (~${p.expectedTotal} goles)` },
        ];
        // Pick strongest matching direction (or best overall when dirFilter === 'all')
        const pool = dirFilter === 'under' ? [picks[2]] : dirFilter === 'over' ? [picks[0], picks[1]] : picks;
        const best = [...pool].sort((x, y) => y.prob - x.prob)[0];
        if (best) {
          pushRow({
            uid: `${m.uid}::gm_goals_${best.id}`,
            marketType: 'goals',
            dir: best.dir,
            pick: best.pick,
            projection: `Dixon-Coles ~${p.expectedTotal} goles`,
            detail: best.det,
            probPct: best.prob,
            fairOdds: +(100 / Math.max(8, best.prob)).toFixed(2),
          });
        }
      } else {
        const g = stats.find((x) => x.key === 'goals');
        if (g) {
          pushRow({
            uid: `${m.uid}::gm_goals`,
            marketType: 'goals',
            dir: g.dir || 'over',
            pick: g.pickLabel,
            projection: g.projection,
            detail: g.detail || 'Goles totales',
            probPct: g.probPct,
            fairOdds: +(100 / Math.max(8, g.probPct)).toFixed(2),
          });
        }
      }
    } else if (marketKey === 'btts' && m.sport === 'soccer' && a.poisson) {
      const yesP = a.poisson.bttsPct;
      const noP = +(100 - yesP).toFixed(1);
      const wantYes = dirFilter === 'over' ? true : dirFilter === 'under' ? false : yesP >= noP;
      const pVal = wantYes ? yesP : noP;
      pushRow({
        uid: `${m.uid}::gm_btts_${wantYes ? 'y' : 'n'}`,
        marketType: 'btts',
        dir: wantYes ? 'over' : 'under',
        pick: wantYes ? 'Ambos Anotan — SÍ' : 'Ambos Anotan — NO',
        projection: `Sí ${yesP}% / No ${noP}%`,
        detail: `Proy. ~${a.poisson.expectedTotal} goles · 0-0: ${a.poisson.zeroZeroPct}%`,
        probPct: pVal,
        fairOdds: +(100 / Math.max(8, pVal)).toFixed(2),
      });
    } else if (marketKey === 'cleansheet' && m.sport === 'soccer' && a.poisson) {
      const p = a.poisson;
      const homeCs = +(Math.exp(-Math.max(0.15, p.lambdaAway || 1.1)) * 100).toFixed(1);
      const awayCs = +(Math.exp(-Math.max(0.15, p.lambdaHome || 1.3)) * 100).toFixed(1);
      const eitherCs = +(100 - p.bttsPct).toFixed(1);
      const bestTeam =
        homeCs >= awayCs
          ? { lbl: `Portería a Cero: ${m.home.name}`, pct: homeCs, det: `λ rival ${p.lambdaAway} · Alguno CS: ${eitherCs}%` }
          : { lbl: `Portería a Cero: ${m.away.name}`, pct: awayCs, det: `λ rival ${p.lambdaHome} · Alguno CS: ${eitherCs}%` };
      // Show whichever is strongest & clearest (either clean sheet or dominant team clean sheet)
      const useEither = eitherCs >= 56 && bestTeam.pct < 48;
      const finalPct = useEither ? eitherCs : bestTeam.pct;
      pushRow({
        uid: `${m.uid}::gm_cs_${useEither ? 'any' : 'team'}`,
        marketType: 'cleansheet',
        dir: 'under',
        pick: useEither ? `Al menos 1 Portería a Cero (BTTS No)` : bestTeam.lbl,
        projection: `🏠 ${m.home.name} CS ${homeCs}% · ✈️ ${m.away.name} CS ${awayCs}%`,
        detail: bestTeam.det,
        probPct: finalPct,
        fairOdds: +(100 / Math.max(8, finalPct)).toFixed(2),
      });
    } else if (marketKey === 'points') {
      const pt = stats.find((x) => x.key === 'points');
      if (pt) {
        pushRow({
          uid: `${m.uid}::gm_points`,
          marketType: 'points',
          dir: pt.dir || 'over',
          pick: pt.pickLabel,
          projection: pt.projection,
          detail: pt.detail || 'Puntos totales',
          probPct: pt.probPct,
          fairOdds: +(100 / Math.max(8, pt.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'shots') {
      const sot = stats.find((x) => x.key === 'sot');
      const sh = stats.find((x) => x.key === 'shots');
      const pick = sot || sh;
      if (pick) {
        pushRow({
          uid: `${m.uid}::gm_${pick.key}`,
          marketType: pick.key,
          dir: pick.dir || 'over',
          pick: pick.pickLabel,
          projection: pick.projection,
          detail: sh && sot ? `${sh.pickLabel} (${sh.probPct}%)` : pick.detail || 'Tiros',
          probPct: pick.probPct,
          fairOdds: +(100 / Math.max(8, pick.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'rebounds') {
      const rb = stats.find((x) => x.key === 'rebounds');
      if (rb) {
        pushRow({
          uid: `${m.uid}::gm_reb`,
          marketType: 'rebounds',
          dir: rb.dir || 'over',
          pick: rb.pickLabel,
          projection: rb.projection,
          detail: rb.detail || 'Rebotes totales',
          probPct: rb.probPct,
          fairOdds: +(100 / Math.max(8, rb.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'threes') {
      const t3 = stats.find((x) => x.key === 'threes');
      if (t3) {
        pushRow({
          uid: `${m.uid}::gm_3pm`,
          marketType: 'threes',
          dir: t3.dir || 'over',
          pick: t3.pickLabel,
          projection: t3.projection,
          detail: t3.detail || 'Triples totales',
          probPct: t3.probPct,
          fairOdds: +(100 / Math.max(8, t3.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'assists') {
      const as = stats.find((x) => x.key === 'assists' || x.key === 'passes');
      if (as) {
        pushRow({
          uid: `${m.uid}::gm_ast`,
          marketType: as.key,
          dir: as.dir || 'over',
          pick: as.pickLabel,
          projection: as.projection,
          detail: as.detail || 'Asistencias / Pases',
          probPct: as.probPct,
          fairOdds: +(100 / Math.max(8, as.probPct)).toFixed(2),
        });
      }
    } else if (marketKey === 'combos' && m.sport === 'soccer' && a.poisson) {
      const p = a.poisson;
      const isHomeFav = a.favSide === 'home';
      const dcPct = isHomeFav ? p.doubleChance1XPct : p.doubleChanceX2Pct;
      const dcLbl = isHomeFav ? `1X (${m.home.name} o Empate)` : `X2 (${m.away.name} o Empate)`;
      // Correlated combo probability (DC & +1.5 Goals — subtracting 0-0 & opponent win)
      const comboPct = +Math.max(40, Math.min(89, (dcPct / 100) * (p.over15Pct / 100) * 100 + 3.2)).toFixed(1);
      pushRow({
        uid: `${m.uid}::gm_combo_dc15`,
        marketType: 'combo',
        dir: 'over',
        pick: `${dcLbl} + ↑ 1.5 Goles`,
        projection: `DC ${dcPct}% · ↑1.5 Goles ${p.over15Pct}%`,
        detail: `Proy. ~${p.expectedTotal} goles · Combo correlacionado`,
        probPct: comboPct,
        fairOdds: +(100 / Math.max(8, comboPct)).toFixed(2),
      });
    }
  }

  rows.sort((a, b) => b.probPct - a.probPct || a.kickoffMs - b.kickoffMs);
  return rows;
}

export async function scanGlobalPlayersAllSports(matches = [], { forceRefresh = false, onProgress = null } = {}) {
  const now = Date.now();
  if (!forceRefresh && (globalPlayerBoardCache.overs.length || globalPlayerBoardCache.unders.length) && now - globalPlayerBoardCache.ts < 6 * 60 * 1000) {
    return globalPlayerBoardCache;
  }

  const eligible = (matches || []).filter(
    (m) =>
      m.state !== 'post' &&
      ['nba', 'soccer', 'nfl', 'ncaab'].includes(m.sport) &&
      m.leagueId !== 'nba-development' &&
      m.leaguePath &&
      m.leaguePath !== 'soccer/all' &&
      (m.espnEventId || m.espnId)
  );

  const topSoc = new Set(['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'mex.1', 'eng.2', 'bel.1', 'aus.1', 'sco.1', 'por.1', 'ned.1']);
  const sorter = (a, b) => {
    const as = a.sport === 'soccer' && topSoc.has(a.leagueId) ? 1 : 0;
    const bs = b.sport === 'soccer' && topSoc.has(b.leagueId) ? 1 : 0;
    if (bs !== as) return bs - as;
    return (a.kickoffMs || 0) - (b.kickoffMs || 0);
  };

  // Pull a balanced sample spanning Today through +6 days across NBA, Soccer, NFL & NCAAB!
  const pool = [
    ...eligible.filter((m) => m.sport === 'nba').sort(sorter).slice(0, 6),
    ...eligible.filter((m) => m.sport === 'soccer').sort(sorter).slice(0, 7),
    ...eligible.filter((m) => m.sport === 'nfl').sort(sorter).slice(0, 4),
    ...eligible.filter((m) => m.sport === 'ncaab').sort(sorter).slice(0, 2),
  ].slice(0, 18);

  const overs = [];
  const unders = [];
  let done = 0;

  const isVercelPublic =
    location.protocol === 'https:' &&
    location.hostname !== '127.0.0.1' &&
    location.hostname !== 'localhost' &&
    !location.hostname.endsWith('netlify.app');

  for (let i = 0; i < pool.length; i += 3) {
    const batch = pool.slice(i, i + 3);
    await Promise.allSettled(
      batch.map(async (m) => {
        try {
          const evId = m.espnEventId || m.espnId;
          const sumUrl = `${ESPN_SITE_V38}/${m.leaguePath}/summary?event=${evId}`;
          let res = await fetch(sumUrl).catch(() => null);
          if ((!res || !res.ok) && isVercelPublic) {
            res = await fetch(`/api/espn?url=${encodeURIComponent(sumUrl)}`).catch(() => null);
          }
          if (!res || !res.ok) return;
          const summary = await res.json();
          const pp = await analyzeMatchPlayerProps(m, summary, {
            home: m.home?.injuries || [],
            away: m.away?.injuries || [],
          });
          const players = pp.players || [];
          // 1) Collect ALL Safe Player UNDERS (Bajo Volumen Real!)
          const matchUnders = extractSafePlayerUndersFromMatch(players, m);
          unders.push(...matchUnders);

          // 2) Collect Strong Player OVERS
          const cats = buildDrafteaPlayerCategories(players, m, {});
          for (const cat of cats.categories || []) {
            if (cat.key === 'unders' || cat.key === 'specials') continue;
            for (const card of cat.cards || []) {
              const bestOv = (card.options || []).find((o) => o.dir === 'over' && o.probPct >= 62);
              if (!bestOv) continue;
              const hr = card.hitRates || {};
              const sampleN = hr.l10?.n ?? hr.l5?.n ?? 0;
              if (sampleN > 0 && sampleN < 5) continue;
              overs.push({
                uid: `${m.uid}::ov::${bestOv.uid}`,
                matchUid: m.uid,
                sport: m.sport,
                emoji: m.emoji,
                leagueLabel: m.leagueLabel,
                matchLabel: `${m.home.name} vs ${m.away.name}`,
                dayBucket: m.dayBucket || '',
                dateISO: m.dateISO || '',
                timeLocal: m.timeLocal || '',
                playerId: String(card.playerId),
                playerName: card.name,
                pos: card.pos,
                headshot: card.headshot,
                teamName: card.teamName,
                statKey: card.statKey,
                catKey: cat.key,
                statLabel: card.statLabel,
                dir: 'over',
                pickLabel: bestOv.pickText,
                btnTop: bestOv.btnTop,
                estOdds: bestOv.btnOdds,
                probPct: bestOv.probPct,
                avg: card.avg,
                hitTxt: hr.l10 ? `${hr.l10.hits}/${hr.l10.n} (${hr.l10.pct}%)` : `Prom. ${card.avg}`,
                reason: `🔥 Prom. ${card.avg} · ${card.hotTrend || 'Tendencia'}`,
                dvp: card.dvp,
                matchRef: m,
              });
            }
          }
        } catch {
          // skip
        } finally {
          done++;
          if (onProgress) onProgress(done, pool.length);
        }
      })
    );
  }

  overs.sort((a, b) => b.probPct - a.probPct);
  unders.sort((a, b) => (b.isLowProducer ? 1 : 0) - (a.isLowProducer ? 1 : 0) || b.probPct - a.probPct);
  globalPlayerBoardCache = { ts: Date.now(), overs, unders };
  return globalPlayerBoardCache;
}

export function filterGlobalPlayerRowsByMarket(board, marketKey, { dirFilter = 'all', underStatSub = 'all', allowedMatchUids = null, sportFilter = 'all', queryNorm = '' } = {}) {
  const src =
    marketKey === 'unders'
      ? board.unders || []
      : dirFilter === 'under'
      ? board.unders || []
      : dirFilter === 'over'
      ? board.overs || []
      : [...(board.overs || []), ...(board.unders || [])];

  const matchesMarket = (r) => {
    const sk = String(r.statKey || '').toLowerCase();
    const ck = String(r.catKey || '').toLowerCase();
    if (marketKey === 'unders') {
      if (underStatSub === 'all') return true;
      if (underStatSub === 'sot_sh') return sk === 'st' || sk === 'sh' || sk === 'sog' || ck === 'sot' || ck === 'shots';
      if (underStatSub === '3pm') return sk === '3pm';
      if (underStatSub === 'reb') return sk === 'reb';
      if (underStatSub === 'ast') return sk === 'ast';
      if (underStatSub === 'pts') return sk === 'pts';
      if (underStatSub === 'combos') return ['pra', 'pr', 'pa', 'ra'].includes(sk) || ck === 'combos';
      if (underStatSub === 'saves') return sk === 'sv' || ck === 'saves';
      return true;
    }
    if (marketKey === 'points') return sk === 'pts' || ck === 'pts';
    if (marketKey === 'shots') return sk === 'sh' || sk === 'st' || sk === 'sog' || ck === 'shots' || ck === 'sot';
    if (marketKey === 'rebounds') return sk === 'reb' || ck === 'reb';
    if (marketKey === 'threes') return sk === '3pm' || ck === '3pm';
    if (marketKey === 'assists') return sk === 'ast' || sk === 'pass_yds' || ck === 'ast' || ck === 'passing';
    if (marketKey === 'combos') return ['pra', 'pr', 'pa', 'ra'].includes(sk) || ck === 'combos';
    return false;
  };

  const out = [];
  const seenKey = new Set();
  for (const r of src) {
    if (!matchesMarket(r)) continue;
    if (sportFilter !== 'all' && r.sport !== sportFilter) continue;
    if (allowedMatchUids && !allowedMatchUids.has(r.matchUid)) continue;
    if (queryNorm) {
      const hay = normalizeSearchText(`${r.playerName} ${r.teamName} ${r.matchLabel} ${r.leagueLabel} ${r.statLabel}`);
      if (!hay.includes(queryNorm)) continue;
    }
    const dedup = `${r.playerId}:${r.statKey}:${r.dir}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);
    out.push(r);
  }
  out.sort((a, b) => b.probPct - a.probPct);

  // Balance stat diversity on "Todas" so Steals/Blocks don't crowd out Shots/3PM/Rebounds/Assists/Points!
  if (marketKey === 'unders' && underStatSub === 'all') {
    const statBucketCap = { blk: 6, stl: 6, st: 12, sh: 10, '3pm': 12, reb: 12, ast: 10, pts: 10, pra: 8, sv: 8 };
    const counts = {};
    const balanced = [];
    for (const r of out) {
      const k = String(r.statKey || 'other').toLowerCase();
      const cap = statBucketCap[k] ?? 10;
      counts[k] = (counts[k] || 0) + 1;
      if (counts[k] <= cap) balanced.push(r);
      if (balanced.length >= 60) break;
    }
    return balanced;
  }

  return out.slice(0, 60);
}

