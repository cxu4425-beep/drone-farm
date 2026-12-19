/* 積木:程式仍然存成文字(Python 的一小部分),打開時轉成積木,改完再轉回文字。
   這樣執行、逐步、錯誤檢查都和文字程式共用。空格存成 ___。這裡不碰畫面,html() 只產生字串。 */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports;
const Lang = node ? require('./lang.js') : root.Lang;
const HOLE = '___';
const CROP = { Grass: '牧草', Rice: '稻米', SweetPotato: '番薯', Pineapple: '鳳梨', Tea: '茶葉' };
const DIR = { Up: '上', Down: '下', Left: '左', Right: '右' }, ARROW = { Up: 'M12 19V5M6 11l6-6 6 6', Down: 'M12 5v14M6 13l6 6 6-6', Left: 'M19 12H5M11 6l-6 6 6 6', Right: 'M5 12h14M13 6l6 6-6 6' };
const CMP = { '==': '=', '!=': '≠', '>': '大於', '<': '小於', '>=': '至少', '<=': '最多' };
const ARITH = { '+': '+', '-': '−', '*': '×', '/': '÷', '//': '整除', '%': '除以後的餘數' };

/* 每種積木:c 顏色類別,k 種類(s 一般、b 有一個肚子、e 有「否則」、x 數值、q 條件),p 上面的字和空格 */
const S = (kind, at) => ({ kind, at });
const B = {
  __proto__: null,
  move: { c: 'act', k: 's', p: ['往', S('dir', 0), '飛 1 格'] }, harvest: { c: 'act', k: 's', p: ['採收'] }, till: { c: 'act', k: 's', p: ['翻土'] },
  plant: { c: 'act', k: 's', p: ['種下', S('crop', 0)] }, water: { c: 'act', k: 's', p: ['澆水'] }, wait: { c: 'act', k: 's', p: ['等', S('num', 0), '秒'] },
  print: { c: 'act', k: 's', p: ['說', S('any', 0)] }, print2: { c: 'act', k: 's', p: ['說', S('any', 0), '和', S('any', 1)] },
  forever: { c: 'loop', k: 'b', p: ['一直重複'] }, repeat: { c: 'loop', k: 'b', p: ['重複', S('num', 0), '次'] }, while: { c: 'loop', k: 'b', p: ['只要', S('bool', 0), '就一直重複'] },
  break: { c: 'loop', k: 's', p: ['跳出重複'] }, continue: { c: 'loop', k: 's', p: ['直接跳到下一圈'] },
  if: { c: 'cond', k: 'b', p: ['如果', S('bool', 0), '就'] }, ifelse: { c: 'cond', k: 'e', p: ['如果', S('bool', 0), '就'] },
  set: { c: 'var', k: 's', p: ['把', S('name', 'v'), '設成', S('any', 0)] }, change: { c: 'var', k: 's', p: ['把', S('name', 'v'), S('pm', 'o'), S('num', 0)] },
  count: { c: 'loop', k: 'b', p: ['從', S('num', 0), '數到', S('num', 1), ',記在', S('name', 'v')] }, until: { c: 'loop', k: 'b', p: ['一直重複,直到', S('bool', 0)] },
  waitfor: { c: 'act', k: 's', p: ['等到', S('bool', 0)] }, gox: { c: 'act', k: 's', p: ['飛到 x =', S('num', 0)] }, goy: { c: 'act', k: 's', p: ['飛到 y =', S('num', 0)] },
  return: { c: 'def', k: 's', p: ['提早結束新指令'] }, spawnor: { c: 'def', k: 's', p: ['派人做', S('call', 'v'), ',沒人有空就自己做'] },
  newlist: { c: 'list', k: 's', p: ['把', S('list', 'l'), '清空'] }, append: { c: 'list', k: 's', p: ['把', S('any', 0), '加進', S('list', 'l')] }, setitem: { c: 'list', k: 's', p: ['把', S('list', 'l'), '第', S('num', 0), '個換成', S('any', 1)] },
  remove: { c: 'list', k: 's', p: ['拿掉', S('list', 'l'), '第', S('num', 0), '個'] }, sort: { c: 'list', k: 's', p: ['把', S('list', 'l'), S('ord', 'o'), '排好'] }, foreach: { c: 'list', k: 'b', p: ['拿出', S('list', 'l'), '的每一個,記在', S('name', 'v')] },
  len: { c: 'list', k: 'x', p: [S('list', 'l'), '有幾個'] }, item: { c: 'list', k: 'x', p: [S('list', 'l'), '第', S('num', 0), '個'] }, has: { c: 'list', k: 'q', p: [S('list', 'l'), '裡有', S('any', 0)] },
  max: { c: 'num', k: 'x', p: [S('num', 0), '和', S('num', 1), '中較大的'] }, min: { c: 'num', k: 'x', p: [S('num', 0), '和', S('num', 1), '中較小的'] }, abs: { c: 'num', k: 'x', p: [S('num', 0), '去掉負號'] },
  def: { c: 'def', k: 'b', p: ['新指令', S('def', 'v')] }, call: { c: 'def', k: 's', p: ['做', S('call', 'v')] }, spawn: { c: 'def', k: 's', p: ['派另一台做', S('call', 'v')] }, wait_all: { c: 'def', k: 's', p: ['等派出去的都做完'] },
  can_harvest: { c: 'cond', k: 'q', p: ['作物成熟了'] }, is_tilled: { c: 'cond', k: 'q', p: ['腳下是耕地'] }, iscrop: { c: 'cond', k: 'q', p: ['腳下', S('isn', 'o'), S('what', 0)] },
  cmp: { c: 'cond', k: 'q', p: [S('any', 0), S('cop', 'o'), S('any', 1)] }, and: { c: 'cond', k: 'q', p: [S('bool', 0), '而且', S('bool', 1)] }, or: { c: 'cond', k: 'q', p: [S('bool', 0), '或', S('bool', 1)] }, not: { c: 'cond', k: 'q', p: [S('bool', 0), '不成立'] },
  get_x: { c: 'num', k: 'x', p: ['左右位置 x'] }, get_y: { c: 'num', k: 'x', p: ['上下位置 y'] }, get_size: { c: 'num', k: 'x', p: ['農田邊長'] }, get_item: { c: 'num', k: 'x', p: ['倉庫的', S('crop', 0)] },
  get_water: { c: 'num', k: 'x', p: ['腳下的水量'] }, measure: { c: 'num', k: 'x', p: ['測量結果'] }, get_time: { c: 'num', k: 'x', p: ['經過的秒數'] }, get_idle: { c: 'num', k: 'x', p: ['閒著的無人機'] }, get_crop: { c: 'num', k: 'x', p: ['腳下的作物'] },
  arith: { c: 'num', k: 'x', p: [S('num', 0), S('op', 'o'), S('num', 1)] }, randint: { c: 'num', k: 'x', p: ['亂數', S('num', 0), '到', S('num', 1)] }, var: { c: 'var', k: 'x', p: [] }
};
// 一塊積木上的字和空格。「新指令」和使用它的積木,會隨著它需要的資料變多
const P = n => {
  const p = B[n.t].p; if (n.t === 'def' && n.ps && n.ps.length) return p.concat(['需要'], n.ps.map((_, i) => ({ kind: 'param', i })));
  if ((n.t === 'call' || n.t === 'spawn' || n.t === 'spawnor') && n.a && n.a.length) { const q = p.slice(0, 2).concat(['用']); n.a.forEach((_, i) => { if (i) q.push('和'); q.push(S('arg', i)); }); return q.concat(p.slice(2)); } return p;
};
const val = (n, p) => p.kind === 'param' ? n.ps[p.i] : n[p.at];
const isStmt = t => B[t] && 'sbe'.includes(B[t].k), hole = () => ({ t: 'hole' }), num = v => ({ t: 'num', v });
// 這個空格能不能放這種積木
const VALUE = ['get_x', 'get_y', 'get_size', 'get_item', 'get_water', 'measure', 'get_time', 'get_idle', 'arith', 'randint', 'max', 'min', 'abs', 'len', 'item', 'var', 'num'];
function fits(kind, t) {
  const q = B[t] && B[t].k === 'q';
  if (kind === 'bool') return q; if (kind === 'num') return VALUE.includes(t); if (kind === 'crop') return t === 'crop' || t === 'var' || t === 'item'; if (kind === 'what') return t === 'crop' || t === 'var' || t === 'none' || t === 'item'; if (kind === 'dir') return t === 'dir' || t === 'var'; if (kind === 'arg' && t === 'dir') return true;
  return (kind === 'any' || kind === 'arg') && (VALUE.includes(t) || q || t === 'crop' || t === 'text' || t === 'get_crop');
}

