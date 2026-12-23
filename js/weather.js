// SportIQ 24/7 — Real-Time Weather & Elevation Engine via Open-Meteo (100% Free, CORS-enabled)

import { HIGH_ALTITUDE_CITIES, INDOOR_SPORTS } from './config.js';

const geoCache = new Map();
const weatherCache = new Map();

const WMO_LABELS = {
  0: 'Despejado ☀️',
  1: 'Mayormente despejado 🌤️',
  2: 'Parcialmente nublado ⛅',
  3: 'Nublado ☁️',
  45: 'Niebla 🌫️',
  48: 'Niebla helada 🌫️',
  51: 'Llovizna ligera 🌦️',
  53: 'Llovizna moderada 🌦️',
  55: 'Llovizna densa 🌧️',
  61: 'Lluvia ligera 🌧️',
  63: 'Lluvia moderada 🌧️',
  65: 'Lluvia fuerte ⛈️',
  71: 'Nieve ligera ❄️',
  73: 'Nieve moderada ❄️',
  75: 'Nieve fuerte ❄️',
  80: 'Chubascos ligeros 🌦️',
  81: 'Chubascos moderados 🌧️',
  82: 'Chubascos fuertes ⛈️',
  95: 'Tormenta eléctrica ⛈️',
  96: 'Tormenta con granizo ⛈️',
  99: 'Tormenta severa ⛈️',
};

export async function geocodeCity(city, country = '') {
  if (!city) return null;
  const key = `${city}|${country}`.toLowerCase().trim();
  if (geoCache.has(key)) return geoCache.get(key);

  try {
    const q = encodeURIComponent(city.trim());
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=5&language=es&format=json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const results = data.results || [];
    if (!results.length) {
      geoCache.set(key, null);
      return null;
    }
    let pick = results[0];
    if (country) {
      const cLow = country.toLowerCase();
      const matched = results.find(
        (r) =>
          (r.country && r.country.toLowerCase().includes(cLow)) ||
          (r.country_code && r.country_code.toLowerCase() === cLow)
      );
      if (matched) pick = matched;
    }
    const loc = {
      name: pick.name,
      country: pick.country || country,
      lat: pick.latitude,
      lon: pick.longitude,
      elevation: typeof pick.elevation === 'number' ? Math.round(pick.elevation) : null,
    };
    geoCache.set(key, loc);
    return loc;
  } catch {
    return null;
  }
}

export async function fetchMatchWeather(match) {
  const sport = match.sport;
  const venue = match.venue || {};
  const city = venue.city || '';
  const country = venue.country || '';
  const isIndoor = Boolean(venue.indoor) || INDOOR_SPORTS.has(sport);

  // Check known altitude immediately even if indoor (altitude STILL matters in Denver/Utah/Mexico/La Paz!)
  const cityLow = city.toLowerCase().trim();
  let knownElev = null;
  for (const [k, v] of Object.entries(HIGH_ALTITUDE_CITIES)) {
    if (cityLow.includes(k)) {
      knownElev = v;
      break;
    }
  }

  const cacheKey = `${cityLow}|${country.toLowerCase()}|${(match.dateISO || '').slice(0, 13)}`;
  if (weatherCache.has(cacheKey)) {
    return { ...weatherCache.get(cacheKey), isIndoor };
  }

  if (!city) {
    return {
      available: false,
      isIndoor,
      elevation: knownElev,
      summary: isIndoor ? 'Estadio techado (sin clima externo)' : 'Ciudad por confirmar',
      alerts: [],
    };
  }

  const loc = await geocodeCity(city, country);
  if (!loc) {
    return {
      available: false,
      isIndoor,
      elevation: knownElev,
      summary: isIndoor ? `Techado en ${city}` : `Sede: ${city}`,
      alerts: knownElev && knownElev >= 1400 ? [`⛰️ Altitud elevada (~${knownElev} msnm): afecta resistencia y vuelo de pelota`] : [],
    };
  }

  const elevation = loc.elevation ?? knownElev;

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m` +
      `&forecast_days=4&timezone=UTC`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('weather_err');
    const data = await res.json();

    // Find hourly slot closest to kickoff (UTC)
    const targetMs = match.dateISO ? new Date(match.dateISO).getTime() : Date.now();
    const times = data.hourly?.time || [];
    let idx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < times.length; i++) {
      const diff = Math.abs(new Date(times[i] + 'Z').getTime() - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        idx = i;
      }
    }

    const tempC = Math.round(data.hourly.temperature_2m[idx]);
    const humidity = Math.round(data.hourly.relative_humidity_2m[idx]);
    const rainProb = Math.round(data.hourly.precipitation_probability[idx] ?? 0);
    const rainMm = +(data.hourly.precipitation[idx] ?? 0).toFixed(1);
    const windKmh = Math.round(data.hourly.wind_speed_10m[idx]);
    const code = data.hourly.weather_code[idx];
    const condition = WMO_LABELS[code] || 'Condiciones variables';

    const alerts = [];
    if (elevation && elevation >= 1500) {
      alerts.push(`⛰️ Altitud extrema (${elevation} msnm): bola más rápida y mayor fatiga física`);
    } else if (elevation && elevation >= 1000) {
      alerts.push(`⛰️ Altitud media (${elevation} msnm): ligera aceleración del juego`);
    }

    if (!isIndoor) {
      if (rainProb >= 60 || rainMm >= 1.0) {
        alerts.push(`🌧️ Alerta lluvia (${rainProb}%, ${rainMm} mm): cancha pesada/lenta y posibles pausas`);
      }
      if (tempC >= 32) {
        alerts.push(`🥵 Calor extremo (${tempC}°C, ${humidity}% hum.): alto desgaste en 2do/3er set o 2do tiempo`);
      } else if (tempC <= 3) {
        alerts.push(`🥶 Frío intenso (${tempC}°C): pelota más pesada y juego más trabado`);
      }
      if (windKmh >= 25) {
        alerts.push(`💨 Viento fuerte (${windKmh} km/h): afecta saques, centros y tiros largos`);
      }
      if (humidity >= 80 && tempC >= 24) {
        alerts.push(`💧 Humedad alta (${humidity}%): superficie más pesada y mayor deshidratación`);
      }
    }

    const result = {
      available: true,
      isIndoor,
      city: loc.name,
      country: loc.country,
      elevation,
      tempC,
      humidity,
      rainProb,
      rainMm,
      windKmh,
      condition,
      summary: isIndoor
        ? `Techado (${loc.name}${elevation ? `, ${elevation} msnm` : ''}) · Exterior ${tempC}°C`
        : `${condition} · ${tempC}°C · Hum ${humidity}% · Viento ${windKmh} km/h · Lluvia ${rainProb}%`,
      alerts,
    };
    weatherCache.set(cacheKey, result);
    return result;
  } catch {
    return {
      available: false,
      isIndoor,
      city: loc.name,
      country: loc.country,
      elevation,
      summary: isIndoor ? `Techado (${loc.name})` : `Sede: ${loc.name}`,
      alerts: elevation && elevation >= 1500 ? [`⛰️ Altitud elevada (${elevation} msnm)`] : [],
    };
  }
}
