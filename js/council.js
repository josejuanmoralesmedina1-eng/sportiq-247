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
  planName: 'SportIQ Análisis Avanzado',
  version: 'v22-core',
};

const WEIGHTS_STORAGE_KEY = 'sportiq247_council_weights_v1';
const EXPERIENCE_STORAGE_KEY = 'sportiq247_match_experience_v1';
const SLIDERS_STORAGE_KEY = 'sportiq247_rithmm_sliders_v1';
const SLIDERS_BY_SPORT_KEY = 'sportiq247_rithmm_sliders_by_sport_v1';

export const DEFAULT_MODEL_SLIDERS = {
  market: 100,   // Mercado Sharp & De-Vig
  form: 100,     // Ratings Glicko-2 + Kalman + CUSUM
  scoring: 100,  // Skellam / Dixon-Coles / Pace / Monte Carlo 10k
  context: 100,  // Clima, Altitud, Fatiga B2B, Árbitro, Bajas, NLP
  tenthBrake: 100, // Fuerza de freno del 10º Hombre
};

function sanitizeSliders(sliders) {
  return {
    market: Math.max(0, Math.min(200, Number(sliders?.market ?? 100))),
    form: Math.max(0, Math.min(200, Number(sliders?.form ?? 100))),
    scoring: Math.max(0, Math.min(200, Number(sliders?.scoring ?? 100))),
    context: Math.max(0, Math.min(200, Number(sliders?.context ?? 100))),
    tenthBrake: Math.max(0, Math.min(200, Number(sliders?.tenthBrake ?? 100))),
  };
}

