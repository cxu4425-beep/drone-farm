// 直譯器、錯誤提示、圖鑑範例的測試。執行:node test/run.js
const { compile, applyFix } = require('../src/lang.js');
const { Game, newState, migrate, MISSIONS, UPS, ITEMS } = require('../src/game.js');
const { CODEX, ALIAS } = require('../src/data.js');
let ok = 0, bad = 0;
const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('FAIL', n, x === undefined ? '' : x); } };
function world(all) { const S = newState(); if (all) { UPS.forEach(u => { if (u.max === 1 && u.id !== 'fest') S.up[u.id] = 1; }); S.up.field = 2; S.up.speed = 4; S.up.fleet = 2; ITEMS.forEach(i => S.items[i] = 5000); } S.mission = 99; return S; }
function run(src, sec = 30, all = true, S) {
  S = S || world(all); const logs = []; let err = null, done = false;
  const g = new Game(S, { log: (k, m, l) => logs.push(k === 'print' ? m : '!' + m), end: (p, e, d) => { err = e; done = !!d; } });
  S.progs[0].src = src; const r = g.start(0); if (r.error) return { err: r.error, logs, g, S };
  for (let i = 0; i < sec * 30 && g.runOf(0); i++) g.tick(1 / 30);
  return { err, logs, done, g, S };
}
// ---- 語言 ----
const out = (src, ...exp) => { const r = run(src, 5); t(src, !r.err && r.logs.join('|') === exp.join('|'), r.err ? r.err.line + ':' + r.err.title : r.logs.join('|')); };
out('print(1+2*3, 7//2, -7//2, -7%3, 2**3**2, 7/2)', '7 3 -4 2 512 3.5');
out('x=[3,1,2]\nx.sort()\nprint(x, x[-1], x[1:], x[::-1])', '[1, 2, 3] 3 [2, 3] [3, 2, 1]');
out('a,b=1,2\na,b=b,a\nprint(a,b)', '2 1');
out('print((1,), (1,2), [], {}, "a", ["a"])', "(1,) (1, 2) [] {} a ['a']");
out('def f(n):\n  if n<2: return n\n  return f(n-1)+f(n-2)\nprint(f(10))', '55');
out('def f(a,b=2):\n    return a*b\nprint(f(3), f(3,b=5))', '6 15');
out('c=0\ndef f():\n    global c\n    c+=1\nf()\nf()\nprint(c)', '2');
out('print(sorted([(1,2),(0,5)], key=lambda p:p[1], reverse=True))', '[(0, 5), (1, 2)]');
out('d={}\nd[(1,2)]=3\nprint((1,2) in d, d.get(9,0), 5 not in [1])', 'True 0 True');
out('for i in range(5):\n    if i==1: continue\n    if i==3: break\n    print(i)', '0', '2');
out('n=3\nprint(f"有 {n+1} 個 {n/7:.2f}")', '有 4 個 0.43');
out('print([x*2 for x in range(4) if x%2==1], 0<1<2, not True or False)', '[2, 6] True False');
out('x = [\n  1,\n  2,\n]\nprint(len(x))', '2');
out('數量 = 3\nprint(數量)', '3');
out('i=0\nwhile True:\n    i+=1\n    if i>4:\n        break\nprint(i, "a" if i>9 else "b", max([1,5,2]), min(4,2))', '5 b 5 2');
out('print(1) # 註解「」\uff08全形\uff09', '1');
out('def outer():\n    n = 1\n    def inner():\n        return n + 1\n    return inner()\nprint(outer())', '2');
out('x = [1]\nif len(x) == 1 and x[0] == 1:\n    print("ok")\nelif x:\n    print("no")\nelse:\n    print("bad")', 'ok');
// ---- 錯誤:[程式, 行號, 標題關鍵字, 修正後是否能執行] ----
const errs = [
  ['while True\n    harvest()', 1, '冒號', 1], ['if can_harvest()\n    harvest()', 1, '冒號', 1], ['for i in range(3) # x\n    harvest()', 1, '冒號', 1],
  ['while True:\nharvest()', 2, '往右縮排', 1], ['harvest()\n    move(Up)', 2, '多了縮排', 1], ['while True:\n    harvest()\n  move(Up)', 3, '沒有對齊', 1],
  ['move\uff08Up\uff09', 1, '全形', 1], ['while True\uff1a\n    harvest()', 1, '全形', 1], ['print(\u201c哈囉\u201d)', 1, '全形', 1], ['print(\u300c哈囉\u300d)', 1, '全形', 1],
  ['while True:\n\u3000\u3000harvest()', 2, '全形空白', 1],
  ['harvst()', 1, '找不到', 1], ['Harvest()', 1, '找不到', 1], ['canHarvest()', 1, '找不到', 1], ['move(up)', 1, '找不到', 1], ['move(North)', 1, '找不到', 1], ['x = true', 1, '找不到', 1], ['foo()', 1, '找不到'],
  ['move("Up")', 1, '引號', 1], ['move("up")', 1, '引號', 1], ['plant("rice")', 1, '引號', 1], ['move()', 1, '少了東西', 1], ['harvest(1)', 1, '太多', 1], ['move', 1, '括號', 1], ['harvest', 1, '括號', 1],
  ['if can_harvest:\n    harvest()', 1, '括號', 1], ['if not can_harvest:\n    harvest()', 1, '括號', 1], ['move Up', 1, '括號', 1], ['print "hi"', 1, '括號', 1],
  ['x = 1\nif x = 1:\n    harvest()', 2, '==', 1], ['x = 1\nif (x = 1):\n    harvest()', 2, '==', 1], ['x = 1\nx == 2', 2, '一個等號', 1],
  ['harvest(', 1, '右括號', 1], ['while (1 < 2:\n    harvest()', 1, '右括號', 1], ['print("a"\nharvest()', 1, '右括號', 1], ['harvest())', 1, '多了', 1], ['x = [1, 2)', 1, '配對', 1], ['x = [1 2]', 1, '逗號', 1],
  ['print("哈囉)', 1, '引號', 1], ["print('a\")", 1, '引號'],
  ['if True:\n    harvest()\nelse if False:\n    move(Up)', 3, 'elif', 1], ['if True:\n    harvest()\nelse False:\n    move(Up)', 3, 'else', 1], ['else:\n    harvest()', 1, '對應的 if'],
  ['While True:\n    harvest()', 1, 'while', 1], ['whlie True:\n    harvest()', 1, 'while', 1], ['function go():\n    harvest()', 1, 'def', 1], ['For i in range(3):\n    harvest()', 1, 'for', 1],
  ['for i in 5:\n    harvest()', 1, '數字', 1], ['for i range(5):\n    harvest()', 1, 'in', 1], ['for (i = 0; i < 5; i++):\n    harvest()', 1, ''],
  ['x = 0\nx++', 2, '++', 1], ['if True && False:\n    harvest()', 1, 'and', 1], ['if True&&!can_harvest():\n    harvest()', 1, 'and', 1], ['harvest();', 1, '分號', 1], ['harvest(); move(Up)', 1, '分號', 1], ['// 註解', 1, '註解', 1],
  ['while True {\n    harvest()\n}', 1, '大括號', 1], ['import math', 1, '不支援'], ['class A:\n    pass', 1, '不支援'], ['def go:\n    harvest()', 1, '括號', 1], ['break', 1, '迴圈'], ['return 1', 1, '函式'],
  ['while True:', 1, '沒有內容', 1], ['while True:\n    # 想一下', 1, '沒有內容', 1], ['while:\n    harvest()', 1, '條件', 1], ['x = ', 1, '右邊'], ['x = 3 +', 1, '還沒寫完'], ['5 = x', 1, '等號左邊'], ['move = 3', 1, '不能當名字'],
  ['2x = 3', 1, '數字開頭', 1], ['harvest() move(Up)', 1, '同一行', 1], ['x = 5 => 3', 1, '順序', 1], ['print(f"{foo}")', 1, '找不到'], ['x = @', 1, '看不懂'], ['harvest():', 1, '不需要冒號', 1],
  // 執行時
  ['x = 5 / 0', 1, '除以 0'], ['x = [1]\nprint(x[3])', 2, '超出'], ['print("a" + 1)', 1, '不能做'], ['c = 0\ndef f():\n    c += 1\nf()', 3, '看不到外面', 1], ['def f(a):\n    return a\nf()', 3, '參數'],
  ['def f():\n    f()\nf()', 2, '太多次'], ['x = 3\nx()', 2, '不能當指令'], ['x = {}\nprint(x["a"])', 2, '字典裡沒有'], ['x = [1]\nx.push(2)', 2, '沒有 .push'], ['till()\nif measure() > 3:\n    harvest()', 2, '不能比較'], ['x = 3\nmove(x)', 2, '方向'], ['if False:\n    y = 1\nprint(y)', 3, '還沒有值']
];
const refOk = r => !r || CODEX.some(c => c.id === (ALIAS[r] || r));
for (const [src, line, key, fixable] of errs) {
  const r = run(src, 3), e = r.err, J = JSON.stringify(src);
  t('err ' + J, e && e.line === line && e.title.includes(key), e ? `${e.line} ${e.title}` : '沒有錯誤');
  if (!e) continue;
  t('hint ' + J, !!e.hint || !!e.msg); t('ref ' + e.ref, refOk(e.ref), e.ref);
  if (!fixable) continue;
  t('has fix ' + J, !!e.fix); if (!e.fix) continue;
  let s = src, n = 0, x = e;
  while (x && x.fix && n++ < 6) { s = applyFix(s, x.fix); x = run(s, 1).err; }
  t('fixed ' + J, !x, JSON.stringify(s) + ' → ' + (x && x.title));
}
// 寫到一半、少一個字、多一個括號:都只能得到正常的錯誤提示,不可以當掉
const lib = new Game(world(true)).lib(); let fuzz = 0;
for (const c of CODEX) for (let i = 0; i <= c.ex.length; i++) for (const s of [c.ex.slice(0, i), c.ex.slice(0, i) + c.ex.slice(i + 1), c.ex.slice(0, i) + '(' + c.ex.slice(i), c.ex.slice(0, i) + ':' + c.ex.slice(i), c.ex.slice(0, i) + '\n' + c.ex.slice(i)]) {
  fuzz++;
  try { const e = compile(s, lib).error; if (e && (!e.title || !e.line || e.line > s.split('\n').length || !refOk(e.ref))) { t('bad error', false, JSON.stringify(s) + e.line + e.title + e.ref); } if (e && e.fix) applyFix(s, e.fix); }
  catch (e) { t('crash', false, JSON.stringify(s) + e.stack); }
}
t('fuzz', true);
// ---- 圖鑑與任務範例 ----
for (const c of CODEX) {
  const r = run(c.ex, 60); t('codex ' + c.id, !r.err, r.err && r.err.line + ' ' + r.err.title);
  const w = r.logs.filter(x => x[0] === '!'); if (w.length) console.log('  警告', c.id, w);
}
for (const m of MISSIONS) { t('mission ref ' + m.id, refOk(m.ref)); if (m.code) { const r = run(m.code, 10); t('mission ' + m.id, !r.err, r.err && r.err.title); } }
// ---- 逐步執行 ----
{
  const go = src => { const S = world(true), ends = []; const g = new Game(S, { end: (p, e, d, r) => ends.push([e, d, r]) }); S.progs[0].src = src; const r = g.start(0, true); if (r.error) throw r.error; const run = () => g.runOf(0) && g.runOf(0).run; const settle = () => { for (let i = 0; i < 600 && run() && !run().paused; i++) g.tick(1 / 30); }; settle(); return { g, S, ends, run, next() { g.step(0); settle(); return run() ? run().it.line : null; } }; };
  const trace = (src, max = 60) => { const w = go(src), l = [w.run().it.line]; while (w.run() && l.length < max) { const n = w.next(); if (n) l.push(n); } return l.join(' '); };
  const eq = (n, a, b) => t(n, a === b, a + ' ≠ ' + b);
  eq('step for', trace('x = 0\nfor i in range(2):\n    x += i\nprint(x)'), '1 2 3 2 3 4');
  eq('step while', trace('x = 0\nwhile x < 2:\n    x += 1\nprint(x)'), '1 2 3 2 3 2 4');
  eq('step if', trace('x = 1\nif x > 5:\n    x = 9\nelif x == 1:\n    x = 3\nelse:\n    x = 4\nmove(Up)'), '1 2 4 5 8');
  eq('step def', trace('def f(n):\n    m = n * 2\n    return m\n\na = f(4)\nb = 1'), '1 5 2 3 6');
  const w = go('def f(n):\n    m = n * 2\n    return m\na = 7\na = f(4)\nmove(Up)\nif can_harvest() and a == 8:\n    pass\nitems = list(range(50))\nwait(5)');
  t('watch empty', w.run().it.watch()[0].vars.length === 0); w.next(); w.next(); eq('watch global', JSON.stringify(w.run().it.watch()), '[{"scope":null,"vars":[["a","7"]]}]');
  w.next(); w.next(); eq('watch local', JSON.stringify(w.run().it.watch()), '[{"scope":"f","vars":[["n","4"],["m","8"]]},{"scope":null,"vars":[["a","7"]]}]');
  w.next(); eq('watch back', JSON.stringify(w.run().it.watch()), '[{"scope":null,"vars":[["a","8"]]}]'); t('note return', w.run().it.notes.some(n => n.text === 'f(4) ➜ 8'), JSON.stringify(w.run().it.notes));
  const y = w.g.drones[0].y; w.g.tick(1); t('paused stays', w.g.drones[0].y === y && w.run().paused); w.next(); t('moved one', w.g.drones[0].y === y + 1);
  w.S.grid.forEach(r => r.forEach(c => { c.g = 1; })); w.next(); t('note cond', w.run().it.notes.some(n => n.text.includes('can_harvest() ➜ True')) && w.run().it.notes.some(n => n.text.includes('條件成立')), JSON.stringify(w.run().it.notes));
  w.next(); w.next(); t('long list short', /共 50 個/.test(w.run().it.watch()[0].vars.find(v => v[0] === 'items')[1]));
  w.g.resume(0); t('resumed', !w.run().paused && w.run().it.notes === null); for (let i = 0; i < 300 && w.run(); i++) w.g.tick(1 / 30); t('ends with run', !w.run() && w.ends[0][1] === true && w.ends[0][2].it.watch()[0].vars.length === 2);
  const p = go('while True:\n    move(Up)'); p.g.resume(0); for (let i = 0; i < 50; i++) p.g.tick(1 / 30); p.g.pause(0); for (let i = 0; i < 60 && !p.run().paused; i++) p.g.tick(1 / 30); t('pause midway', p.run().paused);
  p.g.step(0); p.g.step(0); p.g.step(0); let n0 = p.run().steps; for (let i = 0; i < 90; i++) p.g.tick(1 / 30); eq('queued press', p.run().steps - n0, 2); p.g.stop(0); t('stop while paused', !p.run());
  const z = go('x = 1\ny = x / 0'); z.next(); z.next(); t('error while stepping', z.ends[0][0] && z.ends[0][0].line === 2);
  // 逐步執行和全速執行的結果要一樣
  const src = CODEX.find(c => c.id === 'list').ex, full = run(src, 5), st = []; const S = world(true); S.progs[0].src = src; const g = new Game(S, { log: (k, m) => st.push(m) }); g.start(0, true); for (let i = 0; i < 4000 && g.runOf(0); i++) { g.tick(1 / 30); g.step(0); } eq('same output', st.join('|'), full.logs.join('|'));
}
// ---- 離開期間的補算 ----
{
  const ex = id => CODEX.find(c => c.id === id).ex;
  const setup = (srcs, up = {}, give = 5000, ev) => { const S = world(true); S.up.fleet = 3; Object.assign(S.up, up); ITEMS.forEach(i => S.items[i] = give); S.progs = srcs.map((s, i) => ({ name: 'p' + i, src: s })); const g = new Game(S, ev); srcs.forEach((_, i) => { const r = g.start(i); if (r.error || r.busy) throw Error('start ' + i); }); return { S, g }; };
  // 假時鐘:每跑一批就「花掉」cost 毫秒,讓結果不受電腦快慢影響
  const go = (w, sec, budget, cost) => { let c = 0, k = 0; const it = w.g.away(sec, budget, () => (k++ % 2 ? (c += cost) : c)); let r, last = sec, n = 0; while (!(r = it.next()).done) { if (r.value > last + 1e-6 || r.value < -1e-6) t('away progress', false, r.value); last = r.value; n++; } return { est: r.value, n, cpu: c }; };
  { const a = setup([ex('r_sweep')]), b = setup([ex('r_sweep')]); const r = go(a, 1200, 1e9, 1); for (let i = 0; i < 12000; i++) b.g.tick(.1); const x = a.S.total.grass, y = b.S.total.grass; t('away exact', !r.est && Math.abs(x - y) / y < .02, x + ' ' + y); t('away time', Math.abs(a.S.stat.time - 1200) < .01, a.S.stat.time); }
  for (const id of ['r_sweep', 'r_mix', 'r_balance', 'r_pine', 'r_tea', 'away']) { // 估算和完整模擬要接近
    const a = setup([ex(id)]), b = setup([ex(id)]), ra = go(a, 14400, 1e9, 1), rb = go(b, 14400, 1000, 10); t('est used ' + id, !ra.est && rb.est && rb.cpu < 5000, rb.cpu);
    for (const i of ITEMS) { const x = a.S.total[i], y = b.S.total[i]; if (Math.max(x, y) > 2000) t('est ' + id + ' ' + i, Math.abs(x - y) / Math.max(x, y) < .2, x + ' ' + y); t('not negative', a.S.items[i] >= 0 && b.S.items[i] >= 0 && Number.isInteger(b.S.items[i])); }
    t('est clean ' + id, b.g.mul === 1 && b.S.grid.every(r => r.every(c => c.f === undefined)) && Math.abs(a.S.stat.moves - b.S.stat.moves) / a.S.stat.moves < .1);
    t('est time ' + id, Math.abs(b.S.stat.time - 14400) < .01, b.S.stat.time);
  }
  { // 材料會用光的程式:估算不能憑空多出收成
    const src = 'while True:\n    if can_harvest():\n        harvest()\n    till()\n    if get_crop() == None:\n        plant(Pineapple)\n    move(Up)\n    if get_y() == 0:\n        move(Right)', a = setup([src], {}, 3000), b = setup([src], {}, 3000); go(a, 14400, 1e9, 1); go(b, 14400, 1000, 10);
    t('runs out', Math.abs(a.S.total.pine - b.S.total.pine) / a.S.total.pine < .2, a.S.total.pine + ' ' + b.S.total.pine); t('seeds', b.S.items.rice >= 0 && b.S.items.rice < 200, b.S.items.rice); }
  { const ends = [], w = setup(['for i in range(5):\n    move(Up)', 'move(Up)\nx = 1 / 0'], {}, 5000, { end: (p, e, d) => ends.push([p, e && e.line, !!d]) }); w.S.grid.forEach(r => r.forEach(c => { c.g = 0; })); const r = go(w, 3600, 1000, 10); t('away ends', JSON.stringify(ends) === '[[1,2,false],[0,null,true]]', JSON.stringify(ends)); t('away idle', !r.est && Math.abs(w.S.stat.time - 3600) < .01 && w.S.grid.every(r => r.every(c => c.g === 1)), w.S.stat.time); }
  { const S = world(true); S.progs[0].src = 'while True:\n    move(Up)'; const g = new Game(S); t('not working', !g.working()); g.start(0, true); t('stepping not working', !g.working()); g.resume(0); t('working', g.working()); S.up.solar = 0; t('limit', g.awayLimit() === 3600); S.up.solar = 3; t('limit 8h', g.awayLimit() === 28800); }
  { const S = migrate({ grid: newState().grid, items: {}, progs: [{ name: 'a', src: '' }], cur: 5, runs: [0, 0, 7, 'x'], seen: 'bad' }); t('migrate runs', JSON.stringify(S.runs) === '[0]' && S.seen === 0 && S.cur === 0 && S.up.solar === 0); }
}
t('locked', run('plant(Rice)', 1, false).err.title.includes('還沒解鎖'));
t('spin', run('while True:\n    x = 1', 60).logs.some(x => x.includes('空轉')));
{ const r = run(CODEX.find(c => c.id === 'r_pine').ex, 200); const S = migrate(JSON.parse(JSON.stringify(r.S))); new Game(S).tick(.1); t('save', S.grid.length === 5); t('fullPine', r.S.stat.fullPine); }
t('tea combo', run(CODEX.find(c => c.id === 'r_tea').ex, 120).S.stat.bestTea >= 8);
// ---- 併發:派其他無人機做事 ----
{
  const W = 'def work(n):\n    for i in range(n):\n        move(Up)\n    print("ok", n)\n', go = (src, fleet = 2, ev) => { const S = world(true); S.up.fleet = fleet; S.progs[0].src = src; const logs = [], ends = [], g = new Game(S, Object.assign({ log: (k, m) => logs.push(k === 'print' ? m : '!' + m), end: (p, e, d) => ends.push([p, e && e.line, !!d]) }, ev)), r = g.start(0); return { S, g, logs, ends, r, sec(n) { for (let i = 0; i < n * 30; i++) g.tick(1 / 30); return this; } }; };
  const eq = (n, a, b) => t(n, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)), busy = g => g.drones.filter(d => d.run).length;
  { const w = go(W + 'print(get_idle(), spawn(work, 10), spawn(work, 5), spawn(work, 1), get_idle())\nwait_all()\nprint("all")').sec(5); eq('crew', [w.logs, w.ends, busy(w.g), w.S.stat.two], [['2 True True False 0', 'ok 5', 'ok 10', 'all'], [[0, null, true]], 0, true]); }
  { const w = go(W + 'spawn(work, 20)\nspawn(work, 20)\nmove(Up)'), a = w.g.speed(); w.sec(25 / a); t('crew at the same time', !w.g.runOf(0) && w.S.stat.moves === 41, w.S.stat.moves); } // 41 步在 25 步的時間內做完
  { const w = go(W + 'for i in range(4):\n    spawn(work, 2)\nprint("end")').sec(3); eq('crew full', w.logs, ['!沒有閒著的無人機,這個工作沒有派出去', 'end', 'ok 2', 'ok 2']); }
  eq('crew handled false', go(W + 'if not spawn(work, 1):\n    work(1)\nok = spawn(work, 1)', 0).r.error.title, '「spawn」還沒解鎖'); eq('crew no warn', go(W + 'for i in range(4):\n    if not spawn(work, 1):\n        work(1)').sec(3).logs, ['ok 1', 'ok 1', 'ok 1', 'ok 1']);
  { const w = go('def a():\n    wait(1)\n    print("a")\ndef b():\n    spawn(a)\n    print("b")\nspawn(b)\nwait_all()\nprint("end")').sec(3); eq('crew nested', w.logs, ['b', 'a', 'end']); }
  { const w = go('def bad():\n    move(Up)\n    x = 1 / 0\nspawn(bad)\nwhile True:\n    move(Up)').sec(3); eq('crew error stops all', [w.ends, busy(w.g)], [[[0, 3, false]], 0]); }
  { const w = go('def f():\n    while True:\n        move(Up)\nspawn(f)\nspawn(f)'); w.sec(2); t('crew keeps running', busy(w.g) === 3 && w.g.runOf(0).run.over && w.g.crew(0).length === 2 && w.g.working()); w.g.stop(0); eq('crew stop', [busy(w.g), w.ends], [0, [[0, null, false]]]); w.S.progs.push({ name: 'b', src: 'while True:\n    move(Up)' }); t('drones free again', !!w.g.start(1).drone); t('restart', !!w.g.start(0).drone && w.sec(1) && busy(w.g) === 3); w.g.stopAll(); t('stop all', busy(w.g) === 0); }
  { const w = go('n = 0\ndef add():\n    global n\n    k = 5\n    for i in range(10):\n        n += 1\nk = 1\nspawn(add)\nspawn(add)\nwait_all()\nprint(n, k)').sec(2); eq('crew shares globals', w.logs, ['20 1']); }
  eq('crew commands', go('spawn(harvest)\nspawn(move, Up)\nwait_all()\nprint(1)').sec(2).logs, ['1']); t('crew sweep', go(W.replace('def', 'def') + CODEX.find(c => c.id === 'r_team').ex).sec(30).S.stat.sweep);
  { const w = go('def f():\n    while True:\n        move(Up)\nspawn(f)\nwait(0)\nwait(0)\nwait_all()'); w.g.stop(0); w.g.start(0, true); const R = () => w.g.runOf(0).run, to = () => { w.g.step(0); for (let i = 0; i < 90 && !R().paused; i++) w.g.tick(1 / 30); }; for (let i = 0; i < 9 && !R().paused; i++) w.g.tick(1 / 30); to(); to(); t('crew step line', R().paused && w.g.crew(0).length === 1, R().it.line); w.sec(1); const m = w.S.stat.moves; w.sec(2); t('crew waits while paused', w.S.stat.moves === m, w.S.stat.moves - m); t('stepping crew not working', !w.g.working()); w.g.resume(0); w.sec(1); t('crew resumes', w.S.stat.moves > m); }
  { const w = go(CODEX.find(c => c.id === 'r_team').ex), one = go(CODEX.find(c => c.id === 'r_team').ex.replace('not spawn(work, x)', 'True')); const a = w.g.away(3600, 1e9), b = one.g.away(3600, 1e9); while (!a.next().done); while (!b.next().done); t('crew away', w.S.stat.harvests > one.S.stat.harvests * 1.3 && busy(w.g) >= 1, [w.S.stat.harvests, one.S.stat.harvests]); const s = JSON.stringify(w.S); t('crew save', !/"run"/.test(s)); }
  for (const [s, line, key, fix] of [['spawn(work(3))', 5, '不要加括號', 'spawn(work, 3)'], ['x = spawn(work(), 1)', 5, '不要加括號', 'x = spawn(work, 1)'], ['spawn("work")', 5, '需要一個函式', 'spawn(work)'], ['spawn()', 5, '少了東西'], ['spawn(work)', 5, '少了參數'], ['x = 3\nspawn(x)', 6, '需要一個函式'], ['spawn(print)', 5, '需要一個函式'], ['spawn(3)', 5, '需要一個函式'], ['spawn', 5, '括號'], ['wait_all(1)', 5, '太多']]) { const w = go(W + s), e = w.r.error || (w.g.ev.end = (p, e) => w.e = e, w.sec(1), w.e); t('crew err ' + s, e && e.line === line && e.title.includes(key) && e.hint, e && [e.line, e.title, e.hint]); if (fix) t('crew fix ' + s, e.fix && applyFix(W + s, e.fix) === W + fix, e.fix); }
}
console.log(`通過 ${ok},失敗 ${bad},亂改測試 ${fuzz} 組`); process.exit(bad ? 1 : 0);
