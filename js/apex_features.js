// SportIQ 24/7 v23 APEX — Global Props Cheat Sheet, Quick Streaks, Alt-Line Calculator,
// Saved Model Profiles + Historical Backtest, Live Ticket Tracker + Virtual Practice ($1,000),
// Pikkit ROI Breakdown, Dropping Odds Sparkline, Soccer Pitch Formation SVG & Favorite Teams

import { clampProb, studentTCDF, normalCDF, computeEVandKelly } from './math.js';
import { analyzeMatchPlayerProps, buildDrafteaPlayerCategories } from './props.js';
import { DEFAULT_MODEL_SLIDERS } from './council.js';

const FAV_TEAMS_KEY = 'sportiq247_fav_teams_v1';
const PROFILES_KEY = 'sportiq247_model_profiles_v1';
const TICKETS_KEY = 'sportiq247_tracked_tickets_v1';
const ODDS_HIST_KEY = 'sportiq247_odds_snapshots_v1';
const VIRTUAL_BANKROLL_START = 1000;
const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================================
// 1) FAVORITE TEAMS (⭐ MIS EQUIPOS — ESTILO 365SCORES)
// =========================================================================
export function getFavoriteTeams() {
  try {
    const raw = localStorage.getItem(FAV_TEAMS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function toggleFavoriteTeam(teamName) {
  const clean = String(teamName || '').trim();
  if (!clean) return getFavoriteTeams();
  const list = getFavoriteTeams();
  const idx = list.findIndex((x) => x.toLowerCase() === clean.toLowerCase());
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(clean);
  try {
    localStorage.setItem(FAV_TEAMS_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // ignore
  }
  return list;
}

export function matchHasFavoriteTeam(m, favList = null) {
  const favs = favList || getFavoriteTeams();
  if (!favs.length || !m) return false;
  const h = `${m.home?.name || ''} ${m.home?.fullName || ''}`.toLowerCase();
  const a = `${m.away?.name || ''} ${m.away?.fullName || ''}`.toLowerCase();
  return favs.some((f) => {
    const fn = f.toLowerCase();
    return h.includes(fn) || a.includes(fn);
  });
}

// =========================================================================
// 2) DROPPING ODDS SNAPSHOTS (APERTURA -> ACTUAL + GRÁFICA SVG)
// =========================================================================
function loadOddsHistoryMap() {
  try {
    const raw = localStorage.getItem(ODDS_HIST_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordLocalOddsSnapshots(matches = []) {
  const map = loadOddsHistoryMap();
  const now = Date.now();
  const cutoff = now - 5 * 86400 * 1000;
  let changed = false;

  for (const m of matches || []) {
    if (!m?.uid || m.state === 'post' || !m.analysis?.estOdds) continue;
    const odd = +Number(m.analysis.estOdds).toFixed(2);
    if (!Number.isFinite(odd) || odd < 1.01) continue;
    const arr = Array.isArray(map[m.uid]) ? map[m.uid] : [];
    const last = arr[arr.length - 1];
    // Record initial open or any change >= 0.01 or >= 20 min interval
    if (!last || Math.abs(last.odd - odd) >= 0.01 || now - last.ts >= 20 * 60 * 1000) {
      arr.push({ ts: now, odd, prob: +(m.analysis.probPct || 50) });
      map[m.uid] = arr.slice(-24);
      changed = true;
    }
    const openOdd = arr[0]?.odd || odd;
    const deltaPct = openOdd > 0 ? +(((odd - openOdd) / openOdd) * 100).toFixed(1) : 0;
    m.droppingOdds = {
      openOdd,
      currentOdd: odd,
      deltaPct,
      isDropping: deltaPct <= -3.5,
      isDrifting: deltaPct >= 4.5,
      points: arr,
    };
  }

  // Prune old UIDs > 5 days
  for (const k of Object.keys(map)) {
    const arr = map[k];
    if (!Array.isArray(arr) || !arr.length || arr[arr.length - 1].ts < cutoff) {
      delete map[k];
      changed = true;
    }
  }

  if (changed) {
    try {
      localStorage.setItem(ODDS_HIST_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  }
}

export function renderDroppingOddsSvg(points = [], favName = '') {
  if (!Array.isArray(points) || points.length < 2) {
    const cur = points?.[0]?.odd ? `${points[0].odd.toFixed(2)}x` : '—';
    return `<div style="font-size:11.5px;color:#94a3b8">Cuota de apertura registrada: <strong style="color:#fff">${cur}</strong> · El monitor 24/7 irá trazando la curva de movimiento cada 30 min.</div>`;
  }
  const w = 320;
  const h = 84;
  const pad = 12;
  const vals = points.map((p) => p.odd);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(0.04, maxV - minV);

  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.odd - minV) / span) * (h - pad * 2);
    return { x: +x.toFixed(1), y: +y.toFixed(1), odd: p.odd };
  });

  const openOdd = points[0].odd;
  const curOdd = points[points.length - 1].odd;
  const diffPct = +(((curOdd - openOdd) / openOdd) * 100).toFixed(1);
  const stroke = diffPct <= -2 ? '#10b981' : diffPct >= 2 ? '#f59e0b' : '#38bdf8';
  const poly = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const area = `${pad},${h - pad} ${poly} ${w - pad},${h - pad}`;
  const trendLabel =
    diffPct <= -3
      ? `📉 Cuota bajando (${openOdd.toFixed(2)}x → ${curOdd.toFixed(2)}x · ${diffPct}%) — entrada de dinero a favor`
      : diffPct >= 3
      ? `📈 Cuota subiendo (${openOdd.toFixed(2)}x → ${curOdd.toFixed(2)}x · +${diffPct}%)`
      : `➖ Línea estable (${openOdd.toFixed(2)}x → ${curOdd.toFixed(2)}x)`;

  return `
    <div class="drop-odds-card">
      <div class="drop-odds-head">
        <span>📉 Movimiento de Cuota${favName ? ` (${esc(favName)})` : ''}</span>
        <strong style="color:${stroke}">${openOdd.toFixed(2)}x → ${curOdd.toFixed(2)}x (${diffPct >= 0 ? '+' : ''}${diffPct}%)</strong>
      </div>
      <svg viewBox="0 0 ${w} ${h}" class="drop-odds-svg" role="img" aria-label="Curva de movimiento de cuotas">
        <polygon points="${area}" fill="${stroke}" opacity="0.14" />
        <polyline points="${poly}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${coords[0].x}" cy="${coords[0].y}" r="3.5" fill="#94a3b8" />
        <circle cx="${coords[coords.length - 1].x}" cy="${coords[coords.length - 1].y}" r="4.2" fill="${stroke}" />
      </svg>
      <div style="font-size:11px;color:#cbd5e1;margin-top:4px">${esc(trendLabel)} (${points.length} lecturas)</div>
    </div>
  `;
}

// =========================================================================
// 3) GLOBAL DAILY TOP PROPS CHEAT SHEET (ESTILO OUTLIER + BETTINGPROS)
// =========================================================================
let cachedCheatSheet = { ts: 0, rows: [] };

export async function buildGlobalPropsCheatSheet(matches = [], { forceRefresh = false, onProgress = null } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedCheatSheet.rows.length && now - cachedCheatSheet.ts < 6 * 60 * 1000) {
    return cachedCheatSheet.rows;
  }

  // V35: Balanced multi-sport pool (exclude G League clutter) so NBA, Fútbol, NFL and NCAAB all populate Cheat Sheet!
  const eligible = (matches || []).filter(
    (m) =>
      m.state !== 'post' &&
      ['nba', 'ncaab', 'nfl', 'soccer'].includes(m.sport) &&
      m.leagueId !== 'nba-development' &&
      m.leaguePath &&
      m.leaguePath !== 'soccer/all' &&
      (m.espnEventId || m.espnId)
  );
  const topSoccerSlugs = new Set([
    'eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'uefa.europa',
    'mex.1', 'eng.2', 'sco.1', 'bel.1', 'ned.1', 'por.1', 'usa.1', 'bra.1', 'arg.1',
  ]);
  const sortBySoonAndProb = (a, b) => {
    const aLive = a.state === 'in' ? 1 : 0;
    const bLive = b.state === 'in' ? 1 : 0;
    if (bLive !== aLive) return bLive - aLive;
    const aSoc = a.sport === 'soccer' && topSoccerSlugs.has(a.leagueId) ? 1 : 0;
    const bSoc = b.sport === 'soccer' && topSoccerSlugs.has(b.leagueId) ? 1 : 0;
    if (bSoc !== aSoc) return bSoc - aSoc;
    const ka = a.kickoffMs || Number.MAX_SAFE_INTEGER;
    const kb = b.kickoffMs || Number.MAX_SAFE_INTEGER;
    if (Math.abs(ka - kb) > 6 * 3600 * 1000) return ka - kb;
    return (b.analysis?.probPct || 0) - (a.analysis?.probPct || 0);
  };
  const nbaPool = eligible.filter((m) => m.sport === 'nba').sort(sortBySoonAndProb).slice(0, 4);
  const nflPool = eligible.filter((m) => m.sport === 'nfl').sort(sortBySoonAndProb).slice(0, 3);
  const socPool = eligible.filter((m) => m.sport === 'soccer').sort(sortBySoonAndProb).slice(0, 5);
  const ncaabPool = eligible.filter((m) => m.sport === 'ncaab').sort(sortBySoonAndProb).slice(0, 2);
  const candidates = [...nbaPool, ...socPool, ...nflPool, ...ncaabPool].slice(0, 12);

  const allRows = [];
  let done = 0;

  const isVercelPublic =
    location.protocol === 'https:' &&
    location.hostname !== '127.0.0.1' &&
    location.hostname !== 'localhost' &&
    !location.hostname.endsWith('netlify.app');

  for (let i = 0; i < candidates.length; i += 3) {
    const batch = candidates.slice(i, i + 3);
    await Promise.allSettled(
      batch.map(async (m) => {
        try {
          const evId = m.espnEventId || m.espnId;
          const sumUrl = `${ESPN_SITE}/${m.leaguePath}/summary?event=${evId}`;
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
          const cats = buildDrafteaPlayerCategories(pp.players || [], m, {});
          // Index discovered player names into match.analysis.searchIndex so top search finds them too
          if (m.analysis && (pp.players || []).length) {
            const pNames = pp.players.map((p) => p.name || '').join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (pNames && !(m.analysis.searchIndex || '').includes(pNames.slice(0, 12))) {
              m.analysis.searchIndex = `${m.analysis.searchIndex || ''} ${pNames}`;
            }
          }
          for (const cat of cats.categories || []) {
            for (const card of cat.cards || []) {
              const best = (card.options || []).find((o) => o.recommended) || card.options?.[0];
              if (!best || best.probPct < 60) continue;
              // V35: Filter out useless negative/zero-average binary filler props (e.g. "NO Triple-Doble · Prom 0 · 96%")
              const isFillerBinary =
                (cat.key === 'specials' || /triple-doble|doble-doble/i.test(card.statLabel || '')) &&
                (best.dir === 'under' || /^no\b/i.test(String(best.btnTop || '').trim()) || Number(card.avg || 0) <= 0.12);
              if (isFillerBinary) continue;
              const isNoGoalFiller =
                cat.key === 'scorers' &&
                (/^no\b/i.test(String(best.btnTop || '').trim()) || best.dir === 'under');
              if (isNoGoalFiller) continue;
              const hr = card.hitRates || {};
              // V36: Enforce minimum real sample size (>= 5 games) so 1/1 backup players never pollute Top Props!
              const realSampleN = hr.l10?.n ?? hr.l5?.n ?? 0;
              if (realSampleN > 0 && realSampleN < 5) continue;
              const l10Pct = hr.l10?.pct ?? best.probPct;
              const l5Pct = hr.l5?.pct ?? l10Pct;
              const l20Pct = hr.l20?.pct ?? l10Pct;
              const score = best.probPct * 0.55 + l10Pct * 0.25 + l20Pct * 0.15 + (card.dvp?.tone === 'good' ? 5 : 0);
              const grade = score >= 82 ? 'A+' : score >= 76 ? 'A' : score >= 70 ? 'B+' : 'B';

              allRows.push({
                matchUid: m.uid,
                sport: m.sport,
                catKey: cat.key,
                emoji: m.emoji,
                leagueLabel: m.leagueLabel,
                matchLabel: `${m.home.name} vs ${m.away.name}`,
                timeLocal: m.timeLocal,
                playerName: card.name,
                pos: card.pos,
                headshot: card.headshot,
                teamName: card.teamName,
                statLabel: card.statLabel,
                pickText: best.pickText,
                lineBtn: best.btnTop,
                estOdds: best.btnOdds,
                probPct: best.probPct,
                l5: hr.l5 || null,
                l10: hr.l10 || null,
                l20: hr.l20 || null,
                split: hr.split || null,
                dvp: card.dvp || null,
                avg: card.avg,
                grade,
                score: +score.toFixed(1),
                optionUid: best.uid,
                matchRef: m,
              });
            }
          }
        } catch {
          // skip failed match cleanly
        } finally {
          done++;
          if (onProgress) onProgress(done, candidates.length);
        }
      })
    );
  }

  // Keep best 1-2 props per player, top 60 globally across all active sports
  allRows.sort((a, b) => b.score - a.score);
  const perPlayer = new Map();
  const deduped = [];
  for (const r of allRows) {
    const c = perPlayer.get(r.playerName) || 0;
    if (c >= 2) continue;
    perPlayer.set(r.playerName, c + 1);
    deduped.push(r);
    if (deduped.length >= 60) break;
  }

  cachedCheatSheet = { ts: Date.now(), rows: deduped };
  return deduped;
}

// =========================================================================
// 4) BUSCADOR DE RACHAS RÁPIDAS DEL DÍA (ESTILO FOOTYSTATS + WINDRAWWIN)
// =========================================================================
export function buildQuickStreaksBoard(matches = []) {
  const winStreaks = [];
  const goalTrends = [];
  const droppingBoard = [];

  for (const m of matches || []) {
    if (m.state === 'post' || !m.analysis) continue;
    const a = m.analysis;

    // 1) Win streaks from real form string (e.g. "WWWWW" or "WWWWL")
    for (const side of ['home', 'away']) {
      const team = m[side];
      const form = String(team?.form || '').toUpperCase().replace(/[^WDL]/g, '');
      if (form.length >= 3) {
        let consecW = 0;
        for (let i = form.length - 1; i >= 0; i--) {
          if (form[i] === 'W') consecW++;
          else break;
        }
        const winsIn5 = form.slice(-5).split('').filter((c) => c === 'W').length;
        if (consecW >= 3 || winsIn5 >= 4) {
          winStreaks.push({
            uid: m.uid,
            emoji: m.emoji,
            sport: m.sport,
            league: m.leagueLabel,
            team: team.name,
            rival: m[side === 'home' ? 'away' : 'home'].name,
            streakLabel: consecW >= 3 ? `🔥 ${consecW} victorias seguidas` : `🔥 ${winsIn5}/5 ganados`,
            form: form.slice(-5),
            probPct: side === a.favSide ? a.probPct : +(100 - a.probPct).toFixed(1),
            timeLocal: m.timeLocal,
          });
        }
      }
    }

    // 2) Soccer & Basketball high-probability scoring/corners/BTTS trends
    if (m.sport === 'soccer' && a.poisson) {
      const p = a.poisson;
      if (p.over15Pct >= 74) {
        goalTrends.push({
          uid: m.uid,
          emoji: '⚽',
          league: m.leagueLabel,
          matchLabel: `${m.home.name} vs ${m.away.name}`,
          trend: p.over25Pct >= 60 ? `⚡ Tendencia Goles (+2.5 al ${p.over25Pct}%)` : `🛡️ +1.5 Goles (${p.over15Pct}%)`,
          sub: `Prom. est. ${p.expectedTotal} goles · BTTS ${p.bttsPct}%`,
          pct: p.over25Pct >= 60 ? p.over25Pct : p.over15Pct,
          timeLocal: m.timeLocal,
        });
      }
    } else if (a.smartTotal && a.smartTotal.probPct >= 62) {
      goalTrends.push({
        uid: m.uid,
        emoji: m.emoji,
        league: m.leagueLabel,
        matchLabel: `${m.home.name} vs ${m.away.name}`,
        trend: `🎯 ${a.smartTotal.label}`,
        sub: `Proy. ~${a.smartTotal.projected} vs línea ${a.smartTotal.line}`,
        pct: a.smartTotal.probPct,
        timeLocal: m.timeLocal,
      });
    }

    // 3) Dropping odds / Steam
    if (m.droppingOdds?.isDropping || a.steamSignal?.type === 'for') {
      droppingBoard.push({
        uid: m.uid,
        emoji: m.emoji,
        league: m.leagueLabel,
        matchLabel: `${m.home.name} vs ${m.away.name}`,
        pick: a.recAction,
        moveLabel: m.droppingOdds?.isDropping
          ? `📉 ${m.droppingOdds.openOdd.toFixed(2)}x → ${m.droppingOdds.currentOdd.toFixed(2)}x (${m.droppingOdds.deltaPct}%)`
          : a.steamSignal?.label || '📈 Movimiento a favor',
        probPct: a.probPct,
        timeLocal: m.timeLocal,
      });
    }
  }

  winStreaks.sort((a, b) => b.probPct - a.probPct);
  goalTrends.sort((a, b) => b.pct - a.pct);
  droppingBoard.sort((a, b) => b.probPct - a.probPct);
  return {
    winStreaks: winStreaks.slice(0, 14),
    goalTrends: goalTrends.slice(0, 14),
    droppingBoard: droppingBoard.slice(0, 12),
  };
}

// =========================================================================
// 5) CALCULADORA RÁPIDA DE LÍNEAS ALTERNATIVAS (UNABATED STYLE)
// =========================================================================
function poissonOverProbExact(lambda, line) {
  const kMax = Math.floor(line);
  let cdf = 0;
  let term = Math.exp(-Math.max(0.05, lambda));
  for (let k = 0; k <= Math.max(0, kMax); k++) {
    if (k > 0) term = (term * lambda) / k;
    cdf += term;
  }
  return clampProb(1 - cdf, 0.02, 0.98);
}

export function calculateAltLineProbability({ sport = 'nba', marketType = 'total', projectedVal = 220, lineVal = 215.5, offeredOdds = 1.9 }) {
  const proj = Number(projectedVal);
  const line = Number(lineVal);
  const odds = Number(offeredOdds);
  if (!Number.isFinite(proj) || !Number.isFinite(line)) return null;

  const SPREAD_SD = {
    nba: 12.1,
    euroleague: 10.6,
    ncaab: 11.4,
    ncaaw: 12.6,
    nfl: 13.5,
    ncaaf: 15.2,
    nhl: 1.9,
    mlb: 2.75,
    soccer: 1.38,
    rugby: 13.4,
    volleyball: 1.45,
    lacrosse: 3.4,
  };
  const TOTAL_SD = {
    nba: 15.8,
    euroleague: 12.8,
    ncaab: 13.8,
    ncaaw: 14.5,
    nfl: 13.2,
    ncaaf: 16.4,
    nhl: 2.2,
    mlb: 3.6,
    soccer: 1.55,
    rugby: 14.2,
    volleyball: 1.15,
    lacrosse: 4.1,
  };

  let probOver;
  if (marketType === 'total' && (sport === 'soccer' || sport === 'nhl')) {
    probOver = poissonOverProbExact(Math.max(0.4, proj), line);
  } else {
    const sd = (marketType === 'spread' ? SPREAD_SD[sport] : TOTAL_SD[sport]) || 12.5;
    // If spread: projectedVal is expected margin of favorite (e.g. +6.5) and lineVal is handicap (e.g. -4.5 => needs margin > 4.5)
    const diff = marketType === 'spread' ? proj + line : proj - line;
    const z = diff / sd;
    probOver = clampProb(1 - studentTCDF(-z, 8), 0.03, 0.97);
  }

  const probUnder = +(1 - probOver).toFixed(4);
  const overPct = +(probOver * 100).toFixed(1);
  const underPct = +(probUnder * 100).toFixed(1);
  const fairOver = +(100 / Math.max(2, overPct)).toFixed(2);
  const fairUnder = +(100 / Math.max(2, underPct)).toFixed(2);
  const evOver = odds >= 1.02 ? computeEVandKelly(overPct, odds, 100) : null;
  const evUnder = odds >= 1.02 ? computeEVandKelly(underPct, odds, 100) : null;

  return {
    overPct,
    underPct,
    fairOver,
    fairUnder,
    evOverPct: evOver ? +evOver.evPct.toFixed(1) : null,
    evUnderPct: evUnder ? +evUnder.evPct.toFixed(1) : null,
    bestSide: overPct >= underPct ? (marketType === 'spread' ? 'Cubrir Hándicap' : `MÁS (↑ ${line})`) : (marketType === 'spread' ? 'Rival Cubre' : `MENOS (↓ ${line})`),
    bestPct: Math.max(overPct, underPct),
  };
}

// =========================================================================
// 6) MÚLTIPLES PERFILES DE MODELO + BACKTEST HISTÓRICO REAL (RITHMM STYLE)
// =========================================================================
const DEFAULT_PROFILES = [
  { id: 'balanced', name: '⚖️ Equilibrado (100%)', sliders: { ...DEFAULT_MODEL_SLIDERS }, builtin: true },
  { id: 'conservative', name: '🛡️ Conservador (Anti-Trampa)', sliders: { market: 130, form: 110, scoring: 90, context: 120, tenthBrake: 160 }, builtin: true },
  { id: 'value_hunter', name: '💎 Caza Valor (+EV)', sliders: { market: 80, form: 140, scoring: 140, context: 120, tenthBrake: 100 }, builtin: true },
];

export function getSavedModelProfiles() {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    const custom = raw ? JSON.parse(raw) : [];
    return [...DEFAULT_PROFILES, ...(Array.isArray(custom) ? custom : [])];
  } catch {
    return [...DEFAULT_PROFILES];
  }
}

export function saveCustomModelProfile(name, sliders) {
  const cleanName = String(name || '').trim().slice(0, 32);
  if (!cleanName) return getSavedModelProfiles();
  let custom = [];
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    custom = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(custom)) custom = [];
  } catch {
    custom = [];
  }
  const id = `custom_${Date.now()}`;
  custom.push({ id, name: cleanName, sliders: { ...DEFAULT_MODEL_SLIDERS, ...sliders }, builtin: false });
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(custom.slice(-10)));
  } catch {
    // ignore
  }
  return getSavedModelProfiles();
}

