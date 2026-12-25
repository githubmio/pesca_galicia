/* =========================================================================
   Pesca Galicia — invitaciones.js
   -------------------------------------------------------------------------
   Acceso solo por invitación, sin servidor:

   · El dueño crea un par de llaves (ECDSA P-256) en su móvil. La llave
     privada NO sale de su móvil; la pública va en invitaciones.json, en
     el repositorio, junto con la lista de invitaciones revocadas.
   · Cada invitación es un texto firmado con la llave privada: nombre,
     apps (Pesca Galicia, Lo que hemos pescado o ambas) y caducidad. Se
     comparte como enlace (…/#inv=CÓDIGO), código QR o código para pegar.
   · La app comprueba la firma con la llave pública (WebCrypto, también sin
     conexión) y consulta la lista de revocadas cuando hay red.
   · Mientras no exista invitaciones.json con clave pública, la app sigue
     abierta para todos, como antes.

   Límite: es una comprobación en el móvil. Nadie puede fabricar una
   invitación sin la llave privada, pero alguien con conocimientos podría
   copiar el código público y quitar la comprobación. Esa copia, en otra
   dirección, no podría usar Google Drive ni el proxy de MeteoGalicia,
   que solo aceptan la dirección de GitHub Pages.
   ========================================================================= */
'use strict';

const INV = {
  version: '26',
  file: './invitaciones.json',
  ls: {
    token: 'pg.invite',        // invitación activada en este móvil
    pub: 'pg.invPub',          // última llave pública conocida (para funcionar sin red)
    revoked: 'pg.invRevoked',  // última lista de revocadas conocida
    admin: 'pg.invAdmin',      // llaves del dueño (solo en su móvil)
    list: 'pg.invList',        // invitaciones creadas por el dueño
    purged: 'pg.invPurged',    // anuladas y eliminadas de la lista: siguen anuladas para siempre
    lqUrl: 'pg.invLqUrl',      // dirección de «Lo que hemos pescado»
    gh: 'pg.invGh',            // { repo, token }: publicar en GitHub desde la app (solo el dueño)
    ghLast: 'pg.invGhLast',    // última subida a GitHub { at, pub, revocadas }
  },
  apps: { pg: 'Pesca Galicia', lq: 'Lo que hemos pescado', ambas: 'Las dos apps' },
};

/* ---------- utilidades ---------- */
const invGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const invSet = (k, v) => {
  try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ }
  if (k === INV.ls.admin || k === INV.ls.list || k === INV.ls.purged || k === INV.ls.lqUrl) keysChanged();   // la copia de las llaves cambia
};
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const utf8 = (s) => new TextEncoder().encode(s);
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };
const todayYMD = () => (typeof madridToday === 'function' ? madridToday() : new Date().toISOString().slice(0, 10));

