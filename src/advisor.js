/* 農場顧問:找出下一個該買的升級,把幾種種法放進農場的複本裡實際跑一遍,挑最快湊齊材料的那一種。
   也會把玩家現在的程式跑一遍,量出它慢在哪裡。不碰任何畫面,可以在 Node 裡單獨測試。 */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports;
const { Game, ITEMS, CROPS, UPS, UP } = node ? require('./game.js') : root.Core;
const { build, crew } = node ? require('./recipe.js') : root.Recipe;
const NAME = id => CROPS[id].name, ZH = id => CROPS[id].zh;
const PRICE = { grass: 1, rice: 1.2, sweet: 1.5, pine: 2, tea: 3 }; // 湊一份材料大約要花的力氣
const DAY = 24 * 3600, DT = .1;

/* ---------- 下一個目標 ---------- */
const WEIGHT = { fleet: 1.6, solar: 3, water: 1.2, fest: 1 };
function pickGoal(g, skip) {
  const val = u => { const c = g.costOf(u); let v = 0; for (const k in c) v += c[k] * PRICE[k]; return v * (WEIGHT[u.id] || (u.max === 1 ? .5 : 1)); };
  return UPS.filter(u => g.visible(u) && g.S.up[u.id] < u.max && !(skip && skip.has(u.id))).sort((a, b) => val(a) - val(b))[0] || null;
}
const missing = (S, c) => { const r = {}; for (const k in c) if (S.items[k] < c[k]) r[k] = c[k] - S.items[k]; return r; };

// 為了湊齊 cost,要種什麼、每種材料留多少
function targets(S, cost) {
  const need = missing(S, cost), n = S.grid.length * S.grid.length, top = ITEMS.slice().reverse().find(k => need[k]) || 'grass', keep = {};
  for (const k of ITEMS) if (cost[k] && k !== top) keep[k] = cost[k];
  const mats = id => { for (const m in CROPS[id].cost) { const q = Math.max(20, Math.ceil(n * CROPS[id].cost[m] * .6 / 10) * 10); keep[m] = Math.max(keep[m] || 0, q + (cost[m] && m !== top ? cost[m] : 0)); if (m !== 'grass') mats(m); } };
  mats(top); delete keep[top];
  return { main: top, keep: ITEMS.filter(k => keep[k]).map(k => [k, keep[k]]) };
}
function candidates(S, cost) {
  const t = targets(S, cost), U = S.up, out = [], W = U.water ? [false, true] : [false];
  const add = (o, id) => W.forEach(water => out.push({ o: Object.assign({ up: U, water }, t, o), id: id + (water ? '+水' : '') }));
  add({}, 'mix');
  if (t.main === 'sweet' || t.keep.some(k => k[0] === 'sweet')) add({ big: false }, 'small');
  if (t.main === 'pine' || t.main === 'tea') add({ style: 'batch' }, 'batch');
  out.forEach(c => c.src = build(c.o)); return out;
}

/* ---------- 在農場的複本裡試跑 ---------- */
class Sim extends Game {
  call(d, name, args, line, alone) {
    const r = super.call(d, name, args, line, alone);
    if (this.watch && d.run && d.run.pi === this.watch.pi) { const w = this.watch; w.n[name] = (w.n[name] || 0) + 1; if (r.dur) w.act++; if (name === 'plant' && r.v) w.plant[args[0].id] = (w.plant[args[0].id] || 0) + 1; if (name === 'plant' && !r.v) w.noseed++; }
    return r;
  }
}
const mate = p => !!p.adv && p.adv === p.src && /^顧問 \d$/.test(p.name); // 舊版顧問開的分工分頁,會被新的建議取代
const clone = g => { const S = JSON.parse(JSON.stringify(g.S)); S.mission = 99; return S; };
// g 是真正的遊戲;S 是(可能已經先買了升級的)複本狀態。src 換成要試的程式,其他正在執行的程式照跑
function boot(g, S0, pi, src, lang, mates) {
  const S = JSON.parse(JSON.stringify(S0)), w = { pi, n: {}, act: 0, plant: {}, noseed: 0, raw: 0, cut: {}, late: {}, from: Object.assign({}, S.items), t0: S.stat.time, end: null, err: null, ended: false };
  S.progs[pi] = { name: '', src, lang };
  const s = new Sim(S, { harvest(d, id, got) { if (d.run && d.run.pi === pi && w.on) { if (!got) w.raw++; else { const c = w.cut[id] = w.cut[id] || { n: 0, sum: 0 }; c.n++; c.sum += got; if (S.stat.time - w.t0 > 60) w.late[id] = (w.late[id] || 0) + 1; } } }, end(p, e, done) { if (p === pi) { w.err = e; w.ended = !!done; } } });
  s.watch = w; w.on = true; g.drones.forEach((d, i) => { s.drones[i].x = d.x % s.size; s.drones[i].y = d.y % s.size; });
  const r = s.start(pi); if (r.error) { w.err = r.error; return { s, S, w }; }
  for (const d of g.drones) if (d.run && !d.run.up && d.run.pi !== pi && S.progs[d.run.pi] && !mate(S.progs[d.run.pi])) s.start(d.run.pi);
  for (const m of mates || []) { S.progs.push({ name: '', src: m, lang: 'py' }); s.start(S.progs.length - 1); }
  return { s, S, w };
}
/* 一直跑到湊齊 cost 為止,回傳花了幾秒(Infinity 表示湊不齊)。
   時間越長壓縮得越多:倍率跟著經過的時間增加,所以幾小時的目標也只要模擬十幾分鐘。 */
