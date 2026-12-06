// v1.02: floor plans. A lot is no longer a coloured rectangle: each tenant format lays out its own room from the lot's
// shape (a newsstand's gondolas and till, a café's counter and tables, a restaurant's kitchen, bar, booths and tables, a
// lounge's reception, armchair groups and buffet), and a gate lounge has its seat blocks, podium and boarding lane.
// Pure and procedural: the same lot gives the same room, a lot that changes shape or tenant is laid out afresh, and
// nothing is saved. Both renderers draw from it; the sim does not read it.
// v1.03: drawn as a plan is drawn. A room has a shopfront of its own (open with a grille line, glazed with a doorway,
// or glazed with a splayed, set-back entry), a stock room or kitchen behind a partition with a door, and one of two
// or three arrangements per format; tables have chairs; wall shelving is in bays. A gate lounge is beam seating seat
// by seat, in bays that run along the glass or square to it. A restroom core has its two rooms, screened entries,
// cubicles, basins and a family room between.
import { Pt, dist, segDist } from './geom';
import { Shaped, frameOf, toWorld, toLocal } from './shapes';
import { GALLERY, ESC } from './config';

/** One piece of furniture or wall. `box`: four corners; `disc`: a centre and `r`; `line`: two ends and `w`.
 *  `c` is its tone: 0 a wall or partition, 1 furniture, 2 a counter or desk, 3 planting, 4 a seat block (with `n`
 *  seats along its first edge, backs on its first edge if `b`, else on the opposite one), 5 a dashed line on the
 *  floor, 6 glazing, 7 a floor of another finish (back of house), 8 a sanitary fitting.
 *  `h` is its height in the model (m). */
export interface Furn { t: 'box' | 'disc' | 'line'; pts: Pt[]; r?: number; w?: number; c: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; h: number; n?: number; b?: boolean }
type Tone = Furn['c'];

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; };

/** A room's own frame: `at(x, y)` with x along the front (0 to W) and y in from it (0 to D). */
interface Room { W: number; D: number; at: (x: number, y: number) => Pt; door: number }
function roomOf(pts: Pt[], door: Pt): Room | null {
  if (pts.length !== 4) return null;
  let bi = 0, bd = Infinity; for (let i = 0; i < 4; i++) { const d = segDist(door, pts[i], pts[(i + 1) % 4]); if (d < bd) { bd = d; bi = i; } }
  const A = pts[bi], B = pts[(bi + 1) % 4], C = pts[(bi + 2) % 4], E = pts[(bi + 3) % 4];
  const W = dist(A, B), D = (dist(A, E) + dist(B, C)) / 2; if (W < 1.5 || D < 1.5) return null;
  // (bilinear, so a lot that is not quite a rectangle still holds its furniture)
  const at = (x: number, y: number): Pt => { const u = x / W, v = y / D; return { x: (A.x * (1 - u) + B.x * u) * (1 - v) + (E.x * (1 - u) + C.x * u) * v, y: (A.y * (1 - u) + B.y * u) * (1 - v) + (E.y * (1 - u) + C.y * u) * v }; };
  const ux = (B.x - A.x) / W, uy = (B.y - A.y) / W; const dx = (door.x - A.x) * ux + (door.y - A.y) * uy;
  return { W, D, at, door: Math.max(1, Math.min(W - 1, dx)) };
}

/** The drawing tools of a room W by D: everything is clipped or dropped so that nothing leaves the room. */
function tools(W: number, D: number, at: (x: number, y: number) => Pt, out: Furn[], flip: boolean) {
  const X = (x: number) => (flip ? W - x : x);
  const box = (x0: number, y0: number, x1: number, y1: number, c: Tone, h: number) => { const a = Math.max(0.15, Math.min(x0, x1)), b = Math.min(W - 0.15, Math.max(x0, x1)), p = Math.max(0.15, Math.min(y0, y1)), q = Math.min(D - 0.15, Math.max(y0, y1)); if (b - a < 0.2 || q - p < 0.2) return;
    out.push({ t: 'box', pts: [at(X(a), p), at(X(b), p), at(X(b), q), at(X(a), q)], c, h }); };
  /** A box w by d about (x, y), turned by `ang`. */
  const rbox = (x: number, y: number, w: number, d: number, ang: number, c: Tone, h: number) => { const r = Math.hypot(w, d) / 2; if (x < r + 0.1 || x > W - r - 0.1 || y < r + 0.1 || y > D - r - 0.1) return false;
    const cs = Math.cos(ang), sn = Math.sin(ang); const k = (ox: number, oy: number) => at(X(x + ox * cs - oy * sn), y + ox * sn + oy * cs);
    out.push({ t: 'box', pts: [k(-w / 2, -d / 2), k(w / 2, -d / 2), k(w / 2, d / 2), k(-w / 2, d / 2)], c, h }); return true; };
  const disc = (x: number, y: number, r: number, c: Tone, h: number) => { if (x < r || x > W - r || y < r || y > D - r) return false; out.push({ t: 'disc', pts: [at(X(x), y)], r, c, h }); return true; };
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, c: Tone, h: number) => { const cl = (v: number, m: number) => Math.max(0, Math.min(m, v)); out.push({ t: 'line', pts: [at(X(cl(x0, W)), cl(y0, D)), at(X(cl(x1, W)), cl(y1, D))], w, c, h }); };
  /** A chair at (x, y) facing the angle `a`. */
  const chair = (x: number, y: number, a: number) => rbox(x, y, 0.44, 0.44, a, 1, 0.45);
  /** A round table with `n` chairs. */
  const round = (x: number, y: number, r: number, n: number, a0: number) => { if (!disc(x, y, r, 1, 0.75)) return; for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; chair(x + Math.cos(a) * (r + 0.36), y + Math.sin(a) * (r + 0.36), a); } };
  /** A square table w by d turned by `a`, a chair at each of two or four sides. */
  const square = (x: number, y: number, w: number, d: number, a: number, four: boolean) => { if (!rbox(x, y, w, d, a, 1, 0.75)) return; const cs = Math.cos(a), sn = Math.sin(a);
    for (const [ox, oy] of (four ? [[0, -1], [0, 1], [-1, 0], [1, 0]] : [[0, -1], [0, 1]])) { const rx = ox * (w / 2 + 0.34), ry = oy * (d / 2 + 0.34); chair(x + rx * cs - ry * sn, y + rx * sn + ry * cs, a); } };
  /** Wall shelving in bays along a line. */
  const bays = (x0: number, y0: number, x1: number, y1: number, depth: number, h: number) => { const L = Math.hypot(x1 - x0, y1 - y0); const n = Math.floor(L / 1.25); if (n < 1) return; const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    for (let i = 0; i < n; i++) { const s = (L - n * 1.25) / 2 + i * 1.25; const ax = x0 + ux * (s + 0.04), ay = y0 + uy * (s + 0.04), bx = x0 + ux * (s + 1.21), by = y0 + uy * (s + 1.21);
      if (Math.abs(ux) > Math.abs(uy)) box(ax, ay, bx, by + depth, 1, h); else box(ax, ay, bx + depth, by, 1, h); } };
  return { box, rbox, disc, line, chair, round, square, bays };
}

const memo = new Map<string, Furn[]>();
const keyOf = (id: string, kind: string, pts: Pt[]) => id + '|' + kind + '|' + pts.map(p => Math.round(p.x * 4) + ',' + Math.round(p.y * 4)).join(';');

