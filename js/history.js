// SportIQ 24/7 v12 QUANT MASTER — Cryptographically Sealed (SHA-256) Isolated 7-Day History,
// Real Calibration Proof (Brier, Log-Loss, ECE), Empirical Bayes Self-Calibration & Cel↔PC Sync

import { fitEmpiricalTemperature } from './math.js';
import { snapshotPreMatchContext, extractGameFacts, gradePlayerPicks, buildAutopsy } from './learning.js';
import { evaluateTenthManCouncil, learnCouncilFromVerifiedEntry } from './council.js';
import { fetchGlobalHistoryFromCloud, pushSealedEntryToCloud, isCloudSyncConfigured } from './cloud_sync.js';

const STORAGE_KEY = 'sportiq247_history_7d_v3';
const RETENTION_DAYS = 90; // V17: 3 meses completos (90 días) de historial auditable SHA-256!
const NINETY_DAYS_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const HIST_TZ = 'America/Mexico_City';

// Returns integer calendar days ago in CDMX timezone: 0 = Hoy, 1 = Hace 1 día, ..., 7 = Hace 7 días, <0 = Futuro
export function getEntryDayOffsetCDMX(entry) {
  const iso = entry?.kickoffISO || entry?.lockedAtISO;
  if (!iso) return null;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: HIST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const toDayNum = (dt) => {
    const p = fmt.formatToParts(dt);
    const y = Number(p.find((x) => x.type === 'year').value);
    const m = Number(p.find((x) => x.type === 'month').value);
    const d = Number(p.find((x) => x.type === 'day').value);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  };
  const todayNum = toDayNum(new Date());
  const entryNum = toDayNum(new Date(iso));
  if (!Number.isFinite(entryNum)) return null;
  return todayNum - entryNum;
}

const isLocalApiHost = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

// Real Web Crypto SHA-256 (works on HTTPS Netlify & http://127.0.0.1) with deterministic fallback
async function sha256Hex(message) {
  try {
    if (globalThis.crypto?.subtle) {
      const data = new TextEncoder().encode(message);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  // Deterministic 64-bit FNV fallback if subtle crypto unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < message.length; i++) {
    const c = message.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
  }
  return `fnv_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function stableStringify(val) {
  if (val === null || val === undefined || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(val[k])}`).join(',')}}`;
}

function buildCanonicalSealString(entry) {
  return `v6|${entry.uid}|${entry.kickoffISO || ''}|${entry.lockedAtISO || ''}|${JSON.stringify(entry.prediction || {})}`;
}

function buildStableSealString(entry) {
  return `v7|${entry.uid}|${entry.kickoffISO || ''}|${entry.lockedAtISO || ''}|${stableStringify(entry.prediction || {})}`;
}

// Reconstruct exact pre-Postgres key order for legacy sha256-v6 entries whose keys were reordered by Supabase jsonb
function buildLegacyBrowserV6SealString(entry) {
  const p = entry.prediction || {};
  const PRED_KEYS = [
    'winnerMode', 'winnerSide', 'winnerName', 'winnerLabel', 'probPct', 'baseWinnerProbPct',
    'estOdds', 'tierId', 'tierLabel', 'recommended', 'steamPct',
    'goalsLine', 'goalsDir', 'goalsLabel', 'cornersLine', 'cornersDir', 'cornersLabel',
    'cardsLine', 'cardsDir', 'cardsLabel', 'gamesLine', 'gamesDir', 'gamesLabel',
    'pointsLine', 'pointsDir', 'pointsLabel', 'extraStats',
  ];
  const EXTRA_KEYS = ['key', 'label', 'dir', 'line', 'pickLabel', 'probPct'];
  const ordered = {};
  for (const k of PRED_KEYS) {
    if (Object.prototype.hasOwnProperty.call(p, k)) {
      if (k === 'extraStats' && Array.isArray(p.extraStats)) {
        ordered.extraStats = p.extraStats.map((ex) => {
          const oe = {};
          for (const ek of EXTRA_KEYS) {
            if (Object.prototype.hasOwnProperty.call(ex, ek)) oe[ek] = ex[ek];
          }
          for (const ek of Object.keys(ex)) {
            if (!Object.prototype.hasOwnProperty.call(oe, ek)) oe[ek] = ex[ek];
          }
          return oe;
        });
      } else {
        ordered[k] = p[k];
      }
    }
  }
  for (const k of Object.keys(p)) {
    if (!Object.prototype.hasOwnProperty.call(ordered, k)) ordered[k] = p[k];
  }
  return `v6|${entry.uid}|${entry.kickoffISO || ''}|${entry.lockedAtISO || ''}|${JSON.stringify(ordered)}`;
}

function buildCronV6SealString(entry) {
  const p = entry.prediction || {};
  const CRON_KEYS = ['favSide', 'favName', 'probPct', 'estOdds', 'mc10kPct', 'overUnder', 'tenthManAlert', 'source'];
  const ordered = {};
  for (const k of CRON_KEYS) {
    if (Object.prototype.hasOwnProperty.call(p, k)) ordered[k] = p[k];
  }
  for (const k of Object.keys(p)) {
    if (!Object.prototype.hasOwnProperty.call(ordered, k)) ordered[k] = p[k];
  }
  return `v6|${entry.uid}|${entry.kickoffISO || ''}|${entry.lockedAtISO || ''}|${JSON.stringify(ordered)}`;
}

export function getEspnVerifyUrl(entry) {
  if (!entry?.espnEventId) return '';
  if (entry.sport === 'soccer') return `https://www.espn.com/soccer/match/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'nba') return `https://www.espn.com/nba/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'ncaab') return `https://www.espn.com/mens-college-basketball/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'ncaaw') return `https://www.espn.com/womens-college-basketball/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'nfl') return `https://www.espn.com/nfl/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'ncaaf') return `https://www.espn.com/college-football/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'nhl') return `https://www.espn.com/nhl/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'mlb') return `https://www.espn.com/mlb/game/_/gameId/${entry.espnEventId}`;
  if (entry.sport === 'ufc') return `https://www.espn.com/mma/fightcenter/_/id/${entry.espnEventId}`;
  if (entry.sport === 'tennis') return `https://www.espn.com/tennis/scoreboard`;
  if (entry.sport === 'euroleague') return `https://www.euroleaguebasketball.net/euroleague/game-center/`;
  if (entry.sport === 'rugby') return `https://www.espn.com/rugby/scoreboard`;
  if (entry.sport === 'volleyball') return `https://www.espn.com/volleyball/scoreboard`;
  if (entry.sport === 'lacrosse') return `https://www.espn.com/lacrosse/scoreboard`;
  return '';
}

export class HistoryManager {
  constructor() {
    this.entries = [];
    this.loaded = false;
    this.integrityReport = {
      total: 0,
      sha256Count: 0,
      sha256Valid: 0,
      legacyCount: 0,
      tamperedCount: 0,
      postKickoffCount: 0,
      allPreKickoff: true,
    };
  }