function* race(r, cost, cap, probe) {
  const { s, S, w } = r, has = () => { for (const k in cost) if (S.items[k] < cost[k]) return false; return true; };
  const score = () => { let v = 0; for (const k in cost) v += Math.min(S.items[k], cost[k]) * PRICE[k]; return v; };
  let t = 0, mark = 0, best = score(), hit = Infinity;
  while (t < cap) {
    if (has()) hit = Math.min(hit, t); if (hit < Infinity && !(probe && t < probe)) return { t: hit }; if (w.err) return { t: hit, why: 'err' };
    if (!s.runOf(w.pi)) return { t: hit, why: 'end' };
    const run = s.runOf(w.pi).run; if (run.spun && run.ops > 40000) { w.spin = true; return { t: hit, why: 'spin' }; }
    const m = s.mul = t < 240 ? 1 : Math.min(400, 1 + Math.floor((t - 120) / 120));
    for (let i = 0; i < 50 && (hit < Infinity || !has()); i++) { s.tick(DT); t += DT * m; }
    if (probe && t >= probe && !w.snap) { w.on = false; w.snap = { t, items: Object.assign({}, S.items), ready: 0, empty: 0, n: s.size * s.size }; for (const row of S.grid) for (const c of row) { if (c.crop && c.g >= 1) w.snap.ready++; if (!c.crop) w.snap.empty++; } s.watch = null; }
    const v = score(); if (v > best + 1e-9) { best = v; mark = t; } else if (t - mark > Math.max(900, mark * .5)) return { t: Infinity, why: 'stall' };
    yield t;
  }
  return { t: Infinity, why: 'slow' };
}

