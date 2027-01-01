/* =========================================================================
   Pesca Galicia — app.js  (JavaScript vanilla, sin build)
   -------------------------------------------------------------------------
   Secciones:
     1. Configuración y constantes
     2. Utilidades (fechas en Europe/Madrid, geodesia, formato)
     3. Mapa (Leaflet), marcador, GPS
     4. Formulario (fecha, rango horario, validación)
     5. Pesqueros guardados (localStorage)
     6. Ajustes MeteoGalicia (API Key en localStorage)
     7. Acceso a datos: Open-Meteo (forecast + marine), MeteoGalicia (MeteoSIX v4)
     8. Mareas: extremos, coeficiente estimado
     9. Astronomía (SunCalc, 0 peticiones)
    10. Render del dashboard (bloques A–D)
    11. Caché offline de la última consulta
    12. Arranque + Service Worker

   Convención de tiempos: todas las horas se manejan como "hora local de
   Galicia" (Europe/Madrid) en milisegundos "naive" (Date.UTC con los
   componentes locales). Así comparamos sin líos de husos horarios.
   ========================================================================= */
'use strict';

/* ---------------------------------------------------------------------- */
/* 1. CONFIGURACIÓN                                                       */
/* ---------------------------------------------------------------------- */
const CONFIG = {
  center: [42.8782, -8.5448],
  zoom: 8,
  tz: 'Europe/Madrid',
  mgBaseDefault: 'https://servizos.meteogalicia.gal/apiv5',
  tideOffsetDefault: 30,                          // min que se suman a las mareas de Open-Meteo
  forecastURL: 'https://api.open-meteo.com/v1/forecast',
  marineURL: 'https://marine-api.open-meteo.com/v1/marine',
  timeoutMs: 12000,
  seaRingsKm: [1, 2, 3],                          // radios de búsqueda de mar
  seaBearings: [0, 45, 90, 135, 180, 225, 270, 315],
  maxDays: 7,                                     // hoy + 7
};

/* Puertos patrón. springRange = carrera media en mareas vivas (m),
   valor aproximado para estimar el coeficiente cuando la fuente no lo da.
   Coordenadas situadas en la lámina de agua del puerto.
   tideOffsetMin (opcional): minutos que se suman a las horas de marea de
   Open-Meteo SOLO en ese puerto. Si no se pone, vale tideOffsetMin de
   config.js o de Ajustes (30 por defecto). Ejemplo: { name: 'Vigo', ..., tideOffsetMin: 25 } */
const PORTS = [
  { name: 'Ribadeo',              lat: 43.5420, lon: -7.0380, springRange: 3.6 },
  { name: 'Ferrol',               lat: 43.4630, lon: -8.2470, springRange: 3.5 },
  { name: 'A Coruña',             lat: 43.3660, lon: -8.3880, springRange: 3.5 },
  { name: 'Vilagarcía de Arousa', lat: 42.6010, lon: -8.7800, springRange: 3.4 },
  { name: 'Marín',                lat: 42.4070, lon: -8.6960, springRange: 3.4 },
  { name: 'Vigo',                 lat: 42.2430, lon: -8.7300, springRange: 3.3 },
];

/* Versión de la app. Si index.html o lubina.js son de otra versión, la app avisa. */
const APP_VERSION = '39';
const APP_DATE = '1 ene 2027';   // fecha de esta versión: se muestra junto al número

const LS = {
  spots: 'pg.spots',
  settings: 'pg.settings',
  last: 'pg.lastQuery',
  point: 'pg.lastPoint',
};

/* ---------------------------------------------------------------------- */
/* 2. UTILIDADES                                                          */
/* ---------------------------------------------------------------------- */
const $ = (sel) => document.querySelector(sel);
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;
const H = 3600 * 1000;

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Distancia ortodrómica (km) – fórmula de Haversine */
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Punto destino a partir de rumbo (°) y distancia (km) */
function destPoint(lat, lon, bearing, km) {
  const R = 6371, d = km / R, b = toRad(bearing), p1 = toRad(lat), l1 = toRad(lon);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: toDeg(p2), lon: toDeg(l2) };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
function compass(deg) {
  if (deg == null || isNaN(deg)) return '–';
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

function nearestPort(lat, lon) {
  return PORTS
    .map((p) => ({ ...p, distKm: haversineKm(lat, lon, p.lat, p.lon) }))
    .sort((a, b) => a.distKm - b.distKm)[0];
}

/* --- Fechas en hora local de Galicia --- */
function madridParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CONFIG.tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}
function madridToday() { const p = madridParts(); return `${p.year}-${p.month}-${p.day}`; }
function madridHourNow() { return +madridParts().hour; }
/** Date real → ms "naive" en hora local de Galicia */
function toNaive(date) {
  const p = madridParts(date);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
}
/** "YYYY-MM-DDTHH:MM" (formato Open-Meteo con timezone) → ms naive */
function naiveMs(str) {
  const [d, t = '00:00'] = str.split('T');
  const [y, m, dd] = d.split('-').map(Number);
  const [hh, mi] = t.split(':').map(Number);
  return Date.UTC(y, m - 1, dd, hh, mi || 0);
}
const naiveHM = (ms) => new Date(ms).toISOString().slice(11, 16);
const naiveYMD = (ms) => new Date(ms).toISOString().slice(0, 10);
function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** Hora de un Date real formateada en hora de Galicia */
function fmtTime(date) {
  if (!(date instanceof Date) || isNaN(date)) return '–';
  return date.toLocaleTimeString('es-ES', { timeZone: CONFIG.tz, hour: '2-digit', minute: '2-digit' });
}
function fmtDayLong(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
}
/** MeteoSIX devuelve "2026-11-20T14:00:00+01" → Date */
function parseMGTime(s) {
  return new Date(String(s).replace(/([+-]\d{2})$/, '$1:00'));
}
const fmtNum = (v, dec = 0) => (v == null || isNaN(v) ? '–' : Number(v).toFixed(dec).replace('.', ','));

async function fetchJSON(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), CONFIG.timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status} en ${new URL(url).hostname}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}
const qs = (o) => new URLSearchParams(o).toString();

let toastTimer;
function toast(msg, ms = 3500) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

/* ---------------------------------------------------------------------- */
/* 3. MAPA                                                                */
/* ---------------------------------------------------------------------- */
const state = { map: null, marker: null, seaMarker: null, lat: null, lon: null };

function initMap() {
  // OSM exige una cabecera Referer válida. Abriendo index.html como archivo (file://)
  // el navegador no la envía y OSM responde 403 "Access blocked".
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© OpenStreetMap', referrerPolicy: 'strict-origin-when-cross-origin',
  });
  // Alternativa sin clave y que no depende del Referer: mapa topográfico de Esri
  // (CARTO ya exige API Key cuando la página se abre como archivo)
  const esriTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Mapa © Esri y colaboradores',
  });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imágenes © Esri',
  });

  // Desde file:// ni lo intentamos con OSM: arrancamos directamente con Esri
  const base = location.protocol === 'file:' ? esriTopo : osm;
  state.map = L.map('map', { zoomControl: false, layers: [base] }).setView(CONFIG.center, CONFIG.zoom);
  L.control.layers({ 'Mapa': osm, 'Mapa topográfico': esriTopo, 'Satélite': sat }, null, { position: 'topright' }).addTo(state.map);

  // Si OSM falla varias teselas seguidas (bloqueo/403), cambiamos solos a Esri
  let osmErrors = 0;
  osm.on('tileerror', () => {
    if (++osmErrors === 4 && state.map.hasLayer(osm)) {
      state.map.removeLayer(osm);
      esriTopo.addTo(state.map);
      toast('OpenStreetMap ha bloqueado el mapa; cambiado al mapa topográfico.');
    }
  });
  osm.on('tileload', () => (osmErrors = 0));
  L.control.zoom({ position: 'topright' }).addTo(state.map);
  if (typeof youControl === 'function') youControl();   // punto azul «Estás aquí» (zona.js)

  state.map.on('click', (e) => setPoint(e.latlng.lat, e.latlng.lng));

  // Restaurar último punto elegido
  try {
    const p = JSON.parse(localStorage.getItem(LS.point) || 'null');
    if (p) setPoint(p.lat, p.lon, false);
  } catch { /* nada */ }
}

const pinIcon = () => L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [28, 28], iconAnchor: [14, 28] });

function setPoint(lat, lon, pan = false) {
  state.lat = +lat.toFixed(5);
  state.lon = +lon.toFixed(5);
  if (!state.marker) {
    state.marker = L.marker([lat, lon], { draggable: true, icon: pinIcon(), keyboard: true, title: 'Punto de pesca' }).addTo(state.map);
    state.marker.on('dragend', () => {
      const ll = state.marker.getLatLng();
      setPoint(ll.lat, ll.lng);
    });
  } else {
    state.marker.setLatLng([lat, lon]);
  }
  if (state.seaMarker) { state.seaMarker.remove(); state.seaMarker = null; }
  if (pan) state.map.setView([lat, lon], Math.max(state.map.getZoom(), 12));

  const port = nearestPort(state.lat, state.lon);
  const spotHere = getSpots().find((x) => haversineKm(x.lat, x.lon, state.lat, state.lon) < 0.3);
  $('#pointLabel').innerHTML = (spotHere ? `<b class="point-spot">📍 ${esc(spotHere.name)}</b>` : '') +
    `${state.lat.toFixed(4)}, ${state.lon.toFixed(4)}` +
    `<small>Marea de referencia: ${esc(port.name)} (${fmtNum(port.distKm, 1)} km)</small>`;
  localStorage.setItem(LS.point, JSON.stringify({ lat: state.lat, lon: state.lon }));
  updateButtons();
}

function locateMe() {
  if (!navigator.geolocation) return toast('Este dispositivo no tiene GPS disponible.');
  toast('Buscando tu posición…');
  navigator.geolocation.getCurrentPosition(
    (pos) => { setPoint(pos.coords.latitude, pos.coords.longitude, true); if (typeof youShow === 'function') { youShow(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy); youWatch(); } toast('Posición encontrada.'); },
    (err) => toast(err.code === 1 ? 'Permiso de ubicación denegado. Actívalo en el navegador.' : 'No se pudo obtener la posición. Prueba en exterior.'),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
  );
}

/* ---------------------------------------------------------------------- */
/* 4. FORMULARIO                                                          */
/* ---------------------------------------------------------------------- */
function initForm() {
  const today = madridToday();
  const selDate = $('#selDate');
  for (let i = 0; i <= CONFIG.maxDays; i++) {
    const ymd = addDays(today, i);
    const label = i === 0 ? `Hoy, ${fmtDayLong(ymd)}` : i === 1 ? `Mañana, ${fmtDayLong(ymd)}` : fmtDayLong(ymd);
    selDate.add(new Option(label.charAt(0).toUpperCase() + label.slice(1), ymd));
  }
  const hourOpts = (sel) => { for (let h = 0; h < 24; h++) sel.add(new Option(`${String(h).padStart(2, '0')}:00`, h)); };
  hourOpts($('#selFrom'));
  hourOpts($('#selTo'));

  const setDefaults = () => {
    const isToday = selDate.value === today;
    const from = isToday ? Math.min(madridHourNow(), 22) : 6;
    $('#selFrom').value = from;
    $('#selTo').value = Math.min(from + 6, 23);
    validateRange();
  };
  selDate.addEventListener('change', setDefaults);
  $('#selFrom').addEventListener('change', validateRange);
  $('#selTo').addEventListener('change', validateRange);
  setDefaults();
}

function validateRange() {
  const ok = +$('#selTo').value > +$('#selFrom').value;
  $('#rangeError').hidden = ok;
  updateButtons();
  return ok;
}
function updateButtons() {
  const hasPoint = state.lat != null;
  const rangeOk = +$('#selTo').value > +$('#selFrom').value;
  $('#btnQuery').disabled = !(hasPoint && rangeOk);
  $('#btnSave').disabled = !hasPoint;
}

/* ---------------------------------------------------------------------- */
/* DIÁLOGO PROPIO (en vez de las ventanas del navegador)                   */
/* pgAsk({ title, text, ok, cancel, danger, input:{ placeholder, value, max } })
   → Promise: true/false, o el texto escrito (null si se cancela).            */
/* ---------------------------------------------------------------------- */
function pgAsk(o) {
  return new Promise((resolve) => {
    let dlg = document.getElementById('dlgAsk');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlgAsk'; dlg.className = 'dialog dialog-ask';
      document.body.appendChild(dlg);
    }
    const kind = o.kind || (o.danger ? 'danger' : o.input ? 'edit' : 'ask');
    const icon = o.icon || { danger: '🗑️', edit: '✏️', ask: '❓', info: 'ℹ️', warn: '⚠️', ok: '✅', fish: '🎣' }[kind] || '❓';
    dlg.innerHTML = `<form method="dialog" class="dlg-form">
      <div class="dlg-head"><span class="dlg-ic k-${kind}" aria-hidden="true">${icon}</span><h2>${esc(o.title || '')}</h2></div>
      <div class="dlg-body">${o.text ? `<p class="dlg-text">${esc(o.text)}</p>` : ''}
        ${o.input ? `<input class="dlg-input" type="text" maxlength="${o.input.max || 80}" placeholder="${esc(o.input.placeholder || '')}" value="${esc(o.input.value || '')}" autocomplete="off" enterkeyhint="done">` : ''}</div>
      <div class="dlg-actions"><button type="button" class="btn secondary" value="no">${esc(o.cancel || 'Cancelar')}</button>
        <button type="submit" class="btn ${o.danger ? 'danger' : 'primary'}" value="ok">${esc(o.ok || 'Aceptar')}</button></div></form>`;
    const inp = dlg.querySelector('.dlg-input');
    const done = (v) => { dlg.classList.add('closing'); setTimeout(() => { dlg.close(); dlg.classList.remove('closing'); }, 140); resolve(v); };
    dlg.querySelector('[value="no"]').onclick = () => done(o.input ? null : false);
    dlg.querySelector('form').onsubmit = (e) => { e.preventDefault(); if (o.input && !inp.value.trim()) { inp.focus(); return; } done(o.input ? inp.value : true); };
    dlg.oncancel = (e) => { e.preventDefault(); done(o.input ? null : false); };
    dlg.onclick = (e) => { if (e.target === dlg) done(o.input ? null : false); };   // tocar fuera cierra
    dlg.showModal();
    if (inp) setTimeout(() => inp.focus(), 50);
  });
}

/* ---------------------------------------------------------------------- */
/* 5. PESQUEROS GUARDADOS                                                 */
/* ---------------------------------------------------------------------- */
const getSpots = () => { try { return JSON.parse(localStorage.getItem(LS.spots) || '[]'); } catch { return []; } };
const setSpots = (s) => localStorage.setItem(LS.spots, JSON.stringify(s));