export function deleteCustomModelProfile(id) {
  let custom = [];
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    custom = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(custom)) custom = [];
  } catch {
    custom = [];
  }
  custom = custom.filter((p) => p.id !== id);
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(custom));
  } catch {
    // ignore
  }
  return getSavedModelProfiles();
}

export function backtestProfileOnHistory(sliders, historyEntries = []) {
  const s = { ...DEFAULT_MODEL_SLIDERS, ...(sliders || {}) };
  const settled = (historyEntries || []).filter((e) => e.actual?.settled);
  if (!settled.length) return { ready: false, n: 0 };

  // Re-weight confidence threshold & risk filtering based on slider profile
  const brakeFactor = s.tenthBrake / 100;
  const minProbCutoff = brakeFactor >= 1.3 ? 72 : brakeFactor <= 0.7 ? 56 : 64;
  const preferHighOdds = s.market < 95 && (s.form >= 120 || s.scoring >= 120);

  let hits = 0;
  let total = 0;
  let staked = 0;
  let returned = 0;

  for (const e of settled) {
    const p = e.prediction || {};
    const prob = Number(p.probPct || 50);
    const rawOdds = Number(p.estOdds || p.fairOdds || 0);
    const odds = rawOdds >= 1.02 && rawOdds <= 15 ? rawOdds : Math.max(1.04, +(95 / Math.max(15, prob)).toFixed(2));
    if (prob < minProbCutoff) continue;
    if (preferHighOdds && odds < 1.22) continue;

    const wChk = (e.actual?.checks || []).find((c) => c.key === 'winner');
    if (!wChk) continue;
    total++;
    staked += 100;
    if (wChk.hit) {
      hits++;
      returned += 100 * odds;
    }
  }

  const winPct = total ? +((hits / total) * 100).toFixed(1) : 0;
  const roiPct = staked > 0 ? +(((returned - staked) / staked) * 100).toFixed(1) : 0;
  return {
    ready: true,
    n: total,
    hits,
    winPct,
    roiPct,
    netMxn: Math.round(returned - staked),
    minProbCutoff,
  };
}

