import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signOut } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, orderBy, limit, onSnapshot, writeBatch } from 'firebase/firestore';

// Public web config for the renaissance-receipts Firebase project (not secret; access is enforced by firestore.rules).
// Vercel environment variables, if set, take priority.
const env = import.meta.env;
const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyBb8KvzUswdgbAMvxzycA4EYCF7GzrLv7s',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'renaissance-receipts-eb181.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'renaissance-receipts-eb181',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'renaissance-receipts-eb181.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '183056042468',
  appId: env.VITE_FIREBASE_APP_ID || '1:183056042468:web:cc1976806df2c26bc49ff1',
});
const auth = getAuth(app), db = getFirestore(app);

const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const money = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const DEFAULT_CARDS = [
  { id: 'green', name: 'Green', color: '#2f8f46', last4s: [], archived: false },
  { id: 'spark', name: 'Spark', color: '#e0a100', last4s: [], archived: false },
  { id: 'silver', name: 'Silver', color: '#9aa0a6', last4s: [], archived: false },
];
const denied = e => e?.code === 'permission-denied' || /permission|insufficient/i.test(e?.message || '');

/* ---------- language ---------- */
const ES = { add: 'Agregar compra', list: 'Transacciones', settings: 'Ajustes', signout: 'Salir', welcome: 'Entrar', gatehint: 'Escribe tu nombre y el código de la compañía.', yourname: 'Tu nombre', code: 'Código de la compañía', signin: 'Entrar', photo: 'Tomar foto del recibo', choose: 'Elegir de mis fotos', rmphoto: 'Quitar foto', noreceipt: '¿Sin recibo? Sáltate la foto y llena los datos. Sirve para pedidos en línea.', date: 'Fecha', amount: 'Monto total', store: 'Tienda o proveedor', job: 'PO o nombre del trabajo', last4: 'Últimos 4 de la tarjeta', why: 'Sin recibo porque', online: 'Pedido en línea', lost: 'Recibo perdido', phonebuy: 'Pedido por teléfono', other: 'Otro', acct: 'Cuenta de tarjeta', notes: 'Notas (opcional)', save: 'Guardar compra', unlogged: 'Sin registrar', logged: 'Registradas', all: 'Todas', mine: 'Solo mías', csv: 'Descargar CSV', copy: 'Copiar como tabla', bulk: 'Marcar todas como registradas', del: 'Borrar', close: 'Cerrar', savech: 'Guardar cambios', cancel: 'Cancelar',
  saved: 'Guardado. ¡Gracias!', missing: 'Falta: ', saving: 'Guardando…', uploading: 'Subiendo foto…', auto: 'Elegida por los últimos 4.', pickacct: 'Elige la cuenta si no sale sola.', noresults: 'Nada aquí.', loading: 'Cargando…', badcode: 'Ese código no es correcto.', needname: 'Escribe tu nombre.', noperm: 'No se pudo guardar. Vuelve a entrar con el código.', shown: 'mostradas', unloggedTot: 'sin registrar', mark: 'Marcar registrada', unmark: 'Marcar sin registrar', by: 'Por', noimg: 'Sin foto de recibo', retake: 'Tomar otra foto', allAccts: 'Todas las cuentas', allMonths: 'Todos los meses', locked: 'Ya está registrada. Pide a la oficina si hay que cambiarla.', offline: 'Sin conexión. Se guardará cuando vuelva la señal.' };
