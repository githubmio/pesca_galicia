/* =========================================================================
   Pesca Galicia — capturas.js
   -------------------------------------------------------------------------
   Conclusiones: cruza las jornadas de «Lo que hemos pescado» con las
   condiciones de cada día (previsión exportada o histórico de Open-Meteo)
   y calcula cuándo y en qué horarios se pesca más.

     1. Importar capturas (fichero JSON o Google Drive)
     2. Posición de cada lugar (de la jornada, de «Mis pesqueros» o a mano)
     3. Condiciones de cada jornada: misma nota y factores que el
        calendario de actividad (actividad.js), en su horario real
     4. Conclusiones: por factor, por horario, ¿acierta la nota?, CSV

   Solo jornadas de Mar, Puerto y Embarcación (la previsión es marina).
   Depende de app.js, actividad.js y sync.js (se carga después).
   ========================================================================= */
'use strict';

const CAPTURAS = {
  version: '38',
  entornos: ['Playa', 'Espigón', 'Rocas', 'Mar', 'Puerto', 'Embarcación'],   // v31: «Mar» se desglosa en Playa, Espigón y Rocas
  minN: 3,               // salidas mínimas para sacar una conclusión de un grupo
  ratio: 1.3,            // un grupo destaca si rinde un 30 % más que la media
  exportKm: 2,           // previsión exportada válida si está a menos de 2 km
  cacheV: 1,
};
const LS_CAP = { data: 'pg.capturas', lugares: 'pg.lugares', cond: 'pg.condiciones' };

const capGet = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const capSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('No queda espacio en el móvil para guardar esto'); return false; } };
const normTxt = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const cc = { tab: 'concl', species: '', running: false, progress: null };

/* ---------------------------------------------------------------------- */
/* 1. IMPORTAR                                                            */
/* ---------------------------------------------------------------------- */
function parseCapturas(obj) {
  const src = obj?.db || obj;
  if (!src || !Array.isArray(src.jornadas) || !Array.isArray(src.capturas)) {
    throw new Error('El fichero no es de «Lo que hemos pescado» (faltan jornadas y capturas)');
  }
  // La copia comprimida de la previsión (pgPrev.gz) se queda en «Lo que hemos pescado»: aquí se lee cuando hace falta
  const jornadas = src.jornadas.filter((j) => j && !j.deleted && j.id)
    .map((j) => (j.pgPrev?.gz ? { ...j, pgPrev: { ...j.pgPrev, gz: null, conCopia: true } } : j));
  const ids = new Set(jornadas.map((j) => j.id));
  const capturas = src.capturas.filter((c) => c && !c.deleted && ids.has(c.jornadaId));
  return { jornadas, capturas };
}

function saveImport(data, source) {
  const rec = { importedAt: Date.now(), source, ...data };
  if (!capSet(LS_CAP.data, rec)) return;
  const mar = data.jornadas.filter((j) => CAPTURAS.entornos.includes(j.entorno)).length;
  toast(`Importadas ${data.jornadas.length} jornadas (${mar} de mar, puerto o embarcación) y ${data.capturas.length} capturas`);
  renderConcl();
}

/**
 * Las dos apps están en la misma dirección web y comparten lo guardado en el móvil:
 * si «Lo que hemos pescado» tiene datos aquí (los tuyos o los compartidos por el dueño),
 * Conclusiones los usa solos, sin importar ningún fichero. Se actualiza al abrir la pantalla.
 */
const LQ_LOCAL = 'lqhp.v1';
const LQ_SRC = '«Lo que hemos pescado» de este móvil';
function syncFromLq() {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(LQ_LOCAL)); } catch { return false; }
  if (!raw?.jornadas?.length) return false;
  let data;
  try { data = parseCapturas(raw); } catch { return false; }
  if (!data.jornadas.length) return false;
  const sig = `${data.jornadas.length}:${data.capturas.length}:${Math.max(0, ...raw.jornadas.map((x) => x.updatedAt || 0), ...raw.capturas.map((x) => x.updatedAt || 0))}`;
  const cur = capGet(LS_CAP.data, null);
  if (cur?.source === LQ_SRC && cur.sig === sig) return false;
  if (cur && cur.source !== LQ_SRC && cur.importedAt > Date.now() - 60000) return false;   // acaba de importar un fichero a mano
  capSet(LS_CAP.data, { importedAt: Date.now(), source: LQ_SRC, sig, ...data });
  return true;
}

function importFromFile(file) {
  const r = new FileReader();
  r.onload = () => {
    try { saveImport(parseCapturas(JSON.parse(String(r.result).replace(/^﻿/, ''))), 'fichero'); }
    catch (e) { toast(e.message || 'No se pudo leer el fichero', 6000); }
  };
  r.onerror = () => toast('No se pudo leer el fichero');
  r.readAsText(file);
}

/** Explica por qué Drive no deja ver el fichero de «Lo que hemos pescado» desde aquí */
async function driveWhyNot() {
  let lq = {};
  try { lq = JSON.parse(localStorage.getItem('lqhp.settings') || '{}') || {}; } catch { /* nada */ }
  const g = typeof clientIdParts === 'function' ? clientIdParts() : { id: '' };
  const lqId = String(lq.clientId || '').trim() || g.id;            // «Lo que hemos pescado» usa el de aquí si el suyo está vacío
  let me = '';
  try { me = (await (await driveFetch(`${DRIVE.api}/about?fields=user(emailAddress)`)).json()).user?.emailAddress || ''; } catch { /* nada */ }
  const end = (s) => `…${String(s).replace('.apps.googleusercontent.com', '').slice(-12)}`;
  const why = [];
  if (lqId && g.id && lqId !== g.id) why.push(`Las dos apps usan IDs de cliente distintos (Pesca Galicia ${end(g.id)}, Lo que hemos pescado ${end(lqId)}). Con el permiso que usan, cada ID solo ve los ficheros que creó él. Solución: pon el mismo en las dos, o deja vacío el de «Lo que hemos pescado» (Drive y datos) y usará el de aquí.`);
  if (me && lq.email && me.toLowerCase() !== String(lq.email).toLowerCase()) why.push(`Aquí estás conectado con ${me} y «Lo que hemos pescado» con ${lq.email}: cada una mira en un Drive distinto. Desconecta Drive en Ajustes y vuelve a conectar con ${lq.email}.`);
  if (!why.length) why.push(`No hay ningún «lo-que-hemos-pescado.json» creado con este ID${me ? ` en el Drive de ${me}` : ''}. Pasa si «Lo que hemos pescado» lo creó con otro ID de cliente (por ejemplo, antes de cambiarlo) o si todavía no ha guardado nada en Drive. Pulsa «Guardar en Drive ahora» en «Lo que hemos pescado» y prueba otra vez.`);
  const local = (() => { try { return !!JSON.parse(localStorage.getItem(LQ_LOCAL) || 'null')?.jornadas?.length; } catch { return false; } })();
  await pgAsk({ kind: 'info', title: 'No se ve el fichero de capturas en Drive', text: why.join(' ') + (local ? ' De todos modos no hace falta: las capturas de «Lo que hemos pescado» de este móvil ya se leen solas.' : ' Mientras, puedes usar «Cargar fichero».'), ok: 'Entendido', cancel: 'Cerrar' });
}

