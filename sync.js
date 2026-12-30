/* =========================================================================
   Pesca Galicia — sync.js
   -------------------------------------------------------------------------
   1. Exportar previsiones a Google Drive (JSON) — botón "Exportar previsiones"
   2. Historial local (IndexedDB) sincronizado con la carpeta de Drive
      "Datos app pesca en Galicia" en los dos sentidos
   3. Pantalla "Análisis de previsiones pasadas": ver y comparar previsiones

   Si falta algún permiso o configuración (ID de cliente de Google, permiso
   de Drive denegado...), la app sigue funcionando y avisa con el mensaje
   "Exportación no configurada". La previsión queda guardada en el móvil y
   se sube sola en cuanto la exportación esté configurada.

   Depende de app.js (se carga después): state, $, esc, toast, fmtNum, ...
   ========================================================================= */
'use strict';

const PG_SYNC = { version: '36' };

const DRIVE = {
  folderName: 'Datos app pesca en Galicia',
  // drive.file: la app solo ve los ficheros y carpetas que ella misma crea
  scope: 'https://www.googleapis.com/auth/drive.file',
  api: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
  gisSrc: 'https://accounts.google.com/gsi/client',
};
const NOT_CONFIGURED = 'Exportación no configurada';
const SCHEMA = 'pesca-galicia/prevision';
const SCHEMA_VERSION = 1;
const MAX_COMPARE = 4;
const LS_SYNC = {
  token: 'pg.driveToken',      // sessionStorage: token de acceso (caduca en ~1 h)
  consent: 'pg.driveConsent',  // localStorage: el usuario ya dio permiso alguna vez
  folder: 'pg.driveFolder',    // localStorage: id de la carpeta en Drive
  lastSync: 'pg.lastSync',     // localStorage: hora de la última sincronización correcta
};

/** Error con tipo: noconfig | offline | login | notfound | error */
class SyncError extends Error {
  constructor(kind, msg) { super(msg || kind); this.kind = kind; }
}

const lsGet = (k, store = localStorage) => { try { return store.getItem(k); } catch { return null; } };
const lsSet = (k, v, store = localStorage) => { try { store.setItem(k, v); } catch { /* sin almacenamiento */ } };
const lsDel = (k, store = localStorage) => { try { store.removeItem(k); } catch { /* nada */ } };

/* ---------------------------------------------------------------------- */
/* 1. HISTORIAL LOCAL (IndexedDB)                                         */
/* Registro: { exportId, exportedAt, sourceKey, fileName, json,           */
/*             synced, driveId, deleted }                                 */
/* ---------------------------------------------------------------------- */
const IDB = { name: 'pesca-galicia', store: 'previsiones', db: null };

function idbOpen() {
  if (IDB.db) return Promise.resolve(IDB.db);
  return new Promise((res, rej) => {
    if (!('indexedDB' in window)) return rej(new Error('Este navegador no permite guardar el historial.'));
    const r = indexedDB.open(IDB.name, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(IDB.store)) db.createObjectStore(IDB.store, { keyPath: 'exportId' });
    };
    r.onsuccess = () => { IDB.db = r.result; res(IDB.db); };
    r.onerror = () => rej(r.error);
  });
}
async function idbTx(mode, fn) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction(IDB.store, mode);
    let out;
    const req = fn(tx.objectStore(IDB.store));
    if (req) req.onsuccess = () => { out = req.result; };
    tx.oncomplete = () => res(out);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
const histAll = () => idbTx('readonly', (st) => st.getAll()).then((a) => a || []);
const histPut = (rec) => idbTx('readwrite', (st) => st.put(rec));
const histDel = (id) => idbTx('readwrite', (st) => st.delete(id));

