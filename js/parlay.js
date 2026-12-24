// SportIQ 24/7 v5 — Draftea Portfolio Optimizer Across ALL Games & ALL Markets (25 Legs / 25,000x Cap)

import { getTier } from './config.js';
import { applyDrafteaBooster, computeCorrelatedParlayProb } from './math.js';

export const DRAFTEA_LIMITS = {
  maxLegs: 25,
  maxOdds: 25000,
};

const STORAGE_KEY = 'sportiq247_parlay_v1';

// V16: en baloncesto, rebotes/asistencias/triples "totales de equipo" NO existen como apuesta en Draftea (solo por jugador)
const BASKET_SPORTS = new Set(['nba', 'ncaab', 'ncaaw']);
const TEAM_TOTAL_NOT_BETTABLE = new Set(['rebounds', 'assists', 'threes']);
export function isNonBettableTeamTotal(sport, key) {
  return BASKET_SPORTS.has(sport) && TEAM_TOTAL_NOT_BETTABLE.has(key);
}

function makeLegFromMatch(match, useOptimalPlay = true) {
  const opt = useOptimalPlay && match.analysis.optimalPlay ? match.analysis.optimalPlay : null;
  const probPct = opt ? opt.probPct : match.analysis.probPct;
  const odds = opt ? opt.estOdds : match.analysis.estOdds;
  const pick = opt ? opt.label : match.analysis.recAction;
  const fairOdds = opt ? opt.fairOdds : match.analysis.fairOdds;
  const tier = getTier(probPct);

  return {
    uid: match.uid,
    matchUid: match.uid,
    sport: match.sport,
    emoji: match.emoji,
    leagueLabel: match.leagueLabel,
    matchup: `${match.home.name} vs ${match.away.name}`,
    pick,
    marketType: opt ? opt.marketType : 'winner',
    dir: opt?.marketType?.includes('under') ? 'under' : 'over',
    probPct,
    odds,
    fairOdds,
    customOdds: false,
    tierShort: tier.short,
    tierColor: tier.color,
    timeLocal: match.timeLocal,
  };
}

// Compute composite v6 optimization score combining model optScore + real 7-day empirical weights - invisible trap penalties
function computeV6OptScore(m, empiricalWeights = {}) {
  const opt = m.analysis.optimalPlay || { probPct: m.analysis.probPct, optScore: m.analysis.probPct, marketType: 'winner' };
  let score = opt.optScore;

  // Apply real 7-day self-calibration bonus/penalty by sport:market
  const mkKey =
    opt.marketType === 'over_goals' || opt.marketType === 'under_goals'
      ? 'goals'
      : opt.marketType === 'over_games' || opt.marketType === 'under_games'
      ? 'games'
      : opt.marketType === 'over_points' || opt.marketType === 'under_points'
      ? 'points'
      : 'winner';
  const empBonus = empiricalWeights[`${m.sport}:${mkKey}`] || 0;
  score += empBonus;

  // Reward sharp steam in favor; heavily penalize sharp money against (RLM) or missing star scorer!
  if (m.analysis.steamSignal?.type === 'for') score += 3.0;
  if (m.analysis.steamSignal?.type === 'against') score -= 9.5;
  if (m.analysis.starInjuryAlert?.length) score -= 11.0;

  return score;
}

function sortSafestWinner(a, b, empiricalWeights = {}) {
  const trapA = (a.analysis.steamSignal?.type === 'against' ? 8 : 0) + (a.analysis.starInjuryAlert?.length ? 10 : 0);
  const trapB = (b.analysis.steamSignal?.type === 'against' ? 8 : 0) + (b.analysis.starInjuryAlert?.length ? 10 : 0);
  const effA = a.analysis.probPct - trapA + (empiricalWeights[`${a.sport}:winner`] || 0) * 0.4;
  const effB = b.analysis.probPct - trapB + (empiricalWeights[`${b.sport}:winner`] || 0) * 0.4;
  if (Math.abs(effB - effA) >= 0.4) return effB - effA;
  const entA = a.analysis.entropy?.bits ?? 1;
  const entB = b.analysis.entropy?.bits ?? 1;
  if (entA !== entB) return entA - entB;
  return new Date(a.dateISO) - new Date(b.dateISO);
}

// Portfolio Optimizer sorting across ALL games using v6 self-calibrated score
function sortOptimalAllGames(a, b, empiricalWeights = {}) {
  const sA = computeV6OptScore(a, empiricalWeights);
  const sB = computeV6OptScore(b, empiricalWeights);
  if (Math.abs(sB - sA) >= 0.2) return sB - sA;
  return new Date(a.dateISO) - new Date(b.dateISO);
}

