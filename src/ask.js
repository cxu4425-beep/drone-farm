/* 用說的寫程式。understand() 在裝置上聽懂常見的要求,不用網路;有雲端 AI 時,talk() 把問題交給它。
   不管程式是誰寫的,都先編譯、在農場的複本裡試跑,沒有錯才交給玩家。不碰畫面,可以在 Node 裡單獨測試。 */
(function (root) {
'use strict';
const node = typeof module !== 'undefined' && module.exports;
const { Game, CROPS, UPS, UP, ITEMS, SIZES } = node ? require('./game.js') : root.Core, { build, crew } = node ? require('./recipe.js') : root.Recipe, Langs = node ? require('./langs.js') : root.Langs, Blocks = node ? require('./blocks.js') : root.Blocks;
const ZH = id => CROPS[id].zh, NAME = id => CROPS[id].name, ind = (s, n = 1) => s.split('\n').map(l => l ? '    '.repeat(n) + l : l).join('\n');

/* ---------- 聽懂常見的要求 ---------- */
const WORDS = [['sweet', /番薯|蕃薯|地瓜|甘薯|紅薯/], ['rice', /稻米|水稻|稻子|稻田|稻|白米|米/], ['pine', /鳳梨|菠蘿|旺來/], ['tea', /茶葉|茶樹|茶/], ['grass', /牧草|青草|草地|草/]];
const DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }, UNIT = { 十: 10, 百: 100, 千: 1000, 萬: 10000 };
function zhNum(s) { // 一百二十 → 120
  let total = 0, part = 0, d = 0; for (const c of s) { if (c in DIGIT) d = DIGIT[c]; else if (c === '萬') { total = (total + part + d) * 10000 || 10000; part = d = 0; } else { part += (d || 1) * UNIT[c]; d = 0; } } return total + part + d;
}
const tidy = s => String(s).replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\s,。、!?;:~「」]+/g, ' ').replace(/(\d+(?:\.\d+)?)\s*萬/g, (m, n) => n * 10000).replace(/(\d+(?:\.\d+)?)\s*千/g, (m, n) => n * 1000)
  .replace(/[一二兩三四五六七八九十百千萬零〇]+(?=\s*(?:個|份|顆|株|台|格|次|排|行|列|斤|秒|分|左右|以上|稻|牧|番|地瓜|鳳|茶|草))/g, m => zhNum(m)).trim();
const cropsIn = s => { const r = []; for (const [id, re] of WORDS) { const g = new RegExp(re.source, 'g'); let m; while ((m = g.exec(s))) if (!r.some(x => m.index >= x.at && m.index < x.end)) r.push({ id, at: m.index, end: m.index + m[0].length }); } return r.sort((a, b) => a.at - b.at); };
const uniq = a => a.filter((x, i) => a.indexOf(x) === i);

// 種某些作物要留多少材料,不然會用光
function keeps(S, crops) {
  const n = S.grid.length * S.grid.length, keep = {}; const add = id => { for (const m in CROPS[id].cost) { keep[m] = Math.max(keep[m] || 0, Math.max(20, Math.ceil(n * CROPS[id].cost[m] * .6 / 10) * 10)); if (m !== 'grass') add(m); } };
  crops.forEach(add); return ITEMS.filter(k => keep[k]).map(k => [k, keep[k]]);
}
// 哪一格種什麼。回傳一段決定 crop 的程式,和一句說明
function zones(s, list) {
  const [a, b] = list, pick = (c, x, y) => `crop = ${NAME(y)}\nif ${c}:\n    crop = ${NAME(x)}`,
    first = re => { // 和「左邊」寫在同一句裡的作物;同一句沒有,才找後面的
      const m = re.exec(s); if (!m) return null; const a = s.lastIndexOf(' ', m.index) + 1, b = (s + ' ').indexOf(' ', m.index), l = cropsIn(s).filter(c => list.includes(c.id)), here = l.filter(c => c.at >= a && c.at < b), near = here.find(c => c.end <= m.index && /^(?:都|就|要)?(?:種|放|長)?在最?$/.test(s.slice(c.end, m.index))) || here.find(c => c.at >= m.index) || here.filter(c => c.at < m.index).pop() || l.find(c => c.at >= m.index); return near ? near.id : null;
    }, rest = x => list.find(y => y !== x);
  if (/棋盤|交錯|間隔|一格.{0,3}一格/.test(s)) return [pick('(get_x() + get_y()) % 2 == 0', a, b), `像棋盤一樣,${ZH(a)}和${ZH(b)}交錯種。`];
  let l = first(/左/), r = first(/右/); if (l || r) { l = l || rest(r); r = r && r !== l ? r : rest(l); return [pick('get_x() < get_size() // 2', l, r), `左半邊種${ZH(l)},右半邊種${ZH(r)}。`]; }
  let u = first(/上半|上面|北/), d = first(/下半|下面|南/); if (u || d) { d = d || rest(u); u = u && u !== d ? u : rest(d); return [pick('get_y() < get_size() // 2', d, u), `下半邊種${ZH(d)},上半邊種${ZH(u)}。`]; }
  const m = /(?:第|前|留|其中)?\s*(\d+)\s*(?:直)?(?:排|行|列)/.exec(s); if (m) { const k = Math.max(1, +m[1]), one = /第\s*\d/.test(m[0]), f = first(new RegExp(m[0].trim())) || a; return [pick(one ? `get_x() == ${k - 1}` : `get_x() < ${k}`, f, rest(f)), `${one ? `第 ${k} 直排` : `前 ${k} 直排`}種${ZH(f)},其他種${ZH(rest(f))}。`]; }
  if (list.length === 2) return [pick('get_x() < get_size() // 2', a, b), `一半種${ZH(a)},一半種${ZH(b)}。`];
  return [`crop = ${NAME(a)}\n` + list.slice(1).map((c, i) => `if get_x() % ${list.length} == ${i + 1}:\n    crop = ${NAME(c)}`).join('\n'), `一排一排輪流種${list.map(ZH).join('、')}。`];
}