const EN = { saved: 'Saved. Thanks!', missing: 'Fill in: ', saving: 'Saving…', uploading: 'Uploading photo…', auto: 'Picked from the last 4.', pickacct: "Pick the account if it doesn't pick itself.", noresults: 'Nothing here.', loading: 'Loading…', badcode: "That code isn't right.", needname: 'Enter your name.', noperm: "Couldn't save. Sign in again with the code.", shown: 'shown', unloggedTot: 'unlogged', mark: 'Mark logged', unmark: 'Mark unlogged', by: 'By', noimg: 'No receipt photo', retake: 'Retake photo', allAccts: 'All accounts', allMonths: 'All months', locked: "This one's already logged. Ask the office if it needs a change.", offline: "You're offline. It'll save when you have signal." };
document.querySelectorAll('[data-t]').forEach(e => EN[e.dataset.t] = e.textContent);
let lang = store.get('rt-lang') || 'en';
const t = k => (lang === 'es' && ES[k]) || EN[k] || k;
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach(e => e.textContent = t(e.dataset.t));
  $('l-en').setAttribute('aria-pressed', lang === 'en'); $('l-es').setAttribute('aria-pressed', lang === 'es');
  showPhoto(!!photo); renderAcctPick(); render();
}
$('l-en').onclick = () => { lang = 'en'; store.set('rt-lang', lang); applyLang(); };
$('l-es').onclick = () => { lang = 'es'; store.set('rt-lang', lang); applyLang(); };

/* ---------- state ---------- */
let uid = null, role = null, myName = store.get('rt-name') || '';
let cards = DEFAULT_CARDS.slice(), rows = [], rowsLoaded = false;
let photo = null, acct = store.get('rt-acct'), acctAuto = false, status = 'un', editId = null;
let unsubs = [];
const isOffice = () => role === 'office';

function setStatus(msg, err, ms) { const s = $('status'); s.textContent = msg || ''; s.classList.toggle('hide', !msg); s.classList.toggle('err', !!err); if (ms) setTimeout(() => s.textContent === msg && setStatus(''), ms); }
const cardById = id => cards.find(c => c.id === id);
const cardName = r => cardById(r.card)?.name || r.cardName || '—';
const cardColor = id => cardById(id)?.color || '#888';
function msg(el, cls, text) { el.className = cls ? 'msg ' + cls : 'msg'; el.textContent = text; }

/* ---------- views ---------- */
const VIEWS = ['v-gate', 'v-setup', 'v-add', 'v-list', 'v-set'];
function show(v) { VIEWS.forEach(x => $(x).classList.toggle('hide', x !== v)); $('nav').classList.toggle('hide', !['v-add', 'v-list', 'v-set'].includes(v)); }
function route() {
  if (!role) return;
  let h = location.hash.slice(1) || 'add';
  if (h === 'settings' && !isOffice()) h = 'add';
  if (!['add', 'transactions', 'settings'].includes(h)) h = 'add';
  show(h === 'add' ? 'v-add' : h === 'transactions' ? 'v-list' : 'v-set');
  [['n-add', 'add'], ['n-list', 'transactions'], ['n-set', 'settings']].forEach(([n, k]) => h === k ? $(n).setAttribute('aria-current', 'page') : $(n).removeAttribute('aria-current'));
  if (h === 'settings') { draft = null; renderAccs(); loadCodes(); }
}
addEventListener('hashchange', route);

