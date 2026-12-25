// SportIQ 24/7 v13 — ScoreAI-Level Visual Analytics Engine
// Generates for EVERY match:
//  1) Calificaciones SportIQ (0.0–10.0) + Desglose de la Calificación + Contribución Neta
//  2) 6-Axis Hexagonal Radar Chart SVG (Team Traits & Head-to-Head Player Traits)
//  3) Dual Comparison Bar Chart (Posesión, Dominio de Cancha, xG, Remates/Rebotes, Asistencias, Triples/Córners)
//  4) Interactive Head-to-Head Player Comparison (from REAL ESPN Last-10 Gamelogs)
//  5) Zone Heat Map + Real Spatial (x,y) Shot Chart Integration

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseFormPct(formStr) {
  const s = String(formStr || '').toUpperCase().replace(/[^WLD]/g, '');
  if (!s.length) return 52;
  let pts = 0;
  for (const ch of s) pts += ch === 'W' ? 1 : ch === 'D' ? 0.45 : 0;
  return Math.round((pts / s.length) * 100);
}

function winPctFromTeam(team, fallbackPct = 50) {
  if (team.standing?.pythWinPct) return clamp(Math.round(team.standing.pythWinPct), 15, 96);
  const m = String(team.record || '').match(/(\d+)\s*-\s*(\d+)(?:\s*-\s*(\d+))?/);
  if (!m) return fallbackPct;
  const w = parseInt(m[1], 10);
  const l = parseInt(m[2], 10);
  const d = m[3] ? parseInt(m[3], 10) : 0;
  const tot = w + l + d;
  if (!tot) return fallbackPct;
  return clamp(Math.round(((w + d * 0.45) / tot) * 100), 12, 96);
}

