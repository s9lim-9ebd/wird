// وِرد اليوم — خادم التنبيهات (Cloudflare Worker + D1)
// يحتاج: قاعدة D1 مربوطة باسم DB، ومُشغِّل Cron كل ٥ دقائق.
const H = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = s => new TextEncoder().encode(s);

async function init(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS subs (id TEXT PRIMARY KEY, sub TEXT, last TEXT, up INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS rems (id TEXT, at INTEGER, t TEXT, b TEXT)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS rems_at ON rems (at)'),
  ]);
}

// مفاتيح VAPID تُنشأ تلقائيًا أول مرة وتُحفظ في القاعدة
async function vapid(env) {
  let r = await env.DB.prepare("SELECT v FROM kv WHERE k='vapid'").first();
  if (!r) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const v = { priv: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
    await env.DB.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('vapid', ?)").bind(JSON.stringify(v)).run();
    r = await env.DB.prepare("SELECT v FROM kv WHERE k='vapid'").first();
  }
  return JSON.parse(r.v);
}

async function push(env, sub, keys) {
  const aud = new URL(sub.endpoint).origin;
  const head = b64u(enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://s9lim-9ebd.github.io/wird/' })));
  const key = await crypto.subtle.importKey('jwk', { ...keys.priv, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc(head + '.' + body)));
  return fetch(sub.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${head}.${body}.${sig}, k=${keys.pub}`, TTL: '3600', Urgency: 'high', 'Content-Length': '0' } });
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: H });
    await init(env);
    const url = new URL(req.url);
    try {
      if (url.pathname === '/vapid') return J({ key: (await vapid(env)).pub });
      if (url.pathname === '/last') {
        const r = await env.DB.prepare('SELECT last FROM subs WHERE id=?').bind(url.searchParams.get('id') || '').first();
        return J(r && r.last ? JSON.parse(r.last) : { t: 'وِرد اليوم', b: 'حان وقت وردك' });
      }
      if (req.method === 'POST' && url.pathname === '/sub') {
        const { id, sub, rems } = await req.json();
        if (!id || !sub || !sub.endpoint || !Array.isArray(rems)) return J({ ok: false }, 400);
        const now = Date.now();
        const st = [
          env.DB.prepare('INSERT INTO subs (id, sub, up) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET sub=excluded.sub, up=excluded.up').bind(id, JSON.stringify(sub), now),
          env.DB.prepare('DELETE FROM rems WHERE id=?').bind(id),
          ...rems.filter(r => r.at > now).slice(0, 150).map(r => env.DB.prepare('INSERT INTO rems (id, at, t, b) VALUES (?, ?, ?, ?)').bind(id, Math.round(r.at), String(r.t).slice(0, 80), String(r.b).slice(0, 200))),
        ];
        await env.DB.batch(st);
        return J({ ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/unsub') {
        const { id } = await req.json();
        await env.DB.batch([env.DB.prepare('DELETE FROM subs WHERE id=?').bind(id), env.DB.prepare('DELETE FROM rems WHERE id=?').bind(id)]);
        return J({ ok: true });
      }
      return J({ ok: true, app: 'wird-push' });
    } catch (e) { return J({ ok: false, err: String(e) }, 500) }
  },

  async scheduled(ev, env) {
    await init(env);
    const now = Date.now(), keys = await vapid(env);
    const { results } = await env.DB.prepare('SELECT r.rowid AS rid, r.id, r.t, r.b, s.sub FROM rems r JOIN subs s ON s.id = r.id WHERE r.at <= ? AND r.at > ? ORDER BY r.at').bind(now, now - 20 * 60e3).all();
    for (const r of results) {
      await env.DB.batch([env.DB.prepare('UPDATE subs SET last=? WHERE id=?').bind(JSON.stringify({ t: r.t, b: r.b }), r.id), env.DB.prepare('DELETE FROM rems WHERE rowid=?').bind(r.rid)]);
      try {
        const res = await push(env, JSON.parse(r.sub), keys);
        if (res.status === 404 || res.status === 410) await env.DB.batch([env.DB.prepare('DELETE FROM subs WHERE id=?').bind(r.id), env.DB.prepare('DELETE FROM rems WHERE id=?').bind(r.id)]);
      } catch (e) {}
    }
    await env.DB.prepare('DELETE FROM rems WHERE at <= ?').bind(now - 20 * 60e3).run();
  },
};
