// 模擬一位會寫程式的玩家,估算每個升級取得的時間(遊戲內秒數)。執行:node test/balance.js
const { Game, newState, UPS, CROPS, ITEMS } = require('../src/game.js');
const { CODEX } = require('../src/data.js');
const ex = id => CODEX.find(c => c.id === id).ex;
// 依照目前缺的材料決定種什麼;鳳梨和茶在數量夠多時用專用程式
const smart = `
def pick():
    if get_item(Grass) < GG or get_x() == 0:
        return Grass
    if get_item(Rice) < R:
        return Rice
    return LAST
while True:
    for i in range(get_size()):
        ok = can_harvest()
        if ok and get_crop() == SweetPotato:
            ok = measure() == 5
        if ok or get_crop() == None:
            if ok:
                harvest()
            c = pick()
            if c == Grass:
                if get_crop() == None:
                    plant(Grass)
            else:
                till()
                if not plant(c):
                    plant(Grass)
        move(Up)
    move(Right)
`;
const S = newState(), g = new Game(S, { end: (p, e) => { if (e) { console.log('錯誤', e.line, e.title); process.exit(1); } } });
const ORDER = ['speed', 'rice', 'field', 'y_grass', 'y_rice', 'soil', 'sweet', 'y_sweet', 'pine', 'y_pine', 'tea', 'y_tea', 'fest'];
let mode = '', t = 0, last = 0; const log = [];
function want() { // 最便宜、而且能推進的升級
  const l = UPS.filter(u => g.visible(u) && S.up[u.id] < u.max && !['fleet', 'water', 'solar'].includes(u.id));
  const val = u => { const c = g.costOf(u); let v = 0; for (const k in c) v += c[k] * [1, 1.2, 1.5, 2, 3][ITEMS.indexOf(k)]; return v * (u.max === 1 ? .5 : 1); };
  return l.sort((a, b) => val(a) - val(b))[0];
}
function program(u) {
  const c = u ? g.costOf(u) : {}, need = k => (c[k] || 0) - S.items[k], U = S.up;
  let id = 'grass';
  for (const k of ITEMS) if (need(k) > 0) id = k;
  const stock = { rice: 60, sweet: 60, pine: 60 };
  if (id === 'tea' && (S.items.sweet < 200 || S.items.pine < 200)) id = S.items.sweet < 400 ? 'sweet' : 'pine';
  if (id === 'pine' && (S.items.rice < 100 || S.items.sweet < 80)) id = S.items.rice < 200 ? 'rice' : 'sweet';
  if (!U.rice) return ['sweep', ex('r_sweep')];
  if (id === 'grass') return ['grass', ex('r_sweep').replace('harvest()\n', 'harvest()\n        if get_crop() == None:\n            plant(Grass)\n')];
  if (id === 'tea') return ['tea', ex('r_tea')];
  if (id === 'pine') return ['pine', ex('r_pine')];
  const lastC = id === 'sweet' ? 'SweetPotato' : 'Rice';
  return [id, smart.replace('GG', '60').replace(' R:', (id === 'sweet' ? ' 60:' : ' 999999999:')).replace('LAST', lastC).replace(/        if ok and get_crop\(\) == SweetPotato:\n.*\n/, m => U.sweet ? m : '')];
}
while (t < 6 * 3600 && !S.won) {
  g.tick(1 / 20); t += 1 / 20;
  if (t - last > 2) {
    last = t; let u = want();
    while (u && g.canBuy(u)) { g.buy(u.id); log.push([t, u.name + ' ' + S.up[u.id], S.mission]); u = want(); }
    const [m, src] = program(u);
    if (m !== mode || !g.runOf(0)) { mode = m; S.progs[0].src = src; const r = g.start(0); if (r.error) { console.log(r.error.line, r.error.title, src); process.exit(1); } }
  }
}
for (const [a, n, m] of log) console.log(`${String(Math.floor(a / 60)).padStart(3)}分${String(Math.floor(a % 60)).padStart(2, '0')}秒  ${n}(任務 ${m})`);
console.log('結束', Math.round(t / 60), '分', S.items, S.up);
