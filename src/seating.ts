// v1.12: people use what is drawn. A passenger waiting at a gate sits in a seat of that gate's lounge (fitout.ts lays
// the seats out; the lounge fills seat by seat as its flight's passengers arrive, and the ones it has no seat for
// stand where the sim put them), and one in a café, restaurant or lounge sits at one of its chairs or stools.
// Pure and read-only, as traffic.ts is for cars: the sim's passengers do not move; both renderers ask where to draw
// them.
import type { Sim, Pax } from './sim';
import { Pt, pointInPoly, segDist } from './geom';
import { heart } from './shapes';
import { lotPlan, loungePlan, towerPlate, galleryOf, Gallery, Furn } from './fitout';
import { TOWER, ESC, LEVELS } from './config';

/** The places to sit in a room's furniture: every seat of a beam, every chair, stool and armchair. */
export function seatsOf(fs: Furn[]): Pt[] {
  const out: Pt[] = []; const mx = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  for (const f of fs) {
    if (f.t === 'box' && f.c === 4 && f.n) { const [p0, p1, p2, p3] = f.pts; const t = f.b ? 0.62 : 0.38;   // (forward of the back)
      for (let i = 0; i < f.n; i++) out.push(mx(mx(p0, p1, (i + 0.5) / f.n), mx(p3, p2, (i + 0.5) / f.n), t)); }
    else if (f.t === 'box' && f.c === 1 && (f.h === 0.45 || f.h === 0.8)) { const w = Math.hypot(f.pts[1].x - f.pts[0].x, f.pts[1].y - f.pts[0].y), d = Math.hypot(f.pts[3].x - f.pts[0].x, f.pts[3].y - f.pts[0].y);
      if (Math.max(w, d) < 0.9) out.push({ x: (f.pts[0].x + f.pts[2].x) / 2, y: (f.pts[0].y + f.pts[2].y) / 2 }); }
    else if (f.t === 'disc' && f.c === 1 && (f.r ?? 1) <= 0.2) out.push(f.pts[0]);
  }
  return out;
}

const inQuad = (q: Pt, p: Pt[], tol: number) => { let sgn = 0; for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4]; const L = Math.hypot(b.x - a.x, b.y - a.y) || 1; const c = ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / L; if (Math.abs(c) <= tol) continue; if (!sgn) sgn = Math.sign(c); else if (Math.sign(c) !== sgn) return false; } return true; };
const quadArea = (p: Pt[]) => Math.abs(p.reduce((t, q, i) => { const n = p[(i + 1) % p.length]; return t + q.x * n.y - n.x * q.y; }, 0)) / 2;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** The order a room's seats are taken in: spread through the room, not row by row (a stride coprime to their number). */
function order(n: number): number[] { if (n < 3) return [...Array(n).keys()]; let st = Math.max(1, Math.round(n * 0.618)); while (gcd(st, n) !== 1) st++; return [...Array(n).keys()].map(k => (k * st) % n); }

interface Rooms { byGate: Map<string, number>; seats: Pt[][]; /** v1.32: each lounge's outline */ quads: Pt[][]; /** and, by gate id, the outline of a lounge of more than four corners (a band on a bend) */ floors: Map<string, Pt[]>; lots: Map<string, Pt[]> }
let roomsOf: { d: unknown; rooms: Rooms } | null = null;
/** v1.16: the gate lounges of a layout: which lounge each gate's door is in (`byGate`, by gate id) and each lounge's
 *  seats in the order they are taken. Cached per derive. The sim counts seats from it. */
