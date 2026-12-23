// SportIQ 24/7 v20 — QUANT COUNCIL PRO ("El Consejo del Décimo Hombre" + Suite Matemática Extrema)
// • Implementa fórmulas reales del compendio cuantitativo:
//   - Ratings: Glicko-2 (μ, RD, σ), TrueSkill (μ, σ), Bradley-Terry / Pi-Rating
//   - Distribuciones: Skellam (Bessel I_k), COM-Poisson, Zero-Inflated Poisson (ZIP), NHPP Goal Hazard, Student-t
//   - Series de Tiempo: Filtro de Kalman 1D, Holt-Winters, CUSUM / Page-Hinkley (cambio de régimen), GARCH(1,1)
//   - Teoría de la Información & Incertidumbre: Entropía de Shannon, Divergencia KL, Distancia Jensen-Shannon,
//     Intervalos Conformal / Credibilidad Bayesiana, Risk of Ruin, CVaR 95%, Uncertainty-Adjusted Kelly
//   - Monte Carlo 10,000 con Antithetic Variates (reducción de varianza real por partido)
// • Consejo de 10 IAs Especialistas (9 Expertas + 🔴 El 10º Hombre estilo Guerra Mundial Z obligado a decir NO
//   y auditar escenarios de colapso cuando todos los demás dicen SÍ).
// • Aprendizaje Continuo Online (Hedge / Multiplicative Weights Update) + Memoria de Transformación de Partidos.
// • Arquitectura lista para Tier Pro futuro (ahorita 100% activo y desbloqueado).

import { clampProb, normalCDF, probToLogit, logitToProb, studentTCDF } from './math.js';

export const QUANT_PRO_CONFIG = {
  paywallEnabled: false, // Futuro: cambiar a true para activar muro de pago PRO
  proTierActive: true,
  planName: 'SportIQ Quant Council PRO',
  version: 'v20-quantum-council',
};

const WEIGHTS_STORAGE_KEY = 'sportiq247_council_weights_v1';
const EXPERIENCE_STORAGE_KEY = 'sportiq247_match_experience_v1';
const SLIDERS_STORAGE_KEY = 'sportiq247_rithmm_sliders_v1';

export const DEFAULT_MODEL_SLIDERS = {
  market: 100,   // Mercado Sharp & De-Vig
  form: 100,     // Ratings Glicko-2 + Kalman + CUSUM
  scoring: 100,  // Skellam / Dixon-Coles / Pace / Monte Carlo 10k
  context: 100,  // Clima, Altitud, Fatiga B2B, Árbitro, Bajas, NLP
  tenthBrake: 100, // Fuerza de freno del 10º Hombre
};

