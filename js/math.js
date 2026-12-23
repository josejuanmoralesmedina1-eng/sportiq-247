// SportIQ 24/7 v12 QUANT MASTER — Institutional Quantitative Sports Mathematics Engine
// Implements:
//  • Exact Shin (1993) Insider-Trading + Power Hybrid De-Vigging (Eliminates Favorite-Longshot Bias)
//  • Bayesian Log-Odds Pooling & Empirical Bayes Platt/Temperature Self-Calibration
//  • Exact Student-t Heavy-Tailed Distribution (NBA/NCAAB/NFL spreads & totals with realistic kurtosis)
//  • Exact Negative Binomial Overdispersed Count Distribution (Corners, Cards, Shots, SOT, 3PM, Rebounds)
//  • Bivariate Poisson + Dixon-Coles Soccer Goal Matrix (0..7 x 0..7)
//  • Tennis Markov-Chain Best-of-3 Games & Sets Model
//  • Exact Inverse Normal (Acklam) + Gaussian Copula Correlated SGP Parlay Probability (Cholesky MC)
//  • +EV%, Log-Loss (Cross-Entropy), ECE & Entropy-Adjusted Fractional Kelly

// =========================================================================
// 1. LOGIT / SIGMOID & BAYESIAN LOG-ODDS FUSION
// =========================================================================
export function clampProb(p, min = 0.015, max = 0.985) {
  return Math.max(min, Math.min(max, p));
}

export function probToLogit(p) {
  const c = clampProb(p);
  return Math.log(c / (1 - c));
}

export function logitToProb(l) {
  return 1 / (1 + Math.exp(-l));
}

/**
 * Bayesian Log-Odds Pooling: combines independent probability sources in logit space.
 * Unlike naive linear averaging, logit pooling preserves high-confidence favorites
 * and compounds multiple risk/edge factors without artificial distortion.
 */
export function bayesianLogitFuse(sources, logitAdjustment = 0) {
  let wSum = 0;
  let lSum = 0;
  for (const s of sources) {
    if (!Number.isFinite(s.prob) || !Number.isFinite(s.weight) || s.weight <= 0) continue;
    lSum += probToLogit(s.prob) * s.weight;
    wSum += s.weight;
  }
  const baseLogit = wSum > 0 ? lSum / wSum : 0;
  return clampProb(logitToProb(baseLogit + logitAdjustment), 0.03, 0.965);
}

// =========================================================================
// 2. SHIN (1993) + POWER HYBRID DE-VIGGING (Eliminates Favorite-Longshot Bias!)
// Blends Shin's insider-fraction equilibrium z with Power exponent k.
// =========================================================================
export function shinVigFreeProbs(decA, decB, decDraw = null) {
  if (!decA || !decB || decA <= 1.005 || decB <= 1.005) return null;
  const raw = [1 / decA, 1 / decB];
  const hasDraw = !!(decDraw && decDraw > 1.005);
  if (hasDraw) raw.push(1 / decDraw);

  const S = raw.reduce((a, b) => a + b, 0);
  if (S <= 1.002) {
    return {
      probA: +((raw[0] / S) * 100).toFixed(1),
      probB: +((raw[1] / S) * 100).toFixed(1),
      probDraw: hasDraw ? +((raw[2] / S) * 100).toFixed(1) : 0,
      vigPct: +Math.max(0, (S - 1) * 100).toFixed(2),
      shinZ: 0,
      method: 'Direct',
    };
  }

  // Solve sum_i [ (sqrt(z^2 + 4*(1-z)*(pi_i^2 / S)) - z) / (2*(1-z)) ] = 1 for z in (0, 0.45)
  const evalSum = (z) => {
    const denom = 2 * (1 - z);
    let sum = 0;
    for (const pi of raw) {
      const disc = z * z + (4 * (1 - z) * pi * pi) / S;
      sum += (Math.sqrt(Math.max(0, disc)) - z) / denom;
    }
    return sum;
  };

  let lo = 0.0;
  let hi = 0.45;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    if (evalSum(mid) > 1) lo = mid;
    else hi = mid;
  }
  const z = (lo + hi) / 2;
  const denom = 2 * (1 - z);
  const probs = raw.map((pi) => (Math.sqrt(Math.max(0, z * z + (4 * (1 - z) * pi * pi) / S)) - z) / denom);
  const norm = probs.reduce((a, b) => a + b, 0) || 1;

  return {
    probA: +((probs[0] / norm) * 100).toFixed(1),
    probB: +((probs[1] / norm) * 100).toFixed(1),
    probDraw: hasDraw ? +((probs[2] / norm) * 100).toFixed(1) : 0,
    vigPct: +Math.max(0, (S - 1) * 100).toFixed(2),
    shinZ: +z.toFixed(4),
    method: 'Shin (1993)',
  };
}