/** Lee lo-que-hemos-pescado.json de Drive. Solo es visible si las dos apps usan el mismo ID de cliente de Google. */
async function importFromDrive() {
  try {
    await getToken(true);
    const q = encodeURIComponent("name='lo-que-hemos-pescado.json' and trashed=false");
    const list = await (await driveFetch(`${DRIVE.api}/files?q=${q}&orderBy=modifiedTime%20desc&fields=files(id,modifiedTime)&spaces=drive`)).json();
    const f = list.files?.[0];
    if (!f) { await driveWhyNot(); return; }
    const j = await (await driveFetch(`${DRIVE.api}/files/${f.id}?alt=media`)).json();
    saveImport(parseCapturas(j), 'Google Drive');
  } catch (e) {
    toast(e.kind === 'noconfig' ? `Google Drive no está configurado: ${e.message}` : (e.message || 'No se pudo leer de Drive'), 7000);
  }
}

/* ---------------------------------------------------------------------- */
/* 2. POSICIÓN DE CADA LUGAR                                              */
/* ---------------------------------------------------------------------- */
/** Posiciones que traen las propias jornadas, por lugar (la más reciente) */
let lugarIdx = { key: null, map: new Map() };
function jornadaPosIndex() {
  const data = capGet(LS_CAP.data, null);
  const key = data?.importedAt ?? null;
  if (lugarIdx.key !== key) {
    const map = new Map();
    (data?.jornadas || []).filter((j) => j.lat != null && j.lon != null && j.lugar)
      .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)))
      .forEach((j) => map.set(normTxt(j.lugar), { lat: +j.lat, lon: +j.lon }));
    lugarIdx = { key, map };
  }
  return lugarIdx.map;
}
/**
 * v31: «Lo que hemos pescado» guarda el lugar sin «Puerto de», «Playa de»… (el tipo va aparte).
 * Se pasan a los nombres nuevos las posiciones guardadas aquí con los nombres viejos.
 */
