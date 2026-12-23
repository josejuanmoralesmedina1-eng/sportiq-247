// SportIQ 24/7 v8 MEGA — Omnisport Invisible-Factors Super-Intelligence Engine
// Models hidden variables across ALL 10+ sports:
//  • Men's & Women's Soccer (Derbies, Cup Rotation, Women's Dispersion, 0-0 Weather Traps, 90' PA vs ET)
//  • NBA / NCAAB / NCAAW (Blowout Garbage Time, Neutral Arena Backdrop, Altitude Hypoxia, 3-in-4 Congestion, Star Usage)
//  • Tennis ATP vs WTA (WTA Higher Break% Variance vs ATP Indoor/Grass/Altitude Tie-Break Physics, Wind Toss Disruption)
//  • NFL & NCAAF (Bowl Opt-Outs/Transfer Portal, Wind/Rain/Cold Trench Games, Dome Speed Boost, Key Numbers 3/7/10)
//  • NHL (B2B Backup Goalie ~85% Probability, OT/SO Parity, 6.5 Total Regression)
//  • MLB (Air Density ρ Ballistic Carry / Coors Effect, Bullpen B2B)
//  • UFC / MMA (Weight-Class Finish vs Decision Physics, Octagon Altitude Cardio Drain, One-Punch Variance)
//  • Cross-Sport (Timezone / Jet-Lag Crossing, Vig Tax, Sharp Steam vs RLM)

import { normalizeSearchText } from './math.js';

// Classic high-intensity derbies & rivalries (elevated cards, tighter margins, higher upset variance)
const RIVALRY_PAIRS = [
  ['america', 'chivas'], ['america', 'guadalajara'], ['america', 'cruz azul'], ['america', 'pumas'],
  ['tigres', 'monterrey'], ['atlas', 'chivas'], ['atlas', 'guadalajara'],
  ['barcelona', 'real madrid'], ['atletico', 'real madrid'], ['sevilla', 'betis'], ['athletic', 'real sociedad'],
  ['arsenal', 'tottenham'], ['liverpool', 'manchester united'], ['liverpool', 'everton'],
  ['manchester city', 'manchester united'], ['chelsea', 'arsenal'], ['chelsea', 'tottenham'],
  ['inter', 'milan'], ['roma', 'lazio'], ['roma', 'juventus'], ['juventus', 'inter'], ['juventus', 'napoli'],
  ['bayern', 'dortmund'], ['psg', 'marseille'], ['lyon', 'marseille'], ['ajax', 'feyenoord'], ['ajax', 'psv'],
  ['benfica', 'porto'], ['benfica', 'sporting'], ['celtic', 'rangers'], ['galatasaray', 'fenerbahce'],
  ['boca', 'river'], ['flamengo', 'fluminense'], ['flamengo', 'palmeiras'], ['corinthians', 'palmeiras'],
  ['lakers', 'celtics'], ['lakers', 'clippers'], ['knicks', 'nets'], ['duke', 'north carolina'],
  ['kentucky', 'louisville'], ['kentucky', 'north carolina'], ['michigan', 'ohio state'],
  ['texas', 'oklahoma'], ['alabama', 'auburn'], ['cowboys', 'eagles'], ['packers', 'bears'],
  ['steelers', 'ravens'], ['chiefs', 'raiders'], ['yankees', 'red sox'], ['dodgers', 'giants'],
  ['bruins', 'canadiens'], ['oilers', 'flames'], ['rangers', 'islanders'],
];

