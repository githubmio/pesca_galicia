/* =========================================================================
   Pesca Galicia · Alertas (pestaña «Alertas»)                    versión 32
   -------------------------------------------------------------------------
   Para el día consultado y el siguiente, en el punto elegido:
   1. Avisos oficiales de AEMET para Galicia (vía MeteoAlarm, el servicio
      europeo de avisos), con los de tu provincia primero.
   2. Tormentas: ahora mismo cerca (en el punto y a 20 y 40 km) y previstas
      (tiempo de tormenta en el modelo o mucha energía para tormentas, CAPE).
   3. Avisos calculados para pescar: rachas, viento, oleaje, mar de fondo
      largo, lluvia fuerte, niebla, calor y helada. Viento, lluvia y oleaje
      de MeteoGalicia cuando hay clave; si no, de Open-Meteo.
   Si un servicio falla, el resto se muestra igual.
   ========================================================================= */

const ALERTAS = {
  version: '37',
  meteoalarm: 'https://feeds.meteoalarm.org/api/v1/warnings/feeds-spain',
  aemetUrl: 'https://www.aemet.es/es/eltiempo/prediccion/avisos',
  mgUrl: 'https://www.meteogalicia.gal',
  timeoutMs: 9000,
  ring: [20, 40],                                  // km para buscar tormentas alrededor
};
const NIVELES = { info: 0, precaucion: 1, amarillo: 2, naranja: 3, rojo: 4 };
const NIVEL_TXT = { info: 'Información', precaucion: 'Precaución', amarillo: 'Amarillo', naranja: 'Naranja', rojo: 'Rojo' };

async function alFetch(url, ms = ALERTAS.timeoutMs) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* ---------- 1. Avisos oficiales (AEMET vía MeteoAlarm) ---------- */
const GAL_RE = /coru[ñn]a|lugo|ourense|orense|pontevedra|mari[ñn]a|r[ií]as? baixas|r[ií]as? altas|mi[ñn]o|fisterra|finisterre|[aá]rtabro|bergant|ancares|valdeorras|limia|sanabria|galicia|galiza/i;
const PROV_RE = { 'A Coruña': /coru[ñn]a|fisterra|finisterre|[aá]rtabro|bergant/i, Lugo: /lugo|mari[ñn]a|ancares/i, Ourense: /ourense|orense|valdeorras|limia|mi[ñn]o de ourense/i, Pontevedra: /pontevedra|r[ií]as? baixas|mi[ñn]o de pontevedra/i };
const PROV_NUTS = { ES111: 'A Coruña', ES112: 'Lugo', ES113: 'Ourense', ES114: 'Pontevedra' };
/** Provincia aproximada del punto (sin red) */
function provinciaDe(lat, lon) {
  if (lat >= 43.0 && lon <= -7.68) return 'A Coruña';
  if (lon > -7.68 && lat >= 42.55) return 'Lugo';
  if (lat < 42.55 && lon > -8.2) return 'Ourense';
  if (lat < 42.85 && lon <= -8.1) return 'Pontevedra';
  return lon > -7.9 ? 'Lugo' : 'A Coruña';
}
function paramOf(info, name) { return (info.parameter || []).find((p) => String(p.valueName || '').toLowerCase() === name)?.value || ''; }
function nivelOficial(info) {
  const al = paramOf(info, 'awareness_level').toLowerCase();
  if (/red|rojo|4;/.test(al)) return 'rojo';
  if (/orange|naranja|3;/.test(al)) return 'naranja';
  if (/yellow|amarillo|2;/.test(al)) return 'amarillo';
  const sv = String(info.severity || '').toLowerCase();
  return sv === 'extreme' ? 'rojo' : sv === 'severe' ? 'naranja' : sv === 'moderate' ? 'amarillo' : 'info';
}
async function fetchAvisosOficiales() {
  const j = await alFetch(ALERTAS.meteoalarm);
  const list = Array.isArray(j?.warnings) ? j.warnings : Array.isArray(j) ? j : [];
  const out = [];
  for (const w of list) {
    const al = w.alert || w;
    const infos = (al.info || []).filter(Boolean);
    const info = infos.find((i) => /^es/i.test(i.language || '')) || infos[0];
    if (!info) continue;
    const msgType = String(al.msgType || '').toLowerCase();
    if (msgType === 'cancel') continue;
    for (const a of info.area || []) {
      const desc = a.areaDesc || '';
      const codes = (a.geocode || []).map((g) => String(g.value || ''));
      const nuts = codes.map((c) => Object.keys(PROV_NUTS).find((k) => c.startsWith(k))).find(Boolean);
      if (!GAL_RE.test(desc) && !nuts && !codes.some((c) => /^ES11/.test(c))) continue;
      const prov = (nuts && PROV_NUTS[nuts]) || Object.keys(PROV_RE).find((p) => PROV_RE[p].test(desc)) || null;
      out.push({
        id: `${al.identifier || w.uuid || ''}|${desc}`,
        zona: desc, prov,
        evento: info.event || paramOf(info, 'awareness_type').replace(/^\d+;\s*/, '') || 'Aviso',
        nivel: nivelOficial(info),
        desde: info.onset || info.effective || null, hasta: info.expires || null,
        titular: info.headline || '', texto: info.description || '', consejo: info.instruction || '',
        costero: /litoral|costa|costeir|mar |coster/i.test(`${desc} ${info.event || ''}`),
      });
    }
  }
  const seen = new Set();
  return out.filter((a) => !seen.has(a.id) && seen.add(a.id));
}

