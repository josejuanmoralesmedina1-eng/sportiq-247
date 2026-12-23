// SportIQ 24/7 v5 — Physico-Mathematical Sports Science Engine
// Real Equations:
//  1) Arithmetic & Efficiency Percentages (eFG%, TS%, Conversion%, Accuracy%, Win Ratio, Pythagorean Expectation)
//  2) Ordinary Least Squares (OLS) Linear Regression (slope β1, intercept β0, R²) & Pearson Correlation (r)
//  3) Shannon Entropy (bits) & 2,000-Trial Correlated Monte Carlo Simulation (Box-Muller & Poisson)
//  4) Atmospheric Ballistics Physics: Barometric Air Density ρ(h, T, RH), Drag Ratio, Thermal Stress (Heat Index)
//  5) Biomechanical Workload & Injury Risk Model: ACWR (Acute:Chronic Workload Ratio) & Neuromuscular Fatigue

import { clampProb, normalCDF, poissonPmf, powerVigFreeProbs } from './math.js';

// =========================================================================
// 1. ARITHMETIC, PERCENTAGES & PYTHAGOREAN EXPECTATION
// =========================================================================
export function pct(num, den, decimals = 1) {
  const n = Number(num);
  const d = Number(den);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d <= 0) return null;
  return +((n / d) * 100).toFixed(decimals);
}

/**
 * Pythagorean Expectation: P = PF^γ / (PF^γ + PA^γ)
 * Empirical exponents γ by sport (Morey / Bill James / Football Outsiders)
 */
export function pythagoreanWinPct(pf, pa, sport = 'soccer') {
  const f = Math.max(0.05, Number(pf) || 0);
  const a = Math.max(0.05, Number(pa) || 0);
  const gammaMap = {
    nba: 13.91,
    ncaab: 11.5,
    ncaaw: 10.8,
    nfl: 2.37,
    ncaaf: 2.45,
    mlb: 1.83,
    nhl: 2.15,
    soccer: 1.35,
  };
  const g = gammaMap[sport] || 2.0;
  const fg = Math.pow(f, g);
  const ag = Math.pow(a, g);
  return +((fg / (fg + ag)) * 100).toFixed(1);
}

// Arithmetic & Efficiency Ratios from real team stats + last 10 games
export function computeEfficiencyMetrics(sport, games10, statsObj = {}) {
  const getVal = (keys) => {
    for (const k of keys) {
      const s = statsObj[k];
      if (!s) continue;
      if (typeof s.perGame === 'number' && !Number.isNaN(s.perGame)) return s.perGame;
      if (typeof s.value === 'number' && !Number.isNaN(s.value)) return s.value;
    }
    return null;
  };

  const out = {
    winRatioPct: null,
    pythWinPct: null,
    luckDeltaPct: null, // Actual Win% - Pythagorean Win% (>+10% = lucky / due to regress!)
    items: [],
  };

  if (games10 && games10.length) {
    const n = games10.length;
    const wins = games10.filter((g) => g.result === 'W').length;
    const draws = games10.filter((g) => g.result === 'D').length;
    const pf = games10.reduce((s, g) => s + g.myScore, 0);
    const pa = games10.reduce((s, g) => s + g.oppScore, 0);

    const winRatio = pct(wins + draws * 0.35, n, 1);
    const pyth = pythagoreanWinPct(pf / n, pa / n, sport);
    const luck = +(winRatio - pyth).toFixed(1);

    out.winRatioPct = winRatio;
    out.pythWinPct = pyth;
    out.luckDeltaPct = luck;

    out.items.push({
      name: 'Ratio de Victorias (10 PJ)',
      formula: `${wins}G${sport === 'soccer' ? ` + ${draws}E` : ''} / ${n} × 100`,
      value: `${winRatio}%`,
    });
    out.items.push({
      name: 'Expectativa Pitagórica',
      formula: `${(pf / n).toFixed(1)}^γ / (${(pf / n).toFixed(1)}^γ + ${(pa / n).toFixed(1)}^γ)`,
      value: `${pyth}% (${luck >= 0 ? '+' : ''}${luck}% suerte)`,
    });
  }

  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
    const fgm = getVal(['avgfieldgoalsmade', 'fieldgoalsmade']);
    const fga = getVal(['avgfieldgoalsattempted', 'fieldgoalsattempted']);
    const tpm = getVal(['avgthreepointfieldgoalsmade', 'threepointfieldgoalsmade']);
    const fta = getVal(['avgfreethrowsattempted', 'freethrowsattempted']);
    const pts = getVal(['avgpoints', 'points']);
    const fgPctStat = getVal(['fieldgoalpct', 'avgfieldgoalpct']);
    const tpPctStat = getVal(['threepointfieldgoalpct', 'threepointpct']);
    const ftPctStat = getVal(['freethrowpct']);

    const fgPct = fgm && fga ? pct(fgm, fga, 1) : fgPctStat ? +fgPctStat.toFixed(1) : null;
    if (fgPct !== null) {
      out.items.push({
        name: 'Efectividad Tiros de Campo (FG%)',
        formula: fgm && fga ? `${fgm.toFixed(1)} / ${fga.toFixed(1)} × 100` : 'Canastas / Intentos × 100',
        value: `${fgPct}%`,
      });
    }
    if (fgm && fga && tpm !== null) {
      const efg = pct(fgm + 0.5 * tpm, fga, 1);
      out.items.push({
        name: 'Eficiencia Efectiva (eFG%)',
        formula: `(FGM + 0.5·3PM) / FGA × 100`,
        value: `${efg}%`,
      });
    }
    if (pts && fga && fta !== null) {
      const ts = pct(pts, 2 * (fga + 0.44 * fta), 1);
      out.items.push({
        name: 'Tiro Verdadero (True Shooting TS%)',
        formula: `PTS / (2·(FGA + 0.44·FTA)) × 100`,
        value: `${ts}%`,
      });
    }
    if (tpPctStat !== null) {
      out.items.push({ name: 'Efectividad Triple (3P%)', formula: 'Triples / Intentos × 100', value: `${tpPctStat.toFixed(1)}%` });
    }
    if (ftPctStat !== null) {
      out.items.push({ name: 'Efectividad Tiros Libres (FT%)', formula: 'Libres / Intentos × 100', value: `${ftPctStat.toFixed(1)}%` });
    }
  } else if (sport === 'soccer') {
    const goals = getVal(['totalgoals', 'goals']);
    const shots = getVal(['totalshots', 'shots']);
    const sot = getVal(['shotsontarget']);
    if (goals !== null && shots) {
      out.items.push({
        name: 'Tasa de Conversión de Gol',
        formula: 'Goles / Tiros Totales × 100',
        value: `${pct(goals, shots, 1)}%`,
      });
    }
    if (sot !== null && shots) {
      out.items.push({
        name: 'Precisión de Remates al Arco',
        formula: 'Tiros al Arco / Tiros Totales × 100',
        value: `${pct(sot, shots, 1)}%`,
      });
    }
    if (games10 && games10.length) {
      const scored = games10.filter((g) => g.myScore > 0).length;
      const cs = games10.filter((g) => g.oppScore === 0).length;
      out.items.push({
        name: 'Consistencia Ofensiva (Anota ≥1 gol)',
        formula: `${scored} / ${games10.length} × 100`,
        value: `${pct(scored, games10.length, 0)}%`,
      });
      out.items.push({
        name: 'Solidez Portería a Cero',
        formula: `${cs} / ${games10.length} × 100`,
        value: `${pct(cs, games10.length, 0)}%`,
      });
    }
  }

  return out;
}

