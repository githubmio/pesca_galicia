/* =========================================================================
   Pesca Galicia — actividad.js
   -------------------------------------------------------------------------
   Calendario de actividad: puntúa de 0 a 100 cada hora del día elegido y
   del día siguiente combinando seis factores, y saca las mejores franjas
   de 2 horas de cada día con el porqué.

     Marea     movimiento del agua (curva entre pleamar y bajamar),
               fase (llenante, vaciante, repuntes) y coeficiente
     Oleaje    altura y periodo, con los rangos ideales de lubina.js
     Luz       alba y ocaso; noche; pleno día (algo mejor si está cubierto)
     Presión   tendencia en las 6 h previas (escenarios de lubina.js)
     Viento    fuerza, rachas y si entra de mar, lateral o de tierra
     Solunar   periodos mayores (tránsitos de la luna) y menores (salida
               y puesta), más fuertes cerca de luna nueva y llena

   Todo lo que es "criterio" (pesos y tablas) está en ACTIVIDAD, arriba,
   para poder retocarlo sin tocar el resto. Depende de app.js y lubina.js.
   ========================================================================= */
'use strict';

const ACTIVIDAD = {
  version: '14',

  /* Peso de cada factor (se reparten solos si falta alguno). Suman 1. */
  weights: { marea: 0.30, oleaje: 0.20, luz: 0.20, presion: 0.12, viento: 0.10, solunar: 0.08 },

  labels: { marea: 'Marea', oleaje: 'Oleaje', luz: 'Luz', presion: 'Presión', viento: 'Viento', solunar: 'Solunar' },

  /* Niveles de actividad por puntuación */
  levels: [
    { min: 80, key: 'vhigh', name: 'Muy alta' },
    { min: 68, key: 'high', name: 'Alta' },
    { min: 55, key: 'mid', name: 'Media' },
    { min: 40, key: 'low', name: 'Baja' },
    { min: -Infinity, key: 'vlow', name: 'Muy baja' },
  ],

  windowHours: 2,       // duración de cada franja
  maxWindows: 3,        // franjas por día
  minSecondary: 50,     // puntuación mínima para dar una 2.ª o 3.ª franja

  /* Seguridad: por encima de esto la hora no se recomienda (puntuación máx. 20) */
  safety: { waveM: 3.5, gustKmh: 70, cap: 20 },

  /* ---------- Oleaje: altura (m) y periodo (s) ---------- */
  waveScore(h, T) {
    if (h == null || isNaN(h)) return null;
    const hs = h < 0.3 ? 0.25 : h < 0.6 ? 0.45 : h < 0.8 ? 0.75 : h <= 1.8 ? 1 : h <= 2.5 ? 0.65 : h <= 3.5 ? 0.35 : 0.05;
    const ps = T == null || isNaN(T) ? 0.85 : T < 5 ? 0.75 : T <= 9 ? 1 : T <= 12 ? 0.85 : T <= 15 ? 0.65 : 0.45;
    return hs * (0.75 + 0.25 * ps);
  },

  /* ---------- Viento: km/h y relación con la costa (on = de mar, lat = lateral, off = de tierra) ---------- */
  windScore(v, g, rel) {
    if (v == null || isNaN(v)) return null;
    let s;
    if (v < 5) s = 0.55;                                            // calma: agua clara y plana
    else if (v < 15) s = 0.8;
    else if (v < 28) s = { on: 1, lat: 0.85, off: 0.75 }[rel];      // brisa de mar: espuma y alimento
    else if (v < 38) s = { on: 0.6, lat: 0.5, off: 0.45 }[rel];
    else if (v < 50) s = 0.25;
    else s = 0.08;
    if (g != null && g >= 60) s = Math.min(s, 0.15);
    return s;
  },

  /* ---------- Presión: escenario de LUBINA.pressure ---------- */
  pressureScore: { falling: 1, lowStable: 0.8, normal: 0.6, highStable: 0.5, highNew: 0.4, rising: 0.25 },
  pressureShort: {
    falling: 'Bajando', lowStable: 'Muy baja y estable', normal: 'Estable',
    highStable: 'Alta y estable', highNew: 'Alta (anticiclón reciente)', rising: 'Subiendo rápido',
  },

  /* ---------- Luz ---------- */
  light: { night: 0.62, dayClear: 0.3, dayOvercastBonus: 0.25, twilightSigmaMin: 60 },

  /* ---------- Marea ---------- */
  tide: {
    moveWeight: 0.55,     // parte de la nota que viene del movimiento del agua
    refCoef: 80,          // coeficiente con el que el movimiento vale 1
    calmBonus: 0.15,      // poca mar: de 2 h antes de la bajamar a 2 h después de la pleamar
    bigLowFactor: 0.5,    // mucha mar: se castiga ±1,5 h alrededor de la bajamar
  },

  /* ---------- Solunar ---------- */
  solunar: { majorSigmaMin: 50, minorSigmaMin: 30, minorWeight: 0.6 },

  /* ---------- Temperatura del agua (multiplica la nota del día) ---------- */
  tempFactor: { good: 1, fair: 0.93, bad: 0.82 },
};

