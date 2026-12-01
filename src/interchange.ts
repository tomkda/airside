// v1.01: interchanges. The highway is two one-way carriageways either side of a median. A road brought to it does not
// meet it at a level junction: it is carried over both carriageways on a bridge, and one-way ramps join it to each
// direction without any turn across traffic (a trumpet, the interchange for a road that ends at a highway).
//
//   near side (the road's own side)        far side
//   road -> near carriageway: a right turn      far carriageway -> road: off after the bridge, round a loop, up to its end
//   near carriageway -> road: a right turn      road -> far carriageway: off the bridge, round outside the loop, on
//
// Where there is no room (a building, another road, the site's edge, the highway's curves, another interchange too
// near), the road keeps a level junction: it meets the near carriageway and crosses the median to the far one.
// Pure: derive calls it, and nothing here is saved.
import { Pt, add, sub, mul, dot, dist, norm, segDist, offsetLine } from './geom';
import { SITE, HIGHWAY } from './config';
import { hwySegs, hwyNear, roundDef, Round } from './ways';
import type { Way, Zone } from './world';
import type { DeckSpan } from './frontage';
import { inZone } from './shapes';

/** The geometry of one (m): the carriageways' centrelines stand `c` off the highway's; the road is at grade `rise` from
 *  it on either side (9 m of deck in 100 m, 9%: steep, as short bridges at junctions are); `merge` is how far along a
 *  near-side ramp joins; the loop is `loop` in radius (AASHTO's least for a 40 km/h loop ramp is about 45 m) and the
 *  outer connector runs `gap` outside it. */
export const IX = { c: 10.5, rise: 110, level: 18, merge: 170, loop: 44, gap: 18, lead: 150, run: 170, clear: 14 } as const;
export const IX_ID = 3000000;
/** The two carriageways as lines, each in its direction of travel (west to east on the south side, as traffic keeps right). */
export function carriageways(): { eb: Pt[]; wb: Pt[] } { return { eb: offsetLine(SITE.highway, IX.c), wb: [...offsetLine(SITE.highway, -IX.c)].reverse() }; }

export interface Interchange { id: number; road: number; at: Pt; kind: 'trumpet' | 'level'; why?: string; span: [number, number] }
export interface IxResult {
  ways: Way[];                                   // bridges and ramps (kind road; ramps one-way)
  cuts: Map<number, { end: 'a' | 'b'; to: Pt }>;  // drawn roads that now end where their bridge begins
  decks: DeckSpan[];                             // each bridge, as a deck the renderers raise
  level: { a: Pt; b: Pt; ref: number; lanes: number }[];   // level junctions: to the near carriageway and across the median
  list: Interchange[];
  refs: Set<number>;
}

const cubic = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t;
  return { x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x, y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y }; });
const quad = (p0: Pt, c: Pt, p1: Pt, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y }; });

