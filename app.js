import * as M from './meds.js';
import { burst, celebrate } from './confetti.js';
import { play } from './sounds.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
// ?demo          practise without touching the real records
// ?demo&date=2026-12-25&time=13:00   look at a particular day or time
const DEMO = params.has('demo');
const slots = !DEMO ? M.SLOTS : M.SLOTS.map(s => s.id === 'iron' && !s.startDate
  ? { ...s, startDate: '2026-12-25' } : s); // sample iron days, practice mode only

const firebaseConfig = {
  apiKey: 'AIzaSyBDQXskd8BvS2zp-QGe76qHpdFN7KrlUps',
  authDomain: 'medcal-98acb.firebaseapp.com',
  databaseURL: 'https://medcal-98acb-default-rtdb.firebaseio.com',
  projectId: 'medcal-98acb',
  appId: '1:718501385348:web:7910bd750c1d2f46fe9ed1',
};

// ---- storage: watch(day, onData) returns a stop function; save() resolves once the server has it ----
async function openStore() {
  if (DEMO) {
    const data = {}; let notify = () => {};
    return {
      watch(day, cb) { notify = () => cb({ ...data[day] }); setTimeout(notify, 50); return () => { notify = () => {}; }; },
      async save(day, id, value) {
        await new Promise(r => setTimeout(r, params.has('offline') ? 1e9 : 300));
        (data[day] ??= {})[id] = value; notify();
      },
    };
  }
  const v = 'https://www.gstatic.com/firebasejs/10.7.1/';
  const [{ initializeApp }, db] = await Promise.all([import(v + 'firebase-app.js'), import(v + 'firebase-database.js')]);
  const root = db.getDatabase(initializeApp(firebaseConfig));
  return {
    watch: (day, cb) => db.onValue(db.ref(root, 'meds/' + day), s => cb(s.val() || {}), () => cb(null)),
    save: (day, id, value) => db.set(db.ref(root, `meds/${day}/${id}`), value),
  };
}

let store, today = '', stop, taken = null;
const saving = new Map(); // slot id -> value it had before the tap

const now = () => {
  const n = M.localNow();
  if (DEMO && params.get('date')) n.dayKey = params.get('date');
  if (DEMO && params.get('time')) n.minutes = M.toMinutes(params.get('time'));
  return n;
};
const say = text => { if ($('message').textContent !== text) $('message').textContent = text; };
const nameOfDay = (key, opts) => new Date(key + 'T12:00:00Z').toLocaleDateString('en-CA', { timeZone: 'UTC', ...opts });

// ---- cards ----
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#' + id);
  svg.append(use);
  return svg;
}

function render() {
  const due = M.slotsFor(today, slots);
  const { minutes } = now();
  // Until we know what is already checked off, show no cards: an empty box could prompt a double dose.
  if (!taken) { $('cards').replaceChildren(); $('done').hidden = true; return; }

  const isTaken = s => !!(saving.has(s.id) ? saving.get(s.id) : taken[s.id]);
  // the most recent unchecked time; two cards can share it (iron and afternoon)
  const nowTime = due.filter(s => !isTaken(s) && M.toMinutes(s.time) <= minutes).pop()?.time;
  const focused = document.activeElement?.dataset?.slot;

  $('cards').replaceChildren(...due.map(s => {
    const done = isTaken(s), busy = saving.has(s.id);
    const card = el('button', `card${done ? ' taken' : ''}${busy ? ' saving' : ''}${!done && s.time === nowTime ? ' now' : ''}`);
    card.dataset.slot = s.id;
    const mark = el('div', 'icon ' + s.icon); mark.append(icon(s.icon));
    const text = el('div');
    text.append(el('strong', '', s.label));
    if (s.pills !== s.label) text.append(el('span', '', s.pills));
    if (busy) text.append(el('span', 'state', 'Saving…'));
    else if (done) text.append(el('span', 'state', 'Taken'));
    else if (s.note) text.append(el('span', 'note', s.note));
    const box = el('div', 'box'); box.append(icon('check'));
    const main = el('div', 'main'); main.append(mark, text);
    card.append(main, box);
    card.onclick = () => { if (busy) return; done ? askUndo(s) : save(s, true); };
    return card;
  }));
  if (focused) document.querySelector(`[data-slot="${focused}"]`)?.focus();
  $('done').hidden = !(due.length && due.every(isTaken));
}