/** The room a tenant fits into a lot. `kind` is the format's name (`Shop.kind`); `id` seeds the small variations. */
export function lotPlan(id: string, kind: string, pts: Pt[], door: Pt): Furn[] {
  const key = keyOf(id, kind, pts); const hit = memo.get(key); if (hit) return hit;
  const R = roomOf(pts, door); const out: Furn[] = [];
  if (R) {
    const { W, at } = R; const D0 = R.D; const seed = hash(id), s2 = hash(id + 'b'), s3 = hash(id + 'c'); const flip = seed > 0.5;
    const k = kind.toLowerCase(); const small = k.includes('kiosk') || k.includes('grab'); const eats = k.includes('restaurant');
    if (k === 'seating' || k === 'garden' || k === 'square') {   // v1.17: rooms of the airport's own, open to the walk: no shopfront, no walls
      const q = (x0: number, y0: number, x1: number, y1: number, c: Furn['c'], h: number, n?: number, b?: boolean) => { if (x1 - x0 < 0.4 || y1 - y0 < 0.3 || x0 < 0.2 || x1 > W - 0.2 || y1 > D0 - 0.2) return; out.push({ t: 'box', pts: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], c, h, ...(n ? { n, b } : {}) }); };
      const dk = (x: number, y: number, r: number, c: Furn['c'], h: number) => { if (x > r + 0.2 && x < W - r - 0.2 && y > r + 0.2 && y < D0 - r - 0.2) out.push({ t: 'disc', pts: [at(x, y)], r, c, h }); };
      if (k === 'seating') {   // (beam seating back to back in bays of six, a planter at each end of a row, a high table to work at)
        for (let y = 1.4, r = 0; y + 1.3 < D0 - 0.6; y += 3.1, r++) { let x = 1.2 + (r % 2) * 0.9;
          while (x + 3.3 < W - 1.0) { q(x, y, x + 3.3, y + 0.62, 4, 0.9, 6, false); q(x, y + 0.68, x + 3.3, y + 1.3, 4, 0.9, 6, true); x += 3.3 + 1.3; }
          dk(0.75, y + 0.65, 0.42, 3, 1.1); dk(W - 0.75, y + 0.65, 0.42, 3, 1.1); }
        if (D0 > 9 && W > 7) q(W / 2 - 2.2, D0 - 1.1, W / 2 + 2.2, D0 - 0.5, 2, 1.05);
      } else if (k === 'square') {   // v1.19: an open square under a lantern: stone paving, a feature in the middle, trees in a ring, benches round them, café tables at one end
        out.push({ t: 'box', pts: [at(0.2, 0.2), at(W - 0.2, 0.2), at(W - 0.2, D0 - 0.2), at(0.2, D0 - 0.2)], c: 7, h: 0 });
        const cx = W / 2, cy = D0 / 2, R = Math.min(W, D0) * 0.36;
        out.push({ t: 'disc', pts: [at(cx, cy)], r: Math.max(1.2, R * 0.28), c: 2, h: 0.45 }); out.push({ t: 'disc', pts: [at(cx, cy)], r: Math.max(0.5, R * 0.1), c: 0, h: 3.5 });
        const nT = Math.max(4, Math.round((2 * Math.PI * R) / 6));
        for (let i = 0; i < nT; i++) { const a = (i + 0.5 * seed) / nT * Math.PI * 2; const x = cx + Math.cos(a) * R * Math.max(1, W / D0 * 0.8), y = cy + Math.sin(a) * R; dk(x, y, 1.1, 3, 6);
          const bx = cx + Math.cos(a) * R * 0.62 * Math.max(1, W / D0 * 0.8), by = cy + Math.sin(a) * R * 0.62; if (i % 2 === 0) q(bx - 0.9, by - 0.25, bx + 0.9, by + 0.25, 4, 0.5, 3, false); }
        for (const ex of [1.6, W - 1.6]) for (let y = 2; y < D0 - 1.5; y += 2.6) { if (Math.hypot(ex - cx, y - cy) < R * 1.25) continue; dk(ex, y, 0.42, 1, 0.75); dk(ex - 0.75, y, 0.18, 1, 0.45); dk(ex + 0.75, y, 0.18, 1, 0.45); }
        for (const [x, y] of [[0.3, 0.3], [W - 0.3, 0.3], [W - 0.3, D0 - 0.3], [0.3, D0 - 0.3]]) out.push({ t: 'disc', pts: [at(x, y)], r: 0.3, c: 0, h: 12 });   // (the lantern's four columns)
      } else {   // (planting beds either side of a path from the walk, trees in them, benches along the path)
        out.push({ t: 'box', pts: [at(0.2, 0.2), at(W - 0.2, 0.2), at(W - 0.2, D0 - 0.2), at(0.2, D0 - 0.2)], c: 7, h: 0 });
        // (v1.18: a wide garden is several bays, each a pair of beds either side of its own path, with a lawn in every other bed)
        const nb = Math.max(1, Math.round(W / 15)), bw = W / nb;
        for (let b = 0; b < nb; b++) { const x0 = b * bw, sb = (seed + b * 0.37) % 1; const pw = Math.min(3, bw * 0.3), px = x0 + bw * (0.35 + 0.3 * sb);
          q(x0 + 0.5, 0.8, px - pw / 2, D0 - 0.5, 3, b % 2 ? 0.12 : 0.35); q(px + pw / 2, 0.8, x0 + bw - 0.5, D0 - 0.5, 3, b % 2 ? 0.35 : 0.12);
          for (let y = 2.2, i = 0; y < D0 - 1.6; y += 3.4 + s2, i++) { dk(Math.max(x0 + 1.8, x0 + (px - x0 - pw / 2) * (0.35 + 0.3 * ((i * 0.37 + sb) % 1))), y, 1.25, 3, 4.5); if ((i + b) % 2 === 0) dk(Math.min(x0 + bw - 1.8, px + pw / 2 + (x0 + bw - px - pw / 2) * (0.4 + 0.3 * ((i * 0.53 + s3) % 1))), y + 1.1, 1.4, 3, 5); }
          for (let y = 2.0; y + 1.7 < D0 - 1; y += 4.6) q(px - pw / 2 + 0.1, y, px - pw / 2 + 0.6, y + 1.7, 4, 0.5, 1, false);
          if (D0 > 12) { const cy = D0 * (0.4 + 0.2 * sb); out.push({ t: 'box', pts: [at(x0 + 0.5, cy - 1.1), at(x0 + bw - 0.5, cy - 1.1), at(x0 + bw - 0.5, cy + 1.1), at(x0 + 0.5, cy + 1.1)], c: 7, h: 0 }); } }   // (a cross path)
      }
      memo.set(key, out); return out;
    }
    const T = tools(W, D0, at, out, flip); const { box, rbox, disc, line, chair, round, square, bays } = T;
    const dr = flip ? W - R.door : R.door;
    // ---- the shell: party walls, and at the back a stock room (a kitchen, for a restaurant) behind a partition with its door
    const bh = small || k.includes('food hall') || k.includes('duty') ? 0 : eats ? Math.min(4.2, D0 * 0.27) : D0 > 8.5 && W > 4.5 ? Math.min(3.2, D0 * 0.2) : 0;
    const D = D0 - bh;   // (the depth the public sees)
    line(0, 0, 0, D0, 0.22, 0, 3); line(W, 0, W, D0, 0.22, 0, 3); line(0, D0, W, D0, 0.22, 0, 3);
    if (bh) { out.push({ t: 'box', pts: [at(0, D), at(W, D), at(W, D0), at(0, D0)], c: 7, h: 0 });
      const dx = eats ? W * 0.82 : W * (0.2 + 0.6 * s2); const d0 = Math.max(0.5, Math.min(W - 1.5, dx - 0.5));
      line(0, D, d0, D, 0.14, 0, 3); line(d0 + 1, D, W, D, 0.14, 0, 3); line(d0, D, d0 + 0.7, D + 0.7, 0.05, 0, 2.1);
      if (eats) { bays(0.3, D + 0.25, W * 0.7, D + 0.25, 0.75, 0.9); box(0.3, D0 - 1.0, W * 0.55, D0 - 0.3, 1, 0.9); box(W - 2.2, D0 - 2.0, W - 0.3, D0 - 0.3, 0, 2.4); }   // (the range, the prep bench, the cold room)
      else for (let x = 0.4; x + 0.6 < W - 0.4; x += 1.7) box(x, D + 0.8, x + 0.6, D0 - 0.35, 1, 2.1); }   // (racking)
    // ---- the shopfront: open with a grille line, glazed with a doorway, or glazed with a splayed, set-back entry
    const front = small ? 0 : k.includes('flagship') || k.includes('duty') || k.includes('food hall') ? 0 : Math.floor(s3 * 3);
    const open = front === 0 ? Math.min(W - 1.0, Math.max(2.4, W * 0.72)) : Math.min(W - 1.6, 2.6); const o0 = Math.max(0.5, Math.min(W - 0.5 - open, dr - open / 2)), o1 = o0 + open;
    let inY = 0;   // (how far in the doorway stands)
    if (front === 0) { line(0, 0, o0, 0, 0.22, 0, 3); line(o1, 0, W, 0, 0.22, 0, 3); line(o0, 0, o1, 0, 0.06, 5, 0); }
    else if (front === 1 || W < 7.5) { line(0, 0, o0, 0, 0.12, 6, 2.6); line(o1, 0, W, 0, 0.12, 6, 2.6); for (const x of [0, o0, o1, W]) box(x - 0.16, -0.1, x + 0.16, 0.34, 0, 3); }
    else { inY = 1.3; line(0, 0, o0 - 1.1, 0, 0.12, 6, 2.6); line(o1 + 1.1, 0, W, 0, 0.12, 6, 2.6); line(o0 - 1.1, 0, o0, inY, 0.12, 6, 2.6); line(o1 + 1.1, 0, o1, inY, 0.12, 6, 2.6); line(o0, inY, o1, inY, 0.06, 5, 0);
      for (const x of [0, W]) box(x - 0.16, -0.1, x + 0.16, 0.34, 0, 3); }
    const aisle = (x: number) => Math.abs(x - dr) < 1.3; const y0 = inY + 1.5;
    if (small) {
      // a counter across the lot with its back shelf and a till, and a queue rail
      const y = Math.min(D - 1.2, Math.max(1.2, D * 0.5)); box(W * 0.12, y, W * 0.88, y + 0.75, 2, 1.1); box(W * 0.12, y, W * 0.12 + 0.75, Math.min(D - 0.3, y + 2), 2, 1.1); bays(W * 0.2, D - 0.75, W * 0.9, D - 0.75, 0.5, 2);
      disc(W * 0.75, y + 0.38, 0.2, 1, 1.3); if (D > 4) line(W * 0.3, 0.9, W * 0.7, 0.9, 0.06, 5, 0);
    } else if (k.includes('caf')) {
      if (s2 > 0.5 && W > 6) {
        // an L of counter in a back corner with the machine on it, a banquette down the other wall, round tables between
        box(0.4, D - 2.0, W * 0.55, D - 1.2, 2, 1.1); box(0.4, D - 4.2, 1.2, D - 2.0, 2, 1.1); disc(0.8, D - 3.4, 0.28, 1, 1.4); bays(0.4, D - 0.7, W * 0.6, D - 0.7, 0.45, 2.1);
        box(W - 0.85, y0, W - 0.3, D - 0.5, 1, 0.5); for (let y = y0 + 0.6; y < D - 1; y += 1.5) { box(W - 1.6, y - 0.32, W - 0.95, y + 0.32, 1, 0.75); chair(W - 2.0, y, 0); }
        for (let y = y0 + 0.4; y < D - 3.2; y += 2.4) for (let x = 2.0 + ((Math.round(y / 2.4) % 2) ? 1.2 : 0); x < W - 3.2; x += 2.5) if (!aisle(x) || y > y0 + 2) round(x, y, 0.38, hash(id + x + y) > 0.55 ? 3 : 2, seed * 6);
      } else {
        // the counter and its display case across the back, a pick-up shelf, two-tops in rows
        box(W * 0.1, D - 2.0, W * 0.66, D - 1.2, 2, 1.1); box(W * 0.7, D - 2.0, W * 0.9, D - 1.2, 2, 1.35); bays(0.4, D - 0.7, W - 0.4, D - 0.7, 0.45, 2.1);
        for (let y = y0 + 0.2; y < D - 3.3; y += 2.1) for (let x = 1.4 + ((Math.round(y / 2.1) % 2) ? 1.1 : 0); x < W - 1.1; x += 2.2) if (!aisle(x)) square(x, y, 0.65, 0.65, (Math.round(x + y) % 2) ? Math.PI / 4 : 0, false);
        if (W > 8) { box(0.35, y0, 0.8, Math.min(D - 3, y0 + 3.5), 2, 1.05); for (let y = y0 + 0.4; y < Math.min(D - 3, y0 + 3.5); y += 0.75) disc(1.15, y, 0.18, 1, 0.75); }   // (a window bar with stools)
      }
    } else if (eats) {
      // the pass in front of the kitchen; a bar (down one side, or an island); booths down the other wall; tables between
      box(W * 0.2, D - 0.95, W * 0.7, D - 0.3, 2, 1.1); const island = s2 > 0.5 && W > 11 && D > 9;
      if (island) { const cx = W / 2, cy = Math.min(D - 4.2, y0 + 3.2); box(cx - 2.2, cy - 1.1, cx + 2.2, cy + 1.1, 2, 1.1); box(cx - 1.5, cy - 0.45, cx + 1.5, cy + 0.45, 1, 1.6);
        for (let x = cx - 1.9; x <= cx + 1.91; x += 0.76) { disc(x, cy - 1.5, 0.19, 1, 0.75); disc(x, cy + 1.5, 0.19, 1, 0.75); } for (const sx of [-2.6, 2.6]) for (const sy of [-0.5, 0.5]) disc(cx + sx, cy + sy, 0.19, 1, 0.75); }
      else { const bl = Math.min(7, D - y0 - 2.4); if (bl > 2.5 && W > 9) { box(0.5, y0, 1.25, y0 + bl, 2, 1.1); bays(0.28, y0, 0.28, y0 + bl, 0.18, 2.1); for (let y = y0 + 0.4; y < y0 + bl - 0.2; y += 0.8) disc(1.8, y, 0.19, 1, 0.75); } }
      if (W > 7) for (let y = y0; y + 1.9 < D - 1.4; y += 2.15) { box(W - 1.8, y, W - 0.35, y + 0.5, 1, 1.1); box(W - 1.8, y + 1.45, W - 0.35, y + 1.95, 1, 1.1); box(W - 1.6, y + 0.66, W - 0.5, y + 1.29, 1, 0.75); }
      const x0 = island ? 2.0 : (W > 9 ? 4.0 : 1.8), x1 = W - (W > 7 ? 3.4 : 1.4); const cyI = Math.min(D - 4.2, y0 + 3.2);
      for (let y = y0 + 0.6, r = 0; y < D - 2.2; y += 2.5, r++) for (let x = x0 + (r % 2 ? 1.2 : 0); x < x1; x += 2.6) { if (aisle(x) && y < y0 + 2.4) continue; if (island && Math.abs(x - W / 2) < 4 && Math.abs(y - cyI) < 2.6) continue;
        const v = hash(id + x + '/' + y); if (v > 0.66) round(x, y, 0.5, 4, v * 6); else square(x, y, 0.8, 0.8, v > 0.33 ? Math.PI / 4 : 0, true); }
      disc(Math.min(W - 0.8, dr + 1.6), inY + 0.8, 0.3, 2, 1.1);   // (the host's stand)
    } else if (k.includes('food hall')) {
      // counters round three sides, long shared tables in the middle
      for (let x = 0.6; x + 3.4 < W; x += 4.2) { box(x, D - 1.5, x + 3.4, D - 0.7, 2, 1.1); box(x + 0.2, D - 0.55, x + 3.2, D - 0.25, 1, 2); }
      for (let y = 2; y + 3 < D - 2.5; y += 4.4) { box(0.5, y, 1.3, y + 3, 2, 1.1); box(W - 1.3, y, W - 0.5, y + 3, 2, 1.1); }
      for (let x = 3.6; x + 0.8 < W - 3.2; x += 2.7) if (!aisle(x + 0.4)) { box(x, 2.2, x + 0.8, D - 3.6, 1, 0.75); for (let y = 2.6; y < D - 3.8; y += 0.8) { chair(x - 0.36, y, 0); chair(x + 1.16, y, 0); } }
    } else if (k.includes('lounge')) {
      // reception inside the door and a screen behind it; armchair groups; a dining corner by the buffet; a bar; daybeds by one wall
      box(dr - 1.3, y0 - 0.5, dr + 1.3, y0 + 0.25, 2, 1.1); line(Math.max(0.4, dr - 3.2), y0 + 1.6, Math.min(W - 0.4, dr + 3.2), y0 + 1.6, 0.15, 0, 2.2);
      box(W * 0.16, D - 1.3, W * 0.56, D - 0.55, 2, 1.0); for (let x = W * 0.2; x < W * 0.54; x += 0.9) disc(x, D - 0.92, 0.2, 8, 1.05);
      box(W * 0.66, D - 1.3, W * 0.9, D - 0.55, 2, 1.1); for (let x = W * 0.68; x < W * 0.9; x += 0.75) disc(x, D - 1.75, 0.19, 1, 0.75);
      const dine = D > 13 ? D - 5.2 : D - 2.6;
      if (D > 13) for (let x = 1.6; x < W * 0.6; x += 2.1) square(x, D - 3.4, 0.7, 0.7, 0, false);
      for (let y = y0 + 3.4, r = 0; y < dine; y += 3.3, r++) for (let x = 2.2 + (r % 2 ? 1.0 : 0); x < W - (W > 9 ? 3.8 : 1.8); x += 3.6) { const tw = hash(id + x + ':' + y) > 0.5 ? Math.PI / 4 : 0; disc(x, y, 0.42, 1, 0.4);
        for (let i = 0; i < 4; i++) { const a = tw + i * Math.PI / 2; rbox(x + Math.cos(a) * 1.08, y + Math.sin(a) * 1.08, 0.78, 0.74, a, 1, 0.8); } }
      if (W > 9) for (let y = y0 + 2.8; y + 1.8 < D - 2; y += 2.2) { box(W - 2.4, y, W - 0.55, y + 0.8, 1, 0.5); box(W - 1.0, y, W - 0.55, y + 0.8, 1, 0.8); disc(W - 0.85, y + 1.4, 0.26, 3, 0.9); }
      disc(0.9, y0 + 2.5, 0.45, 3, 1.4); disc(W - 0.9, y0 + 2.5, 0.45, 3, 1.4);
    } else if (k.includes('flagship')) {
      // an open front, a feature at the door, islands on a grid (some turned), wall bays, and a till island
      disc(dr, 2.0, 1.1, 2, 1.0); disc(dr, 2.0, 0.45, 1, 1.6);
      for (let y = 4.4, r = 0; y < D - 3.6; y += 3.5, r++) for (let x = 2.6 + (r % 2 ? 1.75 : 0); x < W - 2.2; x += 3.5) { if (Math.abs(x - dr) < 0.4 && y < 5) continue; const v = hash(id + x + 'f' + y);
        if (v > 0.7) disc(x, y, 0.85, 1, 1.2); else if (v > 0.4) rbox(x, y, 1.9, 0.9, Math.PI / 4, 1, 1.2); else box(x - 0.85, y - 0.85, x + 0.85, y + 0.85, 1, 1.2); }
      bays(0.3, 1.2, 0.3, D - 0.8, 0.5, 2.1); bays(W - 0.8, 1.2, W - 0.8, D - 0.8, 0.5, 2.1); bays(1.2, D - 0.8, W - 1.2, D - 0.8, 0.5, 2.1);
      box(W / 2 - 1.7, D - 2.9, W / 2 + 1.7, D - 2.1, 2, 1.1); if (W > 12) { box(W / 2 - 1.7, D - 2.1, W / 2 - 1.0, D - 1.5, 2, 1.1); box(W / 2 + 1.0, D - 2.1, W / 2 + 1.7, D - 1.5, 2, 1.1); }
    } else if (k.includes('duty')) {
      for (let y = 1.6; y < D - 1.4; y += 3) for (let x = 2 + ((Math.round(y / 3) % 2) ? 1.6 : 0); x < W - 1.6; x += 3.2) (hash(id + x + y) > 0.5 ? disc(x, y, 0.9, 1, 1.3) : box(x - 1.1, y - 0.55, x + 1.1, y + 0.55, 1, 1.3));
      box(W * 0.3, D - 1.2, W * 0.7, D - 0.5, 2, 1.1);
    } else {
      // a shop: the till beside the door; gondolas in rows square to the front, or on the slant, or tables for a
      // bookshop; shelving in bays round the walls
      const tx = Math.min(W - 2.9, Math.max(0.5, dr + 1.5)); box(tx, inY + 0.8, tx + 2.2, inY + 1.5, 2, 1.1); disc(tx + 1.7, inY + 1.15, 0.17, 1, 1.3);
      const v = Math.floor(s2 * 3);
      if (v === 0 || W < 6) { for (let x = 1.8; x + 0.9 < W - 1.5; x += 2.4) if (!aisle(x + 0.45)) { box(x, y0 + 1.2, x + 0.9, D - 1.9, 1, 1.5); disc(x + 0.45, y0 + 0.9, 0.36, 1, 1.5); } }
      else if (v === 1) { for (let y = y0 + 1.8, r = 0; y < D - 2; y += 2.3, r++) for (let x = 2.2 + (r % 2 ? 1.3 : 0); x < W - 2; x += 2.9) if (!aisle(x) || y > y0 + 3) rbox(x, y, 2.1, 0.8, Math.PI / 5, 1, 1.5); }
      else { for (let y = y0 + 1.6, r = 0; y < D - 2.2; y += 2.8, r++) for (let x = 2.3 + (r % 2 ? 1.4 : 0); x < W - 2; x += 3.0) if (!aisle(x) || y > y0 + 3) { if (hash(id + x + 't' + y) > 0.6) disc(x, y, 0.8, 1, 0.9); else box(x - 1.0, y - 0.6, x + 1.0, y + 0.6, 1, 0.9); } }
      bays(0.3, D - 0.75, W - 0.3, D - 0.75, 0.45, 2.1); bays(0.3, y0 + 0.6, 0.3, D - 1, 0.45, 2.1); bays(W - 0.75, y0 + 0.6, W - 0.75, D - 1, 0.45, 2.1);
    }
  }
  if (memo.size > 6000) memo.clear();
  memo.set(key, out); return out;
}