/* ---------- 找出現在的程式慢在哪裡 ---------- */
function diagnose(g, S, cur, best, need, cost) {
  const w = cur.w, T = [], U = S.up, add = (w0, t, h, ref) => T.push({ w: w0, t, h, ref }), sn = w.snap || { t: 1, ready: 0, empty: 0, n: S.grid.length * S.grid.length, items: S.items }, acts = Math.max(1, w.act), n2 = S.grid.length * S.grid.length;
  if (w.err) return T;
  const cuts = Object.values(w.cut).reduce((a, c) => a + c.n, 0), lack = Object.keys(need).filter(k => k !== 'grass' && !w.late[k] && !w.plant[k]);
  if (w.spin) { add(100, '程式一直在空轉,無人機沒有動作', '迴圈裡面至少要有一個 move()、harvest() 或 wait(1)。', 'while'); return T; }
  if (w.ended) add(100, '程式跑完就停了', '把要做的事放進 while True: 裡面,無人機才會一直工作。', 'while');
  if (lack.length) add(95, `現在缺${lack.map(ZH).join('和')},但你的程式沒有種`, `先 till() 翻土,再用 plant(${NAME(lack[0])}) 播種。種子要用掉${Object.keys(CROPS[lack[0]].cost).map(ZH).join('和')},庫存要留一些。`, 'plant');
  const raw = w.raw > Math.max(2, cuts * .1); if (need.grass && !w.late.grass && !lack.length && !w.ended && !raw) add(94, '現在缺牧草,但你的程式沒有收到牧草', '留幾格草地,或在牧草不夠時用 plant(Grass) 把耕地變回草地。', 'grass');
  if (raw) add(97, `有 ${Math.round(w.raw / (w.raw + cuts) * 100)}% 的採收太早,什麼都沒拿到`, '還沒成熟就採收,作物會重新長。先用 if can_harvest(): 檢查。', 'can_harvest');
  if (w.noseed > acts * .08 && w.noseed > 3) add(80, '常常因為種子材料不夠而種不下去', '播種前用 get_item() 查庫存,材料太少時先改種牧草或稻米。', 'get_item');
  if (w.seenAll === false) add(75, `無人機只飛過 ${w.seenN} 格,農田有 ${n2} 格`, '往上走完一整行,再往右移一格,就能走遍整片農田。', 'r_sweep');
  if (sn.empty > n2 * .25) add(70, `農田有 ${Math.round(sn.empty / n2 * 100)}% 是空地`, '採收之後馬上補種,空地不會產生任何收成。', 'get_crop');
  if ((w.n.wait || 0) > acts * .25) add(60, '無人機花很多時間在等待', '與其停在原地等,不如先飛去照顧別格,繞一圈回來就成熟了。', 'r_sweep');
  const sw = w.cut.sweet; if (sw && sw.sum / sw.n / g.yieldOf.call({ S }, 'sweet') < 11) add(55, '番薯採得太早', '番薯成熟後還會長大。等 measure() 變成 5 再採,一顆的收成是剛成熟時的 15 倍。', 'sweet');
  const pi = w.cut.pine; if (pi && best && best.o.style === 'batch' && pi.sum / pi.n / g.yieldOf.call({ S }, 'pine') < 9) add(54, '鳳梨的鄰居加成沒有拿滿', '整片一起種、等全部成熟,再像棋盤一樣跳著採。', 'r_pine');
  const te = w.cut.tea; if (te && best && best.o.style === 'batch' && te.sum / te.n / g.yieldOf.call({ S }, 'tea') < 20) add(54, '茶葉的連擊常常中斷', '等全部成熟後,從香氣 9 的開始採,再採 8、7……,連擊就不會歸零。', 'r_tea');
  if (U.water && best && best.o.water && !w.n.water) add(50, '灌溉系統已經解鎖,但程式沒有澆水', '水量低於 0.5 時用 water(),作物最快能快 2.5 倍。', 'water');
  if (best && !best.o.water && (w.n.water || 0) > acts * .15) add(48, '澆水花掉太多時間', '現在的農田用不著常常澆水。只在 get_water() 很低時才澆。', 'get_water');
  const eat = Object.keys(need).filter(k => sn.items[k] <= w.from[k] && w.late[k]); if (eat.length) add(85, `${eat.map(ZH).join('和')}用掉的比收成的多`, `它們是種子的材料。播種前用 get_item() 查庫存,不夠時先改種${ZH(eat[0])}。`, 'get_item');
  return T.sort((a, b) => b.w - a.w).slice(0, 3);
}
// 給其他無人機的同一支程式,起飛前先往右錯開,才不會擠在同一排
const mates = (src, n) => Array.from({ length: n }, (_, i) => `for i in range(get_size()${i ? ' * ' + (i + 1) : ''} // ${n + 1}):\n    move(Right)\n${src}`);
/* 把建議的種法說成白話 */
function explain(o) {
  const L = [];
  if (o.main === 'grass' && !o.keep.length) L.push('走遍整片農田,牧草成熟了就採收。');
  else {
    if (o.keep.length) L.push(`每次播種前先看倉庫:${o.keep.map(([k, n]) => `${ZH(k)}不到 ${n} 份就種${ZH(k)}`).join(',')}。`); L.push(`${o.keep.length ? '都夠了,就' : '整片'}種${ZH(o.main)}。`);
    if (o.style === 'batch') L.push(o.main === 'tea' ? '整片種好後等全部成熟,再由香氣 9 採到 1,連擊不會中斷。' : '整片種好後等全部成熟,再像棋盤一樣跳著採,加成最高。');
    else if (o.main === 'sweet' || o.keep.some(k => k[0] === 'sweet')) L.push(o.big === false ? '番薯一成熟就採收。現在人手夠快,不等它長大反而比較划算。' : '番薯要等 measure() 變成 5 才採收。');
  }
  L.push(o.water ? '水量低於 0.5 時順便澆水。' : o.up.water ? '現在不用澆水,把時間留給播種和採收比較快。' : ''); return L.filter(Boolean);
}
/* ---------- 主流程 ----------
   generator:每次 yield 回報進度 0~1,最後 return 報告。
   pi 是玩家正在看的程式;goal 可以指定升級 id,不指定就自己挑。 */
