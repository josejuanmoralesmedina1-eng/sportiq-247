// SportIQ 24/7 v9 APEX — Optional Multi-Book Sharp Consensus Engine (The Odds API)
// Compares PINNACLE (sharpest book in the world) vs DraftKings, Bet365, FanDuel & Bovada.
// 100% Optional — uses the user's own free key (500 free credits/month at the-odds-api.com).

import { APP_CONFIG } from './config.js';
import { powerVigFreeProbs, normalizeSearchText, computeEVandKelly } from './math.js';

const KEY_STORAGE = 'sportiq247_theoddsapi_key_v1';
const ODDS_API_BASE = 'https://api.the-odds-api.com/v4/sports';

// Selected active sports to query conservatively (conserves user's 500 free monthly credits!)
const ODDS_API_SPORTS = [
  { key: 'soccer_spain_la_liga', sport: 'soccer' },
  { key: 'soccer_epl', sport: 'soccer' },
  { key: 'soccer_italy_serie_a', sport: 'soccer' },
  { key: 'soccer_mexico_ligamx', sport: 'soccer' },
  { key: 'basketball_nba', sport: 'nba' },
  { key: 'basketball_ncaab', sport: 'ncaab' },
  { key: 'americanfootball_nfl', sport: 'nfl' },
  { key: 'icehockey_nhl', sport: 'nhl' },
];

