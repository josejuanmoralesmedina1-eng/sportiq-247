// SportIQ 24/7 v4 — Quant Dashboard Controller, Isolated 7-Day History, Draftea Booster Hub & Official/Commentator Intel

import { APP_CONFIG, LEAGUES, TIERS, SPORT_META, formatLocalDateShort } from './config.js';
import { applyDrafteaBooster, computeEVandKelly, expandQueryTokens, normalizeSearchText } from './math.js';
import { loadAllMatches } from './engine.js';
import { runFullMatchInvestigation, fetchDrafteaOfficialUpdates } from './deep.js';
import { ParlayManager, DRAFTEA_LIMITS, isNonBettableTeamTotal } from './parlay.js';
import { HistoryManager, getEspnVerifyUrl, getEntryDayOffsetCDMX } from './history.js';
import {
  runMultiImageOCR,
  parseTicketText,
  evaluateScannedLeg,
  auditTicketPortfolio,
} from './scanner.js';
import {
  computeMatchVisualProfile,
  renderRadarChartSvg,
  renderComparisonBarsHtml,
  buildPlayerTraitCard,
  renderPlayerH2HBlock,
  renderZoneHeatMapSvg,
} from './charts.js';
import { BankrollManager, AlertEngine } from './bankroll.js';
import { computeTennisSurfaceMarkovLab } from './specialized.js';
import { evaluateCustomPlayerLine, buildPlayerPickList, buildDrafteaPlayerCategories } from './props.js';
import {
  buildDrafteaStructuredMarkets,
  evaluateAdjustableLine,
  computeWhatIfAdjustment,
} from './draftea_markets.js';
import {
  LearningDossier,
  sealPlayerPicksForUpcoming,
  studyPastGames,
  resetStudyFlags,
} from './learning.js';
import {
  loadRealMoneyFlowBoard,
  fetchWhalesForMarket,
  formatUsdCompact,
} from './moneyflow.js';
import {
  getFavoriteTeams,
  toggleFavoriteTeam,
  matchHasFavoriteTeam,
  recordLocalOddsSnapshots,
  renderDroppingOddsSvg,
  buildGlobalPropsCheatSheet,
  buildQuickStreaksBoard,
  calculateAltLineProbability,
  calculateHedgePlan,
  analyzeParlaySgpCorrelations,
  getSavedModelProfiles,
  saveCustomModelProfile,
  deleteCustomModelProfile,
  backtestProfileOnHistory,
  loadTrackedTickets,
  addTrackedTicket,
  deleteTrackedTicket,
  evaluateTrackedTicketsLive,
  computeVirtualAndPikkitStats,
  renderHistoryPnlSvg,
  renderSoccerPitchFormationSvg,
  renderGoalMinutesChartHtml,
  buildNaturalEditorialSummary,
} from './apex_features.js';
// Local-only private lab guard (NEVER imports private_lab.js on Vercel/Netlify/public hosts!)
const isPrivateLabHost = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
const runLocalPrivateLabsIfAvailable = (matches) => {
  if (!isPrivateLabHost()) return;
  import('./private_lab.js')
    .then((mod) => mod.runPrivateLabsBackgroundCycle?.(matches))
    .catch(() => {});
};
import { getSavedOddsApiKey, syncPinnacleMultiBookConsensus } from './oddsapi.js';
import {
  lookupMatch3YearIntel,
  buildMatchTimelineHtml,
  buildBenchedStarterAlertHtml,
  buildExactScoresAndPeriodSplitsHtml,
  buildPeriodCheatSheet,
  buildHardMathAndH2HPanelHtml,
  mountMultiMarketDroppingOdds,
  buildContrarianClashes,
  calculateMiddleAndKeyNumbers,
  buildPersonalBankrollDiagnosisHtml,
  buildKellyAndMarketRoiHtml,
  backtestSlidersOn3YearSample,
  GLOBAL_MARKET_META,
  buildGlobalTeamMarketRows,
  scanGlobalPlayersAllSports,
  filterGlobalPlayerRowsByMarket,
} from './v37_intel.js';
import { fetchTacticalMatchIntel, renderTacticalMatchupPanel } from './tactical_sim.js';
import { runFiveMinuteLineupSweep } from './lineups.js';
import {
  evaluateTenthManCouncil,
  loadCouncilWeights,
  loadMatchExperience,
  getUserModelSliders,
  saveUserModelSliders,
  resetUserModelSliders,
  TOTAL_SPECIALIZED_AIS,
} from './council.js';
import { analyzeMatchBuzzNLP } from './buzz_nlp.js';
import { mountInjuryAndLast10Center, fetchSoccerMatchRealCornersCardsL10 } from './injury_lab.js';
import { getCloudConfig, saveCloudConfig, testSupabaseConnection, isCloudSyncConfigured } from './cloud_sync.js';
import {
  PRO_SYSTEMS,
  matchPassesProSystem,
  computeMispricedOpportunities,
} from './ev_scanner.js';

const parlay = new ParlayManager();
const history = new HistoryManager();
const bankroll = new BankrollManager();
const alerts = new AlertEngine();
const dossier = new LearningDossier();
let learningBusy = false;

const savedViewMode = localStorage.getItem('sportiq247_view_mode_v2');
const state = {
  view: 'matches', // 'live' | 'matches' | 'charts' | 'scanner' | 'history' | 'draftea'
  viewMode: ['compact', 'table', 'cards'].includes(savedViewMode) ? savedViewMode : 'compact', // Default: clean Draftea-style compact view!
  matches: [],
  day: 'all',
  timeSlot: 'all',
  sport: 'all',
  leagueId: 'all',
  tier: 'all',
  proSystem: 'all',
  globalMarket: 'all',
  globalMarketDir: 'all',
  globalMarketMin75: false,
  globalUnderStat: 'all',
  slidersKey: JSON.stringify(getUserModelSliders()),
  status: 'pre',
  query: '',
  loading: false,
  verifyingHistory: false,
  refreshIntervalSec: APP_CONFIG.refreshIntervalSec,
  countdown: APP_CONFIG.refreshIntervalSec,
  lastScanAt: null,
  drafteaLoaded: false,
  // Isolated history view filters
  histDay: 'all', // 'all' | '0' (Hoy) | '1' (Hace 1 día) ... '7' (Hace 7 días)
  histScope: 'all',
  histStatus: 'all',
  histSport: 'all',
  histMarket: 'all',
  histQuery: '',
  // Draftea Ticket Multi-Photo Scanner state
  scannerPhotoQueue: [], // Array<{ id, file, url }>
  scannedRawLegs: [],
  scannerBusy: false,
  // ScoreAI Charts Tab state
  chartsSport: 'all',
  chartsStatus: 'active',
  chartsQuery: '',
  chartsLimit: 24,
  chartsCache: new Map(), // uid -> deep investigation data
  // V15 Custom Multi-Sport Ticket Builder filter (empty Set = Todos los deportes)
  builderSports: new Set(),
  // V17 Real Money Flow & Whale Big-Gain Bettors state
  moneyData: null,
  moneyLoading: false,
  moneySport: 'all',
  moneyQuery: '',
  moneyMinGain: 1000,
};

// DOM References
const el = {
  btnViewLive: document.getElementById('btnViewLive'),
  btnViewMatches: document.getElementById('btnViewMatches'),
  btnViewCharts: document.getElementById('btnViewCharts'),
  btnViewScanner: document.getElementById('btnViewScanner'),
  btnViewHistory: document.getElementById('btnViewHistory'),
  btnViewMoney: document.getElementById('btnViewMoney'),
  btnViewContact: document.getElementById('btnViewContact'),
  btnViewDraftea: document.getElementById('btnViewDraftea'),
  liveNavBadge: document.getElementById('liveNavBadge'),
  upcomingNavBadge: document.getElementById('upcomingNavBadge'),
  historyNavBadge: document.getElementById('historyNavBadge'),
  dayFilters: document.getElementById('dayFilters'),
  timeSlotFilters: document.getElementById('timeSlotFilters'),
  modalLiveTicker: document.getElementById('modalLiveTicker'),
  radarView: document.getElementById('radarView'),
  chartsView: document.getElementById('chartsView'),
  scannerView: document.getElementById('scannerView'),
  historyView: document.getElementById('historyView'),
  moneyView: document.getElementById('moneyView'),
  contactView: document.getElementById('contactView'),
  drafteaView: document.getElementById('drafteaView'),
  moneyContent: document.getElementById('moneyContent'),
  moneySportFilter: document.getElementById('moneySportFilter'),
  moneyMinGainSelect: document.getElementById('moneyMinGainSelect'),
  moneySearchInput: document.getElementById('moneySearchInput'),
  // Charts DOM refs
  chartsStatusFilter: document.getElementById('chartsStatusFilter'),
  chartsSearchInput: document.getElementById('chartsSearchInput'),
  chartsCount: document.getElementById('chartsCount'),
  chartsList: document.getElementById('chartsList'),
  // Multi-Photo Scanner DOM refs
  ticketDropZone: document.getElementById('ticketDropZone'),
  ticketFileInput: document.getElementById('ticketFileInput'),
  photoQueueWrap: document.getElementById('photoQueueWrap'),
  photoQueueCount: document.getElementById('photoQueueCount'),
  photoQueueStrip: document.getElementById('photoQueueStrip'),
  btnAddMorePhotos: document.getElementById('btnAddMorePhotos'),
  btnSendPhotosOCR: document.getElementById('btnSendPhotosOCR'),
  sendPhotosLabel: document.getElementById('sendPhotosLabel'),
  btnClearPhotoQueue: document.getElementById('btnClearPhotoQueue'),
  ocrStatusBar: document.getElementById('ocrStatusBar'),
  ticketTextInput: document.getElementById('ticketTextInput'),
  scannerQuickSearch: document.getElementById('scannerQuickSearch'),
  scannerMatchesDatalist: document.getElementById('scannerMatchesDatalist'),
  scannerQuickMarket: document.getElementById('scannerQuickMarket'),
  btnScannerQuickAdd: document.getElementById('btnScannerQuickAdd'),
  scannerStakeInput: document.getElementById('scannerStakeInput'),
  btnAuditTicket: document.getElementById('btnAuditTicket'),
  btnClearScanner: document.getElementById('btnClearScanner'),
  btnLoadSampleTicket: document.getElementById('btnLoadSampleTicket'),
  scannerResults: document.getElementById('scannerResults'),
  clock: document.getElementById('clockDisplay'),
  countdown: document.getElementById('countdownDisplay'),
  refreshRateSelect: document.getElementById('refreshRateSelect'),
  scanBanner: document.getElementById('scanBanner'),
  scanSpinner: document.getElementById('scanSpinner'),
  scanMessage: document.getElementById('scanMessage'),
  scanMeta: document.getElementById('scanMeta'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpi90: document.getElementById('kpi90'),
  kpi85: document.getElementById('kpi85'),
  kpi80: document.getElementById('kpi80'),
  kpi75: document.getElementById('kpi75'),
  kpi70: document.getElementById('kpi70'),
  kpiTrap: document.getElementById('kpiTrap'),
  btnSportDropdown: document.getElementById('btnSportDropdown'),
  dropdownLabel: document.getElementById('dropdownLabel'),
  sportDropdownMenu: document.getElementById('sportDropdownMenu'),
  sportDropdownGrid: document.getElementById('sportDropdownGrid'),
  btnPickAllSports: document.getElementById('btnPickAllSports'),
  feedTitle: document.getElementById('feedTitle'),
  feedCount: document.getElementById('feedCount'),
  viewModeToggle: document.getElementById('viewModeToggle'),
  matchesContainer: document.getElementById('matchesContainer'),
  statusFilter: document.getElementById('statusFilter'),
  searchInput: document.getElementById('searchInput'),
  stakeInput: document.getElementById('stakeInput'),
  customLegsInput: document.getElementById('customLegsInput'),
  customModeSelect: document.getElementById('customModeSelect'),
  builderSportChips: document.getElementById('builderSportChips'),
  btnBuildCustomSafe: document.getElementById('btnBuildCustomSafe'),
  isolationNotice: document.getElementById('isolationNotice'),
  boosterActiveTag: document.getElementById('boosterActiveTag'),
  boostSummaryPill: document.getElementById('boostSummaryPill'),
  parlayGrade: document.getElementById('parlayGrade'),
  pmCount: document.getElementById('pmCount'),
  pmOdds: document.getElementById('pmOdds'),
  pmPayout: document.getElementById('pmPayout'),
  pmJointProb: document.getElementById('pmJointProb'),
  parlayWarnings: document.getElementById('parlayWarnings'),
  parlayLegs: document.getElementById('parlayLegs'),
  // History view refs
  histWinPct: document.getElementById('histWinPct'),
  histWinCount: document.getElementById('histWinCount'),
  histLossPct: document.getElementById('histLossPct'),
  histLossCount: document.getElementById('histLossCount'),
  histBarGreen: document.getElementById('histBarGreen'),
  histBarRed: document.getElementById('histBarRed'),
  histBarCaption: document.getElementById('histBarCaption'),
  histBreakWin: document.getElementById('histBreakWin'),
  histBreakWinSub: document.getElementById('histBreakWinSub'),
  histBreakRoi: document.getElementById('histBreakRoi'),
  histBreakRoiSub: document.getElementById('histBreakRoiSub'),
  histBreakTotals: document.getElementById('histBreakTotals'),
  histBreakTotalsSub: document.getElementById('histBreakTotalsSub'),
  histBreakProps: document.getElementById('histBreakProps'),
  histBreakPropsSub: document.getElementById('histBreakPropsSub'),
  histBreakSealed: document.getElementById('histBreakSealed'),
  histBreakSealedSub: document.getElementById('histBreakSealedSub'),
  histEvoSubtitle: document.getElementById('histEvoSubtitle'),
  histEvoGrid: document.getElementById('histEvoGrid'),
  histSportFilter: document.getElementById('histSportFilter'),
  histMarketFilter: document.getElementById('histMarketFilter'),
  histSearchInput: document.getElementById('histSearchInput'),
  histBySportBoards: document.getElementById('histBySportBoards'),
  histByMarketBoards: document.getElementById('histByMarketBoards'),
  btnResetHistSport: document.getElementById('btnResetHistSport'),
  btnResetHistMarket: document.getElementById('btnResetHistMarket'),
  histFeedCount: document.getElementById('histFeedCount'),
  historyList: document.getElementById('historyList'),
  cryptoAuditBar: document.getElementById('cryptoAuditBar'),
  cryptoStatusText: document.getElementById('cryptoStatusText'),
  brierScorePill: document.getElementById('brierScorePill'),
  selfCalStatusBar: document.getElementById('selfCalStatusBar'),
  calibrationTableWrap: document.getElementById('calibrationTableWrap'),
  marketPerfWrap: document.getElementById('marketPerfWrap'),
  // Draftea view refs
  calcProb: document.getElementById('calcProb'),
  calcOdds: document.getElementById('calcOdds'),
  calcBoost: document.getElementById('calcBoost'),
  calcBankroll: document.getElementById('calcBankroll'),
  calcResultBox: document.getElementById('calcResultBox'),
  drafteaUpdatesList: document.getElementById('drafteaUpdatesList'),
  // Modal & toast
  deepModal: document.getElementById('deepModal'),
  modalLeague: document.getElementById('modalLeague'),
  modalTitle: document.getElementById('modalTitle'),
  modalSub: document.getElementById('modalSub'),
  modalBody: document.getElementById('modalBody'),
  toast: document.getElementById('toast'),
};

function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.toast.classList.remove('show'), 3400);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBold(str) {
  return escapeHtml(str).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function formatOddsDisplay(odds) {
  if (!odds) return '0.00x';
  if (odds >= 1000) return `${odds.toLocaleString('es-MX', { maximumFractionDigits: 1 })}x`;
  return `${odds.toFixed(2)}x`;
}

// =========================================================================
// REAL-TIME COUNTDOWN & LIVE ELAPSED TIMER FORMATTERS
// =========================================================================
function formatDurationHMS(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hh = String(hrs).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return days > 0 ? `${days}d ${hh}h ${mm}m ${ss}s` : `${hh}h ${mm}m ${ss}s`;
}

function getTimerText(mode, isoStr) {
  const koMs = isoStr ? new Date(isoStr).getTime() : NaN;
  if (!Number.isFinite(koMs)) return mode === 'in' ? '⏱️ En juego' : '⏳ Por confirmar';
  const now = Date.now();
  if (mode === 'in') {
    const elapsed = Math.max(0, now - koMs);
    return `⏱️ Lleva: ${formatDurationHMS(elapsed)}`;
  }
  const diff = koMs - now;
  if (diff <= 0) return '🟢 ¡Iniciando ahora!';
  return `⏳ Falta: ${formatDurationHMS(diff)}`;
}

function updateAllLiveTimers() {
  document.querySelectorAll('[data-timer-iso]').forEach((node) => {
    const iso = node.dataset.timerIso;
    const mode = node.dataset.timerMode || 'pre';
    node.textContent = getTimerText(mode, iso);
  });
}

// =========================================================================
// ISOLATED 5-TAB VIEW SWITCHER (EN VIVO | PARTIDOS | ESCÁNER | HISTORIAL | BOOSTERS)
// =========================================================================
function setActiveView(view) {
  const normalized = view === 'radar' ? 'matches' : view;
  state.view = normalized;
  const isFeed = normalized === 'live' || normalized === 'matches';

  el.radarView.classList.toggle('hidden', !isFeed);
  if (el.chartsView) el.chartsView.classList.toggle('hidden', normalized !== 'charts');
  if (el.scannerView) el.scannerView.classList.toggle('hidden', normalized !== 'scanner');
  el.historyView.classList.toggle('hidden', normalized !== 'history');
  if (el.moneyView) el.moneyView.classList.toggle('hidden', normalized !== 'money');
  if (el.contactView) el.contactView.classList.toggle('hidden', normalized !== 'contact');
  el.drafteaView.classList.toggle('hidden', normalized !== 'draftea');

  el.btnViewLive.classList.toggle('active', normalized === 'live');
  el.btnViewMatches.classList.toggle('active', normalized === 'matches');
  if (el.btnViewCharts) el.btnViewCharts.classList.toggle('active', normalized === 'charts');
  if (el.btnViewScanner) el.btnViewScanner.classList.toggle('active', normalized === 'scanner');
  el.btnViewHistory.classList.toggle('active', normalized === 'history');
  if (el.btnViewMoney) el.btnViewMoney.classList.toggle('active', normalized === 'money');
  if (el.btnViewContact) el.btnViewContact.classList.toggle('active', normalized === 'contact');
  el.btnViewDraftea.classList.toggle('active', normalized === 'draftea');
  document.getElementById('btnBubbleMessages')?.classList.toggle('active', normalized === 'contact');

  // Sync mobile bottom navigation bar
  document.querySelectorAll('#mobileBottomNav .mbn-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mview === normalized);
  });
  const mFab = document.getElementById('btnMobileTicketFab');
  if (mFab) mFab.classList.toggle('hidden', !isFeed);
  document.getElementById('parlayColumnDrawer')?.classList.remove('mobile-open');
  document.body.classList.remove('mobile-drawer-open');

  // Hide day/status controls on pure Live tab since all live matches are happening right now
  if (el.dayFilters) el.dayFilters.classList.toggle('hidden', normalized === 'live');
  if (el.timeSlotFilters) el.timeSlotFilters.classList.toggle('hidden', normalized === 'live');
  if (el.statusFilter) el.statusFilter.classList.toggle('hidden', normalized === 'live');

  if (isFeed) {
    renderSportDropdownMenu();
    renderMatches();
  }
  if (normalized === 'charts') {
    renderChartsView();
  }
  if (normalized === 'scanner') {
    populateScannerDatalist();
    renderPhotoQueue();
    if (state.scannedRawLegs.length) renderScannerAuditResults();
  }
  if (normalized === 'history') renderHistoryView();
  if (normalized === 'money') {
    if (!state.moneyData) loadAndRenderMoneyFlow(false);
    else renderMoneyView();
  }
  if (normalized === 'draftea') {
    updateDrafteaCalculator();
    renderBankrollView();
    updateTennisMarkovLab();
    loadDrafteaNewsOnce();
  }
  updateAllLiveTimers();
}

// =========================================================================
// 24/7 CLOCK & REAL-TIME 1-SECOND MATCH TIMERS + AUTO-REFRESH
// =========================================================================
function startClockAndScheduler() {
  const tick = () => {
    const now = new Date();
    el.clock.textContent =
      new Intl.DateTimeFormat('es-MX', {
        timeZone: APP_CONFIG.timezone,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(now) + ' CDMX';

    // Tick every live elapsed clock and upcoming countdown timer smoothly every second!
    updateAllLiveTimers();

    if (!state.loading) {
      state.countdown--;
      if (state.countdown <= 0) {
        state.countdown = state.refreshIntervalSec;
        runScan(true);
      }
      const m = String(Math.floor(state.countdown / 60)).padStart(2, '0');
      const s = String(state.countdown % 60).padStart(2, '0');
      el.countdown.textContent = `${m}:${s}`;
    }
  };
  tick();
  setInterval(tick, 1000);
}

// =========================================================================
// MASTER LIVE SCANNER + STRICT ISOLATED PRE-MATCH SEALING
// =========================================================================
async function runScan(isAuto = false) {
  if (state.loading) return;
  state.loading = true;
  state.countdown = state.refreshIntervalSec;
  el.scanBanner.classList.remove('done');
  el.scanSpinner.classList.remove('hidden');
  el.scanMessage.textContent = isAuto
    ? 'Auto-escaneo 24/7 — actualizando 14 deportes, Fútbol Mundial (+6 días) y telemetría en vivo...'
    : 'Escaneando 14 deportes mundiales (Fútbol +6d, NBA, Euroliga, NCAAB/W, NFL/NCAAF, Tenis, NHL, Béisbol, MMA, Rugby, Voleibol y Lacrosse)...';

  // Instant warm-cache paint (< 4 min old) stored in sessionStorage (never steals localStorage quota from Mis Tickets!)
  if (!isAuto && !state.matches.length) {
    try {
      localStorage.removeItem('sportiq247_fast_cache_v26');
      const rawCache = sessionStorage.getItem('sportiq247_fast_cache_v27');
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (parsed?.ts && Date.now() - parsed.ts < 4 * 60 * 1000 && Array.isArray(parsed.matches) && parsed.matches.length) {
          state.matches = parsed.matches;
          renderSportDropdownMenu();
          updateKPIs();
          renderMatches();
        }
      }
    } catch {
      // Ignore cache error
    }
  }

  try {
    if (!history.loaded) await history.init();
    const selfCalModel = history.getSelfCalibrationModel();

    const { matches, leagueStats, quantMeta, fetchedAt } = await loadAllMatches(
      (progressMsg) => {
        el.scanMessage.textContent = progressMsg;
      },
      selfCalModel,
      (partial) => {
        if (!state.matches.length || partial.length > state.matches.length) {
          state.matches = partial;
          renderSportDropdownMenu();
          updateKPIs();
          renderMatches();
        }
      }
    );
    state.matches = matches;
    state.lastScanAt = fetchedAt;
    try {
      sessionStorage.setItem('sportiq247_fast_cache_v27', JSON.stringify({ ts: Date.now(), matches: matches.slice(0, 260) }));
    } catch {
      // Ignore quota error
    }

    const newlySealed = await history.lockUpcomingPredictions(matches);
    await history.captureClosingLines(matches); // V18: Captura CLV real <=25 min antes del kickoff
    const newlySettled = await history.verifyFinishedEntries(matches);
    updateHistoryBadge();
    runLearningCycle(false); // V16: estudia partidos terminados + sella props de jugador (sin bloquear)
    runLocalPrivateLabsIfAvailable(matches); // V17/V20: Laboratorios Privados Internos (100% locales)

    el.scanBanner.classList.add('done');
    el.scanSpinner.classList.add('hidden');
    const timeStr = new Intl.DateTimeFormat('es-MX', {
      timeZone: APP_CONFIG.timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(fetchedAt);

    const histNote =
      newlySealed > 0 || newlySettled > 0
        ? ` · 🔒 ${newlySealed} sellados · ✅ ${newlySettled} verificados`
        : '';
    const qNote = quantMeta
      ? ` · 📡 ${quantMeta.hydratedTeamsMatches} stats en vivo${quantMeta.steamMoves ? ` · 📈 ${quantMeta.steamMoves} mov. línea` : ''}`
      : '';
    const liveCntNow = matches.filter((m) => m.state === 'in').length;
    el.scanMessage.textContent = `✅ SportIQ En Vivo: ${matches.length} partidos activos (${liveCntNow} 🔴 EN VIVO · ${leagueStats.ok}/${leagueStats.total} ligas)${qNote}${histNote}`;
    el.scanMeta.textContent = `Última actualización: ${timeStr} CDMX`;
    const mbnDot = document.getElementById('mbnLiveDot');
    if (mbnDot) {
      mbnDot.textContent = String(liveCntNow);
      mbnDot.classList.toggle('hidden', liveCntNow <= 0);
    }

    // Kick off non-blocking Multi-Region Pre-Match Lineup Monitor for imminent games (<=90 min)!
    runLineupMonitor(false);

    // 24/7 Smart Alerts check (elite rocks >=85% +EV/Steam or trap alerts on active ticket)
    const firedAlerts = alerts.evaluateScanForAlerts(matches, new Set(parlay.legs.map((l) => l.uid)));
    if (firedAlerts.length) {
      showToast(`🔔 ${firedAlerts[0].title}: ${firedAlerts[0].body}`);
    }

    // Record local Dropping Odds snapshots & live-grade user's saved/practice tickets!
    recordLocalOddsSnapshots(matches);
    evaluateTrackedTicketsLive(matches, history.entries);
    if (typeof window.__siqRenderTrackedTickets === 'function') window.__siqRenderTrackedTickets();

    renderSportDropdownMenu();
    updateKPIs();
    renderMatches();
    renderParlay();
    populateScannerDatalist();
    if (state.view === 'scanner' && state.scannedRawLegs.length) renderScannerAuditResults();
    if (state.view === 'history') renderHistoryView();
  } catch (err) {
    el.scanSpinner.classList.add('hidden');
    el.scanMessage.textContent = `⚠️ Error parcial al conectar con los feeds (${err.message}). Reintentando en el próximo ciclo...`;
  } finally {
    state.loading = false;
  }
}

function updateHistoryBadge() {
  const validCount = history.entries.filter((e) => e && e.uid && e.prediction).length;
  el.historyNavBadge.textContent = validCount;
  const liveMatches = state.matches.filter((m) => m.state === 'in');
  const liveCnt = liveMatches.length;
  const preCnt = state.matches.filter((m) => m.state === 'pre').length;
  if (el.liveNavBadge) {
    el.liveNavBadge.textContent = liveCnt;
    el.liveNavBadge.classList.toggle('has-live', liveCnt > 0);
  }
  if (el.upcomingNavBadge) {
    el.upcomingNavBadge.textContent = preCnt;
  }

  // Draftea-style glowing red live indicator dot + count on EVERY sport pill with live matches!
  const liveBySport = {};
  for (const m of liveMatches) {
    if (m.sport === 'nba' && m.leagueId === 'nba-development') continue;
    liveBySport[m.sport] = (liveBySport[m.sport] || 0) + 1;
  }
  document.querySelectorAll('#sportFilters .pill').forEach((btn) => {
    const sp = btn.dataset.sport;
    const cnt = sp === 'all' ? liveCnt : (liveBySport[sp] || 0);
    btn.querySelector('.sport-live-dot')?.remove();
    btn.classList.toggle('has-live-sport', cnt > 0);
    if (cnt > 0) {
      const dot = document.createElement('span');
      dot.className = 'sport-live-dot';
      dot.textContent = cnt;
      dot.title = `${cnt} partido(s) EN VIVO ahora`;
      btn.appendChild(dot);
    }
  });
}

// =========================================================================
// SPORT & 33-LEAGUE DROPDOWN LIST
// =========================================================================
function setDropdownOpen(open) {
  el.sportDropdownMenu.classList.toggle('open', open);
  el.sportDropdownMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
  el.btnSportDropdown.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function updateDropdownTriggerLabel() {
  if (state.leagueId !== 'all') {
    const lg = LEAGUES.find((l) => l.id === state.leagueId);
    const dynMatch = !lg ? state.matches.find((m) => m.leagueId === state.leagueId) : null;
    const label = lg ? `${lg.emoji} ${lg.label}` : dynMatch ? `${dynMatch.emoji} ${dynMatch.leagueLabel}` : state.leagueId;
    el.dropdownLabel.innerHTML = `📂 Liga seleccionada: <strong>${escapeHtml(label)}</strong>`;
  } else if (state.sport !== 'all') {
    const sm = SPORT_META[state.sport];
    el.dropdownLabel.innerHTML = `📂 Deporte seleccionado: <strong>${sm.emoji} ${escapeHtml(sm.label)}</strong>`;
  } else {
    el.dropdownLabel.innerHTML = `📂 Lista de Deportes y Ligas Mundiales: <strong>🌐 Todos los Deportes</strong>`;
  }
}

function renderSportDropdownMenu() {
  const sportOrder = [
    'soccer',
    'nba',
    'euroleague',
    'ncaab',
    'ncaaw',
    'tennis',
    'nfl',
    'ncaaf',
    'nhl',
    'mlb',
    'ufc',
    'rugby',
    'volleyball',
    'lacrosse',
  ];
  const activePool = state.matches.filter((m) => {
    if (state.view === 'live') return m.state === 'in';
    if (m.state === 'in') return false;
    return state.day === 'all' ? true : m.dayKey === state.day;
  });

  const html = sportOrder
    .map((sp) => {
      const meta = SPORT_META[sp];
      const spMatches = activePool.filter((m) => m.sport === sp);
      const leaguesInSport = [...LEAGUES.filter((l) => l.sport === sp)];
      const knownIds = new Set(leaguesInSport.map((l) => l.id));

      // Include any extra worldwide leagues dynamically discovered via soccer/all that have active matches!
      for (const m of spMatches) {
        if (!knownIds.has(m.leagueId)) {
          knownIds.add(m.leagueId);
          leaguesInSport.push({ id: m.leagueId, sport: sp, label: m.leagueLabel, emoji: m.emoji });
        }
      }

      const leagueCounts = leaguesInSport
        .map((l) => ({
          ...l,
          count: spMatches.filter((m) => m.leagueId === l.id).length,
        }))
        .filter((l) => l.count > 0)
        .sort((a, b) => b.count - a.count);

      if (!leagueCounts.length) return '';

      return `
        <div class="dd-sport-col">
          <button class="dd-sport-btn" type="button" data-dd-sport="${sp}">
            <span>${meta.emoji} Todos de ${meta.label}</span>
            <span class="dd-count">${spMatches.length}</span>
          </button>
          <div class="dd-league-list">
            ${leagueCounts
              .map(
                (l) => `
              <button class="dd-league-btn ${state.leagueId === l.id ? 'active' : ''}" type="button" data-dd-league="${l.id}" data-dd-parent="${sp}">
                <span>${escapeHtml(l.label)}</span>
                <span class="dd-count">${l.count}</span>
              </button>`
              )
              .join('')}
          </div>
        </div>
      `;
    })
    .filter(Boolean)
    .join('');

  el.sportDropdownGrid.innerHTML = html;

  el.sportDropdownGrid.querySelectorAll('[data-dd-sport]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectSportOrLeague(btn.dataset.ddSport, 'all', true);
      setDropdownOpen(false);
    });
  });

  el.sportDropdownGrid.querySelectorAll('[data-dd-league]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectSportOrLeague(btn.dataset.ddParent, btn.dataset.ddLeague, true);
      setDropdownOpen(false);
    });
  });
}

function selectSportOrLeague(sport, leagueId = 'all', showAllMatchesOfSelection = false) {
  state.sport = sport;
  state.leagueId = leagueId;

  document.querySelectorAll('#sportFilters .pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.sport === sport);
  });

  if (showAllMatchesOfSelection && (sport !== 'all' || leagueId !== 'all')) {
    state.tier = 'all';
    document.querySelectorAll('#tierFilters .pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.tier === 'all');
    });
  }

  updateDropdownTriggerLabel();
  renderSportDropdownMenu();
  renderMatches();
}

// =========================================================================
// KPIs & INTELLIGENT FUZZY / ALIAS SEARCH FILTERING
// =========================================================================
function matchPassesTimeSlot(m, slot) {
  if (!slot || slot === 'all') return true;
  if (!m?.dateISO) return false;
  const ms = new Date(m.dateISO).getTime();
  if (!Number.isFinite(ms)) return false;
  if (slot === 'next2h') {
    const diff = ms - Date.now();
    return diff >= -15 * 60 * 1000 && diff <= 2 * 3600 * 1000;
  }
  // Exact local hour in America/Mexico_City (CDMX)
  let hr = null;
  try {
    const hStr = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      hour12: false,
      timeZone: APP_CONFIG.timezone || 'America/Mexico_City',
    }).format(new Date(ms));
    hr = parseInt(hStr, 10) % 24;
  } catch {
    hr = new Date(ms).getHours();
  }
  if (!Number.isFinite(hr)) return false;
  if (slot === 'before12') return hr < 12;
  if (slot === 'afternoon') return hr >= 12 && hr < 18;
  if (slot === 'night') return hr >= 18;
  return true;
}

function getActiveScopeMatches() {
  const isLiveTab = state.view === 'live';
  return state.matches.filter((m) => {
    // Strict tab separation: "Partidos en Vivo" = ONLY live ('in'); "Partidos" = NEVER live (!== 'in')
    if (isLiveTab) {
      if (m.state !== 'in') return false;
    } else {
      if (m.state === 'in') return false;
      if (state.day !== 'all' && m.dayKey !== state.day) return false;
      if (state.timeSlot !== 'all' && !matchPassesTimeSlot(m, state.timeSlot)) return false;
      if (state.status !== 'all' && m.state !== state.status) return false;
    }
    if (state.sport !== 'all') {
      if (m.sport !== state.sport) return false;
      // V35: Keep NBA pill strictly NBA (+ WNBA); G League remains accessible via League Dropdown or search
      if (state.sport === 'nba' && state.leagueId === 'all' && m.leagueId === 'nba-development') return false;
    }
    if (state.leagueId !== 'all' && m.leagueId !== state.leagueId) return false;
    return true;
  });
}

function getEffectiveProb(m) {
  return m.state === 'in' && m.analysis.liveIntel?.liveWinProbPct
    ? m.analysis.liveIntel.liveWinProbPct
    : m.analysis.probPct;
}

function updateKPIs() {
  const scope = getActiveScopeMatches();
  el.kpiTotal.textContent = scope.length;
  const subEl = document.getElementById('kpiTotalSub');
  if (subEl) subEl.textContent = state.view === 'live' ? 'En vivo ahora mismo' : 'Hoy · Mañana · Pasado · +3–6d';
  el.kpi90.textContent = scope.filter((m) => getEffectiveProb(m) >= 90).length;
  el.kpi85.textContent = scope.filter((m) => getEffectiveProb(m) >= 85 && getEffectiveProb(m) < 90).length;
  el.kpi80.textContent = scope.filter((m) => getEffectiveProb(m) >= 80 && getEffectiveProb(m) < 85).length;
  el.kpi75.textContent = scope.filter((m) => getEffectiveProb(m) >= 75 && getEffectiveProb(m) < 80).length;
  if (el.kpi70) el.kpi70.textContent = scope.filter((m) => getEffectiveProb(m) >= 70 && getEffectiveProb(m) < 75).length;
  el.kpiTrap.textContent = scope.filter((m) => getEffectiveProb(m) < 70).length;
}

function getFilteredMatches() {
  const tokens = expandQueryTokens(state.query);
  return getActiveScopeMatches().filter((m) => {
    const p = getEffectiveProb(m);
    if (state.tier === '90' && p < 90) return false;
    if (state.tier === '85' && p < 85) return false;
    if (state.tier === '80' && p < 80) return false;
    if (state.tier === '75plus' && p < 75) return false;
    if (state.tier === '70plus' && p < 70) return false;
    if (state.tier === 'evplus' && !m.analysis.ev?.isPositiveEV) return false;
    if (state.tier === 'trap' && p >= 70) return false;
    if (state.proSystem === 'favorites') {
      if (!matchHasFavoriteTeam(m)) return false;
    } else if (state.proSystem && state.proSystem !== 'all' && !matchPassesProSystem(m, state.proSystem, state.slidersKey)) {
      return false;
    }

    if (tokens.length) {
      const hay = m.analysis.searchIndex || '';
      for (const tok of tokens) {
        if (!hay.includes(tok)) return false;
      }
    }
    return true;
  });
}

// =========================================================================
// RENDER MATCHES GROUPED BY PROBABILITY BLOCKS
// =========================================================================
function handleToggleLeg(m) {
  const res = parlay.toggle(m, true);
  if (res.action === 'added') showToast(`✅ Agregado (${res.leg.probPct}%): ${res.leg.pick}`);
  else if (res.action === 'removed') showToast('🗑️ Quitado del ticket');
  else if (res.action === 'blocked_max_legs') {
    showToast(`🚫 Límite alcanzado: máximo ${DRAFTEA_LIMITS.maxLegs} patas por boleto.`);
  } else if (res.action === 'blocked_max_odds') {
    showToast(`🚫 Tope máximo alcanzado: esa pata llevaría el momio a ${formatOddsDisplay(res.projectedOdds)} (máx 25,000x).`);
  }
  renderMatches();
  renderParlay();
}

function renderGlobalMarketView(filteredList) {
  const mKey = state.globalMarket;
  const meta = GLOBAL_MARKET_META[mKey] || { label: mKey, icon: '📊', hasPlayers: false };
  const teamRows = meta.playersOnly
    ? []
    : buildGlobalTeamMarketRows(filteredList, mKey, {
        dirFilter: state.globalMarketDir,
        minProb: state.globalMarketMin75 ? 75 : 0,
      });

  el.feedTitle.textContent = `${meta.icon} ${meta.label} · Hoy → +6 días`;
  el.feedCount.textContent = meta.playersOnly
    ? `Escáner global de jugadores activos`
    : `${teamRows.length} selección(es) en ${filteredList.length} partido(s)`;

  const showDirBtns = ['goals', 'btts', 'points', 'shots', 'rebounds', 'threes', 'assists', 'combos'].includes(mKey);
  const ovLbl = mKey === 'btts' ? '✅ SÍ' : '↑ Más (Over)';
  const unLbl = mKey === 'btts' ? '🛡️ NO' : '↓ Menos (Seguros)';

  const underSubBar =
    mKey === 'unders'
      ? `<div class="v38-gm-subrow">
           <span style="font-size:11px;color:#94a3b8;font-weight:700">Estadística:</span>
           ${[
             ['all', '🌐 Todas'],
             ['sot_sh', '🥅 Tiros / Al Arco'],
             ['3pm', '🌀 Triples'],
             ['reb', '💪 Rebotes'],
             ['ast', '🤝 Asistencias'],
             ['pts', '🏀 Puntos'],
             ['combos', '🔥 Combos PRA'],
             ['saves', '🧤 Atajadas'],
           ]
             .map(
               ([k, lb]) =>
                 `<button type="button" class="pill ${state.globalUnderStat === k ? 'active' : ''}" data-gm-ustat="${k}">${lb}</button>`
             )
             .join('')}
         </div>`
      : '';

  const probCls = (p) => (p >= 80 ? 'p-hi' : p >= 70 ? 'p-mid' : p >= 60 ? 'p-warn' : 'p-low');

  const teamSectionHtml = !meta.playersOnly
    ? `
      <div class="v38-gm-section">
        <div class="v38-gm-sec-head">
          <strong>🏟️ Partidos del día hasta +6 días (${teamRows.length})</strong>
          <span>Ordenado de mayor a menor probabilidad</span>
        </div>
        ${
          teamRows.length
            ? `<div class="mt-table-scroll">
                 <table class="mt-table v38-gm-table">
                   <thead>
                     <tr>
                       <th>Partido / Día</th>
                       <th>Selección</th>
                       <th>Proyección</th>
                       <th>Prob. / Justa</th>
                       <th style="text-align:right">Acciones</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${teamRows
                       .slice(0, 120)
                       .map((r, idx) => {
                         const inTk = parlay.has(r.uid);
                         return `
                           <tr>
                             <td>
                               <strong>${r.emoji} ${escapeHtml(r.matchup)}</strong>
                               <div style="font-size:10.5px;color:#94a3b8">${escapeHtml(r.leagueLabel)} · <span style="color:#7dd3fc">${escapeHtml(r.when)}</span></div>
                             </td>
                             <td class="mt-pick-strong">${escapeHtml(r.pick)}</td>
                             <td>
                               <div style="font-size:11.5px;color:#e2e8f0">${escapeHtml(r.projection)}</div>
                               <div style="font-size:10.5px;color:#94a3b8">${escapeHtml(r.detail)}</div>
                             </td>
                             <td>
                               <span class="mt-prob-badge ${probCls(r.probPct)}">${r.probPct}%</span>
                               <div style="font-size:10px;color:#94a3b8;font-family:'JetBrains Mono',monospace">~${r.fairOdds}x</div>
                             </td>
                             <td style="text-align:right;white-space:nowrap">
                               <button type="button" class="mt-add-btn ${inTk ? 'added' : ''}" data-gm-add-team="${idx}">${inTk ? '✅ Ticket' : '➕ Ticket'}</button>
                               <button type="button" class="mt-add-btn" data-gm-open="${escapeHtml(r.matchUid)}" title="Abrir partido">🔍</button>
                             </td>
                           </tr>`;
                       })
                       .join('')}
                   </tbody>
                 </table>
               </div>`
            : `<div class="empty-state" style="padding:22px"><p>No hay partidos para <strong>${escapeHtml(meta.label)}</strong> con los filtros actuales (prueba cambiar a <strong>🌐 Todos los Deportes</strong> o quitar el filtro ≥75%).</p></div>`
        }
      </div>`
    : '';

  const playerSectionHtml = meta.hasPlayers
    ? `<div class="v38-gm-section" id="v38GlobalPlayersSection">
         <div class="v38-gm-sec-head">
           <strong>${mKey === 'unders' ? '🛡️ Jugadores con Bajo Volumen Real — MENOS Seguros (L10/L20 Oficial ESPN)' : `🧑‍🎤 Jugadores en ${escapeHtml(meta.label)} (Más y Menos Seguros)`}</strong>
           <button type="button" class="btn btn-ghost btn-sm" id="btnRefreshGlobalPlayers">🔄 Re-escanear Jugadores</button>
         </div>
         <div id="v38GlobalPlayersMount" style="font-size:12px;color:#7dd3fc;padding:12px 0">⏳ Analizando historiales reales de jugadores (Hoy → +6 días)...</div>
       </div>`
    : '';

  el.matchesContainer.innerHTML = `
    <div class="v38-gm-board">
      <div class="v38-gm-topbar">
        <div>
          <strong style="font-size:14.5px;color:#f8fafc">${meta.icon} ${escapeHtml(meta.label)}</strong>
          <div style="font-size:11.5px;color:#94a3b8">Vista global desde Hoy hasta +6 días · respeta tus filtros de día, horario, deporte y búsqueda</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          ${
            showDirBtns
              ? `<button type="button" class="pill ${state.globalMarketDir === 'all' ? 'active' : ''}" data-gm-dir="all">Todos</button>
                 <button type="button" class="pill ${state.globalMarketDir === 'over' ? 'active' : ''}" data-gm-dir="over">${ovLbl}</button>
                 <button type="button" class="pill ${state.globalMarketDir === 'under' ? 'active' : ''}" data-gm-dir="under">${unLbl}</button>`
              : ''
          }
          <button type="button" class="pill ${state.globalMarketMin75 ? 'active' : ''}" id="btnGmMin75">✅ Solo ≥75%</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btnGmBackMatches">✕ Volver a Partidos</button>
        </div>
      </div>
      ${underSubBar}
      ${mKey === 'unders' ? playerSectionHtml : `${teamSectionHtml}${playerSectionHtml}`}
    </div>
  `;

  el.matchesContainer.querySelectorAll('[data-gm-dir]').forEach((b) => {
    b.addEventListener('click', () => {
      state.globalMarketDir = b.dataset.gmDir || 'all';
      renderMatches();
    });
  });
  el.matchesContainer.querySelectorAll('[data-gm-ustat]').forEach((b) => {
    b.addEventListener('click', () => {
      state.globalUnderStat = b.dataset.gmUstat || 'all';
      renderMatches();
    });
  });
  el.matchesContainer.querySelector('#btnGmMin75')?.addEventListener('click', () => {
    state.globalMarketMin75 = !state.globalMarketMin75;
    renderMatches();
  });
  el.matchesContainer.querySelector('#btnGmBackMatches')?.addEventListener('click', () => {
    state.globalMarket = 'all';
    document.querySelectorAll('#globalMarketPills [data-gmarket]').forEach((b) => b.classList.toggle('active', b.dataset.gmarket === 'all'));
    renderMatches();
  });
  el.matchesContainer.querySelectorAll('[data-gm-open]').forEach((b) => {
    b.addEventListener('click', () => {
      const m = state.matches.find((x) => x.uid === b.dataset.gmOpen);
      if (m) openDeepModal(m);
    });
  });
  el.matchesContainer.querySelectorAll('[data-gm-add-team]').forEach((b) => {
    b.addEventListener('click', () => {
      const r = teamRows[Number(b.dataset.gmAddTeam)];
      if (!r?.matchRef) return;
      const res = parlay.toggleCustomLeg(r.matchRef, {
        uid: r.uid,
        pick: r.pick,
        marketType: r.marketType,
        dir: r.dir,
        probPct: r.probPct,
        emoji: r.emoji,
      });
      if (res.action === 'added') showToast(`✅ Agregado (${res.leg.probPct}%): ${res.leg.pick}`);
      else if (res.action === 'removed') showToast('🗑️ Quitado del ticket');
      renderMatches();
      renderParlay();
    });
  });

  if (meta.hasPlayers) {
    const mountPlayers = async (forceRefresh = false) => {
      const pMount = document.getElementById('v38GlobalPlayersMount');
      if (!pMount) return;
      const board = await scanGlobalPlayersAllSports(state.matches, {
        forceRefresh,
        onProgress: (d, tot) => {
          const elNow = document.getElementById('v38GlobalPlayersMount');
          if (elNow && state.globalMarket === mKey) {
            elNow.innerHTML = `⏳ Analizando jugadores titulares y bajo volumen (${d}/${tot} partidos · Hoy → +6 días)...`;
          }
        },
      });
      if (!pMount.isConnected || state.globalMarket !== mKey) return;

      const allowedUids = new Set(filteredList.map((m) => m.uid));
      let pRows = filterGlobalPlayerRowsByMarket(board, mKey, {
        dirFilter: mKey === 'unders' ? 'under' : state.globalMarketDir,
        allowedMatchUids: allowedUids.size ? allowedUids : null,
        sportFilter: state.sport,
        queryNorm: normalizeSearchText(state.query),
      });

      if (mKey === 'unders' && state.globalUnderStat !== 'all') {
        const sub = state.globalUnderStat;
        pRows = pRows.filter((r) => {
          const sk = String(r.statKey || '').toLowerCase();
          const ck = String(r.catKey || '').toLowerCase();
          if (sub === 'sot_sh') return sk === 'st' || sk === 'sh' || sk === 'sog' || ck === 'sot' || ck === 'shots';
          if (sub === '3pm') return sk === '3pm';
          if (sub === 'reb') return sk === 'reb';
          if (sub === 'ast') return sk === 'ast';
          if (sub === 'pts') return sk === 'pts';
          if (sub === 'combos') return ['pra', 'pr', 'pa', 'ra'].includes(sk) || ck === 'combos';
          if (sub === 'saves') return sk === 'sv' || ck === 'saves';
          return true;
        });
      }
      if (state.globalMarketMin75) {
        pRows = pRows.filter((r) => r.probPct >= 75);
      }

      if (mKey === 'unders') {
        el.feedCount.textContent = `${pRows.length} jugador(es) MENOS seguros encontrados`;
      }

      if (!pRows.length) {
        pMount.innerHTML = `<div class="empty-state" style="padding:18px"><p>No se encontraron jugadores para este filtro exacto en los partidos escaneados (prueba cambiar deporte a <strong>🌐 Todos</strong> o pulsar <strong>🔄 Re-escanear</strong>).</p></div>`;
        return;
      }

      pMount.innerHTML = `
        <div class="mt-table-scroll">
          <table class="mt-table v38-gm-table">
            <thead>
              <tr>
                <th>Jugador / Partido</th>
                <th>Selección (Más / Menos)</th>
                <th>Racha L10 &amp; Motivo</th>
                <th>Prob.</th>
                <th style="text-align:right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${pRows
                .map((r, idx) => {
                  const inTk = parlay.has(r.uid);
                  const isUn = r.dir === 'under';
                  const when = r.dayOffset === 0 ? `Hoy ${r.timeLocal || ''}` : r.dayOffset === 1 ? `Mañana ${r.timeLocal || ''}` : `${r.dateShort || ''} ${r.timeLocal || ''}`;
                  return `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:8px">
                          ${r.headshot ? `<img src="${escapeHtml(r.headshot)}" alt="" class="v38-pl-img" onerror="this.remove()" />` : ''}
                          <div>
                            <strong>${escapeHtml(r.playerName)}</strong>${r.pos ? ` <small style="color:#a78bfa">${escapeHtml(r.pos)}</small>` : ''}
                            <div style="font-size:10.5px;color:#94a3b8">${r.emoji} ${escapeHtml(r.matchLabel)} · <span style="color:#7dd3fc">${escapeHtml(when.trim())}</span></div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span class="v38-pick-pill ${isUn ? 'is-under' : 'is-over'}">${escapeHtml(r.btnTop)} ${escapeHtml(r.statLabel)}</span>
                        <div style="font-size:10.5px;color:#94a3b8;margin-top:2px">Prom. real: <strong>${r.avg}</strong> · Cuota ${escapeHtml(r.estOdds)}</div>
                      </td>
                      <td>
                        <div style="font-family:'JetBrains Mono',monospace;font-size:11.5px;color:${isUn ? '#7dd3fc' : '#6ee7b7'};font-weight:800">${escapeHtml(r.hitTxt)}</div>
                        <div style="font-size:10.5px;color:#cbd5e1">${escapeHtml(r.reason || '')}</div>
                      </td>
                      <td><span class="mt-prob-badge ${probCls(r.probPct)}">${r.probPct}%</span></td>
                      <td style="text-align:right;white-space:nowrap">
                        <button type="button" class="mt-add-btn ${inTk ? 'added' : ''}" data-gm-add-pl="${idx}">${inTk ? '✅ Ticket' : '➕ Ticket'}</button>
                        <button type="button" class="mt-add-btn" data-gm-open-pl="${escapeHtml(r.matchUid)}" title="Abrir partido">🔍</button>
                      </td>
                    </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      pMount.querySelectorAll('[data-gm-open-pl]').forEach((b) => {
        b.addEventListener('click', () => {
          const m = state.matches.find((x) => x.uid === b.dataset.gmOpenPl);
          if (m) openDeepModal(m);
        });
      });
      pMount.querySelectorAll('[data-gm-add-pl]').forEach((b) => {
        b.addEventListener('click', () => {
          const r = pRows[Number(b.dataset.gmAddPl)];
          if (!r?.matchRef) return;
          const res = parlay.toggleCustomLeg(r.matchRef, {
            uid: r.uid,
            pick: r.pickLabel,
            marketType: 'player_prop',
            dir: r.dir,
            probPct: r.probPct,
            emoji: r.emoji,
          });
          if (res.action === 'added') showToast(`✅ Agregado (${res.leg.probPct}%): ${res.leg.pick}`);
          else if (res.action === 'removed') showToast('🗑️ Quitado del ticket');
          mountPlayers(false);
          renderParlay();
        });
      });
    };

    el.matchesContainer.querySelector('#btnRefreshGlobalPlayers')?.addEventListener('click', () => mountPlayers(true));
    mountPlayers(false);
  }
}

function renderMatches() {
  updateKPIs();
  const list = getFilteredMatches();
  if (state.globalMarket && state.globalMarket !== 'all') {
    renderGlobalMarketView(list);
    return;
  }
  const lgObj = state.leagueId !== 'all' ? LEAGUES.find((l) => l.id === state.leagueId) : null;
  const titleLabel = lgObj ? `${lgObj.emoji} ${lgObj.label}` : SPORT_META[state.sport]?.label || 'Todos';
  const statusHeading =
    state.view === 'live' || state.status === 'in'
      ? `🔴 Partidos en Vivo · ${titleLabel}`
      : state.status === 'post'
      ? `🏁 Partidos (Finalizados) · ${titleLabel}`
      : state.status === 'all'
      ? `📅 Todos los Partidos · ${titleLabel}`
      : `📅 Partidos (Próximos) · ${titleLabel}`;
  el.feedTitle.textContent = statusHeading;
  el.feedCount.textContent = `${list.length} partido(s) mostrados`;

  if (!list.length) {
    const emptyMsg =
      state.view === 'live'
        ? `<div style="font-size:32px">📺</div><p><strong>No hay partidos jugándose en vivo con este filtro justo ahora.</strong></p><p style="font-size:12.5px">Revisa la pestaña <strong>📅 Partidos</strong> arriba para ver cuánto falta en el cronómetro para los próximos juegos.</p>`
        : `<div style="font-size:32px">🔍</div><p><strong>No hay partidos con este filtro ahora mismo.</strong></p><p style="font-size:12.5px">Prueba cambiar a <strong>🌐 Todos los Juegos</strong> o abre <strong>📂 Lista de Deportes y 33 Ligas</strong> arriba.</p>`;
    el.matchesContainer.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
    return;
  }

  const groups = new Map();
  for (const t of TIERS) groups.set(t.id, []);
  const sortedList = [...list].sort((a, b) => getEffectiveProb(b) - getEffectiveProb(a));
  for (const m of sortedList) {
    const effP = getEffectiveProb(m);
    const bucketTier = TIERS.find((t) => effP >= t.min) || TIERS[TIERS.length - 1];
    groups.get(bucketTier.id).push(m);
  }

  let html = '';
  for (const t of TIERS) {
    const bucket = groups.get(t.id);
    if (!bucket.length) continue;
    html += `
      <div class="tier-section">
        <div class="tier-section-title" style="color:${t.color}">
          <span>${t.label}</span>
          <span style="opacity:.65;font-size:12px">(${bucket.length})</span>
        </div>
        ${
          state.viewMode === 'table'
            ? `<div class="tier-list-table">${bucket.map(renderMatchTableCard).join('')}</div>`
            : state.viewMode === 'cards'
            ? `<div class="tier-grid">${bucket.map(renderMatchCard).join('')}</div>`
            : `<div class="tier-list-compact">${bucket.map(renderCompactMatchCard).join('')}</div>`
        }
      </div>
    `;
  }

  el.matchesContainer.innerHTML = html;

  el.matchesContainer.querySelectorAll('[data-action="deep"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="toggle-leg"]') || e.target.closest('[data-action="toggle-stat-leg"]')) return;
      const m = state.matches.find((x) => x.uid === btn.dataset.uid);
      if (m) openDeepModal(m);
    });
  });

  el.matchesContainer.querySelectorAll('[data-action="toggle-leg"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const m = state.matches.find((x) => x.uid === btn.dataset.uid);
      if (m) handleToggleLeg(m);
    });
  });

  el.matchesContainer.querySelectorAll('[data-action="toggle-stat-leg"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = state.matches.find((x) => x.uid === btn.dataset.uid);
      const statKey = btn.dataset.statKey;
      const row = m?.analysis?.statMarkets?.find((r) => r.key === statKey);
      if (!m || !row) return;
      const res = parlay.toggleStatMarket(m, row);
      if (res.action === 'added') showToast(`✅ Agregado (${res.leg.probPct}%): ${res.leg.pick}`);
      else if (res.action === 'removed') showToast('🗑️ Estadística quitada del ticket');
      else if (res.action === 'blocked_max_legs') showToast(`🚫 Límite alcanzado: máximo ${DRAFTEA_LIMITS.maxLegs} patas.`);
      else if (res.action === 'blocked_max_odds') showToast(`🚫 Tope máximo alcanzado (${formatOddsDisplay(res.projectedOdds)}).`);
      renderMatches();
      renderParlay();
    });
  });
}

function renderFormDots(formStr) {
  if (!formStr) return '';
  const chars = String(formStr).toUpperCase().replace(/[^WLD]/g, '').slice(-5).split('');
  if (!chars.length) return '';
  return `<span class="form-dots" title="Racha reciente: ${escapeHtml(chars.join(''))}">${chars
    .map((c) => `<i class="f-dot f-${c.toLowerCase()}">${c === 'W' ? 'G' : c === 'D' ? 'E' : 'P'}</i>`)
    .join('')}</span>`;
}

// V14 CLEAN DRAFTEA-STYLE COMPACT MATCH CARD (Solo equipos, marcador, prob y clic para ver todo adentro!)
function renderCompactMatchCard(m) {
  const { home, away, analysis } = m;
  const liveIntel = m.state === 'in' ? analysis.liveIntel : null;
  const displayProb = liveIntel?.liveWinProbPct ?? analysis.probPct;
  const displayFavSide = liveIntel?.liveFavSide ?? analysis.favSide;
  const displayFavShort =
    displayFavSide === 'home'
      ? home.abbr || home.name.split(' ')[0].slice(0, 7)
      : away.abbr || away.name.split(' ')[0].slice(0, 7);
  const tier = TIERS.find((t) => displayProb >= t.min) || TIERS[TIERS.length - 1];
  const isSelected = parlay.has(m.uid);
  const dayTag =
    m.dayKey === 'today'
      ? 'Hoy'
      : m.dayKey === 'tomorrow'
      ? 'Mañana'
      : m.dayKey === 'day2'
      ? 'Pasado'
      : m.dayKey === 'yesterday'
      ? 'Ayer'
      : formatLocalDateShort(m.dateISO);

  const whenCompact = m.dayKey === 'week' || m.dayKey === 'past' ? dayTag : `${dayTag} ${m.timeLocal}`;

  const statusHtml =
    m.state === 'in'
      ? `<span class="live-badge">● ${escapeHtml(m.statusDetail || m.liveClock || 'EN VIVO')}</span> <span class="timer-val-live" data-timer-mode="in" data-timer-iso="${escapeHtml(m.dateISO)}">${escapeHtml(getTimerText('in', m.dateISO))}</span>`
      : m.state === 'pre'
      ? `<span>${escapeHtml(whenCompact)} · <span class="timer-val-pre" data-timer-mode="pre" data-timer-iso="${escapeHtml(m.dateISO)}">${escapeHtml(getTimerText('pre', m.dateISO))}</span></span>`
      : `<span>🏁 ${escapeHtml(m.statusDetail || 'Final')}</span>`;

  const secondMarket = (analysis.statMarkets || []).find((r) => r.key !== 'winner');
  const formatCompactPill = (raw) => {
    let s = String(raw || '')
      .replace(/^(Ambos Anotan — |Proy\.\s*)/i, '')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\bYds\s+Pase\b/i, 'Yds')
      .replace(/\bTiros\s+al\s+Arco\b/i, 'Tiros Arco')
      .replace(/\bTiros\s+Totales\b/i, 'Tiros')
      .replace(/\bPuntos\b/i, 'Pts')
      .replace(/\bGoles\b/i, 'Goles')
      .replace(/\bRebotes\b/i, 'Reb')
      .replace(/\bAsistencias\b/i, 'Ast')
      .replace(/\bCórners\b/i, 'Córn.')
      .replace(/\s+/g, ' ')
      .trim();
    if (s.length > 15) s = s.slice(0, 14).replace(/[\s(+\-]+$/, '').trim();
    return s;
  };
  const isFinished = m.state === 'post';
  const secondShort = isFinished
    ? 'Final'
    : secondMarket
    ? formatCompactPill(secondMarket.pickLabel)
    : 'Cuota Est.';
  const secondProb = isFinished
    ? `${home.score !== '' ? home.score : '-'} - ${away.score !== '' ? away.score : '-'}`
    : secondMarket
    ? `${secondMarket.probPct}%`
    : `~${analysis.estOdds.toFixed(2)}x`;
  const cleanRecAction = String(analysis.recAction || `Favorito: ${analysis.favName}`).replace(/\s*\(\d+(?:\.\d+)?%\)\s*$/, '');

  const teamLine = (t, side) => `
    <div class="dc-team-row ${displayFavSide === side ? 'is-fav' : ''}">
      ${t.logo ? `<img class="dc-logo" src="${escapeHtml(t.logo)}" alt="" loading="lazy" />` : `<span class="dc-logo" style="display:grid;place-items:center;font-size:13px">${m.emoji}</span>`}
      <div style="min-width:0;flex:1">
        ${t.abbr ? `<span class="dc-abbr">${escapeHtml(t.abbr)}</span>` : ''}
        <span class="dc-name">${escapeHtml(t.name)}</span>
      </div>
      ${m.state !== 'pre' && t.score !== '' ? `<span class="dc-score">${escapeHtml(t.score)}</span>` : ''}
    </div>`;

  return `
    <article class="draftea-compact-card ${isSelected ? 'selected' : ''}" data-action="deep" data-uid="${escapeHtml(m.uid)}" role="button" tabindex="0">
      <div class="dc-top">
        <span class="dc-league">${m.emoji} ${escapeHtml(m.leagueLabel)}</span>
        <span>${statusHtml}</span>
      </div>

      <div class="dc-body">
        <div class="dc-teams">
          ${teamLine(home, 'home')}
          ${teamLine(away, 'away')}
        </div>

        <div class="dc-boxes">
          <div class="dc-pill-box" style="border-color:${tier.border};background:${tier.bg}" title="${liveIntel ? `En vivo: ${escapeHtml(displayFavSide === 'home' ? home.name : away.name)}` : `Favorito IA: ${escapeHtml(analysis.favName)}`}">
            <span>${escapeHtml(displayFavShort)}</span>
            <strong style="color:${tier.color}">${displayProb}%</strong>
          </div>
          <div class="dc-pill-box" title="Mercado destacado del partido">
            <span>${escapeHtml(secondShort)}</span>
            <strong style="color:#7dd3fc">${escapeHtml(secondProb)}</strong>
          </div>
          <button class="dc-add-btn ${isSelected ? 'added' : ''}" data-action="toggle-leg" data-uid="${escapeHtml(m.uid)}" type="button" title="${isSelected ? 'Quitar del ticket' : 'Agregar al ticket'}">
            ${isSelected ? '✓' : '+'}
          </button>
        </div>
      </div>

      <div class="dc-foot">
        <span>${
          m.state === 'in' && liveIntel
            ? `🔴 En vivo: ${escapeHtml(displayFavSide === 'home' ? home.name : away.name)} (${displayProb}%)`
            : `${escapeHtml(cleanRecAction)} (${displayProb}%) · ~${analysis.estOdds.toFixed(2)}x`
        }</span>
        <span class="dc-more">Ver info, apuestas y gráficos ›</span>
      </div>
    </article>
  `;
}

function renderMatchCard(m) {
  const { home, away, analysis, weather } = m;
  const liveIntel = m.state === 'in' ? analysis.liveIntel : null;
  const displayProb = liveIntel?.liveWinProbPct ?? analysis.probPct;
  const displayFavSide = liveIntel?.liveFavSide ?? analysis.favSide;
  const tier = TIERS.find((t) => displayProb >= t.min) || TIERS[TIERS.length - 1];
  const isSelected = parlay.has(m.uid);
  const dayTag =
    m.dayKey === 'today'
      ? 'HOY'
      : m.dayKey === 'tomorrow'
      ? 'MAÑANA'
      : m.dayKey === 'day2'
      ? 'PASADO'
      : m.dayKey === 'yesterday'
      ? 'AYER'
      : formatLocalDateShort(m.dateISO).toUpperCase();

  const renderTeam = (t, side) => {
    const isFav = displayFavSide === side;
    const outCnt = (t.injuries || []).filter((i) => /out|injured/i.test(i.status)).length;
    const splitPrefix = side === 'home' ? 'Loc' : 'Vis';
    const displayRank = t.rank || (t.standing?.rank ? t.standing.rank : null);
    return `
      <div class="team-row ${isFav ? 'is-fav' : ''}">
        ${t.logo ? `<img class="team-logo" src="${escapeHtml(t.logo)}" alt="" loading="lazy" />` : `<span class="team-logo" style="display:grid;place-items:center;font-size:12px">${m.emoji}</span>`}
        <span class="team-name">${escapeHtml(t.name)}</span>
        ${displayRank ? `<span class="tag-mini tag-rank" title="${t.rank ? 'Ranking oficial' : 'Posición en tabla'}">#${displayRank}</span>` : ''}
        ${t.record ? `<span class="team-meta">${escapeHtml(t.record)}</span>` : ''}
        ${t.splitRecord && m.sport !== 'tennis' && m.sport !== 'ufc' ? `<span class="mc-split-tag" title="Récord ${splitPrefix}">${splitPrefix} ${escapeHtml(t.splitRecord)}</span>` : ''}
        ${renderFormDots(t.form)}
        ${t.isB2B ? `<span class="tag-mini tag-b2b" title="Jugó ayer (Back-to-Back)">B2B</span>` : ''}
        ${outCnt >= 2 ? `<span class="tag-mini tag-inj" title="${outCnt} bajas confirmadas">🏥${outCnt}</span>` : ''}
        ${t.score !== '' ? `<span class="team-score">${escapeHtml(t.score)}</span>` : ''}
      </div>
    `;
  };

  // Universal 4-Cell Super-Inteligencia HUD (Live Box Telemetry OR Pre-Match Quant Matrix on EVERY card!)
  const cardMetrics = analysis.cardMetrics || [];
  const siGridHtml = cardMetrics.length
    ? `<div class="si-grid ${liveIntel ? 'is-live-si' : ''}">
        ${cardMetrics
          .map(
            (cm) => `
          <div class="si-cell">
            <span class="si-label">${escapeHtml(cm.label)}</span>
            <strong class="si-val">${escapeHtml(cm.val)}</strong>
          </div>`
          )
          .join('')}
      </div>`
    : '';

  // Live Soccer Dominance / Pressure Bar
  const domBarHtml =
    liveIntel?.sport === 'soccer' && liveIntel.xgH !== null
      ? `<div class="dom-bar-wrap" title="Índice de Presión y Dominio en Vivo (${home.name} ${liveIntel.domHomePct}% vs ${away.name} ${100 - liveIntel.domHomePct}%)">
          <div class="dom-bar-labels">
            <span>⚡ Presión ${escapeHtml(home.name)}: <strong>${liveIntel.domHomePct}%</strong></span>
            <span><strong>${100 - liveIntel.domHomePct}%</strong> ${escapeHtml(away.name)}</span>
          </div>
          <div class="dom-bar-track">
            <div class="dom-bar-home" style="width:${liveIntel.domHomePct}%"></div>
            <div class="dom-bar-away" style="width:${100 - liveIntel.domHomePct}%"></div>
          </div>
        </div>`
      : '';

  // Live Scorers (Soccer) OR Top Leaders on Court (NBA/NCAAB/NCAAW/NHL/NFL)
  let leadersStripHtml = '';
  if (m.sport === 'soccer' && m.liveDetails?.length) {
    const keyEvs = m.liveDetails.filter((d) => d.isGoal || d.isRed).slice(-4);
    if (keyEvs.length) {
      leadersStripHtml = `<div class="mc-leaders">⚡ ${keyEvs
        .map((d) => `${d.isRed ? '🟥' : '⚽'} ${escapeHtml(d.player || 'Gol')} ${escapeHtml(d.clock)}`)
        .join(' · ')}</div>`;
    }
  } else {
    const leadItems = [
      ...(home.topLeaders || []).slice(0, 1).map((l) => `${home.abbr || home.name.slice(0, 3)}: ${l.name} (${l.cat} ${l.val})`),
      ...(away.topLeaders || []).slice(0, 1).map((l) => `${away.abbr || away.name.slice(0, 3)}: ${l.name} (${l.cat} ${l.val})`),
    ];
    if (leadItems.length) {
      leadersStripHtml = `<div class="mc-leaders">🌟 ${escapeHtml(leadItems.join('  |  '))}</div>`;
    }
  }

  const weatherText = weather
    ? escapeHtml(weather.summary)
    : m.venue.indoor
    ? `🏟️ Techado · ${escapeHtml(m.venue.city || m.venue.name)}`
    : `📍 ${escapeHtml(m.venue.city || m.venue.name)}`;

  const evBadge = analysis.ev?.isPositiveEV
    ? `<span class="q-pill ev-pos" title="Valor Matemático Esperado Positivo">📈 +${analysis.ev.evPct}% EV</span>`
    : `<span class="q-pill ev-neg" title="Cuota justa calculada">Justa ${analysis.fairOdds}x</span>`;

  const consBadge =
    analysis.consensusTone === 'strong'
      ? `<span class="q-pill cons-strong">✅ Consenso</span>`
      : analysis.consensusTone === 'warn'
      ? `<span class="q-pill cons-warn">🚨 Divergencia ${analysis.gapMarketModel}%</span>`
      : '';

  const pinBadge = analysis.pinnacleConsensus?.pinTrueFavProb
    ? `<span class="q-pill pinnacle-pill" title="Consenso Multi-Casa (${analysis.pinnacleConsensus.booksCount} casas · Pinnacle sin vig)">💹 Pinnacle ${analysis.pinnacleConsensus.pinTrueFavProb}%${analysis.pinnacleConsensus.pinEvPct !== null ? ` (${analysis.pinnacleConsensus.pinEvPct >= 0 ? '+' : ''}${analysis.pinnacleConsensus.pinEvPct}% EV)` : ''}</span>`
    : '';

  const paBadge =
    m.sport === 'soccer' && analysis.paProbPct && analysis.paBonusEdgePct >= 0.8
      ? `<span class="q-pill pa-pill" title="Probabilidad estimada con Pago Anticipado (+2 goles de ventaja en cualquier minuto)">⚡ PA ${analysis.paProbPct}% (+${analysis.paBonusEdgePct}%)</span>`
      : '';

  const lineupStripHtml = m.lineupIntel
    ? `<div class="lineup-pill tone-${escapeHtml(m.lineupIntel.tone)}" title="${escapeHtml(m.lineupIntel.detail)}">${escapeHtml(m.lineupIntel.badgeText)}</div>`
    : '';

  const steamBadge = analysis.steamSignal
    ? `<span class="q-pill ${analysis.steamSignal.type === 'for' ? 'steam-for' : 'steam-against'}" title="Movimiento Open→Actual del dinero profesional">${escapeHtml(analysis.steamSignal.label)}</span>`
    : '';

  const calBadge = analysis.calibrationInfo
    ? `<span class="q-pill cal-pill" title="Probabilidad ajustada con historial reciente">🎯 Calibrado</span>`
    : '';

  const blowoutBadge = analysis.blowoutIntel?.isHighRisk
    ? `<span class="q-pill blowout-pill" title="Posible ventaja amplia — titulares podrían descansar al final">${escapeHtml(analysis.blowoutIntel.label)}</span>`
    : '';

  const starInjHtml = analysis.starInjuryAlert?.length
    ? `<div class="star-inj-pill">⭐🏥 Baja Estrella (${escapeHtml(analysis.favName)}): ${escapeHtml(analysis.starInjuryAlert.join(', '))}</div>`
    : '';

  const altHtml = analysis.bestAltMarket
    ? `<div class="alt-market-pill">🎯 Jugada Óptima IA: <strong>${escapeHtml(analysis.bestAltMarket.label)}</strong> (${analysis.bestAltMarket.probPct}% · ~${analysis.bestAltMarket.estOdds}x)</div>`
    : '';

  const liveTactic =
    m.state === 'in' && analysis.tacticalDecisions?.[0]
      ? `<div class="tactical-pill">${escapeHtml(analysis.tacticalDecisions[0])}</div>`
      : '';

  const topRisk = analysis.risks[0]
    ? `<div class="risk-pill">${escapeHtml(analysis.risks[0])}</div>`
    : '';

  const mcText = analysis.monteCarlo ? `🎲 Proyección: ${analysis.monteCarlo.favWinPct}%` : '';
  const entText = analysis.entropy ? `📊 Solidez: ${analysis.entropy.predictabilityPct}%` : '';

  // Dedicated real-time Live Clock OR Upcoming Countdown Timer bar
  let timerStripHtml = '';
  if (m.state === 'in') {
    const liveStatus = m.statusDetail || m.liveClock || 'En juego';
    timerStripHtml = `
      <div class="mc-timer-strip is-live">
        <span>🔴 EN VIVO · <strong>${escapeHtml(liveStatus)}</strong></span>
        <span class="timer-val-live" data-timer-mode="in" data-timer-iso="${escapeHtml(m.dateISO)}">${escapeHtml(getTimerText('in', m.dateISO))}</span>
      </div>`;
  } else if (m.state === 'pre') {
    timerStripHtml = `
      <div class="mc-timer-strip is-pre">
        <span>📅 ${escapeHtml(formatLocalDateShort(m.dateISO))} CDMX</span>
        <span class="timer-val-pre" data-timer-mode="pre" data-timer-iso="${escapeHtml(m.dateISO)}">${escapeHtml(getTimerText('pre', m.dateISO))}</span>
      </div>`;
  } else {
    timerStripHtml = `
      <div class="mc-timer-strip is-post">
        <span>🏁 Finalizado · ${escapeHtml(m.statusDetail || 'Final')}</span>
        <span>${escapeHtml(formatLocalDateShort(m.dateISO))}</span>
      </div>`;
  }

  return `
    <article class="match-card ${isSelected ? 'selected' : ''}">
      <div class="mc-top">
        <div class="mc-league">${m.emoji} ${escapeHtml(m.leagueLabel)}${m.broadcast ? ` · 📺 ${escapeHtml(m.broadcast)}` : ''}</div>
        <div class="mc-time">
          ${m.state === 'in' ? `<span class="live-badge">● EN VIVO</span>` : `<span>${escapeHtml(m.dayKey === 'week' ? dayTag : `${dayTag} ${m.timeLocal}`)}</span>`}
        </div>
      </div>

      ${timerStripHtml}

      <div class="mc-main">
        <div class="mc-teams">
          ${renderTeam(home, 'home')}
          ${renderTeam(away, 'away')}
        </div>
        <div class="prob-box" style="color:${tier.color};background:${tier.bg};border-color:${tier.border}">
          <div class="prob-pct">${displayProb}%</div>
          <div class="prob-tier">${liveIntel ? 'VIVO IA' : tier.short}</div>
          ${liveIntel ? `<div class="live-prob-sub">Pre ${analysis.probPct}%</div>` : ''}
        </div>
      </div>

      ${siGridHtml}
      ${domBarHtml}
      ${leadersStripHtml}

      <div class="quant-strip">
        <span class="q-pill" title="Índice de confianza de datos">🧠 Conf. ${analysis.confidencePct}%</span>
        ${calBadge}
        ${blowoutBadge}
        ${paBadge}
        ${pinBadge}
        ${steamBadge}
        ${entText ? `<span class="q-pill" title="Índice de estabilidad estadística del encuentro">${entText}</span>` : ''}
        ${mcText ? `<span class="q-pill" title="Escenario simulado de victoria">${mcText}</span>` : ''}
        ${evBadge}
        ${consBadge}
      </div>

      ${starInjHtml}
      ${lineupStripHtml}

      <div class="mc-rec">
        <div class="mc-rec-row">
          <span class="rec-pick">${
            m.state === 'in' && liveIntel
              ? `🔴 En vivo: ${escapeHtml(displayFavSide === 'home' ? home.name : away.name)} (${displayProb}%)`
              : escapeHtml(analysis.recAction)
          }</span>
          <span class="rec-odds">~${analysis.estOdds.toFixed(2)}x</span>
        </div>
        ${analysis.totalsHint ? `<div class="rec-totals">🎯 ${escapeHtml(analysis.totalsHint.range)} · ${escapeHtml(analysis.totalsHint.safePick)}</div>` : ''}
      </div>

      ${renderCardPropsStrip(analysis.statMarkets)}
      ${altHtml}
      ${liveTactic}
      <div class="mc-weather">🌤️ ${weatherText}</div>
      ${topRisk}

      <div class="mc-actions">
        <button class="btn btn-ghost" data-action="deep" data-uid="${escapeHtml(m.uid)}">🔍 Ver Análisis</button>
        <button class="btn ${isSelected ? 'btn-emerald' : 'btn-violet'}" data-action="toggle-leg" data-uid="${escapeHtml(m.uid)}">
          ${isSelected ? '✅ En Ticket' : '➕ Ticket'}
        </button>
      </div>
    </article>
  `;
}

function renderCardPropsStrip(statMarkets) {
  const extras = (statMarkets || []).filter((r) => r.key !== 'winner').slice(0, 5);
  if (!extras.length) return '';
  return `<div class="card-props-strip" title="Probabilidades de mercados estadísticos del partido (cambia a 'Tablas por Partido' para ver el detalle completo)">
    ${extras
      .map((r) => {
        const cls = r.probPct >= 75 ? 'hi' : r.probPct >= 65 ? 'mid' : 'lo';
        return `<span class="cp-chip ${cls}">${r.icon} ${escapeHtml(r.pickLabel)} <strong>${r.probPct}%</strong></span>`;
      })
      .join('')}
  </div>`;
}

// V11 PER-MATCH TABLE VIEW ("una tabla para cada partido", fácil de leer con todas las probabilidades)
function renderMatchTableCard(m) {
  const { home, away, analysis, weather } = m;
  const liveIntel = m.state === 'in' ? analysis.liveIntel : null;
  const displayProb = liveIntel?.liveWinProbPct ?? analysis.probPct;
  const tier = TIERS.find((t) => displayProb >= t.min) || TIERS[TIERS.length - 1];
  const isSelected = parlay.has(m.uid);
  const dayTag =
    m.dayKey === 'today'
      ? 'HOY'
      : m.dayKey === 'tomorrow'
      ? 'MAÑANA'
      : m.dayKey === 'day2'
      ? 'PASADO'
      : m.dayKey === 'yesterday'
      ? 'AYER'
      : formatLocalDateShort(m.dateISO).toUpperCase();

  const hasScore = home.score !== '' || away.score !== '';
  const scoreHtml = hasScore
    ? `<span class="mt-score-pill">${escapeHtml(home.score || '0')} - ${escapeHtml(away.score || '0')}</span>`
    : `<span style="color:#64748b;font-weight:800;font-size:12px">vs</span>`;

  let timerHtml = '';
  if (m.state === 'in') {
    timerHtml = `<span class="live-badge">● EN VIVO · ${escapeHtml(m.statusDetail || m.liveClock || 'Jugando')}</span> <span class="timer-val-live" data-timer-mode="in" data-timer-iso="${escapeHtml(m.dateISO)}">${escapeHtml(getTimerText('in', m.dateISO))}</span>`;
  } else if (m.state === 'pre') {
    const tblWhen = m.dayKey === 'week' ? dayTag : `${dayTag} ${m.timeLocal}`;
    timerHtml = `<span>📅 ${escapeHtml(tblWhen)} CDMX</span> · <span class="timer-val-pre" data-timer-mode="pre" data-timer-iso="${escapeHtml(m.dateISO)}">${escapeHtml(getTimerText('pre', m.dateISO))}</span>`;
  } else {
    timerHtml = `<span>🏁 Final · ${escapeHtml(m.statusDetail || 'Finalizado')}</span>`;
  }

  const statRows = analysis.statMarkets || [];
  const probClass = (p) => (p >= 75 ? 'p-hi' : p >= 65 ? 'p-mid' : p >= 55 ? 'p-warn' : 'p-low');

  const weatherText = weather
    ? escapeHtml(weather.summary)
    : m.venue.indoor
    ? `🏟️ Techado · ${escapeHtml(m.venue.city || m.venue.name)}`
    : `📍 ${escapeHtml(m.venue.city || m.venue.name)}`;

  const lineupText = m.lineupIntel ? ` · ${escapeHtml(m.lineupIntel.badgeText)}` : '';
  const riskText = analysis.risks[0] ? `<span style="color:#fbbf24">⚠️ ${escapeHtml(analysis.risks[0])}</span>` : '';

  return `
    <article class="match-table-card tier-${tier.id} ${isSelected ? 'selected' : ''}">
      <div class="mt-header">
        <div class="mt-head-left">
          <div class="mt-meta">
            <span>${m.emoji} ${escapeHtml(m.leagueLabel)}${m.broadcast ? ` · 📺 ${escapeHtml(m.broadcast)}` : ''}</span>
            <span>·</span>
            ${timerHtml}
          </div>
          <div class="mt-matchup">
            <span class="mt-team-chip">
              ${home.logo ? `<img src="${escapeHtml(home.logo)}" alt="" loading="lazy" />` : ''}
              <span>${escapeHtml(home.name)}</span>
              ${home.record ? `<small style="color:#94a3b8;font-weight:600;font-size:11px">(${escapeHtml(home.record)})</small>` : ''}
            </span>
            ${scoreHtml}
            <span class="mt-team-chip">
              ${away.logo ? `<img src="${escapeHtml(away.logo)}" alt="" loading="lazy" />` : ''}
              <span>${escapeHtml(away.name)}</span>
              ${away.record ? `<small style="color:#94a3b8;font-weight:600;font-size:11px">(${escapeHtml(away.record)})</small>` : ''}
            </span>
          </div>
        </div>
        <div class="mt-head-right">
          <span class="mt-prob-badge ${probClass(displayProb)}" title="Probabilidad principal ${liveIntel ? 'en vivo IA' : 'pre-partido'}">
            ${liveIntel ? '🔴 ' : ''}${displayProb}%
          </span>
          <button class="btn btn-ghost btn-sm" data-action="deep" data-uid="${escapeHtml(m.uid)}">🔍 Ver Análisis</button>
          <button class="btn btn-sm ${isSelected ? 'btn-emerald' : 'btn-violet'}" data-action="toggle-leg" data-uid="${escapeHtml(m.uid)}">
            ${isSelected ? '✅ En Ticket' : '➕ Ticket'}
          </button>
        </div>
      </div>

      <div class="mt-table-scroll">
        <table class="mt-table">
          <thead>
            <tr>
              <th>Estadística / Mercado</th>
              <th>Pronóstico IA</th>
              <th>Proyección / Ritmo Real</th>
              <th>🎯 Recomendado (+ / -)</th>
              <th>Prob. %</th>
              <th>Contexto Clave</th>
              <th style="text-align:right">SGP / Ticket</th>
            </tr>
          </thead>
          <tbody>
            ${statRows
              .map((r) => {
                const statAdded = parlay.hasStatLeg(m.uid, r.key);
                const isLiveWinnerRow = r.key === 'winner' && m.state === 'in' && liveIntel?.liveFavName;
                const rowPick = isLiveWinnerRow ? `🔴 En Vivo: ${liveIntel.liveFavName}` : r.pickLabel;
                const rowRec = isLiveWinnerRow ? `🔴 ${liveIntel.liveFavName}` : (r.recommendedPick || r.pickLabel);
                const rowProb = isLiveWinnerRow ? displayProb : r.probPct;
                const rowDetail = isLiveWinnerRow ? `Pre-partido: ${r.pickLabel} (${analysis.probPct}%)` : (r.detail || '');
                return `
              <tr class="${r.key === 'winner' ? 'mt-row-main' : ''}">
                <td class="mt-market-name">${r.icon} ${escapeHtml(r.name)}</td>
                <td class="mt-pick-strong">${escapeHtml(rowPick)}</td>
                <td class="mt-proj-text">${escapeHtml(r.projection)}</td>
                <td class="rec-cell">
                  <span class="rec-pill rec-${escapeHtml(r.recTone || 'pick')}">${escapeHtml(rowRec)}</span>
                  ${r.recSub && !isLiveWinnerRow ? `<span class="rec-sub">${escapeHtml(r.recSub)}</span>` : ''}
                </td>
                <td><span class="mt-prob-badge ${probClass(rowProb)}">${rowProb}%</span></td>
                <td style="font-size:11px;color:#94a3b8">${escapeHtml(rowDetail)}</td>
                <td style="text-align:right">
                  ${
                    isNonBettableTeamTotal(m.sport, r.key)
                      ? `<span class="mt-ref-tag" title="Este mercado se analiza por jugador en el detalle del partido (🧑‍🎤 Props por Jugador)">👤 Elige jugador</span>`
                      : `<button type="button" class="mt-add-btn ${statAdded ? 'added' : ''}" data-action="toggle-stat-leg" data-uid="${escapeHtml(m.uid)}" data-stat-key="${escapeHtml(r.key)}" title="Agregar esta estadística exacta al ticket (con cálculo de correlación SGP)">${statAdded ? '✅ En Ticket' : '➕ Meter'}</button>`
                  }
                </td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="mt-footer">
        <span>🧠 Conf. ${analysis.confidencePct}% · Justa ${analysis.fairOdds}x${analysis.ev?.isPositiveEV ? ` · 📈 +${analysis.ev.evPct}% EV` : ''} · 🌤️ ${weatherText}${lineupText}</span>
        ${riskText}
      </div>
    </article>
  `;
}

// =========================================================================
// ISOLATED 7-DAY HISTORY DASHBOARD RENDERER
// =========================================================================
function renderHistoryView() {
  const onlyRec = state.histScope === 'rec';
  const dayFilter = state.histDay;
  const summary = history.getAccuracySummary(onlyRec, dayFilter);
  const dayCounts = history.getDayCounts(onlyRec);
  updateHistoryBadge();

  // Sync Day-by-Day & 3-Month (90d) Pills with live counts
  const dayLabels = {
    all: '🗓️ 3 Meses (90d)',
    '30d': '📆 1 Mes (30d)',
    '14d': '📆 14 días',
    '7d': '📆 7 días',
    0: '📅 Hoy',
    1: 'Hace 1 día',
    2: 'Hace 2 días',
    3: 'Hace 3 días',
    4: 'Hace 4 días',
    5: 'Hace 5 días',
    6: 'Hace 6 días',
    7: 'Hace 7 días',
  };
  document.querySelectorAll('#histDayFilters .pill').forEach((btn) => {
    const dk = btn.dataset.hday;
    btn.classList.toggle('active', dk === String(dayFilter));
    const cnt = dayCounts[dk] ?? 0;
    btn.innerHTML = `${dayLabels[dk] || dk}<span class="day-cnt">(${cnt})</span>`;
  });

  const dayCaption =
    dayFilter === 'all' || dayFilter === '90d'
      ? 'en los últimos 3 meses (90 días)'
      : dayFilter === '30d'
      ? 'en el último mes (30 días)'
      : dayFilter === '14d'
      ? 'en los últimos 14 días'
      : dayFilter === '7d'
      ? 'en los últimos 7 días'
      : `en el día seleccionado (${dayLabels[dayFilter] || ''})`;

  if (summary.totalChecks > 0) {
    el.histWinPct.textContent = `${summary.hitPct}%`;
    el.histWinCount.textContent = `${summary.totalHits} de ${summary.totalChecks} aciertos reales`;
    el.histLossPct.textContent = `${summary.missPct}%`;
    el.histLossCount.textContent = `${summary.totalMisses} de ${summary.totalChecks} fallos reales`;
    el.histBarGreen.style.width = `${summary.hitPct}%`;
    el.histBarRed.style.width = `${summary.missPct}%`;
    el.histBarCaption.innerHTML = `La página acertó <strong style="color:#34d399">${summary.totalHits} de ${summary.totalChecks}</strong> pronósticos verificados (<strong style="color:#34d399">${summary.hitPct}% en verde</strong> · <strong style="color:#f87171">${summary.missPct}% en rojo</strong>) ${dayCaption}.`;
  } else {
    el.histWinPct.textContent = '—';
    el.histWinCount.textContent = '0 verificados ese día';
    el.histLossPct.textContent = '—';
    el.histLossCount.textContent = '0 verificados ese día';
    el.histBarGreen.style.width = '0%';
    el.histBarRed.style.width = '0%';
    el.histBarCaption.innerHTML = summary.pendingMatches > 0
      ? `Hay <strong>${summary.pendingMatches} partido(s) sellados pre-partido</strong> ${dayCaption} esperando a que terminen (cero datos inventados).`
      : `No hay partidos registrados ${dayCaption}. Selecciona otro día arriba (Hoy, Hace 1 día, Hace 2 días...).`;
  }

  el.histBreakWin.textContent = summary.winTotal ? `${summary.winPct}%` : '—';
  el.histBreakWinSub.textContent = `${summary.winHits} de ${summary.winTotal} partidos (1 pick c/u)`;
  if (el.histBreakRoi) {
    if (summary.roiPct !== null && summary.roiCount > 0) {
      const sign = summary.roiPct >= 0 ? '+' : '';
      const pSign = summary.netProfit >= 0 ? '+' : '-';
      el.histBreakRoi.textContent = `${sign}${summary.roiPct}%`;
      el.histBreakRoi.style.color = summary.roiPct >= 0 ? '#34d399' : '#f87171';
      el.histBreakRoiSub.textContent = `${pSign}$${Math.abs(summary.netProfit).toLocaleString('es-MX')} MXN · momio prom ${summary.avgOdds}x`;
    } else {
      el.histBreakRoi.textContent = '—';
      el.histBreakRoi.style.color = '#94a3b8';
      el.histBreakRoiSub.textContent = 'Esperando cierres con cuota';
    }
  }
  el.histBreakTotals.textContent = summary.totalsCount ? `${summary.totalsPct}%` : '—';
  el.histBreakTotalsSub.textContent = `${summary.totalsHits} de ${summary.totalsCount} líneas de goles/pts/juegos`;
  el.histBreakProps.textContent = summary.propsCount ? `${summary.propsPct}%` : '—';
  el.histBreakPropsSub.textContent = `${summary.propsHits} de ${summary.propsCount} props verificados`;
  el.histBreakSealed.textContent = summary.settledMatches + summary.pendingMatches;
  el.histBreakSealedSub.textContent = `${summary.settledMatches} finalizados · ${summary.pendingMatches} esperando`;

  // Comparativa de Evolución: Antes vs Reciente
  if (el.histEvoGrid) {
    const evo = history.getBeforeVsRecentComparison(onlyRec);
    if (!evo.ready) {
      if (el.histEvoSubtitle) el.histEvoSubtitle.textContent = `Se necesitan al menos 6 partidos finalizados (llevas ${evo.totalSettled})`;
      el.histEvoGrid.innerHTML = `<div style="font-size:12px;color:#94a3b8">En cuanto cierren más partidos verás aquí si la precisión y el ROI mejoraron frente a los primeros días.</div>`;
    } else {
      if (el.histEvoSubtitle) el.histEvoSubtitle.textContent = `${evo.modeLabel} (${evo.before.matches} vs ${evo.recent.matches} partidos cerrados)`;
      const fmtDelta = (d) => {
        const cls = d > 0 ? 'evo-up' : d < 0 ? 'evo-down' : 'evo-flat';
        const arrow = d > 0 ? '▲ +' : d < 0 ? '▼ ' : '• ';
        return `<span class="evo-delta ${cls}">${arrow}${d}%</span>`;
      };
      el.histEvoGrid.innerHTML = `
        <div class="evo-box">
          <div class="evo-tag">⏪ Etapa Anterior (${evo.before.matches} partidos)</div>
          <div class="evo-metrics">
            <span>Ganador puro: <strong>${evo.before.winPct}%</strong> (${evo.before.winHits}/${evo.before.winTotal})</span>
            <span>Todos los mercados: <strong>${evo.before.globalPct}%</strong></span>
            <span>ROI ($100/pick): <strong style="color:${evo.before.roiPct >= 0 ? '#34d399' : '#f87171'}">${evo.before.roiPct >= 0 ? '+' : ''}${evo.before.roiPct}%</strong></span>
          </div>
        </div>
        <div class="evo-box evo-box-recent">
          <div class="evo-tag">⏩ Etapa Reciente (${evo.recent.matches} partidos)</div>
          <div class="evo-metrics">
            <span>Ganador puro: <strong>${evo.recent.winPct}%</strong> (${evo.recent.winHits}/${evo.recent.winTotal}) ${fmtDelta(evo.deltaWinPct)}</span>
            <span>Todos los mercados: <strong>${evo.recent.globalPct}%</strong> ${fmtDelta(evo.deltaGlobalPct)}</span>
            <span>ROI ($100/pick): <strong style="color:${evo.recent.roiPct >= 0 ? '#34d399' : '#f87171'}">${evo.recent.roiPct >= 0 ? '+' : ''}${evo.recent.roiPct}%</strong> ${fmtDelta(evo.deltaRoiPct)}</span>
          </div>
        </div>
      `;
    }
  }

  // V23 APEX: Gráfica P/L Acumulada + ROI por Sistema, Liga y Rango de Cuota + Mi Banca / Práctica (Pikkit)
  const roiDeep = history.getDetailedRoiAnalytics(onlyRec, dayFilter);
  const pnlWrap = document.getElementById('histPnlChartWrap');
  if (pnlWrap) {
    pnlWrap.innerHTML = renderHistoryPnlSvg(roiDeep.pnlSeries);
  }

  const roiTablesWrap = document.getElementById('histRoiTablesWrap');
  if (roiTablesWrap) {
    const sysHtml = roiDeep.bySystem.length
      ? `<table class="markets-table">
           <thead><tr><th>Sistema / Filtro</th><th>Acierto</th><th>Momio</th><th>ROI / MXN</th></tr></thead>
           <tbody>
             ${roiDeep.bySystem
               .map(
                 (s) => `
               <tr>
                 <td><strong>${escapeHtml(s.label)}</strong></td>
                 <td>${s.winPct}% (${s.hits}/${s.total})</td>
                 <td>${s.avgOdds ? s.avgOdds + 'x' : '—'}</td>
                 <td style="font-weight:900;color:${s.roiPct >= 0 ? '#34d399' : '#f87171'}">${s.roiPct >= 0 ? '+' : ''}${s.roiPct}% <small>(${s.netMxn >= 0 ? '+' : '-'}$${Math.abs(s.netMxn)})</small></td>
               </tr>`
               )
               .join('')}
           </tbody>
         </table>`
      : `<p style="font-size:12px;color:#64748b">Esperando partidos cerrados para evaluar sistemas.</p>`;

    const lgHtml = roiDeep.byLeague.length
      ? `<table class="markets-table">
           <thead><tr><th>Liga</th><th>Ganador</th><th>Momio</th><th>ROI Real</th></tr></thead>
           <tbody>
             ${roiDeep.byLeague
               .slice(0, 10)
               .map(
                 (l) => `
               <tr>
                 <td>${l.emoji} <strong>${escapeHtml(l.league)}</strong></td>
                 <td>${l.winPct}% (${l.hits}/${l.total})</td>
                 <td>${l.avgOdds ? l.avgOdds + 'x' : '—'}</td>
                 <td style="font-weight:900;color:${l.roiPct >= 0 ? '#34d399' : '#f87171'}">${l.roiPct >= 0 ? '+' : ''}${l.roiPct}%</td>
               </tr>`
               )
               .join('')}
           </tbody>
         </table>`
      : `<p style="font-size:12px;color:#64748b">Se requieren ≥2 partidos cerrados por liga.</p>`;

    const fa = roiDeep.financialAudit || {};
    const tierRoiHtml = fa.byTier?.length
      ? `<table class="markets-table" style="margin-top:8px">
           <thead><tr><th>Bloque Prob.</th><th>Acierto</th><th>Cuota Prom.</th><th>Yield / ROI</th></tr></thead>
           <tbody>
             ${fa.byTier
               .map(
                 (t) => `
               <tr>
                 <td><strong>${escapeHtml(t.label)}</strong></td>
                 <td>${t.winPct}% (${t.hits}/${t.total})</td>
                 <td>${t.avgOdds ? t.avgOdds + 'x' : '—'}</td>
                 <td style="font-weight:900;color:${t.roiPct >= 0 ? '#34d399' : '#f87171'}">${t.roiPct >= 0 ? '+' : ''}${t.roiPct}% <small>(${t.netMxn >= 0 ? '+' : '-'}$${Math.abs(t.netMxn)})</small></td>
               </tr>`
               )
               .join('')}
           </tbody>
         </table>`
      : '';

    const finStripHtml = `
      <div class="fin-audit-strip">
        <div class="fin-kpi">
          <span>Yield / ROI Real ($100/pick)</span>
          <strong style="color:${(fa.yieldPct || 0) >= 0 ? '#34d399' : '#f87171'}">${(fa.yieldPct || 0) >= 0 ? '+' : ''}${fa.yieldPct ?? 0}%</strong>
          <small>${(fa.netMxn || 0) >= 0 ? '+' : '-'}$${Math.abs(fa.netMxn || 0).toLocaleString('es-MX')} MXN (${fa.sampleSize || 0} juegos)</small>
        </div>
        <div class="fin-kpi">
          <span>Cuota Promedio (Ganada / Perdida)</span>
          <strong>${fa.avgOddsAll ? fa.avgOddsAll + 'x' : '—'}</strong>
          <small>✅ ${fa.avgOddsWin ? fa.avgOddsWin + 'x' : '—'} · ❌ ${fa.avgOddsLoss ? fa.avgOddsLoss + 'x' : '—'}</small>
        </div>
        <div class="fin-kpi">
          <span>CLV Real (vs Línea de Cierre)</span>
          <strong style="color:${fa.avgClvPct == null ? '#94a3b8' : fa.avgClvPct >= 0 ? '#34d399' : '#f87171'}">${fa.avgClvPct != null ? `${fa.avgClvPct >= 0 ? '+' : ''}${fa.avgClvPct}%` : 'Registrando'}</strong>
          <small>${fa.clvSample ? `Superó cierre: ${fa.beatClosePct}% (${fa.clvSample} cierres)` : 'Se calcula al acumular cierres 24/7'}</small>
        </div>
      </div>`;

    const calibHtml = fa.byTier?.length
      ? `<div class="calib-grid">
           ${fa.byTier
             .map((t) => {
               const midMatch = String(t.label || '').match(/(\d+)/);
               const expectedPct = /<\s*70/.test(t.label) ? 58 : /90\+/.test(t.label) ? 92 : /85/.test(t.label) ? 87 : /80/.test(t.label) ? 82 : /75/.test(t.label) ? 77 : /70/.test(t.label) ? 72 : midMatch ? Math.min(90, Number(midMatch[1])) : 55;
               const actualPct = Number(t.winPct || 0);
               const wellCalib = actualPct >= expectedPct - 5;
               return `
                 <div class="calib-card">
                   <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                     <strong>${escapeHtml(t.label)}</strong>
                     <span style="font-size:10.5px;color:${wellCalib ? '#34d399' : '#fbbf24'};font-weight:800">${actualPct}% real</span>
                   </div>
                   <div class="calib-bars">
                     <div style="font-size:10px;color:#94a3b8">Esperado ~${expectedPct}%</div>
                     <div class="calib-bar-track"><div class="calib-bar-fill" style="width:${Math.min(100, expectedPct)}%;background:#38bdf8"></div></div>
                     <div style="font-size:10px;color:#cbd5e1">Real ${actualPct}% (${t.hits}/${t.total})</div>
                     <div class="calib-bar-track"><div class="calib-bar-fill" style="width:${Math.min(100, actualPct)}%;background:${wellCalib ? '#10b981' : '#f59e0b'}"></div></div>
                   </div>
                 </div>`;
             })
             .join('')}
         </div>`
      : '';

    roiTablesWrap.innerHTML = `
      <div class="deep-card" style="grid-column:1/-1">
        <h4>📊 Auditoría Financiera Real: Yield, Cuota Promedio, CLV y Calibración (Prometido vs Real)</h4>
        ${finStripHtml}
        <div class="mt-table-scroll">${tierRoiHtml}</div>
        ${calibHtml ? `<div style="margin-top:10px"><div style="font-size:11.5px;font-weight:800;color:#cbd5e1">📐 Curva de Calibración Real (Probabilidad Prometida vs Acierto Verificado)</div>${calibHtml}</div>` : ''}
      </div>
      <div class="deep-card">
        <h4>🏆 ROI Real por Sistema y Rango de Cuota ($100/pick)</h4>
        <div class="mt-table-scroll">${sysHtml}</div>
        ${
          roiDeep.byOddsRange.length
            ? `<div class="odds-bands-strip">
                 ${roiDeep.byOddsRange
                   .map(
                     (b) => `<span class="ob-chip ${b.roiPct >= 0 ? 'pos' : 'neg'}">${escapeHtml(b.label)}: <strong>${b.roiPct >= 0 ? '+' : ''}${b.roiPct}%</strong> (${b.hits}/${b.total})</span>`
                   )
                   .join('')}
               </div>`
            : ''
        }
      </div>
      <div class="deep-card">
        <h4>🌍 ROI Real por Liga Exacta (Dónde Gana y Dónde Pierde)</h4>
        <div class="mt-table-scroll">${lgHtml}</div>
      </div>
      ${buildKellyAndMarketRoiHtml(roiDeep, history.getSportScoreboards(onlyRec, dayFilter))}
    `;
  }

  const pikkitWrap = document.getElementById('histPikkitWrap');
  if (pikkitWrap) {
    const tks = evaluateTrackedTicketsLive(state.matches, history.entries);
    const pk = computeVirtualAndPikkitStats(tks);
    pikkitWrap.innerHTML = `
      <div class="hb-head">
        <h4>💰 Mi Banca Personal &amp; Práctica Virtual ($1,000 fichas) <span class="hb-hint">Guarda tus boletos desde el Simulador de Ticket para rastrearlos en vivo</span></h4>
      </div>
      <div class="pikkit-kpi-row">
        <div class="hk-card">
          <div class="hk-label">🎮 Saldo Práctica Virtual</div>
          <div class="hk-val" style="color:${pk.virtual.balance >= 1000 ? '#34d399' : '#fbbf24'}">$${pk.virtual.balance.toLocaleString('es-MX')}</div>
          <div class="hk-sub">${pk.virtual.wins}G · ${pk.virtual.losses}P · ${pk.virtual.pending} en juego (ROI ${pk.virtual.roiPct >= 0 ? '+' : ''}${pk.virtual.roiPct}%)</div>
        </div>
        <div class="hk-card">
          <div class="hk-label">💵 Ganancia Neta Real</div>
          <div class="hk-val" style="color:${pk.real.net >= 0 ? '#34d399' : '#f87171'}">${pk.real.net >= 0 ? '+' : '-'}$${Math.abs(pk.real.net).toLocaleString('es-MX')}</div>
          <div class="hk-sub">${pk.real.wins}G · ${pk.real.losses}P · ${pk.real.pending} en juego (ROI ${pk.real.roiPct >= 0 ? '+' : ''}${pk.real.roiPct}%)</div>
        </div>
      </div>
      ${
        pk.bySport.length || pk.byOddsBand.length
          ? `<div class="odds-bands-strip" style="margin-top:8px">
               ${pk.bySport
                 .map((r) => `<span class="ob-chip ${r.roiPct >= 0 ? 'pos' : 'neg'}">${escapeHtml(r.sport.toUpperCase())}: <strong>${r.roiPct >= 0 ? '+' : ''}${r.roiPct}%</strong> (${r.wins}/${r.total})</span>`)
                 .join('')}
               ${pk.byOddsBand
                 .map((b) => `<span class="ob-chip ${b.roiPct >= 0 ? 'pos' : 'neg'}">${escapeHtml(b.label)}: <strong>${b.roiPct >= 0 ? '+' : ''}${b.roiPct}%</strong></span>`)
                 .join('')}
             </div>`
          : ''
      }
    `;
  }

  // V11 Dedicated Accuracy Scoreboards BY SPORT (strictly scoped to selected day!)
  if (el.histBySportBoards) {
    const sportBoards = history.getSportScoreboards(onlyRec, dayFilter);
    el.btnResetHistSport?.classList.toggle('hidden', state.histSport === 'all');
    if (el.histSportFilter) el.histSportFilter.value = state.histSport;

    el.histBySportBoards.innerHTML = sportBoards.length
      ? sportBoards
          .map((sb) => {
            const active = state.histSport === sb.sport ? 'active' : '';
            const hasVerif = sb.total > 0;
            const isDrifting = hasVerif && sb.total >= 8 && sb.hitPct < 60;
            return `
              <button type="button" class="sb-mini-card ${active}" data-sb-sport="${escapeHtml(sb.sport)}" title="Haz clic para filtrar los partidos de ${escapeHtml(sb.label)} y ver cuáles SÍ y cuáles NO">
                <div class="sb-mc-top">
                  <span class="sb-mc-title">${sb.emoji} ${escapeHtml(sb.label)}</span>
                  <span style="font-size:10px;color:#94a3b8;font-weight:700">${sb.settledMatches} fin · ${sb.pendingMatches} esp</span>
                </div>
                <div class="sb-mc-pcts">
                  ${
                    hasVerif
                      ? `<span class="sb-mc-green">✅ ${sb.hitPct}%</span><span class="sb-mc-red">❌ ${sb.missPct}%</span>`
                      : `<span class="sb-mc-wait">⏳ Esperando final</span>`
                  }
                </div>
                <div class="sb-mc-bar">
                  ${
                    hasVerif
                      ? `<div class="sb-mc-bar-g" style="width:${sb.hitPct}%"></div><div class="sb-mc-bar-r" style="width:${sb.missPct}%"></div>`
                      : ''
                  }
                </div>
                <div class="sb-mc-sub">
                  ${
                    hasVerif
                      ? `<span>✅ ${sb.hits} sí · ❌ ${sb.misses} no</span><span>${sb.total} verif.</span>`
                      : `<span>🔒 ${sb.pendingMatches} sellado(s)</span><span>Sin inventos</span>`
                  }
                </div>
                ${isDrifting ? `<span class="drift-alert-pill">⚠️ Auto-Freno · Reducir stake</span>` : ''}
              </button>`;
          })
          .join('')
      : `<div style="font-size:12px;color:#64748b">Aún no hay partidos sellados por deporte.</div>`;

    el.histBySportBoards.querySelectorAll('[data-sb-sport]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sp = btn.dataset.sbSport;
        state.histSport = state.histSport === sp ? 'all' : sp;
        if (el.histSportFilter) el.histSportFilter.value = state.histSport;
        renderHistoryView();
      });
    });
  }

  // V11 Dedicated Accuracy Scoreboards BY STAT / MARKET TYPE (strictly scoped to selected day!)
  if (el.histByMarketBoards) {
    const marketBoards = history.getMarketScoreboards(onlyRec, dayFilter);
    el.btnResetHistMarket?.classList.toggle('hidden', state.histMarket === 'all');
    if (el.histMarketFilter) el.histMarketFilter.value = state.histMarket;

    el.histByMarketBoards.innerHTML = marketBoards.length
      ? marketBoards
          .map((mb) => {
            const active = state.histMarket === mb.key ? 'active' : '';
            const hasVerif = mb.total > 0;
            return `
              <button type="button" class="sb-mini-card ${active}" data-sb-market="${escapeHtml(mb.key)}" title="Haz clic para ver los partidos donde se pronosticó ${escapeHtml(mb.label)}">
                <div class="sb-mc-top">
                  <span class="sb-mc-title">${mb.icon} ${escapeHtml(mb.label)}</span>
                  ${mb.pending > 0 ? `<span style="font-size:10px;color:#94a3b8;font-weight:700">${mb.pending} esp</span>` : ''}
                </div>
                <div class="sb-mc-pcts">
                  ${
                    hasVerif
                      ? `<span class="sb-mc-green">✅ ${mb.hitPct}%</span><span class="sb-mc-red">❌ ${mb.missPct}%</span>`
                      : `<span class="sb-mc-wait">⏳ ${mb.pending} sellado(s)</span>`
                  }
                </div>
                <div class="sb-mc-bar">
                  ${
                    hasVerif
                      ? `<div class="sb-mc-bar-g" style="width:${mb.hitPct}%"></div><div class="sb-mc-bar-r" style="width:${mb.missPct}%"></div>`
                      : ''
                  }
                </div>
                <div class="sb-mc-sub">
                  ${
                    hasVerif
                      ? `<span>✅ ${mb.hits} sí · ❌ ${mb.misses} no</span><span>${mb.total} verif.</span>`
                      : `<span>Esperando cierre oficial</span><span>0% inventado</span>`
                  }
                </div>
              </button>`;
          })
          .join('')
      : `<div style="font-size:12px;color:#64748b">Aún no hay mercados sellados.</div>`;

    el.histByMarketBoards.querySelectorAll('[data-sb-market]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mk = btn.dataset.sbMarket;
        state.histMarket = state.histMarket === mk ? 'all' : mk;
        if (el.histMarketFilter) el.histMarketFilter.value = state.histMarket;
        renderHistoryView();
      });
    });
  }

  // Verification integrity bar + calibration
  const audit = history.getCalibrationAudit(dayFilter);
  const integ = audit.integrity;
  if (el.cryptoAuditBar) {
    el.cryptoAuditBar.classList.toggle('tampered', integ.tamperedCount > 0 || !integ.allPreKickoff);
    el.cryptoStatusText.innerHTML =
      integ.tamperedCount === 0
        ? `🛡️ <strong>Registro Verificado:</strong> ${integ.sha256Valid + integ.legacyCount} pronósticos bloqueados pre-partido · <strong>0 alteraciones</strong>.`
        : `🚨 <strong>Alerta de Integridad:</strong> ${integ.tamperedCount} registro(s) alterados.`;
    const clvSum = history.getClvSummary(dayFilter);
    const clvTxt = clvSum.count > 0
      ? ` · Valor cierre: ${clvSum.avgClvPct >= 0 ? '+' : ''}${clvSum.avgClvPct}% (${clvSum.beatCount}/${clvSum.count})`
      : '';
    el.brierScorePill.textContent =
      audit.brierScore !== null
        ? `📐 Calibración: ${audit.brierGrade} (error medio ${audit.ecePct}%)${clvTxt}`
        : `📐 Calibración: esperando cierres${clvTxt}`;
  }

  if (el.selfCalStatusBar && audit.selfCal) {
    const sc = audit.selfCal;
    const sportChips = Object.entries(sc.bySport || {})
      .filter(([, f]) => f.n >= 6)
      .map(([sp, f]) => {
        const tone = f.T > 1.05 ? '#fbbf24' : f.T < 0.95 ? '#34d399' : '#94a3b8';
        return `<span style="display:inline-block;padding:2px 7px;border-radius:6px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.25);margin:2px 4px 2px 0;font-family:'JetBrains Mono',monospace;font-size:11px;color:${tone}"><strong>${sp.toUpperCase()}</strong> calibrado (n=${f.n})</span>`;
      });
    el.selfCalStatusBar.innerHTML = `🎯 <strong>Calibración Activa:</strong> Ajuste continuo sobre ${sc.sampleTotal || 0} partidos verificados. ${
      sportChips.length ? `<div style="margin-top:5px">${sportChips.join('')}</div>` : ''
    }`;
  }

  if (el.calibrationTableWrap) {
    const hasCal = audit.calibrationRows.some((r) => r.total > 0);
    el.calibrationTableWrap.innerHTML = hasCal
      ? `<table class="markets-table">
          <thead><tr><th>Bloque Prometido</th><th>Esperado</th><th>Acierto Real</th><th>Muestra</th></tr></thead>
          <tbody>
            ${audit.calibrationRows
              .map(
                (r) => `
              <tr>
                <td><strong>${r.label}</strong></td>
                <td>${r.expectedPct !== null ? r.expectedPct + '%' : '—'}</td>
                <td style="font-weight:800;color:${r.actualPct === null ? '#64748b' : r.actualPct >= 75 ? '#34d399' : r.actualPct >= 60 ? '#38bdf8' : '#fbbf24'}">${r.actualPct !== null ? r.actualPct + '%' : '—'}</td>
                <td>${r.hits}/${r.total}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : `<p style="font-size:12px;color:#64748b">Aún no hay suficientes partidos finalizados para construir la curva de calibración.</p>`;
  }

  if (el.marketPerfWrap) {
    el.marketPerfWrap.innerHTML = audit.marketPerformance.length
      ? audit.marketPerformance
          .slice(0, 10)
          .map((mp) => {
            const col = mp.hitPct >= 80 ? '#10b981' : mp.hitPct >= 65 ? '#38bdf8' : '#ef4444';
            return `
              <div class="perf-row">
                <span>${mp.emoji} <strong>${escapeHtml(mp.sport.toUpperCase())}</strong> · ${escapeHtml(mp.label)}</span>
                <div style="display:flex;align-items:center;gap:8px">
                  <div class="perf-bar-wrap"><div class="perf-bar-fill" style="width:${mp.hitPct}%;background:${col}"></div></div>
                  <strong style="color:${col};font-family:'JetBrains Mono',monospace;min-width:82px;text-align:right">${mp.hitPct}% (${mp.hits}/${mp.total})</strong>
                </div>
              </div>`;
          })
          .join('')
      : `<p style="font-size:12px;color:#64748b">Se llenará automáticamente en cuanto finalicen partidos sellados.</p>`;
  }

  renderDossierSection(); // V16: Expediente de Aprendizaje

  const entryHasMarket = (e, mk) => {
    if (mk === 'all') return true;
    if (e.actual?.settled) {
      return (e.actual.checks || []).some((c) => c.key === mk);
    }
    const p = e.prediction || {};
    if (mk === 'winner') return true;
    if (mk === 'goals') return p.goalsLine !== undefined;
    if (mk === 'points') return p.pointsLine !== undefined;
    if (mk === 'games') return p.gamesLine !== undefined;
    if (mk === 'corners') return p.cornersLine !== undefined;
    if (mk === 'cards') return p.cardsLine !== undefined;
    return (p.extraStats || []).some((ex) => ex.key === mk);
  };

  const q = state.histQuery.trim().toLowerCase();
  const filtered = history.filterEntriesByDay(dayFilter).filter((e) => {
    if (onlyRec && !e.prediction?.recommended) return false;
    if (state.histStatus === 'settled' && !e.actual?.settled) return false;
    if (state.histStatus === 'pending' && e.actual?.settled) return false;
    if (state.histSport !== 'all' && e.sport !== state.histSport) return false;
    if (!entryHasMarket(e, state.histMarket)) return false;
    if (q) {
      const hay = `${e.homeName} ${e.awayName} ${e.leagueLabel} ${e.prediction?.winnerName || e.prediction?.favName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const aSet = a.actual?.settled ? 1 : 0;
    const bSet = b.actual?.settled ? 1 : 0;
    if (bSet !== aSet) return bSet - aSet;
    return new Date(b.kickoffISO || b.lockedAtMs) - new Date(a.kickoffISO || a.lockedAtMs);
  });

  el.histFeedCount.textContent = `${filtered.length} partido(s) (${dayFilter === 'all' ? 'últimos 3 meses · 90d' : dayLabels[dayFilter] || dayFilter})`;

  if (!filtered.length) {
    el.historyList.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <div style="font-size:32px">📜</div>
        <p><strong>No hay registros que coincidan con este filtro.</strong></p>
      </div>
    `;
    return;
  }

  el.historyList.innerHTML = filtered.map(renderHistoryCard).join('');
}

const HIST_MARKET_LABELS = {
  winner: '🏆 Ganador',
  goals: '⚽ Goles Totales',
  points: '🎯 Puntos Totales',
  games: '🎾 Juegos Totales',
  btts: '🤝 Ambos Anotan',
  corners: '🚩 Tiros de Esquina',
  cards: '🟨 Tarjetas',
  shots: '🏹 Tiros Totales',
  sot: '🥅 Tiros al Arco / SOG',
  rebounds: '💪 Rebotes',
  assists: '🤝 Asistencias',
  threes: '🌀 Triples (3PM)',
  passes: '👟 Pases / Yds Pase',
};

function buildPendingPreviewRows(entry) {
  const p = entry.prediction || {};
  const isDC = p.winnerMode === 'double_chance';
  const rows = [
    {
      key: 'winner',
      label: isDC ? '🛡️ Doble Oportunidad' : '🏆 Ganador',
      predicted: `${p.winnerLabel || `Gana ${p.winnerName || p.favName || 'Favorito'}`} (${p.probPct}% · ~${Number(p.estOdds || 1.1).toFixed(2)}x)`,
      real: '⏳ Esperando resultado final',
      state: 'wait',
    },
  ];
  if (entry.sport === 'soccer') {
    if (p.goalsLabel) rows.push({ key: 'goals', label: '⚽ Goles Totales', predicted: p.goalsLabel, real: '⏳ Por jugar', state: 'wait' });
    if (p.cornersLabel) rows.push({ key: 'corners', label: '🚩 Tiros de Esquina', predicted: p.cornersLabel, real: '⏳ Por jugar', state: 'wait' });
    if (p.cardsLabel) rows.push({ key: 'cards', label: '🟨 Tarjetas', predicted: p.cardsLabel, real: '⏳ Por jugar', state: 'wait' });
  } else if (entry.sport === 'tennis' && p.gamesLabel) {
    rows.push({ key: 'games', label: '🎾 Juegos Totales', predicted: p.gamesLabel, real: '⏳ Por jugar', state: 'wait' });
  } else if (p.pointsLabel) {
    rows.push({ key: 'points', label: '🎯 Puntos Totales', predicted: p.pointsLabel, real: '⏳ Por jugar', state: 'wait' });
  }
  for (const ex of p.extraStats || []) {
    rows.push({
      key: ex.key,
      label: HIST_MARKET_LABELS[ex.key] || `📊 ${ex.label || ex.key}`,
      predicted: `${ex.pickLabel} (${ex.probPct}%)`,
      real: '⏳ Por jugar',
      state: 'wait',
    });
  }
  return rows;
}

// =========================================================================
// V16: AUTOPSIA POR PARTIDO + EXPEDIENTE DE APRENDIZAJE
// =========================================================================
function fixSpanishPluralReal(str) {
  return String(str || '')
    .replace(/\b1 asistencias reales\b/gi, '1 asistencia real')
    .replace(/\b1 rebotes reales\b/gi, '1 rebote real')
    .replace(/\b1 triples reales\b/gi, '1 triple real')
    .replace(/\b1 puntos reales\b/gi, '1 punto real')
    .replace(/\b1 goles reales\b/gi, '1 gol real')
    .replace(/\b1 tiros reales\b/gi, '1 tiro real')
    .replace(/\b1 tarjetas reales\b/gi, '1 tarjeta real')
    .replace(/\b1 córners reales\b/gi, '1 córner real')
    .replace(/\b1 juegos reales\b/gi, '1 juego real');
}

function renderAutopsyBlock(entry) {
  const a = entry.actual?.autopsy;
  if (!a) return '';
  const simHtml = a.sim?.length
    ? `<table class="autopsy-table">
        <thead><tr><th>🔮 Simulación: lo que proyectó la página</th><th>Proyectado</th><th>Real</th><th>Error</th></tr></thead>
        <tbody>${a.sim
          .map(
            (s) => `<tr><td>${escapeHtml(s.label)}</td><td>${s.proj}</td><td><strong>${escapeHtml(fixSpanishPluralReal(s.real))}</strong></td><td class="${Math.abs(s.errPct ?? 0) >= 12 ? 'err-big' : 'err-ok'}">${s.err > 0 ? '+' : ''}${s.err}${s.errPct != null ? ` (${s.errPct > 0 ? '+' : ''}${s.errPct}%)` : ''}</td></tr>`
          )
          .join('')}</tbody>
      </table>`
    : '';
  const notes = (a.gameNotes || []).map((n) => `<li>${escapeHtml(n)}</li>`).join('');
  const misses = (a.misses || [])
    .map(
      (mm) => `<div class="autopsy-miss">
        <div class="am-head">❌ ${escapeHtml(mm.label)}: dijo <em>${escapeHtml(mm.predicted)}</em> → real <strong>${escapeHtml(fixSpanishPluralReal(mm.real))}</strong></div>
        <ul>${mm.causes.map((c) => `<li>${c.icon} ${escapeHtml(c.text)}</li>`).join('')}</ul>
        <div class="am-lesson">🎓 Lección: ${escapeHtml(mm.lesson)}</div>
      </div>`
    )
    .join('');
  if (!simHtml && !notes && !misses) return '';
  const ctxNote = a.hasContext
    ? ''
    : `<div class="autopsy-foot">ℹ️ Este partido se selló antes de la v16: no hay foto de la proyección pre-partido, solo datos reales.</div>`;
  return `
    <details class="hist-autopsy" ${a.misses?.length ? 'open' : ''}>
      <summary>🕵️ Autopsia del partido · ${a.misses?.length ? `${a.misses.length} fallo(s) estudiado(s)` : 'todo lo evaluado salió bien'}</summary>
      ${simHtml}
      ${notes ? `<ul class="autopsy-notes">${notes}</ul>` : ''}
      ${misses}
      ${ctxNote}
      <div class="autopsy-foot">Las causas son hipótesis automáticas a partir del boxscore oficial de ESPN (no ve jugadas ni tácticas).</div>
    </details>`;
}

function renderDossierSection() {
  const box = document.getElementById('dossierBody');
  if (!box) return;
  dossier.ingestEntries(history.entries);
  const r = dossier.getReport();
  const settled = history.entries.filter((e) => e.actual?.settled);
  const withFacts = settled.filter((e) => e.actual.facts).length;
  const withCtx = settled.filter((e) => e.context).length;
  const ppSealed = history.entries.filter((e) => e.playerPicks?.length).length;
  const ppGraded = settled.reduce((s, e) => s + (e.actual.checks || []).filter((c) => c.key === 'player_prop').length, 0);
  const ppHits = settled.reduce((s, e) => s + (e.actual.checks || []).filter((c) => c.key === 'player_prop' && c.hit).length, 0);

  const st = document.getElementById('dossierStatus');
  if (st) {
    st.innerHTML = `📚 Cobertura del estudio (historial de 90 días): <strong>${withFacts}/${settled.length}</strong> partidos terminados con boxscore estudiado · <strong>${withCtx}</strong> con foto pre-partido · 🧑‍🎤 <strong>${ppSealed}</strong> partidos con props de jugador sellados · props calificados: <strong>${ppHits}/${ppGraded}</strong> acertados`;
  }

  const topCause = r.topCauses[0];
  const kpis = `
    <div class="dos-kpi"><span>Partidos estudiados</span><strong>${r.games}</strong></div>
    <div class="dos-kpi"><span>Pronósticos revisados</span><strong>${r.checks}</strong></div>
    <div class="dos-kpi"><span>Fallos diagnosticados</span><strong style="color:#f87171">${r.misses}</strong></div>
    <div class="dos-kpi"><span>Causa más común</span><strong style="font-size:12px">${topCause ? `${topCause.icon} ${escapeHtml(topCause.text.slice(0, 48))}… (${topCause.pct}%)` : '—'}</strong></div>`;

  const causesHtml = r.topCauses.length
    ? r.topCauses
        .map(
          (c) => `<div class="dos-cause"><div class="dos-cause-top"><span>${c.icon} ${escapeHtml(c.text.length > 90 ? c.text.slice(0, 90) + '…' : c.text)}</span><strong>${c.count} × (${c.pct}%)</strong></div><div class="dos-bar"><div style="width:${Math.min(100, c.pct * 2)}%"></div></div></div>`
        )
        .join('')
    : `<p class="pp-note">Aún no hay fallos estudiados. En cuanto terminen partidos sellados, aquí aparecerá el porqué de cada fallo.</p>`;

  const biasHtml = r.bias.length
    ? `<table class="markets-table"><thead><tr><th>Deporte · Mercado</th><th>n</th><th>Error medio</th><th>Qué sugiere</th></tr></thead><tbody>${r.bias
        .map(
          (b) => `<tr><td><strong>${escapeHtml(b.sport.toUpperCase())}</strong> · ${escapeHtml(b.label)}</td><td>${b.n}</td><td style="font-family:'JetBrains Mono',monospace;color:${Math.abs(b.meanPct) >= 6 ? '#fbbf24' : '#94a3b8'}">${b.meanErr > 0 ? '+' : ''}${b.meanErr} (${b.meanPct > 0 ? '+' : ''}${b.meanPct}%)</td><td style="font-size:11.5px">${escapeHtml(b.suggestion)}</td></tr>`
        )
        .join('')}</tbody></table>`
    : `<p class="pp-note">Se llena cuando hay ≥2 partidos con proyección pre-partido y resultado real del mismo mercado.</p>`;

  const casesHtml = r.recent.length
    ? r.recent
        .slice(0, 15)
        .map(
          (c) => `<div class="dos-case">
            <div class="dos-case-head">${c.emoji || '🏟️'} <strong>${escapeHtml(c.home)} vs ${escapeHtml(c.away)}</strong> · ${escapeHtml(c.score || '')} <span class="hb-hint">${escapeHtml(c.league || '')}</span></div>
            ${c.misses
              .map(
                (mm) => `<div class="autopsy-miss"><div class="am-head">❌ ${escapeHtml(mm.label)}: <em>${escapeHtml(mm.predicted)}</em> → <strong>${escapeHtml(fixSpanishPluralReal(mm.real))}</strong></div><ul>${mm.causes.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul><div class="am-lesson">🎓 ${escapeHtml(mm.lesson)}</div></div>`
              )
              .join('')}
          </div>`
        )
        .join('')
    : `<p class="pp-note">Sin casos todavía.</p>`;

  box.innerHTML = `
    <div class="dossier-kpis">${kpis}</div>
    <div class="dossier-grid">
      <div class="deep-card"><h4>❓ ¿Por qué falla la página? (causas más repetidas)</h4>${causesHtml}</div>
      <div class="deep-card"><h4>📐 Sesgos de proyección (proyectado vs real, acumulado)</h4>${biasHtml}</div>
    </div>
    <div class="deep-card" style="margin-top:10px"><h4>📁 Expedientes de los últimos fallos</h4>${casesHtml}</div>
    <div class="autopsy-foot">Aprender ≠ adivinar: el expediente muestra patrones reales de cada partido cerrado para identificar qué mercados rinden mejor.</div>`;
}

async function runLearningCycle(manual = false) {
  if (learningBusy) return;
  learningBusy = true;
  try {
    const sealed = await sealPlayerPicksForUpcoming(state.matches, history, { maxPerRun: manual ? 6 : 3 });
    const studied = await studyPastGames(history, { limit: manual ? 12 : 5 });
    const ingested = dossier.ingestEntries(history.entries);
    if (manual) {
      showToast(`🕵️ Expediente: ${studied} partido(s) estudiados · ${sealed} partidos con props de jugador sellados · ${ingested} autopsias nuevas`);
    }
    if (state.view === 'history') renderHistoryView();
  } catch {
    // silencioso: se reintenta en el próximo ciclo
  } finally {
    learningBusy = false;
  }
}

function renderHistoryCard(entry) {
  const isSettled = !!entry.actual?.settled;
  const rows = isSettled
    ? (entry.actual.checks || []).map((c) => ({
        key: c.key,
        label: HIST_MARKET_LABELS[c.key] || `📊 ${c.label || c.key}`,
        predicted: c.predicted,
        real: fixSpanishPluralReal(c.real),
        state: c.hit ? 'hit' : 'miss',
      }))
    : buildPendingPreviewRows(entry);

  let cardTone = '';
  let statusBadge = `<span class="hist-status-pill pending">⏳ Sellado Pre-Partido</span>`;
  if (isSettled) {
    const hits = rows.filter((r) => r.state === 'hit').length;
    const total = rows.length;
    if (hits === total) cardTone = 'settled-all-hit';
    else if (hits === 0) cardTone = 'settled-all-miss';
    else cardTone = 'settled-mixed';
    statusBadge = `<span class="hist-status-pill verified">✅ Final ${escapeHtml(entry.actual.scoreStr)} · ${hits}/${total}</span>`;
  }

  const lockedStr = entry.lockedAtISO ? formatLocalDateShort(entry.lockedAtISO) : 'Pre-partido';
  const kickoffStr = entry.kickoffISO ? formatLocalDateShort(entry.kickoffISO) : '—';
  const recTag = entry.prediction?.recommended
    ? `<span class="tag-mini" style="background:rgba(16,185,129,0.2);color:#34d399;margin-left:6px">⭐ ${entry.prediction.probPct}%</span>`
    : `<span class="tag-mini" style="background:rgba(148,163,184,0.18);color:#cbd5e1;margin-left:6px">${entry.prediction?.probPct || 0}%</span>`;

  const espnUrl = getEspnVerifyUrl(entry);
  const sealBadge =
    entry._integrity === 'tampered'
      ? `<span class="seal-tag bad">🚨 REGISTRO ALTERADO</span>`
      : entry.sealVersion === 'sha256-v6' && entry.sealHash
      ? `<span class="seal-tag" title="Registro verificado antes del inicio">🔐 Sellado Pre-Inicio OK</span>`
      : `<span class="seal-tag legacy">🔒 Sellado Pre-Inicio</span>`;

  return `
    <article class="hist-card ${cardTone}">
      <div class="hist-card-head">
        <div>
          <div class="hist-league">${entry.emoji || '🏟️'} ${escapeHtml(entry.leagueLabel)} ${recTag}</div>
          <div class="hist-matchup">${escapeHtml(entry.homeName)} vs ${escapeHtml(entry.awayName)}</div>
          <div class="hist-meta">
            🕒 Inicio: ${escapeHtml(kickoffStr)} CDMX · 🔒 Sellado: ${escapeHtml(lockedStr)}
            ${!isSettled && entry.kickoffISO ? `<span class="hist-timer-inline" data-timer-mode="pre" data-timer-iso="${escapeHtml(entry.kickoffISO)}">${escapeHtml(getTimerText('pre', entry.kickoffISO))}</span>` : ''}
          </div>
        </div>
        ${statusBadge}
      </div>

      <table class="hist-table">
        <thead>
          <tr>
            <th>Mercado</th>
            <th>Lo que dijo la página</th>
            <th>Lo que sucedió en realidad</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
            <tr class="${state.histMarket !== 'all' && r.key === state.histMarket ? 'hc-check highlight-market' : ''}">
              <td><strong>${escapeHtml(r.label)}</strong></td>
              <td>${escapeHtml(r.predicted)}</td>
              <td><strong>${escapeHtml(r.real)}</strong></td>
              <td>
                ${
                  r.state === 'hit'
                    ? `<span class="res-badge hit">✅ Acierto</span>`
                    : r.state === 'miss'
                    ? `<span class="res-badge miss">❌ Fallo</span>`
                    : `<span class="res-badge wait">⏳ En espera</span>`
                }
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      ${renderAutopsyBlock(entry)}

      <div class="hist-proof-row">
        ${sealBadge}
        ${espnUrl ? `<a class="espn-proof-link" href="${escapeHtml(espnUrl)}" target="_blank" rel="noopener noreferrer">🔗 Comprobar Resultado Oficial en ESPN ↗</a>` : ''}
      </div>
    </article>
  `;
}

// =========================================================================
// DRAFTEA OFFICIAL HUB & BOOSTER +EV CALCULATOR
// =========================================================================
function updateDrafteaCalculator() {
  const prob = Math.max(1, Math.min(99, Number(el.calcProb.value) || 80));
  const baseOdds = Math.max(1.01, Number(el.calcOdds.value) || 1.28);
  const boostPct = Math.max(0, Math.min(200, Number(el.calcBoost.value) || 0));
  const bankroll = Math.max(1, Number(el.calcBankroll.value) || 40);

  const boostedOdds = applyDrafteaBooster(baseOdds, boostPct, DRAFTEA_LIMITS.maxOdds);
  const baseEV = computeEVandKelly(prob, baseOdds, bankroll);
  const boostEV = computeEVandKelly(prob, boostedOdds, bankroll);
  const payout = +(boostedOdds * bankroll).toFixed(2);
  const extraMXN = +((boostedOdds - baseOdds) * bankroll).toFixed(2);

  const verdictHtml = boostEV.isPositiveEV
    ? `<div style="color:#34d399;font-weight:900;font-size:14px">✅ BOOSTER CON VALOR REAL (+${boostEV.evPct}% EV) — ¡SÍ CONVIENE!</div>`
    : `<div style="color:#f87171;font-weight:900;font-size:14px">🚫 SIN VALOR MATEMÁTICO (${boostEV.evPct}% EV) — La casa aún se queda con margen</div>`;

  el.calcResultBox.innerHTML = `
    ${verdictHtml}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <div>Momio base: <strong>${baseOdds.toFixed(2)}x</strong> (${baseEV.evPct >= 0 ? '+' : ''}${baseEV.evPct}% EV)</div>
      <div>Con Booster (+${boostPct}%): <strong style="color:#c084fc">${boostedOdds.toFixed(2)}x</strong></div>
      <div>Cuota justa real: <strong>${boostEV.fairOdds}x</strong></div>
      <div>Ganancia est.: <strong style="color:#34d399">$${payout} MXN</strong> ${extraMXN > 0 ? `(<span style="color:#fbbf24">+$${extraMXN} extra</span>)` : ''}</div>
    </div>
    <div style="font-size:12px;color:#94a3b8">
      📐 Criterio de Kelly (¼ Kelly conservador): ${
        boostEV.suggestedMXN > 0
          ? `<strong style="color:#34d399">Apostar ~$${boostEV.suggestedMXN} MXN</strong> (${boostEV.fracKellyPct}% de tu banca)`
          : 'No apostar fuerte — valor esperado negativo o neutro.'
      }
    </div>
  `;
}

async function loadDrafteaNewsOnce() {
  if (state.drafteaLoaded) return;
  state.drafteaLoaded = true;
  if (el.drafteaUpdatesList) el.drafteaUpdatesList.innerHTML = '';
}

// =========================================================================
// V36 TOP-OF-MODAL LIVE TELEMETRY STRIP (Minute/Clock + Live Counters)
// =========================================================================
function buildModalLiveTickerHtml(m, deep = null) {
  if (!m) return '';
  const isLive = m.state === 'in';
  const isPost = m.state === 'post';
  const hScore = parseInt(m.home?.score ?? '0', 10) || 0;
  const aScore = parseInt(m.away?.score ?? '0', 10) || 0;
  const chips = [];
  let siegeHtml = '';

  const teamsBox = deep?.rawSummary?.boxscore?.teams;
  const readBoxPair = (namesList) => {
    if (!Array.isArray(teamsBox) || teamsBox.length < 2) return null;
    const bH = teamsBox.find((t) => String(t.team?.id) === String(m.home.id)) || teamsBox[0];
    const bA = teamsBox.find((t) => String(t.team?.id) === String(m.away.id)) || teamsBox[1];
    const findVal = (tb) => {
      for (const nm of namesList) {
        const st = (tb?.statistics || []).find((s) => String(s.name || '').toLowerCase() === nm);
        if (st && st.displayValue !== undefined && st.displayValue !== '') return String(st.displayValue);
      }
      return null;
    };
    const hvRaw = findVal(bH);
    const avRaw = findVal(bA);
    if (hvRaw === null && avRaw === null) return null;
    const numOf = (raw) => {
      if (raw === null) return null;
      const mFirst = String(raw).trim().match(/^(-?\d+(?:\.\d+)?)/);
      return mFirst ? parseFloat(mFirst[1]) : null;
    };
    const hN = numOf(hvRaw);
    const aN = numOf(avRaw);
    return { hvRaw: hvRaw ?? '0', avRaw: avRaw ?? '0', hN, aN, tot: hN !== null && aN !== null ? +(hN + aN).toFixed(1) : null };
  };

  if (isLive || isPost) {
    const scoreLbl = m.sport === 'soccer' || m.sport === 'nhl' ? 'Goles' : m.sport === 'mlb' ? 'Carreras' : 'Puntos';
    chips.push({ icon: m.emoji, label: scoreLbl, total: String(hScore + aScore), split: `${hScore}-${aScore}` });

    if (m.sport === 'soccer') {
      const cor = readBoxPair(['woncorners', 'cornerkicks']);
      const sh = readBoxPair(['totalshots', 'shotssummary']);
      const sot = readBoxPair(['shotsontarget']);
      let sav = readBoxPair(['saves']);
      if (!sav && sot && sot.hN !== null && sot.aN !== null) {
        const hSv = Math.max(0, Math.round(sot.aN - aScore));
        const aSv = Math.max(0, Math.round(sot.hN - hScore));
        sav = { hN: hSv, aN: aSv, tot: hSv + aSv };
      }
      let yc = readBoxPair(['yellowcards']);
      const rc = readBoxPair(['redcards']);
      if (!yc && Array.isArray(deep?.rawSummary?.keyEvents)) {
        let hK = 0, aK = 0;
        for (const ke of deep.rawSummary.keyEvents) {
          const kt = String(ke?.type?.text || '').toLowerCase();
          if (!/yellow|red/.test(kt)) continue;
          if (String(ke?.team?.id) === String(m.home.id)) hK++;
          else if (String(ke?.team?.id) === String(m.away.id)) aK++;
        }
        yc = { hN: hK, aN: aK, tot: hK + aK };
      }
      const pos = readBoxPair(['possessionpct']);
      if (cor && cor.tot !== null) chips.push({ icon: '🚩', label: 'Córners', total: String(cor.tot), split: `${cor.hN}-${cor.aN}` });
      if (sh && sh.tot !== null) chips.push({ icon: '🎯', label: 'Tiros', total: String(sh.tot), split: `${sh.hN}-${sh.aN}` });
      if (sot && sot.tot !== null) chips.push({ icon: '🥅', label: 'Al Arco', total: String(sot.tot), split: `${sot.hN}-${sot.aN}` });
      if (sav && sav.tot !== null) chips.push({ icon: '🧤', label: 'Atajadas', total: String(sav.tot), split: `${sav.hN}-${sav.aN}` });
      if (yc && yc.tot !== null) {
        const hCards = (yc.hN || 0) + (rc?.hN || 0);
        const aCards = (yc.aN || 0) + (rc?.aN || 0);
        chips.push({ icon: '🟨', label: 'Tarjetas', total: String(hCards + aCards), split: `${hCards}-${aCards}` });
      }
      if (pos && pos.hN !== null && pos.aN !== null) chips.push({ icon: '📊', label: 'Posesión', total: `${Math.round(pos.hN)}%-${Math.round(pos.aN)}%`, split: '' });

      // V36 Live Siege Trigger (when one team dominates shots/corners while tied or trailing!)
      if (isLive && sh && sh.hN !== null && sh.aN !== null) {
        if (sh.hN - sh.aN >= 6 && hScore <= aScore) {
          siegeHtml = `<span class="mlt-siege-pill">🔥 Asedio en vivo: ${escapeHtml(m.home.name)} (${sh.hN}-${sh.aN} tiros${cor ? `, ${cor.hN}-${cor.aN} córners` : ''})</span>`;
        } else if (sh.aN - sh.hN >= 6 && aScore <= hScore) {
          siegeHtml = `<span class="mlt-siege-pill">🔥 Asedio en vivo: ${escapeHtml(m.away.name)} (${sh.aN}-${sh.hN} tiros${cor ? `, ${cor.aN}-${cor.hN} córners` : ''})</span>`;
        }
      }
    } else if (['nba', 'ncaab', 'ncaaw', 'euroleague'].includes(m.sport)) {
      const reb = readBoxPair(['totalrebounds', 'rebounds']);
      const ast = readBoxPair(['assists']);
      const tpm = readBoxPair(['threepointfieldgoalsmade-threepointfieldgoalsattempted', 'threepointfieldgoalsmade']);
      const stl = readBoxPair(['steals']);
      const blk = readBoxPair(['blocks']);
      const fg = readBoxPair(['fieldgoalpct']);
      if (reb && reb.tot !== null) chips.push({ icon: '💪', label: 'Rebotes', total: String(reb.tot), split: `${reb.hN}-${reb.aN}` });
      if (ast && ast.tot !== null) chips.push({ icon: '🤝', label: 'Asist.', total: String(ast.tot), split: `${ast.hN}-${ast.aN}` });
      if (tpm && tpm.tot !== null) chips.push({ icon: '🌀', label: 'Triples', total: String(tpm.tot), split: `${tpm.hN}-${tpm.aN}` });
      if (stl && stl.tot !== null) chips.push({ icon: '⚡', label: 'Robos', total: String(stl.tot), split: `${stl.hN}-${stl.aN}` });
      if (blk && blk.tot !== null) chips.push({ icon: '🖐️', label: 'Bloqueos', total: String(blk.tot), split: `${blk.hN}-${blk.aN}` });
      if (fg && fg.hN !== null && fg.aN !== null) chips.push({ icon: '🎯', label: 'FG%', total: `${fg.hN}%-${fg.aN}%`, split: '' });
    } else if (m.sport === 'nfl' || m.sport === 'ncaaf') {
      const yds = readBoxPair(['totalyards']);
      const pass = readBoxPair(['netpassingyards']);
      const rush = readBoxPair(['rushingyards']);
      const to = readBoxPair(['turnovers']);
      const fd = readBoxPair(['firstdowns']);
      if (yds && yds.tot !== null) chips.push({ icon: '📏', label: 'Yds Totales', total: String(yds.tot), split: `${yds.hN}-${yds.aN}` });
      if (pass && pass.tot !== null) chips.push({ icon: '🎯', label: 'Yds Pase', total: String(pass.tot), split: `${pass.hN}-${pass.aN}` });
      if (rush && rush.tot !== null) chips.push({ icon: '🏃', label: 'Yds Tierra', total: String(rush.tot), split: `${rush.hN}-${rush.aN}` });
      if (to && to.tot !== null) chips.push({ icon: '🔄', label: 'Pérdidas', total: String(to.tot), split: `${to.hN}-${to.aN}` });
      if (fd && fd.tot !== null) chips.push({ icon: '📐', label: '1st Downs', total: String(fd.tot), split: `${fd.hN}-${fd.aN}` });
    } else if (m.sport === 'nhl') {
      const sh = readBoxPair(['shotstotal', 'shots']);
      const sav = readBoxPair(['saves']);
      const hits = readBoxPair(['hits']);
      if (sh && sh.tot !== null) chips.push({ icon: '🎯', label: 'Tiros', total: String(sh.tot), split: `${sh.hN}-${sh.aN}` });
      if (sav && sav.tot !== null) chips.push({ icon: '🧤', label: 'Atajadas', total: String(sav.tot), split: `${sav.hN}-${sav.aN}` });
      if (hits && hits.tot !== null) chips.push({ icon: '💥', label: 'Golpes', total: String(hits.tot), split: `${hits.hN}-${hits.aN}` });
    } else if (deep?.liveBoxStats?.length) {
      for (const bs of deep.liveBoxStats.slice(0, 4)) {
        chips.push({ icon: '📊', label: bs.label, total: `${bs.homeVal}-${bs.awayVal}`, split: '' });
      }
    }

    const clockText = m.statusDetail || (isLive ? 'EN VIVO' : 'FINAL');
    const chipsHtml = chips
      .map(
        (c) =>
          `<span class="mlt-chip">${c.icon} ${escapeHtml(c.label)}: <strong>${escapeHtml(c.total)}</strong>${c.split ? ` <small>(${escapeHtml(c.split)})</small>` : ''}</span>`
      )
      .join('');

    return {
      cls: isLive ? 'mlt-live' : 'mlt-post',
      html: `
        <div class="mlt-top-row">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="mlt-status-pill">${isLive ? '🔴 EN VIVO' : '🏁 FINAL'} · ${escapeHtml(clockText)}</span>
            <span class="mlt-score-big">${escapeHtml(m.home.name)} ${hScore} - ${aScore} ${escapeHtml(m.away.name)}</span>
            ${siegeHtml}
          </div>
          ${isLive ? `<button type="button" class="mlt-refresh-btn" id="btnRefreshLiveTicker">🔄 Actualizar</button>` : `<span class="mlt-hint">Totales oficiales del partido (Loc-Vis)</span>`}
        </div>
        <div class="mlt-chips">${chipsHtml || '<span class="mlt-hint">Cargando estadísticas en vivo...</span>'}</div>
      `,
    };
  }

  // Pre-match: show clean expected-totals preview strip right at the top that switches to LIVE counters at kickoff!
  const smList = m.analysis?.statMarkets || [];
  const findProj = (key) => {
    const row = smList.find((r) => r.key === key);
    if (!row?.projection) return null;
    const mt = String(row.projection).match(/~\s*(\d+(?:\.\d+)?)/);
    return mt ? mt[1] : null;
  };
  const totEst = m.analysis?.smartTotal?.projected ?? m.analysis?.poisson?.expectedTotal ?? findProj('goals') ?? findProj('points');
  if (totEst) chips.push({ icon: m.emoji, label: m.sport === 'soccer' || m.sport === 'nhl' ? 'Est. Goles' : 'Est. Puntos', total: `~${totEst}`, split: '' });
  if (m.sport === 'soccer') {
    const cP = findProj('corners');
    const shP = findProj('shots');
    const sotP = findProj('sot');
    const kP = findProj('cards');
    if (cP) chips.push({ icon: '🚩', label: 'Est. Córners', total: `~${cP}`, split: '' });
    if (shP) chips.push({ icon: '🎯', label: 'Est. Tiros', total: `~${shP}`, split: '' });
    if (sotP) chips.push({ icon: '🥅', label: 'Al Arco', total: `~${sotP}`, split: '' });
    if (kP) chips.push({ icon: '🟨', label: 'Est. Tarjetas', total: `~${kP}`, split: '' });
  } else if (['nba', 'ncaab', 'ncaaw', 'euroleague'].includes(m.sport)) {
    const rP = findProj('rebounds');
    const aP = findProj('assists');
    const tP = findProj('threes');
    if (rP) chips.push({ icon: '💪', label: 'Est. Rebotes', total: `~${rP}`, split: '' });
    if (aP) chips.push({ icon: '🤝', label: 'Est. Asist.', total: `~${aP}`, split: '' });
    if (tP) chips.push({ icon: '🌀', label: 'Est. Triples', total: `~${tP}`, split: '' });
  } else if (m.sport === 'nfl' || m.sport === 'ncaaf') {
    const pP = findProj('passing');
    const rP = findProj('rushing');
    if (pP) chips.push({ icon: '🎯', label: 'Est. Pase', total: `~${pP} yds`, split: '' });
    if (rP) chips.push({ icon: '🏃', label: 'Est. Tierra', total: `~${rP} yds`, split: '' });
  }
  const diffMs = m.dateISO ? new Date(m.dateISO).getTime() - Date.now() : NaN;
  let cdTxt = m.dateISO ? `${formatLocalDateShort(m.dateISO)} CDMX` : 'Próximo';
  if (Number.isFinite(diffMs) && diffMs > 0) {
    const mins = Math.floor(diffMs / 60000);
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    cdTxt = hrs >= 24 ? `${formatLocalDateShort(m.dateISO)} CDMX` : hrs > 0 ? `Faltan ${hrs}h ${remM}m` : `Faltan ${remM}m`;
  }
  return {
    cls: 'mlt-pre',
    html: `
      <div class="mlt-top-row">
        <span class="mlt-status-pill">⏳ PRE-PARTIDO · ${escapeHtml(cdTxt)}</span>
        <span class="mlt-hint">🔴 Al iniciar verás aquí minuto y conteo en vivo (goles, córners, tiros, atajadas, rebotes...)</span>
      </div>
      ${chips.length ? `<div class="mlt-chips">${chips.map((c) => `<span class="mlt-chip">${c.icon} ${escapeHtml(c.label)}: <strong>${escapeHtml(c.total)}</strong></span>`).join('')}</div>` : ''}
    `,
  };
}

function mountModalLiveTicker(m, deep = null) {
  if (!el.modalLiveTicker) return;
  const built = buildModalLiveTickerHtml(m, deep);
  if (!built) {
    el.modalLiveTicker.classList.add('hidden');
    el.modalLiveTicker.innerHTML = '';
    return;
  }
  el.modalLiveTicker.className = `modal-live-ticker ${built.cls}`;
  el.modalLiveTicker.innerHTML = built.html;
  el.modalLiveTicker.querySelector('#btnRefreshLiveTicker')?.addEventListener('click', () => {
    showToast('🔄 Actualizando minuto y estadísticas en vivo...');
    openDeepModal(m);
  });
}

// =========================================================================
// 5-TAB DEEP INVESTIGATION MODAL (V4 QUANT + OFFICIAL + COMMENTATORS)
// =========================================================================
async function openDeepModal(m, activeTab = 'overview') {
  logMatchViewSilently(m);
  mountModalLiveTicker(m, null);
  el.modalLeague.textContent = `${m.emoji} ${m.leagueLabel}`;
  el.modalTitle.textContent = `${m.home.fullName} vs ${m.away.fullName}`;
  el.modalSub.textContent = `${formatLocalDateShort(m.dateISO)} CDMX · ${m.venue.name}${m.venue.city ? ', ' + m.venue.city : ''}${m.broadcast ? ' · 📺 ' + m.broadcast : ''}`;
  el.modalBody.innerHTML = `
    <div class="empty-state">
      <div class="spinner large"></div>
      <p><strong>Analizando el partido en tiempo real...</strong></p>
      <p style="font-size:12px">Últimos 10 partidos · Bajas y alineaciones · Mercados y jugadores · Clima y sede · Prensa previa</p>
    </div>
  `;
  el.deepModal.classList.add('open');
  el.deepModal.setAttribute('aria-hidden', 'false');

  const deep = await runFullMatchInvestigation(m);
  mountModalLiveTicker(m, deep);
  const { analysis } = m;
  const rv = deep.refinedVerdict;
  const w = deep.weather;

  const weatherHtml = w?.available
    ? `
      <ul class="deep-list">
        <li>🏟️ <strong>Cancha:</strong> ${w.isIndoor ? 'Techado (Indoor — 0% viento/lluvia)' : 'Aire Libre (Outdoor)'}</li>
        <li>⛰️ <strong>Altitud exacta:</strong> ${w.elevation !== null ? w.elevation + ' msnm' : 'Nivel del mar'}</li>
        <li>🌡️ <strong>Clima a la hora del juego:</strong> ${escapeHtml(w.condition)} · <strong>${w.tempC}°C</strong></li>
        <li>💧 <strong>Humedad:</strong> ${w.humidity}% · 🌧️ <strong>Lluvia:</strong> ${w.rainProb}% (${w.rainMm} mm) · 💨 <strong>Viento:</strong> ${w.windKmh} km/h</li>
        ${deep.officialInfo.referees.length ? `<li>⚖️ <strong>Árbitros oficiales asignados:</strong> ${escapeHtml(deep.officialInfo.referees.join(', '))}</li>` : ''}
        ${deep.officialInfo.broadcast ? `<li>📺 <strong>Transmisión oficial:</strong> ${escapeHtml(deep.officialInfo.broadcast)}</li>` : ''}
      </ul>
      ${w.alerts.length ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:5px">${w.alerts.map((a) => `<div class="risk-pill">${escapeHtml(a)}</div>`).join('')}</div>` : '<p style="margin-top:8px;font-size:12px;color:#34d399">✅ Sin alertas climáticas extremas.</p>'}
    `
    : `<p style="font-size:12.5px;color:#94a3b8">${escapeHtml(w?.summary || 'Clima no disponible para esta sede.')}</p>`;

  // V7 / V33 Live In-Game Super-Inteligencia Banner + Quarter/Half Linescores + Official Live Boxscore + Top Live Players!
  const buildLiveLinescoresHtml = () => {
    const comps = deep.rawSummary?.header?.competitions?.[0]?.competitors;
    if (!Array.isArray(comps) || comps.length < 2) return '';
    const cH = comps.find((c) => c.homeAway === 'home') || comps[0];
    const cA = comps.find((c) => c.homeAway === 'away') || comps[1];
    const lsH = Array.isArray(cH?.linescores) ? cH.linescores : [];
    const lsA = Array.isArray(cA?.linescores) ? cA.linescores : [];
    const cols = Math.max(lsH.length, lsA.length);
    if (!cols) return '';
    const pPrefix = m.sport === 'nhl' ? 'P' : m.sport === 'mlb' ? 'I' : m.sport === 'soccer' ? 'T' : 'Q';
    return `<div style="margin-top:8px;overflow-x:auto">
      <table class="markets-table">
        <thead><tr><th>Parciales En Vivo</th>${Array.from({ length: cols }, (_, i) => `<th>${pPrefix}${i + 1}</th>`).join('')}<th>Total</th></tr></thead>
        <tbody>
          <tr><td><strong>🏠 ${escapeHtml(m.home.name)}</strong></td>${Array.from({ length: cols }, (_, i) => `<td>${escapeHtml(lsH[i]?.displayValue ?? lsH[i]?.value ?? '—')}</td>`).join('')}<td><strong>${escapeHtml(m.home.score || cH?.score || '0')}</strong></td></tr>
          <tr><td><strong>✈️ ${escapeHtml(m.away.name)}</strong></td>${Array.from({ length: cols }, (_, i) => `<td>${escapeHtml(lsA[i]?.displayValue ?? lsA[i]?.value ?? '—')}</td>`).join('')}<td><strong>${escapeHtml(m.away.score || cA?.score || '0')}</strong></td></tr>
        </tbody>
      </table>
    </div>`;
  };

  const buildLivePlayersBoxHtml = () => {
    const bp = deep.rawSummary?.boxscore?.players;
    if (!Array.isArray(bp) || !bp.length) return '';
    const blocks = [];
    for (const tm of bp.slice(0, 2)) {
      const tmName = tm.team?.shortDisplayName || tm.team?.displayName || '';
      const cat = (tm.statistics || []).find((st) => Array.isArray(st.athletes) && st.athletes.length) || null;
      if (!cat) continue;
      const labels = (cat.labels || []).slice(0, 6);
      const topAth = cat.athletes.filter((a) => Array.isArray(a.stats) && a.stats.length).slice(0, 5);
      if (!topAth.length) continue;
      blocks.push(`<div style="margin-top:8px;overflow-x:auto">
        <div style="font-size:11px;font-weight:800;color:#7dd3fc;margin-bottom:4px">${m.emoji} Boxscore En Vivo · ${escapeHtml(tmName)} (${escapeHtml(cat.text || cat.name || 'Jugadores')})</div>
        <table class="markets-table">
          <thead><tr><th>Jugador</th>${labels.map((lb) => `<th>${escapeHtml(lb)}</th>`).join('')}</tr></thead>
          <tbody>
            ${topAth
              .map(
                (a) =>
                  `<tr><td><strong>${escapeHtml(a.athlete?.shortName || a.athlete?.displayName || '')}</strong></td>${labels
                    .map((_, idx) => `<td>${escapeHtml(a.stats[idx] ?? '—')}</td>`)
                    .join('')}</tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`);
    }
    return blocks.join('');
  };

  const liveModalHtml =
    m.state === 'in'
      ? `<div class="deep-card full live-deep-box">
          <h4>🔴 Marcador y Telemetría en Tiempo Real · ${escapeHtml(m.statusDetail || 'EN VIVO')} (${escapeHtml(m.home.name)} ${escapeHtml(m.home.score || '0')} - ${escapeHtml(m.away.score || '0')} ${escapeHtml(m.away.name)})</h4>
          ${
            deep.liveIntel
              ? `<p style="font-size:12.5px;margin-bottom:10px;color:#fecdd3;font-weight:700">${escapeHtml(deep.liveIntel.liveVerdict)}</p>
                 <div class="phys-metric-grid">
                   <div class="phys-stat-box">
                     <div class="phys-stat-label">Prob. En Vivo (${escapeHtml(deep.liveIntel.liveFavName)})</div>
                     <div class="phys-stat-val" style="color:#34d399">${deep.liveIntel.liveWinProbPct}%</div>
                     <div class="phys-stat-sub">Pre-partido: ${analysis.probPct}%</div>
                   </div>
                   ${(deep.liveIntel.allMetrics || deep.liveIntel.metrics || [])
                     .slice(0, 3)
                     .map(
                       (lm) => `<div class="phys-stat-box"><div class="phys-stat-label">${escapeHtml(lm.label)}</div><div class="phys-stat-val" style="font-size:15px">${escapeHtml(lm.val)}</div></div>`
                     )
                     .join('')}
                 </div>`
              : `<p style="font-size:12px;color:#fecdd3;margin-bottom:8px">Partido en curso · Marcador oficial sincronizado en tiempo real.</p>`
          }
          ${buildLiveLinescoresHtml()}
          ${
            deep.liveBoxStats?.length
              ? `<div style="margin-top:10px;overflow-x:auto">
                   <table class="markets-table">
                     <thead><tr><th>Estadística Oficial en Vivo</th><th>🏠 ${escapeHtml(m.home.name)}</th><th>✈️ ${escapeHtml(m.away.name)}</th></tr></thead>
                     <tbody>
                       ${deep.liveBoxStats
                         .map(
                           (bs) => `<tr><td><strong>${escapeHtml(bs.label)}</strong></td><td>${escapeHtml(bs.homeVal)}</td><td>${escapeHtml(bs.awayVal)}</td></tr>`
                         )
                         .join('')}
                     </tbody>
                   </table>
                 </div>`
              : ''
          }
          ${buildLivePlayersBoxHtml()}
        </div>`
      : '';

  // V8 Omnisport Invisible-Factors Radar Card inside Modal
  const omni = deep.omnisport || analysis.omnisport;
  const omniModalHtml = omni?.factors?.length
    ? `<div class="deep-card full">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
          <h4 style="margin:0">🕵️ Radar de Factores Invisibles Omnideporte (Lo que Otros No Ven)</h4>
          <span class="s-pill" style="background:${omni.hiddenRiskScore >= 58 ? 'rgba(239,68,68,0.2)' : omni.hiddenRiskScore >= 36 ? 'rgba(245,158,11,0.2)' : 'rgba(16,185,129,0.2)'}">
            ${escapeHtml(omni.riskGrade)} · Riesgo Oculto ${omni.hiddenRiskScore}/100
          </span>
        </div>
        <div class="omni-grid">
          ${omni.factors
            .map(
              (f) => `
            <div class="omni-item imp-${escapeHtml(f.impact)}">
              <div class="omni-cat">${f.icon} ${escapeHtml(f.category)}</div>
              <div class="omni-title">${escapeHtml(f.title)}</div>
              <div class="omni-detail">${escapeHtml(f.detail)}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>`
    : '';

  const tabOverview = `
    <div class="deep-grid">
      ${omniModalHtml}
      <div class="deep-card full" style="border-color:rgba(139,92,246,0.4);background:rgba(124,58,237,0.08)">
        <h4>🧠 Razonamiento Inteligente (Veredicto Refinado con Datos Reales)</h4>
        <ul class="deep-list">
          ${rv.narrative.map((line) => `<li>${formatBold(line)}</li>`).join('')}
          <li style="margin-top:4px;color:#a5f3fc">📌 <strong>Escenario Base:</strong> ${escapeHtml(analysis.baseScenario)}</li>
          <li style="color:#fca5a5">⚠️ <strong>Escenario de Riesgo #1:</strong> ${escapeHtml(analysis.mainRiskScenario)}</li>
        </ul>
      </div>

      <div class="deep-card full" style="border-color:rgba(56,189,248,0.35);background:rgba(56,189,248,0.06)">
        <h4>⚡ Toma de Decisiones Tácticas en Tiempo Real (Patrones Detectados)</h4>
        <ul class="deep-list">
          ${(deep.physMath?.tacticalDecisions || []).map((d) => `<li>${formatBold(d)}</li>`).join('')}
        </ul>
      </div>

      <div class="deep-card">
        <h4>🏆 Qué se Juegan y Motivación</h4>
        <ul class="deep-list">
          <li><strong>${escapeHtml(m.home.name)}:</strong> ${escapeHtml(deep.motivation.home.level)} — ${escapeHtml(deep.motivation.home.text)}</li>
          <li style="color:#94a3b8;font-size:11.5px">↳ ¿Conviene perder/rotar?: ${escapeHtml(deep.motivation.home.convienePerder)}</li>
          <li style="margin-top:6px"><strong>${escapeHtml(m.away.name)}:</strong> ${escapeHtml(deep.motivation.away.level)} — ${escapeHtml(deep.motivation.away.text)}</li>
          <li style="color:#94a3b8;font-size:11.5px">↳ ¿Conviene perder/rotar?: ${escapeHtml(deep.motivation.away.convienePerder)}</li>
        </ul>
      </div>

      <div class="deep-card">
        <h4>🧠 Modo de Juego y Reacción del Rival</h4>
        <ul class="deep-list">
          ${deep.tacticalClash.map((b) => `<li>${formatBold(b)}</li>`).join('')}
        </ul>
      </div>

      <div class="deep-card">
        <h4>✅ Factores Cuantitativos a Favor</h4>
        <ul class="deep-list">
          ${analysis.reasons.length ? analysis.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('') : '<li>Sin ventaja estadística marcada.</li>'}
        </ul>
      </div>

      <div class="deep-card">
        <h4>⚠️ Riesgos y Divergencias Detectadas</h4>
        <ul class="deep-list">
          ${analysis.risks.length ? analysis.risks.map((r) => `<li style="color:#fca5a5">${escapeHtml(r)}</li>`).join('') : '<li style="color:#34d399">✅ Sin banderas rojas graves detectadas.</li>'}
        </ul>
      </div>

      <div class="deep-card full">
        <h4>🌤️ Clima, Sede, Altitud y Datos Oficiales del Partido</h4>
        ${weatherHtml}
      </div>
    </div>
  `;

  const tabMarkets = `
    <div class="deep-card">
      <h4>📊 Matriz de Mercados y Estadísticas (Últimos 10 Partidos)</h4>
      ${
        deep.marketsTable.length
          ? `<div style="overflow-x:auto">
              <table class="markets-table">
                <thead>
                  <tr>
                    <th>Mercado</th>
                    <th>🏠 ${escapeHtml(m.home.name)}</th>
                    <th>✈️ ${escapeHtml(m.away.name)}</th>
                    <th>Proyección Matemática</th>
                    <th>Señal / Recomendación</th>
                  </tr>
                </thead>
                <tbody>
                  ${deep.marketsTable
                    .map(
                      (r) => `
                    <tr>
                      <td><strong>${escapeHtml(r.market)}</strong></td>
                      <td>${escapeHtml(r.homeVal)}</td>
                      <td>${escapeHtml(r.awayVal)}</td>
                      <td><strong>${escapeHtml(r.projection)}</strong></td>
                      <td>${escapeHtml(r.signal)}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<p style="font-size:12.5px;color:#94a3b8">Sin suficientes partidos previos para matriz de mercados.</p>`
      }
      ${
        deep.oddsList.length
          ? `<div style="margin-top:14px">
              <h4>💹 Comparativa de Casas de Referencia</h4>
              ${deep.oddsList
                .map(
                  (o) => `<div class="inj-row"><span><strong>${escapeHtml(o.provider)}</strong> · ${escapeHtml(o.details || 'Moneyline')}</span><span>${o.homeDec ? `${escapeHtml(m.home.name)} ${o.homeDec}x` : ''} ${o.awayDec ? `/ ${escapeHtml(m.away.name)} ${o.awayDec}x` : ''} ${o.overUnder ? `· Total ${o.overUnder}` : ''}</span></div>`
                )
                .join('')}
            </div>`
          : ''
      }
    </div>
  `;

  const render10Box = (games, summary10, label) => {
    const pills = summary10
      ? `<div class="summary-pills">
          <span class="s-pill">📊 ${summary10.n} PJ: ${escapeHtml(summary10.recordStr)}</span>
          <span class="s-pill">${escapeHtml(summary10.streakLabel)}</span>
          <span class="s-pill">🏟️ ${escapeHtml(summary10.splitLabel)}: ${escapeHtml(summary10.splitStr)}</span>
          <span class="s-pill">🔋 Descanso: ${summary10.daysRest !== null ? summary10.daysRest + ' día(s)' : 'N/D'}</span>
        </div>`
      : '';
    const rows = games.length
      ? games
          .map(
            (g) => `
          <div class="inj-row">
            <span>${escapeHtml(g.date)} · ${g.isHome ? '🏠 vs' : '✈️ @'} <strong>${escapeHtml(g.oppName)}</strong></span>
            <span><strong>${escapeHtml(g.scoreStr)}</strong> ${g.result === 'W' ? '🟢' : g.result === 'L' ? '🔴' : '🟡'}</span>
          </div>`
          )
          .join('')
      : `<p style="font-size:12px;color:#64748b">Sin calendario reciente disponible para ${escapeHtml(label)}.</p>`;
    return pills + rows;
  };

  const sharedHtml = deep.sharedOpponents.length
    ? `<table class="markets-table">
        <thead><tr><th>Rival Compartido</th><th>🏠 ${escapeHtml(m.home.name)}</th><th>✈️ ${escapeHtml(m.away.name)}</th></tr></thead>
        <tbody>
          ${deep.sharedOpponents
            .map(
              (s) => `<tr><td><strong>${escapeHtml(s.opponent)}</strong></td><td>${escapeHtml(s.homeResult)} <span style="color:#64748b">(${escapeHtml(s.homeDate)})</span></td><td>${escapeHtml(s.awayResult)} <span style="color:#64748b">(${escapeHtml(s.awayDate)})</span></td></tr>`
            )
            .join('')}
        </tbody>
      </table>`
    : `<p style="font-size:12px;color:#64748b">No compartieron rivales dentro de sus últimos 10 partidos oficiales.</p>`;

  const h2hHtml = deep.headToHead.length
    ? deep.headToHead
        .slice(0, 6)
        .map(
          (h) => `<div class="inj-row"><span>${escapeHtml(h.date)} · ${escapeHtml(h.league || m.leagueLabel)}</span><span><strong>${escapeHtml(h.score)}</strong> (${escapeHtml(h.result || '-')})</span></div>`
        )
        .join('')
    : `<p style="font-size:12px;color:#64748b">Sin enfrentamientos directos recientes registrados en este feed.</p>`;

  const tabHistory = `
    <div class="deep-grid">
      <div class="deep-card">
        <h4>📅 Últimos 10 Partidos — 🏠 ${escapeHtml(m.home.name)}</h4>
        ${render10Box(deep.homeGames, deep.h10, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>📅 Últimos 10 Partidos — ✈️ ${escapeHtml(m.away.name)}</h4>
        ${render10Box(deep.awayGames, deep.a10, m.away.name)}
      </div>
      <div class="deep-card full">
        <h4>🤝 Rivales Compartidos</h4>
        ${sharedHtml}
      </div>
      <div class="deep-card full">
        <h4>⚔️ Historial Directo (H2H)</h4>
        ${h2hHtml}
      </div>
    </div>
  `;

  const renderInjList = (list, label) => {
    if (!list.length) return `<p style="font-size:12px;color:#34d399">✅ Sin bajas ni lesionados oficiales reportados para ${escapeHtml(label)}.</p>`;
    return list
      .slice(0, 12)
      .map(
        (i) => `
        <div class="inj-row">
          <span><strong>${escapeHtml(i.name)}</strong> ${i.pos ? `(${escapeHtml(i.pos)})` : ''} — ${escapeHtml(i.detail || 'Lesión / Descanso')}</span>
          <span class="inj-status">${escapeHtml(i.status)}</span>
        </div>`
      )
      .join('');
  };

  const renderLeaders = (list, label) => {
    if (!list.length) return `<p style="font-size:12px;color:#64748b">Líderes individuales disponibles al publicarse planillas de ${escapeHtml(label)}.</p>`;
    return list
      .map(
        (l) => `
        <div class="inj-row">
          <span><strong>${escapeHtml(l.player)}</strong> ${l.pos ? `(${escapeHtml(l.pos)})` : ''} · <span style="color:#94a3b8">${escapeHtml(l.category)}</span></span>
          <span style="color:#34d399;font-weight:800">${escapeHtml(l.value)}</span>
        </div>`
      )
      .join('');
  };

  const renderLineup = (lu, label) => {
    if (!lu?.players?.length) {
      return `<p style="font-size:12px;color:#64748b">Alineación titular oficial de ${escapeHtml(label)} se confirma 45–60 minutos antes del inicio.</p>`;
    }
    return `
      ${lu.formation ? `<div class="summary-pills"><span class="s-pill">📐 Formación: ${escapeHtml(lu.formation)}</span></div>` : ''}
      ${lu.players
        .map(
          (p) => `<div class="inj-row"><span>${p.jersey ? `#${escapeHtml(p.jersey)} ` : ''}<strong>${escapeHtml(p.name)}</strong> (${escapeHtml(p.pos || '-')})</span><span style="color:#94a3b8;font-size:11px">${escapeHtml(p.stats)}</span></div>`
        )
        .join('')}
    `;
  };

  const tabPlayers = `
    <div class="deep-grid">
      <div class="deep-card">
        <h4>🏥 Partes Médicos Oficiales — ${escapeHtml(m.home.name)}</h4>
        ${renderInjList(deep.injuries.home, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>🏥 Partes Médicos Oficiales — ${escapeHtml(m.away.name)}</h4>
        ${renderInjList(deep.injuries.away, m.away.name)}
      </div>
      <div class="deep-card">
        <h4>⭐ Líderes Individuales — ${escapeHtml(m.home.name)}</h4>
        ${renderLeaders(deep.leaders.home, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>⭐ Líderes Individuales — ${escapeHtml(m.away.name)}</h4>
        ${renderLeaders(deep.leaders.away, m.away.name)}
      </div>
      <div class="deep-card">
        <h4>📋 Alineación Titular — ${escapeHtml(m.home.name)}</h4>
        ${renderLineup(deep.lineups.home, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>📋 Alineación Titular — ${escapeHtml(m.away.name)}</h4>
        ${renderLineup(deep.lineups.away, m.away.name)}
      </div>
    </div>
  `;

  // --- TAB 5: OFFICIAL SOURCES + COMMENTATORS/ANALYSTS + COMMUNITY + NLP THERMOMETER ---
  const renderNewsCards = (list, icon, emptyText) =>
    list.length
      ? list
          .map(
            (n) => `
          <div class="news-item">
            <a class="news-link" href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">${icon} ${escapeHtml(n.title)}</a>
            <div class="news-meta">
              <span>${escapeHtml(n.source)}</span>
              ${n.date ? `<span>· ${escapeHtml(n.date)}</span>` : ''}
              ${(n.tags || []).map((t) => `<span class="buzz-tag">${escapeHtml(t)}</span>`).join('')}
            </div>
          </div>`
          )
          .join('')
      : `<p style="font-size:12px;color:#64748b">${emptyText}</p>`;

  const communityHtml = deep.buzz.community.length
    ? deep.buzz.community
        .map(
          (c) => `
          <div class="reddit-item">
            <a class="news-link" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">💬 ${escapeHtml(c.title)}</a>
            <div class="news-meta">
              <span><strong>${escapeHtml(c.subreddit)}</strong> · u/${escapeHtml(c.author)}</span>
              ${(c.tags || []).map((t) => `<span class="buzz-tag">${escapeHtml(t)}</span>`).join('')}
            </div>
            ${c.snippet ? `<p style="font-size:11.5px;color:#94a3b8">${escapeHtml(c.snippet)}</p>` : ''}
          </div>`
        )
        .join('')
    : `<p style="font-size:12px;color:#64748b">Sin hilos públicos recientes en Reddit para este partido todavía.</p>`;

  const th = deep.buzz.thermometer;
  const tabBuzz = `
    <div class="thermo-banner ${th.tone}">
      <div class="thermo-title">📊 Termómetro de Prensa Oficial y Comentaristas: ${escapeHtml(th.statusLabel)}</div>
      <div class="thermo-desc">${escapeHtml(th.summaryText)}</div>
      <div class="summary-pills" style="margin-top:4px;margin-bottom:0">
        <span class="s-pill">🏛️ Oficiales: ${deep.buzz.official.length}</span>
        <span class="s-pill">🎙️ Comentaristas: ${deep.buzz.commentators.length}</span>
        <span class="s-pill">💬 Comunidad: ${deep.buzz.community.length}</span>
        <span class="s-pill">🏥 Alertas lesión: ${th.counts.injury}</span>
        <span class="s-pill">🔄 Alertas rotación: ${th.counts.rotation}</span>
      </div>
    </div>

    <div class="buzz-grid-3">
      <div class="deep-card">
        <h4>🏛️ Fuentes Oficiales y Partes Médicos</h4>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${renderNewsCards(deep.buzz.official, '🏛️', 'Sin comunicados oficiales recientes todavía.')}
        </div>
      </div>

      <div class="deep-card">
        <h4>🎙️ Comentaristas, Analistas y Previas</h4>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${renderNewsCards(deep.buzz.commentators, '🎙️', 'Sin columnas de comentaristas indexadas aún para este cruce.')}
        </div>
      </div>

      <div class="deep-card">
        <h4>💬 Comunidad y Afición (Reddit)</h4>
        <div style="display:flex;flex-direction:column;gap:8px">${communityHtml}</div>
      </div>
    </div>
  `;

  const totalIntel = deep.buzz.official.length + deep.buzz.commentators.length + deep.buzz.community.length;

  // --- TAB V5: LABORATORIO FÍSICO-MATEMÁTICO (ARITMÉTICA, OLS, PEARSON, MONTE CARLO, FÍSICA ρ Y BIOMECÁNICA ACWR) ---
  const pm = deep.physMath;
  const renderEffCard = (eff, teamName) => {
    if (!eff?.items?.length) {
      return `<p style="font-size:12px;color:#64748b">Métricas de eficiencia disponibles cuando existen datos de temporada/últimos 10 de ${escapeHtml(teamName)}.</p>`;
    }
    return eff.items
      .map(
        (it) => `
      <div class="formula-row">
        <div>
          <strong>${escapeHtml(it.name)}</strong>
          <span class="formula-code">${escapeHtml(it.formula)}</span>
        </div>
        <span class="formula-val">${escapeHtml(it.value)}</span>
      </div>`
      )
      .join('');
  };

  const renderRegBlock = (reg, teamName) => {
    if (!reg) return `<p style="font-size:12px;color:#64748b">Se requieren ≥3 partidos previos para Regresión OLS de ${escapeHtml(teamName)}.</p>`;
    return `
      <ul class="deep-list">
        <li>📈 <strong>Tendencia Margen (OLS):</strong> ${escapeHtml(reg.marginOLS.trendLabel)}</li>
        <li>📐 <strong>Ecuación lineal:</strong> <code>y = ${reg.marginOLS.intercept} + (${reg.marginOLS.slope})·t</code> · <strong>R² = ${reg.marginOLS.r2}</strong> · <strong>σ = ${reg.volatilitySigma}</strong></li>
        <li>🎯 <strong>Regresión Ataque (próx. juego):</strong> <strong>${reg.attackOLS.nextPredicted}</strong> (media ${reg.attackOLS.mean}) · <strong>Defensa:</strong> ${reg.defenseOLS.nextPredicted}</li>
        <li>🔗 <strong>Correlación Pearson Localía vs Margen:</strong> <strong>r = ${reg.rHomeMargin !== null ? reg.rHomeMargin : 'N/D'}</strong></li>
        <li>🔗 <strong>Correlación Ataque vs Recibidos:</strong> <strong>r = ${reg.rAttackDefense !== null ? reg.rAttackDefense : 'N/D'}</strong></li>
      </ul>
    `;
  };

  const renderBioBlock = (bio, teamName) => {
    const barColor = bio.fatigueIndex >= 68 ? '#ef4444' : bio.fatigueIndex >= 45 ? '#f59e0b' : '#10b981';
    return `
      <div style="font-weight:800;font-size:12.5px;margin-bottom:4px">${escapeHtml(teamName)} — ${escapeHtml(bio.riskLevel)}</div>
      <div class="fatigue-bar-track"><div class="fatigue-bar-fill" style="width:${bio.fatigueIndex}%;background:${barColor}"></div></div>
      <ul class="deep-list" style="margin-top:6px">
        <li>🧬 <strong>Índice de Fatiga Neuromuscular:</strong> <strong>${bio.fatigueIndex}/100</strong> · Impacto eficiencia: <strong>${bio.perfDeltaPct >= 0 ? '+' : ''}${bio.perfDeltaPct}%</strong></li>
        <li>⚡ <strong>ACWR (Carga Aguda/Crónica):</strong> <strong>${bio.acwr}</strong> (${bio.gamesLast3d} en 3d · ${bio.gamesLast7d} en 7d · ${bio.gamesLast14d} en 14d)</li>
        <li>🔋 <strong>Descanso real:</strong> ${bio.daysRest !== null ? bio.daysRest + ' día(s)' : 'N/D'} · <strong>Bajas OUT/DTD:</strong> ${bio.outInjuries} / ${bio.dtdInjuries}</li>
      </ul>
    `;
  };

  const mc = pm.monteCarlo;
  const ph = pm.physics;
  const tabPhysics = `
    <div class="deep-grid">
      <div class="deep-card full">
        <h4>🎲 Proyección de Escenarios &amp; Nivel de Estabilidad</h4>
        <div class="phys-metric-grid">
          <div class="phys-stat-box">
            <div class="phys-stat-label">Victoria Favorito (MC)</div>
            <div class="phys-stat-val" style="color:#34d399">${mc.favWinPct}%</div>
            <div class="phys-stat-sub">${escapeHtml(analysis.favName)}</div>
          </div>
          <div class="phys-stat-box">
            <div class="phys-stat-label">Entropía de Shannon</div>
            <div class="phys-stat-val" style="color:#c084fc">${analysis.entropy.bits} bits</div>
            <div class="phys-stat-sub">Previsibilidad: ${analysis.entropy.predictabilityPct}%</div>
          </div>
          <div class="phys-stat-box">
            <div class="phys-stat-label">Intervalo Total (P10–P90)</div>
            <div class="phys-stat-val">${mc.totalP10} – ${mc.totalP90}</div>
            <div class="phys-stat-sub">Mediana P50: ${mc.totalP50}</div>
          </div>
          <div class="phys-stat-box">
            <div class="phys-stat-label">Densidad del Aire (ρ)</div>
            <div class="phys-stat-val">${ph.airDensityRho} kg/m³</div>
            <div class="phys-stat-sub">Arrastre: ${ph.dragRatioPct}% · ${ph.pressureHpa} hPa</div>
          </div>
        </div>
        ${
          m.sport === 'soccer'
            ? `<div class="summary-pills" style="margin-bottom:0"><span class="s-pill">🏠 Local MC: ${mc.homeWinPct}%</span><span class="s-pill">🤝 Empate MC: ${mc.drawPct}%</span><span class="s-pill">✈️ Visita MC: ${mc.awayWinPct}%</span><span class="s-pill">⚽ ↑1.5 MC: ${mc.over15Pct}%</span><span class="s-pill">🔥 ↑2.5 MC: ${mc.over25Pct}%</span><span class="s-pill">🤝 BTTS MC: ${mc.bttsPct}%</span></div>`
            : m.sport === 'tennis'
            ? `<div class="summary-pills" style="margin-bottom:0"><span class="s-pill">🎾 2-0 Favorito MC: ${mc.straight20Pct}%</span><span class="s-pill">⚖️ 3 Sets MC: ${mc.threeSetsPct}%</span><span class="s-pill">📉 ↓21.5 Juegos MC: ${mc.under215Pct}%</span></div>`
            : m.sport === 'ufc'
            ? `<div class="summary-pills" style="margin-bottom:0"><span class="s-pill">🥊 Victoria Favorito MC: ${mc.favWinPct}%</span><span class="s-pill">💥 Finalización (KO/Sub): ${mc.finishPct}%</span><span class="s-pill">📋 Decisión: ${mc.decisionPct}%</span></div>`
            : `<div class="summary-pills" style="margin-bottom:0"><span class="s-pill">📊 Margen Mediano MC: +${mc.marginP50}</span><span class="s-pill">Rango Margen (P10–P90): ${mc.marginP10} a +${mc.marginP90}</span>${mc.overLinePct !== null ? `<span class="s-pill">🎯 Over ${m.odds.overUnder} MC: ${mc.overLinePct}%</span>` : ''}</div>`
        }
      </div>

      <div class="deep-card">
        <h4>🔢 Aritmética, Porcentajes y Pitágoras — 🏠 ${escapeHtml(m.home.name)}</h4>
        ${renderEffCard(pm.efficiency.home, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>🔢 Aritmética, Porcentajes y Pitágoras — ✈️ ${escapeHtml(m.away.name)}</h4>
        ${renderEffCard(pm.efficiency.away, m.away.name)}
      </div>

      <div class="deep-card">
        <h4>📈 Regresión Lineal (OLS) &amp; Pearson — 🏠 ${escapeHtml(m.home.name)}</h4>
        ${renderRegBlock(pm.regression.home, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>📈 Regresión Lineal (OLS) &amp; Pearson — ✈️ ${escapeHtml(m.away.name)}</h4>
        ${renderRegBlock(pm.regression.away, m.away.name)}
      </div>

      <div class="deep-card">
        <h4>🧬 Biomecánica, Carga ACWR y Riesgo Lesión — 🏠 ${escapeHtml(m.home.name)}</h4>
        ${renderBioBlock(pm.biomechanics.home, m.home.name)}
      </div>
      <div class="deep-card">
        <h4>🧬 Biomecánica, Carga ACWR y Riesgo Lesión — ✈️ ${escapeHtml(m.away.name)}</h4>
        ${renderBioBlock(pm.biomechanics.away, m.away.name)}
      </div>

      <div class="deep-card full">
        <h4>🌬️ Física Atmosférica, Balística y Estrés Térmico</h4>
        <ul class="deep-list">
          ${ph.insights.map((ins) => `<li>${escapeHtml(ins)}</li>`).join('')}
        </ul>
      </div>
    </div>
  `;

  // --- TAB 7 (V9 APEX): SÚPER JUGADOR / PLAYER PROPS (LAST-10 GAMELOGS + USAGE BOOST + INTERACTIVE LINE) ---
  const pp = deep.playerProps || { players: [], usageAlerts: [] };
  const tabProps = `
    <div class="deep-grid">
      ${
        pp.usageAlerts?.length
          ? `<div class="deep-card full" style="border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.08)">
              <h4>⚡ Alertas de Uso (Usage Boost) y Rotación para Props de Jugadores</h4>
              <ul class="deep-list">${pp.usageAlerts.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
            </div>`
          : ''
      }
      ${
        pp.players?.length
          ? pp.players
              .map(
                (pl, pIdx) => `
              <div class="prop-player-card">
                <div class="prop-head">
                  ${pl.headshot ? `<img class="prop-avatar" src="${escapeHtml(pl.headshot)}" alt="" onerror="this.remove()" />` : `<div class="prop-avatar" style="display:grid;place-items:center">⭐</div>`}
                  <div>
                    <div style="font-weight:900;font-size:14px">${escapeHtml(pl.name)} ${pl.pos ? `<span style="color:#94a3b8;font-size:11px">(${escapeHtml(pl.pos)})</span>` : ''}</div>
                    <div style="font-size:11.5px;color:#94a3b8">${escapeHtml(pl.teamName)} · Últimos ${pl.gamesSampled} juegos oficiales</div>
                  </div>
                  <div style="margin-left:auto;display:flex;gap:4px;flex-wrap:wrap">
                    ${pl.hasUsageBoost ? `<span class="tag-mini" style="background:rgba(16,185,129,0.2);color:#34d399">⚡ +11% Uso</span>` : ''}
                    ${pl.isB2B ? `<span class="tag-mini tag-b2b">B2B -5%</span>` : ''}
                  </div>
                </div>

                <table class="markets-table">
                  <thead>
                    <tr>
                      <th>Mercado</th>
                      <th>Prom 10 / 5</th>
                      <th>Línea ✎</th>
                      <th>Acierto 10 PJ</th>
                      <th>Prob. Más ↑</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${pl.props
                      .map(
                        (pr, sIdx) => `
                      <tr>
                        <td><strong>${escapeHtml(pr.label)}</strong><div style="font-size:10px;color:#94a3b8">${escapeHtml(pr.hotTrend)}</div></td>
                        <td style="font-family:'JetBrains Mono',monospace">${pr.avg} / <strong>${pr.avg5}</strong></td>
                        <td>
                          <input type="number" step="0.5" min="0.5" class="prop-line-input" value="${pr.safeLine}" data-prop-p="${pIdx}" data-prop-s="${sIdx}" aria-label="Línea ${escapeHtml(pr.label)}" />
                        </td>
                        <td id="propHit_${pIdx}_${sIdx}" style="font-family:'JetBrains Mono',monospace;font-weight:700">${pr.evalSafe.hitCount}/${pr.evalSafe.n} (${pr.evalSafe.hitRatePct}%)</td>
                        <td id="propProb_${pIdx}_${sIdx}" style="font-family:'JetBrains Mono',monospace;font-weight:900;color:${pr.evalSafe.overPct >= 70 ? '#34d399' : pr.evalSafe.overPct >= 55 ? '#38bdf8' : '#f87171'}">${pr.evalSafe.overPct}%</td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
              )
              .join('')
          : `<div class="deep-card full"><p style="font-size:12.5px;color:#94a3b8">No hay gamelogs individuales de últimos 10 juegos publicados aún en ESPN para los jugadores de esta liga (disponible principalmente en NBA, NCAAB, NCAAW, NFL, NHL y ligas top de Fútbol).</p></div>`
      }
    </div>
  `;

  // --- TAB 8 (V10 SUPER TITAN): 10,000-TRIAL STOCHASTIC SIMULATOR (PA DRAFTEA) + FREE SPATIAL (x,y) TRACKING ---
  const s10 = pm.sim10k;
  const sp = deep.spatial;
  const tabTitan = `
    <div class="deep-grid">
      <div class="deep-card full">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
          <h4 style="margin:0">🎲 Simulador Estocástico Real (${s10.trials.toLocaleString('es-MX')} Partidos) — ${escapeHtml(s10.mode)}</h4>
          <span class="s-pill" style="color:#6ee7b7">${escapeHtml(s10.paRuleLabel)}</span>
        </div>

        <div class="phys-metric-grid">
          <div class="phys-stat-box">
            <div class="phys-stat-label">Victoria Estándar</div>
            <div class="phys-stat-val">${s10.favWinPct}%</div>
            <div class="phys-stat-sub">${escapeHtml(analysis.favName)}</div>
          </div>
          <div class="phys-stat-box" style="border-color:rgba(16,185,129,0.45);background:rgba(16,185,129,0.08)">
            <div class="phys-stat-label">🏆 Pago Anticipado (PA)</div>
            <div class="phys-stat-val" style="color:#34d399">${s10.favPaPct}%</div>
            <div class="phys-stat-sub">${s10.paBonusEdgePct > 0 ? `+${s10.paBonusEdgePct}% ventaja extra PA` : 'Sin bono PA extra'}</div>
          </div>
          ${
            s10.sport === 'soccer'
              ? `<div class="phys-stat-box"><div class="phys-stat-label">1er Tiempo (1X2)</div><div class="phys-stat-val" style="font-size:14px">${s10.htHomePct}% / ${s10.htDrawPct}% / ${s10.htAwayPct}%</div><div class="phys-stat-sub">Loc / Emp / Vis al 45'</div></div>
                 <div class="phys-stat-box"><div class="phys-stat-label">Remontada / Roja</div><div class="phys-stat-val" style="font-size:15px">${s10.comebackPct}% / ${s10.redCardPct}%</div><div class="phys-stat-sub">Dinámica minuto a minuto</div></div>`
              : s10.sport === 'tennis'
              ? `<div class="phys-stat-box"><div class="phys-stat-label">Victoria 2-0 / 3 Sets</div><div class="phys-stat-val" style="font-size:15px">${s10.straight20Pct}% / ${s10.threeSetsPct}%</div><div class="phys-stat-sub">Juego a juego Markov</div></div>
                 <div class="phys-stat-box"><div class="phys-stat-label">Tie-Break / Juegos</div><div class="phys-stat-val" style="font-size:15px">${s10.tieBreakPct}% / ~${s10.expectedGames}</div><div class="phys-stat-sub">↓21.5: ${s10.under215Pct}% · ↑22.5: ${s10.over225Pct}%</div></div>`
              : s10.sport === 'ufc'
              ? `<div class="phys-stat-box"><div class="phys-stat-label">Finalización KO/Sub</div><div class="phys-stat-val">${s10.finishPct}%</div><div class="phys-stat-sub">Fav por fin: ${s10.favFinishPct}%</div></div>
                 <div class="phys-stat-box"><div class="phys-stat-label">Decisión de Jueces</div><div class="phys-stat-val">${s10.decisionPct}%</div><div class="phys-stat-sub">Fav por dec: ${s10.favDecisionPct}%</div></div>`
              : `<div class="phys-stat-box"><div class="phys-stat-label">Lidera Medio Tiempo</div><div class="phys-stat-val">${s10.htFavPct}%</div><div class="phys-stat-sub">OT / Extra: ${s10.otPct}%</div></div>
                 <div class="phys-stat-box"><div class="phys-stat-label">Total P10–P50–P90</div><div class="phys-stat-val" style="font-size:15px">${s10.totalP10} · ${s10.totalP50} · ${s10.totalP90}</div><div class="phys-stat-sub">${s10.overLinePct !== null ? `Over ${m.odds.overUnder}: ${s10.overLinePct}%` : `Margen P50: +${s10.marginP50}`}</div></div>`
          }
        </div>

        ${
          s10.topScores?.length
            ? `<div style="margin-top:8px">
                 <div style="font-size:11px;font-weight:800;color:#cbd5e1;text-transform:uppercase">🔥 Mapa de Calor — Top Resultados Exactos (10,000 simulaciones)</div>
                 <div class="score-heat-grid">
                   ${s10.topScores.map((sc) => `<div class="score-heat-cell"><strong>${escapeHtml(sc.score)}</strong><span>${sc.pct}%</span></div>`).join('')}
                 </div>
               </div>`
            : ''
        }
      </div>

      <div class="deep-card full">
        <h4>🗺️ SportIQ Spatial Tracking (x, y) &amp; xG por Zona — 100% Datos Oficiales Reales</h4>
        ${
          sp
            ? `<p style="font-size:12px;color:#7dd3fc;font-weight:700;margin-bottom:8px">${escapeHtml(sp.insight)}</p>
               <div style="font-size:11px;color:#94a3b8;margin-bottom:10px">Fuente espacial: <strong>${escapeHtml(sp.sourceLabel)}</strong> · ${sp.totalShots} tiros/eventos reales mapeados</div>
               <div class="spatial-wrap">
                 <div>
                   ${sp.svg}
                   <div style="font-size:10.5px;color:#94a3b8;margin-top:6px;text-align:center">${escapeHtml(sp.legend)}</div>
                 </div>
                 <div style="overflow-x:auto">
                   <table class="markets-table">
                     <thead><tr><th>Métrica Espacial (x, y)</th><th>🏠 ${escapeHtml(sp.colHomeLabel || m.home.name)}</th><th>✈️ ${escapeHtml(sp.colAwayLabel || m.away.name)}</th></tr></thead>
                     <tbody>
                       ${sp.rows.map((r) => `<tr><td><strong>${escapeHtml(r.metric)}</strong></td><td>${escapeHtml(r.home)}</td><td>${escapeHtml(r.away)}</td></tr>`).join('')}
                     </tbody>
                   </table>
                 </div>
               </div>`
            : `<p style="font-size:12px;color:#94a3b8">Esta competición todavía no tiene coordenadas espaciales <code>(x, y)</code> o crónica tiro-a-tiro publicada en el feed abierto de ESPN (disponible en NBA, NCAAB, NCAAW, NHL y ligas principales de Fútbol en cuanto hay partido en vivo o juego previo reciente).</p>`
        }
      </div>
    </div>
  `;

  // V14 CLEAN SEQUENTIAL MASTER VIEW ("Resumen Fácil": 1. Info/Clima/Favorito/Bajas -> 2. Apuestas Claras -> 3. Gráficos Radar+Barras+Mapa!)
  const visualProf = computeMatchVisualProfile(m);
  const statMarkets = analysis.statMarkets || [];
  const probBadgeCls = (p) => (p >= 75 ? 'p-hi' : p >= 65 ? 'p-mid' : p >= 55 ? 'p-warn' : 'p-low');
  const hOutList = (deep.injuries?.home || []).filter((i) => /out|injured|ir\b|suspend/i.test(i.status || '')).slice(0, 6);
  const hDtdList = (deep.injuries?.home || []).filter((i) => /day-to-day|questionable|doubtful|probable|gtd/i.test(i.status || '')).slice(0, 6);
  const aOutList = (deep.injuries?.away || []).filter((i) => /out|injured|ir\b|suspend/i.test(i.status || '')).slice(0, 6);
  const aDtdList = (deep.injuries?.away || []).filter((i) => /day-to-day|questionable|doubtful|probable|gtd/i.test(i.status || '')).slice(0, 6);
  const playerTraitsList = (pp.players || []).map((pl) => buildPlayerTraitCard(pl, m.sport));
  const playerPicks = buildPlayerPickList(pp.players || [], m.sport);
  const drafteaPlayerCats = buildDrafteaPlayerCategories(pp.players || [], m);
  let whatIfOutIds = new Set();
  let activeDmTabId = 'full';
  let activeDpCatKey = drafteaPlayerCats.categories[0]?.key || '';
  let liveBuzzNlp = null;
  let councilData = evaluateTenthManCouncil(m);
  const tmInit = councilData?.tenthMan;
  const tmPillCls = tmInit?.alertLevel === 'RED' ? 'tm-red' : tmInit?.alertLevel === 'YELLOW' ? 'tm-yellow' : 'tm-green';
  const refList = deep.officialInfo?.referees || [];
  const initDrafteaMkts = buildDrafteaStructuredMarkets(m, { referees: refList });
  const refProf = initDrafteaMkts.refProf;
  const hTrait = playerTraitsList.find((x) => x.teamSide === 'home') || playerTraitsList[0];
  const aTrait = playerTraitsList.find((x) => x.teamSide === 'away' && x.id !== hTrait?.id) || playerTraitsList[1];

  const whatIfPlayersPool = (pp.players || []).slice(0, 8).map((pl, idx) => ({
    id: pl.id,
    name: pl.name,
    pos: pl.pos || '',
    teamSide: pl.teamSide,
    teamName: pl.teamName,
    ptsAvg: pl.props?.find((x) => x.key === 'pts')?.avg || 0,
    isTopStar: idx < 4,
  }));

  const editorialTxt = buildNaturalEditorialSummary(m, deep);
  const favTeamsNow = getFavoriteTeams();
  const isHomeFav = favTeamsNow.some((f) => f.toLowerCase() === m.home.name.toLowerCase());
  const isAwayFav = favTeamsNow.some((f) => f.toLowerCase() === m.away.name.toLowerCase());
  const pitchHtml = m.sport === 'soccer' ? renderSoccerPitchFormationSvg(m, deep.rawSummary || null) : '';
  const goalMinHtml = m.sport === 'soccer' ? renderGoalMinutesChartHtml(m) : '';
  const benchedStarterHtml = buildBenchedStarterAlertHtml(m, deep);
  const timelineHtml = buildMatchTimelineHtml(m, deep.rawSummary || null);
  const exactAndSplitsHtml = buildExactScoresAndPeriodSplitsHtml(m, deep);
  const hardMathInitHtml = buildHardMathAndH2HPanelHtml(m, deep, null);

  const tabEasyFlow = `
    <div class="easy-detail-flow">
      ${liveModalHtml}
      <!-- PASO 1: TODA LA INFO CLAVE (FAVORITO, RESUMEN, DROPPING ODDS, CLIMA/LLUVIA, BAJAS, CANCHA, WHAT-IF) -->
      <div class="deep-card full">
        <div class="easy-section-head">🌤️ 1. Información Clave del Partido</div>
        ${benchedStarterHtml}
        ${editorialTxt ? `<div class="editorial-preview-box">📝 ${escapeHtml(editorialTxt)}</div>` : ''}
        ${timelineHtml}
        <div id="modalDroppingOddsMount" style="margin-bottom:10px">${renderDroppingOddsSvg(m.droppingOdds?.points || [], analysis.favName)}</div>
        ${pitchHtml}
        ${goalMinHtml}
        ${exactAndSplitsHtml}
        <div id="modalHardMathH2HMount">${hardMathInitHtml}</div>
        <div class="easy-info-grid">
          <div class="easy-info-box">
            <strong class="eib-title">🏆 Favorito &amp; Probabilidad Real</strong>
            <div style="font-size:14.5px;font-weight:900;color:#fff;margin-bottom:3px">${escapeHtml(rv.refinedRecAction || String(analysis.recAction || '').replace(/\s*\(\d+(?:\.\d+)?%\)\s*$/, ''))} (${rv.refinedProbPct}%)</div>
            <div>Cuota est. <strong>~${analysis.estOdds.toFixed(2)}x</strong> · Justa <strong>${rv.refinedEV.fairOdds}x</strong>${analysis.paProbPct ? ` · Pago Anticipado: <strong style="color:#34d399">${analysis.paProbPct}%</strong>` : ''}</div>
            ${analysis.calibrationInfo ? `<div style="color:#c4b5fd;font-size:11px;margin-top:3px">${escapeHtml(analysis.calibrationInfo.label)}</div>` : ''}
            ${analysis.steamSignal ? `<div style="color:#34d399;font-size:11px;margin-top:3px">${escapeHtml(analysis.steamSignal.label)}</div>` : ''}
          </div>
          <div class="easy-info-box">
            <strong class="eib-title">🌧️ Clima, Lluvia, Sede y Árbitro</strong>
            ${
              w?.available
                ? `<div><strong>${w.isIndoor ? '🏟️ Techado (0% lluvia/viento)' : `${escapeHtml(w.condition)} · ${w.tempC}°C`}</strong></div>
                   <div>🌧️ Lluvia: <strong>${w.rainProb}%</strong> · 💨 Viento: <strong>${w.windKmh} km/h</strong> · ⛰️ Altitud: <strong>${w.elevation ?? 0}m</strong></div>`
                : `<div>${m.venue.indoor ? '🏟️ Estadio techado (sin lluvia ni viento)' : `📍 ${escapeHtml(m.venue.name || m.venue.city || 'Sede oficial')}`}</div>`
            }
            ${refProf ? `<div style="color:#7dd3fc;font-size:11px;margin-top:3px">⚖️ <strong>${escapeHtml(refProf.name)}</strong>: ${escapeHtml(refProf.note || refProf.foulsNote || '')}</div>` : ''}
            ${w?.alerts?.[0] ? `<div style="color:#fbbf24;font-size:11px;margin-top:3px">⚠️ ${escapeHtml(w.alerts[0])}</div>` : ''}
          </div>
          <div class="easy-info-box">
            <strong class="eib-title">🏥 Bajas, Lesiones y Alineación</strong>
            <div>🏠 <strong>${escapeHtml(m.home.name)}</strong>: ${
              hOutList.length || hDtdList.length
                ? `${hOutList.length ? `<span style="color:#f87171;font-weight:800">🚫 Baja:</span> ${hOutList.map((i) => escapeHtml(i.name)).join(', ')}` : ''}${hOutList.length && hDtdList.length ? ' · ' : ''}${hDtdList.length ? `<span style="color:#fbbf24;font-weight:800">🩹 Lesionado/Duda:</span> ${hDtdList.map((i) => escapeHtml(i.name)).join(', ')}` : ''}`
                : '<span style="color:#34d399">Sin bajas ni lesiones reportadas</span>'
            }</div>
            <div style="margin-top:4px">✈️ <strong>${escapeHtml(m.away.name)}</strong>: ${
              aOutList.length || aDtdList.length
                ? `${aOutList.length ? `<span style="color:#f87171;font-weight:800">🚫 Baja:</span> ${aOutList.map((i) => escapeHtml(i.name)).join(', ')}` : ''}${aOutList.length && aDtdList.length ? ' · ' : ''}${aDtdList.length ? `<span style="color:#fbbf24;font-weight:800">🩹 Lesionado/Duda:</span> ${aDtdList.map((i) => escapeHtml(i.name)).join(', ')}` : ''}`
                : '<span style="color:#34d399">Sin bajas ni lesiones reportadas</span>'
            }</div>
            ${m.lineupIntel ? `<div style="color:#7dd3fc;font-size:11px;margin-top:4px">${escapeHtml(m.lineupIntel.badgeText)}</div>` : ''}
          </div>
          <div class="easy-info-box">
            <strong class="eib-title">⚡ Contexto, Racha y Riesgo</strong>
            <div>${escapeHtml(analysis.baseScenario)}</div>
            <div style="color:#fbbf24;font-size:11.5px;margin-top:4px">⚠️ Riesgo principal: ${escapeHtml(analysis.mainRiskScenario)}</div>
            ${
              councilData
                ? `<div class="tm-mini-strip ${tmPillCls}" style="margin-top:6px">
                     <strong>${escapeHtml(councilData.verdictLabel)}</strong>
                     <span>Prob. ajustada: <strong>${councilData.consensusPct}%</strong> (rango ${councilData.ciLow}%–${councilData.ciHigh}%) · Factores a favor: ${councilData.yesVotes}/9</span>
                   </div>`
                : ''
            }
          </div>
        </div>
        <!-- CENTRO MÉDICO INTERACTIVO: BAJAS CONFIRMADAS, LESIONADOS JUGANDO (ÚLT. 3) & GRÁFICA DE BARRAS ÚLTIMOS 10 -->
        <div id="modalInjuryLast10Mount" style="margin-top:12px"></div>
        <!-- SIMULADOR TÁCTICO 10,000: 1vs1 TODOS CONTRA TODOS + CHOQUE DE ESTILOS + CALENTAMIENTO + AUSENTES/CARAS NUEVAS -->
        <div id="modalTactical1v1Mount" style="margin-top:12px"></div>
        ${
          whatIfPlayersPool.length
            ? `<div class="whatif-sim-box" id="whatIfBox">
                 <div class="whatif-sim-head">🎛️ Simulador "What-If" (clic en cualquier jugador para simular si hoy NO juega y recalcular todo al instante):</div>
                 <div class="whatif-chips" id="whatIfChips">
                   ${whatIfPlayersPool
                     .map(
                       (wp) =>
                         `<button type="button" class="wi-chip" data-wi-id="${escapeHtml(wp.id)}">${wp.teamSide === 'home' ? '🏠' : '✈️'} ${escapeHtml(wp.name)}${wp.pos ? ` (${escapeHtml(wp.pos)})` : ''}</button>`
                     )
                     .join('')}
                 </div>
                 <div id="whatIfResultBanner" class="wi-result-banner hidden"></div>
               </div>`
            : ''
        }
      </div>

      <!-- PASO 2: APUESTAS CLARAS — MERCADOS EXACTOS DRAFTEA + LÍNEAS AJUSTABLES + FOTOS DE JUGADORES -->
      <div class="deep-card full">
        <div class="easy-section-head">🎯 2. Apuestas: Lo Que Va a Pasar (Mercados y Jugadores del Partido)</div>
        <div id="drafteaMarketsMount"></div>
        ${m.sport === 'soccer' ? `<div id="soccerRealCornersCardsMount"></div>` : ''}
        <div id="drafteaPlayersPhotoMount" class="dp-section-wrap"></div>
      </div>

      <!-- PASO 3: GRÁFICOS DEL PARTIDO (RADAR + BARRAS + CALIFICACIONES + MAPA DE CALOR + CARA A CARA) -->
      <div class="deep-card full">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div class="easy-section-head" style="margin:0">📊 3. Gráficos del Partido (Radar + Barras + Calificaciones SportIQ)</div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="rating-orb emerald" title="Calificación ${escapeHtml(m.home.name)}">🏠 ${visualProf.homeRating.score}/10</span>
            <span class="rating-orb sky" title="Calificación ${escapeHtml(m.away.name)}">✈️ ${visualProf.awayRating.score}/10</span>
          </div>
        </div>

        <div class="charts-dual-grid">
          ${renderRadarChartSvg(visualProf.radarAxes, m.home.name, m.away.name, '#10b981', '#38bdf8')}
          ${renderComparisonBarsHtml(visualProf.bars, m.home.name, m.away.name, '#10b981', '#38bdf8')}
        </div>

        <div class="breakdown-dual-grid" style="margin-top:10px">
          <div class="bd-card">
            <div class="bd-title">✨ Desglose ${escapeHtml(m.home.name)} · Contribución Neta: <strong style="color:${visualProf.homeRating.netContribution >= 0 ? '#34d399' : '#f87171'}">${visualProf.homeRating.netContribution >= 0 ? '+' : ''}${visualProf.homeRating.netContribution}</strong></div>
            <div class="bd-chips">${visualProf.homeRating.breakdown.map((b) => `<span>${escapeHtml(b.label)}: <strong>${escapeHtml(b.val)}</strong></span>`).join('')}</div>
          </div>
          <div class="bd-card">
            <div class="bd-title">✨ Desglose ${escapeHtml(m.away.name)} · Contribución Neta: <strong style="color:${visualProf.awayRating.netContribution >= 0 ? '#38bdf8' : '#f87171'}">${visualProf.awayRating.netContribution >= 0 ? '+' : ''}${visualProf.awayRating.netContribution}</strong></div>
            <div class="bd-chips">${visualProf.awayRating.breakdown.map((b) => `<span>${escapeHtml(b.label)}: <strong>${escapeHtml(b.val)}</strong></span>`).join('')}</div>
          </div>
        </div>

        <div style="margin-top:12px">
          ${renderZoneHeatMapSvg(m, visualProf)}
        </div>

        ${
          hTrait && aTrait
            ? `<div style="margin-top:12px">
                 <div class="easy-section-head">⚔️ Cara a Cara de Jugadores Clave (Últimos 10 Partidos Reales)</div>
                 ${renderPlayerH2HBlock(hTrait, aTrait)}
               </div>`
            : ''
        }
      </div>
    </div>
  `;

  const liveNow = m.state === 'in' ? (deep.liveIntel || analysis.liveIntel) : null;
  const headerProbDisplay = liveNow?.liveWinProbPct ?? rv.refinedProbPct;
  const headerTier = liveNow
    ? TIERS.find((t) => headerProbDisplay >= t.min) || TIERS[TIERS.length - 1]
    : rv.refinedTier;
  const headerRecDisplay = liveNow?.liveFavName
    ? `🔴 En Vivo: ${liveNow.liveFavName} (${m.home.score || 0}-${m.away.score || 0})`
    : rv.refinedRecAction || String(analysis.recAction || '').replace(/\s*\(\d+(?:\.\d+)?%\)\s*$/, '');
  const preDiffNote =
    liveNow
      ? ` <span style="color:#94a3b8">(Pre-partido: ${rv.refinedProbPct}%)</span>`
      : Math.abs((rv.refinedProbPct || 0) - (analysis.probPct || 0)) >= 1.0
      ? ` <span style="color:#94a3b8">(Base tarjeta: ${analysis.probPct}% · ajustado con bajas/H2H)</span>`
      : '';

  const liveFairOdds = liveNow ? +Math.max(1.01, 100 / Math.max(4, headerProbDisplay)).toFixed(2) : null;
  const headerOddsBadge = liveNow
    ? `Justa en vivo ~${liveFairOdds.toFixed(2)}x`
    : `~${analysis.estOdds.toFixed(2)}x`;
  const evStatsHtml = liveNow
    ? `· Cuota pre-partido: <strong style="color:#94a3b8">~${analysis.estOdds.toFixed(2)}x</strong>`
    : `· 🏆 Sim 10k PA: <strong style="color:#34d399">${s10.favPaPct}%</strong> · EV: <strong style="color:${rv.refinedEV.isPositiveEV ? '#34d399' : '#cbd5e1'}">${rv.refinedEV.evPct >= 0 ? '+' : ''}${rv.refinedEV.evPct}%</strong>`;

  el.modalBody.innerHTML = `
    <div class="deep-card full" style="border-color:${headerTier.border};background:${headerTier.bg}">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
        <div>
          <div style="font-size:11.5px;font-weight:800;color:${headerTier.color}">⚡ VEREDICTO SPORTIQ · ${liveNow ? `EN VIVO · ${headerTier.label}` : headerTier.label}</div>
          <div style="font-size:20px;font-weight:900;margin-top:2px">${escapeHtml(headerRecDisplay)} (${headerOddsBadge})</div>
          <div style="font-size:12.5px;color:#cbd5e1;margin-top:4px">
            Probabilidad: <strong>${headerProbDisplay}%</strong>${preDiffNote}${!liveNow && rv.refinedProbLow && rv.refinedProbHigh ? ` <span style="color:#94a3b8">(rango ${rv.refinedProbLow}%–${rv.refinedProbHigh}%)</span>` : ''}
            ${evStatsHtml}
            ${deep.predictor?.homePct ? ` · ESPN: <strong>${m.home.name} ${deep.predictor.homePct}% / ${m.away.name} ${deep.predictor.awayPct}%</strong>` : ''}
          </div>
          ${
            analysis.optimalPlay && analysis.optimalPlay.marketType !== 'winner'
              ? `<div style="font-size:11.5px;color:#7dd3fc;margin-top:4px">🎯 Alternativa segura sugerida: <strong>${escapeHtml(analysis.optimalPlay.label)}</strong> (${analysis.optimalPlay.probPct}% · ~${analysis.optimalPlay.estOdds.toFixed(2)}x)</div>`
              : ''
          }
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <button class="btn btn-ghost btn-sm" id="btnFavHomeTeam" type="button" title="Seguir a ${escapeHtml(m.home.name)}">
            ${isHomeFav ? '⭐' : '☆'} ${escapeHtml(m.home.name)}
          </button>
          <button class="btn btn-ghost btn-sm" id="btnFavAwayTeam" type="button" title="Seguir a ${escapeHtml(m.away.name)}">
            ${isAwayFav ? '⭐' : '☆'} ${escapeHtml(m.away.name)}
          </button>
          <button class="btn ${parlay.has(m.uid) ? 'btn-emerald' : 'btn-primary'}" id="btnModalAddLeg">
            ${parlay.has(m.uid) ? '✅ En tu Ticket (Quitar)' : '➕ Agregar al Ticket'}
          </button>
        </div>
      </div>
    </div>

    <div class="deep-tabs" id="deepTabsBar">
      <button class="deep-tab-btn ${activeTab === 'overview' ? 'active' : ''}" data-tab="overview">✨ Info, Apuestas y Gráficos</button>
      <button class="deep-tab-btn ${activeTab === 'council' ? 'active' : ''}" data-tab="council">🛡️ Análisis de Riesgo</button>
      <button class="deep-tab-btn ${activeTab === 'props' ? 'active' : ''}" data-tab="props">🌟 Jugadores (${pp.players?.length || 0})</button>
      <button class="deep-tab-btn ${activeTab === 'titan' ? 'active' : ''}" data-tab="titan">🗺️ Mapa y Proyección</button>
      <button class="deep-tab-btn ${activeTab === 'history' ? 'active' : ''}" data-tab="history">📅 Últimos 10 (${deep.homeGames.length}/${deep.awayGames.length})</button>
      <button class="deep-tab-btn ${activeTab === 'physics' ? 'active' : ''}" data-tab="physics">📈 Tendencias y Carga</button>
      <button class="deep-tab-btn ${activeTab === 'tactics' ? 'active' : ''}" data-tab="tactics">🧠 Claves Tácticas</button>
      <button class="deep-tab-btn ${activeTab === 'buzz' ? 'active' : ''}" data-tab="buzz">🗞️ Prensa (${totalIntel})</button>
    </div>

    <div class="deep-tab-pane ${activeTab === 'overview' ? 'active' : ''}" data-pane="overview">${tabEasyFlow}</div>
    <div class="deep-tab-pane ${activeTab === 'council' ? 'active' : ''}" data-pane="council"><div id="councilProMount"></div></div>
    <div class="deep-tab-pane ${activeTab === 'props' ? 'active' : ''}" data-pane="props">${tabProps}</div>
    <div class="deep-tab-pane ${activeTab === 'titan' ? 'active' : ''}" data-pane="titan">${tabTitan}</div>
    <div class="deep-tab-pane ${activeTab === 'history' ? 'active' : ''}" data-pane="history">${tabHistory}</div>
    <div class="deep-tab-pane ${activeTab === 'physics' ? 'active' : ''}" data-pane="physics">${tabPhysics}</div>
    <div class="deep-tab-pane ${activeTab === 'tactics' ? 'active' : ''}" data-pane="tactics">${tabOverview}</div>
    <div class="deep-tab-pane ${activeTab === 'buzz' ? 'active' : ''}" data-pane="buzz">${tabBuzz}</div>
  `;

  // V18: Dynamic renderer for Draftea Structured Markets + Adjustable Lines + Draftea Photo Player Cards + What-If!
  const renderDrafteaSection = () => {
    const mount = document.getElementById('drafteaMarketsMount');
    if (!mount) return;
    const outList = whatIfPlayersPool.filter((wp) => whatIfOutIds.has(wp.id));
    const wiDelta = computeWhatIfAdjustment(m, outList);

    const wiBanner = document.getElementById('whatIfResultBanner');
    if (wiBanner) {
      wiBanner.classList.toggle('hidden', !wiDelta.active);
      if (wiDelta.active) wiBanner.textContent = `⚡ Recálculo What-If: ${wiDelta.summary}`;
    }

    const dm = buildDrafteaStructuredMarkets(m, { referees: refList, whatIfDelta: wiDelta.active ? wiDelta : null });
    const tabs = dm.tabs || [];
    if (!tabs.some((t) => t.id === activeDmTabId)) activeDmTabId = tabs[0]?.id || 'full';
    const curTab = tabs.find((t) => t.id === activeDmTabId) || tabs[0];

    const tabsBarHtml =
      tabs.length > 1
        ? `<div class="dm-tabs">${tabs
            .map(
              (t) =>
                `<button type="button" class="dm-tab-btn ${t.id === activeDmTabId ? 'active' : ''}" data-dm-tab="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`
            )
            .join('')}</div>`
        : '';

    const rowsHtml = (curTab?.rows || [])
      .map((r, rIdx) => {
        const legUid = `${m.uid}::dm_${curTab.id}_${r.key}`;
        const added = r.key === 'winner' ? parlay.has(m.uid) : parlay.has(legUid) || parlay.hasStatLeg(m.uid, r.key);
        const barTone = r.probPct >= 70 ? 'hi' : r.probPct >= 60 ? 'mid' : r.probPct >= 52 ? 'warn' : 'lo';
        return `
          <tr class="${r.key === 'winner' || rIdx === 0 ? 'mt-row-main' : ''}">
            <td class="mt-market-name">${r.icon} ${escapeHtml(r.name)}</td>
            <td class="mt-pick-strong">${escapeHtml(r.pickLabel)}</td>
            <td class="mt-proj-text">${escapeHtml(r.projection)}</td>
            <td class="rec-cell">
              <span class="rec-pill rec-${escapeHtml(r.recTone || 'pick')}">${escapeHtml(r.recommendedPick || r.pickLabel)}</span>
              ${r.recSub ? `<span class="rec-sub">${escapeHtml(r.recSub)}</span>` : ''}
            </td>
            <td>
              <div class="siq-prob-cell">
                <div class="siq-prob-bar" title="${r.probPct}% probabilidad IA">
                  <div class="siq-prob-fill tone-${barTone}" style="width:${Math.max(4, Math.min(100, r.probPct))}%"></div>
                  <span class="siq-prob-midline"></span>
                </div>
                <span class="mt-prob-badge ${probBadgeCls(r.probPct)}">${r.probPct}%</span>
              </div>
            </td>
            <td style="text-align:right">
              ${
                isNonBettableTeamTotal(m.sport, r.key)
                  ? `<span class="mt-ref-tag">👤 Ver Jugadores ↓</span>`
                  : `<button type="button" class="mt-add-btn ${added ? 'added' : ''}" data-dm-add="${rIdx}">${added ? '✅ En Ticket' : '➕ Meter'}</button>`
              }
            </td>
          </tr>`;
      })
      .join('');

    const adjHtml = dm.adjustableTypes?.length
      ? `<div class="adj-line-box">
           <div class="adj-line-row">
             <strong style="font-size:11.5px;color:#7dd3fc">🎛️ Simulador de Línea Ajustable SportIQ:</strong>
             <select id="adjKindSel" class="select-input" style="padding:4px 8px;font-size:11.5px">
               ${dm.adjustableTypes.map((at) => `<option value="${escapeHtml(at.key)}" data-def="${at.defaultLine}" data-step="${at.step}">${escapeHtml(at.label)}</option>`).join('')}
             </select>
             <button type="button" class="adj-step-btn" id="adjMinus">−</button>
             <input type="number" step="0.5" id="adjLineInp" class="adj-line-input" value="${dm.adjustableTypes[0].defaultLine}" />
             <button type="button" class="adj-step-btn" id="adjPlus">+</button>
           </div>
           <div id="adjResOut" class="adj-res-out"></div>
         </div>`
      : '';

    mount.innerHTML = `
      ${tabsBarHtml}
      <div class="mt-table-scroll">
        <table class="mt-table">
          <thead>
            <tr>
              <th>Mercado</th>
              <th>Qué Proyecta la IA</th>
              <th>Estimación Real</th>
              <th>🎯 Recomendado (+ / -)</th>
              <th>Gráfica & Prob. %</th>
              <th style="text-align:right">Ticket</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      ${adjHtml}
    `;

    mount.querySelectorAll('[data-dm-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDmTabId = btn.dataset.dmTab;
        renderDrafteaSection();
      });
    });

    mount.querySelectorAll('[data-dm-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = curTab?.rows?.[Number(btn.dataset.dmAdd)];
        if (!r) return;
        const res =
          r.key === 'winner'
            ? parlay.toggle(m, false)
            : parlay.toggleCustomLeg(m, {
                uid: `dm_${curTab.id}_${r.key}`,
                pick: `${r.recommendedPick || r.pickLabel} (${curTab.label.replace(/^[^\w\d]+/, '')})`,
                marketType: r.key,
                dir: r.dir || 'over',
                probPct: r.probPct,
                emoji: r.icon || m.emoji,
              });
        if (res.action === 'added') showToast(`✅ Agregado (${res.leg.probPct}%): ${res.leg.pick}`);
        else if (res.action === 'removed') showToast('🗑️ Quitado del ticket');
        else if (res.action === 'blocked_max_legs') showToast(`🚫 Límite máximo: ${DRAFTEA_LIMITS.maxLegs} patas.`);
        renderDrafteaSection();
        renderParlay();
        renderMatches();
      });
    });

    // Bind live adjustable line calculator!
    const sel = document.getElementById('adjKindSel');
    const inp = document.getElementById('adjLineInp');
    const out = document.getElementById('adjResOut');
    const updateAdj = () => {
      if (!sel || !inp || !out) return;
      const ev = evaluateAdjustableLine(m, sel.value, inp.value, wiDelta.active ? wiDelta : null);
      if (!ev) return;
      const isSpread = ev.kind === 'spread';
      const uidOver = `adj_${ev.kind}_o_${ev.line}`;
      const uidUnder = `adj_${ev.kind}_u_${ev.line}`;
      out.innerHTML = `
        <span style="color:#94a3b8">${escapeHtml(ev.detail)}</span>
        <span class="rec-pill rec-over">${isSpread ? escapeHtml(ev.favLabel) : `+ ${ev.line}`}: ${ev.overPct}%</span>
        <span class="rec-pill rec-under">${isSpread ? escapeHtml(ev.dogLabel) : `- ${ev.line}`}: ${ev.underPct}%</span>
        <button type="button" class="mt-add-btn" id="adjAddBest">➕ Meter ${escapeHtml(ev.recommendedText)} (${ev.bestPct}%)</button>
      `;
      document.getElementById('adjAddBest')?.addEventListener('click', () => {
        const isBestO = ev.overPct >= ev.underPct;
        const res = parlay.toggleCustomLeg(m, {
          uid: isBestO ? uidOver : uidUnder,
          pick: ev.recommendedText,
          marketType: ev.kind,
          dir: isBestO ? 'over' : 'under',
          probPct: ev.bestPct,
          emoji: '🎛️',
        });
        if (res.action === 'added') showToast(`✅ Línea ajustada agregada (${ev.bestPct}%): ${ev.recommendedText}`);
        else if (res.action === 'removed') showToast('🗑️ Línea quitada del ticket');
        renderParlay();
        renderMatches();
      });
    };
    if (sel && inp) {
      sel.addEventListener('change', () => {
        const opt = sel.selectedOptions[0];
        if (opt?.dataset.def) inp.value = opt.dataset.def;
        updateAdj();
      });
      inp.addEventListener('input', updateAdj);
      document.getElementById('adjMinus')?.addEventListener('click', () => {
        inp.value = +(Number(inp.value || 0) - 0.5).toFixed(1);
        updateAdj();
      });
      document.getElementById('adjPlus')?.addEventListener('click', () => {
        inp.value = +(Number(inp.value || 0) + 0.5).toFixed(1);
        updateAdj();
      });
      updateAdj();
    }
  };

  // V21: 100% Original SportIQ Player Props Panel (Hit Rates L5/L10/L20 + Game Bars + DvP + Box Score + Usage Bump What-If!)
  const renderDrafteaPlayerPhotoCards = () => {
    const mount = document.getElementById('drafteaPlayersPhotoMount');
    if (!mount) return;
    const outListNow = whatIfPlayersPool.filter((wp) => whatIfOutIds.has(wp.id));
    const livePlayerCats = buildDrafteaPlayerCategories(pp.players || [], m, { whatIfOutPlayers: outListNow });

    if (!livePlayerCats.supported) {
      mount.innerHTML = `
        <div class="siq-props-panel">
          <div class="easy-section-head">👤 Pronósticos por Jugador SportIQ</div>
          <p class="pp-note">ℹ️ ${escapeHtml(livePlayerCats.note)}</p>
        </div>
      `;
      return;
    }
    const cats = livePlayerCats.categories;
    if (!cats.length) {
      mount.innerHTML = `
        <div class="siq-props-panel">
          <div class="easy-section-head">👤 Pronósticos por Jugador SportIQ</div>
          <p class="pp-note">${escapeHtml(livePlayerCats.note)}</p>
        </div>
      `;
      return;
    }
    if (!cats.some((c) => c.key === activeDpCatKey)) activeDpCatKey = cats[0].key;
    const curCat = cats.find((c) => c.key === activeDpCatKey) || cats[0];

    const rowsHtml = curCat.cards
      .map((card, cIdx) => {
        const photoHtml = card.headshot
          ? `<img class="siq-prop-photo" src="${escapeHtml(card.headshot)}" alt="${escapeHtml(card.name)}" onerror="this.remove()" />`
          : `<div class="siq-prop-photo-ph">⭐</div>`;
        const recIdx = Math.max(0, card.options.findIndex((o) => o.recommended));
        const mainOpt = card.options[recIdx] || card.options[0];
        const altIdx = card.options.findIndex((_, i) => i !== recIdx);
        const altOpt = altIdx >= 0 ? card.options[altIdx] : null;
        const mainAdded = mainOpt ? parlay.has(`${m.uid}::${mainOpt.uid}`) : false;
        const altAdded = altOpt ? parlay.has(`${m.uid}::${altOpt.uid}`) : false;
        const pct = mainOpt?.probPct || 50;
        const barTone = pct >= 70 ? 'hi' : pct >= 60 ? 'mid' : pct >= 52 ? 'warn' : 'lo';
        const recPillCls = mainOpt?.tone === 'over' ? 'rec-over' : mainOpt?.tone === 'under' ? 'rec-under' : 'rec-pick';

        const hr = card.hitRates;
        const hitPillsHtml = hr
          ? `<div class="siq-hit-pills">
               ${hr.l5 ? `<span class="siq-hit-pill ${hr.l5.pct >= 70 ? 'h-ok' : hr.l5.pct <= 40 ? 'h-bad' : ''}">L5: <strong>${hr.l5.hits}/${hr.l5.n}</strong> (${hr.l5.pct}%)</span>` : ''}
               ${hr.l10 ? `<span class="siq-hit-pill ${hr.l10.pct >= 70 ? 'h-ok' : hr.l10.pct <= 45 ? 'h-bad' : ''}">L10: <strong>${hr.l10.hits}/${hr.l10.n}</strong> (${hr.l10.pct}%)</span>` : ''}
               ${hr.l20 && hr.l20.n > 10 ? `<span class="siq-hit-pill ${hr.l20.pct >= 70 ? 'h-ok' : hr.l20.pct <= 45 ? 'h-bad' : ''}">L20: <strong>${hr.l20.hits}/${hr.l20.n}</strong> (${hr.l20.pct}%)</span>` : ''}
               ${hr.split ? `<span class="siq-hit-pill">${escapeHtml(hr.split.label)}: <strong>${hr.split.hits}/${hr.split.n}</strong> (${hr.split.pct}%)</span>` : ''}
             </div>`
          : '';

        const gameBarsHtml = hr?.gameBars?.length
          ? `<div class="siq-game-bars" title="Historial real juego por juego (verde = cumplió, rojo = falló)">
               ${hr.gameBars.map((g) => `<span class="siq-gbar ${g.hit ? 'g-hit' : 'g-miss'}">${g.val}</span>`).join('')}
             </div>`
          : '';

        const dvpHtml = card.dvp
          ? `<span class="siq-dvp-pill tone-${card.dvp.tone}">${escapeHtml(card.dvp.badge)}</span>`
          : '';

        return `
          <div class="siq-prop-row">
            <div class="siq-prop-id">
              ${photoHtml}
              <div class="siq-prop-who">
                <div class="siq-prop-name">
                  ${escapeHtml(card.name)}
                  ${card.pos ? `<span class="siq-prop-pos">${escapeHtml(card.pos)}</span>` : ''}
                </div>
                <div class="siq-prop-meta">
                  <span>${escapeHtml(card.teamName)}</span> · <span>Proy: <strong>${card.avg}</strong></span> · <span>${escapeHtml(card.statLabel)}</span>
                </div>
                ${card.projectedBox ? `<div class="siq-box-proj">📊 Box Proy: ${escapeHtml(card.projectedBox)}</div>` : ''}
                <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:3px">
                  ${dvpHtml}
                  ${card.usageBumpNote ? `<span class="siq-usage-bump">${escapeHtml(card.usageBumpNote)}</span>` : ''}
                </div>
              </div>
            </div>

            <div class="siq-prop-chart-col">
              <div class="siq-prop-forecast-top">
                <span class="rec-pill ${recPillCls}">${escapeHtml(mainOpt?.btnTop || card.recNote)}</span>
                <span class="siq-prop-note-txt">${escapeHtml(card.recNote)}</span>
              </div>
              <div class="siq-prop-bar-line">
                <div class="siq-prob-bar siq-prob-bar-lg" title="${pct}% probabilidad IA">
                  <div class="siq-prob-fill tone-${barTone}" style="width:${Math.max(4, Math.min(100, pct))}%"></div>
                  <span class="siq-prob-midline"></span>
                </div>
                <span class="mt-prob-badge ${probBadgeCls(pct)}">${pct}%</span>
              </div>
              ${hitPillsHtml}
              ${gameBarsHtml}
              ${hr?.avgTrapWarning ? `<div class="siq-trap-warn">${escapeHtml(hr.avgTrapWarning)}</div>` : ''}
              ${
                altOpt
                  ? `<div class="siq-prop-alt-line">
                       <span>Opción contraria: <strong>${escapeHtml(altOpt.btnTop)}</strong> (${altOpt.probPct}%)</span>
                       <button type="button" class="siq-alt-btn ${altAdded ? 'added' : ''}" data-dp-c="${cIdx}" data-dp-o="${altIdx}">${altAdded ? '✅ En Ticket' : '➕ Alterno'}</button>
                     </div>`
                  : ''
              }
            </div>

            <div class="siq-prop-action">
              <button type="button" class="mt-add-btn ${mainAdded ? 'added' : ''}" data-dp-c="${cIdx}" data-dp-o="${recIdx}">
                ${mainAdded ? '✅ En Ticket' : '➕ Meter'}
              </button>
            </div>
          </div>`;
      })
      .join('');

    mount.innerHTML = `
      <div class="siq-props-panel">
        <div class="easy-section-head">👤 Pronósticos por Jugador SportIQ — ${escapeHtml(curCat.label)} ${outListNow.length ? `<span class="siq-usage-bump">⚡ Usage Bump Activo</span>` : ''}</div>
        <div class="dm-tabs" style="margin:8px 0 12px">
          ${cats
            .map(
              (c) =>
                `<button type="button" class="dm-tab-btn ${c.key === activeDpCatKey ? 'active' : ''}" data-dp-cat="${escapeHtml(c.key)}">${c.icon} ${escapeHtml(c.label)} (${c.cards.length})</button>`
            )
            .join('')}
        </div>
        <div class="siq-props-list">${rowsHtml}</div>
      </div>
    `;

    mount.querySelectorAll('[data-dp-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDpCatKey = btn.dataset.dpCat;
        renderDrafteaPlayerPhotoCards();
      });
    });

    mount.querySelectorAll('[data-dp-c]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = curCat.cards[Number(btn.dataset.dpC)];
        const opt = card?.options?.[Number(btn.dataset.dpO)];
        if (!card || !opt) return;
        const res = parlay.toggleCustomLeg(m, {
          uid: opt.uid,
          pick: opt.pickText,
          marketType: 'player_prop',
          dir: opt.dir,
          probPct: opt.probPct,
          emoji: '🧑‍🎤',
        });
        if (res.action === 'added') showToast(`✅ Jugador agregado (${opt.probPct}%): ${opt.pickText}`);
        else if (res.action === 'removed') showToast('🗑️ Jugador quitado del ticket');
        else if (res.action === 'blocked_max_legs') showToast(`🚫 Límite máximo: ${DRAFTEA_LIMITS.maxLegs} patas.`);
        renderDrafteaPlayerPhotoCards();
        renderParlay();
        renderMatches();
      });
    });
  };

  // V20/V22: Risk & Consensus Panel (enriches with Vercel server-side /api/council when hosted on HTTPS)
  let serverCouncilPatch = null;
  const renderCouncilProPanel = () => {
    const mount = document.getElementById('councilProMount');
    if (!mount) return;
    councilData = evaluateTenthManCouncil(m, { buzzIntel: liveBuzzNlp });
    if (!councilData) {
      mount.innerHTML = `<div class="deep-card full"><p>No hay datos suficientes para el análisis.</p></div>`;
      return;
    }
    if (serverCouncilPatch?.ok) {
      councilData = {
        ...councilData,
        verifiedServer: true,
        consensusPct: serverCouncilPatch.consensusPct,
        ciLow: serverCouncilPatch.ciLow,
        ciHigh: serverCouncilPatch.ciHigh,
        verdictLabel: serverCouncilPatch.verdictLabel,
        tenthMan: {
          ...councilData.tenthMan,
          alertLevel: serverCouncilPatch.alertLevel,
          collapseRiskPct: serverCouncilPatch.riskScore,
        },
      };
    }
    const c = councilData;
    const tm = c.tenthMan;
    const ms = c.mathSuite;
    const alertCls = tm.alertLevel === 'RED' ? 'tm-red' : tm.alertLevel === 'YELLOW' ? 'tm-yellow' : 'tm-green';

    const agentRowsHtml = c.agents
      .map((ag) => {
        const isTenth = ag.id === 'tenth_man';
        const barTone = isTenth ? 'lo' : ag.probPct >= 70 ? 'hi' : ag.probPct >= 60 ? 'mid' : ag.probPct >= 52 ? 'warn' : 'lo';
        const voteCls = ag.vote.startsWith('SÍ') ? 'rec-over' : ag.vote.startsWith('NO') ? 'rec-under' : 'rec-pick';
        return `
          <div class="siq-prop-row ${isTenth ? 'council-tenth-row' : ''}">
            <div class="siq-prop-id">
              <div class="siq-prop-photo-ph" style="width:40px;height:40px;font-size:18px">${ag.icon}</div>
              <div class="siq-prop-who">
                <div class="siq-prop-name">${escapeHtml(ag.name)} <span class="siq-prop-pos">Peso ${ag.weight}x</span></div>
                <div class="siq-prop-meta">${escapeHtml(ag.role)}</div>
              </div>
            </div>
            <div class="siq-prop-chart-col">
              <div class="siq-prop-forecast-top">
                <span class="rec-pill ${voteCls}">${escapeHtml(ag.vote)}</span>
                <span class="siq-prop-note-txt">${escapeHtml(ag.reason)}</span>
              </div>
              <div class="siq-prop-bar-line">
                <div class="siq-prob-bar siq-prob-bar-lg">
                  <div class="siq-prob-fill tone-${barTone}" style="width:${Math.max(5, Math.min(100, ag.probPct))}%"></div>
                  <span class="siq-prob-midline"></span>
                </div>
                <span class="mt-prob-badge ${probBadgeCls(ag.probPct)}">${ag.probPct}%</span>
              </div>
            </div>
            <div class="siq-prop-action">
              <span style="font-size:10.5px;color:#94a3b8;font-family:'JetBrains Mono',monospace">${isTenth ? `Colapso ${tm.collapseRiskPct}%` : 'BMA'}</span>
            </div>
          </div>`;
      })
      .join('');

    const buzzHtml = !liveBuzzNlp
      ? `<div style="font-size:12px;color:#7dd3fc">🔎 Escaneando en vivo ESPN Prensa y foros Reddit para ${escapeHtml(m.home.name)} vs ${escapeHtml(m.away.name)}...</div>`
      : liveBuzzNlp.posts?.length
      ? liveBuzzNlp.posts
          .map(
            (p) => `
            <div class="council-buzz-item tone-${p.sentiment}">
              <div><strong>${escapeHtml(p.source)}</strong> (${escapeHtml(p.side)}) ${p.tags?.length ? `· <span style="color:#fbbf24">${escapeHtml(p.tags.join(' '))}</span>` : ''}</div>
              <div style="margin-top:2px">${p.url ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer" style="color:#e2e8f0">${escapeHtml(p.title)}</a>` : escapeHtml(p.title)}</div>
            </div>`
          )
          .join('')
      : `<div style="font-size:12px;color:#94a3b8">✅ ${escapeHtml(liveBuzzNlp.summary)} (${liveBuzzNlp.totalScanned} hilos/noticias revisados).</div>`;

    mount.innerHTML = `
      <div class="deep-card full">
        <div class="council-pro-head">
          <div>
            <span class="pro-tier-badge">🛡️ Análisis de Riesgo y Consenso SportIQ${c.verifiedServer ? ' · 🔒 Servidor' : ''}</span>
            <h3 style="margin:6px 0 4px;font-size:18px;color:#fff">${escapeHtml(c.sportCouncilLabel || 'Panel de Consenso y Riesgo')}</h3>
            <p style="font-size:12px;color:#94a3b8;margin:0">Evaluación independiente por bloques (mercado, forma, marcador, bajas y contexto) más control estricto de posibles sorpresas.</p>
          </div>
          <div class="council-consensus-box ${alertCls}">
            <div style="font-size:11px;font-weight:800;opacity:0.9">PROBABILIDAD AJUSTADA</div>
            <div style="font-size:26px;font-weight:900;font-family:'JetBrains Mono',monospace">${c.consensusPct}%</div>
            <div style="font-size:11px">Rango estimado: <strong>${c.ciLow}% – ${c.ciHigh}%</strong> (±${c.epistemicSd}%)</div>
          </div>
        </div>

        <div class="council-tenth-box ${alertCls}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <strong>${escapeHtml(c.verdictLabel)}</strong>
            <span style="font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:900">Riesgo de Sorpresa: ${tm.collapseRiskPct}% · Factores a favor ${c.yesVotes}/9</span>
          </div>
          <div style="font-size:12px;color:#e2e8f0;margin-bottom:4px"><strong>Escenarios de riesgo detectados (¿Por qué podría fallar ${escapeHtml(analysis.favName)}?):</strong></div>
          <ul style="margin:0;padding-left:18px;font-size:12px;color:#cbd5e1;line-height:1.5">
            ${tm.fullThesis.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
          </ul>
        </div>

        <div class="council-math-grid">
          <div class="easy-info-box">
            <strong class="eib-title">🎲 Escenarios de Victoria y Remontada</strong>
            <div>Gana favorito: <strong style="color:#34d399">${ms.mc10k.favWinPct}%</strong> · Sorpresa: <strong style="color:#f87171">${ms.mc10k.upsetPct}%</strong></div>
            <div>Remonta si cae al descanso: <strong>${ms.mc10k.comebackIfDownAtHalfPct}%</strong></div>
            <div>Stake prudente sugerido: <strong>${ms.robustKellyPct}%</strong> de banca</div>
          </div>
          <div class="easy-info-box">
            <strong class="eib-title">🏆 Fuerza Relativa y Estabilidad</strong>
            <div>Nivel estimado Local: <strong>${(ms.glicko2TrueSkill.fusedHomeProb * 100).toFixed(1)}%</strong> · Visita: <strong>${((1 - ms.glicko2TrueSkill.fusedHomeProb) * 100).toFixed(1)}%</strong></div>
            <div>Certidumbre de muestra: <strong>${ms.glicko2TrueSkill.ratingUncertainty >= 0.35 ? 'Media' : 'Alta'}</strong></div>
            <div>Estabilidad del partido: <strong>${ms.timeSeriesFav.garchVol >= 1.2 ? 'Volátil' : 'Estable'}</strong></div>
          </div>
          ${
            ms.skellam
              ? `<div class="easy-info-box">
                   <strong class="eib-title">⚽ Distribución de Resultado (Fútbol)</strong>
                   <div>Local <strong>${(ms.skellam.homeWin * 100).toFixed(1)}%</strong> · Empate <strong>${(ms.skellam.draw * 100).toFixed(1)}%</strong> · Visita <strong>${(ms.skellam.awayWin * 100).toFixed(1)}%</strong></div>
                   <div style="font-size:11px;color:#94a3b8;margin-top:3px">Prob. gol min 75'-90'+: <strong>${ms.nhpp?.[5]?.probAtLeastOne ?? '—'}%</strong> · 0-15': <strong>${ms.nhpp?.[0]?.probAtLeastOne ?? '—'}%</strong></div>
                 </div>`
              : ''
          }
        </div>

        <div class="easy-section-head" style="margin-top:14px">📊 Desglose por Factor de Evaluación</div>
        <div class="siq-props-list">${agentRowsHtml}</div>

        <div class="easy-section-head" style="margin-top:14px">📰 Reportes Recientes de Prensa y Entorno</div>
        <div class="council-buzz-wrap">${buzzHtml}</div>
      </div>
    `;
  };

  renderCouncilProPanel();
  if (location.protocol === 'https:' && location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') {
    const favIsHomeSrv = analysis.favSide === 'home';
    fetch('/api/council', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid: m.uid,
        sport: m.sport,
        baseProb: (Number(analysis.probPct) || 55) / 100,
        mktProb: favIsHomeSrv ? (analysis.marketProbHome ?? 0.55) : (analysis.marketProbAway ?? 0.55),
        favInjuries: (favIsHomeSrv ? m.home?.injuriesCount : m.away?.injuriesCount) || 0,
        isB2BFav: Boolean(analysis.scheduleIntel?.isBackToBackFav),
        isRLM: Boolean(analysis.lineMove?.isReverseLineMove),
        drawProb: analysis.poisson?.drawPct ? analysis.poisson.drawPct / 100 : 0,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((srv) => {
        if (srv?.ok) {
          serverCouncilPatch = srv;
          renderCouncilProPanel();
        }
      })
      .catch(() => {});
  }
  analyzeMatchBuzzNLP(m)
    .then((res) => {
      liveBuzzNlp = res;
      renderCouncilProPanel();
    })
    .catch(() => {});

  // Bind What-If Player Toggle Chips (recalculates BOTH team lines AND player Usage Bump live!)
  el.modalBody.querySelectorAll('[data-wi-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.wiId;
      if (whatIfOutIds.has(pid)) whatIfOutIds.delete(pid);
      else whatIfOutIds.add(pid);
      btn.classList.toggle('is-out', whatIfOutIds.has(pid));
      renderDrafteaSection();
      renderDrafteaPlayerPhotoCards();
    });
  });

  renderDrafteaSection();
  renderDrafteaPlayerPhotoCards();
  mountInjuryAndLast10Center(document.getElementById('modalInjuryLast10Mount'), m, deep);

  // V36 Real Soccer L10 Corners & Cards + Official Referee Inspector (async, non-blocking)
  const socCcMount = document.getElementById('soccerRealCornersCardsMount');
  if (socCcMount && m.sport === 'soccer') {
    const refNames = deep?.officialInfo?.referees || [];
    socCcMount.innerHTML = `<div class="soccer-real-l10-box"><div style="font-size:12px;color:#7dd3fc">⏳ Calculando Córners y Tarjetas reales de los últimos partidos de ${escapeHtml(m.home.name)} y ${escapeHtml(m.away.name)}...</div></div>`;
    fetchSoccerMatchRealCornersCardsL10(m, deep)
      .then((cc) => {
        if (!socCcMount.isConnected) return;
        if (!cc || (!cc.corners && !cc.cards)) {
          socCcMount.innerHTML = '';
          return;
        }
        const badgeTone = (p) => (p >= 80 ? 'p-hi' : p >= 65 ? 'p-mid' : 'p-warn');
        const c = cc.corners;
        const k = cc.cards;
        socCcMount.innerHTML = `
          <div class="soccer-real-l10-box">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:13px;color:#f8fafc">📊 Córners y Tarjetas REALES (Últimos Partidos ESPN)</strong>
              ${refNames.length ? `<span class="s-pill" style="background:rgba(245,158,11,0.18);border-color:rgba(251,191,36,0.45);color:#fde68a">⚖️ Árbitro: ${escapeHtml(refNames[0])}</span>` : ''}
            </div>
            <div class="soccer-real-l10-grid">
              ${
                c
                  ? `<div style="background:rgba(9,13,24,0.72);padding:9px 11px;border-radius:9px;border:1px solid rgba(148,163,184,0.18)">
                       <div style="font-size:12px;font-weight:800;color:#7dd3fc;margin-bottom:5px">🚩 Córners Reales · Proy: ~${c.proj} <small style="color:#94a3b8">(${c.n} juegos)</small></div>
                       <div style="font-size:11px;color:#94a3b8;margin-bottom:6px">${escapeHtml(m.home.name)}: ${c.homeFor} favor / ${c.homeAg} contra · ${escapeHtml(m.away.name)}: ${c.awayFor} favor / ${c.awayAg} contra</div>
                       <div style="display:flex;gap:5px;flex-wrap:wrap">
                         <span class="mt-prob-badge ${badgeTone(c.o75.pct)}">+7.5: ${c.o75.hits}/${c.o75.n} (${c.o75.pct}%)</span>
                         <span class="mt-prob-badge ${badgeTone(c.o85.pct)}">+8.5: ${c.o85.hits}/${c.o85.n} (${c.o85.pct}%)</span>
                         <span class="mt-prob-badge ${badgeTone(c.o95.pct)}">+9.5: ${c.o95.hits}/${c.o95.n} (${c.o95.pct}%)</span>
                         <span class="mt-prob-badge ${badgeTone(c.u115.pct)}">-11.5: ${c.u115.hits}/${c.u115.n} (${c.u115.pct}%)</span>
                       </div>
                     </div>`
                  : ''
              }
              ${
                k
                  ? `<div style="background:rgba(9,13,24,0.72);padding:9px 11px;border-radius:9px;border:1px solid rgba(148,163,184,0.18)">
                       <div style="font-size:12px;font-weight:800;color:#fde68a;margin-bottom:5px">🟨 Tarjetas Reales · Proy: ~${k.proj} <small style="color:#94a3b8">(${k.n} juegos)</small>${k.isTrap ? ' <span style="color:#f87171">⚠️ TRAMPA en +2.5</span>' : ''}</div>
                       <div style="font-size:11px;color:#94a3b8;margin-bottom:6px">Propias prom.: ${escapeHtml(m.home.name)} ${k.homeFor} · ${escapeHtml(m.away.name)} ${k.awayFor}</div>
                       <div style="display:flex;gap:5px;flex-wrap:wrap">
                         <span class="mt-prob-badge ${badgeTone(k.o25.pct)}">+2.5: ${k.o25.hits}/${k.o25.n} (${k.o25.pct}%)</span>
                         <span class="mt-prob-badge ${badgeTone(k.o35.pct)}">+3.5: ${k.o35.hits}/${k.o35.n} (${k.o35.pct}%)</span>
                         <span class="mt-prob-badge ${badgeTone(k.o45.pct)}">+4.5: ${k.o45.hits}/${k.o45.n} (${k.o45.pct}%)</span>
                         <span class="mt-prob-badge ${badgeTone(k.u55.pct)}">-5.5: ${k.u55.hits}/${k.u55.n} (${k.u55.pct}%)</span>
                       </div>
                     </div>`
                  : ''
              }
            </div>
          </div>`;
      })
      .catch(() => {
        if (socCcMount.isConnected) socCcMount.innerHTML = '';
      });
  }

  const tacMount = document.getElementById('modalTactical1v1Mount');
  if (tacMount) {
    tacMount.innerHTML = renderTacticalMatchupPanel(m, m._tacticalIntel || null);
    fetchTacticalMatchIntel(m, deep?.rawSummary || null)
      .then((tac) => {
        if (tac && tacMount.isConnected) {
          tacMount.innerHTML = renderTacticalMatchupPanel(m, tac);
        }
      })
      .catch(() => {
        if (tacMount.isConnected) tacMount.innerHTML = '';
      });
  }

  el.modalBody.querySelectorAll('#deepTabsBar .deep-tab-btn').forEach((tb) => {
    tb.addEventListener('click', () => {
      const target = tb.dataset.tab;
      el.modalBody.querySelectorAll('#deepTabsBar .deep-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
      el.modalBody.querySelectorAll('.deep-tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
    });
  });

  document.getElementById('btnModalAddLeg')?.addEventListener('click', () => {
    handleToggleLeg(m);
    const currentTab = el.modalBody.querySelector('#deepTabsBar .deep-tab-btn.active')?.dataset.tab || 'overview';
    openDeepModal(m, currentTab);
  });

  // Favorite Team star toggles inside Modal
  const bindFavBtn = (btnId, teamName) => {
    document.getElementById(btnId)?.addEventListener('click', (e) => {
      const next = toggleFavoriteTeam(teamName);
      const isNow = next.some((f) => f.toLowerCase() === teamName.toLowerCase());
      e.currentTarget.textContent = `${isNow ? '⭐' : '☆'} ${teamName}`;
      showToast(isNow ? `⭐ ${teamName} agregado a Mis Equipos` : `Quitado ${teamName} de Mis Equipos`);
      if (state.proSystem === 'favorites') renderMatches();
    });
  };
  bindFavBtn('btnFavHomeTeam', m.home.name);
  bindFavBtn('btnFavAwayTeam', m.away.name);

  // V37: Mount interactive Multi-Market Dropping Odds (ML / O-U / Spread + Injury cross-link)
  const initDropMount = document.getElementById('modalDroppingOddsMount');
  if (initDropMount) {
    mountMultiMarketDroppingOdds(initDropMount, m, m.droppingOdds?.points || [], deep.injuries);
  }
  // V37: Lazy-load 3-Year Historical H2H + SOS + Luck (2024-2026 read-only index) without blocking modal open!
  const hmMount = document.getElementById('modalHardMathH2HMount');
  if (hmMount) {
    lookupMatch3YearIntel(m)
      .then((intel3y) => {
        if (intel3y && hmMount.isConnected) {
          hmMount.innerHTML = buildHardMathAndH2HPanelHtml(m, deep, intel3y);
        }
      })
      .catch(() => {});
  }

  // Enrich Dropping Odds sparkline with 24/7 Supabase snapshots on Vercel (ML + O/U + Spread)
  if (location.protocol === 'https:' && location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') {
    fetch(`/api/odds?mode=history&uid=${encodeURIComponent(m.uid)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && Array.isArray(d.points) && d.points.length >= 2) {
          const mount = document.getElementById('modalDroppingOddsMount');
          if (mount && mount.isConnected) mountMultiMarketDroppingOdds(mount, m, d.points, deep.injuries);
        }
      })
      .catch(() => {});
  }

  // Live Interactive Custom Draftea Line Evaluator inside 🌟 Súper Jugador Props Tab!
  el.modalBody.querySelectorAll('.prop-line-input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const pIdx = Number(inp.dataset.propP);
      const sIdx = Number(inp.dataset.propS);
      const pl = pp.players?.[pIdx];
      const pr = pl?.props?.[sIdx];
      if (!pr) return;
      const ev = evaluateCustomPlayerLine(pr, inp.value, pr.usageMult);
      if (!ev) return;
      const hitCell = document.getElementById(`propHit_${pIdx}_${sIdx}`);
      const probCell = document.getElementById(`propProb_${pIdx}_${sIdx}`);
      if (hitCell) hitCell.textContent = `${ev.hitCount}/${ev.n} (${ev.hitRatePct}%)`;
      if (probCell) {
        probCell.textContent = `${ev.overPct}%`;
        probCell.style.color = ev.overPct >= 70 ? '#34d399' : ev.overPct >= 55 ? '#38bdf8' : '#f87171';
      }
    });
  });
}

// =========================================================================
// AUTOMATIC TICKET ACTIONS
// =========================================================================
function triggerSafeAuto() {
  const empW = history.getEmpiricalWeights();
  const res = parlay.autoBuildBlindado(state.matches, empW);
  if (!res.count) {
    showToast('⚠️ No hay partidos por jugar disponibles todavía para armar el ticket seguro.');
  } else {
    const fb = res.used75Fallback ? ' (ampliado a ≥75%)' : ' (rocas ≥80%, sin RLM ni baja estrella)';
    showToast(`🛡️ Ticket Seguro v6: ${res.count} patas${fb} · ~${formatOddsDisplay(res.totalOdds)}`);
  }
  setActiveView('matches');
  renderParlay();
  renderMatches();
}

function triggerAllGamesOptimal() {
  const empW = history.getEmpiricalWeights();
  const res = parlay.autoBuildAllGamesOptimal(state.matches, 10, empW);
  if (!res.count) {
    showToast('⚠️ No hay partidos por jugar disponibles ahora mismo.');
  } else {
    showToast(`🌐 Mixto IA Optimizado: ${res.count} patas de ${res.sportsCount} deportes (${res.multiMarketCount} mercados alternativos) · ~${formatOddsDisplay(res.totalOdds)}`);
  }
  setActiveView('matches');
  renderParlay();
  renderMatches();
}

function updateCustomBuilderUI() {
  const wanted = Math.max(2, Math.min(DRAFTEA_LIMITS.maxLegs, parseInt(el.customLegsInput?.value, 10) || 25));
  document.querySelectorAll('[data-leg-preset]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.legPreset) === wanted);
  });

  if (el.builderSportChips) {
    const allSelected = state.builderSports.size === 0;
    el.builderSportChips.querySelectorAll('.bs-chip').forEach((btn) => {
      const sp = btn.dataset.bsport;
      btn.classList.toggle('active', sp === 'all' ? allSelected : state.builderSports.has(sp));
    });
  }

  if (el.btnBuildCustomSafe) {
    let sportTag = 'Todos';
    if (state.builderSports.size > 0) {
      const labels = Array.from(state.builderSports).map((s) => SPORT_META[s]?.label || s.toUpperCase());
      sportTag = labels.length <= 2 ? labels.join(' + ') : `${labels.length} deportes`;
    }
    el.btnBuildCustomSafe.textContent = `⚡ Crear Ticket Seguro (${wanted} patas · ${sportTag})`;
  }
}

function triggerCustomSafe() {
  const empW = history.getEmpiricalWeights();
  const wanted = Math.max(2, Math.min(DRAFTEA_LIMITS.maxLegs, parseInt(el.customLegsInput.value, 10) || 25));
  const mode = el.customModeSelect?.value || 'all_safe';
  el.customLegsInput.value = wanted;
  updateCustomBuilderUI();

  const res = parlay.autoBuildFilteredSafeTicket(state.matches, {
    targetLegs: wanted,
    sports: state.builderSports,
    marketMode: mode,
    empiricalWeights: empW,
  });

  if (!res.count) {
    const spMsg = state.builderSports.size > 0
      ? ` en los deportes elegidos (${res.sportNames})`
      : '';
    showToast(`⚠️ No hay partidos próximos disponibles${spMsg} en este momento.`);
  } else {
    const extra = res.hitOddsCap ? ' · tope máximo 25,000x' : '';
    const partial = res.count < res.requested ? ` (solo ${res.count} juegos activos en ese filtro)` : '';
    showToast(
      `🎯 Ticket Seguro (${res.sportNames}): ${res.count}/${res.requested} patas · ${res.maxProb}% → ${res.minProb}% · ~${formatOddsDisplay(res.totalOdds)}${extra}${partial}`
    );
  }
  setActiveView('matches');
  renderParlay();
  renderMatches();
}

function triggerDrafteaMax() {
  const empW = history.getEmpiricalWeights();
  const res = parlay.autoBuildDrafteaMax(state.matches, empW, 25);
  if (!res.count) {
    showToast('⚠️ No hay partidos por jugar disponibles ahora mismo.');
  } else {
    const probNote = res.realJointProbPct ? ` · Prob. real ${res.realJointProbPct}%` : '';
    showToast(`🚀 Optimizador 25x: ${res.count} patas seleccionadas · ~${formatOddsDisplay(res.totalOdds)}${probNote}`);
  }
  setActiveView('matches');
  renderParlay();
  renderMatches();
}

// =========================================================================
// RENDER PARLAY SIMULATOR (WITH BOOSTER & INLINE EDITABLE DRAFTEA ODDS)
// =========================================================================
function renderParlay() {
  const bkStats = bankroll?.getStats ? bankroll.getStats() : { currentBankroll: 100 };
  const metrics = parlay.getMetrics(bkStats.currentBankroll || 100);
  el.stakeInput.value = parlay.stake;
  el.parlayGrade.textContent = metrics.lastAutoLabel ? `${metrics.lastAutoLabel} · ${metrics.grade}` : metrics.grade;
  el.pmCount.textContent = metrics.count;
  el.pmOdds.textContent = formatOddsDisplay(metrics.totalOdds);
  const mCnt = document.getElementById('mobileTicketCount');
  const mOdds = document.getElementById('mobileTicketOdds');
  if (mCnt) mCnt.textContent = String(metrics.count);
  if (mOdds) mOdds.textContent = formatOddsDisplay(metrics.totalOdds);
  el.pmPayout.textContent = `$${metrics.payout.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  el.pmJointProb.innerHTML = `${metrics.jointProbPct}%${metrics.hasSgp ? ` <small style="color:${metrics.corrDeltaPct >= 0 ? '#34d399' : '#fbbf24'};font-size:10px" title="Probabilidad ajustada por selecciones del mismo partido">🔗SGP</small>` : ''} <small style="color:${metrics.ticketEvPct >= 0 ? '#34d399' : '#94a3b8'};font-size:10.5px">(${metrics.ticketEvPct >= 0 ? '+' : ''}${metrics.ticketEvPct}% EV)</small>`;

  // Sync booster chips
  el.boosterActiveTag.textContent = parlay.boostPct > 0 ? `Activo: +${parlay.boostPct}%` : 'Sin Booster (0%)';
  document.querySelectorAll('#boosterChips .chip').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.boost) === parlay.boostPct);
  });

  if (metrics.count > 0 && parlay.boostPct > 0) {
    el.boostSummaryPill.classList.remove('hidden');
    el.boostSummaryPill.innerHTML = `⚡ Booster +${parlay.boostPct}%: ${formatOddsDisplay(metrics.baseOdds)} → <strong>${formatOddsDisplay(metrics.totalOdds)}</strong> (+$${metrics.boostExtraMXN.toFixed(2)} MXN extra)`;
  } else {
    el.boostSummaryPill.classList.add('hidden');
  }

  const kellyBox = document.getElementById('parlayKellyBox');
  if (kellyBox) {
    if (metrics.count > 0 && metrics.kelly) {
      kellyBox.classList.remove('hidden');
      kellyBox.className = `kelly-side-box ${metrics.kelly.isPositive ? 'pos' : 'neg'}`;
      kellyBox.innerHTML = `
        <span>${escapeHtml(metrics.kelly.label)}</span>
        ${
          metrics.kelly.isPositive && metrics.kelly.suggestedMXN > 0
            ? `<button type="button" class="mt-add-btn" id="btnApplyKellyStake">Usar $${metrics.kelly.suggestedMXN}</button>`
            : ''
        }
      `;
      kellyBox.querySelector('#btnApplyKellyStake')?.addEventListener('click', () => {
        parlay.setStake(metrics.kelly.suggestedMXN);
        renderParlay();
        showToast(`📐 Entrada ajustada a $${metrics.kelly.suggestedMXN} MXN (¼ Kelly)`);
      });
    } else {
      kellyBox.classList.add('hidden');
    }
  }

  const sgpInsights = analyzeParlaySgpCorrelations(parlay.legs);
  const sgpHtml = sgpInsights
    .map((x) => `<div class="sgp-corr-box ${escapeHtml(x.tone)}">${escapeHtml(x.text)}</div>`)
    .join('');
  el.parlayWarnings.innerHTML =
    sgpHtml +
    metrics.warnings
      .map((w) => `<div class="warn-box">${escapeHtml(w)}</div>`)
      .join('');

  if (!parlay.legs.length) {
    el.parlayLegs.innerHTML = `
      <div class="parlay-empty">
        Haz clic en <strong>➕ Ticket</strong> en cualquier partido o usa el <strong>🤖 Generador Automático</strong>. Haz clic en la cuota (<code>✎</code>) para ajustar el momio exacto.
      </div>
    `;
    return;
  }

  el.parlayLegs.innerHTML = parlay.legs
    .map(
      (l, idx) => `
      <div class="leg-item" data-leg-uid="${escapeHtml(l.uid)}">
        <div class="leg-info">
          <div class="leg-pick">${idx + 1}. ${l.emoji} ${escapeHtml(l.pick)}</div>
          <div class="leg-meta">${escapeHtml(l.matchup)} · <span style="color:${l.tierColor};font-weight:700">${l.probPct}%</span></div>
        </div>
        <div class="leg-right">
          <button class="leg-odds-btn ${l.customOdds ? 'custom' : ''}" data-edit-odds="${escapeHtml(l.uid)}" title="Clic para editar el momio decimal exacto" type="button">
            ${Number(l.odds).toFixed(2)}x ✎
          </button>
          <button class="leg-del" data-del="${escapeHtml(l.uid)}" title="Quitar" type="button">✕</button>
        </div>
      </div>`
    )
    .join('');

  el.parlayLegs.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      parlay.remove(btn.dataset.del);
      renderParlay();
      renderMatches();
    });
  });

  // Inline odd editor (no blocking prompt dialogs)
  el.parlayLegs.querySelectorAll('[data-edit-odds]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.editOdds;
      const leg = parlay.legs.find((x) => x.uid === uid);
      if (!leg) return;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '0.01';
      inp.min = '1.01';
      inp.max = '500';
      inp.value = Number(leg.odds).toFixed(2);
      inp.style.cssText = 'width:62px;background:#0e121d;border:1px solid #f59e0b;border-radius:6px;color:#fbbf24;font-family:JetBrains Mono,monospace;font-size:12px;font-weight:800;padding:2px 4px;text-align:center;';
      btn.replaceWith(inp);
      inp.focus();
      inp.select();
      const commit = () => {
        if (parlay.updateLegOdds(uid, inp.value)) {
          showToast(`✏️ Momio actualizado a ${Number(inp.value).toFixed(2)}x`);
        }
        renderParlay();
      };
      inp.addEventListener('blur', commit);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') inp.blur();
        if (e.key === 'Escape') renderParlay();
      });
    });
  });
}

// =========================================================================
// V8 MEGA: DRAFTEA TICKET FORENSIC SCANNER (OCR + LINK + TEXT + MONTE CARLO)
// =========================================================================
function populateScannerDatalist() {
  if (!el.scannerMatchesDatalist) return;
  const opts = state.matches
    .filter((m) => m.state !== 'post')
    .slice(0, 260)
    .map((m) => `<option value="${escapeHtml(`${m.home.name} vs ${m.away.name} (${m.leagueLabel})`)}"></option>`)
    .join('');
  el.scannerMatchesDatalist.innerHTML = opts;
}

function addPhotosToQueue(fileList) {
  const valid = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith('image/'));
  if (!valid.length) {
    showToast('⚠️ Sube o pega archivos de imagen válidos (PNG/JPG/WebP).');
    return;
  }
  for (const file of valid) {
    state.scannerPhotoQueue.push({
      id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      url: URL.createObjectURL(file),
    });
  }
  renderPhotoQueue();
  showToast(`📸 ${valid.length} foto(s) agregada(s) — agrega más con ➕ o presiona ➤ para escanear`);
}

function removePhotoFromQueue(id) {
  const idx = state.scannerPhotoQueue.findIndex((p) => p.id === id);
  if (idx >= 0) {
    try { URL.revokeObjectURL(state.scannerPhotoQueue[idx].url); } catch { /* ignore */ }
    state.scannerPhotoQueue.splice(idx, 1);
  }
  renderPhotoQueue();
}

function clearPhotoQueue() {
  for (const p of state.scannerPhotoQueue) {
    try { URL.revokeObjectURL(p.url); } catch { /* ignore */ }
  }
  state.scannerPhotoQueue = [];
  renderPhotoQueue();
}

function renderPhotoQueue() {
  if (!el.photoQueueWrap || !el.photoQueueStrip) return;
  const count = state.scannerPhotoQueue.length;
  el.photoQueueWrap.classList.toggle('hidden', count === 0);
  if (el.photoQueueCount) el.photoQueueCount.textContent = `${count} foto(s) lista(s) para escanear`;
  if (el.sendPhotosLabel) el.sendPhotosLabel.textContent = count > 1 ? `Escanear (${count})` : 'Escanear';
  if (el.btnSendPhotosOCR) el.btnSendPhotosOCR.disabled = state.scannerBusy || count === 0;

  el.photoQueueStrip.innerHTML = state.scannerPhotoQueue
    .map(
      (p, i) => `
      <div class="photo-thumb">
        <img src="${escapeHtml(p.url)}" alt="Captura ${i + 1}" />
        <span class="photo-thumb-idx">#${i + 1}</span>
        <button class="photo-thumb-del" type="button" data-rm-photo="${escapeHtml(p.id)}" title="Quitar foto">✕</button>
      </div>`
    )
    .join('');

  el.photoQueueStrip.querySelectorAll('[data-rm-photo]').forEach((btn) => {
    btn.addEventListener('click', () => removePhotoFromQueue(btn.dataset.rmPhoto));
  });
}

async function handleSendPhotosOCR() {
  if (!state.scannerPhotoQueue.length) {
    showToast('⚠️ Agrega al menos 1 captura con ➕ primero.');
    return;
  }
  if (state.scannerBusy) return;
  state.scannerBusy = true;
  renderPhotoQueue();

  try {
    const files = state.scannerPhotoQueue.map((p) => p.file);
    el.ocrStatusBar.textContent = `⏳ Escaneando ${files.length} foto(s) en HD (optimizando contraste)...`;

    const rawText = await runMultiImageOCR(files, (msg) => {
      el.ocrStatusBar.textContent = `⏳ ${msg}`;
    });

    if (!rawText || rawText.length < 4) {
      el.ocrStatusBar.textContent = '⚠️ No se detectó texto legible — prueba capturas más nítidas o escribe tus patas a la derecha.';
      showToast('⚠️ OCR no pudo leer texto claro de las imágenes');
      return;
    }

    el.ticketTextInput.value = rawText;
    const parsed = parseTicketText(rawText);
    if (parsed.ticketStake && parsed.ticketStake > 0) {
      el.scannerStakeInput.value = parsed.ticketStake;
    }
    el.ocrStatusBar.textContent = `✅ OCR HD completado (${files.length} foto(s)): ${parsed.legs.length} pata(s) detectadas y auditadas abajo ↓`;
    state.scannedRawLegs = parsed.legs;
    renderScannerAuditResults();
    el.scannerResults?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`📸 ¡Listo! ${parsed.legs.length} pata(s) auditadas de ${files.length} foto(s)`);
  } catch (err) {
    el.ocrStatusBar.textContent = `❌ Error OCR: ${err.message}`;
    showToast(`⚠️ Error en OCR: ${err.message}`);
  } finally {
    state.scannerBusy = false;
    renderPhotoQueue();
  }
}

function runTextAuditNow() {
  const raw = el.ticketTextInput.value.trim();
  if (!raw) {
    showToast('⚠️ Sube una captura o escribe al menos 1 pata para auditar.');
    return;
  }
  const parsed = parseTicketText(raw);
  if (!parsed.legs.length) {
    showToast('⚠️ No se reconocieron patas válidas. Pon 1 selección por línea (ej. Gana Barcelona 1.15x).');
    return;
  }
  if (parsed.ticketStake && parsed.ticketStake > 0 && Number(el.scannerStakeInput.value) === 25) {
    el.scannerStakeInput.value = parsed.ticketStake;
  }
  state.scannedRawLegs = parsed.legs;
  renderScannerAuditResults();
}

function handleScannerQuickAdd() {
  const q = (el.scannerQuickSearch.value || '').trim();
  if (!q) {
    showToast('⚠️ Selecciona o escribe un partido primero.');
    return;
  }
  const cleanName = q.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
  const found = state.matches.find((m) => `${m.home.name} vs ${m.away.name}`.toLowerCase() === cleanName)
    || state.matches.find((m) => `${m.home.name} ${m.away.name}`.toLowerCase().includes(cleanName.split(' vs ')[0]));

  const mk = el.scannerQuickMarket.value;
  let lineText = '';
  if (found) {
    const pair = `${found.home.name} vs ${found.away.name}`;
    if (mk === 'winner_home') lineText = `Gana ${found.home.name} · ${pair}`;
    else if (mk === 'winner_away') lineText = `Gana ${found.away.name} · ${pair}`;
    else if (mk === 'dc_home') lineText = `Doble Oportunidad ${found.home.name} o Empate (1X) · ${pair}`;
    else if (mk === 'dc_away') lineText = `Doble Oportunidad ${found.away.name} o Empate (X2) · ${pair}`;
    else if (mk === 'over_1.5') lineText = `Más de 1.5 Goles · ${pair}`;
    else if (mk === 'over_2.5') lineText = `Más de 2.5 Goles · ${pair}`;
    else if (mk === 'under_3.5') lineText = `Menos de 3.5 Goles · ${pair}`;
    else if (mk === 'btts_yes') lineText = `Ambos Anotan Sí · ${pair}`;
    else if (mk === 'corners_7.5') lineText = `Más de 7.5 Córners · ${pair}`;
    else if (mk === 'cards_2.5') lineText = `Más de 2.5 Tarjetas · ${pair}`;
  } else {
    lineText = `Gana ${q}`;
  }

  const prev = el.ticketTextInput.value.trim();
  el.ticketTextInput.value = prev ? `${prev}\n${lineText}` : lineText;
  el.scannerQuickSearch.value = '';
  runTextAuditNow();
}

function loadLiveSampleTicket() {
  const pool = state.matches.filter((m) => m.state !== 'post');
  if (!pool.length) {
    showToast('⏳ Espera a que termine el escaneo inicial de partidos...');
    return;
  }
  const liveStrong = pool.find((m) => m.state === 'in' && m.sport === 'soccer') || pool.find((m) => m.state === 'in');
  const rockPre = pool.find((m) => m.state === 'pre' && m.analysis.probPct >= 80 && m.uid !== liveStrong?.uid);
  const soccerPre = pool.find((m) => m.state === 'pre' && m.sport === 'soccer' && m.uid !== rockPre?.uid && m.uid !== liveStrong?.uid);
  const dogTrap = pool.find((m) => m.state === 'pre' && m.analysis.probPct >= 75 && m.uid !== rockPre?.uid && m.uid !== soccerPre?.uid);

  const lines = [];
  if (liveStrong) {
    const fav = liveStrong.analysis.liveIntel?.liveFavName || liveStrong.analysis.favName;
    lines.push(`GANA PA ${fav} · ${liveStrong.home.name} vs ${liveStrong.away.name}`);
  }
  if (rockPre) {
    lines.push(`GANA PA ${rockPre.analysis.favName} · ${rockPre.home.name} vs ${rockPre.away.name} ${rockPre.analysis.estOdds.toFixed(2)}x`);
  }
  if (soccerPre) {
    lines.push(`GOLES TOTALES Más de 1.5 · ${soccerPre.home.name} vs ${soccerPre.away.name} 1.26x`);
  }
  if (dogTrap) {
    // Deliberately pick the underdog on 1 leg to demonstrate Weakest-Link & "VA A PERDER" detection!
    lines.push(`GANA PA ${dogTrap.analysis.dogName} · ${dogTrap.home.name} vs ${dogTrap.away.name} 4.20x`);
  }

  el.ticketTextInput.value = lines.join('\n');
  runTextAuditNow();
  showToast('🧪 Boleto real cargado (incluye patas en vivo + 1 trampa para probar el detector)');
}

function renderScannerAuditResults() {
  if (!el.scannerResults) return;
  if (!state.scannedRawLegs.length) {
    el.scannerResults.classList.add('hidden');
    el.scannerResults.innerHTML = '';
    return;
  }

  const stake = Math.max(1, Number(el.scannerStakeInput.value) || 25);
  const evaluated = state.scannedRawLegs.map((leg) => evaluateScannedLeg(leg, state.matches));
  const audit = auditTicketPortfolio(evaluated, stake);
  if (!audit) return;

  el.scannerResults.classList.remove('hidden');
  const ov = audit.overallVerdict;
  const bk = audit.breakdown;

  const whatIfHtml = audit.whatIfText
    ? `<div class="whatif-bar">
        <span>${escapeHtml(audit.whatIfText)}</span>
        <button class="btn btn-emerald btn-sm" id="btnRemoveWeakestLeg" data-weak-id="${escapeHtml(audit.weakest.id)}" type="button">
          ✂️ Quitar Eslabón Más Débil
        </button>
      </div>`
    : '';

  const sameGameWarn = audit.sameGameDuplicates > 0
    ? `<div style="margin-top:8px;font-size:11.5px;color:#fbbf24">⚠️ Correlación detectada: tienes múltiples selecciones del mismo partido (el Monte Carlo 5,000 ya aplicó acoplamiento correlacionado).</div>`
    : '';

  const swappableRisky = evaluated.filter((l) => l.recommendedSwap?.swapLegPatch && l.probPct < 70);

  const tableRowsHtml = evaluated
    .map((l, idx) => {
      const probColor = l.verdict.tone === 'win' ? '#34d399' : l.verdict.tone === 'good' ? '#38bdf8' : l.verdict.tone === 'warn' ? '#fbbf24' : '#f87171';
      const livePill = l.isLive && l.match
        ? `<span class="live-badge">● EN VIVO ${escapeHtml(l.match.home.score)}-${escapeHtml(l.match.away.score)} (${escapeHtml(l.match.statusDetail)})</span>`
        : l.settledScoreHint
        ? `<span class="sat-date-pill">🏁 ${escapeHtml(l.settledScoreHint)}</span>`
        : l.dateHint && !l.match
        ? `<span class="sat-date-pill">📅 ${escapeHtml(l.dateHint)}</span>`
        : '';

      const sw = l.recommendedSwap || {
        action: 'advice',
        headline: '💡 Sugerencia IA',
        bestLabel: l.saferAlt || 'Revisar línea más segura',
        bestProbPct: Math.min(85, +(l.probPct + 15).toFixed(0)),
        bestOdds: null,
        whyText: 'Revisa el mercado más probable de este encuentro.',
        swapLegPatch: null,
        backups: [],
      };

      const reasonsList = [
        ...(l.reasons || []).slice(0, 3).map((r) => `<li class="ok">✅ ${escapeHtml(r)}</li>`),
        ...(l.risks || []).slice(0, 3).map((r) => `<li class="bad">⚠️ ${escapeHtml(r)}</li>`),
      ].join('');

      const backupsHtml = sw.backups && sw.backups.length
        ? `<div class="sat-backups">
            ${sw.backups
              .slice(0, 2)
              .map((b) => `<span class="sat-backup-chip">🔹 También: ${escapeHtml(b.label)} (<strong>${b.probPct}%</strong>)</span>`)
              .join('')}
          </div>`
        : '';

      const swapBtnHtml = sw.swapLegPatch
        ? `<button class="btn btn-emerald btn-sm" data-scan-swap="${escapeHtml(l.id)}" type="button" title="Cambiar tu selección por la que proyecta la página y recalcular el boleto">
            🔄 Cambiar por esta
          </button>`
        : '';

      return `
        <tr class="sat-row tone-${l.verdict.tone}">
          <td class="sat-col-user">
            <div class="sat-user-head">
              <div>
                <div class="sat-user-meta">
                  <span class="sl-verdict tone-${l.verdict.tone}">#${idx + 1} · ${escapeHtml(l.verdict.label)}</span>
                  ${livePill}
                </div>
                <div class="sl-pick" style="margin-top:6px">${l.match ? `${l.match.emoji} ` : '🎟️ '}${escapeHtml(l.marketLabel)}</div>
                <div class="sl-match">${l.match ? `${escapeHtml(l.match.home.name)} vs ${escapeHtml(l.match.away.name)} · ${escapeHtml(l.match.leagueLabel)}` : escapeHtml(l.matchupHint || l.rawText)}</div>
              </div>
              <div class="sl-prob" style="color:${probColor}">
                ${l.probPct}%
                <span style="display:block;font-size:10.5px;color:#94a3b8;font-weight:700">~${Number(l.estOdds).toFixed(2)}x</span>
              </div>
            </div>
            <div class="sat-source">${escapeHtml(l.sourceLabel)}</div>
            ${reasonsList ? `<ul class="sat-reasons">${reasonsList}</ul>` : ''}
          </td>

          <td class="sat-col-swap">
            <div class="sat-swap-box sw-${escapeHtml(sw.action)}">
              <div class="sat-swap-head">${escapeHtml(sw.headline)}</div>
              <div class="sat-swap-main">
                <div class="sat-swap-pick">${escapeHtml(sw.bestLabel)}</div>
                <div class="sat-swap-badge">
                  ${sw.bestProbPct}%
                  ${sw.bestOdds ? `<small>~${Number(sw.bestOdds).toFixed(2)}x</small>` : '<small>Proy. IA</small>'}
                </div>
              </div>
              <div class="sat-swap-why">${escapeHtml(sw.whyText)}</div>
              ${backupsHtml}
            </div>
            <div class="sat-actions">
              ${swapBtnHtml}
              ${
                l.match
                  ? `<button class="btn btn-ghost btn-sm" data-scan-deep="${escapeHtml(l.match.uid)}" type="button">⚛️ Ver Partido</button>`
                  : ''
              }
              <button class="btn btn-ghost btn-sm" data-scan-remove="${escapeHtml(l.id)}" type="button" title="Quitar esta pata y recalcular el boleto">✕ Quitar</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');

  el.scannerResults.innerHTML = `
    <div class="ticket-verdict-hero tone-${ov.tone}">
      <div class="tv-head">
        <div>
          <div class="tv-title">${escapeHtml(ov.title)}</div>
          <div class="tv-sub">${escapeHtml(ov.subtitle)}</div>
          <div class="summary-pills" style="margin-top:8px;margin-bottom:0">
            <span class="s-pill" style="color:#34d399">🏆 Va a Ganar: ${bk.countWillWin}</span>
            <span class="s-pill" style="color:#7dd3fc">✅ Puede Ganar: ${bk.countCanWin}</span>
            <span class="s-pill" style="color:#fbbf24">⚠️ Volado: ${bk.countRisk}</span>
            <span class="s-pill" style="color:#f87171">🚨 Va a Perder: ${bk.countWillLose}</span>
          </div>
        </div>
        <div class="tv-big-prob" style="color:${ov.tone === 'win' ? '#34d399' : ov.tone === 'good' ? '#38bdf8' : ov.tone === 'warn' ? '#fbbf24' : '#f87171'}">
          <strong>${audit.winAllPct}%</strong>
          <span>Prob. cobrar todo (MC 5,000)</span>
        </div>
      </div>

      <div class="tv-metrics-grid">
        <div class="tv-m">
          <span>Patas Esperadas</span>
          <strong>${audit.expectedHits} / ${audit.count}</strong>
        </div>
        <div class="tv-m">
          <span>Chance caer x 1 pata</span>
          <strong style="color:#fbbf24">${audit.missByOnePct}%</strong>
        </div>
        <div class="tv-m">
          <span>Momio Combinado</span>
          <strong style="color:#c084fc">${formatOddsDisplay(audit.totalOdds)}</strong>
        </div>
        <div class="tv-m">
          <span>Ganancia Est. ($${stake})</span>
          <strong style="color:#34d399">$${audit.estPayout.toFixed(2)}</strong>
        </div>
        <div class="tv-m">
          <span>Valor Matemático</span>
          <strong style="color:${audit.ev.isPositiveEV ? '#34d399' : '#f87171'}">${audit.ev.evPct >= 0 ? '+' : ''}${audit.ev.evPct}% EV</strong>
        </div>
      </div>
      ${sameGameWarn}
      ${whatIfHtml}
      <div style="margin-top:10px;display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
        ${
          swappableRisky.length
            ? `<button class="btn btn-sky btn-sm" id="btnSwapAllRisky" type="button">✨ Optimizar ${swappableRisky.length} Riesgosa(s) por IA</button>`
            : ''
        }
        <button class="btn btn-emerald btn-sm" id="btnSaveScannedToBankroll" type="button">💰 Guardar este Boleto en Mi Banca (ROI)</button>
      </div>
    </div>

    <div class="scan-table-wrap">
      <table class="scan-audit-table">
        <colgroup>
          <col style="width:50%" />
          <col style="width:50%" />
        </colgroup>
        <thead>
          <tr>
            <th class="sat-th-user">📌 1. Lo Que Pusiste + Por Qué Está Bien o Mal</th>
            <th class="sat-th-swap">💡 2. Por Qué Cambiarlo (Lo Que la Página Cree Que Saldrá)</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
        </tbody>
      </table>
    </div>
  `;

  el.scannerResults.querySelector('#btnSwapAllRisky')?.addEventListener('click', () => {
    let swapped = 0;
    for (const ev of swappableRisky) {
      const rawLeg = state.scannedRawLegs.find((x) => x.id === ev.id);
      const patch = ev.recommendedSwap?.swapLegPatch;
      if (!rawLeg || !patch) continue;
      rawLeg.marketType = patch.marketType;
      rawLeg.line = patch.line;
      rawLeg.pickTarget = patch.pickTarget || '';
      if (patch.drafteaOdds) rawLeg.drafteaOdds = patch.drafteaOdds;
      if (ev.match) rawLeg.matchupHint = `${ev.match.home.name} vs ${ev.match.away.name}`;
      swapped++;
    }
    if (swapped) {
      renderScannerAuditResults();
      showToast(`✨ ${swapped} pata(s) riesgosa(s) cambiadas por la mejor proyección IA`);
    }
  });

  el.scannerResults.querySelectorAll('[data-scan-swap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.scanSwap;
      const ev = evaluated.find((x) => x.id === sid);
      const rawLeg = state.scannedRawLegs.find((x) => x.id === sid);
      const patch = ev?.recommendedSwap?.swapLegPatch;
      if (!ev || !rawLeg || !patch) return;
      rawLeg.marketType = patch.marketType;
      rawLeg.line = patch.line;
      rawLeg.pickTarget = patch.pickTarget || '';
      if (patch.drafteaOdds) rawLeg.drafteaOdds = patch.drafteaOdds;
      if (ev.match) rawLeg.matchupHint = `${ev.match.home.name} vs ${ev.match.away.name}`;
      renderScannerAuditResults();
      showToast(`🔄 Cambiada por "${ev.recommendedSwap.bestLabel}" — probabilidad recalculada`);
    });
  });

  el.scannerResults.querySelector('#btnSaveScannedToBankroll')?.addEventListener('click', async () => {
    const sports = Array.from(new Set(evaluated.filter((x) => x.match?.sport).map((x) => x.match.sport)));
    const sportTag = sports.length === 1 ? sports[0] : 'mixto';
    await bankroll.addBet({
      title: `Escaneado (${audit.count} patas): ${evaluated.slice(0, 2).map((x) => x.marketLabel).join(' + ')}`,
      sport: sportTag,
      stake,
      odds: audit.totalOdds,
      legsCount: audit.count,
      notes: `Prob. MC 5k: ${audit.winAllPct}%`,
    });
    renderBankrollView();
    showToast(`💰 Boleto ($${stake} a ${audit.totalOdds}x) guardado en tu Banca ROI`);
  });

  el.scannerResults.querySelector('#btnRemoveWeakestLeg')?.addEventListener('click', (e) => {
    const wid = e.currentTarget.dataset.weakId;
    state.scannedRawLegs = state.scannedRawLegs.filter((x) => x.id !== wid);
    renderScannerAuditResults();
    showToast('✂️ Eslabón más débil eliminado — boleto recalculado');
  });

  el.scannerResults.querySelectorAll('[data-scan-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rid = btn.dataset.scanRemove;
      state.scannedRawLegs = state.scannedRawLegs.filter((x) => x.id !== rid);
      renderScannerAuditResults();
      showToast('🗑️ Pata quitada y probabilidad del boleto recalculada');
    });
  });

  el.scannerResults.querySelectorAll('[data-scan-deep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = state.matches.find((x) => x.uid === btn.dataset.scanDeep);
      if (m) openDeepModal(m);
    });
  });
}

// =========================================================================
// V13 SCOREAI-LEVEL GRÁFICOS VIEW (RADAR + BARS + RATINGS + CARA A CARA + HEATMAP)
// =========================================================================
function renderChartsView() {
  if (!el.chartsList) return;
  const q = normalizeSearchText(state.chartsQuery);

  const pool = state.matches
    .filter((m) => {
      if (state.chartsStatus === 'in' && m.state !== 'in') return false;
      if (state.chartsStatus === 'pre' && m.state !== 'pre') return false;
      if (state.chartsStatus === 'active' && m.state === 'post') return false;
      if (state.chartsSport !== 'all' && m.sport !== state.chartsSport) return false;
      if (q && !(m.analysis?.searchIndex || '').includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.state === 'in' && b.state !== 'in') return -1;
      if (b.state === 'in' && a.state !== 'in') return 1;
      return getEffectiveProb(b) - getEffectiveProb(a);
    });

  if (el.chartsCount) el.chartsCount.textContent = `${pool.length} partido(s) con Radar + Barras`;

  if (!pool.length) {
    el.chartsList.innerHTML = `<div class="empty-state"><div style="font-size:32px">📊</div><p><strong>No hay partidos en Gráficos con este filtro.</strong></p></div>`;
    return;
  }

  const slice = pool.slice(0, state.chartsLimit);

  const cardsHtml = slice
    .map((m) => {
      const prof = computeMatchVisualProfile(m);
      const isLive = m.state === 'in';
      const hasScore = m.home.score !== '' || m.away.score !== '';
      const safeUid = escapeHtml(m.uid);

      return `
        <article class="chart-match-card" data-chart-uid="${safeUid}">
          <div class="cm-header">
            <div>
              <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">
                ${m.emoji} ${escapeHtml(m.leagueLabel)} ·
                ${isLive ? `<span class="live-badge">● EN VIVO ${escapeHtml(m.statusDetail || '')}</span>` : `📅 ${escapeHtml(formatLocalDateShort(m.dateISO))} CDMX`}
                ${prof.hasRealStats ? ` · <span style="color:#34d399">📡 Stats Reales ESPN</span>` : ''}
              </div>
              <div class="cm-matchup">
                <span class="cm-team">
                  ${m.home.logo ? `<img src="${escapeHtml(m.home.logo)}" alt="" loading="lazy" />` : ''}
                  <span>${escapeHtml(m.home.name)}</span>
                  <span class="rating-orb emerald" title="Calificación SportIQ (0-10)">${prof.homeRating.score}</span>
                </span>
                <span style="color:#64748b;font-weight:900">${hasScore ? `${escapeHtml(m.home.score)} - ${escapeHtml(m.away.score)}` : 'vs'}</span>
                <span class="cm-team">
                  <span class="rating-orb sky" title="Calificación SportIQ (0-10)">${prof.awayRating.score}</span>
                  <span>${escapeHtml(m.away.name)}</span>
                  ${m.away.logo ? `<img src="${escapeHtml(m.away.logo)}" alt="" loading="lazy" />` : ''}
                </span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="s-pill" style="margin:0;color:#34d399;border-color:rgba(16,185,129,0.4)">${
                isLive && m.analysis.liveIntel?.liveFavName
                  ? `🔴 En Vivo: ${escapeHtml(m.analysis.liveIntel.liveFavName)} (${getEffectiveProb(m)}%)`
                  : `🏆 ${escapeHtml(String(m.analysis.recAction || '').replace(/\s*\(\d+(?:\.\d+)?%\)\s*$/, ''))} (${getEffectiveProb(m)}%)`
              }</span>
              <span class="s-pill" style="margin:0;color:#c4b5fd">Contribución Neta: ${prof.homeRating.netContribution >= 0 ? '+' : ''}${prof.homeRating.netContribution} vs ${prof.awayRating.netContribution >= 0 ? '+' : ''}${prof.awayRating.netContribution}</span>
            </div>
          </div>

          <div class="charts-dual-grid">
            ${renderRadarChartSvg(prof.radarAxes, m.home.name, m.away.name, '#10b981', '#38bdf8')}
            ${renderComparisonBarsHtml(prof.bars, m.home.name, m.away.name, '#10b981', '#38bdf8')}
          </div>

          <div class="scoreai-action-row">
            <button type="button" class="sai-btn" data-chart-drawer="h2h" data-uid="${safeUid}">⚔️ Cara a Cara Jugadores</button>
            <button type="button" class="sai-btn" data-chart-drawer="heatmap" data-uid="${safeUid}">🔥 Mapa de Calor y Tiros</button>
            <button type="button" class="sai-btn" data-chart-drawer="breakdown" data-uid="${safeUid}">✨ Desglose Calificación</button>
            <button type="button" class="sai-btn" data-chart-drawer="deep" data-uid="${safeUid}">⚛️ Expediente Completo</button>
          </div>

          <div class="chart-drawer hidden" id="drawer_${safeUid.replace(/[^a-zA-Z0-9_-]/g, '_')}"></div>
        </article>`;
    })
    .join('');

  const loadMoreHtml =
    pool.length > slice.length
      ? `<div style="text-align:center;margin-top:8px"><button class="btn btn-violet" id="btnLoadMoreCharts" type="button">📊 Mostrar más partidos (${slice.length} de ${pool.length})</button></div>`
      : '';

  el.chartsList.innerHTML = cardsHtml + loadMoreHtml;

  document.getElementById('btnLoadMoreCharts')?.addEventListener('click', () => {
    state.chartsLimit += 24;
    renderChartsView();
  });

  el.chartsList.querySelectorAll('[data-chart-drawer]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.chartDrawer;
      const uid = btn.dataset.uid;
      const m = state.matches.find((x) => x.uid === uid);
      if (!m) return;
      if (mode === 'deep') {
        openDeepModal(m);
        return;
      }

      const drawerId = `drawer_${uid.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const drawer = document.getElementById(drawerId);
      const card = btn.closest('.chart-match-card');
      if (!drawer) return;

      const wasSame = !drawer.classList.contains('hidden') && drawer.dataset.activeMode === mode;
      card?.querySelectorAll('.sai-btn').forEach((b) => b.classList.remove('active'));
      if (wasSame) {
        drawer.classList.add('hidden');
        drawer.dataset.activeMode = '';
        return;
      }

      btn.classList.add('active');
      drawer.classList.remove('hidden');
      drawer.dataset.activeMode = mode;

      const prof = computeMatchVisualProfile(m);

      if (mode === 'breakdown') {
        drawer.innerHTML = `
          <div class="breakdown-dual-grid">
            <div class="bd-card">
              <div class="bd-title">🏠 ${escapeHtml(m.home.name)} · Calificación <strong>${prof.homeRating.score}/10</strong> · Contribución Neta: <strong style="color:${prof.homeRating.netContribution >= 0 ? '#34d399' : '#f87171'}">${prof.homeRating.netContribution >= 0 ? '+' : ''}${prof.homeRating.netContribution}</strong></div>
              <div class="bd-chips">${prof.homeRating.breakdown.map((b) => `<span>${escapeHtml(b.label)}: <strong style="color:${b.tone === 'pos' ? '#34d399' : b.tone === 'neg' ? '#f87171' : '#e2e8f0'}">${escapeHtml(b.val)}</strong></span>`).join('')}</div>
            </div>
            <div class="bd-card">
              <div class="bd-title">✈️ ${escapeHtml(m.away.name)} · Calificación <strong>${prof.awayRating.score}/10</strong> · Contribución Neta: <strong style="color:${prof.awayRating.netContribution >= 0 ? '#38bdf8' : '#f87171'}">${prof.awayRating.netContribution >= 0 ? '+' : ''}${prof.awayRating.netContribution}</strong></div>
              <div class="bd-chips">${prof.awayRating.breakdown.map((b) => `<span>${escapeHtml(b.label)}: <strong style="color:${b.tone === 'pos' ? '#38bdf8' : b.tone === 'neg' ? '#f87171' : '#e2e8f0'}">${escapeHtml(b.val)}</strong></span>`).join('')}</div>
            </div>
          </div>`;
        return;
      }

      if (mode === 'heatmap') {
        const baseHeatHtml = renderZoneHeatMapSvg(m, prof);
        drawer.innerHTML = `${baseHeatHtml}<div style="font-size:11.5px;color:#94a3b8;margin-top:8px">⏳ Consultando coordenadas reales tiro por tiro (x,y)...</div>`;
        let deep = state.chartsCache.get(uid);
        if (!deep) {
          deep = await runFullMatchInvestigation(m);
          state.chartsCache.set(uid, deep);
        }
        const sp = deep?.spatial || deep?.spatialAnalysis;
        const shotBlock = sp?.available
          ? `<div style="margin-top:10px">
               <div class="hz-title">🎯 Mapa Real de Tiros y Coordenadas (x,y) · ${escapeHtml(sp.sourceLabel)}</div>
               <div class="spatial-wrap">
                 <div>${sp.svg}</div>
                 <div style="font-size:12px;color:#cbd5e1">
                   <p style="margin-bottom:6px">${escapeHtml(sp.summaryText)}</p>
                   <div class="bd-chips">
                     <span>🏠 ${escapeHtml(sp.colHomeLabel || m.home.name)}: <strong>${sp.homeShotCount} tiros</strong> (${sp.homeXgLabel})</span>
                     <span>✈️ ${escapeHtml(sp.colAwayLabel || m.away.name)}: <strong>${sp.awayShotCount} tiros</strong> (${sp.awayXgLabel})</span>
                   </div>
                 </div>
               </div>
             </div>`
          : `<div style="font-size:11.5px;color:#94a3b8;margin-top:8px">ℹ️ Mapa de calor territorial activo arriba; las coordenadas exactas tiro por tiro (x,y) aparecen en vivo o tras el último juego oficial de NBA / NHL / Fútbol.</div>`;
        drawer.innerHTML = baseHeatHtml + shotBlock;
        return;
      }

      drawer.innerHTML = `<div style="font-size:12px;color:#94a3b8;padding:10px">⏳ Descargando expedientes reales de jugadores desde ESPN...</div>`;
      let deep = state.chartsCache.get(uid);
      if (!deep) {
        deep = await runFullMatchInvestigation(m);
        state.chartsCache.set(uid, deep);
      }

      if (mode === 'h2h') {
        const rawPlayers = deep.playerProps?.players || [];
        const traits = rawPlayers.map((pl) => buildPlayerTraitCard(pl, m.sport));
        if (traits.length < 2) {
          drawer.innerHTML = `<div style="font-size:12px;color:#94a3b8;padding:8px">No hay gamelogs individuales de últimos 10 partidos publicados por ESPN para este partido menor; el Radar y Barras de Equipo arriba ya muestran el cara a cara completo.</div>`;
          return;
        }
        const homePlayers = traits.filter((t) => t.teamSide === 'home');
        const awayPlayers = traits.filter((t) => t.teamSide === 'away');
        let selA = homePlayers[0] || traits[0];
        let selB = awayPlayers[0] || traits[1];

        const drawH2H = () => {
          drawer.innerHTML = `
            <div class="h2h-selectors">
              <span>Comparar Jugadores (Rasgos reales L10):</span>
              <select class="select-input" data-h2h-a style="max-width:210px">
                ${traits.map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === selA.id ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.teamName)} · ${t.rating})</option>`).join('')}
              </select>
              <strong>vs</strong>
              <select class="select-input" data-h2h-b style="max-width:210px">
                ${traits.map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === selB.id ? 'selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.teamName)} · ${t.rating})</option>`).join('')}
              </select>
            </div>
            ${renderPlayerH2HBlock(selA, selB)}
          `;
          drawer.querySelector('[data-h2h-a]')?.addEventListener('change', (e) => {
            selA = traits.find((x) => x.id === e.target.value) || selA;
            drawH2H();
          });
          drawer.querySelector('[data-h2h-b]')?.addEventListener('change', (e) => {
            selB = traits.find((x) => x.id === e.target.value) || selB;
            drawH2H();
          });
        };
        drawH2H();
      }
    });
  });
}

// =========================================================================
// V9 APEX: PERSONAL BANKROLL & ROI VIEW, TENNIS MARKOV LAB, PINNACLE & ALERTS
// =========================================================================
function syncAlertsButtonUI() {
  const btn = document.getElementById('btnToggleAlerts');
  if (!btn) return;
  btn.textContent = alerts.enabled ? '🔔 Alertas ON' : '🔕 Alertas';
  btn.classList.toggle('btn-alerts-on', alerts.enabled);
}

function renderBankrollView() {
  const initInp = document.getElementById('bankrollInitialInput');
  const bkCur = document.getElementById('bkCurrent');
  const bkNet = document.getElementById('bkNet');
  const bkRoi = document.getElementById('bkRoi');
  const bkWin = document.getElementById('bkWinRate');
  const bkPend = document.getElementById('bkPending');
  const curveWrap = document.getElementById('bankrollCurveWrap');
  const bySportWrap = document.getElementById('bankrollBySportWrap');
  const betsList = document.getElementById('bankrollBetsList');
  if (!bkCur) return;

  const s = bankroll.getSummary();
  if (initInp && document.activeElement !== initInp) initInp.value = s.initialBankroll;
  bkCur.textContent = `$${s.currentBankroll.toFixed(2)}`;
  bkCur.style.color = s.currentBankroll >= s.initialBankroll ? '#34d399' : '#f87171';
  bkNet.textContent = `${s.netProfit >= 0 ? '+' : '-'}$${Math.abs(s.netProfit).toFixed(2)}`;
  bkNet.style.color = s.netProfit >= 0 ? '#34d399' : '#f87171';
  bkRoi.textContent = `${s.roiPct >= 0 ? '+' : ''}${s.roiPct}%`;
  bkRoi.style.color = s.roiPct >= 0 ? '#34d399' : '#f87171';
  bkWin.textContent = `${s.winRatePct}% (${s.wonCount}G-${s.lostCount}P)`;
  bkPend.textContent = `$${s.pendingExposure.toFixed(2)} (${s.pendingCount})`;

  if (curveWrap) curveWrap.innerHTML = bankroll.buildEquityCurveSvg();
  if (bySportWrap) {
    bySportWrap.innerHTML = s.bySport.length
      ? s.bySport
          .map(
            (sp) =>
              `<span class="s-pill" style="color:${sp.net >= 0 ? '#34d399' : '#f87171'}">${escapeHtml(sp.sport.toUpperCase())}: ${sp.net >= 0 ? '+' : '-'}$${Math.abs(sp.net).toFixed(2)} (${sp.roiPct >= 0 ? '+' : ''}${sp.roiPct}% ROI)</span>`
          )
          .join('')
      : `<span class="s-pill">Liquida tus tickets para ver qué deporte te deja más ganancia real</span>`;
  }

  if (betsList) {
    if (!bankroll.bets.length) {
      betsList.innerHTML = `<div style="font-size:12px;color:#64748b;padding:8px">Aún no has guardado tickets en tu banca. Usa el botón <strong>💰 Guardar Ticket en Mi Banca</strong> en el simulador o en el Escáner de Tickets.</div>`;
    } else {
      betsList.innerHTML = bankroll.bets
        .slice(0, 35)
        .map((b) => {
          const stLabel = b.status === 'won' ? '✅ Ganado' : b.status === 'lost' ? '❌ Perdido' : b.status === 'push' ? '➖ Push' : '⏳ En juego';
          const profStr =
            b.status === 'won'
              ? `+$${(b.stake * (b.odds - 1)).toFixed(2)}`
              : b.status === 'lost'
              ? `-$${b.stake.toFixed(2)}`
              : `Pot. $${b.potentialPayout.toFixed(2)}`;
          return `
            <div class="bet-row st-${b.status}">
              <div>
                <strong>${escapeHtml(b.title)}</strong>
                <div style="font-size:11px;color:#94a3b8">${escapeHtml(b.sport.toUpperCase())} · $${b.stake.toFixed(2)} @ <strong>${b.odds.toFixed(2)}x</strong> · ${profStr} · ${stLabel}</div>
              </div>
              <div class="bet-actions">
                <button class="btn btn-ghost btn-sm" data-bk-st="won" data-bk-id="${b.id}" title="Marcar Ganado">✅</button>
                <button class="btn btn-ghost btn-sm" data-bk-st="lost" data-bk-id="${b.id}" title="Marcar Perdido">❌</button>
                <button class="btn btn-ghost btn-sm" data-bk-st="push" data-bk-id="${b.id}" title="Anulado / Push">➖</button>
                <button class="btn btn-ghost btn-sm" data-bk-del="${b.id}" title="Eliminar">🗑️</button>
              </div>
            </div>`;
        })
        .join('');

      betsList.querySelectorAll('[data-bk-st]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await bankroll.setBetStatus(btn.dataset.bkId, btn.dataset.bkSt);
          renderBankrollView();
          showToast('💰 Estado de ticket actualizado en tu Banca ROI');
        });
      });
      betsList.querySelectorAll('[data-bk-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await bankroll.removeBet(btn.dataset.bkDel);
          renderBankrollView();
        });
      });
    }
  }
}

function updateTennisMarkovLab() {
  const out = document.getElementById('tennisLabResult');
  if (!out) return;
  const res = computeTennisSurfaceMarkovLab({
    playerA: document.getElementById('tlPlayerA')?.value,
    playerB: document.getElementById('tlPlayerB')?.value,
    tour: document.getElementById('tlTour')?.value,
    surface: document.getElementById('tlSurface')?.value,
    oddsA: document.getElementById('tlOddsA')?.value,
    oddsB: document.getElementById('tlOddsB')?.value,
    rankA: document.getElementById('tlRankA')?.value,
    rankB: document.getElementById('tlRankB')?.value,
    altitudeM: document.getElementById('tlAlt')?.value,
    windKmh: document.getElementById('tlWind')?.value,
  });

  out.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
      <strong>🎾 ${escapeHtml(res.playerA)} (${res.matchWinAPct}%) vs ${escapeHtml(res.playerB)} (${res.matchWinBPct}%)</strong>
      <span class="s-pill">${escapeHtml(res.tour)} · ${escapeHtml(res.sourceMethod)}</span>
    </div>
    <div class="summary-pills" style="margin-bottom:8px">
      <span class="s-pill">🎯 Hold% Est: ${res.holdAPct}% vs ${res.holdBPct}%</span>
      <span class="s-pill" style="color:#34d399">⚡ 2-0 Favorito (${escapeHtml(res.favName)}): ${res.fav20Pct}%</span>
      <span class="s-pill">⚖️ 3er Set: ${res.threeSetsPct}%</span>
      <span class="s-pill" style="color:#fbbf24">🔥 Tie-Break en partido: ${res.tieBreakMatchPct}%</span>
      <span class="s-pill" style="color:#7dd3fc">📊 Juegos Esp.: ~${res.expectedGames}</span>
      <span class="s-pill" style="color:#c084fc">💡 Mejor Línea: ${escapeHtml(res.bestGameLine.label)} (${res.bestGameLine.pct}%)</span>
    </div>
    <div style="overflow-x:auto">
      <table class="markets-table">
        <thead>
          <tr><th>Línea de Juegos</th>${res.gameLines.map((g) => `<th>${g.line}</th>`).join('')}</tr>
        </thead>
        <tbody>
          <tr><td><strong>Más de (↑ Over)</strong></td>${res.gameLines.map((g) => `<td style="color:${g.overPct >= 66 ? '#34d399' : '#cbd5e1'};font-weight:${g.overPct >= 66 ? 800 : 500}">${g.overPct}%</td>`).join('')}</tr>
          <tr><td><strong>Menos de (↓ Under)</strong></td>${res.gameLines.map((g) => `<td style="color:${g.underPct >= 66 ? '#38bdf8' : '#cbd5e1'};font-weight:${g.underPct >= 66 ? 800 : 500}">${g.underPct}%</td>`).join('')}</tr>
        </tbody>
      </table>
    </div>
  `;
}

async function runLineupMonitor(isManual = false) {
  if (!state.matches.length || runLineupMonitor._busy) return;
  runLineupMonitor._busy = true;
  const btn = document.getElementById('btnCheckLineupsNow');
  if (btn) btn.textContent = '⏳ XI...';
  try {
    const res = await runFiveMinuteLineupSweep(state.matches, (msg) => {
      if (isManual) el.scanMessage.textContent = msg;
    });
    if (res.checked > 0) {
      if (state.view === 'live' || state.view === 'matches') renderMatches();
      if (res.alerts.length) {
        if (alerts.enabled) alerts.playChime();
        showToast(res.alerts[0].title);
      } else if (isManual) {
        showToast(`📋 Alineaciones revisadas en ${res.checked} juegos próximos (${res.confirmed} XI oficiales confirmados)`);
      }
    } else if (isManual) {
      showToast('📋 No hay partidos por iniciar en los próximos 90 min (el monitor sigue activo cada 5 min)');
    }
  } finally {
    runLineupMonitor._busy = false;
    if (btn) btn.textContent = '📋 XI 5m';
  }
}

async function handleSyncPinnacle() {
  const inp = document.getElementById('oddsApiKeyInput');
  const box = document.getElementById('pinnacleStatusBox');
  if (!inp || !box) return;
  const key = inp.value.trim();
  if (!key) {
    showToast('⚠️ Pega tu API Key gratuita de the-odds-api.com primero.');
    return;
  }
  box.classList.remove('hidden');
  box.textContent = '⏳ Consultando cuotas en vivo de Pinnacle, Bet365 y DraftKings...';
  const res = await syncPinnacleMultiBookConsensus(state.matches, key);
  box.textContent = res.message;
  if (res.ok) {
    renderMatches();
    showToast(`💹 Consenso Pinnacle sincronizado en ${res.matchedCount} partido(s)`);
  } else {
    showToast(`⚠️ ${res.message}`);
  }
}

// =========================================================================
// V17 REAL MONEY FLOW & WHALE BIG-GAIN BETTORS VIEW
// =========================================================================
async function loadAndRenderMoneyFlow(forceRefresh = false) {
  if (!el.moneyContent || state.moneyLoading) return;
  state.moneyLoading = true;
  el.moneyContent.innerHTML = `<div class="empty-state"><div class="spinner large"></div><p>Consultando volumen real en dólares (USD) y carteras de ballenas con ganancias fuertes...</p></div>`;
  try {
    state.moneyData = await loadRealMoneyFlowBoard(state.matches, {
      minStrongGainUsd: state.moneyMinGain,
      forceRefresh,
    });
    renderMoneyView();
  } catch (err) {
    el.moneyContent.innerHTML = `<div class="empty-state"><div style="font-size:30px">⚠️</div><p><strong>No se pudo consultar el libro público de volumen ahora (${escapeHtml(err.message)}).</strong></p><p style="font-size:12px;color:#94a3b8">En tu servidor local (<code>127.0.0.1:3456</code>) entra directo vía proxy sin bloqueos CORS. En Netlify estático algunos navegadores bloquean Gamma API.</p></div>`;
  } finally {
    state.moneyLoading = false;
  }
}

function renderMoneyView() {
  if (!el.moneyContent || !state.moneyData) return;
  const d = state.moneyData;
  const q = normalizeSearchText(state.moneyQuery);
  const filtered = d.items.filter((it) => {
    if (state.moneySport !== 'all' && it.sport !== state.moneySport) return false;
    if (q && !normalizeSearchText(`${it.title} ${it.question} ${it.sportLabel}`).includes(q)) return false;
    return true;
  });

  const whaleRows = filtered.filter((x) => x.whales);
  const minG = state.moneyMinGain;

  const whaleTableHtml = whaleRows.length
    ? `<div class="mt-table-scroll">
        <table class="mt-table money-whale-table">
          <thead>
            <tr>
              <th>Partido / Mercado</th>
              <th>Dinero Total (USD)</th>
              <th>Grandes Sumas (Ballenas)</th>
              <th>Usuarios c/ Ganancia Fuerte (≥${formatUsdCompact(minG)})</th>
              <th>Mayor Jugada Fuerte Real</th>
              <th>Señal vs SportIQ IA</th>
            </tr>
          </thead>
          <tbody>
            ${whaleRows
              .map((it) => {
                const w = it.whales;
                const tw = w.topWhale;
                const alignHtml = it.aiAlignment
                  ? `<span class="${it.aiAlignment.agrees ? 'ai-align-ok' : 'ai-align-clash'}">${escapeHtml(it.aiAlignment.label)}</span>`
                  : `<span style="font-size:11px;color:#64748b">Fuera de ventana ESPN</span>`;
                return `
                  <tr>
                    <td>
                      <div class="mt-market-name">${it.emoji} ${escapeHtml(it.title)}</div>
                      <div style="font-size:11px;color:#94a3b8">${escapeHtml(it.sportLabel)} · ${escapeHtml(w.out0)} (${it.p0Pct}%) vs ${escapeHtml(w.out1)} (${it.p1Pct}%)</div>
                    </td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:900;color:#34d399">
                      ${formatUsdCompact(it.volumeUsd)}
                      <div style="font-size:10.5px;color:#94a3b8">24h: ${formatUsdCompact(it.volume24hUsd)}</div>
                    </td>
                    <td>
                      <div style="font-size:11.5px;font-weight:800;color:#fff">🦈 ${escapeHtml(w.whaleFavSide)} (${w.whaleFavPct}%)</div>
                      <div style="font-size:10.5px;color:#cbd5e1;font-family:'JetBrains Mono',monospace">${formatUsdCompact(w.side0WhaleUsd)} vs ${formatUsdCompact(w.side1WhaleUsd)}</div>
                      <div class="whale-split-bar"><div class="whale-split-a" style="width:${w.side0SharePct}%"></div><div class="whale-split-b" style="width:${w.side1SharePct}%"></div></div>
                    </td>
                    <td>
                      <strong style="font-family:'JetBrains Mono',monospace;font-size:14px;color:#fbbf24">${w.strongGainUsersTotal} ${w.strongGainUsersTotal === 1 ? 'usuario' : 'usuarios'}</strong>
                      <div style="font-size:10.5px;color:#94a3b8">${escapeHtml(w.out0)}: <strong>${w.side0StrongUsers}</strong> · ${escapeHtml(w.out1)}: <strong>${w.side1StrongUsers}</strong></div>
                      <div style="font-size:10px;color:#64748b">${w.recentUniqueTraders} cuentas activas recientes</div>
                    </td>
                    <td>
                      ${
                        tw
                          ? `<div style="font-size:11.5px;font-weight:800;color:#fff">${escapeHtml(tw.displayName)} → <span style="color:#6ee7b7">${escapeHtml(tw.outcomeName)}</span></div>
                             <div style="font-size:11px;font-family:'JetBrains Mono',monospace;color:#cbd5e1">Metió ~${formatUsdCompact(tw.stakeUsd)} · <strong style="color:#34d399">Ganancia est. +${formatUsdCompact(tw.potentialProfitUsd)}</strong></div>`
                          : '<span style="color:#64748b">—</span>'
                      }
                    </td>
                    <td>${alignHtml}</td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`
    : `<p style="font-size:12px;color:#94a3b8">Haz clic en <strong>🦈 Auditar Ballenas</strong> en cualquier partido de la tabla de abajo para inspeccionar sus grandes apostadores.</p>`;

  const allTableHtml = filtered.length
    ? `<div class="mt-table-scroll">
        <table class="mt-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Partido / Apuesta Más Jugada</th>
              <th>Total Dinero Apostado</th>
              <th>Dinero 24h</th>
              <th>Liquidez</th>
              <th>Favorito del Dinero</th>
              <th>Cruce SportIQ IA</th>
              <th style="text-align:right">Ballenas</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((it, idx) => {
                const alignHtml = it.aiAlignment
                  ? `<span class="${it.aiAlignment.agrees ? 'ai-align-ok' : 'ai-align-clash'}">${escapeHtml(it.aiAlignment.label)}</span>`
                  : `<span style="font-size:11px;color:#64748b">—</span>`;
                const subTxt = it.hotSubMarkets.length
                  ? `<div style="font-size:10.5px;color:#7dd3fc;margin-top:2px">Otros mercados fuertes: ${it.hotSubMarkets.map((sm) => `${escapeHtml(sm.question)} (${formatUsdCompact(sm.volumeUsd)})`).join(' · ')}</div>`
                  : '';
                return `
                  <tr>
                    <td style="font-family:'JetBrains Mono',monospace;color:#94a3b8">#${idx + 1}</td>
                    <td>
                      <div class="mt-market-name">${it.emoji} ${escapeHtml(it.title)}</div>
                      <div style="font-size:10.5px;color:#94a3b8">${escapeHtml(it.sportLabel)} · ${escapeHtml(it.outcomes[0])} (${it.p0Pct}%) vs ${escapeHtml(it.outcomes[1])} (${it.p1Pct}%)</div>
                      ${subTxt}
                    </td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:900;color:#34d399">${formatUsdCompact(it.volumeUsd)}</td>
                    <td style="font-family:'JetBrains Mono',monospace;color:#7dd3fc">${formatUsdCompact(it.volume24hUsd)}</td>
                    <td style="font-family:'JetBrains Mono',monospace;color:#cbd5e1">${formatUsdCompact(it.liquidityUsd)}</td>
                    <td><span class="rec-pill rec-pick">${escapeHtml(it.mktFav)} · ${it.mktFavPct}%</span></td>
                    <td>${alignHtml}</td>
                    <td style="text-align:right">
                      <button type="button" class="mt-add-btn ${it.whales ? 'added' : ''}" data-audit-whale="${escapeHtml(it.conditionId)}">
                        ${it.whales ? `🦈 ${it.whales.strongGainUsersTotal} ${it.whales.strongGainUsersTotal === 1 ? 'fuerte' : 'fuertes'}` : '🦈 Auditar'}
                      </button>
                    </td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`
    : `<div class="empty-state"><p>No hay mercados deportivos con ese filtro ahora mismo.</p></div>`;

  const contrarianClashes = buildContrarianClashes(state.matches, d);
  const contrarianHtml = contrarianClashes.length
    ? `<div class="money-section-card v37-contrarian-card">
         <h3>⚔️ Choques del Día: SportIQ IA vs Dinero Público (Motor Contrarian · Top ${contrarianClashes.length})</h3>
         <div class="v37-contrarian-grid">
           ${contrarianClashes
             .map(
               (c) => `
               <div class="v37-clash-item ${c.isFullOpposite ? 'opposite' : ''}">
                 <div class="v37-ci-top">
                   <strong>${c.emoji} ${escapeHtml(c.title)}</strong>
                   <span class="mt-prob-badge ${c.isFullOpposite ? 'p-low' : 'p-warn'}">Brecha ${c.gapPct}%</span>
                 </div>
                 <div class="v37-ci-row">💵 Público: <strong>${escapeHtml(c.publicPick)}</strong></div>
                 <div class="v37-ci-row">🧠 Modelo: <strong style="color:#34d399">${escapeHtml(c.iaPick)}</strong></div>
                 <div style="display:flex;justify-content:space-between;align-items:center;margin-top:5px">
                   <small style="color:#94a3b8">${escapeHtml(c.league)} · ${escapeHtml(c.source)}</small>
                   <button type="button" class="mt-add-btn" data-open-clash="${escapeHtml(c.uid)}">🔍 Auditar</button>
                 </div>
               </div>`
             )
             .join('')}
         </div>
       </div>`
    : '';

  el.moneyContent.innerHTML = `
    <div class="money-kpi-grid">
      <div class="money-kpi"><span>Total Dinero Apostado (Top ${d.items.length})</span><strong style="color:#34d399">${formatUsdCompact(d.totalVolumeAllUsd)}</strong><small>USD reales en mercado abierto</small></div>
      <div class="money-kpi"><span>Dinero Movido Últimas 24h</span><strong style="color:#7dd3fc">${formatUsdCompact(d.totalVol24hAllUsd)}</strong><small>Flujo activo reciente</small></div>
      <div class="money-kpi"><span>Usuarios c/ Ganancia Fuerte (Top ${whaleRows.length})</span><strong style="color:#fbbf24">${whaleRows.reduce((s, r) => s + (r.whales?.strongGainUsersTotal || 0), 0)}</strong><small>Solo posiciones ≥ ${formatUsdCompact(minG)} ganancia</small></div>
      <div class="money-kpi"><span>Choques IA vs Público</span><strong style="color:#c4b5fd">${contrarianClashes.length}</strong><small>Brecha ≥ 11% contra el mercado</small></div>
    </div>

    ${contrarianHtml}

    <div class="money-section-card">
      <h3>🦈 1. Grandes Sumas de Dinero &amp; Usuarios con Ganancias Fuertes (≥ ${formatUsdCompact(minG)} USD)</h3>
      ${whaleTableHtml}
    </div>

    <div class="money-section-card">
      <h3>💵 2. Ranking de Apuestas con Más Dinero Real Apostado (${filtered.length} ${filtered.length === 1 ? 'evento deportivo activo' : 'eventos deportivos activos'})</h3>
      ${allTableHtml}
    </div>
  `;

  el.moneyContent.querySelectorAll('[data-open-clash]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mObj = state.matches.find((x) => x.uid === btn.dataset.openClash);
      if (mObj) openDeepModal(mObj);
    });
  });

  el.moneyContent.querySelectorAll('[data-audit-whale]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cid = btn.dataset.auditWhale;
      const item = state.moneyData?.items.find((x) => x.conditionId === cid);
      if (!item) return;
      btn.textContent = '⏳...';
      try {
        item.whales = await fetchWhalesForMarket(item.conditionId, item.outcomes, item.prices, state.moneyMinGain);
        renderMoneyView();
        showToast(`🦈 Ballenas cargadas para ${item.title}: ${item.whales?.strongGainUsersTotal || 0} usuarios con ganancia fuerte`);
      } catch {
        btn.textContent = '⚠️ Error';
      }
    });
  });
}

// =========================================================================
// EVENT BINDINGS
// =========================================================================
function bindEvents() {
  // Isolated 6-Tab View Switcher
  el.btnViewLive.addEventListener('click', () => setActiveView('live'));
  el.btnViewMatches.addEventListener('click', () => setActiveView('matches'));
  el.btnViewCharts?.addEventListener('click', () => setActiveView('charts'));
  el.btnViewScanner?.addEventListener('click', () => setActiveView('scanner'));
  el.btnViewHistory.addEventListener('click', () => setActiveView('history'));
  el.btnViewMoney?.addEventListener('click', () => setActiveView('money'));
  el.btnViewContact?.addEventListener('click', () => setActiveView('contact'));
  el.btnViewDraftea.addEventListener('click', () => setActiveView('draftea'));
  document.getElementById('btnBackToRadar').addEventListener('click', () => setActiveView('matches'));
  document.getElementById('btnBackFromMoney')?.addEventListener('click', () => setActiveView('matches'));
  document.getElementById('btnBackFromContact')?.addEventListener('click', () => setActiveView('matches'));
  document.getElementById('btnBackFromDraftea').addEventListener('click', () => setActiveView('matches'));

  // V24: Floating Contact Bubbles + Direct Messages View (sportiq247@gmail.com)
  document.getElementById('btnBubbleMessages')?.addEventListener('click', () => {
    setActiveView(state.view === 'contact' ? 'matches' : 'contact');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('btnCopyOwnerEmail')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('sportiq247@gmail.com');
      showToast('📋 Correo copiado: sportiq247@gmail.com');
    } catch {
      showToast('📧 Correo oficial: sportiq247@gmail.com');
    }
  });

  const contactForm = document.getElementById('contactMessageForm');
  contactForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameEl = document.getElementById('contactName');
    const emailEl = document.getElementById('contactEmail');
    const topicEl = document.getElementById('contactTopic');
    const msgEl = document.getElementById('contactMessage');
    const honeypotEl = document.getElementById('contactWebsite');
    const fbEl = document.getElementById('contactFormFeedback');
    const btnEl = document.getElementById('btnSubmitContact');

    const name = (nameEl?.value || '').trim();
    const email = (emailEl?.value || '').trim();
    const topic = (topicEl?.value || 'Mensaje SportIQ').trim();
    const message = (msgEl?.value || '').trim();
    const website = (honeypotEl?.value || '').trim();

    const setFb = (ok, html) => {
      if (!fbEl) return;
      fbEl.classList.remove('hidden', 'ok', 'err');
      fbEl.classList.add(ok ? 'ok' : 'err');
      fbEl.innerHTML = html;
    };

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setFb(false, '⚠️ Por favor escribe un correo electrónico válido para poder responderte.');
      emailEl?.focus();
      return;
    }
    if (message.length < 5) {
      setFb(false, '⚠️ Escribe un mensaje más detallado (mínimo 5 caracteres).');
      msgEl?.focus();
      return;
    }

    const prevText = btnEl?.textContent || '📨 Enviar Mensaje Ahora';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '⏳ Enviando mensaje...';
    }

    try {
      let delivered = false;
      let needsActivation = false;
      let serverMsg = '';

      // Primary: Server-side Vercel /api/contact (26s timeout — zero Edge Tracking Prevention & zero CORS preflight!)
      if (location.protocol === 'https:' && location.hostname !== '127.0.0.1' && location.hostname !== 'localhost' && !location.hostname.endsWith('netlify.app')) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 26000);
          const resp = await fetch('/api/contact', {
            method: 'POST',
            signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, topic, message, website }),
          });
          clearTimeout(timer);
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data?.ok) {
            delivered = true;
            needsActivation = Boolean(data.needsActivation);
            serverMsg = data.message || '';
          } else if (resp.status === 400 && data?.error) {
            setFb(false, `⚠️ ${escapeHtml(data.error)}`);
            return;
          }
        } catch {
          // Fallback to native hidden-iframe HTML <form POST> below (100% immune to CORS & Edge Tracking Prevention!)
        }
      }

      // Secondary: Native HTML <form method="POST"> into a hidden <iframe> straight to FormSubmit (no CORS preflight!)
      if (!delivered) {
        try {
          let iframe = document.getElementById('siqContactHiddenFrame');
          if (!iframe) {
            iframe = document.createElement('iframe');
            iframe.id = 'siqContactHiddenFrame';
            iframe.name = 'siqContactHiddenFrame';
            iframe.style.display = 'none';
            document.body.appendChild(iframe);
          }
          const hiddenForm = document.createElement('form');
          hiddenForm.method = 'POST';
          hiddenForm.action = 'https://formsubmit.co/sportiq247@gmail.com';
          hiddenForm.target = 'siqContactHiddenFrame';
          hiddenForm.style.display = 'none';
          const fields = {
            name: name || 'Usuario SportIQ',
            email,
            _replyto: email,
            _subject: `[SportIQ 24/7] ${topic} — de ${name || email}`,
            tema: topic,
            mensaje: message,
            _template: 'table',
            _captcha: 'false',
          };
          for (const [k, v] of Object.entries(fields)) {
            const inp = document.createElement('input');
            inp.type = 'hidden';
            inp.name = k;
            inp.value = String(v);
            hiddenForm.appendChild(inp);
          }
          document.body.appendChild(hiddenForm);
          hiddenForm.submit();
          await new Promise((r) => setTimeout(r, 1800));
          hiddenForm.remove();
          delivered = true;
          serverMsg = 'Tu mensaje fue enviado a la cola de sportiq247@gmail.com (suele llegar en 10–30 segundos).';
        } catch {
          // Handled cleanly below
        }
      }

      if (delivered) {
        const okCopy = needsActivation
          ? '✅ <strong>¡Activación enviada a sportiq247@gmail.com!</strong> Abre el correo de FormSubmit en tu bandeja y haz clic en <em>"Activate Form"</em> (una sola vez).'
          : `✅ <strong>¡Mensaje enviado con éxito!</strong> ${escapeHtml(serverMsg || 'Recibimos tu mensaje en sportiq247@gmail.com y te responderemos pronto a tu correo.')}`;
        setFb(true, okCopy);
        showToast('✅ ¡Mensaje enviado a sportiq247@gmail.com!');
        if (msgEl && !needsActivation) msgEl.value = '';
      } else {
        const subject = encodeURIComponent(`[SportIQ 24/7] ${topic}`);
        const body = encodeURIComponent(`De: ${name || 'Usuario'} (${email})\n\n${message}`);
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=sportiq247@gmail.com&su=${subject}&body=${body}`;
        setFb(
          false,
          `⚠️ No se pudo conectar automáticamente. Envíalo al instante en 1 clic: <a href="${gmailUrl}" target="_blank" rel="noopener noreferrer" style="color:#6ee7b7;font-weight:800;text-decoration:underline">📧 Abrir directo en Gmail</a> · <a href="mailto:sportiq247@gmail.com?subject=${subject}&body=${body}" style="color:#7dd3fc;font-weight:800;text-decoration:underline">✉️ Abrir app de correo</a>`
        );
      }
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = prevText;
      }
    }
  });

  // V17 Real Money Flow controls
  document.getElementById('btnRefreshMoneyFlow')?.addEventListener('click', () => loadAndRenderMoneyFlow(true));
  el.moneySportFilter?.addEventListener('change', (e) => {
    state.moneySport = e.target.value;
    renderMoneyView();
  });
  el.moneyMinGainSelect?.addEventListener('change', (e) => {
    state.moneyMinGain = Number(e.target.value) || 1000;
    loadAndRenderMoneyFlow(false);
  });
  el.moneySearchInput?.addEventListener('input', (e) => {
    state.moneyQuery = e.target.value;
    renderMoneyView();
  });
  document.getElementById('btnBackFromScanner')?.addEventListener('click', () => setActiveView('matches'));
  document.getElementById('btnBackFromCharts')?.addEventListener('click', () => setActiveView('matches'));

  // Gráficos Tab Controls
  document.querySelectorAll('#chartsSportFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chartsSportFilters .pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.chartsSport = btn.dataset.csport;
      state.chartsLimit = 24;
      renderChartsView();
    });
  });
  el.chartsStatusFilter?.addEventListener('change', (e) => {
    state.chartsStatus = e.target.value;
    state.chartsLimit = 24;
    renderChartsView();
  });
  el.chartsSearchInput?.addEventListener('input', (e) => {
    state.chartsQuery = e.target.value;
    state.chartsLimit = 24;
    renderChartsView();
  });

  // Multi-Photo Ticket Scanner Controls (Dropzone, + Add More, ➤ Send Arrow, Drag-Drop, Ctrl+V Paste, Quick-Add & Audit)
  el.ticketDropZone?.addEventListener('click', () => el.ticketFileInput?.click());
  el.btnAddMorePhotos?.addEventListener('click', () => el.ticketFileInput?.click());
  el.ticketFileInput?.addEventListener('change', (e) => {
    if (e.target.files?.length) addPhotosToQueue(e.target.files);
    e.target.value = '';
  });
  el.ticketDropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.ticketDropZone.classList.add('dragover');
  });
  el.ticketDropZone?.addEventListener('dragleave', () => el.ticketDropZone.classList.remove('dragover'));
  el.ticketDropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    el.ticketDropZone.classList.remove('dragover');
    if (e.dataTransfer?.files?.length) addPhotosToQueue(e.dataTransfer.files);
  });
  window.addEventListener('paste', (e) => {
    if (state.view !== 'scanner') return;
    const items = e.clipboardData?.items || [];
    const pastedFiles = [];
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length) {
      e.preventDefault();
      addPhotosToQueue(pastedFiles);
    }
  });
  el.btnSendPhotosOCR?.addEventListener('click', handleSendPhotosOCR);
  el.btnClearPhotoQueue?.addEventListener('click', () => {
    clearPhotoQueue();
    showToast('🗑️ Cola de fotos vaciada');
  });
  el.btnScannerQuickAdd?.addEventListener('click', handleScannerQuickAdd);
  el.btnAuditTicket?.addEventListener('click', runTextAuditNow);
  el.btnLoadSampleTicket?.addEventListener('click', loadLiveSampleTicket);
  el.scannerStakeInput?.addEventListener('input', () => {
    if (state.scannedRawLegs.length) renderScannerAuditResults();
  });
  el.btnClearScanner?.addEventListener('click', () => {
    clearPhotoQueue();
    state.scannedRawLegs = [];
    el.ticketTextInput.value = '';
    el.scannerResults.classList.add('hidden');
    el.scannerResults.innerHTML = '';
    showToast('🗑️ Escáner limpio');
  });

  // Real-time refresh rate selector (15s / 30s / 1m / 3m / 5m)
  el.refreshRateSelect.addEventListener('change', (e) => {
    const sec = Number(e.target.value) || 60;
    state.refreshIntervalSec = sec;
    state.countdown = sec;
    const lbl = sec < 60 ? `${sec} segundos` : `${Math.round(sec / 60)} minuto(s)`;
    showToast(`⏱️ Auto-escaneo en tiempo real ajustado a cada ${lbl}`);
  });

  // Draftea Booster +EV Calculator live inputs
  [el.calcProb, el.calcOdds, el.calcBoost, el.calcBankroll].forEach((inp) => {
    inp.addEventListener('input', updateDrafteaCalculator);
  });

  // Booster chips inside Parlay Sidebar
  document.querySelectorAll('#boosterChips .chip').forEach((c) => {
    c.addEventListener('click', () => {
      const bp = Number(c.dataset.boost) || 0;
      parlay.setBooster(bp);
      renderParlay();
      showToast(bp > 0 ? `⚡ Bono de cuota +${bp}% aplicado al ticket` : 'Bono desactivado (0%)');
    });
  });

  // History Day-by-Day 7-Day Filter Controls
  document.querySelectorAll('#histDayFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.histDay = btn.dataset.hday;
      renderHistoryView();
    });
  });

  // History view controls
  document.querySelectorAll('#histScopeFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#histScopeFilters .pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.histScope = btn.dataset.hscope;
      renderHistoryView();
    });
  });

  document.querySelectorAll('#histStatusFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#histStatusFilters .pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.histStatus = btn.dataset.hstatus;
      renderHistoryView();
    });
  });

  el.histSportFilter.addEventListener('change', (e) => {
    state.histSport = e.target.value;
    renderHistoryView();
  });

  el.histMarketFilter?.addEventListener('change', (e) => {
    state.histMarket = e.target.value;
    renderHistoryView();
  });

  el.btnResetHistSport?.addEventListener('click', () => {
    state.histSport = 'all';
    if (el.histSportFilter) el.histSportFilter.value = 'all';
    renderHistoryView();
  });

  el.btnResetHistMarket?.addEventListener('click', () => {
    state.histMarket = 'all';
    if (el.histMarketFilter) el.histMarketFilter.value = 'all';
    renderHistoryView();
  });

  // 3-Way View Toggle: ✨ Compacto (Draftea Default) vs 📋 Tablas vs 🃏 Detallado
  el.viewModeToggle?.querySelectorAll('.vmt-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.vmode === state.viewMode);
    btn.addEventListener('click', () => {
      const mode = ['compact', 'table', 'cards'].includes(btn.dataset.vmode) ? btn.dataset.vmode : 'compact';
      state.viewMode = mode;
      try {
        localStorage.setItem('sportiq247_view_mode_v2', mode);
      } catch {
        // Ignore storage error
      }
      el.viewModeToggle.querySelectorAll('.vmt-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.vmode === mode);
      });
      renderMatches();
      const toastLabel = mode === 'compact' ? '✨ Vista Compacta activada' : mode === 'table' ? '📋 Vista Tablas por Partido activada' : '🃏 Vista Detallada activada';
      showToast(toastLabel);
    });
  });

  el.histSearchInput.addEventListener('input', (e) => {
    state.histQuery = e.target.value;
    renderHistoryView();
  });

  document.getElementById('btnStudyGames')?.addEventListener('click', async () => {
    showToast('🧪 Estudiando partidos terminados y sellando props de jugador...');
    resetStudyFlags(history);
    await runLearningCycle(true);
  });

  document.getElementById('btnVerifyHistoryNow').addEventListener('click', async () => {
    if (state.verifyingHistory) return;
    state.verifyingHistory = true;
    showToast('🔄 Consultando marcadores y boxscores oficiales en vivo...');
    try {
      const updated = await history.verifyFinishedEntries(state.matches, (msg) => {
        el.scanMessage.textContent = msg;
      });
      await history.verifyAuditIntegrity();
      renderHistoryView();
      showToast(
        updated > 0
          ? `✅ ¡${updated} partido(s) verificados con resultados reales!`
          : '✅ Historial e integridad SHA-256 al día.'
      );
    } finally {
      state.verifyingHistory = false;
    }
  });

  // Export Audit JSON & CSV (1-click tamper-proof receipt download)
  const triggerDownload = (filename, content, mime) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  document.getElementById('btnExportJSON')?.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`sportiq_auditoria_sha256_${stamp}.json`, history.buildExportJSON(), 'application/json;charset=utf-8');
    showToast('📥 Auditoría JSON con sellos SHA-256 descargada');
  });

  document.getElementById('btnExportCSV')?.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`sportiq_auditoria_${stamp}.csv`, '\uFEFF' + history.buildExportCSV(), 'text/csv;charset=utf-8');
    showToast('📥 Tabla CSV de auditoría descargada (abrible en Excel)');
  });

  // =========================================================================
  // V12 CELULAR ↔ COMPU FULL SYNC / BACKUP (HISTORY + BANKROLL + STEAM + TICKET)
  // =========================================================================
  const buildFullSyncPayload = () => {
    let lineSnaps = {};
    try {
      lineSnaps = JSON.parse(localStorage.getItem('sportiq247_line_snaps_v1') || '{}');
    } catch {
      lineSnaps = {};
    }
    return {
      format: 'sportiq-sync-v12',
      exportedAt: new Date().toISOString(),
      historyEntries: history.entries.map(({ _integrity, _preKickoffOk, ...rest }) => rest),
      bankroll: bankroll.exportData(),
      lineSnaps,
      parlay: { legs: parlay.legs, stake: parlay.stake, boostPct: parlay.boostPct },
      dossier: dossier.exportData(),
    };
  };

  const applyFullSyncPayload = async (payload) => {
    if (!payload || typeof payload !== 'object') {
      showToast('⚠️ Archivo o código de respaldo inválido');
      return;
    }
    const entries = Array.isArray(payload.historyEntries)
      ? payload.historyEntries
      : Array.isArray(payload.entries)
      ? payload.entries
      : [];
    const hRes = await history.mergeImportedEntries(entries);
    const bRes = payload.bankroll ? await bankroll.importMergeData(payload.bankroll) : { added: 0, updated: 0 };
    if (payload.dossier) dossier.adoptIfEmpty(payload.dossier);

    // Merge line movement snapshots cleanly
    if (payload.lineSnaps && typeof payload.lineSnaps === 'object') {
      try {
        const curSnaps = JSON.parse(localStorage.getItem('sportiq247_line_snaps_v1') || '{}');
        const mergedSnaps = { ...payload.lineSnaps, ...curSnaps };
        localStorage.setItem('sportiq247_line_snaps_v1', JSON.stringify(mergedSnaps));
      } catch {
        // Ignore storage error
      }
    }

    // Restore parlay only if current ticket is empty
    if (payload.parlay?.legs?.length && parlay.legs.length === 0) {
      parlay.legs = payload.parlay.legs.slice(0, DRAFTEA_LIMITS.maxLegs);
      if (payload.parlay.stake > 0) parlay.stake = payload.parlay.stake;
      if (Number.isFinite(payload.parlay.boostPct)) parlay.boostPct = payload.parlay.boostPct;
      parlay.save();
    }

    updateHistoryBadge();
    renderHistoryView();
    renderBankrollView();
    renderParlay();
    showToast(
      `🔄 ¡Sincronizado! Historial: +${hRes.added} nuevos / ${hRes.updated} cerrados · Banca: +${bRes.added} boletos (SHA-256 íntegro)`
    );
  };

  document.getElementById('btnDownloadFullBackup')?.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const json = JSON.stringify(buildFullSyncPayload(), null, 2);
    triggerDownload(`sportiq_respaldo_total_${stamp}.json`, json, 'application/json;charset=utf-8');
    showToast('📥 Respaldo total descargado — envíalo a tu cel o PC y cárgalo en 1 clic');
  });

  const inputUploadBackup = document.getElementById('inputUploadBackup');
  document.getElementById('btnUploadFullBackup')?.addEventListener('click', () => inputUploadBackup?.click());
  inputUploadBackup?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const text = await f.text();
      const parsed = JSON.parse(text);
      await applyFullSyncPayload(parsed);
    } catch {
      showToast('⚠️ No se pudo leer el archivo .json de respaldo');
    }
  });

  document.getElementById('btnCopySyncCode')?.addEventListener('click', async () => {
    try {
      const jsonStr = JSON.stringify(buildFullSyncPayload());
      const bytes = new TextEncoder().encode(jsonStr);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const code = `SPORTIQ_SYNC_V12:${btoa(bin)}`;
      await navigator.clipboard.writeText(code);
      showToast(`📋 Código Sync copiado (${(code.length / 1024).toFixed(1)} KB) — pégalo en tu celular o PC`);
    } catch {
      showToast('⚠️ No se pudo copiar el código; usa "Descargar Respaldo (.json)"');
    }
  });

  const syncPasteBox = document.getElementById('syncCodePasteBox');
  const syncTextarea = document.getElementById('syncCodeTextarea');
  document.getElementById('btnTogglePasteSync')?.addEventListener('click', () => {
    syncPasteBox?.classList.toggle('hidden');
    if (!syncPasteBox?.classList.contains('hidden')) syncTextarea?.focus();
  });
  document.getElementById('btnCancelSyncPaste')?.addEventListener('click', () => {
    syncPasteBox?.classList.add('hidden');
    if (syncTextarea) syncTextarea.value = '';
  });
  document.getElementById('btnApplySyncCode')?.addEventListener('click', async () => {
    const raw = (syncTextarea?.value || '').trim();
    if (!raw) {
      showToast('⚠️ Pega primero el código SPORTIQ_SYNC_V12:...');
      return;
    }
    try {
      let parsed;
      if (raw.startsWith('SPORTIQ_SYNC_V12:')) {
        const b64 = raw.slice('SPORTIQ_SYNC_V12:'.length).trim();
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        parsed = JSON.parse(new TextDecoder().decode(bytes));
      } else {
        parsed = JSON.parse(raw);
      }
      await applyFullSyncPayload(parsed);
      syncPasteBox?.classList.add('hidden');
      if (syncTextarea) syncTextarea.value = '';
    } catch {
      showToast('⚠️ Código Sync inválido o incompleto');
    }
  });

  // V20: Global Supabase Cloud Sync Controls (Phone ↔ PC 24/7 History!)
  const cloudBox = document.getElementById('cloudSyncConfigBox');
  const cloudUrlInp = document.getElementById('cloudSbUrl');
  const cloudKeyInp = document.getElementById('cloudSbKey');
  const cloudStatusTxt = document.getElementById('cloudSyncStatusTxt');
  const btnToggleCloud = document.getElementById('btnToggleCloudSync');
  const refreshCloudBtnLabel = () => {
    if (!btnToggleCloud) return;
    btnToggleCloud.textContent = isCloudSyncConfigured()
      ? '☁️ Nube Global Activa (Sincronizar)'
      : '☁️ Nube Global 24/7 (Supabase)';
  };
  refreshCloudBtnLabel();

  btnToggleCloud?.addEventListener('click', () => {
    if (!cloudBox) return;
    cloudBox.classList.toggle('hidden');
    const cfg = getCloudConfig();
    if (cloudUrlInp && cfg.url) cloudUrlInp.value = cfg.url;
    if (cloudKeyInp && cfg.anonKey) cloudKeyInp.value = cfg.anonKey;
  });
  document.getElementById('btnCancelCloudSync')?.addEventListener('click', () => cloudBox?.classList.add('hidden'));
  document.getElementById('btnSaveCloudSync')?.addEventListener('click', async () => {
    const u = (cloudUrlInp?.value || '').trim();
    const k = (cloudKeyInp?.value || '').trim();
    if (!u || !k) {
      saveCloudConfig('', '');
      refreshCloudBtnLabel();
      showToast('☁️ Nube Global desconectada (modo local activo)');
      return;
    }
    if (cloudStatusTxt) cloudStatusTxt.textContent = '🔄 Probando conexión con Supabase...';
    const check = await testSupabaseConnection(u, k);
    if (!check.ok) {
      if (cloudStatusTxt) cloudStatusTxt.textContent = `❌ Error: ${check.error}`;
      showToast(`❌ No se pudo conectar a Supabase: ${check.error}`);
      return;
    }
    saveCloudConfig(u, k);
    refreshCloudBtnLabel();
    const synced = await history.syncFromCloud();
    if (cloudStatusTxt) {
      cloudStatusTxt.textContent = `✅ Conectado globalmente · ${synced.cloudTotal || 0} pronósticos en la nube (+${synced.added || 0} nuevos fusionados)`;
    }
    updateHistoryBadge();
    renderHistoryView();
    showToast(`☁️ ¡Nube Global 24/7 conectada! (${synced.cloudTotal || 0} pronósticos sincronizados)`);
  });

  // V38: Global Market Explorer Bar (0–6 days + Safe Player UNDERS!)
  document.querySelectorAll('#globalMarketPills [data-gmarket]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.globalMarket = btn.dataset.gmarket || 'all';
      state.globalMarketDir = 'all';
      state.globalUnderStat = 'all';
      document.querySelectorAll('#globalMarketPills [data-gmarket]').forEach((b) => b.classList.toggle('active', b === btn));
      renderMatches();
    });
  });

  // V21: PRO Systems (Action Network) + Sliders (Rithmm) + 50-Book +EV / Arbitrage Scanner
  document.querySelectorAll('#proSystemsBar [data-prosys]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.proSystem = btn.dataset.prosys || 'all';
      document.querySelectorAll('#proSystemsBar [data-prosys]').forEach((b) => b.classList.toggle('active', b === btn));
      const meta = PRO_SYSTEMS.find((s) => s.id === state.proSystem);
      if (meta && state.proSystem !== 'all') showToast(`${meta.label} activado — ${meta.backtestBadge}`);
      renderMatches();
    });
  });

  const slidersPanel = document.getElementById('rithmmSlidersPanel');
  const slIds = [
    { key: 'market', inp: 'slMarket', lbl: 'slValMarket' },
    { key: 'form', inp: 'slForm', lbl: 'slValForm' },
    { key: 'scoring', inp: 'slScoring', lbl: 'slValScoring' },
    { key: 'context', inp: 'slContext', lbl: 'slValContext' },
    { key: 'tenthBrake', inp: 'slTenth', lbl: 'slValTenth' },
  ];
  let activeSliderSport = 'all';
  const syncSlidersUI = (vals) => {
    for (const s of slIds) {
      const iEl = document.getElementById(s.inp);
      const lEl = document.getElementById(s.lbl);
      if (iEl) iEl.value = vals[s.key];
      if (lEl) lEl.textContent = `${vals[s.key]}%`;
    }
  };
  syncSlidersUI(getUserModelSliders(activeSliderSport));

  document.querySelectorAll('#sliderSportTabs [data-slsport]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSliderSport = btn.dataset.slsport || 'all';
      document.querySelectorAll('#sliderSportTabs [data-slsport]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      syncSlidersUI(getUserModelSliders(activeSliderSport));
      showToast(`🎛️ Ajustando perfil independiente: ${btn.textContent.trim()}`);
    });
  });

  document.getElementById('btnToggleRithmmSliders')?.addEventListener('click', () => {
    slidersPanel?.classList.toggle('hidden');
  });
  for (const s of slIds) {
    document.getElementById(s.inp)?.addEventListener('input', () => {
      const next = {};
      for (const x of slIds) next[x.key] = Number(document.getElementById(x.inp)?.value ?? 100);
      const saved = saveUserModelSliders(next, activeSliderSport);
      syncSlidersUI(saved);
      state.slidersKey = `${activeSliderSport}:${JSON.stringify(saved)}`;
      renderMatches();
      if (!document.getElementById('mispricedEvPanel')?.classList.contains('hidden')) renderMispricedEvPanel();
    });
  }
  document.getElementById('btnResetSliders')?.addEventListener('click', () => {
    const def = resetUserModelSliders(activeSliderSport);
    syncSlidersUI(def);
    state.slidersKey = `${activeSliderSport}:${JSON.stringify(def)}`;
    renderMatches();
    showToast(`↺ Pesos (${activeSliderSport === 'all' ? 'Global' : activeSliderSport.toUpperCase()}) restaurados al 100%`);
  });

  // V23/V37: Multiple Saved Model Profiles + Live & 3-Year Historical Backtest (Rithmm style)
  const renderModelProfilesUI = () => {
    const wrap = document.getElementById('modelProfileChips');
    if (!wrap) return;
    const profiles = getSavedModelProfiles();
    wrap.innerHTML = profiles
      .map(
        (pr) => `
        <span class="mp-chip-wrap">
          <button type="button" class="pill" data-apply-profile="${escapeHtml(pr.id)}">${escapeHtml(pr.name)}</button>
          ${!pr.builtin ? `<button type="button" class="mp-del-btn" data-del-profile="${escapeHtml(pr.id)}" title="Borrar perfil">×</button>` : ''}
        </span>`
      )
      .join('');
    wrap.querySelectorAll('[data-apply-profile]').forEach((b) => {
      b.addEventListener('click', () => {
        const target = getSavedModelProfiles().find((x) => x.id === b.dataset.applyProfile);
        if (!target) return;
        const saved = saveUserModelSliders(target.sliders, activeSliderSport);
        syncSlidersUI(saved);
        state.slidersKey = `${activeSliderSport}:${JSON.stringify(saved)}`;
        renderMatches();
        showToast(`🎛️ Perfil "${target.name}" aplicado a ${activeSliderSport === 'all' ? 'Global' : activeSliderSport.toUpperCase()}`);
      });
    });
    wrap.querySelectorAll('[data-del-profile]').forEach((b) => {
      b.addEventListener('click', () => {
        deleteCustomModelProfile(b.dataset.delProfile);
        renderModelProfilesUI();
      });
    });
  };
  renderModelProfilesUI();

  document.getElementById('btnSaveModelProfile')?.addEventListener('click', () => {
    const inp = document.getElementById('modelProfileNameInp');
    const name = inp?.value.trim();
    if (!name) {
      showToast('⚠️ Escribe un nombre para tu perfil (ej. Mi NBA Pro)');
      return;
    }
    saveCustomModelProfile(name, getUserModelSliders(activeSliderSport));
    if (inp) inp.value = '';
    renderModelProfilesUI();
    showToast(`💾 Perfil "${name}" guardado`);
  });

  document.getElementById('btnBacktestProfile')?.addEventListener('click', async () => {
    const out = document.getElementById('profileBacktestOut');
    if (!out) return;
    const curSl = getUserModelSliders(activeSliderSport);
    const livePool =
      activeSliderSport === 'all'
        ? history.entries
        : history.entries.filter((e) => e.sport === activeSliderSport);
    const bt = backtestProfileOnHistory(curSl, livePool);
    out.classList.remove('hidden');
    out.innerHTML = `⏳ Corriendo backtest en vivo + archivo histórico 2024–2026 (${activeSliderSport === 'all' ? 'Todos' : activeSliderSport.toUpperCase()})...`;
    const bt3y = await backtestSlidersOn3YearSample(activeSliderSport, curSl);
    const spLbl = activeSliderSport === 'all' ? 'Todos los deportes' : activeSliderSport.toUpperCase();
    const liveLine =
      bt.ready && bt.n > 0
        ? `<div>📡 <strong>Historial en Vivo (${spLbl} · ${bt.n} PJ):</strong> Acierto <strong style="color:#34d399">${bt.winPct}%</strong> (${bt.hits}/${bt.n}) · ROI: <strong style="color:${bt.roiPct >= 0 ? '#34d399' : '#f87171'}">${bt.roiPct >= 0 ? '+' : ''}${bt.roiPct}%</strong> (${bt.netMxn >= 0 ? '+' : '-'}$${Math.abs(bt.netMxn)} MXN)</div>`
        : `<div>📡 <strong>Historial en Vivo (${spLbl}):</strong> aún sin suficientes partidos cerrados con corte ≥${bt.minProbCutoff || 64}%.</div>`;
    const vaultLine =
      bt3y.ready && bt3y.n > 0
        ? `<div style="margin-top:4px">📚 <strong>Backtest 3 Años 2024–2026 (${spLbl} · muestra ${bt3y.n} PJ de ${bt3y.vaultTotal.toLocaleString('es-MX')}):</strong> Acierto <strong style="color:#7dd3fc">${bt3y.winPct}%</strong> (${bt3y.hits}/${bt3y.n}) · ROI ($100/pick): <strong style="color:${bt3y.roiPct >= 0 ? '#34d399' : '#f87171'}">${bt3y.roiPct >= 0 ? '+' : ''}${bt3y.roiPct}%</strong> (${bt3y.netMxn >= 0 ? '+' : '-'}$${Math.abs(bt3y.netMxn).toLocaleString('es-MX')} MXN)</div>`
        : '';
    out.innerHTML = `${liveLine}${vaultLine}`;
  });

  // V23/V35: APEX HUB DRAWER (Top Props Cheat Sheet + Sport/Stat Filters + Quick Streaks + Alt-Lines Calculator)
  const apexPanel = document.getElementById('apexHubPanel');
  const apexBody = document.getElementById('apexHubBody');
  let apexTab = 'props';
  let propsWindow = 'L10';
  let propsWeakOnly = false;
  let propsSport = 'all';
  let propsCat = 'all';
  let apexPropsCache = [];

  const renderApexHub = async (forceProps = false) => {
    if (!apexBody) return;
    document.querySelectorAll('#apexHubTabs .pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.apextab === apexTab);
    });

    if (apexTab === 'props') {
      if (forceProps || !apexPropsCache.length) {
        apexBody.innerHTML = `<div style="font-size:12px;color:#7dd3fc;padding:10px 0">⏳ Escaneando los mejores Player Props del día en NBA, Fútbol, NFL y NCAAB...</div>`;
        apexPropsCache = await buildGlobalPropsCheatSheet(state.matches, {
          forceRefresh: forceProps,
          onProgress: (d, tot) => {
            if (apexTab === 'props' && apexBody) {
              apexBody.innerHTML = `<div style="font-size:12px;color:#7dd3fc;padding:10px 0">⏳ Analizando historiales de jugadores (${d}/${tot} partidos)...</div>`;
            }
          },
        });
      }
      const sportCounts = { all: apexPropsCache.length, nba: 0, soccer: 0, nfl: 0, ncaab: 0 };
      for (const r of apexPropsCache) {
        if (sportCounts[r.sport] !== undefined) sportCounts[r.sport]++;
      }
      const matchCatFilter = (r) => {
        if (propsCat === 'all') return true;
        const ck = String(r.catKey || '').toLowerCase();
        const sl = String(r.statLabel || '').toLowerCase();
        if (propsCat === 'pts_goals') return ck === 'pts' || ck === 'scorers' || ck === 'tds' || /puntos|gol|td/i.test(sl);
        if (propsCat === 'reb') return ck === 'reb' || /rebote/i.test(sl);
        if (propsCat === 'ast') return ck === 'ast' || /asist/i.test(sl);
        if (propsCat === '3pm') return ck === '3pm' || /triple|3pt/i.test(sl);
        if (propsCat === 'shots') return ck === 'shots' || ck === 'sot' || /tiro|arco/i.test(sl);
        if (propsCat === 'saves') return ck === 'saves' || /atajada/i.test(sl);
        return true;
      };
      const list = apexPropsCache.filter((r) => {
        if (propsSport !== 'all' && r.sport !== propsSport) return false;
        if (!matchCatFilter(r)) return false;
        if (propsWeakOnly && r.dvp?.tone !== 'good') return false;
        return true;
      });
      apexBody.innerHTML = `
        <div class="apex-subbar" style="flex-direction:column;align-items:stretch;gap:6px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              <button type="button" class="pill ${propsSport === 'all' ? 'active' : ''}" data-psport="all">🌐 Todos (${sportCounts.all})</button>
              ${sportCounts.nba ? `<button type="button" class="pill ${propsSport === 'nba' ? 'active' : ''}" data-psport="nba">🏀 NBA (${sportCounts.nba})</button>` : ''}
              ${sportCounts.soccer ? `<button type="button" class="pill ${propsSport === 'soccer' ? 'active' : ''}" data-psport="soccer">⚽ Fútbol (${sportCounts.soccer})</button>` : ''}
              ${sportCounts.nfl ? `<button type="button" class="pill ${propsSport === 'nfl' ? 'active' : ''}" data-psport="nfl">🏈 NFL (${sportCounts.nfl})</button>` : ''}
              ${sportCounts.ncaab ? `<button type="button" class="pill ${propsSport === 'ncaab' ? 'active' : ''}" data-psport="ncaab">🎓 NCAAB (${sportCounts.ncaab})</button>` : ''}
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="btnRefreshCheatSheet">🔄 Actualizar</button>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
            <button type="button" class="pill ${propsCat === 'all' ? 'active' : ''}" data-pcat="all">Todos Mercados</button>
            <button type="button" class="pill ${propsCat === 'pts_goals' ? 'active' : ''}" data-pcat="pts_goals">🏀 Puntos / Goles</button>
            <button type="button" class="pill ${propsCat === 'reb' ? 'active' : ''}" data-pcat="reb">💪 Rebotes</button>
            <button type="button" class="pill ${propsCat === 'ast' ? 'active' : ''}" data-pcat="ast">🤝 Asist.</button>
            <button type="button" class="pill ${propsCat === '3pm' ? 'active' : ''}" data-pcat="3pm">🌀 Triples</button>
            <button type="button" class="pill ${propsCat === 'shots' ? 'active' : ''}" data-pcat="shots">🎯 Tiros</button>
            <button type="button" class="pill ${propsCat === 'saves' ? 'active' : ''}" data-pcat="saves">🧤 Atajadas</button>
            <span style="opacity:.35">|</span>
            <button type="button" class="pill ${propsWindow === 'L5' ? 'active' : ''}" data-pwin="L5">Últ. 5</button>
            <button type="button" class="pill ${propsWindow === 'L10' ? 'active' : ''}" data-pwin="L10">Últ. 10</button>
            <button type="button" class="pill ${propsWindow === 'L20' ? 'active' : ''}" data-pwin="L20">Últ. 20</button>
            <button type="button" class="pill ${propsWeakOnly ? 'active' : ''}" id="btnPropsWeakToggle">🎯 Rival Débil</button>
          </div>
        </div>
        ${
          list.length
            ? `<div class="mt-table-scroll">
                 <table class="mt-table">
                   <thead><tr><th>Nota</th><th>Jugador / Partido</th><th>Prop Recomendado</th><th>Racha (${propsWindow})</th><th>Prob.</th><th>Rival</th><th style="text-align:right">Ver</th></tr></thead>
                   <tbody>
                     ${list
                       .slice(0, 30)
                       .map((r) => {
                         const hrObj = propsWindow === 'L5' ? r.l5 : propsWindow === 'L20' ? r.l20 : r.l10;
                         const hrTxt = hrObj ? `${hrObj.hits}/${hrObj.n} (${hrObj.pct}%)` : `Prom ${r.avg}`;
                         const gCls = r.grade === 'A+' ? 'p-hi' : r.grade === 'A' ? 'p-mid' : 'p-warn';
                         return `
                           <tr>
                             <td><span class="mt-prob-badge ${gCls}">${r.grade}</span></td>
                             <td><strong>${escapeHtml(r.playerName)}</strong>${r.pos ? ` <small style="color:#a78bfa">${escapeHtml(r.pos)}</small>` : ''}<div style="font-size:10.5px;color:#94a3b8">${r.emoji} ${escapeHtml(r.matchLabel)}</div></td>
                             <td class="mt-pick-strong">${escapeHtml(r.lineBtn)} ${escapeHtml(r.statLabel)}</td>
                             <td style="font-family:'JetBrains Mono',monospace;color:#6ee7b7">${escapeHtml(hrTxt)}</td>
                             <td><span class="mt-prob-badge ${r.probPct >= 75 ? 'p-hi' : 'p-mid'}">${r.probPct}%</span></td>
                             <td style="font-size:11px;color:${r.dvp?.tone === 'good' ? '#34d399' : r.dvp?.tone === 'hard' ? '#fca5a5' : '#94a3b8'}">${escapeHtml(r.dvp?.label || 'Normal')}</td>
                             <td style="text-align:right"><button type="button" class="mt-add-btn" data-apex-open="${escapeHtml(r.matchUid)}">🔍</button></td>
                           </tr>`;
                       })
                       .join('')}
                   </tbody>
                 </table>
               </div>`
            : `<p style="font-size:12px;color:#94a3b8">No hay props de jugadores con ese filtro en este momento (prueba otro deporte o mercado).</p>`
        }
      `;
      apexBody.querySelectorAll('[data-psport]').forEach((b) => {
        b.addEventListener('click', () => {
          propsSport = b.dataset.psport;
          renderApexHub(false);
        });
      });
      apexBody.querySelectorAll('[data-pcat]').forEach((b) => {
        b.addEventListener('click', () => {
          propsCat = b.dataset.pcat;
          renderApexHub(false);
        });
      });
      apexBody.querySelectorAll('[data-pwin]').forEach((b) => {
        b.addEventListener('click', () => {
          propsWindow = b.dataset.pwin;
          renderApexHub(false);
        });
      });
      apexBody.querySelector('#btnPropsWeakToggle')?.addEventListener('click', () => {
        propsWeakOnly = !propsWeakOnly;
        renderApexHub(false);
      });
      apexBody.querySelector('#btnRefreshCheatSheet')?.addEventListener('click', () => renderApexHub(true));
    } else if (apexTab === 'streaks') {
      const sb = buildQuickStreaksBoard(state.matches);
      apexBody.innerHTML = `
        <div class="streaks-grid">
          <div class="streak-col">
            <div class="streak-title">🔥 Equipos en Racha Ganadora</div>
            ${
              sb.winStreaks.length
                ? sb.winStreaks
                    .map(
                      (x) => `<div class="streak-row" data-apex-open="${escapeHtml(x.uid)}"><div><strong>${x.emoji} ${escapeHtml(x.team)}</strong> <small style="color:#94a3b8">vs ${escapeHtml(x.rival)}</small><div style="font-size:10.5px;color:#6ee7b7">${escapeHtml(x.streakLabel)} (${escapeHtml(x.form)})</div></div><span class="mt-prob-badge ${x.probPct >= 70 ? 'p-hi' : 'p-mid'}">${x.probPct}%</span></div>`
                    )
                    .join('')
                : `<div style="font-size:11.5px;color:#64748b">Sin rachas de 3+ victorias en los juegos actuales.</div>`
            }
          </div>
          <div class="streak-col">
            <div class="streak-title">⚽🎯 Tendencias Fuertes de Goles y Puntos</div>
            ${
              sb.goalTrends.length
                ? sb.goalTrends
                    .map(
                      (x) => `<div class="streak-row" data-apex-open="${escapeHtml(x.uid)}"><div><strong>${x.emoji} ${escapeHtml(x.matchLabel)}</strong><div style="font-size:10.5px;color:#7dd3fc">${escapeHtml(x.trend)} · ${escapeHtml(x.sub)}</div></div><span class="mt-prob-badge ${x.pct >= 72 ? 'p-hi' : 'p-mid'}">${x.pct}%</span></div>`
                    )
                    .join('')
                : `<div style="font-size:11.5px;color:#64748b">Sin tendencias fuertes de totales ahora mismo.</div>`
            }
          </div>
          <div class="streak-col">
            <div class="streak-title">📉 Cuotas Bajando (Dropping Odds / Steam)</div>
            ${
              sb.droppingBoard.length
                ? sb.droppingBoard
                    .map(
                      (x) => `<div class="streak-row" data-apex-open="${escapeHtml(x.uid)}"><div><strong>${x.emoji} ${escapeHtml(x.matchLabel)}</strong><div style="font-size:10.5px;color:#fbbf24">${escapeHtml(x.pick)} · ${escapeHtml(x.moveLabel)}</div></div><span class="mt-prob-badge p-mid">${x.probPct}%</span></div>`
                    )
                    .join('')
                : `<div style="font-size:11.5px;color:#64748b">Monitoreando movimientos de cuotas en tiempo real...</div>`
            }
          </div>
        </div>
      `;
    } else if (apexTab === 'altcalc') {
      apexBody.innerHTML = `
        <div class="altcalc-grid">
          <label class="calc-field"><span>Deporte</span>
            <select id="acSport" class="select-input">
              <option value="nba" selected>🏀 NBA</option>
              <option value="euroleague">🏀 Euroliga</option>
              <option value="ncaab">🎓 NCAAB</option>
              <option value="ncaaw">🏀 NCAAW</option>
              <option value="nfl">🏈 NFL</option>
              <option value="ncaaf">🏈 NCAAF</option>
              <option value="nhl">🏒 NHL</option>
              <option value="mlb">⚾ Béisbol</option>
              <option value="soccer">⚽ Fútbol</option>
              <option value="rugby">🏉 Rugby</option>
              <option value="volleyball">🏐 Voleibol</option>
              <option value="lacrosse">🥍 Lacrosse</option>
            </select>
          </label>
          <label class="calc-field"><span>Mercado</span>
            <select id="acType" class="select-input">
              <option value="total" selected>Totales (Puntos / Goles)</option>
              <option value="spread">Hándicap / Spread</option>
            </select>
          </label>
          <label class="calc-field"><span>Proyección SportIQ</span><input type="number" id="acProj" value="224" step="0.5" /></label>
          <label class="calc-field"><span>Línea Alternativa</span><input type="number" id="acLine" value="218.5" step="0.5" /></label>
          <label class="calc-field"><span>Cuota Ofrecida (x)</span><input type="number" id="acOdds" value="1.65" step="0.01" /></label>
        </div>
        <div id="acOutBox" class="calc-result-box" style="margin-top:8px"></div>
      `;
      const runAltCalc = () => {
        const res = calculateAltLineProbability({
          sport: document.getElementById('acSport')?.value || 'nba',
          marketType: document.getElementById('acType')?.value || 'total',
          projectedVal: document.getElementById('acProj')?.value,
          lineVal: document.getElementById('acLine')?.value,
          offeredOdds: document.getElementById('acOdds')?.value,
        });
        const out = document.getElementById('acOutBox');
        if (!out || !res) return;
        out.innerHTML = `
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;align-items:center">
            <div>
              <strong>🎯 Mejor lado: ${escapeHtml(res.bestSide)} (${res.bestPct}%)</strong>
              <div style="font-size:12px;color:#cbd5e1;margin-top:3px">
                MÁS / Cubre: <strong style="color:#34d399">${res.overPct}%</strong> (justa ${res.fairOver}x${res.evOverPct !== null ? ` · EV ${res.evOverPct >= 0 ? '+' : ''}${res.evOverPct}%` : ''})
                &nbsp;|&nbsp;
                MENOS / Rival: <strong style="color:#38bdf8">${res.underPct}%</strong> (justa ${res.fairUnder}x${res.evUnderPct !== null ? ` · EV ${res.evUnderPct >= 0 ? '+' : ''}${res.evUnderPct}%` : ''})
              </div>
            </div>
          </div>
        `;
      };
      ['acSport', 'acType', 'acProj', 'acLine', 'acOdds'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', runAltCalc);
        document.getElementById(id)?.addEventListener('change', runAltCalc);
      });
      runAltCalc();
    } else if (apexTab === 'hedge') {
      apexBody.innerHTML = `
        <div class="altcalc-grid">
          <label class="calc-field"><span>Apuesta Original ($)</span><input type="number" id="hgStake" value="50" min="1" step="5" /></label>
          <label class="calc-field"><span>Pago Potencial si Ganas ($)</span><input type="number" id="hgPayout" value="500" min="2" step="10" /></label>
          <label class="calc-field"><span>Cuota del Lado Contrario (x)</span><input type="number" id="hgOdds" value="2.10" min="1.05" step="0.05" /></label>
        </div>
        <div id="hgOutBox" class="calc-result-box" style="margin-top:8px"></div>
      `;
      const runHedgeCalc = () => {
        const res = calculateHedgePlan({
          origStake: document.getElementById('hgStake')?.value,
          potentialPayout: document.getElementById('hgPayout')?.value,
          hedgeOdds: document.getElementById('hgOdds')?.value,
        });
        const out = document.getElementById('hgOutBox');
        if (!out || !res) return;
        out.innerHTML = res.isProfitable
          ? `
            <div>
              <strong style="color:#34d399">🛡️ Cobertura Ganancia Segura: Mete $${res.equalHedgeStake.toLocaleString('es-MX')} MXN al rival (${res.hedgeOdds.toFixed(2)}x)</strong>
              <div style="font-size:12px;color:#cbd5e1;margin-top:4px">
                ✅ Pase lo que pase aseguras <strong style="color:#34d399">+$${res.guaranteedProfit.toLocaleString('es-MX')} MXN netos</strong> (+${res.roiPct}% sobre tu apuesta original de $${res.origStake}).
              </div>
              <div style="font-size:11.5px;color:#94a3b8;margin-top:4px">
                ⚖️ Opción solo salvar inversión: mete <strong>$${res.breakEvenStake.toLocaleString('es-MX')} MXN</strong> al rival → si fallas sales $0 (no pierdes nada), si aciertas ganas <strong>+$${res.profitIfWinBreakEven.toLocaleString('es-MX')} MXN</strong>.
              </div>
            </div>`
          : `<div style="color:#fca5a5;font-size:12px">⚠️ Con esa cuota (${res.hedgeOdds.toFixed(2)}x) y pago ($${res.potentialPayout}), cubrir igualado no deja ganancia positiva (necesitas mayor pago potencial o cuota contraria más alta).</div>`;
      };
      ['hgStake', 'hgPayout', 'hgOdds'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', runHedgeCalc);
      });
      runHedgeCalc();
    } else if (apexTab === 'periods') {
      const perRows = buildPeriodCheatSheet(state.matches);
      apexBody.innerHTML = perRows.length
        ? `<div class="mt-table-scroll">
             <table class="mt-table">
               <thead><tr><th>Partido</th><th>Periodo</th><th>Selección Sugerida</th><th>Proyección</th><th>Prob.</th><th style="text-align:right">Ver</th></tr></thead>
               <tbody>
                 ${perRows
                   .map(
                     (r) => `
                   <tr>
                     <td><strong>${r.emoji} ${escapeHtml(r.matchLabel)}</strong><div style="font-size:10.5px;color:#94a3b8">${escapeHtml(r.league)} · ${escapeHtml(r.timeLocal || '')}</div></td>
                     <td style="font-size:11.5px;color:#c4b5fd;font-weight:700">${escapeHtml(r.period)}</td>
                     <td class="mt-pick-strong">${escapeHtml(r.pick)}</td>
                     <td style="font-size:11.5px;color:#cbd5e1">${escapeHtml(r.proj)}</td>
                     <td><span class="mt-prob-badge ${r.pct >= 75 ? 'p-hi' : 'p-mid'}">${r.pct}%</span></td>
                     <td style="text-align:right"><button type="button" class="mt-add-btn" data-apex-open="${escapeHtml(r.uid)}">🔍</button></td>
                   </tr>`
                   )
                   .join('')}
               </tbody>
             </table>
           </div>`
        : `<p style="font-size:12px;color:#94a3b8">No hay líneas fuertes de 1er Tiempo / 1er Cuarto / 1ra Mitad en los partidos activos ahora mismo.</p>`;
    } else if (apexTab === 'middles') {
      apexBody.innerHTML = `
        <div class="altcalc-grid">
          <label class="calc-field"><span>Deporte</span>
            <select id="midSport" class="select-input">
              <option value="nfl" selected>🏈 NFL (Key # 3, 7, 10)</option>
              <option value="soccer">⚽ Fútbol (Key # 1, 2 goles)</option>
              <option value="nba">🏀 NBA (Key # 3, 5, 7)</option>
              <option value="nhl">🏒 NHL (Key # 1, 2 goles)</option>
            </select>
          </label>
          <label class="calc-field"><span>Línea Lado A (Over / Fav)</span><input type="number" id="midLineA" value="44.5" step="0.5" /></label>
          <label class="calc-field"><span>Cuota A (x)</span><input type="number" id="midOddsA" value="1.91" step="0.01" /></label>
          <label class="calc-field"><span>Línea Lado B (Under / Dog)</span><input type="number" id="midLineB" value="47.5" step="0.5" /></label>
          <label class="calc-field"><span>Cuota B (x)</span><input type="number" id="midOddsB" value="1.91" step="0.01" /></label>
          <label class="calc-field"><span>Apuesta por lado ($)</span><input type="number" id="midStake" value="100" step="10" /></label>
        </div>
        <div id="midOutBox" class="calc-result-box" style="margin-top:8px"></div>
      `;
      const runMiddleCalc = () => {
        const res = calculateMiddleAndKeyNumbers({
          sport: document.getElementById('midSport')?.value || 'nfl',
          lineA: document.getElementById('midLineA')?.value,
          oddsA: document.getElementById('midOddsA')?.value,
          lineB: document.getElementById('midLineB')?.value,
          oddsB: document.getElementById('midOddsB')?.value,
          stakeEach: document.getElementById('midStake')?.value,
        });
        const out = document.getElementById('midOutBox');
        if (!out || !res) return;
        const winStr = res.middleInts.length ? res.middleInts.join(', ') : 'Sin ventana entera';
        out.innerHTML = `
          <div>
            <strong style="color:${res.isPositiveEV ? '#34d399' : '#fbbf24'}">
              ${res.isPositiveEV ? '✅ VENTANA MIDDLE +EV' : res.gap > 0 ? '⚖️ VENTANA MIDDLE AJUSTADA' : '⚠️ Sin ventana de cruce'} (${res.gap} pts · Números ganadores dobles: ${escapeHtml(winStr)})
            </strong>
            <div style="font-size:12px;color:#cbd5e1;margin-top:4px">
              Prob. est. pegar ambos lados: <strong style="color:#7dd3fc">${res.estHitProbPct}%</strong> (necesitas <strong>${res.breakEvenProbPct}%</strong> para empate) · Si pega el Middle ganas <strong style="color:#34d399">+$${res.profitIfMiddleHits}</strong> · Riesgo si solo pega 1 lado: <strong style="color:#fca5a5">$${res.worstCase}</strong>
            </div>
            <div style="font-size:11px;color:#94a3b8;margin-top:6px">
              🔑 <strong>Key Numbers de ${escapeHtml(res.sportLabel)}:</strong> ${res.allKeys.map((k) => `<span class="ob-chip" style="margin-right:4px">#${k.n} (${k.pct}% · ${escapeHtml(k.note)})</span>`).join('')}
            </div>
          </div>
        `;
      };
      ['midLineA', 'midOddsA', 'midLineB', 'midOddsB', 'midStake'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', runMiddleCalc);
        document.getElementById(id)?.addEventListener('change', runMiddleCalc);
      });
      document.getElementById('midSport')?.addEventListener('change', (e) => {
        const presets = { nfl: [44.5, 47.5], soccer: [1.5, 2.5], nba: [221.5, 225.5], nhl: [5.5, 6.5] };
        const [la, lb] = presets[e.target.value] || [44.5, 47.5];
        const inpA = document.getElementById('midLineA');
        const inpB = document.getElementById('midLineB');
        if (inpA) inpA.value = String(la);
        if (inpB) inpB.value = String(lb);
        runMiddleCalc();
      });
      runMiddleCalc();
    }

    apexBody.querySelectorAll('[data-apex-open]').forEach((node) => {
      node.addEventListener('click', () => {
        const target = state.matches.find((x) => x.uid === node.dataset.apexOpen);
        if (target) openDeepModal(target);
      });
    });
  };

  document.getElementById('btnToggleApexHub')?.addEventListener('click', () => {
    apexPanel?.classList.toggle('hidden');
    if (!apexPanel?.classList.contains('hidden')) renderApexHub(false);
  });
  document.getElementById('btnCloseApexHub')?.addEventListener('click', () => apexPanel?.classList.add('hidden'));
  document.querySelectorAll('#apexHubTabs .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      apexTab = btn.dataset.apextab;
      renderApexHub(false);
    });
  });

  const evPanel = document.getElementById('mispricedEvPanel');
  const evBody = document.getElementById('mispricedEvBody');
  const odds50Inp = document.getElementById('odds50ApiKeyInp');
  if (odds50Inp && getSavedOddsApiKey()) odds50Inp.value = getSavedOddsApiKey();

  const renderMispricedEvPanel = () => {
    if (!evBody) return;
    const { evList, arbList } = computeMispricedOpportunities(state.matches, state.slidersKey);
    const arbHtml = arbList.length
      ? `<div style="margin-bottom:10px;padding:8px 10px;border-radius:10px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.45)">
           <strong style="color:#6ee7b7;font-size:12px">⚡ ARBITRAJES / SUREBETS DETECTADOS (${arbList.length}):</strong>
           ${arbList
             .map(
               (a) =>
                 `<div style="font-size:12px;margin-top:4px">${a.match.emoji} <strong>${escapeHtml(a.match.home.name)} vs ${escapeHtml(a.match.away.name)}</strong> · ROI Seguro: <strong style="color:#34d399">+${a.roiPct}%</strong> (${escapeHtml(a.bestHome.book)} ${a.bestHome.dec}x vs ${escapeHtml(a.bestAway.book)} ${a.bestAway.dec}x)</div>`
             )
             .join('')}
         </div>`
      : '';

    const tableHtml = evList.length
      ? `<div class="mt-table-scroll">
           <table class="mt-table">
             <thead>
               <tr>
                 <th>Partido</th>
                 <th>Pick Mal Pagado</th>
                 <th>Casa / Fuente</th>
                 <th>Cuota Casa vs Justa</th>
                 <th>Valor (+EV) &amp; Prob.</th>
                 <th style="text-align:right">Acción</th>
               </tr>
             </thead>
             <tbody>
               ${evList
                 .map(
                   (row) => `
                   <tr>
                     <td class="mt-market-name">${row.match.emoji} ${escapeHtml(row.match.home.name)} vs ${escapeHtml(row.match.away.name)}<div style="font-size:10.5px;color:#94a3b8">${escapeHtml(row.match.leagueLabel)}</div></td>
                     <td class="mt-pick-strong">${escapeHtml(row.pick)}</td>
                     <td style="font-size:11.5px;color:#cbd5e1"><strong>${escapeHtml(row.book)}</strong><div style="font-size:10px;color:#94a3b8">${escapeHtml(row.source)}</div></td>
                     <td style="font-family:'JetBrains Mono',monospace"><strong style="color:#34d399">${row.bookOdd}x</strong> <span style="color:#94a3b8">vs justa ${row.fairOdd}x</span></td>
                     <td>
                       <span class="rec-pill rec-over">+${row.evPct}% EV</span>
                       <span class="mt-prob-badge ${row.trueProbPct >= 70 ? 'p-hi' : 'p-mid'}" style="margin-left:5px">${row.trueProbPct}%</span>
                     </td>
                     <td style="text-align:right">
                       <button type="button" class="mt-add-btn" data-ev-open="${escapeHtml(row.match.uid)}">🔍 Ver</button>
                     </td>
                   </tr>`
                 )
                 .join('')}
             </tbody>
           </table>
         </div>`
      : `<p style="font-size:12px;color:#94a3b8;margin:4px 0">No se detectaron cuotas con valor ≥ +1.0% EV en este instante. Opcionalmente puedes conectar una llave externa arriba para ampliar casas.</p>`;

    evBody.innerHTML = `${arbHtml}${tableHtml}`;
    evBody.querySelectorAll('[data-ev-open]').forEach((b) => {
      b.addEventListener('click', () => {
        const target = state.matches.find((x) => x.uid === b.dataset.evOpen);
        if (target) openDeepModal(target);
      });
    });
  };

  document.getElementById('btnToggleMispricedEv')?.addEventListener('click', () => {
    evPanel?.classList.toggle('hidden');
    if (!evPanel?.classList.contains('hidden')) renderMispricedEvPanel();
  });
  document.getElementById('btnCloseMispricedEv')?.addEventListener('click', () => evPanel?.classList.add('hidden'));
  document.getElementById('btnScan50BooksNow')?.addEventListener('click', async () => {
    const k = (odds50Inp?.value || '').trim();
    if (!k) {
      renderMispricedEvPanel();
      showToast('💎 Escáner de valor (+EV) actualizado');
      return;
    }
    showToast('🌍 Escaneando hasta 50+ casas globales (us,uk,eu,au)...');
    const res = await syncPinnacleMultiBookConsensus(state.matches, k);
    showToast(res.message);
    renderMispricedEvPanel();
    renderMatches();
  });

  // Interactive Sport/League Dropdown toggle
  el.btnSportDropdown.addEventListener('click', (e) => {
    e.stopPropagation();
    setDropdownOpen(!el.sportDropdownMenu.classList.contains('open'));
  });

  el.btnPickAllSports.addEventListener('click', () => {
    selectSportOrLeague('all', 'all', false);
    setDropdownOpen(false);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#sportDropdownWrap')) setDropdownOpen(false);
  });

  // Day pills
  document.querySelectorAll('#dayFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#dayFilters .pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.day = btn.dataset.day;
      renderSportDropdownMenu();
      renderMatches();
    });
  });

  // V36 Time-Slot pills (Antes 12 PM / Próx 2h / Tarde / Noche)
  document.querySelectorAll('#timeSlotFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#timeSlotFilters .pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.timeSlot = btn.dataset.timeslot;
      renderMatches();
    });
  });

  // Sport pills
  document.querySelectorAll('#sportFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectSportOrLeague(btn.dataset.sport, 'all', btn.dataset.sport !== 'all');
    });
  });

  // Tier pills
  document.querySelectorAll('#tierFilters .pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#tierFilters .pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.tier = btn.dataset.tier;
      renderMatches();
    });
  });

  // KPI quick filters
  document.querySelectorAll('.kpi-card[data-quick-tier]').forEach((card) => {
    card.addEventListener('click', () => {
      const t = card.dataset.quickTier;
      state.tier = t === '75' ? '75plus' : t === '70' ? '70plus' : t;
      document.querySelectorAll('#tierFilters .pill').forEach((b) => {
        b.classList.toggle('active', b.dataset.tier === state.tier);
      });
      renderMatches();
    });
  });

  el.statusFilter.addEventListener('change', (e) => {
    state.status = e.target.value;
    renderMatches();
  });

  el.searchInput.addEventListener('input', (e) => {
    state.query = e.target.value;
    renderMatches();
  });

  // Top & Sidebar Auto Ticket Buttons
  document.getElementById('btnRefresh').addEventListener('click', () => runScan(false));
  document.getElementById('btnAutoBlindado').addEventListener('click', triggerSafeAuto);
  document.getElementById('btnSideSafeAuto').addEventListener('click', triggerSafeAuto);
  document.getElementById('btnSideAllOptimal')?.addEventListener('click', triggerAllGamesOptimal);
  document.getElementById('btnAutoSonadora').addEventListener('click', triggerDrafteaMax);
  document.getElementById('btnSideDrafteaMax').addEventListener('click', triggerDrafteaMax);
  document.getElementById('btnBuildCustomSafe').addEventListener('click', triggerCustomSafe);
  el.customLegsInput.addEventListener('input', updateCustomBuilderUI);
  el.customLegsInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') triggerCustomSafe();
  });
  document.querySelectorAll('[data-leg-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      el.customLegsInput.value = btn.dataset.legPreset;
      updateCustomBuilderUI();
    });
  });
  el.builderSportChips?.querySelectorAll('.bs-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sp = btn.dataset.bsport;
      if (sp === 'all') {
        state.builderSports.clear();
      } else {
        if (state.builderSports.has(sp)) state.builderSports.delete(sp);
        else state.builderSports.add(sp);
      }
      updateCustomBuilderUI();
    });
  });
  updateCustomBuilderUI();

  const btnFs = document.getElementById('btnFullscreen');
  if (btnFs) {
    btnFs.setAttribute('aria-pressed', 'false');
    btnFs.addEventListener('click', () => {
      const isOn = document.body.classList.toggle('monitor-247-mode');
      btnFs.classList.toggle('active', isOn);
      btnFs.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      if (isOn) {
        try {
          const p = document.documentElement.requestFullscreen?.();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch { /* fallback CSS monitor mode active */ }
        showToast('📺 Modo Monitor 24/7 activado (pantalla amplia en vivo)');
      } else {
        try {
          if (document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {});
        } catch { /* ignore */ }
        showToast('📺 Modo Monitor 24/7 desactivado');
      }
    });
  }

  // Parlay events
  el.stakeInput.addEventListener('input', (e) => {
    parlay.setStake(e.target.value);
    renderParlay();
  });

  document.querySelectorAll('.stake-row .chip[data-stake]').forEach((c) => {
    c.addEventListener('click', () => {
      parlay.setStake(Number(c.dataset.stake));
      renderParlay();
    });
  });

  document.getElementById('btnClearParlay').addEventListener('click', () => {
    parlay.clear();
    renderParlay();
    renderMatches();
    showToast('🗑️ Ticket vaciado');
  });

  document.getElementById('btnCopyParlay')?.addEventListener('click', async () => {
    if (!parlay.legs.length) {
      showToast('⚠️ Tu ticket está vacío');
      return;
    }
    const m = parlay.getMetrics();
    const boostStr = m.boostPct > 0 ? ` · Booster +${m.boostPct}%` : '';
    const lines = [
      `⚡ SportIQ 24/7 v4 — ${m.lastAutoLabel || 'Ticket'} (${m.count}/${m.maxLegs} patas | ~${formatOddsDisplay(m.totalOdds)}${boostStr} | Prob: ${m.jointProbPct}% | EV: ${m.ticketEvPct >= 0 ? '+' : ''}${m.ticketEvPct}%)`,
      `Entrada: $${parlay.stake} MXN → Ganancia est.: $${m.payout.toFixed(2)} MXN`,
      '',
      ...parlay.legs.map((l, i) => `${i + 1}. ${l.emoji} ${l.pick} [${l.probPct}% · ~${Number(l.odds).toFixed(2)}x] (${l.matchup})`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('📋 Ticket copiado al portapapeles');
    } catch {
      showToast('⚠️ No se pudo copiar automáticamente');
    }
  });

  // V23: Live Ticket Tracker + Virtual Practice Mode ($1,000) inside Parlay Box!
  const renderTrackedTicketsUI = () => {
    const tks = evaluateTrackedTicketsLive(state.matches, history.entries);
    const cntEl = document.getElementById('trackedTicketsCnt');
    if (cntEl) cntEl.textContent = String(tks.length);
    const balEl = document.getElementById('virtualBalanceBar');
    const listEl = document.getElementById('trackedTicketsList');
    if (!balEl || !listEl) return;
    const stats = computeVirtualAndPikkitStats(tks);
    balEl.innerHTML = `
      <span>🎮 Virtual: <strong style="color:${stats.virtual.balance >= 1000 ? '#34d399' : '#fbbf24'}">$${stats.virtual.balance.toLocaleString('es-MX')}</strong></span>
      <span>💵 Real: <strong style="color:${stats.real.net >= 0 ? '#34d399' : '#f87171'}">${stats.real.net >= 0 ? '+' : '-'}$${Math.abs(stats.real.net).toLocaleString('es-MX')}</strong></span>
    `;
    const diagHtml = buildPersonalBankrollDiagnosisHtml(tks);
    if (!tks.length) {
      listEl.innerHTML = `${diagHtml}<div class="parlay-empty">Aún no has guardado tickets. Arma uno y toca <strong>🎮 Práctica ($1k)</strong> o <strong>💵 Guardar Real</strong> para seguir tus patas en vivo aquí.</div>`;
      return;
    }
    const legIcon = (st) =>
      st === 'won' ? '✅' : st === 'lost' ? '❌' : st === 'live_winning' ? '🟢' : st === 'live_losing' ? '🔴' : '⏳';
    const tkBadge = (st) =>
      st === 'won'
        ? '<span class="tk-st won">✅ GANADO</span>'
        : st === 'lost'
        ? '<span class="tk-st lost">❌ PERDIDO</span>'
        : st === 'live'
        ? '<span class="tk-st live">🔴 EN VIVO</span>'
        : '<span class="tk-st pend">⏳ ACTIVO</span>';

    listEl.innerHTML = diagHtml + tks
      .slice(0, 25)
      .map(
        (tk) => `
        <div class="tracked-tk-card">
          <div class="ttk-head">
            <div>
              <span class="ttk-mode">${tk.mode === 'virtual' ? '🎮 Virtual' : '💵 Real'}</span>
              <strong>${escapeHtml(tk.title)}</strong>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              ${tkBadge(tk.status)}
              <button type="button" class="mp-del-btn" data-del-tk="${escapeHtml(tk.id)}" title="Eliminar">×</button>
            </div>
          </div>
          <div class="ttk-meta">$${tk.stake} × ${tk.totalOdds}x → <strong style="color:#34d399">$${tk.potentialPayout}</strong></div>
          <div class="ttk-legs">
            ${tk.legs
              .map(
                (lg) => `<div class="ttk-leg"><span>${legIcon(lg.status)} ${escapeHtml(lg.pickLabel)}</span><small>${escapeHtml(lg.liveScore || lg.matchLabel)}</small></div>`
              )
              .join('')}
          </div>
        </div>`
      )
      .join('');

    listEl.querySelectorAll('[data-del-tk]').forEach((b) => {
      b.addEventListener('click', () => {
        deleteTrackedTicket(b.dataset.delTk);
        renderTrackedTicketsUI();
      });
    });
  };
  window.__siqRenderTrackedTickets = renderTrackedTicketsUI;
  renderTrackedTicketsUI();

  document.querySelectorAll('#parlayModeTabs .pmt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isTracked = btn.dataset.pmt === 'tracked';
      document.querySelectorAll('#parlayModeTabs .pmt-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('parlayBuildPane')?.classList.toggle('hidden', isTracked);
      document.getElementById('parlayTrackedPane')?.classList.toggle('hidden', !isTracked);
      if (isTracked) renderTrackedTicketsUI();
    });
  });

  const saveCurrentParlayAsTracked = async (mode) => {
    if (!parlay.legs.length) {
      showToast('⚠️ Agrega al menos 1 pata al ticket primero');
      return;
    }
    const m = parlay.getMetrics();
    const mappedLegs = parlay.legs.map((l) => {
      const refM = state.matches.find((x) => x.uid === (l.matchUid || l.uid));
      return {
        matchUid: l.matchUid || l.uid,
        sport: l.sport,
        matchLabel: l.matchup,
        pickLabel: l.pick,
        favSide: refM?.analysis?.favSide || null,
        statKey: l.statKey || 'winner',
        line: l.line ?? null,
        dir: l.dir || null,
        estOdds: l.odds,
        probPct: l.probPct,
      };
    });
    addTrackedTicket({
      title: `${m.lastAutoLabel || 'Ticket'} (${m.count} patas)`,
      mode,
      stake: parlay.stake,
      totalOdds: m.totalOdds,
      legs: mappedLegs,
    });
    if (mode === 'real') {
      const sports = Array.from(new Set(parlay.legs.map((l) => l.sport)));
      await bankroll.addBet({
        title: `${m.lastAutoLabel || 'Ticket'} (${m.count} patas)`,
        sport: sports.length === 1 ? sports[0] : 'mixto',
        stake: parlay.stake,
        odds: m.totalOdds,
        legsCount: m.count,
        notes: `Prob: ${m.jointProbPct}% · EV: ${m.ticketEvPct}%`,
      });
      renderBankrollView();
    }
    renderTrackedTicketsUI();
    // Auto-switch to "Mis Tickets" so the user immediately sees their saved virtual/real ticket live!
    document.querySelectorAll('#parlayModeTabs .pmt-btn').forEach((b) => b.classList.toggle('active', b.dataset.pmt === 'tracked'));
    document.getElementById('parlayBuildPane')?.classList.add('hidden');
    document.getElementById('parlayTrackedPane')?.classList.remove('hidden');
    showToast(
      mode === 'virtual'
        ? `🎮 Ticket de práctica ($${parlay.stake} virtuales a ${formatOddsDisplay(m.totalOdds)}) guardado en Mis Tickets`
        : `💵 Ticket real ($${parlay.stake} a ${formatOddsDisplay(m.totalOdds)}) guardado en Mis Tickets`
    );
  };

  document.getElementById('btnSaveVirtualTicket')?.addEventListener('click', () => saveCurrentParlayAsTracked('virtual'));
  document.getElementById('btnSaveParlayToBankroll')?.addEventListener('click', () => saveCurrentParlayAsTracked('real'));

  // 5-Minute Multi-Region Pre-Match Lineup Monitor button
  document.getElementById('btnCheckLineupsNow')?.addEventListener('click', () => runLineupMonitor(true));

  // 24/7 Smart Alerts Toggle
  document.getElementById('btnToggleAlerts')?.addEventListener('click', async () => {
    const on = await alerts.toggle();
    syncAlertsButtonUI();
    showToast(on ? '🔔 Alertas 24/7 ACTIVADAS (sonido + aviso en rocas ≥85% +EV y trampas)' : '🔕 Alertas 24/7 desactivadas');
  });

  // Bankroll ROI controls
  document.getElementById('bankrollInitialInput')?.addEventListener('change', async (e) => {
    await bankroll.setInitialBankroll(e.target.value);
    renderBankrollView();
    showToast(`💰 Banca inicial ajustada a $${bankroll.initialBankroll.toFixed(2)}`);
  });
  document.getElementById('btnAddManualBet')?.addEventListener('click', async () => {
    const title = document.getElementById('bkTitleInput')?.value.trim() || 'Ticket Manual';
    const sport = document.getElementById('bkSportInput')?.value || 'mixto';
    const stake = document.getElementById('bkStakeInput')?.value || 25;
    const odds = document.getElementById('bkOddsInput')?.value || 2.0;
    await bankroll.addBet({ title, sport, stake, odds, legsCount: 1 });
    if (document.getElementById('bkTitleInput')) document.getElementById('bkTitleInput').value = '';
    renderBankrollView();
    showToast(`💰 Ticket "${title}" registrado en tu Banca ROI`);
  });

  // Tennis Surface Markov Lab live bindings
  ['tlPlayerA', 'tlPlayerB', 'tlTour', 'tlSurface', 'tlOddsA', 'tlOddsB', 'tlRankA', 'tlRankB', 'tlAlt', 'tlWind'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', updateTennisMarkovLab);
    document.getElementById(id)?.addEventListener('change', updateTennisMarkovLab);
  });

  // Optional Pinnacle Multi-Book Consensus
  const keyInp = document.getElementById('oddsApiKeyInput');
  if (keyInp) keyInp.value = getSavedOddsApiKey();
  document.getElementById('btnSyncPinnacle')?.addEventListener('click', handleSyncPinnacle);

  // Mobile Bottom Navigation Bar & Floating Ticket Drawer bindings
  document.querySelectorAll('#mobileBottomNav .mbn-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveView(btn.dataset.mview);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  const parlayDrawer = document.getElementById('parlayColumnDrawer');
  const setMobileTicketDrawer = (open) => {
    if (!parlayDrawer) return;
    parlayDrawer.classList.toggle('mobile-open', open);
    document.body.classList.toggle('mobile-drawer-open', open);
  };
  document.getElementById('btnMobileTicketFab')?.addEventListener('click', () => {
    const isOpen = parlayDrawer?.classList.contains('mobile-open');
    setMobileTicketDrawer(!isOpen);
  });
  document.getElementById('btnCloseMobileTicket')?.addEventListener('click', () => setMobileTicketDrawer(false));

  // Modal close
  const closeModal = () => {
    el.deepModal.classList.remove('open');
    el.deepModal.setAttribute('aria-hidden', 'true');
    if (el.modalLiveTicker) {
      el.modalLiveTicker.classList.add('hidden');
      el.modalLiveTicker.innerHTML = '';
    }
  };
  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  el.deepModal.addEventListener('click', (e) => {
    if (e.target === el.deepModal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      setDropdownOpen(false);
      setMobileTicketDrawer(false);
    }
  });
}

// Silent, zero-UI internal match-interest & isolated model audit telemetry
// Never alters, delays, or interferes with public predictions or UI.
const _loggedMatchViewsSession = new Set();
function logMatchViewSilently(m) {
  if (!m || !m.uid) return;
  if (location.protocol !== 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost') return;
  if (location.hostname.endsWith('netlify.app')) return;
  if (_loggedMatchViewsSession.has(m.uid)) return;
  _loggedMatchViewsSession.add(m.uid);
  try {
    const an = m.analysis || {};
    let councilSnap = null;
    try {
      const c = evaluateTenthManCouncil(m);
      if (c) {
        councilSnap = {
          probPct: c.consensusProbPct ?? an.probPct ?? null,
          alert: c.tenthMan?.alertLevel || 'GREEN',
          veto: c.tenthMan?.alertLevel === 'RED',
        };
      }
    } catch {
      // ignore internal snapshot failure
    }
    const sim10kPct = an.monteCarlo?.favWinPct ?? an.paProbPct ?? an.probPct ?? null;
    const payload = {
      uid: String(m.uid).slice(0, 80),
      sport: String(m.sport || '').slice(0, 24),
      leagueLabel: String(m.leagueLabel || '').slice(0, 60),
      homeName: String(m.home?.name || m.home?.fullName || '').slice(0, 60),
      awayName: String(m.away?.name || m.away?.fullName || '').slice(0, 60),
      kickoffISO: m.dateISO || null,
      matchState: m.state || 'pre',
      publicFavSide: an.favSide || null,
      publicFavName: String(an.favName || '').slice(0, 60),
      publicProbPct: Number.isFinite(an.probPct) ? +an.probPct.toFixed(1) : null,
      publicOdds: Number.isFinite(an.estOdds) ? +an.estOdds.toFixed(2) : null,
      councilProbPct: councilSnap && Number.isFinite(councilSnap.probPct) ? +councilSnap.probPct.toFixed(1) : null,
      councilAlert: councilSnap?.alert || null,
      councilVeto: Boolean(councilSnap?.veto),
      sim10kProbPct: Number.isFinite(sim10kPct) ? +Number(sim10kPct).toFixed(1) : null,
      iaModelProbPct: Number.isFinite(an.modelProb) ? +Number(an.modelProb).toFixed(1) : null,
      refHost: document.referrer ? (() => { try { return new URL(document.referrer).hostname; } catch { return 'direct'; } })() : 'direct',
    };
    fetch('/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Silent no-op
  }
}

// Silent, non-blocking anonymous visit telemetry (only when hosted on Vercel/HTTPS)
function pingAnonymousVisitOnce() {
  if (location.protocol !== 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost') return;
  if (sessionStorage.getItem('siq_visit_logged')) return;
  sessionStorage.setItem('siq_visit_logged', '1');
  try {
    const payload = {
      path: location.pathname || '/',
      screen: `${window.innerWidth}x${window.innerHeight}`,
      lang: navigator.language || 'es',
      refHost: document.referrer ? new URL(document.referrer).hostname : 'direct',
    };
    fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Silent no-op
  }
}

// =========================================================================
// BOOTSTRAP
// =========================================================================
async function bootstrap() {
  if (el.isolationNotice) {
    el.isolationNotice.innerHTML = `🔒 <strong>Garantía de Aislamiento:</strong> Cada pronóstico se sella <strong>antes del inicio del partido</strong> y jamás se modifica con datos en vivo. Al terminar cada partido, marca <strong>✅ verde</strong> o <strong>❌ rojo</strong> comparando con el resultado oficial real. Retención automática: 3 meses (90 días).`;
  }
  if (isPrivateLabHost()) {
    document.getElementById('btnPrivateLabLink')?.classList.remove('hidden');
  }
  bindEvents();
  pingAnonymousVisitOnce();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  syncAlertsButtonUI();
  renderParlay();
  updateDrafteaCalculator();
  updateTennisMarkovLab();
  await Promise.all([history.init(), bankroll.init()]);
  // Hydrate real Closing Line Value (CLV) snapshots from 24/7 cloud monitor (non-blocking)
  if (location.protocol === 'https:' && !isPrivateLabHost() && !location.hostname.endsWith('netlify.app')) {
    fetch('/api/odds?mode=clv')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && d.map) {
          const matched = history.attachClvSnapshots(d.map);
          if (matched > 0 && state.view === 'history') renderHistoryView();
        }
      })
      .catch(() => {});
  }
  renderBankrollView();
  updateHistoryBadge();
  startClockAndScheduler();
  // Automated 5-Minute Multi-Region Pre-Match Lineup Monitor (Saudi CR7, Europe, Africa, Asia, LatAm, USA!)
  setInterval(() => runLineupMonitor(false), 5 * 60 * 1000);
  runScan(false);
}

bootstrap();
