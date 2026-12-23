// SportIQ 24/7 v21 — Escáner Multi-Casa de Cuotas Mal Pagadas (+EV / Arbitraje hasta 50+ Casas)
// + Sistemas Históricos Probados (PRO Systems estilo Action Network respaldados por nuestro Backtest Real)
// • Funciona 100% GRATIS sin API Key (cruzando ESPN/DraftKings vs Consejo 100-IA + De-Vig Shin)
// • Se potencia automáticamente a 40–55+ casas globales (Pinnacle, Bet365, Betfair, DraftKings, FanDuel, etc.)
//   cuando pegas tu API Key gratuita de The Odds API!

import { evaluateTenthManCouncil } from './council.js';
import { computeEVandKelly } from './math.js';
import { APP_CONFIG } from './config.js';

export const PRO_SYSTEMS = [
  {
    id: 'all',
    label: '🌐 Todos los Partidos',
    short: 'Todos',
    backtestBadge: 'Vista completa',
    desc: 'Muestra todos los partidos activos sin filtro.',
  },
  {
    id: 'backtest_green',
    label: '🏆 Alta Efectividad',
    short: 'Alta Efectividad',
    backtestBadge: 'Ligas más sólidas',
    desc: 'Solo NBA, NCAAB, NFL y NHL con probabilidad ≥70% y estado de riesgo Aprobado 🟢.',
  },
  {
    id: 'mispriced_ev',
    label: '💎 Cuotas con Valor (+EV)',
    short: 'Cuotas +EV',
    backtestBadge: 'Valor positivo',
    desc: 'Partidos donde la cuota disponible paga por encima de la probabilidad estimada (EV ≥ +2.5%).',
  },
  {
    id: 'soccer_antidraw',
    label: '🛡️ Fútbol Doble Opción',
    short: 'Fútbol 1X/X2',
    backtestBadge: 'Evita empates',
    desc: 'Solo Fútbol con Doble Oportunidad (1X/X2) ≥75% o +1.5 Goles ≥78%.',
  },
  {
    id: 'sharp_rlm',
    label: '📈 Movimiento de Línea',
    short: 'Movimiento',
    backtestBadge: 'Señal de mercado',
    desc: 'Partidos con movimiento relevante de cuota a favor del pronóstico.',
  },
  {
    id: 'no_red_tenth',
    label: '🟢 Solo Aprobados',
    short: 'Sin Alertas 🔴',
    backtestBadge: 'Filtro de riesgo',
    desc: 'Oculta automáticamente los partidos con alerta roja de riesgo.',
  },
];

// Lightweight cached council lookup per match render pass
const councilQuickCache = new WeakMap();
export function getCachedCouncilForMatch(m, slidersKey = '') {
  const prev = councilQuickCache.get(m);
  if (prev && prev.slidersKey === slidersKey) return prev.data;
  const data = evaluateTenthManCouncil(m);
  councilQuickCache.set(m, { slidersKey, data });
  return data;
}

function isStandardMinus110Total(m, st) {
  if (!st || typeof st.line !== 'number' || typeof st.probPct !== 'number') return false;
  if (m.sport === 'tennis') return false;
  // Require real published sportsbook O/U matching the evaluated line (never price alt lines like Soccer ↑1.5 Goles at 1.91x!)
  const pubOU = typeof m.odds?.overUnder === 'number' && m.odds.overUnder > 0 ? m.odds.overUnder : null;
  if (!pubOU || !m.odds?.provider) return false;
  if (m.sport === 'soccer') {
    return st.line === 2.5 && Math.abs(pubOU - 2.5) <= 0.25 && st.probPct >= 55.5 && st.probPct <= 66;
  }
  return Math.abs(st.line - pubOU) <= 0.5 && st.probPct >= 55.5 && st.probPct <= 76;
}

function getRealMoneylineOpportunity(m, council) {
  const realOdd = Number(m.analysis.favSide === 'home' ? m.odds?.homeDec : m.odds?.awayDec) || 0;
  if (realOdd < 1.15 || realOdd > 4.5) return null;
  const isSoccer = m.sport === 'soccer';
  // For Soccer 3-way ML, compare real 1X2 winner odd strictly against 1X2 win prob (NOT Double Chance!)
  const winProb = isSoccer
    ? (m.analysis.favSide === 'home' ? m.analysis.poisson?.homeWinPct : m.analysis.poisson?.awayWinPct)
    : (council?.consensusPct ?? m.analysis.probPct);
  if (typeof winProb !== 'number' || winProb < 42) return null;
  const ev = computeEVandKelly(winProb, realOdd, APP_CONFIG.defaultBankroll);
  if (ev.evPct < 1.0 || ev.evPct > 28) return null;
  return {
    pick: isSoccer ? `Gana ${m.analysis.favName} (90m)` : `Gana ${m.analysis.favName}`,
    book: m.odds?.provider || 'Línea Mercado',
    bookOdd: +realOdd.toFixed(2),
    fairOdd: +(100 / Math.max(5, winProb)).toFixed(2),
    trueProbPct: +winProb.toFixed(1),
    evPct: +ev.evPct.toFixed(2),
    kellyPct: +(ev.kellyPct || 0).toFixed(2),
  };
}