/** A gate lounge: beam seating in bays between the ways to the doors, each bay's rows back to back either along the
 *  glass or square to it; the podium by each door and the boarding lane's ropes; a charging bar at the window.
 *  `inner` is a point on the building's inside (which way the room faces); `doors` are the gates' doors along it;
 *  `seats` the seats it should hold. */
export function loungePlan(id: string, pts: Pt[], inner: Pt, doors: Pt[], seats: number): Furn[] {
  const key = keyOf(id, 'lounge' + seats + doors.length, pts); const hit = memo.get(key); if (hit) return hit;
  const out: Furn[] = [];
  if (pts.length === 4) {
    // the window wall is the long edge further from the building's inside
    const es = [0, 1, 2, 3].map(i => ({ i, L: dist(pts[i], pts[(i + 1) % 4]), d: segDist(inner, pts[i], pts[(i + 1) % 4]) })); const long = Math.max(...es.map(q => q.L));
    const win = es.filter(q => q.L > long * 0.6).sort((p, q) => q.d - p.d)[0];
    const A = pts[win.i], B = pts[(win.i + 1) % 4], C = pts[(win.i + 2) % 4], E = pts[(win.i + 3) % 4]; const W = dist(A, B), D = (dist(A, E) + dist(B, C)) / 2;
    if (W > 4 && D > 3) {
      const at = (x: number, y: number): Pt => { const u = x / W, v = y / D; return { x: (A.x * (1 - u) + B.x * u) * (1 - v) + (E.x * (1 - u) + C.x * u) * v, y: (A.y * (1 - u) + B.y * u) * (1 - v) + (E.y * (1 - u) + C.y * u) * v }; };
      const ux = (B.x - A.x) / W, uy = (B.y - A.y) / W; const dxs = doors.map(p => (p.x - A.x) * ux + (p.y - A.y) * uy).filter(x => x > 0.5 && x < W - 0.5).sort((a, b) => a - b);
      const box = (x0: number, y0: number, x1: number, y1: number, c: Tone, h: number) => { if (x1 - x0 < 0.3 || y1 - y0 < 0.2) return; out.push({ t: 'box', pts: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], c, h }); };
      // by each door: the podium with its back counter, and two ropes in from the door for the boarding lane
      for (const x of dxs) { box(x + 1.0, 0.7, x + 2.6, 1.4, 2, 1.1); box(x + 1.2, 0.2, x + 2.4, 0.45, 2, 1.4); for (const o of [-0.9, 0.9]) out.push({ t: 'line', pts: [at(x + o, 0.3), at(x + o, Math.min(D - 0.4, 5.5))], w: 0.08, c: 5, h: 0 }); }
      // the bays of seating: the stretches of the room between the ways to its doors
      const S = 0.55, DS = 0.58;   // (a seat's width on its beam, and its depth)
      const spans: [number, number][] = []; { let x = 0.9; for (const q of dxs) { if (q - 1.6 - x > 2.2) spans.push([x, q - 1.6]); x = Math.max(x, q + 3.0); } if (W - 0.9 - x > 2.2) spans.push([x, W - 0.9]); }
      let left = seats;
      /** A pair of beams back to back from (x, y), `n` seats long, along the glass or square to it. */
      const pair = (x: number, y: number, n: number, sq: boolean) => { const L = n * S;
        const q = (x0: number, y0: number, x1: number, y1: number, b: boolean): Furn => sq ? { t: 'box', pts: [at(x0, y0), at(x0, y1), at(x1, y1), at(x1, y0)], c: 4, h: 0.9, n, b } : { t: 'box', pts: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], c: 4, h: 0.9, n, b };
        if (sq) { out.push(q(x, y, x + DS, y + L, false), q(x + DS + 0.06, y, x + 2 * DS + 0.06, y + L, true)); } else { out.push(q(x, y, x + L, y + DS, false), q(x, y + DS + 0.06, x + L, y + 2 * DS + 0.06, true)); } left -= 2 * n; };
      spans.forEach(([a, b], si) => { const sq = D > 6.5 && hash(id + 's' + si) > 0.45;
        if (sq) { const len = D - 2.6; const per = Math.min(10, Math.floor(len / S)); if (per < 3) return; const blocks = len > 11 * S + 1.6 ? 2 : 1; const nb = blocks === 2 ? Math.min(8, Math.floor((len - 1.4) / 2 / S)) : per;
          for (let x = a + 0.2; x + 2 * DS + 0.06 <= b && left > 0; x += 2 * DS + 0.06 + 1.5) for (let k = 0; k < blocks && left > 0; k++) { const n = Math.min(nb, Math.ceil(left / 2)); if (n >= 2) pair(x, 1.9 + k * (nb * S + 1.4), n, true); }
        } else for (let y = 2.0; y + 2 * DS + 0.06 < D - 0.5 && left > 0; y += 2 * DS + 0.06 + 1.5) for (let x = a; x + 3 * S <= b && left > 0;) { const n = Math.min(8, Math.floor((b - x) / S), Math.ceil(left / 2)); if (n < 3) break; pair(x, y, n, false); x += n * S + 1.3; }
      });
      const lane = (x: number) => dxs.some(q => x > q - 1.6 && x < q + 3.0);
      // at the window between doors: a charging bar with stools
      for (let x = 2.5; x + 3.2 < W - 2; x += 9) if (!lane(x) && !lane(x + 3.2)) { box(x, 0.35, x + 3.2, 0.75, 2, 1.05); for (let q = x + 0.4; q < x + 3.2; q += 0.8) out.push({ t: 'disc', pts: [at(q, 1.15)], r: 0.18, c: 1, h: 0.75 }); }
      for (let x = 0.7; x < W; x += Math.max(6, W - 1.4)) out.push({ t: 'disc', pts: [at(Math.min(W - 0.7, x), D - 0.7)], r: 0.4, c: 3, h: 1.3 });
    }
  }
  if (memo.size > 6000) memo.clear();
  memo.set(key, out); return out;
}

