(function () {
'use strict';
const { Game, newState, migrate, ITEMS, CROPS, UPS, UP, MISSIONS, FUNCS } = Core;
const { ALIAS } = Data, { LANGS, LG, ED } = Langs;
const $ = s => document.querySelector(s), KEY = 'drone-farm-v1';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => n >= 1e8 ? (n / 1e8).toFixed(n >= 1e9 ? 0 : 1) + '億' : n >= 1e4 ? (n / 1e4).toFixed(n >= 1e5 ? 0 : 1) + '萬' : String(Math.floor(n));

/* ---------- 中文標點:只處理一般文字,程式碼保持半形 ---------- */
const FULL = { ',': '\uff0c', ':': '\uff1a', ';': '\uff1b', '?': '\uff1f', '!': '\uff01' };
const zh = s => s.replace(/([\u3400-\u9fff\u300d\u2026])([,:;?!]) ?/g, (m, a, b) => a + FULL[b]).replace(/([\w)\]"'\u300d])([,:;])(?=[\u3400-\u9fff\u300c])/g, (m, a, b) => a + FULL[b]).replace(/^([,:;])(?=[\u3400-\u9fff\u300c])/, (m, b) => FULL[b]).replace(/([\u3400-\u9fff])\(([\u3400-\u9fff][^()]*)\)/g, '$1\uff08$2\uff09');
function punct(el) { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (!n.parentElement.closest('pre,code,textarea,.mono,script,style')) { const v = zh(n.data); if (v !== n.data) n.data = v; } }
const md = s => esc(s).split('`').map((x, i) => i % 2 ? `<code>${x}</code>` : x).join('');

/* ---------- 存檔 ---------- */
let S, canSave = true, leaving = false;
try { S = migrate(JSON.parse(localStorage.getItem(KEY))); } catch (e) { S = newState(); }
let first = false; try { first = !localStorage.getItem(KEY); } catch (e) { canSave = false; }
function save() { if (!leaving) S.runs = g.drones.filter(d => d.run && !d.run.up && !d.run.stepping).map(d => d.run.pi); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { canSave = false; } }

/* ---------- 音效 ---------- */
let ac = null, lastS = 0;
function beep(f, d = .07, type = 'sine', v = .05, to) {
  if (!S.sound || !ac) return; const n = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, n); if (to) o.frequency.exponentialRampToValueAtTime(to, n + d);
  g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.0001, n + d); o.connect(g).connect(ac.destination); o.start(); o.stop(n + d);
}
const tune = (...f) => f.forEach((x, i) => setTimeout(() => beep(x, .16, 'triangle', .07), i * 90));
addEventListener('pointerdown', () => { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (A) ac = new A(); } else if (ac.state === 'suspended') ac.resume(); });

/* ---------- 遊戲 ---------- */
const logs = []; let err = null, errPi = -1, view = 'farm', icons = {}, scene;
const TIP = { grass: '#eaf9b0', rice: '#ffd75e', sweet: '#ff9dbd', pine: '#ffb84d', tea: '#c8f58a' };
let sim = null; // 正在補算離開期間的收成時,不播放畫面和音效
const g = new Game(S, {
  harvest(d, id, n, combo) { if (sim) return; scene.burst(d, n ? TIP[id] : '#8a7a5a', n ? 7 : 4); if (n) scene.float(d, '+' + fmt(n) + (combo > 1 ? ' 連擊' + combo : ''), TIP[id]); const t = performance.now(); if (t - lastS > 70) { lastS = t; n ? beep(420 + ITEMS.indexOf(id) * 70 + combo * 30, .07, 'sine', .045, 760) : beep(150, .09, 'square', .02); } },
  till(d) { if (sim) return; scene.burst(d, '#7a4a2f', 6, .7); }, plant(d) { if (sim) return; scene.burst(d, '#fff3b0', 3, .5); }, water(d) { if (sim) return; scene.burst(d, '#4aa3e0', 8, .5); },
  log(kind, text, line, pi, hint, ref) {
    if (sim && kind === 'print') return;
    const l = logs[logs.length - 1];
    if (l && l.kind === kind && l.text === text && l.line === line) l.n++; else { logs.push({ kind, text, line, pi, hint, ref, n: 1, at: where(line, pi) }); if (logs.length > 200) logs.shift(); }
    if (!sim) tick(kind === 'warn' ? `${where(line, pi)}:${text}。${hint || ''}` : text, kind === 'warn');
  },
  end(pi, e, done, r) { if (sim && sim.run) { sim.ends.push({ pi, e }); if (e) logs.push({ kind: 'err', text: e.title, line: e.line, pi, hint: e.hint, n: 1, at: where(e.line, pi) }); return; } dbg = done && r && r.stepping ? { pi, r, prev: dbg && dbg.r === r ? dbg.prev : null } : null; if (e) { logs.push({ kind: 'err', text: e.title, line: e.line, pi, hint: e.hint, n: 1, at: where(e.line, pi) }); if (S.cur !== pi) { S.cur = pi; loadProg(); } err = e; errPi = pi; beep(190, .25, 'sawtooth', .04, 110); buzz(); paintErr(); errSheet(); } tabs(); runBtn(); },
  mission(m) { if (sim) { sim.missions.push(m.title); return; } toast('完成任務:' + m.title); tune(523, 659, 784); goal(); },
  buy() { tune(440, 660); }
});
const buzz = () => { try { navigator.vibrate && navigator.vibrate(40); } catch (e) { /* 沒有震動功能 */ } };
let tickT; function tick(s, warn) { const e = $('#tick'); e.textContent = zh(s.length > 160 ? s.slice(0, 160) + '…' : s); e.className = 'on' + (warn ? ' warn' : ''); clearTimeout(tickT); tickT = setTimeout(() => e.className = '', warn ? 6000 : 3000); }
let toastT; function toast(s, bad) { const e = $('#toast'); e.textContent = zh(s); e.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => e.className = '', 2400); }

/* ---------- 上方資訊 ---------- */
const shown = {};
function items() {
  const list = ITEMS.filter(i => i === 'grass' || S.up[i]), box = $('#items');
  if (box.children.length !== list.length) box.innerHTML = list.map(i => `<span data-i="${i}" aria-label="${CROPS[i].zh}"><img src="${icons[i]}" alt="${CROPS[i].zh}"><em style="font-style:normal"></em></span>`).join('');
  for (const el of box.children) { const i = el.dataset.i, v = fmt(S.items[i]); if (shown[i] !== v || !el.lastChild.textContent) { el.lastChild.textContent = v; shown[i] = v; } }
  $('#dot').hidden = !UPS.some(u => g.canBuy(u));
}
let goalKey = '';
function goal() {
  const m = MISSIONS[S.mission], e = $('#goal'); e.hidden = !m; if (!m) return;
  const [a, b] = m.p(S), k = m.id + Math.min(a, b); if (k === goalKey) return; goalKey = k;
  e.innerHTML = `<span class="t">${esc(m.title)}${b > 1 ? `<span class="bar"><i style="width:${Math.min(100, a / b * 100)}%"></i></span>` : ''}</span><span class="n">${b > 1 ? fmt(Math.min(a, b)) + ' / ' + fmt(b) : '看說明'}</span>`;
}

