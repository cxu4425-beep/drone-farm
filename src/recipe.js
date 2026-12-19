/* 種田程式產生器:農場顧問和積木圖鑑的完整範例都由這裡產生。 */
(function (root) {
'use strict';
const NAMES = { grass: 'Grass', rice: 'Rice', sweet: 'SweetPotato', pine: 'Pineapple', tea: 'Tea' }, NAME = id => NAMES[id];
/* ---------- 產生程式 ----------
   只用積木模式也有的語法,所以同一支程式能變成積木,也能翻成每一種語言。 */
const ind = (s, n) => s.split('\n').map(l => l ? '    '.repeat(n) + l : l).join('\n');
const sweep = body => `for a in range(get_size()):\n    for b in range(get_size()):\n${ind(body, 2)}\n        move(Up)\n    move(Right)`;
// 由便宜到貴檢查庫存,最缺的材料先種
function choose(o) {
  let s = `crop = ${NAME(o.main)}`;
  for (const [k, n] of o.keep.slice().reverse()) s += `\nif get_item(${NAME(k)}) < ${n}:\n    crop = ${NAME(k)}`;
  return s;
}
const SOW = 'if get_crop() != crop:\n    if not is_tilled():\n        till()\n    plant(crop)';
function build(o) {
  const U = o.up, water = o.water ? '\nif get_water() < 0.5:\n    water()' : '', only = o.main === 'grass' && !o.keep.length;
  if (only) return `while True:\n${ind(`for i in range(get_size()):\n${ind((U.rice ? 'if get_crop() == None:\n    plant(Grass)\n' : '') + 'if can_harvest():\n    harvest()' + (o.water ? water : '') + '\nmove(Up)', 1)}\nmove(Right)`, 1)}`;
  const pick = choose(o);
  if (o.style === 'batch') { // 整片一起種、一起等、再照順序採
    const tea = o.main === 'tea', C = NAME(o.main);
    const sow = sweep(`if get_crop() != ${C} and can_harvest():\n    harvest()\nif get_crop() == None or get_crop() == Grass:\n${ind(pick, 1)}\n${ind(SOW, 1)}${water}`);
    const wait = `left = 1\nwhile left > 0:\n    left = 0\n${ind(sweep(`if get_crop() == ${C} and not can_harvest():\n    left += 1`), 1)}`;
    const reap = tea ? `smell = 9\nwhile smell > 0:\n${ind(sweep('if get_crop() == Tea and measure() == smell:\n    harvest()'), 1)}\n    smell -= 1`
      : sweep('if (get_x() + get_y()) % 2 == 0 and can_harvest():\n    harvest()') + '\n' + sweep('if can_harvest():\n    harvest()');
    return `while True:\n${ind([sow, wait, reap].join('\n'), 1)}`;
  }
  const sweet = o.main === 'sweet' || o.keep.some(k => k[0] === 'sweet'), big = sweet && o.big !== false;
  const cut = `harvest()\n${pick}\n${SOW}`;
  const body = `if get_crop() == None:\n    plant(Grass)\nif can_harvest():\n${big ? `    if get_crop() != SweetPotato or measure() == 5:\n${ind(cut, 2)}` : ind(cut, 1)}${water}\nmove(Up)`;
  return `while True:\n    for i in range(get_size()):\n${ind(body, 2)}\n    move(Right)`;
}

// 積木模式用中文的變數名稱
const local = s => s.replace(/\bcrop\b/g, '作物').replace(/\bleft\b/g, '還沒熟').replace(/\bsmell\b/g, '香氣');
const api = { build, local };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Recipe = api;
})(typeof self !== 'undefined' ? self : this);