// =========================================================================
// 2. ORDINARY LEAST SQUARES (OLS) LINEAR REGRESSION & PEARSON CORRELATION
// =========================================================================
export function olsLinearRegression(yValues) {
  const n = yValues?.length || 0;
  if (n < 3) {
    return { n, slope: 0, intercept: yValues?.[0] ?? 0, r2: 0, nextPredicted: yValues?.[n - 1] ?? 0, trendLabel: 'Muestra corta' };
  }
  // Chronological order: x = 1..n (oldest -> newest)
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    const x = i + 1;
    const y = Number(yValues[i]) || 0;
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumX2 += x * x;
  }
  const denom = n * sumX2 - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;
  const meanY = sumY / n;

  let ssRes = 0, ssTot = 0;
  for (let i = 0; i < n; i++) {
    const x = i + 1;
    const y = Number(yValues[i]) || 0;
    const yHat = intercept + slope * x;
    ssRes += (y - yHat) ** 2;
    ssTot += (y - meanY) ** 2;
  }
  const r2 = ssTot > 1e-9 ? Math.max(0, 1 - ssRes / ssTot) : 0;
  const nextPredicted = intercept + slope * (n + 1);

  const trendLabel =
    slope > 0.15
      ? `📈 Tendencia Alcista (β₁ = +${slope.toFixed(2)}/pj)`
      : slope < -0.15
      ? `📉 Tendencia Bajista (β₁ = ${slope.toFixed(2)}/pj)`
      : `➡️ Rendimiento Estable (β₁ = ${slope >= 0 ? '+' : ''}${slope.toFixed(2)}/pj)`;

  return {
    n,
    slope: +slope.toFixed(3),
    intercept: +intercept.toFixed(2),
    r2: +r2.toFixed(3),
    nextPredicted: +nextPredicted.toFixed(2),
    mean: +meanY.toFixed(2),
    stdDev: +Math.sqrt(ssTot / n).toFixed(2),
    trendLabel,
  };
}

export function pearsonCorrelation(xs, ys) {
  const n = Math.min(xs?.length || 0, ys?.length || 0);
  if (n < 3) return null;
  let sumX = 0, sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += Number(xs[i]) || 0;
    sumY += Number(ys[i]) || 0;
  }
  const mx = sumX / n;
  const my = sumY / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = (Number(xs[i]) || 0) - mx;
    const dy = (Number(ys[i]) || 0) - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const den = Math.sqrt(dx2 * dy2);
  if (den < 1e-9) return 0;
  return +Math.max(-1, Math.min(1, num / den)).toFixed(3);
}

// Compute complete Regression + Correlation profile from team's last 10 games (newest-first input)
export function analyzeTeamRegression(gamesNewestFirst) {
  if (!gamesNewestFirst || gamesNewestFirst.length < 3) return null;
  const chrono = [...gamesNewestFirst].reverse(); // oldest -> newest
  const margins = chrono.map((g) => g.myScore - g.oppScore);
  const scored = chrono.map((g) => g.myScore);
  const conceded = chrono.map((g) => g.oppScore);
  const isHomeArr = chrono.map((g) => (g.isHome ? 1 : 0));

  const marginOLS = olsLinearRegression(margins);
  const attackOLS = olsLinearRegression(scored);
  const defenseOLS = olsLinearRegression(conceded);

  // Pearson correlation: Home/Away vs Margin (measures real venue sensitivity!)
  const rHomeMargin = pearsonCorrelation(isHomeArr, margins);
  // Pearson correlation: Attack vs Conceded (high positive = chaotic open games; negative = controlled dominance)
  const rAttackDefense = pearsonCorrelation(scored, conceded);

  return {
    marginOLS,
    attackOLS,
    defenseOLS,
    rHomeMargin,
    rAttackDefense,
    volatilitySigma: marginOLS.stdDev,
  };
}

// =========================================================================
// 3. SHANNON ENTROPY & 2,000-TRIAL MONTE CARLO SIMULATION
// =========================================================================
export function shannonEntropy(probs) {
  const clean = probs.filter((p) => p > 0.0001);
  const sum = clean.reduce((a, b) => a + b, 0);
  if (sum <= 0) return { bits: 1, maxBits: 1, predictabilityPct: 0 };
  let H = 0;
  for (const p of clean) {
    const pn = p / sum;
    H -= pn * Math.log2(pn);
  }
  const maxBits = Math.log2(Math.max(2, clean.length));
  const predictabilityPct = +Math.max(0, Math.min(100, (1 - H / maxBits) * 100)).toFixed(1);
  return {
    bits: +H.toFixed(3),
    maxBits: +maxBits.toFixed(3),
    predictabilityPct,
  };
}

// Deterministic seeded PRNG (Mulberry32) so Monte Carlo results are stable per match without jittering on rerender!
function createSeededRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rng) {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function samplePoisson(lambda, rng) {
  const L = Math.exp(-Math.min(15, Math.max(0.05, lambda)));
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > L && k < 25);
  return k - 1;
}

/**
 * Runs 2,000 real Monte Carlo match simulations using physical & statistical parameters.
 */
