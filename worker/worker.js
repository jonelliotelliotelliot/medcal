import { localNow, slotsFor, toMinutes, SLOTS, REMIND_AFTER_MIN, FAMILY_AFTER_MIN } from '../meds.js';
import { publicKey, sendPush } from './push.js';

const SITE = 'https://jonelliotelliotelliot.github.io';
const DB = 'https://medcal-98acb-default-rtdb.firebaseio.com';
const PUSH_HOSTS = ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'];

/** Which alerts could be needed at this moment, before looking at what is checked off. */
export function planAlerts(ms, slots = SLOTS) {
  const { dayKey, minutes } = localNow(ms);
  const alerts = [];
  for (const slot of slotsFor(dayKey, slots)) {
    const late = Math.floor((minutes - toMinutes(slot.time)) / 15) * 15;
    if (REMIND_AFTER_MIN.includes(late)) alerts.push({ slot, role: 'mom' });
    if (late === FAMILY_AFTER_MIN) alerts.push({ slot, role: 'family' });
  }
  return { dayKey, alerts };
}

/** One message covering every slot this person should hear about right now. */
export function messageFor(role, slots) {
  const names = slots.map(s => s.label.toLowerCase()).join(' and ');
  const what = names + (names === 'iron' ? ' pill' : ' pills');
  const note = slots.filter(s => s.note).map(s => `${s.label}: ${s.note.toLowerCase()}. `).join('');
  const tag = slots.map(s => s.id).join('-');
  return role === 'mom'
    ? { title: `Time for your ${what}`, body: `${note}Tap to open your calendar.`, tag }
    : { title: `Mom's ${what} ${names === 'iron' ? 'is' : 'are'} not checked off`,
        body: `Due at ${slots[0].time}. You may want to call her.`, tag: 'family-' + tag };
}

async function readDay(dayKey) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${DB}/meds/${dayKey}.json`);
      if (r.ok) return (await r.json()) || {};
    } catch {}
  }
  return null;
}

async function sendTo(env, role, message) {
  const { keys } = await env.SUBS.list({ prefix: role + ':' });
  let sent = 0;
  for (const { name } of keys) {
    try {
      const r = await sendPush(await env.SUBS.get(name, 'json'), message, JSON.parse(env.VAPID_JWK), SITE);
      if (r.ok) sent++;
      else console.error('Push refused', role, r.status, await r.text());
      if (r.status === 404 || r.status === 410) await env.SUBS.delete(name); // alerts were turned off on that phone
    } catch (e) { console.error('Push failed', role, e); }
  }
  return sent;
}

export async function runSchedule(ms, env) {
  const { dayKey, alerts } = planAlerts(ms);
  if (!alerts.length) return;
  const taken = await readDay(dayKey);
  if (!taken) {
    // Never tell Mom to take pills when we cannot see whether she already has.
    await sendTo(env, 'family', { title: 'Pill alerts are not working', body: 'Could not read the calendar. Please check on Mom.', tag: 'problem' });
    return;
  }
  for (const role of ['mom', 'family']) {
    const open = alerts.filter(a => a.role === role && !taken[a.slot.id]).map(a => a.slot);
    if (!open.length) continue;
    const message = messageFor(role, open);
    const sent = await sendTo(env, role, message);
    if (role === 'mom' && !sent) {
      await sendTo(env, 'family', { title: "Mom's phone did not get her reminder", body: message.title, tag: 'problem' });
    }
  }
}

const cors = { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'Content-Type' };
const reply = (body, status = 200) => Response.json(body, { status, headers: cors });

export default {
  async scheduled(event, env) { await runSchedule(event.scheduledTime, env); },

  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (pathname === '/key') return reply({ key: publicKey(JSON.parse(env.VAPID_JWK)) });
    if (pathname !== '/subscribe' || req.method !== 'POST') return reply({ error: 'not found' }, 404);

    const { code, role, subscription: sub } = await req.json().catch(() => ({}));
    if (!env.SETUP_CODE || code !== env.SETUP_CODE) return reply({ error: 'wrong code' }, 403);
    let host = ''; try { host = new URL(sub.endpoint).host; } catch {}
    if (!['mom', 'family'].includes(role) || !PUSH_HOSTS.includes(host) || !sub.keys?.p256dh || !sub.keys?.auth) return reply({ error: 'bad request' }, 400);

    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
    const id = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
    await env.SUBS.delete((role === 'mom' ? 'family:' : 'mom:') + id); // a phone has one role
    await env.SUBS.put(`${role}:${id}`, JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys }));
    const r = await sendPush(sub, { title: 'Alerts are on', body: 'This is a test from Med Calendar.', tag: 'test' }, JSON.parse(env.VAPID_JWK), SITE);
    return r.ok ? reply({ ok: true }) : reply({ error: 'push refused' }, 502);
  },
};
