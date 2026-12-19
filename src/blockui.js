/* 積木編輯器:點一下插入、按住拖曳、點空格選內容。資料和轉換都在 blocks.js。
   h 由 ui.js 提供:{ ws, cats, tray, tool, lib(), commit(src), locked(), sheet(title, html), close(), toast(s, bad), icons, entry(id) } */
(function (root) {
'use strict';
const K = root.Blocks, { B, CROP, fits, isStmt, hole, num } = K;
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const copy = o => JSON.parse(JSON.stringify(o)), E = (t, a, o) => Object.assign({ t }, a && { a }, o), crop = v => ({ t: 'crop', v }), dir = v => ({ t: 'dir', v }), v_ = v => ({ t: 'var', v });
const CATS = [['act', '動作'], ['loop', '重複'], ['cond', '如果'], ['num', '數值'], ['var', '變數'], ['list', '清單'], ['def', '指令']];
const REF = { forever: 'while', repeat: 'for', while: 'until', ifelse: 'if', iscrop: 'get_crop', and: 'logic', or: 'logic', not: 'logic', cmp: 'if', arith: 'math', randint: 'math', set: 'variable', change: 'variable', var: 'variable', call: 'def', print2: 'print', continue: 'break', get_y: 'get_x', get_time: 'get_x', wait_all: 'spawn', spawnor: 'spawn', count: 'for', waitfor: 'until', gox: 'goto', goy: 'goto', return: 'def', newlist: 'list', append: 'list', setitem: 'list', remove: 'list', sort: 'list', foreach: 'list', len: 'list', item: 'list', has: 'list', max: 'math', min: 'math', abs: 'math' };

class BlockUI {
  constructor(h) {
    this.h = h; this.tree = []; this.ids = new Map(); this.cur = null; this.sel = null; this.cat = 'act'; this.hist = []; this.src = ''; this.marks = { run: -1, bad: -1 };
    h.cats.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { this.cat = b.dataset.c; this.palette(true); } });
    h.tool.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) this.act(b.dataset.t); });
    document.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b && this.opts) this.pick(b.dataset.p); });
    for (const el of [h.ws, h.tray]) { el.addEventListener('pointerdown', e => this.down(e, el)); el.addEventListener('contextmenu', e => e.preventDefault()); el.addEventListener('click', e => this.click(e.target, el)); }
    h.tray.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(e.target, h.tray); } });
    addEventListener('pointermove', e => this.move(e)); addEventListener('pointerup', e => this.up(e)); addEventListener('pointercancel', () => this.cancel());
    document.addEventListener('touchmove', e => { if (this.drag) e.preventDefault(); }, { passive: false });
  }

  /* ---------- 讀取、寫回 ---------- */
  load(src, keep) { this.tree = K.parse(src); this.src = src; K.toSrc(this.tree); if (!keep) { this.hist = []; this.h.ws.scrollTop = this.h.ws.scrollLeft = 0; } this.sel = null; this.cur = this.end(); this.marks = { run: -1, bad: -1 }; this.render(); this.palette(); }
  end() { // 預設接在最後;如果最後是「一直重複」,就接在它裡面
    let l = this.tree; for (;;) { const n = l[l.length - 1]; if (n && n.t === 'forever') l = n.b; else return { list: l, i: l.length }; }
  }
  commit() { this.hist.push(this.src); if (this.hist.length > 200) this.hist.shift(); this.src = K.toSrc(this.tree); this.render(); this.palette(); this.h.commit(this.src); }
  undo() { let s = this.hist.pop(); if (s === undefined) return this.h.toast('沒有可以復原的內容', true); const h = this.hist; this.load(s, true); this.hist = h; this.h.commit(s); }
  free() { if (this.h.locked()) { this.h.toast('逐步執行時不能改積木,先按「繼續執行」或「停止」', true); return false; } return true; }

  /* ---------- 畫面 ---------- */
  render() {
    const ws = this.h.ws; this.ids = new Map(); ws.innerHTML = K.html(this.tree, this.ids) + (this.tree.length ? '' : '<p class="hi">點下面的積木,開始拼你的程式</p>');
    this.el = new Map(); ws.querySelectorAll('[data-n]').forEach(e => this.el.set(this.ids.get(+e.dataset.n).stmt, e));
    if (this.sel && !this.el.has(this.sel)) this.sel = null; if (this.sel) this.el.get(this.sel).classList.add('sel');
    this.cursor(); this.h.tool.hidden = !this.sel; this.paint();
  }
  lists() { const r = []; this.h.ws.querySelectorAll('[data-l]').forEach(e => { const o = this.ids.get(+e.dataset.l); r.push({ el: e, list: o.list, owner: o.owner }); }); return r; }
  cursor() {
    const ws = this.h.ws; ws.querySelectorAll('.cur').forEach(e => e.remove()); if (!this.tree.length) return;
    const l = this.lists().find(x => x.list === this.cur.list); if (!l) { this.cur = this.end(); return this.cursor(); }
    const c = document.createElement('div'); c.className = 'cur'; const kids = [...l.el.children].filter(x => x.matches('.bl')); this.cur.i = Math.min(this.cur.i, kids.length); l.el.insertBefore(c, kids[this.cur.i] || null);
  }
  crew(l) { const k = JSON.stringify(l); if (k === this.crewKey) return; this.crewKey = k; this.mates = l; this.paint(); } // 派出去的無人機做到哪裡:[[行號, 顏色]]
  paint() { this.h.ws.querySelectorAll('.crew').forEach(e => e.classList.remove('crew')); for (const [line, c] of this.mates || []) { const n = K.atLine(this.tree, line), e = n && this.el.get(n); if (e) { e.classList.add('crew'); e.style.setProperty('--c', c); } }
    const f = (k, cls) => { const n = this.marks[k] > 0 ? K.atLine(this.tree, this.marks[k]) : null; this.h.ws.querySelectorAll('.' + cls).forEach(e => e.classList.remove(cls)); const e = n && this.el.get(n); if (e) e.classList.add(cls); return e; }; f('run', 'run'); return f('bad', 'bad'); }
  mark(k, line) { if (this.marks[k] === line) return; this.marks[k] = line; this.paint(); }
  reveal(e) { if (!e) return; const w = this.h.ws.getBoundingClientRect(), r = (e.querySelector('.hd') || e).getBoundingClientRect(); if (r.top < w.top + 8) this.h.ws.scrollTop += r.top - w.top - 30; else if (r.bottom > w.bottom - 56) this.h.ws.scrollTop += r.bottom - w.bottom + 80; if (r.left > w.right - 120) this.h.ws.scrollLeft += r.left - w.left - 30; else if (r.left < w.left) this.h.ws.scrollLeft += r.left - w.left - 20; }
  go(line, pick) { const n = K.atLine(this.tree, line); if (!n) return; if (pick) this.select(n); this.reveal(this.el.get(n)); }

  /* ---------- 工具箱 ---------- */
  open(n) { const L = this.h.lib(), bad = x => x.t === 'crop' ? (L.consts[x.v] || {}).locked : B[x.t] && (L.funcs[{ spawnor: 'spawn' }[x.t] || x.t] || {}).locked; return !bad(n) && (n.a || []).every(x => this.open(x)); }
  crops() { return Object.keys(CROP).filter(v => this.open(crop(v))); }
  items() {
    const c = this.crops(), last = crop(c[c.length - 1]), ls = K.lists(this.tree), l0 = ls[0] || '清單', defs = this.tree.filter(n => n.t === 'def'), vs = K.vars(this.tree), v0 = vs[0] || 'n', H = hole, has = c.length > 1;
    const r = {
      act: [E('harvest'), ...['Up', 'Right', 'Down', 'Left'].slice(0, 2).map(d => E('move', [dir(d)])), E('till'), E('plant', [last]), E('water'), E('gox', [num(0)]), E('goy', [num(0)]), E('wait', [num(1)]), E('waitfor', [E('can_harvest')]), E('print', [{ t: 'text', v: '你好' }]), E('print2', [{ t: 'text', v: '牧草' }, E('get_item', [crop('Grass')])])],
      loop: [E('forever', null, { b: [] }), E('repeat', [E('get_size')], { b: [] }), E('repeat', [num(3)], { b: [] }), E('while', [H()], { b: [] }), E('until', [H()], { b: [] }), E('count', [num(1), num(5)], { v: this.fresh('k', vs.concat(ls)), b: [] }), E('break'), E('continue')],
      cond: [E('if', [H()], { b: [] }), E('ifelse', [H()], { b: [], c: [] }), E('can_harvest'), ...(has ? [E('iscrop', [last], { o: '==' }), E('iscrop', [{ t: 'none' }], { o: '==' }), E('is_tilled')] : []), E('cmp', [E('get_item', [crop('Grass')]), num(50)], { o: '<' }), E('cmp', [H(), num(0)], { o: '==' }), E('and', [H(), H()]), E('or', [H(), H()]), E('not', [H()])],
      num: [E('get_item', [last]), E('get_size'), E('get_x'), E('get_y'), E('get_water'), ...(has ? [E('measure')] : []), E('arith', [H(), num(1)], { o: '+' }), E('randint', [num(1), num(6)]), E('max', [H(), H()]), E('min', [H(), H()]), E('abs', [H()]), E('get_time'), E('get_idle')],
      var: [E('set', [num(0)], { v: v0 }), E('change', [num(1)], { v: v0, o: '+' }), ...vs.map(v_)],
      list: [E('newlist', null, { l: l0 }), E('append', [E('measure')], { l: l0 }), E('foreach', null, { l: l0, v: this.fresh('x', vs.concat(ls)), b: [] }), E('len', null, { l: l0 }), E('item', [num(1)], { l: l0 }), E('has', [H()], { l: l0 }), E('setitem', [num(1), H()], { l: l0 }), E('remove', [num(1)], { l: l0 }), E('sort', null, { l: l0, o: 'desc' })].map(n => n.t === 'append' && !this.open(n) ? E('append', [H()], { l: l0 }) : n),
      def: [E('def', null, { v: this.fresh('我的指令', K.defNames(this.tree)), b: [] }), ...defs.flatMap(d => ['call', 'spawn', 'spawnor'].map(t => this.use(t, d))), E('wait_all'), E('return')]
    }[this.cat];
    return r.filter(n => this.open(n));
  }
  use(t, d) { const k = (d.ps || []).length; return k ? E(t, Array.from({ length: k }, hole), { v: d.v }) : E(t, null, { v: d.v }); } // 使用某個新指令的積木
  users(v, f) { K.walk(this.tree, n => { if (['call', 'spawn', 'spawnor'].includes(n.t) && n.v === v) f(n); }); }
  fresh(base, used) { for (let i = 1; ; i++) { const n = base + (i > 1 ? i : ''); if (!used.includes(n)) return n; } }
  palette(reset) {
    const { cats, tray } = this.h; this.pal = this.items();
    const c = CATS.map(([id, t]) => `<button data-c="${id}" class="c-${id}" aria-pressed="${id === this.cat}">${t}</button>`).join(''); if (cats._h !== c) cats.innerHTML = cats._h = c;
    const t = this.pal.map((n, i) => `<div class="it" data-i="${i}" role="button" tabindex="0">${isStmt(n.t) ? K.one(n) : K.chip(n)}</div>`).join(''); if (tray._h !== t) { tray.innerHTML = t; tray._h = t; } if (reset) tray.scrollLeft = 0;
  }
  add(n) { // 點工具箱
    if (!this.free()) return; n = copy(n);
    if (!isStmt(n.t)) { // 數值和條件:放進還空著的格子,優先放目前選到的那一塊
      const f = this.firstHole(n.t); if (!f) return this.h.toast('沒有空格可以放。把它拖到想放的位置,或先點一下積木上的方框', true);
      f.node.a[f.i] = n; return this.commit();
    }
    if (n.t === 'def') { this.tree.unshift(n); this.cur = { list: n.b, i: 0 }; }
    else { const c = this.cur; c.list.splice(c.i, 0, n); this.cur = n.b ? { list: n.b, i: 0 } : { list: c.list, i: c.i + 1 }; }
    this.sel = null; this.last = n; this.commit(); this.reveal(this.el.get(n));
  }
  firstHole(t) {
    let r = null; const scan = n => { const go = x => { for (const p of B[x.t] ? B[x.t].p : []) if (typeof p.at === 'number') { const e = x.a[p.at]; if (e.t === 'hole') { if (!r && fits(p.kind, t)) r = { node: x, i: p.at }; } else go(e); } }; go(n); };
    for (const n of [this.sel, this.last]) if (n && this.el.has(n)) scan(n); K.walk(this.tree, n => { if (!r) scan(n); }); return r;
  }
  insertSrc(src) { // 圖鑑的「插入到目前程式」
    const t = K.parse(src), d = t.filter(n => n.t === 'def' && !K.defNames(this.tree).includes(n.v)), r = t.filter(n => n.t !== 'def'); this.tree.unshift(...d); this.cur.list.splice(this.cur.i, 0, ...r); this.cur.i += r.length; this.sel = null; this.commit();
  }

  /* ---------- 選取 ---------- */
  find(n) { let r = null; const go = (l, owner) => l.forEach((x, i) => { if (x === n) r = { list: l, i, owner }; if (x.b) go(x.b, x); if (x.c) go(x.c, x); }); go(this.tree, null); return r; }
  select(n, after) { this.sel = n; const p = this.find(n); this.cur = n.b && !after ? { list: n.b, i: n.b.length } : { list: p.list, i: p.i + 1 }; this.render(); }
  act(t) {
    const n = this.sel; if (!n) return; if (t === 'help') return this.h.entry(REF[n.t] || n.t); if (!this.free()) return; const p = this.find(n);
    if (t === 'del') { p.list.splice(p.i, 1); this.sel = null; this.cur = { list: p.list, i: p.i }; this.commit(); return this.h.toast('已刪除,按復原可以拿回來'); }
    if (t === 'dup') { if (n.t === 'def') return this.h.toast('新指令不能複製,可以重新放一個', true); const c = copy(n); p.list.splice(p.i + 1, 0, c); this.sel = c; this.cur = { list: p.list, i: p.i + 2 }; this.commit(); return this.reveal(this.el.get(c)); }
    // 上移、下移:碰到有肚子的積木就鑽進去,到了頭尾就跑出來
    const up = t === 'up', q = p.list[p.i + (up ? -1 : 1)]; if (n.t === 'def') return; let to;
    if (q && q.b && q.t !== 'def') { const l = up ? q.c || q.b : q.b; to = { list: l, i: up ? l.length : 0 }; } else if (q) to = { list: p.list, i: up ? p.i - 1 : p.i + 1 };
    else if (p.owner) { const o = p.owner; if (o.c && p.list === (up ? o.c : o.b)) to = { list: up ? o.b : o.c, i: up ? o.b.length : 0 }; else if (o.t === 'def') return; else { const z = this.find(o); to = { list: z.list, i: z.i + (up ? 0 : 1) }; } } else return;
    p.list.splice(p.i, 1); if (to.list === p.list) to.i = Math.max(0, Math.min(to.i, p.list.length)); to.list.splice(to.i, 0, n); this.commit(); this.reveal(this.el.get(n));
  }
  tap(target) {
    const s = target.closest('[data-s]'); if (s) { const o = this.ids.get(+s.dataset.s); return this.slot(o.node, o.slot); }
    const f = target.closest('.ft,.nil,.el'), b = target.closest('[data-n]'); if (!b) { this.sel = null; this.cur = this.tree.length ? { list: this.tree, i: this.tree.length } : this.end(); return this.render(); }
    const n = this.ids.get(+b.dataset.n).stmt;
    if (f && f.matches('.nil')) { const o = this.ids.get(+f.closest('[data-l]').dataset.l); this.sel = null; this.cur = { list: o.list, i: 0 }; return this.render(); }
    if (f && f.matches('.el')) { this.sel = null; this.cur = { list: n.c, i: 0 }; return this.render(); }
    if (this.sel === n && !f) { this.sel = null; return this.render(); } this.select(n, !!f);
  }

  /* ---------- 點空格:選要放什麼 ---------- */
  slot(node, p) {
    if (!this.free()) return; const now = typeof p.at === 'number' ? node.a[p.at] : K.val(node, p), kind = p.kind === 'arg' ? 'any' : p.kind, set = x => {
      if (p.kind === 'param') this.rename(node, node.ps[p.i], x, p.i); else if (p.kind === 'call') { const d = this.tree.find(n => n.t === 'def' && n.v === x), u = this.use(node.t, d || { v: x }); node.v = x; if (u.a) node.a = u.a.map((h, i) => (node.a || [])[i] || h); else delete node.a; } else if (typeof p.at === 'number') node.a[p.at] = x; else node[p.at] = x; this.commit();
    };
    if (kind === 'isn') return set(now === '==' ? '!=' : '=='); if (kind === 'pm') return set(now === '+' ? '-' : '+'); if (kind === 'ord') return set(now === 'asc' ? 'desc' : 'asc');
    const O = this.opts = []; this.set = set; this.kind = kind; const opt = x => { O.push(x); return O.length - 1; }, vs = K.vars(this.tree).filter(v => v !== now);
    const chips = l => `<div class="chips">${l.filter(n => this.open(n)).map(n => `<button data-p="${opt(n)}">${K.chip(n)}</button>`).join('')}</div>`, keep = now && now.t && now.t !== 'hole' && fits(kind === 'any' ? 'num' : kind, now.t) ? copy(now) : null;
    const plain = (l, cls = '') => `<div class="plain ${cls}">${l.map(([x, t, on]) => `<button data-p="${opt(x)}" class="${on ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const crops = none => plain([...this.crops().map(v => [crop(v), `<img src="${this.h.icons[{ Grass: 'grass', Rice: 'rice', SweetPotato: 'sweet', Pineapple: 'pine', Tea: 'tea' }[v]]}" alt="">${CROP[v]}`, now && now.v === v]), ...(none ? [[{ t: 'none' }, '空地', now && now.t === 'none']] : [])], 'pics');
    const field = (type, val, label) => `<form class="fld" data-f="${type}"><input id="bin" aria-label="${label}" ${type === 'num' ? 'type="text" inputmode="decimal"' : 'type="text" maxlength="24"'} value="${esc(val)}"><button class="btn" type="submit">${label}</button></form>`;
    const nums = () => { const c = this.crops(); return [E('get_size'), ...c.map(v => E('get_item', [crop(v)])), ...(c.length > 1 ? [E('measure')] : []), E('get_water'), E('get_x'), E('get_y'), E('get_time'), E('get_idle'), ...K.vars(this.tree).map(v_), ...K.lists(this.tree).flatMap(l => [E('item', [num(1)], { l }), E('len', null, { l })])]; };
    const bools = () => { const c = this.crops(), m = c.length > 1; return [E('can_harvest'), ...(m ? [E('iscrop', [{ t: 'none' }], { o: '==' }), E('iscrop', [crop(c[c.length - 1])], { o: '==' }), E('is_tilled')] : []), E('cmp', [E('get_item', [crop('Grass')]), num(50)], { o: '<' }), ...(m ? [E('cmp', [E('measure'), num(5)], { o: '==' })] : []), E('cmp', [E('get_water'), num(.5)], { o: '<' }), E('cmp', [hole(), num(0)], { o: '==' }), ...K.lists(this.tree).map(l => E('has', [hole()], { l }))]; };
    let title = '選一個', html = '';
    if (kind === 'dir') { title = '往哪個方向?'; html = plain(Object.keys(K.DIR).map(d => [dir(d), K.arrow(d) + K.DIR[d], now.v === d]), 'dirs'); }
    if (kind === 'dir' && K.vars(this.tree).length) html += '<h4>用變數</h4>' + chips(K.vars(this.tree).map(v_)); else if (kind === 'crop' || kind === 'what') { title = kind === 'crop' ? '哪一種作物?' : '腳下是什麼?'; html = crops(kind === 'what') + (K.vars(this.tree).length ? '<h4>用變數</h4>' + chips(K.vars(this.tree).map(v_)) : ''); }
    else if (kind === 'num') { title = '放進數值'; html = field('num', now.t === 'num' ? now.v : '', '使用這個數字') + '<h4>或放進會變動的數值</h4>' + chips(nums()) + '<h4>計算</h4>' + chips([E('arith', [keep || hole(), num(1)], { o: '+' }), E('arith', [keep || hole(), num(1)], { o: '-' }), E('arith', [keep || hole(), num(2)], { o: '//' }), E('randint', [num(1), num(6)]), E('max', [keep || hole(), hole()]), E('min', [keep || hole(), hole()]), E('abs', [keep || hole()])]); }
    else if (kind === 'bool') { title = '什麼條件?'; html = chips(bools()) + `<h4>${keep ? '和現在的條件組合' : '組合'}</h4>` + chips([E('and', [keep || hole(), hole()]), E('or', [keep || hole(), hole()]), E('not', [keep || hole()])]); }
    else if (kind === 'any') { title = '放進什麼?'; html = field('any', now.t === 'num' || now.t === 'text' ? now.v : '', '使用') + '<p class="fine">輸入數字就是數值,輸入其他內容就是文字。</p>' + chips(nums().concat(E('get_crop'), E('arith', [keep || hole(), num(1)], { o: '+' }), E('arith', [keep || hole(), num(2)], { o: '%' }))) + '<h4>作物</h4>' + crops(); }
    else if (kind === 'op' || kind === 'cop') { title = kind === 'op' ? '怎麼算?' : '怎麼比?'; const m = kind === 'op' ? K.ARITH : K.CMP; html = plain(Object.keys(m).map(o => [o, m[o], o === now])); }
    else if (kind === 'name') { title = '哪個變數?'; html = (vs.length ? plain(vs.map(v => [v, esc(v)])) : '') + '<h4>取一個新名字</h4>' + field('name', '', '使用這個名字'); }
    else if (kind === 'list') { title = '哪個清單?'; const ls = K.lists(this.tree); html = (ls.length ? plain(ls.map(v => [v, esc(v), v === now])) : '') + '<h4>取一個新名字</h4>' + field('list', '', '使用這個名字'); }
    else if (kind === 'param') { title = '這個資料的名字'; html = field('name', now, '改名') + `<div class="acts"><button class="btn alt" data-p="${opt(() => this.param(node, p.i))}">拿掉這個資料</button></div>`; }
    else if (kind === 'def') { title = '新指令的名字'; html = field('def', now, '改名') + '<h4>需要的資料</h4><p class="fine">例如要做幾次、要去哪一排。使用這個新指令的積木會多出空格讓你填。</p>' + `<div class="acts">${(node.ps || []).length < 3 ? `<button class="btn alt" data-p="${opt(() => this.param(node, -1))}">加一個資料</button>` : ''}</div>`; this.node = node; }
    else if (kind === 'call') { title = node.t === 'spawn' ? '派另一台做哪個新指令?' : '做哪個新指令?'; html = plain(K.defNames(this.tree).map(v => [v, esc(v), v === now])); }
    if (now && now.t && now.t !== 'hole' && !['dir', 'crop', 'what'].includes(kind)) html += `<div class="acts"><button class="btn alt" data-p="${opt(hole())}">清空這一格</button></div>`;
    this.h.sheet(title, html);
    const f = $('#sheet form'); if (f) { f.addEventListener('submit', e => { e.preventDefault(); this.typed(f.dataset.f, $('#bin').value.trim()); }); if (['name', 'def', 'list', 'param'].includes(kind)) $('#bin').select(); }
  }
  // 加上(i = -1)或拿掉新指令需要的資料,使用它的積木跟著變
  param(d, i) {
    if (i < 0) { (d.ps = d.ps || []).push(this.fresh('資料', K.vars(this.tree).concat(K.lists(this.tree), K.defNames(this.tree)))); this.users(d.v, n => (n.a = n.a || []).push(hole())); }
    else { d.ps.splice(i, 1); if (!d.ps.length) delete d.ps; this.users(d.v, n => { if (n.a) { n.a.splice(i, 1); if (!n.a.length) delete n.a; } }); } this.commit();
  }
  rename(d, from, to, i) { if (d.ps.some((x, k) => k !== i && x === to)) return this.h.toast(`「${to}」已經用過了`, true); d.ps[i] = to; K.walk(d.b, n => { if (n.v === from && ['set', 'change'].includes(n.t)) n.v = to; if (n.l === from) n.l = to; K.exprs(n, e => { if (e.t === 'var' && e.v === from) e.v = to; if (e.l === from) e.l = to; }); }); }
  pick(i) { const x = this.opts[i], set = this.set; this.opts = null; this.h.close(); if (typeof x === 'function') return x(); set(typeof x === 'object' ? copy(x) : x); }
  typed(f, v) {
    const ok = x => { const set = this.set; this.opts = null; this.h.close(); set(x); }, n = v.replace(/[\uff10-\uff19\uff0e\uff0d]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)), isN = /^-?\d+(\.\d+)?$/.test(n) && Math.abs(+n) < 1e15;
    if (f === 'num') return isN ? ok(num(+n)) : this.h.toast('這裡要放數字,例如 3 或 0.5', true);
    if (f === 'any') return isN ? ok(num(+n)) : v ? ok({ t: 'text', v }) : this.h.toast('先輸入數字或文字', true);
    const old = f === 'def' ? this.node.v : null; if (v === old) return this.h.close();
    const L = this.h.lib(); if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(v) || v === K.HOLE) return this.h.toast('名字只能用文字、數字和底線,而且不能用數字開頭', true);
    if (Lang.KEYWORDS.has(v) || Lang.PYNAMES.includes(v) || L.funcs[v] || L.consts[v] || (f === 'def' ? K.vars(this.tree).concat(K.defNames(this.tree), K.lists(this.tree)) : f === 'list' ? K.defNames(this.tree).concat(K.vars(this.tree)) : K.defNames(this.tree).concat(K.lists(this.tree))).includes(v)) return this.h.toast(`「${v}」已經有別的用途,換一個名字`, true);
    if (old) K.walk(this.tree, n => { if (['call', 'spawn', 'spawnor'].includes(n.t) && n.v === old) n.v = v; }); ok(v);
  }

  /* ---------- 拖曳 ----------
     滑鼠移動 5px 就開始拖。手指在程式區要先按住一下,這樣平常滑動還是捲動畫面;在工具箱往上拉就會直接開始拖。 */
  down(e, el) {
    this.skip = false; if (e.button > 0 || this.press) return; const tray = el === this.h.tray, touch = e.pointerType !== 'mouse'; this.press = { x: e.clientX, y: e.clientY, t: e.target, tray, touch, id: e.pointerId };
    if (touch) this.press.timer = setTimeout(() => { if (this.press && !this.drag) this.begin(); }, tray ? 260 : 220);
  }
  click(t, el) { if (this.skip) { this.skip = false; return; } if (el === this.h.tray) { const i = t.closest('.it'); if (i) this.add(this.pal[+i.dataset.i]); } else if (!this.h.locked()) this.tap(t); }
  begin() {
    const p = this.press; clearTimeout(p.timer); if (this.h.locked()) return; let n, el, from = null;
    if (p.tray) { el = p.t.closest('.it'); if (!el) return; n = copy(this.pal[+el.dataset.i]); }
    else { const x = p.t.closest('[data-e],[data-n]'), leaf = p.t.closest('[data-s]'); if (!x) return; const o = this.ids.get(+x.dataset[x.dataset.e ? 'e' : 'n']); el = x;
      if (o.expr) { n = o.expr; from = { node: o.node, i: o.slot.at }; } else if (leaf && x.contains(leaf) && leaf.matches('.vr') && typeof this.ids.get(+leaf.dataset.s).slot.at === 'number') { const q = this.ids.get(+leaf.dataset.s); n = q.node.a[q.slot.at]; from = { node: q.node, i: q.slot.at }; el = leaf; } else { n = o.stmt; from = this.find(n); } }
    const r = el.getBoundingClientRect(), g = document.createElement('div'); g.className = 'ghost blk0'; g.innerHTML = isStmt(n.t) ? (K.toSrc([copy(n)]), K.one(n)) : K.chip(n); document.body.append(g);
    this.drag = { n, from, g, el, dx: Math.min(p.x - r.left, 60), dy: Math.min(p.y - r.top, 24), expr: !isStmt(n.t) }; el.classList.add('lift'); document.body.classList.add('drag'); $('#box .bin').textContent = from ? '拖到這裡刪除' : '放到上面的程式裡'; try { navigator.vibrate && navigator.vibrate(12); } catch (x) { /* 沒有震動功能 */ } this.over(p.x, p.y);
  }
  move(e) {
    const p = this.press; if (!p || e.pointerId !== p.id) return; if (this.drag) return this.over(e.clientX, e.clientY); const dx = e.clientX - p.x, dy = e.clientY - p.y, d = Math.hypot(dx, dy); 
    if (!p.touch) { if (d > 5) this.begin(); } else if (p.tray && -dy > 10 && -dy > Math.abs(dx) * .5) this.begin(); else if (d > 10) clearTimeout(p.timer);
  }
  over(x, y) {
    const d = this.drag, ws = this.h.ws, w = ws.getBoundingClientRect(), lift = this.press.touch ? 26 : 0; d.g.style.transform = `translate(${x - d.dx}px,${y - d.dy - lift}px)`; d.x = x; d.y = y;
    document.querySelectorAll('.drop').forEach(e => e.remove()); ws.querySelectorAll('.hot').forEach(e => e.classList.remove('hot')); d.to = null; d.trash = y > w.bottom && !!d.from; document.body.classList.toggle('trash', d.trash); if (d.from) $('#box .bin').textContent = d.trash ? '放開就刪除' : '拖到這裡刪除';
    clearTimeout(d.scroll); if (y > w.top - 20 && y < w.bottom) { const s = y < w.top + 36 ? -9 : y > w.bottom - 36 ? 9 : 0, b = ws.scrollTop; if (s) { ws.scrollTop += s; if (ws.scrollTop !== b) d.scroll = setTimeout(() => this.drag === d && this.over(d.x, d.y), 16); } }
    const py = y - d.dy - lift; if ((d.from ? y : py + 12) > w.bottom || y < w.top - 60) return; const inside = e => d.from && d.el.contains(e);
    if (d.expr) { // 找最近、而且放得進去的空格
      let best = 46; ws.querySelectorAll('[data-s]').forEach(e => { if (inside(e) || e === d.el) return; const o = this.ids.get(+e.dataset.s); if (typeof o.slot.at !== 'number' || !fits(o.slot.kind, d.n.t)) return; const r = e.getBoundingClientRect(), q = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - (y - lift), 0, y - lift - r.bottom)) + (o.node.a[o.slot.at].t === 'hole' ? 0 : 6) - (e.closest('.ex') ? 1 : 0); if (q < best) { best = q; d.to = { node: o.node, i: o.slot.at, el: e }; } }); if (d.to) d.to.el.classList.add('hot'); return;
    }
    if (d.n.t === 'def') { d.to = { list: this.tree, i: 0 }; return; } let best = 1e9, at = null;
    for (const l of this.lists()) { if (inside(l.el)) continue; const kids = [...l.el.children].filter(c => c.matches('.bl')), r = l.el.getBoundingClientRect(); for (let i = 0; i <= kids.length; i++) { const k = kids[i], q = k ? k.getBoundingClientRect().top : kids.length ? kids[i - 1].getBoundingClientRect().bottom : r.top + 4, s = Math.abs(q - py) + Math.abs(r.left - (x - d.dx)) * .35; if (s < best) { best = s; at = { list: l.list, i, el: l.el, ref: k || null }; } } }
    if (at) { d.to = at; const m = document.createElement('div'); m.className = 'drop'; at.el.insertBefore(m, at.ref); }
  }
  up(e) {
    const p = this.press; if (!p || e.pointerId !== p.id) return; clearTimeout(p.timer); const d = this.drag; this.press = null;
    if (!d) return; this.skip = true; // 剛拖完,接著來的 click 不算
    const { n, from, to, trash } = d; this.drop(); if (!to && !trash) return;
    if (to && !d.expr && from && from.list === to.list && (to.i === from.i || to.i === from.i + 1)) return;
    if (from) { if (d.expr) from.node.a[from.i] = hole(); else { from.list.splice(from.i, 1); if (to && to.list === from.list && to.i > from.i) to.i--; } }
    if (trash) { this.sel = null; this.cur = this.end(); this.commit(); return this.h.toast('已刪除,按復原可以拿回來'); }
    if (d.expr) to.node.a[to.i] = n; else { to.list.splice(to.i, 0, n); this.sel = null; this.last = n; this.cur = n.b && !n.b.length ? { list: n.b, i: 0 } : { list: to.list, i: to.i + 1 }; } this.commit();
  }
  drop() { const d = this.drag; this.drag = null; clearTimeout(d.scroll); d.g.remove(); d.el.classList.remove('lift'); document.body.classList.remove('drag', 'trash'); document.querySelectorAll('.drop').forEach(e => e.remove()); this.h.ws.querySelectorAll('.hot').forEach(e => e.classList.remove('hot')); }
  cancel() { if (this.press) clearTimeout(this.press.timer); this.press = null; if (this.drag) this.drop(); }
}
root.BlockUI = BlockUI;
})(self);