export function runMonteCarloMatch(match, params = {}, trials = 2000) {
  const rng = createSeededRng(`${match.uid}_${Math.round((match.analysis?.probPct || 50) * 10)}`);
  const sport = match.sport;
  const favSide = match.analysis?.favSide || 'home';

  if (sport === 'soccer') {
    const lh = Math.max(0.25, params.lambdaHome ?? match.analysis?.poisson?.lambdaHome ?? 1.4);
    const la = Math.max(0.25, params.lambdaAway ?? match.analysis?.poisson?.lambdaAway ?? 1.1);
    let hWin = 0, draw = 0, aWin = 0, o15 = 0, o25 = 0, btts = 0;
    const totals = [];

    for (let i = 0; i < trials; i++) {
      // Slight shared game-tempo shock (models open vs tight match state)
      const tempo = Math.max(0.65, Math.min(1.45, 1 + sampleNormal(rng) * 0.14));
      const gh = samplePoisson(lh * tempo, rng);
      const ga = samplePoisson(la * tempo, rng);
      if (gh > ga) hWin++;
      else if (gh === ga) draw++;
      else aWin++;
      const tot = gh + ga;
      totals.push(tot);
      if (tot >= 2) o15++;
      if (tot >= 3) o25++;
      if (gh > 0 && ga > 0) btts++;
    }
    totals.sort((a, b) => a - b);
    const pHome = +((hWin / trials) * 100).toFixed(1);
    const pDraw = +((draw / trials) * 100).toFixed(1);
    const pAway = +((aWin / trials) * 100).toFixed(1);
    return {
      trials,
      homeWinPct: pHome,
      drawPct: pDraw,
      awayWinPct: pAway,
      favWinPct: favSide === 'home' ? pHome : pAway,
      over15Pct: +((o15 / trials) * 100).toFixed(1),
      over25Pct: +((o25 / trials) * 100).toFixed(1),
      bttsPct: +((btts / trials) * 100).toFixed(1),
      totalP10: totals[Math.floor(trials * 0.1)],
      totalP50: totals[Math.floor(trials * 0.5)],
      totalP90: totals[Math.floor(trials * 0.9)],
    };
  }

  if (sport === 'tennis') {
    const pSetFav = clampProb((match.analysis?.tennisMarkov?.setWinPct || 65) / 100, 0.5, 0.96);
    const avgGamesPerSet = (match.analysis?.tennisMarkov?.expectedGames || 21) / 2.3;
    let favWins = 0, straight20 = 0, threeSets = 0, u215 = 0;
    const gamesArr = [];

    for (let i = 0; i < trials; i++) {
      let sFav = 0, sDog = 0, gTot = 0;
      while (sFav < 2 && sDog < 2) {
        if (rng() < pSetFav) sFav++;
        else sDog++;
        const gSet = Math.max(6, Math.min(13, Math.round(avgGamesPerSet + sampleNormal(rng) * 1.65)));
        gTot += gSet;
      }
      if (sFav === 2) {
        favWins++;
        if (sDog === 0) straight20++;
      }
      if (sFav + sDog === 3) threeSets++;
      if (gTot <= 21) u215++;
      gamesArr.push(gTot);
    }
    gamesArr.sort((a, b) => a - b);
    return {
      trials,
      favWinPct: +((favWins / trials) * 100).toFixed(1),
      straight20Pct: +((straight20 / trials) * 100).toFixed(1),
      threeSetsPct: +((threeSets / trials) * 100).toFixed(1),
      under215Pct: +((u215 / trials) * 100).toFixed(1),
      totalP10: gamesArr[Math.floor(trials * 0.1)],
      totalP50: gamesArr[Math.floor(trials * 0.5)],
      totalP90: gamesArr[Math.floor(trials * 0.9)],
    };
  }

  if (sport === 'ufc') {
    const pFav = clampProb((match.analysis?.probPct || 55) / 100, 0.5, 0.94);
    let favWins = 0, finishCount = 0;
    for (let i = 0; i < trials; i++) {
      if (rng() < pFav) favWins++;
      if (rng() < 0.52) finishCount++;
    }
    return {
      trials,
      favWinPct: +((favWins / trials) * 100).toFixed(1),
      finishPct: +((finishCount / trials) * 100).toFixed(1),
      decisionPct: +(((trials - finishCount) / trials) * 100).toFixed(1),
      totalP10: 1,
      totalP50: 3,
      totalP90: 3,
    };
  }

  // Team scoring sports: NBA, NCAAB, NCAAW, NFL, NCAAF, NHL, MLB (correlated Gaussian margin + total)
  const expTotal =
    params.expectedTotal ??
    match.odds?.overUnder ??
    (sport === 'nba'
      ? 226
      : sport === 'ncaab'
      ? 145
      : sport === 'ncaaw'
      ? 136
      : sport === 'ncaaf'
      ? 52.5
      : sport === 'nfl'
      ? 44.5
      : sport === 'mlb'
      ? 8.5
      : 6.0);
  const pFav = clampProb((match.analysis?.probPct || 55) / 100, 0.5, 0.96);
  const marginSigma =
    sport === 'nba'
      ? 12.1
      : sport === 'ncaab'
      ? 11.4
      : sport === 'ncaaw'
      ? 12.2
      : sport === 'ncaaf'
      ? 15.2
      : sport === 'nfl'
      ? 13.6
      : sport === 'mlb'
      ? 3.2
      : 1.9;
  const totalSigma =
    sport === 'nba'
      ? 18.4
      : sport === 'ncaab'
      ? 15.2
      : sport === 'ncaaw'
      ? 14.8
      : sport === 'ncaaf'
      ? 16.0
      : sport === 'nfl'
      ? 13.8
      : sport === 'mlb'
      ? 3.8
      : 2.1;

  // Approximate expected margin from win probability (inverse normal scaling)
  const zEst = Math.log(pFav / (1 - pFav)) / 1.702;
  const expMargin = zEst * marginSigma; // positive favors fav

  let favWins = 0, overLine = 0;
  const totals = [];
  const margins = [];
  for (let i = 0; i < trials; i++) {
    const m = expMargin + sampleNormal(rng) * marginSigma;
    const t = Math.max(0, expTotal + sampleNormal(rng) * totalSigma);
    if (m > 0) favWins++;
    if (match.odds?.overUnder && t > match.odds.overUnder) overLine++;
    totals.push(t);
    margins.push(m);
  }
  totals.sort((a, b) => a - b);
  margins.sort((a, b) => a - b);

  return {
    trials,
    favWinPct: +((favWins / trials) * 100).toFixed(1),
    overLinePct: match.odds?.overUnder ? +((overLine / trials) * 100).toFixed(1) : null,
    expMargin: +expMargin.toFixed(1),
    marginP10: +margins[Math.floor(trials * 0.1)].toFixed(1),
    marginP50: +margins[Math.floor(trials * 0.5)].toFixed(1),
    marginP90: +margins[Math.floor(trials * 0.9)].toFixed(1),
    totalP10: Math.round(totals[Math.floor(trials * 0.1)]),
    totalP50: Math.round(totals[Math.floor(trials * 0.5)]),
    totalP90: Math.round(totals[Math.floor(trials * 0.9)]),
  };
}

// =========================================================================
// 4. ATMOSPHERIC BALLISTIC PHYSICS (Air Density ρ, Drag, Thermal Stress)
// =========================================================================
export function computeAtmosphericPhysics(weather, sport) {
  const isIndoor = !!weather?.isIndoor;
  const elevM = Number.isFinite(weather?.elevation) ? weather.elevation : 0;
  const tempC = isIndoor ? 21 : Number.isFinite(weather?.tempC) ? weather.tempC : 18;
  const rh = isIndoor ? 45 : Number.isFinite(weather?.humidity) ? weather.humidity : 50;
  const windKmh = isIndoor ? 0 : Number.isFinite(weather?.windKmh) ? weather.windKmh : 0;

  // Barometric Pressure (Pa) at elevation h (m)
  const pressurePa = 101325 * Math.pow(1 - 2.25577e-5 * Math.max(0, elevM), 5.25588);
  // Magnus saturation vapor pressure (Pa)
  const esPa = 610.94 * Math.exp((17.625 * tempC) / (tempC + 243.04));
  const pvPa = (rh / 100) * esPa;
  const pdPa = Math.max(1000, pressurePa - pvPa);
  const tempK = tempC + 273.15;

  // Exact Moist Air Density ρ (kg/m³)
  const rho = pdPa / (287.058 * tempK) + pvPa / (461.495 * tempK);
  const rho0 = 1.225; // ISA sea-level standard
  const dragRatioPct = +((rho / rho0) * 100).toFixed(1);
  const ballSpeedGainPct = +(((1 - rho / rho0) * 0.42) * 100).toFixed(1); // ~0.42 drag-velocity elasticity

  // VO2max aerobic drop at altitude (empirical ~0.7% per 100m above 700m)
  const vo2DropPct = elevM > 700 ? +(((elevM - 700) / 100) * 0.72).toFixed(1) : 0;

  // Thermal Stress / Apparent Temperature (°C)
  const heatIndexC = +(tempC + 0.055 * rh * Math.max(0, tempC - 14) / 10).toFixed(1);
  const windDragFactor = +(Math.pow(windKmh / 3.6, 2) * 0.5 * rho).toFixed(1); // Dynamic wind pressure q (Pa)

  const insights = [];
  if (isIndoor) {
    insights.push(`🏟️ Entorno controlado (Indoor): ρ = ${rho.toFixed(3)} kg/m³ · Arrastre aerodinámico ${dragRatioPct}% · 0 Pa viento.`);
  } else {
    insights.push(`🌬️ Física del aire: ρ = ${rho.toFixed(3)} kg/m³ (${elevM}m, ${tempC}°C, ${rh}% HR) → Arrastre ${dragRatioPct}% vs nivel del mar.`);
    if (elevM >= 1400) {
      insights.push(`⛰️ Efecto balístico/hipoxia: Balón ~+${ballSpeedGainPct}% más rápido y menor caída por efecto Magnus; visitantes sufren -${vo2DropPct}% VO₂max en el último tramo.`);
    }
    if (windKmh >= 22) {
      insights.push(`💨 Perturbación aerodinámica: Presión dinámica del viento ${windDragFactor} Pa (${windKmh} km/h) altera centros, tiros largos y lanzamientos de saque.`);
    }
    if (heatIndexC >= 30) {
      insights.push(`🔥 Estrés térmico elevado (${heatIndexC}°C aparente): mayor tasa de deshidratación y caída de intensidad después del minuto 65.`);
    }
  }

  return {
    isIndoor,
    elevM,
    tempC,
    rh,
    windKmh,
    pressureHpa: +(pressurePa / 100).toFixed(1),
    airDensityRho: +rho.toFixed(3),
    dragRatioPct,
    ballSpeedGainPct,
    vo2DropPct,
    heatIndexC,
    windPressurePa: windDragFactor,
    insights,
  };
}