/* ---------- sign in ---------- */
async function boot(user) {
  uid = user.uid;
  setStatus(t('loading'));
  try {
    const st = await getDoc(doc(db, 'config', 'status'));
    if (!st.exists()) { setStatus(''); $('sName').value = myName; show('v-setup'); return; }
    const a = await getDoc(doc(db, 'access', uid));
    if (a.exists()) {
      const d = a.data();
      try { await getDoc(doc(db, 'config', 'cards')); role = d.role; myName = d.name || myName; return start(); }
      catch (e) { if (!denied(e)) throw e; }
    }
    setStatus(''); $('gName').value = myName; show('v-gate');
  } catch (e) { setStatus(e?.message || 'Could not connect.', true); }
}
$('gateForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('gName').value.trim(), code = $('gCode').value.trim(), m = $('gateMsg');
  if (!name) return msg(m, 'bad', t('needname'));
  if (!code) return msg(m, 'bad', t('badcode'));
  $('gateBtn').disabled = true; msg(m, '', t('loading'));
  let ok = null;
  for (const r of ['crew', 'office']) {
    try { await setDoc(doc(db, 'access', uid), { code, role: r, name, at: Date.now() }); ok = r; break; }
    catch (err) { if (!denied(err)) { msg(m, 'bad', err.message); $('gateBtn').disabled = false; return; } }
  }
  $('gateBtn').disabled = false;
  if (!ok) return msg(m, 'bad', t('badcode'));
  role = ok; myName = name; store.set('rt-name', name); $('gCode').value = ''; m.textContent = ''; m.className = '';
  start();
});
$('setupForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('sName').value.trim(), crew = $('sCrew').value.trim(), office = $('sOffice').value.trim(), m = $('setupMsg');
  if (!name) return msg(m, 'bad', 'Enter your name.');
  if (crew.length < 6) return msg(m, 'bad', 'The crew code needs at least 6 characters.');
  if (office.length < 8) return msg(m, 'bad', 'The office code needs at least 8 characters.');
  if (crew === office) return msg(m, 'bad', 'Use two different codes.');
  $('setupBtn').disabled = true; msg(m, '', 'Saving…');
  try {
    await setDoc(doc(db, 'config', 'secret'), { crewCode: crew, officeCode: office });
    await setDoc(doc(db, 'config', 'status'), { setup: true, at: Date.now() });
    await setDoc(doc(db, 'access', uid), { code: office, role: 'office', name, at: Date.now() });
    await setDoc(doc(db, 'config', 'cards'), { cards: DEFAULT_CARDS, updatedAt: Date.now() });
    role = 'office'; myName = name; store.set('rt-name', name); start();
  } catch (err) { msg(m, 'bad', denied(err) ? 'This app has already been set up. Reload the page and sign in with the office code.' : err.message); }
  $('setupBtn').disabled = false;
});
$('btnOut').onclick = async () => {
  if (!await confirmIt(lang === 'es' ? '¿Salir de este teléfono? Vas a necesitar el código para volver.' : "Sign out on this device? You'll need the code to get back in.", t('signout'))) return;
  try { await deleteDoc(doc(db, 'access', uid)); } catch {}
  stop(); role = null; await signOut(auth); location.hash = '';
};

function stop() { unsubs.forEach(u => u()); unsubs = []; rows = []; rowsLoaded = false; }
function start() {
  stop(); setStatus('');
  $('n-set').classList.toggle('hide', !isOffice());
  $('qMine').checked = !isOffice();
  route(); applyLang();
  unsubs.push(onSnapshot(doc(db, 'config', 'cards'), s => {
    const c = s.exists() ? s.data().cards : null;
    cards = Array.isArray(c) && c.length ? c.map(x => ({ ...x })) : DEFAULT_CARDS.slice();
    if (acct && !cards.some(x => x.id === acct && !x.archived)) acct = null;
    if (!acct) { const v = $('fL4').value; const m = v.length === 4 && matchL4(v); if (m) { acct = m.id; acctAuto = true; } }
    renderAcctPick(); render();
  }, lost));
  unsubs.push(onSnapshot(query(collection(db, 'receipts'), orderBy('createdAt', 'desc'), limit(3000)), s => {
    rows = s.docs.map(d => { const x = d.data(); return { ...x, id: d.id, amount: Number(x.amount) || 0 }; });
    rowsLoaded = true;
    const st = [...new Set(rows.map(r => r.store).filter(Boolean))].slice(0, 200), jb = [...new Set(rows.map(r => r.job).filter(Boolean))].slice(0, 200);
    $('dlStore').innerHTML = st.map(x => `<option value="${esc(x)}">`).join('');
    $('dlJob').innerHTML = jb.map(x => `<option value="${esc(x)}">`).join('');
    render();
  }, lost));
}
function lost(err) { if (denied(err)) { stop(); role = null; $('gName').value = myName; show('v-gate'); msg($('gateMsg'), 'bad', lang === 'es' ? 'El código cambió. Escribe el nuevo código.' : 'The code was changed. Enter the new code.'); } else setStatus(err?.message || 'Connection problem.', true); }