async function save(slot, value) {
  const day = today;
  let saved = false, stored = false;
  play('tap');
  saving.set(slot.id, taken[slot.id]);
  render();
  const slow = setTimeout(() => say('Not saved yet. Please check the internet and keep this page open.'), 8000);
  try {
    await store.save(day, slot.id, value);
    if (day === today) { taken = { ...taken, [slot.id]: value }; saving.delete(slot.id); say(''); saved = value; stored = true; }
  } catch {
    if (day === today) { saving.delete(slot.id); say('That did not save. Please tap it again.'); }
  }
  clearTimeout(slow);
  render();
  if (stored && !saved) play('undone');
  if (!saved) return;
  // only after a tap has really saved, so reopening the page later stays calm
  if (!$('done').hidden) {
    scrollTo({ top: 0, behavior: 'smooth' });
    $('done').classList.remove('pop'); void $('done').offsetWidth; $('done').classList.add('pop');
    celebrate(); play('allDone');
  } else {
    play('taken');
    const box = document.querySelector(`[data-slot="${slot.id}"] .box`)?.getBoundingClientRect();
    if (box) burst(box.x + box.width / 2, box.y + box.height / 2);
  }
}

let undoSlot;
function askUndo(slot) {
  undoSlot = slot;
  $('undo-title').textContent = `${slot.label}: taken`;
  $('undo').showModal();
}
$('undo-yes').onclick = () => { $('undo').close(); save(undoSlot, null); };
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });

// ---- pill list ----
function fillList() {
  $('pill-groups').replaceChildren(...M.PILL_LIST.groups.map(g => {
    const ul = el('ul');
    for (const [name, dose, how] of g.items) {
      const li = el('li'); li.append(el('strong', '', `${name}, ${dose.replace(' ', '\u00a0')}`), el('span', '', how)); ul.append(li);
    }
    const head = el('div', 'group-head');
    const mark = el('div', 'icon ' + g.icon); mark.append(icon(g.icon));
    const title = el('div'); title.append(el('h3', '', g.title));
    if (g.total) title.append(el('span', '', g.total));
    head.append(mark, title);
    const section = el('section'); section.append(head, ul);
    if (g.slot) {
      const s = slots.find(x => x.id === g.slot);
      let next = null;
      for (let i = 0; i < 31 && !next; i++) if (M.isDue(s, M.addDays(today, i))) next = M.addDays(today, i);
      title.append(el('span', '', next
        ? 'Next: ' + (next === today ? 'today' : nameOfDay(next, { weekday: 'long', month: 'long', day: 'numeric' }))
        : 'Days still to be confirmed.'));
    }
    return section;
  }));
  $('list-updated').textContent = 'Last updated ' + M.PILL_LIST.updated;
}
$('open-list').onclick = () => { fillList(); showAlertStatus(); $('list').showModal(); document.querySelector('.list-body').scrollTop = 0; };

