// v0.66: a section through a terminal: the cut an architect would draw, from the car park through the forecourt, the
// hall, security and the concourse to an aircraft on its stand and the taxiway beyond. Pure: it reads the layout and
// returns what the cut passes through; ui.ts draws it.
import { CLASSES, Cls, LEVELS, STYLES, Style, ZoneType } from './config';
import { Pt, add, mul, sub, norm, dist, segIntersection, pointInPoly, segDist } from './geom';
import { galleryOf, treesOf } from './fitout';
import { USES, GREAT, roofRise, canopyOf } from './config';
import { heart, inZone, frameOf, toLocal } from './shapes';
import { hubRoof, shellRoof, freeShell, SKIN } from './roofs';
import { Derived, World, Zone, Site, styleOfZone, wayWidth, runwayWidth, roofTop } from './world';

/** A stretch of the cut inside one module: from s0 to s1 along it (metres from its landside end), floor to roof. */
export interface SecSlab { s0: number; s1: number; z0: number; z1: number; type: ZoneType; level: number; style: Style; mezz?: boolean; floors?: number; auto?: boolean; /** v1.25: a wave or folded roof: its height above the flat roof line at each metre of the cut from s0 */ roof?: number[]; /** v1.26: a departures kerb under the hall's swept canopy: where along the cut it leaves the wall and where its edge is, its height at the wall and how far the edge lifts */ canopy?: { s0: number; s1: number; z: number; lift: number } }
/** Something the cut crosses: a road, a deck, a taxiway or a runway, `w` wide, at height z. */
export interface SecStrip { s: number; w: number; z: number; kind: 'road' | 'deck' | 'taxi' | 'runway' | 'walk' | 'bridge'; /** a footbridge: where along the cut it runs from and to, and which of its ends is a tower */ s0?: number; s1?: number; towers?: [boolean, boolean] }
/** v1.25: the roof's height over a stretch of the cut, a metre at a time: where the cut stands along the building's own
 *  long axis (its straight frame), the wave or fold is at that height. Nothing for any other roof. */
function roofLine(z: Zone, S: Style, s0: number, s1: number, at: (s: number) => Pt, d?: Derived): { roof?: number[] } {
  // v1.27: a building modelled from its outline has its outline's roof; a hub its own
  if (z.type === 'concourse') { const sh = d?.shellOf.get(z.id); const R = sh && freeShell(sh, d!.zones) ? shellRoof(sh.outer, S) : null; const H = !R && z.sides ? hubRoof(z, S) : null;
    if (R || H) { const roof: number[] = []; for (let s = s0; s <= s1; s += 1) { const p = at(Math.min(s, s1 - 0.01)); roof.push(SKIN + (R ? R.at(p) : H!.at(p))); } return { roof }; }
    if (sh && freeShell(sh, d!.zones)) return {}; }
  if ((z.type !== 'concourse' && z.type !== 'checkin') || z.sides || z.poly || (S.roof !== 'wave' && S.roof !== 'folded')) return {};
  const F = frameOf(z), horiz = !!(z.bend || z.taper || z.twist) || F.w >= F.h, long = horiz ? F.w : F.h, across = horiz ? F.h : F.w; if (across < 18) return {};
  const roof: number[] = [];
  for (let s = s0; s <= s1; s += 1) { const p = toLocal(z, at(Math.min(s, s1 - 0.01))); roof.push(0.45 + roofRise(S, across, Math.max(0, Math.min(long, horiz ? p.x - F.x : p.y - F.y)))); }
  return { roof };
}
/** v1.26: the swept canopy over a departures kerb, as the cut meets it: from the hall's wall out over the kerb. */
function canopyLine(d: Derived, world: World, z: Zone, s0: number, s1: number, at: (s: number) => Pt, dir: Pt): { canopy?: { s0: number; s1: number; z: number; lift: number } } {
  if (z.type !== 'curb' || z.level !== 1 || z.auto?.deck !== 'dep') return {};
  const hall = d.zones.find(q => q.id === z.auto?.module); const f = d.frames.get(z.id); if (!hall || hall.type !== 'checkin' || !f) return {};
  const c = f.inward.x * dir.x + f.inward.y * dir.y; if (Math.abs(c) < 0.3) return {};   // (a cut along the kerb shows no sweep)
  const { out, lift } = canopyOf(f.depth, !!hall.tall); const S = styleOfZone(world, d, hall) ?? STYLES[0];
  const wall = c > 0 ? s0 : s1; const F = frameOf(hall), horiz = !!(hall.bend || hall.taper || hall.twist) || F.w >= F.h, across = horiz ? F.h : F.w, long = horiz ? F.w : F.h;
  const p = toLocal(hall, at(wall)); const form = S.roof === 'wave' || S.roof === 'folded' ? 0.45 + roofRise(S, across, Math.max(0, Math.min(long, horiz ? p.x - F.x : p.y - F.y))) : 0;
  return { canopy: { s0: wall, s1: wall + (Math.sign(c) * out) / Math.abs(c), z: LEVELS[1].z1 + (hall.tall ? GREAT.rise : 0) - 0.4 + form, lift } };
}
export interface Section {
  a: Pt; b: Pt; len: number; slabs: SecSlab[]; strips: SecStrip[];
  /** v1.31: tree columns near the cut: the trunk's place along it, how far its boughs reach, its foot, fork and top */ trees?: { s: number; s0: number; s1: number; z0: number; fork: number; top: number }[];
  /** v1.22: lounge towers the cut runs through: from and to along the cut at the roof, the roof's height and the floors */ towers?: { s0: number; s1: number; z0: number; floors: number }[];
  /** v1.28: a great hall's gallery the cut runs through: from and to along the cut, which of the two is its edge over the hall, and its floor's height */ galleries?: { s0: number; s1: number; edge: number; z: number }[];
  /** v1.36: an atrium's opening in the upper floor where the cut runs through it: from and to along the cut */ voids?: { s0: number; s1: number }[];
  /** v1.34: an escalator bank the cut runs along: its foot and its head along the cut, and the lift's shaft if the cut passes it */ banks?: { s0: number; s1: number; lift?: [number, number] }[];
  /** v1.20: the lanterns of squares the cut runs under: from and to along the cut, and from the roof to its top */ lanterns?: { s0: number; s1: number; z0: number; z1: number }[];
  /** the aircraft on the stand the cut runs through: its nose at `s`, nose towards the building */
  aircraft?: { s: number; len: number; cls: Cls; door: number; gate: string };
  name: string;
}

