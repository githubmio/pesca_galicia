/* ======================================================================
   Pesca Galicia — zona.js (versión 38)
   Pestaña «Mapa»:
     · Próximos días: previsión diaria de los 6 días siguientes al consultado
       (Open-Meteo; oleaje de Open-Meteo Marine si el punto es de mar).
     · Embalse de Belesar: % de agua embalsada (embalses.net) si el pesquero
       se llama «Portomarín» o está a 10 km o menos de Portomarín.
   ====================================================================== */
'use strict';

const ZONA = {
  version: '38',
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