/* ---------------------------------------------------------------------- */
/* 1. DESCARGA: datos del día elegido y del siguiente                     */
/* ---------------------------------------------------------------------- */

/**
 * Descarga lo necesario para puntuar el día elegido (D) y el siguiente (D+1)
 * sin tocar los datos que usan los demás bloques del informe.
 * @param marineP promesa de findMarinePoint (para usar el mismo punto de mar)
 */
async function fetchActivityData(q, marineP, port, s) {
  const D = q.date, D1 = addDays(D, 1);
  const errors = [];

  const fcP = (async () => {
    const url = `${CONFIG.forecastURL}?` + qs({
      latitude: q.lat, longitude: q.lon,
      hourly: 'pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,precipitation',
      wind_speed_unit: 'kmh', timezone: CONFIG.tz, start_date: addDays(D, -3), end_date: D1,
    });
    return (await fetchJSON(url)).hourly;
  })();

  const marP = (async () => {
    const m = await marineP;
    if (!m?.hourly) return null;
    const pt = m.queried || { lat: q.lat, lon: q.lon };
    const vars = 'wave_height,wave_period,wave_direction,swell_wave_height,swell_wave_period,sea_surface_temperature';
    try {
      return (await fetchMarine([pt], D, vars, { start: D, end: D1 }))[0].hourly;
    } catch (e) {
      // El modelo de oleaje no llega tan lejos: al menos el día elegido
      errors.push('El oleaje del día siguiente aún no está disponible.');
      return (await fetchMarine([pt], D, vars))[0].hourly;
    }
  })();

  // Mareas pedidas para D+1: la fuente devuelve de D a D+2
  const tidesP = fetchTides(q.lat, q.lon, D1, s, port);

  const [fc, mar, td] = await Promise.allSettled([fcP, marP, tidesP]);
  if (fc.status === 'rejected') errors.push('No se pudo descargar el viento y la presión del día siguiente.');
  if (mar.status === 'rejected') errors.push('No se pudo descargar el oleaje del día siguiente.');
  if (td.status === 'rejected') errors.push('No se pudieron obtener las mareas del día siguiente.');
  return {
    v: 1,
    dates: [D, D1],
    forecast: fc.status === 'fulfilled' ? fc.value : null,
    marine: mar.status === 'fulfilled' ? mar.value : null,
    tides: td.status === 'fulfilled' ? { source: td.value.source, offsetMin: td.value.offsetMin, extremes: td.value.extremes } : null,
    errors,
  };
}

/* ---------------------------------------------------------------------- */
/* 2. PREPARACIÓN DE SERIES                                               */
/* ---------------------------------------------------------------------- */
const actGauss = (dtMs, sigmaMin) => Math.exp(-0.5 * (dtMs / (sigmaMin * 60000)) ** 2);
const actClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const actOrd = (n) => `${n}.ª`;

