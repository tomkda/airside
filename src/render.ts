// Canvas renderer. Reads sim state, never writes it.
// Far zoom reads as an airport-diagram print; zooming in reveals fit-out, people and vehicles.
// "2.5D" is an oblique projection: y compresses and heights lift toward the top of the screen.
import { TOWER, ROOFS, GREAT } from './config';
import { runwayExits } from './airfield';
import { Pt, Rect, add, mul, sub, norm, clamp, center, dist, sliceLine, offsetLine, polyLen, along, ribbon, segDist, pointInPoly } from './geom';
import { PAL, SITE, ZONES, LEVELS, Level, TUNE, TAXI_CLASSES, CLASSES, COMMERCE, FRONTAGE, Lod, GROWTH, WeatherKind, MOVER, LOS, STYLES, Style, FOOT , HIGHWAY, ESC } from './config';
import { Los, losKind, losNow, losDay } from './los';
import type { Sim, Flight, Pax } from './sim';
import { Zone, Shop, Frame, WayKind, wayWidth, runwayWidth, siteOf, padRect } from './world';
import type { LItem } from './layout';
import { Renderer3D } from './render3d';
import { scenery } from './scenery';
import { roadPlan } from './roads';
import { carPoses, CAR_COLS } from './traffic';
import { isRingRef, wayPts, wayMid , hwyDist } from './ways';
import { lotPlan, loungePlan, corePlan, spinePlan, gridOf, treesOf, towerPlate, Furn, bankPlan, Bank } from './fitout';
import { shopOpen, gateSign } from './hours';
import { rideSpot, seating, galleries } from './seating';
import { DECK } from './frontage';
import { inJunction, Shell } from './shell';
import { hubRoof, shellRoof, freeShell, LANTERN } from './roofs';
import { polyCentre, turn, centreOf, hallPts, shaped, gripsOf, Grip, zonePts, frameOf, bendPath, toWorld as shapeToWorld, heart, Shaped, inZone } from './shapes';
import { gripsFor, styleOfZone, roofTop } from './world';
const lerp2 = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** Sequential ramp for the commercial heatmap, pale sand to rust, in the print's palette. */
export function heatRamp(v: number, alpha = 1) {
  const t = clamp(v, 0, 1);
  const c0 = [226, 214, 188], c1 = [194, 133, 46], c2 = [140, 48, 28];
  const [p, q, k] = t < 0.5 ? [c0, c1, t / 0.5] : [c1, c2, (t - 0.5) / 0.5];
  const m = (i: number) => Math.round(p[i] + (q[i] - p[i]) * k);
  return `rgba(${m(0)},${m(1)},${m(2)},${(0.55 + 0.4 * t) * alpha})`;
}

export interface Camera { x: number; y: number; zoom: number }
export interface Ghost {
  kind: 'zone' | 'runway' | 'way' | 'round'; rect?: Rect & { rot?: number; sides?: number; poly?: Pt[] }; a?: Pt; b?: Pt; c?: Pt; r?: number; ok: boolean;
  way?: { kind: WayKind; cls: number; lanes: number }; snapA?: boolean; snapB?: boolean;
  extras?: { a: Pt; b: Pt; cls: number }[];
  /** v0.15: the modules a new terminal would be laid out with. */
  parts?: Rect[];
  /** v0.51: the level the shape is built on, where it is not the level shown (the 3D ghost stands on it) */
  level?: number;
}
export type Sel = { kind: 'zone' | 'runway' | 'way' | 'gate' | 'site' | 'round' | 'cut'; id: number; key?: string };

const HS = 3.4;            // vertical exaggeration for heights

/** v1.02: from this zoom the plan shows rooms furnished (about 1:250 on screen and closer). */
const FIT_ZOOM = 2.4;
const FLOOR: Record<string, string> = { shop: '#D8CEBB', food: '#E3CBA8', lounge: '#C9D3D8' };
const quadArea = (p: Pt[]) => Math.abs(p.reduce((t, q, i) => { const n = p[(i + 1) % p.length]; return t + q.x * n.y - n.x * q.y; }, 0)) / 2;
/** Inside a four-cornered room, or within `tol` of it. */
const inPoly4 = (q: Pt, p: Pt[], tol: number) => { const cx = (p[0].x + p[1].x + p[2].x + p[3].x) / 4, cy = (p[0].y + p[1].y + p[2].y + p[3].y) / 4; let r = 0; for (const k of p) r = Math.max(r, Math.hypot(k.x - cx, k.y - cy)); if (Math.hypot(q.x - cx, q.y - cy) > r + tol) return false;
  let inside = true; for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4]; const cr = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x); const cc = (b.x - a.x) * (cy - a.y) - (b.y - a.y) * (cx - a.x); if (cr * cc < 0 && Math.abs(cr) / Math.hypot(b.x - a.x, b.y - a.y) > tol) inside = false; } return inside; };
export class Renderer {
  ctx: CanvasRenderingContext2D;
  cam: Camera = { x: 3150, y: 2700, zoom: 0.5 };
  tilt = 0; tiltTarget = 0;
  level: Level = 1;
  overlay = false;             // queue and road-congestion heatmap (H)
  /** Level of detail (v0.8): the airfield diagram, the landside and roads, or one terminal opened up. */
  lod: Lod = 'landside';
  focus: number | null = null;  // the terminal site opened at LOD 'terminal'
  showFront = false;            // road tool: frontage guides where a road would grow a curb
  /** v0.8: a true 3D view with an orbiting camera (render3d.ts), made on first use. */
  mode3d = false;
  /** v0.43: a live edit is under way (ui.ts): the 3D model is rebuilt at most a few times a second meanwhile. */
  liveEdit = false;
  /** v0.66: the line of the section being shown, drawn on the plan as A–A */
  section: { a: Pt; b: Pt } | null = null;
  /** v1.29: the passenger the player has pinned (ui.ts sets it; drawn with a ring and the way ahead of them) */
  pinned: Pax | null = null;
  r3?: Renderer3D;
  weather: WeatherKind = 'clear';
  /** v0.9 feedback: modules pulse as they appear, and what you spent floats up from where you built. */
  private born = new Map<number, number>(); private knownIds: Set<number> | null = null; private dSeen: unknown = null;
  private floaters: { text: string; p: Pt; z: number; t0: number; color: string }[] = [];
  float(text: string, p: Pt, color: string = PAL.ink, z = 0) { this.floaters.push({ text, p, z, t0: performance.now(), color }); }
  commerce = false;            // commercial heatmap: footfall and revenue per lot (C)
  W = 0; H = 0; dpr = 1;
  selected: Sel | null = null;
  hover: Sel | null = null;
  ghost: Ghost | null = null;
  /** v0.19: the grip of the selected shape under the pointer, if any. */
  gripHot: Grip | null = null;
  private freeShells: Set<unknown> = new Set();   // (v1.27: the buildings modelled from their outline alone, this frame)
  private shellIds: Map<number, unknown> = new Map();   // zones drawn as part of a shell this frame
  cursor: Pt | null = null;
  showGuides = false;          // taxiway / concourse tools show where gates would grow    // snapped cursor point while a drawing tool is active

  constructor(public canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(r.width * this.dpr); this.canvas.height = Math.round(r.height * this.dpr);
    this.r3?.resize();
  }

  /** Switch between the plan and the 3D view, keeping the same place in view. */
  set3d(on: boolean) {
    if (on === this.mode3d) return;
    if (on) {
      if (!this.r3) this.r3 = new Renderer3D(this);
      this.r3.resize();
      this.r3.enterFrom(this.cam.x, this.cam.y, this.cam.zoom);
      this.r3.canvas.style.display = 'block'; this.r3.controls.enabled = true;
      this.tilt = this.tiltTarget = 0;
    } else if (this.r3) {
      const c = this.r3.planCamera(); this.cam = { x: c.x, y: c.y, zoom: c.zoom };
      this.r3.canvas.style.display = 'none'; this.r3.controls.enabled = false;
    }
    this.mode3d = on;
  }
  /** In 3D, left-drag orbits only with Select; with a build tool it draws. */
  setOrbitLeft(orbit: boolean) {
    if (!this.r3) return;
    (this.r3.controls.mouseButtons as Record<string, number | null>).LEFT = orbit ? 0 : null;
  }

  get yScale() { return 1 - 0.32 * this.tilt; }

  P(x: number, y: number, z = 0): [number, number] {
    if (this.mode3d && this.r3) return this.r3.project(x, y, z);
    const c = this.cam;
    return [(x - c.x) * c.zoom + this.W / 2, (y - c.y) * c.zoom * this.yScale + this.H / 2 - z * HS * this.tilt * c.zoom];
  }
  toWorld(sx: number, sy: number, z = 0): Pt {
    if (this.mode3d && this.r3) return this.r3.toWorld(sx, sy, z);
    const c = this.cam;
    return { x: (sx - this.W / 2) / c.zoom + c.x, y: (sy - this.H / 2 + z * HS * this.tilt * c.zoom) / (c.zoom * this.yScale) + c.y };
  }

  // ------------------------------------------------------------ helpers
  path(pts: Pt[], z = 0, close = true) {
    const g = this.ctx; g.beginPath();
    pts.forEach((p, i) => { const [x, y] = this.P(p.x, p.y, z); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    if (close) g.closePath();
  }
  /** The corners of a rectangle. A turned zone (v0.17) gives its turned corners; `pivot` turns a part of one about the zone's centre. */
  rectPts(r: Rect & { rot?: number; pivot?: Pt; sides?: number; bend?: number; taper?: number; poly?: Pt[]; twist?: number }): Pt[] {
    if (r.poly) return r.poly;   // a free-drawn area (v0.32)
    if (r.sides) return hallPts(r);   // a round or polygonal hall (v0.18)
    if (r.bend || r.taper || r.twist) return zonePts(r);    // a bent pier (v0.20) or a tapered one (v0.21)
    const c = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
    if (!r.rot) return c;
    const pv = r.pivot ?? { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    return c.map(p => turn(p, pv, r.rot!));
  }
  /** A rectangle given in a zone's own straight frame (`frameOf`), as it stands in the world: turned with the zone and, on a bent pier, following its curve. */
  part(zn: Shaped, r: Rect): Pt[] {
    return bendPath(zn, [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }], true);
  }
  line(a: Pt, b: Pt, wM: number, color: string, z = 0, cap: CanvasLineCap = 'butt', minPx = 0.6) {
    const g = this.ctx; g.strokeStyle = color; g.lineWidth = Math.max(minPx, wM * this.cam.zoom); g.lineCap = cap;
    this.path([a, b], z, false); g.stroke();
  }
  poly(pts: Pt[], fill: string, z = 0) { this.ctx.fillStyle = fill; this.path(pts, z); this.ctx.fill(); }
  label(text: string, p: Pt, z: number, px: number, color: string, opts: { weight?: number; spacing?: number; align?: CanvasTextAlign; rot?: number; bg?: string } = {}) {
    const g = this.ctx; const [x, y] = this.P(p.x, p.y, z);
    g.save(); g.translate(x, y); if (opts.rot) g.rotate(opts.rot);
    g.font = `${opts.weight ?? 600} ${px}px Archivo, "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = opts.align ?? 'center'; g.textBaseline = 'middle';
    (g as unknown as { letterSpacing: string }).letterSpacing = `${opts.spacing ?? 0.12 * px}px`;
    if (opts.bg) { const w = g.measureText(text).width + 8; g.fillStyle = opts.bg; g.fillRect(-w / 2, -px * 0.75, w, px * 1.5); }
    g.fillStyle = color; g.fillText(text, 0, 0); g.restore();
  }

  nightness(t: number) {
    const m = t % 1440; const rise = 6.25 * 60, set = 19.75 * 60, tw = 45;
    if (m < rise - tw || m > set + tw) return 1;
    if (m < rise + tw) return 1 - (m - (rise - tw)) / (2 * tw);
    if (m > set - tw) return (m - (set - tw)) / (2 * tw);
    return 0;
  }

  // ------------------------------------------------------------ frame
  draw(sim: Sim) {
    const g = this.ctx;
    if (sim.d !== this.dSeen) {
      this.dSeen = sim.d; const ids = new Set(sim.d.zones.map(q => q.id)); const now = performance.now();
      if (this.knownIds) for (const id of ids) if (!this.knownIds.has(id)) this.born.set(id, now);
      this.knownIds = ids;
    }
    if (this.mode3d && this.r3) {
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.W, this.H);
      this.r3.draw(sim, this.nightness(sim.t));
      if (this.weather !== 'fog') this.drawWeather(sim);
      this.drawGrips(sim);   // (v0.43: a selected building's grips, on its roof)
      this.drawPin(sim);
      this.drawFloaters();
      return;
    }
    this.tilt += (this.tiltTarget - this.tilt) * 0.18;
    if (Math.abs(this.tilt - this.tiltTarget) < 0.002) this.tilt = this.tiltTarget;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = PAL.groundDeep; g.fillRect(0, 0, this.W, this.H);

    const lod = this.lod;
    this.drawTerrain();
    this.drawRoads(sim);
    this.drawGround(sim);
    this.drawAirfield(sim);
    this.drawApronJoints(sim);
    this.drawLots(sim);
    if (lod !== 'airfield') this.drawWalks(sim);
    this.drawScenery(sim);
    this.drawDecks(sim);
    this.drawFootbridges(sim);
    this.drawCombos(sim);
    this.drawTrain(sim);
    this.drawStands(sim);
    this.drawGateSlots(sim);   // (v0.56: at every level of detail: the places a stand could be built are the invitation)
    this.drawGateGuides(sim, this.showGuides);
    this.drawSites(sim);
    this.drawBuildings(sim);
    this.drawFrontGuides(sim);
    if (lod !== 'airfield') this.drawCars(sim);
    if (lod === 'terminal') this.drawPax(sim);
    this.drawAircraft(sim);
    this.drawFocus(sim);
    this.drawLinks(sim);
    if (this.section) {   // v0.66: where the section is cut
      const { a, b } = this.section; g.save(); g.setLineDash([14, 5, 3, 5]); g.strokeStyle = 'rgba(176,71,43,0.9)'; g.lineWidth = 1.6; this.path([a, b], 0, false); g.stroke(); g.restore();
      const dd = norm(sub(b, a)); for (const [q, sg] of [[a, 1], [b, -1]] as [Pt, number][]) { const m = add(q, mul(dd, sg * 14)); this.label('A', m, 0, 13, '#B0472B', { weight: 800, bg: 'rgba(244,237,223,0.9)' }); }
    }
    this.drawGrips(sim);
    this.drawPin(sim);
    this.drawGhost();
    this.drawPulses(sim);

    const n = this.nightness(sim.t);
    if (n > 0) {
      g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgba(70,78,118,${0.42 * n})`; g.fillRect(0, 0, this.W, this.H); g.restore();
      this.drawLights(sim, n);
    }
    this.drawWeather(sim);
    if (this.cam.zoom > 0.1) this.drawSheet();
    this.drawFloaters();
  }

  /** New modules and curbs: a ring that grows out from the outline and fades. */
  drawPulses(sim: Sim) {
    const now = performance.now(); const g = this.ctx;
    for (const [id, t0] of this.born) {
      const k = (now - t0) / 1100; if (k >= 1) { this.born.delete(id); continue; }
      const zn = sim.d.zones.find(q => q.id === id); if (!zn) continue;
      const grow = (8 + 22 * k) / this.cam.zoom;
      g.strokeStyle = zn.auto ? `rgba(194,133,46,${1 - k})` : `rgba(47,93,124,${1 - k})`; g.lineWidth = 3 * (1 - k) + 1;
      this.path(this.rectPts({ x: zn.x - grow, y: zn.y - grow, w: zn.w + 2 * grow, h: zn.h + 2 * grow, rot: zn.rot, sides: zn.sides, bend: zn.bend, taper: zn.taper, twist: zn.twist, pivot: centreOf(zn) }), 0); g.stroke();
      if (k < 0.5) this.poly(this.rectPts(zn), `rgba(255,248,230,${0.5 - k})`, 0);
    }
  }
  /** Costs and grants rising from where they happened. */
  drawFloaters() {
    const now = performance.now();
    this.floaters = this.floaters.filter(f => now - f.t0 < 1800);
    for (const f of this.floaters) {
      const k = (now - f.t0) / 1800;
      const [x, y] = this.P(f.p.x, f.p.y, f.z);
      const g = this.ctx; g.save(); g.globalAlpha = 1 - k * k;
      g.font = '800 15px Archivo, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 4; g.strokeStyle = 'rgba(244,237,223,0.95)'; g.strokeText(f.text, x, y - 46 * k);
      g.fillStyle = f.color; g.fillText(f.text, x, y - 46 * k); g.restore();
    }
  }

  drawTerrain() {
    const g = this.ctx; const z = this.cam.zoom;
    this.poly(this.rectPts({ x: 0, y: 0, w: SITE.width, h: SITE.height }), PAL.ground);
    this.poly(SITE.lake, PAL.lake);
    g.strokeStyle = PAL.lakeEdge; g.lineWidth = 1; this.path(SITE.lake); g.stroke();
    if (z < 0.6) this.label('NORTH BAY', { x: 700, y: 1500 }, 0, 10, PAL.ink3, { spacing: 4, rot: -1.2 });
    for (let x = SITE.cityX; x < SITE.width; x += 150) for (let y = 300; y < SITE.height - 200; y += 150) {
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; const r = h - Math.floor(h);
      if (r < 0.18) continue;
      this.poly(this.rectPts({ x: x + 18, y: y + 18, w: 114 * (0.7 + 0.3 * r), h: 114 }), PAL.groundDeep);
    }
    if (z < 0.9) this.label('LAKESHORE', { x: SITE.cityX + 520, y: 2400 }, 0, clamp(220 * z, 11, 22), PAL.ink3, { weight: 800, spacing: 6 });
    const b = SITE.buildable;
    g.setLineDash([4, 5]); g.strokeStyle = PAL.ink3; g.lineWidth = 0.8; this.path(this.rectPts(b)); g.stroke(); g.setLineDash([]);
    if (z > 0.7) {
      g.strokeStyle = 'rgba(40,36,30,0.05)'; g.lineWidth = 1;
      const tl = this.toWorld(0, 0), br = this.toWorld(this.W, this.H);
      const step = z > 2.5 ? 10 : 50;
      g.beginPath();
      for (let x = Math.floor(tl.x / step) * step; x < br.x; x += step) { const [sx] = this.P(x, 0); g.moveTo(sx, 0); g.lineTo(sx, this.H); }
      for (let y = Math.floor(tl.y / step) * step; y < br.y; y += step) { const [, sy] = this.P(0, y); g.moveTo(0, sy); g.lineTo(this.W, sy); }
      g.stroke();
    }
  }

  // ------------------------------------------------------------ roads (vehicles), drawn from roads.ts
  curve(k: { p1: Pt; c: Pt; p2: Pt }, wM: number, color: string, minPx = 1) {
    const g = this.ctx; g.strokeStyle = color; g.lineWidth = Math.max(minPx, wM * this.cam.zoom); g.lineCap = 'butt';
    const [x1, y1] = this.P(k.p1.x, k.p1.y), [cx, cy] = this.P(k.c.x, k.c.y), [x2, y2] = this.P(k.p2.x, k.p2.y);
    g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(cx, cy, x2, y2); g.stroke();
  }
  drawRoads(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom; const HY = SITE.highwayY;
    const RP = roadPlan(sim.d); const far = this.lod === 'airfield';
    const groundPaths = RP.paths.filter(q => !q.ramp);   // v0.27: a deck ramp is drawn with its deck, not on the ground
    const VERGE = 'rgba(150,158,118,0.28)', KERB = '#8A8375', ASPHALT = '#9C968A', HWY = '#948E83', LINE = '#F1EBDC', YEL = '#D9B24C';
    g.lineJoin = 'round';
    if (far) g.globalAlpha = 0.55;
    // grass verge, kerb, asphalt: each road as one smooth path, then the turning curves and ramps that round every junction
    const ringOut = (r: { r: number; w: number }) => r.r + r.w / 2;
    if (!far && z > 0.3) {
      for (const s of groundPaths) this.pline(s.pts, s.w + (s.hwy ? 14 : 9), VERGE, 'round', 2);
      for (const k of RP.ramps) this.curve(k, k.w + 9, VERGE, 2);
      for (const r of RP.rounds) this.disc(r.c, ringOut(r) + 5, VERGE);
    }
    for (const s of groundPaths) this.pline(s.pts, s.w + 1.6, KERB, 'round', 1.6);
    for (const k of [...RP.turns, ...RP.ramps]) this.curve(k, k.w + 1.6, KERB, 1.6);
    for (const r of RP.rounds) this.disc(r.c, ringOut(r) + 0.8, KERB);
    for (const s of groundPaths) this.pline(s.pts, s.w, s.hwy ? HWY : ASPHALT, 'round', 1);
    for (const k of [...RP.turns, ...RP.ramps]) this.curve(k, k.w, ASPHALT, 1);
    for (const r of RP.rounds) this.disc(r.c, ringOut(r), ASPHALT);
    g.globalAlpha = 1;
    // roundabouts: a paved truck apron round a planted island
    for (const r of RP.rounds) {
      const inner = r.r - r.w / 2;
      this.disc(r.c, inner, far ? '#B5BD92' : '#B9AE9B');
      if (far) continue;
      this.disc(r.c, inner - 0.3, '#C9BFAC'); this.disc(r.c, inner - 2.2, KERB); this.disc(r.c, inner - 2.6, '#B5BD92');
      if (z > 0.6 && inner > 9) this.ring(r.c, (inner - 2.6) * 0.62, 0.5, 'rgba(96,112,72,0.35)');
    }
    // congestion overlay
    if (this.overlay) for (const e of sim.d.road.edges) {
      const x = sim.edgeLoadRatio(e.id); if (x < 0.25) continue;
      const col = x < 0.5 ? 'rgba(194,133,46,0.55)' : x < 1 ? 'rgba(194,96,46,0.7)' : 'rgba(176,71,43,0.85)';
      this.line(sim.d.road.nodes[e.u], sim.d.road.nodes[e.v], e.kind === 'hwy' ? 24 : isRingRef(e.ref) ? 6 : wayWidth('road', 0, e.lanes), col, 0, 'round', 2);
    }
    if (z > 0.35 && !far) {
      const dash = [Math.max(2, 3 * z), Math.max(3, 6 * z)];
      for (const s of groundPaths) {
        if (s.len - s.trimA - s.trimB < 2) continue;
        const mid = sliceLine(s.pts, s.trimA, s.len - s.trimB);
        const off = (k: number, w: number, col: string, mp = 0.5) => this.pline(offsetLine(mid, k), w, col, 'butt', mp);
        // edge lines; on a one-way road the left one is yellow
        if (!s.hwy) { off(s.w / 2 - 0.5, 0.18, LINE); off(-(s.w / 2 - 0.5), 0.18, s.ow ? YEL : LINE); }
        if (s.hwy) {   // three lanes each way either side of a barrier
          // (v1.01: one carriageway: a yellow line at its inside edge, white at the outside, two lane lines)
          this.pline(offsetLine(s.pts, HIGHWAY.cEdge[0]), 0.18, YEL, 'butt', 0.5); this.pline(offsetLine(s.pts, HIGHWAY.cEdge[1]), 0.18, LINE, 'butt', 0.5);
          g.setLineDash(dash); for (const q of HIGHWAY.cLines) this.pline(offsetLine(s.pts, q), 0.18, LINE, 'butt', 0.5); g.setLineDash([]);
        } else if (s.ow) {
          g.setLineDash(dash); for (const k of s.lanes >= 4 ? [-s.w / 4, 0, s.w / 4] : [0]) off(k, 0.18, LINE); g.setLineDash([]);
        } else if (s.lanes >= 4) {
          g.setLineDash(dash); for (const k of [-1, 1]) off(k * s.w / 4, 0.18, LINE); g.setLineDash([]);
          for (const k of [-1.1, 1.1]) off(k, 0.16, YEL);
        } else { g.setLineDash(dash); off(0, 0.2, YEL, 0.6); g.setLineDash([]); }
      }
      // planted medians, with a tree every 14 m
      for (const m of RP.medians) {
        this.pline(m, 1.9, '#8A8375', 'round', 1.2); this.pline(m, 1.5, '#B5BD92', 'round', 1);
        if (z > 0.8) { const L = polyLen(m); g.fillStyle = 'rgba(96,112,72,0.7)'; g.beginPath(); for (let u = 5; u < L - 3; u += 14) { const p = along(m, u).p; const [x, y] = this.P(p.x, p.y); g.moveTo(x + 1.6 * z, y); g.ellipse(x, y, 1.6 * z, 1.6 * z * this.yScale, 0, 0, Math.PI * 2); } g.fill(); }
      }
      // roundabout markings: splitter islands, yield lines, the ring's edge lines, arrows round the ring
      for (const il of RP.islands) { g.strokeStyle = KERB; g.lineWidth = Math.max(1, 0.5 * z); g.lineJoin = 'round'; this.path(il, 0); g.stroke(); this.poly(il, '#C9BFAC'); }
      if (z > 0.5) { g.setLineDash([Math.max(1.5, 0.9 * z), Math.max(1.5, 0.9 * z)]); for (const y of RP.yields) this.line(y.a, y.b, 0.5, LINE, 0, 'butt', 1); g.setLineDash([]); }
      for (const r of RP.rounds) {
        this.ring(r.c, r.r - r.w / 2 + 0.45, 0.18, YEL);
        if (r.lanes > 1) { g.setLineDash(dash); this.ring(r.c, r.r, 0.18, LINE); g.setLineDash([]); }
        // the outer edge line breaks at each entry
        const gaps = r.entries.map(e => ({ a: e.ang, h: Math.min(0.9, (e.w / 2 + 9) / ringOut(r)) })).sort((p, q) => p.a - q.a);
        if (!gaps.length) this.ring(r.c, ringOut(r) - 0.45, 0.18, LINE);
        else for (let i = 0; i < gaps.length; i++) {
          const a0 = gaps[i].a + gaps[i].h; const nx = gaps[(i + 1) % gaps.length]; let a1 = nx.a - nx.h; if (i === gaps.length - 1) a1 += Math.PI * 2;
          if (a1 > a0) this.ring(r.c, ringOut(r) - 0.45, 0.18, LINE, a0, a1);
        }
        if (z > 1) {
          const n = Math.max(3, Math.round(r.r / 5));
          for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.3; if (r.entries.some(e => Math.abs(Math.atan2(Math.sin(a - e.ang), Math.cos(a - e.ang))) < 0.3)) continue; this.arrow({ x: r.c.x + Math.cos(a) * r.r, y: r.c.y + Math.sin(a) * r.r }, a - Math.PI / 2, 'ahead', LINE); }
        }
      }
      if (z > 0.55) for (const st of RP.stops) this.line(st.a, st.b, 0.5, LINE, 0, 'butt', 1);
      if (z > 1) for (const ar of RP.arrows) this.arrow(ar.p, ar.ang, ar.kind, LINE);
      // gate plazas: booths and barrier arms, IN on the right as you arrive
      if (z > 0.45) for (const gt of RP.gates) {
        const n = { x: -gt.dir.y, y: gt.dir.x }; const c = add(gt.p, mul(gt.dir, 3));
        this.poly([add(gt.p, mul(n, -6)), add(gt.p, mul(n, 6)), add(add(gt.p, mul(n, 6)), mul(gt.dir, 9)), add(add(gt.p, mul(n, -6)), mul(gt.dir, 9))], ASPHALT);
        this.poly([add(c, mul(n, -0.9)), add(c, mul(n, 0.9)), add(add(c, mul(n, 0.9)), mul(gt.dir, 3)), add(add(c, mul(n, -0.9)), mul(gt.dir, 3))], PAL.ink2);
        for (const k of [-1, 1]) this.line(add(c, mul(n, k * 0.9)), add(c, mul(n, k * 4.6)), 0.35, PAL.bad, 0, 'butt', 1.2);
        if (z > 1.2) {
          if (gt.twin) { const first = RP.gates.find(q => q.zone === gt.zone) === gt; this.label(first ? 'IN' : 'OUT', add(gt.p, mul(gt.dir, -5)), 0, 7.5, LINE, { weight: 800, spacing: 0.8 }); }
          else { this.label('IN', add(add(gt.p, mul(n, 2.4)), mul(gt.dir, -4)), 0, 7, LINE, { weight: 800, spacing: 0.5 }); this.label('OUT', add(add(gt.p, mul(n, -2.4)), mul(gt.dir, -4)), 0, 7, LINE, { weight: 800, spacing: 0.5 }); }
        }
      }
    }
    if (!far && z > 0.3) { this.pline(SITE.highway, HIGHWAY.median * 2 - 1.2, 'rgba(150,158,118,0.9)', 'butt', 1); this.pline(SITE.highway, 0.5, '#CFC8BA', 'butt', 0.6); }   // (v1.01: the median's planting and its barrier)
    this.label('STATE ROUTE 12', { x: 1500, y: HY + 54 }, 0, clamp(60 * z, 8, 11), PAL.ink3, { spacing: 3 });
    this.label('TO LAKESHORE →', { x: 6000, y: HY + 54 }, 0, clamp(60 * z, 8, 11), PAL.ink3, { spacing: 3 });
    for (const r of sim.world.ways) if (r.kind === 'road') this.wayHighlight(r.id, r.a, r.b, wayWidth('road', 0, r.lanes), wayPts(r));
    for (const r of RP.rounds) {
      const sel = this.selected?.kind === 'round' && this.selected.id === r.id, hov = this.hover?.kind === 'round' && this.hover.id === r.id;
      if (sel || hov) this.ring(r.c, ringOut(r) + 3, 3, sel ? 'rgba(47,93,124,0.45)' : 'rgba(47,93,124,0.25)');
    }
  }
  /** A painted lane arrow: ahead, or hooked left or right. */
  arrow(p: Pt, ang: number, kind: 'ahead' | 'left' | 'right', color: string) {
    const g = this.ctx; const z = this.cam.zoom; const [x, y] = this.P(p.x, p.y);
    g.save(); g.translate(x, y); g.scale(z, z * this.yScale); g.rotate(ang);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 0.35; g.lineCap = 'butt';
    const k = kind === 'left' ? -1 : 1;
    g.beginPath(); g.moveTo(-3, 0); g.lineTo(kind === 'ahead' ? 1.5 : 0.6, 0); if (kind !== 'ahead') g.lineTo(0.6, k * 0.9); g.stroke();
    g.beginPath(); if (kind === 'ahead') { g.moveTo(3, 0); g.lineTo(1.2, -0.8); g.lineTo(1.2, 0.8); } else { g.moveTo(0.6, k * 2.3); g.lineTo(-0.2, k * 0.9); g.lineTo(1.4, k * 0.9); } g.closePath(); g.fill();
    g.restore();
  }