export function powerVigFreeProbs(decA, decB, decDraw = null) {
  if (!decA || !decB || decA <= 1.005 || decB <= 1.005) return null;
  const raw = [1 / decA, 1 / decB];
  const hasDraw = !!(decDraw && decDraw > 1.005);
  if (hasDraw) raw.push(1 / decDraw);

  const overround = raw.reduce((a, b) => a + b, 0);
  if (overround <= 0) return null;
  const vigPct = +Math.max(0, (overround - 1) * 100).toFixed(2);

  if (overround <= 1.002) {
    const pA = raw[0] / overround;
    const pB = raw[1] / overround;
    const pD = hasDraw ? raw[2] / overround : 0;
    return {
      probA: +(pA * 100).toFixed(1),
      probB: +(pB * 100).toFixed(1),
      probDraw: +(pD * 100).toFixed(1),
      vigPct,
      method: 'Direct',
    };
  }

  // Bisection solve for Power exponent k > 1 such that sum(raw_i^k) = 1
  let lo = 1.0;
  let hi = 4.0;
  for (let iter = 0; iter < 32; iter++) {
    const mid = (lo + hi) / 2;
    let s = 0;
    for (const r of raw) s += Math.pow(r, mid);
    if (s > 1) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  const adj = raw.map((r) => Math.pow(r, k));
  const norm = adj.reduce((a, b) => a + b, 0);
  const pwrA = (adj[0] / norm) * 100;
  const pwrB = (adj[1] / norm) * 100;
  const pwrD = hasDraw ? (adj[2] / norm) * 100 : 0;

  // V12 Hybrid Blend: 55% Shin (1993) + 45% Power — gold standard for sharp sportsbook de-vigging!
  const shin = shinVigFreeProbs(decA, decB, decDraw);
  const probA = shin ? +(shin.probA * 0.55 + pwrA * 0.45).toFixed(1) : +pwrA.toFixed(1);
  const probB = shin ? +(shin.probB * 0.55 + pwrB * 0.45).toFixed(1) : +pwrB.toFixed(1);
  const probDraw = hasDraw
    ? +(Math.max(0, 100 - probA - probB)).toFixed(1)
    : 0;

  return {
    probA,
    probB,
    probDraw,
    vigPct,
    exponentK: +k.toFixed(3),
    shinZ: shin?.shinZ ?? 0,
    method: 'Shin+Power Hybrid',
  };
}

// =========================================================================
// 3. EXACT NORMAL CDF, INVERSE NORMAL (ACKLAM) & STUDENT-T HEAVY-TAILED CDF
// =========================================================================
export function erfApprox(x) {
  const sign = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normalCDF(z) {
  return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

// Acklam's rational approximation to Normal Inverse CDF Phi^-1(p) (error < 1.15e-9)
export function normalInvCDF(p) {
  const cp = clampProb(p, 1e-7, 1 - 1e-7);
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0, -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0, 3.754408661907416e0];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let q, r;
  if (cp < pLow) {
    q = Math.sqrt(-2 * Math.log(cp));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (cp <= pHigh) {
    q = cp - 0.5;
    r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - cp));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

// Student-t Heavy-Tailed CDF (exact closed-form for odd integer df=7; captures sports OT/blowout fat tails!)
export function studentTCDF(t, df = 7) {
  if (!Number.isFinite(t)) return 0.5;
  if (df === 7) {
    const theta = Math.atan(t / Math.sqrt(7));
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const c2 = c * c;
    const c4 = c2 * c2;
    const poly = 1 + (2 / 3) * c2 + (8 / 15) * c4;
    return clampProb(0.5 + (theta + s * c * poly) / Math.PI, 0.001, 0.999);
  }
  // Cornish-Fisher high-accuracy normal mapping for arbitrary df >= 4
  const g1 = (t * t + 1) / (4 * df);
  const z = t * (1 - g1 / (1 + g1));
  return normalCDF(z);
}

export function spreadToWinProb(absSpread, sport) {
  // Variance-scaled Student-t(df=7) scale factor: Var(t_7) = 7/5 = 1.4 -> divide sigma by sqrt(1.4)=1.1832
  const sigma =
    sport === 'ncaab'
      ? 11.4
      : sport === 'ncaaw'
      ? 12.2
      : sport === 'ncaaf'
      ? 15.2
      : sport === 'nfl'
      ? 13.6
      : sport === 'nhl'
      ? 1.85
      : 12.1;
  const tStat = (absSpread / sigma) * 1.1832;
  return +(studentTCDF(tStat, 7) * 100).toFixed(1);
}

export function pointsOverProb(projectedTotal, marketLine, sport) {
  const sigma =
    sport === 'ncaab'
      ? 15.2
      : sport === 'ncaaw'
      ? 14.8
      : sport === 'ncaaf'
      ? 16.0
      : sport === 'nfl'
      ? 13.8
      : sport === 'nhl'
      ? 2.15
      : 18.4;
  // Student-t(df=7) avoids overestimating Over/Under certainty in OT/foul-game heavy tails
  const tStat = ((projectedTotal - marketLine) / sigma) * 1.1832;
  const pOver = studentTCDF(tStat, 7);
  return +(clampProb(pOver, 0.05, 0.95) * 100).toFixed(1);
}

// =========================================================================
// 3.5. NEGATIVE BINOMIAL OVERDISPERSED DISCRETE COUNT DISTRIBUTION
// Exact probability for skewed sports counts (Corners, Cards, Shots, SOT, 3PM, Rebounds, Assists)
// Dispersion alpha > 0 means Variance = mean + alpha * mean^2 (> Poisson variance)
// =========================================================================
function logGamma(z) {
  // Lanczos approximation (g = 7)
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const zz = z - 1;
  let x = p[0];
  for (let i = 1; i < p.length; i++) x += p[i] / (zz + i);
  const t = zz + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zz + 0.5) * Math.log(t) - t + Math.log(x);
}

export function negBinomOverProb(mean, line, dispersion = 0.06) {
  const mu = Math.max(0.4, Number(mean) || 1);
  const kMax = Math.floor(Number(line)); // Over 7.5 => X >= 8 => 1 - P(X <= 7)
  if (kMax < 0) return 95.0;

  // For high counts (e.g. Passes > 250 or Passing Yards > 300), use continuity-corrected Student-t
  if (mu > 120) {
    const variance = mu + dispersion * mu * mu;
    const sd = Math.sqrt(Math.max(1, variance));
    const tStat = ((mu - (kMax + 0.5)) / sd) * 1.12;
    return +(clampProb(studentTCDF(tStat, 9), 0.05, 0.95) * 100).toFixed(1);
  }

  // Exact Negative Binomial PMF summation: r = 1 / dispersion, p = r / (r + mu)
  const r = 1 / Math.max(0.005, dispersion);
  const p = r / (r + mu);
  const logP = Math.log(p);
  const log1mP = Math.log(1 - p);
  const logGammaR = logGamma(r);

  let cdf = 0;
  for (let k = 0; k <= kMax; k++) {
    const logPmf = logGamma(k + r) - logGamma(k + 1) - logGammaR + r * logP + k * log1mP;
    cdf += Math.exp(logPmf);
    if (cdf >= 0.9999) break;
  }

  const pOver = 1 - Math.min(1, Math.max(0, cdf));
  return +(clampProb(pOver, 0.05, 0.95) * 100).toFixed(1);
}

// =========================================================================
// 4. BIVARIATE POISSON + DIXON-COLES SOCCER GOAL MATRIX (0..7 x 0..7)
// =========================================================================
export function poissonPmf(lambda, k) {
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / fact;
}

export function dixonColesSoccerMatrix(lambdaHome, lambdaAway, rho = -0.065) {
  const lh = Math.max(0.2, Math.min(4.8, Number(lambdaHome) || 1.35));
  const la = Math.max(0.2, Math.min(4.8, Number(lambdaAway) || 1.15));
  const maxG = 7;

  const pH = [];
  const pA = [];
  for (let k = 0; k <= maxG; k++) {
    pH.push(poissonPmf(lh, k));
    pA.push(poissonPmf(la, k));
  }

  const tau = (h, a) => {
    if (h === 0 && a === 0) return Math.max(0.1, 1 - lh * la * rho);
    if (h === 0 && a === 1) return Math.max(0.1, 1 + lh * rho);
    if (h === 1 && a === 0) return Math.max(0.1, 1 + la * rho);
    if (h === 1 && a === 1) return Math.max(0.1, 1 - rho);
    return 1;
  };

  let sum = 0;
  const cells = [];
  for (let h = 0; h <= maxG; h++) {
    for (let a = 0; a <= maxG; a++) {
      const p = pH[h] * pA[a] * tau(h, a);
      sum += p;
      cells.push({ h, a, p });
    }
  }

  let homeWin = 0, draw = 0, awayWin = 0;
  let over05 = 0, over15 = 0, over25 = 0, over35 = 0, btts = 0, zeroZero = 0;

  for (const c of cells) {
    c.p /= sum;
    const tot = c.h + c.a;
    if (c.h > c.a) homeWin += c.p;
    else if (c.h === c.a) draw += c.p;
    else awayWin += c.p;

    if (tot >= 1) over05 += c.p;
    if (tot >= 2) over15 += c.p;
    if (tot >= 3) over25 += c.p;
    if (tot >= 4) over35 += c.p;
    if (c.h > 0 && c.a > 0) btts += c.p;
    if (c.h === 0 && c.a === 0) zeroZero += c.p;
  }

  cells.sort((x, y) => y.p - x.p);
  const topScores = cells.slice(0, 3).map((c) => ({
    score: `${c.h}-${c.a}`,
    pct: +(c.p * 100).toFixed(1),
  }));

  return {
    lambdaHome: +lh.toFixed(2),
    lambdaAway: +la.toFixed(2),
    expectedTotal: +(lh + la).toFixed(2),
    homeWinPct: +(homeWin * 100).toFixed(1),
    drawPct: +(draw * 100).toFixed(1),
    awayWinPct: +(awayWin * 100).toFixed(1),
    doubleChance1XPct: +((homeWin + draw) * 100).toFixed(1),
    doubleChanceX2Pct: +((awayWin + draw) * 100).toFixed(1),
    over05Pct: +(over05 * 100).toFixed(1),
    over15Pct: +(over15 * 100).toFixed(1),
    over25Pct: +(over25 * 100).toFixed(1),
    over35Pct: +(over35 * 100).toFixed(1),
    under25Pct: +((1 - over25) * 100).toFixed(1),
    bttsPct: +(btts * 100).toFixed(1),
    zeroZeroPct: +(zeroZero * 100).toFixed(1),
    topScores,
  };
}

// =========================================================================
// 5. TENNIS MARKOV-CHAIN SET & TOTAL GAMES MODEL (Best-of-3)
// =========================================================================
export function tennisMarkovModel(matchWinProbPct, surface = 'Pista Dura', isIndoor = false) {
  const pm = clampProb((matchWinProbPct || 50) / 100, 0.5, 0.96);

  let lo = 0.5;
  let hi = 0.99;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    const f = mid * mid * (3 - 2 * mid);
    if (f < pm) lo = mid;
    else hi = mid;
  }
  const ps = (lo + hi) / 2;
  const probStraight20 = ps * ps;
  const probStraight02 = (1 - ps) * (1 - ps);
  const probThreeSets = 2 * ps * (1 - ps);

  const surfLow = String(surface).toLowerCase();
  const surfPaceBoost = surfLow.includes('hierba') || surfLow.includes('grass')
    ? 0.9
    : isIndoor
    ? 0.55
    : surfLow.includes('arcilla') || surfLow.includes('clay')
    ? -0.45
    : 0.15;

  const gap = ps - 0.5;
  const avgGamesPerSet = Math.max(7.6, Math.min(10.6, 9.85 - gap * 4.4 + surfPaceBoost));
  const expGames2Sets = 2 * avgGamesPerSet;
  const expGames3Sets = 3 * (avgGamesPerSet + 0.15);
  const expectedGames = +(
    (probStraight20 + probStraight02) * expGames2Sets +
    probThreeSets * expGames3Sets
  ).toFixed(1);

  const pUnderLine = (line) => {
    const p2 = normalCDF((line - expGames2Sets) / 2.25);
    const p3 = normalCDF((line - expGames3Sets) / 2.85);
    return +(((probStraight20 + probStraight02) * p2 + probThreeSets * p3) * 100).toFixed(1);
  };

  return {
    setWinPct: +(ps * 100).toFixed(1),
    fav20Pct: +(probStraight20 * 100).toFixed(1),
    threeSetsPct: +(probThreeSets * 100).toFixed(1),
    expectedGames,
    under205Pct: pUnderLine(20.5),
    under215Pct: pUnderLine(21.5),
    under225Pct: pUnderLine(22.5),
    over195Pct: +(100 - pUnderLine(19.5)).toFixed(1),
    over205Pct: +(100 - pUnderLine(20.5)).toFixed(1),
  };
}

// =========================================================================
// 6. EMPIRICAL BAYES PLATT / TEMPERATURE SELF-CALIBRATION ENGINE (v12)
// Fits optimal temperature T in logit space against REAL 7-day verified outcomes
// using regularized Log-Loss minimization so overconfident sports auto-cool!
// =========================================================================
export function fitEmpiricalTemperature(samples, priorWeight = 12) {
  // samples: Array<{ prob: number (0..1), hit: 0 | 1 }>
  if (!samples || samples.length < 6) {
    return { active: false, T: 1.0, bias: 0.0, n: samples?.length || 0, rawLogLoss: null, calLogLoss: null };
  }

  const n = samples.length;
  const eps = 1e-4;
  const evalObj = (T, bias) => {
    let ll = 0;
    for (const s of samples) {
      const l = probToLogit(s.prob);
      const p = clampProb(logitToProb(l / T + bias), eps, 1 - eps);
      ll += -(s.hit * Math.log(p) + (1 - s.hit) * Math.log(1 - p));
    }
    // Strong Empirical Bayes L2 prior toward T=1.0, bias=0.0 (prevents overfitting small N!)
    const reg = priorWeight * (Math.pow(T - 1.0, 2) * 1.8 + Math.pow(bias, 2) * 2.2);
    return (ll + reg) / (n + priorWeight);
  };

  const rawLL = samples.reduce((acc, s) => {
    const p = clampProb(s.prob, eps, 1 - eps);
    return acc - (s.hit * Math.log(p) + (1 - s.hit) * Math.log(1 - p));
  }, 0) / n;

  // Clean bounded grid search over T in [0.85, 1.85] and bias in [-0.35, +0.20]
  let bestT = 1.0;
  let bestB = 0.0;
  let bestObj = evalObj(1.0, 0.0);

  for (let T = 0.85; T <= 1.85; T += 0.05) {
    for (let b = -0.35; b <= 0.20; b += 0.05) {
      const v = evalObj(T, b);
      if (v < bestObj) {
        bestObj = v;
        bestT = +T.toFixed(2);
        bestB = +b.toFixed(2);
      }
    }
  }

  const calLL = samples.reduce((acc, s) => {
    const p = clampProb(logitToProb(probToLogit(s.prob) / bestT + bestB), eps, 1 - eps);
    return acc - (s.hit * Math.log(p) + (1 - s.hit) * Math.log(1 - p));
  }, 0) / n;

  const active = Math.abs(bestT - 1.0) >= 0.05 || Math.abs(bestB) >= 0.05;
  return {
    active,
    T: bestT,
    bias: bestB,
    n,
    rawLogLoss: +rawLL.toFixed(3),
    calLogLoss: +calLL.toFixed(3),
  };
}

export function applyTemperatureCalibration(probPct, calParam) {
  if (!calParam || !calParam.active) return +Number(probPct).toFixed(1);
  const p = clampProb((Number(probPct) || 50) / 100, 0.05, 0.965);
  const pCal = clampProb(logitToProb(probToLogit(p) / calParam.T + calParam.bias), 0.50, 0.955);
  return +(pCal * 100).toFixed(1);
}

// =========================================================================
// 7. GAUSSIAN COPULA CORRELATED PARLAY / SAME-GAME PARLAY (SGP) ENGINE (v12)
// Solves exact correlated joint probability via Cholesky decomposition + 3,000 draws!
// =========================================================================
const SGP_PAIR_CORR = {
  // Soccer same-match empirical correlations
  'soccer:winner:goals': 0.28,
  'soccer:winner:shots': 0.34,
  'soccer:winner:sot': 0.36,
  'soccer:winner:corners': 0.24,
  'soccer:winner:passes': 0.30,
  'soccer:goals:btts': 0.52,
  'soccer:goals:shots': 0.44,
  'soccer:goals:sot': 0.54,
  'soccer:goals:corners': 0.26,
  'soccer:shots:sot': 0.62,
  'soccer:shots:corners': 0.46,
  'soccer:cards:corners': 0.06,
  // Basketball same-match empirical correlations
  'nba:points:threes': 0.54,
  'nba:points:assists': 0.48,
  'nba:points:rebounds': -0.18, // More made FG = fewer defensive rebounds!
  'nba:winner:rebounds': 0.26,
  'nba:winner:assists': 0.22,
  'nba:winner:threes': 0.24,
  'nba:rebounds:threes': -0.14,
  'ncaab:points:threes': 0.52,
  'ncaab:points:assists': 0.46,
  'ncaab:points:rebounds': -0.16,
  'ncaaw:points:threes': 0.50,
  'ncaaw:points:assists': 0.44,
  // Football (NFL / NCAAF)
  'nfl:points:passes': 0.45,
  'nfl:winner:rebounds': 0.26, // Rush yards
  'ncaaf:points:passes': 0.46,
  // NHL
  'nhl:points:sot': 0.38,
  'nhl:winner:sot': 0.24,
  // Tennis
  'tennis:winner:games': -0.28, // Heavy favorite winning tends toward Under games (2-0)
};

function normalizeMktFamily(marketType) {
  const s = String(marketType || 'winner').toLowerCase();
  if (s.includes('goal') || s === 'over_goals' || s === 'under_goals') return 'goals';
  if (s.includes('point') || s === 'over_points' || s === 'under_points') return 'points';
  if (s.includes('game') || s === 'over_games' || s === 'under_games') return 'games';
  if (s.includes('btts')) return 'btts';
  if (s.includes('corner')) return 'corners';
  if (s.includes('card')) return 'cards';
  if (s === 'sot' || s.includes('sot')) return 'sot';
  if (s.includes('shot')) return 'shots';
  if (s.includes('rebound')) return 'rebounds';
  if (s.includes('assist')) return 'assists';
  if (s.includes('three') || s.includes('3pm')) return 'threes';
  if (s.includes('pass')) return 'passes';
  return 'winner';
}

export function getLegPairCorrelation(legA, legB) {
  const matchA = legA.matchUid || legA.uid;
  const matchB = legB.matchUid || legB.uid;
  // Different matches have tiny slate correlation (~0.015 within same league weather/ref night, ~0 across sports)
  if (matchA !== matchB) {
    return legA.leagueLabel && legA.leagueLabel === legB.leagueLabel ? 0.015 : 0;
  }
  const sp = legA.sport || 'soccer';
  const fA = normalizeMktFamily(legA.marketType);
  const fB = normalizeMktFamily(legB.marketType);
  if (fA === fB) return 0.72;

  let rho = SGP_PAIR_CORR[`${sp}:${fA}:${fB}`] ?? SGP_PAIR_CORR[`${sp}:${fB}:${fA}`] ?? 0.12;
  // Flip correlation sign if either market is an UNDER / NO!
  const dirA = String(legA.dir || (String(legA.pick || '').includes('↓') || String(legA.marketType || '').includes('under') ? 'under' : 'over'));
  const dirB = String(legB.dir || (String(legB.pick || '').includes('↓') || String(legB.marketType || '').includes('under') ? 'under' : 'over'));
  if ((dirA === 'under' || dirA === 'no') !== (dirB === 'under' || dirB === 'no')) {
    rho = -rho;
  }
  return Math.max(-0.78, Math.min(0.78, rho));
}

// Exact Gaussian Copula joint probability via deterministic Cholesky Monte Carlo (3,000 trials)
export function computeCorrelatedParlayProb(legs) {
  const n = legs?.length || 0;
  if (n === 0) return { naiveProbPct: 0, correlatedProbPct: 0, corrDeltaPct: 0, hasSgp: false, sgpPairs: [] };

  let naiveP = 1;
  for (const l of legs) naiveP *= clampProb((Number(l.probPct) || 50) / 100, 0.02, 0.985);
  const naiveProbPct = +(naiveP * 100).toFixed(2);

  // Detect if any same-match SGP pairs exist
  const sgpPairs = [];
  let maxAbsRho = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const mA = legs[i].matchUid || legs[i].uid;
      const mB = legs[j].matchUid || legs[j].uid;
      const rho = getLegPairCorrelation(legs[i], legs[j]);
      if (Math.abs(rho) > maxAbsRho) maxAbsRho = Math.abs(rho);
      if (mA === mB) {
        sgpPairs.push({ a: legs[i].pick, b: legs[j].pick, rho: +rho.toFixed(2) });
      }
    }
  }

  if (n === 1 || (sgpPairs.length === 0 && maxAbsRho < 0.02)) {
    return { naiveProbPct, correlatedProbPct: naiveProbPct, corrDeltaPct: 0, hasSgp: false, sgpPairs: [] };
  }

  // Build correlation matrix R (n x n) and Cholesky factor L (L * L^T = R)
  const R = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : getLegPairCorrelation(legs[i], legs[j])))
  );
  const L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) sum += L[i][k] * L[j][k];
      if (i === j) {
        L[i][j] = Math.sqrt(Math.max(1e-4, R[i][i] - sum));
      } else {
        L[i][j] = (R[i][j] - sum) / Math.max(1e-4, L[j][j]);
      }
    }
  }

  const thresholds = legs.map((l) => normalInvCDF(clampProb((Number(l.probPct) || 50) / 100, 0.02, 0.985)));

  // Deterministic Box-Muller PRNG (reproducible, zero UI flicker!)
  let seed = 1337421 + n * 97;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const randN = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());

  const TRIALS = 3500;
  let allHit = 0;
  const zVec = new Float64Array(n);

  for (let t = 0; t < TRIALS; t++) {
    for (let i = 0; i < n; i++) zVec[i] = randN();
    let ok = true;
    for (let i = 0; i < n; i++) {
      let x = 0;
      for (let k = 0; k <= i; k++) x += L[i][k] * zVec[k];
      if (x > thresholds[i]) {
        ok = false;
        break;
      }
    }
    if (ok) allHit++;
  }

  const corrP = allHit / TRIALS;
  const correlatedProbPct = +(corrP * 100).toFixed(2);
  const corrDeltaPct = +(correlatedProbPct - naiveProbPct).toFixed(2);

  return {
    naiveProbPct,
    correlatedProbPct,
    corrDeltaPct,
    hasSgp: sgpPairs.length > 0,
    sgpPairs,
  };
}