/* ---------- 文字 → 積木 ---------- */
class Cannot extends Error {}
const known = n => n === HOLE || !!(B[n] || FN[n] || CROP[n] || DIR[n]) || Lang.PYNAMES.includes(n);
const no = w => { throw new Cannot(w); };
function parse(src) {
  const r = Lang.compile(src, { funcs: { __proto__: null }, consts: { __proto__: null } }, true); if (r.error) no('syntax');
  const defs = new Set(r.prog.body.filter(s => s.k === 'Def').map(s => s.name));
  // 清單在畫面上從 1 開始數,程式裡從 0 開始
  const nth = e => e.k === 'Num' ? num(e.v + 1) : e.k === 'Neg' && e.v.k === 'Num' ? num(1 - e.v.v) : up1(e);
  const up1 = e => e.k === 'Bin' && e.op === '-' && e.b.k === 'Num' && e.b.v === 1 ? ex(e.a) : { t: 'arith', o: '+', a: [ex(e), num(1)] };
  const ex = e => {
    switch (e.k) {
      case 'Num': return num(e.v); case 'Neg': return e.v.k === 'Num' ? num(-e.v.v) : { t: 'arith', o: '-', a: [num(0), ex(e.v)] }; case 'Str': return { t: 'text', v: e.v };
      case 'Name': return e.id === HOLE ? hole() : CROP[e.id] ? { t: 'crop', v: e.id } : DIR[e.id] ? { t: 'dir', v: e.id } : { t: 'var', v: e.id };
      case 'Const': return e.v === null ? { t: 'none' } : no('const'); case 'Not': return { t: 'not', a: [ex(e.v)] }; case 'Bool': return { t: e.op, a: [ex(e.a), ex(e.b)] };
      case 'Compare': {
        if (e.ops.length === 1 && e.ops[0] === 'in' && e.rs[0].k === 'Name') return { t: 'has', l: e.rs[0].id, a: [ex(e.a)] }; if (e.ops.length > 1 || !CMP[e.ops[0]]) no('compare'); const a = ex(e.a), b = ex(e.rs[0]), o = e.ops[0];
        if (a.t === 'get_crop' && (o === '==' || o === '!=') && fits('what', b.t)) return { t: 'iscrop', o, a: [b] }; return { t: 'cmp', o, a: [a, b] };
      }
      case 'Bin': if (!ARITH[e.op]) no(e.op); return { t: 'arith', o: e.op, a: [ex(e.a), ex(e.b)] };
      case 'Index': if (e.o.k !== 'Name') no('index'); return { t: 'item', l: e.o.id, a: [nth(e.i)] };
      case 'Call': { if (e.f.k !== 'Name' || e.kw.length) no('call'); const n = e.f.id, d = B[n]; if (n === 'len') return e.args.length === 1 && e.args[0].k === 'Name' ? { t: 'len', l: e.args[0].id } : no('len'); if (d && d.c === 'list') no(n); if (!d || isStmt(n) || d.p.filter(p => p.kind).length !== e.args.length) no(n); return e.args.length ? { t: n, a: e.args.map(ex) } : { t: n }; }
    } return no(e.k);
  };
  const top = (n, o) => { const it = check(n); if (o && it) no(it); return n; };
  const body = (l, lv) => { const out = []; for (const s of l) { const n = st(s, lv); if (n) out.push(top(n, true)); } return out; };
  const call = (e, f) => e.k === 'Call' && e.f.k === 'Name' && !e.kw.length && (!f || e.f.id === f), same = (a, b) => JSON.stringify(a.map(ex)) === JSON.stringify(b.map(ex));
  const args = (t, v, l) => { if (l.length > 3) no('args'); return l.length ? { t, v, a: l.map(ex) } : { t, v }; };
  const crew = (e, t) => e.args.length && e.args[0].k === 'Name' && (defs.has(e.args[0].id) || !known(e.args[0].id)) ? args(t, e.args[0].id, e.args.slice(1)) : no('spawn');
  const st = (s, lv) => {
    switch (s.k) {
      case 'Pass': case 'Global': return null; case 'Break': return { t: 'break' }; case 'Continue': return { t: 'continue' };
      case 'Assign': if (s.targets.length !== 1 || s.targets[0].k !== 'Name') { const x = s.targets[0]; if (s.targets.length === 1 && x.k === 'Index' && x.o.k === 'Name') return { t: 'setitem', l: x.o.id, a: [nth(x.i), ex(s.v)] }; no('assign'); } if (s.v.k === 'List' && !s.v.els.length) return { t: 'newlist', l: s.targets[0].id }; return { t: 'set', v: s.targets[0].id, a: [ex(s.v)] };
      case 'Return': return s.v ? no('return') : { t: 'return' };
      case 'Aug': if (s.target.k !== 'Name') no('aug'); return s.op === '+' || s.op === '-' ? { t: 'change', v: s.target.id, o: s.op, a: [ex(s.v)] } : ARITH[s.op] ? { t: 'set', v: s.target.id, a: [{ t: 'arith', o: s.op, a: [{ t: 'var', v: s.target.id }, ex(s.v)] }] } : no(s.op);
      case 'If': { const b = s.body, x = s.test; if (x.k === 'Not' && call(x.v, 'spawn') && x.v.args.length && b.length === 1 && b[0].k === 'Expr' && !s.orelse.length && call(b[0].v, x.v.args[0].id) && same(b[0].v.args, x.v.args.slice(1))) return crew(x.v, 'spawnor'); } return s.orelse.length ? { t: 'ifelse', a: [ex(s.test)], b: body(s.body, 1), c: body(s.orelse, 1) } : { t: 'if', a: [ex(s.test)], b: body(s.body, 1) };
      case 'While': return s.test.k === 'Const' && s.test.v === true ? { t: 'forever', b: body(s.body, 1) } : travel(s) || (s.test.k === 'Not' ? s.body.length === 1 && s.body[0].k === 'Expr' && call(s.body[0].v, 'wait') && (s.body[0].v.args[0] || {}).v === .2 ? { t: 'waitfor', a: [ex(s.test.v)] } : { t: 'until', a: [ex(s.test.v)], b: body(s.body, 1) } : null) || { t: 'while', a: [ex(s.test)], b: body(s.body, 1) };
      case 'For': { const i = s.iter; if (s.target.k === 'Name' && i.k === 'Name') return { t: 'foreach', l: i.id, v: s.target.id, b: body(s.body, 1) };
        if (s.target.k === 'Name' && call(i, 'range') && i.args.length === 2) { const z = i.args[1]; return { t: 'count', v: s.target.id, a: [ex(i.args[0]), z.k === 'Num' ? num(z.v - 1) : z.k === 'Bin' && z.op === '+' && z.b.k === 'Num' && z.b.v === 1 ? ex(z.a) : { t: 'arith', o: '-', a: [ex(z), num(1)] }], b: body(s.body, 1) }; }
        if (s.target.k !== 'Name' || i.k !== 'Call' || i.f.id !== 'range' || i.args.length !== 1 || i.kw.length) no('for'); return { t: 'repeat', v: s.target.id, a: [ex(i.args[0])], b: body(s.body, 1) }; }
      case 'Def': if (lv || s.params.length > 3 || s.params.some(p => p.def)) no('def'); return s.params.length ? { t: 'def', v: s.name, ps: s.params.map(p => p.name), b: body(s.body, 1) } : { t: 'def', v: s.name, b: body(s.body, 1) };
      case 'Expr': { const e = s.v;
        if (e.k === 'Call' && e.f.k === 'Attr' && e.f.o.k === 'Name') { const l = e.f.o.id, m = e.f.name, k = e.kw; if (m === 'append' && e.args.length === 1 && !k.length) return { t: 'append', l, a: [ex(e.args[0])] }; if (m === 'pop' && e.args.length === 1 && !k.length) return { t: 'remove', l, a: [nth(e.args[0])] }; if (m === 'sort' && !e.args.length && (!k.length || k.length === 1 && k[0][0] === 'reverse' && k[0][1].k === 'Const')) return { t: 'sort', l, o: k.length && k[0][1].v ? 'desc' : 'asc' }; no(m); }
        if (e.k !== 'Call' || e.f.k !== 'Name' || e.kw.length) no('expr'); const n = e.f.id;
        if (n === 'print') { if (!e.args.length || e.args.length > 2) no('print'); return { t: e.args.length > 1 ? 'print2' : 'print', a: e.args.map(ex) }; }
        if (defs.has(n)) return args('call', n, e.args); if (n === 'spawn') return crew(e, 'spawn'); if (n === 'wait_all') return e.args.length ? no(n) : { t: n };
        if (!known(n)) return args('call', n, e.args); // 「新指令」被刪掉了,先留著讓玩家看到提示
        if (!B[n] || B[n].k !== 's' || B[n].c !== 'act' || B[n].p.filter(p => p.kind).length !== e.args.length) no(n); return e.args.length ? { t: n, a: e.args.map(ex) } : { t: n }; }
    } return no(s.k);
  };
  return body(r.prog.body, 0);
  // while get_x() != 3: move(Right) 就是「飛到 x = 3」
  function travel(s) {
    const c = s.test, m = s.body; if (c.k !== 'Compare' || c.ops.length !== 1 || c.ops[0] !== '!=' || !call(c.a) || c.a.args.length || m.length !== 1 || m[0].k !== 'Expr' || !call(m[0].v, 'move') || m[0].v.args.length !== 1) return null;
    const d = m[0].v.args[0].id; return c.a.f.id === 'get_x' && d === 'Right' ? { t: 'gox', a: [ex(c.rs[0])] } : c.a.f.id === 'get_y' && d === 'Up' ? { t: 'goy', a: [ex(c.rs[0])] } : null;
  }
}
// 檢查每個空格裡的積木種類對不對,不對就傳回原因
function check(n) {
  for (const p of B[n.t] ? P(n) : []) if (typeof p.at === 'number') { const e = n.a[p.at]; if (e.t === 'hole') continue; if (!fits(p.kind, e.t)) return n.t + '<' + e.t; const r = check(e); if (r) return r; } return null;
}
const can = src => { try { parse(src); return true; } catch (e) { if (e instanceof Cannot) return false; throw e; } };