// =========================================================================
// 5. BIOMECHANICAL WORKLOAD, ACWR & INJURY RISK OPTIMIZATION
// =========================================================================
export function computeBiomechanicalProfile(team, games10, weather, isAway, sport) {
  const nowMs = Date.now();
  let gamesLast3d = team.isB2B ? 1 : 0;
  let gamesLast7d = 0;
  let gamesLast14d = 0;
  let daysRest = team.isB2B ? 1 : null;

  if (games10 && games10.length) {
    const firstMs = new Date(games10[0].dateISO).getTime();
    if (Number.isFinite(firstMs)) {
      daysRest = Math.max(0, Math.round((nowMs - firstMs) / 86400000));
    }
    gamesLast3d = games10.filter((g) => nowMs - new Date(g.dateISO).getTime() <= 3.5 * 86400000).length;
    gamesLast7d = games10.filter((g) => nowMs - new Date(g.dateISO).getTime() <= 7.5 * 86400000).length;
    gamesLast14d = games10.filter((g) => nowMs - new Date(g.dateISO).getTime() <= 14.5 * 86400000).length;
  }

  // Acute:Chronic Workload Ratio (ACWR = 7-day load / average weekly load over 14-21d baseline)
  const chronicWeekly = gamesLast14d > 0 ? gamesLast14d / 2 : sport === 'nba' || sport === 'nhl' ? 3.2 : 1.5;
  const acwr = gamesLast7d > 0 ? +(gamesLast7d / Math.max(0.8, chronicWeekly)).toFixed(2) : team.isB2B ? 1.45 : 1.0;

  const outInjuries = (team.injuries || []).filter((i) => /out|injured/i.test(i.status)).length;
  const dtdInjuries = (team.injuries || []).filter((i) => /day|questionable|doubtful|duda/i.test(i.status)).length;

  // Neuromuscular Fatigue Index (0 = fresh peak, 100 = severe overload)
  let fatigueIndex = 22;
  if (team.isB2B || (daysRest !== null && daysRest <= 1)) fatigueIndex += 34;
  else if (daysRest === 2) fatigueIndex += 18;
  else if (daysRest !== null && daysRest >= 4 && daysRest <= 7) fatigueIndex -= 8;

  if (acwr >= 1.35) fatigueIndex += 18;
  else if (acwr >= 1.2) fatigueIndex += 8;

  if (isAway && weather?.elevation >= 1500) fatigueIndex += 14; // Altitude hypoxia on visitor
  if (!weather?.isIndoor && weather?.tempC >= 31) fatigueIndex += 10;
  fatigueIndex += Math.min(18, outInjuries * 3.5 + dtdInjuries * 2);
  fatigueIndex = Math.max(8, Math.min(96, Math.round(fatigueIndex)));

  const riskLevel =
    fatigueIndex >= 68
      ? '🔴 Alto Riesgo Biomecánico / Sobrecarga'
      : fatigueIndex >= 45
      ? '🟡 Carga Moderada (Vigilar 2do Tiempo)'
      : '🟢 Zona Óptima Biomecánica (Fresco)';

  // Estimated biomechanical efficiency delta (%)
  const perfDeltaPct = +((35 - fatigueIndex) * 0.085).toFixed(1);

  return {
    daysRest,
    gamesLast3d,
    gamesLast7d,
    gamesLast14d,
    acwr,
    outInjuries,
    dtdInjuries,
    fatigueIndex,
    riskLevel,
    perfDeltaPct,
  };
}

// =========================================================================
// 6. REAL-TIME TACTICAL DECISION ENGINE (PRE-MATCH + LIVE IN-GAME PATTERNS)
// =========================================================================
export function buildTacticalDecisions(match, physics, bioHome, bioAway, regHome, regAway) {
  const decisions = [];
  const { home, away, analysis, state, sport } = match;

  // Live in-game real-time tactical adaptation!
  if (state === 'in') {
    const hs = parseInt(home.score, 10);
    const as = parseInt(away.score, 10);
    if (!Number.isNaN(hs) && !Number.isNaN(as)) {
      const diff = hs - as;
      const favIsHome = analysis.favSide === 'home';
      const favLeading = (favIsHome && diff > 0) || (!favIsHome && diff < 0);
      if (diff === 0) {
        decisions.push(`🔴 EN VIVO (${hs}-${as}): Partido igualado — vigila posesión/tiros; si el favorito (${analysis.favName}) domina remates, su cuota en vivo mejora valor (+EV).`);
      } else if (favLeading) {
        decisions.push(`🟢 EN VIVO (${hs}-${as}): El favorito (${analysis.favName}) ya controla el marcador — escenario favorable para Pago Anticipado (PA) y control de ritmo.`);
      } else {
        decisions.push(`🚨 EN VIVO (${hs}-${as}): Sorpresa parcial contra ${analysis.favName} — NO doblar apuesta sin confirmar que tiene dominio de tiros/OC y sin expulsiones.`);
      }
    }
  }

  // Biomechanical asymmetry tactical exploitation
  const fatDiff = bioAway.fatigueIndex - bioHome.fatigueIndex;
  if (fatDiff >= 18) {
    decisions.push(`⚡ Ventaja biomecánica para ${home.name} (Fatiga ${bioHome.fatigueIndex} vs ${bioAway.fatigueIndex}): patrón ideal para presionar y ganar el último tramo / 2do tiempo.`);
  } else if (fatDiff <= -18) {
    decisions.push(`⚡ Ventaja biomecánica para ${away.name} (Fatiga ${bioAway.fatigueIndex} vs ${bioHome.fatigueIndex}): el local llega más cargado (ACWR ${bioHome.acwr}), cuidado con desgaste final.`);
  }

  // Regression momentum tactical signal
  if (regHome && regAway) {
    if (regHome.marginOLS.slope > 0.25 && regAway.marginOLS.slope < -0.25) {
      decisions.push(`📈 Patrón de Regresión OLS: ${home.name} va en ascenso (${regHome.marginOLS.trendLabel}) mientras ${away.name} va en caída (${regAway.marginOLS.trendLabel}) → señal táctica a favor del local.`);
    } else if (regAway.marginOLS.slope > 0.25 && regHome.marginOLS.slope < -0.25) {
      decisions.push(`📈 Patrón de Regresión OLS: ${away.name} llega en mejor curva ascendente (${regAway.marginOLS.trendLabel}) que ${home.name} (${regHome.marginOLS.trendLabel}).`);
    }
    if (regHome.rHomeMargin !== null && regHome.rHomeMargin >= 0.45) {
      decisions.push(`🏠 Correlación de Pearson fuerte (r = +${regHome.rHomeMargin}): el rendimiento de ${home.name} mejora significativamente en casa.`);
    }
  }

  // Physics tactical adjustment
  if (physics && !physics.isIndoor) {
    if (physics.elevM >= 1500) {
      decisions.push(`⛰️ Ajuste físico por altitud (${physics.elevM}m, ρ=${physics.airDensityRho} kg/m³): mayor velocidad de balón y desgaste aeróbico visitante (-${physics.vo2DropPct}% VO₂max) → favorece al equipo aclimatado y remates de media distancia.`);
    }
    if (physics.windKmh >= 24 && sport === 'soccer') {
      decisions.push(`💨 Ajuste táctico por viento (${physics.windKmh} km/h): dificulta juego aéreo y centros precisos → favorece ataques rasos y reduce confiabilidad de Over de goles altos.`);
    }
  }

  if (!decisions.length) {
    decisions.push(`🧠 Decisión táctica base: Respetar la jugada óptima matemática (${analysis.optimalPlay?.label || analysis.recAction}) con gestión disciplinada de banca.`);
  }

  return decisions;
}