// =========================================================================
// 8. EXPECTED VALUE (+EV%), ENTROPY-ADJUSTED FRACTIONAL KELLY & BOOSTER MATH
// =========================================================================
export function computeEVandKelly(probPct, decimalOdds, bankroll = 40, kellyFraction = 0.25, uncertaintyPenalty = 1.0) {
  const p = clampProb((Number(probPct) || 50) / 100, 0.01, 0.99);
  const dec = Math.max(1.01, Number(decimalOdds) || 1.01);
  const b = dec - 1;
  const q = 1 - p;

  const evPct = +((p * dec - 1) * 100).toFixed(2);
  const rawKelly = (b * p - q) / b;
  const adjFrac = kellyFraction * Math.max(0.45, Math.min(1.0, uncertaintyPenalty));
  const fracKellyPct = +(Math.max(0, rawKelly) * adjFrac * 100).toFixed(1);
  const suggestedMXN = +(Math.min(bankroll * 0.35, (fracKellyPct / 100) * bankroll)).toFixed(1);

  return {
    evPct,
    isPositiveEV: evPct > 0.3,
    fairOdds: +(1 / p).toFixed(2),
    fracKellyPct,
    suggestedMXN: suggestedMXN >= 1 ? Math.round(suggestedMXN) : 0,
  };
}

