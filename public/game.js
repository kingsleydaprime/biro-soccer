// Physics and rules. Shared by the page and the server, so there is no DOM in here.
export const W = 1000, H = 640;          // desk size in world units
export const T = {                       // tuning knobs: change these to change the feel
  L: 220, R: 9,                   // biro length and half-thickness
  com: 0.08,                      // how far the balance point sits towards the cover
  capLen: 0.34,                   // share of the biro the cover takes up
  mu: 1300,                       // table friction
  capGrip: 1.6,                   // extra friction under the cover
  capDead: 0.38,                  // how much of a flick survives when you hit the cover
  tailKick: 1.25,                 // extra snap when you hit the bottom
  gap: W / 4,                     // start: on the quarter lines, so 2 quarters between them and 1 behind each
  bounce: 0.62, rub: 0.2,          // biro-on-biro collision
  vmax: 2150                      // finger speed at full pull
};
export const TAIL = -T.L * (0.5 + T.com), CAP = T.L * (0.5 - T.com), CAP0 = CAP - T.L * T.capLen;
export const INERTIA = T.L * T.L / 12;   // mass is 1
export const DT = 1 / 1200;
export const SPOTS = (() => {            // points where the biro rests on the desk
  const s = [], n = 11; let sum = 0;
  for (let i = 0; i < n; i++) { const d = TAIL + (CAP - TAIL) * i / (n - 1), w = d > CAP0 ? T.capGrip : 1; s.push([d, w]); sum += w; }
  return s.map(([d, w]) => [d, w / sum]);
})();
export const mkPen = (x, y, a) => ({ x, y, a, vx: 0, vy: 0, w: 0, off: false, t: 0 });
export const onDesk = (x, y) => x > 0 && x < W && y > 0 && y < H;
export const zone = d => d > CAP0 ? 'cover' : d < TAIL + T.L * 0.3 ? 'bottom' : 'middle';

// Flick at distance d along the biro, in unit direction (nx,ny), power 0..1.
// Far from the balance point, more of the finger's push becomes spin.
export function flick(p, d, nx, ny, power) {
  const rx = Math.cos(p.a) * d, ry = Math.sin(p.a) * d, rn = rx * ny - ry * nx;
  let j = T.vmax * power / (1 + rn * rn / INERTIA);
  if (zone(d) === 'cover') j *= T.capDead;
  if (zone(d) === 'bottom') j *= T.tailKick;
  p.vx += nx * j; p.vy += ny * j; p.w += rn * j / INERTIA;
}
export function friction(p) {
  const c = Math.cos(p.a), s = Math.sin(p.a); let fx = 0, fy = 0, tq = 0;
  for (const [d, w] of SPOTS) {
    const rx = c * d, ry = s * d;
    if (!onDesk(p.x + rx, p.y + ry)) continue;   // hanging over the edge: no grip
    const vx = p.vx - p.w * ry, vy = p.vy + p.w * rx, k = -T.mu * w / (Math.hypot(vx, vy) + 6);
    fx += vx * k; fy += vy * k; tq += rx * vy * k - ry * vx * k;
  }
  p.vx += fx * DT; p.vy += fy * DT; p.w += tq / INERTIA * DT;
}
export const ends = p => [TAIL + T.R, CAP - T.R].map(d => [p.x + Math.cos(p.a) * d, p.y + Math.sin(p.a) * d]);
export function nearest(px, py, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)));
  return [a[0] + dx * t, a[1] + dy * t];
}
export function collide(p, q) {          // returns how hard they knocked
  const A = ends(p), B = ends(q); let best = null;
  const tryIt = (a, b) => { const g = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!best || g < best.g) best = { a, b, g }; };
  for (const e of A) tryIt(e, nearest(e[0], e[1], B));
  for (const e of B) tryIt(nearest(e[0], e[1], A), e);
  const { a, b, g } = best;
  if (g >= 2 * T.R || g === 0) return 0;
  const nx = (b[0] - a[0]) / g, ny = (b[1] - a[1]) / g, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, fix = (2 * T.R - g) / 2;
  p.x -= nx * fix; p.y -= ny * fix; q.x += nx * fix; q.y += ny * fix;
  const ax = mx - p.x, ay = my - p.y, bx = mx - q.x, by = my - q.y;
  const vx = q.vx - q.w * by - p.vx + p.w * ay, vy = q.vy + q.w * bx - p.vy - p.w * ax;
  const vn = vx * nx + vy * ny; if (vn >= 0) return 0;
  const push = (ux, uy, j) => {
    p.vx -= ux * j; p.vy -= uy * j; p.w -= (ax * uy - ay * ux) * j / INERTIA;
    q.vx += ux * j; q.vy += uy * j; q.w += (bx * uy - by * ux) * j / INERTIA;
  };
  const mass = (ux, uy) => 1 / (2 + ((ax * uy - ay * ux) ** 2 + (bx * uy - by * ux) ** 2) / INERTIA);
  const j = -(1 + T.bounce) * vn * mass(nx, ny); push(nx, ny, j);
  const tx = -ny, ty = nx, vt = vx * tx + vy * ty;
  push(tx, ty, Math.max(-T.rub * j, Math.min(T.rub * j, -vt * mass(tx, ty))));
  return -vn;
}
export function step(pens) {
  let knock = 0;
  for (const p of pens) {
    if (p.off) { p.t += DT; if (p.t > 0.5) { p.vx = p.vy = p.w = 0; } }
    else friction(p);
    p.x += p.vx * DT; p.y += p.vy * DT; p.a += p.w * DT;
    if (!p.off && !onDesk(p.x, p.y)) {           // balance point past the edge: it tips over
      p.off = true;
      const ox = p.x <= 0 ? -1 : p.x >= W ? 1 : 0, oy = p.y <= 0 ? -1 : p.y >= H ? 1 : 0;
      if (p.vx * ox + p.vy * oy < 150) { p.vx += ox * 150; p.vy += oy * 150; }
      const v = Math.hypot(p.vx, p.vy), m = Math.min(1, 260 / v); p.vx *= m; p.vy *= m; p.w = Math.max(-5, Math.min(5, p.w));
    }
  }
  if (!pens[0].off && !pens[1].off) knock = collide(pens[0], pens[1]);
  return knock;
}
export const still = pens => pens.every(p => p.off ? p.t > 0.5 : Math.hypot(p.vx, p.vy) + Math.abs(p.w) * T.L / 2 < 6);
export const startPens = () => [mkPen(W / 2 - T.gap, H / 2, Math.PI / 2), mkPen(W / 2 + T.gap, H / 2, Math.PI / 2)];

// ---- rules
export const WIN = 3;
export const NONE = -1;
// Run a shot to the end. The cap is a safety net: real shots settle in about 2 seconds.
export function simulate(pens) { let n = 0; while (!still(pens) && n++ < 10 / DT) step(pens); }
// What happens after a shot by `turn` has settled.
export function resolve(pens, turn, score) {
  const other = 1 - turn, a = pens[turn].off, b = pens[other].off;
  if (!a && !b) return { pens, score, turn: other, over: NONE };
  if (a && b) return { pens: startPens(), score, turn: other, over: NONE };      // both off: nobody scores
  const w = b ? turn : other, s = [...score]; s[w]++;
  return { pens: startPens(), score: s, turn: 1 - w, over: s[w] >= WIN ? w : NONE };   // the loser flicks next
}
