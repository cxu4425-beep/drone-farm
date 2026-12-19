// C、C++、Rust、JavaScript 的測試:語法、錯誤提示、圖鑑範例、和 Python 版結果是否一致。執行:node test/langs.js
const { applyFix, Interp } = require('../src/lang.js');
const { Game, newState, migrate, MISSIONS, UPS, ITEMS } = require('../src/game.js');
const L = require('../src/langs.js'), { ALIAS, CODEX } = require('../src/data.js');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('FAIL', n, x === undefined ? '' : String(x).slice(0, 400)); } };
const IDS = ['c', 'cpp', 'rs', 'js'];
let seed = 1; const rnd = Math.random; Math.random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function world(all = true) { seed = 7; const S = newState(); if (all) { UPS.forEach(u => { if (u.max === 1 && u.id !== 'fest') S.up[u.id] = 1; }); S.up.field = 2; S.up.speed = 4; ITEMS.forEach(i => S.items[i] = 5000); } S.mission = 99; return S; }
function run(lang, src, sec = 20, all = true) {
  const S = world(all), logs = [], warns = []; let err = null, done = false;
  const g = new Game(S, { log: (k, m, l, p, h) => k === 'print' ? logs.push(m) : warns.push(m + ' ' + h), end: (p, e, d) => { err = e; done = !!d; } });
  S.progs[0] = { name: 'a', src, lang }; const r = g.start(0); if (r.error) return { err: r.error, logs, warns, g, S };
  for (let i = 0; i < sec * 30 && g.runOf(0); i++) g.tick(1 / 30); return { err, logs, warns, done, g, S };
}
const out = (l, src, ...exp) => { const r = run(l, src, 5); t(l + ' ' + src, !r.err && r.logs.join('|') === exp.join('|'), r.err ? r.err.line + ':' + r.err.title + ' ' + r.err.msg : r.logs.join('|')); };