  // ------------------------------------------------------------ sidewalks (people): pale paving with fine edges
  drawWalks(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    const walks = [...sim.d.wayPieces.filter(w => w.kind === 'walk'), ...sim.d.autoWalks];   // (v0.46: a curved one as its chords)
    if (z < 0.3) {
      g.setLineDash([2, 2]);
      for (const w of walks) this.line(w.a, w.b, 0, PAL.walkEdge, 0, 'butt', 1.2);
      g.setLineDash([]);
    } else {
      for (const w of walks) this.line(w.a, w.b, 4 + 0.8, PAL.walkEdge, 0, 'square', 2);
      for (const w of walks) this.line(w.a, w.b, 4, PAL.walk, 0, 'square', 1);
      if (z > 1.2) for (const w of walks) {   // paving joints
        const L = dist(w.a, w.b); const d = norm(sub(w.b, w.a)); const n = { x: -d.y, y: d.x };
        for (let s = 3; s < L; s += 3) { const p = add(w.a, mul(d, s)); this.line(add(p, mul(n, -2)), add(p, mul(n, 2)), 0.12, PAL.walkEdge, 0, 'butt', 0.4); }
      }
    }
    // crosswalks: where a sidewalk crosses a road, the asphalt shows through with zebra bars
    if (z > 0.3) for (const c of sim.d.crosswalks) {
      const road = { x: Math.cos(c.ang), y: Math.sin(c.ang) }, walk = { x: -road.y, y: road.x };
      const half = c.width / 2;
      this.line(add(c.p, mul(walk, -half)), add(c.p, mul(walk, half)), 5.2, PAL.road, 0, 'butt', 1);
      if (z > 0.6) for (let s = -half + 0.9; s <= half - 0.6; s += 1.5) {
        const m = add(c.p, mul(walk, s));
        this.line(add(m, mul(road, -2)), add(m, mul(road, 2)), 0.75, PAL.roadLine, 0, 'butt', 0.6);
      }
    }
    // (v0.46: highlighted along the whole curve, not chord by chord)
    for (const w of [...sim.world.ways.filter(q => q.kind === 'walk'), ...sim.d.autoWalks]) this.wayHighlight(w.id, w.a, w.b, 4, wayPts(w));
    void g;
  }