/** Saca el código de un enlace, de un texto pegado o del propio código */
function extractToken(text) {
  const s = String(text || '').trim();
  const m = s.match(/[#&?]inv=([A-Za-z0-9_\-.]+)/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s) ? s : null;
}

/** Comprueba una invitación. Devuelve { ok, data } o { ok:false, why } */
const fmtWhen = (ms) => new Date(ms).toLocaleString('es-ES', { timeZone: CONFIG.tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** activating = la invitación llega ahora (enlace, QR o código pegado): se mira también el plazo para activarla */
async function verifyInvite(token, pubJwk, revoked = [], app = 'pg', activating = false) {
  try {
    const [p, sig] = token.split('.');
    const key = await crypto.subtle.importKey('jwk', pubJwk, ALG, false, ['verify']);
    if (!await crypto.subtle.verify(SIGN, key, unb64u(sig), utf8(p))) return { ok: false, why: 'Esta invitación no es válida.' };
    const data = JSON.parse(new TextDecoder().decode(unb64u(p)));
    if (data.a !== 'ambas' && data.a !== app) return { ok: false, why: `Esta invitación es solo para ${INV.apps[data.a] || 'otra app'}.` };
    if (revoked.includes(data.id)) return { ok: false, why: 'Esta invitación se ha anulado. Pide otra a quien te la envió.' };
    if (data.x && data.x < todayYMD()) return { ok: false, why: `Esta invitación caducó el ${data.x.split('-').reverse().join('/')}.` };
    if (activating && data.t && Date.now() > data.t) return { ok: false, why: `Esta invitación había que activarla antes del ${fmtWhen(data.t)}. Pide otra a quien te la envió.` };
    return { ok: true, data };
  } catch {
    return { ok: false, why: 'El código de invitación está incompleto o mal copiado.' };
  }
}

/** invitaciones.json del repositorio (con copia para funcionar sin red) */
async function loadInviteConfig() {
  try {
    const r = await fetch(INV.file, { cache: 'no-cache' });
    if (r.status === 404) return { pub: null, revoked: [], online: true };
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    invSet(INV.ls.pub, j.clavePublica || null);
    invSet(INV.ls.revoked, j.revocadas || []);
    return { pub: j.clavePublica || null, revoked: j.revocadas || [], online: true };
  } catch {
    return { pub: invGet(INV.ls.pub), revoked: invGet(INV.ls.revoked) || [], online: false };
  }
}

/* ---------- puerta de entrada ---------- */
const inv = { state: 'pending', data: null };

async function checkAccess(pasted = null) {
  // Invitación que llega en el enlace: se quita de la barra de direcciones
  const fromUrl = extractToken(location.hash);
  if (fromUrl) history.replaceState(null, '', location.pathname + location.search);
  const cfg = await loadInviteConfig();
  const admin = invGet(INV.ls.admin);
  if (!cfg.pub) { inv.state = 'open'; return hideGate(); }                       // sin configurar: abierta
  if (admin && JSON.stringify(admin.pub) === JSON.stringify(cfg.pub)) { inv.state = 'owner'; keysChanged(); return hideGate(); }
  const stored = invGet(INV.ls.token);
  // Invitación nueva (enlace, QR o pegada): se comprueba también el plazo para activarla
  const cand = pasted || fromUrl;
  let why = '';
  if (cand && cand !== stored) {
    const r = await verifyInvite(cand, cfg.pub, cfg.revoked, 'pg', true);
    if (r.ok) {
      invSet(INV.ls.token, cand);
      inv.state = 'guest'; inv.data = r.data;
      hideGate(); welcome(r.data, cand);
      return;
    }
    why = r.why;
  }
  // Invitación ya activada en este móvil: sin plazo de activación
  if (stored) {
    const res = await verifyInvite(stored, cfg.pub, cfg.revoked, 'pg');
    if (res.ok) {
      inv.state = 'guest'; inv.data = res.data;
      hideGate();
      if (why) toast(why, 6000);
      return;
    }
    invSet(INV.ls.token, null);
    why = why || res.why;
  }
  return showGate(why);
}

function showGate(msg = '') {
  inv.state = 'locked';
  let g = document.getElementById('invGate');
  if (!g) {
    g = document.createElement('div');
    g.id = 'invGate';
    g.className = 'inv-gate';
    g.setAttribute('role', 'dialog');
    g.setAttribute('aria-modal', 'true');
    g.innerHTML = `<div class="inv-card">
      <img src="icon-192.png" alt="" width="72" height="72">
      <h1>Pesca Galicia es privada</h1>
      <p>Para usarla necesitas una invitación. Abre el enlace o escanea el código QR que te enviaron, o pega aquí el código.</p>
      <textarea id="invCode" rows="3" placeholder="Pega aquí el enlace o el código" aria-label="Enlace o código de invitación"></textarea>
      <p id="invMsg" class="inv-msg" aria-live="polite"></p>
      <button id="invGo" class="btn primary full" type="button">Entrar</button>
      <details class="inv-owner">
        <summary>¿Eres el dueño de la app?</summary>
        <p>Si has borrado los datos del navegador o cambiado de móvil, restaura la copia de las llaves que guardaste (el fichero <b>llaves_pesca_galicia_….json</b>).</p>
        <label class="btn secondary full cc-file">Restaurar copia de las llaves<input id="invGateRestore" type="file" accept=".json,application/json" hidden></label>
      </details>
    </div>`;
    document.body.appendChild(g);
    g.querySelector('#invGo').addEventListener('click', async () => {
      const t = extractToken(g.querySelector('#invCode').value);
      if (!t) { g.querySelector('#invMsg').textContent = 'Eso no parece un enlace ni un código de invitación.'; return; }
      await checkAccess(t);
    });
    g.querySelector('#invGateRestore').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; e.target.value = '';
      if (!f) return;
      const msg = g.querySelector('#invMsg');
      try { msg.textContent = await restoreOwnerKeys(await f.text()); await checkAccess(); }
      catch (err) { msg.textContent = err.message; }
    });
  }
  g.querySelector('#invMsg').textContent = msg;
  g.hidden = false;
}
function hideGate() {
  const g = document.getElementById('invGate'); if (g) g.hidden = true;
  // Solo el dueño gestiona invitaciones (o cualquiera mientras no estén activadas)
  const show = inv.state === 'owner' || inv.state === 'open';
  ['#btnInvites'].forEach((sel) => {
    const el = document.querySelector(sel); if (!el) return;
    el.hidden = !show;
    const prev = [el.previousElementSibling, el.previousElementSibling?.previousElementSibling];
    prev.forEach((p) => { if (p && (p.classList.contains('dlg-sub') || p.classList.contains('hint'))) p.hidden = !show; });
  });
}

function welcome(data, token) {
  const lq = data.a === 'ambas' && data.l;
  toast(`Bienvenido${data.n ? `, ${data.n}` : ''}. Ya puedes usar Pesca Galicia.`, 5000);
  if (lq) {
    const el = document.createElement('div');
    el.className = 'inv-also';
    el.innerHTML = `<span>Tu invitación también vale para «Lo que hemos pescado».</span>
      <a class="btn primary sm" href="${esc(data.l)}#inv=${token}" target="_blank" rel="noopener">Abrirla</a>
      <button class="btn secondary sm" type="button" aria-label="Cerrar">✕</button>`;
    el.querySelector('button').onclick = () => el.remove();
    document.body.appendChild(el);
  }
}

/* ---------- copia de las llaves en Google Drive ----------
   Cada vez que cambia lo que lleva la copia (llaves, llave de datos, lista de
   invitaciones, dirección de la app de capturas), se sube sola a Drive:
   «Datos app pesca en Galicia/llaves pesca en Galicia dd-mm-aaaa hh:mm:ss.json»,
   y se comprueba volviéndola a leer. Si Drive pide iniciar sesión, sale un aviso
   con un botón (la ventana de Google solo se abre con un toque). */
const KEYS_DRIVE = 'pg.invDriveBackup';   // { sig, at, name } de la última copia comprobada
function backupText() {
  const a = invGet(INV.ls.admin);
  return JSON.stringify({ ...a, lista: invGet(INV.ls.list) || [], eliminadas: invGet(INV.ls.purged) || [], lqUrl: invGet(INV.ls.lqUrl) }, null, 2);
}
async function backupSig() {
  const a = invGet(INV.ls.admin);
  const core = JSON.stringify({ a, l: invGet(INV.ls.list) || [], e: invGet(INV.ls.purged) || [], u: invGet(INV.ls.lqUrl) });
  return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(core)))).slice(0, 24);
}
var kbTimer = null, kbBusy = false;   // var: invSet puede llamar a keysChanged antes de llegar aquí
function keysChanged() { clearTimeout(kbTimer); kbTimer = setTimeout(() => keysToDrive(), 1500); }
const fmtWhenS = (ms) => new Date(ms).toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'medium' });
/** ¿Hace falta una copia nueva en Drive? */
async function keysPending() {
  if (!invGet(INV.ls.admin)) return false;
  return invGet(KEYS_DRIVE)?.sig !== await backupSig();
}
/**
 * Sube la copia a Drive si hace falta (o siempre, si force).
 * tokenP: token pedido dentro de un toque; sin él solo funciona con la sesión de Drive abierta.
 */