/** Series unificadas a partir de d.activity (v14) o, si no existe (previsiones antiguas), de los datos del día */
function activitySeries(q, d) {
  const A = d.activity;
  const out = { fc: {}, mar: {}, pT: [], pP: [], extremes: [], days: [q.date, addDays(q.date, 1)], partial: !A };

  const index = (hourly, keys) => {
    const m = {};
    (hourly?.time || []).forEach((t, i) => { m[naiveMs(t)] = Object.fromEntries(keys.map((k) => [k, hourly[k]?.[i] ?? null])); });
    return m;
  };
  const fcKeys = ['wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'cloud_cover', 'precipitation', 'pressure_msl'];
  const marKeys = ['wave_height', 'wave_period', 'wave_direction', 'swell_wave_height', 'swell_wave_period', 'sea_surface_temperature'];

  // Viento y nubes: primero lo del día (lo mismo que enseña la tabla hora a hora), luego D+1
  Object.assign(out.fc, index(A?.forecast, fcKeys), index(d.forecast?.hourly, fcKeys));
  Object.assign(out.mar, index(A?.marine, marKeys), index(d.marine?.hourly, marKeys));

  // Presión: serie larga para la tendencia
  if (A?.forecast?.pressure_msl) {
    out.pT = A.forecast.time.map(naiveMs);
    out.pP = A.forecast.pressure_msl;
  } else if (d.pressure) {
    out.pT = d.pressure.t;
    out.pP = d.pressure.p;
  }

  // Mareas: las del bloque Mareas mandan; las de D+1 rellenan lo que falte
  const base = (d.tides?.extremes || []).map((e) => ({ ...e }));
  const extra = (A?.tides?.extremes || []).map((e) => ({ ...e, coef: e.coef ?? null }));
  const merged = [...base];
  extra.forEach((e) => {
    if (!merged.some((m) => m.type === e.type && Math.abs(m.t - e.t) < 3 * H)) merged.push(e);
  });
  merged.sort((a, b) => a.t - b.t);
  // Quita extremos del mismo tipo seguidos (mezcla de fuentes)
  out.extremes = merged.filter((e, i) => i === 0 || e.type !== merged[i - 1].type);
  if (out.extremes.length) addCoefficients({ extremes: out.extremes }, d.port?.springRange || 3.4);
  out.tideSource = d.tides?.source || A?.tides?.source || null;
  return out;
}

/** Sol y luna de los dos días (SunCalc, sin red) */
function activityAstro(q, days) {
  const astro = { sun: {}, phase: {}, majors: [], minors: [] };
  if (typeof SunCalc === 'undefined') return astro;
  const nv = (dt) => (dt instanceof Date && !isNaN(dt) ? toNaive(dt) : null);
  days.forEach((ymd) => {
    const noon = naiveToDate(naiveMs(`${ymd}T12:00`));
    const st = SunCalc.getTimes(noon, q.lat, q.lon);
    astro.sun[ymd] = { sunrise: nv(st.sunrise), sunset: nv(st.sunset), dawn: nv(st.dawn), dusk: nv(st.dusk) };
    const ill = SunCalc.getMoonIllumination(noon);
    astro.phase[ymd] = { phase: ill.phase, fraction: ill.fraction, k: Math.abs(Math.cos(2 * Math.PI * ill.phase)), info: PHASES.find((p) => ill.phase < p.max) };
  });
  // Tránsitos (mayores) y salida/puesta (menores) desde el día anterior hasta el posterior
  const t0 = naiveMs(`${addDays(days[0], -1)}T00:00`), t1 = naiveMs(`${addDays(days[1], 2)}T00:00`);
  const step = 5 * 60000;
  let prev2 = null, prev1 = null;
  for (let t = t0; t <= t1; t += step) {
    const alt = SunCalc.getMoonPosition(naiveToDate(t), q.lat, q.lon).altitude;
    if (prev2 != null) {
      if (prev1.a > prev2.a && prev1.a >= alt) astro.majors.push({ t: prev1.t, kind: 'alta' });
      if (prev1.a < prev2.a && prev1.a <= alt) astro.majors.push({ t: prev1.t, kind: 'baja' });
    }
    prev2 = prev1; prev1 = { t, a: alt };
  }
  for (let i = -1; i <= 2; i++) {
    const ymd = addDays(days[0], i);
    const mt = SunCalc.getMoonTimes(naiveToDate(naiveMs(`${ymd}T00:00`)), q.lat, q.lon, false);
    if (mt.rise) astro.minors.push({ t: nv(mt.rise), kind: 'sale' });
    if (mt.set) astro.minors.push({ t: nv(mt.set), kind: 'se pone' });
  }
  return astro;
}

/* ---------------------------------------------------------------------- */
/* 3. FACTORES                                                            */
/* ---------------------------------------------------------------------- */

function factorTide(ex, t, waveH) {
  const C = ACTIVIDAD.tide;
  const i = ex.findIndex((e, k) => e.t <= t && ex[k + 1] && ex[k + 1].t > t);
  if (i < 0) return null;
  const e1 = ex[i], e2 = ex[i + 1];
  const f = (t - e1.t) / (e2.t - e1.t);
  const rising = e1.type === 'low';
  const coef = e2.coef ?? e1.coef ?? null;
  const amp = actClamp((coef ?? 70) / C.refCoef, 0.5, 1.25);
  const move = Math.min(1, Math.sin(Math.PI * f) * amp);
  const since = t - e1.t, toNext = e2.t - t;

  let phase;
  if (rising) phase = toNext <= H ? 0.85 : f < 0.5 ? 1 : 0.8;          // llenante: las primeras horas, lo mejor
  else phase = since <= H ? 0.8 : toNext <= H ? 0.5 : f < 0.5 ? 0.65 : 0.5;
  let s = C.moveWeight * move + (1 - C.moveWeight) * phase;

  let note = '';
  const cuts = typeof LUBINA !== 'undefined' ? LUBINA.waveCuts : { calm: 0.7, high: 2.0 };
  if (waveH != null && waveH >= cuts.high) {
    const low = rising ? e1 : e2;
    if (Math.abs(t - low.t) <= 1.5 * H) { s *= C.bigLowFactor; note = 'mucha mar: evita la bajamar'; }
  } else if (waveH != null && waveH < cuts.calm) {
    if (rising || since <= 2 * H || toNext <= 2 * H) { s = Math.min(1, s + C.calmBonus); note = 'poca mar: buena ventana de marea'; }
  }

  const hm = (x) => naiveHM(x);
  let txt;
  if (since <= 45 * 60000) txt = `Repunte de ${e1.type === 'high' ? 'pleamar' : 'bajamar'} (${hm(e1.t)})`;
  else if (toNext <= 45 * 60000) txt = `Repunte de ${e2.type === 'high' ? 'pleamar' : 'bajamar'} (${hm(e2.t)})`;
  else txt = `${rising ? 'Llenante' : 'Vaciante'}, ${actOrd(Math.floor(since / H) + 1)} hora`;
  if (coef != null) txt += ` · coef. ${coef}`;
  if (note) txt += ` · ${note}`;
  return { s, txt, rising, move, coef, icon: since <= 45 * 60000 || toNext <= 45 * 60000 ? '≈' : rising ? '▲' : '▼' };
}

function factorWaves(m) {
  if (!m || m.wave_height == null) return null;
  const s = ACTIVIDAD.waveScore(m.wave_height, m.wave_period);
  return { s, txt: `Ola ${fmtNum(m.wave_height, 1)} m · ${fmtNum(m.wave_period)} s`, h: m.wave_height };
}

function factorWind(f, coastDeg, fPrev) {
  if (!f || f.wind_speed_10m == null) return null;
  const v = f.wind_speed_10m, g = f.wind_gusts_10m, dir = f.wind_direction_10m;
  const a = dir == null ? 90 : angDiff(dir, coastDeg);
  const rel = a < 60 ? 'on' : a > 120 ? 'off' : 'lat';
  const s = ACTIVIDAD.windScore(v, g, rel);
  const relTxt = { on: 'de mar', lat: 'lateral', off: 'de tierra' }[rel];
  let txt = `${compass(dir)} ${fmtNum(v)} km/h, ${relTxt}${g != null && g >= 45 ? ` · rachas ${fmtNum(g)}` : ''}`;
  if (fPrev?.wind_direction_10m != null && dir != null && v >= 10 && angDiff(dir, fPrev.wind_direction_10m) >= 60) {
    txt += ` · rolada desde el ${compass(fPrev.wind_direction_10m)}`;
  }
  return { s, txt, v, g, dir };
}

function factorLight(t, sun, cloud) {
  if (!sun || sun.sunrise == null) return null;
  const L = ACTIVIDAD.light;
  const tw = Math.max(actGauss(t - sun.sunrise, L.twilightSigmaMin), actGauss(t - sun.sunset, L.twilightSigmaMin));
  const night = (sun.dawn != null && t < sun.dawn) || (sun.dusk != null && t > sun.dusk);
  const base = night ? L.night : L.dayClear + L.dayOvercastBonus * ((cloud ?? 0) / 100);
  const s = Math.max(base, tw);
  let txt, icon;
  if (Math.abs(t - sun.sunrise) <= 90 * 60000) { txt = `Amanecer (${naiveHM(sun.sunrise)})`; icon = '🌅'; }
  else if (Math.abs(t - sun.sunset) <= 90 * 60000) { txt = `Atardecer (${naiveHM(sun.sunset)})`; icon = '🌇'; }
  else if (night) { txt = 'Noche'; icon = '🌙'; }
  else { txt = (cloud ?? 0) >= 70 ? 'Pleno día, cubierto' : 'Pleno día'; icon = (cloud ?? 0) >= 70 ? '☁️' : '☀️'; }
  return { s, txt, icon, night };
}

function factorPressure(pT, pP, t) {
  if (typeof LUBINA === 'undefined' || !pT.length) return null;
  const P = LUBINA.pressure(pT, pP, t);
  if (!P) return null;
  const sign = P.d6 > 0 ? '+' : P.d6 < 0 ? '−' : '';
  return { s: ACTIVIDAD.pressureScore[P.key] ?? 0.6, key: P.key, txt: `${ACTIVIDAD.pressureShort[P.key]} (${sign}${fmtNum(Math.abs(P.d6), 1)} hPa en 6 h)` };
}

function factorSolunar(t, astro, phaseK) {
  if (!astro.majors.length && !astro.minors.length) return null;
  const C = ACTIVIDAD.solunar;
  let best = { v: 0, ev: null, major: false };
  astro.majors.forEach((e) => { const v = actGauss(t - e.t, C.majorSigmaMin); if (v > best.v) best = { v, ev: e, major: true }; });
  astro.minors.forEach((e) => { const v = C.minorWeight * actGauss(t - e.t, C.minorSigmaMin); if (v > best.v) best = { v, ev: e, major: false }; });
  const s = best.v * (0.6 + 0.4 * (phaseK ?? 0.5));
  let txt = 'Fuera de periodos solunares', mark = '';
  if (best.ev && Math.abs(t - best.ev.t) <= (best.major ? 75 : 45) * 60000) {
    txt = best.major
      ? `Periodo mayor (luna ${best.ev.kind === 'alta' ? 'en lo más alto' : 'en lo más bajo'} a las ${naiveHM(best.ev.t)})`
      : `Periodo menor (la luna ${best.ev.kind} a las ${naiveHM(best.ev.t)})`;
    mark = best.major ? '●' : '○';
  }
  return { s, txt, mark };
}

/* ---------------------------------------------------------------------- */
/* 4. CÁLCULO                                                             */
/* ---------------------------------------------------------------------- */
const activityLevel = (score) => ACTIVIDAD.levels.find((l) => score >= l.min);

/**
 * @param opts.nowNaive  hora actual (ms naive). Las horas ya pasadas de hoy
 *                       se muestran pero no entran en las mejores franjas.
 */
function computeActivity(q, d, opts = {}) {
  const S = activitySeries(q, d);
  const astro = activityAstro(q, S.days);
  const coast = coastFacing(q.lat, q.lon);
  const W = ACTIVIDAD.weights;
  const now = opts.nowNaive ?? null;

  const days = S.days.map((ymd) => {
    const dayStart = naiveMs(`${ymd}T00:00`);
    const sun = astro.sun[ymd];
    const ph = astro.phase[ymd];
    const ssts = [];
    for (let h = 0; h < 24; h++) { const m = S.mar[dayStart + h * H]; if (m?.sea_surface_temperature != null) ssts.push(m.sea_surface_temperature); }
    const sstAvg = ssts.length ? ssts.reduce((a, b) => a + b, 0) / ssts.length : null;
    const T = typeof LUBINA !== 'undefined' ? LUBINA.temperature(sstAvg) : null;
    const tMult = T ? ACTIVIDAD.tempFactor[T.level] ?? 1 : 1;

    const hours = [];
    for (let h = 0; h < 24; h++) {
      const t = dayStart + h * H, mid = t + 30 * 60000;
      const fc = S.fc[t], mar = S.mar[t];
      const f = {
        marea: S.extremes.length ? factorTide(S.extremes, mid, mar?.wave_height) : null,
        oleaje: factorWaves(mar),
        luz: factorLight(mid, sun, fc?.cloud_cover),
        presion: factorPressure(S.pT, S.pP, t),
        viento: factorWind(fc, coast.deg, S.fc[t - 3 * H]),
        solunar: factorSolunar(mid, astro, ph?.k),
      };
      // Sin viento ni oleaje no hay previsión real para esa hora
      const hasData = f.viento || f.oleaje;
      let sum = 0, wsum = 0;
      Object.keys(W).forEach((k) => { if (f[k]) { sum += W[k] * f[k].s; wsum += W[k]; } });
      let score = hasData && wsum ? Math.round(100 * (sum / wsum) * tMult) : null;
      const danger = (mar?.wave_height ?? 0) >= ACTIVIDAD.safety.waveM || (fc?.wind_gusts_10m ?? 0) >= ACTIVIDAD.safety.gustKmh;
      if (score != null && danger) score = Math.min(score, ACTIVIDAD.safety.cap);
      hours.push({
        t, h, hh: pad2(h), score, level: score != null ? activityLevel(score) : null, f, danger,
        past: now != null && t + H <= now,
        missing: Object.keys(W).filter((k) => !f[k]),
      });
    }

    // Franjas de 2 h (sin horas pasadas ni sin datos)
    const wh = ACTIVIDAD.windowHours;
    const cand = [];
    for (let h = 0; h + wh <= 24; h++) {
      const hs = hours.slice(h, h + wh);
      if (hs.some((x) => x.score == null || x.past)) continue;
      cand.push({ start: h, end: h + wh, score: Math.round(hs.reduce((a, x) => a + x.score, 0) / wh), hours: hs });
    }
    const pick = (list, n, minScore) => {
      const out = [];
      [...list].sort((a, b) => b.score - a.score || a.start - b.start).forEach((c) => {
        if (out.length >= n) return;
        if (out.length && c.score < minScore) return;
        if (out.some((o) => c.start < o.end && o.start < c.end)) return;
        out.push(c);
      });
      return out;
    };
    const windows = pick(cand, ACTIVIDAD.maxWindows, ACTIVIDAD.minSecondary).map((w) => ({ ...w, level: activityLevel(w.score) }));
    // Si la mejor es de noche, también la mejor con luz (alba a ocaso)
    const isNight = (w) => w.hours.some((x) => x.f.luz?.night);
    let lightWindow = null;
    if (windows[0] && isNight(windows[0])) {
      lightWindow = pick(cand.filter((c) => !isNight(c)), 1, 0)[0] || null;
      if (lightWindow) lightWindow.level = activityLevel(lightWindow.score);
    }
    const valid = hours.filter((x) => x.score != null && !x.past).map((x) => x.score).sort((a, b) => b - a);
    const dayScore = valid.length ? Math.round(valid.slice(0, 4).reduce((a, b) => a + b, 0) / Math.min(4, valid.length)) : null;

    // Mejor franja dentro del horario elegido (solo el día consultado)
    let inRange = null;
    if (ymd === q.date) {
      const r = cand.filter((c) => c.start >= q.from && c.end <= q.to);
      inRange = r.length ? pick(r, 1, 0)[0] : null;
      if (inRange) inRange.level = activityLevel(inRange.score);
    }

    const coefs = S.extremes.filter((e) => naiveYMD(e.t) === ymd && e.coef != null).map((e) => e.coef);
    return {
      date: ymd, hours, windows, lightWindow, inRange, dayScore, dayLevel: dayScore != null ? activityLevel(dayScore) : null,
      sun, phase: ph, sstAvg, temp: T, tMult, coefMax: coefs.length ? Math.max(...coefs) : null,
      hasData: hours.some((x) => x.score != null),
    };
  });

  return { days, coast, weights: W, partial: S.partial, tideSource: S.tideSource, errors: d.activity?.errors || [] };
}

/** Explica por qué un día es mejor que el otro, comparando sus mejores franjas factor a factor */
function compareActivityDays(A, B) {
  if (!A.windows.length || !B.windows.length) return null;
  const [best, worst] = A.dayScore >= B.dayScore ? [A, B] : [B, A];
  const name = (x) => fmtDayLong(x.date).split(',')[0];
  const diff = Math.abs(A.dayScore - B.dayScore);
  const wA = best.windows[0], wB = worst.windows[0];
  const W = ACTIVIDAD.weights;
  const avg = (w, k) => { const v = w.hours.map((x) => x.f[k]?.s).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const factors = Object.keys(W).map((k) => {
    const a = avg(wA, k), b = avg(wB, k);
    return a == null || b == null ? null : { k, d: W[k] * (a - b), ta: wA.hours[0].f[k]?.txt, tb: wB.hours[0].f[k]?.txt };
  }).filter(Boolean).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  const pros = factors.filter((x) => x.d >= 0.02).slice(0, 3);
  const cons = factors.filter((x) => x.d <= -0.02).slice(0, 2);

  let head;
  if (diff < 4) head = `Los dos días están muy parejos (${A.dayScore} y ${B.dayScore} puntos). Elige por comodidad o por la franja que te venga mejor.`;
  else head = `El <b>${name(best)}</b> pinta mejor que el ${name(worst)} (${best.dayScore} frente a ${worst.dayScore} puntos).`;
  const line = (x, flip) => `<li><b>${ACTIVIDAD.labels[x.k]}:</b> ${esc(flip ? x.tb : x.ta)} <small>frente a</small> ${esc(flip ? x.ta : x.tb)}</li>`;
  const extra = [];
  if (best.coefMax != null && worst.coefMax != null && Math.abs(best.coefMax - worst.coefMax) >= 8) {
    extra.push(`Mareas ${best.coefMax > worst.coefMax ? 'más vivas' : 'más muertas'} (coef. máx. ${best.coefMax} frente a ${worst.coefMax}).`);
  }
  return {
    better: best.date,
    html: `<p>${head}</p>
      ${pros.length ? `<p class="act-why-t">A favor de las mejores horas del ${name(best)}:</p><ul class="act-why">${pros.map((x) => line(x, false)).join('')}</ul>` : ''}
      ${cons.length && diff >= 4 ? `<p class="act-why-t">Lo que tiene mejor el ${name(worst)}:</p><ul class="act-why">${cons.map((x) => line(x, true)).join('')}</ul>` : ''}
      ${extra.length ? `<p class="note">${extra.join(' ')}</p>` : ''}`,
  };
}

/* ---------------------------------------------------------------------- */
/* 5. BLOQUE DEL INFORME                                                  */
/* ---------------------------------------------------------------------- */
const actDayName = (ymd) => fmtDayLong(ymd).replace(/^./, (c) => c.toUpperCase());
const actRange = (w) => `${pad2(w.start)}:00–${pad2(w.end % 24)}:00`;
const actBadge = (score, level) => (score == null ? '<span class="act-badge lv-none">–</span>'
  : `<span class="act-badge lv-${level.key}">${score} · ${level.name}</span>`);

function blockActividad(q, d) {
  const mode = state.lastRender?.mode;
  const now = mode === 'archive' ? null : toNaive(new Date());
  const A = computeActivity(q, d, { nowNaive: now });
  const [D0, D1] = A.days;
  const head = '<h2>Calendario de actividad <span class="src">Cálculo propio · orientativo</span></h2>';
  if (!D0.hasData) return `<section class="block">${head}<div class="block-inner"><p class="note warn">No hay datos suficientes para puntuar las horas.</p></div></section>`;

  // Resumen: mejor franja de cada día
  const sumRows = A.days.map((day) => {
    if (!day.hasData) return `<tr><th scope="row">${esc(actDayName(day.date))}</th><td colspan="2" class="note">${A.partial ? 'Previsión guardada con una versión anterior: vuelve a consultar.' : 'Sin previsión todavía para este día.'}</td></tr>`;
    if (!day.windows.length) return `<tr><th scope="row">${esc(actDayName(day.date))}</th><td colspan="2" class="note">No quedan horas por delante.</td></tr>`;
    const [w, ...more] = day.windows;
    const rest = more.filter((r) => !day.lightWindow || r.start !== day.lightWindow.start);
    const night = w.hours.some((x) => x.f.luz?.night) ? ' 🌙' : '';
    const lw = day.lightWindow;
    return `<tr>
      <th scope="row">${esc(actDayName(day.date))}</th>
      <td><b class="act-when">${actRange(w)}</b>${night}${lw ? `<small class="act-light">Con luz: <b>${actRange(lw)}</b> ${actBadge(lw.score, lw.level)}</small>` : ''}${rest.length ? `<small class="act-alt">También: ${rest.map((r) => `${actRange(r)} (${r.score})`).join(' · ')}</small>` : ''}</td>
      <td>${actBadge(w.score, w.level)}</td>
    </tr>`;
  }).join('');

  const inR = D0.inRange;
  const rangeTxt = `${pad2(q.from)}:00–${pad2(q.to)}:00`;
  const inRangeHtml = inR
    ? `<p class="act-inrange">En tu horario (${rangeTxt}) lo mejor es <b>${actRange(inR)}</b> ${actBadge(inR.score, inR.level)}</p>`
    : q.to - q.from >= ACTIVIDAD.windowHours ? '' : `<p class="note">Tu horario es más corto que una franja de ${ACTIVIDAD.windowHours} h.</p>`;

  const cmp = D1.hasData ? compareActivityDays(D0, D1) : null;

  const days = A.days.filter((x) => x.hasData).map((day) => activityDayHtml(q, day)).join('');

  const notes = [];
  if (A.errors.length) notes.push(...A.errors);
  if (!A.tideSource) notes.push('Sin mareas: la puntuación no tiene en cuenta la marea.');

  const W = A.weights;
  const weightsTxt = Object.keys(W).map((k) => `${ACTIVIDAD.labels[k]} ${Math.round(W[k] * 100)} %`).join(' · ');

  return `
  <section class="block">
    ${head}
    <div class="block-inner act">
      <table class="act-sum">
        <thead><tr><th>Día</th><th>Mejor franja</th><th>Actividad estimada</th></tr></thead>
        <tbody>${sumRows}</tbody>
      </table>
      ${inRangeHtml}
      ${cmp ? `<div class="act-cmp">${cmp.html}</div>` : ''}
      ${days}
      ${notes.length ? `<p class="note warn">${notes.map(esc).join('<br>')}</p>` : ''}
      <details class="act-how">
        <summary>Cómo se calcula y qué favorece la alimentación</summary>
        <p>Cada hora recibe una nota de 0 a 100 que combina seis factores con estos pesos: <b>${weightsTxt}</b>. La temperatura del agua multiplica la nota del día (algo menos si está fuera del rango de la lubina) y con ola de ${fmtNum(ACTIVIDAD.safety.waveM, 1)} m o más, o rachas de ${ACTIVIDAD.safety.gustKmh} km/h, la hora queda como máximo en ${ACTIVIDAD.safety.cap} puntos por seguridad.</p>
        <ul>
          <li><b>Marea:</b> el agua en movimiento arrastra alimento y activa a los peces. Puntúa más la mitad de la marea, cuando más corre el agua, y las primeras horas de llenante, cuando la lubina entra a comer a la orilla. Las mareas vivas (coeficiente alto) mueven más agua. Con poca mar se premia la ventana de 2 h antes de la bajamar a 2 h después de la pleamar; con mucha mar se castiga la bajamar por las corrientes.</li>
          <li><b>Oleaje:</b> entre 0,8 y 1,8 m con periodo de 5 a 9 s se forman espumas y aguas oxigenadas donde la lubina caza a cubierto. Mar plana deja el agua clara y la vuelve desconfiada; mar grande la hace impracticable.</li>
          <li><b>Luz:</b> el alba y el ocaso son las horas de caza por excelencia; de noche sigue activa; a pleno sol y con agua clara se retira, algo menos si el cielo está cubierto.</li>
          <li><b>Presión:</b> una bajada antes de un temporal suele traer un frenesí alimenticio; una subida rápida, el peor escenario (ver el bloque Lubina).</li>
          <li><b>Viento:</b> una brisa de mar de 15 a 28 km/h levanta espuma y empuja el alimento hacia la orilla; el viento de tierra alisa el agua; por encima de 38 km/h cuesta pescar y es peligroso.</li>
          <li><b>Solunar:</b> periodos mayores (luna en lo más alto o más bajo, ●) y menores (salida y puesta, ○), más marcados con luna nueva o llena. Es la teoría con menos respaldo, por eso pesa poco.</li>
        </ul>
        <p class="note">La orientación de la costa (viento de mar o de tierra) es aproximada para la zona: ${esc(A.coast.name)}. Dentro de las rías el oleaje real es menor que el del modelo. Pesos y tablas editables en <code>actividad.js</code>.</p>
      </details>
    </div>
  </section>`;
}

function activityDayHtml(q, day) {
  const isQ = day.date === q.date;
  const best = new Set(day.windows.flatMap((w) => w.hours.map((x) => x.h)));
  const cell = (x, inner, cls = '') => `<td class="${cls}${x.past ? ' act-past' : ''}${isQ && x.h >= q.from && x.h < q.to ? ' act-range' : ''}">${inner}</td>`;
  const hrs = day.hours;
  const rows = [
    `<tr><th scope="row">Hora</th>${hrs.map((x) => `<th scope="col" class="${best.has(x.h) ? 'act-best' : ''}">${x.hh}h</th>`).join('')}</tr>`,
    `<tr><th scope="row">Actividad</th>${hrs.map((x) => cell(x, x.score == null ? '–' : `${x.danger ? '⚠' : ''}${x.score}`, `act-score lv-${x.level ? x.level.key : 'none'}`)).join('')}</tr>`,
    `<tr><th scope="row">Marea</th>${hrs.map((x) => cell(x, x.f.marea ? `<span class="act-tide ${x.f.marea.rising ? 'up' : 'down'}">${x.f.marea.icon}</span>` : '–')).join('')}</tr>`,
    `<tr><th scope="row">Ola m</th>${hrs.map((x) => cell(x, x.f.oleaje ? fmtNum(x.f.oleaje.h, 1) : '–')).join('')}</tr>`,
    `<tr><th scope="row">Viento</th>${hrs.map((x) => cell(x, x.f.viento ? `${arrow(x.f.viento.dir)}<span class="dir-txt">${fmtNum(x.f.viento.v)}</span>` : '–')).join('')}</tr>`,
    `<tr><th scope="row">Luz</th>${hrs.map((x) => cell(x, x.f.luz ? x.f.luz.icon : '–')).join('')}</tr>`,
    `<tr><th scope="row">Solunar</th>${hrs.map((x) => cell(x, x.f.solunar?.mark || '')).join('')}</tr>`,
  ];

  const why = day.windows.map((w, i) => {
    const x = w.hours.reduce((a, b) => (b.score > a.score ? b : a));
    const items = Object.keys(ACTIVIDAD.weights).map((k) => {
      const f = x.f[k];
      if (!f) return null;
      const cls = f.s >= 0.75 ? 'ok' : f.s < 0.45 ? 'ko' : 'mid';
      return `<li class="${cls}"><b>${ACTIVIDAD.labels[k]}:</b> ${esc(f.txt)}</li>`;
    }).filter(Boolean).join('');
    return `<div class="act-win">
      <p class="act-win-h">${i === 0 ? 'Mejor franja' : `${i + 1}.ª franja`}: <b>${actRange(w)}</b> ${actBadge(w.score, w.level)}</p>
      <ul class="act-factors">${items}</ul>
    </div>`;
  }).join('');

  const ph = day.phase?.info;
  const meta = [
    day.sun?.sunrise != null ? `Amanecer ${naiveHM(day.sun.sunrise)} · atardecer ${naiveHM(day.sun.sunset)}` : null,
    ph ? `${ph.icon} ${ph.name} (${Math.round(day.phase.fraction * 100)} %)` : null,
    day.coefMax != null ? `Coef. máx. ${day.coefMax}` : null,
    day.sstAvg != null ? `Agua ${fmtNum(day.sstAvg, 1)} °C${day.tMult < 1 ? ' (resta)' : ''}` : null,
  ].filter(Boolean).join(' · ');

  return `
  <div class="act-day">
    <h3 class="act-day-h">${esc(actDayName(day.date))} ${day.dayScore != null ? actBadge(day.dayScore, day.dayLevel) : ''}</h3>
    <p class="note act-meta">${esc(meta)}</p>
    <div class="wg-scroll" tabindex="0" aria-label="Actividad hora a hora, desliza a los lados">
      <table class="wg act-tab"><tbody>${rows.join('')}</tbody></table>
    </div>
    <p class="note act-legend"><span class="lv-vhigh">Muy alta ≥80</span> <span class="lv-high">Alta 68–79</span> <span class="lv-mid">Media 55–67</span> <span class="lv-low">Baja 40–54</span> <span class="lv-vlow">Muy baja &lt;40</span>
      · ▲ sube · ▼ baja · ≈ repunte · ● periodo mayor · ○ menor${isQ ? ' · recuadro = tu horario' : ''}</p>
    ${why}
  </div>`;
}

/* ---------------------------------------------------------------------- */
/* 6. EXPORTACIÓN JSON                                                    */
/* ---------------------------------------------------------------------- */
function activityExport(q, d) {
  const A = computeActivity(q, d);
  const fx = (f) => Object.fromEntries(Object.keys(ACTIVIDAD.weights).map((k) => [k, f[k] ? { nota: Math.round(f[k].s * 100), texto: f[k].txt } : null]));
  const win = (w) => w && ({ desde: `${pad2(w.start)}:00`, hasta: `${pad2(w.end % 24)}:00`, puntuacion: w.score, nivel: w.level.name });
  return {
    pesos: A.weights,
    dias: A.days.map((day) => ({
      fecha: day.date,
      disponible: day.hasData,
      puntuacionDia: day.dayScore,
      nivelDia: day.dayLevel?.name ?? null,
      franjas: day.windows.map(win),
      mejorConLuz: win(day.lightWindow),
      mejorEnHorario: win(day.inRange),
      horas: day.hours.map((x) => ({ hora: `${x.hh}:00`, puntuacion: x.score, nivel: x.level?.name ?? null, peligro: x.danger, factores: fx(x.f) })),
    })),
  };
}