export function interchanges(roads: Way[], rounds: Round[], zones: Zone[]): IxResult {
  const out: IxResult = { ways: [], cuts: new Map(), decks: [], level: [], list: [], refs: new Set() };
  const segs = hwySegs(); const taken: [number, number][] = [];
  const drawn = roads.filter(w => w.kind === 'road' && !w.fore);
  let k = 0;
  for (const w of drawn) for (const end of ['a', 'b'] as const) {
    const E = w[end]; const O = hwyNear(E); if (dist(E, O) > HIGHWAY.width / 2 + 6) continue;
    const seg = segs.reduce((b, s) => (segDist(O, s.a, s.b) < segDist(O, b.a, b.b) ? s : b), segs[0]);
    const t = norm(sub(seg.b, seg.a)); const r = { x: -t.y, y: t.x };   // along the highway west to east, and to its right (the eastbound side)
    // the road's direction as it arrives, from its last stretch
    const other = w.c ?? (end === 'a' ? w.b : w.a); const d = norm(sub(E, other)); if (dist(E, other) < 1) continue;
    const side = dot(d, r) > 0 ? -1 : 1;                 // the road comes from the left (-r) side if it is heading right
    const s = mul(r, -side);                             // across the highway, away from the road
    const f = mul(t, side);                              // the way the near carriageway flows (west on the north side)
    const e = mul(f, -1);                                // the way the far carriageway flows
    const id = IX_ID + k * 128; k++;
    const at = (es: number, ss: number): Pt => ({ x: O.x + e.x * es + s.x * ss, y: O.y + e.y * es + s.y * ss });
    const span: [number, number] = [dot(sub(at(-IX.merge, 0), SITE.highway[0]), t), dot(sub(at(IX.loop * 2 + IX.gap + IX.run, 0), SITE.highway[0]), t)]; span.sort((p, q) => p - q);
    const level = (why: string) => {
      const n1 = at(0, -IX.c), n2 = at(0, IX.c);
      out.level.push({ a: E, b: n1, ref: w.id, lanes: w.lanes }, { a: n1, b: n2, ref: w.id, lanes: w.lanes });
      out.list.push({ id, road: w.id, at: O, kind: 'level', why, span }); };
    // ---- can a trumpet stand here?
    const sq = Math.abs(dot(d, t));
    if (sq > 0.2) { level('the road meets the highway at too sharp an angle'); continue; }
    const along = dot(sub(O, seg.a), t), L = dist(seg.a, seg.b);
    if (along < IX.merge + 60 || along > L - (IX.loop * 2 + IX.gap + IX.run + 60)) { level('the highway curves too near'); continue; }
    if (taken.some(q => span[0] < q[1] + 30 && span[1] > q[0] - 30)) { level('another interchange stands too near'); continue; }
    // the bridge, from where the road leaves the ground to where it lands
    const P = at(0, -(IX.c + IX.rise)), S = at(0, IX.c + IX.rise);
    const C = add(S, mul(e, IX.loop)); const RO = IX.loop + IX.gap;
    const onC = (deg: number, R: number): Pt => { const a = (deg * Math.PI) / 180; return { x: C.x + (Math.sin(a) * e.x - Math.cos(a) * s.x) * R, y: C.y + (Math.sin(a) * e.y - Math.cos(a) * s.y) * R }; };
    // near side: a right turn on, a right turn off
    const r1 = quad(P, at(0, -(IX.c + 6)), at(-IX.merge, -IX.c), 10);        // road -> near carriageway (merging downstream: -e is f)
    const r2 = quad(at(IX.merge, -IX.c), at(0, -(IX.c + 6)), P, 10);         // near carriageway -> road
    // far side: off after the bridge and round the loop to the bridge's end; off the bridge, round outside the loop, and on
    const top = onC(0, IX.loop);
    const lead = cubic(at(IX.loop - IX.lead, IX.c), at(IX.loop - IX.lead + 70, IX.c), add(top, mul(e, -60)), top, 8);
    const loop = [...lead, ...Array.from({ length: 18 }, (_, i) => onC((i + 1) * 15, IX.loop))];
    const arc = Array.from({ length: 9 }, (_, i) => onC(235 - i * 15.6, RO)); const last = arc[arc.length - 1], prev = arc[arc.length - 2]; const dir = norm(sub(last, prev));
    const M = at(IX.loop + RO + IX.run, IX.c);
    const conn = [S, ...arc, ...cubic(last, add(last, mul(dir, 50)), add(M, mul(e, -90)), M, 8).slice(1)];
    // room: on the site, clear of buildings, lots, roundabouts and other roads
    const all = [P, S, ...r1, ...r2, ...loop, ...conn];
    if (all.some(p => p.x < 20 || p.y < 20 || p.x > SITE.width - 20 || p.y > SITE.height - 20)) { level('there is no room on the site'); continue; }
    if (all.some(p => zones.some(z => inZone(p, z, IX.clear)))) { level('a building or lot stands in the way'); continue; }
    if (all.some(p => rounds.some(q => dist(p, q) < roundDef(q).icd / 2 + IX.clear))) { level('a roundabout stands in the way'); continue; }
    const others = drawn.filter(q => q !== w);
    if ([...r1.slice(2), ...r2.slice(0, -2), ...loop, ...conn.slice(1)].some(p => others.some(q => segDist(p, q.a, q.b) < IX.clear))) { level('another road stands in the way'); continue; }
    taken.push(span);
    // ---- emit
    out.cuts.set(w.id, { end, to: P });
    const bridge: Way = { id, kind: 'road', a: P, b: S, cls: 0, lanes: w.lanes, bridge: id };
    out.ways.push(bridge); out.refs.add(id);
    const ramp = (pts: Pt[], base: number) => pts.slice(1).forEach((q, i) => { const rid = id + base + i; out.ways.push({ id: rid, kind: 'road', a: pts[i], b: q, cls: 0, lanes: 1, oneway: true, ix: true } as Way); out.refs.add(rid); });
    ramp(r1, 1); ramp(r2, 12);
    // (the lead passes under the bridge, which as a `bridge` joins nothing it crosses)
    ramp(loop, 23); ramp(conn, 60);
    // the bridge as a deck: level over the carriageways, a straight grade down to the ground either side
    const W = w.lanes >= 4 ? 16 : 9; const ss = [-(IX.c + IX.rise), -(IX.c + IX.level), IX.c + IX.level, IX.c + IX.rise];
    out.decks.push({ road: id, a: P, b: S, width: W, pts: ss.map(q => at(0, q)), zs: [0, 0.7, 0.7, 0], ws: ss.map(() => W), abut: ss.map(() => 0), gores: [], seams: [], arrows: [], branch: true });
    out.list.push({ id, road: w.id, at: O, kind: 'trumpet', span });
  }
  return out;
}
