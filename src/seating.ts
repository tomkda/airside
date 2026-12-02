// v1.12: people use what is drawn. A passenger waiting at a gate sits in a seat of that gate's lounge (fitout.ts lays
// the seats out; the lounge fills seat by seat as its flight's passengers arrive, and the ones it has no seat for
// stand where the sim put them), and one in a café, restaurant or lounge sits at one of its chairs or stools.
// Pure and read-only, as traffic.ts is for cars: the sim's passengers do not move; both renderers ask where to draw
// them.
import type { Sim } from './sim';
import { Pt } from './geom';
import { heart } from './shapes';
import { lotPlan, loungePlan, Furn } from './fitout';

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

interface Rooms { byGate: Map<string, number>; seats: Pt[][]; lots: Map<string, Pt[]> }
let roomsOf: { d: unknown; rooms: Rooms } | null = null;
/** v1.16: the gate lounges of a layout: which lounge each gate's door is in (`byGate`, by gate id) and each lounge's
 *  seats in the order they are taken. Cached per derive. The sim counts seats from it. */
export function lounges(d: Sim['d']): Rooms {
  if (!roomsOf || roomsOf.d !== d) { const byGate = new Map<string, number>(); const seats: Pt[][] = [];
    for (const z of d.zones) { if (z.type !== 'concourse') continue; const f = d.frames.get(z.id); if (!f) continue;
      for (const it of f.items) { if (it.k !== 'hold' || it.pts.length !== 4) continue;
        const gs = d.gates.filter(q => q.zone.id === z.id && inQuad(q.door, it.pts, 3)); if (!gs.length) continue;
        const plan = loungePlan(z.id + ':' + Math.round(it.pts[0].x) + ',' + Math.round(it.pts[0].y), it.pts, heart(z), gs.map(q => q.door), Math.round(quadArea(it.pts) / 1.7));
        const pts = seatsOf(plan); const o = order(pts.length); seats.push(o.map(i => pts[i])); for (const q of gs) if (!byGate.has(q.id)) byGate.set(q.id, seats.length - 1); } }
    roomsOf = { d, rooms: { byGate, seats, lots: new Map() } }; }
  return roomsOf.rooms;
}
let last: { d: unknown; t: number; n: number; map: Map<number, Pt> } | null = null;

/** Where each seated passenger is drawn, by passenger id. Anyone not in the map is drawn where the sim has them. */
export function seating(sim: Sim): Map<number, Pt> {
  const d = sim.d;
  if (last && last.d === d && last.t === sim.t && last.n === sim.pax.length) return last.map;
  const R = lounges(d); const map = new Map<number, Pt>(); const occ = new Map<Pt[], Set<number>>();
  /** A passenger's own seat (by id), or the next free one after it: so nobody changes seat because someone else left. */
  const sit = (p: { id: number }, pts: Pt[]) => { const n = pts.length; if (!n) return; let o = occ.get(pts); if (!o) occ.set(pts, o = new Set()); if (o.size >= n) return;
    let k = (p.id * 7) % n; while (o.has(k)) k = (k + 1) % n; o.add(k); map.set(p.id, pts[k]); };
  const ps = sim.pax.filter(p => p.stage === 'dwell' || (p.stage === 'shopping' && p.shop)).sort((a, b) => a.id - b.id);
  for (const p of ps) {
    if (p.stage === 'dwell' && p.seatLot !== undefined) { const sh = (d.shops.get(p.flight.gate.zone.id) ?? []).find(q => q.id === p.seatLot); if (!sh) continue;   // (v1.17: in open seating near the gate)
      let pts = R.lots.get(sh.id); if (!pts) { const all = seatsOf(lotPlan(sh.id, sh.kind, sh.pts, sh.door)); const o = order(all.length); pts = o.map(i => all[i]); R.lots.set(sh.id, pts); } sit(p, pts); }
    else if (p.stage === 'dwell') { const h = R.byGate.get(p.flight.gate.id); if (h === undefined || p.stood) continue; sit(p, R.seats[h]); }
    else { const sh = p.shop!; if (sh.type === 'shop' || p.browse !== undefined) continue;   // (in a shop one stands and looks)
      let pts = R.lots.get(sh.id); if (!pts) { const all = seatsOf(lotPlan(sh.id, sh.kind, sh.pts, sh.door)); const o = order(all.length); pts = o.map(i => all[i]); R.lots.set(sh.id, pts); }
      sit(p, pts); }
  }
  last = { d, t: sim.t, n: sim.pax.length, map };
  return map;
}