/* ---------- 積木 → 文字 ---------- */
const walk = (l, f, up = []) => { for (const n of l) { f(n, up); if (n.b) walk(n.b, f, up.concat(n)); if (n.c) walk(n.c, f, up.concat(n)); } };
const exprs = (n, f) => { for (const e of n.a || []) { f(e); exprs(e, f); } };
const SCALAR = ['set', 'change', 'count', 'foreach'];
const uses = (l, v) => { let r = false; walk(l, n => { exprs(n, e => { if (e.t === 'var' && e.v === v) r = true; }); if (SCALAR.includes(n.t) && n.v === v) r = true; }); return r; };
const lists = tree => { const s = new Set(); walk(tree, n => { if (n.l) s.add(n.l); exprs(n, e => { if (e.l) s.add(e.l); }); }); return [...s]; };
const vars = tree => { const s = new Set(), no = new Set(lists(tree)); walk(tree, n => { if (SCALAR.includes(n.t)) s.add(n.v); if (n.ps) n.ps.forEach(p => s.add(p)); exprs(n, e => { if (e.t === 'var') s.add(e.v); }); }); return [...s].filter(v => !no.has(v)); };
const defNames = tree => tree.filter(n => n.t === 'def').map(n => n.v);
const PREC = { or: 1, and: 2, not: 3, cmp: 4, iscrop: 4, '+': 5, '-': 5, '*': 6, '/': 6, '//': 6, '%': 6 };
const off = (e, o) => e.t === 'arith' && e.o === o && e.a[1].t === 'num' && e.a[1].v === 1; // x + 1 - 1 直接寫成 x
const less1 = e => e.t === 'num' ? String(e.v - 1) : off(e, '+') ? expr(e.a[0], 5) : expr(e, 5) + ' - 1', more1 = e => e.t === 'num' ? String(e.v + 1) : off(e, '-') ? expr(e.a[0], 5) : expr(e, 5) + ' + 1';
function expr(e, p = 0) {
  const w = (q, s) => q < p ? `(${s})` : s;
  switch (e.t) {
    case 'hole': return HOLE; case 'num': return w(e.v < 0 ? 7 : 9, String(e.v)); case 'text': return JSON.stringify(e.v); case 'crop': case 'dir': case 'var': return e.v; case 'none': return 'None';
    case 'not': return w(3, 'not ' + expr(e.a[0], 3)); case 'and': case 'or': { const q = PREC[e.t]; return w(q, `${expr(e.a[0], q)} ${e.t} ${expr(e.a[1], q + 1)}`); }
    case 'cmp': return w(4, `${expr(e.a[0], 5)} ${e.o} ${expr(e.a[1], 5)}`); case 'iscrop': return w(4, `get_crop() ${e.o} ${expr(e.a[0], 5)}`);
    case 'len': return `len(${e.l})`; case 'item': return `${e.l}[${less1(e.a[0])}]`; case 'has': return w(4, `${expr(e.a[0], 5)} in ${e.l}`);
    case 'arith': { const q = PREC[e.o]; return w(q, `${expr(e.a[0], q)} ${e.o} ${expr(e.a[1], q + 1)}`); }
  } return `${e.t}(${(e.a || []).map(x => expr(x)).join(', ')})`;
}
/* 回傳文字,並在每個積木上記下它是第幾行(n.line) */
function toSrc(tree) {
  const out = [], all = new Set(vars(tree).concat(lists(tree))); tree.sort((a, b) => (b.t === 'def') - (a.t === 'def')); // 新指令一定要放在最前面
  const loopVar = (n, up) => { const busy = new Set(up.filter(x => x.t === 'repeat' || x.t === 'count' || x.t === 'foreach').map(x => x.v)); if (!n.v || busy.has(n.v) || (all.has(n.v) && !uses(n.b, n.v))) n.v = ['i', 'j', 'k', 'm', 'n', 'p', 'q', 'r', 's', 't'].concat(Array.from({ length: 40 }, (_, i) => 'i' + (i + 1))).find(x => !busy.has(x) && !all.has(x)); return n.v; };
  const put = (l, i, up) => {
    if (!l.length && up.length) out.push(i + 'pass');
    for (const n of l) {
      const a = n.a || [], u = up.concat(n), head = s => { out.push(i + s); n.line = out.length; }, inner = x => put(x, i + '    ', u);
      switch (n.t) {
        case 'forever': head('while True:'); inner(n.b); break; case 'while': head(`while ${expr(a[0])}:`); inner(n.b); break;
        case 'repeat': head(`for ${loopVar(n, up)} in range(${expr(a[0])}):`); inner(n.b); break;
        case 'until': head(`while ${expr({ t: 'not', a })}:`); inner(n.b); break; case 'count': head(`for ${n.v} in range(${expr(a[0])}, ${more1(a[1])}):`); inner(n.b); break; case 'foreach': head(`for ${n.v} in ${n.l}:`); inner(n.b); break;
        case 'waitfor': head(`while ${expr({ t: 'not', a })}:`); out.push(i + '    wait(0.2)'); break; case 'gox': head(`while get_x() != ${expr(a[0], 5)}:`); out.push(i + '    move(Right)'); break; case 'goy': head(`while get_y() != ${expr(a[0], 5)}:`); out.push(i + '    move(Up)'); break;
        case 'newlist': head(n.l + ' = []'); break; case 'append': head(`${n.l}.append(${expr(a[0])})`); break; case 'setitem': head(`${n.l}[${less1(a[0])}] = ${expr(a[1])}`); break; case 'remove': head(`${n.l}.pop(${less1(a[0])})`); break; case 'sort': head(`${n.l}.sort(${n.o === 'desc' ? 'reverse=True' : ''})`); break;
        case 'if': case 'ifelse': head(`if ${expr(a[0])}:`); inner(n.b); if (n.t === 'ifelse') { out.push(i + 'else:'); inner(n.c); } break;
        case 'def': { head(`def ${n.v}(${(n.ps || []).join(', ')}):`); const g = new Set(), mine = n.ps || []; walk(n.b, x => { if ((x.t === 'set' || x.t === 'change') && !mine.includes(x.v)) g.add(x.v); if (x.t === 'newlist' && !mine.includes(x.l)) g.add(x.l); }); if (g.size) out.push(i + '    global ' + [...g].join(', ')); inner(n.b); break; }
        case 'call': head(`${n.v}(${a.map(x => expr(x)).join(', ')})`); break; case 'spawn': case 'spawnor': { const c = a.map(x => expr(x)).join(', '), w = `spawn(${n.v}${c ? ', ' + c : ''})`; if (n.t === 'spawn') head(w); else { head(`if not ${w}:`); out.push(`${i}    ${n.v}(${c})`); } break; } case 'set': head(`${n.v} = ${expr(a[0])}`); break; case 'change': head(`${n.v} ${n.o}= ${expr(a[0])}`); break;
        case 'print': case 'print2': head(`print(${a.map(x => expr(x)).join(', ')})`); break; case 'break': case 'continue': case 'return': head(n.t); break;
        default: head(`${n.t}(${a.map(x => expr(x)).join(', ')})`);
      }
    }
  };
  put(tree, '', []); return out.length ? out.join('\n') + '\n' : '';
}
function atLine(tree, line) { let r = null; walk(tree, n => { if (n.line <= line && (!r || n.line > r.line)) r = n; }); return r; }

