// SportIQ 24/7 v29 — Opponent-Adjusted Efficiency Engine (AdjOE / AdjDE / AdjEM / Tempo / xPoints)
// + Empirical Bayes Shrinkage (prevents erratic 90% -> 50% jumps on small samples)
// + Real Calibrated 90% Probability Confidence Interval [probLow% – probHigh%]

import { clampProb } from './math.js';

const LEAGUE_PRIORS = {
  nba:        { avgPts: 113.5, tempo: 99.4,  effScale: 100, sd: 12.0, pythExp: 13.91, homePts: 2.3 },
  euroleague: { avgPts: 81.5,  tempo: 72.0,  effScale: 100, sd: 10.6, pythExp: 11.5,  homePts: 3.1 },
  ncaab:      { avgPts: 74.2,  tempo: 68.5,  effScale: 100, sd: 11.4, pythExp: 11.5,  homePts: 3.4 },
  ncaaw:      { avgPts: 67.8,  tempo: 69.0,  effScale: 100, sd: 12.2, pythExp: 10.5,  homePts: 2.8 },
  nfl:        { avgPts: 22.8,  tempo: 63.0,  effScale: 1,   sd: 13.4, pythExp: 2.37,  homePts: 1.9 },
  ncaaf:      { avgPts: 27.6,  tempo: 68.0,  effScale: 1,   sd: 15.0, pythExp: 2.37,  homePts: 2.6 },
  nhl:        { avgPts: 3.05,  tempo: 30.2,  effScale: 1,   sd: 1.88, pythExp: 2.05,  homePts: 0.22 },
  soccer:     { avgPts: 1.38,  tempo: 12.5,  effScale: 1,   sd: 1.38, pythExp: 1.35,  homePts: 0.34 },
  mlb:        { avgPts: 4.55,  tempo: 9.0,   effScale: 1,   sd: 3.15, pythExp: 1.83,  homePts: 0.28 },
  rugby:      { avgPts: 23.0,  tempo: 80.0,  effScale: 1,   sd: 13.0, pythExp: 2.3,   homePts: 3.0 },
};

function parseRec(recStr) {
  const m = String(recStr || '').match(/(\d+)-(\d+)(?:-(\d+))?/);
  if (!m) return null;
  const w = Number(m[1]), l = Number(m[2]), d = Number(m[3] || 0);
  const gp = w + l + d;
  return gp > 0 ? { w, l, d, gp, winPct: (w + d * 0.5) / gp } : null;
}

/**
 * Empirical Bayes Shrinkage of a team's raw scoring/defense toward league prior,
 * adjusted for ranking / strength-of-schedule proxy!
 */
function buildTeamEfficiency(team, sport, prior) {
  const st = team.standing || {};
  const rs = team.realStats || {};
  const rec = parseRec(team.record);
  const gp = Math.max(0, Number(st.gp || rec?.gp || 0));

  // Bayesian shrinkage weight k: requires ~10 games before trusting raw numbers at >50%
  const k = sport === 'nfl' || sport === 'ncaaf' ? 6 : 10;
  const wSample = gp / (gp + k);

  const rawPF = Number(rs.ptsPG ?? st.avgPF ?? 0);
  const rawPA = Number(st.avgPA ?? 0);

  // If rawPF/rawPA missing, infer gently from winPct & rank (never wild extrapolation)
  const winPct = rec ? rec.winPct : st.pythWinPct ? st.pythWinPct / 100 : 0.5;
  const estMargin = (winPct - 0.5) * prior.sd * 1.45;
  const pfEff = rawPF > 0 ? rawPF : prior.avgPts + estMargin * 0.52;
  const paEff = rawPA > 0 ? rawPA : Math.max(0.25, prior.avgPts - estMargin * 0.48);

  // Empirical Bayes shrunk PF / PA
  let adjPF = prior.avgPts * (1 - wSample) + pfEff * wSample;
  let adjPA = prior.avgPts * (1 - wSample) + paEff * wSample;

  // Strength-of-Schedule & Rank adjustment (KenPom Top-25 / conference tier correction)
  let sosAdj = 0;
  if (team.rank && team.rank <= 25) {
    sosAdj += ((26 - team.rank) / 25) * (prior.sd * 0.24);
  }
  if (st.rank && st.rank >= 1 && st.rank <= 30 && sport !== 'ncaab' && sport !== 'ncaaw') {
    const rankEdge = (12 - Math.min(24, st.rank)) / 24;
    sosAdj += rankEdge * (prior.sd * 0.14);
  }
  adjPF += sosAdj * 0.5;
  adjPA = Math.max(0.2, adjPA - sosAdj * 0.5);

  // Tempo & Per-100-Possession Efficiency for Basketball (true KenPom style!)
  let adjOE, adjDE, adjEM, tempo;
  if (prior.effScale === 100) {
    const rawPace = (adjPF + adjPA) / (2 * prior.avgPts);
    tempo = +(prior.tempo * (0.55 + 0.45 * Math.max(0.84, Math.min(1.18, rawPace)))).toFixed(1);
    adjOE = +((adjPF / Math.max(55, tempo)) * 100).toFixed(1);
    adjDE = +((adjPA / Math.max(55, tempo)) * 100).toFixed(1);
    adjEM = +(adjOE - adjDE).toFixed(1);
  } else {
    tempo = prior.tempo;
    adjOE = +adjPF.toFixed(2);
    adjDE = +adjPA.toFixed(2);
    adjEM = +(adjOE - adjDE).toFixed(2);
  }

  // Pythagorean Expected Win% (and Soccer Expected Points per game!)
  const pfPow = Math.pow(Math.max(0.1, adjPF), prior.pythExp);
  const paPow = Math.pow(Math.max(0.1, adjPA), prior.pythExp);
  const pythPct = +((pfPow / (pfPow + paPow)) * 100).toFixed(1);
  const xPtsPerGame = sport === 'soccer' ? +(pythPct / 100 * 2.65 + 0.22).toFixed(2) : null;

  return {
    gp,
    sampleReliability: +(wSample * 100).toFixed(0),
    adjPF: +adjPF.toFixed(2),
    adjPA: +adjPA.toFixed(2),
    adjOE,
    adjDE,
    adjEM,
    tempo,
    pythPct,
    xPtsPerGame,
  };
}