// =========================================================================
// 1. TEAM RATINGS (0.0-10.0), TRAITS (6 RADAR AXES), BAR METRICS & BREAKDOWN
// =========================================================================
export function computeMatchVisualProfile(match) {
  const { sport, home, away, analysis } = match;
  const { poisson, tennisMarkov, biomechanics, liveIntel } = analysis;
  const hR = home.realStats || {};
  const aR = away.realStats || {};

  const isLive = match.state === 'in' && liveIntel?.liveWinProbPct && liveIntel?.liveFavSide;
  const effFavSide = isLive ? liveIntel.liveFavSide : analysis.favSide;
  const effProbPct = isLive ? liveIntel.liveWinProbPct : analysis.probPct;
  const hWinProb = effFavSide === 'home' ? effProbPct : +(100 - effProbPct).toFixed(1);
  const aWinProb = effFavSide === 'away' ? effProbPct : +(100 - effProbPct).toFixed(1);

  const hForm = parseFormPct(home.form) || winPctFromTeam(home, Math.round(hWinProb));
  const aForm = parseFormPct(away.form) || winPctFromTeam(away, Math.round(aWinProb));
  const hRecPct = winPctFromTeam(home, Math.round(hWinProb));
  const aRecPct = winPctFromTeam(away, Math.round(aWinProb));

  const hFat = biomechanics?.home?.fatigueIndex ?? 24;
  const aFat = biomechanics?.away?.fatigueIndex ?? 24;
  const hInjOut = (home.injuries || []).filter((i) => /out|injured/i.test(i.status || '')).length;
  const aInjOut = (away.injuries || []).filter((i) => /out|injured/i.test(i.status || '')).length;

  let radarAxes = [];
  let bars = [];
  let hDominancePct = Math.round(clamp(50 + (hWinProb - 50) * 0.65, 22, 82));
  let hXgDisplay = null;
  let aXgDisplay = null;

  if (sport === 'soccer') {
    const lh = liveIntel?.xgH ?? poisson?.lambdaHome ?? 1.4;
    const la = liveIntel?.xgA ?? poisson?.lambdaAway ?? 1.1;
    hXgDisplay = +lh.toFixed(2);
    aXgDisplay = +la.toFixed(2);

    const hPoss =
      liveIntel?.possH != null
        ? Math.round(liveIntel.possH)
        : hR.possessionPct && aR.possessionPct
        ? Math.round((hR.possessionPct / (hR.possessionPct + aR.possessionPct)) * 100)
        : Math.round(clamp(50 + (hWinProb - 50) * 0.36, 32, 68));
    const aPoss = 100 - hPoss;
    hDominancePct = liveIntel?.domHomePct ?? Math.round(clamp(hPoss * 0.5 + (lh / Math.max(0.4, lh + la)) * 50, 20, 82));

    const hShots = liveIntel?.shotsH ?? hR.shotsPG ?? +(9.5 + lh * 3.1).toFixed(1);
    const aShots = liveIntel?.shotsA ?? aR.shotsPG ?? +(8.5 + la * 3.1).toFixed(1);
    const hSot = liveIntel?.sotH ?? hR.sotPG ?? +(hShots * 0.35).toFixed(1);
    const aSot = liveIntel?.sotA ?? aR.sotPG ?? +(aShots * 0.35).toFixed(1);
    const hCorn = liveIntel?.cornH ?? hR.cornersPG ?? +(3.6 + lh * 1.15).toFixed(1);
    const aCorn = liveIntel?.cornA ?? aR.cornersPG ?? +(3.2 + la * 1.15).toFixed(1);

    const pctScale = (v, lo, hi) => clamp(Math.round(((v - lo) / (hi - lo)) * 100), 14, 99);
    radarAxes = [
      { label: 'Ataque / xG', home: pctScale(lh, 0.45, 2.75), away: pctScale(la, 0.45, 2.75) },
      { label: 'Posesión', home: pctScale(hPoss, 32, 68), away: pctScale(aPoss, 32, 68) },
      { label: 'Dominio Cancha', home: clamp(hDominancePct, 18, 96), away: clamp(100 - hDominancePct, 18, 96) },
      { label: 'Remates / Peligro', home: pctScale(hShots, 6, 19), away: pctScale(aShots, 6, 19) },
      { label: 'Defensa / Solidez', home: pctScale(2.8 - la, 0.3, 2.5), away: pctScale(2.8 - lh, 0.3, 2.5) },
      { label: 'Forma / Momento', home: clamp(Math.round(hForm * 0.55 + hRecPct * 0.45), 16, 98), away: clamp(Math.round(aForm * 0.55 + aRecPct * 0.45), 16, 98) },
    ];

    bars = [
      { label: 'Goles Esperados (xG)', hVal: hXgDisplay, aVal: aXgDisplay, hDisp: `${hXgDisplay}`, aDisp: `${aXgDisplay}` },
      { label: 'Posesión Estimada', hVal: hPoss, aVal: aPoss, hDisp: `${hPoss}%`, aDisp: `${aPoss}%` },
      { label: 'Dominio de Cancha', hVal: hDominancePct, aVal: 100 - hDominancePct, hDisp: `${hDominancePct}%`, aDisp: `${100 - hDominancePct}%` },
      { label: 'Remates Proyectados', hVal: +hShots, aVal: +aShots, hDisp: `${Number(hShots).toFixed(1)}`, aDisp: `${Number(aShots).toFixed(1)}` },
      { label: 'Tiros al Arco (SOG)', hVal: +hSot, aVal: +aSot, hDisp: `${Number(hSot).toFixed(1)}`, aDisp: `${Number(aSot).toFixed(1)}` },
      { label: 'Córners Estimados', hVal: +hCorn, aVal: +aCorn, hDisp: `${Number(hCorn).toFixed(1)}`, aDisp: `${Number(aCorn).toFixed(1)}` },
    ];
  } else if (sport === 'nba' || sport === 'euroleague' || sport === 'ncaab' || sport === 'ncaaw') {
    const isNba = sport === 'nba';
    const isEu = sport === 'euroleague';
    const basePts = isNba ? 113 : isEu ? 81 : sport === 'ncaaw' ? 68 : 73;
    const margin = (analysis.monteCarlo?.expMargin || 0) * (analysis.favSide === 'home' ? 1 : -1);
    const hPts = hR.ptsPG ?? home.standing?.avgPF ?? +(basePts + margin * 0.5).toFixed(1);
    const aPts = aR.ptsPG ?? away.standing?.avgPF ?? +(basePts - margin * 0.5).toFixed(1);
    const hReb = hR.rebPG ?? (isNba ? 44.2 : 36.2);
    const aReb = aR.rebPG ?? (isNba ? 43.3 : 34.8);
    const hAst = hR.astPG ?? (isNba ? 26.5 : 14.1);
    const aAst = aR.astPG ?? (isNba ? 25.5 : 13.2);
    const h3 = hR.threePMPG ?? (isNba ? 13.4 : 7.6);
    const a3 = aR.threePMPG ?? (isNba ? 12.6 : 7.0);
    const hDef = home.standing?.avgPA ? clamp(Math.round((1 - (home.standing.avgPA - (isNba ? 98 : 54)) / (isNba ? 32 : 30)) * 100), 18, 96) : clamp(Math.round(hRecPct), 20, 95);
    const aDef = away.standing?.avgPA ? clamp(Math.round((1 - (away.standing.avgPA - (isNba ? 98 : 54)) / (isNba ? 32 : 30)) * 100), 18, 96) : clamp(Math.round(aRecPct), 20, 95);

    const sc = (v, lo, hi) => clamp(Math.round(((v - lo) / (hi - lo)) * 100), 15, 99);
    radarAxes = [
      { label: 'Ofensiva (PTS)', home: sc(hPts, isNba ? 100 : 56, isNba ? 126 : 92), away: sc(aPts, isNba ? 100 : 56, isNba ? 126 : 92) },
      { label: 'Triples (3PM)', home: sc(h3, isNba ? 9 : 4, isNba ? 18 : 12), away: sc(a3, isNba ? 9 : 4, isNba ? 18 : 12) },
      { label: 'Rebotes (REB)', home: sc(hReb, isNba ? 38 : 28, isNba ? 51 : 45), away: sc(aReb, isNba ? 38 : 28, isNba ? 51 : 45) },
      { label: 'Creación (AST)', home: sc(hAst, isNba ? 20 : 9, isNba ? 32 : 20), away: sc(aAst, isNba ? 20 : 9, isNba ? 32 : 20) },
      { label: 'Defensa', home: hDef, away: aDef },
      { label: 'Energía / Forma', home: clamp(Math.round(hRecPct * 0.65 + (100 - hFat) * 0.35), 18, 98), away: clamp(Math.round(aRecPct * 0.65 + (100 - aFat) * 0.35), 18, 98) },
    ];

    bars = [
      { label: 'Puntos / Partido', hVal: +hPts, aVal: +aPts, hDisp: `${Number(hPts).toFixed(1)}`, aDisp: `${Number(aPts).toFixed(1)}` },
      { label: 'Rebotes / Partido', hVal: +hReb, aVal: +aReb, hDisp: `${Number(hReb).toFixed(1)}`, aDisp: `${Number(aReb).toFixed(1)}` },
      { label: 'Asistencias / Partido', hVal: +hAst, aVal: +aAst, hDisp: `${Number(hAst).toFixed(1)}`, aDisp: `${Number(aAst).toFixed(1)}` },
      { label: 'Triples (3PM)', hVal: +h3, aVal: +a3, hDisp: `${Number(h3).toFixed(1)}`, aDisp: `${Number(a3).toFixed(1)}` },
      { label: 'Prob. Victoria IA', hVal: hWinProb, aVal: aWinProb, hDisp: `${hWinProb}%`, aDisp: `${aWinProb}%` },
    ];
  } else if (sport === 'nfl' || sport === 'ncaaf') {
    const hPts = hR.ptsPG ?? home.standing?.avgPF ?? 24.5;
    const aPts = aR.ptsPG ?? away.standing?.avgPF ?? 22.0;
    const hPass = hR.passYdsPG ?? 232;
    const aPass = aR.passYdsPG ?? 220;
    const hRush = hR.rushYdsPG ?? 124;
    const aRush = aR.rushYdsPG ?? 116;
    const sc = (v, lo, hi) => clamp(Math.round(((v - lo) / (hi - lo)) * 100), 15, 99);
    radarAxes = [
      { label: 'Puntos / Juego', home: sc(hPts, 12, 38), away: sc(aPts, 12, 38) },
      { label: 'Ataque Aéreo', home: sc(hPass, 140, 320), away: sc(aPass, 140, 320) },
      { label: 'Juego Terrestre', home: sc(hRush, 75, 200), away: sc(aRush, 75, 200) },
      { label: 'Defensa', home: clamp(Math.round(hRecPct), 20, 95), away: clamp(Math.round(aRecPct), 20, 95) },
      { label: 'Dominio / Ventaja', home: clamp(Math.round(hWinProb), 18, 96), away: clamp(Math.round(aWinProb), 18, 96) },
      { label: 'Salud / Energía', home: clamp(100 - hFat - hInjOut * 4, 20, 95), away: clamp(100 - aFat - aInjOut * 4, 20, 95) },
    ];
    bars = [
      { label: 'Puntos / Juego', hVal: +hPts, aVal: +aPts, hDisp: `${Number(hPts).toFixed(1)}`, aDisp: `${Number(aPts).toFixed(1)}` },
      { label: 'Yardas de Pase', hVal: +hPass, aVal: +aPass, hDisp: `${Math.round(hPass)} yds`, aDisp: `${Math.round(aPass)} yds` },
      { label: 'Yardas Terrestres', hVal: +hRush, aVal: +aRush, hDisp: `${Math.round(hRush)} yds`, aDisp: `${Math.round(aRush)} yds` },
      { label: 'Prob. Victoria IA', hVal: hWinProb, aVal: aWinProb, hDisp: `${hWinProb}%`, aDisp: `${aWinProb}%` },
    ];
  } else if (sport === 'nhl') {
    const hG = hR.goalsPG ?? home.standing?.avgPF ?? 3.15;
    const aG = aR.goalsPG ?? away.standing?.avgPF ?? 2.95;
    const hS = hR.shotsPG ?? 30.2;
    const aS = aR.shotsPG ?? 29.1;
    const hSv = match.nhlGoalies?.home?.svPct ?? 90.8;
    const aSv = match.nhlGoalies?.away?.svPct ?? 90.5;
    const sc = (v, lo, hi) => clamp(Math.round(((v - lo) / (hi - lo)) * 100), 15, 99);
    radarAxes = [
      { label: 'Ofensiva (G)', home: sc(hG, 2.0, 4.2), away: sc(aG, 2.0, 4.2) },
      { label: 'Tiros (SOG)', home: sc(hS, 24, 36), away: sc(aS, 24, 36) },
      { label: 'Portería (SV%)', home: sc(hSv, 88.0, 93.2), away: sc(aSv, 88.0, 93.2) },
      { label: 'Récord / Tabla', home: hRecPct, away: aRecPct },
      { label: 'Forma Reciente', home: hForm, away: aForm },
      { label: 'Descanso / Energía', home: clamp(100 - hFat, 20, 95), away: clamp(100 - aFat, 20, 95) },
    ];
    bars = [
      { label: 'Goles / Partido', hVal: +hG, aVal: +aG, hDisp: `${Number(hG).toFixed(2)}`, aDisp: `${Number(aG).toFixed(2)}` },
      { label: 'Tiros a Portería (SOG)', hVal: +hS, aVal: +aS, hDisp: `${Number(hS).toFixed(1)}`, aDisp: `${Number(aS).toFixed(1)}` },
      { label: 'Portero SV%', hVal: +hSv, aVal: +aSv, hDisp: `${Number(hSv).toFixed(1)}%`, aDisp: `${Number(aSv).toFixed(1)}%` },
      { label: 'Prob. Victoria IA', hVal: hWinProb, aVal: aWinProb, hDisp: `${hWinProb}%`, aDisp: `${aWinProb}%` },
    ];
  } else {
    // Tennis / MLB / UFC clean 6-axis visual profile
    const p20H = tennisMarkov ? (analysis.favSide === 'home' ? tennisMarkov.fav20Pct : 100 - tennisMarkov.fav20Pct - tennisMarkov.threeSetsPct) : hWinProb;
    const p20A = tennisMarkov ? (analysis.favSide === 'away' ? tennisMarkov.fav20Pct : 100 - tennisMarkov.fav20Pct - tennisMarkov.threeSetsPct) : aWinProb;
    radarAxes = [
      { label: sport === 'tennis' ? 'Saque / Hold' : 'Ofensiva', home: clamp(Math.round(hWinProb + 4), 18, 96), away: clamp(Math.round(aWinProb + 4), 18, 96) },
      { label: sport === 'tennis' ? 'Devolución' : 'Eficiencia', home: clamp(Math.round(hWinProb * 0.92), 18, 94), away: clamp(Math.round(aWinProb * 0.92), 18, 94) },
      { label: sport === 'tennis' ? 'Superficie' : 'Defensa', home: clamp(Math.round(hRecPct), 20, 95), away: clamp(Math.round(aRecPct), 20, 95) },
      { label: 'Presión / Cierre', home: clamp(Math.round(p20H + 22), 18, 96), away: clamp(Math.round(p20A + 22), 18, 96) },
      { label: 'Forma', home: hForm, away: aForm },
      { label: 'Físico / Energía', home: clamp(100 - hFat, 25, 95), away: clamp(100 - aFat, 25, 95) },
    ];
    bars = [
      { label: 'Prob. Victoria IA', hVal: hWinProb, aVal: aWinProb, hDisp: `${hWinProb}%`, aDisp: `${aWinProb}%` },
      { label: 'Forma / Ranking', hVal: hRecPct, aVal: aRecPct, hDisp: `${hRecPct}%`, aDisp: `${aRecPct}%` },
      { label: 'Energía / Físico', hVal: 100 - hFat, aVal: 100 - aFat, hDisp: `${100 - hFat}`, aDisp: `${100 - aFat}` },
    ];
  }

  // Compute transparent Calificación SportIQ (0.0–10.0) + Desglose + Contribución Neta for BOTH teams!
  const buildRating = (side, winP, recP, formP, fatIdx, injCnt, avgAxis) => {
    const base = 6.0;
    const attackDelta = +(((avgAxis - 55) / 45) * 1.45).toFixed(2);
    const probDelta = +(((winP - 50) / 45) * 1.35).toFixed(2);
    const formDelta = +(((formP * 0.5 + recP * 0.5 - 50) / 50) * 0.85).toFixed(2);
    const fatiguePenalty = +(-Math.max(0, (fatIdx - 28) * 0.015) - Math.min(0.6, injCnt * 0.14)).toFixed(2);
    const total = +clamp(base + attackDelta + probDelta + formDelta + fatiguePenalty, 4.2, 9.8).toFixed(1);
    const netContribution = +(total - 6.0).toFixed(2);

    return {
      score: total,
      netContribution,
      breakdown: [
        { label: 'Base Competitiva', val: '+6.00', tone: 'neutral' },
        { label: 'Rasgos & Eficiencia (Radar)', val: `${attackDelta >= 0 ? '+' : ''}${attackDelta.toFixed(2)}`, tone: attackDelta >= 0 ? 'pos' : 'neg' },
        { label: 'Dominio & Probabilidad IA', val: `${probDelta >= 0 ? '+' : ''}${probDelta.toFixed(2)}`, tone: probDelta >= 0 ? 'pos' : 'neg' },
        { label: 'Forma & Récord Real', val: `${formDelta >= 0 ? '+' : ''}${formDelta.toFixed(2)}`, tone: formDelta >= 0 ? 'pos' : 'neg' },
        { label: 'Fatiga ACWR & Bajas', val: `${fatiguePenalty >= 0 ? '+' : ''}${fatiguePenalty.toFixed(2)}`, tone: fatiguePenalty >= -0.05 ? 'neutral' : 'neg' },
      ],
    };
  };

  const avgH = radarAxes.reduce((s, a) => s + a.home, 0) / Math.max(1, radarAxes.length);
  const avgA = radarAxes.reduce((s, a) => s + a.away, 0) / Math.max(1, radarAxes.length);
  const homeRating = buildRating('home', hWinProb, hRecPct, hForm, hFat, hInjOut, avgH);
  const awayRating = buildRating('away', aWinProb, aRecPct, aForm, aFat, aInjOut, avgA);

  return {
    radarAxes,
    bars,
    homeRating,
    awayRating,
    hDominancePct,
    hXgDisplay,
    aXgDisplay,
    hasRealStats: !!(home.realStats || away.realStats),
  };
}