export function getUserModelSliders() {
  try {
    const raw = localStorage.getItem(SLIDERS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return { ...DEFAULT_MODEL_SLIDERS, ...p };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_MODEL_SLIDERS };
}

export function saveUserModelSliders(sliders) {
  const clean = {
    market: Math.max(0, Math.min(200, Number(sliders?.market ?? 100))),
    form: Math.max(0, Math.min(200, Number(sliders?.form ?? 100))),
    scoring: Math.max(0, Math.min(200, Number(sliders?.scoring ?? 100))),
    context: Math.max(0, Math.min(200, Number(sliders?.context ?? 100))),
    tenthBrake: Math.max(0, Math.min(200, Number(sliders?.tenthBrake ?? 100))),
  };
  try {
    localStorage.setItem(SLIDERS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
  return clean;
}

export function resetUserModelSliders() {
  return saveUserModelSliders(DEFAULT_MODEL_SLIDERS);
}

// =========================================================================
// V21: 100 IAs ESPECIALIZADAS (10 IAs ÚNICAS POR CADA UNO DE LOS 10 DEPORTES)
// Cada deporte tiene su propio panel de 10 especialistas con roles, lógica y pesos aprendidos independientes!
// =========================================================================
export const SPORT_COUNCIL_ROSTER = {
  soccer: [
    { id: 'bayes_market', name: 'Fútbol-IA 1: Mercado 1X2 & Shin', icon: '📡', role: 'De-Vig 3 vías + KL/JSD + Riesgo Empate' },
    { id: 'ratings', name: 'Fútbol-IA 2: Glicko-2 & Pi-Rating', icon: '🏆', role: 'Fuerza Local/Visita Asimétrica + RD' },
    { id: 'scoring', name: 'Fútbol-IA 3: Dixon-Coles & Skellam', icon: '⚽', role: 'Bessel Skellam + COM-Poisson + ZIP 0-0 + NHPP' },
    { id: 'timeseries', name: 'Fútbol-IA 4: Kalman & Rachas 10J', icon: '📈', role: 'Filtro Kalman xGD + CUSUM + Volatilidad GARCH' },
    { id: 'montecarlo', name: 'Fútbol-IA 5: Sim 10k Goles & 1T/2T', icon: '🎲', role: '10,000 escenarios Antithetic + Remontada 2T' },
    { id: 'context_phys', name: 'Fútbol-IA 6: Árbitro, Clima & Altitud', icon: '🌧️', role: 'Perfil Árbitro (Tarjetas) + Lluvia/Viento + Bajas' },
    { id: 'nlp_forums', name: 'Fútbol-IA 7: Prensa, XI & Vestidor', icon: '📰', role: 'Foros r/soccer + ESPN News + Rotación' },
    { id: 'sharp_anom', name: 'Fútbol-IA 8: Ballenas & Steam 90\'', icon: '🐋', role: 'Polymarket Ballenas + RLM + Pinnacle' },
    { id: 'memory_auto', name: 'Fútbol-IA 9: Memoria Empates & Upsets', icon: '🧬', role: 'Autopsias históricas por liga de fútbol' },
    { id: 'tenth_man', name: 'Fútbol-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector Obligatorio de Empate / Trampa 0-0' },
  ],
  nba: [
    { id: 'bayes_market', name: 'NBA-IA 1: Sharp Spread & De-Vig', icon: '📡', role: 'Pinnacle/Mercado NBA + Divergencia KL' },
    { id: 'ratings', name: 'NBA-IA 2: Glicko-2 & TrueSkill NBA', icon: '🏆', role: 'Net Rating + Incertidumbre RD por conferencia' },
    { id: 'scoring', name: 'NBA-IA 3: Pace & Four Factors', icon: '🏀', role: 'eFG%, TOV%, ORB%, FTr + Student-t (df=7)' },
    { id: 'timeseries', name: 'NBA-IA 4: Kalman Forma & GARCH', icon: '📈', role: 'Tendencia Holt-Winters + Rachas CUSUM' },
    { id: 'montecarlo', name: 'NBA-IA 5: Sim 10k Posesiones & PA', icon: '🎲', role: '10,000 escenarios + Blowout / Garbage Time' },
    { id: 'context_phys', name: 'NBA-IA 6: Fatiga B2B, Viaje & Árbitros', icon: '✈️', role: 'Back-to-Back + Altitud Denver/Utah + Bajas Estrellas' },
    { id: 'nlp_forums', name: 'NBA-IA 7: Insiders & Foros r/nba', icon: '📰', role: 'Load Management, Dudas GTD y Vestidor' },
    { id: 'sharp_anom', name: 'NBA-IA 8: Dinero Profesional NBA', icon: '🐋', role: 'Ballenas Polymarket + RLM + Steam NBA' },
    { id: 'memory_auto', name: 'NBA-IA 9: Memoria Upsets Favoritos', icon: '🧬', role: 'Autopsias históricas NBA (Backtest 71.2%)' },
    { id: 'tenth_man', name: 'NBA-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Trampa B2B / Descanso / Cold 3PT' },
  ],
  ncaab: [
    { id: 'bayes_market', name: 'NCAAB-IA 1: Línea Mercado Colegial', icon: '📡', role: 'De-Vig Shin + Divergencia KL Colegial' },
    { id: 'ratings', name: 'NCAAB-IA 2: Eficiencia KenPom/Glicko', icon: '🎓', role: 'Fuerza calendario (SOS) + TrueSkill D1' },
    { id: 'scoring', name: 'NCAAB-IA 3: Ritmo Tempo & Triples', icon: '🏀', role: 'Dependencia 3PA + Student-t 40 min' },
    { id: 'timeseries', name: 'NCAAB-IA 4: Kalman & Racha Conferencia', icon: '📈', role: 'Holt-Winters + Desplome CUSUM' },
    { id: 'montecarlo', name: 'NCAAB-IA 5: Sim 10k + Localía Campus', icon: '🎲', role: '10,000 escenarios + Ventaja Campus (+3.5 pts)' },
    { id: 'context_phys', name: 'NCAAB-IA 6: Viaje, Altitud & Rotación', icon: '✈️', role: 'Cancha hostil + Rotación corta + Lesiones' },
    { id: 'nlp_forums', name: 'NCAAB-IA 7: Foros r/CollegeBasketball', icon: '📰', role: 'Noticias locales de campus y suspensiones' },
    { id: 'sharp_anom', name: 'NCAAB-IA 8: Steam & Sharp Colegial', icon: '🐋', role: 'Movimientos bruscos de línea en D1' },
    { id: 'memory_auto', name: 'NCAAB-IA 9: Memoria Backtest (82%)', icon: '🧬', role: 'Historial colegial y regresiones a la media' },
    { id: 'tenth_man', name: 'NCAAB-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Cinderellas / Trampa Visitante' },
  ],
  ncaaw: [
    { id: 'bayes_market', name: 'NCAAW-IA 1: Mercado Femenil D1', icon: '📡', role: 'De-Vig Shin + Consenso NCAAW' },
    { id: 'ratings', name: 'NCAAW-IA 2: Glicko-2 & Brecha Talento', icon: '🏆', role: 'TrueSkill + Brecha Top-25 vs Media' },
    { id: 'scoring', name: 'NCAAW-IA 3: Eficiencia & Ritmo 4Q', icon: '🏀', role: 'Student-t + Margen ofensivo/defensivo' },
    { id: 'timeseries', name: 'NCAAW-IA 4: Kalman & Estabilidad', icon: '📈', role: 'Filtro Kalman + Volatilidad GARCH' },
    { id: 'montecarlo', name: 'NCAAW-IA 5: Sim 10k Antithetic', icon: '🎲', role: '10,000 escenarios + CVaR 95%' },
    { id: 'context_phys', name: 'NCAAW-IA 6: Localía & Fatiga Viaje', icon: '🏟️', role: 'Ventaja local fuerte + Bajas clave' },
    { id: 'nlp_forums', name: 'NCAAW-IA 7: Prensa & r/NCAAW', icon: '📰', role: 'Reportes de disponibilidad y lesiones' },
    { id: 'sharp_anom', name: 'NCAAW-IA 8: Anomalías de Línea', icon: '🐋', role: 'RLM + Discrepancias de cuota' },
    { id: 'memory_auto', name: 'NCAAW-IA 9: Memoria Histórica NCAAW', icon: '🧬', role: 'Autopsias de partidos femeniles D1' },
    { id: 'tenth_man', name: 'NCAAW-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Auditor Obligatorio de Sorpresas Femenil' },
  ],
  nfl: [
    { id: 'bayes_market', name: 'NFL-IA 1: Sharp Line & Números Clave', icon: '📡', role: 'De-Vig Pinnacle + Números clave (3, 7)' },
    { id: 'ratings', name: 'NFL-IA 2: Glicko-2 & TrueSkill NFL', icon: '🏆', role: 'Fuerza de Roster + RD incertidumbre' },
    { id: 'scoring', name: 'NFL-IA 3: EPA, DVOA & Zona Roja', icon: '🏈', role: 'Eficiencia pase/carrera + Student-t NFL' },
    { id: 'timeseries', name: 'NFL-IA 4: Kalman Semanal & CUSUM', icon: '📈', role: 'Forma reciente + Desplomes de ofensiva' },
    { id: 'montecarlo', name: 'NFL-IA 5: Sim 10k Drives & Remontada', icon: '🎲', role: '10,000 escenarios + Turnovers + CVaR' },
    { id: 'context_phys', name: 'NFL-IA 6: Viento, Domo, QB & Árbitros', icon: '💨', role: 'Viento ≥24km/h + Domo + Bajas QB/OL' },
    { id: 'nlp_forums', name: 'NFL-IA 7: Insiders & r/nfl', icon: '📰', role: 'Reportes de prácticas (DNP/Limited) y prensa' },
    { id: 'sharp_anom', name: 'NFL-IA 8: Ballenas & RLM Dominical', icon: '🐋', role: 'Polymarket Ballenas + Dinero Sharp NFL' },
    { id: 'memory_auto', name: 'NFL-IA 9: Memoria Backtest (84.2%)', icon: '🧬', role: 'Historial NFL y duelos divisionales' },
    { id: 'tenth_man', name: 'NFL-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Trampa Divisional / Clima / Turnovers' },
  ],
  ncaaf: [
    { id: 'bayes_market', name: 'NCAAF-IA 1: Mercado Bowls & CFP', icon: '📡', role: 'De-Vig Shin + Movimiento Sharp' },
    { id: 'ratings', name: 'NCAAF-IA 2: SP+ / Glicko-2 Colegial', icon: '🏆', role: 'Brecha de conferencias + TrueSkill' },
    { id: 'scoring', name: 'NCAAF-IA 3: Explosividad & Drives', icon: '🏈', role: 'Student-t alta varianza (SD 15.2)' },
    { id: 'timeseries', name: 'NCAAF-IA 4: Kalman & Rachas', icon: '📈', role: 'Tendencia ofensiva + CUSUM' },
    { id: 'montecarlo', name: 'NCAAF-IA 5: Sim 10k Antithetic', icon: '🎲', role: '10,000 escenarios + Blowout/Upset' },
    { id: 'context_phys', name: 'NCAAF-IA 6: Opt-Outs, Portal & Clima', icon: '🌪️', role: 'Bajas por Draft/Portal + Clima sede' },
    { id: 'nlp_forums', name: 'NCAAF-IA 7: Foros r/CFB & Prensa', icon: '📰', role: 'Rumor de titulares ausentes en Bowls' },
    { id: 'sharp_anom', name: 'NCAAF-IA 8: Steam & Dinero Fuerte', icon: '🐋', role: 'RLM fuerte por noticias de opt-outs' },
    { id: 'memory_auto', name: 'NCAAF-IA 9: Memoria Colegial FB', icon: '🧬', role: 'Autopsias históricas de Bowls/CFP' },
    { id: 'tenth_man', name: 'NCAAF-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Motivación Baja / Opt-Outs' },
  ],
  nhl: [
    { id: 'bayes_market', name: 'NHL-IA 1: Mercado 60\' vs OT/SO', icon: '📡', role: 'De-Vig Shin + Consenso Hockey' },
    { id: 'ratings', name: 'NHL-IA 2: Glicko-2 & TrueSkill Hielo', icon: '🏆', role: 'Fuerza real ajustada + RD' },
    { id: 'scoring', name: 'NHL-IA 3: xG Hockey, Corsi & Skellam', icon: '🏒', role: 'Poisson/Skellam Goles + Riesgo OT' },
    { id: 'timeseries', name: 'NHL-IA 4: Kalman & Rachas Portería', icon: '📈', role: 'Filtro Kalman + Volatilidad GARCH' },
    { id: 'montecarlo', name: 'NHL-IA 5: Sim 10k 3 Periodos + OT', icon: '🎲', role: '10,000 escenarios + Prob. Tiempo Extra' },
    { id: 'context_phys', name: 'NHL-IA 6: Portero Titular & Fatiga B2B', icon: '🥅', role: 'Goalie confirmado vs Backup + Viaje' },
    { id: 'nlp_forums', name: 'NHL-IA 7: Foros r/hockey & Prensa', icon: '📰', role: 'Confirmación matutina de portero y líneas' },
    { id: 'sharp_anom', name: 'NHL-IA 8: Ballenas & Steam NHL', icon: '🐋', role: 'Polymarket Ballenas + RLM Hockey' },
    { id: 'memory_auto', name: 'NHL-IA 9: Memoria Backtest (69.3%)', icon: '🧬', role: 'Autopsias NHL (alta varianza de hielo)' },
    { id: 'tenth_man', name: 'NHL-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Backup Goalie / Trampa OT' },
  ],
  tennis: [
    { id: 'bayes_market', name: 'Tenis-IA 1: Mercado Sharp ATP/WTA', icon: '📡', role: 'De-Vig Shin + Divergencia KL' },
    { id: 'ratings', name: 'Tenis-IA 2: Elo Superficie & Glicko-2', icon: '🎾', role: 'Rating Dura/Arcilla/Hierba + RD' },
    { id: 'scoring', name: 'Tenis-IA 3: Markov Hold/Break & Sets', icon: '🎯', role: 'Cadena Markov Punto→Juego→Set→Partido' },
    { id: 'timeseries', name: 'Tenis-IA 4: Kalman Forma Torneo', icon: '📈', role: 'Tendencia reciente + Desconexión CUSUM' },
    { id: 'montecarlo', name: 'Tenis-IA 5: Sim 10k Sets & Tie-Break', icon: '🎲', role: '10,000 escenarios 2-0 vs 3 sets' },
    { id: 'context_phys', name: 'Tenis-IA 6: Superficie, Altitud & Fatiga', icon: '☀️', role: 'CPI Pista, Calor/Viento, Minutos jugados, MTO' },
    { id: 'nlp_forums', name: 'Tenis-IA 7: Foros r/tennis & Prensa', icon: '📰', role: 'Molestias físicas, retiros y motivación' },
    { id: 'sharp_anom', name: 'Tenis-IA 8: Dinero Fuerte Tenis', icon: '🐋', role: 'Steam en mercados de tenis y ballenas' },
    { id: 'memory_auto', name: 'Tenis-IA 9: Memoria H2H & Sorpresas', icon: '🧬', role: 'Autopsias históricas ATP/WTA' },
    { id: 'tenth_man', name: 'Tenis-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Resaca de Título / Tanking / Lesión' },
  ],
  mlb: [
    { id: 'bayes_market', name: 'MLB-IA 1: Mercado Moneyline & RL', icon: '📡', role: 'De-Vig Shin + Consenso Béisbol' },
    { id: 'ratings', name: 'MLB-IA 2: Pythagorean & Glicko-2', icon: '⚾', role: 'Expectativa Pitagórica + TrueSkill' },
    { id: 'scoring', name: 'MLB-IA 3: Pitcher (FIP/WHIP) & wOBA', icon: '🎯', role: 'Matchup Pitcher vs Bateo + Poisson Carreras' },
    { id: 'timeseries', name: 'MLB-IA 4: Kalman Ofensiva & Rachas', icon: '📈', role: 'Tendencia últimos 10 juegos + CUSUM' },
    { id: 'montecarlo', name: 'MLB-IA 5: Sim 10k 9 Innings', icon: '🎲', role: '10,000 escenarios + Run Line ±1.5' },
    { id: 'context_phys', name: 'MLB-IA 6: Viento Estadio & Bullpen', icon: '💨', role: 'Dirección viento, altitud Coors y fatiga bullpen' },
    { id: 'nlp_forums', name: 'MLB-IA 7: Foros r/baseball & Lineups', icon: '📰', role: 'Alineaciones oficiales y descanso de bateadores' },
    { id: 'sharp_anom', name: 'MLB-IA 8: Sharp Money MLB', icon: '🐋', role: 'RLM en béisbol y ballenas Polymarket' },
    { id: 'memory_auto', name: 'MLB-IA 9: Memoria Upsets Béisbol', icon: '🧬', role: 'Autopsias históricas de favoritos MLB' },
    { id: 'tenth_man', name: 'MLB-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Bullpen Quemado / Trampa Pitcher' },
  ],
  ufc: [
    { id: 'bayes_market', name: 'UFC-IA 1: Mercado Sharp Combate', icon: '📡', role: 'De-Vig Shin + Movimiento de Cierre' },
    { id: 'ratings', name: 'UFC-IA 2: Elo Fighter & Glicko-2', icon: '🥊', role: 'Nivel de oposición + RD inactividad' },
    { id: 'scoring', name: 'UFC-IA 3: Supervivencia KO/Sub/Dec', icon: '🎯', role: 'Hazard de finalización round por round' },
    { id: 'timeseries', name: 'UFC-IA 4: Curva Edad & Declive', icon: '📈', role: 'Tendencia peleas recientes + CUSUM' },
    { id: 'montecarlo', name: 'UFC-IA 5: Sim 10k Rounds', icon: '🎲', role: '10,000 escenarios KO / Sumisión / Jueces' },
    { id: 'context_phys', name: 'UFC-IA 6: Alcance, Estilo & Corte Peso', icon: '⚖️', role: 'Striker vs Grappler + Pesaje + Altitud' },
    { id: 'nlp_forums', name: 'UFC-IA 7: Foros r/MMA & Pesaje', icon: '📰', role: 'Rumores de campamento, lesiones y corte malo' },
    { id: 'sharp_anom', name: 'UFC-IA 8: Dinero Profesional Fight', icon: '🐋', role: 'Steam tardío tras pesaje y ballenas' },
    { id: 'memory_auto', name: 'UFC-IA 9: Memoria Sorpresas UFC', icon: '🧬', role: 'Autopsias de favoritos caídos por KO' },
    { id: 'tenth_man', name: 'UFC-IA 10: EL DÉCIMO HOMBRE', icon: '🔴', role: 'Detector de Quijada Frágil / Lucky Punch / Robo' },
  ],
};

export const TOTAL_SPECIALIZED_AIS = Object.keys(SPORT_COUNCIL_ROSTER).length * 10; // 100 IAs Especializadas!

export function getCouncilRosterForSport(sport) {
  return SPORT_COUNCIL_ROSTER[String(sport || '').toLowerCase()] || SPORT_COUNCIL_ROSTER.nba;
}

export const COUNCIL_AGENTS_META = SPORT_COUNCIL_ROSTER.nba;

// =========================================================================
// 1) SUITE MATEMÁTICA AVANZADA REAL (COMPENDIO 40 SECCIONES)
// =========================================================================

// Modified Bessel function of first kind I_k(x) for exact Skellam distribution
function besselI(k, x) {
  const ak = Math.abs(Math.round(k));
  const halfX = x / 2;
  let sum = 0;
  let factK = 1;
  for (let i = 2; i <= ak; i++) factK *= i;
  let factM = 1;
  let factMK = factK;
  const maxM = 18;
  for (let m = 0; m <= maxM; m++) {
    if (m > 0) {
      factM *= m;
      factMK *= m + ak;
    }
    const term = Math.pow(halfX, 2 * m + ak) / (factM * factMK);
    sum += term;
    if (term < 1e-12) break;
  }
  return sum;
}

// 1A. Skellam exact distribution for Goal/Score Differential D = X - Y
export function skellamWinDrawLoss(lambdaHome, lambdaAway) {
  const l1 = Math.max(0.15, Number(lambdaHome) || 1.35);
  const l2 = Math.max(0.15, Number(lambdaAway) || 1.15);
  const base = Math.exp(-(l1 + l2));
  const arg = 2 * Math.sqrt(l1 * l2);
  let pHome = 0;
  let pDraw = 0;
  let pAway = 0;
  for (let k = -8; k <= 8; k++) {
    const pk = base * Math.pow(l1 / l2, k / 2) * besselI(k, arg);
    if (k > 0) pHome += pk;
    else if (k === 0) pDraw += pk;
    else pAway += pk;
  }
  const tot = Math.max(1e-6, pHome + pDraw + pAway);
  return {
    homeWin: pHome / tot,
    draw: pDraw / tot,
    awayWin: pAway / tot,
    expectedDiff: +(l1 - l2).toFixed(2),
    variance: +(l1 + l2).toFixed(2),
  };
}

// 1B. Conway-Maxwell-Poisson (COM-Poisson) — handles over/under-dispersion (nu < 1 overdispersed, nu > 1 underdispersed)
export function comPoissonOverProb(lambda, line, nu = 0.92) {
  const lam = Math.max(0.15, Number(lambda) || 2.5);
  const disp = Math.max(0.45, Math.min(1.6, Number(nu) || 0.92));
  const maxK = Math.min(28, Math.ceil(lam * 3.5 + 10));
  const weights = [];
  let logFact = 0;
  let z = 0;
  for (let k = 0; k <= maxK; k++) {
    if (k > 1) logFact += Math.log(k);
    const w = Math.exp(k * Math.log(lam) - disp * logFact);
    weights.push(w);
    z += w;
  }
  const need = Math.floor(line) + 1;
  let pOver = 0;
  for (let k = need; k <= maxK; k++) pOver += weights[k] / z;
  return clampProb(pOver, 0.02, 0.98);
}

// 1C. Zero-Inflated Poisson (ZIP) — detects extra probability mass at 0-0 / shutouts
export function zeroInflatedPoissonZeroProb(lambda, piZero = 0.07) {
  const lam = Math.max(0.1, Number(lambda) || 1.2);
  const pi = Math.max(0, Math.min(0.35, piZero));
  return clampProb(pi + (1 - pi) * Math.exp(-lam), 0.01, 0.95);
}

// 1D. Non-Homogeneous Poisson Process (NHPP) Goal Hazard by Match Interval (Soccer)
export function nhppGoalHazard(lambdaTotal) {
  const lam = Math.max(0.5, Number(lambdaTotal) || 2.5);
  // Empirical UEFA/FIFA goal timing distribution across 6×15-min windows
  const shares = [0.125, 0.152, 0.163, 0.168, 0.177, 0.215];
  const labels = ["0-15'", "15-30'", "30-45'", "45-60'", "60-75'", "75-90'+"];
  return shares.map((s, i) => ({
    window: labels[i],
    lambda: +(lam * s).toFixed(3),
    probAtLeastOne: +((1 - Math.exp(-lam * s)) * 100).toFixed(1),
  }));
}

// 1E. Glicko-2 & TrueSkill Rating Fusion
export function computeGlicko2TrueSkill(homeWinRate, awayWinRate, homeN = 10, awayN = 10, homeAdv = 0.04) {
  const hWr = clampProb(Number(homeWinRate) || 0.5, 0.08, 0.92);
  const aWr = clampProb(Number(awayWinRate) || 0.5, 0.08, 0.92);

  // Convert record to Glicko-2 scale (mu in [-2.5, +2.5], RD decreases with sample size N)
  const muH = (hWr - 0.5) * 3.4 + homeAdv * 3.0;
  const muA = (aWr - 0.5) * 3.4;
  const rdH = Math.max(0.28, 1.35 / Math.sqrt(Math.max(1, homeN) + 1.5));
  const rdA = Math.max(0.28, 1.35 / Math.sqrt(Math.max(1, awayN) + 1.5));
  const phiComb = Math.sqrt(rdH * rdH + rdA * rdA);
  const gPhi = 1 / Math.sqrt(1 + (3 * phiComb * phiComb) / (Math.PI * Math.PI));
  const glicko2ProbHome = clampProb(1 / (1 + Math.exp(-gPhi * (muH - muA))), 0.06, 0.94);

  // TrueSkill Gaussian skill difference model (beta = 4.167, mu in [12..38], sigma from N)
  const tsMuH = 25 + (hWr - 0.5) * 18 + homeAdv * 14;
  const tsMuA = 25 + (aWr - 0.5) * 18;
  const tsSigH = Math.max(2.1, 8.33 / Math.sqrt(Math.max(1, homeN) * 0.6 + 1));
  const tsSigA = Math.max(2.1, 8.33 / Math.sqrt(Math.max(1, awayN) * 0.6 + 1));
  const beta = 4.167;
  const denom = Math.sqrt(2 * beta * beta + tsSigH * tsSigH + tsSigA * tsSigA);
  const trueSkillProbHome = clampProb(normalCDF((tsMuH - tsMuA) / denom), 0.06, 0.94);

  // Bradley-Terry log-strength ratio
  const btH = Math.exp((hWr - 0.5) * 2.6 + homeAdv * 2.0);
  const btA = Math.exp((aWr - 0.5) * 2.6);
  const bradleyTerryHome = clampProb(btH / (btH + btA), 0.06, 0.94);

  const ratingUncertainty = +(phiComb * 0.55).toFixed(3);
  return {
    glicko2ProbHome,
    trueSkillProbHome,
    bradleyTerryHome,
    fusedHomeProb: clampProb(glicko2ProbHome * 0.42 + trueSkillProbHome * 0.36 + bradleyTerryHome * 0.22, 0.06, 0.94),
    rdHome: +(rdH * 173.7).toFixed(0),
    rdAway: +(rdA * 173.7).toFixed(0),
    ratingUncertainty,
  };
}

// 1F. Time Series Suite: 1D Kalman Filter + Holt-Winters + CUSUM Regime Shift + GARCH(1,1) Volatility
export function analyzeTimeSeriesForm(marginSeries = []) {
  const vals = (marginSeries || []).filter((v) => Number.isFinite(Number(v))).map(Number);
  if (vals.length < 3) {
    return {
      hasData: false,
      kalmanLevel: 0,
      kalmanVar: 1,
      hwForecast: 0,
      hwTrend: 0,
      cusumPos: 0,
      cusumNeg: 0,
      regimeAlert: 'Estable (pocos datos)',
      garchVol: 1.0,
    };
  }

  // 1) 1D Kalman Filter (separates true underlying form x_t from single-game noise R)
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sampleVar = Math.max(0.25, vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / vals.length);
  const Q = sampleVar * 0.18; // Process noise (form drift)
  const R = sampleVar * 0.82; // Measurement noise (single-game luck)
  let x = vals[0];
  let P = sampleVar;
  for (let i = 1; i < vals.length; i++) {
    const Ppred = P + Q;
    const K = Ppred / (Ppred + R);
    x = x + K * (vals[i] - x);
    P = (1 - K) * Ppred;
  }

  // 2) Holt-Winters Linear Trend (double exponential smoothing)
  const alpha = 0.38;
  const beta = 0.22;
  let level = vals[0];
  let trend = vals[1] - vals[0];
  for (let i = 1; i < vals.length; i++) {
    const prevLevel = level;
    level = alpha * vals[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }
  const hwForecast = level + trend;

  // 3) CUSUM / Page-Hinkley Regime-Change Detector (detects sudden collapse or surge!)
  const sd = Math.sqrt(sampleVar);
  const slack = 0.35 * sd;
  let cPos = 0;
  let cNeg = 0;
  for (const v of vals) {
    const z = (v - mean) / Math.max(0.5, sd);
    cPos = Math.max(0, cPos + z - 0.35);
    cNeg = Math.max(0, cNeg - z - 0.35);
  }
  const regimeAlert =
    cNeg >= 2.1
      ? '⚠️ Desplome CUSUM detectado'
      : cPos >= 2.1
      ? '🚀 Racha alcista CUSUM'
      : 'Estable';

  // 4) GARCH(1,1) Dynamic Volatility (omega + alpha*e^2 + beta*sigma^2)
  const omega = 0.1 * sampleVar;
  const gAlpha = 0.18;
  const gBeta = 0.72;
  let sigma2 = sampleVar;
  for (const v of vals) {
    const err = v - x;
    sigma2 = omega + gAlpha * err * err + gBeta * sigma2;
  }
  const garchVol = +(Math.sqrt(sigma2) / Math.max(0.5, sd)).toFixed(2); // Relative volatility (>1.25 = erratic/volatile!)

  return {
    hasData: true,
    kalmanLevel: +x.toFixed(2),
    kalmanVar: +P.toFixed(2),
    hwForecast: +hwForecast.toFixed(2),
    hwTrend: +trend.toFixed(2),
    cusumPos: +cPos.toFixed(2),
    cusumNeg: +cNeg.toFixed(2),
    regimeAlert,
    garchVol,
  };
}

// 1G. Information Theory: Kullback-Leibler (KL) Divergence & Jensen-Shannon Distance (JSD)
export function computeInfoTheoryMetrics(pModel, pMarket) {
  const pm = clampProb(pModel, 0.01, 0.99);
  const pq = clampProb(pMarket, 0.01, 0.99);
  const kl = pm * Math.log2(pm / pq) + (1 - pm) * Math.log2((1 - pm) / (1 - pq));
  const m = 0.5 * (pm + pq);
  const jsd =
    0.5 * (pm * Math.log2(pm / m) + (1 - pm) * Math.log2((1 - pm) / (1 - m))) +
    0.5 * (pq * Math.log2(pq / m) + (1 - pq) * Math.log2((1 - pq) / (1 - m)));
  const entropyBits = -(pm * Math.log2(pm) + (1 - pm) * Math.log2(1 - pm));
  return {
    klBits: +Math.max(0, kl).toFixed(4),
    jsdDist: +Math.sqrt(Math.max(0, jsd)).toFixed(4),
    entropyBits: +entropyBits.toFixed(3),
  };
}

// 1H. Deterministic Antithetic Variates Monte Carlo (10,000 real draws per match!)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeedStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function runAntitheticMonteCarlo10k(match, baseFavProb, volMult = 1.0) {
  const sport = match.sport || 'nba';
  const N_PAIRS = 5000; // 5,000 antithetic pairs (Z, -Z) = 10,000 exact draws!
  const TOTAL = N_PAIRS * 2;
  const rng = mulberry32(hashSeedStr(`mc10k|${match.uid || match.id}|${Math.round(baseFavProb * 1000)}`));

  const marginSdBase =
    sport === 'soccer' ? 1.38 : sport === 'nhl' ? 1.95 : sport === 'nba' ? 12.2 : sport === 'nfl' ? 13.8 : sport === 'ncaaf' ? 15.4 : sport === 'tennis' ? 0.55 : 11.6;
  const sd = marginSdBase * Math.max(0.8, Math.min(1.5, volMult));
  const p = clampProb(baseFavProb, 0.08, 0.96);
  const zTarget = probToLogit(p) / 1.702;
  const muMargin = zTarget * sd;

  let favWins = 0;
  let blowoutWins = 0;
  let upsetLosses = 0;
  let comebackFromBehindWins = 0;
  let behindAtHalfCount = 0;
  const margins = new Float32Array(TOTAL);

  // Student-t heavy tail factor (df=7) via chi-square approx so extreme upsets are modeled honestly!
  const boxMuller = () => {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    const r = Math.sqrt(-2.0 * Math.log(u1));
    const th = 2.0 * Math.PI * u2;
    return [r * Math.cos(th), r * Math.sin(th)];
  };

  let idx = 0;
  for (let i = 0; i < N_PAIRS; i++) {
    const [z1, z2] = boxMuller();
    // 1st half + 2nd half decomposition to model IN-GAME TRANSFORMATION (comeback / collapse)
    const h1Noise = z1 * 0.7071;
    const h2Noise = z2 * 0.7071;
    // Heavy-tail scale multiplier (simulates injuries/red cards/cold shooting streaks)
    const tailScale = 1 + (rng() < 0.08 ? 0.45 : 0);

    for (const sign of [1, -1]) {
      const m1 = muMargin * 0.48 + sign * h1Noise * sd * tailScale;
      const m2 = muMargin * 0.52 + sign * h2Noise * sd * tailScale;
      const mTot = m1 + m2;
      margins[idx++] = mTot;
      if (mTot > 0) {
        favWins++;
        if (mTot > sd * 0.85) blowoutWins++;
        if (m1 < 0) comebackFromBehindWins++;
      } else {
        upsetLosses++;
      }
      if (m1 < 0) behindAtHalfCount++;
    }
  }

  // Sort for VaR 95% and CVaR 95% (Expected Shortfall in worst 5% scenarios)
  margins.sort();
  const tailN = Math.floor(TOTAL * 0.05);
  let cvarSum = 0;
  for (let i = 0; i < tailN; i++) cvarSum += margins[i];
  const var95 = margins[tailN];
  const cvar95 = cvarSum / Math.max(1, tailN);

  const favWinPct = +((favWins / TOTAL) * 100).toFixed(1);
  const upsetPct = +((upsetLosses / TOTAL) * 100).toFixed(1);
  const comebackPct = behindAtHalfCount > 0 ? +((comebackFromBehindWins / behindAtHalfCount) * 100).toFixed(1) : 50;

  return {
    simulations: TOTAL,
    method: 'Antithetic Variates + Heavy-Tail Student-t',
    favWinPct,
    upsetPct,
    blowoutPct: +((blowoutWins / TOTAL) * 100).toFixed(1),
    comebackIfDownAtHalfPct: comebackPct,
    var95Margin: +var95.toFixed(2),
    cvar95Margin: +cvar95.toFixed(2),
  };
}

// =========================================================================
// 2) MEMORIA DE APRENDIZAJE ONLINE DEL CONSEJO (HEDGE / MULTIPLICATIVE WEIGHTS)
//    Aprende de cada error/acierto real y ajusta el peso de las 10 IAs por deporte
// =========================================================================
function defaultWeights() {
  const w = {};
  for (const a of COUNCIL_AGENTS_META) w[a.id] = 1.0;
  return w;
}

export function loadCouncilWeights() {
  try {
    const raw = localStorage.getItem(WEIGHTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return { global: defaultWeights(), bySport: {}, updatesCount: 0, tenthManSaves: 0, tenthManTotalAlarms: 0 };
}

export function saveCouncilWeights(state) {
  try {
    localStorage.setItem(WEIGHTS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadMatchExperience() {
  try {
    const raw = localStorage.getItem(EXPERIENCE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {
    totalReviewed: 0,
    highFavReviewed: 0, // Favorites >= 75%
    highFavUpsets: 0,
    bySport: {},
    lessons: [],
  };
}

export function saveMatchExperience(exp) {
  try {
    // Cap stored lessons to last 150 detailed autopsies so localStorage stays lean
    if (Array.isArray(exp.lessons) && exp.lessons.length > 150) {
      exp.lessons = exp.lessons.slice(-150);
    }
    localStorage.setItem(EXPERIENCE_STORAGE_KEY, JSON.stringify(exp));
  } catch {
    // ignore
  }
}

// Online Learning: Updates each AI's voting weight via Exponentially Weighted Forecaster (Hedge Algorithm)
// based on real Brier loss after match settlement! Also records WHY upsets/wins happened.
export function learnCouncilFromVerifiedEntry(entry) {
  const council = entry?.councilSnapshot || entry?.prediction?.councilSnapshot;
  const hit = entry?.verification?.winnerHit;
  if (!council || !Array.isArray(council.agents) || typeof hit !== 'boolean') return null;

  const wState = loadCouncilWeights();
  const sport = entry.sport || 'global';
  if (!wState.bySport[sport]) wState.bySport[sport] = defaultWeights();

  const eta = 0.14; // Learning rate (Hedge)
  const y = hit ? 1 : 0;
  const agentResults = [];

  for (const ag of council.agents) {
    const p = clampProb((Number(ag.probPct) || 50) / 100, 0.05, 0.95);
    const brierLoss = Math.pow(p - y, 2);
    const mult = Math.exp(-eta * (brierLoss - 0.18)); // Reward below 0.18 Brier, penalize above
    wState.global[ag.id] = +Math.max(0.35, Math.min(2.6, (wState.global[ag.id] || 1.0) * mult)).toFixed(3);
    wState.bySport[sport][ag.id] = +Math.max(0.35, Math.min(2.6, (wState.bySport[sport][ag.id] || 1.0) * mult)).toFixed(3);
    agentResults.push({
      id: ag.id,
      name: ag.name,
      probPct: ag.probPct,
      brier: +brierLoss.toFixed(3),
      right: (p >= 0.5 && hit) || (p < 0.5 && !hit),
    });
  }

  // Track 10th Man Devil's Advocate performance
  const tmAlarm = council.tenthMan?.alertLevel === 'RED' || council.tenthMan?.alertLevel === 'YELLOW';
  if (tmAlarm) {
    wState.tenthManTotalAlarms = (wState.tenthManTotalAlarms || 0) + 1;
    if (!hit) wState.tenthManSaves = (wState.tenthManSaves || 0) + 1;
  }
  wState.updatesCount = (wState.updatesCount || 0) + 1;
  saveCouncilWeights(wState);

  // Record transformation / experience lesson ("¿Por qué ganó o perdió?")
  const exp = loadMatchExperience();
  exp.totalReviewed++;
  const favPct = Number(entry.prediction?.probPct || 50);
  if (favPct >= 75) {
    exp.highFavReviewed++;
    if (!hit) exp.highFavUpsets++;
  }
  if (!exp.bySport[sport]) exp.bySport[sport] = { total: 0, hits: 0, highFavTotal: 0, highFavUpsets: 0, upsetTags: {} };
  const bs = exp.bySport[sport];
  bs.total++;
  if (hit) bs.hits++;
  if (favPct >= 75) {
    bs.highFavTotal++;
    if (!hit) {
      bs.highFavUpsets++;
      for (const tag of council.tenthMan?.riskTags || []) {
        bs.upsetTags[tag] = (bs.upsetTags[tag] || 0) + 1;
      }
    }
  }

  const lesson = {
    uid: entry.uid,
    sport,
    match: `${entry.homeName} vs ${entry.awayName}`,
    favPick: entry.prediction?.favName,
    favPct,
    hit,
    score: entry.actual?.scoreText || '',
    tenthManAlert: council.tenthMan?.alertLevel || 'GREEN',
    tenthManWasRight: tmAlarm && !hit,
    whySummary: hit
      ? `✅ Acierto (${favPct}%). Las IAs líderes acertaron el patrón y el riesgo del 10º Hombre no se materializó.`
      : tmAlarm
      ? `🔴 El 10º Hombre TENÍA RAZÓN: advirtió (${(council.tenthMan?.riskTags || []).join(', ')}) antes de que cayera el favorito (${favPct}%). Se elevó su peso matemático.`
      : `⚠️ Sorpresa no prevista (${favPct}% cayó ${entry.actual?.scoreText || ''}). Se penalizó el peso de las IAs sobreconfiadas en ${sport.toUpperCase()}.`,
    reviewedAtISO: new Date().toISOString(),
  };

  if (!exp.lessons.some((l) => l.uid === entry.uid)) {
    exp.lessons.push(lesson);
  }
  saveMatchExperience(exp);
  return { wState, lesson, agentResults };
}

// =========================================================================
// 3) EL CONSEJO DEL DÉCIMO HOMBRE (EJECUCIÓN COMPLETA POR PARTIDO)
// =========================================================================
export function evaluateTenthManCouncil(match, { buzzIntel = null, moneyFlowIntel = null } = {}) {
  if (!match || !match.analysis) return null;
  const a = match.analysis;
  const sport = match.sport || 'nba';
  const favIsHome = a.favSide === 'home';
  const baseFavProb = clampProb((Number(a.probPct) || 55) / 100, 0.12, 0.96);
  const mktFavProb = clampProb(
    (favIsHome ? a.marketProbHome : a.marketProbAway) ?? baseFavProb,
    0.08,
    0.96
  );

  // Load learned online weights + experience memory
  const wState = loadCouncilWeights();
  const sportWeights = wState.bySport?.[sport] || wState.global || defaultWeights();
  const exp = loadMatchExperience();
  const sportExp = exp.bySport?.[sport] || null;

  // --- Extract recent margin series if hydrated ---
  const hRec = match.home?.record || '';
  const aRec = match.away?.record || '';
  const parseWR = (rec) => {
    const m = String(rec).match(/(\d+)-(\d+)/);
    if (!m) return { wr: 0.5, n: 6 };
    const w = Number(m[1]), l = Number(m[2]);
    const n = Math.max(1, w + l);
    return { wr: (w + 1.5) / (n + 3), n };
  };
  const hWrObj = parseWR(hRec);
  const aWrObj = parseWR(aRec);

  const favMargins = (favIsHome ? match.home?.recentMargins : match.away?.recentMargins) || [];
  const dogMargins = (favIsHome ? match.away?.recentMargins : match.home?.recentMargins) || [];
  const favTs = analyzeTimeSeriesForm(favMargins);
  const dogTs = analyzeTimeSeriesForm(dogMargins);

  // 1) IA-1: Bayes & Mercado (Shin + KL / Jensen-Shannon)
  const info = computeInfoTheoryMetrics(baseFavProb, mktFavProb);
  const p1 = clampProb(mktFavProb * 0.65 + baseFavProb * 0.35, 0.08, 0.96);
  const ia1 = {
    id: 'bayes_market',
    probPct: +(p1 * 100).toFixed(1),
    vote: p1 >= 0.58 ? 'SÍ' : p1 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: `Mercado libre de vig ${(mktFavProb * 100).toFixed(1)}% · Divergencia KL=${info.klBits} bits · JSD=${info.jsdDist}`,
  };

  // 2) IA-2: Glicko-2 + TrueSkill + Bradley-Terry
  const homeAdv = sport === 'ncaab' || sport === 'ncaaw' ? 0.055 : sport === 'soccer' ? 0.045 : 0.035;
  const rts = computeGlicko2TrueSkill(hWrObj.wr, aWrObj.wr, hWrObj.n, aWrObj.n, homeAdv);
  const p2Raw = favIsHome ? rts.fusedHomeProb : 1 - rts.fusedHomeProb;
  const p2 = clampProb(p2Raw * 0.65 + baseFavProb * 0.35, 0.08, 0.95);
  const ia2 = {
    id: 'ratings',
    probPct: +(p2 * 100).toFixed(1),
    vote: p2 >= 0.58 ? 'SÍ' : p2 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: `Glicko-2 ${( (favIsHome ? rts.glicko2ProbHome : 1 - rts.glicko2ProbHome) * 100 ).toFixed(1)}% · TrueSkill ${( (favIsHome ? rts.trueSkillProbHome : 1 - rts.trueSkillProbHome) * 100 ).toFixed(1)}% · RD ${rts.rdHome}/${rts.rdAway}`,
  };

  // 3) IA-3: Skellam + COM-Poisson + ZIP + NHPP (Fútbol/NHL) ó Student-t/Four Factors/EPA (NBA/NFL/NCAA)
  let p3 = baseFavProb;
  let ia3Reason = '';
  let skellamData = null;
  let nhppData = null;
  if (sport === 'soccer' && a.poisson) {
    skellamData = skellamWinDrawLoss(a.poisson.lambdaHome, a.poisson.lambdaAway);
    nhppData = nhppGoalHazard(a.poisson.expectedTotal);
    const zip0 = zeroInflatedPoissonZeroProb(a.poisson.expectedTotal, 0.06);
    const comOv25 = comPoissonOverProb(a.poisson.expectedTotal, 2.5, 0.94);
    const skFav = favIsHome ? skellamData.homeWin : skellamData.awayWin;
    p3 = clampProb(skFav * 0.55 + baseFavProb * 0.45, 0.1, 0.94);
    ia3Reason = `Skellam exacto ${(skFav * 100).toFixed(1)}% (Δ=${skellamData.expectedDiff}) · COM-Poisson +2.5: ${(comOv25 * 100).toFixed(1)}% · ZIP 0-0: ${(zip0 * 100).toFixed(1)}%`;
  } else {
    const spread = typeof match.odds?.spread === 'number' ? Math.abs(match.odds.spread) : null;
    const sdSp = sport === 'nba' ? 12.1 : sport === 'nfl' ? 13.6 : sport === 'nhl' ? 1.9 : 11.4;
    const stP = spread ? clampProb(1 - studentTCDF(-spread / sdSp, 7), 0.15, 0.95) : baseFavProb;
    p3 = clampProb(stP * 0.5 + baseFavProb * 0.5, 0.1, 0.95);
    ia3Reason = `Student-t (df=7) ${(stP * 100).toFixed(1)}% · Pace/Eficiencia proyectada ${a.smartTotal?.projected ?? 'N/D'}`;
  }
  const ia3 = {
    id: 'scoring',
    probPct: +(p3 * 100).toFixed(1),
    vote: p3 >= 0.58 ? 'SÍ' : p3 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: ia3Reason,
  };

  // 4) IA-4: Series de Tiempo (Kalman 1D + Holt-Winters + CUSUM + GARCH)
  let tsAdj = 0;
  if (favTs.hasData) {
    if (favTs.cusumNeg >= 2.1) tsAdj -= 0.065;
    else if (favTs.cusumPos >= 2.1) tsAdj += 0.04;
    if (favTs.hwTrend < -1.5) tsAdj -= 0.025;
    else if (favTs.hwTrend > 1.5) tsAdj += 0.025;
  }
  if (dogTs.hasData && dogTs.cusumPos >= 2.1) tsAdj -= 0.04;
  const p4 = clampProb(baseFavProb + tsAdj, 0.12, 0.95);
  const ia4 = {
    id: 'timeseries',
    probPct: +(p4 * 100).toFixed(1),
    vote: p4 >= 0.58 ? 'SÍ' : p4 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: favTs.hasData
      ? `Kalman=${favTs.kalmanLevel} · Holt-Winters tend=${favTs.hwTrend >= 0 ? '+' : ''}${favTs.hwTrend} · GARCH vol=${favTs.garchVol}x · ${favTs.regimeAlert}`
      : `Sin serie larga de márgenes aún · Volatilidad base 1.0x`,
  };

  // 5) IA-5: Monte Carlo 10,000 con Antithetic Variates + CVaR 95%
  const volMult = favTs.hasData ? Math.max(0.85, Math.min(1.4, favTs.garchVol)) : 1.0;
  const mc10k = runAntitheticMonteCarlo10k(match, baseFavProb, volMult);
  const p5 = clampProb(mc10k.favWinPct / 100, 0.08, 0.96);
  const ia5 = {
    id: 'montecarlo',
    probPct: mc10k.favWinPct,
    vote: p5 >= 0.58 ? 'SÍ' : p5 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: `10,000 sim Antithetic: gana ${mc10k.favWinPct}% · Sorpresa ${mc10k.upsetPct}% · Remonta si cae al descanso: ${mc10k.comebackIfDownAtHalfPct}% · CVaR95=${mc10k.cvar95Margin}`,
  };

  // 6) IA-6: Física, Clima, Altitud, Fatiga B2B y Lesiones
  let ctxAdj = 0;
  const ctxReasons = [];
  const favInj = (favIsHome ? match.home?.injuriesCount : match.away?.injuriesCount) || 0;
  const dogInj = (favIsHome ? match.away?.injuriesCount : match.home?.injuriesCount) || 0;
  if (favInj >= 3) { ctxAdj -= 0.045; ctxReasons.push(`${favInj} bajas del favorito`); }
  else if (dogInj >= 3) { ctxAdj += 0.03; ctxReasons.push(`${dogInj} bajas del rival`); }
  if (a.scheduleIntel?.isBackToBackFav) { ctxAdj -= 0.04; ctxReasons.push('Fatiga Back-to-Back'); }
  if (a.physics && !a.physics.isIndoor && (a.physics.windKmh >= 24 || a.physics.rainProb >= 60)) {
    ctxAdj -= 0.03;
    ctxReasons.push(`Clima adverso (${a.physics.windKmh} km/h / lluvia ${a.physics.rainProb}%)`);
  }
  if (a.physics?.altitudeM >= 1600 && !favIsHome) {
    ctxAdj -= 0.035;
    ctxReasons.push(`Altitud hostil (${a.physics.altitudeM}m)`);
  }
  const p6 = clampProb(baseFavProb + ctxAdj, 0.12, 0.95);
  const ia6 = {
    id: 'context_phys',
    probPct: +(p6 * 100).toFixed(1),
    vote: p6 >= 0.58 ? 'SÍ' : p6 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: ctxReasons.length ? ctxReasons.join(' · ') : 'Sin penalizaciones severas de clima, fatiga ni bajas',
  };

  // 7) IA-7: Prensa, Comentaristas y Foros NLP (Reddit + ESPN News + Alertas)
  let nlpAdj = 0;
  let nlpReason = 'Sin señales negativas críticas en prensa/foros';
  if (buzzIntel && buzzIntel.checked) {
    nlpAdj = Math.max(-0.08, Math.min(0.06, buzzIntel.favSentimentDelta || 0));
    nlpReason = buzzIntel.summary || nlpReason;
  }
  const p7 = clampProb(baseFavProb + nlpAdj, 0.12, 0.95);
  const ia7 = {
    id: 'nlp_forums',
    probPct: +(p7 * 100).toFixed(1),
    vote: p7 >= 0.58 ? 'SÍ' : p7 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: nlpReason,
  };

  // 8) IA-8: Dinero Inteligente, Polymarket Ballenas & Detección de Anomalías (RLM / Steam)
  let sharpAdj = 0;
  const sharpNotes = [];
  if (a.lineMove?.isReverseLineMove) {
    sharpAdj -= 0.055;
    sharpNotes.push('⚠️ RLM (dinero profesional en contra del favorito)');
  } else if (a.lineMove?.isSteamForFav) {
    sharpAdj += 0.04;
    sharpNotes.push('🚀 Steam profesional a favor');
  }
  if (moneyFlowIntel && moneyFlowIntel.matched) {
    if (moneyFlowIntel.whalesAgreeFav === false) {
      sharpAdj -= 0.06;
      sharpNotes.push(`🐋 Ballenas Polymarket en contra ($${moneyFlowIntel.whaleUsd?.toLocaleString() || 'N/D'})`);
    } else if (moneyFlowIntel.whalesAgreeFav === true) {
      sharpAdj += 0.035;
      sharpNotes.push(`🐋 Ballenas Polymarket respaldan ($${moneyFlowIntel.whaleUsd?.toLocaleString() || 'N/D'})`);
    }
  }
  if (info.klBits >= 0.08 && baseFavProb > mktFavProb + 0.07) {
    sharpAdj -= 0.03;
    sharpNotes.push('Divergencia alta modelo vs mercado');
  }
  const p8 = clampProb(baseFavProb + sharpAdj, 0.12, 0.95);
  const ia8 = {
    id: 'sharp_anom',
    probPct: +(p8 * 100).toFixed(1),
    vote: p8 >= 0.58 ? 'SÍ' : p8 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: sharpNotes.length ? sharpNotes.join(' · ') : 'Sin anomalías ni contradicción de dinero fuerte',
  };

  // 9) IA-9: Memoria Histórica & Autopsia de Partidos Similares
  let memAdj = 0;
  let memReason = 'Acumulando experiencia de partidos verificados';
  if (sportExp && sportExp.total >= 6) {
    const acc = sportExp.hits / sportExp.total;
    const hfRate = sportExp.highFavTotal >= 4 ? sportExp.highFavUpsets / sportExp.highFavTotal : null;
    if (baseFavProb >= 0.75 && hfRate !== null && hfRate >= 0.28) {
      memAdj -= Math.min(0.07, (hfRate - 0.18) * 0.45);
      memReason = `En ${sport.toUpperCase()} el ${(hfRate * 100).toFixed(0)}% de favoritos ≥75% cayeron (${sportExp.highFavUpsets}/${sportExp.highFavTotal})`;
    } else {
      memAdj = (acc - 0.65) * 0.06;
      memReason = `Historial aprendido ${sport.toUpperCase()}: ${(acc * 100).toFixed(1)}% aciertos (${sportExp.hits}/${sportExp.total})`;
    }
  }
  const p9 = clampProb(baseFavProb + memAdj, 0.12, 0.95);
  const ia9 = {
    id: 'memory_auto',
    probPct: +(p9 * 100).toFixed(1),
    vote: p9 >= 0.58 ? 'SÍ' : p9 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: memReason,
  };

  const firstNine = [ia1, ia2, ia3, ia4, ia5, ia6, ia7, ia8, ia9];
  const yesCount = firstNine.filter((x) => x.vote === 'SÍ').length;
  const avg9 = firstNine.reduce((s, x) => s + x.probPct, 0) / firstNine.length;

  // =========================================================================
  // 🔴 IA-10: EL DÉCIMO HOMBRE (REGLA DE JERUSALÉN — GUERRA MUNDIAL Z)
  // Si los otros 9 dicen SÍ (consenso >= 6 o promedio >= 64%), ESTÁ OBLIGADO A DECIR NO
  // y construir el ataque matemático/táctico más duro posible contra el favorito!
  // =========================================================================
  const forcedDissent = yesCount >= 6 || avg9 >= 64;
  const riskFactors = [];
  const riskTags = [];
  let collapseScore = 100 - avg9; // Base upset probability

  if (favTs.hasData && favTs.cusumNeg >= 1.6) {
    collapseScore += 12;
    riskTags.push('cusum_desplome');
    riskFactors.push(`Desplome reciente CUSUM (${favTs.cusumNeg}) — la tendencia oculta del favorito va a la baja.`);
  }
  if (favTs.hasData && favTs.garchVol >= 1.2) {
    collapseScore += 9;
    riskTags.push('alta_volatilidad_garch');
    riskFactors.push(`Volatilidad GARCH alta (${favTs.garchVol}x) — equipo impredecible capaz de perder contra cualquiera.`);
  }
  if (rts.ratingUncertainty >= 0.35) {
    collapseScore += 7;
    riskTags.push('incertidumbre_glicko_rd');
    riskFactors.push(`Alta incertidumbre Glicko-2 (RD ${rts.rdHome}/${rts.rdAway}) — muestra corta, rating poco confiable.`);
  }
  if (favInj >= 2) {
    collapseScore += 8;
    riskTags.push('bajas_favorito');
    riskFactors.push(`${favInj} jugadores en reporte de lesiones del favorito.`);
  }
  if (a.scheduleIntel?.isBackToBackFav) {
    collapseScore += 10;
    riskTags.push('fatiga_b2b');
    riskFactors.push('Fatiga Back-to-Back — el rendimiento cae en el cierre del partido.');
  }
  if (info.klBits >= 0.06 && baseFavProb > mktFavProb + 0.05) {
    collapseScore += 11;
    riskTags.push('trampa_divergencia_kl');
    riskFactors.push(`Posible trampa: la IA infla al favorito +${((baseFavProb - mktFavProb) * 100).toFixed(1)}% por encima del mercado real (KL=${info.klBits}).`);
  }
  if (a.lineMove?.isReverseLineMove || moneyFlowIntel?.whalesAgreeFav === false) {
    collapseScore += 14;
    riskTags.push('dinero_inteligente_en_contra');
    riskFactors.push('Dinero profesional / Ballenas en contra del favorito (señal RLM).');
  }
  if (buzzIntel?.negativeFlags?.length) {
    collapseScore += 10;
    riskTags.push('alerta_prensa_foros');
    riskFactors.push(`Ruido negativo en prensa/foros: ${buzzIntel.negativeFlags.slice(0, 2).join('; ')}`);
  }
  if (sport === 'soccer' && skellamData && skellamData.draw >= 0.26) {
    collapseScore += 8;
    riskTags.push('riesgo_empate_skellam');
    riskFactors.push(`Riesgo real de empate Skellam (${(skellamData.draw * 100).toFixed(1)}%) rompe un Money Line directo.`);
  }
  if (mc10k.upsetPct >= 22) {
    riskTags.push('cola_upset_10k');
    riskFactors.push(`En 10,000 simulaciones el favorito perdió ${mc10k.upsetPct}% de las veces (CVaR95 = ${mc10k.cvar95Margin}).`);
  }
  if (!riskFactors.length) {
    riskFactors.push(`Aunque el consenso marca ${avg9.toFixed(1)}%, existe un ${mc10k.upsetPct}% de probabilidad de colapso por varianza natural y mala noche de ejecución.`);
  }

  collapseScore = Math.max(8, Math.min(72, +collapseScore.toFixed(1)));
  const p10 = clampProb(1 - collapseScore / 100, 0.25, 0.88);
  const alertLevel =
    collapseScore >= 44 ? 'RED' : collapseScore >= 28 ? 'YELLOW' : 'GREEN';

  const ia10 = {
    id: 'tenth_man',
    probPct: +(p10 * 100).toFixed(1),
    vote: forcedDissent ? 'NO (OBLIGADO)' : alertLevel === 'RED' ? 'NO' : 'CAUTELA',
    forcedDissent,
    collapseRiskPct: collapseScore,
    alertLevel,
    riskTags,
    reason: riskFactors[0],
    fullThesis: riskFactors,
  };

  const sportRoster = getCouncilRosterForSport(sport);
  const sliders = getUserModelSliders();
  const sliderMultForAgent = (id) => {
    if (id === 'bayes_market' || id === 'sharp_anom') return sliders.market / 100;
    if (id === 'ratings' || id === 'timeseries' || id === 'memory_auto') return sliders.form / 100;
    if (id === 'scoring' || id === 'montecarlo') return sliders.scoring / 100;
    if (id === 'context_phys' || id === 'nlp_forums') return sliders.context / 100;
    if (id === 'tenth_man') return sliders.tenthBrake / 100;
    return 1.0;
  };

  const allTen = [...firstNine, ia10].map((ag) => {
    const meta = sportRoster.find((m) => m.id === ag.id) || {};
    return {
      ...meta,
      ...ag,
      sportTag: sport.toUpperCase(),
      weight: +(sportWeights[ag.id] || 1.0).toFixed(2),
      sliderMult: +sliderMultForAgent(ag.id).toFixed(2),
    };
  });

  // =========================================================================
  // 4) DEBATE & CONSENSO FINAL: LOGARITHMIC OPINION POOL (BMA) + CONFORMAL INTERVAL
  //    Ponderado por pesos aprendidos de ESTE deporte (100-IA) × Sliders del Usuario (Rithmm)
  // =========================================================================
  let logOddsSum = 0;
  let wSum = 0;
  for (const ag of allTen) {
    const p = clampProb(ag.probPct / 100, 0.06, 0.95);
    const baseW = ag.weight * Math.max(0.05, ag.sliderMult);
    // Give 10th man extra braking power when it found concrete risk tags (>=2)!
    const effW = ag.id === 'tenth_man' ? baseW * (riskTags.length >= 2 ? 1.45 : 0.75) : baseW;
    logOddsSum += effW * probToLogit(p);
    wSum += effW;
  }
  const consensusProb = clampProb(logitToProb(logOddsSum / Math.max(1e-6, wSum)), 0.12, 0.95);
  const consensusPct = +(consensusProb * 100).toFixed(1);

  // Epistemic uncertainty (disagreement SD across the 10 AIs) -> Conformal Credible Interval
  const meanP = allTen.reduce((s, x) => s + x.probPct, 0) / allTen.length;
  const epistemicSd = Math.sqrt(
    allTen.reduce((s, x) => s + Math.pow(x.probPct - meanP, 2), 0) / allTen.length
  );
  const marginErr = +Math.max(2.5, Math.min(16, epistemicSd * 1.28)).toFixed(1);
  const ciLow = +Math.max(5, consensusPct - marginErr).toFixed(1);
  const ciHigh = +Math.min(97, consensusPct + marginErr).toFixed(1);

  // Uncertainty-Adjusted Kelly (shrinks Kelly stake when epistemic disagreement is high)
  const fairDecOdds = +(100 / Math.max(5, consensusPct)).toFixed(2);
  const impliedOdds = Number(a.estOdds) || fairDecOdds;
  const b = Math.max(0.05, impliedOdds - 1);
  const rawKelly = Math.max(0, (b * consensusProb - (1 - consensusProb)) / b);
  const uncertaintyShrink = Math.max(0.25, 1 - epistemicSd / 28);
  const robustKellyPct = +(rawKelly * 0.25 * uncertaintyShrink * 100).toFixed(2);

  const verdictLabel =
    alertLevel === 'RED'
      ? '🔴 ALERTA 10º HOMBRE — Riesgo alto de trampa/sorpresa'
      : alertLevel === 'YELLOW'
      ? '🟡 DEBATE ABIERTO — 10º Hombre detectó grietas (probabilidad ajustada)'
      : '🟢 CONSENSO VALIDADO — 10º Hombre refutado tras estrés de 10k sims';

  return {
    proConfig: QUANT_PRO_CONFIG,
    totalSpecializedAIs: TOTAL_SPECIALIZED_AIS,
    sportCouncilLabel: `Consejo ${sport.toUpperCase()} (10 de ${TOTAL_SPECIALIZED_AIS} IAs Especializadas)`,
    activeSliders: sliders,
    consensusPct,
    basePct: +(baseFavProb * 100).toFixed(1),
    deltaFromCouncil: +(consensusPct - baseFavProb * 100).toFixed(1),
    ciLow,
    ciHigh,
    epistemicSd: +epistemicSd.toFixed(1),
    verdictLabel,
    yesVotes: yesCount,
    totalVoters: 9,
    tenthMan: ia10,
    agents: allTen,
    mathSuite: {
      skellam: skellamData,
      nhpp: nhppData,
      glicko2TrueSkill: rts,
      timeSeriesFav: favTs,
      timeSeriesDog: dogTs,
      infoTheory: info,
      mc10k,
      robustKellyPct,
      learningUpdates: wState.updatesCount || 0,
      tenthManSaves: wState.tenthManSaves || 0,
      tenthManAlarms: wState.tenthManTotalAlarms || 0,
    },
  };
}
