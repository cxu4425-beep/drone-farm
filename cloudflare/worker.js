// AI 顧問的轉接站,放在 Cloudflare Workers。遊戲把玩家的話和農場狀況送來,這裡加上說明書,再請 AI 寫程式。
// 只服務有登入遊戲帳號的玩家,而且每人每天有次數限制。提示詞寫在這裡,別人不能拿它來做其他用途。
// 需要的設定(Worker 的 Bindings 和 Variables):AI = Workers AI;LIMIT = KV 命名空間;PROJECT = Firebase 的 projectId
// 可以不設:PER_USER(每人每天幾次,預設 20)、PER_DAY(全部加起來,預設 150)、MODEL(模型名稱)
const MODELS = ['@cf/openai/gpt-oss-120b', '@cf/qwen/qwen3.8-27b', '@cf/openai/gpt-oss-20b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']; // 前面的不能用就換下一個
const KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const NAMES = { py: 'Python', bk: '積木', js: 'JavaScript', c: 'C', cpp: 'C++', rs: 'Rust' };
let keys = null, until = 0;

class Stop extends Error { constructor(status, code) { super(code); this.status = status; } }
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), json = s => JSON.parse(new TextDecoder().decode(bytes(s)));

// 確認是這個遊戲的玩家。規則照 Firebase 文件:簽章、發行者、專案、期限都要對
async function who(req, env) {
  const m = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(req.headers.get('Authorization') || ''); if (!m || !env.PROJECT) throw new Stop(401, 'SIGN_IN');
  let h, p; try { h = json(m[1]); p = json(m[2]); } catch (e) { throw new Stop(401, 'SIGN_IN'); }
  const now = Date.now() / 1000; if (h.alg !== 'RS256' || p.aud !== env.PROJECT || p.iss !== 'https://securetoken.google.com/' + env.PROJECT || !(p.exp > now) || !(p.iat < now + 300) || !(p.auth_time < now + 300) || typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) throw new Stop(401, 'SIGN_IN');
  if (!keys || Date.now() > until || !keys.some(k => k.kid === h.kid)) { const r = await fetch(env.KEYS || KEYS); if (!r.ok) throw new Stop(503, 'BUSY'); keys = (await r.json()).keys; until = Date.now() + 36e5; }
  const k = keys.find(k => k.kid === h.kid); if (!k) throw new Stop(401, 'SIGN_IN');
  const key = await crypto.subtle.importKey('jwk', { kty: k.kty, n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(m[3]), new TextEncoder().encode(m[1] + '.' + m[2]))) throw new Stop(401, 'SIGN_IN'); return p.sub;
}
// 每天的次數。沒有接上 KV 就不服務,免得額度被用光
async function count(env, uid) {
  if (!env.LIMIT) throw new Stop(503, 'NOT_READY'); const day = new Date().toISOString().slice(0, 10), a = `${day}:u:${uid}`, b = `${day}:all`, [x, y] = (await Promise.all([env.LIMIT.get(a), env.LIMIT.get(b)])).map(Number), max = +env.PER_USER || 20;
  if (x >= max) throw new Stop(429, 'USER_LIMIT'); if (y >= (+env.PER_DAY || 150)) throw new Stop(429, 'DAY_LIMIT');
  await Promise.all([env.LIMIT.put(a, String(x + 1), { expirationTtl: 172800 }), env.LIMIT.put(b, String(y + 1), { expirationTtl: 172800 })]); return max - x - 1;
}
// 只收認得的欄位,長度都有上限
const word = (x, n = 24) => String(x).replace(/[^\w\u3400-\u9fff]/g, '').slice(0, n), list = x => (Array.isArray(x) ? x : []).slice(0, 40).map(v => word(v)).filter(Boolean), num = x => Math.max(0, Math.min(1e12, Math.round(+x) || 0));
function read(o) {
  const ms = Array.isArray(o.messages) ? o.messages.slice(-9) : []; while (ms.length && ms[0].role !== 'user') ms.shift(); if (!ms.length || ms[ms.length - 1].role !== 'user') throw new Stop(400, 'BAD_REQUEST');
  const messages = ms.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 4000) })), f = o.facts || {}; if (!messages.every(m => m.content)) throw new Stop(400, 'BAD_REQUEST');
  return { messages, facts: { lang: NAMES[f.lang] ? f.lang : 'py', size: num(f.size), drones: num(f.drones), idle: num(f.idle), commands: list(f.commands), locked: list(f.locked), crops: list(f.crops), items: Object.fromEntries(Object.entries(f.items || {}).slice(0, 8).map(([k, v]) => [word(k), num(v)])) } };
}
function manual(f) {
  const on = n => f.commands.includes(n);
  return `你是手機遊戲「無人機農場」裡的程式顧問。玩家用說的告訴你想做什麼,你寫一支程式讓無人機去做。只回答和這個遊戲有關的事;其他要求請禮貌地說你只會寫農場的程式,並且不要附上程式。

回答方式:先用一到三句繁體中文說明這支程式怎麼做,語氣親切、簡單,不要用表格或條列。然後給一個 \`\`\`python 區塊,裡面是完整、可以直接執行的程式。要求不清楚時,選最合理的做法並說明你的假設。

## 程式語言
是 Python 的一小部分。沒有 import、class、try、with、yield、async、global 以外的作用範圍宣告。縮排用 4 格空白。函式裡要修改外面的變數時,第一行寫 global。${f.lang === 'py' ? '可以用清單、字典、f 字串、range、len、max、min、abs、sorted、random、randint。' : `程式會自動翻成${NAMES[f.lang]},所以只能用這些:整數和真假值、if / elif / else、while、for i in range(a) 或 range(a, b)、def(最多 3 個參數,沒有預設值)、沒有值的 return、break、continue、max(a, b)、min(a, b)、abs(a)、print(最多兩個東西)。${f.lang === 'bk' ? '另外可以用 a = []、a.append(x)、a[i]、len(a)、for x in a、a.sort(reverse=True)。' : '不要用清單、字典、文字組合。'}一次只指定一個變數,不要用連續比較(1 < x < 5)、x if c else y、f 字串、關鍵字參數。`}

## 農場
農田是 ${f.size} × ${f.size}。左下角是 x = 0、y = 0,往右 x 增加,往上 y 增加,飛出邊緣會從另一側回來。每個動作要花時間,查詢不花時間。
move(Up / Down / Left / Right) 飛一格。harvest() 採收腳下的作物,沒成熟就採會白白浪費,所以先用 can_harvest() 檢查。get_x()、get_y()、get_size()。get_crop() 回傳腳下的作物,空地是 None。get_item(作物) 回傳庫存。get_time() 是經過的秒數。wait(秒) 停著等。
${on('till') ? '草地一開始長著 Grass,採收後會自己再長。其他作物要種在耕地上:先 till() 翻土(草地和上面的草會消失),再 plant(作物)。耕地採收後變成空地,要再種。is_tilled() 檢查是不是耕地。plant(Grass) 免費,把空的耕地變回草地。腳下有作物時不能 plant。\n' : ''}每株種子的材料和成熟時間:Grass 免費 4 秒,收 1;Rice 要 Grass 1,8 秒,收 3;SweetPotato 要 Grass 2、Rice 1,10 秒;Pineapple 要 Rice 3、SweetPotato 2,18 秒;Tea 要 SweetPotato 3、Pineapple 3,15 秒。材料不夠就種不下去,所以程式要用 get_item() 留意材料,不夠時先種便宜的作物。
${on('measure') ? 'measure() 測量腳下成熟的作物,沒有成熟時是 None,所以先檢查 can_harvest()。番薯:大小 1 到 5,成熟後會繼續長大,5 的時候收成是剛成熟的 15 倍。鳳梨:旁邊有幾顆成熟的鳳梨,越多收成越高。茶葉:香氣 1 到 9,照香氣由高到低採收會有連擊加成。\n' : ''}${on('water') ? 'water() 幫腳下澆水,get_water() 是 0 到 1 的水量,水越多長得越快,低於 0.5 再澆就好。\n' : ''}${on('spawn') ? `玩家有 ${f.drones} 台無人機。spawn(函式, 資料…) 派一台閒著的無人機去執行函式,自己繼續往下做;沒有閒著的就回傳 False。函式名稱後面不加括號。wait_all() 等派出去的都做完。get_idle() 是閒著的台數。每台從自己現在的位置開始,分工時讓每台負責不同的直排,例如 if not spawn(work, x): work(x)。\n` : ''}走遍整片農田的寫法:外層 while True,內層重複 get_size() 次、每次最後 move(Up),內層結束後 move(Right)。迴圈裡一定要有會花時間的動作,不然會空轉。想一直工作就用 while True。

## 玩家現在的狀況
可以用的指令:${f.commands.join('、')}
可以種的作物:${f.crops.join('、')}
還沒解鎖,絕對不能用:${f.locked.join('、') || '沒有'}
庫存:${Object.entries(f.items).map(([k, v]) => `${k} ${v}`).join('、')}
如果玩家想做的事需要還沒解鎖的東西,說明要先到升級頁面解鎖什麼,並給一支現在就能用的替代程式。`;
}
// 不同模型的回應格式不一樣
const text = r => typeof r === 'string' ? r : r && (typeof r.response === 'string' ? r.response : r.choices && r.choices[0] && r.choices[0].message ? r.choices[0].message.content : Array.isArray(r.output) ? r.output.flatMap(o => o.type === 'message' ? o.content || [] : []).map(c => c.text || '').join('') : '') || '';
async function think(env, o) {
  const messages = [{ role: 'system', content: manual(o.facts) }, ...o.messages]; let last;
  for (const m of env.MODEL ? [env.MODEL, ...MODELS] : MODELS) { try { const s = text(await env.AI.run(m, { messages, max_tokens: 4000 })).trim(); if (s) return s; last = new Error(m + ' 沒有內容'); } catch (e) { last = e; } console.log('換下一個模型', m, String(last && last.message).slice(0, 200)); if (/neurons|4006|daily free/i.test(String(last && last.message))) throw new Stop(429, 'DAY_LIMIT'); }
  throw new Stop(503, 'BUSY');
}

export default {
  async fetch(req, env) {
    const head = { 'Access-Control-Allow-Origin': req.headers.get('Origin') || '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, send = (s, o) => new Response(JSON.stringify(o), { status: s, headers: head });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
    if (req.method !== 'POST') return send(200, { ok: true, ready: !!(env.AI && env.LIMIT && env.PROJECT) }); // 用瀏覽器打開可以看設定好了沒
    try {
      const uid = await who(req, env), raw = await req.text(); if (raw.length > 60000) throw new Stop(413, 'BAD_REQUEST'); let o; try { o = JSON.parse(raw); } catch (e) { throw new Stop(400, 'BAD_REQUEST'); }
      const clean = read(o); if (!env.AI) throw new Stop(503, 'NOT_READY'); const left = await count(env, uid); return send(200, { text: await think(env, clean), left });
    } catch (e) { if (!(e instanceof Stop)) console.log('錯誤', e && e.stack); return send(e.status || 500, { error: e instanceof Stop ? e.message : 'BUSY' }); }
  }
};
