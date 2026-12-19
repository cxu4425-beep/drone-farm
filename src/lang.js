/* 類 Python 直譯器:斷詞 → 語法分析 → 靜態檢查 → 逐步執行(generator)。
   每個錯誤都帶有 title(哪裡錯)、msg(為什麼)、hint(怎麼修)、fix(可一鍵套用)、ref(圖鑑條目)。 */
(function (root) {
'use strict';

class LangError extends Error {
  constructor(o) { super(o.title); this.isLang = true; this.col = 0; Object.assign(this, o); }
}

const KEYWORDS = new Set(['and','or','not','if','elif','else','while','for','in','def','return','break','continue','pass','True','False','None','global','is','lambda','del']);
const UNSUPPORTED = {
  import: '這個遊戲不需要匯入任何東西,所有指令都能直接使用。', from: '這個遊戲不需要匯入任何東西,所有指令都能直接使用。',
  class: '無人機不支援 class。可以改用 def 寫函式,用清單或字典存資料。',
  try: '無人機不支援 try。請先用 if 檢查情況,避免錯誤發生。', except: '無人機不支援 except。請先用 if 檢查情況。', finally: '無人機不支援 finally。',
  with: '無人機不支援 with。', yield: '無人機不支援 yield。可以把結果放進清單,再用 return 回傳。',
  async: '無人機不支援 async。', await: '無人機不支援 await。', raise: '無人機不支援 raise。', nonlocal: '無人機不支援 nonlocal,請改用 global。', assert: '無人機不支援 assert,請改用 if。'
};
const KW_ALIAS = { __proto__: null, function:'def', func:'def', fn:'def', foreach:'for', elseif:'elif', elsif:'elif', elif:'elif', repeat:'while', loop:'while', until:'while' };
const NAME_ALIAS = { __proto__: null, true:'True', false:'False', null:'None', nil:'None', none:'None', undefined:'None', north:'Up', south:'Down', east:'Right', west:'Left', forward:'Up', backward:'Down', log:'print', echo:'print', println:'print', puts:'print', sleep:'wait', length:'len', size:'get_size', plow:'till', dig:'till', sow:'plant', seed:'plant', collect:'harvest', irrigate:'water' };

// 全形 ASCII(U+FF01–U+FF5E)可以直接換算,其他常見的中文標點另外列表
const FW = { __proto__: null, '\u3001': ',', '\u3010': '[', '\u3011': ']', '\u3002': '.', '\u201c': '"', '\u201d': '"', '\u300c': '"', '\u300d': '"', '\u300e': '"', '\u300f': '"', '\u2018': "'", '\u2019': "'", '\u3000': ' ', '\u00a0': ' ', '\u00d7': '*', '\u00f7': '/', '\u2265': '>=', '\u2264': '<=', '\u2260': '!=', '\u2013': '-', '\u2014': '-', '\u2212': '-' };
const isFW = c => FW[c] !== undefined || (c >= '\uff01' && c <= '\uff5e');
const toHalf = c => FW[c] !== undefined ? FW[c] : String.fromCharCode(c.charCodeAt(0) - 0xFEE0);

// 把一行裡(字串與註解以外)的全形符號換成半形
function halfwidth(line) {
  let out = '', q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      const h = isFW(c) ? toHalf(c) : c;
      if (c === '\\') { out += c + (line[++i] || ''); continue; }
      if (c === q.ch || (q.fw && (h === '"' || h === "'"))) { out += q.ch; q = null; continue; }
      out += c; continue;
    }
    if (c === '#') return out + line.slice(i);
    const h = isFW(c) ? toHalf(c) : c;
    if (h === '"' || h === "'") q = { ch: h, fw: h !== c };
    if (h === '#') return out + '#' + line.slice(i + 1);
    out += h;
  }
  return out;
}

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) d[i][j] = Math.min(d[i][j], d[i-2][j-2] + 1);
  }
  return d[a.length][b.length];
}
function near(word, list) {
  const norm = s => s.toLowerCase().replace(/_/g, ''), w = norm(word);
  let best = null, bd = 99;
  for (const c of list) {
    const n = norm(c);
    if (n === w) return c;
    const d = lev(w, n), lim = Math.max(w.length, n.length) <= 3 ? 1 : Math.max(w.length, n.length) <= 5 ? 1 : 2;
    if (d <= lim && d < bd && w.length > 2) { bd = d; best = c; }
  }
  return best;
}

const ins = (s, i, t) => s.slice(0, i) + t + s.slice(i);
const rep = (s, i, j, t) => s.slice(0, i) + t + s.slice(j);
const indentOf = s => (s.match(/^[ \t]*/) || [''])[0];