async function keysToDrive({ force = false, tokenP = null } = {}) {
  if (kbBusy || !invGet(INV.ls.admin)) return;
  if (typeof PG_SYNC === 'undefined' || !PG_SYNC.saveKeysToDrive) return;
  if (!force && !await keysPending()) { keysBanner(null); return; }
  if (!PG_SYNC.driveConfigured()) { keysBanner('noconfig'); return; }
  kbBusy = true;
  keysBanner('busy');
  try {
    const sig = await backupSig();
    const r = await PG_SYNC.saveKeysToDrive(backupText(), { tokenP });
    invSet(KEYS_DRIVE, { sig, at: Date.now(), name: r.name, size: r.size });
    keysBanner(null);
    toast(`✓ Copia de las llaves guardada y comprobada en tu Drive: «${r.folder}/${r.name}»`, 9000);
  } catch (e) {
    keysBanner(e.kind === 'login' || e.kind === 'offline' || e.kind === 'noconfig' ? e.kind : 'error', e.message);
    if (tokenP) toast(e.kind === 'offline' ? 'Sin conexión: la copia se guardará en Drive cuando vuelvas a tener internet.' : `No se pudo guardar la copia en Drive: ${e.message}`, 8000);
  } finally {
    kbBusy = false;
    if (document.querySelector('#invBody #invDriveSt')) renderInvites();
  }
}
/** Aviso fijo abajo cuando la copia está pendiente; kind null lo quita */
function keysBanner(kind, msg = '') {
  let el = document.getElementById('invKeysBar');
  if (!kind || kind === 'busy') { if (el && !kind) el.remove(); if (el && kind) el.querySelector('span').textContent = 'Guardando la copia de las llaves en Drive…'; return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'invKeysBar'; el.className = 'inv-also inv-keys';
    document.body.appendChild(el);
  }
  const txt = {
    login: 'Han cambiado tus llaves o invitaciones: falta guardar la copia en tu Drive.',
    offline: 'Sin conexión: la copia de las llaves se guardará en Drive cuando vuelvas a tener internet.',
    noconfig: 'Para guardar la copia de las llaves en Drive hace falta conectar Google Drive (Ajustes). Mientras, descárgala en Invitaciones.',
    error: `No se pudo guardar la copia de las llaves en Drive${msg ? `: ${msg.replace(/\.$/, '')}` : ''}.`,
  }[kind] || '';
  el.innerHTML = `<span>${esc(txt)}</span>
    ${kind === 'noconfig' ? '' : '<button class="btn primary sm" type="button" data-kb="go">Guardar en Drive</button>'}
    <button class="btn secondary sm" type="button" data-kb="x" aria-label="Cerrar">✕</button>`;
  el.querySelector('[data-kb="x"]').onclick = () => el.remove();
  el.querySelector('[data-kb="go"]')?.addEventListener('click', () => {
    const tokenP = PG_SYNC.getToken(true); tokenP.catch(() => {});   // la ventana de Google, dentro del toque
    keysToDrive({ force: true, tokenP });
  });
}
window.addEventListener('online', () => { if (inv.state === 'owner') keysChanged(); });

/**
 * Restaura la copia de las llaves desde la pantalla de entrada.
 * Solo se acepta si la llave pública es la publicada en invitaciones.json y la
 * privada firma de verdad con ella (así no basta con copiar la llave pública).
 */
async function restoreOwnerKeys(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('Ese fichero no es una copia de las llaves.'); }
  if (!j?.priv?.d || !j?.pub?.x) throw new Error('Ese fichero no es una copia de las llaves.');
  const cfg = await loadInviteConfig();
  if (cfg.pub && JSON.stringify({ x: j.pub.x, y: j.pub.y }) !== JSON.stringify({ x: cfg.pub.x, y: cfg.pub.y })) {
    throw new Error('Esa copia es de otras llaves: no coincide con la que está publicada en invitaciones.json.');
  }
  try {
    const algo = { name: 'ECDSA', namedCurve: 'P-256' };
    const priv = await crypto.subtle.importKey('jwk', j.priv, algo, false, ['sign']);
    const pub = await crypto.subtle.importKey('jwk', cfg.pub || j.pub, algo, false, ['verify']);
    const probe = crypto.getRandomValues(new Uint8Array(32)), h = { name: 'ECDSA', hash: 'SHA-256' };
    if (!await crypto.subtle.verify(h, pub, await crypto.subtle.sign(h, priv, probe), probe)) throw new Error();
  } catch { throw new Error('La llave privada de esa copia no es válida.'); }
  invSet(INV.ls.admin, { priv: j.priv, pub: j.pub, created: j.created, ...(j.dataKey ? { dataKey: j.dataKey } : {}) });
  invSet(INV.ls.list, j.lista || []);
  invSet(INV.ls.purged, j.eliminadas || []);
  if (j.lqUrl) invSet(INV.ls.lqUrl, j.lqUrl);
  setTimeout(() => toast('Llaves restauradas: vuelves a entrar como dueño en las dos apps.', 6000), 300);
  return 'Llaves restauradas.';
}

/* ---------- pantalla del dueño: crear y revocar invitaciones ---------- */
async function createKeys() {
  const kp = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
  invSet(INV.ls.admin, { priv, pub, created: new Date().toISOString() });
  invSet(INV.ls.list, []);
  invSet(INV.ls.purged, []);
}