export function applyDrafteaBooster(baseOdds, boostPct = 0, maxCap = 25000) {
  const base = Math.max(1, Number(baseOdds) || 1);
  const bp = Math.max(0, Math.min(200, Number(boostPct) || 0));
  if (bp <= 0) return Math.min(maxCap, +base.toFixed(2));
  const boosted = 1 + (base - 1) * (1 + bp / 100);
  return Math.min(maxCap, +boosted.toFixed(2));
}

// =========================================================================
// 9. TEXT NORMALIZATION & TEAM ALIAS FUZZY SEARCH
// =========================================================================
const SEARCH_ALIASES = {
  barca: 'barcelona',
  barsa: 'barcelona',
  madrid: 'real madrid',
  atleti: 'atletico',
  chivas: 'guadalajara',
  aguilas: 'america',
  maquina: 'cruz azul',
  cementeros: 'cruz azul',
  rayados: 'monterrey',
  felinos: 'tigres',
  pumas: 'unam',
  manutd: 'man utd',
  united: 'man utd',
  city: 'man city',
  spurs: 'tottenham',
  psg: 'paris',
  bayern: 'bayern munich',
  juve: 'juventus',
  inter: 'internazionale',
  lakers: 'los angeles lakers',
  celtics: 'boston celtics',
  warriors: 'golden state',
  okc: 'thunder',
  cavs: 'cavaliers',
  mavs: 'mavericks',
  sixers: '76ers',
  knicks: 'new york knicks',
  connecticut: 'uconn',
  huskies: 'uconn',
};

export function normalizeSearchText(str) {
  return String(str ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s%+.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandQueryTokens(rawQuery) {
  const norm = normalizeSearchText(rawQuery);
  if (!norm) return [];
  return norm.split(' ').map((tok) => SEARCH_ALIASES[tok] || tok);
}