// Sort by highest Mathematical Expected Value (+EV%) across all games
function sortMaxEV(a, b) {
  const evA = a.analysis.optimalPlay?.evPct ?? a.analysis.ev?.evPct ?? -10;
  const evB = b.analysis.optimalPlay?.evPct ?? b.analysis.ev?.evPct ?? -10;
  if (evB !== evA) return evB - evA;
  return (b.analysis.optimalPlay?.probPct || b.analysis.probPct) - (a.analysis.optimalPlay?.probPct || a.analysis.probPct);
}

export class ParlayManager {
  constructor() {
    this.legs = [];
    this.stake = 15;
    this.boostPct = 0;
    this.lastAutoLabel = '';
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.legs = Array.isArray(parsed.legs) ? parsed.legs.slice(0, DRAFTEA_LIMITS.maxLegs) : [];
        if (parsed.stake > 0) this.stake = parsed.stake;
        if (Number.isFinite(parsed.boostPct) && parsed.boostPct >= 0) this.boostPct = parsed.boostPct;
        if (typeof parsed.lastAutoLabel === 'string') this.lastAutoLabel = parsed.lastAutoLabel;
      }
    } catch {
      this.legs = [];
    }
  }

  save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          legs: this.legs,
          stake: this.stake,
          boostPct: this.boostPct,
          lastAutoLabel: this.lastAutoLabel,
        })
      );
    } catch {
      // Ignore storage quota
    }
  }

  has(uid) {
    return this.legs.some((l) => l.uid === uid);
  }

  hasStatLeg(matchUid, statKey) {
    const legUid = statKey === 'winner' ? matchUid : `${matchUid}::${statKey}`;
    return this.legs.some((l) => l.uid === legUid);
  }

  // V12 Correlated Same-Game Parlay (SGP) support: add/remove ANY individual stat row from a match!
  toggleStatMarket(match, statRow) {
    if (!match || !statRow) return { action: 'noop' };
    if (statRow.key === 'winner') return this.toggle(match, false);

    const legUid = `${match.uid}::${statRow.key}`;
    const idx = this.legs.findIndex((l) => l.uid === legUid);
    if (idx >= 0) {
      this.legs.splice(idx, 1);
      this.lastAutoLabel = '';
      this.save();
      return { action: 'removed' };
    }
    if (isNonBettableTeamTotal(match.sport, statRow.key)) {
      return { action: 'blocked_team_total' };
    }
    if (this.legs.length >= DRAFTEA_LIMITS.maxLegs) {
      return { action: 'blocked_max_legs' };
    }

    const probPct = Math.max(10, Math.min(96, Number(statRow.probPct) || 55));
    const fairOdds = +(100 / probPct).toFixed(2);
    const estOdds = +Math.max(1.04, fairOdds * 0.94).toFixed(2);
    const tier = getTier(probPct);

    const nextLeg = {
      uid: legUid,
      matchUid: match.uid,
      sport: match.sport,
      emoji: statRow.icon || match.emoji,
      leagueLabel: match.leagueLabel,
      matchup: `${match.home.name} vs ${match.away.name}`,
      pick: statRow.pickLabel,
      marketType: statRow.key,
      dir: statRow.dir || 'over',
      probPct,
      odds: estOdds,
      fairOdds,
      customOdds: false,
      tierShort: tier.short,
      tierColor: tier.color,
      timeLocal: match.timeLocal,
    };

    const currentOdds = this.legs.reduce((acc, l) => acc * Math.max(1.01, Number(l.odds) || 1.1), 1);
    const projectedOdds = currentOdds * estOdds;
    if (projectedOdds > DRAFTEA_LIMITS.maxOdds) {
      return { action: 'blocked_max_odds', projectedOdds: +projectedOdds.toFixed(2) };
    }
    this.legs.push(nextLeg);
    this.lastAutoLabel = '';
    this.save();
    return { action: 'added', leg: nextLeg };
  }

  // V16: PROPS POR JUGADOR ("Pepito ↑ 1.5 Rebotes") como pata del ticket
  hasPlayerProp(pickUid) {
    return this.legs.some((l) => l.uid === pickUid);
  }

  togglePlayerProp(match, pick) {
    if (!match || !pick) return { action: 'noop' };
    const legUid = `${match.uid}::${pick.uid}`;
    const idx = this.legs.findIndex((l) => l.uid === legUid);
    if (idx >= 0) {
      this.legs.splice(idx, 1);
      this.lastAutoLabel = '';
      this.save();
      return { action: 'removed' };
    }
    if (this.legs.length >= DRAFTEA_LIMITS.maxLegs) return { action: 'blocked_max_legs' };

    const probPct = Math.max(10, Math.min(96, Number(pick.probPct) || 55));
    const fairOdds = +(100 / probPct).toFixed(2);
    const estOdds = +Math.max(1.04, fairOdds * 0.94).toFixed(2);
    const tier = getTier(probPct);
    const nextLeg = {
      uid: legUid,
      matchUid: match.uid,
      sport: match.sport,
      emoji: '🧑‍🎤',
      leagueLabel: match.leagueLabel,
      matchup: `${match.home.name} vs ${match.away.name}`,
      pick: pick.text,
      marketType: 'player_prop',
      dir: pick.dir || 'over',
      probPct,
      odds: estOdds,
      fairOdds,
      customOdds: false,
      tierShort: tier.short,
      tierColor: tier.color,
      timeLocal: match.timeLocal,
    };
    const currentOdds = this.legs.reduce((acc, l) => acc * Math.max(1.01, Number(l.odds) || 1.1), 1);
    if (currentOdds * estOdds > DRAFTEA_LIMITS.maxOdds) {
      return { action: 'blocked_max_odds', projectedOdds: +(currentOdds * estOdds).toFixed(2) };
    }
    this.legs.push(nextLeg);
    this.lastAutoLabel = '';
    this.save();
    return { action: 'added', leg: nextLeg };
  }

  // V18: Generic custom market / Draftea period / adjustable line / player card leg toggler!
  toggleCustomLeg(match, { uid, pick, marketType = 'custom', dir = 'over', probPct = 65, emoji = null }) {
    if (!match || !uid || !pick) return { action: 'noop' };
    const fullUid = uid.startsWith(match.uid) ? uid : `${match.uid}::${uid}`;
    const idx = this.legs.findIndex((l) => l.uid === fullUid);
    if (idx >= 0) {
      this.legs.splice(idx, 1);
      this.lastAutoLabel = '';
      this.save();
      return { action: 'removed' };
    }
    if (this.legs.length >= DRAFTEA_LIMITS.maxLegs) return { action: 'blocked_max_legs' };

    const cleanProb = Math.max(8, Math.min(96, Number(probPct) || 55));
    const fairOdds = +(100 / cleanProb).toFixed(2);
    const estOdds = +Math.max(1.04, fairOdds * 0.94).toFixed(2);
    const tier = getTier(cleanProb);
    const nextLeg = {
      uid: fullUid,
      matchUid: match.uid,
      sport: match.sport,
      emoji: emoji || match.emoji,
      leagueLabel: match.leagueLabel,
      matchup: `${match.home.name} vs ${match.away.name}`,
      pick,
      marketType,
      dir,
      probPct: +cleanProb.toFixed(1),
      odds: estOdds,
      fairOdds,
      customOdds: false,
      tierShort: tier.short,
      tierColor: tier.color,
      timeLocal: match.timeLocal,
    };
    const currentOdds = this.legs.reduce((acc, l) => acc * Math.max(1.01, Number(l.odds) || 1.1), 1);
    if (currentOdds * estOdds > DRAFTEA_LIMITS.maxOdds) {
      return { action: 'blocked_max_odds', projectedOdds: +(currentOdds * estOdds).toFixed(2) };
    }
    this.legs.push(nextLeg);
    this.lastAutoLabel = '';
    this.save();
    return { action: 'added', leg: nextLeg };
  }

  toggle(match, useOptimalPlay = true) {
    const idx = this.legs.findIndex((l) => l.uid === match.uid);
    if (idx >= 0) {
      this.legs.splice(idx, 1);
      this.lastAutoLabel = '';
      this.save();
      return { action: 'removed' };
    }
    if (this.legs.length >= DRAFTEA_LIMITS.maxLegs) {
      return { action: 'blocked_max_legs' };
    }
    const nextLeg = makeLegFromMatch(match, useOptimalPlay);
    const currentOdds = this.legs.reduce((acc, l) => acc * Math.max(1.01, Number(l.odds) || 1.1), 1);
    const projectedOdds = currentOdds * Math.max(1.01, Number(nextLeg.odds) || 1.1);
    if (projectedOdds > DRAFTEA_LIMITS.maxOdds) {
      return { action: 'blocked_max_odds', projectedOdds: +projectedOdds.toFixed(2) };
    }
    this.legs.push(nextLeg);
    this.lastAutoLabel = '';
    this.save();
    return { action: 'added', leg: nextLeg };
  }

  updateLegOdds(uid, newOddsVal) {
    const num = Number(newOddsVal);
    if (!Number.isFinite(num) || num < 1.01 || num > 500) return false;
    const leg = this.legs.find((l) => l.uid === uid);
    if (!leg) return false;
    leg.odds = +num.toFixed(2);
    leg.customOdds = true;
    this.save();
    return true;
  }

  setBooster(pct) {
    const n = Number(pct);
    if (Number.isFinite(n) && n >= 0 && n <= 200) {
      this.boostPct = n;
      this.save();
    }
  }

  remove(uid) {
    this.legs = this.legs.filter((l) => l.uid !== uid);
    this.lastAutoLabel = '';
    this.save();
  }

  clear() {
    this.legs = [];
    this.lastAutoLabel = '';
    this.save();
  }

  setStake(val) {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 1) {
      this.stake = n;
      this.save();
    }
  }

  _pickRespectingLimits(pool, maxCount, useOptimalPlay = true, maxOdds = DRAFTEA_LIMITS.maxOdds) {
    const chosen = [];
    let runningOdds = 1;
    let hitOddsCap = false;

    for (const m of pool) {
      if (chosen.length >= maxCount) break;
      const leg = makeLegFromMatch(m, useOptimalPlay);
      const legOdds = Math.max(1.01, Number(leg.odds) || 1.1);
      if (runningOdds * legOdds <= maxOdds) {
        chosen.push(leg);
        runningOdds *= legOdds;
      } else {
        hitOddsCap = true;
      }
    }

    return {
      chosen,
      totalOdds: chosen.length ? +runningOdds.toFixed(2) : 0,
      hitOddsCap,
      hitLegsCap: chosen.length >= maxCount,
    };
  }

  // 1) TICKET SEGURO AUTOMÁTICO (5 rocas ≥80%, sin NHL, sin B2B, sin RLM contra ni baja estrella)
  autoBuildBlindado(matches, empiricalWeights = {}) {
    const isFavB2B = (m) => (m.analysis.favSide === 'home' ? m.home.isB2B : m.away.isB2B);
    const isClean = (m) =>
      m.state === 'pre' &&
      m.sport !== 'nhl' &&
      !isFavB2B(m) &&
      m.analysis.steamSignal?.type !== 'against' &&
      !m.analysis.starInjuryAlert?.length;

    let pool = matches.filter((m) => isClean(m) && m.analysis.probPct >= 80).sort((a, b) => sortSafestWinner(a, b, empiricalWeights));

    let used75Fallback = false;
    if (pool.length < 3) {
      pool = matches.filter((m) => isClean(m) && m.analysis.probPct >= 74.5).sort((a, b) => sortSafestWinner(a, b, empiricalWeights));
      used75Fallback = true;
    }

    const res = this._pickRespectingLimits(pool, 5, false, DRAFTEA_LIMITS.maxOdds);
    this.legs = res.chosen;
    this.stake = 20;
    this.lastAutoLabel = '🛡️ Seguro Auto v6';
    this.save();

    return {
      count: res.chosen.length,
      totalOdds: res.totalOdds,
      minProb: res.chosen.length ? Math.min(...res.chosen.map((l) => l.probPct)) : 0,
      used75Fallback,
    };
  }

  // 2) ÓPTIMO IA DE TODOS LOS JUEGOS (Auto-Calibrado con últimos 7 días reales)
  autoBuildAllGamesOptimal(matches, targetLegs = 10, empiricalWeights = {}) {
    const pre = matches.filter((m) => m.state === 'pre' && m.analysis);
    const bySport = new Map();
    for (const m of [...pre].sort((a, b) => sortOptimalAllGames(a, b, empiricalWeights))) {
      if (!bySport.has(m.sport)) bySport.set(m.sport, []);
      bySport.get(m.sport).push(m);
    }
    const diversified = [];
    let round = 0;
    while (diversified.length < pre.length) {
      let addedAny = false;
      for (const [, list] of bySport) {
        if (list[round]) {
          diversified.push(list[round]);
          addedAny = true;
        }
      }
      if (!addedAny) break;
      round++;
    }

    const res = this._pickRespectingLimits(diversified, Math.min(DRAFTEA_LIMITS.maxLegs, targetLegs), true, DRAFTEA_LIMITS.maxOdds);
    this.legs = res.chosen;
    this.stake = 10;
    this.lastAutoLabel = '🌐 Óptimo SportIQ (Multideporte)';
    this.save();

    const multiMarketCount = res.chosen.filter((l) => l.marketType !== 'winner').length;
    return {
      count: res.chosen.length,
      totalOdds: res.totalOdds,
      multiMarketCount,
      sportsCount: new Set(res.chosen.map((l) => l.sport)).size,
    };
  }

  // 3) TICKET A MEDIDA (N PATAS, 2–25) CON MODO: 'optimal_all' | 'safe_winner' | 'max_ev'
  autoBuildSafeCustom(matches, requestedLegs = 12, mode = 'optimal_all', empiricalWeights = {}) {
    const targetLegs = Math.max(2, Math.min(DRAFTEA_LIMITS.maxLegs, Math.round(Number(requestedLegs) || 12)));
    const pre = matches.filter((m) => m.state === 'pre' && m.analysis);

    let pool;
    let useOptimal = true;
    let labelPrefix = '🎛️ Óptimo';

    if (mode === 'safe_winner') {
      useOptimal = false;
      labelPrefix = '🛡️ Seguro';
      const nonNhl = pre.filter((m) => m.sport !== 'nhl').sort((a, b) => sortSafestWinner(a, b, empiricalWeights));
      const nhl = pre.filter((m) => m.sport === 'nhl').sort((a, b) => sortSafestWinner(a, b, empiricalWeights));
      pool = [...nonNhl, ...nhl];
    } else if (mode === 'max_ev') {
      useOptimal = true;
      labelPrefix = '📈 +EV';
      pool = [...pre].sort(sortMaxEV);
    } else {
      useOptimal = true;
      labelPrefix = '🌐 Mixto IA';
      pool = [...pre].sort((a, b) => sortOptimalAllGames(a, b, empiricalWeights));
    }

    const res = this._pickRespectingLimits(pool, targetLegs, useOptimal, DRAFTEA_LIMITS.maxOdds);
    this.legs = res.chosen;
    this.stake = targetLegs <= 6 ? 20 : targetLegs <= 10 ? 10 : 5;
    this.lastAutoLabel = `${labelPrefix} ${res.chosen.length} Patas`;
    this.save();

    const below75Count = res.chosen.filter((l) => l.probPct < 74.5).length;
    return {
      count: res.chosen.length,
      requested: targetLegs,
      totalOdds: res.totalOdds,
      below75Count,
      hitOddsCap: res.hitOddsCap,
      mode,
    };
  }

  // 4) V29 OPTIMIZADOR INTELIGENTE 20x–25x+ (Máxima Probabilidad Real por Unidad de Momio + Correlación SGP + Cero Trampas!)
  // En lugar de amontonar 14 patas de 1.20x o volados NHL/NCAAW, selecciona los picks con mayor
  // eficiencia matemática [log(prob) / log(odds)], consenso de eficiencia ajustada y +EV, usando el mínimo de patas!
  autoBuildDrafteaMax(matches, empiricalWeights = {}, targetOdds = 25) {
    const pre = (matches || []).filter((m) => m.state === 'pre' && m.analysis);
    const candidates = [];

    for (const m of pre) {
      const an = m.analysis;
      // Strict anti-trap gate: NEVER put RLM-against, star-injured favorites, or high-variance NHL coinflips into 20x–25x tickets!
      if (an.steamSignal?.type === 'against') continue;
      if (an.starInjuryAlert?.length) continue;
      if (m.sport === 'nhl' && an.probPct < 69) continue;
      if (m.sport === 'ncaaw' && an.probPct < 74) continue;

      const leg = makeLegFromMatch(m, true);
      if (leg.probPct < 62 || leg.odds < 1.16 || leg.odds > 2.45) continue;

      // Information-theoretic parlay efficiency: maximizes real joint hit probability for any target multiplier!
      // Higher prob^(1/ln(odds)) + positive +EV edge + KenPom/Market consensus - uncertainty penalty
      const logEff = Math.log(Math.max(0.1, leg.probPct / 100)) / Math.log(Math.max(1.05, leg.odds));
      const evEdge = Math.max(-4, Math.min(12, an.ev?.evPct || 0)) * 0.018;
      const kpCons = an.kenpom ? (Math.abs(an.probPct - an.kenpom.effFavPct) <= 8 ? 0.06 : -0.04) : 0;
      const empEdge = (empiricalWeights[`${m.sport}:winner`] || 0) * 0.01;
      const uncPen = an.uncertaintyGrade === 'ALTA VARIANZA' ? -0.08 : an.uncertaintyGrade === 'PRECISA' ? 0.05 : 0;
      const effScore = logEff + evEdge + kpCons + empEdge + uncPen;

      candidates.push({ m, leg, effScore });

      // Positive-correlation SGP booster candidate in Soccer (e.g. Strong Favorite + Over 1.5 Goals when expected total >= 2.75!)
      if (m.sport === 'soccer' && an.poisson && an.poisson.expectedTotal >= 2.75 && an.probPct >= 66 && an.poisson.over15Pct >= 78) {
        const sgpProb = +Math.min(82, (an.probPct * 0.88 + an.poisson.over15Pct * 0.12) * 0.88).toFixed(1);
        const sgpOdds = +Math.max(1.38, Math.min(2.35, (100 / sgpProb) * 1.02)).toFixed(2);
        const tier = getTier(sgpProb);
        candidates.push({
          m,
          effScore: Math.log(sgpProb / 100) / Math.log(sgpOdds) + 0.07,
          leg: {
            uid: `${m.uid}::sgp_win_o15`,
            matchUid: m.uid,
            sport: m.sport,
            emoji: '⚽',
            leagueLabel: m.leagueLabel,
            matchup: `${m.home.name} vs ${m.away.name}`,
            pick: `Combo Correlacionado: ${an.favName} + ↑1.5 Goles`,
            marketType: 'sgp_correlated',
            dir: 'over',
            probPct: sgpProb,
            odds: sgpOdds,
            fairOdds: +(100 / sgpProb).toFixed(2),
            customOdds: false,
            tierShort: tier.short,
            tierColor: tier.color,
            timeLocal: m.timeLocal,
          },
        });
      }
    }

    candidates.sort((a, b) => b.effScore - a.effScore || b.leg.probPct - a.leg.probPct);

    const chosen = [];
    const usedMatch = new Set();
    let accOdds = 1;
    let accProb = 1;

    for (const c of candidates) {
      if (chosen.length >= 14) break;
      if (usedMatch.has(c.m.uid)) continue;
      if (accOdds >= targetOdds && chosen.length >= 4) break;
      if (accOdds * c.leg.odds > Math.min(DRAFTEA_LIMITS.maxOdds, targetOdds * 2.2)) continue;
      usedMatch.add(c.m.uid);
      chosen.push(c.leg);
      accOdds *= c.leg.odds;
      accProb *= c.leg.probPct / 100;
    }

    // Fallback if strict slate had fewer legs than needed to reach targetOdds
    if (chosen.length < 4 || accOdds < targetOdds * 0.75) {
      const rest = pre
        .filter((m) => !usedMatch.has(m.uid) && m.sport !== 'nhl')
        .sort((a, b) => sortOptimalAllGames(a, b, empiricalWeights));
      for (const m of rest) {
        if (chosen.length >= DRAFTEA_LIMITS.maxLegs || accOdds >= targetOdds) break;
        const leg = makeLegFromMatch(m, true);
        if (accOdds * leg.odds > DRAFTEA_LIMITS.maxOdds) break;
        usedMatch.add(m.uid);
        chosen.push(leg);
        accOdds *= leg.odds;
        accProb *= leg.probPct / 100;
      }
    }

    this.legs = chosen;
    this.stake = 5;
    this.lastAutoLabel = `🚀 Optimizador ${Math.round(accOdds)}x (Máx. Prob. Real)`;
    this.save();

    return {
      count: chosen.length,
      totalOdds: +accOdds.toFixed(2),
      realJointProbPct: +(accProb * 100).toFixed(2),
      hitOddsCap: accOdds >= DRAFTEA_LIMITS.maxOdds,
      hitLegsCap: chosen.length >= DRAFTEA_LIMITS.maxLegs,
    };
  }

  autoBuildSonadora(matches) {
    return this.autoBuildDrafteaMax(matches, {}, 25);
  }

  // V15 CUSTOM MULTI-SPORT SAFE TICKET BUILDER (2–25 patas, elige 1 o varios deportes, estrictamente del 100% hacia abajo!)
  autoBuildFilteredSafeTicket(matches, { targetLegs = 25, sports = null, marketMode = 'all_safe', empiricalWeights = {} } = {}) {
    const reqLegs = Math.max(2, Math.min(DRAFTEA_LIMITS.maxLegs, Math.round(Number(targetLegs) || 25)));
    const allowedSports = sports instanceof Set && sports.size > 0 ? sports : null;
    const pre = (matches || []).filter(
      (m) => m.state === 'pre' && m.analysis && (!allowedSports || allowedSports.has(m.sport))
    );

    // For every match in the selected sports, find its SINGLE SAFEST play according to marketMode!
    const candidates = [];
    for (const m of pre) {
      const an = m.analysis;
      const isTrap =
        an.steamSignal?.type === 'against' ||
        (an.starInjuryAlert && an.starInjuryAlert.length > 0);
      const isFavB2B = an.favSide === 'home' ? m.home.isB2B : m.away.isB2B;
      const trapPenalty = (isTrap ? 6.5 : 0) + (isFavB2B ? 2.5 : 0);

      let chosenLeg = makeLegFromMatch(m, false); // Pure winner baseline

      if (marketMode !== 'winners_only') {
        // Compare optimalPlay + statMarkets (Corners, Goals, Cards, 1X/X2, Rebounds, Assists, Threes) for highest TRUE safety!
        let bestProb = chosenLeg.probPct;
        let bestLeg = chosenLeg;

        const optLeg = makeLegFromMatch(m, true);
        if (optLeg.probPct > bestProb + 1.0) {
          bestProb = optLeg.probPct;
          bestLeg = optLeg;
        }

        if (m.sport === 'soccer' && an.poisson) {
          const dcP = an.favSide === 'home' ? an.poisson.doubleChance1XPct : an.poisson.doubleChanceX2Pct;
          if (dcP > bestProb + 2.0 && an.probPct < 80) {
            const dcOdds = +Math.max(1.04, (100 / Math.max(10, dcP)) * 0.94).toFixed(2);
            const tier = getTier(dcP);
            bestProb = dcP;
            bestLeg = {
              uid: m.uid,
              matchUid: m.uid,
              sport: m.sport,
              emoji: m.emoji,
              leagueLabel: m.leagueLabel,
              matchup: `${m.home.name} vs ${m.away.name}`,
              pick: `Doble Oportunidad ${an.favName} o Empate (${an.favSide === 'home' ? '1X' : 'X2'})`,
              marketType: 'double_chance',
              dir: 'over',
              probPct: dcP,
              odds: dcOdds,
              fairOdds: +(100 / dcP).toFixed(2),
              customOdds: false,
              tierShort: tier.short,
              tierColor: tier.color,
              timeLocal: m.timeLocal,
            };
          }
        }

        if (marketMode === 'hot_markets') {
          const hotKeys = new Set(['corners', 'goals', 'cards', 'threes', 'assists', 'rebounds', 'games']);
          for (const sm of an.statMarkets || []) {
            if (!hotKeys.has(sm.key) || sm.probPct < 74 || isNonBettableTeamTotal(m.sport, sm.key)) continue;
            const bonus = (empiricalWeights[`${m.sport}:${sm.key}`] || 0) * 0.35;
            if (sm.probPct + bonus > bestProb + 1.5) {
              const sOdds = +Math.max(1.05, (100 / sm.probPct) * 0.94).toFixed(2);
              const tier = getTier(sm.probPct);
              bestProb = sm.probPct;
              bestLeg = {
                uid: `${m.uid}::${sm.key}`,
                matchUid: m.uid,
                sport: m.sport,
                emoji: sm.icon || m.emoji,
                leagueLabel: m.leagueLabel,
                matchup: `${m.home.name} vs ${m.away.name}`,
                pick: sm.pickLabel,
                marketType: sm.key,
                dir: sm.dir || 'over',
                probPct: sm.probPct,
                odds: sOdds,
                fairOdds: +(100 / sm.probPct).toFixed(2),
                customOdds: false,
                tierShort: tier.short,
                tierColor: tier.color,
                timeLocal: m.timeLocal,
              };
            }
          }
        }

        chosenLeg = bestLeg;
      }

      candidates.push({
        leg: chosenLeg,
        rankScore: chosenLeg.probPct - trapPenalty,
        probPct: chosenLeg.probPct,
        dateMs: m.dateISO ? new Date(m.dateISO).getTime() : Infinity,
      });
    }

    // Strictly sort from 100% downward (clean high-probability rocks first!)
    candidates.sort((a, b) => {
      if (Math.abs(b.rankScore - a.rankScore) >= 0.3) return b.rankScore - a.rankScore;
      if (b.probPct !== a.probPct) return b.probPct - a.probPct;
      return a.dateMs - b.dateMs;
    });

    const chosen = [];
    let runningOdds = 1;
    let hitOddsCap = false;
    for (const c of candidates) {
      if (chosen.length >= reqLegs) break;
      const o = Math.max(1.01, Number(c.leg.odds) || 1.1);
      if (runningOdds * o <= DRAFTEA_LIMITS.maxOdds) {
        chosen.push(c.leg);
        runningOdds *= o;
      } else {
        hitOddsCap = true;
      }
    }

    chosen.sort((a, b) => b.probPct - a.probPct); // orden estricto 100% → abajo
    this.legs = chosen;
    this.stake = reqLegs <= 6 ? 20 : reqLegs <= 12 ? 10 : 5;
    const sportNames = allowedSports ? Array.from(allowedSports).map((s) => s.toUpperCase()).join('+') : 'TODOS';
    this.lastAutoLabel = `🎯 Seguro ${chosen.length} Patas (${sportNames})`;
    this.save();

    return {
      count: chosen.length,
      requested: reqLegs,
      totalOdds: chosen.length ? +runningOdds.toFixed(2) : 0,
      minProb: chosen.length ? Math.min(...chosen.map((l) => l.probPct)) : 0,
      maxProb: chosen.length ? Math.max(...chosen.map((l) => l.probPct)) : 0,
      hitOddsCap,
      sportNames,
    };
  }

  getMetrics(bankrollMXN = 100) {
    if (!this.legs.length) {
      return {
        count: 0,
        maxLegs: DRAFTEA_LIMITS.maxLegs,
        maxOdds: DRAFTEA_LIMITS.maxOdds,
        baseOdds: 0,
        totalOdds: 0,
        boostPct: this.boostPct,
        boostExtraMXN: 0,
        payout: 0,
        profit: 0,
        jointProbPct: 0,
        ticketEvPct: 0,
        avgProbPct: 0,
        kelly: { pct: 0, suggestedMXN: 0, label: 'Agrega patas para calcular Kelly' },
        warnings: [],
        grade: 'Vacío',
        lastAutoLabel: this.lastAutoLabel,
      };
    }

    let baseOdds = 1;
    let probSum = 0;

    for (const l of this.legs) {
      baseOdds *= Math.max(1.01, Number(l.odds) || 1.1);
      probSum += l.probPct;
    }

    // V12 Exact Gaussian Copula (Cholesky Monte Carlo) Correlated Joint Probability!
    const copula = computeCorrelatedParlayProb(this.legs);
    const jointProb = Math.max(0.0001, copula.correlatedProbPct / 100);
    const jointProbPct = copula.correlatedProbPct;

    const boostedOdds = applyDrafteaBooster(baseOdds, this.boostPct, DRAFTEA_LIMITS.maxOdds);
    const basePayout = Math.min(baseOdds, DRAFTEA_LIMITS.maxOdds) * this.stake;
    const boostedPayout = boostedOdds * this.stake;
    const boostExtraMXN = +Math.max(0, boostedPayout - basePayout).toFixed(2);
    const ticketEvPct = +((jointProb * boostedOdds - 1) * 100).toFixed(1);

    const warnings = [];
    if (copula.hasSgp) {
      if (copula.corrDeltaPct >= 0.4) {
        warnings.push(
          `🔗 SINERGIA SGP (Cópula Gaussiana): Tus patas del mismo partido se ayudan entre sí (+${copula.corrDeltaPct}% real: ${copula.naiveProbPct}% → ${copula.correlatedProbPct}%).`
        );
      } else if (copula.corrDeltaPct <= -0.4) {
        warnings.push(
          `⚠️ CONFLICTO SGP (Cópula Gaussiana): Patas del mismo partido chocan entre sí (${copula.corrDeltaPct}%: ${copula.naiveProbPct}% → ${copula.correlatedProbPct}%).`
        );
      } else {
        warnings.push(
          `🔗 SGP Mismo Partido detectado (${copula.sgpPairs.length} par): probabilidad ajustada por matriz de correlación.`
        );
      }
    }
    if (this.legs.length > DRAFTEA_LIMITS.maxLegs) {
      warnings.push(`🚫 LÍMITE DRAFTEA: Superas el máximo de ${DRAFTEA_LIMITS.maxLegs} patas.`);
    }
    if (baseOdds > DRAFTEA_LIMITS.maxOdds) {
      warnings.push(`🚫 TOPE DRAFTEA: El momio supera el máximo permitido de ${DRAFTEA_LIMITS.maxOdds.toLocaleString('es-MX')}x.`);
    }

    const riskyLegs = this.legs.filter((l) => l.probPct < 68 || l.odds >= 1.85);
    if (riskyLegs.length && this.legs.length >= 4) {
      warnings.push(
        `⚠️ VOLATILIDAD: Incluye ${riskyLegs.length} pata(s) con mayor varianza (${riskyLegs[0].pick}).`
      );
    }

    const nhlLegs = this.legs.filter((l) => l.sport === 'nhl');
    if (nhlLegs.length && this.legs.length >= 4) {
      warnings.push('🏒 ALERTA NHL: Alta varianza de porteros en boletos largos.');
    }

    if (this.legs.length >= 12 && this.stake > 10) {
      warnings.push(`💸 GESTIÓN DE BANCA: Boleto de ${this.legs.length} patas — se recomienda apostar $5 a $10 MXN máximo.`);
    }

    const avgProbPct = +(probSum / this.legs.length).toFixed(1);

    let grade = 'Sólido 🛡️';
    if (this.legs.length >= 18 || boostedOdds >= 500) grade = 'Soñador Draftea 🚀';
    else if (warnings.length >= 2 || jointProbPct < 2) grade = 'Portafolio Agresivo 🎲';
    else if (jointProbPct < 12) grade = 'Optimizado Multi-Juego 🧠';
    else if (jointProbPct >= 30) grade = 'Blindado Pro 💎';

    // V18 Automatic ¼ Kelly Bankroll Sizing directly inside Parlay Simulator!
    const bNet = Math.max(0.01, boostedOdds - 1);
    const fullKelly = (jointProb * bNet - (1 - jointProb)) / bNet;
    const quarterKellyFrac = fullKelly > 0 ? Math.min(0.12, fullKelly * 0.25) : 0;
    const bank = Math.max(10, Number(bankrollMXN) || 100);
    const kellyPct = +(quarterKellyFrac * 100).toFixed(1);
    const kellyMXN = quarterKellyFrac > 0 ? +Math.max(5, bank * quarterKellyFrac).toFixed(0) : 0;
    const kelly = {
      pct: kellyPct,
      suggestedMXN: kellyMXN,
      bankrollMXN: +bank.toFixed(0),
      isPositive: quarterKellyFrac > 0,
      label:
        quarterKellyFrac > 0
          ? `📐 Gestión de Banca (¼ Kelly): apostar ~$${kellyMXN} MXN (${kellyPct}% de tu banca $${bank.toFixed(0)})`
          : `📐 Gestión de Banca (Kelly): EV negativo (${ticketEvPct}%) — si lo metes, solo recreativo ($5–$10 MXN)`,
    };

    return {
      count: this.legs.length,
      maxLegs: DRAFTEA_LIMITS.maxLegs,
      maxOdds: DRAFTEA_LIMITS.maxOdds,
      baseOdds: +baseOdds.toFixed(2),
      totalOdds: boostedOdds,
      boostPct: this.boostPct,
      boostExtraMXN,
      payout: +boostedPayout.toFixed(2),
      profit: +(boostedPayout - this.stake).toFixed(2),
      jointProbPct,
      naiveProbPct: copula.naiveProbPct,
      corrDeltaPct: copula.corrDeltaPct,
      hasSgp: copula.hasSgp,
      ticketEvPct,
      avgProbPct,
      kelly,
      warnings,
      grade,
      lastAutoLabel: this.lastAutoLabel,
    };
  }
}