/**
 * Llave de datos (AES-256) del dueño: cifra lo pescado que publica «Lo que hemos pescado»
 * (datos.json). Solo la llevan las invitaciones con «Puede ver lo pescado». Va en la copia de las llaves.
 */
function ensureDataKey() {
  const admin = invGet(INV.ls.admin);
  if (!admin) throw new Error('Faltan las llaves del dueño');
  if (!admin.dataKey) { admin.dataKey = b64u(crypto.getRandomValues(new Uint8Array(32))); invSet(INV.ls.admin, admin); }
  return admin.dataKey;
}

async function signInvite(data) {
  const admin = invGet(INV.ls.admin);
  const key = await crypto.subtle.importKey('jwk', admin.priv, ALG, false, ['sign']);
  const p = b64u(utf8(JSON.stringify(data)));
  const sig = await crypto.subtle.sign(SIGN, key, utf8(p));
  return `${p}.${b64u(sig)}`;
}

const pgUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

function inviteLink(rec) {
  const base = rec.a === 'lq' ? (invGet(INV.ls.lqUrl) || '') : pgUrl();
  return `${base}#inv=${rec.token}`;
}

function configJson() {
  const admin = invGet(INV.ls.admin);
  const list = invGet(INV.ls.list) || [];
  return JSON.stringify({
    _leeme: 'Fichero de invitaciones de Pesca Galicia y Lo que hemos pescado. Lo genera la app (Ajustes → Invitaciones). Súbelo a la raíz del repositorio de Pesca Galicia sin cambiarlo.',
    version: 1,
    actualizado: new Date().toISOString(),
    clavePublica: admin.pub,
    revocadas: [...new Set([...list.filter((x) => x.revocada).map((x) => x.id), ...(invGet(INV.ls.purged) || [])])],
  }, null, 2);
}

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

/* ---------- Publicar invitaciones.json en GitHub desde la app ----------
   Con una llave de acceso de GitHub limitada a este repositorio (permiso
   Contents: Read and write), la app sube el fichero sola por la API de
   GitHub, que admite peticiones desde el navegador. La llave solo se guarda
   en el móvil del dueño (no va en el repositorio ni en la copia de las llaves). */
