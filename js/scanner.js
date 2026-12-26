// SportIQ 24/7 v13 — Draftea Ticket Forensic Multi-Photo OCR Scanner
// Supports:
//  1) Multi-Photo Queue OCR (shared Tesseract.js v5 worker across 1..N screenshots with auto-deduplication)
//  2) HD Dark-UI Canvas Preprocessor (upscale to 1500px + unsharp mask + gamma lift + inversion + overlapping slices)
//  3) Resilient Draftea Stacked-Card Parser (GANA PA 90', EMPATE, AMBOS ANOTAN, GOLES TOTALES ↑/↓, 3-letter codes,
//     crest-artifact stripping & OCR-dropped-decimal odds rescue)
//  4) Levenshtein Typo-Tolerant Multi-Sport Matcher + Shin De-Vig Odds Fallback (never bogus 50% when odds exist!)
//  5) 5,000-Trial Correlated Whole-Ticket Monte Carlo + Weakest-Link "What-If" Optimizer

import { APP_CONFIG, americanToDecimal } from './config.js';
import {
  clampProb,
  normalCDF,
  pointsOverProb,
  dixonColesSoccerMatrix,
  tennisMarkovModel,
  computeEVandKelly,
  normalizeSearchText,
  expandQueryTokens,
} from './math.js';

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let tesseractLoadPromise = null;

// =========================================================================
// 1. ON-DEMAND TESSERACT.JS LOADER & HD DARK-UI CANVAS PREPROCESSOR
// =========================================================================
function loadTesseract() {
  if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = TESSERACT_CDN;
    sc.async = true;
    sc.onload = () => (globalThis.Tesseract ? resolve(globalThis.Tesseract) : reject(new Error('Tesseract no inicializó')));
    sc.onerror = () => reject(new Error('No se pudo cargar el motor OCR (revisa conexión a internet)'));
    document.head.appendChild(sc);
  });
  return tesseractLoadPromise;
}

function loadImageFromFile(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen subida'));
    };
    img.src = url;
  });
}

/**
 * HD Dark-UI Preprocessor engineered specifically for Draftea mobile & scrolling screenshots:
 *  - Upscales narrow captures (e.g. 260px–600px scrolling screenshots) up to ~1500px wide so tiny dim fonts stay crisp
 *  - Slices tall scrolling tickets into overlapping 1400px chunks so Tesseract never downscales 17-leg tickets to mush
 *  - Detects dark UI -> lifts dim gray text via gamma curve, inverts to black-on-white & applies crisp sharpening
 */
function preprocessImageSlicesForOCR(img) {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const lowResWarning = natW < 460 && natH / Math.max(1, natW) >= 2.5;
  // Smooth bicubic upscale for narrow screenshots (keeps anti-aliased edges Tesseract v5 LSTM expects!)
  const scale = natW < 900 ? Math.min(3.2, 1400 / Math.max(1, natW)) : natW < 1200 ? 1.3 : 1.0;

  const targetW = Math.round(natW * scale);
  const fullH = Math.round(natH * scale);
  const maxSliceH = 1600;
  const overlap = 150;

  const slices = [];
  let y = 0;
  while (y < fullH) {
    const sh = Math.min(maxSliceH, fullH - y);
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, y / scale, natW, sh / scale, 0, 0, targetW, sh);

    const imgData = ctx.getImageData(0, 0, targetW, sh);
    const d = imgData.data;

    let lumaSum = 0;
    let samples = 0;
    for (let i = 0; i < d.length; i += 16) {
      lumaSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      samples++;
    }
    const avgLuma = lumaSum / Math.max(1, samples);
    const isDarkUI = avgLuma < 128;

    // Smooth anti-aliased inversion (NO destructive binary clipping that breaks thin dark-UI fonts!)
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (isDarkUI) {
        const lifted = Math.pow(lum / 255, 0.56) * 255;
        let inv = 255 - lifted;
        inv = Math.max(0, Math.min(255, (inv - 128) * 1.32 + 136));
        d[i] = d[i + 1] = d[i + 2] = inv;
      } else {
        const stretch = Math.max(0, Math.min(255, (lum - 128) * 1.24 + 128));
        d[i] = d[i + 1] = d[i + 2] = stretch;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    slices.push(canvas);
    if (y + sh >= fullH) break;
    y += maxSliceH - overlap;
  }
  return { slices, natW, natH, lowResWarning };
}

export async function runImageOCR(fileOrBlob, onProgress = () => {}) {
  return runMultiImageOCR([fileOrBlob], onProgress);
}

// Runs ONE shared Tesseract worker across 1..N uploaded screenshots cleanly & fast!
export async function runMultiImageOCR(files, onProgress = () => {}) {
  const list = Array.from(files || []).filter(Boolean);
  if (!list.length) return '';

  onProgress(`Cargando motor OCR HD (Español + Inglés) para ${list.length} foto(s)...`);
  const Tesseract = await loadTesseract();

  const worker = await Tesseract.createWorker('spa+eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        const pct = Math.round((m.progress || 0) * 100);
        onProgress(`Leyendo texto HD (OCR): ${pct}%...`);
      }
    },
  });

  const chunks = [];
  let hadLowRes = false;
  try {
    for (let fIdx = 0; fIdx < list.length; fIdx++) {
      onProgress(`Optimizando foto ${fIdx + 1} de ${list.length} (contraste HD)...`);
      const img = await loadImageFromFile(list[fIdx]);
      const { slices, natW, natH, lowResWarning } = preprocessImageSlicesForOCR(img);
      if (lowResWarning) hadLowRes = true;
      for (let sIdx = 0; sIdx < slices.length; sIdx++) {
        const sliceTag = slices.length > 1 ? ` · parte ${sIdx + 1}/${slices.length}` : '';
        onProgress(`Escaneando foto ${fIdx + 1}/${list.length} (${natW}×${natH}px)${sliceTag}...`);
        const { data } = await worker.recognize(slices[sIdx]);
        if (data?.text?.trim()) chunks.push(data.text.trim());
      }
    }
  } finally {
    await worker.terminate();
  }

  if (hadLowRes) {
    onProgress('⚠️ Captura larga muy comprimida detectada: para 100% precisión usa 2-3 capturas normales con ➕.');
  }

  return chunks.join('\n').trim();
}

// =========================================================================
// 2. MULTI-SPORT DRAFTEA TICKET PARSER (v13 — Immune to Crest & Badge OCR Noise!)
// =========================================================================
const NOISE_LINE_RE = /^(mi entrada|¡?entrada creada!?|resumen de tu entrada|balance disponible|desliza para jugar|ver todos|disponible para selecciones|creado:|draftea|entrada$|monto$|momio$|ganancia|ganancia potencial|\$\s*[\d,]+(?:\.\d{2})?\s*ganancia|\d{1,2}:\d{2}\s*(am|pm)?$|\d{1,2}%$|^[x×✕\s\.\-\|_©®]+$)/i;
const FOOTER_STOP_RE = /^(?:monto\b|desliza para jugar|disponible para selecciones|ver todos\b|(?:basketball|f[uú]tbol|tenis|nfl|nhl|nba|mlb|parlay)\s*\+\d+%?|booster\b|\$\s*\d+.*\d+[.,]\d{2}x)/i;
const BARE_HEADER_RE = /^(?:gana(?:\s+pa)?|empate|goles totales|puntos totales|juegos totales|tiros de esquina|tarjetas|doble oportunidad|ambos anotan|h[aá]ndicap|spread|resultado final)$/i;

// Common Draftea 3-letter soccer / pro team abbreviations (e.g. "VEN vs MON", "FCU vs HOF")
const DRAFTEA_CODE_MAP = {
  riy: 'Al Riyadh',
  hil: 'Al Hilal',
  rav: 'Rio Ave',
  ben: 'Benfica',
  ath: 'Athletic Club',
  bet: 'Real Betis',
  che: 'Chelsea',
  avl: 'Aston Villa',
  fam: 'Famalicao',
  por: 'FC Porto',
  int: 'Inter Milan',
  laz: 'Lazio',
  spo: 'Sporting CP',
  est: 'Estoril',
  clu: 'Club Brugge',
  cha: 'Charleroi',
  lee: 'Leeds United',
  ful: 'Fulham',
  bri: 'Brighton',
  bha: 'Brighton',
  whu: 'West Ham',
  nor: 'Norwich',
  ips: 'Ipswich Town',
  bre: 'Brentford',
  tot: 'Tottenham',
  bou: 'Bournemouth',
  hul: 'Hull City',
  liv: 'Liverpool',
  new: 'Newcastle',
  mci: 'Manchester City',
  mun: 'Manchester United',
  cov: 'Coventry City',
  ata: 'Atalanta',
  nap: 'Napoli',
  dep: 'Deportivo La Coruna',
  rma: 'Real Madrid',
  atm: 'Atletico Madrid',
  fcb: 'Barcelona',
  cel: 'Celta Vigo',
  ray: 'Rayo Vallecano',
  mal: 'Malaga',
  get: 'Getafe',
  lev: 'Levante',
  ala: 'Alaves',
  elc: 'Elche',
  fio: 'Fiorentina',
  bol: 'Bologna',
  gen: 'Genoa',
  udi: 'Udinese',
  nfo: 'Nottingham Forest',
  eve: 'Everton',
  sun: 'Sunderland',
  cry: 'Crystal Palace',
  fre: 'Freiburg',
  stu: 'Stuttgart',
  s04: 'Schalke 04',
  bmg: 'Borussia Monchengladbach',
  nec: 'NEC Nijmegen',
  ado: 'ADO Den Haag',
  ol: 'Olympique Lyonnais',
  lyo: 'Olympique Lyonnais',
  nan: 'Nancy',
  ven: 'Venezia',
  mon: 'Monza',
  fcu: 'Union Berlin',
  hof: 'Hoffenheim',
  psg: 'Paris Saint-Germain',
  bay: 'Bayern Munich',
  bvb: 'Borussia Dortmund',
  ars: 'Arsenal',
  // Euroliga, NBA & Liga MX codes (Draftea / Caliente / Bet365 / Codere)
  rmb: 'Real Madrid',
  bar: 'FC Barcelona',
  oly: 'Olympiacos',
  pao: 'Panathinaikos',
  fen: 'Fenerbahce',
  efs: 'Anadolu Efes',
  par: 'Partizan',
  mac: 'Maccabi Tel Aviv',
  bos: 'Celtics',
  bkn: 'Nets',
  lal: 'Lakers',
  gsw: 'Warriors',
  sas: 'Spurs',
  min: 'Timberwolves',
  okc: 'Thunder',
  cle: 'Cavaliers',
  hou: 'Rockets',
  phi: '76ers',
  mia: 'Heat',
  nyk: 'Knicks',
  mem: 'Grizzlies',
  chi: 'Bulls',
  den: 'Nuggets',
  dal: 'Mavericks',
  phx: 'Suns',
  gtw: 'Georgetown',
  con: 'UConn',
  uconn: 'UConn',
  connecticut: 'UConn',
  boise: 'Boise State',
  unm: 'New Mexico',
  dayton: 'Dayton',
  ame: 'América',
  caz: 'Cruz Azul',
  gdl: 'Chivas',
  tig: 'Tigres',
  mty: 'Monterrey',
  pum: 'Pumas',
  tol: 'Toluca',
};

