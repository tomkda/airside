// Concourse interiors, carved from the frontage inward (Phase 1 of "Procedural Terminal Interiors").
//
//   1. Holdroom band behind every run of gates: ACRP load rule (80% of seats, 60% seated at 1.4 m²,
//      40% standing at 0.9 m², plus podium and boarding lane), never shallower than 9 m.
//   2. A spine down the long axis: 9 m, or 13.4 m with two moving walkways on arms over 300 m.
//   3. Whatever is left either side of the spine becomes commercial lots that front the spine, sized by depth:
//      under 4 m seating only · 4–8 m kiosks · 8–15 m shops and cafés · over 15 m restaurants and lounges.
//   4. Restroom cores first, one per ~160 m of spine, so no seat is more than ~90 m from one.
//
// Lots on an ungated exterior wall get window views. Removing a gate gives its frontage and its holdroom depth
// back to commerce. This file carves the lots and scores what the plan alone decides: visibility from the spine,
// distance from the security exit, the gate cluster nearby. Who leases each lot is settled in commerce.ts (v0.7).
// With walk-through duty free on, the stretch in front of the security exit becomes one store everyone crosses.
import { Pt, clamp, rectsOverlap, Rect, dist } from './geom';
import { centreOf, hallPts, inZone, toLocal, zonesOverlap, overlapOf, polyCentre, frameOf } from './shapes';
import { CLASSES, COMMERCE, FREE, CIRC } from './config';
import { pointInPoly } from './geom';
import type { World, Zone, Gate, Shop } from './world';
import { orient, LItem } from './layout';

export interface Budget {
  /** v1.32: where the walk's centreline runs across the frame (from its first long wall) */ spineV?: number;
  hold: number; spine: number; commerce: number; seats: number;
  spineW: number; walkways: boolean; long: number; width: number;
  lots: number; window: number; kinds: Record<string, number>; depthA: number; depthB: number;
  /** Long axis (x when horiz), where passengers enter from security, the spine's extent, and whether duty free can go in. */
  horiz: boolean; entryU: number; entrySide: 'A' | 'B' | 'E'; uA: number; uZ: number; dutyFreeOK: boolean; gates: number;
}
export interface Carved { shops: Shop[]; items: LItem[]; budget: Budget;
  /** v0.42: across the building at a point along it (u from the frame's west end): where each holdroom band ends and
   *  where the spine runs, from wall A (v). A tapered pier re-plans by it (world.ts): holdrooms and spine keep their
   *  true depth and width, and the lots between take up the taper. */
  lat?: (u: number) => { a: number; s0: number; s1: number; b: number; S: number } }

/** Holdroom floor one gate of this class needs, m²: 80% of its seats boarding, 60% of them seated at 1.4 m² and 40%
 *  standing at 0.9 m², plus the podium (21 m²) and the boarding queue (17 m²), as in ACRP Report 25's holdroom rule. */
export function holdArea(c: number) {
  const C = CLASSES[c]; const pax = 0.8 * C.seats;
  return pax * (0.6 * 1.4 + 0.4 * 0.9) + 21 + 17;
}
/** Holdroom depth behind one gate of this class, m: its floor across one gate spacing, and 2 m to walk along the front. */
export function holdDepth(c: number) {
  return Math.max(9, holdArea(c) / CLASSES[c].gateSpacing + 2);
}
export const spineWidth = (long: number) => (long > 300 ? 13.4 : 9);

/** Depth classes, in the words the inspector uses. */
export function depthClass(d: number) {
  return d < 4 ? 'seating only' : d < 8 ? 'kiosks' : d < 15 ? 'shops and cafés' : 'restaurants and lounges';
}