/* ---------------------------------------------------------------------- */
/* 2. CONSTRUCCIÓN DEL JSON                                               */
/* "resumen": lo que muestra la app, ya calculado y legible (para la otra */
/* app de análisis). "datos": los datos descargados, para volver a        */
/* dibujar el informe completo desde el historial.                        */
/* ---------------------------------------------------------------------- */
const rnd = (v, n = 1) => (v == null || isNaN(v) ? null : Math.round(Number(v) * 10 ** n) / 10 ** n);
const stripTags = (s) => String(s ?? '').replace(/<[^>]+>/g, '');
const newId = () => (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
/** «prevision <lugar> <dd-mm-aaaa> <hh>-<hh>h»: el pesquero guardado (o la posición), el día y las horas */
function exportBaseName(q) {
  const lugar = (spotNameFor(q) || `${q.lat.toFixed(4)} ${q.lon.toFixed(4)}`).replace(/[\\/:*?"<>|#%&']+/g, ' ').replace(/\s+/g, ' ').trim();
  const [yy, mm, dd] = q.date.split('-');
  return `prevision ${lugar} ${dd}-${mm}-${yy} ${pad2(q.from)}-${pad2(q.to)}h`;
}
/**
 * Cada consulta se guarda sola en el historial del móvil (sin subirla a Drive ni mostrarla
 * en «Análisis»): así «Lo que hemos pescado» puede copiarla en la jornada aunque no se
 * pulse «Exportar previsiones». Se guardan las 40 últimas.
 */
async function autoKeep(q, d) {
  try {
    const key = sourceKeyOf(q, d), all = await histAll();
    if (all.some((x) => x.sourceKey === key && !x.deleted)) return;
    const { json, fileName } = buildExport(q, d, {});
    await histPut({ exportId: json.exportId, exportedAt: json.exportedAt, sourceKey: key, fileName, json, synced: false, driveId: null, auto: true });
    const autos = all.filter((x) => x.auto).sort((a, b) => String(b.exportedAt).localeCompare(String(a.exportedAt)));
    for (const x of autos.slice(39)) await histDel(x.exportId);
  } catch (e) { console.warn('[Pesca Galicia] No se pudo guardar la consulta', e); }
}
const sourceKeyOf = (q, d) => [q.lat, q.lon, q.date, q.from, q.to, d.fetchedAt].join('|');
const maxOf = (arr) => { const v = arr.filter((x) => x != null && !isNaN(x)); return v.length ? Math.max(...v) : null; };
const minOf = (arr) => { const v = arr.filter((x) => x != null && !isNaN(x)); return v.length ? Math.min(...v) : null; };
const avgOf = (arr) => { const v = arr.filter((x) => x != null && !isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const isoLocal = (date) => (date instanceof Date && !isNaN(date) ? date.toISOString() : null);

function spotNameFor(q) {
  const s = getSpots().find((x) => haversineKm(x.lat, x.lon, q.lat, q.lon) < 0.3);
  return s ? s.name : null;
}

function buildExport(q, d, extra = {}) {
  const dayStart = naiveMs(`${q.date}T00:00`);
  const r0 = dayStart + q.from * H, r1 = dayStart + q.to * H;
  const h = d.forecast.hourly;
  const mh = d.marine?.hourly;
  const mIdx = {};
  (mh?.time || []).forEach((t, i) => (mIdx[t] = i));
  const mv = (k, t) => (mh && mh[k] && mIdx[t] != null ? mh[k][mIdx[t]] : null);

  /* Hora a hora (tabla estilo Windguru) */
  const horas = [];
  h.time.forEach((t, i) => {
    const hr = +t.slice(11, 13);
    if (!t.startsWith(q.date) || hr < q.from || hr > q.to) return;
    const w = h.wind_speed_10m[i];
    horas.push({
      hora: t.slice(11, 16),
      vientoKmh: rnd(w), beaufort: w == null ? null : beaufort(w), rachasKmh: rnd(h.wind_gusts_10m[i]),
      dirVientoGrados: rnd(h.wind_direction_10m[i], 0), dirViento: compass(h.wind_direction_10m[i]),
      olaM: rnd(mv('wave_height', t), 2), periodoOlaS: rnd(mv('wave_period', t)),
      dirOlaGrados: rnd(mv('wave_direction', t), 0), dirOla: compass(mv('wave_direction', t)),
      fondoM: rnd(mv('swell_wave_height', t), 2), periodoFondoS: rnd(mv('swell_wave_period', t)),
      dirFondoGrados: rnd(mv('swell_wave_direction', t), 0), dirFondo: compass(mv('swell_wave_direction', t)),
      marVientoM: rnd(mv('wind_wave_height', t), 2),
      aguaC: rnd(mv('sea_surface_temperature', t)), aireC: rnd(h.temperature_2m[i]),
      presionHpa: rnd(h.pressure_msl[i]), nubesPct: rnd(h.cloud_cover[i], 0),
      probLluviaPct: rnd(h.precipitation_probability?.[i], 0), lluviaMm: rnd(h.precipitation[i]),
    });
  });

  /* Resumen del día */
  const day = daySummary(q, d);

  /* Lubina */
  const sstAvg = avgOf(horas.map((x) => x.aguaC));
  const wMax = maxOf(horas.map((x) => x.olaM));
  const T = typeof LUBINA !== 'undefined' ? LUBINA.temperature(sstAvg) : null;
  const W = typeof LUBINA !== 'undefined' ? LUBINA.waves(wMax) : null;
  const P = typeof LUBINA !== 'undefined' && d.pressure ? LUBINA.pressure(d.pressure.t, d.pressure.p, r0) : null;

  /* Mar de fondo */
  const S = analyzeSwell(q, d);
  const marDeFondo = S.error ? { disponible: false, motivo: S.error } : {
    disponible: true,
    alturaM: rnd(S.hs, 2), periodoS: rnd(S.ts), direccion: compass(S.ds), direccionGrados: rnd(S.ds, 0),
    horaMaximo: `${S.peak.hh}:00`, hayMarDeFondo: S.present, nivel: S.present ? S.level : 0,
    clase: S.present ? S.finalCls.name : 'Inapreciable', veredicto: S.verdict,
    energiaKwM: rnd(S.power), rompienteM: rnd(S.hb), olaMaximaProbableM: rnd(S.hmax),
    marVientoM: rnd(S.hwMax, 2), periodoMarVientoS: rnd(S.twAvg),
    tendencia: S.trendD >= 0.3 ? 'creciendo' : S.trendD <= -0.3 ? 'bajando' : 'estable',
    picoDia: { hora: `${S.dayPeak.hh}:00`, alturaM: rnd(S.dayPeak.hs, 2) },
    mezcla: stripTags(S.mixTxt), entradaCosta: stripTags(S.exposure), consejos: S.tips.map(stripTags),
  };

  /* Mareas */
  let mareas = null;
  if (d.tides) {
    const ex = d.tides.extremes;
    const prev = [...ex].reverse().find((e) => e.t <= r0);
    const next = ex.find((e) => e.t > r0);
    mareas = {
      puerto: d.tides.portName || d.port.name, distanciaKm: rnd(d.tides.portDistKm ?? d.port.distKm), fuente: d.tides.source, referenciaAlturas: d.tides.datum,
      correccionMin: d.tides.offsetMin || 0, avisoMeteoGalicia: d.tides.mgTried ? (d.tides.mgError || null) : null,
      tendenciaAlInicio: prev && next ? (prev.type === 'low' ? 'subiendo' : 'bajando') : null,
      extremos: ex.filter((e) => e.t >= dayStart - 6 * H && e.t <= dayStart + 30 * H).map((e) => ({
        tipo: e.type === 'high' ? 'pleamar' : 'bajamar', fecha: naiveYMD(e.t), hora: naiveHM(e.t),
        alturaM: rnd(e.h, 2), coeficiente: e.coef ?? null, coeficienteEstimado: !!e.coefEstimated, enHorario: e.t >= r0 && e.t <= r1,
      })),
    };
  }

  /* Luna y sol */
  let astro = null;
  if (typeof SunCalc !== 'undefined') {
    const a = computeAstro(q);
    astro = {
      faseLunar: a.phase.name, iluminacionPct: Math.round(a.ill.fraction * 100), actividadLunar: a.activity,
      amanecer: fmtTime(a.sun.sunrise), atardecer: fmtTime(a.sun.sunset), primeraLuz: fmtTime(a.sun.dawn), ultimaLuz: fmtTime(a.sun.dusk),
      salidaLuna: a.moonT.alwaysUp ? 'siempre arriba' : a.moonT.alwaysDown ? 'no sale' : fmtTime(a.moonT.rise),
      puestaLuna: a.moonT.alwaysUp || a.moonT.alwaysDown ? null : fmtTime(a.moonT.set),
      periodosSolunares: a.periods.map((p) => ({ tipo: p.label.toLowerCase(), inicio: fmtTime(p.start), fin: fmtTime(p.end) })),
    };
  }

  /* Isobaras: presión en el punto a la hora central del horario */
  let isobaras = null;
  if (d.isobars) {
    const { hour } = isoHourIndex(q, d.isobars);
    const pHere = d.pressure && typeof LUBINA !== 'undefined' ? LUBINA.pressure(d.pressure.t, d.pressure.p, dayStart + hour * H)?.p0 : null;
    const vals = d.isobars.p.map((sr) => sr[d.isobars.times.indexOf(`${q.date}T${pad2(hour)}:00`)]).filter((x) => x != null);
    isobaras = { hora: `${pad2(hour)}:00`, presionPuntoHpa: rnd(pHere), minGaliciaHpa: rnd(minOf(vals)), maxGaliciaHpa: rnd(maxOf(vals)) };
  }

  const exportedAt = new Date().toISOString();
  const json = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    exportId: newId(),
    exportedAt,
    sourceKey: sourceKeyOf(q, d),
    app: { nombre: 'Pesca Galicia', version: APP_VERSION },
    consulta: {
      lat: q.lat, lon: q.lon, fecha: q.date, desde: q.from, hasta: q.to, zonaHoraria: CONFIG.tz,
      pesquero: spotNameFor(q),
      puertoReferencia: { nombre: d.port.name, distanciaKm: rnd(d.port.distKm) },
      descargadoEn: new Date(d.fetchedAt).toISOString(),
      googleMaps: `https://www.google.com/maps/search/?api=1&query=${q.lat},${q.lon}`,
    },
    resumen: {
      dia: {
        cielo: day.sky[0], tempMaxC: rnd(day.tmax), tempMinC: rnd(day.tmin), probLluviaPct: rnd(day.prob, 0),
        lluviaTotalMm: rnd(day.rain), fuente: day.src,
      },
      horario: {
        vientoMedioKmh: rnd(avgOf(horas.map((x) => x.vientoKmh))), vientoMaxKmh: maxOf(horas.map((x) => x.vientoKmh)),
        rachaMaxKmh: maxOf(horas.map((x) => x.rachasKmh)),
        dirVientoDominante: compass(circMean(horas.map((x) => x.dirVientoGrados))),
        olaMaxM: wMax, periodoOlaMedioS: rnd(avgOf(horas.map((x) => x.periodoOlaS))),
        aguaMediaC: rnd(sstAvg), lluviaMm: rnd(horas.reduce((a, x) => a + (x.lluviaMm || 0), 0)),
      },
      horas,
      lubina: {
        agua: T ? { mediaC: rnd(sstAvg), nivel: T.level, texto: T.text } : null,
        oleaje: W ? { olaMaxM: wMax, nivel: W.level, texto: W.text } : null,
        presion: P ? {
          inicioHpa: rnd(P.p0), cambio6hHpa: rnd(P.d6), escenario: P.key, nivel: P.level,
          titulo: P.title, resumen: P.summary, comportamiento: P.behaviour, comoPescar: P.how,
          horasPresionAlta: P.highHours,
        } : null,
      },
      marDeFondo,
      mareas,
      astro,
      isobaras,
      actividad: (() => {
        if (typeof activityExport !== 'function') return null;
        try { return activityExport(q, d); } catch (e) { console.warn('[Pesca Galicia] Actividad en el JSON:', e); return null; }
      })(),
      profundidadM: extra.depth ?? null,
      oleajeOrigen: d.marine ? {
        puntoDesplazadoKm: d.marine.shiftedKm ?? null, distanciaCeldaKm: rnd(d.marine.cellDistKm),
        celda: d.marine.cell || null,
      } : null,
      avisos: d.warnings || [],
      temporal: typeof stormInfo === 'function' ? stormBrief(stormInfo(q, d)) : null,
    },
    datos: d,
  };
  // «prevision <lugar> <dd-mm-aaaa> <hh>-<hh>h.json»: el pesquero (o la posición), el día y las horas consultadas
  const fileName = `${exportBaseName(q)}.json`;
  return { json, fileName };
}

function madridStamp(date) {
  const p = madridParts(date);
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

/* ---------------------------------------------------------------------- */
/* 3. GOOGLE DRIVE                                                        */
/* Inicio de sesión con Google Identity Services (token de ~1 h) y API    */
/* REST de Drive v3. No hace falta servidor.                              */
/* ---------------------------------------------------------------------- */
const drive = { token: null, exp: 0, gisPromise: null };

/** ID de cliente de Google: Ajustes de este móvil > config.js > el de «Lo que hemos pescado» (misma web) */
function clientIdParts() {
  const ok = (v) => { v = String(v || '').trim(); return /^PEGA_AQUI/i.test(v) ? '' : v; };
  let dev = '', lq = '';
  try { dev = ok(JSON.parse(localStorage.getItem('pg.settings') || '{}').gcid); } catch { /* nada */ }
  try { lq = ok(JSON.parse(localStorage.getItem('lqhp.settings') || '{}').clientId); } catch { /* nada */ }
  const file = ok(window.PG_CONFIG?.googleClientId);
  return { dev, file, lq, id: dev || file || lq, from: dev ? 'dispositivo' : file ? 'config.js' : lq ? 'lq' : null };
}
function clientId() { return clientIdParts().id; }
const driveConfigured = () => !!clientId();
const tokenValid = () => !!drive.token && drive.exp > Date.now() + 60000;

function restoreToken() {
  try {
    const t = JSON.parse(lsGet(LS_SYNC.token, sessionStorage) || 'null');
    if (t && t.exp > Date.now() + 60000) { drive.token = t.token; drive.exp = t.exp; }
  } catch { /* nada */ }
}
function clearToken() {
  drive.token = null; drive.exp = 0;
  lsDel(LS_SYNC.token, sessionStorage);
}

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (drive.gisPromise) return drive.gisPromise;
  drive.gisPromise = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = DRIVE.gisSrc; s.async = true; s.defer = true;
    const fail = (kind) => { clearTimeout(timer); drive.gisPromise = null; s.remove(); rej(new SyncError(kind, 'No se pudo cargar el acceso de Google')); };
    const timer = setTimeout(() => fail(navigator.onLine ? 'noconfig' : 'offline'), 15000);
    s.onload = () => { clearTimeout(timer); res(); };
    s.onerror = () => fail(navigator.onLine ? 'noconfig' : 'offline');
    document.head.appendChild(s);
  });
  return drive.gisPromise;
}

/**
 * Devuelve un token de Drive.
 * interactive = true SOLO dentro de un toque del usuario: Google abre una
 * ventana para elegir cuenta y dar permiso (si no, el navegador la bloquea).
 */
function getToken(interactive) {
  if (tokenValid()) return Promise.resolve(drive.token);
  if (!driveConfigured()) return Promise.reject(new SyncError('noconfig', 'Falta el ID de cliente de Google (Ajustes › Google Drive)'));
  if (!navigator.onLine) return Promise.reject(new SyncError('offline'));
  if (!interactive) return Promise.reject(new SyncError('login'));

  const ask = () => new Promise((res, rej) => {
    try {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId(),
        scope: DRIVE.scope,
        hint: (() => { try { return JSON.parse(localStorage.getItem('lqhp.settings') || '{}').email || undefined; } catch { return undefined; } })(),   // la misma cuenta que «Lo que hemos pescado»
        callback: (resp) => {
          if (resp.error) return rej(new SyncError('noconfig', resp.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(resp, DRIVE.scope)) return rej(new SyncError('noconfig', 'Permiso de Drive no concedido'));
          drive.token = resp.access_token;
          drive.exp = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
          lsSet(LS_SYNC.token, JSON.stringify({ token: drive.token, exp: drive.exp }), sessionStorage);
          lsSet(LS_SYNC.consent, '1');
          res(drive.token);
        },
        // Ventana cerrada, bloqueada o error de configuración del ID de cliente
        error_callback: (err) => rej(new SyncError('noconfig', err?.type || 'Ventana de Google cerrada')),
      });
      client.requestAccessToken({ prompt: lsGet(LS_SYNC.consent) ? '' : 'consent' });
    } catch (e) {
      rej(new SyncError('noconfig', e.message));
    }
  });
  // Con la librería ya cargada, la ventana se abre en este mismo toque
  return window.google?.accounts?.oauth2 ? ask() : loadGis().then(ask);
}

async function driveFetch(url, opts = {}) {
  let r;
  try {
    r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${drive.token}` } });
  } catch {
    throw new SyncError(navigator.onLine ? 'error' : 'offline', 'No hay conexión con Google Drive');
  }
  if (r.status === 401) { clearToken(); throw new SyncError('login', 'La sesión de Google ha caducado'); }
  if (r.status === 403) {
    let reason = '';
    try { reason = (await r.json()).error?.errors?.[0]?.reason || ''; } catch { /* nada */ }
    if (/rateLimit/i.test(reason)) throw new SyncError('error', 'Google Drive está limitando las peticiones; prueba en un rato');
    throw new SyncError('noconfig', reason || 'Sin permiso en Google Drive');
  }
  if (r.status === 404) throw new SyncError('notfound');
  if (!r.ok) throw new SyncError('error', `Google Drive respondió ${r.status}`);
  return r;
}

/** Busca la carpeta "Datos app pesca en Galicia" (creada por la app) o la crea */
async function ensureFolder() {
  let id = lsGet(LS_SYNC.folder);
  if (id) {
    try {
      const f = await (await driveFetch(`${DRIVE.api}/files/${id}?fields=id,trashed`)).json();
      if (!f.trashed) return id;
    } catch (e) { if (e.kind !== 'notfound') throw e; }
  }
  const q = `name='${DRIVE.folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const found = (await (await driveFetch(`${DRIVE.api}/files?${new URLSearchParams({ q, fields: 'files(id,name)', spaces: 'drive', pageSize: '10' })}`)).json()).files?.[0];
  if (found) id = found.id;
  else {
    const created = await driveFetch(`${DRIVE.api}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: DRIVE.folderName, mimeType: 'application/vnd.google-apps.folder' }),
    });
    id = (await created.json()).id;
  }
  lsSet(LS_SYNC.folder, id);
  return id;
}

async function uploadRec(rec, folderId) {
  const meta = {
    name: rec.fileName,
    parents: [folderId],
    mimeType: 'application/json',
    description: 'Previsión de pesca exportada desde Pesca Galicia',
    appProperties: { app: 'pesca-galicia', exportId: rec.exportId, schemaVersion: String(SCHEMA_VERSION) },
  };
  const boundary = `pg${Math.random().toString(36).slice(2)}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`
    + `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(rec.json, null, 2)}\r\n--${boundary}--`;
  const r = await driveFetch(`${DRIVE.upload}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await r.json()).id;
}

/**
 * Copia de las llaves (invitaciones.js) en Drive:
 * «Datos app pesca en Galicia/llaves pesca en Galicia dd-mm-aaaa hh:mm:ss.json».
 * Sube el fichero y lo comprueba: lo vuelve a leer de Drive y lo compara byte a byte
 * con lo enviado, y mira que esté en la carpeta y no en la papelera.
 * tokenP: el token ya pedido dentro del toque del usuario (la ventana de Google solo
 * puede abrirse ahí); sin él, solo funciona si hay una sesión de Drive abierta.
 */
async function saveKeysToDrive(text, { tokenP = null } = {}) {
  await (tokenP || getToken(false));
  const folder = await ensureFolder();
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const name = `llaves pesca en Galicia ${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.json`;
  const meta = {
    name, parents: [folder], mimeType: 'application/json',
    description: 'Copia de las llaves de Pesca Galicia (invitaciones y datos compartidos). No la compartas con nadie.',
    appProperties: { app: 'pesca-galicia', kind: 'llaves' },
  };
  const boundary = `pg${Math.random().toString(36).slice(2)}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`
    + `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--`;
  const up = await (await driveFetch(`${DRIVE.upload}/files?uploadType=multipart&fields=id`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  })).json();
  // Comprobación: se vuelve a leer de Drive
  const back = await (await driveFetch(`${DRIVE.api}/files/${up.id}?alt=media`)).text();
  const info = await (await driveFetch(`${DRIVE.api}/files/${up.id}?fields=id,name,size,parents,trashed`)).json();
  if (back !== text || info.trashed || !(info.parents || []).includes(folder) || info.name !== name) {
    await trashRemote(up.id).catch(() => {});   // no dejar una copia mala en Drive
    throw new SyncError('error', 'La copia se subió, pero al comprobarla en Drive no coincide. Vuelve a intentarlo.');
  }
  return { id: up.id, name, folder: DRIVE.folderName, size: Number(info.size) || text.length };
}
PG_SYNC.saveKeysToDrive = saveKeysToDrive;
PG_SYNC.getToken = getToken;
PG_SYNC.driveConfigured = () => driveConfigured();

async function listRemote(folderId) {
  const out = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false`,
      fields: 'nextPageToken,files(id,name,modifiedTime,appProperties)',
      pageSize: '1000', spaces: 'drive',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const j = await (await driveFetch(`${DRIVE.api}/files?${params}`)).json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

async function trashRemote(id) {
  try {
    await driveFetch(`${DRIVE.api}/files/${id}?fields=id`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
    });
  } catch (e) { if (e.kind !== 'notfound') throw e; }
}

/* ---------------------------------------------------------------------- */
/* 4. SINCRONIZACIÓN                                                      */
/* Sube lo pendiente, envía a la papelera lo borrado, descarga lo         */
/* exportado desde otros dispositivos y quita lo borrado en Drive.        */
/* ---------------------------------------------------------------------- */
const sync = { running: null, kind: 'idle', info: {} };

function syncNow({ interactive = false } = {}) {
  if (sync.running) return sync.running;
  const tokenP = getToken(interactive); // se pide ya: la ventana de Google debe abrirse en el mismo toque
  sync.running = (async () => {
    try {
      await tokenP;
      const folder = await ensureFolder();
      let up = 0, down = 0, gone = 0;

      // a) Borrados en el móvil → papelera de Drive
      for (const rec of (await histAll()).filter((r) => r.deleted)) {
        if (rec.driveId) await trashRemote(rec.driveId);
        await histDel(rec.exportId);
      }
      // b) Pendientes de subir
      for (const rec of (await histAll()).filter((r) => !r.driveId && !r.auto)) {
        rec.driveId = await uploadRec(rec, folder);
        rec.synced = true; rec.upAt = Date.now();
        await histPut(rec);
        up++;
      }
      // c) Lo que hay en Drive
      const remote = await listRemote(folder);
      const local = await histAll();
      const byExport = new Map(local.map((r) => [r.exportId, r]));
      const byDrive = new Set(local.map((r) => r.driveId).filter(Boolean));
      const remoteIds = new Set(remote.map((f) => f.id));
      for (const f of remote) {
        const eid = f.appProperties?.exportId;
        if (byDrive.has(f.id)) continue;
        if (f.appProperties?.kind === 'llaves' || /^llaves pesca en Galicia /i.test(f.name)) continue;   // copia de las llaves, no es una previsión
        if (eid && byExport.has(eid)) {
          const rec = byExport.get(eid);
          rec.driveId = f.id; rec.synced = true;
          await histPut(rec);
          continue;
        }
        if (!/\.json$/i.test(f.name)) continue;
        try {
          const json = await (await driveFetch(`${DRIVE.api}/files/${f.id}?alt=media`)).json();
          if (json?.schema !== SCHEMA) continue;
          await histPut({
            exportId: json.exportId || f.id, exportedAt: json.exportedAt, sourceKey: json.sourceKey || null,
            fileName: f.name, json, synced: true, driveId: f.id,
          });
          down++;
        } catch (e) {
          if (e.kind === 'login' || e.kind === 'noconfig' || e.kind === 'offline') throw e;
          console.warn('[Pesca Galicia] No se pudo leer', f.name, e);
        }
      }
      // d) Borrados en Drive (desde otro móvil o a mano) → fuera del historial
      for (const rec of local) {
        // (lo recién subido puede tardar en salir en la lista de Drive: no se borra)
        if (rec.driveId && !remoteIds.has(rec.driveId) && !(rec.upAt && Date.now() - rec.upAt < 30 * 60000)) { await histDel(rec.exportId); gone++; }
      }
      lsSet(LS_SYNC.lastSync, String(Date.now()));
      return setSync('ok', { up, down, gone });
    } catch (e) {
      const kind = e instanceof SyncError ? e.kind : (navigator.onLine ? 'error' : 'offline');
      if (!(e instanceof SyncError)) console.warn('[Pesca Galicia] Sincronización', e);
      return setSync(kind === 'notfound' ? 'error' : kind, { message: e.message });
    } finally {
      sync.running = null;
      if (!$('#analysis')?.hidden) renderAnalysis();
      updateAnalysisButton();
    }
  })();
  return sync.running;
}

function setSync(kind, info = {}) {
  sync.kind = kind;
  sync.info = info;
  return { kind, ...info };
}

function relTime(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'ahora mismo';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(ms).toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'short' });
}

function syncStatusText(pending) {
  const pend = pending ? ` · ${pending} pendiente${pending > 1 ? 's' : ''} de subir` : '';
  if (sync.running) return 'Sincronizando con Google Drive…';
  if (!driveConfigured() || sync.kind === 'noconfig') return `${NOT_CONFIGURED}${pend}`;
  if (sync.kind === 'offline' || !navigator.onLine) return `Sin conexión: se sincronizará al volver la cobertura${pend}`;
  if (sync.kind === 'error') return `No se pudo sincronizar (${sync.info.message || 'error'})${pend}`;
  if (sync.kind === 'ok' || tokenValid()) {
    const last = Number(lsGet(LS_SYNC.lastSync));
    return `Sincronizado con Google Drive${last ? ` ${relTime(last)}` : ''}${pend}`;
  }
  return `Pulsa “Sincronizar” para conectar con Google Drive${pend}`;
}

/** Sincroniza sin molestar: solo si ya hay sesión de Google abierta */
function syncSilently() {
  if (driveConfigured() && navigator.onLine && tokenValid()) syncNow();
}

/* ---------------------------------------------------------------------- */
/* 5. BOTÓN "EXPORTAR PREVISIONES"                                        */
/* ---------------------------------------------------------------------- */
async function exportForecast() {
  const r = state.lastRender;
  if (!r || r.mode === 'archive') return;
  const btn = $('#btnExport');
  // La ventana de Google se pide YA, dentro del toque; el resto se prepara mientras
  const tokenP = driveConfigured() && navigator.onLine ? getToken(true).then(() => null, (e) => e) : null;
  if (btn) { btn.disabled = true; btn.textContent = 'Exportando…'; }

  try {
    // 1) Guardar en el historial del móvil (si no estaba ya)
    const key = sourceKeyOf(r.q, r.d);
    const existing = (await histAll()).find((x) => x.sourceKey === key && !x.deleted);
    if (existing?.auto) { existing.auto = false; await histPut(existing); }   // estaba guardada sola: ahora también va a Drive
    if (!existing) {
      const depth = await Promise.race([
        depthAt(r.q.lat, r.q.lon).catch(() => null),
        new Promise((res) => setTimeout(() => res(null), 4000)),
      ]);
      const { json, fileName } = buildExport(r.q, r.d, { depth });
      await histPut({ exportId: json.exportId, exportedAt: json.exportedAt, sourceKey: key, fileName, json, synced: false, driveId: null });
    }
    updateAnalysisButton();

    // 2) Subir a Google Drive
    if (!tokenP) {
      toast(driveConfigured() ? 'Sin conexión: guardada en el móvil; se subirá a Google Drive al volver la cobertura.' : NOT_CONFIGURED, 5000);
      if (!driveConfigured()) setSync('noconfig');
      return;
    }
    const tokenErr = await tokenP;
    if (tokenErr) {
      setSync(tokenErr.kind, { message: tokenErr.message });
      toast(tokenErr.kind === 'offline' ? 'Sin conexión: guardada en el móvil; se subirá a Google Drive al volver la cobertura.' : NOT_CONFIGURED, 5000);
      return;
    }
    const res = await syncNow();
    if (res.kind === 'ok') {
      toast(existing?.driveId ? 'Esta previsión ya estaba exportada en Google Drive.' : `Previsión exportada a Google Drive, carpeta “${DRIVE.folderName}”.`, 5000);
    } else if (res.kind === 'noconfig' || res.kind === 'login') {
      toast(NOT_CONFIGURED, 5000);
    } else if (res.kind === 'offline') {
      toast('Sin conexión: guardada en el móvil; se subirá a Google Drive al volver la cobertura.', 5000);
    } else {
      toast(`Guardada en el móvil, pero no se pudo subir: ${res.message}. Se reintentará sola.`, 6000);
    }
  } catch (e) {
    reportError('exportar previsiones', e);
    toast(`No se pudo exportar: ${e.message}`, 6000);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Exportar previsiones'; }
  }
}

/* ---------------------------------------------------------------------- */
/* 6. ANÁLISIS DE PREVISIONES PASADAS                                     */
/* ---------------------------------------------------------------------- */
const an = { selected: new Set(), view: 'list', search: '' };

async function updateAnalysisButton() {
  const b = $('#btnAnalysis');
  if (!b) return;
  try {
    const n = (await histAll()).filter((r) => !r.deleted && !r.auto).length;
    b.textContent = n ? `Análisis de previsiones pasadas (${n})` : 'Análisis de previsiones pasadas';
  } catch { /* sin IndexedDB */ }
}

function showAnalysis(resetView = true) {
  if (resetView) { an.view = 'list'; an.selected.clear(); }
  $('#results').hidden = true;
  $('#analysis').hidden = false;
  renderAnalysis();
  syncSilently();
  $('#btnAnClose')?.focus();
}
function hideAnalysis() {
  $('#analysis').hidden = true;
  state.map.invalidateSize();
}

const qOf = (j) => ({ lat: j.consulta.lat, lon: j.consulta.lon, date: j.consulta.fecha, from: j.consulta.desde, to: j.consulta.hasta });
const placeOf = (j) => j.consulta.pesquero || `${j.resumen?.mareas?.puerto || j.consulta.puertoReferencia?.nombre || 'Punto'} · ${j.consulta.lat.toFixed(3)}, ${j.consulta.lon.toFixed(3)}`;
const whenOf = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'short' }) : '–');
const dayOf = (j) => fmtDayLong(j.consulta.fecha).replace(/^./, (c) => c.toUpperCase());

async function renderAnalysis() {
  const body = $('#anBody');
  let recs = [];
  try { recs = (await histAll()).filter((r) => !r.deleted && !r.auto && r.json?.schema === SCHEMA); }
  catch (e) { body.innerHTML = `<p class="loading">No se puede leer el historial: ${esc(e.message)}</p>`; return; }

  const pending = recs.filter((r) => !r.driveId).length;
  $('#anStatus').textContent = `${recs.length} ${recs.length === 1 ? 'previsión' : 'previsiones'} · ${syncStatusText(pending)}`;
  $('#btnSync').disabled = !!sync.running;

  // Elementos seleccionados que ya no existen (borrados en otro móvil)
  const ids = new Set(recs.map((r) => r.exportId));
  [...an.selected].forEach((id) => { if (!ids.has(id)) an.selected.delete(id); });

  if (an.view === 'compare') {
    const sel = recs.filter((r) => an.selected.has(r.exportId)).sort((a, b) => a.json.exportedAt.localeCompare(b.json.exportedAt));
    if (sel.length >= 2) { body.innerHTML = compareHtml(sel); updateCompareBar(); return; }
    an.view = 'list';
  }

  const term = an.search.trim().toLowerCase();
  const list = recs
    .filter((r) => !term || `${placeOf(r.json)} ${dayOf(r.json)} ${r.json.consulta.fecha}`.toLowerCase().includes(term))
    .sort((a, b) => (b.json.consulta.fecha + b.json.exportedAt).localeCompare(a.json.consulta.fecha + a.json.exportedAt));

  if (!recs.length) {
    body.innerHTML = `<div class="an-empty">
      <p><b>Todavía no hay previsiones guardadas.</b></p>
      <p>Aquí salen las previsiones hechas desde «Lo que hemos pescado» (botón «Hacer la previsión»): se guardan solas aquí y en la carpeta “${esc(DRIVE.folderName)}” de tu Google Drive.</p>
      ${driveConfigured() ? '<p>Si ya exportaste desde otro móvil, pulsa <b>Sincronizar</b> para traerlas.</p>' : `<p class="note warn">${NOT_CONFIGURED}: falta el ID de cliente de Google en config.js. Las previsiones se guardarán en este móvil.</p>`}
    </div>`;
  } else if (!list.length) {
    body.innerHTML = '<p class="an-empty">Ninguna previsión coincide con la búsqueda.</p>';
  } else {
    body.innerHTML = `<ul class="an-list">${list.map(cardHtml).join('')}</ul>`;
  }
  updateCompareBar();
}

function cardHtml(rec) {
  const j = rec.json, R = j.resumen || {}, hz = R.horario || {}, fondo = R.marDeFondo || {}, lub = R.lubina || {};
  const coefMax = maxOf((R.mareas?.extremos || []).filter((e) => e.fecha === j.consulta.fecha).map((e) => e.coeficiente));
  const chips = [
    hz.vientoMaxKmh != null ? `Viento ${fmtNum(hz.vientoMaxKmh)} km/h` : null,
    hz.olaMaxM != null ? `Ola ${fmtNum(hz.olaMaxM, 1)} m` : null,
    fondo.disponible ? `Fondo ${fmtNum(fondo.alturaM, 1)} m · ${fmtNum(fondo.periodoS)} s` : null,
    lub.agua ? `Agua ${fmtNum(lub.agua.mediaC, 1)} °C` : null,
    lub.presion ? `Presión ${fmtNum(lub.presion.inicioHpa)} hPa` : null,
    coefMax != null ? `Coef. ${coefMax}` : null,
    (() => { const f = R.actividad?.dias?.[0]?.franjas?.[0]; return f ? `Mejor ${f.desde}–${f.hasta} (${f.puntuacion})` : null; })(),
  ].filter(Boolean);
  const checked = an.selected.has(rec.exportId) ? 'checked' : '';
  const full = !checked && an.selected.size >= MAX_COMPARE ? 'disabled' : '';
  return `
  <li class="an-card${checked ? ' is-sel' : ''}">
    <label class="an-check" aria-label="Seleccionar para comparar">
      <input type="checkbox" data-sel="${esc(rec.exportId)}" ${checked} ${full}>
    </label>
    <div class="an-main">
      <p class="an-day">${esc(dayOf(j))} · ${pad2(j.consulta.desde)}–${pad2(j.consulta.hasta)} h</p>
      <p class="an-place">${esc(placeOf(j))}</p>
      <p class="an-meta">Descargada ${esc(whenOf(j.consulta.descargadoEn))} · <span class="${rec.driveId ? 'ok' : 'pend'}">${rec.driveId ? 'En Google Drive' : 'Pendiente de subir'}</span></p>
      <ul class="an-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      <div class="an-actions">
        <button type="button" class="btn secondary sm" data-view="${esc(rec.exportId)}">Ver informe</button>
        <button type="button" class="btn secondary sm" data-same="${esc(rec.exportId)}">Mismo día y lugar</button>
        <button type="button" class="btn secondary sm danger" data-del="${esc(rec.exportId)}">Borrar</button>
      </div>
    </div>
  </li>`;
}

function updateCompareBar() {
  const n = an.selected.size;
  const b = $('#btnCompare');
  if (!b) return;
  if (an.view === 'compare') { b.textContent = 'Volver a la lista'; b.disabled = false; }
  else { b.textContent = `Comparar (${n})`; b.disabled = n < 2; }
  $('#anSearch').hidden = an.view === 'compare';
}

async function onAnalysisClick(e) {
  const t = e.target.closest('[data-sel],[data-view],[data-same],[data-del]');
  if (!t) return;
  const recs = (await histAll()).filter((r) => !r.deleted && !r.auto);
  const find = (id) => recs.find((r) => r.exportId === id);

  if (t.dataset.sel) {
    if (t.checked) { if (an.selected.size < MAX_COMPARE) an.selected.add(t.dataset.sel); else t.checked = false; }
    else an.selected.delete(t.dataset.sel);
    renderAnalysis();
  } else if (t.dataset.view) {
    const rec = find(t.dataset.view);
    if (rec) openArchive(rec);
  } else if (t.dataset.same) {
    const base = find(t.dataset.same);
    if (!base) return;
    const bq = base.json.consulta;
    const same = recs
      .filter((r) => r.json.consulta.fecha === bq.fecha && haversineKm(r.json.consulta.lat, r.json.consulta.lon, bq.lat, bq.lon) < 2)
      .sort((a, b) => b.json.exportedAt.localeCompare(a.json.exportedAt))
      .slice(0, MAX_COMPARE);
    an.selected = new Set(same.map((r) => r.exportId));
    if (same.length < 2) { toast('No hay otras previsiones del mismo día a menos de 2 km.'); renderAnalysis(); return; }
    an.view = 'compare';
    renderAnalysis();
  } else if (t.dataset.del) {
    const rec = find(t.dataset.del);
    if (!rec || !await pgAsk({ title: '¿Borrar esta previsión?', text: `¿Borrar la previsión del ${dayOf(rec.json)} (${placeOf(rec.json)})?${rec.driveId ? ' También se enviará a la papelera de Google Drive.' : ''}`, ok: 'Borrar', danger: true })) return;
    if (rec.driveId) { rec.deleted = true; await histPut(rec); } else { await histDel(rec.exportId); }
    an.selected.delete(rec.exportId);
    await renderAnalysis();
    updateAnalysisButton();
    if (rec.driveId) {
      if (tokenValid()) syncNow();
      else toast('Borrada en el móvil. Se quitará de Google Drive en la próxima sincronización.');
    }
  }
}

function openArchive(rec) {
  state.returnTo = 'analysis';
  state.archiveMeta = { exportedAt: rec.json.exportedAt, exportId: rec.exportId };
  $('#analysis').hidden = true;
  showResults();
  safeRender(qOf(rec.json), rec.json.datos, 'archive');
}

/* ----- Comparación ----- */
const CMP_COLORS = ['#0057B8', '#B3001B', '#1B7F3B', '#8A4FD1'];
const LETTERS = ['A', 'B', 'C', 'D'];

/** Filas de la tabla comparativa: [etiqueta, valor(json), decimales si es numérica] */
const CMP_ROWS = [
  ['Día', (j) => dayOf(j)],
  ['Horario', (j) => `${pad2(j.consulta.desde)}–${pad2(j.consulta.hasta)} h`],
  ['Lugar', (j) => placeOf(j)],
  ['Descargada', (j) => whenOf(j.consulta.descargadoEn)],
  ['Cielo', (j) => j.resumen.dia?.cielo],
  ['Temp. máx. °C', (j) => j.resumen.dia?.tempMaxC, 0],
  ['Temp. mín. °C', (j) => j.resumen.dia?.tempMinC, 0],
  ['Prob. lluvia %', (j) => j.resumen.dia?.probLluviaPct, 0],
  ['Lluvia en tu horario mm', (j) => j.resumen.horario?.lluviaMm, 1],
  ['Viento medio km/h', (j) => j.resumen.horario?.vientoMedioKmh, 0],
  ['Viento máx. km/h', (j) => j.resumen.horario?.vientoMaxKmh, 0],
  ['Rachas máx. km/h', (j) => j.resumen.horario?.rachaMaxKmh, 0],
  ['Dirección del viento', (j) => j.resumen.horario?.dirVientoDominante],
  ['Ola máx. m', (j) => j.resumen.horario?.olaMaxM, 1],
  ['Periodo de ola s', (j) => j.resumen.horario?.periodoOlaMedioS, 0],
  ['Mar de fondo m', (j) => (j.resumen.marDeFondo?.disponible ? j.resumen.marDeFondo.alturaM : null), 1],
  ['Periodo de fondo s', (j) => (j.resumen.marDeFondo?.disponible ? j.resumen.marDeFondo.periodoS : null), 0],
  ['Mar de fondo', (j) => j.resumen.marDeFondo?.veredicto],
  ['Agua °C', (j) => j.resumen.lubina?.agua?.mediaC, 1],
  ['Agua para la lubina', (j) => j.resumen.lubina?.agua?.texto],
  ['Playa según el oleaje', (j) => j.resumen.lubina?.oleaje?.texto],
  ['Presión al empezar hPa', (j) => j.resumen.lubina?.presion?.inicioHpa, 0],
  ['Cambio de presión en 6 h', (j) => j.resumen.lubina?.presion?.cambio6hHpa, 1],
  ['Escenario de presión', (j) => j.resumen.lubina?.presion?.titulo],
  ['Mareas en tu horario', (j) => (j.resumen.mareas?.extremos || []).filter((e) => e.enHorario).map((e) => `${e.tipo} ${e.hora}`).join(', ') || 'Ninguna'],
  ['Coeficiente máx.', (j) => maxOf((j.resumen.mareas?.extremos || []).filter((e) => e.fecha === j.consulta.fecha).map((e) => e.coeficiente)), 0],
  ['Luna', (j) => (j.resumen.astro ? `${j.resumen.astro.faseLunar} (${j.resumen.astro.iluminacionPct} %)` : null)],
  ['Amanecer / atardecer', (j) => (j.resumen.astro ? `${j.resumen.astro.amanecer} / ${j.resumen.astro.atardecer}` : null)],
  ['Profundidad m', (j) => j.resumen.profundidadM, 1],
  ['Actividad del día (0–100)', (j) => j.resumen.actividad?.dias?.[0]?.puntuacionDia, 0],
  ['Mejor franja', (j) => { const f = j.resumen.actividad?.dias?.[0]?.franjas?.[0]; return f ? `${f.desde}–${f.hasta} (${f.puntuacion}, ${f.nivel})` : null; }],
  ['Mejor franja del día siguiente', (j) => { const f = j.resumen.actividad?.dias?.[1]?.franjas?.[0]; return f ? `${f.desde}–${f.hasta} (${f.puntuacion}, ${f.nivel})` : null; }],
];

function compareHtml(sel) {
  const js = sel.map((r) => r.json);
  const head = js.map((j, i) => `<th scope="col"><span class="cmp-dot" style="background:${CMP_COLORS[i]}"></span>${LETTERS[i]}<small>${esc(whenOf(j.exportedAt))}</small></th>`).join('');
  const rows = CMP_ROWS.map(([label, get, dec]) => {
    const vals = js.map((j) => { try { return get(j); } catch { return null; } });
    const numeric = dec !== undefined;
    const base = vals[0];
    const same = !numeric && vals.every((v) => String(v ?? '') === String(base ?? ''));
    const cells = vals.map((v, i) => {
      if (v == null || v === '') return '<td class="na">–</td>';
      if (!numeric) return `<td class="${!same && i > 0 && String(v) !== String(base) ? 'diff' : ''}">${esc(v)}</td>`;
      let delta = '';
      if (i > 0 && base != null && Math.abs(v - base) >= 10 ** -dec / 2) {
        const dv = v - base;
        delta = ` <span class="delta ${dv > 0 ? 'up' : 'down'}">${dv > 0 ? '+' : '−'}${fmtNum(Math.abs(dv), dec)}</span>`;
      }
      return `<td class="${delta ? 'diff' : ''}">${fmtNum(v, dec)}${delta}</td>`;
    }).join('');
    return `<tr><th scope="row">${esc(label)}</th>${cells}</tr>`;
  }).join('');

  return `
  <section class="block">
    <h2>Comparación de ${js.length} previsiones <span class="src">A = la más antigua</span></h2>
    <div class="block-inner">
      <p class="note" style="margin-top:0">Las diferencias se calculan respecto a A. En amarillo, lo que cambia entre previsiones.</p>
      ${cmpChart(js, 'vientoKmh', 'Viento hora a hora', 'km/h', 0)}
      ${cmpChart(js, 'olaM', 'Ola hora a hora', 'm', 1)}
      ${cmpChart(js, 'fondoM', 'Mar de fondo hora a hora', 'm', 1)}
      <div class="wg-scroll" tabindex="0" aria-label="Tabla comparativa, desliza a los lados">
        <table class="cmp">
          <thead><tr><th scope="row">Dato</th>${head}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  </section>`;
}

/** Gráfica de líneas: un valor horario de cada previsión, eje X = hora del día */
function cmpChart(js, key, title, unit, dec) {
  const series = js.map((j) => (j.resumen.horas || [])
    .map((x) => ({ h: +x.hora.slice(0, 2), v: x[key] }))
    .filter((p) => p.v != null));
  const all = series.flat();
  if (all.length < 2) return '';
  const W = 320, Hh = 130, padL = 30, padR = 8, padT = 8, padB = 18;
  const h0 = Math.min(...all.map((p) => p.h)), h1 = Math.max(...all.map((p) => p.h));
  const vMax = Math.max(...all.map((p) => p.v)) * 1.15 || 1;
  const X = (h) => padL + (h1 === h0 ? 0.5 : (h - h0) / (h1 - h0)) * (W - padL - padR);
  const Y = (v) => padT + (1 - v / vMax) * (Hh - padT - padB);
  const lines = series.map((pts, i) => (pts.length ? `<path d="${pts.map((p, k) => `${k ? 'L' : 'M'}${X(p.h).toFixed(1)},${Y(p.v).toFixed(1)}`).join('')}" fill="none" stroke="${CMP_COLORS[i]}" stroke-width="2.2" ${i ? `stroke-dasharray="${['', '6 3', '2 3', '8 3 2 3'][i]}"` : ''}/>` : '')).join('');
  const step = h1 - h0 > 12 ? 4 : h1 - h0 > 6 ? 2 : 1;
  const ticks = [];
  for (let hh = h0; hh <= h1; hh += step) ticks.push(`<text x="${X(hh)}" y="${Hh - 4}" text-anchor="middle" class="sw-tick">${pad2(hh)}h</text>`);
  const yt = [0, vMax / 2, vMax].map((v) => `<text x="${padL - 4}" y="${Y(v) + 3}" text-anchor="end" class="sw-tick">${fmtNum(v, dec)}</text><line x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" class="cmp-grid"/>`).join('');
  const legend = js.map((_, i) => `<span><i class="cmp-key" style="border-color:${CMP_COLORS[i]}"></i>${LETTERS[i]}</span>`).join('');
  return `<figure class="cmp-chart">
    <figcaption><b>${esc(title)}</b> <span>(${esc(unit)})</span> ${legend}</figcaption>
    <svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(title)}">${yt}${lines}${ticks.join('')}</svg>
  </figure>`;
}

/* ---------------------------------------------------------------------- */
/* 7. AJUSTES: GOOGLE DRIVE                                               */
/* ---------------------------------------------------------------------- */
function renderDriveSettings() {
  const info = $('#driveInfo');
  if (!info) return;
  if (!driveConfigured()) {
    info.textContent = `${NOT_CONFIGURED}: falta el ID de cliente de Google (escríbelo arriba). Mientras, las previsiones se guardan solo en este móvil.`;
  } else if (tokenValid()) {
    info.textContent = `Conectado. Las previsiones se guardan en la carpeta “${DRIVE.folderName}”.`;
  } else {
    info.textContent = lsGet(LS_SYNC.consent)
      ? 'Permiso concedido. La sesión se abre al exportar o al pulsar Sincronizar.'
      : 'Sin conectar. Pulsa Conectar para dar permiso a la carpeta de Google Drive.';
  }
  $('#btnDriveConnect').disabled = !driveConfigured();
  $('#btnDriveOff').disabled = !driveConfigured() || (!tokenValid() && !lsGet(LS_SYNC.consent));
}

async function connectDrive() {
  const res = await syncNow({ interactive: true });
  if (res.kind === 'ok') toast('Google Drive conectado y sincronizado.');
  else if (res.kind === 'offline') toast('Sin conexión: inténtalo con cobertura.');
  else if (res.kind === 'noconfig' || res.kind === 'login') toast(NOT_CONFIGURED, 5000);
  else toast(`No se pudo sincronizar: ${res.message}`, 6000);
  renderDriveSettings();
}

function disconnectDrive() {
  try { if (drive.token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(drive.token, () => {}); } catch { /* nada */ }
  clearToken();
  lsDel(LS_SYNC.consent);
  lsDel(LS_SYNC.folder);
  setSync('idle');
  renderDriveSettings();
  toast('Google Drive desconectado. El historial sigue en este móvil.');
}

/* ---------------------------------------------------------------------- */
/* 8. ARRANQUE (lo llama init() de app.js)                                */
/* ---------------------------------------------------------------------- */
function initSync() {
  restoreToken();
  if (!driveConfigured()) setSync('noconfig');

  on('#btnExport', 'click', exportForecast);
  on('#btnAnalysis', 'click', () => showAnalysis(true));
  on('#btnAnClose', 'click', hideAnalysis);
  on('#btnSync', 'click', async () => {
    const res = await syncNow({ interactive: true });
    if (res.kind === 'noconfig' || res.kind === 'login') toast(NOT_CONFIGURED, 5000);
    else if (res.kind === 'ok') toast(res.down ? `Sincronizado: ${res.down} previsión(es) nueva(s) desde Drive.` : 'Sincronizado con Google Drive.');
  });
  on('#btnCompare', 'click', () => {
    an.view = an.view === 'compare' ? 'list' : 'compare';
    renderAnalysis();
  });
  on('#anSearch', 'input', (e) => { an.search = e.target.value; renderAnalysis(); });
  on('#anBody', 'click', onAnalysisClick);
  on('#btnDriveConnect', 'click', connectDrive);
  on('#btnDriveOff', 'click', disconnectDrive);
  on('#btnSettings', 'click', renderDriveSettings);

  updateAnalysisButton();

  // Mantener los datos sincronizados: al volver la cobertura y al volver a la app
  window.addEventListener('online', syncSilently);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSilently(); });
  syncSilently();

  // Precargar el acceso de Google para que la ventana de permiso se abra al primer toque
  if (driveConfigured() && navigator.onLine) setTimeout(() => loadGis().catch(() => { /* se reintenta al exportar */ }), 2500);
}