function* plan(g, pi, goalId) {
  const S = clone(g), v = new Game(S, {}), buy = [], me = g.S.progs[pi];
  let goal = goalId && UP[goalId] && v.visible(UP[goalId]) && S.up[goalId] < UP[goalId].max ? UP[goalId] : null;
  if (!goal) for (;;) { goal = pickGoal(v); if (!goal || !v.canBuy(goal) || buy.length >= 8) break; buy.push(goal.id); v.buy(goal.id); }
  S.mission = 99;
  const rep = { buy, goal: goal ? goal.id : null, cost: null, need: {}, best: null, cur: null, tips: [], idle: 0 };
  rep.idle = g.count - 1 - g.drones.filter(d => d.run && d.run.pi !== pi && !mate(g.S.progs[d.run.pi])).length; // 除了這支程式本身,還能用幾台
  if (goal && v.canBuy(goal)) { rep.cost = v.costOf(goal); rep.ready = true; return rep; }
  const cost = goal ? v.costOf(goal) : { grass: 1e6, rice: 1e6, sweet: 1e6, pine: 1e6, tea: 1e6 }; rep.cost = cost; rep.need = missing(S, cost);
  const list = candidates(S, cost), total = list.length + 1; let best = null;
  for (let i = 0; i < list.length; i++) {
    const c = list[i], cap = best ? best.t * 1.02 : DAY, it = race(boot(g, S, pi, c.src, 'py'), cost, cap); let r;
    while (!(r = it.next()).done) yield (i + Math.min(.95, r.value / (r.value + 900))) / total;
    c.t = r.value.t; c.why = r.value.why; if (c.t < Infinity && (!best || c.t < best.t)) best = c;
  }
  rep.best = best && { src: best.src, t: best.t, o: best.o, id: best.id };
  if (best && rep.idle > 0 && best.t > 20) { // 閒著的無人機一起做會不會更快
    const bk = !!me && me.lang === 'bk'; let t = best.t * .88;
    for (const c of list) { // 一台時最快的種法,整隊一起做不一定最快,所以每一種都試
      const src = crew(c.o, bk, rep.idle); if (!src) continue; const it = race(boot(g, S, pi, src, 'py'), cost, t); let r; while (!(r = it.next()).done) yield (list.length + .1) / total;
      if (r.value.t < t) { t = r.value.t; rep.team = { t, src, o: c.o, id: c.id, n: rep.idle + 1 }; }
    }
    if (bk && best.o.style === 'batch') { // 積木做不到的種法:每台一個分頁
      const src = mates(best.src, rep.idle), it = race(boot(g, S, pi, best.src, 'py', src), cost, t); let r; while (!(r = it.next()).done) yield (list.length + .1) / total;
      if (r.value.t < t) rep.team = { t: r.value.t, src: best.src, tabs: src, o: best.o, id: best.id, n: rep.idle + 1 };
    }
  }
  if (me && me.src.trim()) {
    const b = boot(g, S, pi, me.src, me.lang); let r = { t: Infinity, why: 'err' }, seen = null;
    if (!b.w.err) { const it = race(b, cost, best ? Math.max(best.t * 12, 3600) : DAY, 120); let q; while (!(q = it.next()).done) { const d = b.s.runOf(pi); if (d) seen = d.run.seen; yield (list.length + Math.min(.95, q.value / (q.value + 900))) / total; } r = q.value; }
    if (seen) { b.w.seenN = seen.size; b.w.seenAll = seen.size >= b.s.size * b.s.size * .9; }
    rep.cur = { t: r.t, why: r.why || null, err: b.w.err || null, running: !!g.runOf(pi) };
    rep.tips = diagnose(g, S, b, best, rep.need, cost);
    if (rep.team && !b.w.err && !b.w.n.spawn && !b.w.ended) { rep.tips.unshift({ w: 99, t: `還有 ${rep.idle} 台無人機閒著`, h: '用 spawn() 派它們出去,好幾台同時工作會快很多。', ref: 'r_team' }); rep.tips.length = Math.min(3, rep.tips.length); }
  }
  return rep;
}
/* 平常在背景用的快速判斷:不模擬,只看幾個明顯的徵兆。rate 是最近一段時間每種作物的淨收成 */
function glance(g, rate, span) {
  const S = g.S, u = pickGoal(g); if (!u) return null;
  if (g.canBuy(u)) return { k: 'buy' + u.id + S.up[u.id], t: `可以買「${u.name}」了` };
  if (!g.drones.some(d => d.run)) return null;
  if (span < 60) return null; const need = missing(S, g.costOf(u)), bad = Object.keys(need).filter(k => !(rate[k] > 0));
  return bad.length ? { k: 'lack' + u.id + bad.join(), t: `「${u.name}」還缺${bad.map(ZH).join('、')}` } : null;
}

const api = { plan, explain, mates, crew, mate, build, candidates, targets, pickGoal, missing, glance };
if (node) module.exports = api; else root.Advisor = api;
})(typeof self !== 'undefined' ? self : this);