/* ---------- 2 y 3. Datos del día consultado y el siguiente ---------- */
async function fetchAlertData(q, marineP, s) {
  const d1 = q.date, d2 = addDays(q.date, 1);
  const fcP = fetchJSON(`${CONFIG.forecastURL}?` + qs({
    latitude: q.lat, longitude: q.lon,
    hourly: 'temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,cape,visibility',
    wind_speed_unit: 'kmh', timezone: CONFIG.tz, start_date: d1, end_date: d2,
  })).then((j) => j.hourly).catch(() => null);
  const cell = await marineP.then((m) => m?.cell).catch(() => null);
  const mrP = cell ? fetchMarine([cell], d1, 'wave_height,swell_wave_height,swell_wave_period', { start: d1, end: d2 }).then((r) => r[0]?.hourly || null).catch(() => null) : Promise.resolve(null);
  // Tormentas alrededor: el punto y 8 rumbos a 20 y 40 km (una sola petición)
  const pts = [{ lat: q.lat, lon: q.lon, km: 0, rumbo: '' }];
  const RUMBOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  ALERTAS.ring.forEach((km) => RUMBOS.forEach((r, i) => { const p = destPoint(q.lat, q.lon, i * 45, km); pts.push({ ...p, km, rumbo: r }); }));
  const ringP = fetchJSON(`${CONFIG.forecastURL}?` + qs({
    latitude: pts.map((p) => p.lat.toFixed(3)).join(','), longitude: pts.map((p) => p.lon.toFixed(3)).join(','),
    current: 'weather_code', hourly: 'weather_code,cape', timezone: CONFIG.tz, start_date: d1, end_date: d2,
  })).then((j) => (Array.isArray(j) ? j : [j]).map((r, i) => ({ ...pts[i], now: r.current?.weather_code ?? null, nowT: r.current?.time || null, h: r.hourly || null })))
    .catch(() => null);
  const mgP = s?.key ? fetchMGVars(q.lat, q.lon, d1, d2, 'wind,precipitation_amount,sky_state', s).catch(() => null) : Promise.resolve(null);
  const mgSeaP = s?.key && cell ? fetchMGVars(cell.lat, cell.lon, d1, d2, 'significative_wave_height', s).catch(() => null) : Promise.resolve(null);
  const ofP = fetchAvisosOficiales().then((v) => ({ ok: true, list: v })).catch((e) => ({ ok: false, error: e.message || String(e) }));
  const [fc, mr, ring, mg, mgSea, of] = await Promise.all([fcP, mrP, ringP, mgP, mgSeaP, ofP]);
  return { d1, d2, fetchedAt: Date.now(), fc, mr, ring, mg, mgSea, oficial: of };
}