/* ---------- add form ---------- */
function renderAcctPick() {
  const act = cards.filter(c => !c.archived);
  $('acctPick').innerHTML = act.map(c => `<button type="button" data-id="${esc(c.id)}" aria-pressed="${c.id === acct}"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</button>`).join('');
  $('acctHint').textContent = acct && acctAuto ? t('auto') : t('pickacct');
  const opts = cards.map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.archived ? ' (archived)' : ''}</option>`).join('');
  $('eAcct').innerHTML = opts;
  const qc = $('qCard').value; $('qCard').innerHTML = `<option value="">${esc(t('allAccts'))}</option>` + opts; $('qCard').value = qc;
}
$('acctPick').onclick = e => { const b = e.target.closest('button'); if (!b) return; acct = b.dataset.id; acctAuto = false; renderAcctPick(); };
const matchL4 = v => cards.find(c => !c.archived && (c.last4s || []).includes(v));
$('fL4').addEventListener('input', e => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = v; if (v.length === 4) { const m = matchL4(v); if (m) { acct = m.id; acctAuto = true; renderAcctPick(); } } });
$('eL4').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });

$('btnCam').onclick = () => $('fCam').click();
$('btnLib').onclick = () => $('fLib').click();
// Photos are saved inside the database (free plan, no Storage), so each one must stay well under Firestore's 1 MB document limit.
const MAX_PHOTO = 600 * 1024;
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  for (const [side, q] of [[1600, 0.72], [1400, 0.62], [1200, 0.55], [1000, 0.5], [800, 0.45]]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length <= MAX_PHOTO) return url;
  }
  throw new Error('Photo too large');
}
async function takeFile(e) {
  const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
  try { photo = await shrink(f); } catch { msg($('addMsg'), 'bad', lang === 'es' ? 'No se pudo usar esa foto. Prueba otra.' : "Couldn't use that photo. Try another."); return; }
  $('prev').src = photo; showPhoto(true);
}
$('fCam').onchange = takeFile; $('fLib').onchange = takeFile;
function showPhoto(on) {
  $('prev').classList.toggle('hide', !on); $('camIco').classList.toggle('hide', on); $('btnRm').classList.toggle('hide', !on);
  $('shotNote').classList.toggle('hide', on); $('shot').classList.toggle('has', on); $('whyBox').classList.toggle('hide', on);
  $('btnCam').textContent = on ? t('retake') : t('photo');
}
$('btnRm').onclick = () => { photo = null; showPhoto(false); };

const parseAmt = s => { const n = parseFloat(String(s).replace(/[$,\s]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
const newId = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
$('frm').addEventListener('submit', async e => {
  e.preventDefault(); const m = $('addMsg');
  const r = { date: $('fDate').value, store: $('fStore').value.trim(), amount: parseAmt($('fAmt').value), last4: $('fL4').value.trim(), card: acct, job: $('fJob').value.trim(), notes: $('fNotes').value.trim() };
  const miss = [];
  if (!r.date) miss.push(t('date')); if (!r.store) miss.push(t('store')); if (!(r.amount > 0)) miss.push(t('amount'));
  if (!/^\d{4}$/.test(r.last4)) miss.push(t('last4')); if (!r.card) miss.push(t('acct')); if (!r.job) miss.push(t('job'));
  if (miss.length) return msg(m, 'bad', t('missing') + miss.join(', '));
  $('btnSave').disabled = true;
  const id = newId();
  try {
    msg(m, '', t('saving'));
    const b = writeBatch(db);
    if (photo) b.set(doc(db, 'photos', id), { data: photo, by: uid });
    b.set(doc(db, 'receipts', id), { ...r, cardName: cardById(r.card)?.name || '', hasReceipt: !!photo, noReceiptReason: photo ? '' : $('fWhy').value, by: uid, byName: myName, createdAt: Date.now(), logged: false, loggedAt: null, loggedByName: null });
    const w = b.commit();
    if (!navigator.onLine) msg(m, 'ok', t('offline')); else await w;
    store.set('rt-l4', r.last4); store.set('rt-acct', r.card);
    $('fStore').value = ''; $('fAmt').value = ''; $('fNotes').value = ''; $('fDate').value = today(); photo = null; showPhoto(false);
    if (navigator.onLine) msg(m, 'ok', t('saved') + ' ' + money(r.amount) + ' · ' + r.store);
  } catch (err) { msg(m, 'bad', denied(err) ? t('noperm') : (err?.message || 'Error')); }
  $('btnSave').disabled = false;
});

/* ---------- list ---------- */
for (const [id, v] of [['s-un', 'un'], ['s-lo', 'lo'], ['s-all', 'all']]) $(id).onclick = () => { status = v; ['s-un', 's-lo', 's-all'].forEach(x => $(x).setAttribute('aria-pressed', x === id)); render(); };
['qCard', 'qMonth', 'qMine'].forEach(id => $(id).onchange = render); $('qText').oninput = render;
function filtered() {
  const qc = $('qCard').value, qm = $('qMonth').value, qt = $('qText').value.trim().toLowerCase(), mine = $('qMine').checked;
  return rows.filter(r => (status === 'all' || (status === 'un' ? !r.logged : r.logged)) && (!qc || r.card === qc) && (!qm || (r.date || '').startsWith(qm)) && (!mine || r.by === uid) && (!qt || [r.store, r.job, r.last4, r.notes, r.byName, cardName(r)].join(' ').toLowerCase().includes(qt)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
}
const ico = { c: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>', o: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/></svg>' };
const fmtD = d => { if (!d) return ''; const [y, m, dd] = d.split('-'); return `${+m}/${+dd}/${y.slice(2)}`; };
function render() {
  if (!rowsLoaded) return;
  const un = rows.filter(r => !r.logged);
  $('unBadge').textContent = un.length; $('unBadge').classList.toggle('hide', !un.length);
  const months = [...new Set(rows.map(r => (r.date || '').slice(0, 7)).filter(Boolean))].sort().reverse(), qm = $('qMonth').value;
  $('qMonth').innerHTML = `<option value="">${esc(t('allMonths'))}</option>` + months.map(m => { const [y, mo] = m.split('-'); return `<option value="${m}">${new Date(+y, +mo - 1, 1).toLocaleString(lang === 'es' ? 'es' : 'en-US', { month: 'long', year: 'numeric' })}</option>`; }).join('');
  $('qMonth').value = qm;
  const f = filtered(), byCard = {};
  for (const r of un) byCard[r.card] = (byCard[r.card] || 0) + r.amount;
  $('sum').innerHTML = `<div class="lead"><b>${un.length}</b><small>${esc(t('unloggedTot'))} · ${money(un.reduce((s, r) => s + r.amount, 0))}</small></div>` +
    cards.filter(c => !c.archived || byCard[c.id]).map(c => `<div><b>${money(byCard[c.id] || 0)}</b><small class="chip"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)} · ${esc(t('unloggedTot'))}</small></div>`).join('');
  const H = lang === 'es' ? ['', 'Fecha', 'Tienda', 'Trabajo / PO', 'Cuenta', 'Monto'] : ['', 'Date', 'Store', 'Job / PO', 'Account', 'Amount'];
  $('rows').innerHTML = `<div class="row h">${H.map((h, i) => `<span${i === 5 ? ' class="amt"' : ''}>${h}</span>`).join('')}</div>` + (f.length ? f.map(r => `<div class="row data" data-id="${esc(r.id)}">
    <span class="c-lg">${isOffice() ? `<button class="lg" data-log="${esc(r.id)}" aria-pressed="${!!r.logged}" aria-label="${esc(r.logged ? t('unmark') : t('mark'))}">${r.logged ? ico.c : ico.o}</button>` : `<span class="lg" style="display:grid;color:${r.logged ? 'var(--ok)' : 'var(--mute)'}">${r.logged ? ico.c : ico.o}</span>`}</span>
    <span class="c-date">${esc(fmtD(r.date))}</span>
    <span class="c-st"><span class="st">${esc(r.store)}</span><br><span class="sub">${r.hasReceipt ? (lang === 'es' ? 'Con foto · ' : 'Photo · ') : ''}${esc(r.byName || '')}</span></span>
    <span class="c-job">${esc(r.job)}</span>
    <span class="c-card chip"><span class="dot" style="background:${esc(cardColor(r.card))}"></span>${esc(cardName(r))} ·${esc(r.last4)}</span>
    <span class="amt">${money(r.amount)}</span>
    <span class="c-m">${esc(fmtD(r.date))} · ${esc(r.job)} · ${esc(cardName(r))} ·${esc(r.last4)}</span>
  </div>`).join('') : `<div class="empty">${esc(t('noresults'))}</div>`);
  $('btnBulk').classList.toggle('hide', !isOffice() || status !== 'un' || !f.length);
  $('listHint').textContent = `${f.length} ${t('shown')} · ${money(f.reduce((s, r) => s + r.amount, 0))}`;
}
$('rows').onclick = e => {
  const lb = e.target.closest('[data-log]');
  if (lb) { e.stopPropagation(); const r = rows.find(x => x.id === lb.dataset.log); if (r) setLogged(r, !r.logged); return; }
  const row = e.target.closest('.row.data'); if (row) openDetail(row.dataset.id);
};
async function setLogged(r, v) {
  try { await updateDoc(doc(db, 'receipts', r.id), { logged: v, loggedAt: v ? Date.now() : null, loggedByName: v ? myName : null }); }
  catch (err) { setStatus(err?.message || 'Error', true, 4000); }
}
function confirmIt(txt, yes) {
  return new Promise(res => {
    $('cfmTxt').textContent = txt; $('cfmYes').textContent = yes || 'OK'; const d = $('cfm'); d.showModal();
    $('cfmYes').onclick = () => { d.close(); res(true); }; $('cfmNo').onclick = () => { d.close(); res(false); }; d.oncancel = () => res(false);
  });
}
$('btnBulk').onclick = async () => {
  const f = filtered().filter(r => !r.logged); if (!f.length) return;
  if (!await confirmIt(`Mark ${f.length} transactions (${money(f.reduce((s, r) => s + r.amount, 0))}) as logged?`, 'Mark logged')) return;
  for (let i = 0; i < f.length; i += 400) {
    const b = writeBatch(db);
    f.slice(i, i + 400).forEach(r => b.update(doc(db, 'receipts', r.id), { logged: true, loggedAt: Date.now(), loggedByName: myName }));
    try { await b.commit(); } catch (err) { setStatus(err?.message || 'Error', true, 4000); return; }
  }
};

/* ---------- export ---------- */
function table() {
  const head = ['Date', 'Store', 'Amount', 'Card account', 'Last 4', 'PO / Job', 'Receipt', 'No-receipt reason', 'Notes', 'Submitted by', 'Status'];
  return [head, ...filtered().map(r => [r.date, r.store, r.amount.toFixed(2), cardName(r), r.last4, r.job, r.hasReceipt ? 'Photo' : 'None', r.noReceiptReason || '', r.notes || '', r.byName || '', r.logged ? 'Logged' : 'Unlogged'])];
}
$('btnCsv').onclick = () => {
  const q = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = table().map(a => a.map(q).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `receipts-${today()}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('btnCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(table().map(a => a.map(v => String(v).replace(/[\t\n]/g, ' ')).join('\t')).join('\n')); setStatus('Copied. Paste into a spreadsheet.', false, 3000); }
  catch { setStatus('Copy was blocked.', true, 3000); }
};