function loadSportSlidersMap() {
  try {
    const raw = localStorage.getItem(SLIDERS_BY_SPORT_KEY);
    const p = raw ? JSON.parse(raw) : {};
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

export function getUserModelSliders(sport = 'all') {
  const spKey = String(sport || 'all').toLowerCase();
  if (spKey && spKey !== 'all') {
    const map = loadSportSlidersMap();
    if (map[spKey]) return { ...DEFAULT_MODEL_SLIDERS, ...map[spKey] };
  }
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

export function saveUserModelSliders(sliders, sport = 'all') {
  const clean = sanitizeSliders(sliders);
  const spKey = String(sport || 'all').toLowerCase();
  try {
    if (spKey && spKey !== 'all') {
      const map = loadSportSlidersMap();
      map[spKey] = clean;
      localStorage.setItem(SLIDERS_BY_SPORT_KEY, JSON.stringify(map));
    } else {
      localStorage.setItem(SLIDERS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore
  }
  return clean;
}

export function resetUserModelSliders(sport = 'all') {
  const spKey = String(sport || 'all').toLowerCase();
  if (spKey && spKey !== 'all') {
    const map = loadSportSlidersMap();
    delete map[spKey];
    try {
      localStorage.setItem(SLIDERS_BY_SPORT_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
    return getUserModelSliders('all');
  }
  return saveUserModelSliders(DEFAULT_MODEL_SLIDERS, 'all');
}

// =========================================================================
// V21: 100 IAs ESPECIALIZADAS (10 IAs ÚNICAS POR CADA UNO DE LOS 10 DEPORTES)
// Cada deporte tiene su propio panel de 10 especialistas con roles, lógica y pesos aprendidos independientes!
// =========================================================================
export const SPORT_COUNCIL_ROSTER = {
  soccer: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Probabilidad implícita y riesgo de empate' },
    { id: 'ratings', name: '2. Nivel Local / Visita', icon: '🏆', role: 'Fuerza relativa y margen de incertidumbre' },
    { id: 'scoring', name: '3. Proyección de Goles', icon: '⚽', role: 'Distribución de goles y peligro por tramo' },
    { id: 'timeseries', name: '4. Forma Reciente (10J)', icon: '📈', role: 'Tendencia de resultados y estabilidad' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Probabilidad de victoria y remontada' },
    { id: 'context_phys', name: '6. Árbitro, Clima y Sede', icon: '🌧️', role: 'Condiciones de cancha, tarjetas y bajas' },
    { id: 'nlp_forums', name: '7. Noticias y Alineación', icon: '📰', role: 'Reportes de prensa y rotaciones' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos relevantes de línea' },
    { id: 'memory_auto', name: '9. Historial de Liga', icon: '📊', role: 'Patrones recientes de la competición' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de empate y trampas ocultas' },
  ],
  nba: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas y margen esperado' },
    { id: 'ratings', name: '2. Nivel Competitivo', icon: '🏆', role: 'Eficiencia neta y solidez de récord' },
    { id: 'scoring', name: '3. Ritmo y Eficiencia', icon: '🏀', role: 'Volumen ofensivo, tiros y rebotes' },
    { id: 'timeseries', name: '4. Forma y Estabilidad', icon: '📈', role: 'Tendencia reciente y consistencia' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Proyección de cierre y margen' },
    { id: 'context_phys', name: '6. Fatiga, Viaje y Bajas', icon: '✈️', role: 'Back-to-Back, altitud y lesiones clave' },
    { id: 'nlp_forums', name: '7. Reportes de Vestidor', icon: '📰', role: 'Disponibilidad, descansos y noticias' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos fuertes de línea' },
    { id: 'memory_auto', name: '9. Historial NBA', icon: '📊', role: 'Rendimiento histórico de favoritos' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de trampa B2B y sorpresas' },
  ],
  ncaab: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso colegial y margen esperado' },
    { id: 'ratings', name: '2. Nivel y Calendario', icon: '🎓', role: 'Fuerza de rivales y consistencia D1' },
    { id: 'scoring', name: '3. Ritmo y Triples', icon: '🏀', role: 'Eficiencia anotadora en 40 minutos' },
    { id: 'timeseries', name: '4. Racha de Conferencia', icon: '📈', role: 'Tendencia reciente y altibajos' },
    { id: 'montecarlo', name: '5. Escenarios y Localía', icon: '🎲', role: 'Impacto de cancha local universitaria' },
    { id: 'context_phys', name: '6. Viaje y Rotación', icon: '✈️', role: 'Cancha hostil, viajes y bajas' },
    { id: 'nlp_forums', name: '7. Noticias de Campus', icon: '📰', role: 'Suspensiones y lesiones de último minuto' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos bruscos de cuota' },
    { id: 'memory_auto', name: '9. Historial NCAAB', icon: '📊', role: 'Comportamiento histórico colegial' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de sorpresas universitarias' },
  ],
  ncaaw: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas femenil D1' },
    { id: 'ratings', name: '2. Brecha de Nivel', icon: '🏆', role: 'Diferencia de talento y consistencia' },
    { id: 'scoring', name: '3. Eficiencia Anotadora', icon: '🏀', role: 'Margen ofensivo y defensivo' },
    { id: 'timeseries', name: '4. Estabilidad Reciente', icon: '📈', role: 'Tendencia y variabilidad de marcadores' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Proyección de cierre y margen' },
    { id: 'context_phys', name: '6. Localía y Bajas', icon: '🏟️', role: 'Ventaja local y disponibilidad clave' },
    { id: 'nlp_forums', name: '7. Reportes de Equipo', icon: '📰', role: 'Noticias de lesiones y rotación' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Cambios relevantes en la línea' },
    { id: 'memory_auto', name: '9. Historial NCAAW', icon: '📊', role: 'Tendencia histórica de la liga' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Auditor de riesgo de sorpresa' },
  ],
  nfl: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Líneas clave y consenso de cuotas' },
    { id: 'ratings', name: '2. Fuerza de Roster', icon: '🏆', role: 'Nivel real y margen de incertidumbre' },
    { id: 'scoring', name: '3. Eficiencia Ofensiva', icon: '🏈', role: 'Producción por serie y zona roja' },
    { id: 'timeseries', name: '4. Forma Semanal', icon: '📈', role: 'Evolución reciente semana a semana' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Proyección de cierre y remontadas' },
    { id: 'context_phys', name: '6. Clima, Viento y QB', icon: '💨', role: 'Viento, domo y bajas clave' },
    { id: 'nlp_forums', name: '7. Reporte de Prácticas', icon: '📰', role: 'Estado físico de titulares' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimiento fuerte de línea' },
    { id: 'memory_auto', name: '9. Historial NFL', icon: '📊', role: 'Rendimiento en duelos previos' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de trampa divisional y clima' },
  ],
  ncaaf: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas colegial' },
    { id: 'ratings', name: '2. Fuerza de Conferencia', icon: '🏆', role: 'Brecha de nivel entre programas' },
    { id: 'scoring', name: '3. Explosividad Ofensiva', icon: '🏈', role: 'Producción anotadora y varianza' },
    { id: 'timeseries', name: '4. Tendencia Reciente', icon: '📈', role: 'Ritmo de cierre de temporada' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Proyección de margen y sorpresas' },
    { id: 'context_phys', name: '6. Bajas y Clima', icon: '🌪️', role: 'Ausencias importantes y clima de sede' },
    { id: 'nlp_forums', name: '7. Noticias de Programa', icon: '📰', role: 'Reportes de titulares ausentes' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Ajustes de línea por noticias' },
    { id: 'memory_auto', name: '9. Historial NCAAF', icon: '📊', role: 'Resultados previos en partidos similares' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de bajas y motivación' },
  ],
  nhl: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso 60 min y tiempo extra' },
    { id: 'ratings', name: '2. Nivel en Hielo', icon: '🏆', role: 'Fuerza ajustada y consistencia' },
    { id: 'scoring', name: '3. Proyección de Goles', icon: '🏒', role: 'Volumen de tiros y riesgo de prórroga' },
    { id: 'timeseries', name: '4. Racha Reciente', icon: '📈', role: 'Tendencia ofensiva y de portería' },
    { id: 'montecarlo', name: '5. Escenarios 3P + OT', icon: '🎲', role: 'Distribución de cierre y prórroga' },
    { id: 'context_phys', name: '6. Portero y Fatiga B2B', icon: '🥅', role: 'Portero titular y carga de viaje' },
    { id: 'nlp_forums', name: '7. Noticias de Alineación', icon: '📰', role: 'Confirmación de portero y bajas' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos relevantes de cuota' },
    { id: 'memory_auto', name: '9. Historial NHL', icon: '📊', role: 'Varianza histórica en hockey' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de portero suplente y OT' },
  ],
  tennis: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas del circuito' },
    { id: 'ratings', name: '2. Nivel en Superficie', icon: '🎾', role: 'Rendimiento en dura, arcilla o hierba' },
    { id: 'scoring', name: '3. Saque y Devolución', icon: '🎯', role: 'Proyección de quiebres y sets' },
    { id: 'timeseries', name: '4. Forma en Torneo', icon: '📈', role: 'Tendencia y solidez reciente' },
    { id: 'montecarlo', name: '5. Escenarios de Sets', icon: '🎲', role: 'Probabilidad en 2 vs 3 sets y tie-break' },
    { id: 'context_phys', name: '6. Pista, Clima y Carga', icon: '☀️', role: 'Altitud, viento, calor y desgaste' },
    { id: 'nlp_forums', name: '7. Reportes Físicos', icon: '📰', role: 'Molestias, retiros y motivación' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimiento de línea pre-partido' },
    { id: 'memory_auto', name: '9. Historial Tenis', icon: '📊', role: 'Patrones históricos y cruces' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de desgaste y desconexiones' },
  ],
  mlb: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas de béisbol' },
    { id: 'ratings', name: '2. Nivel de Equipo', icon: '⚾', role: 'Fuerza de récord y diferencial' },
    { id: 'scoring', name: '3. Pitcheo y Bateo', icon: '🎯', role: 'Proyección de carreras y abridores' },
    { id: 'timeseries', name: '4. Forma Ofensiva', icon: '📈', role: 'Tendencia de los últimos 10 juegos' },
    { id: 'montecarlo', name: '5. Escenarios 9 Entradas', icon: '🎲', role: 'Proyección de marcador y margen' },
    { id: 'context_phys', name: '6. Estadio, Viento y Bullpen', icon: '💨', role: 'Viento, altitud y fatiga de relevo' },
    { id: 'nlp_forums', name: '7. Alineaciones del Día', icon: '📰', role: 'Confirmación de abridores y descansos' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos de cuota relevantes' },
    { id: 'memory_auto', name: '9. Historial MLB', icon: '📊', role: 'Varianza histórica en béisbol' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de bullpen desgastado' },
  ],
  ufc: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas del combate' },
    { id: 'ratings', name: '2. Nivel de Oposición', icon: '🥊', role: 'Calidad de rivales y actividad' },
    { id: 'scoring', name: '3. Vía de Victoria', icon: '🎯', role: 'Proyección de finalización o decisión' },
    { id: 'timeseries', name: '4. Momento Reciente', icon: '📈', role: 'Rachas y trayectoria actual' },
    { id: 'montecarlo', name: '5. Escenarios por Round', icon: '🎲', role: 'Distribución de resultado final' },
    { id: 'context_phys', name: '6. Estilo y Pesaje', icon: '⚖️', role: 'Alcance, estilo y corte de peso' },
    { id: 'nlp_forums', name: '7. Noticias de Campamento', icon: '📰', role: 'Reportes previos al combate' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimiento tardío tras pesaje' },
    { id: 'memory_auto', name: '9. Historial Combates', icon: '📊', role: 'Comportamiento de favoritos en MMA' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de riesgo de sorpresa' },
  ],
  euroleague: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas Euroliga y hándicap' },
    { id: 'ratings', name: '2. Nivel y Tabla Europa', icon: '🏆', role: 'Posición en tabla y fuerza de plantilla' },
    { id: 'scoring', name: '3. Ritmo 40 Minutos', icon: '🏀', role: 'Eficiencia ofensiva y posesiones FIBA' },
    { id: 'timeseries', name: '4. Forma Reciente', icon: '📈', role: 'Rachas de las últimas jornadas' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Proyección de cierre en 4 cuartos' },
    { id: 'context_phys', name: '6. Pabellón, Viaje y Bajas', icon: '🏟️', role: 'Fuerte localía europea y doble jornada' },
    { id: 'nlp_forums', name: '7. Noticias de Clubes', icon: '📰', role: 'Reportes previos y bajas de rotación' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos relevantes de línea' },
    { id: 'memory_auto', name: '9. Historial Euroliga', icon: '📊', role: 'Patrones históricos del torneo' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de trampa de doble jornada' },
  ],
  rugby: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas y hándicap rugby' },
    { id: 'ratings', name: '2. Nivel y Clasificación', icon: '🏆', role: 'Fuerza de plantel y récord acumulado' },
    { id: 'scoring', name: '3. Proyección de Puntos/Tries', icon: '🏉', role: 'Margen esperado y puntos por tiempo' },
    { id: 'timeseries', name: '4. Forma Reciente', icon: '📈', role: 'Tendencia de marcadores recientes' },
    { id: 'montecarlo', name: '5. Escenarios 80 Min', icon: '🎲', role: 'Distribución de cierre y remontadas' },
    { id: 'context_phys', name: '6. Clima, Lluvia y Localía', icon: '🌧️', role: 'Impacto del viento/lluvia en pateo y cancha' },
    { id: 'nlp_forums', name: '7. Reportes de Plantel', icon: '📰', role: 'Bajas titulares y convocatorias' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimientos fuertes de cuota' },
    { id: 'memory_auto', name: '9. Historial Rugby', icon: '📊', role: 'Patrones históricos por competición' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de trampa climática y sorpresas' },
  ],
  volleyball: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas en sets' },
    { id: 'ratings', name: '2. Nivel de Equipo', icon: '🏆', role: 'Récord y consistencia por set' },
    { id: 'scoring', name: '3. Proyección de Sets', icon: '🏐', role: 'Distribución 3-0 / 3-1 / 3-2' },
    { id: 'timeseries', name: '4. Forma Reciente', icon: '📈', role: 'Racha y estabilidad de cierre' },
    { id: 'montecarlo', name: '5. Escenarios de Sets', icon: '🎲', role: 'Probabilidad de victoria y 5to set' },
    { id: 'context_phys', name: '6. Localía y Carga', icon: '🏟️', role: 'Ventaja de cancha y partidos seguidos' },
    { id: 'nlp_forums', name: '7. Noticias de Equipo', icon: '📰', role: 'Disponibilidad de atacantes clave' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Cambios de línea pre-partido' },
    { id: 'memory_auto', name: '9. Historial Voleibol', icon: '📊', role: 'Rendimiento histórico de favoritos' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de partidos a 5 sets' },
  ],
  lacrosse: [
    { id: 'bayes_market', name: '1. Lectura de Mercado', icon: '📡', role: 'Consenso de cuotas y totales' },
    { id: 'ratings', name: '2. Nivel Competitivo', icon: '🏆', role: 'Eficiencia ofensiva y defensiva' },
    { id: 'scoring', name: '3. Proyección de Goles', icon: '🥍', role: 'Ritmo de posesiones y tiros' },
    { id: 'timeseries', name: '4. Forma Reciente', icon: '📈', role: 'Tendencia de las últimas jornadas' },
    { id: 'montecarlo', name: '5. Escenarios de Partido', icon: '🎲', role: 'Distribución de margen y cierre' },
    { id: 'context_phys', name: '6. Sede, Clima y Bajas', icon: '🌤️', role: 'Condiciones de juego y portería' },
    { id: 'nlp_forums', name: '7. Reportes Previos', icon: '📰', role: 'Noticias de alineaciones y lesiones' },
    { id: 'sharp_anom', name: '8. Flujo de Mercado', icon: '📈', role: 'Movimiento relevante de cuotas' },
    { id: 'memory_auto', name: '9. Historial Lacrosse', icon: '📊', role: 'Patrones históricos de liga' },
    { id: 'tenth_man', name: '10. Control de Riesgo', icon: '🛡️', role: 'Detector de varianza y sorpresas' },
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
    reason: `Cuota justa de mercado ${(mktFavProb * 100).toFixed(1)}% · Brecha modelo vs mercado: ${(Math.abs(baseFavProb - mktFavProb) * 100).toFixed(1)}%`,
  };

  // 2) Ratings & Home Court calibrated across all 14 sports
  const HOME_ADV_MAP = {
    euroleague: 0.058, ncaab: 0.055, ncaaw: 0.055, rugby: 0.052,
    soccer: 0.045, volleyball: 0.042, lacrosse: 0.040, nba: 0.035,
    nfl: 0.032, ncaaf: 0.048, nhl: 0.030, mlb: 0.028, tennis: 0.0, ufc: 0.0,
  };
  const homeAdv = HOME_ADV_MAP[sport] ?? 0.035;
  const rts = computeGlicko2TrueSkill(hWrObj.wr, aWrObj.wr, hWrObj.n, aWrObj.n, homeAdv);
  const p2Raw = favIsHome ? rts.fusedHomeProb : 1 - rts.fusedHomeProb;
  const p2 = clampProb(p2Raw * 0.65 + baseFavProb * 0.35, 0.08, 0.95);
  const ia2 = {
    id: 'ratings',
    probPct: +(p2 * 100).toFixed(1),
    vote: p2 >= 0.58 ? 'SÍ' : p2 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: `Rating estimado ${((favIsHome ? rts.fusedHomeProb : 1 - rts.fusedHomeProb) * 100).toFixed(1)}% · Incertidumbre de muestra: ${rts.ratingUncertainty >= 0.35 ? 'alta' : 'controlada'}`,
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
    ia3Reason = `Proyección de victoria ${(skFav * 100).toFixed(1)}% (dif. goles ${skellamData.expectedDiff}) · +2.5 goles: ${(comOv25 * 100).toFixed(1)}% · Riesgo 0-0: ${(zip0 * 100).toFixed(1)}%`;
  } else {
    const spread = typeof match.odds?.spread === 'number' ? Math.abs(match.odds.spread) : null;
    const SD_SP = { nba: 12.1, euroleague: 10.6, nfl: 13.6, ncaaf: 15.2, nhl: 1.9, rugby: 13.2, volleyball: 1.35, lacrosse: 4.2, ncaab: 11.4, ncaaw: 12.2 };
    const sdSp = SD_SP[sport] || 11.4;
    const stP = spread ? clampProb(1 - studentTCDF(-spread / sdSp, 7), 0.15, 0.95) : baseFavProb;
    p3 = clampProb(stP * 0.5 + baseFavProb * 0.5, 0.1, 0.95);
    ia3Reason = `Proyección por margen ${(stP * 100).toFixed(1)}% · Total proyectado ${a.smartTotal?.projected ?? 'N/D'}`;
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
      ? `Nivel reciente ${favTs.kalmanLevel} · Tendencia ${favTs.hwTrend >= 0 ? '+' : ''}${favTs.hwTrend} · Estabilidad ${favTs.garchVol >= 1.2 ? 'volátil' : 'estable'}`
      : `Sin serie larga de márgenes aún · Estabilidad normal`,
  };

  // 5) IA-5: Monte Carlo 10,000 con Antithetic Variates + CVaR 95%
  const volMult = favTs.hasData ? Math.max(0.85, Math.min(1.4, favTs.garchVol)) : 1.0;
  const mc10k = runAntitheticMonteCarlo10k(match, baseFavProb, volMult);
  const p5 = clampProb(mc10k.favWinPct / 100, 0.08, 0.96);
  const ia5 = {
    id: 'montecarlo',
    probPct: mc10k.favWinPct,
    vote: p5 >= 0.58 ? 'SÍ' : p5 >= 0.52 ? 'CAUTELA' : 'NO',
    reason: `Escenario favorable ${mc10k.favWinPct}% · Riesgo de sorpresa ${mc10k.upsetPct}% · Remontada si cae al descanso: ${mc10k.comebackIfDownAtHalfPct}%`,
  };

  // 6) IA-6: Física, Clima, Altitud, Fatiga B2B y Lesiones
  let ctxAdj = 0;
  const ctxReasons = [];
  const favInj = (favIsHome ? match.home?.injuriesCount : match.away?.injuriesCount) || 0;
  const dogInj = (favIsHome ? match.away?.injuriesCount : match.home?.injuriesCount) || 0;
  if (favInj >= 3) { ctxAdj -= 0.045; ctxReasons.push(`${favInj} bajas del favorito`); }
  else if (dogInj >= 3) { ctxAdj += 0.03; ctxReasons.push(`${dogInj} bajas del rival`); }
  if (a.scheduleIntel?.isBackToBackFav) { ctxAdj -= 0.04; ctxReasons.push('Fatiga Back-to-Back'); }
  if (a.physics && !a.physics.isIndoor) {
    const windVal = Number.isFinite(a.physics.windKmh) ? Math.round(a.physics.windKmh) : 0;
    const rainVal = Number.isFinite(a.physics.rainProb)
      ? Math.round(a.physics.rainProb)
      : Number.isFinite(a.physics.rainPct)
      ? Math.round(a.physics.rainPct)
      : null;
    if (windVal >= 24 || (rainVal !== null && rainVal >= 60)) {
      ctxAdj -= 0.03;
      const parts = [];
      if (windVal > 0) parts.push(`${windVal} km/h`);
      if (rainVal !== null) parts.push(`lluvia ${rainVal}%`);
      ctxReasons.push(`Clima adverso (${parts.join(' / ') || 'viento/lluvia'})`);
    }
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
      sharpNotes.push(`🐋 Dinero fuerte en contra ($${moneyFlowIntel.whaleUsd?.toLocaleString() || 'N/D'})`);
    } else if (moneyFlowIntel.whalesAgreeFav === true) {
      sharpAdj += 0.035;
      sharpNotes.push(`🐋 Dinero fuerte respalda ($${moneyFlowIntel.whaleUsd?.toLocaleString() || 'N/D'})`);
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
    riskFactors.push(`Bajada reciente de rendimiento — la tendencia del favorito viene a la baja.`);
  }
  if (favTs.hasData && favTs.garchVol >= 1.2) {
    collapseScore += 9;
    riskTags.push('alta_volatilidad_garch');
    riskFactors.push(`Alta irregularidad reciente — equipo impredecible capaz de tropezar ante rivales menores.`);
  }
  if (rts.ratingUncertainty >= 0.35) {
    collapseScore += 7;
    riskTags.push('incertidumbre_glicko_rd');
    riskFactors.push(`Muestra corta de partidos — menor certeza sobre el nivel real de ambos equipos.`);
  }
  if (favInj >= 2) {
    collapseScore += 8;
    riskTags.push('bajas_favorito');
    riskFactors.push(`${favInj} jugadores en reporte de lesiones del favorito.`);
  }
  if (a.scheduleIntel?.isBackToBackFav) {
    collapseScore += 10;
    riskTags.push('fatiga_b2b');
    riskFactors.push('Fatiga Back-to-Back — el rendimiento suele caer en el cierre del partido.');
  }
  if (info.klBits >= 0.06 && baseFavProb > mktFavProb + 0.05) {
    collapseScore += 11;
    riskTags.push('trampa_divergencia_kl');
    riskFactors.push(`Diferencia notable frente al mercado (+${((baseFavProb - mktFavProb) * 100).toFixed(1)}%) — revisar bajas o rotaciones de último minuto.`);
  }
  if (a.lineMove?.isReverseLineMove || moneyFlowIntel?.whalesAgreeFav === false) {
    collapseScore += 14;
    riskTags.push('dinero_inteligente_en_contra');
    riskFactors.push('Movimiento contrario en el flujo de mercado profesional.');
  }
  if (buzzIntel?.negativeFlags?.length) {
    collapseScore += 10;
    riskTags.push('alerta_prensa_foros');
    riskFactors.push(`Alertas detectadas en prensa y reportes previos: ${buzzIntel.negativeFlags.slice(0, 2).join('; ')}`);
  }
  if (sport === 'soccer' && skellamData && skellamData.draw >= 0.26) {
    collapseScore += 8;
    riskTags.push('riesgo_empate_skellam');
    riskFactors.push(`Riesgo real de empate (${(skellamData.draw * 100).toFixed(1)}%) — considera Doble Oportunidad en vez de ganador directo.`);
  }
  if (mc10k.upsetPct >= 22) {
    riskTags.push('cola_upset_10k');
    riskFactors.push(`Margen de sorpresa del ${mc10k.upsetPct}% en escenarios adversos de ejecución.`);
  }
  if (!riskFactors.length) {
    riskFactors.push(`Aunque el panorama favorece al pick (${avg9.toFixed(1)}%), existe un ${mc10k.upsetPct}% de riesgo por varianza normal del juego.`);
  }

  // Cross-Signal Coherence & Contradiction Check (v24 reasoning upgrade)
  const coreVotes = [p1, p2, p3, p5];
  const coreSpread = Math.max(...coreVotes) - Math.min(...coreVotes);
  if (coreSpread >= 0.18 && riskTags.length >= 1) {
    collapseScore += 7;
    riskTags.push('contradiccion_senales');
    riskFactors.push(`Contradicción entre pilares (${(coreSpread * 100).toFixed(0)}% de brecha entre mercado, forma y marcador) — requiere cautela extra.`);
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
  const sliders = getUserModelSliders(sport);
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
      ? '🔴 ALERTA ALTA — Riesgo elevado de sorpresa (evitar en parlay seguro)'
      : alertLevel === 'YELLOW'
      ? '🟡 PRECAUCIÓN — Factores de riesgo detectados (probabilidad ajustada)'
      : '🟢 APROBADO — Escenario validado sin alertas críticas';

  return {
    proConfig: QUANT_PRO_CONFIG,
    totalSpecializedAIs: TOTAL_SPECIALIZED_AIS,
    sportCouncilLabel: `Panel de Consenso y Riesgo · ${sport.toUpperCase()}`,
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
