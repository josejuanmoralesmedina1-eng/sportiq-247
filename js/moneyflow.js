// SportIQ 24/7 v17 — Flujo Real de Dinero & Ballenas (100% Datos Públicos On-Chain Polymarket)
// • Consulta volumen REAL apostado en USD (Gamma API) y grandes posiciones/trades reales (Data API v2, CORS=*)
// • Calcula cuántos usuarios (wallets) tienen ganancias potenciales fuertes (>= $1,000 / $5,000 / $10,000 USD)
// • Cruza automáticamente contra los partidos activos de SportIQ IA para detectar consenso o choque con ballenas
// • CERO datos inventados: si un mercado o casa privada (como Draftea) no publica sus montos, se aclara honestamente.

import { APP_CONFIG } from './config.js';
import { normalizeSearchText } from './math.js';

const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const DATA_V2_BASE = 'https://data-api.polymarket.com/v2';
const CACHE_TTL_MS = 3 * 60 * 1000;

let cachedBoard = null;
let cachedBoardTs = 0;
const whaleCache = new Map();

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

async function fetchJsonSmart(url, timeoutMs = 11000) {
  const tryFetch = async (u) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(u, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  };
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalServer()) {
      return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
    }
    throw new Error('cors_or_network');
  }
}

function safeParseJsonArr(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function detectSportFromEvent(ev) {
  const slug = String(ev?.slug || '').toLowerCase();
  const title = String(ev?.title || '').toLowerCase();
  if (/^nba-|\bnba\b/.test(slug) || /\bnba\b/.test(title)) return { code: 'nba', emoji: '🏀', label: 'NBA' };
  if (/^cbb-|^ncaab-|^cwbb-/.test(slug) || /\bncaa\b/.test(title)) return { code: 'ncaab', emoji: '🎓', label: 'NCAAB' };
  if (/^nfl-|\bnfl\b/.test(slug)) return { code: 'nfl', emoji: '🏈', label: 'NFL' };
  if (/^cfb-|^ncaaf-/.test(slug)) return { code: 'ncaaf', emoji: '🏈', label: 'NCAAF' };
  if (/^nhl-|\bnhl\b/.test(slug)) return { code: 'nhl', emoji: '🏒', label: 'NHL' };
  if (/^mlb-|\bmlb\b/.test(slug)) return { code: 'mlb', emoji: '⚾', label: 'MLB' };
  if (/^ufc-|^mma-|boxing|fight/.test(slug) || /boxing:|ufc/.test(title)) return { code: 'ufc', emoji: '🥊', label: 'UFC / Box' };
  if (/^atp-|^wta-|tennis/.test(slug)) return { code: 'tennis', emoji: '🎾', label: 'Tenis' };
  if (/^(epl|ucl|uel|lal|bun|sea|fl1|mls|mex|por|ere|bra|arg|fif|soc|bra|sau|tur|sco|bel)-|fc\b|united|real madrid|barcelona|arsenal|chelsea|liverpool|inter|milan|napoli|benfica|porto/.test(slug + ' ' + title)) {
    return { code: 'soccer', emoji: '⚽', label: 'Fútbol' };
  }
  return { code: 'other', emoji: '🏟️', label: 'Deportes' };
}

function pickPrimaryMoneylineMarket(ev) {
  const markets = Array.isArray(ev?.markets) ? ev.markets : [];
  if (!markets.length) return null;
  const active = markets.filter((m) => m && !m.closed && m.conditionId);
  const pool = active.length ? active : markets.filter((m) => m && m.conditionId);
  if (!pool.length) return null;
  // Prefer the main match winner market (usually matches event title or highest volume)
  const sorted = [...pool].sort((a, b) => (Number(b.volumeNum || b.volume || 0) - Number(a.volumeNum || a.volume || 0)));
  const exactTitle = sorted.find((m) => normalizeSearchText(m.question || '') === normalizeSearchText(ev.title || ''));
  return exactTitle || sorted[0];
}

function matchEventToSportIQ(title, outcomes, allMatches, sportCode = 'other') {
  if (!allMatches || !allMatches.length) return null;
  const STOP = new Set([
    'more', 'over', 'under', 'spread', 'total', 'will', 'game', 'match', 'club', 'city', 'state',
    'united', 'real', 'athletic', 'sport', 'team', 'south', 'north', 'east', 'west', 'central',
    'saint', 'santa', 'san', 'new', 'los', 'las', 'the', 'and', 'for', 'win', 'wins', 'women', 'mens',
  ]);
  const fullNorm = normalizeSearchText(`${title} ${(outcomes || []).join(' ')}`);
  const tokens = fullNorm.split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
  if (tokens.length < 2) return null;

  const teamHits = (teamObj) => {
    const tName = normalizeSearchText(teamObj?.name || '');
    const tFull = normalizeSearchText(teamObj?.fullName || '');
    if (tName.length >= 4 && !STOP.has(tName) && fullNorm.includes(tName)) return 2;
    const parts = `${tName} ${tFull}`.split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
    const uniqueParts = Array.from(new Set(parts));
    const matched = uniqueParts.filter((p) => tokens.includes(p));
    return matched.length >= 2 ? 2 : matched.length === 1 && uniqueParts.length === 1 ? 1 : 0;
  };

  let best = null;
  let bestScore = 0;
  for (const m of allMatches) {
    if (m.state === 'post') continue;
    if (sportCode !== 'other' && m.sport !== sportCode) continue;
    const hSc = teamHits(m.home);
    const aSc = teamHits(m.away);
    if (hSc > 0 && aSc > 0) {
      const sc = hSc + aSc;
      if (sc > bestScore) {
        bestScore = sc;
        best = m;
      }
    }
  }
  return bestScore >= 3 ? best : null;
}

export function formatUsdCompact(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return `$${(v / 1000000).toFixed(2)}M`;
  if (v >= 1000) return `$${(v / 1000).toFixed(1)}K`;
  return `$${Math.round(v).toLocaleString('en-US')}`;
}

export async function fetchWhalesForMarket(conditionId, outcomes = [], prices = [], minStrongGainUsd = 1000) {
  if (!conditionId) return null;
  const cached = whaleCache.get(conditionId);
  let holdersRaw = cached && Date.now() - cached.ts < CACHE_TTL_MS ? cached.holders : null;
  let tradesRaw = cached && Date.now() - cached.ts < CACHE_TTL_MS ? cached.trades : null;

  if (!holdersRaw || !tradesRaw) {
    const [hRes, tRes] = await Promise.allSettled([
      fetchJsonSmart(`${DATA_V2_BASE}/holders?condition_id=${encodeURIComponent(conditionId)}&limit=25`, 9000),
      fetchJsonSmart(`${DATA_V2_BASE}/trades?condition_id=${encodeURIComponent(conditionId)}&limit=100`, 9000),
    ]);
    holdersRaw = hRes.status === 'fulfilled' ? hRes.value?.data || [] : [];
    tradesRaw = tRes.status === 'fulfilled' ? tRes.value?.data || [] : [];
    whaleCache.set(conditionId, { ts: Date.now(), holders: holdersRaw, trades: tradesRaw });
  }

  const out0 = outcomes[0] || 'Lado A';
  const out1 = outcomes[1] || 'Lado B';
  const p0 = Math.max(0.01, Math.min(0.99, Number(prices[0]) || 0.5));
  const p1 = Math.max(0.01, Math.min(0.99, Number(prices[1]) || 0.5));

  // Analyze Top Holders (real big-money wallets!)
  const walletMap = new Map();
  let side0WhaleUsd = 0;
  let side1WhaleUsd = 0;
  let side0StrongUsers = 0;
  let side1StrongUsers = 0;
  const bigPositions = [];

  for (const grp of holdersRaw) {
    for (const h of grp.holders || []) {
      const idx = Number(h.outcome_index) === 1 ? 1 : 0;
      const shares = Number(h.amount) || 0; // Each winning share pays $1.00 USD
      if (shares <= 0) continue;
      const price = idx === 0 ? p0 : p1;
      const stakeUsd = shares * price;
      const potentialProfitUsd = shares * (1 - price);
      const payoutUsd = shares;
      const outcomeName = idx === 0 ? out0 : out1;
      const wallet = String(h.proxy_wallet || '');
      const rawName = String(h.name || h.pseudonym || '').trim();
      const isHexDump = /^0x[a-f0-9]{10,}/i.test(rawName);
      const displayName =
        rawName && !isHexDump
          ? rawName.slice(0, 24)
          : wallet
          ? `Cuenta ${wallet.slice(0, 6)}…${wallet.slice(-4)}`
          : rawName
          ? `Cuenta ${rawName.slice(0, 6)}…${rawName.slice(-4)}`
          : 'Cuenta Pro';

      if (idx === 0) side0WhaleUsd += stakeUsd;
      else side1WhaleUsd += stakeUsd;

      if (potentialProfitUsd >= minStrongGainUsd) {
        if (idx === 0) side0StrongUsers++;
        else side1StrongUsers++;
        walletMap.set(`${wallet}:${idx}`, true);
      }

      bigPositions.push({
        wallet,
        displayName,
        outcomeIdx: idx,
        outcomeName,
        stakeUsd: Math.round(stakeUsd),
        potentialProfitUsd: Math.round(potentialProfitUsd),
        payoutUsd: Math.round(payoutUsd),
        pricePct: Math.round(price * 100),
      });
    }
  }

  // Analyze recent Trades (real active bettors & big prints!)
  const recentWallets = new Set();
  const strongTradeWallets = new Set();
  let recentVolumeUsd = 0;
  let strongTradesCount = 0;

  for (const tr of tradesRaw) {
    const size = Number(tr.size) || 0;
    const price = Math.max(0.01, Math.min(0.99, Number(tr.price) || 0.5));
    const cashUsd = size * price;
    const potProfit = size * (1 - price);
    recentVolumeUsd += cashUsd;
    if (tr.proxy_wallet) recentWallets.add(tr.proxy_wallet);
    if (potProfit >= minStrongGainUsd && tr.side === 'BUY') {
      strongTradesCount++;
      if (tr.proxy_wallet) strongTradeWallets.add(tr.proxy_wallet);
    }
  }

  bigPositions.sort((a, b) => b.potentialProfitUsd - a.potentialProfitUsd);
  const topWhale = bigPositions[0] || null;
  const totalWhaleUsd = side0WhaleUsd + side1WhaleUsd;
  const side0SharePct = totalWhaleUsd > 0 ? Math.round((side0WhaleUsd / totalWhaleUsd) * 100) : 50;
  const side1SharePct = 100 - side0SharePct;
  const whaleFavSide = side0WhaleUsd >= side1WhaleUsd ? out0 : out1;
  const whaleFavPct = Math.max(side0SharePct, side1SharePct);

  return {
    conditionId,
    out0,
    out1,
    side0WhaleUsd: Math.round(side0WhaleUsd),
    side1WhaleUsd: Math.round(side1WhaleUsd),
    totalWhaleUsd: Math.round(totalWhaleUsd),
    side0SharePct,
    side1SharePct,
    side0StrongUsers,
    side1StrongUsers,
    strongGainUsersTotal: walletMap.size,
    recentUniqueTraders: recentWallets.size,
    recentVolumeUsd: Math.round(recentVolumeUsd),
    strongTradesCount,
    strongTradeWalletsCount: strongTradeWallets.size,
    whaleFavSide,
    whaleFavPct,
    topWhale,
    topPositions: bigPositions.slice(0, 6),
    minStrongGainUsd,
  };
}

export async function loadRealMoneyFlowBoard(allMatches = [], { minStrongGainUsd = 1000, seriousOnly = true, forceRefresh = false } = {}) {
  const now = Date.now();
  let rawEvents;
  if (!forceRefresh && cachedBoard && now - cachedBoardTs < CACHE_TTL_MS) {
    rawEvents = cachedBoard;
  } else {
    const url = `${GAMMA_BASE}/events?active=true&closed=false&tag_id=1&order=volume24hr&ascending=false&limit=50`;
    rawEvents = await fetchJsonSmart(url, 12000);
    if (!Array.isArray(rawEvents)) rawEvents = [];
    cachedBoard = rawEvents;
    cachedBoardTs = now;
  }

  const items = [];
  for (const ev of rawEvents) {
    const vol = Number(ev.volume || 0);
    const vol24 = Number(ev.volume24hr || 0);
    if (vol < 5000 && vol24 < 1000) continue;
    const mkt = pickPrimaryMoneylineMarket(ev);
    if (!mkt) continue;

    const rawOutcomes = safeParseJsonArr(mkt.outcomes);
    const prices = safeParseJsonArr(mkt.outcomePrices).map(Number);
    if (rawOutcomes.length < 2) continue;

    // Replace raw English binary "Yes"/"No" outcomes with clear Spanish team/option labels
    const groupLbl = String(mkt.groupItemTitle || '').trim();
    const outcomes = rawOutcomes.map((o, idx) => {
      const s = String(o || '').trim();
      if (/^yes$/i.test(s)) return groupLbl ? `Sí (${groupLbl})` : 'Sí (A favor)';
      if (/^no$/i.test(s)) return groupLbl ? `No (${groupLbl})` : 'No (En contra)';
      return s;
    });

    const p0Pct = Math.round((prices[0] || 0.5) * 100);
    const p1Pct = Math.round((prices[1] || 0.5) * 100);
    const favIdx = p0Pct >= p1Pct ? 0 : 1;
    const mktFav = outcomes[favIdx];
    const mktFavPct = Math.max(p0Pct, p1Pct);
    const impliedOdds = +(100 / Math.max(5, mktFavPct)).toFixed(2);
    // Apuestas Serias: descarta momios soñadores/lotería extremos (sólo mercados reales 1.15x – 3.30x con volumen >= $10K)
    const isSeriousBet = impliedOdds >= 1.15 && impliedOdds <= 3.3 && (vol >= 10000 || vol24 >= 2500);
    if (seriousOnly && !isSeriousBet) continue;
    const sportMeta = detectSportFromEvent(ev);
    const matched = matchEventToSportIQ(ev.title, outcomes, allMatches, sportMeta.code);

    // Also inspect sub-markets (Spreads / Totals) with real volume!
    const hotSubMarkets = (ev.markets || [])
      .filter((sm) => sm.conditionId && sm.conditionId !== mkt.conditionId && Number(sm.volumeNum || sm.volume || 0) >= 2000)
      .sort((a, b) => Number(b.volumeNum || b.volume || 0) - Number(a.volumeNum || a.volume || 0))
      .slice(0, 3)
      .map((sm) => ({
        question: sm.question,
        volumeUsd: Math.round(Number(sm.volumeNum || sm.volume || 0)),
        outcomes: safeParseJsonArr(sm.outcomes),
        prices: safeParseJsonArr(sm.outcomePrices).map(Number),
        conditionId: sm.conditionId,
      }));

    let aiAlignment = null;
    if (matched?.analysis) {
      const iaFavNorm = normalizeSearchText(matched.analysis.favName);
      const polyFavNorm = normalizeSearchText(mktFav);
      const agrees = iaFavNorm.includes(polyFavNorm) || polyFavNorm.includes(iaFavNorm);
      aiAlignment = {
        agrees,
        iaFavName: matched.analysis.favName,
        iaProbPct: matched.analysis.probPct,
        matchUid: matched.uid,
        label: agrees
          ? `✅ Coincide con IA (${matched.analysis.favName} ${matched.analysis.probPct}%)`
          : `⚠️ Choca vs IA (IA: ${matched.analysis.favName} ${matched.analysis.probPct}%)`,
      };
    }

    items.push({
      id: String(ev.id || mkt.conditionId),
      title: ev.title || mkt.question,
      slug: ev.slug || '',
      question: mkt.question || ev.title,
      conditionId: mkt.conditionId,
      sport: sportMeta.code,
      emoji: sportMeta.emoji,
      sportLabel: sportMeta.label,
      volumeUsd: Math.round(vol),
      volume24hUsd: Math.round(vol24),
      liquidityUsd: Math.round(Number(ev.liquidity || mkt.liquidityNum || 0)),
      outcomes,
      prices,
      p0Pct,
      p1Pct,
      mktFav,
      mktFavPct,
      impliedOdds,
      isSeriousBet,
      hotSubMarkets,
      matched,
      aiAlignment,
      whales: null,
    });
  }

  // Hydrate REAL whale holders & strong-gain users for the top 8 highest-money events in parallel!
  const topForWhales = items.slice(0, 8);
  await Promise.allSettled(
    topForWhales.map(async (it) => {
      it.whales = await fetchWhalesForMarket(it.conditionId, it.outcomes, it.prices, minStrongGainUsd);
    })
  );

  const totalVolumeAllUsd = items.reduce((s, it) => s + it.volumeUsd, 0);
  const totalVol24hAllUsd = items.reduce((s, it) => s + it.volume24hUsd, 0);
  const totalStrongUsersSample = topForWhales.reduce((s, it) => s + (it.whales?.strongGainUsersTotal || 0), 0);

  return {
    items,
    whaleRows: topForWhales.filter((x) => x.whales),
    totalVolumeAllUsd,
    totalVol24hAllUsd,
    totalStrongUsersSample,
    minStrongGainUsd,
    fetchedAt: new Date().toISOString(),
  };
}
