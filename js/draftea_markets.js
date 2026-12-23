// SportIQ 24/7 v18 — Motor Cuantitativo Completo de Mercados Reales de Draftea
// • Cubre EXACTAMENTE los mercados reales que ofrece Draftea por deporte:
//   - Fútbol: Tiempo Completo (ML, 1X2, Doble Op., Spread, Goles +-, BTTS, Goles por equipo, Portería a cero,
//             Par/Impar, Mitad más goles, Anota en ambas mitades), 1ra Mitad, 2da Mitad, Córners y Tarjetas
//   - NBA: Partido Completo, 1er Cuarto (Q1), 1ra Mitad (1H), 2da Mitad (2H) — ML, Spread +-, Puntos +-
//   - NFL: Partido Completo, 1er Cuarto (Q1), 1ra Mitad (1H), 2da Mitad (2H), Field Goals
//   - NHL: Partido Completo + 1er, 2do y 3er Periodo (ML, Spread +-, Goles +-) — solo equipo/partido
//   - NCAAF: Partido Completo + Q1, 1H, 2H (ML, Spread +-, Puntos +-) — solo equipo/partido
//   - NCAAB / NCAAW: Partido Completo + 1H, 2H inc. TE (ML, Spread +-, Puntos +-) — solo equipo/partido
//   - Tenis: SOLO Money Line (ganador directo, tal como Draftea)
// • Incluye: Perfiles de Árbitros, Evaluador de Líneas Ajustables (Spread / Totales) y Simulador "What-If"

import {
  clampProb,
  dixonColesSoccerMatrix as dixonColesMatrix,
  negBinomOverProb,
  normalCDF,
  normalizeSearchText,
  studentTCDF,
} from './math.js';

// =========================================================================
// 1) PERFILES HISTÓRICOS DE ÁRBITROS (Tarjetas / Faltas / Tendencia O/U)
// =========================================================================
const REFEREE_PROFILES = {
  // Premier League
  'anthony taylor': { sport: 'soccer', cardsMult: 1.09, avgCards: 4.4, note: 'Tarjetero medio-alto en partidos físicos (+9% tarjetas).' },
  'michael oliver': { sport: 'soccer', cardsMult: 1.04, avgCards: 4.1, note: 'Control firme en clásicos, tendencia ligera a tarjetas en 2T.' },
  'paul tierney': { sport: 'soccer', cardsMult: 1.08, avgCards: 4.3, note: 'Sanciona bastante contacto en mediocampo (+8% tarjetas).' },
  'simon hooper': { sport: 'soccer', cardsMult: 1.12, avgCards: 4.6, note: 'Perfil alto en amonestaciones (+12% tarjetas).' },
  'chris kavanagh': { sport: 'soccer', cardsMult: 1.06, avgCards: 4.2, note: 'Estricto con reiteración de faltas.' },
  'stuart attwell': { sport: 'soccer', cardsMult: 1.02, avgCards: 4.0, note: 'Promedio de Premier League.' },
  'craig pawson': { sport: 'soccer', cardsMult: 1.05, avgCards: 4.2, note: 'Tendencia ligeramente por encima de media en tarjetas.' },
  'robert jones': { sport: 'soccer', cardsMult: 1.11, avgCards: 4.5, note: 'Pita muchas faltas tácticas (+11% tarjetas).' },
  'jarred gillett': { sport: 'soccer', cardsMult: 0.96, avgCards: 3.8, note: 'Deja fluir más el juego (-4% tarjetas).' },
  // LaLiga
  'jesus gil manzano': { sport: 'soccer', cardsMult: 1.24, avgCards: 5.7, note: 'Uno de los árbitros más tarjeteros de Europa (+24% tarjetas).' },
  'alejandro hernandez hernandez': { sport: 'soccer', cardsMult: 1.22, avgCards: 5.5, note: 'Alta frecuencia de amarillas y penales (+22% tarjetas).' },
  'jose maria sanchez martinez': { sport: 'soccer', cardsMult: 1.18, avgCards: 5.2, note: 'Muy estricto en protestas y cortes (+18% tarjetas).' },
  'jose luis munuera montero': { sport: 'soccer', cardsMult: 1.15, avgCards: 5.0, note: 'Perfil alto en amonestaciones en LaLiga.' },
  'ricardo de burgos bengoe': { sport: 'soccer', cardsMult: 1.08, avgCards: 4.6, note: 'Media-alta de LaLiga.' },
  // Liga MX
  'cesar arturo ramos': { sport: 'soccer', cardsMult: 1.12, avgCards: 5.1, note: 'Árbitro mundialista, severo en clásicos de Liga MX.' },
  'marco antonio ortiz': { sport: 'soccer', cardsMult: 1.22, avgCards: 5.6, note: 'Muy tarjetero en Liga MX (+22% tarjetas).' },
  'adonai escobedo': { sport: 'soccer', cardsMult: 1.14, avgCards: 5.2, note: 'Pita bastantes faltas y amarillas (+14%).' },
  'fernando guerrero': { sport: 'soccer', cardsMult: 1.16, avgCards: 5.3, note: 'Frecuencia alta de amonestaciones y revisiones VAR.' },
  // Champions / UEFA
  'szymon marciniak': { sport: 'soccer', cardsMult: 0.98, avgCards: 4.0, note: 'Deja jugar físico, tarjetas solo en faltas claras.' },
  'clement turpin': { sport: 'soccer', cardsMult: 0.95, avgCards: 3.8, note: 'Ritmo fluido europeo, moderado en amarillas.' },
  'slavko vincic': { sport: 'soccer', cardsMult: 1.04, avgCards: 4.3, note: 'Equilibrado en Europa.' },
  'felix zwayer': { sport: 'soccer', cardsMult: 1.18, avgCards: 5.1, note: 'Tarjetero en duelos cerrados UEFA (+18%).' },
  // NBA
  'scott foster': { sport: 'nba', totalMult: 1.015, foulsNote: 'Más tiros libres que la media (+1.5% ritmo puntos); histórico balanceado en playoffs.' },
  'tony brothers': { sport: 'nba', totalMult: 1.012, foulsNote: 'Pita faltas técnicas y contactos interiores (+1.2% puntos).' },
  'marc davis': { sport: 'nba', totalMult: 0.992, foulsNote: 'Deja jugar físico en pintura (ligera tendencia Under).' },
  'zach zarba': { sport: 'nba', totalMult: 1.008, foulsNote: 'Alto volumen de tiros libres en 4to cuarto.' },
  // NFL
  'shawn hochuli': { sport: 'nfl', totalMult: 1.02, foulsNote: 'Suele marcar más castigos ofensivos/defensivos (extiende series).' },
  'brad allen': { sport: 'nfl', totalMult: 0.99, foulsNote: 'Tendencia moderada en castigos.' },
  'clete blakeman': { sport: 'nfl', totalMult: 0.985, foulsNote: 'Histórico ligero hacia Unders por control de reloj.' },
  'bill vinovich': { sport: 'nfl', totalMult: 1.005, foulsNote: 'Deja jugar más a la secundaria (menos interferencias).' },
};

export function lookupRefereeProfile(refList = [], sport = '') {
  if (!Array.isArray(refList) || !refList.length) return null;
  for (const raw of refList) {
    const norm = normalizeSearchText(raw);
    for (const [key, prof] of Object.entries(REFEREE_PROFILES)) {
      if (norm.includes(key) || key.includes(norm)) {
        return { name: raw, known: true, ...prof };
      }
    }
  }
  return {
    name: refList[0],
    known: false,
    cardsMult: 1.0,
    totalMult: 1.0,
    note: `Árbitro oficial asignado: ${refList[0]} (sin perfil histórico propio en base local).`,
  };
}

// =========================================================================
// 2) UTILIDADES ESTADÍSTICAS
// =========================================================================
const sTOver = (mu, line, sd, df = 7) => +(clampProb(1 - studentTCDF((line - mu) / Math.max(0.5, sd), df), 0.04, 0.96) * 100).toFixed(1);
const sTUnder = (mu, line, sd, df = 7) => +(clampProb(studentTCDF((line - mu) / Math.max(0.5, sd), df), 0.04, 0.96) * 100).toFixed(1);

function poissonOver1Team(lambda, line) {
  const lam = Math.max(0.08, lambda);
  const need = Math.floor(line) + 1;
  let cdf = 0;
  let fact = 1;
  for (let k = 0; k < need; k++) {
    if (k > 1) fact *= k;
    cdf += (Math.exp(-lam) * Math.pow(lam, k)) / fact;
  }
  return +(clampProb(1 - cdf, 0.03, 0.97) * 100).toFixed(1);
}