export function getSavedOddsApiKey() {
  try {
    return localStorage.getItem(KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveOddsApiKey(key) {
  const clean = String(key || '').trim();
  try {
    if (clean) localStorage.setItem(KEY_STORAGE, clean);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Ignore
  }
  return clean;
}

function teamMatchLoose(nameA, nameB) {
  const a = normalizeSearchText(nameA);
  const b = normalizeSearchText(nameB);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const tokA = a.split(' ').filter((w) => w.length >= 4);
  const tokB = b.split(' ').filter((w) => w.length >= 4);
  return tokA.some((w) => tokB.includes(w));
}

/**
 * Fetches live Pinnacle + multi-book consensus and overlays true sharp probability onto matching SportIQ games.
 */
export async function syncPinnacleMultiBookConsensus(matches, apiKeyInput = null) {
  const apiKey = (apiKeyInput !== null ? saveOddsApiKey(apiKeyInput) : getSavedOddsApiKey()).trim();
  if (!apiKey) {
    return { ok: false, message: 'No hay API Key configurada (opcional).', matchedCount: 0, remaining: null };
  }

  let matchedCount = 0;
  let remaining = null;
  let fetchedBooks = 0;
  let authErr = false;

  // V21: Regions us,uk,eu,au without bookmaker filter returns 35–55+ real global sportsbooks per sport!
  const activeSportSet = new Set(matches.filter((m) => m.state === 'pre').map((m) => m.sport));
  const targets = ODDS_API_SPORTS.filter((s) => activeSportSet.has(s.sport)).slice(0, 6);
  const uniqueBookKeys = new Set();
  let totalArbsFound = 0;
  let totalMispricedFound = 0;

  await Promise.allSettled(
    targets.map(async (sp) => {
      const url = `${ODDS_API_BASE}/${sp.key}/odds/?apiKey=${encodeURIComponent(apiKey)}&regions=us,uk,eu,au&markets=h2h&oddsFormat=decimal`;
      try {
        const res = await fetch(url);
        const remHdr = res.headers.get('x-requests-remaining');
        if (remHdr !== null) remaining = Number(remHdr);
        if (res.status === 401 || res.status === 403) {
          authErr = true;
          return;
        }
        if (!res.ok) return;
        const events = await res.json();
        fetchedBooks++;

        for (const ev of events || []) {
          const m = matches.find(
            (cand) =>
              cand.sport === sp.sport &&
              cand.state !== 'post' &&
              teamMatchLoose(cand.home.fullName || cand.home.name, ev.home_team) &&
              teamMatchLoose(cand.away.fullName || cand.away.name, ev.away_team)
          );
          if (!m) continue;

          const books = ev.bookmakers || [];
          books.forEach((b) => uniqueBookKeys.add(b.key));
          const sharpBook = books.find((b) => b.key === 'pinnacle') || books.find((b) => b.key === 'betfair_ex_eu') || books.find((b) => b.key === 'matchbook');
          const extractH2H = (bk) => {
            const mk = (bk?.markets || []).find((x) => x.key === 'h2h');
            if (!mk) return null;
            const oH = mk.outcomes?.find((o) => teamMatchLoose(o.name, ev.home_team))?.price;
            const oA = mk.outcomes?.find((o) => teamMatchLoose(o.name, ev.away_team))?.price;
            const oD = mk.outcomes?.find((o) => /draw|empate/i.test(o.name))?.price || null;
            return oH && oA ? { homeDec: oH, awayDec: oA, drawDec: oD } : null;
          };

          const sharpLines = extractH2H(sharpBook);
          const allHomeOdds = [];
          const allAwayOdds = [];
          const allDrawOdds = [];
          const vfProbsHome = [];
          const vfProbsAway = [];

          for (const bk of books) {
            const h2h = extractH2H(bk);
            if (!h2h) continue;
            allHomeOdds.push({ book: bk.title, key: bk.key, dec: h2h.homeDec });
            allAwayOdds.push({ book: bk.title, key: bk.key, dec: h2h.awayDec });
            if (h2h.drawDec) allDrawOdds.push({ book: bk.title, key: bk.key, dec: h2h.drawDec });
            const vf = powerVigFreeProbs(h2h.homeDec, h2h.awayDec, h2h.drawDec);
            if (vf) {
              vfProbsHome.push(vf.probA);
              vfProbsAway.push(vf.probB);
            }
          }

          if (!allHomeOdds.length) continue;
          allHomeOdds.sort((a, b) => b.dec - a.dec);
          allAwayOdds.sort((a, b) => b.dec - a.dec);
          allDrawOdds.sort((a, b) => b.dec - a.dec);
          const bestHome = allHomeOdds[0];
          const bestAway = allAwayOdds[0];
          const bestDraw = allDrawOdds[0] || null;

          // True Sharp Fair Probability (Pinnacle/Betfair if present, else median no-vig across all 50 books!)
          let sharpFairHome = null;
          let sharpFairAway = null;
          let pinVigPct = null;
          if (sharpLines) {
            const vf = powerVigFreeProbs(sharpLines.homeDec, sharpLines.awayDec, sharpLines.drawDec);
            if (vf) {
              sharpFairHome = vf.probA;
              sharpFairAway = vf.probB;
              pinVigPct = vf.vigPct;
            }
          } else if (vfProbsHome.length >= 3) {
            const med = (arr) => {
              const s = [...arr].sort((x, y) => x - y);
              return s[Math.floor(s.length / 2)];
            };
            sharpFairHome = med(vfProbsHome);
            sharpFairAway = med(vfProbsAway);
          }

          const pinTrueFavProb = sharpFairHome !== null ? (m.analysis.favSide === 'home' ? sharpFairHome : sharpFairAway) : null;
          const bestFav = m.analysis.favSide === 'home' ? bestHome : bestAway;
          const pinEV = pinTrueFavProb && bestFav ? computeEVandKelly(pinTrueFavProb, bestFav.dec, APP_CONFIG.defaultBankroll) : null;

          // Detect ALL Mispriced Odds (+EV >= 1.5%) across the 50+ books!
          const mispriced = [];
          if (sharpFairHome && sharpFairAway) {
            for (const item of allHomeOdds) {
              const evPct = +((sharpFairHome * item.dec - 1) * 100).toFixed(2);
              if (evPct >= 1.5) mispriced.push({ side: 'home', team: m.home.name, book: item.book, odd: item.dec, fairOdd: +(1 / sharpFairHome).toFixed(2), fairPct: +(sharpFairHome * 100).toFixed(1), evPct });
            }
            for (const item of allAwayOdds) {
              const evPct = +((sharpFairAway * item.dec - 1) * 100).toFixed(2);
              if (evPct >= 1.5) mispriced.push({ side: 'away', team: m.away.name, book: item.book, odd: item.dec, fairOdd: +(1 / sharpFairAway).toFixed(2), fairPct: +(sharpFairAway * 100).toFixed(1), evPct });
            }
            mispriced.sort((a, b) => b.evPct - a.evPct);
            if (mispriced.length) totalMispricedFound++;
          }

          // Detect Arbitrage / Surebets across the 50+ books!
          const invSum = 1 / bestHome.dec + 1 / bestAway.dec + (bestDraw ? 1 / bestDraw.dec : 0);
          let arbitrage = null;
          if (invSum < 0.998 && (!m.sport.includes('soccer') || bestDraw)) {
            arbitrage = {
              roiPct: +((1 / invSum - 1) * 100).toFixed(2),
              bestHome,
              bestAway,
              bestDraw,
            };
            totalArbsFound++;
          }

          m.analysis.pinnacleConsensus = {
            booksCount: books.length,
            hasPinnacle: Boolean(sharpLines),
            sharpSource: sharpBook?.title || `Consenso ${books.length} casas`,
            pinTrueFavProb,
            sharpFairHome,
            sharpFairAway,
            pinVigPct,
            bestFavBook: bestFav?.book || '',
            bestFavOdd: bestFav?.dec || null,
            bestHome,
            bestAway,
            bestDraw,
            pinEvPct: pinEV?.evPct ?? null,
            mispriced: mispriced.slice(0, 6),
            arbitrage,
          };
          matchedCount++;
        }
      } catch {
        // Non-fatal
      }
    })
  );

  if (authErr) {
    return { ok: false, message: 'API Key inválida o sin créditos en The Odds API.', matchedCount: 0, remaining };
  }

  return {
    ok: true,
    matchedCount,
    fetchedBooks,
    uniqueBooksCount: uniqueBookKeys.size,
    totalMispricedFound,
    totalArbsFound,
    remaining,
    message: `✅ Escaneo Multi-Casa (${uniqueBookKeys.size} casas globales): ${matchedCount} partidos · 💎 ${totalMispricedFound} cuotas mal pagadas (+EV) · ⚡ ${totalArbsFound} arbitrajes${remaining !== null ? ` · Créditos: ${remaining}` : ''}.`,
  };
}