// Approximate standard UTC offsets by city / team market (for cross-timezone Jet Lag detection)
const CITY_TZ_OFFSETS = {
  // US West (-8)
  'los angeles': -8, 'san francisco': -8, 'oakland': -8, 'san jose': -8, 'sacramento': -8,
  'seattle': -8, 'portland': -8, 'las vegas': -8, 'san diego': -8, 'anaheim': -8, 'vancouver': -8,
  'eugene': -8, 'pullman': -8, 'berkeley': -8, 'stanford': -8, 'fresno': -8, 'spokane': -8,
  // US Mountain (-7)
  'denver': -7, 'salt lake city': -7, 'phoenix': -7, 'glendale': -7, 'albuquerque': -7,
  'boulder': -7, 'provo': -7, 'tucson': -7, 'tempe': -7, 'boise': -7, 'calgary': -7, 'edmonton': -7, 'el paso': -7,
  // US Central & Mexico (-6)
  'chicago': -6, 'dallas': -6, 'houston': -6, 'san antonio': -6, 'austin': -6, 'memphis': -6,
  'new orleans': -6, 'oklahoma city': -6, 'minneapolis': -6, 'milwaukee': -6, 'st. louis': -6,
  'kansas city': -6, 'nashville': -6, 'winnipeg': -6, 'green bay': -6, 'arlington': -6,
  'mexico city': -6, 'ciudad de mexico': -6, 'guadalajara': -6, 'monterrey': -6, 'toluca': -6, 'puebla': -6, 'pachuca': -6,
  // US East (-5)
  'new york': -5, 'brooklyn': -5, 'boston': -5, 'philadelphia': -5, 'miami': -5, 'orlando': -5,
  'atlanta': -5, 'charlotte': -5, 'cleveland': -5, 'detroit': -5, 'indianapolis': -5, 'washington': -5,
  'toronto': -5, 'montreal': -5, 'ottawa': -5, 'pittsburgh': -5, 'buffalo': -5, 'tampa': -5,
  'baltimore': -5, 'cincinnati': -5, 'columbus': -5, 'raleigh': -5, 'durham': -5, 'chapel hill': -5, 'lexington': -5,
  // South America (-5 to -3)
  'bogota': -5, 'lima': -5, 'quito': -5, 'santiago': -4, 'buenos aires': -3, 'montevideo': -3,
  'sao paulo': -3, 'rio de janeiro': -3, 'belo horizonte': -3, 'porto alegre': -3,
  // Europe (0 to +3)
  'london': 0, 'manchester': 0, 'liverpool': 0, 'birmingham': 0, 'newcastle': 0, 'glasgow': 0, 'lisbon': 0, 'porto': 0,
  'madrid': 1, 'barcelona': 1, 'seville': 1, 'valencia': 1, 'bilbao': 1, 'paris': 1, 'lyon': 1, 'marseille': 1,
  'milan': 1, 'rome': 1, 'turin': 1, 'naples': 1, 'munich': 1, 'dortmund': 1, 'berlin': 1, 'frankfurt': 1,
  'amsterdam': 1, 'rotterdam': 1, 'brussels': 1, 'bruges': 1, 'zurich': 1, 'vienna': 1,
  'athens': 2, 'istanbul': 3, 'riyadh': 3, 'jeddah': 3,
  // Asia / Oceania (+9 to +11)
  'tokyo': 9, 'osaka': 9, 'seoul': 9, 'melbourne': 11, 'sydney': 11, 'brisbane': 10,
};

const TEAM_HOME_TZ_HINTS = {
  // NBA / NHL / NFL / MLB quick timezone hints for away team origin!
  'lakers': -8, 'clippers': -8, 'warriors': -8, 'kings': -8, 'blazers': -8, 'trail blazers': -8,
  'seahawks': -8, '49ers': -8, 'rams': -8, 'chargers': -8, 'raiders': -8, 'canucks': -8,
  'kraken': -8, 'ducks': -8, 'sharks': -8, 'golden knights': -8, 'dodgers': -8, 'padres': -8, 'mariners': -8, 'giants': -8,
  'nuggets': -7, 'jazz': -7, 'suns': -7, 'broncos': -7, 'cardinals': -7, 'avalanche': -7,
  'oilers': -7, 'flames': -7, 'utah': -7, 'boise': -7, 'byu': -7, 'arizona': -7, 'colorado': -7,
  'celtics': -5, 'knicks': -5, 'nets': -5, '76ers': -5, 'sixers': -5, 'heat': -5, 'magic': -5,
  'hawks': -5, 'hornets': -5, 'cavaliers': -5, 'pistons': -5, 'pacers': -5, 'wizards': -5, 'raptors': -5,
  'patriots': -5, 'bills': -5, 'dolphins': -5, 'jets': -5, 'eagles': -5, 'steelers': -5, 'ravens': -5,
  'bengals': -5, 'browns': -5, 'commanders': -5, 'buccaneers': -5, 'panthers': -5, 'falcons': -5, 'jaguars': -5,
  'bruins': -5, 'canadiens': -5, 'maple leafs': -5, 'senators': -5, 'rangers': -5, 'islanders': -5,
  'devils': -5, 'flyers': -5, 'penguins': -5, 'capitals': -5, 'hurricanes': -5, 'lightning': -5, 'sabres': -5, 'red wings': -5,
};