/** Integer hash to [0, 1): stable per lot, uncorrelated between neighbours. */
export const hash = (n: number) => {
  let h = Math.imul((Math.round(n) | 0) ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

export function carveConcourse(z: Zone, world: World, gates: Gate[]): Carved {
  const horiz = z.w >= z.h; const L = horiz ? z.w : z.h, S = horiz ? z.h : z.w;
  const W = (u: number, v: number): Pt => (horiz ? { x: z.x + u, y: z.y + v } : { x: z.x + v, y: z.y + u });
  const U = (p: Pt) => (horiz ? p.x - z.x : p.y - z.y), V = (p: Pt) => (horiz ? p.y - z.y : p.x - z.x);
  const R = (u0: number, v0: number, u1: number, v1: number) => [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)];
  const sideA = horiz ? 'n' : 'w', sideB = horiz ? 's' : 'e', end0 = horiz ? 'w' : 'n';

  // ---- 1. Holdroom runs behind the gates that are switched on
  const mine = gates.filter(g => g.zone.id === z.id);
  type Run = { u0: number; u1: number; d: number };
  const runsA: Run[] = [], runsB: Run[] = [];
  let e0 = 0, e1 = 0;
  for (const g of mine) {
    const s = g.key[0]; const d = holdDepth(g.cls); const half = CLASSES[g.cls].gateSpacing / 2;
    if (s === sideA || s === sideB) { const u = U(g.door); (s === sideA ? runsA : runsB).push({ u0: u - half, u1: u + half, d }); }
    else if (s === end0) e0 = Math.max(e0, d); else e1 = Math.max(e1, d);
  }
  // v0.20: on a curved wall the gates are not one spacing apart along the building (closer on the outside of the
  // bend, farther on the inside). Neighbouring holdrooms meet halfway between their doors, so the band has no
  // slivers or overlaps. On a straight wall the gap is exactly one spacing and nothing changes.
  for (const runs of [runsA, runsB]) {
    runs.sort((p, q) => p.u0 - q.u0);
    for (let i = 0; i + 1 < runs.length; i++) {
      const a = runs[i], b = runs[i + 1]; const gap = b.u0 - a.u1; const sp = a.u1 - a.u0;
      if (Math.abs(gap) > 0.01 && Math.abs(gap) < sp * 0.6) { const m = (a.u1 + b.u0) / 2; a.u1 = m; b.u0 = m; }
    }
  }
  let hA = Math.max(0, ...runsA.map(r => r.d)), hB = Math.max(0, ...runsB.map(r => r.d));
  if (hA + hB > S - 4) { const k = (S - 4) / (hA + hB); hA *= k; hB *= k; for (const r of runsA) r.d *= k; for (const r of runsB) r.d *= k; }
  if (e0 + e1 > L - 20) { const k = Math.max(0, L - 20) / (e0 + e1); e0 *= k; e1 *= k; }
  const holdAt = (runs: Run[], u: number) => runs.reduce((m, r) => (u > r.u0 && u < r.u1 ? Math.max(m, r.d) : m), 0);

  // ---- 2. Spine
  const sw = clamp(spineWidth(L), 4, Math.max(4, S - hA - hB));
  const c = clamp(S / 2, hA + sw / 2, S - hB - sw / 2);
  const vs0 = c - sw / 2, vs1 = c + sw / 2;
  const walkways = sw >= 13;
  const uA = e0, uZ = L - e1;

  // entry: the edge facing security (or another concourse); lots nearest it lease first
  const f = orient(z, world);
  // the entry point is the middle of the shared wall with security (or the upstream concourse), not the edge's middle
  const ebox: Rect = { x: Math.min(f.a.x, f.b.x) - 1, y: Math.min(f.a.y, f.b.y) - 1, w: Math.abs(f.b.x - f.a.x) + 2, h: Math.abs(f.b.y - f.a.y) + 2 };
  const ups = world.zones.filter(o => o.id !== z.id && o.level === z.level && (o.type === 'security' || o.type === 'concourse') && rectsOverlap(ebox, o));
  const upsS = ups.some(o => o.type === 'security') ? ups.filter(o => o.type === 'security') : ups;
  let eu = clamp(U({ x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 }), 0, L);
  if (upsS.length) {
    const lo = Math.min(...upsS.map(o => Math.max(0, Math.min(U({ x: o.x, y: o.y }), U({ x: o.x + o.w, y: o.y + o.h }))))) ;
    const hi = Math.max(...upsS.map(o => Math.min(L, Math.max(U({ x: o.x, y: o.y }), U({ x: o.x + o.w, y: o.y + o.h })))));
    if (hi > lo) eu = (lo + hi) / 2;
  }

  // which exterior wall stretches touch another module on this level (internal, no view)
  const walls: Record<'A' | 'B', Zone[]> = { A: [], B: [] };
  const box = (p: Pt, q: Pt): Rect => ({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) });
  for (const o of world.zones) if (o.id !== z.id && o.level === z.level) {
    if (rectsOverlap(box(W(0, -1.5), W(L, -0.5)), o)) walls.A.push(o);
    if (rectsOverlap(box(W(0, S + 0.5), W(L, S + 1.5)), o)) walls.B.push(o);
  }
  const windowAt = (side: 'A' | 'B', u0: number, u1: number) => {
    const v = side === 'A' ? -1 : S + 1;
    return !walls[side].some(o => rectsOverlap(box(W(u0 + 1, v - 0.5), W(u1 - 1, v + 0.5)), o));
  };

  // v1.32: the mouths of the lot band: where another terminal module stands against a long wall there is a door every
  // 80 m of shared wall (world.ts), and the band of lots is left open in front of each, as wide as the wall allows
  const mouths: { side: 'A' | 'B'; u0: number; u1: number }[] = [];
  for (const side of ['A', 'B'] as const) for (const o of walls[side]) { if (!['security', 'passport', 'concourse', 'checkin', 'claim'].includes(o.type)) continue;
    const us = [U({ x: o.x, y: o.y }), U({ x: o.x + o.w, y: o.y + o.h })]; const lo = Math.max(0, Math.min(...us)), hi = Math.min(L, Math.max(...us)); if (hi - lo < 6) continue;
    const k = clamp(Math.floor((hi - lo) / 80), 1, 4); const mw = clamp((hi - lo) / k - 2, CIRC.mouthMin, CIRC.mouth);
    for (let i = 0; i < k; i++) { const um = lo + ((i + 0.5) * (hi - lo)) / k; mouths.push({ side, u0: um - mw / 2, u1: um + mw / 2 }); } }
  const inMouth = (side: 'A' | 'B', u0: number, u1: number) => mouths.some(m => m.side === side && u1 > m.u0 + 0.01 && u0 < m.u1 - 0.01);

  const items: LItem[] = [];
  const shops: Shop[] = [];
  const kinds: Record<string, number> = {};
  let hold = 0, commerce = 0, seats = 0, windowLots = 0;

  // ---- holdroom fit-out: rows of seats facing the windows, a podium by each door
  for (const g of mine) {
    const s = g.key[0]; const C = CLASSES[g.cls]; const wdt = Math.min(C.gateSpacing * 0.72, 34);
    if (s === sideA || s === sideB) {
      const u = U(g.door); const inA = s === sideA; const d = holdAt(inA ? runsA : runsB, u) || holdDepth(g.cls);
      const vw = (k: number) => (inA ? k : S - k);
      hold += C.gateSpacing * d;
      for (let k = 2.8; k < d - 1.4; k += 2.4) { items.push({ k: 'seat', pts: [W(u - wdt / 2, vw(k)), W(u + wdt / 2, vw(k))] }); seats += Math.floor(wdt / 0.6); }
      items.push({ k: 'kiosk', pts: R(u + wdt / 2 - 2.5, Math.min(vw(1.2), vw(2.4)), u + wdt / 2 - 0.5, Math.max(vw(1.2), vw(2.4))), closed: true });
    } else {
      const v = V(g.door); const at0 = s === end0; const d = at0 ? e0 : e1;
      const uw = (k: number) => (at0 ? k : L - k);
      hold += C.gateSpacing * d;
      for (let k = 2.8; k < d - 1.4; k += 2.4) { items.push({ k: 'seat', pts: [W(uw(k), v - wdt / 2), W(uw(k), v + wdt / 2)] }); seats += Math.floor(wdt / 0.6); }
    }
  }
  // holdroom floor, tinted, with a thin line where it meets commerce
  for (const [runs, inA] of [[runsA, true], [runsB, false]] as const) for (const r of runs) {
    const v = inA ? r.d : S - r.d; const a = Math.max(uA, r.u0), b = Math.min(uZ, r.u1);
    items.unshift({ k: 'hold', pts: R(a, inA ? 0 : v, b, inA ? v : S), closed: true });
    items.push({ k: 'lane', pts: [W(a, v), W(b, v)] });
  }
  if (e0 > 0) { items.unshift({ k: 'hold', pts: R(0, 0, e0, S), closed: true }); items.push({ k: 'lane', pts: [W(e0, 0), W(e0, S)] }); }
  if (e1 > 0) { items.unshift({ k: 'hold', pts: R(L - e1, 0, L, S), closed: true }); items.push({ k: 'lane', pts: [W(L - e1, 0), W(L - e1, S)] }); }

  // ---- spine: centreline, and moving walkways on long arms
  items.push({ k: 'spine', pts: [W(uA, c), W(uZ, c)] });
  if (walkways) for (let u = uA + 30; u + 60 < uZ - 20; u += 95) for (const dv of [-2.6, 2.6])
    items.push({ k: 'belt', pts: R(u, c + dv - 0.7, u + 60, c + dv + 0.7), closed: true });

  // ---- commercial strips, one per side, split where the holdroom depth changes
  type Seg = { side: 'A' | 'B'; u0: number; u1: number; d: number; vWall: number; vSpine: number; window: boolean; wc?: boolean };
  const depthAt = (side: 'A' | 'B', u: number) => (side === 'A' ? vs0 - holdAt(runsA, u) : S - holdAt(runsB, u) - vs1);
  const cuts = new Set<number>([uA, uZ]);
  // entry side, and whether security is what the entry faces (walk-through duty free needs that)
  const em = { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 };
  const entrySide: 'A' | 'B' | 'E' = Math.abs(U(f.a) - U(f.b)) > Math.abs(V(f.a) - V(f.b)) ? (V(em) < S / 2 ? 'A' : 'B') : 'E';
  const dutyFreeOK = ups.some(o => o.type === 'security');
  if (z.dutyFree && dutyFreeOK && entrySide !== 'E') {
    const len = Math.min(COMMERCE.dfLen, uZ - uA); const u0 = clamp(eu - len / 2, uA, uZ - len);
    cuts.add(u0); cuts.add(u0 + len);
  }
  for (const r of [...runsA, ...runsB]) for (const x of [r.u0, r.u1]) if (x > uA && x < uZ) cuts.add(x);
  const sideCuts: Record<'A' | 'B', number[]> = { A: [], B: [] };
  for (const m of mouths) for (const x of [m.u0, m.u1]) if (x > uA && x < uZ) sideCuts[m.side].push(x);
  // restroom cores: reserve 10 m on the deeper side every ~160 m
  const wcs: { u: number; side: 'A' | 'B' }[] = [];
  if (uZ - uA >= 60) {
    const n = Math.max(1, Math.round((uZ - uA) / 160));
    for (let k = 0; k < n; k++) {
      let u = uA + ((uZ - uA) * (k + 0.5)) / n;
      let side: 'A' | 'B' = depthAt('A', u) >= depthAt('B', u) ? 'A' : 'B';
      // (v1.32: never in a mouth: the other side if it is as good a place, else along to the mouth's edge)
      if (inMouth(side, u - 5, u + 5)) { const o: 'A' | 'B' = side === 'A' ? 'B' : 'A';
        if (depthAt(o, u) >= 4 && !inMouth(o, u - 5, u + 5)) side = o;
        else { const m = mouths.find(q => q.side === side && u + 5 > q.u0 && u - 5 < q.u1)!; u = m.u1 + 5.5 <= uZ - 5 ? m.u1 + 5.5 : m.u0 - 5.5; } }
      if (depthAt(side, u) >= 4) { wcs.push({ u, side }); }
      else {
        const inA = holdAt(runsA, u) > 0; const d = holdAt(inA ? runsA : runsB, u);
        if (d > 0) { const v0 = inA ? d - 5 : S - d + 0.5, v1 = inA ? d - 0.5 : S - d + 5; items.push({ k: 'wc', pts: R(u - 4, v0, u + 4, v1), closed: true, label: 'WC' }); }
      }
    }
  }
  const segs: Seg[] = [];
  for (const side of ['A', 'B'] as const) {
    const xs = [...cuts, ...sideCuts[side]]; for (const w of wcs) if (w.side === side) xs.push(w.u - 5, w.u + 5);
    const sorted = xs.filter(x => x >= uA && x <= uZ).sort((p, q) => p - q);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const u0 = sorted[i], u1 = sorted[i + 1]; if (u1 - u0 < 1) continue;
      const um = (u0 + u1) / 2; const d = depthAt(side, um);
      const hold0 = side === 'A' ? holdAt(runsA, um) : holdAt(runsB, um);
      const vWall = side === 'A' ? hold0 : S - hold0, vSpine = side === 'A' ? vs0 : vs1;
      const isWc = wcs.some(w => w.side === side && Math.abs(w.u - um) < 5.5 && u1 - u0 <= 10.5);
      if (inMouth(side, u0, u1) && !isWc) continue;   // (v1.32: the way in from the next module: no lot)
      segs.push({ side, u0, u1, d, vWall, vSpine, window: hold0 === 0 && windowAt(side, u0, u1), wc: isWc });
    }
  }
  // ---- shopfronts: lots front the spine; tenants are chosen later by bidding (commerce.ts)
  const SC = COMMERCE; const half = sw / 2;
  /** Share of the spine that sees a frontage [a0, a1], against an endless straight spine. Corners and spine ends lose sightlines. */
  const sight = (a0: number, a1: number) => {
    const tan = Math.tan((SC.coneDeg * Math.PI) / 180);
    const score = (s0: number, s1: number) => {
      let sum = 0;
      for (let su = s0; su <= s1; su += 2) {
        const x = su < a0 ? a0 - su : su > a1 ? su - a1 : 0;
        if (x === 0) sum += SC.besideScore;
        else if (x <= SC.sightM) sum += half / x <= tan ? 1 - x / SC.sightM : SC.besideScore;
      }
      return sum;
    };
    const ideal = score(a0 - SC.sightM, a1 + SC.sightM);
    return ideal ? score(Math.max(uA, a0 - SC.sightM), Math.min(uZ, a1 + SC.sightM)) / ideal : 0;
  };
  // gate seats near a lot (its gate cluster), and the passengers a day who pass it on their way to a gate
  const gateU = mine.map(g => { const s0 = g.key[0]; return { u: s0 === sideA || s0 === sideB ? U(g.door) : s0 === end0 ? 0 : L, seats: CLASSES[g.cls].seats }; });
  const clusterAt = (a0: number, a1: number) => gateU.reduce((n, g) => {
    const x = g.u < a0 ? a0 - g.u : g.u > a1 ? g.u - a1 : 0; return n + g.seats * Math.max(0, 1 - x / SC.gateReach);
  }, 0);
  // ~2.4 departures per gate a day at 80% load, weighted ~1 per passer: a first guess until the sim has counted
  const priorAt = (a0: number, a1: number) => gateU.reduce((n, g) => n + (Math.min(eu, g.u) <= a1 && Math.max(eu, g.u) >= a0 ? g.seats * 0.8 * 2.4 : 0), 0);
  const farMax = Math.max(1, eu - uA, uZ - eu);

  const lot = (side: 'A' | 'B' | 'E', vWall: number, vSpine: number, u0: number, u1: number, window: boolean, df = false, trim: [number, number] = [0.5, 0.5], splay: [number, number] = [0, 0]) => {
    const va = Math.min(vWall, vSpine) + 0.4, vb = Math.max(vWall, vSpine) - 0.4;
    const a0 = u0 + trim[0], a1 = u1 - trim[1]; const area = (a1 - a0) * (vb - va) - ((splay[0] + splay[1]) * (vb - va)) / 2;
    const um = (u0 + u1) / 2;
    const door = df ? W(um, c) : W(um, side === 'A' ? vSpine + 1.4 : vSpine - 1.4);
    const i = shops.length; const key = df ? 'DF' : `${side}${Math.round(u0)}`;
    const dEntry = Math.max(0, Math.abs(um - eu) - (u1 - u0) / 2);
    let vis = df ? 1 : SC.straightScore * sight(a0, a1);
    if (!df && entrySide !== 'E' && side !== entrySide && Math.abs(um - eu) <= SC.hubReach + (u1 - u0) / 2) vis += SC.hubBonus;
    if (!df && (u0 - uA < SC.cornerM || uZ - u1 < SC.cornerM)) vis -= SC.cornerPenalty;
    shops.push({
      zone: z, i, key, id: `${z.id}:${key}`, pts: splay[0] || splay[1] ? (vSpine > vWall ? [W(a0, va), W(a1, va), W(a1 - splay[1], vb), W(a0 + splay[0], vb)] : [W(a0 + splay[0], va), W(a1 - splay[1], va), W(a1, vb), W(a0, vb)]) : R(a0, va, a1, vb), door, type: 'shop', kind: '', tenant: df ? 'dutyfree' : 'retail',
      area, cap: 4, window, rank: 0, side, u0, u1, depth: vb - va, frontage: a1 - a0,
      vis: clamp(vis, 0, 1), near: clamp(1 - dEntry / SC.nearSecurityM, 0, 1), far: clamp(dEntry / farMax, 0, 1),
      gates: clusterAt(u0, u1), gateScore: 0, prior: df ? gateU.reduce((n, g) => n + g.seats * 0.8 * 2.4, 0) : priorAt(u0, u1),
      foot: 0, dwell: 0, measured: false, footScore: 0, dwellScore: 0, bids: {}, bid: 0, rent: 0,
    });
    commerce += area; if (window) windowLots++;
  };

  // walk-through duty free: the stretch every departing passenger crosses after security
  let df: { u0: number; u1: number } | null = null;
  if (z.dutyFree && dutyFreeOK) {
    const len = Math.min(SC.dfLen, uZ - uA);
    const u0 = entrySide === 'E' ? (eu < L / 2 ? uA : uZ - len) : clamp(eu - len / 2, uA, uZ - len);
    df = { u0, u1: u0 + len };
    const um = u0 + len / 2;
    if (entrySide === 'A') lot('A', holdAt(runsA, um), vs1, u0, u0 + len, false, true);
    else if (entrySide === 'B') lot('B', S - holdAt(runsB, um), vs0, u0, u0 + len, false, true);
    else lot('E', holdAt(runsA, um), S - holdAt(runsB, um), u0, u0 + len, false, true);
  }
  const inDF = (sd: 'A' | 'B', um: number) => !!df && (entrySide === 'E' || entrySide === sd) && um > df.u0 && um < df.u1;

  // (every lot as it is cut, in order; joined rooms are made of them afterwards, across stretches too)
  const cells: { sg: (typeof segs)[number]; a: number; b: number }[] = [];
  for (const sg of segs) {
    const len = sg.u1 - sg.u0;
    if (sg.wc) { items.push({ k: 'wc', pts: R(sg.u0 + 0.5, Math.min(sg.vWall, sg.vSpine) + 0.4, sg.u1 - 0.5, Math.max(sg.vWall, sg.vSpine) - 0.4), closed: true, label: 'WC' }); continue; }
    if (len < 5) continue;
    if (sg.d < 4) {
      if (sg.d >= 1.5) { const v = (sg.vWall + sg.vSpine) / 2; for (let u = sg.u0 + 6; u + 6 < sg.u1; u += 14) { items.push({ k: 'seat', pts: [W(u - 4, v), W(u + 4, v)] }); seats += 13; } }
      continue;
    }
    if (inDF(sg.side, (sg.u0 + sg.u1) / 2)) continue;
    const fr = sg.d < 8 ? 8 : sg.d < 15 ? 14 : 22;
    // v1.04: units of different frontage, as a concessions plan has: small units, standard ones and an anchor now and
    // then, in a rhythm that starts from the stretch's own place (so it holds while the building is stretched at its
    // far end), scaled to fill the stretch exactly
    const RH = [1, 0.62, 1.55, 0.8, 1.2, 0.62, 1, 1.4]; const r0 = Math.abs(Math.round(sg.u0 / 4) * 3 + (sg.side === 'A' ? 0 : 5) + z.id) % RH.length;
    const ws: number[] = []; let sum = 0; while (sum + RH[(r0 + ws.length) % RH.length] * fr * 0.5 < len && ws.length < 64) { const w = RH[(r0 + ws.length) % RH.length] * fr; ws.push(w); sum += w; }
    if (!ws.length) { ws.push(len); sum = len; }
    { let u = sg.u0; for (const w of ws) { const u1 = u + (w * len) / sum; cells.push({ sg, a: u, b: u1 }); u = u1; } }
  }
  // v1.18: lots the player has joined into one room (`z.rooms`: a stretch of one side) are laid as one lot, from the
  // first of them to the last; the others are cut exactly as before. v1.25: a room runs on from one stretch of the band
  // into the next where they meet end to end at one depth (a stretch ends wherever the gates behind it change, which
  // nobody standing in the concourse can see), so any two lots side by side can be one room.
  const roomOf = (c: (typeof cells)[number]) => (z.rooms ?? []).findIndex(r => r.side === c.sg.side && (c.a + c.b) / 2 > r.u0 && (c.a + c.b) / 2 < r.u1);
  const used = new Set<number>(); const fin: { sg: (typeof segs)[number]; a: number; b: number }[] = [];
  cells.forEach((c, i) => { if (used.has(i)) return; const r = roomOf(c); let a = c.a, b = c.b;
    if (r >= 0) for (let grew = true; grew;) { grew = false;
      cells.forEach((o, k) => { if (k === i || used.has(k) || roomOf(o) !== r || o.sg.side !== c.sg.side || Math.abs(o.sg.vWall - c.sg.vWall) > 0.01 || Math.abs(o.sg.vSpine - c.sg.vSpine) > 0.01) return;
        if (Math.abs(o.a - b) < 0.05) { b = o.b; used.add(k); grew = true; } else if (Math.abs(o.b - a) < 0.05) { a = o.a; used.add(k); grew = true; } }); }
    fin.push({ sg: c.sg, a, b }); });
  // v1.32: a cross-aisle through the band to each gate's lounge, at the lot boundary nearest its door (the lots either
  // side give up half of it each, so no lot changes its key), and the lots beside a mouth splayed back towards the walk
  const aisles: Record<'A' | 'B', number[]> = { A: [], B: [] };
  for (const g of mine) { const s0 = g.key[0]; if (s0 !== sideA && s0 !== sideB) continue; const side = s0 === sideA ? 'A' : 'B'; const u = U(g.door);
    const lots = fin.filter(q => q.sg.side === side && Math.abs(q.sg.vWall - (side === 'A' ? 0 : S)) > 0.01); if (!lots.some(q => q.a < u && q.b > u)) continue;   // (its door already looks down an open stretch)
    let best = -1, bd = Infinity; for (const q of lots) for (const x of [q.a, q.b]) { const dd = Math.abs(x - u); if (dd < bd) { bd = dd; best = x; } }
    if (best >= 0 && !aisles[side].some(x => Math.abs(x - best) < 0.05)) aisles[side].push(best); }
  const atAisle = (side: 'A' | 'B', x: number) => aisles[side].some(q => Math.abs(q - x) < 0.05);
  const atMouth = (side: 'A' | 'B', x: number) => mouths.some(m => m.side === side && (Math.abs(m.u0 - x) < 0.05 || Math.abs(m.u1 - x) < 0.05));
  const atWc = (side: 'A' | 'B', x: number) => segs.some(q => q.wc && q.side === side && (Math.abs(q.u0 - x) < 0.05 || Math.abs(q.u1 - x) < 0.05));
  for (const q of fin) { const sd = q.sg.side; const w = q.b - q.a;
    const tr = (x: number) => (atAisle(sd, x) ? (atWc(sd, x) ? CIRC.aisle - 0.5 : CIRC.aisle / 2) : 0.5); const sp = (x: number) => (atMouth(sd, x) && w > 8 ? Math.min(CIRC.splay, q.sg.d * 0.4) : 0);
    lot(sd, q.sg.vWall, q.sg.vSpine, q.a, q.b, q.sg.window, false, [tr(q.a), tr(q.b)], [sp(q.a), sp(q.b)]); }

  const dA = Math.max(0, vs0 - hA), dB = Math.max(0, S - hB - vs1);
  return {
    shops, items, lat: horiz ? (u: number) => ({ a: holdAt(runsA, u), s0: vs0, s1: vs1, b: S - holdAt(runsB, u), S }) : undefined,
    budget: {
      hold, spine: sw * (uZ - uA), commerce, seats, spineW: sw, walkways, long: L, width: S, lots: shops.length, window: windowLots, kinds, depthA: dA, depthB: dB,
      horiz, entryU: eu, entrySide, uA, uZ, dutyFreeOK, gates: mine.length, spineV: c,
    },
  };
}

