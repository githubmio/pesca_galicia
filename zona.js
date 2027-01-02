/* ======================================================================
   Pesca Galicia — zona.js (versión 40)
   Pestaña «Mapa»:
     · Próximos días: previsión diaria de los 6 días siguientes al consultado
       (Open-Meteo; oleaje de Open-Meteo Marine si el punto es de mar).
     · Embalse de Belesar: % de agua embalsada (embalses.net) si el pesquero
       se llama «Portomarín» o está a 10 km o menos de Portomarín.
   ====================================================================== */
'use strict';

const ZONA = {
  version: '40',
  dias: 6,
  portomarin: { lat: 42.8076, lon: -7.6158 },
  radioKm: 10,
  embalseURL: 'https://www.embalses.net/pantano-691-belesar.html',
  embalseLS: 'pg.embalse.belesar',
  embalseTTL: 3 * 3600 * 1000,                // se vuelve a leer cada 3 h
  // Si el navegador no deja leer embalses.net directamente (CORS), se prueba con estos pasarelas públicas
  proxies: [
    (u) => u,
    (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
    (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  ],
};

/* ---------------- Próximos días ---------------- */

/** Previsión diaria de los días siguientes al consultado. marineP: celda de mar (puede fallar). */
async function fetchDias(q, marineP) {
  const start = addDays(q.date, 1), end = addDays(q.date, ZONA.dias);
  const fc = fetchJSON(`${CONFIG.forecastURL}?` + qs({
    latitude: q.lat, longitude: q.lon,
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant',
    wind_speed_unit: 'kmh', timezone: CONFIG.tz, start_date: start, end_date: end,
  })).then((j) => j.daily || null);
  const mar = Promise.resolve(marineP).then((m) => {
    const c = m?.cell;
    if (!c) return null;
    return fetchJSON(`${CONFIG.marineURL}?` + qs({
      latitude: c.lat, longitude: c.lon, daily: 'wave_height_max,wave_period_max,swell_wave_height_max',
      timezone: CONFIG.tz, start_date: start, end_date: end,
    })).then((j) => j.daily || null);
  }).catch(() => null);
  const [d, m] = await Promise.all([fc, mar]);
  return d ? { daily: d, marine: m } : null;
}

function blockDias(q, d) {
  const x = d.dias, dl = x?.daily;
  if (!dl?.time?.length) {
    return `<section class="block"><h2>Próximos días</h2><div class="block-inner"><p class="note">${d.dias === undefined ? 'Esta consulta es de una versión anterior: vuelve a consultar para ver los próximos días.' : 'No se pudo descargar la previsión de los próximos días.'}</p></div></section>`;
  }
  const ml = x.marine, mi = {};
  (ml?.time || []).forEach((t, i) => (mi[t] = i));
  const arrow = (deg) => (deg == null ? '' : `<span class="dd-arrow" style="transform:rotate(${(deg + 180) % 360}deg)" aria-hidden="true">↑</span>`);
  const card = (t, i) => {
    const w = WMO[dl.weather_code?.[i]] || ['Sin dato', '🌥️'];
    const dt = new Date(`${t}T12:00:00Z`);
    const dia = dt.toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'short' }).replace('.', '');
    const num = dt.toLocaleDateString('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'short' }).replace('.', '');
    const ola = mi[t] != null ? ml.wave_height_max?.[mi[t]] : null;
    const fondo = mi[t] != null ? ml.swell_wave_height_max?.[mi[t]] : null;
    const per = mi[t] != null ? ml.wave_period_max?.[mi[t]] : null;
    const rain = dl.precipitation_sum?.[i], prob = dl.precipitation_probability_max?.[i];
    const v = dl.wind_speed_10m_max?.[i], g = dl.wind_gusts_10m_max?.[i], dir = dl.wind_direction_10m_dominant?.[i];
    const lv = (ola != null && ola >= 3) || (g != null && g >= 70) ? 'bad' : (ola != null && ola >= 2) || (g != null && g >= 50) || (rain != null && rain >= 15) ? 'fair' : 'good';
    return `<article class="dd-card lv-${lv}">
      <header><b>${esc(dia)}</b><span>${esc(num)}</span></header>
      <div class="dd-ic" title="${esc(w[0])}" aria-hidden="true">${w[1]}</div>
      <p class="dd-sky">${esc(w[0])}</p>
      <p class="dd-t"><span class="max">${fmtNum(dl.temperature_2m_max?.[i])}°</span> <span class="min">${fmtNum(dl.temperature_2m_min?.[i])}°</span></p>
      <dl>
        <div><dt>Lluvia</dt><dd>${fmtNum(rain, 1)} mm${prob != null ? ` · ${fmtNum(prob)} %` : ''}</dd></div>
        <div><dt>Viento</dt><dd>${arrow(dir)} ${fmtNum(v)} km/h${dir != null ? ` ${compass(dir)}` : ''}</dd></div>
        <div><dt>Rachas</dt><dd>${fmtNum(g)} km/h</dd></div>
        ${ola != null ? `<div><dt>Ola máx.</dt><dd>${fmtNum(ola, 1)} m${per != null ? ` · ${fmtNum(per)} s` : ''}</dd></div>` : ''}
        ${fondo != null ? `<div><dt>Mar de fondo</dt><dd>${fmtNum(fondo, 1)} m</dd></div>` : ''}
      </dl>
    </article>`;
  };
  return `<section class="block">
    <h2>Próximos días <span class="src">Open-Meteo</span></h2>
    <div class="block-inner">
      <p class="note">Los ${dl.time.length} días siguientes al ${esc(fmtDayLong(q.date))} en esta zona. Desliza para ver todos.</p>
      <div class="dd-row" role="list">${dl.time.map(card).join('')}</div>
      <p class="dd-leg"><span class="lv-good">Bueno</span><span class="lv-fair">Ojo: ola ≥ 2 m, rachas ≥ 50 km/h o lluvia ≥ 15 mm</span><span class="lv-bad">Malo: ola ≥ 3 m o rachas ≥ 70 km/h</span></p>
    </div>
  </section>`;
}

/* ---------------- Embalse de Belesar ---------------- */

const zNorm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** ¿El pesquero es de Portomarín o está a 10 km o menos? */
function embalseZona(q) {
  let nombre = '';
  try { nombre = (typeof spotNameFor === 'function' ? spotNameFor(q) : '') || ''; } catch { /* nada */ }
  const lbl = document.getElementById('pointLabel')?.textContent || '';
  if (/portomarin/.test(zNorm(nombre)) || /portomarin/.test(zNorm(lbl))) return true;
  return haversineKm(q.lat, q.lon, ZONA.portomarin.lat, ZONA.portomarin.lon) <= ZONA.radioKm;
}

/** Número de embalses.net («78,5», «1.234,5» o «78.5») */
function zNum(s) {
  s = String(s).trim();
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

/** Saca los datos de la página de embalses.net (texto sin etiquetas, tolerante a cambios de formato) */
function parseEmbalse(html) {
  const txt = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&#37;/g, '%')
    .replace(/&([aeiou])acute;/gi, (_, v) => ({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' })[v.toLowerCase()]).replace(/&ntilde;/gi, 'ñ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ');
  const N = '(-?\\d{1,4}(?:[.,]\\d+)?)';
  const after = (label, len = 140) => { const i = txt.search(label); return i < 0 ? null : txt.slice(i, i + len); };
  const pctIn = (s) => { const m = s && s.match(new RegExp(N + '\\s*%')); return m ? zNum(m[1]) : null; };
  const firstNum = (s) => { const m = s && s.replace(/\([^)]*\)/g, ' ').match(new RegExp(':?\\s*' + N)); return m ? zNum(m[1]) : null; };

  const emb = after(/Agua embalsada/i);
  if (!emb) return null;
  const fecha = (emb.match(/\((\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\)/) || [])[1] || null;
  const hm3 = firstNum(emb.replace(/Agua embalsada/i, ''));
  let pct = pctIn(emb);
  const capS = after(/Capacidad/i, 60);
  const cap = capS ? firstNum(capS.replace(/Capacidad/i, '')) : null;
  if (pct == null && hm3 != null && cap) pct = (hm3 / cap) * 100;
  if (pct == null || pct < 0 || pct > 100.5) return null;
  const varS = after(/Variaci[oó]n semana anterior/i, 80);
  const varPct = varS ? pctIn(varS) : null;
  const varHm3 = varS ? firstNum(varS.replace(/Variaci[oó]n semana anterior/i, '')) : null;
  const anoS = after(/Misma semana \(\d{4}\)/i, 80);
  const anoPct = anoS ? pctIn(anoS) : null;
  const ano = anoS ? (anoS.match(/\((\d{4})\)/) || [])[1] : null;
  const medS = after(/Misma semana \(Med/i, 90);
  const medPct = medS ? pctIn(medS) : null;
  return { pct, hm3, cap, fecha, varPct, varHm3, anoPct, ano, medPct };
}

async function fetchText(url, ms = 12000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

function embalseCache() { try { return JSON.parse(localStorage.getItem(ZONA.embalseLS) || 'null'); } catch { return null; } }

/** % del embalse de Belesar: de la memoria si es reciente; si no, de embalses.net */
async function fetchEmbalse(force) {
  const c = embalseCache();
  if (!force && c && Date.now() - c.at < ZONA.embalseTTL) return { ...c, fuente: 'memoria' };
  if (!navigator.onLine) return c ? { ...c, viejo: true } : null;
  for (const p of ZONA.proxies) {
    try {
      const r = parseEmbalse(await fetchText(p(ZONA.embalseURL)));
      if (r) {
        const v = { ...r, at: Date.now() };
        try { localStorage.setItem(ZONA.embalseLS, JSON.stringify(v)); } catch { /* lleno */ }
        return v;
      }
    } catch { /* la siguiente vía */ }
  }
  return c ? { ...c, viejo: true } : { error: true };
}

function blockEmbalse(q, d) {
  const e = d.embalse ?? embalseCache();
  const link = `<a class="btn secondary btn-a" href="${ZONA.embalseURL}" target="_blank" rel="noopener">Ver en embalses.net</a>`;
  if (!e || e.error || e.pct == null) {
    return `<section class="block emb-block"><h2>Embalse de Belesar <span class="src">embalses.net</span></h2><div class="block-inner">
      <p class="note">No se pudo leer el nivel del embalse ahora mismo (sin conexión o la web no respondió).</p>${link}</div></section>`;
  }
  const pct = Math.max(0, Math.min(100, e.pct));
  const hace = e.at ? Math.round((Date.now() - e.at) / 60000) : null;
  const cuando = hace == null ? '' : hace < 60 ? `leído hace ${hace} min` : hace < 48 * 60 ? `leído hace ${Math.round(hace / 60)} h` : `leído el ${new Date(e.at).toLocaleDateString('es-ES')}`;
  const sgn = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${fmtNum(v, 2)}`);
  const lv = pct >= 70 ? 'good' : pct >= 40 ? 'fair' : 'bad';
  return `<section class="block emb-block">
    <h2>Embalse de Belesar <span class="src">embalses.net</span></h2>
    <div class="block-inner">
      <div class="emb-top">
        <div class="emb-gauge lv-${lv}" role="img" aria-label="${fmtNum(pct, 1)} % de agua embalsada"><i style="height:${pct}%"></i><b>${fmtNum(pct, 1)} %</b></div>
        <dl class="kv emb-kv">
          <div><dt>Agua embalsada</dt><dd>${e.hm3 != null ? `${fmtNum(e.hm3, 0)} hm³` : '–'}${e.cap ? ` de ${fmtNum(e.cap, 0)}` : ''}</dd></div>
          ${e.varPct != null || e.varHm3 != null ? `<div><dt>Frente a la semana anterior</dt><dd>${e.varHm3 != null ? `${sgn(e.varHm3).replace(/,00$/, '')} hm³` : ''}${e.varPct != null ? ` (${sgn(e.varPct)} %)` : ''}</dd></div>` : ''}
          ${e.anoPct != null ? `<div><dt>Misma semana de ${esc(e.ano || 'el año pasado')}</dt><dd>${fmtNum(e.anoPct, 1)} %</dd></div>` : ''}
          ${e.medPct != null ? `<div><dt>Media de 10 años</dt><dd>${fmtNum(e.medPct, 1)} %</dd></div>` : ''}
        </dl>
      </div>
      <p class="note">${e.fecha ? `Dato del ${esc(e.fecha)}` : 'Dato semanal'}${cuando ? ` · ${cuando}` : ''}${e.viejo ? ' · <b>sin conexión: último dato guardado</b>' : ''}. Se muestra porque el pesquero está en Portomarín o a 10 km o menos.</p>
      ${link}
    </div>
  </section>`;
}

/* ---------------- Viento predominante y brújula (versión 39) ---------------- */

/** Viento predominante en tu horario: media vectorial (pesada por la velocidad) */
function windDom(q, d) {
  const fh = d.forecast?.hourly;
  if (!fh?.time) return null;
  const r0 = naiveMs(`${q.date}T00:00`) + q.from * H, r1 = naiveMs(`${q.date}T00:00`) + q.to * H;
  let x = 0, y = 0, n = 0, vs = 0, g = null;
  fh.time.forEach((t, i) => {
    const ms = naiveMs(t), v = fh.wind_speed_10m?.[i], dir = fh.wind_direction_10m?.[i];
    if (ms < r0 || ms > r1 || v == null || dir == null) return;
    const rad = (dir * Math.PI) / 180, w = Math.max(v, 0.5);
    x += Math.sin(rad) * w; y += Math.cos(rad) * w; vs += v; n++;
    const gg = fh.wind_gusts_10m?.[i]; if (gg != null) g = Math.max(g ?? 0, gg);
  });
  if (!n) return null;
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  const constancia = Math.hypot(x, y) / (vs || 1);          // 1 = siempre del mismo lado; 0 = variable
  return { deg, v: vs / n, gust: g, dir: compass(deg), constancia };
}

const DIR_LARGO = { N: 'Norte', NE: 'Nordeste', E: 'Este', SE: 'Sudeste', S: 'Sur', SO: 'Suroeste', SW: 'Suroeste', O: 'Oeste', W: 'Oeste', NO: 'Noroeste', NW: 'Noroeste' };
const dirLargo = (c) => DIR_LARGO[c] || c;

/** Distintivo del viento para poner encima del mapa de la zona (norte arriba) */
function windBadge(q, d) {
  const w = windDom(q, d);
  if (!w) return '';
  return `<div class="wind-badge" title="Viento predominante de ${q.from} a ${q.to} h">
    <svg viewBox="0 0 40 40" aria-hidden="true"><g transform="rotate(${(w.deg + 180) % 360} 20 20)"><path d="M20 4 L28 22 L21.5 19 L21.5 36 L18.5 36 L18.5 19 L12 22 Z" fill="#fff" stroke="#0E2A3F" stroke-width="1.5"/></g></svg>
    <span><b>${esc(w.dir)}</b> ${fmtNum(w.v)} km/h${w.gust != null ? `<small>rachas ${fmtNum(w.gust)}</small>` : ''}</span></div>`;
}

/** Bloque «Viento y brújula» de la pestaña Mapa */
function blockBrujula(q, d) {
  const w = windDom(q, d);
  const cf = typeof coastFacing === 'function' && d.marine?.cell && (d.marine.cellDistKm ?? 0) < 10 ? coastFacing(q.lat, q.lon) : null;
  // v40: diseño «B · bisel de navegación»: bisel oscuro graduado, esfera clara, aguja bicolor
  const P = (a, r) => { const t = (a * Math.PI) / 180; return [(100 + Math.sin(t) * r).toFixed(1), (100 - Math.cos(t) * r).toFixed(1)]; };
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = i * 5; if (a % 90 === 0) return '';
    const major = a % 30 === 0, [x1, y1] = P(a, major ? 76 : 80), [x2, y2] = P(a, 88);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${major ? 'tk-m' : 'tk'}"/>`;
  }).join('');
  const nums = [[0, '0'], [30, '30'], [60, '60'], [90, '90'], [120, '120'], [150, '150'], [180, '180'], [210, '210'], [240, '240'], [270, '270'], [300, '300'], [330, '330']]
    .map(([a, t]) => { const [x, y] = P(a, a % 90 === 0 ? 82 : 66); return a % 90 === 0 ? `<text x="${x}" y="${(+y + 4.5).toFixed(1)}" class="bz-n">${t}</text>` : `<text x="${x}" y="${(+y + 3.5).toFixed(1)}" class="dl-n">${t}</text>`; }).join('');
  const lbl = [['N', 0], ['E', 90], ['S', 180], ['O', 270]].map(([t, a]) => { const [x, y] = P(a, 48); return `<text x="${x}" y="${(+y + 7).toFixed(1)}" class="dl-l${t === 'N' ? ' cn' : ''}">${t}</text>`; }).join('');
  const viento = w ? `<g transform="rotate(${w.deg} 100 100)"><path class="bz-wind" d="M89 -9 h22 l-11 15 z"/></g>
    <g transform="rotate(${(w.deg + 180) % 360} 100 100)"><path class="bz-wind2" d="M93 6 h14 l-7 -12 z"/></g>` : '';
  const mar = cf?.deg != null ? `<g transform="rotate(${cf.deg} 100 100)"><circle class="cmp-sea" cx="100" cy="41" r="3.5"/></g>` : '';
  const txt = w
    ? `Viento predominante de <b>${esc(dirLargo(w.dir))}</b> (${Math.round(w.deg)}°), ${fmtNum(w.v)} km/h de media${w.gust != null ? ` y rachas de hasta ${fmtNum(w.gust)} km/h` : ''}, de ${q.from} a ${q.to} h.${w.constancia < 0.6 ? ' <b>Viento variable</b>: cambia bastante de dirección en tu horario.' : ''}`
    : 'Sin datos de viento para tu horario.';
  return `<section class="block">
    <h2>Viento y brújula <span class="src">Previsión + sensor del móvil</span></h2>
    <div class="block-inner">
      <div class="cmp-wrap">
        <div class="cmp cmp-b" data-cmp>
          <svg viewBox="-12 -12 224 224" role="img" aria-label="Brújula de navegación con la dirección del viento">
            <g class="cmp-dial">
              <circle cx="100" cy="100" r="99" class="bz"/>
              <circle cx="100" cy="100" r="74" class="dl"/>
              ${ticks}${nums}${lbl}${mar}${viento}
            </g>
            <g class="cmp-needle" data-needle>
              <path d="M100 63 l7 37 h-14 z" class="nd-n"/><path d="M100 137 l7 -37 h-14 z" class="nd-s"/>
              <circle cx="100" cy="100" r="6" class="nd-hub"/><circle cx="100" cy="100" r="2.4" class="nd-dot"/>
            </g>
            <path class="cmp-you" d="M100 -12 l0 0"/>
          </svg>
          <p class="cmp-head" data-cmp-head>Norte arriba</p>
        </div>
        <div class="cmp-txt">
          <p>${txt}</p>
          <ul class="cmp-leg">
            ${w ? '<li><i class="lg-w"></i>Triángulo naranja: <b>de dónde viene</b> el viento; el pequeño del lado contrario, hacia dónde sopla.</li>' : ''}
            <li><i class="lg-n"></i>Punta roja de la aguja: el norte.</li>
            ${cf?.deg != null ? `<li><i class="lg-s"></i>Punto azul: hacia dónde queda el mar abierto (${esc(compass(cf.deg))}).</li>` : ''}
          </ul>
          <button class="btn secondary" type="button" data-cmp-on>🧭 Activar la brújula del móvil</button>
          <p class="note" data-cmp-note>Con la brújula activada, la esfera gira para que la N y la aguja apunten al norte de verdad; arriba queda siempre hacia donde miras.</p>
        </div>
      </div>
    </div>
  </section>`;
}

/* Brújula: sensor de orientación del móvil (Android: deviceorientationabsolute; iPhone: webkitCompassHeading) */
const CMP = { on: false, head: null };
function cmpPaint() {
  document.querySelectorAll('[data-cmp]').forEach((el) => {
    const dial = el.querySelector('.cmp-dial'), h = el.querySelector('[data-cmp-head]');
    if (CMP.head == null) { dial?.removeAttribute('transform'); el.querySelector('[data-needle]')?.removeAttribute('transform'); if (h) h.textContent = CMP.on ? 'Esperando al sensor…' : 'Norte arriba'; return; }
    dial?.setAttribute('transform', `rotate(${-CMP.head} 100 100)`);
    el.querySelector('[data-needle]')?.setAttribute('transform', `rotate(${-CMP.head} 100 100)`);
    if (h) h.textContent = `Miras al ${dirLargo(compass(CMP.head))} (${Math.round(CMP.head)}°)`;
  });
}
function cmpOnEvent(e) {
  let hd = null;
  if (typeof e.webkitCompassHeading === 'number') hd = e.webkitCompassHeading;
  else if (e.absolute && e.alpha != null) hd = 360 - e.alpha;
  if (hd == null) return;
  const so = (screen.orientation?.angle || 0);
  CMP.head = (hd + so + 360) % 360;
  if (!CMP.raf) CMP.raf = requestAnimationFrame(() => { CMP.raf = 0; cmpPaint(); });
}
async function cmpStart() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') toast('El navegador no ha dado permiso para la brújula; se intenta igualmente.');
    }
  } catch { /* sigue */ }
  CMP.on = true;
  window.addEventListener('deviceorientationabsolute', cmpOnEvent);
  window.addEventListener('deviceorientation', cmpOnEvent);
  document.querySelectorAll('[data-cmp-on]').forEach((b) => { b.textContent = '🧭 Brújula activada'; b.disabled = true; });
  cmpPaint();
  setTimeout(() => { if (CMP.head == null) { document.querySelectorAll('[data-cmp-note]').forEach((n) => (n.textContent = 'El móvil no está enviando la orientación (puede que no tenga brújula o que el navegador no la deje usar). Si la tiene, muévelo en forma de ocho para calibrarla.')); } }, 4000);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-cmp-on]')) cmpStart(); }, true);   // en captura: el informe para la propagación de algunos clics

/* ---------------- Tu posición en el mapa principal (versión 39) ---------------- */
const YOU = { marker: null, circle: null, watch: null, last: null };
function youIcon() { return L.divIcon({ className: '', html: '<div class="you-dot"><i></i></div>', iconSize: [22, 22], iconAnchor: [11, 11] }); }
function youShow(lat, lon, acc) {
  const map = state.map;
  if (!map) return;
  YOU.last = { lat, lon, acc };
  if (!YOU.marker) {
    YOU.circle = L.circle([lat, lon], { radius: acc || 30, color: '#1E88E5', weight: 1, fillColor: '#1E88E5', fillOpacity: 0.12, interactive: false }).addTo(map);
    YOU.marker = L.marker([lat, lon], { icon: youIcon(), zIndexOffset: 500, title: 'Estás aquí' }).addTo(map);
    YOU.marker.bindPopup(() => `<b>Estás aquí</b><br><small>± ${Math.round(YOU.last?.acc || 0)} m</small><br><button type="button" class="btn primary btn-sm" data-use-you>Elegir este punto</button>`);
    YOU.marker.on('popupopen', (e) => { const b = e.popup.getElement()?.querySelector('[data-use-you]'); if (b) b.onclick = () => { setPoint(YOU.last.lat, YOU.last.lon, true); map.closePopup(); }; });
  } else {
    YOU.marker.setLatLng([lat, lon]); YOU.circle.setLatLng([lat, lon]).setRadius(acc || 30);
  }
}
function youWatch() {
  if (YOU.watch != null || !navigator.geolocation) return;
  YOU.watch = navigator.geolocation.watchPosition(
    (p) => youShow(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
    () => { /* sin permiso o sin señal: no se muestra */ },
    { enableHighAccuracy: true, maximumAge: 20000, timeout: 30000 });
}
function youStop() { if (YOU.watch != null) { navigator.geolocation.clearWatch(YOU.watch); YOU.watch = null; } }
/** Botón en el mapa para centrar en tu posición */
function youControl() {
  if (!state.map || YOU.ctl) return;
  const C = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const b = L.DomUtil.create('button', 'you-ctl leaflet-bar');
      b.type = 'button'; b.title = 'Mostrar dónde estoy'; b.setAttribute('aria-label', 'Mostrar dónde estoy'); b.innerHTML = '◎';
      L.DomEvent.disableClickPropagation(b);
      b.onclick = () => {
        youWatch();
        if (YOU.last) { state.map.setView([YOU.last.lat, YOU.last.lon], Math.max(state.map.getZoom(), 14)); YOU.marker?.openPopup(); return; }
        toast('Buscando tu posición…');
        navigator.geolocation?.getCurrentPosition((p) => { youShow(p.coords.latitude, p.coords.longitude, p.coords.accuracy); state.map.setView([p.coords.latitude, p.coords.longitude], 15); YOU.marker?.openPopup(); },
          (err) => toast(err.code === 1 ? 'Permiso de ubicación denegado. Actívalo en el navegador.' : 'No se pudo obtener la posición.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
      };
      return b;
    },
  });
  YOU.ctl = new C().addTo(state.map);
  // Si ya diste permiso de ubicación, el punto azul sale solo (sin preguntar)
  try { navigator.permissions?.query({ name: 'geolocation' }).then((r) => { if (r.state === 'granted') youWatch(); }); } catch { /* nada */ }
  document.addEventListener('visibilitychange', () => { if (document.hidden) youStop(); else if (YOU.marker) youWatch(); });
}
