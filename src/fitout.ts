// v1.02: floor plans. A lot is no longer a coloured rectangle: each tenant format lays out its own room from the lot's
// shape (a newsstand's gondolas and till, a café's counter and tables, a restaurant's kitchen, bar, booths and tables, a
// lounge's reception, armchair groups and buffet), and a gate lounge has its seat blocks, podium and boarding lane.
// Pure and procedural: the same lot gives the same room, a lot that changes shape or tenant is laid out afresh, and
// nothing is saved. Both renderers draw from it; the sim does not read it.
import { Pt, dist, segDist } from './geom';

/** One piece of furniture or wall. `box`: four corners; `disc`: a centre and `r`; `line`: two ends and `w`.
 *  `c` is its tone: 0 a wall or partition, 1 furniture, 2 a counter or desk, 3 planting, 4 a seat block (with `n`
 *  seats along its first edge), 5 a dashed line on the floor. `h` is its height in the model (m). */
export interface Furn { t: 'box' | 'disc' | 'line'; pts: Pt[]; r?: number; w?: number; c: 0 | 1 | 2 | 3 | 4 | 5; h: number; n?: number }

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

const memo = new Map<string, Furn[]>();
const keyOf = (id: string, kind: string, pts: Pt[]) => id + '|' + kind + '|' + pts.map(p => Math.round(p.x * 4) + ',' + Math.round(p.y * 4)).join(';');