/** v1.03: a restroom core. Two rooms side by side, each entered from the front past a screen wall (no door), with
 *  cubicles along the back wall and basins on a counter along the wall between; where there is width for it, a
 *  family room and a cleaner's store stand between the two. `inner` is a point on the side people come from. */
export function corePlan(id: string, pts: Pt[], inner: Pt): Furn[] {
  const key = keyOf(id, 'core', pts); const hit = memo.get(key); if (hit) return hit;
  const R = roomOf(pts, inner); const out: Furn[] = [];
  if (R && R.W >= 5 && R.D >= 3.2) {
    const { W, D, at } = R; const { box, disc, line } = tools(W, D, at, out, false);
    const mid = W > 13 ? Math.min(3.4, W * 0.2) : 0; const hw = (W - mid) / 2;   // (each room's width)
    line(0, 0, 0, D, 0.22, 0, 3); line(W, 0, W, D, 0.22, 0, 3); line(0, D, W, D, 0.22, 0, 3);
    const room = (x0: number, dir: 1 | -1) => { const X = (x: number) => x0 + dir * x;   // (x from the room's outer wall towards the middle)
      // the front wall with the way in at the outer end, and the screen that hides the room from the walk
      line(X(1.7), 0, X(hw), 0, 0.22, 0, 3); if (D > 4) line(X(0), Math.min(1.9, D * 0.4), X(Math.min(2.4, hw - 1.2)), Math.min(1.9, D * 0.4), 0.14, 0, 2.4);
      line(X(hw), 0, X(hw), D, 0.16, 0, 3);
      // (a deep, narrow room: cubicles down the outer wall instead, basins down the middle one)
      if (D > hw * 2.2 && hw > 3.2) { const y1 = D - 0.3, ys = 3.0; const n = Math.max(1, Math.floor((y1 - ys) / 0.95)); const ch = (y1 - ys) / n;
        line(X(1.55), ys, X(1.55), y1, 0.05, 0, 2);
        for (let i = 0; i < n; i++) { const a = ys + i * ch; line(X(0.15), a, X(1.55), a, 0.05, 0, 2); const p0 = X(0.25), p1 = X(0.8); box(Math.min(p0, p1), a + ch / 2 - 0.2, Math.max(p0, p1), a + ch / 2 + 0.2, 8, 0.45); line(X(1.55), a + 0.12, X(1.95), a + 0.5, 0.04, 0, 2); }
        const a = X(hw - 0.75), b = X(hw - 0.18); box(Math.min(a, b), 2.6, Math.max(a, b), D - 1.2, 2, 0.85); for (let y = 3.0; y < D - 1.4; y += 0.85) disc(X(hw - 0.46), y, 0.17, 8, 0.9);
        return; }
      // cubicles along the back wall: partitions, a door leaf, a pan
      const cd = Math.min(1.6, D * 0.42); const n = Math.max(1, Math.floor((hw - 0.3) / 0.95)); const cw = (hw - 0.3) / n;
      line(X(0.15), D - cd, X(hw - 0.15), D - cd, 0.05, 0, 2);
      for (let i = 0; i < n; i++) { const a = 0.15 + i * cw; if (i) line(X(a), D - cd, X(a), D, 0.05, 0, 2); const m = X(a + cw / 2); box(m - 0.2, D - 0.75, m + 0.2, D - 0.22, 8, 0.45); line(X(a + 0.12), D - cd, X(a + 0.5), D - cd - 0.4, 0.04, 0, 2); }
      // basins on a counter along the middle wall (or under the front wall in a shallow room)
      const by0 = Math.min(1.9, D * 0.4) + 0.5, by1 = D - cd - 1.0;
      if (by1 - by0 > 1.2) { const a = X(hw - 0.75), b = X(hw - 0.18); box(Math.min(a, b), by0, Math.max(a, b), by1, 2, 0.85); for (let y = by0 + 0.45; y < by1 - 0.2; y += 0.8) disc(X(hw - 0.46), y, 0.17, 8, 0.9); }
      else if (hw > 3.4) { const a = X(2.1), b = X(hw - 0.4); box(Math.min(a, b), 0.2, Math.max(a, b), 0.7, 2, 0.85); for (let x = 2.5; x < hw - 0.6; x += 0.8) disc(X(x), 0.45, 0.16, 8, 0.9); } };
    room(0, 1); room(W, -1);
    if (mid) { const a = hw, b = hw + mid; line(a, 0, a + 0.4, 0, 0.22, 0, 3); line(a + 1.4, 0, b, 0, 0.22, 0, 3); line(a + 0.4, 0, a + 1.1, 0.7, 0.04, 0, 2); line(a, D * 0.55, b, D * 0.55, 0.12, 0, 3);
      box((a + b) / 2 - 0.2, D * 0.55 - 0.8, (a + b) / 2 + 0.2, D * 0.55 - 0.25, 8, 0.45); disc(b - 0.5, 0.6, 0.17, 8, 0.9); box(a + 0.3, D - 0.9, b - 0.3, D - 0.3, 1, 1.8); }
  }
  if (memo.size > 6000) memo.clear();
  memo.set(key, out); return out;
}