function makeRow({ key, icon, name, pickLabel, projection, recommendedPick, recTone = 'pick', recSub = '', probPct, dir = 'pick', line = null, bettable = true }) {
  return {
    key,
    icon,
    name,
    pickLabel,
    projection,
    recommendedPick,
    recTone,
    recSub,
    probPct: +Math.max(3, Math.min(97, Number(probPct) || 50)).toFixed(1),
    dir,
    line,
    bettable,
  };
}

function bestDirRow(base, mu, line, unit, sd, isPoisson = false, df = 7) {
  const pOver = isPoisson ? poissonOver1Team(mu, line) : sTOver(mu, line, sd, df);
  const pUnder = +(100 - pOver).toFixed(1);
  const isOver = pOver >= pUnder;
  const probPct = isOver ? pOver : pUnder;
  const sign = isOver ? '+' : '-';
  return makeRow({
    ...base,
    dir: isOver ? 'over' : 'under',
    line,
    pickLabel: `${isOver ? '↑' : '↓'} ${line} ${unit}`,
    recommendedPick: `${sign} ${line} ${unit}`,
    recTone: isOver ? 'over' : 'under',
    recSub: isOver ? 'Poner en MÁS' : 'Poner en MENOS',
    probPct,
  });
}

function buildPeriodBlockRows({ prefix, periodLabel, match, expMarginFav, expTotal, marginSd, totalSd, spreadStep = 0.5, unit = 'Puntos', allowDraw = false }) {
  const { home, away, analysis } = match;
  const favName = analysis.favName;
  const dogName = analysis.dogName;
  const favIsHome = analysis.favSide === 'home';

  // Period ML win prob
  const pFavWin = +(clampProb(1 - studentTCDF((0 - expMarginFav) / Math.max(0.5, marginSd), 7), 0.15, 0.95) * 100).toFixed(1);
  const favLabel = pFavWin >= 50 ? favName : dogName;
  const winProb = Math.max(pFavWin, +(100 - pFavWin).toFixed(1));

  // Period Spread line rounded to .5
  const rawSp = Math.round((expMarginFav / spreadStep)) * spreadStep;
  const spLine = rawSp === 0 ? -0.5 : (Math.abs(rawSp) % 1 === 0 ? (rawSp > 0 ? rawSp - 0.5 : rawSp + 0.5) : rawSp);
  const favSpSigned = -Math.abs(spLine);
  const pFavCover = +(clampProb(1 - studentTCDF((Math.abs(favSpSigned) - expMarginFav) / Math.max(0.5, marginSd), 7), 0.08, 0.92) * 100).toFixed(1);
  const spPickFav = pFavCover >= 50;
  const spPickTeam = spPickFav ? favName : dogName;
  const spPickNum = spPickFav ? favSpSigned : +Math.abs(favSpSigned);
  const spProb = spPickFav ? pFavCover : +(100 - pFavCover).toFixed(1);

  // Period Total line with clear cushion so direction is honest
  const totLine = Math.floor(expTotal) + 0.5;
  const pOv = sTOver(expTotal, totLine, totalSd, 7);
  const pUn = +(100 - pOv).toFixed(1);
  const totOver = pOv >= pUn;

  return [
    makeRow({
      key: `${prefix}_ml`,
      icon: '🏆',
      name: `Ganador ${periodLabel} (ML)`,
      pickLabel: `Gana ${favLabel} (${periodLabel})`,
      projection: `Margen est. ${favName} +${Math.abs(expMarginFav).toFixed(1)} ${unit.toLowerCase()}`,
      recommendedPick: `Gana ${favLabel}`,
      recTone: 'pick',
      recSub: allowDraw ? `ML ${periodLabel}` : `Money Line ${periodLabel}`,
      probPct: winProb,
      dir: 'pick',
    }),
    makeRow({
      key: `${prefix}_spread`,
      icon: '📏',
      name: `Spread ${periodLabel} (+-)`,
      pickLabel: `${spPickTeam} ${spPickNum > 0 ? '+' : ''}${spPickNum}`,
      projection: `Margen proy. ${favIsHome ? home.name : away.name} +${Math.abs(expMarginFav).toFixed(1)}`,
      recommendedPick: `${spPickTeam} ${spPickNum > 0 ? '+' : ''}${spPickNum}`,
      recTone: spPickNum > 0 ? 'over' : 'under',
      recSub: spPickNum > 0 ? 'Hándicap +' : 'Hándicap -',
      probPct: spProb,
      dir: spPickNum > 0 ? 'over' : 'under',
      line: spPickNum,
    }),
    makeRow({
      key: `${prefix}_total`,
      icon: '🎯',
      name: `Total ${unit} ${periodLabel} (+-)`,
      pickLabel: `${totOver ? '↑' : '↓'} ${totLine} ${unit}`,
      projection: `Proy. ${periodLabel}: ~${expTotal.toFixed(1)} ${unit.toLowerCase()}`,
      recommendedPick: `${totOver ? '+' : '-'} ${totLine} ${unit}`,
      recTone: totOver ? 'over' : 'under',
      recSub: totOver ? 'Poner en MÁS' : 'Poner en MENOS',
      probPct: Math.max(pOv, pUn),
      dir: totOver ? 'over' : 'under',
      line: totLine,
    }),
  ];
}