/* 回傳 { src, say: [說明] }、{ need: 升級 id, say }、{ goal: 升級 id } 或 null(聽不懂) */
function understand(text, S, free = 0) {
  const s = tidy(text), U = S.up, has = re => re.test(s), say = [], found = cropsIn(s), no = /(?:不要|不用|不種|別種|除了|不想)[^ ]{0,4}$/;
  const list = uniq(found.filter(c => !no.test(s.slice(0, c.at))).map(c => c.id)), team = !/(?:一台|1 ?台|單獨|只用一)/.test(s) && (has(/(?:全部|所有|整隊|大家|一起|同時|每台|多台|\d+ ?台|分工|合作|派|幫手).{0,8}(?:無人機|台|做|種|收|工作|採)?|無人機.{0,4}(?:一起|同時|分工|合作)/) && has(/無人機|台|整隊|分工|合作|幫手|同時|大家|一起/));
  const lock = id => ({ need: id, say: [`${CROPS[id] ? ZH(id) : UP[id].name}還沒解鎖。先到升級頁面購買「${UP[id].name}」。`] });
  // 想買升級:交給原本的顧問去算
  if (has(/升級|解鎖|買|湊齊|存錢/) || has(/最賺|賺最多|最有效率|最快.{0,4}(?:賺|變強)|該做什麼|要做什麼/)) { const u = UPS.filter(u => s.includes(u.name)).sort((a, b) => b.name.length - a.name.length)[0] || UPS.find(u => ({ speed: /馬達|速度/, fleet: /機隊|無人機/, field: /農田|擴建|田.{0,2}大/, water: /灌溉|澆水/, soil: /堆肥|肥料/, solar: /太陽能|充電|離開/, fest: /豐年祭/ }[u.id] || /^$/).test(s)) || list.length && UP[U[list[0]] || list[0] === 'grass' ? 'y_' + list[0] : list[0]]; return { goal: u ? u.id : null, say: [u ? `目標是「${u.name}」。` : '找出現在最划算的做法。'] }; }
  const once = has(/一次就好|只.{0,3}一次|一圈就|跑一次|只要一圈/), sweep = b => `for i in range(get_size()):\n    for k in range(get_size()):\n${ind(b, 2)}\n        move(Up)\n    move(Right)`, forever = b => once ? b : `while True:\n${ind(b)}`;
  const only = !has(/種|播/) && has(/收|採|割|巡|走遍|飛遍|繞/) && (has(/只|現有|成熟的/) || list.every(c => c === 'grass')); // 只說收成,沒有說要種
  // 飛到某一格
  const at = /\(?\s*(\d+)\s*[ ,]\s*(\d+)\s*\)?/.exec(String(text).replace(/[\uff08\uff09\uff0c]/g, c => ({ '\uff08': '(', '\uff09': ')', '\uff0c': ',' }[c]))); if (has(/飛到|去到|移動到|走到|前往/) && at) { const n = S.grid.length, [x, y] = [+at[1], +at[2]]; if (x >= n || y >= n) return { say: [`農田現在是 ${n} × ${n},座標最大到 ${n - 1}。`] }; return { src: `while get_x() != ${x}:\n    move(Right)\nwhile get_y() != ${y}:\n    move(Up)${has(/收|採/) ? '\nif can_harvest():\n    harvest()' : ''}`, say: [`飛到 x = ${x}、y = ${y}${has(/收|採/) ? ',成熟的話就採收' : ''}。`] }; }
  // 數一數、印出來
  if (has(/幾株|幾個成熟|數一數|有多少|剩多少|庫存|倉庫/) && !has(/種|直到|收到|收滿/)) { if (has(/倉庫|庫存|剩|有多少/) && !has(/成熟/)) { const l = list.length ? list : ITEMS.filter(c => c === 'grass' || U[c]); return { src: l.map(c => `print("${ZH(c)}", get_item(${NAME(c)}))`).join('\n'), say: [`在紀錄裡列出${l.map(ZH).join('、')}的庫存。`] }; } return { src: `n = 0\n${sweep('if can_harvest():\n    n += 1')}\nprint("成熟的有", n)`, say: ['飛過每一格,數出有幾株成熟的作物。'] }; }
  if (!list.length && !only && !has(/澆水|灌溉|種田|農場|自動|工作/)) return null;
  for (const c of list) if (c !== 'grass' && !U[c]) return lock(c);
  const water = has(/澆|灌溉|水/) && !has(/不.{0,2}澆|不用水|水稻/) || has(/水稻.*澆|澆.*水稻/); if (water && !U.water) return lock('water');
  // 收滿多少就停
  const num = /(\d+)\s*(?:個|份|顆|株|斤)?/g, stop = has(/直到|為止|收滿|收到|湊到|存到|達到|就停|停下|夠了|要有|[收種採](?:集|收|成|割)?\s*\d+\s*(?:個|份|顆|株|斤)/); let until = null, m; while (stop && (m = num.exec(s))) { if (/^\s*(?:台|排|行|列|次|格|秒|分)/.test(s.slice(num.lastIndex))) continue; const n = +m[1], c = found.slice().sort((a, b) => Math.abs(a.at - m.index) - Math.abs(b.at - m.index))[0]; if (n > 0) { const k = c ? c.id : 'grass', now = S.items[k], add = has(/[收種採](?:集|收|成|割|到|滿)?\s*\d/); until = [k, add ? now + n : n, add ? n : 0]; if (!add && now >= n) return { say: [`倉庫裡的${ZH(k)}已經有 ${now} 份,超過 ${n} 份了。`] }; break; } }
  const go = until ? `while get_item(${NAME(until[0])}) < ${until[1]}:` : 'while True:';
  let src;
  if (only) {
    const c = list.length ? list : null, cond = c ? c.map(x => `get_crop() == ${NAME(x)}`).join(' or ') : '', big = U.sweet && has(/最大/) ? ' and (get_crop() != SweetPotato or measure() == 5)' : '', test = `if can_harvest()${c ? ` and ${c.length > 1 ? `(${cond})` : cond}` : ''}${big}:\n    harvest()`, wet = water ? '\nif get_water() < 0.5:\n    water()' : '';
    say.push(`飛過每一格,${c ? c.map(ZH).join('和') : '作物'}成熟了就採收。`); src = once ? sweep(test + wet) : `${go}\n    for i in range(get_size()):\n${ind(test + wet, 2)}\n        move(Up)\n    move(Right)`;
  } else {
    const L = list.length ? list : [ITEMS.filter(c => c === 'grass' || U[c]).pop()], main = L[L.length - 1], o = { up: U, water, main: L[0], keep: keeps(S, L).filter(k => !(L.length === 1 && k[0] === L[0])), until };
    const batch = L.length === 1 && (L[0] === 'tea' || L[0] === 'pine') && !until && has(/連擊|加成|滿額|最多|加倍|香/); if (L.length > 1) { const [z, t] = zones(s, L); o.zone = z; o.sweet = L.includes('sweet'); say.push(t); o.main = L.find(c => c !== 'grass') || 'grass'; } else say.push(L[0] === 'grass' ? '整片種牧草。' : `整片種${ZH(L[0])}。`);
    if (batch) { o.style = 'batch'; say.push(L[0] === 'tea' ? '全部成熟後,從香氣 9 採到 1,連擊不會中斷。' : '全部成熟後跳著採,鄰居加成最高。'); }
    if (L.includes('sweet')) { o.big = !has(/馬上|立刻|成熟就|不用等|小/); say.push(o.big ? '番薯等長到最大才採收。' : '番薯一成熟就採收。'); } if (o.keep.length && main) say.push(`種子材料不夠時,先種${o.keep.map(k => ZH(k[0])).join('和')}補足。`);
    if (team && U.fleet) { src = crew(o); say.push(`一支程式指揮整隊無人機同時工作${free ? `,現在有 ${free + 1} 台可以用` : ''}。`); } else src = build(o);
  }
  if (water) say.push('水量低於 0.5 時順便澆水。'); if (until) say.push(until[2] ? `再收 ${until[2]} 份${ZH(until[0])}就停下來,也就是倉庫裡有 ${until[1]} 份時。` : `倉庫裡的${ZH(until[0])}有 ${until[1]} 份時就停下來。`);
  if (team && !U.fleet) say.push('要讓好幾台一起做,先升級「無人機機隊」。'); else if (team && only) { src = `def work(start):\n    for i in range(start):\n        move(Right)\n${ind(src)}\n\nteam = get_idle() + 1\nfor k in range(1, team):\n    spawn(work, k * get_size() // team)\nwork(0)`; say.push('一支程式指揮整隊無人機同時工作。'); }
  return { src, say };
}