/** v1.03: what stands in the middle of the walk: every 27 m or so a bank of flight screens, a planter with a bench
 *  round it, a seating island or an information desk, by turns. `a` to `b` is the walk's centreline; `skip` are the
 *  stretches (distances from `a`) the moving walkways take. */
export function spinePlan(id: string, a: Pt, b: Pt, skip: [number, number][]): Furn[] {
  const L = dist(a, b); const key = keyOf(id, 'spine' + skip.map(q => Math.round(q[0])).join('.'), [a, b]); const hit = memo.get(key); if (hit) return hit;
  const out: Furn[] = [];
  if (L > 40) { const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L; const at = (s: number, d: number): Pt => ({ x: a.x + ux * s - uy * d, y: a.y + uy * s + ux * d });
    const box = (s0: number, d0: number, s1: number, d1: number, c: Tone, h: number, n?: number, bk?: boolean) => out.push({ t: 'box', pts: [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)], c, h, ...(n ? { n, b: bk } : {}) });
    const n = Math.floor(L / 27);
    for (let i = 0; i < n; i++) { const s = (L - (n - 1) * 27) / 2 + i * 27; if (skip.some(q => s > q[0] - 4 && s < q[1] + 4)) continue;
      const v = Math.floor(hash(id + 'sp' + i) * 4);
      if (v === 0) { box(s - 1.5, -0.22, s + 1.5, 0.22, 2, 2.2); box(s - 2.6, -0.3, s - 2.0, 0.3, 3, 0.8); box(s + 2.0, -0.3, s + 2.6, 0.3, 3, 0.8); }   // (flight screens, back to back)
      else if (v === 1) { out.push({ t: 'disc', pts: [at(s, 0)], r: 1.5, c: 1, h: 0.45 }, { t: 'disc', pts: [at(s, 0)], r: 1.0, c: 3, h: 1.6 }); }   // (a planter with a bench round it)
      else if (v === 2) { box(s - 1.65, -0.61, s + 1.65, -0.03, 4, 0.9, 6, false); box(s - 1.65, 0.03, s + 1.65, 0.61, 4, 0.9, 6, true); }   // (a seating island)
      else { out.push({ t: 'disc', pts: [at(s, 0)], r: 1.3, c: 2, h: 1.1 }, { t: 'disc', pts: [at(s, 0)], r: 0.7, c: 7, h: 0 }); } }   // (an information desk)
  }
  if (memo.size > 6000) memo.clear();
  memo.set(key, out); return out;
}