function ghRepoGuess() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split('/').filter(Boolean)[0];
  return m && repo && !/\.html$/.test(repo) ? `${m[1]}/${repo}` : '';
}
const ghConfigured = () => { const g = invGet(INV.ls.gh); return !!(g?.token && g?.repo); };
function ghError(status, repo) {
  const e = new Error({
    401: 'La llave de GitHub no es válida o ha caducado. Crea otra y pégala aquí.',
    403: 'La llave de GitHub no tiene permiso para escribir (Contents: Read and write).',
    404: `No encuentro el repositorio ${repo} o la llave no tiene acceso a él.`,
    422: 'GitHub ha rechazado el fichero. Vuelve a intentarlo.',
  }[status] || `GitHub ha respondido con un error (${status}).`);
  e.status = status;
  return e;
}
async function ghPublish() {
  const gh = invGet(INV.ls.gh);
  if (!gh?.token || !gh?.repo) throw new Error('Falta la llave de GitHub');
  const url = `https://api.github.com/repos/${gh.repo}/contents/invitaciones.json`;
  const H = { Authorization: `Bearer ${gh.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  const text = configJson();
  const sha = async () => {
    const r = await fetch(url, { headers: H, cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw ghError(r.status, gh.repo);
    return (await r.json()).sha;
  };
  const put = async (s) => fetch(url, {
    method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `Invitaciones actualizadas desde la app (${todayYMD()})`, content: btoa(String.fromCharCode(...utf8(text))), ...(s ? { sha: s } : {}) }),
  });
  let r;
  try {
    r = await put(await sha());
    if (r.status === 409 || r.status === 422) r = await put(await sha());   // alguien lo cambió entre medias
  } catch (e) {
    if (e.status) throw e;
    throw new Error('No hay conexión con GitHub. Se subirá cuando pulses «Publicar ahora» con cobertura.');
  }
  if (!r.ok) throw ghError(r.status, gh.repo);
  const j = JSON.parse(text);
  invSet(INV.ls.ghLast, { at: Date.now(), pub: j.clavePublica, revocadas: j.revocadas });
}
async function autoPublish() {
  if (!ghConfigured()) return false;
  toast('Subiendo a GitHub…', 3000);
  try {
    await ghPublish();
    toast('Subido a GitHub. Tendrá efecto en unos minutos, cuando GitHub Pages lo publique.', 6000);
    return true;
  } catch (e) {
    toast(e.message, 8000);
    return false;
  } finally {
    if (!$('#invScreen').hidden) renderInvites();
  }
}

function loadQrLib() {
  if (window.qrcode) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'qrcode.js';
    s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar el generador de QR'));
    document.head.appendChild(s);
  });
}
async function qrSvg(text) {
  await loadQrLib();
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

async function renderInvites() {
  const body = $('#invBody');
  const admin = invGet(INV.ls.admin);
  const cfg = await loadInviteConfig();
  const published = admin && cfg.pub && JSON.stringify(cfg.pub) === JSON.stringify(admin.pub);
  // Subido a GitHub pero GitHub Pages aún no lo sirve
  const last = invGet(INV.ls.ghLast);
  const localRev = admin ? JSON.parse(configJson()).revocadas.slice().sort().join(',') : '';
  const deploying = !!(admin && last && JSON.stringify(last.pub) === JSON.stringify(admin.pub)
    && last.revocadas.slice().sort().join(',') === localRev
    && !(published && cfg.online && [...cfg.revoked].sort().join(',') === localRev));
  const lastHM = last ? new Date(last.at).toLocaleTimeString('es-ES', { timeZone: CONFIG.tz, hour: '2-digit', minute: '2-digit' }) : '';
  const slow = deploying && Date.now() - last.at > 15 * 60 * 1000;
  const kd = invGet(KEYS_DRIVE), kPend = admin ? await keysPending() : false;
  const keysStatusHtml = !kd
    ? '<p class="warn-text">Todavía no hay copia de las llaves en tu Drive.</p>'
    : `<p class="${kPend ? 'warn-text' : 'ok-text'}">${kPend ? 'Ha cambiado algo desde la última copia en Drive' : '✓ Copia de las llaves al día en tu Drive'}: «Datos app pesca en Galicia/${esc(kd.name)}», comprobada el ${fmtWhenS(kd.at)}.</p>`;
  const gh = invGet(INV.ls.gh);
  const list = invGet(INV.ls.list) || [];
  const lqUrl = invGet(INV.ls.lqUrl) || '';
  // Cambios de anulación que aún no están en el invitaciones.json publicado
  const pubRev = new Set(cfg.online ? cfg.revoked : []);
  const unpublished = published && cfg.online
    ? [...list.filter((x) => !!x.revocada !== pubRev.has(x.id)),
       ...(invGet(INV.ls.purged) || []).filter((id) => !pubRev.has(id)).map((id) => ({ id, label: 'una invitación eliminada', revocada: true }))]
    : [];

  if (!admin) {
    body.innerHTML = `<section class="block"><h2>Invitaciones</h2><div class="block-inner">
      <p style="margin-top:0">Ahora mismo cualquiera con la dirección puede usar las apps. Con invitaciones, solo podrá quien reciba un enlace o un código QR tuyo.</p>
      <ol class="inv-steps">
        <li>Crea tus llaves en este móvil (solo una vez). La privada se queda aquí: con ella firmas las invitaciones.</li>
        <li>Descarga <code>invitaciones.json</code> y súbelo al repositorio de Pesca Galicia. Desde ese momento las apps piden invitación.</li>
        <li>Crea una invitación para cada persona y envíale el enlace o el QR.</li>
      </ol>
      ${cfg.pub ? '<p class="note warn">El repositorio ya tiene unas llaves que no están en este móvil. Si las creaste en otro móvil, usa «Restaurar copia de las llaves».</p>' : ''}
      <div class="actions"><button id="invKeys" class="btn primary" type="button">Crear mis llaves</button>
        <label class="btn secondary cc-file">Restaurar copia de las llaves<input id="invRestore" type="file" accept=".json" hidden></label></div>
    </div></section>`;
  } else {
    body.innerHTML = `
    <section class="block"><h2>Estado <span class="src">${published ? 'activadas' : 'sin publicar'}</span></h2><div class="block-inner">
      ${deploying
        ? `<p class="${slow ? 'warn-text' : 'ok-text'}" style="margin-top:0">${slow
          ? `Subido a GitHub a las ${lastHM}, pero GitHub Pages aún no lo publica. Mira el despliegue en la pestaña Actions del repositorio.`
          : `Subido a GitHub a las ${lastHM}. GitHub Pages lo publicará en unos minutos; hasta entonces sigue valiendo lo anterior.`}</p>`
        : published && unpublished.length
        ? `<p class="warn-text" style="margin-top:0">Hay ${unpublished.length === 1 ? 'un cambio' : `${unpublished.length} cambios`} sin subir (${unpublished.map((x) => x.label || `${esc(x.n || 'sin nombre')}: ${x.revocada ? 'anulada' : 'reactivada'}`).join(', ')}). Hasta que ${ghConfigured() ? 'pulses «Publicar ahora»' : 'descargues y subas de nuevo <code>invitaciones.json</code>'}, no tiene${unpublished.length === 1 ? '' : 'n'} efecto.</p>`
        : published
        ? '<p class="ok-text" style="margin-top:0">Las invitaciones están activas y todo está subido: las apps piden invitación a quien no la tenga. Tú entras siempre desde este móvil.</p>'
        : `<p class="warn-text" style="margin-top:0">Falta subir <code>invitaciones.json</code> al repositorio de Pesca Galicia. Hasta entonces las apps siguen abiertas para todos.</p>`}
      ${!cfg.online ? '<p class="note warn">Sin conexión: no se puede comprobar qué está publicado.</p>' : ''}
      <div class="actions">${ghConfigured()
        ? `<button id="invPublish" class="btn ${published && !unpublished.length && !deploying ? 'secondary' : 'primary'}" type="button">Publicar ahora</button>`
        : `<button id="invJson" class="btn ${published && !unpublished.length ? 'secondary' : 'primary'}" type="button">Descargar invitaciones.json</button>`}
        <button id="invBackup" class="btn secondary" type="button">Copia de las llaves</button></div>
      <div id="invDriveSt" class="inv-drive">${keysStatusHtml}
        <button id="invBackupDrive" class="btn secondary" type="button">Guardar copia en Drive ahora</button></div>
      <p class="note">Tú entras siempre en las dos apps desde este móvil. En otro móvil tuyo, usa «Restaurar copia de las llaves» o créate una invitación.</p>
      <p class="note">La copia de las llaves se guarda sola en tu Drive (carpeta «Datos app pesca en Galicia») cada vez que cambia algo, y se comprueba. Si la pierdes, tendrás que crear llaves nuevas y volver a invitar a todos. No se la envíes a nadie: con ella se pueden crear invitaciones y leer lo pescado.</p>
      <label class="field"><span>Dirección de «Lo que hemos pescado» (para las invitaciones de las dos apps)</span>
        <input id="invLqUrl" type="url" value="${esc(lqUrl)}" placeholder="https://githubmio.github.io/…/"></label>
    </div></section>
    <section class="block"><h2>Publicar en GitHub desde el móvil <span class="src">${ghConfigured() ? 'activado' : 'opcional'}</span></h2><div class="block-inner">
      ${ghConfigured() ? `
        <p class="ok-text" style="margin-top:0">Activado para <b>${esc(gh.repo)}</b>: al anular, reactivar o eliminar invitaciones, la app sube sola <code>invitaciones.json</code>.${last ? ` Última subida: ${esc(new Date(last.at).toLocaleString('es-ES', { timeZone: CONFIG.tz, dateStyle: 'short', timeStyle: 'short' }))}.` : ''}</p>
        <div class="actions"><button id="invJson" class="btn secondary sm" type="button">Descargar invitaciones.json</button>
          <button id="invGhOff" class="btn secondary sm danger" type="button">Quitar la llave de GitHub</button></div>`
      : `
        <p style="margin-top:0">Así no tendrás que descargar y subir el fichero a mano: la app lo sube sola cada vez que anules, reactives o elimines una invitación.</p>
        <details class="inv-gh-help"><summary>Cómo crear la llave de GitHub (una vez, 2 minutos)</summary>
          <ol class="inv-steps">
            <li>Abre <b>github.com/settings/personal-access-tokens/new</b> (en el móvil, mejor en modo «sitio de escritorio»).</li>
            <li><b>Token name</b>: «Invitaciones Pesca Galicia». <b>Expiration</b>: la más larga que te deje; cuando caduque, crea otra igual.</li>
            <li><b>Repository access</b> → <b>Only select repositories</b> → elige <b>${esc(ghRepoGuess().split('/')[1] || 'pesca_galicia')}</b> y también el de «Lo que hemos pescado», para que esa app pueda publicar lo pescado cifrado.</li>
            <li><b>Permissions</b> → <b>Repository permissions</b> → <b>Contents</b> → <b>Read and write</b>. Nada más.</li>
            <li><b>Generate token</b>, copia el texto que empieza por <code>github_pat_</code> y pégalo aquí abajo.</li>
          </ol>
          <p class="note">Esa llave solo puede cambiar ficheros de ese repositorio. Se guarda únicamente en este móvil: no va en la copia de las llaves ni se envía a nadie más que a GitHub. Si pierdes el móvil, bórrala en la misma página de GitHub.</p>
        </details>
        <label class="field"><span>Repositorio</span><input id="invGhRepo" type="text" value="${esc(ghRepoGuess())}" placeholder="usuario/repositorio" autocapitalize="off" autocomplete="off"></label>
        <label class="field"><span>Llave de GitHub</span><input id="invGhToken" type="password" placeholder="github_pat_…" autocapitalize="off" autocomplete="off"></label>
        <button id="invGhSave" class="btn primary full" type="button">Guardar y publicar ahora</button>`}
    </div></section>
    <section class="block"><h2>Nueva invitación</h2><div class="block-inner">
      <label class="field"><span>Para quién</span><input id="invName" type="text" maxlength="40" placeholder="Nombre"></label>
      <div class="row">
        <label class="field"><span>Apps</span><select id="invApp">
          <option value="ambas">Las dos apps</option><option value="pg">Solo Pesca Galicia</option><option value="lq">Solo Lo que hemos pescado</option></select></label>
        <label class="field"><span>Activar antes de</span><select id="invAct">
          <option value="10">10 minutos (que la escanee delante de ti)</option><option value="60">1 hora</option><option value="1440">1 día</option><option value="10080">1 semana</option><option value="">Sin plazo</option></select></label>
        <label class="field"><span>Puede usar la app</span><select id="invExp">
          <option value="">Siempre</option><option value="1">1 día</option><option value="7">1 semana</option><option value="30">1 mes</option><option value="365">1 año</option></select></label>
      </div>
      <label class="inv-data" id="invDataRow"><input id="invData" type="checkbox">
        <span><b>Puede ver lo pescado</b> en «Lo que hemos pescado» (tus jornadas y capturas). Sin marcar, esa persona ve la app vacía, solo con lo que apunte ella.</span></label>
      <button id="invNew" class="btn primary full" type="button">Crear invitación</button>
      <div id="invOut"></div>
    </div></section>
    <section class="block"><h2>Invitaciones creadas <span class="src">${list.filter((x) => !x.revocada).length} activas</span></h2><div class="block-inner">
      ${list.length ? `<ul class="inv-list">${list.slice().reverse().map((x) => `
        <li class="${x.revocada ? 'is-rev' : ''}">
          <div><b>${esc(x.n || 'Sin nombre')}</b> · ${esc(INV.apps[x.a])}<br><small>${x.a !== 'pg' ? (x.k ? '<b class="ok-text">ve lo pescado</b> · ' : 'app vacía · ') : ''}Creada ${esc(x.c)}${x.t ? ` · activar antes del ${esc(fmtWhen(x.t))}` : ''}${x.x ? ` · hasta ${esc(x.x)}` : ''}${x.revocada ? (published && cfg.online && !pubRev.has(x.id) ? ' · <b class="warn-text">anulada, falta subir</b>' : ' · <b>anulada</b>') : (published && cfg.online && pubRev.has(x.id) ? ' · <b class="warn-text">reactivada, falta subir</b>' : '')}</small></div>
          <div class="inv-acts">${x.revocada
            ? `<button class="btn secondary sm" data-unrev="${esc(x.id)}" type="button">Reactivar</button><button class="btn secondary sm danger" data-del="${esc(x.id)}" type="button">Eliminar</button>`
            : `<button class="btn secondary sm" data-show="${esc(x.id)}" type="button">Ver QR</button><button class="btn secondary sm danger" data-rev="${esc(x.id)}" type="button">Anular</button>`}</div>
        </li>`).join('')}</ul>
        ${list.filter((x) => x.revocada).length > 1 ? '<div class="actions"><button id="invDelAll" class="btn secondary sm danger" type="button">Eliminar todas las anuladas</button></div>' : ''}
        <p class="note">«Eliminar» quita de la lista una invitación anulada; sigue anulada para siempre y no se puede reactivar. «Anular» solo lo apunta en este móvil. Deja de valer cuando subes el nuevo <code>invitaciones.json</code> a GitHub, GitHub Pages lo publica (unos minutos) y ese móvil vuelve a abrir la app con conexión.</p>`
        : '<p class="note">Todavía no has creado ninguna.</p>'}
    </div></section>`;
  }
  bindInvites();
}

async function showInvite(rec) {
  const out = $('#invOut') || $('#invBody');
  const link = inviteLink(rec);
  const missingLq = rec.a === 'lq' && !invGet(INV.ls.lqUrl);
  out.innerHTML = `<div class="inv-show">
    <p><b>Invitación para ${esc(rec.n || 'sin nombre')}</b> · ${esc(INV.apps[rec.a])}${rec.x ? ` · puede usar la app hasta el ${esc(rec.x)}` : ''}</p>
    ${rec.t ? (Date.now() > rec.t
      ? `<p class="note warn">El plazo para activarla terminó el ${esc(fmtWhen(rec.t))}: este QR ya no sirve en móviles nuevos (quien ya la activó sigue entrando). Crea otra si hace falta.</p>`
      : `<p class="note"><b>Hay que activarla antes del ${esc(fmtWhen(rec.t))}.</b> Después, una foto del QR o el enlace reenviado ya no sirven en otro móvil.</p>`) : ''}
    ${missingLq ? '<p class="note warn">Pon arriba la dirección de «Lo que hemos pescado» para que el enlace funcione.</p>' : ''}
    <div class="inv-qr">${await qrSvg(link)}</div>
    <textarea readonly rows="3" aria-label="Enlace de invitación">${esc(link)}</textarea>
    <div class="actions"><button class="btn primary" data-share type="button">Compartir</button><button class="btn secondary" data-copy type="button">Copiar enlace</button></div>
    ${rec.a === 'ambas' ? '<p class="note">Con este enlace entra en Pesca Galicia; desde allí la app le ofrece abrir «Lo que hemos pescado» con la misma invitación.</p>' : ''}
  </div>`;
  out.querySelector('[data-copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Enlace copiado'); }
    catch { out.querySelector('textarea').select(); toast('Selecciónalo y cópialo'); }
  };
  out.querySelector('[data-share]').onclick = async () => {
    const text = `Te invito a ${INV.apps[rec.a] === 'Las dos apps' ? 'Pesca Galicia y Lo que hemos pescado' : INV.apps[rec.a]}. Abre este enlace en Chrome:`;
    if (navigator.share) { try { await navigator.share({ title: 'Invitación', text, url: link }); } catch { /* cancelado */ } }
    else { try { await navigator.clipboard.writeText(`${text} ${link}`); toast('Mensaje copiado'); } catch { toast('Copia el enlace a mano'); } }
  };
  out.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function bindInvites() {
  const body = $('#invBody');
  body.querySelector('#invKeys')?.addEventListener('click', async () => {
    try { await createKeys(); toast('Llaves creadas. Guarda la copia de las llaves y publica invitaciones.json.'); renderInvites(); if (ghConfigured()) autoPublish(); }
    catch (e) { toast(`No se pudieron crear las llaves: ${e.message}`); }
  });
  body.querySelector('#invRestore')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result);
        if (!j.priv?.d || !j.pub?.x) throw new Error();
        invSet(INV.ls.admin, { priv: j.priv, pub: j.pub, created: j.created, ...(j.dataKey ? { dataKey: j.dataKey } : {}) });
        invSet(INV.ls.list, j.lista || []);
        invSet(INV.ls.purged, j.eliminadas || []);
        if (j.lqUrl) invSet(INV.ls.lqUrl, j.lqUrl);
        toast('Llaves restauradas'); renderInvites();
      } catch { toast('Ese fichero no es una copia de las llaves'); }
    };
    r.readAsText(f);
  });
  body.querySelector('#invJson')?.addEventListener('click', () => download('invitaciones.json', configJson()));
  body.querySelector('#invPublish')?.addEventListener('click', autoPublish);
  body.querySelector('#invGhOff')?.addEventListener('click', async () => {
    if (!await pgAsk({ title: '¿Quitar la llave de GitHub?', text: 'Se borra de este móvil. Tendrás que volver a subir invitaciones.json a mano.', ok: 'Quitar', danger: true })) return;
    invSet(INV.ls.gh, null); toast('Llave de GitHub quitada de este móvil'); renderInvites();
  });
  body.querySelector('#invGhSave')?.addEventListener('click', async () => {
    const repo = $('#invGhRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, '');
    const token = $('#invGhToken').value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { toast('Escribe el repositorio como usuario/repositorio'); return; }
    if (token.length < 20) { toast('Pega la llave completa (empieza por github_pat_)'); return; }
    invSet(INV.ls.gh, { repo, token });
    toast('Comprobando la llave y subiendo a GitHub…', 3000);
    try {
      await ghPublish();
      toast('Listo: invitaciones.json subido a GitHub. Desde ahora se sube solo.', 6000);
      renderInvites();
    } catch (e) {
      invSet(INV.ls.gh, null);                     // si falla, no se guarda
      toast(e.message, 8000);
      await renderInvites();
      $('#invGhRepo').value = repo; $('#invGhToken').value = token;   // para corregir sin volver a escribirlo
    }
  });
  body.querySelector('#invBackupDrive')?.addEventListener('click', () => {
    if (!PG_SYNC.driveConfigured()) { toast('Primero conecta Google Drive en Ajustes (hace falta el ID de cliente de Google).', 7000); return; }
    const tokenP = PG_SYNC.getToken(true); tokenP.catch(() => {});   // la ventana de Google, dentro del toque
    keysToDrive({ force: true, tokenP });
  });
  body.querySelector('#invBackup')?.addEventListener('click', () => {
    const a = invGet(INV.ls.admin);
    download(`llaves_pesca_galicia_${todayYMD()}.json`, JSON.stringify({ ...a, lista: invGet(INV.ls.list) || [], eliminadas: invGet(INV.ls.purged) || [], lqUrl: invGet(INV.ls.lqUrl) }, null, 2));
  });
  body.querySelector('#invLqUrl')?.addEventListener('change', (e) => {
    let u = e.target.value.trim();
    if (u && !/\/$/.test(u)) u += '/';
    invSet(INV.ls.lqUrl, u || null);
    e.target.value = u;
  });
  const dataRow = () => { const r = $('#invDataRow'); if (r) r.hidden = $('#invApp').value === 'pg'; };
  body.querySelector('#invApp')?.addEventListener('change', dataRow); dataRow();
  body.querySelector('#invNew')?.addEventListener('click', async () => {
    const a = $('#invApp').value;
    const lq = invGet(INV.ls.lqUrl);
    if (a !== 'pg' && !lq) { toast('Pon primero la dirección de «Lo que hemos pescado»'); $('#invLqUrl').focus(); return; }
    const days = +$('#invExp').value;
    const data = {
      v: 1, id: (crypto.randomUUID?.() || String(Math.random()).slice(2)).replace(/-/g, '').slice(0, 10),
      n: $('#invName').value.trim().slice(0, 40), a, c: todayYMD(),
      x: days ? (typeof addDays === 'function' ? addDays(todayYMD(), days) : null) : null,
    };
    if (a === 'ambas') data.l = lq;
    if (a !== 'pg' && $('#invData').checked) data.k = ensureDataKey();   // podrá descifrar lo pescado
    const act = +$('#invAct').value;
    if (act) data.t = Date.now() + act * 60000;
    const rec = { ...data, token: await signInvite(data), revocada: false };
    const list = invGet(INV.ls.list) || [];
    list.push(rec);
    invSet(INV.ls.list, list);
    await renderInvites();
    showInvite(rec);
  });
  body.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => showInvite((invGet(INV.ls.list) || []).find((x) => x.id === b.dataset.show))));
  const setRev = (id, v) => {
    const list = invGet(INV.ls.list) || [];
    const x = list.find((y) => y.id === id); if (!x) return;
    x.revocada = v; invSet(INV.ls.list, list);
    if (ghConfigured()) { renderInvites(); autoPublish(); return; }
    toast(v ? 'Anulada en este móvil. Para que deje de valer, descarga invitaciones.json y súbelo a GitHub.' : 'Reactivada en este móvil. Descarga invitaciones.json y súbelo a GitHub.', 7000);
    renderInvites();
  };
  body.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', () => setRev(b.dataset.rev, true)));
  // Eliminar anuladas: salen de la lista pero su código queda anulado para siempre
  const purge = async (ids) => {
    const list = invGet(INV.ls.list) || [];
    const del = list.filter((x) => x.revocada && ids.includes(x.id));
    if (!del.length) return;
    const msg = del.length === 1
      ? `¿Eliminar la invitación de ${del[0].n || 'sin nombre'}? Seguirá anulada para siempre y no se podrá reactivar.`
      : `¿Eliminar las ${del.length} invitaciones anuladas? Seguirán anuladas para siempre y no se podrán reactivar.`;
    if (!await pgAsk({ title: 'Confirmar', text: msg, ok: 'Sí, seguir', danger: /borrar|eliminar|anular|nuevas/i.test(msg) })) return;
    invSet(INV.ls.purged, [...new Set([...(invGet(INV.ls.purged) || []), ...del.map((x) => x.id)])]);
    invSet(INV.ls.list, list.filter((x) => !del.includes(x)));
    toast(del.length === 1 ? 'Invitación eliminada' : `${del.length} invitaciones eliminadas`);
    renderInvites();
    autoPublish();
  };
  body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => purge([b.dataset.del])));
  body.querySelector('#invDelAll')?.addEventListener('click', () => purge((invGet(INV.ls.list) || []).filter((x) => x.revocada).map((x) => x.id)));
  body.querySelectorAll('[data-unrev]').forEach((b) => b.addEventListener('click', () => setRev(b.dataset.unrev, false)));
}

/** Botón de Ajustes para abrir «Lo que hemos pescado» (invitados de las dos apps y el dueño) */
function updLqLink() {
  const a = document.getElementById('btnOpenLq'); if (!a) return;
  let u = null;
  if (inv.state === 'guest') u = inv.data?.a === 'ambas' ? inv.data.l : null;
  else u = invGet(INV.ls.lqUrl);
  a.hidden = !u;
  if (u) a.href = u;   // misma dirección web: la app de capturas usa la invitación guardada aquí
}

function initInvites() {
  document.getElementById('btnSettings')?.addEventListener('click', updLqLink);
  // Sin esperar a la red: si ya se sabe que la app es privada y no hay invitación, la puerta sale al momento
  const pub = invGet(INV.ls.pub), admin = invGet(INV.ls.admin);
  if (pub && !invGet(INV.ls.token) && !extractToken(location.hash) && !(admin && JSON.stringify(admin.pub) === JSON.stringify(pub))) showGate();
  checkAccess();
  // Al volver a la app con conexión se repasa la lista de anuladas
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine && inv.state === 'guest') checkAccess(); });
  on('#btnInvites', 'click', () => {
    $('#dlgSettings')?.close();
    $('#invScreen').hidden = false;
    renderInvites();
  });
  on('#btnInvClose', 'click', () => { $('#invScreen').hidden = true; });
}
document.addEventListener('DOMContentLoaded', initInvites);