const SHOWN = new Set<ZoneType>(['checkin', 'claim', 'security', 'passport', 'concourse', 'curb', 'parking', 'hotel', 'rental', 'bus', 'rideshare', 'train']);

/** The cut for a terminal site: through the middle of its hall and the nearest of its gates. Null with no hall. */
export function sectionOf(world: World, d: Derived, site: Site): Section | null {
  const T = d.terminals.find(t => t.site?.id === site.id); if (!T) return null;
  const hall = T.zones.find(z => z.type === 'checkin') ?? T.zones.find(z => z.type === 'claim'); if (!hall) return null;
  const O = heart(hall); const ids = new Set(T.zones.map(z => z.id));
  const gs = d.gates.filter(g => ids.has(g.zone.id)).sort((p, q) => dist(O, p.door) - dist(O, q.door));
  const g = gs[0];
  // with no gate yet, the cut runs square to the hall's long axis, towards its concourse if it has one
  const conc = T.zones.find(z => z.type === 'concourse');
  let dir: Pt; let end: Pt;
  if (g) { dir = norm(sub(g.stand, O)); end = add(g.stand, mul(dir, CLASSES[g.cls].length + 170)); }
  else { const t = conc ? heart(conc) : { x: O.x, y: O.y - 1 }; dir = norm(sub(t, O)); end = add(conc ? t : O, mul(dir, 220)); }
  const sec = sectionAlong(world, d, add(O, mul(dir, -260)), end, T.name, g);
  return sec;
}

/** v0.69: the cut along any line: what it passes through and crosses from a to b. `g`: the gate whose aircraft to show;
 *  with none given, the first stand the line runs along (its door and stand both within 10 m of it). */