/* ---------- 說成白話 ---------- */
function text(n) { // 一個積木上的字
  switch (n.t) { case 'hole': return '( )'; case 'num': return String(n.v); case 'text': return `「${n.v}」`; case 'crop': return CROP[n.v]; case 'dir': return DIR[n.v]; case 'var': return n.v; case 'none': return '空地'; }
  return P(n).map(p => typeof p === 'string' ? p : typeof p.at === 'number' ? text(n.a[p.at]) : word(p.kind, val(n, p))).join(' ');
}
const word = (k, v) => ({ cop: CMP, op: ARITH, isn: { '==': '是', '!=': '不是' }, pm: { '+': '增加', '-': '減少' }, ord: { asc: '由小到大', desc: '由大到小' } }[k] || { __proto__: null })[v] || v;
const FN = { can_harvest: '作物成熟了', is_tilled: '腳下是耕地', get_crop: '腳下的作物', get_water: '腳下的水量', measure: '測量結果', get_x: '左右位置 x', get_y: '上下位置 y', get_size: '農田邊長', get_time: '經過的秒數', harvest: '採收', till: '翻土', water: '澆水', move: '飛 1 格', plant: '種下', get_item: '倉庫的數量', wait: '等幾秒', print: '說', random: '亂數', randint: '亂數', spawn: '派另一台做', wait_all: '等派出去的都做完', get_idle: '閒著的無人機', max: '較大的', min: '較小的', abs: '去掉負號', len: '有幾個' };
// 提示文字裡出現的程式碼,換成積木上的字
function say(s) {
  if (!s) return s;
  const R = [
    [/先 till\(\) 翻土,再 plant\(Rice\) 播種。/g, '先翻土,再種下稻米。'], [/先 till\(\) 翻土,再用 plant\((\w+)\) 播種。/g, (m, c) => `先翻土,再種下${CROP[c] || c}。`], [/用兩層 for,/g, '把「重複 農田邊長 次」放進「一直重複」裡,'], [/用清單記下每株茶的香氣,排序後由高到低採收。/g, '等茶葉全部成熟,先採香氣 9 的,再採 8、7……,一直採到 1。'],
    [/其中一邊是 None,代表那裡沒有值。例如空地或還沒成熟時,measure\(\) 會回傳 None。/g, '其中一邊是空的。空地或還沒成熟時,「測量結果」沒有東西可以比。'], [/其中一邊是 None,代表沒有值。/g, '其中一邊是空的。'], [/^break 只能放在迴圈裡/g, '「跳出重複」只能放在重複裡'], [/^continue 只能放在迴圈裡/g, '「直接跳到下一圈」只能放在重複裡'], [/(break|continue) 是用來[^。]*。/g, '它要放在「重複」的肚子裡面才有作用。'], [/檢查縮排,確定它在 while 或 for 裡面。/g, '把它拖進重複裡面,或拿掉它。'],
    [/^return 只能放在函式裡/g, '「提早結束新指令」只能放在新指令裡'], [/想提早結束迴圈請用 break。/g, '把它拖進新指令裡面,或拿掉它。'], [/return 用來[^。]*。/g, '它要放在「新指令」的肚子裡面才有作用。'], [/(\S+) 少了參數「([^」]+)」/g, '新指令 $1 少了「$2」'], [/(\S+) 收到太多資料/g, '給新指令 $1 的資料太多了'], [/寫成 [^,]*,並放入實際的值。/g, '點一下積木上的空格,把資料填進去。'],
    [/pop\(\) 會拿走一個東西,但裡面什麼都沒有。/g, '清單裡什麼都沒有,沒有東西可以拿掉。'], [/先用 if len\(items\) > 0: 檢查。/g, '拿之前先用「有幾個」檢查數量。'],
    [/函式呼叫自己太多次/g, '新指令一直做自己'], [/函式一直呼叫自己,停不下來。/g, '新指令裡面又做同一個新指令,停不下來。'], [/加上 if 讓它在某個情況下 return;想一直重複請用 while True:/g, '把裡面做自己的積木拿掉。想一直重複,用「一直重複」。'], [/之前先用 if 確認/g, '之前先用「如果」確認'],
    [/想重複 (\S+) 次,用 range\(\S+\)。/g, '想重複 $1 次,用「重複 $1 次」積木。'], [/range 只接受整數/g, '重複的次數要用整數'], [/用 \/\/ 做整數除法,或用 int\(…\) 去掉小數。/g, '除法改用「整除」,就不會有小數。'], [/range 太大了/g, '重複的次數太多了'],
    [/在使用之前先寫 (\S+) = 0\(或其他起始值\)。/g, '在程式的最上面放一個「把 $1 設成 0」。'], [/沒有叫做「([^」]+)」的指令或變數[^。]*。/g, '還沒有積木設定過「$1」。'], [/要先用 = 設定它,或檢查有沒有打錯字。|[^。]*有沒有打錯字[^。]*。/g, '在使用之前,先放一個「把它設成 0」的積木。'],
    [/用 print 把兩邊印出來/g, '用「說」把兩邊顯示出來'], [/你是不是想寫 [^?]+\?/g, '在程式的最上面放一個「把它設成 0」的積木。'],
    [/plant\(Grass\)/g, '「種下 牧草」'], [/plant\((\w+)\)/g, (m, c) => `「種下 ${CROP[c] || c}」`], [/move\((\w+)\)/g, (m, d) => `「往 ${DIR[d] || d} 飛 1 格」`], [/wait\(([\d.]+)\)/g, '「等 $1 秒」'], [/get_item\((\w+)\)/g, (m, c) => `「倉庫的 ${CROP[c] || c}」`],
    [/if get_crop\(\) == None:/g, '「如果 腳下 是 空地」'], [/while True:/g, '「一直重複」'], [/if not (\w+)\(\):/g, (m, f) => `「如果 ${FN[f] || f} 不成立」`], [/if (\w+)\(\):/g, (m, f) => `「如果 ${FN[f] || f}」`], [/len\(\w*\)/g, '數量'],
    [/measure\(\) 變成/g, '「測量結果」變成'], [/(\w+)\(\)/g, (m, f) => FN[f] ? `「${FN[f]}」` : `「${f}」`], [/「?\b(plant|move|wait|print|get_item|till|water|harvest|measure|get_water|can_harvest|is_tilled|get_crop|range|spawn|wait_all|get_idle)\b」?/g, (m, f) => `「${FN[f] || '重複'}」`],
    [/\bNone\b(\([^)]*\))?/g, '「沒有值」'], [/\bTrue\b/g, '成立'], [/\bFalse\b/g, '不成立'], [/縮排的部分/g, '裡面的積木'], [/迴圈裡面/g, '「重複」裡面'], [/離開迴圈/g, '離開重複'], [/迴圈跑完了/g, '重複完了'], [/迴圈/g, '重複'], [/把這行刪掉/g, '把這塊積木拿掉'], [/第 \d+ 行的 def (\S+)/g, '新指令 $1'], [/用 def 把/g, '用「新指令」把'], [/\bdef\b/g, '「新指令」'], [/用 for /g, '用「重複」'], [/這一行/g, '這塊積木'], [/程式碼/g, '積木'],
    [/」\s*」/g, '」'], [/「\s*「/g, '「'], [/」 (?=[\u3400-\u9fff])/g, '」'], [/([\u3400-\u9fff]) 「/g, '$1「']
  ];
  for (const [re, f] of R) s = s.replace(re, f);
  return s.replace(/\b(Grass|Rice|SweetPotato|Pineapple|Tea)\b/g, m => CROP[m]).replace(/\b(Up|Down|Left|Right)\b/g, m => DIR[m]);
}
// 逐步執行時顯示的程式片段,例如 get_item(Grass) ➜ 12
const trace = s => s.replace(/^(harvest|move|till|plant|water|spawn)\((.*)\) ➜ (True|False)$/, (m, f, a, r) => `${FN[f]}${a ? ' ' + a : ''} ➜ ${r === 'True' ? '成功' : '沒有作用'}`).replace(/(\w+)\(([^()]*)\)/g, (m, f, a) => FN[f] ? FN[f] + (a ? ' ' + a : '') : `做 ${f}`).replace(/\b(Grass|Rice|SweetPotato|Pineapple|Tea)\b/g, m => CROP[m]).replace(/\b(Up|Down|Left|Right)\b/g, m => DIR[m]).replace(/\bTrue\b/g, '是').replace(/\bFalse\b/g, '不是').replace(/\bNone\b/g, '沒有');