function expandAbbrevCode(token) {
  const k = String(token || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return DRAFTEA_CODE_MAP[k] || token;
}

// Reject pure-digit/OCR-garbage fragments like '"23 11385' or 'o 0 (a' so they never become bogus legs!
function isRealTeamToken(s) {
  const clean = String(s || '').trim();
  if (clean.length < 2) return false;
  const letters = (clean.match(/[a-zA-ZÁÉÍÓÚÑáéíóúñ]/g) || []).length;
  const digits = (clean.match(/\d/g) || []).length;
  if (letters < 2) return false;
  if (!/[a-zA-ZÁÉÍÓÚÑáéíóúñ]{2,}/.test(clean)) return false;
  if (digits > letters) return false;
  return true;
}

// Strip Draftea team-crest OCR artifacts on the left of team names ("+ Nottingham Forest", "by] Bologna", "de Sunderland", "& Everton", "E Crystal Palace")
function cleanTeamCrestNoise(raw) {
  let s = String(raw || '').trim();
  // Remove leading punctuation/crest symbols and 1-2 char lowercase/bracket garbage tokens
  for (let pass = 0; pass < 3; pass++) {
    s = s
      .replace(/^[\s+\-&*#@|<>«»•·~=_()\[\]{}©®™0-9:;.,'"/\\]+/, '')
      .replace(/^(?:by\]|by\)|de\s+(?=[A-ZÁÉÍÓÚÑ])|en\s+(?=[A-ZÁÉÍÓÚÑ])|el\s+(?=[A-ZÁÉÍÓÚÑ])|la\s+(?=[A-ZÁÉÍÓÚÑ])|al\s+(?=[A-ZÁÉÍÓÚÑ])|[a-zA-Z][\]\)\.,]\s+|[a-z]{1,2}\s+(?=[A-ZÁÉÍÓÚÑ])|[EOBQCeo]\s+(?=[A-ZÁÉÍÓÚÑ]))/, '')
      .trim();
  }
  // Remove trailing odds or stray symbols
  s = s
    .replace(/\b\d{1,3}[.,]\d{2}\s*[x×]?\s*$/i, '')
    .replace(/\s+\d{3}\.?$/, '')
    .replace(/[«»|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

// Strip Draftea badge OCR noise ("PA", "PA(I)", "90'", "MN", "MO", "MATO", "OANA", "CANA", "ow A")
function cleanBadgeNoise(raw) {
  return String(raw || '')
    .replace(/\b(?:pa(?:\([il1]\))?|90['’`´]?|mn|mo|m0|mato|cana|oana|qana|sana|gana|ow\s+a|pa90)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDecimalOddsFromLine(str, isHeaderLine = false) {
  const s = String(str || '').trim();
  // 1) Standard Draftea "1.46x", "3.33x", "1,55 x"
  const mDecX = s.match(/\b(\d{1,3}[.,]\d{2})\s*[x×]\b/i);
  if (mDecX) {
    const val = parseFloat(mDecX[1].replace(',', '.'));
    if (val >= 1.01 && val <= 500) return +val.toFixed(2);
  }
  // 2) Decimal odd anywhere at end of line without 'x' (e.g. "3.25", "1.55")
  const mTrail = s.match(/(?:^|\s)(\d{1,2}[.,]\d{2})\.?\s*$/);
  if (mTrail) {
    const val = parseFloat(mTrail[1].replace(',', '.'));
    if (val >= 1.01 && val <= 99) return +val.toFixed(2);
  }
  // 3) OCR-dropped decimal point on 3-digit odds at end of a market line (e.g. "Rayo Vahecano 155." -> 1.55, "Nottingham For. 160" -> 1.60, "146x" -> 1.46)
  const mNoDotX = s.match(/\b([1-9]\d{2})\s*[x×]\b/i);
  if (mNoDotX) {
    const val = parseInt(mNoDotX[1], 10) / 100;
    if (val >= 1.01 && val <= 9.99) return +val.toFixed(2);
  }
  if (isHeaderLine) {
    const mNoDotTrail = s.match(/\s([1-5]\d{2})\.?\s*$/);
    if (mNoDotTrail) {
      const val = parseInt(mNoDotTrail[1], 10) / 100;
      if (val >= 1.02 && val <= 5.99) return +val.toFixed(2);
    }
  }
  // 4) American odds "-220" or "+145"
  const mAm = s.match(/(?:^|\s)([+-](?:1\d\d|[2-9]\d\d|\d{4}))(?:\s|$)/);
  if (mAm) {
    const dec = americanToDecimal(mAm[1]);
    if (dec && dec >= 1.01) return dec;
  }
  return null;
}

function extractOddsFromBlock(blk) {
  for (let i = 0; i < blk.length; i++) {
    const isHdr = i <= 1 || /^(?:gana|cana|oana|empate|ambos|goles|puntos|juegos|doble|resultado|linea|money|handicap|spread|total|mas de|menos de|over|under)/i.test(blk[i]);
    const o = extractDecimalOddsFromLine(blk[i], isHdr);
    if (o !== null) return o;
  }
  return null;
}

function cleanNoiseTokens(str) {
  return String(str || '')
    .replace(/\b\d{1,3}[.,]\d{2}\s*[x×]?\b/gi, '')
    .replace(/\b[0-9]+h[:\s]*[0-9]+m\b/gi, '')
    .replace(/\b(?:hoy|ma[ñn]ana|mafiana)\s*\([^)]*\)/gi, '')
    .replace(/^[x×✕«»]+\s*/i, '')
    .replace(/[🕒⏱️📅🔥⚡⚽🏀🎾🏈🏒⚾🥊✅❌•·|«»]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectMarketAndLine(blockText) {
  const low = normalizeSearchText(blockText);
  // Strip clock timestamps like "(08:45)" or "(14:45)" BEFORE detecting handicaps/numbers!
  const noClock = String(blockText || '').replace(/\(\s*\d{1,2}[:.;]\d{2}\s*\)/g, ' ').replace(/\b\d{1,2}:\d{2}\b/g, ' ');
  const rawLow = noClock.toLowerCase();

  // Extract threshold like "↓ 3.5", "↑ 1.5", "↑ 2.5", "Más de 2.5", "Menos de 3.5"
  const numMatch =
    rawLow.match(/(?:mas de|más de|menos de|over|under|[↑↓tv+]\s*|total(?:es)?|goles|puntos|juegos|corners|córners|tarjetas)\s*(?:90['’]?\s*)?(?:de\s*)?(\d{1,3}[.,]5)/i) ||
    rawLow.match(/\b(\d{1,3}[.,]5)\b/);
  let line = numMatch ? parseFloat(numMatch[1].replace(',', '.')) : null;
  // Rescue OCR-dropped dot on team goal lines like "Al Hilal 15" / "Al Hilal 35" / "Al Hilal 25" when TOTAL DE GOLES is present
  if (line === null && /total\s*de\s*goles|goles\s*totales/i.test(low)) {
    const mNoDot = rawLow.match(/(?:↑|↓|mas|más|menos|\s)(05|15|25|35|45)(?:\b|$)/);
    if (mNoDot) line = parseInt(mNoDot[1], 10) / 10;
  }

  if (/ambos\s*(?:equipos\s*)?(?:anotan|marcan)|\bbtts\b/i.test(low)) {
    const isNo = /\bno\b/i.test(low) && !/\bsi\b/i.test(low);
    return { marketType: isNo ? 'btts_no' : 'btts_yes', line: null };
  }
  if (/doble\s*oportunidad|o\s*empate|\b1x\b|\bx2\b/i.test(low)) {
    return { marketType: 'double_chance', line: null };
  }
  if (/\bempate\b|\bdraw\b/i.test(low) && !/sin empate|o empate/i.test(low)) {
    return { marketType: 'draw', line: null };
  }
  if (/corner|esquina/i.test(low)) {
    const isUnder = /menos|under|↓/i.test(rawLow);
    return { marketType: isUnder ? 'corners_under' : 'corners_over', line: line ?? 7.5 };
  }
  if (/tarjeta|amarilla|card/i.test(low)) {
    const isUnder = /menos|under|↓/i.test(rawLow);
    return { marketType: isUnder ? 'cards_under' : 'cards_over', line: line ?? 2.5 };
  }
  // Draftea "TOTAL DE GOLES" = Single-Team Total Goals (e.g. "Al Hilal · ↑ 3.5", "Liverpool · ↑ 1.5")!
  if (/total\s*de\s*goles/i.test(low)) {
    const isUnder = /menos\s*(?:de)?|under|↓/i.test(rawLow);
    return { marketType: isUnder ? 'team_under_goals' : 'team_over_goals', line: line ?? 1.5 };
  }
  // Strict Handicap guard: ONLY if explicit word handicap/spread OR valid signed half-point line (never clock "-45"!)
  if (/handicap|hándicap|spread/i.test(low) || /(?:^|\s)[+-]\d{1,2}\.5(?:\s|$)/.test(rawLow)) {
    const spM = rawLow.match(/(?:^|\s)([+-]\d{1,2}(?:[.,]5)?)(?:\s|$)/);
    const spVal = spM ? parseFloat(spM[1].replace(',', '.')) : null;
    if (spVal !== null && Math.abs(spVal) <= 28) {
      return { marketType: 'handicap', line: spVal };
    }
  }
  if (/goles\s*totales|puntos\s*totales|juegos\s*totales|menos\s*(?:de)?|under|↓/i.test(rawLow)) {
    if (/menos\s*(?:de)?|under|↓|\b[v↓]\s*\d[.,]5/i.test(rawLow) || (/goles\s*totales/i.test(rawLow) && line !== null && line >= 3.5 && !/↑|mas|más|over/i.test(rawLow))) {
      return { marketType: 'under_total', line: line ?? 3.5 };
    }
    return { marketType: 'over_total', line: line ?? 1.5 };
  }
  if (/mas\s*(?:de)?|más\s*(?:de)?|over|↑/i.test(rawLow)) {
    return { marketType: 'over_total', line: line ?? 1.5 };
  }
  if (/2\s*-\s*0|sets/i.test(low)) {
    return { marketType: 'sets_20', line: 2 };
  }
  return { marketType: 'winner', line: null };
}

export function parseTicketText(rawText) {
  const text = String(rawText || '').replace(/\r/g, '\n');
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 2);

  let ticketStake = null;
  let ticketMomio = null;
  const stakeM =
    text.match(/jugar\s*por\s*\$\s*(\d+(?:[.,]\d{1,2})?)/i) ||
    text.match(/(?:monto|entrada|apuesta)[^$\n]{0,18}\$\s*(\d+(?:[.,]\d{1,2})?)/i);
  if (stakeM) ticketStake = parseFloat(stakeM[1].replace(',', '.'));

  const momioM = text.match(/momio[^\d]{0,12}([\d,]+(?:[.,]\d{1,2})?)\s*[x×]/i);
  if (momioM) ticketMomio = parseFloat(momioM[1].replace(/,/g, ''));

  // V15 Draftea Header Detection:
  // Handles "Mañana (08:45) · RIY vs HIL", "Hoy (19:00)", "22/dic (14:00) · INT vs LAZ", "26/dic (06:30)", "Final · ATA (2) vs (2) NAP",
  // AND "TOTAL DE GOLES" / "GOLES TOTALES" / "GANA" / "EMPATE" / "AMBOS ANOTAN" even with leading crest junk ("Ly TOTAL DE GOLES")!
  const timeHeaderRe = /^(?:\d+h[:\s]*\d+m|\d{1,2}\s*[/\-]\s*(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\b|final\s*[•·\-–]?\s*[a-z]{2,4}|(?:hoy|ma[ñn]ana|mafiana|marana|[a-zñ]{3,8})\s*[\(\[]\s*\d{1,2}[:.;]\d{2})/i;
  const marketHeaderRe = /(?:^(?:(?:gana|cana|oana|qana|sana)\b|empate\b|spread\b|doble\s*oportunidad|ambos\s*anotan|h[aá]ndicap|resultado\s*final)|\btotal\s*de\s*goles\b|\bgoles\s*totales\b|\bpuntos\s*totales\b|\bjuegos\s*totales\b|\btiros\s*de\s*esquina\b|\btarjetas\b)/i;
  const hasDrafteaBlocks = lines.some((l) => timeHeaderRe.test(l) || marketHeaderRe.test(l));

  // Helper: detect a pure team-name line (e.g. "Georgetown Hoyas 20", "Connecticut Huskies 41", "Boise State Broncos")
  const isPureTeamLine = (l) => {
    if (!l || timeHeaderRe.test(l) || marketHeaderRe.test(l) || NOISE_LINE_RE.test(l)) return false;
    if (/^[↑↓tv+\-]\s*\d/i.test(l) || /\b\d{1,3}[.,]5\b/.test(l) || /^\d{1,2}[.,]\d{2}\s*[x×]?$/i.test(l)) return false;
    if (/[+-]\d{1,2}(?:[.,]5)?\s*$/.test(l)) return false; // e.g. "UNM -8.5" is a spread pick, not a bare team header
    const cleaned = cleanTeamCrestNoise(l.replace(/\s+\d{1,3}\s*$/, ''));
    return isRealTeamToken(cleaned) && cleaned.length >= 3;
  };

  const rawBlocks = [];
  if (hasDrafteaBlocks) {
    let cur = [];
    let currentMatchTeams = []; // Active Draftea SGP pair [Team A, Team B] shared across sub-markets!
    let pendingTeams = [];

    const flushCur = () => {
      if (!cur.length) return;
      const hasMkt = cur.some((c) => marketHeaderRe.test(c) || /[↑↓]\s*\d|mas\s+de|menos\s+de|[+-]\d+[.,]?5?/i.test(c));
      if (!hasMkt) {
        cur = [];
        return;
      }
      const hasVs = cur.some((c) => /\bvs\.?\b|\s@\s/i.test(c));
      if (!hasVs && currentMatchTeams.length >= 2) {
        cur.push(`${currentMatchTeams[0]} vs ${currentMatchTeams[1]}`);
      }
      rawBlocks.push(cur);
      cur = [];
    };

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li].replace(/^[x×✕•·\-–|]+\s*/i, '').trim();
      if (!line || line.length < 2) continue;

      if (FOOTER_STOP_RE.test(line) && (rawBlocks.length > 0 || cur.length >= 2)) {
        flushCur();
        break;
      }

      if (NOISE_LINE_RE.test(line)) {
        flushCur();
        pendingTeams = [];
        continue;
      }

      const isTimeHdr = timeHeaderRe.test(line);
      const isMktHdr = marketHeaderRe.test(line);

      // Any date/time/Final header starts a fresh match group and preserves inline "RIY vs HIL" / "ATA (2) vs (2) NAP"!
      if (isTimeHdr) {
        flushCur();
        pendingTeams = [];
        currentMatchTeams = [];
        const dateTagM = line.match(/^(\d{1,2}\s*[/\-]\s*(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)|final)/i);
        const scoreVsM = line.match(/([A-Za-z0-9]{2,5})\s*\((\d+)\)\s*vs\.?\s*\((\d+)\)\s*([A-Za-z0-9]{2,5})/i);
        const plainVsM = line.match(/([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ.\s]{2,28})\s+vs\.?\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ.\s]{2,28})/i);
        if (scoreVsM) {
          const left = expandAbbrevCode(scoreVsM[1]);
          const right = expandAbbrevCode(scoreVsM[4]);
          if (isRealTeamToken(left) && isRealTeamToken(right)) currentMatchTeams = [left, right];
          cur.push(`__META_SCORE__:${scoreVsM[2]}-${scoreVsM[3]}`);
          cur.push(`${left} vs ${right}`);
        } else if (plainVsM) {
          const left = expandAbbrevCode(cleanTeamCrestNoise(plainVsM[1].replace(/.*[\)\]\-·«»]/, '')));
          const right = expandAbbrevCode(cleanTeamCrestNoise(plainVsM[2]));
          if (dateTagM) cur.push(`__META_DATE__:${dateTagM[1]}`);
          if (isRealTeamToken(left) && isRealTeamToken(right)) {
            currentMatchTeams = [left, right];
            cur.push(`${left} vs ${right}`);
          }
        } else if (dateTagM) {
          cur.push(`__META_DATE__:${dateTagM[1]}`);
        }
        continue;
      }

      // Detect Draftea SGP Team Pair (2 consecutive team lines BEFORE a market header, e.g. "Georgetown Hoyas" + "Connecticut Huskies" followed by "GANA" or "PUNTOS TOTALES"!)
      const nextLine = (lines[li + 1] || '').replace(/^[x×✕•·\-–|]+\s*/i, '').trim();
      const nextNextLine = (lines[li + 2] || '').replace(/^[x×✕•·\-–|]+\s*/i, '').trim();
      const looksLikeSgpStart =
        isPureTeamLine(line) &&
        isPureTeamLine(nextLine) &&
        (marketHeaderRe.test(nextNextLine) || timeHeaderRe.test(nextNextLine) || (cur.length >= 2 && !BARE_HEADER_RE.test(cur[cur.length - 1])));

      if (looksLikeSgpStart) {
        flushCur();
        const tA = expandAbbrevCode(cleanTeamCrestNoise(line.replace(/\s+\d{1,3}\s*$/, '')));
        const tB = expandAbbrevCode(cleanTeamCrestNoise(nextLine.replace(/\s+\d{1,3}\s*$/, '')));
        currentMatchTeams = [tA, tB];
        pendingTeams = [];
        li++; // consume both team lines cleanly!
        continue;
      }

      if (isMktHdr) {
        if (pendingTeams.length >= 2) {
          currentMatchTeams = pendingTeams.slice(-2);
          pendingTeams = [];
        }
        if (cur.length >= 1) {
          const curIsMetaOnly = cur.every((c) => c.startsWith('__META_') || (/\bvs\.?\b/i.test(c) && !marketHeaderRe.test(c)));
          const prevIsBareOnly = cur.length === 1 && BARE_HEADER_RE.test(cur[0]);
          if (!curIsMetaOnly && !prevIsBareOnly) {
            flushCur();
            cur = [line];
            continue;
          }
        }
        cur.push(line);
        continue;
      }

      // If we haven't started a market block yet, buffer standalone team names
      if (!cur.length && isPureTeamLine(line)) {
        const tClean = expandAbbrevCode(cleanTeamCrestNoise(line.replace(/\s+\d{1,3}\s*$/, '')));
        pendingTeams.push(tClean);
        if (pendingTeams.length >= 2) currentMatchTeams = pendingTeams.slice(-2);
        continue;
      }

      cur.push(line);
    }
    flushCur();
  } else {
    for (const line of lines) {
      if (FOOTER_STOP_RE.test(line) && rawBlocks.length > 0) break;
      if (NOISE_LINE_RE.test(line)) continue;
      if (line.length < 3) continue;
      rawBlocks.push([line]);
    }
  }

  const parsedLegs = [];
  const seenDedup = new Set();

  rawBlocks.forEach((blk, idx) => {
    // Extract internal metadata tags (__META_DATE__, __META_SCORE__) cleanly
    let dateHint = '';
    let inlineScore = null;
    const cleanBlk = [];
    for (const item of blk) {
      if (item.startsWith('__META_DATE__:')) dateHint = item.slice('__META_DATE__:'.length);
      else if (item.startsWith('__META_SCORE__:')) {
        const sp = item.slice('__META_SCORE__:'.length).split('-').map(Number);
        if (sp.length === 2 && !Number.isNaN(sp[0]) && !Number.isNaN(sp[1])) inlineScore = { home: sp[0], away: sp[1] };
      } else cleanBlk.push(item);
    }
    if (!cleanBlk.length) return;

    const joined = cleanBlk.join(' · ');
    const odds = extractOddsFromBlock(cleanBlk);
    const { marketType, line } = detectMarketAndLine(joined);

    const teamCandidateLines = cleanBlk
      .filter((l) => !marketHeaderRe.test(l) && !/^[↑↓tv+\-]?\s*\d{1,2}[.,]5\b/i.test(l) && !/^\d{1,2}[.,]\d{2}\s*[x×]?$/i.test(l))
      .map((l) => cleanTeamCrestNoise(l.replace(/[↑↓]\s*\d{1,2}[.,]5.*$/i, '').trim()))
      .filter((l) => l.length >= 2);

    let matchupHint = '';
    const vsLine = cleanBlk.find((l) => /\bvs\.?\b|\s@\s/i.test(l));
    if (vsLine) {
      const parts = vsLine.split(/\bvs\.?\b|\s@\s/i);
      const a = expandAbbrevCode(cleanTeamCrestNoise(parts[0].replace(/.*[\)\]\-·«»]/, '')));
      const b = expandAbbrevCode(cleanTeamCrestNoise(parts[1] || ''));
      if (isRealTeamToken(a) && isRealTeamToken(b)) {
        matchupHint = `${a} vs ${b}`;
      } else {
        const fb = cleanNoiseTokens(vsLine);
        matchupHint = isRealTeamToken(fb) ? fb : '';
      }
    } else if (teamCandidateLines.length >= 2) {
      const validTeams = teamCandidateLines.filter(isRealTeamToken);
      const t1 = expandAbbrevCode(validTeams[0] || '');
      const t2 = expandAbbrevCode(validTeams[1] || '');
      if (isRealTeamToken(t1) && isRealTeamToken(t2)) matchupHint = `${t1} vs ${t2}`;
    }

    let pickTarget = '';
    const hdrLine = cleanBlk.find((l) => marketHeaderRe.test(l)) || cleanBlk[0] || '';
    if (marketType === 'team_over_goals' || marketType === 'team_under_goals') {
      // In Draftea "TOTAL DE GOLES", the team line is right below: "Al Hilal · ↑ 3.5" -> pickTarget = "Al Hilal"!
      const nonVsTeam = teamCandidateLines.find((tl) => !/\bvs\.?\b/i.test(tl));
      pickTarget = nonVsTeam ? expandAbbrevCode(nonVsTeam) : '';
    } else if (marketType === 'winner' || marketType === 'double_chance' || marketType === 'handicap') {
      // For SPREAD / Hándicap lines like "UNM -8.5", extract the team token right before the handicap number!
      const spreadPickLine = cleanBlk.find((l) => !marketHeaderRe.test(l) && /[+-]\d{1,2}(?:[.,]5)?\b/.test(l));
      if (marketType === 'handicap' && spreadPickLine) {
        const rawTeam = cleanTeamCrestNoise(spreadPickLine.replace(/[+-]\d{1,2}(?:[.,]5)?.*$/, '').trim());
        pickTarget = expandAbbrevCode(rawTeam) || rawTeam;
      } else {
        // V35.1: Isolate the picked team BEFORE any "· TeamA vs TeamB" matchup suffix so underdog picks never flip to home!
        const hdrBeforeSep = hdrLine.split(/\s*[·•|—]\s*/)[0] || hdrLine;
        const hdrPickOnly = /\b(?:vs\.?|@)\b/i.test(hdrBeforeSep)
          ? hdrBeforeSep.split(/\b(?:vs\.?|@)\b/i)[0]
          : hdrBeforeSep;
        const cleanedHdr = cleanTeamCrestNoise(cleanBadgeNoise(cleanNoiseTokens(hdrPickOnly)));
        if (cleanedHdr && cleanedHdr.length >= 3 && !/^(?:pa|90|si|no|empate|total|goles|spread|puntos|puntos\s+totales|handicap)$/i.test(cleanedHdr)) {
          const prefix = cleanedHdr.replace(/\.+$/, '').trim();
          const fullFromStack = teamCandidateLines.find((tl) => {
            const a = normalizeSearchText(tl);
            const b = normalizeSearchText(prefix);
            return b.length >= 3 && (a.startsWith(b.slice(0, Math.min(6, b.length))) || a.includes(b) || b.includes(a));
          });
          pickTarget = expandAbbrevCode(fullFromStack || prefix);
        } else if (teamCandidateLines.length) {
          const nonVsPick = teamCandidateLines.find((tl) => !/\bvs\.?\b/i.test(tl)) || teamCandidateLines[0];
          pickTarget = expandAbbrevCode(nonVsPick);
        }
      }
    }

    const dedupKey = normalizeSearchText(`${marketType}|${line ?? ''}|${pickTarget}|${matchupHint}`);
    if (dedupKey.length >= 5 && seenDedup.has(dedupKey)) return;
    seenDedup.add(dedupKey);

    const displayText = cleanNoiseTokens(joined);
    if (!displayText || displayText.length < 3) return;
    // Drop pure OCR garbage blocks (no real team name anywhere in matchupHint, pickTarget, or displayText)
    if (!isRealTeamToken(matchupHint) && !isRealTeamToken(pickTarget) && !isRealTeamToken(displayText.replace(/\b(?:mas|menos|over|under|puntos|goles|handicap|gana|total|vs)\b/gi, ''))) {
      return;
    }
    if (!odds && !matchupHint && !pickTarget && displayText.length < 6) return;

    parsedLegs.push({
      id: `leg_${Date.now()}_${idx}`,
      rawText: displayText,
      marketType,
      line,
      pickTarget: pickTarget.trim(),
      matchupHint: matchupHint.trim(),
      drafteaOdds: odds,
      dateHint,
      inlineScore,
    });
  });

  return {
    ticketStake,
    ticketMomio,
    legs: parsedLegs,
  };
}

// =========================================================================
// 3. SPORT-AWARE FUZZY + LEVENSHTEIN TYPO-TOLERANT MULTI-SPORT MATCHING
// =========================================================================
function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

function tokenMatchesFuzzy(qt, part) {
  if (qt === part) return true;
  if (qt.length >= 4 && part.includes(qt)) return true;
  if (part.length >= 4 && qt.includes(part)) return true;
  // Tolerate 1–2 char OCR typos like "vahecano" vs "vallecano" or "atletlco" vs "atletico"!
  if (qt.length >= 5 && part.length >= 5 && Math.abs(qt.length - part.length) <= 2) {
    const maxDist = Math.max(qt.length, part.length) >= 8 ? 2 : 1;
    if (levenshtein(qt, part) <= maxDist) return true;
  }
  return false;
}

function inferAllowedSports(leg) {
  const txt = normalizeSearchText(`${leg.rawText || ''} ${leg.matchupHint || ''}`);
  if (/corner|esquina|tarjeta|amarilla|ambos anotan|btts|\b1x\b|\bx2\b|doble oportunidad|\bempate\b/.test(txt)) {
    return new Set(['soccer']);
  }
  if (/goles totales|goles\b/.test(txt)) {
    return new Set(['soccer', 'nhl']);
  }
  if (/juegos totales|\bsets\b|2-0/.test(txt)) {
    return new Set(['tennis']);
  }
  if (/puntos totales|puntos\b/.test(txt)) {
    return new Set(['nba', 'ncaab', 'ncaaw', 'nfl', 'ncaaf']);
  }
  return null;
}

function teamSimilarity(queryNorm, team) {
  if (!queryNorm || !team) return 0;
  const qClean = queryNorm.trim();
  const qTokens = expandQueryTokens(qClean).filter((t) => t.length >= 2);
  if (!qTokens.length) return 0;

  const full = normalizeSearchText(team.fullName || team.name || '');
  const short = normalizeSearchText(team.name || '');
  const abbr = normalizeSearchText(team.abbr || '');

  if (qClean === full || qClean === short) return 1.25;

  const specBonus = (len) => Math.min(0.18, len * 0.012);
  if (full && full.length >= 4 && qClean.includes(full)) return 0.96 + specBonus(full.length);
  if (short && short.length >= 3 && qClean.includes(short)) return 0.90 + specBonus(short.length);
  if (abbr && abbr.length >= 2 && qTokens.includes(abbr)) return 0.88;

  const nameParts = full.split(' ').filter((w) => w.length >= 3);
  if (!nameParts.length) return 0;

  let hits = 0;
  for (const part of nameParts) {
    if (qTokens.some((qt) => tokenMatchesFuzzy(qt, part))) {
      hits++;
    }
  }
  return hits / Math.max(1, nameParts.length);
}

export function matchLegToDatabase(leg, allMatches) {
  const combinedQuery = normalizeSearchText(`${leg.pickTarget || ''} ${leg.matchupHint || ''} ${leg.rawText || ''}`);
  const pickQuery = normalizeSearchText(leg.pickTarget || leg.rawText || '');
  const allowedSports = inferAllowedSports(leg);
  const hasExplicitMatchup = /\bvs\.?\b|\s@\s/i.test(leg.matchupHint || leg.rawText || '');

  let bestMatch = null;
  let bestScore = 0;
  let pickedSide = 'home';

  for (const m of allMatches || []) {
    if (allowedSports && !allowedSports.has(m.sport)) continue;

    const sH = teamSimilarity(combinedQuery, m.home);
    const sA = teamSimilarity(combinedQuery, m.away);

    // STRICT BOTH-TEAMS GUARD: When ticket explicitly states "A vs B" (e.g. "TOR vs MIN" NHL),
    // NEVER falsely match a different team sharing 1 word (e.g. "Minnesota vs Grambling" NCAAW)!
    if (hasExplicitMatchup && (sH < 0.42 || sA < 0.42)) {
      continue;
    }

    let score = Math.max(sH, sA);
    if (sH >= 0.45 && sA >= 0.45) {
      score = 1.0 + (sH + sA) * 0.5;
    } else if (sH >= 0.90 || sA >= 0.90) {
      score = Math.max(sH, sA);
    } else {
      score *= 0.65;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMatch = m;
      const pH = teamSimilarity(pickQuery, m.home);
      const pA = teamSimilarity(pickQuery, m.away);
      pickedSide = pA > pH ? 'away' : 'home';
    }
  }

  if (bestScore < 0.85) {
    return { matched: false, match: null, pickedSide: 'home', matchConfidence: 0 };
  }

  return {
    matched: true,
    match: bestMatch,
    pickedSide,
    matchConfidence: Math.min(99, Math.round(bestScore * 55)),
  };
}

// =========================================================================
// 5. INDIVIDUAL LEG MATHEMATICAL AUDIT (% + VERDICT + TRAPS + SAFER ALTERNATIVE)
// =========================================================================
function soccerPoissonOverProb(lh, la, line) {
  const mat = dixonColesSoccerMatrix(lh, la);
  // Use exact Poisson sum for arbitrary thresholds (0.5, 1.5, 2.5, 3.5, 4.5, 5.5)
  if (line === 0.5) return mat.over05Pct;
  if (line === 1.5) return mat.over15Pct;
  if (line === 2.5) return mat.over25Pct;
  if (line === 3.5) return mat.over35Pct;
  const expTot = lh + la;
  const need = Math.floor(line) + 1;
  let cdf = 0;
  let fact = 1;
  for (let k = 0; k < need; k++) {
    if (k > 1) fact *= k;
    cdf += (Math.exp(-expTot) * Math.pow(expTot, k)) / fact;
  }
  return +(clampProb(1 - cdf, 0.03, 0.97) * 100).toFixed(1);
}

function singleTeamPoissonOverProb(lambdaTeam, line) {
  const lam = Math.max(0.15, Number(lambdaTeam) || 1.2);
  const need = Math.floor(line) + 1;
  let cdf = 0;
  let fact = 1;
  for (let k = 0; k < need; k++) {
    if (k > 1) fact *= k;
    cdf += (Math.exp(-lam) * Math.pow(lam, k)) / fact;
  }
  return +(clampProb(1 - cdf, 0.03, 0.97) * 100).toFixed(1);
}

function classifyLegVerdict(probPct, settledState = null) {
  if (settledState === 'won') return { code: 'won', label: '✅ YA GANADA', tone: 'win' };
  if (settledState === 'lost') return { code: 'lost', label: '❌ YA PERDIDA', tone: 'lose' };
  if (probPct >= 76) return { code: 'will_win', label: '🏆 VA A GANAR (Muy Alta)', tone: 'win' };
  if (probPct >= 60) return { code: 'can_win', label: '✅ PUEDE GANAR (Ventaja)', tone: 'good' };
  if (probPct >= 46) return { code: 'coinflip', label: '⚠️ VOLADO / PELIGROSO', tone: 'warn' };
  return { code: 'will_lose', label: '🚨 VA A PERDER (En Contra)', tone: 'lose' };
}

function formatMarketLabel(leg, match, pickedSide) {
  const sideName = match ? (pickedSide === 'home' ? match.home.name : match.away.name) : String(leg.pickTarget || '').replace(/[\s·•]+$/, '') || 'Selección';
  switch (leg.marketType) {
    case 'winner': return `Gana ${sideName}`;
    case 'double_chance': return `Doble Oportunidad ${sideName} o Empate`;
    case 'draw': return 'Empate (X)';
    case 'team_over_goals': return `${sideName} · Más de ${leg.line ?? 1.5} Goles (Equipo)`;
    case 'team_under_goals': return `${sideName} · Menos de ${leg.line ?? 1.5} Goles (Equipo)`;
    case 'over_total': return `Más de ${leg.line ?? 1.5} ${match?.sport === 'soccer' || match?.sport === 'nhl' ? 'Goles' : match?.sport === 'tennis' ? 'Juegos' : 'Puntos'}`;
    case 'under_total': return `Menos de ${leg.line ?? 2.5} ${match?.sport === 'soccer' || match?.sport === 'nhl' ? 'Goles' : match?.sport === 'tennis' ? 'Juegos' : 'Puntos'}`;
    case 'btts_yes': return 'Ambos Anotan — Sí';
    case 'btts_no': return 'Ambos Anotan — No';
    case 'corners_over': return `Más de ${leg.line ?? 7.5} Córners`;
    case 'corners_under': return `Menos de ${leg.line ?? 9.5} Córners`;
    case 'cards_over': return `Más de ${leg.line ?? 2.5} Tarjetas`;
    case 'cards_under': return `Menos de ${leg.line ?? 4.5} Tarjetas`;
    case 'handicap': return `Hándicap ${sideName} (${leg.line > 0 ? '+' : ''}${leg.line ?? 0})`;
    case 'sets_20': return `${sideName} Gana 2-0 en Sets`;
    default: return leg.rawText;
  }
}

// Build Column-2 Recommendation ("Por qué cambiarla — lo que la página cree que saldrá")!
function buildRecommendedSwap(leg, match, userProbPct, settledState) {
  if (settledState === 'won') {
    return {
      action: 'won',
      headline: '✅ Pata ya ganada',
      bestLabel: formatMarketLabel(leg, match, match && leg.pickedSide ? leg.pickedSide : 'home'),
      bestProbPct: 100,
      bestOdds: leg.drafteaOdds || 1.1,
      whyText: 'Resultado oficial cumplido en cancha.',
      swapLegPatch: null,
      backups: [],
    };
  }

  // Case A: Matched in ESPN -> propose exact highest-probability market from our live model!
  if (match && match.analysis) {
    const an = match.analysis;
    const candidates = [];

    // 1. Primary Winner / PA
    candidates.push({
      label: an.recAction,
      probPct: an.probPct,
      estOdds: an.estOdds,
      reason: `Favorito principal IA (${an.favName} · ${an.probPct}%)`,
      patch: { marketType: 'winner', line: null, pickTarget: an.favName, drafteaOdds: an.estOdds },
    });

    // 2. Soccer Double Chance 1X / X2
    if (match.sport === 'soccer' && an.poisson) {
      const dcP = an.favSide === 'home' ? an.poisson.doubleChance1XPct : an.poisson.doubleChanceX2Pct;
      const dcOdds = +Math.max(1.04, (100 / Math.max(10, dcP)) * 0.94).toFixed(2);
      candidates.push({
        label: `Doble Oportunidad ${an.favName} o Empate (${an.favSide === 'home' ? '1X' : 'X2'})`,
        probPct: dcP,
        estOdds: dcOdds,
        reason: `Protege empate (${an.poisson.drawPct}% Poisson)`,
        patch: { marketType: 'double_chance', line: null, pickTarget: an.favName, drafteaOdds: dcOdds },
      });
      if (an.poisson.over15Pct >= 72) {
        const o15Odds = +Math.max(1.06, (100 / an.poisson.over15Pct) * 0.94).toFixed(2);
        candidates.push({
          label: 'Más de 1.5 Goles del Partido',
          probPct: an.poisson.over15Pct,
          estOdds: o15Odds,
          reason: `Dixon-Coles proyecta ~${an.poisson.expectedTotal} goles totales`,
          patch: { marketType: 'over_total', line: 1.5, pickTarget: '', drafteaOdds: o15Odds },
        });
      }
    }

    // 3. Top Stat Markets (Corners, Cards, Rebounds, Assists, Threes, Games)
    for (const sm of an.statMarkets || []) {
      if (sm.key === 'winner' || sm.probPct < 70) continue;
      let patchType = null;
      if (sm.key === 'corners') patchType = 'corners_over';
      else if (sm.key === 'cards') patchType = 'cards_over';
      else if (sm.key === 'goals' || sm.key === 'points' || sm.key === 'games') {
        patchType = sm.dir === 'under' ? 'under_total' : 'over_total';
      } else if (sm.key === 'btts') patchType = sm.dir === 'no' ? 'btts_no' : 'btts_yes';
      if (!patchType) continue;
      const sOdds = +Math.max(1.05, (100 / sm.probPct) * 0.94).toFixed(2);
      candidates.push({
        label: sm.pickLabel,
        probPct: sm.probPct,
        estOdds: sOdds,
        reason: `${sm.projection} (${sm.detail})`,
        patch: { marketType: patchType, line: sm.line, pickTarget: '', drafteaOdds: sOdds },
      });
    }

    candidates.sort((a, b) => b.probPct - a.probPct);
    const top = candidates[0];
    const backups = candidates.slice(1, 3);

    if (userProbPct >= 74 && settledState !== 'lost') {
      return {
        action: 'keep',
        headline: '✅ Mantener — Ya está muy bien elegida',
        bestLabel: formatMarketLabel(leg, match, leg.pickedSide || 'home'),
        bestProbPct: userProbPct,
        bestOdds: leg.drafteaOdds || top?.estOdds || 1.2,
        whyText: 'Tu selección ya está dentro del bloque seguro de la página.',
        swapLegPatch: null,
        backups,
      };
    }

    return {
      action: 'swap',
      headline: settledState === 'lost' ? '❌ Ya falló — Esto era lo seguro:' : '🔄 Cambiar por lo que proyecta la IA:',
      bestLabel: top.label,
      bestProbPct: top.probPct,
      bestOdds: top.estOdds,
      whyText: top.reason,
      swapLegPatch: top.patch,
      backups,
    };
  }

  // Case B: Future match (>72h, e.g. Dec 26 Boxing Day) or outside ESPN feed -> smart structural suggestion!
  const isFutureDate = !!(leg.dateHint && !/final/i.test(leg.dateHint));
  if (userProbPct >= 72) {
    return {
      action: 'keep',
      headline: '✅ Mantener (Momio sólido)',
      bestLabel: formatMarketLabel(leg, null, 'home'),
      bestProbPct: userProbPct,
      bestOdds: leg.drafteaOdds || 1.25,
      whyText: isFutureDate
        ? `Partido del ${leg.dateHint} (fuera de ventana ESPN 72h), pero la cuota refleja alta probabilidad.`
        : 'La cuota refleja ventaja sólida.',
      swapLegPatch: null,
      backups: [],
    };
  }

  const looksNonSoccer =
    /puntos|spread|h[aá]ndicap|rebotes|asistencias|triples|yardas|td\b|ncaab|nba|nfl|nhl/i.test(`${leg.rawText || ''} ${leg.matchupHint || ''}`) ||
    (leg.line != null && leg.line >= 20);
  let adviceLabel = looksNonSoccer
    ? 'Quitar esta pata, bajar la línea o usar Ganador Directo (ML)'
    : 'Quitar esta pata o cambiar a Doble Oportunidad (1X/X2)';
  let adviceWhy = 'Riesgo elevado en parlay largo; conviene una línea más conservadora o partido con datos oficiales completos.';
  if (leg.marketType === 'team_over_goals' && (leg.line ?? 1.5) >= 2.5) {
    adviceLabel = `Bajar a ${leg.pickTarget || 'Equipo'} ↑ 0.5 / ↑ 1.5 Goles o Más de 1.5 del Partido (~76%+)`;
    adviceWhy = `Pedir ${Math.ceil(leg.line)}+ goles de un solo equipo es muy arriesgado; bajar 1 gol sube la probabilidad casi +25%.`;
  } else if (leg.marketType === 'team_over_goals') {
    adviceLabel = `Cambiar a Más de 1.5 Goles del Partido o Gana / 1X ${leg.pickTarget || 'Favorito'} (~74%+)`;
    adviceWhy = 'Depender de que un solo equipo meta 2+ goles es más volátil que sumar ambos equipos (↑1.5 del partido).';
  } else if (leg.marketType === 'over_total' && (leg.line ?? 2.5) >= 2.5) {
    adviceLabel = 'Bajar línea a Más de 1.5 Goles (~78%+)';
    adviceWhy = 'En combinadas largas, bajar de ↑2.5 a ↑1.5 evita caídas por marcadores 2-0 o 1-1.';
  } else if (leg.marketType === 'draw') {
    adviceLabel = 'Quitar Empate puro → Cambiar a 1X / X2 o ↑ 1.5 Goles';
    adviceWhy = 'El empate exacto solo se da ~26% de las veces en fútbol; destroza parlays largos.';
  }

  return {
    action: 'advice',
    headline: isFutureDate ? `📅 Juego del ${leg.dateHint} (>72h) — Sugerencia:` : '⚠️ Conviene ajustar esta pata:',
    bestLabel: adviceLabel,
    bestProbPct: Math.min(82, +(userProbPct + 20).toFixed(0)),
    bestOdds: null,
    whyText: adviceWhy,
    swapLegPatch: null,
    backups: [],
  };
}

export function evaluateScannedLeg(leg, allMatches) {
  const mRes = matchLegToDatabase(leg, allMatches);
  const reasons = [];
  const risks = [];
  let saferAlt = null;

  // Case 1: Match outside active 72h ESPN feed (e.g., Dec 26 future fixtures or Final with inline score)
  if (!mRes.matched) {
    // Check if Draftea screenshot ALREADY gave us the Final score (e.g. "Final · ATA (2) vs (2) NAP")!
    let settledState = null;
    const odds = leg.drafteaOdds;
    let probPct = 50;
    let sourceLabel = leg.dateHint
      ? `📅 Partido del ${leg.dateHint} (fuera de ventana ESPN 72h)`
      : '⚠️ Partido fuera del calendario ESPN 72h';

    if (leg.inlineScore) {
      const hS = leg.inlineScore.home;
      const aS = leg.inlineScore.away;
      const tot = hS + aS;
      const parts = (leg.matchupHint || '').split(/\bvs\.?\b/i);
      const isAwayPick = parts.length === 2 && normalizeSearchText(leg.pickTarget || '').length >= 3 && normalizeSearchText(parts[1]).includes(normalizeSearchText(leg.pickTarget).slice(0, 4));
      const teamS = isAwayPick ? aS : hS;
      if (leg.marketType === 'team_over_goals') settledState = teamS > (leg.line ?? 1.5) ? 'won' : 'lost';
      else if (leg.marketType === 'team_under_goals') settledState = teamS < (leg.line ?? 1.5) ? 'won' : 'lost';
      else if (leg.marketType === 'over_total') settledState = tot > (leg.line ?? 1.5) ? 'won' : 'lost';
      else if (leg.marketType === 'under_total') settledState = tot < (leg.line ?? 2.5) ? 'won' : 'lost';
      if (settledState) {
        probPct = settledState === 'won' ? 100 : 0;
        sourceLabel = `🏁 Marcador detectado en captura (${hS} - ${aS})`;
        reasons.push(`El marcador final leído de tu boleto fue ${leg.matchupHint || ''} (${hS}-${aS}).`);
      }
    }

    if (!settledState) {
      if (odds && odds >= 1.02) {
        probPct = +Math.max(5, Math.min(94, (1 / odds) * 94.5)).toFixed(1);
        sourceLabel = leg.dateHint
          ? `📅 Juego del ${leg.dateHint} · De-Vig de cuota (${odds.toFixed(2)}x)`
          : `📊 De-Vig de cuota (${odds.toFixed(2)}x sin vig ~5.5%)`;
        reasons.push(`La cuota ${odds.toFixed(2)}x implica una probabilidad real de ~${probPct}% descontando margen de casa.`);
        if (probPct < 55) risks.push('Probabilidad real baja para parlay largo (cuota alta = alto riesgo de tumbar el boleto).');
      } else {
        risks.push('Aún faltan >72h para este partido o no se detectó momio decimal en la captura; edita el momio para recalcular.');
      }
    }

    const verdict = classifyLegVerdict(probPct, settledState);
    const recommendedSwap = buildRecommendedSwap(leg, null, probPct, settledState);
    return {
      ...leg,
      matched: false,
      match: null,
      pickedSide: 'home',
      marketLabel: formatMarketLabel(leg, null, 'home'),
      probPct,
      estOdds: odds || +(Math.max(1.05, 100 / Math.max(10, probPct))).toFixed(2),
      verdict,
      sourceLabel,
      reasons,
      risks,
      saferAlt: recommendedSwap.action !== 'keep' ? recommendedSwap.bestLabel : null,
      recommendedSwap,
      hiddenRiskScore: null,
      isLive: false,
      settledState,
    };
  }

  const m = mRes.match;
  const side = mRes.pickedSide;
  const an = m.analysis;
  const liveIntel = m.state === 'in' ? an.liveIntel : null;
  const omni = an.omnisport;
  const marketLabel = formatMarketLabel(leg, m, side);

  const hScore = parseInt(m.home.score, 10);
  const aScore = parseInt(m.away.score, 10);
  const hasScores = !Number.isNaN(hScore) && !Number.isNaN(aScore);

  let probPct = 50;
  let settledState = null;

  // --- CHECK FINISHED OFFICIAL RESULT ---
  if (m.state === 'post' && hasScores) {
    const tot = hScore + aScore;
    const teamGoals = side === 'home' ? hScore : aScore;
    if (leg.marketType === 'winner') {
      const won = side === 'home' ? hScore > aScore : aScore > hScore;
      settledState = won ? 'won' : 'lost';
    } else if (leg.marketType === 'double_chance') {
      const won = side === 'home' ? hScore >= aScore : aScore >= hScore;
      settledState = won ? 'won' : 'lost';
    } else if (leg.marketType === 'draw') {
      settledState = hScore === aScore ? 'won' : 'lost';
    } else if (leg.marketType === 'team_over_goals' && leg.line !== null) {
      settledState = teamGoals > leg.line ? 'won' : 'lost';
    } else if (leg.marketType === 'team_under_goals' && leg.line !== null) {
      settledState = teamGoals < leg.line ? 'won' : 'lost';
    } else if (leg.marketType === 'over_total' && leg.line !== null) {
      settledState = tot > leg.line ? 'won' : 'lost';
    } else if (leg.marketType === 'under_total' && leg.line !== null) {
      settledState = tot < leg.line ? 'won' : 'lost';
    } else if (leg.marketType === 'btts_yes') {
      settledState = hScore > 0 && aScore > 0 ? 'won' : 'lost';
    } else if (leg.marketType === 'btts_no') {
      settledState = hScore === 0 || aScore === 0 ? 'won' : 'lost';
    } else if (leg.marketType === 'handicap' && leg.line !== null) {
      const diff = (side === 'home' ? hScore - aScore : aScore - hScore) + leg.line;
      settledState = diff > 0 ? 'won' : 'lost';
    }
    probPct = settledState === 'won' ? 100 : settledState === 'lost' ? 0 : 50;
    reasons.push(`Marcador oficial final: ${m.home.name} ${hScore} - ${aScore} ${m.away.name}.`);
  } else {
    // --- LIVE OR PRE-MATCH QUANTITATIVE EVALUATION ---
    const isFavPicked = side === an.favSide;
    const preHomeProb =
      m.sport === 'soccer' && an.poisson
        ? an.favSide === 'home'
          ? an.probPct
          : Math.max(4, 100 - an.probPct - an.poisson.drawPct)
        : an.favSide === 'home'
        ? an.probPct
        : 100 - an.probPct;
    const preAwayProb =
      m.sport === 'soccer' && an.poisson
        ? an.favSide === 'away'
          ? an.probPct
          : Math.max(4, 100 - an.probPct - an.poisson.drawPct)
        : an.favSide === 'away'
        ? an.probPct
        : 100 - an.probPct;

    const curHomeProb = liveIntel?.homeWinPct ?? preHomeProb;
    const curAwayProb = liveIntel?.awayWinPct ?? preAwayProb;
    const curDrawProb = liveIntel?.drawPct ?? an.poisson?.drawPct ?? 24;

    if (leg.marketType === 'winner') {
      probPct = side === 'home' ? curHomeProb : curAwayProb;
      if (liveIntel) {
        reasons.push(`🔴 En vivo (${m.statusDetail}, ${m.home.score}-${m.away.score}): ${liveIntel.liveVerdict}`);
      } else if (isFavPicked) {
        reasons.push(`Coincide con el favorito cuantitativo (${an.favName} · Confianza datos ${an.confidencePct}%).`);
      } else {
        risks.push(`⚠️ Vas en CONTRA del favorito matemático (${an.favName} tiene ${an.probPct}%).`);
      }
    } else if (leg.marketType === 'double_chance') {
      probPct = Math.min(97, (side === 'home' ? curHomeProb : curAwayProb) + curDrawProb);
      reasons.push(`Cubre victoria y empate (${curDrawProb.toFixed(0)}% empate protegido).`);
    } else if (leg.marketType === 'draw') {
      probPct = curDrawProb;
      if (probPct < 38) risks.push('El empate puro tiene probabilidad baja; alta exposición a un gol tardío.');
    } else if (leg.marketType === 'team_over_goals' || leg.marketType === 'team_under_goals') {
      const ln = leg.line ?? 1.5;
      const isOver = leg.marketType === 'team_over_goals';
      const lamTeam = an.poisson
        ? side === 'home'
          ? an.poisson.lambdaHome
          : an.poisson.lambdaAway
        : side === an.favSide
        ? 1.95
        : 1.05;
      const teamName = side === 'home' ? m.home.name : m.away.name;
      if (m.state === 'in' && hasScores) {
        const teamNow = side === 'home' ? hScore : aScore;
        if (isOver && teamNow > ln) {
          settledState = 'won';
          probPct = 100;
          reasons.push(`✅ ${teamName} ya anotó ${teamNow} goles (superó ${ln}).`);
        } else if (!isOver && teamNow > ln) {
          settledState = 'lost';
          probPct = 0;
          risks.push(`❌ ${teamName} ya anotó ${teamNow} goles (rebasó ${ln}).`);
        } else {
          const remLam = Math.max(0.15, lamTeam * 0.45);
          const pOv = singleTeamPoissonOverProb(remLam, Math.max(0.5, ln - teamNow));
          probPct = isOver ? pOv : +(100 - pOv).toFixed(1);
          reasons.push(`🔴 ${teamName} lleva ${teamNow} goles; Poisson proyecta ~${lamTeam} goles totales del equipo.`);
        }
      } else {
        const pOv = singleTeamPoissonOverProb(lamTeam, ln);
        probPct = isOver ? pOv : +(100 - pOv).toFixed(1);
        reasons.push(`Poisson proyecta ~${lamTeam} goles solo para ${teamName} frente a tu línea ${isOver ? '↑' : '↓'} ${ln}.`);
        if (probPct < 55) {
          risks.push(`Pedir ${isOver ? `${Math.ceil(ln)}+` : `máximo ${Math.floor(ln)}`} goles solo de ${teamName} tiene alta varianza (${probPct}%).`);
        }
      }
    } else if (leg.marketType === 'over_total' || leg.marketType === 'under_total') {
      const ln = leg.line ?? (m.sport === 'soccer' ? 2.5 : m.sport === 'nhl' ? 6.5 : 21.5);
      const isOver = leg.marketType === 'over_total';
      if (m.state === 'in' && hasScores) {
        const curTot = hScore + aScore;
        if (isOver && curTot > ln) {
          settledState = 'won';
          probPct = 100;
          reasons.push(`✅ Línea ya superada en vivo (${curTot} actual > ${ln}).`);
        } else if (!isOver && curTot > ln) {
          settledState = 'lost';
          probPct = 0;
          risks.push(`❌ Línea ya rebasada en vivo (${curTot} actual > ${ln}).`);
        } else {
          const proj = liveIntel?.projFinalGoals ?? liveIntel?.projFinalTotal ?? (m.odds.overUnder || curTot + 2);
          const pOv = m.sport === 'soccer'
            ? soccerPoissonOverProb(Math.max(0.1, (proj - curTot) * 0.55), Math.max(0.1, (proj - curTot) * 0.45), Math.max(0.5, ln - curTot))
            : pointsOverProb(proj, ln, m.sport);
          probPct = isOver ? pOv : +(100 - pOv).toFixed(1);
          reasons.push(`🔴 Ritmo vivo proyecta ~${proj} totales frente a tu línea ${ln}.`);
        }
      } else if (m.sport === 'soccer' && an.poisson) {
        const pOv = soccerPoissonOverProb(an.poisson.lambdaHome, an.poisson.lambdaAway, ln);
        probPct = isOver ? pOv : +(100 - pOv).toFixed(1);
        reasons.push(`Matriz Dixon-Coles proyecta ${an.poisson.expectedTotal} goles totales (${an.poisson.lambdaHome} vs ${an.poisson.lambdaAway}).`);
      } else if (m.sport === 'tennis' && an.tennisMarkov) {
        const tm = an.tennisMarkov;
        const pUnder = ln <= 19.5 ? 100 - tm.over195Pct : ln <= 20.5 ? 100 - tm.over205Pct : tm.under215Pct;
        probPct = isOver ? +(100 - pUnder).toFixed(1) : pUnder;
        reasons.push(`Cadena de Markov proyecta ~${tm.expectedGames} juegos (${tm.fav20Pct}% en 2 sets).`);
      } else {
        const proj = an.smartTotal?.projected ?? m.odds.overUnder ?? an.monteCarlo?.totalP50 ?? ln;
        const pOv = pointsOverProb(proj, ln, m.sport);
        probPct = isOver ? pOv : +(100 - pOv).toFixed(1);
        reasons.push(`Proyección ajustada por fatiga/clima: ~${proj} vs línea ${ln}.`);
      }
    } else if (leg.marketType === 'btts_yes' || leg.marketType === 'btts_no') {
      const isYes = leg.marketType === 'btts_yes';
      if (m.state === 'in' && hasScores && hScore > 0 && aScore > 0) {
        settledState = isYes ? 'won' : 'lost';
        probPct = isYes ? 100 : 0;
      } else {
        const bttsP = an.poisson?.bttsPct ?? 50;
        probPct = isYes ? bttsP : +(100 - bttsP).toFixed(1);
      }
      reasons.push(`Probabilidad Poisson de Ambos Anotan: ${an.poisson?.bttsPct ?? 50}%.`);
    } else if (leg.marketType === 'corners_over' || leg.marketType === 'corners_under') {
      const ln = leg.line ?? 7.5;
      const expC = 9.6 + ((an.poisson?.expectedTotal ?? 2.5) - 2.5) * 1.1;
      const pOv = pointsOverProb(expC, ln, 'nhl'); // ~2.15 corner SD
      probPct = leg.marketType === 'corners_over' ? pOv : +(100 - pOv).toFixed(1);
      reasons.push(`Estimación de volumen de córners: ~${expC.toFixed(1)} totales vs línea ${ln}.`);
    } else if (leg.marketType === 'cards_over' || leg.marketType === 'cards_under') {
      const ln = leg.line ?? 2.5;
      const expCards = (omni?.isDerby ? 5.2 : 4.1);
      const pOv = pointsOverProb(expCards, ln, 'nhl');
      probPct = leg.marketType === 'cards_over' ? pOv : +(100 - pOv).toFixed(1);
      reasons.push(`Intensidad disciplinaria proyecta ~${expCards.toFixed(1)} tarjetas${omni?.isDerby ? ' (Clásico caliente!)' : ''}.`);
    } else if (leg.marketType === 'handicap') {
      const sp = leg.line ?? 0;
      const sigma = m.sport === 'soccer' ? 1.35 : m.sport === 'nba' ? 12.1 : m.sport === 'ncaab' ? 11.4 : m.sport === 'nfl' ? 13.6 : 2.0;
      const sideProb = clampProb((side === 'home' ? curHomeProb : curAwayProb) / 100, 0.05, 0.95);
      const expMarginForSide = (Math.log(sideProb / (1 - sideProb)) / 1.702) * sigma;
      probPct = +(clampProb(normalCDF((expMarginForSide + sp) / sigma), 0.04, 0.96) * 100).toFixed(1);
      reasons.push(`Margen esperado para ${side === 'home' ? m.home.name : m.away.name}: ${expMarginForSide >= 0 ? '+' : ''}${expMarginForSide.toFixed(1)} vs hándicap ${sp > 0 ? '+' : ''}${sp}.`);
    } else if (leg.marketType === 'sets_20') {
      probPct = isFavPicked ? (an.tennisMarkov?.fav20Pct ?? 52) : Math.max(8, 100 - (an.tennisMarkov?.fav20Pct ?? 52) - (an.tennisMarkov?.threeSetsPct ?? 30));
    }

    // Surface top real risks & Omnisport invisible factors for this match!
    for (const r of (an.risks || []).slice(0, 2)) risks.push(r);
    if (omni?.factors?.length) {
      const topOmni = omni.factors.find((f) => f.impact === 'risk') || omni.factors[0];
      if (topOmni && !risks.some((x) => x.includes(topOmni.title.slice(0, 14)))) {
        (topOmni.impact === 'risk' ? risks : reasons).push(`${topOmni.icon} ${topOmni.title}`);
      }
    }

    // Suggest a safer alternative if leg is risky (<66%)
    if (!saferAlt && probPct < 66 && settledState === null) {
      if (m.sport === 'soccer' && leg.marketType === 'winner' && an.poisson) {
        const dc = side === 'home' ? an.poisson.doubleChance1XPct : an.poisson.doubleChanceX2Pct;
        if (dc >= probPct + 12) saferAlt = `Cambiar a Doble Oportunidad (${side === 'home' ? '1X' : 'X2'} · ${dc}%)`;
      } else if (an.optimalPlay && an.optimalPlay.probPct >= probPct + 10) {
        saferAlt = `Mejor opción en este partido: ${an.optimalPlay.label} (${an.optimalPlay.probPct}%)`;
      }
    }
  }

  probPct = +Math.max(0, Math.min(100, probPct)).toFixed(1);
  const verdict = classifyLegVerdict(probPct, settledState);
  const estOdds =
    leg.drafteaOdds ||
    (leg.marketType === 'winner' && side === an.favSide ? an.estOdds : +(Math.max(1.04, (100 / Math.max(8, probPct)) * 0.95)).toFixed(2));
  const recommendedSwap = buildRecommendedSwap({ ...leg, pickedSide: side }, m, probPct, settledState);

  return {
    ...leg,
    matched: true,
    match: m,
    pickedSide: side,
    marketLabel,
    probPct,
    estOdds,
    verdict,
    sourceLabel: m.state === 'in'
      ? `🔴 Telemetría EN VIVO (${m.leagueLabel} · ${m.statusDetail})`
      : m.state === 'post'
      ? `🏁 Resultado Oficial (${m.leagueLabel})`
      : `🧠 Super-Inteligencia (${m.leagueLabel} · Conf. ${an.confidencePct}%)`,
    reasons,
    risks,
    saferAlt: saferAlt || (recommendedSwap.action === 'swap' ? `${recommendedSwap.bestLabel} (${recommendedSwap.bestProbPct}%)` : null),
    recommendedSwap,
    hiddenRiskScore: omni?.hiddenRiskScore ?? 20,
    isLive: m.state === 'in',
    settledState,
  };
}

// =========================================================================
// 6. WHOLE-TICKET CORRELATED 5,000-TRIAL MONTE CARLO & WEAKEST-LINK AUDITOR
// =========================================================================
export function auditTicketPortfolio(evaluatedLegs, stake = 25) {
  if (!evaluatedLegs.length) return null;

  const n = evaluatedLegs.length;
  const anyAlreadyLost = evaluatedLegs.some((l) => l.settledState === 'lost');
  const allAlreadyWon = evaluatedLegs.every((l) => l.settledState === 'won');

  // Detect same-game legs (correlation penalty/coupling!)
  const byMatchUid = new Map();
  for (const l of evaluatedLegs) {
    if (l.matched && l.match?.uid) {
      byMatchUid.set(l.match.uid, (byMatchUid.get(l.match.uid) || 0) + 1);
    }
  }
  const sameGameDuplicates = Array.from(byMatchUid.values()).filter((c) => c > 1).length;

  // Deterministic 5,000-trial Monte Carlo simulation of the FULL ticket
  const trials = 5000;
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let winAll = 0;
  let missByOne = 0;
  let totalHitsSum = 0;
  let totalOdds = 1;
  for (const l of evaluatedLegs) totalOdds *= Math.max(1.01, Number(l.estOdds) || 1.15);
  totalOdds = +Math.min(25000, totalOdds).toFixed(2);

  for (let t = 0; t < trials; t++) {
    // Shared random shock per match UID models same-game correlation cleanly
    const matchShock = new Map();
    let hits = 0;
    for (const l of evaluatedLegs) {
      const p = clampProb(l.probPct / 100, 0, 1);
      if (p >= 0.999) { hits++; continue; }
      if (p <= 0.001) continue;

      let u = rng();
      if (l.matched && l.match?.uid && (byMatchUid.get(l.match.uid) || 0) > 1) {
        if (!matchShock.has(l.match.uid)) matchShock.set(l.match.uid, rng());
        u = u * 0.72 + matchShock.get(l.match.uid) * 0.28;
      }
      if (u < p) hits++;
    }
    totalHitsSum += hits;
    if (hits === n) winAll++;
    else if (hits === n - 1) missByOne++;
  }

  const winAllPct = anyAlreadyLost ? 0 : allAlreadyWon ? 100 : +((winAll / trials) * 100).toFixed(1);
  const missByOnePct = +((missByOne / trials) * 100).toFixed(1);
  const expectedHits = +(totalHitsSum / trials).toFixed(1);
  const estPayout = +(stake * totalOdds).toFixed(2);
  const ev = computeEVandKelly(Math.max(0.5, winAllPct), totalOdds, stake);

  // Weakest-link "What-If" optimizer!
  const activeLegs = evaluatedLegs.filter((l) => l.settledState !== 'won');
  const sortedWeak = [...activeLegs].sort((a, b) => a.probPct - b.probPct);
  const weakest = sortedWeak[0] || null;
  let whatIfText = '';
  if (weakest && n >= 2 && !anyAlreadyLost) {
    const withoutWeak = evaluatedLegs.filter((l) => l.id !== weakest.id);
    const pWithout = +(
      withoutWeak.reduce((acc, l) => acc * (l.probPct / 100), 1) * 100
    ).toFixed(1);
    if (pWithout > winAllPct + 2) {
      whatIfText = `🔗 Eslabón más débil: "${weakest.marketLabel}" (${weakest.probPct}%). Si la quitas o la cambias, tu probabilidad de ganar sube de ${winAllPct}% → ${pWithout}%!`;
    }
  }

  let overallVerdict;
  if (allAlreadyWon) {
    overallVerdict = { tone: 'win', title: '🏆 ¡BOLETO GANADO!', subtitle: 'Todas tus selecciones ya se cumplieron oficialmente.' };
  } else if (anyAlreadyLost) {
    overallVerdict = { tone: 'lose', title: '❌ BOLETO CAÍDO', subtitle: 'Al menos una pata ya perdió oficialmente — revisa abajo cuál falló y por qué.' };
  } else if (winAllPct >= 42) {
    overallVerdict = { tone: 'win', title: '💎 BOLETO SÓLIDO (Alta Probabilidad)', subtitle: `Gran estructura matemática (${winAllPct}% de cobrar todo · ~${expectedHits}/${n} patas esperadas).` };
  } else if (winAllPct >= 20) {
    overallVerdict = { tone: 'good', title: '✅ BOLETO COMPETITIVO (Con Valor)', subtitle: `Posibilidad real de cobro (${winAllPct}%), pero vigila las patas amarillas/rojas abajo.` };
  } else if (winAllPct >= 7) {
    overallVerdict = { tone: 'warn', title: '🚀 BOLETO SOÑADOR (Riesgo Medio-Alto)', subtitle: `Probabilidad de cobrar todo: ${winAllPct}% (hay ${missByOnePct}% de chance de quedarte a solo 1 pata).` };
  } else {
    overallVerdict = { tone: 'lose', title: '🚨 ALTO RIESGO / MUCHAS TRAMPAS', subtitle: `Solo ${winAllPct}% de probabilidad conjunta de ganar todo — limpia las patas rojas señaladas abajo.` };
  }

  const countWillWin = evaluatedLegs.filter((l) => l.verdict.code === 'will_win' || l.verdict.code === 'won').length;
  const countCanWin = evaluatedLegs.filter((l) => l.verdict.code === 'can_win').length;
  const countRisk = evaluatedLegs.filter((l) => l.verdict.code === 'coinflip').length;
  const countWillLose = evaluatedLegs.filter((l) => l.verdict.code === 'will_lose' || l.verdict.code === 'lost').length;

  return {
    count: n,
    winAllPct,
    missByOnePct,
    expectedHits,
    totalOdds,
    stake,
    estPayout,
    ev,
    sameGameDuplicates,
    weakest,
    whatIfText,
    overallVerdict,
    breakdown: { countWillWin, countCanWin, countRisk, countWillLose },
  };
}
