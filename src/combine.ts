// v1.10: things that make things. Two facilities that stand in the right relation to each other produce a third thing
// that neither would have alone, with a look in the plan and the model and a small effect on the day:
//   a bus station, a rideshare lot and a rental centre side by side (any two of them) are a GROUND TRANSPORT CENTRE:
//     one canopy over them all, and a wider catchment;
//   a hotel within reach of a terminal's hall gets a LINK: a glazed bridge to the departures level, and fuller rooms.
// Pure: worked out in derive from the zones that work (`served`), never saved.
import { Pt, Rect, segDist } from './geom';
import { zoneBox } from './shapes';
import { LEVELS } from './config';
import type { Zone } from './world';
import type { DeckSpan } from './frontage';

/** `gap`: how far apart two ground-transport lots may stand and still share a canopy (m). `boost`: what a centre of
 *  two, and of all three, adds to the catchment (on top of each facility's own; game tuning). `reach`: how far a hotel
 *  may stand from a hall and still be linked (m). `take`: what the link does to the hotel's revenue. `width`: the
 *  bridge's. `over`: its floor above a departures deck it crosses (m, a deck's clearance). */
export const COMBINE = { gap: 14, boost: [0.02, 0.035], reach: 170, take: 1.15, width: 6, over: 6.5, edge: 5 };

export interface Combo {
  kind: 'gtc' | 'link'; ids: number[]; name: string; gain: string;
  /** a centre's canopy (the lots' bounding box and a margin) and the kinds in it */
  box?: Rect; types?: string[];
  /** a link's ends (hotel wall to hall wall) and its floor's height */
  a?: Pt; b?: Pt; z?: number;
}

const GT = ['bus', 'rideshare', 'rental'];
const gapOf = (p: Rect, q: Rect) => Math.hypot(Math.max(0, p.x - (q.x + q.w), q.x - (p.x + p.w)), Math.max(0, p.y - (q.y + q.h), q.y - (p.y + p.h)));
/** The nearest points of two upright boxes. */
function nearest(p: Rect, q: Rect): [Pt, Pt] {
  const ax = (a0: number, a1: number, b0: number, b1: number): [number, number] => a1 < b0 ? [a1, b0] : b1 < a0 ? [a0, b1] : [(Math.max(a0, b0) + Math.min(a1, b1)) / 2, (Math.max(a0, b0) + Math.min(a1, b1)) / 2];
  const [x0, x1] = ax(p.x, p.x + p.w, q.x, q.x + q.w), [y0, y1] = ax(p.y, p.y + p.h, q.y, q.y + q.h);
  return [{ x: x0, y: y0 }, { x: x1, y: y1 }];
}

export function combosOf(zones: Zone[], served: Set<number>, decks: DeckSpan[]): Combo[] {
  const out: Combo[] = [];
  // ---- ground transport centres: groups of working bus, rideshare and rental lots within `gap` of each other
  const gt = zones.filter(z => GT.includes(z.type) && served.has(z.id)).map(z => ({ z, b: zoneBox(z) })); const seen = new Set<number>();
  for (const s of gt) { if (seen.has(s.z.id)) continue; const grp = [s]; seen.add(s.z.id);
    for (let i = 0; i < grp.length; i++) for (const o of gt) if (!seen.has(o.z.id) && gapOf(grp[i].b, o.b) <= COMBINE.gap) { seen.add(o.z.id); grp.push(o); }
    const types = [...new Set(grp.map(q => q.z.type))].sort(); if (types.length < 2) continue;
    const x0 = Math.min(...grp.map(q => q.b.x)) - COMBINE.edge, y0 = Math.min(...grp.map(q => q.b.y)) - COMBINE.edge, x1 = Math.max(...grp.map(q => q.b.x + q.b.w)) + COMBINE.edge, y1 = Math.max(...grp.map(q => q.b.y + q.b.h)) + COMBINE.edge;
    out.push({ kind: 'gtc', ids: grp.map(q => q.z.id).sort((p, q) => p - q), name: 'Ground transport centre', types, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
      gain: `one canopy over ${types.length === 3 ? 'bus, rideshare and rental' : types.join(' and ')}: +${(COMBINE.boost[types.length - 2] * 100).toFixed(1).replace('.0', '')}% demand on top of each one's own` }); }
  // ---- hotel links: each working hotel to the nearest check-in hall within reach
  const halls = zones.filter(z => z.type === 'checkin').map(z => ({ z, b: zoneBox(z) }));
  for (const h of zones) { if (h.type !== 'hotel' || !served.has(h.id)) continue; const hb = zoneBox(h);
    const best = halls.map(q => ({ q, g: gapOf(hb, q.b) })).filter(q => q.g <= COMBINE.reach && q.g > 4).sort((p, q) => p.g - q.g || p.q.z.id - q.q.z.id)[0]; if (!best) continue;
    const [a, b] = nearest(hb, best.q.b);
    // (its floor: the departures level, or over a departures deck it has to cross)
    const crosses = decks.some(k => k.pts.some((p, i) => i > 0 && (k.zs[i] > 0.3 || k.zs[i - 1] > 0.3) && [0.1, 0.3, 0.5, 0.7, 0.9].some(t => segDist({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, k.pts[i - 1], p) < 12)));
    out.push({ kind: 'link', ids: [h.id, best.q.z.id], name: 'Hotel link', a, b, z: LEVELS[1].z0 + (crosses ? COMBINE.over : 0.5),
      gain: `a glazed bridge to the departures level, ${Math.round(best.g)} m: rooms earn ${Math.round((COMBINE.take - 1) * 100)}% more` }); }
  return out;
}

/** What a zone could make with a neighbour it does not have yet, said for its inspector. */
export function comboHint(z: Zone, combos: Combo[]): string {
  const mine = combos.filter(c => c.ids.includes(z.id)); if (mine.length) return mine.map(c => `${c.name}: ${c.gain}.`).join(' ');
  if (GT.includes(z.type)) return `Standing alone. Within ${COMBINE.gap} m of ${GT.filter(t => t !== z.type).map(t => t === 'bus' ? 'a bus station' : t === 'rental' ? 'a rental centre' : 'a rideshare lot').join(' or ')} it becomes a ground transport centre under one canopy, and draws more passengers.`;
  if (z.type === 'hotel') return `No link. Within ${COMBINE.reach} m of a terminal's hall it gets a glazed bridge to the departures level, and its rooms earn ${Math.round((COMBINE.take - 1) * 100)}% more.`;
  return '';
}