const hourOf = (t) => (typeof t === 'number' ? new Date(t).toISOString().slice(0, 13) : String(t).slice(0, 13));
/** Serie horaria {hora: valor} del día dd con MeteoGalicia por encima de Open-Meteo */
function serie(A, omArr, mgArr, f = (x) => x.v) {
  const m = new Map();
  (A.fc?.time || []).forEach((t, i) => { if (omArr?.[i] != null) m.set(hourOf(t), omArr[i]); });
  let mgN = 0;
  (mgArr || []).forEach((x) => { const v = f(x); if (v != null && !isNaN(v)) { m.set(hourOf(x.t), v); mgN++; } });
  return { m, mg: mgN > 0 };
}
const STORM_CODES = new Set([95, 96, 99]);
const isStormSky = (v) => /storm|tormenta|treboada|trono|thunder/i.test(String(v || ''));

/** Todas las alertas calculadas, ordenadas por gravedad */
function calcAlertas(q, A) {
  const out = [], days = [A.d1, A.d2], F = A.fc || {}, M = A.mr || {};
  const fecha = (ymd) => fmtDayLong(ymd).replace(/,? de \d{4}$/, '');
  const rangeTxt = (hs) => { const a = hs[0].slice(11, 13), b = hs[hs.length - 1].slice(11, 13); return a === b ? `hacia las ${a}:00` : `de ${a}:00 a ${String(+b + 1).padStart(2, '0')}:00`; };
  const push = (nivel, dia, tipo, icon, titulo, texto, hs, fuente) => out.push({ nivel, dia, tipo, icon, titulo, texto, horas: hs?.length ? rangeTxt(hs) : '', fuente });
  const W = serie(A, F.wind_speed_10m, A.mg?.wind, (x) => x.v);
  const G = serie(A, F.wind_gusts_10m, null);
  const P = serie(A, F.precipitation, A.mg?.precipitation_amount, (x) => (x.v == null ? null : Number(x.v)));
  const T = serie(A, F.temperature_2m, null), V = serie(A, F.visibility, null), CODE = serie(A, F.weather_code, null), CAPE = serie(A, F.cape, null);
  const mgSky = new Map((A.mg?.sky_state || []).map((x) => [hourOf(x.t), x.v]));
  const H = new Map();
  (M.time || []).forEach((t, i) => H.set(hourOf(t), { hs: M.wave_height?.[i], sw: M.swell_wave_height?.[i], sp: M.swell_wave_period?.[i] }));
  (A.mgSea?.significative_wave_height || []).forEach((x) => { const o = H.get(hourOf(x.t)) || {}; if (x.v != null) { o.hs = Number(x.v); o.mg = true; } H.set(hourOf(x.t), o); });
  const src = (mg) => (mg ? 'MeteoGalicia' : 'Open-Meteo');

  // Tormentas ahora mismo cerca (solo si se consulta hoy)
  if (A.d1 === madridToday() && A.ring) {
    const now = A.ring.filter((p) => STORM_CODES.has(p.now));
    if (now.length) {
      const here = now.find((p) => p.km === 0), near = now.filter((p) => p.km > 0).sort((a, b) => a.km - b.km);
      push(here ? 'rojo' : 'naranja', A.d1, 'tormenta', '⛈️', here ? 'Tormenta ahora mismo en la zona' : `Tormenta ahora a unos ${near[0].km} km (${[...new Set(near.filter((p) => p.km === near[0].km).map((p) => p.rumbo))].join(', ')})`,
        'Con tormenta no se pesca: la caña de carbono atrae los rayos. Recoge, aléjate del agua y de los sitios altos y resguárdate en el coche o un edificio. Espera 30 minutos tras el último trueno.', null, 'Open-Meteo');
    }
  }
  for (const dd of days) {
    const hrs = (m, pred) => [...m.m.entries()].filter(([h, v]) => h.startsWith(dd) && pred(v)).map(([h]) => h).sort();
    // Tormenta prevista en el punto (o alrededor) o ambiente tormentoso
    const tsHere = [...new Set([...hrs(CODE, (v) => STORM_CODES.has(v)), ...[...mgSky.entries()].filter(([h, v]) => h.startsWith(dd) && isStormSky(v)).map(([h]) => h)])].sort();
    const tsRing = new Set();
    (A.ring || []).filter((p) => p.km > 0 && p.h).forEach((p) => p.h.time.forEach((t, i) => { if (t.startsWith(dd) && STORM_CODES.has(p.h.weather_code?.[i])) tsRing.add(hourOf(t)); }));
    if (tsHere.length) push('naranja', dd, 'tormenta', '⛈️', 'Tormentas previstas en la zona', 'Hay riesgo de rayos: no pesques durante la tormenta (la caña atrae los rayos) y vigila el cielo; si oyes truenos, recoge.', tsHere, mgSky.size ? 'MeteoGalicia y Open-Meteo' : 'Open-Meteo');
    else if (tsRing.size) push('amarillo', dd, 'tormenta', '🌩️', 'Tormentas previstas cerca (a 20–40 km)', 'Pueden acercarse. Lleva el móvil a mano, mira el cielo y recoge al primer trueno.', [...tsRing].sort(), 'Open-Meteo');
    else {
      const cp = hrs(CAPE, (v) => v >= 1000), wet = cp.filter((h) => (P.m.get(h) || 0) >= 0.5);
      if (wet.length) push('precaucion', dd, 'tormenta', '🌩️', 'Ambiente tormentoso', 'Mucha energía en la atmósfera y chubascos: pueden formarse tormentas aisladas.', wet, 'Open-Meteo');
    }
    // Rachas y viento
    const g = hrs(G, (v) => v >= 70), gmax = Math.max(0, ...hrs(G, () => true).map((h) => G.m.get(h)));
    if (g.length) push(gmax >= 110 ? 'rojo' : gmax >= 90 ? 'naranja' : 'amarillo', dd, 'viento', '💨', `Rachas muy fuertes (hasta ${fmtNum(gmax)} km/h)`, 'Peligro en espigones, rocas y embarcación. Lanzar y controlar el sedal será difícil; busca sitios resguardados del viento.', g, 'Open-Meteo');
    const w = hrs(W, (v) => v >= 40), wmax = Math.max(0, ...hrs(W, () => true).map((h) => W.m.get(h)));
    if (w.length && !g.length) push(wmax >= 60 ? 'naranja' : 'amarillo', dd, 'viento', '🌬️', `Viento fuerte (hasta ${fmtNum(wmax)} km/h)`, 'Mal día para embarcación y para lanzar ligero. Mejor a resguardo.', w, src(W.mg));
    // Oleaje y mar de fondo
    const hsH = [...H.entries()].filter(([h, o]) => h.startsWith(dd) && o.hs != null).sort(), hmax = Math.max(0, ...hsH.map(([, o]) => o.hs));
    const big = hsH.filter(([, o]) => o.hs >= 3).map(([h]) => h), mgW = hsH.some(([, o]) => o.mg);
    if (big.length) push(hmax >= 7 ? 'rojo' : hmax >= 5.5 ? 'naranja' : hmax >= 4 ? 'amarillo' : 'precaucion', dd, 'mar', '🌊', `Mar gruesa: olas de hasta ${fmtNum(hmax, 1)} m`,
      hmax >= 4 ? 'No pesques en rocas, espigones ni bocanas: las olas pueden barrerlos. Solo zonas muy resguardadas (puertos interiores, rías).' : 'Precaución en rocas y espigones: mantén distancia del borde y no des la espalda al mar.', big, src(mgW));
    const longSw = hsH.filter(([, o]) => o.sw >= 1.5 && o.sp >= 14).map(([h]) => h);
    if (longSw.length) push('precaucion', dd, 'mar', '🌊', 'Mar de fondo de periodo largo', 'Llegan series de olas mucho más grandes de lo normal cada pocos minutos, aunque el mar parezca tranquilo. Cuidado en rocas y espigones.', longSw, 'Open-Meteo');
    // Lluvia
    const rain1 = hrs(P, (v) => v >= 10), dayRain = hrs(P, () => true).reduce((a, h) => a + (P.m.get(h) || 0), 0);
    if (rain1.length || dayRain >= 40) push(dayRain >= 80 ? 'naranja' : 'amarillo', dd, 'lluvia', '🌧️', `Lluvia fuerte (${fmtNum(dayRain)} mm en el día)`, 'Ríos y embalses pueden crecer y enturbiarse; cuidado en orillas y caminos.', rain1.length ? rain1 : hrs(P, (v) => v >= 2), src(P.mg));
    // Niebla
    const fog = hrs(V, (v) => v < 1000);
    if (fog.length >= 2) push('precaucion', dd, 'niebla', '🌫️', 'Niebla', 'Poca visibilidad: peligro en embarcación y en caminos junto al acantilado.', fog, 'Open-Meteo');
    // Temperatura
    const tmax = Math.max(-99, ...hrs(T, () => true).map((h) => T.m.get(h))), tmin = Math.min(99, ...hrs(T, () => true).map((h) => T.m.get(h)));
    if (tmax >= 34) push(tmax >= 38 ? 'naranja' : 'amarillo', dd, 'temperatura', '🌡️', `Calor (hasta ${fmtNum(tmax)} °C)`, 'Agua, gorra y sombra; evita las horas centrales.', hrs(T, (v) => v >= 34), 'Open-Meteo');
    if (tmin <= 0) push('precaucion', dd, 'temperatura', '❄️', `Helada (hasta ${fmtNum(tmin)} °C)`, 'Rocas y pantalanes resbaladizos.', hrs(T, (v) => v <= 0), 'Open-Meteo');
  }
  return out.sort((a, b) => a.dia.localeCompare(b.dia) || NIVELES[b.nivel] - NIVELES[a.nivel]);
}