/** v1.07: the structural grid of a terminal module, on its own frame (so it bends and tapers with it): bays of about
 *  9 m along a concourse (a common terminal bay, 30 ft) with a row of columns at each wall and each side of the walk
 *  (`spineW` wide); halls span further, 12 m by about 20 m. `us` along the building, `vs` across, `pt(u, v)` in the
 *  world. Null for a hub, a free area, or anything that is no terminal module. */
export function gridOf(zn: Shaped & { type: string }, spineW = 9): { us: number[]; vs: number[]; L: number; S: number; conc: boolean; pt: (u: number, v: number) => Pt } | null {
  if (zn.sides || zn.poly || !['concourse', 'checkin', 'claim', 'security', 'passport'].includes(zn.type)) return null;
  const F = frameOf(zn); const horiz = F.w >= F.h; const L = horiz ? F.w : F.h, S = horiz ? F.h : F.w; const conc = zn.type === 'concourse';
  const pt = (u: number, v: number) => toWorld(zn, horiz ? { x: F.x + u, y: F.y + v } : { x: F.x + v, y: F.y + u });
  const bay = conc ? 9 : 12; const n = Math.max(1, Math.round(L / bay)); const us: number[] = []; for (let i = 0; i <= n; i++) us.push(Math.max(0.6, Math.min(L - 0.6, i * L / n)));
  let vs: number[];
  if (conc) vs = S > spineW + 10 ? [0.6, S / 2 - spineW / 2 - 0.6, S / 2 + spineW / 2 + 0.6, S - 0.6] : [0.6, S - 0.6];
  else { const m = Math.max(1, Math.round(S / 20)); vs = []; for (let i = 0; i <= m; i++) vs.push(Math.max(0.6, Math.min(S - 0.6, i * S / m))); }
  return { us, vs, L, S, conc, pt };
}