function detectDerby(homeName, awayName) {
  const h = normalizeSearchText(homeName);
  const a = normalizeSearchText(awayName);
  for (const [t1, t2] of RIVALRY_PAIRS) {
    if ((h.includes(t1) && a.includes(t2)) || (h.includes(t2) && a.includes(t1))) {
      return true;
    }
  }
  return false;
}

function lookupCityTz(city) {
  if (!city) return null;
  const c = normalizeSearchText(city);
  for (const [k, v] of Object.entries(CITY_TZ_OFFSETS)) {
    if (c.includes(k)) return v;
  }
  return null;
}

function lookupTeamHomeTz(teamName) {
  if (!teamName) return null;
  const n = normalizeSearchText(teamName);
  for (const [k, v] of Object.entries(TEAM_HOME_TZ_HINTS)) {
    if (n.includes(k)) return v;
  }
  return null;
}

export function isWomensCompetition(match) {
  const lid = String(match.leagueId || '').toLowerCase();
  const lbl = String(match.leagueLabel || '').toLowerCase();
  return (
    match.sport === 'ncaaw' ||
    lid === 'wta' ||
    lid.includes('.w') ||
    lid.includes('wchampions') ||
    lid.includes('reina') ||
    lbl.includes('femenil') ||
    lbl.includes('women') ||
    lbl.includes('wta')
  );
}

/**
 * Computes the complete Omnisport Invisible-Factors Super-Intelligence profile for ANY match.
 * Works pre-match AND live, across all 10+ sports (Soccer Men/Women, NBA, NCAAB, NCAAW, ATP/WTA, NFL, NCAAF, NHL, MLB, UFC).
 */