/* Tipos de pesquero (y equivalencias con los tipos de lugar de «Lo que hemos pescado») */
const SPOT_TIPOS = ['Costa', 'Puerto', 'Río', 'Embalse'];
const SPOT_DE_LQ = { Playa: 'Costa', 'Espigón': 'Costa', Rocas: 'Costa', Mar: 'Costa', 'Embarcación': 'Costa', Puerto: 'Puerto', 'Río': 'Río', Embalse: 'Embalse' };
/** Tipo deducido del nombre (para los pesqueros guardados antes de tener tipo) */
function spotTipoNombre(n) {
  const t = String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /\b(puerto|porto|darsena|muelle|club nautico|marina)\b/.test(t) ? 'Puerto'
    : /\b(embalse|encoro|presa|pantano)\b/.test(t) ? 'Embalse'
    : /\b(rio|rego|regato|arroyo|insua|ponte|puente|azud|pozo)\b/.test(t) ? 'Río'
    : /\b(playa|praia|espigon|rocas?|punta|cabo|acantilado|cala|faro|arenal|costa)\b/.test(t) ? 'Costa' : null;
}
/** Nombre y tipo del sitio: primero una jornada de «Lo que hemos pescado» a menos de 300 m; si no, OpenStreetMap */
async function detectSpot(lat, lon) {
  try {
    const lq = JSON.parse(localStorage.getItem('lqhp.v1') || 'null');
    const near = (lq?.jornadas || []).filter((j) => !j.deleted && j.lat != null && j.lugar).map((j) => ({ j, d: haversineKm(lat, lon, j.lat, j.lon) })).filter((x) => x.d < 0.3).sort((a, b) => a.d - b.d)[0];
    if (near) return { nombre: near.j.lugar, tipo: SPOT_DE_LQ[near.j.entorno] || spotTipoNombre(near.j.lugar), fuente: 'una jornada de «Lo que hemos pescado»' };
  } catch { /* nada */ }
  if (!navigator.onLine) return null;
  const A = (r, f) => `nwr(around:${r},${lat},${lon})${f};`;
  const q = `[out:json][timeout:12];(${A(500, '[leisure=marina]')}${A(500, '[landuse=harbour]')}${A(500, '[harbour]')}${A(250, '[man_made~"^(pier|breakwater|groyne|quay)$"]')}${A(300, '[natural=beach]')}${A(700, '[water~"^(reservoir|basin)$"]')}${A(700, '[landuse=reservoir]')}${A(300, '[waterway~"^(river|stream)$"]')}${A(300, '[water=river]')}${A(400, '[natural=coastline]')}${A(3000, '[place~"^(village|town|hamlet|suburb|city)$"]')});out tags center 60;`;
  let r = null;
  for (const u of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
      const res = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
      clearTimeout(t);
      if (res.ok) { r = await res.json(); break; }
    } catch { /* el siguiente */ }
  }
  if (!r?.elements) return null;
  const E = r.elements.map((e) => { const c = e.center || e; return { t: e.tags || {}, d: c.lat != null ? haversineKm(lat, lon, c.lat, c.lon) : 9 }; });
  const by = (f) => E.filter((e) => f(e.t)).sort((a, b) => a.d - b.d)[0];
  const nm = (x) => x?.t?.name || null;
  const clean = (n) => (n ? n.replace(/^(praia|playa|porto|puerto|espig[oó]n|encoro|embalse|r[ií]o)\s+(de\s+la|de|da|do|das|dos|del)\s+/i, '').replace(/^(praia|playa)\s+/i, '').trim() : n);
  const pl = nm(by((t) => /^(village|town|hamlet|suburb|city)$/.test(t.place || '')));
  let x;
  if ((x = by((t) => t.leisure === 'marina' || t.landuse === 'harbour' || t.harbour || /^(pier|quay)$/.test(t.man_made || '')))) return { nombre: clean(nm(x)) || pl, tipo: 'Puerto', fuente: 'OpenStreetMap' };
  if ((x = by((t) => /^(breakwater|groyne)$/.test(t.man_made || '')))) return { nombre: nm(x) || pl, tipo: 'Costa', fuente: 'OpenStreetMap' };
  if ((x = by((t) => t.natural === 'beach'))) return { nombre: clean(nm(x)) || pl, tipo: 'Costa', fuente: 'OpenStreetMap' };
  if ((x = by((t) => /^(reservoir|basin)$/.test(t.water || '') || t.landuse === 'reservoir'))) return { nombre: clean(nm(x)) || pl, tipo: 'Embalse', fuente: 'OpenStreetMap' };
  if ((x = by((t) => /^(river|stream)$/.test(t.waterway || '') || t.water === 'river'))) return { nombre: nm(x) ? `${nm(x)}${pl ? ` (${pl})` : ''}` : pl, tipo: 'Río', fuente: 'OpenStreetMap' };
  if (E.some((e) => e.t.natural === 'coastline')) return { nombre: pl, tipo: 'Costa', fuente: 'OpenStreetMap' };
  return pl ? { nombre: pl, tipo: null, fuente: 'OpenStreetMap' } : null;
}
/** Diálogo de nombre + tipo (el nombre y el tipo se rellenan solos si se averiguan) */
function spotDialog({ title, nombre = '', tipo = null, ok = 'Guardar', buscar = null }) {
  return new Promise((resolve) => {
    const p = pgAsk({ title, icon: '📍', text: buscar ? 'Buscando el nombre y el tipo del sitio…' : '', input: { placeholder: 'Nombre del pesquero', max: 40, value: nombre }, ok });
    const dlg = document.getElementById('dlgAsk'), body = dlg.querySelector('.dlg-body'), txt = dlg.querySelector('.dlg-text');
    body.insertAdjacentHTML('beforeend', `<div class="spot-tipos" role="radiogroup" aria-label="Tipo">${SPOT_TIPOS.map((t) => `<button type="button" class="chip-t" data-t="${t}" aria-pressed="${t === tipo}">${t}</button>`).join('')}</div>`);
    let sel = tipo;
    body.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { sel = b.dataset.t; body.querySelectorAll('[data-t]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
    if (buscar) buscar.then((r) => {
      if (!dlg.open) return;
      const inp = dlg.querySelector('.dlg-input');
      if (r?.nombre && inp && !inp.value.trim()) inp.value = r.nombre;
      if (r?.tipo && !sel) body.querySelector(`[data-t="${r.tipo}"]`)?.click();
      if (txt) txt.textContent = r ? `Encontrado con ${r.fuente}${r.nombre ? '' : ' (sin nombre)'}. Cámbialo si no es así.` : 'No se ha podido averiguar: escribe el nombre y elige el tipo.';
    }).catch(() => { if (txt) txt.textContent = 'No se ha podido averiguar: escribe el nombre y elige el tipo.'; });
    p.then((v) => resolve(v == null ? null : { nombre: String(v).trim().slice(0, 40), tipo: sel || null }));
  });
}
async function saveSpot() {
  if (state.lat == null) return;
  const lat = state.lat, lon = state.lon;
  const r = await spotDialog({ title: `Guardar pesquero · ${lat.toFixed(4)}, ${lon.toFixed(4)}`, buscar: detectSpot(lat, lon) });
  if (!r?.nombre) return;
  const spots = getSpots();
  spots.push({ id: Date.now().toString(36), name: r.nombre, tipo: r.tipo, lat, lon });
  setSpots(spots);
  renderSpots(spots[spots.length - 1].id);
  toast(`Pesquero “${r.nombre}”${r.tipo ? ` (${r.tipo})` : ''} guardado.`);
  setPoint(lat, lon, false);   // para que se vea el nombre
}

/** «Mis pesqueros» en un desplegable agrupado por tipo */
function renderSpots(selId) {
  let spots = getSpots();
  // Pesqueros antiguos sin tipo: se deduce una vez del nombre o de una jornada cercana
  let ch = false;
  spots.forEach((s) => { if (s.tipo === undefined) { s.tipo = spotTipoNombre(s.name); ch = true; } });
  if (ch) setSpots(spots);
  $('#spotsWrap').hidden = spots.length === 0;
  const near = state.lat != null && spots.find((x) => haversineKm(x.lat, x.lon, state.lat, state.lon) < 0.3);
  const cur = selId || near?.id || '';
  const grp = [...SPOT_TIPOS.map((t) => [t, spots.filter((s) => s.tipo === t)]), ['Sin tipo', spots.filter((s) => !SPOT_TIPOS.includes(s.tipo))]].filter(([, l]) => l.length);
  $('#spotSel').innerHTML = `<option value="">Elige un pesquero (${spots.length})…</option>` + grp.map(([t, l]) => `<optgroup label="${t}">${l.sort((a, b) => a.name.localeCompare(b.name, 'es')).map((s) => `<option value="${s.id}"${s.id === cur ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</optgroup>`).join('');
  $('#spotEdit').disabled = $('#spotDel').disabled = !cur;
}

async function onSpotSel() {
  const s = getSpots().find((x) => x.id === $('#spotSel').value);
  $('#spotEdit').disabled = $('#spotDel').disabled = !s;
  if (s) setPoint(s.lat, s.lon, true);
}
async function onSpotEdit() {
  const spots = getSpots(), s = spots.find((x) => x.id === $('#spotSel').value);
  if (!s) return;
  const r = await spotDialog({ title: 'Cambiar pesquero', nombre: s.name, tipo: s.tipo, ok: 'Guardar' });
  if (!r?.nombre) return;
  s.name = r.nombre; s.tipo = r.tipo;
  setSpots(spots); renderSpots(s.id);
  if (state.lat != null) setPoint(state.lat, state.lon, false);
}
async function onSpotDel() {
  const spots = getSpots(), s = spots.find((x) => x.id === $('#spotSel').value);
  if (s && await pgAsk({ title: `¿Borrar «${s.name}»?`, text: 'Se quita de «Mis pesqueros». Las previsiones guardadas no se borran.', ok: 'Borrar', danger: true })) {
    setSpots(spots.filter((x) => x.id !== s.id));
    renderSpots();
  }
}

/* ---------------------------------------------------------------------- */
/* 6. AJUSTES METEOGALICIA                                                */
/* ---------------------------------------------------------------------- */
/** Configuración del fichero externo config.js (window.PG_CONFIG) */
/** La API v4 de MeteoSIX está sustituida por la v5 (misma clave): se migra sola */
const toApiV5 = (url) => String(url || '').trim().replace(/\/+$/, '').replace(/\/apiv4$/i, '/apiv5');
const numOrNull = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));

function fileConfig() {
  const c = window.PG_CONFIG || {};
  const key = String(c.mgApiKey || '').trim();
  return {
    key: /^PEGA_AQUI/i.test(key) ? '' : key,        // ignora el texto de ejemplo
    base: toApiV5(c.mgBase || CONFIG.mgBaseDefault),
    tideOffsetMin: numOrNull(c.tideOffsetMin),
  };
}
/** Valores guardados en este dispositivo desde el diálogo de ajustes */
function localConfig() {
  try { return JSON.parse(localStorage.getItem(LS.settings) || '{}'); } catch { return {}; }
}
/** Prioridad: ajustes del dispositivo > config.js > valores por defecto */
function getSettings() {
  const f = fileConfig(), l = localConfig();
  const lOff = numOrNull(l.tideOffsetMin);
  return {
    key: l.key || f.key,
    base: toApiV5(l.base || f.base),
    keySource: l.key ? 'dispositivo' : f.key ? 'config.js' : null,
    tideOffsetMin: lOff ?? f.tideOffsetMin ?? CONFIG.tideOffsetDefault,
  };
}
function openSettings() {
  const f = fileConfig(), l = localConfig();
  $('#inpKey').value = l.key || '';
  $('#inpKey').placeholder = f.key ? 'Usando la clave de config.js' : 'Pega aquí tu clave';
  $('#inpBase').value = toApiV5(l.base || f.base);
  if ($('#inpTideOffset')) $('#inpTideOffset').value = getSettings().tideOffsetMin;
  if ($('#mgTest')) { $('#mgTest').textContent = ''; $('#mgTest').className = 'hint'; }
  const src = getSettings().keySource;
  if ($('#inpGcid') && typeof clientIdParts === 'function') {
    const g = clientIdParts();
    $('#inpGcid').value = l.gcid || '';
    $('#inpGcid').placeholder = g.file ? 'Usando el de config.js' : g.lq ? 'Usando el de «Lo que hemos pescado»' : '123456-abc.apps.googleusercontent.com';
    $('#gcidSource').textContent = g.from === 'dispositivo' ? 'ID activo: el guardado en este dispositivo (vale también para «Lo que hemos pescado»).'
      : g.from === 'config.js' ? 'ID activo: el de config.js. Si escribes uno aquí, manda el de aquí.'
      : g.from === 'lq' ? 'ID activo: el de «Lo que hemos pescado» de este móvil.'
      : 'Sin ID: no se puede conectar con Google Drive.';
  }
  $('#keySource').textContent = src === 'config.js' ? 'Clave activa: la de config.js.'
    : src === 'dispositivo' ? 'Clave activa: la guardada en este dispositivo.'
    : 'No hay clave: se usa solo Open-Meteo.';
  $('#dlgSettings').showModal();
}
function onSettingsClose() {
  if ($('#dlgSettings').returnValue !== 'ok') return;
  const f = fileConfig();
  const key = $('#inpKey').value.trim();
  const base = toApiV5($('#inpBase').value);
  const off = numOrNull($('#inpTideOffset')?.value);
  const fileOff = f.tideOffsetMin ?? CONFIG.tideOffsetDefault;
  // Solo se guarda lo que difiere del fichero; vacío = usar config.js
  localStorage.setItem(LS.settings, JSON.stringify({
    key, base: base && base !== f.base ? base : '',
    gcid: ($('#inpGcid')?.value || '').trim(),
    tideOffsetMin: off != null && off !== fileOff ? Math.max(-180, Math.min(180, Math.round(off))) : '',
  }));
  toast(key ? 'Clave guardada en este dispositivo.' : f.key ? 'Usando la clave de config.js.' : 'Sin clave: se usará Open-Meteo.');
}

/**
 * Botón "Probar conexión con MeteoGalicia" (Ajustes): pide las mareas y la
 * previsión de hoy y explica el resultado, para saber por qué falla sin
 * necesidad de herramientas de desarrollo.
 */
async function testMeteoGalicia() {
  const out = $('#mgTest'), btn = $('#btnMgTest');
  const f = fileConfig(), l = localConfig();
  // Usa lo escrito en el diálogo aunque aún no se haya guardado
  const key = $('#inpKey').value.trim() || l.key || f.key;
  const base = toApiV5($('#inpBase').value || l.base || f.base);
  if (!key) { out.className = 'hint warn-text'; out.textContent = 'No hay API Key: pégala arriba y vuelve a probar.'; return; }
  btn.disabled = true;
  out.className = 'hint';
  out.textContent = 'Probando…';
  const lat = state.lat ?? 42.2406, lon = state.lon ?? -8.7207; // tu punto o, si no hay, Vigo
  const date = madridToday();
  const sCfg = { key, base };
  const [t, fc] = await Promise.allSettled([fetchMGTides(lat, lon, date, sCfg), fetchMGForecast(lat, lon, date, sCfg)]);
  const lines = [];
  if (t.status === 'fulfilled') {
    const hoy = t.value.extremes.filter((e) => naiveYMD(e.t) === date)
      .map((e) => `${e.type === 'high' ? 'pleamar' : 'bajamar'} ${naiveHM(e.t)}`).join(', ');
    lines.push(`✓ Mareas: puerto ${t.value.portName || 'sin nombre'}. Hoy: ${hoy || 'sin datos'}.`);
  } else {
    lines.push(`✗ Mareas: ${t.reason.message}.`);
  }
  lines.push(fc.status === 'fulfilled' ? '✓ Previsión del tiempo: correcta.' : `✗ Previsión del tiempo: ${fc.reason.message}.`);
  lines.push(`Dirección usada: ${base}`);
  out.className = t.status === 'fulfilled' && fc.status === 'fulfilled' ? 'hint ok-text' : 'hint warn-text';
  out.innerHTML = lines.map(esc).join('<br>');
  btn.disabled = false;
}

/* ---------------------------------------------------------------------- */
/* 7. ACCESO A DATOS                                                      */
/* ---------------------------------------------------------------------- */

/** Open-Meteo Forecast: horario + resumen diario del día elegido */
async function fetchForecast(lat, lon, date) {
  const url = `${CONFIG.forecastURL}?` + qs({
    latitude: lat, longitude: lon,
    hourly: 'temperature_2m,precipitation,precipitation_probability,cloud_cover,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
    wind_speed_unit: 'kmh', timezone: CONFIG.tz, start_date: date, end_date: date,
  });
  const j = await fetchJSON(url);
  return { hourly: j.hourly, daily: j.daily };
}

/** Open-Meteo Marine para uno o varios puntos (una sola petición). Devuelve array. */
async function fetchMarine(points, date, hourly = 'wave_height,wave_direction,wave_period,sea_surface_temperature,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period', range = { start: date, end: date }) {
  const url = `${CONFIG.marineURL}?` + qs({
    latitude: points.map((p) => p.lat.toFixed(4)).join(','),
    longitude: points.map((p) => p.lon.toFixed(4)).join(','),
    hourly, timezone: CONFIG.tz, start_date: range.start, end_date: range.end,
    cell_selection: 'sea',
  });
  const j = await fetchJSON(url);
  return Array.isArray(j) ? j : [j];
}
const hasWaves = (r) => Array.isArray(r?.hourly?.wave_height) && r.hourly.wave_height.some((v) => v != null);

/**
 * Resiliencia "punto en tierra": si el punto no tiene oleaje, prueba anillos
 * de 1, 2 y 3 km en 8 rumbos (una petición por anillo) y se queda con el
 * primer punto válido. Devuelve también la celda real del modelo.
 */
async function findMarinePoint(lat, lon, date) {
  const first = (await fetchMarine([{ lat, lon }], date))[0];
  if (hasWaves(first)) return pack(first, { lat, lon }, 0);

  for (const km of CONFIG.seaRingsKm) {
    const pts = CONFIG.seaBearings.map((b) => destPoint(lat, lon, b, km));
    const res = await fetchMarine(pts, date);
    // Entre los válidos del anillo, elegir la celda del modelo más próxima al usuario
    const valid = res.map((r, i) => ({ r, i })).filter((x) => hasWaves(x.r));
    if (valid.length) {
      valid.sort((a, b) => haversineKm(lat, lon, a.r.latitude, a.r.longitude) - haversineKm(lat, lon, b.r.latitude, b.r.longitude));
      return pack(valid[0].r, pts[valid[0].i], km);
    }
  }
  return { hourly: null, shiftedKm: null };

  function pack(r, queried, shiftedKm) {
    return {
      hourly: r.hourly,
      shiftedKm,
      queried,
      cell: { lat: r.latitude, lon: r.longitude },
      cellDistKm: haversineKm(lat, lon, r.latitude, r.longitude),
    };
  }
}

/** MeteoGalicia MeteoSIX v4: predicción numérica por coordenadas */
/* ----- MeteoGalicia (MeteoSIX API v5) con diagnóstico de errores ----- */
class MGError extends Error {
  constructor(kind, msg, code = null) { super(msg); this.kind = kind; this.code = code; }
}
/** Excepciones de la API (capítulo 9 del manual v5.1), explicadas */
const MG_EXC = {
  '000': 'error interno de MeteoGalicia; prueba más tarde',
  '001': 'MeteoGalicia tardó demasiado en responder',
  '002': 'algún parámetro no existe o está mal escrito (puede ser otra versión de la API)',
  '005': 'falta la API Key',
  '006': 'la API Key no es válida: revisa que esté completa y sin espacios',
  '213': 'se pidió una fecha anterior a hoy',
  '214': 'se pidió una fecha final anterior a hoy',
  '215': 'el rango de fechas es demasiado grande',
  '216': 'no hay datos para esas fechas',
  '217': 'el punto está fuera de la zona con datos',
  '400': 'la información de los puertos de marea no está disponible ahora',
};

async function mgFetch(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CONFIG.timeoutMs);
  let r;
  try {
    r = await fetch(url, { signal: ctl.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw new MGError('timeout', `MeteoGalicia no respondió en ${CONFIG.timeoutMs / 1000} s`);
    if (!navigator.onLine) throw new MGError('offline', 'sin conexión');
    throw new MGError('blocked', 'el navegador no pudo conectar con MeteoGalicia (bloqueo CORS o servidor caído). Solución: un proxy en «URL base de la API»');
  } finally {
    clearTimeout(timer);
  }
  let j = null;
  try { j = await r.json(); } catch { /* respuesta no JSON */ }
  const exc = j?.exception || j?.features?.find?.((f) => f.exception)?.exception;
  if (exc) {
    const code = String(exc.code ?? '').padStart(3, '0');
    throw new MGError('api', `${MG_EXC[code] || exc.message || 'MeteoGalicia rechazó la petición'} (código ${code})`, code);
  }
  if (r.status === 404) throw new MGError('http', 'la dirección de la API no existe (HTTP 404); revisa «URL base de la API»');
  if (!r.ok) throw new MGError('http', `MeteoGalicia respondió con error HTTP ${r.status}`);
  if (!j) throw new MGError('format', 'MeteoGalicia no devolvió datos en formato JSON');
  return j;
}

async function fetchMGForecast(lat, lon, date, s) {
  const url = `${s.base}/getNumericForecastInfo?` + qs({
    coords: `${lon},${lat}`,                     // ¡MeteoSIX usa lon,lat!
    variables: 'temperature,sky_state,precipitation_amount',
    startTime: `${date}T00:00:00`, endTime: `${date}T23:59:59`,
    lang: 'es', tz: CONFIG.tz, format: 'application/json', API_KEY: s.key,
  });
  const j = await mgFetch(url);
  const out = {};
  for (const day of j.features?.[0]?.properties?.days || []) {
    for (const v of day.variables || []) {
      (out[v.name] ||= []).push(...(v.values || []).map((x) => ({ t: toNaive(parseMGTime(x.timeInstant)), v: x.value })));
    }
  }
  if (!out.temperature?.length) throw new MGError('nodata', 'MeteoGalicia no devolvió temperatura para este punto');
  return out;
}

/**
 * MeteoGalicia (API v5, /getNumericForecastInfo): variables por horas entre dos días.
 * Devuelve { nombre: [{ t (ms naive), v, dir }] }. El viento se pasa a km/h y la temperatura a °C.
 */
async function fetchMGVars(lat, lon, start, end, variables, s) {
  const url = `${s.base}/getNumericForecastInfo?` + qs({
    coords: `${lon},${lat}`, variables,
    startTime: `${start}T00:00:00`, endTime: `${end}T23:59:59`,
    lang: 'es', tz: CONFIG.tz, format: 'application/json', API_KEY: s.key,
  });
  const j = await mgFetch(url);
  const out = {};
  for (const day of j.features?.[0]?.properties?.days || []) {
    for (const v of day.variables || []) {
      const u = String(v.moduleUnits || v.units || '').toLowerCase();
      const k = /m ?s-?1|m\/s/.test(u) ? 3.6 : /kt|knot|nudo/.test(u) ? 1.852 : 1;
      (out[v.name] ||= []).push(...(v.values || []).map((x) => {
        let val = x.moduleValue ?? x.value;
        val = val == null || val === '' ? null : (isNaN(Number(val)) ? val : Number(val));
        if (typeof val === 'number') {
          if (v.name === 'wind') val *= k;
          if (v.name === 'temperature' && /k/.test(u) && !/deg|°|c/.test(u)) val -= 273.15;
        }
        return { t: toNaive(parseMGTime(x.timeInstant)), v: val, dir: x.directionValue != null ? Number(x.directionValue) : null };
      }).filter((x) => !isNaN(x.t)));
    }
  }
  return out;
}

/**
 * MeteoGalicia por delante de Open-Meteo: en las horas en que MeteoGalicia da dato,
 * sustituye viento (velocidad y dirección), temperatura y lluvia de la previsión,
 * y altura, dirección y periodo del oleaje y temperatura del agua.
 * Las rachas y la presión siguen siendo de Open-Meteo (MeteoGalicia no las da aquí).
 */
function applyMG(fc, marine, atm, sea) {
  const src = { viento: 'Open-Meteo', temperatura: 'Open-Meteo', lluvia: 'Open-Meteo', oleaje: 'Open-Meteo', aguaMar: 'Open-Meteo', rachas: 'Open-Meteo', presion: 'Open-Meteo' };
  const idx = (times) => new Map((times || []).map((t, i) => [String(t).slice(0, 13), i]));
  const hk = (ms) => new Date(ms).toISOString().slice(0, 13);
  const put = (H, I, list, key, f = (x) => x.v) => {
    let n = 0;
    (list || []).forEach((x) => { const i = I.get(hk(x.t)), v = f(x); if (i != null && v != null && typeof v === 'number' && !isNaN(v) && H[key]) { H[key][i] = v; n++; } });
    return n;
  };
  const fh = fc?.hourly;
  if (fh && atm) {
    const I = idx(fh.time);
    if (put(fh, I, atm.wind, 'wind_speed_10m')) {
      put(fh, I, atm.wind, 'wind_direction_10m', (x) => x.dir);
      src.viento = 'MeteoGalicia';
      (fh.wind_gusts_10m || []).forEach((g, i) => { if (g != null && fh.wind_speed_10m[i] != null && g < fh.wind_speed_10m[i]) fh.wind_gusts_10m[i] = fh.wind_speed_10m[i]; });
    }
    if (put(fh, I, atm.temperature, 'temperature_2m')) src.temperatura = 'MeteoGalicia';
    if (put(fh, I, atm.precipitation_amount, 'precipitation')) src.lluvia = 'MeteoGalicia';
  }
  const mh = marine?.hourly;
  if (mh && sea) {
    const I = idx(mh.time);
    if (put(mh, I, sea.significative_wave_height, 'wave_height')) {
      put(mh, I, sea.mean_wave_direction, 'wave_direction');
      put(mh, I, sea.relative_peak_period, 'wave_period');
      src.oleaje = 'MeteoGalicia';
    }
    if (put(mh, I, sea.sea_water_temperature, 'sea_surface_temperature')) src.aguaMar = 'MeteoGalicia';
  }
  return src;
}

/**
 * MeteoGalicia (API v5, /getTidesInfo): pleamares y bajamares del puerto de
 * MeteoGalicia más cercano al punto (15 puertos gallegos). Solo admite fechas
 * desde hoy (error 213 si se pide el día anterior) y tiene en cuenta solo el día.
 */
async function fetchMGTides(lat, lon, date, s, range = null) {
  const today = madridToday();
  const from = range ? range.start : addDays(date, -1);
  const start = from < today ? today : from;
  const url = `${s.base}/getTidesInfo?` + qs({
    coords: `${lon},${lat}`,                     // ¡MeteoSIX usa lon,lat!
    startTime: `${start}T00:00:00`, endTime: `${addDays(range ? range.end : date, 1)}T00:00:00`,
    lang: 'es', tz: CONFIG.tz, format: 'application/json', API_KEY: s.key,
  });
  const j = await mgFetch(url);
  const props = j.features?.[0]?.properties || {};
  const extremes = [];
  for (const day of props.days || []) {
    for (const v of day.variables || []) {
      for (const sm of v.summary || []) {
        const st = String(sm.state || '').toLowerCase();
        const t = parseMGTime(sm.timeInstant);
        if (isNaN(t)) continue;
        extremes.push({
          // "High tides"/"Low tides" (o su traducción: pleamar/preamar, bajamar/baixamar)
          type: /high|plea|prea|alta/.test(st) ? 'high' : /low|baja|baix/.test(st) ? 'low' : null,
          t: toNaive(t),
          h: Number(sm.height),
          coef: sm.coefficient ?? sm.coef ?? null,   // la API no lo da: se estima después
        });
      }
    }
  }
  if (!extremes.length) throw new MGError('nodata', 'MeteoGalicia no devolvió pleamares ni bajamares');
  extremes.sort((a, b) => a.t - b.t);
  // Estado desconocido: se deduce comparando con las mareas vecinas
  extremes.forEach((e, i) => {
    if (e.type) return;
    const nb = [extremes[i - 1], extremes[i + 1]].filter(Boolean);
    e.type = nb.every((n) => e.h >= n.h) ? 'high' : 'low';
  });
  const pc = props.port?.geometry?.coordinates;
  return {
    source: 'MeteoGalicia',
    portName: props.port?.name || null,
    portLat: pc ? Number(pc[1]) : null, portLon: pc ? Number(pc[0]) : null,
    refPortName: props.referencePort?.name || null,
    datum: 'cero del puerto',
    offsetMin: 0,
    extremes,
  };
}

/** Respaldo de mareas: nivel del mar horario de Open-Meteo Marine en el puerto patrón */
async function fetchOMTides(port, date, offsetMin = 0, range = null) {
  const end = addDays(date, 1) > addDays(madridToday(), CONFIG.maxDays) ? date : addDays(date, 1);
  const r = (await fetchMarine([port], date, 'sea_level_height_msl', range || { start: addDays(date, -1), end }))[0];
  const times = r?.hourly?.time || [], vals = r?.hourly?.sea_level_height_msl || [];
  const extremes = findExtremes(times.map(naiveMs), vals);
  if (!extremes.length) throw new Error('Sin datos de nivel del mar');
  // El modelo global adelanta la marea respecto al puerto (su celda queda mar adentro):
  // se suma una corrección fija configurable
  const off = Number.isFinite(port.tideOffsetMin) ? port.tideOffsetMin : offsetMin;
  if (off) extremes.forEach((e) => { e.t += off * 60000; });
  return { source: 'Open-Meteo (modelo)', portName: null, datum: 'nivel medio del mar', offsetMin: off, extremes };
}

/** Presión horaria en el punto desde 3 días antes (para calcular la tendencia) */
async function fetchPressureSeries(lat, lon, date) {
  const url = `${CONFIG.forecastURL}?` + qs({
    latitude: lat, longitude: lon, hourly: 'pressure_msl', timezone: CONFIG.tz,
    start_date: addDays(date, -3), end_date: date,
  });
  const j = await fetchJSON(url);
  return { t: j.hourly.time.map(naiveMs), p: j.hourly.pressure_msl };
}

/** Malla de presión sobre Galicia (8 × 11 puntos, ~35 km) en una sola petición, para dibujar isobaras */
const ISO_GRID = { lat0: 41.70, lon0: -10.00, step: 0.35, nLat: 8, nLon: 11 };
async function fetchIsobarGrid(date) {
  const g = ISO_GRID, lats = [], lons = [];
  for (let r = 0; r < g.nLat; r++) {
    for (let c = 0; c < g.nLon; c++) {
      lats.push((g.lat0 + r * g.step).toFixed(2));
      lons.push((g.lon0 + c * g.step).toFixed(2));
    }
  }
  const url = `${CONFIG.forecastURL}?` + qs({
    latitude: lats.join(','), longitude: lons.join(','), hourly: 'pressure_msl',
    timezone: CONFIG.tz, start_date: date, end_date: date,
  });
  const j = await fetchJSON(url);
  const arr = Array.isArray(j) ? j : [j];
  return {
    ...g,
    times: arr[0].hourly.time,
    p: arr.map((x) => x.hourly.pressure_msl.map((v) => (v == null ? null : Math.round(v * 10) / 10))),
  };
}

/** Mareas de un día: MeteoGalicia si hay clave (y si falla, el puerto patrón), si no Open-Meteo */
async function fetchTides(lat, lon, date, s, port) {
  const useMG = !!s.key;
  let mgError = useMG ? null : 'sin API Key de MeteoGalicia en este móvil';
  if (useMG) {
    try {
      return await fetchMGTides(lat, lon, date, s);
    } catch (e) {
      // Punto demasiado lejos de la costa: se prueba con el puerto patrón
      if (e.code === '217') {
        try { return await fetchMGTides(port.lat, port.lon, date, s); } catch (e2) { mgError = e2.message; }
      } else {
        mgError = e.message;
      }
      console.warn('[Pesca Galicia] Mareas de MeteoGalicia:', mgError);
    }
  }
  const om = await fetchOMTides(port, date, s.tideOffsetMin);
  om.mgError = mgError;
  om.mgTried = useMG;
  return om;
}

/**
 * Tendencias (pestaña «Tendencias»): de hoy a dentro de 7 días, en el punto elegido,
 * sea cual sea el día consultado. Presión y viento (Open-Meteo), oleaje y mar de fondo
 * (Open-Meteo Marine, misma celda que el resto) y mareas (MeteoGalicia si hay clave y
 * da la semana completa; si no, Open-Meteo en el puerto patrón).
 */
async function fetchTrend(q, marineP, port, s) {
  const start = madridToday();
  let end = addDays(start, CONFIG.maxDays);
  const fcP = fetchJSON(`${CONFIG.forecastURL}?` + qs({
    latitude: q.lat, longitude: q.lon,
    hourly: 'pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m',
    wind_speed_unit: 'kmh', timezone: CONFIG.tz, start_date: start, end_date: end,
  })).then((j) => j.hourly);
  const cell = await marineP.then((m) => m.cell).catch(() => null) || { lat: q.lat, lon: q.lon };
  const vars = 'wave_height,wave_period,wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction';
  const mrP = fetchMarine([cell], start, vars, { start, end })
    .catch(() => fetchMarine([cell], start, vars, { start, end: addDays(start, CONFIG.maxDays - 1) }))
    .then((r) => r[0]?.hourly || null);
  const tdP = (async () => {
    let t = null;
    if (s.key) {
      try {
        t = await fetchMGTides(q.lat, q.lon, start, s, { start, end });
        if (t.extremes.length < 20) t = null;         // MeteoGalicia no dio la semana entera
      } catch { t = null; }
    }
    if (!t) t = await fetchOMTides(port, start, s.tideOffsetMin, { start, end });
    return addCoefficients(t, port.springRange);
  })();
  const [fc, mr, td] = await Promise.allSettled([fcP, mrP, tdP]);
  if (fc.status === 'rejected' && mr.status === 'rejected' && td.status === 'rejected') throw fc.reason;
  return {
    start, end, fetchedAt: Date.now(),
    forecast: fc.status === 'fulfilled' ? fc.value : null,
    marine: mr.status === 'fulfilled' ? mr.value : null,
    tides: td.status === 'fulfilled' ? td.value : null,
  };
}

/** Descarga todo en paralelo. Solo la previsión general es imprescindible. */
async function fetchAll(q) {
  const s = getSettings();
  const port = nearestPort(q.lat, q.lon);
  const useMG = !!s.key;

  const marineP = findMarinePoint(q.lat, q.lon, q.date);
  // Calendario de actividad (actividad.js): datos del día elegido y del siguiente
  const activityP = typeof fetchActivityData === 'function'
    ? fetchActivityData(q, marineP.catch(() => null), port, s).catch((e) => { console.warn('[Pesca Galicia] Actividad:', e); return null; })
    : Promise.resolve(null);

  // Oleaje de los dos días anteriores, para saber si se viene de un temporal (pestaña Especies)
  const prevWavesP = marineP
    .then((m) => fetchMarine([m.cell || { lat: q.lat, lon: q.lon }], q.date, 'wave_height', { start: addDays(q.date, -2), end: addDays(q.date, -1) }))
    .then((r) => r[0]?.hourly || null)
    .catch(() => null);

  // Los 7 días antes del día consultado (y ese día): ¿hubo temporal? (pestaña «Mejores horas»)
  const stormP = marineP
    .then((m) => fetchMarine([m.cell || { lat: q.lat, lon: q.lon }], q.date, 'wave_height,swell_wave_height', { start: addDays(q.date, -7), end: q.date }))
    .then((r) => r[0]?.hourly || null)
    .catch(() => null);
  const stormDayP = fetchJSON(`${CONFIG.forecastURL}?` + qs({
    latitude: q.lat, longitude: q.lon, daily: 'precipitation_sum,wind_gusts_10m_max', wind_speed_unit: 'kmh',
    timezone: CONFIG.tz, start_date: addDays(q.date, -7), end_date: q.date,
  })).then((j) => j.daily || null).catch(() => null);

  // Alertas del día consultado y el siguiente (alertas.js)
  const alertP = typeof fetchAlertData === 'function'
    ? fetchAlertData(q, marineP.catch(() => null), s).catch((e) => { console.warn('[Pesca Galicia] Alertas:', e); return null; })
    : Promise.resolve(null);
  // MeteoGalicia por delante: viento, temperatura y lluvia en el punto; oleaje en la celda de mar
  const mgAtmP = useMG ? fetchMGVars(q.lat, q.lon, q.date, q.date, 'wind,temperature,precipitation_amount', s).catch((e) => { console.warn('[Pesca Galicia] MeteoGalicia viento:', e); return null; }) : Promise.resolve(null);
  const mgSeaP = useMG ? marineP.then((m) => fetchMGVars(m.cell.lat, m.cell.lon, q.date, q.date, 'significative_wave_height,mean_wave_direction,relative_peak_period,sea_water_temperature', s)).catch((e) => { console.warn('[Pesca Galicia] MeteoGalicia oleaje:', e); return null; }) : Promise.resolve(null);

  // Tendencias de los próximos 7 días (desde hoy, no desde el día elegido)
  const trendP = fetchTrend(q, marineP, port, s).catch((e) => { console.warn('[Pesca Galicia] Tendencias:', e); return null; });
  // Pestaña «Mapa»: próximos días y, cerca de Portomarín, el embalse de Belesar (zona.js)
  const diasP = typeof fetchDias === 'function' ? fetchDias(q, marineP.catch(() => null)).catch(() => null) : Promise.resolve(null);
  const embP = typeof embalseZona === 'function' && embalseZona(q) ? fetchEmbalse().catch(() => null) : Promise.resolve(undefined);

  const [fc, marine, mgFc, tides, pressure, isobars] = await Promise.allSettled([
    fetchForecast(q.lat, q.lon, q.date),
    marineP,
    useMG ? fetchMGForecast(q.lat, q.lon, q.date, s) : Promise.reject(new Error('sin clave')),
    fetchTides(q.lat, q.lon, q.date, s, port),
    fetchPressureSeries(q.lat, q.lon, q.date),
    fetchIsobarGrid(q.date),
  ]);
  const activity = await activityP;

  if (fc.status === 'rejected') throw fc.reason;  // sin previsión no hay consulta útil
  const fuentes = applyMG(fc.value, marine.status === 'fulfilled' ? marine.value : null, await mgAtmP, await mgSeaP);
  fuentes.mareas = tides.status === 'fulfilled' ? (tides.value.source || 'Open-Meteo') : '–';

  const warnings = [];
  if (useMG && mgFc.status === 'rejected') warnings.push(`Resumen de MeteoGalicia no disponible: ${mgFc.reason.message}. Se usa Open-Meteo.`);
  if (tides.status === 'fulfilled' && tides.value.mgTried && tides.value.mgError) {
    warnings.push(`Mareas de MeteoGalicia no disponibles: ${tides.value.mgError}. Se usan las de Open-Meteo corregidas ${tides.value.offsetMin >= 0 ? '+' : ''}${tides.value.offsetMin} min.`);
  }
  if (marine.status === 'rejected') warnings.push('El servicio de oleaje no respondió.');
  if (tides.status === 'rejected') warnings.push('No se pudieron obtener las mareas.');
  if (pressure.status === 'rejected') warnings.push('No se pudo obtener la evolución de la presión.');

  return {
    fetchedAt: Date.now(),
    port: { name: port.name, lat: port.lat, lon: port.lon, distKm: port.distKm, springRange: port.springRange },
    forecast: fc.value,
    marine: marine.status === 'fulfilled' ? marine.value : null,
    prevWaves: await prevWavesP,
    storm: { marine: await stormP, daily: await stormDayP },
    trend: await trendP,
    dias: await diasP,
    embalse: await embP,
    alertas: await alertP,
    fuentes,
    mg: mgFc.status === 'fulfilled' ? mgFc.value : null,
    tides: tides.status === 'fulfilled' ? (() => {
      const t = addCoefficients(tides.value, port.springRange);
      t.portDistKm = t.portLat != null ? haversineKm(q.lat, q.lon, t.portLat, t.portLon) : port.distKm;
      return t;
    })() : null,
    pressure: pressure.status === 'fulfilled' ? pressure.value : null,
    isobars: isobars.status === 'fulfilled' ? isobars.value : null,
    activity,
    warnings,
  };
}

/* ---------------------------------------------------------------------- */
/* 8. MAREAS                                                              */
/* ---------------------------------------------------------------------- */

/** Extremos locales de una serie horaria con ajuste parabólico (precisión de minutos) */
function findExtremes(ts, vs) {
  const out = [];
  for (let i = 1; i < vs.length - 1; i++) {
    const a = vs[i - 1], b = vs[i], c = vs[i + 1];
    if (a == null || b == null || c == null) continue;
    const isHigh = b >= a && b > c, isLow = b <= a && b < c;
    if (!isHigh && !isLow) continue;
    const A = (a - 2 * b + c) / 2, B = (c - a) / 2;
    const off = A !== 0 ? Math.max(-0.5, Math.min(0.5, -B / (2 * A))) : 0; // horas
    const h = A !== 0 ? b - (B * B) / (4 * A) : b;
    out.push({ type: isHigh ? 'high' : 'low', t: ts[i] + off * H, h, coef: null });
  }
  return out;
}

/**
 * Coeficiente de marea ESTIMADO cuando la fuente no lo da:
 * coef ≈ 95 · carrera / carrera media de vivas del puerto
 * (95 = coeficiente medio de mareas vivas en la escala 20–120).
 */
function addCoefficients(tides, springRange) {
  const ex = tides.extremes;
  ex.forEach((e, i) => {
    if (e.coef != null) { e.coefEstimated = false; return; }
    const neighbors = [ex[i - 1], ex[i + 1]].filter((n) => n && n.type !== e.type);
    if (!neighbors.length) return;
    const range = Math.max(...neighbors.map((n) => Math.abs(e.h - n.h)));
    e.coef = Math.round(Math.max(20, Math.min(120, (95 * range) / springRange)));
    e.coefEstimated = true;
  });
  return tides;
}

/* ---------------------------------------------------------------------- */
/* 9. ASTRONOMÍA (SunCalc, sin red)                                       */
/* ---------------------------------------------------------------------- */
const PHASES = [
  { max: 0.03, name: 'Luna nueva', icon: '🌑' },
  { max: 0.22, name: 'Creciente', icon: '🌒' },
  { max: 0.28, name: 'Cuarto creciente', icon: '🌓' },
  { max: 0.47, name: 'Gibosa creciente', icon: '🌔' },
  { max: 0.53, name: 'Luna llena', icon: '🌕' },
  { max: 0.72, name: 'Gibosa menguante', icon: '🌖' },
  { max: 0.78, name: 'Cuarto menguante', icon: '🌗' },
  { max: 0.97, name: 'Menguante', icon: '🌘' },
  { max: 1.01, name: 'Luna nueva', icon: '🌑' },
];

/** Date real correspondiente a una hora local naive de Galicia */
function naiveToDate(ms) {
  // Ajuste por diferencia de huso: probamos el offset del propio instante
  const guess = new Date(ms);
  const diff = toNaive(guess) - ms;
  return new Date(ms - diff);
}

function computeAstro(q) {
  const dayStart = naiveMs(`${q.date}T00:00`);
  const mid = naiveToDate(dayStart + ((q.from + q.to) / 2) * H);
  const noon = naiveToDate(dayStart + 12 * H);

  const sun = SunCalc.getTimes(noon, q.lat, q.lon);
  const ill = SunCalc.getMoonIllumination(mid);
  const phase = PHASES.find((p) => ill.phase < p.max);

  // Salida/puesta de luna: buscamos con SunCalc desde las 00:00 de Galicia
  const moonT = SunCalc.getMoonTimes(naiveToDate(dayStart), q.lat, q.lon, false);

  // Tránsitos lunares (culminación superior e inferior) muestreando cada 5 min
  let maxAlt = -Infinity, minAlt = Infinity, tMax = null, tMin = null;
  for (let m = 0; m < 24 * 60; m += 5) {
    const d = naiveToDate(dayStart + m * 60000);
    const alt = SunCalc.getMoonPosition(d, q.lat, q.lon).altitude;
    if (alt > maxAlt) { maxAlt = alt; tMax = d; }
    if (alt < minAlt) { minAlt = alt; tMin = d; }
  }

  // Periodos solunares (orientativos): mayores ±1 h en tránsitos, menores ±30 min en orto/ocaso lunar
  const periods = [];
  const add = (label, d, halfMin) => d && periods.push({ label, start: new Date(d - halfMin * 60000), end: new Date(+d + halfMin * 60000) });
  add('Mayor', tMax, 60);
  add('Mayor', tMin, 60);
  add('Menor', moonT.rise, 30);
  add('Menor', moonT.set, 30);
  periods.sort((a, b) => a.start - b.start);

  // Actividad: máxima cerca de luna nueva/llena (mareas vivas), mínima en cuartos
  const k = Math.abs(Math.cos(2 * Math.PI * ill.phase)); // 1 en nueva/llena, 0 en cuartos
  const activity = k > 0.8 ? 'Alta' : k > 0.4 ? 'Media' : 'Baja';

  return { sun, ill, phase, moonT, periods, activity };
}

/* ---------------------------------------------------------------------- */
/* 10. RENDER                                                             */
/* ---------------------------------------------------------------------- */
const WMO = {
  0: ['Despejado', '☀️'], 1: ['Mayormente despejado', '🌤️'], 2: ['Parcialmente nuboso', '⛅'], 3: ['Cubierto', '☁️'],
  45: ['Niebla', '🌫️'], 48: ['Niebla con escarcha', '🌫️'],
  51: ['Llovizna débil', '🌦️'], 53: ['Llovizna', '🌦️'], 55: ['Llovizna intensa', '🌧️'],
  56: ['Llovizna helada', '🌧️'], 57: ['Llovizna helada', '🌧️'],
  61: ['Lluvia débil', '🌧️'], 63: ['Lluvia', '🌧️'], 65: ['Lluvia fuerte', '🌧️'],
  66: ['Lluvia helada', '🌧️'], 67: ['Lluvia helada', '🌧️'],
  71: ['Nieve débil', '🌨️'], 73: ['Nieve', '🌨️'], 75: ['Nieve fuerte', '❄️'], 77: ['Granizo fino', '🌨️'],
  80: ['Chubascos', '🌦️'], 81: ['Chubascos', '🌧️'], 82: ['Chubascos fuertes', '⛈️'],
  85: ['Chubascos de nieve', '🌨️'], 86: ['Chubascos de nieve', '🌨️'],
  95: ['Tormenta', '⛈️'], 96: ['Tormenta con granizo', '⛈️'], 99: ['Tormenta con granizo', '⛈️'],
};
/* Estados del cielo de MeteoSIX (los más comunes) */
const MG_SKY = {
  SUNNY: ['Despejado', '☀️'], HIGH_CLOUDS: ['Nubes altas', '🌤️'], PARTLY_CLOUDY: ['Nubes y claros', '⛅'],
  MID_CLOUDS: ['Nubes medias', '⛅'], OVERCAST: ['Cubierto', '☁️'], CLOUDY: ['Nuboso', '☁️'],
  FOG: ['Niebla', '🌫️'], FOG_BANK: ['Bancos de niebla', '🌫️'], MIST: ['Neblina', '🌫️'],
  SHOWERS: ['Chubascos', '🌦️'], WEAK_SHOWERS: ['Chubascos débiles', '🌦️'], OVERCAST_AND_SHOWERS: ['Cubierto con chubascos', '🌧️'],
  DRIZZLE: ['Llovizna', '🌦️'], RAIN: ['Lluvia', '🌧️'], WEAK_RAIN: ['Lluvia débil', '🌧️'],
  STORMS: ['Tormentas', '⛈️'], STORM_THEN_CLOUDY: ['Tormenta y nubes', '⛈️'],
  MOSTLY_CLOUDY: ['Muy nuboso', '☁️'], CLOUDY_AND_WEAK_SHOWERS: ['Nuboso con chubascos débiles', '🌦️'],
  CLOUDY_AND_SNOW: ['Nuboso con nieve', '🌨️'], HAZE: ['Calima', '🌫️'],
  SNOW: ['Nieve', '🌨️'], INTERMITENT_SNOW: ['Nieve intermitente', '🌨️'], MELTED_SNOW: ['Aguanieve', '🌨️'], RAIN_HAIL: ['Lluvia y granizo', '⛈️'],
};

/* Escala de color tipo Windguru (km/h). Umbrales ≈ 5 nudos */
const WIND_SCALE = [
  [0, '#FFFFFF', '#0A1620'], [9, '#C9F2FF', '#0A1620'], [19, '#8FE3A0', '#0A1620'],
  [28, '#F2EE4C', '#0A1620'], [37, '#FFB347', '#0A1620'], [46, '#FF6A4D', '#0A1620'],
  [56, '#FF3D8B', '#FFFFFF'], [65, '#B23CFF', '#FFFFFF'], [80, '#5A1FD1', '#FFFFFF'],
];
const WAVE_SCALE = [
  [0, '#FFFFFF', '#0A1620'], [0.5, '#D7ECFF', '#0A1620'], [1, '#9FD0FF', '#0A1620'],
  [1.5, '#5DADF5', '#0A1620'], [2.5, '#2E7FD9', '#FFFFFF'], [3.5, '#7B3FD1', '#FFFFFF'], [5, '#B3001B', '#FFFFFF'],
];
function colorFor(scale, v) {
  if (v == null || isNaN(v)) return 'background:#EEF2F4';
  let c = scale[0];
  for (const s of scale) if (v >= s[0]) c = s;
  return `background:${c[1]};color:${c[2]}`;
}
const BEAUFORT = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
const beaufort = (kmh) => BEAUFORT.findIndex((x) => kmh < x) === -1 ? 12 : BEAUFORT.findIndex((x) => kmh < x);

/** Flecha que apunta HACIA DONDE VA el viento/ola (la dirección es "de donde viene") */
function arrow(deg) {
  if (deg == null || isNaN(deg)) return '–';
  return `<svg class="arrow" viewBox="0 0 24 24" style="transform:rotate(${(deg + 180) % 360}deg)" aria-hidden="true"><path d="M12 2l6 12h-4v8h-4v-8H6z"/></svg>`;
}

/* ---------------------------------------------------------------------- */
/* TEMPORALES RECIENTES (pestaña «Mejores horas»)                          */
/* Ola máxima de cada uno de los 7 días antes del día consultado (Open-Meteo */
/* Marine, misma celda que el resto), lluvia y rachas. Si hubo temporal     */
/* (ola de 4 m o más) se estima cuántos días tarda el mar en asentarse y el */
/* agua en aclarar, y cómo puede afectar al día consultado.                 */
/* ---------------------------------------------------------------------- */
const STORM = { temporal: 4, gruesa: 3, lluvia: 30 };
function stormInfo(q, d) {
  const m = d.storm?.marine, dl = d.storm?.daily;
  if (!m?.time?.length) return null;
  const hoy = madridToday(), days = [];
  for (let k = 7; k >= 0; k--) {
    const f = addDays(q.date, -k);
    const hs = m.time.map((t, i) => (t.startsWith(f) ? m.wave_height?.[i] : null)).filter((v) => v != null);
    const di = dl?.time ? dl.time.indexOf(f) : -1;
    days.push({
      fecha: f, hace: k, prevista: f >= hoy,
      hsMax: hs.length ? Math.round(Math.max(...hs) * 10) / 10 : null,
      lluvia: di >= 0 ? dl.precipitation_sum?.[di] ?? null : null,
      rachas: di >= 0 ? dl.wind_gusts_10m_max?.[di] ?? null : null,
    });
  }
  const antes = days.filter((x) => x.hace >= 1 && x.hsMax != null);
  if (!antes.length) return null;
  const dia = days.find((x) => x.hace === 0);
  const fuerte = antes.filter((x) => x.hsMax >= STORM.temporal), gruesa = antes.filter((x) => x.hsMax >= STORM.gruesa);
  const lluvia = Math.round(days.filter((x) => x.hace >= 1 && x.hace <= 4).reduce((a, x) => a + (x.lluvia || 0), 0));
  const maxAntes = Math.max(...antes.map((x) => x.hsMax));
  const base = { days, dia, lluvia, maxAntes, diaHs: dia?.hsMax ?? null };
  if (!fuerte.length) {
    const g = gruesa[gruesa.length - 1];
    return { ...base, nivel: g ? 'gruesa' : 'no', ultimo: g || null, efecto: g && g.hace <= 2 ? 'leve' : 'ninguno' };
  }
  const ultimo = fuerte[fuerte.length - 1];                          // el día de temporal más cercano
  const pico = fuerte.reduce((a, x) => (x.hsMax > a.hsMax ? x : a));
  let dias = pico.hsMax >= 8 ? 6 : pico.hsMax >= 6.5 ? 5 : pico.hsMax >= 5 ? 4 : 3;   // días hasta que el mar se asienta y el agua aclara
  if (lluvia >= STORM.lluvia) dias += 1;                               // los ríos enturbian rías y desembocaduras
  const quedan = dias - ultimo.hace;
  const sigue = base.diaHs != null && base.diaHs >= STORM.gruesa;
  const efecto = quedan >= 2 || sigue ? 'fuerte' : quedan >= 1 ? 'moderado' : quedan >= -2 ? 'ventana' : 'leve';
  return { ...base, nivel: 'temporal', ultimo, pico, dias, quedan, sigue, efecto };
}
/** Lo esencial para guardar en la previsión exportada */
function stormBrief(s) {
  if (!s) return null;
  return { nivel: s.nivel, efecto: s.efecto, olaMaxAntesM: s.maxAntes, olaDiaM: s.diaHs, lluvia4dMm: s.lluvia,
    ultimo: s.ultimo ? { fecha: s.ultimo.fecha, olaM: s.ultimo.hsMax, diasAntes: s.ultimo.hace } : null,
    diasParaAsentarse: s.dias ?? null, texto: stormText(s).plain };
}
function stormText(s) {
  const dAntes = (k) => (k === 1 ? 'el día antes' : `${k} días antes`);
  const fd = (f) => fmtDayLong(f).replace(/,? de \d{4}$/, '');
  if (s.nivel === 'no') return { title: 'Sin temporales en los 7 días anteriores', body: `Ola máxima en esos días: ${fmtNum(s.maxAntes, 1)} m. El mar no viene removido de días atrás.`, plain: 'Sin temporal en los 7 días anteriores' };
  if (s.nivel === 'gruesa') {
    const t = `Mar gruesa ${dAntes(s.ultimo.hace)} (olas de hasta ${fmtNum(s.ultimo.hsMax, 1)} m el ${fd(s.ultimo.fecha)}).`;
    const b = s.efecto === 'leve' ? ' Puede quedar algo de agua tomada en las playas abiertas; en uno o dos días se limpia.' : ' Ya ha pasado tiempo suficiente: poco efecto previsible.';
    return { title: 'Mar gruesa en los días anteriores', body: t + b, plain: t + b };
  }
  const head = `Temporal fuerte en esta zona: olas de hasta ${fmtNum(s.pico.hsMax, 1)} m el ${fd(s.pico.fecha)}`
    + (s.ultimo.fecha !== s.pico.fecha ? ` y todavía ${fmtNum(s.ultimo.hsMax, 1)} m el ${fd(s.ultimo.fecha)}` : '')
    + ` (${dAntes(s.ultimo.hace)} del día consultado).`;
  const est = `Tras un temporal así, el mar suele tardar unos ${s.dias} días en asentarse y el agua en aclarar${s.lluvia >= STORM.lluvia ? ` (un día más por la lluvia: ${s.lluvia} mm en los últimos días enturbian rías y desembocaduras)` : ''}.`;
  const efx = {
    fuerte: `<b>Efecto previsto ese día: fuerte.</b> Lo normal es agua tomada y removida, ova y algas sueltas, resaca y mar de fondo que no termina de bajar${s.sigue ? ` (ese día aún hay olas de ${fmtNum(s.diaHs, 1)} m)` : ''}. En playas y rocas abiertas la pesca suele ser difícil y los peces se apartan. Mejor zonas resguardadas: interior de rías, puertos, ensenadas y desembocaduras con agua más limpia. Pesca a fondo con cebos de mucho olor, y señuelos de colores visibles o con vibración.`,
    moderado: '<b>Efecto previsto ese día: moderado.</b> El mar está bajando, pero en las playas abiertas el agua puede seguir tomada. Las zonas que antes aclaran (puntas con corriente, rías, playas medianas) pueden ir bien: el fondo removido deja alimento y los depredadores entran a comer cuando el agua empieza a limpiar.',
    ventana: '<b>Efecto previsto ese día: leve, posible buena ventana.</b> El mar ya se ha asentado y el agua está aclarando. Los días siguientes a un temporal suelen ser buenos: hay alimento removido y los peces vuelven a las orillas. Todavía puede quedar algo de ova en las playas más expuestas.',
    leve: '<b>Efecto previsto ese día: poco.</b> El temporal ya queda lejos; el mar ha tenido tiempo de asentarse.',
  }[s.efecto];
  const plain = `${head} ${est} ${efx.replace(/<[^>]+>/g, '')}`;
  return { title: 'Temporal fuerte en los días anteriores', head, body: `${est} ${efx}`, plain, red: true };
}
function blockTemporal(q, d) {
  const s = stormInfo(q, d);
  if (!s) return '';
  const t = stormText(s), max = Math.max(6, ...s.days.map((x) => x.hsMax || 0));
  const bars = s.days.map((x) => {
    const h = x.hsMax == null ? 0 : Math.max(4, Math.round((x.hsMax / max) * 100));
    const cls = x.hsMax == null ? 'na' : x.hsMax >= STORM.temporal ? 'red' : x.hsMax >= STORM.gruesa ? 'amb' : 'ok';
    const lab = x.hace === 0 ? 'Día' : new Date(`${x.fecha}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }).replace('.', '');
    return `<div class="sb ${cls}${x.prevista ? ' prev' : ''}${x.hace === 0 ? ' cur' : ''}" title="${esc(x.fecha)}"><span class="v">${x.hsMax == null ? '–' : fmtNum(x.hsMax, 1)}</span><span class="b" style="height:${h}%"></span><span class="l">${esc(lab)}</span></div>`;
  }).join('');
  return `<section class="block storm-block">
    <h2>Temporales recientes</h2>
    ${t.red ? `<div class="storm-alert" role="alert"><b>⚠ ${esc(t.head)}</b><p>${t.body}</p></div>` : `<p class="storm-${s.nivel}"><b>${esc(t.title)}.</b> ${esc(t.body)}</p>`}
    <div class="storm-bars" aria-label="Ola máxima de cada día">${bars}</div>
    <p class="small muted">Ola máxima de cada día (m) en los 7 días antes del día consultado y en ese día${s.days.some((x) => x.prevista) ? '; las barras rayadas son previsión' : ''}. Rojo: 4 m o más (temporal); ámbar: 3 a 4 m (mar gruesa). La estimación es orientativa: las rías y zonas resguardadas se limpian antes que las playas abiertas.</p>
  </section>`;
}

