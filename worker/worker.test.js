import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { localNow, isDue, slotsFor, SLOTS } from '../meds.js';
import worker, { planAlerts, runSchedule, messageFor } from './worker.js';
import { encrypt, vapid, publicKey } from './push.js';

const slots = SLOTS;
const roles = (iso, list) => planAlerts(Date.parse(iso), list).alerts.map(a => `${a.slot.id}:${a.role}`);

test('day rolls over at 3am Toronto time', () => {
  assert.equal(localNow(Date.parse('2026-12-26T02:59:00-05:00')).dayKey, '2026-12-25');
  assert.equal(localNow(Date.parse('2026-12-26T03:00:00-05:00')).dayKey, '2026-12-26');
});
test('iron is strictly every other day, across year end and clock changes', () => {
  const iron = slots.find(s => s.id === 'iron'); let prev = false;
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10);
    assert.equal(isDue(iron, d), !prev); prev = !prev;
  }
  assert.equal(isDue(iron, '2026-12-23'), false);
});
test('iron without a confirmed time or start date is never due', () => {
  const iron = { ...slots[0], time: null, startDate: null };
  assert.equal(isDue(iron, '2026-12-25'), false);
  assert.deepEqual(slotsFor('2026-12-26', slots).map(s => s.id), ['morning', 'afternoon', 'evening']);
});
test('alerts at due time, +30 and family at +60, winter and summer', () => {
  assert.deepEqual(roles('2026-12-26T19:00:00-05:00', slots), ['evening:mom']);
  assert.deepEqual(roles('2026-12-26T19:15:20-05:00', slots), []);
  assert.deepEqual(roles('2026-12-26T19:30:00-05:00', slots), ['evening:mom']);
  assert.deepEqual(roles('2026-12-26T20:00:00-05:00', slots), ['evening:family']);
  assert.deepEqual(roles('2027-07-01T09:00:00-04:00', slots), ['morning:mom']);
  assert.deepEqual(roles('2026-12-27T15:00:00-05:00', slots), ['iron:mom']);
  assert.deepEqual(roles('2026-12-27T16:00:00-05:00', slots), ['iron:family']);
  assert.deepEqual(roles('2026-12-28T15:00:00-05:00', slots), []);
  assert.deepEqual(roles('2026-12-26T13:00:00-05:00', slots), ['afternoon:family']);
});

// a stand-in phone that decrypts exactly as RFC 8291 says a browser should
function phone(host = 'web.push.apple.com') {
  const ecdh = crypto.createECDH('prime256v1'); const pub = ecdh.generateKeys(); const auth = crypto.randomBytes(16);
  const h = (ikm, salt, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
  return {
    sub: { endpoint: `https://${host}/${crypto.randomUUID()}`, keys: { p256dh: pub.toString('base64url'), auth: auth.toString('base64url') } },
    read(body) {
      const b = Buffer.from(body), salt = b.subarray(0, 16), len = b[20], theirs = b.subarray(21, 21 + len), data = b.subarray(21 + len);
      const ikm = h(ecdh.computeSecret(theirs), auth, Buffer.concat([Buffer.from('WebPush: info\0'), pub, theirs]), 32);
      const d = crypto.createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12));
      d.setAuthTag(data.subarray(-16));
      const out = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
      assert.equal(out.at(-1), 2);
      return out.subarray(0, -1).toString();
    },
  };
}
const newJwk = () => crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });

test('encrypted alert can be read by the phone, and the signature is valid', async () => {
  const p = phone(), jwk = newJwk();
  assert.equal(p.read(await encrypt('héllo', p.sub.keys)), 'héllo');
  const [, t] = (await vapid(p.sub.endpoint, jwk, 'https://example.com')).match(/t=([^,]+)/);
  const [a, b, sig] = t.split('.');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(a + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://web.push.apple.com');
  assert.equal(Buffer.from(publicKey(jwk), 'base64url').length, 65);
});

async function simulate(t, iso, { taken = {}, dbDown = false, momGone = false } = {}) {
  const mom = phone(), fam = phone(), kv = new Map([['mom:1', mom.sub], ['family:1', fam.sub]]), got = [];
  const env = { VAPID_JWK: JSON.stringify(newJwk()), SETUP_CODE: 'x', SUBS: {
    list: async ({ prefix }) => ({ keys: [...kv.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }),
    get: async k => kv.get(k), delete: async k => kv.delete(k), put: async (k, v) => kv.set(k, JSON.parse(v)) } };
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('firebaseio')) return dbDown ? new Response('', { status: 500 }) : Response.json(taken);
    const isMom = url === mom.sub.endpoint;
    if (isMom && momGone) return new Response('', { status: 410 });
    got.push([isMom ? 'mom' : 'family', JSON.parse((isMom ? mom : fam).read(init.body)).title]);
    return new Response('', { status: 201 });
  });
  await runSchedule(Date.parse(iso), env);
  return { got, kv, env };
}
const EVE = '2026-12-26T19:00:00-05:00';
test('unchecked pills alert Mom', async t => assert.deepEqual((await simulate(t, EVE)).got, [['mom', 'Time for your evening pills']]));
test('checked pills send nothing', async t => assert.deepEqual((await simulate(t, EVE, { taken: { evening: true } })).got, []));
test('still unchecked after an hour alerts family', async t =>
  assert.deepEqual((await simulate(t, '2026-12-26T20:00:00-05:00')).got, [['family', "Mom's evening pills are not checked off"]]));
test('unreadable calendar alerts family, not Mom', async t =>
  assert.deepEqual((await simulate(t, EVE, { dbDown: true })).got, [['family', 'Pill alerts are not working']]));
test("Mom's phone unreachable alerts family and forgets the phone", async t => {
  const { got, kv } = await simulate(t, EVE, { momGone: true });
  assert.deepEqual(got, [['family', "Mom's phone did not get her reminder"]]); assert.equal(kv.has('mom:1'), false);
});
test('sign-up needs the code and a real push address', async t => {
  const { env } = await simulate(t, EVE);
  const post = body => worker.fetch(new Request('https://w/subscribe', { method: 'POST', body: JSON.stringify(body) }), env).then(r => r.status);
  assert.equal(await post({ code: 'no', role: 'mom', subscription: phone().sub }), 403);
  assert.equal(await post({ code: 'x', role: 'mom', subscription: phone('evil.example').sub }), 400);
});
test('pills due together make one alert', () => {
  const both = ['iron', 'afternoon'].map(id => slots.find(s => s.id === id));
  assert.equal(messageFor('mom', both).title, 'Time for your iron and afternoon pills');
  assert.equal(messageFor('mom', both).body, 'Iron: by itself, empty stomach. Tap to open your calendar.');
  assert.equal(messageFor('mom', both.slice(0, 1)).title, 'Time for your iron pill');
  assert.equal(messageFor('family', both.slice(0, 1)).title, "Mom's iron pill is not checked off");
});
