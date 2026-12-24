// SportIQ 24/7 v16 — EXPEDIENTE DE APRENDIZAJE
// Cada partido que termina se "estudia": se compara lo que la página proyectó ANTES (contexto sellado)
// contra lo que REALMENTE pasó (boxscore oficial de ESPN: tiros, posesión, ritmo, % de tiro, minutos, rojas...)
// y se genera una autopsia con causas probables + lección. Las causas son HIPÓTESIS automáticas basadas en el
// boxscore (no ve jugadas ni tácticas): sirven para detectar patrones, no son verdad absoluta.
// Además: sella props por JUGADOR antes del partido (p. ej. "Pepito ↑ 1.5 Rebotes") y los califica con el boxscore.

import { APP_CONFIG } from './config.js';
import { analyzeMatchPlayerProps, buildPlayerPickList } from './props.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const DOSSIER_KEY = 'sportiq247_dossier_v1';
const BASKET = new Set(['nba', 'ncaab', 'ncaaw']);
const PLAYER_PICK_SPORTS = new Set(['nba', 'ncaab', 'ncaaw', 'nhl']);

const isLocalHost = () =>
  location.protocol !== 'file:' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

async function fetchEspnJson(url, timeoutMs = 9000) {
  const tryFetch = async (u) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(u, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  };
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalHost()) return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
    throw new Error('espn_unavailable');
  }
}