// ---- C ----
out('c', 'int x = 7 / 2; double y = 7 / 2.0; printf("%d %.1f %d\\n", x, y, -7 % 3);', '3 3.5 -1');
out('c', '#include <stdio.h>\nint add(int a, int b);\nint main() {\n  int a[5] = {3, 1, 2};\n  int n = sizeof(a) / sizeof(a[0]);\n  for (int i = 0; i < n; i++) printf("%d ", a[i]);\n  printf("%d\\n", add(n, 2));\n  return 0;\n}\nint add(int a, int b) { return a + b; }', '3 1 2 0 0 7');
out('c', 'int i = 0;\nwhile (true) {\n  i++;\n  if (i == 2) continue;\n  if (i > 4) break;\n  printf("%d\\n", i);\n}\ndo { i--; } while (i > 0);\nswitch (i) { case 1: printf("one\\n"); break; case 0: printf("zero\\n"); default: printf("fall\\n"); }', '1', '3', '4', 'zero', 'fall');
out('c', 'int g[3][2];\ng[1][1] = 5;\nint s = 0;\nfor (int y = 0; y < 3; y++) for (int x = 0; x < 2; x++) s += g[y][x];\nCrop c = Rice;\nif (c == Rice && s == 5) printf("%s %s%%\\n", c, "ok");', 'Rice ok%');
out('c', 'int x = 5;\nx /= 2;\nint y = 3.9;\ndouble z = 1;\nz /= 4;\nprintf("%d %d %.2f %d\\n", x, y, z, (int) 2.7);', '2 3 0.25 2');
out('c', 'int x = 1;\n{\n  int x = 2;\n  x++;\n  printf("%d\\n", x);\n}\nfor (int x = 8; x < 9; x++) printf("%d\\n", x);\nprintf("%d\\n", x);', '3', '8', '1');
out('c', 'int fact(int n) { if (n <= 1) return 1; return n * fact(n - 1); }\nint count = 0;\nvoid tick() { count++; }\ntick(); tick();\nprintf("%d %d\\n", fact(5), count);', '120 2');
out('c', 'int a = 5, b = 0;\nb = a++ + ++a;\nint m = a > 6 ? 1 : 2;\nprintf("%d %d %d\\n", a, b, m);\nint v[3] = {1, 2, 3}; int i = 0; v[i++] = 9; printf("%d %d", v[0], i);', '7 12 1', '9 1');
// ---- C++ ----
out('cpp', 'vector<int> v = {3, 1, 2};\nv.push_back(9);\nsort(v.begin(), v.end());\nfor (int x : v) cout << x << " ";\ncout << endl;\nsort(v.rbegin(), v.rend());\ncout << v[0] << " " << v.size() / 3 << " " << v.back() << endl;\nvector<int> w = v; w[0] = 1; cout << v[0] << endl;', '1 2 3 9 ', '9 1 1', '9');
out('cpp', 'map<string, int> m;\nm["a"]++;\nm["a"] += 2;\ncout << m["a"] << m.count("b") << endl;\npair<int, int> p = {1, 2};\ncout << p.first + p.second << endl;\nvector<pair<int,int>> s; s.push_back({3, 4});\nfor (auto [a, b] : s) cout << a * b << endl;\nauto f = 2.5; cout << f / 2 << (f > 1) << endl;\nstring t = "x"; t += "y"; cout << t + to_string(3) << endl;\nint a=1,b=2; swap(a,b); cout << a << b << endl;', '30', '3', '12', '1.251', 'xy3', '21');
out('cpp', 'void add(vector<int>& q) { q.push_back(1); }\nvoid copy(vector<int> q) { q.push_back(1); }\nvector<vector<int>> g(2, vector<int>(2, 1));\ng[0][1] = 5;\nvector<int> v(3, 7);\nadd(v); copy(v);\nstd::cout << v.size() << g[0][1] << g[1][1] << std::endl;', '451');
// ---- Rust ----
out('rs', 'let mut v = vec![3, 1, 2];\nv.push(5);\nv.sort();\nprintln!("{:?} {}", v, v.len());\nfor (i, x) in v.iter().enumerate() {\n    if i % 2 == 0 { println!("{i}:{}", x); }\n}\nlet t = (1, 2.5);\nprintln!("{} {:.2}", t.0, t.1);\nlet x = if v.len() > 2 { 10 } else { 20 };\nprintln!("{}", x / 3);', '[1, 2, 3, 5] 4', '0:1', '2:3', '1 2.50', '3');
out('rs', 'fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\nfn abs2(a: i32) -> i32 { if a < 0 { -a } else { a } }\nfn main() {\n    let mut n = 0;\n    loop { n += 1; if n > 3 { break; } }\n    for i in (0..3).rev() { print!("{}", i); }\n    println!("{} {}", add(n, 2), abs2(-4));\n    match n { 1 | 2 => println!("a"), 3..=5 => { println!("b"); } _ => {} }\n    let s = match n { 4 => "four", _ => "x" };\n    println!("{}", s);\n    let x = 5; let x = x as f64 / 2.0; println!("{}", x);\n    let mut q = vec![(1, 2), (3, 0)]; q.sort_by(|a, b| b.cmp(a)); println!("{:?}", q);\n    q.sort_by_key(|p| p.1); println!("{}", q[0].1);\n}', '2106 4', 'b', 'four', '2.5', '[(3, 0), (1, 2)]', '0');
out('rs', 'use std::collections::HashMap;\nlet mut m = HashMap::new();\nm.insert((1, 2), 5);\nif m.contains_key(&(1, 2)) { println!("{}", m[&(1, 2)]); }\nprintln!("{}", m.get(&(0, 0)).unwrap_or(0));\nlet a = [0; 3];\nprintln!("{:?} {}", a, a.len());\nlet (p, q) = (1, 2);\nprintln!("{}", p + q);\nlet sq = |x| x * x;\nprintln!("{}", sq(7));\nlet e: Vec<i32> = (1..=4).filter(|x| x % 2 == 0).collect();\nprintln!("{:?}", e);', '5', '0', '[0, 0, 0] 3', '3', '49', '[2, 4]');
// ---- JavaScript ----
out('js', 'const a = [3, 1, 10];\na.sort((x, y) => x - y);\nconsole.log(a, a.length);\nlet o = { n: 1 };\no.n += 2; o.k = 5;\nconsole.log(o.n, o.k, o.zz, `v=${o.n * 2}`);\nfor (const [i, x] of a.entries()) console.log(i, x)\nfunction f(n = 2) { return n * 2 }\nconsole.log(f(), f(5), 7 / 2, Math.floor(7 / 2), -7 % 3, "a" + 1)', '[1, 3, 10] 3', '3 5 null v=6', '0 1', '1 3', '2 10', '4 10 3.5 3 -1 a1');
out('js', 'function counter() { let n = 0; return () => { n += 1; return n } }\nconst a = counter(), b = counter()\na(); a(); b()\nconsole.log(a(), b())\nconst m = new Map(); m.set("a", 1)\nconsole.log(m.get("a"), m.size, m.has("b"))\nconsole.log([1, 2, 3].map(x => x * 2).filter(x => x > 2))\nfor (let i = 0, j = 3; i < j; i++, j--) console.log(i, j)\nlet [p, q] = [1, 2];\n[p, q] = [q, p];\nconsole.log(p, q, [1,2,3].reduce((s, x) => s + x, 0))', '3 2', '1 1 false', '[4, 6]', '0 3', '1 2', '2 1 6');