/* ---------- 試跑 ---------- */
// 在複本裡跑 sec 秒。回傳 { err, gain, warns, ended }
function trial(S0, src, lang, sec = 300) {
  const S = JSON.parse(JSON.stringify(S0)); S.mission = 99; S.progs = [{ name: '', src, lang }]; let err = null, ended = null; const warns = [], from = Object.assign({}, S.items);
  const g = new Game(S, { end: (p, e, done) => { err = e; ended = g.S.stat.time - t0; void done; }, log: (k, m, l, p, h) => { if (k === 'warn' && warns.length < 4) warns.push(`第 ${l} 行:${m}。${h || ''}`); } }), t0 = S.stat.time, r = g.start(0); if (r.error) return { err: r.error, gain: {}, warns, ended: 0 };
  for (let t = 0; t < sec && g.runOf(0); t += .1) g.tick(.1);
  const gain = {}; for (const k of ITEMS) if (S.items[k] !== from[k]) gain[k] = S.items[k] - from[k]; return { err, gain, warns, ended, moves: S.stat.moves - S0.stat.moves };
}
// 把 Python 寫法的程式換成玩家的語言。做不到就傳回原因
function convert(py, lang) {
  if (lang === 'bk') { const s = Langs.advice(py, 'bk'); return Blocks.can(s) ? { src: s } : { why: '用了積木沒有的寫法' }; } if (lang === 'py') return { src: py };
  try { return { src: Langs.advice(py, lang) }; } catch (e) { return { why: '用了翻譯不了的寫法(清單、字典、組合文字等)' }; }
}