// =========================================================================
// 3) CONSTRUCTOR MAESTRO DE PESTANAS DRAFTEA POR DEPORTE
// =========================================================================
export function buildDrafteaStructuredMarkets(match, { referees = [], whatIfDelta = null } = {}) {
  const { sport, home, away, odds, analysis } = match;
  const refProf = lookupRefereeProfile(referees, sport);
  const probShift = whatIfDelta?.probShiftFav ?? 0;
  const totalShift = whatIfDelta?.totalShift ?? 0;
  const adjFavProb = clampProb(((analysis.probPct || 55) + probShift) / 100, 0.12, 0.96);
  const adjFavPct = +(adjFavProb * 100).toFixed(1);

  // -----------------------------------------------------------------------
  // 1) TENIS — En Draftea SOLO Money Line (sin +- ni sí/no)
  // -----------------------------------------------------------------------
  if (sport === 'tennis') {
    const tm = analysis.tennisMarkov;
    return {
      sport,
      hasPlayerPropsInDraftea: false,
      playerPropsNote: 'En Draftea Tenis solo está disponible Money Line (elegir qué jugador gana el partido, sin +- ni Sí/No).',
      adjustableTypes: [],
      refProf: null,
      tabs: [
        {
          id: 'full',
          label: '🎾 Money Line (Draftea)',
          rows: [
            makeRow({
              key: 'winner',
              icon: '🏆',
              name: 'Ganador del Partido (Money Line)',
              pickLabel: `Gana ${analysis.favName}`,
              projection: tm
                ? `Markov: 2-0 (${tm.fav20Pct}%) · 3 sets (${tm.threeSetsPct}%) · ~${tm.expectedGames} juegos`
                : `Est. ${adjFavPct}%`,
              recommendedPick: `Gana ${analysis.favName}`,
              recTone: 'pick',
              recSub: 'Money Line directo',
              probPct: adjFavPct,
              dir: 'pick',
            }),
          ],
        },
      ],
    };
  }

  // -----------------------------------------------------------------------
  // 2) FÚTBOL (SOCCER) — Tiempo Completo + 1ra Mitad + 2da Mitad + Córners/Tarjetas
  // -----------------------------------------------------------------------
  if (sport === 'soccer') {
    const p = analysis.poisson || dixonColesMatrix(1.4, 1.1);
    const scaleTot = Math.max(0.65, 1 + totalShift / Math.max(1.5, p.expectedTotal));
    const shiftH = analysis.favSide === 'home' ? probShift * 0.012 : -probShift * 0.012;
    const lh = Math.max(0.25, +(p.lambdaHome * scaleTot * (1 + shiftH)).toFixed(2));
    const la = Math.max(0.25, +(p.lambdaAway * scaleTot * (1 - shiftH)).toFixed(2));
    const mat = dixonColesMatrix(lh, la);
    const expTot = +(lh + la).toFixed(2);

    // 1st Half (44% of goals) & 2nd Half (56% of goals) exact Dixon-Coles
    const m1H = dixonColesMatrix(+(lh * 0.44).toFixed(2), +(la * 0.44).toFixed(2));
    const m2H = dixonColesMatrix(+(lh * 0.56).toFixed(2), +(la * 0.56).toFixed(2));

    // Exact derived soccer markets!
    const csHomePct = +(Math.exp(-la) * 100).toFixed(1);
    const csAwayPct = +(Math.exp(-lh) * 100).toFixed(1);
    const evenGoalsPct = +(((1 + Math.exp(-2 * expTot)) / 2) * 100).toFixed(1);
    const oddGoalsPct = +(100 - evenGoalsPct).toFixed(1);

    // Half with most goals (exact independent Poisson comparison for 1H vs 2H)
    const lam1 = lh * 0.44 + la * 0.44;
    const lam2 = lh * 0.56 + la * 0.56;
    let p2More = 0, p1More = 0, pTieH = 0;
    const poisArr = (l) => {
      const a = [];
      let f = 1;
      for (let k = 0; k <= 8; k++) { if (k > 1) f *= k; a.push((Math.exp(-l) * Math.pow(l, k)) / f); }
      return a;
    };
    const pa1 = poisArr(lam1);
    const pa2 = poisArr(lam2);
    for (let g1 = 0; g1 <= 8; g1++) {
      for (let g2 = 0; g2 <= 8; g2++) {
        const pr = pa1[g1] * pa2[g2];
        if (g2 > g1) p2More += pr;
        else if (g1 > g2) p1More += pr;
        else pTieH += pr;
      }
    }
    const p2MorePct = +(p2More * 100).toFixed(1);
    const p1MorePct = +(p1More * 100).toFixed(1);
    const pTieHPct = +(pTieH * 100).toFixed(1);

    // Team scores in BOTH halves: (1 - e^-λ1) * (1 - e^-λ2)
    const homeBothH = +((1 - Math.exp(-lh * 0.44)) * (1 - Math.exp(-lh * 0.56)) * 100).toFixed(1);
    const awayBothH = +((1 - Math.exp(-la * 0.44)) * (1 - Math.exp(-la * 0.56)) * 100).toFixed(1);

    // Double chance & Spread
    const favIsHome = analysis.favSide === 'home';
    const dcProb = favIsHome ? mat.doubleChance1XPct : mat.doubleChanceX2Pct;
    const dcCode = favIsHome ? '1X' : 'X2';
    const spLine = adjFavPct >= 72 ? -1.5 : -0.5;
    const favMargin = favIsHome ? lh - la : la - lh;
    const pCoverSp = spLine === -0.5 ? adjFavPct : +(clampProb(1 - studentTCDF((1.5 - favMargin) / 1.35, 7), 0.12, 0.88) * 100).toFixed(1);
    const spPickFav = pCoverSp >= 50;

    // Team Goals lines
    const hLine = lh >= 1.65 ? 1.5 : 0.5;
    const aLine = la >= 1.65 ? 1.5 : 0.5;

    // Existing Corners/Cards rows from statMarkets (adjusted by Referee!)
    const baseMarkets = analysis.statMarkets || [];
    const cornRow = baseMarkets.find((x) => x.key === 'corners');
    const cardRow = baseMarkets.find((x) => x.key === 'cards');
    const shotsRow = baseMarkets.find((x) => x.key === 'shots');
    const sotRow = baseMarkets.find((x) => x.key === 'sot');
    const passRow = baseMarkets.find((x) => x.key === 'passes');

    let adjCardRow = cardRow;
    if (cardRow && refProf?.known && refProf.cardsMult && refProf.cardsMult !== 1.0) {
      const mExp = String(cardRow.projection || '').match(/~\s*(\d+(?:\.\d+)?)/);
      const baseC = mExp ? parseFloat(mExp[1]) : 4.2;
      const newC = +(baseC * refProf.cardsMult).toFixed(1);
      const newP = negBinomOverProb(newC, cardRow.line || 2.5, 0.095);
      adjCardRow = {
        ...cardRow,
        projection: `Est. ~${newC} tarj (⚖️ ${refProf.name})`,
        probPct: newP,
      };
    }

    const evenHomePct = +(((1 + Math.exp(-2 * lh)) / 2) * 100).toFixed(1);
    const oddHomePct = +(100 - evenHomePct).toFixed(1);
    const evenAwayPct = +(((1 + Math.exp(-2 * la)) / 2) * 100).toFixed(1);
    const oddAwayPct = +(100 - evenAwayPct).toFixed(1);

    const halfMostTeam = (lamTeam) => {
      const p1 = poisArr(lamTeam * 0.44);
      const p2 = poisArr(lamTeam * 0.56);
      let m2 = 0, m1 = 0, eq = 0;
      for (let a = 0; a <= 8; a++) {
        for (let b = 0; b <= 8; b++) {
          const pr = p1[a] * p2[b];
          if (b > a) m2 += pr;
          else if (a > b) m1 += pr;
          else eq += pr;
        }
      }
      return { p2: +(m2 * 100).toFixed(1), p1: +(m1 * 100).toFixed(1), eq: +(eq * 100).toFixed(1) };
    };
    const hmHome = halfMostTeam(lh);
    const hmAway = halfMostTeam(la);

    const bestHalfTeam = (hm, teamName) => {
      if (hm.p2 >= hm.p1 && hm.p2 >= hm.eq) return { lbl: `2da Mitad (${teamName})`, p: hm.p2, tone: 'over' };
      if (hm.eq >= hm.p1 && hm.eq >= hm.p2) return { lbl: `Igual (${teamName})`, p: hm.eq, tone: 'pick' };
      return { lbl: `1ra Mitad (${teamName})`, p: hm.p1, tone: 'pick' };
    };
    const bhmH = bestHalfTeam(hmHome, home.name);
    const bhmA = bestHalfTeam(hmAway, away.name);

    const fullRows = [
      makeRow({
        key: 'winner',
        icon: '🏆',
        name: 'Tiempo Completo (Money Line 90\')',
        pickLabel: `Gana ${analysis.favName}`,
        projection: `Loc ${mat.homeWinPct}% · Emp ${mat.drawPct}% · Vis ${mat.awayWinPct}%`,
        recommendedPick: `Gana ${analysis.favName}`,
        recTone: 'pick',
        recSub: 'PA / 90 minutos',
        probPct: adjFavPct,
      }),
      makeRow({
        key: 'double_chance',
        icon: '🛡️',
        name: 'Doble Oportunidad',
        pickLabel: `${dcCode} (${analysis.favName} o Empate)`,
        projection: `Protege empate (${mat.drawPct}%)`,
        recommendedPick: `${dcCode} ${analysis.favName} / Empate`,
        recTone: 'pick',
        recSub: 'Cubre empate',
        probPct: dcProb,
      }),
      makeRow({
        key: 'soc_spread',
        icon: '📏',
        name: 'Spread / Hándicap (+-)',
        pickLabel: spPickFav ? `${analysis.favName} ${spLine}` : `${analysis.dogName} +${Math.abs(spLine)}`,
        projection: `xG ${home.name} ${lh} vs ${la} ${away.name}`,
        recommendedPick: spPickFav ? `${analysis.favName} ${spLine}` : `${analysis.dogName} +${Math.abs(spLine)}`,
        recTone: spPickFav ? 'under' : 'over',
        recSub: spPickFav ? 'Hándicap -' : 'Hándicap +',
        probPct: spPickFav ? pCoverSp : +(100 - pCoverSp).toFixed(1),
        dir: spPickFav ? 'under' : 'over',
        line: spPickFav ? spLine : Math.abs(spLine),
      }),
      bestDirRow(
        { key: 'goals', icon: '⚽', name: 'Goles Totales (+-)', projection: `Dixon-Coles ~${expTot} goles (Top ${mat.topScores[0].score})` },
        expTot,
        expTot >= 2.75 ? 2.5 : expTot <= 2.0 ? 2.5 : 1.5,
        'Goles',
        1.5,
        true
      ),
      makeRow({
        key: 'btts',
        icon: '🤝',
        name: 'Ambos Anotan (BTTS)',
        pickLabel: mat.bttsPct >= 50 ? 'Ambos Anotan — Sí' : 'Ambos Anotan — No',
        projection: `Sí ${mat.bttsPct}% / No ${(100 - mat.bttsPct).toFixed(1)}% · 0-0: ${mat.zeroZeroPct}%`,
        recommendedPick: mat.bttsPct >= 50 ? '+ Ambos Anotan (SÍ)' : '- Ambos Anotan (NO)',
        recTone: mat.bttsPct >= 50 ? 'over' : 'under',
        recSub: mat.bttsPct >= 50 ? 'Los 2 anotan' : 'Al menos 1 en 0',
        probPct: Math.max(mat.bttsPct, +(100 - mat.bttsPct).toFixed(1)),
        dir: mat.bttsPct >= 50 ? 'yes' : 'no',
      }),
      bestDirRow(
        { key: 'team_goals_h', icon: '🏠', name: `Total Goles ${home.name} (+-)`, projection: `xG ${home.name}: ~${lh} goles` },
        lh,
        hLine,
        'Goles',
        1,
        true
      ),
      bestDirRow(
        { key: 'team_goals_a', icon: '✈️', name: `Total Goles ${away.name} (+-)`, projection: `xG ${away.name}: ~${la} goles` },
        la,
        aLine,
        'Goles',
        1,
        true
      ),
      makeRow({
        key: 'cs_home',
        icon: '🧤',
        name: `Portería a Cero — ${home.name}`,
        pickLabel: csHomePct >= 50 ? `${home.name} Portería a Cero — SÍ` : `${home.name} Portería a Cero — NO`,
        projection: `Sí ${csHomePct}% / No ${(100 - csHomePct).toFixed(1)}%`,
        recommendedPick: csHomePct >= 50 ? `+ Portería Cero ${home.name} (SÍ)` : `- Portería Cero ${home.name} (NO)`,
        recTone: csHomePct >= 50 ? 'over' : 'under',
        recSub: csHomePct >= 50 ? 'No recibe gol' : 'Sí recibe gol',
        probPct: Math.max(csHomePct, +(100 - csHomePct).toFixed(1)),
      }),
      makeRow({
        key: 'cs_away',
        icon: '🧤',
        name: `Portería a Cero — ${away.name}`,
        pickLabel: csAwayPct >= 50 ? `${away.name} Portería a Cero — SÍ` : `${away.name} Portería a Cero — NO`,
        projection: `Sí ${csAwayPct}% / No ${(100 - csAwayPct).toFixed(1)}%`,
        recommendedPick: csAwayPct >= 50 ? `+ Portería Cero ${away.name} (SÍ)` : `- Portería Cero ${away.name} (NO)`,
        recTone: csAwayPct >= 50 ? 'over' : 'under',
        recSub: csAwayPct >= 50 ? 'No recibe gol' : 'Sí recibe gol',
        probPct: Math.max(csAwayPct, +(100 - csAwayPct).toFixed(1)),
      }),
      makeRow({
        key: 'odd_even',
        icon: '⚖️',
        name: 'Goles Par / Impar',
        pickLabel: evenGoalsPct >= oddGoalsPct ? 'Goles Totales: PAR' : 'Goles Totales: IMPAR',
        projection: `Par ${evenGoalsPct}% vs Impar ${oddGoalsPct}% (Poisson exacto)`,
        recommendedPick: evenGoalsPct >= oddGoalsPct ? 'PAR' : 'IMPAR',
        recTone: 'pick',
        recSub: 'Total 90 min',
        probPct: Math.max(evenGoalsPct, oddGoalsPct),
      }),
      makeRow({
        key: 'most_goals_half',
        icon: '⏱️',
        name: 'Mitad con Más Goles',
        pickLabel: p2MorePct >= p1MorePct ? '2da Mitad con Más Goles' : '1ra Mitad con Más Goles',
        projection: `2T ${p2MorePct}% · 1T ${p1MorePct}% · Igual ${pTieHPct}%`,
        recommendedPick: '2da Mitad (+ goles)',
        recTone: 'over',
        recSub: 'Histórico 56% goles en 2T',
        probPct: p2MorePct,
      }),
      makeRow({
        key: 'both_halves_fav',
        icon: '🔥',
        name: `${analysis.favName} Anota en Ambas Mitades`,
        pickLabel: (favIsHome ? homeBothH : awayBothH) >= 50 ? `${analysis.favName} Anota en 1T y 2T — SÍ` : `${analysis.favName} Anota en 1T y 2T — NO`,
        projection: `${home.name}: ${homeBothH}% · ${away.name}: ${awayBothH}%`,
        recommendedPick: (favIsHome ? homeBothH : awayBothH) >= 50 ? `+ ${analysis.favName} Ambas Mitades (SÍ)` : `- ${analysis.favName} Ambas Mitades (NO)`,
        recTone: (favIsHome ? homeBothH : awayBothH) >= 50 ? 'over' : 'under',
        recSub: '1ra y 2da Mitad',
        probPct: Math.max(favIsHome ? homeBothH : awayBothH, +(100 - (favIsHome ? homeBothH : awayBothH)).toFixed(1)),
      }),
      makeRow({
        key: 'most_goals_half_h',
        icon: '⏱️',
        name: `Mitad con Más Goles — ${home.name}`,
        pickLabel: bhmH.lbl,
        projection: `2T ${hmHome.p2}% · 1T ${hmHome.p1}% · Igual ${hmHome.eq}%`,
        recommendedPick: bhmH.lbl,
        recTone: bhmH.tone,
        recSub: 'Solo goles del local',
        probPct: bhmH.p,
      }),
      makeRow({
        key: 'most_goals_half_a',
        icon: '⏱️',
        name: `Mitad con Más Goles — ${away.name}`,
        pickLabel: bhmA.lbl,
        projection: `2T ${hmAway.p2}% · 1T ${hmAway.p1}% · Igual ${hmAway.eq}%`,
        recommendedPick: bhmA.lbl,
        recTone: bhmA.tone,
        recSub: 'Solo goles visita',
        probPct: bhmA.p,
      }),
      makeRow({
        key: 'odd_even_home',
        icon: '⚖️',
        name: `Goles Par/Impar — ${home.name}`,
        pickLabel: evenHomePct >= oddHomePct ? `${home.name}: PAR` : `${home.name}: IMPAR`,
        projection: `Par ${evenHomePct}% vs Impar ${oddHomePct}%`,
        recommendedPick: evenHomePct >= oddHomePct ? `${home.name} PAR` : `${home.name} IMPAR`,
        recTone: 'pick',
        recSub: '90 min',
        probPct: Math.max(evenHomePct, oddHomePct),
      }),
      makeRow({
        key: 'odd_even_away',
        icon: '⚖️',
        name: `Goles Par/Impar — ${away.name}`,
        pickLabel: evenAwayPct >= oddAwayPct ? `${away.name}: PAR` : `${away.name}: IMPAR`,
        projection: `Par ${evenAwayPct}% vs Impar ${oddAwayPct}%`,
        recommendedPick: evenAwayPct >= oddAwayPct ? `${away.name} PAR` : `${away.name} IMPAR`,
        recTone: 'pick',
        recSub: '90 min',
        probPct: Math.max(evenAwayPct, oddAwayPct),
      }),
    ];

    const h1Fav = m1H.homeWinPct >= m1H.awayWinPct && m1H.homeWinPct >= m1H.drawPct
      ? { lbl: `Gana ${home.name} (1T)`, p: m1H.homeWinPct }
      : m1H.awayWinPct >= m1H.homeWinPct && m1H.awayWinPct >= m1H.drawPct
      ? { lbl: `Gana ${away.name} (1T)`, p: m1H.awayWinPct }
      : { lbl: 'Empate 1ra Mitad', p: m1H.drawPct };

    const dc1HProb = favIsHome ? m1H.doubleChance1XPct : m1H.doubleChanceX2Pct;
    const dc2HProb = favIsHome ? m2H.doubleChance1XPct : m2H.doubleChanceX2Pct;
    const cornExpMatch = Number(String(cornRow?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/)?.[1]) || 9.4;
    const cardExpMatch = Number(String(adjCardRow?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/)?.[1]) || 4.1;
    const shotsExpMatch = Number(String(shotsRow?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/)?.[1]) || 24.0;
    const sotExpMatch = Number(String(sotRow?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/)?.[1]) || 8.6;
    const homeShare = Math.max(0.32, Math.min(0.68, lh / Math.max(0.5, lh + la)));
    const awayShare = 1 - homeShare;

    const h1Rows = [
      makeRow({
        key: '1h_ml',
        icon: '1️⃣',
        name: 'Ganador 1ra Mitad (45\')',
        pickLabel: h1Fav.lbl,
        projection: `Loc ${m1H.homeWinPct}% · Emp ${m1H.drawPct}% · Vis ${m1H.awayWinPct}%`,
        recommendedPick: h1Fav.lbl,
        recTone: 'pick',
        recSub: 'Resultado al 45\'',
        probPct: h1Fav.p,
      }),
      makeRow({
        key: '1h_dc',
        icon: '🛡️',
        name: 'Doble Oportunidad (1ra Mitad)',
        pickLabel: `${dcCode} ${analysis.favName} / Empate (1T)`,
        projection: `Cubre empate al descanso (${m1H.drawPct}%)`,
        recommendedPick: `${dcCode} 1ra Mitad`,
        recTone: 'pick',
        recSub: 'Solo 1T',
        probPct: dc1HProb,
      }),
      bestDirRow(
        { key: '1h_goals', icon: '⚽', name: 'Goles 1ra Mitad (+-)', projection: `Proy. 1ra Mitad: ~${m1H.expectedTotal} goles` },
        m1H.expectedTotal,
        m1H.expectedTotal >= 1.15 ? 0.5 : 1.5,
        'Goles 1T',
        0.9,
        true
      ),
      makeRow({
        key: '1h_btts',
        icon: '🤝',
        name: 'Ambos Anotan (1ra Mitad)',
        pickLabel: m1H.bttsPct >= 50 ? 'Ambos Anotan 1T — SÍ' : 'Ambos Anotan 1T — NO',
        projection: `Sí ${m1H.bttsPct}% / No ${(100 - m1H.bttsPct).toFixed(1)}%`,
        recommendedPick: m1H.bttsPct >= 50 ? '+ Ambos Anotan 1T (SÍ)' : '- Ambos Anotan 1T (NO)',
        recTone: m1H.bttsPct >= 50 ? 'over' : 'under',
        recSub: 'Solo 1ra Mitad',
        probPct: Math.max(m1H.bttsPct, +(100 - m1H.bttsPct).toFixed(1)),
      }),
      bestDirRow(
        { key: '1h_corners', icon: '🚩', name: 'Tiros de Esquina 1ra Mitad (+-)', projection: `Est. 1T: ~${(cornExpMatch * 0.47).toFixed(1)} córners` },
        cornExpMatch * 0.47,
        4.5,
        'Córners 1T',
        1.6,
        true
      ),
      bestDirRow(
        { key: '1h_cards', icon: '🟨', name: 'Tarjetas Totales 1ra Mitad (+-)', projection: `Est. 1T: ~${(cardExpMatch * 0.40).toFixed(1)} tarjetas` },
        cardExpMatch * 0.40,
        1.5,
        'Tarjetas 1T',
        1.1,
        true
      ),
      makeRow({
        key: '1h_score',
        icon: '🥅',
        name: 'Quién Anota en 1ra Mitad',
        pickLabel: `${analysis.favName} anota en 1T (${poissonOver1Team((favIsHome ? lh : la) * 0.44, 0.5)}%)`,
        projection: `${home.name} ${poissonOver1Team(lh * 0.44, 0.5)}% · ${away.name} ${poissonOver1Team(la * 0.44, 0.5)}%`,
        recommendedPick: poissonOver1Team((favIsHome ? lh : la) * 0.44, 0.5) >= 50 ? `+ 0.5 Goles ${analysis.favName} (1T)` : `- 0.5 Goles ${analysis.favName} (1T)`,
        recTone: poissonOver1Team((favIsHome ? lh : la) * 0.44, 0.5) >= 50 ? 'over' : 'under',
        recSub: 'Solo 1ra Mitad',
        probPct: Math.max(poissonOver1Team((favIsHome ? lh : la) * 0.44, 0.5), +(100 - poissonOver1Team((favIsHome ? lh : la) * 0.44, 0.5)).toFixed(1)),
      }),
    ];

    const h2Fav = m2H.homeWinPct >= m2H.awayWinPct && m2H.homeWinPct >= m2H.drawPct
      ? { lbl: `Gana ${home.name} (2T)`, p: m2H.homeWinPct }
      : m2H.awayWinPct >= m2H.homeWinPct && m2H.awayWinPct >= m2H.drawPct
      ? { lbl: `Gana ${away.name} (2T)`, p: m2H.awayWinPct }
      : { lbl: 'Empate 2da Mitad', p: m2H.drawPct };

    const h2Rows = [
      makeRow({
        key: '2h_ml',
        icon: '2️⃣',
        name: 'Ganador 2da Mitad (45\'–90\')',
        pickLabel: h2Fav.lbl,
        projection: `Loc ${m2H.homeWinPct}% · Emp ${m2H.drawPct}% · Vis ${m2H.awayWinPct}%`,
        recommendedPick: h2Fav.lbl,
        recTone: 'pick',
        recSub: 'Solo 2da Mitad',
        probPct: h2Fav.p,
      }),
      makeRow({
        key: '2h_dc',
        icon: '🛡️',
        name: 'Doble Oportunidad (2da Mitad)',
        pickLabel: `${dcCode} ${analysis.favName} / Empate (2T)`,
        projection: `Cubre empate en 2T (${m2H.drawPct}%)`,
        recommendedPick: `${dcCode} 2da Mitad`,
        recTone: 'pick',
        recSub: 'Solo 2T',
        probPct: dc2HProb,
      }),
      bestDirRow(
        { key: '2h_goals', icon: '⚽', name: 'Goles 2da Mitad (+-)', projection: `Proy. 2da Mitad: ~${m2H.expectedTotal} goles` },
        m2H.expectedTotal,
        m2H.expectedTotal >= 1.3 ? 0.5 : 1.5,
        'Goles 2T',
        1.0,
        true
      ),
      makeRow({
        key: '2h_btts',
        icon: '🤝',
        name: 'Ambos Anotan (2da Mitad)',
        pickLabel: m2H.bttsPct >= 50 ? 'Ambos Anotan 2T — SÍ' : 'Ambos Anotan 2T — NO',
        projection: `Sí ${m2H.bttsPct}% / No ${(100 - m2H.bttsPct).toFixed(1)}%`,
        recommendedPick: m2H.bttsPct >= 50 ? '+ Ambos Anotan 2T (SÍ)' : '- Ambos Anotan 2T (NO)',
        recTone: m2H.bttsPct >= 50 ? 'over' : 'under',
        recSub: 'Solo 2da Mitad',
        probPct: Math.max(m2H.bttsPct, +(100 - m2H.bttsPct).toFixed(1)),
      }),
      makeRow({
        key: '2h_score',
        icon: '🥅',
        name: 'Quién Anota en 2da Mitad',
        pickLabel: `${analysis.favName} anota en 2T (${poissonOver1Team((favIsHome ? lh : la) * 0.56, 0.5)}%)`,
        projection: `${home.name} ${poissonOver1Team(lh * 0.56, 0.5)}% · ${away.name} ${poissonOver1Team(la * 0.56, 0.5)}%`,
        recommendedPick: poissonOver1Team((favIsHome ? lh : la) * 0.56, 0.5) >= 50 ? `+ 0.5 Goles ${analysis.favName} (2T)` : `- 0.5 Goles ${analysis.favName} (2T)`,
        recTone: poissonOver1Team((favIsHome ? lh : la) * 0.56, 0.5) >= 50 ? 'over' : 'under',
        recSub: 'Solo 2da Mitad',
        probPct: Math.max(poissonOver1Team((favIsHome ? lh : la) * 0.56, 0.5), +(100 - poissonOver1Team((favIsHome ? lh : la) * 0.56, 0.5)).toFixed(1)),
      }),
    ];

    const hCorn = +(cornExpMatch * homeShare).toFixed(1);
    const aCorn = +(cornExpMatch * awayShare).toFixed(1);
    const hShots = +(shotsExpMatch * homeShare).toFixed(1);
    const aShots = +(shotsExpMatch * awayShare).toFixed(1);
    const hSot = +(sotExpMatch * homeShare).toFixed(1);
    const aSot = +(sotExpMatch * awayShare).toFixed(1);

    const extraRows = [
      cornRow,
      bestDirRow({ key: 'corn_home', icon: '🚩', name: `Tiros de Esquina — ${home.name} (+-)`, projection: `Est. ${home.name}: ~${hCorn} córners` }, hCorn, Math.max(2.5, Math.floor(hCorn) - 0.5), 'Córners', 1.8, true),
      bestDirRow({ key: 'corn_away', icon: '🚩', name: `Tiros de Esquina — ${away.name} (+-)`, projection: `Est. ${away.name}: ~${aCorn} córners` }, aCorn, Math.max(2.5, Math.floor(aCorn) - 0.5), 'Córners', 1.8, true),
      adjCardRow,
      shotsRow,
      bestDirRow({ key: 'shots_home', icon: '🎯', name: `Total Tiros — ${home.name}`, projection: `Est. ${home.name}: ~${hShots} tiros` }, hShots, Math.max(7.5, Math.floor(hShots) - 0.5), 'Tiros', 3.4, false),
      bestDirRow({ key: 'shots_away', icon: '🎯', name: `Total Tiros — ${away.name}`, projection: `Est. ${away.name}: ~${aShots} tiros` }, aShots, Math.max(6.5, Math.floor(aShots) - 0.5), 'Tiros', 3.4, false),
      sotRow,
      bestDirRow({ key: 'sot_home', icon: '🥅', name: `Tiros al Arco — ${home.name}`, projection: `Est. ${home.name}: ~${hSot} al arco` }, hSot, Math.max(2.5, Math.floor(hSot) - 0.5), 'Al arco', 1.8, true),
      bestDirRow({ key: 'sot_away', icon: '🥅', name: `Tiros al Arco — ${away.name}`, projection: `Est. ${away.name}: ~${aSot} al arco` }, aSot, Math.max(1.5, Math.floor(aSot) - 0.5), 'Al arco', 1.8, true),
      passRow,
    ].filter(Boolean);

    return {
      sport,
      hasPlayerPropsInDraftea: true,
      playerPropsNote: 'Anotadores (SÍ/NO), Tiros / Tiros al Arco (1.0+, 2.0+ solo hacia arriba) y Atajadas de Portero (+-).',
      adjustableTypes: [
        { key: 'goals', label: '⚽ Goles Totales', defaultLine: 2.5, step: 0.5, unit: 'Goles' },
        { key: 'corners', label: '🚩 Córners', defaultLine: cornRow?.line || 8.5, step: 0.5, unit: 'Córners' },
        { key: 'cards', label: '🟨 Tarjetas', defaultLine: adjCardRow?.line || 3.5, step: 0.5, unit: 'Tarjetas' },
      ],
      refProf,
      tabs: [
        { id: 'full', label: '⏱️ Tiempo Completo (90\')', rows: fullRows },
        { id: 'h1', label: '1️⃣ 1ra Mitad', rows: h1Rows },
        { id: 'h2', label: '2️⃣ 2da Mitad', rows: h2Rows },
        { id: 'extra', label: '🚩 Córners y Tarjetas', rows: extraRows },
      ],
    };
  }

  // -----------------------------------------------------------------------
  // 3) NHL (HOCKEY) — Partido Completo + 1er, 2do y 3er Periodo (SOLO EQUIPO)
  //    Incluye 1x2 reglamentario, Ambos Anotan, Total por Equipo y ¿Tiempo Extra?
  // -----------------------------------------------------------------------
  if (sport === 'nhl') {
    const baseTot = (analysis.smartTotal?.projected ?? odds.overUnder ?? 6.0) + totalShift;
    const marginSd = 1.9;
    const z = Math.log(adjFavProb / (1 - adjFavProb)) / 1.702;
    const expMargin = Math.max(0.15, z * marginSd);
    const favIsHome = analysis.favSide === 'home';
    const lh = Math.max(1.2, +((baseTot + (favIsHome ? expMargin * 0.65 : -expMargin * 0.65)) / 2).toFixed(2));
    const la = Math.max(1.2, +(baseTot - lh).toFixed(2));
    const nhlMat = dixonColesMatrix(lh, la);
    const otYesPct = +(clampProb(nhlMat.drawPct / 100, 0.14, 0.34) * 100).toFixed(1);
    const otNoPct = +(100 - otYesPct).toFixed(1);

    const addNhlExtras = (rows, prefix, frac, label) => {
      const lhp = +(lh * frac).toFixed(2);
      const lap = +(la * frac).toFixed(2);
      const bttsP = +((1 - Math.exp(-lhp)) * (1 - Math.exp(-lap)) * 100).toFixed(1);
      const hLine = lhp >= 1.55 ? 1.5 : 0.5;
      const aLine = lap >= 1.55 ? 1.5 : 0.5;
      return [
        ...rows,
        makeRow({
          key: `${prefix}_btts`,
          icon: '🤝',
          name: `Ambos Anotan (${label})`,
          pickLabel: bttsP >= 50 ? `Ambos Anotan ${label} — SÍ` : `Ambos Anotan ${label} — NO`,
          projection: `Sí ${bttsP}% / No ${(100 - bttsP).toFixed(1)}%`,
          recommendedPick: bttsP >= 50 ? `+ Ambos Anotan (SÍ)` : `- Ambos Anotan (NO)`,
          recTone: bttsP >= 50 ? 'over' : 'under',
          recSub: label,
          probPct: Math.max(bttsP, +(100 - bttsP).toFixed(1)),
        }),
        bestDirRow({ key: `${prefix}_gh`, icon: '🏠', name: `Total Goles ${home.name} (${label})`, projection: `Est. ${home.name}: ~${lhp} goles` }, lhp, hLine, 'Goles', 1.1, true),
        bestDirRow({ key: `${prefix}_ga`, icon: '✈️', name: `Total Goles ${away.name} (${label})`, projection: `Est. ${away.name}: ~${lap} goles` }, lap, aLine, 'Goles', 1.1, true),
      ];
    };

    const fullRows = [
      ...buildPeriodBlockRows({
        prefix: 'full',
        periodLabel: 'Partido Completo',
        match,
        expMarginFav: expMargin,
        expTotal: baseTot,
        marginSd,
        totalSd: 2.1,
        spreadStep: 1.0,
        unit: 'Goles',
      }),
      makeRow({
        key: 'nhl_1x2_reg',
        icon: '⏱️',
        name: '1x2 Reglamentario (60\' sin TE)',
        pickLabel: `Gana ${analysis.favName} en 60'`,
        projection: `Loc ${nhlMat.homeWinPct}% · Emp ${nhlMat.drawPct}% · Vis ${nhlMat.awayWinPct}%`,
        recommendedPick: `Gana ${analysis.favName} (60')`,
        recTone: 'pick',
        recSub: 'No incluye TE/penales',
        probPct: Math.max(nhlMat.homeWinPct, nhlMat.awayWinPct),
      }),
      makeRow({
        key: 'nhl_btts',
        icon: '🤝',
        name: 'Ambos Anotan (60\' Reglamentario)',
        pickLabel: nhlMat.bttsPct >= 50 ? 'Ambos Anotan — SÍ' : 'Ambos Anotan — NO',
        projection: `Sí ${nhlMat.bttsPct}% / No ${(100 - nhlMat.bttsPct).toFixed(1)}%`,
        recommendedPick: nhlMat.bttsPct >= 50 ? '+ Ambos Anotan (SÍ)' : '- Ambos Anotan (NO)',
        recTone: nhlMat.bttsPct >= 50 ? 'over' : 'under',
        recSub: 'Sin TE ni penales',
        probPct: Math.max(nhlMat.bttsPct, +(100 - nhlMat.bttsPct).toFixed(1)),
      }),
      bestDirRow({ key: 'nhl_gh', icon: '🏠', name: `Total Goles ${home.name} (+-)`, projection: `Est. ${home.name}: ~${lh} goles` }, lh, lh >= 3.2 ? 3.5 : 2.5, 'Goles', 1.5, true),
      bestDirRow({ key: 'nhl_ga', icon: '✈️', name: `Total Goles ${away.name} (+-)`, projection: `Est. ${away.name}: ~${la} goles` }, la, la >= 3.2 ? 3.5 : 2.5, 'Goles', 1.5, true),
      makeRow({
        key: 'nhl_ot',
        icon: '⚡',
        name: '¿Habrá Tiempo Extra (OT)?',
        pickLabel: 'Tiempo Extra — NO',
        projection: `No ${otNoPct}% · Sí ${otYesPct}%`,
        recommendedPick: '- Tiempo Extra (NO)',
        recTone: 'under',
        recSub: 'Se define en 60 min',
        probPct: otNoPct,
      }),
    ];

    const p1Rows = addNhlExtras(buildPeriodBlockRows({
      prefix: 'p1', periodLabel: '1er Periodo', match, expMarginFav: expMargin * 0.31, expTotal: baseTot * 0.31, marginSd: marginSd / Math.sqrt(3), totalSd: 1.25, spreadStep: 0.5, unit: 'Goles', allowDraw: true,
    }), 'p1', 0.31, '1er P');
    const p2Rows = addNhlExtras(buildPeriodBlockRows({
      prefix: 'p2', periodLabel: '2do Periodo', match, expMarginFav: expMargin * 0.34, expTotal: baseTot * 0.34, marginSd: marginSd / Math.sqrt(3), totalSd: 1.3, spreadStep: 0.5, unit: 'Goles', allowDraw: true,
    }), 'p2', 0.34, '2do P');
    const p3Rows = addNhlExtras(buildPeriodBlockRows({
      prefix: 'p3', periodLabel: '3er Periodo', match, expMarginFav: expMargin * 0.35, expTotal: baseTot * 0.35, marginSd: marginSd / Math.sqrt(3), totalSd: 1.35, spreadStep: 0.5, unit: 'Goles', allowDraw: true,
    }), 'p3', 0.35, '3er P');

    return {
      sport,
      hasPlayerPropsInDraftea: false,
      playerPropsNote: 'En Draftea NHL todas las apuestas son por equipo/partido (Partido Completo, 1er, 2do y 3er Periodo: ML, Spread y Goles +-).',
      adjustableTypes: [
        { key: 'total', label: '🏒 Total Goles', defaultLine: odds.overUnder || 5.5, step: 0.5, unit: 'Goles' },
        { key: 'spread', label: '📏 Spread', defaultLine: -1.5, step: 0.5, unit: 'Goles' },
      ],
      refProf: null,
      tabs: [
        { id: 'full', label: '🏒 Partido Completo', rows: fullRows },
        { id: 'p1', label: '1️⃣ 1er Periodo', rows: p1Rows },
        { id: 'p2', label: '2️⃣ 2do Periodo', rows: p2Rows },
        { id: 'p3', label: '3️⃣ 3er Periodo', rows: p3Rows },
      ],
    };
  }

  // -----------------------------------------------------------------------
  // 4) NBA / EUROLEAGUE / NCAAB / NCAAW / NFL / NCAAF / RUGBY / VOLLEYBALL / LACROSSE
  // -----------------------------------------------------------------------
  const isNba = sport === 'nba';
  const isEuro = sport === 'euroleague';
  const isNfl = sport === 'nfl';
  const isNcaaf = sport === 'ncaaf';
  const isRugby = sport === 'rugby';
  const isVolley = sport === 'volleyball';
  const isLax = sport === 'lacrosse';
  const isCollegeBasket = sport === 'ncaab' || sport === 'ncaaw';

  const marginSd = isNba ? 12.1 : isEuro ? 10.6 : isNfl ? 13.6 : isNcaaf ? 15.2 : isRugby ? 13.2 : isVolley ? 1.35 : isLax ? 4.2 : sport === 'ncaaw' ? 12.2 : 11.4;
  const totalSd = isNba ? 18.4 : isEuro ? 14.4 : isNfl ? 13.8 : isNcaaf ? 16.0 : isRugby ? 14.2 : isVolley ? 0.85 : isLax ? 5.2 : sport === 'ncaaw' ? 14.8 : 15.2;
  const refMult = refProf?.known && refProf.totalMult ? refProf.totalMult : 1.0;

  const baseTotRaw =
    analysis.smartTotal?.projected ??
    odds.overUnder ??
    (isNba ? 226 : isEuro ? 162.5 : isNfl ? 44.5 : isNcaaf ? 52.5 : isRugby ? 46.5 : isVolley ? 3.8 : isLax ? 22.5 : sport === 'ncaaw' ? 136 : 145);
  const expTotal = +(baseTotRaw * refMult + totalShift).toFixed(1);

  const z = Math.log(adjFavProb / (1 - adjFavProb)) / 1.702;
  const expMargin = Math.max(0.5, typeof odds.spread === 'number' && Math.abs(odds.spread) > 0 ? Math.abs(odds.spread) * 0.55 + Math.abs(z * marginSd) * 0.45 : Math.abs(z * marginSd));

  const favIsHome = analysis.favSide === 'home';
  const homeExpPts = +((expTotal + (favIsHome ? expMargin : -expMargin)) / 2).toFixed(1);
  const awayExpPts = +(expTotal - homeExpPts).toFixed(1);
  const teamSd = totalSd * 0.62;

  const fullRows = [
    ...buildPeriodBlockRows({
      prefix: 'full',
      periodLabel: 'Partido Completo',
      match,
      expMarginFav: expMargin,
      expTotal,
      marginSd,
      totalSd,
      spreadStep: 0.5,
      unit: 'Puntos',
    }),
    bestDirRow(
      { key: 'team_pts_h', icon: '🏠', name: `Puntos Totales ${home.name} (+-)`, projection: `Est. ${home.name}: ~${homeExpPts} pts` },
      homeExpPts,
      Math.floor(homeExpPts) + 0.5,
      'Puntos',
      teamSd,
      false
    ),
    bestDirRow(
      { key: 'team_pts_a', icon: '✈️', name: `Puntos Totales ${away.name} (+-)`, projection: `Est. ${away.name}: ~${awayExpPts} pts` },
      awayExpPts,
      Math.floor(awayExpPts) + 0.5,
      'Puntos',
      teamSd,
      false
    ),
    ...(isNfl
      ? [
          bestDirRow(
            { key: 'nfl_total_tds', icon: '🏈', name: 'Total TDs del Partido (+-)', projection: `Est. ~${(expTotal / 8.1).toFixed(1)} touchdowns` },
            expTotal / 8.1,
            Math.max(3.5, Math.floor(expTotal / 8.1) + 0.5),
            'TDs',
            1.7,
            true
          ),
        ]
      : []),
    ...(isNba || isNfl
      ? [
          makeRow({
            key: 'pts_odd_even',
            icon: '⚖️',
            name: 'Puntos Impar / Par',
            pickLabel: isNfl ? 'Puntos Totales: IMPAR' : 'Puntos Totales: IMPAR (ligero)',
            projection: isNfl ? 'En NFL los marcadores con FG (3) y TD (7) sesgan ~52% a Impar' : 'Distribución ~50.4% Impar / 49.6% Par',
            recommendedPick: 'IMPAR',
            recTone: 'pick',
            recSub: 'Mercado 50/50 (baja ventaja)',
            probPct: isNfl ? 52.1 : 50.4,
          }),
        ]
      : []),
  ];

  const tabs = [{ id: 'full', label: `${match.emoji} Partido Completo`, rows: fullRows }];

  // 4 Cuartos completos (NBA, NFL, NCAAF — verificados en videos)
  if (isNba || isNfl || isNcaaf) {
    const qFracs = isNba ? [0.254, 0.252, 0.248, 0.246] : [0.215, 0.277, 0.240, 0.268];
    const qNames = ['1er Cuarto (Q1)', '2do Cuarto (Q2)', '3er Cuarto (Q3)', '4to Cuarto (Q4)'];
    const qTabs = ['1️⃣ Q1', '2️⃣ Q2', '3️⃣ Q3', '4️⃣ Q4'];
    qFracs.forEach((qf, idx) => {
      tabs.push({
        id: `q${idx + 1}`,
        label: qTabs[idx],
        rows: buildPeriodBlockRows({
          prefix: `q${idx + 1}`,
          periodLabel: qNames[idx],
          match,
          expMarginFav: expMargin * 0.25,
          expTotal: expTotal * qf,
          marginSd: marginSd * 0.5,
          totalSd: totalSd * 0.48,
          unit: 'Puntos',
        }),
      });
    });
  }

  // 1ra Mitad (NBA, NCAAB, NCAAW, NFL, NCAAF)
  const h1Frac = isNba ? 0.506 : isCollegeBasket ? 0.482 : 0.492;
  const h1Rows = buildPeriodBlockRows({
    prefix: 'h1',
    periodLabel: '1ra Mitad (1H)',
    match,
    expMarginFav: expMargin * 0.52,
    expTotal: expTotal * h1Frac,
    marginSd: marginSd * 0.71,
    totalSd: totalSd * 0.7,
    unit: 'Puntos',
  });
  tabs.push({ id: 'h1', label: '🌗 1ra Mitad', rows: h1Rows });

  // 2da Mitad (NBA, NCAAB/W inc. TE, NFL, NCAAF)
  const h2Frac = 1 - h1Frac + (isCollegeBasket ? 0.015 : 0); // NCAAB 2H includes OT!
  const h2Rows = buildPeriodBlockRows({
    prefix: 'h2',
    periodLabel: isCollegeBasket ? '2da Mitad (inc. TE)' : '2da Mitad (2H)',
    match,
    expMarginFav: expMargin * 0.48,
    expTotal: expTotal * h2Frac,
    marginSd: marginSd * 0.72,
    totalSd: totalSd * 0.72,
    unit: 'Puntos',
  });
  tabs.push({ id: 'h2', label: isCollegeBasket ? '🌓 2da Mitad (inc. TE)' : '🌓 2da Mitad', rows: h2Rows });

  // Field Goals (NFL)
  if (isNfl) {
    const windPen = analysis.physics && !analysis.physics.isIndoor && analysis.physics.windKmh >= 24 ? 0.84 : 1.0;
    const domeBoost = analysis.physics?.isIndoor ? 1.1 : 1.0;
    const expFG = +(3.45 * (expTotal / 44.5) * windPen * domeBoost).toFixed(1);
    const fgLine = expFG >= 3.6 ? 3.5 : 2.5;
    tabs.push({
      id: 'fg',
      label: '🥾 Field Goals',
      rows: [
        bestDirRow(
          {
            key: 'nfl_fg_total',
            icon: '🥾',
            name: 'Goles de Campo Totales (FG)',
            projection: `Est. ~${expFG} FG${analysis.physics?.isIndoor ? ' (🏟️ Domo +10%)' : windPen < 1 ? ' (💨 Viento fuerte)' : ''}`,
          },
          expFG,
          fgLine,
          'Field Goals',
          1.4,
          true
        ),
        makeRow({
          key: 'nfl_fg_fav',
          icon: '🏈',
          name: 'Equipo con Más Field Goals',
          pickLabel: `${analysis.favName} (o Empate)`,
          projection: `Volumen de drives en zona de FG favorece a ${analysis.favName}`,
          recommendedPick: `+ 1.5 FG ${analysis.favName}`,
          recTone: 'over',
          recSub: 'Ver kicker en Jugadores ↓',
          probPct: poissonOver1Team(expFG * 0.54, 1.5),
          dir: 'over',
          line: 1.5,
        }),
      ],
    });
  }

  return {
    sport,
    hasPlayerPropsInDraftea: isNba || isNfl,
    playerPropsNote: isNba
      ? 'NBA Draftea: Puntos, Rebotes, Asistencias, 3PT, Bloqueos, Robos, Combos (PRA / PR / PA / RA), Doble-Doble y Triple-Doble.'
      : isNfl
      ? 'NFL Draftea: TDs Anotados, Primer Anotador TD, Passing, Rushing, Receiving y Field Goals (Kicker).'
      : `En Draftea ${sport.toUpperCase()} todas las apuestas son por equipo/partido (con líneas ajustables de Spread y Puntos Totales, 1ra/2da Mitad${isNcaaf ? ' y 1er Cuarto' : ''}).`,
    adjustableTypes: [
      { key: 'total', label: '🎯 Puntos Totales', defaultLine: odds.overUnder || Math.round(expTotal) - 0.5, step: 0.5, unit: 'Puntos' },
      { key: 'spread', label: `📏 Spread ${analysis.favName}`, defaultLine: typeof odds.spread === 'number' ? -Math.abs(odds.spread) : -Math.max(1.5, Math.round(expMargin) - 0.5), step: 0.5, unit: 'Puntos' },
    ],
    refProf,
    tabs,
  };
}