/** The room a tenant fits into a lot. `kind` is the format's name (`Shop.kind`); `id` seeds the small variations. */
export function lotPlan(id: string, kind: string, pts: Pt[], door: Pt): Furn[] {
  const key = keyOf(id, kind, pts); const hit = memo.get(key); if (hit) return hit;
  const R = roomOf(pts, door); const out: Furn[] = [];
  if (R) {
    const { W, D, at } = R; const seed = hash(id); const flip = seed > 0.5; const X = (x: number) => (flip ? W - x : x);
    const box = (x0: number, y0: number, x1: number, y1: number, c: Furn['c'], h: number, n?: number) => { const a = Math.max(0.15, Math.min(x0, x1)), b = Math.min(W - 0.15, Math.max(x0, x1)), p = Math.max(0.15, Math.min(y0, y1)), q = Math.min(D - 0.15, Math.max(y0, y1)); if (b - a < 0.2 || q - p < 0.2) return;
      out.push({ t: 'box', pts: [at(X(a), p), at(X(b), p), at(X(b), q), at(X(a), q)], c, h, ...(n ? { n } : {}) }); };
    const disc = (x: number, y: number, r: number, c: Furn['c'], h: number) => { if (x < r || x > W - r || y < r || y > D - r) return; out.push({ t: 'disc', pts: [at(X(x), y)], r, c, h }); };
    const line = (x0: number, y0: number, x1: number, y1: number, w: number, c: Furn['c'], h: number) => out.push({ t: 'line', pts: [at(X(x0), y0), at(X(x1), y1)], w, c, h });
    // the shell: three walls, and a shopfront open either side of the door
    const dr = flip ? W - R.door : R.door; const open = Math.min(W - 1.2, Math.max(2.4, W * 0.55)); const o0 = Math.max(0.6, Math.min(W - 0.6 - open, dr - open / 2)), o1 = o0 + open;
    line(0, 0, 0, D, 0.25, 0, 3); line(W, 0, W, D, 0.25, 0, 3); line(0, D, W, D, 0.25, 0, 3);
    if (o0 > 0.3) line(0, 0, o0, 0, 0.25, 0, 3); if (o1 < W - 0.3) line(o1, 0, W, 0, 0.25, 0, 3);
    const k = kind.toLowerCase(); const aisle = (x: number) => Math.abs(x - dr) < 1.3;
    const table = (x: number, y: number, seats: number) => { disc(x, y, 0.42, 1, 0.75); for (let i = 0; i < seats; i++) { const a = (i / seats) * Math.PI * 2 + seed * 3; disc(x + Math.cos(a) * 0.78, y + Math.sin(a) * 0.78, 0.2, 1, 0.45); } };
    const four = (x: number, y: number) => { box(x - 0.45, y - 0.45, x + 0.45, y + 0.45, 1, 0.75); for (const [ox, oy] of [[-0.75, 0], [0.75, 0], [0, -0.75], [0, 0.75]]) disc(x + ox, y + oy, 0.2, 1, 0.45); };
    if (k.includes('kiosk') || k.includes('grab')) {
      // a counter across the lot with its back shelf, and a queue rail
      const y = Math.min(D - 1.2, Math.max(1.2, D * 0.5)); box(W * 0.15, y, W * 0.85, y + 0.8, 2, 1.1); box(W * 0.2, D - 0.7, W * 0.8, D - 0.2, 1, 2);
      if (D > 4) line(W * 0.3, 0.9, W * 0.7, 0.9, 0.1, 5, 0);
    } else if (k.includes('caf')) {
      // the counter and display at the back, loose tables in front
      box(W * 0.12, D - 2.0, W * 0.7, D - 1.1, 2, 1.1); box(W * 0.74, D - 2.0, W * 0.9, D - 1.1, 2, 1.3); box(0.3, D - 0.75, W - 0.3, D - 0.25, 1, 2.1);
      for (let y = 1.6; y < D - 3.4; y += 2.3) for (let x = 1.5 + ((Math.round(y / 2.3) % 2) ? 1.1 : 0); x < W - 1.2; x += 2.3) if (!aisle(x)) table(x, y, 2 + (hash(id + x + y) > 0.6 ? 1 : 0));
    } else if (k.includes('restaurant')) {
      // a kitchen across the back with its pass, a bar down one side, booths down the other, tables between
      const kd = Math.min(4, D * 0.26); box(0.3, D - kd, W - 0.3, D - 0.25, 0, 3); box(W * 0.25, D - kd - 0.9, W * 0.75, D - kd - 0.25, 2, 1.1);
      const bl = Math.min(7, D - kd - 3); if (bl > 2.5 && W > 9) { box(0.9, 1.6, 1.6, 1.6 + bl, 2, 1.1); for (let y = 2; y < 1.4 + bl; y += 0.9) disc(2.15, y, 0.2, 1, 0.75); }
      if (W > 7) for (let y = 1.5; y + 1.9 < D - kd - 1.2; y += 2.3) { box(W - 1.75, y, W - 0.4, y + 0.5, 1, 1.1); box(W - 1.75, y + 1.4, W - 0.4, y + 1.9, 1, 1.1); box(W - 1.55, y + 0.65, W - 0.6, y + 1.25, 1, 0.75); }
      for (let y = 2.2; y < D - kd - 2; y += 2.7) for (let x = (W > 9 ? 4.2 : 1.8); x < W - (W > 7 ? 3.2 : 1.4); x += 2.7) if (!aisle(x) || y > 4) four(x, y);
    } else if (k.includes('food hall')) {
      // counters round three sides, long shared tables in the middle
      for (let x = 0.6; x + 3.4 < W; x += 4.2) box(x, D - 1.5, x + 3.4, D - 0.6, 2, 1.1);
      for (let y = 2; y + 3 < D - 2.5; y += 4.4) { box(0.5, y, 1.4, y + 3, 2, 1.1); box(W - 1.4, y, W - 0.5, y + 3, 2, 1.1); }
      for (let x = 3.6; x + 0.8 < W - 3.2; x += 2.6) if (!aisle(x + 0.4)) { box(x, 2.2, x + 0.8, D - 3.6, 1, 0.75); for (let y = 2.6; y < D - 3.8; y += 0.9) { disc(x - 0.4, y, 0.19, 1, 0.45); disc(x + 1.2, y, 0.19, 1, 0.45); } }
    } else if (k.includes('lounge')) {
      // reception inside the door and a screen behind it; armchair groups; a buffet and bar at the back; recliners by one wall
      box(dr - 1.2, 1.0, dr + 1.2, 1.8, 2, 1.1); line(Math.max(0.4, dr - 3), 3.0, Math.min(W - 0.4, dr + 3), 3.0, 0.15, 0, 2.2);
      box(W * 0.2, D - 1.3, W * 0.62, D - 0.5, 2, 1.0); box(W * 0.68, D - 1.3, W * 0.85, D - 0.5, 2, 1.1); for (let x = W * 0.69; x < W * 0.85; x += 0.8) disc(x, D - 1.75, 0.2, 1, 0.75);
      for (let y = 4.6; y < D - 3.4; y += 3.5) for (let x = 2.2; x < W - (W > 9 ? 3.6 : 1.8); x += 3.5) { disc(x, y, 0.45, 1, 0.4); for (const [ox, oy] of [[-1.05, 0], [1.05, 0], [0, -1.05], [0, 1.05]]) box(x + ox - 0.36, y + oy - 0.36, x + ox + 0.36, y + oy + 0.36, 1, 0.8); }
      if (W > 9) for (let y = 4.2; y + 1.7 < D - 2; y += 2.1) { box(W - 2.3, y, W - 0.6, y + 0.75, 1, 0.6); disc(W - 0.95, y + 1.25, 0.3, 3, 0.9); }
      disc(0.9, 3.9, 0.45, 3, 1.4); disc(W - 0.9, 3.9, 0.45, 3, 1.4);
    } else if (k.includes('flagship')) {
      // an open front, a feature at the door, islands on a grid, wall bays, and a till island at the back
      disc(dr, 2.0, 1.1, 2, 1.0);
      for (let y = 4.2; y < D - 3.6; y += 3.5) for (let x = 2.4 + ((Math.round(y / 3.5) % 2) ? 1.7 : 0); x < W - 2; x += 3.5) if (Math.abs(x - dr) > 0.4 || y > 5) box(x - 0.85, y - 0.85, x + 0.85, y + 0.85, 1, 1.2);
      for (let y = 1.2; y + 2 < D - 0.8; y += 2.5) { box(0.3, y, 0.8, y + 2, 1, 2.1); box(W - 0.8, y, W - 0.3, y + 2, 1, 2.1); }
      for (let x = 1.2; x + 2 < W - 1; x += 2.5) box(x, D - 0.8, x + 2, D - 0.3, 1, 2.1);
      box(W / 2 - 1.6, D - 2.9, W / 2 + 1.6, D - 2.1, 2, 1.1);
    } else if (k.includes('duty')) {
      for (let y = 1.6; y < D - 1.4; y += 3) for (let x = 2 + ((Math.round(y / 3) % 2) ? 1.6 : 0); x < W - 1.6; x += 3.2) (hash(id + x + y) > 0.5 ? disc(x, y, 0.9, 1, 1.3) : box(x - 1.1, y - 0.55, x + 1.1, y + 0.55, 1, 1.3));
      box(W * 0.3, D - 1.2, W * 0.7, D - 0.5, 2, 1.1);
    } else {
      // a shop: the till beside the door, gondolas in rows, shelving round the walls
      box(Math.min(W - 2.8, Math.max(0.5, dr + 1.5)), 0.9, Math.min(W - 0.6, Math.max(2.7, dr + 3.7)), 1.6, 2, 1.1);
      for (let x = 1.8; x + 0.9 < W - 1.5; x += 2.5) if (!aisle(x + 0.45)) box(x, 2.6, x + 0.9, D - 2.0, 1, 1.5);
      box(0.3, D - 0.75, W - 0.3, D - 0.3, 1, 2.1); for (let y = 2.4; y + 1.8 < D - 1; y += 2.2) { box(0.3, y, 0.75, y + 1.8, 1, 2.1); box(W - 0.75, y, W - 0.3, y + 1.8, 1, 2.1); }
    }
  }
  if (memo.size > 6000) memo.clear();
  memo.set(key, out); return out;
}