/* ---------- detail ---------- */
async function openDetail(id) {
  const r = rows.find(x => x.id === id); if (!r) return; editId = id;
  $('dTitle').textContent = `${r.store} · ${money(r.amount)}`;
  $('dImgA').classList.add('hide'); $('dNoImg').classList.add('hide');
  if (r.hasReceipt) {
    getDoc(doc(db, 'photos', id)).then(s => { if (editId !== id) return; const u = s.exists() ? s.data().data : ''; if (!String(u).startsWith('data:image/jpeg;base64,')) throw 0; $('dImg').src = u; $('dImgA').removeAttribute('href'); $('dImgA').classList.remove('hide'); })
      .catch(() => { $('dNoImg').textContent = 'Photo could not be loaded.'; $('dNoImg').classList.remove('hide'); });
  } else { $('dNoImg').classList.remove('hide'); $('dNoImg').textContent = t('noimg') + (r.noReceiptReason ? ' · ' + t(r.noReceiptReason === 'phone' ? 'phonebuy' : r.noReceiptReason) : ''); }
  $('eDate').value = r.date || ''; $('eAmt').value = r.amount.toFixed(2); $('eStore').value = r.store || ''; $('eJob').value = r.job || ''; $('eL4').value = r.last4 || ''; $('eAcct').value = r.card || ''; $('eNotes').value = r.notes || '';
  const can = isOffice() || (r.by === uid && !r.logged);
  ['eDate', 'eAmt', 'eStore', 'eJob', 'eL4', 'eAcct', 'eNotes'].forEach(i => $(i).disabled = !can);
  $('dSave').classList.toggle('hide', !can); $('dDel').classList.toggle('hide', !can);
  $('dLog').classList.toggle('hide', !isOffice()); $('dLog').textContent = r.logged ? t('unmark') : t('mark');
  $('dMeta').textContent = `${t('by')} ${r.byName || '—'} · ${new Date(r.createdAt).toLocaleString()}` + (r.logged ? ` · ${t('logged')}${r.loggedAt ? ' ' + new Date(r.loggedAt).toLocaleDateString() : ''}${r.loggedByName ? ' · ' + r.loggedByName : ''}` : '');
  $('dMsg').textContent = ''; $('dMsg').className = '';
  if (!can && r.by === uid && r.logged) { $('dMsg').className = 'msg'; $('dMsg').textContent = t('locked'); }
  $('dlg').showModal();
}
$('dClose').onclick = () => $('dlg').close();
$('dLog').onclick = async () => { const r = rows.find(x => x.id === editId); if (r) { await setLogged(r, !r.logged); $('dlg').close(); } };
$('dSave').onclick = async () => {
  const amt = parseAmt($('eAmt').value), l4 = $('eL4').value.trim();
  if (!$('eDate').value || !$('eStore').value.trim() || !(amt > 0) || !/^\d{4}$/.test(l4) || !$('eJob').value.trim()) return msg($('dMsg'), 'bad', t('missing') + [t('date'), t('store'), t('amount'), t('last4'), t('job')].join(', '));
  try {
    await updateDoc(doc(db, 'receipts', editId), { date: $('eDate').value, amount: amt, store: $('eStore').value.trim(), job: $('eJob').value.trim(), last4: l4, card: $('eAcct').value, cardName: cardById($('eAcct').value)?.name || '', notes: $('eNotes').value.trim() });
    $('dlg').close();
  } catch (err) { msg($('dMsg'), 'bad', err?.message || 'Error'); }
};
$('dDel').onclick = async () => {
  const r = rows.find(x => x.id === editId); if (!r) return; $('dlg').close();
  if (!await confirmIt(`Delete ${r.store} · ${money(r.amount)} on ${fmtD(r.date)}? This can't be undone.`, t('del'))) return;
  try { const b = writeBatch(db); b.delete(doc(db, 'receipts', r.id)); if (r.hasReceipt) b.delete(doc(db, 'photos', r.id)); await b.commit(); }
  catch (err) { setStatus(err?.message || 'Error', true, 4000); }
};