/** De dónde sale cada dato (MeteoGalicia primero cuando hay clave) */
function blockFuentes(d) {
  const f = d.fuentes;
  if (!f) return '';
  const row = (k, v) => `<li><span>${k}</span><b class="${/MeteoGalicia/.test(v) ? 'src-mg' : ''}">${esc(v)}</b></li>`;
  const mg = Object.values(f).some((v) => /MeteoGalicia/.test(v));
  return `<section class="block src-block"><h2>Fuentes de datos</h2>
    <ul class="src-list">${row('Viento', f.viento)}${row('Rachas', f.rachas)}${row('Temperatura', f.temperatura)}${row('Lluvia', f.lluvia)}${row('Oleaje', f.oleaje)}${row('Temperatura del agua', f.aguaMar)}${row('Presión', f.presion)}${row('Mareas', f.mareas)}</ul>
    <p class="note">${mg ? 'MeteoGalicia va primero en todo lo que da para este punto y día; el resto sale de Open-Meteo.' : getSettings().key ? 'MeteoGalicia no dio datos para este punto o día (da previsión de unos 4 días); se usa Open-Meteo.' : 'Sin clave de MeteoGalicia en este móvil: todo sale de Open-Meteo. Ponla en Ajustes para usar MeteoGalicia primero.'}</p>
  </section>`;
}

