/* 語言登記處:編譯、提示文字轉換、範例翻譯、圖鑑內容、編輯器設定。
   圖鑑的範例以 Python 版為準,由 emit() 翻成其他語言;翻不好的(清單、字典、印字串等)在 OV 裡手寫。 */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports;
const Lang = node ? require('./lang.js') : root.Lang, Brace = node ? require('./brace.js') : root.Brace, Blocks = node ? require('./blocks.js') : root.Blocks, { build, local } = node ? require('./recipe.js') : root.Recipe, Data = node ? require('./data.js') : root.Data;

const LANGS = [
  { id: 'bk', name: '積木', tag: '積木', desc: '簡單模式。不用打字,把積木拼起來就能執行', sample: 'harvest()' },
  { id: 'py', name: 'Python', tag: 'Py', desc: '最接近說話的方式,適合第一次寫程式', sample: 'while True:\n    harvest()' },
  { id: 'js', name: 'JavaScript', tag: 'JS', desc: '網頁使用的語言,寫法自由', sample: 'while (true) {\n  harvest();\n}' },
  { id: 'c', name: 'C', tag: 'C', desc: '要寫型別和分號,貼近電腦的運作方式', sample: 'int n = 3;\nharvest();' },
  { id: 'cpp', name: 'C++', tag: 'C++', desc: 'C 再加上 vector、string 等好用工具', sample: 'vector<int> v;\nharvest();' },
  { id: 'rs', name: 'Rust', tag: 'Rust', desc: '規矩最嚴格,能提早抓出錯誤', sample: 'let mut n = 3;\nharvest();' }
];
const LG = { __proto__: null }; LANGS.forEach(l => LG[l.id] = l);
const NIL = { bk: 'None', py: 'None', c: 'NULL', cpp: 'nullptr', rs: 'None', js: 'null' };
const PRINT = { bk: '「說」', py: 'print', c: 'printf', cpp: 'cout', rs: 'println!', js: 'console.log' };
const valid = l => LG[l] ? l : 'py';

function compile(src, lang, lib) { const r = lang === 'bk' ? Blocks.compile(src, lib) : lang === 'py' || !LG[lang] ? Lang.compile(src, lib) : Brace.compile(src, lang, lib); if (r.error) locErr(r.error, lang); return r; }

