// 把 src/ 合併成一個可離線執行的 HTML。執行:node build.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const changes = JSON.parse(fs.readFileSync(path.join(__dirname, 'changelog.json'), 'utf8'));
if (changes.some((c, i) => !(c.code > (changes[i + 1] || { code: 0 }).code) || !/^\d+(\.\d+)+$/.test(c.name) || !c.notes.length)) throw new Error('changelog.json 的版本順序或內容不對');
const js = `const CHANGES = ${JSON.stringify(changes).replace(/</g, '\\u003c')};\n` + ['lang.js', 'data.js', 'brace.js', 'blocks.js', 'recipe.js', 'langs.js', 'game.js', 'advisor.js', 'draw.js', 'blockui.js', 'ui.js'].map(rd).join('\n');
if (/<\/script/i.test(js)) throw new Error('JS 內含 </script');
const out = rd('index.html').replace('/*CSS*/', () => rd('style.css')).replace('/*JS*/', () => js);
if (/(src|href)="https?:|url\(http|fetch\(|XMLHttpRequest|WebSocket/.test(out)) throw new Error('含有網路連線');
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', '無人機農場.html'), out);
console.log('dist/無人機農場.html', (out.length / 1024).toFixed(0) + ' KB');