/* Pestañas del informe: cada una agrupa bloques del mismo tipo */
const RES_TABS = [
  { key: 'mapa', name: 'Mapa' },
  { key: 'alertas', name: 'Alertas' },
  { key: 'mar', name: 'Viento y mar' },
  { key: 'barometro', name: 'Barómetro' },
  { key: 'mareas', name: 'Mareas y luna' },
  { key: 'batimetria', name: 'Batimetría' },
  { key: 'horas', name: 'Mejores horas' },
  { key: 'tendencias', name: 'Tendencias' },
  { key: 'especies', name: 'Especies' },
];

function renderResTabs() {
  const nav = $('#resTabs');
  if (!nav) return;
  const al = state.alertSum;
  const badge = (t) => (t.key === 'alertas' && al?.n ? ` <span class="tab-badge lv-${al.max}" aria-label="${al.n} avisos">${al.n}</span>` : '');
  nav.innerHTML = RES_TABS.map((t) => `<button type="button" role="tab" id="tab-${t.key}" class="res-tab" data-tab="${t.key}" aria-controls="panel-${t.key}">${esc(t.name)}${badge(t)}</button>`).join('');
}

/** Muestra una pestaña del informe y oculta las demás */
function showResTab(key, scrollTop = true) {
  if (!RES_TABS.some((t) => t.key === key)) key = RES_TABS[0].key;
  state.resTab = key;
  document.querySelectorAll('#resBody .tab-panel').forEach((p) => { p.hidden = p.dataset.tab !== key; });
  document.querySelectorAll('#resTabs .res-tab').forEach((b) => {
    const on = b.dataset.tab === key;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && scrollTop) b.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  if (scrollTop) $('#resBody').scrollTop = 0;
  // Los mapas que estaban ocultos recalculan su tamaño al verse
  [miniMap, ...subMaps].filter(Boolean).forEach((m) => {
    try {
      const el = m.getContainer();
      if (el.offsetParent !== null) { const c = m.getCenter(), z = m.getZoom(); m.invalidateSize({ animate: false }); m.setView(c, z, { animate: false }); }
    } catch { /* mapa ya cerrado */ }
  });
}

/**
 * @param fromCache false = consulta nueva · true = última consulta guardada (sin conexión)
 *                  'archive' = previsión exportada abierta desde "Análisis de previsiones pasadas"
 */
function render(q, d, fromCache) {
  const mode = fromCache === 'archive' ? 'archive' : fromCache ? 'cache' : 'live';
  state.lastRender = { q, d, mode };
  const pdfBtn = $('#btnPdf');
  if (pdfBtn) pdfBtn.disabled = false;
  // "Exportar previsiones" solo tiene sentido en una previsión que no viene ya del historial
  const expBtn = $('#btnExport');
  if (expBtn) { expBtn.hidden = mode === 'archive'; expBtn.disabled = false; }
  const body = $('#resBody');
  // Cabecera: el pesquero de «Mis pesqueros» (si el punto es uno de ellos), el día, las horas y la posición
  const spot = q.spot || (typeof spotNameFor === 'function' ? spotNameFor(q) : null);
  const day = fmtDayLong(q.date).replace(/^./, (c) => c.toUpperCase());
  const hours = `${String(q.from).padStart(2, '0')}:00 a ${String(q.to).padStart(2, '0')}:00`;
  $('#resTitle').textContent = spot ? `📍 ${spot}` : day;
  $('#resSub').textContent = spot ? `${day} · ${hours} · ${q.lat.toFixed(4)}, ${q.lon.toFixed(4)}` : `${hours} en ${q.lat.toFixed(4)}, ${q.lon.toFixed(4)}`;
  document.title = spot ? `${spot} · Pesca Galicia` : 'Pesca Galicia';

  const banner = $('#resBanner');
  const msgs = [];
  const fmtWhen = (t) => new Date(t).toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'short' });
  if (mode === 'archive') {
    const exp = state.archiveMeta?.exportedAt;
    msgs.push(`Previsión guardada: descargada el ${fmtWhen(d.fetchedAt)}${exp ? ` y exportada el ${fmtWhen(exp)}` : ''}.`);
  } else if (mode === 'cache') {
    msgs.push(`Sin conexión: datos guardados el ${fmtWhen(d.fetchedAt)}.`);
  }
  banner.className = 'banner';
  banner.hidden = msgs.length === 0;
  banner.textContent = msgs.join(' ');

  clearSubMaps();
  // Cada bloque se genera por separado: si uno falla, se avisa en su sitio
  // y el resto del informe se muestra igualmente.
  // Cada bloque va a una pestaña del informe (RES_TABS)
  const blocks = [
    ['Alertas', 'alertas', () => (typeof blockAlertas === 'function' ? blockAlertas(q, d) : '')],
    ['Fuentes de datos', 'mar', () => blockFuentes(d)],
    ['Temporales recientes', 'horas', () => blockTemporal(q, d)],
    ['Calendario de actividad', 'horas', () => (typeof blockActividad === 'function' ? blockActividad(q, d) : '')],
    ['Zona seleccionada', 'mapa', () => blockMap(q, d)],
    ['Viento y brújula', 'mapa', () => (typeof blockBrujula === 'function' ? blockBrujula(q, d) : '')],
    ['Resumen del día', 'mapa', () => blockA(q, d)],
    ['Próximos días', 'mapa', () => (typeof blockDias === 'function' ? blockDias(q, d) : '')],
    ['Embalse de Belesar', 'mapa', () => (typeof blockEmbalse === 'function' && (d.embalse !== undefined || embalseZona(q)) ? blockEmbalse(q, d) : '')],
    ['Presión', 'barometro', () => blockLubina(q, d, 'presion')],
    ['Isobaras', 'barometro', () => blockIsobars(q, d)],
    ['Viento y oleaje', 'mar', () => blockB(q, d)],
    ['Mar de fondo', 'mar', () => blockSwell(q, d)],
    ['Especies', 'especies', () => blockEspecies(q, d)],
    ['Mareas', 'mareas', () => blockC(q, d)],
    ['Luna y sol', 'mareas', () => blockD(q)],
    ['Batimetría', 'batimetria', () => blockBathy()],
    ['Tendencias', 'tendencias', () => blockTrends(q, d)],
  ];
  body.innerHTML = RES_TABS.map((t) => `<div class="tab-panel" id="panel-${t.key}" role="tabpanel" aria-labelledby="tab-${t.key}" data-tab="${t.key}">
      ${blocks.filter((b) => b[1] === t.key).map(([name, , fn]) => safeBlock(name, fn)).join('')}
    </div>`).join('');
  try { state.alertSum = typeof alertasResumen === 'function' ? alertasResumen(q, d) : null; } catch (e) { state.alertSum = null; }
  renderResTabs();
  // Los mapas se crean con todas las pestañas visibles (Leaflet necesita su tamaño) y después se ocultan
  [['zona', initMiniMap], ['batimetría', initBathy], ['isobaras', initIsobars]].forEach(([name, fn]) => {
    try { fn(q, d); } catch (e) { reportError(`mapa de ${name}`, e); }
  });
  showResTab(state.resTab || RES_TABS[0].key, false);
  // Casilla "Consejos": desmarcada por defecto en cada consulta
  const chk = $('#chkTips');
  if (chk) chk.addEventListener('change', (e) => { $('#tipsBox').hidden = !e.target.checked; });

  // Marcador azul en el punto marino usado (si se desplazó)
  if (state.seaMarker) { state.seaMarker.remove(); state.seaMarker = null; }
  if (d.marine?.shiftedKm > 0 && d.marine.cell) {
    state.seaMarker = L.marker([d.marine.cell.lat, d.marine.cell.lon], {
      icon: L.divIcon({ className: '', html: '<div class="pin-sea"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }),
      title: 'Punto de oleaje usado',
    }).addTo(state.map);
  }
}

/* ----- Bloque 0: zona seleccionada (vista ampliada) -----
   Con conexión: Google Maps incrustado en vista satélite (sin API Key).
   Sin conexión: minimapa de Leaflet con las teselas satélite que el
   Service Worker haya guardado. Siempre: enlace que abre la app de Google Maps. */
let miniMap = null;

function blockMap(q, d) {
  const ll = `${q.lat},${q.lon}`;
  const embed = `https://maps.google.com/maps?q=${ll}&t=k&z=16&hl=es&output=embed`;
  const open = `https://www.google.com/maps/search/?api=1&query=${ll}`;
  const online = navigator.onLine;
  const shifted = d.marine?.shiftedKm > 0 && d.marine.cell;

  const view = online
    ? `<iframe class="zone-frame" src="${embed}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"
         title="Vista satélite de la zona seleccionada" allowfullscreen></iframe>`
    : '<div id="miniMap" class="zone-frame" role="img" aria-label="Vista satélite guardada de la zona"></div>';

  const note = !online
    ? '<p class="note">Sin conexión: se muestra la imagen satélite guardada, si viste esta zona antes.</p>'
    : shifted
      ? `<p class="note">El oleaje se ha tomado de un punto de mar a ${fmtNum(d.marine.cellDistKm, 1)} km; lo ves en azul en el mapa principal.</p>`
      : '';

  return `
  <section class="block">
    <h2>Zona seleccionada <span class="src">${online ? 'Google Maps' : 'Mapa guardado'}</span></h2>
    <div class="zone-wrap">${view}${typeof windBadge === 'function' ? windBadge(q, d) : ''}</div>
    <div class="block-inner zone-foot">
      <span class="zone-coords">${q.lat.toFixed(5)}, ${q.lon.toFixed(5)}</span>
      <a class="btn secondary btn-a" href="${open}" target="_blank" rel="noopener">Abrir en Google Maps</a>
    </div>
    ${note ? `<div class="block-inner" style="padding-top:0">${note}</div>` : ''}
  </section>`;
}

function initMiniMap(q, d) {
  if (miniMap) { miniMap.remove(); miniMap = null; }
  const el = document.getElementById('miniMap');
  if (!el) return;
  miniMap = L.map(el, { zoomControl: false, attributionControl: true }).setView([q.lat, q.lon], 15);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imágenes © Esri',
  }).addTo(miniMap);
  L.marker([q.lat, q.lon], { icon: pinIcon(), interactive: false }).addTo(miniMap);
  if (d.marine?.shiftedKm > 0 && d.marine.cell) {
    L.marker([d.marine.cell.lat, d.marine.cell.lon], {
      icon: L.divIcon({ className: '', html: '<div class="pin-sea"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }),
      interactive: false,
    }).addTo(miniMap);
  }
}

/* ----- Mapas secundarios (batimetría e isobaras): se rehacen en cada render ----- */
let subMaps = [];
function clearSubMaps() {
  subMaps.forEach((m) => { try { m.remove(); } catch (e) { console.warn('No se pudo cerrar un mapa', e); } });
  subMaps = [];
}

/** Ejecuta un bloque del informe; si falla, devuelve un aviso en lugar de romper todo */
function safeBlock(name, fn) {
  try { return fn(); }
  catch (e) {
    reportError(name, e);
    return `<section class="block"><h2>${esc(name)}</h2><div class="block-inner">
      <p class="note warn">Este bloque no se ha podido mostrar.</p>
      <p class="note">Detalle técnico: ${esc(e && e.message ? e.message : String(e))}</p></div></section>`;
  }
}
function reportError(where, e) { console.error(`[Pesca Galicia] Error en ${where}:`, e); }

const ESRI = (path) => `https://server.arcgisonline.com/ArcGIS/rest/services/${path}/MapServer/tile/{z}/{y}/{x}`;
const seaIcon = () => L.divIcon({ className: '', html: '<div class="pin-sea"></div>', iconSize: [14, 14], iconAnchor: [7, 7] });

/* ----- Bloque Lubina: temperatura del agua, oleaje, presión y consejos ----- */
function sparkline(ts, ps, tMark) {
  const pts = ts.map((t, i) => [t, ps[i]]).filter((x) => x[1] != null);
  if (pts.length < 2) return '';
  const W = 300, Hh = 64, pad = 4;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  let lo = Math.min(...pts.map((x) => x[1])), hi = Math.max(...pts.map((x) => x[1]));
  if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
  const X = (t) => pad + ((t - t0) / (t1 - t0)) * (W - 2 * pad);
  const Y = (p) => pad + (1 - (p - lo) / (hi - lo)) * (Hh - 2 * pad);
  const d = pts.map((x, i) => `${i ? 'L' : 'M'}${X(x[0]).toFixed(1)},${Y(x[1]).toFixed(1)}`).join('');
  const ref = lo < 1013 && hi > 1013 ? `<line x1="0" x2="${W}" y1="${Y(1013)}" y2="${Y(1013)}" class="sp-ref"/>` : '';
  const mark = tMark >= t0 && tMark <= t1 ? `<line x1="${X(tMark)}" x2="${X(tMark)}" y1="0" y2="${Hh}" class="sp-mark"/>` : '';
  return `<figure class="spark">
    <svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Evolución de la presión en los 3 días previos">
      ${ref}<path d="${d}" class="sp-line"/>${mark}
    </svg>
    <figcaption><span>${fmtNum(lo)}–${fmtNum(hi)} hPa · 3 días previos y día elegido</span><span>| = inicio de tu salida${ref ? ' · - - 1013 hPa' : ''}</span></figcaption>
  </figure>`;
}

/**
 * Condiciones de tu horario para los consejos de especies (LUBINA.advice y ESPECIES).
 * Devuelve c = { wMax, wAvg, period, sst, swellH, swellT, wind:{v, gust, dir, rel}, tides, phases,
 *   tideSeg:[{estado, desde, hasta, min}], light:[{cat, desde, hasta, min}], sun, coef, rain,
 *   prevMax, zona, month, r0, r1 }
 */
function speciesConditions(q, d) {
  const dayStart = naiveMs(`${q.date}T00:00`);
  const r0 = dayStart + q.from * H, r1 = dayStart + q.to * H;
  const mh = d.marine?.hourly, fh = d.forecast?.hourly;
  const inWin = (t) => t >= r0 && t <= r1;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const per = [], wsp = [], gst = [], dirs = [], wav = [], sst = [], swH = [], swT = [];
  (mh?.time || []).forEach((t, i) => { const ms = naiveMs(t); if (!inWin(ms)) return;
    if (mh.wave_period?.[i] != null) per.push(mh.wave_period[i]);
    if (mh.wave_height?.[i] != null) wav.push(mh.wave_height[i]);
    if (mh.sea_surface_temperature?.[i] != null) sst.push(mh.sea_surface_temperature[i]);
    if (mh.swell_wave_height?.[i] != null) swH.push(mh.swell_wave_height[i]);
    if (mh.swell_wave_period?.[i] != null) swT.push(mh.swell_wave_period[i]); });
  (fh?.time || []).forEach((t, i) => { const ms = naiveMs(t); if (!inWin(ms)) return;
    if (fh.wind_speed_10m?.[i] != null) wsp.push(fh.wind_speed_10m[i]);
    if (fh.wind_gusts_10m?.[i] != null) gst.push(fh.wind_gusts_10m[i]);
    if (fh.wind_direction_10m?.[i] != null) dirs.push(fh.wind_direction_10m[i]); });
  let wind = null;
  if (wsp.length) {
    const dir = dirs.length ? dirs[Math.floor(dirs.length / 2)] : null;
    const a = dir == null ? 90 : angDiff(dir, coastFacing(q.lat, q.lon).deg);
    wind = { v: mean(wsp), gust: gst.length ? Math.max(...gst) : null, dir: compass(dir), rel: a < 60 ? 'on' : a > 120 ? 'off' : 'lat' };
  }
  const all = d.tides?.extremes || [];
  const ex = all.filter((e) => e.t > r0 - 9 * H && e.t < r1 + 9 * H);
  const tides = ex.map((e) => ({ ...e, hm: naiveHM(e.t), inWin: inWin(e.t) }));
  // Tramos de marea del consejo de lubina, recortados a tu horario (30 min como mínimo)
  const phases = [];
  const add = (fase, a, b) => { const x = Math.max(a, r0), y = Math.min(b, r1); if (y - x >= 30 * 60000) phases.push({ fase, t: x, desde: naiveHM(x), hasta: naiveHM(y) }); };
  ex.forEach((e, i) => {
    if (e.type === 'low') {
      add('paradaBaja', e.t - H, e.t + H);
      const hi = ex.slice(i + 1).find((x) => x.type === 'high');
      if (hi) add('subiendo', e.t + H, hi.t - H);
    } else add('pleamar', e.t - H, e.t + H);
  });
  phases.sort((a, b) => a.t - b.t);

  // Tramos de 15 min de tu horario: estado de la marea y franja de luz, agrupados
  const step = 15 * 60000, seg = (arr, key, val, t) => {
    const last = arr[arr.length - 1];
    if (last && last[key] === val && last.b === t) { last.b = t + step; last.min += 15; }
    else arr.push({ [key]: val, a: t, b: t + step, min: 15 });
  };
  let tideSeg = null;
  if (ex.length) {
    tideSeg = [];
    for (let t = r0; t < r1; t += step) {
      const prev = [...ex].reverse().find((e) => e.t <= t), next = ex.find((e) => e.t > t);
      let st = null;
      if ((prev && t - prev.t <= H && prev.type === 'low') || (next && next.t - t <= H && next.type === 'low')) st = 'bajamar';
      else if ((prev && t - prev.t <= H && prev.type === 'high') || (next && next.t - t <= H && next.type === 'high')) st = 'pleamar';
      else if (next) st = next.type === 'high' ? 'subiendo' : next.t - t <= 2 * H ? 'antesBajamar' : 'bajando';
      else if (prev) st = prev.type === 'low' ? 'subiendo' : 'bajando';
      if (st) seg(tideSeg, 'estado', st, t);
    }
  }
  let sun = { sr: null, ss: null, srIn: false, ssIn: false };
  const light = [];
  if (typeof SunCalc !== 'undefined') {
    const st = SunCalc.getTimes(naiveToDate(naiveMs(`${q.date}T12:00`)), q.lat, q.lon);
    const sr = toNaive(st.sunrise), ss = toNaive(st.sunset), noon = toNaive(st.solarNoon);
    sun = { sr, ss, srIn: sr >= r0 - 45 * 60000 && sr <= r1, ssIn: ss >= r0 && ss <= r1 + 45 * 60000 };
    for (let t = r0; t < r1; t += step) {
      const m = t + step / 2;
      const cat = m >= sr - H && m < sr + 1.5 * H ? 'amanecer' : m >= ss - 1.5 * H && m < ss + H ? 'atardecer'
        : m < sr - H ? 'madrugada' : m >= ss + H ? 'noche' : Math.abs(m - noon) <= 1.5 * H ? 'mediodia' : 'dia';
      seg(light, 'cat', cat, t);
    }
  }
  const fix = (a) => a.forEach((x) => { x.desde = naiveHM(x.a); x.hasta = naiveHM(x.b); });
  if (tideSeg) fix(tideSeg); fix(light);
  const coefs = ex.filter((e) => e.coef != null && naiveYMD(e.t) === q.date).map((e) => e.coef);
  const pw = d.prevWaves?.wave_height?.filter((v) => v != null) || [];
  return {
    wMax: wav.length ? Math.max(...wav) : null, wAvg: mean(wav), period: mean(per), sst: mean(sst),
    swellH: swH.length ? Math.max(...swH) : null, swellT: mean(swT),
    wind, tides, phases, tideSeg, light, sun,
    coef: coefs.length ? Math.max(...coefs) : null,
    rain: d.forecast?.daily?.precipitation_sum?.[0] ?? null,
    prevMax: pw.length ? Math.max(...pw) : null,
    zona: typeof ESPECIES !== 'undefined' ? ESPECIES.zona(q.lat, q.lon) : null,
    moon: typeof SunCalc !== 'undefined' ? { ill: SunCalc.getMoonIllumination(naiveToDate((r0 + r1) / 2)).fraction } : null,
    month: +q.date.slice(5, 7), date: q.date, from: q.from, to: q.to, r0, r1,
  };
}

/** Lista «Dónde / Cuándo / Cómo» para tu horario */
function adviceHtml(q, A) {
  const sec = (t, arr) => (arr.length ? `<h3 class="adv-h">${t}</h3><ul class="adv-list">${arr.map((x) => `<li>${x}</li>`).join('')}</ul>` : '');
  return `<div class="advice">
    <p class="adv-intro">Para tu horario, <b>${pad2(q.from)}:00–${pad2(q.to)}:00</b>, según la previsión:</p>
    ${sec('Dónde', A.donde)}${sec('Cuándo', A.cuando)}${sec('Cómo', A.como)}
  </div>`;
}

/** Consejos de lubina para tu horario: reglas de lubina.js + guía de especies */
function lubinaAdviceHtml(q, d) {
  const c = speciesConditions(q, d);
  const A = LUBINA.advice(c);
  if (typeof ESPECIES !== 'undefined') {
    const B = ESPECIES.advice('lubina', c);
    // Horas en orden: primero lo general de lubina.js, luego los tramos con hora, luego el resto
    const timed = (x) => /^<b>\d\d:\d\d/.test(x);
    const all = [...A.cuando, ...B.cuando];
    A.donde = [...B.donde, ...A.donde];
    A.cuando = [...A.cuando.filter((x) => !timed(x)), ...all.filter(timed).sort((x, y) => x.slice(3, 8).localeCompare(y.slice(3, 8))), ...B.cuando.filter((x) => !timed(x))];
    A.como = [...A.como, ...B.como];
  }
  return adviceHtml(q, A);
}

/** Consejos generales de lubina, siempre desplegados (subpestaña Lubina de «Especies») */
function blockTips() {
  return `<section class="block"><h2>Consejos para la lubina <span class="src">Referencia</span></h2><div class="block-inner"><div class="tips">${LUBINA.TIPS_HTML}</div></div></section>`;
}

/* ----- Pestaña «Especies»: lubina, sargo y dorada (reglas en especies.js) ----- */
function blockEspecies(q, d) {
  if (typeof ESPECIES === 'undefined') return '<section class="block"><h2>Especies</h2><div class="block-inner"><p class="note warn">Falta especies.js: sube la carpeta completa.</p></div></section>';
  const c = speciesConditions(q, d);
  const E = ESPECIES, list = E.LIST.map((x) => ({ ...x, ev: E.evaluate(x.key, c) }));
  const order = [...list].sort((a, b) => b.ev.score - a.ev.score);
  const cur = list.some((x) => x.key === state.spTab) ? state.spTab : order[0].key;
  state.spTab = cur;
  // Cefalópodos (calamar, choco y pulpo) van juntos en una subpestaña
  const isCef = (k) => E.CEF?.includes(k);
  const cefs = list.filter((x) => isCef(x.key));
  const cefCur = isCef(cur) ? cur : (cefs.length ? [...cefs].sort((a, b) => b.ev.score - a.ev.score)[0].key : null);
  const tabKeys = [...list.filter((x) => !isCef(x.key)).map((x) => [x.key, x.name]), ...(cefs.length ? [['cef', 'Cefalópodos']] : [])];
  const curTab = isCef(cur) ? 'cef' : cur;
  const safety = E.safety(c), scen = E.scenarios(c);
  const where = c.zona ? `${c.zona.name}` : 'tu punto';
  const rank = order.map((x) => `
      <button type="button" class="sp-rank v-${x.ev.level}" data-go-sp="${x.key}">
        <span class="sp-rank-name">${x.name}${isCef(x.key) ? '<small>cefalópodo</small>' : ''}</span>
        <span class="sp-bar"><i style="width:${x.ev.score}%"></i></span>
        <span class="sp-rank-val">${x.ev.score}</span>
        <span class="sp-rank-lab">${x.ev.label}</span>
      </button>`).join('');
  const top = `
  <section class="block">
    <h2>¿Qué especie buscar? <span class="src">Orientativo</span></h2>
    <div class="block-inner">
      <p class="adv-intro">Tu horario, <b>${pad2(q.from)}:00–${pad2(q.to)}:00</b>, en ${esc(where)}. Nota de 0 a 100 según la época, la mar, la luz, la marea, el viento y el agua. Toca una especie para ver sus consejos.</p>
      <div class="sp-ranks">${rank}</div>
      ${safety.length ? `<div class="verdict v-bad sp-safe"><div class="v-head"><span class="v-label">Seguridad</span></div><ul class="adv-list">${safety.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${scen.length ? `<h3 class="adv-h">Situaciones de la guía que encajan</h3><ul class="adv-list">${scen.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
    </div>
  </section>`;
  const tabs = `<div class="sp-tabs" role="tablist" aria-label="Especies">${tabKeys.map(([k, n]) => `<button type="button" role="tab" class="sp-tab${k === 'cef' ? ' sp-tab-cef' : ''}" data-sp="${k}" aria-selected="${k === curTab}">${n}</button>`).join('')}</div>`;
  const art = E.ART;
  const panel = (x) => {
    const ev = x.ev, M = E.mes(x.key, c.month);
    const verdict = `
    <section class="block">
      <h2>${x.name} hoy <span class="src">Orientativo</span></h2>
      <div class="block-inner">
        <div class="verdict v-${ev.level}">
          <div class="v-head"><span class="v-label">${x.name} · ${esc(M.name)}</span><span class="v-val">${ev.score}/100</span></div>
          <p class="v-text">${ev.label} para ${art[x.key]}</p>
          ${ev.parts ? `<div class="sp-parts">${ev.parts.map((p) => `<div class="sp-part"><span class="sp-part-k"><b>${p.k}</b><small>${p.sub}</small></span><span class="sp-bar"><i style="width:${Math.round((100 * p.v) / p.max)}%"></i></span><span class="sp-part-v">${p.v}/${p.max}</span></div>`).join('')}</div>` : ''}
          ${ev.pros.length ? `<h3 class="adv-h">A favor</h3><ul class="adv-list sp-pros">${ev.pros.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}
          ${ev.cons.length ? `<h3 class="adv-h">En contra</h3><ul class="adv-list sp-cons">${ev.cons.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}
        </div>
      </div>
    </section>`;
    let adv;
    if (x.key === 'lubina') adv = safeBlock('Lubina: dónde, cuándo y cómo', () => blockLubina(q, d, 'consejos')) + safeBlock('Lubina: agua y ola', () => blockLubina(q, d, 'mar'));
    else adv = safeBlock(`${x.name}: dónde, cuándo y cómo`, () => `<section class="block"><h2>${x.name}: dónde, cuándo y cómo <span class="src">Orientativo</span></h2><div class="block-inner">${adviceHtml(q, E.advice(x.key, c))}</div></section>`);
    const ref = safeBlock(`Resumen: ${x.name}`, () => `<section class="block"><h2>Resumen: ${x.name.toLowerCase()} <span class="src">Guía</span></h2><div class="block-inner"><div class="tips sp-ref">${E.summaryHtml(x.key, c.month)}</div></div></section>`);
    const extra = x.key === 'lubina' ? safeBlock('Consejos para la lubina', () => blockTips()) : '';
    if (isCef(x.key)) return `<div class="sp-sub" data-sub="${x.key}"${x.key === cefCur ? '' : ' hidden'}><h2 class="sp-print-title">${x.name}</h2>${verdict}${adv}${ref}</div>`;
    return `<div class="sp-panel" data-sp="${x.key}" role="tabpanel"${x.key === cur ? '' : ' hidden'}>
      <h2 class="sp-print-title">${x.name}</h2>${verdict}${adv}${ref}${extra}</div>`;
  };
  const cefPanel = cefs.length ? `<div class="sp-panel" data-sp="cef" role="tabpanel"${curTab === 'cef' ? '' : ' hidden'}>
      <section class="block"><h2>Cefalópodos <span class="src">Orientativo</span></h2><div class="block-inner">
        <p class="adv-intro">La nota de cada uno separa tres cosas: <b>si están</b> (época y reproducción), <b>si están activos</b> (luz, corriente y temperatura) y <b>si es fácil pescarlos</b> (mar, agua, viento y lluvia). La mar de fondo y el viento cuentan como dificultad para presentar el señuelo, no como que se vayan. Elige uno:</p>
        <div class="sp-subtabs" role="tablist">${cefs.map((x) => `<button type="button" role="tab" class="sp-subtab v-${x.ev.level}" data-sub="${x.key}" aria-selected="${x.key === cefCur}"><b>${x.name}</b><span>${x.ev.score}</span></button>`).join('')}</div>
      </div></section>
      ${cefs.map(panel).join('')}</div>` : '';
  const norma = `<section class="block"><h2>Normativa básica <span class="src">Guía</span></h2><div class="block-inner"><div class="tips">${E.NORMATIVA_HTML}</div></div></section>`;
  return top + tabs + list.filter((x) => !isCef(x.key)).map(panel).join('') + cefPanel + norma;
}

/** Cambia de subpestaña dentro de «Especies» */
function showSpTab(key) {
  const cef = typeof ESPECIES !== 'undefined' && ESPECIES.CEF?.includes(key);
  if (key === 'cef') key = document.querySelector('#resBody .sp-subtab[aria-selected="true"]')?.dataset.sub || 'calamar';
  const tab = cef || ESPECIES?.CEF?.includes(key) ? 'cef' : key;
  state.spTab = key;
  document.querySelectorAll('#resBody .sp-panel').forEach((p) => { p.hidden = p.dataset.sp !== tab; });
  document.querySelectorAll('#resBody .sp-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sp === tab)));
  if (tab === 'cef') {
    document.querySelectorAll('#resBody .sp-sub').forEach((p) => { p.hidden = p.dataset.sub !== key; });
    document.querySelectorAll('#resBody .sp-subtab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sub === key)));
  }
}

/**
 * Bloque Lubina, en dos partes para las pestañas del informe:
 *   part 'mar'     → agua y ola máxima (pestaña «Viento y mar»)
 *   part 'presion' → presión (pestaña «Barómetro»)
 *   part 'consejos' → dónde, cuándo y cómo pescar (tras el mar de fondo)
 */
function blockLubina(q, d, part = 'all') {
  const dayStart = naiveMs(`${q.date}T00:00`);
  const r0 = dayStart + q.from * H, r1 = dayStart + q.to * H;
  const mh = d.marine?.hourly;

  const sst = [], waves = [];
  (mh?.time || []).forEach((t, i) => {
    const ms = naiveMs(t);
    if (ms < r0 || ms > r1) return;
    if (mh.sea_surface_temperature?.[i] != null) sst.push(mh.sea_surface_temperature[i]);
    if (mh.wave_height?.[i] != null) waves.push(mh.wave_height[i]);
  });
  const sstAvg = sst.length ? sst.reduce((a, b) => a + b, 0) / sst.length : null;
  const wMax = waves.length ? Math.max(...waves) : null;

  const T = LUBINA.temperature(sstAvg);
  const W = LUBINA.waves(wMax);
  const P = d.pressure ? LUBINA.pressure(d.pressure.t, d.pressure.p, r0) : null;

  // Complementos con las mareas del día
  let wExtra = '';
  if (W && d.tides) {
    const ex = d.tides.extremes;
    const lows = ex.filter((e) => e.type === 'low' && naiveYMD(e.t) === q.date);
    if (W.level === 'calm') {
      const wins = lows.map((lo) => {
        const hi = ex.find((e) => e.type === 'high' && e.t > lo.t);
        return hi ? `${naiveHM(lo.t - 2 * H)} – ${naiveHM(hi.t + 2 * H)}` : null;
      }).filter(Boolean);
      if (wins.length) wExtra = `Ventana ese día: <b>${wins.join('</b> y <b>')}</b>`;
    } else if (W.level === 'big' && lows.length) {
      wExtra = `Bajamares a evitar: <b>${lows.map((e) => naiveHM(e.t)).join('</b> y <b>')}</b>`;
    }
  }

  const verdict = (label, value, res, extra = '') => `
    <div class="verdict v-${res ? res.level : 'none'}">
      <div class="v-head"><span class="v-label">${label}</span><span class="v-val">${value}</span></div>
      <p class="v-text">${res ? esc(res.text) : 'Sin datos para tu horario.'}</p>
      ${extra ? `<p class="v-extra">${extra}</p>` : ''}
    </div>`;

  let pressureHtml;
  if (P) {
    const sign = P.d6 > 0 ? '+' : P.d6 < 0 ? '−' : '';
    pressureHtml = `
    <div class="verdict v-${P.level}">
      <div class="v-head"><span class="v-label">Presión</span><span class="v-val">${fmtNum(P.p0)} hPa</span></div>
      <p class="v-text">${esc(P.title)}</p>
      <p class="v-extra">${sign}${fmtNum(Math.abs(P.d6), 1)} hPa en las 6 h previas a las ${String(q.from).padStart(2, '0')}:00${P.key === 'highStable' || P.key === 'highNew' ? ` · ${P.highHours} h seguidas por encima de ${LUBINA.pressureCuts.high} hPa` : ''}</p>
      ${sparkline(d.pressure.t.filter((t) => t >= r0 - 72 * H), d.pressure.p.slice(-d.pressure.t.filter((t) => t >= r0 - 72 * H).length), r0)}
      <p class="p-summary">${esc(P.summary)}</p>
      <p class="p-behaviour"><b>Comportamiento:</b> ${esc(P.behaviour)}</p>
      <p class="p-how-title"><b>Cómo pescarlas:</b></p>
      <ul class="p-how">${P.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>`;
  } else {
    pressureHtml = verdict('Presión', '–', null);
  }

  const marHtml = `
      ${verdict('Agua', sstAvg != null ? `${fmtNum(sstAvg, 1)} °C` : '–', T)}
      ${verdict('Ola máx.', wMax != null ? `${fmtNum(wMax, 1)} m` : '–', W, wExtra)}`;
  const presionHtml = pressureHtml;
  const adviceHtml = part === 'consejos' ? lubinaAdviceHtml(q, d) : '';
  const title = part === 'consejos' ? 'Lubina: dónde, cuándo y cómo' : part === 'mar' ? 'Lubina: agua y ola' : part === 'presion' ? 'Presión' : 'Lubina';
  return `
  <section class="block">
    <h2>${title} <span class="src">Orientativo</span></h2>
    <div class="block-inner lubina">
      ${adviceHtml}
      ${part === 'mar' || part === 'all' ? marHtml : ''}
      ${part === 'presion' || part === 'all' ? presionHtml : ''}
    </div>
  </section>`;
}

/* ----- Bloque Mar de fondo -----
   Separa el oleaje en mar de fondo (swell: olas largas generadas lejos) y
   mar de viento (olas cortas generadas por el viento local), y estima si
   habrá mar de fondo, cuánta, cómo entra en la costa y qué implica.
   Datos: Open-Meteo Marine (swell_wave_* y wind_wave_*). */
const SWELL = {
  minHeight: 0.3,   // m: por debajo, el mar de fondo es inapreciable
  minPeriod: 8,     // s: por debajo, son olas de viento, no mar de fondo
  classes: [        // por altura del mar de fondo (m)
    { max: 0.8, name: 'Débil', level: 1 },
    { max: 1.5, name: 'Moderada', level: 2 },
    { max: 2.5, name: 'Fuerte', level: 3 },
    { max: 4.0, name: 'Muy fuerte', level: 4 },
    { max: Infinity, name: 'Temporal', level: 5 },
  ],
};

const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
function circMean(degs) {
  const v = degs.filter((x) => x != null);
  if (!v.length) return null;
  const s = v.reduce((a, d) => a + Math.sin(toRad(d)), 0), c = v.reduce((a, d) => a + Math.cos(toRad(d)), 0);
  return (toDeg(Math.atan2(s, c)) + 360) % 360;
}
/** Potencia del oleaje en aguas profundas (kW por metro de frente de ola) */
const wavePower = (h, t) => 0.49 * h * h * t;
/** Altura aproximada de rompiente en playa expuesta (fórmula de Komar y Gaillard) */
const breakerHeight = (h, t) => 0.39 * Math.pow(9.81, 0.2) * Math.pow(t * h * h, 0.4);

/** Orientación aproximada de la costa gallega según la zona */
function coastFacing(lat, lon) {
  if (lat > 42.85 && lon < -8.6) return { deg: 300, name: 'Costa da Morte y golfo Ártabro occidental, abierta al noroeste' };
  if (lat > 43.25) return { deg: 0, name: 'costa norte, abierta al norte' };
  return { deg: 270, name: 'costa oeste y Rías Baixas, abierta al oeste' };
}

/** Cálculo del mar de fondo (sin HTML). Lo usan el bloque del informe y la exportación JSON. */
function analyzeSwell(q, d) {
  const mh = d.marine?.hourly;
  if (!mh || !mh.swell_wave_height) return { error: mh ? 'old' : 'nodata' };
  const dayStart = naiveMs(`${q.date}T00:00`);
  const r0 = dayStart + q.from * H, r1 = dayStart + q.to * H;
  const rows = mh.time.map((t, i) => ({
    t: naiveMs(t), hh: t.slice(11, 13),
    hs: mh.swell_wave_height[i], ts: mh.swell_wave_period?.[i], ds: mh.swell_wave_direction?.[i],
    hw: mh.wind_wave_height?.[i], tw: mh.wind_wave_period?.[i], dw: mh.wind_wave_direction?.[i],
    h: mh.wave_height?.[i],
  })).filter((r) => naiveYMD(r.t) === q.date);
  const inR = rows.filter((r) => r.t >= r0 && r.t <= r1 && r.hs != null);
  if (!inR.length) return { error: 'norange' };

  // --- Estadísticos en tu horario ---
  const peak = inR.reduce((a, b) => (b.hs > a.hs ? b : a));
  const hs = peak.hs, ts = peak.ts ?? 0;
  const ds = circMean(inR.map((r) => r.ds));
  const hwMax = Math.max(0, ...inR.map((r) => r.hw ?? 0));
  const twAvg = inR.filter((r) => r.tw != null).reduce((a, r, _, arr) => a + r.tw / arr.length, 0);
  const dw = circMean(inR.map((r) => r.dw));
  const share = hs * hs / (hs * hs + hwMax * hwMax || 1);   // fracción de energía del mar de fondo
  const first = inR[0], last = inR[inR.length - 1];
  const trendD = last.hs - first.hs;
  const dayPeak = rows.filter((r) => r.hs != null).reduce((a, b) => (b.hs > a.hs ? b : a), rows[0]);

  // --- ¿Hay mar de fondo? ¿Cuánta? ---
  const present = hs >= SWELL.minHeight && ts >= SWELL.minPeriod;
  let cls = SWELL.classes.find((c) => hs < c.max);
  let level = cls.level, periodNote = '';
  if (present && ts >= 14) { level = Math.min(5, level + 1); periodNote = 'El periodo largo (14 s o más) la hace más potente de lo que indica su altura: sube un escalón.'; }
  else if (present && ts < 10) { level = Math.max(1, level - 1); periodNote = 'El periodo corto (menos de 10 s) le resta fuerza: baja un escalón.'; }
  const finalCls = SWELL.classes.find((c) => c.level === level);
  const power = wavePower(hs, ts);
  const hb = breakerHeight(hs, ts);
  const hmax = 1.8 * (peak.h ?? hs);

  let verdict, vClass;
  if (!present) { verdict = 'No habrá mar de fondo significativa'; vClass = 'v-good'; }
  else if (level === 1) { verdict = 'Habrá mar de fondo, pero poca (débil)'; vClass = 'v-good'; }
  else if (level === 2) { verdict = 'Habrá mar de fondo moderada'; vClass = 'v-good'; }
  else if (level === 3) { verdict = 'Habrá bastante mar de fondo: fuerte'; vClass = 'v-fair'; }
  else { verdict = `Habrá mucha mar de fondo: ${finalCls.name.toLowerCase()}`; vClass = 'v-bad'; }

  const powerTxt = power < 5 ? 'poca energía' : power < 20 ? 'energía moderada' : power < 50 ? 'mucha energía' : 'energía muy alta';
  const periodTxt = ts < 10 ? 'corto' : ts < 13 ? 'medio' : ts < 16 ? 'largo' : 'muy largo';

  // --- Cómo entra en la costa ---
  const coast = coastFacing(q.lat, q.lon);
  let exposure = '';
  if (ds != null) {
    const a = angDiff(ds, coast.deg);
    exposure = a < 35 ? 'entra <b>de frente</b>: las playas y puntas expuestas la reciben de lleno'
      : a < 70 ? 'entra <b>oblicua</b>: llega con algo menos de fuerza y genera corriente a lo largo de la playa'
      : a < 100 ? 'entra <b>casi paralela</b> a la costa: pierde mucha fuerza al llegar, salvo en cabos y puntas'
      : 'viene de tierra adentro respecto a esta costa: <b>apenas entrará</b>';
  }
  const insideRia = d.marine?.cellDistKm > 2 || d.marine?.shiftedKm > 0;

  // --- Evolución ---
  const trendTxt = trendD >= 0.3 ? `<b>creciendo</b> durante tu horario (de ${fmtNum(first.hs, 1)} a ${fmtNum(last.hs, 1)} m)`
    : trendD <= -0.3 ? `<b>bajando</b> durante tu horario (de ${fmtNum(first.hs, 1)} a ${fmtNum(last.hs, 1)} m)`
    : `<b>estable</b> durante tu horario (alrededor de ${fmtNum(hs, 1)} m)`;

  // --- Mezcla con el mar de viento ---
  let mixTxt = share > 0.65 ? 'Domina el <b>mar de fondo</b>: ola ordenada, en series, con calma entre ellas.'
    : share < 0.35 ? 'Domina el <b>mar de viento</b>: ola corta y desordenada, generada por el viento local.'
    : 'Hay <b>mar mixta</b>: mar de fondo y mar de viento con peso parecido.';
  if (hwMax >= 0.5 && ds != null && dw != null && angDiff(ds, dw) > 45) {
    mixTxt += ` Además, el mar de viento (de ${compass(dw)}) cruza al de fondo (de ${compass(ds)}): <b>mar cruzada</b>, más incómoda e imprevisible en rocas.`;
  }

  // --- Consecuencias para la pesca y la seguridad ---
  const tips = [];
  if (!present) {
    tips.push('Mar sin fondo: agua clara y tranquila. Los peces suelen estar más desconfiados: afina los bajos, pesca con poca luz o busca corrientes de marea y zonas con algo de movimiento. Buen día para técnicas finas (boya, eging, spinning ligero) y para pescar en roca con seguridad.');
  } else {
    if (level <= 2 && ts >= 8 && ts <= 12) tips.push('Mar de fondo moderado: agua movida, blanca y oxigenada en playas y puntas expuestas, que remueve alimento. Suele activar a los peces de rompiente y de roca; en surfcasting, usa plomo que agarre.');
    if (ts > 12) tips.push(`Periodo ${periodTxt}: las series llegan espaciadas y rompen con más fuerza y más lejos de la orilla. En playa abierta el plomo garrea y la boya no se controla: mejor playas medianas o resguardadas.`);
    if (level >= 3) tips.push('Con este mar de fondo, las playas grandes y abiertas tendrán resaca, corrientes fuertes y mucha ova o algas sueltas: busca playas pequeñas, ensenadas, puertos o el interior de las rías.');
    if (hs >= 1.5 && ts >= 12) tips.push(`<b>Peligro en rocas y espigones:</b> cada cierto tiempo entran series de olas mucho mayores que la media (la ola máxima probable ronda los ${fmtNum(hmax, 1)} m). No pesques en roca baja ni de espaldas al mar.`);
    if (trendD >= 0.3) tips.push('Al ir creciendo, la última parte de tu salida será la más exigente: ten prevista una retirada segura.');
  }
  if (insideRia) tips.push('Tu punto está dentro de una ría o junto a la costa: allí el mar de fondo llega muy atenuado respecto a estos valores de mar abierto.');

  return {
    rows, r0, r1, inR, peak, hs, ts, ds, hwMax, twAvg, dw, share, first, last, trendD, dayPeak,
    present, level, finalCls, periodNote, power, hb, hmax, verdict, vClass, powerTxt, periodTxt,
    coast, exposure, insideRia, trendTxt, mixTxt, tips,
  };

}

function blockSwell(q, d) {
  const head = '<h2>Mar de fondo <span class="src">Open-Meteo Marine · análisis propio</span></h2>';
  const S = analyzeSwell(q, d);
  if (S.error) {
    const msg = S.error === 'old' ? 'Esta consulta es de una versión anterior: vuelve a consultar para ver el análisis de mar de fondo.'
      : S.error === 'norange' ? 'El modelo no da mar de fondo para tu horario.'
      : 'Sin datos de oleaje para este punto.';
    return `<section class="block">${head}<div class="block-inner"><p class="note warn">${msg}</p></div></section>`;
  }
  const { hs, ts, ds, hwMax, twAvg, peak, dayPeak, verdict, vClass, periodNote, power, powerTxt, hb, periodTxt,
    coast, exposure, trendTxt, mixTxt, tips } = S;
  // --- Gráfica del día: oleaje total y mar de fondo, con tu horario sombreado ---
  const chart = swellChart(S.rows, S.r0, S.r1);

  return `
  <section class="block">
    ${head}
    <div class="block-inner swell">
      <div class="verdict ${vClass}">
        <div class="v-head"><span class="v-label">Mar de fondo</span><span class="v-val">${fmtNum(hs, 1)} m · ${fmtNum(ts)} s</span></div>
        <p class="v-text">${verdict}</p>
        <p class="v-extra">Máximo en tu horario a las ${peak.hh}:00, de ${compass(ds)}${periodNote ? `. ${periodNote}` : ''}</p>
      </div>

      <dl class="swell-grid">
        <div><dt>Altura de fondo</dt><dd>${fmtNum(hs, 1)} m</dd></div>
        <div><dt>Periodo</dt><dd>${fmtNum(ts)} s <small>(${periodTxt})</small></dd></div>
        <div><dt>Viene del</dt><dd>${arrow(ds)} ${compass(ds)}</dd></div>
        <div><dt>Energía</dt><dd>${fmtNum(power)} kW/m <small>(${powerTxt})</small></dd></div>
        <div><dt>Rompiente aprox.</dt><dd>${fmtNum(hb, 1)} m <small>(playa expuesta)</small></dd></div>
        <div><dt>Mar de viento</dt><dd>${fmtNum(hwMax, 1)} m · ${fmtNum(twAvg)} s</dd></div>
      </dl>

      ${chart}

      <h3 class="swell-h">Cómo será</h3>
      <ul class="swell-list">
        <li>Evolución: ${trendTxt}. El pico del día es a las <b>${dayPeak.hh}:00</b> con ${fmtNum(dayPeak.hs, 1)} m.</li>
        <li>${mixTxt}</li>
        ${exposure ? `<li>En esta zona (${coast.name}, orientación aproximada) el mar de fondo del ${compass(ds)} ${exposure}.</li>` : ''}
      </ul>

      <h3 class="swell-h">Qué significa para ti</h3>
      <ul class="swell-list">${tips.map((t) => `<li>${t}</li>`).join('')}</ul>

      <p class="note">Escala usada: menos de 0,3 m inapreciable · hasta 0,8 m débil · 0,8–1,5 m moderada · 1,5–2,5 m fuerte · 2,5–4 m muy fuerte · más de 4 m temporal; el periodo sube o baja un escalón. Valores de mar abierto del modelo (celda de varios km); la rompiente es una estimación para playas expuestas.</p>
    </div>
  </section>`;
}

function swellChart(rows, r0, r1) {
  const pts = rows.filter((r) => r.hs != null || r.h != null);
  if (pts.length < 2) return '';
  const W = 320, Hh = 110, padL = 26, padB = 16, padT = 6;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const top = Math.max(1, ...pts.map((r) => Math.max(r.h ?? 0, r.hs ?? 0))) * 1.15;
  const X = (t) => padL + ((t - t0) / (t1 - t0)) * (W - padL - 4);
  const Y = (v) => padT + (1 - v / top) * (Hh - padT - padB);
  const line = (key) => pts.filter((r) => r[key] != null).map((r, i) => `${i ? 'L' : 'M'}${X(r.t).toFixed(1)},${Y(r[key]).toFixed(1)}`).join('');
  const area = `${line('hs')}L${X(t1).toFixed(1)},${Y(0)}L${X(t0).toFixed(1)},${Y(0)}Z`;
  const ticks = [0, 6, 12, 18].map((hh) => {
    const t = t0 + hh * H;
    return `<text x="${X(t)}" y="${Hh - 3}" class="sw-tick" text-anchor="middle">${String(hh).padStart(2, '0')}h</text>`;
  }).join('');
  const yt = [0, top / 2, top].map((v) => `<text x="${padL - 4}" y="${Y(v) + 3}" class="sw-tick" text-anchor="end">${fmtNum(v, 1)}</text>`).join('');
  return `<figure class="swell-chart">
    <svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Evolución del mar de fondo y del oleaje total durante el día">
      <rect x="${X(Math.max(r0, t0))}" y="${padT}" width="${Math.max(0, X(Math.min(r1, t1)) - X(Math.max(r0, t0)))}" height="${Hh - padT - padB}" class="sw-range"/>
      <path d="${area}" class="sw-area"/>
      <path d="${line('h')}" class="sw-total"/>
      ${ticks}${yt}
    </svg>
    <figcaption><span><i class="k k-area"></i>Mar de fondo (m)</span><span><i class="k k-total"></i>Oleaje total</span><span><i class="k k-range"></i>Tu horario</span></figcaption>
  </figure>`;
}

/* ----- Pestaña «Tendencias»: los próximos 7 días, desde ahora ----- */
const TR_DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const trDay = (ms) => { const d = new Date(ms); return `${TR_DOW[d.getUTCDay()]} ${d.getUTCDate()}`; };
const trDayHM = (ms) => `${trDay(ms)} a las ${naiveHM(ms)}`;

/** Serie [[t, v]] de un bloque horario de Open-Meteo, recortada a [t0, t1] */
function trSeries(h, key, t0, t1) {
  if (!h?.time || !h[key]) return [];
  return h.time.map((t, i) => [naiveMs(t), h[key][i]]).filter(([t, v]) => v != null && t >= t0 && t <= t1);
}
const trMax = (pts) => pts.reduce((a, b) => (b[1] > a[1] ? b : a), pts[0]);
const trMin = (pts) => pts.reduce((a, b) => (b[1] < a[1] ? b : a), pts[0]);
const trAt = (pts, t) => { let best = null; for (const p of pts) if (Math.abs(p[0] - t) <= H && (!best || Math.abs(p[0] - t) < Math.abs(best[0] - t))) best = p; return best ? best[1] : null; };

/**
 * Gráfica de varios días (SVG).
 * o = { t0, t1, now, lines:[{pts, cls, area}], lo, hi, zero, minSpan, dec, ref, arrows:[{t, deg}], dots:[{t, v, cls}], aria }
 */
function trendChart(o) {
  const all = o.lines.flatMap((l) => l.pts.map((p) => p[1]));
  if (all.length < 2) return '<p class="note">Sin datos para esta gráfica.</p>';
  const W = 340, Hh = 150, padL = 36, padR = 6, padT = o.arrows ? 20 : 8, padB = 18;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (o.minSpan && hi - lo < o.minSpan) { const m = (hi + lo) / 2; lo = m - o.minSpan / 2; hi = m + o.minSpan / 2; }
  const span = hi - lo || 1;
  hi += span * 0.08; lo = o.zero ? 0 : lo - span * 0.06;
  const X = (t) => padL + ((t - o.t0) / (o.t1 - o.t0)) * (W - padL - padR);
  const Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (Hh - padT - padB);
  let grid = '';
  for (let t = naiveMs(`${naiveYMD(o.t0)}T00:00`); t <= o.t1; t += 24 * H) {
    if (t > o.t0) grid += `<line x1="${X(t).toFixed(1)}" x2="${X(t).toFixed(1)}" y1="${padT}" y2="${Hh - padB}" class="tr-day"/>`;
    const a = Math.max(t, o.t0), b = Math.min(t + 24 * H, o.t1);
    if (b - a >= 12 * H) grid += `<text x="${X((a + b) / 2).toFixed(1)}" y="${Hh - 5}" class="tr-tick" text-anchor="middle">${trDay(t)}</text>`;
  }
  const yt = [lo, (lo + hi) / 2, hi].map((v) => `<text x="${padL - 4}" y="${(Y(v) + 3).toFixed(1)}" class="tr-tick" text-anchor="end">${fmtNum(v, o.dec ?? 0)}</text>`).join('');
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const lines = o.lines.filter((l) => l.pts.length > 1).map((l) => (l.area
    ? `<path d="${path(l.pts)}L${X(l.pts[l.pts.length - 1][0]).toFixed(1)},${Y(lo).toFixed(1)}L${X(l.pts[0][0]).toFixed(1)},${Y(lo).toFixed(1)}Z" class="${l.cls}-area"/>`
    : '') + `<path d="${path(l.pts)}" class="${l.cls}"/>`).join('');
  const ref = o.ref != null && o.ref > lo && o.ref < hi ? `<line x1="${padL}" x2="${W - padR}" y1="${Y(o.ref).toFixed(1)}" y2="${Y(o.ref).toFixed(1)}" class="tr-ref"/>` : '';
  const arrows = (o.arrows || []).filter((a) => a.deg != null && a.t >= o.t0 && a.t <= o.t1)
    .map((a) => `<g transform="translate(${X(a.t).toFixed(1)},10) rotate(${Math.round(a.deg + 180)})"><path d="M0,-6 L4,5 L0,2.5 L-4,5Z" class="tr-arrow"/></g>`).join('');
  const dots = (o.dots || []).map((d) => `<circle cx="${X(d.t).toFixed(1)}" cy="${Y(d.v).toFixed(1)}" r="2.6" class="${d.cls}"/>`).join('');
  const now = o.now != null ? `<line x1="${X(o.now).toFixed(1)}" x2="${X(o.now).toFixed(1)}" y1="${padT}" y2="${Hh - padB}" class="tr-now"/>` : '';
  return `<svg class="tr-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(o.aria)}">${grid}${ref}${lines}${dots}${now}${arrows}${yt}</svg>`;
}

/** Curva de marea aproximada entre pleamares y bajamares (coseno), cada 20 min */
function trTideCurve(ex, t0, t1) {
  const pts = [];
  for (let i = 0; i < ex.length - 1; i++) {
    const a = ex[i], b = ex[i + 1];
    for (let t = a.t; t < b.t; t += 20 * 60000) {
      if (t < t0 || t > t1) continue;
      const f = (1 - Math.cos(Math.PI * (t - a.t) / (b.t - a.t))) / 2;
      pts.push([t, a.h + (b.h - a.h) * f]);
    }
  }
  return pts;
}

/** Datos de la semana ya preparados para gráficas y resúmenes */
function trendData(d) {
  const T = d.trend;
  if (!T) return null;
  const now = Math.floor(toNaive(new Date()) / H) * H;
  const t0 = Math.max(now, naiveMs(`${T.start}T00:00`));
  const t1 = Math.min(t0 + 7 * 24 * H, naiveMs(`${T.end}T23:00`));
  const f = T.forecast, m = T.marine;
  const ex = (T.tides?.extremes || []).filter((e) => e.t >= t0 - 12 * H && e.t <= t1 + 12 * H);
  return {
    t0, t1, now, tides: T.tides,
    p: trSeries(f, 'pressure_msl', t0, t1),
    w: trSeries(f, 'wind_speed_10m', t0, t1), g: trSeries(f, 'wind_gusts_10m', t0, t1), wd: trSeries(f, 'wind_direction_10m', t0, t1),
    h: trSeries(m, 'wave_height', t0, t1), hp: trSeries(m, 'wave_period', t0, t1), hd: trSeries(m, 'wave_direction', t0, t1),
    s: trSeries(m, 'swell_wave_height', t0, t1), sp: trSeries(m, 'swell_wave_period', t0, t1), sd: trSeries(m, 'swell_wave_direction', t0, t1),
    ex, exIn: ex.filter((e) => e.t >= t0 && e.t <= t1),
  };
}

/** Días (YYYY-MM-DD) que cubre la semana */
function trDays(D) {
  const out = [];
  for (let t = naiveMs(`${naiveYMD(D.t0)}T00:00`); t <= D.t1; t += 24 * H) out.push(naiveYMD(t));
  return out;
}
const trOfDay = (pts, ymd) => pts.filter((p) => naiveYMD(p[0]) === ymd);
const trLevel = (v, a, b) => (v == null ? '' : v < a ? 'tr-ok' : v < b ? 'tr-mid' : 'tr-bad');

function blockTrends(q, d) {
  const D = trendData(d);
  if (!D || (!D.p.length && !D.h.length && !D.ex.length)) {
    return `<section class="block"><h2>Tendencias</h2><div class="block-inner"><p class="note warn">${d.trend ? 'No se pudieron descargar las tendencias de la semana.' : 'Esta consulta no tiene tendencias: son de las consultas hechas desde la versión 21 y con conexión.'}</p></div></section>`;
  }
  const days = trDays(D);
  const cap = (t) => t.replace(/^./, (x) => x.toUpperCase());
  const range = `${trDay(D.t0)}, ${naiveHM(D.t0)} → ${trDay(D.t1)}, ${naiveHM(D.t1)}`;
  const every = (pts, hours) => pts.filter((p) => new Date(p[0]).getUTCHours() % hours === 0);
  const blocks = [];

  /* --- Resumen de la semana: tabla por días --- */
  const rows = days.map((ymd) => {
    const p = trOfDay(D.p, ymd), w = trOfDay(D.w, ymd), g = trOfDay(D.g, ymd), wd = trOfDay(D.wd, ymd);
    const h = trOfDay(D.h, ymd), sw = trOfDay(D.s, ymd), sp = trOfDay(D.sp, ymd);
    const coefs = D.exIn.filter((e) => naiveYMD(e.t) === ymd && e.coef != null).map((e) => e.coef);
    const dp = p.length > 1 ? p[p.length - 1][1] - p[0][1] : null;
    const arrow = dp == null ? '' : dp >= 3 ? '↑' : dp <= -3 ? '↓' : '→';
    const pm = p.length ? p.reduce((a, b) => a + b[1], 0) / p.length : null;
    const wmax = w.length ? trMax(w)[1] : null, gmax = g.length ? trMax(g)[1] : null;
    const hmax = h.length ? trMax(h)[1] : null;
    const sMax = sw.length ? trMax(sw) : null, sPer = sMax ? trAt(sp, sMax[0]) : null;
    return { ymd, n: Math.max(p.length, w.length, h.length), pm, dp, arrow, wmax, gmax, wdir: wd.length ? compass(circMean(wd.map((x) => x[1]))) : '–', hmax, sMax: sMax?.[1] ?? null, sPer, coef: coefs.length ? Math.max(...coefs) : null };
  }).filter((r) => r.n >= 3);
  const calm = rows.filter((r) => r.hmax != null && r.wmax != null).sort((a, b) => (a.hmax / 1.5 + a.wmax / 25) - (b.hmax / 1.5 + b.wmax / 25));
  const best = calm[0], worst = calm[calm.length - 1];
  const dayName = (ymd) => trDay(naiveMs(`${ymd}T12:00`));
  const table = `<div class="tr-wrap"><table class="tr-table">
    <thead><tr><th>Día</th><th>Presión</th><th>Viento<small>máx · racha</small></th><th>Ola máx.</th><th>Mar de fondo</th></tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <th>${dayName(r.ymd)}</th>
      <td class="${r.pm == null ? '' : r.pm < 1005 ? 'tr-bad' : r.pm < 1013 ? 'tr-mid' : 'tr-ok'}">${r.pm == null ? '–' : `${fmtNum(r.pm, 0)} <b>${r.arrow}</b>`}</td>
      <td class="${trLevel(r.wmax, 20, 35)}">${r.wmax == null ? '–' : `${fmtNum(r.wmax, 0)} · ${fmtNum(r.gmax, 0)} <small>${r.wdir}</small>`}</td>
      <td class="${trLevel(r.hmax, 1.5, 2.5)}">${r.hmax == null ? '–' : `${fmtNum(r.hmax, 1)} m`}</td>
      <td class="${trLevel(r.sMax == null ? null : r.sMax + ((r.sPer ?? 0) >= 14 ? 0.8 : 0), 1.5, 2.5)}">${r.sMax == null ? '–' : `${fmtNum(r.sMax, 1)} m <small>${r.sPer == null ? '' : `${fmtNum(r.sPer, 0)} s`}</small>`}</td>
      </tr>`).join('')}</tbody></table></div>`;
  const hl = [];
  if (best && worst && best !== worst) {
    hl.push(`<b>Día más tranquilo:</b> ${cap(dayName(best.ymd))} (ola máx. ${fmtNum(best.hmax, 1)} m, viento máx. ${fmtNum(best.wmax, 0)} km/h).`);
    hl.push(`<b>Día más duro:</b> ${cap(dayName(worst.ymd))} (ola máx. ${fmtNum(worst.hmax, 1)} m, viento máx. ${fmtNum(worst.wmax, 0)} km/h, rachas de ${fmtNum(worst.gmax, 0)}).`);
  }
  if (D.p.length > 24) {
    const p0 = D.p[0][1], pl = D.p[D.p.length - 1][1], dd = pl - p0;
    hl.push(`<b>Presión:</b> ${fmtNum(p0, 0)} hPa ahora y ${fmtNum(pl, 0)} hPa al final de la semana (${dd >= 3 ? 'sube' : dd <= -3 ? 'baja' : 'estable'}${Math.abs(dd) >= 3 ? ` ${fmtNum(Math.abs(dd), 0)} hPa` : ''}).`);
  }
  blocks.push(`<section class="block"><h2>Resumen de la semana <span class="src">Open-Meteo</span></h2><div class="block-inner">
    <p class="adv-intro">Desde ahora hasta dentro de 7 días (${range}), en tu punto. No depende del día que hayas consultado.</p>
    ${hl.length ? `<ul class="adv-list">${hl.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
    ${table}
    <p class="note">Colores: verde tranquilo, amarillo moderado, rojo fuerte. Viento: menos de 20 / 35 km/h. Ola y mar de fondo: menos de 1,5 / 2,5 m (el mar de fondo de 14 s o más cuenta como más fuerte). Presión: media del día y ↑ ↓ si cambia 3 hPa o más.</p>
  </div></section>`);

  /* --- Barómetro --- */
  if (D.p.length > 1) {
    const mx = trMax(D.p), mn = trMin(D.p), p0 = D.p[0][1];
    const p24 = trAt(D.p, D.p[0][0] + 24 * H);
    let fall = null, rise = null;
    D.p.forEach(([t, v]) => { const v2 = trAt(D.p, t + 24 * H); if (v2 == null) return; const dv = v2 - v;
      if (!fall || dv < fall.dv) fall = { t, dv }; if (!rise || dv > rise.dv) rise = { t, dv }; });
    const tx = [`Ahora: <b>${fmtNum(p0, 0)} hPa</b>${p24 != null ? `; en 24 h, ${fmtNum(p24, 0)} hPa (${p24 - p0 >= 1 ? 'sube' : p24 - p0 <= -1 ? 'baja' : 'estable'})` : ''}.`,
      `Mínimo de la semana: <b>${fmtNum(mn[1], 0)} hPa</b> el ${trDayHM(mn[0])}. Máximo: <b>${fmtNum(mx[1], 0)} hPa</b> el ${trDayHM(mx[0])}.`];
    if (fall && fall.dv <= -6) tx.push(`<b>Bajada rápida</b> de ${fmtNum(-fall.dv, 0)} hPa en 24 h desde el ${trDayHM(fall.t)}: suele anunciar un frente o un temporal.`);
    if (rise && rise.dv >= 6) tx.push(`<b>Subida rápida</b> de ${fmtNum(rise.dv, 0)} hPa en 24 h desde el ${trDayHM(rise.t)}: entra tiempo más estable, a menudo con viento al principio.`);
    blocks.push(`<section class="block"><h2>Barómetro <span class="src">Open-Meteo</span></h2><div class="block-inner">
      <ul class="adv-list">${tx.map((x) => `<li>${x}</li>`).join('')}</ul>
      <figure class="tr-fig">${trendChart({ t0: D.t0, t1: D.t1, now: D.now, lines: [{ pts: D.p, cls: 'tr-p' }], minSpan: 10, ref: 1013, aria: 'Presión de los próximos 7 días' })}
        <figcaption><span><i class="k tr-k-p"></i>Presión (hPa)</span><span><i class="k tr-k-ref"></i>1013 hPa</span></figcaption></figure>
    </div></section>`);
  }

  /* --- Mar de fondo --- */
  if (D.s.length > 1) {
    const mx = trMax(D.s), per = trAt(D.sp, mx[0]), dir = trAt(D.sd, mx[0]);
    const big = [...new Set(D.s.filter((x) => x[1] >= 2.5).map((x) => dayName(naiveYMD(x[0]))))];
    const longP = D.s.filter(([t, v]) => v >= 1.5 && (trAt(D.sp, t) ?? 0) >= 14);
    const tx = [`Máximo: <b>${fmtNum(mx[1], 1)} m</b>${per != null ? ` con ${fmtNum(per, 0)} s` : ''}${dir != null ? ` del ${compass(dir)}` : ''}, el ${trDayHM(mx[0])}.`,
      `Ahora: ${fmtNum(D.s[0][1], 1)} m${trAt(D.sp, D.s[0][0]) != null ? ` y ${fmtNum(trAt(D.sp, D.s[0][0]), 0)} s` : ''}.`];
    if (big.length) tx.push(`Mar de fondo fuerte (2,5 m o más): <b>${big.join(', ')}</b>.`);
    if (longP.length) tx.push(`<b>Periodo largo</b> (14 s o más con 1,5 m o más) desde el ${trDayHM(longP[0][0])}: series de olas más potentes de lo que parece; cuidado en pedreros y plataformas bajas.`);
    blocks.push(`<section class="block"><h2>Mar de fondo <span class="src">Open-Meteo Marine</span></h2><div class="block-inner">
      <ul class="adv-list">${tx.map((x) => `<li>${x}</li>`).join('')}</ul>
      <figure class="tr-fig">${trendChart({ t0: D.t0, t1: D.t1, now: D.now, zero: true, dec: 1, lines: [{ pts: D.s, cls: 'tr-s', area: true }], arrows: every(D.sd, 12).map(([t, v]) => ({ t, deg: v })), aria: 'Mar de fondo de los próximos 7 días' })}
        <figcaption><span><i class="k tr-k-s"></i>Altura del mar de fondo (m)</span><span>▲ hacia dónde va, cada 12 h</span></figcaption></figure>
    </div></section>`);
  }

  /* --- Viento --- */
  if (D.w.length > 1) {
    const mx = trMax(D.w), gx = D.g.length ? trMax(D.g) : null;
    const calmD = rows.filter((r) => r.wmax != null).sort((a, b) => a.wmax - b.wmax)[0];
    const tx = [`Ahora: <b>${fmtNum(D.w[0][1], 0)} km/h</b> del ${compass(D.wd[0]?.[1])}.`,
      `Más fuerte: <b>${fmtNum(mx[1], 0)} km/h</b> del ${compass(trAt(D.wd, mx[0]))} el ${trDayHM(mx[0])}${gx ? `; rachas de hasta <b>${fmtNum(gx[1], 0)} km/h</b> el ${trDayHM(gx[0])}` : ''}.`];
    if (calmD) tx.push(`Día con menos viento: <b>${cap(dayName(calmD.ymd))}</b> (máx. ${fmtNum(calmD.wmax, 0)} km/h).`);
    blocks.push(`<section class="block"><h2>Viento <span class="src">Open-Meteo</span></h2><div class="block-inner">
      <ul class="adv-list">${tx.map((x) => `<li>${x}</li>`).join('')}</ul>
      <figure class="tr-fig">${trendChart({ t0: D.t0, t1: D.t1, now: D.now, zero: true, lines: [{ pts: D.g, cls: 'tr-g' }, { pts: D.w, cls: 'tr-w' }], arrows: every(D.wd, 12).map(([t, v]) => ({ t, deg: v })), aria: 'Viento y rachas de los próximos 7 días' })}
        <figcaption><span><i class="k tr-k-w"></i>Viento medio (km/h)</span><span><i class="k tr-k-g"></i>Rachas</span><span>▲ hacia dónde sopla, cada 12 h</span></figcaption></figure>
    </div></section>`);
  }

  /* --- Oleaje --- */
  if (D.h.length > 1) {
    const mx = trMax(D.h), mn = trMin(D.h);
    const quiet = rows.filter((r) => r.hmax != null && r.hmax < 1).map((r) => dayName(r.ymd));
    const tx = [`Ahora: <b>${fmtNum(D.h[0][1], 1)} m</b>${trAt(D.hp, D.h[0][0]) != null ? ` con ${fmtNum(trAt(D.hp, D.h[0][0]), 0)} s` : ''}.`,
      `Máximo: <b>${fmtNum(mx[1], 1)} m</b> el ${trDayHM(mx[0])}. Mínimo: ${fmtNum(mn[1], 1)} m el ${trDayHM(mn[0])}.`,
      quiet.length ? `Días con mar tranquila (ola máx. menos de 1 m): <b>${quiet.join(', ')}</b>.` : 'Ningún día baja de 1 m de ola máxima.'];
    blocks.push(`<section class="block"><h2>Oleaje <span class="src">Open-Meteo Marine</span></h2><div class="block-inner">
      <ul class="adv-list">${tx.map((x) => `<li>${x}</li>`).join('')}</ul>
      <figure class="tr-fig">${trendChart({ t0: D.t0, t1: D.t1, now: D.now, zero: true, dec: 1, lines: [{ pts: D.h, cls: 'tr-h' }, { pts: D.s, cls: 'tr-s2' }], arrows: every(D.hd, 12).map(([t, v]) => ({ t, deg: v })), aria: 'Oleaje de los próximos 7 días' })}
        <figcaption><span><i class="k tr-k-h"></i>Ola total (m)</span><span><i class="k tr-k-s2"></i>Mar de fondo</span><span>▲ hacia dónde va, cada 12 h</span></figcaption></figure>
    </div></section>`);
  }

  /* --- Mareas --- */
  if (D.exIn.length) {
    const src = D.tides?.source || '';
    const curve = trTideCurve(D.ex, D.t0, D.t1);
    const byDay = days.map((ymd) => ({ ymd, e: D.exIn.filter((e) => naiveYMD(e.t) === ymd) })).filter((x) => x.e.length);
    const cell = (arr) => arr.map((e) => `<b>${naiveHM(e.t)}</b> <small>${fmtNum(e.h, 1)} m</small>`).join('<br>') || '–';
    const tbl = `<div class="tr-wrap"><table class="tr-table tr-tides">
      <thead><tr><th>Día</th><th>Pleamares</th><th>Bajamares</th><th>Coef.</th></tr></thead>
      <tbody>${byDay.map((x) => { const cs = x.e.filter((e) => e.coef != null).map((e) => e.coef); return `<tr><th>${dayName(x.ymd)}</th>
        <td>${cell(x.e.filter((e) => e.type === 'high'))}</td><td>${cell(x.e.filter((e) => e.type === 'low'))}</td>
        <td>${cs.length ? Math.max(...cs) : '–'}</td></tr>`; }).join('')}</tbody></table></div>`;
    const coefs = D.exIn.filter((e) => e.coef != null);
    const cMax = coefs.length ? coefs.reduce((a, b) => (b.coef > a.coef ? b : a)) : null;
    const cMin = coefs.length ? coefs.reduce((a, b) => (b.coef < a.coef ? b : a)) : null;
    const next = D.exIn[0];
    const tx = [`Próxima: <b>${next.type === 'high' ? 'pleamar' : 'bajamar'}</b> el ${trDayHM(next.t)} (${fmtNum(next.h, 1)} m).`];
    if (cMax && cMin) tx.push(`Coeficientes de ${cMin.coef} (${trDay(cMin.t)}) a ${cMax.coef} (${trDay(cMax.t)}): ${cMax.coef >= 90 ? 'mareas vivas, mucho movimiento de agua' : cMax.coef >= 70 ? 'mareas medias' : 'mareas muertas, poco movimiento de agua'} en los días más fuertes.`);
    blocks.push(`<section class="block"><h2>Pleamares y bajamares <span class="src">${esc(src)}</span></h2><div class="block-inner">
      <ul class="adv-list">${tx.map((x) => `<li>${x}</li>`).join('')}</ul>
      <figure class="tr-fig">${trendChart({ t0: D.t0, t1: D.t1, now: D.now, dec: 1, lines: [{ pts: curve, cls: 'tr-t', area: true }], dots: D.exIn.map((e) => ({ t: e.t, v: e.h, cls: e.type === 'high' ? 'tr-hi' : 'tr-lo' })), aria: 'Mareas de los próximos 7 días' })}
        <figcaption><span><i class="k tr-k-hi"></i>Pleamar</span><span><i class="k tr-k-lo"></i>Bajamar</span><span>Altura en m (${esc(D.tides?.datum || '')})</span></figcaption></figure>
      ${tbl}
      <p class="note">${src.startsWith('Open-Meteo') ? `Horas calculadas con el modelo de Open-Meteo en el puerto de ${esc(d.port?.name || 'referencia')}, corregidas ${D.tides.offsetMin >= 0 ? '+' : ''}${D.tides.offsetMin} min; pueden desviarse unos minutos de la tabla oficial.` : 'Horas de MeteoGalicia.'} Coeficientes ${coefs.some((e) => e.coefEstimated) ? 'estimados por la carrera de marea' : 'de la fuente'}.</p>
    </div></section>`);
  }
  return blocks.join('');
}

/* ----- Bloque Batimetría (EMODnet, gratuito y sin clave) ----- */
const EMODNET_WMS = 'https://ows.emodnet-bathymetry.eu/wms';

function blockBathy() {
  const legend = `${EMODNET_WMS}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image/png&layer=emodnet:mean_multicolour`;
  return `
  <section class="block">
    <h2>Batimetría <span class="src">EMODnet Bathymetry</span></h2>
    <div id="bathyMap" class="zone-frame bathy" role="img" aria-label="Mapa de profundidades de la zona"></div>
    <div class="block-inner">
      <p id="bathyDepth" class="depth">Profundidad en tu punto: consultando…</p>
      <button id="btnSondas" class="btn secondary btn-sondas" type="button">Mostrar profundidades en el mapa</button>
      <details class="bathy-legend">
        <summary>Escala de colores</summary>
        <img src="${legend}" alt="Escala de colores de profundidad de EMODnet" loading="lazy" onerror="this.closest('details').remove()">
      </details>
      <p class="note">Toca el mapa para ver la profundidad en cualquier sitio. El botón coloca 25 sondas en la zona que estés viendo, como en una carta náutica. La resolución de EMODnet es de unos 115 m: sirve para ver canales, bajos y caídas, pero no el detalle de la rompiente (30 cm – 1 m).</p>
    </div>
  </section>`;
}

async function depthAt(lat, lon) {
  const j = await fetchJSON(`https://rest.emodnet-bathymetry.eu/depth_sample?geom=POINT(${lon.toFixed(5)} ${lat.toFixed(5)})`);
  const v = j?.avg ?? j?.smoothed ?? null;
  return v == null || isNaN(v) ? null : Math.abs(Number(v));
}
const fmtDepth = (m) => (m == null ? 'sin dato (tierra o fuera de cobertura)' : `≈ ${fmtNum(m, m < 10 ? 1 : 0)} m`);

function initBathy(q, d) {
  const el = document.getElementById('bathyMap');
  if (!el) return;
  // Zoom 12: cada celda de EMODnet (~115 m) ocupa unos 4 px y no se ve pixelada
  const m = L.map(el, { zoomControl: true, maxZoom: 15 }).setView([q.lat, q.lon], 12);
  subMaps.push(m);

  // Base satélite: la tierra se reconoce bien y el mar queda coloreado por profundidad
  const sat = L.tileLayer(ESRI('World_Imagery'), { maxZoom: 19, attribution: 'Imágenes © Esri' }).addTo(m);
  const ocean = L.tileLayer(ESRI('Ocean/World_Ocean_Base'), { maxNativeZoom: 13, maxZoom: 17, attribution: 'Esri, GEBCO, NOAA' });

  // Colores de profundidad de alto contraste (si la capa no existe, se pasa a la paleta clásica)
  const colors = L.tileLayer.wms(EMODNET_WMS, {
    layers: 'emodnet:mean_multicolour', format: 'image/png', transparent: true, version: '1.3.0',
    opacity: 0.75, zIndex: 5, attribution: 'EMODnet Bathymetry',
  }).addTo(m);
  let colorErrors = 0;
  colors.on('tileerror', () => { if (++colorErrors === 3) colors.setParams({ layers: 'emodnet:mean_atlas_land' }); });

  const lines = L.tileLayer.wms(EMODNET_WMS, {
    layers: 'emodnet:contours', format: 'image/png', transparent: true, version: '1.3.0', zIndex: 6,
  }).addTo(m);

  const sondas = L.layerGroup().addTo(m);
  L.control.layers(
    { 'Satélite': sat, 'Océano (Esri)': ocean },
    { 'Colores de profundidad': colors, 'Isóbatas': lines, 'Sondas': sondas },
    { position: 'topright', collapsed: true },
  ).addTo(m);

  L.marker([q.lat, q.lon], { icon: pinIcon(), interactive: false, zIndexOffset: 1000 }).addTo(m);
  if (d.marine?.shiftedKm > 0 && d.marine.cell) L.marker([d.marine.cell.lat, d.marine.cell.lon], { icon: seaIcon(), interactive: false }).addTo(m);

  const out = document.getElementById('bathyDepth');
  depthAt(q.lat, q.lon)
    .then((v) => { out.textContent = `Profundidad en tu punto: ${fmtDepth(v)}`; })
    .catch(() => { out.textContent = 'Profundidad en tu punto: no disponible ahora (sin conexión o servicio caído).'; });

  m.on('click', async (e) => {
    const pop = L.popup().setLatLng(e.latlng).setContent('Consultando…').openOn(m);
    try { pop.setContent(`<b>Profundidad</b><br>${fmtDepth(await depthAt(e.latlng.lat, e.latlng.lng))}`); }
    catch { pop.setContent('No disponible ahora'); }
  });

  // Sondas: rejilla 5×5 sobre la vista actual, como los números de una carta náutica
  const btn = document.getElementById('btnSondas');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Consultando profundidades…';
    sondas.clearLayers();
    if (!m.hasLayer(sondas)) sondas.addTo(m);
    const b = m.getBounds().pad(-0.08), N = 5, pts = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        pts.push([
          b.getSouth() + ((i + 0.5) / N) * (b.getNorth() - b.getSouth()),
          b.getWest() + ((j + 0.5) / N) * (b.getEast() - b.getWest()),
        ]);
      }
    }
    // Máximo 5 peticiones a la vez para no saturar el servicio
    let k = 0, ok = 0;
    const worker = async () => {
      while (k < pts.length) {
        const [la, lo] = pts[k++];
        try {
          const v = await depthAt(la, lo);
          if (v == null) continue;
          ok++;
          L.marker([la, lo], {
            icon: L.divIcon({ className: 'sonda', html: `<span>${fmtNum(v, v < 10 ? 1 : 0)}</span>`, iconSize: [40, 18], iconAnchor: [20, 9] }),
            interactive: false,
          }).addTo(sondas);
        } catch { /* punto sin dato */ }
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    btn.disabled = false;
    btn.textContent = 'Actualizar profundidades';
    if (!ok) toast('No se pudieron obtener profundidades en esta zona.');
  });
}

/* ----- Bloque Isobaras de Galicia (calculadas con la malla de Open-Meteo) ----- */
function isoHourIndex(q, iso) {
  const hour = Math.round((q.from + q.to) / 2);
  const target = `${q.date}T${String(hour).padStart(2, '0')}:00`;
  const i = iso.times.indexOf(target);
  return { i: i >= 0 ? i : 0, hour };
}

function blockIsobars(q, d) {
  const iso = d.isobars;
  const head = '<h2>Isobaras de Galicia <span class="src">Open-Meteo · cálculo propio</span></h2>';
  if (!iso) return `<section class="block">${head}<div class="block-inner"><p class="note warn">No se pudo descargar la presión para dibujar las isobaras.</p></div></section>`;
  const { hour } = isoHourIndex(q, iso);
  const pHere = d.pressure ? LUBINA.pressure(d.pressure.t, d.pressure.p, naiveMs(`${q.date}T00:00`) + hour * H)?.p0 : null;
  return `
  <section class="block">
    ${head}
    <div id="isoMap" class="zone-frame iso" role="img" aria-label="Mapa de isobaras de Galicia"></div>
    <div class="block-inner">
      <p class="note">Presión a nivel del mar a las <b>${String(hour).padStart(2, '0')}:00</b> (mitad de tu horario)${pHere != null ? `; en tu punto, <b>${fmtNum(pHere)} hPa</b>` : ''}. Azul: por debajo de 1013 hPa; rojo: por encima. Líneas muy juntas = más viento.</p>
    </div>
  </section>`;
}

/** Interpola la malla (bilineal ×3) para que las líneas salgan más suaves */
function isoField(iso, h, UP = 3) {
  const v = (r, c) => iso.p[r * iso.nLon + c][h];
  const R = (iso.nLat - 1) * UP + 1, C = (iso.nLon - 1) * UP + 1, z = [];
  for (let i = 0; i < R; i++) {
    const fr = i / UP, r0 = Math.min(Math.floor(fr), iso.nLat - 2), tr = fr - r0, row = [];
    for (let j = 0; j < C; j++) {
      const fc = j / UP, c0 = Math.min(Math.floor(fc), iso.nLon - 2), tc = fc - c0;
      const a = v(r0, c0), b = v(r0, c0 + 1), c = v(r0 + 1, c0), e = v(r0 + 1, c0 + 1);
      row.push([a, b, c, e].some((x) => x == null) ? null
        : a * (1 - tr) * (1 - tc) + b * (1 - tr) * tc + c * tr * (1 - tc) + e * tr * tc);
    }
    z.push(row);
  }
  return { z, R, C, lat: (i) => iso.lat0 + (i * iso.step) / UP, lon: (j) => iso.lon0 + (j * iso.step) / UP };
}

/** Marching squares: segmentos de la isolínea `L` */
function contourSegments(f, L) {
  const segs = [];
  for (let i = 0; i < f.R - 1; i++) {
    for (let j = 0; j < f.C - 1; j++) {
      const cs = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      const vs = cs.map(([a, b]) => f.z[a][b]);
      if (vs.some((x) => x == null)) continue;
      const pts = [];
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4, v1 = vs[k], v2 = vs[k2];
        if ((v1 < L) !== (v2 < L)) {
          const t = (L - v1) / (v2 - v1), [a1, b1] = cs[k], [a2, b2] = cs[k2];
          pts.push([f.lat(a1 + (a2 - a1) * t), f.lon(b1 + (b2 - b1) * t)]);
        }
      }
      if (pts.length === 2) segs.push(pts);
      else if (pts.length === 4) segs.push([pts[0], pts[1]], [pts[2], pts[3]]);
    }
  }
  return segs;
}

function initIsobars(q, d) {
  const el = document.getElementById('isoMap');
  const iso = d.isobars;
  if (!el || !iso) return;
  const { i: h } = isoHourIndex(q, iso);
  const bounds = [[iso.lat0, iso.lon0], [iso.lat0 + (iso.nLat - 1) * iso.step, iso.lon0 + (iso.nLon - 1) * iso.step]];
  const m = L.map(el, { zoomControl: true, scrollWheelZoom: false }).fitBounds(bounds);
  subMaps.push(m);
  L.tileLayer(ESRI('Canvas/World_Light_Gray_Base'), { maxNativeZoom: 16, attribution: 'Esri' }).addTo(m);

  const vals = iso.p.map((s) => s[h]).filter((x) => x != null);
  if (!vals.length) return;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo;
  const step = span > 16 ? 2 : span > 4 ? 1 : 0.5;     // intervalo entre isobaras
  const f = isoField(iso, h);

  for (let L0 = Math.ceil(lo / step) * step; L0 <= hi; L0 += step) {
    const segs = contourSegments(f, L0);
    if (!segs.length) continue;
    const color = L0 < 1013 ? '#0057B8' : L0 > 1013 ? '#B3001B' : '#0A1620';
    const major = Math.abs(L0 % 4) < 1e-6;
    L.polyline(segs, { color, weight: major ? 2.5 : 1.5, opacity: 0.9, interactive: false }).addTo(m);
    // Etiqueta en el segmento central de la línea
    const s = segs.sort((a, b) => a[0][1] - b[0][1])[Math.floor(segs.length / 2)];
    L.marker([(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2], {
      icon: L.divIcon({ className: 'iso-label', html: `<span style="color:${color}">${fmtNum(L0, step < 1 ? 1 : 0)}</span>`, iconSize: [44, 18], iconAnchor: [22, 9] }),
      interactive: false,
    }).addTo(m);
  }
  L.marker([q.lat, q.lon], { icon: pinIcon(), interactive: false }).addTo(m);
}

/* ----- Bloque A: resumen del día ----- */
/** Resumen del día (sin HTML). Lo usan el bloque A y la exportación JSON. */
function daySummary(q, d) {
  const daily = d.forecast.daily;
  const prob = daily.precipitation_probability_max?.[0];
  let tmax, tmin, rain, sky, src;

  if (d.mg) {
    const temps = d.mg.temperature.map((x) => x.v).filter((v) => v != null);
    tmax = Math.max(...temps); tmin = Math.min(...temps);
    rain = (d.mg.precipitation_amount || []).reduce((s, x) => s + (Number(x.v) || 0), 0);
    // Estado del cielo más frecuente dentro del rango horario
    const t0 = naiveMs(`${q.date}T00:00`) + q.from * H, t1 = naiveMs(`${q.date}T00:00`) + q.to * H;
    const counts = {};
    (d.mg.sky_state || []).filter((x) => x.t >= t0 && x.t <= t1).forEach((x) => (counts[x.v] = (counts[x.v] || 0) + 1));
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    sky = MG_SKY[top] || [top ? top.replace(/_/g, ' ').toLowerCase() : 'Sin dato', '🌥️'];
    src = 'MeteoGalicia · prob. lluvia: Open-Meteo';
  } else {
    tmax = daily.temperature_2m_max?.[0]; tmin = daily.temperature_2m_min?.[0];
    rain = daily.precipitation_sum?.[0];
    sky = WMO[daily.weather_code?.[0]] || ['Sin dato', '🌥️'];
    src = 'Open-Meteo';
  }
  return { prob, tmax, tmin, rain, sky, src };
}

function blockA(q, d) {
  const { prob, tmax, tmin, rain, sky, src } = daySummary(q, d);
  const warn = d.warnings.length ? `<p class="note warn">${d.warnings.map(esc).join('<br>')}</p>` : '';
  return `
  <section class="block">
    <h2>Resumen del día <span class="src">${src}</span></h2>
    <div class="block-inner">
      <div class="today">
        <div class="wx-icon" aria-hidden="true">${sky[1]}</div>
        <div>
          <p class="wx-text">${esc(sky[0])}</p>
          <dl class="kv">
            <div><dt>Máx.</dt><dd class="max">${fmtNum(tmax)}°</dd></div>
            <div><dt>Mín.</dt><dd class="min">${fmtNum(tmin)}°</dd></div>
            <div><dt>Prob. lluvia</dt><dd>${fmtNum(prob)} %</dd></div>
            <div><dt>Lluvia total</dt><dd>${fmtNum(rain, 1)} mm</dd></div>
          </dl>
        </div>
      </div>
      ${warn}
    </div>
  </section>`;
}

/* ----- Bloque B: tabla horaria estilo Windguru ----- */
function blockB(q, d) {
  const h = d.forecast.hourly;
  const mh = d.marine?.hourly;
  const idx = [];
  h.time.forEach((t, i) => {
    const hr = +t.slice(11, 13);
    if (t.startsWith(q.date) && hr >= q.from && hr <= q.to) idx.push(i);
  });
  const mIndex = {};
  (mh?.time || []).forEach((t, i) => (mIndex[t] = i));
  const mv = (key, t) => (mh && mh[key] && mIndex[t] != null ? mh[key][mIndex[t]] : null);

  const row = (label, cells) => `<tr><th scope="row">${label}</th>${cells.join('')}</tr>`;
  const hours = idx.map((i) => `<th scope="col">${h.time[i].slice(11, 13)}h</th>`);

  const rows = [
    row('Viento km/h', idx.map((i) => { const v = h.wind_speed_10m[i]; return `<td class="big" style="${colorFor(WIND_SCALE, v)}" title="Fuerza ${beaufort(v)} Beaufort">${fmtNum(v)}</td>`; })),
    row('Rachas km/h', idx.map((i) => { const v = h.wind_gusts_10m[i]; return `<td style="${colorFor(WIND_SCALE, v)}">${fmtNum(v)}</td>`; })),
    row('Dir. viento', idx.map((i) => { const v = h.wind_direction_10m[i]; return `<td>${arrow(v)}<span class="dir-txt">${compass(v)}</span></td>`; })),
    row('Ola m', idx.map((i) => { const v = mv('wave_height', h.time[i]); return `<td class="big" style="${colorFor(WAVE_SCALE, v)}">${fmtNum(v, 1)}</td>`; })),
    row('Periodo s', idx.map((i) => `<td>${fmtNum(mv('wave_period', h.time[i]))}</td>`)),
    row('Dir. ola', idx.map((i) => { const v = mv('wave_direction', h.time[i]); return `<td>${arrow(v)}<span class="dir-txt">${compass(v)}</span></td>`; })),
    row('Fondo m', idx.map((i) => { const v = mv('swell_wave_height', h.time[i]); return `<td style="${colorFor(WAVE_SCALE, v)}">${fmtNum(v, 1)}</td>`; })),
    row('Periodo fondo s', idx.map((i) => { const v = mv('swell_wave_period', h.time[i]); return `<td style="${v >= 12 ? 'background:#E3D7FF;font-weight:800' : ''}">${fmtNum(v)}</td>`; })),
    row('Dir. fondo', idx.map((i) => { const v = mv('swell_wave_direction', h.time[i]); return `<td>${arrow(v)}<span class="dir-txt">${compass(v)}</span></td>`; })),
    row('Agua °C', idx.map((i) => {
      const v = mv('sea_surface_temperature', h.time[i]);
      const lv = typeof LUBINA !== 'undefined' ? LUBINA.temperature(v)?.level : null;
      const bg = lv === 'good' ? 'background:#CDEFD6' : lv === 'fair' ? 'background:#FFF2B3' : '';
      return `<td style="${bg}">${fmtNum(v, 1)}</td>`;
    })),
    row('Temp. aire °C', idx.map((i) => `<td>${fmtNum(h.temperature_2m[i])}</td>`)),
    row('Presión hPa', idx.map((i) => `<td>${fmtNum(h.pressure_msl[i])}</td>`)),
    row('Nubes %', idx.map((i) => `<td>${fmtNum(h.cloud_cover[i])}</td>`)),
    row('Lluvia mm', idx.map((i) => { const v = h.precipitation[i]; return `<td style="${v > 0 ? 'background:#CFE3FF;font-weight:800' : ''}">${v > 0 ? fmtNum(v, 1) : ''}</td>`; })),
  ];

  let note = '';
  if (!d.marine || !mh) note = '<p class="note warn">Sin datos de oleaje para este punto ni en 3 km a la redonda.</p>';
  else if (d.marine.shiftedKm > 0) note = `<p class="note warn">El punto marcado está en tierra o en un canal sin modelo de oleaje: el oleaje es del punto de mar más cercano, a ${fmtNum(d.marine.cellDistKm, 1)} km (marcador azul).</p>`;
  else if (d.marine.cellDistKm > 3) note = `<p class="note">El modelo de oleaje tiene una malla de varios km: la celda usada está a ${fmtNum(d.marine.cellDistKm, 1)} km. En el interior de las rías la ola real suele ser menor.</p>`;

  const legend = WIND_SCALE.map((s, i) => {
    const next = WIND_SCALE[i + 1];
    return `<span style="background:${s[1]};color:${s[2]}">${s[0]}${next ? '–' + (next[0] - 1) : '+'}</span>`;
  }).join('');

  return `
  <section class="block">
    <h2>Viento y oleaje hora a hora <span class="src">Open-Meteo</span></h2>
    <div class="block-inner">
      <div class="wg-scroll" tabindex="0" aria-label="Tabla horaria, desliza a los lados">
        <table class="wg">
          <thead><tr><th scope="row">Hora</th>${hours.join('')}</tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      </div>
      <div class="legend" aria-label="Escala de viento en km/h">${legend}</div>
      ${note}
    </div>
  </section>`;
}

/* ----- Bloque C: mareas ----- */
function blockC(q, d) {
  const t = d.tides;
  const offTxt = t?.offsetMin ? ` · corregidas ${t.offsetMin > 0 ? '+' : ''}${t.offsetMin} min` : '';
  const head = `<h2>Mareas <span class="src">${t ? esc(t.source) + offTxt : '–'}</span></h2>`;
  if (!t) return `<section class="block">${head}<div class="block-inner"><p class="note warn">No hay datos de marea disponibles.</p></div></section>`;

  const dayStart = naiveMs(`${q.date}T00:00`);
  const r0 = dayStart + q.from * H, r1 = dayStart + q.to * H;
  // Mostrar las que caen en el rango ± 4 h; si no hay, todas las del día
  let list = t.extremes.filter((e) => e.t >= r0 - 4 * H && e.t <= r1 + 4 * H);
  if (!list.length) list = t.extremes.filter((e) => naiveYMD(e.t) === q.date);

  // Tendencia al inicio del rango
  const prev = [...t.extremes].reverse().find((e) => e.t <= r0);
  const next = t.extremes.find((e) => e.t > r0);
  let trend = '';
  if (prev && next) {
    trend = prev.type === 'low'
      ? `▲ A las ${String(q.from).padStart(2, '0')}:00 la marea está subiendo (pleamar a las ${naiveHM(next.t)}).`
      : `▼ A las ${String(q.from).padStart(2, '0')}:00 la marea está bajando (bajamar a las ${naiveHM(next.t)}).`;
  }

  const anyEstimated = list.some((e) => e.coefEstimated);
  const rows = list.map((e) => {
    const inR = e.t >= r0 && e.t <= r1;
    const other = naiveYMD(e.t) !== q.date ? ` <small>(${naiveYMD(e.t) < q.date ? 'día anterior' : 'día siguiente'})</small>` : '';
    return `<tr class="${inR ? 'inrange' : ''}">
      <td class="${e.type}">${e.type === 'high' ? '▲ Pleamar' : '▼ Bajamar'}${inR ? '<span class="tag">en tu horario</span>' : ''}</td>
      <td class="t-time">${naiveHM(e.t)}${other}</td>
      <td>${fmtNum(e.h, 2)} m</td>
      <td>${e.coef != null ? e.coef + (e.coefEstimated ? '*' : '') : '–'}</td>
    </tr>`;
  }).join('');

  const portName = t.portName || d.port.name;
  const isOM = t.source.startsWith('Open');
  let srcNote = '';
  if (isOM) {
    srcNote = `<p class="note ${t.mgTried ? 'warn' : ''}">${t.mgTried
      ? `MeteoGalicia no dio las mareas: ${esc(t.mgError || 'motivo desconocido')}.`
      : 'Sin API Key de MeteoGalicia en este móvil: mareas de Open-Meteo.'}
      Horas de un modelo global${t.offsetMin ? `, corregidas ${t.offsetMin > 0 ? '+' : ''}${t.offsetMin} min (ajustable en Ajustes)` : ''}: contrástalas con una tabla oficial.</p>`;
  } else if (t.refPortName && t.refPortName !== t.portName) {
    srcNote = `<p class="note">Puerto de MeteoGalicia: ${esc(t.portName)} (puerto de referencia ${esc(t.refPortName)}).</p>`;
  }
  return `
  <section class="block">
    ${head}
    <div class="block-inner">
      <p class="port">${esc(portName)} <span class="src">a ${fmtNum(t.portDistKm ?? d.port.distKm, 1)} km de tu punto</span></p>
      ${trend ? `<p class="trend">${trend}</p>` : ''}
      <table class="tides">
        <thead><tr><th>Marea</th><th>Hora</th><th>Altura</th><th>Coef.</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="note">Alturas respecto al ${esc(t.datum)}.${anyEstimated ? ' *Coeficiente estimado a partir de la carrera de marea.' : ''}</p>
      ${srcNote}
    </div>
  </section>`;
}

/* ----- Bloque D: luna, sol y actividad ----- */
function blockD(q) {
  if (typeof SunCalc === 'undefined') return '';
  const a = computeAstro(q);
  const moonRise = a.moonT.alwaysUp ? 'Siempre arriba' : a.moonT.alwaysDown ? 'No sale' : fmtTime(a.moonT.rise);
  const moonSet = a.moonT.alwaysUp || a.moonT.alwaysDown ? '–' : fmtTime(a.moonT.set);
  const periods = a.periods.map((p) => `<li><b>${p.label}</b> ${fmtTime(p.start)} – ${fmtTime(p.end)}</li>`).join('');

  return `
  <section class="block">
    <h2>Luna, sol y actividad <span class="src">Cálculo local</span></h2>
    <div class="block-inner">
      <div class="moon">
        <div class="m-icon" aria-hidden="true">${a.phase.icon}</div>
        <div>
          <p class="m-name">${a.phase.name}</p>
          <p class="note" style="margin:2px 0 0">Iluminada al ${Math.round(a.ill.fraction * 100)} % · Actividad lunar ${a.activity.toLowerCase()}</p>
        </div>
      </div>
      <dl class="astro-grid">
        <div><dt>Amanecer</dt><dd>${fmtTime(a.sun.sunrise)}</dd></div>
        <div><dt>Atardecer</dt><dd>${fmtTime(a.sun.sunset)}</dd></div>
        <div><dt>Primera luz</dt><dd>${fmtTime(a.sun.dawn)}</dd></div>
        <div><dt>Última luz</dt><dd>${fmtTime(a.sun.dusk)}</dd></div>
        <div><dt>Sale la luna</dt><dd>${moonRise}</dd></div>
        <div><dt>Se pone la luna</dt><dd>${moonSet}</dd></div>
      </dl>
      <ul class="solunar" aria-label="Periodos solunares">${periods}</ul>
      <p class="note">Periodos solunares orientativos: mayores en el paso de la luna por el meridiano, menores en su salida y puesta.</p>
    </div>
  </section>`;
}

/* ---------------------------------------------------------------------- */
/* 11. CONSULTA + CACHÉ OFFLINE                                           */
/* ---------------------------------------------------------------------- */
function saveCache(query, data) {
  try { localStorage.setItem(LS.last, JSON.stringify({ query, data })); }
  catch (e) { console.warn('No se pudo guardar la caché', e); }
  $('#btnLast').hidden = false;
}
function loadCache() {
  try { return JSON.parse(localStorage.getItem(LS.last) || 'null'); } catch { return null; }
}

function showResults() {
  $('#results').hidden = false;
  $('#btnClose').focus();
}

async function consult() {
  if (!validateRange() || state.lat == null) return;
  state.returnTo = null;
  const q = { lat: state.lat, lon: state.lon, date: $('#selDate').value, from: +$('#selFrom').value, to: +$('#selTo').value };

  $('#resTitle').textContent = 'Consultando…';
  $('#resSub').textContent = '';
  $('#resBanner').hidden = true;
  $('#resBody').innerHTML = '<p class="loading">Descargando previsión, oleaje y mareas…</p>';
  if ($('#resTabs')) $('#resTabs').innerHTML = '';
  showResults();

  let data;
  try {
    data = await fetchAll(q);
    saveCache(q, data);
    if (typeof autoKeep === 'function') setTimeout(() => autoKeep(q, data), 1500);   // guardada sola en el historial del móvil
  } catch (err) {
    console.error(err);
    const c = loadCache();
    if (c) {
      safeRender(c.query, c.data, true);
      const b = $('#resBanner');
      b.className = 'banner warn';
      b.hidden = false;
      b.textContent = `No hay conexión con los servicios (${err.name === 'AbortError' ? 'tiempo agotado' : err.message}). Te mostramos la última consulta guardada, que puede ser de otro punto o día.`;
    } else {
      $('#resTitle').textContent = 'Sin datos';
      $('#resBody').innerHTML = `<p class="loading">No se pudo descargar la previsión: ${esc(err.message)}. Comprueba la cobertura y vuelve a consultar.</p>`;
    }
  }
  if (data) safeRender(q, data, false);
}

function showLast() {
  const c = loadCache();
  if (!c) return;
  state.returnTo = null;
  showResults();
  safeRender(c.query, c.data, true);
}

/** render() con red de seguridad: nunca deja la pantalla en "Descargando…" */
function safeRender(q, d, fromCache) {
  try { render(q, d, fromCache); }
  catch (e) {
    reportError('render', e);
    $('#resBody').innerHTML = `<p class="loading">No se han podido mostrar los datos (${esc(e.message || e)}).
      Cierra la app del todo y vuelve a abrirla; si sigue igual, envía una captura de esta pantalla.</p>`;
  }
}

/* ---------------------------------------------------------------------- */
/* 11b. EXPORTAR A PDF                                                    */
/* Usa la impresión del navegador ("Guardar como PDF"): 0 KB de librerías */
/* y conserva mapas, colores y enlaces. La hoja de estilo @media print    */
/* de styles.css deja solo el informe, en A4.                             */
/* ---------------------------------------------------------------------- */
const pad2 = (n) => String(n).padStart(2, '0');

function refreshMapsForPrint() {
  // Los mapas cambian de ancho al pasar a A4: se recolocan centrados
  [miniMap, ...subMaps].filter(Boolean).forEach((m) => {
    try {
      const c = m.getCenter(), z = m.getZoom();
      m.invalidateSize({ animate: false });
      m.setView(c, z, { animate: false });
    } catch { /* mapa ya cerrado */ }
  });
}

function exportPdf() {
  const r = state.lastRender;
  if (!r) return;
  const { q } = r;
  const prevTitle = document.title;
  // El título será el nombre propuesto para el fichero PDF
  document.title = typeof exportBaseName === 'function' ? exportBaseName(q) : `prevision ${q.date}`;
  const when = new Date().toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'short' });
  $('#printFoot').innerHTML =
    `Informe generado con Pesca Galicia el ${esc(when)}. Punto: ${q.lat.toFixed(5)}, ${q.lon.toFixed(5)} · ` +
    `<a href="https://www.google.com/maps/search/?api=1&query=${q.lat},${q.lon}">ver en Google Maps</a>.<br>` +
    'Fuentes: Open-Meteo, MeteoGalicia, EMODnet Bathymetry, Esri, SunCalc. Información orientativa: consulta siempre los avisos oficiales.';
  window.addEventListener('afterprint', () => { document.title = prevTitle; refreshMapsForPrint(); }, { once: true });
  refreshMapsForPrint();
  // El PDF lleva toda la información: también la explicación del calendario de actividad
  document.querySelectorAll('.act-how').forEach((el) => { el.open = true; });
  // Pequeña espera para que los mapas carguen las teselas del nuevo tamaño
  toast('Preparando el PDF… elige “Guardar como PDF”.', 2500);
  setTimeout(() => window.print(), 700);
}