// =========================================================================
// 7. V7 LIVE IN-GAME SUPER-INTELIGENCIA ENGINE (ALL SPORTS IN REAL TIME!)
// Computes Live xG, Live eFG%/TS%, Live Pace Projections, Live Win Prob (Score+Clock+Telemetry)
// =========================================================================
function parseClockToMin(clockStr) {
  if (!clockStr) return null;
  const m = String(clockStr).match(/(\d+):(\d+)/);
  if (m) return parseInt(m[1], 10) + parseInt(m[2], 10) / 60;
  const secOnly = String(clockStr).match(/^(\d+(?:\.\d+)?)$/);
  if (secOnly) return parseFloat(secOnly[1]) / 60;
  return null;
}

function parseSoccerMinute(statusDetail, liveClock, dateISO) {
  const s = `${statusDetail || ''} ${liveClock || ''}`.toUpperCase();
  if (/\bHT\b|HALFTIME|HALF/i.test(s)) return 45;
  if (/\bFT\b|FINAL|AET/i.test(s)) return 90;
  const mPlus = s.match(/(\d+)\s*'\s*\+\s*(\d+)/);
  if (mPlus) return Math.min(94, parseInt(mPlus[1], 10) + parseInt(mPlus[2], 10));
  const m = s.match(/(\d+)\s*'/);
  if (m) return Math.min(93, Math.max(1, parseInt(m[1], 10)));
  if (dateISO) {
    const elapsed = (Date.now() - new Date(dateISO).getTime()) / 60000;
    if (Number.isFinite(elapsed) && elapsed > 0) return Math.min(90, Math.max(1, Math.round(elapsed > 60 ? elapsed - 15 : elapsed)));
  }
  return 45;
}

function getStatNum(statsMap, keys) {
  if (!statsMap) return null;
  for (const k of keys) {
    const v = statsMap[k];
    if (v !== undefined && v !== null && v !== '') {
      const n = parseFloat(String(v).replace(/[^\d.-]/g, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

export function computeLiveMatchIntelligence(match) {
  if (!match || match.state !== 'in') return null;

  const { sport, home, away, analysis, odds, statusDetail, liveClock, livePeriod, dateISO, situation, liveDetails } = match;
  const preFavSide = analysis?.favSide || 'home';
  const preProbPct = analysis?.probPct || 55;
  const preHomeProb = preFavSide === 'home' ? preProbPct / 100 : (100 - preProbPct) / 100;

  const hs = parseInt(home.score, 10);
  const as = parseInt(away.score, 10);
  const hasScore = !Number.isNaN(hs) && !Number.isNaN(as);
  const hScore = hasScore ? hs : 0;
  const aScore = hasScore ? as : 0;

  const hSt = home.statsMap || {};
  const aSt = away.statsMap || {};

  // Live sportsbook current odds if available (for fusion)
  const lc = odds?.liveCurrent || null;
  const liveBookVF = lc ? powerVigFreeProbs(lc.homeDec, lc.awayDec, lc.drawDec) : null;

  // -----------------------------------------------------------------------
  // A) SOCCER LIVE SUPER-INTELIGENCIA (Live xG + Pressure + Remaining-Time Poisson)
  // -----------------------------------------------------------------------
  if (sport === 'soccer') {
    const minute = parseSoccerMinute(statusDetail, liveClock, dateISO);
    const remFrac = Math.max(0.025, (94 - minute) / 94);

    const possH = getStatNum(hSt, ['possessionpct', 'possession']);
    const possA = getStatNum(aSt, ['possessionpct', 'possession']);
    const shotsH = getStatNum(hSt, ['totalshots', 'shots']);
    const shotsA = getStatNum(aSt, ['totalshots', 'shots']);
    const sotH = getStatNum(hSt, ['shotsontarget']);
    const sotA = getStatNum(aSt, ['shotsontarget']);
    const cornH = getStatNum(hSt, ['woncorners', 'corners']);
    const cornA = getStatNum(aSt, ['woncorners', 'corners']);
    const foulsH = getStatNum(hSt, ['foulscommitted', 'fouls']);
    const foulsA = getStatNum(aSt, ['foulscommitted', 'fouls']);

    const redH = (liveDetails || []).filter((d) => d.isRed && d.teamId === home.id).length;
    const redA = (liveDetails || []).filter((d) => d.isRed && d.teamId === away.id).length;

    const hasShotStats = shotsH !== null && shotsA !== null;
    const hasPoss = possH !== null && possA !== null;

    let xgH = null;
    let xgA = null;
    if (hasShotStats) {
      const shH = sotH ?? shotsH * 0.34;
      const shA = sotA ?? shotsA * 0.34;
      xgH = +(
        shH * 0.31 +
        Math.max(0, shotsH - shH) * 0.065 +
        (cornH || 0) * 0.032 +
        Math.max(0, (possH || 50) - 50) * 0.004
      ).toFixed(2);
      xgA = +(
        shA * 0.31 +
        Math.max(0, shotsA - shA) * 0.065 +
        (cornA || 0) * 0.032 +
        Math.max(0, (possA || 50) - 50) * 0.004
      ).toFixed(2);
    }

    // Live Dominance / Momentum Pressure %
    let domHomePct = 50;
    if (hasShotStats || hasPoss) {
      const scoreH = (xgH ?? 0.5) * 42 + (sotH ?? 0) * 8 + (shotsH ?? 0) * 2 + (cornH ?? 0) * 3 + (possH ?? 50) * 0.6;
      const scoreA = (xgA ?? 0.5) * 42 + (sotA ?? 0) * 8 + (shotsA ?? 0) * 2 + (cornA ?? 0) * 3 + (possA ?? 50) * 0.6;
      domHomePct = Math.round((scoreH / Math.max(1, scoreH + scoreA)) * 100);
    }

    const preLH = analysis?.poisson?.lambdaHome || 1.35;
    const preLA = analysis?.poisson?.lambdaAway || 1.15;
    const paceLH = xgH !== null && minute >= 12 ? Math.min(4.2, (xgH / Math.max(12, minute)) * 90) : preLH;
    const paceLA = xgA !== null && minute >= 12 ? Math.min(4.2, (xgA / Math.max(12, minute)) * 90) : preLA;
    const blendW = minute >= 15 && xgH !== null ? Math.min(0.55, minute / 120) : 0;

    const redMultH = redH > redA ? 0.72 : redA > redH ? 1.18 : 1;
    const redMultA = redA > redH ? 0.72 : redH > redA ? 1.18 : 1;

    const remLH = Math.max(0.03, (preLH * (1 - blendW) + paceLH * blendW) * remFrac * redMultH);
    const remLA = Math.max(0.03, (preLA * (1 - blendW) + paceLA * blendW) * remFrac * redMultA);

    let pH = 0, pD = 0, pA = 0;
    for (let dh = 0; dh <= 6; dh++) {
      const phk = poissonPmf(remLH, dh);
      for (let da = 0; da <= 6; da++) {
        const p = phk * poissonPmf(remLA, da);
        const fh = hScore + dh;
        const fa = aScore + da;
        if (fh > fa) pH += p;
        else if (fh === fa) pD += p;
        else pA += p;
      }
    }
    const norm = Math.max(1e-6, pH + pD + pA);
    let homeWinPct = (pH / norm) * 100;
    let drawPct = (pD / norm) * 100;
    let awayWinPct = (pA / norm) * 100;

    if (liveBookVF) {
      homeWinPct = homeWinPct * 0.5 + liveBookVF.probA * 0.5;
      awayWinPct = awayWinPct * 0.5 + liveBookVF.probB * 0.5;
      drawPct = drawPct * 0.5 + (liveBookVF.probDraw || 0) * 0.5;
    }

    const favSide = homeWinPct >= awayWinPct ? 'home' : 'away';
    const liveWinProbPct = +Math.min(99.5, Math.max(homeWinPct, awayWinPct)).toFixed(1);
    const nextGoalPct = +((1 - Math.exp(-(remLH + remLA))) * 100).toFixed(1);
    const projFinalGoals = +(hScore + aScore + remLH + remLA).toFixed(1);

    const metrics = [];
    if (hasPoss) metrics.push({ label: 'Posesión', val: `${Math.round(possH)}%-${Math.round(possA)}%` });
    if (hasShotStats) metrics.push({ label: 'Tiros (Arco)', val: `${shotsH}(${sotH ?? '?'})-${shotsA}(${sotA ?? '?'})` });
    if (xgH !== null) metrics.push({ label: 'xG Vivo', val: `${xgH.toFixed(2)}-${xgA.toFixed(2)}` });
    if (cornH !== null && cornA !== null) metrics.push({ label: 'Córners', val: `${cornH} - ${cornA}` });
    metrics.push({ label: 'Próx. Gol (+0.5)', val: `${nextGoalPct}%` });
    metrics.push({ label: 'Proy. Goles', val: `~${projFinalGoals} · Emp ${drawPct.toFixed(0)}%` });

    const domTeam = domHomePct >= 50 ? home.name : away.name;
    const domVal = Math.max(domHomePct, 100 - domHomePct);
    const liveVerdict =
      Math.abs(hScore - aScore) >= 2 && minute >= 55
        ? `🟢 Control total (${hScore}-${aScore} al ${minute}') · Prob. real ${favSide === 'home' ? home.name : away.name}: ${liveWinProbPct}%`
        : hasShotStats && domVal >= 60
        ? `⚡ Dominio táctico de ${domTeam} (${domVal}% presión · xG ${xgH}-${xgA}) · +1 gol: ${nextGoalPct}%`
        : `🔥 Duelo vivo al ${minute}' · Empate ${drawPct.toFixed(0)}% · Proyección final ~${projFinalGoals} goles`;

    return {
      sport: 'soccer',
      minute,
      homeWinPct: +homeWinPct.toFixed(1),
      drawPct: +drawPct.toFixed(1),
      awayWinPct: +awayWinPct.toFixed(1),
      liveFavSide: favSide,
      liveFavName: favSide === 'home' ? home.name : away.name,
      liveWinProbPct,
      domHomePct,
      xgH,
      xgA,
      possH,
      possA,
      shotsH,
      shotsA,
      sotH,
      sotA,
      cornH,
      cornA,
      foulsH,
      foulsA,
      redH,
      redA,
      nextGoalPct,
      projFinalGoals,
      metrics: metrics.slice(0, 4),
      allMetrics: metrics,
      liveVerdict,
    };
  }

  // -----------------------------------------------------------------------
  // B) BASKETBALL LIVE SUPER-INTELIGENCIA (NBA / NCAAB / NCAAW: eFG%, TS%, Pace & Score-Clock!)
  // -----------------------------------------------------------------------
  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
    const totalMin = sport === 'nba' ? 48 : 40;
    const perLen = sport === 'nba' ? 12 : sport === 'ncaab' ? 20 : 10;
    const regPeriods = sport === 'ncaab' ? 2 : 4;
    const pNum = Math.max(1, Number(livePeriod) || 1);
    const clkMin = parseClockToMin(liveClock);
    const isHT = /half|descanso|ht\b/i.test(statusDetail || '');

    let remMin;
    if (isHT) {
      remMin = totalMin / 2;
    } else if (pNum > regPeriods) {
      remMin = clkMin !== null ? Math.max(0.2, clkMin) : 2.5; // OT
    } else {
      const remPeriodsAfter = Math.max(0, regPeriods - pNum);
      const curRem = clkMin !== null ? Math.min(perLen, clkMin) : perLen / 2;
      remMin = remPeriodsAfter * perLen + curRem;
    }
    remMin = Math.max(0.15, Math.min(totalMin, remMin));
    const elapsedMin = Math.max(1, totalMin - remMin);
    const fRem = remMin / totalMin;

    // Live Box-Score Efficiency Calculations (Aritmética Real!)
    const calcHoopsEff = (st, ptsVal) => {
      const fgm = getStatNum(st, ['fieldgoalsmade']);
      const fga = getStatNum(st, ['fieldgoalsattempted']);
      const fgPct = getStatNum(st, ['fieldgoalpct']) ?? (fgm !== null && fga > 0 ? pct(fgm, fga, 1) : null);
      const tpm = getStatNum(st, ['threepointfieldgoalsmade']);
      const tpa = getStatNum(st, ['threepointfieldgoalsattempted']);
      const tpPct = getStatNum(st, ['threepointfieldgoalpct', 'threepointpct']) ?? (tpm !== null && tpa > 0 ? pct(tpm, tpa, 1) : null);
      const fta = getStatNum(st, ['freethrowsattempted']);
      const ftPct = getStatNum(st, ['freethrowpct']);
      const reb = getStatNum(st, ['rebounds', 'totalrebounds']);
      const ast = getStatNum(st, ['assists']);
      const efg = fgm !== null && fga > 0 && tpm !== null ? pct(fgm + 0.5 * tpm, fga, 1) : fgPct;
      const ts = fga > 0 && fta !== null ? pct(ptsVal, 2 * (fga + 0.44 * fta), 1) : null;
      return { fgm, fga, fgPct, tpm, tpa, tpPct, ftPct, reb, ast, efg, ts };
    };

    const hEff = calcHoopsEff(hSt, hScore);
    const aEff = calcHoopsEff(aSt, aScore);

    const sigma = sport === 'nba' ? 12.1 : sport === 'ncaaw' ? 12.2 : 11.4;
    const preMarginHome = (Math.log(clampProb(preHomeProb) / (1 - clampProb(preHomeProb))) / 1.702) * sigma;
    const efgAdj = hEff.efg !== null && aEff.efg !== null ? (hEff.efg - aEff.efg) * 0.08 * fRem : 0;
    const scoreDiff = hScore - aScore;
    const z = (scoreDiff + preMarginHome * fRem + efgAdj) / (sigma * Math.sqrt(Math.max(0.012, fRem)));
    let homeWinPct = clampProb(normalCDF(z), 0.015, 0.985) * 100;
    let awayWinPct = 100 - homeWinPct;

    if (liveBookVF) {
      homeWinPct = homeWinPct * 0.45 + liveBookVF.probA * 0.55;
      awayWinPct = 100 - homeWinPct;
    }

    const preTotal = odds?.overUnder || (sport === 'nba' ? 225 : sport === 'ncaaw' ? 136 : 145);
    const curTotal = hScore + aScore;
    const paceTotal = (curTotal / elapsedMin) * totalMin;
    const paceW = Math.min(0.82, elapsedMin / totalMin);
    const projFinalTotal = +(paceTotal * paceW + preTotal * (1 - paceW)).toFixed(1);

    const favSide = homeWinPct >= awayWinPct ? 'home' : 'away';
    const liveWinProbPct = +Math.min(99.5, Math.max(homeWinPct, awayWinPct)).toFixed(1);

    const metrics = [];
    if (hEff.efg !== null && aEff.efg !== null) {
      metrics.push({ label: 'eFG% Vivo', val: `${hEff.efg}%-${aEff.efg}%` });
    } else if (hEff.fgPct !== null && aEff.fgPct !== null) {
      metrics.push({ label: 'FG% Vivo', val: `${hEff.fgPct}%-${aEff.fgPct}%` });
    }
    if (hEff.tpPct !== null && aEff.tpPct !== null) {
      metrics.push({ label: 'Triples 3P%', val: `${hEff.tpPct}%-${aEff.tpPct}%` });
    }
    if (hEff.reb !== null && aEff.reb !== null) {
      metrics.push({ label: 'Reb / Ast', val: `${hEff.reb}/${hEff.ast ?? '-'}-${aEff.reb}/${aEff.ast ?? '-'}` });
    }
    metrics.push({ label: 'Ritmo Proy.', val: `~${projFinalTotal} pts` });
    if (hEff.ts !== null && aEff.ts !== null) {
      metrics.push({ label: 'TS% Real', val: `${hEff.ts}% · ${aEff.ts}%` });
    }

    const paceTag = odds?.overUnder
      ? projFinalTotal > odds.overUnder + 3
        ? `Ritmo ALTO (proy. ~${projFinalTotal} vs ${odds.overUnder})`
        : projFinalTotal < odds.overUnder - 3
        ? `Ritmo LENTO (proy. ~${projFinalTotal} vs ${odds.overUnder})`
        : `Ritmo pegado a línea (~${projFinalTotal})`
      : `Proyección final ~${projFinalTotal} pts`;

    const liveVerdict = `🏀 ${favSide === 'home' ? home.name : away.name} ${liveWinProbPct}% en vivo (${Math.round(remMin)}m rest.) · ${paceTag}`;

    return {
      sport,
      remMin: +remMin.toFixed(1),
      homeWinPct: +homeWinPct.toFixed(1),
      awayWinPct: +awayWinPct.toFixed(1),
      liveFavSide: favSide,
      liveFavName: favSide === 'home' ? home.name : away.name,
      liveWinProbPct,
      projFinalTotal,
      hEff,
      aEff,
      metrics: metrics.slice(0, 4),
      allMetrics: metrics,
      liveVerdict,
    };
  }

  // -----------------------------------------------------------------------
  // C) AMERICAN FOOTBALL LIVE SUPER-INTELIGENCIA (NFL / NCAAF)
  // -----------------------------------------------------------------------
  if (sport === 'nfl' || sport === 'ncaaf') {
    const totalMin = 60;
    const pNum = Math.max(1, Number(livePeriod) || 1);
    const clkMin = parseClockToMin(liveClock);
    const remMin =
      situation?.secondsLeft > 0
        ? situation.secondsLeft / 60
        : Math.max(0.2, Math.max(0, 4 - pNum) * 15 + (clkMin ?? 7.5));
    const fRem = Math.min(1, Math.max(0.015, remMin / totalMin));
    const sigma = sport === 'ncaaf' ? 15.2 : 13.6;
    const preMarginHome = (Math.log(clampProb(preHomeProb) / (1 - clampProb(preHomeProb))) / 1.702) * sigma;
    const z = (hScore - aScore + preMarginHome * fRem) / (sigma * Math.sqrt(fRem));
    let homeWinPct = clampProb(normalCDF(z), 0.015, 0.985) * 100;

    if (typeof situation?.espnHomeWinPct === 'number') {
      homeWinPct = situation.espnHomeWinPct * 0.72 + homeWinPct * 0.28;
    } else if (liveBookVF) {
      homeWinPct = homeWinPct * 0.45 + liveBookVF.probA * 0.55;
    }
    const awayWinPct = 100 - homeWinPct;
    const favSide = homeWinPct >= awayWinPct ? 'home' : 'away';
    const liveWinProbPct = +Math.max(homeWinPct, awayWinPct).toFixed(1);

    const preTotal = odds?.overUnder || (sport === 'ncaaf' ? 52.5 : 44.5);
    const elapsedMin = Math.max(1, totalMin - remMin);
    const paceW = Math.min(0.75, elapsedMin / totalMin);
    const projFinalTotal = +(((hScore + aScore) / elapsedMin) * totalMin * paceW + preTotal * (1 - paceW)).toFixed(1);

    const metrics = [];
    if (situation?.downDistanceText) metrics.push({ label: 'Situación', val: situation.downDistanceText });
    if (situation?.isRedZone) metrics.push({ label: 'Alerta', val: '🚨 ZONA ROJA' });
    metrics.push({ label: 'Win% Vivo', val: `${homeWinPct.toFixed(0)}% · ${awayWinPct.toFixed(0)}%` });
    metrics.push({ label: 'Proy. Puntos', val: `~${projFinalTotal} pts` });
    metrics.push({ label: 'Restante', val: `${Math.round(remMin)} min` });

    const liveVerdict = situation?.lastPlayText
      ? `🏈 ${favSide === 'home' ? home.name : away.name} ${liveWinProbPct}% vivo · ${situation.downDistanceText || ''} (${situation.lastPlayText.slice(0, 75)})`
      : `🏈 ${favSide === 'home' ? home.name : away.name} ${liveWinProbPct}% en vivo · Proyección ~${projFinalTotal} pts`;

    return {
      sport,
      remMin: +remMin.toFixed(1),
      homeWinPct: +homeWinPct.toFixed(1),
      awayWinPct: +awayWinPct.toFixed(1),
      liveFavSide: favSide,
      liveFavName: favSide === 'home' ? home.name : away.name,
      liveWinProbPct,
      projFinalTotal,
      situation,
      metrics: metrics.slice(0, 4),
      allMetrics: metrics,
      liveVerdict,
    };
  }

  // -----------------------------------------------------------------------
  // D) NHL LIVE SUPER-INTELIGENCIA (Saves, SV%, Derived Shots + Remaining Poisson)
  // -----------------------------------------------------------------------
  if (sport === 'nhl') {
    const pNum = Math.max(1, Number(livePeriod) || 1);
    const clkMin = parseClockToMin(liveClock);
    const remMin = pNum > 3 ? Math.max(0.2, clkMin ?? 2.5) : Math.max(0.2, (3 - pNum) * 20 + (clkMin ?? 10));
    const remFrac = Math.max(0.02, remMin / 60);

    const savesH = getStatNum(hSt, ['saves']);
    const savesA = getStatNum(aSt, ['saves']);
    const svPctH = getStatNum(hSt, ['savepct']);
    const svPctA = getStatNum(aSt, ['savepct']);
    const shotsH = savesA !== null ? hScore + savesA : null;
    const shotsA = savesH !== null ? aScore + savesH : null;

    const remLH = Math.max(0.05, 3.05 * preHomeProb * 2 * remFrac * 0.55 + 1.3 * remFrac);
    const remLA = Math.max(0.05, 3.05 * (1 - preHomeProb) * 2 * remFrac * 0.55 + 1.3 * remFrac);

    let pH = 0, pT = 0, pA = 0;
    for (let dh = 0; dh <= 6; dh++) {
      const phk = poissonPmf(remLH, dh);
      for (let da = 0; da <= 6; da++) {
        const p = phk * poissonPmf(remLA, da);
        if (hScore + dh > aScore + da) pH += p;
        else if (hScore + dh === aScore + da) pT += p;
        else pA += p;
      }
    }
    let homeWinPct = ((pH + pT * preHomeProb) / Math.max(1e-6, pH + pT + pA)) * 100;
    if (liveBookVF) homeWinPct = homeWinPct * 0.45 + liveBookVF.probA * 0.55;
    const awayWinPct = 100 - homeWinPct;
    const favSide = homeWinPct >= awayWinPct ? 'home' : 'away';
    const liveWinProbPct = +Math.max(homeWinPct, awayWinPct).toFixed(1);
    const projFinalGoals = +(hScore + aScore + remLH + remLA).toFixed(1);

    const metrics = [];
    if (shotsH !== null && shotsA !== null) metrics.push({ label: 'Tiros a Gol', val: `${shotsH} - ${shotsA}` });
    if (savesH !== null && savesA !== null) metrics.push({ label: 'Atajadas', val: `${savesH} - ${savesA}` });
    if (svPctH !== null && svPctA !== null) metrics.push({ label: 'Porteros SV%', val: `${(svPctH * 100).toFixed(0)}% · ${(svPctA * 100).toFixed(0)}%` });
    metrics.push({ label: 'Proy. Goles', val: `~${projFinalGoals}` });

    return {
      sport: 'nhl',
      remMin: +remMin.toFixed(1),
      homeWinPct: +homeWinPct.toFixed(1),
      awayWinPct: +awayWinPct.toFixed(1),
      liveFavSide: favSide,
      liveFavName: favSide === 'home' ? home.name : away.name,
      liveWinProbPct,
      projFinalGoals,
      metrics: metrics.slice(0, 4),
      allMetrics: metrics,
      liveVerdict: `🏒 ${favSide === 'home' ? home.name : away.name} ${liveWinProbPct}% en vivo · Proyección total ~${projFinalGoals} goles`,
    };
  }

  // -----------------------------------------------------------------------
  // E) TENNIS LIVE MARKOV CHAIN (Exact Set-Score State Probability)
  // -----------------------------------------------------------------------
  if (sport === 'tennis') {
    const lsH = home.linescores || [];
    const lsA = away.linescores || [];
    let setsH = 0, setsA = 0;
    for (let i = 0; i < Math.min(lsH.length, lsA.length) - 1; i++) {
      if (lsH[i] > lsA[i]) setsH++;
      else if (lsA[i] > lsH[i]) setsA++;
    }
    const curIdx = Math.max(0, Math.min(lsH.length, lsA.length) - 1);
    const curH = lsH[curIdx] ?? 0;
    const curA = lsA[curIdx] ?? 0;
    const psBase = (analysis?.tennisMarkov?.setWinPct || 60) / 100;
    const psHome = preFavSide === 'home' ? psBase : 1 - psBase;
    const curSetProbH = clampProb(psHome + (curH - curA) * 0.085, 0.06, 0.94);

    let homeWinProb;
    if (setsH >= 2) homeWinProb = 0.99;
    else if (setsA >= 2) homeWinProb = 0.01;
    else if (setsH === 1 && setsA === 0) homeWinProb = curSetProbH + (1 - curSetProbH) * psHome;
    else if (setsA === 1 && setsH === 0) homeWinProb = curSetProbH * psHome;
    else if (setsH === 1 && setsA === 1) homeWinProb = curSetProbH;
    else homeWinProb = curSetProbH * (psHome + (1 - psHome) * psHome) + (1 - curSetProbH) * (psHome * psHome);

    let homeWinPct = clampProb(homeWinProb, 0.02, 0.98) * 100;
    if (liveBookVF) homeWinPct = homeWinPct * 0.45 + liveBookVF.probA * 0.55;
    const awayWinPct = 100 - homeWinPct;
    const favSide = homeWinPct >= awayWinPct ? 'home' : 'away';
    const liveWinProbPct = +Math.max(homeWinPct, awayWinPct).toFixed(1);

    const metrics = [
      { label: 'Sets', val: `${setsH} - ${setsA}` },
      { label: 'Set Actual', val: `${curH} - ${curA}` },
      { label: 'Markov Vivo', val: `${liveWinProbPct}%` },
      { label: 'Superficie', val: match.surface || 'Dura' },
    ];

    return {
      sport: 'tennis',
      homeWinPct: +homeWinPct.toFixed(1),
      awayWinPct: +awayWinPct.toFixed(1),
      liveFavSide: favSide,
      liveFavName: favSide === 'home' ? home.name : away.name,
      liveWinProbPct,
      metrics,
      allMetrics: metrics,
      liveVerdict: `🎾 Cadena de Markov en vivo: ${favSide === 'home' ? home.name : away.name} ${liveWinProbPct}% (Sets ${setsH}-${setsA}, parcial ${curH}-${curA})`,
    };
  }

  // Fallback (MLB / UFC / other)
  return {
    sport,
    homeWinPct: +(preHomeProb * 100).toFixed(1),
    awayWinPct: +((1 - preHomeProb) * 100).toFixed(1),
    liveFavSide: preFavSide,
    liveFavName: preFavSide === 'home' ? home.name : away.name,
    liveWinProbPct: preProbPct,
    metrics: [
      { label: 'Estado', val: statusDetail || 'En juego' },
      { label: 'Prob. IA', val: `${preProbPct}%` },
    ],
    allMetrics: [],
    liveVerdict: `🔴 En vivo (${statusDetail || 'en juego'}): ventaja IA para ${preFavSide === 'home' ? home.name : away.name} (${preProbPct}%)`,
  };
}