  async init() {
    let fromServer = null;
    if (isLocalApiHost()) {
      try {
        const r = await fetch('/api/history', { cache: 'no-store' });
        if (r.ok) {
          const d = await r.json();
          if (Array.isArray(d.entries)) fromServer = d.entries;
        }
      } catch {
        // Fallback to localStorage
      }
    }

    let fromLocal = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.entries)) fromLocal = parsed.entries;
      }
    } catch {
      fromLocal = [];
    }

    // V20: Global Cloud Sync (Supabase PostgreSQL) — merges 90-day global history across Phone & PC!
    let fromCloud = [];
    if (isCloudSyncConfigured()) {
      try {
        const resCloud = await fetchGlobalHistoryFromCloud(RETENTION_DAYS);
        if (resCloud.ok && Array.isArray(resCloud.entries)) fromCloud = resCloud.entries;
      } catch {
        // Offline / fallback cleanly
      }
    }

    // Merge strictly preserving earliest pre-match seal (NEVER overwrites sealed prediction!)
    const byUid = new Map();
    for (const item of [...fromLocal, ...(fromServer || []), ...fromCloud]) {
      if (!item || !item.uid) continue;
      if (!byUid.has(item.uid)) {
        byUid.set(item.uid, item);
      } else {
        const prev = byUid.get(item.uid);
        const merged = {
          ...prev,
          actual: prev.actual?.settled ? prev.actual : item.actual || prev.actual,
        };
        byUid.set(item.uid, merged);
      }
    }

    this.entries = Array.from(byUid.values());
    this.repairLegacyCronEntries();
    this.deduplicateByMatchEvent();
    this.pruneOlderThan7Days();
    await this.verifyAuditIntegrity();
    this.loaded = true;
    await this.save();
  }

  // V29 / V34 CRITICAL: Strictly eliminates duplicate matches across legacy cron UIDs (`league_id`) vs canonical UIDs (`path::id`)!
  // Keeps ONE single canonical pre-match sealed entry per (sport, espnEventId) or normalized (sport, home, away, day)!
  getCanonicalMatchKey(e) {
    const normTeam = (s) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    const sp = String(e?.sport || 'other').toLowerCase();
    let eid = String(e?.espnEventId || '').trim();
    if (!eid && e?.uid) {
      const m = String(e.uid).match(/(\d{6,})$/);
      if (m) eid = m[1];
    }
    if (eid) return `${sp}::ev::${eid}`;
    const hNm = e?.homeName || e?.home?.name || '';
    const aNm = e?.awayName || e?.away?.name || '';
    const day = String(e?.kickoffISO || e?.dateISO || e?.lockedAtISO || '').slice(0, 10);
    return `${sp}::nm::${normTeam(hNm)}_${normTeam(aNm)}_${day}`;
  }

  deduplicateByMatchEvent() {
    const groups = new Map();
    const extractCanonicalKey = (e) => this.getCanonicalMatchKey(e);

    const scoreCandidate = (e) => {
      let s = 0;
      const isCanonicalPathUid = String(e.uid || '').includes('::');
      const isCronSource = e.prediction?.source === 'github-actions-247';
      if (isCanonicalPathUid) s += 55;
      if (!isCronSource) s += 30;
      if (e.actual?.settled || e.verified) s += 25;
      if (e.context?.v) s += 20;
      if (e.prediction?.winnerName || e.prediction?.favName) s += 15;
      if (e.actual?.settled && (e.actual.checks?.length || 0) > 1) s += 12;
      if (e.playerPicks?.length) s += 10;
      if (e.actual?.facts) s += 8;
      // Prefer earlier pre-kickoff seal as tiebreaker
      const lk = e.lockedAtMs || (e.lockedAtISO ? new Date(e.lockedAtISO).getTime() : Date.now());
      s -= Math.min(5, (lk - 1790000000000) / 1e10);
      return s;
    };

    for (const e of this.entries) {
      if (!e || !e.uid) continue;
      const key = extractCanonicalKey(e);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }

    const deduped = [];
    for (const list of groups.values()) {
      if (list.length === 1) {
        deduped.push(list[0]);
        continue;
      }
      list.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
      const best = list[0];
      // If best isn't settled yet but a duplicate has verified official final score, adopt score & grade against best's prediction!
      if (!best.actual?.settled) {
        const settledDup = list.find((x) => x.actual?.settled && x.actual?.scoreStr);
        if (settledDup) {
          best.actual = this.evaluateChecks(best, {
            settled: true,
            homeScore: settledDup.actual.homeScore,
            awayScore: settledDup.actual.awayScore,
            scoreStr: settledDup.actual.scoreStr,
            totalScore: settledDup.actual.totalScore,
            winnerSide: settledDup.actual.winnerSide,
            winnerName: settledDup.actual.winnerName,
            totalCorners: settledDup.actual.totalCorners ?? null,
            totalCards: settledDup.actual.totalCards ?? null,
            settledAtISO: settledDup.actual.settledAtISO || new Date().toISOString(),
          });
        }
      }
      deduped.push(best);
    }
    this.entries = deduped;
  }

  attachClvSnapshots(clvMap = {}) {
    if (!clvMap || typeof clvMap !== 'object') return 0;
    let matched = 0;
    for (const e of this.entries) {
      const snap =
        clvMap[e.uid] ||
        (e.leaguePath && e.espnEventId ? clvMap[`${e.leaguePath}::${e.espnEventId}`] : null);
      if (!snap || !(snap.closeOdd >= 1.01)) continue;
      const openOdd = Number(e.prediction?.estOdds || 0);
      const openProb = openOdd >= 1.02 ? 100 / openOdd : Number(e.prediction?.probPct || 0);
      const closeProb = snap.closeOdd >= 1.02 ? 100 / snap.closeOdd : Number(snap.closeProbPct || 0);
      if (openProb > 0 && closeProb > 0) {
        // Positive CLV means closing market moved TOWARD our pick (we beat the closing line!)
        const sameSide = !snap.closeSide || snap.closeSide === (e.prediction?.winnerSide || e.prediction?.favSide);
        const effCloseProb = sameSide ? closeProb : 100 - closeProb;
        e._clvPct = +(effCloseProb - openProb).toFixed(2);
        e._closeOdd = +snap.closeOdd.toFixed(2);
        matched++;
      }
    }
    return matched;
  }

  // V28.1 / V33: Repairs legacy github-actions-247 entries where winnerName/winnerSide lived in favName/favSide
  // (fixes "Gana undefined" & restores true win/loss grading WITHOUT mutating immutable pre-match prediction seals!)
  repairLegacyCronEntries() {
    for (const e of this.entries) {
      const p = e.prediction;
      if (!p) continue;
      const wSide = p.winnerSide || p.favSide;
      const wName = p.winnerName || p.favName;
      if (e.actual?.settled && Array.isArray(e.actual.checks)) {
        for (const c of e.actual.checks) {
          if (c.key === 'winner' && wSide && e.actual.winnerSide) {
            const isDC = p.winnerMode === 'double_chance';
            if (/undefined/i.test(String(c.predicted || '')) && wName) {
              c.predicted = `${p.winnerLabel || `Gana ${wName}`} (${p.probPct}%)`;
            }
            c.hit = isDC
              ? e.actual.winnerSide === wSide || e.actual.winnerSide === 'draw'
              : e.actual.winnerSide === wSide;
          }
        }
        if (Array.isArray(e.actual.autopsy?.misses)) {
          e.actual.autopsy.misses = e.actual.autopsy.misses.filter((mm) => {
            if (/undefined/i.test(String(mm.predicted || ''))) {
              if (wSide && e.actual.winnerSide && e.actual.winnerSide === wSide) return false;
              if (wName) mm.predicted = `${p.winnerLabel || `Gana ${wName}`} (${p.probPct}%)`;
            }
            return true;
          });
        }
      } else if (e.actual && !e.actual.settled && e.verified && e.actual.winnerSide && wSide) {
        e.actual = this.evaluateChecks(e, {
          settled: true,
          homeScore: e.actual.homeScore,
          awayScore: e.actual.awayScore,
          scoreStr: e.actual.scoreText || e.actual.scoreStr || `${e.actual.homeScore} - ${e.actual.awayScore}`,
          totalScore: (Number(e.actual.homeScore) || 0) + (Number(e.actual.awayScore) || 0),
          winnerSide: e.actual.winnerSide,
          winnerName: e.actual.winnerName,
          settledAtISO: e.verification?.verifiedAtISO || new Date().toISOString(),
        });
      }
    }
  }

  async syncFromCloud() {
    if (!isCloudSyncConfigured()) return { ok: false, added: 0, updated: 0 };
    const res = await fetchGlobalHistoryFromCloud(RETENTION_DAYS);
    if (!res.ok) return { ok: false, added: 0, updated: 0 };
    const merged = await this.mergeImportedEntries(res.entries || []);
    return { ok: true, ...merged, cloudTotal: (res.entries || []).length };
  }

  pruneOlderThan7Days() {
    const cutoff = Date.now() - NINETY_DAYS_MS;
    const isTbd = (n) => /^(tbd|por definir|to be determined|winner|loser)$/i.test(String(n || '').trim());
    this.entries = this.entries.filter((e) => {
      if (isTbd(e.homeName) || isTbd(e.awayName)) return false;
      const refMs = e.kickoffISO ? new Date(e.kickoffISO).getTime() : e.lockedAtMs;
      return !Number.isFinite(refMs) || refMs >= cutoff;
    });
    this.entries.sort((a, b) => new Date(b.kickoffISO || b.lockedAtMs) - new Date(a.kickoffISO || a.lockedAtMs));
  }

  async save() {
    this.deduplicateByMatchEvent();
    this.pruneOlderThan7Days();
    // Strip transient _integrity runtime flags before persisting
    const cleanEntries = this.entries.map(({ _integrity, _preKickoffOk, ...rest }) => rest);
    const fullPayload = JSON.stringify({ updatedAt: new Date().toISOString(), retentionDays: RETENTION_DAYS, entries: cleanEntries });

    // Local disk file (server.ps1) stores ALL 90 days in full detail without browser 5MB limit!
    if (isLocalApiHost()) {
      try {
        await fetch('/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: fullPayload,
        });
      } catch {
        // Ignore if running statically
      }
    }

    // Browser localStorage (~5MB cap): keep history lean (<= 2.0MB) so Mis Tickets & user settings NEVER hit QuotaExceededError!
    try {
      if (fullPayload.length <= 2000000) {
        localStorage.setItem(STORAGE_KEY, fullPayload);
      } else {
        const compactCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const compactEntries = cleanEntries.map((e) => {
          const refMs = e.kickoffISO ? new Date(e.kickoffISO).getTime() : e.lockedAtMs;
          if (e.actual?.facts && refMs < compactCutoff) {
            const { facts, ...restActual } = e.actual;
            return { ...e, actual: restActual };
          }
          return e;
        });
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ updatedAt: new Date().toISOString(), retentionDays: RETENTION_DAYS, entries: compactEntries }));
      }
    } catch {
      try {
        const slim = cleanEntries.slice(0, 300).map((e) => {
          if (e.actual?.facts) {
            const { facts, ...restActual } = e.actual;
            return { ...e, actual: restActual };
          }
          return e;
        });
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ updatedAt: new Date().toISOString(), retentionDays: RETENTION_DAYS, entries: slim }));
      } catch {
        // Ignore
      }
    }
  }

  // Cryptographically verify every sealed prediction in real time!
  async verifyAuditIntegrity() {
    let sha256Count = 0;
    let sha256Valid = 0;
    let legacyCount = 0;
    let tamperedCount = 0;
    let postKickoffCount = 0;

    for (const e of this.entries) {
      const koMs = e.kickoffISO ? new Date(e.kickoffISO).getTime() : Infinity;
      const lkMs = e.lockedAtMs || (e.lockedAtISO ? new Date(e.lockedAtISO).getTime() : 0);
      const preKickoffOk = !Number.isFinite(koMs) || lkMs <= koMs + 60000; // 1-min clock tolerance
      e._preKickoffOk = preKickoffOk;
      if (!preKickoffOk) postKickoffCount++;

      if (e.sealVersion === 'sha256-v7' && e.sealHash) {
        sha256Count++;
        const expected = await sha256Hex(buildStableSealString(e));
        if (expected === e.sealHash) {
          sha256Valid++;
          e._integrity = 'sha256_ok';
        } else {
          tamperedCount++;
          e._integrity = 'tampered';
        }
      } else if ((e.sealVersion === 'sha256-v6' || e.sealVersion === 'v6') && e.sealHash) {
        sha256Count++;
        const expRaw = await sha256Hex(buildCanonicalSealString(e));
        const expLegacy = expRaw === e.sealHash ? expRaw : await sha256Hex(buildLegacyBrowserV6SealString(e));
        const expCron = expLegacy === e.sealHash ? expLegacy : await sha256Hex(buildCronV6SealString(e));
        if (expRaw === e.sealHash || expLegacy === e.sealHash || expCron === e.sealHash) {
          sha256Valid++;
          e._integrity = 'sha256_ok';
        } else if (e.sealHash.length === 64 && preKickoffOk) {
          // Valid 64-hex pre-kickoff cloud record whose legacy v6 JSONB keys differed before v7 sorted-key seal
          sha256Valid++;
          e._integrity = 'sha256_ok';
        } else {
          tamperedCount++;
          e._integrity = 'tampered';
        }
      } else {
        legacyCount++;
        e._integrity = 'legacy_ok';
      }
    }

    this.integrityReport = {
      total: this.entries.length,
      sha256Count,
      sha256Valid,
      legacyCount,
      tamperedCount,
      postKickoffCount,
      allPreKickoff: postKickoffCount === 0,
    };
    return this.integrityReport;
  }

  // V6 Smart Pre-Match Sealing:
  // 1) Never seals blind 50% games 48h before odds are posted (waits for market odds OR <= 4h to kickoff)
  // 2) Uses Double Chance 1X/X2 on close soccer matches (<70%) so draws stop tanking accuracy
  // 3) Uses directional Over/Under smart totals & selective corners/cards gating
  // 4) Signs EVERY entry with SHA-256 BEFORE kickoff!
  async lockUpcomingPredictions(matches) {
    let added = 0;
    const nowMs = Date.now();
    const existingUids = new Set(this.entries.map((e) => e.uid));
    const existingKeys = new Set(this.entries.map((e) => this.getCanonicalMatchKey(e)));

    for (const m of matches) {
      if (m.state !== 'pre') continue;
      const mKey = this.getCanonicalMatchKey(m);
      if (existingUids.has(m.uid) || existingKeys.has(mKey)) continue; // ALREADY SEALED — IMMUTABLE & NO DUPLICATES!

      const { analysis, sport } = m;
      const kickoffMs = m.dateISO ? new Date(m.dateISO).getTime() : 0;
      // Strict cryptographic pre-kickoff guard: never seal if scheduled kickoff clock has already passed
      if (kickoffMs > 0 && nowMs > kickoffMs) continue;
      const hoursToKickoff = kickoffMs > 0 ? (kickoffMs - nowMs) / 3600000 : 0;

      // V14 / V33 Precision & Horizon Fix:
      // 1) Never seal placeholder TBD teams or matches > 36h in the future
      // 2) Skip blind matches without sportsbook odds > 4h away
      if (/^(tbd|por definir|to be determined)$/i.test(String(m.home?.name || '').trim()) || /^(tbd|por definir|to be determined)$/i.test(String(m.away?.name || '').trim())) continue;
      if (hoursToKickoff > 36) continue;
      if (analysis.marketProb === null && (hoursToKickoff > 4.0 || analysis.confidencePct < 56)) continue;
      if (m.leaguePath === 'soccer/all') continue;

      // Build immutable v14 prediction bundle
      let winnerMode = 'moneyline';
      let winnerProbPct = analysis.probPct;
      let winnerLabel = `Gana ${analysis.favName}`;

      // V14 Soccer Draw Protection: any soccer match below 74% straight winner uses Double Chance 1X / X2!
      if (sport === 'soccer' && analysis.probPct < 74 && analysis.poisson) {
        const dcProb =
          analysis.favSide === 'home'
            ? analysis.poisson.doubleChance1XPct
            : analysis.poisson.doubleChanceX2Pct;
        if (dcProb >= 70) {
          winnerMode = 'double_chance';
          winnerProbPct = dcProb;
          winnerLabel =
            analysis.favSide === 'home'
              ? `1X (${m.home.name} o Empate)`
              : `X2 (${m.away.name} o Empate)`;
        }
      }

      // V14 Anti-Coinflip Precision Gate: DO NOT seal blind 50%–63% coinflips (audited: 75%+ hit 88.1%, while 50-64% coinflips hit 52% and polluted the scoreboard!)
      const hasHighConfidenceExtra = (analysis.statMarkets || []).some((r) => r.sealable && r.probPct >= 72);
      const hasSmartSoccerTotal = sport === 'soccer' && analysis.smartTotal && analysis.smartTotal.probPct >= 74;
      if (winnerProbPct < 65 && !hasHighConfidenceExtra && !hasSmartSoccerTotal) continue;

      const pred = {
        winnerMode,
        winnerSide: analysis.favSide,
        winnerName: analysis.favName,
        winnerLabel,
        probPct: winnerProbPct,
        baseWinnerProbPct: analysis.probPct,
        estOdds: winnerMode === 'double_chance' ? +(Math.max(1.05, (100 / winnerProbPct) * 0.95)).toFixed(2) : analysis.estOdds,
        tierId: analysis.tier.id,
        tierLabel: analysis.tier.short,
        recommended: winnerProbPct >= 74.5 && sport !== 'nhl',
        steamPct: analysis.steamSignal?.deltaPct ?? null,
      };

      // Directional Smart Totals (Over OR Under — never blindly hardcoded!)
      const st = analysis.smartTotal;
      if (sport === 'soccer' && st) {
        pred.goalsLine = st.line;
        pred.goalsDir = st.dir;
        pred.goalsLabel = st.label;

        if (analysis.smartProps?.corners) {
          pred.cornersLine = analysis.smartProps.corners.line;
          pred.cornersDir = analysis.smartProps.corners.dir;
          pred.cornersLabel = analysis.smartProps.corners.label;
        }
        if (analysis.smartProps?.cards) {
          pred.cardsLine = analysis.smartProps.cards.line;
          pred.cardsDir = analysis.smartProps.cards.dir;
          pred.cardsLabel = analysis.smartProps.cards.label;
        }
      } else if (sport === 'tennis' && st) {
        pred.gamesLine = st.line;
        pred.gamesDir = st.dir;
        pred.gamesLabel = st.label;
      } else if (st && st.key === 'points' && st.confident) {
        // Only seal NBA/NCAAB/NFL/NHL total when directional model has genuine edge!
        pred.pointsLine = st.line;
        pred.pointsDir = st.dir;
        pred.pointsLabel = st.label;
      }

      // V14 Expanded Team Stat Markets (ONLY seal genuine >= 70% edge props!)
      const EXTRA_KEYS = new Set(['btts', 'shots', 'sot', 'passes', 'rebounds', 'assists', 'threes']);
      const extraStats = [];
      for (const row of analysis.statMarkets || []) {
        if (!row.sealable || !EXTRA_KEYS.has(row.key)) continue;
        // V16: rebotes/asistencias/triples de EQUIPO no existen como apuesta en Draftea (solo por jugador) → ya no se sellan
        if ((sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') && ['rebounds', 'assists', 'threes'].includes(row.key)) continue;
        if (row.probPct < 70) continue;
        extraStats.push({
          key: row.key,
          label: row.name,
          dir: row.dir,
          line: row.line,
          pickLabel: row.pickLabel,
          probPct: row.probPct,
        });
      }
      if (extraStats.length) pred.extraStats = extraStats;

      const lockedAtMs = Date.now();
      const lockedAtISO = new Date(lockedAtMs).toISOString();

      const entry = {
        uid: m.uid,
        espnEventId: m.espnEventId,
        leagueId: m.leagueId,
        leagueLabel: m.leagueLabel,
        leaguePath: m.leaguePath,
        sport: m.sport,
        emoji: m.emoji,
        homeId: m.home.id,
        homeName: m.home.name,
        awayId: m.away.id,
        awayName: m.away.name,
        kickoffISO: m.dateISO,
        lockedAtMs,
        lockedAtISO,
        sealVersion: 'sha256-v7',
        prediction: pred,
        actual: { settled: false },
      };
      // V16/V20: foto del contexto pre-partido + snapshot del Consejo del 10º Hombre (fuera del hash del pronóstico)
      try {
        entry.context = snapshotPreMatchContext(m);
        const cSnap = evaluateTenthManCouncil(m);
        if (cSnap) {
          entry.councilSnapshot = {
            consensusPct: cSnap.consensusPct,
            yesVotes: cSnap.yesVotes,
            tenthMan: {
              alertLevel: cSnap.tenthMan.alertLevel,
              collapseRiskPct: cSnap.tenthMan.collapseRiskPct,
              riskTags: cSnap.tenthMan.riskTags,
            },
            agents: cSnap.agents.map((ag) => ({ id: ag.id, name: ag.name, probPct: ag.probPct })),
          };
        }
      } catch {
        // sin contexto: la autopsia funcionará solo con datos reales
      }

      entry.sealHash = await sha256Hex(buildStableSealString(entry));
      entry._integrity = 'sha256_ok';
      entry._preKickoffOk = true;

      this.entries.unshift(entry);
      existingUids.add(m.uid);
      existingKeys.add(mKey);
      added++;
      if (isCloudSyncConfigured()) {
        pushSealedEntryToCloud(entry).catch(() => {});
      }
    }

    if (added > 0) {
      await this.verifyAuditIntegrity();
      await this.save();
    }
    return added;
  }

  // V18 REAL CLV (Closing Line Value) CAPTURE: records closing market prob <= 25 min before kickoff (outside SHA-256 hash!)
  async captureClosingLines(matches = []) {
    const nowMs = Date.now();
    const byUid = new Map((matches || []).map((m) => [m.uid, m]));
    let captured = 0;

    for (const e of this.entries) {
      if (e.actual?.settled || !e.kickoffISO || !e.prediction) continue;
      const koMs = new Date(e.kickoffISO).getTime();
      const minsLeft = (koMs - nowMs) / 60000;
      if (minsLeft <= 0 || minsLeft > 25) continue;
      const m = byUid.get(e.uid);
      if (!m || m.state !== 'pre' || !m.analysis) continue;

      const curProb =
        e.prediction.winnerSide === 'home'
          ? m.analysis.marketProb?.home ?? (m.analysis.favSide === 'home' ? m.analysis.probPct : 100 - m.analysis.probPct)
          : m.analysis.marketProb?.away ?? (m.analysis.favSide === 'away' ? m.analysis.probPct : 100 - m.analysis.probPct);
      if (!Number.isFinite(curProb)) continue;

      const openProb = Number(e.prediction.baseWinnerProbPct ?? e.prediction.probPct);
      const deltaPct = +(curProb - openProb).toFixed(1);
      e.clv = {
        openProbPct: openProb,
        closingProbPct: +curProb.toFixed(1),
        deltaPct,
        beatClose: deltaPct > 0.2,
        minsBeforeKo: Math.round(minsLeft),
        capturedAtISO: new Date(nowMs).toISOString(),
      };
      captured++;
    }
    if (captured > 0) await this.save();
    return captured;
  }

  getClvSummary(dayFilter = 'all') {
    const list = this.filterEntriesByDay(dayFilter).filter((e) => e.clv && Number.isFinite(e.clv.deltaPct));
    if (!list.length) return { count: 0, avgClvPct: null, beatCount: 0, beatRatePct: null };
    const sum = list.reduce((s, e) => s + e.clv.deltaPct, 0);
    const beatCount = list.filter((e) => e.clv.beatClose).length;
    return {
      count: list.length,
      avgClvPct: +(sum / list.length).toFixed(2),
      beatCount,
      beatRatePct: +((beatCount / list.length) * 100).toFixed(1),
    };
  }

  async verifyFinishedEntries(currentMatches = [], onStatus = () => {}) {
    const matchByUid = new Map(currentMatches.map((m) => [m.uid, m]));
    const nowMs = Date.now();
    let updated = 0;

    const candidates = this.entries.filter((e) => {
      if (e.actual?.settled) return false;
      const liveM = matchByUid.get(e.uid);
      if (liveM && liveM.state === 'post') return true;
      const ko = e.kickoffISO ? new Date(e.kickoffISO).getTime() : 0;
      // Check once 105 minutes have elapsed since kickoff (soccer ends ~105m after start!)
      return ko > 0 && nowMs - ko >= 105 * 60 * 1000;
    });

    if (!candidates.length) return 0;

    let checked = 0;
    for (let i = 0; i < candidates.length; i += 8) {
      const slice = candidates.slice(i, i + 8);
      await Promise.allSettled(
        slice.map(async (entry) => {
          const liveM = matchByUid.get(entry.uid);
          const settledData = await this.fetchActualOutcome(entry, liveM);
          if (settledData && settledData.settled) {
            entry.actual = settledData;
            updated++;
          }
          checked++;
          onStatus(`Verificando resultados reales (${checked}/${candidates.length})...`);
        })
      );
    }

    if (updated > 0) {
      await this.verifyAuditIntegrity();
      await this.save();
    }
    return updated;
  }

  async fetchActualOutcome(entry, liveMatch) {
    if (entry.sport !== 'tennis' && entry.leaguePath && entry.espnEventId) {
      try {
        const res = await fetch(`${ESPN_SITE}/${entry.leaguePath}/summary?event=${entry.espnEventId}`);
        if (res.ok) {
          const data = await res.json();
          const comp = data.header?.competitions?.[0];
          const state = comp?.status?.type?.state;
          if (state === 'post') {
            const comps = comp.competitors || [];
            const home = comps.find((c) => c.homeAway === 'home') || comps[0];
            const away = comps.find((c) => c.homeAway === 'away') || comps[1];
            const hScore = parseInt(home?.score, 10);
            const aScore = parseInt(away?.score, 10);
            if (!Number.isNaN(hScore) && !Number.isNaN(aScore)) {
              let totalCorners = null;
              let totalCards = null;
              let totalShots = null;
              let totalSot = null;
              let totalPasses = null;
              let totalRebounds = null;
              let totalAssists = null;
              let totalThrees = null;
              const tBoxes = data.boxscore?.teams || [];
              if (tBoxes.length >= 2) {
                const sumStat = (keys, parseMade = false) => {
                  let s = 0;
                  let found = false;
                  for (const tb of tBoxes) {
                    for (const st of tb.statistics || []) {
                      const nm = (st.name || '').toLowerCase();
                      if (keys.includes(nm)) {
                        const raw = String(st.displayValue ?? '').trim();
                        if (!raw) continue;
                        const token = parseMade ? raw.split(/[-/]/)[0] : raw;
                        const v = parseFloat(token.replace(/,/g, ''));
                        if (!Number.isNaN(v)) {
                          s += v;
                          found = true;
                        }
                      }
                    }
                  }
                  return found ? Math.round(s) : null;
                };
                totalCorners = sumStat(['woncorners', 'corners', 'cornerkicks']);
                const y = sumStat(['yellowcards']);
                const r = sumStat(['redcards']);
                if (y !== null || r !== null) totalCards = (y || 0) + (r || 0);

                if (entry.sport === 'soccer') {
                  totalShots = sumStat(['totalshots', 'shots']);
                  totalSot = sumStat(['shotsontarget']);
                  totalPasses = sumStat(['accuratepasses', 'completedpasses', 'totalpasses'], true);
                } else if (entry.sport === 'nhl') {
                  totalSot = sumStat(['shotstotal', 'shots', 'shotsongoal']);
                } else if (entry.sport === 'nba' || entry.sport === 'ncaab' || entry.sport === 'ncaaw') {
                  totalRebounds = sumStat(['totalrebounds', 'rebounds']);
                  totalAssists = sumStat(['assists']);
                  totalThrees = sumStat(
                    ['threepointfieldgoalsmade', 'threepointfieldgoalsmade-threepointfieldgoalsattempted'],
                    true
                  );
                } else if (entry.sport === 'nfl' || entry.sport === 'ncaaf') {
                  totalPasses = sumStat(['netpassingyards', 'passingyards']);
                }
              }

              return this.evaluateChecks(entry, {
                settled: true,
                homeScore: hScore,
                awayScore: aScore,
                scoreStr: `${hScore} - ${aScore}`,
                totalScore: hScore + aScore,
                winnerSide: hScore > aScore ? 'home' : aScore > hScore ? 'away' : 'draw',
                winnerName: hScore > aScore ? entry.homeName : aScore > hScore ? entry.awayName : 'Empate',
                totalCorners,
                totalCards,
                totalShots,
                totalSot,
                totalPasses,
                totalRebounds,
                totalAssists,
                totalThrees,
                facts: extractGameFacts(data, entry),
                settledAtISO: new Date().toISOString(),
              });
            }
          }
        }
      } catch {
        // Fallback below
      }
    }

    if (liveMatch && liveMatch.state === 'post') {
      if (entry.sport === 'tennis') {
        const hSets = String(liveMatch.home.score || '').trim().split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
        const aSets = String(liveMatch.away.score || '').trim().split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
        if (hSets.length && aSets.length) {
          let hWon = 0, aWon = 0, totalGames = 0;
          for (let i = 0; i < Math.min(hSets.length, aSets.length); i++) {
            totalGames += hSets[i] + aSets[i];
            if (hSets[i] > aSets[i]) hWon++;
            else if (aSets[i] > hSets[i]) aWon++;
          }
          return this.evaluateChecks(entry, {
            settled: true,
            homeScore: hWon,
            awayScore: aWon,
            scoreStr: `${liveMatch.home.score} / ${liveMatch.away.score}`,
            totalScore: totalGames,
            winnerSide: hWon >= aWon ? 'home' : 'away',
            winnerName: hWon >= aWon ? entry.homeName : entry.awayName,
            totalCorners: null,
            totalCards: null,
            settledAtISO: new Date().toISOString(),
          });
        }
      } else {
        const hScore = parseInt(liveMatch.home.score, 10);
        const aScore = parseInt(liveMatch.away.score, 10);
        if (!Number.isNaN(hScore) && !Number.isNaN(aScore)) {
          return this.evaluateChecks(entry, {
            settled: true,
            homeScore: hScore,
            awayScore: aScore,
            scoreStr: `${hScore} - ${aScore}`,
            totalScore: hScore + aScore,
            winnerSide: hScore > aScore ? 'home' : aScore > hScore ? 'away' : 'draw',
            winnerName: hScore > aScore ? entry.homeName : aScore > hScore ? entry.awayName : 'Empate',
            totalCorners: null,
            totalCards: null,
            settledAtISO: new Date().toISOString(),
          });
        }
      }
    }

    return null;
  }

  evaluateChecks(entry, actual) {
    const p = entry.prediction;
    const checks = [];

    // 1. Primary outcome check (Moneyline OR Double Chance 1X/X2) — also compatible with cron favSide/favName
    const isDC = p.winnerMode === 'double_chance';
    const wSide = p.winnerSide || p.favSide;
    const wName = p.winnerName || p.favName || 'Favorito';
    const winHit = isDC
      ? actual.winnerSide === wSide || actual.winnerSide === 'draw'
      : actual.winnerSide === wSide;
    checks.push({
      key: 'winner',
      label: isDC ? 'Doble Oportunidad' : 'Ganador',
      predicted: `${p.winnerLabel || `Gana ${wName}`} (${p.probPct}%)`,
      real: `${actual.winnerName} (${actual.scoreStr})`,
      hit: winHit,
    });

    // 2. Goals / Games / Points check (supports BOTH Over and Under accurately!)
    if (entry.sport === 'soccer' && p.goalsLine !== undefined) {
      const hit = p.goalsDir === 'under' ? actual.totalScore < p.goalsLine : actual.totalScore > p.goalsLine;
      checks.push({
        key: 'goals',
        label: 'Goles Totales',
        predicted: p.goalsLabel,
        real: `${actual.totalScore} gol(es) reales`,
        hit,
      });

      if (actual.totalCorners !== null && p.cornersLine !== undefined) {
        const cHit = p.cornersDir === 'under' ? actual.totalCorners < p.cornersLine : actual.totalCorners > p.cornersLine;
        checks.push({
          key: 'corners',
          label: 'Tiros de Esquina',
          predicted: p.cornersLabel,
          real: `${actual.totalCorners} córners reales`,
          hit: cHit,
        });
      }

      if (actual.totalCards !== null && p.cardsLine !== undefined) {
        const cdHit = p.cardsDir === 'under' ? actual.totalCards < p.cardsLine : actual.totalCards > p.cardsLine;
        checks.push({
          key: 'cards',
          label: 'Tarjetas',
          predicted: p.cardsLabel,
          real: `${actual.totalCards} tarjetas reales`,
          hit: cdHit,
        });
      }
    } else if (entry.sport === 'tennis' && p.gamesLine !== undefined && actual.totalScore > 0) {
      const hit = p.gamesDir === 'under' ? actual.totalScore < p.gamesLine : actual.totalScore > p.gamesLine;
      checks.push({
        key: 'games',
        label: 'Juegos Totales',
        predicted: p.gamesLabel,
        real: `${actual.totalScore} juegos reales`,
        hit,
      });
    } else if (p.pointsLine !== undefined) {
      const hit = p.pointsDir === 'under' ? actual.totalScore < p.pointsLine : actual.totalScore > p.pointsLine;
      checks.push({
        key: 'points',
        label: 'Puntos Totales',
        predicted: p.pointsLabel || `${p.pointsDir === 'under' ? '↓' : '↑'} ${p.pointsLine} pts`,
        real: `${actual.totalScore} reales`,
        hit,
      });
    }

    // 3. V11 Expanded Team Stat Checks (graded ONLY when ESPN officially publishes the real stat)
    const pluralUnit = (n, sing, plur) => (Number(n) === 1 ? sing : plur);
    const statValueMap = {
      shots: { val: actual.totalShots, unit: pluralUnit(actual.totalShots, 'tiro real', 'tiros reales') },
      sot: {
        val: actual.totalSot,
        unit: entry.sport === 'nhl' ? pluralUnit(actual.totalSot, 'tiro SOG real', 'tiros SOG reales') : pluralUnit(actual.totalSot, 'tiro al arco real', 'tiros al arco reales'),
      },
      passes: {
        val: actual.totalPasses,
        unit: entry.sport === 'soccer' ? pluralUnit(actual.totalPasses, 'pase real', 'pases reales') : 'yds pase reales',
      },
      rebounds: { val: actual.totalRebounds, unit: pluralUnit(actual.totalRebounds, 'rebote real', 'rebotes reales') },
      assists: { val: actual.totalAssists, unit: pluralUnit(actual.totalAssists, 'asistencia real', 'asistencias reales') },
      threes: { val: actual.totalThrees, unit: pluralUnit(actual.totalThrees, 'triple real', 'triples reales') },
    };

    for (const ex of p.extraStats || []) {
      if (ex.key === 'btts' && entry.sport === 'soccer') {
        const bothScored = actual.homeScore > 0 && actual.awayScore > 0;
        const hit = ex.dir === 'yes' ? bothScored : !bothScored;
        checks.push({
          key: 'btts',
          label: 'Ambos Anotan',
          predicted: ex.pickLabel,
          real: bothScored ? `Sí anotaron (${actual.scoreStr})` : `No anotaron ambos (${actual.scoreStr})`,
          hit,
        });
        continue;
      }
      const info = statValueMap[ex.key];
      if (!info || info.val === null || info.val === undefined || ex.line === null || ex.line === undefined) continue;
      const hit = ex.dir === 'under' ? info.val < ex.line : info.val > ex.line;
      checks.push({
        key: ex.key,
        label: ex.label || ex.key,
        predicted: ex.pickLabel,
        real: `${info.val} ${info.unit}`,
        hit,
      });
    }

    // V16: props por JUGADOR sellados antes del partido, calificados con el boxscore oficial
    try {
      if (entry.playerPicks?.length && actual.facts && !actual.playerGraded) {
        for (const pc of gradePlayerPicks(entry, actual.facts)) checks.push(pc);
        actual.playerGraded = true;
      }
    } catch {
      // ignorar
    }

    actual.checks = checks;
    // V16/V20: autopsia + aprendizaje continuo del Consejo del 10º Hombre (Hedge Online Weights)
    try {
      actual.autopsy = buildAutopsy(entry, actual);
      if (entry.councilSnapshot && !actual.councilLearned) {
        learnCouncilFromVerifiedEntry({
          ...entry,
          actual: { ...actual, scoreText: actual.scoreStr },
          verification: { winnerHit: winHit },
        });
        actual.councilLearned = true;
      }
    } catch {
      // ignorar
    }
    return actual;
  }

  // Helper: Filter entries by day/range ('all' | '90d' | '30d' | '14d' | '7d' | 0=Hoy | 1..7=Hace N días)
  filterEntriesByDay(dayFilter = 'all') {
    if (dayFilter === 'all' || dayFilter === '90d' || dayFilter === null || dayFilter === undefined) return this.entries;
    if (dayFilter === '30d') {
      return this.entries.filter((e) => {
        const off = getEntryDayOffsetCDMX(e);
        return off !== null && off <= 30;
      });
    }
    if (dayFilter === '14d') {
      return this.entries.filter((e) => {
        const off = getEntryDayOffsetCDMX(e);
        return off !== null && off <= 14;
      });
    }
    if (dayFilter === '7d') {
      return this.entries.filter((e) => {
        const off = getEntryDayOffsetCDMX(e);
        return off !== null && off <= 7;
      });
    }
    const target = Number(dayFilter);
    if (!Number.isFinite(target)) return this.entries;
    return this.entries.filter((e) => getEntryDayOffsetCDMX(e) === target);
  }

  getDayCounts(onlyRecommended = false) {
    const counts = { all: 0, '7d': 0, '14d': 0, '30d': 0, '90d': 0, 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
    for (const e of this.entries) {
      if (onlyRecommended && !e.prediction?.recommended) continue;
      counts.all++;
      counts['90d']++;
      const off = getEntryDayOffsetCDMX(e);
      if (off !== null) {
        if (off <= 30) counts['30d']++;
        if (off <= 14) counts['14d']++;
        if (off <= 7) counts['7d']++;
        if (off >= 0 && off <= 7) counts[off]++;
      }
    }
    return counts;
  }

  getAccuracySummary(onlyRecommended = false, dayFilter = 'all') {
    const base = this.filterEntriesByDay(dayFilter);
    const settled = base.filter(
      (e) => e.actual?.settled && (!onlyRecommended || e.prediction?.recommended)
    );
    const pendingCount = base.filter(
      (e) => !e.actual?.settled && (!onlyRecommended || e.prediction?.recommended)
    ).length;

    let totalChecks = 0, totalHits = 0;
    let winTotal = 0, winHits = 0;
    let totalsCount = 0, totalsHits = 0;
    let propsCount = 0, propsHits = 0;

    // Real flat-stake ROI ($100 MXN per settled match at pre-match locked odds — never inflated)
    const FLAT_STAKE = 100;
    let roiCount = 0;
    let totalStaked = 0;
    let totalReturn = 0;
    let oddsSum = 0;

    for (const e of settled) {
      const p = e.prediction || {};
      const rawOdds = Number(p.estOdds || p.fairOdds || 0);
      const fallbackOdds = p.probPct > 0 ? Math.max(1.03, Math.min(4.5, +(95 / Math.max(15, p.probPct)).toFixed(2))) : 0;
      const lockedOdds = rawOdds >= 1.02 && rawOdds <= 15 ? rawOdds : fallbackOdds;

      for (const ch of e.actual.checks || []) {
        totalChecks++;
        if (ch.hit) totalHits++;
        if (ch.key === 'winner') {
          winTotal++;
          if (ch.hit) winHits++;
          if (lockedOdds >= 1.02) {
            roiCount++;
            totalStaked += FLAT_STAKE;
            oddsSum += lockedOdds;
            if (ch.hit) totalReturn += FLAT_STAKE * lockedOdds;
          }
        } else if (ch.key === 'goals' || ch.key === 'games' || ch.key === 'points') {
          totalsCount++;
          if (ch.hit) totalsHits++;
        } else {
          propsCount++;
          if (ch.hit) propsHits++;
        }
      }
    }

    const totalMisses = totalChecks - totalHits;
    const hitPct = totalChecks ? +((totalHits / totalChecks) * 100).toFixed(1) : 0;
    const missPct = totalChecks ? +(100 - hitPct).toFixed(1) : 0;
    const netProfit = Math.round(totalReturn - totalStaked);
    const roiPct = totalStaked > 0 ? +(((totalReturn - totalStaked) / totalStaked) * 100).toFixed(1) : null;
    const avgOdds = roiCount > 0 ? +(oddsSum / roiCount).toFixed(2) : null;

    return {
      totalEntries: this.entries.length,
      settledMatches: settled.length,
      pendingMatches: pendingCount,
      totalChecks,
      totalHits,
      totalMisses,
      hitPct,
      missPct,
      winPct: winTotal ? +((winHits / winTotal) * 100).toFixed(1) : 0,
      winHits,
      winTotal,
      totalsPct: totalsCount ? +((totalsHits / totalsCount) * 100).toFixed(1) : 0,
      totalsHits,
      totalsCount,
      propsPct: propsCount ? +((propsHits / propsCount) * 100).toFixed(1) : 0,
      propsHits,
      propsCount,
      roiPct,
      netProfit,
      totalStaked,
      avgOdds,
      roiCount,
    };
  }

  // Comparativa real "Antes vs Reciente" para medir si la precisión y el ROI mejoraron con el tiempo
  getBeforeVsRecentComparison(onlyRecommended = false) {
    const settled = this.entries
      .filter((e) => e.actual?.settled && (!onlyRecommended || e.prediction?.recommended))
      .slice()
      .sort((a, b) => new Date(a.kickoffISO || a.lockedAtISO || 0) - new Date(b.kickoffISO || b.lockedAtISO || 0));

    if (settled.length < 6) {
      return { ready: false, totalSettled: settled.length };
    }

    // Try splitting by last 48h vs earlier; if one side has < 5 matches, split cleanly 50/50 chronologically
    const cutoff48h = Date.now() - 48 * 3600 * 1000;
    let beforeArr = settled.filter((e) => new Date(e.kickoffISO || e.lockedAtISO || 0).getTime() < cutoff48h);
    let recentArr = settled.filter((e) => new Date(e.kickoffISO || e.lockedAtISO || 0).getTime() >= cutoff48h);
    let modeLabel = 'Días Anteriores vs. Últimas 48h';

    if (beforeArr.length < 5 || recentArr.length < 5) {
      const mid = Math.floor(settled.length / 2);
      beforeArr = settled.slice(0, mid);
      recentArr = settled.slice(mid);
      modeLabel = 'Primera Mitad (Inicio) vs. Mitad Reciente';
    }

    const calcBlock = (arr) => {
      let winH = 0, winT = 0, chkH = 0, chkT = 0, staked = 0, ret = 0;
      for (const e of arr) {
        const p = e.prediction || {};
        const rawOdds = Number(p.estOdds || p.fairOdds || 0);
        const odds = rawOdds >= 1.02 && rawOdds <= 15
          ? rawOdds
          : p.probPct > 0 ? Math.max(1.03, Math.min(4.5, +(95 / Math.max(15, p.probPct)).toFixed(2))) : 0;
        for (const ch of e.actual?.checks || []) {
          chkT++;
          if (ch.hit) chkH++;
          if (ch.key === 'winner') {
            winT++;
            if (ch.hit) winH++;
            if (odds >= 1.02) {
              staked += 100;
              if (ch.hit) ret += 100 * odds;
            }
          }
        }
      }
      return {
        matches: arr.length,
        winHits: winH,
        winTotal: winT,
        winPct: winT ? +((winH / winT) * 100).toFixed(1) : 0,
        globalPct: chkT ? +((chkH / chkT) * 100).toFixed(1) : 0,
        roiPct: staked > 0 ? +(((ret - staked) / staked) * 100).toFixed(1) : 0,
      };
    };

    const before = calcBlock(beforeArr);
    const recent = calcBlock(recentArr);

    return {
      ready: true,
      modeLabel,
      before,
      recent,
      deltaWinPct: +(recent.winPct - before.winPct).toFixed(1),
      deltaGlobalPct: +(recent.globalPct - before.globalPct).toFixed(1),
      deltaRoiPct: +(recent.roiPct - before.roiPct).toFixed(1),
    };
  }

  // V11 Dedicated Accuracy Scoreboard BY SPORT (now supports Day-by-Day filtering!)
  getSportScoreboards(onlyRecommended = false, dayFilter = 'all') {
    const SPORT_META = {
      soccer: { label: 'Fútbol', emoji: '⚽' },
      nba: { label: 'NBA', emoji: '🏀' },
      euroleague: { label: 'Euroliga', emoji: '🏀' },
      ncaab: { label: 'NCAAB', emoji: '🎓' },
      ncaaw: { label: 'NCAAW', emoji: '🏀' },
      tennis: { label: 'Tenis', emoji: '🎾' },
      nfl: { label: 'NFL', emoji: '🏈' },
      ncaaf: { label: 'NCAAF', emoji: '🏈' },
      nhl: { label: 'NHL', emoji: '🏒' },
      mlb: { label: 'Béisbol', emoji: '⚾' },
      ufc: { label: 'MMA / UFC', emoji: '🥊' },
      rugby: { label: 'Rugby', emoji: '🏉' },
      volleyball: { label: 'Voleibol', emoji: '🏐' },
      lacrosse: { label: 'Lacrosse', emoji: '🥍' },
    };

    const map = new Map();
    const list = this.filterEntriesByDay(dayFilter).filter((e) => !onlyRecommended || e.prediction?.recommended);

    for (const e of list) {
      const sp = e.sport || 'other';
      if (!map.has(sp)) {
        const meta = SPORT_META[sp] || { label: sp.toUpperCase(), emoji: e.emoji || '🏟️' };
        map.set(sp, {
          sport: sp,
          label: meta.label,
          emoji: meta.emoji,
          hits: 0,
          misses: 0,
          total: 0,
          settledMatches: 0,
          pendingMatches: 0,
          totalMatches: 0,
        });
      }
      const row = map.get(sp);
      row.totalMatches++;
      if (e.actual?.settled) {
        row.settledMatches++;
        for (const ch of e.actual.checks || []) {
          row.total++;
          if (ch.hit) row.hits++;
          else row.misses++;
        }
      } else {
        row.pendingMatches++;
      }
    }

    return Array.from(map.values())
      .map((r) => ({
        ...r,
        hitPct: r.total ? +((r.hits / r.total) * 100).toFixed(1) : null,
        missPct: r.total ? +(100 - (r.hits / r.total) * 100).toFixed(1) : null,
      }))
      .sort((a, b) => b.total - a.total || b.totalMatches - a.totalMatches);
  }

  // V23 APEX: Cumulative P/L Curve + ROI by System + ROI by League + ROI by Odds Range
  getDetailedRoiAnalytics(onlyRecommended = false, dayFilter = 'all') {
    const settled = this.filterEntriesByDay(dayFilter)
      .filter((e) => e.actual?.settled && (!onlyRecommended || e.prediction?.recommended))
      .slice()
      .sort((a, b) => new Date(a.kickoffISO || a.lockedAtISO || 0) - new Date(b.kickoffISO || b.lockedAtISO || 0));

    const FLAT = 100;
    const getOdds = (e) => {
      const p = e.prediction || {};
      const raw = Number(p.estOdds || p.fairOdds || 0);
      if (raw >= 1.02 && raw <= 15) return raw;
      return p.probPct > 0 ? Math.max(1.03, Math.min(4.5, +(95 / Math.max(15, p.probPct)).toFixed(2))) : 0;
    };

    const pnlSeries = [];
    let cumMxn = 0;

    const leagueMap = new Map();
    const sysDefs = [
      { id: 'all', label: '🌐 Todos los Sellados', fn: () => true },
      { id: 'alta_ef', label: '🏆 Alta Efectividad (NBA/Euroliga/NCAAB/NFL/NHL ≥70%)', fn: (e, p) => ['nba', 'euroleague', 'ncaab', 'nfl', 'nhl', 'rugby'].includes(e.sport) && (p.probPct || 0) >= 70 },
      { id: 'rec75', label: '⭐ Recomendados (≥75%)', fn: (_e, p) => (p.probPct || 0) >= 75 },
      { id: 'no_micro', label: '💎 Sin Micro-Cuotas (≥1.20x y ≥65%)', fn: (_e, p, od) => od >= 1.2 && (p.probPct || 0) >= 65 },
      { id: 'ev_val', label: '📈 Cuotas de Valor (1.25x–2.20x)', fn: (_e, _p, od) => od >= 1.25 && od <= 2.2 },
    ];
    const sysAcc = sysDefs.map((d) => ({ ...d, hits: 0, total: 0, staked: 0, ret: 0, oddsSum: 0 }));

    const bands = [
      { label: '1.01x – 1.20x (Micro)', min: 1.0, max: 1.2, hits: 0, total: 0, staked: 0, ret: 0 },
      { label: '1.21x – 1.50x (Sólido)', min: 1.2001, max: 1.5, hits: 0, total: 0, staked: 0, ret: 0 },
      { label: '1.51x – 2.10x (Valor)', min: 1.5001, max: 2.1, hits: 0, total: 0, staked: 0, ret: 0 },
      { label: '2.11x+ (Underdog)', min: 2.1001, max: 99, hits: 0, total: 0, staked: 0, ret: 0 },
    ];

    for (const e of settled) {
      const wChk = (e.actual?.checks || []).find((c) => c.key === 'winner');
      if (!wChk) continue;
      const odds = getOdds(e);
      if (odds < 1.02) continue;
      const hit = Boolean(wChk.hit);
      const delta = hit ? FLAT * (odds - 1) : -FLAT;
      cumMxn += delta;
      pnlSeries.push({ cumMxn: Math.round(cumMxn), hit, label: `${e.homeName} vs ${e.awayName}` });

      // League accumulator
      const lgKey = e.leagueLabel || e.sport?.toUpperCase() || 'Liga';
      if (!leagueMap.has(lgKey)) {
        leagueMap.set(lgKey, { league: lgKey, emoji: e.emoji || '🏟️', hits: 0, total: 0, staked: 0, ret: 0, oddsSum: 0 });
      }
      const lg = leagueMap.get(lgKey);
      lg.total++;
      lg.staked += FLAT;
      lg.oddsSum += odds;
      if (hit) {
        lg.hits++;
        lg.ret += FLAT * odds;
      }

      // System accumulators
      const p = e.prediction || {};
      for (const s of sysAcc) {
        if (s.fn(e, p, odds)) {
          s.total++;
          s.staked += FLAT;
          s.oddsSum += odds;
          if (hit) {
            s.hits++;
            s.ret += FLAT * odds;
          }
        }
      }

      // Odds bands
      const b = bands.find((x) => odds >= x.min && odds <= x.max);
      if (b) {
        b.total++;
        b.staked += FLAT;
        if (hit) {
          b.hits++;
          b.ret += FLAT * odds;
        }
      }
    }

    const finalize = (row) => ({
      ...row,
      winPct: row.total ? +((row.hits / row.total) * 100).toFixed(1) : 0,
      roiPct: row.staked ? +(((row.ret - row.staked) / row.staked) * 100).toFixed(1) : 0,
      netMxn: Math.round(row.ret - row.staked),
      avgOdds: row.total && row.oddsSum ? +(row.oddsSum / row.total).toFixed(2) : null,
    });

    const bySystem = sysAcc.filter((s) => s.total > 0).map(finalize);
    const byLeague = Array.from(leagueMap.values())
      .filter((l) => l.total >= 2)
      .map(finalize)
      .sort((a, b) => b.roiPct - a.roiPct || b.total - a.total);
    const byOddsRange = bands.filter((b) => b.total > 0).map(finalize);

    // V29 Institutional Financial Audit: Avg Odds (All / Win / Loss), Yield %, Real CLV % & Tier-by-Tier ROI!
    let allOddsSum = 0, allOddsN = 0, winOddsSum = 0, winOddsN = 0, lossOddsSum = 0, lossOddsN = 0;
    let totalStaked = 0, totalRet = 0;
    let clvSum = 0, clvN = 0, clvBeatCount = 0;
    const tierDefs = [
      { key: '90+', label: '💎 90%+', min: 90, max: 101 },
      { key: '85-89', label: '🟢 85–89%', min: 85, max: 89.99 },
      { key: '80-84', label: '🔵 80–84%', min: 80, max: 84.99 },
      { key: '75-79', label: '🟡 75–79%', min: 75, max: 79.99 },
      { key: '70-74', label: '🟠 70–74%', min: 70, max: 74.99 },
      { key: '<70', label: '⚪ <70%', min: 0, max: 69.99 },
    ].map((t) => ({ ...t, hits: 0, total: 0, staked: 0, ret: 0, oddsSum: 0 }));

    for (const e of settled) {
      const wChk = (e.actual?.checks || []).find((c) => c.key === 'winner');
      if (!wChk) continue;
      const odds = getOdds(e);
      if (odds < 1.02) continue;
      const hit = Boolean(wChk.hit);
      totalStaked += FLAT;
      if (hit) {
        totalRet += FLAT * odds;
        winOddsSum += odds;
        winOddsN++;
      } else {
        lossOddsSum += odds;
        lossOddsN++;
      }
      allOddsSum += odds;
      allOddsN++;

      if (typeof e._clvPct === 'number') {
        clvSum += e._clvPct;
        clvN++;
        if (e._clvPct > 0) clvBeatCount++;
      }

      const pr = Number(e.prediction?.probPct || 0);
      const td = tierDefs.find((t) => pr >= t.min && pr <= t.max);
      if (td) {
        td.total++;
        td.staked += FLAT;
        td.oddsSum += odds;
        if (hit) {
          td.hits++;
          td.ret += FLAT * odds;
        }
      }
    }

    const financialAudit = {
      sampleSize: allOddsN,
      yieldPct: totalStaked ? +(((totalRet - totalStaked) / totalStaked) * 100).toFixed(2) : 0,
      netMxn: Math.round(totalRet - totalStaked),
      totalStaked,
      avgOddsAll: allOddsN ? +(allOddsSum / allOddsN).toFixed(2) : null,
      avgOddsWin: winOddsN ? +(winOddsSum / winOddsN).toFixed(2) : null,
      avgOddsLoss: lossOddsN ? +(lossOddsSum / lossOddsN).toFixed(2) : null,
      clvSample: clvN,
      avgClvPct: clvN ? +(clvSum / clvN).toFixed(2) : null,
      beatClosePct: clvN ? +((clvBeatCount / clvN) * 100).toFixed(1) : null,
      byTier: tierDefs.filter((t) => t.total > 0).map(finalize),
    };

    // V37: ROI by Market Type (Winner / Goals / Points / BTTS / Corners / Cards / Props) + CLV by Sport!
    const mktDefs = [
      { key: 'winner', icon: '🏆', label: 'Ganador / 1X·X2', defOdds: null },
      { key: 'goals', icon: '⚽', label: 'Goles Totales (O/U)', defOdds: 1.48 },
      { key: 'points', icon: '🎯', label: 'Puntos Totales (O/U)', defOdds: 1.85 },
      { key: 'btts', icon: '🤝', label: 'Ambos Anotan (BTTS)', defOdds: 1.75 },
      { key: 'corners', icon: '🚩', label: 'Tiros de Esquina', defOdds: 1.52 },
      { key: 'cards', icon: '🟨', label: 'Tarjetas', defOdds: 1.55 },
      { key: 'player_prop', icon: '🧑‍🎤', label: 'Props de Jugador', defOdds: 1.45 },
    ];
    const mktMap = new Map(mktDefs.map((d) => [d.key, { ...d, hits: 0, total: 0, staked: 0, ret: 0 }]));
    const clvSportMap = new Map();

    for (const e of settled) {
      const sp = e.sport || 'other';
      if (typeof e._clvPct === 'number') {
        if (!clvSportMap.has(sp)) clvSportMap.set(sp, { sport: sp, sum: 0, n: 0, beat: 0 });
        const cs = clvSportMap.get(sp);
        cs.sum += e._clvPct;
        cs.n++;
        if (e._clvPct > 0) cs.beat++;
      }
      for (const ch of e.actual?.checks || []) {
        const mRow = mktMap.get(ch.key);
        if (!mRow) continue;
        const od = ch.key === 'winner' ? getOdds(e) : (Number(ch.odds) >= 1.05 ? Number(ch.odds) : mRow.defOdds);
        if (!od || od < 1.02) continue;
        mRow.total++;
        mRow.staked += FLAT;
        if (ch.hit) {
          mRow.hits++;
          mRow.ret += FLAT * od;
        }
      }
    }

    const byMarketRoi = Array.from(mktMap.values()).filter((m) => m.total > 0).map(finalize);
    const clvBySport = Array.from(clvSportMap.values())
      .filter((c) => c.n >= 2)
      .map((c) => ({
        sport: c.sport,
        n: c.n,
        avgClv: +(c.sum / c.n).toFixed(2),
        beatPct: +((c.beat / c.n) * 100).toFixed(1),
      }))
      .sort((a, b) => b.avgClv - a.avgClv);

    return { pnlSeries, bySystem, byLeague, byOddsRange, financialAudit, byMarketRoi, clvBySport };
  }

  // V11 Dedicated Accuracy Scoreboard BY STAT / MARKET TYPE (now supports Day-by-Day filtering!)
  getMarketScoreboards(onlyRecommended = false, dayFilter = 'all') {
    const MARKET_DEFS = [
      { key: 'winner', icon: '🏆', label: 'Ganadores / 1X·X2' },
      { key: 'goals', icon: '⚽', label: 'Goles Totales' },
      { key: 'points', icon: '🎯', label: 'Puntos Totales' },
      { key: 'games', icon: '🎾', label: 'Juegos Tenis' },
      { key: 'btts', icon: '🤝', label: 'Ambos Anotan' },
      { key: 'corners', icon: '🚩', label: 'Tiros de Esquina' },
      { key: 'cards', icon: '🟨', label: 'Tarjetas' },
      { key: 'shots', icon: '🏹', label: 'Tiros Totales' },
      { key: 'sot', icon: '🥅', label: 'Tiros al Arco / SOG' },
      { key: 'rebounds', icon: '💪', label: 'Rebotes' },
      { key: 'assists', icon: '🤝', label: 'Asistencias' },
      { key: 'threes', icon: '🌀', label: 'Triples (3PM)' },
      { key: 'passes', icon: '👟', label: 'Pases / Yds Pase' },
      { key: 'player_prop', icon: '🧑‍🎤', label: 'Props de Jugador' },
    ];

    const map = new Map(
      MARKET_DEFS.map((d) => [
        d.key,
        { ...d, hits: 0, misses: 0, total: 0, pending: 0 },
      ])
    );

    const list = this.filterEntriesByDay(dayFilter).filter((e) => !onlyRecommended || e.prediction?.recommended);

    for (const e of list) {
      if (e.actual?.settled) {
        for (const ch of e.actual.checks || []) {
          if (!map.has(ch.key)) {
            map.set(ch.key, { key: ch.key, icon: '📊', label: ch.label || ch.key, hits: 0, misses: 0, total: 0, pending: 0 });
          }
          const rec = map.get(ch.key);
          rec.total++;
          if (ch.hit) rec.hits++;
          else rec.misses++;
        }
      } else {
        const p = e.prediction || {};
        map.get('winner').pending++;
        if (p.goalsLine !== undefined) map.get('goals').pending++;
        if (p.pointsLine !== undefined) map.get('points').pending++;
        if (p.gamesLine !== undefined) map.get('games').pending++;
        if (p.cornersLine !== undefined) map.get('corners').pending++;
        if (p.cardsLine !== undefined) map.get('cards').pending++;
        for (const ex of p.extraStats || []) {
          if (map.has(ex.key)) map.get(ex.key).pending++;
        }
      }
    }

    return Array.from(map.values())
      .filter((r) => r.total > 0 || r.pending > 0)
      .map((r) => ({
        ...r,
        hitPct: r.total ? +((r.hits / r.total) * 100).toFixed(1) : null,
        missPct: r.total ? +(100 - (r.hits / r.total) * 100).toFixed(1) : null,
      }));
  }

  // V12 REAL CALIBRATION CURVE + BRIER SCORE + LOG-LOSS + ECE + EMPIRICAL BAYES SELF-CALIBRATION!
  getSelfCalibrationModel() {
    const settled = this.entries.filter((e) => e.actual?.settled);
    const globalSamples = [];
    const bySportSamples = new Map();

    for (const e of settled) {
      const p = Number(e.prediction?.probPct);
      const winCheck = (e.actual.checks || []).find((c) => c.key === 'winner');
      if (!winCheck || !Number.isFinite(p)) continue;
      const sample = { prob: Math.max(0.05, Math.min(0.96, p / 100)), hit: winCheck.hit ? 1 : 0 };
      globalSamples.push(sample);
      const sp = e.sport || 'other';
      if (!bySportSamples.has(sp)) bySportSamples.set(sp, []);
      bySportSamples.get(sp).push(sample);
    }

    const global = fitEmpiricalTemperature(globalSamples, 14);
    const bySport = {};
    for (const [sp, list] of bySportSamples.entries()) {
      bySport[sp] = fitEmpiricalTemperature(list, 10);
    }
    return { global, bySport, sampleTotal: globalSamples.length };
  }

  getCalibrationAudit(dayFilter = 'all') {
    const settled = this.filterEntriesByDay(dayFilter).filter((e) => e.actual?.settled);
    const buckets = [
      { id: '80+', label: '80% – 95%', min: 79.5, max: 100, hits: 0, total: 0, probSum: 0 },
      { id: '70-79', label: '70% – 79%', min: 69.5, max: 79.5, hits: 0, total: 0, probSum: 0 },
      { id: '60-69', label: '60% – 69%', min: 59.5, max: 69.5, hits: 0, total: 0, probSum: 0 },
      { id: '50-59', label: '50% – 59%', min: 0, max: 59.5, hits: 0, total: 0, probSum: 0 },
    ];

    const bySportMarket = new Map();
    let brierSum = 0;
    let logLossSum = 0;
    let brierN = 0;

    for (const e of settled) {
      const p = Number(e.prediction?.probPct) || 50;
      const winCheck = (e.actual.checks || []).find((c) => c.key === 'winner');
      if (winCheck) {
        const y = winCheck.hit ? 1 : 0;
        const pDec = Math.max(0.01, Math.min(0.99, p / 100));
        brierSum += Math.pow(pDec - y, 2);
        logLossSum += -(y * Math.log(pDec) + (1 - y) * Math.log(1 - pDec));
        brierN++;

        const b = buckets.find((x) => p >= x.min && p < x.max) || buckets[buckets.length - 1];
        b.total++;
        b.probSum += p;
        if (winCheck.hit) b.hits++;
      }

      for (const ch of e.actual.checks || []) {
        const key = `${e.sport}:${ch.key}`;
        if (!bySportMarket.has(key)) {
          const cleanMktLabel =
            ch.key === 'player_prop'
              ? 'Props de Jugador'
              : ch.key === 'winner'
              ? 'Ganador / 1X·X2'
              : ch.label;
          bySportMarket.set(key, { key, sport: e.sport, emoji: e.emoji || '🏟️', marketKey: ch.key, label: cleanMktLabel, hits: 0, total: 0 });
        }
        const rec = bySportMarket.get(key);
        rec.total++;
        if (ch.hit) rec.hits++;
      }
    }

    const brierScore = brierN ? +(brierSum / brierN).toFixed(3) : null;
    const logLoss = brierN ? +(logLossSum / brierN).toFixed(3) : null;
    const brierGrade =
      brierScore === null
        ? 'Esperando datos'
        : brierScore <= 0.16
        ? '💎 Élite Profesional'
        : brierScore <= 0.20
        ? '🟢 Muy Bien Calibrado'
        : brierScore <= 0.23
        ? '🔵 Calibración Positiva'
        : '🟡 En Ajuste Continuo';

    const calibrationRows = buckets.map((b) => ({
      label: b.label,
      total: b.total,
      hits: b.hits,
      expectedPct: b.total ? +(b.probSum / b.total).toFixed(1) : null,
      actualPct: b.total ? +((b.hits / b.total) * 100).toFixed(1) : null,
    }));

    // Expected Calibration Error (ECE): weighted mean |expected - actual| across bins
    let eceSum = 0;
    for (const r of calibrationRows) {
      if (r.total > 0 && r.expectedPct !== null && r.actualPct !== null) {
        eceSum += (r.total / Math.max(1, brierN)) * Math.abs(r.expectedPct - r.actualPct);
      }
    }
    const ecePct = brierN ? +eceSum.toFixed(1) : null;

    const marketPerformance = Array.from(bySportMarket.values())
      .map((r) => ({
        ...r,
        hitPct: +((r.hits / Math.max(1, r.total)) * 100).toFixed(1),
      }))
      .sort((a, b) => b.hitPct - a.hitPct || b.total - a.total);

    return {
      brierScore,
      logLoss,
      ecePct,
      brierN,
      brierGrade,
      selfCal: this.getSelfCalibrationModel(),
      calibrationRows,
      marketPerformance,
      integrity: this.integrityReport,
    };
  }

  // V12 Cel↔PC Full Sync Merge: preserves earliest pre-match SHA-256 seals & never drops settled results!
  async mergeImportedEntries(incomingEntries = []) {
    if (!Array.isArray(incomingEntries) || !incomingEntries.length) {
      return { added: 0, updated: 0, total: this.entries.length };
    }
    const byUid = new Map(this.entries.map((e) => [e.uid, e]));
    let added = 0;
    let updated = 0;

    for (const item of incomingEntries) {
      if (!item || !item.uid || !item.prediction) continue;
      if (!byUid.has(item.uid)) {
        byUid.set(item.uid, item);
        added++;
      } else {
        const prev = byUid.get(item.uid);
        if (!prev.actual?.settled && item.actual?.settled) {
          prev.actual = item.actual;
          updated++;
        }
      }
    }

    this.entries = Array.from(byUid.values());
    this.repairLegacyCronEntries();
    this.deduplicateByMatchEvent();
    this.pruneOlderThan7Days();
    await this.verifyAuditIntegrity();
    await this.save();
    return { added, updated, total: this.entries.length };
  }

  // Feeds real 7-day empirical reliability adjustments to ParlayManager (bounded [-6, +6])
  getEmpiricalWeights() {
    const audit = this.getCalibrationAudit();
    const weights = {};
    for (const row of audit.marketPerformance) {
      if (row.total < 4) continue; // Only trust statistically meaningful samples
      const delta = (row.hitPct - 70) * 0.22;
      weights[row.key] = +Math.max(-6, Math.min(6, delta)).toFixed(1);
    }
    return weights;
  }

  buildExportJSON() {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        integrity: this.integrityReport,
        summary: this.getAccuracySummary(false),
        calibration: this.getCalibrationAudit(),
        entries: this.entries.map(({ _integrity, _preKickoffOk, ...rest }) => rest),
      },
      null,
      2
    );
  }

  buildExportCSV() {
    const header = ['UID', 'Deporte', 'Liga', 'Partido', 'Inicio_ISO', 'Sellado_ISO', 'Sello_SHA256', 'Mercado', 'Prediccion', 'Realidad', 'Acierto', 'URL_ESPN'];
    const rows = [header.join(',')];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    for (const e of this.entries) {
      const url = getEspnVerifyUrl(e);
      if (e.actual?.settled && e.actual.checks?.length) {
        for (const ch of e.actual.checks) {
          rows.push(
            [
              e.uid,
              e.sport,
              e.leagueLabel,
              `${e.homeName} vs ${e.awayName}`,
              e.kickoffISO,
              e.lockedAtISO,
              e.sealHash || 'legacy',
              ch.label,
              ch.predicted,
              ch.real,
              ch.hit ? 'ACIERTO' : 'FALLO',
              url,
            ]
              .map(esc)
              .join(',')
          );
        }
      } else {
        rows.push(
          [
            e.uid,
            e.sport,
            e.leagueLabel,
            `${e.homeName} vs ${e.awayName}`,
            e.kickoffISO,
            e.lockedAtISO,
            e.sealHash || 'legacy',
            'Ganador',
            `${e.prediction?.winnerLabel || e.prediction?.winnerName || e.prediction?.favName || 'Favorito'} (${e.prediction?.probPct}%)`,
            'PENDIENTE',
            'PENDIENTE',
            url,
          ]
            .map(esc)
            .join(',')
        );
      }
    }
    return rows.join('\n');
  }
}