/* ---------------------------------------------------------------------- */
/* 12. ARRANQUE                                                           */
/* ---------------------------------------------------------------------- */
/** addEventListener que no rompe el arranque si falta un elemento en index.html */
function on(sel, ev, fn) {
  const el = $(sel);
  if (el) el.addEventListener(ev, fn);
  else console.warn(`[Pesca Galicia] No existe ${sel} en index.html`);
}

/** Comprueba que todos los ficheros son de la misma versión */
function checkVersions() {
  const htmlV = document.querySelector('meta[name="app-version"]')?.content || '?';
  const lubV = typeof LUBINA !== 'undefined' ? (LUBINA.version || '?') : null;
  const syncV = typeof PG_SYNC !== 'undefined' ? (PG_SYNC.version || '?') : null;
  const actV = typeof ACTIVIDAD !== 'undefined' ? (ACTIVIDAD.version || '?') : null;
  const capV = typeof CAPTURAS !== 'undefined' ? (CAPTURAS.version || '?') : null;
  const invV = typeof INV !== 'undefined' ? (INV.version || '?') : null;
  const espV = typeof ESPECIES !== 'undefined' ? (ESPECIES.version || '?') : null;
  const problems = [];
  if (espV === null) problems.push('falta especies.js');
  else if (espV !== APP_VERSION) problems.push(`especies.js es de la versión ${espV}`);
  if (invV === null) problems.push('falta invitaciones.js');
  else if (invV !== APP_VERSION) problems.push(`invitaciones.js es de la versión ${invV}`);
  if (capV === null) problems.push('falta capturas.js');
  else if (capV !== APP_VERSION) problems.push(`capturas.js es de la versión ${capV}`);
  if (actV === null) problems.push('falta actividad.js');
  else if (actV !== APP_VERSION) problems.push(`actividad.js es de la versión ${actV}`);
  if (syncV === null) problems.push('falta sync.js');
  else if (syncV !== APP_VERSION) problems.push(`sync.js es de la versión ${syncV}`);
  if (lubV === null) problems.push('falta lubina.js');
  else if (lubV !== APP_VERSION) problems.push(`lubina.js es de la versión ${lubV}`);
  if (htmlV !== APP_VERSION) problems.push(`index.html es de la versión ${htmlV}`);
  if (problems.length) {
    setTimeout(() => toast(`Ficheros mezclados (app.js v${APP_VERSION}): ${problems.join(', ')}. Sube la carpeta completa.`, 10000), 500);
  }
}

