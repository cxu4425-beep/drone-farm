/* 發布新版。步驟:
   1. 在 changelog.json 最上面加一筆(code 加 1、新的 name、這一版更新了什麼)
   2. git commit
   3. node release.js        加上 --dry 只測試和打包,不上傳 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync, spawn } = require('child_process');
const dry = process.argv.includes('--dry'), at = (...p) => path.join(__dirname, ...p), out = (c, ...a) => execFileSync(c, a, { cwd: __dirname, encoding: 'utf8' }).trim();
const REPO = /github\.com\/([\w-]+\/[\w-]+)\/releases/.exec(fs.readFileSync(at('android/src/tw/dronefarm/offline/Net.java'), 'utf8'))[1];
const log = JSON.parse(fs.readFileSync(at('changelog.json'), 'utf8')), v = log[0], tag = 'v' + v.name;
const test = f => new Promise((ok, no) => { const p = spawn(process.execPath, [at('test', f)], { stdio: 'inherit' }); p.on('exit', c => c ? no(new Error(f + ' 沒有通過')) : ok()); });
const url = (at, f) => `https://github.com/${REPO}/releases/${at}/${f}`, info = async at => (await fetch(url(at, 'version.json'))).json();

(async () => {
  if (!dry) {
    if (out('git', 'status', '--porcelain')) throw new Error('還有沒 commit 的修改');
    const tags = JSON.parse(out('gh', 'release', 'list', '--repo', REPO, '--limit', '1000', '--json', 'tagName')).map(t => t.tagName); if (tags.includes(tag)) throw new Error(tag + ' 已經發布過了,先在 changelog.json 加上新版本');
  }
  execFileSync(process.execPath, [at('build.js')], { stdio: 'inherit' });
  await Promise.all(['run.js', 'langs.js', 'blocks.js'].map(test));
  execFileSync(process.execPath, [at('android/build-apk.js')], { stdio: 'inherit' });
  const dir = at('dist', 'release'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const apk = fs.readFileSync(at('dist', '無人機農場.apk')), sha256 = crypto.createHash('sha256').update(apk).digest('hex');
  fs.writeFileSync(path.join(dir, 'drone-farm.apk'), apk); fs.copyFileSync(at('dist', '無人機農場.html'), path.join(dir, 'drone-farm.html'));
  fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ code: v.code, name: v.name, sha256, size: apk.length, log }, null, 1));
  fs.writeFileSync(path.join(dir, 'notes.md'), v.notes.map(n => '- ' + n).join('\n') + '\n\n安裝:下載 `drone-farm.apk`,在 Android 手機上打開。電腦或其他手機可以下載 `drone-farm.html`,用瀏覽器打開。\n');
  if (dry) return console.log('打包完成,沒有上傳');
  out('git', 'push', 'origin', 'HEAD:main');
  // 檔案全部傳完才會公開,所以 App 不會看到只傳到一半的版本
  console.log(out('gh', 'release', 'create', tag, ...['drone-farm.apk', 'drone-farm.html', 'version.json'].map(f => path.join(dir, f)), '--repo', REPO, '--target', out('git', 'rev-parse', 'HEAD'), '--title', v.name + ' 版', '--notes-file', path.join(dir, 'notes.md'), '--latest'));
  const here = 'download/' + tag, got = await info(here), bin = Buffer.from(await (await fetch(url(here, 'drone-farm.apk'))).arrayBuffer());
  if (got.name !== v.name || crypto.createHash('sha256').update(bin).digest('hex') !== got.sha256) throw new Error('上傳後重新下載的內容不對,請檢查發布頁');
  // App 讀的是 latest 網址。GitHub 會暫存它,剛發布時可能還指向上一版,等它換過來才算完成
  for (const end = Date.now() + 9 * 60e3; (await info('latest/download')).name !== v.name; await new Promise(r => setTimeout(r, 10e3))) if (Date.now() > end) throw new Error('檔案正確,但 latest 網址還指向上一版,請晚點再確認');
  console.log('發布完成,重新下載核對無誤:' + tag);
})().catch(e => { console.error('停止:' + e.message); process.exit(1); });