// =========================================================================
// 7) LIVE TICKET TRACKER + MODO PRÁCTICA VIRTUAL ($1,000) + PIKKIT BREAKDOWN
// =========================================================================
let memTrackedTickets = null;

export function loadTrackedTickets() {
  if (Array.isArray(memTrackedTickets)) return memTrackedTickets;
  try {
    const raw = localStorage.getItem(TICKETS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    memTrackedTickets = Array.isArray(arr) ? arr : [];
    return memTrackedTickets;
  } catch {
    memTrackedTickets = [];
    return memTrackedTickets;
  }
}

export function saveTrackedTickets(list) {
  const clean = (list || []).slice(0, 80);
  memTrackedTickets = clean;
  try {
    localStorage.setItem(TICKETS_KEY, JSON.stringify(clean));
  } catch {
    // Keep live in-memory copy even if browser localStorage quota is tight
  }
}

export function addTrackedTicket({ title, mode = 'virtual', stake = 25, totalOdds = 2.0, legs = [] }) {
  const list = loadTrackedTickets();
  const cleanLegs = (legs || []).map((l) => ({
    uid: l.matchUid || l.uid || '',
    sport: l.sport || 'mixto',
    matchLabel: l.matchLabel || `${l.homeName || ''} vs ${l.awayName || ''}`,
    pickLabel: l.pickLabel || l.recAction || '',
    favSide: l.favSide || l.winnerSide || null,
    marketKey: l.statKey || 'winner',
    line: l.line ?? null,
    dir: l.dir || null,
    odds: Number(l.customOdds || l.estOdds || 1.25),
    probPct: Number(l.probPct || 60),
    status: 'pending', // pending | live_winning | live_losing | won | lost
    liveScore: '',
  }));

  const ticket = {
    id: `tk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: String(title || `Ticket ${cleanLegs.length} patas`).slice(0, 60),
    mode: mode === 'real' ? 'real' : 'virtual',
    stake: Math.max(1, Number(stake) || 10),
    totalOdds: Math.max(1.01, +Number(totalOdds || 1.5).toFixed(2)),
    potentialPayout: +(Math.max(1, Number(stake) || 10) * Math.max(1.01, Number(totalOdds || 1.5))).toFixed(2),
    createdAtISO: new Date().toISOString(),
    status: 'pending', // pending | live | won | lost
    legs: cleanLegs,
  };

  list.unshift(ticket);
  saveTrackedTickets(list);
  return ticket;
}

export function deleteTrackedTicket(id) {
  const next = loadTrackedTickets().filter((t) => t.id !== id);
  saveTrackedTickets(next);
  return next;
}

export function evaluateTrackedTicketsLive(matches = [], historyEntries = []) {
  const tickets = loadTrackedTickets();
  if (!tickets.length) return tickets;
  const byUid = new Map((matches || []).map((m) => [m.uid, m]));
  const histByUid = new Map((historyEntries || []).map((h) => [h.uid, h]));
  let dirty = false;

  for (const tk of tickets) {
    let anyLost = false;
    let allWon = tk.legs.length > 0;
    let anyLive = false;

    for (const lg of tk.legs) {
      if (lg.status === 'won' || lg.status === 'lost') {
        if (lg.status === 'lost') anyLost = true;
        if (lg.status !== 'won') allWon = false;
        continue;
      }

      const m = byUid.get(lg.uid);
      const h = histByUid.get(lg.uid);

      // Check finished match in live feed or settled history
      if (m && m.state === 'post') {
        const hs = parseInt(m.home?.score, 10);
        const as = parseInt(m.away?.score, 10);
        if (!Number.isNaN(hs) && !Number.isNaN(as)) {
          lg.liveScore = `${hs}-${as} Final`;
          const wSide = hs > as ? 'home' : as > hs ? 'away' : 'draw';
          if (lg.marketKey === 'winner' && lg.favSide) {
            const isDC = /1X|X2|Empate/i.test(lg.pickLabel);
            const hit = isDC ? wSide === lg.favSide || wSide === 'draw' : wSide === lg.favSide;
            lg.status = hit ? 'won' : 'lost';
            dirty = true;
          } else if ((lg.marketKey === 'goals' || lg.marketKey === 'points') && typeof lg.line === 'number') {
            const tot = hs + as;
            const hit = lg.dir === 'under' ? tot < lg.line : tot > lg.line;
            lg.status = hit ? 'won' : 'lost';
            dirty = true;
          }
        }
      } else if (h?.actual?.settled && lg.marketKey === 'winner') {
        const wChk = (h.actual.checks || []).find((c) => c.key === 'winner');
        if (wChk) {
          lg.liveScore = `${h.actual.scoreStr || ''} Final`;
          lg.status = wChk.hit ? 'won' : 'lost';
          dirty = true;
        }
      } else if (m && m.state === 'in') {
        anyLive = true;
        const hs = parseInt(m.home?.score, 10);
        const as = parseInt(m.away?.score, 10);
        lg.liveScore = `${m.home?.score ?? 0}-${m.away?.score ?? 0} (${m.statusDetail || 'VIVO'})`;
        if (!Number.isNaN(hs) && !Number.isNaN(as) && lg.marketKey === 'winner' && lg.favSide) {
          const isDC = /1X|X2|Empate/i.test(lg.pickLabel);
          const leading = isDC
            ? (lg.favSide === 'home' ? hs >= as : as >= hs)
            : (lg.favSide === 'home' ? hs > as : as > hs);
          lg.status = leading ? 'live_winning' : 'live_losing';
        }
      }

      if (lg.status === 'lost') anyLost = true;
      if (lg.status !== 'won') allWon = false;
    }

    const nextStatus = anyLost ? 'lost' : allWon ? 'won' : anyLive ? 'live' : 'pending';
    if (tk.status !== nextStatus) {
      tk.status = nextStatus;
      dirty = true;
    }
  }

  if (dirty) saveTrackedTickets(tickets);
  return tickets;
}

export function computeVirtualAndPikkitStats(tickets = []) {
  const summarizeMode = (mode) => {
    const arr = tickets.filter((t) => t.mode === mode);
    let staked = 0, returned = 0, wins = 0, losses = 0, pendingStake = 0;
    for (const t of arr) {
      if (t.status === 'won') {
        wins++;
        staked += t.stake;
        returned += t.stake * t.totalOdds;
      } else if (t.status === 'lost') {
        losses++;
        staked += t.stake;
      } else {
        pendingStake += t.stake;
      }
    }
    const net = +(returned - staked).toFixed(2);
    const roiPct = staked > 0 ? +((net / staked) * 100).toFixed(1) : 0;
    const balance = mode === 'virtual' ? +(VIRTUAL_BANKROLL_START + net - pendingStake).toFixed(2) : net;
    return { count: arr.length, wins, losses, pending: arr.length - wins - losses, staked, net, roiPct, balance, pendingStake };
  };

  // Pikkit-style breakdown by Sport and by Odds Range
  const bySport = new Map();
  const byOddsBand = [
    { label: '1.01x – 1.50x (Seguro)', min: 1.0, max: 1.5, wins: 0, total: 0, net: 0, staked: 0 },
    { label: '1.51x – 3.00x (Valor)', min: 1.5001, max: 3.0, wins: 0, total: 0, net: 0, staked: 0 },
    { label: '3.01x – 10.0x (Parlay)', min: 3.0001, max: 10.0, wins: 0, total: 0, net: 0, staked: 0 },
    { label: '10.01x+ (Soñadora)', min: 10.0001, max: 99999, wins: 0, total: 0, net: 0, staked: 0 },
  ];

  for (const t of tickets) {
    if (t.status !== 'won' && t.status !== 'lost') continue;
    const spSet = new Set((t.legs || []).map((l) => l.sport || 'mixto'));
    const spKey = spSet.size === 1 ? Array.from(spSet)[0] : 'mixto';
    if (!bySport.has(spKey)) bySport.set(spKey, { sport: spKey, wins: 0, total: 0, net: 0, staked: 0 });
    const row = bySport.get(spKey);
    const pnl = t.status === 'won' ? t.stake * (t.totalOdds - 1) : -t.stake;
    row.total++;
    if (t.status === 'won') row.wins++;
    row.staked += t.stake;
    row.net += pnl;

    const band = byOddsBand.find((b) => t.totalOdds >= b.min && t.totalOdds <= b.max);
    if (band) {
      band.total++;
      if (t.status === 'won') band.wins++;
      band.staked += t.stake;
      band.net += pnl;
    }
  }

  return {
    virtual: summarizeMode('virtual'),
    real: summarizeMode('real'),
    bySport: Array.from(bySport.values()).map((r) => ({
      ...r,
      roiPct: r.staked > 0 ? +((r.net / r.staked) * 100).toFixed(1) : 0,
      net: +r.net.toFixed(1),
    })),
    byOddsBand: byOddsBand
      .filter((b) => b.total > 0)
      .map((b) => ({
        ...b,
        roiPct: b.staked > 0 ? +((b.net / b.staked) * 100).toFixed(1) : 0,
        net: +b.net.toFixed(1),
      })),
  };
}

// =========================================================================
// 8) HISTORY CUMULATIVE P/L SVG CHART (GOAL SIGNAL / NERDYTIPS STYLE)
// =========================================================================
export function renderHistoryPnlSvg(points = []) {
  if (!Array.isArray(points) || points.length < 3) {
    return `<div style="font-size:12px;color:#94a3b8">Aún se necesitan más partidos cerrados para trazar la curva de ganancia/pérdida acumulada.</div>`;
  }
  const w = 640;
  const h = 148;
  const padX = 28;
  const padY = 18;
  const vals = points.map((p) => p.cumMxn);
  const minV = Math.min(0, ...vals);
  const maxV = Math.max(0, ...vals);
  const span = Math.max(100, maxV - minV);

  const mapY = (v) => +(h - padY - ((v - minV) / span) * (h - padY * 2)).toFixed(1);
  const zeroY = mapY(0);

  const coords = points.map((p, i) => ({
    x: +(padX + (i / (points.length - 1)) * (w - padX * 2)).toFixed(1),
    y: mapY(p.cumMxn),
    v: p.cumMxn,
  }));

  const finalVal = vals[vals.length - 1];
  const color = finalVal >= 0 ? '#10b981' : '#f87171';
  const poly = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const area = `${coords[0].x},${zeroY} ${poly} ${coords[coords.length - 1].x},${zeroY}`;

  return `
    <div class="pnl-chart-wrap">
      <div class="pnl-chart-head">
        <span>📈 Curva Real Acumulada ($100 planos por partido · ${points.length} cerrados)</span>
        <strong style="color:${color};font-family:'JetBrains Mono',monospace">${finalVal >= 0 ? '+' : '-'}$${Math.abs(finalVal).toLocaleString('es-MX')} MXN</strong>
      </div>
      <svg viewBox="0 0 ${w} ${h}" class="pnl-svg" role="img" aria-label="Gráfica de ganancia y pérdida acumulada">
        <line x1="${padX}" y1="${zeroY}" x2="${w - padX}" y2="${zeroY}" stroke="rgba(148,163,184,0.45)" stroke-dasharray="4 4" stroke-width="1" />
        <text x="4" y="${zeroY + 3}" fill="#94a3b8" font-size="9" font-family="JetBrains Mono">$0</text>
        <polygon points="${area}" fill="${color}" opacity="0.16" />
        <polyline points="${poly}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${coords[coords.length - 1].x}" cy="${coords[coords.length - 1].y}" r="4.5" fill="${color}" />
      </svg>
      <div class="pnl-chart-foot">
        <span>Máx: <strong style="color:#34d399">${maxV >= 0 ? '+' : '-'}$${Math.abs(maxV).toLocaleString('es-MX')}</strong></span>
        <span>Mín: <strong style="color:#f87171">${minV >= 0 ? '+' : '-'}$${Math.abs(minV).toLocaleString('es-MX')}</strong></span>
        <span>Actual: <strong style="color:${color}">${finalVal >= 0 ? '+' : '-'}$${Math.abs(finalVal).toLocaleString('es-MX')}</strong></span>
      </div>
    </div>
  `;
}

// =========================================================================
// 9) SOCCER VISUAL PITCH FORMATION SVG (FOTMOB STYLE) + GOAL MINUTES + EDITORIAL
// =========================================================================
export function renderSoccerPitchFormationSvg(match, rawSummary = null) {
  if (!match || match.sport !== 'soccer') return '';

  // Try extracting real ESPN starting XI rosters; fallback to structured tactical layout
  const rosters = rawSummary?.rosters || [];
  const parseTeamXI = (idx, fallbackName) => {
    const r = rosters[idx];
    const formation = r?.formation || '4-3-3';
    const starters = (r?.roster || [])
      .filter((p) => p.starter)
      .slice(0, 11)
      .map((p) => ({
        name: (p.athlete?.shortName || p.athlete?.displayName || 'Titular').split(' ').slice(-1)[0],
        num: p.jersey || '',
        pos: String(p.position?.abbreviation || '').toUpperCase(),
      }));
    return {
      team: r?.team?.displayName || fallbackName,
      formation,
      confirmed: starters.length >= 11,
      starters,
    };
  };

  const homeXI = parseTeamXI(0, match.home.name);
  const awayXI = parseTeamXI(1, match.away.name);

  const buildRowCoords = (formationStr, isHome, starters) => {
    const nums = String(formationStr || '4-3-3')
      .split('-')
      .map((n) => Math.max(1, Math.min(5, parseInt(n, 10) || 3)));
    const lines = [1, ...nums]; // GK + outfield lines
    const nodes = [];
    let pIdx = 0;
    const totalLines = lines.length;
    lines.forEach((cnt, li) => {
      // Home on left (x: 28..235), Away on right (x: 492..285)
      const frac = li / Math.max(1, totalLines - 1);
      const x = isHome ? 34 + frac * 198 : 486 - frac * 198;
      for (let j = 0; j < cnt; j++) {
        const y = ((j + 1) / (cnt + 1)) * 224 + 18;
        const pl = starters[pIdx] || { name: li === 0 ? 'POR' : `J${pIdx + 1}`, num: pIdx + 1 };
        pIdx++;
        nodes.push({ x: +x.toFixed(1), y: +y.toFixed(1), name: pl.name.slice(0, 10), num: pl.num });
      }
    });
    return nodes;
  };

  const hNodes = buildRowCoords(homeXI.formation, true, homeXI.starters);
  const aNodes = buildRowCoords(awayXI.formation, false, awayXI.starters);

  return `
    <div class="pitch-card">
      <div class="pitch-head">
        <span>⚽ Formación Táctica en Cancha ${homeXI.confirmed ? '(XI Oficial)' : '(Esquema Base)'}</span>
        <span class="pitch-forms">🏠 ${esc(match.home.name)} <strong>${esc(homeXI.formation)}</strong> · ✈️ ${esc(match.away.name)} <strong>${esc(awayXI.formation)}</strong></span>
      </div>
      <svg viewBox="0 0 520 260" class="pitch-svg" role="img" aria-label="Formación táctica en cancha">
        <rect x="6" y="6" width="508" height="248" rx="12" fill="#0b291e" stroke="rgba(52,211,153,0.4)" stroke-width="1.8"/>
        <line x1="260" y1="6" x2="260" y2="254" stroke="rgba(255,255,255,0.22)" stroke-width="1.3"/>
        <circle cx="260" cy="130" r="34" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.3"/>
        <rect x="6" y="64" width="66" height="132" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.3"/>
        <rect x="448" y="64" width="66" height="132" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.3"/>
        ${hNodes
          .map(
            (n) => `
          <g>
            <circle cx="${n.x}" cy="${n.y}" r="10.5" fill="#10b981" stroke="#ecfdf5" stroke-width="1.3"/>
            <text x="${n.x}" y="${n.y + 3.5}" text-anchor="middle" fill="#052e16" font-size="8.5" font-weight="900">${esc(n.num)}</text>
            <text x="${n.x}" y="${n.y + 20}" text-anchor="middle" fill="#e2e8f0" font-size="7.5" font-weight="700">${esc(n.name)}</text>
          </g>`
          )
          .join('')}
        ${aNodes
          .map(
            (n) => `
          <g>
            <circle cx="${n.x}" cy="${n.y}" r="10.5" fill="#38bdf8" stroke="#f0f9ff" stroke-width="1.3"/>
            <text x="${n.x}" y="${n.y + 3.5}" text-anchor="middle" fill="#082f49" font-size="8.5" font-weight="900">${esc(n.num)}</text>
            <text x="${n.x}" y="${n.y + 20}" text-anchor="middle" fill="#e2e8f0" font-size="7.5" font-weight="700">${esc(n.name)}</text>
          </g>`
          )
          .join('')}
      </svg>
    </div>
  `;
}

export function renderGoalMinutesChartHtml(match) {
  if (!match || match.sport !== 'soccer' || !match.analysis?.poisson) return '';
  const lam = Math.max(1.2, Number(match.analysis.poisson.expectedTotal || 2.5));
  // Standard empirical football goal intensity shares across 15-min intervals
  const weights = [
    { lbl: "0–15'", w: 0.135 },
    { lbl: "16–30'", w: 0.155 },
    { lbl: "31–45'+", w: 0.175 },
    { lbl: "46–60'", w: 0.165 },
    { lbl: "61–75'", w: 0.170 },
    { lbl: "76–90'+", w: 0.200 },
  ];
  const bars = weights.map((it) => {
    const pGoal = +((1 - Math.exp(-lam * it.w)) * 100).toFixed(0);
    return { lbl: it.lbl, pct: pGoal };
  });
  const firstHalfProb = +((1 - Math.exp(-lam * 0.465)) * 100).toFixed(0);
  const secondHalfProb = +((1 - Math.exp(-lam * 0.535)) * 100).toFixed(0);

  return `
    <div class="goal-min-card">
      <div class="goal-min-head">
        <span>⏱️ Probabilidad de Gol por Tramo de 15 Minutos</span>
        <span>1T: <strong style="color:#38bdf8">${firstHalfProb}%</strong> · 2T: <strong style="color:#34d399">${secondHalfProb}%</strong></span>
      </div>
      <div class="goal-min-grid">
        ${bars
          .map(
            (b) => `
          <div class="gm-col">
            <div class="gm-pct">${b.pct}%</div>
            <div class="gm-bar-bg"><div class="gm-bar-fill" style="height:${Math.min(100, b.pct * 1.65)}%"></div></div>
            <div class="gm-lbl">${b.lbl}</div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;
}

export function buildNaturalEditorialSummary(match, deep) {
  if (!match?.analysis) return '';
  const a = match.analysis;
  const fav = a.favName;
  const dog = a.favSide === 'home' ? match.away.name : match.home.name;
  const favRec = a.favSide === 'home' ? match.home.record : match.away.record;
  const dogRec = a.favSide === 'home' ? match.away.record : match.home.record;
  const rvProb = deep?.refinedVerdict?.refinedProbPct ?? a.probPct;
  const hInjList = (deep?.injuries?.home?.length ? deep.injuries.home : match.home.injuries) || [];
  const aInjList = (deep?.injuries?.away?.length ? deep.injuries.away : match.away.injuries) || [];
  const hInjCnt = Math.max(match.home.injuriesCount || 0, hInjList.length);
  const aInjCnt = Math.max(match.away.injuriesCount || 0, aInjList.length);
  const isOutRe = /out|injured reserve|\bir\b|pup|suspend|inactiv|season/i;
  const hOut = hInjList.filter((i) => isOutRe.test(i.status || '')).length;
  const aOut = aInjList.filter((i) => isOutRe.test(i.status || '')).length;
  const totalOut = hOut + aOut;
  const totalDtd = Math.max(0, hInjCnt + aInjCnt - totalOut);
  const injNote =
    hInjCnt + aInjCnt > 0
      ? `En el parte médico destacan ${hInjCnt} reporte(s) en ${match.home.name} y ${aInjCnt} en ${match.away.name}${totalOut > 0 ? ` (${totalOut} baja(s) confirmada(s)${totalDtd > 0 ? ` y ${totalDtd} en duda` : ''})` : ''}.`
      : 'Ambos planteles llegan sin reporte grave de ausencias confirmado.';
  const projVal = a.smartTotal?.projected ?? a.smartTotal?.expected ?? a.poisson?.expectedTotal ?? a.smartTotal?.line ?? null;
  const projUnit = match.sport === 'soccer' || match.sport === 'nhl' ? ' goles' : match.sport === 'tennis' ? ' juegos' : '';
  const totalTxt =
    a.smartTotal && projVal !== null && projVal !== undefined
      ? `Para el ritmo del encuentro, la proyección apunta a ~${projVal}${projUnit} (${a.smartTotal.label}, ${a.smartTotal.probPct}%).`
      : a.smartTotal?.label
      ? `Para el ritmo del encuentro, la tendencia marca ${a.smartTotal.label} (${a.smartTotal.probPct}%).`
      : '';
  const riskTxt = a.mainRiskScenario ? `Punto a vigilar: ${a.mainRiskScenario}` : '';

  return `${fav}${favRec ? ` (${favRec})` : ''} parte con ventaja frente a ${dog}${dogRec ? ` (${dogRec})` : ''} con una probabilidad estimada de ${rvProb}% (cuota ~${a.estOdds.toFixed(2)}x). ${injNote} ${totalTxt} ${riskTxt}`;
}

// =========================================================================
// 11) V36: CALCULADORA DE COBERTURA (HEDGE) & DETECTOR DE CORRELACIÓN SGP
// =========================================================================
export function calculateHedgePlan({ origStake = 50, potentialPayout = 500, hedgeOdds = 2.1 }) {
  const S = Math.max(1, Number(origStake) || 50);
  const P = Math.max(S + 1, Number(potentialPayout) || 500);
  const H = Math.max(1.02, Number(hedgeOdds) || 2.1);

  // Equal guaranteed profit hedge: hedgeStake * H = P => hedgeStake = P / H
  const equalHedgeStake = +(P / H).toFixed(2);
  const totalRiskedEqual = +(S + equalHedgeStake).toFixed(2);
  const guaranteedProfit = +(P - totalRiskedEqual).toFixed(2);
  const roiPct = +((guaranteedProfit / S) * 100).toFixed(1);

  // Break-even (recover original stake only if ticket loses): bStake * (H - 1) = S => bStake = S / (H - 1)
  const breakEvenStake = +(S / Math.max(0.02, H - 1)).toFixed(2);
  const profitIfWinBreakEven = +(P - S - breakEvenStake).toFixed(2);

  return {
    origStake: S,
    potentialPayout: P,
    hedgeOdds: H,
    equalHedgeStake,
    guaranteedProfit,
    roiPct,
    isProfitable: guaranteedProfit > 0,
    breakEvenStake,
    profitIfWinBreakEven,
  };
}

export function analyzeParlaySgpCorrelations(legs = []) {
  if (!Array.isArray(legs) || legs.length < 2) return [];
  const byMatch = new Map();
  for (const leg of legs) {
    const baseUid = String(leg.matchUid || leg.uid || '').split('::')[0];
    const key = leg.matchup || baseUid;
    if (!byMatch.has(key)) byMatch.set(key, []);
    byMatch.get(key).push(leg);
  }

  const insights = [];
  for (const [matchup, group] of byMatch.entries()) {
    if (group.length < 2) continue;
    const txts = group.map((g) => String(g.pick || '').toLowerCase());
    const hasUnder = txts.some((t) => /menos|↓|under|no anota|btts no/.test(t));
    const hasOver = txts.some((t) => /m[aá]s de|↑|over|\+\s*\d|anota|btts s[ií]|tiro|gol|triple|puntos/.test(t));
    const hasCornersOrShots = txts.some((t) => /c[oó]rner|tiro|arco/.test(t));
    const hasSaves = txts.some((t) => /atajada|save/.test(t));
    const hasBttsYes = txts.some((t) => /ambos anotan.*s[ií]|btts.*s[ií]/.test(t));
    const hasUnderGoalsLow = txts.some((t) => /(?:menos|↓)\s*(?:1\.5|2\.5)\s*goles/.test(t));

    if (hasUnderGoalsLow && (hasBttsYes || txts.some((t) => /anota gol|1\+\s*gol/.test(t)))) {
      insights.push({
        tone: 'neg',
        matchup,
        text: `🔴 Correlación Negativa en ${matchup}: mezclas Menos de goles con Ambos Anotan / Goleador — tus patas se estorban entre sí.`,
      });
    } else if (hasUnder && hasOver) {
      insights.push({
        tone: 'neg',
        matchup,
        text: `⚠️ Tensión SGP en ${matchup}: combinas una línea MENOS con una línea MÁS en el mismo partido — revisa que no se contradigan.`,
      });
    } else if (hasCornersOrShots && hasSaves) {
      insights.push({
        tone: 'pos',
        matchup,
        text: `🟢 Correlación Positiva en ${matchup}: Tiros/Córners altos y Atajadas de portero se ayudan directamente en el mismo guion de partido.`,
      });
    } else if (hasOver) {
      insights.push({
        tone: 'pos',
        matchup,
        text: `🟢 Correlación Favorable SGP en ${matchup}: ${group.length} patas alineadas al mismo ritmo ofensivo.`,
      });
    } else {
      insights.push({
        tone: 'neutral',
        matchup,
        text: `🔗 Mismo Partido (${matchup}): ${group.length} selecciones combinadas (probabilidad ajustada automáticamente por SGP).`,
      });
    }
  }
  return insights;
}