export function lounges(d: Sim['d']): Rooms {
  if (!roomsOf || roomsOf.d !== d) { const byGate = new Map<string, number>(); const seats: Pt[][] = []; const quads: Pt[][] = []; const floors = new Map<string, Pt[]>();
    for (const z of d.zones) { if (z.type !== 'concourse') continue; const f = d.frames.get(z.id); if (!f) continue;
      for (const it of f.items) { if (it.k !== 'hold') continue;
        // (v1.32: on a bend the lounge is a band of many corners: no seats are drawn in it yet, but the sim's waiting
        //  passengers stand on its floor)
        if (it.pts.length > 4 && it.closed) { for (const q of d.gates) if (q.zone.id === z.id && !floors.has(q.id) && (pointInPoly(q.door, it.pts) || it.pts.some((a, i) => segDist(q.door, a, it.pts[(i + 1) % it.pts.length]) < 3))) floors.set(q.id, it.pts); continue; }
        if (it.pts.length !== 4) continue;
        const gs = d.gates.filter(q => q.zone.id === z.id && inQuad(q.door, it.pts, 3)); if (!gs.length) continue;
        const plan = loungePlan(z.id + ':' + Math.round(it.pts[0].x) + ',' + Math.round(it.pts[0].y), it.pts, heart(z), gs.map(q => q.door), Math.round(quadArea(it.pts) / 1.7));
        const pts = seatsOf(plan); const o = order(pts.length); seats.push(o.map(i => pts[i])); quads.push(it.pts); for (const q of gs) if (!byGate.has(q.id)) byGate.set(q.id, seats.length - 1); } }
    roomsOf = { d, rooms: { byGate, seats, quads, floors, lots: new Map() } }; }
  return roomsOf.rooms;
}
let galsOf: { d: unknown; m: Map<number, { level: number; g: Gallery; seats: Pt[] }> } | null = null;
/** v1.28: the galleries of a layout, by their hall's id: the gallery and its seats in the order they are taken. Cached
 *  per derive. The sim counts seats from it. */
export function galleries(d: Sim['d']): Map<number, { level: number; g: Gallery; seats: Pt[] }> {
  if (!galsOf || galsOf.d !== d) { const m = new Map<number, { level: number; g: Gallery; seats: Pt[] }>();
    for (const z of d.zones) { if (z.type !== 'checkin' || !z.tall || !z.gallery) continue; const f = d.frames.get(z.id);
      const g = galleryOf(z, f ? { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 } : undefined); if (!g) continue;
      const pts = seatsOf(g.furn); const o = order(pts.length); m.set(z.id, { level: z.level, g, seats: o.map(i => pts[i]) }); }
    galsOf = { d, m }; }
  return galsOf.m;
}
/** Where a passenger is drawn. `up` (v1.25): in a lounge tower, the floor above the roof they are on (0 the first, the tower's
 *  number of floors for the viewing deck); absent for anyone in the building itself. */
export type Seat = Pt & { up?: number; /** (v1.28: on a gallery: its floor above the level's) */ z?: number };
let last: { d: unknown; t: number; n: number; map: Map<number, Seat> } | null = null;