// ------------------------------------------------------------ round and polygonal halls (v0.18)
/**
 * A hall is a hub: an open atrium in the middle, where the piers and concourses that run into it meet, and a ring
 * of commercial lots round the wall. A facet with gates gets a holdroom band along it, with the lots behind.
 * Nothing is carved where another building runs into the hall: that stretch of wall is the way through.
 *
 * The ring is as deep as a concourse's shop band (8–16 m), and the atrium is never less than 24 m across, so a hall
 * under about 60 m is all atrium (ACRP Report 25 gives 9–14 m for a main circulation width; a hub wants at least
 * two of them crossing).
 */
export function carveHub(z: Zone, world: World, gates: Gate[]): Carved {
  const c = centreOf(z); const R = Math.min(z.w, z.h) / 2;
  const mine = gates.filter(g => g.zone.id === z.id);
  const SC = COMMERCE;
  const items: LItem[] = []; const shops: Shop[] = []; const kinds: Record<string, number> = {};
  let hold = 0, commerce = 0, seats = 0, windowLots = 0;
  const others = world.zones.filter(o => o.id !== z.id && o.level === z.level && (o.type === 'concourse' || o.type === 'security') && zonesOverlap(z, o, 24));
  // where people come in: the middle of the overlap with security if there is one, else with the nearest building
  const entryZ = others.find(o => o.type === 'security') ?? others[0];
  const entry = entryZ ? polyCentre(overlapOf(z, entryZ, 1) ?? [c]) : c;
  // the ring is laid out on fine facets so a round hall's lots follow the curve
  const n = z.sides && z.sides >= 24 ? 24 : Math.max(3, z.sides ?? 4);
  const per = z.sides && z.sides >= 24 ? 1 : Math.max(1, Math.round((2 * R * Math.sin(Math.PI / n)) / 16));   // lots per facet
  const outline = hallPts(z, 0, n);
  // a key is `f3.1`: facet 3, second stand along it (parseInt stops at the dot; before v0.19 only the first stand counted)
  const gateFacet = (g: Gate) => parseInt(g.key.slice(1), 10);
  const nGate = z.sides && z.sides >= 24 ? 12 : n;
  const holdOn = new Map<number, number>();   // ring facet -> holdroom depth
  for (const g of mine) {
    const k = gateFacet(g); const d = holdDepth(g.cls);
    // a gate facet of a round hall covers two ring facets
    for (const rk of nGate === n ? [k] : [k * 2, k * 2 + 1]) holdOn.set(rk, Math.max(holdOn.get(rk) ?? 0, d));
    hold += CLASSES[g.cls].gateSpacing * d;
  }
  const ringDepth = clamp(R * 0.28, 8, 16);
  const room = (hd: number) => R * Math.cos(Math.PI / n) - hd - ringDepth >= 12;
  const inward = (p: Pt, d: number): Pt => { const l = Math.hypot(c.x - p.x, c.y - p.y) || 1; return { x: p.x + ((c.x - p.x) / l) * d, y: p.y + ((c.y - p.y) / l) * d }; };
  const gateSeats = mine.reduce((s, g) => s + CLASSES[g.cls].seats, 0);
  for (let k = 0; k < n; k++) {
    const a = outline[k], b = outline[(k + 1) % n]; const hd = holdOn.get(k) ?? 0;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const open = others.some(o => inZone(inward(mid, 2), o, 1) || inZone(inward(a, 2), o) || inZone(inward(b, 2), o));
    if (open) continue;
    if (hd > 0) {
      items.unshift({ k: 'hold', pts: [a, b, inward(b, hd), inward(a, hd)], closed: true });
      for (let s = 2.8; s < hd - 1.4; s += 2.4) { items.push({ k: 'seat', pts: [inward({ x: a.x + (b.x - a.x) * 0.12, y: a.y + (b.y - a.y) * 0.12 }, s), inward({ x: a.x + (b.x - a.x) * 0.88, y: a.y + (b.y - a.y) * 0.88 }, s)] }); seats += Math.floor((dist(a, b) * 0.76) / 0.6); }
    }
    if (!room(hd)) continue;
    for (let j = 0; j < per; j++) {
      const p0 = { x: a.x + ((b.x - a.x) * j) / per, y: a.y + ((b.y - a.y) * j) / per }, p1 = { x: a.x + ((b.x - a.x) * (j + 1)) / per, y: a.y + ((b.y - a.y) * (j + 1)) / per };
      const shrinkTo = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      const o0 = shrinkTo(p0, p1, 0.03), o1 = shrinkTo(p1, p0, 0.03);
      const pts = [inward(o0, hd + 0.5), inward(o1, hd + 0.5), inward(o1, hd + ringDepth), inward(o0, hd + ringDepth)];
      const front = { x: (pts[2].x + pts[3].x) / 2, y: (pts[2].y + pts[3].y) / 2 };
      const door = inward(front, 1.4);
      const area = ((dist(pts[0], pts[1]) + dist(pts[2], pts[3])) / 2) * (ringDepth - 0.5);
      const xs = pts.map(q => toLocal(z, q).x - z.x); const u0 = Math.min(...xs), u1 = Math.max(...xs);
      const dEntry = dist(front, entry); const key = `H${k}${per > 1 ? `_${j}` : ''}`;
      shops.push({
        zone: z, i: shops.length, key, id: `${z.id}:${key}`, pts, door, type: 'shop', kind: '', tenant: 'retail',
        area, cap: 4, window: hd === 0, rank: 0, side: 'A', u0, u1, depth: ringDepth - 0.5, frontage: dist(pts[2], pts[3]),
        // every shopfront faces the atrium, so the whole hall sees it; the far side of a big hall sees it less
        vis: clamp(SC.straightScore + SC.hubBonus - (2 * R > SC.sightM ? 0.15 : 0), 0, 1), near: clamp(1 - dEntry / SC.nearSecurityM, 0, 1), far: clamp(dEntry / (2 * R), 0, 1),
        gates: gateSeats * 0.6, gateScore: 0, prior: gateSeats * 0.8 * 2.4 * 0.5 + 400,
        foot: 0, dwell: 0, measured: false, footScore: 0, dwellScore: 0, bids: {}, bid: 0, rent: 0,
      });
      commerce += area; if (hd === 0) windowLots++;
    }
  }
  // the atrium: its edge, and seating round a planted centre
  const atr = Math.max(8, R * Math.cos(Math.PI / n) - ringDepth - 1);
  const ring = hallPts({ ...z, x: c.x - atr, y: c.y - atr, w: 2 * atr, h: 2 * atr }, 0, z.sides && z.sides >= 24 ? 32 : n);
  items.push({ k: 'lane', pts: [...ring, ring[0]] });
  if (atr > 14) {
    const sr = Math.min(9, atr * 0.35);
    for (let k = 0; k < 6; k++) { const a0 = (k / 6) * Math.PI * 2, a1 = a0 + 0.7; items.push({ k: 'seat', pts: [{ x: c.x + sr * Math.cos(a0), y: c.y + sr * Math.sin(a0) }, { x: c.x + sr * Math.cos(a1), y: c.y + sr * Math.sin(a1) }] }); seats += 10; }
  }
  return {
    shops, items,
    budget: {
      hold, spine: Math.PI * atr * atr, commerce, seats, spineW: Math.min(13.4, atr), walkways: false, long: z.w, width: z.h, lots: shops.length, window: windowLots, kinds,
      depthA: ringDepth, depthB: ringDepth, horiz: true, entryU: clamp(toLocal(z, entry).x - z.x, 0, z.w), entrySide: 'E', uA: 0, uZ: z.w, dutyFreeOK: false, gates: mine.length,
    },
  };
}

