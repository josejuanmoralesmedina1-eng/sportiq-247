// SportIQ 24/7 v7 ULTRA — Global Multi-Sport Catalog (57 Priority Leagues + Worldwide Soccer Sweep), Draftea Constants & Helpers

import { powerVigFreeProbs } from './math.js';

export const APP_CONFIG = {
  refreshIntervalSec: 60, // Refresco rápido automático (ajustable: 15s / 30s / 1m / 3m / 5m)
  liveFastPollSec: 15,    // Refresco ultrarrápido de marcadores cuando hay partidos EN VIVO
  defaultBankroll: 40,
  timezone: 'America/Mexico_City',
  proxyBase: '/api/proxy?url=',
};

// 57 Real Official ESPN Priority Feeds + Worldwide soccer/all Live Catch-All Sweep
export const LEAGUES = [
  // TENNIS
  { id: 'atp', sport: 'tennis', label: 'ATP Tenis', emoji: '🎾', path: 'tennis/atp', priority: 1 },
  { id: 'wta', sport: 'tennis', label: 'WTA Tenis', emoji: '🎾', path: 'tennis/wta', priority: 1 },

  // SOCCER — Mexico, LatAm, Major Cups, Top Europe, 2nd Divisions, Women's & Global
  { id: 'mex.1', sport: 'soccer', label: 'Liga MX', emoji: '⚽', path: 'soccer/mex.1', priority: 1 },
  { id: 'mex.2', sport: 'soccer', label: 'Liga Expansión MX', emoji: '⚽', path: 'soccer/mex.2', priority: 2 },
  { id: 'mex.w', sport: 'soccer', label: 'Liga MX Femenil', emoji: '⚽', path: 'soccer/mex.w', priority: 2 },
  { id: 'concacaf.champions', sport: 'soccer', label: 'Concacaf Champions', emoji: '⚽', path: 'soccer/concacaf.champions', priority: 1 },
  { id: 'conmebol.libertadores', sport: 'soccer', label: 'Copa Libertadores', emoji: '⚽', path: 'soccer/conmebol.libertadores', priority: 1 },
  { id: 'conmebol.sudamericana', sport: 'soccer', label: 'Copa Sudamericana', emoji: '⚽', path: 'soccer/conmebol.sudamericana', priority: 1 },
  { id: 'uefa.champions', sport: 'soccer', label: 'Champions League', emoji: '⚽', path: 'soccer/uefa.champions', priority: 1 },
  { id: 'uefa.europa', sport: 'soccer', label: 'Europa League', emoji: '⚽', path: 'soccer/uefa.europa', priority: 1 },
  { id: 'uefa.europa.conf', sport: 'soccer', label: 'Conference League', emoji: '⚽', path: 'soccer/uefa.europa.conf', priority: 1 },
  { id: 'uefa.wchampions', sport: 'soccer', label: 'Champions Femenil', emoji: '⚽', path: 'soccer/uefa.wchampions', priority: 1 },
  { id: 'esp.copa_del_rey', sport: 'soccer', label: 'Copa del Rey', emoji: '⚽', path: 'soccer/esp.copa_del_rey', priority: 1 },
  { id: 'eng.fa', sport: 'soccer', label: 'FA Cup (ING)', emoji: '⚽', path: 'soccer/eng.fa', priority: 1 },
  { id: 'eng.league_cup', sport: 'soccer', label: 'Carabao Cup', emoji: '⚽', path: 'soccer/eng.league_cup', priority: 2 },
  { id: 'fra.coupe_de_france', sport: 'soccer', label: 'Copa de Francia', emoji: '⚽', path: 'soccer/fra.coupe_de_france', priority: 1 },
  { id: 'ger.dfb_pokal', sport: 'soccer', label: 'DFB-Pokal (ALE)', emoji: '⚽', path: 'soccer/ger.dfb_pokal', priority: 1 },
  { id: 'ita.coppa_italia', sport: 'soccer', label: 'Coppa Italia', emoji: '⚽', path: 'soccer/ita.coppa_italia', priority: 2 },
  { id: 'ned.cup', sport: 'soccer', label: 'Copa de Holanda', emoji: '⚽', path: 'soccer/ned.cup', priority: 1 },
  { id: 'por.cup', sport: 'soccer', label: 'Copa de Portugal', emoji: '⚽', path: 'soccer/por.cup', priority: 1 },
  { id: 'eng.1', sport: 'soccer', label: 'Premier League', emoji: '⚽', path: 'soccer/eng.1', priority: 1 },
  { id: 'eng.2', sport: 'soccer', label: 'Championship (ING)', emoji: '⚽', path: 'soccer/eng.2', priority: 2 },
  { id: 'eng.3', sport: 'soccer', label: 'League One (ING)', emoji: '⚽', path: 'soccer/eng.3', priority: 2 },
  { id: 'eng.4', sport: 'soccer', label: 'League Two (ING)', emoji: '⚽', path: 'soccer/eng.4', priority: 3 },
  { id: 'eng.5', sport: 'soccer', label: 'National League (ING)', emoji: '⚽', path: 'soccer/eng.5', priority: 3 },
  { id: 'eng.w.1', sport: 'soccer', label: 'WSL Femenil (ING)', emoji: '⚽', path: 'soccer/eng.w.1', priority: 2 },
  { id: 'esp.1', sport: 'soccer', label: 'LaLiga', emoji: '⚽', path: 'soccer/esp.1', priority: 1 },
  { id: 'esp.2', sport: 'soccer', label: 'LaLiga 2 (ESP)', emoji: '⚽', path: 'soccer/esp.2', priority: 2 },
  { id: 'esp.w.1', sport: 'soccer', label: 'Liga F Femenil (ESP)', emoji: '⚽', path: 'soccer/esp.w.1', priority: 2 },
  { id: 'ita.1', sport: 'soccer', label: 'Serie A', emoji: '⚽', path: 'soccer/ita.1', priority: 1 },
  { id: 'ita.2', sport: 'soccer', label: 'Serie B (ITA)', emoji: '⚽', path: 'soccer/ita.2', priority: 2 },
  { id: 'ger.1', sport: 'soccer', label: 'Bundesliga', emoji: '⚽', path: 'soccer/ger.1', priority: 1 },
  { id: 'ger.2', sport: 'soccer', label: '2. Bundesliga', emoji: '⚽', path: 'soccer/ger.2', priority: 2 },
  { id: 'ger.w.1', sport: 'soccer', label: 'Frauen-Bundesliga', emoji: '⚽', path: 'soccer/ger.w.1', priority: 2 },
  { id: 'fra.1', sport: 'soccer', label: 'Ligue 1', emoji: '⚽', path: 'soccer/fra.1', priority: 1 },
  { id: 'fra.2', sport: 'soccer', label: 'Ligue 2 (FRA)', emoji: '⚽', path: 'soccer/fra.2', priority: 2 },
  { id: 'fra.w.1', sport: 'soccer', label: 'Ligue 1 Femenil', emoji: '⚽', path: 'soccer/fra.w.1', priority: 2 },
  { id: 'ned.1', sport: 'soccer', label: 'Eredivisie', emoji: '⚽', path: 'soccer/ned.1', priority: 2 },
  { id: 'ned.2', sport: 'soccer', label: 'Eerste Divisie (HOL)', emoji: '⚽', path: 'soccer/ned.2', priority: 3 },
  { id: 'por.1', sport: 'soccer', label: 'Liga Portugal', emoji: '⚽', path: 'soccer/por.1', priority: 2 },
  { id: 'bra.2', sport: 'soccer', label: 'Série B Brasil', emoji: '⚽', path: 'soccer/bra.2', priority: 3 },
  { id: 'usa.nwsl', sport: 'soccer', label: 'NWSL Femenil (USA)', emoji: '⚽', path: 'soccer/usa.nwsl', priority: 2 },
  { id: 'bel.1', sport: 'soccer', label: 'Liga de Bélgica', emoji: '⚽', path: 'soccer/bel.1', priority: 2 },
  { id: 'sco.1', sport: 'soccer', label: 'Scottish Premiership', emoji: '⚽', path: 'soccer/sco.1', priority: 2 },
  { id: 'tur.1', sport: 'soccer', label: 'Süper Lig Turquía', emoji: '⚽', path: 'soccer/tur.1', priority: 2 },
  { id: 'gre.1', sport: 'soccer', label: 'Super League Grecia', emoji: '⚽', path: 'soccer/gre.1', priority: 2 },
  { id: 'arg.1', sport: 'soccer', label: 'Liga Argentina', emoji: '⚽', path: 'soccer/arg.1', priority: 2 },
  { id: 'arg.2', sport: 'soccer', label: 'Primera Nacional ARG', emoji: '⚽', path: 'soccer/arg.2', priority: 3 },
  { id: 'bra.1', sport: 'soccer', label: 'Brasileirão', emoji: '⚽', path: 'soccer/bra.1', priority: 2 },
  { id: 'col.1', sport: 'soccer', label: 'Liga Colombia', emoji: '⚽', path: 'soccer/col.1', priority: 2 },
  { id: 'chi.1', sport: 'soccer', label: 'Liga Chile', emoji: '⚽', path: 'soccer/chi.1', priority: 2 },
  { id: 'uru.1', sport: 'soccer', label: 'Liga Uruguay', emoji: '⚽', path: 'soccer/uru.1', priority: 2 },
  { id: 'ecu.1', sport: 'soccer', label: 'LigaPro Ecuador', emoji: '⚽', path: 'soccer/ecu.1', priority: 2 },
  { id: 'per.1', sport: 'soccer', label: 'Liga 1 Perú', emoji: '⚽', path: 'soccer/per.1', priority: 3 },
  { id: 'par.1', sport: 'soccer', label: 'Primera Paraguay', emoji: '⚽', path: 'soccer/par.1', priority: 3 },
  { id: 'bol.1', sport: 'soccer', label: 'Liga Bolivia (Altitud)', emoji: '⚽', path: 'soccer/bol.1', priority: 3 },
  { id: 'crc.1', sport: 'soccer', label: 'Liga Costa Rica', emoji: '⚽', path: 'soccer/crc.1', priority: 3 },
  { id: 'usa.1', sport: 'soccer', label: 'MLS', emoji: '⚽', path: 'soccer/usa.1', priority: 2 },
  // MIDDLE EAST, ASIA & OCEANIA (Saudi Pro League, AFC Champions, J-League, China, Australia, India)
  { id: 'ksa.1', sport: 'soccer', label: 'Saudi Pro League', emoji: '⚽', path: 'soccer/ksa.1', priority: 1 },
  { id: 'afc.champions', sport: 'soccer', label: 'AFC Champions Asia', emoji: '⚽', path: 'soccer/afc.champions', priority: 1 },
  { id: 'jpn.1', sport: 'soccer', label: 'J1 League Japón', emoji: '⚽', path: 'soccer/jpn.1', priority: 2 },
  { id: 'chn.1', sport: 'soccer', label: 'Superliga China', emoji: '⚽', path: 'soccer/chn.1', priority: 2 },
  { id: 'aus.1', sport: 'soccer', label: 'A-League Australia', emoji: '⚽', path: 'soccer/aus.1', priority: 2 },
  { id: 'ind.1', sport: 'soccer', label: 'Indian Super League', emoji: '⚽', path: 'soccer/ind.1', priority: 3 },
  // AFRICA (CAF Champions, CAF Confederación, AFCON, Premier Sudáfrica)
  { id: 'caf.champions', sport: 'soccer', label: 'CAF Champions África', emoji: '⚽', path: 'soccer/caf.champions', priority: 1 },
  { id: 'caf.confed', sport: 'soccer', label: 'CAF Confederación África', emoji: '⚽', path: 'soccer/caf.confed', priority: 2 },
  { id: 'caf.nations', sport: 'soccer', label: 'Copa Africana (AFCON)', emoji: '⚽', path: 'soccer/caf.nations', priority: 1 },
  { id: 'rsa.1', sport: 'soccer', label: 'Premier Sudáfrica', emoji: '⚽', path: 'soccer/rsa.1', priority: 2 },
  // EXTRA EUROPE (Switzerland, Austria, Denmark, Sweden, Norway)
  { id: 'sui.1', sport: 'soccer', label: 'Super League Suiza', emoji: '⚽', path: 'soccer/sui.1', priority: 2 },
  { id: 'aut.1', sport: 'soccer', label: 'Bundesliga Austria', emoji: '⚽', path: 'soccer/aut.1', priority: 2 },
  { id: 'den.1', sport: 'soccer', label: 'Superliga Dinamarca', emoji: '⚽', path: 'soccer/den.1', priority: 2 },
  { id: 'swe.1', sport: 'soccer', label: 'Allsvenskan Suecia', emoji: '⚽', path: 'soccer/swe.1', priority: 2 },
  { id: 'nor.1', sport: 'soccer', label: 'Eliteserien Noruega', emoji: '⚽', path: 'soccer/nor.1', priority: 2 },
  { id: 'cze.1', sport: 'soccer', label: 'Liga Checa', emoji: '⚽', path: 'soccer/cze.1', priority: 3 },
  { id: 'rou.1', sport: 'soccer', label: 'Liga 1 Rumania', emoji: '⚽', path: 'soccer/rou.1', priority: 3 },
  { id: 'isr.1', sport: 'soccer', label: 'Premier Israel', emoji: '⚽', path: 'soccer/isr.1', priority: 3 },
  { id: 'tha.1', sport: 'soccer', label: 'Thai League 1', emoji: '⚽', path: 'soccer/tha.1', priority: 3 },
  { id: 'arg.copa', sport: 'soccer', label: 'Copa Argentina', emoji: '⚽', path: 'soccer/arg.copa', priority: 2 },
  { id: 'esp.super_cup', sport: 'soccer', label: 'Supercopa España', emoji: '⚽', path: 'soccer/esp.super_cup', priority: 1 },
  { id: 'ita.super_cup', sport: 'soccer', label: 'Supercoppa Italia', emoji: '⚽', path: 'soccer/ita.super_cup', priority: 1 },
  { id: 'ger.super_cup', sport: 'soccer', label: 'Supercopa Alemania', emoji: '⚽', path: 'soccer/ger.super_cup', priority: 2 },
  { id: 'fra.super_cup', sport: 'soccer', label: 'Supercopa Francia', emoji: '⚽', path: 'soccer/fra.super_cup', priority: 2 },
  { id: 'uefa.nations', sport: 'soccer', label: 'UEFA Nations League', emoji: '⚽', path: 'soccer/uefa.nations', priority: 1 },
  { id: 'uefa.euro', sport: 'soccer', label: 'Eurocopa UEFA', emoji: '⚽', path: 'soccer/uefa.euro', priority: 1 },
  { id: 'fifa.world', sport: 'soccer', label: 'Copa Mundial FIFA', emoji: '⚽', path: 'soccer/fifa.world', priority: 1 },
  { id: 'fifa.cwc', sport: 'soccer', label: 'Copas FIFA', emoji: '⚽', path: 'soccer/fifa.cwc', priority: 1 },

  // BASKETBALL (NBA, WNBA, G League, FIBA, EuroLeague + Full Division I Men & Women)
  { id: 'nba', sport: 'nba', label: 'NBA', emoji: '🏀', path: 'basketball/nba', priority: 1 },
  { id: 'wnba', sport: 'nba', label: 'WNBA Femenil', emoji: '🏀', path: 'basketball/wnba', priority: 2 },
  { id: 'nba-development', sport: 'nba', label: 'NBA G League', emoji: '🏀', path: 'basketball/nba-development', priority: 2 },
  { id: 'fiba', sport: 'nba', label: 'FIBA Internacional', emoji: '🏀', path: 'basketball/fiba', priority: 2 },
  { id: 'euroleague', sport: 'euroleague', label: 'Euroliga (EuroLeague)', emoji: '🏀', path: 'euroleague/official', priority: 1 },
  { id: 'ncaab', sport: 'ncaab', label: 'NCAAB Universitario (D1)', emoji: '🎓', path: 'basketball/mens-college-basketball', priority: 1 },
  { id: 'ncaaw', sport: 'ncaaw', label: 'NCAAW Femenil (D1)', emoji: '🏀', path: 'basketball/womens-college-basketball', priority: 2 },

  // AMERICAN FOOTBALL (NFL, CFL, UFL + College Football Playoffs / Bowls)
  { id: 'nfl', sport: 'nfl', label: 'NFL', emoji: '🏈', path: 'football/nfl', priority: 1 },
  { id: 'cfl', sport: 'nfl', label: 'CFL Canadá', emoji: '🏈', path: 'football/cfl', priority: 2 },
  { id: 'ufl', sport: 'nfl', label: 'UFL Primavera', emoji: '🏈', path: 'football/ufl', priority: 2 },
  { id: 'ncaaf', sport: 'ncaaf', label: 'NCAAF College Bowls/CFP', emoji: '🏈', path: 'football/college-football', priority: 1 },

  // BASEBALL (MLB, Liga ARCO LMP, LIDOM, LVBP, LBPRC, Serie del Caribe, NCAA Baseball)
  { id: 'mlb', sport: 'mlb', label: 'MLB Béisbol', emoji: '⚾', path: 'baseball/mlb', priority: 2 },
  { id: 'lmp', sport: 'mlb', label: 'Liga ARCO MX (LMP)', emoji: '⚾', path: 'baseball/mexican-winter-league', priority: 1 },
  { id: 'lidom', sport: 'mlb', label: 'LIDOM Dominicana', emoji: '⚾', path: 'baseball/dominican-winter-league', priority: 2 },
  { id: 'lvbp', sport: 'mlb', label: 'LVBP Venezuela', emoji: '⚾', path: 'baseball/venezuelan-winter-league', priority: 2 },
  { id: 'lbprc', sport: 'mlb', label: 'LBPRC Puerto Rico', emoji: '⚾', path: 'baseball/puerto-rican-winter-league', priority: 2 },
  { id: 'caribbean', sport: 'mlb', label: 'Serie del Caribe', emoji: '⚾', path: 'baseball/caribbean-series', priority: 1 },
  { id: 'ncaa-baseball', sport: 'mlb', label: 'NCAA Béisbol', emoji: '⚾', path: 'baseball/college-baseball', priority: 2 },

  // HOCKEY (NHL + NCAA Men's & Women's)
  { id: 'nhl', sport: 'nhl', label: 'NHL Hockey', emoji: '🏒', path: 'hockey/nhl', priority: 1 },
  { id: 'ncaa-hockey', sport: 'nhl', label: 'NCAA Hockey Varonil', emoji: '🏒', path: 'hockey/mens-college-hockey', priority: 2 },
  { id: 'ncaa-whockey', sport: 'nhl', label: 'NCAA Hockey Femenil', emoji: '🏒', path: 'hockey/womens-college-hockey', priority: 3 },

  // MMA (UFC, PFL, Bellator)
  { id: 'ufc', sport: 'ufc', label: 'UFC / MMA', emoji: '🥊', path: 'mma/ufc', priority: 1 },
  { id: 'pfl', sport: 'ufc', label: 'PFL MMA', emoji: '🥊', path: 'mma/pfl', priority: 2 },
  { id: 'bellator', sport: 'ufc', label: 'Bellator MMA', emoji: '🥊', path: 'mma/bellator', priority: 2 },

  // RUGBY MUNDIAL (6 Ligas Oficiales)
  { id: 'rugby-6n', sport: 'rugby', label: 'Six Nations Rugby', emoji: '🏉', path: 'rugby/180659', priority: 1 },
  { id: 'rugby-prem', sport: 'rugby', label: 'Gallagher Premiership', emoji: '🏉', path: 'rugby/267979', priority: 1 },
  { id: 'rugby-urc', sport: 'rugby', label: 'United Rugby (URC)', emoji: '🏉', path: 'rugby/270557', priority: 1 },
  { id: 'rugby-cc', sport: 'rugby', label: 'Champions Cup Rugby', emoji: '🏉', path: 'rugby/271937', priority: 1 },
  { id: 'rugby-sr', sport: 'rugby', label: 'Super Rugby Pacific', emoji: '🏉', path: 'rugby/242041', priority: 2 },
  { id: 'rugby-int', sport: 'rugby', label: 'Test Internacional Rugby', emoji: '🏉', path: 'rugby/289234', priority: 1 },

  // VOLEIBOL & LACROSSE
  { id: 'vb-men', sport: 'volleyball', label: 'Voleibol Varonil NCAA', emoji: '🏐', path: 'volleyball/mens-college-volleyball', priority: 2 },
  { id: 'vb-women', sport: 'volleyball', label: 'Voleibol Femenil NCAA', emoji: '🏐', path: 'volleyball/womens-college-volleyball', priority: 2 },
  { id: 'lax-pll', sport: 'lacrosse', label: 'PLL Lacrosse', emoji: '🥍', path: 'lacrosse/pll', priority: 2 },
  { id: 'lax-nll', sport: 'lacrosse', label: 'NLL Lacrosse Indoor', emoji: '🥍', path: 'lacrosse/nll', priority: 2 },
];