// ---- 錯誤:[語言, 程式, 行號, 標題關鍵字, 修正後是否能執行] ----
const W = { c: 'while (true) {\n    move(Up);\n}', rs: 'loop {\n    move(Up);\n}' }; void W;
const E = [];
for (const l of ['c', 'cpp', 'rs']) E.push([l, 'harvest()\nmove(Up);', 1, '分號', 1]);
for (const l of IDS) {
  const rs = l === 'rs', P = x => rs ? x : `(${x})`, s = l === 'js' ? '' : ';', D = l === 'js' ? 'let' : rs ? 'let mut' : 'int';
  E.push([l, `harvst()${s}`, 1, '找不到', 1], [l, `Harvest()${s}`, 1, '找不到', 1], [l, `move(up)${s}`, 1, '找不到', 1], [l, `foo()${s}`, 1, '找不到'], [l, `harvest${s}`, 1, '括號', 1], [l, `move("Up")${s}`, 1, '引號', 1], [l, `move()${s}`, 1, '少了東西', 1], [l, `harvest(1)${s}`, 1, '太多', 1], [l, `move Up${s}`, 1, '括號', 1],
    [l, `if ${P('can_harvest')} {\n    harvest()${s}\n}`, 1, '括號', 1], [l, `while ${P('true')}:\n    harvest()${s}`, 1, '大括號'], [l, `while ${P('true')} {\n    if ${P('can_harvest()')} {\n        harvest();\n    move(Up);\n}`, 2, '右大括號', 1], [l, `while ${P('true')} {\n    harvest();`, 1, '右大括號', 1], [l, 'harvest();\n}', 2, '多了一個', 1], [l, `harvest(;`, 1, '右括號', 1], [l, `harvest());`, 1, '多了', 1],
    [l, `${D} x = 1;\nif ${P('x = 1')} {\n    harvest();\n}`, 2, '==', 1], [l, `${D} x = 1;\nx == 2;`, 2, '一個等號', 1], [l, `x = 5;`, 1, '還沒', 1], ...(l === 'cpp' ? [] : [[l, `${D} x = 1;\nif ${P('x == 1 and true')} {\n    harvest();\n}`, 2, '&&', 1], [l, `if ${P('not can_harvest()')} {\n    move(Up);\n}`, 1, '!', 1]]), [l, `while ${P('True')} {\n    harvest();\n}`, 1, 'true', 1],
    [l, 'move\uff08Up\uff09;', 1, '全形', 1], [l, 'move(Up)\uff1b', 1, '全形', 1], [l, '# 註解\nharvest();', 1, '註解', 1], [l, `${D} move = 3;`, 1, '不能當名字'], [l, `${D} 2x = 3;`, 1, '數字開頭', 1], [l, 'break;', 1, '迴圈'], [l, 'return 1;', 1, '函式'], [l, 'import math;', 1, '不支援'], [l, 'pass;', 1, 'pass', 1], [l, 'else {\n}', 1, 'if'],
    [l, `if ${P('true')} {\n} elif ${P('false')} {\n}`, 2, 'else if', 1], [l, 'def go() {\n    harvest();\n}\ngo();', 1, '函式', 1], [l, `{\n    ${D} q = 1;\n}\nwait(q);`, 4, '看不到'], [l, `${D} x = 5 / 0;`, 1, '除以 0'], [l, `${D} x = `, 1, '右邊'], [l, `wait(3 + );`, 1, '少了東西'], [l, `if ${P('')} {\n}`, 1, '條件'], [l, `whlie ${P('true')} {\n    harvest();\n}`, 1, rs ? 'while' : '', 0]);
  if (l !== 'js') E.push([l, `${D} x = 1;\nif ${P('0 < x < 5')} {\n    harvest();\n}`, 2, '連著', 1], [l, 'print("hi");', 1, '印出', 1]);
  if (!rs) E.push([l, 'if can_harvest() {\n    harvest();\n}', 1, '小括號', 1], [l, 'if (true);\nharvest();', 1, '多了一個分號', 1], [l, 'while (true)\n    harvest();\n    move(Up);\n}', 1, '左大括號', 1], [l, 'for i in range(3):\n    move(Up);', 1, '不一樣', 1], [l, `for (${D} i = 0, i < 3, i++) { move(Up); }`, 1, '分號', 1]);
}
E.push(['c', 'let x = 5;', 1, '型別', 1], ['c', 'int x = "a";', 1, '型別不合'], ['c', 'printf("%s\\n", 3);', 1, '不合', 1], ['c', 'printf("%d\\n");', 1, '不夠'], ['c', 'printf(3);', 1, '格式', 1], ['c', 'int f() {\n    harvest();\n}\nf();', 1, '沒有回傳值'], ['c', 'go() {\n    move(Up);\n}\ngo();', 1, '回傳型別', 1], ['c', 'void go(n) {\n}\ngo(1);', 1, '少了型別', 1], ['c', 'void go(int n) {\n}\ngo();', 3, '少了資料'], ['c', 'int x = 1;\nint x = 2;', 2, '宣告過', 1], ['c', 'const int N = 1;\nN = 2;', 2, '不能改變', 1], ['c', 'int a[3];\na[5] = 1;', 2, '超出'], ['c', 'int* p;', 1, '指標', 1], ['c', '#define N 5', 1, 'define'], ['c', 'int[] a = {1};', 1, '中括號'], ['c', 'x.push(3);', 1, '方法'], ['c', 'console.log(3);', 1, '印出', 1], ['c', 'if (get_crop() == "Rice") { harvest(); }', 1, '比較'], ['c', "printf('abc');", 1, '雙引號', 1], ['c', 'while (x === 1) {}', 1, '===', 0], ['c', 'char* s = "a" + "b";', 1, '+'], ['c', 'loop {\n    harvest();\n}', 1, 'loop', 1],
  ['cpp', 'cout < 3;', 1, '<<', 1], ['cpp', 'vector<int> v;\nv.push(3);', 2, '.push', 1], ['cpp', 'cout << "a" 3 << endl;', 1, '<<', 1], ['cpp', 'string s = 5;', 1, '型別不合'], ['cpp', 'Int x = 3;', 1, '型別', 1], ['cpp', 'vector<int> v;\ncout << v;', 2, '清單'], ['cpp', 'vector<int> v = {1};\ncout << v[3];', 2, '超出'], ['cpp', 'cin >> x;', 1, '不支援'], ['cpp', 'string s = "a" + to_string(1) + 2;', 1, '文字'],
  ['rs', 'let x = 0;\nx += 1;', 2, '不能改變', 1], ['rs', 'let mut x = 0;\nx++;', 2, '++', 1], ['rs', 'println("{}", 1);', 1, '印出', 1], ['rs', 'println!(5);', 1, '格式', 1], ['rs', 'println!("{}");', 1, '不夠'], ['rs', 'let y: f64 = 0;', 1, '型別不合', 1], ['rs', 'if get_x() {\n}', 1, '真假值'], ['rs', 'fn f() -> i32 {\n    5;\n}\nprintln!("{}", f());', 2, '分號', 1], ['rs', 'for i in 5 {\n}', 1, '數字', 1], ['rs', 'for i in range(5) {\n}', 1, '..', 1], ['rs', 'fn f(n) {\n}\nf(1);', 1, '型別', 1], ['rs', 'match get_x() {\n    1 => move(Up),\n}', 1, '涵蓋', 1], ['rs', 'let v = vec![1];\nv.push(2);', 2, '不能改變', 1], ['rs', 'if get_water() > 0 {\n}', 1, '比較', 1], ['rs', 'let x = get_size() / 2.0;', 1, '計算'], ['rs', 'println!("{}", vec![1]);', 1, '{:?}', 1], ['rs', 'int x = 5;', 1, 'let', 1], ['rs', 'if true harvest();', 1, '左大括號'], ['rs', 'let v = vec![1];\nprintln!("{}", v[3]);', 2, '超出'],
  ['js', 'const n = 0;\nn++;', 2, '不能改變', 1], ['js', 'int x = 5;', 1, 'let', 1], ['js', 'for (const i in [1]) {\n}', 1, 'of', 1], ['js', 'const a = [1];\nconsole.log(a.length());', 2, 'length', 1], ['js', '[10, 9].sort();', 1, '排序'], ['js', 'harvest() move(Up)', 1, '擠', 1], ['js', 'const a = [1];\na.append(2);', 2, 'append', 1], ['js', 'function go {\n}', 1, '括號', 1], ['js', 'print(3)', 1, '印出', 1], ['js', 'let a = null;\na.push(1);', 2, '沒有'], ['js', 'Math.flor(3)', 1, 'Math', 1]);