/* ---------- 雲端 AI ---------- */
// 給 AI 看的農場狀況:只有遊戲資料,沒有 email 或其他個人資料
function facts(S, lang, free) {
  const lib = new Game(JSON.parse(JSON.stringify(S))).lib(), open = o => Object.keys(o).filter(k => !o[k].locked), shut = o => Object.keys(o).filter(k => o[k].locked);
  return { lang, size: S.grid.length, items: S.items, drones: S.up.fleet + 1, idle: free, commands: open(lib.funcs), locked: shut(lib.funcs).concat(shut(lib.consts)), crops: open(lib.consts).filter(k => lib.consts[k].value.kind === 'crop') };
}
function split(text) { // 說明文字和程式分開
  const m = /```[a-zA-Z]*\s*\n([\s\S]*?)```/.exec(text); return { say: text.replace(/```[\s\S]*?(```|$)/g, '').trim(), py: m ? m[1].replace(/\s+$/, '') : null };
}
/* 問 AI,拿到程式後先檢查;有錯就把錯誤告訴它,最多再改兩次。
   send(messages, facts) 傳回 AI 的文字。messages:[{ role: 'user' | 'assistant', content }] */
async function talk(text, past, S, lang, free, send, step = () => {}) {
  const f = facts(S, lang, free), msgs = past.concat({ role: 'user', content: String(text).slice(0, 500) }); let last = null;
  for (let i = 0; i < 3; i++) {
    step(i); const raw = String(await send(msgs.concat(last ? [{ role: 'assistant', content: last.raw.slice(0, 4000) }, { role: 'user', content: last.fix }] : []), f)), { say, py } = split(raw); if (!py) return { say: say || raw, src: null, raw };
    const c = convert(py, lang), src = c.src || py, as = c.src ? lang : 'py', t = trial(S, src, as), out = { say, src, lang: as, trial: t, raw, note: c.why && '這支程式用了一些進階寫法,所以用 Python 打開。' };
    if (!t.err && !c.why) return out; if (i === 2) return t.err ? Object.assign(out, { bad: t.err }) : out;
    const e = t.err && (as === 'py' ? t.err : trial(S, py, 'py').err || t.err); last = { raw, fix: e ? `這支程式試跑時出錯:第 ${e.line} 行,${e.title}。${e.msg || ''}${e.hint || ''} 請修正,並重新給完整的程式。` : `${c.why}。請改用簡單的寫法:不要用清單、字典、組合文字、關鍵字參數,一次指定一個變數,print 最多放兩個東西。重新給完整的程式。` }; if (!t.err) last.keep = out;
  }
}
const api = { understand, trial, convert, facts, split, talk, tidy, zhNum, SIZES };
if (node) module.exports = api; else root.Ask = api;
})(typeof self !== 'undefined' ? self : this);