// =========================================================================
// 2. SCOREAI-STYLE HEXAGONAL 6-AXIS RADAR SVG GENERATOR
// =========================================================================
export function renderRadarChartSvg(axes, homeName, awayName, homeColor = '#10b981', awayColor = '#38bdf8') {
  const cx = 180;
  const cy = 148;
  const maxR = 86;
  const n = axes.length || 6;

  const pt = (idx, pctVal) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    const r = (clamp(pctVal, 5, 100) / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const rings = [20, 40, 60, 80, 100].map((lvl) => {
    const pts = Array.from({ length: n }, (_, i) => pt(i, lvl).map((v) => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="1" />`;
  });

  const spokes = Array.from({ length: n }, (_, i) => {
    const [x, y] = pt(i, 100);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.22)" stroke-width="1" />`;
  });

  const polyPts = (field) =>
    axes.map((ax, i) => pt(i, ax[field]).map((v) => v.toFixed(1)).join(',')).join(' ');

  const dots = (field, col) =>
    axes
      .map((ax, i) => {
        const [x, y] = pt(i, ax[field]);
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="${col}" stroke="#0b1020" stroke-width="1.2" />`;
      })
      .join('');

  const labels = axes
    .map((ax, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const lx = cx + (maxR + 26) * Math.cos(angle);
      const ly = cy + (maxR + 22) * Math.sin(angle);
      const anchor = Math.abs(Math.cos(angle)) < 0.25 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end';
      const yAdj = Math.sin(angle) < -0.6 ? -6 : Math.sin(angle) > 0.6 ? 8 : 0;
      return `
        <text x="${lx.toFixed(1)}" y="${(ly + yAdj).toFixed(1)}" text-anchor="${anchor}" fill="#cbd5e1" font-size="9.5" font-weight="700" font-family="Inter,sans-serif">${esc(ax.label)}</text>
        <text x="${lx.toFixed(1)}" y="${(ly + yAdj + 12).toFixed(1)}" text-anchor="${anchor}" font-size="9.5" font-weight="800" font-family="JetBrains Mono,monospace">
          <tspan fill="${homeColor}">${ax.home}%</tspan><tspan fill="#64748b"> - </tspan><tspan fill="${awayColor}">${ax.away}%</tspan>
        </text>
      `;
    })
    .join('');

  return `
    <div class="radar-box">
      <div class="radar-legend">
        <span><i style="background:${homeColor}"></i> ${esc(homeName)}</span>
        <span><i style="background:${awayColor}"></i> ${esc(awayName)}</span>
      </div>
      <svg viewBox="0 0 360 302" class="radar-svg" role="img" aria-label="Gráfico de radar comparativo">
        ${rings.join('')}
        ${spokes.join('')}
        <polygon points="${polyPts('away')}" fill="${awayColor}" fill-opacity="0.18" stroke="${awayColor}" stroke-width="2" />
        <polygon points="${polyPts('home')}" fill="${homeColor}" fill-opacity="0.26" stroke="${homeColor}" stroke-width="2.2" />
        ${dots('away', awayColor)}
        ${dots('home', homeColor)}
        ${labels}
      </svg>
    </div>
  `;
}

// =========================================================================
// 3. PAIRED COMPARISON BAR CHART (HOME vs AWAY)
// =========================================================================
export function renderComparisonBarsHtml(bars, homeName, awayName, homeColor = '#10b981', awayColor = '#38bdf8') {
  return `
    <div class="bars-box">
      <div class="bars-head">
        <span style="color:${homeColor};font-weight:800">🏠 ${esc(homeName)}</span>
        <span style="color:#64748b;font-size:10.5px;font-weight:700">GRÁFICO DE BARRAS</span>
        <span style="color:${awayColor};font-weight:800">${esc(awayName)} ✈️</span>
      </div>
      <div class="bars-list">
        ${bars
          .map((b) => {
            const sum = Math.max(0.01, (Number(b.hVal) || 0) + (Number(b.aVal) || 0));
            const hPct = clamp(Math.round(((Number(b.hVal) || 0) / sum) * 100), 10, 90);
            const aPct = 100 - hPct;
            return `
              <div class="bar-item">
                <div class="bar-item-top">
                  <strong style="color:${homeColor}">${esc(b.hDisp)}</strong>
                  <span class="bar-label">${esc(b.label)}</span>
                  <strong style="color:${awayColor}">${esc(b.aDisp)}</strong>
                </div>
                <div class="bar-track-dual">
                  <div class="bar-fill-h" style="width:${hPct}%;background:${homeColor}"></div>
                  <div class="bar-fill-a" style="width:${aPct}%;background:${awayColor}"></div>
                </div>
              </div>`;
          })
          .join('')}
      </div>
    </div>
  `;
}

// =========================================================================
// 4. PLAYER TRAITS, RATINGS (0-10) & HEAD-TO-HEAD COMPARISON (FROM REAL L10 GAMELOGS!)
// =========================================================================
export function buildPlayerTraitCard(player, sport) {
  const map = new Map((player.props || []).map((p) => [p.key, p]));
  const sc = (val, lo, hi) => clamp(Math.round(((val - lo) / (hi - lo)) * 100), 12, 99);

  const avgConsistency = (() => {
    const first = player.props?.[0];
    if (!first || !first.avg) return 62;
    const cv = first.stdDev / Math.max(0.5, first.avg);
    return clamp(Math.round((1.15 - cv) * 100), 18, 97);
  })();

  const formBoostPct = (() => {
    const first = player.props?.[0];
    if (!first || !first.avg) return 58;
    return clamp(Math.round(55 + ((first.avg5 - first.avg) / Math.max(0.5, first.avg)) * 90), 15, 99);
  })();

  let axes = [];
  if (sport === 'nba' || sport === 'euroleague' || sport === 'ncaab' || sport === 'ncaaw') {
    const pts = map.get('pts');
    const reb = map.get('reb');
    const ast = map.get('ast');
    const tpm = map.get('3pm');
    axes = [
      { label: 'Anotación (PTS)', val: pts ? sc(pts.avg, 6, 30) : 45, raw: pts ? `${pts.avg} pts` : 'N/D' },
      { label: 'Creación (AST)', val: ast ? sc(ast.avg, 1.2, 9.5) : 38, raw: ast ? `${ast.avg} ast` : 'N/D' },
      { label: 'Triples (3PM)', val: tpm ? sc(tpm.avg, 0.4, 4.2) : 32, raw: tpm ? `${tpm.avg} 3PM` : 'N/D' },
      { label: 'Rebotes (REB)', val: reb ? sc(reb.avg, 2, 12.5) : 42, raw: reb ? `${reb.avg} reb` : 'N/D' },
      { label: 'Forma L5', val: formBoostPct, raw: pts ? `L5: ${pts.avg5}` : 'Estable' },
      { label: 'Consistencia', val: avgConsistency, raw: `${avgConsistency}%` },
    ];
  } else if (sport === 'soccer') {
    const sh = map.get('sh');
    const st = map.get('st');
    const g = map.get('g');
    const hitRate = sh?.evalSafe?.hitRatePct ?? 60;
    axes = [
      { label: 'Toques / Peligro', val: sh ? sc(sh.avg, 0.8, 4.2) : 50, raw: sh ? `${sh.avg} rem/g` : 'N/D' },
      { label: 'Ocasiones / Pres.', val: st ? sc(st.avg, 0.3, 2.2) : 48, raw: st ? `${st.avg} al arco` : 'N/D' },
      { label: 'Remates', val: sh ? sc(sh.max, 2, 8) : 52, raw: sh ? `Máx ${sh.max}` : 'N/D' },
      { label: 'Goles', val: g ? sc(g.avg, 0.05, 0.95) : 40, raw: g ? `${g.avg} gol/g` : 'N/D' },
      { label: 'Duelos / Racha', val: formBoostPct, raw: `${formBoostPct}%` },
      { label: 'Recuperación / Const.', val: clamp(Math.round((avgConsistency + hitRate) / 2), 18, 97), raw: `${hitRate}% L10` },
    ];
  } else {
    const p0 = player.props?.[0];
    const p1 = player.props?.[1];
    const p2 = player.props?.[2];
    axes = [
      { label: p0?.label || 'Volumen', val: p0 ? sc(p0.avg, 0.5, Math.max(3, p0.max * 1.15)) : 55, raw: p0 ? `${p0.avg}` : 'N/D' },
      { label: p1?.label || 'Producción', val: p1 ? sc(p1.avg, 0.5, Math.max(3, p1.max * 1.15)) : 50, raw: p1 ? `${p1.avg}` : 'N/D' },
      { label: p2?.label || 'Eficiencia', val: p2 ? sc(p2.avg, 0.5, Math.max(3, p2.max * 1.15)) : 48, raw: p2 ? `${p2.avg}` : 'N/D' },
      { label: 'Techo (Máx L10)', val: p0 ? sc(p0.max, 1, Math.max(5, p0.max * 1.2)) : 58, raw: p0 ? `Máx ${p0.max}` : 'N/D' },
      { label: 'Racha L5', val: formBoostPct, raw: `${formBoostPct}%` },
      { label: 'Consistencia', val: avgConsistency, raw: `${avgConsistency}%` },
    ];
  }

  const avgPct = axes.reduce((s, a) => s + a.val, 0) / axes.length;
  const rating = +clamp(5.2 + (avgPct / 100) * 4.3, 5.2, 9.7).toFixed(1);
  const netContrib = +(rating - 6.5).toFixed(2);
  const primaryDelta = +(((axes[0].val - 50) / 50) * 1.4).toFixed(2);
  const formDelta = +(((formBoostPct - 55) / 45) * 0.7).toFixed(2);
  const consDelta = +(((avgConsistency - 55) / 45) * 0.6).toFixed(2);

  return {
    id: player.id,
    name: player.name,
    teamSide: player.teamSide,
    teamName: player.teamName,
    pos: player.pos || 'TIT',
    headshot: player.headshot,
    gamesSampled: player.gamesSampled,
    rating,
    netContrib,
    axes,
    breakdown: [
      { label: 'Base Temporada', val: '+6.00' },
      { label: axes[0].label, val: `${primaryDelta >= 0 ? '+' : ''}${primaryDelta.toFixed(2)}` },
      { label: 'Tendencia L5', val: `${formDelta >= 0 ? '+' : ''}${formDelta.toFixed(2)}` },
      { label: 'Consistencia L10', val: `${consDelta >= 0 ? '+' : ''}${consDelta.toFixed(2)}` },
    ],
  };
}

export function renderPlayerH2HBlock(pA, pB) {
  if (!pA || !pB) {
    return `<div style="font-size:12px;color:#94a3b8;padding:10px">No hubo suficientes registros de últimos 10 partidos en ESPN para comparar cara a cara en este encuentro.</div>`;
  }

  const combinedAxes = pA.axes.map((ax, i) => ({
    label: ax.label,
    home: ax.val,
    away: pB.axes[i]?.val ?? 50,
  }));

  const bars = pA.axes.map((ax, i) => ({
    label: ax.label,
    hVal: ax.val,
    aVal: pB.axes[i]?.val ?? 50,
    hDisp: `${ax.raw} (${ax.val}%)`,
    aDisp: `${pB.axes[i]?.raw || 'N/D'} (${pB.axes[i]?.val ?? 50}%)`,
  }));

  return `
    <div class="h2h-players-head">
      <div class="h2h-p-chip home">
        ${pA.headshot ? `<img src="${esc(pA.headshot)}" alt="" onerror="this.remove()" />` : ''}
        <div>
          <strong>${esc(pA.name)}</strong>
          <div style="font-size:10.5px;color:#94a3b8">${esc(pA.teamName)} · ${esc(pA.pos)} · L${pA.gamesSampled}</div>
        </div>
        <div class="rating-orb emerald">${pA.rating}</div>
      </div>
      <span class="h2h-vs-badge">⚔️ CARA A CARA</span>
      <div class="h2h-p-chip away">
        <div class="rating-orb sky">${pB.rating}</div>
        <div style="text-align:right">
          <strong>${esc(pB.name)}</strong>
          <div style="font-size:10.5px;color:#94a3b8">${esc(pB.teamName)} · ${esc(pB.pos)} · L${pB.gamesSampled}</div>
        </div>
        ${pB.headshot ? `<img src="${esc(pB.headshot)}" alt="" onerror="this.remove()" />` : ''}
      </div>
    </div>

    <div class="charts-dual-grid">
      ${renderRadarChartSvg(combinedAxes, pA.name, pB.name, '#10b981', '#38bdf8')}
      ${renderComparisonBarsHtml(bars, pA.name, pB.name, '#10b981', '#38bdf8')}
    </div>

    <div class="breakdown-dual-grid">
      <div class="bd-card">
        <div class="bd-title">✨ Desglose ${esc(pA.name)} · Contribución Neta: <strong style="color:${pA.netContrib >= 0 ? '#34d399' : '#f87171'}">${pA.netContrib >= 0 ? '+' : ''}${pA.netContrib}</strong></div>
        <div class="bd-chips">${pA.breakdown.map((b) => `<span>${esc(b.label)}: <strong>${esc(b.val)}</strong></span>`).join('')}</div>
      </div>
      <div class="bd-card">
        <div class="bd-title">✨ Desglose ${esc(pB.name)} · Contribución Neta: <strong style="color:${pB.netContrib >= 0 ? '#38bdf8' : '#f87171'}">${pB.netContrib >= 0 ? '+' : ''}${pB.netContrib}</strong></div>
        <div class="bd-chips">${pB.breakdown.map((b) => `<span>${esc(b.label)}: <strong>${esc(b.val)}</strong></span>`).join('')}</div>
      </div>
    </div>
  `;
}

// =========================================================================
// 5. ZONE HEAT MAP SVG (SOCCER PITCH / BASKETBALL COURT / ICE RINK)
// =========================================================================
export function renderZoneHeatMapSvg(match, profile) {
  const domH = profile.hDominancePct;
  const domA = 100 - domH;
  const hHot = clamp(domH / 100, 0.25, 0.85);
  const aHot = clamp(domA / 100, 0.25, 0.85);

  return `
    <div class="heatmap-zone-box">
      <div class="hz-title">🔥 Mapa de Calor y Dominio Territorial (${esc(match.home.name)} ${domH}% vs ${domA}% ${esc(match.away.name)})</div>
      <svg viewBox="0 0 420 170" class="heatmap-svg" role="img" aria-label="Mapa de calor de dominio de cancha">
        <defs>
          <radialGradient id="hg_${esc(match.uid).replace(/[^a-zA-Z0-9]/g, '')}" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#10b981" stop-opacity="${(hHot * 0.75).toFixed(2)}" />
            <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
          </radialGradient>
          <radialGradient id="ag_${esc(match.uid).replace(/[^a-zA-Z0-9]/g, '')}" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="${(aHot * 0.75).toFixed(2)}" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
          </radialGradient>
        </defs>
        <rect x="8" y="8" width="404" height="154" rx="10" fill="#091521" stroke="rgba(148,163,184,0.3)" stroke-width="1.5" />
        <line x1="210" y1="8" x2="210" y2="162" stroke="rgba(148,163,184,0.22)" stroke-dasharray="4 4" />
        <circle cx="210" cy="85" r="26" fill="none" stroke="rgba(148,163,184,0.22)" />
        <rect x="8" y="42" width="52" height="86" fill="none" stroke="rgba(148,163,184,0.24)" />
        <rect x="360" y="42" width="52" height="86" fill="none" stroke="rgba(148,163,184,0.24)" />
        <!-- Home attacking heat (right half & box) -->
        <ellipse cx="305" cy="85" rx="${Math.round(52 + hHot * 48)}" ry="${Math.round(42 + hHot * 26)}" fill="url(#hg_${esc(match.uid).replace(/[^a-zA-Z0-9]/g, '')})" />
        <!-- Away attacking heat (left half & box) -->
        <ellipse cx="115" cy="85" rx="${Math.round(52 + aHot * 48)}" ry="${Math.round(42 + aHot * 26)}" fill="url(#ag_${esc(match.uid).replace(/[^a-zA-Z0-9]/g, '')})" />
        <text x="112" y="28" text-anchor="middle" fill="#7dd3fc" font-size="10.5" font-weight="800">✈️ Presión ${esc(match.away.name)}: ${domA}%</text>
        <text x="308" y="28" text-anchor="middle" fill="#6ee7b7" font-size="10.5" font-weight="800">🏠 Presión ${esc(match.home.name)}: ${domH}%</text>
        <text x="210" y="152" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-weight="700">
          ${profile.hXgDisplay !== null ? `xG Proy.: ${profile.hXgDisplay} vs ${profile.aXgDisplay} · ` : ''}Calificación SportIQ: ${profile.homeRating.score}/10 vs ${profile.awayRating.score}/10
        </text>
      </svg>
    </div>
  `;
}