/* ---------- 編輯器 ---------- */
const ta = $('#ta'), hl = $('#hl'), ed = $('#ed'), gut = $('#gut'); const LH = 24, PT = 8;
const prog = () => S.progs[S.cur]; let dbg = null, stepKey = '';
let hist = [], redo = [], histT = 0;
const WIDE = matchMedia('(min-width: 800px)'), MOUSE = matchMedia('(hover: hover) and (pointer: fine)'), PC = !!(window.Updater && Updater.os === 'win'); // 寬螢幕、有滑鼠和鍵盤、Windows 版
const lang = () => Langs.valid(prog().lang), CODEX = () => Langs.codex(lang()); // 圖鑑、任務範例、按鈕都跟著目前這支程式的語言
const COL = {}; for (const l of LANGS) { const py = l.id === 'py', c = l.id === 'c' || l.id === 'cpp'; COL[l.id] = new RegExp((py ? '(#.*$)|(f?"(?:\\\\.|[^"\\\\])*"?|f?\'(?:\\\\.|[^\'\\\\])*\'?)' : `(\\/\\/.*$|\\/\\*.*?(?:\\*\\/|$)${c ? '|^\\s*#.*$' : ''})|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'?${l.id === 'js' ? '|`(?:\\\\.|[^`\\\\])*`?' : ''})`) + '|(\\b\\d[\\d.]*\\b)|([\\p{L}_][\\p{L}\\p{N}_]*)|([&<>])', 'gu'); }
const CONST = new Set(['Up', 'Down', 'Left', 'Right', ...Object.values(CROPS).map(c => c.name)]);
function color(src, id = lang()) {
  const KW = ED[id].kw, BI = ED[id].fn;
  return src.split('\n').map(l => l.replace(COL[id], (m, c, s, n, w) => c ? `<span class="c">${esc(c)}</span>` : s ? `<span class="s">${esc(s)}</span>` : n ? `<span class="n">${n}</span>` : w ? (KW.has(w) ? `<span class="k">${w}</span>` : FUNCS[w] || BI.has(w) ? `<span class="f">${w}</span>` : CONST.has(w) ? `<span class="v">${w}</span>` : w) : esc(m))).join('\n');
}
function paint() {
  const v = ta.value, n = v.split('\n').length; hl.innerHTML = color(v) + '\n';
  if (gut.childElementCount !== n) gut.innerHTML = Array.from({ length: n }, (_, i) => `<b>${i + 1}</b>`).join('');
  paintErr(); caret();
}
function paintErr() {
  const e = err && errPi === S.cur ? err : null, b = $('#errbar'), d = $('#diag'); if (isB()) B.mark('bad', e ? e.line : -1);
  gut.querySelectorAll('.e').forEach(x => x.classList.remove('e')); b.style.display = e ? 'block' : 'none'; d.className = e ? 'on' : '';
  if (!e) return; b.style.top = PT + (e.line - 1) * LH + 'px'; if (gut.children[e.line - 1]) gut.children[e.line - 1].classList.add('e');
  d.innerHTML = `<span>${isB() ? '' : `第 ${e.line} 行:`}${esc(e.title)}</span><button data-a="err">怎麼修</button>`; punct(d);
}
const mctx = document.createElement('canvas').getContext('2d');
function caretXY() { const b = ta.value.slice(0, ta.selectionStart), i = b.lastIndexOf('\n') + 1; mctx.font = getComputedStyle(ta).font || '16px monospace'; return [6 + mctx.measureText(b.slice(i)).width, PT + (b.split('\n').length - 1) * LH]; }
function caret(follow) {
  const [x, y] = caretXY(), c = $('#caret'); c.style.left = x + 'px'; c.style.top = y + 'px';
  if (follow) { if (y < ed.scrollTop + 4) ed.scrollTop = Math.max(0, y - 8); else if (y + LH + 8 > ed.scrollTop + ed.clientHeight) ed.scrollTop = y + LH + 12 - ed.clientHeight; const gx = x + 34; if (gx > ed.scrollLeft + ed.clientWidth - 24) ed.scrollLeft = gx - ed.clientWidth + 60; else if (gx < ed.scrollLeft + 50) ed.scrollLeft = Math.max(0, gx - 80); }
}
function snap(force) { const n = Date.now(), l = hist[hist.length - 1]; if (l && l.v === ta.value) return; if (force || n - histT > 600 || !l) { hist.push({ v: ta.value, p: ta.selectionStart }); if (hist.length > 200) hist.shift(); } histT = n; }
let before = { v: '', p: 0 }, lintT;
/* 積木模式:文字程式藏在 ta 裡,積木編輯器每次改動都會寫回來 */
const isB = () => lang() === 'bk', parsed = src => { try { const t = Blocks.parse(src); Blocks.toSrc(t); return t; } catch (e) { return []; } };
function where(n, pi = S.cur) { const p = S.progs[pi]; if (Langs.valid(p.lang) !== 'bk') return `第 ${n} 行`; const b = Blocks.atLine(parsed(p.src), n), t = b ? Blocks.text(b) : '程式'; return `「${t.length > 16 ? t.slice(0, 16) + '…' : t}」`; }
const B = new BlockUI({ ws: $('#ws'), cats: $('#bcats'), tray: $('#tray'), tool: $('#tool'), lib: () => g.lib(), icons, toast, close: () => close(), sheet: (t, h) => sheet(t, h), entry: id => entry(id), locked: () => { const d = g.runOf(S.cur); return !!(d && d.run.stepping); }, commit(src) { ta.value = src; changed(); } });
function syncB() { if (isB() && B.src !== ta.value) B.load(ta.value, true); }
const openLib = (() => { const l = g.lib(); for (const k of ['funcs', 'consts']) for (const n in l[k]) l[k][n] = Object.assign({}, l[k][n], { locked: undefined }); return l; })(); // 翻譯時不管有沒有解鎖
const codeBox = (src, l = lang()) => l === 'bk' ? Blocks.snippet(src) : `<pre>${color(src, l)}</pre>`;
function changed() {
  if (dbg && dbg.pi === S.cur) { if (g.runOf(S.cur)) { g.stop(S.cur); toast('程式改過了,逐步執行已停止'); } dbg = null; }
  prog().src = ta.value; before = { v: ta.value, p: ta.selectionStart };
  if (err && errPi === S.cur) err = null;
  paint(); caret(true); sug(); clearTimeout(lintT); lintT = setTimeout(lint, 900);
}
function lint() { if (g.runOf(S.cur)) return; const e = g.compile(ta.value, lang()).error; err = e; errPi = S.cur; paintErr(); }
function edit(a, b, t, sel) { snap(true); redo = []; ta.setRangeText(t, a, b, 'end'); if (sel !== undefined) ta.selectionStart = ta.selectionEnd = sel; changed(); }
function loadProg() {
  if (isB() && !Blocks.can(prog().src)) { prog().lang = 'py'; toast('這支程式有積木拼不出來的寫法,改用 Python 打開', true); }
  const b = isB(); document.body.classList.toggle('blocks', b); $('#bw').hidden = !b; if (b) B.load(prog().src); loadText(); if (scene && view === 'farm') scene.resize();
}
function loadText() { redo = []; symbols(); ta.value = prog().src; ta.selectionStart = ta.selectionEnd = ta.value.length; hist = []; before = { v: ta.value, p: ta.value.length }; err = null; ed.scrollTop = 0; ed.scrollLeft = 0; paint(); sug(); tabs(); runBtn(); lint(); }
ta.addEventListener('input', e => {
  const v = ta.value, p = ta.selectionStart, o = before;
  if (o.v !== v && (Date.now() - histT > 600 || Math.abs(v.length - o.v.length) > 1)) { hist.push(o); if (hist.length > 200) hist.shift(); } histT = Date.now(); redo = []; popOn = !e.isComposing && e.inputType !== 'insertFromPaste' && MOUSE.matches; popI = 0;
  if (!e.isComposing && v.length === o.v.length + 1 && v[p - 1] === '\n') { // 換行自動縮排
    const l = v.slice(v.lastIndexOf('\n', p - 2) + 1, p - 1), [s, c] = afterNl(l, v, p); if (s) { ta.setRangeText(s, p, p, 'end'); ta.selectionStart = ta.selectionEnd = p + c; }
  } else if (!e.isComposing && v.length === o.v.length + 1 && v[p - 1] === '}' && lang() !== 'py') { // 右大括號自動對齊
    const a = v.lastIndexOf('\n', p - 1) + 1; if (/^ *$/.test(v.slice(a, p - 1))) ta.setRangeText(openIndent(v, p - 1) + '}', a, p, 'end');
  } else if (v.length === o.v.length - 1 && e.inputType === 'deleteContentBackward') { // 在縮排裡刪除,一次退一層
    const ls = v.lastIndexOf('\n', p - 1) + 1, l = v.slice(ls, p); if (/^ +$/.test(l) && l.length % 4 === 3 && o.v[p] === ' ') ta.setRangeText('', p - 3, p, 'end');
  }
  changed();
});
const nextIndent = l => { const i = /^ */.exec(l)[0]; if (lang() !== 'py') return /\{\s*(\/\/.*)?$/.test(l) ? i + '    ' : i; return /:\s*(#.*)?$/.test(l) ? i + '    ' : /^\s*(return|break|continue|pass)\b/.test(l) ? i.slice(4) : i; };
// 換行後要補上的內容,和游標位置。大括號語言會順便補上右大括號
function afterNl(l, v, p) {
  const s = nextIndent(l); if (lang() === 'py' || !/\{\s*$/.test(l)) return [s, s.length];
  const i = /^ */.exec(l)[0], rest = v.slice(p).split('\n')[0].trim(); if (rest.startsWith('}')) return [s + '\n' + i, s.length];
  return !rest && v.split('{').length > v.split('}').length ? [s + '\n' + i + '}', s.length] : [s, s.length];
}
function openIndent(v, p) { let n = 0; for (let i = p - 1; i >= 0; i--) { if (v[i] === '}') n++; else if (v[i] === '{' && n-- === 0) return /^ */.exec(v.slice(v.lastIndexOf('\n', i) + 1, i))[0]; } return ''; }
ta.addEventListener('keydown', e => {
  if (e.isComposing) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), go = f => { e.preventDefault(); f(); };
  if (!$('#pop').hidden) {
    if (k === 'tab' && !e.shiftKey) return go(() => takeSug(popI)); if (k === 'escape') { e.stopPropagation(); return go(popOff); }
    if (k === 'arrowdown' || k === 'arrowup') return go(() => { const n = Math.min(8, sugs.length); popI = (popI + (k === 'arrowdown' ? 1 : n - 1)) % n; drawPop(); });
    if (/^(arrow|home|end|page|enter)/.test(k)) popOff();
  }
  if (k === 'tab') go(KEYS[e.shiftKey ? 'out' : 'in']); else if (c && (k === 'y' || k === 'z' && e.shiftKey)) go(KEYS.redo); else if (c && k === 'z') go(KEYS.undo); else if (c && k === '/') go(KEYS.note);
});
/* 打字時在游標旁邊列出建議(有鍵盤時) */
let popOn = false, popI = 0; const popOff = () => { popOn = false; drawPop(); };
function takeSug(i) { const x = sugs[i]; popOn = false; if (x) { edit(x.a, ta.selectionEnd, x.t, x.c >= 0 ? x.a + x.c : undefined); ta.focus(); } drawPop(); }
function drawPop() {
  const p = $('#pop'), on = popOn && document.activeElement === ta && !isB() && !ta.readOnly && ta.selectionStart === ta.selectionEnd && sugs.length && sugs[0].a < ta.selectionStart; p.hidden = !on; if (!on) return;
  p.innerHTML = sugs.slice(0, 8).map((x, i) => `<button data-g="${i}" class="${i === popI ? 'on' : ''}" tabindex="-1">${esc(x.label)}</button>`).join('') + '<small>Tab 採用,↑↓ 選擇</small>'; punct(p);
  const r = $('#pad').getBoundingClientRect(), [x, y] = caretXY(), h = p.offsetHeight, top = r.top + y + LH + 4, e = ed.getBoundingClientRect(); if (r.top + y < e.top || r.top + y > e.bottom) { p.hidden = true; return; }
  p.style.left = Math.max(8, Math.min(r.left + x - 12, innerWidth - p.offsetWidth - 8)) + 'px'; p.style.top = (top + h > innerHeight - 8 ? r.top + y - h - 4 : top) + 'px';
}
$('#pop').addEventListener('mousedown', e => e.preventDefault()); $('#pop').addEventListener('click', e => { const b = e.target.closest('button'); if (b) takeSug(+b.dataset.g); });
ed.addEventListener('scroll', () => { if (!$('#pop').hidden) drawPop(); }); ta.addEventListener('blur', () => popOff()); ta.addEventListener('mousedown', () => popOff());
for (const q of ['#sug', '#tablist', '#items']) $(q).addEventListener('wheel', e => { if (!e.deltaX && e.deltaY) { $(q).scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false }); // 滑鼠滾輪左右捲動
document.addEventListener('selectionchange', () => { if (document.activeElement === ta) { before.p = ta.selectionStart; caret(true); sug(); } });
ta.addEventListener('click', () => { caret(); sug(); });
const lineAt = p => { const v = ta.value, a = v.lastIndexOf('\n', p - 1) + 1; let b = v.indexOf('\n', p); if (b < 0) b = v.length; return [a, b, v.slice(a, b)]; };
function shift(dir) {
  const s = ta.selectionStart, e = ta.selectionEnd, [a] = lineAt(s), [, b] = lineAt(e), ls = ta.value.slice(a, b).split('\n');
  const out = ls.map(l => dir > 0 ? '    ' + l : l.replace(/^ {1,4}/, '')); const d0 = out[0].length - ls[0].length, all = out.join('\n');
  snap(true); ta.setRangeText(all, a, b); ta.selectionStart = Math.max(a, s + d0); ta.selectionEnd = Math.max(a, e + all.length - (b - a)); changed();
}
const KEYS = {
  redo() { const h = redo.pop(); if (!h) return toast('沒有可以重做的內容', true); hist.push({ v: ta.value, p: ta.selectionStart }); ta.value = h.v; ta.selectionStart = ta.selectionEnd = Math.min(h.p, h.v.length); changed(); },
  note() { // 加上或拿掉註解
    const s = ta.selectionStart, e = ta.selectionEnd, [a] = lineAt(s), [, b] = lineAt(e), ls = ta.value.slice(a, b).split('\n'), c = ED[lang()].com, on = ls.every(l => !l.trim() || l.trimStart().startsWith(c)), min = Math.min(...ls.filter(l => l.trim()).map(l => /^ */.exec(l)[0].length));
    if (!Number.isFinite(min)) return; const out = ls.map(l => !l.trim() ? l : on ? l.replace(c === '#' ? /^( *)# ?/ : /^( *)\/\/ ?/, '$1') : l.slice(0, min) + c + ' ' + l.slice(min)).join('\n'); edit(a, b, out); if (s === e) ta.selectionStart = ta.selectionEnd = Math.max(a, s + out.length - (b - a)); else { ta.selectionStart = a; ta.selectionEnd = a + out.length; }
  },
  in: () => shift(1), out: () => shift(-1),
  nl() { const p = ta.selectionStart, [a, , l] = lineAt(p); const [s, c] = afterNl(l.slice(0, p - a), ta.value, ta.selectionEnd); edit(p, ta.selectionEnd, '\n' + s, p + 1 + c); },
  bs() { const p = ta.selectionStart, e = ta.selectionEnd; if (p !== e) return edit(p, e, ''); if (!p) return; const [a] = lineAt(p), l = ta.value.slice(a, p); edit(/^ +$/.test(l) ? p - ((l.length - 1) % 4 + 1) : p - 1, p, ''); },
  undo() { let h = hist.pop(); while (h && h.v === ta.value) h = hist.pop(); if (!h) return toast('沒有可以復原的內容', true); redo.push({ v: ta.value, p: ta.selectionStart }); ta.value = h.v; ta.selectionStart = ta.selectionEnd = Math.min(h.p, h.v.length); changed(); }
};
let symL = ''; function symbols() { const l = lang(); if (l === symL) return; symL = l; $('#syms').innerHTML = ED[l].syms.map(c => `<button data-s="${esc(c)}">${esc(c)}</button>`).join(''); $('#syms').scrollLeft = 0; }

/* 指令建議:點一下就能插入,不必打字 */
let sugs = [];
function sugBrace() { // C、C++、Rust、JavaScript
  const id = lang(), E = ED[id], p = ta.selectionStart, [a, b] = lineAt(p), l = ta.value.slice(a, p), after = ta.value.slice(p, b), lib = g.lib(), ind = /^ */.exec(l)[0], out = [], rs = id === 'rs';
  const word = (/[\p{L}_][\p{L}\p{N}_]*$/u.exec(l) || [''])[0], pre = l.slice(0, l.length - word.length), blank = !pre.trim(), unl = n => !(lib.funcs[n] || lib.consts[n] || {}).locked, crops = Object.values(CROPS).map(c => c.name).filter(unl), dirs = ['Up', 'Down', 'Left', 'Right'];
  if (/\/\//.test(l.replace(/"[^"]*"|'[^']*'/g, ''))) { sugs = []; return drawSug(); }
  const add = (label, t = label, o) => { if (!out.some(x => x.label === label)) out.push(Object.assign({ label, t }, o)); };
  const blk = (label, t, i, lead = '') => { const s = lead + t.replace(/\n/g, '\n' + i), c = s.indexOf('|'); add(label, s.replace('|', ''), { c }); };
  const acts = ['harvest();', 'move(', ...(S.up.rice ? ['till();', 'plant('] : []), ...(S.up.water ? ['water();'] : []), ...(S.up.fleet ? ['spawn('] : [])], end = after.startsWith(')') ? '' : ')', st = end && /^\s*(move|plant|spawn)\(\s*$/.test(pre) ? ';' : '';
  let app = false;
  if (/\bmove\(\s*$/.test(pre)) dirs.forEach(d => add(d, d + end + st)); else if (/\b(plant|get_item)\(\s*$/.test(pre)) crops.forEach(d => add(d, d + end + st)); else if (/\bspawn\(\s*$/.test(pre)) for (const m of ta.value.matchAll(/\b(?:void|int|double|bool|string|Crop|Dir|fn|function)\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(([^)]*)/gu)) { if (m[1] !== 'main') add(m[1], /[^\s]/.test(m[2].replace(/\bvoid\b/, '')) ? m[1] + ', ' : m[1] + end + st); } else if (/get_crop\(\)\s*[=!]==?\s*$/.test(pre)) [...crops, Langs.NIL[id]].forEach(x => add(x));
  else if (blank) {
    if (word) { Object.keys(FUNCS).filter(unl).forEach(f => add(FUNCS[f].max ? f + '(' : f + '();')); [...E.vals, ...dirs, ...crops].forEach(x => add(x)); } else acts.forEach(x => add(x));
    E.blk.forEach(([n, t]) => blk(n, t, ind)); E.words.forEach(x => add(x));
  } else if (!word && !after.trim() && /[;{}]\s*$/.test(l)) { // 這一句寫完了:直接接在下一行
    const ni = nextIndent(l); acts.forEach(x => add(x, '\n' + ni + x)); E.blk.slice(0, 4).forEach(([n, t]) => blk(n, t, ni, '\n' + ni)); app = true;
  } else if (/\b(if|while|return|match|in)\s*\(?\s*$|[=<>+\-*/%(,!&|]\s*$/.test(pre)) {
    ['can_harvest()', E.not, 'get_crop()', ...(S.up.sweet ? ['measure()'] : []), ...(S.up.water ? ['get_water()'] : []), 'get_x()', 'get_y()', 'get_size()', 'get_item(', 'true'].forEach(x => add(x)); if (word) [...dirs, ...crops, ...E.vals, 'get_time()', 'is_tilled()'].filter(x => unl(x.replace('()', ''))).forEach(x => add(x));
  } else {
    const open = l.split('(').length - l.split(')').length, head = /^\s*(\}\s*)?(else\s+)?(if|while|for|match|switch)\b/.test(l); app = !word;
    if (head && !after.trim() && open <= 0) blk(' {', ' {\n    |\n}', ind); else if (!head && open <= 0) add(';'); if (open > 0) add(')');
    [' == ', ' != ', ' && ', ' || ', ' > ', ' < ', ' + ', ' - '].forEach(x => add(x));
  }
  if (!app && !/\b(move|plant|spawn)\(\s*$/.test(pre)) { const v = ta.value; for (const m of v.matchAll(/\b(?:void|int|double|bool|string|Crop|Dir|fn|function)\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(/gu)) if (m[1] !== 'main') add(m[1] + '('); for (const m of v.matchAll(/\b(?:let(?:\s+mut)?|const|var|int|double|bool|auto|string|Crop|Dir|for)\s+([\p{L}_][\p{L}\p{N}_]*)\s*(?:[=;:]|in\b|of\b)/gu)) if (!ED[id].kw.has(m[1])) add(m[1]); }
  let r = out; if (word && !app) { const w = word.toLowerCase(), s = x => x.label.toLowerCase(); r = out.filter(x => s(x).startsWith(w) && x.label !== word).concat(out.filter(x => !s(x).startsWith(w) && s(x).includes(w) && w.length > 1)); if (!r.length) { r = [' == ', ' + ', ';', ')'].map(x => ({ label: x, t: x, app: 1 })); } } void rs;
  sugs = r.slice(0, 24).map(x => Object.assign(x, { a: app || x.app ? p : p - word.length, p })); drawSug();
}
function sug() {
  if (isB()) return B.palette();
  if (lang() !== 'py') return sugBrace();
  const p = ta.selectionStart, [a, b] = lineAt(p), l = ta.value.slice(a, p), lib = g.lib(), ind = /^ */.exec(l)[0], out = [];
  const word = (/[\p{L}_][\p{L}\p{N}_]*$/u.exec(l) || [''])[0], pre = l.slice(0, l.length - word.length), blank = !pre.trim(), after = ta.value.slice(p, b);
  const unl = n => !(lib.funcs[n] || lib.consts[n] || {}).locked, crops = Object.values(CROPS).map(c => c.name).filter(unl), dirs = ['Up', 'Down', 'Left', 'Right'];
  const add = (label, t = label) => { if (!out.some(x => x.label === label)) out.push({ label, t }); };
  const blk = h => add(h, h + '\n' + ind + '    ');
  if (/#/.test(l.replace(/"[^"]*"|'[^']*'/g, ''))) { sugs = []; $('#sug').innerHTML = ''; return; }
  const end = after.startsWith(')') ? '' : ')';
  if (/\bmove\(\s*$/.test(pre)) dirs.forEach(d => add(d, d + end));
  else if (/\b(plant|get_item)\(\s*$/.test(pre)) crops.forEach(d => add(d, d + end));
  else if (/\bspawn\(\s*$/.test(pre)) for (const m of ta.value.matchAll(/\bdef\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(([^)]*)/gu)) add(m[1], m[2].trim() ? m[1] + ', ' : m[1] + end);
  else if (/get_crop\(\)\s*(==|!=)\s*$/.test(pre)) [...crops, 'None'].forEach(x => add(x));
  const ctx = out.length > 0, f0 = Object.keys(FUNCS).filter(unl);
  const stm = () => {
    if (word) { f0.forEach(f => add(FUNCS[f].max ? f + '(' : f + '()')); ['True', 'False', 'None', ...dirs, ...crops].forEach(x => add(x)); }
    else { ['harvest()', 'move(', ...(S.up.rice ? ['till()', 'plant('] : []), ...(S.up.water ? ['water()'] : []), ...(S.up.fleet ? ['spawn('] : [])].forEach(x => add(x)); }
    blk('while True:'); blk('if can_harvest():'); blk('for i in range(get_size()):'); blk('else:'); add('if '); add('while '); add('elif '); add('def '); add('print('); add('wait('); add('break'); add('return '); add('continue'); add('global ');
  };
  if (!ctx) {
    if (blank) stm();
    else if (/\b(if|while|elif|and|or|not|return|in)\s+$|[=<>+\-*/%(,]\s*$/.test(pre)) { ['can_harvest()', 'not ', 'get_crop()', ...(S.up.sweet ? ['measure()'] : []), ...(S.up.water ? ['get_water()'] : []), 'get_x()', 'get_y()', 'get_size()', 'get_item(', 'True', 'range(', 'len('].forEach(x => add(x)); if (word) [...dirs, ...crops, 'None', 'False', 'get_time()'].forEach(x => add(x)); }
    else if (!after.trim() && (/^\s*(?!if\b|elif\b|while\b|for\b|def\b|return\b)[\p{L}_][\p{L}\p{N}_]*\(.*\)$/u.test(l) || /^\s*(break|continue|pass)$/.test(l))) { // 這一句寫完了:建議直接接在下一行
      const ni = nextIndent(l); ['harvest()', 'move(', ...(S.up.rice ? ['till()', 'plant('] : []), ...(S.up.water ? ['water()'] : []), ...(S.up.fleet ? ['spawn('] : [])].forEach(x => add(x, '\n' + ni + x));
      ['if can_harvest():', 'while True:', 'for i in range(get_size()):'].forEach(h => add(h, '\n' + ni + h + '\n' + ni + '    ')); out.forEach(x => x.app = 1); sugs = out.map(x => Object.assign(x, { a: p, p })); return drawSug();
    }
    else if (!word || /\)$/.test(l)) { if (/^\s*(if|elif|while|for|def)\b/.test(l) && !/:\s*$/.test(l)) add(':', ':\n' + ind + '    '); [' == ', ' != ', ' and ', ' or ', ' > ', ' < ', ' + ', ' - ', ')'].forEach(x => add(x)); }
    for (const m of ta.value.matchAll(/(?:^|\n)\s*(?:(def)\s+)?([\p{L}_][\p{L}\p{N}_]*)\s*(\(|=(?!=))/gu)) { if (m[1]) add(m[2] + '('); else if (m[3] === '=') add(m[2]); }
  }
  let r = out; if (word) { const w = word.toLowerCase(); r = out.filter(x => x.label.toLowerCase().startsWith(w) && x.label !== word).concat(out.filter(x => !x.label.toLowerCase().startsWith(w) && x.label.toLowerCase().includes(w) && w.length > 1)); if (!r.length && /^\s*(if|elif|while|for|def)\b/.test(l)) r = [{ label: ':', t: ':\n' + ind + '    ', app: 1 }, { label: ' == ', t: ' == ', app: 1 }]; }
  sugs = r.slice(0, 24).map(x => Object.assign(x, { a: x.app ? p : p - word.length, p }));
  drawSug();
}
function drawSug() {
  drawPop(); const box = $('#sug'), html = sugs.map((x, i) => `<button data-g="${i}">${esc(x.label.trim() ? x.label : '␣')}</button>`).join(''); if (box._h !== html) { box.innerHTML = html; box._h = html; box.scrollLeft = 0; }
}
$('#keys').addEventListener('mousedown', e => e.preventDefault()); $('#sug').addEventListener('mousedown', e => e.preventDefault());
$('#keys').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.k) return KEYS[b.dataset.k](); const p = ta.selectionStart, [a] = lineAt(p); if (b.dataset.s === '}' && lang() !== 'py' && /^ *$/.test(ta.value.slice(a, p))) edit(a, ta.selectionEnd, openIndent(ta.value, p) + '}'); else edit(p, ta.selectionEnd, b.dataset.s); });
$('#sug').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; takeSug(+b.dataset.g); });

/* ---------- 程式分頁與執行 ---------- */
function tabs() {
  $('#tablist').innerHTML = S.progs.map((p, i) => { const ds = g.drones.filter(d => d.run && d.run.pi === i); return `<button role="tab" aria-selected="${i === S.cur}" data-a="tab" data-i="${i}">${ds.map(d => `<i style="--c:${Art.DRONES[d.i]}"></i>`).join('')}${esc(p.name)}<small>${LG[Langs.valid(p.lang)].tag}</small></button>`; }).join('') + '<button class="add" data-a="addprog" aria-label="新增程式">+</button>';
  showTab();
}
function showTab() { const l = $('#tablist'), t = l.children[S.cur]; if (!t) return; const a = t.offsetLeft - l.offsetLeft; if (a < l.scrollLeft) l.scrollLeft = a; else if (a + t.offsetWidth > l.scrollLeft + l.clientWidth) l.scrollLeft = a + t.offsetWidth - l.clientWidth; }
function runBtn() { const r = !!g.runOf(S.cur), b = $('#run'); b.className = r ? 'stop' : ''; b.textContent = r ? '停止' : '執行'; $('#again').className = r ? 'on' : ''; stepKey = ''; }

/* ---------- 逐步執行 ---------- */
// dbg.r 是正在看的那一次執行;程式跑完後仍保留,讓最後的值留在畫面上
function stepUI() {
  const d = g.runOf(S.cur), live = d && d.run.stepping ? d.run : null, r = live || (dbg && dbg.pi === S.cur && !d ? dbg.r : null);
  const key = [S.cur, d ? 1 : 0, r ? r.steps : '', live ? live.paused : 'end'].join(); if (key === stepKey) return; stepKey = key;
  document.body.classList.toggle('stepping', !!r); $('#step').hidden = !r; ta.readOnly = !!live;
  const sb = $('#stepbtn'); sb.hidden = !!live; sb.textContent = d ? '暫停' : '逐步'; sb.setAttribute('aria-label', d ? '暫停,改成逐步執行' : '逐步執行'); sb.dataset.a = d ? 'pause' : 'stepstart'; showTab();
  if (!r) return;
  if (!dbg || dbg.r !== r) dbg = { pi: S.cur, r, prev: null };
  const nx = $('#next'), ct = $('#cont'); nx.className = live && !live.paused ? 'busy' : ''; nx.textContent = live ? '下一行' : '再看一次'; nx.dataset.a = live ? 'next' : 'stepstart'; ct.textContent = live ? '繼續執行' : '關閉'; ct.dataset.a = live ? 'resume' : 'stepclose';
  if (isB()) { nx.textContent = live ? '下一步' : '再看一次'; } const say = n => isB() ? (n.code ? Blocks.trace(n.text) : Blocks.say(n.text)) : n.text;
  if (live && !live.paused) { if (!live.steps) $('#watch').innerHTML = '<div class="at">暫停中</div>'; return; } // 動作還在進行,先留著上一步的內容
  const it = r.it, drone = live ? d : null, now = new Map(), mine = isB() ? new Set(Blocks.vars(B.tree)) : null; // 積木的迴圈計數是自動取名的,不用顯示
  const scopes = it.watch(), list = scopes.map(s => {
    const all = mine ? s.vars.filter(x => mine.has(x[0])).map(([n, v]) => [n, Blocks.trace(v)]) : s.vars, vs = all.filter(x => x[1].length <= 40).concat(all.filter(x => x[1].length > 40)).map(([n, v]) => { const k = (s.scope || '') + '.' + n; now.set(k, v); const o = dbg.prev && dbg.prev.get(k), ch = dbg.prev && o !== v; return `<span class="${ch ? 'ch' : ''}"><b>${esc(n)}</b>${ch && o !== undefined && o.length < 14 ? `<s>${esc(o)} ➜ </s>` : ''}${esc(v)}</span>`; }).join('');
    return (scopes.length > 1 ? `<div class="sc">${s.scope ? `<span class="mono">${esc(s.scope)}</span> 裡的變數` : '外面的變數'}</div>` : '') + (vs ? `<div class="vs">${vs}</div>` : scopes.length > 1 ? '' : '<div class="nt">還沒有變數。</div>');
  }).join('');
  let spot = '';
  if (drone) { const c = g.cell(drone.x, drone.y); spot = `<div class="nt">無人機在 (${drone.x}, ${drone.y}),腳下${c.crop ? `是${CROPS[c.crop].zh},${c.g >= 1 ? '已成熟' : `長到 ${Math.floor(c.g * 100)}%`}` : '是空地'}</div>`; }
  const notes = (it.notes || []).slice(-4).map(n => `<div class="nt">${esc(where(n.line))}:${n.code && !isB() ? `<span class="mono">${esc(n.text)}</span>` : esc(say(n))}</div>`).join('');
  const w = $('#watch'); w.innerHTML = `<div class="at">${live ? `接下來${isB() ? '做' : '執行'}${esc(where(it.line))}` : '程式跑完了'}</div>${notes}${list}${spot}`; punct(w); w.scrollTop = 0; dbg.prev = now;
  const ch = w.querySelector('.ch'); if (ch) { const over = ch.getBoundingClientRect().top + 34 - w.getBoundingClientRect().bottom; if (over > 0) w.scrollTop = over; } // 剛改變的值一定要看得到
  if (live && isB()) B.go(it.line); else if (live) { const y = PT + (it.line - 1) * LH; if (y < ed.scrollTop + LH || y + 2 * LH > ed.scrollTop + ed.clientHeight) ed.scrollTop = Math.max(0, y - ed.clientHeight / 2 + LH); }
}
function addProg(name, src, l = S.lang || 'py') {
  if (S.progs.length >= 12) { toast('最多 12 支程式,先刪掉不用的', true); return false; }
  let n = 1; if (!name) { while (S.progs.some(p => p.name === '程式 ' + n)) n++; name = '程式 ' + n; }
  S.progs.push({ name, src, lang: l }); S.cur = S.progs.length - 1; loadProg(); const t = $('#tablist'); t.scrollLeft = t.scrollWidth; return true;
}

/* ---------- 面板 ---------- */
const X = '<button data-a="close" aria-label="關閉"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
let onClose = null;
function sheet(title, html, cls) { const s = $('#sheet'); s.className = cls || ''; s.innerHTML = (title === null ? '' : `<div class="hd"><h3>${esc(title)}</h3>${X}</div>`) + html; punct(s); s.hidden = $('#veil').hidden = false; s.style.animation = 'none'; void s.offsetWidth; s.style.animation = ''; s.scrollTop = 0; if (document.activeElement === ta) ta.blur(); s.focus({ preventScroll: true }); }
function close() { if (sim) return; $('#sheet').hidden = $('#veil').hidden = true; $('#sheet').innerHTML = ''; const f = onClose; onClose = null; if (f) f(); }
const reward = r => { const k = Object.keys(r); return k.length ? `<p class="cost">獎勵 ${k.map(i => `<span><img src="${icons[i]}" alt="${CROPS[i].zh}">${r[i]}</span>`).join('')}</p>` : ''; };

function errSheet() {
  const e = err; if (!e) return; const src = ta.value.split('\n'), a = Math.max(1, e.line - 1), b = Math.min(src.length, e.line + 1); let ex = '';
  for (let i = a; i <= b; i++) { const l = src[i - 1]; ex += `<div class="${i === e.line ? 'bad' : ''}"><s>${i}</s>${i === e.line && e.kind === 'syntax' && e.len ? esc(l.slice(0, e.col)) + `<em>${esc(l.slice(e.col, e.col + e.len) || ' ')}</em>` + esc(l.slice(e.col + e.len)) : esc(l) || ' '}</div>`; }
  if (isB()) { const n = Blocks.atLine(B.tree, e.line), c = n && Object.assign({}, n, n.b ? { b: [] } : {}, n.c ? { c: [] } : {}); ex = c ? `<div class="blk">${Blocks.html([c]).replace('class="bl ', 'class="bl bad ')}</div>` : ''; } else ex = `<pre class="err">${ex}</pre>`;
  const old = e.fix && e.fix.type === 'replace' ? src[e.fix.line - 1] : null;
  const fix = e.fix ? isB() ? Blocks.snippet(e.fix.text) : `<pre class="diff">${old !== null ? `<div class="o">- ${esc(old)}</div>` : ''}${e.fix.text.split('\n').map(x => `<div class="w">+ ${esc(x)}</div>`).join('')}</pre>` : '';
  const id = refId(e.ref);
  sheet(isB() ? e.title : `第 ${e.line} 行:${e.title}`, `${ex}${e.msg ? `<h4>哪裡不對</h4><p>${esc(e.msg)}</p>` : ''}${e.hint || fix ? `<h4>怎麼修</h4><p>${esc(e.hint || '')}</p>${fix}` : ''}<div class="acts">${e.fix ? '<button class="btn hot" data-a="fix">幫我改</button>' : ''}${e.goUpgrade ? '<button class="btn hot" data-a="goup">去升級</button>' : ''}<button class="btn alt" data-a="goto">${e.fix ? '我自己改' : '回去修改'}</button>${id ? `<button class="btn alt" data-a="entry" data-id="${id}">看圖鑑</button>` : ''}</div>`);
}
const BKREF = { __proto__: null, compare: 'f_none', call: 'hole', indent: 'hole', builtin: 'math', string: 'math' }; // 積木圖鑑沒有的條目
const refId = r0 => { const r = isB() && BKREF[r0] || r0; return refOf(r); }, refOf = r => r && (ALIAS[r] || r) && CODEX().some(c => c.id === (ALIAS[r] || r)) ? (ALIAS[r] || r) : null;
function gotoLine(n) { if (isB()) return B.go(n, true); const v = ta.value.split('\n'); let p = 0; for (let i = 0; i < n - 1 && i < v.length; i++) p += v[i].length + 1; p += (v[n - 1] || '').length; ta.selectionStart = ta.selectionEnd = Math.min(p, ta.value.length); caret(true); sug(); }

/* ---------- 圖鑑 ---------- */
let q = '';
function codex() {
  $('#v-codex').innerHTML = `<div class="hl1"><h1>圖鑑</h1><button class="pickl" data-a="lang" aria-label="換語言">${LG[lang()].name}<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button></div><div class="top"><input id="q" type="search" placeholder="搜尋指令或關鍵字" aria-label="搜尋圖鑑" value="${esc(q)}"><div class="cats">${Langs.cats(lang()).map(c => `<button data-a="cat" data-c="${c[0]}">${c[1]}</button>`).join('')}</div></div><div id="clist"></div>`;
  $('#q').addEventListener('input', e => { q = e.target.value.trim(); clist(); }); clist();
}
function locked(c) { if (c.crop) return c.crop === 'grass' || S.up[c.crop] ? null : UP[c.crop].name; const e = g.compile(c.ex, lang()).error; return e && e.goUpgrade ? /「([^」]+)」,/.exec(e.msg)[1] : (c.needs || []).filter(n => !S.up[n]).map(n => UP[n].name)[0] || null; }
function clist() {
  const k = q.toLowerCase(), hit = c => !k || (c.t + c.s + c.d.join('') + c.id + c.ex).toLowerCase().includes(k); let h = '';
  for (const [id, name] of Langs.cats(lang())) {
    const l = CODEX().filter(c => c.cat === id && hit(c)); if (!l.length) continue; h += `<h2 id="c-${id}">${name}</h2>`;
    if (id === 'crop') h += `<div class="packs">${l.map(c => `<button class="pack ${S.up[c.crop] || c.crop === 'grass' ? '' : 'off'}" style="--pk:${Art.COLORS[c.crop]}" data-a="entry" data-id="${c.id}"><strong>${c.t}</strong><img src="${icons[c.crop]}" alt=""><small>${c.s}</small></button>`).join('')}</div>`;
    else h += l.map(c => { const lk = locked(c); return `<button class="row" data-a="entry" data-id="${c.id}"><span class="x"><b${id === 'cmd' && !isB() ? ' class="mono"' : ''}>${esc(c.t)}</b><small>${esc(c.s)}</small></span>${lk ? '<span class="lock">未解鎖</span>' : ''}</button>`; }).join('');
  }
  $('#clist').innerHTML = h || `<p style="padding:24px 0">找不到「${esc(q)}」。試試看英文指令名稱,或「迴圈」「縮排」這類關鍵字。</p>`; punct($('#v-codex'));
}
function entry(id) {
  const c = CODEX().find(x => x.id === id); if (!c) return; const lk = locked(c), u = c.crop && CROPS[c.crop];
  const info = u ? `<p class="cost">每株種子 ${Object.keys(u.cost).length ? Object.keys(u.cost).map(i => `<span><img src="${icons[i]}" alt="${CROPS[i].zh}">${u.cost[i]}</span>`).join('') : '免費'}</p><p>成熟時間約 ${u.time} 秒</p>` : '';
  sheet(c.t, `${u ? `<img src="${icons[c.crop]}" alt="" width="96" height="96" style="float:right">` : ''}<p><b>${esc(c.s)}</b></p>${info}${c.d.map(x => `<p>${md(x)}</p>`).join('')}${lk ? `<p><b style="color:var(--red)">需要先升級「${esc(lk)}」才能使用。</b></p>` : ''}<h4>範例</h4>${codeBox(c.ex)}<div class="acts"><button class="btn hot" data-a="tryit" data-id="${id}">用新分頁打開</button><button class="btn alt" data-a="insert" data-id="${id}">插入到目前程式</button></div>`);
}

/* ---------- 升級 ---------- */
const costHtml = c => `<span class="cost">${Object.keys(c).map(i => `<span class="${S.items[i] < c[i] ? 'no' : ''}"><img src="${icons[i]}" alt="${CROPS[i].zh}">${fmt(c[i])}</span>`).join('')}</span>`;
let upKey = '';
function upgrades(force) {
  const key = UPS.map(u => S.up[u.id] + (g.canBuy(u) ? 'y' : 'n') + Object.keys(g.costOf(u)).map(i => S.items[i] >= g.costOf(u)[i] ? 1 : 0).join('')).join(); if (!force && key === upKey) return; upKey = key;
  let h = '<h1>升級</h1>', gr = '';
  for (const u of UPS) {
    if (u.group === '品種改良' && !g.visible(u)) continue; if (u.group !== gr) { gr = u.group; h += `<h2>${gr}</h2>`; }
    const lv = S.up[u.id], vis = g.visible(u), max = lv >= u.max, eff = u.show ? (max ? u.show(lv) : `${u.show(lv)} ➜ ${u.show(lv + 1)}`) : '';
    h += `<div class="row ${vis ? '' : 'wait'}">${u.crop ? `<img src="${icons[u.crop]}" width="46" height="46" alt="">` : ''}<div class="x"><b>${u.name}</b><small>${u.desc}</small>${vis && eff ? `<small class="eff">${eff}</small>` : ''}${u.unlock && vis && !lv && !isB() ? `<small class="mono">${u.unlock.join('  ')}</small>` : ''}${u.max > 1 && vis ? `<div class="pips" aria-label="等級 ${lv}">${'<i class="on"></i>'.repeat(lv)}${'<i></i>'.repeat(u.max - lv)}</div>` : ''}${vis ? (max ? '' : costHtml(g.costOf(u))) : `<small>先解鎖${CROPS[u.req] ? CROPS[u.req].zh : ''}</small>`}</div>${max ? '<span class="buy done" style="display:grid;place-items:center">完成</span>' : vis ? `<button class="buy" data-a="buy" data-id="${u.id}" ${g.canBuy(u) ? '' : 'disabled'}>${u.id === 'fest' ? '舉辦' : u.max === 1 ? '解鎖' : '升級'}</button>` : ''}</div>`;
  }
  const v = $('#v-up'), y = v.scrollTop; v.innerHTML = h; punct(v); v.scrollTop = y;
}

/* ---------- 動作 ---------- */
function show(v) { view = v; for (const k of ['farm', 'codex', 'up']) $('#v-' + k).hidden = k !== v && !(k === 'farm' && WIDE.matches); document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); if (v === 'codex') codex(); if (v === 'up') upgrades(true); if (v === 'farm') { scene.resize(); caret(); } }
let wasStep = false;
function launch(stepping) {
  wasStep = stepping; dbg = null; prog().src = ta.value; clearTimeout(lintT); ta.blur(); syncB(); const r = g.start(S.cur, stepping); err = null;
  if (r.error) { err = r.error; errPi = S.cur; buzz(); beep(190, .25, 'sawtooth', .04, 110); paintErr(); gotoLine(err.line); errSheet(); }
  else if (r.busy) sheet('無人機都在忙', `<p>你有 ${g.count} 台無人機,全部都在工作。先停止其中一支,或升級機隊。</p><div class="acts"><button class="btn" data-a="stopall">停止其他程式,執行這支</button></div>`);
  else { paintErr(); beep(520, .1, 'triangle', .05, 880); }
  tabs(); runBtn(); save();
}
const ACT = {
  view: d => show(d.v), close,
  run() { if (g.runOf(S.cur)) g.stop(S.cur); else launch(false); },
  stepstart() { launch(true); }, pause() { g.pause(S.cur); stepKey = ''; }, next() { g.step(S.cur); }, resume() { g.resume(S.cur); dbg = null; stepKey = ''; }, stepclose() { dbg = null; stepKey = ''; },
  stopall() { close(); g.stopAll(); launch(wasStep); },
  again() { g.stop(S.cur); ACT.run(); },
  tab(d) { const i = +d.i; if (i === S.cur) return progSheet(); S.cur = i; loadProg(); },
  addprog() { addProg(null, ''); },
  rename() { const v = $('#pname').value.trim(); if (v) prog().name = v.slice(0, 16); tabs(); close(); },
  delprog() {
    if (S.progs.length < 2) return toast('至少要保留一支程式', true);
    sheet(`刪除「${prog().name}」?`, '<p>刪除後無法復原。</p><div class="acts"><button class="btn red" data-a="delyes">刪除程式</button><button class="btn alt" data-a="close">保留</button></div>');
  },
  delyes() { const i = S.cur; g.stop(i); dbg = null; S.progs.splice(i, 1); g.drones.forEach(d => { if (d.run && d.run.pi > i) d.run.pi--; }); S.cur = Math.max(0, i - 1); close(); loadProg(); },
  err: errSheet, goto() { const l = err ? err.line : 1; close(); show('farm'); gotoLine(l); },
  fix() {
    if (!err || !err.fix) return; snap(true); ta.value = Lang.applyFix(ta.value, err.fix); if (isB()) { B.hist.push(B.src); B.load(ta.value, true); close(); toast('改好了'); return changed(); } const l = err.fix.line; ta.selectionStart = ta.selectionEnd = ta.value.length; changed(); gotoLine(l); lint();
    if (err) { toast('改好這裡了,還有下一個'); errSheet(); } else { close(); toast('改好了,可以執行'); tune(523, 784); }
  },
  goup() { close(); show('up'); },
  entry(d) { entry(d.id); },
  tryit(d) { const c = CODEX().find(x => x.id === d.id); if (addProg(c.t.replace(/[(<].*/, '').trim().slice(0, 10), c.ex + '\n', lang())) { close(); show('farm'); } },
  insert(d) { const c = CODEX().find(x => x.id === d.id); if (isB()) { if (!B.free()) return; B.insertSrc(c.ex); } else insertCode(c.ex); close(); show('farm'); toast('已插入'); },
  goal() { goalSheet(); },
  usecode() { const m = MISSIONS[S.mission]; if (addProg(m.title.slice(0, 10), Langs.codeOf(m.code, lang()) + '\n', lang())) { close(); show('farm'); } },
  buy(d) { if (g.buy(d.id)) { save(); upgrades(true); items(); goal(); if (d.id === 'fest') return party(); const u = UP[d.id]; toast(u.unlock && u.max === 1 ? `解鎖了${u.name}` : `${u.name}升級了`); if (d.id === 'field') scene.n = 0; sug(); lint(); } },
  cat(d) { const e = $('#c-' + d.c); if (!e) { q = ''; codex(); } const t = $('#c-' + d.c), v = $('#v-codex'); v.scrollTop += t.getBoundingClientRect().top - v.getBoundingClientRect().top - 88; },
  log() { logSheet(); }, clearlog() { logs.length = 0; logSheet(); },
  awayerr() { const a = awayErr; close(); if (a) showErr(a.pi, a.e); },
  advise() { advise(); }, advgoal() { sheet('想買哪一個?', `<div class="plain">${UPS.filter(u => g.visible(u) && S.up[u.id] < u.max).map(u => `<button data-a="advpick" data-id="${u.id}">${esc(u.name)}</button>`).join('')}</div><div class="acts"><button class="btn alt" data-a="advise">讓顧問決定</button></div>`); }, advpick(d) { advise(d.id); },
  advbuy() { let n = 0; for (const id of rep ? rep.buy : []) if (g.buy(id)) n++; save(); items(); goal(); scene.n = 0; sug(); if (S.won && rep.buy.includes('fest')) return party(); toast(`買了 ${n} 項升級`); advise(); },
  advcode() {
    const busy = g.drones.filter(d => d.run && d.run.pi !== rep.pi && !Advisor.mate(S.progs[d.run.pi])).length >= g.count, x = rep.team || rep.best;
    sheet('顧問的程式', `<p>${Advisor.explain(x.o).map(x => esc(L_(x))).join('')}</p>${codeBox(Langs.advice(x.src, lang()))}${busy ? '<p class="fine">無人機都在忙,執行前要先停止其中一支。</p>' : ''}<div class="acts"><button class="btn hot" data-a="advrun">${rep.team ? `用 ${rep.team.n} 台無人機執行` : '開新分頁並執行'}</button><button class="btn alt" data-a="advopen">只開分頁</button><button class="btn alt" data-a="advback">上一頁</button></div>`);
  },
  sayit(d) { askRun(d.t, true); }, askopen() { const o = chat && chat.out, k = o ? putTab('照你說的', o.src, o.lang) : -1; if (k < 0) return -1; g.stop(k); S.cur = k; close(); show('farm'); loadProg(); save(); return k; }, askrun() { if (ACT.askopen() >= 0) launch(false); },
  advback() { advSheet(); }, advopen() { const k = advTab('顧問', (rep.team || rep.best).src); if (k < 0) return; S.cur = k; close(); show('farm'); loadProg(); save(); },
  advrun() {
    const was = rep.pi; S.progs.forEach((p, i) => { if (Advisor.mate(p)) g.stop(i); }); const k = advTab('顧問', (rep.team || rep.best).src); if (k < 0) return; if (k !== was) g.stop(was);
    S.cur = k; close(); show('farm'); loadProg(); launch(false);
  },
  lang() { langSheet(); },
  setlang(d) {
    const id = d.l, from = lang(), same = id === from, p = prog(), blank = !ta.value.trim() || LANGS.some(l => Langs.starter(l.id).trim() === ta.value.trim()); S.lang = id; if (id !== 'bk') S.text = id;
    if (!same) {
      if (blank) { g.stop(S.cur); dbg = null; p.lang = id; if (p.src.trim()) p.src = Langs.starter(id); loadProg(); toast(`改用${id === 'bk' ? '' : ' '}${LG[id].name}`); }
      else if (id === 'bk' && from === 'py' && Blocks.can(p.src)) { if (!addProg(p.name, p.src, id)) return; toast('已經把這支程式變成積木,原本的還在'); }
      else if (from === 'bk' || from === 'py') { let t = null; try { t = Langs.codeOf(p.src, id); if (Langs.compile(t, id, openLib).error) t = null; } catch (e) { /* 有空格,或是那種語言沒有的寫法 */ } if (!addProg(t ? p.name : null, t || Langs.starter(id), id)) return; toast(t ? `已經翻成 ${LG[id].name},原本的還在` : `開了新的 ${LG[id].name} 分頁。原本的程式還不能翻譯`); }
      else { if (!addProg(null, Langs.starter(id), id)) return; toast(`用 ${LG[id].name} 開了新分頁,原本的程式還在`); }
    }
    save(); close(); if (view === 'codex') codex();
  },
  settings() {
    sheet('設定', `${CL ? `<button class="set" data-a="account"><span>帳號與同步<br><small>${CL.me ? esc(CL.me.email) : '登入後,手機和電腦的進度會自動同步'}</small></span><span>${CL.me ? syncMsg ? '<b style="color:var(--red)">沒有同步</b>' : '同步中' : '登入'}</span></button>` : ''}<button class="set" data-a="simple"><span>簡單模式<br><small>不用打字,用積木拼出程式</small></span><span>${isB() ? '開' : '關'}</span></button><button class="set" data-a="sound"><span>音效</span><span>${S.sound ? '開' : '關'}</span></button><button class="set" data-a="lang"><span>程式語言<br><small>每支程式可以用不同的語言</small></span><span>${LG[lang()].name}</span></button>${MOUSE.matches ? '<button class="set" data-a="hotkeys"><span>鍵盤快捷鍵<br><small>不用滑鼠也能執行和除錯</small></span></button>' : ''}<button class="set" data-a="log"><span>執行紀錄<br><small>程式說的話和無人機的提醒</small></span></button><button class="set" data-a="backup"><span>備份與還原<br><small>${CL ? '不用帳號,用文字搬移進度' : '換裝置時,用文字搬移進度'}</small></span></button><button class="set" data-a="reset"><span style="color:var(--red)">重新開始</span></button><h4>這一版(${CHANGES[0].name})更新了什麼</h4>${notes(CHANGES[0])}<div class="acts">${window.Updater ? '<button class="btn alt" data-a="checkup">檢查更新</button>' : ''}<button class="btn alt" data-a="oldnotes">之前的更新</button></div>${canSave ? '' : '<p><b style="color:var(--red)">這個瀏覽器不允許存檔,關閉後進度會消失。請先用「備份與還原」保存。</b></p>'}`);
  },
  oldnotes() { sheet('之前的更新', CHANGES.slice(1).map(c => `<h4>${esc(c.name)} 版</h4>${notes(c)}`).join('') + '<div class="acts"><button class="btn alt" data-a="settings">回到設定</button></div>'); },
  checkup() { checkUpdate(true); }, update() { runUpdate(); }, allow() { Updater.allow(); }, reopen() { save(); Updater.restart(); }, webdl() { save(); Updater.browser(updSheet.u.name); },
  simple() { ACT.setlang({ l: isB() ? Langs.valid(S.text) : 'bk' }); show('farm'); },
  undo() { if (B.free()) B.undo(); }, big() { document.body.classList.toggle('big'); scene.resize(); },
  hotkeys() { sheet('鍵盤快捷鍵', `<div class="keysl">${[['Ctrl + Enter', '執行或停止程式'], ['F10', '逐步執行、下一行'], ['Tab', '採用建議;沒有建議時往右縮排'], ['Shift + Tab', '往左退一層'], ['Ctrl + /', '加上或拿掉註解'], ['Ctrl + Z', '復原'], ['Ctrl + Y', '重做'], ['Delete', '刪除選到的積木'], ['Ctrl + D', '複製選到的積木'], ['Alt + 1、2、3', '農田、圖鑑、升級'], ['Esc', '關閉面板、回到農田'], ...(PC ? [['F11', '全螢幕']] : [])].map(([k, t]) => `<span>${k.split(/ \+ |、/).map(x => `<kbd>${x}</kbd>`).join(' ')}</span><span>${t}</span>`).join('')}</div><div class="acts"><button class="btn alt" data-a="settings">回到設定</button></div>`); },
  account() { acctSheet(); }, syncnow() { sync(true); }, logout() { CL.signOut(); ask = null; syncMsg = ''; toast('已經登出,這台的進度還在'); acctSheet(); }, usecloud() { const c = ask; ask = null; close(); take(c, true).catch(e => toast(e.message, true)); }, uselocal() { const c = ask; ask = null; close(); CL.keep({ rev: c.rev }); CL.touch(); sync(true); },
  forgot() { const m = $('#amail').value.trim(); if (!m) return toast('先填 email,再按忘記密碼', true); CL.forgot(m).then(() => toast('如果這個 email 有註冊,就會收到重設密碼的信'), e => toast(e.message, true)); },
  delacct() { sheet('刪除帳號?', '<p>雲端的進度和帳號都會刪除,而且無法復原。這台裝置上的進度會留著。</p><div class="acts"><button class="btn red" data-a="delacctyes">刪除帳號</button><button class="btn alt" data-a="account">保留</button></div>'); }, delacctyes() { CL.remove().then(() => { toast('帳號已經刪除'); acctSheet(); }, e => toast(e.message, true)); },
  oldsave() { sheet('換回上一份進度?', '<p>這是上次從雲端換進來之前,這台裝置原本的進度。換回去之後,也會同步到雲端。</p><div class="acts"><button class="btn hot" data-a="oldyes">換回去</button><button class="btn alt" data-a="account">取消</button></div>'); }, oldyes() { const o = localStorage.getItem(OLD); if (!o) return; CL.touch(); S = migrate(JSON.parse(o)); localStorage.removeItem(OLD); restart(); },
  sound() { S.sound = !S.sound; ACT.settings(); beep(660); },
  backup() { save(); sheet('備份與還原', '<p>把下面整段文字複製起來保存。在另一台手機或電腦貼上後,按「還原」。</p><textarea id="bk" rows="6" spellcheck="false" aria-label="備份內容"></textarea><div class="acts"><button class="btn" data-a="copybk">複製備份</button><button class="btn alt" data-a="restore">還原</button></div>'); $('#bk').value = JSON.stringify(S); },
  copybk() { const t = $('#bk'); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* 下面會提示 */ } toast(ok ? '已複製備份' : '請長按文字,選擇複製', !ok); },
  restore() { let o; try { o = JSON.parse($('#bk').value); if (!o.items || !Array.isArray(o.grid) || !Array.isArray(o.progs) || !o.progs.every(p => typeof p.src === 'string' && typeof p.name === 'string')) throw 0; } catch (e) { return toast('這段文字不是完整的備份,請重新複製', true); } S = migrate(o); restart(); },
  reset() { sheet('重新開始?', '<p>作物、升級和你寫的程式都會清除,而且無法復原。</p><div class="acts"><button class="btn red" data-a="resetyes">全部清除</button><button class="btn alt" data-a="close">保留進度</button></div>'); },
  resetyes() { S = newState(); restart(); }
};
function restart() { leaving = true; g.stopAll(); S.runs = []; S.seen = 0; S.ver = CHANGES[0].code; save(); location.reload(); }
function insertCode(code) {
  const [a, b, l] = lineAt(ta.selectionStart); if (!ta.value.trim()) return edit(0, ta.value.length, code + '\n');
  const i = /^ */.exec(l)[0], t = code.split('\n').map(x => x ? i + x : x).join('\n'); if (!l.trim()) edit(a, b, t); else edit(b, b, '\n' + t);
}
/* ---------- 離開期間的收成 ---------- */
// 時間差由 frame() 算出:只要畫面停過(切到別的 App、螢幕關閉、遊戲被關掉),回來的第一個畫面就會補算
function span(s) { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ' 小時' : '') + (h && m ? ' ' : '') + (m ? m + ' 分鐘' : h ? '' : Math.floor(s) + ' 秒'); }
function startAway(gone) {
  const sec = Math.min(gone, g.awayLimit());
  if (!g.working()) { g.idle(sec); if (gone >= 60) toast('離開前讓程式執行,無人機就會繼續工作'); return; }
  sim = { gone, sec, left: sec, ends: [], missions: [], from: Object.assign({}, S.items), t: performance.now(), big: false, run: true, it: g.away(sec, gone >= 60 ? 5000 : 400) };
  const go = () => { simStep(); if (sim) setTimeout(go, 0); }; setTimeout(go, 0);
}
function simStep() {
  const t = performance.now(); let r; do r = sim.it.next(); while (!r.done && performance.now() - t < (sim.big ? 45 : 24));
  if (!r.done) {
    sim.left = r.value; S.seen = Date.now() - sim.left * 1000; // 補算到一半又被關掉時,只剩下還沒算的部分
    if (!sim.big && performance.now() - sim.t > 250) { sim.big = true; sheet(null, `<div class="hd"><h3>正在計算離開時的收成</h3></div><p>你離開了 ${span(sim.gone)}。</p><div class="load"><i></i></div>`); }
    const b = sim.big && $('#sheet .load i'); if (b) b.style.width = (1 - sim.left / sim.sec) * 100 + '%'; return;
  }
  const a = sim, est = r.value; sim = null; S.seen = Date.now(); if (a.big) close();
  a.ends.sort((x, y) => (y.e ? 1 : 0) - (x.e ? 1 : 0)); const bad = a.ends.find(x => x.e);
  tabs(); runBtn(); items(); goal(); if (view === 'up') upgrades(true); save();
  if (a.gone < 60) { if (bad) showErr(bad.pi, bad.e); if (a.missions.length) toast('完成任務:' + a.missions.join('、')); return; }
  const diff = ITEMS.map(i => [i, S.items[i] - a.from[i]]).filter(x => x[1]), up = diff.filter(x => x[1] > 0), dn = diff.filter(x => x[1] < 0), chips = l => `<p class="gain">${l.map(([i, n]) => `<span><img src="${icons[i]}" alt="${CROPS[i].zh}">${n > 0 ? '+' : '-'}${fmt(Math.abs(n))}</span>`).join('')}</p>`;
  awayErr = bad || null;
  sheet('無人機的工作報告', `<p>你離開了 ${span(a.gone)}${a.gone > a.sec + 1 ? `,無人機工作 ${span(a.sec)}後沒電了` : ''}。</p>${up.length ? '<h4>收成</h4>' + chips(up) : '<p><b>這段時間沒有增加任何收成。</b></p>'}${dn.length ? '<h4>種子用掉的材料</h4>' + chips(dn) : ''}${a.missions.length ? `<h4>完成任務</h4><p>${a.missions.map(esc).join('、')}</p>` : ''}${a.ends.length ? '<h4>停下來的程式</h4>' + a.ends.map(x => `<p>「${esc(S.progs[x.pi].name)}」${x.e ? `在${esc(where(x.e.line, x.pi))}出錯:${esc(x.e.title)}` : '執行完就結束了。想一直工作,把它們放進一直重複的迴圈裡。'}</p>`).join('') : ''}${est ? '<p class="fine">時間比較長,收成數量是壓縮時間模擬出來的,會有少許誤差。</p>' : ''}${a.gone > a.sec + 1 && S.up.solar < UP.solar.max ? '<p class="fine">升級「太陽能充電站」,離開後能工作更久。</p>' : ''}<div class="acts">${bad ? '<button class="btn hot" data-a="awayerr">看哪裡出錯</button>' : ''}<button class="btn ${bad ? 'alt' : 'hot'}" data-a="close">回到農場</button></div>`);
}
let awayErr = null;
/* ---------- 農場顧問 ---------- */
let job = null, rep = null, hist60 = [], told = '';
const mins = s => s === Infinity ? '湊不齊' : s < 50 ? Math.max(1, Math.round(s)) + ' 秒' : s < 5400 ? `約 ${Math.max(1, Math.round(s / 60))} 分鐘` : `約 ${(s / 3600).toFixed(1)} 小時`;
// 平常每 5 秒看一眼農場。情況變了就在按鈕上亮點,並說一次原因
function watchFarm() {
  const t = S.stat.time, l = hist60[hist60.length - 1]; if (l && t - l.t < 5 && t >= l.t) return; if (l && (t < l.t || t - l.t > 60)) hist60 = []; hist60.push({ t, v: Object.assign({}, S.total) }); while (hist60.length > 15) hist60.shift();
  const a = hist60[0], rate = {}; ITEMS.forEach(i => rate[i] = S.total[i] - a.v[i]); const x = S.lang ? Advisor.glance(g, rate, t - a.t) : null; if (!x) { $('#advdot').hidden = true; return; } if (x.k === told) return;
  if ($('#advdot').hidden || x.k !== watchFarm.k) { watchFarm.k = x.k; $('#advdot').hidden = false; if (S.mission > 4 && $('#sheet').hidden) tick('顧問:' + x.t); }
}
function advise(goal) {
  clearTimeout(job); rep = null; const x = watchFarm.k; if (x) told = x; $('#advdot').hidden = true; if (isB()) syncB(); prog().src = ta.value;
  sheet('農場顧問', askForm() + '<div id="advbody"><p>正在把幾種種法放進你的農場試跑,找出最快的一種。</p><div class="load"><i></i></div></div>');
  const it = Advisor.plan(g, S.cur, goal), bar = $('#sheet .load i'), pi = S.cur; onClose = () => { clearTimeout(job); job = null; }; bindAsk();
  const go = () => { const t = performance.now(); let r; do r = it.next(); while (!r.done && performance.now() - t < 20); if (!bar.isConnected) return; if (!r.done) { bar.style.width = r.value * 100 + '%'; job = setTimeout(go, 0); return; } onClose = null; rep = r.value; rep.pi = pi; advSheet(); }; job = setTimeout(go, 30);
}
const L_ = s => Langs.loc(s, lang()), link = r => refId(r) ? `<button data-a="entry" data-id="${refId(r)}">看圖鑑</button>` : '';
function advSheet() {
  const r = rep, u = r.goal && UP[r.goal]; let h = '';
  if (r.buy.length) h += `<h4>現在就能買</h4><p>${r.buy.map(i => esc(UP[i].name)).filter((x, i, a) => a.indexOf(x) === i).map(n => { const k = r.buy.filter(i => UP[i].name === n).length; return n + (k > 1 ? ` ${k} 級` : ''); }).join('、')}</p><div class="acts"><button class="btn" data-a="advbuy">全部買下來</button></div>`;
  h += u ? `<h4>${r.buy.length ? '買完之後的目標' : '下一個目標'}:${esc(u.name)}</h4><p>${esc(u.desc)}。${u.show ? esc(`${u.show(S.up[u.id] + r.buy.filter(i => i === u.id).length)} ➜ ${u.show(S.up[u.id] + r.buy.filter(i => i === u.id).length + 1)}`) : ''}</p>` : '<h4>升級都買完了</h4><p>接下來的建議,是讓五種作物一起增加得最快。</p>';
  if (u) h += `<div class="have">${Object.keys(r.cost).map(k => { const a = Math.max(0, r.cost[k] - (r.need[k] || 0)); return `<div><img src="${icons[k]}" alt="${CROPS[k].zh}"><s><i style="width:${Math.min(100, a / r.cost[k] * 100)}%"></i></s><span>${fmt(a)} / ${fmt(r.cost[k])}</span></div>`; }).join('')}</div>`;
  if (r.ready) h += '<p><b>材料已經夠了,可以去買。</b></p>';
  if (r.best) {
    const fast = r.team ? r.team.t : r.best.t, good = r.cur && r.cur.t <= fast * 1.15, top = Math.max(r.best.t, r.cur ? r.cur.t < Infinity ? r.cur.t : r.best.t * 4 : 0, 1), bar = (n, t, c) => `<div class="${c}${t === Infinity ? ' no' : ''}"><span>${n}</span><i style="width:${t === Infinity ? 100 : Math.max(3, Math.min(1, t / Math.min(top, r.best.t * 12)) * 100)}%"></i><u>${t === Infinity ? '照這樣湊不齊' : mins(t)}</u></div>`;
    h += `<h4>多久能湊齊</h4><div class="race">${r.cur ? bar('你的程式', r.cur.err ? Infinity : r.cur.t, 'me') : ''}${bar(r.team ? '一台' : '顧問的種法', r.best.t, r.team ? 'solo' : '')}${r.team ? bar(`${r.team.n} 台一起`, r.team.t, '') : ''}</div>`;
    if (r.cur && r.cur.err) h += `<p><b>你的程式現在不能執行:</b>${esc(r.cur.err.title)}</p>`;
    if (good) h += '<p><b>你的程式已經和顧問差不多快,繼續用它就好。</b></p>';
    if (r.tips.length && !good) h += `<h4>你的程式可以這樣改</h4><ul class="tips">${r.tips.map(x => `<li><b>${esc(x.t)}</b>${esc(L_(x.h))} ${link(x.ref)}</li>`).join('')}</ul>`;
    if (!good || !r.cur) h += `<h4>顧問的種法</h4>${Advisor.explain((r.team || r.best).o).map(x => `<p>${esc(L_(x))}</p>`).join('')}${r.team ? `<p><b>一支程式指揮 ${r.team.n} 台無人機同時工作。</b></p>` : ''}`;
    h += `<div class="acts"><button class="btn ${good ? 'alt' : 'hot'}" data-a="advcode">看顧問的程式</button>${u ? '<button class="btn alt" data-a="advgoal">換一個目標</button>' : ''}</div>`;
  } else if (u) h += `<div class="acts"><button class="btn hot" data-a="goup">去升級</button><button class="btn alt" data-a="advgoal">換一個目標</button></div>`;
  const b = $('#advbody'); if (b) { b.innerHTML = h; punct(b); } else { sheet('農場顧問', askForm() + `<div id="advbody">${h}</div>`); bindAsk(); }
}
// 顧問用自己的分頁。沒被改過的舊建議會直接換掉,才不會越積越多
function advTab(name, src) { const l = lang(); return putTab(name, Langs.advice(src, l), l); }
function putTab(name, code, l) { // 顧問的程式放在自己的分頁;玩家改過的不會蓋掉
  const i = S.progs.findIndex(p => p.adv && p.adv === p.src && p.name === name); let k = i;
  if (i >= 0) { g.stop(i); Object.assign(S.progs[i], { src: code, lang: l, adv: code }); } else { if (S.progs.length >= 12) { toast('最多 12 支程式,先刪掉不用的', true); return -1; } S.progs.push({ name, src: code, lang: l, adv: code }); k = S.progs.length - 1; }
  return k;
}
/* ---------- 跟顧問說想做什麼 ----------
   有設定 AI 而且登入了就問 AI;沒有網路、沒登入或 AI 出錯時,用裝置上的 Ask.understand,聽得懂常見的要求 */
const SAY = ['左邊種稻米,右邊種牧草', '收 100 份稻米就停', '只採收成熟的作物', '數一數有幾株成熟', '番薯等最大再收', '所有無人機一起種茶葉', '種鳳梨拿滿額加成'];
let chat = null; // { said: [玩家說過的話], msgs: 和 AI 的對話, out: 這次的結果 }
const canAI = () => !!(CL && CLOUD.ai && CL.me), freeNow = () => g.count - 1 - g.drones.filter(d => d.run && d.run.pi !== S.cur).length;
const askForm = more => `<form id="askf"><label>${more ? '想再改什麼?' : '想讓無人機做什麼?直接跟我說'}<textarea id="askt" rows="2" maxlength="300" placeholder="${zh(more ? '例如:也要澆水' : '例如:左邊種稻米,右邊種牧草')}"></textarea></label><button class="btn hot" type="submit">${more ? '重新寫' : '幫我寫程式'}</button></form>${canAI() ? '<p class="fine">你說的話和農場狀況會送到雲端的 AI,請不要輸入個人資料。</p>' : ''}${more ? '' : `<div class="says">${SAY.filter(x => (Ask.understand(x, S) || {}).src && (!/所有/.test(x) || S.up.fleet)).slice(0, 4).map(x => `<button data-a="sayit" data-t="${esc(x)}">${esc(x)}</button>`).join('')}</div>`}`;
function bindAsk() { const f = $('#askf'); if (!f) return; const go = () => { const v = $('#askt').value.trim(); if (v) askRun(v); else toast('先說說你想做什麼', true); }; f.addEventListener('submit', e => { e.preventDefault(); go(); }); $('#askt').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && MOUSE.matches) { e.preventDefault(); go(); } }); }
async function askRun(text, fresh) {
  clearTimeout(job); job = null; if (isB()) syncB(); prog().src = ta.value; if (fresh || !$('#askt') || !$('#askf').dataset.more) chat = { said: [], msgs: [] }; const me = chat, l = lang(), free = freeNow(); me.said.push(text); let out = null, sorry = ''; onClose = () => { if (chat === me) chat = null; };
  if (canAI()) {
    const keepClose = onClose; sheet('農場顧問', `<p class="you">${esc(text)}</p><p id="askn">AI 正在寫程式。</p><div class="load"><i class="wait"></i></div>`); onClose = keepClose;
    try { out = await Ask.talk(text, me.msgs, S, l, free, (m, f) => CL.ai(m, f), i => { const n = $('#askn'); if (n && i) n.textContent = zh(i === 1 ? '試跑時發現錯誤,正在請 AI 修改。' : '還有錯誤,再改一次。'); }); out.ai = true; me.msgs.push({ role: 'user', content: text }, { role: 'assistant', content: out.raw.slice(0, 4000) }); me.msgs = me.msgs.slice(-6); }
    catch (e) { if (!e.code) console.error(e); sorry = (e.code ? e.message : 'AI 沒有回應') + '。改用裝置上的顧問。'; }
    if (chat !== me) return; // 等的時候關掉了
  }
  if (!out) {
    const u = Ask.understand(me.said.join(' '), S, free) || (me.said.length > 1 ? Ask.understand(text, S, free) : null); if (u && 'goal' in u) { chat = null; onClose = null; toast(u.say.join('')); return advise(u.goal || undefined); }
    if (!u) out = { none: true }; else if (!u.src) out = { say: u.say.join('\n'), need: u.need }; else { const c = Ask.convert(u.src, l), as = c.src ? l : 'py'; out = { say: u.say.map(L_).join('\n'), src: c.src || u.src, lang: as, trial: Ask.trial(S, c.src || u.src, as) }; }
  }
  out.sorry = sorry; me.out = out; askSheet2(text, out);
}
function askSheet2(text, o) {
  const keepClose = onClose, t = o.trial, gain = t ? ITEMS.filter(k => t.gain[k]).map(k => `<span><img src="${icons[k]}" alt="${CROPS[k].zh}">${t.gain[k] > 0 ? '+' : '-'}${fmt(Math.abs(t.gain[k]))}</span>`).join('') : '';
  let h = `<p class="you">${esc(text)}</p>${o.sorry ? `<p class="fine">${esc(o.sorry)}</p>` : ''}`;
  if (o.none) h += `<p><b>這句話我聽不懂。</b></p><p>可以說要種什麼、種在哪裡、收多少就停,或要不要一起做。</p>${CL && CLOUD.ai && !CL.me ? '<p>登入帳號之後可以問 AI,它聽得懂更多說法。</p><div class="acts"><button class="btn alt" data-a="account">登入</button></div>' : ''}`;
  else { h += o.say.replace(/\*\*/g, '').split(/\n+/).filter(Boolean).map(x => `<p>${md(x)}</p>`).join(''); if (o.need) h += '<div class="acts"><button class="btn hot" data-a="goup">去升級</button></div>'; }
  if (o.src) h += `${o.note ? `<p class="fine">${esc(o.note)}</p>` : ''}${o.bad ? `<p><b style="color:var(--red)">這支程式試跑時還有錯:第 ${o.bad.line} 行,${esc(o.bad.title)}。</b>可以打開來自己改,或換個說法再試一次。</p>` : `<h4>先在農場的複本裡試跑了 5 分鐘</h4>${gain ? `<p class="gain">${gain}</p>` : '<p>庫存沒有變化。</p>'}${t.ended !== null ? `<p>這支程式大約 ${mins(t.ended)}就會做完。</p>` : ''}`}<h4>程式</h4>${codeBox(o.src, o.lang)}<div class="acts">${o.bad ? '' : '<button class="btn hot" data-a="askrun">執行</button>'}<button class="btn alt" data-a="askopen">只開分頁</button></div>`;
  h += askForm(!!o.src) + (o.ai ? `<p class="fine">這是 AI 寫的,可能會有錯。${CL.left >= 0 ? `今天還能問 ${CL.left} 次。` : ''}</p>` : '');
  sheet('農場顧問', h); onClose = keepClose; if (o.src) $('#askf').dataset.more = 1; bindAsk();
}
function langSheet(hello) {
  sheet(hello ? '你想怎麼寫程式?' : '程式語言', `<p>${hello ? '之後隨時可以換。第一次玩的話,推薦用積木。' : '積木和 Python 寫的程式,會試著翻成新選的語言,放在新分頁。原本的程式不會消失。'}</p><div class="langs">${LANGS.map(l => `<button data-a="setlang" data-l="${l.id}" class="${!hello && l.id === lang() ? 'on' : ''}"><span><b>${l.name}</b><small>${l.desc}</small></span>${codeBox(l.sample, l.id)}</button>`).join('')}</div>`);
  const f = onClose; onClose = () => { if (!S.lang) S.lang = 'py'; if (f) f(); };
}
function showErr(pi, e) { S.cur = pi; loadProg(); clearTimeout(lintT); err = e; errPi = pi; show('farm'); paintErr(); gotoLine(e.line); errSheet(); }
/* ---------- 自動更新(只有 App 有) ----------
   Updater 由 App 提供,負責連線。打開遊戲、或離開超過一分鐘再回來時檢查一次。沒有網路就當作沒有新版 */
const notes = c => `<ul class="notes">${c.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
let fresh = null, checkAt = 0, asked = false, getting = false;
function checkUpdate(byHand) { if (!window.Updater || getting) return; asked = byHand; checkAt = Date.now(); if (byHand) toast('正在檢查更新'); Updater.check(); }
function readInfo(text) { // 檢查內容,格式不對就不理會
  const v = JSON.parse(text), log = v.log.filter(c => c.code > CHANGES[0].code && Array.isArray(c.notes)).map(c => ({ code: c.code, name: String(c.name), notes: c.notes.map(String) }));
  if (!(v.code > CHANGES[0].code)) return null; if (PC) Object.assign(v, { sha256: null, size: 0 }, v.win); if (!/^\d+(\.\d+)+$/.test(v.name) || !/^[0-9a-f]{64}$/.test(v.sha256) || !(v.size > 0) || !log.length) throw new Error('format'); return { name: v.name, sha256: v.sha256, size: v.size, log };
}
/* 更新後第一次打開:列出上次玩的版本之後更新了什麼。1.5 版以前的存檔沒有記版本,就只列這一版 */
let news = first || S.ver >= CHANGES[0].code ? null : S.ver ? CHANGES.filter(c => c.code > S.ver) : [CHANGES[0]]; S.ver = CHANGES[0].code;
function newsSheet() {
  const n = news; news = null;
  sheet(`已更新到 ${CHANGES[0].name} 版`, `<p>農場進度和程式都還在。</p>${n.map(c => (n.length > 1 ? `<h4>${esc(c.name)} 版</h4>` : '<h4>更新了什麼</h4>') + notes(c)).join('')}<div class="acts"><button class="btn hot" data-a="close">繼續耕種</button></div>`);
}
function updSheet() {
  const u = fresh; fresh = null; updSheet.u = u;
  sheet(`有新版可以更新:${u.name} 版`, `<p>你現在用的是 ${CHANGES[0].name} 版。更新後,農場進度和程式都會保留。下載大小約 ${u.size < 1e6 ? Math.ceil(u.size / 1e3) + ' KB' : (u.size / 1e6).toFixed(1) + ' MB'}。</p>${u.log.map(c => (u.log.length > 1 ? `<h4>${esc(c.name)} 版</h4>` : '<h4>更新了什麼</h4>') + notes(c)).join('')}<div class="acts"><button class="btn hot" data-a="update">立即更新</button><button class="btn alt" data-a="close">下次再說</button></div>`);
}
function runUpdate() { const u = updSheet.u; if (!u || getting) return; getting = true; save(); sheet('正在下載新版', `<div class="load"><i></i></div><p>${PC ? '下載完成後,重新打開遊戲就是新版。' : '下載完成後,手機會問你要不要安裝,請按「更新」或「安裝」。'}</p>`); Updater.install(u.name, u.sha256, u.size); }
/* 下載失敗的原因。認得的用白話說,不認得的照原文顯示,方便回報 */
const why = t => /UnknownHost|Connect|Timeout|SSL|Socket/i.test(t) ? '連不上下載的網站' : /HTTP/.test(t) ? '下載的網站沒有回應檔案' : /checksum|too large/.test(t) ? '下載的檔案不完整' : /ENOSPC|No space/i.test(t) ? `${PC ? '電腦' : '手機'}空間不足` : /installer/.test(t) ? '打不開手機的安裝畫面' : '';
const viaWeb = `<p class="fine">${PC ? '一直更新不了的話,可以用瀏覽器下載新的程式,打開它就能繼續玩,進度會保留。' : '一直裝不起來的話,可以用瀏覽器下載。檔案會放在手機的「下載」資料夾,點開就能安裝,進度會保留。'}</p><div class="acts"><button class="btn alt" data-a="webdl">用瀏覽器下載</button></div>`;
window.onUpdater = (kind, text) => {
  if (kind === 'progress') { const b = $('#sheet .load i'); if (b && getting) b.style.width = text + '%'; return; }
  if (kind === 'info') { let u = null, bad = false; try { u = readInfo(text); } catch (e) { bad = true; } if (u) { fresh = u; if (asked) updSheet(); } else if (asked) toast(bad ? '讀不到更新資訊,稍後再試' : `已經是最新的 ${CHANGES[0].name} 版`, bad); asked = false; return; }
  if (kind === 'ready' && PC) { getting = false; save(); sheet('新版準備好了', '<p>重新打開遊戲就會換成新版,農場進度和程式都會保留。</p><div class="acts"><button class="btn hot" data-a="reopen">重新打開遊戲</button><button class="btn alt" data-a="close">等一下再說</button></div>'); return; }
  if (kind === 'ready') { getting = false; save(); sheet('新版下載好了', '<p>請在手機跳出的畫面按「更新」或「安裝」,裝好後再打開遊戲。</p><p>沒有看到安裝畫面,或不小心關掉了,可以再打開一次。</p><div class="acts"><button class="btn hot" data-a="update">打開安裝畫面</button><button class="btn alt" data-a="close">關閉</button></div>' + viaWeb); return; }
  if (kind === 'allow') { getting = false; sheet('先允許安裝新版', '<p>手機預設不讓遊戲安裝應用程式,要先打開允許,才能更新。</p><p>按下面的按鈕,在手機的設定裡打開「允許這個來源」,再按返回鍵回到遊戲,就會接著更新。</p><p class="fine">有些手機改完設定會關掉遊戲。重新打開,再按一次「立即更新」就可以了。</p><div class="acts"><button class="btn hot" data-a="allow">打開設定</button><button class="btn alt" data-a="close">下次再說</button></div>' + viaWeb); return; }
  if (kind === 'allowed') { runUpdate(); return; }
  if (kind === 'offline') { if (asked) toast('現在連不上網路,稍後再試', true); asked = false; return; }
  getting = false; const r = why(text); sheet('沒有更新成功', `<p>${r ? r + '。請' : '更新時出了問題。請'}再試一次。遊戲可以照常玩,不會影響進度。</p><p class="fine">錯誤訊息:<span class="mono">${esc(String(text).slice(0, 200))}</span></p><div class="acts"><button class="btn hot" data-a="update">再試一次</button><button class="btn alt" data-a="close">下次再說</button></div>` + viaWeb);
};
document.addEventListener('visibilitychange', () => { if (document.hidden) checkUpdate.left = Date.now(); else if (checkUpdate.left && Date.now() - checkUpdate.left > 60e3) checkUpdate(); });
function progSheet() { sheet('這支程式', `<label>名稱<input type="text" id="pname" maxlength="16" value="${esc(prog().name)}"></label><button class="set" data-a="lang"><span>程式語言</span><span>${LG[lang()].name}</span></button><div class="acts"><button class="btn" data-a="rename">儲存名稱</button><button class="btn alt" data-a="delprog" style="color:var(--red);box-shadow:inset 0 0 0 2px">刪除程式</button></div>`); }
function goalSheet() {
  const m = MISSIONS[S.mission]; if (!m) return;
  sheet(m.title, `<p>${esc(Langs.loc(m.desc, lang()))}</p>${reward(m.reward)}${m.code ? `<h4>可以這樣${isB() ? '拼' : '寫'}</h4>${codeBox(Langs.codeOf(m.code, lang()))}` : ''}<div class="acts">${m.code ? '<button class="btn hot" data-a="usecode">用新分頁打開</button>' : ''}${refId(m.ref) ? `<button class="btn alt" data-a="entry" data-id="${refId(m.ref)}">看圖鑑</button>` : ''}${!m.ref || UP[m.id] ? '<button class="btn alt" data-a="goup">去升級</button>' : ''}</div><h4>所有任務</h4><ul class="done">${MISSIONS.map((x, i) => i < S.mission ? `<li class="ok">${esc(x.title)}</li>` : `<li>${esc(x.title)}</li>`).join('')}</ul>`);
}
function logSheet() { sheet('執行紀錄', logs.length ? `<div class="logs">${logs.slice(-80).reverse().map(l => `<div class="${l.kind === 'print' ? '' : 'w'}">${l.kind === 'print' ? `<span class="mono">${esc(l.text)}</span>` : `${esc(l.at || `第 ${l.line} 行`)}:${esc(l.text)}`}${l.n > 1 ? `(${l.n} 次)` : ''}${l.hint ? `<small>${esc(l.hint)}</small>` : ''}</div>`).join('')}</div><div class="acts"><button class="btn alt" data-a="clearlog">清空紀錄</button></div>` : `<p>還沒有紀錄。在程式裡寫 <code>${esc({ bk: '說「你好」', py: 'print("你好")', c: 'printf("你好\\n");', cpp: 'cout << "你好" << endl;', rs: 'println!("你好");', js: 'console.log("你好");' }[lang()])}</code>,內容就會出現在這裡。</p>`); }
function party() { const h = Math.floor(S.stat.time / 3600), m = Math.floor(S.stat.time % 3600 / 60); tune(523, 659, 784, 1047, 784, 1047); sheet('豐年祭開始了!', `<p>全村都來了。你寫的程式養活了整座村子。</p><p>耕種時間 ${h ? h + ' 小時 ' : ''}${m} 分,採收 ${fmt(S.stat.harvests)} 次,飛行 ${fmt(S.stat.moves)} 格。</p><p>農場會繼續營運,可以把剩下的升級買完,或試著寫出更快的程式。</p><div class="acts"><button class="btn hot" data-a="close">回到農場</button></div>`); onClose = () => { show('farm'); for (let i = 0; i < 12; i++) setTimeout(() => scene.burst({ x: Math.floor(Math.random() * g.size), y: Math.floor(Math.random() * g.size) }, Object.values(TIP)[i % 5], 14, 1.8), i * 130); }; }
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled && ACT[b.dataset.a]) ACT[b.dataset.a](b.dataset); });
addEventListener('keydown', e => {
  if (e.isComposing) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), go = f => { e.preventDefault(); f(); }, open = !$('#sheet').hidden, typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
  if (k === 'escape') return open ? close() : view !== 'farm' ? show('farm') : undefined;
  if (k === 'f11' && PC) return go(() => Updater.full()); if (c && k === 's') return go(() => { save(); toast('進度和程式都會自動存檔'); });
  if (open || sim) return;
  if (c && k === 'enter') return go(ACT.run); if (k === 'f10') return go(() => { const d = g.runOf(S.cur); ACT[!d ? 'stepstart' : d.run.stepping ? 'next' : 'pause'](); });
  if (e.altKey && !c && '123'.includes(k)) return go(() => show(['farm', 'codex', 'up'][k - 1]));
  if (isB() && !typing) { if (k === 'delete' || k === 'backspace') go(() => B.act('del')); else if (c && k === 'z') go(() => B.undo()); else if (c && k === 'd') go(() => B.act('dup')); }
});
WIDE.addEventListener('change', () => show(view));
window.onBack = () => { if (!$('#sheet').hidden) { close(); return true; } if (view !== 'farm') { show('farm'); return true; } return false; }; // Android 返回鍵

/* ---------- 帳號與同步 ----------
   登入後:打開遊戲或回到遊戲時先看雲端有沒有新的進度,再開始跑;離開時存上去,平常每分鐘存一次。
   hold:還在等雲端的回答,農場先停著。換成別台的進度時整頁重新載入,和還原備份一樣 */
const OLD = 'drone-farm-old', DEVICE = PC ? '電腦' : window.Updater ? '手機' : /Mobi|Android/i.test(navigator.userAgent) ? '手機瀏覽器' : '電腦瀏覽器';
const CL = CLOUD && new CloudLib.Cloud(CLOUD, { get() { try { return JSON.parse(localStorage.getItem('drone-farm-cloud')); } catch (e) { return null; } }, set(o) { try { o ? localStorage.setItem('drone-farm-cloud', JSON.stringify(o)) : localStorage.removeItem('drone-farm-cloud'); } catch (e) { /* 這個瀏覽器不能存 */ } } },
  (u, o) => { const c = new AbortController(), k = setTimeout(() => c.abort(), o.wait || 12e3); return fetch(u, Object.assign({ signal: c.signal }, o)).finally(() => clearTimeout(k)); });
let hold = !!(CL && CL.me), syncing = null, syncMsg = '', ask = null, away = 0;
const ago = t => { const m = Math.max(0, Date.now() - t) / 60e3; return m < 1.5 ? '剛剛' : m < 90 ? Math.round(m) + ' 分鐘前' : m < 2160 ? Math.round(m / 60) + ' 小時前' : Math.round(m / 1440) + ' 天前'; };
function sync(byHand) {
  if (!CL || !CL.me || leaving || sim || ask && !byHand) return Promise.resolve(); if (syncing) return syncing;
  return syncing = (async () => {
    try {
      const p = await CL.plan(S); if (leaving) return; syncMsg = '';
      if (p.do === 'put') await CL.put(S, CHANGES[0].code, DEVICE); else if (p.do === 'take') await take(p.cloud); else if (p.do === 'ask') { const c = await CL.look(true); if (c) { ask = c; syncMsg = '兩台裝置的進度不一樣,還沒決定要用哪一份'; } }
      if (byHand === true && !leaving && !ask && !syncMsg) toast('已經同步');
    } catch (e) { if (e.code === 'CONFLICT') return; if (!e.code) console.error(e); syncMsg = e.code ? e.message : '同步時出了問題'; if (byHand === true || e.code === 'SIGNED_OUT') toast(syncMsg, true); }
    finally { syncing = null; if ($('#acct')) acctSheet(); }
  })();
}
// 換成雲端的進度。sure:玩家自己選的
async function take(c, sure) {
  const f = c.save ? c : await CL.look(true); if (!f || leaving) return; if (f.ver > CHANGES[0].code) { syncMsg = '雲端的進度是比較新的版本存的,請先更新遊戲'; toast(syncMsg, true); return; }
  if (!sure && CL.me.touched && CloudLib.digest(S) !== CL.me.sum) return; // 等待的時候玩家開始玩了,下一次再決定
  const o = JSON.parse(f.save); if (!o.items || !Array.isArray(o.grid) || !Array.isArray(o.progs)) throw new CloudLib.CloudError('BAD_SAVE'); const n = migrate(o); n.sound = S.sound; n.ver = CHANGES[0].code;
  if (!CloudLib.blank(S) && CloudLib.digest(S) !== CloudLib.digest(n)) localStorage.setItem(OLD, JSON.stringify(S)); localStorage.setItem(KEY, JSON.stringify(n)); if (localStorage.getItem(KEY) === null) throw new CloudLib.CloudError('BAD_STORAGE');
  CL.took(f, n); try { sessionStorage.took = f.device; } catch (e) { /* 只是少一句提示 */ } leaving = true; location.reload();
}
async function syncOpen() { hold = true; const k = setTimeout(() => toast('正在同步進度'), 500); await Promise.race([(async () => { if (syncing) await syncing; await sync(); })(), new Promise(r => setTimeout(r, 6000))]); clearTimeout(k); if (!leaving) hold = false; }
function push() { if (!CL || !CL.me || leaving || sim || hold || ask || syncing || !(CL.me.touched || CL.me.own) || CloudLib.digest(S) === CL.me.sum) return syncing || Promise.resolve(); return syncing = CL.put(S, CHANGES[0].code, DEVICE, true).catch(() => { /* 下次打開再處理 */ }).finally(() => { syncing = null; }); }
function onHide() { if (leaving) return; away = away || Date.now(); save(); push(); }
function onShow() { const t = away; away = 0; if (CL && CL.me && t && Date.now() - t > 5000 && !leaving && !hold) syncOpen(); }
window.onHide = onHide; window.onShow = onShow; window.onQuit = () => { onHide(); return syncing || Promise.resolve(); }; // App 關閉之前會等這個做完
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { if (CL) CL.touch(); }, true);
try { const d = sessionStorage.took; if (d) { delete sessionStorage.took; setTimeout(() => toast(`已經換成${d}上的最新進度`), 600); } } catch (e) { /* 不能用就算了 */ }
const about = s => { const h = s.stat.time / 3600; return `完成 ${s.mission} 個任務、${Object.values(s.up).reduce((a, b) => a + b, 0)} 級升級,農場時間 ${h < 1 ? Math.round(h * 60) + ' 分鐘' : h.toFixed(1) + ' 小時'}`; };
function askSheet() {
  const c = ask, s = migrate(JSON.parse(c.save)); sheet('要用哪一份進度?', `<p>雲端和這台裝置都有新的進度,只能留一份。</p><h4>雲端(${esc(c.device)},${ago(c.at)})</h4><p>${about(s)}</p><h4>這台${DEVICE}</h4><p>${about(S)}</p><div class="acts"><button class="btn hot" data-a="usecloud">用雲端的</button><button class="btn alt" data-a="uselocal">用這台的</button></div><p class="fine">選雲端的話,這台的進度會先保留一份,可以在「帳號與同步」換回來。</p>`);
  onClose = () => { if (ask === c) { ask = null; setTimeout(() => { if (!syncing) syncMsg = '兩台裝置的進度不一樣,還沒決定要用哪一份'; }); } };
}
function acctSheet() {
  let old = null; try { old = localStorage.getItem(OLD); } catch (e) { /* 沒有 */ } const m = CL.me;
  if (m) return sheet('帳號與同步', `<div id="acct"></div><p><b>${esc(m.email)}</b></p><p>${syncMsg ? `<b style="color:var(--red)">${esc(syncMsg)}</b>` : m.at ? `上次同步:${ago(m.at)}` : '還沒有同步過'}</p><p>在其他裝置用同一個帳號登入,打開遊戲就會接著玩。</p><div class="acts"><button class="btn hot" data-a="syncnow">立即同步</button><button class="btn alt" data-a="logout">登出</button></div><div class="acts">${old ? '<button class="linkb" data-a="oldsave">換回上一份進度</button>' : ''}<button class="linkb" data-a="delacct" style="color:var(--red)">刪除帳號</button></div>`);
  sheet('帳號與同步', `<p>登入後,手機和電腦的進度會自動同步。不登入也能照常玩。</p><form id="aform"><label>email<input type="email" id="amail" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" required></label><label style="display:block;margin-top:12px">密碼,至少 6 個字<input type="password" id="apass" autocomplete="current-password" minlength="6" required></label><div class="acts"><button class="btn hot" type="submit" data-k="in">登入</button><button class="btn alt" type="submit" data-k="up">註冊新帳號</button></div></form><div class="acts"><button class="linkb" data-a="forgot">忘記密碼</button></div><p class="fine">雲端只會保存你的 email、農場進度和程式。密碼由 Google 的 Firebase 保管。請不要使用其他網站的密碼。</p>`);
  $('#aform').addEventListener('submit', async e => {
    e.preventDefault(); const up = e.submitter && e.submitter.dataset.k === 'up', bs = [...$('#aform').querySelectorAll('button')]; bs.forEach(b => b.disabled = true);
    try { await CL[up ? 'signUp' : 'signIn']($('#amail').value.trim(), $('#apass').value); syncMsg = ''; toast(up ? '註冊好了' : '登入了'); acctSheet(); await sync(true); if (ask) close(); } catch (x) { bs.forEach(b => b.disabled = false); toast(x.code ? x.message : '登入時出了問題', true); if (!x.code) console.error(x); }
  });
}

/* ---------- 版面:跟著手機鍵盤縮放 ---------- */
const vv = window.visualViewport;
let fullH = innerHeight, lastW = innerWidth;
function fit() {
  const h = vv ? vv.height : innerHeight; if (innerWidth !== lastW) { lastW = innerWidth; fullH = h; } fullH = Math.max(fullH, h);
  $('#app').style.height = h + 'px'; const ty = document.activeElement === ta && innerWidth < 800 && h < fullH - 120;
  document.body.classList.toggle('typing', ty); if (scene && !ty) { const r = $('#cv').getBoundingClientRect(); if (Math.abs(r.width - scene.w) > 1 || Math.abs(r.height - scene.h) > 1) scene.resize(); } if (ty) { scrollTo(0, 0); caret(true); }
}
if (vv) vv.addEventListener('resize', fit); addEventListener('resize', fit); ta.addEventListener('focus', () => setTimeout(fit, 60)); ta.addEventListener('blur', () => setTimeout(fit, 60));

/* ---------- 主迴圈 ---------- */
let lt = 0, acc = 0, runLine = -1, crewLine = '', teamKey = '';
function frame(t) {
  requestAnimationFrame(frame); const dt = Math.min(.1, Math.max(0, (t - lt) / 1000)); lt = t; if (leaving || hold) return;
  if (!sim) { const now = Date.now(), gone = S.seen > 0 ? (now - S.seen) / 1000 : 0; S.seen = now; if (gone > 1) startAway(gone); }
  if (sim) return; // 補算時不重畫農田,把時間留給計算
  g.tick(dt);
  if (view === 'farm' && !document.body.classList.contains('typing')) scene.draw(dt);
  stepUI();
  const d = g.runOf(S.cur), l = d ? d.run.it.line : -1; if (isB()) B.mark('run', l > 0 ? l : -1); if (l !== runLine) { runLine = l; const b = $('#runbar'); b.style.display = l > 0 ? 'block' : 'none'; b.style.top = PT + (l - 1) * LH + 'px'; }
  const mates = g.crew(S.cur).map(d => [d.run.it.line, Art.DRONES[d.i]]); if (isB()) B.crew(mates); const ck = isB() ? '' : mates.join(); if (ck !== crewLine) { crewLine = ck; $('#crew').innerHTML = isB() ? '' : mates.map(([n, c]) => `<i style="top:${PT + (n - 1) * LH}px;--c:${c}"></i>`).join(''); }
  acc += dt; if (acc > .12) { acc = 0; const tk = g.drones.map(d => d.run ? d.run.pi : '-').join(); if (tk !== teamKey) { teamKey = tk; tabs(); } if (!S.lang && !first && $('#sheet').hidden) langSheet(true); items(); watchFarm(); if (news && $('#sheet').hidden) newsSheet(); if (fresh && $('#sheet').hidden) updSheet(); if (ask && $('#sheet').hidden) askSheet(); goal(); if (view === 'up' && $('#sheet').hidden) upgrades(); }
}
ITEMS.forEach(i => icons[i] = Art.icon(i));
scene = new Art.Scene($('#cv'), g); punct($('#app')); show('farm'); loadProg(); goal(); items(); fit();
setInterval(() => { if (!leaving) save(); }, 5000); document.addEventListener('visibilitychange', () => document.hidden ? onHide() : onShow()); addEventListener('pagehide', () => { if (!leaving) save(); });
S.runs.forEach(i => g.start(i)); tabs(); runBtn(); // 上次關掉遊戲時還在執行的程式
if (first) {
  sheet(null, '<div class="mark"><h3>無人機<br>農場</h3><canvas id="cover" width="750" height="570"></canvas><p>寫程式,讓無人機幫你種田</p></div><button class="btn hot" data-a="close">開始耕種</button>', 'sack');
  const c = $('#cover').getContext('2d'); c.scale(3, 3); for (let i = 0; i < 5; i++) { c.save(); c.translate(33 + i * 46, 158); c.scale(92, 92); Art.ART.rice(c, 1, true); c.restore(); } Art.drone(c, 125, 66, 118, '#f6be2c', .02, 0, -.06);
  onClose = () => { langSheet(true); onClose = () => { if (!S.lang) S.lang = 'py'; save(); goalSheet(); }; };
}
requestAnimationFrame(t => { lt = t; frame(t); }); checkUpdate(); if (hold) syncOpen(); if (CL) setInterval(() => { if (!document.hidden && !hold) sync(); }, 60e3);
window.__farm = { g, get S() { return S; } };
})();