  /** A stroked polyline, w metres wide. */
  pline(pts: Pt[], wM: number, color: string, cap: CanvasLineCap = 'butt', minPx = 0.6) {
    if (pts.length < 2) return;
    const g = this.ctx; g.strokeStyle = color; g.lineWidth = Math.max(minPx, wM * this.cam.zoom); g.lineCap = cap; g.lineJoin = 'round';
    this.path(pts, 0, false); g.stroke();
  }
  disc(c: Pt, r: number, fill: string) {
    const g = this.ctx; const [x, y] = this.P(c.x, c.y); const z = this.cam.zoom;
    g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, Math.max(0.5, r * z), Math.max(0.5, r * z * this.yScale), 0, 0, Math.PI * 2); g.fill();
  }
  ring(c: Pt, r: number, wM: number, color: string, a0 = 0, a1 = Math.PI * 2) {
    const g = this.ctx; const [x, y] = this.P(c.x, c.y); const z = this.cam.zoom;
    g.strokeStyle = color; g.lineWidth = Math.max(0.6, wM * z); g.lineCap = 'butt';
    g.beginPath(); g.ellipse(x, y, Math.max(0.5, r * z), Math.max(0.5, r * z * this.yScale), 0, a0, a1); g.stroke();
  }
  wayHighlight(id: number, a: Pt, b: Pt, w: number, pts?: Pt[]) {
    const sel = this.selected?.kind === 'way' && this.selected.id === id;
    const hov = this.hover?.kind === 'way' && this.hover.id === id;
    if (!sel && !hov) return;
    this.ctx.globalAlpha = sel ? 0.9 : 0.5;
    this.pline(pts ?? [a, b], w + 10, 'rgba(47,93,124,0.45)', 'round', 4);
    this.ctx.globalAlpha = 1;
  }

  drawAirfield(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom; const d = sim.d;
    for (const a of d.aprons) this.poly(a.pts, PAL.pave);
    for (const p of d.pads) this.poly(p, PAL.pave);
    // Taxiways (player) plus generated stubs into aprons and onto runways
    g.lineJoin = 'round';
    const taxis = sim.d.wayPieces.filter(w => w.kind === 'taxi');   // (v0.46: a curved one as its chords)
    for (const t of taxis) this.line(t.a, t.b, wayWidth('taxi', t.cls, 0), PAL.pave, 0, 'round', 1.2);
    for (const t of d.airExtra) this.line(t.a, t.b, wayWidth('taxi', t.cls, 0), PAL.pave, 0, 'round', 1.2);
    this.drawFillets(sim);
    if (z > 0.6) {
      for (const t of taxis) this.line(t.a, t.b, 0.4, PAL.paveLine, 0, 'butt', 0.6);
      for (const t of d.airExtra) this.line(t.a, t.b, 0.4, PAL.paveLine, 0, 'round', 0.6);   // self-laid taxilanes and links carry a centreline too
      for (const t of taxis) if (t.cls >= 3) {   // Code F: edge stripes
        const n = norm({ x: -(t.b.y - t.a.y), y: t.b.x - t.a.x }); const k = TAXI_CLASSES[1].width / 2 - 2;
        for (const s of [-k, k]) this.line(add(t.a, mul(n, s)), add(t.b, mul(n, s)), 0.3, PAL.paveLine, 0, 'butt', 0.5);
      }
    }
    for (const t of sim.world.ways) if (t.kind === 'taxi') this.wayHighlight(t.id, t.a, t.b, wayWidth('taxi', t.cls, 0), wayPts(t));
    // Runways: shoulders, pavement, designators
    for (const r of d.runways) {
      const ext = mul(r.dir, 70);
      this.line(sub(r.rw.a, ext), add(r.rw.b, ext), r.width + 14, PAL.pave);
      this.line(r.rw.a, r.rw.b, r.width, PAL.runway);
      const px = clamp(20 * z, 6, 13);
      const rot = Math.atan2(r.dir.y * this.yScale, r.dir.x);
      const up = Math.cos(rot) < 0;
      const ang = up ? rot + Math.PI : rot;
      this.label(r.labels[0], add(r.rw.a, mul(r.dir, 70 + px / z)), 0, px, PAL.paveLine, { rot: ang + (up ? Math.PI / 2 : -Math.PI / 2), weight: 700, spacing: 1 });
      this.label(r.labels[1], add(r.rw.b, mul(r.dir, -70 - px / z)), 0, px, PAL.paveLine, { rot: ang + (up ? -Math.PI / 2 : Math.PI / 2), weight: 700, spacing: 1 });
      if (z > 0.6) {
        g.setLineDash([30 * z, 20 * z]);
        this.line(add(r.rw.a, mul(r.dir, 160)), add(r.rw.b, mul(r.dir, -160)), 0.9, 'rgba(230,220,200,0.55)');
        g.setLineDash([]);
        // threshold piano keys, count by width
        const keys = Math.round(r.width / 7.5);
        for (const [end, dir] of [[r.rw.a, r.dir], [r.rw.b, mul(r.dir, -1)]] as [Pt, Pt][]) {
          for (let i = 0; i < keys; i++) {
            const off = (i - (keys - 1) / 2) * (r.width / keys);
            const p = add(add(end, mul(dir, 10)), mul(r.normal, off));
            this.line(p, add(p, mul(dir, 30)), Math.min(1.8, r.width / keys * 0.5), 'rgba(230,220,200,0.6)');
          }
        }
      }
      const sel = this.selected?.kind === 'runway' && this.selected.id === r.rw.id;
      const hov = this.hover?.kind === 'runway' && this.hover.id === r.rw.id;
      if (sel || hov) { g.globalAlpha = sel ? 1 : 0.5; this.line(r.rw.a, r.rw.b, r.width + 30, 'rgba(47,93,124,0.35)'); g.globalAlpha = 1; }
      if (sel && r.cls >= 0) {
        // v0.63: the stretch where an exit counts, landing into the prevailing wind, and the exits counted in it
        const X = runwayExits(d, r); const th = X.fromA ? r.rw.a : r.rw.b, dir = X.fromA ? r.dir : mul(r.dir, -1);
        const at = (s: number, o: number) => add(add(th, mul(dir, s)), mul(r.normal, o));
        const o = r.width / 2 + 9;
        for (const k of [-1, 1]) this.line(at(X.lo, k * o), at(X.hi, k * o), 3, 'rgba(194,133,46,0.9)');
        for (const s of [X.lo, X.hi]) this.line(at(s, -o - 6), at(s, o + 6), 2, 'rgba(194,133,46,0.9)');
        for (const s of X.all) { const on = X.at.includes(s); const [x, y] = this.P(...Object.values(at(s, 0)) as [number, number]);
          g.beginPath(); g.arc(x, y, on ? 6 : 4, 0, Math.PI * 2); g.fillStyle = on ? 'rgba(194,133,46,1)' : 'rgba(120,120,120,0.8)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
      }
      if (sel && !this.ghost) for (const p of [r.rw.a, r.rw.b]) {
        const [x, y] = this.P(p.x, p.y);
        g.fillStyle = PAL.paveLine; g.strokeStyle = PAL.select; g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill(); g.stroke();
        const d = norm(sub(p, p === r.rw.a ? r.rw.b : r.rw.a));
        g.beginPath(); g.moveTo(x + d.x * 4 - d.y * 3.5, y + d.y * 4 * this.yScale + d.x * 3.5); g.lineTo(x + d.x * 9, y + d.y * 9 * this.yScale); g.lineTo(x + d.x * 4 + d.y * 3.5, y + d.y * 4 * this.yScale - d.x * 3.5);
        g.fillStyle = PAL.select; g.fill();
      }
    }
    // v0.58: with the level-of-service overlay on, taxiways where aircraft stood are tinted, with the minutes lost
    if (this.overlay) {
      const G = sim.ground.size ? sim.ground : sim.groundLast;
      for (const w of d.wayPieces) { if (w.kind !== 'taxi') continue; const q = G.get(w.id); if (!q || (q.min < 1 && !q.so)) continue;
        this.line(w.a, w.b, wayWidth('taxi', w.cls, 0) + 10, q.so || q.min > 10 ? 'rgba(176,71,43,0.6)' : 'rgba(194,133,46,0.5)', 0, 'round', 3); }
      for (const [id, q] of G) { if (id <= 0 || (q.min < 1 && !q.so)) continue; const w = sim.world.ways.find(o => o.id === id); if (!w) continue;
        this.label(`${q.min.toFixed(0)} MIN HELD${q.so ? ` · ${q.so} STAND-OFF${q.so > 1 ? 'S' : ''}` : ''}`, wayMid(w), 0, 10, '#fff', { weight: 700, spacing: 0.3, bg: q.so || q.min > 10 ? LOS.colors[3] : LOS.colors[2] }); }
    }
    // Taxiway letters, like an airport diagram
    if (z > 0.14) for (const l of d.taxiLabels) {
      const n = { x: -Math.sin(l.ang), y: Math.cos(l.ang) };
      this.label(l.text, add(l.p, mul(n, 22 / Math.max(z, 0.3))), 0, clamp(11 * z + 4, 8, 12), PAL.ink, { weight: 800, spacing: 0, bg: 'rgba(230,219,195,0.9)' });
    }
    for (const h of d.hotspots) {
      const [x, y] = this.P(h.x, h.y);
      g.strokeStyle = PAL.bad; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, Math.max(6, 60 * z), 0, Math.PI * 2); g.stroke();
      if (z > 0.25) this.label('HS', { x: h.x + 80, y: h.y - 80 }, 0, 9, PAL.bad, { weight: 800 });
    }
  }

  /**
   * Radiused corners where taxiways meet each other, taxilanes or a runway. Each pair of legs at a
   * junction gets a curve stroked at pavement width, which rounds the inside corner; at higher zoom
   * the painted centreline follows the same curve.
   */
  drawFillets(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom; const air = sim.d.air;
    if (z < 0.08) return;
    const width = (k: string, cls: number) => (k === 'taxi' ? wayWidth('taxi', cls, 0) : k === 'lane' ? 23 : 0);
    const curves: { p1: Pt; c: Pt; p2: Pt; w: number; centre: boolean }[] = [];
    for (let n = 0; n < air.nodes.length; n++) {
      const legs = air.adj[n].map(id => air.edges[id]).filter(e => e.kind !== 'stand');
      if (legs.length < 2) continue;
      const P = air.nodes[n];
      const dirs = legs.map(e => ({ e, d: norm(sub(air.nodes[e.u === n ? e.v : e.u], P)) }));
      for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
        const A = dirs[i], B = dirs[j];
        if (A.e.kind === 'rwy' && B.e.kind === 'rwy') continue;
        const c = A.d.x * B.d.x + A.d.y * B.d.y;
        if (c < -0.985 || c > 0.7) continue;                  // straight through, or a sharp wedge aircraft don't turn
        const wA = width(A.e.kind, A.e.cls), wB = width(B.e.kind, B.e.cls);
        const w = A.e.kind === 'rwy' ? wB : B.e.kind === 'rwy' ? wA : Math.min(wA, wB);
        if (!w) continue;
        const base = w >= 30 ? 70 : 50;
        const R = Math.min(base * (1.15 - 0.5 * c), A.e.len * 0.45, B.e.len * 0.45);
        curves.push({ p1: add(P, mul(A.d, R)), c: P, p2: add(P, mul(B.d, R)), w, centre: A.e.kind !== 'rwy' && B.e.kind !== 'rwy' });
      }
    }
    g.strokeStyle = PAL.pave; g.lineCap = 'round';
    for (const k of curves) {
      g.lineWidth = Math.max(1.2, k.w * z);
      const [x1, y1] = this.P(k.p1.x, k.p1.y), [cx, cy] = this.P(k.c.x, k.c.y), [x2, y2] = this.P(k.p2.x, k.p2.y);
      g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(cx, cy, x2, y2); g.stroke();
    }
    if (z > 0.6) {
      g.strokeStyle = PAL.paveLine; g.lineWidth = Math.max(0.6, 0.4 * z);
      for (const k of curves) if (k.centre) {
        const [x1, y1] = this.P(k.p1.x, k.p1.y), [cx, cy] = this.P(k.c.x, k.c.y), [x2, y2] = this.P(k.p2.x, k.p2.y);
        g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(cx, cy, x2, y2); g.stroke();
      }
    }
  }

  drawLots(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    // the curb on the level you are looking at draws last, over the one on the other deck
    const order = [...sim.d.zones].sort((a, b) => Number(a.level === this.level) - Number(b.level === this.level));
    for (const zn of order) {
      if (zn.type === 'parking') {
        const decks = zn.floors ?? 1;
        if (decks > 1) this.shadow(zn, decks * 3.2);
        this.poly(this.rectPts(zn), decks > 1 ? '#BDB4A0' : PAL.paveLight);
        const used = sim.lotUsed / (sim.lotCapacity() || 1);
        if (z > 0.35) {
          g.strokeStyle = 'rgba(40,36,30,0.16)'; g.lineWidth = 1;
          for (let y = zn.y + 8; y < zn.y + zn.h - 4; y += 14) { this.path([{ x: zn.x + 6, y }, { x: zn.x + zn.w - 6, y }], 0, false); g.stroke(); }
          if (z > 1.1) {   // every car in its bay
            const cols = ['rgba(58,53,45,0.75)', 'rgba(140,133,118,0.8)', 'rgba(233,228,218,0.9)', 'rgba(176,71,43,0.75)', 'rgba(47,78,120,0.75)', 'rgba(94,122,85,0.7)'];
            for (let y = zn.y + 8; y < zn.y + zn.h - 4; y += 14) for (let x = zn.x + 7.35; x < zn.x + zn.w - 6; x += 2.7) for (const [dy, hx, hy] of [[-5, x, y], [1.4, y, x]] as const) {
              const r = hash2(hx, hy); if (r > used) continue;
              this.poly(this.rectPts({ x: x - 0.9, y: y + dy, w: 1.8, h: 4.2 }), cols[Math.floor(r * 977) % cols.length]);
            }
          } else { const rows = Math.floor((zn.h - 12) / 14); for (let i = 0; i < Math.round(rows * used); i++) this.poly(this.rectPts({ x: zn.x + 8, y: zn.y + 8 + i * 14 + 3, w: zn.w - 16, h: 8 }), 'rgba(110,100,84,0.35)'); }
        }
        if (decks > 1) {   // a garage: heavy edge, a ramp helix in the corner, the deck count
          g.strokeStyle = PAL.ink2; g.lineWidth = 2; this.path(this.rectPts(zn)); g.stroke();
          const c = { x: zn.x + 14, y: zn.y + 14 }; const [cx, cy] = this.P(c.x, c.y);
          g.strokeStyle = PAL.ink2; g.lineWidth = 1.2; for (const r of [4, 8, 11]) { g.beginPath(); g.ellipse(cx, cy, r * z, r * z * this.yScale, 0, 0, Math.PI * 1.6); g.stroke(); }
          if (z > 0.3) this.label(`P × ${decks}`, { x: zn.x + zn.w - 24 / z, y: zn.y + 12 / z }, 0, 10, PAL.ink, { weight: 900, spacing: 0.5, bg: 'rgba(240,232,215,0.85)' });
        }
        this.zoneLabel(sim, zn, 0);
      } else if (zn.type === 'rideshare' || zn.type === 'rental' || zn.type === 'bus' || zn.type === 'hotel' || zn.type === 'train') {
        this.facility(sim, zn);
      } else if (zn.type === 'curb') {
        if (zn.level !== this.level && order.some(o => o.type === 'curb' && o.level === this.level && rectsTouch(o, zn))) continue;
        // the curbside cross-section, from the building out: sidewalk, two pull-in lanes, a planted island with
        // crossings, then the through lanes that merge with the road (ACRP Report 40's inner and outer roadways)
        const f = sim.d.frames.get(zn.id)!; const D = f.depth; const upper = zn.level === 1;
        const band = (v0: number, v1: number) => [add(f.a, mul(f.inward, D * v0)), add(f.b, mul(f.inward, D * v0)), add(f.b, mul(f.inward, D * v1)), add(f.a, mul(f.inward, D * v1))];
        const at = (u: number, v: number) => add(add(f.a, mul(f.along, u)), mul(f.inward, D * v));
        this.poly(this.rectPts(zn), upper ? '#ABA598' : '#9C968A');
        this.poly(band(0, 0.26), PAL.walk);
        this.line(at(0, 0.26), at(f.edgeLen, 0.26), 0.3, PAL.walkEdge, 0, 'butt', 0.6);
        // v0.89: over a departures kerb the hall's roof reaches out (v0.78 in the model): its edge drawn dashed, as what
        // is overhead is drawn in a plan, with the paired columns that carry it standing in the island
        const porch = upper && zn.auto?.deck === 'dep' && sim.d.zones.find(q => q.id === zn.auto!.module)?.type === 'checkin' && z > 0.45;
        if (z > 0.5) {
          const L = f.edgeLen;
          g.setLineDash([Math.max(2, 3 * z), Math.max(3, 5 * z)]); this.line(at(4, 0.43), at(L - 4, 0.43), 0.18, PAL.roadLine, 0, 'butt', 0.5); g.setLineDash([]);
          // island: planted, broken by a crossing every ~36 m
          const nX = Math.max(1, Math.round(L / 36)); const gap = 5;
          for (let k = 0; k <= nX; k++) {
            const u0 = k === 0 ? 3 : (L * k) / nX - 0 + gap / 2, u1 = k === nX ? L - 3 : (L * (k + 1)) / nX - gap / 2;
            if (k === nX || u1 - u0 < 3) continue;
            this.poly([at(u0, 0.6), at(u1, 0.6), at(u1, 0.7), at(u0, 0.7)], '#8A8375'); this.poly([at(u0 + 0.3, 0.615), at(u1 - 0.3, 0.615), at(u1 - 0.3, 0.685), at(u0 + 0.3, 0.685)], '#B5BD92');
            if (z > 0.9) { g.fillStyle = 'rgba(96,112,72,0.75)'; g.beginPath(); for (let u = u0 + 4; u < u1 - 2; u += 9) { const [x, y] = this.P(at(u, 0.65).x, at(u, 0.65).y); g.moveTo(x + 1.3 * z, y); g.arc(x, y, 1.3 * z, 0, Math.PI * 2); } g.fill(); }
            if (k > 0 && z > 0.7) for (let s = 0.28; s < 0.98; s += 0.07) { const c = at((L * k) / nX, s); this.line(add(c, mul(f.along, -1.8)), add(c, mul(f.along, 1.8)), 0.55, PAL.roadLine, 0, 'butt', 0.8); }
          }
          if (z > 0.9) for (let u = 6; u < L - 4; u += 9) this.line(at(u, 0.27), at(u, 0.34), 0.15, PAL.roadLine, 0, 'butt', 0.5);   // bay ticks
          if (z > 1.3 && L > 60) {
            const txt = zn.auto?.deck === 'dep' ? 'DEPARTURES' : zn.auto?.deck === 'arr' ? 'ARRIVALS' : 'DROP-OFF · PICK-UP';
            const rot = Math.atan2(f.along.y * this.yScale, f.along.x); const flip = Math.cos(rot) < 0;
            for (const u of L > 200 ? [L * 0.25, L * 0.75] : [L / 2]) this.label(txt, at(u, 0.5), 0, 8, 'rgba(241,235,220,0.9)', { weight: 800, spacing: 2.5, rot: flip ? rot + Math.PI : rot });
          }
        }
        if (porch) { const out = Math.min(D * 0.665, 22) / D;   // (just inside the island's outer edge: the deck's road is painted over what lies beyond)
          const vc = Math.min(out * D - 1.2, D * 0.63) / D, L = f.edgeLen;
          g.setLineDash([Math.max(3, 5 * z), Math.max(2, 3 * z)]); this.line(at(0, out), at(L, out), 0.4, PAL.ink, 0, 'butt', 1.2); this.line(at(0, 0), at(0, out), 0.4, PAL.ink, 0, 'butt', 1.2); this.line(at(L, 0), at(L, out), 0.4, PAL.ink, 0, 'butt', 1.2); g.setLineDash([]);
          if (z > 0.9) for (let u = 9; u < L - 4; u += 18) for (const k of [-0.9, 0.9]) this.disc(at(u + k, vc), 0.5, PAL.ink); }
        if (this.lod !== 'airfield' && (zn.level === this.level || this.cam.zoom < 0.7)) this.zoneLabel(sim, zn, 0);
      }
      if (!ZONES[zn.type].terminal) this.selectOutline(zn, 0);
    }
  }

  drawStands(sim: Sim) {
    if (this.cam.zoom < 0.22) return;
    for (const gt of sim.d.gates) this.line(gt.front, gt.stand, 0.8, PAL.paveLine);
  }

  // ------------------------------------------------------------ buildings
  drawBuildings(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    const zones = sim.d.zones.filter(q => ZONES[q.type].terminal);
    const active = this.lod === 'terminal' ? this.level : 1;
    // fit-out and labels only where you are looking: the open terminal, or every terminal at landside zoom
    const detail = (zn: Zone) => this.lod === 'terminal' ? (this.focus === null || siteOf(sim.world, zn)?.id === this.focus || sim.d.termOf.get(zn.id)?.site?.id === this.focus) : false;
    zones.sort((a, b) => a.level - b.level || (a.y + a.h) - (b.y + b.h));
    const tilted = this.tilt > 0.02;
    const labels: [Zone, number][] = [];
    const shellsDone = new Set<unknown>(); this.shellIds = sim.d.shellOf; this.freeShells = new Set(sim.d.shells.filter(sh => freeShell(sh, sim.d.zones)));
    if (!tilted) for (const zn of zones) if (zn.level <= active) this.shadow(zn, LEVELS[zn.level].z1 * 0.9);
    for (const zn of zones) {
      const L = LEVELS[zn.level];
      if (zn.level > active) continue;
      const isActive = zn.level === active;
      const top = tilted ? L.z1 : 0;
      if (tilted) {
        const y2 = zn.y + zn.h;
        g.fillStyle = PAL.bldgSide;
        this.path([{ x: zn.x, y: y2 }, { x: zn.x + zn.w, y: y2 }], L.z0, false);
        const [x1, y1] = this.P(zn.x + zn.w, y2, top), [x0, y0] = this.P(zn.x, y2, top);
        g.lineTo(x1, y1); g.lineTo(x0, y0); g.closePath(); g.fill();
      }
      // v0.23: a building's concourses are drawn as one shell: one floor, one edge, corners rounded. The pieces it is
      // made of are not drawn on their own (in the tilted view they still are).
      const shell = !tilted ? sim.d.shellOf.get(zn.id) : undefined;
      if (shell) {
        if (!shellsDone.has(shell)) {
          shellsDone.add(shell);
          g.beginPath();
          for (const r of shell.rings) { r.forEach((p, i) => { const [x, y] = this.P(p.x, p.y, top); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
          g.fillStyle = isActive ? PAL.bldgTop : PAL.bldgGhost; g.fill('evenodd');
          if (isActive) { g.strokeStyle = 'rgba(40,36,30,0.5)'; g.lineWidth = 1.2; g.stroke(); }
        }
      } else {
        this.poly(this.rectPts(zn), isActive ? PAL.bldgTop : (tilted ? PAL.bldg : PAL.bldgGhost), top);
        if (isActive || tilted) { g.strokeStyle = 'rgba(40,36,30,0.35)'; g.lineWidth = 1; this.path(this.rectPts(zn), top); g.stroke(); }
      }
      if (isActive && detail(zn)) {
        if (this.overlay) this.heat(sim, zn, top);
        if (this.commerce && zn.type === 'concourse') this.flowBand(sim, zn, top);
        this.fitout(sim, zn, top); this.galleryPlan(sim, zn, top); this.tallMark(zn, top);
        labels.push([zn, top]);
      } else if (isActive && this.lod === 'landside') {
        if (this.overlay) this.heat(sim, zn, top);
        this.roofPlan(zn, top, styleOfZone(sim.world, sim.d, zn), this.touchSides(sim, zn)); this.tallMark(zn, top);
        labels.push([zn, top]);
      } else if (isActive) { this.roofPlan(zn, top, styleOfZone(sim.world, sim.d, zn), this.touchSides(sim, zn)); this.tallMark(zn, top); }
      this.selectOutline(zn, top);
    }
    // v0.25: the spaces a building keeps for itself where its pieces meet: a hall, a food court or a garden, and
    // courtyards open to the sky. Drawn over the floor, under the labels.
    // (v0.32: a cut-out that takes no floor, left where a building was moved away, is drawn dashed so it can be found)
    if (!tilted && this.lod !== 'airfield' && sim.world.cuts?.length) {
      const took = new Set(sim.d.shells.flatMap(sh => sh.cuts ?? []));
      for (const k of sim.world.cuts) if (!took.has(k.id)) { g.setLineDash([6, 4]); g.strokeStyle = 'rgba(176,71,43,0.6)'; g.lineWidth = 1.2; this.path(k.pts, 0); g.stroke(); g.setLineDash([]); }
    }
    if (!tilted && this.lod !== 'airfield') for (const j of sim.d.junctions) {
      if (j.level !== active) continue;
      const court = j.kind === 'court', green = court || j.kind === 'garden'; const zz = this.cam.zoom;
      const jz = j.ids.length ? zones.find(q => q.id === j.ids[0]) : undefined; const open = this.lod === 'terminal' && (!jz || detail(jz));
      g.beginPath();
      for (const r of j.rings) { r.forEach((p, i) => { const [x, y] = this.P(p.x, p.y); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
      g.fillStyle = court ? 'rgba(150,160,112,0.85)' : green ? 'rgba(168,172,128,0.55)' : j.kind === 'food' ? 'rgba(214,196,160,0.6)' : 'rgba(222,210,184,0.6)'; g.fill('evenodd');
      if (court) { g.strokeStyle = 'rgba(40,36,30,0.5)'; g.lineWidth = 1.2; g.stroke(); }
      else if (this.lod === 'terminal') { g.setLineDash([3, 3]); g.strokeStyle = 'rgba(40,36,30,0.28)'; g.lineWidth = 0.8; g.stroke(); g.setLineDash([]); }
      if (zz < 0.5) continue;
      for (const t of j.seeds) {
        const [x, y] = this.P(t.x, t.y);
        if (t.t === 'tree') {
          const r = 2.6 * t.s * zz;
          g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = 'rgba(120,134,86,0.75)'; g.fill(); g.strokeStyle = 'rgba(70,82,52,0.7)'; g.lineWidth = 0.7; g.stroke();
          if (zz > 1.2) { g.beginPath(); g.arc(x, y, 0.35 * zz, 0, Math.PI * 2); g.fillStyle = 'rgba(70,82,52,0.8)'; g.fill(); }
        } else if (open) {
          const r = 0.6 * zz; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = 'rgba(248,240,224,0.95)'; g.fill(); g.strokeStyle = 'rgba(40,36,30,0.5)'; g.lineWidth = 0.6; g.stroke();
          if (zz > 1.6) { g.fillStyle = 'rgba(60,54,46,0.7)'; for (const [dx, dy] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) g.fillRect(x + dx * zz - 0.28 * zz, y + dy * zz - 0.28 * zz, 0.56 * zz, 0.56 * zz); }
        }
      }
      // v0.31: its counters, over the floor just painted (they are lots of the piece they stand in)
      if (open && zz > 0.6) for (const sh of sim.d.shops.get(j.ids[0]) ?? []) if (sh.court && inJunction(polyCentre(sh.pts), j)) this.paintLot(sim, sh, 0, sh.zone.id);
      if (open && zz > 0.9 && j.area > 150) {
        const name = court ? 'COURTYARD' : j.kind === 'garden' ? 'GARDEN' : j.kind === 'food' ? 'FOOD COURT' : 'HALL';
        this.label(name, j.c, 0, 9, 'rgba(40,36,30,0.75)', { weight: 600, spacing: 1.5, align: 'center', bg: 'rgba(240,232,214,0.8)' });
      }
    }
    for (const zn of zones) if (zn.level > active && this.lod === 'terminal') {
      const top = tilted ? LEVELS[zn.level].z1 : 0;
      g.setLineDash([5, 4]); g.strokeStyle = 'rgba(40,36,30,0.45)'; g.lineWidth = 1; this.path(this.rectPts(zn), top); g.stroke(); g.setLineDash([]);
      this.selectOutline(zn, top);
    }
    // Vertical cores (stairs, escalators, lifts); frontage cores sit on the curb edge
    if (this.lod !== 'airfield') for (const c of sim.d.cores) {
      const top = tilted ? LEVELS[active].z1 : 0;
      const bk = bankPlan(c);
      // v1.36: an atrium: on the upper level the opening shows the floor below in shade, railed with glass all round
      // but at the bank's head; on the ground it is the dashed line of the opening overhead
      if (bk && c.void) { const v = c.void;
        if (active === 1) { this.poly(v, '#CFC8B8', top);
          // (the floor below is drawn through the opening: its walk, its carousels, in the shade of the floor above)
          const below = sim.d.zones.find(q => q.level === 0 && ZONES[q.type].terminal && q.type !== 'curb' && inZone({ x: (v[0].x + v[2].x) / 2, y: (v[0].y + v[2].y) / 2 }, q));
          if (below && !tilted) { g.save(); this.path(v, top); g.clip(); this.fitout(sim, below, top); g.restore(); }
          this.poly(v, 'rgba(52,46,38,0.22)', top);
          const sh = (a: Pt, b: Pt, w: number) => { const e = { x: b.x - a.x, y: b.y - a.y }, L = Math.hypot(e.x, e.y) || 1; const n = { x: -e.y / L * w, y: e.x / L * w }; return [a, b, { x: b.x + n.x, y: b.y + n.y }, { x: a.x + n.x, y: a.y + n.y }]; };
          const cx = (v[0].x + v[2].x) / 2, cy = (v[0].y + v[2].y) / 2; for (const i of [3, 0]) { const a = v[i], b = v[(i + 1) % 4]; const q = sh(a, b, 1.6); const inw = (q[2].x - a.x) * (cx - a.x) + (q[2].y - a.y) * (cy - a.y) > 0; this.poly(inw ? q : sh(b, a, 1.6), 'rgba(40,36,30,0.16)', top); } }
        else { g.setLineDash([6, 4]); g.strokeStyle = 'rgba(70,110,130,0.85)'; g.lineWidth = Math.max(0.8, 0.1 * z); this.path(v, top); g.stroke(); g.setLineDash([]); if (z > 2) { const m = { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2 }; const [x, y] = this.P(m.x, m.y, top); g.fillStyle = 'rgba(70,110,130,0.9)'; g.font = `600 ${Math.max(8, 1.1 * z)}px Archivo, "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText('OPEN ABOVE', x, y - 3); g.textBaseline = 'alphabetic'; } } }
      if (bk) { this.drawBank(bk, z, top, active, !!c.void);
        if (c.void && active === 1) { const v = c.void, w = bk.well; g.strokeStyle = 'rgba(70,110,130,0.95)'; g.lineWidth = Math.max(1, 0.16 * z); g.beginPath(); const M = (q: Pt, first = false) => { const [x, y] = this.P(q.x, q.y, top); if (first) g.moveTo(x, y); else g.lineTo(x, y); };
          M(w[1], true); M(v[1]); M(v[0]); M(v[3]); M(v[2]); g.stroke();
          if (z > 5) { const far = (w[0].x - v[0].x) * bk.dir.x + (w[0].y - v[0].y) * bk.dir.y; const m = { x: (v[0].x + v[3].x) / 2 + bk.dir.x * far / 2, y: (v[0].y + v[3].y) / 2 + bk.dir.y * far / 2 }; const [x, y] = this.P(m.x, m.y, top);
            g.fillStyle = 'rgba(40,36,30,0.6)'; g.font = `700 ${Math.min(11, 0.8 * z)}px Archivo, "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ATRIUM', x, y - 0.55 * z); g.font = `500 ${Math.min(9, 0.62 * z)}px Archivo, "Helvetica Neue", Arial, sans-serif`; g.fillText('open to the floor below', x, y + 0.55 * z); g.textBaseline = 'alphabetic'; } }
        continue; }
      const s = c.frontage ? 5 : 7;
      const r = { x: c.x - s, y: c.y - s, w: s * 2, h: s * 2 };
      this.poly(this.rectPts(r), PAL.ink2, top);
      if (z > 0.8) for (let i = 1; i < 5; i++) this.line({ x: r.x + 1, y: r.y + i * (s * 2 / 5) }, { x: r.x + r.w - 1, y: r.y + i * (s * 2 / 5) }, 0.5, PAL.bldgTop, top);
    }
    for (const [zn, top] of labels) this.zoneLabel(sim, zn, top);
    this.drawLosChips();
    this.drawTerminals(sim);
  }

  /** v1.34: an escalator bank in the plan: the well, two escalators with their treads and the way they run, the stair
   *  between them, and the lift. On the upper level the well has a balustrade round all but its head. */
  drawBank(bk: Bank, z: number, top: number, level: Level, open = false) {
    const g = this.ctx; const { dir: e, n } = bk; const at = (p: Pt, u: number, v: number): Pt => ({ x: p.x + e.x * u + n.x * v, y: p.y + e.y * u + n.y * v });
    const strip = (a: Pt, b: Pt, w: number) => [at(a, 0, -w / 2), at(b, 0, -w / 2), at(b, 0, w / 2), at(a, 0, w / 2)];
    if (!(open && level === 1)) this.poly(bk.well, level === 1 ? '#8D8676' : '#B9B09C', top);
    // the stair: treads, and a half landing in the middle
    this.poly(strip(bk.stair.a, bk.stair.b, ESC.stair - 0.2), '#EFE9DC', top);
    if (z > 1.2) { const st = z > 4 ? 0.3 : z > 2.2 ? 0.6 : 1.2; for (let u = st; u < bk.run - 0.1; u += st) { if (Math.abs(u - bk.run / 2) < 0.9) continue; this.line(at(bk.stair.a, u, -ESC.stair / 2 + 0.15), at(bk.stair.a, u, ESC.stair / 2 - 0.15), 0.06, 'rgba(40,36,30,0.5)', top, 'butt', 0.5); } }
    for (const q of bk.esc) {
      const w = ESC.width - 0.25; this.poly(strip(q.a, q.b, w), '#4E565B', top);
      if (z > 1.6) { const st = z > 4 ? 0.4 : 0.8; for (let u = 1.2; u < bk.run - 1.1; u += st) this.line(at(q.a, u, -w / 2 + 0.22), at(q.a, u, w / 2 - 0.22), 0.05, 'rgba(240,236,226,0.55)', top, 'butt', 0.4); }
      // (comb plates at each end, the handrails, and an arrow the way it runs)
      this.poly([at(q.a, 0, -w / 2), at(q.a, 1.1, -w / 2), at(q.a, 1.1, w / 2), at(q.a, 0, w / 2)], '#C3C8CA', top); this.poly([at(q.b, -1.1, -w / 2), at(q.b, 0, -w / 2), at(q.b, 0, w / 2), at(q.b, -1.1, w / 2)], '#C3C8CA', top);
      for (const sd of [-1, 1]) this.line(at(q.a, -0.4, sd * w / 2), at(q.b, 0.4, sd * w / 2), 0.14, '#23262A', top, 'round', 0.7);
      const sg = q.up ? 1 : -1; const m = at(q.a, bk.run / 2, 0); const tip = at(m, sg * 1.6, 0);
      if (z > 0.9) { this.line(at(m, -sg * 1.6, 0), tip, 0.14, '#F0ECE2', top, 'round', 0.8); this.line(tip, at(tip, -sg * 0.7, 0.45), 0.14, '#F0ECE2', top, 'round', 0.8); this.line(tip, at(tip, -sg * 0.7, -0.45), 0.14, '#F0ECE2', top, 'round', 0.8); }
    }
    // the lift: its shaft, the car's diagonals, and its doors towards the bank
    this.poly(bk.lift, '#DCE6EA', top); g.strokeStyle = PAL.ink2; g.lineWidth = Math.max(0.8, 0.16 * z); this.path(bk.lift, top); g.stroke();
    if (z > 1.2) { this.line(bk.lift[0], bk.lift[2], 0.05, 'rgba(40,36,30,0.5)', top, 'butt', 0.5); this.line(bk.lift[1], bk.lift[3], 0.05, 'rgba(40,36,30,0.5)', top, 'butt', 0.5); }
    g.strokeStyle = level === 1 ? 'rgba(70,110,130,0.95)' : PAL.ink2; g.lineWidth = Math.max(0.8, 0.12 * z);
    if (level === 1 && open) { /* (v1.36: in an atrium the opening's own balustrade stands further out) */ }
    else if (level === 1) { const w = bk.well; g.beginPath(); const [x0, y0] = this.P(w[1].x, w[1].y, top); g.moveTo(x0, y0); for (const q of [w[0], w[3], w[2]]) { const [x, y] = this.P(q.x, q.y, top); g.lineTo(x, y); } g.stroke(); }
    else { this.path(bk.well, top); g.stroke(); }
  }

  /** Terminal names in the print's heavy type; closed terminals get a dashed rust outline and a reason. */
  drawTerminals(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    if (z < 0.12) return;
    const top = this.tilt > 0.02 ? LEVELS[1].z1 : 0;
    for (const T of sim.d.terminals) {
      const b = T.bbox; const pad = T.site ? 0 : 18;
      const r = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
      if (this.lod === 'terminal' && this.focus !== null && T.site?.id !== this.focus) continue;
      if (!T.active) { g.setLineDash([7, 5]); g.strokeStyle = PAL.bad; g.lineWidth = 1.5; this.path(this.rectPts(r), top); g.stroke(); g.setLineDash([]); }
      const px = clamp(16 * z + 6, 10, 18);
      const at = { x: r.x - 10 / z, y: r.y + 4 / z };
      this.label(`T${T.id}`, at, top, px * 1.6, T.active ? PAL.ink : PAL.bad, { weight: 900, spacing: 0, align: 'right' });
      const sub = T.active ? `TERMINAL ${T.id} · OPEN · ${T.gates} GATES` : `TERMINAL ${T.id} · CLOSED`;
      this.label(sub, { x: at.x, y: at.y + (px * 1.25) / (z * this.yScale) }, top, 9, T.active ? PAL.ink2 : PAL.bad, { weight: 700, spacing: 1.5, align: 'right' });
      if (!T.active && z > 0.25) this.label(T.problems[0].split(':')[0], { x: at.x, y: at.y + (px * 1.25 + 13) / (z * this.yScale) }, top, 9, PAL.bad, { weight: 500, spacing: 0.3, align: 'right' });
    }
  }

  /** v0.57: the level-of-service overlay. A module is tinted by how it stands this minute and carries a chip with
   *  the day's band and the figure that set it; curbs keep the old queue tint. */
  heat(sim: Sim, zn: Zone, top: number) {
    if (losKind(zn)) {
      const now = losNow(sim, zn), day = losDay(sim, zn);
      if (now && (now.band >= 2 || now.peakQ > 0)) this.poly(this.rectPts(zn), LOS.colors[now.band] + (now.band >= 2 ? '8C' : '47'), top);
      if (day) this.losChips.push({ zn, top, day });
      return;
    }
    const p = sim.procs.get(zn.id); if (!p || p.type !== 'curb') return;
    const q = p.cars?.filter(c => c.stage === 'queue').length ?? 0; const v = clamp(q / Math.max(1, p.maxServers), 0, 2);
    if (v < 0.05) return;
    this.poly(this.rectPts(zn), v < 1 ? `rgba(194,133,46,${0.12 + 0.3 * v})` : `rgba(176,71,43,${0.35 + 0.25 * (v - 1)})`, top);
  }
  losChips: { zn: Zone; top: number; day: Los }[] = [];
  /** The chips, drawn after everything else on the floor so nothing covers them. */
  drawLosChips() {
    const g = this.ctx;
    for (const { zn, top, day } of this.losChips) {
      const c = heart(zn); const [x, y] = this.P(c.x, c.y, top); if (!isFinite(x)) continue;
      const fig = day.wBand !== undefined && day.wBand >= day.sBand ? `${Math.round(day.wait ?? 0)} min` : isFinite(day.space) ? `${day.space.toFixed(1)} m²` : '';
      const txt = `${LOS.names[day.band].toUpperCase()}${fig ? ' · ' + fig : ''}`;
      g.save(); g.font = '700 10px ui-sans-serif, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const w = g.measureText(txt).width + 14, h = 17, yy = y - 17;
      g.fillStyle = LOS.colors[day.band]; g.beginPath(); (g as CanvasRenderingContext2D & { roundRect: (x: number, y: number, w: number, h: number, r: number) => void }).roundRect(x - w / 2, yy - h / 2, w, h, 8); g.fill();
      g.fillStyle = '#fff'; g.fillText(txt, x, yy + 0.5); g.restore();
    }
    this.losChips.length = 0;
  }

  fitout(sim: Sim, zn: Zone, top: number) {
    const z = this.cam.zoom; const f = sim.d.frames.get(zn.id) as Frame; if (!f) return;
    const ink = 'rgba(40,36,30,0.55)', soft = 'rgba(40,36,30,0.22)';
    const at = (s: number, d: number) => add(add(f.a, mul(f.along, s)), mul(f.inward, d));
    const rect = (c: Pt, w: number, h: number) => {
      const a = mul(f.along, w / 2), b = mul(f.inward, h / 2);
      return [sub(sub(c, a), b), add(sub(c, b), a), add(add(c, a), b), add(sub(c, a), b)];
    };
    void at; void rect;
    this.walkFloor(sim, zn, top);
    this.structure(sim, zn, top, 0);
    this.drawItems(sim, zn, f, top);
    if (zn.type === 'claim' && z > 1) {
      const p = sim.procs.get(zn.id);
      f.slots.forEach((c, i) => { const fl = p?.carousels?.[i]; if (fl) this.label(fl.code, c, top, 8, PAL.ink, { weight: 700, spacing: 0.5, bg: 'rgba(240,232,215,0.85)' }); });
    } else if (zn.type === 'concourse') {
      if (z > 1.1) for (const gt of sim.d.gates) if (gt.zone.id === zn.id) { this.label(gt.num, add(gt.door, mul(gt.outward, -3)), top, 9, PAL.ink, { weight: 700, spacing: 1, bg: 'rgba(240,232,215,0.85)' }); }
      // commercial lots: leased ones filled by type, vacant ones dashed ("for lease"). The commercial heatmap
      // fills every lot by footfall instead and labels it with its revenue.
      const list = sim.d.shops.get(zn.id) ?? [];
      const fill: Record<string, string> = { shop: 'rgba(70,62,50,0.42)', food: 'rgba(168,112,48,0.5)', lounge: 'rgba(47,93,124,0.45)' };
      const g = this.ctx;
      for (const sh of list) if (!sh.court) this.paintLot(sim, sh, top, zn.id);   // (v0.31: counters are painted with their space)
      if (z > FIT_ZOOM) for (const gt of sim.d.gates) if (gt.zone.id === zn.id) {
        // (v1.13: up close, the gate's sign: its flight and what it is doing)
        const sg = z > FIT_ZOOM ? gateSign(sim, gt) : null; if (sg) this.label(gt.num + '  ' + sg.code + '  ' + sg.text, add(gt.door, mul(gt.outward, 4)), top, 6.5, sg.state === 'boarding' ? '#F6D36B' : '#F4EDDF', { weight: 800, spacing: 0.5, bg: sg.state === 'next' ? 'rgba(48,43,36,0.55)' : 'rgba(28,36,48,0.9)' }); }
    }
    this.structure(sim, zn, top, 1);
  }

  /** One commercial lot: let ones filled by type, vacant ones dashed ("for lease"); the commercial heat map fills every lot by footfall and labels it with its revenue. */
  paintLot(sim: Sim, sh: Shop, top: number, zoneId: number) {
      const z = this.cam.zoom; const g = this.ctx; const soft = 'rgba(40,36,30,0.22)';
      const fill: Record<string, string> = { shop: 'rgba(70,62,50,0.42)', food: sh.court ? 'rgba(168,112,48,0.85)' : 'rgba(168,112,48,0.5)', lounge: 'rgba(47,93,124,0.45)' };
        const on = sim.leased(sh); const df = sh.tenant === 'dutyfree'; const shut = on && !this.commerce && !shopOpen(sim, sh);
        const c = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 };
        if (this.commerce) {
          this.poly(sh.pts, heatRamp(sh.footScore, on ? 1 : 0.45), top);
          if (!on) { g.setLineDash([3, 3]); g.strokeStyle = soft; g.lineWidth = 1; this.path(sh.pts, top); g.stroke(); g.setLineDash([]); }
        } else if (df) this.poly(sh.pts, 'rgba(94,122,85,0.5)', top);
        else if (on && z > FIT_ZOOM) { this.poly(sh.pts, sh.use === 'garden' ? '#CFD8B8' : sh.use === 'seating' ? '#DCD6C8' : sh.use === 'square' ? '#E6E0D2' : FLOOR[sh.type] ?? FLOOR.shop, top); this.furniture(lotPlan(sh.id, sh.kind, sh.pts, sh.door), top);   // (v1.02: up close, the tenant's own room)
          if (shut) { this.poly(sh.pts, 'rgba(46,42,36,0.46)', top);   // (v1.13: closed: the room in the dark behind a shutter across its front)
            let k = 0, bd = 1e9; for (let i = 0; i < sh.pts.length; i++) { const a = sh.pts[i], b = sh.pts[(i + 1) % sh.pts.length]; const dd = Math.hypot((a.x + b.x) / 2 - sh.door.x, (a.y + b.y) / 2 - sh.door.y); if (dd < bd) { bd = dd; k = i; } }
            const a = sh.pts[k], b = sh.pts[(k + 1) % sh.pts.length]; const [ax, ay] = this.P(a.x, a.y, top), [bx, by] = this.P(b.x, b.y, top);
            g.strokeStyle = 'rgba(40,36,30,0.9)'; g.lineWidth = Math.max(2, 0.45 * z); g.setLineDash([Math.max(2, 0.5 * z), Math.max(1, 0.18 * z)]); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]); } }
        else if (on) this.poly(sh.pts, sh.use === 'garden' ? 'rgba(110,140,90,0.55)' : sh.use === 'seating' ? 'rgba(120,112,98,0.3)' : sh.use === 'square' ? 'rgba(236,228,206,0.75)' : shut ? 'rgba(70,62,50,0.2)' : fill[sh.type], top);
        else { g.setLineDash([3, 3]); g.strokeStyle = soft; g.lineWidth = 1; this.path(sh.pts, top); g.stroke(); g.setLineDash([]); }
        if (sh.use === 'square' && on && z > 0.8) {   // (v1.19: the lantern over it, as a roof light is drawn: a dashed outline with its diagonals)
          const c0 = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 }; const q = sh.pts.map(p => ({ x: c0.x + (p.x - c0.x) * 0.86, y: c0.y + (p.y - c0.y) * 0.86 }));
          g.setLineDash([6, 4]); g.strokeStyle = 'rgba(60,90,120,0.6)'; g.lineWidth = 1.1; this.path(q, top); g.stroke();
          g.beginPath(); for (const [a, b] of [[q[0], q[2]], [q[1], q[3]]]) { const [ax, ay] = this.P(a.x, a.y, top), [bx, by] = this.P(b.x, b.y, top); g.moveTo(ax, ay); g.lineTo(bx, by); } g.lineWidth = 0.7; g.stroke(); g.setLineDash([]); }
        if (sh.use === 'tower' && sh.floors && on && z > 0.8) {   // (v1.22: a lounge tower: its floor plates one over the other, each stepped in and turned, and the deck)
          const c0 = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 };
          for (let k = 0; k < sh.floors; k++) { const q = towerPlate(sh.pts, k, TOWER.turn, TOWER.step, 0.04);
            g.strokeStyle = `rgba(47,93,124,${0.35 + 0.12 * k})`; g.lineWidth = k === sh.floors - 1 ? 1.6 : 0.9; this.path(q, top); g.stroke(); if (k === sh.floors - 1) { g.fillStyle = 'rgba(200,222,232,0.35)'; g.fill(); } }
          if (z > 1.4) this.label(`TOWER · ${sh.floors} FLOORS · DECK`, c0, top, 6.5, '#F4EDDF', { weight: 800, spacing: 0.6, bg: 'rgba(28,36,48,0.85)' }); }
        if (df && z > 0.6) this.serpentine(sh.pts, top);
        const sel = this.selected?.kind === 'zone' && this.selected.id === zoneId && this.selected.key === sh.key;
        if (sel) { g.strokeStyle = PAL.select; g.lineWidth = 2.5; this.path(sh.pts, top); g.stroke(); }
        const wpx = Math.hypot(sh.pts[1].x - sh.pts[0].x, sh.pts[1].y - sh.pts[0].y) * z;
        if (this.commerce && z > 1.1 && on) {
          const L = sim.lotPrev.get(sh.id) ?? sim.lotDay.get(sh.id);
          const num = L && L.rev >= 1 ? (L.rev >= 1000 ? (L.rev / 1000).toFixed(1) + 'k' : String(Math.round(L.rev))) : '—';
          const txt = [`$${num}`, num].find(t => wpx > t.length * 4.8 + 2);
          if (txt) this.label(txt, c, top, 7.5, sh.footScore > 0.55 ? '#F4EDDF' : PAL.ink, { weight: 800, spacing: 0 });
        } else if (!this.commerce && z > FIT_ZOOM && on) {
          // (its name on a sign band over the shopfront)
          const fr = { x: sh.door.x + (c.x - sh.door.x) * 0.02, y: sh.door.y + (c.y - sh.door.y) * 0.02 };
          if (wpx > sh.kind.length * 4.6 + 8) this.label(sh.kind.toUpperCase(), fr, top, 6.5, shut ? 'rgba(244,237,223,0.55)' : '#F4EDDF', { weight: 800, spacing: 0.6, bg: shut ? 'rgba(48,43,36,0.6)' : 'rgba(48,43,36,0.82)' });
        } else if (!this.commerce && z > 1.6 && on) {
          const big = wpx > sh.kind.length * 5.6 + 10;
          this.label(big ? sh.kind.toUpperCase() : df ? 'DF' : sh.type === 'shop' ? 'S' : sh.type === 'food' ? 'F' : 'L', c, top, big ? 7 : 8, '#F4EDDF', { weight: 800, spacing: big ? 0.6 : 0 });
        }
  }

  /** v1.02: a room's furniture (fitout.ts), in the plan. v1.03: drawn as a drawing: walls in solid poche, glazing as
   *  a fine blue line, furniture pale with a pen line round it, counters darker, sanitary fittings white, and a seat
   *  block seat by seat with its backs. */
  furniture(fs: Furn[], top: number) {
    const g = this.ctx; const z = this.cam.zoom; const pen = z > 3.2; const PEN = 'rgba(40,36,30,0.72)';
    const TONE = ['#2F2A24', pen ? '#EAE3D4' : '#93897A', pen ? '#9A8F7E' : '#5F574B', '#869F72', pen ? '#DDE4E7' : '#74828E', '#6B6357', '#4F86A3', 'rgba(40,36,30,0.10)', '#FBF8F1'];
    const mix = (p: Pt, q: Pt, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    for (const f of fs) if (f.c === 7) this.poly(f.pts, TONE[7], top);
    for (const f of fs) {
      if (f.c === 7) continue;
      if (f.t === 'box') { this.poly(f.pts, TONE[f.c], top);
        if (pen && f.c !== 0) { g.strokeStyle = PEN; g.lineWidth = 0.7; this.path(f.pts, top); g.stroke(); }
        if (f.c === 4 && f.n && pen) { const [p0, p1, p2, p3] = f.pts;
          // (the backs: a strip along one long edge; then a line between seats)
          this.poly(f.b ? [p0, p1, mix(p1, p2, 0.24), mix(p0, p3, 0.24)] : [mix(p0, p3, 0.76), mix(p1, p2, 0.76), p2, p3], '#6F7F8A', top);
          g.strokeStyle = PEN; g.lineWidth = 0.5; for (let i = 1; i < f.n; i++) { this.path([mix(p0, p1, i / f.n), mix(p3, p2, i / f.n)], top, false); g.stroke(); } } }
      else if (f.t === 'disc') { const r = f.r ?? 0.3; if (r * z > 0.7) { this.disc(f.pts[0], r, TONE[f.c]); if (pen && r * z > 1.6) this.ring(f.pts[0], r, 0, PEN); } }
      else if (f.c === 5) { g.setLineDash([2, 2]); this.line(f.pts[0], f.pts[1], f.w ?? 0.1, TONE[5], top, 'butt', 0.6); g.setLineDash([]); }
      else if (f.c === 6) { this.line(f.pts[0], f.pts[1], (f.w ?? 0.12) * 2.4, '#F4F8FA', top, 'butt', 2.2); this.line(f.pts[0], f.pts[1], 0.05, TONE[6], top, 'butt', 0.9); }
      else this.line(f.pts[0], f.pts[1], f.w ?? 0.2, TONE[f.c], top, 'butt', 0.8);
    }
  }

  /** v1.03: the structure a plan is drawn on. Pass 0 (under the fit-out): the floor's joints on the bay lines. Pass 1
   *  (over it): a column at every crossing of the grid, and round a concourse the glazed wall with its mullions.
   *  The grid is the building's own frame, so it bends and tapers with it: bays of about 9 m along a concourse (a
   *  common terminal bay, 30 ft), with a row of columns at each wall and each side of the walk; halls span further. */
  /** v1.33: the walk, as a floor of its own: a light stone laid wherever there is no room, edged with a darker inlay
   *  that follows the shopfronts, the lounges and a hall's equipment, so circulation reads apart from what is programmed. */
  walkFloor(sim: Sim, zn: Zone, top: number) {
    const z = this.cam.zoom; if (z < 1.1 || this.commerce) return; const g = this.ctx;
    for (const F of sim.d.circ.floors()) { if (F.id !== zn.id || F.level !== zn.level) continue;
      g.beginPath();
      for (const e of F.polys) for (const ring of [e.outer, ...e.holes]) { ring.forEach((p, i) => { const [x, y] = this.P(p.x, p.y, top); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
      g.fillStyle = zn.type === 'concourse' ? 'rgba(247,242,230,0.92)' : 'rgba(247,242,230,0.6)'; g.fill('evenodd');
      if (z > 1.6) { g.strokeStyle = 'rgba(126,100,62,0.5)'; g.lineWidth = Math.max(0.8, 0.22 * z); g.lineJoin = 'round'; g.stroke(); }
    }
    // (a hall's equipment stands on a darker mat: the processing floor, apart from the walk)
    if (zn.type !== 'concourse' && z > 1.6) for (const r of sim.d.circ.rooms()) if (r.hall && r.level === zn.level && inZone(r.pts[0], zn)) this.poly(r.pts, 'rgba(70,60,44,0.13)', top);
  }
  structure(sim: Sim, zn: Zone, top: number, pass: 0 | 1) {
    const z = this.cam.zoom; if (z < 1.5 || this.commerce) return;
    const G = gridOf(zn, sim.d.budgets.get(zn.id)?.spineW || 9); if (!G) return; const g = this.ctx; const { us, vs, S, conc, pt } = G;
    if (pass === 0) {    // (v1.05: a hall's floor reads light up close, as a plan's public floor does)
      if (z > FIT_ZOOM) for (const u of us) this.line(pt(u, 0.6), pt(u, S - 0.6), 0.05, 'rgba(40,36,30,0.09)', top, 'butt', 0.6); return; }
    if (conc && z > FIT_ZOOM && (sim.d.shellOf.get(zn.id)?.ids.length ?? 1) < 2) {
      // the glazed wall: a fine line inside the outline, a mullion every 1.5 m
      const o = this.rectPts(zn); let ar = 0; o.forEach((q, i) => { const r = o[(i + 1) % o.length]; ar += q.x * r.y - r.x * q.y; }); const sg = ar > 0 ? 1 : -1;
      let run = 0;
      o.forEach((q, i) => { const r = o[(i + 1) % o.length]; const len = Math.hypot(r.x - q.x, r.y - q.y); if (len < 0.01) return; const ux = (r.x - q.x) / len, uy = (r.y - q.y) / len; const nx = -uy * sg * 0.4, ny = ux * sg * 0.4;
        this.line({ x: q.x + nx, y: q.y + ny }, { x: r.x + nx, y: r.y + ny }, 0.05, '#4F86A3', top, 'butt', 0.8);
        if (z > 3.2) { g.strokeStyle = 'rgba(40,36,30,0.6)'; g.lineWidth = 0.7; for (let t = (1.5 - (run % 1.5)) % 1.5; t < len; t += 1.5) { this.path([{ x: q.x + ux * t, y: q.y + uy * t }, { x: q.x + ux * t + nx, y: q.y + uy * t + ny }], top, false); g.stroke(); } }
        run += len; });
    }
    const h = Math.max(0.3, 0.9 / z);   // (never under a pixel or so across)
    // (v1.31: under a high roof the inner rows are tree columns: the trunk, and its boughs overhead drawn dashed)
    const T = treesOf(zn, sim.d.budgets.get(zn.id)?.spineW || 9);
    for (const u of us) for (const v of vs) { if (T?.rows.includes(v)) continue; this.poly([pt(u - h, v - h), pt(u + h, v - h), pt(u + h, v + h), pt(u - h, v + h)], '#26221D', top); }
    if (T) for (const t of T.trees) {
      if (z > FIT_ZOOM) { g.save(); g.setLineDash([3, 2.5]); g.strokeStyle = 'rgba(38,34,29,0.55)'; g.lineWidth = Math.max(0.7, 0.12 * z);
        for (const a of t.arms) { this.path([t.base, a], top, false); g.stroke(); } this.path(t.arms, top, true); g.lineWidth = 0.6; g.stroke(); g.restore(); }
      const r = Math.max(0.45, 1.2 / z); const o: Pt[] = []; for (let k = 0; k < 10; k++) o.push({ x: t.base.x + Math.cos(k * Math.PI / 5) * r, y: t.base.y + Math.sin(k * Math.PI / 5) * r }); this.poly(o, '#26221D', top); }
  }

  /** Walk-through duty free: the winding path everyone follows between the displays. */
  serpentine(pts: Pt[], top: number) {
    const [a, b, , d] = pts;
    const along = sub(b, a), across = sub(d, a);
    const long = Math.hypot(along.x, along.y) >= Math.hypot(across.x, across.y);
    const U = long ? along : across, V = long ? across : along;
    const line: Pt[] = [];
    for (let i = 0; i <= 8; i++) { const t = (i + 0.5) / 9; line.push(add(add(a, mul(V, i % 2 ? 0.75 : 0.25)), mul(U, t))); }
    const g = this.ctx; g.setLineDash([3, 3]); g.strokeStyle = 'rgba(40,36,30,0.5)'; g.lineWidth = 1;
    this.path(line, top, false); g.stroke(); g.setLineDash([]);
  }

  /** Commercial heatmap: today's footfall along the spine, bin by bin, as a band on the concourse centreline. */
  flowBand(sim: Sim, zn: Zone, top: number) {
    if (zn.poly) return;   // (a free area has no spine to count along)
    const B = sim.d.budgets.get(zn.id); const f = sim.flowDay.get(zn.id) ?? zn.flow; if (!B || !f) return;
    const max = Math.max(1, ...f.w);
    const bin = COMMERCE.binM;
    const F = frameOf(zn);   // the bins lie along the building's own length, round its bend if it has one
    const vMid = B.horiz ? F.h / 2 : F.w / 2;
    for (let i = 0; i < f.w.length; i++) {
      const v = f.w[i] / max; if (v < 0.03) continue;
      const u0 = i * bin, u1 = Math.min(B.long, u0 + bin); const h = 2 + 4 * v;
      const r = B.horiz ? { x: F.x + u0, y: F.y + vMid - h / 2, w: u1 - u0, h } : { x: F.x + vMid - h / 2, y: F.y + u0, w: h, h: u1 - u0 };
      this.poly(this.part(zn, r), heatRamp(v, 0.9), top);
    }
  }

  /** Draw a module's procedural plan. Open desks, lanes and built carousels read darker than idle ones. */
  drawItems(sim: Sim, zn: Zone, f: Frame, top: number) {
    const g = this.ctx; const z = this.cam.zoom;
    if (z < 0.3) return;
    const p = sim.procs.get(zn.id);
    const open = (it: LItem) => it.slot === undefined || !p || it.slot < p.servers;
    const ink = 'rgba(40,36,30,0.62)', mid = 'rgba(40,36,30,0.34)', soft = 'rgba(40,36,30,0.16)';
    // v1.05: up close a hall's equipment is drawn as equipment (desks with their screens, conveyors with rollers,
    // an x-ray with its tunnel, a body scanner's portal, kiosks, posts and tapes, a carousel's slats)
    const fine = z > FIT_ZOOM && zn.type !== 'concourse'; const PEN = 'rgba(40,36,30,0.72)';
    const mx = (q: Pt, r: Pt, t: number) => ({ x: q.x + (r.x - q.x) * t, y: q.y + (r.y - q.y) * t });
    /** Part of a quad: a0..a1 along its first edge, b0..b1 across. */
    const sub4 = (q: Pt[], a0: number, b0: number, a1: number, b1: number) => { const at = (a: number, b: number) => mx(mx(q[0], q[1], a), mx(q[3], q[2], a), b); return [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)]; };
    const pen = (q: Pt[], w = 0.7) => { g.strokeStyle = PEN; g.lineWidth = w; this.path(q, top); g.stroke(); };
    /** A conveyor: its bed, and a roller line across it every 0.8 m. */
    const rollers = (q: Pt[], bed: string) => { this.poly(q, bed, top); pen(q); const la = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), lb = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y); const long = la >= lb; const n = Math.min(400, Math.floor((long ? la : lb) / 0.8));
      g.strokeStyle = 'rgba(40,36,30,0.3)'; g.lineWidth = 0.5; for (let i = 1; i < n; i++) { const t = i / n; this.path(long ? [mx(q[0], q[1], t), mx(q[3], q[2], t)] : [mx(q[0], q[3], t), mx(q[1], q[2], t)], top, false); g.stroke(); } };
    for (const it of f.items) {
      if (fine && it.pts.length === 4 && it.closed) {
        const q = it.pts; let done = true;
        switch (it.k) {
          case 'counter': if (open(it)) { this.poly(q, '#9A8F7E', top); pen(q); this.poly(sub4(q, 0.18, 0.2, 0.82, 0.48), '#EAE3D4', top); pen(sub4(q, 0.18, 0.2, 0.82, 0.48), 0.5); } else { this.poly(q, 'rgba(40,36,30,0.14)', top); pen(q, 0.4); } break;
          case 'belt': case 'divest': case 'recompose': rollers(q, it.k === 'belt' ? '#CFC9BB' : '#DDD7CA'); break;
          case 'xray': if (open(it)) { this.poly(q, '#7A7163', top); pen(q); this.poly(sub4(q, 0.2, 0.12, 0.8, 0.88), '#2F2A24', top); } else { this.poly(q, 'rgba(40,36,30,0.14)', top); pen(q, 0.4); } break;
          case 'body': { const c = mx(q[0], q[2], 0.5); const r = Math.min(Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y)) / 2; this.disc(c, r, open(it) ? '#E6ECEE' : 'rgba(40,36,30,0.1)'); this.ring(c, r, 0.12, PEN); break; }
          case 'kiosk': this.poly(q, '#EAE3D4', top); pen(q); this.poly(sub4(q, 0.2, 0.15, 0.8, 0.4), '#3A352E', top); break;
          default: done = false;
        }
        if (done) continue;
      }
      if (fine && it.k === 'stanchion' && it.pts.length === 2) {   // (posts every 2 m and the tape between)
        const [a, b] = it.pts; const len = Math.hypot(b.x - a.x, b.y - a.y); this.line(a, b, 0.05, 'rgba(40,36,30,0.45)', top, 'butt', 0.6); const n = Math.max(1, Math.round(len / 2)); if (n < 200) for (let i = 0; i <= n; i++) this.disc(mx(a, b, i / n), 0.14, '#3A352E'); continue; }
      if (fine && it.k === 'carousel' && it.pts.length > 6) {   // (the belt's slats, and its inner edge)
        const busy = p?.carousels?.[it.slot ?? -1]; const o = it.pts; let ar = 0; o.forEach((q, i) => { const r = o[(i + 1) % o.length]; ar += q.x * r.y - r.x * q.y; }); const sg = ar > 0 ? 1 : -1; const BW = 1.3;
        this.poly(o, busy ? '#B9B2A4' : '#D2CCBF', top);
        const inner = o.map((q, i) => { const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length]; const tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty) || 1; return { x: q.x - (ty / l) * sg * BW, y: q.y + (tx / l) * sg * BW }; });
        this.poly(inner, '#EDE7D9', top); pen(o, 1); pen(inner, 0.7);
        g.strokeStyle = 'rgba(40,36,30,0.4)'; g.lineWidth = 0.5;
        o.forEach((q, i) => { const r = o[(i + 1) % o.length], qi = inner[i], ri = inner[(i + 1) % o.length]; const len = Math.hypot(r.x - q.x, r.y - q.y); const n = Math.max(1, Math.round(len / 0.6)); for (let k = 0; k < n; k++) { this.path([mx(q, r, k / n), mx(qi, ri, k / n)], top, false); g.stroke(); } });
        continue; }
      switch (it.k) {
        case 'door': this.poly(it.pts, 'rgba(240,232,215,0.9)', top); break;
        case 'counter': case 'xray': this.poly(it.pts, open(it) ? ink : soft, top); break;
        case 'body': this.poly(it.pts, open(it) ? mid : soft, top); break;
        case 'belt':
          if (zn.type === 'concourse' && z > FIT_ZOOM && it.pts.length === 4) {   // (v1.03: a moving walkway: pallets between balustrades, a comb plate at each end, arrows)
            const [p0, p1, p2, p3] = it.pts; const len = Math.hypot(p1.x - p0.x, p1.y - p0.y); const mx = (q: Pt, r: Pt, t: number) => ({ x: q.x + (r.x - q.x) * t, y: q.y + (r.y - q.y) * t });
            this.poly(it.pts, '#D9D4C8', top); g.strokeStyle = 'rgba(40,36,30,0.75)'; g.lineWidth = 1; this.path(it.pts, top); g.stroke();
            const e = 1.6 / len; this.poly([p0, mx(p0, p1, e), mx(p3, p2, e), p3], '#8E8676', top); this.poly([mx(p0, p1, 1 - e), p1, p2, mx(p3, p2, 1 - e)], '#8E8676', top);
            g.lineWidth = 0.6; g.strokeStyle = 'rgba(40,36,30,0.4)'; this.path([mx(p0, p3, 0.18), mx(p1, p2, 0.18)], top, false); g.stroke(); this.path([mx(p0, p3, 0.82), mx(p1, p2, 0.82)], top, false); g.stroke();
            const rev = segDist(heart(zn), p0, p1) < segDist(heart(zn), p3, p2);   // (the two run opposite ways)
            for (let d = 5; d < len - 4; d += 7) { const t = d / len, t2 = (d + (rev ? -0.9 : 0.9)) / len; this.path([mx(p0, p3, 0.3), mx(p0, p3, 0.5), mx(p0, p3, 0.7)].map((q, i) => { const r = [mx(p1, p2, 0.3), mx(p1, p2, 0.5), mx(p1, p2, 0.7)][i]; return mx(q, r, i === 1 ? t2 : t); }), top, false); g.stroke(); }
            break; }
          this.poly(it.pts, mid, top); break;
        case 'divest': case 'recompose': this.poly(it.pts, mid, top); break;
        case 'kiosk': if (z > 0.6) this.poly(it.pts, ink, top); break;
        case 'stanchion': if (z > 0.7) { g.setLineDash([2, 2]); this.line(it.pts[0], it.pts[1], 0.15, mid, top, 'butt', 0.6); g.setLineDash([]); } break;
        case 'lane': if (z > 0.6) for (let i = 1; i < it.pts.length; i++) this.line(it.pts[i - 1], it.pts[i], 0.15, soft, top, 'butt', 0.5); break;   // (a polyline round a bent pier)
        case 'carousel': {
          const busy = p?.carousels?.[it.slot ?? -1];
          g.strokeStyle = busy ? 'rgba(40,36,30,0.85)' : mid; g.lineWidth = Math.max(1.2, 1.6 * z);
          this.path(it.pts, top); g.stroke();
          this.poly(it.pts, busy ? 'rgba(40,36,30,0.18)' : 'rgba(40,36,30,0.06)', top);
          break;
        }
        case 'carousel-off': if (z > 0.5) { g.setLineDash([3, 4]); g.strokeStyle = soft; g.lineWidth = 1; this.path(it.pts, top); g.stroke(); g.setLineDash([]); } break;
        case 'feed': if (z > 0.6) this.line(it.pts[0], it.pts[1], 0.9, mid, top); break;
        case 'seat': if (z > 0.55 && !(z > FIT_ZOOM && zn.type === 'concourse')) this.line(it.pts[0], it.pts[1], 0.6, mid, top, 'butt', 0.6); break;   // (v1.02: up close a concourse's seats are its lounges' own)
        case 'spine': if (z > FIT_ZOOM && zn.type === 'concourse' && it.pts.length === 2) {   // (v1.03: what stands in the middle of the walk)
            const [a, b] = it.pts; const L = Math.hypot(b.x - a.x, b.y - a.y) || 1; const sOf = (q: Pt) => ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / L;
            const skip = f.items.filter(q => q.k === 'belt' && q.pts.length === 4).map(q => { const ss = q.pts.map(sOf); return [Math.min(...ss), Math.max(...ss)] as [number, number]; });
            this.furniture(spinePlan(String(zn.id), a, b, skip), top); }
          if (z > 0.5) { g.setLineDash([6, 4]); for (let i = 1; i < it.pts.length; i++) this.line(it.pts[i - 1], it.pts[i], 0.3, soft, top, 'butt', 0.6); g.setLineDash([]); } break;
        case 'wc': case 'office':
          if (it.k === 'wc' && z > FIT_ZOOM && it.pts.length === 4) {   // (v1.03: a restroom core drawn as its rooms)
            const cp = corePlan(zn.id + 'wc' + Math.round(it.pts[0].x) + ',' + Math.round(it.pts[0].y), it.pts, heart(zn));
            if (cp.length) { this.poly(it.pts, '#E4E7E4', top); this.furniture(cp, top); break; } }
          this.poly(it.pts, 'rgba(40,36,30,0.12)', top);
          g.strokeStyle = mid; g.lineWidth = 1; this.path(it.pts, top); g.stroke();
          if (z > 1.3 && it.label) { const c = { x: it.pts.reduce((s2, q) => s2 + q.x, 0) / it.pts.length, y: it.pts.reduce((s2, q) => s2 + q.y, 0) / it.pts.length }; this.label(it.label, c, top, 7.5, PAL.ink2, { weight: 700, spacing: 0.6 }); }
          break;
        case 'table': if (z > 0.7) this.poly(it.pts, mid, top); break;
        case 'plant': if (z > 0.5) this.poly(it.pts, 'rgba(94,122,85,0.5)', top); break;
        case 'hold': this.poly(it.pts, z > FIT_ZOOM ? 'rgba(47,93,124,0.2)' : 'rgba(47,93,124,0.14)', top);
          if (z > FIT_ZOOM && it.pts.length === 4) {   // (v1.02: a gate lounge: its seat blocks, podium and boarding lane)
            const doors = sim.d.gates.filter(q => q.zone.id === zn.id && inPoly4(q.door, it.pts, 3)).map(q => q.door);
            const ar = quadArea(it.pts); this.furniture(loungePlan(zn.id + ':' + Math.round(it.pts[0].x) + ',' + Math.round(it.pts[0].y), it.pts, heart(zn), doors, Math.round(ar / 1.7)), top); }
          break;
      }
    }
  }

  /** A soft cast shadow to the south-east, as long as the thing is tall: what makes a plan read as buildings. */
  shadow(r: Rect, h: number) {
    const k = h * 0.55; const g = this.ctx;
    g.fillStyle = 'rgba(40,36,30,0.13)';
    if (shaped(r)) { this.path(this.rectPts(r).map(p => ({ x: p.x + k, y: p.y + k }))); g.fill(); return; }
    this.path([{ x: r.x + r.w, y: r.y }, { x: r.x + r.w + k, y: r.y + k }, { x: r.x + r.w + k, y: r.y + r.h + k }, { x: r.x + k, y: r.y + r.h + k }, { x: r.x, y: r.y + r.h }, { x: r.x + r.w, y: r.y + r.h }]); g.fill();
  }

  /** Landside facilities (v0.10), each drawn so it reads at a glance on the plan. */
  facility(sim: Sim, zn: Zone) {
    const g = this.ctx; const z = this.cam.zoom; const horiz = zn.w >= zn.h;
    const ok = sim.d.served.has(zn.id);
    const R = (x: number, y: number, w: number, h: number) => this.rectPts({ x: zn.x + x, y: zn.y + y, w, h });
    if (zn.type === 'hotel') {
      this.shadow(zn, GROWTH.hotelFloors * 3.6);
      this.poly(this.rectPts(zn), '#C9BFAC'); g.strokeStyle = PAL.ink2; g.lineWidth = 1.5; this.path(this.rectPts(zn)); g.stroke();
      // a double-loaded corridor with rooms either side
      const c = horiz ? R(3, zn.h / 2 - 1.2, zn.w - 6, 2.4) : R(zn.w / 2 - 1.2, 3, 2.4, zn.h - 6);
      this.poly(c, 'rgba(244,237,223,0.7)');
      if (z > 0.7) { g.strokeStyle = 'rgba(40,36,30,0.3)'; g.lineWidth = 0.8; g.beginPath(); const L = horiz ? zn.w : zn.h; for (let u = 4; u < L - 2; u += 4) { const a = horiz ? { x: zn.x + u, y: zn.y + 1 } : { x: zn.x + 1, y: zn.y + u }, b = horiz ? { x: zn.x + u, y: zn.y + zn.h - 1 } : { x: zn.x + zn.w - 1, y: zn.y + u }; const [x0, y0] = this.P(a.x, a.y), [x1, y1] = this.P(b.x, b.y); g.moveTo(x0, y0); g.lineTo(x1, y1); } g.stroke(); }
    } else if (zn.type === 'rental') {
      this.poly(this.rectPts(zn), PAL.paveLight);
      const bw = Math.min(zn.w, zn.h) * 0.3; const b = horiz ? { x: zn.x, y: zn.y, w: zn.w, h: bw } : { x: zn.x, y: zn.y, w: bw, h: zn.h };
      this.shadow(b, 6); this.poly(this.rectPts(b), PAL.bldgTop); g.strokeStyle = PAL.ink2; g.lineWidth = 1; this.path(this.rectPts(b)); g.stroke();
      if (z > 0.6) { const cols = ['rgba(58,53,45,0.7)', 'rgba(233,228,218,0.9)', 'rgba(140,133,118,0.8)']; for (let y = zn.y + (horiz ? bw + 5 : 5); y < zn.y + zn.h - 5; y += 7) for (let x = zn.x + (horiz ? 4 : bw + 4); x < zn.x + zn.w - 3; x += 2.9) this.poly(this.rectPts({ x, y, w: 1.9, h: 4.4 }), cols[Math.floor(hash2(x, y) * 3)]); }
    } else if (zn.type === 'rideshare') {
      this.poly(this.rectPts(zn), PAL.road);
      if (z > 0.5) { const L = horiz ? zn.w : zn.h; for (let u = 6; u < L - 4; u += 7) { const a = horiz ? { x: zn.x + u, y: zn.y + 3 } : { x: zn.x + 3, y: zn.y + u }, b = horiz ? { x: zn.x + u + 3, y: zn.y + zn.h * 0.45 } : { x: zn.x + zn.w * 0.45, y: zn.y + u + 3 }; this.line(a, b, 0.3, PAL.roadLine, 0, 'butt', 0.6); } }
      this.poly(horiz ? R(0, zn.h - 5, zn.w, 5) : R(zn.w - 5, 0, 5, zn.h), PAL.walk);
    } else if (zn.type === 'bus') {
      this.poly(this.rectPts(zn), PAL.road);
      const L = horiz ? zn.w : zn.h; const S = horiz ? zn.h : zn.w;
      this.poly(horiz ? R(0, 0, zn.w, S * 0.38) : R(0, 0, S * 0.38, zn.h), PAL.walk);
      for (let u = 4; u + 12 < L; u += 14) {   // sawtooth bays, a bus in every other one
        const bay = horiz ? { x: zn.x + u, y: zn.y + S * 0.45, w: 12, h: 3 } : { x: zn.x + S * 0.45, y: zn.y + u, w: 3, h: 12 };
        g.setLineDash([3, 3]); g.strokeStyle = PAL.roadLine; g.lineWidth = 1; this.path(this.rectPts(bay)); g.stroke(); g.setLineDash([]);
        if (ok && hash2(u, zn.id + Math.floor(sim.t / 20)) > 0.45) this.poly(this.rectPts(bay), '#5E7A55');
        const sh = horiz ? { x: zn.x + u + 2, y: zn.y + 2, w: 8, h: 2.4 } : { x: zn.x + 2, y: zn.y + u + 2, w: 2.4, h: 8 };
        this.poly(this.rectPts(sh), 'rgba(176,192,196,0.8)');
      }
    } else {   // AirTrain station: platform either side of the track
      this.shadow(zn, 9);
      this.poly(this.rectPts(zn), '#D6CEBE'); g.strokeStyle = PAL.ink2; g.lineWidth = 1.5; this.path(this.rectPts(zn)); g.stroke();
      this.poly(horiz ? R(2, zn.h / 2 - 2, zn.w - 4, 4) : R(zn.w / 2 - 2, 2, 4, zn.h - 4), 'rgba(47,93,124,0.35)');
    }
    if (!ok) { g.setLineDash([5, 4]); g.strokeStyle = PAL.bad; g.lineWidth = 1.5; this.path(this.rectPts(zn)); g.stroke(); g.setLineDash([]); }
    if (this.lod !== 'airfield') this.zoneLabel(sim, zn, 0);
  }

  /** The AirTrain: a twin-beam guideway between stations, with trains shuttling along it. */
  drawTrain(sim: Sim) {
    const z = this.cam.zoom;
    // (v0.45: a line of several stations is named once, on its longest run)
    const longest = new Map<number, number>();
    sim.d.trainLinks.forEach((l, i) => { if (l.apm && l.line !== undefined) { const j = longest.get(l.line); if (j === undefined || dist(l.a, l.b) > dist(sim.d.trainLinks[j].a, sim.d.trainLinks[j].b)) longest.set(l.line, i); } });
    for (const [i, l] of sim.d.trainLinks.entries()) {
      const n = norm({ x: -(l.b.y - l.a.y), y: l.b.x - l.a.x });
      if (l.apm) {
        // v0.16: an airside people mover runs in a tunnel under the apron: a dashed twin line, a station at each end
        const g = this.ctx; const L = dist(l.a, l.b); const dv = norm(sub(l.b, l.a));
        g.setLineDash([Math.max(3, 7 * z), Math.max(2, 4 * z)]);
        for (const s of [-1.6, 1.6]) this.line(add(l.a, mul(n, s)), add(l.b, mul(n, s)), 0.6, PAL.select, 0, 'butt', 1.1);
        g.setLineDash([]);
        const T = Math.max(1, L / (TUNE.walkSpeed * MOVER.speed)) + 0.8; const ph = ((sim.t + i * 1.3) % (2 * T)) / T; const k = ph < 1 ? ph : 2 - ph;
        const e = clamp((k * T - 0.4) / (T - 0.8), 0, 1); const c = lerp2(l.a, l.b, e);
        if (z > 0.2) { this.line(add(c, mul(dv, -11)), add(c, mul(dv, 11)), 3.4, '#F4EDDF', 0, 'round', 3); this.line(add(c, mul(dv, -11)), add(c, mul(dv, 11)), 1.4, PAL.select, 0, 'butt', 1.2); }
        for (const p of [l.a, l.b]) { const [x, y] = this.P(p.x, p.y); const r = clamp(7 * z, 3.5, 9); g.fillStyle = '#F4EDDF'; g.strokeStyle = PAL.select; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = PAL.select; g.beginPath(); g.arc(x, y, r * 0.38, 0, Math.PI * 2); g.fill(); }
        const many = (l.stations ?? 2) > 2; const name = l.loop ? `PEOPLE MOVER LOOP · ${l.stations} STATIONS` : many ? `${l.land ? 'LANDSIDE ' : ''}PEOPLE MOVER · ${l.stations} STATIONS` : `${l.land ? 'LANDSIDE ' : ''}PEOPLE MOVER · ${Math.round(L)} m`;
        if (z > 0.35 && L * z > 150 && (!many || longest.get(l.line!) === i)) { const rot = Math.atan2((l.b.y - l.a.y) * this.yScale, l.b.x - l.a.x); this.label(name, add(lerp2(l.a, l.b, 0.5), mul(n, 9)), 0, 8, PAL.select, { weight: 800, spacing: 1.2, rot: Math.cos(rot) < 0 ? rot + Math.PI : rot }); }
        continue;
      }
      this.line(l.a, l.b, 5, 'rgba(40,36,30,0.10)', 0, 'butt', 2);
      for (const s of [-1.4, 1.4]) this.line(add(l.a, mul(n, s)), add(l.b, mul(n, s)), 0.5, PAL.select, 0, 'butt', 1);
      const L = dist(l.a, l.b); if (z > 0.5) for (let u = 20; u < L; u += 30) { const p = lerp2(l.a, l.b, u / L); this.line(add(p, mul(n, -2.2)), add(p, mul(n, 2.2)), 0.8, 'rgba(47,93,124,0.5)', 0, 'butt', 0.8); }
      // a train out and back, about every four minutes
      const T = Math.max(1.5, L / (TUNE.walkSpeed * GROWTH.trainSpeed)) + 1; const ph = ((sim.t + i * 1.7) % (2 * T)) / T; const k = ph < 1 ? ph : 2 - ph;
      const e = clamp((k * T - 0.5) / (T - 1), 0, 1); const c = lerp2(l.a, l.b, e); const d = norm(sub(l.b, l.a));
      this.line(add(c, mul(d, -9)), add(c, mul(d, 9)), 3.2, '#F4EDDF', 0, 'round', 3); this.line(add(c, mul(d, -9)), add(c, mul(d, 9)), 1.2, PAL.select, 0, 'butt', 1);
    }
  }

  /** Under everything: farmland parcels in the countryside and depth rings in the lake, like a survey sheet. */
  drawGround(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom; void sim;
    const b = SITE.buildable;
    for (let x = 0; x < SITE.cityX - 200; x += 420) for (let y = 0; y < SITE.height; y += 360) {
      const inside = x + 420 > b.x && x < b.x + b.w && y + 360 > b.y && y < b.y + b.h; if (inside) continue;
      const h = hash2(x, y); if (h < 0.35) continue;
      const r = { x: x + 20 + h * 60, y: y + 20, w: 240 + h * 120, h: 200 + hash2(y, x) * 110 };
      if (pointInLake(r.x, r.y) || pointInLake(r.x + r.w, r.y + r.h) || hwyDist({ x: r.x + r.w / 2, y: r.y + r.h / 2 }) < 260) continue;
      this.poly(this.rectPts(r), h > 0.7 ? 'rgba(170,160,110,0.16)' : 'rgba(150,160,120,0.14)');
      if (z > 0.18) { g.save(); this.path(this.rectPts(r)); g.clip(); g.strokeStyle = 'rgba(120,112,84,0.16)'; g.lineWidth = 1; g.beginPath(); const step = 16; const diag = h > 0.6; for (let k = -r.h; k < r.w + r.h; k += step) { const [x0, y0] = this.P(r.x + k, r.y + (diag ? r.h : 0)), [x1, y1] = this.P(r.x + k + (diag ? r.h : 0), r.y + (diag ? 0 : r.h)); g.moveTo(x0, y0); g.lineTo(x1, y1); } g.stroke(); g.restore(); }
    }
    const cx = SITE.lake.reduce((n, p) => n + p.x, 0) / SITE.lake.length, cy = SITE.lake.reduce((n, p) => n + p.y, 0) / SITE.lake.length;
    g.strokeStyle = 'rgba(120,128,128,0.35)'; g.lineWidth = 0.8;
    for (const k of [0.88, 0.74, 0.58]) { this.path(SITE.lake.map(p => ({ x: 0 + (p.x - 0) * k + (cx * 0.12) * (1 - k), y: 0 + (p.y - 0) * k + (cy * 0.12) * (1 - k) }))); g.stroke(); }
  }

  /** Concrete slab joints on the aprons, close in. */
  drawApronJoints(sim: Sim) {
    const z = this.cam.zoom; if (z < 0.9) return;
    const g = this.ctx; g.strokeStyle = 'rgba(40,36,30,0.07)'; g.lineWidth = 1; g.beginPath();
    for (const ap of sim.d.aprons) { if (shaped(ap.zone)) continue; const r = ap.rect;
      for (let x = r.x + 7.5; x < r.x + r.w; x += 7.5) { const [x0, y0] = this.P(x, r.y), [x1, y1] = this.P(x, r.y + r.h); g.moveTo(x0, y0); g.lineTo(x1, y1); }
      for (let y = r.y + 7.5; y < r.y + r.h; y += 7.5) { const [x0, y0] = this.P(r.x, y), [x1, y1] = this.P(r.x + r.w, y); g.moveTo(x0, y0); g.lineTo(x1, y1); } }
    g.stroke();
  }

  /** Weather over the plan: rain streaks blown with the wind, a fog veil, or snow on the ground and in the air. */
  drawWeather(sim: Sim) {
    const w = this.weather; if (w === 'clear') return;
    const g = this.ctx; const t = performance.now() / 1000;
    g.save();
    if (w === 'fog') { const gr = g.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.15, this.W / 2, this.H / 2, this.H * 0.85); gr.addColorStop(0, 'rgba(236,232,224,0.25)'); gr.addColorStop(1, 'rgba(236,232,224,0.8)'); g.fillStyle = gr; g.fillRect(0, 0, this.W, this.H); }
    else {
      g.fillStyle = w === 'rain' ? 'rgba(70,84,104,0.16)' : 'rgba(250,250,252,0.3)'; g.fillRect(0, 0, this.W, this.H);
      const a = ((sim.wind.from + 180) * Math.PI) / 180; const dx = Math.sin(a), dy = -Math.cos(a);
      g.strokeStyle = w === 'rain' ? 'rgba(60,76,100,0.35)' : 'rgba(255,255,255,0.9)'; g.fillStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1; g.beginPath();
      const n = w === 'rain' ? 260 : 200; const sp = w === 'rain' ? 520 : 60;
      for (let i = 0; i < n; i++) {
        const hx = Math.sin(i * 127.1) * 43758.5453, hy = Math.sin(i * 311.7) * 43758.5453;
        const x = (((hx - Math.floor(hx)) * this.W + dx * t * sp + (w === 'snow' ? Math.sin(t + i) * 12 : 0)) % this.W + this.W) % this.W;
        const y = (((hy - Math.floor(hy)) * this.H + (dy * 0.4 + 1) * t * sp) % this.H + this.H) % this.H;
        if (w === 'rain') { g.moveTo(x, y); g.lineTo(x + dx * 5 + 1, y + 9); } else { g.moveTo(x + 1.6, y); g.arc(x, y, 1.6, 0, Math.PI * 2); }
      }
      if (w === 'rain') g.stroke(); else g.fill();
    }
    g.restore();
  }

  /** North arrow and scale bar, bottom left, like any drawing. */
  drawSheet() {
    const g = this.ctx; const z = this.cam.zoom;
    const nice = [10, 20, 50, 100, 200, 500, 1000, 2000]; const m = nice.find(v => v * z >= 70) ?? 2000; const px = m * z;
    const x = this.W > 820 ? 400 : 16, y = this.H - 26;
    g.save(); g.fillStyle = PAL.ink2; g.strokeStyle = PAL.ink2; g.lineWidth = 1.2;
    g.fillRect(x, y, px / 2, 4); g.strokeRect(x, y, px, 4);
    g.font = '600 10px "Spline Sans Mono", ui-monospace, monospace'; g.textBaseline = 'bottom'; g.textAlign = 'left'; g.fillText('0', x - 2, y - 3); g.textAlign = 'right'; g.fillText(`${m >= 1000 ? m / 1000 + ' km' : m + ' m'}`, x + px + 2, y - 3);
    const nx = x + px + 34, ny = y - 4;
    g.beginPath(); g.moveTo(nx, ny - 20); g.lineTo(nx + 6, ny + 2); g.lineTo(nx, ny - 3); g.lineTo(nx - 6, ny + 2); g.closePath(); g.fill();
    g.textAlign = 'center'; g.font = '800 10px Archivo, Arial, sans-serif'; g.fillText('N', nx, ny - 21);
    g.restore();
  }

  /** A roof plan for a module seen as massing: parapet line, a clerestory down a concourse, plant enclosures. */
  /** v0.64: which long walls of a module another terminal module on its level stands against (no eave or fins there):
   *  [the wall at the frame's low side, the one at its high side]. */
  touchSides(sim: Sim, zn: Zone): [boolean, boolean] {
    const F = frameOf(zn); const horiz = F.w >= F.h; const out: [boolean, boolean] = [false, false];
    if (shaped(zn) || zn.bend) return out;
    for (const o of sim.d.zones) { if (o === zn || o.level !== zn.level || !(ZONES[o.type].terminal || o.type === 'curb') || shaped(o)) continue;
      const lap = horiz ? Math.min(o.x + o.w, zn.x + zn.w) - Math.max(o.x, zn.x) : Math.min(o.y + o.h, zn.y + zn.h) - Math.max(o.y, zn.y); if (lap < 4) continue;
      const lo = horiz ? Math.abs(o.y + o.h - zn.y) : Math.abs(o.x + o.w - zn.x), hi = horiz ? Math.abs(o.y - (zn.y + zn.h)) : Math.abs(o.x - (zn.x + zn.w));
      if (lo < 1.5) out[0] = true; if (hi < 1.5) out[1] = true; }
    return out;
  }
  /** v0.64: a terminal's architecture in the roof plan: the roof's colour, a vault's ridge and courses or the roof
   *  lights across it, the eave line where the roof oversails, fins as ticks along the long walls. */
  styledRoof(zn: Zone, top: number, S: Style, touch: [boolean, boolean]): boolean {
    if (S === STYLES[0] || zn.sides || zn.poly || (zn.type !== 'concourse' && zn.type !== 'checkin')) return false;
    const F = frameOf(zn); const horiz = F.w >= F.h; const L = horiz ? F.w : F.h, A = horiz ? F.h : F.w; if (A < 18 || L < 30) return false;
    const g = this.ctx; const z = this.cam.zoom;
    const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
    // a rectangle given along (u0..u1 from the frame's start) and across (v0..v1 from its low wall), as the zone's shape
    const R = (u0: number, u1: number, v0: number, v1: number) => this.part(zn, horiz ? { x: F.x + u0, y: F.y + v0, w: u1 - u0, h: v1 - v0 } : { x: F.x + v0, y: F.y + u0, w: v1 - v0, h: u1 - u0 });
    const ln = (u0: number, v0: number, u1: number, v1: number) => { const q = R(u0, u1, v0, v1); return [q[0], q[2]] as [Pt, Pt]; };
    const stroke = (pts: Pt[], c: string, w = 1) => { g.strokeStyle = c; g.lineWidth = w; this.path(pts, top, false); g.stroke(); };
    const inShell = this.shellIds.has(zn.id) && this.tilt <= 0.02;
    this.poly(R(0.6, L - 0.6, 0.6, A - 0.6), rgba(S.roofC, 0.62), top);
    // the eave: the roof's edge out past the wall, on the long walls nothing stands against
    if (S.eave > 1 && !inShell && z > 0.3) for (const [k, v] of [[0, -S.eave], [1, A + S.eave]] as [number, number][]) if (!touch[k]) {
      this.poly(R(0, L, Math.min(v, k ? A : 0), Math.max(v, k ? A : 0)), rgba(S.roofC, 0.5), top); stroke(R(0, L, v, v).slice(0, 2), rgba(S.edgeC, 0.95), 1.4); }
    const vault = S.roof === 'vault' && !zn.mezz;
    if (vault) {
      // courses falling away from the ridge, closer together towards the eaves as a curve seen from above is
      for (const side of [-1, 1]) for (let i = 1; i <= 4; i++) { const v = A / 2 + side * (A / 2) * Math.sin((i / 5) * Math.PI / 2);
        if (z > 0.3) stroke(R(2, L - 2, v, v).slice(0, 2), 'rgba(40,36,30,0.13)', 0.8);
        if (i >= 3) this.poly(R(1, L - 1, side > 0 ? v : 1, side > 0 ? A - 1 : v), 'rgba(40,36,30,0.045)', top); }
      const rw = Math.min(3.2, A * 0.1); const ridge = R(4, L - 4, A / 2 - rw / 2, A / 2 + rw / 2);
      this.poly(ridge, rgba(S.glass ?? '#B0C0C4', 0.85), top); stroke([...ridge, ridge[0]], 'rgba(40,36,30,0.3)', 0.8);
    } else if (S.roof === 'wave' || S.roof === 'folded') {
      // v1.25: a roof that moves, as a roof plan shows one: a line across the building at every ridge (heavier) and every
      // valley, and the slopes that fall away from the light a tone darker
      const P0 = S.roof === 'wave' ? ROOFS.waveLen : ROOFS.foldLen;
      for (let u = 0; u < L; u += P0) { const m = Math.min(L, u + P0 / 2), e = Math.min(L, u + P0);
        if (e > m) this.poly(R(m, e, 0.6, A - 0.6), 'rgba(40,36,30,0.07)', top);
        if (z > 0.3) { if (u > 0) stroke(R(u, u, 0, A).slice(0, 2), 'rgba(40,36,30,0.16)', 0.7); if (m < L) stroke(R(m, m, -S.eave * 0.5, A + S.eave * 0.5).slice(0, 2), 'rgba(40,36,30,0.42)', S.roof === 'folded' ? 1.1 : 0.9); } }
    } else if (S.roof === 'monitors' && !zn.mezz) {
      // roof lights across the building every 15 m, as in the model
      const n = Math.max(1, Math.round(L / 15)); const step = L / n; const in0 = Math.min(4, A * 0.12);
      if (z > 0.25) for (let i = 0; i < n; i++) { const u = (i + 0.5) * step; const q = R(u - 1.6, u + 1.6, in0, A - in0);
        this.poly(q, rgba(S.glass ?? '#B0C0C4', 0.8), top); stroke([...q, q[0]], 'rgba(40,36,30,0.28)', 0.8); }
    } else {
      const wC = Math.min(12, A * 0.28); const q = R(8, L - 8, A / 2 - wC / 2 - (zn.mezz ? 5 : 0), A / 2 + wC / 2 + (zn.mezz ? 5 : 0));
      this.poly(q, zn.mezz ? rgba(S.roofC, 0.9) : rgba(S.glass ?? '#B0C0C4', 0.6), top); stroke([...q, q[0]], 'rgba(40,36,30,0.28)', 0.8);
    }
    // a concrete band reads as a heavy double edge
    if (S.band > 0 && z > 0.4 && !inShell) stroke([...R(2.2, L - 2.2, 2.2, A - 2.2), R(2.2, L - 2.2, 2.2, A - 2.2)[0]], rgba(S.edgeC, 0.9), 1.6);
    // fins: ticks square to the long walls at half bays
    if (S.fins && z > 0.5 && !inShell) { g.strokeStyle = rgba(S.finC, 0.95); g.lineWidth = Math.max(1, 0.5 * z); g.beginPath();
      const n = Math.max(1, Math.round(L / 3.75)); for (let k = 0; k < 2; k++) if (!touch[k]) for (let i = 0; i <= n; i++) { const u = (i / n) * L; const [a, b] = ln(u, k ? A : -S.eave + 0.4, u, k ? A + S.eave - 0.4 : 0);
        const [x0, y0] = this.P(a.x, a.y, top), [x1, y1] = this.P(b.x, b.y, top); g.moveTo(x0, y0); g.lineTo(x1, y1); }
      g.stroke(); }
    // the parapet line
    if (!inShell) stroke([...R(0, L, 0, A), R(0, L, 0, A)[0]], 'rgba(40,36,30,0.4)', 1);
    return true;
  }
  /** v1.28: a great hall's gallery in the plan of the hall: the floor above as a pale sheet the desks show through, its
   *  edge over the hall dashed (it is above the cut), its tables and counter, and the stair up to it. */
  galleryPlan(sim: Sim, zn: Zone, top: number) {
    const G = zn.type === 'checkin' && zn.gallery ? galleries(sim.d).get(zn.id) : undefined; if (!G) return;
    const g = this.ctx; const z = this.cam.zoom;
    for (const b of G.g.bays) this.poly(b, 'rgba(240,233,218,0.8)', top);
    this.poly(G.g.land, 'rgba(240,233,218,0.8)', top);
    if (z > FIT_ZOOM) this.furniture(G.g.furn, top);
    g.save(); g.setLineDash([6, 4]); g.strokeStyle = 'rgba(40,36,30,0.6)'; g.lineWidth = 1.1; this.path([G.g.bays[0][3], G.g.bays[0][0], ...G.g.bays.map(b => b[1]), G.g.bays[G.g.bays.length - 1][2]], top, false); g.stroke(); g.restore();
    // (named at its end bay, clear of the hall's own labels in the middle)
    if (z > 0.8) { const m = G.g.bays[G.g.bays.length - 1]; this.label(`GALLERY ABOVE · ${G.seats.length} SEATS`, { x: (m[0].x + m[2].x) / 2, y: (m[0].y + m[2].y) / 2 }, top, 6.5, '#F4EDDF', { weight: 800, spacing: 0.6, bg: 'rgba(28,36,48,0.8)' }); }
  }
  /** v1.25: a great hall on the plan: the line of the higher roof inside the wall, double, and its height. */
  tallMark(zn: Zone, top: number) {
    if (!zn.tall || (zn.type !== 'checkin' && zn.type !== 'concourse') || zn.sides || zn.poly || this.cam.zoom < 0.25) return;
    const g = this.ctx; const F = frameOf(zn); const R = (i: number) => this.part(zn, { x: F.x + i, y: F.y + i, w: F.w - 2 * i, h: F.h - 2 * i });
    g.strokeStyle = 'rgba(40,36,30,0.55)'; g.lineWidth = 1.2; for (const i of [2.2, 3.4]) { const q = R(i); this.path([...q, q[0]], top, false); g.stroke(); g.lineWidth = 0.7; }
    if (this.cam.zoom > 0.55) { const c = shapeToWorld(zn, { x: F.x + F.w / 2, y: F.y + Math.min(F.h, F.w) * 0.2 + (F.h > F.w ? F.h * 0.3 : 0) });
      this.label(`${zn.type === 'checkin' ? 'GREAT HALL' : 'HIGH ROOF'} · ${Math.round(LEVELS[zn.level].z1 - LEVELS[zn.level].z0 + GREAT.rise)} m HIGH`, c, top, 7, '#F4EDDF', { weight: 800, spacing: 0.6, bg: 'rgba(28,36,48,0.8)' }); }
  }
  /** v1.27: a free-drawn or cut building's wave or fold in the roof plan: over its whole outline, a line at every ridge
   *  (heavier) and valley across its long axis, the slopes that fall away from the light a tone darker. */
  shellRoofPlan(sh: Shell, top: number, S: Style): boolean {
    const R = shellRoof(sh.outer, S); if (!R) return false;
    const g = this.ctx; const z = this.cam.zoom; const v = { x: -R.u.y, y: R.u.x };
    const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
    const ring = () => { g.beginPath(); for (const r of sh.rings) { r.forEach((p, i) => { const [x, y] = this.P(p.x, p.y, top); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); } };
    g.save(); ring(); g.clip('evenodd'); ring(); g.fillStyle = rgba(S.roofC, 0.62); g.fill('evenodd');
    const at = (q: number, t: number) => ({ x: R.o.x + R.u.x * (R.q0 + q) + v.x * t, y: R.o.y + R.u.y * (R.q0 + q) + v.y * t }); const far = R.across + 400;
    const P0 = S.roof === 'wave' ? ROOFS.waveLen : ROOFS.foldLen, L = R.q1 - R.q0;
    const line = (q: number, c: string, w: number) => { g.strokeStyle = c; g.lineWidth = w; this.path([at(q, -far), at(q, far)], top, false); g.stroke(); };
    for (let u = 0; u < L; u += P0) { const m = Math.min(L, u + P0 / 2), e = Math.min(L, u + P0);
      if (e > m) this.poly([at(m, -far), at(e, -far), at(e, far), at(m, far)], 'rgba(40,36,30,0.07)', top);
      if (z > 0.3) { if (u > 0) line(u, 'rgba(40,36,30,0.16)', 0.7); if (m < L) line(m, 'rgba(40,36,30,0.42)', S.roof === 'folded' ? 1.1 : 0.9); } }
    g.restore(); ring(); g.strokeStyle = 'rgba(40,36,30,0.4)'; g.lineWidth = 1; g.stroke();
    return true;
  }
  /** v1.27: a hub's roof in its terminal's architecture, in the roof plan: the rings of a wave or a dome, the ridges and
   *  valleys of a pleated crown, round the lantern. */
  hubRoofPlan(zn: Zone, top: number, S: Style): boolean {
    const H = hubRoof(zn, S, Math.max(0.8, S.eave)); if (!H) return false;
    const g = this.ctx; const z = this.cam.zoom; const n = H.rays.length;
    const rgba = (hex: string, a: number) => { const k = parseInt(hex.slice(1), 16); return `rgba(${k >> 16},${(k >> 8) & 255},${k & 255},${a})`; };
    const on = (j: number, f: number) => { const r = H.rays[((j % n) + n) % n]; return { x: H.c.x + (r.p.x - H.c.x) * f, y: H.c.y + (r.p.y - H.c.y) * f }; };
    const loop = (f: number) => H.rays.map((_, j) => on(j, f));
    this.poly(loop(1), rgba(S.roofC, 0.66), top);
    const stroke = (pts: Pt[], c: string, w: number, close = false) => { g.strokeStyle = c; g.lineWidth = w; this.path(pts, top, close); g.stroke(); };
    if (H.kind === 'folded') {
      // each pleat: the face that falls away from the light a tone darker; ridges heavier than valleys
      for (let j = 0; j < n; j++) if (H.rays[j].tri < H.rays[(j + 1) % n].tri === (j % 4 < 2)) this.poly([on(j, H.fl), on(j, 1), on(j + 1, 1), on(j + 1, H.fl)], 'rgba(40,36,30,0.07)', top);
      if (z > 0.3) for (let j = 0; j < n; j++) stroke([on(j, H.fl), on(j, 1)], H.rays[j].tri ? 'rgba(40,36,30,0.42)' : 'rgba(40,36,30,0.16)', H.rays[j].tri ? 1.1 : 0.7);
    } else if (z > 0.3) {
      // rings: at a wave's crests (heavier) and hollows; a dome's closer together towards the eave, as a curve seen from above is
      if (H.kind === 'wave') { const N = 24; let last = H.h(H.fl, 0), rising = 0; for (let i = 1; i <= N; i++) { const f = H.fl + ((1 - H.fl) * i) / N, hh = H.h(f, 0); const d = Math.sign(hh - last);
          if (i > 1 && d && rising && d !== rising) stroke(loop(f - (1 - H.fl) / N), rising > 0 ? 'rgba(40,36,30,0.42)' : 'rgba(40,36,30,0.16)', rising > 0 ? 0.9 : 0.7, true); if (d) rising = d; last = hh; }
        stroke(loop(H.fl + (1 - H.fl) * 0.5), 'rgba(40,36,30,0.12)', 0.7, true); }
      else for (let i = 1; i <= 4; i++) stroke(loop(H.fl + (1 - H.fl) * Math.sin((i / 5) * Math.PI / 2)), 'rgba(40,36,30,0.14)', 0.8, true);
    }
    stroke(loop(1), rgba(S.edgeC, 0.95), 1.4, true);
    // the lantern
    const lan = hallPts({ ...zn, x: H.c.x - H.R * LANTERN, y: H.c.y - H.R * LANTERN, w: 2 * H.R * LANTERN, h: 2 * H.R * LANTERN });
    this.poly(lan, rgba(S.glass ?? '#B0C0C4', 0.85), top); stroke(lan, 'rgba(40,36,30,0.3)', 0.8, true);
    return true;
  }
  roofPlan(zn: Zone, top: number, S: Style = STYLES[0], touch: [boolean, boolean] = [false, false]) {
    const z = this.cam.zoom; if (z < 0.2) return;
    // (a building modelled from its outline has one roof: drawn once, with its first piece)
    if (this.tilt <= 0.02) { const sh = this.shellIds.get(zn.id) as Shell | undefined;
      if (sh && this.freeShells.has(sh) && shellRoof(sh.outer, S)) { if (sh.ids[0] === zn.id) this.shellRoofPlan(sh, top, S); return; } }
    if (zn.poly) return;
    if (zn.sides && this.hubRoofPlan(zn, top, S)) return;
    if (this.styledRoof(zn, top, S, touch)) return;
    const g = this.ctx; const k = Math.min(2.5, 1.2 / Math.max(z, 0.3));
    g.strokeStyle = 'rgba(244,237,223,0.55)'; g.lineWidth = 1;
    if (!this.shellIds.has(zn.id) || this.tilt > 0.02) { const F = frameOf(zn); this.path(zn.sides ? this.rectPts({ x: zn.x + k, y: zn.y + k, w: zn.w - 2 * k, h: zn.h - 2 * k, rot: zn.rot, sides: zn.sides }) : this.part(zn, { x: F.x + k, y: F.y + k, w: F.w - 2 * k, h: F.h - 2 * k }), top); g.stroke(); }
    if (zn.sides) {
      // a hall's roof: a glazed lantern over the atrium, with ribs out to the wall
      const R = Math.min(zn.w, zn.h) / 2; const c = centreOf(zn); const lr = R * 0.42;
      const lan = this.rectPts({ x: c.x - lr, y: c.y - lr, w: 2 * lr, h: 2 * lr, rot: zn.rot, sides: zn.sides });
      this.poly(lan, 'rgba(176,192,196,0.5)', top); g.strokeStyle = 'rgba(40,36,30,0.25)'; this.path(lan, top); g.stroke();
      if (z > 0.5) { const out = hallPts(zn, -k, zn.sides >= 24 ? 16 : zn.sides), inn = hallPts({ ...zn, x: c.x - lr, y: c.y - lr, w: 2 * lr, h: 2 * lr }, 0, out.length); g.beginPath(); out.forEach((p, i) => { const [x0, y0] = this.P(p.x, p.y, top), [x1, y1] = this.P(inn[i].x, inn[i].y, top); g.moveTo(x0, y0); g.lineTo(x1, y1); }); g.stroke(); }
    } else if (zn.type === 'concourse') {
      const F = frameOf(zn);
      const horiz = F.w >= F.h; const wC = Math.min(12, (horiz ? F.h : F.w) * 0.28);
      const r = horiz ? { x: F.x + 8, y: F.y + F.h / 2 - wC / 2, w: F.w - 16, h: wC } : { x: F.x + F.w / 2 - wC / 2, y: F.y + 8, w: wC, h: F.h - 16 };
      if (zn.mezz) { const m = horiz ? { x: r.x - 2, y: r.y - 5, w: r.w + 4, h: r.h + 10 } : { x: r.x - 5, y: r.y - 2, w: r.w + 10, h: r.h + 4 }; if (!shaped(zn)) this.shadow(m, 5); this.poly(this.part(zn, m), 'rgba(244,237,223,0.55)', top); g.strokeStyle = 'rgba(40,36,30,0.3)'; this.path(this.part(zn, m), top); g.stroke(); }
      this.poly(this.part(zn, r), 'rgba(176,192,196,0.45)', top);
      g.strokeStyle = 'rgba(40,36,30,0.25)'; this.path(this.part(zn, r), top); g.stroke();
      if (z > 0.6) { const n = Math.floor((horiz ? r.w : r.h) / 7.5); g.beginPath(); for (let i = 1; i < n; i++) { const a = horiz ? { x: r.x + i * 7.5, y: r.y } : { x: r.x, y: r.y + i * 7.5 }, b = horiz ? { x: a.x, y: r.y + r.h } : { x: r.x + r.w, y: a.y }; const ta = shapeToWorld(zn, a), tb = shapeToWorld(zn, b); const [x0, y0] = this.P(ta.x, ta.y, top), [x1, y1] = this.P(tb.x, tb.y, top); g.moveTo(x0, y0); g.lineTo(x1, y1); } g.stroke(); }
    } else if (z > 0.35) {
      const h = Math.sin(zn.x * 12.9898 + zn.y * 78.233) * 43758.5453; const kk = h - Math.floor(h);
      for (let i = 0; i < 2; i++) {
        const w = 10 + kk * 8, hh = 6 + i * 3; const x = zn.x + zn.w * (0.25 + 0.4 * i) - w / 2, y = zn.y + zn.h * (0.35 + 0.25 * ((kk + i) % 1)) - hh / 2;
        if (w < zn.w - 6 && hh < zn.h - 6) { this.poly(this.rectPts({ x, y, w, h: hh }), 'rgba(124,114,95,0.35)', top); }
      }
    }
  }

  /** Planting, apron floodlight masts and the control tower, drawn like trees on a landscape plan. */
  drawScenery(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    if (z < 0.12) return;
    const sc = scenery(sim.world, sim.d);
    const [vx0, vy0] = [this.toWorld(0, 0), this.toWorld(this.W, this.H)].map(p => p) as unknown as [Pt, Pt];
    const view = { x0: vx0.x - 20, y0: vx0.y - 20, x1: vy0.x + 20, y1: vy0.y + 20 };
    const shade = ['rgba(122,133,92,0.30)', 'rgba(108,122,84,0.34)', 'rgba(140,140,98,0.28)'];
    for (let k = 0; k < 3; k++) {
      g.fillStyle = shade[k]; g.beginPath();
      for (const t of sc.trees) {
        if (Math.floor(t.k * 3) !== k || t.x < view.x0 || t.x > view.x1 || t.y < view.y0 || t.y > view.y1) continue;
        const [x, y] = this.P(t.x, t.y); const r = Math.max(1.2, t.s * 0.45 * z);
        g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2);
      }
      g.fill();
    }
    if (z > 0.5) {   // crown outlines and trunk dots, like a planting plan
      g.strokeStyle = 'rgba(78,88,58,0.35)'; g.lineWidth = 0.8; g.beginPath();
      for (const t of sc.trees) { if (t.x < view.x0 || t.x > view.x1 || t.y < view.y0 || t.y > view.y1) continue; const [x, y] = this.P(t.x, t.y); const r = t.s * 0.45 * z; g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2); }
      g.stroke();
    }
    if (z > 0.35) { g.fillStyle = PAL.ink2; for (const m of sc.masts) { const [x, y] = this.P(m.x, m.y); g.fillRect(x - 1.5, y - 1.5, 3, 3); } }
    if (sc.tower) {
      const [x, y] = this.P(sc.tower.x, sc.tower.y); const r = Math.max(4, 8 * z);
      g.fillStyle = PAL.bldgTop; g.strokeStyle = PAL.ink; g.lineWidth = 1.5;
      g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * this.yScale; i ? g.lineTo(px, py) : g.moveTo(px, py); } g.closePath(); g.fill(); g.stroke();
      g.fillStyle = PAL.ink; g.beginPath(); g.arc(x, y, r * 0.35, 0, Math.PI * 2); g.fill();
      if (z > 0.25) this.label('TWR', { x: sc.tower.x, y: sc.tower.y + (r + 9) / z }, 0, 8, PAL.ink2, { weight: 800, spacing: 1.2 });
    }
  }

  /** Terminal sites: the land each terminal was given. An empty site reads as a hatched plot waiting for modules. */
  drawSites(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    for (const st of sim.world.sites ?? []) {
      const T = sim.d.terminals.find(t => t.site?.id === st.id);
      const empty = !T || !T.zones.length;
      const sel = this.selected?.kind === 'site' && this.selected.id === st.id;
      const hov = this.hover?.kind === 'site' && this.hover.id === st.id;
      if (this.lod === 'airfield' || empty) this.poly(this.rectPts(st), empty ? 'rgba(149,138,118,0.10)' : 'rgba(149,138,118,0.22)');
      if (empty && z > 0.2) {
        g.save(); this.path(this.rectPts(st)); g.clip();
        g.strokeStyle = 'rgba(40,36,30,0.12)'; g.lineWidth = 1;
        for (let k = -st.h; k < st.w; k += 24) this.line({ x: st.x + k, y: st.y + st.h }, { x: st.x + k + st.h, y: st.y }, 0, 'rgba(40,36,30,0.12)', 0, 'butt', 1);
        g.restore();
        if (z > 0.25) this.label('NEW TERMINAL · DOUBLE-CLICK TO LAY IT OUT', center(st), 0, 9, PAL.ink2, { weight: 700, spacing: 1.2, bg: 'rgba(240,232,215,0.85)' });
      }
      g.setLineDash([10, 5]); g.strokeStyle = sel ? PAL.select : hov ? 'rgba(47,93,124,0.7)' : 'rgba(40,36,30,0.4)'; g.lineWidth = sel ? 2 : 1;
      this.path(this.rectPts(st)); g.stroke(); g.setLineDash([]);
      // corner ticks, like a site boundary on a survey
      const t = 10 / Math.max(z, 0.2);
      for (const [cx, cy, dx, dy] of [[st.x, st.y, 1, 1], [st.x + st.w, st.y, -1, 1], [st.x + st.w, st.y + st.h, -1, -1], [st.x, st.y + st.h, 1, -1]]) {
        this.line({ x: cx, y: cy }, { x: cx + dx * t, y: cy }, 0, PAL.ink2, 0, 'butt', 1.6);
        this.line({ x: cx, y: cy }, { x: cx, y: cy + dy * t }, 0, PAL.ink2, 0, 'butt', 1.6);
      }
    }
  }

  /** Two-level frontage roads: the upper deck over the road, on columns, with ramps at either end. */
  /** v0.67: footbridges: the sidewalk carried over a road, with its shadow, parapets and a stair tower where it comes down. */
  /** v1.10: what facilities make together: a ground transport centre's canopy (its edge dashed, columns along its
   *  long sides) and a hotel link (a glazed bridge with its mullions). */
  drawCombos(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom; if (z < 0.2) return;
    for (const c of sim.d.combos) {
      if (c.kind === 'gtc' && c.box) { const b = c.box; const pts = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
        this.poly(pts.map(q => ({ x: q.x + 2.4, y: q.y + 2.4 })), 'rgba(40,36,30,0.10)'); this.poly(pts, 'rgba(241,236,226,0.34)');
        g.setLineDash([7, 4]); g.strokeStyle = 'rgba(40,36,30,0.8)'; g.lineWidth = 1.3; this.path(pts, 0); g.stroke(); g.setLineDash([]);
        if (z > 0.5) { const long = b.w >= b.h; const L = long ? b.w : b.h; const n = Math.max(1, Math.round(L / 12)); for (let i = 0; i <= n; i++) for (const k of [1.5, (long ? b.h : b.w) - 1.5]) { const s = (L * i) / n; this.disc(long ? { x: b.x + s, y: b.y + k } : { x: b.x + k, y: b.y + s }, 0.45, '#2F2A24'); } }
        if (z > 0.45 && this.lod !== 'airfield') this.label('GROUND TRANSPORT CENTRE', { x: b.x + b.w / 2, y: b.y - 5 }, 0, 7.5, PAL.ink, { weight: 800, spacing: 1.4, bg: 'rgba(240,232,215,0.9)' }); }
      if (c.kind === 'link' && c.a && c.b) { const dv = norm(sub(c.b, c.a)), n = { x: -dv.y, y: dv.x }; const hw = 3; const sh = (c.z ?? 9) * 0.35;
        const quad = (o: Pt) => [add(add(c.a!, mul(n, hw)), o), add(add(c.b!, mul(n, hw)), o), add(add(c.b!, mul(n, -hw)), o), add(add(c.a!, mul(n, -hw)), o)];
        this.poly(quad({ x: sh, y: sh }), 'rgba(40,36,30,0.14)'); this.poly(quad({ x: 0, y: 0 }), '#F3EEE2');
        for (const k of [hw, -hw]) { this.line(add(c.a, mul(n, k)), add(c.b, mul(n, k)), 0.3, '#4F86A3', 0, 'butt', 1.4); }
        if (z > 0.6) { g.strokeStyle = 'rgba(40,36,30,0.3)'; g.lineWidth = 0.7; const L = dist(c.a, c.b); for (let s = 3; s < L; s += 3) { const q = add(c.a, mul(dv, s)); this.path([add(q, mul(n, hw)), add(q, mul(n, -hw))], 0, false); g.stroke(); } }
        if (z > 0.7 && this.lod !== 'airfield' && dist(c.a, c.b) > 30) { const rot = Math.atan2(dv.y * this.yScale, dv.x); this.label('HOTEL LINK', lerp2(c.a, c.b, 0.5), 0, 7, PAL.ink2, { weight: 700, spacing: 1.2, rot: Math.cos(rot) < 0 ? rot + Math.PI : rot, bg: 'rgba(240,232,215,0.85)' }); } }
    }
  }
  drawFootbridges(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom; if (z < 0.2) return;
    for (const fb of sim.d.footbridges) { const dv = norm(sub(fb.b, fb.a)), n = { x: -dv.y, y: dv.x }; const hw = FOOT.width / 2;
      const quad = (o: Pt) => [add(add(fb.a, mul(n, hw)), o), add(add(fb.b, mul(n, hw)), o), add(add(fb.b, mul(n, -hw)), o), add(add(fb.a, mul(n, -hw)), o)];
      const sh = fb.z * 0.35; this.poly(quad({ x: sh, y: sh }), 'rgba(40,36,30,0.16)');
      this.poly(quad({ x: 0, y: 0 }), '#EFE8DA'); g.strokeStyle = 'rgba(40,36,30,0.75)'; g.lineWidth = 1.2;
      for (const k of [hw, -hw]) { this.path([add(fb.a, mul(n, k)), add(fb.b, mul(n, k))], 0, false); g.stroke(); }
      if (z > 0.6) { g.strokeStyle = 'rgba(40,36,30,0.22)'; g.lineWidth = 0.8; const L = dist(fb.a, fb.b); for (let s = 3; s < L; s += 3) { const q = add(fb.a, mul(dv, s)); this.path([add(q, mul(n, hw)), add(q, mul(n, -hw))], 0, false); g.stroke(); } }
      ([fb.a, fb.b] as Pt[]).forEach((p, k) => { if (fb.ends[k] !== 'tower') return;
        // a stair and lift tower: a square with its flights drawn across it
        const c = add(p, mul(dv, k ? 3.5 : -3.5)); const box = [add(add(c, mul(dv, 3.5)), mul(n, 4)), add(add(c, mul(dv, 3.5)), mul(n, -4)), add(add(c, mul(dv, -3.5)), mul(n, -4)), add(add(c, mul(dv, -3.5)), mul(n, 4))];
        this.poly(box.map(q => add(q, { x: sh, y: sh })), 'rgba(40,36,30,0.16)'); this.poly(box, '#E4DCCB'); g.strokeStyle = 'rgba(40,36,30,0.8)'; g.lineWidth = 1.2; this.path(box, 0); g.stroke();
        if (z > 0.6) { g.lineWidth = 0.7; for (let i = 1; i < 6; i++) { const t = i / 6; this.path([add(add(c, mul(dv, 3.5 - 7 * t)), mul(n, 4)), add(add(c, mul(dv, 3.5 - 7 * t)), mul(n, 0))], 0, false); g.stroke(); } } });
      if (z > 0.9 && this.lod !== 'airfield' && dist(fb.a, fb.b) > 18) { const rot = Math.atan2(dv.y * this.yScale, dv.x); this.label('FOOTBRIDGE', lerp2(fb.a, fb.b, 0.5), 0, 7, PAL.ink2, { weight: 700, spacing: 1.2, rot: Math.cos(rot) < 0 ? rot + Math.PI : rot }); }
    }
  }
  drawDecks(sim: Sim) {
    const z = this.cam.zoom; const g = this.ctx;
    for (const dk of [...sim.d.decks, ...sim.d.bridges]) {
      // v0.13: the deck is drawn along its own path, so a ramp that curves off the approach road reads as the road dividing
      // v0.27: and it is drawn as a road: the same surface, edge lines and lane lines as the road it leaves, between
      // parapets. What says it is in the air is its shadow, which draws away from it as it climbs.
      const ASPH = '#9C968A';   // the ground roads' own surface (drawRoads), so a ramp at grade reads as more of the road
      const n = dk.pts.length; const ab = dk.abut;
      // v0.28: the gore, where the ramp parts from the road: painted pavement with chevrons, between two solid lines
      for (const gp of dk.gores) {
        this.poly(gp, ASPH);
        if (z > 0.5) {
          g.save(); this.path(gp); g.clip();
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of gp) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
          const span = x1 - x0 + y1 - y0;
          for (let k = -span; k < span; k += 3.2) this.line({ x: x0 + k, y: y0 }, { x: x0 + k + span, y: y0 + span }, 0.45, PAL.roadLine, 0, 'butt', 0.6);
          g.restore();
        }
      }
      const pts = ribbon(dk.pts, dk.ws);
      const lift = dk.pts.map((p, i) => ({ x: p.x + dk.zs[i] * 5, y: p.y + dk.zs[i] * 6 }));
      this.poly(ribbon(lift, dk.ws), 'rgba(40,36,30,0.22)');
      this.poly(pts, ASPH);
      // the deck's own edges: not where the ramp runs alongside the road, where its edge is the road's edge
      const edges: [Pt[], number][] = [[pts.slice(0, n), -1], [pts.slice(n).reverse(), 1]];
      g.strokeStyle = 'rgba(60,54,46,0.85)'; g.lineWidth = Math.max(1, 0.7 * z); g.lineJoin = 'round';
      for (const [e, sd] of edges) { let cur: Pt[] = []; e.forEach((p, i) => { cur.push(p); if (i + 1 < n && ab[i] === sd && ab[i + 1] === sd) { if (cur.length > 1) { this.path(cur, 0, false); g.stroke(); } cur = []; } }); if (cur.length > 1) { this.path(cur, 0, false); g.stroke(); } }
      const cum = [0]; for (let i = 1; i < dk.pts.length; i++) cum.push(cum[i - 1] + dist(dk.pts[i - 1], dk.pts[i]));
      const L = cum[cum.length - 1];
      const i0 = dk.zs.findIndex(v => v >= 1), i1 = dk.zs.length - 1 - [...dk.zs].reverse().findIndex(v => v >= 1);
      if (z > 0.35) {
        // a line a set way off the centreline: `f` of the half width where the deck is at least `min` wide (an edge
        // line stops where that edge is the road's)
        const side = (f: number, min: number, inset = 0): Pt[][] => {
          const runs: Pt[][] = []; let cur: Pt[] = [];
          const e = ribbon(dk.pts, dk.ws.map(w => Math.abs(f) * Math.max(0, w - inset * 2)));
          dk.pts.forEach((_, i) => { if (dk.ws[i] >= min && !(f && ab[i] === Math.sign(f))) cur.push(f < 0 ? e[i] : f > 0 ? e[2 * n - 1 - i] : dk.pts[i]); else { if (cur.length > 1) runs.push(cur); cur = []; } });
          if (cur.length > 1) runs.push(cur); return runs;
        };
        for (const f of [-1, 1]) for (const r of side(f, 0.5, 0.7)) this.pline(r, 0.18, PAL.roadLine, 'butt', 0.5);   // edge lines
        // the speed-change lane is divided from the road by a broken line where the road's solid edge line was
        for (const sm of dk.seams) { this.pline(sm, 0.6, ASPH, 'butt', 1); g.setLineDash([Math.max(2, 4 * z), Math.max(2, 4 * z)]); this.pline(sm, 0.22, PAL.roadLine, 'butt', 0.6); g.setLineDash([]); }
        if (z > 1) for (const ar of dk.arrows) this.arrow(ar.p, ar.ang, 'ahead', PAL.roadLine);
        g.setLineDash([Math.max(2, 4 * z), Math.max(3, 7 * z)]);
        for (const r of side(0, DECK.two - 0.5)) if (dk.width < 12) this.pline(r, 0.2, PAL.roadLine, 'butt', 0.5);
        // a two-lane ramp has one lane line; the deck has one each side of its centre line
        if (dk.width >= 12) {
          const two = dk.pts.map((_, i) => dk.ws[i] < dk.width - 0.5);
          const cut = (keep: (i: number) => boolean, line: Pt[]) => { const runs: Pt[][] = []; let cur: Pt[] = []; line.forEach((p, i) => { if (keep(i)) cur.push(p); else { if (cur.length > 1) runs.push(cur); cur = []; } }); if (cur.length > 1) runs.push(cur); return runs; };
          for (const r of cut(i => two[i] && dk.ws[i] >= DECK.two - 0.5, dk.pts)) this.pline(r, 0.2, PAL.roadLine, 'butt', 0.5);
          const q = ribbon(dk.pts, dk.ws.map(w => w / 2));
          for (const line of [q.slice(0, n), q.slice(n).reverse()]) for (const r of cut(i => !two[i], line)) this.pline(r, 0.2, PAL.roadLine, 'butt', 0.5);
          g.setLineDash([]);
          for (const r of cut(i => !two[i], dk.pts)) { this.pline(r, 0.5, PAL.roadLine, 'butt', 1.4); this.pline(r, 0.22, ASPH, 'butt', 0.5); }   // a double centre line
        }
        g.setLineDash([]);
      }
      // columns under the level part and the upper half of each ramp
      // (v0.64: no column stands in a road the deck passes over)
      const own = new Set([dk.road, ...(dk.roads ?? [])]); const underRoad = (c: Pt) => sim.d.roadPieces.some(q => !own.has(q.ref) && !sim.d.rampRefs.has(q.ref) && segDist(c, q.a, q.b) < (q.lanes >= 4 ? 8 : 4.5) + 0.8);
      if (z > 0.6) for (let u = 0; u < L; u += 30) {
        const a = along(dk.pts, u); const n = { x: -Math.sin(a.ang), y: Math.cos(a.ang) };
        let k = 0; while (k < cum.length - 2 && cum[k + 1] < u) k++;
        const zk = dk.zs[k] + (dk.zs[k + 1] - dk.zs[k]) * ((u - cum[k]) / (cum[k + 1] - cum[k] || 1)); if (zk < 0.5) continue;
        for (const side of [-1, 1]) { const c = add(a.p, mul(n, side * (dk.ws[k] / 2 - 1.2))); if (underRoad(c)) continue; const [x, y] = this.P(c.x, c.y); g.fillStyle = PAL.ink2; g.fillRect(x - 1.5, y - 1.5, 3, 3); }
      }
      if (z > 0.45 && this.lod !== 'airfield' && !dk.branch) {
        // (v0.64: along the deck proper, between where its ramps land, not out on a loop)
        const full = (i: number) => dk.zs[i] >= 1 && dk.ws[i] >= dk.width - 0.01; let j0 = dk.pts.findIndex((_, i) => full(i)), j1 = dk.pts.length - 1 - [...dk.pts].reverse().findIndex((_, i) => full(dk.pts.length - 1 - i)); if (j0 < 0 || j1 <= j0) { j0 = i0; j1 = i1; }
        const a = dk.pts[j0], b = dk.pts[j1];
        const rot = Math.atan2((b.y - a.y) * this.yScale, b.x - a.x); const up = Math.cos(rot) < 0;
        this.label('UPPER DECK · DEPARTURES', lerp2(a, b, 0.5), 0, 8, '#F4EDDF', { weight: 800, spacing: 1.4, rot: up ? rot + Math.PI : rot });
        // say what the fork is, once per ramp, where it leaves the ground
        const lo = dk.zs.findIndex(v => v > 0.15), hi = dk.zs.length - 1 - [...dk.zs].reverse().findIndex(v => v > 0.15);
        if (z > 0.9) for (const [p, q] of [[dk.pts[Math.max(0, lo - 1)], dk.pts[lo]], [dk.pts[Math.min(n - 1, hi + 1)], dk.pts[hi]]]) if (dk.pts.length > 4 && lo > 0) {
          const r2 = Math.atan2((q.y - p.y) * this.yScale, q.x - p.x); const m = q;
          this.label('RAMP', m, 0, 6.5, '#F4EDDF', { weight: 800, spacing: 1, rot: Math.cos(r2) < 0 ? r2 + Math.PI : r2 });
        }
      }
    }
  }

  /** Road tool: where a road would grow a curb along each terminal face (FRONTAGE.ideal out, plus half the road). */
  drawFrontGuides(sim: Sim) {
    if (!this.showFront) return;
    const g = this.ctx; const z = this.cam.zoom;
    for (const gd of sim.d.frontGuides) {
      if (sim.d.zones.some(c => c.auto?.module === gd.zone.id)) continue;
      const off = FRONTAGE.ideal + 8;
      const a = add(gd.a, mul(gd.out, off)), b = add(gd.b, mul(gd.out, off));
      this.poly([add(gd.a, mul(gd.out, FRONTAGE.minGap)), add(gd.b, mul(gd.out, FRONTAGE.minGap)), add(gd.b, mul(gd.out, FRONTAGE.maxGap)), add(gd.a, mul(gd.out, FRONTAGE.maxGap))], 'rgba(47,93,124,0.06)');
      g.setLineDash([8, 6]); this.line(a, b, 0, PAL.select, 0, 'butt', 1.5); g.setLineDash([]);
      // (v0.39: a curved wall's guide is labelled once, on its middle piece)
      const ks = gd.chain ? sim.d.frontGuides.filter(o => o.zone === gd.zone && o.chain === gd.chain).map(o => o.k!).sort((u, v) => u - v) : []; const mid = ks[Math.floor(ks.length / 2)];
      if (z > 0.3 && (!gd.chain || gd.k === mid)) {
        const rot = Math.atan2((b.y - a.y) * this.yScale, b.x - a.x); const up = Math.cos(rot) < 0;
        this.label('ROAD HERE → CURB', add(lerp2(a, b, 0.5), mul(gd.out, 12 / z)), 0, 9, PAL.select, { weight: 700, spacing: 1.2, rot: up ? rot + Math.PI : rot, bg: 'rgba(230,219,195,0.85)' });
      }
    }
  }

  /** Terminal level of detail: everything outside the open terminal's site steps back. */
  drawFocus(sim: Sim) {
    if (this.lod !== 'terminal' || this.focus === null) return;
    const st = sim.world.sites?.find(q => q.id === this.focus); if (!st) return;
    const g = this.ctx; const r = padRect(st, 30);
    const [x0, y0] = this.P(r.x, r.y), [x1, y1] = this.P(r.x + r.w, r.y + r.h);
    g.save(); g.fillStyle = 'rgba(222,209,182,0.55)';
    g.beginPath(); g.rect(0, 0, this.W, this.H); g.rect(x1, y0, x0 - x1, y1 - y0); g.fill('evenodd'); g.restore();
  }

  /** Gate slots: removed gates show as dashed stands you can click to add back. */
  drawGateSlots(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    if (z < 0.22) return;
    for (const sl of sim.d.gateSlots) {
      const sel = this.selected?.kind === 'gate' && this.selected.key === sl.key && this.selected.id === sl.zone.id;
      const hov = this.hover?.kind === 'gate' && this.hover.key === sl.key && this.hover.id === sl.zone.id;
      if (!sl.on) {
        // (v0.56: a place a stand could be built: a faint wash and a dashed outline, with a + to click)
        this.path(sl.cell); g.fillStyle = 'rgba(58,95,128,0.05)'; g.fill();
        g.setLineDash([5, 4]); g.strokeStyle = 'rgba(58,95,128,0.5)'; g.lineWidth = 1; g.stroke(); g.setLineDash([]);
        if (z > 0.4) this.label('+', lerp2(sl.door, sl.front, 0.45), 0, 15, 'rgba(58,95,128,0.75)', { weight: 600, spacing: 0 });
      }
      if (sel || hov) { g.strokeStyle = PAL.select; g.lineWidth = sel ? 2 : 1; g.setLineDash(sel ? [] : [4, 3]); this.path(sl.cell); g.stroke(); g.setLineDash([]); }
    }
  }

  /** Where to draw a taxiway so a concourse grows gates: the ideal line one stand depth out, and the reach band. */
  drawGateGuides(sim: Sim, all: boolean) {
    const g = this.ctx; const z = this.cam.zoom;
    for (const gd of sim.d.gateGuides) {
      const sel = this.selected?.kind === 'zone' && this.selected.id === gd.zone.id;
      // v0.19: stands lay themselves, so a guide is only worth showing while a taxiway is being drawn, on a side that has none
      if (!all || gd.served || gd.land || gd.curved) continue;
      const a = add(gd.a, mul(gd.out, gd.ideal)), b = add(gd.b, mul(gd.out, gd.ideal));
      const a2 = add(gd.a, mul(gd.out, gd.reach)), b2 = add(gd.b, mul(gd.out, gd.reach));
      this.poly([add(gd.a, mul(gd.out, gd.ideal - 6)), add(gd.b, mul(gd.out, gd.ideal - 6)), b2, a2], 'rgba(47,93,124,0.06)');
      g.setLineDash([8, 6]); this.line(a, b, 0, gd.served ? 'rgba(47,93,124,0.5)' : PAL.select, 0, 'butt', 1.5); g.setLineDash([]);
      if (z > 0.3 && !gd.served) {
        const rot = Math.atan2((b.y - a.y) * this.yScale, b.x - a.x); const up = Math.cos(rot) < 0;
        this.label('TAXIWAY HERE → GATES', add(lerp2(a, b, 0.5), mul(gd.out, 10 / z)), 0, 9, PAL.select, { weight: 700, spacing: 1.2, rot: up ? rot + Math.PI : rot, bg: 'rgba(230,219,195,0.85)' });
      }
    }
  }

  zoneLabel(sim: Sim, zn: Zone, top: number) {
    const z = this.cam.zoom;
    if (z < 0.42) return;
    if (zn.sides && Math.min(zn.w, zn.h) < 80 && z < 1.2 && (sim.d.shellOf.get(zn.id)?.ids.length ?? 1) < 2) return;   // a small corner hall between two piers needs no name of its own until you are close
    // (v0.34: a curb along a curved wall is named once, on its middle piece)
    const ch = zn.auto?.chain; if (ch !== undefined) { const ks = sim.d.zones.filter(q => q.auto?.chain === ch && q.level === zn.level).map(q => q.auto!.k!).sort((a, b) => a - b); if (zn.auto!.k !== ks[Math.floor((ks.length - 1) / 2)]) return; }
    const u = sim.d.units.get(zn.id);
    const def = ZONES[zn.type];
    let c = heart(zn);   // (the middle of the building itself: a bent pier's box centre can lie outside it)
    const f = sim.d.frames.get(zn.id);
    for (const k of sim.d.cores) if (Math.abs(k.x - c.x) < 40 && Math.abs(k.y - c.y) < 18) c = { x: c.x, y: k.y + (c.y >= k.y ? 18 : -18) };
    const big = zn.type === 'curb' || zn.type === 'parking';
    const px = clamp(10 * z, 8, 11);
    const bg = 'rgba(240,232,215,0.82)';
    // v0.23: a building of several pieces is named once, on its largest piece, with the whole building's numbers
    const shell = zn.type === 'concourse' ? sim.d.shellOf.get(zn.id) : undefined; const many = !!shell && shell.ids.length > 1;
    if (many) { const big0 = shell!.ids.map(id => sim.d.zones.find(q => q.id === id)!).reduce((m, q) => (q.w * q.h > m.w * m.h ? q : m)); if (big0.id !== zn.id) return; }
    const title = zn.type === 'concourse' ? `CONCOURSE ${sim.d.gateLetter.get(zn.id) ?? ''}` : def.short.toUpperCase();
    this.label(title, c, top, px, big ? PAL.ink2 : PAL.ink, { weight: 700, spacing: 2, bg });
    if (u && z > 0.65) {
      const ls = sim.d.lease.get(zn.id);
      const sum = (f: (id: number) => number) => (many ? shell!.ids.reduce((t, id) => t + f(id), 0) : f(zn.id));
      const sub2 = zn.type === 'concourse' ? `${sum(id => sim.d.units.get(id)?.count ?? 0)} gates · ${sum(id => sim.d.lease.get(id)?.count ?? 0)} of ${sum(id => sim.d.lease.get(id)?.max ?? 0)} lots open` : `${u.count} ${def.unit}`; void ls;
      this.label(sub2, { x: c.x, y: c.y + 13 / (z * this.yScale) }, top, px - 1.5, PAL.ink2, { weight: 500, spacing: 1, bg });
    }
  }

  selectOutline(zn: Zone, top: number) {
    const g = this.ctx;
    const sel = this.selected?.kind === 'zone' && this.selected.id === zn.id;
    const hov = this.hover?.kind === 'zone' && this.hover.id === zn.id;
    if (!sel && !hov) return;
    g.strokeStyle = PAL.select; g.lineWidth = sel ? 2 : 1; g.setLineDash(sel ? [] : [4, 3]);
    this.path(this.rectPts(zn), top); g.stroke(); g.setLineDash([]);
  }

  // ------------------------------------------------------------ moving things
  drawCars(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    if (z < 0.25) return;
    const poses = carPoses(sim); const night = this.nightness(sim.t); const fine = z > 1.6;
    for (const c of sim.cars) {
      const ps = poses.get(c); if (!ps) continue;
      const [x, y] = this.P(ps.x, ps.y);
      if (x < -30 || y < -30 || x > this.W + 30 || y > this.H + 30) continue;
      g.save(); g.translate(x, y); g.scale(1, this.yScale); g.rotate(ps.ang);
      const L = Math.max(3, 4.6 * z), W = Math.max(1.6, 2 * z);
      if (!fine) { g.fillStyle = c.pick ? PAL.ink : PAL.ink2; g.fillRect(-L / 2, -W / 2, L, W); }
      else {
        // a small car in plan: body, glass, and lights that mean something
        g.fillStyle = 'rgba(40,36,30,0.18)'; g.fillRect(-L / 2 + 0.3 * z, -W / 2 + 0.3 * z, L, W);
        g.fillStyle = CAR_COLS[c.id % CAR_COLS.length]; g.beginPath(); (g as CanvasRenderingContext2D & { roundRect: (...a: number[]) => void }).roundRect(-L / 2, -W / 2, L, W, 0.5 * z); g.fill();
        g.fillStyle = 'rgba(30,34,40,0.75)'; g.fillRect(L * 0.05, -W * 0.4, L * 0.2, W * 0.8); g.fillRect(-L * 0.36, -W * 0.38, L * 0.14, W * 0.76);
        if (ps.brake) { g.fillStyle = '#D2452F'; g.fillRect(-L / 2, -W / 2, 0.35 * z, W * 0.3); g.fillRect(-L / 2, W / 2 - W * 0.3, 0.35 * z, W * 0.3); }
        if (night > 0.3 && ps.moving) { g.fillStyle = `rgba(255,236,170,${0.16 * night})`; g.beginPath(); g.moveTo(L / 2, -W / 2); g.lineTo(L / 2 + 9 * z, -W * 1.4); g.lineTo(L / 2 + 9 * z, W * 1.4); g.lineTo(L / 2, W / 2); g.closePath(); g.fill(); }
      }
      g.restore();
    }
  }

  drawPax(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    if (z < 0.28) return;
    const tilted = this.tilt > 0.02;
    const r = clamp(0.75 * z, 0.9, 3);
    const cols = ['rgba(40,36,30,0.78)', PAL.warn, PAL.bad];
    const terminalZones = sim.d.zones.filter(q => ZONES[q.type].terminal);
    const voids = this.lod === 'terminal' && !tilted ? sim.d.cores.filter(k => k.void).map(k => k.void!) : [];
    const seats = z > FIT_ZOOM && !tilted ? seating(sim) : null;   // (v1.12: up close, people sit in the seats that are drawn)
    for (let m = 0; m < 3; m++) {
      g.fillStyle = cols[m];
      g.beginPath();
      for (const p of sim.pax) {
        if (p.stage === 'done' || p.mood !== m) continue;
        const indoor = terminalZones.some(q => q.level === p.level && p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h);
        if (indoor && p.level !== this.level && !(this.level === 1 && p.level === 0 && voids.some(v => pointInPoly(p, v)))) continue;   // (v1.36: but those under an atrium's opening are seen through it)
        if (!indoor && this.level !== 0 && tilted) continue;
        const zz = tilted && indoor ? LEVELS[p.level].z1 : 0;
        const at = (p.esc !== undefined ? rideSpot(sim, p) : null) ?? seats?.get(p.id) ?? p; const [x, y] = this.P(at.x, at.y, zz); const rr = at === p ? r : Math.min(r, 0.21 * z);
        g.moveTo(x + rr, y); g.arc(x, y, rr, 0, Math.PI * 2);
      }
      g.fill();
    }
    // stranded passengers get a ring so they read at a glance
    if (z > 0.5) {
      g.strokeStyle = PAL.bad; g.lineWidth = 1;
      g.beginPath();
      for (const p of sim.pax) if (p.stage === 'stuck' && (p.level === this.level || !tilted)) { const [x, y] = this.P(p.x, p.y, tilted ? LEVELS[p.level].z1 : 0); g.moveTo(x + r + 2.5, y); g.arc(x, y, r + 2.5, 0, Math.PI * 2); }
      g.stroke();
    }
  }

  /** v1.29: where a passenger is drawn (their seat if they have one drawn), and how high in the model. */
  paxSpot(sim: Sim, p: Pax): { x: number; y: number; z: number } {
    const tilted = this.tilt > 0.02;
    const rd = rideSpot(sim, p);   // (v1.34: on an escalator, where and how high they have got)
    if (rd) return this.mode3d ? { x: rd.x, y: rd.y, z: rd.z + 0.5 } : { x: rd.x, y: rd.y, z: tilted ? LEVELS[p.level].z1 : 0 };
    if (this.mode3d) {
      const st = this.lod === 'terminal' || p.shop?.use === 'tower' ? seating(sim).get(p.id) : undefined;
      if (st && this.lod !== 'terminal' && st.up === undefined) return { x: p.x, y: p.y, z: LEVELS[p.level].z0 + 0.5 };
      const z = st?.up !== undefined && this.lod !== 'terminal' ? (p.shop ? roofTop(p.shop.zone) : LEVELS[p.level].z1) + st.up * TOWER.floorH + 0.1 : LEVELS[p.level].z0 + (st?.z ?? 0);
      return { x: st ? st.x : p.x, y: st ? st.y : p.y, z: z + 0.5 };
    }
    const st = this.cam.zoom > FIT_ZOOM && !tilted ? seating(sim).get(p.id) : undefined; const at = st ?? p;
    const indoor = sim.d.zones.some(q => ZONES[q.type].terminal && q.level === p.level && at.x >= q.x && at.x <= q.x + q.w && at.y >= q.y && at.y <= q.y + q.h);
    return { x: at.x, y: at.y, z: tilted && indoor ? LEVELS[p.level].z1 : 0 };
  }
  /** v1.29: the pinned passenger: a ring round them, the way ahead of them dashed, and a short tag. On the overlay, so in the plan and the model alike. */
  drawPin(sim: Sim) {
    const p = this.pinned; if (!p || p.stage === 'done' || p.ride) return;
    const g = this.ctx; const at = this.paxSpot(sim, p); const [x, y] = this.P(at.x, at.y, at.z);
    if (!isFinite(x) || !isFinite(y)) return;
    const shown = this.mode3d || this.lod !== 'terminal' || p.level === this.level || this.tilt > 0.02;
    const col = p.mood === 2 ? PAL.bad : p.mood === 1 ? PAL.warn : '#B0472B';
    g.save();
    // the way ahead: from where they stand through the rest of their route (each point at its own level's floor in the model)
    if (p.stage === 'walk' && p.path.length) {
      g.setLineDash([5, 4]); g.strokeStyle = col; g.lineWidth = 1.4; g.globalAlpha = 0.75; g.beginPath(); g.moveTo(x, y); let pen = true;
      for (let k = 0; k < p.path.length; k++) {
        const q = p.path[k]; const lv = p.pathLv[k] ?? p.level;
        if (!this.mode3d && this.lod === 'terminal' && this.tilt <= 0.02 && lv !== this.level) { pen = false; continue; }
        const [qx, qy] = this.P(q.x, q.y, this.mode3d ? LEVELS[lv].z0 + 0.5 : at.z);
        if (!isFinite(qx) || !isFinite(qy)) { pen = false; continue; }
        if (pen) g.lineTo(qx, qy); else { g.moveTo(qx, qy); pen = true; }
      }
      g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    }
    const r = this.mode3d ? 9 : clamp(1.6 * this.cam.zoom, 7, 16); const beat = 1 + 0.12 * Math.sin(performance.now() / 260);
    g.globalAlpha = shown ? 1 : 0.45;
    g.strokeStyle = 'rgba(255,248,236,0.95)'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, r * beat, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r * beat, 0, Math.PI * 2); g.stroke();
    const tag = `${p.flight.code}${shown ? '' : ' · Level ' + (p.level + 1)}`;
    g.font = '600 10px "Spline Sans Mono", ui-monospace, monospace'; const w = g.measureText(tag).width + 10;
    g.fillStyle = col; g.fillRect(x - w / 2, y - r - 20, w, 14); g.fillStyle = '#FFF8EC'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tag, x, y - r - 12.5);
    g.restore();
  }

  drawAircraft(sim: Sim) {
    const z = this.cam.zoom;
    for (const f of sim.flights) {
      if (f.state === 'pending' || f.state === 'hold' || f.state === 'gone' || f.state === 'cancelled' || !f.path.length) continue;
      const alt = f.alt;
      if (alt > 0.02) this.plane(f, f.x + 160 * alt, f.y + 120 * alt, 0, 'rgba(40,36,30,0.18)', 1);
      this.plane(f, f.x, f.y, alt * 260, PAL.ink, 1 + alt * 0.5);
      if (z > 0.45) this.tail(f, f.x, f.y, alt * 260, 1 + alt * 0.5);
      // (v0.58: an aircraft standing for another on a taxiway wears a ring: amber, rust once it has stood two minutes)
      if (f.held && (f.state === 'taxiIn' || f.state === 'taxiOut')) this.ring({ x: f.x, y: f.y }, f.ac.length * 0.75, 2.2, sim.t - (f.heldT ?? sim.t) > 2 ? 'rgba(176,71,43,0.9)' : 'rgba(194,133,46,0.9)');
      if (f.state === 'stand' && z > 0.9 && sim.t - f.standT > 3 && f.readyT - sim.t > 6) this.turnaround(f);
      if (z > 1.3 && (f.state === 'stand' || f.state === 'taxiIn' || f.state === 'waitGate'))
        this.label(f.code, add({ x: f.x, y: f.y }, mul(norm(sub(f.gate.stand, f.gate.door)), f.ac.length / 2 + 10)), 0, 9, PAL.ink2, { weight: 600, spacing: 0.5 });
      if (f.state === 'stand' && z > 0.4) {
        const nose = add(f.gate.stand, mul(norm(sub(f.gate.door, f.gate.stand)), f.ac.length / 2 - 4));
        const side = add(nose, mul(norm({ x: -(f.gate.door.y - f.gate.stand.y), y: f.gate.door.x - f.gate.stand.x }), 3));
        this.line(f.gate.door, side, 3.2, PAL.bldgSide, 0);
        if (f.cls === 3) this.line(f.gate.door, add(side, mul(norm(sub(f.gate.stand, f.gate.door)), 14)), 3.2, PAL.bldgSide, 0);
      }
    }
  }

  plane(f: Flight, x: number, y: number, zLift: number, color: string, scale: number) {
    const g = this.ctx; const z = this.cam.zoom;
    const [sx, sy0] = this.P(x, y); const sy = sy0 - zLift * z * 0.4;
    const L = f.ac.length * scale, S = f.ac.span * scale;
    const k = Math.max(z, 7 / L);
    g.save(); g.translate(sx, sy); g.scale(k, k * this.yScale); g.rotate(f.ang);
    g.fillStyle = color; g.beginPath();
    const fw = L * (f.cls === 3 ? 0.07 : 0.055);
    g.moveTo(L / 2, 0); g.quadraticCurveTo(L / 2 - fw, -fw, L * 0.38, -fw); g.lineTo(-L * 0.46, -fw * 0.7); g.lineTo(-L / 2, 0);
    g.lineTo(-L * 0.46, fw * 0.7); g.lineTo(L * 0.38, fw); g.quadraticCurveTo(L / 2 - fw, fw, L / 2, 0);
    if (f.cls === 0) {   // turboprop: straight high wing
      g.moveTo(L * 0.08, -fw); g.lineTo(L * 0.08, -S / 2); g.lineTo(-L * 0.04, -S / 2); g.lineTo(-L * 0.04, -fw);
      g.moveTo(L * 0.08, fw); g.lineTo(L * 0.08, S / 2); g.lineTo(-L * 0.04, S / 2); g.lineTo(-L * 0.04, fw);
    } else {
      g.moveTo(L * 0.1, -fw); g.lineTo(-L * 0.12, -S / 2); g.lineTo(-L * 0.2, -S / 2); g.lineTo(-L * 0.06, -fw);
      g.moveTo(L * 0.1, fw); g.lineTo(-L * 0.12, S / 2); g.lineTo(-L * 0.2, S / 2); g.lineTo(-L * 0.06, fw);
    }
    g.moveTo(-L * 0.36, -fw); g.lineTo(-L * 0.47, -S * 0.17); g.lineTo(-L * 0.5, -S * 0.17); g.lineTo(-L * 0.45, 0);
    g.lineTo(-L * 0.5, S * 0.17); g.lineTo(-L * 0.47, S * 0.17); g.lineTo(-L * 0.36, fw);
    g.fill();
    g.restore();
  }

  /** The airline's colour on the fin, so a busy apron reads by carrier. */
  tail(f: Flight, x: number, y: number, zLift: number, scale: number) {
    const g = this.ctx; const z = this.cam.zoom;
    const [sx, sy0] = this.P(x, y); const sy = sy0 - zLift * z * 0.4;
    const L = f.ac.length * scale, S = f.ac.span * scale; const k = Math.max(z, 7 / L);
    g.save(); g.translate(sx, sy); g.scale(k, k * this.yScale); g.rotate(f.ang);
    g.fillStyle = f.airline.color; g.beginPath();
    g.moveTo(-L * 0.36, 0); g.lineTo(-L * 0.47, -S * 0.17); g.lineTo(-L * 0.5, -S * 0.17); g.lineTo(-L * 0.45, 0); g.lineTo(-L * 0.5, S * 0.17); g.lineTo(-L * 0.47, S * 0.17); g.closePath(); g.fill();
    g.fillRect(-L * 0.47, -L * 0.012, L * 0.2, L * 0.024);
    g.restore();
  }
  /** Turnaround: bag carts aft, a catering truck forward, fuel under the wing, the pushback tug at the nose. */
  turnaround(f: Flight) {
    const g = this.ctx; const z = this.cam.zoom; const L = f.ac.length, S = f.ac.span;
    const dv = { x: Math.cos(f.ang), y: Math.sin(f.ang) }; const left = { x: dv.y, y: -dv.x }; const r = f.cls === 3 ? 3.6 : 2;
    const veh = (fx: number, fl: number, l: number, w: number, c: string) => {
      const p = add(add({ x: f.x, y: f.y }, mul(dv, fx)), mul(left, fl)); const [x, y] = this.P(p.x, p.y);
      g.save(); g.translate(x, y); g.scale(1, this.yScale); g.rotate(f.ang); g.fillStyle = c; g.fillRect(-l * z / 2, -w * z / 2, l * z, w * z); g.restore();
    };
    veh(L / 2 + 5, 0, 4.5, 2.2, '#B8962E');
    for (let k = 0; k < 3; k++) veh(-L * 0.22 - k * 4.2, -(r + 5), 3.4, 1.8, '#7C725F');
    veh(L * 0.32, r + 5, 7, 2.5, '#9C9483');
    veh(-L * 0.05, S * 0.3, 9, 2.6, '#B08A3A');
  }

  drawLinks(sim: Sim) {
    const g = this.ctx; const z = this.cam.zoom;
    for (const l of sim.d.links) {
      g.setLineDash([6, 5]);
      this.line(l.a, l.b, 0, PAL.bad, 0, 'round', 1.5);
      g.setLineDash([]);
      for (const p of [l.a, l.b]) { const [x, y] = this.P(p.x, p.y); g.fillStyle = PAL.bad; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
      if (z > 0.2) this.label(l.text.toUpperCase(), { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 }, 0, 9, '#FFF6EA', { weight: 700, spacing: 1, bg: PAL.bad });
    }
  }

  drawLights(sim: Sim, n: number) {
    const g = this.ctx; const z = this.cam.zoom;
    g.save(); g.globalAlpha = n;
    g.fillStyle = '#F4E7C0';
    for (const r of sim.d.runways) {
      const step = z > 0.4 ? 60 : 180;
      for (let s = 0; s <= r.length; s += step) for (const side of [-1, 1]) {
        const p = add(add(r.rw.a, mul(r.dir, s)), mul(r.normal, side * (r.width / 2 + 3)));
        const [x, y] = this.P(p.x, p.y); g.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    g.fillStyle = '#B9D3A8';
    for (const t of sim.d.wayPieces) if (t.kind === 'taxi') {
      const L = dist(t.a, t.b); const step = z > 0.4 ? 50 : 150; const d = norm(sub(t.b, t.a));
      for (let s = 0; s <= L; s += step) { const p = add(t.a, mul(d, s)); const [x, y] = this.P(p.x, p.y); g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4); }
    }
    g.fillStyle = '#F2D9A6';
    for (const t of sim.world.ways) if (t.kind === 'road') {
      const pts = wayPts(t); const L = polyLen(pts); const step = z > 0.4 ? 40 : 120;
      for (let s = 0; s <= L; s += step) { const p = along(pts, s).p; const [x, y] = this.P(p.x, p.y); g.fillRect(x - 0.6, y - 0.6, 1.2, 1.2); }
    }
    g.strokeStyle = 'rgba(244,205,140,0.8)'; g.lineWidth = 1.5;
    const tilted = this.tilt > 0.02;
    for (const zn of sim.d.zones) if (ZONES[zn.type].terminal && zn.level <= this.level) { this.path(this.rectPts(zn), tilted ? LEVELS[zn.level].z1 : 0); g.stroke(); }
    g.restore();
  }

  /** v0.19: the grips of the selected shape: square on an edge, round where an end swings or a hub turns. */
  drawGrips(sim: Sim) {
    // v0.46: a selected way's handles (v0.52: in 3D too, on the ground), drawn last so the airfield does not cover them: a taxiway's ends stay put, but
    // it and a sidewalk bend by their middle as a road does
    const sw = this.selected?.kind === 'way' ? sim.world.ways.find(q => q.id === this.selected!.id) : undefined;
    if (sw && !this.ghost) for (const [p, mid] of [...(sw.kind !== 'taxi' ? [[sw.a, false], [sw.b, false]] as const : []), [wayMid(sw), true] as const] as const) {
      const g = this.ctx; const [x, y] = this.P(p.x, p.y);
      g.fillStyle = mid ? PAL.select : '#FBF8F1'; g.strokeStyle = PAL.select; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, mid ? 6 : 5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    // v0.35: a selected cut-out: its outline, and a square grip on each corner
    if (this.selected?.kind === 'cut' && !this.mode3d) {
      const k = sim.world.cuts?.find(q => q.id === this.selected!.id); if (!k || this.lod === 'airfield' || (this.lod === 'terminal' && this.level !== k.level)) return;
      const g = this.ctx; const top = this.tilt > 0.02 ? LEVELS[k.level].z1 : 0;
      g.setLineDash([6, 4]); g.strokeStyle = PAL.select; g.lineWidth = 2; this.path(k.pts, top); g.stroke(); g.setLineDash([]);
      k.pts.forEach((p, i) => { const [x, y] = this.P(p.x, p.y, top); const r = this.gripHot === `v${i}` ? 7 : 5.5; g.fillStyle = this.gripHot === `v${i}` ? PAL.select : '#FBF8F1'; g.strokeStyle = PAL.select; g.lineWidth = 2; g.beginPath(); g.rect(x - r, y - r, 2 * r, 2 * r); g.fill(); g.stroke(); });
      return;
    }
    if (this.selected?.kind !== 'zone') return;
    const zn = sim.world.zones.find(q => q.id === this.selected!.id); if (!zn || zn.auto) return;
    const g = this.ctx; const top = this.mode3d ? roofTop(zn) : this.tilt > 0.02 ? LEVELS[zn.level].z1 : 0;
    // (v0.43: in 3D the grips stand on the roof of the building's level, round its outline there, which follows a drag
    //  at once while the model itself catches up a few times a second)
    if (this.mode3d && zonePts(zn).every(p => !isNaN(this.P(p.x, p.y, top)[0]))) { g.setLineDash([6, 4]); g.strokeStyle = PAL.select; g.lineWidth = 2; this.path(zonePts(zn), top); g.closePath(); g.stroke(); g.setLineDash([]); }
    for (const gr of gripsFor(zn)) {
      const [x, y] = this.P(gr.p.x, gr.p.y, top); if (isNaN(x)) continue;   // (v0.43: behind the camera)
      const hot = this.gripHot === gr.grip; const r = hot ? 7 : 5.5;
      // the bend grip is filled, like the one on a road
      g.fillStyle = hot || gr.grip === 'm' ? PAL.select : '#FBF8F1'; g.strokeStyle = gr.grip === 'm' ? '#FBF8F1' : PAL.select; g.lineWidth = 2;
      // v0.29: the turn handle, off the end of a hall or security block on a short stalk, with a turning arrow round it
      if (gr.grip === 't') {
        const c = centreOf(zn); const [cx, cy] = this.P(c.x, c.y, top); const ux = (x - cx) / (Math.hypot(x - cx, y - cy) || 1), uy = (y - cy) / (Math.hypot(x - cx, y - cy) || 1);
        g.strokeStyle = PAL.select; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - ux * 16, y - uy * 16); g.lineTo(x - ux * r, y - uy * r); g.stroke();
        g.beginPath(); g.arc(x, y, r + 4, -0.6, 1.9); g.stroke();
      }
      g.fillStyle = hot || gr.grip === 'm' ? PAL.select : '#FBF8F1'; g.strokeStyle = gr.grip === 'm' ? '#FBF8F1' : PAL.select; g.lineWidth = 2;
      g.beginPath();
      if (gr.grip === 'a' || gr.grip === 'b' || gr.grip === 'r' || gr.grip === 'm' || gr.grip === 't') g.arc(x, y, r, 0, Math.PI * 2);
      // a diamond on an end's corner: that end's width
      else if (gr.grip === 'ta' || gr.grip === 'tb') { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); } else g.rect(x - r, y - r, 2 * r, 2 * r);
      g.fill(); g.stroke();
    }
  }

  drawGhost() {
    const g = this.ctx; const gh = this.ghost;
    if (this.cursor && !gh) this.snapRing(this.cursor, true);
    if (!gh) return;
    const col = gh.ok ? PAL.select : PAL.bad;
    const top = this.tilt > 0.02 ? LEVELS[this.level].z1 : 0;
    if (gh.kind === 'zone' && gh.rect) {
      this.poly(this.rectPts(gh.rect), gh.ok ? 'rgba(47,93,124,0.16)' : 'rgba(176,71,43,0.18)', top);
      g.strokeStyle = col; g.lineWidth = 1.5; g.setLineDash([5, 4]); this.path(this.rectPts(gh.rect), top); g.stroke(); g.setLineDash([]);
      for (const q of gh.parts ?? []) { this.poly(this.rectPts(q), gh.ok ? 'rgba(47,93,124,0.28)' : 'rgba(176,71,43,0.25)', top); g.strokeStyle = col; g.lineWidth = 1; this.path(this.rectPts(q), top); g.stroke(); }
    } else if (gh.kind === 'runway' && gh.a && gh.b) {
      const w = runwayWidth(dist(gh.a, gh.b));
      this.line(gh.a, gh.b, w, gh.ok ? 'rgba(40,36,30,0.55)' : 'rgba(176,71,43,0.55)');
      g.setLineDash([5, 4]);
      const n = norm({ x: -(gh.b.y - gh.a.y), y: gh.b.x - gh.a.x });
      for (const s of [-1, 1]) this.line(add(gh.a, mul(n, s * TUNE.runwayClear)), add(gh.b, mul(n, s * TUNE.runwayClear)), 0.8, col);
      g.setLineDash([]);
      this.ghostExtras(gh);
    } else if (gh.kind === 'way' && gh.a && gh.b && gh.way) {
      const w = wayWidth(gh.way.kind, gh.way.cls, gh.way.lanes);
      const fill = gh.way.kind === 'taxi' ? PAL.pave : gh.way.kind === 'road' ? PAL.road : PAL.walk;
      g.globalAlpha = 0.85;
      const pts = wayPts({ a: gh.a, b: gh.b, c: gh.c });
      this.pline(pts, w + 2, gh.ok ? PAL.select : PAL.bad, 'round', 3);
      this.pline(pts, w, fill, 'round', 1.5);
      g.globalAlpha = 1;
      if (gh.c) { g.setLineDash([3, 4]); this.pline([gh.a, gh.c, gh.b], 0, 'rgba(47,93,124,0.5)', 'butt', 1); g.setLineDash([]); }
      this.ghostExtras(gh);
      this.snapRing(gh.a, !!gh.snapA); this.snapRing(gh.b, !!gh.snapB);
    } else if (gh.kind === 'round' && gh.a && gh.r) {
      g.globalAlpha = 0.85;
      this.disc(gh.a, gh.r + 1, gh.ok ? PAL.select : PAL.bad); this.disc(gh.a, gh.r, PAL.road); this.disc(gh.a, gh.r * 0.45, '#B5BD92');
      g.globalAlpha = 1;
      this.snapRing(gh.a, !!gh.snapA);
    }
  }

  ghostExtras(gh: Ghost) {
    for (const x of gh.extras ?? []) {
      this.ctx.globalAlpha = 0.85;
      this.line(x.a, x.b, wayWidth('taxi', x.cls, 0) + 2, PAL.select, 0, 'round', 3);
      this.line(x.a, x.b, wayWidth('taxi', x.cls, 0), PAL.pave, 0, 'round', 1.5);
      this.ctx.globalAlpha = 1;
    }
  }

  snapRing(p: Pt, snapped: boolean) {
    const g = this.ctx; const [x, y] = this.P(p.x, p.y);
    g.strokeStyle = snapped ? PAL.select : 'rgba(40,36,30,0.5)'; g.lineWidth = snapped ? 2 : 1;
    g.beginPath(); g.arc(x, y, snapped ? 6 : 4, 0, Math.PI * 2); g.stroke();
    if (snapped) { g.fillStyle = PAL.select; g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill(); }
  }
}

const rectsTouch = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const hash2 = (a: number, b: number) => { const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return h - Math.floor(h); };
const pointInLake = (x: number, y: number) => { const L = SITE.lake; let c = false; for (let i = 0, j = L.length - 1; i < L.length; j = i++) if ((L[i].y > y) !== (L[j].y > y) && x < ((L[j].x - L[i].x) * (y - L[i].y)) / (L[j].y - L[i].y) + L[i].x) c = !c; return c; };