/** A gate lounge: seat blocks back to back in rows along the window, an aisle either side of the way to the door, the
 *  podium by the door and the boarding lane's ropes, a charging bar at the window. `inner` is a point on the building's
 *  inside (which way the room faces); `doors` are the gates' doors along it; `seats` the seats it should hold. */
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
      const ux = (B.x - A.x) / W, uy = (B.y - A.y) / W; const dxs = doors.map(p => (p.x - A.x) * ux + (p.y - A.y) * uy).filter(x => x > 0.5 && x < W - 0.5);
      const box = (x0: number, y0: number, x1: number, y1: number, c: Furn['c'], h: number, n?: number) => { if (x1 - x0 < 0.3 || y1 - y0 < 0.2) return; out.push({ t: 'box', pts: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], c, h, ...(n ? { n } : {}) }); };
      // by each door: the podium, and two ropes in from the door for the boarding lane
      for (const x of dxs) { box(x + 1.0, 0.7, x + 2.6, 1.4, 2, 1.1); for (const o of [-0.9, 0.9]) out.push({ t: 'line', pts: [at(x + o, 0.3), at(x + o, Math.min(D - 0.4, 5.5))], w: 0.08, c: 5, h: 0 }); }
      const lane = (x: number) => dxs.some(q => x > q - 1.6 && x < q + 3.0);
      // seat rows: pairs back to back, 0.55 m a seat, in blocks of up to eight with a gap between blocks
      let left = seats; const rows: number[] = []; for (let y = 2.0; y + 1.2 < D - 0.6; y += 2.7) rows.push(y);
      for (const y of rows) { let x = 0.9;
        while (x + 1.7 < W - 0.9 && left > 0) { let n = 0; while (n < 8 && x + (n + 1) * 0.55 < W - 0.9 && !lane(x + (n + 1) * 0.55) && !lane(x + n * 0.55)) n++;
          if (n >= 3) { const take = Math.min(n, Math.ceil(left / 2)); box(x, y, x + take * 0.55, y + 0.55, 4, 0.9, take); box(x, y + 0.62, x + take * 0.55, y + 1.17, 4, 0.9, take); left -= take * 2; x += n * 0.55 + 1.3; }
          else x += 0.55 * Math.max(1, n) + 0.6; } }
      // at the window between doors: a charging bar with stools
      for (let x = 2.5; x + 3.2 < W - 2; x += 9) if (!lane(x) && !lane(x + 3.2)) { box(x, 0.35, x + 3.2, 0.75, 2, 1.05); for (let q = x + 0.4; q < x + 3.2; q += 0.8) out.push({ t: 'disc', pts: [at(q, 1.15)], r: 0.18, c: 1, h: 0.75 }); }
      for (let x = 0.7; x < W; x += Math.max(6, W - 1.4)) out.push({ t: 'disc', pts: [at(Math.min(W - 0.7, x), D - 0.7)], r: 0.4, c: 3, h: 1.3 });
    }
  }
  if (memo.size > 6000) memo.clear();
  memo.set(key, out); return out;
}
