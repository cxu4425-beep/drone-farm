// 把 src/ 合併成一個可離線執行的 HTML。執行:node build.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const changes = JSON.parse(fs.readFileSync(path.join(__dirname, 'changelog.json'), 'utf8'));
if (changes.some((c, i) => !(c.code > (changes[i + 1] || { code: 0 }).code) || !/^\d+(\.\d+)+$/.test(c.name) || !c.notes.length)) throw new Error('changelog.json 的版本順序或內容不對');
// cloud.json:Firebase 的 { key, project },和 AI 轉接站的網址 ai(可以沒有)。這兩個值本來就是公開的,權限由 firebase/firestore.rules 控管。沒有這個檔案就沒有帳號功能,頁面也不能連線
const opt = k => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a && a.slice(k.length + 3); }, cf = opt('cloud') || path.join(__dirname, 'cloud.json'), cloud = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : null, { HOSTS } = require('./src/cloud.js');
const js = `const CLOUD = ${JSON.stringify(cloud)};\nconst CHANGES = ${JSON.stringify(changes).replace(/</g, '\\u003c')};\n` + ['lang.js', 'data.js', 'brace.js', 'blocks.js', 'recipe.js', 'langs.js', 'game.js', 'advisor.js', 'ask.js', 'draw.js', 'blockui.js', 'cloud.js', 'ui.js'].map(rd).join('\n');
if (/<\/script/i.test(js)) throw new Error('JS 內含 </script');
const out = rd('index.html').replace('/*CONNECT*/', cloud ? ' connect-src ' + [...new Set(Object.values(cloud.hosts || HOSTS).concat(cloud.ai ? new URL(cloud.ai).origin : []))].join(' ') + ';' : '').replace('/*CSS*/', () => rd('style.css')).replace('/*JS*/', () => js);
if (/(src|href)="https?:|url\(http|XMLHttpRequest|WebSocket|sendBeacon/.test(out) || (out.match(/\bfetch\(/g) || []).length !== 1) throw new Error('含有預期之外的網路連線'); // 只有同步那一處會用到 fetch
const to = opt('out') || path.join(__dirname, 'dist', '無人機農場.html'); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, out);
console.log(path.basename(to) + (cloud ? '(有帳號功能)' : '(沒有帳號功能)'), (out.length / 1024).toFixed(0) + ' KB');