// Human-readable names for extra global soccer leagues automatically discovered via soccer/all
const EXTRA_SOCCER_LABELS = {
  'eng.5': 'National League (ING)',
  'ned.2': 'Eerste Divisie (HOL)',
  'ned.w.1': 'Eredivisie Femenil',
  'sco.2': 'Championship Escocia',
  'esp.copa_de_la_reina': 'Copa de la Reina (ESP)',
  'caf.confed': 'CAF Confederación',
  'rsa.1': 'Premier Sudáfrica',
  'aus.w.1': 'A-League Femenil',
  'ind.1': 'Indian Super League',
  'ind.2': 'I-League India',
  'sui.1': 'Super League Suiza',
  'aut.1': 'Bundesliga Austria',
  'den.1': 'Superliga Dinamarca',
  'swe.1': 'Allsvenskan Suecia',
  'nor.1': 'Eliteserien Noruega',
  'uru.1': 'Primera Uruguay',
  'per.1': 'Liga 1 Perú',
  'ecu.1': 'LigaPro Ecuador',
  'par.1': 'Primera Paraguay',
  'afc.champions': 'AFC Champions',
  'fifa.friendly': 'Amistosos FIFA',
  'fifa.worldq': 'Eliminatorias FIFA',
  'eng.3': 'League One (ING)',
  'eng.4': 'League Two (ING)',
  'eng.5': 'National League (ING)',
  'sco.2': 'Championship Escocia',
  'nir.1': 'Premiership Irlanda N.',
  'wal.1': 'Cymru Premier (Gales)',
  'isr.1': 'Liga Premier Israel',
  'caf.nations': 'Copa Africana (AFCON)',
  'crc.1': 'Primera Costa Rica',
};