// ------------------------------------------------------------ free-drawn areas (v0.33)
/** How deep the band round a free area's walls is: a holdroom for its gates' class and a row of lots behind it. */
export const freeRing = (cls: number) => holdDepth(cls) + FREE.lot;
/**
 * A free area is planned from its walls inward, like a hall: wherever its outline is the building's outside wall
 * (`rings` are the building's, courtyards included, so where the area runs into a concourse there is no wall and
 * nothing is carved), a band `freeRing` deep. It is laid wall by wall (a wall is a straight stretch): behind each
 * gate, the holdroom, with a row of lots behind it facing the hall and a way through at the gate itself; along a
 * wall with no gate, one deep window lot a module. Where walls meet, whatever was laid first keeps the corner, and
 * nothing is laid in the other pieces of the building (`others`). What is left in the middle is the building's hall
 * (shell.ts `junctionsOf`, with the same depth).
 */
export function carveFree(z: Zone, rings: Pt[][], gates: Gate[], others: Zone[] = [], ups: Zone[] = []): Carved {
  const mine = gates.filter(g => g.zone.id === z.id); const SC = COMMERCE;
  const items: LItem[] = []; const shops: Shop[] = []; const kinds: Record<string, number> = {};
  let hold = 0, commerce = 0, seats = 0, windowLots = 0;
  const H = holdDepth(z.cls ?? 2), R = freeRing(z.cls ?? 2);

  const P = z.poly!; const o0 = P[0];
  const horiz = z.w >= z.h, long = Math.max(z.w, z.h); const F = frameOf(z);
  const inside = (p: Pt) => rings.reduce((n, r) => n + (pointInPoly(p, r) ? 1 : 0), 0) % 2 === 1 && pointInPoly(p, P);
  const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const gateSeats = mine.reduce((s, g) => s + CLASSES[g.cls].seats, 0);
  // ---- the area's walls: each ring cut into ~2 m stations; a station is the area's own if it is on its outline
  //      (not on the floor the building's rounded inside corners add, nor where a neighbour's wall runs on in line);
  //      a wall is a run of own stations facing one way
  type Wall = { a: Pt; b: Pt; t: Pt; n: Pt; L: number };
  const walls: Wall[] = [];
  for (const ring of rings) {
    const st: { p: Pt; e: number; own: boolean }[] = [];
    ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; const k = Math.max(1, Math.round(dist(a, b) / 2)); for (let j = 0; j < k; j++) { const p = lerp(a, b, j / k); st.push({ p, e: i, own: inZone(p, z, 0.6) && !others.some(o => inZone(p, o, -0.6)) }); } });
    const n = st.length; if (n < 2) continue;
    const dirOf = (i: number) => { const a = ring[st[i].e], b = ring[(st[i].e + 1) % ring.length]; const L = dist(a, b) || 1; return { x: (b.x - a.x) / L, y: (b.y - a.y) / L }; };
    // start where a wall breaks, so no wall is cut in two where the ring happens to begin
    let s0 = st.findIndex((q, i) => !q.own || dirOf(i).x * dirOf((i + n - 1) % n).x + dirOf(i).y * dirOf((i + n - 1) % n).y < 0.97); if (s0 < 0) s0 = 0;
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 2) {
        const a = st[run[0]].p, b = st[(run[run.length - 1] + 1) % n].own ? st[(run[run.length - 1] + 1) % n].p : st[run[run.length - 1]].p;
        const L = dist(a, b); if (L >= FREE.module * 0.6) {
          const t = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }; let nIn = { x: -t.y, y: t.x };
          const m = lerp(a, b, 0.5); if (!inside({ x: m.x + nIn.x * 1.5, y: m.y + nIn.y * 1.5 })) nIn = { x: -nIn.x, y: -nIn.y };
          walls.push({ a, b, t, n: nIn, L });
        }
      }
      run = [];
    };
    for (let k = 0; k < n; k++) {
      const i = (s0 + k) % n;
      if (!st[i].own) { flush(); continue; }
      if (run.length) { const d0 = dirOf(run[0]), d1 = dirOf(i); if (d0.x * d1.x + d0.y * d1.y < 0.97) flush(); }
      run.push(i);
    }
    flush();
  }
  // ---- how deep the band can be: never past the middle of the floor, less an aisle (probed in 2 m steps)
  const depthAt = (p: Pt, nIn: Pt) => { let d = 0; while (d < 2 * R + FREE.aisle && inside({ x: p.x + nIn.x * (d + 2), y: p.y + nIn.y * (d + 2) })) d += 2; return d >= 2 * R + FREE.aisle ? R : Math.max(0, Math.min(R, (d - FREE.aisle) / 2)); };
  // ---- what has been laid so far, and whether a new piece clashes with it (pieces are convex quads)
  const laid: Pt[][] = [];
  const sep = (A: Pt[], B: Pt[]) => [A, B].some(Q => Q.some((p, i) => {
    const q = Q[(i + 1) % Q.length]; const nx = -(q.y - p.y), ny = q.x - p.x; const l = Math.hypot(nx, ny) || 1;
    const pr = (V: Pt[]) => V.map(v => (v.x * nx + v.y * ny) / l); const a = pr(A), b = pr(B);
    return Math.max(...a) <= Math.min(...b) + 0.05 || Math.max(...b) <= Math.min(...a) + 0.05;
  }));
  // (v0.40: nor on security or passport control where it runs into the area)
  const ups2 = ups.filter(u => u.level === z.level);
  const clear = (q: Pt[]) => q.every(v => inZone(v, z, 0.6)) && inside(polyCentre(q)) && ![...others, ...ups2].some(o => q.some(v => inZone(v, o, -0.6)) || inZone(polyCentre(q), o)) && laid.every(o => sep(q, o));
  const quad = (w: Wall, s0: number, s1: number, d0: number, d1: number): Pt[] => { const a = { x: w.a.x + w.t.x * s0, y: w.a.y + w.t.y * s0 }, b = { x: w.a.x + w.t.x * s1, y: w.a.y + w.t.y * s1 }; return [{ x: a.x + w.n.x * d0, y: a.y + w.n.y * d0 }, { x: b.x + w.n.x * d0, y: b.y + w.n.y * d0 }, { x: b.x + w.n.x * d1, y: b.y + w.n.y * d1 }, { x: a.x + w.n.x * d1, y: a.y + w.n.y * d1 }]; };
  // a piece that clashes at a corner gives way: it is cut back from either end, 2 m at a time, to half its length
  const fit = (w: Wall, s0: number, s1: number, d0: number, d1: number): Pt[] | null => {
    for (let cut = 0; cut <= (s1 - s0) / 2; cut += 2) for (const [a, b] of cut ? [[s0 + cut, s1], [s0, s1 - cut], [s0 + cut / 2, s1 - cut / 2]] : [[s0, s1]]) { const q = quad(w, a, b, d0, d1); if (clear(q)) return q; }
    return null;
  };
  // (a lot is named by where its middle stands from the area's first corner, so it keeps its name, and its tenant,
  //  when the area is moved, and when a corner far from it is)
  //  (by the middle of its module on the wall and which way the wall faces, so a lot that becomes deeper or shallower
  //  when a gate comes or goes keeps its name too)
  const keyOf = (c: Pt, n: Pt) => `F${Math.round(c.x - o0.x)},${Math.round(c.y - o0.y)}@${(Math.round(Math.atan2(n.y, n.x) / (Math.PI / 8)) + 16) % 16}`;
  const keys = new Set<string>();
  // ---- the modules of each wall, and which gate each one is behind
  // (module lines are hung on a grid measured from the area's first corner, not from the wall's ends, so when a wall
  //  grows or shrinks only the modules at its ends change, and the others keep their names and tenants)
  const plan = walls.map(w => {
    const ref = (o0.x - w.a.x) * w.t.x + (o0.y - w.a.y) * w.t.y; const M = FREE.module;
    const cuts = [0]; for (let s = ref - Math.floor(ref / M) * M; s < w.L; s += M) if (s > 0.01) cuts.push(s); cuts.push(w.L);
    // (a sliver at either end joins the module beside it)
    if (cuts.length > 2 && cuts[1] - cuts[0] < 0.6 * M) cuts.splice(1, 1);
    if (cuts.length > 2 && cuts[cuts.length - 1] - cuts[cuts.length - 2] < 0.6 * M) cuts.splice(cuts.length - 2, 1);
    const mods = cuts.slice(0, -1).map((s0, k) => {
      const s1 = cuts[k + 1]; const c = { x: w.a.x + w.t.x * (s0 + s1) / 2, y: w.a.y + w.t.y * (s0 + s1) / 2 };
      const g = mine.reduce<{ g: Gate; d: number } | null>((m, q) => { const d = dist(q.door, c); return d < CLASSES[q.cls].gateSpacing * 0.55 && (!m || d < m.d) ? { g: q, d } : m; }, null);
      const d = Math.min(...[s0 + 1, (s0 + s1) / 2, s1 - 1].map(s => depthAt({ x: w.a.x + w.t.x * s, y: w.a.y + w.t.y * s }, w.n)));
      return { s0, s1, c, g: g?.g ?? null, gd: g?.d ?? Infinity, door: !!g && g.d < FREE.module / 2, d, wc: false, df: false, hd: 0 };
    });
    // (v1.32: every gate on this wall has a way through: where its door falls on the joint between two modules, so that
    //  neither is near enough to be the door's own, the nearer of them is)
    for (const g of new Set(mods.map(m => m.g).filter(Boolean))) { const ms = mods.filter(m => m.g === g); if (!ms.some(m => m.door)) ms.reduce((a, b) => (b.gd < a.gd ? b : a)).door = true; }
    return mods;
  });
  // ---- v0.40: walk-through duty free. Where security (or passport control) opens straight into the area, the stretch
  //      of wall it opens through is the entry; with duty free on, a store `COMMERCE.dfLen` m along that wall, centred
  //      on the entry and as deep as the band, is laid before anything else, with its way out on the hall side, so every
  //      departing passenger walks through it. Nothing else is laid on its modules.
  //      (the entry is security's: passport control is on the way in from a flight, not out to one; where several
  //       security zones open in, the one with the longest stretch of the area's outline)
  let entry: { w: number; s: number } | null = null;
  {
    const hits = new Map<Zone, Pt[]>();
    P.forEach((a, i) => { const b = P[(i + 1) % P.length]; const k = Math.max(1, Math.round(dist(a, b) / 2)); for (let j = 0; j <= k; j++) { const p = lerp(a, b, j / k); const u = ups.find(o => o.type === 'security' && o.level === z.level && inZone(p, o, 1)); if (u) hits.set(u, [...(hits.get(u) ?? []), p]); } });
    const hit = [...hits.values()].sort((p, q) => q.length - p.length)[0] ?? [];
    if (hit.length >= 2) {
      const c = hit.reduce((m, p) => ({ x: m.x + p.x / hit.length, y: m.y + p.y / hit.length }), { x: 0, y: 0 });
      let best = Infinity;
      walls.forEach((w, wi) => { const s0 = (c.x - w.a.x) * w.t.x + (c.y - w.a.y) * w.t.y; if (s0 < -1 || s0 > w.L + 1) return; const off = Math.abs((c.x - w.a.x) * w.n.x + (c.y - w.a.y) * w.n.y); if (off < 3 && off < best) { best = off; entry = { w: wi, s: Math.max(0, Math.min(w.L, s0)) }; } });
    }
  }
  // (where the store would stand: from where security stops to the depth of the band, at least 6 m deep, wholly on the
  //  floor with its way out on it too. With nowhere to put it, the area cannot take duty free.)
  let store: { wi: number; a: number; b: number; q: Pt[]; door: Pt } | null = null;
  if (entry) {
    const { w: wi, s } = entry as { w: number; s: number }; const w = walls[wi]; const len = Math.min(SC.dfLen, w.L);
    const a = Math.max(0, Math.min(w.L - len, s - len / 2)), b = a + len;
    const dd = Math.min(...[a + 1, (a + b) / 2, b - 1].map(t => depthAt({ x: w.a.x + w.t.x * t, y: w.a.y + w.t.y * t }, w.n)));
    const e0 = { x: w.a.x + w.t.x * s, y: w.a.y + w.t.y * s }; let pen = 0; while (pen < dd && ups2.some(u => inZone({ x: e0.x + w.n.x * (pen + 0.5), y: e0.y + w.n.y * (pen + 0.5) }, u))) pen += 1;
    const q = dd - 0.5 - (pen + 0.5) >= 6 ? fit(w, a, b, pen + 0.5, dd - 0.5) : null;
    const door = q ? { x: (q[2].x + q[3].x) / 2 + w.n.x * 1.4, y: (q[2].y + q[3].y) / 2 + w.n.y * 1.4 } : null;
    if (q && door && inside(door)) store = { wi, a, b, q, door };
  }
  const dutyFreeOK = !!store;
  if (z.dutyFree && store) {
    const { wi, a, b, q, door } = store;
    laid.push(q); for (const m of plan[wi]) if (m.s1 > a + 1 && m.s0 < b - 1) { m.df = true; m.g = null; }
    const us = q.map(v => { const l = toLocal(z, v); return horiz ? l.x - F.x : l.y - F.y; }); const area = dist(q[0], q[1]) * dist(q[1], q[2]);
    shops.push({
      zone: z, i: shops.length, key: 'DF', id: `${z.id}:DF`, pts: q, door, type: 'shop', kind: '', tenant: 'dutyfree',
      area, cap: 4, window: false, rank: 0, side: 'E', u0: Math.min(...us), u1: Math.max(...us), depth: dist(q[1], q[2]), frontage: dist(q[0], q[1]),
      vis: 1, near: 1, far: 0, gates: gateSeats * 0.6, gateScore: 0, prior: gateSeats * 0.8 * 2.4,
      foot: 0, dwell: 0, measured: false, footScore: 0, dwellScore: 0, bids: {}, bid: 0, rent: 0,
    });
    commerce += area;
  }
  // ---- holdrooms first (a gate wants its holdroom more than a shop wants a corner): one per gate per wall
  //      (v0.40: sized by seats. Each gate needs `holdArea` for its own aircraft, spread over all the wall it has
  //       behind it, on every wall it stands on, and 2 m to walk along the front; so a gate squeezed by a corner or a
  //       neighbour gets a deeper holdroom, never less than the usual depth and never deeper than the band)
  const runsOf = (wi: number) => { const mods = plan[wi]; const out: { k: number; e: number; g: Gate }[] = []; for (let k = 0; k < mods.length;) { const g = mods[k].g; let e = k; while (e + 1 < mods.length && mods[e + 1].g === g) e++; if (g) out.push({ k, e, g }); k = e + 1; } return out; };
  const wide = new Map<Gate, number>();
  walls.forEach((w, wi) => { for (const r of runsOf(wi)) wide.set(r.g, (wide.get(r.g) ?? 0) + plan[wi][r.e].s1 - plan[wi][r.k].s0); });
  const need = (g: Gate, len: number) => Math.max(H, holdArea(g.cls) / Math.max(1, len) + 2);
  walls.forEach((w, wi) => {
    const mods = plan[wi];
    for (const { k, e, g } of runsOf(wi)) {
      const room = Math.min(R, ...mods.slice(k, e + 1).map(m => m.d)); const share = holdArea(g.cls) * (mods[e].s1 - mods[k].s0) / (wide.get(g) || 1);
      let hd = Math.min(room, need(g, wide.get(g)!));
      let q = hd >= 4 ? fit(w, mods[k].s0, mods[e].s1, 0, hd) : null;
      // (cut back at a corner: deeper again, over what it kept, if that fits)
      if (q && dist(q[0], q[1]) * (hd - 2) < share - 1) {
        const t0 = (q[0].x - w.a.x) * w.t.x + (q[0].y - w.a.y) * w.t.y, t1 = (q[1].x - w.a.x) * w.t.x + (q[1].y - w.a.y) * w.t.y;
        const hd2 = Math.min(room, share / Math.max(1, t1 - t0) + 2); const q2 = hd2 > hd ? quad(w, t0, t1, 0, hd2) : null;
        if (q2 && clear(q2)) { q = q2; hd = hd2; }
      }
      if (q) {
        laid.push(q); items.unshift({ k: 'hold', pts: q, closed: true }); const len = dist(q[0], q[1]); hold += len * hd;
        for (let j = k; j <= e; j++) mods[j].hd = hd;
        for (let v = 2.8; v < hd - 1.4; v += 2.4) { items.push({ k: 'seat', pts: [lerp(q[0], q[3], v / hd), lerp(q[1], q[2], v / hd)].map((p, i, arr) => lerp(p, arr[1 - i], 0.1)) }); seats += Math.floor((len * 0.8) / 0.6); }
      } else for (let j = k; j <= e; j++) mods[j].g = null;   // (no room for a holdroom: the wall is planned as if it had no gate)
    }
  });
  // ---- v0.38: restroom cores, as in a concourse: about every `FREE.wc` m along the walls, each where a lot would be
  //      (and in front of it, less deep), laid before the lots. Their places hang on the same grid from the area's
  //      first corner as the modules (every `FREE.wc` m of it, a module or two either way if that one cannot take a
  //      core), so an edit to one wall moves no core on another; an area whose walls are too short for that grid to
  //      give one gets one where it best can.
  const span = (w: Wall, m: { g: Gate | null; d: number; hd: number }) => ({ d0: m.g ? m.hd + 0.5 : 0.5, d1: m.d - 0.5 });
  const core = (w: Wall, m: { s0: number; s1: number; g: Gate | null; d: number; door: boolean; wc: boolean; df: boolean; hd: number }) => {
    if (m.door || m.wc || m.df) return false; const { d0, d1 } = span(w, m); if (d1 - d0 < 4) return false;
    const pts = fit(w, m.s0, m.s1, d0, Math.min(d1, d0 + FREE.wcDepth)); if (!pts) return false;
    m.wc = true; laid.push(pts); items.push({ k: 'wc', pts, closed: true, label: 'WC' }); return true;
  };
  {
    const per = Math.max(1, Math.round(FREE.wc / FREE.module)); let laidAny = false;
    walls.forEach((w, wi) => {
      const mods = plan[wi]; const gi = mods.map(m => Math.floor(((m.c.x - o0.x) * w.t.x + (m.c.y - o0.y) * w.t.y) / FREE.module));
      mods.forEach((m, k) => {
        if ((((gi[k] % per) + per) % per) !== Math.floor(per / 2)) return;
        // (the one on the grid, or the nearest beside it that can take a core, no gate's module before one without)
        const order = [0, 1, -1, 2, -2].map(o => k + o).filter(q => q >= 0 && q < mods.length).sort((p, q) => Number(!!mods[p].g) - Number(!!mods[q].g));
        for (const q of order) if (core(w, mods[q])) { laidAny = true; break; }
      });
    });
    if (!laidAny) for (const [wi, w] of walls.entries()) { if (plan[wi].some(m => core(w, m))) break; }
  }
  // ---- then the lots: behind a holdroom, facing the hall (none at the gate itself: that is the way through); or one
  //      deep window lot where there is no gate
  walls.forEach((w, wi) => plan[wi].forEach(m => {
    const { d0, d1 } = span(w, m);
    if (m.door || m.wc || m.df || d1 - d0 < 4) return;
    const pts = fit(w, m.s0, m.s1, d0, d1); if (!pts) return;
    const key = keyOf(m.c, w.n); if (keys.has(key)) return; keys.add(key); laid.push(pts);
    const fw = dist(pts[2], pts[3]); const door = { x: (pts[2].x + pts[3].x) / 2 + w.n.x * 1.4, y: (pts[2].y + pts[3].y) / 2 + w.n.y * 1.4 };
    const area = fw * (d1 - d0); const win = !m.g;
    const us = pts.map(q => { const l = toLocal(z, q); return horiz ? l.x - F.x : l.y - F.y; });
    shops.push({
      zone: z, i: shops.length, key, id: `${z.id}:${key}`, pts, door, type: 'shop', kind: '', tenant: 'retail',
      // (side `E`: its neighbours are the lots beside it on its own wall, found by where they stand along the area)
      area, cap: 4, window: win, rank: 0, side: 'E', u0: Math.min(...us), u1: Math.max(...us), depth: d1 - d0, frontage: fw,
      // every front faces the hall, which sees it across its width
      vis: clamp(SC.straightScore + SC.hubBonus * 0.5, 0, 1), near: 0.5, far: 0.5,
      gates: gateSeats * 0.6, gateScore: 0, prior: gateSeats * 0.8 * 2.4 * 0.5 + 400,
      foot: 0, dwell: 0, measured: false, footScore: 0, dwellScore: 0, bids: {}, bid: 0, rent: 0,
    });
    commerce += area; if (win) windowLots++;
  }));
  return {
    shops, items,
    budget: { hold, spine: 0, commerce, seats, spineW: 0, walkways: false, long, width: Math.min(z.w, z.h), lots: shops.length, window: windowLots, kinds, depthA: R, depthB: R, horiz, entryU: 0, entrySide: 'E', uA: 0, uZ: long, dutyFreeOK, gates: mine.length },
  };
}
