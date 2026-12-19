// 假的 Firebase:只做遊戲用到的部分,讓同步可以在沒有網路時測試。回應格式照官方 REST 文件
const http = require('http');
function start() {
  const users = new Map(), tokens = new Map(), refresh = new Map(), docs = new Map(), log = []; let n = 0, clock = Date.now() * 1000, mode = {};
  const stamp = () => { clock = Math.max(clock + 1, Date.now() * 1000); return new Date(Math.floor(clock / 1000)).toISOString().slice(0, -1) + String(clock % 1000).padStart(3, '0') + 'Z'; };
  const issue = u => { const id = 'id' + ++n, rf = 'rf' + n; tokens.set(id, { uid: u.uid, until: Date.now() + (mode.life || 3600) * 1000 }); refresh.set(rf, u.uid); return { id, rf, life: String(mode.life || 3600) }; };
  const srv = http.createServer((q, r) => {
    const head = { 'Access-Control-Allow-Origin': q.headers.origin || '*', 'Access-Control-Allow-Headers': 'content-type,authorization', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE', 'Content-Type': 'application/json' }, send = (c, o) => { r.writeHead(c, head); r.end(JSON.stringify(o)); }, bad = (c, m, s) => send(c, { error: { code: c, message: m, status: s } });
    if (q.method === 'OPTIONS') { r.writeHead(200, head); return r.end(); } if (mode.down) return q.socket.destroy();
    let b = ''; q.on('data', d => b += d).on('end', () => {
      const u = new URL(q.url, 'http://x'), p = u.pathname; log.push(q.method + ' ' + p); if (p !== '/v1/token' && p.startsWith('/v1/accounts') || p === '/v1/token') if (u.searchParams.get('key') !== 'k') return bad(400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT');
      if (p === '/v1/token') { const uid = refresh.get(new URLSearchParams(b).get('refresh_token')), x = [...users.values()].find(x => x.uid === uid); if (!uid) return bad(400, 'INVALID_REFRESH_TOKEN', 'INVALID_ARGUMENT'); if (!x) return bad(400, 'USER_NOT_FOUND', 'INVALID_ARGUMENT'); const t = issue(x); return send(200, { expires_in: t.life, token_type: 'Bearer', refresh_token: t.rf, id_token: t.id, user_id: uid }); }
      if (p.startsWith('/v1/accounts:')) {
        const o = JSON.parse(b), what = p.slice(13), ok = x => { const t = issue(x); send(200, { idToken: t.id, email: x.email, refreshToken: t.rf, expiresIn: t.life, localId: x.uid }); };
        if (what === 'signUp') { if (!/^\S+@\S+\.\S+$/.test(o.email)) return bad(400, 'INVALID_EMAIL'); if (users.has(o.email)) return bad(400, 'EMAIL_EXISTS'); if (o.password.length < 6) return bad(400, 'WEAK_PASSWORD : Password should be at least 6 characters'); const x = { uid: 'u' + ++n, email: o.email, password: o.password }; users.set(o.email, x); return ok(x); }
        if (what === 'signInWithPassword') { const x = users.get(o.email); return x && x.password === o.password ? ok(x) : bad(400, 'INVALID_LOGIN_CREDENTIALS'); }
        if (what === 'sendOobCode') return send(200, { email: o.email }); if (what === 'delete') { const t = tokens.get(o.idToken); if (!t) return bad(400, 'INVALID_ID_TOKEN'); for (const [k, x] of users) if (x.uid === t.uid) users.delete(k); return send(200, {}); }
      }
      const m = /^\/v1\/projects\/proj\/databases\/\(default\)\/documents\/saves\/(\w+)$/.exec(p); if (!m) return bad(404, 'nope', 'NOT_FOUND');
      const t = tokens.get((q.headers.authorization || '').slice(7)); if (!t || t.until < Date.now()) return bad(401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED'); if (t.uid !== m[1]) return bad(403, 'Missing or insufficient permissions.', 'PERMISSION_DENIED');
      const d = docs.get(m[1]), name = 'projects/proj/databases/(default)/documents/saves/' + m[1], show = x => { const f = u.searchParams.getAll('mask.fieldPaths'); return { name, createTime: x.createTime, updateTime: x.updateTime, fields: f.length ? Object.fromEntries(Object.entries(x.fields).filter(e => f.includes(e[0]))) : x.fields }; };
      if (q.method === 'GET') return d ? send(200, show(d)) : bad(404, `Document "${name}" not found.`, 'NOT_FOUND'); if (q.method === 'DELETE') { docs.delete(m[1]); return send(200, {}); }
      const ex = u.searchParams.get('currentDocument.exists'), ut = u.searchParams.get('currentDocument.updateTime'); if (ex === 'false' && d) return bad(409, `Document already exists: ${name}`, 'ALREADY_EXISTS'); if (ut && !d) return bad(404, `No document to update: ${name}`, 'NOT_FOUND'); if (ut && ut !== d.updateTime) return bad(400, 'the stored version does not match the required base version', 'FAILED_PRECONDITION');
      const f = JSON.parse(b).fields; if (Object.keys(f).sort().join() !== 'at,device,hand,save,ver' || f.save.stringValue.length >= 600000 || !/^\d+$/.test(f.at.integerValue) || f.device.stringValue.length > 40) return bad(403, 'Missing or insufficient permissions.', 'PERMISSION_DENIED');
      const now = stamp(), x = { fields: f, createTime: d ? d.createTime : now, updateTime: now }; docs.set(m[1], x); send(200, show(x));
    });
  });
  return new Promise(y => srv.listen(0, '127.0.0.1', () => { const u = 'http://127.0.0.1:' + srv.address().port; y({ cfg: { key: 'k', project: 'proj', hosts: { auth: u, token: u, store: u } }, users, docs, tokens, refresh, log, set: o => mode = o, stop: () => { srv.close(); srv.closeAllConnections(); } }); }));
}
module.exports = { start };
if (require.main === module) start().then(f => console.log(JSON.stringify(f.cfg)));
