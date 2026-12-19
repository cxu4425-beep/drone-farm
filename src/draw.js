/* 所有圖案都用 canvas 現畫,沒有任何外部圖片。 */
(function (root) {
'use strict';
const COLORS = { grass: '#3d8b3a', rice: '#b27a00', sweet: '#a23463', pine: '#c25a0c', tea: '#1f6b4f' };
const DRONES = ['#f6be2c', '#e4503f', '#ffffff', '#58c7e8'];
const TAU = Math.PI * 2;
const still = () => root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!CanvasRenderingContext2D.prototype.roundRect) CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); }; // 舊版 WebView

/* ---- 作物:以 1×1 的格子為單位,原點在格子中央偏下 ---- */
function blade(c, x, y, h, bend, w, col) {
  c.fillStyle = col; c.beginPath(); c.moveTo(x - w, y);
  c.quadraticCurveTo(x - w + bend * .2, y - h * .65, x + bend, y - h);
  c.quadraticCurveTo(x + w + bend * .35, y - h * .55, x + w, y); c.fill();
}
function oval(c, x, y, rx, ry, a, col) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, a, 0, TAU); c.fill(); }
const ART = {
  grass(c, s, ripe) {
    const h = .1 + .36 * s, cols = ripe ? ['#3f9c3b', '#58b548', '#8fd45c'] : ['#4ea544', '#66b950', '#7cc85c'];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) blade(c, -.36 + i * .145 + (r % 2) * .06, -.26 + r * .24, h * (.8 + ((i * 7 + r * 3) % 5) * .09), ((i * 5 + r) % 3 - 1) * .07, .032, cols[(i + r) % 3]);
    if (ripe) for (let i = 0; i < 5; i++) oval(c, -.3 + i * .155, -.5 + (i % 2) * .16, .022, .055, .2, '#f4e08a');
  },
  rice(c, s, ripe) {
    const h = .12 + .46 * s;
    for (const [x, y] of [[-.22, -.12], [.22, -.12], [0, .12]]) {
      for (let i = -2; i <= 2; i++) blade(c, x + i * .03, y, h * (1 - Math.abs(i) * .1), i * .075, .022, ripe ? (i % 2 ? '#a9b93a' : '#c6c04a') : (i % 2 ? '#3d9a45' : '#5cb857'));
      if (ripe) for (const d of [-1, 1]) { c.strokeStyle = '#d99a18'; c.lineWidth = .018; c.beginPath(); c.moveTo(x, y - h * .8); c.quadraticCurveTo(x + d * .08, y - h * 1.15, x + d * .19, y - h * .72); c.stroke(); for (let k = 0; k < 5; k++) oval(c, x + d * (.07 + k * .031), y - h * (1.02 - k * k * .022), .026, .036, d * .5, k % 2 ? '#f2b632' : '#ffd05a'); }
    }
  },
  sweet(c, s, ripe, z) {
    if (ripe) { const k = .1 + .036 * z; oval(c, .02, .2, k * 1.35 + .02, k * .72 + .02, -.12, '#6b3f2a'); oval(c, .02, .18, k * 1.35, k * .72, -.12, '#b8406a'); oval(c, -.03, .18 - k * .25, k * .6, k * .16, -.12, '#dc7396'); }
    const n = 4 + Math.round(5 * s), p = [[0, -.1], [-.2, -.2], [.2, -.2], [-.3, -.02], [.3, -.04], [0, -.32], [-.16, .02], [.18, .04], [.02, -.2]];
    for (let i = 0; i < n; i++) { const [x, y] = p[i], r = .06 + .065 * s; c.fillStyle = ['#2f8a4a', '#45a25a', '#6a8f4f'][i % 3]; c.beginPath(); c.moveTo(x, y + r * 1.2); c.bezierCurveTo(x - r * 1.9, y, x - r * .9, y - r * 1.5, x, y - r * .5); c.bezierCurveTo(x + r * .9, y - r * 1.5, x + r * 1.9, y, x, y + r * 1.2); c.fill(); }
  },
  pine(c, s, ripe) {
    const h = .16 + .28 * s;
    for (const i of [-3, 3, -2, 2, -1, 1, 0]) blade(c, i * .03, .2, h * (1.15 - Math.abs(i) * .13), i * .12, .042, i % 2 ? '#4b8a66' : '#68a67d');
    if (ripe) {
      for (let i = -2; i <= 2; i++) blade(c, i * .022, -.3, .24 - Math.abs(i) * .04, i * .065, .03, i % 2 ? '#3f8a4d' : '#5aa861');
      oval(c, 0, -.1, .185, .245, 0, '#ee9a1f'); oval(c, -.05, -.16, .09, .14, 0, '#f9bd3e');
      c.save(); c.beginPath(); c.ellipse(0, -.1, .185, .245, 0, 0, TAU); c.clip(); c.strokeStyle = '#b9620c'; c.lineWidth = .016; c.beginPath();
      for (let k = -6; k < 7; k++) { c.moveTo(k * .085 - .3, -.4); c.lineTo(k * .085 + .3, .2); c.moveTo(k * .085 + .3, -.4); c.lineTo(k * .085 - .3, .2); } c.stroke(); c.restore();
      for (const i of [-2, 2]) blade(c, i * .05, .24, .22, i * .12, .04, '#4b8a66');
    }
  },
  tea(c, s, ripe) {
    const r = .11 + .13 * s;
    oval(c, 0, .14, r * 1.7, r * .5, 0, '#00000022');
    for (const [x, y, k, col] of [[-.16, -.02, 1, '#1f6b45'], [.16, -.02, 1, '#1f6b45'], [0, -.12, 1.15, '#2c8055'], [0, .05, 1.1, '#27764d']]) oval(c, x * (s + .25), y * (s + .25), r * k, r * k * .85, 0, col);
    for (let i = 0; i < 9; i++) oval(c, (-.26 + (i % 5) * .13) * (s + .1), (-.2 + (i * 7 % 4) * .09) * (s + .1), .032, .02, i, '#3f9a66');
    if (ripe) for (const [x, y] of [[-.22, -.14], [0, -.28], [.22, -.14], [-.1, -.08], [.12, -.04], [-.25, .04], [.26, .05]]) { blade(c, x, y, .13, -.06, .026, '#b5e05a'); blade(c, x, y, .13, .06, .026, '#d6f07c'); }
  }
};
const cache = new Map();
function sprite(id, g, px, z = 1) {
  const st = g >= 1 ? 4 : Math.floor(g * 4), key = id + st + (id === 'sweet' && st === 4 ? z : '') + '|' + px;
  let s = cache.get(key); if (s) return s;
  if (cache.size > 160) cache.clear();
  s = document.createElement('canvas'); const w = Math.ceil(px * 1.5); s.width = s.height = w;
  const c = s.getContext('2d'); c.translate(w / 2, w * .62); c.scale(px, px); ART[id](c, st === 4 ? 1 : .12 + st * .24, st === 4, z); cache.set(key, s); return s;
}
function icon(id) { const s = document.createElement('canvas'); s.width = s.height = 144; const c = s.getContext('2d'); c.translate(72, { grass: 106, rice: 114 }[id] || 90); c.scale(124, 124); ART[id](c, 1, true, 5); return s.toDataURL(); }

