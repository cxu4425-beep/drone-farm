/* 帳號與同步。帳號用 Firebase Authentication,進度存在 Cloud Firestore,都直接呼叫 REST API。
   不碰畫面,可以在 Node 裡單獨測試。沒有登入就完全不會連線。 */
(function (root) {
'use strict';
const HOSTS = { auth: 'https://identitytoolkit.googleapis.com', token: 'https://securetoken.googleapis.com', store: 'https://firestore.googleapis.com' };
const MSG = { __proto__: null,
  EMAIL_EXISTS: '這個 email 已經註冊過了,請直接登入', INVALID_LOGIN_CREDENTIALS: 'email 或密碼不對', INVALID_PASSWORD: 'email 或密碼不對', EMAIL_NOT_FOUND: 'email 或密碼不對',
  INVALID_EMAIL: '這個 email 的格式不對', MISSING_EMAIL: '請輸入 email', MISSING_PASSWORD: '請輸入密碼', WEAK_PASSWORD: '密碼至少要 6 個字', PASSWORD_DOES_NOT_MEET_REQUIREMENTS: '密碼太簡單,換一個長一點的',
  TOO_MANY_ATTEMPTS_TRY_LATER: '試太多次了,等幾分鐘再試', USER_DISABLED: '這個帳號已經被停用', OPERATION_NOT_ALLOWED: '雲端還沒開放用 email 註冊', CREDENTIAL_TOO_OLD_LOGIN_AGAIN: '為了安全,請先登出再登入一次', RESOURCE_EXHAUSTED: '今天的雲端用量滿了,明天再試', PERMISSION_DENIED: '雲端不允許存取,請回報這個問題',
  USER_LIMIT: '今天問 AI 的次數用完了,明天再來', DAY_LIMIT: '今天大家的 AI 次數用完了,明天再來', NOT_READY: 'AI 還沒有設定好', BUSY: 'AI 現在很忙,等一下再試', SIGN_IN: '登入過期了,請重新登入', BAD_REQUEST: 'AI 看不懂這個要求' };
const GONE = ['TOKEN_EXPIRED', 'USER_NOT_FOUND', 'USER_DISABLED', 'INVALID_REFRESH_TOKEN', 'MISSING_REFRESH_TOKEN', 'INVALID_ID_TOKEN', 'UNAUTHENTICATED'];
class CloudError extends Error {
  constructor(code, status) { super(MSG[code] || (code === 'OFFLINE' ? '現在連不上網路' : code === 'SIGNED_OUT' ? '登入過期了,請重新登入' : `雲端出了問題(${code})`)); this.code = code; this.status = status || 0; }
}

// 用來判斷「有沒有進度變化」。經過的時間一直在變,不算在內
function digest(S) {
  const s = JSON.stringify([S.items, S.total, S.up, S.mission, S.won, S.lang, S.progs.map(p => [p.name, p.src, p.lang])]); let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length.toString(36);
}
// 還沒玩過的農場:可以直接換成雲端的進度
const blank = S => S.mission < 2 && Object.values(S.up).every(v => !v) && S.progs.length === 1 && S.progs[0].src.length < 60;

class Cloud {
  /* cfg:{ key, project, hosts? };store:{ get, set } 存登入狀態;net:fetch
     me:{ uid, email, refresh, rev 上次同步的版本, sum 當時的內容, at 上次同步時間,
          touched 之後玩家有沒有碰過這台, hand 碰的時間, seen 上次看到的雲端存檔裡的 hand, own 最後一次是不是這台存的 } */
  constructor(cfg, store, net) { this.cfg = cfg; this.h = cfg.hosts || HOSTS; this.store = store; this.net = net; this.me = store.get() || null; this.id = null; this.until = 0; }
  keep(o) { this.me = o === null ? null : Object.assign({}, this.me, o); this.store.set(this.me); }
  async req(url, o = {}) {
    let r; try { r = await this.net(url, o); } catch (e) { throw new CloudError('OFFLINE'); }
    let j = null; try { j = await r.json(); } catch (e) { /* 沒有內容 */ }
    if (r.ok) return j || {}; let e = j && (Array.isArray(j) ? j[0] : j).error || {}; if (typeof e === 'string') e = { message: e }; let code = String(e.message || '').split(/[ :]/)[0]; if (!/^[A-Z_]{4,}$/.test(code)) code = e.status || 'HTTP_' + r.status; throw new CloudError(code, r.status);
  }
  post(path, body) { return this.req(`${this.h.auth}/v1/accounts:${path}?key=${this.cfg.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  async enter(path, email, password) {
    const r = await this.post(path, { email, password, returnSecureToken: true }); this.id = r.idToken; this.until = Date.now() + r.expiresIn * 1000;
    this.keep(null); this.keep({ uid: r.localId, email: r.email || email, refresh: r.refreshToken, rev: null, sum: null, touched: false, hand: 0, seen: 0, own: false, at: 0 });
  }
  signUp(email, password) { return this.enter('signUp', email, password); }
  signIn(email, password) { return this.enter('signInWithPassword', email, password); }
  forgot(email) { return this.post('sendOobCode', { requestType: 'PASSWORD_RESET', email }); }
  signOut() { this.id = null; this.until = 0; this.keep(null); }
  async remove() { // 先刪進度再刪帳號,不會留下沒有主人的資料
    await this.doc('DELETE'); await this.post('delete', { idToken: await this.token() }); this.signOut();
  }
  async token(spare = 600e3) { // spare:剩不到這麼久就先換新的
    if (!this.me) throw new CloudError('SIGNED_OUT'); if (this.id && Date.now() < this.until - spare) return this.id;
    const uid = this.me.uid; let r; try { r = await this.req(`${this.h.token}/v1/token?key=${this.cfg.key}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(this.me.refresh) }); }
    catch (e) { if (GONE.includes(e.code)) { this.signOut(); throw new CloudError('SIGNED_OUT'); } throw e; }
    if (!this.me || this.me.uid !== uid) throw new CloudError('SIGNED_OUT'); this.id = r.id_token; this.until = Date.now() + r.expires_in * 1000; this.keep({ refresh: r.refresh_token }); return this.id;
  }
  async doc(method, query = '', body, keepalive) {
    const uid = this.me && this.me.uid, t = await this.token();
    return this.req(`${this.h.store}/v1/projects/${this.cfg.project}/databases/(default)/documents/saves/${uid}${query}`, { method, headers: Object.assign({ Authorization: 'Bearer ' + t }, body && { 'Content-Type': 'application/json' }), body: body && JSON.stringify(body), keepalive: !!keepalive });
  }
  // 請 AI 顧問寫程式。回傳 AI 的文字;left 是今天還能問幾次
  async ai(messages, facts) { const t = await this.token(), r = await this.req(this.cfg.ai, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, facts }), wait: 90e3 }); this.left = r.left; return r.text; }
  // 雲端的存檔。full 才會下載內容,平常只看版本。沒有存檔時回傳 null
  async look(full) {
    const q = full ? '' : '?' + ['at', 'device', 'ver', 'hand'].map(x => 'mask.fieldPaths=' + x).join('&');
    try { const d = await this.doc('GET', q), f = d.fields || {}; return { rev: d.updateTime, at: +(f.at || {}).integerValue || 0, hand: +(f.hand || {}).integerValue || 0, ver: +(f.ver || {}).integerValue || 0, device: (f.device || {}).stringValue || '', save: (f.save || {}).stringValue }; } catch (e) { if (e.status === 404) return null; throw e; }
  }
  /* 存到雲端。只有雲端還是上次看到的版本時才會蓋過去,否則丟出 CONFLICT */
  async put(S, ver, device, keepalive) {
    if (!this.me) throw new CloudError('SIGNED_OUT'); const uid = this.me.uid, rev = this.me.rev, hand = this.me.touched ? this.me.hand : this.me.seen, sum = digest(S), text = JSON.stringify(S), q = (rev ? 'currentDocument.updateTime=' + encodeURIComponent(rev) : 'currentDocument.exists=false') + '&mask.fieldPaths=at';
    const body = { fields: { save: { stringValue: text }, at: { integerValue: String(Date.now()) }, hand: { integerValue: String(hand) }, ver: { integerValue: String(ver) }, device: { stringValue: String(device).slice(0, 40) } } };
    this.keep({ touched: false }); let d; // 存的途中又有操作的話,會再變成 true
    try { d = await this.doc('PATCH', '?' + q, body, keepalive && text.length < 60000); } catch (e) { if (this.me && this.me.uid === uid) this.keep({ touched: true }); if (['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED', 'NOT_FOUND'].includes(e.code) || e.status === 409 || e.status === 412) throw new CloudError('CONFLICT', e.status); throw e; }
    if (this.me && this.me.uid === uid) this.keep({ rev: d.updateTime, sum, seen: hand, own: true, at: Date.now() });
  }
  touch() { if (!this.me) return; if (this.me.touched) this.me.hand = Date.now(); else this.keep({ touched: true, hand: Date.now() }); }
  took(c, S) { this.keep({ rev: c.rev, seen: c.hand, sum: digest(S), touched: false, own: false, at: Date.now() }); } // 這台已經換成雲端的這一版
  /* 看看該做什麼:{ do: 'none' | 'put' | 'take' | 'ask', cloud }
     雲端沒有變:這台有新進度就存上去。雲端變了:這台沒有動過就換成雲端的,兩邊都動過就問玩家。
     own 讓放著自己跑的那一台可以繼續存;換成別台的進度之後,要等玩家碰過這台才會再存。
     雲端變了,但那一台沒有人碰過(只是程式自己在跑):以玩家正在玩的這台為準。 */
  async plan(S) {
    const c = await this.look(), m = this.me, dirty = digest(S) !== m.sum; 
    if (!c) { // 之前有、現在沒有了:帳號可能在別台刪掉了。舊的登入憑證還能用一陣子,所以先換一張新的確認帳號還在,不要把進度又傳上去
      if (m.rev) { this.until = 0; await this.token(); this.keep({ rev: null }); } return { do: 'put', cloud: null };
    }
    if (c.rev === m.rev) return { do: dirty && (m.touched || m.own) ? 'put' : 'none', cloud: c };
    if (!m.rev) return { do: blank(S) ? 'take' : 'ask', cloud: c }; if (!dirty || !m.touched) return { do: 'take', cloud: c };
    if (c.hand <= m.seen) { this.keep({ rev: c.rev }); return { do: 'put', cloud: c }; } return { do: 'ask', cloud: c };
  }
}
const api = { Cloud, CloudError, digest, blank, HOSTS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CloudLib = api;
})(typeof self !== 'undefined' ? self : this);