/** Avisos oficiales que tocan el día consultado o el siguiente */
function oficialesDelDia(A, prov) {
  if (!A.oficial?.ok) return { mios: [], otros: [] };
  const t0 = new Date(`${A.d1}T00:00:00`).getTime(), t1 = new Date(`${A.d2}T23:59:59`).getTime();
  const L = A.oficial.list.filter((a) => { const s = a.desde ? Date.parse(a.desde) : t0, e = a.hasta ? Date.parse(a.hasta) : t1; return e >= t0 && s <= t1; })
    .sort((a, b) => NIVELES[b.nivel] - NIVELES[a.nivel]);
  return { mios: L.filter((a) => a.prov === prov), otros: L.filter((a) => a.prov !== prov) };
}

/** Resumen para la pestaña (número y nivel máximo) */
function alertasResumen(q, d) {
  const A = d.alertas;
  if (!A) return { n: 0, max: null };
  const prov = provinciaDe(q.lat, q.lon), calc = calcAlertas(q, A), of = oficialesDelDia(A, prov).mios;
  const all = [...calc.filter((a) => a.nivel !== 'info'), ...of];
  const max = all.reduce((m, a) => (NIVELES[a.nivel] > NIVELES[m] ? a.nivel : m), 'info');
  return { n: all.length, max: all.length ? max : null };
}