/* ---- 無人機 ---- */
function drone(c, x, y, s, col, t, lift, tilt) {
  c.save(); c.translate(x, y + s * .16); c.scale(1, .5); c.fillStyle = '#0f1f5440'; c.beginPath(); c.arc(0, 0, s * .34, 0, TAU); c.fill(); c.restore();
  c.save(); c.translate(x, y - lift); c.rotate(tilt); c.lineCap = 'round';
  const R = s * .36, H = s * .25;
  c.strokeStyle = '#14296b'; c.lineWidth = s * .065; c.beginPath(); c.moveTo(-R, -H); c.lineTo(R, H); c.moveTo(R, -H); c.lineTo(-R, H); c.stroke();
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = a * R, py = b * H - s * .04; oval(c, px, py, s * .2, s * .13, 0, '#ffffff9c');
    c.strokeStyle = '#14296bb0'; c.lineWidth = s * .03; const k = t * 26 + a * b; c.beginPath(); c.moveTo(px - Math.cos(k) * s * .18, py - Math.sin(k) * s * .11); c.lineTo(px + Math.cos(k) * s * .18, py + Math.sin(k) * s * .11); c.stroke(); oval(c, px, py, s * .04, s * .035, 0, '#14296b');
  }
  oval(c, 0, s * .035, s * .2, s * .16, 0, '#14296b'); oval(c, 0, -s * .005, s * .185, s * .145, 0, col); oval(c, -s * .05, -s * .05, s * .08, s * .04, -.3, '#ffffff8c');
  oval(c, 0, s * .075, s * .055, s * .045, 0, '#14296b'); oval(c, s * .015, s * .065, s * .018, s * .016, 0, '#fff');
  c.restore();
}