/** v1.31: tree columns. Under a high roof the inner columns give way to trees at twice the bay: a trunk to where the
 *  ordinary ceiling was, then four boughs raking out to carry the roof at the quarter points of the bay (the way a long
 *  span is carried on few supports: Stuttgart, Stansted, Madrid T4). `TREES` is proportion, not a standard: tuning. */
export const TREES = { /** bays of the ordinary grid to a tree */ every: 2, /** how far a bough reaches, of the tree's bay */ reach: 0.27, /** the trunk and a bough, m across */ trunk: 0.9, bough: 0.34, /** at most this far across the building, m */ across: 7 };
export interface Tree { /** the foot of the trunk */ base: Pt; /** where the boughs meet the roof */ arms: Pt[] }
/** The trees of a high concourse or great hall, and the rows of the grid they stand in place of (`rows`: values of
 *  `gridOf(...).vs`). Null where the building is not high or has no grid. */
export function treesOf(zn: Shaped & { type: string; tall?: boolean }, spineW = 9): { trees: Tree[]; rows: number[] } | null {
  if (!zn.tall || (zn.type !== 'concourse' && zn.type !== 'checkin')) return null; const G = gridOf(zn, spineW); if (!G) return null;
  const inner = G.vs.slice(1, -1); const rows = inner.length ? inner : G.vs.slice();
  const bay = G.L / (G.us.length - 1); const n = Math.max(1, Math.round((G.us.length - 1) / TREES.every)); const step = G.L / n; const ru = Math.min(step * TREES.reach, bay * 0.9);
  const cl = (x: number, hi: number) => Math.max(0.6, Math.min(hi - 0.6, x)); const trees: Tree[] = [];
  for (const v of rows) { const gaps = G.vs.filter(w => w !== v).map(w => Math.abs(w - v)); const rv = Math.min(TREES.across, Math.min(...gaps, G.S) * 0.4);
    for (let i = 0; i < n; i++) { const u = (i + 0.5) * step; const arms: Pt[] = [];
      for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) arms.push(G.pt(cl(u + du * ru, G.L), cl(v + dv * rv, G.S)));
      trees.push({ base: G.pt(u, v), arms }); } }
  return { trees, rows };
}

/** v1.07: a moving walkway from its four corners: the pallet bed, a glass balustrade down each side, a comb plate at
 *  each end. */
export function walkwayPlan(pts: Pt[]): Furn[] {
  if (pts.length !== 4) return [];
  let [a, b, c, e] = pts; if (dist(a, b) < dist(a, e)) [a, b, c, e] = [b, c, e, a];   // (a to b the long way)
  const len = dist(a, b); const mx = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); const t = Math.min(0.2, 1.6 / len);
  return [{ t: 'box', pts: [a, b, c, e], c: 1, h: 0.12 }, { t: 'box', pts: [a, mx(a, b, t), mx(e, c, t), e], c: 2, h: 0.16 }, { t: 'box', pts: [mx(a, b, 1 - t), b, c, mx(e, c, 1 - t)], c: 2, h: 0.16 },
    { t: 'line', pts: [mx(a, b, t), mx(a, b, 1 - t)], w: 0.1, c: 6, h: 1.0 }, { t: 'line', pts: [mx(e, c, t), mx(e, c, 1 - t)], w: 0.1, c: 6, h: 1.0 }];
}

/**
 * v1.25: one floor plate of a lounge tower, over a lot of four corners: the lot's outline turned `turn`° a floor (one way
 * and the other by turns, and never more than half the angle of the lot's own diagonal, so a long bar turns less than a
 * square), brought in until it lies inside the lot, then stepped in `step` a floor (`grow` puts some back: the terrace
 * slab and its balustrade). The plan and the model both draw from it, so no floor ever hangs over the room next door.
 */