function blockAlertas(q, d) {
  const A = d.alertas;
  if (!A) return '<section class="block"><h2>Alertas</h2><p class="note">No se pudieron descargar los datos de alertas. Consulta los avisos oficiales de <a href="' + ALERTAS.aemetUrl + '" target="_blank" rel="noopener">AEMET</a>.</p></section>';
  const prov = provinciaDe(q.lat, q.lon), calc = calcAlertas(q, A), { mios, otros } = oficialesDelDia(A, prov);
  const fd = (ymd) => fmtDayLong(ymd).replace(/,? de \d{4}$/, '');
  const fh = (iso) => { const t = Date.parse(iso); return isNaN(t) ? '' : new Date(t).toLocaleString('es-ES', { timeZone: CONFIG.tz, weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  const ofItem = (a) => `<li class="al al-${a.nivel}"><div class="al-h"><span class="al-lv">${NIVEL_TXT[a.nivel]}</span><b>${esc(a.evento)}</b> · ${esc(a.zona)}</div>
      <div class="al-t">${a.desde ? `Desde ${esc(fh(a.desde))}` : ''}${a.hasta ? ` hasta ${esc(fh(a.hasta))}` : ''}</div>
      ${a.titular || a.texto ? `<p>${esc(a.texto || a.titular)}</p>` : ''}${a.consejo ? `<p class="al-c">${esc(a.consejo)}</p>` : ''}</li>`;
  const ofHtml = !A.oficial?.ok
    ? `<p class="note">No se pudieron leer los avisos oficiales (${esc(A.oficial?.error || 'sin respuesta')}). Míralos en <a href="${ALERTAS.aemetUrl}" target="_blank" rel="noopener">AEMET</a> o en <a href="${ALERTAS.mgUrl}" target="_blank" rel="noopener">MeteoGalicia</a>.</p>`
    : `${mios.length ? `<ul class="al-list">${mios.map(ofItem).join('')}</ul>` : `<p class="al-ok">✓ Sin avisos oficiales en la provincia de ${esc(prov)} para estos dos días.</p>`}
       ${otros.length ? `<details class="al-more"><summary>${otros.length} ${otros.length === 1 ? 'aviso' : 'avisos'} en el resto de Galicia</summary><ul class="al-list">${otros.map(ofItem).join('')}</ul></details>` : ''}`;
  const byDay = [A.d1, A.d2].map((dd) => {
    const L = calc.filter((a) => a.dia === dd);
    return `<h3 class="al-day">${esc(fd(dd))}${dd === madridToday() ? ' (hoy)' : ''}</h3>${L.length
      ? `<ul class="al-list">${L.map((a) => `<li class="al al-${a.nivel}"><div class="al-h"><span class="al-ic">${a.icon}</span><span class="al-lv">${NIVEL_TXT[a.nivel]}</span><b>${esc(a.titulo)}</b></div>${a.horas ? `<div class="al-t">${esc(a.horas)} · ${esc(a.fuente)}</div>` : `<div class="al-t">${esc(a.fuente)}</div>`}<p>${esc(a.texto)}</p></li>`).join('')}</ul>`
      : '<p class="al-ok">✓ Nada destacable: sin tormentas, viento, oleaje ni lluvia peligrosos previstos.</p>'}`;
  }).join('');
  const ringNow = A.d1 === madridToday() && A.ring ? A.ring.filter((p) => p.km > 0) : null;
  return `<section class="block alert-block">
    <h2>Alertas para ${esc(fd(A.d1))} y ${esc(fd(A.d2))}</h2>
    <h3 class="al-sec">Avisos oficiales (AEMET) · provincia de ${esc(prov)}</h3>
    ${ofHtml}
    <h3 class="al-sec">Para pescar en este punto</h3>
    ${byDay}
    ${ringNow ? `<p class="note">Tormentas: se mira ahora mismo el punto y 16 puntos alrededor (a 20 y 40 km), y la previsión hora a hora de los dos días.</p>` : ''}
    <p class="note">Avisos oficiales de AEMET a través de MeteoAlarm. Los demás avisos los calcula la app con ${A.mg || A.mgSea ? 'MeteoGalicia (viento, lluvia, cielo y oleaje) y Open-Meteo' : 'Open-Meteo (añade la clave de MeteoGalicia en Ajustes para usar sus datos)'}; son orientativos. Ante la duda, no te arriesgues.</p>
  </section>`;
}
