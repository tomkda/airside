/**
 * v1.27: roofs for buildings that are not a bar: a round or polygonal hub, and a free-drawn or cut building. Pure.
 * The one place their heights are worked out; the model, the roof plan and the section all read it (as they read
 * `roofRise` for a concourse or a hall).
 */
import { Pt } from './geom';
import { Style, ROOFS, roofRise } from './config';
import { Shaped, hallPts, centreOf } from './shapes';

/** The lantern over a hub's atrium, as a share of the hub's radius. */
export const LANTERN = 0.42;
/** How far a moving roof's skin stands above the flat roof line at its lowest. */
export const SKIN = 0.45;

export interface HubRoof {
  kind: 'wave' | 'folded' | 'dome'; c: Pt; R: number; amp: number;
  /** The rays the roof is set out on, round the eave: each to a point of the eave line; `tri` 1 on a ridge, 0 in a valley. */
  rays: { p: Pt; tri: number }[];
  /** Where the lantern stands along every ray (the eave is 1). */
  fl: number;
  /** The height above the flat roof line at `f` along a ray of ridge value `tri`. */
  h(f: number, tri: number): number;
  /** The same at a point of the plan. */
  at(p: Pt): number;
}
/**
 * A hub's roof in its terminal's architecture, with the eave `ov` out past the wall:
 * a wave is rings that swell from the eave to a crest at the lantern; a folded plate is pleats that run from the
 * lantern out to a zigzag eave, a ridge at every corner of a polygon (sixteen round a round one); a vault is a dome.
 */
export function hubRoof(z: Shaped, S: Style, ov = 0): HubRoof | null {
  if (!z.sides || (S.roof !== 'wave' && S.roof !== 'folded' && S.roof !== 'vault')) return null;
  const R = Math.min(z.w, z.h) / 2; if (R < 14) return null;
  const c = centreOf(z); const kind = S.roof === 'vault' ? 'dome' : S.roof;
  const out = hallPts(z, ov); const round = z.sides >= 24; const rays: { p: Pt; tri: number }[] = [];
  out.forEach((p, k) => { const q = out[(k + 1) % out.length];
    if (round) rays.push({ p, tri: k % 2 ? 0 : 1 });
    else { rays.push({ p, tri: 1 }); rays.push({ p: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, tri: 0 }); } });
  const fl = (LANTERN * R) / (R + ov); const span = R * (1 - LANTERN);
  // (the dome's rise is the barrel vault's: 17% of the span, at most 8 m)
  const amp = kind === 'dome' ? Math.min(8, 2 * R * 0.17) : Math.min(ROOFS.max, 2 * R * ROOFS.amp);
  const swells = Math.max(1, Math.round(span / ROOFS.waveLen + 0.5));   // (whole swells, so the lantern stands on a crest)
  const h = (f: number, tri: number) => { const t = Math.max(0, Math.min(1, (f - fl) / (1 - fl)));   // (0 at the lantern, 1 at the eave)
    return kind === 'wave' ? amp * (0.5 - 0.5 * Math.cos(2 * Math.PI * (1 - t) * (swells - 0.5))) : kind === 'folded' ? amp * (0.4 * (1 - t) + t * tri) : amp * (1 - t * t); };
  const at = (p: Pt) => { const x = p.x - c.x, y = p.y - c.y; if (Math.hypot(x, y) < 1e-6) return h(0, 0);
    for (let k = 0; k < rays.length; k++) { const A = rays[k], B = rays[(k + 1) % rays.length]; const ax = A.p.x - c.x, ay = A.p.y - c.y, bx = B.p.x - c.x, by = B.p.y - c.y; const den = ax * by - ay * bx; if (Math.abs(den) < 1e-9) continue;
      const a = (x * by - y * bx) / den, b = (ax * y - ay * x) / den; if (a < -1e-9 || b < -1e-9) continue;
      const f = a + b; return h(Math.min(1, f), f > 1e-9 ? (a * A.tri + b * B.tri) / f : 0); }
    return 0; };
  return { kind, c, R, amp, rays, fl, h, at };
}

export interface ShellRoof { o: Pt; u: Pt; q0: number; q1: number; across: number; qs: number[]; at(p: Pt): number; slope(p: Pt): number }
/**
 * A free-drawn or cut building's roof: the wave or the fold run across the building's own long axis (the axis its
 * outline is longest about), over the whole of it. `qs` are where it is cut for the model: at every ridge and valley
 * of a fold, every two metres of a wave.
 */
export function shellRoof(outer: Pt[], S: Style): ShellRoof | null {
  if ((S.roof !== 'wave' && S.roof !== 'folded') || outer.length < 3) return null;
  // the long axis: the principal axis of the outline, each edge weighing by its length
  let W = 0, cx = 0, cy = 0; const mids: { x: number; y: number; w: number }[] = [];
  outer.forEach((p, i) => { const q = outer[(i + 1) % outer.length]; const w = Math.hypot(q.x - p.x, q.y - p.y); mids.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, w }); W += w; cx += ((p.x + q.x) / 2) * w; cy += ((p.y + q.y) / 2) * w; });
  if (W < 1) return null; cx /= W; cy /= W;
  let sxx = 0, sxy = 0, syy = 0; for (const m of mids) { const x = m.x - cx, y = m.y - cy; sxx += x * x * m.w; sxy += x * y * m.w; syy += y * y * m.w; }
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // (an outline with no long axis to speak of takes the grid's, so its roof does not swing about as it is reshaped)
  const tr = sxx + syy, dt = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) + 4 * sxy * sxy)); if (tr > 0 && dt / tr < 0.12) ang = 0;
  const u = { x: Math.cos(ang), y: Math.sin(ang) }, v = { x: -u.y, y: u.x }; const o = { x: cx, y: cy };
  let q0 = Infinity, q1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of outer) { const q = (p.x - o.x) * u.x + (p.y - o.y) * u.y, t = (p.x - o.x) * v.x + (p.y - o.y) * v.y; q0 = Math.min(q0, q); q1 = Math.max(q1, q); v0 = Math.min(v0, t); v1 = Math.max(v1, t); }
  const across = v1 - v0; if (across < 18 || q1 - q0 < 18) return null;
  const step = S.roof === 'wave' ? 2 : ROOFS.foldLen / 2; const qs: number[] = []; for (let q = q0; q < q1 - 0.05; q += step) qs.push(q); qs.push(q1);
  const qOf = (p: Pt) => Math.max(0, Math.min(q1 - q0, (p.x - o.x) * u.x + (p.y - o.y) * u.y - q0));
  const at = (p: Pt) => roofRise(S, across, qOf(p));
  const slope = (p: Pt) => (roofRise(S, across, qOf(p) + 0.05) - roofRise(S, across, qOf(p) - 0.05)) / 0.1;
  return { o, u, q0, q1, across, qs, at, slope };
}
/** Is this building modelled from its outline alone (a free area in it, or a cut-out taken from it)? */
export function freeShell(sh: { cut?: boolean; ids: number[] }, zones: { id: number; poly?: Pt[] }[]): boolean {
  return !!sh.cut || sh.ids.some(id => !!zones.find(z => z.id === id)?.poly);
}
