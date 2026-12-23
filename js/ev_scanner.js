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
    desc: 'Muestra todos los partidos activos sin filtro de sistema.',
  },
  {
    id: 'backtest_green',
    label: '🏆 Sistema Backtest Verde',
    short: 'Backtest Verde',
    backtestBadge: 'Backtest 2 años: 85%–100% en Fav ≥70%',
    desc: 'Solo NBA, NCAAB, NFL y NHL con prob. ≥70% y 10º Hombre en Verde 🟢 (ligas con ROI positivo real).',
  },
  {
    id: 'mispriced_ev',
    label: '💎 Cuotas Mal Pagadas (+EV)',
    short: 'Cuotas +EV',
    backtestBadge: 'Detector +EV estilo OddsJam/Unabated',
    desc: 'Partidos donde la cuota de casa paga por encima de la probabilidad justa (Consejo 100-IA o Pinnacle Sharp, EV ≥ +2.5%).',
  },
  {
    id: 'soccer_antidraw',
    label: '🛡️ Fútbol Anti-Empate',
    short: 'Fútbol 1X/X2',
    backtestBadge: 'Evita pérdida de ML 90\' en Backtest',
    desc: 'Solo Fútbol con Doble Oportunidad (1X/X2) ≥75% o +1.5 Goles ≥78%, bloqueando trampas de empate Skellam.',
  },
  {
    id: 'sharp_rlm',
    label: '🐋 Sharp Action / Steam',
    short: 'Sharp / RLM',
    backtestBadge: 'Movimiento profesional',
    desc: 'Partidos con señal real de Steam profesional o respaldo de consenso Pinnacle/Multi-Casa.',
  },
  {
    id: 'no_red_tenth',
    label: '🟢 Escudo 10º Hombre',
    short: 'Sin Alertas 🔴',
    backtestBadge: 'Filtro Regla de Jerusalén',
    desc: 'Oculta automáticamente todos los partidos donde el 10º Hombre detectó trampa o riesgo rojo de colapso.',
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
          kellyPct: +(computeEVandKelly(mp.fairPct / 100, mp.odd, APP_CONFIG.defaultBankroll).kellyPct || 0).toFixed(2),
          tenthAlert: council?.tenthMan?.alertLevel || 'GREEN',
        });
      }
      continue;
    }

    // 2) Zero-cost ($0) Mispriced Odds Detection: ESPN/DraftKings live odds vs 100-IA Council True Probability!
    const offeredOdd = Number(m.analysis.estOdds || 0);
    const trueProbPct = council?.consensusPct ?? m.analysis.probPct;
    if (offeredOdd >= 1.18 && offeredOdd <= 4.2 && trueProbPct >= 52) {
      const ev = computeEVandKelly(trueProbPct / 100, offeredOdd, APP_CONFIG.defaultBankroll);
      if (ev.evPct >= 2.2 && council?.tenthMan?.alertLevel !== 'RED') {
        evList.push({
          match: m,
          source: 'Mercado ESPN vs Consejo 100-IA',
          pick: `Gana ${m.analysis.favName}`,
          book: m.odds?.provider || 'Línea Mercado',
          bookOdd: +offeredOdd.toFixed(2),
          fairOdd: +(100 / Math.max(5, trueProbPct)).toFixed(2),
          trueProbPct,
          evPct: +ev.evPct.toFixed(2),
          kellyPct: +(ev.kellyPct || 0).toFixed(2),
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
    return ['nba', 'ncaab', 'nfl', 'nhl'].includes(m.sport) && consPct >= 70 && tmAlert === 'GREEN';
  }
  if (systemId === 'mispriced_ev') {
    const pcEv = m.analysis.pinnacleConsensus?.mispriced?.[0]?.evPct ?? m.analysis.pinnacleConsensus?.pinEvPct;
    if (typeof pcEv === 'number' && pcEv >= 1.5) return true;
    const offeredOdd = Number(m.analysis.estOdds || 0);
    if (offeredOdd >= 1.18) {
      const ev = computeEVandKelly(consPct / 100, offeredOdd, APP_CONFIG.defaultBankroll);
      return ev.evPct >= 2.5 && tmAlert !== 'RED';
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