/* ---------------------------------------------------------------------- */
/* 12b. VERSIÓN Y ACTUALIZACIONES                                         */
/* Lee la versión del index.html publicado en GitHub Pages (meta          */
/* app-version) y, si es más nueva que la que se está ejecutando, avisa   */
/* con un botón «Actualizar». Se comprueba al abrir, al volver a la app,  */
/* al recuperar la cobertura y cada 30 minutos.                           */
/* ---------------------------------------------------------------------- */
const UPDATE = { everyMs: 30 * 60 * 1000, minGapMs: 60 * 1000, last: 0, remote: null, checkedAt: null, notified: null };

/** true si la versión a es posterior a b ("15" > "14", "14.2" > "14.1") */
function isNewerVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (isNaN(x) || isNaN(y)) return String(a) !== String(b);
    if (x !== y) return x > y;
  }
  return false;
}

async function checkForUpdate(force = false) {
  if (!navigator.onLine) { renderVersion(); return; }
  if (!force && Date.now() - UPDATE.last < UPDATE.minGapMs) return;
  UPDATE.last = Date.now();
  try {
    // Misma dirección siempre (sin parámetros) para no llenar la caché;
    // el service worker la pide a la red antes que a la caché.
    const r = await fetch('index.html', { cache: 'no-cache' });
    if (!r.ok) return;
    const m = (await r.text()).match(/<meta\s+name="app-version"\s+content="([^"]+)"/);
    if (!m) return;
    UPDATE.remote = m[1];
    UPDATE.checkedAt = Date.now();
  } catch (e) {
    console.warn('[Pesca Galicia] No se pudo comprobar si hay versión nueva', e);
  }
  renderVersion();
}