export function sectionAlong(world: World, d: Derived, a: Pt, b: Pt, name: string, g0?: Derived['gates'][number]): Section {
  const len = dist(a, b); const dir = norm(sub(b, a));
  const off = (p: Pt) => Math.abs((p.x - a.x) * dir.y - (p.y - a.y) * dir.x), along = (p: Pt) => (p.x - a.x) * dir.x + (p.y - a.y) * dir.y;
  const g = g0 ?? d.gates.filter(q => off(q.door) < 10 && off(q.stand) < 10 && along(q.door) > 0 && along(q.stand) < len && along(q.stand) > along(q.door)).sort((p, q) => along(p.door) - along(q.door))[0];
  const at = (s: number) => add(a, mul(dir, s));
  // modules: sampled every metre along the cut
  const slabs: SecSlab[] = [];
  for (const z of d.zones) { if (!SHOWN.has(z.type)) continue;
    let run: number | null = null;
    for (let s = 0; s <= len + 1; s += 1) { const inside = s <= len && inZone(at(s), z);
      if (inside && run === null) run = s;
      if (!inside && run !== null) { if (s - run >= 2) { const L = LEVELS[z.level]; const flat = z.type === 'parking' || z.type === 'rideshare';
          slabs.push({ s0: run, s1: s, z0: L.z0, z1: flat ? L.z0 + (z.floors ? z.floors * 3.2 : 0.4) : z.type === 'curb' ? L.z0 + 0.4 : L.z1 + (z.tall ? GREAT.rise : 0), type: z.type, level: z.level, style: styleOfZone(world, d, z) ?? STYLES[0], ...(z.mezz ? { mezz: true } : {}), ...(z.floors ? { floors: z.floors } : {}), ...(z.auto ? { auto: true } : {}), ...roofLine(z, styleOfZone(world, d, z) ?? STYLES[0], run, s, at, d), ...canopyLine(d, world, z, run, s, at, dir) }); }
        run = null; } } }
  slabs.sort((p, q) => p.s0 - q.s0 || p.level - q.level);
  // v1.31: tree columns within a bay of the cut, as they would be seen beyond it
  const trees: NonNullable<Section['trees']> = [];
  { const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len; const sOf = (p: Pt) => (p.x - a.x) * ux + (p.y - a.y) * uy;
    for (const z of d.zones) { const T = treesOf(z, d.budgets.get(z.id)?.spineW || 9); if (!T) continue; const L = LEVELS[z.level];
      for (const t of T.trees) { const off = Math.abs((t.base.x - a.x) * -uy + (t.base.y - a.y) * ux); const s = sOf(t.base); if (off > 9 || s < 0 || s > len) continue;
        const as = t.arms.map(sOf); trees.push({ s, s0: Math.min(...as), s1: Math.max(...as), z0: L.z0, fork: L.z1 - 0.6, top: roofTop(z) - 0.4 }); } }
    // (two rows seen one behind the other are one tree in the drawing)
    trees.sort((p, q) => p.s - q.s); for (let i = trees.length - 1; i > 0; i--) if (trees[i].s - trees[i - 1].s < 1.5) trees.splice(i, 1); }
  // v1.20: a square's lantern, where the cut runs under it
  const lanterns: NonNullable<Section['lanterns']> = [];
  const towers: NonNullable<Section['towers']> = [];
  for (const z of d.zones) if (z.type === 'concourse') for (const sh of d.shops.get(z.id) ?? []) { if (sh.use !== 'tower' || !sh.floors || sh.pts.length !== 4) continue;
    const c0 = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 }; const q = sh.pts.map(p => ({ x: c0.x + (p.x - c0.x) * 0.92, y: c0.y + (p.y - c0.y) * 0.92 }));
    let run: number | null = null; for (let s = 0; s <= len + 0.5; s += 0.5) { const inside = s <= len && pointInPoly(at(s), q); if (inside && run === null) run = s; if (!inside && run !== null) { if (s - run >= 2) towers.push({ s0: run, s1: s, z0: roofTop(z), floors: sh.floors }); run = null; } } }
  for (const z of d.zones) if (z.type === 'concourse') for (const sh of d.shops.get(z.id) ?? []) { if (sh.use !== 'square' || sh.pts.length !== 4) continue;
    const c0 = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 }; const q = sh.pts.map(p => ({ x: c0.x + (p.x - c0.x) * 0.86, y: c0.y + (p.y - c0.y) * 0.86 }));
    let run: number | null = null; for (let s = 0; s <= len + 0.5; s += 0.5) { const inside = s <= len && pointInPoly(at(s), q); if (inside && run === null) run = s; if (!inside && run !== null) { if (s - run >= 2) lanterns.push({ s0: run, s1: s, z0: roofTop(z), z1: roofTop(z) + USES.lantern }); run = null; } } }
  // v1.28: the gallery of a great hall
  const gals: NonNullable<Section['galleries']> = [];
  for (const z of d.zones) { if (z.type !== 'checkin' || !z.tall || !z.gallery) continue; const f = d.frames.get(z.id); const g = galleryOf(z, f ? { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 } : undefined); if (!g) continue;
    let run: number | null = null; for (let s = 0; s <= len + 0.5; s += 0.5) { const inside = s <= len && g.bays.some(q => pointInPoly(at(s), q)); if (inside && run === null) run = s;
      if (!inside && run !== null) { if (s - run >= 2) { const r0 = run; const e0 = Math.min(...g.bays.map(q => segDist(at(r0), q[0], q[1]))), e1 = Math.min(...g.bays.map(q => segDist(at(s), q[0], q[1]))); gals.push({ s0: r0, s1: s, edge: e0 <= e1 ? r0 : s, z: LEVELS[z.level].z0 + g.z }); } run = null; } } }
  // v1.34: escalator banks whose line the cut runs along (both ends within 5 m of it)
  const banks: NonNullable<Section['banks']> = []; { const ux = (b.x - a.x) / (len || 1), uy = (b.y - a.y) / (len || 1);
    for (const k of d.cores) { if (!k.run) continue; const h = k.run / 2; const c = { x: (k.top.x + k.foot.x) / 2, y: (k.top.y + k.foot.y) / 2 };
      const e0 = { x: c.x - k.dir.x * h, y: c.y - k.dir.y * h }, e1 = { x: c.x + k.dir.x * h, y: c.y + k.dir.y * h };
      if (segDist(e0, a, b) > 5 || segDist(e1, a, b) > 5) continue; const S = (p: Pt) => (p.x - a.x) * ux + (p.y - a.y) * uy;
      const ls = k.lift.map(S); banks.push({ s0: S(e0), s1: S(e1), lift: [Math.min(...ls), Math.max(...ls)] }); } }
  // v1.36: an atrium's opening where the cut runs through it
  const voids: NonNullable<Section['voids']> = []; for (const k of d.cores) { if (!k.void) continue; let run: number | null = null;
    for (let s = 0; s <= len + 0.5; s += 0.5) { const inside = s <= len && pointInPoly({ x: a.x + (b.x - a.x) * s / (len || 1), y: a.y + (b.y - a.y) * s / (len || 1) }, k.void); if (inside && run === null) run = s; if (!inside && run !== null) { if (s - run >= 2) voids.push({ s0: run, s1: s - 0.5 }); run = null; } } }
  // what it crosses
  const strips: SecStrip[] = []; const sOf = (p: Pt) => dist(a, p);
  for (const q of d.roadPieces) { if (d.rampRefs.has(q.ref)) continue; const x = segIntersection(a, b, q.a, q.b); if (x) strips.push({ s: sOf(x), w: q.lanes >= 4 ? 16 : 9, z: 0, kind: 'road' }); }
  for (const dk of [...d.decks, ...d.bridges]) for (let i = 1; i < dk.pts.length; i++) { const x = segIntersection(a, b, dk.pts[i - 1], dk.pts[i]); if (!x) continue;
    const t = dist(dk.pts[i - 1], x) / (dist(dk.pts[i - 1], dk.pts[i]) || 1); const zk = dk.zs[i - 1] + (dk.zs[i] - dk.zs[i - 1]) * t;
    if (zk > 0.08) strips.push({ s: sOf(x), w: dk.ws[i - 1] + (dk.ws[i] - dk.ws[i - 1]) * t, z: zk * LEVELS[1].z0, kind: 'deck' }); }
  for (const w of d.wayPieces) { const x = segIntersection(a, b, w.a, w.b); if (x) strips.push({ s: sOf(x), w: wayWidth(w.kind, w.cls, w.lanes), z: 0, kind: w.kind === 'taxi' ? 'taxi' : 'walk' }); }
  for (const l of d.airExtra) { const x = segIntersection(a, b, l.a, l.b); if (x) strips.push({ s: sOf(x), w: wayWidth('taxi', l.cls, 0), z: 0, kind: 'taxi' }); }
  // (a footbridge is seen from the side where the cut runs along it, within a few metres)
  for (const fb of d.footbridges) { const off = (p: Pt) => Math.abs((p.x - a.x) * dir.y - (p.y - a.y) * dir.x); if (off(fb.a) > 30 || off(fb.b) > 30) continue;
    const sa = (fb.a.x - a.x) * dir.x + (fb.a.y - a.y) * dir.y, sb = (fb.b.x - a.x) * dir.x + (fb.b.y - a.y) * dir.y; if (Math.abs(sb - sa) < 6) continue;
    const fwd = sa <= sb; strips.push({ s: (sa + sb) / 2, w: Math.abs(sb - sa), z: fb.z, kind: 'bridge', s0: Math.min(sa, sb), s1: Math.max(sa, sb), towers: fwd ? [fb.ends[0] === 'tower', fb.ends[1] === 'tower'] : [fb.ends[1] === 'tower', fb.ends[0] === 'tower'] }); }
  for (const r of d.runways) { const x = segIntersection(a, b, r.rw.a, r.rw.b); if (x) strips.push({ s: sOf(x), w: runwayWidth(r.length), z: 0, kind: 'runway' }); }
  // (two crossings of one road within a few metres are one road)
  strips.sort((p, q) => p.s - q.s);
  const merged: SecStrip[] = []; for (const q of strips) { const l = merged[merged.length - 1]; if (l && l.kind === q.kind && Math.abs(l.s - q.s) < 4 && Math.abs(l.z - q.z) < 1) continue; merged.push(q); }
  const sec: Section = { a, b, len, slabs, strips: merged, name, lanterns, towers, galleries: gals, banks, voids, trees: trees.filter(t => slabs.some(q => (q.type === 'checkin' || q.type === 'concourse') && t.s >= q.s0 && t.s <= q.s1 && q.z1 >= t.top)) };
  if (g) { const door = dist(a, g.door); const L = CLASSES[g.cls].length; const nose = dist(a, g.stand) - L / 2; sec.aircraft = { s: Math.max(door + 4, nose), len: L, cls: g.cls, door, gate: g.num }; }
  return sec;
}