// =========================================================================
// 4) EVALUADOR EN VIVO DE LÍNEAS AJUSTABLES (SPREAD / TOTALES / CÓRNERS / TARJETAS)
// =========================================================================
export function evaluateAdjustableLine(match, kind, customLine, whatIfDelta = null) {
  const line = Number(customLine);
  if (!match || !Number.isFinite(line)) return null;
  const { sport, analysis, odds } = match;
  const probShift = whatIfDelta?.probShiftFav ?? 0;
  const totalShift = whatIfDelta?.totalShift ?? 0;
  const adjFavProb = clampProb(((analysis.probPct || 55) + probShift) / 100, 0.1, 0.96);

  if (kind === 'spread') {
    const marginSd = sport === 'soccer' ? 1.35 : sport === 'nhl' ? 1.9 : sport === 'nba' ? 12.1 : sport === 'euroleague' ? 10.6 : sport === 'nfl' ? 13.6 : sport === 'ncaaf' ? 15.2 : sport === 'rugby' ? 13.2 : sport === 'lacrosse' ? 4.2 : 11.4;
    const z = Math.log(adjFavProb / (1 - adjFavProb)) / 1.702;
    const expMarginFav = typeof odds.spread === 'number' && Math.abs(odds.spread) > 0
      ? Math.abs(odds.spread) * 0.55 + z * marginSd * 0.45
      : z * marginSd;
    // Line is from Favorite's perspective (e.g. -6.5 means fav must win by > 6.5; +3.5 means fav can lose by up to 3)
    const favCoversPct = +(clampProb(1 - studentTCDF((-line - expMarginFav) / marginSd, 7), 0.03, 0.97) * 100).toFixed(1);
    const dogCoversPct = +(100 - favCoversPct).toFixed(1);
    const favSideBetter = favCoversPct >= dogCoversPct;
    const pickTeam = favSideBetter ? analysis.favName : analysis.dogName;
    const pickNum = favSideBetter ? line : -line;
    const bestPct = Math.max(favCoversPct, dogCoversPct);
    return {
      kind: 'spread',
      line,
      favLabel: `${analysis.favName} ${line > 0 ? '+' : ''}${line}`,
      dogLabel: `${analysis.dogName} ${-line > 0 ? '+' : ''}${-line}`,
      overPct: favCoversPct,
      underPct: dogCoversPct,
      recommendedText: `${pickTeam} ${pickNum > 0 ? '+' : ''}${pickNum}`,
      bestPct,
      fairOdds: +(100 / Math.max(5, bestPct)).toFixed(2),
      detail: `Margen esperado IA: ${analysis.favName} +${expMarginFav.toFixed(1)}`,
    };
  }

  if (kind === 'goals' && sport === 'soccer') {
    const expG = Math.max(0.5, (analysis.poisson?.expectedTotal ?? 2.5) + totalShift);
    const overPct = poissonOver1Team(expG, line);
    const underPct = +(100 - overPct).toFixed(1);
    const isOv = overPct >= underPct;
    return {
      kind,
      line,
      overPct,
      underPct,
      recommendedText: `${isOv ? '+' : '-'} ${line} Goles`,
      bestPct: Math.max(overPct, underPct),
      fairOdds: +(100 / Math.max(5, Math.max(overPct, underPct))).toFixed(2),
      detail: `Dixon-Coles proyecta ~${expG.toFixed(2)} goles`,
    };
  }

  if (kind === 'corners' || kind === 'cards') {
    const sm = (analysis.statMarkets || []).find((r) => r.key === kind);
    const mNum = String(sm?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/);
    const expVal = mNum ? parseFloat(mNum[1]) : (kind === 'corners' ? 9.5 : 4.2);
    const overPct = negBinomOverProb(expVal, line, kind === 'cards' ? 0.095 : 0.055);
    const underPct = +(100 - overPct).toFixed(1);
    const isOv = overPct >= underPct;
    return {
      kind,
      line,
      overPct,
      underPct,
      recommendedText: `${isOv ? '+' : '-'} ${line} ${kind === 'corners' ? 'Córners' : 'Tarjetas'}`,
      bestPct: Math.max(overPct, underPct),
      fairOdds: +(100 / Math.max(5, Math.max(overPct, underPct))).toFixed(2),
      detail: `Proyección NegBinom: ~${expVal.toFixed(1)}`,
    };
  }

  // Generic Total Points / NHL Goals
  const totalSd = sport === 'nhl' ? 2.1 : sport === 'nba' ? 18.4 : sport === 'euroleague' ? 14.4 : sport === 'nfl' ? 13.8 : sport === 'ncaaf' ? 16.0 : sport === 'rugby' ? 14.2 : sport === 'lacrosse' ? 5.2 : 15.2;
  const baseTot = (analysis.smartTotal?.projected ?? odds.overUnder ?? (sport === 'nhl' ? 6.0 : sport === 'nba' ? 226 : sport === 'euroleague' ? 162.5 : sport === 'rugby' ? 46.5 : sport === 'lacrosse' ? 22.5 : 145)) + totalShift;
  const overPct = sTOver(baseTot, line, totalSd, 7);
  const underPct = +(100 - overPct).toFixed(1);
  const isOv = overPct >= underPct;
  const unit = sport === 'nhl' ? 'Goles' : 'Puntos';
  return {
    kind: 'total',
    line,
    overPct,
    underPct,
    recommendedText: `${isOv ? '+' : '-'} ${line} ${unit}`,
    bestPct: Math.max(overPct, underPct),
    fairOdds: +(100 / Math.max(5, Math.max(overPct, underPct))).toFixed(2),
    detail: `Proyección Student-t: ~${baseTot.toFixed(1)} ${unit.toLowerCase()}`,
  };
}