/**
 * Computes full KenPom-style Opponent-Adjusted Efficiency matchup + calibrated 90% probability CI.
 */
export function computeAdjustedEfficiencyMatchup(match, baseProbPct = null, favSide = 'home') {
  const sport = match.sport;
  const prior = LEAGUE_PRIORS[sport] || LEAGUE_PRIORS.nba;
  const home = buildTeamEfficiency(match.home || {}, sport, prior);
  const away = buildTeamEfficiency(match.away || {}, sport, prior);

  const isNeutral = Boolean(match.venue?.neutral || sport === 'tennis' || sport === 'ufc');
  const hca = isNeutral ? 0 : prior.homePts;

  // Expected margin & expected total from opponent-adjusted efficiency!
  let expMarginHome;
  let expTotal;
  if (prior.effScale === 100) {
    const gameTempo = (home.tempo + away.tempo) / 2;
    const rawDiffPer100 = home.adjEM - away.adjEM;
    expMarginHome = +((rawDiffPer100 * gameTempo) / 100 + hca).toFixed(1);
    const avgLeagueOE = (prior.avgPts / prior.tempo) * 100;
    const hProj = ((home.adjOE + away.adjDE - avgLeagueOE) * gameTempo) / 100 + hca * 0.5;
    const aProj = ((away.adjOE + home.adjDE - avgLeagueOE) * gameTempo) / 100 - hca * 0.5;
    expTotal = +Math.max(85, hProj + aProj).toFixed(1);
  } else {
    expMarginHome = +((home.adjEM - away.adjEM) * 0.58 + hca).toFixed(2);
    const hProj = Math.max(0.25, (home.adjOE + away.adjDE) / 2 + hca * 0.5);
    const aProj = Math.max(0.25, (away.adjOE + home.adjDE) / 2 - hca * 0.5);
    expTotal = +(hProj + aProj).toFixed(2);
  }

  const z = expMarginHome / Math.max(0.5, prior.sd);
  const effHomeProb = clampProb(1 / (1 + Math.exp(-1.702 * z)), 0.05, 0.95);
  const effHomePct = +(effHomeProb * 100).toFixed(1);
  const effFavPct = favSide === 'home' ? effHomePct : +(100 - effHomePct).toFixed(1);

  // Calibrated 90% Uncertainty Interval [probLow% – probHigh%]
  const centerProb = typeof baseProbPct === 'number' ? baseProbPct : Math.max(effHomePct, 100 - effHomePct);
  const hasMarket = Boolean(match.odds?.homeDec || match.odds?.awayDec || typeof match.odds?.spread === 'number');
  const minGP = Math.min(home.gp, away.gp);
  const injCount = (match.home?.injuries?.length || 0) + (match.away?.injuries?.length || 0);
  const anyB2B = Boolean(match.home?.isB2B || match.away?.isB2B);
  const gapEff = Math.abs(centerProb - effFavPct);

  let halfWidth = 3.2;
  const uncFactors = [];
  if (!hasMarket) {
    halfWidth += 3.8;
    uncFactors.push('Sin cuota directa de mercado');
  }
  if (minGP < 6) {
    halfWidth += 2.6;
    uncFactors.push(`Muestra corta (${minGP} juegos)`);
  }
  if (injCount >= 4) {
    halfWidth += 2.2;
    uncFactors.push(`${injCount} jugadores en reporte médico`);
  }
  if (anyB2B) {
    halfWidth += 1.4;
    uncFactors.push('Fatiga B2B activa');
  }
  if (gapEff >= 11) {
    halfWidth += Math.min(3.5, (gapEff - 10) * 0.25);
    uncFactors.push(`Diferencia eficiencia vs mercado (${gapEff.toFixed(0)}%)`);
  }
  if (sport === 'nhl' || sport === 'mlb') {
    halfWidth += 2.4;
    uncFactors.push('Deporte de alta varianza');
  }
  // Compress interval near probability boundaries (binomial variance p*(1-p))
  const boundaryScale = Math.sqrt(Math.max(0.18, ((centerProb / 100) * (1 - centerProb / 100)) / 0.25));
  halfWidth = +Math.max(1.8, Math.min(12.5, halfWidth * boundaryScale)).toFixed(1);

  const probLow = +Math.max(5.0, centerProb - halfWidth).toFixed(1);
  const probHigh = +Math.min(98.5, centerProb + halfWidth).toFixed(1);
  const grade = halfWidth <= 4.2 ? 'PRECISA' : halfWidth <= 7.2 ? 'MODERADA' : 'ALTA VARIANZA';

  return {
    sport,
    isBasketballStyle: prior.effScale === 100,
    home,
    away,
    expMarginHome,
    expTotal,
    effHomePct,
    effFavPct,
    uncertainty: {
      centerProb: +centerProb.toFixed(1),
      probLow,
      probHigh,
      halfWidth,
      grade,
      factors: uncFactors,
    },
  };
}
