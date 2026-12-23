// SportIQ — Server-Side Protected Core Evaluation Engine (Vercel Serverless)
// Executes proprietary probability consensus, tail-risk simulation, and risk-control braking on the server.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const logit = (p) => Math.log(clamp(p, 1e-4, 1 - 1e-4) / (1 - clamp(p, 1e-4, 1 - 1e-4)));
const invLogit = (z) => 1 / (1 + Math.exp(-z));

function runServerMonteCarlo10k(seedStr, baseProb, sport, volMult = 1.0) {
  let h = 2166136261;
  const s = String(seedStr || 'siq');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const SD_MAP = {
    soccer: 1.38, nhl: 1.95, nba: 12.2, euroleague: 10.6, ncaab: 11.4, ncaaw: 12.2,
    nfl: 13.6, ncaaf: 15.2, rugby: 13.2, volleyball: 1.35, lacrosse: 4.2, mlb: 2.9, tennis: 1.8, ufc: 1.5,
  };
  const sd = (SD_MAP[sport] || 12.5) * clamp(volMult, 0.85, 1.45);
  const p = clamp(baseProb, 0.08, 0.96);
  const mu = (logit(p) / 1.702) * sd;
  let wins = 0;
  for (let i = 0; i < 5000; i++) {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const tail = rng() < 0.08 ? 1.45 : 1.0;
    if (mu + z * sd * tail > 0) wins++;
    if (mu - z * sd * tail > 0) wins++;
  }
  return +(wins / 100).toFixed(1);
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=60');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const uid = String(body.uid || 'match');
    const sport = String(body.sport || 'nba').toLowerCase();
    const baseProb = clamp(Number(body.baseProb ?? 0.55), 0.08, 0.96);
    const mktProb = clamp(Number(body.mktProb ?? baseProb), 0.08, 0.96);
    const favInj = Math.max(0, Number(body.favInjuries || 0));
    const isB2B = Boolean(body.isB2BFav);
    const isRLM = Boolean(body.isRLM);
    const drawProb = clamp(Number(body.drawProb || 0), 0, 0.5);
    const volMult = clamp(Number(body.volMult || 1.0), 0.85, 1.45);

    const mcPct = runServerMonteCarlo10k(uid, baseProb, sport, volMult);
    const mktDiff = baseProb - mktProb;

    let riskScore = 100 - mcPct;
    if (favInj >= 2) riskScore += Math.min(14, favInj * 3.5);
    if (isB2B) riskScore += 9;
    if (isRLM) riskScore += 13;
    if (mktDiff >= 0.07) riskScore += 10;
    if (sport === 'soccer' && drawProb >= 0.26) riskScore += 8;
    riskScore = clamp(+riskScore.toFixed(1), 8, 74);

    const alertLevel = riskScore >= 44 ? 'RED' : riskScore >= 28 ? 'YELLOW' : 'GREEN';
    const brakeWeight = alertLevel === 'RED' ? 0.32 : alertLevel === 'YELLOW' ? 0.16 : 0.06;
    const riskProb = clamp(1 - riskScore / 100, 0.22, 0.9);
    const blendedLogit =
      logit(baseProb) * (0.48 - brakeWeight * 0.5) +
      logit(mktProb) * 0.26 +
      logit(mcPct / 100) * (0.26 - brakeWeight * 0.5) +
      logit(riskProb) * brakeWeight;

    const consensusPct = +(clamp(invLogit(blendedLogit), 0.1, 0.96) * 100).toFixed(1);
    const marginErr = +clamp(Math.abs(baseProb - mktProb) * 45 + (alertLevel === 'RED' ? 6.5 : 3.2), 2.5, 15).toFixed(1);

    return res.status(200).json({
      ok: true,
      verifiedServer: true,
      consensusPct,
      ciLow: +Math.max(5, consensusPct - marginErr).toFixed(1),
      ciHigh: +Math.min(97, consensusPct + marginErr).toFixed(1),
      mcWinPct: mcPct,
      riskScore,
      alertLevel,
      verdictLabel:
        alertLevel === 'RED'
          ? '🔴 ALERTA ALTA — Riesgo elevado de sorpresa (evitar en parlay seguro)'
          : alertLevel === 'YELLOW'
          ? '🟡 PRECAUCIÓN — Factores de riesgo detectados (probabilidad ajustada)'
          : '🟢 APROBADO — Escenario validado sin alertas críticas',
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: 'Invalid request payload' });
  }
};
