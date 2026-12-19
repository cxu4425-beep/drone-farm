/* 農場世界:作物、無人機指令、升級、任務。不碰任何畫面,可以在 Node 裡單獨測試。 */
(function (root) {
'use strict';
const Lang = typeof module !== 'undefined' && module.exports ? require('./lang.js') : root.Lang;
const Langs = typeof module !== 'undefined' && module.exports ? require('./langs.js') : root.Langs;
const { RT, Interp, typeName, STEP } = Lang, { Fn, Native } = Lang.inner, { compile, loc, locErr, valid } = Langs;

const ITEMS = ['grass', 'rice', 'sweet', 'pine', 'tea'];
const CROPS = {
  grass: { id: 'grass', kind: 'crop', name: 'Grass', zh: '牧草', time: 4, cost: {} },
  rice: { id: 'rice', kind: 'crop', name: 'Rice', zh: '稻米', time: 8, cost: { grass: 1 } },
  sweet: { id: 'sweet', kind: 'crop', name: 'SweetPotato', zh: '番薯', time: 10, cost: { grass: 2, rice: 1 } },
  pine: { id: 'pine', kind: 'crop', name: 'Pineapple', zh: '鳳梨', time: 18, cost: { rice: 3, sweet: 2 } },
  tea: { id: 'tea', kind: 'crop', name: 'Tea', zh: '茶葉', time: 15, cost: { sweet: 3, pine: 3 } }
};
const SWEET_YIELD = [0, 1, 3, 6, 10, 15], SWEET_STEP = 4; // 番薯成熟後每 4 秒長大一級
const DIRS = {
  Up: { kind: 'dir', name: 'Up', dx: 0, dy: 1 }, Down: { kind: 'dir', name: 'Down', dx: 0, dy: -1 },
  Left: { kind: 'dir', name: 'Left', dx: -1, dy: 0 }, Right: { kind: 'dir', name: 'Right', dx: 1, dy: 0 }
};

/* ---- 升級 ---- */
const SIZES = [3, 4, 5, 6, 7, 8, 9, 10];
const cost = (...parts) => lv => { const c = {}; for (const [it, base, rate, from = 0] of parts) if (lv >= from) c[it] = Math.round(base * Math.pow(rate, lv - from) / (base >= 100 ? 10 : 5)) * (base >= 100 ? 10 : 5); return c; };
const UPS = [
  { id: 'speed', group: '無人機', name: '高轉速馬達', desc: '所有動作變快', max: 10, cost: cost(['grass', 20, 2.6], ['rice', 40, 2.6, 2], ['sweet', 150, 2.6, 4], ['pine', 600, 2.6, 6], ['tea', 2500, 2.6, 8]), show: l => speedAt(l).toFixed(1) + ' 動作/秒' },
  { id: 'fleet', group: '無人機', name: '無人機機隊', desc: '更多無人機一起工作。一支程式也能派出好幾台', max: 3, req: 'sweet', unlock: ['spawn', 'wait_all', 'get_idle'], cost: cost(['rice', 400, 5], ['sweet', 300, 5], ['pine', 400, 5, 1], ['tea', 500, 4, 2]), show: l => (l + 1) + ' 台' },
  { id: 'solar', group: '無人機', name: '太陽能充電站', desc: '離開遊戲後,無人機能繼續工作多久', max: 3, req: 'rice', cost: cost(['grass', 300, 5], ['rice', 300, 5], ['sweet', 600, 4, 1], ['pine', 1500, 4, 2]), show: l => AWAY_HOURS[l] + ' 小時' },
  { id: 'field', group: '農田', name: '擴建農田', desc: '農田變大,能種更多作物', max: SIZES.length - 1, cost: cost(['grass', 60, 2.8], ['rice', 60, 2.8, 1], ['sweet', 250, 2.8, 3], ['pine', 600, 2.8, 4], ['tea', 3000, 2.8, 6]), show: l => SIZES[l] + ' × ' + SIZES[l] },
  { id: 'soil', group: '農田', name: '有機堆肥', desc: '所有作物長得更快', max: 6, req: 'rice', cost: cost(['grass', 120, 3], ['rice', 100, 3], ['sweet', 250, 3, 2], ['pine', 1500, 3, 4]), show: l => '生長 ×' + (1 + l * .3).toFixed(1) },
  { id: 'water', group: '農田', name: '灌溉系統', desc: '水越多,作物長得越快,最多 2.5 倍', max: 1, req: 'rice', unlock: ['water', 'get_water'], cost: () => ({ grass: 60, rice: 60 }) },
  { id: 'rice', group: '種子', name: '稻米', desc: '要先翻土才能種', max: 1, unlock: ['Rice', 'till', 'plant'], crop: 'rice', cost: () => ({ grass: 50 }) },
  { id: 'sweet', group: '種子', name: '番薯', desc: '成熟後繼續長大,越大收越多', max: 1, req: 'rice', unlock: ['SweetPotato', 'measure'], crop: 'sweet', cost: () => ({ grass: 300, rice: 300 }) },
  { id: 'pine', group: '種子', name: '鳳梨', desc: '旁邊有成熟的鳳梨,收成會加倍', max: 1, req: 'sweet', unlock: ['Pineapple'], crop: 'pine', cost: () => ({ rice: 2000, sweet: 1500 }) },
  { id: 'tea', group: '種子', name: '茶葉', desc: '依照香氣由高到低採收,有連擊加成', max: 1, req: 'pine', unlock: ['Tea'], crop: 'tea', cost: () => ({ sweet: 8000, pine: 6000 }) },
  ...ITEMS.map((id, i) => ({ id: 'y_' + id, group: '品種改良', name: CROPS[id].zh + '改良', desc: CROPS[id].zh + '的收成量加倍', max: 6, req: i ? id : null, crop: id, cost: cost([id, [40, 100, 300, 800, 2000][i], 3.6], ['grass', 30, 3]), show: l => '×' + Math.pow(2, l) })),
  { id: 'fest', group: '目標', name: '舉辦豐年祭', desc: '把五種作物都準備齊全,邀請全村一起慶祝', max: 1, req: 'tea', cost: () => ({ grass: 100000, rice: 100000, sweet: 100000, pine: 100000, tea: 100000 }) }
];
// 牧草改良只花牧草
UPS.find(u => u.id === 'y_grass').cost = cost(['grass', 60, 3.6]);
const UP = {}; UPS.forEach(u => UP[u.id] = u);
const AWAY_HOURS = [1, 2, 4, 8];
const speedAt = l => 2 * Math.pow(1.38, l);

/* ---- 任務 ---- */
const MISSIONS = [
  { id: 'harvest', title: '收成第一把牧草', desc: '按下「執行」,讓無人機採收腳下的牧草。', code: 'harvest()', ref: 'harvest', reward: { grass: 4 }, p: S => [S.total.grass, 1] },
  { id: 'move', title: '讓無人機移動 3 格', desc: '用 move 指定方向。把程式改成先移動再採收。', code: 'move(Right)\nharvest()\nmove(Right)\nharvest()\nmove(Right)\nharvest()', ref: 'move', reward: { grass: 5 }, p: S => [S.stat.moves, 3] },
  { id: 'loop', title: '自動採收 20 份牧草', desc: '用 while True: 讓程式一直重複,就不用自己一直按。', code: 'while True:\n    harvest()\n    move(Right)', ref: 'while', reward: { grass: 10 }, p: S => [S.total.grass, 20] },
  { id: 'if', title: '連續 15 次沒有浪費', desc: '還沒成熟就採收會白白浪費。先用 can_harvest() 檢查。', code: 'while True:\n    if can_harvest():\n        harvest()\n    move(Right)', ref: 'if', reward: { grass: 10 }, p: S => [S.stat.bestStreak, 15] },
  { id: 'speed', title: '購買高轉速馬達', desc: '到「升級」頁面,讓無人機動得更快。', ref: null, reward: { grass: 10 }, p: S => [S.up.speed, 1] },
  { id: 'sweep', title: '一次飛過整片農田', desc: '執行一次程式就飛過每一格。用兩層 for,走完一行再換下一行。', code: 'while True:\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        move(Up)\n    move(Right)', ref: 'for', reward: { grass: 15 }, p: S => [S.stat.sweep ? 1 : 0, 1] },
  { id: 'rice', title: '解鎖稻米', desc: '到「升級」頁面的種子區,用牧草換稻米種子。', ref: 'rice', reward: { grass: 30 }, p: S => [S.up.rice, 1] },
  { id: 'rice30', title: '收成 30 份稻米', desc: '先 till() 翻土,再 plant(Rice) 播種。每株種子要 1 份牧草,記得留幾格種草。', code: 'while True:\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        if get_x() > 0 and get_crop() != Rice:\n            till()\n            plant(Rice)\n        move(Up)\n    move(Right)', ref: 'plant', reward: { grass: 40, rice: 10 }, p: S => [S.total.rice, 30] },
  { id: 'field', title: '擴建農田', desc: '更大的田,更多的收成。', ref: 'get_size', reward: { grass: 50 }, p: S => [S.up.field, 1] },
  { id: 'def', title: '寫出自己的指令', desc: '用 def 把常用的動作包成一個新指令,然後執行它。', code: 'def collect():\n    if can_harvest():\n        harvest()\n\nwhile True:\n    collect()\n    move(Up)', ref: 'def', reward: { grass: 60, rice: 30 }, p: S => [S.stat.def ? 1 : 0, 1] },
  { id: 'water', title: '澆水 20 次', desc: '解鎖灌溉系統,用 water() 讓作物長快一點。', code: 'if get_water() < 0.5:\n    water()', ref: 'water', reward: { rice: 60 }, p: S => [S.stat.waters, 20] },
  { id: 'sweet', title: '收成 5 顆最大的番薯', desc: '番薯成熟後會繼續長大。等 measure() 變成 5 再採收。', code: 'if measure() == 5:\n    harvest()', ref: 'sweet', reward: { rice: 100, sweet: 50 }, p: S => [S.stat.bigSweet, 5] },
  { id: 'pine', title: '採到被四顆鳳梨包圍的鳳梨', desc: '整片種滿鳳梨,全部成熟後再開始採,加成最高。', ref: 'pine', reward: { sweet: 200, pine: 100 }, p: S => [S.stat.fullPine ? 1 : 0, 1] },
  { id: 'fleet', title: '兩台無人機同時工作', desc: '升級機隊後,用 spawn() 派另一台無人機做事。也可以在不同的程式分頁各按一次執行。', code: 'def work():\n    while True:\n        if can_harvest():\n            harvest()\n        move(Up)\n\nspawn(work)\nmove(Right)\nwork()', ref: 'spawn', reward: { rice: 500, sweet: 400 }, p: S => [S.stat.two ? 1 : 0, 1] },
  { id: 'tea', title: '茶葉連擊 8 次', desc: '用清單記下每株茶的香氣,排序後由高到低採收。', ref: 'tea', reward: { pine: 500, tea: 300 }, p: S => [S.stat.bestTea, 8] },
  { id: 'fest', title: '舉辦豐年祭', desc: '準備好五種作物,到「升級」頁面邀請全村來慶祝。', ref: null, reward: {}, p: S => [S.up.fest, 1] }
];

/* ---- 世界 ---- */
const newCell = () => ({ soil: 0, crop: 'grass', g: Math.random() * .8, k: .85 + Math.random() * .3, w: 0, age: 0, q: 1 });
function newState() {
  const S = { v: 1, items: {}, total: {}, up: {}, grid: [], mission: 0, stat: { moves: 0, waters: 0, streak: 0, bestStreak: 0, bigSweet: 0, bestTea: 0, time: 0, harvests: 0 }, progs: [{ name: '程式 1', src: 'harvest()\n', lang: 'py' }], cur: 0, lang: null, runs: [], seen: 0, sound: true, won: false };
  ITEMS.forEach(i => { S.items[i] = 0; S.total[i] = 0; }); UPS.forEach(u => S.up[u.id] = 0);
  for (let y = 0; y < 3; y++) { S.grid.push([]); for (let x = 0; x < 3; x++) S.grid[y].push(newCell()); }
  S.grid[0][0].g = 1; return S;
}
function migrate(o) { // 讀檔時補上缺少的欄位
  const n = newState(); if (!o || !Array.isArray(o.grid) || !o.items) return n;
  for (const k of ['items', 'total', 'up', 'stat']) o[k] = Object.assign({}, n[k], o[k]);
  o = Object.assign(n, o); if (!o.progs.length) o.progs = [{ name: '程式 1', src: '' }]; for (const p of o.progs) p.lang = valid(p.lang); if (o.lang) o.lang = valid(o.lang);
  for (const r of o.grid) for (const c of r) delete c.f; // 補算到一半被關掉時留下的倍率
  o.runs = Array.isArray(o.runs) ? o.runs.filter((x, i, a) => o.progs[x] && a.indexOf(x) === i) : []; if (!Number.isFinite(o.seen)) o.seen = 0;
  o.cur = Math.min(o.cur, o.progs.length - 1); return o;
}

class Game {
  constructor(S, ev) { this.S = S; this.ev = ev || {}; this.drones = []; this.mul = 1; this.combo = { n: 0, last: 99 }; for (let i = 0; i < 4; i++) this.drones.push(this.newDrone(i)); this.resize(); }
  newDrone(i) { return { i, x: 0, y: 0, fx: 0, fy: 0, t: 1, dur: 1, act: null, run: null }; }
  emit(n, ...a) { if (this.ev[n]) this.ev[n](...a); }
  get size() { return this.S.grid.length; }
  get count() { return this.S.up.fleet + 1; }
  cell(x, y) { return this.S.grid[y][x]; }
  speed() { return speedAt(this.S.up.speed); }
  yieldOf(id) { return Math.pow(2, this.S.up['y_' + id]); }
  resize() { const n = SIZES[this.S.up.field], g = this.S.grid; while (g.length < n) g.push([]); for (const r of g) while (r.length < n) r.push(newCell()); }
  ready(c) { return !!c.crop && c.g >= 1; }
  sweetSize(c) { return Math.min(5, 1 + Math.floor(c.age / SWEET_STEP)); }
  pineNear(x, y) { const n = this.size; let k = 0; for (const d of Object.values(DIRS)) { const a = x + d.dx, b = y + d.dy; if (a >= 0 && b >= 0 && a < n && b < n) { const c = this.cell(a, b); if (c.crop === 'pine' && c.g >= 1) k++; } } return k; }

  lib() {
    const S = this.S, lockOf = {}; UPS.forEach(u => (u.unlock || []).forEach(n => { if (!S.up[u.id]) lockOf[n] = u.name; }));
    const funcs = { __proto__: null }, consts = { __proto__: null };
    for (const k in FUNCS) funcs[k] = Object.assign({ locked: lockOf[k] }, FUNCS[k]);
    for (const k in DIRS) consts[k] = { value: DIRS[k] };
    for (const k in CROPS) consts[CROPS[k].name] = { value: CROPS[k], locked: lockOf[CROPS[k].name] };
    return { funcs, consts };
  }
  compile(src, lang = 'py') { return compile(src, lang, this.lib()); }

  /* 執行某支程式。回傳 {error} 或 {drone} */
  start(pi, stepping) {
    this.stop(pi);
    const src = this.S.progs[pi].src, lang = valid(this.S.progs[pi].lang), lib = this.lib(), r = compile(src, lang, lib);
    if (r.error) return { error: r.error };
    const d = this.drones.slice(0, this.count).find(d => !d.run);
    if (!d) return { busy: true };
    if (r.prog.hasDef) this.S.stat.def = true;
    const run = this.board(d, pi, lang, null); run.it = new Interp(r.prog, this.host(d, run), lib); run.gen = run.it.run(); if (stepping) this.pause(pi);
    return { drone: d };
  }
  /* 讓無人機 d 開始一個工作。up 是派它出去的那個工作,程式本身的是 null。
     kids:派出去還沒做完的有幾個;over:自己做完了,在等派出去的;同一支程式的警告和飛過的格子合在一起算 */
  board(d, pi, lang, up) {
    const run = { pi, lang, up, kids: 0, over: false, busy: 0, ops: 0, warned: up ? up.warned : new Set(), seen: up ? up.seen : new Set(), spun: false, stepping: false, paused: false, skip: false, steps: 0 };
    run.root = up ? up.root : run; run.seen.add(d.x + ',' + d.y); d.run = run; if (up) up.kids++;
    if (this.drones.filter(d => d.run).length > 1) this.S.stat.two = true; return run;
  }
  host(d, run) { return { call: (n, a, l, alone) => this.call(d, n, a, l, alone), print: (t, l) => { this.emit('log', 'print', t, l, run.pi); run.ops = 0; return .02; } }; }
  idle1() { return this.drones.slice(0, this.count).filter(d => !d.run); }
  runOf(pi) { return this.drones.find(d => d.run && d.run.pi === pi && !d.run.up); } // 程式本身;派出去的用 crew
  crew(pi) { return this.drones.filter(d => d.run && d.run.pi === pi && d.run.up); }
  /* 逐步執行:pause 會停在下一行;step 跑一行;resume 恢復全速 */
  pause(pi) { const d = this.runOf(pi); if (d) { d.run.stepping = true; d.run.it.notes = []; } }
  step(pi) { const d = this.runOf(pi), r = d && d.run; if (!r || !r.stepping) return; if (r.paused) { r.paused = false; r.it.notes = []; } else if (r.steps) r.skip = true; } // 動作還沒做完就按:記住一次
  resume(pi) { const d = this.runOf(pi), r = d && d.run; if (r) { r.stepping = r.paused = r.skip = false; r.it.notes = null; } }
  stop(pi) { if (this.runOf(pi)) this.halt(pi, null); }
  halt(pi, err) { for (const d of this.drones) if (d.run && d.run.pi === pi) { d.run = null; d.act = null; } this.emit('end', pi, err); } // 派出去的也一起停
  stopAll() { this.drones.forEach(d => d.run && this.stop(d.run.pi)); }

  warn(d, key, title, hint, ref) {
    const r = d.run, k = key + r.it.line; if (r.warned.has(k)) return; r.warned.add(k);
    this.emit('log', 'warn', loc(title, r.lang), r.it.line, r.pi, loc(hint, r.lang), ref);
  }
  call(d, name, args, line, alone) {
    const S = this.S, c = this.cell(d.x, d.y), T = 1 / this.speed(), f = FUNCS[name], a = args[0];
    if (args.length < f.min) throw new RT(`${name} 的括號裡少了東西`, f.need || '', `例如 ${f.ex}`, name);
    if (args.length > f.max) throw new RT(`${name} 的括號裡放太多東西`, '', `例如 ${f.ex}`, name);
    if (f.arg === 'fn') { if (!(a instanceof Fn || a instanceof Native && !a.py)) throw new RT(`${name} 需要一個函式`, `收到的是「${typeName(a)}」。`, `只寫函式的名稱,後面不要加括號,例如 ${f.ex}`, name); }
    else if (f.arg && (!a || a.kind !== f.arg)) throw new RT(`${name} 需要一個${f.arg === 'dir' ? '方向' : '作物'}`, `收到的是「${typeName(a)}」。`, f.arg === 'dir' ? '方向有四種:Up、Down、Left、Right。' : `例如 ${f.ex}`, name);
    const act = (k, dur, v) => { d.run.ops = 0; d.act = k; d.t = 0; d.dur = dur; if (k !== 'move') { d.fx = d.x; d.fy = d.y; } return { v, dur }; };
    switch (name) {
      case 'move': {
        const n = this.size, nx = (d.x + a.dx + n) % n, ny = (d.y + a.dy + n) % n;
        d.fx = nx - a.dx; d.fy = ny - a.dy; d.x = nx; d.y = ny; S.stat.moves++;
        d.run.seen.add(nx + ',' + ny); if (d.run.seen.size >= n * n) S.stat.sweep = true;
        return act('move', T, true);
      }
      case 'harvest': {
        if (!c.crop) { this.warn(d, 'h0', '這一格沒有作物可以採收', '先用 can_harvest() 檢查,或用 plant() 種點東西。', 'can_harvest'); return act('harvest', T, false); }
        const id = c.crop; let got = 0;
        if (c.g < 1) { this.warn(d, 'h1', `${CROPS[id].zh}還沒成熟就被割掉了,沒有收成`, '先用 if can_harvest(): 檢查再採收。', 'can_harvest'); S.stat.streak = 0; }
        else {
          got = id === 'rice' ? 3 : 1;
          if (id === 'sweet') { const z = this.sweetSize(c); got = SWEET_YIELD[z]; if (z === 5) S.stat.bigSweet++; }
          if (id === 'pine') { const k = this.pineNear(d.x, d.y); got = 4 * (1 + k); if (k === 4) S.stat.fullPine = true; }
          if (id === 'tea') { this.combo.n = c.q <= this.combo.last ? Math.min(12, this.combo.n + 1) : 0; this.combo.last = c.q; got = 3 * (1 + this.combo.n); S.stat.bestTea = Math.max(S.stat.bestTea, this.combo.n); }
          got *= this.yieldOf(id) * (c.f || 1); S.items[id] += got; S.total[id] += got; S.stat.harvests++; S.stat.streak++; S.stat.bestStreak = Math.max(S.stat.bestStreak, S.stat.streak);
        }
        this.emit('harvest', d, id, got, id === 'tea' ? this.combo.n : 0);
        if (c.soil) c.crop = null; else this.sow(c, 'grass');
        return act('harvest', T, got > 0);
      }
      case 'till':
        if (c.soil) return act('till', T, false);
        c.soil = 1; c.crop = null; this.emit('till', d); return act('till', T, true);
      case 'plant': {
        if (a.id === 'grass') { if (c.crop) { if (c.crop !== 'grass') this.warn(d, 'p1', '這一格已經有作物了', '採收之後才能種新的。', 'plant'); return act('plant', T, false); } c.soil = 0; this.sow(c, 'grass'); return act('plant', T, true); }
        if (!c.soil) { this.warn(d, 'p0', `草地上不能種${a.zh}`, '播種之前先用 till() 把草地翻成耕地。', 'till'); return act('plant', T, false); }
        if (c.crop) { this.warn(d, 'p1', '這一格已經有作物了', '採收之後才能種新的。可以用 if get_crop() == None: 檢查。', 'get_crop'); return act('plant', T, false); }
        const lack = Object.keys(a.cost).filter(k => S.items[k] < a.cost[k] * this.mul);
        if (lack.length) { this.warn(d, 'p2' + a.id, `種子材料不夠:種${a.zh}需要 ${Object.keys(a.cost).map(k => a.cost[k] + ' 份' + CROPS[k].zh).join('、')}`, `先多收一些${lack.map(k => CROPS[k].zh).join('和')}。plant(Grass) 可以免費把耕地變回草地。`, 'plant'); return act('plant', T, false); }
        for (const k in a.cost) S.items[k] -= a.cost[k] * this.mul;
        this.sow(c, a.id); this.emit('plant', d); return act('plant', T, true);
      }
      case 'water': c.w = Math.min(1, c.w + .5); S.stat.waters++; this.emit('water', d); return act('water', T, true);
      case 'can_harvest': return { v: this.ready(c) };
      case 'get_crop': return { v: c.crop ? CROPS[c.crop] : null };
      case 'is_tilled': return { v: !!c.soil };
      case 'get_water': return { v: Math.round(c.w * 100) / 100 };
      case 'measure': return { v: !this.ready(c) ? null : c.crop === 'sweet' ? this.sweetSize(c) : c.crop === 'tea' ? c.q : c.crop === 'pine' ? this.pineNear(d.x, d.y) : null };
      case 'get_x': return { v: d.x };
      case 'get_y': return { v: d.y };
      case 'get_size': return { v: this.size };
      case 'get_item': return { v: S.items[a.id] };
      case 'get_time': return { v: Math.round(S.stat.time * 10) / 10 };
      case 'spawn': {
        const h = this.idle1()[0]; if (!h) { if (alone) this.warn(d, 's0', '沒有閒著的無人機,這個工作沒有派出去', '先用 get_idle() 查還有幾台閒著,或等其他台做完。', 'spawn'); return { v: false }; }
        const run = this.board(h, d.run.pi, d.run.lang, d.run); run.it = d.run.it.fork(this.host(h, run), line); run.gen = run.it.task(a, args.slice(1), line); return { v: true };
      }
      case 'wait_all': { const me = d.run; return { until: () => !me.kids }; }
      case 'get_idle': return { v: this.idle1().length };
      case 'wait': { if (typeof a !== 'number' || a < 0) throw new RT('wait 需要秒數', '括號裡要放 0 以上的數字。', '例如 wait(1)', 'wait'); return act('wait', Math.max(.02, Math.min(a, 3600)), null); }
    }
  }
  sow(c, id) { c.crop = id; c.g = 0; c.age = 0; c.k = .85 + Math.random() * .3; c.q = 1 + Math.floor(Math.random() * 9); if (this.mul > 1) c.f = this.mul; else delete c.f; }

  grow(dt) {
    const m = 1 + this.S.up.soil * .3;
    for (const r of this.S.grid) for (const c of r) {
      if (c.crop) { const rate = dt * m * (1 + 1.5 * c.w); if (c.g < 1) { c.g = Math.min(1, c.g + rate / (CROPS[c.crop].time * c.k)); } else if (c.crop === 'sweet') c.age += rate; }
      if (c.w > 0) c.w = Math.max(0, c.w - dt * .02);
    }
  }
  tick(dt) {
    this.S.stat.time += dt; this.grow(dt);
    const op = 1 / (3000 * (1 + this.S.up.speed * .5));
    for (const d of this.drones) {
      d.t = Math.min(1, d.t + dt / d.dur);
      const r = d.run; if (!r || r.paused || r.root.paused) continue; // 逐步執行停住時,派出去的也跟著停
      r.busy -= dt; let guard = 4000;
      while (r.busy <= 0 && guard-- > 0 && d.run === r) {
        if (!r.over) { let n; try { n = r.gen.next(); } catch (e) { this.halt(r.pi, locErr(e.isLang ? e : r.it.wrap(e), r.lang)); break; }
          if (n.done) r.over = true; else { if (this.pace(r, n.value, op)) break; continue; } }
        if (r.kids) { r.busy = .05; break; } // 自己做完了,等派出去的
        d.run = null; d.act = null; if (r.up) r.up.kids--; else this.emit('end', r.pi, null, true, r); break;
      }
      if (r.busy < 0) r.busy = 0;
    }
    this.missions();
  }
  pace(r, v, op) { // 算這一步花多少時間。回傳 true 表示停在這一行(逐步執行)
    if (v === STEP && r.stepping) { r.steps++; if (r.skip) { r.skip = false; r.it.notes = []; } else { r.paused = true; r.busy = 0; return true; } }
    if (v > 0) r.busy += v;
    else { r.busy += op; if (++r.ops > 40000 && !r.spun) { r.spun = true; this.emit('log', 'warn', '程式一直在空轉,無人機沒有任何動作', r.it.line, r.pi, '迴圈裡面至少要有一個 move()、harvest() 或 wait(1)。', 'while'); } }
    return false;
  }
  /* ---- 離開期間的補算 ----
     working:有沒有程式會自己跑下去(逐步執行中的不算)
     away:generator,每 yield 一次回報還剩幾秒,最後 return 是否用了壓縮。
     先照實模擬。如果估計會超過 budget 毫秒,就壓縮時間:只模擬 1/mul 的長度,期間每次播種的花費和收成都乘上 mul。
     這樣程式仍然看得到倉庫數量的變化,材料用光時也會自然停下來。頭尾各留一段不壓縮,讓田裡的作物銜接得上。 */
  working() { return this.drones.some(d => d.run && !d.run.root.stepping); }
  awayLimit() { return AWAY_HOURS[this.S.up.solar] * 3600; }
  idle(sec) { for (let t = 0; t < Math.min(sec, 900); t += 5) this.grow(Math.min(5, sec - t)); this.S.stat.time += sec; } // 沒有程式在跑,作物自己長大
  *away(sec, budget, now = () => performance.now()) {
    const S = this.S, DT = .1, EDGE = 120, CORE = 600, /* 壓縮時至少也要模擬 CORE 秒,結果才準 */ t0 = S.stat.time, n0 = ['moves', 'waters', 'harvests'].map(k => S.stat[k]); let left = sec, done = 0, used = 0, most = 1;
    try {
      while (left > 1e-6 && this.working()) {
        const tail = left > EDGE * 2 ? EDGE : 0;
        if (done < EDGE || !tail) this.mul = 1;
        else { const need = left * used / done, have = Math.max(budget - used, 1); if (need > have) this.mul = Math.max(this.mul, Math.min(Math.ceil(need / have), Math.ceil(left / CORE))); }
        const m = this.mul; most = Math.max(most, m); const c = now();
        for (let i = 0; i < 20 && left > tail + 1e-6; i++) { const d = Math.min(DT, (left - tail) / m); this.tick(d); left -= d * m; done += d; }
        used += now() - c; yield left;
      }
    } finally { this.mul = 1; for (const r of S.grid) for (const c of r) delete c.f; }
    if (done) ['moves', 'waters', 'harvests'].forEach((k, i) => S.stat[k] = n0[i] + Math.round((S.stat[k] - n0[i]) * (sec - left) / done));
    if (left > 1e-6) this.idle(left);
    S.stat.time = t0 + sec; this.missions();
    return most > 1;
  }
  missions() {
    const S = this.S, m = MISSIONS[S.mission]; if (!m) return;
    const [a, b] = m.p(S); if (a < b) return;
    S.mission++; for (const k in m.reward) S.items[k] += m.reward[k];
    this.emit('mission', m);
  }

  /* 升級 */
  visible(u) { return !u.req || this.S.up[u.req] > 0; }
  costOf(u) { return u.cost(this.S.up[u.id]); }
  canBuy(u) { const c = this.costOf(u); return this.visible(u) && this.S.up[u.id] < u.max && Object.keys(c).every(k => this.S.items[k] >= c[k]); }
  buy(id) {
    const u = UP[id]; if (!this.canBuy(u)) return false;
    const c = this.costOf(u); for (const k in c) this.S.items[k] -= c[k];
    this.S.up[id]++; if (id === 'field') this.resize(); if (id === 'fest') this.S.won = true;
    this.missions(); this.emit('buy', u); return true;
  }
}

const FUNCS = {
  move: { min: 1, max: 1, arg: 'dir', ex: 'move(Up)', need: 'move 要知道往哪個方向飛:Up、Down、Left 或 Right。' },
  harvest: { min: 0, max: 0, ex: 'harvest()' }, can_harvest: { min: 0, max: 0, ex: 'can_harvest()' },
  till: { min: 0, max: 0, ex: 'till()' }, plant: { min: 1, max: 1, arg: 'crop', ex: 'plant(Rice)', need: 'plant 要知道種什麼作物。' },
  water: { min: 0, max: 0, ex: 'water()' }, get_water: { min: 0, max: 0, ex: 'get_water()' },
  measure: { min: 0, max: 0, ex: 'measure()' }, get_crop: { min: 0, max: 0, ex: 'get_crop()' }, is_tilled: { min: 0, max: 0, ex: 'is_tilled()' },
  get_x: { min: 0, max: 0, ex: 'get_x()' }, get_y: { min: 0, max: 0, ex: 'get_y()' }, get_size: { min: 0, max: 0, ex: 'get_size()' },
  get_item: { min: 1, max: 1, arg: 'crop', ex: 'get_item(Grass)', need: 'get_item 要知道你想查哪一種作物。' },
  get_time: { min: 0, max: 0, ex: 'get_time()' }, wait: { min: 1, max: 1, ex: 'wait(1)', need: 'wait 要知道等幾秒。' },
  spawn: { min: 1, max: 99, arg: 'fn', ex: 'spawn(work)', need: 'spawn 要知道派哪一個函式。' }, wait_all: { min: 0, max: 0, ex: 'wait_all()' }, get_idle: { min: 0, max: 0, ex: 'get_idle()' }
};

const api = { Game, newState, migrate, ITEMS, CROPS, DIRS, UPS, UP, MISSIONS, FUNCS, SIZES, SWEET_YIELD, AWAY_HOURS, speedAt };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