/* ---------- 編譯:先找空格,再交給一般的編譯器 ---------- */
function compile(src, lib) {
  const i = src.split('\n').findIndex(l => /(^|[^\w"])___(?![\w"])/.test(l.replace(/"(?:\\.|[^"\\])*"/g, '""')));
  if (i >= 0) return { prog: null, error: new Lang.LangError({ kind: 'syntax', line: i + 1, title: '積木上還有空格', msg: '無人機不知道這個空格裡要放什麼。', hint: '點一下閃爍的空格,選一個要放進去的積木。', ref: 'hole' }) };
  const r = Lang.compile(src, lib), e = r.error, m = e && /^找不到「([^」]+)」$/.exec(e.title);
  if (m) { // 積木不會打錯字,所以一定是少了設定它的那一塊
    const call = new RegExp(`(^|[^\\p{L}\\p{N}_])(${m[1]}\\(|spawn\\(${m[1]}[,)])`, 'u').test(src.split('\n')[e.line - 1]);
    if (call) Object.assign(e, { title: `沒有叫做「${m[1]}」的新指令`, msg: '「新指令」的積木可能被刪掉或改名了。', hint: '重新放一個同名的「新指令」,或把這塊積木拿掉。', fix: undefined, ref: 'def' });
    else if (new RegExp(`(^|[^\\p{L}\\p{N}_])${m[1]}(\\[|\\.(append|pop|sort)\\()|len\\(${m[1]}\\)| in ${m[1]}(:|$| )`, 'u').test(src.split('\n')[e.line - 1])) Object.assign(e, { title: `還沒有「${m[1]}」這個清單`, msg: '清單要先建立,才能放東西進去。', hint: `在最上面放一個「把 ${m[1]} 清空」。`, fix: { type: 'insert', line: 1, text: m[1] + ' = []' }, ref: 'list' });
    else Object.assign(e, { title: `還沒有設定「${m[1]}」`, msg: `程式要用「${m[1]}」,但沒有積木給過它一個值。`, hint: `在最上面放一個「把 ${m[1]} 設成 0」。`, fix: { type: 'insert', line: 1, text: m[1] + ' = 0' }, ref: 'variable' });
  } else if (e) e.fix = undefined;
  return r;
}

/* ---------- 畫成 HTML ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const arrow = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROW[d]}"/></svg>`;
/* ids:可以編輯時傳入 Map,用來從畫面找回積木 */
function html(tree, ids) {
  const id = o => { if (!ids) return ''; ids.set(ids.size + 1, o); return ids.size; };
  const ex = (e, owner, p, up) => {
    const key = ids ? ` data-s="${id({ slot: p, node: owner })}"` : '', lf = { num: e.v, text: e.v, crop: CROP[e.v], var: e.v, none: '空地' };
    if (e.t === 'hole') return `<span class="sl ho k-${p.kind}"${key}>${ids ? '' : '&nbsp;'}</span>`;
    if (e.t === 'dir') return `<span class="sl lf"${key}>${arrow(e.v)}${DIR[e.v]}</span>`;
    if (e.t in lf) return `<span class="sl lf${e.t === 'var' ? ' vr' : ''}"${key}>${esc(lf[e.t])}</span>`;
    return `<span class="sl"${key}><span class="ex c-${B[e.t].c} ${B[e.t].k === 'q' ? 'q' : ''}"${ids ? ` data-e="${id({ expr: e, slot: p, node: owner })}"` : ''}>${parts(e)}</span></span>`;
  };
  const parts = n => P(n).map(p => typeof p === 'string' ? `<span>${esc(p)}</span>` : typeof p.at === 'number' ? ex(n.a[p.at], n, p) : `<span class="sl lf op"${ids ? ` data-s="${id({ slot: p, node: n })}"` : ''}>${esc(word(p.kind, val(n, p)))}</span>`).join('');
  const list = (l, owner, f, cls) => `<div class="${cls}"${ids ? ` data-l="${id({ list: l, owner, f })}"` : ''}>${l.map(st).join('')}${!l.length && owner && ids ? '<div class="nil">把積木放進來</div>' : ''}</div>`;
  const st = n => {
    const d = B[n.t], extra = n.t === 'repeat' && uses(n.b, n.v) ? `<span>,圈數記在</span><span class="sl lf vr">${esc(n.v)}</span>` : '', nid = ids ? ` data-n="${id({ stmt: n })}" data-line="${n.line || 0}"` : '';
    if (d.k === 's') return `<div class="bl c-${d.c}"${nid}><div class="hd">${parts(n)}</div></div>`;
    return `<div class="bl cb c-${d.c}"${nid}><div class="hd">${parts(n)}${extra}</div>${list(n.b, n, 'b', 'in')}${d.k === 'e' ? `<div class="el">否則</div>${list(n.c, n, 'c', 'in')}` : ''}<div class="ft"></div></div>`;
  };
  return list(tree, null, 'root', 'stack');
}
const one = n => { const h = html([n]); return h.slice(h.indexOf('>') + 1, -6); }; // 單獨一塊,給工具箱用
// 單獨一個數值或條件積木
function chip(e) {
  if (e.t === 'var') return `<span class="ex c-var">${esc(e.v)}</span>`; if (!B[e.t]) return `<span class="ex c-num">${esc(text(e))}</span>`;
  return /<span class="sl">(<span class="ex[\s\S]*<\/span>)<\/span><\/div><\/div><\/div>$/.exec(html([{ t: 'print', a: [e] }]))[1];
}
const snippet = src => { const t = parse(src); toSrc(t); return `<div class="blk">${html(t)}</div>`; };

const api = { HOLE, B, CROP, DIR, CMP, ARITH, parse, can, toSrc, atLine, text, word, say, trace, compile, html, one, chip, snippet, fits, isStmt, hole, num, vars, lists, P, val, defNames, uses, walk, exprs, arrow };
if (node) module.exports = api; else root.Blocks = api;
})(typeof self !== 'undefined' ? self : this);
