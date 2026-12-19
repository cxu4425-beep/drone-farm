// 帳號與同步的測試,用假的 Firebase。執行:node test/cloud.js
const { Cloud, digest, blank } = require('../src/cloud.js'), { newState } = require('../src/game.js'), { start } = require('./fakefire.js');
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('FAIL', n, x === undefined ? '' : x); } };
const mem = () => { let v = null; return { get: () => v && JSON.parse(v), set: o => { v = o && JSON.stringify(o); }, raw: () => v }; };
(async () => {
  const f = await start(), dev = (m = mem()) => Object.assign(new Cloud(f.cfg, m, fetch), { mem: m }), err = async p => { try { await p; return null; } catch (e) { return e; } }, farm = n => { const S = newState(); S.items.grass = S.total.grass = n; S.mission = 5; S.progs[0].src = 'harvest()\n# ' + n; return S; };
  const a = dev(), b = dev(), E = 'a@b.co', P = 'secret1';
  // 帳號
  t('格式', /格式/.test((await err(a.signUp('x', P))).message)); t('太短', /6 個字/.test((await err(a.signUp(E, '123'))).message)); await a.signUp(E, P); t('註冊', a.me.email === E && a.me.uid); t('重複', /註冊過/.test((await err(b.signUp(E, P))).message)); t('密碼錯', /不對/.test((await err(b.signIn(E, 'nope123'))).message) && !b.me); await b.signIn(E, P); t('同一個人', b.me.uid === a.me.uid); await a.forgot(E); t('不會存密碼', !a.mem.raw().includes(P));
  t('重開還在登入', dev(a.mem).me.uid === a.me.uid);
  // 第一次存、另一台拿到
  const S1 = farm(10); t('雲端是空的', (await a.plan(S1)).do === 'put'); await a.put(S1, 12, '手機'); t('存好了', a.me.rev && a.me.own && (await a.plan(S1)).do === 'none');
  t('新裝置直接拿', blank(newState()) && (await b.plan(newState())).do === 'take'); t('有進度的裝置先問', (await b.plan(farm(3))).do === 'ask'); let c = await b.look(true); t('內容一樣', c.save === JSON.stringify(S1) && c.device === '手機' && c.ver === 12); const Sb = JSON.parse(c.save); b.took(c, Sb); t('拿完就一致', (await b.plan(Sb)).do === 'none');
  // 換成別台的進度後,放著自己跑不會存;碰過才會
  Sb.items.grass = 20; t('放著跑不存', (await b.plan(Sb)).do === 'none'); b.touch(); t('碰過才存', (await b.plan(Sb)).do === 'put'); await b.put(Sb, 12, '電腦'); Sb.items.grass = 25; t('最後存的那台放著跑也會存', !b.me.touched && (await b.plan(Sb)).do === 'put');
  // a 沒動過(自己跑的不算):換成雲端的;動過就問
  const Sa = JSON.parse(JSON.stringify(S1)); Sa.items.grass = 13; t('沒碰過就換', (await a.plan(Sa)).do === 'take'); a.touch(); t('兩邊都玩過就問', (await a.plan(Sa)).do === 'ask'); t('不會蓋掉別人的', (await err(a.put(Sa, 12, '手機'))).code === 'CONFLICT' && a.me.touched && JSON.parse((await a.look(true)).save).items.grass === 20);
  c = await a.look(); a.keep({ rev: c.rev }); await a.put(Sa, 12, '手機'); t('選這台的', JSON.parse((await b.look(true)).save).items.grass === 13); t('另一台沒碰就跟上', (await b.plan(Sb)).do === 'take'); t('只有時間過去不算變化', (() => { const x = farm(1), d = digest(x); x.stat.time += 99; x.seen = 5; x.grid[0][0].g = 0; return digest(x) === d; })());
  // 電腦開著自己跑,人在手機上玩:電腦自動存的不算,以手機為準
  { const p = dev(), q = dev(); await p.signUp('c@b.co', P); const X = farm(5); p.touch(); await p.put(X, 12, '電腦'); await q.signIn('c@b.co', P); const k = await q.look(true), Y = JSON.parse(k.save); q.took(k, Y); X.items.grass = 9; await p.put(X, 12, '電腦'); q.touch(); Y.items.grass = 70; t('自動存的不算數', (await q.plan(Y)).do === 'put'); await q.put(Y, 12, '手機'); t('電腦跟上手機', (await p.plan(X)).do === 'take'); const k2 = await p.look(true), Z = JSON.parse(k2.save); t('是手機的進度', Z.items.grass === 70); p.took(k2, Z); Z.items.grass = 71; t('電腦不會再自己存', (await p.plan(Z)).do === 'none'); await new Promise(r => setTimeout(r, 5)); p.touch(); await p.put(Z, 12, '電腦'); Y.items.grass = 80; q.touch(); t('兩邊真的都有人玩才問', (await q.plan(Y)).do === 'ask'); }
  // 離線
  f.set({ down: true }); let e = await err(a.plan(Sa)); t('離線', e.code === 'OFFLINE' && /連不上/.test(e.message) && a.me); a.touch(); e = await err(a.put(Sa, 12, 'x')); t('離線存檔失敗後仍記得', e.code === 'OFFLINE' && a.me.touched); f.set({});
  // 登入憑證到期會自己換新
  a.until = 0; f.log.length = 0; await a.look(); t('換新憑證', f.log[0] === 'POST /v1/token' && f.log.length === 2, f.log); f.log.length = 0; await a.look(); t('沒到期不會重換', f.log.length === 1); f.refresh.clear(); a.until = 0; e = await err(a.look()); t('登入失效', e.code === 'SIGNED_OUT' && !a.me);
  // 別人的資料、壞掉的設定
  const z = dev(); await z.signUp('z@b.co', P); const uid = z.me.uid; z.me.uid = b.me.uid; t('看不到別人的', (await err(z.look())).code === 'PERMISSION_DENIED'); z.me.uid = uid; t('設定錯誤', (await err(new Cloud(Object.assign({}, f.cfg, { key: 'bad' }), mem(), fetch).signIn(E, P))).message.includes('雲端出了問題'));
  // 同時存:只有一台會成功
  await a.signIn(E, P); c = await a.look(); a.keep({ rev: c.rev }); b.keep({ rev: c.rev }); const r = await Promise.all([err(a.put(farm(50), 12, 'a')), err(b.put(farm(60), 12, 'b'))]); t('同時存', r.filter(Boolean).length === 1 && r.find(Boolean).code === 'CONFLICT', r);
  // 在別台刪掉帳號:這台不會再把進度傳上去
  { const p = dev(), q = dev(); await p.signUp('d@b.co', P); await p.put(farm(5), 12, 'x'); await q.signIn('d@b.co', P); q.took(await q.look(), farm(5)); const n = f.docs.size; await p.remove(); q.touch(); t('別台刪掉帳號', (await err(q.plan(farm(6)))).code === 'SIGNED_OUT' && !q.me && f.docs.size === n - 1); }
  // 刪除、登出
  const docs = f.docs.size; await a.remove(); t('刪除帳號', !a.me && f.docs.size === docs - 1 && ![...f.users.keys()].includes(E)); t('登出', (z.signOut(), !z.me && !z.mem.raw())); t('沒登入', (await err(z.look())).code === 'SIGNED_OUT');
  const big = farm(1); big.progs = Array.from({ length: 12 }, (_, i) => ({ name: 'p' + i, src: 'x'.repeat(8000), lang: 'py' })); t('存檔大小', JSON.stringify(big).length < 600000); f.stop();
})().catch(e => { bad++; console.log('FAIL', e.stack); }).finally(() => { console.log(`通過 ${ok},失敗 ${bad}`); process.exit(bad ? 1 : 0); });