const dex = {}; IDS.forEach(l => dex[l] = L.codex(l)); const refOk = (l, r) => !r || dex[l].some(c => c.id === (ALIAS[r] || r));
const PYISH = /\bTrue\b|\bFalse\b|\belif\b|\bdef\b|while True|range\(|(^|[^.])\blen\(|\bstr\(|縮排的/;
for (const [l, src, line, key, fixable] of E) {
  const J = l + ' ' + JSON.stringify(src), r = run(l, src, 2), e = r.err; t('err ' + J, e && e.line === line && e.title.includes(key), e ? `${e.line} ${e.title}` : '沒有錯誤'); if (!e) continue;
  t('hint ' + J, !!e.hint || !!e.msg); t('ref ' + J, refOk(l, e.ref), e.ref); if (!/Python/.test(e.title + e.msg)) t('python words ' + J, !PYISH.test((e.msg || '') + (e.hint || '')), e.msg + e.hint); if (!fixable) continue;
  t('has fix ' + J, !!e.fix); let s = src, n = 0, x = e; while (x && x.fix && n++ < 8) { s = applyFix(s, x.fix); x = run(l, s, 1).err; } t('fixed ' + J, !x, JSON.stringify(s) + ' → ' + (x && x.line + x.title));
}
// ---- 圖鑑:每條都要能執行;由 Python 翻譯來的,結果要和 Python 版一樣 ----
const lib = new Game(world()).lib();
for (const l of IDS) {
  const py = new Map(CODEX.map(c => [c.id, c]));
  for (const c of dex[l]) {
    const r = run(l, c.ex, 40); t(`codex ${l} ${c.id}`, !r.err, r.err && r.err.line + ' ' + r.err.title + '\n' + c.ex); t(`codex warn ${l} ${c.id}`, !r.warns.length, r.warns.join()); t(`codex text ${l} ${c.id}`, c.t && c.s && c.d.length && !PYISH.test(c.t + c.s + c.d.join('').replace(/Python/g, '')), c.t + c.s + c.d.join(''));
    const p = py.get(c.id); if (p && L.emit && (() => { try { return L.emit(p.ex, l) === c.ex; } catch (e) { return false; } })()) { const q = run('py', p.ex, 40), N = s => s.replace(/true/gi, '1').replace(/false/gi, '0').replace(/None|NULL|nullptr|null/g, 'None'), f = x => x.logs.map(N).map(s => s.replace(/\d+\.\d+/g, '#').replace(/(^| )\d+(?= 秒|$)/g, l === 'c' ? '$1#' : '$&')).join('|'); t(`same log ${l} ${c.id}`, /get_time|get_water/.test(p.ex) || f(r) === f(q), f(r) + ' ≠ ' + f(q)); t(`same farm ${l} ${c.id}`, ITEMS.every(i => Math.abs(r.S.total[i] - q.S.total[i]) <= Math.max(3, q.S.total[i] * .03)) && Math.abs(r.S.stat.moves - q.S.stat.moves) <= Math.max(2, q.S.stat.moves * .02), JSON.stringify([r.S.total, q.S.total, r.S.stat.moves, q.S.stat.moves])); }
  }
  for (const m of MISSIONS) { t(`mission ref ${l} ${m.id}`, refOk(l, m.ref)); if (m.code) { const r = run(l, L.codeOf(m.code, l), 10); t(`mission ${l} ${m.id}`, !r.err, r.err && r.err.title); } t(`mission text ${l} ${m.id}`, !PYISH.test(L.loc(m.desc, l)), L.loc(m.desc, l)); }
  t('tea ' + l, run(l, dex[l].find(c => c.id === 'r_tea').ex, 120).S.stat.bestTea >= 8); t('pine ' + l, run(l, dex[l].find(c => c.id === 'r_pine').ex, 150).S.stat.fullPine);
  t('locked ' + l, run(l, 'plant(Rice);', 1, false).err.title.includes('還沒解鎖')); t('starter ' + l, !run(l, L.starter(l)).err);
  t('spin ' + l, run(l, l === 'rs' ? 'loop {\n}' : 'while (true) {\n}', 60).warns.some(x => x.includes('空轉')));
}
// 寫到一半、少一個字、多一個符號:只能得到正常的提示
let fuzz = 0; const seen = new Set();
for (const l of IDS) for (const c of dex[l]) for (let i = 0; i <= c.ex.length; i += c.ex.length > 500 ? 3 : 1) for (const s of [c.ex.slice(0, i), c.ex.slice(0, i) + c.ex.slice(i + 1), ...['(', '{', '}', ';', ' x '].map(x => c.ex.slice(0, i) + x + c.ex.slice(i))]) {
  fuzz++; try { const e = L.compile(s, l, lib).error; if (e) { if (!e.title || !e.line || e.line < 1 || e.line > s.split('\n').length || !refOk(l, e.ref) || /undefined|\[object/.test(e.title + e.msg + e.hint)) { const k = l + e.title; if (!seen.has(k)) { seen.add(k); t('bad error', false, l + JSON.stringify(s.slice(Math.max(0, i - 40), i + 20)) + ' ' + e.line + e.title + '|' + e.msg + '|' + e.hint + '|' + e.ref); } } if (e.fix) { const f = applyFix(s, e.fix); if (f === s && !seen.has('nofix' + e.title)) { seen.add('nofix' + e.title); t('fix does nothing', false, l + JSON.stringify(s.slice(Math.max(0, i - 40), i + 20)) + e.title); } } } }
  catch (e) { const k = String(e.stack).split('\n').slice(0, 2).join(); if (!seen.has(k)) { seen.add(k); t('crash', false, l + JSON.stringify(s.slice(Math.max(0, i - 40), i + 20)) + e.stack.split('\n').slice(0, 5).join('\n')); } }
}
// ---- 逐步執行、存檔、四台無人機四種語言 ----
{
  const trace = (l, src) => { const S = world(); S.progs[0] = { name: 'a', src, lang: l }; const g = new Game(S), q = []; const r = g.start(0, true); if (r.error) return r.error.title; const R = () => g.runOf(0) && g.runOf(0).run; for (let k = 0; k < 40 && R(); k++) { for (let i = 0; i < 300 && R() && !R().paused; i++) g.tick(1 / 30); if (R()) { q.push(R().it.line); var w = R().it.watch(), n = R().it.notes; trace.w = w; trace.n = (trace.n || []).concat(n); } g.step(0); } return q.join(' '); };
  const eq = (n, a, b) => t(n, a === b, a + ' ≠ ' + b);
  eq('step c', trace('c', 'int s = 0;\nfor (int i = 0; i < 2; i++) {\n    s += i;\n}\nif (s == 1) {\n    move(Up);\n}'), '1 2 3 2 3 2 5 6'); eq('watch c', JSON.stringify(trace.w), '[{"scope":null,"vars":[["s","1"],["i","2"]]}]');
  trace.n = []; eq('step rs', trace('rs', 'fn dbl(n: i32) -> i32 {\n    n * 2\n}\nlet a = dbl(4);\nlet b = get_crop() == None;'), '4 2 5'); t('note rs', trace.n.some(x => x.text === 'dbl(4) ➜ 8'), JSON.stringify(trace.n));
  eq('step js', trace('js', 'let a = [1, 2]\nfor (const x of a) {\n    wait(0)\n}\nlet b = true'), '1 2 3 2 3 5');
  const S = world(); S.up.fleet = 3; S.progs = IDS.map(l => ({ name: l, src: dex[l].find(c => c.id === 'r_sweep').ex, lang: l })); const g = new Game(S); IDS.forEach((_, i) => t('fleet ' + i, !!g.start(i).drone)); for (let i = 0; i < 600; i++) g.tick(1 / 30); t('fleet works', S.total.grass > 50, S.total.grass);
  const M = migrate(JSON.parse(JSON.stringify(Object.assign(world(), { progs: [{ name: 'a', src: 'x' }, { name: 'b', src: '', lang: 'rs' }, { name: 'c', src: '', lang: 'zz' }], lang: undefined })))); t('migrate lang', M.progs.map(p => p.lang).join() === 'py,rs,py' && M.lang === null, M.progs.map(p => p.lang).join() + M.lang);
}
Math.random = rnd; void Interp; console.log(`通過 ${ok},失敗 ${bad},亂改測試 ${fuzz} 組`); process.exit(bad ? 1 : 0);