// =========================================================================
// 5) SIMULADOR INTERACTIVO "WHAT-IF" (¿Qué pasa si hoy NO juega [Jugador]?)
// =========================================================================
export function computeWhatIfAdjustment(match, outPlayers = []) {
  if (!match || !outPlayers.length) {
    return { active: false, probShiftFav: 0, totalShift: 0, summary: '' };
  }
  const { sport, analysis } = match;
  let probShiftFav = 0;
  let totalShift = 0;

  for (const pl of outPlayers) {
    const isFavTeam = pl.teamSide === analysis.favSide;
    const weight = pl.isTopStar ? 1.0 : 0.65;
    if (sport === 'nba' || sport === 'euroleague' || sport === 'ncaab' || sport === 'ncaaw') {
      const pImpact = 5.5 * weight;
      probShiftFav += isFavTeam ? -pImpact : pImpact;
      totalShift -= (pl.ptsAvg ? Math.min(6.5, pl.ptsAvg * 0.22) : 3.2) * weight;
    } else if (sport === 'nfl' || sport === 'ncaaf') {
      const isQb = /^qb$/i.test(pl.pos || '');
      const pImpact = isQb ? 9.5 : 4.0 * weight;
      probShiftFav += isFavTeam ? -pImpact : pImpact;
      totalShift -= isQb ? 4.8 : 1.8 * weight;
    } else if (sport === 'soccer') {
      const pImpact = 4.2 * weight;
      probShiftFav += isFavTeam ? -pImpact : pImpact;
      totalShift -= 0.24 * weight;
    } else {
      const pImpact = 3.5 * weight;
      probShiftFav += isFavTeam ? -pImpact : pImpact;
      totalShift -= 0.25 * weight;
    }
  }

  probShiftFav = +Math.max(-24, Math.min(24, probShiftFav)).toFixed(1);
  totalShift = +totalShift.toFixed(1);
  const newFavPct = +(clampProb(((analysis.probPct || 55) + probShiftFav) / 100, 0.12, 0.96) * 100).toFixed(1);

  return {
    active: true,
    count: outPlayers.length,
    names: outPlayers.map((p) => p.name),
    probShiftFav,
    totalShift,
    newFavPct,
    summary: `Sin ${outPlayers.map((p) => p.name).join(', ')}: ${analysis.favName} pasa de ${analysis.probPct}% → ${newFavPct}% (${probShiftFav >= 0 ? '+' : ''}${probShiftFav}%) · Total ${totalShift >= 0 ? '+' : ''}${totalShift}`,
  };
}