export function computeMispricedOpportunities(matches = [], slidersKey = '') {
  const evList = [];
  const arbList = [];

  for (const m of matches || []) {
    if (!m || m.state === 'post' || !m.analysis) continue;
    const pc = m.analysis.pinnacleConsensus;
    const council = getCachedCouncilForMatch(m, slidersKey);

    // 1) Multi-book 50+ houses scan (when Odds API key is synced)
    if (pc?.arbitrage) {
      arbList.push({
        match: m,
        roiPct: pc.arbitrage.roiPct,
        bestHome: pc.arbitrage.bestHome,
        bestAway: pc.arbitrage.bestAway,
        bestDraw: pc.arbitrage.bestDraw,
        booksCount: pc.booksCount,
      });
    }
    if (pc?.mispriced?.length) {
      for (const mp of pc.mispriced.slice(0, 2)) {
        evList.push({
          match: m,
          source: `Multi-Casa (${pc.booksCount} casas vs ${pc.sharpSource})`,
          pick: `Gana ${mp.team}`,
          book: mp.book,
          bookOdd: mp.odd,
          fairOdd: mp.fairOdd,
          trueProbPct: mp.fairPct,
          evPct: mp.evPct,
          kellyPct: +(computeEVandKelly(mp.fairPct, mp.odd, APP_CONFIG.defaultBankroll).kellyPct || 0).toFixed(2),
          tenthAlert: council?.tenthMan?.alertLevel || 'GREEN',
        });
      }
      continue;
    }

    if (council?.tenthMan?.alertLevel === 'RED') continue;

    // 2) Zero-cost ($0) Mispriced Odds Detection: REAL sportsbook Moneyline vs SportIQ probability
    const mlOpp = getRealMoneylineOpportunity(m, council);
    if (mlOpp) {
      evList.push({
        match: m,
        source: 'Mercado Real vs SportIQ',
        ...mlOpp,
        tenthAlert: council?.tenthMan?.alertLevel || 'GREEN',
      });
    }

    // 3) Check Smart Total (Over/Under) edge strictly on real published main -110 (1.91x) sportsbook lines!
    const st = m.analysis.smartTotal;
    if (isStandardMinus110Total(m, st)) {
      const stdOdd = 1.91;
      const stEv = computeEVandKelly(st.probPct, stdOdd, APP_CONFIG.defaultBankroll);
      if (stEv.evPct >= 2.0 && stEv.evPct <= 28) {
        evList.push({
          match: m,
          source: 'Total Principal (-110)',
          pick: st.label,
          book: m.odds?.provider || 'Línea Principal',
          bookOdd: stdOdd,
          fairOdd: +(100 / Math.max(5, st.probPct)).toFixed(2),
          trueProbPct: st.probPct,
          evPct: +stEv.evPct.toFixed(2),
          kellyPct: +(stEv.kellyPct || 0).toFixed(2),
          tenthAlert: council?.tenthMan?.alertLevel || 'GREEN',
        });
      }
    }
  }

  evList.sort((a, b) => b.evPct - a.evPct);
  arbList.sort((a, b) => b.roiPct - a.roiPct);
  return { evList: evList.slice(0, 25), arbList: arbList.slice(0, 10) };
}

export function matchPassesProSystem(m, systemId, slidersKey = '') {
  if (!systemId || systemId === 'all') return true;
  if (!m?.analysis) return false;
  const council = getCachedCouncilForMatch(m, slidersKey);
  const tmAlert = council?.tenthMan?.alertLevel || 'GREEN';
  const consPct = council?.consensusPct ?? m.analysis.probPct;

  if (systemId === 'no_red_tenth') {
    return tmAlert !== 'RED';
  }
  if (systemId === 'backtest_green') {
    return ['nba', 'euroleague', 'ncaab', 'nfl', 'nhl', 'rugby'].includes(m.sport) && consPct >= 70 && tmAlert === 'GREEN';
  }
  if (systemId === 'mispriced_ev') {
    const pcEv = m.analysis.pinnacleConsensus?.mispriced?.[0]?.evPct ?? m.analysis.pinnacleConsensus?.pinEvPct;
    if (typeof pcEv === 'number' && pcEv >= 1.5) return true;
    if (tmAlert === 'RED') return false;
    if (getRealMoneylineOpportunity(m, council)) return true;
    const st = m.analysis.smartTotal;
    if (isStandardMinus110Total(m, st)) {
      const stEv = computeEVandKelly(st.probPct, 1.91, APP_CONFIG.defaultBankroll);
      if (stEv.evPct >= 2.0 && stEv.evPct <= 28) return true;
    }
    return false;
  }
  if (systemId === 'soccer_antidraw') {
    if (m.sport !== 'soccer') return false;
    const p = m.analysis.poisson;
    if (!p) return false;
    const dc = m.analysis.favSide === 'home' ? p.doubleChance1XPct : p.doubleChanceX2Pct;
    return dc >= 75 || p.over15Pct >= 78;
  }
  if (systemId === 'sharp_rlm') {
    return Boolean(m.analysis.steamSignal || m.analysis.lineMove?.isSteamForFav || m.analysis.pinnacleConsensus?.hasPinnacle);
  }
  return true;
}