/* ---------- 把說明文字裡的 Python 寫法換成該語言 ---------- */
function cond(s, l) {
  const len = { c: x => x + ' 的格數', cpp: x => x + '.size()', rs: x => x + '.len()', js: x => x + '.length' }[l];
  return s.replace(/\bnot /g, '!').replace(/ and /g, ' && ').replace(/ or /g, ' || ').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, NIL[l]).replace(/\blen\((\w+)\)/g, (m, x) => len(x));
}
const TOINT = { c: '(int) x', cpp: '(int) x', rs: 'x as i32', js: 'Math.floor(x)' };
const RULES = [
  [/這裡需要清單、文字或 range\(…\)。/g, () => '這裡需要一串東西,例如清單。'],
  [/想重複 (\S+) 次,用 range\(\S+\)。/g, (l, n) => `想重複 ${n} 次,用 for 迴圈。`],
  [/用 \/\/ 做整數除法(,就不會有小數|,或用 int\(…\) 去掉小數)。/g, l => `轉成整數再用,例如 ${TOINT[l]}。`],
  [/可以先用 len\(\) 查有幾個。/g, l => l === 'c' ? '檢查迴圈有沒有多跑一圈。' : `可以先用 ${{ cpp: '.size()', rs: '.len()', js: '.length' }[l]} 查有幾個。`],
  [/先用 len\(\) 確認清單裡有東西。/g, () => '先確認清單裡有東西。'],
  [/要把數字接在文字後面,先用 str\(數字\) 轉成文字,或用 print\("數量", n\) 的寫法。/g, l => ({ c: '用 printf 把它們一起印出來。', cpp: '先用 to_string(數字) 轉成文字。', rs: '用 format!("{}{}", a, b) 組合文字。', js: '檢查兩邊的值是不是你想要的。' }[l])],
  [/用 print 把兩邊印出來/g, l => `用 ${PRINT[l]} 把兩邊印出來`],
  [/在使用之前先寫 (\S+) = 0\(或其他起始值\)。/g, (l, n) => `宣告時就給它一個值,例如 ${{ c: 'int ', cpp: 'int ', rs: 'let mut ', js: 'let ' }[l]}${n} = 0;`],
  [/先用 if key in data: 檢查,或用 \.get\(key, 0\)。/g, l => `先用 ${{ c: 'if', cpp: 'if (data.count(key))', rs: 'if data.contains_key(&key)', js: 'if (data.has(key))' }[l]} 檢查。`],
  [/改用數字、文字,或用小括號包起來的座標,例如 \(x, y\)。/g, l => l === 'rs' ? '改用數字、文字或座標 (x, y)。' : l === 'js' ? '改用文字,例如 `${x},${y}`。' : '改用數字或文字。'],
  [/你可能把 (\S+) 拿去當變數名稱了,換一個名字。/g, () => '檢查名字是不是和變數重複了。'],
  [/行的 def /g, () => '行的 '],
  [/縮排的部分/g, () => '大括號裡的部分'],
  [/for x in items:/g, l => ({ c: 'for (int i = 0; i < n; i++)', cpp: 'for (int x : items)', rs: 'for x in items', js: 'for (const x of items)' }[l])],
  [/\bwhile True:/g, l => l === 'rs' ? 'loop' : 'while (true)'],
  [/\bif ([\w(!][^:\u3400-\u9fff\u300c\u300d`]*?):(?!:)/g, (l, c) => l === 'rs' ? `if ${cond(c, l)}` : `if (${cond(c, l)})`],
  [/\bwhile ([\w(!][^:\u3400-\u9fff\u300c\u300d`]*?):(?!:)/g, (l, c) => l === 'rs' ? `while ${cond(c, l)}` : `while (${cond(c, l)})`],
  [/用 def 把/g, l => `用${{ c: '函式', cpp: '函式', rs: ' fn ', js: ' function ' }[l]}把`],
  [/\bTrue\b/g, () => 'true'], [/\bFalse\b/g, () => 'false'], [/\bNone(?=\W|$)/g, l => NIL[l]]
];
function loc(s, l) {
  if (!s || l === 'py' || !LG[l]) return s; if (l === 'bk') return Blocks.say(s);
  for (const [re, f] of RULES) s = s.replace(re, (...m) => f(l, ...m.slice(1)));
  return l === 'c' ? s.replace(/清單/g, '陣列') : s;
}
function locErr(e, l) { if (l !== 'py' && !e.loc) { e.loc = true; const m = l === 'bk' && !e.fix && /^「([^」]+)」還沒有值$/.exec(e.title); if (m) e.fix = { type: 'insert', line: 1, text: m[1] + ' = 0' }; for (const k of ['title', 'msg', 'hint']) e[k] = loc(e[k], l); } return e; }

/* ---------- 把 Python 範例翻成其他語言 ---------- */
const FLOATS = new Set(['get_water', 'get_time', 'random']), BOOLS = new Set(['move', 'harvest', 'can_harvest', 'till', 'plant', 'water', 'is_tilled', 'spawn']), CROPN = new Set(['Grass', 'Rice', 'SweetPotato', 'Pineapple', 'Tea']), DIRN = new Set(['Up', 'Down', 'Left', 'Right']);
class Emitter {
  constructor(src, lang, lib) {
    const r = Lang.compile(src, lib); if (r.error) throw r.error; this.l = lang; this.out = []; this.src = src.split('\n'); this.prog = r.prog; this.fns = new Map(); this.vars = [new Map()]; this.cm = new Map(); this.last = 0;
    this.src.forEach((t, i) => { const m = /^((?:[^#"']|"[^"]*"|'[^']*')*)#\s?(.*)$/.exec(t); if (m) this.cm.set(i + 1, { own: !m[1].trim(), t: m[2] }); });
    r.prog.body.forEach(s => s.k === 'Def' && this.fns.set(s.name, { d: s, ps: s.params.map(() => null), ret: null, vars: new Map() }));
    for (let i = 0; i < 3; i++) this.infer(r.prog.body, this.vars[0], null);
  }
  bad(w) { throw new Error('emit: ' + w); }
  ty(e, v) {
    const g = this.vars[0]; switch (e && e.k) {
      case 'Num': return Number.isInteger(e.v) ? 'int' : 'float'; case 'Str': case 'FStr': return 'str'; case 'Const': return e.v === null ? null : 'bool'; case 'Compare': case 'Bool': case 'Not': return 'bool'; case 'Neg': return this.ty(e.v, v);
      case 'Name': return CROPN.has(e.id) ? 'crop' : DIRN.has(e.id) ? 'dir' : v.get(e.id) || g.get(e.id) || null; case 'IfExp': return this.ty(e.a, v) || this.ty(e.b, v);
      case 'Bin': { const a = this.ty(e.a, v), b = this.ty(e.b, v); return e.op === '/' || a === 'float' || b === 'float' ? 'float' : a === 'str' ? 'str' : 'int'; }
      case 'Call': { const n = e.f.id; if (this.fns.has(n)) return this.fns.get(n).ret; return FLOATS.has(n) ? 'float' : BOOLS.has(n) ? 'bool' : n === 'get_crop' ? 'crop' : n === 'max' || n === 'min' || n === 'abs' ? (e.args.some(a => this.ty(a, v) === 'float') ? 'float' : 'int') : 'int'; }
    } return null;
  }
  infer(l, v, f) {
    const walk = (e) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) return e.forEach(walk); if (e.k === 'Call' && e.f.k === 'Name' && this.fns.has(e.f.id)) { const q = this.fns.get(e.f.id); e.args.forEach((a, i) => q.ps[i] = q.ps[i] || this.ty(a, v)); } if (e.k === 'Call' && e.f.id === 'spawn' && e.args[0] && this.fns.has(e.args[0].id)) { const q = this.fns.get(e.args[0].id); e.args.slice(1).forEach((a, i) => q.ps[i] = q.ps[i] || this.ty(a, v)); } for (const k in e) if (k !== 'locals' && e[k] && typeof e[k] === 'object' && k !== 'body' && k !== 'orelse') walk(e[k]); };
    for (const s of l) {
      if (s.k === 'Def') { const q = this.fns.get(s.name); s.params.forEach((p, i) => q.vars.set(p.name, q.ps[i] || 'int')); this.infer(s.body, q.vars, q); continue; }
      walk(s); if (s.k === 'Assign') for (const t of s.targets) { if (t.k !== 'Name') continue; const own = !f || s && f.d.locals.has(t.id), m = own ? v : this.vars[0]; m.set(t.id, m.get(t.id) || this.ty(s.v, v)); }
      if (s.k === 'For' && s.target.k === 'Name') v.set(s.target.id, s.iter.k === 'List' ? this.ty(s.iter.els[0], v) : 'int');
      if (s.k === 'Return' && f && s.v) f.ret = f.ret || this.ty(s.v, v); if (s.body) this.infer(s.body, v, f); if (s.orelse) this.infer(s.orelse, v, f);
    }
  }
  tn(t) { const l = this.l; return l === 'rs' ? { int: 'i32', float: 'f64', bool: 'bool', str: 'String', crop: 'Crop', dir: 'Dir' }[t] || 'i32' : { int: 'int', float: 'double', bool: 'bool', str: l === 'c' ? 'const char*' : 'string', crop: 'Crop', dir: 'Dir' }[t] || 'int'; }
  // 優先順序:1 || 2 && 3 == 4 < 5 + 6 * 7 一元 8 後綴
  ex(e, v, p = 0) {
    const w = (q, s) => q < p ? `(${s})` : s, l = this.l;
    switch (e.k) {
      case 'Num': return w(e.v < 0 ? 7 : 9, String(e.v)); case 'Str': return JSON.stringify(e.v); case 'Const': return e.v === null ? NIL[l] : String(e.v); case 'Name': return e.id;
      case 'Neg': return w(7, '-' + this.ex(e.v, v, 7)); case 'Not': return w(7, '!' + this.ex(e.v, v, 7)); case 'Bool': { const q = e.op === 'or' ? 1 : 2; return w(q, this.ex(e.a, v, q) + (q === 1 ? ' || ' : ' && ') + this.ex(e.b, v, q + (e.b.k === 'Bool' ? 1 : 0))); }
      case 'Compare': { let a = e.a; const r = e.ops.map((o, i) => { if (/in/.test(o)) this.bad('in'); const s = `${this.ex(a, v, 5)} ${o}${l === 'js' && /^[=!]=$/.test(o) ? '=' : ''} ${this.ex(e.rs[i], v, 5)}`; a = e.rs[i]; return s; }); return r.length > 1 ? w(2, r.join(' && ')) : w(3, r[0]); }
      case 'Bin': { if (e.op === '**') this.bad('**'); if (e.op === '/') { if (this.ty(e.a, v) !== 'float' && this.ty(e.b, v) !== 'float' && l !== 'js') this.bad('/'); return w(6, `${this.ex(e.a, v, 6)} / ${this.ex(e.b, v, 7)}`); }
        if (e.op === '//') return l === 'js' ? `Math.floor(${this.ex(e.a, v, 6)} / ${this.ex(e.b, v, 7)})` : w(6, `${this.ex(e.a, v, 6)} / ${this.ex(e.b, v, 7)}`);
        if (e.op === '%' && e.a.k === 'Bin' && e.a.op === '-') return w(6, `(${this.ex(e.a, v, 5)} + ${this.ex(e.b, v, 6)}) % ${this.ex(e.b, v, 7)}`); // 其他語言的 % 會留下負號
        const q = '+-'.includes(e.op) ? 5 : 6; return w(q, `${this.ex(e.a, v, q)} ${e.op} ${this.ex(e.b, v, q + 1)}`); }
      case 'IfExp': return l === 'rs' ? `if ${this.ex(e.test, v)} { ${this.ex(e.a, v)} } else { ${this.ex(e.b, v)} }` : w(0, `${this.ex(e.test, v, 1)} ? ${this.ex(e.a, v)} : ${this.ex(e.b, v)}`);
      case 'Call': { if (e.f.k !== 'Name' || e.kw.length) this.bad('call'); const n = e.f.id, a = e.args.map(x => this.ex(x, v)); if (n === 'print') this.bad('print'); if (['max', 'min', 'abs'].includes(n)) return l === 'js' ? `Math.${n}(${a.join(', ')})` : l === 'rs' ? `${this.ex(e.args[0], v, 8)}.${n}(${a.slice(1).join(', ')})` : `${n}(${a.join(', ')})`; if (Lang.PYNAMES.includes(n) && !['random', 'randint'].includes(n)) this.bad(n); return `${n}(${a.join(', ')})`; }
    } this.bad(e.k);
  }
  print(args, v) {
    const l = this.l, parts = []; const put = x => { if (typeof x === 'string' && typeof parts[parts.length - 1] === 'string') parts[parts.length - 1] += x; else parts.push(x); };
    if (l === 'js' && !args.some(a => a.k === 'FStr')) return `console.log(${args.map(a => this.ex(a, v)).join(', ')});`;
    args.forEach((a, i) => { if (i) put(' '); if (a.k === 'Str') put(a.v); else if (a.k === 'FStr') a.parts.forEach(p => put(typeof p === 'string' ? p : p.e)); else put(a); });
    const q = s => JSON.stringify(s).slice(1, -1);
    if (l === 'js') return 'console.log(`' + parts.map(p => typeof p === 'string' ? p : '${' + this.ex(p, v) + '}').join('') + '`);';
    if (l === 'cpp') return `cout << ${parts.map(p => typeof p === 'string' ? `"${q(p)}"` : this.ex(p, v, 5)).concat('endl').join(' << ')};`;
    const es = parts.filter(p => typeof p !== 'string').map(p => ', ' + this.ex(p, v)).join(''), sp = p => ({ float: '%.1f', str: '%s', crop: '%s', dir: '%s' }[this.ty(p, v)] || '%d');
    return l === 'rs' ? `println!("${parts.map(p => typeof p === 'string' ? q(p).replace(/[{}]/g, '$&$&') : '{}').join('')}"${es});` : `printf("${parts.map(p => typeof p === 'string' ? q(p).replace(/%/g, '%%') : sp(p)).join('')}\\n"${es});`;
  }
  comments(n, ind) { for (let i = this.last + 1; i < n; i++) { const c = this.cm.get(i); if (c && c.own) { if (i > 1 && !this.src[i - 2].trim() && this.out.length) this.out.push(''); this.out.push(ind + '// ' + c.t); } } if (n > 1 && this.src[n - 2] !== undefined && !this.src[n - 2].trim() && this.out.length && this.out[this.out.length - 1] !== '') this.out.push(''); }
  put(s, n, ind) { const c = this.cm.get(n); this.out.push(ind + s + (c && !c.own ? ' // ' + c.t : '')); this.last = Math.max(this.last, n); }
  count(l, n) { let c = 0; const w = x => { for (const s of x) { if (s.k === 'Assign') c += s.targets.filter(t => t.id === n).length; if (s.k === 'Aug' && s.target.id === n) c += 2; if (s.k !== 'Def' && s.body) w(s.body); if (s.k === 'Def' && !s.locals.has(n)) w(s.body); if (s.orelse) w(s.orelse); } }; w(l); return c; }
  block(l, ind, v, seen, top) { for (const s of l) this.st(s, ind, v, seen, top); }
  st(s, ind, v, seen, top) {
    const l = this.l, n = s.line, P = x => l === 'rs' ? x : `(${x})`, sub = (b, i2 = ind + '    ') => this.block(b, i2, v, new Set(seen), top); this.comments(n, ind);
    switch (s.k) {
      case 'Pass': case 'Global': return;
      case 'Expr': if (s.v.k === 'Call' && s.v.f.id === 'print') return this.put(this.print(s.v.args, v), n, ind); return this.put(this.ex(s.v, v) + ';', n, ind);
      case 'Assign': { if (s.targets.length !== 1 || s.targets[0].k !== 'Name') this.bad('assign'); const t = s.targets[0].id; let d = ''; if (!seen.has(t) && !(this.vars[0].has(t) && v !== this.vars[0] && this.gseen.has(t) && !v.has(t))) { seen.add(t); if (v === this.vars[0]) this.gseen.add(t); d = l === 'js' ? 'let ' : l === 'rs' ? (this.count(top, t) > 1 ? 'let mut ' : 'let ') : this.tn(v.get(t)) + ' '; } return this.put(`${d}${t} = ${this.ex(s.v, v)};`, n, ind); }
      case 'Aug': return this.put(s.v.k === 'Num' && s.v.v === 1 && l !== 'rs' && '+-'.includes(s.op) ? `${s.target.id}${s.op}${s.op};` : `${s.target.id} ${s.op}= ${this.ex(s.v, v)};`, n, ind);
      case 'If': { let c = s, h = 'if'; for (;;) { this.put(`${h} ${P(this.ex(c.test, v))} {`, c.line, ind); sub(c.body); if (c.orelse.length === 1 && c.orelse[0].k === 'If' && /^\s*elif/.test(this.src[c.orelse[0].line - 1])) { c = c.orelse[0]; h = '} else if'; continue; } if (c.orelse.length) { this.out.push(ind + '} else {'); sub(c.orelse); } break; } this.out.push(ind + '}'); return; }
      case 'While': this.put(l === 'rs' && s.test.k === 'Const' && s.test.v ? 'loop {' : `while ${P(this.ex(s.test, v))} {`, n, ind); sub(s.body); this.out.push(ind + '}'); return;
      case 'For': { const i = s.target.id; if (s.iter.k === 'List') { const a = s.iter.els.map(x => this.ex(x, v)).join(', '), t = this.tn(this.ty(s.iter.els[0], v)); if (l === 'c') { this.put(`${t} list[] = {${a}};`, n, ind); this.out.push(`${ind}for (int i = 0; i < ${s.iter.els.length}; i++) {`, `${ind}    ${t} ${i} = list[i];`); } else this.put(l === 'js' ? `for (const ${i} of [${a}]) {` : l === 'rs' ? `for ${i} in [${a}] {` : `for (${t} ${i} : vector<${t}>{${a}}) {`, n, ind); }
        else { if (s.iter.k !== 'Call' || s.iter.f.id !== 'range' || s.iter.args.length > 2) this.bad('for'); const a = s.iter.args.map(x => this.ex(x, v, 5)), lo = a.length > 1 ? a[0] : '0', hi = a[a.length - 1]; this.put(l === 'rs' ? `for ${i} in ${lo}..${hi} {` : `for (${l === 'js' ? 'let' : 'int'} ${i} = ${lo}; ${i} < ${hi}; ${i}++) {`, n, ind); }
        sub(s.body); this.out.push(ind + '}'); return; }
      case 'Def': { const f = this.fns.get(s.name), ps = s.params.map((p, i) => l === 'js' ? p.name : l === 'rs' ? `${p.name}: ${this.tn(f.ps[i])}` : `${this.tn(f.ps[i])} ${p.name}`).join(', '); this.put(l === 'js' ? `function ${s.name}(${ps}) {` : l === 'rs' ? `fn ${s.name}(${ps})${f.ret ? ' -> ' + this.tn(f.ret) : ''} {` : `${f.ret ? this.tn(f.ret) : 'void'} ${s.name}(${ps}) {`, n, ind); this.block(s.body, ind + '    ', f.vars, new Set(s.params.map(p => p.name)), s.body); this.out.push(ind + '}'); return; }
      case 'Return': return this.put(s.v ? `return ${this.ex(s.v, v)};` : 'return;', n, ind); case 'Break': return this.put('break;', n, ind); case 'Continue': return this.put('continue;', n, ind);
    } this.bad(s.k);
  }
  run() { this.gseen = new Set(); this.block(this.prog.body, '', this.vars[0], new Set(), this.prog.body); this.comments(this.src.length + 1, ''); return this.out.join('\n'); }
}
const OPEN = (() => { const f = { __proto__: null }, c = { __proto__: null }, A = [0, 99]; ['move', 'harvest', 'can_harvest', 'till', 'plant', 'water', 'get_water', 'measure', 'get_crop', 'is_tilled', 'get_x', 'get_y', 'get_size', 'get_item', 'get_time', 'wait', 'spawn', 'wait_all', 'get_idle'].forEach(k => f[k] = { min: A[0], max: A[1] }); [...CROPN].forEach(k => c[k] = { value: { kind: 'crop', name: k } }); [...DIRN].forEach(k => c[k] = { value: { kind: 'dir', name: k } }); return { funcs: f, consts: c }; })();
function emit(src, lang) { return lang === 'py' || lang === 'bk' ? src : new Emitter(src, lang, OPEN).run(); }

/* ---------- 翻不了、或該語言有更好寫法的範例 ---------- */
const GOTO = {
  c: 'void go_to(int x, int y) {\n    int n = get_size();\n    while (get_x() != x) {\n        if ((x - get_x() + n) % n <= n / 2) move(Right);\n        else move(Left);\n    }\n    while (get_y() != y) {\n        if ((y - get_y() + n) % n <= n / 2) move(Up);\n        else move(Down);\n    }\n}\n\n'
}; GOTO.cpp = GOTO.c;
GOTO.js = GOTO.c.replace('void go_to(int x, int y)', 'function go_to(x, y)').replace('int n', 'const n');
GOTO.rs = 'fn go_to(x: i32, y: i32) {\n    let n = get_size();\n    while get_x() != x {\n        if (x - get_x() + n) % n <= n / 2 { move(Right); } else { move(Left); }\n    }\n    while get_y() != y {\n        if (y - get_y() + n) % n <= n / 2 { move(Up); } else { move(Down); }\n    }\n}\n\n';
const sweep = (b, i = '    ') => [`for (int a = 0; a < get_size(); a++) {`, `    for (int b = 0; b < get_size(); b++) {`, ...b.map(x => '        ' + x), `        move(Up);`, `    }`, `    move(Right);`, `}`].map(x => i + x).join('\n');
const SOW = ['if (get_crop() != Tea) {', '    if (can_harvest()) harvest();', '    till();', '    plant(Tea);', '}'];
const cToJs = s => s.replace(/\bint (?=\w+ = )/g, 'let '), cToRs = s => s.replace(/for \(int (\w+) = 0; \w+ < ([^;]+); \w+\+\+\)/g, 'for $1 in 0..$2').replace(/(if|while) \((.+)\) \{/g, '$1 $2 {').replace(/if \((.+)\) harvest\(\);/g, 'if $1 { harvest(); }');
const PINE = (w, i) => ['while (true) {', sweep(['if (get_crop() != Pineapple) {', '    if (can_harvest()) harvest();', '    till();', '    plant(Pineapple);', '}']), '', '    // 等到全部成熟', `    ${w} waiting = true;`, '    while (waiting) {', '        waiting = false;', sweep([i, '    waiting = true;', '}'], '        '), '    }', '', '    // 先採黑格,再採剩下的', sweep(['if ((get_x() + get_y()) % 2 == 0 && can_harvest()) harvest();']), sweep(['if (can_harvest()) harvest();']), '}'].join('\n');
const WAITC = 'if (get_crop() == Pineapple && !can_harvest()) {';
const OV = {
  c: {
    math: 'printf("%d\\n", 7 / 2);\nprintf("%.1f\\n", 7 / 2.0);\nprintf("%d\\n", 7 % 2);\nprintf("%.0f\\n", pow(2, 3));\nif ((get_x() + get_y()) % 2 == 0) {\n    printf("這是棋盤的黑格\\n");\n}',
    variable: 'int n = 0;\nn = n + 5;\nn++;\nprintf("%d\\n", n);\n\ndouble half = n / 2.0;\nconst int LIMIT = 10;\nprintf("%.1f %d\\n", half, LIMIT);',
    string: 'const char* name = "稻米";\nint n = get_item(Grass);\nprintf("%s收成了\\n", name);\nprintf("現在有 %d 份牧草\\n", n);',
    list: 'int items[5] = {5, 2, 8, 3};\nitems[4] = 6;\nint n = 5;\n\nint best = items[0];\nfor (int i = 1; i < n; i++) {\n    if (items[i] > best) best = items[i];\n}\nprintf("最大 %d\\n", best);',
    builtin: 'printf("%d %d\\n", max(4, 9), min(4, 9));\nprintf("%d\\n", abs(-3));\nprintf("%.2f\\n", sqrt(2));\nprintf("%d\\n", randint(1, 6));',
    whatcan: '#include <stdio.h>\n\nint square(int n) {\n    return n * n;\n}\n\nint main() {\n    int sum = 0;\n    for (int i = 0; i < 5; i++) {\n        sum += square(i);\n    }\n    printf("%d\\n", sum);\n    return 0;\n}',
    r_pine: PINE('bool', WAITC),
    r_tea: GOTO.c + 'int q[100], px[100], py[100];\n\nwhile (true) {\n' + sweep(SOW) + '\n\n    // 記下每株的香氣和位置\n    int n = 0;\n' + sweep(['if (get_crop() == Tea) {', '    while (!can_harvest()) wait(0.2);', '    q[n] = measure();', '    px[n] = get_x();', '    py[n] = get_y();', '    n++;', '}']) + '\n\n    // 每次挑最香的採\n    for (int k = 0; k < n; k++) {\n        int best = 0;\n        for (int i = 1; i < n; i++) {\n            if (q[i] > q[best]) best = i;\n        }\n        go_to(px[best], py[best]);\n        harvest();\n        q[best] = -1;\n    }\n}'
  },
  cpp: {
    math: 'cout << 7 / 2 << endl;\ncout << 7 / 2.0 << endl;\ncout << 7 % 2 << endl;\ncout << pow(2, 3) << endl;\nif ((get_x() + get_y()) % 2 == 0) {\n    cout << "這是棋盤的黑格" << endl;\n}',
    variable: 'int n = 0;\nn = n + 5;\nn++;\ncout << n << endl;\n\nauto half = n / 2.0;\nconst int LIMIT = 10;\ncout << half << " " << LIMIT << endl;',
    string: 'string name = "稻米";\ncout << name + "收成了" << endl;\nstring s = "現在有 " + to_string(get_item(Grass)) + " 份牧草";\ncout << s << endl;',
    list: 'vector<int> items = {5, 2, 8};\nitems.push_back(3);\nsort(items.begin(), items.end());\nfor (int x : items) cout << x << " ";\ncout << endl;\ncout << "最大 " << items.back() << endl;\n\nvector<tuple<int, int, int>> spots;\nspots.push_back({9, 0, 1});\nfor (auto [q, x, y] : spots) {\n    cout << "香氣 " << q << " 在 " << x << "," << y << endl;\n}',
    dict: 'map<string, int> data;\ndata["a"] = 1;\ndata["b"]++;\ncout << data["b"] << endl;\nif (data.count("c") == 0) {\n    cout << "沒有 c" << endl;\n}\nfor (auto [name, n] : data) {\n    cout << name << " " << n << endl;\n}',
    builtin: 'vector<int> items = {4, 9, 2};\nsort(items.rbegin(), items.rend());\ncout << items[0] << " " << items.size() << endl;\ncout << max(4, 9) << " " << abs(-3) << endl;\ncout << randint(1, 6) << endl;',
    whatcan: '#include <iostream>\nusing namespace std;\n\nint square(int n) {\n    return n * n;\n}\n\nint main() {\n    vector<int> v;\n    for (int i = 0; i < 5; i++) v.push_back(square(i));\n    cout << "最大的是 " << v.back() << endl;\n    return 0;\n}',
    r_pine: PINE('bool', WAITC),
    r_tea: GOTO.cpp + 'while (true) {\n' + sweep(SOW) + '\n\n    // 記下每株的香氣和位置\n    vector<tuple<int, int, int>> spots;\n' + sweep(['if (get_crop() == Tea) {', '    while (!can_harvest()) wait(0.2);', '    spots.push_back({measure(), get_x(), get_y()});', '}']) + '\n\n    sort(spots.rbegin(), spots.rend());\n    for (auto [q, x, y] : spots) {\n        go_to(x, y);\n        harvest();\n    }\n}'
  },
  rs: {
    math: 'println!("{}", 7 / 2);\nprintln!("{}", 7.0 / 2.0);\nprintln!("{}", 7 % 2);\nprintln!("{}", 2_i32.pow(3));\nif (get_x() + get_y()) % 2 == 0 {\n    println!("這是棋盤的黑格");\n}',
    variable: 'let mut n = 0;\nn = n + 5;\nn += 1;\nprintln!("{}", n);\n\nlet half = n as f64 / 2.0;\nlet limit: i32 = 10;\nprintln!("{} {}", half, limit);',
    string: 'let name = "稻米";\nlet n = get_item(Grass);\nprintln!("{}收成了", name);\nlet s = format!("現在有 {} 份牧草", n);\nprintln!("{}", s);',
    list: 'let mut items = vec![5, 2, 8];\nitems.push(3);\nitems.sort();\nprintln!("{:?} {}", items, items.len());\nprintln!("最大 {}", items[items.len() - 1]);\n\nlet spots = vec![(9, 0, 1), (4, 2, 2)];\nfor (q, x, y) in spots {\n    println!("香氣 {} 在 {},{}", q, x, y);\n}',
    dict: 'let mut data = HashMap::new();\ndata.insert("a", 1);\ndata.insert("b", 2);\nprintln!("{}", data["b"]);\nif !data.contains_key("c") {\n    println!("沒有 c");\n}\nfor (name, n) in &data {\n    println!("{} {}", name, n);\n}',
    builtin: 'let items = vec![4, 9, 2];\nprintln!("{}", items.iter().max().unwrap());\nprintln!("{}", items.contains(&9));\nprintln!("{} {}", 4.max(9), (-3).abs());\nprintln!("{}", randint(1, 6));',
    whatcan: 'fn square(n: i32) -> i32 {\n    n * n\n}\n\nfn main() {\n    let mut v = Vec::new();\n    for i in 0..5 {\n        v.push(square(i));\n    }\n    println!("{:?}", v);\n}',
    r_pine: cToRs(PINE('let mut', WAITC)).replace('while true {', 'loop {'),
    r_tea: GOTO.rs + 'loop {\n' + cToRs(sweep(SOW)) + '\n\n    // 記下每株的香氣和位置\n    let mut spots = Vec::new();\n' + cToRs(sweep(['if (get_crop() == Tea) {', '    while !can_harvest() { wait(0.2); }', '    spots.push((measure(), get_x(), get_y()));', '}'])) + '\n\n    spots.sort();\n    spots.reverse();\n    for (_, x, y) in spots {\n        go_to(x, y);\n        harvest();\n    }\n}'
  },
  js: {
    math: 'console.log(7 / 2);\nconsole.log(Math.floor(7 / 2));\nconsole.log(7 % 2);\nconsole.log(2 ** 3);\nif ((get_x() + get_y()) % 2 === 0) {\n    console.log("這是棋盤的黑格");\n}',
    variable: 'let n = 0;\nn = n + 5;\nn++;\nconsole.log(n);\n\nconst limit = 10;\nlet [a, b] = [1, 2];\nconsole.log(limit, a, b);',
    string: 'const name = "稻米";\nconsole.log(name + "收成了");\nconsole.log(`現在有 ${get_item(Grass)} 份牧草`);',
    list: 'const items = [5, 2, 8];\nitems.push(3);\nitems.sort((a, b) => a - b);\nconsole.log(items, items.length);\nconsole.log("最大", items[items.length - 1]);\n\nconst spots = [[9, 0, 1], [4, 2, 2]];\nfor (const [q, x, y] of spots) {\n    console.log("香氣", q, "在", x, y);\n}',
    dict: 'const data = { a: 1 };\ndata.b = 2;\nconsole.log(data.b, data.c);\n\nconst taste = new Map();\ntaste.set("0,1", 7);\nif (taste.has("0,1")) {\n    console.log(taste.get("0,1"));\n}',
    builtin: 'const items = [4, 9, 2];\nconsole.log(Math.max(...items), Math.abs(-3));\nconsole.log(items.map(x => x * 2));\nconsole.log(items.filter(x => x > 3));\nconsole.log(randint(1, 6));',
    whatcan: 'const squares = [];\nfor (let i = 0; i < 5; i++) {\n    squares.push(i * i);\n}\nconsole.log(squares);\nconsole.log(`最大的是 ${Math.max(...squares)}`);',
    r_pine: cToJs(PINE('let', WAITC)),
    r_tea: GOTO.js + 'while (true) {\n' + cToJs(sweep(SOW)) + '\n\n    // 記下每株的香氣和位置\n    const spots = [];\n' + cToJs(sweep(['if (get_crop() === Tea) {', '    while (!can_harvest()) wait(0.2);', '    spots.push([measure(), get_x(), get_y()]);', '}'])) + '\n\n    spots.sort((a, b) => b[0] - a[0]);\n    for (const [q, x, y] of spots) {\n        go_to(x, y);\n        harvest();\n    }\n}'
  }
};

/* ---------- 大括號語言專用的圖鑑條目 ---------- */
const own = l => {
  const N = LG[l].name, rs = l === 'rs', js = l === 'js', cf = l === 'c' || l === 'cpp', P = x => rs ? x : `(${x})`, pick = o => o[l] || o.x, W = `if ${P('can_harvest()')} {\n    harvest();\n}`;
  return [
    { id: 'print', cat: 'cmd', t: pick({ c: 'printf(格式, 值)', cpp: 'cout << 值', rs: 'println!(格式, 值)', js: 'console.log(值)' }), s: '把內容寫到紀錄', d: pick({
      c: ['找問題最好用的工具。`%d` 印整數,`%f` 印小數,`%s` 印文字、作物和方向。', '`%.2f` 只印兩位小數。最後的 `\\n` 代表換行。'], cpp: ['找問題最好用的工具。用 `<<` 把要印的東西一個一個接起來。', '最後接 `endl` 代表換行。'],
      rs: ['找問題最好用的工具。每個 `{}` 會依序換成後面的值。', '印清單要用 `{:?}`,只印兩位小數用 `{:.2}`。名稱後面的驚嘆號不能省略。'], js: ['找問題最好用的工具。可以一次放很多個,用逗號分開。'] }), ex: emit('n = 3\nprint("數量是", n)\nprint("腳下是", get_crop())', l) },
    { id: 'indent', cat: 'syntax', t: '大括號 { }', s: '表示哪些程式碼是一組', d: [`\`if\`、\`while\`、\`for\` 和函式要做的事,用 \`{ }\` 包起來。`, '大括號要成對,有左就有右。', `裡面的程式碼往右縮 4 格比較好讀。${N} 不靠縮排判斷,但它能幫你看出少了哪個大括號。`], ex: W + '   // 成熟才採收\nmove(Up);   // 每次都執行' },
    { id: 'semi', cat: 'syntax', t: '分號 ;', s: '一句話的結尾', d: js ? ['JavaScript 的分號可以省略,換行就算結束。', '同一行寫兩句時,中間一定要有分號。'] : ['每一句話的結尾都要有分號。', '`if`、`while`、`for` 的小括號和大括號後面不用加。', ...(rs ? ['函式最後一行不加分號,就會成為回傳值。'] : [])], ex: 'harvest();\nmove(Up);' },
    ...(js ? [] : [{ id: 'types', cat: 'syntax', t: '型別', s: '說明變數裡放什麼', d: rs ? ['`i32` 整數、`f64` 小數、`bool` 真假值、`String` 文字、`Vec<i32>` 整數清單。', '遊戲另外有 `Crop` 作物和 `Dir` 方向。', '變數的型別通常可以省略,Rust 會自己看出來。函式的參數一定要寫。', '整數和小數不能混在一起算,要用 `as f64` 或 `as i32` 轉換。'] : [`\`int\` 整數、\`double\` 小數、\`bool\` 真假值、${l === 'c' ? '`const char*` 文字' : '`string` 文字、`vector<int>` 整數清單'}。`, '遊戲另外有 `Crop` 作物和 `Dir` 方向。', '小數存進 `int` 會去掉小數點後面的部分。', ...(l === 'cpp' ? ['寫 `auto` 可以讓 C++ 自己判斷型別。'] : [])], ex: rs ? 'let n: i32 = 3;\nlet w: f64 = get_time();\nlet c: Crop = Grass;\nlet d: Dir = Up;\nmove(d);\nprintln!("{} {} {}", n, w, c);' : l === 'c' ? 'int n = 3;\ndouble w = get_time();\nCrop c = Grass;\nDir d = Up;\nmove(d);\nprintf("%d %.1f %s\\n", n, w, c);' : 'int n = 3;\ndouble w = get_time();\nCrop c = Grass;\nauto d = Up;\nmove(d);\ncout << n << " " << w << " " << c << endl;' }]),
    ...(rs ? [{ id: 'mut', cat: 'syntax', t: 'let 和 let mut', s: '變數預設不能改變', d: ['`let` 宣告的變數,給值之後就固定了。', '之後需要改變它,要寫 `let mut`。清單要增減東西時也一樣。', '這能避免不小心改到不該改的值。'], ex: 'let size = get_size();\nlet mut count = 0;\nfor i in 0..size {\n    count += 1;\n}\nprintln!("{}", count);' }] : []),
    { id: 'while', cat: 'syntax', t: rs ? 'while 和 loop' : 'while', s: '條件成立就一直重複', d: ['每一圈開始前都會檢查條件。', `\`${rs ? 'loop' : 'while (true)'}\` 會永遠重複,按「停止」才會結束。迴圈裡記得放會花時間的動作。`, ...(rs ? [] : ['`do { … } while (條件);` 會先做一次,再檢查條件。'])], ex: emit('while get_y() < 2:\n    move(Up)', l) + (rs ? '\n\nlet mut n = 0;\nloop {\n    n += 1;\n    move(Right);\n    if n == 2 { break; }\n}' : `\n\n${js ? 'let' : 'int'} n = 0;\ndo {\n    move(Right);\n    n++;\n} while (n < 2);`) },
    { id: 'for', cat: 'syntax', t: 'for', s: '重複固定的次數', d: rs ? ['`0..5` 會產生 0、1、2、3、4,剛好 5 個。`0..=5` 會包含 5。', '每一圈,變數 `i` 會變成下一個數字。', '也可以拿清單裡的東西,一次一個。'] : ['小括號裡有三個部分,用分號分開:起始、條件、每圈結束時做的事。', '`i++` 的意思是 i 加 1。條件不成立就離開迴圈。', ...(l === 'c' ? ['把方向放進陣列,就能一個一個拿出來用。'] : [`\`for (${js ? 'const x of' : 'int x :'} items)\` 可以拿清單裡的東西,一次一個。`])], ex: emit('for i in range(3):\n    print("第", i + 1, "圈")\n    move(Up)\n\nfor d in [Up, Right, Down, Left]:\n    move(d)', l) },
    { id: 'if', cat: 'syntax', t: 'if / else if / else', s: '依照情況做不同的事', d: ['從上往下檢查,只會執行第一個成立的那一組。', '`else if` 和 `else` 可以不寫。', rs ? '條件不用加小括號,但大括號不能省略。條件必須是 `true` 或 `false`,不能直接放數字。' : '條件要放在小括號裡。'], ex: emit('n = get_item(Grass)\nif n < 10:\n    print("牧草很少")\nelif n < 100:\n    print("牧草還可以")\nelse:\n    print("牧草很多")', l) },
    { id: 'switch', cat: 'syntax', t: rs ? 'match' : 'switch', s: '一個值有很多種情況', d: rs ? ['每一種情況寫成「值 => 要做的事」,用逗號分開。', '`1 | 2` 代表 1 或 2,`3..=5` 代表 3 到 5,`_` 代表其他所有情況。', '每一種可能都要寫到,不然 Rust 不會讓你執行。'] : ['從符合的 `case` 開始往下執行,遇到 `break` 才離開。', '忘了寫 `break`,會連下一個 case 一起執行。', '`default` 是其他所有情況。'], ex: rs ? 'match get_x() {\n    0 => println!("最左邊"),\n    1 | 2 => println!("靠左"),\n    _ => {\n        println!("其他地方");\n        move(Left);\n    }\n}' : `switch (get_x()) {\n    case 0:\n        ${pick({ c: 'printf("最左邊\\n");', cpp: 'cout << "最左邊" << endl;', js: 'console.log("最左邊");' })}\n        break;\n    case 1:\n        move(Left);\n        break;\n    default:\n        move(Up);\n}` },
    { id: 'def', cat: 'syntax', t: pick({ x: '函式', rs: 'fn 函式', js: 'function 函式' }), s: '建立自己的指令', d: ['把常用的動作包起來取個名字,之後寫名字加括號就能執行。', rs ? '參數寫成「名字: 型別」。箭頭 `->` 後面是回傳的型別,不回傳就不用寫。' : js ? '括號裡可以放參數,使用時再給值。`return` 把結果交回去。' : '最前面是回傳的型別,不回傳東西就寫 `void`。每個參數都要寫型別。', rs ? '最後一行不加分號就是回傳值,也可以用 `return`。' : js ? '也可以寫成箭頭函式:`const add = (a, b) => a + b;`' : '`return` 把結果交回去。'], ex: emit('def go_to(x, y):\n    while get_x() != x:\n        move(Right)\n    while get_y() != y:\n        move(Up)\n\ndef total():\n    return get_x() + get_y()\n\ngo_to(2, 1)\nprint(total())', l) },
    ...(js ? [] : [{ id: 'main', cat: 'syntax', t: 'main 函式', s: '程式開始的地方', d: [`真正的 ${N} 程式會從 \`main\` 開始執行。`, '在這裡可以省略,直接寫指令就好。有寫 `main` 的話,會自動執行它。'], ex: rs ? 'fn main() {\n    harvest();\n    move(Up);\n}' : `#include <${l === 'c' ? 'stdio.h' : 'iostream'}>\n\nint main() {\n    harvest();\n    move(Up);\n    return 0;\n}` }]),
    { id: 'comment', cat: 'syntax', t: '// 註解', s: '寫給自己看的筆記', d: ['`//` 後面的內容不會執行。', '`/*` 到 `*/` 之間可以寫很多行。', '在某一行前面加 `//`,可以暫時關掉它。'], ex: '// 先採收再移動\nharvest();\n/* move(Up); */' },
    { id: 'whatcan', cat: 'syntax', t: '支援哪些語法', s: `和真正的 ${N} 的相同與不同`, d: pick({
      c: ['支援:int、double、bool、陣列、if、while、do、for、switch、函式、printf。', '不支援:指標、struct、scanf、#define。', '遊戲多提供了 `max`、`min`、`random()`、`randint()`。'],
      cpp: ['支援:C 的語法,加上 vector、string、map、pair、tuple、auto、cout、sort。', '不支援:指標、class、template、lambda、cin。', '`using namespace std;` 可寫可不寫。'],
      rs: ['支援:let、mut、if、loop、while、for、match、fn、Vec、String、元組、HashMap、閉包。', '不支援:struct、enum、impl、trait、生命週期。', '簡化的地方:沒有所有權檢查;函式可以直接使用外面的變數;`move` 是無人機的指令。'],
      js: ['支援:let、const、if、while、for、switch、函式、箭頭函式、陣列、物件、Map、樣板字串。', '不支援:class、import、async、try。'] }) },
    { id: 'variable', cat: 'data', t: '變數', s: '用名字記住一個值', d: ['`=` 的意思是把右邊的值存進左邊的名字。', pick({ x: '第一次使用時要宣告,前面寫出型別。之後直接寫名字。', rs: '第一次使用時用 `let` 宣告。之後要改變它,宣告時就要加 `mut`。', js: '第一次使用時用 `let` 宣告。不會改變的值用 `const`。' }), '在大括號裡宣告的變數,離開大括號就不存在了。', rs ? '`n += 1` 是 `n = n + 1` 的簡寫。Rust 沒有 `n++`。' : '`n++` 和 `n += 1` 都是把 n 加 1。'] },
    { id: 'compare', cat: 'data', t: '比較', s: js ? '=== !== < > <= >=' : '== != < > <= >=', d: ['結果是 `true` 或 `false`。', js ? '`===` 才是「一樣嗎」,一個等號 `=` 是存值。`==` 也可以用。' : '兩個等號 `==` 才是「一樣嗎」,一個等號 `=` 是存值。', '不能連著寫 `0 < x < 5`,要拆成 `0 < x && x < 5`。'], ex: emit('x = get_x()\nprint(x == 0)\nprint(x != 0)\nprint(0 <= x < 3)', l) },
    { id: 'logic', cat: 'data', t: '&& / || / !', s: '組合多個條件', d: ['`&&`:兩邊都成立。', '`||`:至少一邊成立。', '`!`:反過來。'], ex: emit('if can_harvest() and get_item(Grass) < 100:\n    harvest()\nif not can_harvest():\n    move(Up)', l) },
    { id: 'math', cat: 'data', t: '計算', s: '+ - * / %', d: [js ? '`/` 會得到小數。想要整數,用 `Math.floor()`。' : '兩個整數相除會去掉小數,`7 / 2` 是 3。想要小數,其中一邊要是小數。', ...(rs ? ['整數和小數要先轉成同一種型別才能計算。'] : []), '`%` 是餘數。`x % 2 == 0` 可以判斷偶數,用來做棋盤圖案。', '左邊是負數時,餘數也會是負數。', pick({ x: '次方用 `pow(2, 3)`。', rs: '次方用 `.pow(3)`。', js: '次方用 `2 ** 3`。' })] },
    { id: 'string', cat: 'data', t: '文字', s: '用雙引號包起來', d: pick({ c: ['型別寫 `const char*`。', 'C 的文字不能用 `+` 相加,用 `printf` 一起印出來。'], cpp: ['型別寫 `string`,可以用 `+` 接在一起。', '數字要先用 `to_string()` 轉成文字。'], rs: ['用 `format!` 組合文字,寫法和 `println!` 一樣。', '要存成會改變的文字,用 `String::from("…")`。'], js: ['單引號或雙引號都可以,前後要一樣。', '用反引號包起來,就能用 `${ }` 把變數放進文字裡。'] }) },
    { id: 'list', cat: 'data', t: pick({ c: '陣列', x: '清單', cpp: 'vector 清單', rs: 'Vec 清單', js: '陣列' }), s: '依照順序放很多東西', d: pick({
      c: ['宣告時就要決定有幾格,之後不能改變。', '編號從 0 開始,`items[0]` 是第一個。5 格的最後一個是 `items[4]`。', '陣列不會記住放了幾個東西,要自己用變數數。'], cpp: ['編號從 0 開始,`items[0]` 是第一個。', '`push_back` 加到最後,`pop_back` 拿掉最後一個,`size` 查有幾個,`back` 看最後一個。', '`sort(items.begin(), items.end())` 由小到大排,`rbegin`、`rend` 由大到小排。'],
      rs: ['編號從 0 開始,`items[0]` 是第一個。', '`push` 加到最後,`pop` 拿走最後一個,`sort` 排序,`len` 查有幾個。', '要增減東西,宣告時要加 `mut`。', '`(9, 0, 1)` 是元組,把幾個值綁在一起,用 `.0`、`.1` 拿出來。'], js: ['編號從 0 開始,`items[0]` 是第一個。', '`push` 加到最後,`pop` 拿走最後一個,`length` 查有幾個。', '數字排序要寫 `sort((a, b) => a - b)`,不然會當成文字比。'] }) },
    ...(l === 'c' ? [] : [{ id: 'dict', cat: 'data', t: pick({ cpp: 'map 字典', rs: 'HashMap 字典', js: '物件和 Map' }), s: '用名稱找東西', d: pick({ cpp: ['型別寫成 `map<名稱的型別, 值的型別>`。', '沒有的名稱會自動變成 0,所以 `data["b"]++` 可以直接用。', '`count` 檢查有沒有這個名稱。'], rs: ['`insert` 放進去,`data["b"]` 拿出來,`contains_key` 檢查有沒有。', '沒有的名稱直接拿會出錯,用 `get(…).unwrap_or(0)` 比較安全。'], js: ['物件用 `data.b` 讀寫。沒有的名稱會得到 `null`。', '名稱不固定時用 `Map`:`set` 放進去,`get` 拿出來,`has` 檢查有沒有。'] }) }]),
    { id: 'builtin', cat: 'data', t: '內建函式', s: pick({ c: 'max、min、abs、sqrt……', cpp: 'sort、max、min、abs……', rs: 'max、min、abs、iter……', js: 'Math、map、filter……' }), d: [pick({ c: '數字:`abs` `max` `min` `pow` `sqrt` `floor` `ceil` `round`', cpp: '數字:`abs` `max` `min` `pow` `sqrt` `floor` `ceil`,清單:`sort` `reverse` `swap`', rs: '數字:`.abs()` `.max()` `.min()` `.pow()` `.sqrt()`,清單:`.iter()` `.max()` `.contains()` `.enumerate()`', js: '數字:`Math.max` `Math.min` `Math.abs` `Math.floor`,陣列:`map` `filter` `includes` `slice` `forEach`' }), '隨機:`random()` 產生 0 到 1 的小數,`randint(1, 6)` 產生 1 到 6 的整數。'] },
    { id: 'f_colon', cat: 'fix', t: '少了大括號', s: '「少了右大括號」怎麼找', d: ['每個 `{` 都要有一個 `}`。', '把游標移到每一行,看看縮排有沒有對齊。縮排突然不對的地方,通常就是漏掉的位置。'], ex: emit('while not can_harvest():\n    wait(1)', l) },
    { id: 'f_equal', cat: 'fix', t: '= 和 == 搞混', s: '存值用一個,比較用兩個', d: ['`x = 3` 把 3 存進 x。', `\`x ${js ? '===' : '=='} 3\` 問 x 是不是 3,通常出現在 \`if\` 和 \`while\` 後面。`], ex: emit('x = 3\nif x == 3:\n    print("x 是 3")', l) },
    { id: 'f_none', cat: 'fix', t: `出現 ${NIL[l]}`, s: '那裡沒有值', d: [`空地的 \`get_crop()\`、還沒成熟時的 \`measure()\` 都會回傳 \`${NIL[l]}\`。`, '沒有值就不能比大小,也不能計算。先確認成熟了再用。'], ex: emit('if can_harvest():\n    m = measure()\n    if m != None and m >= 5:\n        harvest()', l) }
  ];
};

const Adv = (main, keep, o) => local(build(Object.assign({ main, keep, up: { rice: 1 } }, o)));
/* ---------- 積木的圖鑑:作物的說明沿用,其他條目自己寫 ---------- */
const BK = [
  ['move', 'cmd', '往…飛 1 格', '往一個方向飛', ['點一下方向,可以改成上、下、左、右。', '飛出農田邊緣時,會從另一側回來。'], 'move(Up)\nmove(Right)'],
  ['harvest', 'cmd', '採收', '採收腳下的作物', ['作物成熟才有收成。還沒成熟就採收,會被割掉,什麼都拿不到。', '草地採收後會自己再長,耕地採收後會變成空地。'], 'if can_harvest():\n    harvest()'],
  ['till', 'cmd', '翻土', '把草地翻成耕地', ['牧草以外的作物都要種在耕地上。', '想變回草地,用「種下 牧草」。'], 'till()\nplant(Rice)'],
  ['plant', 'cmd', '種下', '在腳下播種', ['腳下要是空的耕地,而且種子材料要足夠。', '種牧草免費,會把空的耕地變回草地。'], 'if get_crop() == None:\n    till()\n    plant(Rice)'],
  ['water', 'cmd', '澆水', '幫腳下的土地澆水', ['每次增加 0.5 的水量,最多到 1。', '水量 1 的時候,作物長得最快,是平常的 2.5 倍。'], 'if get_water() < 0.5:\n    water()'],
  ['wait', 'cmd', '等…秒', '停在原地等一下', ['可以用小數,例如 0.5 秒。'], 'while not can_harvest():\n    wait(0.5)\nharvest()'],
  ['goto', 'cmd', '飛到 x、飛到 y', '直接飛到某一格', ['會一直往右(或往上)飛,直到到達為止。飛出邊緣會從另一側回來,所以一定到得了。', '數字不能比農田大,不然會一直繞圈。'], 'while get_x() != 0:\n    move(Right)\nwhile get_y() != 0:\n    move(Up)\nif can_harvest():\n    harvest()'],
  ['print', 'cmd', '說', '把內容寫到紀錄', ['找問題最好用的積木。把數值放進去,執行時就會顯示出來。'], 'print("牧草", get_item(Grass))'],
  ['spawn', 'cmd', '派另一台做', '好幾台無人機同時工作', ['先用「新指令」把工作包起來,再用「派另一台做」交給閒著的無人機。自己的積木會同時繼續往下做。', '「等派出去的都做完」會停下來等大家。', '沒有閒著的無人機時,這塊積木不會有作用。不想漏掉工作的話,用「派人做…沒人有空就自己做」。', '另一台從它現在停的地方開始,而且大家共用同樣的變數。'], 'def 收一排():\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        move(Up)\n\nspawn(收一排)\nmove(Right)\n收一排()\nwait_all()\nprint("都做完了")'],
  ['hole', 'syntax', '拼積木的方法', '點一下或拖過去', ['點下方工具箱的積木,會接在黃色線的位置。也可以用拖的。', '點程式裡的積木,就能移動、複製或刪除它。按住一下再拖,可以搬到別的地方。', '方框是空格。點一下空格,選一個要放進去的積木。', '拖到下方的工具箱,就會刪除。'], 'while True:\n    if can_harvest():\n        harvest()\n    move(Up)'],
  ['while', 'syntax', '一直重複', '不會停的重複', ['裡面的積木做完後,會從頭再做一次,按「停止」才會結束。', '裡面至少要放一個動作,不然無人機不會動。'], 'while True:\n    harvest()\n    move(Right)'],
  ['for', 'syntax', '重複…次、從…數到…', '重複固定的次數', ['空格裡可以放數字,也可以放「農田邊長」。', '放「農田邊長」的話,擴建農田之後程式不用改。', '「從 1 數到 5」會把現在數到幾記在變數裡,重複時可以拿來用。'], 'for i in range(get_size()):\n    move(Right)\nfor k in range(1, 6):\n    print("第幾次", k)\n    move(Up)'],
  ['until', 'syntax', '只要…、直到…、等到…', '看條件決定要不要停', ['「只要」:條件成立就繼續,不成立就停。', '「直到」:反過來,條件成立就停。', '「等到」:停在原地等條件成立。', '每一圈開始前都會檢查條件。'], 'while get_x() > 0:\n    move(Left)\nwhile not get_y() == 2:\n    move(Up)\nwhile not can_harvest():\n    wait(0.2)\nharvest()'],
  ['if', 'syntax', '如果', '條件成立才做', ['「否則」裡面的積木,只有條件不成立時才會做。'], 'if can_harvest():\n    harvest()\nelse:\n    wait(1)'],
  ['logic', 'syntax', '而且、或、不成立', '組合多個條件', ['「而且」:兩邊都成立。', '「或」:至少一邊成立。', '「不成立」:反過來。'], 'if can_harvest() and get_item(Grass) < 100:\n    harvest()\nif not is_tilled():\n    till()', ['rice']],
  ['break', 'syntax', '跳出重複', '提早離開', ['馬上離開最裡面的那個重複。'], 'for i in range(10):\n    if can_harvest():\n        break\n    move(Up)'],
  ['def', 'syntax', '新指令', '把常用的動作包起來', ['取一個名字,把動作放進去。之後用「做」就能執行它。', '新指令一定放在程式的最上面。', '點一下它的名字,可以「加一個資料」。例如「飛幾格」需要知道次數,使用時再填。', '「提早結束新指令」會跳過後面的積木。'], 'def 往上飛(次數):\n    for i in range(次數):\n        move(Up)\n        if can_harvest():\n            harvest()\n            return\n\n往上飛(2)\nmove(Right)\n往上飛(5)'],
  ['can_harvest', 'data', '作物成熟了', '檢查腳下的作物', ['採收前先檢查最保險。檢查不花時間。'], 'if can_harvest():\n    harvest()'],
  ['get_crop', 'data', '腳下是…', '檢查腳下種了什麼', ['點「是」可以換成「不是」。', '沒有種東西的耕地是「空地」。'], 'if get_crop() == None:\n    plant(Grass)', ['rice']],
  ['is_tilled', 'data', '腳下是耕地', '檢查翻過土了沒', ['草地不是耕地。'], 'if not is_tilled():\n    till()', ['rice']],
  ['get_item', 'data', '倉庫的…', '查看倉庫裡有多少', ['可以用來決定接下來種什麼。'], 'if get_item(Grass) < 50:\n    print("牧草快用完了")'],
  ['get_idle', 'data', '閒著的無人機', '現在還能派出去幾台', ['正在執行程式的無人機不算在內,包括自己。', '升級「無人機機隊」可以擁有更多台。'], 'def 幫手():\n    move(Up)\n\nif get_idle() > 0:\n    spawn(幫手)'],
  ['get_water', 'data', '腳下的水量', '0 是全乾,1 是最溼', ['水會慢慢乾掉。'], 'if get_water() < 0.5:\n    water()'],
  ['measure', 'data', '測量結果', '測量腳下成熟的作物', ['番薯:大小,1 到 5。', '鳳梨:旁邊有幾顆成熟的鳳梨,0 到 4。', '茶葉:香氣,1 到 9。', '沒有成熟的作物時沒有結果,不能拿來比大小。先檢查成熟了沒。'], 'if can_harvest():\n    if measure() == 5:\n        harvest()'],
  ['get_x', 'data', '左右位置 x、上下位置 y', '查看無人機的位置', ['左下角是 x = 0、y = 0。往右 x 增加,往上 y 增加。'], 'while get_y() > 0:\n    move(Down)'],
  ['get_size', 'data', '農田邊長', '農田一邊有幾格', ['3 × 3 的農田是 3。'], 'for i in range(get_size()):\n    move(Up)'],
  ['math', 'data', '計算', '加減乘除和餘數', ['「較大的」和「較小的」會比較兩個數值。', '「整除」會去掉小數。', '除以 2 的餘數是 0,就是偶數。可以用來做棋盤圖案。'], 'if (get_x() + get_y()) % 2 == 0:\n    harvest()'],
  ['variable', 'data', '變數', '用名字記住一個數值', ['「設成」會換掉原本的值,「增加」會在原本的值加上去。', '第一次使用之前,要先用「設成」給它一個值。'], 'n = 0\nfor i in range(get_size()):\n    if can_harvest():\n        n += 1\n    move(Up)\nprint("成熟的有", n)'],
  ['list', 'data', '清單', '依照順序放很多東西', ['使用之前,先用「清空」建立它。之後用「加進」一個一個放進去。', '第 1 個就是最先放進去的。「有幾個」可以查數量。', '「排好」之後,就能從最大的開始拿。'], '香氣 = []\nfor i in range(get_size()):\n    香氣.append(get_x() * 2 + get_y())\n    move(Up)\n香氣.sort(reverse=True)\nprint("最大", 香氣[0])\nfor 數字 in 香氣:\n    print("依序", 數字)\nprint("數量", len(香氣))'],
  ['r_sweep', 'recipe', '走遍整片農田', '所有自動化的基礎', ['往上走完一整行,再往右移一格。', '往上走「農田邊長」次會回到原本的高度,所以每一格剛好走一次。'], 'while True:\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        move(Up)\n    move(Right)'],
  ['r_mix', 'recipe', '草地和稻田分區', '不會用光種子材料', ['第一行永遠是草地,其他種稻米。'], 'while True:\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        if get_x() > 0 and get_crop() != Rice:\n            till()\n            plant(Rice)\n        move(Up)\n    move(Right)', ['rice']],
  ['r_balance', 'recipe', '缺什麼就種什麼', '讓無人機自己決定', ['先決定要種番薯。如果稻米或牧草太少,就改種它們。', '顧問給的程式也是用這個方法。'], Adv('sweet', [['grass', 60], ['rice', 60]], {}), ['rice', 'sweet']],
  ['r_pine', 'recipe', '鳳梨滿額加成', '全部成熟後,跳著採', ['先種滿整片,等全部成熟。', '先採棋盤的黑格,再採白格,將近一半的鳳梨能拿到高額加成。'], Adv('pine', [['grass', 60], ['rice', 60], ['sweet', 60]], { style: 'batch' }), ['rice', 'sweet', 'pine']],
  ['r_tea', 'recipe', '茶葉連擊', '由香到淡,一輪一輪採', ['整片種好,等全部成熟。', '第一輪只採香氣 9 的,下一輪採 8 的,一直到 1。連擊就不會中斷。'], Adv('tea', [['grass', 60], ['rice', 60], ['sweet', 60], ['pine', 60]], { style: 'batch' }), ['rice', 'sweet', 'pine', 'tea']],
  ['away', 'recipe', '離開時也能收成', '關掉遊戲前,讓程式跑著', ['離開遊戲時還在執行的程式,會繼續工作。回來時會補算收成。', '一開始最多補算 1 小時。升級「太陽能充電站」可以延長到 8 小時。', '離開前記得檢查:程式要一直重複,而且不會把種子材料用光。'], Adv('rice', [['grass', 60]], {}), ['rice']],
  ['r_team', 'recipe', '一支程式指揮整隊', '每台負責一直排,做完再領下一排', ['「做一排」需要知道是哪一排,先飛過去再採收。', '「派人做…沒人有空就自己做」:有閒著的無人機就交給它,都在忙就自己動手,不會停下來等。', '之後升級機隊,程式不用改。'], 'def 做一排(排):\n    while get_x() != 排:\n        move(Right)\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        move(Up)\n\nwhile True:\n    for 號碼 in range(0, get_size()):\n        if not spawn(做一排, 號碼):\n            做一排(號碼)'],
  ['fleet', 'recipe', '兩台無人機分工', '一支程式配一台', ['升級「無人機機隊」後,開兩個程式分頁,各按一次執行。', '讓第二台先往右飛半片農田,兩台就不會擠在一起。'], 'for i in range(get_size() // 2):\n    move(Right)\nwhile True:\n    for i in range(get_size()):\n        if can_harvest():\n            harvest()\n        move(Up)\n    move(Right)'],
  ['f_early', 'fix', '收成一直是 0', '作物還沒成熟就採收', ['沒有成熟的作物被採收後會重新長,一直採就永遠長不大。', '把「採收」放進「如果 作物成熟了」裡面。'], 'if can_harvest():\n    harvest()'],
  ['f_none', 'fix', '沒有測量結果', '還沒成熟就拿來比', ['沒有成熟的作物時,「測量結果」是空的,不能比大小。先檢查成熟了沒。'], 'if can_harvest():\n    if measure() >= 5:\n        harvest()'],
  ['stepping', 'fix', '找不到哪裡錯:逐步執行', '一次做一塊積木', ['按「執行」旁邊的「逐步」,程式會停在第一塊積木。按「下一步」就做一塊。', '下方會列出每個變數現在的值,也會告訴你條件成不成立。', '程式跑到一半也可以按「暫停」,從那裡開始看。'], 'n = 0\nfor i in range(3):\n    if can_harvest():\n        harvest()\n        n += 1\n    move(Up)\nprint("採收了", n)'],
  ['f_spin', 'fix', '無人機不動', '重複裡面沒有動作', ['「一直重複」裡面如果沒有動作,程式就會忙著繞圈圈,無人機不會動。', '檢查條件是不是永遠不成立,或在最後加上「飛」或「等」。'], 'while True:\n    if can_harvest():\n        harvest()\n    wait(0.5)']
].map(([id, cat, t, s, d, ex, needs]) => ({ id, cat, t, s, d, ex, needs }));
const BKCROP = { grass: 'while True:\n    if can_harvest():\n        harvest()\n    move(Right)', rice: 'till()\nplant(Rice)\nwhile not can_harvest():\n    wait(0.5)\nharvest()', sweet: 'if can_harvest():\n    if get_crop() == SweetPotato and measure() == 5:\n        harvest()', pine: 'if can_harvest():\n    if get_crop() == Pineapple and measure() >= 2:\n        harvest()', tea: 'if can_harvest():\n    if get_crop() == Tea and measure() == 9:\n        harvest()' };
const bkCodex = () => { const crops = Data.CODEX.filter(c => c.cat === 'crop').map(c => Object.assign({}, c, { s: c.s, d: c.d.map(x => Blocks.say(x.replace(/`/g, ''))), ex: BKCROP[c.id] })), out = BK.slice(); out.splice(out.findIndex(c => c.cat !== 'cmd'), 0, ...crops); return out; };
const cats = l => l === 'bk' ? [['cmd', '動作'], ['crop', '作物'], ['syntax', '重複和判斷'], ['data', '條件和數值'], ['recipe', '完整範例'], ['fix', '常見問題']] : Data.CATS;

/* ---------- 組成某個語言的圖鑑 ---------- */
const DROP = new Set(['global']), cache = { __proto__: null };
function codex(l) {
  l = valid(l); if (cache[l]) return cache[l]; if (l === 'py') return cache.py = Data.CODEX; if (l === 'bk') return cache.bk = bkCodex();
  const mine = own(l), by = new Map(mine.map(e => [e.id, e])), out = [], ov = OV[l], done = new Set();
  const fin = (e, base) => Object.assign({}, base, e, { ex: ov[e.id] || e.ex || emit(base.ex, l) });
  for (const c of Data.CODEX) {
    if (DROP.has(c.id) || (c.id === 'dict' && l === 'c')) continue; const m = by.get(c.id); done.add(c.id);
    if (m) out.push(fin(m, c)); else out.push(Object.assign({}, c, { s: loc(c.s, l), t: loc(c.t, l), d: c.d.map(x => loc(x, l)).filter(x => !/`def`/.test(x)), ex: ov[c.id] || emit(c.ex, l) }));
    for (const x of { call: ['semi', 'indent', 'types', 'mut'], if: ['switch'], def: ['main'] }[c.id] || []) if (by.has(x) && !done.has(x)) { done.add(x); out.push(fin(by.get(x), {})); } // 緊接在相關條目後面
  }
  const seen = new Set(); return cache[l] = out.filter(e => !seen.has(e.id) && seen.add(e.id));
}
const advice = (py, l) => l === 'bk' ? local(py) : emit(py, valid(l)); // 顧問的程式
const codeOf = (py, l) => emit(py, valid(l)); // 任務範例

/* ---------- 編輯器 ---------- */
const PYKW = Lang.KEYWORDS, box = h => [h, h + ' {\n    |\n}'];
const ED = {
  bk: { kw: new Set(), fn: new Set(), syms: [], vals: [], ops: [], not: '' },
  py: { kw: new Set(PYKW), fn: new Set(Lang.PYNAMES), com: '#', syms: [':', '(', ')', '=', '"', ',', '.', '_', '[', ']', '<', '>', '+', '-', '*', '/', '%', '#', '{', '}'], vals: ['True', 'False', 'None'], ops: [' and ', ' or '], not: 'not ' },
  c: { syms: [';', '{', '}', '(', ')', '=', '"', ',', '<', '>', '&', '|', '!', '+', '-', '*', '/', '%', '[', ']', '_', '.'], blk: [box('while (true)'), box('if (can_harvest())'), box('for (int i = 0; i < get_size(); i++)'), box('else'), ['void …()', 'void |() {\n    \n}']], words: ['if (', 'while (', 'int ', 'double ', 'bool ', 'printf("', 'wait(', 'break;', 'return ', 'continue;'], fn: 'printf sizeof max min abs pow sqrt floor ceil round rand random randint' },
  cpp: { syms: [';', '{', '}', '(', ')', '=', '"', ',', '<', '>', '&', '|', '!', '+', '-', '*', '/', '%', '[', ']', ':', '.', '_'], blk: [box('while (true)'), box('if (can_harvest())'), box('for (int i = 0; i < get_size(); i++)'), box('else'), ['void …()', 'void |() {\n    \n}']], words: ['if (', 'while (', 'int ', 'auto ', 'bool ', 'cout << ', 'endl', 'vector<int> ', 'wait(', 'break;', 'return ', 'continue;'], fn: 'cout endl printf sort reverse swap to_string make_pair max min abs pow sqrt floor ceil round random randint vector map pair tuple' },
  rs: { syms: [';', '{', '}', '(', ')', '=', '"', ':', ',', '.', '&', '|', '!', '<', '>', '+', '-', '*', '/', '%', '[', ']', '_', '\''], blk: [['loop', 'loop {\n    |\n}'], box('if can_harvest()'), box('for i in 0..get_size()'), box('else'), ['fn …()', 'fn |() {\n    \n}']], words: ['if ', 'while ', 'let ', 'let mut ', 'println!("', 'match ', 'wait(', 'break;', 'return ', 'continue;'], fn: 'println print format vec random randint Vec HashMap' },
  js: { syms: [';', '{', '}', '(', ')', '=', '"', '`', ',', '.', '$', '!', '&', '|', '<', '>', '+', '-', '*', '/', '%', '[', ']', '_', ':'], blk: [box('while (true)'), box('if (can_harvest())'), box('for (let i = 0; i < get_size(); i++)'), box('else'), ['function …()', 'function |() {\n    \n}']], words: ['if (', 'while (', 'let ', 'const ', 'console.log(', 'wait(', 'break;', 'return ', 'continue;'], fn: 'console Math Object Map Array String Number random randint' }
};
for (const l of ['c', 'cpp', 'rs', 'js']) Object.assign(ED[l], { kw: new Set([...Brace.D[l].kw, ...Object.keys(Brace.D[l].types)].filter(k => k !== 'Crop' && k !== 'Dir').concat('Crop', 'Dir').slice(0, l === 'js' ? -2 : undefined)), fn: new Set(ED[l].fn.split(' ')), com: '//', vals: ['true', 'false', NIL[l]], ops: [' && ', ' || '], not: '!' });
const starter = l => l === 'py' || l === 'bk' ? 'harvest()\n' : 'harvest();\n';

const api = { LANGS, LG, NIL, compile, loc, locErr, emit, codex, cats, codeOf, advice, ED, starter, valid };
if (node) module.exports = api; else root.Langs = api;
})(typeof self !== 'undefined' ? self : this);
