// 讓一位「完全照顧問建議做」的玩家玩一遍,看多久能辦豐年祭。執行:node test/advisor-play.js [詳細]
const { Game, newState, UP } = require('../src/game.js');
const A = require('../src/advisor.js');
const S = newState(), g = new Game(S, { end: (p, e) => { if (e) { console.log('錯誤', e.line, e.title); process.exit(1); } } });
let t = 0, max = 0, n = 0; const t0 = Date.now(), mm = s => s === Infinity ? '∞' : (s / 60).toFixed(1);
while (!S.won && t < 6 * 3600) {
  const c = Date.now(), it = A.plan(g, 0); let r; while (!(r = it.next()).done); r = r.value; const ms = Date.now() - c; max = Math.max(max, ms); n++;
  for (const id of r.buy) if (!g.buy(id)) throw new Error('買不起 ' + id);
  if (!r.goal) { console.log('全部買完'); break; }
  if (!r.best) { console.log('沒有建議', r); break; }
  const x = r.team || r.best; S.progs[0].src = x.src; const e = g.start(0); if (e.error) { console.log(e.error.line, e.error.title, r.best.src); process.exit(1); }
  const s = t, lim = t + Math.max(60, x.t * 1.6); while (!g.canBuy(UP[r.goal]) && t < lim) { g.tick(1 / 20); t += 1 / 20; }
  console.log(`${mm(t).padStart(6)} 分 ${r.goal} ${S.up[r.goal] + 1} [${x.id}${r.team ? ' ' + r.team.n + ' 台' : ''}] 預估 ${mm(x.t)} 實際 ${mm(t - s)}${t >= lim ? ' 逾時' : ''}  ${ms}ms`);
}
console.log('結束', mm(t), '分;諮詢', n, '次,最久', max, 'ms,總共', Date.now() - t0, 'ms', JSON.stringify(S.up));
