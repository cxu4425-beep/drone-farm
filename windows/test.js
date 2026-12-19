// 實際打開 Windows 版來測試:存檔、只開一個視窗、擋下連線、帳號同步、自動更新。會在桌面上短暫開啟視窗。
// 執行:node build.js && node windows/test.js(可加 --lib=資料夾、--shots=資料夾)
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), crypto = require('crypto'), { execFile, execFileSync, spawn } = require('child_process'), fire = require('../test/fakefire.js');
const opt = k => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a && a.slice(k.length + 3); };
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('FAIL', n, x === undefined ? '' : x); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'farm-win-')), at = (...p) => path.join(tmp, ...p), exe = at('app', 'drone-farm.exe'), data = at('data'), next = at('next.exe'), kids = new Set(), shots = opt('shots');
const sleep = ms => new Promise(r => setTimeout(r, ms)), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const until = async (n, f, ms = 20000) => { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; if (Date.now() > end) throw new Error('等不到:' + n); await sleep(60); } };
const build = (out, ...a) => new Promise((y, n) => execFile(process.execPath, [path.join(__dirname, 'build-exe.js'), '--test', '--out=' + out, ...(opt('lib') ? ['--lib=' + opt('lib')] : []), ...a], (e, o, s) => e ? n(new Error(o + s)) : y()));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
const DEBUG = 9300 + Math.floor(Math.random() * 600); let base, mode = {};
function open() { const p = spawn(exe, ['--data=' + data, '--base=' + base], { env: Object.assign({}, process.env, { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + DEBUG }) }); kids.add(p.pid); p.done = new Promise(r => p.on('exit', c => { kids.delete(p.pid); r(c); })); return p; }
async function page() { // 連到視窗裡的頁面
  const info = await until('頁面', async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find(x => x.type === 'page' && x.url.includes('drone-farm.example')));
  const ws = new WebSocket(info.webSocketDebuggerUrl); await new Promise((y, n) => { ws.onopen = y; ws.onerror = n; }); let id = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async s => { const r = (await send('Runtime.evaluate', { expression: s, awaitPromise: true, returnByValue: true, userGesture: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value; };
  await until('遊戲', () => run('!!window.__farm')); return { run, close: () => ws.close(), sheet: () => run("document.querySelector('#sheet').hidden ? '' : document.querySelector('#sheet').innerText"), click: a => run(`document.querySelector('#sheet [data-a=${a}]').click()`), shot: async n => { if (shots) fs.writeFileSync(path.join(shots, n + '.png'), Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')); } };
}
const shut = async p => { execFileSync('taskkill', ['/PID', String(p.pid)], { stdio: 'ignore' }); const c = await Promise.race([p.done, sleep(15000).then(() => 'timeout')]); t('關得掉', c === 0, c); await until('瀏覽器結束', async () => { try { await fetch(`http://127.0.0.1:${DEBUG}/json`); return false; } catch (e) { return true; } }); };

(async () => {
  fs.mkdirSync(at('app')); const f = await fire.start(), web = at('page.html'); fs.writeFileSync(at('cloud.json'), JSON.stringify(f.cfg)); execFileSync(process.execPath, [path.join(__dirname, '../build.js'), '--cloud=' + at('cloud.json'), '--out=' + web]);
  await Promise.all([build(exe, '--page=' + web), build(next, '--page=' + web, '--code=99', '--name=9.9')]);
  const fresh = fs.readFileSync(next), srv = http.createServer((q, r) => {
    if (q.url === '/latest/download/version.json') { if (mode.down) return q.socket.destroy(); const win = { sha256: mode.hash || sha(fresh), size: fresh.length }; return r.end(JSON.stringify(Object.assign({ code: mode.code || 99, name: '9.9', sha256: 'a'.repeat(64), size: 5, log: [{ code: 99, name: '9.9', notes: ['電腦版測試'] }] }, mode.nowin ? {} : { win }))); }
    if (q.url === '/download/v9.9/drone-farm.exe') return mode.gone ? (r.statusCode = 404, r.end()) : r.end(mode.other || fresh); r.statusCode = 404; r.end();
  }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}/`;
  // 第一次打開、存檔、只開一個視窗
  mode = { nowin: true }; let p = open(), w = await page();
  t('Updater', await w.run('Updater.os') === 'win'); t('開場', /開始耕種/.test(await w.sheet())); await w.shot('win-start');
  t('擋下連線', await w.run("fetch('https://example.com').then(() => 1, () => 0)") === 0); await w.run("location.href = 'https://example.com/'"); await sleep(300); t('不能離開頁面', await w.run('location.href') === 'https://drone-farm.example/'); t('不能開新視窗', await w.run("window.open('https://example.com') === null"));
  await w.click('close'); await w.run("document.querySelector('#sheet [data-l=py]').click()"); await until('選好語言', () => w.run('__farm.S.lang === "py"')); await w.run("document.querySelector('#sheet').hidden || onBack(); __farm.S.items.rice = 4321; __farm.S.progs[0].src = 'while True:\\n    harvest()\\n    move(Up)\\n'");
  const two = open(); t('第二個會自己關掉', await Promise.race([two.done, sleep(8000).then(() => 'timeout')]) === 0); t('第一個還在', alive(p.pid)); await w.shot('win-farm'); w.close(); await shut(p);
  t('記住視窗', /^-?\d+,-?\d+,\d+,\d+,[01]$/.test(fs.readFileSync(path.join(data, 'window.txt'), 'utf8')));
  // 沒有電腦版的資訊、沒有網路:安靜
  p = open(); w = await page(); t('存檔還在', await w.run('__farm.S.items.rice') >= 4321, await w.run('__farm.S.items.rice')); t('程式還在', (await w.run('__farm.S.progs[0].src')).includes('while True')); await sleep(700); t('沒有電腦版就不提示', !/新版/.test(await w.sheet())); mode = { down: true }; await w.run('Updater.check()'); await sleep(700); t('沒有網路不提示', !/更新/.test(await w.sheet()));
  // 帳號:註冊、關閉時存到雲端、在別台玩過之後打開就接著玩
  mode = { nowin: true }; await w.run("document.querySelector('#gear').click(); document.querySelector('[data-a=account]').click()"); await w.run("document.querySelector('#amail').value = 'w@b.co'; document.querySelector('#apass').value = 'secret1'; document.querySelector('#aform [data-k=up]').click()"); await until('註冊', async () => /上次同步/.test(await w.sheet())); await w.shot('win-account'); t('存到雲端', f.docs.size === 1);
  const doc = () => JSON.parse([...f.docs.values()][0].fields.save.stringValue); await w.run("onBack(); dispatchEvent(new Event('pointerdown')); __farm.S.items.rice = 5555"); w.close(); await shut(p); t('關閉時存到雲端', doc().items.rice >= 5555, doc().items.rice);
  { const d = [...f.docs.values()][0], o = doc(); o.items.rice = 7777; d.fields = Object.assign({}, d.fields, { save: { stringValue: JSON.stringify(o) }, device: { stringValue: '手機' }, hand: { integerValue: String(Date.now()) } }); d.updateTime = new Date(Date.now() + 1000).toISOString(); }
  p = open(); w = await page(); await until('換成手機的進度', async () => { try { return await w.run('__farm.S.items.rice') >= 7777; } catch (e) { w = await page(); } }); t('接著玩', true); t('提示', /手機/.test(await until('提示', () => w.run("document.querySelector('#toast').textContent")))); await w.run('onBack()'); f.stop();
  const before = sha(fs.readFileSync(exe)), tryOne = async (m, re) => { mode = m; await w.run('Updater.check()'); await until('更新畫面', async () => /9\.9/.test(await w.sheet())); await w.click('update'); const s = await until('錯誤', async () => { const x = await w.sheet(); return /沒有更新成功/.test(x) && x; }); t('錯誤訊息 ' + re, re.test(s), s); t('原本的程式沒有變 ' + re, sha(fs.readFileSync(exe)) === before && fs.readdirSync(at('app')).length === 1, fs.readdirSync(at('app')).join()); await w.shot('win-error'); await w.click('close'); };
  await tryOne({ hash: 'b'.repeat(64) }, /檔案不完整/); await tryOne({ gone: true }, /404|沒有回應/); await tryOne({ other: fresh.subarray(0, 5000) }, /檔案不完整/);
  // 真的更新
  mode = {}; await w.run('Updater.check()'); await until('更新畫面', async () => /電腦版測試/.test(await w.sheet())); await w.shot('win-update'); await w.click('update'); const r = await until('準備好', async () => { const x = await w.sheet(); return /準備好了|沒有更新成功/.test(x) && x; }); t('更新完成', /準備好了/.test(r), r); await w.shot('win-ready'); t('已換成新版', sha(fs.readFileSync(exe)) === sha(fresh));
  await w.click('reopen'); w.close(); t('舊的關閉', await Promise.race([p.done, sleep(15000).then(() => 'timeout')]) === 0);
  w = await page(); t('新版打開了', /已更新到 9\.9 版/.test(await until('更新紀錄', () => w.sheet())), await w.sheet()); t('更新後存檔還在', await w.run('__farm.S.items.rice') >= 7777); await w.shot('win-after'); t('舊檔清掉了', fs.readdirSync(at('app')).join() === 'drone-farm.exe', fs.readdirSync(at('app')).join());
  const pid = +execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process | Where-Object { $_.Path -eq '${exe}' }).Id`], { encoding: 'utf8' }).trim(); t('新版只有一個', pid > 0); w.close(); if (pid) { execFileSync('taskkill', ['/PID', String(pid)], { stdio: 'ignore' }); await until('新版關閉', () => !alive(pid)); } srv.close(); srv.closeAllConnections();
})().catch(e => { bad++; console.log('FAIL', e.stack); }).finally(async () => {
  for (const id of kids) try { process.kill(id); } catch (e) { /* 已經關了 */ }
  for (let i = 0; i < 20; i++) try { fs.rmSync(tmp, { recursive: true, force: true }); break; } catch (e) { await sleep(300); }
  console.log(`通過 ${ok},失敗 ${bad}`); process.exit(bad ? 1 : 0);
});