/* ---- 農田畫面 ---- */
class Scene {
  constructor(cv, game) { this.cv = cv; this.c = cv.getContext('2d'); this.g = game; this.parts = []; this.txt = []; this.t = 0; this.calm = still(); this.resize(); }
  resize() {
    const r = this.cv.getBoundingClientRect(); if (!r.width || !r.height) return; const d = Math.min(3, window.devicePixelRatio || 1);
    this.w = r.width; this.h = r.height; this.d = d; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.n = 0;
  }
  layout() {
    const n = this.g.size; if (this.n === n) return; this.n = n;
    this.p = Math.floor(Math.min(this.w - 44, this.h - 40, 190 * n) / n); const L = this.p * n; // 一格最大 190,大螢幕上的小農田才不會被放得太大
    this.u = Math.max(1, Math.min(2, this.p / 95)); // 邊框和文字跟著格子放大
    this.ox = Math.round((this.w - L) / 2) + 4; this.oy = Math.round((this.h - L) / 2) - 4; this.back();
  }
  // 背景:從空中看的梯田,等高線一圈一圈
  back() {
    const b = this.bg = document.createElement('canvas'); b.width = this.cv.width; b.height = this.cv.height; const c = b.getContext('2d'); c.scale(this.d, this.d);
    const { w, h } = this, cols = ['#8fcac8', '#a5d8d2', '#bce5dc', '#98cfcb'];
    c.fillStyle = cols[3]; c.fillRect(0, 0, w, h);
    const cx = w * .5, cy = h * .5, m = Math.hypot(w, h) * .62;
    for (let k = 9; k > 2; k--) {
      const R = m * k / 8; c.beginPath();
      for (let a = 0; a <= 64; a++) { const t = a / 64 * TAU, r = R * (1 + .07 * Math.sin(t * 3 + k * .5) + .04 * Math.sin(t * 5 - k * .8)); c[a ? 'lineTo' : 'moveTo'](cx + Math.cos(t) * r, cy + Math.sin(t) * r * .86); }
      c.closePath(); c.fillStyle = cols[k % 4]; c.fill(); c.lineJoin = 'round'; c.strokeStyle = '#4d9440'; c.lineWidth = 6; c.stroke(); c.strokeStyle = '#7dbb55'; c.lineWidth = 3; c.stroke();
    }
    c.fillStyle = '#4f9e4acc'; for (let y = 6, r = 0; y < h; y += 13, r++) for (let x = (r % 2) * 7 + 4; x < w; x += 15) { c.fillRect(x, y, 1.6, 5); c.fillRect(x + 2.4, y + 1, 1.4, 4); }
    const L = this.p * this.n, u = this.u, e = 9 * u; c.fillStyle = '#35702f'; c.beginPath(); c.roundRect(this.ox - e, this.oy - e + 5, L + e * 2, L + e * 2, 9); c.fill();
    c.fillStyle = '#5da343'; c.beginPath(); c.roundRect(this.ox - e, this.oy - e, L + e * 2, L + e * 2, 9); c.fill();
    // 座標
    c.font = `700 ${11 * u}px system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#14296b';
    for (let i = 0; i < this.n; i++) { c.fillText(i, this.ox + (i + .5) * this.p, this.oy + L + e + 9 * u); c.fillText(i, this.ox - e - 8 * u, this.oy + L - (i + .5) * this.p); }
  }
  pos(x, y) { return [this.ox + (x + .5) * this.p, this.oy + (this.n - y - .5) * this.p]; }
  burst(d, col, n, up = 1) { if (this.parts.length > 90) return; const [x, y] = this.pos(d.x, d.y); for (let i = 0; i < n; i++) this.parts.push({ x: x + (Math.random() - .5) * this.p * .5, y, vx: (Math.random() - .5) * 70 * this.u, vy: -(30 + Math.random() * 70) * up * this.u, l: .5 + Math.random() * .25, c: col, r: (1.5 + Math.random() * 2) * this.u }); }
  float(d, s, col) { if (this.txt.length > 14) this.txt.shift(); const [x, y] = this.pos(d.x, d.y); this.txt.push({ x, y: y - this.p * .3, s, l: .9, c: col }); }
  draw(dt) {
    if (!this.w) return; this.layout(); this.t += dt;
    const { c, d, p, n, g, t } = this; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.bg, 0, 0); c.setTransform(d, 0, 0, d, 0, 0);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const q = g.cell(x, y), X = this.ox + x * p, Y = this.oy + (n - 1 - y) * p, o = (x + y) % 2;
      c.fillStyle = q.soil ? (o ? '#9a6544' : '#925e3e') : (o ? '#8ccd5f' : '#80c354'); c.fillRect(X, Y, p, p);
      if (q.soil) { c.fillStyle = '#7a4a2f'; for (let k = 0; k < 3; k++) c.fillRect(X + p * .08, Y + p * (.22 + k * .28), p * .84, Math.max(1, p * .05)); }
      if (q.w > .02) { c.fillStyle = `rgba(28,74,140,${.42 * q.w})`; c.fillRect(X, Y, p, p); }
    }
    for (let y = n - 1; y >= 0; y--) for (let x = 0; x < n; x++) {
      const q = g.cell(x, y); if (!q.crop) continue;
      const z = q.crop === 'sweet' ? g.sweetSize(q) : 1, s = sprite(q.crop, q.g, Math.round(p * d), z), [X, Y] = this.pos(x, y), w = p * 1.5, k = this.calm ? 0 : Math.sin(t * 1.7 + x * .9 + y * .6) * .05;
      c.save(); c.translate(X, Y + p * .18); c.transform(1, 0, -k, 1, 0, 0); c.drawImage(s, -w / 2, -w * .62, w, w); c.restore();
      if (q.g >= 1 && p >= 26 && q.crop === 'tea') { c.font = `800 ${Math.max(11, p * .26)}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = '#123f2c'; c.strokeText(q.q, X, Y + p * .3); c.fillStyle = '#fff'; c.fillText(q.q, X, Y + p * .3); }
    }
    g.drones.forEach((r, i) => {
      if (i >= g.count) return; const k = r.act === 'move' ? r.t : 1, x = r.fx + (r.x - r.fx) * k, y = r.fy + (r.y - r.fy) * k;
      const [X, Y] = this.pos(r.act === 'move' ? x : r.x, r.act === 'move' ? y : r.y), S = Math.max(30, Math.min(p * .82, p * .56 + 20)); // 大小跟著格子走
      const dip = r.run && ['harvest', 'plant', 'till'].includes(r.act) ? Math.sin(Math.PI * r.t) * .6 : 0, bob = this.calm ? 0 : Math.sin(t * 3 + i * 2) * 1.5 * this.u;
      const off = g.count > 1 ? (i - (g.count - 1) / 2) * 4 * this.u : 0;
      drone(c, X + off, Y - 2, S, DRONES[i], r.run ? t : t * .25, S * .42 * (1 - dip) + bob, r.run && r.act === 'move' && r.t < 1 ? (r.x - r.fx) * .16 : 0);
    });
    for (const q of this.parts) { q.l -= dt; q.vy += 260 * this.u * dt; q.x += q.vx * dt; q.y += q.vy * dt; c.globalAlpha = Math.max(0, Math.min(1, q.l * 3)); c.fillStyle = q.c; c.beginPath(); c.arc(q.x, q.y, q.r, 0, TAU); c.fill(); }
    this.parts = this.parts.filter(q => q.l > 0);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const q of this.txt) { q.l -= dt; q.y -= 34 * this.u * dt; c.globalAlpha = Math.max(0, Math.min(1, q.l * 2.5)); c.font = `900 ${17 * this.u}px system-ui,sans-serif`; c.lineWidth = 4 * this.u; c.strokeStyle = '#14296b'; c.strokeText(q.s, q.x, q.y); c.fillStyle = q.c; c.fillText(q.s, q.x, q.y); }
    this.txt = this.txt.filter(q => q.l > 0); c.globalAlpha = 1;
  }
}
root.Art = { Scene, icon, drone, ART, COLORS, DRONES };
})(self);