export function towerPlate(pts: Pt[], k: number, turn: number, step: number, grow = 0, extra = 0): Pt[] {
  const c = { x: (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4, y: (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4 };
  const e0 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), e1 = Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y);
  const lim = 0.5 * Math.atan2(Math.min(e0, e1), Math.max(e0, e1));
  const a = (k % 2 ? 1 : -1) * Math.min((turn * k * Math.PI) / 180, lim) + (extra * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const q = pts.map(p => ({ x: (p.x - c.x) * ca - (p.y - c.y) * sa, y: (p.x - c.x) * sa + (p.y - c.y) * ca }));
  // the largest scale at which every turned corner is inside the lot (a convex quad: inside every edge)
  let f = 1;
  for (let i = 0; i < 4; i++) { const u = pts[i], v = pts[(i + 1) % 4]; const nx = v.y - u.y, ny = -(v.x - u.x); const d0 = (c.x - u.x) * nx + (c.y - u.y) * ny;
    for (const p of q) { const d = p.x * nx + p.y * ny; if (d0 * d < 0 && Math.abs(d) > 1e-9) f = Math.min(f, Math.abs(d0 / d)); } }
  const sc = f * Math.max(0.3, 0.9 - step * k + grow);
  return q.map(p => ({ x: c.x + p.x * sc, y: c.y + p.y * sc }));
}

/** v1.28: a great hall's gallery: `bays` are its floor (each a quad: the edge over the hall first, then the wall), `land`
 *  and `flight` the stair up to it in front of its first bay (the flight's first edge is its top), `foot` where the
 *  stair starts on the hall floor, `furn` what stands on it, `z` its floor above the hall's. */
export interface Gallery { bays: Pt[][]; land: Pt[]; flight: Pt[]; foot: Pt; furn: Furn[]; area: number; depth: number; z: number }
const galMemo = new Map<string, Gallery | null>();
/**
 * The gallery of a great hall `z`, along the long wall away from `entry` (the middle of the edge passengers come in
 * by: the kerb's). Null where the hall is no great hall with a gallery, or is too small for one. A café: two-tops along
 * the balustrade looking down on the hall, round tables behind, a banquette along the wall, the counter in the middle
 * bay. Set out on the hall's straight frame and carried onto its true shape, so it follows a bend or a twist.
 */
export function galleryOf(z: Shaped & { id: number; type: string; tall?: boolean; gallery?: boolean }, entry?: Pt): Gallery | null {
  if (z.type !== 'checkin' || !z.tall || !z.gallery || z.sides || z.poly) return null;
  const key = [z.id, z.x, z.y, z.w, z.h, z.rot ?? 0, z.bend ?? 0, z.twist ?? 0, entry ? Math.round(entry.x) + ',' + Math.round(entry.y) : ''].join('|');
  const hit = galMemo.get(key); if (hit !== undefined) return hit;
  const F = frameOf(z), horiz = !!(z.bend || z.taper || z.twist) || F.w >= F.h, long = horiz ? F.w : F.h, across = horiz ? F.h : F.w;
  const done = (g: Gallery | null) => { if (galMemo.size > 400) galMemo.clear(); galMemo.set(key, g); return g; };
  if (across < GALLERY.across || long < GALLERY.long) return done(null);
  const P = (q: number, t: number) => toWorld(z, horiz ? { x: F.x + q, y: F.y + t } : { x: F.x + t, y: F.y + q });
  let far = true; if (entry) { const le = toLocal(z, entry); far = (horiz ? le.y - F.y : le.x - F.x) < across / 2; }
  const G = Math.max(GALLERY.min, Math.min(GALLERY.max, across * GALLERY.depth)), D = G - 0.5, len = Math.min(GALLERY.span, long - 2 * GALLERY.inset), start = (long - len) / 2;
  /** A point of the gallery: `q` along it from its start, `y` in from its edge over the hall (negative: out over the hall). */
  const A = (q: number, y: number) => P(start + q, far ? across - G + y : G - y);
  const n = Math.max(1, Math.round(len / GALLERY.bay)), W = len / n; const furn: Furn[] = []; const bays: Pt[][] = [];
  const cafe = Math.floor(n / 2), sx0 = 0.6, sx1 = 3.0;   // (the stair lands at the edge of the first bay, between sx0 and sx1)
  for (let i = 0; i < n; i++) { const q0 = i * W; const at = (x: number, y: number) => A(q0 + x, y); bays.push([at(0, 0), at(W, 0), at(W, D), at(0, D)]);
    const T = tools(W, D, at, furn, false);
    // the balustrade: glass along the edge over the hall, open where the stair lands
    if (i === 0) { T.line(0, 0.12, sx0, 0.12, 0.08, 6, 1.1); T.line(sx1, 0.12, W, 0.12, 0.08, 6, 1.1); } else T.line(0, 0.12, W, 0.12, 0.08, 6, 1.1);
    if (i === 0) T.line(0, 0.12, 0, D, 0.08, 6, 1.1); if (i === n - 1) T.line(W, 0.12, W, D, 0.08, 6, 1.1);
    // two-tops along the edge, looking down on the hall
    for (let x = 1.6; x < W - 1; x += 2.6) if (i > 0 || x > sx1 + 1.2) T.square(x, 1.55, 0.7, 0.7, 0, false);
    // round tables behind them, where the gallery is deep enough
    if (D >= 8.5) for (let x = 2.2; x < W - 1.6; x += 3.6) T.round(x, D / 2 + 0.3, 0.5, 4, (hash(z.id + 'g' + i) + x) % 1.5);
    if (i === cafe) {   // the counter, with its back bar on the wall
      T.box(1.4, D - 3.3, W - 1.4, D - 2.5, 2, 1.1); T.box(1.4, D - 1.0, W - 1.4, D - 0.3, 1, 2.1); for (let x = 2.2; x < W - 2; x += 1.1) T.disc(x, D - 3.9, 0.18, 1, 0.75);
    } else {   // a banquette along the wall, a small table and a chair to each pair of seats
      const ns = Math.floor((W - 2) / 0.62); if (ns > 0) furn.push({ t: 'box', pts: [at(1, D - 1.0), at(W - 1, D - 1.0), at(W - 1, D - 0.3), at(1, D - 0.3)], c: 4, h: 0.45, n: ns, b: false });
      for (let x = 1.7; x < W - 1.4; x += 1.86) { T.disc(x, D - 1.7, 0.3, 1, 0.75); T.chair(x, D - 2.45, 0); } } }
  // the stair: a landing level with the gallery outside its first bay, and a flight down along the edge to the hall floor
  const run = GALLERY.up / 0.52, y0 = -2.6, y1 = -0.1;
  const land = [A(sx0, y0), A(sx1, y0), A(sx1, y1 + 0.2), A(sx0, y1 + 0.2)], flight = [A(sx1, y0), A(sx1, y1), A(sx1 + run, y1), A(sx1 + run, y0)];
  furn.push({ t: 'box', pts: [...land.slice(0, 2), A(sx1 + run, y0), A(sx1 + run, y1), A(sx1, y1), A(sx0, y1)].filter((_, k) => k !== 1 && k !== 4), c: 7, h: 0.02 });
  for (let x = sx1; x <= sx1 + run + 0.01; x += run / 16) furn.push({ t: 'line', pts: [A(x, y0), A(x, y1)], w: 0.06, c: 5, h: 0 });
  return done({ bays, land, flight, foot: A(sx1 + run + 1.4, (y0 + y1) / 2), furn, area: len * D, depth: D, z: GALLERY.up });
}

/**
 * v1.34: an escalator bank as it is drawn: two escalators either side of a stair, each from its foot (`a`, on the lower
 * level) to its top (`b`), the one going up on the far side from the lift (people keep right), the well they rise
 * through, and the lift beside it. The plan, the model and the section read it; the sim rides `Core` itself.
 */
export interface Bank { esc: { a: Pt; b: Pt; up: boolean }[]; stair: { a: Pt; b: Pt }; well: Pt[]; lift: Pt[]; dir: Pt; n: Pt; run: number }
export function bankPlan(k: { run: number; dir: Pt; n: Pt; top: Pt; foot: Pt; well: Pt[]; lift: Pt[] }): Bank | null {
  if (!k.run) return null; const c = { x: (k.top.x + k.foot.x) / 2, y: (k.top.y + k.foot.y) / 2 }; const h = k.run / 2;
  const P = (u: number, v: number): Pt => ({ x: c.x + k.dir.x * u + k.n.x * v, y: c.y + k.dir.y * u + k.n.y * v }); const off = ESC.stair / 2 + ESC.width / 2;
  return { esc: [{ a: P(-h, -off), b: P(h, -off), up: true }, { a: P(-h, off), b: P(h, off), up: false }], stair: { a: P(-h, 0), b: P(h, 0) }, well: k.well, lift: k.lift, dir: k.dir, n: k.n, run: k.run };
}