export function resolveSoccerLeagueMeta(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  const known = LEAGUES.find((l) => l.id === clean);
  if (known) return known;
  if (clean && EXTRA_SOCCER_LABELS[clean]) {
    return { id: clean, sport: 'soccer', label: EXTRA_SOCCER_LABELS[clean], emoji: '⚽', path: `soccer/${clean}`, priority: 3 };
  }
  if (clean && !clean.startsWith('uid_')) {
    const pretty = clean
      .replace(/[-._]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    const apiPath = clean.includes('.') ? `soccer/${clean}` : 'soccer/all';
    return { id: clean, sport: 'soccer', label: pretty, emoji: '⚽', path: apiPath, priority: 3 };
  }
  return { id: 'soccer.global', sport: 'soccer', label: 'Fútbol Mundial', emoji: '⚽', path: 'soccer/all', priority: 3 };
}

export const SPORT_META = {
  all: { label: 'Todos', emoji: '🌐' },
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

// Probability tiers (exact integer boundaries so 84.8% NEVER appears in 85%+ and 74.6% NEVER in 75%+)
export const TIERS = [
  { id: '90', min: 90, label: '90%+ Roca Suprema', short: '90%+', color: '#a855f7', bg: 'rgba(168, 85, 247, 0.16)', border: 'rgba(168, 85, 247, 0.45)' },
  { id: '85', min: 85, label: '85% Muy Sólido', short: '85%', color: '#10b981', bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.45)' },
  { id: '80', min: 80, label: '80% Fuerte', short: '80%', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)', border: 'rgba(56, 189, 248, 0.45)' },
  { id: '75', min: 75, label: '75% Límite Seguro', short: '75%', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)', border: 'rgba(245, 158, 11, 0.45)' },
  { id: '70', min: 70, label: '70% Solo Soñadora', short: '70%', color: '#fb923c', bg: 'rgba(251, 146, 60, 0.14)', border: 'rgba(251, 146, 60, 0.35)' },
  { id: 'trap', min: 0, label: 'Volado / Trampa (<70%)', short: 'TRAMPA', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(239, 68, 68, 0.35)' },
];

export function getTier(probPct) {
  for (const t of TIERS) {
    if (probPct >= t.min) return t;
  }
  return TIERS[TIERS.length - 1];
}

// Known high-altitude venues
export const HIGH_ALTITUDE_CITIES = {
  'la paz': 3640,
  'quito': 2850,
  'bogota': 2640,
  'bogotá': 2640,
  'toluca': 2660,
  'mexico city': 2240,
  'ciudad de mexico': 2240,
  'ciudad de méxico': 2240,
  'pachuca': 2430,
  'puebla': 2135,
  'guadalajara': 1566,
  'denver': 1609,
  'salt lake city': 1288,
  'provo': 1387,
  'boulder': 1655,
  'albuquerque': 1619,
  'colorado springs': 1839,
  'johannesburg': 1753,
  'madrid': 667,
  'gstaad': 1050,
  'kitzbuhel': 762,
};

export const INDOOR_SPORTS = new Set(['nba', 'euroleague', 'ncaab', 'ncaaw', 'nhl', 'ufc', 'volleyball']);

export function americanToDecimal(ml) {
  const n = Number(ml);
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 0) return +(1 + n / 100).toFixed(2);
  return +(1 + 100 / Math.abs(n)).toFixed(2);
}

// Upgraded V4: uses Power/Shin De-Vigging to avoid favorite-longshot bias!
export function vigFreeProbs(decA, decB, decDraw = null) {
  return powerVigFreeProbs(decA, decB, decDraw);
}

export function getDateYYYYMMDD(offsetDays = 0) {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 86400000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_CONFIG.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}${m}${d}`;
}

export function formatLocalTime(isoStr) {
  if (!isoStr) return 'Por confirmar';
  try {
    const d = new Date(isoStr);
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: APP_CONFIG.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return '--:--';
  }
}

export function formatLocalDateShort(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: APP_CONFIG.timezone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return '';
  }
}