export function computeOmnisportIntelligence(match, ctx = {}) {
  const { sport, home, away, odds, venue, leagueId, leagueLabel } = match;
  const physics = ctx.physics || match.analysis?.physics || null;
  const weather = match.weather || null;
  const probPct = ctx.probPct ?? match.analysis?.probPct ?? 55;
  const favSide = ctx.favSide ?? match.analysis?.favSide ?? 'home';
  const fav = favSide === 'home' ? home : away;
  const dog = favSide === 'home' ? away : home;
  const vigPct = ctx.vigPct ?? match.analysis?.vigPct ?? null;
  const steamSignal = ctx.steamSignal ?? match.analysis?.steamSignal ?? null;

  const isWomens = isWomensCompetition(match);
  const isDerby = detectDerby(home.fullName || home.name, away.fullName || away.name);
  const isCup = /cup|copa|pokal|coupe|fa\b|reina|champions|libertadores|sudamericana/i.test(`${leagueId} ${leagueLabel}`);
  const isNeutral = Boolean(venue?.neutral);

  const factors = [];
  let hiddenRiskScore = 16; // 0 = ultra-clean, 100 = extreme hidden volatility
  let logitDelta = 0; // bounded subtle calibration delta applied to fav side

  // =========================================================================
  // 1. CROSS-SPORT INVISIBLE FACTORS (Jet Lag, Derbies, Neutral Site, Vig Tax)
  // =========================================================================
  const venueTz = lookupCityTz(venue?.city);
  const awayTz = lookupTeamHomeTz(away.fullName || away.name);
  if (venueTz !== null && awayTz !== null && !isNeutral) {
    const tzDiff = Math.abs(venueTz - awayTz);
    if (tzDiff >= 2) {
      const favIsAway = favSide === 'away';
      hiddenRiskScore += favIsAway ? 12 : 4;
      if (favIsAway) logitDelta -= tzDiff >= 3 ? 0.09 : 0.05;
      else logitDelta += 0.04;
      factors.push({
        icon: '✈️',
        category: 'Jet Lag & Huso Horario',
        title: `Cruce de ${tzDiff} husos horarios para ${away.name}`,
        impact: favIsAway ? 'risk' : 'pro',
        detail: favIsAway
          ? `${away.name} viaja ${tzDiff}h de diferencia horaria como visitante — mayor riesgo de arranque lento y caída de energía en el cierre.`
          : `${away.name} llega con desfase horario de ${tzDiff}h visitando a ${home.name}, favoreciendo la frescura local.`,
      });
    }
  }

  if (isDerby) {
    hiddenRiskScore += 15;
    logitDelta -= 0.08;
    factors.push({
      icon: '🔥',
      category: 'Clásico / Derby de Alta Tensión',
      title: `Rivalidad histórica detectada (${home.name} vs ${away.name})`,
      impact: 'risk',
      detail:
        sport === 'soccer'
          ? 'Los clásicos elevan las tarjetas (+22% promedio), cierran el marcador y reducen la confiabilidad de favoritos puros — mejor Doble Oportunidad o tarjetas.'
          : 'Rivalidad histórica: mayor intensidad defensiva y varianza táctica superior al promedio de temporada regular.',
    });
  }

  if (isNeutral && sport !== 'tennis' && sport !== 'ufc') {
    hiddenRiskScore += 6;
    factors.push({
      icon: '🏟️',
      category: 'Cancha Neutral',
      title: 'Sin ventaja real de localía (sede neutral)',
      impact: 'info',
      detail:
        sport === 'ncaab' || sport === 'ncaaw'
          ? 'En estadios neutrales universitarios desaparece la ventaja local (~3.2 pts) y el 3P% suele caer ~1.8% por cambio de referencia visual del aro.'
          : 'Sede neutral elimina el factor localía tradicional; el talento neto y descanso mandan.',
    });
  }

  if (typeof vigPct === 'number' && vigPct >= 7.0) {
    hiddenRiskScore += 9;
    factors.push({
      icon: '💸',
      category: 'Impuesto de Margen (Vig Alto)',
      title: `Comisión de casa elevada (${vigPct}% overround)`,
      impact: 'risk',
      detail: 'El mercado cobra sobreprecio fuerte en esta línea; exige +EV real o Booster Draftea para no regalar margen matemático.',
    });
  }

  if (steamSignal?.type === 'for') {
    hiddenRiskScore = Math.max(8, hiddenRiskScore - 8);
    factors.push({
      icon: '⚡',
      category: 'Flujo Dinero Profesional',
      title: steamSignal.label,
      impact: 'pro',
      detail: 'El dinero profesional (sharp) movió la cuota de apertura a cierre a favor de la lectura del modelo.',
    });
  } else if (steamSignal?.type === 'against') {
    hiddenRiskScore += 22;
    factors.push({
      icon: '🚨',
      category: 'Trampa RLM (Dinero Contra)',
      title: steamSignal.label,
      impact: 'risk',
      detail: 'Movimiento inverso de línea: apostadores fuertes entraron en contra del favorito (posible rotación o molestia no oficial aún).',
    });
  }

  // =========================================================================
  // 2. SOCCER SPECIFIC (Men's vs Women's Calibration, Cups, 0-0 Trap)
  // =========================================================================
  if (sport === 'soccer') {
    if (isWomens) {
      if (probPct >= 76) {
        logitDelta += 0.08;
        hiddenRiskScore = Math.max(8, hiddenRiskScore - 5);
        factors.push({
          icon: '⚽👑',
          category: 'Calibración Fútbol Femenil',
          title: 'Brecha de talento amplia en Liga Femenil (favorito dominante)',
          impact: 'pro',
          detail: 'En ligas femeniles top (WSL, D1, Liga MX Fem, Champions Fem), las potencias sostienen mayor volumen de goles (+0.32 xG) y menos empates 0-0 ante equipos de zona baja.',
        });
      } else {
        hiddenRiskScore += 8;
        factors.push({
          icon: '⚽♀️',
          category: 'Dinámica Fútbol Femenil',
          title: 'Ritmo goleador alto y mayor varianza en duelos parejos',
          impact: 'info',
          detail: 'En duelos femeniles equilibrados suele haber más goles (↑1.5 / ↑2.5) pero más oscilaciones que un 1X2 cerrado.',
        });
      }
    }

    if (isCup) {
      const isDomesticCup = /copa|cup|pokal|coupe|fa\b/i.test(`${leagueId} ${leagueLabel}`);
      if (isDomesticCup) {
        hiddenRiskScore += 12;
        factors.push({
          icon: '🏆🔄',
          category: 'Regla de Copa & Rotación',
          title: 'Riesgo de suplentes + regla 90\' vs Tiempo Extra/Penales',
          impact: 'risk',
          detail: 'En Copas domésticas los grandes rotan titulares; recuerda que Pago Anticipado (PA) y 1X2 solo cuentan 90 minutos reglamentarios (NO penales).',
        });
      }
    }

    const expTot = odds?.overUnder ?? 2.5;
    if (!venue?.indoor && weather && (weather.rainProb >= 55 || weather.windKmh >= 24 || weather.tempC <= 3) && expTot <= 2.55) {
      hiddenRiskScore += 10;
      factors.push({
        icon: '🌧️🧱',
        category: 'Detector Trampa 0-0 / Clima Pesado',
        title: 'Cancha pesada + línea baja de goles elevan riesgo de empate cerrado',
        impact: 'risk',
        detail: `Condiciones climáticas adversas (${weather.tempC}°C, viento ${weather.windKmh} km/h, lluvia ${weather.rainProb}%) frenan pases filtrados → favorece ↓3.5 goles y Doble Oportunidad sobre Over alto.`,
      });
    }
  }

  // =========================================================================
  // 3. BASKETBALL SPECIFIC (NBA, NCAAB, NCAAW: Blowout, Altitude, B2B, 3PT)
  // =========================================================================
  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
    const absSpread = typeof odds?.spread === 'number' ? Math.abs(odds.spread) : 0;
    if ((sport === 'nba' && absSpread >= 13.5) || ((sport === 'ncaab' || sport === 'ncaaw') && absSpread >= 18.5)) {
      factors.push({
        icon: '🪑⏱️',
        category: 'Riesgo Blowout / Garbage Time',
        title: `Hándicap masivo (${absSpread} pts): titulares pueden descansar el cierre`,
        impact: 'info',
        detail: 'Alta probabilidad de victoria ML, pero precaución con spreads muy largos o props de puntos de estrellas si la paliza supera +20 en el 4to cuarto.',
      });
    }

    if (sport === 'ncaaw' && probPct >= 78) {
      logitDelta += 0.06;
      factors.push({
        icon: '🏀👑',
        category: 'Calibración NCAAW División I',
        title: 'Dominio estructural de programas élite NCAAW',
        impact: 'pro',
        detail: 'En NCAAW D1, los favoritos fuertes tienen históricamente menos sorpresas que en NCAAB varonil por menor paridad de banca y profundidad.',
      });
    }

    if (physics && physics.elevM >= 1400 && !isNeutral) {
      const favIsHome = favSide === 'home';
      if (favIsHome) logitDelta += 0.06;
      else {
        logitDelta -= 0.06;
        hiddenRiskScore += 8;
      }
      factors.push({
        icon: '⛰️🫁',
        category: 'Hipoxia de Altitud en Duela',
        title: `Sede en altura (${physics.elevM} msnm · -${physics.vo2DropPct}% VO₂max visitante)`,
        impact: favIsHome ? 'pro' : 'risk',
        detail: `${away.name} enfrentará mayor fatiga aeróbica en los últimos 8 minutos — ventaja física para el equipo aclimatado (${home.name}).`,
      });
    }

    if (fav.isB2B && !dog.isB2B) {
      hiddenRiskScore += 14;
      factors.push({
        icon: '🔋📉',
        category: 'Fatiga Neuromuscular B2B',
        title: `${fav.name} jugó AYER vs rival descansado`,
        impact: 'risk',
        detail: 'En Back-to-Back el porcentaje de triples cae en promedio ~2.2% y la intensidad defensiva baja en el último cuarto.',
      });
    }
  }

  // =========================================================================
  // 4. TENNIS SPECIFIC (ATP vs WTA Structure, Surface Pace, Wind, Altitude)
  // =========================================================================
  if (sport === 'tennis') {
    const isWta = isWomens;
    if (isWta) {
      hiddenRiskScore += 10;
      factors.push({
        icon: '🎾♀️',
        category: 'Estructura WTA (Quiebres Altos)',
        title: 'WTA promedia ~11% menos Hold% que ATP → más quiebres y 3er set',
        impact: 'risk',
        detail: 'El saque pesa menos que en ATP; en cruces sin brecha enorme de ranking, vigila swings de momentum y considera evitar hándicaps cortos.',
      });
    } else if (venue?.indoor || /hierba|grass/i.test(match.surface || '')) {
      factors.push({
        icon: '🎾⚡',
        category: 'Física Pista Rápida / Indoor ATP',
        title: `Superficie rápida (${match.surface || 'Indoor'}): sube Hold% y Tie-Breaks`,
        impact: 'pro',
        detail: 'Sin viento ni sol, los sacadores dominantes sostienen más del 82% de sus juegos de servicio — menor volatilidad para favoritos con buen 1er saque.',
      });
    }

    if (!venue?.indoor && weather && weather.windKmh >= 20) {
      hiddenRiskScore += 14;
      logitDelta -= 0.07;
      factors.push({
        icon: '💨🎾',
        category: 'Perturbación de Saque por Viento',
        title: `Viento fuerte (${weather.windKmh} km/h): dispara dobles faltas y errores`,
        impact: 'risk',
        detail: 'El viento lateral arruina el lanzamiento (toss) del saque y empareja el partido a favor de jugadores defensivos/consistentes.',
      });
    }
  }

  // =========================================================================
  // 5. NFL & NCAAF SPECIFIC (Weather Trenches, Dome Speed, Dec Bowl Opt-Outs)
  // =========================================================================
  if (sport === 'nfl' || sport === 'ncaaf') {
    if (sport === 'ncaaf') {
      const month = new Date(match.dateISO || Date.now()).getMonth(); // 11 = Dec, 0 = Jan
      if (month === 11 || month === 0) {
        hiddenRiskScore += 12;
        factors.push({
          icon: '🎓🏈',
          category: 'Factor Bowl / Transfer Portal (Dic-Ene)',
          title: 'Temporada de Bowls NCAAF: vigilar Opt-Outs NFL Draft y portal',
          impact: 'risk',
          detail: 'En Bowls de diciembre/enero, estrellas que van al Draft NFL o portal de transferencias a veces no juegan — confirmar roster titular antes de meter fuerte.',
        });
      }
    }

    if (venue?.indoor) {
      factors.push({
        icon: '🏟️💨',
        category: 'Domo / Césped Rápido (Indoor)',
        title: 'Condiciones perfectas de pase y pateo (+velocidad ofensiva)',
        impact: 'info',
        detail: 'Sin viento ni lluvia, la precisión aérea y goles de campo largos suben; históricamente suma ~+2.0 pts al total respecto a exterior frío.',
      });
    } else if (weather && (weather.windKmh >= 22 || weather.rainProb >= 55 || weather.tempC <= 2)) {
      hiddenRiskScore += 12;
      factors.push({
        icon: '🌪️🏈',
        category: 'Juego de Trincheras por Clima',
        title: `Clima adverso (${weather.tempC}°C · Viento ${weather.windKmh} km/h · Lluvia ${weather.rainProb}%)`,
        impact: 'risk',
        detail: 'Viento >22 km/h o lluvia fuerte castigan pases profundos y goles de campo → favorece ataque terrestre y línea MENOS (Under) de puntos.',
      });
    }

    const absSpread = typeof odds?.spread === 'number' ? Math.abs(odds.spread) : null;
    if (absSpread !== null && [2.5, 3, 3.5, 6.5, 7, 7.5, 10].includes(absSpread)) {
      factors.push({
        icon: '🔢🏈',
        category: 'Número Clave de Fútbol Americano',
        title: `Spread sobre número clave (${absSpread} pts)`,
        impact: 'info',
        detail: 'Más del 28% de partidos NFL/NCAAF se deciden exactamente por 3 o 7 puntos (gol de campo o touchdown) — cuidado con el medio punto.',
      });
    }
  }

  // =========================================================================
  // 6. NHL SPECIFIC (B2B Backup Goalie ~85%, OT Parity, 6.5 Regression)
  // =========================================================================
  if (sport === 'nhl') {
    hiddenRiskScore += 18;
    if (home.isB2B || away.isB2B) {
      const b2bTeam = home.isB2B ? home.name : away.name;
      const favIsB2B = fav.isB2B;
      if (favIsB2B) logitDelta -= 0.14;
      else logitDelta += 0.10;
      factors.push({
        icon: '🥅🚨',
        category: 'Alerta Portero Suplente NHL (B2B)',
        title: `${b2bTeam} juega en días consecutivos (~85% inicia portero suplente)`,
        impact: favIsB2B ? 'risk' : 'pro',
        detail: 'Los porteros suplentes en B2B bajan el Save% ~1.8% y permiten ~+0.45 goles esperados extras — dato crítico invisible en el récord general.',
      });
    }
    factors.push({
      icon: '🏒🎲',
      category: 'Varianza de Porteros y OT/Shootout',
      title: 'Alta paridad NHL (~24% de juegos van a Tiempo Extra)',
      impact: 'risk',
      detail: 'Un portero inspirado puede robar cualquier partido; la línea 6.5 goles tiende estadísticamente al Under cuando ambos titulares llegan descansados.',
    });
  }

  // =========================================================================
  // 7. MLB SPECIFIC (Ballistic Air Density ρ / Coors Effect, Bullpen)
  // =========================================================================
  if (sport === 'mlb') {
    if (physics && !physics.isIndoor) {
      if (physics.airDensityRho <= 1.12 || physics.elevM >= 1200) {
        factors.push({
          icon: '⚾🚀',
          category: 'Balística de Vuelo MLB (Aire Ligero)',
          title: `Densidad ρ=${physics.airDensityRho} kg/m³ (${physics.elevM}m): bola viaja +${Math.max(4, physics.ballSpeedGainPct * 2).toFixed(0)}% más lejos`,
          impact: 'info',
          detail: 'Menos arrastre aerodinámico (efecto Coors/calor) dispara cuadrangulares y carreras → sesgo fuerte al OVER de carreras.',
        });
      } else if (physics.airDensityRho >= 1.26) {
        factors.push({
          icon: '⚾🧊',
          category: 'Aire Denso MLB (Duelo de Pitcheo)',
          title: `Aire pesado ρ=${physics.airDensityRho} kg/m³: frena batazos largos`,
          impact: 'info',
          detail: 'El aire frío/denso recorta distancia de elevados y favorece el UNDER de carreras.',
        });
      }
    }
  }

  // =========================================================================
  // 8. UFC / MMA SPECIFIC (Weight-Class Finish Physics & Altitude Cardio)
  // =========================================================================
  if (sport === 'ufc') {
    hiddenRiskScore += 14;
    const wc = normalizeSearchText(`${home.splitRecord || ''} ${leagueLabel || ''}`);
    const isHeavy = /heavy|lhw|light heavy|middleweight|205|265|185/i.test(wc);
    const isLight = /straw|fly|bantam|115|125|135/i.test(wc);
    factors.push({
      icon: isHeavy ? '💥🥊' : isLight ? '⏱️🥊' : '🥊⚖️',
      category: 'Física de Peso UFC / MMA',
      title: isHeavy
        ? 'División pesada: ~65–70% tasa de finalización (KO/Sumisión)'
        : isLight
        ? 'División ligera: ~60–65% tasa de ir a Decisión de jueces'
        : 'División media: equilibrio entre KO/Sub (~53%) y Decisión (~47%)',
      impact: isHeavy ? 'risk' : 'info',
      detail: isHeavy
        ? 'En pesos pesados un solo golpe cambia la pelea sin importar las tarjetas — mayor riesgo en favoritos muy cortos.'
        : 'Mayor volumen de striking y cardio; los peleadores técnicos con mejor defensa de derribo sostienen más su ventaja.',
    });

    if (physics && physics.elevM >= 1200) {
      hiddenRiskScore += 10;
      factors.push({
        icon: '⛰️🥊',
        category: 'Cardio en Octágono con Altitud',
        title: `Sede elevada (${physics.elevM} msnm): drena cardio en Round 3/5`,
        impact: 'risk',
        detail: 'Pelear en altura (CDMX, Denver, Salt Lake City) castiga severamente a peleadores sin campamento previo en altitud.',
      });
    }
  }

  hiddenRiskScore = Math.max(5, Math.min(95, Math.round(hiddenRiskScore)));
  const riskGrade =
    hiddenRiskScore >= 58
      ? '🔴 Riesgo Oculto Alto'
      : hiddenRiskScore >= 36
      ? '🟡 Riesgo Oculto Moderado'
      : '🟢 Entorno Limpio / Estable';

  return {
    isWomens,
    isDerby,
    isCup,
    isNeutral,
    hiddenRiskScore,
    riskGrade,
    logitDelta: +Math.max(-0.22, Math.min(0.16, logitDelta)).toFixed(3),
    factors,
  };
}
