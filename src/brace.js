/* C、C++、Rust、JavaScript 的分析器。
   四種語言共用同一套流程,差別寫在 D 表和各個 id 判斷裡。輸出的語法樹和 Python 版相同,交給 lang.js 的 Interp 執行。
   這是「適合種田的子集」:沒有指標、結構和生命週期,但分號、型別、可變性這些各語言的規矩都會檢查。 */
(function (root) {
'use strict';
const Lang = typeof module !== 'undefined' && module.exports ? require('./lang.js') : root.Lang;
const { LangError, RT, near, inner } = Lang;
const { spawnCall, PY, Dict, tup, Tuple, Fn, Native, LANGM, eq, cmp, iter, contains, idx, deep, show, truthy, needNum, isFW, toHalf, halfwidth, ins, rep, indentOf, NAME_ALIAS } = inner;

/* ---------- 各語言的基本資料 ---------- */
const T = (t, o) => Object.assign({ t }, o), INT = T('int'), FLT = T('float'), BOOL = T('bool'), STR = T('str'), ANY = T('any'), VOID = T('void'), CROP = T('crop'), DIR = T('dir'), NILT = T('nil');
const listOf = of => T('list', { of });
const CT = { int: INT, long: INT, short: INT, size_t: INT, float: FLT, double: FLT, bool: BOOL, void: VOID, Crop: CROP, Dir: DIR, char: STR };
const RTY = { Crop: CROP, Dir: DIR, bool: BOOL, String: STR, str: STR, char: STR }; ['i8', 'i16', 'i32', 'i64', 'i128', 'u8', 'u16', 'u32', 'u64', 'usize', 'isize'].forEach(k => RTY[k] = INT); RTY.f32 = RTY.f64 = FLT;
const words = s => new Set(s.split(' '));
const D = {
  c: { id: 'c', name: 'C', nil: 'NULL', semi: true, paren: true, typed: true, types: CT, kw: words('if else while for do switch case default break continue return void int long short float double bool char const static unsigned signed struct sizeof true false NULL') },
  cpp: { id: 'cpp', name: 'C++', nil: 'nullptr', semi: true, paren: true, typed: true, types: Object.assign({ string: STR, auto: ANY }, CT), kw: words('if else while for do switch case default break continue return void int long short float double bool char const static unsigned signed struct class sizeof true false nullptr NULL auto string using namespace and or not new delete template') },
  rs: { id: 'rs', name: 'Rust', nil: 'None', semi: true, paren: false, typed: true, types: RTY, kw: words('if else while for in loop match fn let mut const static break continue return true false as use pub struct enum impl trait ref self unsafe where None Some') },
  js: { id: 'js', name: 'JavaScript', nil: 'null', semi: false, paren: true, typed: false, types: {}, kw: words('if else while for do switch case default break continue return function let const var of in new true false null undefined typeof class this delete') }
};
const TZH = { int: '整數', float: '小數', bool: '真假值', str: '文字', list: '清單', dict: '字典', tuple: '座標組', crop: '作物', dir: '方向', void: '沒有值', fn: '函式', nil: '空值' };
const RET = { move: BOOL, harvest: BOOL, can_harvest: BOOL, till: BOOL, plant: BOOL, water: BOOL, is_tilled: BOOL, get_water: FLT, measure: INT, get_crop: CROP, get_x: INT, get_y: INT, get_size: INT, get_item: INT, get_time: FLT, wait: VOID, spawn: BOOL, wait_all: VOID, get_idle: INT };
const isN = t => t.t === 'int' || t.t === 'float' || t.t === 'bool';

/* ---------- 斷詞 ---------- */
const OPS = ['===', '!==', '**=', '..=', '...', '=>', '->', '::', '..', '++', '--', '&&', '||', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '<<', '>>', '**'];
const hw = l => { const i = l.indexOf('//'); return i < 0 ? halfwidth(l) : halfwidth(l.slice(0, i)) + l.slice(i); };
function tokenize(src, d, at) {
  const lines = src.split('\n'), toks = []; let i = 0, line = 1, ls = 0, nl = true;
  const L = () => lines[line - 1] || '', last = () => toks[toks.length - 1];
  const err = o => { throw new LangError(Object.assign({ kind: 'syntax', line, col: i - ls, len: 1 }, o)); };
  const push = (t, v, s, o) => { toks.push(Object.assign({ t, v, line: at ? at.line : line, col: at ? at.col : s - ls, end: at ? at.end : i - ls, nl: at ? false : nl, sub: !!at }, o)); nl = false; };
  const bad = (title, msg, hint, to, len, ref) => err({ title, msg, hint, len, fix: to === null ? undefined : { type: 'replace', line, text: rep(L(), i - ls, i - ls + len, to).replace(/\s+$/, '') }, ref });
  while (i < src.length) {
    const c = src[i], s = i, two = src.substr(i, 2), three = src.substr(i, 3);
    if (c === '\n') { i++; line++; ls = i; nl = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (two === '//') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (two === '/*') { const e = src.indexOf('*/', i + 2); if (e < 0) err({ title: '註解沒有結束', msg: '/* 開頭的註解,要用 */ 結尾。', hint: '在註解的最後加上 */。', ref: 'comment' }); while (i < e + 2) { if (src[i] === '\n') { line++; ls = i + 1; nl = true; } i++; } continue; }
    if (isFW(c)) {
      const h = toHalf(c), sp = c === '\u3000';
      err({ title: sp ? '用了全形空白' : `「${c}」是全形符號`, msg: `程式碼只認得半形(英文)符號,這裡出現了${sp ? '全形空白' : `全形的「${c}」`}。`, hint: sp ? '把它刪掉,換成半形空白。' : `把輸入法切到英文,改打「${h}」。`, fix: { type: 'replace', line, text: hw(L()) }, ref: 'fullwidth' });
    }
    if (c === '#') {
      if (d.id === 'c' || d.id === 'cpp') {
        const m = /^#\s*(\w+)(.*)/.exec(src.slice(i).split('\n')[0]);
        if (m && m[1] === 'include') { while (i < src.length && src[i] !== '\n') i++; continue; }
        if (m && m[1] === 'define') err({ title: '不支援 #define', msg: '這裡沒有前置處理器。', hint: '改用常數,例如 const int N = 5;', ref: 'variable' });
      }
      bad('註解要用「//」', `「#」是 Python 的註解。${d.name} 的註解用兩條斜線。`, '把 # 改成 //。', '//', 1, 'comment');
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || '') && !(last() && !nl && last().end === i - ls && (last().t === 'name' || last().v === ')' || last().v === ']')))) {
      const afterDot = last() && last().v === '.' && !nl, m = (afterDot ? /^\d+/ : /^(\d[\d_]*)?(\.(?!\.)(?![\p{L}_])\d*)?([eE][+-]?\d+)?/u).exec(src.slice(i, i + 60))[0];
      i += m.length; const flt = /[.eE]/.test(m); let suf = '';
      if (/[\p{L}_]/u.test(src[i] || '')) {
        let j = i; while (/[\p{L}\p{N}_]/u.test(src[j] || '')) j++; suf = src.slice(i, j);
        const ok = d.id === 'rs' ? RTY[suf] && isN(RTY[suf]) : d.typed && /^(f|F|L|l|LL|u|U|UL)$/.test(suf);
        if (!ok) { const w = src.slice(s, j), w2 = suf + m; i = s; err({ title: '名字不能用數字開頭', msg: `「${w}」以數字開頭,會被當成寫壞的數字。`, hint: `把數字移到後面,例如「${w2}」。`, len: w.length, fix: { type: 'replace', line, text: rep(L(), s - ls, j - ls, w2) }, ref: 'variable' }); }
        i = j;
      }
      push('num', parseFloat(m.replace(/_/g, '')), s, { raw: m, ty: flt || /^(f|F|f32|f64)$/.test(suf) ? FLT : INT }); continue;
    }
    if (/[\p{L}_$]/u.test(c)) { while (/[\p{L}\p{N}_$]/u.test(src[i] || '')) i++; push('name', src.slice(s, i), s); continue; }
    if (c === '"' || c === "'" || c === '`') {
      if (c === '`' && d.id !== 'js') bad('看不懂「`」', '反引號只有 JavaScript 會用。', '文字用雙引號包起來。', '"', 1, 'string');
      let v = '', raw = ''; const sl = line, sc = ls; i++;
      while (i < src.length && src[i] !== c && (src[i] !== '\n' || c === '`')) {
        if (src[i] === '\\' && i + 1 < src.length && src[i + 1] !== '\n') { const n = src[i + 1]; v += n === 'n' ? '\n' : n === 't' ? '\t' : n === '0' ? '' : n; raw += src[i] + n; i += 2; }
        else { if (src[i] === '\n') { line++; ls = i + 1; } v += src[i]; raw += src[i++]; }
      }
      if (src[i] !== c) {
        line = sl; ls = sc; i = s; const txt = L(), tail = /[)\]}:;,\s]*$/.exec(txt)[0];
        err({ title: '字串少了結尾的引號', msg: `文字要用一對引號包起來,這裡只有開頭的 ${c}。`, hint: `在文字結尾補上 ${c}。`, fix: c === '`' ? undefined : { type: 'replace', line, text: ins(txt, Math.max(txt.length - tail.length, s - ls + 1), c) }, ref: 'string' });
      }
      i++;
      if (c === "'" && d.id !== 'js' && v.length !== 1) { const len = i - s, t2 = src.slice(s + 1, i - 1); i = s; bad('文字要用雙引號', `${d.name} 的單引號只能放一個字元,一段文字要用雙引號。`, '把單引號換成雙引號。', '"' + t2 + '"', len, 'string'); }
      const l2 = line, s2 = ls; line = sl; ls = sc; push(c === '`' ? 'tmpl' : 'str', v, s, { raw }); last().end = at ? at.end : sl === l2 ? i - ls : L().length; line = l2; ls = s2; continue;
    }
    const op = OPS.includes(three) ? three : OPS.includes(two) ? two : c;
    if ((op === '===' || op === '!==') && d.id !== 'js') bad(`${d.name} 沒有「${op}」`, '三個等號是 JavaScript 的寫法。', `改用「${op.slice(0, 2)}」。`, op.slice(0, 2), 3, 'compare');
    if (two === '=<') bad('「=<」的順序反了', '「小於或等於」要寫成 <=。', '把 =< 改成 <=。', '<=', 2, 'compare');
    if (two === '<>') bad('「<>」要寫成 !=', '用 != 表示「不等於」。', '把 <> 改成 !=。', '!=', 2, 'compare');
    if (op === '**' && d.id !== 'js') bad(`${d.name} 沒有「**」`, '次方要用函式計算。', d.id === 'rs' ? '寫成 2_i32.pow(3)。' : '寫成 pow(2, 3)。', null, 2, 'math');
    if ((op === '..' || op === '..=') && d.id !== 'rs') bad(`看不懂「${op}」`, `用 .. 表示範圍是 Rust 的寫法。`, '迴圈寫成 for (…; …; …)。', null, op.length, 'for');
    if (op.length === 1 && !'+-*/%=<>!&|^?:;,.(){}[]~'.includes(c)) bad(`看不懂「${c}」`, '這個符號在程式碼裡沒有意義。', '把它刪掉;如果是文字內容,請用雙引號包起來。', '', 1, 'whatcan');
    i += op.length; push('op', op, s);
  }
  i = src.length; push('eof', null, i, { nl: true });
  return { toks, lines };
}

/* ---------- 各語言內建方法(執行時) ---------- */
function* cb(I, f, args, line) {
  if (f instanceof Fn) return yield* I.invoke(f, args.slice(0, f.d.params.length), {}, line);
  throw new RT('這裡需要一個函式', '括號裡要放一個函式,告訴它每個東西要怎麼處理。', '例如 x => x * 2', 'list');
}
function* msort(I, l, less, line) { // 合併排序,比較方式由使用者的函式決定
  if (l.length < 2) return l; const m = l.length >> 1, a = yield* msort(I, l.slice(0, m), less, line), b = yield* msort(I, l.slice(m), less, line), r = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) { yield 0; const lt = yield* less(b[j], a[i]); r.push(lt ? b[j++] : a[i++]); }
  return r.concat(a.slice(i), b.slice(j));
}
const refill = (o, r) => { o.length = 0; for (const x of r) o.push(x); };
const full = o => { if (o.length > 100000) throw new RT('清單太長了', '清單最多放 100000 個東西。', '檢查是不是忘了清空。', 'list'); };
const some = (o, n) => { if (!o.length) throw new RT('清單是空的', `${n}() 要拿一個東西,但裡面什麼都沒有。`, '先檢查清單裡有沒有東西。', 'list'); };
const pushM = [1, 1, (o, [v]) => { full(o); o.push(v); return null; }], clear = [0, 0, o => { o.length = 0; return null; }], rev = [0, 0, o => { o.reverse(); return null; }], same = [0, 0, o => o];
const mapM = [1, 1, function* (o, [f], I, l) { const r = []; for (let i = 0; i < o.length; i++) { yield 0; r.push(yield* cb(I, f, [o[i], i, o], l)); } return r; }];
const filterM = [1, 1, function* (o, [f], I, l) { const r = []; for (let i = 0; i < o.length; i++) { yield 0; if (truthy(yield* cb(I, f, [o[i], i, o], l))) r.push(o[i]); } return r; }];
const eachM = [1, 1, function* (o, [f], I, l) { for (let i = 0; i < o.length; i++) { yield 0; yield* cb(I, f, [o[i], i, o], l); } return null; }];
const anyM = [1, 1, function* (o, [f], I, l) { for (let i = 0; i < o.length; i++) { yield 0; if (truthy(yield* cb(I, f, [o[i], i, o], l))) return true; } return false; }];
const allM = [1, 1, function* (o, [f], I, l) { for (let i = 0; i < o.length; i++) { yield 0; if (!truthy(yield* cb(I, f, [o[i], i, o], l))) return false; } return true; }];
const len = [0, 0, o => o.length], nokey = o => { for (const k in o) Object.setPrototypeOf(o[k], null); return Object.setPrototypeOf(o, null); };
LANGM.c = nokey({ list: {}, dict: {}, str: {}, num: {} });
LANGM.cpp = nokey({
  list: { push_back: pushM, emplace_back: pushM, pop_back: [0, 0, o => { some(o, 'pop_back'); o.pop(); return null; }], back: [0, 0, o => { some(o, 'back'); return o[o.length - 1]; }], front: [0, 0, o => { some(o, 'front'); return o[0]; }], size: len, empty: [0, 0, o => !o.length], clear, at: [1, 1, (o, [i]) => o[idx(o, i)]], resize: [1, 1, (o, [n]) => { n = needNum(n, 'resize'); while (o.length > n) o.pop(); while (o.length < n) { full(o); o.push(0); } return null; }] },
  dict: { count: [1, 1, (o, [k]) => o.has(k) ? 1 : 0], contains: [1, 1, (o, [k]) => o.has(k)], size: [0, 0, o => o.m.size], empty: [0, 0, o => !o.m.size], clear: [0, 0, o => { o.m.clear(); return null; }], erase: [1, 1, (o, [k]) => { o.del(k); return null; }], at: [1, 1, (o, [k], I) => I.item(o, k)] },
  str: { size: len, length: len, empty: [0, 0, o => !o], substr: [1, 2, (o, [a, n]) => o.substr(a, n)] }, num: {}
});
const opt = { unwrap: [0, 0, o => { if (o === null) throw new RT('對 None 呼叫了 unwrap()', 'unwrap() 會把值拿出來,但這裡沒有值。', '先檢查是不是 None。', 'list'); return o; }], unwrap_or: [1, 1, (o, [d]) => o === null ? d : o], is_none: [0, 0, o => o === null], is_some: [0, 0, o => o !== null], clone: [0, 0, o => deep(o)], copied: same, cloned: same };
const ord = { __proto__: null, Less: -1, Equal: 0, Greater: 1 };
const best = s => [0, 0, o => o.length ? Array.from(o).reduce((a, b) => cmp(b, a) * s > 0 ? b : a) : null];
LANGM.rs = nokey({
  list: Object.assign({ push: pushM, pop: [0, 0, o => o.length ? o.pop() : null], len, is_empty: [0, 0, o => !o.length], clear, reverse: rev, insert: [2, 2, (o, [i, v]) => { full(o); o.splice(needNum(i, 'insert'), 0, v); return null; }], remove: [1, 1, (o, [i]) => o.splice(idx(o, i), 1)[0]], contains: [1, 1, (o, [v]) => contains(o, v)], iter: same, into_iter: same, iter_mut: same, collect: same, to_vec: [0, 0, o => deep(o)],
    sort: [0, 0, o => { o.sort(cmp); return null; }], sort_by: [1, 1, function* (o, [f], I, l) { refill(o, yield* msort(I, Array.from(o), function* (a, b) { return (yield* cb(I, f, [a, b], l)) < 0; }, l)); return null; }], sort_by_key: [1, 1, function* (o, [f], I, l) { const k = []; for (const x of o) { yield 0; k.push([yield* cb(I, f, [x], l), x]); } refill(o, k.map((x, i) => [x, i]).sort((a, b) => cmp(a[0][0], b[0][0]) || a[1] - b[1]).map(x => x[0][1])); return null; }],
    enumerate: [0, 0, o => Array.from(o).map((x, i) => tup([i, x]))], rev: [0, 0, o => Array.from(o).reverse()], step_by: [1, 1, (o, [n]) => Array.from(o).filter((x, i) => i % n === 0)], skip: [1, 1, (o, [n]) => Array.from(o).slice(n)], take: [1, 1, (o, [n]) => Array.from(o).slice(0, n)], first: [0, 0, o => o.length ? o[0] : null], last: [0, 0, o => o.length ? o[o.length - 1] : null], max: best(1), min: best(-1), sum: [0, 0, o => o.reduce((a, b) => a + b, 0)], count: len,
    get: [1, 1, (o, [i]) => i >= 0 && i < o.length ? o[i] : null], swap: [2, 2, (o, [a, b]) => { a = idx(o, a); b = idx(o, b); [o[a], o[b]] = [o[b], o[a]]; return null; }], map: mapM, filter: filterM, for_each: eachM, any: anyM, all: allM }, opt),
  dict: Object.assign({ insert: [2, 2, (o, [k, v]) => { o.set(k, v); return null; }], get: [1, 1, (o, [k]) => o.has(k) ? o.get(k) : null], contains_key: [1, 1, (o, [k]) => o.has(k)], remove: [1, 1, (o, [k]) => { const v = o.has(k) ? o.get(k) : null; o.del(k); return v; }], len: [0, 0, o => o.m.size], is_empty: [0, 0, o => !o.m.size], keys: [0, 0, o => o.keys()], values: [0, 0, o => o.vals()], iter: [0, 0, o => o.items()], clear: [0, 0, o => { o.m.clear(); return null; }] }, opt),
  str: Object.assign({ len, is_empty: [0, 0, o => !o], to_string: same, as_str: same, to_uppercase: [0, 0, o => o.toUpperCase()], to_lowercase: [0, 0, o => o.toLowerCase()], trim: [0, 0, o => o.trim()], contains: [1, 1, (o, [s]) => contains(o, s)] }, opt),
  num: Object.assign({ abs: [0, 0, o => Math.abs(needNum(o, 'abs'))], max: [1, 1, (o, [b]) => Math.max(needNum(o, 'max'), needNum(b, 'max'))], min: [1, 1, (o, [b]) => Math.min(needNum(o, 'min'), needNum(b, 'min'))], pow: [1, 1, (o, [b]) => Math.pow(needNum(o, 'pow'), b)], sqrt: [0, 0, o => Math.sqrt(needNum(o, 'sqrt'))], floor: [0, 0, o => Math.floor(needNum(o, 'floor'))], ceil: [0, 0, o => Math.ceil(needNum(o, 'ceil'))], round: [0, 0, o => Math.round(needNum(o, 'round'))], to_string: [0, 0, o => show(o, 'rs')], cmp: [1, 1, (o, [b]) => Math.sign(cmp(o, b))], partial_cmp: [1, 1, (o, [b]) => Math.sign(cmp(o, b))], reverse: [0, 0, o => -o] }, opt)
});
LANGM.rs.num.powi = LANGM.rs.num.powf = LANGM.rs.num.pow; LANGM.rs.list.cmp = LANGM.rs.num.cmp; LANGM.rs.str.cmp = LANGM.rs.num.cmp;
LANGM.js = nokey({
  list: { push: pushM, pop: [0, 0, o => o.length ? o.pop() : null], shift: [0, 0, o => o.length ? o.shift() : null], unshift: [1, 1, (o, [v]) => { full(o); o.unshift(v); return o.length; }], indexOf: [1, 1, (o, [v]) => o.findIndex(x => eq(x, v))], includes: [1, 1, (o, [v]) => contains(o, v)], slice: [0, 2, (o, [a, b]) => o.slice(a === undefined ? 0 : a, b)], splice: [1, 2, (o, [i, n]) => o.splice(i, n === undefined ? o.length : n)], concat: [1, 1, (o, [v]) => o.concat(v)], join: [0, 1, (o, [s]) => o.map(x => show(x, 'js')).join(s === undefined ? ',' : s)], reverse: [0, 0, o => o.reverse()], fill: [1, 1, (o, [v]) => o.fill(v)], at: [1, 1, (o, [i]) => { const x = o[i < 0 ? i + o.length : i]; return x === undefined ? null : x; }], entries: [0, 0, o => o.map((x, i) => [i, x])],
    sort: [0, 1, function* (o, [f], I, l) { if (!f) { if (o.some(x => typeof x === 'number')) throw new RT('數字排序要說明怎麼比', 'JavaScript 的 sort() 預設把東西當成文字比較,10 會排在 9 前面。', '由小到大寫 .sort((a, b) => a - b),由大到小寫 .sort((a, b) => b - a)。', 'list'); o.sort((a, b) => { a = show(a, 'js'); b = show(b, 'js'); return a < b ? -1 : a > b ? 1 : 0; }); return o; } refill(o, yield* msort(I, Array.from(o), function* (a, b) { return (yield* cb(I, f, [a, b], l)) < 0; }, l)); return o; }],
    map: mapM, filter: filterM, forEach: eachM, some: anyM, every: allM, find: [1, 1, function* (o, [f], I, l) { for (const x of o) { yield 0; if (truthy(yield* cb(I, f, [x], l))) return x; } return null; }], reduce: [1, 2, function* (o, [f, a], I, l) { let i = 0; if (a === undefined) { some(o, 'reduce'); a = o[i++]; } for (; i < o.length; i++) { yield 0; a = yield* cb(I, f, [a, o[i], i, o], l); } return a; }] },
  dict: { get: [1, 1, (o, [k]) => o.has(k) ? o.get(k) : null], set: [2, 2, (o, [k, v]) => { o.set(k, v); return o; }], has: [1, 1, (o, [k]) => o.has(k)], delete: [1, 1, (o, [k]) => o.del(k)], clear: [0, 0, o => { o.m.clear(); return null; }], keys: [0, 0, o => o.keys()], values: [0, 0, o => o.vals()], entries: [0, 0, o => o.items().map(x => Array.from(x))] },
  str: { includes: [1, 1, (o, [s]) => contains(o, s)], toUpperCase: [0, 0, o => o.toUpperCase()], toLowerCase: [0, 0, o => o.toLowerCase()], split: [1, 1, (o, [s]) => o.split(s)], slice: [0, 2, (o, [a, b]) => o.slice(a || 0, b)], trim: [0, 0, o => o.trim()], indexOf: [1, 1, (o, [s]) => o.indexOf(s)] },
  num: { toFixed: [0, 1, (o, [n]) => needNum(o, 'toFixed').toFixed(n || 0)], toString: [0, 0, o => show(o, 'js')] }
});
const nf = (name, min, max, ex, f) => ({ name, min, max, ex, f });
const NF = { __proto__: null,
  floor: nf('floor', 1, 1, 'floor(3.7)', ([v]) => Math.floor(needNum(v, 'floor'))), ceil: nf('ceil', 1, 1, 'ceil(3.2)', ([v]) => Math.ceil(needNum(v, 'ceil'))), sqrt: nf('sqrt', 1, 1, 'sqrt(9)', ([v]) => Math.sqrt(needNum(v, 'sqrt'))), trunc: nf('trunc', 1, 1, 'trunc(3.7)', ([v]) => Math.trunc(needNum(v, 'trunc'))),
  pow: nf('pow', 2, 2, 'pow(2, 3)', ([a, b]) => Math.pow(needNum(a, 'pow'), needNum(b, 'pow'))), rand: nf('rand', 0, 0, 'rand() % 6', () => Math.floor(Math.random() * 32768)), srand: nf('srand', 1, 1, 'srand(1)', () => null), time: nf('time', 1, 1, 'time(NULL)', () => 0),
  size: nf('length', 1, 1, 'items.length', ([v]) => { if (v instanceof Dict) return v.m.size; if (typeof v === 'string' || Array.isArray(v)) return v.length; throw new RT(`這個值沒有 length`, v === null ? '這裡的值是空的。' : '只有清單和文字有 length。', '檢查這個變數裡裝的是什麼。', 'list'); }),
  blank: nf('Array', 1, 1, 'new Array(5)', ([n]) => Array.from({ length: Math.min(100000, needNum(n, 'Array')) }, () => null)), items: nf('entries', 1, 1, '', ([v]) => v instanceof Dict ? v.items() : v), keys: nf('Object.keys', 1, 1, 'Object.keys(data)', ([v]) => v instanceof Dict ? v.keys() : []), vals: nf('Object.values', 1, 1, 'Object.values(data)', ([v]) => v instanceof Dict ? v.vals() : []),
  sortv: nf('sort', 2, 2, '', ([v, d]) => { v.sort((a, b) => cmp(a, b) * d); return null; }), revv: nf('reverse', 1, 1, '', ([v]) => { v.reverse(); return null; })
};