function renderVersion() {
  const el = $('#appVersion');
  if (!el) return;
  const remote = UPDATE.remote;
  const newer = remote && isNewerVersion(remote, APP_VERSION);
  if (newer) {
    el.innerHTML = `<span>Versión ${esc(APP_VERSION)} (${esc(APP_DATE)}) · <b>hay una nueva: ${esc(remote)}</b></span>
      <button id="btnUpdate" class="btn primary sm" type="button">Actualizar</button>`;
    if (UPDATE.notified !== remote) { UPDATE.notified = remote; toast(`Hay una versión nueva de la app (${remote}). Pulsa «Actualizar» en el panel.`, 6000); }
  } else {
    const when = UPDATE.checkedAt ? new Date(UPDATE.checkedAt).toLocaleTimeString('es-ES', { timeZone: CONFIG.tz, hour: '2-digit', minute: '2-digit' }) : null;
    el.innerHTML = `<span>Versión ${esc(APP_VERSION)} (${esc(APP_DATE)})${when ? ` · al día (comprobado a las ${when})` : navigator.onLine ? '' : ' · sin conexión'}</span>`;
  }
}

/** Instala la versión nueva: actualiza el service worker y recarga la app */
async function applyUpdate() {
  const b = $('#btnUpdate');
  if (b) { b.disabled = true; b.textContent = 'Actualizando…'; }
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) {
      await reg.update();
      // Si se instala un service worker nuevo, esperar (máx. 5 s) a que tome el control
      if (reg.installing || reg.waiting) {
        await new Promise((res) => {
          const t = setTimeout(res, 5000);
          navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(t); res(); }, { once: true });
        });
      }
    }
  } catch (e) {
    console.warn('[Pesca Galicia] Actualización del service worker', e);
  }
  location.reload();
}