/* ---------- settings (office) ---------- */
let draft = null;
function renderAccs() {
  if (!draft) draft = JSON.parse(JSON.stringify(cards));
  $('accList').innerHTML = draft.map((c, i) => `<div class="acc${c.archived ? ' arch' : ''}">
    <div><label for="ac-c${i}">Color</label><input type="color" id="ac-c${i}" data-i="${i}" data-k="color" value="${esc(c.color)}"></div>
    <div><label for="ac-n${i}">Account name</label><input id="ac-n${i}" data-i="${i}" data-k="name" value="${esc(c.name)}"></div>
    <button type="button" data-arch="${i}">${c.archived ? 'Restore' : 'Archive'}</button>
    <div class="l4"><label for="ac-l${i}">Cards on this account, by last 4 (comma separated)</label><input id="ac-l${i}" data-i="${i}" data-k="last4s" inputmode="numeric" value="${esc((c.last4s || []).join(', '))}" placeholder="1234, 5678"></div>
  </div>`).join('');
}
$('accList').oninput = e => { const el = e.target, i = +el.dataset.i, k = el.dataset.k; if (!draft?.[i]) return; draft[i][k] = k === 'last4s' ? el.value.split(/[^\d]+/).filter(x => x.length === 4) : el.value; };
$('accList').onclick = e => { const b = e.target.closest('[data-arch]'); if (!b) return; draft[+b.dataset.arch].archived = !draft[+b.dataset.arch].archived; renderAccs(); };
$('btnAddAcc').onclick = () => { draft.push({ id: 'c' + Date.now().toString(36), name: 'New card', color: '#3b6fd8', last4s: [], archived: false }); renderAccs(); };
$('btnSaveAcc').onclick = async () => {
  const clean = draft.map(c => ({ ...c, name: (c.name || '').trim() || 'Unnamed' }));
  try { await setDoc(doc(db, 'config', 'cards'), { cards: clean, updatedAt: Date.now() }); msg($('accMsg'), 'ok', 'Saved. The crew form updates right away.'); draft = null; renderAccs(); }
  catch (err) { msg($('accMsg'), 'bad', err?.message || 'Error'); }
};
let codes = null;
async function loadCodes() {
  try { const s = await getDoc(doc(db, 'config', 'secret')); codes = s.data(); $('cCrew').value = codes.crewCode; $('cOffice').value = codes.officeCode; }
  catch (err) { msg($('codeMsg'), 'bad', err?.message || 'Error'); }
}
$('codeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const crew = $('cCrew').value.trim(), office = $('cOffice').value.trim(), m = $('codeMsg');
  if (crew.length < 6) return msg(m, 'bad', 'The crew code needs at least 6 characters.');
  if (office.length < 8) return msg(m, 'bad', 'The office code needs at least 8 characters.');
  if (crew === office) return msg(m, 'bad', 'Use two different codes.');
  try {
    const b = writeBatch(db);
    b.set(doc(db, 'config', 'secret'), { crewCode: crew, officeCode: office });
    b.set(doc(db, 'access', uid), { code: office, role: 'office', name: myName, at: Date.now() });
    await b.commit();
    codes = { crewCode: crew, officeCode: office };
    msg(m, 'ok', 'Codes saved. Share the new crew code with your crew.');
  } catch (err) { msg(m, 'bad', err?.message || 'Error'); }
});

/* ---------- start ---------- */
$('fDate').value = today();
const l4 = store.get('rt-l4'); if (l4) $('fL4').value = l4;
applyLang();
onAuthStateChanged(auth, u => { if (u) boot(u); else signInAnonymously(auth).catch(e => setStatus('Sign-in is not turned on in Firebase yet: ' + (e?.code || e?.message), true)); });