const LUG_OLD = {
  'porto de cariño': ['Cariño', 'Puerto'], 'puerto de cariño': ['Cariño', 'Puerto'], 'puerto de celeiro (viveiro)': ['Celeiro', 'Puerto'], 'puerto de celeiro': ['Celeiro', 'Puerto'],
  'puerto de ribadeo': ['Ribadeo', 'Puerto'], 'playa de perros cerca de area longa': ['Lóngara', 'Playa'], 'playa area longa (san miguel de reinante)': ['Arealonga', 'Playa'],
  'rocas cerca playa as pasadas': ['Pasada', 'Playa'], 'portomarin sitio ac, pero debajo del puente': ['Portomarín sitio AC', ''], 'curso insua de seivane': ['Insua de Seivane', ''],
  'francos cola del embalse': ['Cola', 'Embalse'], 'cola del embalse': ['Cola', 'Embalse'],
};
function lugNuevo(k) {
  if (LUG_OLD[k]) return LUG_OLD[k];
  let m;
  if ((m = /^(?:puerto|porto)\s+(?:de|do|da|del)\s+(.+)$/.exec(k))) return [m[1], 'Puerto'];
  if ((m = /^(?:playa|praia)\s+(?:(?:de\s+la|de|da|do|das|dos|del)\s+)?(.+)$/.exec(k))) return [m[1].replace(/^\((.*)\)$/, '$1'), 'Playa'];
  if ((m = /^espig[oó]n\s+(?:(?:de|do|da|del)\s+)?(.+)$/.exec(k))) return [m[1], 'Espigón'];
  return null;
}
function migrateLugares() {
  if (localStorage.getItem('pg.lugaresV') === '31') return;
  const all = capGet(LS_CAP.lugares, {}), out = {};
  for (const [k, v] of Object.entries(all)) {
    const n = lugNuevo(k);
    if (!n) { out[k] = out[k] || v; continue; }
    const nk = normTxt(n[0]);
    if (!out[nk]) out[nk] = { ...v, nombre: n[0] };
    else out[`${nk}|${n[1]}`] = { ...v, nombre: n[0] };      // mismo nombre con otro tipo (p. ej. Cariño puerto y Cariño playa)
  }
  capSet(LS_CAP.lugares, out);
  localStorage.setItem('pg.lugaresV', '31');
}
function lugarPos(j) {
  if (j.lat != null && j.lon != null) return { lat: +j.lat, lon: +j.lon, src: 'jornada' };
  if (!j.lugar) return null;
  migrateLugares();
  const LL = capGet(LS_CAP.lugares, {}), L = LL[`${normTxt(j.lugar)}|${j.entorno || ''}`] || LL[normTxt(j.lugar)];
  if (L) return { lat: L.lat, lon: L.lon, src: 'lugar' };
  const s = getSpots().find((x) => normTxt(x.name) === normTxt(j.lugar));
  if (s) return { lat: s.lat, lon: s.lon, src: 'pesquero' };
  const o = jornadaPosIndex().get(normTxt(j.lugar));
  if (o) return { ...o, src: 'otra jornada' };
  return null;
}
function setLugar(nombre, lat, lon) {
  const all = capGet(LS_CAP.lugares, {});
  if (lat == null) delete all[normTxt(nombre)];
  else all[normTxt(nombre)] = { nombre, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
  capSet(LS_CAP.lugares, all);
}
function parseLatLon(s) {
  const m = String(s || '').replace(/\s+/g, ' ').match(/(-?\d+(?:[.,]\d+)?)\s*[, ;]\s*(-?\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const lat = +m[1].replace(',', '.'), lon = +m[2].replace(',', '.');
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/* ---------------------------------------------------------------------- */
/* 3. CONDICIONES DE CADA JORNADA                                         */
/* ---------------------------------------------------------------------- */
const MOMENTO_LUZ = {
  Amanecer: 'Amanecer', 'Mañana': 'Día', 'Mediodía': 'Día', 'Tarde': 'Día', Anochecer: 'Anochecer', Noche: 'Noche',
  // nombres antiguos de «Lo que hemos pescado» (antes de su versión 13)
  'Media mañana': 'Día', 'Media tarde': 'Día', 'Noche 1ª parte': 'Noche', 'Noche 2ª parte': 'Noche',
};
const minOfDay = (ms, ymd) => Math.round((ms - naiveMs(`${ymd}T00:00`)) / 60000);
const hmToMin = (s) => { const m = /^(\d{2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
const minToHM = (m) => `${pad2(Math.floor(m / 60) % 24)}:${pad2(Math.round(m % 60))}`;

function sunFor(ymd, lat, lon) {
  const t = SunCalc.getTimes(naiveToDate(naiveMs(`${ymd}T12:00`)), lat, lon);
  return { sr: minOfDay(toNaive(t.sunrise), ymd), ss: minOfDay(toNaive(t.sunset), ymd) };
}

/** Horario de la jornada en minutos del día: el apuntado o, si no, el que corresponde a su «momento» */
function jornadaWindow(j, pos) {
  const ini = hmToMin(j.horaInicio);
  if (ini != null) {
    let fin = hmToMin(j.horaFin);
    if (fin == null) fin = ini + 180;
    if (fin <= ini) fin += 1440;
    return { from: ini, to: Math.min(fin, 1440), src: 'horas' };
  }
  const { sr, ss } = sunFor(j.fecha, pos.lat, pos.lon);
  const W = {
    Amanecer: [sr - 60, sr + 60],
    'Mañana': [sr + 60, 720],
    'Mediodía': [720, 900],
    'Tarde': [900, ss - 60],
    Anochecer: [ss - 60, ss + 60],
    Noche: [ss + 60, 1440],          // sin hora apuntada: se toma la primera parte de la noche
    'Media mañana': [Math.min(sr + 60, 600), 720],
    'Media tarde': [900, Math.max(ss - 60, 960)],
    'Noche 1ª parte': [ss + 60, 1440],
    'Noche 2ª parte': [0, sr - 60],
  }[j.momento];
  return W ? { from: Math.max(0, W[0]), to: Math.min(1440, W[1]), src: 'momento' } : { from: 360, to: 1260, src: 'sin momento' };
}
const windowHours = (w) => {
  const out = [];
  for (let h = Math.floor(w.from / 60); h < Math.ceil(w.to / 60) && h < 24; h++) out.push(h);
  return out;
};

/** Previsión exportada del mismo día a menos de 2 km, si la hay (historial de sync.js) */
async function exportedFor(j, pos) {
  if (typeof histAll !== 'function') return null;
  try {
    const recs = (await histAll()).filter((r) => !r.deleted && r.json?.consulta?.fecha === j.fecha && r.json.datos
      && haversineKm(pos.lat, pos.lon, r.json.consulta.lat, r.json.consulta.lon) < CAPTURAS.exportKm);
    recs.sort((a, b) => String(b.json.consulta.descargadoEn).localeCompare(String(a.json.consulta.descargadoEn)));
    if (recs[0]?.json) return recs[0].json;
  } catch { /* sigue */ }
  return lqCopyFor(j);
}
/** La copia de la previsión guardada en la jornada de «Lo que hemos pescado» (comprimida) */
async function lqCopyFor(j) {
  try {
    if (!j.pgPrev?.conCopia || typeof DecompressionStream !== 'function') return null;
    const raw = JSON.parse(localStorage.getItem(LQ_LOCAL) || 'null');
    const gz = raw?.jornadas?.find((x) => x.id === j.id)?.pgPrev?.gz;
    if (!gz) return null;
    const bin = Uint8Array.from(atob(gz), (c) => c.charCodeAt(0));
    const js = JSON.parse(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
    return js?.datos ? js : null;
  } catch { return null; }
}

/** Datos históricos con la misma forma que fetchAll, para usar computeActivity */
async function fetchPastData(j, pos) {
  const D = j.fecha;
  const params = {
    latitude: pos.lat, longitude: pos.lon,
    hourly: 'pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,precipitation',
    wind_speed_unit: 'kmh', timezone: CONFIG.tz, start_date: addDays(D, -3), end_date: D,
  };
  let hourly;
  try {
    hourly = (await fetchJSON(`${CONFIG.forecastURL}?${qs(params)}`)).hourly;
  } catch {
    // Más de ~3 meses atrás: archivo histórico de previsiones de Open-Meteo
    hourly = (await fetchJSON(`https://historical-forecast-api.open-meteo.com/v1/forecast?${qs(params)}`)).hourly;
  }
  const port = nearestPort(pos.lat, pos.lon);
  const [mar, tides] = await Promise.allSettled([
    findMarinePoint(pos.lat, pos.lon, D),
    fetchOMTides(port, D, getSettings().tideOffsetMin),
  ]);
  const t = tides.status === 'fulfilled' ? addCoefficients(tides.value, port.springRange) : null;
  return {
    port: { name: port.name, springRange: port.springRange },
    forecast: null, marine: null, tides: t, pressure: null,
    activity: { v: 1, dates: [D, addDays(D, 1)], forecast: hourly, marine: mar.status === 'fulfilled' ? mar.value?.hourly : null, tides: null, errors: [] },
    warnings: [],
  };
}

const luna4 = (p) => (p < 0.125 || p >= 0.875 ? 'Nueva' : p < 0.375 ? 'Creciente' : p < 0.625 ? 'Llena' : 'Menguante');

/** Resumen de condiciones de una jornada en su horario */
function summarize(j, pos, d, src) {
  const w = jornadaWindow(j, pos);
  const q = { lat: pos.lat, lon: pos.lon, date: j.fecha, from: Math.floor(w.from / 60), to: Math.ceil(w.to / 60) };
  const A = computeActivity(q, d);
  const day = A.days[0];
  const hrs = windowHours(w).map((h) => day.hours[h]).filter((x) => x && x.score != null);
  if (!hrs.length) return { error: 'Sin datos del tiempo para ese horario' };
  const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const mid = hrs[Math.floor(hrs.length / 2)];
  const fac = Object.fromEntries(Object.keys(ACTIVIDAD.weights).map((k) => [k, mean(hrs.map((x) => x.f[k]?.s).filter((v) => v != null))]));
  const nota = Math.round(mean(hrs.map((x) => x.score)));
  const coast = coastFacing(pos.lat, pos.lon);
  const wv = mean(hrs.map((x) => x.f.viento?.v).filter((v) => v != null));
  const wdir = mid.f.viento?.dir;
  const rel = wdir == null ? null : angDiff(wdir, coast.deg) < 60 ? 'de mar' : angDiff(wdir, coast.deg) > 120 ? 'de tierra' : 'lateral';
  const best = day.windows[0];
  const hset = new Set(hrs.map((x) => x.h));
  const tideIcon = mid.f.marea?.icon;
  const sun = sunFor(j.fecha, pos.lat, pos.lon);
  const midMin = (w.from + w.to) / 2;
  const luz = MOMENTO_LUZ[j.momento]
    || (Math.abs(midMin - sun.sr) <= 90 ? 'Amanecer' : Math.abs(midMin - sun.ss) <= 90 ? 'Anochecer' : midMin > sun.sr && midMin < sun.ss ? 'Día' : 'Noche');
  return {
    v: CAPTURAS.cacheV, src,
    win: { from: w.from, to: w.to, src: w.src },
    nota, nivel: activityLevel(nota).name, fac,
    marea: tideIcon ? { fase: tideIcon === '≈' ? 'Repunte' : tideIcon === '▲' ? 'Llenante' : 'Vaciante', txt: mid.f.marea.txt } : null,
    coef: day.coefMax,
    presion: mid.f.presion ? { key: mid.f.presion.key, txt: mid.f.presion.txt } : null,
    ola: mean(hrs.map((x) => x.f.oleaje?.h).filter((v) => v != null)),
    viento: wv != null ? { v: wv, rel } : null,
    luz,
    luna: day.phase ? { grupo: luna4(day.phase.phase), nombre: day.phase.info?.name, ilum: Math.round(day.phase.fraction * 100) } : null,
    solunar: hrs.some((x) => x.f.solunar?.mark),
    mejor: best ? { desde: best.start, hasta: best.end, nota: best.score, dentro: best.hours.some((x) => hset.has(x.h)) } : null,
  };
}

const condKey = (j, pos) => [j.id, j.fecha, pos.lat.toFixed(3), pos.lon.toFixed(3), j.horaInicio || j.momento || '', j.horaFin || '', CAPTURAS.cacheV].join('|');

async function computeConditions(force = false) {
  if (cc.running) return;
  const data = capGet(LS_CAP.data, null);
  if (!data) return;
  const cache = force ? {} : capGet(LS_CAP.cond, {});
  const today = madridToday();
  const todo = data.jornadas.filter((j) => CAPTURAS.entornos.includes(j.entorno) && j.fecha && j.fecha <= today && lugarPos(j))
    .filter((j) => !cache[condKey(j, lugarPos(j))]);
  if (!todo.length) { toast('Las condiciones ya están calculadas'); renderConcl(); return; }
  if (!navigator.onLine) { toast('Sin conexión: hace falta para descargar los datos del tiempo'); return; }
  cc.running = true;
  let ok = 0, fail = 0, exp = 0;
  for (let i = 0; i < todo.length; i++) {
    const j = todo[i], pos = lugarPos(j);
    cc.progress = `Calculando condiciones: ${i + 1} de ${todo.length}…`;
    paintConclStatus();
    try {
      const ex = await exportedFor(j, pos);
      const d = ex ? ex.datos : await fetchPastData(j, pos);
      const sm = summarize(j, pos, d, ex ? 'previsión exportada' : 'histórico');
      if (sm.error) throw new Error(sm.error);
      cache[condKey(j, pos)] = sm;
      ok++; if (ex) exp++;
    } catch (e) {
      console.warn('[Pesca Galicia] Condiciones de', j.fecha, j.lugar, e);
      fail++;
    }
    if (i % 3 === 2) capSet(LS_CAP.cond, cache);
  }
  capSet(LS_CAP.cond, cache);
  cc.running = false; cc.progress = null;
  toast(`Condiciones calculadas: ${ok}${exp ? ` (${exp} con la previsión que exportaste)` : ''}${fail ? ` · ${fail} sin datos` : ''}`, 6000);
  renderConcl();
}

/* ---------------------------------------------------------------------- */
/* 4. CRUCE Y CONCLUSIONES                                                */
/* ---------------------------------------------------------------------- */
/** Una fila por jornada de mar: posición, horario, capturas y condiciones */
function joinedRows() {
  const data = capGet(LS_CAP.data, null);
  if (!data) return [];
  const cache = capGet(LS_CAP.cond, {});
  const sp = cc.species;
  const today = madridToday();
  return data.jornadas.filter((j) => CAPTURAS.entornos.includes(j.entorno) && j.fecha && j.fecha <= today).map((j) => {
    const pos = lugarPos(j);
    const cs = data.capturas.filter((c) => c.jornadaId === j.id && (!sp || normTxt(c.pez) === normTxt(sp)));
    const piezas = cs.reduce((a, c) => a + (+c.cantidad || 1), 0);
    const cond = pos ? cache[condKey(j, pos)] || null : null;
    return { j, pos, cs, piezas, cond, win: cond?.win || (pos ? jornadaWindow(j, pos) : null) };
  }).sort((a, b) => b.j.fecha.localeCompare(a.j.fecha));
}

const FACTORS = [
  { key: 'nivel', name: 'Nota de actividad', get: (r) => r.cond?.nivel, order: ['Muy alta', 'Alta', 'Media', 'Baja', 'Muy baja'] },
  { key: 'marea', name: 'Marea', get: (r) => r.cond?.marea?.fase, order: ['Llenante', 'Repunte', 'Vaciante'] },
  { key: 'coef', name: 'Coeficiente', get: (r) => (r.cond?.coef == null ? null : r.cond.coef < 60 ? 'Mareas muertas (<60)' : r.cond.coef <= 80 ? 'Medias (60–80)' : 'Vivas (>80)'), order: ['Vivas (>80)', 'Medias (60–80)', 'Mareas muertas (<60)'] },
  { key: 'presion', name: 'Presión', get: (r) => (r.cond?.presion ? ACTIVIDAD.pressureShort[r.cond.presion.key] : null), order: Object.values(ACTIVIDAD.pressureShort) },
  { key: 'ola', name: 'Oleaje', get: (r) => (r.cond?.ola == null ? null : r.cond.ola < 0.7 ? 'Poca mar (<0,7 m)' : r.cond.ola < 1.4 ? 'Moderada (0,7–1,4 m)' : r.cond.ola < 2 ? 'Alta (1,4–2 m)' : 'Mucha mar (≥2 m)'), order: ['Poca mar (<0,7 m)', 'Moderada (0,7–1,4 m)', 'Alta (1,4–2 m)', 'Mucha mar (≥2 m)'] },
  { key: 'viento', name: 'Viento', get: (r) => (!r.cond?.viento ? null : r.cond.viento.v < 10 ? 'Calma (<10 km/h)' : r.cond.viento.v >= 28 ? 'Fuerte (≥28 km/h)' : `Brisa ${r.cond.viento.rel || ''}`.trim()), order: ['Calma (<10 km/h)', 'Brisa de mar', 'Brisa lateral', 'Brisa de tierra', 'Fuerte (≥28 km/h)'] },
  { key: 'luz', name: 'Luz', get: (r) => r.cond?.luz || MOMENTO_LUZ[r.j.momento] || null, order: ['Amanecer', 'Día', 'Anochecer', 'Noche'] },
  { key: 'momento', name: 'Momento apuntado', get: (r) => ({ 'Media mañana': 'Mañana', 'Media tarde': 'Tarde', 'Noche 1ª parte': 'Noche', 'Noche 2ª parte': 'Noche' }[r.j.momento] || r.j.momento || null), order: ['Amanecer', 'Mañana', 'Mediodía', 'Tarde', 'Anochecer', 'Noche'] },
  { key: 'tipo', name: 'Tipo de pesca (apuntado)', get: (r) => { let t = r.j.tipoPesca; t = Array.isArray(t) ? t : t ? [t] : []; t = t.map((x) => (x === 'Flotador' ? 'Boya' : x)); return t.length ? t : null; }, order: ['Surfcasting', 'Spinning', 'Boya', 'Eging', 'Fondo', 'Metralleta', 'Jigs', 'Mosca', 'Carpfishing', 'Curricán', 'Jigging'] },
  { key: 'costa', name: 'Viento respecto a la costa (apuntado)', get: (r) => r.j.vientoCosta || null, order: ['De frente', 'De espalda', 'De lado (izquierda)', 'De lado (derecha)'] },
  { key: 'luna', name: 'Luna', get: (r) => r.cond?.luna?.grupo, order: ['Nueva', 'Creciente', 'Llena', 'Menguante'] },
  { key: 'solunar', name: 'Periodo solunar', get: (r) => (r.cond ? (r.cond.solunar ? 'Dentro de un periodo' : 'Fuera') : null), order: ['Dentro de un periodo', 'Fuera'] },
  { key: 'mejor', name: '¿Pescasteis en la mejor franja del día?', get: (r) => (r.cond?.mejor ? (r.cond.mejor.dentro ? 'Sí' : 'No') : null), order: ['Sí', 'No'] },
  { key: 'lugar', name: 'Lugar', get: (r) => r.j.lugar || null, order: [] },
];

function groupStats(rows, f) {
  const m = new Map();
  rows.forEach((r) => {
    const v = f.get(r);
    if (v == null) return;
    // Un dato puede tener varios valores (tipos de pesca): la jornada cuenta en cada uno
    (Array.isArray(v) ? v : [v]).forEach((k) => {
      const g = m.get(k) || { k, n: 0, piezas: 0, conCaptura: 0 };
      g.n++; g.piezas += r.piezas; if (r.piezas > 0) g.conCaptura++;
      m.set(k, g);
    });
  });
  const arr = [...m.values()].map((g) => ({ ...g, media: g.piezas / g.n, pct: g.conCaptura / g.n }));
  const ord = f.order || [];
  arr.sort((a, b) => (ord.indexOf(a.k) + 1 || 99) - (ord.indexOf(b.k) + 1 || 99) || b.media - a.media);
  return arr;
}

/** Correlación de Spearman (rangos) */
function spearman(xs, ys) {
  const n = xs.length;
  if (n < 4) return null;
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(n);
    for (let i = 0; i < n;) {
      let k = i; while (k + 1 < n && idx[k + 1][0] === idx[i][0]) k++;
      for (let t = i; t <= k; t++) r[idx[t][1]] = (i + k) / 2 + 1;
      i = k + 1;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (rx[i] - mx) * (ry[i] - my); dx += (rx[i] - mx) ** 2; dy += (ry[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}
const confidence = (n) => (n >= 10 ? 'bastante fiable' : n >= 5 ? 'tendencia' : 'indicio');

function autoConclusions(rows) {
  const valid = rows.filter((r) => r.cond);
  const total = rows.length;
  const avg = total ? rows.reduce((a, r) => a + r.piezas, 0) / total : 0;
  const out = [];
  FACTORS.filter((f) => f.key !== 'lugar' && f.key !== 'momento').forEach((f) => {
    const gs = groupStats(['luz', 'costa', 'tipo'].includes(f.key) ? rows : valid, f).filter((g) => g.n >= CAPTURAS.minN);
    if (gs.length < 2) return;
    const best = gs.reduce((a, b) => (b.media > a.media ? b : a));
    const worst = gs.reduce((a, b) => (b.media < a.media ? b : a));
    if (avg > 0 && best.media >= avg * CAPTURAS.ratio) {
      out.push({ ratio: best.media / Math.max(avg, 0.01), n: best.n,
        html: `<b>${esc(f.name)}: ${esc(best.k)}</b> — ${fmtNum(best.media, 1)} piezas por salida frente a ${fmtNum(avg, 1)} de media (${best.n} salidas${worst !== best ? `; lo peor, ${esc(worst.k)}: ${fmtNum(worst.media, 1)}` : ''}).` });
    }
  });
  out.sort((a, b) => b.ratio - a.ratio);
  return out.slice(0, 6);
}

/** Rendimiento por franjas de 2 h: piezas por hora pescada */
function hourBlocks(rows) {
  const blocks = Array.from({ length: 12 }, (_, i) => ({ from: i * 2, horas: 0, piezas: 0 }));
  rows.forEach((r) => {
    if (!r.win || r.win.to <= r.win.from) return;
    // Horas pescadas en cada franja (fracciones incluidas)
    const parts = [];
    for (let h = 0; h < 24; h++) {
      const ov = Math.max(0, Math.min(r.win.to, (h + 1) * 60) - Math.max(r.win.from, h * 60)) / 60;
      if (ov > 0) parts.push([h, ov]);
    }
    const tot = parts.reduce((a, p) => a + p[1], 0);
    if (!tot) return;
    parts.forEach(([h, ov]) => { blocks[Math.floor(h / 2)].horas += ov; });
    let spread = 0;
    r.cs.forEach((c) => {
      const n = +c.cantidad || 1;
      if (c.createdAt) {
        const p = madridParts(new Date(c.createdAt));
        if (`${p.year}-${p.month}-${p.day}` === r.j.fecha) { blocks[Math.floor(+p.hour / 2)].piezas += n; return; }
      }
      spread += n;
    });
    if (spread) parts.forEach(([h, ov]) => { blocks[Math.floor(h / 2)].piezas += spread * ov / tot; });
  });
  return blocks.map((b) => ({ ...b, rate: b.horas ? b.piezas / b.horas : null }));
}

/* ---------------------------------------------------------------------- */
/* 5. PANTALLA                                                            */
/* ---------------------------------------------------------------------- */
const CC_TABS = [
  { key: 'concl', name: 'Conclusiones' },
  { key: 'horas', name: 'Horarios' },
  { key: 'factores', name: 'Factores' },
  { key: 'jornadas', name: 'Jornadas' },
  { key: 'datos', name: 'Datos' },
];

function showConcl() {
  $('#results').hidden = true;
  $('#analysis').hidden = true;
  $('#concl').hidden = false;
  syncFromLq();
  renderConcl();
  $('#btnCcClose')?.focus();
}
function hideConcl() {
  $('#concl').hidden = true;
  state.map.invalidateSize();
}

function paintConclStatus() {
  const el = $('#ccStatus');
  if (!el) return;
  if (!cc.progress) syncFromLq();
  const data = capGet(LS_CAP.data, null);
  if (cc.progress) { el.textContent = cc.progress; return; }
  if (!data) { el.textContent = 'Sin capturas importadas'; return; }
  const rows = joinedRows();
  el.textContent = `${rows.length} jornadas de mar · ${rows.filter((r) => r.cond).length} con condiciones`;
}

function renderConcl() {
  const body = $('#ccBody');
  if (!body) return;
  const data = capGet(LS_CAP.data, null);
  const nav = $('#ccTabs');
  nav.innerHTML = CC_TABS.map((t) => `<button type="button" role="tab" class="res-tab" data-cctab="${t.key}" aria-selected="${t.key === cc.tab}">${esc(t.name)}</button>`).join('');
  // Selector de especie
  const sel = $('#ccSpecies');
  if (data) {
    const mar = new Set(data.jornadas.filter((j) => CAPTURAS.entornos.includes(j.entorno)).map((j) => j.id));
    const counts = {};
    data.capturas.filter((c) => mar.has(c.jornadaId)).forEach((c) => { counts[c.pez] = (counts[c.pez] || 0) + (+c.cantidad || 1); });
    sel.innerHTML = `<option value="">Todas las especies</option>${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([p, n]) => `<option value="${esc(p)}" ${p === cc.species ? 'selected' : ''}>${esc(p)} (${n})</option>`).join('')}`;
    sel.hidden = false;
  } else sel.hidden = true;
  paintConclStatus();

  if (!data || cc.tab === 'datos') { body.innerHTML = ccDatosHtml(data); bindCcDatos(); return; }
  const rows = joinedRows();
  const html = { concl: ccConclHtml, horas: ccHorasHtml, factores: ccFactoresHtml, jornadas: ccJornadasHtml }[cc.tab](rows);
  body.innerHTML = html;
  $('#ccCsv')?.addEventListener('click', () => downloadJoinedCsv(rows));
}

function ccWarnings(rows) {
  const w = [];
  const sinPos = rows.filter((r) => !r.pos && r.j.lugar).length;
  const sinLugar = rows.filter((r) => !r.j.lugar).length;
  const sinCond = rows.filter((r) => r.pos && !r.cond).length;
  const ceros = rows.filter((r) => r.piezas === 0).length;
  if (sinPos) w.push(`${sinPos} jornadas sin posición: asígnalas en la pestaña Datos.`);
  if (sinLugar) w.push(`${sinLugar} jornadas sin lugar: apúntalo en la app de capturas (pestaña Revisión).`);
  if (sinCond) w.push(`${sinCond} jornadas sin condiciones calculadas: pulsa «Calcular condiciones» en Datos.`);
  if (!ceros && !cc.species) w.push('No hay ninguna salida sin capturas: sin ellas no se puede saber qué condiciones son malas. Apúntalas en la app de capturas (empezar jornada y «Terminar»).');
  return w.length ? `<div class="note warn cc-warn">${w.map(esc).join('<br>')}</div>` : '';
}

function ccConclHtml(rows) {
  const n = rows.length;
  if (!n) return '<p class="loading-none">No hay jornadas de mar, puerto o embarcación en las capturas importadas.</p>';
  const piezas = rows.reduce((a, r) => a + r.piezas, 0);
  const conCap = rows.filter((r) => r.piezas > 0).length;
  const valid = rows.filter((r) => r.cond);
  const concl = autoConclusions(rows);
  const rho = spearman(valid.map((r) => r.cond.nota), valid.map((r) => r.piezas));
  const blocks = hourBlocks(rows).filter((b) => b.horas >= 2 && b.rate != null).sort((a, b) => b.rate - a.rate);
  const sp = cc.species ? ` de ${esc(cc.species)}` : '';
  return `
  ${ccWarnings(rows)}
  <section class="block"><h2>Resumen <span class="src">${esc(cc.species || 'Todas las especies')}</span></h2><div class="block-inner">
    <dl class="kv">
      <div><dt>Salidas de mar</dt><dd>${n}</dd></div>
      <div><dt>Piezas${sp}</dt><dd>${fmtNum(piezas)}</dd></div>
      <div><dt>Por salida</dt><dd>${fmtNum(piezas / n, 1)}</dd></div>
      <div><dt>Con captura</dt><dd>${Math.round(100 * conCap / n)} %</dd></div>
    </dl>
  </div></section>
  <section class="block"><h2>Qué parece funcionar <span class="src">Grupos de ${CAPTURAS.minN} salidas o más</span></h2><div class="block-inner">
    ${concl.length ? `<ul class="cc-list">${concl.map((c) => `<li>${c.html} <span class="cc-conf">${confidence(c.n)}</span></li>`).join('')}</ul>`
      : '<p class="note">Todavía no hay ningún grupo que destaque claramente. Hacen falta más salidas, sobre todo salidas sin capturas.</p>'}
    ${blocks.length ? `<p class="cc-best">Mejores horas según vuestras capturas: <b>${blocks.slice(0, 2).map((b) => `${pad2(b.from)}:00–${pad2((b.from + 2) % 24)}:00 (${fmtNum(b.rate, 1)} piezas/h)`).join('</b> y <b>')}</b>. Detalle en la pestaña Horarios.</p>` : ''}
  </div></section>
  <section class="block"><h2>¿Acierta la nota del calendario?</h2><div class="block-inner">
    ${valid.length >= 4 ? `<p>${rhoText(rho, valid.length)}</p>${statTable(groupStats(valid, FACTORS[0]))}` : '<p class="note">Hacen falta al menos 4 jornadas con condiciones calculadas.</p>'}
  </div></section>
  <p class="note">Con pocas salidas, una diferencia puede ser casualidad: «indicio» = menos de 5 salidas en el grupo, «tendencia» = 5 a 9, «bastante fiable» = 10 o más. Las capturas sin hora se reparten por igual en el horario de la jornada.</p>`;
}

function rhoText(rho, n) {
  if (rho == null) return 'No se puede calcular.';
  const a = Math.abs(rho);
  const fuerza = a < 0.1 ? 'ninguna relación' : a < 0.3 ? 'una relación débil' : a < 0.5 ? 'una relación moderada' : 'una relación fuerte';
  const signo = rho > 0.1 ? ': a más nota, más capturas' : rho < -0.1 ? ': a más nota, MENOS capturas (los pesos no os encajan)' : '';
  return `Entre la nota de vuestras salidas y las piezas hay ${fuerza} (ρ = ${fmtNum(rho, 2)}, ${n} salidas)${signo}.`;
}

function statTable(gs) {
  if (!gs.length) return '<p class="note">Sin datos.</p>';
  const max = Math.max(...gs.map((g) => g.media), 0.01);
  return `<table class="cc-tab"><thead><tr><th>Grupo</th><th>Salidas</th><th>Piezas/salida</th><th>Con captura</th></tr></thead><tbody>
    ${gs.map((g) => `<tr class="${g.n < CAPTURAS.minN ? 'cc-few' : ''}"><td>${esc(g.k)}</td><td>${g.n}</td>
      <td><span class="cc-bar" style="--w:${Math.round(100 * g.media / max)}%"></span>${fmtNum(g.media, 1)}</td><td>${Math.round(100 * g.pct)} %</td></tr>`).join('')}
  </tbody></table>`;
}

function ccHorasHtml(rows) {
  const b = hourBlocks(rows);
  const max = Math.max(...b.map((x) => x.rate || 0), 0.01);
  return `${ccWarnings(rows)}
  <section class="block"><h2>Piezas por hora pescada <span class="src">Franjas de 2 h</span></h2><div class="block-inner">
    <p class="note" style="margin-top:0">Para cada franja: horas que habéis pescado en ella y piezas por hora. Así no sale mejor una franja solo porque vais más a menudo.</p>
    <table class="cc-tab"><thead><tr><th>Franja</th><th>Horas pescadas</th><th>Piezas/h</th></tr></thead><tbody>
    ${b.map((x) => `<tr class="${x.horas < 2 ? 'cc-few' : ''}"><td>${pad2(x.from)}:00–${pad2((x.from + 2) % 24)}:00</td><td>${fmtNum(x.horas)}</td>
      <td>${x.rate == null ? '–' : `<span class="cc-bar" style="--w:${Math.round(100 * x.rate / max)}%"></span>${fmtNum(x.rate, 1)}`}</td></tr>`).join('')}
    </tbody></table>
    <p class="note">En gris, franjas con menos de 2 horas pescadas. Las horas salen de la hora de inicio y fin de cada jornada o, si no están, de su momento (amanecer = 1 h antes a 1 h después de la salida del sol, etc.).</p>
  </div></section>`;
}

function ccFactoresHtml(rows) {
  const valid = rows.filter((r) => r.cond);
  // Relación de cada factor del calendario con las capturas (para ajustar los pesos)
  const rels = Object.keys(ACTIVIDAD.weights).map((k) => {
    const v = valid.filter((r) => r.cond.fac?.[k] != null);
    return { k, w: ACTIVIDAD.weights[k], rho: spearman(v.map((r) => r.cond.fac[k]), v.map((r) => r.piezas)), n: v.length };
  });
  return `${ccWarnings(rows)}
  ${FACTORS.map((f) => `<section class="block"><h2>${esc(f.name)}</h2><div class="block-inner">${statTable(groupStats(['luz', 'momento', 'lugar', 'costa', 'tipo'].includes(f.key) ? rows : valid, f))}</div></section>`).join('')}
  <section class="block"><h2>Factores del calendario frente a vuestras capturas <span class="src">Para ajustar los pesos</span></h2><div class="block-inner">
    <table class="cc-tab"><thead><tr><th>Factor</th><th>Peso actual</th><th>Relación (ρ)</th><th>Salidas</th></tr></thead><tbody>
    ${rels.map((r) => `<tr><td>${ACTIVIDAD.labels[r.k]}</td><td>${Math.round(r.w * 100)} %</td><td>${r.rho == null ? '–' : fmtNum(r.rho, 2)}</td><td>${r.n}</td></tr>`).join('')}
    </tbody></table>
    <p class="note">ρ cerca de +1: cuando el factor puntúa alto, pescáis más; cerca de 0: no se nota; negativo: al revés de lo previsto. Con muchas salidas, un factor con ρ alto merece más peso en <code>actividad.js</code> y uno con ρ negativo, menos.</p>
  </div></section>`;
}

function ccJornadasHtml(rows) {
  return `${ccWarnings(rows)}
  <div class="actions" style="margin:0 0 10px"><button id="ccCsv" class="btn secondary" type="button">Descargar datos cruzados (CSV)</button></div>
  <div class="wg-scroll"><table class="cc-tab cc-wide"><thead><tr><th>Fecha</th><th>Lugar</th><th>Horario</th><th>Piezas</th><th>Nota</th><th>Marea</th><th>Coef.</th><th>Presión</th><th>Ola</th><th>Viento</th><th>Luna</th><th>Mejor franja</th><th>Fuente</th></tr></thead><tbody>
  ${rows.map((r) => { const c = r.cond; return `<tr>
    <td>${esc(r.j.fecha)}</td><td>${esc(r.j.lugar || '–')}</td>
    <td>${r.win ? `${minToHM(r.win.from)}–${minToHM(r.win.to)}${r.win.src === 'momento' ? '*' : ''}` : esc(r.j.momento || '–')}</td>
    <td><b>${fmtNum(r.piezas)}</b></td>
    <td>${c ? `<span class="act-badge lv-${activityLevel(c.nota).key}">${c.nota}</span>` : !r.pos ? 'sin posición' : '–'}</td>
    <td>${esc(c?.marea?.fase || '–')}</td><td>${c?.coef ?? '–'}</td>
    <td>${esc(c?.presion ? ACTIVIDAD.pressureShort[c.presion.key] : '–')}</td>
    <td>${c?.ola != null ? `${fmtNum(c.ola, 1)} m` : '–'}</td>
    <td>${c?.viento ? `${fmtNum(c.viento.v)} km/h ${esc(c.viento.rel || '')}` : '–'}</td>
    <td>${esc(c?.luna ? `${c.luna.grupo} (${c.luna.ilum} %)` : '–')}</td>
    <td>${c?.mejor ? `${pad2(c.mejor.desde)}–${pad2(c.mejor.hasta % 24)} h${c.mejor.dentro ? ' ✓' : ''}` : '–'}</td>
    <td>${esc(c?.src || '–')}</td></tr>`; }).join('')}
  </tbody></table></div>
  <p class="note">* Horario deducido del momento apuntado (no hay hora de inicio y fin). ✓ = pescasteis dentro de la mejor franja que daba el calendario.</p>`;
}

function ccDatosHtml(data) {
  const imp = data
    ? data.source === LQ_SRC
      ? `<p>${data.jornadas.length} jornadas y ${data.capturas.length} capturas leídas solas de ${esc(data.source)} (incluye lo que comparte contigo el dueño, si tu invitación lo permite). Se actualizan cada vez que abres Conclusiones.</p>`
      : `<p>Importadas ${data.jornadas.length} jornadas y ${data.capturas.length} capturas desde ${esc(data.source)}, el ${new Date(data.importedAt).toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'short' })}. Vuelve a importar cuando apuntéis salidas nuevas.</p>`
    : '<p><b>No hay capturas en este móvil.</b> Si usas «Lo que hemos pescado» en este mismo móvil, ábrela una vez (Ajustes › «Abrir «Lo que hemos pescado»») y vuelve aquí: sus datos se leen solos. Si no, en «Lo que hemos pescado» → Datos descarga la copia en JSON y cárgala aquí, o léela de Google Drive si las dos apps usan el mismo ID de cliente de Google.</p>';
  let lugaresHtml = '', calcHtml = '';
  if (data) {
    const mar = data.jornadas.filter((j) => CAPTURAS.entornos.includes(j.entorno) && j.lugar);
    const byLugar = new Map();
    // La posición que se muestra es la del lugar (sin mirar la propia jornada)
    mar.forEach((j) => { const k = normTxt(j.lugar); const g = byLugar.get(k) || { nombre: j.lugar, n: 0, pos: null, src: null }; g.n++; const p = lugarPos({ lugar: j.lugar }); if (p && !g.pos) { g.pos = p; g.src = p.src; } byLugar.set(k, g); });
    const spots = getSpots();
    const mapPt = state.lat != null ? `${state.lat.toFixed(5)}, ${state.lon.toFixed(5)}` : null;
    lugaresHtml = `<section class="block"><h2>Posición de cada lugar <span class="src">${[...byLugar.values()].filter((g) => g.pos).length} de ${byLugar.size}</span></h2><div class="block-inner">
      <p class="note" style="margin-top:0">Hace falta para descargar el tiempo de cada jornada. Las jornadas nuevas con «📍 Guardar mi posición» ya la traen. Para usar el punto del mapa: cierra esta pantalla, toca el mapa y vuelve.</p>
      <ul class="cc-lugares">${[...byLugar.values()].sort((a, b) => !!a.pos - !!b.pos || b.n - a.n).map((g) => `
        <li data-lugar="${esc(g.nombre)}">
          <div class="cc-l-h"><b>${esc(g.nombre)}</b> <small>${g.n} ${g.n === 1 ? 'jornada' : 'jornadas'}</small>
            <span class="${g.pos ? 'ok-text' : 'warn-text'}">${g.pos ? `${g.pos.lat.toFixed(4)}, ${g.pos.lon.toFixed(4)} (${{ lugar: 'asignada', pesquero: 'mis pesqueros', 'otra jornada': 'guardada en una jornada' }[g.src]})` : 'sin posición'}</span></div>
          ${`<div class="cc-l-a">
            ${spots.length ? `<select data-spot aria-label="Elegir uno de mis pesqueros"><option value="">Mis pesqueros…</option>${spots.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('')}</select>` : ''}
            ${mapPt ? `<button type="button" class="btn secondary sm" data-mappt>Punto del mapa</button>` : ''}
            <input type="text" data-ll placeholder="lat, lon" inputmode="decimal" aria-label="Latitud y longitud">
            <button type="button" class="btn secondary sm" data-llsave>Guardar</button>
            ${g.src === 'lugar' ? '<button type="button" class="btn secondary sm danger" data-lldel>Quitar</button>' : ''}
          </div>`}
        </li>`).join('')}</ul>
      ${mapPt ? `<p class="note">Punto del mapa ahora: ${mapPt}</p>` : ''}
    </div></section>`;
    const rows = joinedRows();
    const pend = rows.filter((r) => r.pos && !r.cond).length;
    const fut = data.jornadas.filter((j) => CAPTURAS.entornos.includes(j.entorno) && j.fecha > madridToday()).length;
    calcHtml = `<section class="block"><h2>Condiciones de cada jornada</h2><div class="block-inner">
      <p style="margin-top:0">${rows.filter((r) => r.cond).length} de ${rows.length} jornadas de mar tienen condiciones. ${pend ? `Faltan ${pend}.` : ''}${fut ? ` ${fut} con fecha futura no cuenta${fut === 1 ? '' : 'n'}: revisa la fecha en la app de capturas.` : ''}</p>
      <p class="note">Si exportaste la previsión de ese día y sitio (a menos de ${CAPTURAS.exportKm} km), se usa esa: es lo que planificasteis. Si no, se descargan los datos históricos de Open-Meteo (viento, presión, oleaje y nivel del mar) y se calcula la misma nota que en el calendario.</p>
      <div class="actions"><button id="ccCalc" class="btn primary" type="button" ${cc.running ? 'disabled' : ''}>Calcular condiciones</button>
        <button id="ccRecalc" class="btn secondary" type="button" ${cc.running ? 'disabled' : ''}>Recalcular todo</button></div>
    </div></section>`;
  }
  return `<section class="block"><h2>Capturas</h2><div class="block-inner">${imp}
    <div class="actions"><label class="btn primary cc-file">Cargar fichero<input id="ccFile" type="file" accept=".json,application/json" hidden></label>
      ${data?.source === LQ_SRC ? '' : '<button id="ccDrive" class="btn secondary" type="button">Leer de Google Drive</button>'}</div>
    ${data?.source === LQ_SRC ? '<p class="note">No hace falta leer de Google Drive: «Lo que hemos pescado» está en este móvil y sus capturas se leen solas. «Cargar fichero» sirve para usar una copia de otro móvil.</p>' : ''}
    ${data ? '<button id="ccForget" class="btn link" type="button">Borrar las capturas importadas de este móvil</button>' : ''}
  </div></section>${lugaresHtml}${calcHtml}`;
}

function bindCcDatos() {
  $('#ccFile')?.addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) importFromFile(f); e.target.value = ''; });
  $('#ccDrive')?.addEventListener('click', importFromDrive);
  $('#ccForget')?.addEventListener('click', () => { localStorage.removeItem(LS_CAP.data); localStorage.removeItem(LS_CAP.cond); renderConcl(); });
  $('#ccCalc')?.addEventListener('click', () => computeConditions(false));
  $('#ccRecalc')?.addEventListener('click', () => computeConditions(true));
  document.querySelectorAll('.cc-lugares li').forEach((li) => {
    const nombre = li.dataset.lugar;
    li.querySelector('[data-spot]')?.addEventListener('change', (e) => {
      const s = getSpots()[+e.target.value]; if (!s) return;
      setLugar(nombre, s.lat, s.lon); renderConcl();
    });
    li.querySelector('[data-mappt]')?.addEventListener('click', () => { setLugar(nombre, state.lat, state.lon); renderConcl(); });
    li.querySelector('[data-llsave]')?.addEventListener('click', () => {
      const p = parseLatLon(li.querySelector('[data-ll]').value);
      if (!p) { toast('Escribe latitud y longitud, p. ej. 43.6612, -7.5952'); return; }
      setLugar(nombre, p.lat, p.lon); renderConcl();
    });
    li.querySelector('[data-lldel]')?.addEventListener('click', () => { setLugar(nombre, null); renderConcl(); });
  });
}

function downloadJoinedCsv(rows) {
  const H = ['Fecha', 'Lugar', 'Momento', 'Inicio', 'Fin', 'Lat', 'Lon', 'Piezas', 'Especies', 'Nota actividad', 'Nivel', 'Marea', 'Coeficiente', 'Presión', 'Ola m', 'Viento km/h', 'Viento', 'Luz', 'Luna', 'Iluminación %', 'Periodo solunar', 'Mejor franja', 'Dentro de la mejor franja', 'Fuente',
    ...Object.keys(ACTIVIDAD.weights).map((k) => `Nota ${ACTIVIDAD.labels[k]}`)];
  const q = (v) => { v = v == null ? '' : String(v); return /[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const lines = rows.map((r) => { const c = r.cond || {}; return [
    r.j.fecha, r.j.lugar, r.j.momento, r.win ? minToHM(r.win.from) : '', r.win ? minToHM(r.win.to) : '', r.pos?.lat, r.pos?.lon, r.piezas,
    [...new Set(r.cs.map((x) => x.pez))].join(' / '), c.nota, c.nivel, c.marea?.fase, c.coef, c.presion ? ACTIVIDAD.pressureShort[c.presion.key] : '',
    c.ola != null ? c.ola.toFixed(2) : '', c.viento ? Math.round(c.viento.v) : '', c.viento?.rel, c.luz, c.luna?.grupo, c.luna?.ilum,
    c.solunar == null ? '' : c.solunar ? 'sí' : 'no', c.mejor ? `${pad2(c.mejor.desde)}-${pad2(c.mejor.hasta % 24)}` : '', c.mejor ? (c.mejor.dentro ? 'sí' : 'no') : '', c.src,
    ...Object.keys(ACTIVIDAD.weights).map((k) => (c.fac?.[k] == null ? '' : Math.round(c.fac[k] * 100))),
  ].map(q).join(','); });
  const blob = new Blob(['﻿' + [H.map(q).join(','), ...lines].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pesca_galicia_cruce_${madridToday()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
}

function initConcl() {
  on('#btnConcl', 'click', showConcl);
  on('#btnCcClose', 'click', hideConcl);
  on('#ccTabs', 'click', (e) => { const b = e.target.closest('[data-cctab]'); if (!b) return; cc.tab = b.dataset.cctab; renderConcl(); $('#ccBody').scrollTop = 0; });
  on('#ccSpecies', 'change', (e) => { cc.species = e.target.value; renderConcl(); });
}
document.addEventListener('DOMContentLoaded', initConcl);