function initUpdates() {
  // Ajustes: número y fecha siempre desde app.js
  document.querySelectorAll('.app-version').forEach((p) => { p.textContent = `Versión de la app: ${APP_VERSION} (${APP_DATE})`; });
  renderVersion();
  on('#appVersion', 'click', (e) => { if (e.target.closest('#btnUpdate')) applyUpdate(); });
  setTimeout(() => checkForUpdate(true), 2000);
  setInterval(() => checkForUpdate(), UPDATE.everyMs);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
  window.addEventListener('online', () => checkForUpdate(true));
}

function init() {
  checkVersions();
  initUpdates();
  initMap();
  initForm();
  renderSpots();

  on('#btnGps', 'click', locateMe);
  on('#btnSettings', 'click', openSettings);
  on('#btnMgTest', 'click', testMeteoGalicia);
  on('#dlgSettings', 'close', onSettingsClose);
  // El ID de Google se guarda al escribirlo, para poder pulsar «Conectar» sin cerrar Ajustes
  on('#inpGcid', 'change', () => {
    const l = localConfig(); l.gcid = $('#inpGcid').value.trim();
    localStorage.setItem(LS.settings, JSON.stringify(l));
    if (typeof drive !== 'undefined') { drive.token = null; drive.exp = 0; }
    if (typeof renderDriveSettings === 'function') renderDriveSettings();
  });
  on('#btnQuery', 'click', consult);
  on('#btnSave', 'click', saveSpot);
  on('#spotSel', 'change', onSpotSel);
  on('#spotEdit', 'click', onSpotEdit);
  on('#spotDel', 'click', onSpotDel);
  on('#btnLast', 'click', showLast);
  if ($('#btnLast')) $('#btnLast').hidden = !loadCache();
  setTimeout(handleDeepLink, 300);   // enlace desde «Lo que hemos pescado»
  on('#btnClose', 'click', () => {
    $('#results').hidden = true;
    if (state.returnTo === 'analysis' && typeof showAnalysis === 'function') showAnalysis(false);
    else state.map.invalidateSize();
  });
  on('#btnPdf', 'click', exportPdf);
  on('#resTabs', 'click', (e) => { const b = e.target.closest('.res-tab'); if (b) showResTab(b.dataset.tab); });
  on('#resBody', 'click', (e) => {
    const b = e.target.closest('.sp-tab, .sp-subtab, [data-go-sp]');
    if (!b) return;
    showSpTab(b.dataset.sub || b.dataset.sp || b.dataset.goSp);
    if (b.dataset.goSp) document.querySelector('#resBody .sp-tabs')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  on('#resTabs', 'keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = RES_TABS.findIndex((t) => t.key === state.resTab);
    const next = RES_TABS[(i + (e.key === 'ArrowRight' ? 1 : RES_TABS.length - 1)) % RES_TABS.length].key;
    showResTab(next);
    $(`#tab-${next}`)?.focus();
  });

  on('#sheetHandle', 'click', () => {
    const sheet = $('#sheet');
    const collapsed = sheet.classList.toggle('collapsed');
    $('#sheetHandle').setAttribute('aria-expanded', String(!collapsed));
  });

  window.addEventListener('offline', () => toast('Sin cobertura. Podrás ver la última consulta guardada.'));
  window.addEventListener('online', () => toast('Conexión recuperada.'));

  // Exportación a Google Drive, historial y análisis (sync.js)
  if (typeof initSync === 'function') {
    try { initSync(); } catch (e) { reportError('sincronización', e); }
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW no registrado', e));
  }
}

/* ---------------------------------------------------------------------- */
/* ENLACE DIRECTO (desde «Lo que hemos pescado»)                           */
/*  #q=lat,lon,aaaa-mm-dd,desde,hasta  → consulta ese punto, día y horas      */
/*  &export=1 → la guarda en el historial (para adjuntarla a la jornada)      */
/*  #prev=<exportId> → abre esa previsión guardada (si no está: hace la #q)   */
/*  &back=<url> → botón para volver a la otra app                             */
/* ---------------------------------------------------------------------- */
async function handleDeepLink() {
  const h = location.hash.slice(1);
  if (!h || !/(^|&)(q|prev|prevlq)=/.test(h)) return;
  const p = new URLSearchParams(h), prev = p.get('prev'), qq = p.get('q'), back = p.get('back');
  history.replaceState(null, '', location.pathname + location.search);
  if (back && /^https?:\/\//.test(back) && new URL(back).origin === location.origin) showBackBar(back);
  // La copia de la previsión que guarda la jornada de «Lo que hemos pescado» (no depende del historial de este móvil)
  if (p.get('prevlq')) {
    let js = null;
    try { js = JSON.parse(localStorage.getItem('pg.prevOpen') || 'null'); } catch { js = null; }
    try { localStorage.removeItem('pg.prevOpen'); } catch { /* nada */ }
    if (js?.consulta && js.datos) { openArchive({ json: js, exportId: js.exportId }); state.returnTo = null; return; }
  }
  if (prev && typeof histAll === 'function') {
    const rec = (await histAll()).find((x) => x.exportId === prev && !x.deleted);
    if (rec) { openArchive(rec); state.returnTo = null; return; }
  }
  if (!qq) return;
  const [lat, lon, date, from, to] = qq.split(',');
  if (![...$('#selDate').options].some((o) => o.value === date)) {
    toast(prev ? 'Esa previsión no está guardada en este móvil y el día ya pasó: no se puede volver a ver. (Desde la versión 23 de «Lo que hemos pescado» la jornada guarda su propia copia.)'
      : 'Pesca Galicia solo consulta de hoy a dentro de 7 días: ese día ya no se puede consultar.', 9000);
    return;
  }
  if (prev) toast('Esa previsión no está guardada en este móvil: se vuelve a consultar ese día.', 6000);
  setPoint(+lat, +lon, true);
  $('#selDate').value = date;
  $('#selFrom').value = String(Math.max(0, Math.min(22, +from || 0)));
  $('#selTo').value = String(Math.max(+$('#selFrom').value + 1, Math.min(23, +to || 23)));
  validateRange();
  await consult();
  if (p.get('export') === '1') saveForJornada();
}
/** Guarda en el historial la previsión que se está viendo (sin pedir Drive: se sube en la próxima sincronización) */
async function saveForJornada() {
  const r = state.lastRender;
  if (!r || r.mode === 'archive' || typeof buildExport !== 'function') return;
  try {
    const key = sourceKeyOf(r.q, r.d);
    const ex = (await histAll()).find((x) => x.sourceKey === key && !x.deleted);
    if (ex?.auto) { ex.auto = false; await histPut(ex); updateAnalysisButton(); }
    if (!ex) {
      const { json, fileName } = buildExport(r.q, r.d, {});
      await histPut({ exportId: json.exportId, exportedAt: json.exportedAt, sourceKey: key, fileName, json, synced: false, driveId: null });
      updateAnalysisButton();
    }
    toast('✓ Previsión guardada para tu jornada. Vuelve a «Lo que hemos pescado»: se adjunta sola.', 8000);
  } catch (e) { toast(`No se pudo guardar la previsión: ${e.message}`, 6000); }
}
function showBackBar(url) {
  let el = document.getElementById('backBar');
  if (!el) { el = document.createElement('div'); el.id = 'backBar'; el.className = 'inv-also back-bar'; document.body.appendChild(el); }
  el.innerHTML = `<span>Has venido desde «Lo que hemos pescado»</span><a class="btn primary sm" href="${esc(url)}">↩ Volver</a><button class="btn secondary sm" type="button" aria-label="Cerrar">✕</button>`;
  el.querySelector('button').onclick = () => el.remove();
}
window.addEventListener('hashchange', handleDeepLink);

document.addEventListener('DOMContentLoaded', init);
