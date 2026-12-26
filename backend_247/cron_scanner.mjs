// SportIQ 24/7 v33 — Robot Autónomo 24/7 para GitHub Actions + Supabase
// • Corre solo cada 30 minutos en la nube ($0/mes) incluso con tu laptop apagada y sin abrir Chrome.
// • v33 Fixes:
//   1) UID canónico único (`${feed.path}::${ev.id}`) idéntico al frontend => 0 duplicados en Supabase.
//   2) Escanea HOY + AYER + HACE 2 DÍAS (`?dates=YYYYMMDD`) => liquida 100% de partidos nocturnos (0 atascados).
//   3) Bloquea equipos fantasma "TBD / Por definir" y partidos a > 7 días.
//   4) Calificación exacta con `favSide || winnerSide` + soporte `double_chance` + auto-reparación de filas legacy.
//   5) Guarda pesos reales y resumen empírico en `public.council_weights` en cada corrida.

import crypto from 'node:crypto';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DRY_RUN = !SUPABASE_URL || !SUPABASE_SERVICE_KEY;

// V36 Expanded 74-League Global 24/7 Cloud Scanner (2x coverage synced with config.js)
const FEEDS = [
  // BASKETBALL
  { id: 'nba', sport: 'nba', label: 'NBA', path: 'basketball/nba' },
  { id: 'wnba', sport: 'nba', label: 'WNBA', path: 'basketball/wnba' },
  { id: 'nba-development', sport: 'nba', label: 'NBA G League', path: 'basketball/nba-development' },
  { id: 'ncaab', sport: 'ncaab', label: 'NCAAB', path: 'basketball/mens-college-basketball' },
  { id: 'ncaaw', sport: 'ncaaw', label: 'NCAAW', path: 'basketball/womens-college-basketball' },
  // FOOTBALL
  { id: 'nfl', sport: 'nfl', label: 'NFL', path: 'football/nfl' },
  { id: 'cfl', sport: 'nfl', label: 'CFL', path: 'football/cfl' },
  { id: 'ufl', sport: 'nfl', label: 'UFL', path: 'football/ufl' },
  { id: 'ncaaf', sport: 'ncaaf', label: 'NCAAF', path: 'football/college-football' },
  // HOCKEY
  { id: 'nhl', sport: 'nhl', label: 'NHL', path: 'hockey/nhl' },
  { id: 'ncaah', sport: 'nhl', label: 'NCAA Hockey', path: 'hockey/mens-college-hockey' },
  // BASEBALL
  { id: 'mlb', sport: 'mlb', label: 'MLB', path: 'baseball/mlb' },
  { id: 'lmp', sport: 'mlb', label: 'Liga ARCO LMP', path: 'baseball/mexican-winter-league' },
  { id: 'lidom', sport: 'mlb', label: 'LIDOM', path: 'baseball/dominican-winter-league' },
  { id: 'lvbp', sport: 'mlb', label: 'LVBP', path: 'baseball/venezuelan-winter-league' },
  { id: 'lbprc', sport: 'mlb', label: 'LBPRC', path: 'baseball/puerto-rican-winter-league' },
  { id: 'caribbean', sport: 'mlb', label: 'Serie del Caribe', path: 'baseball/caribbean-series' },
  // RUGBY / VOLLEYBALL / LACROSSE / TENNIS
  { id: 'rugby.six', sport: 'rugby', label: 'Six Nations', path: 'rugby/180659' },
  { id: 'rugby.prem', sport: 'rugby', label: 'Gallagher Prem', path: 'rugby/267979' },
  { id: 'rugby.urc', sport: 'rugby', label: 'URC Rugby', path: 'rugby/270557' },
  { id: 'rugby.super', sport: 'rugby', label: 'Super Rugby', path: 'rugby/242041' },
  { id: 'volleyball.ncaa', sport: 'volleyball', label: 'Voleibol NCAA', path: 'volleyball/mens-college-volleyball' },
  { id: 'lacrosse.pll', sport: 'lacrosse', label: 'PLL Lacrosse', path: 'lacrosse/pll' },
  { id: 'atp', sport: 'tennis', label: 'ATP Tenis', path: 'tennis/atp' },
  { id: 'wta', sport: 'tennis', label: 'WTA Tenis', path: 'tennis/wta' },
  // SOCCER — Top Europe, 2nd Divisions, Cups, LatAm, Asia, Africa & Oceania
  { id: 'eng.1', sport: 'soccer', label: 'Premier League', path: 'soccer/eng.1' },
  { id: 'eng.2', sport: 'soccer', label: 'Championship', path: 'soccer/eng.2' },
  { id: 'eng.3', sport: 'soccer', label: 'League One (ING)', path: 'soccer/eng.3' },
  { id: 'eng.4', sport: 'soccer', label: 'League Two (ING)', path: 'soccer/eng.4' },
  { id: 'eng.5', sport: 'soccer', label: 'National League (ING)', path: 'soccer/eng.5' },
  { id: 'eng.fa', sport: 'soccer', label: 'FA Cup', path: 'soccer/eng.fa' },
  { id: 'eng.league_cup', sport: 'soccer', label: 'Carabao Cup', path: 'soccer/eng.league_cup' },
  { id: 'eng.w.1', sport: 'soccer', label: 'WSL Femenil', path: 'soccer/eng.w.1' },
  { id: 'esp.1', sport: 'soccer', label: 'LaLiga', path: 'soccer/esp.1' },
  { id: 'esp.2', sport: 'soccer', label: 'LaLiga 2', path: 'soccer/esp.2' },
  { id: 'esp.copa_del_rey', sport: 'soccer', label: 'Copa del Rey', path: 'soccer/esp.copa_del_rey' },
  { id: 'ita.1', sport: 'soccer', label: 'Serie A', path: 'soccer/ita.1' },
  { id: 'ita.2', sport: 'soccer', label: 'Serie B', path: 'soccer/ita.2' },
  { id: 'ita.coppa_italia', sport: 'soccer', label: 'Coppa Italia', path: 'soccer/ita.coppa_italia' },
  { id: 'ger.1', sport: 'soccer', label: 'Bundesliga', path: 'soccer/ger.1' },
  { id: 'ger.2', sport: 'soccer', label: '2. Bundesliga', path: 'soccer/ger.2' },
  { id: 'ger.dfb_pokal', sport: 'soccer', label: 'DFB-Pokal', path: 'soccer/ger.dfb_pokal' },
  { id: 'fra.1', sport: 'soccer', label: 'Ligue 1', path: 'soccer/fra.1' },
  { id: 'fra.2', sport: 'soccer', label: 'Ligue 2', path: 'soccer/fra.2' },
  { id: 'fra.coupe_de_france', sport: 'soccer', label: 'Copa de Francia', path: 'soccer/fra.coupe_de_france' },
  { id: 'uefa.champions', sport: 'soccer', label: 'Champions League', path: 'soccer/uefa.champions' },
  { id: 'uefa.europa', sport: 'soccer', label: 'Europa League', path: 'soccer/uefa.europa' },
  { id: 'uefa.europa.conf', sport: 'soccer', label: 'Conference League', path: 'soccer/uefa.europa.conf' },
  { id: 'ned.1', sport: 'soccer', label: 'Eredivisie', path: 'soccer/ned.1' },
  { id: 'por.1', sport: 'soccer', label: 'Liga Portugal', path: 'soccer/por.1' },
  { id: 'bel.1', sport: 'soccer', label: 'Liga Bélgica', path: 'soccer/bel.1' },
  { id: 'sco.1', sport: 'soccer', label: 'Scottish Prem', path: 'soccer/sco.1' },
  { id: 'tur.1', sport: 'soccer', label: 'Süper Lig Turquía', path: 'soccer/tur.1' },
  { id: 'gre.1', sport: 'soccer', label: 'Super League Grecia', path: 'soccer/gre.1' },
  { id: 'sui.1', sport: 'soccer', label: 'Super League Suiza', path: 'soccer/sui.1' },
  { id: 'aut.1', sport: 'soccer', label: 'Bundesliga Austria', path: 'soccer/aut.1' },
  { id: 'den.1', sport: 'soccer', label: 'Superliga Dinamarca', path: 'soccer/den.1' },
  { id: 'swe.1', sport: 'soccer', label: 'Allsvenskan Suecia', path: 'soccer/swe.1' },
  { id: 'nor.1', sport: 'soccer', label: 'Eliteserien Noruega', path: 'soccer/nor.1' },
  { id: 'mex.1', sport: 'soccer', label: 'Liga MX', path: 'soccer/mex.1' },
  { id: 'mex.2', sport: 'soccer', label: 'Liga Expansión MX', path: 'soccer/mex.2' },
  { id: 'mex.w', sport: 'soccer', label: 'Liga MX Femenil', path: 'soccer/mex.w' },
  { id: 'usa.1', sport: 'soccer', label: 'MLS', path: 'soccer/usa.1' },
  { id: 'usa.nwsl', sport: 'soccer', label: 'NWSL Femenil', path: 'soccer/usa.nwsl' },
  { id: 'bra.1', sport: 'soccer', label: 'Brasileirão', path: 'soccer/bra.1' },
  { id: 'arg.1', sport: 'soccer', label: 'Liga Argentina', path: 'soccer/arg.1' },
  { id: 'col.1', sport: 'soccer', label: 'Liga Colombia', path: 'soccer/col.1' },
  { id: 'chi.1', sport: 'soccer', label: 'Liga Chile', path: 'soccer/chi.1' },
  { id: 'uru.1', sport: 'soccer', label: 'Liga Uruguay', path: 'soccer/uru.1' },
  { id: 'ecu.1', sport: 'soccer', label: 'LigaPro Ecuador', path: 'soccer/ecu.1' },
  { id: 'crc.1', sport: 'soccer', label: 'Liga Costa Rica', path: 'soccer/crc.1' },
  { id: 'conmebol.libertadores', sport: 'soccer', label: 'Copa Libertadores', path: 'soccer/conmebol.libertadores' },
  { id: 'conmebol.sudamericana', sport: 'soccer', label: 'Copa Sudamericana', path: 'soccer/conmebol.sudamericana' },
  { id: 'concacaf.champions', sport: 'soccer', label: 'Concacaf Champions', path: 'soccer/concacaf.champions' },
  { id: 'ksa.1', sport: 'soccer', label: 'Saudi Pro League', path: 'soccer/ksa.1' },
  { id: 'aus.1', sport: 'soccer', label: 'A-League Australia', path: 'soccer/aus.1' },
  { id: 'jpn.1', sport: 'soccer', label: 'J1 League Japón', path: 'soccer/jpn.1' },
  { id: 'caf.nations', sport: 'soccer', label: 'Copa Africana', path: 'soccer/caf.nations' },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const isPlaceholderTeam = (name) => !name || /^(tbd|por definir|to be determined|winner|loser|unknown)$/i.test(String(name).trim());

function formatYmdUtc(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function americanToProb(ml) {
  const n = Number(ml);
  if (!Number.isFinite(n) || n === 0) return null;
  return n < 0 ? Math.abs(n) / (Math.abs(n) + 100) : 100 / (n + 100);
}

function parseRecordWR(recStr) {
  const m = String(recStr || '').match(/(\d+)-(\d+)/);
  if (!m) return { wr: 0.5, n: 6 };
  const w = Number(m[1]), l = Number(m[2]);
  return { wr: (w + 1.5) / (w + l + 3), n: w + l };
}

function evaluateWinnerHit(prediction, actualWinnerSide) {
  if (!prediction || !actualWinnerSide) return null;
  const pickedSide = prediction.favSide || prediction.winnerSide;
  if (!pickedSide) return null;
  if (prediction.winnerMode === 'double_chance') {
    return actualWinnerSide === pickedSide || actualWinnerSide === 'draw';
  }
  return actualWinnerSide === pickedSide;
}

function runQuickAntithetic10k(uid, prob, sport) {
  let h = 2166136261;
  for (let i = 0; i < uid.length; i++) { h ^= uid.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const p = clamp(prob, 0.1, 0.95);
  const sd = sport === 'soccer' ? 1.38 : sport === 'nhl' ? 1.95 : sport === 'nba' ? 12.2 : 13.5;
  const mu = (Math.log(p / (1 - p)) / 1.702) * sd;
  let wins = 0;
  for (let i = 0; i < 5000; i++) {
    const u1 = Math.max(1e-7, rng()), u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const tail = rng() < 0.08 ? 1.45 : 1.0;
    if (mu + z * sd * tail > 0) wins++;
    if (mu - z * sd * tail > 0) wins++;
  }
  return +(wins / 100).toFixed(1);
}

async function sbFetch(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    throw new Error(`Supabase ${r.status}: ${txt.slice(0, 180)}`);
  }
  const ct = r.headers.get('content-type') || '';
  return ct.includes('application/json') ? await r.json() : null;
}

async function fetchFeedEvents(feedPath, dateParam = '') {
  const q = dateParam ? `?dates=${dateParam}&limit=200` : '?limit=200';
  const url = `https://site.api.espn.com/apis/site/v2/sports/${feedPath}/scoreboard${q}`;
  const r = await fetch(url);
  if (!r.ok) return [];
  const data = await r.json().catch(() => null);
  return Array.isArray(data?.events) ? data.events : [];
}

async function scanAndSeal() {
  const nowMs = Date.now();
  const maxSealHorizonMs = 7 * 86400 * 1000; // Never seal bowls/matches > 7 days away
  const sealedMap = new Map();
  const oddsSnapshots = [];
  const finishedMap = new Map();

  // Scan default (current slate) + yesterday + 2 days ago so overnight games NEVER get stuck pending!
  const settleDates = [formatYmdUtc(-1), formatYmdUtc(-2)];

  for (const feed of FEEDS) {
    try {
      const [todayEvents, yestEvents, prev2Events] = await Promise.all([
        fetchFeedEvents(feed.path, ''),
        fetchFeedEvents(feed.path, settleDates[0]),
        fetchFeedEvents(feed.path, settleDates[1]),
      ]);

      // 1) Collect ALL finished results from the 3-day window into finishedMap (under BOTH canonical & legacy UIDs!)
      for (const ev of [...todayEvents, ...yestEvents, ...prev2Events]) {
        const comp = ev.competitions?.[0];
        if (!comp) continue;
        const home = comp.competitors?.find((c) => c.homeAway === 'home');
        const away = comp.competitors?.find((c) => c.homeAway === 'away');
        if (!home || !away) continue;
        const state = ev.status?.type?.state || 'pre';
        const statusDesc = String(ev.status?.type?.description || ev.status?.type?.name || '');
        if (/cancel|postpon|abandon/i.test(statusDesc)) continue;
        if (state !== 'post') continue;

        const hs = parseInt(home.score, 10);
        const as = parseInt(away.score, 10);
        if (Number.isNaN(hs) || Number.isNaN(as)) continue;

        const canonicalUid = `${feed.path}::${ev.id}`;
        const legacyUid = `${feed.id}_${ev.id}`;
        const resObj = {
          homeScore: hs,
          awayScore: as,
          scoreText: `${hs} - ${as}`,
          winnerSide: hs > as ? 'home' : as > hs ? 'away' : 'draw',
          winnerName: hs > as ? home.team.displayName : as > hs ? away.team.displayName : 'Empate',
        };
        finishedMap.set(canonicalUid, resObj);
        finishedMap.set(legacyUid, resObj);
      }

      // 2) Seal strictly PRE-MATCH events (5 min .. 7 days ahead, zero TBD placeholders!)
      for (const ev of todayEvents) {
        const comp = ev.competitions?.[0];
        if (!comp) continue;
        const home = comp.competitors?.find((c) => c.homeAway === 'home');
        const away = comp.competitors?.find((c) => c.homeAway === 'away');
        if (!home || !away) continue;

        const homeName = home.team.shortDisplayName || home.team.displayName || '';
        const awayName = away.team.shortDisplayName || away.team.displayName || '';
        if (isPlaceholderTeam(homeName) || isPlaceholderTeam(awayName)) continue;

        const statusDesc = String(ev.status?.type?.description || ev.status?.type?.name || '');
        if (/cancel|postpon|abandon/i.test(statusDesc)) continue;

        const state = ev.status?.type?.state || 'pre';
        const kickoffISO = ev.date || new Date().toISOString();
        const kickoffMs = new Date(kickoffISO).getTime();
        if (state !== 'pre' || kickoffMs - nowMs < 5 * 60 * 1000 || kickoffMs - nowMs > maxSealHorizonMs) continue;

        const uid = `${feed.path}::${ev.id}`;
        if (sealedMap.has(uid)) continue;

        const odds0 = comp.odds?.[0] || {};
        const pHml = americanToProb(odds0.homeTeamOdds?.moneyLine);
        const pAml = americanToProb(odds0.awayTeamOdds?.moneyLine);
        const hRec = parseRecordWR(home.records?.[0]?.summary);
        const aRec = parseRecordWR(away.records?.[0]?.summary);

        let pHome = 0.54;
        if (pHml && pAml) {
          pHome = pHml / (pHml + pAml);
        } else if (typeof odds0.spread === 'number' && Math.abs(odds0.spread) > 0) {
          const sd = feed.sport === 'soccer' ? 1.35 : feed.sport === 'nhl' ? 1.85 : feed.sport === 'nba' ? 12.1 : feed.sport === 'ncaaf' ? 15.0 : 13.4;
          const z = (-odds0.spread) / sd;
          pHome = clamp(1 / (1 + Math.exp(-1.702 * z)), 0.06, 0.94);
        } else {
          const rawH = hRec.wr + 0.03;
          pHome = clamp(rawH / (rawH + aRec.wr), 0.18, 0.86);
        }

        const favSide = pHome >= 0.5 ? 'home' : 'away';
        let favProb = clamp(Math.max(pHome, 1 - pHome), 0.5, 0.94);
        if (feed.sport === 'nhl') favProb = Math.min(favProb, 0.695);
        if (feed.sport === 'ncaaw' && !(pHml && pAml)) favProb = Math.min(favProb, 0.815);
        const favName = favSide === 'home' ? homeName : awayName;
        const mc10kPct = runQuickAntithetic10k(uid, favProb, feed.sport);
        const finalPct = +((favProb * 100 * 0.65 + mc10kPct * 0.35)).toFixed(1);
        const tenthAlert = finalPct >= 78 && Math.abs(hRec.wr - aRec.wr) < 0.12 ? 'YELLOW' : 'GREEN';

        const lockedAtISO = new Date().toISOString();
        const estFavOdds = +(Math.max(1.03, (100 / Math.max(12, finalPct)) * 0.95)).toFixed(2);
        const prediction = {
          winnerMode: 'moneyline',
          winnerSide: favSide,
          winnerName: favName,
          winnerLabel: `Gana ${favName}`,
          favSide,
          favName,
          probPct: finalPct,
          estOdds: estFavOdds,
          mc10kPct,
          overUnder: typeof odds0.overUnder === 'number' ? odds0.overUnder : null,
          tenthManAlert: tenthAlert,
          source: 'github-actions-247',
        };
        oddsSnapshots.push({
          uid,
          sport: feed.sport,
          recorded_at: lockedAtISO,
          fav_side: favSide,
          fav_odds: estFavOdds,
          fav_prob_pct: finalPct,
          over_under: typeof odds0.overUnder === 'number' ? odds0.overUnder : null,
          spread: typeof odds0.spread === 'number' ? odds0.spread : null,
        });
        const stableJson = (v) => {
          if (v === null || v === undefined || typeof v !== 'object') return JSON.stringify(v);
          if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
          return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
        };
        const canonical = `v7|${uid}|${kickoffISO}|${lockedAtISO}|${stableJson(prediction)}`;
        const sealHash = sha256(canonical);

        sealedMap.set(uid, {
          uid,
          sport: feed.sport,
          league_label: feed.label,
          kickoff_iso: kickoffISO,
          locked_at_iso: lockedAtISO,
          seal_hash: sealHash,
          verified: false,
          winner_hit: null,
          payload: {
            uid,
            espnEventId: String(ev.id),
            leaguePath: feed.path,
            leagueLabel: feed.label,
            sport: feed.sport,
            homeName,
            awayName,
            kickoffISO,
            lockedAtISO,
            sealHash,
            sealVersion: 'sha256-v7',
            prediction,
            verified: false,
          },
        });
      }
    } catch (err) {
      console.error(`[Feed ${feed.path}]`, err.message);
    }
  }

  const sealedNew = Array.from(sealedMap.values());
  console.log(`Scanned ${FEEDS.length} feeds (3-day settle window) -> ${sealedNew.length} pre-match ready, ${finishedMap.size} finished keys.`);
  if (DRY_RUN) {
    console.log('DRY_RUN active (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set). Exiting cleanly.');
    return;
  }

  // 1) Append-only insert (ignore-duplicates so sealed pre-match picks can NEVER be overwritten!)
  if (sealedNew.length) {
    await sbFetch('sealed_predictions?on_conflict=uid', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(sealedNew),
    });
    console.log(`Inserted/verified ${sealedNew.length} pre-match SHA-256 records in Supabase.`);
  }

  // 1B) Record 30-min Dropping Odds snapshots (graceful skip if table not yet created)
  if (oddsSnapshots.length) {
    try {
      await sbFetch('odds_snapshots', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(oddsSnapshots),
      });
      console.log(`Saved ${oddsSnapshots.length} Dropping Odds snapshots to Supabase.`);
    } catch (err) {
      console.log(`Skipping odds_snapshots (${err.message.slice(0, 80)}).`);
    }
  }

  // 2) Settle ALL pending entries whose ESPN match finished (up to 500)
  const pending = await sbFetch('sealed_predictions?verified=eq.false&select=uid,payload&limit=500');
  let settledCount = 0;
  for (const row of pending || []) {
    const entry = row.payload || {};
    const res =
      finishedMap.get(row.uid) ||
      (entry.leaguePath && entry.espnEventId ? finishedMap.get(`${entry.leaguePath}::${entry.espnEventId}`) : null);
    if (!res) continue;

    const hit = evaluateWinnerHit(entry.prediction, res.winnerSide);
    if (hit === null) continue;
    const pickedName = entry.prediction?.favName || entry.prediction?.winnerName || 'Favorito';
    const pickedPct = entry.prediction?.probPct || 50;

    entry.verified = true;
    entry.actual = res;
    entry.verification = { winnerHit: hit, verifiedAtISO: new Date().toISOString() };

    await sbFetch(`sealed_predictions?uid=eq.${encodeURIComponent(row.uid)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ verified: true, winner_hit: hit, payload: entry, updated_at: new Date().toISOString() }),
    });

    await sbFetch('match_autopsies?on_conflict=uid', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        uid: row.uid,
        sport: entry.sport,
        match_label: `${entry.homeName} vs ${entry.awayName}`,
        fav_pct: pickedPct,
        winner_hit: hit,
        tenth_man_alert: entry.prediction?.tenthManAlert || 'GREEN',
        tenth_man_right: entry.prediction?.tenthManAlert !== 'GREEN' && !hit,
        why_summary: hit
          ? `✅ Acierto ${pickedName} (${pickedPct}%) — Marcador ${res.scoreText}`
          : `❌ Sorpresa: cayó ${pickedName} (${pickedPct}%) — Ganó ${res.winnerName} (${res.scoreText})`,
        detail_json: { actual: res, prediction: entry.prediction },
      }),
    });
    settledCount++;
  }
  console.log(`Settled ${settledCount} completed matches & saved autopsies in Supabase.`);

  // 2B) Auto-repair any previously mis-graded rows (from legacy favSide=undefined bug) + sync council_weights
  try {
    const recentVerified = await sbFetch('sealed_predictions?verified=eq.true&select=uid,sport,winner_hit,payload&order=kickoff_iso.desc&limit=500');
    let repairedCount = 0;
    const bySportStats = {};
    for (const row of recentVerified || []) {
      const entry = row.payload || {};
      const actualSide = entry.actual?.winnerSide;
      const expectedHit = evaluateWinnerHit(entry.prediction, actualSide);
      let finalHit = row.winner_hit;
      if (expectedHit !== null && expectedHit !== row.winner_hit) {
        finalHit = expectedHit;
        entry.verification = { ...(entry.verification || {}), winnerHit: expectedHit, repairedAtISO: new Date().toISOString() };
        await sbFetch(`sealed_predictions?uid=eq.${encodeURIComponent(row.uid)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ winner_hit: expectedHit, payload: entry, updated_at: new Date().toISOString() }),
        });
        repairedCount++;
      }
      if (typeof finalHit === 'boolean') {
        const sp = row.sport || 'other';
        if (!bySportStats[sp]) bySportStats[sp] = { total: 0, hits: 0 };
        bySportStats[sp].total += 1;
        if (finalHit) bySportStats[sp].hits += 1;
      }
    }
    if (repairedCount > 0) console.log(`Auto-repaired ${repairedCount} previously mis-graded rows in Supabase.`);

    const totalDecided = Object.values(bySportStats).reduce((s, x) => s + x.total, 0);
    const totalHits = Object.values(bySportStats).reduce((s, x) => s + x.hits, 0);
    await sbFetch('council_weights?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: 'global_v20',
        weights_json: {
          version: 'v33',
          updatedBy: 'github-actions-247',
          overallWinRate: totalDecided ? +((100 * totalHits) / totalDecided).toFixed(1) : 0,
          bySport: bySportStats,
        },
        experience_json: {
          totalReviewed: totalDecided,
          totalHits,
          bySport: bySportStats,
          lastSyncISO: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      }),
    });
    console.log(`Updated council_weights (global_v20): ${totalHits}/${totalDecided} verified.`);
  } catch (err) {
    console.log(`council_weights/repair note: ${err.message.slice(0, 120)}`);
  }

  // 3) Settle silent visitor_match_interest records (graceful skip if table not yet created)
  try {
    const pendingViews = await sbFetch('visitor_match_interest?verified=eq.false&select=uid,public_fav_side,council_veto,council_prob_pct,sim10k_prob_pct,ia_model_prob_pct&limit=200');
    let settledViews = 0;
    for (const v of pendingViews || []) {
      const res = finishedMap.get(v.uid);
      if (!res) continue;
      const favHit = v.public_fav_side ? res.winnerSide === v.public_fav_side : null;
      const councilHit = v.council_veto ? !favHit : favHit;
      const sim10kHit = typeof v.sim10k_prob_pct === 'number' ? (v.sim10k_prob_pct >= 50 ? favHit : !favHit) : favHit;
      const iaHit = typeof v.ia_model_prob_pct === 'number' ? (v.ia_model_prob_pct >= 50 ? favHit : !favHit) : favHit;
      await sbFetch(`visitor_match_interest?uid=eq.${encodeURIComponent(v.uid)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          verified: true,
          actual_winner_side: res.winnerSide,
          actual_winner_name: res.winnerName,
          actual_score: res.scoreText,
          public_hit: favHit,
          council_hit: councilHit,
          sim10k_hit: sim10kHit,
          ia_hit: iaHit,
          verified_at: new Date().toISOString(),
        }),
      });
      settledViews++;
    }
    if (settledViews > 0) {
      console.log(`Settled ${settledViews} visitor-opened matches in visitor_match_interest.`);
    }
  } catch (err) {
    console.log(`Skipping visitor_match_interest (${err.message.slice(0, 80)}).`);
  }
}

scanAndSeal().catch((e) => {
  console.error(e);
  process.exit(1);
});