/* ---------- 語法分析 ---------- */
class Parser {
  constructor(src, d, lib) {
    const r = tokenize(src, d); this.d = d; this.id = d.id; this.toks = r.toks; this.lines = r.lines; this.lib = lib; this.p = 0;
    this.fns = [this.frame(null, VOID)]; this.fns[0].locals = null; this.errs = []; this.late = []; this.lam = 0; this.hasDef = false; this.open = [];
  }
  frame(name, ret) { return { name, ret, scopes: [new Map()], used: new Set(), locals: new Set(), loop: 0, brk: 0, got: false }; }
  get f() { return this.fns[this.fns.length - 1]; }
  get cur() { return this.toks[this.p]; }
  get prev() { return this.toks[Math.max(0, this.p - 1)]; }
  peek(k = 1) { return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
  next() { const t = this.toks[this.p]; if (t.t !== 'eof') this.p++; return t; }
  is(v) { const t = this.cur; return (t.t === 'op' || t.t === 'name') && t.v === v; }
  eat(v) { return this.is(v) ? this.next() : null; }
  text(n) { return this.lines[n - 1] || ''; }
  show(t) { return t.t === 'eof' ? '結尾' : t.t === 'str' || t.t === 'tmpl' ? `"${t.v}"` : t.t === 'num' ? t.raw : String(t.v); }
  err(tok, o) { const e = new LangError(Object.assign({ kind: 'syntax', line: Math.min(tok.line, this.lines.length), col: tok.col, len: Math.max(1, (tok.end || 0) - tok.col) }, o)); if (tok.sub) e.fix = undefined; return e; }
  soft(tok, o) { this.errs.push(this.err(tok, o)); } // 不影響後續分析的錯誤,先收集起來
  fixIns(tok, at, s) { return { type: 'replace', line: tok.line, text: ins(this.text(tok.line), at, s) }; }
  fixRep(a, b, s) { return a.line === b.line ? { type: 'replace', line: a.line, text: rep(this.text(a.line), a.col, b.end, s).replace(/\s+$/, '') } : undefined; }
  node(k, tok, o) { return Object.assign({ k, line: tok.line, col: tok.col }, o); }
  py(name, args, tok, ty) { return this.node('Call', tok, { f: this.node('Py', tok, { name, nf: NF[name] }), args, kw: [], ty: ty || ANY }); }

  program() {
    const out = []; let thrown = null;
    try { while (this.cur.t !== 'eof') this.stmt(out); } catch (e) { if (!e.isLang) throw e; thrown = e; }
    if (!thrown) this.finish();
    const all = this.errs.concat(thrown || []); if (all.length) throw all.sort((a, b) => a.line - b.line || a.col - b.col)[0];
    const m = this.fns[0].scopes[0].get('main'), body = this.hoist(out);
    if (m && m.kind === 'fn' && this.id !== 'js' && !m.called) body.push(this.node('Expr', m.tok, { v: this.node('Call', m.tok, { f: this.node('Name', m.tok, { id: m.key }), args: [], kw: [] }) }));
    return { body, hasDef: this.hasDef, lang: this.id };
  }
  hoist(l) { const a = l.filter(s => s.k === 'Def'); a.forEach(s => s.hoist = true); return a.concat(l.filter(s => s.k !== 'Def')); }

  /* ---- 名字與作用範圍 ---- */
  push() { this.f.scopes.push(new Map()); }
  pop() { for (const e of this.f.scopes.pop().values()) this.f.used.delete(e.key); }
  declare(tok, ty, o = {}) {
    const n = tok.v, d = this.d;
    if (tok.t !== 'name') throw this.err(tok, { title: '這裡應該是變數名稱', msg: `「${this.show(tok)}」不能當變數的名字。`, hint: '名字用英文字母開頭,例如 count。', ref: 'variable' });
    if (this.lib.funcs[n] || this.lib.consts[n]) throw this.err(tok, { title: `「${n}」不能當名字`, msg: `${n} 已經是遊戲內建的${this.lib.funcs[n] ? '指令' : '名稱'},蓋掉它就不能用了。`, hint: `換一個名字,例如 my_${n.toLowerCase()}。`, ref: 'variable' });
    if (d.kw.has(n)) throw this.err(tok, { title: `「${n}」不能當名字`, msg: `${n} 是 ${d.name} 的關鍵字。`, hint: '換一個名字。', ref: 'variable' });
    const f = this.f, sc = f.scopes[f.scopes.length - 1], old = sc.get(n); let key = n;
    if (old) {
      if (this.id === 'rs' && o.kind !== 'fn' || o.proto || old.proto || (this.id === 'js' && o.kw && o.kw.v === 'var')) key = old.key;
      else this.soft(tok, { title: `「${n}」已經宣告過了`, msg: `第 ${old.tok.line} 行已經有 ${n} 了。同一個範圍裡,一個名字只能宣告一次。`, hint: o.kind === 'fn' ? '換一個函式名稱。' : `想改變它的值,直接寫 ${n} = 新的值${d.semi ? ';' : ''}`, fix: o.from && o.from.line === tok.line ? { type: 'replace', line: tok.line, text: rep(this.text(tok.line), o.from.col, tok.col, '') } : undefined, ref: 'variable' });
    } else for (let i = 2; f.used.has(key); i++) key = n + '#' + i;
    f.used.add(key); if (f.locals) f.locals.add(key);
    const e = Object.assign({ key, ty, tok, mut: true, kind: 'var' }, o); sc.set(n, e); (this.allNames = this.allNames || new Set()).add(n); return e;
  }
  lookup(n) {
    for (let i = this.fns.length - 1; i >= 0; i--) for (let s = this.fns[i].scopes.length - 1; s >= 0; s--) {
      const e = this.fns[i].scopes[s].get(n); if (e) { for (let j = i + 1; j < this.fns.length; j++) this.fns[j].used.add(e.key); return e; }
    }
    return null;
  }
  finish() { // 檢查先使用、後宣告的函式和全域變數
    const g = this.fns[0].scopes[0], d = this.d;
    for (const { n, tok } of this.late) {
      const e = g.get(tok.v);
      if (e && (e.kind === 'fn' || n.inFn)) { n.id = e.key; if (n.call) { e.called = true; this.sig(e, n.call, tok); } if (n.crew && e.kind === 'fn') this.crew(e, n.crew, tok); continue; }
      if (n.asg) {
        const ty = n.asg.ty, decl = this.id === 'js' ? 'let ' : this.id === 'rs' ? 'let mut ' : this.cty(ty) + ' ';
        this.errs.push(this.err(tok, { title: `「${tok.v}」還沒有宣告`, msg: `${d.name} 的變數第一次使用時要先宣告${d.id === 'c' || d.id === 'cpp' ? ',寫出它的型別' : ''}。`, hint: `第一次寫成 ${decl}${tok.v} = …${d.semi ? ';' : ''}`, fix: n.asg.plain ? this.fixIns(tok, tok.col, decl) : undefined, ref: 'variable' })); continue;
      }
      const gone = this.gone && this.gone.get(tok.v), all = [...Object.keys(this.lib.funcs), ...Object.keys(this.lib.consts), ...this.names(), ...Object.keys(this.builtins()), 'true', 'false', d.nil].filter(x => x !== tok.v);
      const alias = { __proto__: null, len: 1, range: 1 }[tok.v], s = !alias && (near(tok.v, all) || (NAME_ALIAS[tok.v.toLowerCase()] && this.lib.funcs[NAME_ALIAS[tok.v.toLowerCase()]] || this.lib.consts[NAME_ALIAS[tok.v.toLowerCase()]] ? NAME_ALIAS[tok.v.toLowerCase()] : null));
      if (tok.v === 'len') this.errs.push(this.err(tok, { title: `${d.name} 沒有 len()`, msg: '這是 Python 的寫法。', hint: d.id === 'c' ? 'C 的陣列不會記住長度,要自己用變數記下有幾個。' : `寫成 items.${{ cpp: 'size()', rs: 'len()', js: 'length' }[d.id]}`, ref: 'list' }));
      else if (gone && !s) this.errs.push(this.err(tok, { title: `這裡看不到「${tok.v}」`, msg: `它是在第 ${gone} 行的大括號裡宣告的,離開那對大括號就不存在了。`, hint: '把宣告移到大括號的外面。', ref: 'variable' }));
      else if (s && s !== tok.v) this.errs.push(this.err(tok, { title: `找不到「${tok.v}」`, msg: `沒有叫做「${tok.v}」的指令或變數${s.toLowerCase() === tok.v.toLowerCase() ? ',大小寫要完全一樣' : ''}。`, hint: `你是不是想寫 ${s}?`, fix: this.fixRep(tok, tok, s), ref: this.lib.funcs[s] || this.lib.consts[s] ? s : 'variable' }));
      else this.errs.push(this.err(tok, { title: `找不到「${tok.v}」`, msg: `沒有叫做「${tok.v}」的指令,也還沒有宣告這個變數。`, hint: n.call ? '檢查函式名稱有沒有拼錯,或到圖鑑查正確的名字。' : `如果是變數,要先宣告;如果是文字,要用雙引號包起來。`, ref: 'variable' }));
    }
  }
  names() { const r = new Set(this.allNames || []); for (const s of this.fns[0].scopes) for (const k of s.keys()) r.add(k); return r; }
  cty(t) { const c = this.id === 'cpp'; return { int: 'int', float: 'double', bool: 'bool', str: c ? 'string' : 'const char*', crop: 'Crop', dir: 'Dir', list: c ? 'vector<' + (t.t === 'list' ? this.cty(t.of || INT) : '') + '>' : 'int' }[t.t] || (c ? 'auto' : 'int'); }
  tname(t) { return (this.id === 'rs' ? { int: 'i32', float: 'f64', bool: 'bool', str: 'String', crop: 'Crop', dir: 'Dir' } : { int: 'int', float: 'double', bool: 'bool', str: this.id === 'cpp' ? 'string' : 'char*', crop: 'Crop', dir: 'Dir' })[t.t] || ''; }

  /* ---- 型別 ---- */
  coerce(e, ty, tok, what) {
    const a = (e.ty || ANY).t, b = ty.t, d = this.d; if (!d.typed || a === 'any' || b === 'any' || a === 'nil') return e;
    if (a === b) return e;
    if (isN(e.ty) && isN(ty)) {
      if (d.id !== 'rs') return b === 'int' && a === 'float' ? this.node('Cast', e, { v: e, to: 'int', ty: INT }) : b === 'bool' ? this.node('Cast', e, { v: e, to: 'bool', ty: BOOL }) : b === 'int' && a === 'bool' ? this.node('Cast', e, { v: e, to: 'int', ty: INT }) : e;
      const lit = e.k === 'Num' && a === 'int' && b === 'float', l = e.tok;
      this.soft(tok, { title: `型別不合:需要 ${this.tname(ty)},這裡是 ${this.tname(e.ty)}`, msg: `Rust 不會自動轉換數字的型別。${what || ''}`, hint: lit ? `小數要寫出小數點,例如 ${e.v}.0` : b === 'bool' ? '用比較產生真假值,例如 x != 0。' : `在後面加上 as ${this.tname(ty)}。`, fix: lit && l ? this.fixRep(l, l, e.v + '.0') : undefined, ref: 'types' }); return e;
    }
    this.soft(tok, { title: `型別不合:需要${TZH[b] || b},這裡是${TZH[a] || a}`, msg: what || `${d.name} 的每個變數只能放一種東西。`, hint: a === 'void' ? '這個函式沒有回傳值,不能拿來用。' : b === 'str' ? '文字要用雙引號包起來。' : '檢查型別有沒有寫錯,或換一個值。', ref: 'types' });
    return e;
  }
  isType() {
    const t = this.cur, d = this.d; if (t.t !== 'name' || this.id === 'js' || this.id === 'rs') return false;
    if (d.types[t.v] && Object.prototype.hasOwnProperty.call(d.types, t.v)) return true;
    if (['const', 'static', 'unsigned', 'signed'].includes(t.v)) return true;
    const n = t.v === 'std' && this.peek().v === '::' ? this.peek(2).v : t.v;
    return this.id === 'cpp' && (['vector', 'map', 'unordered_map', 'pair', 'tuple', 'function', 'array', 'set'].includes(n) && this.peek(n === t.v ? 1 : 3).v === '<' || (n !== t.v && n === 'string'));
  }
  gt() { const t = this.cur; if (t.v === '>>') { t.v = '>'; t.col++; return t; } if (!this.eat('>')) throw this.err(t, { title: '少了「>」', msg: '尖括號要成對,例如 vector<int>。', hint: '在型別後面補上 >。', ref: 'types' }); }
  type() {
    const t = this.cur, d = this.d;
    if (this.id === 'rs') {
      if (this.eat('&')) { const m = this.eat('mut'), x = this.type(); return m && isN(x) ? T('any', { refnum: true }) : x; }
      if (this.eat('(')) { const els = []; while (!this.is(')')) { els.push(this.type()); if (!this.eat(',')) break; } this.close(t, ')'); return els.length ? T('tuple', { els }) : VOID; }
      if (this.eat('[')) { const of = this.type(); if (this.eat(';')) this.expr(); this.close(t, ']'); return listOf(of); }
      if (this.eat('impl')) return this.type();
      if (this.is('fn') || this.is('Fn') || this.is('FnMut')) { this.next(); const o = this.cur; if (this.eat('(')) { while (!this.is(')') && this.cur.t !== 'eof') { this.type(); if (!this.eat(',')) break; } this.close(o, ')'); } if (this.eat('->')) this.type(); return ANY; }
      if (t.t === 'name') {
        this.next();
        if (['Vec', 'Option', 'HashMap', 'Box'].includes(t.v)) { const a = []; if (this.eat('<')) { do a.push(this.type()); while (this.eat(',')); this.gt(); } return t.v === 'Vec' ? listOf(a[0] || ANY) : t.v === 'HashMap' ? T('dict', { key: a[0] || ANY, of: a[1] || ANY }) : a[0] || ANY; }
        if (Object.prototype.hasOwnProperty.call(RTY, t.v)) return RTY[t.v];
      }
    } else {
      while (this.is('const') || this.is('static') || this.is('unsigned') || this.is('signed')) { const q = this.next(); if ((q.v === 'unsigned' || q.v === 'signed') && !this.d.types[this.cur.v]) return INT; }
      if (this.is('std') && this.peek().v === '::') { this.next(); this.next(); }
      const b = this.next();
      if (b.t === 'name' && this.id === 'cpp' && this.is('<')) {
        this.next(); const a = [], fn = b.v === 'function';
        if (fn) { let n = 1; while (n && this.cur.t !== 'eof') { const x = this.next(); if (x.v === '<') n++; if (x.v === '>') n--; } return this.eat('&'), ANY; }
        do a.push(this.type()); while (this.eat(',') && !(b.v === 'array' && this.cur.t === 'num' && this.next())); this.gt(); const ref = this.eat('&');
        if (b.v === 'set') throw this.err(b, { title: '不支援 set', msg: '', hint: '改用 vector 或 map。', ref: 'list' });
        return b.v === 'vector' || b.v === 'array' ? T('list', { of: a[0], vec: !ref }) : b.v === 'pair' || b.v === 'tuple' ? T('tuple', { els: a }) : T('dict', { key: a[0], of: a[1] || ANY });
      }
      if (b.t === 'name' && Object.prototype.hasOwnProperty.call(d.types, b.v)) {
        let ty = d.types[b.v]; while (['long', 'int', 'double', 'short'].includes(this.cur.v) && ['long', 'short', 'int'].includes(b.v)) ty = d.types[this.next().v];
        if (this.is('*')) { if (b.v !== 'char') throw this.err(this.cur, { title: '不支援指標', msg: '這個遊戲的 C 沒有指標,變數直接存值。', hint: '把 * 拿掉。想傳一串東西,用陣列。', fix: this.fixRep(this.cur, this.cur, ''), ref: 'whatcan' }); this.next(); }
        if (this.is('&')) { const a = this.next(); if (isN(ty)) throw this.err(a, { title: '不支援數字的參考', msg: `把數字用 ${b.v}& 傳進函式這個功能還沒有。`, hint: '改用 return 把結果傳回去。', fix: this.fixRep(a, a, ''), ref: 'def' }); }
        return ty;
      }
    }
    const s = t.t === 'name' && near(t.v, Object.keys(d.types).concat(this.id === 'rs' ? ['Vec', 'Option'] : this.id === 'cpp' ? ['vector'] : [])), al = { __proto__: null, int: 'i32', float: 'f64', double: 'f64', string: 'String', long: 'i64', number: 'f64' }[t.v], to = this.id === 'rs' && al || s;
    throw this.err(t, { title: t.t === 'name' ? `不認得型別「${t.v}」` : '這裡應該是型別', msg: `${d.name} 常用的型別有 ${this.id === 'rs' ? 'i32(整數)、f64(小數)、bool、String、Crop、Dir' : 'int(整數)、double(小數)、bool、Crop、Dir'}。`, hint: to ? `你是不是想寫 ${to}?` : '檢查型別有沒有拼錯。', fix: to ? this.fixRep(t, t, to) : undefined, ref: 'types' });
  }

  /* ---- 其他語言的寫法混進來時的提示 ---- */
  foreign(t) {
    const v = t.v, id = this.id, d = this.d, n = this.peek(); if (this.lookup(v)) return;
    const go = (title, msg, hint, to, end, ref) => { throw this.err(t, { title, msg, hint, fix: to === null ? undefined : this.fixRep(t, end || t, to), ref }); };
    if (['elif', 'elseif', 'elsif'].includes(v)) go(`「${v}」要寫成 else if`, `${d.name} 用兩個字 else if 表示「不然,如果」。`, '改成 else if。', 'else if', null, 'if');
    const fw = { c: 'void', cpp: 'void', rs: 'fn', js: 'function' }[id];
    if (['def', 'fn', 'function', 'func', 'fun'].includes(v) && v !== fw && n.t === 'name') go(`建立函式不是用「${v}」`, `${d.name} 的函式用 ${fw} 開頭。`, `寫成 ${fw} ${n.v}(…) { … }`, fw, null, 'def');
    if (v === 'pass') go('不需要 pass', `${d.name} 的大括號裡可以是空的。`, '刪掉這一行。', '', this.peek().v === ';' ? this.peek() : t, 'indent');
    if (['loop', 'repeat', 'forever'].includes(v) && id !== 'rs' && (n.v === '{' || n.v === ':')) go(`${d.name} 沒有「${v}」`, '想一直重複,用條件永遠成立的 while。', '寫成 while (true) { … }', 'while (true)', null, 'while');
    if (n.t === 'name' && ((id === 'c' || id === 'cpp') && ['let', 'var'].includes(v))) { const m = n.v === 'mut' ? this.peek(2) : n, e = this.toks[this.toks.indexOf(m) + 2], ty = e && e.t === 'num' ? this.cty(e.ty) : e && e.t === 'str' ? this.cty(STR) : e && (e.v === 'true' || e.v === 'false') ? 'bool' : id === 'cpp' ? 'auto' : 'int'; go(`${d.name} 宣告變數要寫型別`, `「${v}」是其他語言的寫法。`, `寫成 ${ty} ${m.v} = …;`, ty + ' ' + m.v, m, 'variable'); }
    if (id === 'rs' && v === 'var' && n.t === 'name') go('宣告變數要用 let', '「var」是 JavaScript 的寫法。', `寫成 let mut ${n.v} = …;`, 'let mut', null, 'variable');
    if ((id === 'rs' || id === 'js') && n.t === 'name' && ['int', 'float', 'double', 'bool', 'char', 'string', 'auto', 'long', 'String', 'i32', 'f64', 'Crop', 'Dir', 'number'].includes(v)) { const to = this.peek(2).v === '(' ? (id === 'rs' ? 'fn' : 'function') : id === 'rs' ? 'let mut' : 'let'; go(to === 'fn' || to === 'function' ? `建立函式要用 ${to}` : `宣告變數要用 ${to}`, `把型別寫在最前面,是 C 的寫法。`, `把「${v}」換成 ${to}。`, to, null, to === 'fn' || to === 'function' ? 'def' : 'variable'); }
    if (['import', 'from', 'class', 'struct', 'enum', 'impl', 'trait', 'template', 'typedef', 'try', 'throw', 'async', 'goto', 'interface', 'export', 'mod', 'public', 'private', 'with', 'nonlocal', 'assert', 'package', 'scanf', 'cin'].includes(v) && (n.t === 'name' || n.t === 'str' || ['{', '<', '(', '>>'].includes(n.v)) && (n.v !== '(' || ['scanf', 'assert'].includes(v))) go(`不支援「${v}」`, ['import', 'from', 'package', 'mod', 'export'].includes(v) ? '這個遊戲不需要匯入任何東西,所有指令都能直接使用。' : ['scanf', 'cin'].includes(v) ? '遊戲裡沒有鍵盤輸入。' : '這是簡化過的語言,沒有這個功能。', '刪掉這一行,或換個寫法。', null, null, 'whatcan');
    if (v === 'global') go('不需要 global', `${d.name} 的函式可以直接使用外面的變數。`, '刪掉這一行。', '', n, 'def');
    if (['print', 'println', 'printf', 'cout', 'console', 'puts', 'echo', 'fmt', 'System'].includes(v) && !(id === 'c' && v === 'printf') && !(id === 'cpp' && (v === 'cout' || v === 'printf')) && !(id === 'js' && v === 'console') && !(id === 'rs' && ['print', 'println'].includes(v) && n.v === '!')) this.printErr(t);
  }
  printErr(t) {
    const id = this.id, want = { c: 'printf("%d\\n", n);', cpp: 'cout << n << endl;', rs: 'println!("{}", n);', js: 'console.log(n);' }[id]; let p = this.p + 1, fix;
    while (this.toks[p].v === '.' || this.toks[p].v === 'log' || this.toks[p].v === '!' || this.toks[p].v === 'println') p++;
    if (this.toks[p].v === '(') {
      const parts = [[]]; let n = 1, k = p + 1; for (; k < this.toks.length && n; k++) { const x = this.toks[k]; if (x.t === 'eof' || x.line !== t.line) break; if (['(', '[', '{'].includes(x.v)) n++; if ([')', ']', '}'].includes(x.v) && --n === 0) break; if (n === 1 && x.v === ',') parts.push([]); else parts[parts.length - 1].push(x); }
      const raw = parts.filter(x => x.length).map(x => this.text(t.line).slice(x[0].col, x[x.length - 1].end)), isS = r => /^"/.test(r);
      if (n === 0) {
        if (raw.length > 1 && /^"(\{[^}]*\}|%\w|\\n|\s)*"$/.test(raw[0])) raw.shift();
        const lone = raw.length === 1 && isS(raw[0]) && !/[%{]/.test(raw[0]);
        const s = id === 'js' ? `console.log(${raw.join(', ')})` : id === 'cpp' ? `cout << ${raw.length ? raw.join(' << " " << ') + ' << ' : ''}endl` : id === 'rs' ? (lone ? `println!(${raw[0]})` : `println!("${raw.map(() => '{}').join(' ')}"${raw.map(r => ', ' + r).join('')})`) : (lone ? `printf(${raw[0].slice(0, -1)}\\n")` : `printf("${raw.map(r => isS(r) ? '%s' : '%d').join(' ')}\\n"${raw.map(r => ', ' + r).join('')})`);
        if (!raw.some(r => isS(r) && /[%{]/.test(r))) fix = this.fixRep(t, this.toks[k], s);
      }
    }
    throw this.err(t, { title: `${this.d.name} 印出文字的寫法不一樣`, msg: `「${t.v}」不是 ${this.d.name} 印出內容的方式。`, hint: `寫成 ${want}`, fix, ref: 'print' });
  }

  /* ---- 敘述 ---- */
  stmt(out) {
    const t = this.cur, v = t.v, id = this.id, d = this.d;
    if (t.t === 'op') {
      if (v === ';') { this.next(); return; }
      if (v === '{') { out.push(...this.block(t)); return; }
      if (v === '}') this.stray();
    }
    if (t.t === 'name') {
      this.foreign(t);
      if (v === 'if') return void out.push(this.ifStmt());
      if (v === 'while') { this.next(); const c = this.cond(t); return void out.push(this.node('While', t, { test: c, body: this.loop(t) })); }
      if (v === 'for') return void out.push(this.forStmt());
      if (v === 'else' || v === 'case' && id !== 'rs' || v === 'default' && id !== 'rs' && this.peek().v === ':') throw this.err(t, v === 'else' ? { title: '「else」找不到對應的 if', msg: 'else 必須緊接在 if 的右大括號後面。', hint: '檢查上面的大括號有沒有成對。', ref: 'if' } : { title: `「${v}」只能放在 switch 裡面`, msg: '', hint: '檢查大括號有沒有成對。', ref: 'switch' });
      if (v === 'do' && id !== 'rs') {
        this.next(); const body = this.loop(t), w = this.cur; if (!this.eat('while')) throw this.err(w, { title: 'do 後面少了 while', msg: 'do { … } 的後面要接 while (條件);', hint: '在右大括號後面加上 while (條件);', ref: 'while' });
        const test = this.cond(w); this.end(w); return void out.push(this.node('DoWhile', t, { body, test, tline: w.line }));
      }
      if (v === 'switch' && id !== 'rs') return void out.push(this.switchStmt());
      if (v === 'break' || v === 'continue') {
        this.next(); if (v === 'break' ? !this.f.brk : !this.f.loop) throw this.err(t, { title: `${v} 只能放在迴圈裡`, msg: `${v} 是用來${v === 'break' ? '跳出' : '跳到下一圈'}迴圈的。`, hint: '檢查大括號,確定它在迴圈裡面。', ref: 'break' });
        this.end(t); return void out.push(this.node(v === 'break' ? 'Break' : 'Continue', t));
      }
      if (v === 'return') return void out.push(this.ret());
      if (id === 'rs') {
        if (v === 'loop') { this.next(); return void out.push(this.node('While', t, { test: this.node('Const', t, { v: true }), body: this.loop(t) })); }
        if (v === 'let' || v === 'const' || v === 'static') return void this.letRs(out);
        if (v === 'fn' || v === 'pub') { this.eat('pub'); return void out.push(this.fnRs()); }
        if (v === 'match') return void out.push(this.match(false));
        if (v === 'use') { while (this.cur.t !== 'eof' && !this.is(';') && this.peek().line === t.line) this.next(); this.next(); if (this.prev.v !== ';') this.eat(';'); return; }
        if (v === 'mut') throw this.err(t, { title: '「mut」前面少了 let', msg: 'mut 要和 let 一起使用。', hint: '寫成 let mut …', fix: this.fixIns(t, t.col, 'let '), ref: 'variable' });
      }
      if (id === 'js') {
        if (v === 'let' || v === 'const' || v === 'var') return void this.letJs(out);
        if (v === 'function' && this.peek().t === 'name') return void out.push(this.fnJs(true));
      }
      if (id === 'cpp' && v === 'using') { while (!this.is(';') && this.cur.t !== 'eof' && this.peek().line === t.line) this.next(); this.next(); if (this.prev.v !== ';') this.end(t); return; }
      if (this.isType()) return void this.declC(out);
      const n = this.peek();
      if ((id === 'c' || id === 'cpp') && n.t === 'name' && !this.lookup(v) && !this.lib.funcs[v] && ['=', ';', '(', '['].includes(this.peek(2).v)) this.type(); // 不認得的型別:由 type() 說明
      if ((id === 'c' || id === 'cpp') && n.v === '(' && !this.lookup(v) && !this.lib.funcs[v]) { const c = this.match2(this.p + 1); if (c && this.toks[c + 1] && this.toks[c + 1].v === '{') throw this.err(t, { title: `函式「${v}」前面少了回傳型別`, msg: `${d.name} 的函式要先說明會回傳什麼。不回傳東西就寫 void。`, hint: `寫成 void ${v}(…)`, fix: this.fixIns(t, t.col, 'void '), ref: 'def' }); }
    }
    this.simple(out, true);
  }
  match2(p) { let n = 0; for (let k = p; k < this.toks.length; k++) { const v = this.toks[k].t === 'op' && this.toks[k].v; if (v === '(') n++; else if (v === ')' && --n === 0) return k; else if (v === ';' || v === '{') return 0; } return 0; }
  stray() {
    const t = this.cur, b = this.bare;
    if (b) throw this.err(b.at, { title: `${b.head.v} 少了左大括號「{」`, msg: `第 ${t.line} 行有右大括號,但前面沒有打開它的左大括號。`, hint: `在第 ${b.at.line} 行的結尾加上「{」。`, fix: this.fixIns(b.at, b.at.end, ' {'), ref: 'indent' });
    throw this.err(t, { title: '多了一個「}」', msg: '前面沒有對應的左大括號。', hint: '刪掉它,或檢查前面是不是漏了「{」。', fix: this.fixRep(t, t, ''), ref: 'indent' });
  }
  simple(out, semi) {
    const t = this.cur, d = this.d, id = this.id;
    if (id === 'cpp' && (t.v === 'cout' || (t.v === 'std' && this.peek().v === '::' && this.peek(2).v === 'cout')) && !this.lookup('cout')) { out.push(this.cout()); return semi && this.end(t); }
    const e = this.expr(), c = this.cur;
    if (c.t === 'op' && /^(=|\+=|-=|\*=|\/=|%=|\*\*=)$/.test(c.v)) {
      this.next(); if (this.is(';') || this.cur.t === 'eof' || (this.cur.nl && !d.typed)) throw this.err(c, { title: '等號右邊是空的', msg: '要告訴變數存什麼進去。', hint: `例如 ${e.nm || 'x'} = 0${d.semi ? ';' : ''}`, ref: 'variable' });
      if (c.v === '=') {
        const ts = [e]; let v = this.expr(); while (this.is('=') && id !== 'rs') { this.next(); ts.push(v); v = this.expr(); }
        ts.forEach(x => this.target(x, c, v, t)); if (e.ty && e.k !== 'Tuple' && e.k !== 'List') v = this.coerce(v, e.ty, v.tok || c);
        if (v.ty && v.ty.vec) v = this.node('Copy', v, { v, ty: v.ty }); out.push(this.node('Assign', t, { targets: ts, v }));
      } else {
        const v = this.expr(); this.target(e, c, v, t); const b = this.arith(c, c.v.slice(0, -1), e, v); let x = this.coerce(b, e.ty || ANY, c), n = this.node('Aug', t, { target: e, op: b.op, v: b.b });
        if (x !== b) n = this.node('Assign', t, { targets: [e], v: x }); out.push(n); // int += 小數:要取整,改成一般設定
      }
      return semi && this.end(t);
    }
    if (e.k === 'Incr') { out.push(this.node('Aug', t, { target: e.target, op: '+', v: this.node('Num', t, { v: e.d }) })); return semi && this.end(t); }
    if (e.k === 'Compare' && /^={2,3}$/.test(e.src) && (this.is(';') || c.nl) && !(id === 'rs' && this.is('}'))) { const q = this.toks.slice(0, this.p).filter(x => x.t === 'op' && x.v === e.src).pop(); throw this.err(q, { title: '設定變數只要一個等號', msg: `${e.src} 是用來比較兩邊是否相同,這一行單獨寫並不會做任何事。`, hint: `想存值請把 ${e.src} 改成 =。`, fix: this.fixRep(q, q, '='), ref: 'variable' }); }
    const n = this.node('Expr', t, { v: e }); out.push(n);
    if (semi) { if (id === 'rs' && this.is('}')) n.tail = true; else { this.end(t); n.semi = this.prev; } } else if (id === 'rs') n.tail = true;
  }
  target(e, eq, v, first) {
    const d = this.d;
    if (e.k === 'Name' && e.lib) throw this.err(first, { title: `「${e.nm}」不能當名字`, msg: `${e.nm} 已經是遊戲內建的名稱,不能改變它。`, hint: `換一個名字,例如 my_${e.nm.toLowerCase()}。`, ref: 'variable' });
    if (e.k === 'Name') {
      const s = e.e; if (!s) { e.asg = { ty: v.ty || ANY, plain: eq.v === '=' }; return; }
      if (s.kind === 'fn') throw this.err(first, { title: `「${e.nm}」是函式,不能存值`, msg: '', hint: '換一個變數名稱。', ref: 'variable' });
      if (!s.mut && !(this.id === 'rs' && !s.init && eq.v === '=')) this.immut(e, first);
      return;
    }
    if (e.k === 'Index' || e.k === 'Soft') { if (e.k === 'Soft') { e.k = 'Index'; e.soft = true; } let b = e.o; while (b.k === 'Index' || b.k === 'Soft') b = b.o; if (this.id === 'rs' && b.k === 'Name' && b.e && !b.e.mut) this.immut(b, first); return; }
    if ((e.k === 'Tuple' && this.id === 'rs') || (e.k === 'List' && this.id === 'js')) { e.els.forEach(x => this.target(x, eq, { ty: ANY }, first)); return; }
    throw this.err(eq, { title: '等號左邊要是變數', msg: '等號的意思是「把右邊的值存進左邊的變數」,左邊不能是計算式或指令。', hint: e.k === 'Compare' || e.k === 'Bool' ? '想比較請用 ==,並寫在 if 或 while 裡面。' : '把變數名稱放在左邊。', ref: 'variable' });
  }
  immut(e, tok) {
    const s = e.e, rs = this.id === 'rs', k = s.kw, param = s.param;
    this.soft(tok, { title: `「${e.nm}」不能改變`, msg: rs ? `Rust 的變數預設不能改變。第 ${s.tok.line} 行宣告 ${e.nm} 時沒有加 mut。` : `第 ${s.tok.line} 行用 const 宣告了 ${e.nm},它的值就固定了。`, hint: rs ? `在第 ${s.tok.line} 行的名字前面加上 mut。` : this.id === 'js' ? '把 const 改成 let。' : '把 const 拿掉。', fix: s.tok.sub || (k && k.v === 'const' && rs) ? undefined : rs ? this.fixIns(s.tok, s.tok.col, 'mut ') : k ? this.fixRep(k, k, this.id === 'js' ? 'let' : '') : undefined, ref: rs ? 'mut' : 'variable' }); void param; s.mut = true;
  }
  end(first) { // 敘述的結尾
    if (this.eat(';')) return; const c = this.cur, p = this.prev;
    if (c.nl || c.t === 'eof' || (c.t === 'op' && c.v === '}')) {
      if (!this.d.semi) return;
      throw this.err({ line: p.line, col: p.end, end: p.end + 1 }, { title: '這一行結尾少了分號「;」', msg: `${this.d.name} 用分號表示一句話結束了。`, hint: '在這一行的最後加上「;」。', fix: this.fixIns(p, p.end, ';'), ref: 'semi' });
    }
    throw this.leftover(first);
  }
  leftover(first) {
    const t = this.cur, p = this.prev, txt = this.text(t.line), d = this.d, s = d.semi ? ';' : '';
    if (first.t === 'name' && p === first && ['name', 'num', 'str'].includes(t.t)) {
      const k = near(first.v, ['while', 'for', 'if', 'else', 'return', 'break', 'switch', 'match', 'loop', 'let', 'const', 'function', 'fn'].filter(x => d.kw.has(x)));
      if (k && k !== first.v && !this.lib.funcs[first.v]) return this.err(first, { title: `「${first.v}」應該是 ${k}`, msg: `沒有「${first.v}」這個寫法,看起來是想寫 ${k}。`, hint: `改成 ${k}。`, fix: this.fixRep(first, first, k), ref: { while: 'while', for: 'for', if: 'if', else: 'if' }[k] || 'whatcan' });
      const rest = txt.slice(t.col).replace(/\s*;?\s*(\/\/.*)?$/, ''); return this.err(t, { title: '呼叫指令要加括號', msg: '指令後面的資料要放在 ( ) 裡面。', hint: `寫成 ${first.v}(${rest})${s}`, fix: { type: 'replace', line: t.line, text: txt.slice(0, first.col) + `${first.v}(${rest})${s}` }, ref: 'call' });
    }
    if (t.v === ')' || t.v === ']') return this.err(t, { title: `多了一個「${t.v}」`, msg: '前面沒有對應的左括號。', hint: '刪掉多出來的括號。', fix: this.fixRep(t, t, ''), ref: 'call' });
    if (t.v === ':') return this.err(t, { title: '這裡不需要冒號', msg: `${d.name} 用大括號 { } 表示範圍,不用冒號。`, hint: '刪掉冒號。', fix: this.fixRep(t, t, ''), ref: 'indent' });
    if (t.v === '{' && first.t === 'name') { const k = near(first.v, ['while', 'for', 'if', 'else', 'switch', 'match', 'loop'].filter(x => d.kw.has(x))); if (k && k !== first.v) return this.err(first, { title: `「${first.v}」應該是 ${k}`, msg: `沒有「${first.v}」這個寫法,看起來是想寫 ${k}。`, hint: `改成 ${k}。`, fix: this.fixRep(first, first, k), ref: 'whatcan' }); }
    if (t.t === 'name' && (p.v === ')' || p.t === 'num')) return this.err(t, { title: d.semi ? '兩句之間少了分號' : '兩句程式碼擠在同一行', msg: d.semi ? '每一句話的結尾都要有分號。' : '一行寫一句,或用分號隔開。', hint: `在「${this.show(t)}」前面加上「;」。`, fix: t.line === p.line ? this.fixIns(p, p.end, ';') : undefined, ref: 'semi' });
    return this.err(t, { title: `「${this.show(t)}」放在這裡看不懂`, msg: `「${this.show(p)}」和「${this.show(t)}」中間可能少了運算符號、逗號或括號。`, hint: '檢查這兩個東西中間是不是漏打了什麼。', ref: 'whatcan' });
  }
  cond(head) {
    const d = this.d, t = this.cur, ex = d.paren ? `${head.v} (can_harvest())` : `${head.v} can_harvest()`;
    const none = () => { throw this.err(head, { title: `${head.v} 後面少了條件`, msg: `${head.v} 要知道「什麼時候」才執行。`, hint: `例如寫成 ${ex} { … }`, ref: head.v === 'while' ? 'while' : 'if' }); };
    let e;
    if (d.paren) {
      if (t.v === '{' || t.v === ':' || t.t === 'eof') none();
      const whole = this.is('(') && (() => { const c = this.match2(this.p), n = c && this.toks[c + 1]; return !n || !['&&', '||', '==', '!=', '<', '>', '<=', '>=', 'and', 'or', '+', '-', '*', '/', '%'].includes(n.v); })();
      if (!whole) { // 條件沒有整個包在小括號裡
        let k = this.p; while (this.toks[k].t !== 'eof' && this.toks[k].line === t.line && this.toks[k].v !== '{' && this.toks[k].v !== ':' && this.toks[k].v !== ';') k++; const l = this.toks[k - 1], txt = this.text(t.line);
        throw this.err(t, { title: '條件要放在小括號裡', msg: `${d.name} 的 ${head.v} 後面要用 ( ) 把整個條件包起來。`, hint: `寫成 ${head.v} (條件) { … }`, fix: l && l.line === t.line ? { type: 'replace', line: t.line, text: ins(ins(txt, l.end, ')'), t.col, '(') } : undefined, ref: head.v === 'while' ? 'while' : 'if' });
      }
      const o = this.next(); if (this.is(')')) none(); e = this.expr(); this.eqq(); this.close(o, ')');
    } else { if (t.v === '{' || t.v === ':' || t.t === 'eof') none(); this.nob = (this.nob || 0) + 1; e = this.expr(); this.nob--; this.eqq(); }
    if (this.id === 'rs' && e.ty && !['bool', 'any'].includes(e.ty.t)) this.soft(e.tok || t, { title: '條件必須是真假值', msg: `Rust 的條件只能是 true 或 false,這裡是${TZH[e.ty.t] || '別的東西'}。`, hint: '用比較產生真假值,例如 n > 0。', ref: 'if' });
    return e;
  }
  eqq() { const t = this.cur; if (t.t === 'op' && t.v === '=') throw this.err(t, { title: '比較要用兩個等號「==」', msg: '一個 = 是「把右邊存進左邊」;要問「兩邊一樣嗎?」得用 ==。', hint: '把 = 改成 ==。', fix: this.fixRep(t, t, '=='), ref: 'compare' }); }
  loop(head) { const f = this.f; f.loop++; f.brk++; const b = this.body(head); f.loop--; f.brk--; return b; }
  body(head) {
    const t = this.cur, p = this.prev, d = this.d;
    if (t.v === '{') return this.block(head);
    if (t.v === ':') throw this.err(t, { title: '用大括號,不是冒號', msg: `冒號加縮排是 Python 的寫法。${d.name} 用 { } 包住一組程式碼。`, hint: '把冒號換成「{」,並在最後加上「}」。', fix: this.fixRep(t, t, this.text(t.line)[t.col - 1] === ' ' ? '{' : ' {'), ref: 'indent' });
    if (t.v === ';' && head.v !== 'do') throw this.err(t, { title: '這裡多了一個分號', msg: `分號讓 ${head.v} 提早結束,後面的程式碼就不歸它管了。`, hint: '刪掉這個分號。', fix: this.fixRep(t, t, ''), ref: 'semi' });
    if (!d.paren || t.t === 'eof' || t.v === '}') throw this.err({ line: p.line, col: p.end, end: p.end + 1 }, { title: '這裡少了左大括號「{」', msg: `${head.v} 要做的事情,用 { } 包起來。`, hint: '在這一行的最後加上「{」,並在結束的地方加上「}」。', fix: this.fixIns(p, p.end, ' {'), ref: 'indent' });
    this.bare = { at: p, head }; this.push(); const out = []; this.stmt(out); this.pop(); if (this.bare && !this.is('}')) { if (out.length && out[0].line === p.line) this.bare = null; } return out;
  }
  block(head) {
    const o = this.next(), out = []; this.push();
    while (!this.is('}')) {
      if (this.cur.t === 'eof') {
        const s = this.sus || { o, head }, k = indentOf(this.text(s.o.line)).length; let at = this.lines.length; while (at > 1 && !this.lines[at - 1].trim()) at--; at++;
        if (this.sus) for (let i = s.o.line + 1; i <= this.lines.length; i++) if (this.lines[i - 1].trim() && indentOf(this.lines[i - 1]).length <= k) { at = i; break; }
        throw this.err(s.o, { title: '少了右大括號「}」', msg: `第 ${s.o.line} 行的「{」打開之後沒有關起來。大括號一定要成對出現。`, hint: at <= this.lines.length && this.sus ? `在第 ${at} 行前面加上「}」。` : '在結束的地方加上「}」。', fix: { type: 'insert', line: at, text: ' '.repeat(k) + '}' }, ref: 'indent' });
      }
      this.stmt(out);
    }
    const c = this.next(), ci = indentOf(this.text(c.line)).length; if (!this.sus && c.nl && c.line !== o.line && ci < indentOf(this.text(o.line)).length) this.sus = { o, head }; // 右大括號比左大括號更靠左:中間可能漏了一個
    for (const [n, e] of this.f.scopes[this.f.scopes.length - 1]) if (e.kind === 'var') { (this.gone = this.gone || new Map()).set(n, e.tok.line); }
    this.pop(); return this.hoist(out);
  }
  ifStmt() {
    const t = this.next(), test = this.cond(t), body = this.body(t); let orelse = [];
    if (this.cur.t === 'name' && ['elif', 'elsif', 'elseif'].includes(this.cur.v)) this.foreign(this.cur);
    if (this.is('else')) {
      const e = this.next();
      if (this.is('if')) orelse = [this.ifStmt()];
      else { if (!this.is('{') && this.id !== 'rs' && this.is('(') && this.match2(this.p) && this.toks[this.match2(this.p) + 1].v === '{') throw this.err(e, { title: 'else 後面不能寫條件', msg: 'else 代表「其他所有情況」,所以不用條件。', hint: '要加條件請用 else if。', fix: this.fixRep(e, e, 'else if'), ref: 'if' }); orelse = this.body(e); }
    }
    return this.node('If', t, { test, body, orelse });
  }
  ret() {
    const t = this.next(), f = this.f; if (this.fns.length === 1) throw this.err(t, { title: 'return 只能放在函式裡', msg: 'return 用來把結果交回給呼叫函式的地方。', hint: '想提早結束迴圈請用 break。', ref: 'def' });
    let v = null; if (!this.is(';') && !this.is('}') && this.cur.t !== 'eof' && !(this.id === 'js' && this.cur.nl)) {
      if (this.cur.nl && this.d.semi) this.end(t);
      v = this.expr(); f.got = true;
      if (f.ret && f.ret.t === 'void' && this.d.typed && f.name !== 'main') this.soft(t, { title: `${f.name || '這個函式'} 說好不回傳東西`, msg: this.id === 'rs' ? '函式的第一行沒有寫 -> 型別,代表不回傳值。' : '函式開頭寫了 void,代表不回傳值。', hint: this.id === 'rs' ? `在括號後面加上 -> ${this.tname(v.ty || INT) || 'i32'}。` : `把 void 改成 ${this.cty(v.ty || INT)}。`, ref: 'def' });
      else if (f.ret) v = this.coerce(v, f.ret, t, `這個函式說好要回傳${TZH[f.ret.t] || '別的東西'}。`);
    }
    if (!(this.id === 'rs' && this.is('}'))) this.end(t); return this.node('Return', t, { v });
  }
  switchStmt() {
    const t = this.next(), o = this.cur; if (!this.is('(')) this.cond(t); this.next(); const v = this.expr(); this.close(o, ')');
    if (!this.is('{')) this.body(t); const b = this.next(), cases = []; this.push(); this.f.brk++;
    while (!this.is('}')) {
      const c = this.cur; if (c.t === 'eof') throw this.err(b, { title: '少了右大括號「}」', msg: 'switch 的大括號沒有關起來。', hint: '在結束的地方加上「}」。', fix: { type: 'insert', line: this.lines.length + 1, text: indentOf(this.text(b.line)) + '}' }, ref: 'switch' });
      let x = null; if (this.eat('case')) { x = this.cond3(); } else if (!this.eat('default')) throw this.err(c, { title: 'switch 裡面要先寫 case', msg: '每一種情況用 case 值: 開頭,其他情況用 default:', hint: '例如 case 1:', ref: 'switch' });
      if (!this.eat(':')) throw this.err(this.prev, { title: 'case 後面少了冒號「:」', msg: 'case 的值後面要接冒號。', hint: '補上「:」。', fix: this.fixIns(this.prev, this.prev.end, ':'), ref: 'switch' });
      const body = []; while (!this.is('case') && !this.is('default') && !this.is('}') && this.cur.t !== 'eof') this.stmt(body); cases.push({ v: x, body, line: c.line });
    }
    this.next(); this.f.brk--; this.pop(); return this.node('Switch', t, { v, cases });
  }
  cond3() { const t = this.cur, neg = this.eat('-'), e = this.unary(); if (neg) return this.node('Num', t, { v: -e.v }); if (!['Num', 'Str', 'Const', 'Name'].includes(e.k)) throw this.err(t, { title: 'case 後面要是固定的值', msg: '', hint: '例如 case 1: 或 case Rice:', ref: 'switch' }); return e; }

  /* ---- for ---- */
  forStmt() {
    const t = this.next(), id = this.id, d = this.d, txt = this.text(t.line), py = /for\s+(\w+)\s+in\s+range\((?:(.+),\s*)?([^,]+)\)\s*[:{]?\s*$/.exec(txt.replace(/\/\/.*$/, ''));
    this.push();
    if (id === 'rs') {
      if (this.is('(') && this.toks.slice(this.p, this.p + 12).some(x => x.v === ';' && x.line === t.line)) throw this.err(this.cur, { title: 'for 的寫法不一樣', msg: 'Rust 的 for 不寫 (i = 0; i < 5; i++) 這種形式。', hint: '要重複 5 次,寫成 for i in 0..5 { … }', ref: 'for' });
      if (py) throw this.err(t, { title: 'Rust 用 .. 表示範圍', msg: 'range() 是 Python 的寫法。', hint: `寫成 for ${py[1]} in ${py[2] || 0}..${py[3]} { … }`, fix: { type: 'replace', line: t.line, text: txt.slice(0, t.col) + `for ${py[1]} in ${py[2] || 0}..${py[3]} {` }, ref: 'for' });
      const pat = this.pat(false, t); if (!this.eat('in')) throw this.err(this.cur.nl ? t : this.cur, { title: 'for 少了「in」', msg: 'for 的句型是 for i in 0..5 { … }', hint: '在變數後面加上 in。', fix: this.cur.t === 'num' ? this.fixIns(this.cur, this.cur.col, 'in ') : this.cur.v === '=' ? this.fixRep(this.cur, this.cur, 'in') : undefined, ref: 'for' });
      this.nob = (this.nob || 0) + 1; const it = this.expr(); this.nob--;
      if (it.k === 'Num') throw this.err(it.tok, { title: '數字不能直接拿來重複', msg: 'for 需要「一串東西」,單一個數字不行。', hint: `寫成 0..${it.v}`, fix: this.fixIns(it.tok, it.tok.col, '0..'), ref: 'for' });
      const n = this.bindPat(pat, this.elem(it.ty)), b = this.loop(t); this.pop(); return this.node('For', t, { target: n, iter: pat.els ? this.py('items', [it], t) : it, body: b });
    }
    if (!this.is('(')) {
      if (py && d.paren) { const lo = py[2] || '0', line = id === 'js' ? `for (let ${py[1]} = ${lo}; ${py[1]} < ${py[3]}; ${py[1]}++) {` : `for (int ${py[1]} = ${lo}; ${py[1]} < ${py[3]}; ${py[1]}++) {`; throw this.err(t, { title: `${d.name} 的 for 寫法不一樣`, msg: 'for … in range() 是 Python 的寫法。', hint: `寫成 ${line} … }`, fix: { type: 'replace', line: t.line, text: txt.slice(0, t.col) + line }, ref: 'for' }); }
      throw this.err(this.cur.nl ? t : this.cur, { title: 'for 後面要有小括號', msg: 'for 的三個部分要放在 ( ) 裡。', hint: `例如 for (${id === 'js' ? 'let' : 'int'} i = 0; i < 5; i++) { … }`, ref: 'for' });
    }
    const o = this.next(), init = []; let k = this.p, r = 0;
    for (let n = 1; this.toks[k].t !== 'eof' && n; k++) { const x = this.toks[k]; if (x.v === '(' || x.v === '[' || x.v === '{') n++; if (x.v === ')' || x.v === ']' || x.v === '}') n--; if (n === 1 && x.v === ';') break; if (n === 1 && (id === 'cpp' ? x.v === ':' : id === 'js' && (x.v === 'of' || x.v === 'in'))) { r = k; break; } }
    if (r) { // for (int x : items)、for (const x of items)
      let pat, ty = ANY, kw = null; const s = this.cur;
      if (id === 'js') { if (['let', 'const', 'var'].includes(s.v)) kw = this.next(); pat = this.pat(true, t); } else { ty = this.type(); this.eat('&'); pat = this.pat(true, t); }
      const c = this.next(); if (c.v === 'in') throw this.err(c, { title: '要用 of,不是 in', msg: 'JavaScript 的 in 拿到的是編號,of 拿到的才是裡面的東西。', hint: '把 in 改成 of。', fix: this.fixRep(c, c, 'of'), ref: 'for' });
      if (c.v !== ':' && c.v !== 'of') throw this.err(c, { title: `「${this.show(c)}」放在這裡看不懂`, msg: '', hint: '檢查 for 的寫法。', ref: 'for' });
      const it = this.expr(); this.close(o, ')'); const n = this.bindPat(pat, ty.t === 'any' ? this.elem(it.ty) : ty, { mut: !(kw && kw.v === 'const'), kw }), b = this.loop(t); this.pop();
      return this.node('For', t, { target: n, iter: pat.els || (it.ty && it.ty.t === 'dict') ? this.py('items', [it], t) : it, body: b });
    }
    const sep = w => { if (this.eat(';')) return; const c = this.cur; throw this.err(c, { title: 'for 的三個部分要用分號分開', msg: '順序是:起始;條件;每圈結束時做的事。', hint: `在${w}的後面放「;」。`, fix: c.v === ',' ? this.fixRep(c, c, ';') : undefined, ref: 'for' }); };
    if (!this.is(';')) { if (id === 'js' && ['let', 'const', 'var'].includes(this.cur.v)) this.letJs(init, true); else if (this.isType()) this.declC(init, true); else this.simple(init, false); } sep('起始');
    let test = null; if (!this.is(';')) { test = this.expr(); this.eqq(); } sep('條件');
    const update = []; while (!this.is(')') && this.cur.t !== 'eof') { this.simple(update, false); if (!this.eat(',')) break; } this.close(o, ')');
    const b = this.loop(t); this.pop(); return this.node('CFor', t, { init, test, update, body: b });
  }
  elem(ty) { return !ty ? ANY : ty.t === 'list' ? ty.of || ANY : ty.t === 'str' ? STR : ty.t === 'dict' ? T('tuple', { els: [ty.key || ANY, ty.of || ANY] }) : ANY; }
  pat(sq, t) { // 一個名字,或 (a, b) / [a, b]
    const o = this.cur, close = { '(': ')', '[': ']' }[o.v]; this.eat('&'); this.eat('mut');
    if (close && o.t === 'op') { this.next(); const els = []; while (!this.is(close)) { els.push(this.pat(sq, t)); if (!this.eat(',')) break; } this.close(o, close); return { els, tok: o }; }
    if (this.cur.t !== 'name') throw this.err(this.cur.nl ? t : this.cur, { title: `${t.v} 後面少了變數名稱`, msg: '', hint: '取一個名字,例如 i。', ref: t.v === 'for' ? 'for' : 'variable' });
    return { tok: this.next() };
  }
  bindPat(p, ty, o = {}) {
    if (p.els) return this.node('Tuple', p.tok, { els: p.els.map((x, i) => this.bindPat(x, ty.t === 'tuple' ? ty.els[i] || ANY : ANY, o)) });
    if (p.tok.v === '_') return this.node('Name', p.tok, { id: '~_' + (this.f.locals && this.f.locals.add('~_') && '' || '') }); const e = this.declare(p.tok, ty, Object.assign({ init: true }, o)); return this.node('Name', p.tok, { id: e.key, ty });
  }

  /* ---- 宣告 ---- */
  letRs(out) {
    const k = this.next(), c = k.v !== 'let', mut = !!this.eat('mut'), p = this.pat(false, k); let ty = null, v = null;
    if (this.eat(':')) ty = this.type();
    if (this.is('==')) this.eqFix();
    if (this.eat('=')) { if (this.is(';') || this.cur.t === 'eof') throw this.err(this.prev, { title: '等號右邊是空的', msg: '要告訴變數存什麼進去。', hint: '例如 let x = 0;', ref: 'variable' }); v = this.expr(); if (ty) v = this.coerce(v, ty, v.tok || p.tok); }
    else if (p.els || c) throw this.err(p.tok, { title: '宣告時要給值', msg: '', hint: '例如 let x = 0;', ref: 'variable' });
    this.end(k); ty = ty && ty.t !== 'any' ? ty : v && v.ty && v.ty.t !== 'nil' ? v.ty : ANY; if (v && v.ty && v.ty.t === 'void') this.soft(v.tok || p.tok, { title: '這個函式沒有回傳值', msg: '所以沒有東西可以存進變數。', hint: '直接呼叫它就好,不用 let。', ref: 'def' });
    const n = this.bindPat(p, ty, { mut, init: !!v, kw: k, from: k }); if (v) out.push(this.node('Assign', k, { targets: [n], v }));
  }
  eqFix() { const t = this.cur; throw this.err(t, { title: '設定變數只要一個等號', msg: '== 是用來比較的。', hint: '把 == 改成 =。', fix: this.fixRep(t, t, '='), ref: 'variable' }); }
  letJs(out, inFor) {
    const k = this.next(); if (this.is('mut')) throw this.err(this.cur, { title: '不需要 mut', msg: 'mut 是 Rust 的寫法。JavaScript 用 let 宣告的變數本來就可以改變。', hint: '刪掉 mut。', fix: this.fixRep(this.cur, this.peek(), String(this.peek().v)), ref: 'variable' });
    do {
      const p = this.pat(true, k); let v = null; if (this.is('==') || this.is('===')) this.eqFix();
      if (this.eat('=')) { if (this.is(';') || this.cur.t === 'eof') throw this.err(this.prev, { title: '等號右邊是空的', msg: '要告訴變數存什麼進去。', hint: `例如 let x = 0;`, ref: 'variable' }); v = this.expr(); }
      else if (k.v === 'const') throw this.err(p.tok, { title: 'const 宣告時要給值', msg: 'const 的值之後不能改變,所以一開始就要寫好。', hint: '例如 const x = 5;', ref: 'variable' });
      const n = this.bindPat(p, v && v.ty && ['int', 'float', 'bool', 'str', 'fn', 'list'].includes(v.ty.t) && k.v === 'const' ? v.ty : ANY, { mut: k.v !== 'const', init: true, kw: k, from: k });
      if (v && v.k === 'FnExpr') v.d.name = p.tok.v; out.push(this.node('Assign', k, { targets: [n], v: v || this.node('Const', k, { v: null }) }));
    } while (this.comma(inFor));
    if (!inFor) this.end(k);
  }
  comma(inFor) { // for (int i = 0, i < 3, i++):逗號其實應該是分號
    const t = this.cur; if (!this.eat(',')) return false; if (inFor && this.cur.t === 'name' && /^([<>!=]=?|\+\+|--)$/.test(this.peek().v) && this.peek().v !== '=') throw this.err(t, { title: 'for 的三個部分要用分號分開', msg: '順序是:起始;條件;每圈結束時做的事。', hint: '把逗號換成分號。', fix: this.fixRep(t, t, ';'), ref: 'for' }); return true;
  }
  zero(t) { return t.t === 'int' || t.t === 'float' ? 0 : t.t === 'bool' ? false : t.t === 'str' ? '' : null; }
  declC(out, inFor) {
    const k = this.cur, isC = k.v === 'const' || this.peek().v === 'const', ty = this.type();
    if (this.is('[') && this.peek().v === ']') throw this.err(this.cur, { title: '中括號要寫在名字後面', msg: '把 [ ] 放在型別後面,是其他語言的寫法。', hint: this.id === 'cpp' ? '寫成 int a[5]; 或用 vector<int> a;' : '寫成 int a[5];', ref: 'list' });
    do {
      const n = this.cur;
      if (n.t === 'op' && n.v === '[' && this.id === 'cpp') { const p = this.pat(true, k), q = this.cur; if (!this.eat('=')) throw this.err(q, { title: '這裡要有等號', msg: '', hint: 'auto [a, b] = …;', ref: 'variable' }); const v = this.expr(); out.push(this.node('Assign', k, { targets: [this.bindPat(p, v.ty || ANY, { from: k })], v })); continue; }
      if (n.t !== 'name') throw this.err(n.nl ? this.prev : n, { title: '型別後面少了名字', msg: `${this.prev.v} 的後面要接變數或函式的名稱。`, hint: `例如 ${this.cty(ty)} count = 0;`, ref: 'variable' });
      this.next();
      if (this.is('(') && !inFor && !(this.id === 'cpp' && (ty.t === 'list' || isN(ty) && this.peek().t === 'num'))) return void this.fnC(k, ty, n, out);
      if (ty.t === 'void') throw this.err(k, { title: '變數不能是 void', msg: 'void 的意思是「沒有東西」,只能用在函式。', hint: '換成 int、double 或其他型別。', ref: 'types' });
      const dims = []; let v = null, t2 = ty;
      while (this.is('[')) { const o = this.next(); dims.push(this.is(']') ? null : this.expr()); this.close(o, ']'); }
      for (const x of dims) t2 = listOf(t2);
      if (this.is('==')) this.eqFix();
      if (this.is('(')) { const o = this.next(), a = this.args(o); v = ty.t === 'list' ? this.filled(o, a, ty) : a[0]; }
      else if (this.is('=') || this.is('{')) {
        this.eat('='); if (this.is(';') || this.cur.t === 'eof') throw this.err(this.prev, { title: '等號右邊是空的', msg: '要告訴變數存什麼進去。', hint: `例如 ${this.cty(ty)} ${n.v} = 0;`, ref: 'variable' });
        v = this.is('{') ? this.braceInit(t2) : this.expr();
      }
      if (dims.length) { if (dims[0] === null && !v) throw this.err(n, { title: '陣列要說明有幾格', msg: 'C 的陣列一開始就要決定大小。', hint: `例如 ${this.cty(ty)} ${n.v}[10];`, ref: 'list' }); v = dims[0] === null ? v : this.node('Arr', k, { dims, init: v, zero: this.zero(ty) }); }
      else if (!v && ty.t === 'list') v = this.node('List', k, { els: [] }); else if (!v && ty.t === 'dict') v = this.py('dict', [], k);
      else if (v) { v = this.coerce(v, t2, v.tok || n); if (v.ty && v.ty.vec && v.k === 'Name') v = this.node('Copy', k, { v }); }
      const real = t2.t === 'any' && v && v.ty ? v.ty : t2; if (v && v.ty && v.ty.t === 'void') this.soft(n, { title: '這個函式沒有回傳值', msg: '所以沒有東西可以存進變數。', hint: '直接呼叫它就好,不用宣告變數。', ref: 'def' });
      const e = this.declare(n, real, { mut: !isC, init: true, kw: isC ? k : null, from: k }); if (v) out.push(this.node('Assign', k, { targets: [this.node('Name', n, { id: e.key })], v }));
    } while (this.comma(inFor));
    if (!inFor) this.end(k);
  }
  filled(o, a, ty) { if (a[1] && !['Num', 'Const', 'Str'].includes(a[1].k)) return this.node('Fill', o, { v: a[1], n: a[0], ty }); return a.length ? this.node('Arr', o, { dims: [a[0]], init: null, zero: a[1] ? a[1].v : this.zero(ty.of), ty }) : this.node('List', o, { els: [], ty }); }
  braceInit(ty) { // {1, 2, 3}
    const o = this.next(), els = []; while (!this.is('}')) { const s = ty.t === 'tuple' ? ty.els[els.length] || ANY : this.elem(ty); els.push(this.is('{') ? this.braceInit(s) : this.coerce(this.expr(), s, this.prev)); if (!this.eat(',')) break; } this.close(o, '}');
    if (ty.t === 'dict') return this.node('Dict', o, { ks: els.map(e => e.els && e.els[0]), vs: els.map(e => e.els && e.els[1]), ty });
    return this.node(ty.t === 'tuple' || (ty.t === 'any' && this.id === 'cpp' && els.length === 2) ? 'Tuple' : 'List', o, { els, ty });
  }

  /* ---- 函式 ---- */
  func(tok, name, ret, params, parse, nm) { // params: [{tok, ty, def, pat}]
    this.fns.push(this.frame(nm || name, ret)); const f = this.f, sl = this.nob, sb = this.bare; this.nob = 0; this.bare = null;
    const ps = params.map((p, i) => { if (p.pat) { const key = '~p' + i; f.locals.add(key); return { name: key, pat: this.bindPat(p.pat, ANY) }; } const e = this.declare(p.tok, p.ty, { param: true, init: true, mut: this.id !== 'rs' || p.mut }); return { name: e.key, def: p.def || null, copy: !!(p.ty && p.ty.vec) }; });
    const r = parse(); this.nob = sl; this.bare = sb; this.fns.pop(); return Object.assign(this.node('Def', tok, { name, params: ps, locals: f.locals, got: f.got }), r);
  }
  sig(e, call, tok, crew) {
    const ps = e.params, n = call.args.length; if (!ps || this.id === 'js' && n > ps.length) return; const need = ps.filter(p => !p.def).length, list = ps.map(p => p.tok ? p.tok.v : '…').join(', ');
    if (n < need || n > ps.length) this.soft(tok, { title: n < need ? `${tok.v} 少了資料` : `${tok.v} 收到太多資料`, msg: `它需要 ${ps.length} 個資料${list ? `:${list}` : ''},這裡給了 ${n} 個。`, hint: crew ? `寫成 spawn(${[tok.v].concat(list || []).join(', ')})${list ? ',並放入實際的值' : ''}。` : `寫成 ${tok.v}(${list}),並放入實際的值。`, ref: 'def' });
    else call.args = call.args.map((a, i) => ps[i].ty ? this.coerce(a, ps[i].ty, a.tok || tok, `${tok.v} 的第 ${i + 1} 個資料需要${TZH[ps[i].ty.t] || '別的型別'}。`) : a);
    call.ty = e.ret || ANY;
  }
  fnC(k, ret, n, out) {
    const o = this.next(), ps = [], d = this.d;
    if (this.is('void') && this.peek().v === ')') this.next();
    while (!this.is(')')) {
      if (this.cur.t === 'eof' || this.cur.v === '{') break;
      if (!this.isType()) { const c = this.cur; if (c.t === 'name' && [',', ')'].includes(this.peek().v)) throw this.err(c, { title: `參數「${c.v}」少了型別`, msg: `${d.name} 的每個參數都要寫出型別。`, hint: `寫成 int ${c.v}`, fix: this.fixIns(c, c.col, 'int '), ref: 'def' }); }
      let ty = this.type(); const p = this.cur;
      if (this.is('(')) { while (!this.is(')')) { if (this.cur.t === 'name') ps.push({ tok: this.cur, ty: ANY }); this.next(); if (this.cur.t === 'eof') break; } this.close(p, ')'); const q = this.cur; if (this.eat('(')) { while (!this.is(')') && this.cur.t !== 'eof') this.next(); this.close(q, ')'); } if (!this.eat(',')) break; continue; } // 函式指標 void (*f)()
      if (p.t !== 'name') throw this.err(p, { title: '參數少了名字', msg: '型別後面要接參數的名稱。', hint: `例如 ${this.cty(ty)} n`, ref: 'def' }); this.next();
      while (this.is('[')) { const b = this.next(); if (!this.is(']')) this.expr(); this.close(b, ']'); ty = listOf(ty); }
      const q = { tok: p, ty }; if (this.eat('=')) q.def = this.expr(); ps.push(q); if (!this.eat(',')) break;
    }
    this.close(o, ')'); const main = n.v === 'main';
    if (this.is(';')) { this.next(); if (!this.f.scopes[this.f.scopes.length - 1].get(n.v)) this.declare(n, T('fn'), { kind: 'fn', params: ps, ret, proto: true }); return; } // 函式原型
    if (this.fns.length > 1) throw this.err(n, { title: '函式不能寫在另一個函式裡面', msg: `${d.name} 的函式都要放在最外層。`, hint: `把 ${n.v} 移到外面,並檢查上一個函式的大括號有沒有關好。`, ref: 'def' });
    const e = this.declare(n, T('fn'), { kind: 'fn', params: ps, ret }); e.proto = false; if (!main) this.hasDef = true;
    if (!this.is('{')) throw this.err({ line: this.prev.line, col: this.prev.end, end: this.prev.end + 1 }, { title: '這裡少了左大括號「{」', msg: '函式要做的事情,用 { } 包起來。', hint: '在這一行的最後加上「{」。', fix: this.fixIns(this.prev, this.prev.end, ' {'), ref: 'def' });
    const def = this.func(k, n.v, ret, ps, () => ({ body: this.block(n) })); def.name = e.key;
    if (ret.t !== 'void' && !main && !def.got) this.soft(n, { title: `${n.v} 沒有回傳值`, msg: `函式開頭寫了 ${this.cty(ret)},說好要回傳東西,但裡面沒有 return。`, hint: `加上 return …; 如果不需要回傳,把 ${this.cty(ret)} 改成 void。`, ref: 'def' });
    out.push(def);
  }
  fnRs() {
    const k = this.next(), n = this.next(); if (n.t !== 'name') throw this.err(k, { title: 'fn 後面少了名字', msg: '要替你的新指令取一個名字。', hint: '例如 fn go_home() { … }', ref: 'def' });
    const o = this.cur; if (!this.eat('(')) throw this.err(n, { title: '函式名稱後面少了括號', msg: '就算不需要參數,也要寫 ()。', hint: `寫成 fn ${n.v}() { … }`, fix: this.fixIns(n, n.end, '()'), ref: 'def' });
    const ps = []; while (!this.is(')')) {
      const mut = !!this.eat('mut'), p = this.next(); if (p.t !== 'name') throw this.err(p, { title: '參數要是名字', msg: '', hint: '例如 fn go_to(x: i32, y: i32)', ref: 'def' });
      if (!this.eat(':')) throw this.err(p, { title: `參數「${p.v}」少了型別`, msg: 'Rust 的每個參數都要寫出型別,放在冒號後面。', hint: `寫成 ${p.v}: i32`, fix: [',', ')'].includes(this.cur.v) ? this.fixIns(p, p.end, ': i32') : undefined, ref: 'def' });
      const ty = this.type(); if (ty.refnum) throw this.err(p, { title: '不支援 &mut 的數字', msg: '在函式裡直接改外面的數字,這個功能還沒有。', hint: '改用回傳值把結果傳回去。', ref: 'def' }); ps.push({ tok: p, ty, mut }); if (!this.eat(',')) break;
    }
    this.close(o, ')'); const ret = this.eat('->') ? this.type() : VOID, main = n.v === 'main', e = this.declare(n, T('fn'), { kind: 'fn', params: ps, ret }); if (!main) this.hasDef = true;
    if (!this.is('{')) this.body(n);
    const def = this.func(k, n.v, ret, ps, () => { const body = this.block(n); let ok = this.f.got; if (ret.t !== 'void') { if (this.tail(body, ret)) ok = true; const l = body[body.length - 1]; if (!ok) this.soft(l && l.semi ? l.semi : n, l && l.k === 'Expr' && l.semi ? { title: '最後一行多了分號', msg: `${n.v} 說好要回傳${TZH[ret.t] || '東西'}。Rust 函式的最後一行不加分號,才會成為回傳值。`, hint: '刪掉這一行的分號。', fix: this.fixRep(l.semi, l.semi, ''), ref: 'def' } : { title: `${n.v} 沒有回傳值`, msg: `箭頭後面說好要回傳${TZH[ret.t] || '東西'},但函式裡沒有給。`, hint: '在最後一行寫上要回傳的值,不加分號。', ref: 'def' }); } return { body }; });
    def.name = e.key; return def;
  }
  tail(l, ret) { // 把最後一個沒有分號的值變成 return
    const s = l[l.length - 1]; if (!s) return false;
    if (s.k === 'Expr' && s.tail) { l[l.length - 1] = this.node('Return', s, { v: this.coerce(s.v, ret, s.v.tok || s) }); return true; }
    if (s.k === 'If') { const a = this.tail(s.body, ret), b = this.tail(s.orelse, ret); return a && b; }
    if (s.k === 'Match') return s.arms.map(a => this.tail(a.body, ret)).every(Boolean); return s.k === 'Return';
  }
  paramsJs() { const o = this.cur, ps = []; this.next(); while (!this.is(')')) { const c = this.cur; if (c.v === '[' || c.v === '{') ps.push({ pat: this.pat(true, c) }); else { if (c.t !== 'name') throw this.err(c, { title: '參數要是名字', msg: '函式的括號裡只能放參數名稱。', hint: '例如 function goTo(x, y)', ref: 'def' }); this.next(); if (this.cur.t === 'name') throw this.err(c, { title: '參數不用寫型別', msg: 'JavaScript 的參數只要寫名稱。', hint: `把「${c.v}」刪掉。`, fix: this.fixRep(c, this.cur, this.cur.v), ref: 'def' }); ps.push({ tok: c, ty: ANY, def: this.eat('=') ? this.expr() : null }); } if (!this.eat(',')) break; } this.close(o, ')'); return ps; }
  fnJs(stmt) {
    const k = this.next(), n = this.cur.t === 'name' ? this.next() : null; if (!this.is('(')) throw this.err(n || k, { title: '函式名稱後面少了括號', msg: '就算不需要參數,也要寫 ()。', hint: `寫成 function ${n ? n.v : 'go'}() { … }`, fix: n ? this.fixIns(n, n.end, '()') : undefined, ref: 'def' });
    const ps = this.paramsJs(); let e = null; if (stmt) { e = this.declare(n, T('fn'), { kind: 'fn', params: ps, ret: ANY }); } this.hasDef = true; if (!this.is('{')) { this.body(n || k); }
    const def = this.func(k, n ? n.v : '函式', ANY, ps, () => ({ body: this.block(n || k) })); if (e) def.name = e.key; return def;
  }
  arrow(t, ps) {
    this.hasDef = true; if (this.is('{')) return this.node('FnExpr', t, { d: this.func(t, '函式', ANY, ps, () => ({ body: this.block(t) })), ty: T('fn') });
    const d = this.func(t, 'lambda', ANY, ps, () => ({ v: this.expr() })); d.k = 'Lambda'; d.ty = T('fn'); return d;
  }
  closure() { // |a, b| 運算式
    const t = this.next(), ps = []; if (t.v === '|') { while (!this.is('|')) { const p = this.pat(false, t); let ty = ANY; if (this.eat(':')) ty = this.type(); ps.push(p.els ? { pat: p } : { tok: p.tok, ty, mut: true }); if (!this.eat(',')) break; } this.close(t, '|'); }
    return this.arrow2(t, ps);
  }
  arrow2(t, ps) { this.hasDef = true; if (this.is('{')) return this.node('FnExpr', t, { d: this.func(t, '函式', ANY, ps, () => { const body = this.block(t); this.tail(body, ANY); return { body }; }), ty: T('fn') }); const d = this.func(t, 'lambda', ANY, ps, () => ({ v: this.expr() })); d.k = 'Lambda'; d.ty = T('fn'); return d; }

  /* ---- Rust 的 match ---- */
  match(asX) {
    const t = this.next(); this.nob = (this.nob || 0) + 1; const v = this.expr(); this.nob--; const o = this.cur; if (!this.eat('{')) this.body(t); const arms = []; let all = false, ty = null;
    while (!this.is('}')) {
      const s = this.cur, pats = []; if (s.t === 'eof') throw this.err(o, { title: '少了右大括號「}」', msg: 'match 的大括號沒有關起來。', hint: '在結束的地方加上「}」。', fix: { type: 'insert', line: this.lines.length + 1, text: indentOf(this.text(o.line)) + '}' }, ref: 'switch' });
      this.push();
      do {
        const p = this.cur; if (p.v === '_') { this.next(); pats.push({ any: true }); all = true; continue; }
        if (p.v === 'Some' && this.peek().v === '(') { this.next(); const q = this.next(), b = this.next(); this.close(q, ')'); if (b.v === '_') pats.push({ some: true, any: false }); else if (b.t === 'name' && !this.lib.consts[b.v]) pats.push({ some: true, bind: this.declare(b, v.ty || ANY, { init: true }).key }); else { this.p -= 2; pats.push({ v: this.atom() }); this.next(); } all = all || false; continue; }
        if (p.t === 'name' && !this.d.kw.has(p.v) && !this.lib.consts[p.v]) { this.next(); pats.push({ any: true, bind: this.declare(p, v.ty || ANY, { init: true }).key }); all = true; continue; }
        const a = this.cond3(); if (this.is('..') || this.is('..=')) { const inc = this.next().v === '..='; pats.push({ lo: a, hi: this.cond3(), inc }); } else pats.push({ v: a });
      } while (this.eat('|'));
      if (!this.eat('=>')) throw this.err(this.cur, { title: 'match 少了「=>」', msg: '每一種情況寫成「值 => 要做的事」。', hint: '例如 1 => harvest(),', fix: [':', '->', '='].includes(this.cur.v) ? this.fixRep(this.cur, this.cur, '=>') : undefined, ref: 'switch' });
      const arm = { pats, line: s.line };
      if (asX) { if (this.is('{')) arm.x = this.one(); else arm.x = this.expr(); ty = !ty ? arm.x.ty || ANY : ty.t === (arm.x.ty || ANY).t ? ty : ANY; } else if (this.is('{')) arm.body = this.block(t); else { arm.body = []; if (['return', 'break', 'continue'].includes(this.cur.v)) { const z = this.next(); if (z.v === 'return') { this.f.got = true; arm.body.push(this.node('Return', z, { v: this.is(',') || this.is('}') ? null : this.expr() })); } else arm.body.push(this.node(z.v === 'break' ? 'Break' : 'Continue', z)); } else this.simple(arm.body, false); }
      this.pop(); arms.push(arm); if (!this.eat(',') && !this.is('}') && this.prev.v !== '}') throw this.err(this.prev, { title: '這裡少了逗號', msg: 'match 的每一種情況之間用逗號分開。', hint: '補上一個逗號「,」。', fix: this.fixIns(this.prev, this.prev.end, ','), ref: 'switch' });
    }
    this.next(); const lit = arms.reduce((a, x) => a.concat(x.pats), []).filter(p => p.v && p.v.k === 'Const').map(p => p.v.v), opts = arms.some(a => a.pats.some(p => p.some));
    if (!all && !(lit.includes(true) && lit.includes(false)) && !(opts && lit.includes(null))) this.soft(t, { title: 'match 沒有涵蓋所有情況', msg: 'Rust 要求把每一種可能都寫出來。', hint: '最後加上 _ => {},處理其他所有情況。', fix: { type: 'insert', line: this.prev.line, text: indentOf(this.text(this.prev.line)) + '    _ => ' + (asX ? '0,' : '{}') }, ref: 'switch' });
    return this.node(asX ? 'MatchX' : 'Match', t, { v, arms, ty: ty || VOID });
  }
  one() { const o = this.next(), e = this.expr(); if (this.is(';')) throw this.err(this.cur, { title: '這裡不要加分號', msg: '大括號裡最後的值不加分號,才會成為結果。', hint: '刪掉分號。', fix: this.fixRep(this.cur, this.cur, ''), ref: 'if' }); this.close(o, '}'); return e; }

  /* ---- 運算式 ---- */
  expr() {
    const t = this.cur; let a = this.or();
    if (this.is('?') && this.id !== 'rs') { const q = this.next(), x = this.expr(); if (!this.eat(':')) throw this.err(q, { title: '「?」後面少了「:」', msg: '寫法是 條件 ? 成立時的值 : 不成立時的值', hint: '補上「:」和另一個值。', ref: 'if' }); const y = this.expr(); a = this.tag(this.node('IfExp', t, { test: a, a: x, b: y, ty: x.ty && y.ty && x.ty.t === y.ty.t ? x.ty : x.ty && y.ty && isN(x.ty) && isN(y.ty) ? FLT : ANY }), t); }
    if (this.id === 'rs' && (this.is('..') || this.is('..='))) {
      const o = this.next(); if (this.is('{') || this.is(';') || this.cur.t === 'eof' || this.is(']') || this.is(')')) { if (this.is(']')) return this.node('Range', t, { a, b: null }); throw this.err(o, { title: '範圍少了結尾', msg: '.. 的後面要寫到哪裡為止。', hint: '例如 0..5', ref: 'for' }); }
      let b = this.or(); if (o.v === '..=') b = this.node('Bin', o, { op: '+', a: b, b: this.node('Num', o, { v: 1 }) });
      for (const x of [a, b]) if (x.ty && x.ty.t === 'float') this.soft(x.tok || o, { title: '範圍要用整數', msg: '0..5 的兩邊都要是整數。', hint: '加上 as i32。', ref: 'for' });
      const r = this.py('range', [a, b], t, listOf(INT)); r.range = [a, b]; return this.tag(r, t);
    }
    return a;
  }
  tag(n, t) { if (!n.tok) n.tok = t; return n; }
  word(w, op) { const t = this.cur; if (t.t !== 'name' || t.v !== w || this.lookup(w)) return false; if (this.id === 'cpp') return true; throw this.err(t, { title: `「${w}」要寫成 ${op}`, msg: `用英文單字 ${w} 是 Python 的寫法。`, hint: `把 ${w} 換成 ${op}。`, fix: this.fixRep(t, t, op), ref: 'logic' }); }
  bool2(t, op, a, b) { for (const x of [a, b]) if (this.id === 'rs' && x.ty && !['bool', 'any'].includes(x.ty.t)) this.soft(x.tok || t, { title: '兩邊都要是真假值', msg: `Rust 的 && 和 || 只能接 true 或 false,這裡是${TZH[x.ty.t] || '別的東西'}。`, hint: '用比較產生真假值,例如 n > 0。', ref: 'logic' }); const n = this.node('Bool', t, { op, a, b }); return this.tag(this.id === 'js' ? n : this.node('Cast', t, { v: n, to: 'bool', ty: BOOL }), a.tok || t); }
  or() { let a = this.and(); while (this.is('||') || this.word('or', '||')) { const t = this.next(); a = this.bool2(t, 'or', a, this.and()); } if (this.is('|') && this.id !== 'rs') { const t = this.cur; throw this.err(t, { title: '「|」要寫兩個', msg: '「或者」是兩條直線 ||。', hint: '把 | 換成 ||。', fix: this.fixRep(t, t, '||'), ref: 'logic' }); } return a; }
  and() { let a = this.eqv(); while (this.is('&&') || this.word('and', '&&')) { const t = this.next(); a = this.bool2(t, 'and', a, this.eqv()); } if (this.is('&')) { const t = this.cur; throw this.err(t, { title: '「&」要寫兩個', msg: '「而且」是 &&。', hint: '把 & 換成 &&。', fix: this.fixRep(t, t, '&&'), ref: 'logic' }); } return a; }
  eqv() {
    const s = this.cur; let a = this.add(), n = 0, pb = null, pop = null;
    while (this.cur.t === 'op' && ['==', '!=', '===', '!==', '<', '>', '<=', '>='].includes(this.cur.v)) {
      const t = this.next(), rel = /^[<>]/.test(t.v); if (t.v === '=>' || (this.is('=') && !this.cur.nl && this.cur.col === t.end + 1)) throw this.err(t, { title: '比較符號中間有空格', msg: '比較符號要連在一起寫。', hint: '寫成 ==、<= 或 >=,中間不要有空格。', ref: 'compare' });
      if (n && rel && /^[<>]/.test(pop)) { const x = pb.tok, y = this.prev; throw this.err(t, { title: '不能連著比較', msg: `${this.d.name} 不能寫 0 < x < 5 這種形式。`, hint: '拆成兩個比較,用 && 連起來,例如 0 < x && x < 5。', fix: x && x.line === t.line && pb.k === 'Name' ? this.fixIns(t, t.col, '&& ' + pb.nm + ' ') : undefined, ref: 'compare' }); void y; }
      const b = this.add(), x = a.ty || ANY, y = b.ty || ANY;
      if (this.id === 'rs' && isN(x) && isN(y) && x.t !== y.t) { const lit = a.k === 'Num' && x.t === 'int' ? a : b.k === 'Num' && y.t === 'int' ? b : null; this.soft((lit && lit.tok) || t, { title: `不能比較 ${this.tname(x)} 和 ${this.tname(y)}`, msg: 'Rust 的整數和小數要先轉成同一種型別。', hint: lit ? `寫成 ${lit.v}.0` : '在整數後面加上 as f64。', fix: lit && lit.tok ? this.fixRep(lit.tok, lit.tok, lit.v + '.0') : undefined, ref: 'types' }); }
      else if (this.d.typed && x.t !== y.t && !(isN(x) && isN(y)) && [x, y].every(q => ['int', 'float', 'bool', 'str', 'crop', 'dir'].includes(q.t))) this.soft(b.tok || t, { title: `${TZH[x.t]}不能和${TZH[y.t]}比較`, msg: '兩邊要是同一種東西。', hint: x.t === 'str' || y.t === 'str' ? '作物和方向不用加引號。' : '檢查兩邊的值。', ref: 'compare' });
      a = this.tag(this.node('Compare', t, { a, ops: [t.v.slice(0, 2) === '==' ? '==' : t.v.slice(0, 2) === '!=' ? '!=' : t.v], rs: [b], src: t.v, ty: BOOL }), s); n++; pb = b; pop = t.v;
    }
    if (this.is('=>') && this.id !== 'js' && !(this.id === 'rs')) { const t = this.cur; throw this.err(t, { title: '「=>」的順序反了', msg: '「大於或等於」要寫成 >=。', hint: '把 => 改成 >=。', fix: this.fixRep(t, t, '>='), ref: 'compare' }); }
    return a;
  }
  arith(t, op, a, b) {
    const x = a.ty || ANY, y = b.ty || ANY, id = this.id, mk = (o, ty) => this.tag(this.node('Bin', t, { op: o, a, b, ty }), a.tok || t);
    if (id === 'js') return mk(op === '+' ? '+j' : op === '%' ? '%t' : op, ANY);
    if (op === '+' && (x.t === 'str' || y.t === 'str')) {
      if (id === 'c') this.soft(t, { title: 'C 不能用 + 接文字', msg: 'C 的文字不能直接相加。', hint: '用 printf 一次印出好幾個東西,例如 printf("%s %d\\n", name, n);', ref: 'string' });
      else if (x.t !== y.t && x.t !== 'any' && y.t !== 'any') this.soft(t, { title: `文字不能和${TZH[(x.t === 'str' ? y : x).t] || '別的東西'}相加`, msg: '兩邊都要是文字。', hint: id === 'cpp' ? '先用 to_string(數字) 轉成文字。' : '用 format!("{}{}", a, b) 組合文字。', ref: 'string' });
      else if (id === 'cpp' && a.k === 'Str' && b.k === 'Str') this.soft(t, { title: '兩段引號文字不能直接相加', msg: 'C++ 的 + 至少有一邊要是 string 變數。', hint: '寫成 string("…") + "…",或直接寫在同一對引號裡。', ref: 'string' });
      return mk('+', STR);
    }
    for (const q of [x, y]) if (['crop', 'dir', 'str', 'list', 'dict', 'tuple', 'void', 'fn'].includes(q.t)) { this.soft(t, { title: `${TZH[q.t]}不能做「${op}」`, msg: q.t === 'void' ? '這個函式沒有回傳值。' : '只有數字可以計算。', hint: '檢查兩邊是不是數字。', ref: 'math' }); return mk(op, ANY); }
    if (id === 'rs' && isN(x) && isN(y) && x.t !== y.t) { const lit = a.k === 'Num' && x.t === 'int' ? a : b.k === 'Num' && y.t === 'int' ? b : null; this.soft((lit && lit.tok) || t, { title: `${this.tname(x)} 和 ${this.tname(y)} 不能一起計算`, msg: 'Rust 的整數和小數要先轉成同一種型別。', hint: lit ? `寫成 ${lit.v}.0` : '在整數後面加上 as f64。', fix: lit && lit.tok ? this.fixRep(lit.tok, lit.tok, lit.v + '.0') : undefined, ref: 'types' }); }
    const ty = x.t === 'float' || y.t === 'float' ? FLT : x.t === 'any' || y.t === 'any' ? ANY : INT;
    return mk(op === '/' ? (ty.t === 'float' ? '/' : ty.t === 'int' ? '/t' : '/?') : op === '%' ? '%t' : op, ty);
  }
  add() { let a = this.mul(); while ((this.is('+') || this.is('-')) && !(this.id === 'js' && this.cur.nl && this.peek().t === 'op')) { const t = this.next(); a = this.arith(t, t.v, a, this.mul()); } return a; }
  mul() { let a = this.cast(); while (this.is('*') || this.is('/') || this.is('%')) { if (this.is('*') && this.cur.nl && this.id === 'rs') break; const t = this.next(); a = this.arith(t, t.v, a, this.cast()); } return a; }
  cast() { let a = this.unary(); while (this.id === 'rs' && this.is('as')) { const t = this.next(), ty = this.type(); a = this.tag(ty.t === 'int' || ty.t === 'float' ? this.node('Cast', t, { v: a, to: ty.t, ty }) : a.k === 'Name' ? a : Object.assign({}, a, { ty }), a.tok || t); } return a; }
  unary() {
    const t = this.cur, id = this.id;
    if (t.t === 'op') {
      if (t.v === '-' || t.v === '+') { this.next(); const v = this.unary(); return this.tag(v.k === 'Num' && t.v === '-' && v.tok && v.tok.t === 'num' ? this.node('Num', t, { v: -v.v, ty: v.ty }) : this.node('Neg', t, { neg: t.v === '-', v, ty: v.ty }), t); }
      if (t.v === '!') { this.next(); const v = this.unary(); if (id === 'rs' && v.ty && !['bool', 'any'].includes(v.ty.t)) this.soft(v.tok || t, { title: '「!」後面要是真假值', msg: '', hint: '用比較產生真假值,例如 n == 0。', ref: 'logic' }); return this.tag(this.node('Not', t, { v, ty: BOOL }), t); }
      if (t.v === '++' || t.v === '--') { this.next(); const v = this.unary(); return this.incr(t, v, false); }
      if (t.v === '&' || t.v === '*') { if (id === 'rs') { this.next(); this.eat('mut'); return this.unary(); } if (id !== 'js') throw this.err(t, { title: '不支援指標', msg: `這個遊戲的 ${this.d.name} 沒有指標,變數直接存值。`, hint: `把「${t.v}」拿掉。`, fix: this.fixRep(t, t, ''), ref: 'whatcan' }); }
      if (t.v === '&&' && id === 'rs') { this.next(); return this.unary(); }
    }
    if (this.word('not', '!')) { this.next(); const v = this.unary(); return this.tag(this.node('Not', t, { v, ty: BOOL }), t); }
    const a = this.postfix(); if (this.is('**')) { const o = this.next(); return this.tag(this.node('Bin', o, { op: '**', a, b: this.unary(), ty: ANY }), t); } return a;
  }
  incr(t, v, post) {
    if (this.id === 'rs') throw this.err(t, { title: `Rust 沒有「${t.v}」`, msg: `想讓變數${t.v === '++' ? '加' : '減'} 1,要寫成 ${v.nm || 'x'} ${t.v[0]}= 1。`, hint: `改成 ${v.nm || 'x'} ${t.v[0]}= 1;`, fix: post && v.nm ? this.fixRep(t, t, ` ${t.v[0]}= 1`) : undefined, ref: 'variable' });
    this.target(v, { v: t.v, line: t.line, col: t.col, end: t.end }, { ty: INT }, v.tok || t); if (v.asg) v.asg.plain = false; return this.tag(this.node('Incr', t, { target: v, d: t.v === '++' ? 1 : -1, post, ty: v.ty }), v.tok || t);
  }
  close(o, ch) {
    if (this.eat(ch)) return; const t = this.cur, p = this.prev; this.eqq();
    if (ch === ')' && (this.word('and', '&&') || this.word('or', '||'))) return;
    if (['name', 'num', 'str', 'tmpl'].includes(t.t) && !t.nl) throw this.err(t, { title: '這裡少了逗號', msg: `「${this.show(p)}」和「${this.show(t)}」之間要用逗號分開。`, hint: '補上一個逗號「,」。', fix: t.line === p.line ? this.fixIns(p, p.end, ',') : undefined, ref: 'call' });
    if (t.nl || t.t === 'eof' || ['{', ';', '}', ':'].includes(t.v)) throw this.err(o, { title: `少了右括號「${ch}」`, msg: `「${o.v}」打開之後沒有關起來。括號一定要成對出現。`, hint: `在「${this.show(p)}」後面補上「${ch}」。`, fix: p.t === 'op' && p.v === ',' ? this.fixRep(p, p, ch) : this.fixIns(p, p.end, ch), ref: 'call' });
    if ([')', ']', '}'].includes(t.v)) throw this.err(t, { title: '括號沒有配對', msg: `前面打開的是「${o.v}」,這裡卻用「${t.v}」關閉。`, hint: `改成「${ch}」。`, fix: this.fixRep(t, t, ch), ref: 'call' });
    throw this.err(t, { title: `「${this.show(t)}」放在這裡看不懂`, msg: `這裡應該是「${ch}」或逗號。`, hint: '檢查括號裡面是不是多打或漏打了東西。', ref: 'call' });
  }
  args(o) { const a = [], n = this.nob; this.nob = 0; while (!this.is(')')) { if (this.cur.t === 'eof' || this.is(';')) break; a.push(this.id === 'cpp' && this.is('{') ? this.braceInit(ANY) : this.expr()); if (!this.eat(',')) break; } this.close(o, ')'); this.nob = n; return a; }
  mtype(o, m, a) { // 內建方法的回傳型別,給整數除法和型別檢查用
    const t = o.ty || ANY, el = t.t === 'list' ? t.of || ANY : t.t === 'dict' ? t.of || ANY : ANY;
    if (['size', 'len', 'length', 'count'].includes(m)) return INT; if (['empty', 'is_empty', 'contains', 'contains_key', 'any', 'all', 'is_none', 'is_some'].includes(m)) return BOOL;
    if (['sqrt', 'floor', 'ceil', 'round', 'powi', 'powf'].includes(m)) return FLT; if (m === 'to_string') return STR; if (m === 'enumerate') return listOf(T('tuple', { els: [INT, el] }));
    if (t.t === 'list' && ['back', 'front', 'at', 'first', 'last', 'pop', 'remove', 'get', 'max', 'min', 'sum'].includes(m) || t.t === 'dict' && ['get', 'at', 'remove'].includes(m)) return el;
    if (['iter', 'into_iter', 'iter_mut', 'rev', 'clone', 'cloned', 'copied', 'to_vec', 'skip', 'take', 'filter', 'collect', 'unwrap', 'unwrap_or', 'abs', 'max', 'min', 'pow', 'step_by'].includes(m)) return t;
    if (['push', 'push_back', 'pop_back', 'clear', 'sort', 'reverse', 'insert', 'swap'].includes(m) && a) return VOID; return ANY;
  }
  postfix() {
    let e = this.atom(); const s = e.tok, id = this.id;
    for (;;) {
      const t = this.cur; if (t.t !== 'op') break;
      if (t.v === '(' && !(id === 'js' && t.nl && e.k !== 'Name')) {
        if (t.nl && this.d.semi) break;
        this.next(); const args = this.args(t), c = this.tag(this.node('Call', e, { f: e, args, kw: [], ty: ANY, endCol: this.prev.end }), s);
        if (e.lib && !this.lib.funcs[e.nm]) this.soft(s, { title: `「${e.nm}」不是指令`, msg: `${e.nm} 是${e.ty.t === 'dir' ? '方向' : '作物'}的名稱,後面不能加括號。`, hint: `例如 ${e.ty.t === 'dir' ? 'move' : 'plant'}(${e.nm})`, ref: e.nm }); else if (e.lib) this.libCall(e, c, s); else if (e.k === 'Name') { if (!e.e) e.call = c; else if (e.e.kind === 'fn') { e.e.called = true; this.sig(e.e, c, s); } else if (e.ty && !['fn', 'any'].includes(e.ty.t)) this.soft(s, { title: `「${e.nm}」不是函式`, msg: `${e.nm} 是一個變數,裡面放的是${TZH[e.ty.t] || '值'}。`, hint: '檢查名字是不是和變數重複了。', ref: 'def' }); }
        e = c; continue;
      }
      if (t.v === '[' && !(t.nl && id !== 'js') && !(t.nl && id === 'js')) {
        this.next(); if (this.is(']')) throw this.err(t, { title: '中括號裡是空的', msg: '要說明拿第幾個。', hint: '第一個是 [0],第二個是 [1]。', ref: 'list' });
        let i, sl = false; if (id === 'rs' && this.is('..')) { this.next(); e = this.node('Slice', t, { o: e, i: null, b: this.is(']') ? null : this.or(), s: null, ty: e.ty }); sl = true; } else i = this.expr(); this.close(t, ']');
        if (sl) { this.tag(e, s); continue; } if (i.k === 'Range' || i.range) { e = this.tag(this.node('Slice', t, { o: e, i: i.range ? i.range[0] : i.a, b: i.range ? i.range[1] : null, s: null, ty: e.ty }), s); continue; }
        const ty = e.ty || ANY; if (this.d.typed && ty.t !== 'dict' && i.ty && i.ty.t === 'float') this.soft(i.tok || t, { title: '第幾個要用整數', msg: '中括號裡不能放小數。', hint: id === 'rs' ? '加上 as usize。' : '把變數改成 int。', ref: 'list' });
        if (this.d.typed && isN(ty)) this.soft(t, { title: `「${e.nm || '這個值'}」不是陣列`, msg: '只有陣列、清單和文字可以用中括號拿東西。', hint: '檢查變數名稱。', ref: 'list' });
        e = this.tag(this.node(id === 'js' || ty.t === 'dict' ? 'Soft' : 'Index', t, { o: e, i, ty: ty.t === 'dict' ? ty.of || ANY : this.elem(ty), dflt: id === 'cpp' && ty.t === 'dict' ? this.zero(ty.of || INT) : undefined }), s); continue;
      }
      if (t.v === '.') {
        this.next(); const n = this.next(); if (n.t === 'num' && id === 'rs') { e = this.tag(this.node('Index', t, { o: e, i: this.node('Num', n, { v: n.v }), ty: e.ty && e.ty.els ? e.ty.els[n.v] || ANY : ANY }), s); continue; }
        if (n.t !== 'name') throw this.err(t, { title: '點「.」後面少了名字', msg: '', hint: id === 'js' ? '例如 items.push(3)' : id === 'cpp' ? '例如 items.push_back(3)' : '例如 items.push(3)', ref: 'list' });
        if (this.is('(')) e = this.method(e, n, s);
        else if (id === 'js') e = this.tag(n.v === 'length' || n.v === 'size' ? this.py('size', [e], n) : this.node('Soft', n, { o: e, i: this.node('Str', n, { v: n.v }), ty: ANY }), s);
        else if (id === 'cpp' && (n.v === 'first' || n.v === 'second')) { const i = n.v === 'first' ? 0 : 1; e = this.tag(this.node('Index', n, { o: e, i: this.node('Num', n, { v: i }), ty: e.ty && e.ty.els ? e.ty.els[i] || ANY : ANY }), s); }
        else { const T2 = LANGM[id], all = [...Object.keys(T2.list), ...Object.keys(T2.str), ...Object.keys(T2.num)], k = n.v === 'length' ? (id === 'cpp' ? 'size' : 'len') : near(n.v, all); throw this.err(n, { title: all.includes(n.v) ? `「.${n.v}」後面少了括號` : `看不懂「.${n.v}」`, msg: all.includes(n.v) ? '加上括號才會真的執行。' : '', hint: k ? `寫成 .${k}()` : '到圖鑑查看這種資料可以用哪些動作。', fix: k ? this.fixRep(n, n, k + '()') : undefined, ref: 'list' }); }
        continue;
      }
      if ((t.v === '++' || t.v === '--') && !t.nl) { this.next(); e = this.incr(t, e, true); continue; }
      break;
    }
    return e;
  }
  method(e, n, s) {
    const o = this.next(), id = this.id, ty = e.ty || ANY;
    const args = this.args(o), tb = LANGM[id], kind = ty.t === 'list' || ty.t === 'tuple' ? 'list' : ty.t === 'dict' ? 'dict' : ty.t === 'str' ? 'str' : isN(ty) || ty.t === 'crop' || ty.t === 'dir' ? 'num' : null;
    const al = { push: { cpp: 'push_back' }, append: { cpp: 'push_back', rs: 'push', js: 'push' }, push_back: { rs: 'push', js: 'push' }, add: { cpp: 'push_back', rs: 'push', js: 'push' }, size: { rs: 'len' }, len: { cpp: 'size' }, length: { rs: 'len' }, pop: { cpp: 'pop_back' }, includes: { rs: 'contains' }, contains: { js: 'includes' } }[n.v];
    const has = k => k ? tb[k][n.v] : tb.list[n.v] || tb.dict[n.v] || tb.str[n.v] || tb.num[n.v];
    if (id === 'c') throw this.err(n, { title: 'C 沒有「.」方法', msg: '在值的後面加點呼叫功能,是其他語言的寫法。', hint: n.v === 'size' || n.v === 'length' || n.v === 'len' ? 'C 的陣列不會記住長度,要自己用變數記下有幾個。' : 'C 的陣列只能用 a[0] 這樣的方式讀寫。', ref: 'list' });
    if (!has(kind)) { const k = (al && al[id]) || near(n.v, kind ? Object.keys(tb[kind]) : [...Object.keys(tb.list), ...Object.keys(tb.dict), ...Object.keys(tb.str)]); if (id === 'js' && ['size', 'len', 'length'].includes(n.v)) throw this.err(n, { title: 'JavaScript 用 .length', msg: '長度是一個屬性,不用加括號。', hint: '寫成 .length', fix: this.fixRep(n, this.prev, 'length'), ref: 'list' }); this.soft(n, { title: `${kind ? TZH[ty.t] || '這個值' : '這裡'}沒有 .${n.v}()`, msg: `${this.d.name} 沒有這個動作。`, hint: k ? `你是不是想寫 .${k}()?` : '到圖鑑查看這種資料可以用哪些動作。', fix: k ? this.fixRep(n, n, k) : undefined, ref: 'list' }); }
    if (id === 'rs' && e.k === 'Name' && e.e && !e.e.mut && ['list', 'dict', 'any'].includes(ty.t) && ['push', 'pop', 'clear', 'sort', 'sort_by', 'sort_by_key', 'reverse', 'insert', 'remove', 'swap'].includes(n.v)) this.immut(e, s);
    if ((n.v === 'push' || n.v === 'push_back') && ty.t === 'list' && args[0]) { if (ty.of && ty.of.t !== 'any') args[0] = this.coerce(args[0], ty.of, args[0].tok || n, `這個清單裡放的是${TZH[ty.of.t] || '別的東西'}。`); else if (e.e && this.d.typed) ty.of = args[0].ty || ANY; }
    return this.tag(this.node('Call', n, { f: this.node('Attr', n, { o: e, name: n.v }), args, kw: [], ty: this.mtype(e, n.v, 1) }), s);
  }
  // spawn(work, 3):檢查 work 要的資料,和直接寫 work(3) 一樣
  crew(e, c, tok) { e.called = true; const q = { args: c.args.slice(1) }; this.sig(e, q, tok, true); c.args = [c.args[0], ...q.args]; }
  libCall(e, c, tok) {
    const f = this.lib.funcs[e.nm], n = c.args.length, T2 = { line: tok.line, col: tok.col, end: c.endCol, sub: tok.sub }, fx = s => c.args.some(a => a.line !== tok.line) ? undefined : this.fixRep(tok, { line: this.prev.line, end: c.endCol }, s);
    if (n < f.min) this.soft(T2, { title: `${e.nm} 的括號裡少了東西`, msg: f.need || `${e.nm} 至少需要 ${f.min} 個資料。`, hint: `例如 ${f.ex}`, fix: n === 0 && f.arg !== 'fn' ? fx(f.ex) : undefined, ref: e.nm });
    else if (n > f.max) this.soft(T2, { title: `${e.nm} 的括號裡放太多東西`, msg: f.max === 0 ? `${e.nm} 不需要任何資料,括號要留空。` : `${e.nm} 最多只能放 ${f.max} 個資料,這裡給了 ${n} 個。`, hint: `例如 ${f.ex}`, fix: f.max === 0 ? fx(e.nm + '()') : undefined, ref: e.nm });
    else if (f.arg === 'fn') {
      const a = c.args[0], ty = (a.ty || ANY).t;
      if (a.k === 'Call' && a.f.k === 'Name') { const t = a.f.tok || tok, own = t.line === tok.line && a.line === tok.line ? this.text(t.line).slice(t.end, a.endCol).trim().slice(1, -1).trim() : null; this.soft(T2, spawnCall(e.nm, a.f.nm || a.f.id, own, own === null ? null : this.text(tok.line).slice(a.endCol, c.endCol), fx)); }
      else if (a.k === 'Name' && a.e && a.e.kind === 'fn') this.crew(a.e, c, a.tok || tok);
      else if (a.k === 'Name' && !a.e && !a.lib) a.crew = c;
      else if (!['fn', 'any'].includes(ty)) this.soft(T2, { title: `${e.nm} 需要一個函式`, msg: ty === 'str' ? '函式的名稱不用加引號。' : `這裡收到的是${TZH[ty] || '別的東西'}。`, hint: `例如 ${f.ex}`, ref: e.nm });
    } else if (f.arg) {
      const a = c.args[0], ty = a.ty || ANY, w = f.arg === 'dir' ? '方向' : '作物', eg = f.arg === 'dir' ? 'Up' : 'Rice';
      if (a.k === 'Str') { const hit = Object.keys(this.lib.consts).filter(k => this.lib.consts[k].value.kind === f.arg), al = NAME_ALIAS[a.v.toLowerCase()], s = hit.includes(al) ? al : near(a.v, hit); this.soft(T2, { title: `${w}不用加引號`, msg: `${s || eg} 是遊戲內建的名稱,加了引號就變成普通文字。`, hint: `寫成 ${e.nm}(${s || eg})`, fix: s ? fx(`${e.nm}(${s})`) : undefined, ref: e.nm }); }
      else if (ty.t !== 'any' && ty.t !== f.arg && ty.t !== 'nil') this.soft(T2, { title: `${e.nm} 需要一個${w}`, msg: `這裡收到的是${TZH[ty.t] || '別的東西'}。`, hint: f.arg === 'dir' ? '方向有四種:Up、Down、Left、Right。' : `例如 ${f.ex}`, ref: e.nm });
    } else if (e.nm === 'wait' && c.args[0].ty && !['int', 'float', 'any'].includes(c.args[0].ty.t)) this.soft(T2, { title: 'wait 需要秒數', msg: '括號裡要放數字。', hint: '例如 wait(1)', ref: 'wait' });
    c.ty = RET[e.nm] || ANY;
  }
  builtins() {
    const b = (name, ty) => (a, t) => this.py(name, a, t, ty), id = this.id, num = a => a.length && a.every(x => (x.ty || ANY).t === 'int') ? INT : a.some(x => (x.ty || ANY).t === 'float') ? FLT : ANY;
    const r = { __proto__: null, random: b('random', FLT), randint: b('randint', INT) };
    if (id === 'c' || id === 'cpp') Object.assign(r, { abs: (a, t) => this.py('abs', a, t, num(a)), max: (a, t) => this.py('max', a, t, num(a)), min: (a, t) => this.py('min', a, t, num(a)), pow: b('pow', FLT), sqrt: b('sqrt', FLT), floor: b('floor', FLT), ceil: b('ceil', FLT), round: b('round', FLT), rand: b('rand', INT), srand: b('srand', VOID), time: b('time', INT) });
    if (id === 'cpp') Object.assign(r, { to_string: b('str', STR), string: (a, t) => a[0] || this.node('Str', t, { v: '', ty: STR }), stoi: b('int', INT), make_pair: (a, t) => this.node('Tuple', t, { els: a, ty: T('tuple', { els: a.map(x => x.ty || ANY) }) }), make_tuple: (a, t) => this.node('Tuple', t, { els: a, ty: T('tuple', { els: a.map(x => x.ty || ANY) }) }), swap: (a, t) => { if (a.length !== 2) throw this.err(t, { title: 'swap 需要兩個變數', msg: '', hint: '例如 swap(a, b);', ref: 'list' }); return this.node('Swap', t, { a: a[0], b: a[1], ty: VOID }); },
      sort: (a, t) => this.range2(a, t, true), reverse: (a, t) => this.range2(a, t, false) });
    if (id === 'rs') Object.assign(r, { Some: (a) => a[0] });
    if (id === 'js') Object.assign(r, { String: b('str', STR), Number: b('float'), parseInt: b('int'), parseFloat: b('float'), Boolean: b('bool'), Array: b('blank') });
    return r;
  }
  range2(a, t, sort) {
    const x = a[0], n = x && x.k === 'Call' && x.f.k === 'Attr' && x.f.name;
    if ((n !== 'begin' && n !== 'rbegin') || a.length < 2) throw this.err(t, { title: `${t.v} 要說明範圍`, msg: 'C++ 要告訴它從哪裡開始、到哪裡結束。', hint: `寫成 ${t.v}(items.begin(), items.end());`, ref: 'list' });
    const gt = a[2] && a[2].k === 'Greater'; return sort ? this.py('sortv', [x.f.o, this.node('Num', t, { v: (n === 'rbegin') !== !!gt ? -1 : 1 })], t, VOID) : this.py('revv', [x.f.o], t, VOID);
  }
  atom() {
    const t = this.cur, id = this.id, d = this.d, p = this.prev;
    if (t.t === 'num') { this.next(); return this.tag(this.node('Num', t, { v: t.v, ty: t.ty }), t); }
    if (t.t === 'str') { this.next(); let v = t.v; while (this.cur.t === 'str' && (id === 'c' || id === 'cpp')) v += this.next().v; return this.tag(this.node('Str', t, { v, ty: STR }), t); }
    if (t.t === 'tmpl') { this.next(); return this.tag(this.fmt(t, t.raw.replace(/\\n/g, '\n').replace(/\\`/g, '`'), /\$\{/), t); }
    if (t.t === 'op') {
      if (t.v === '(') {
        if (id === 'js') { const c = this.match3(this.p); if (c && this.toks[c + 1] && this.toks[c + 1].v === '=>') { const ps = this.paramsJs(); this.next(); return this.tag(this.arrow(t, ps), t); } }
        this.next(); const n = this.nob; this.nob = 0;
        if ((id === 'c' || id === 'cpp') && this.isType()) { const ty = this.type(); this.close(t, ')'); this.nob = n; const v = this.unary(); return this.tag(isN(ty) ? this.node('Cast', t, { v, to: ty.t, ty }) : v, t); } // (int) x
        if (this.is(')') && id === 'rs') { this.next(); this.nob = n; return this.tag(this.node('Const', t, { v: null, ty: VOID }), t); }
        const e = this.expr(); if (this.is(',') && id === 'rs') { const els = [e]; while (this.eat(',')) { if (this.is(')')) break; els.push(this.expr()); } this.close(t, ')'); this.nob = n; return this.tag(this.node('Tuple', t, { els, ty: T('tuple', { els: els.map(x => x.ty || ANY) }) }), t); }
        this.close(t, ')'); this.nob = n; return e.k === 'Name' ? e : Object.assign({}, e, { tok: t, src: undefined });
      }
      if (t.v === '[' && id !== 'c' && id !== 'cpp') {
        this.next(); const n = this.nob, els = []; this.nob = 0; while (!this.is(']')) { if (this.eat('...')) { const x = this.expr(); this.close(t, ']'); this.nob = n; return this.tag(this.py('list', [x], t), t); } els.push(this.expr()); if (id === 'rs' && els.length === 1 && this.eat(';')) { const k = this.expr(); this.close(t, ']'); this.nob = n; return this.tag(this.rep(t, els[0], k), t); } if (!this.eat(',')) break; } this.close(t, ']'); this.nob = n;
        return this.tag(this.node('List', t, { els, ty: listOf(els[0] && els[0].ty || ANY) }), t);
      }
      if (t.v === '{' && id === 'js') return this.tag(this.object(), t);
      if ((t.v === '|' || t.v === '||') && id === 'rs') return this.tag(this.closure(), t);
      if (t.v === '[' && id === 'cpp' && this.peek().v === ']' || t.v === '[' && id === 'cpp' && this.peek().v === '&') throw this.err(t, { title: '不支援 C++ 的 lambda', msg: '', hint: '把它寫成一般的函式。由大到小排序可以用 sort(items.rbegin(), items.rend());', ref: 'list' });
    }
    if (t.t === 'name') {
      const v = t.v, n = this.peek();
      if (v === 'true' || v === 'false') { this.next(); return this.tag(this.node('Const', t, { v: v === 'true', ty: BOOL }), t); }
      if (v === d.nil || (id === 'js' && v === 'undefined') || (id === 'cpp' && v === 'NULL')) { this.next(); return this.tag(this.node('Const', t, { v: null, ty: NILT }), t); }
      const al = { __proto__: null, True: 'true', False: 'false', TRUE: 'true', FALSE: 'false', None: d.nil, null: d.nil, nil: d.nil, nullptr: d.nil, NULL: d.nil, undefined: d.nil }[v];
      if (al && !this.lookup(v)) throw this.err(t, { title: `「${v}」在 ${d.name} 要寫成 ${al}`, msg: '這是其他語言的寫法。', hint: `改成 ${al}。`, fix: this.fixRep(t, t, al), ref: 'compare' });
      if (id === 'js') {
        if (n.v === '=>') { this.next(); this.next(); return this.tag(this.arrow(t, [{ tok: t, ty: ANY }]), t); }
        if (v === 'function') return this.tag(this.node('FnExpr', t, { d: this.fnJs(false), ty: T('fn') }), t);
        if (v === 'new') { this.next(); const c = this.next(), o = this.cur; if (!['Map', 'Array'].includes(c.v)) throw this.err(c, { title: `不支援 new ${c.v}`, msg: '', hint: '可以用的是 new Map() 和 new Array(5)。', ref: 'list' }); const a = this.eat('(') ? this.args(o) : []; return this.tag(c.v === 'Map' ? this.py('dict', [], t) : a.length ? this.py('blank', [a[0]], t) : this.node('List', t, { els: [] }), t); }
        if (['Math', 'console', 'Object', 'Number'].includes(v) && n.v === '.' && !this.lookup(v)) return this.tag(this.space(), t);
        if (v === 'typeof') throw this.err(t, { title: '不支援 typeof', msg: '', hint: '用 console.log 把值印出來看看。', ref: 'whatcan' });
      }
      if (id === 'rs') {
        if (v === 'if') { this.next(); const test = this.cond(t), a = this.is('{') ? this.one() : this.body(t); if (!this.eat('else')) throw this.err(t, { title: '當成值的 if 少了 else', msg: '要存進變數的 if,兩種情況都要有值。', hint: '例如 let x = if a { 1 } else { 2 };', ref: 'if' }); const b = this.is('if') ? this.atom() : this.one(); return this.tag(this.node('IfExp', t, { test, a, b, ty: a.ty && b.ty && a.ty.t === b.ty.t ? a.ty : ANY }), t); }
        if (v === 'match') return this.tag(this.match(true), t);
        if (n.v === '!' && !n.nl && n.col === t.end) return this.tag(this.macro(), t);
        if (n.v === '::') return this.tag(this.path(), t);
        if (v === 'move' && (n.v === '|' || n.v === '||')) { this.next(); return this.tag(this.closure(), t); }
      }
      if (id === 'cpp' && v === 'std' && n.v === '::') { this.next(); this.next(); return this.atom(); }
      if (id === 'cpp' && v === 'greater' && n.v === '<') { while (!this.is('(')) { if (this.cur.t === 'eof') break; this.next(); } const o = this.cur; if (this.eat('(')) this.close(o, ')'); return this.tag(this.node('Greater', t, {}), t); }
      if (id === 'cpp' && (v === 'vector' || v === 'pair' || v === 'map') && n.v === '<') { const ty = this.type(), o = this.cur; if (this.is('{')) return this.tag(this.braceInit(ty), t); if (this.eat('(')) return this.tag(ty.t === 'list' ? this.filled(o, this.args(o), ty) : (this.close(o, ')'), this.py('dict', [], t, ty)), t); }
      if ((id === 'c' || id === 'cpp') && ['int', 'double', 'float', 'bool'].includes(v) && n.v === '(') { this.next(); const o = this.next(), a = this.args(o); return this.tag(this.node('Cast', t, { v: a[0] || this.node('Num', t, { v: 0 }), to: CT[v].t, ty: CT[v] }), t); }
      if ((id === 'c' || id === 'cpp') && v === 'sizeof') { this.next(); const o = this.next(); if (this.isType()) { this.type(); this.close(o, ')'); return this.tag(this.node('Num', t, { v: 1, ty: INT }), t); } const x = this.expr(); this.close(o, ')'); return this.tag(this.node('SizeOf', t, { v: x, ty: INT }), t); }
      if ((id === 'c' || id === 'cpp') && v === 'printf' && !this.lookup(v)) return this.tag(this.printf(), t);
      if (!this.lookup(v) && !this.lib.funcs[v] && !this.lib.consts[v]) {
        const b = this.builtins()[v]; if (b && n.v === '(') { this.next(); const o = this.next(), f = NF[v] || PY[{ to_string: 'str', stoi: 'int', String: 'str', Number: 'float', parseInt: 'int', parseFloat: 'float', Boolean: 'bool' }[v] || v], a = this.args2(o); if (f && (a.length < f.min || a.length > f.max)) this.soft(t, { title: `${v} 的資料數量不對`, msg: '', hint: `例如 ${f.ex}`, ref: 'builtin' }); return this.tag(b(a, t), t); }
        if (d.kw.has(v)) { this.next(); throw this.err(t, { title: `「${v}」不能放在這裡`, msg: `${v} 是 ${d.name} 的關鍵字,不能當成值或名字。`, hint: ['if', 'while', 'for', 'let', 'int'].includes(v) ? `${v} 要寫在一句話的最前面。` : '檢查前面是不是少了東西。', ref: 'whatcan' }); }
        if (['lambda', 'print', 'println', 'printf', 'cout', 'console'].includes(v)) this.foreign(t);
      }
      this.next(); return this.name(t);
    }
    if (t.t === 'eof' || [';', '}'].includes(t.v) || (t.nl && t.t === 'op' && p !== t)) throw this.err(p, { title: '這一行還沒寫完', msg: `「${this.show(p)}」後面應該還有東西。`, hint: '把後面的內容補上,或刪掉多餘的符號。', ref: 'whatcan' });
    if (t.v === '=' && p.t === 'op' && '=<>!'.includes(String(p.v)[0])) throw this.err(t, { title: '等號太多或中間有空格', msg: '比較符號要連在一起寫。', hint: '寫成 ==、<= 或 >=,中間不要有空格。', fix: p.line === t.line ? { type: 'replace', line: t.line, text: rep(this.text(t.line), p.end, t.col, '') } : undefined, ref: 'compare' });
    throw this.err(t, { title: `「${this.show(t)}」前面少了東西`, msg: p && p.t === 'op' && p !== t ? `「${this.show(p)}」和「${this.show(t)}」之間應該要有一個值。` : '這個符號不能放在開頭。', hint: '補上缺少的值,或刪掉多餘的符號。', ref: 'whatcan' });
  }
  args2(o) { // sort(v.begin(), v.end()) 的 begin/end 不是真的方法
    if (this.id !== 'cpp') return this.args(o); const a = []; while (!this.is(')')) { if (this.cur.t === 'eof' || this.is(';')) break; const s = this.cur, q = this.peek(), m = this.peek(2); if (s.t === 'name' && q.v === '.' && /^r?(begin|end)$/.test(m.v) && this.peek(3).v === '(') { this.next(); this.next(); this.next(); const z = this.next(); this.close(z, ')'); a.push(this.node('Call', s, { f: this.node('Attr', m, { o: this.name(s), name: m.v }), args: [], kw: [] })); } else a.push(this.is('{') ? this.braceInit(ANY) : this.expr()); if (!this.eat(',')) break; } this.close(o, ')'); return a;
  }
  match3(p) { let n = 0; for (let k = p; k < this.toks.length; k++) { const v = this.toks[k].t === 'op' && this.toks[k].v; if (v === '(') n++; else if (v === ')' && --n === 0) return k; } return 0; }
  rep(t, v, k) { if (k.k === 'Num' && ['Num', 'Const', 'Str'].includes(v.k)) return this.node('Arr', t, { dims: [k], init: null, zero: v.v, ty: listOf(v.ty || ANY) }); return this.node('Fill', t, { v, n: k, ty: listOf(v.ty || ANY) }); }
  name(t) {
    const v = t.v, lib = this.lib, e = this.lookup(v);
    (this.allNames = this.allNames || new Set()); if (e) { this.allNames.add(v); return this.tag(this.node('Name', t, { id: e.key, nm: v, ty: e.kind === 'fn' ? T('fn') : e.ty, e }), t); }
    const x = lib.funcs[v] || lib.consts[v];
    if (x) {
      const n = this.tag(this.node('Name', t, { id: v, nm: v, lib: true, ty: lib.funcs[v] ? T('fn') : lib.consts[v].value.kind === 'dir' ? DIR : CROP }), t);
      if (x.locked) this.soft(t, { title: `「${v}」還沒解鎖`, msg: `要先在升級頁面取得「${x.locked}」,才能使用它。`, hint: `到「升級」購買「${x.locked}」,或先把這行刪掉。`, ref: v, goUpgrade: true });
      else if (lib.funcs[v] && !this.is('(') && ![',', ')'].includes(this.cur.v) && !(this.cur.t !== 'op' && !this.cur.nl)) this.soft(t, { title: `${v} 後面少了括號「()」`, msg: '只寫名字不會有動作,加上括號才是「執行這個指令」。', hint: `寫成 ${v}()`, fix: this.fixIns(t, t.end, '()'), ref: 'call' });
      else if (lib.funcs[v] && this.cur.v === ')' && this.prev === t && ['(', '!', '&&', '||'].includes(this.toks[this.p - 2] && this.toks[this.p - 2].v) && ['if', 'while', '!', '&&', '||'].includes((this.toks[this.p - 2].v === '(' ? this.toks[this.p - 3] : this.toks[this.p - 2] || {}).v)) this.soft(t, { title: `${v} 後面少了括號「()」`, msg: '沒有括號就只是「指令的名字」,不會真的執行。', hint: `寫成 ${v}()`, fix: this.fixIns(t, t.end, '()'), ref: 'call' });
      return n;
    }
    const n = this.tag(this.node('Name', t, { id: v, nm: v, ty: ANY, inFn: this.fns.length > 1 }), t); this.late.push({ n, tok: t }); return n;
  }
  object() {
    const o = this.next(), ks = [], vs = []; while (!this.is('}')) {
      const k = this.next(); if (k.t === 'op') throw this.err(k, { title: '物件裡要先寫名稱', msg: '每一項都是「名稱: 值」。', hint: '例如 { a: 1, b: 2 }', ref: 'dict' });
      ks.push(this.node('Str', k, { v: k.t === 'num' ? show(k.v, 'js') : k.v })); if (this.eat(':')) vs.push(this.expr()); else if (k.t === 'name' && (this.is(',') || this.is('}'))) vs.push(this.name(k)); else throw this.err(this.cur, { title: '物件少了冒號', msg: '每一項都是「名稱: 值」。', hint: '例如 { a: 1, b: 2 }', ref: 'dict' }); if (!this.eat(',')) break;
    } this.close(o, '}'); return this.node('Dict', o, { ks, vs, ty: ANY });
  }
  space() { // Math.floor、console.log
    const t = this.next(); this.next(); const n = this.next(), o = this.cur;
    if (t.v === 'Math' && n.v === 'PI') return this.node('Num', t, { v: Math.PI });
    const M = { Math: { floor: 'floor', ceil: 'ceil', round: 'round', sqrt: 'sqrt', pow: 'pow', trunc: 'trunc', abs: 'abs', max: 'max', min: 'min', random: 'random' }, console: { log: 'print' }, Object: { keys: 'keys', values: 'vals', entries: 'items' }, Number: {} }[t.v], f = Object.prototype.hasOwnProperty.call(M, n.v) && M[n.v];
    if (!f) { const k = near(String(n.v), Object.keys(M)); throw this.err(n, { title: `沒有 ${t.v}.${n.v}`, msg: '', hint: k ? `你是不是想寫 ${t.v}.${k}?` : '到圖鑑查看可以用的函式。', fix: k ? this.fixRep(n, n, k) : undefined, ref: 'builtin' }); }
    if (!this.eat('(')) throw this.err(n, { title: `${t.v}.${n.v} 後面少了括號`, msg: '', hint: `寫成 ${t.v}.${n.v}(…)`, fix: this.fixIns(n, n.end, '()'), ref: 'call' });
    if (this.is('...')) { this.next(); const a = this.expr(); this.close(o, ')'); return this.py(f, [a], t); }
    const a = this.args(o), q = NF[f] || PY[f]; if (a.length < q.min || a.length > q.max) this.soft(n, { title: `${t.v}.${n.v} 的資料數量不對`, msg: '', hint: `檢查括號裡的資料。`, ref: 'builtin' }); return this.py(f, a, t);
  }

  /* ---- 印出文字 ---- */
  sub(code, t) { // 字串裡的運算式:`${x}` 或 "{x}"
    const r = tokenize(code, this.d, t), s = [this.toks, this.p]; this.toks = r.toks; this.p = 0; let e; try { e = this.expr(); if (this.cur.t !== 'eof') throw this.leftover(this.toks[0]); } catch (x) { if (x.isLang) { x.line = t.line; x.col = t.col; x.len = t.end - t.col; x.fix = undefined; } throw x; } finally { [this.toks, this.p] = s; } return e;
  }
  fmt(t, s) { const parts = []; let i = 0, b = ''; while (i < s.length) { if (s[i] === '$' && s[i + 1] === '{') { let n = 1, j = i + 2; for (; j < s.length; j++) { if (s[j] === '{') n++; if (s[j] === '}' && --n === 0) break; } if (n) throw this.err(t, { title: '少了「}」', msg: '${ 的後面要有對應的 }。', hint: '例如 `有 ${n} 個`', ref: 'string' }); if (b) parts.push(b); b = ''; const c = s.slice(i + 2, j); if (!c.trim()) throw this.err(t, { title: '${ } 裡面是空的', msg: '', hint: '在大括號裡放變數名稱。', ref: 'string' }); parts.push({ e: this.sub(c, t) }); i = j + 1; } else b += s[i++]; } if (b) parts.push(b); return this.node('FStr', t, { parts, ty: STR }); }
  noList(e, t) { const k = e.ty && e.ty.t; if (['list', 'dict', 'tuple'].includes(k)) this.soft(e.tok || t, { title: `不能直接印出整個${TZH[k]}`, msg: `${this.d.name} 一次只能印出一個值。`, hint: '用 for 迴圈,把裡面的東西一個一個印出來。', ref: 'print' }); if (k === 'void') this.soft(e.tok || t, { title: '這個函式沒有回傳值', msg: '沒有東西可以印出來。', hint: '檢查呼叫的是不是正確的函式。', ref: 'def' }); }
  cout() {
    const t = this.cur; if (this.eat('std')) this.next(); this.next(); const parts = [];
    if (!this.is('<<')) throw this.err(this.is('>>') ? this.cur : t, { title: 'cout 後面要接「<<」', msg: '<< 的意思是把右邊的東西送出去。', hint: '寫成 cout << n << endl;', fix: ['>>', '<', '('].includes(this.cur.v) && this.cur.v !== '(' ? this.fixRep(this.cur, this.cur, '<<') : undefined, ref: 'print' });
    while (this.eat('<<')) { if (this.is('std') && this.peek(2).v === 'endl') { this.next(); this.next(); } if (this.is('endl')) { this.next(); parts.push('\n'); continue; } const e = this.add(); this.noList(e, t); parts.push({ e, bit: true }); }
    if (['str', 'name', 'num'].includes(this.cur.t) && !this.cur.nl || this.is(',') || this.is('+')) throw this.err(this.cur, { title: '中間少了「<<」', msg: '每個要印出的東西之間都要有 <<。', hint: '補上 <<。', fix: this.is(',') ? this.fixRep(this.cur, this.cur, ' <<') : this.fixIns(this.cur, this.cur.col, '<< '), ref: 'print' });
    return this.node('Expr', t, { v: this.say(t, parts) });
  }
  say(t, parts) { for (let i = parts.length - 1; i >= 0; i--) { const l = parts[i]; if (typeof l !== 'string') { if (l.e.k === 'Str' && i === parts.length - 1) { parts[i] = l.e.v; i++; continue; } break; } if (/\n$/.test(l)) { parts[i] = l.slice(0, -1); return this.py('print', [this.node('FStr', t, { parts, ty: STR })], t, VOID); } break; } const p = this.py('print', [this.node('FStr', t, { parts, ty: STR })], t, VOID); p.more = true; return p; }
  printf() {
    const t = this.next(), o = this.next(), f = this.cur; if (o.v !== '(') throw this.err(t, { title: 'printf 後面少了括號', msg: '', hint: '寫成 printf("你好\\n");', ref: 'print' });
    if (f.t !== 'str') { let k = this.p, n = 1; for (; n && this.toks[k].t !== 'eof' && this.toks[k].line === t.line; k++) { if (this.toks[k].v === '(') n++; if (this.toks[k].v === ')') n--; } const e = this.cur.v === ')' ? null : this.expr(), s = e && this.spec(e.ty || INT); throw this.err(f, { title: 'printf 的第一個資料要是格式文字', msg: 'C 要先說明印出來的樣子,%d 代表整數,%s 代表文字。', hint: s ? `寫成 printf("${s}\\n", …);` : '例如 printf("%d\\n", n);', fix: s && n === 0 ? this.fixIns(f, f.col, `"${s}\\n", `) : undefined, ref: 'print' }); }
    const a = this.args(o), s = a[0].v; let k = 1; const parts = []; let last = 0; const re = /%(%|(-?0?\d*)(\.\d+)?(ld|lld|zu|lu|lf|[diufsceg]))|%/g; let m;
    while ((m = re.exec(s))) {
      if (m.index > last) parts.push(s.slice(last, m.index)); last = m.index + m[0].length; if (m[0] === '%%') { parts.push('%'); continue; }
      if (m[0] === '%') throw this.err(f, { title: '看不懂 % 後面的字', msg: '% 後面要接一個字母,說明要印什麼。', hint: '%d 整數、%f 小數、%s 文字。想印出 % 本身要寫 %%。', ref: 'print' });
      const e = a[k++]; if (!e) throw this.err(f, { title: 'printf 的資料不夠', msg: `格式文字裡有 ${(s.match(/%[^%]/g) || []).length} 個 %,後面卻只有 ${a.length - 1} 個值。`, hint: '每一個 % 都要有一個對應的值。', ref: 'print' });
      this.noList(e, t); const want = /[fge]$/.test(m[4]) ? 'f' : /[sc]$/.test(m[4]) ? 's' : 'd', ty = (e.ty || ANY).t, ok = ty === 'any' || ty === 'nil' || (want === 'f' ? ty === 'float' : want === 's' ? ['str', 'crop', 'dir'].includes(ty) : ty === 'int' || ty === 'bool');
      if (!ok && !['list', 'dict', 'void', 'fn', 'tuple'].includes(ty)) { const r = this.spec(e.ty); this.soft(f, { title: `${m[0]} 和要印的東西不合`, msg: `${m[0]} 用來印${{ f: '小數', s: '文字', d: '整數' }[want]},但第 ${k - 1} 個值是${TZH[ty]}。`, hint: `把 ${m[0]} 改成 ${r}。`, fix: f.line === t.line ? { type: 'replace', line: f.line, text: this.text(f.line).replace(m[0], r) } : undefined, ref: 'print' }); }
      parts.push({ e, bit: true, fmt: want === 'f' ? (m[3] || '.6') + 'f' : null });
    }
    if (last < s.length) parts.push(s.slice(last)); if (k < a.length) this.soft(a[k].tok || t, { title: 'printf 的資料太多', msg: `格式文字裡的 % 只有 ${k - 1} 個,後面卻有 ${a.length - 1} 個值。`, hint: '在格式文字裡補上 %d 或 %s。', ref: 'print' });
    return this.say(t, parts);
  }
  spec(ty) { return { float: '%f', str: '%s', crop: '%s', dir: '%s' }[ty.t] || '%d'; }
  macro() {
    const t = this.next(), b = this.next(), o = this.next(), v = t.v;
    if (v === 'vec') { if (o.v !== '[') throw this.err(b, { title: 'vec! 要用中括號', msg: '', hint: '例如 vec![1, 2, 3]', ref: 'list' }); this.p--; return this.atom(); }
    if (!['println', 'print', 'format', 'eprintln', 'dbg'].includes(v)) { const k = near(v, ['println', 'format', 'vec']); throw this.err(t, { title: `不認得 ${v}!`, msg: '可以用的有 println!、format! 和 vec!。', hint: k ? `你是不是想寫 ${k}!?` : '檢查名稱有沒有拼錯。', fix: k ? this.fixRep(t, t, k) : undefined, ref: 'print' }); }
    if (o.v !== '(') throw this.err(b, { title: `${v}! 後面少了括號`, msg: '', hint: '例如 println!("{}", n);', ref: 'print' });
    const f = this.cur; if (f.v === ')') { this.next(); return this.py('print', [this.node('Str', t, { v: '' })], t, VOID); }
    if (f.t !== 'str') { throw this.err(f, { title: `${v}! 的第一個資料要是格式文字`, msg: '先用雙引號寫出樣子,裡面的 {} 會換成後面的值。', hint: `寫成 ${v}!("{}", …)`, fix: this.fixIns(f, f.col, '"{}", '), ref: 'print' }); }
    const a = this.args(o), s = a[0].v, parts = []; let k = 1, i = 0, buf = '', used = new Set();
    while (i < s.length) {
      if (s.substr(i, 2) === '{{') { buf += '{'; i += 2; continue; } if (s.substr(i, 2) === '}}') { buf += '}'; i += 2; continue; }
      if (s[i] === '}') throw this.err(f, { title: '多了一個「}」', msg: '格式文字裡的 { } 要成對。', hint: '想印出大括號本身,要寫 }}。', ref: 'print' });
      if (s[i] !== '{') { buf += s[i++]; continue; }
      const j = s.indexOf('}', i); if (j < 0) throw this.err(f, { title: '格式文字少了「}」', msg: '大括號要成對。', hint: '例如 "有 {} 個"', ref: 'print' });
      const [nm, sp = ''] = s.slice(i + 1, j).split(':'), dec = /\.(\d+)/.exec(sp); let e; if (buf) parts.push(buf); buf = ''; i = j + 1;
      if (nm.trim() === '') { e = a[k]; used.add(k++); if (!e) throw this.err(f, { title: `${v}! 的資料不夠`, msg: `格式文字裡的 {} 比後面的值還多。`, hint: '每一個 {} 都要有一個對應的值。', ref: 'print' }); } else if (/^\d+$/.test(nm)) { e = a[+nm + 1]; used.add(+nm + 1); if (!e) throw this.err(f, { title: `沒有第 ${nm} 個值`, msg: '', hint: '編號從 0 開始。', ref: 'print' }); } else e = this.sub(nm, f);
      if (e.ty && ['list', 'dict', 'tuple'].includes(e.ty.t) && !sp.includes('?')) this.soft(f, { title: `印出${TZH[e.ty.t]}要用 {:?}`, msg: '{} 只能印出單一個值。', hint: '把 {} 改成 {:?}。', fix: f.line === t.line && nm === '' && (s.match(/\{\}/g) || []).length === 1 ? { type: 'replace', line: f.line, text: this.text(f.line).replace('{}', '{:?}') } : undefined, ref: 'print' }); if (e.ty && e.ty.t === 'void') this.noList(e, f);
      parts.push({ e, fmt: dec ? dec[0] + 'f' : null, dbg: sp.includes('?') });
    }
    if (buf) parts.push(buf); for (let q = 1; q < a.length; q++) if (!used.has(q)) { this.soft(a[q].tok || t, { title: `${v}! 的資料太多`, msg: '有些值沒有對應的 {}。', hint: '在格式文字裡補上 {}。', ref: 'print' }); break; }
    if (v === 'println' || v === 'eprintln') parts.push('\n'); return v === 'format' ? this.node('FStr', t, { parts, ty: STR }) : this.say(t, parts);
  }
  path() { // Vec::new()、String::from()、std::cmp::max()
    const t = this.next(), seg = [t.v]; while (this.eat('::')) { if (this.eat('<')) { this.type(); this.gt(); continue; } seg.push(this.next().v); }
    const n = seg[seg.length - 1], o = this.cur, w = seg.slice(-2).join('::'); if (seg.includes('Ordering') && n in ord) return this.node('Num', t, { v: ord[n] }); if (/^(i32|i64|usize|u32)$/.test(seg[0]) && (n === 'MAX' || n === 'MIN')) return this.node('Num', t, { v: n === 'MAX' ? 2147483647 : -2147483648, ty: INT });
    if (!this.eat('(')) throw this.err(t, { title: `看不懂 ${seg.join('::')}`, msg: '', hint: '檢查名稱有沒有拼錯。', ref: 'whatcan' }); const a = this.args(o);
    if (w === 'Vec::new' || w === 'Vec::with_capacity') return this.node('List', t, { els: [], ty: listOf(ANY) }); if (w === 'String::new') return this.node('Str', t, { v: '', ty: STR }); if (w === 'String::from' || w === 'Some') return a[0] ? Object.assign(a[0], { ty: STR }) : this.node('Str', t, { v: '', ty: STR });
    if (w === 'HashMap::new') return this.py('dict', [], t, T('dict', { of: ANY, key: ANY })); if (n === 'max' || n === 'min') return this.py(n, a, t, a[0] && a[0].ty); if (n === 'pow' && a.length === 2) return this.py('pow', a, t, a[0].ty); if (n === 'abs') return this.py('abs', a, t, a[0] && a[0].ty);
    throw this.err(t, { title: `不支援 ${seg.join('::')}`, msg: '這是簡化過的 Rust,沒有這個功能。', hint: '常用的有 Vec::new()、String::from()、HashMap::new()。', ref: 'whatcan' });
  }
}

function compile(src, lang, lib) {
  let p; try { p = new Parser(src.replace(/\r\n?/g, '\n'), D[lang], lib); return { prog: p.program(), error: null }; }
  catch (e) { if (e.isLang) return { prog: null, error: e }; throw e; }
}
const api = { compile, D, TZH };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Brace = api;
void Native; void Tuple;
})(typeof self !== 'undefined' ? self : this);