/* ---------- 斷詞 ---------- */
function tokenize(src) {
  const lines = src.split('\n'), toks = [], stack = [0], br = [];
  let line = 1, i = 0, ls = 0, bol = true;
  const L = n => lines[n - 1] === undefined ? '' : lines[n - 1];
  const err = (o) => { throw new LangError(Object.assign({ kind: 'syntax', line, col: i - ls }, o)); };
  const push = (t, v, s, e) => toks.push({ t, v, line, col: s - ls, end: e - ls });
  const last = () => toks[toks.length - 1];
  const unclosed = () => {
    const o = br[br.length - 1], cl = { '(': ')', '[': ']', '{': '}' }[o.v], txt = L(o.line);
    let at = txt.length;
    for (const t of toks) if (t.line === o.line && t.end !== undefined && t.t !== 'nl') at = t.end;
    const lt = toks.filter(t => t.line === o.line).pop();
    if (lt && lt.t === 'op' && lt.v === ':' && o.v !== '{') at = lt.col;
    throw new LangError({ kind: 'syntax', line: o.line, col: o.col, title: `少了右括號「${cl}」`, msg: `這一行的「${o.v}」打開之後沒有關起來。括號一定要成對出現。`, hint: `在結尾補上「${cl}」。`, fix: { type: 'replace', line: o.line, text: ins(txt, at, cl) }, ref: 'call' });
  };
  while (i < src.length) {
    if (bol && !br.length) {
      let n = 0, j = i;
      while (src[j] === ' ' || src[j] === '\t' || src[j] === '\u3000') {
        if (src[j] === '\u3000') { i = j; err({ title: '用了全形空白', msg: '縮排裡混進了全形空白,無人機看不懂。', hint: '縮排請用鍵盤上方的「縮排」鍵,或輸入半形空白。', fix: { type: 'replace', line, text: L(line).replace(/\u3000/g, '  ') }, ref: 'fullwidth' }); }
        n += src[j] === '\t' ? 4 - n % 4 : 1; j++;
      }
      if (src[j] === '\n' || src[j] === '\r' || src[j] === '#' || j >= src.length) {
        while (i < src.length && src[i] !== '\n') i++;
        i++; line++; ls = i; continue;
      }
      i = j; bol = false;
      if (n > stack[stack.length - 1]) { stack.push(n); push('indent', n, i, i); }
      else {
        while (n < stack[stack.length - 1]) { stack.pop(); push('dedent', n, i, i); }
        if (n !== stack[stack.length - 1]) {
          const cand = [stack[stack.length - 1], n, ...stack].filter(x => x !== n);
          const prev = toks.filter(t => t.t === 'indent').map(t => t.v).concat(cand).filter(x => x !== n).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0] || 0;
          err({ title: '縮排沒有對齊', msg: `這一行前面有 ${n} 格空白,和上面任何一層都對不上。同一組的程式碼,縮排必須一樣多。`, hint: `改成 ${prev} 格空白,和同一組的其他行對齊。`, fix: { type: 'replace', line, text: ' '.repeat(prev) + L(line).trim() }, ref: 'indent' });
        }
      }
    }
    const c = src[i], s = i;
    if (c === '\n') {
      if (br.length) {
        // 括號沒關:下一行若看起來是新的一句,就回報在打開括號的那一行
        let k = line; while (k < lines.length && !lines[k].trim()) k++;
        const nx = lines[k], o = br[br.length - 1];
        if (nx === undefined || /^\s*(if|elif|else|while|for|def|return|break|continue|pass|global)\b/.test(nx) ||
          (indentOf(nx).length <= indentOf(L(o.line)).length && !/^\s*[)\]}]/.test(nx)) || (last().t === 'op' && last().v === ':' && o.v !== '{')) unclosed();
        i++; line++; ls = i; continue;
      }
      push('nl', '\n', i, i); i++; line++; ls = i; bol = true; continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (isFW(c)) {
      const h = toHalf(c), show = c === '\u3000' ? '全形空白' : `全形的「${c}」`;
      err({ title: c === '\u3000' ? '用了全形空白' : `「${c}」是全形符號`, msg: `程式碼只認得半形(英文)符號,這裡出現了${show}。`, hint: c === '\u3000' ? '把它刪掉,換成半形空白。' : `把輸入法切到英文,改打「${h}」。`, fix: { type: 'replace', line, text: halfwidth(L(line)) }, ref: 'fullwidth' });
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i+1] || ''))) {
      const m = /^(\d[\d_]*)?(\.\d*)?([eE][+-]?\d+)?/.exec(src.slice(i, i + 60))[0];
      i += m.length;
      if (/[\p{L}_]/u.test(src[i] || '')) {
        let j = i; while (/[\p{L}\p{N}_]/u.test(src[j] || '')) j++;
        const w = src.slice(s, j), w2 = w.slice(m.length) + m; i = s;
        err({ title: '名字不能用數字開頭', msg: `「${w}」以數字開頭,無人機會把它當成寫壞的數字。`, hint: `把數字移到後面,例如「${w2}」。`, fix: { type: 'replace', line, text: rep(L(line), s - ls, j - ls, w2) }, ref: 'variable' });
      }
      push('num', parseFloat(m.replace(/_/g, '')), s, i); continue;
    }
    if (/[\p{L}_]/u.test(c)) {
      while (/[\p{L}\p{N}_]/u.test(src[i] || '')) i++;
      const w = src.slice(s, i);
      if (w === 'f' && (src[i] === '"' || src[i] === "'")) { /* f 字串,往下處理 */ }
      else {
        if (Object.prototype.hasOwnProperty.call(UNSUPPORTED, w)) { i = s; err({ title: `不支援「${w}」`, msg: UNSUPPORTED[w], hint: '刪掉這一行,或換個寫法。', ref: 'whatcan' }); }
        push(KEYWORDS.has(w) ? 'kw' : 'name', w, s, i); continue;
      }
    }
    if (src[i] === '"' || src[i] === "'") {
      const f = i > s, q = src[i], startLine = line, startCol = s - ls;
      if (src.startsWith(q + q + q, i)) {
        const e = src.indexOf(q + q + q, i + 3);
        if (e < 0) err({ title: '三引號沒有結束', msg: `從這裡開始的 ${q + q + q} 找不到結尾。`, hint: '在文字結尾補上同樣的三個引號。', ref: 'string' });
        const body = src.slice(i + 3, e);
        toks.push({ t: 'str', v: body, line: startLine, col: startCol, end: startCol + 3 });
        for (let k = i; k < e + 3; k++) if (src[k] === '\n') { line++; ls = k + 1; }
        i = e + 3; continue;
      }
      let v = ''; i++;
      while (i < src.length && src[i] !== q && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < src.length && src[i+1] !== '\n') { const n = src[i+1]; v += n === 'n' ? '\n' : n === 't' ? '\t' : n; i += 2; }
        else v += src[i++];
      }
      if (src[i] !== q) {
        i = s; const txt = L(line), tail = /[)\]:,\s]*$/.exec(txt)[0];
        err({ title: `字串少了結尾的引號`, msg: `文字要用一對引號包起來,這裡只有開頭的 ${q}。`, hint: `在文字結尾補上 ${q}。`, fix: { type: 'replace', line, text: ins(txt, Math.max(txt.length - tail.length, s - ls + 1), q) }, ref: 'string' });
      }
      i++; push(f ? 'fstr' : 'str', v, s, i); continue;
    }
    const three = src.substr(i, 3), two = src.substr(i, 2), txt = L(line), a = i - ls;
    const bad = (title, msg, hint, to, len, ref) => err({ title, msg, hint, fix: to === null ? undefined : { type: 'replace', line, text: rep(txt, a, a + len, to).replace(/\s+$/, '') }, ref });
    const sp = (w) => (/\s/.test(txt[a-1] || ' ') ? '' : ' ') + w + (/\s/.test(txt[a+2] || ' ') ? '' : ' ');
    if (three === '===' || three === '!==') bad(`Python 沒有「${three}」`, '這是其他程式語言的寫法。', `改用「${three.slice(0, 2)}」。`, three.slice(0, 2), 3, 'compare');
    if (two === '&&') bad('「&&」要寫成 and', 'Python 用英文單字 and 表示「而且」。', '把 && 換成 and。', sp('and'), 2, 'logic');
    if (two === '||') bad('「||」要寫成 or', 'Python 用英文單字 or 表示「或者」。', '把 || 換成 or。', sp('or'), 2, 'logic');
    if (two === '=>') bad('「=>」的順序反了', '「大於或等於」要寫成 >=。', '把 => 改成 >=。', '>=', 2, 'compare');
    if (two === '=<') bad('「=<」的順序反了', '「小於或等於」要寫成 <=。', '把 =< 改成 <=。', '<=', 2, 'compare');
    if (two === '<>') bad('「<>」要寫成 !=', 'Python 用 != 表示「不等於」。', '把 <> 改成 !=。', '!=', 2, 'compare');
    if (two === '//' && (!last() || ['nl', 'indent', 'dedent'].includes(last().t))) bad('註解要用「#」', '// 在 Python 是「整數除法」,不是註解。', '把 // 改成 #。', '#', 2, 'comment');
    if (two === '/*') bad('註解要用「#」', 'Python 沒有 /* */ 這種註解。', '每一行註解前面都放一個 #。', null, 2, 'comment');
    if ((two === '++' || two === '--') && last() && last().t === 'name' && /^\s*(#.*)?$/.test(txt.slice(a + 2))) bad(`Python 沒有「${two}」`, `想讓變數${two === '++' ? '加' : '減'} 1,要寫成 ${last().v} ${two[0]}= 1。`, `改成 ${last().v} ${two[0]}= 1。`, ` ${two[0]}= 1`, 2, 'variable');
    const op = ['**=', '//='].includes(three) ? three : ['**','//','==','!=','<=','>=','+=','-=','*=','/=','%='].includes(two) ? two : '+-*/%<>=()[]{}:,.'.includes(c) ? c : null;
    if (!op) {
      if (c === ';') {
        const rest = txt.slice(a + 1).trim();
        err({ title: '不需要分號', msg: 'Python 用換行來分開每一句,不用寫分號。', hint: rest && rest[0] !== '#' ? '把分號後面的內容移到下一行。' : '把分號刪掉。', fix: { type: 'replace', line, text: rest && rest[0] !== '#' ? txt.slice(0, a).replace(/\s+$/, '') + '\n' + indentOf(txt) + rest : (txt.slice(0, a) + txt.slice(a + 1)).replace(/\s+$/, '') }, ref: 'whatcan' });
      }
      if (c === '!') bad('「!」要寫成 not', 'Python 用英文單字 not 表示「不是」。', '把 ! 換成 not。', 'not ', 1, 'logic');
      if (c === '&') bad('「&」要寫成 and', 'Python 用 and 表示「而且」。', '把 & 換成 and。', 'and', 1, 'logic');
      if (c === '|') bad('「|」要寫成 or', 'Python 用 or 表示「或者」。', '把 | 換成 or。', 'or', 1, 'logic');
      if (c === '^') bad('次方要用「**」', '2 的 3 次方寫成 2 ** 3。', '把 ^ 換成 **。', '**', 1, 'math');
      bad(`看不懂「${c}」`, '這個符號在程式碼裡沒有意義。', '把它刪掉;如果是文字內容,請用引號包起來。', '', 1, 'whatcan');
    }
    if ('([{'.includes(op)) {
      if (op === '{' && last() && (last().v === ')' || last().t === 'num' || last().t === 'name' || last().v === 'True' || last().v === 'else') && /^\s*(#.*)?$/.test(txt.slice(a + 1)))
        err({ title: '不要用大括號包程式區塊', msg: 'Python 用「冒號+縮排」表示哪些程式碼屬於同一組,不用 { }。', hint: '把 { 換成冒號,刪掉結尾的 },裡面的程式碼往右縮排。', fix: { type: 'replace', line, text: txt.slice(0, a).replace(/\s+$/, '') + ':' }, ref: 'indent' });
      br.push({ v: op, line, col: i - ls });
    }
    if (')]}'.includes(op)) {
      const o = br.pop(), want = o && { '(': ')', '[': ']', '{': '}' }[o.v];
      if (!o) bad(op === '}' ? '多了一個「}」' : `多了一個「${op}」`, '前面沒有對應的左括號。', op === '}' ? 'Python 不用大括號包區塊,把它刪掉。' : '刪掉多出來的括號,或在前面補上左括號。', '', 1, 'call');
      if (want !== op) bad('括號沒有配對', `前面打開的是「${o.v}」,這裡卻用「${op}」關閉。`, `改成「${want}」。`, want, 1, 'call');
    }
    i += op.length; push('op', op, s, i);
  }
  if (br.length) unclosed();
  i = src.length;
  if (last() && last().t !== 'nl') push('nl', '\n', i, i);
  while (stack.length > 1) { stack.pop(); push('dedent', 0, i, i); }
  push('eof', null, i, i);
  return { toks, lines };
}

/* ---------- 語法分析 ---------- */
class Parser {
  constructor(src, lib) {
    const r = tokenize(src);
    this.toks = r.toks; this.lines = r.lines; this.lib = lib; this.p = 0;
    this.scopes = [{ as: new Set(), gl: new Set() }]; this.assigned = new Set(); this.refs = []; this.calls = []; this.defs = new Map();
    this.late = []; this.loop = 0; this.fn = 0; this.hasDef = false;
  }
  get cur() { return this.toks[this.p]; }
  get prev() { return this.toks[this.p - 1]; }
  next() { return this.toks[this.p++]; }
  is(v) { const t = this.cur; return (t.t === 'op' || t.t === 'kw') && t.v === v; }
  eat(v) { if (this.is(v)) return this.next(); return null; }
  text(n) { return this.lines[n - 1] || ''; }
  err(tok, o) { return new LangError(Object.assign({ kind: 'syntax', line: tok.line, col: tok.col, len: Math.max(1, (tok.end || 0) - tok.col) }, o)); }
  fixIns(tok, at, s) { return { type: 'replace', line: tok.line, text: ins(this.text(tok.line), at, s) }; }
  fixRep(a, b, s) { return { type: 'replace', line: a.line, text: rep(this.text(a.line), a.col, b.end, s) }; }
  node(k, tok, o) { return Object.assign({ k, line: tok.line, col: tok.col }, o); }
  show(t) { return t.t === 'nl' || t.t === 'eof' ? '行尾' : t.t === 'str' || t.t === 'fstr' ? `"${t.v}"` : String(t.v); }

  program() {
    const body = [];
    while (this.cur.t !== 'eof') this.stmt(body);
    if (!this.raw) this.check(); // raw:只要語法樹,不檢查名稱(給積木用)
    return { body, hasDef: this.hasDef };
  }
  stmt(out) {
    const t = this.cur;
    if (t.t === 'indent') {
      let k = t.line - 1; while (k > 0 && (!this.text(k).trim() || this.text(k).trim()[0] === '#')) k--;
      const want = k > 0 ? indentOf(this.text(k)) : '';
      throw this.err(t, { title: '這一行多了縮排', msg: '只有在冒號「:」結尾的下一行,才需要往右縮排。', hint: k > 0 ? `把這一行往左移,和第 ${k} 行對齊。` : '把這一行前面的空白刪掉。', fix: { type: 'replace', line: t.line, text: want + this.text(t.line).trim() }, ref: 'indent' });
    }
    if (t.t === 'nl' || t.t === 'dedent') { this.next(); return; }
    if (t.t === 'kw') {
      if (t.v === 'if') return out.push(this.ifStmt());
      if (t.v === 'while') {
        this.next(); this.needCond(t, 'while True'); const c = this.expr(); this.cond(c);
        this.loop++; const b = this.block(t); this.loop--;
        return out.push(this.node('While', t, { test: c, body: b }));
      }
      if (t.v === 'for') return out.push(this.forStmt());
      if (t.v === 'def') return out.push(this.defStmt());
      if (t.v === 'elif' || t.v === 'else') throw this.err(t, { title: `「${t.v}」找不到對應的 if`, msg: `${t.v} 必須接在 if 的後面,而且縮排要和那個 if 一樣。`, hint: '檢查上面有沒有 if,再把兩者的縮排對齊。', ref: 'if' });
    }
    this.simple(out); this.endLine(t);
  }
  endLine(first) {
    const t = this.cur;
    if (t.t === 'nl') { this.next(); return; }
    if (t.t === 'eof' || t.t === 'dedent') return;
    throw this.leftover(first, t);
  }
  leftover(first, t) {
    const txt = this.text(t.line), p = this.prev;
    if (first.t === 'name') {
      const low = first.v.toLowerCase(), kws = ['while', 'for', 'if', 'elif', 'else', 'def', 'return', 'break', 'continue', 'pass', 'global'];
      const endsColon = /:\s*(#.*)?$/.test(txt);
      const k = KW_ALIAS[low] || (kws.includes(low) ? low : (endsColon || ['return', 'global'].includes(near(first.v, kws))) ? near(first.v, kws) : null);
      if (k && (first.v !== k)) return this.err(first, { title: `「${first.v}」應該是 ${k}`, msg: `Python 沒有「${first.v}」這個寫法,${first.v.toLowerCase() === k ? '關鍵字要全部小寫' : '看起來是想寫 ' + k}。`, hint: `改成 ${k}。`, fix: this.fixRep(first, first, k), ref: { while: 'while', for: 'for', if: 'if', elif: 'if', else: 'if', def: 'def', return: 'def' }[k] || 'whatcan' });
      if (p === first && ['name', 'num', 'str'].includes(t.t)) {
        const rest = txt.slice(t.col).replace(/\s*(#.*)?$/, '');
        return this.err(t, { title: '呼叫指令要加括號', msg: `指令後面的資料要放在 ( ) 裡面。`, hint: `寫成 ${first.v}(${rest})。`, fix: { type: 'replace', line: t.line, text: txt.slice(0, first.col) + `${first.v}(${rest})` }, ref: 'call' });
      }
    }
    if (t.t === 'op' && t.v === ':') return this.err(t, { title: '這裡不需要冒號', msg: '只有 if、elif、else、while、for、def 的結尾才要加冒號。', hint: '刪掉冒號,或檢查行首的關鍵字有沒有寫對。', fix: this.fixRep(t, t, ''), ref: 'indent' });
    if (t.t === 'kw' && ['if', 'while', 'for', 'def', 'return'].includes(t.v)) return this.err(t, { title: `「${t.v}」要寫在新的一行`, msg: '一行只能寫一句程式碼。', hint: `在「${t.v}」前面換行。`, fix: { type: 'replace', line: t.line, text: txt.slice(0, t.col).replace(/\s+$/, '') + '\n' + indentOf(txt) + txt.slice(t.col) }, ref: 'whatcan' });
    if (['name', 'num', 'str'].includes(t.t) && p && p.v === ')') return this.err(t, { title: '兩句程式碼擠在同一行', msg: '一行只能寫一句程式碼。', hint: `在「${this.show(t)}」前面換行。`, fix: { type: 'replace', line: t.line, text: txt.slice(0, t.col).replace(/\s+$/, '') + '\n' + indentOf(txt) + txt.slice(t.col) }, ref: 'whatcan' });
    return this.err(t, { title: `「${this.show(t)}」放在這裡看不懂`, msg: `「${p ? this.show(p) : ''}」和「${this.show(t)}」中間可能少了運算符號、逗號或括號。`, hint: '檢查這兩個東西中間是不是漏打了什麼。', ref: 'whatcan' });
  }
  needCond(t, ex) {
    if (this.is(':') || this.cur.t === 'nl' || this.cur.t === 'eof') throw this.err(t, { title: `${t.v} 後面少了條件`, msg: `${t.v} 要知道「什麼時候」才執行。`, hint: `例如寫成 ${ex}:`, fix: t.v === 'while' ? { type: 'replace', line: t.line, text: indentOf(this.text(t.line)) + ex + ':' } : undefined, ref: t.v === 'while' ? 'while' : 'if' });
  }
  colon(head) {
    if (this.eat(':')) return;
    const t = this.cur, txt = this.text(t.line);
    if (t.t === 'op' && t.v === '=') throw this.err(t, { title: '比較要用兩個等號「==」', msg: '一個 = 是「把右邊存進左邊」;要問「兩邊一樣嗎?」得用 ==。', hint: '把 = 改成 ==。', fix: this.fixRep(t, t, '=='), ref: 'compare' });
    if (t.t === 'nl' || t.t === 'eof') {
      const p = this.prev;
      throw this.err({ line: head.line, col: p.end, end: p.end + 1 }, { title: '這一行結尾少了冒號「:」', msg: `${head.v} 的那一行必須用冒號結尾,告訴無人機「下面縮排的是我的內容」。`, hint: '在這一行的最後加上「:」。', fix: { type: 'replace', line: p.line, text: ins(this.text(p.line), p.end, ':') }, ref: { while: 'while', for: 'for', def: 'def' }[head.v] || 'if' });
    }
    if (t.t === 'name' && (t.v === 'then' || t.v === 'do')) throw this.err(t, { title: `不需要「${t.v}」`, msg: 'Python 用冒號代替這個字。', hint: `把 ${t.v} 換成冒號。`, fix: { type: 'replace', line: t.line, text: rep(txt, this.prev.end, t.end, ':') }, ref: 'if' });
    throw this.leftover(head, t);
  }
  block(head) {
    this.colon(head);
    const out = [];
    if (this.cur.t !== 'nl') {
      if (this.cur.t === 'kw' && ['if', 'while', 'for', 'def'].includes(this.cur.v)) throw this.leftover(head, this.cur);
      const f = this.cur; this.simple(out); this.endLine(f); return out;
    }
    this.next();
    const ind = indentOf(this.text(head.line));
    if (this.cur.t !== 'indent') {
      const t = this.cur;
      if (t.t === 'eof' || t.t === 'dedent' || (t.t === 'kw' && (t.v === 'else' || t.v === 'elif')) || indentOf(this.text(t.line)).length < ind.length)
        throw this.err(head, { title: `${head.v} 下面沒有內容`, msg: '冒號下面至少要有一行縮排的程式碼。', hint: '在下一行縮排後寫上要做的事;還沒想好可以先放 pass。', fix: { type: 'insert', line: head.line + 1, text: ind + '    pass' }, ref: 'indent' });
      throw this.err(t, { title: '這一行要往右縮排', msg: `第 ${head.line} 行用冒號結尾,屬於它的程式碼都要往右縮 4 格。`, hint: `在這一行前面加 4 個空白。如果後面幾行也屬於 ${head.v},也要一起縮排。`, fix: { type: 'replace', line: t.line, text: ind + '    ' + this.text(t.line).trim() }, ref: 'indent' });
    }
    this.next();
    while (this.cur.t !== 'dedent' && this.cur.t !== 'eof') this.stmt(out);
    if (this.cur.t === 'dedent') this.next();
    return out;
  }
  ifStmt() {
    const t = this.next(); this.needCond(t, 'if can_harvest()');
    const test = this.expr(); this.cond(test);
    const body = this.block(t); let orelse = [];
    if (this.is('elif')) orelse = [this.ifStmt()];
    else if (this.is('else')) {
      const e = this.next();
      if (this.is('if')) throw this.err(e, { title: '「else if」要寫成 elif', msg: 'Python 把 else if 合成一個字。', hint: '改成 elif。', fix: this.fixRep(e, this.cur, 'elif'), ref: 'if' });
      if (!this.is(':') && this.cur.t !== 'nl' && this.cur.t !== 'eof') throw this.err(e, { title: 'else 後面不能寫條件', msg: 'else 代表「其他所有情況」,所以不用條件。', hint: '要加條件請用 elif。', fix: this.fixRep(e, e, 'elif'), ref: 'if' });
      orelse = this.block(e);
    }
    return this.node('If', t, { test, body, orelse });
  }
  forStmt() {
    const t = this.next();
    if (this.is('(')) throw this.err(this.cur, { title: 'for 的寫法不一樣', msg: 'Python 的 for 不寫 (i = 0; i < 5; i++) 這種形式。', hint: '要重複 5 次,寫成 for i in range(5):', ref: 'for' });
    if (this.cur.t !== 'name') throw this.err(this.cur.t === 'nl' ? t : this.cur, { title: 'for 後面少了變數名稱', msg: 'for 每跑一圈,都會把目前的值放進這個變數。', hint: '例如 for i in range(5):', ref: 'for' });
    const target = this.targets();
    if (!this.eat('in')) {
      const c = this.cur, isR = c.t === 'name' && c.v === 'range';
      throw this.err(c.t === 'nl' ? t : c, { title: 'for 少了「in」', msg: 'for 的句型是 for x in items:', hint: '例如 for i in range(5):', fix: isR ? this.fixIns(c, c.col, 'in ') : c.v === '=' ? this.fixRep(c, c, 'in') : undefined, ref: 'for' });
    }
    if (this.is(':') || this.cur.t === 'nl') throw this.err(this.prev, { title: 'in 後面少了東西', msg: '要告訴 for 從哪裡一個一個拿。', hint: '例如 for i in range(5):', ref: 'for' });
    const it = this.exprList();
    if (it.k === 'Num') throw this.err(it, { title: '數字不能直接拿來重複', msg: 'for 需要「一串東西」,單一個數字不行。', hint: `用 range 產生一串數字:range(${it.v})`, fix: { type: 'replace', line: it.line, text: rep(this.text(it.line), it.col, it.col + String(it.v).length, `range(${it.v})`) }, ref: 'for' });
    this.loop++; const body = this.block(t); this.loop--;
    return this.node('For', t, { target, iter: it, body });
  }
  targets() {
    const first = this.cur, names = [];
    const par = this.eat('(');
    do {
      if (this.cur.t !== 'name') break;
      const n = this.next(); this.assign(n); names.push(this.node('Name', n, { id: n.v }));
    } while (this.eat(','));
    if (par) this.close(par, ')');
    return names.length === 1 && !par ? names[0] : this.node('Tuple', first, { els: names });
  }
  defStmt() {
    const t = this.next(); this.hasDef = true;
    if (this.cur.t !== 'name') throw this.err(this.cur.t === 'nl' ? t : this.cur, { title: 'def 後面少了名字', msg: '要替你的新指令取一個名字。', hint: '例如 def go_home():', ref: 'def' });
    const n = this.next(); this.assign(n);
    if (!this.is('(')) throw this.err(n, { title: '函式名稱後面少了括號', msg: '就算不需要參數,也要寫 ()。', hint: `寫成 def ${n.v}():`, fix: this.fixIns(n, n.end, '()'), ref: 'def' });
    const o = this.next();
    this.scopes.push({ as: new Set(), gl: new Set() });
    const params = this.params(')'); this.close(o, ')');
    const sl = this.loop; this.loop = 0; this.fn++;
    const body = this.block(t);
    this.fn--; this.loop = sl;
    const sc = this.scopes.pop();
    const d = this.node('Def', t, { name: n.v, params, body, locals: new Set([...sc.as].filter(x => !sc.gl.has(x))) });
    this.defs.set(n.v, d); return d;
  }
  params(end) {
    const ps = [];
    while (!this.is(end)) {
      if (this.cur.t !== 'name') throw this.err(this.cur, { title: '參數要是名字', msg: '函式的括號裡只能放參數名稱。', hint: '例如 def go_to(x, y):', ref: 'def' });
      const n = this.next(); this.scopes[this.scopes.length - 1].as.add(n.v); this.assigned.add(n.v);
      const p = { name: n.v, def: null };
      if (this.eat('=')) p.def = this.expr();
      else if (ps.length && ps[ps.length - 1].def) throw this.err(n, { title: '參數順序不對', msg: '有預設值的參數要放在最後面。', hint: `把 ${n.v} 移到前面。`, ref: 'def' });
      ps.push(p);
      if (!this.eat(',')) break;
    }
    return ps;
  }
  assign(tok) {
    const lib = this.lib;
    if (lib.funcs[tok.v] || lib.consts[tok.v]) throw this.err(tok, { title: `「${tok.v}」不能當名字`, msg: `${tok.v} 已經是遊戲內建的${lib.funcs[tok.v] ? '指令' : '名稱'},蓋掉它就不能用了。`, hint: `換一個名字,例如 my_${tok.v.toLowerCase()}。`, ref: 'variable' });
    this.scopes[this.scopes.length - 1].as.add(tok.v); this.assigned.add(tok.v);
  }
  simple(out) {
    const t = this.cur;
    if (t.t === 'kw') {
      if (t.v === 'pass') { this.next(); return out.push(this.node('Pass', t)); }
      if (t.v === 'break' || t.v === 'continue') {
        this.next();
        if (!this.loop && !this.raw) throw this.err(t, { title: `${t.v} 只能放在迴圈裡`, msg: `${t.v} 是用來${t.v === 'break' ? '跳出' : '跳到下一圈'} while 或 for 的。`, hint: '檢查縮排,確定它在 while 或 for 裡面。', ref: 'break' });
        return out.push(this.node(t.v === 'break' ? 'Break' : 'Continue', t));
      }
      if (t.v === 'return') {
        this.next();
        if (!this.fn && !this.raw) throw this.err(t, { title: 'return 只能放在函式裡', msg: 'return 用來把結果交回給呼叫函式的地方。', hint: '想提早結束迴圈請用 break。', ref: 'def' });
        const v = this.cur.t === 'nl' || this.cur.t === 'eof' ? null : this.exprList();
        return out.push(this.node('Return', t, { v }));
      }
      if (t.v === 'global') {
        this.next(); const names = [];
        do { if (this.cur.t !== 'name') throw this.err(t, { title: 'global 後面要寫變數名稱', msg: '', hint: '例如 global count', ref: 'global' }); const n = this.next(); names.push(n.v); this.scopes[this.scopes.length - 1].gl.add(n.v); this.assigned.add(n.v); } while (this.eat(','));
        if (!this.fn) return out.push(this.node('Pass', t));
        return out.push(this.node('Global', t, { names }));
      }
      if (t.v === 'del') { this.next(); const e = this.expr(); if (e.k !== 'Index') throw this.err(t, { title: 'del 只能刪除清單或字典裡的東西', msg: '', hint: '例如 del items[0]', ref: 'list' }); return out.push(this.node('Del', t, { target: e })); }
    }
    const e = this.exprList(), c = this.cur;
    if (c.t === 'op' && c.v === '=') {
      const targets = [e]; let v;
      while (this.eat('=')) {
        if (this.cur.t === 'nl' || this.cur.t === 'eof') throw this.err(c, { title: '等號右邊是空的', msg: '要告訴變數存什麼進去。', hint: `例如 ${e.k === 'Name' ? e.id : 'x'} = 0`, ref: 'variable' });
        v = this.exprList(); targets.push(v);
      }
      v = targets.pop(); targets.forEach(x => this.target(x, c));
      return out.push(this.node('Assign', t, { targets, v }));
    }
    if (c.t === 'op' && /^(\+|-|\*|\/|%|\/\/|\*\*)=$/.test(c.v)) {
      this.next(); this.target(e, c);
      if (e.k === 'Tuple') throw this.err(c, { title: `「${c.v}」一次只能改一個變數`, msg: '', hint: '把它拆成好幾行。', ref: 'variable' });
      return out.push(this.node('Aug', t, { target: e, op: c.v.slice(0, -1), v: this.exprList() }));
    }
    if (e.k === 'Compare' && e.ops.length === 1 && e.ops[0] === '==' && (c.t === 'nl' || c.t === 'eof')) {
      const eq = this.toks.slice(0, this.p).filter(x => x.line === t.line && x.v === '==').pop();
      throw this.err(eq || t, { title: '設定變數只要一個等號', msg: '== 是用來比較兩邊是否相同,這一行單獨寫並不會做任何事。', hint: '想存值請把 == 改成 =。', fix: eq && this.fixRep(eq, eq, '='), ref: 'variable' });
    }
    if (e.k === 'Name' && (c.t === 'nl' || c.t === 'eof')) this.late.push(() => {
      if (this.lib.funcs[e.id] || this.defs.has(e.id)) throw this.err(Object.assign({ end: e.col + e.id.length }, e), { title: `${e.id} 後面少了括號「()」`, msg: '只寫名字不會有動作,加上括號才是「執行這個指令」。', hint: `寫成 ${e.id}()`, fix: this.fixIns(e, e.col + e.id.length, '()'), ref: 'call' });
    });
    out.push(this.node('Expr', t, { v: e }));
  }
  target(e, eq) {
    if (e.k === 'Name') return this.assign({ v: e.id, line: e.line, col: e.col, end: e.col + e.id.length, t: 'name' }), (e.store = true, this.refs = this.refs.filter(r => r !== e));
    if (e.k === 'Index') return;
    if (e.k === 'Tuple' || e.k === 'List') return e.els.forEach(x => this.target(x, eq));
    throw this.err(eq, { title: '等號左邊要是變數', msg: '等號的意思是「把右邊的值存進左邊的變數」,左邊不能是計算式或指令。', hint: e.k === 'Compare' || e.k === 'Bool' ? '想比較請用 ==,並寫在 if 或 while 後面。' : '把變數名稱放在左邊,例如 x = get_x()', ref: 'variable' });
  }
  cond(e) { this.notCalled(e); }
  notCalled(e) {
    if (e.k === 'Name') this.late.push(() => { if (this.lib.funcs[e.id]) throw this.err({ line: e.line, col: e.col, end: e.col + e.id.length }, { title: `${e.id} 後面少了括號「()」`, msg: `沒有括號就只是「指令的名字」,不會真的去${e.id === 'can_harvest' ? '檢查' : '執行'}。`, hint: `寫成 ${e.id}()`, fix: this.fixIns(e, e.col + e.id.length, '()'), ref: 'call' }); });
    return e;
  }

  exprList() {
    const t = this.cur, e = this.expr();
    if (!this.is(',')) return e;
    const els = [e];
    while (this.eat(',')) { if (this.cur.t === 'nl' || this.cur.t === 'eof' || this.is('=') || this.is(':')) break; els.push(this.expr()); }
    return this.node('Tuple', t, { els });
  }
  expr() {
    const t = this.cur;
    if (this.eat('lambda')) {
      this.scopes.push({ as: new Set(), gl: new Set() });
      const params = this.params(':');
      if (!this.eat(':')) throw this.err(t, { title: 'lambda 少了冒號', msg: '', hint: '例如 lambda p: p[0]', ref: 'def' });
      const v = this.expr(), sc = this.scopes.pop();
      return this.node('Lambda', t, { params, v, locals: sc.as });
    }
    const a = this.or();
    if (this.is('if')) {
      const i = this.next(), test = this.or();
      if (!this.eat('else')) throw this.err(i, { title: '單行 if 少了 else', msg: '寫在一行裡的 if 一定要有 else。', hint: '例如 x = 1 if can_harvest() else 0', ref: 'if' });
      return this.node('IfExp', t, { test: this.notCalled(test), a, b: this.expr() });
    }
    return a;
  }
  or() { let a = this.and(); while (this.is('or')) { const t = this.next(); a = this.node('Bool', t, { op: 'or', a: this.notCalled(a), b: this.notCalled(this.and()) }); } return a; }
  and() { let a = this.not(); while (this.is('and')) { const t = this.next(); a = this.node('Bool', t, { op: 'and', a: this.notCalled(a), b: this.notCalled(this.not()) }); } return a; }
  not() { if (this.is('not')) { const t = this.next(); return this.node('Not', t, { v: this.notCalled(this.not()) }); } return this.cmp(); }
  cmp() {
    const t = this.cur, a = this.add(), ops = [], rs = [];
    for (;;) {
      let op = null;
      if (this.cur.t === 'op' && ['==', '!=', '<', '>', '<=', '>='].includes(this.cur.v)) op = this.next().v;
      else if (this.is('in')) { if (this.noIn) break; this.next(); op = 'in'; }
      else if (this.is('is')) { this.next(); op = this.eat('not') ? '!=' : '=='; }
      else if (this.is('not') && this.toks[this.p + 1].v === 'in') { this.next(); this.next(); op = 'not in'; }
      if (!op) break;
      ops.push(op); rs.push(this.notCalled(this.add()));
    }
    if (!ops.length) return a;
    this.notCalled(a);
    return this.node('Compare', t, { a, ops, rs });
  }
  add() { let a = this.mul(); while (this.is('+') || this.is('-')) { const t = this.next(); a = this.node('Bin', t, { op: t.v, a: this.notCalled(a), b: this.notCalled(this.mul()) }); } return a; }
  mul() { let a = this.unary(); while (this.is('*') || this.is('/') || this.is('//') || this.is('%')) { const t = this.next(); a = this.node('Bin', t, { op: t.v, a: this.notCalled(a), b: this.notCalled(this.unary()) }); } return a; }
  unary() { if (this.is('-') || this.is('+')) { const t = this.next(); return this.node('Neg', t, { neg: t.v === '-', v: this.unary() }); } return this.pow(); }
  pow() { const a = this.postfix(); if (this.is('**')) { const t = this.next(); return this.node('Bin', t, { op: '**', a, b: this.unary() }); } return a; }
  close(open, ch) {
    if (this.eat(ch)) return;
    const t = this.cur, p = this.prev;
    if (t.t === 'op' && t.v === '=') throw this.err(t, { title: '比較要用兩個等號「==」', msg: '一個 = 是「存值」,比較是否相同要用 ==。', hint: '把 = 改成 ==。', fix: this.fixRep(t, t, '=='), ref: 'compare' });
    if (['name', 'num', 'str', 'fstr'].includes(t.t)) throw this.err(t, { title: '這裡少了逗號', msg: `「${this.show(p)}」和「${this.show(t)}」之間要用逗號分開。`, hint: '補上一個逗號「,」。', fix: t.line === p.line ? this.fixIns(p, p.end, ',') : undefined, ref: 'list' });
    if (t.t === 'op' && t.v === ':') throw this.err(open, { title: `少了右括號「${ch}」`, msg: `「${open.v}」打開之後沒有關起來。`, hint: `在冒號前面補上「${ch}」。`, fix: this.fixIns(t, t.col, ch), ref: 'call' });
    throw this.err(t, { title: `「${this.show(t)}」放在這裡看不懂`, msg: `這裡應該是「${ch}」或逗號。`, hint: '檢查括號裡面是不是多打或漏打了東西。', ref: 'call' });
  }
  postfix() {
    let e = this.atom();
    for (;;) {
      const t = this.cur;
      if (this.is('(')) {
        this.next(); const args = [], kw = [];
        while (!this.is(')')) {
          if (this.cur.t === 'name' && this.toks[this.p + 1].t === 'op' && this.toks[this.p + 1].v === '=') { const n = this.next(); this.next(); kw.push([n.v, this.expr()]); }
          else {
            const a = this.expr();
            if (this.is('for')) args.push(this.comp(a, t)); else args.push(a);
          }
          if (!this.eat(',')) break;
        }
        this.close(t, ')');
        const c = this.node('Call', e.k === 'Attr' ? t : e, { f: e, args, kw, endCol: this.prev.end }); c.line = e.line; this.calls.push(c); e = c;
      } else if (this.is('[')) {
        this.next(); let a = null, b = null, s = null, slice = false;
        if (this.is(']')) throw this.err(t, { title: '中括號裡是空的', msg: '要告訴無人機拿第幾個。', hint: '第一個是 [0],第二個是 [1]。', ref: 'list' });
        if (!this.is(':')) a = this.expr();
        if (this.eat(':')) { slice = true; if (!this.is(']') && !this.is(':')) b = this.expr(); if (this.eat(':') && !this.is(']')) s = this.expr(); }
        else if (this.is(',')) { const els = [a]; while (this.eat(',')) els.push(this.expr()); a = this.node('Tuple', t, { els }); }
        this.close(t, ']');
        e = this.node(slice ? 'Slice' : 'Index', t, { o: e, i: a, b, s });
      } else if (this.is('.')) {
        this.next();
        if (this.cur.t !== 'name') throw this.err(t, { title: '點「.」後面少了名字', msg: '', hint: '例如 items.append(3)', ref: 'list' });
        const n = this.next(); e = this.node('Attr', n, { o: e, name: n.v });
      } else return e;
    }
  }
  comp(el, t) {
    this.next(); const target = this.targets();
    if (!this.eat('in')) throw this.err(this.cur, { title: 'for 少了「in」', msg: '', hint: '例如 [x * 2 for x in range(5)]', ref: 'for' });
    const iter = this.or(); let test = null;
    if (this.eat('if')) test = this.or();
    return this.node('Comp', t, { el, target, iter, test });
  }
  atom() {
    const t = this.next();
    if (t.t === 'num') return this.node('Num', t, { v: t.v });
    if (t.t === 'str') { let v = t.v; while (this.cur.t === 'str') v += this.next().v; return this.node('Str', t, { v }); }
    if (t.t === 'fstr') return this.fstr(t);
    if (t.t === 'name') { const n = this.node('Name', t, { id: t.v }); this.refs.push(n); return n; }
    if (t.t === 'kw') {
      if (t.v === 'True' || t.v === 'False') return this.node('Const', t, { v: t.v === 'True' });
      if (t.v === 'None') return this.node('Const', t, { v: null });
    }
    if (t.t === 'op' && t.v === '(') {
      if (this.eat(')')) return this.node('Tuple', t, { els: [] });
      const e = this.expr();
      if (this.is(',')) { const els = [e]; while (this.eat(',')) { if (this.is(')')) break; els.push(this.expr()); } this.close(t, ')'); return this.node('Tuple', t, { els }); }
      this.close(t, ')'); return e;
    }
    if (t.t === 'op' && t.v === '[') {
      const els = [];
      while (!this.is(']')) { const e = this.expr(); if (this.is('for') && !els.length) { const c = this.comp(e, t); this.close(t, ']'); return c; } els.push(e); if (!this.eat(',')) break; }
      this.close(t, ']'); return this.node('List', t, { els });
    }
    if (t.t === 'op' && t.v === '{') {
      const ks = [], vs = [];
      while (!this.is('}')) {
        ks.push(this.expr());
        if (!this.eat(':')) throw this.err(this.cur, { title: '字典少了冒號', msg: '字典的每一項都是「名稱: 值」。', hint: '例如 {"a": 1, "b": 2}', ref: 'dict' });
        vs.push(this.expr()); if (!this.eat(',')) break;
      }
      this.close(t, '}'); return this.node('Dict', t, { ks, vs });
    }
    const p = this.toks[this.p - 2];
    if (t.t === 'nl' || t.t === 'eof') throw this.err(p || t, { title: '這一行還沒寫完', msg: p ? `「${this.show(p)}」後面應該還有東西。` : '', hint: '把後面的內容補上,或刪掉多餘的符號。', ref: 'whatcan' });
    if (t.t === 'kw' && KEYWORDS.has(t.v)) throw this.err(t, { title: `「${t.v}」不能放在這裡`, msg: `${t.v} 是 Python 的關鍵字,不能當成值或名字。`, hint: ['if', 'while', 'for'].includes(t.v) ? `${t.v} 要寫在一行的最前面。` : '換一個名字,或檢查前面是不是少了東西。', ref: 'whatcan' });
    if (p && p.t === 'op' && '=<>!'.includes(String(p.v)[0]) && t.v === '=') throw this.err(t, { title: '等號太多或中間有空格', msg: '比較符號要連在一起寫。', hint: '寫成 ==、<= 或 >=,中間不要有空格。', fix: { type: 'replace', line: t.line, text: rep(this.text(t.line), p.end, t.col, '') }, ref: 'compare' });
    throw this.err(t, { title: `「${this.show(t)}」前面少了東西`, msg: p && p.t === 'op' ? `「${this.show(p)}」和「${this.show(t)}」之間應該要有一個值。` : '這個符號不能放在開頭。', hint: '補上缺少的值,或刪掉多餘的符號。', ref: 'whatcan' });
  }
  fstr(t) {
    const parts = []; let s = t.v, buf = '';
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '{' && s[i+1] === '{') { buf += '{'; i++; }
      else if (s[i] === '}' && s[i+1] === '}') { buf += '}'; i++; }
      else if (s[i] === '{') {
        let d = 1, j = i + 1; for (; j < s.length; j++) { if ('{[('.includes(s[j])) d++; if ('}])'.includes(s[j]) && --d === 0) break; }
        if (d) throw this.err(t, { title: 'f 字串裡少了「}」', msg: '大括號要成對。', hint: '例如 f"有 {n} 個"', ref: 'string' });
        let code = s.slice(i + 1, j), fmt = null; const m = /:([^:\]]*)$/.exec(code); if (m && !/[\[{(]/.test(code.slice(m.index))) { fmt = m[1]; code = code.slice(0, m.index); }
        if (!code.trim()) throw this.err(t, { title: 'f 字串的大括號是空的', msg: '', hint: '在 { } 裡放變數名稱。', ref: 'string' });
        if (buf) parts.push(buf); buf = '';
        let sub;
        try { sub = new Parser(code.trim(), this.lib); const e = sub.expr(); if (sub.cur.t !== 'nl') throw sub.leftover(sub.toks[0], sub.cur); const mv = n => { if (n && typeof n === 'object') { if (Array.isArray(n)) n.forEach(mv); else { if (n.line) { n.line = t.line; n.col = t.col; n.sub = true; } Object.keys(n).forEach(k => mv(n[k])); } } }; mv(e); parts.push({ e, fmt }); }
        catch (e) { if (e.isLang) { e.line = t.line; e.col = t.col; e.fix = undefined; } throw e; }
        this.refs.push(...sub.refs); this.calls.push(...sub.calls);
        i = j;
      } else buf += s[i];
    }
    if (buf) parts.push(buf);
    return this.node('FStr', t, { parts });
  }

  check() {
    const errs = [], add = f => { try { f(); } catch (e) { if (!e.isLang) throw e; errs.push(e); } };
    const lib = this.lib;
    const lock = (n, what) => { if (what.locked) throw this.err({ line: n.line, col: n.col, end: n.col + n.id.length }, { title: `「${n.id}」還沒解鎖`, msg: `要先在升級頁面取得「${what.locked}」,才能使用它。`, hint: `到「升級」購買「${what.locked}」,或先把這行刪掉。`, ref: n.id, goUpgrade: true }); };
    for (const n of this.refs) add(() => {
      if (this.assigned.has(n.id)) return;
      if (lib.funcs[n.id]) return lock(n, lib.funcs[n.id]);
      if (lib.consts[n.id]) return lock(n, lib.consts[n.id]);
      if (PY[n.id]) return;
      const all = [...Object.keys(lib.funcs), ...Object.keys(lib.consts), ...Object.keys(PY), ...this.assigned, 'True', 'False', 'None'];
      const s = NAME_ALIAS[n.id.toLowerCase()] || near(n.id, all);
      const tok = { line: n.line, col: n.col, end: n.col + n.id.length };
      if (s) throw this.err(tok, { title: `找不到「${n.id}」`, msg: `沒有叫做「${n.id}」的指令或變數${s.toLowerCase() === n.id.toLowerCase() ? ',大小寫要完全一樣' : ''}。`, hint: `你是不是想寫 ${s}?`, fix: n.sub ? undefined : this.fixRep(tok, tok, s), ref: lib.funcs[s] || lib.consts[s] ? s : 'variable' });
      throw this.err(tok, { title: `找不到「${n.id}」`, msg: `沒有叫做「${n.id}」的指令,也還沒有建立這個變數。`, hint: `如果是變數,先寫 ${n.id} = 0 給它一個值;如果是文字,要用引號包起來;如果是指令,到圖鑑查正確的名字。`, ref: 'variable' });
    });
    for (const c of this.calls) add(() => {
      if (c.f.k !== 'Name' || this.assigned.has(c.f.id)) return;
      const f = lib.funcs[c.f.id] || PY[c.f.id]; if (!f) return;
      const n = c.args.length, tok = { line: c.line, col: c.f.col, end: c.endCol };
      const ex = f.ex || c.f.id + '()', fx = s => c.f.sub || c.args.some(a => a.line !== c.line) ? undefined : this.fixRep(tok, tok, s);
      if (n < f.min && !c.kw.length) throw this.err(tok, { title: `${c.f.id} 的括號裡少了東西`, msg: f.need || `${c.f.id} 至少需要 ${f.min} 個資料,這裡給了 ${n} 個。`, hint: `例如 ${ex}`, fix: n === 0 && lib.funcs[c.f.id] && f.arg !== 'fn' ? fx(ex) : undefined, ref: lib.funcs[c.f.id] ? c.f.id : 'builtin' });
      if (n > f.max) throw this.err(tok, { title: `${c.f.id} 的括號裡放太多東西`, msg: f.max === 0 ? `${c.f.id} 不需要任何資料,括號要留空。` : `${c.f.id} 最多只能放 ${f.max} 個資料,這裡給了 ${n} 個。`, hint: `例如 ${ex}`, fix: f.max === 0 ? fx(c.f.id + '()') : undefined, ref: lib.funcs[c.f.id] ? c.f.id : 'builtin' });
      const a = c.args[0];
      if (f.arg === 'fn') {
        if (a && a.k === 'Call' && a.f.k === 'Name') {
          const own = a.line === c.line && !a.f.sub ? this.text(a.line).slice(a.f.col + a.f.id.length, a.endCol).trim().slice(1, -1).trim() : null;
          throw this.err(tok, spawnCall(c.f.id, a.f.id, own, own === null || c.args.some(x => x.line !== c.line) ? null : this.text(c.line).slice(a.endCol, c.endCol), fx));
        }
        if (a && ['Str', 'Num', 'List', 'Const', 'FStr', 'Dict', 'Tuple'].includes(a.k)) throw this.err(tok, { title: `${c.f.id} 需要一個函式`, msg: a.k === 'Str' ? '函式的名稱不用加引號。' : f.need, hint: `例如 ${ex}`, fix: a.k === 'Str' && this.assigned.has(a.v) && c.args.length === 1 ? fx(`${c.f.id}(${a.v})`) : undefined, ref: c.f.id });
        return;
      }
      if (f.arg && a && a.k === 'Str') {
        const hit = Object.keys(lib.consts).filter(k => lib.consts[k].value.kind === f.arg), s = hit.includes(NAME_ALIAS[a.v.toLowerCase()]) ? NAME_ALIAS[a.v.toLowerCase()] : near(a.v, hit);
        throw this.err(tok, { title: `${f.arg === 'dir' ? '方向' : '作物'}不用加引號`, msg: `${s || (f.arg === 'dir' ? 'Up' : 'Rice')} 是遊戲內建的名稱,加了引號就變成普通文字。`, hint: `寫成 ${c.f.id}(${s || (f.arg === 'dir' ? 'Up' : 'Rice')})`, fix: s ? fx(`${c.f.id}(${s})`) : undefined, ref: c.f.id });
      }
    });
    this.late.forEach(add);
    if (errs.length) throw errs.sort((a, b) => a.line - b.line || a.col - b.col)[0];
  }
}

// spawn(work(3)) 會先自己做完 work,再把結果拿去派。應該寫成 spawn(work, 3)
function spawnCall(cmd, name, own, rest, fx) {
  const good = own === null || rest === null ? null : `${cmd}(${name}${own ? ', ' + own : ''}${rest}`;
  return { title: `${name} 後面不要加括號`, msg: `加了括號,就會由這台無人機自己先做完 ${name},而不是派出去。`, hint: `只寫函式的名稱,要給它的資料接在後面,例如 ${good || `${cmd}(${name}, 1)`}`, fix: good ? fx(good) : undefined, ref: cmd };
}

/* ---------- 值與工具 ---------- */
class Tuple extends Array {}
const tup = a => { const t = new Tuple(); for (const x of a) t.push(x); return t; };
class Dict {
  constructor() { this.m = new Map(); }
  key(k) { if (k instanceof Dict || (Array.isArray(k) && !(k instanceof Tuple))) throw new RT('這個東西不能當字典的名稱', '清單和字典會變動,所以不能拿來當名稱。', '改用數字、文字,或用小括號包起來的座標,例如 (x, y)。', 'dict'); return repr(k); }
  get(k) { const e = this.m.get(this.key(k)); return e ? e[1] : undefined; }
  set(k, v) { this.m.set(this.key(k), [k, v]); }
  has(k) { return this.m.has(this.key(k)); }
  del(k) { return this.m.delete(this.key(k)); }
  keys() { return [...this.m.values()].map(e => e[0]); }
  vals() { return [...this.m.values()].map(e => e[1]); }
  items() { return [...this.m.values()].map(e => tup(e)); }
}
class Fn { constructor(d, env, name) { this.d = d; this.env = env; this.name = name; } }
class Native { constructor(name, f, py) { this.name = name; this.f = f; this.py = py; } }
class RT extends Error { constructor(title, msg, hint, ref, extra) { super(title); this.rt = true; this.title = title; this.msg = msg; this.hint = hint; this.ref = ref; Object.assign(this, extra); } }

const num = x => { if (!Number.isFinite(x)) return x > 0 ? '無限大' : x < 0 ? '-無限大' : 'nan'; return String(Math.round(x * 1e10) / 1e10); };
function repr(v) { return typeof v === 'string' ? `'${v.replace(/\n/g, '\\n')}'` : str(v); }
function str(v, d = 0) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True'; if (v === false) return 'False';
  if (typeof v === 'number') return num(v);
  if (typeof v === 'string') return v;
  if (d > 4) return '…';
  const sub = x => typeof x === 'string' ? repr(x) : str(x, d + 1);
  if (v instanceof Tuple) return '(' + Array.from(v, sub).join(', ') + (v.length === 1 ? ',' : '') + ')';
  if (Array.isArray(v)) return '[' + v.map(sub).join(', ') + ']';
  if (v instanceof Dict) return '{' + v.items().map(e => sub(e[0]) + ': ' + sub(e[1])).join(', ') + '}';
  if (v instanceof Fn || v instanceof Native) return `<函式 ${v.name}>`;
  return v.name || String(v);
}
// C 系語言的顯示方式。print 出來的內容和變數面板都用它
const NIL = { c: 'NULL', cpp: 'nullptr', rs: 'None', js: 'null' };
function show(v, lang, d = 0, q = false) {
  if (!lang || lang === 'py') return q ? repr(v) : str(v);
  if (v === null || v === undefined) return NIL[lang];
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return q || d ? '"' + v.replace(/\n/g, '\\n') + '"' : v;
  if (typeof v === 'number' || d > 4) return d > 4 ? '…' : num(v);
  const sub = x => show(x, lang, d + 1, true), [a, b] = lang === 'c' || lang === 'cpp' ? '{}' : '[]';
  if (v instanceof Tuple) return (lang === 'rs' ? '(' : a) + Array.from(v, sub).join(', ') + (lang === 'rs' ? ')' : b);
  if (Array.isArray(v)) return a + v.map(sub).join(', ') + b;
  if (v instanceof Dict) return '{' + v.items().map(e => (lang === 'js' && typeof e[0] === 'string' ? e[0] : sub(e[0])) + ': ' + sub(e[1])).join(', ') + '}';
  return v instanceof Fn || v instanceof Native ? `<函式 ${v.name}>` : v.name || String(v);
}
// 給人看的簡短寫法,太長的清單只列前幾個
function peek(v, lang) {
  let t;
  if (lang && lang !== 'py') {
    if (Array.isArray(v) && v.length > 12) { const s = show(v.slice(0, 12), lang); t = s.slice(0, -1) + `, …共 ${v.length} 個` + s.slice(-1); } else t = show(v, lang, 0, true);
    return t.length > 160 ? t.slice(0, 160) + '…' : t;
  }
  if (Array.isArray(v) && v.length > 12) { const s = str(v instanceof Tuple ? v.slice(0, 12) : Array.from(v).slice(0, 12)); t = s.slice(0, -1) + `, …共 ${v.length} 個` + s.slice(-1); }
  else if (v instanceof Dict && v.m.size > 8) { const d = new Dict(); v.items().slice(0, 8).forEach(e => d.set(e[0], e[1])); t = str(d).slice(0, -1) + `, …共 ${v.m.size} 項}`; }
  else t = repr(v);
  return t.length > 160 ? t.slice(0, 160) + '…' : t;
}
const typeName = v => v === null || v === undefined ? 'None(空)' : typeof v === 'boolean' ? '真假值' : typeof v === 'number' ? '數字' : typeof v === 'string' ? '文字' : v instanceof Tuple ? '座標組' : Array.isArray(v) ? '清單' : v instanceof Dict ? '字典' : v instanceof Fn || v instanceof Native ? '函式' : v.kind === 'dir' ? '方向' : v.kind === 'crop' ? '作物' : '物件';
const truthy = v => !(v === null || v === undefined || v === false || v === 0 || v === '' || (Array.isArray(v) && !v.length) || (v instanceof Dict && !v.m.size));
const isNum = v => typeof v === 'number' || typeof v === 'boolean';
function eq(a, b) {
  if (isNum(a) && isNum(b)) return +a === +b;
  if (Array.isArray(a) && Array.isArray(b)) return (a instanceof Tuple) === (b instanceof Tuple) && a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (a instanceof Dict && b instanceof Dict) return a.m.size === b.m.size && a.items().every(e => b.has(e[0]) && eq(e[1], b.get(e[0])));
  return (a === undefined ? null : a) === (b === undefined ? null : b);
}
function cmp(a, b) {
  if (isNum(a) && isNum(b)) return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (Array.isArray(a) && Array.isArray(b)) { for (let i = 0; i < Math.min(a.length, b.length); i++) if (!eq(a[i], b[i])) return cmp(a[i], b[i]); return a.length - b.length; }
  const none = a === null || b === null || a === undefined || b === undefined;
  throw new RT(`不能比較「${typeName(a)}」和「${typeName(b)}」的大小`, none ? '其中一邊是 None,代表那裡沒有值。例如空地或還沒成熟時,measure() 會回傳 None。' : '只有同一種東西才能比大小。', none ? '先用 if can_harvest(): 確認成熟了,再比較大小。' : '檢查兩邊是不是都是數字。', 'compare');
}
function binop(op, a, b) {
  if (op.length > 1 && 't?js'.includes(op[op.length - 1])) { // 't:往 0 取整 '?:兩邊都是整數才取整 'j:JavaScript 的 +
    const k = op[op.length - 1], o = op.slice(0, -1);
    if (k === 'j') return typeof a === 'string' || typeof b === 'string' ? show(a, 'js') + show(b, 'js') : binop(o, a, b);
    if (!isNum(a) || !isNum(b)) return binop(o, a, b);
    if (+b === 0 && o === '%') return binop(o, a, b);
    if (o === '%') return +a % +b;
    const v = binop('/', a, b); return k === 't' || (Number.isInteger(+a) && Number.isInteger(+b)) ? Math.trunc(v) : v;
  }
  const tn = () => new RT(`「${typeName(a)}」和「${typeName(b)}」不能做「${op}」`, a === null || b === null ? '其中一邊是 None,代表沒有值。' : '兩邊的種類不同,無人機不知道怎麼算。', (typeof a === 'string' || typeof b === 'string') && op === '+' ? '要把數字接在文字後面,先用 str(數字) 轉成文字,或用 print("數量", n) 的寫法。' : '用 print 把兩邊印出來,看看是不是你想要的值。', 'math');
  if (isNum(a) && isNum(b)) {
    a = +a; b = +b;
    switch (op) {
      case '+': return a + b; case '-': return a - b; case '*': return a * b;
      case '**': return Math.pow(a, b);
    }
    if (b === 0) throw new RT('不能除以 0', '除法的右邊變成 0 了。', '除之前先用 if 確認右邊不是 0。', 'math');
    if (op === '/') return a / b;
    if (op === '//') return Math.floor(a / b);
    return a - b * Math.floor(a / b);
  }
  if (op === '+') {
    if (typeof a === 'string' && typeof b === 'string') return a + b;
    if (Array.isArray(a) && Array.isArray(b) && (a instanceof Tuple) === (b instanceof Tuple)) return a instanceof Tuple ? tup([...a, ...b]) : [...a, ...b];
  }
  if (op === '*' && (typeof a === 'string' || Array.isArray(a)) && isNum(b)) {
    const n = Math.max(0, Math.floor(+b)); if (n * a.length > 50000) throw new RT('東西太多了', '這樣會產生超過 50000 個項目。', '把數字改小。', 'list');
    if (typeof a === 'string') return a.repeat(n);
    const r = []; for (let i = 0; i < n; i++) r.push(...a); return a instanceof Tuple ? tup(r) : r;
  }
  if (op === '*' && isNum(a) && (typeof b === 'string' || Array.isArray(b))) return binop('*', b, a);
  throw tn();
}
function iter(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return Array.from(v);
  if (v instanceof Dict) return v.keys();
  throw new RT(`「${typeName(v)}」不能一個一個拿出來`, '這裡需要清單、文字或 range(…)。', typeof v === 'number' ? `想重複 ${num(v)} 次,用 range(${num(v)})。` : '檢查這個變數裡裝的是什麼。', 'for');
}
function contains(c, x) {
  if (typeof c === 'string') { if (typeof x !== 'string') throw new RT('文字裡只能找文字', '', '用 str(…) 轉成文字再找。', 'string'); return c.includes(x); }
  if (c instanceof Dict) return c.has(x);
  return iter(c).some(y => eq(x, y));
}
const needNum = (v, what) => { if (!isNum(v)) throw new RT(`${what} 需要數字`, `這裡收到的是「${typeName(v)}」。`, '檢查括號裡的值。', 'builtin'); return +v; };
function idx(o, i) {
  if (!isNum(i)) throw new RT('第幾個要用整數', `中括號裡收到的是「${typeName(i)}」。`, '例如 items[0] 是第一個。', 'list');
  i = +i;
  if (!Number.isInteger(i)) throw new RT('第幾個要用整數', `${num(i)} 不是整數。`, '用 // 做整數除法,就不會有小數。', 'list');
  const j = i < 0 ? i + o.length : i;
  if (j < 0 || j >= o.length) throw new RT('超出清單範圍', o.length ? `這裡有 ${o.length} 個東西,編號是 0 到 ${o.length - 1},沒有第 [${i}] 個。` : '這個清單是空的,什麼都拿不到。', '編號從 0 開始算。可以先用 len() 查有幾個。', 'list');
  return j;
}

/* ---------- Python 內建函式 ---------- */
const PY = {
  __proto__: null,
  print: { min: 0, max: 99, ex: 'print("你好")' },
  range: { min: 1, max: 3, ex: 'range(5)', f(a) {
    a = a.map(x => needNum(x, 'range')); let [s, e, st] = a.length === 1 ? [0, a[0], 1] : [a[0], a[1], a.length > 2 ? a[2] : 1];
    if (!a.every(Number.isInteger)) throw new RT('range 只接受整數', `收到了 ${a.map(num).join(', ')}。`, '用 // 做整數除法,或用 int(…) 去掉小數。', 'for');
    if (st === 0) throw new RT('range 的間隔不能是 0', '這樣永遠數不完。', '把第三個數字改成 1 或 -1。', 'for');
    const r = []; for (let i = s; st > 0 ? i < e : i > e; i += st) { r.push(i); if (r.length > 100000) throw new RT('range 太大了', '一次最多數 100000 個。', '想一直重複,用 while True:', 'for'); } return r; } },
  len: { min: 1, max: 1, ex: 'len(items)', f([v]) { if (v instanceof Dict) return v.m.size; if (typeof v === 'string' || Array.isArray(v)) return v.length; throw new RT(`「${typeName(v)}」沒有長度`, 'len 只能用在清單、文字或字典。', '檢查括號裡的變數。', 'builtin'); } },
  abs: { min: 1, max: 1, ex: 'abs(-3)', f: ([v]) => Math.abs(needNum(v, 'abs')) },
  min: { min: 1, max: 99, ex: 'min(3, 5)', key: true }, max: { min: 1, max: 99, ex: 'max(3, 5)', key: true },
  sorted: { min: 1, max: 1, ex: 'sorted(items)', key: true },
  sum: { min: 1, max: 1, ex: 'sum(items)', f: ([v]) => iter(v).reduce((a, b) => binop('+', a, b), 0) },
  int: { min: 1, max: 1, ex: 'int(3.7)', f([v]) { const n = typeof v === 'string' ? parseFloat(v) : needNum(v, 'int'); if (Number.isNaN(n)) throw new RT('這段文字不是數字', `「${v}」沒辦法轉成數字。`, '', 'builtin'); return Math.trunc(n); } },
  float: { min: 1, max: 1, ex: 'float("3.5")', f([v]) { const n = typeof v === 'string' ? parseFloat(v) : needNum(v, 'float'); if (Number.isNaN(n)) throw new RT('這段文字不是數字', `「${v}」沒辦法轉成數字。`, '', 'builtin'); return n; } },
  round: { min: 1, max: 2, ex: 'round(3.14159, 2)', f([v, d]) { const k = Math.pow(10, d || 0); return Math.round(needNum(v, 'round') * k) / k; } },
  str: { min: 1, max: 1, ex: 'str(5)', f: ([v]) => str(v) },
  bool: { min: 1, max: 1, ex: 'bool(1)', f: ([v]) => truthy(v) },
  list: { min: 0, max: 1, ex: 'list(range(5))', f: ([v]) => v === undefined ? [] : Array.from(iter(v)) },
  tuple: { min: 0, max: 1, ex: 'tuple([1, 2])', f: ([v]) => tup(v === undefined ? [] : iter(v)) },
  dict: { min: 0, max: 0, ex: 'dict()', f: () => new Dict() },
  reversed: { min: 1, max: 1, ex: 'reversed(items)', f: ([v]) => Array.from(iter(v)).reverse() },
  enumerate: { min: 1, max: 1, ex: 'enumerate(items)', f: ([v]) => Array.from(iter(v)).map((x, i) => tup([i, x])) },
  zip: { min: 2, max: 2, ex: 'zip(a, b)', f: ([a, b]) => { a = iter(a); b = iter(b); return Array.from(a).slice(0, b.length).map((x, i) => tup([x, b[i]])); } },
  random: { min: 0, max: 0, ex: 'random()', f: () => Math.random() },
  randint: { min: 2, max: 2, ex: 'randint(1, 6)', f: ([a, b]) => { a = needNum(a, 'randint'); b = needNum(b, 'randint'); return a + Math.floor(Math.random() * (b - a + 1)); } }
};

const METHODS = {
  list: {
    append: [1, 1, (o, [v]) => { if (o.length > 100000) throw new RT('清單太長了', '清單最多放 100000 個東西。', '檢查是不是忘了清空,可以寫 items = []。', 'list'); o.push(v); return null; }],
    pop: [0, 1, (o, [i]) => { if (!o.length) throw new RT('清單已經空了', 'pop() 會拿走一個東西,但裡面什麼都沒有。', '先用 if len(items) > 0: 檢查。', 'list'); return o.splice(i === undefined ? o.length - 1 : idx(o, i), 1)[0]; }],
    insert: [2, 2, (o, [i, v]) => { o.splice(needNum(i, 'insert'), 0, v); return null; }],
    remove: [1, 1, (o, [v]) => { const i = o.findIndex(x => eq(x, v)); if (i < 0) throw new RT('清單裡沒有這個東西', `找不到 ${repr(v)},所以無法移除。`, '先用 if x in items: 檢查。', 'list'); o.splice(i, 1); return null; }],
    index: [1, 1, (o, [v]) => { const i = o.findIndex(x => eq(x, v)); if (i < 0) throw new RT('清單裡沒有這個東西', `找不到 ${repr(v)}。`, '先用 if x in items: 檢查。', 'list'); return i; }],
    count: [1, 1, (o, [v]) => o.filter(x => eq(x, v)).length],
    reverse: [0, 0, o => { o.reverse(); return null; }], clear: [0, 0, o => { o.length = 0; return null; }],
    extend: [1, 1, (o, [v]) => { o.push(...iter(v)); return null; }], copy: [0, 0, o => o.slice()], sort: [0, 0, null]
  },
  dict: {
    get: [1, 2, (o, [k, d]) => o.has(k) ? o.get(k) : d === undefined ? null : d], keys: [0, 0, o => o.keys()], values: [0, 0, o => o.vals()], items: [0, 0, o => o.items()],
    pop: [1, 2, (o, [k, d]) => { const v = o.has(k) ? o.get(k) : d === undefined ? null : d; o.del(k); return v; }], clear: [0, 0, o => { o.m.clear(); return null; }]
  },
  str: {
    upper: [0, 0, o => o.toUpperCase()], lower: [0, 0, o => o.toLowerCase()], strip: [0, 0, o => o.trim()], split: [0, 1, (o, [s]) => s === undefined ? o.trim().split(/\s+/) : o.split(s)],
    join: [1, 1, (o, [v]) => iter(v).map(x => str(x)).join(o)], replace: [2, 2, (o, [a, b]) => o.split(a).join(b)], startswith: [1, 1, (o, [a]) => o.startsWith(a)], endswith: [1, 1, (o, [a]) => o.endsWith(a)]
  }
};

/* ---------- 執行 ---------- */
const BRK = { b: 1 }, CNT = { c: 1 };
const STEP = -1; // yield 這個值代表「即將執行新的一行」,逐步執行時會停在這裡
// 呼叫其他語言的內建方法:每個語言各有一張表,見 brace.js
const LANGM = { __proto__: null };
const deep = v => v instanceof Tuple ? tup(Array.from(v, deep)) : Array.isArray(v) ? v.map(deep) : v instanceof Dict ? (d => { v.items().forEach(e => d.set(e[0], deep(e[1]))); return d; })(new Dict()) : v;
const bare = n => n.replace(/#\d+$/, ''); // 內部名稱 x#2 → 使用者寫的 x
class Interp {
  // host.call(name, args, line) → {v, dur};host.print(text, line)
  constructor(prog, host, lib) { this.prog = prog; this.lang = prog.lang || 'py'; this.lex = this.lang !== 'py'; this.host = host; this.lib = lib; this.line = 1; this.depth = 0; this.g = { v: new Map(), up: null, locals: null }; }
  *run() {
    try { yield* this.body(this.prog.body, this.g); if (this.buf) { this.host.print(this.buf, this.line); this.buf = ''; } }
    catch (e) { throw this.wrap(e); }
  }
  /* 併發:派給另一台無人機的工作。和原本的程式共用外面的變數,但有自己的行號和呼叫深度 */
  fork(host, line) { const t = new Interp(this.prog, host, this.lib); t.g = this.g; t.line = line; return t; }
  *task(f, args, line) {
    try {
      if (f instanceof Fn) yield* this.invoke(f, args, {}, line); else { const r = this.host.call(f.name, args, line); if (r.dur) yield r.dur; }
      if (this.buf) { this.host.print(this.buf, this.line); this.buf = ''; }
    } catch (e) { if (e.rt && e.ref === 'def' && e.hint) e.hint = e.hint.replace(`寫成 ${f.name}(`, `寫成 spawn(${f.name}, `); throw this.wrap(e); }
  }
  wrap(e) {
    if (e.isLang) return e;
    if (e.rt) return new LangError({ kind: 'runtime', line: e.line || this.line, title: e.title, msg: e.msg, hint: e.hint, ref: e.ref, fix: e.fix });
    if (e instanceof RangeError) return new LangError({ kind: 'runtime', line: this.line, title: '函式呼叫自己太多次', msg: '函式一直呼叫自己,停不下來。', hint: '加上 if 讓它在某個情況下 return。', ref: 'def' });
    return new LangError({ kind: 'runtime', line: this.line, title: '這一行執行時出了問題', msg: String(e.message || e), hint: '把這行拆成幾個簡單的步驟試試。', ref: 'whatcan' });
  }
  // 逐步執行用:notes 是陣列時,記下這一步發生的事
  note(line, text, code) { if (this.notes) { this.notes.push({ line, text, code: !!code }); if (this.notes.length > 30) this.notes.shift(); } }
  // 目前看得到的變數(函式不列):[{scope: 函式名稱或 null, vars: [[名稱, 值的文字]]}],最裡層在前
  watch() {
    const out = [];
    for (let e = this.env || this.g; e; e = e.up) {
      const vars = [...e.v].filter(x => !(x[1] instanceof Fn || x[1] instanceof Native)).filter(x => x[0][0] !== '~').map(x => [bare(x[0]), peek(x[1], this.lang)]);
      out.push({ scope: e.def ? e.def.name : null, vars });
    }
    return out;
  }
  *body(list, env) {
    for (const s of list) {
      this.line = s.line; this.env = env; yield s.k === 'While' || s.hoist ? 0 : STEP; // while 在每一圈檢查條件前才停
      const r = yield* this.ex(s, env);
      if (r !== undefined) return r;
    }
  }
  *ex(s, env) {
    switch (s.k) {
      case 'Expr': this.alone = s.v; yield* this.ev(s.v, env); return; // alone:這個呼叫的結果沒有人用
      case 'Assign': { const v = yield* this.ev(s.v, env); for (const t of s.targets) yield* this.store(t, v, env); return; }
      case 'Aug': {
        if (s.target.k === 'Name') { const a = this.load(s.target, env), b = yield* this.ev(s.v, env); this.line = s.line; this.set(s.target.id, binop(s.op, a, b), env); return; }
        const o = yield* this.ev(s.target.o, env), i = yield* this.ev(s.target.i, env), b = yield* this.ev(s.v, env);
        this.setItem(o, i, binop(s.op, s.target.soft && o instanceof Dict && !o.has(i) ? (s.target.dflt === undefined ? null : s.target.dflt) : this.item(o, i), b)); return;
      }
      case 'If': { const ok = truthy(yield* this.ev(s.test, env)); this.note(s.line, ok ? '條件成立,執行縮排的部分' : '條件不成立,跳過縮排的部分'); return yield* this.body(ok ? s.body : s.orelse, env); }
      case 'While':
        while (true) {
          this.line = s.line; this.env = env; yield STEP;
          const ok = truthy(yield* this.ev(s.test, env)); this.note(s.line, ok ? '條件成立,再跑一圈' : '條件不成立,離開迴圈');
          if (!ok) return;
          const r = yield* this.body(s.body, env);
          if (r === BRK) return; if (r !== undefined && r !== CNT) return r;
        }
      case 'For': {
        const it = iter(yield* this.ev(s.iter, env));
        for (let i = 0; i < it.length; i++) {
          this.line = s.line; this.env = env; yield i ? STEP : 0;
          yield* this.store(s.target, it[i], env); this.note(s.line, `第 ${i + 1} 圈,共 ${it.length} 圈`);
          const r = yield* this.body(s.body, env);
          if (r === BRK) return; if (r !== undefined && r !== CNT) return r;
        }
        this.note(s.line, '迴圈跑完了'); return;
      }
      // ---- 以下幾種只有大括號語言會用到 ----
      case 'CFor': {
        if (s.init) { const r = yield* this.quiet(s.init, env); if (r !== undefined) return r; }
        for (let k = 0; ; k++) {
          if (k) { this.line = s.line; this.env = env; yield STEP; yield* this.quiet(s.update, env); }
          const ok = !s.test || truthy(yield* this.ev(s.test, env)); this.note(s.line, ok ? `條件成立,第 ${k + 1} 圈` : '條件不成立,離開迴圈'); if (!ok) return;
          const r = yield* this.body(s.body, env);
          if (r === BRK) return; if (r !== undefined && r !== CNT) return r;
        }
      }
      case 'DoWhile':
        while (true) {
          const r = yield* this.body(s.body, env);
          if (r === BRK) return; if (r !== undefined && r !== CNT) return r;
          this.line = s.tline; this.env = env; yield STEP;
          const ok = truthy(yield* this.ev(s.test, env)); this.note(s.tline, ok ? '條件成立,再跑一圈' : '條件不成立,離開迴圈'); if (!ok) return;
        }
      case 'Switch': { // 從符合的 case 開始往下跑,直到 break
        const v = yield* this.ev(s.v, env); let i = s.cases.findIndex(c => c.v && eq(c.v.v === undefined ? this.load(c.v, env) : c.v.v, v)); if (i < 0) i = s.cases.findIndex(c => !c.v);
        this.note(s.line, i < 0 ? '沒有符合的 case' : s.cases[i].v ? `符合第 ${s.cases[i].line} 行` : '都不符合,執行 default');
        if (i >= 0) for (; i < s.cases.length; i++) { const r = yield* this.body(s.cases[i].body, env); if (r === BRK) return; if (r !== undefined) return r; }
        return;
      }
      case 'Match': { const a = yield* this.arm(s, env); if (a) { this.note(s.line, `符合第 ${a.line} 行`); return yield* this.body(a.body, env); } return; }
      case 'Def': {
        const defs = []; for (const p of s.params) defs.push(p.def ? yield* this.ev(p.def, env) : undefined);
        const f = new Fn(s, env, s.name); f.defs = defs; this.set(s.name, f, env); return;
      }
      case 'Return': return { ret: s.v ? yield* this.ev(s.v, env) : null };
      case 'Break': return BRK;
      case 'Continue': return CNT;
      case 'Del': { const o = yield* this.ev(s.target.o, env), i = yield* this.ev(s.target.i, env); if (o instanceof Dict) { if (!o.del(i)) throw this.noKey(i); } else o.splice(idx(o, i), 1); return; }
    }
  }
  *quiet(list, env) { for (const s of list) { const r = yield* this.ex(s, env); if (r !== undefined) return r; } }
  *arm(s, env) {
    const v = yield* this.ev(s.v, env);
    for (const a of s.arms) for (const p of a.pats) {
      if (p.any) { if (p.bind) this.set(p.bind, v, env); return a; }
      if (p.lo) { const lo = yield* this.ev(p.lo, env), hi = yield* this.ev(p.hi, env); if (isNum(v) && v >= lo && (p.inc ? v <= hi : v < hi)) return a; }
      else if (p.some ? v !== null && v !== undefined : eq(v, yield* this.ev(p.v, env))) { if (p.bind) this.set(p.bind, v, env); return a; }
    }
    return null;
  }
  set(n, v, env) {
    if (this.lex) { for (let e = env; e.up; e = e.up) if (e.locals.has(n)) return void e.v.set(n, v); return void this.g.v.set(n, v); } // 大括號語言:往外找到宣告它的那一層
    if (env.locals && !env.locals.has(n)) this.g.v.set(n, v); else env.v.set(n, v); }
  load(n, env) {
    for (let e = env; e; e = e.up) {
      if (e.v.has(n.id)) return e.v.get(n.id);
      if (e.locals && e.locals.has(n.id)) {
        if (!this.lex && this.g.v.has(n.id) && e.def) throw new RT(`函式裡看不到外面的「${n.id}」`, `因為函式裡有對 ${n.id} 設定值,它會被當成函式自己的新變數,但現在還沒有值。`, `在函式的第一行加上 global ${n.id},表示要用外面那個。`, 'global', { line: n.line, fix: { type: 'insert', line: e.def.line + 1, text: this.bodyIndent(e.def) + 'global ' + n.id } });
        break;
      }
    }
    const f = this.lib.funcs[n.id]; if (f) return new Native(n.id, f, false);
    const c = this.lib.consts[n.id]; if (c) return c.value;
    if (Object.prototype.hasOwnProperty.call(PY, n.id)) return new Native(n.id, PY[n.id], true);
    const nm = bare(n.id); throw new RT(`「${nm}」還沒有值`, '執行到這一行時,這個變數還沒被設定過。', `在使用之前先寫 ${nm} = 0(或其他起始值)。`, 'variable', { line: n.line });
  }
  bodyIndent(d) { return ' '.repeat(d.body[0].col || d.col + 4); }
  *store(t, v, env) {
    if (t.k === 'Name') return this.set(t.id, v, env);
    if (t.k === 'Index') { const o = yield* this.ev(t.o, env), i = yield* this.ev(t.i, env); return this.setItem(o, i, v); }
    const a = iter(v);
    if (a.length !== t.els.length) throw new RT('數量對不上', `左邊有 ${t.els.length} 個變數,右邊卻有 ${a.length} 個值。`, '讓兩邊的數量一樣。', 'variable');
    for (let i = 0; i < a.length; i++) yield* this.store(t.els[i], a[i], env);
  }
  noKey(i) { return new RT(`字典裡沒有 ${repr(i)}`, '要拿的名稱不存在。', '先用 if key in data: 檢查,或用 .get(key, 0)。', 'dict'); }
  item(o, i) {
    if (o instanceof Dict) { if (!o.has(i)) throw this.noKey(i); return o.get(i); }
    if (typeof o === 'string' || Array.isArray(o)) return o[idx(o, i)];
    throw new RT(`「${typeName(o)}」不能用中括號`, '只有清單、文字和字典可以用 [ ] 拿東西。', o instanceof Fn || o instanceof Native ? '呼叫函式要用小括號 ( )。' : '檢查這個變數裡裝的是什麼。', 'list');
  }
  setItem(o, i, v) {
    if (o instanceof Dict) return o.set(i, v);
    if (o instanceof Tuple) throw new RT('座標組不能修改', '用小括號建立的 (a, b) 建好後就固定了。', '改用中括號 [a, b] 建立清單。', 'list');
    if (Array.isArray(o)) { o[idx(o, i)] = v; return; }
    throw new RT(`「${typeName(o)}」不能修改其中一項`, '只有清單和字典可以用 [ ] = 修改。', '', 'list');
  }
  *ev(n, env) {
    switch (n.k) {
      case 'Num': case 'Str': case 'Const': return n.v;
      case 'Name': return this.load(n, env);
      case 'FStr': { let s = ''; for (const p of n.parts) { if (typeof p === 'string') s += p; else { const v = yield* this.ev(p.e, env), m = p.fmt && /^\.(\d+)f$/.exec(p.fmt); s += m && isNum(v) ? (+v).toFixed(+m[1]) : p.bit && typeof v === 'boolean' ? (v ? '1' : '0') : this.lex ? show(v, this.lang, 0, !!p.dbg) : str(v); } } return s; }
      case 'List': { const r = []; for (const e of n.els) r.push(yield* this.ev(e, env)); return r; }
      case 'Tuple': { const r = []; for (const e of n.els) r.push(yield* this.ev(e, env)); return tup(r); }
      case 'Dict': { const d = new Dict(); for (let i = 0; i < n.ks.length; i++) { const k = yield* this.ev(n.ks[i], env); d.set(k, yield* this.ev(n.vs[i], env)); } return d; }
      case 'Bool': { const a = yield* this.ev(n.a, env); return (n.op === 'and') === truthy(a) ? yield* this.ev(n.b, env) : a; }
      case 'Not': return !truthy(yield* this.ev(n.v, env));
      case 'Neg': { const v = needNum(yield* this.ev(n.v, env), '負號'); return n.neg ? -v : v; }
      case 'Bin': { const a = yield* this.ev(n.a, env), b = yield* this.ev(n.b, env); this.line = n.line; return binop(n.op, a, b); }
      case 'Compare': {
        let a = yield* this.ev(n.a, env);
        for (let i = 0; i < n.ops.length; i++) {
          const b = yield* this.ev(n.rs[i], env), o = n.ops[i]; this.line = n.line;
          const r = o === '==' ? eq(a, b) : o === '!=' ? !eq(a, b) : o === 'in' ? contains(b, a) : o === 'not in' ? !contains(b, a) : o === '<' ? cmp(a, b) < 0 : o === '>' ? cmp(a, b) > 0 : o === '<=' ? cmp(a, b) <= 0 : cmp(a, b) >= 0;
          if (!r) return false; a = b;
        }
        return true;
      }
      case 'IfExp': return yield* this.ev(truthy(yield* this.ev(n.test, env)) ? n.a : n.b, env);
      case 'Index': { const o = yield* this.ev(n.o, env), i = yield* this.ev(n.i, env); this.line = n.line; return this.item(o, i); }
      case 'Slice': {
        const o = yield* this.ev(n.o, env), g = function* (x, me) { return x ? needNum(yield* me.ev(x, env), '切片') : null; };
        if (typeof o !== 'string' && !Array.isArray(o)) throw new RT(`「${typeName(o)}」不能切片`, '', '只有清單和文字可以用 [a:b]。', 'list');
        const L = o.length, st = (yield* g(n.s, this)) || 1; let a = yield* g(n.i, this), b = yield* g(n.b, this);
        const fx = (x, d) => x === null ? d : x < 0 ? Math.max(st > 0 ? 0 : -1, x + L) : Math.min(x, st > 0 ? L : L - 1);
        a = fx(a, st > 0 ? 0 : L - 1); b = fx(b, st > 0 ? L : -1);
        const r = []; for (let i = a; st > 0 ? i < b : i > b; i += st) r.push(o[i]);
        return typeof o === 'string' ? r.join('') : o instanceof Tuple ? tup(r) : r;
      }
      case 'Comp': { const it = iter(yield* this.ev(n.iter, env)), r = []; for (const x of Array.from(it)) { yield 0; yield* this.store(n.target, x, env); if (!n.test || truthy(yield* this.ev(n.test, env))) r.push(yield* this.ev(n.el, env)); } return r; }
      case 'Copy': return deep(yield* this.ev(n.v, env));
      case 'Cast': { const v = yield* this.ev(n.v, env); return v === null || v === undefined ? null : n.to === 'bool' ? truthy(v) : !isNum(v) ? PY[n.to === 'int' ? 'int' : 'float'].f([v]) : n.to === 'int' ? Math.trunc(+v) : +v; }
      case 'Incr': { const o = n.target.k === 'Name' ? null : yield* this.ev(n.target.o, env), i = o && (yield* this.ev(n.target.i, env)), a = o ? this.item(o, i) : this.load(n.target, env), b = binop('+', a, n.d); if (o) this.setItem(o, i, b); else this.set(n.target.id, b, env); return n.post ? a : b; }
      case 'Arr': { const ds = []; for (const d of n.dims) { const k = yield* this.ev(d, env); if (!Number.isInteger(k) || k < 0 || k > 100000) throw new RT('陣列的大小要是 0 以上的整數', `收到的是 ${show(k, this.lang)}。`, '', 'list'); ds.push(k); } const mk = k => Array.from({ length: ds[k] }, () => k + 1 < ds.length ? mk(k + 1) : n.zero); const a = mk(0), put = (x, y) => y.forEach((v, i) => { if (i >= x.length) throw new RT('放太多東西到陣列裡', `陣列只有 ${x.length} 格,卻給了 ${y.length} 個值。`, '把中括號裡的數字改大。', 'list'); if (Array.isArray(v) && Array.isArray(x[i]) && !(v instanceof Tuple)) put(x[i], v); else x[i] = v; }); if (n.init) put(a, yield* this.ev(n.init, env)); return a; }
      case 'SizeOf': { const c = v => Array.isArray(v) ? v.reduce((a, x) => a + c(x), 0) : 1; return c(yield* this.ev(n.v, env)); }
      case 'MatchX': { const a = yield* this.arm(n, env); if (!a) throw new RT('沒有符合的情況', '', '加上 _ 處理其他所有情況。', 'switch'); return yield* this.ev(a.x, env); }
      case 'Soft': { const o = yield* this.ev(n.o, env), i = yield* this.ev(n.i, env); this.line = n.line; if (!(o instanceof Dict)) return this.item(o, i); if (!o.has(i)) { if (n.dflt === undefined) return null; o.set(i, n.dflt); } return o.get(i); }
      case 'Py': return new Native(n.name, n.nf || PY[n.name], true);
      case 'Swap': { const a = yield* this.ev(n.a, env), b = yield* this.ev(n.b, env); yield* this.store(n.a, b, env); yield* this.store(n.b, a, env); return null; }
      case 'Fill': { const v = yield* this.ev(n.v, env), k = yield* this.ev(n.n, env); if (!Number.isInteger(k) || k < 0 || k > 100000) throw new RT('清單的大小要是 0 以上的整數', `收到的是 ${show(k, this.lang)}。`, '', 'list'); return Array.from({ length: k }, () => deep(v)); }
      case 'FnExpr': { const f = new Fn(n.d, env, n.d.name); f.defs = n.d.params.map(() => undefined); return f; }
      case 'Lambda': { const f = new Fn(n, env, 'lambda'); f.defs = n.params.map(() => undefined); return f; }
      case 'Attr': throw new RT(`「.${n.name}」後面少了括號`, '', `寫成 .${n.name}()`, 'list', { line: n.line });
      case 'Call': return yield* this.call(n, env);
    }
  }
  *call(n, env) {
    if (n.f.k === 'Attr') {
      const o = yield* this.ev(n.f.o, env), args = []; for (const a of n.args) args.push(yield* this.ev(a, env));
      this.line = n.line;
      if (this.lex) {
        const T = LANGM[this.lang], tb = typeof o === 'string' ? T.str : o instanceof Dict ? T.dict : Array.isArray(o) ? T.list : T.num, m = tb[n.f.name];
        if (!m) throw new RT(`「${typeName(o)}」沒有 .${n.f.name}()`, o === null ? '這裡的值是 None,代表沒有東西。' : '', (x => x ? `你是不是想寫 .${x}()?` : '到圖鑑查看這種資料可以用哪些動作。')(near(n.f.name, Object.keys(tb))), 'list');
        if (args.length < m[0] || args.length > m[1]) throw new RT(`.${n.f.name}() 的資料數量不對`, `需要 ${m[0] === m[1] ? m[0] : m[0] + ' 到 ' + m[1]} 個,這裡給了 ${args.length} 個。`, '', 'list');
        yield 0; const r = m[2](o, args, this, n.line); return r && typeof r.next === 'function' ? yield* r : r === undefined ? null : r;
      }
      const tbl = typeof o === 'string' ? METHODS.str : o instanceof Dict ? METHODS.dict : Array.isArray(o) ? METHODS.list : null;
      const m = tbl && Object.prototype.hasOwnProperty.call(tbl, n.f.name) && tbl[n.f.name];
      if (!m) { const s = tbl && (({ push: 'append', add: 'append', length: 'len' })[n.f.name] || near(n.f.name, Object.keys(tbl))); throw new RT(`「${typeName(o)}」沒有 .${n.f.name}()`, '', s === 'len' ? '要知道有幾個,用 len(變數)。' : s ? `你是不是想寫 .${s}()?` : '到圖鑑查看這種資料可以用哪些動作。', 'list'); }
      if (args.length < m[0] || args.length > m[1]) throw new RT(`.${n.f.name}() 的資料數量不對`, `需要 ${m[0] === m[1] ? m[0] : m[0] + ' 到 ' + m[1]} 個,這裡給了 ${args.length} 個。`, '', 'list');
      if (n.f.name === 'sort') { const r = yield* this.sort(o, n, env); o.length = 0; o.push(...r); return null; }
      if (o instanceof Tuple && !['index', 'count'].includes(n.f.name)) throw new RT('座標組不能修改', '用小括號建立的 (a, b) 建好後就固定了。', '改用中括號 [ ] 建立清單。', 'list');
      yield 0; return m[2](o, args);
    }
    const f = yield* this.ev(n.f, env), args = []; for (const a of n.args) args.push(yield* this.ev(a, env));
    this.line = n.line;
    if (f instanceof Native) {
      yield 0;
      if (!f.py) {
        const r = this.host.call(f.name, args, n.line, this.alone === n);
        if (r.v !== undefined) this.note(n.line, `${f.name}(${args.map(x => x instanceof Fn || x instanceof Native ? x.name : peek(x, this.lang)).join(', ')}) ➜ ${peek(r.v, this.lang)}`, true);
        if (r.dur) yield r.dur;
        while (r.until && !r.until()) yield .05; // 等其他無人機
        return r.v === undefined ? null : r.v;
      }
      if (f.name === 'print' && n.more) { this.buf = (this.buf || '') + args.map(a => show(a, this.lang)).join(' '); if (this.buf.length < 400) return null; const b = this.buf; this.buf = ''; return this.host.print(b, n.line), null; } // 沒有換行:先留著,和下一次一起印
      if (f.name === 'print') { const d = this.host.print((this.buf || '') + args.map(a => show(a, this.lang)).join(' '), n.line); this.buf = ''; if (d) yield d; return null; }
      if (args.length < f.f.min || args.length > f.f.max) throw new RT(`${f.name} 的資料數量不對`, '', `例如 ${f.f.ex}`, 'builtin');
      if (f.name === 'str') return show(args[0], this.lang);
      if (f.name === 'sorted') return yield* this.sort(iter(args[0]), n, env);
      if (f.f.key) {
        const l = args.length === 1 ? iter(args[0]) : args;
        if (!l.length) throw new RT(`${f.name} 裡面是空的`, '沒有東西可以比較。', '先用 len() 確認清單裡有東西。', 'builtin');
        const s = yield* this.sort(l, n, env, f.name === 'max'); return s[0];
      }
      return f.f.f(args);
    }
    if (!(f instanceof Fn)) throw new RT(`「${typeName(f)}」不能當指令執行`, `${n.f.id ? n.f.id + ' 是一個值,不是函式。' : '只有函式後面可以加 ( )。'}`, n.f.id && PY[n.f.id] ? `你可能把 ${n.f.id} 拿去當變數名稱了,換一個名字。` : '檢查名字是不是和變數重複了。', 'def');
    const kw = {}; for (const [k, e] of n.kw) kw[k] = yield* this.ev(e, env);
    return yield* this.invoke(f, args, kw, n.line);
  }
  *sort(l, n, env, desc) {
    let key = null; l = Array.from(l);
    for (const [k, e] of n.kw) { const v = yield* this.ev(e, env); if (k === 'key') key = v; else if (k === 'reverse') desc = truthy(v); else throw new RT(`不認得「${k}」`, '', '可以用的是 key 和 reverse。', 'list'); }
    const ks = []; for (const x of l) { yield 0; ks.push(key ? (key instanceof Fn ? yield* this.invoke(key, [x], {}, n.line) : PY[key.name] && PY[key.name].f ? PY[key.name].f([x]) : x) : x); }
    this.line = n.line;
    return l.map((x, i) => i).sort((a, b) => (desc ? cmp(ks[b], ks[a]) : cmp(ks[a], ks[b])) || a - b).map(i => l[i]);
  }
  *invoke(f, args, kw, line) {
    const d = f.d, ps = d.params, env = { v: new Map(), up: f.env === this.g ? this.g : f.env, locals: d.locals, def: d.k === 'Def' ? d : null };
    if (args.length > ps.length) throw new RT(`${f.name} 收到太多資料`, `它只有 ${ps.length} 個參數,這裡給了 ${args.length} 個。`, `檢查第 ${d.line} 行的 def ${f.name}(${ps.map(p => p.name).join(', ')})`, 'def');
    ps.forEach((p, i) => {
      const v = i < args.length ? args[i] : Object.prototype.hasOwnProperty.call(kw, p.name) ? kw[p.name] : f.defs[i];
      if (v === undefined) throw new RT(`${f.name} 少了參數「${bare(p.name)}」`, `它需要 ${ps.length} 個資料:${ps.map(p => p.name).join(', ')}。`, `寫成 ${f.name}(${ps.map(p => p.name).join(', ')}),並放入實際的值。`, 'def');
      env.v.set(p.name, p.copy ? deep(v) : v);
    });
    if (this.lex) for (const p of ps) if (p.pat) yield* this.store(p.pat, env.v.get(p.name), env);
    for (const k of Object.keys(kw)) if (!ps.some(p => p.name === k)) throw new RT(`${f.name} 沒有參數「${k}」`, '', '檢查參數名稱有沒有拼錯。', 'def');
    if (++this.depth > 100) { this.depth = 0; throw new RT('函式呼叫自己太多次', '函式一直呼叫自己,停不下來。', '加上 if 讓它在某個情況下 return;想一直重複請用 while True:', 'def'); }
    let r;
    if (d.k === 'Lambda') r = { ret: yield* this.ev(d.v, env) };
    else r = yield* this.body(d.body, env);
    this.depth--; this.line = line;
    const v = r && r.ret !== undefined ? r.ret : null;
    if (d.k === 'Def') this.note(line, `${f.name}(${args.map(x => peek(x, this.lang)).join(', ')}) ` + (v === null ? '執行完了' : '➜ ' + peek(v, this.lang)), v !== null);
    return v;
  }
}

function compile(src, lib, raw) {
  try { const p = new Parser(src.replace(/\r\n?/g, '\n'), lib); p.raw = raw; return { prog: p.program(), error: null }; }
  catch (e) { if (e.isLang) return { prog: null, error: e }; throw e; }
}
function applyFix(src, fix) {
  const l = src.split('\n');
  if (fix.type === 'insert') l.splice(fix.line - 1, 0, fix.text); else l[fix.line - 1] = fix.text;
  return l.join('\n');
}
const inner = { spawnCall, PY, Dict, Tuple, tup, Fn, Native, LANGM, eq, cmp, iter, contains, idx, binop, deep, show, truthy, isNum, needNum, FW, isFW, toHalf, halfwidth, lev, ins, rep, indentOf, NAME_ALIAS };
const api = { STEP, inner, show, peek, compile, applyFix, Interp, LangError, RT, KEYWORDS, PYNAMES: Object.keys(PY), str, typeName, near };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lang = api;
})(typeof self !== 'undefined' ? self : this);