async function sha256Short(message) {
  try {
    if (globalThis.crypto?.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < message.length; i++) h = Math.imul(h ^ message.charCodeAt(i), 16777619) >>> 0;
  return `fnv_${h.toString(16)}`;
}

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const madeOf = (v) => {
  const s = String(v ?? '').trim();
  return /^\d+-\d+$/.test(s) ? parseInt(s.split('-')[0], 10) : num(s);
};
const fmt = (n, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : String(+Number(n).toFixed(d)));
const getNum = (stats, re) => {
  if (!stats) return null;
  for (const k of Object.keys(stats)) if (re.test(k)) return stats[k];
  return null;
};

// =========================================================================
// 1) FOTO DEL CONTEXTO PRE-PARTIDO (se guarda junto al sello; NO entra al hash del pronóstico)
// =========================================================================
export function snapshotPreMatchContext(m) {
  const an = m.analysis || {};
  const p = an.poisson;
  const proj = {};
  if (p) {
    proj.home = p.lambdaHome;
    proj.away = p.lambdaAway;
    proj.total = p.expectedTotal;
  } else if (an.smartTotal?.projected != null) {
    proj.total = an.smartTotal.projected;
  } else if (an.monteCarlo?.totalP50 != null) {
    proj.total = an.monteCarlo.totalP50;
  }

  const statProj = {};
  for (const r of an.statMarkets || []) {
    const mt = String(r.projection || '').match(/~\s*(\d+(?:\.\d+)?)/);
    statProj[r.key] = {
      name: r.name,
      line: r.line ?? null,
      dir: r.dir || null,
      projNum: mt ? parseFloat(mt[1]) : null,
      probPct: r.probPct,
    };
  }
  const w = m.weather;
  return {
    v: 1,
    favSide: an.favSide || null,
    favName: an.favName || null,
    favProbPct: an.probPct ?? null,
    proj,
    statProj,
    ouLine: m.odds?.overUnder ?? null,
    spread: typeof m.odds?.spread === 'number' ? m.odds.spread : null,
    confidencePct: an.confidencePct ?? null,
    starOut: Array.isArray(an.starInjuryAlert)
      ? an.starInjuryAlert.slice(0, 4).map((x) => (typeof x === 'string' ? x : x?.name || String(x)))
      : [],
    steam: an.steamSignal?.type || null,
    blowoutProbPct: an.blowoutIntel?.blowoutProbPct ?? null,
    b2bHome: !!m.home?.isB2B,
    b2bAway: !!m.away?.isB2B,
    weather: w?.available ? { rain: w.rainProb, wind: w.windKmh, temp: w.tempC, indoor: !!w.isIndoor } : null,
    indoor: !!m.venue?.indoor,
  };
}

// =========================================================================
// 2) HECHOS REALES DEL PARTIDO (boxscore oficial ESPN) — compactos
// =========================================================================
export function extractGameFacts(data, entry) {
  if (!data) return null;
  const facts = { v: 1, teams: {}, players: {}, events: [], period: null };
  const comp = data.header?.competitions?.[0];
  facts.period = comp?.status?.period ?? null;

  for (const tb of data.boxscore?.teams || []) {
    const side = tb.homeAway || (String(tb.team?.id) === String(entry.homeId) ? 'home' : 'away');
    const stats = {};
    let c = 0;
    for (const st of tb.statistics || []) {
      if (c >= 40) break;
      const nm = String(st.name || '').toLowerCase();
      const raw = String(st.displayValue ?? '').trim();
      if (!nm || !raw) continue;
      const parts = raw.replace(/[%,]/g, '').split(/[-/]/);
      const first = parseFloat(parts[0]);
      if (!Number.isNaN(first)) {
        stats[nm] = first;
        c++;
      }
      if (parts.length === 2 && /^\d+$/.test(parts[1].trim())) stats[`${nm}_att`] = parseFloat(parts[1]);
    }
    facts.teams[side] = stats;
  }

  const all = {};
  for (const bp of data.boxscore?.players || []) {
    const side = String(bp.team?.id) === String(entry.homeId) ? 'home' : 'away';
    for (const grp of bp.statistics || []) {
      const labels = (grp.labels || []).map((x) => String(x).toUpperCase());
      for (const a of grp.athletes || []) {
        const id = a.athlete?.id;
        if (!id || !Array.isArray(a.stats) || !a.stats.length) continue;
        const get = (l, made = false) => {
          const i = labels.indexOf(l);
          if (i < 0) return null;
          return made ? madeOf(a.stats[i]) : num(a.stats[i]);
        };
        const rec = all[id] || { n: a.athlete.displayName || a.athlete.shortName || '', s: side };
        if (BASKET.has(entry.sport)) {
          rec.min = get('MIN');
          rec.pts = get('PTS');
          rec.reb = get('REB');
          rec.ast = get('AST');
          rec['3pm'] = get('3PT', true);
          rec.to = get('TO');
        } else if (entry.sport === 'nhl') {
          const g = get('G');
          const as = get('A');
          const s = get('S');
          if (s !== null) rec.sog = s;
          if (g !== null) rec.goals = g;
          if (g !== null || as !== null) rec.pts = (g || 0) + (as || 0);
          const toi = grp.athletes && a.stats[labels.indexOf('TOI')];
          if (toi) rec.toi = String(toi);
        }
        all[id] = rec;
      }
    }
  }
  const keep = new Set((entry.playerPicks || []).map((p) => String(p.playerId)));
  const score = (p) => p.pts ?? p.sog ?? 0;
  for (const side of ['home', 'away']) {
    Object.entries(all)
      .filter(([, p]) => p.s === side)
      .sort((a, b) => score(b[1]) - score(a[1]))
      .slice(0, 4)
      .forEach(([id]) => keep.add(String(id)));
  }
  for (const [id, p] of Object.entries(all)) if (keep.has(String(id))) facts.players[id] = p;

  if (entry.sport === 'soccer') {
    for (const k of data.keyEvents || []) {
      const t = String(k.type?.text || k.type?.type || '').toLowerCase();
      const min = parseInt(String(k.clock?.displayValue || '').replace(/[^\d]/g, ''), 10);
      const side = String(k.team?.id) === String(entry.homeId) ? 'home' : 'away';
      let kind = null;
      if (/red card/.test(t)) kind = 'red';
      else if (/penalty/.test(t) && /(scored|goal)/.test(t)) kind = 'pen';
      else if (/own goal/.test(t)) kind = 'og';
      else if (/^goal/.test(t)) kind = 'goal';
      if (kind && facts.events.length < 16) facts.events.push({ t: kind, m: Number.isFinite(min) ? min : null, s: side });
    }
  }
  return facts;
}

function periodIsOT(sport, period) {
  if (!Number.isFinite(period)) return false;
  if (sport === 'ncaab') return period > 2;
  if (sport === 'nba' || sport === 'ncaaw' || sport === 'nfl' || sport === 'ncaaf') return period > 4;
  if (sport === 'nhl') return period > 3;
  if (sport === 'soccer') return period > 2;
  return false;
}

// =========================================================================
// 3) CALIFICAR PROPS DE JUGADOR SELLADOS ANTES DEL PARTIDO
// =========================================================================
export function gradePlayerPicks(entry, facts) {
  const out = [];
  if (!facts?.players) return out;
  for (const pk of entry.playerPicks || []) {
    const pl = facts.players[pk.playerId];
    if (!pl) continue;
    if (BASKET.has(entry.sport) && (pl.min === null || pl.min === undefined || pl.min <= 0)) continue; // DNP: no se califica
    const val = pl[pk.statKey];
    if (val === null || val === undefined) continue;
    const hit = pk.dir === 'under' ? val < pk.line : val > pk.line;
    const rawUnit = String(pk.statLabel || '').toLowerCase();
    const singMap = { asistencias: 'asistencia real', rebotes: 'rebote real', puntos: 'punto real', triples: 'triple real', goles: 'gol real', tiros: 'tiro real' };
    const unitTxt = Number(val) === 1 && singMap[rawUnit] ? singMap[rawUnit] : `${rawUnit} reales`;
    out.push({
      key: 'player_prop',
      label: `Prop Jugador · ${pk.name}`,
      predicted: `${pk.text} (${pk.probPct}%)`,
      real: `${val} ${unitTxt}${pl.min != null ? ` · ${pl.min} min` : ''}`,
      hit,
      playerId: pk.playerId,
    });
  }
  return out;
}

// =========================================================================
// 4) AUTOPSIA: proyectado vs real + causas probables + lección
// =========================================================================
const C = (code, icon, text) => ({ code, icon, text });

function basketDerived(facts) {
  const out = {};
  for (const side of ['home', 'away']) {
    const s = facts?.teams?.[side];
    if (!s) continue;
    const fga = getNum(s, /^fieldgoalsmade-fieldgoalsattempted_att$/);
    const fgm = getNum(s, /^fieldgoalsmade-fieldgoalsattempted$/);
    const tpa = getNum(s, /^threepointfieldgoalsmade-threepointfieldgoalsattempted_att$/);
    const tpm = getNum(s, /^threepointfieldgoalsmade-threepointfieldgoalsattempted$/);
    const fta = getNum(s, /^freethrowsmade-freethrowsattempted_att$/);
    const to = getNum(s, /^(total)?turnovers$/);
    const oreb = getNum(s, /^offensiverebounds$/);
    const poss = fga !== null && to !== null ? fga - (oreb || 0) + to + 0.44 * (fta || 0) : null;
    const efg = fga ? ((fgm || 0) + 0.5 * (tpm || 0)) / fga : null;
    out[side] = {
      fga, fgm, tpa, tpm, fta, to, oreb, poss, efg,
      tpPct: tpa ? (tpm / tpa) * 100 : null,
    };
  }
  return out;
}

export function buildAutopsy(entry, actual) {
  const ctx = entry.context || null;
  const facts = actual.facts || null;
  const sport = entry.sport;
  const p = entry.prediction || {};
  const total = actual.totalScore;
  const margin = Math.abs((actual.homeScore ?? 0) - (actual.awayScore ?? 0));
  const bd = BASKET.has(sport) ? basketDerived(facts) : {};
  const wentOT = periodIsOT(sport, facts?.period);

  const blowout = BASKET.has(sport)
    ? margin >= (sport === 'nba' ? 20 : 22)
    : sport === 'nfl' || sport === 'ncaaf'
    ? margin >= 21
    : sport === 'nhl'
    ? margin >= 4
    : sport === 'soccer'
    ? margin >= 3
    : false;
  const closeGame = BASKET.has(sport) ? margin <= 3 : sport === 'soccer' || sport === 'nhl' ? margin <= 1 : margin <= 3;

  // ---- Simulación: lo proyectado vs lo que sucedió ----
  const sim = [];
  const addSim = (key, label, proj, real) => {
    if (proj === null || proj === undefined || real === null || real === undefined) return;
    if (!Number.isFinite(proj) || !Number.isFinite(real)) return;
    const err = +(real - proj).toFixed(1);
    sim.push({ key, label, proj: +Number(proj).toFixed(1), real, err, errPct: proj ? Math.round((err / proj) * 100) : null });
  };
  const totalLabel = sport === 'soccer' || sport === 'nhl' ? 'Goles totales' : sport === 'tennis' ? 'Juegos totales' : 'Puntos totales';
  if (ctx?.proj?.total != null) addSim('total', totalLabel, ctx.proj.total, total);
  if (sport === 'soccer' && ctx?.proj?.home != null) {
    addSim('home', `Goles ${entry.homeName}`, ctx.proj.home, actual.homeScore);
    addSim('away', `Goles ${entry.awayName}`, ctx.proj.away, actual.awayScore);
  }
  const statReal = {
    corners: actual.totalCorners, cards: actual.totalCards, shots: actual.totalShots, sot: actual.totalSot,
    passes: actual.totalPasses, rebounds: actual.totalRebounds, assists: actual.totalAssists, threes: actual.totalThrees,
  };
  for (const [k, v] of Object.entries(ctx?.statProj || {})) {
    if (k === 'goals' || k === 'points' || k === 'winner' || k === 'games' || k === 'btts') continue;
    if (statReal[k] != null && v?.projNum != null) addSim(k, v.name, v.projNum, statReal[k]);
  }
  const simByKey = Object.fromEntries(sim.map((s) => [s.key, s]));

  // ---- Notas del comportamiento del partido ----
  const gameNotes = [];
  const T = facts?.teams || {};
  if (sport === 'soccer' && (T.home || T.away)) {
    const g = (side, re) => getNum(T[side], re);
    const line = (label, re, d = 0) => `${label} ${fmt(g('home', re), d)}–${fmt(g('away', re), d)}`;
    gameNotes.push(
      `📊 ${[line('Posesión', /^possessionpct$/), line('Remates', /^totalshots$/), line('Al arco', /^shotsontarget$/), line('Córners', /^woncorners$/), line('Faltas', /^foulscommitted$/)].join(' · ')} (local–visita)`
    );
    const ev = (facts.events || []).filter((e) => e.t !== 'goal');
    if (ev.length) {
      gameNotes.push(
        `⏱️ Eventos clave: ${ev.map((e) => `${e.t === 'red' ? '🟥 Roja' : e.t === 'pen' ? '🥅 Penal' : '⚽ Autogol'} ${e.m != null ? e.m + "'" : ''} (${e.s === 'home' ? entry.homeName : entry.awayName})`).join(' · ')}`
      );
    }
  } else if (BASKET.has(sport) && (bd.home || bd.away)) {
    gameNotes.push(
      `📊 Ritmo ~${fmt(((bd.home?.poss ?? 0) + (bd.away?.poss ?? 0)) / 2, 0)} posesiones · eFG% ${fmt((bd.home?.efg ?? 0) * 100, 0)}–${fmt((bd.away?.efg ?? 0) * 100, 0)} · Triples ${fmt(bd.home?.tpm, 0)}/${fmt(bd.home?.tpa, 0)} vs ${fmt(bd.away?.tpm, 0)}/${fmt(bd.away?.tpa, 0)} · Pérdidas ${fmt(bd.home?.to, 0)}–${fmt(bd.away?.to, 0)}`
    );
  }
  const topPlayers = Object.values(facts?.players || {})
    .filter((x) => (x.pts ?? x.sog ?? 0) > 0)
    .sort((a, b) => (b.pts ?? b.sog ?? 0) - (a.pts ?? a.sog ?? 0))
    .slice(0, 3);
  if (topPlayers.length) {
    gameNotes.push(
      `⭐ Figuras: ${topPlayers
        .map((x) => `${x.n} (${x.pts ?? x.sog}${BASKET.has(sport) ? ' pts' : x.pts != null ? ' pts' : ' tiros'}${x.min != null ? `, ${x.min} min` : ''})`)
        .join(' · ')}`
    );
  }
  if (wentOT) gameNotes.push('⏱️ Hubo tiempo extra / alargue (suma puntos y alarga el partido).');
  if (blowout) gameNotes.push(`🪑 Paliza (margen ${margin}): los titulares suelen descansar en el cierre.`);

  // ---- Diagnóstico de cada pronóstico fallado ----
  const misses = [];
  const favSide = p.winnerSide || ctx?.favSide;
  const oppSide = favSide === 'home' ? 'away' : 'home';

  const projErrCause = (key) => {
    const s = simByKey[key];
    if (!s || s.errPct === null || Math.abs(s.errPct) < 12) return null;
    return C('proj_off', '📐', `El modelo proyectó ~${s.proj} y salió ${s.real} (${s.err > 0 ? '+' : ''}${s.errPct}%): ${s.err > 0 ? 'subestimó' : 'sobreestimó'} el partido.`);
  };

  for (const c of (actual.checks || []).filter((x) => !x.hit)) {
    const causes = [];
    const key = c.key;

    if (key === 'winner') {
      const isDC = p.winnerMode === 'double_chance';
      if (actual.winnerSide === 'draw' && !isDC) {
        causes.push(C('draw', '🤝', 'Terminó en empate y tu pick era ganador directo: el empate ocurre ~25% en fútbol.'));
      }
      if (sport === 'soccer' && T.home && T.away) {
        const sf = getNum(T[favSide], /^totalshots$/);
        const so = getNum(T[oppSide], /^totalshots$/);
        const svO = getNum(T[oppSide], /^saves$/);
        if (sf !== null && so !== null) {
          if (sf >= so * 1.25 + 1) causes.push(C('fav_dominated_lost', '🎯', `El favorito dominó en remates (${sf}–${so}) pero no lo convirtió${svO != null ? ` (portero rival ${svO} atajadas)` : ''}: ineficacia, no falta de juego.`));
          else if (so >= sf * 1.25 + 1) causes.push(C('fav_outplayed', '📉', `El rival generó más (${so}–${sf} remates): el modelo sobrevaloró al favorito.`));
        }
        const red = (facts.events || []).find((e) => e.t === 'red');
        if (red) causes.push(C('red_card', '🟥', `Tarjeta roja ${red.m != null ? `al ${red.m}'` : ''} para ${red.s === 'home' ? entry.homeName : entry.awayName} cambió el partido.`));
      }
      if (BASKET.has(sport) && bd.home && bd.away) {
        const f = bd[favSide];
        const o = bd[oppSide];
        if (f?.tpPct != null && o?.tpPct != null && o.tpPct >= 40 && f.tpPct <= 31) causes.push(C('three_variance', '🌀', `Varianza de triples: rival ${fmt(o.tpPct, 0)}% vs favorito ${fmt(f.tpPct, 0)}%.`));
        if (f?.to != null && o?.to != null && f.to - o.to >= 5) causes.push(C('turnovers', '🗑️', `El favorito perdió ${f.to - o.to} balones más que el rival (${f.to}–${o.to}).`));
      }
      if (closeGame && actual.winnerSide !== 'draw') causes.push(C('coinflip', '🪙', `Partido definido por ${margin} (casi un volado): no es error grande del modelo.`));
      if (ctx && (favSide === 'home' ? ctx.b2bHome : ctx.b2bAway)) causes.push(C('fatigue', '🔋', 'El favorito jugaba en back-to-back (fatiga).'));
      if (ctx?.starOut?.length) causes.push(C('star_out', '🏥', `Había baja(s) de estrella detectadas: ${ctx.starOut.slice(0, 2).join(', ')}.`));
      if (ctx?.weather && !ctx.weather.indoor && (ctx.weather.rain >= 60 || ctx.weather.wind >= 30)) causes.push(C('weather', '🌧️', `Clima adverso previsto (lluvia ${ctx.weather.rain}% / viento ${ctx.weather.wind} km/h).`));
    } else if (key === 'goals' || key === 'points' || key === 'games') {
      const line = key === 'goals' ? p.goalsLine : key === 'games' ? p.gamesLine : p.pointsLine;
      const dir = key === 'goals' ? p.goalsDir : key === 'games' ? p.gamesDir : p.pointsDir;
      const over = dir !== 'under';
      const tol = sport === 'soccer' || sport === 'nhl' ? 1 : Math.max(1.5, (line || 0) * 0.035);
      if (line != null && Math.abs(total - line) <= tol) causes.push(C('near_miss', '🎯', `Fallo por poco: salió ${total} contra línea ${line}. Es ruido, no un error grande.`));
      const pe = projErrCause('total');
      if (pe) causes.push(pe);

      if (sport === 'soccer' && T.home && T.away) {
        const shots = (getNum(T.home, /^totalshots$/) ?? 0) + (getNum(T.away, /^totalshots$/) ?? 0);
        const sot = (getNum(T.home, /^shotsontarget$/) ?? 0) + (getNum(T.away, /^shotsontarget$/) ?? 0);
        const saves = (getNum(T.home, /^saves$/) ?? 0) + (getNum(T.away, /^saves$/) ?? 0);
        const ev = facts.events || [];
        if (over && total < line) {
          if (shots && shots < 20) causes.push(C('low_volume', '🐢', `Pocos remates en total (${shots}, ${sot} al arco): ataque flojo.`));
          if (saves >= 8) causes.push(C('keepers', '🧤', `Porteros muy inspirados (${saves} atajadas).`));
          if (ev.some((e) => e.t === 'red')) causes.push(C('red_card', '🟥', 'Hubo roja: el equipo reducido se encerró.'));
        } else if (!over && total > line) {
          if (ev.some((e) => e.t === 'pen')) causes.push(C('penalty', '🥅', 'Hubo penal (gol difícil de modelar).'));
          if (ev.some((e) => e.t === 'og')) causes.push(C('own_goal', '🙈', 'Hubo autogol (gol fortuito).'));
          if (ev.some((e) => e.t === 'goal' && e.m >= 80)) causes.push(C('late_goal', '⏰', 'Gol(es) tardío(s) después del 80\' rompieron el under.'));
          if (sot && total / sot >= 0.4) causes.push(C('clinical', '🔥', `Alta efectividad: ${total} goles con solo ${sot} tiros al arco.`));
        }
      } else if (BASKET.has(sport) && bd.home && bd.away) {
        const poss = ((bd.home.poss ?? 0) + (bd.away.poss ?? 0)) / 2;
        const basePoss = sport === 'nba' ? 99 : sport === 'ncaab' ? 68 : 66;
        const efg = ((bd.home.efg ?? 0) + (bd.away.efg ?? 0)) / 2;
        const baseEfg = sport === 'nba' ? 0.545 : 0.5;
        const fta = (bd.home.fta ?? 0) + (bd.away.fta ?? 0);
        if (over && total < line) {
          if (poss && poss < basePoss - 3) causes.push(C('slow_pace', '🐢', `Ritmo lento (~${fmt(poss, 0)} posesiones vs ~${basePoss} normal).`));
          if (efg && efg < baseEfg - 0.04) causes.push(C('cold_shooting', '🥶', `Tiro frío (eFG% ${fmt(efg * 100, 0)}% vs ~${fmt(baseEfg * 100, 0)}% normal).`));
          if (blowout) causes.push(C('blowout', '🪑', `Paliza (+${margin}): titulares sentados, menos puntos del esperado.`));
        } else if (!over && total > line) {
          if (wentOT) causes.push(C('ot', '⏱️', 'Tiempo extra sumó puntos que el modelo no incluye.'));
          if (poss && poss > basePoss + 3) causes.push(C('fast_pace', '🏃', `Ritmo rápido (~${fmt(poss, 0)} posesiones vs ~${basePoss}).`));
          if (efg && efg > baseEfg + 0.04) causes.push(C('hot_shooting', '🔥', `Tiro caliente (eFG% ${fmt(efg * 100, 0)}%).`));
          if (fta >= (sport === 'nba' ? 44 : 38)) causes.push(C('free_throws', '🛎️', `Muchos tiros libres (${fta}) alargaron el partido.`));
        }
      } else if (sport === 'tennis') {
        causes.push(C('tennis_shape', '🎾', `Marcador real ${actual.scoreStr}: ${over ? 'terminó más corto' : 'se alargó más'} de lo previsto (${total} juegos vs línea ${line}).`));
      }
    } else if (key === 'player_prop') {
      const pk = (entry.playerPicks || []).find((x) => String(x.playerId) === String(c.playerId));
      const pl = facts?.players?.[c.playerId];
      if (pl?.min != null && pl.min < 25 && BASKET.has(sport)) causes.push(C('few_minutes', '⏳', `Jugó solo ${pl.min} min${blowout ? ' (paliza)' : ' (¿faltas o rotación?)'}.`));
      if (blowout) causes.push(C('blowout', '🪑', `Paliza (+${margin}): los titulares juegan menos en el cierre.`));
      if (pk && pl && pl[pk.statKey] != null) {
        const d = Math.abs(pl[pk.statKey] - pk.line);
        if (d <= 1.5) causes.push(C('near_miss', '🎯', `Fallo por poco (${pl[pk.statKey]} vs línea ${pk.line}).`));
        if (pk.avg != null) causes.push(C('indiv_variance', '🎲', `Promedio 10 PJ ${pk.avg}: esta noche quedó en ${pl[pk.statKey]} (varianza individual).`));
      }
    } else {
      // Mercados de equipo (córners, tarjetas, tiros, rebotes, asistencias, triples, BTTS...)
      const s = simByKey[key];
      const pe = projErrCause(key);
      if (pe) causes.push(pe);
      else if (s) causes.push(C('near_miss', '🎯', `Proyectó ~${s.proj} y salió ${s.real}: error pequeño (${s.err > 0 ? '+' : ''}${s.err}); línea muy ajustada.`));
      if (key === 'cards' && T.home && T.away) {
        const fouls = (getNum(T.home, /^foulscommitted$/) ?? 0) + (getNum(T.away, /^foulscommitted$/) ?? 0);
        if (fouls) causes.push(C('fouls', '🟨', `${fouls} faltas totales en el partido.`));
      }
      if (key === 'btts' && sport === 'soccer') {
        const blank = actual.homeScore === 0 ? 'home' : 'away';
        const sotB = getNum(T[blank], /^shotsontarget$/);
        causes.push(C('btts_blank', '🥅', `${blank === 'home' ? entry.homeName : entry.awayName} no anotó${sotB != null ? ` pese a ${sotB} tiros al arco` : ''}.`));
      }
      if ((key === 'rebounds' || key === 'assists' || key === 'threes') && BASKET.has(sport) && bd.home) {
        const poss = ((bd.home.poss ?? 0) + (bd.away?.poss ?? 0)) / 2;
        if (poss) causes.push(C('pace', '🏃', `Ritmo real ~${fmt(poss, 0)} posesiones.`));
      }
    }

    if (!causes.length) {
      causes.push(C('variance', '🎲', 'Sin causa dominante en el boxscore: resultado dentro de lo que la probabilidad ya admitía (nada es 100%).'));
    }
    const codes = new Set(causes.map((x) => x.code));
    let lesson = 'Sin ajuste claro: revisar si se repite en más partidos.';
    if (codes.has('draw')) lesson = 'Con prob. de ganar < 74% en fútbol, mejor Doble Oportunidad (1X/X2).';
    else if (codes.has('star_out')) lesson = 'Penalizar más a los favoritos con bajas de estrella confirmadas.';
    else if (codes.has('blowout')) lesson = 'En spreads grandes, evitar props de titulares/over de puntos y preferir under.';
    else if (codes.has('ot')) lesson = 'Under de puntos: dejar colchón por riesgo de tiempo extra (~6%).';
    else if (codes.has('near_miss')) lesson = 'Pedir 1–2 unidades más de colchón en esta línea (la lectura era correcta).';
    else if (codes.has('proj_off')) lesson = 'Revisar la proyección base de este deporte/mercado (hay sesgo, ver tabla de sesgos).';
    else if (codes.has('fav_dominated_lost') || codes.has('three_variance') || codes.has('cold_shooting') || codes.has('hot_shooting')) lesson = 'Varianza de eficacia (no de juego): no corregir el modelo, pero bajar confianza en líneas ajustadas.';
    else if (codes.has('few_minutes')) lesson = 'Para props de jugador, exigir minutos estables y evitar partidos con riesgo de paliza.';

    misses.push({ key, label: c.label, predicted: c.predicted, real: c.real, causes: causes.slice(0, 4), lesson });
  }

  return {
    v: 1,
    builtAtISO: new Date().toISOString(),
    hasContext: !!ctx,
    hasFacts: !!facts,
    sim,
    gameNotes,
    misses,
  };
}

// =========================================================================
// 5) EXPEDIENTE ACUMULADO (persiste más allá de los 7 días del historial)
// =========================================================================
export class LearningDossier {
  constructor() {
    this.data = { v: 1, ingested: [], games: 0, checks: 0, hits: 0, causes: {}, bySportCause: {}, bias: {}, recent: [], updatedAt: null };
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(DOSSIER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.v === 1) this.data = { ...this.data, ...parsed };
      }
    } catch {
      // ignore
    }
  }

  save() {
    this.data.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(DOSSIER_KEY, JSON.stringify(this.data));
    } catch {
      // quota
    }
  }

  exportData() {
    return this.data;
  }

  adoptIfEmpty(incoming) {
    if (incoming && incoming.v === 1 && this.data.games === 0) {
      this.data = { ...this.data, ...incoming };
      this.save();
      return true;
    }
    return false;
  }

  ingestEntries(entries) {
    // V28.1: Scrub any stale legacy "Gana undefined" cached in browser localStorage dossier
    if (Array.isArray(this.data.recent) && this.data.recent.length && Array.isArray(entries)) {
      const byUid = new Map(entries.map((x) => [x.uid, x]));
      let dirty = false;
      for (const rc of this.data.recent) {
        const ref = byUid.get(rc.uid);
        const wName = ref?.prediction?.winnerName || ref?.prediction?.favName || ref?.homeName || 'Favorito';
        const wSide = ref?.prediction?.winnerSide || ref?.prediction?.favSide;
        if (Array.isArray(rc.misses)) {
          rc.misses = rc.misses.filter((mm) => {
            if (/undefined/i.test(String(mm.predicted || ''))) {
              dirty = true;
              if (wSide && ref?.actual?.winnerSide && ref.actual.winnerSide === wSide) return false;
              mm.predicted = String(mm.predicted).replace(/Gana undefined/gi, `Gana ${wName}`);
            }
            return true;
          });
        }
      }
      if (dirty) {
        this.data.recent = this.data.recent.filter((rc) => rc.misses?.length);
        this.save();
      }
    }
    const seen = new Set(this.data.ingested);
    let added = 0;
    for (const e of entries || []) {
      if (!e.actual?.settled || !e.actual.autopsy || seen.has(e.uid)) continue;
      const a = e.actual.autopsy;
      const checks = e.actual.checks || [];
      this.data.games++;
      this.data.checks += checks.length;
      this.data.hits += checks.filter((c) => c.hit).length;

      for (const m of a.misses || []) {
        for (const cz of m.causes || []) {
          const rec = this.data.causes[cz.code] || { text: cz.text, icon: cz.icon, count: 0 };
          rec.count++;
          this.data.causes[cz.code] = rec;
          const sp = (this.data.bySportCause[e.sport] = this.data.bySportCause[e.sport] || {});
          sp[cz.code] = (sp[cz.code] || 0) + 1;
        }
      }
      for (const s of a.sim || []) {
        const k = `${e.sport}:${s.key}`;
        const b = this.data.bias[k] || { sport: e.sport, key: s.key, label: s.label, n: 0, sumErr: 0, sumAbs: 0, sumPct: 0 };
        b.n++;
        b.sumErr += s.err;
        b.sumAbs += Math.abs(s.err);
        b.sumPct += s.errPct ?? 0;
        this.data.bias[k] = b;
      }
      if ((a.misses || []).length) {
        this.data.recent.unshift({
          uid: e.uid, sport: e.sport, emoji: e.emoji, league: e.leagueLabel,
          home: e.homeName, away: e.awayName, score: e.actual.scoreStr, kickoffISO: e.kickoffISO,
          misses: a.misses.map((m) => ({ label: m.label, predicted: m.predicted, real: m.real, causes: m.causes.map((c) => `${c.icon} ${c.text}`), lesson: m.lesson })),
        });
        this.data.recent = this.data.recent.slice(0, 60);
      }
      seen.add(e.uid);
      this.data.ingested.push(e.uid);
      added++;
    }
    if (this.data.ingested.length > 3000) this.data.ingested = this.data.ingested.slice(-3000);
    if (added) this.save();
    return added;
  }

  getReport() {
    const d = this.data;
    const totalMissCauses = Object.values(d.causes).reduce((s, c) => s + c.count, 0) || 1;
    const topCauses = Object.entries(d.causes)
      .map(([code, c]) => ({ code, ...c, pct: +((c.count / totalMissCauses) * 100).toFixed(0) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const bias = Object.values(d.bias)
      .map((b) => {
        const meanErr = b.sumErr / b.n;
        const meanPct = b.sumPct / b.n;
        let suggestion = 'Muestra pequeña (se necesitan ≥3 partidos).';
        if (b.n >= 3) {
          if (Math.abs(meanPct) >= 6) {
            suggestion = `El modelo ${meanPct < 0 ? 'sobreestima' : 'subestima'} ~${Math.abs(Math.round(meanPct))}%. Ajuste sugerido: ${meanPct < 0 ? 'bajar' : 'subir'} la proyección base o pedir más colchón en la línea.`;
          } else {
            suggestion = `Sin sesgo claro (error medio ${Math.round(meanPct)}%).`;
          }
        }
        return { ...b, meanErr: +meanErr.toFixed(1), meanAbsErr: +(b.sumAbs / b.n).toFixed(1), meanPct: +meanPct.toFixed(0), suggestion };
      })
      .filter((b) => b.n >= 2)
      .sort((a, b) => Math.abs(b.meanPct) - Math.abs(a.meanPct))
      .slice(0, 14);
    return {
      games: d.games,
      checks: d.checks,
      hits: d.hits,
      misses: d.checks - d.hits,
      topCauses,
      bias,
      recent: d.recent,
      updatedAt: d.updatedAt,
    };
  }
}

// =========================================================================
// 6) ESTUDIAR PARTIDOS YA TERMINADOS QUE AÚN NO TIENEN AUTOPSIA (retroactivo, por lotes)
// =========================================================================
export async function studyPastGames(historyMgr, { limit = 5 } = {}) {
  const todo = historyMgr.entries
    .filter((e) => e.actual?.settled && !e.actual.facts && e.sport !== 'tennis' && e.leaguePath && e.espnEventId && !e.actual.studyTried)
    .slice(0, limit);
  let done = 0;
  for (const e of todo) {
    e.actual.studyTried = true;
    try {
      const data = await fetchEspnJson(`${ESPN_SITE}/${e.leaguePath}/summary?event=${e.espnEventId}`);
      const facts = extractGameFacts(data, e);
      if (!facts) continue;
      e.actual.facts = facts;
      if (e.playerPicks?.length && !e.actual.playerGraded) {
        const pc = gradePlayerPicks(e, facts);
        if (pc.length) e.actual.checks = [...(e.actual.checks || []), ...pc];
        e.actual.playerGraded = true;
      }
      e.actual.autopsy = buildAutopsy(e, e.actual);
      done++;
    } catch {
      // se reintentará solo si el usuario pulsa "Estudiar ahora" (studyTried se limpia ahí)
    }
  }
  if (todo.length) await historyMgr.save();
  return done;
}

export function resetStudyFlags(historyMgr) {
  for (const e of historyMgr.entries) if (e.actual?.studyTried && !e.actual.facts) delete e.actual.studyTried;
}

// =========================================================================
// 7) SELLAR PROPS POR JUGADOR ANTES DEL PARTIDO (NBA / NCAAB / NCAAW / NHL)
// =========================================================================
export async function sealPlayerPicksForUpcoming(matches, historyMgr, { maxPerRun = 3 } = {}) {
  const nowMs = Date.now();
  const byUid = new Map(historyMgr.entries.map((e) => [e.uid, e]));
  const cands = (matches || [])
    .filter((m) => {
      const e = byUid.get(m.uid);
      if (!e || e.playerPicks || e.playerPicksTried) return false;
      if (m.state !== 'pre' || !PLAYER_PICK_SPORTS.has(m.sport) || !m.dateISO || !m.espnEventId) return false;
      const ko = new Date(m.dateISO).getTime();
      return ko > nowMs && ko - nowMs <= 10 * 3600000;
    })
    .sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO))
    .slice(0, maxPerRun);

  let sealed = 0;
  for (const m of cands) {
    const entry = byUid.get(m.uid);
    entry.playerPicksTried = true;
    try {
      const summary = await fetchEspnJson(`${ESPN_SITE}/${m.leaguePath}/summary?event=${m.espnEventId}`);
      if (new Date(m.dateISO).getTime() <= Date.now()) continue; // jamás sellar con el partido iniciado
      const pp = await analyzeMatchPlayerProps(m, summary, { home: m.home.injuries || [], away: m.away.injuries || [] });
      // V29 Anti-Padding Filter: reject trivial 0.5-rebound / 0.5-assist props! Only seal realistic sportsbook market lines!
      const isRealisticMarketLine = (pk) => {
        if (!pk || typeof pk.line !== 'number') return false;
        const k = String(pk.statKey || '').toLowerCase();
        if (k === 'pts') return pk.line >= 5.5;
        if (k === 'reb') return pk.line >= 2.5;
        if (k === 'ast') return pk.line >= 1.5;
        if (k === '3pm') return pk.line >= 0.5 && (pk.avg || 0) >= 1.4;
        if (k === 'sog') return pk.line >= 1.5;
        return pk.line >= 1.0;
      };
      const picks = buildPlayerPickList(pp.players, m.sport, { minProb: 74, maxPerPlayer: 1, max: 5 })
        .filter(isRealisticMarketLine)
        .map((pk) => ({
          playerId: pk.playerId, name: pk.name, teamSide: pk.teamSide, statKey: pk.statKey, statLabel: pk.statLabel,
          line: pk.line, dir: pk.dir, probPct: pk.probPct, hitCount: pk.hitCount, n: pk.n, avg: pk.avg, text: pk.text,
        }));
      if (picks.length) {
        entry.playerPicks = picks;
        entry.playerPicksLockedAtISO = new Date().toISOString();
        entry.playerPicksHash = await sha256Short(`pp|${entry.uid}|${entry.playerPicksLockedAtISO}|${JSON.stringify(picks)}`);
        sealed++;
      }
    } catch {
      // sin summary/gamelogs: no se sella nada (nunca se inventa)
    }
  }
  if (cands.length) await historyMgr.save();
  return sealed;
}