// ---- a landscape a day: Cleveland Museum of Art, then The Met if that is down ----
const getJson = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};
async function fromCleveland(n) {
  const url = skip => 'https://openaccess-api.clevelandart.org/api/artworks/?q=landscape&type=Painting&has_image=1&cc0=1&limit=1&skip=' + skip;
  let d = await getJson(url(n % 400));
  if (!d.data.length) d = await getJson(url(n % d.info.total));
  const a = d.data[0];
  return { src: a.images.web.url, title: a.title, artist: a.creators?.[0]?.description };
}
async function fromMet(n) {
  const base = 'https://collectionapi.metmuseum.org/public/collection/';
  const { objectIDs } = await getJson(`${base}v1.1/search?hasImages=true&medium=Paintings&q=landscape&limit=12&offset=${n % 300}`);
  for (const id of objectIDs) {
    const a = await getJson(`${base}v1/objects/${id}`).catch(() => ({}));
    if (a.primaryImageSmall) return { src: a.primaryImageSmall, title: a.title, artist: a.artistDisplayName };
  }
  throw new Error('No Met picture found');
}
async function showArt(day) {
  const n = Date.parse(day) / 86400000 * 7; // same picture all day, a different one tomorrow
  for (const source of [fromCleveland, fromMet]) {
    try {
      const art = await source(n);
      const img = new Image(); img.src = art.src; await img.decode();
      if (day !== today) return;
      $('art-img').src = art.src; $('art-img').alt = art.title || 'Painting';
      $('art-title').textContent = art.title || 'Untitled';
      $('art-artist').textContent = art.artist || 'Unknown artist';
      $('art').hidden = false;
      return;
    } catch (e) { console.warn('Art source failed', e); }
  }
  if (day === today) $('art').hidden = true;
}

// ---- alerts ----
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64ToBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function showAlertStatus() {
  const status = $('alerts-status'), form = $('alerts-form');
  form.hidden = true;
  if (!M.WORKER_URL) { status.textContent = 'Phone alerts are not set up yet.'; return; }
  if (!canPush) {
    status.textContent = 'To get alerts on an iPhone: tap Share, then Add to Home Screen, and open the calendar from the new icon. Needs iOS 16.4 or later.';
    return;
  }
  form.hidden = false;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  status.textContent = sub && Notification.permission === 'granted' ? 'Alerts are on for this phone.' : 'Alerts are off for this phone.';
}
$('alerts-form').onsubmit = async e => {
  e.preventDefault();
  const status = $('alerts-status');
  try {
    // iOS only shows the permission prompt directly from a tap, so ask before anything else
    if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in Settings, Notifications, Med Calendar.');
    status.textContent = 'Setting up…';
    await navigator.serviceWorker.register('sw.js');
    const reg = await navigator.serviceWorker.ready;
    const { key } = await getJson(M.WORKER_URL + '/key');
    const sub = await reg.pushManager.getSubscription()
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    const r = await fetch(M.WORKER_URL + '/subscribe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: $('code').value, role: $('role').value, subscription: sub }),
    });
    if (!r.ok) throw new Error(r.status === 403 ? 'That setup code is not right.' : 'The alert service did not accept this phone. Try again.');
    $('code').value = '';
    status.textContent = 'Alerts are on. A test alert should arrive now.';
  } catch (err) { status.textContent = err.message; }
};

// ---- day changes ----
function refresh() {
  const { dayKey } = now();
  if (dayKey !== today) {
    today = dayKey; taken = null; saving.clear();
    $('undo').close();
    $('day').textContent = nameOfDay(today, { weekday: 'long' });
    $('date').textContent = nameOfDay(today, { month: 'long', day: 'numeric' });
    $('done-text').textContent = `No more pills for ${nameOfDay(today, { weekday: 'long' })}.`;
    showArt(today);
    connect();
  }
  render();
}
async function connect() {
  stop?.(); stop = null;
  const day = today;
  say('Loading…');
  setTimeout(() => { if (!taken && day === today) say('Cannot connect. Please check the internet.'); }, 10000);
  try {
    store ??= await openStore();
    if (day !== today) return;
    stop = store.watch(day, data => {
      if (!data) return say('Cannot load today’s pills.');
      if (!taken) say('');
      taken = data; render();
    });
  } catch (e) {
    console.error(e);
    say('Cannot connect. Please check the internet.');
    setTimeout(() => { if (!taken && day === today) connect(); }, 15000);
  }
}

document.addEventListener('touchstart', () => {}, { passive: true }); // lets iPhones show the pressed-in look
$('demo').hidden = !DEMO;
refresh();
setInterval(refresh, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