/** Where each seated passenger is drawn, by passenger id. Anyone not in the map is drawn where the sim has them. */
export function seating(sim: Sim): Map<number, Seat> {
  const d = sim.d;
  if (last && last.d === d && last.t === sim.t && last.n === sim.pax.length) return last.map;
  const R = lounges(d); const map = new Map<number, Seat>(); const occ = new Map<Pt[], Set<number>>();
  /** A passenger's own seat (by id), or the next free one after it: so nobody changes seat because someone else left. */
  const sit = (p: { id: number }, pts: Pt[]) => { const n = pts.length; if (!n) return; let o = occ.get(pts); if (!o) occ.set(pts, o = new Set()); if (o.size >= n) return;
    let k = (p.id * 7) % n; while (o.has(k)) k = (k + 1) % n; o.add(k); map.set(p.id, pts[k]); };
  const ps = sim.pax.filter(p => p.stage === 'dwell' || p.stage === 'gallery' || (p.stage === 'shopping' && p.shop)).sort((a, b) => a.id - b.id);
  for (const p of ps) {
    if (p.stage === 'gallery') { const G = p.gal !== undefined ? galleries(d).get(p.gal) : undefined; if (!G) continue; sit(p, G.seats); const at = map.get(p.id); if (at) map.set(p.id, { ...at, z: G.g.z }); continue; }
    if (p.stage === 'dwell' && p.seatLot !== undefined) { const sh = (d.shops.get(p.flight.gate.zone.id) ?? []).find(q => q.id === p.seatLot); if (!sh) continue;   // (v1.17: in open seating near the gate)
      let pts = R.lots.get(sh.id); if (!pts) { const all = seatsOf(lotPlan(sh.id, sh.kind, sh.pts, sh.door)); const o = order(all.length); pts = o.map(i => all[i]); R.lots.set(sh.id, pts); } sit(p, pts); }
    else if (p.stage === 'dwell') { const h = R.byGate.get(p.flight.gate.id); if (h === undefined || p.stood) continue; sit(p, R.seats[h]); }
    else { const sh = p.shop!; if (sh.type === 'shop' || p.browse !== undefined) continue;   // (in a shop one stands and looks)
      // v1.25: a lounge tower's guests use all of it: one in every (floors + 1) stays in the room at its foot; the rest are
      // out on a terrace (the slab of the floor below, outside their own floor's glass) or up on the viewing deck, each
      // at a place of their own
      if (sh.use === 'tower' && sh.floors && sh.pts.length === 4) { const k = (p as { deck?: boolean }).deck ? sh.floors : (p.id * 3) % (sh.floors + 1);
        if (k > 0) { const deck = k >= sh.floors; const h = (n: number) => { const x = Math.sin(p.id * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
          const bil = (q: Pt[], u: number, v: number): Pt => ({ x: (q[0].x * (1 - u) + q[1].x * u) * (1 - v) + (q[3].x * (1 - u) + q[2].x * u) * v, y: (q[0].y * (1 - u) + q[1].y * u) * (1 - v) + (q[3].y * (1 - u) + q[2].y * u) * v });
          let at: Pt | null = null;
          if (deck) at = bil(towerPlate(sh.pts, sh.floors - 1, TOWER.turn, TOWER.step, 0.04), 0.08 + 0.84 * h(1), 0.08 + 0.84 * h(2));
          else { const glass = towerPlate(sh.pts, k, TOWER.turn, TOWER.step), slab = towerPlate(sh.pts, k - 1, TOWER.turn, TOWER.step, 0.06); const c = bil(glass, 0.5, 0.5);
            for (let t = 0; t < 8 && !at; t++) { const e = Math.floor(h(3 + t) * 4) % 4, a = glass[e], b = glass[(e + 1) % 4], f = 0.06 + 0.88 * h(11 + t); const m = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
              const dd = Math.hypot(m.x - c.x, m.y - c.y) || 1; const q = { x: m.x + ((m.x - c.x) / dd) * 1.3, y: m.y + ((m.y - c.y) / dd) * 1.3 }; if (inQuad(q, slab, 0) && !inQuad(q, glass, 0)) at = q; } }
          if (at) { map.set(p.id, { ...at, up: k }); continue; } } }
      let pts = R.lots.get(sh.id); if (!pts) { const all = seatsOf(lotPlan(sh.id, sh.kind, sh.pts, sh.door)); const o = order(all.length); pts = o.map(i => all[i]); R.lots.set(sh.id, pts); }
      sit(p, pts); }
  }
  last = { d, t: sim.t, n: sim.pax.length, map };
  return map;
}

/** v1.34: where a passenger on an escalator bank is drawn: on the up or the down escalator (or in the lift), at the
 *  height they have climbed to. Null for anyone else. Read-only. */
export function rideSpot(sim: { d: { cores: { run: number; dir: Pt; n: Pt; top: Pt; foot: Pt; lift: Pt[] }[] } }, p: Pax): { x: number; y: number; z: number; lift: boolean } | null {
  if (p.esc === undefined || !p.path.length) return null; const k = sim.d.cores[p.esc]; if (!k || !k.run) return null;
  const up = p.level === 0; const from = up ? k.foot : k.top, to = up ? k.top : k.foot; const total = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const s = Math.max(0, Math.min(total, total - Math.hypot(to.x - p.x, to.y - p.y))); const f = Math.max(0, Math.min(1, (s - ESC.land) / k.run));
  const z = LEVELS[p.level].z0 + (LEVELS[p.pathLv[0]].z0 - LEVELS[p.level].z0) * f; const lift = p.id % ESC.liftOf === 0;
  if (lift) { const c = { x: (k.lift[0].x + k.lift[2].x) / 2, y: (k.lift[0].y + k.lift[2].y) / 2 }; const e = Math.max(0, Math.min(1, Math.min(s, total - s) / ESC.land)); const a = s < total / 2 ? from : to;
    return { x: a.x + (c.x - a.x) * e, y: a.y + (c.y - a.y) * e, z, lift }; }
  // (keeping right: the escalator going up is on the bank's far side from its lift, the one going down beside it)
  const side = (up ? -1 : 1) * (ESC.stair / 2 + ESC.width / 2) * Math.max(0, Math.min(1, Math.min(s, total - s) / ESC.land));
  return { x: p.x + k.n.x * side, y: p.y + k.n.y * side, z, lift };
}
