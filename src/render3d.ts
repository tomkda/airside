// 3D view: the same sim, seen in perspective with an orbiting camera. Reads sim state, never writes it.
// World plan coordinates (x, y) map to three.js (x, up, y); heights are real metres (LEVELS z0 / z1).
//
// v0.9 detail pass. The look is a presentation model: warm white roofs, glazed facades with mullions, painted
// runway and apron markings, model trees, a control tower, jet bridges that dock, turnaround vehicles, parked cars,
// curb canopies, and a night that lights up (glazing, runway and taxiway lights, apron floodlights, street lamps).
//
// The static scene is rebuilt only when the layout, the level of detail or the selection changes; aircraft,
// bridges, vehicles, cars and people are instanced and move every frame. New buildings rise into place.
import { USES, TOWER, GREAT, ROOFS, roofRise, CANOPY, canopyOf } from './config';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Pt, Rect, dist, sub, norm, add, mul, lerpPt, polyLen, sliceLine, offsetLine, segDist } from './geom';
import { STYLES, Style, PAL, SITE, ZONES, LEVELS, ZoneType, FRONTAGE, CLASSES, GROWTH, TUNE, FOOT , HIGHWAY, ESC } from './config';
import type { Sim, Flight } from './sim';
import type { Renderer } from './render';
import { wayWidth, runwayWidth, siteOf, Zone, Site, styleOfZone, roofTop } from './world';
import { scenery } from './scenery';
import { roadPlan } from './roads';
import { carPoses, CAR_COLS } from './traffic';
import { inZone, turn, centreOf, shaped, hallPts, barPieces, zonePts , heart, frameOf, toWorld, toLocal } from './shapes';
import { aircraftGeo, treeGeo, towerGeo, poleGeo, glowTexture, textTexture, skyTexture, PlaneGeo } from './models3d';
import { shopOpen, openCount } from './hours';
import { rideSpot, seating, galleries } from './seating';
import { hubRoof, shellRoof, SKIN, LANTERN, HubRoof, ShellRoof } from './roofs';
import { bandsOf } from './shell';
import { lotPlan, loungePlan, corePlan, spinePlan, walkwayPlan, gridOf, treesOf, TREES, towerPlate, Furn, bankPlan } from './fitout';

const UP = 0.05;   // lift flat things a little off the ground so they don't flicker
/** v0.98: the flat layers (strip, taxiway, road, runway, their markings) are stacked centimetres apart; drawn, the
 *  stack is twice as tall, so each stands clear of the one below from any distance. Anything a metre up is left alone. */
const lay = (z: number) => (z < 1 ? z * 2 : z) + UP;
const ROOF = '#F1ECE2', PLINTH = '#8C8576', MULLION = '#E4DDCF';
const ROOF0 = ROOF, PLINTH0 = PLINTH;
const GLASS: Record<ZoneType, string> = {
  checkin: '#B6C3C4', security: '#AEB9BA', concourse: '#BBC8C9', claim: '#B1BDBE', curb: '#A49E92', parking: '#C9BEA8',
  passport: '#B3BFC6', rideshare: '#A7A39A', rental: '#B9C2BE', bus: '#B9C2BE', hotel: '#AFC0CC', train: '#BFCBCB',
};
const MOD_COL: Record<ZoneType, string> = {
  checkin: '#CDBFA6', security: '#BDB29E', concourse: '#D4CBB8', claim: '#C3B9A6', curb: '#A49E92', parking: '#C9BEA8',
  passport: '#C6BCA8', rideshare: '#A7A39A', rental: '#C9BEA8', bus: '#C9BEA8', hotel: '#D4CBB8', train: '#D4CBB8',
};
/** v1.02: floors and furniture of a furnished room in the model. */
const FLOOR3: Record<string, string> = { shop: '#E6DFD0', food: '#EBD6B6', lounge: '#D3DCE0' };
const FURN3 = ['#F1ECE0', '#B9AD98', '#8E7C5E', '#7F9A6B', '#6F8494', '#B9AD98', '#BFD6E0', '#D8D0C0', '#FBF8F1'];
function furnBox(f: Furn, z: number): Box {
  if (f.t === 'disc') { const r = f.r ?? 0.3; return { x: f.pts[0].x - r, y: f.pts[0].y - r, w: 2 * r, h: 2 * r, z0: z, z1: z + f.h, c: FURN3[f.c], plain: true }; }
  const a = f.pts[0], b = f.pts[1]; const w = Math.hypot(b.x - a.x, b.y - a.y); const rot = Math.atan2(b.y - a.y, b.x - a.x);
  if (f.t === 'line') { const t = f.w ?? 0.2; const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; return { x: cx - w / 2, y: cy - t / 2, w, h: t, z0: z, z1: z + Math.max(0.05, f.h), c: FURN3[f.c], rot, plain: true }; }
  const e = f.pts[3]; const h = Math.hypot(e.x - a.x, e.y - a.y); const cx = (f.pts[0].x + f.pts[1].x + f.pts[2].x + f.pts[3].x) / 4, cy = (f.pts[0].y + f.pts[1].y + f.pts[2].y + f.pts[3].y) / 4;
  return { x: cx - w / 2, y: cy - h / 2, w, h, z0: z, z1: z + f.h, c: FURN3[f.c], rot, plain: true };
}
const LOT_COL: Record<string, string> = { shop: '#6E6252', food: '#B07A3E', lounge: '#4D7390' };
const ITEM_H: Record<string, number> = { counter: 1.1, xray: 1.6, body: 2.2, divest: 0.9, recompose: 0.9, kiosk: 1.4, wc: 3, office: 3, table: 0.75, belt: 0.5, carousel: 0.6, seat: 0.85 };
// v0.82: with the roof off, the fit-out in its materials (oak counters, steel lanes and trays, dark belts, upholstered
// seats, plastered cores) on pale floors, as a presentation model with its lid lifted
const ITEM_COL: Record<string, string> = { counter: '#C7A26B', xray: '#77848C', body: '#9AA8B0', divest: '#C3C8CA', recompose: '#C3C8CA', kiosk: '#3F6E8C', wc: '#D9D2C2', office: '#D9D2C2', table: '#C3C8CA', belt: '#3B3936', carousel: '#3B3936', seat: '#4F6B82' };
const FLOOR_COL: Partial<Record<ZoneType, string>> = { checkin: '#D6CCB6', security: '#D2CAB8', concourse: '#CFC4AC', claim: '#D0C8B4', passport: '#D2CAB8' };   // (v1.33: the floor rooms and equipment stand on; the walk is laid lighter over it)
const YELLOW = '#D6A43C', WHITE = '#F0ECE2';
const RISE_MS = 1400;

/** v0.43: how often, at most, the 3D model is rebuilt while a building is being reshaped by a grip (ms). A rebuild takes
 *  some tens of milliseconds on the sample, so a few times a second keeps the drag itself smooth. */
const LIVE_3D_MS = 180;
export class Renderer3D {
  canvas: HTMLCanvasElement;
  gl: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  private stat = new THREE.Group();
  private ghostG = new THREE.Group();
  private riseG = new THREE.Group();
  private key = '';
  private dRef: unknown = null; private dGen = 0; private builtAt = 0;
  private sun: THREE.DirectionalLight; private hemi: THREE.HemisphereLight;
  private skyDay: THREE.Texture; private skyNight: THREE.Texture;
  // shared materials whose look follows the time of day
  private glassMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#F4C46A', emissiveIntensity: 0 });
  private cityMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#E8B868', emissiveIntensity: 0 });
  private lightMats: THREE.PointsMaterial[] = [];      // moving lights (headlights, beacons): live for the session
  private statLights: THREE.PointsMaterial[] = [];     // fixed lights: rebuilt with the static scene
  private poolMat: THREE.MeshBasicMaterial;
  // moving things
  private planeGeos: PlaneGeo[];
  private planes: { body: THREE.InstancedMesh; fin: THREE.InstancedMesh; eng: THREE.InstancedMesh }[];
  private bridges: THREE.InstancedMesh; private drums: THREE.InstancedMesh;
  private gse: THREE.InstancedMesh;
  private cars: THREE.InstancedMesh; private cabs: THREE.InstancedMesh;
  private parked: THREE.InstancedMesh; private parkedKey = '';
  private people: THREE.InstancedMesh;
  private heads: THREE.Points; private headPos = new Float32Array(3000 * 3);
  private beacons: THREE.Points; private beaconPos = new Float32Array(400 * 3);
  // construction: zones appear by rising out of the ground
  private born = new Map<number, number>(); private known: Set<number> | null = null;
  private tmp = new THREE.Object3D();
  private ray = new THREE.Raycaster();
  private col = new THREE.Color();

  constructor(private ren: Renderer) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view3d';
    ren.canvas.parentElement!.insertBefore(this.canvas, ren.canvas);
    // (v0.98: a logarithmic depth buffer. The model is kilometres across and its pavements lie centimetres apart; with
    //  the ordinary buffer, strips, runways and the ground flickered through each other from any distance.)
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true });
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(38, 1, 2, 60000);
    // the 2D canvas stays on top and transparent, so the UI keeps one set of pointer handlers
    this.controls = new OrbitControls(this.camera, ren.canvas);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.48; this.controls.minDistance = 25; this.controls.maxDistance = 16000;
    this.controls.screenSpacePanning = false;

    this.skyDay = skyTexture('#CFDCE0', '#EFE6D3'); this.skyNight = skyTexture('#11152A', '#3A3B52');
    this.scene.background = this.skyDay;
    this.scene.fog = new THREE.Fog('#EFE6D3', 7000, 24000);
    this.hemi = new THREE.HemisphereLight('#F4EEE2', '#8C8270', 0.85);
    this.sun = new THREE.DirectionalLight('#FFEBCB', 1.9);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.4;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.stat, this.ghostG, this.riseG);
    this.poolMat = new THREE.MeshBasicMaterial({ map: glowTexture('#FFD58A'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });

    const lam = (c: string, side: THREE.Side = THREE.FrontSide) => new THREE.MeshLambertMaterial({ color: c, side });
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number, colors = false) => {
      const x = new THREE.InstancedMesh(g, m, n); x.castShadow = true; x.receiveShadow = true; x.count = 0; x.frustumCulled = false;
      if (colors) x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      this.scene.add(x); return x;
    };
    this.planeGeos = CLASSES.map(c => aircraftGeo(c.cls));
    this.planes = this.planeGeos.map(pg => ({
      body: inst(pg.body, lam('#F5F2EB', THREE.DoubleSide), 160),
      fin: inst(pg.fin, lam('#ffffff', THREE.DoubleSide), 160, true),
      eng: inst(pg.engines, lam('#9A9C9E', THREE.DoubleSide), 160),
    }));
    this.bridges = inst(new THREE.BoxGeometry(1, 1, 1), lam('#DCD5C6'), 400);
    this.drums = inst(new THREE.CylinderGeometry(1, 1, 1, 10), lam('#BDB4A3'), 800);
    this.gse = inst(new THREE.BoxGeometry(1, 1, 1), lam('#ffffff'), 2400, true);
    this.cars = inst(new THREE.BoxGeometry(4.5, 0.9, 1.85), lam('#ffffff'), 3000, true);
    this.cabs = inst(new THREE.BoxGeometry(2.4, 0.6, 1.6), lam('#2C2A27'), 3000);
    this.parked = inst(new THREE.BoxGeometry(4.4, 1.4, 1.8), lam('#ffffff'), 8000, true);
    const person = new THREE.CylinderGeometry(0.26, 0.3, 1.25, 6); person.translate(0, 0.62, 0);
    const head = new THREE.SphereGeometry(0.2, 6, 4); head.translate(0, 1.5, 0);
    this.people = inst(mergeTwo(person, head), lam('#ffffff'), 8000, true);
    this.heads = this.points(this.headPos, '#FFF2C8', 2.2); this.heads.geometry.setDrawRange(0, 0);
    this.beacons = this.points(this.beaconPos, '#FF5A3C', 3); this.beacons.geometry.setDrawRange(0, 0);
    this.resize();
  }

  private points(pos: Float32Array, color: string, size: number) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color, size, map: glowTexture(color), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.lightMats.push(m);
    const p = new THREE.Points(g, m); p.frustumCulled = false; this.scene.add(p); return p;
  }

  resize() {
    const r = this.ren.canvas.getBoundingClientRect();
    this.gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.gl.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / Math.max(1, r.height); this.camera.updateProjectionMatrix();
  }

  /** Enter 3D looking at what the plan view was showing, from the south-west at about 50°. */
  enterFrom(cx: number, cy: number, zoom: number) {
    const span = this.ren.H / Math.max(0.05, zoom);
    const d = span / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) * 0.9;
    this.controls.target.set(cx, 0, cy);
    this.camera.position.set(cx - d * 0.35, d * 0.75, cy + d * 0.6);
    this.controls.update();
  }
  /** v1.29: carry the camera with a point (a pinned passenger): the target goes to it and the eye keeps its offset. */
  follow(x: number, y: number, z: number) {
    const t = this.controls.target; const dx = x - t.x, dy = z - t.y, dz = y - t.z;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 1e-4) return;
    t.set(x, z, y); this.camera.position.x += dx; this.camera.position.y += dy; this.camera.position.z += dz; this.controls.update();
  }
  /** Back to plan: the 2D camera centres where the orbit target is, at a matching scale. */
  planCamera() {
    const t = this.controls.target; const d = this.camera.position.distanceTo(t);
    const zoom = this.ren.H / (2 * d * Math.tan((this.camera.fov * Math.PI) / 360)) * 0.9;
    return { x: t.x, y: t.z, zoom: Math.min(8, Math.max(0.06, zoom)) };
  }
  frame(st: Rect) {
    const c = { x: st.x + st.w / 2, y: st.y + st.h / 2 };
    const d = Math.max(st.w, st.h) * 1.3 + 150;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.set(c.x, 0, c.y);
    this.camera.position.set(c.x + dir.x * d, Math.max(80, dir.y * d), c.y + dir.z * d);
    this.controls.update();
  }

  /** v0.43: the point on the horizontal plane at height z under a screen point, or null if the ray misses it (above
   *  the horizon, or the camera below that height). */
  hit(sx: number, sy: number, z = 0): Pt | null {
    const r = this.ren.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((sx / r.width) * 2 - 1, -(sy / r.height) * 2 + 1), this.camera);
    const q = new THREE.Vector3();
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -z), q) ? { x: q.x, y: q.z } : null;
  }
  /** Screen point to a point on the horizontal plane at height z (metres). */
  toWorld(sx: number, sy: number, z = 0): Pt {
    const r = this.ren.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((sx / r.width) * 2 - 1, -(sy / r.height) * 2 + 1), this.camera);
    const hit = new THREE.Vector3();
    if (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -z), hit)) return { x: hit.x, y: hit.z };
    return { x: this.controls.target.x, y: this.controls.target.z };
  }
  project(x: number, y: number, z = 0): [number, number] {
    const v = new THREE.Vector3(x, z, y).project(this.camera);
    // (v0.43: a point behind the camera has no place on the screen: it would come out mirrored)
    if (v.z > 1) return [NaN, NaN];
    return [(v.x + 1) / 2 * this.ren.W, (1 - v.y) / 2 * this.ren.H];
  }

  // ------------------------------------------------------------ frame
  draw(sim: Sim, night: number) {
    this.controls.update();
    const now = performance.now();
    if (sim.d !== this.dRef) { this.dRef = sim.d; this.dGen++; if (!this.ren.liveEdit) this.noteBirths(sim, now); }   // (v0.51: a draft is not built yet: it does not rise)
    const rising = [...this.born.entries()].filter(([, t]) => now - t < RISE_MS).map(([id]) => id);
    const key = [this.dGen, this.ren.lod, this.ren.focus, this.ren.level, JSON.stringify(this.ren.selected), this.ren.commerce, sim.world.sites?.length, rising.join(','), this.ren.lod === 'terminal' ? openCount(sim) : 0].join('|');   // (v1.13: and when a shutter moves)
    // (v0.43: while a grip is dragged the layout changes every frame; the model follows at most every LIVE_3D_MS, and at
    //  once when the drag ends)
    if (key !== this.key && (!this.ren.liveEdit || now - this.builtAt >= LIVE_3D_MS)) { this.key = key; this.buildStatic(sim, new Set(rising)); this.builtAt = now; }
    this.drawRising(sim, rising, now);
    this.drawMoving(sim, night, now);
    this.drawParked(sim);
    this.drawGhost();
    // daylight: the sun follows the view so shadows stay crisp where you look
    const t = this.controls.target; const span = Math.min(2500, Math.max(250, this.camera.position.distanceTo(t)));
    this.sun.position.set(t.x - span * 0.6, span * 1.1, t.z + span * 0.45); this.sun.target.position.copy(t);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 1; sc.far = span * 4; sc.updateProjectionMatrix();
    this.sun.intensity = 1.9 * (1 - 0.85 * night); this.hemi.intensity = 0.85 * (1 - 0.55 * night);
    this.hemi.color.set(night > 0.5 ? '#8E97C2' : '#F7F2E8');
    this.scene.background = night > 0.5 ? this.skyNight : this.skyDay;
    (this.scene.fog as THREE.Fog).color.set('#EFE6D3').lerp(this.col.set('#3A3B52'), night);
    { const w = this.ren.weather; const fog = this.scene.fog as THREE.Fog; fog.near = w === 'fog' ? 120 : w === 'clear' ? 7000 : 1500; fog.far = w === 'fog' ? 1700 : w === 'clear' ? 24000 : 9000; if (w !== 'clear') fog.color.lerp(this.col.set(night > 0.5 ? '#4A4C5E' : '#D9D8D2'), 0.7); }
    this.glassMat.emissiveIntensity = 0.05 + 0.85 * night; this.cityMat.emissiveIntensity = 0.55 * night;
    for (const m of [...this.lightMats, ...this.statLights]) m.opacity = Math.min(1, night * 1.4);
    this.poolMat.opacity = 0.55 * night;
    this.gl.render(this.scene, this.camera);
  }

  /** Remember when each zone first appeared, so it can rise into place. Nothing rises on first load. */
  private noteBirths(sim: Sim, now: number) {
    const ids = new Set(sim.d.zones.filter(z => ZONES[z.type].terminal).map(z => z.id));
    if (this.known) for (const id of ids) if (!this.known.has(id)) this.born.set(id, now);
    for (const id of [...this.born.keys()]) if (!ids.has(id)) this.born.delete(id);
    this.known = ids;
  }

  // ------------------------------------------------------------ static scene
  private buildStatic(sim: Sim, rising: Set<number>) {
    for (const o of [...this.stat.children]) { this.stat.remove(o); dispose(o, [this.glassMat, this.cityMat, this.poolMat, ...this.lightMats]); }
    this.statLights = [];
    const d = sim.d; const lod = this.ren.lod; const focus = this.ren.focus;
    const add3 = (m: THREE.Object3D) => { this.stat.add(m); return m; };
    const sc = scenery(sim.world, d);

    // ---- ground: the open country, the airport's graded land, runway strips, the lake, the city
    // v0.94: the site is a model on a baseboard. The board is the site and a rim round it, `BOARD.thick` deep: four
    // courses like the edge of plywood under a top sheet, standing on a table that runs off into the haze. On the south rim, as on a
    // presentation model: the airport's name, a north point and a scale bar of one kilometre.
    const bw = SITE.width + 2 * BOARD.rim, bh = SITE.height + 2 * BOARD.rim;
    // (the ground is the top face of the board's top sheet, not a plane of its own laid on it: seen from kilometres
    //  off, two faces a hand's breadth apart flicker)
    const ground = new THREE.Mesh(new THREE.BoxGeometry(bw, BOARD.sheet, bh), new THREE.MeshLambertMaterial({ color: '#D9CDAE' }));
    ground.position.set(SITE.width / 2, -BOARD.sheet / 2, SITE.height / 2); ground.receiveShadow = true; add3(ground);
    const table = new THREE.Mesh(new THREE.PlaneGeometry(SITE.width * 16, SITE.width * 16), new THREE.MeshLambertMaterial({ color: '#DAD4C6' }));
    table.rotation.x = -Math.PI / 2; table.position.set(SITE.width / 2, -BOARD.thick, SITE.height / 2); table.receiveShadow = true; add3(table);
    const course = (BOARD.thick - BOARD.sheet) / 4;
    add3(instancedBoxes([0, 1, 2, 3].map((i): Box => ({ x: -BOARD.rim, y: -BOARD.rim, w: bw, h: bh, z0: -BOARD.thick + i * course, z1: -BOARD.thick + (i + 1) * course, c: i % 2 ? '#C9B992' : '#B5A47E' })), true));
    add3(lineLoop([{ x: 0, y: 0 }, { x: SITE.width, y: 0 }, { x: SITE.width, y: SITE.height }, { x: 0, y: SITE.height }], 0.05, '#A99C7C'));
    { const ink = '#6E6249'; const zc = SITE.height + BOARD.rim / 2;
      const label = (txt: string, x: number, h: number, cw: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry((h * cw) / 160, h), new THREE.MeshBasicMaterial({ map: textTexture(txt, cw, 160, 112, ink, 'left'), transparent: true, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.set(x + (h * cw) / 320, 0.08, zc); m.renderOrder = 2; add3(m); };
      label(`${SITE.code}   ${SITE.name.toUpperCase()}`, 120, 150, 2048);
      // the scale bar: a kilometre in quarters, and the north point beside it (north is up the board: -y in plan)
      const x0 = SITE.width - 1500; for (let i = 0; i < 4; i++) add3(flatRect({ x: x0 + i * 250, y: zc - 14, w: 250, h: 28 }, 0.02, i % 2 ? '#E9E1CB' : ink));
      add3(lineLoop([{ x: x0, y: zc - 14 }, { x: x0 + 1000, y: zc - 14 }, { x: x0 + 1000, y: zc + 14 }, { x: x0, y: zc + 14 }], 0.07, ink));
      label('1 KM', x0 + 1040, 90, 512);
      const nx = x0 - 220; add3(flatShape([{ x: nx, y: zc - 95 }, { x: nx - 46, y: zc + 80 }, { x: nx, y: zc + 44 }, { x: nx + 46, y: zc + 80 }], 0.06, ink)); }
    add3(flatRect(SITE.buildable, 0.01, '#D6CBAD'));
    add3(flatShape(SITE.lake, 0.03, '#C9CDC4'));
    add3(lineLoop(SITE.lake, 0.06, '#AFB2A6'));
    const blocks: Box[] = [];
    for (let x = SITE.cityX; x < SITE.width; x += 150) for (let y = 300; y < SITE.height - 200; y += 150) {
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; const r = h - Math.floor(h);
      if (r < 0.18) continue;
      const w = 114 * (0.7 + 0.3 * r), H = 8 + r * r * 60;
      blocks.push({ x: x + 18, y: y + 18, w, h: 114, z0: 0, z1: H, c: r > 0.7 ? '#D2C6AC' : '#DDD2BA' });
    }
    add3(instancedBoxes(blocks, true, this.cityMat));
    const strips: Strip[] = [];
    for (const r of d.runways) strips.push({ a: r.rw.a, b: r.rw.b, w: r.width + 300, z: 0.02, c: '#E7DEC6' });   // graded strip

    // ---- pavements
    for (const r of d.runways) strips.push({ a: sub(r.rw.a, mul(r.dir, 60)), b: add(r.rw.b, mul(r.dir, 60)), w: r.width + 8, z: 0.13, c: '#B7AC95' }, { a: r.rw.a, b: r.rw.b, w: r.width, z: 0.15, c: '#3A3631' });
    // (v0.46: a chord of a curve runs on half a metre past each end, so the joints have no notches)
    // (v0.69: a sidewalk is laid on the ground only where it is not a footbridge)
    const gw = d.groundWalks.map(q => ({ id: q.ref, kind: 'walk' as const, a: q.a, b: q.b, cls: 0, lanes: 0, chord: true }));
    for (const w of [...d.wayPieces.filter(q => q.kind !== 'walk'), ...gw]) if (w.kind !== 'road') { const e = w.chord ? mul(norm(sub(w.b, w.a)), 0.6) : { x: 0, y: 0 }; strips.push({ a: sub(w.a, e), b: add(w.b, e), w: wayWidth(w.kind, w.cls, w.lanes), z: w.kind === 'taxi' ? 0.1 : 0.14, c: w.kind === 'taxi' ? '#BDB29C' : '#EFE8DA' }); }
    for (const x of d.airExtra) strips.push({ a: x.a, b: x.b, w: wayWidth('taxi', x.cls, 0), z: 0.1, c: '#BDB29C' });
    // roads (roads.ts): each one a smooth path, with junction curves and highway slip ramps so every corner has a curved kerb
    const RP = roadPlan(d);
    const chords = (pts: Pt[], f: (a: Pt, b: Pt) => void, ext = 0) => { for (let i = 1; i < pts.length; i++) { const dv = norm(sub(pts[i], pts[i - 1])); f(sub(pts[i - 1], mul(dv, ext)), add(pts[i], mul(dv, ext))); } };
    for (const s of RP.paths) if (!s.ramp) chords(s.pts, (a, b) => strips.push({ a, b, w: s.w, z: 0.12, c: '#8E8A83' }), s.pts.length > 2 ? 0.5 : 0);
    const bez = (k: { p1: Pt; c: Pt; p2: Pt }, t: number): Pt => ({ x: (1 - t) * (1 - t) * k.p1.x + 2 * (1 - t) * t * k.c.x + t * t * k.p2.x, y: (1 - t) * (1 - t) * k.p1.y + 2 * (1 - t) * t * k.c.y + t * t * k.p2.y });
    for (const k of [...RP.turns, ...RP.ramps]) for (let i = 0; i < 8; i++) strips.push({ a: bez(k, i / 8 - 0.02), b: bez(k, (i + 1) / 8 + 0.02), w: k.w, z: 0.121, c: '#8E8A83' });
    // roundabouts: the ring, a paved truck apron and a planted island
    for (const r of RP.rounds) {
      const disc = (rad: number, h: number, c: string) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, h, 48), new THREE.MeshLambertMaterial({ color: c })); m.position.set(r.c.x, h / 2, r.c.y); m.receiveShadow = true; add3(m); };
      const inner = r.r - r.w / 2;
      disc(r.r + r.w / 2, 0.122, '#8E8A83'); disc(inner, 0.22, '#C9BFAC'); disc(inner - 2.2, 0.5, '#8A8375'); disc(inner - 2.6, 0.62, '#A9B28A');
    }
    add3(stripMesh(strips));
    const flats: Box[] = [];
    for (const ap of d.aprons) { if (shaped(ap.zone)) add3(flatShape(ap.pts, 0.09, '#CDC4B0')); else flats.push({ ...ap.rect, z0: 0, z1: 0.09, c: '#CDC4B0' }); }
    for (const p of d.pads) add3(flatShape(p, 0.09, '#CDC4B0'));
    for (const z of d.zones) if (z.type === 'parking') flats.push({ ...z, z0: 0, z1: 0.11, c: '#A7A39A' });
    for (const z of d.zones) if (z.type === 'curb' && z.level === 0) flats.push({ ...z, z0: 0, z1: 0.16, c: '#8E8A83' });
    add3(instancedBoxes(flats, false));

    // ---- markings: runways, taxiways, stands, roads, crosswalks, parking bays
    const mk: Strip[] = [];
    const m = (a: Pt, b: Pt, w: number, c: string, z = 0.2) => mk.push({ a, b, w, z, c });
    const dashed = (a: Pt, b: Pt, w: number, c: string, dash: number, gap: number, z = 0.2) => {
      const L = dist(a, b); const dv = norm(sub(b, a));
      for (let s = gap / 2; s < L - dash / 2; s += dash + gap) m(add(a, mul(dv, s)), add(a, mul(dv, Math.min(L, s + dash))), w, c, z);
    };
    for (const r of d.runways) {
      const W = r.width; const n = r.normal, dv = r.dir;
      for (const s of [-1, 1]) m(add(r.rw.a, mul(n, s * (W / 2 - 1.2))), add(r.rw.b, mul(n, s * (W / 2 - 1.2))), 0.9, WHITE);
      dashed(add(r.rw.a, mul(dv, 90)), sub(r.rw.b, mul(dv, 90)), 0.9, WHITE, 30, 20);
      for (const [end, sgn] of [[r.rw.a, 1], [r.rw.b, -1]] as const) {
        const at = (s: number, l: number) => add(add(end, mul(dv, sgn * s)), mul(n, l));
        const bars = W >= 45 ? 12 : 8; const span = W - 6;
        for (let i = 0; i < bars; i++) { const l = -span / 2 + (i + 0.5) * span / bars; if (Math.abs(l) < 2.5) continue; m(at(6, l), at(36, l), 1.8, WHITE); }
        for (const l of [-1, 1]) { m(at(300, l * W * 0.22), at(345, l * W * 0.22), 9, WHITE); }
        for (const s0 of [150, 450, 600]) for (const l of [-1, 1]) for (const k of [0, 1, 2]) { const off = l * (W * 0.2 + k * 2.6); m(at(s0, off), at(s0 + 22, off), 1.6, WHITE); }
      }
      // designators, read as you land: labels[0] at end a, facing along the runway
      for (const [end, sgn, txt] of [[r.rw.a, 1, r.labels[0]], [r.rw.b, -1, r.labels[1]]] as const) {
        const p = add(end, mul(dv, sgn * 62));
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(W * 0.55, 22), 30), new THREE.MeshBasicMaterial({ map: textTexture(txt, 256, 360, 300), transparent: true, depthWrite: false }));
        plane.rotation.order = 'YXZ'; plane.rotation.y = -Math.atan2(dv.y * sgn, dv.x * sgn) - Math.PI / 2; plane.rotation.x = -Math.PI / 2;
        plane.position.set(p.x, 0.25, p.y); add3(plane);
      }
    }
    const taxiLines = (a: Pt, b: Pt, w: number) => { m(a, b, 0.35, YELLOW); const n = perp(a, b); for (const s of [-1, 1]) m(add(a, mul(n, s * (w / 2 - 0.7))), add(b, mul(n, s * (w / 2 - 0.7))), 0.25, YELLOW); };
    for (const w of d.wayPieces) if (w.kind === 'taxi') taxiLines(w.a, w.b, wayWidth('taxi', w.cls, 0));
    for (const x of d.airExtra) m(x.a, x.b, 0.35, YELLOW);
    for (const g of d.gates) {
      const L = CLASSES[g.cls].length; const dv = norm(sub(g.door, g.stand)); const nose = add(g.stand, mul(dv, L / 2));
      m(g.front, add(nose, mul(dv, 2)), 0.35, YELLOW);
      const n = { x: -dv.y, y: dv.x }; m(add(nose, mul(n, -3)), add(nose, mul(n, 3)), 0.6, YELLOW);
      const half = CLASSES[g.cls].gateSpacing / 2 - 1; // stand boundary ticks
      for (const s of [-1, 1]) dashed(add(g.door, mul(n, s * half)), add(add(g.door, mul(n, s * half)), mul(dv, -CLASSES[g.cls].apronDepth * 0.8)), 0.3, '#EDE7D9', 3, 3, 0.18);
    }
    const dashedPath = (pts: Pt[], w: number, c: string, dash: number, gap: number, z = 0.2) => {
      const L = polyLen(pts); for (let u = gap / 2; u < L - dash / 2; u += dash + gap) chords(sliceLine(pts, u, Math.min(L, u + dash)), (a, b) => m(a, b, w, c, z));
    };
    for (const s of RP.paths) {
      if (s.ramp || s.len - s.trimA - s.trimB < 2) continue;
      const mid = sliceLine(s.pts, s.trimA, s.len - s.trimB);
      const solid = (k: number, w: number, c: string) => chords(offsetLine(mid, k), (a, b) => m(a, b, w, c, 0.17), 0.05);
      if (!s.hwy) { solid(s.w / 2 - 0.6, 0.2, WHITE); solid(-(s.w / 2 - 0.6), 0.2, s.ow ? YELLOW : WHITE); }
      if (s.hwy) {   // (v1.01: one carriageway: yellow inside edge, white outside, two lane lines)
        chords(offsetLine(s.pts, HIGHWAY.cEdge[0]), (a, b) => m(a, b, 0.2, YELLOW, 0.17), 0.05); chords(offsetLine(s.pts, HIGHWAY.cEdge[1]), (a, b) => m(a, b, 0.2, WHITE, 0.17), 0.05);
        for (const q of HIGHWAY.cLines) dashedPath(offsetLine(s.pts, q), 0.18, WHITE, 3, 9, 0.17); }
      else if (s.ow) for (const k of s.lanes >= 4 ? [-s.w / 4, 0, s.w / 4] : [0]) dashedPath(offsetLine(mid, k), 0.18, WHITE, 3, 6, 0.17);
      else if (s.lanes >= 4) { solid(-0.25, 0.18, YELLOW); solid(0.25, 0.18, YELLOW); for (const k of [-1, 1]) dashedPath(offsetLine(mid, k * s.w / 4), 0.18, WHITE, 3, 6, 0.17); }
      else dashedPath(mid, 0.18, YELLOW, 3, 6, 0.17);
    }
    // v0.30: the deck's own markings, at the deck's height as it climbs, and its ramp terminals on the ground: the broken
    // line along each speed-change lane, the painted gore with its chevrons, and the arrows in the lane
    for (const dk of [...d.decks, ...d.bridges]) {
      const n = dk.pts.length; const zAt = (i: number) => 0.2 + (LEVELS[1].z0 - 0.2) * dk.zs[i] + 0.04;
      // a line `f` of the way out from the centreline to an edge (inset from it), between two points, at their heights
      const edgePt = (i: number, k: number) => {
        const p0 = dk.pts[Math.max(0, i - 1)], p1 = dk.pts[Math.min(n - 1, i + 1)]; const dv = norm(sub(p1, p0)); return { x: dk.pts[i].x - dv.y * k, y: dk.pts[i].y + dv.x * k };
      };
      const run = (k: (i: number) => number, keep: (i: number) => boolean, w: number, c: string, dash = 0) => {
        let s = 0;
        for (let i = 0; i + 1 < n; i++) {
          const a = edgePt(i, k(i)), b = edgePt(i + 1, k(i + 1)); const L = dist(a, b); const on = keep(i) && keep(i + 1);
          if (on && (!dash || Math.floor(s / dash) % 2 === 0)) mk.push({ a, b, w, z: Math.max(zAt(i), zAt(i + 1)), c });
          s += L;
        }
      };
      // edge lines, but not along the road the ramp runs beside (there it is the road's own edge)
      for (const sd of [-1, 1]) run(i => sd * (dk.ws[i] / 2 - 0.7), i => dk.ws[i] >= 0.5 && dk.abut[i] !== sd, 0.18, WHITE);
      // a two-lane ramp's lane line; a full-width deck's two lane lines and its double centre line
      const full = (i: number) => dk.ws[i] >= dk.width - 0.5;
      run(() => 0, i => !full(i) && dk.ws[i] >= 7.3, 0.18, WHITE, 4);
      if (dk.width >= 12) { for (const sd of [-1, 1]) run(i => sd * dk.ws[i] / 4, full, 0.18, WHITE, 4); for (const sd of [-1, 1]) run(() => sd * 0.25, full, 0.14, WHITE); }
      // the broken line between the road and the speed-change lane, over the road's solid edge line
      for (const sm of dk.seams) { chords(sm, (a, b) => m(a, b, 0.5, '#8E8A83', 0.172), 0.05); dashedPath(sm, 0.2, WHITE, 3, 3, 0.18); }
      // the gore: painted pavement between the ramp and the road where they part, chevrons across it
      for (const gp of dk.gores) {
        add3(flatShape(gp, 0.14, '#8E8A83'));
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of gp) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
        const span = x1 - x0 + y1 - y0;
        for (let k = -span; k < span; k += 3.2) {
          // clip each stripe to the gore, where it crosses its outline
          const a = { x: x0 + k, y: y0 }, b = { x: x0 + k + span, y: y0 + span }; const ts: number[] = [];
          gp.forEach((p, i) => { const q = gp[(i + 1) % gp.length]; const t = segT(a, b, p, q); if (t !== null) ts.push(t); });
          ts.sort((u, v) => u - v);
          for (let j = 0; j + 1 < ts.length; j += 2) m(lerpPt(a, b, ts[j]), lerpPt(a, b, ts[j + 1]), 0.45, WHITE, 0.19);
        }
      }
      for (const ar of dk.arrows) { const dv = { x: Math.cos(ar.ang), y: Math.sin(ar.ang) }, nv = { x: -dv.y, y: dv.x }; const tip = add(ar.p, mul(dv, 2.4));
        m(sub(ar.p, mul(dv, 2.4)), tip, 0.3, WHITE, 0.19); m(tip, add(sub(tip, mul(dv, 1.4)), mul(nv, 0.9)), 0.3, WHITE, 0.19); m(tip, sub(sub(tip, mul(dv, 1.4)), mul(nv, 0.9)), 0.3, WHITE, 0.19); }
    }
    for (const ar of RP.arrows) { const dv = { x: Math.cos(ar.ang), y: Math.sin(ar.ang) }; m(sub(ar.p, mul(dv, 2.4)), add(ar.p, mul(dv, 0.6)), 0.3, WHITE, 0.18); m(add(ar.p, mul(dv, 0.6)), add(ar.p, mul(dv, 2.4)), 1.1, WHITE, 0.18); }
    for (const y of RP.yields) { const L = dist(y.a, y.b); const dv = norm(sub(y.b, y.a)); for (let u = 0; u < L - 0.4; u += 1.6) m(add(y.a, mul(dv, u)), add(y.a, mul(dv, Math.min(L, u + 0.8))), 0.5, WHITE, 0.19); }
    for (const il of RP.islands) { const base = lerpPt(il[2], il[3], 0.5); mk.push({ a: il[0], b: base, w: dist(il[2], il[3]) * 0.8, z: 0.32, c: '#C9BFAC' }); }
    for (const r of RP.rounds) {
      const circ = (rad: number, w: number, c: string, dash = 0) => { const n = Math.max(24, Math.round(rad * 1.6)); for (let i = 0; i < n; i++) { if (dash && i % 2) continue; const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2; m({ x: r.c.x + Math.cos(a0) * rad, y: r.c.y + Math.sin(a0) * rad }, { x: r.c.x + Math.cos(a1) * rad, y: r.c.y + Math.sin(a1) * rad }, w, c, 0.24); } };
      circ(r.r - r.w / 2 + 0.45, 0.2, YELLOW); if (r.lanes > 1) circ(r.r, 0.18, WHITE, 1);
    }
    for (const c of d.crosswalks) {
      const road = { x: Math.cos(c.ang), y: Math.sin(c.ang) }, walk = { x: -road.y, y: road.x };
      for (let s = -c.width / 2 + 0.9; s <= c.width / 2 - 0.6; s += 1.4) { const p = add(c.p, mul(walk, s)); m(add(p, mul(road, -2)), add(p, mul(road, 2)), 0.7, WHITE, 0.19); }
    }
    for (const z of d.zones) if (z.type === 'parking') {
      for (let y = z.y + 8; y < z.y + z.h - 4; y += 14) {
        for (let x = z.x + 6; x < z.x + z.w - 6; x += 2.7) { m({ x, y: y - 5 }, { x, y }, 0.12, '#E8E2D4', 0.16); m({ x, y: y + 6 }, { x, y: y + 11 }, 0.12, '#E8E2D4', 0.16); }
      }
    }
    for (const st of RP.stops) m(st.a, st.b, 0.5, WHITE, 0.19);
    for (const md of RP.medians) chords(md, (a, b) => mk.push({ a, b, w: 1.9, z: 0.3, c: '#8A8375' }, { a, b, w: 1.4, z: 0.34, c: '#A9B28A' }), 0.3);
    add3(stripMesh(mk));

    // ---- upper decks: slab on columns with ramps; curb canopies over the sidewalk at each curb
    const misc: Box[] = [];
    for (const dk of [...d.decks, ...d.bridges]) {
      // v0.13: the slab follows the deck's own path, climbing along each ramp from the road it splits from
      const z1 = LEVELS[1].z0;
      add3(slabPath(dk.pts, dk.zs.map(k => 0.2 + (z1 - 0.2) * k), dk.ws.map(w => w + 1.2), 0.8, '#8E8A83'));
      const cum = [0]; for (let i = 1; i < dk.pts.length; i++) cum.push(cum[i - 1] + dist(dk.pts[i - 1], dk.pts[i]));
      for (let u = 0; u <= cum[cum.length - 1]; u += 30) {
        let k = 0; while (k < cum.length - 2 && cum[k + 1] < u) k++;
        const t = (u - cum[k]) / (cum[k + 1] - cum[k] || 1); const zk = dk.zs[k] + (dk.zs[k + 1] - dk.zs[k]) * t; if (zk < 0.35) continue;
        const p = lerpPt(dk.pts[k], dk.pts[k + 1], t); const dir = norm(sub(dk.pts[k + 1], dk.pts[k])); const w = dk.ws[k] + (dk.ws[k + 1] - dk.ws[k]) * t;
        let stood = 0;
        for (const side of [-1, 1]) { const c = add(p, { x: -dir.y * side * (w / 2), y: dir.x * side * (w / 2) }); if (d.roadPieces.some(q => q.ref !== dk.road && !dk.roads?.includes(q.ref) && !d.rampRefs.has(q.ref) && segDist(c, q.a, q.b) < (q.lanes >= 4 ? 8 : 4.5) + 0.8)) continue; stood++; misc.push({ x: c.x - 0.8, y: c.y - 0.8, w: 1.6, h: 1.6, z0: 0, z1: Math.max(0.5, z1 * zk - 0.8), c: '#8C8576' }); }
        // v0.75: a lamp standard on the level deck at every other bent, on alternate sides, with an arm over the road
        if (zk > 0.97 && Math.round(u / 30) % 2 === 0) { const sd = Math.round(u / 60) % 2 ? 1 : -1; const nv = { x: -dir.y * sd, y: dir.x * sd }; const q = add(p, mul(nv, w / 2 + 0.2)); const zt = z1 * zk;
          misc.push({ x: q.x - 0.14, y: q.y - 0.14, w: 0.28, h: 0.28, z0: zt, z1: zt + 9, c: '#6F6A60', plain: true });
          const arm = add(q, mul(nv, -1.6)); misc.push({ x: arm.x - 1.7, y: arm.y - 0.12, w: 3.4, h: 0.24, z0: zt + 8.8, z1: zt + 9.05, c: '#6F6A60', rot: Math.atan2(nv.y, nv.x), plain: true }); }
        // v0.75: a crosshead over each pair of piers, under the slab
        if (stood === 2 && zk * z1 > 3.5) misc.push({ x: p.x - 0.9, y: p.y - (w + 2.2) / 2, w: 1.8, h: w + 2.2, z0: z1 * zk - 1.9, z1: z1 * zk - 0.75, c: '#8C8576', rot: Math.atan2(dir.y, dir.x) });
      }
      // v0.75: the deck as a structure. A parapet along each raised edge (not where it runs beside its own road at
      // grade); and under a ramp's low end, where no pier would fit, a solid abutment up to the slab
      for (let i = 0; i + 1 < dk.pts.length; i++) {
        const A = dk.pts[i], B = dk.pts[i + 1]; const LL = dist(A, B); if (LL < 0.5) continue;
        const zA = 0.2 + (z1 - 0.2) * dk.zs[i], zB = 0.2 + (z1 - 0.2) * dk.zs[i + 1];
        const dir = norm(sub(B, A)); const ang = Math.atan2(dir.y, dir.x);
        // (in short lengths where it climbs, so the parapet follows the slope)
        const nS = Math.abs(zA - zB) > 0.2 ? Math.max(1, Math.ceil(LL / 3)) : 1;
        for (let j = 0; j < nS; j++) { const t0 = j / nS, t1 = (j + 1) / nS; const L = LL / nS; const c = lerpPt(A, B, (t0 + t1) / 2);
          const za = zA + (zB - zA) * t0, zb = zA + (zB - zA) * t1; const zt = Math.max(za, zb), zl = Math.min(za, zb);
          const w = dk.ws[i] + (dk.ws[i + 1] - dk.ws[i]) * (t0 + t1) / 2; if (w < 3) continue;
          if (zt > 0.9) for (const side of [-1, 1]) { if (dk.abut[i] === side && zl < 0.6) continue;
            const e = add(c, { x: -dir.y * side * (w / 2 + 0.45), y: dir.x * side * (w / 2 + 0.45) });
            misc.push({ x: e.x - (L + 0.3) / 2, y: e.y - 0.16, w: L + 0.3, h: 0.32, z0: zl - 0.3, z1: zl + 1.1, c: '#D8D0BF', rot: ang, plain: true }); }
          if (zt > 0.6 && zl < z1 * 0.36 && !d.roadPieces.some(q => !d.rampRefs.has(q.ref) && segDist(c, q.a, q.b) < (q.lanes >= 4 ? 8 : 4.5) + w / 2 - 0.5))
            misc.push({ x: c.x - (L + 0.2) / 2, y: c.y - (w + 0.6) / 2, w: L + 0.2, h: w + 0.6, z0: 0, z1: Math.max(0.3, zl - 0.7), c: '#A39C8D', rot: ang, plain: true }); }
      }
    }
    // v0.67: footbridges: a slab with glazed sides on slender legs, and a stair and lift tower where it comes down
    // v1.10: what facilities make together: a ground transport centre's canopy on its columns, a hotel's glazed link
    for (const c of d.combos) {
      if (c.kind === 'gtc' && c.box) { const b = c.box; misc.push({ x: b.x, y: b.y, w: b.w, h: b.h, z0: 6.2, z1: 6.7, c: '#F1ECE2' }, { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2, z0: 6.7, z1: 6.9, c: '#C9D6DA', plain: true });
        const long = b.w >= b.h; const L = long ? b.w : b.h; const n = Math.max(1, Math.round(L / 12));
        for (let i = 0; i <= n; i++) for (const k of [1.5, (long ? b.h : b.w) - 1.5]) { const s = (L * i) / n; const q = long ? { x: b.x + s, y: b.y + k } : { x: b.x + k, y: b.y + s }; misc.push({ x: q.x - 0.3, y: q.y - 0.3, w: 0.6, h: 0.6, z0: 0, z1: 6.2, c: '#8C8576', plain: true }); } }
      if (c.kind === 'link' && c.a && c.b) { const L = dist(c.a, c.b), ang = Math.atan2(c.b.y - c.a.y, c.b.x - c.a.x); const m = lerpPt(c.a, c.b, 0.5); const dv = norm(sub(c.b, c.a)); const z0 = c.z ?? 9.5; const W = 6;
        const along = (cx: Pt, len: number, wd: number, za: number, zb: number, col: string) => misc.push({ x: cx.x - len / 2, y: cx.y - wd / 2, w: len, h: wd, z0: za, z1: zb, c: col, rot: ang });
        along(m, L, W, z0 - 0.6, z0, '#D9D2C2'); along(m, L, W + 0.4, z0 + 3.2, z0 + 3.6, '#F1ECE2');
        for (const k of [-1, 1]) along(add(m, { x: -dv.y * k * W / 2, y: dv.x * k * W / 2 }), L, 0.15, z0, z0 + 3.2, '#B9CACD');
        for (let s = 8; s < L - 6; s += 16) { const q = add(c.a, mul(dv, s)); if (!d.roadPieces.some(o => !d.rampRefs.has(o.ref) && segDist(q, o.a, o.b) < (o.lanes >= 4 ? 8 : 4.5) + 1) && !d.zones.some(o => o.level === 0 && inZone(q, o, 1))) misc.push({ x: q.x - 0.45, y: q.y - 0.45, w: 0.9, h: 0.9, z0: 0, z1: z0 - 0.6, c: '#8C8576' }); } }
    }
    for (const fb of d.footbridges) { const L = dist(fb.a, fb.b), ang = Math.atan2(fb.b.y - fb.a.y, fb.b.x - fb.a.x); const c = lerpPt(fb.a, fb.b, 0.5); const dv = norm(sub(fb.b, fb.a));
      const along = (cx: Pt, len: number, wd: number, z0: number, z1: number, col: string) => misc.push({ x: cx.x - len / 2, y: cx.y - wd / 2, w: len, h: wd, z0, z1, c: col, rot: ang });
      along(c, L, FOOT.width, fb.z - 0.5, fb.z, '#D9D2C2'); along(c, L, FOOT.width + 0.3, fb.z + 2.9, fb.z + 3.2, '#F1ECE2');
      for (const k of [-1, 1]) along(add(c, { x: -dv.y * k * FOOT.width / 2, y: dv.x * k * FOOT.width / 2 }), L, 0.15, fb.z, fb.z + 2.9, '#B9CACD');
      for (let s = 6; s < L - 4; s += 14) { const q = add(fb.a, mul(dv, s)); if (!d.roadPieces.some(o => !d.rampRefs.has(o.ref) && segDist(q, o.a, o.b) < (o.lanes >= 4 ? 8 : 4.5) + 0.8)) misc.push({ x: q.x - 0.4, y: q.y - 0.4, w: 0.8, h: 0.8, z0: 0, z1: fb.z - 0.5, c: '#8C8576' }); }
      ([fb.a, fb.b] as Pt[]).forEach((p, k) => { if (fb.ends[k] === 'tower') along(add(p, mul(dv, k ? 3.5 : -3.5)), 7, 8, 0, fb.z + 3.6, '#E4DCCB'); }); }
    for (const z of d.zones) if (z.type === 'curb') {
      const zz = LEVELS[z.level].z0; if (z.level === 1) misc.push({ ...z, z0: zz - 0.6, z1: zz, c: '#B4AEA2' });
      const f = d.frames.get(z.id); if (!f) continue;
      // canopy: 7 m deep over the sidewalk, on a row of slender columns
      const a = f.a, b = f.b, inw = f.inward;
      // sidewalk slab by the building and a planted island between the pull-in lanes and the through lanes
      const D = f.depth;
      // (v0.29: off a turned face, the strips and canopy are turned boxes in the curb's own frame)
      const ang = Math.atan2(b.y - a.y, b.x - a.x); const turned = Math.abs(Math.sin(2 * ang)) > 1e-6;
      const fbox = (v0: number, v1: number): Rect & { rot?: number } => {
        if (!turned) return bbox([add(a, mul(inw, v0)), add(b, mul(inw, v1))]);
        const Lf = dist(a, b); const c = add({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, mul(inw, (v0 + v1) / 2)); return { x: c.x - Lf / 2, y: c.y - Math.abs(v1 - v0) / 2, w: Lf, h: Math.abs(v1 - v0), rot: ang };
      };
      const strip = (v0: number, v1: number, h: number, c: string) => misc.push({ ...fbox(D * v0, D * v1), z0: zz, z1: zz + h, c });
      strip(0, 0.26, 0.22, '#EFE8DA'); strip(0.6, 0.7, 0.25, '#A9B28A');
      // (v0.64: the canopy is the terminal's architecture too: its roof colour, a fascia in its eave colour, its columns)
      const CS = styleOfZone(sim.world, d, z); const plainS = CS === STYLES[0];
      const L = dist(a, b); const al = norm(sub(b, a));
      // v0.78: over a departures kerb the hall's own roof reaches out, at its eaves' height, as far as the island between
      // the pull-in lanes and the through lanes, on tall paired columns that stand in that island; a glazed screen hangs
      // from its edge. Other kerbs keep the low canopy over the sidewalk.
      const hallZ = d.zones.find(q => q.id === z.auto?.module);
      if (z.level === 1 && z.auto?.deck === 'dep' && hallZ?.type === 'checkin') {
        // v1.26: that roof is a canopy that sweeps: it leaves the hall at its eaves and rises to its leading edge, thinning
        // as it goes, and under a wave or a folded roof it carries the roof's own form out over the kerb
        const top = LEVELS[1].z1 + (hallZ.tall ? GREAT.rise : 0) - 0.4, { out, lift } = canopyOf(D, !!hallZ.tall), col = plainS ? '#7C725F' : CS.finC;
        const HF = frameOf(hallZ), hH = !!(hallZ.bend || hallZ.taper || hallZ.twist) || HF.w >= HF.h, hAcross = hH ? HF.h : HF.w, hLong = hH ? HF.w : HF.h;
        const qAt = (s2: number) => { const lp = toLocal(hallZ, add(a, mul(al, s2))); return Math.max(0, Math.min(hLong, hH ? lp.x - HF.x : lp.y - HF.y)); };
        const form = CS.roof === 'wave' || CS.roof === 'folded'; const rise = (s2: number) => (form ? 0.45 + roofRise(CS, hAcross, qAt(s2)) : 0);
        const zTop = (s2: number, v: number) => top + rise(s2) + lift * Math.pow(Math.max(0, v) / out, 2);
        // (stations along the kerb: every metre and a half, and at every ridge and valley of a fold)
        const ss: number[] = []; for (let s2 = 0; s2 < L - 0.05; s2 += 1.5) ss.push(s2); ss.push(L);
        if (CS.roof === 'folded') { const q0 = qAt(0), q1 = qAt(L); if (Math.abs(q1 - q0) > 1) { const lo = Math.min(q0, q1), hi = Math.max(q0, q1); for (let q = Math.ceil(lo / (ROOFS.foldLen / 2)) * (ROOFS.foldLen / 2); q < hi; q += ROOFS.foldLen / 2) ss.push(((q - q0) / (q1 - q0)) * L); }
          ss.sort((x, y) => x - y); for (let k = ss.length - 1; k > 0; k--) if (ss[k] - ss[k - 1] < 0.3 && k < ss.length - 1) ss.splice(k, 1); }
        add3(canopyMesh(ss.map(s2 => add(a, mul(al, s2))), inw, -1.2, out, 7, (k, v) => zTop(ss[k], v), plainS ? ROOF : CS.roofC, plainS ? '#CFC6B4' : CS.edgeC, CS.roof !== 'folded'));
        const vc = Math.min(out - 1.2, D * 0.65); const under = (s2: number, v: number) => zTop(s2, v) - (CANOPY.thick + (CANOPY.edge - CANOPY.thick) * (v / out));
        for (let s2 = 9; s2 < L - 4; s2 += 18) for (const k of [-0.9, 0.9]) { const p = add(add(a, mul(al, s2 + k)), mul(inw, vc)); misc.push({ x: p.x - 0.28, y: p.y - 0.28, w: 0.56, h: 0.56, z0: zz, z1: under(s2 + k, vc) + 0.1, c: col, plain: true }); }
        // (and a beam back to the building over each pair)
        for (let s2 = 9; s2 < L - 4; s2 += 18) { const p0 = add(a, mul(al, s2)); const c = add(p0, mul(inw, vc / 2)); misc.push({ x: c.x - 0.3, y: c.y - vc / 2, w: 0.6, h: vc, z0: top - 1.9, z1: top - 1.05, c: col, rot: ang, plain: true }); }
      } else {
      misc.push({ ...fbox(0, 7), z0: zz + 5.2, z1: zz + 5.7, c: plainS ? ROOF : CS.roofC });
      if (!plainS) misc.push({ ...fbox(6.7, 7.1), z0: zz + 5.0, z1: zz + 5.8, c: CS.edgeC });
      for (let s = 6; s < L - 3; s += 12) { const p = add(add(a, mul(al, s)), mul(inw, 6.4)); misc.push({ x: p.x - 0.2, y: p.y - 0.2, w: 0.4, h: 0.4, z0: zz, z1: zz + 5.2, c: plainS ? '#7C725F' : CS.finC }); }
      }
    }

    // ---- landside facilities (v0.10): garages, hotels, rental centres, bus stations, rideshare lots, the AirTrain
    const glassF: Box[] = [];
    // v0.83: each takes the architecture of the terminal whose site is nearest: its roof, edge, plinth and column
    // colours, fins up a garage's or hotel's faces where the terminal has fins, a spandrel band where it has bands
    const nearStyle = (z: Zone): Style => { const c = centreOf(z); let best: Style = STYLES[0], bd = Infinity;
      for (const st of sim.world.sites ?? []) { const dd = dist(c, { x: st.x + st.w / 2, y: st.y + st.h / 2 }); if (dd < bd) { bd = dd; best = STYLES[st.style ?? 0] ?? STYLES[0]; } } return best; };
    // (fins or a band round a box's four faces, between two heights)
    const dress = (r: Rect, z0: number, z1: number, S: Style, floors: number[]) => {
      if (S.fins) { for (let x = r.x + 1.5; x < r.x + r.w - 0.5; x += 3) for (const y of [r.y - 0.55, r.y + r.h + 0.1]) misc.push({ x: x - 0.12, y, w: 0.24, h: 0.45, z0, z1, c: S.finC, plain: true });
        for (let y = r.y + 1.5; y < r.y + r.h - 0.5; y += 3) for (const x of [r.x - 0.55, r.x + r.w + 0.1]) misc.push({ x, y: y - 0.12, w: 0.45, h: 0.24, z0, z1, c: S.finC, plain: true }); }
      if (S.band) for (const f of floors) { misc.push({ x: r.x - 0.25, y: r.y - 0.25, w: r.w + 0.5, h: 0.25, z0: f, z1: f + 1.1, c: S.bandC, plain: true }, { x: r.x - 0.25, y: r.y + r.h, w: r.w + 0.5, h: 0.25, z0: f, z1: f + 1.1, c: S.bandC, plain: true },
        { x: r.x - 0.25, y: r.y, w: 0.25, h: r.h, z0: f, z1: f + 1.1, c: S.bandC, plain: true }, { x: r.x + r.w, y: r.y, w: 0.25, h: r.h, z0: f, z1: f + 1.1, c: S.bandC, plain: true }); }
    };
    for (const z of d.zones) {
      const horiz = z.w >= z.h;
      const LS = ZONES[z.type].terminal || z.type === 'curb' ? STYLES[0] : nearStyle(z); const lp = LS === STYLES[0];
      const ROOF = lp ? ROOF0 : LS.roofC, PLINTH = lp ? PLINTH0 : LS.plinth, EDGE = lp ? '#CFC8BA' : LS.edgeC, POST = lp ? '#8C8576' : LS.finC;
      if (z.type === 'parking' && (z.floors ?? 1) > 1) {
        const n = z.floors!;
        for (let k = 1; k <= n; k++) misc.push({ ...z, z0: k * 3.2 - 0.5, z1: k * 3.2, c: k === n ? '#A7A39A' : EDGE });
        for (let x = z.x + 1; x <= z.x + z.w; x += 9) for (const y of [z.y + 0.4, z.y + z.h - 1]) misc.push({ x: x - 0.3, y, w: 0.6, h: 0.6, z0: 0, z1: n * 3.2, c: POST });
        for (let y = z.y + 9; y < z.y + z.h; y += 9) for (const x of [z.x + 0.4, z.x + z.w - 1]) misc.push({ x, y: y - 0.3, w: 0.6, h: 0.6, z0: 0, z1: n * 3.2, c: POST });
        if (!lp) dress(z, 0.4, n * 3.2 + 1.1, LS, Array.from({ length: n }, (_, k) => (k + 1) * 3.2 - 0.5));
        misc.push({ x: z.x + 3, y: z.y + 3, w: 9, h: 9, z0: 0, z1: n * 3.2 + 3, c: '#B9B2A4' });   // stair and lift core
      } else if (z.type === 'hotel') {
        const H = GROWTH.hotelFloors * 3.6;
        misc.push({ ...z, z0: 0, z1: 4.4, c: PLINTH });
        glassF.push({ x: z.x + 0.5, y: z.y + 0.5, w: z.w - 1, h: z.h - 1, z0: 4.4, z1: H + 4, c: GLASS.hotel });
        for (let k = 0; k <= GROWTH.hotelFloors; k++) misc.push({ x: z.x - 0.3, y: z.y - 0.3, w: z.w + 0.6, h: z.h + 0.6, z0: 4.4 + k * 3.6 - 0.35, z1: 4.4 + k * 3.6, c: ROOF });
        misc.push({ x: z.x + z.w * 0.3, y: z.y + z.h * 0.3, w: z.w * 0.4, h: z.h * 0.4, z0: H + 4, z1: H + 6.5, c: EDGE });
        if (!lp) dress(z, 4.4, H + 4.4, LS, Array.from({ length: GROWTH.hotelFloors }, (_, k) => 4.4 + k * 3.6));
      } else if (z.type === 'rental') {
        misc.push({ ...z, z0: 0, z1: 0.11, c: '#A7A39A' });
        const bw = Math.min(z.w, z.h) * 0.3; const b = horiz ? { x: z.x, y: z.y, w: z.w, h: bw } : { x: z.x, y: z.y, w: bw, h: z.h };
        misc.push({ ...b, z0: 0, z1: 0.6, c: PLINTH }); glassF.push({ x: b.x + 0.4, y: b.y + 0.4, w: b.w - 0.8, h: b.h - 0.8, z0: 0.6, z1: 5, c: GLASS.rental }); misc.push({ x: b.x - 0.6, y: b.y - 0.6, w: b.w + 1.2, h: b.h + 1.2, z0: 5, z1: 5.6, c: ROOF });
        for (let y = z.y + (horiz ? bw + 5 : 5); y < z.y + z.h - 5; y += 7) for (let x = z.x + (horiz ? 4 : bw + 4); x < z.x + z.w - 3; x += 2.9) misc.push({ x, y, w: 1.8, h: 4.4, z0: 0.11, z1: 1.5, c: ['#3A352D', '#E9E4DA', '#8C8576'][Math.floor(hashN(x, y) * 3)] });
      } else if (z.type === 'rideshare' || z.type === 'bus') {
        misc.push({ ...z, z0: 0, z1: 0.14, c: '#8E8A83' });
        const L = horiz ? z.w : z.h;
        for (let u = 4; u + 12 < L; u += 14) {
          const sh = horiz ? { x: z.x + u + 2, y: z.y + 1.5, w: 8, h: 2.6 } : { x: z.x + 1.5, y: z.y + u + 2, w: 2.6, h: 8 };
          misc.push({ ...sh, z0: 2.6, z1: 2.85, c: ROOF }); misc.push({ x: sh.x, y: sh.y, w: 0.25, h: 0.25, z0: 0, z1: 2.6, c: '#7C725F' }, { x: sh.x + sh.w - 0.25, y: sh.y + sh.h - 0.25, w: 0.25, h: 0.25, z0: 0, z1: 2.6, c: '#7C725F' });
          if (z.type === 'bus' && hashN(u, z.id) > 0.4) { const S = horiz ? z.h : z.w; const bus = horiz ? { x: z.x + u, y: z.y + S * 0.45, w: 12, h: 2.6 } : { x: z.x + S * 0.45, y: z.y + u, w: 2.6, h: 12 }; misc.push({ ...bus, z0: 0.3, z1: 3.3, c: '#5E7A55' }); }
        }
      } else if (z.type === 'train') {
        misc.push({ ...z, z0: 6.2, z1: 7, c: '#D6CEBE' });
        misc.push({ x: z.x - 1, y: z.y - 1, w: z.w + 2, h: z.h + 2, z0: 11.4, z1: 12, c: ROOF });
        glassF.push({ x: z.x + 0.5, y: z.y + 0.5, w: z.w - 1, h: z.h - 1, z0: 7, z1: 11.4, c: GLASS.train });
        for (const [cx, cy] of [[z.x + 2, z.y + 2], [z.x + z.w - 3, z.y + 2], [z.x + 2, z.y + z.h - 3], [z.x + z.w - 3, z.y + z.h - 3]]) misc.push({ x: cx, y: cy, w: 1, h: 1, z0: 0, z1: 6.2, c: '#8C8576' });
        misc.push({ x: z.x + z.w / 2 - 3, y: z.y + z.h / 2 - 3, w: 6, h: 6, z0: 0, z1: 6.2, c: '#B9B2A4' });
      }
    }
    // the AirTrain guideway: twin beams on pylons
    const beams: Strip[] = [];
    for (const l of d.trainLinks) {
      if (l.apm) {   // a people mover runs underground: only its station pavilions show, on the concourse roofs
        for (const p of [l.a, l.b]) misc.push({ x: p.x - 7, y: p.y - 7, w: 14, h: 14, z0: LEVELS[1].z1, z1: LEVELS[1].z1 + 3.2, c: '#2F5D7C' });
        continue;
      }
      const n = perp(l.a, l.b); const L = dist(l.a, l.b); const dv = norm(sub(l.b, l.a));
      for (const k of [-1.4, 1.4]) beams.push({ a: add(l.a, mul(n, k)), b: add(l.b, mul(n, k)), w: 1.1, z: 7.3, c: '#C9C2B4' });
      for (let u = 25; u < L - 10; u += 32) { const q = add(l.a, mul(dv, u)); misc.push({ x: q.x - 0.7, y: q.y - 0.7, w: 1.4, h: 1.4, z0: 0, z1: 7.2, c: '#A9A396' }); misc.push({ x: q.x - 2.4, y: q.y - 0.5, w: 4.8, h: 1, z0: 6.6, z1: 7.2, c: '#A9A396' }); }
    }
    if (beams.length) add3(stripMesh(beams));
    if (glassF.length) add3(instancedBoxes(glassF, true, this.glassMat));

    // gate plazas at car parks and rental centres: a booth and two barrier arms
    for (const gt of RP.gates) {
      const n = { x: -gt.dir.y, y: gt.dir.x }; const c = add(gt.p, mul(gt.dir, 4));
      misc.push({ x: c.x - 1.2, y: c.y - 1.2, w: 2.4, h: 2.4, z0: 0, z1: 2.8, c: '#E9E3D6' }, { x: c.x - 1.8, y: c.y - 1.8, w: 3.6, h: 3.6, z0: 2.8, z1: 3.1, c: ROOF });
      for (const k of [-1, 1]) { const e = add(c, mul(n, k * 3)); misc.push({ ...bbox([add(c, mul(n, k * 1.2)), add(e, mul(n, k * 1.6))]), z0: 1, z1: 1.2, c: '#B0472B' }); }
    }

    // ---- terminal sites and their names
    for (const st of sim.world.sites ?? []) {
      const T = d.terminals.find(t => t.site?.id === st.id);
      add3(outline(st, 0.3, this.ren.selected?.kind === 'site' && this.ren.selected.id === st.id ? PAL.select : '#7C725F'));
      if (!T?.zones.length) add3(flatRect(st, 0.05, '#D8CCB2', 0.7));
      add3(labelSprite(T ? `T${T.id}` : 'T', st, T?.active ? PAL.ink : PAL.bad));
    }

    // v0.23: a building of several pieces gets one roof over all of them, to its rounded outline
    const openSite = (z: Zone) => lod === 'terminal' && (focus === null || siteOf(sim.world, z)?.id === focus || d.termOf.get(z.id)?.site?.id === focus);
    // (v0.32: a building with a free area in it, or a cut-out taken from it, is modelled from its outline alone:
    // a plinth, glass walls round every ring, courtyards included, and the roof, with no boxes of its pieces)
    // (v0.61: a building takes the architecture of the terminal it belongs to)
    // (its own site's where it has one, else that of the terminal it joins)
    const styleOf = (z?: Zone): Style => styleOfZone(sim.world, d, z);
    // which walls of an upright or turned building another building or a curb on its level stands against
    const touching = (z: Zone) => { const c = centreOf(z); const at = (dx: number, dy: number) => (z.rot ? turn({ x: c.x + dx, y: c.y + dy }, c, z.rot) : { x: c.x + dx, y: c.y + dy });
      const hit = (p: Pt) => d.zones.some(o => o.id !== z.id && o.level === z.level && (ZONES[o.type].terminal || o.type === 'curb') && inZone(p, o, 0.5));
      const side = (nx: number, ny: number) => [-0.3, 0, 0.3].some(k => hit(at(nx * (z.w / 2 + 1.5) + ny * z.w * k, ny * (z.h / 2 + 1.5) + nx * z.h * k)));
      return { n: side(0, -1), s: side(0, 1), w: side(-1, 0), e: side(1, 0) }; };
    const freeIds = new Set<number>();
    for (const sh of d.shells) {
      const S = styleOf(d.zones.find(z => z.id === sh.ids[0]));
      if (sh.ids.some(id => rising.has(id))) continue;
      const L1 = { z0: LEVELS[sh.level as 0 | 1].z0, z1: LEVELS[sh.level as 0 | 1].z1 + (sh.ids.some(id => d.zones.find(z => z.id === id)?.tall) ? GREAT.rise : 0) };   // (v1.30: a high building's roof line)
      const free = sh.cut || sh.ids.some(id => d.zones.find(z => z.id === id)?.poly);
      if (free) {
        sh.ids.forEach(id => freeIds.add(id));
        const open = sh.ids.some(id => { const q = d.zones.find(z => z.id === id); return !!q && openSite(q); });
        // (opened up: the floor to the outline, no roof, so the fit-out shows)
        add3(extrudeShape(sh.rings, L1.z0, L1.z0 + (open ? 0.5 : 0.7), open ? MOD_COL.concourse : S.plinth));
        for (const r of sh.rings) add3(prism(r, L1.z0 + 0.7, L1.z1 - 1.1, GLASS.concourse, this.glassMat, false));   // (walls only: a fan cap is wrong on a concave outline)
        if (!open) { add3(extrudeShape(sh.rings, L1.z1 - 1.1, L1.z1 - 0.3, S.roofC));
          // v1.27: the wave or the fold over the whole outline, courtyards and all
          const sr = shellRoof(sh.outer, S); if (sr) add3(shellSkin(sh.rings, sr, L1.z1 - 0.3, S)); }
      } else if (sh.ids.length > 1 && !sh.ids.every(id => styleOf(d.zones.find(z => z.id === id)).roof === 'vault')) { const moving = S.roof === 'wave' || S.roof === 'folded';   // (under a moving roof the shared slab stays below every valley)
        add3(extrudeShape(sh.rings, L1.z1 - 0.5, L1.z1 + (moving ? 0 : 0.25), S.roofC)); }
    }
    // ---- buildings: a glazed box under a white roof, or opened up (glass walls, floor and fit-out)
    const solid: Box[] = []; const glazing: Box[] = []; const see: Box[] = []; const fit: Box[] = []; const banksDone = new Set<number>(); const roofs: Box[] = []; const boughs: number[] = [];
    // v1.22: lounge towers: floor plates stacked over the room, each stepped in and turned a little from the one below (so
    // every floor has a terrace on the slab under it), glazed with mullions, glass balustrades, and on top an open
    // deck under a canopy on four posts. Not while the terminal is opened up.
    if (this.ren.lod !== 'terminal') for (const z of d.zones) if (z.type === 'concourse') for (const sh of d.shops.get(z.id) ?? []) { if (sh.use !== 'tower' || !sh.floors || sh.pts.length !== 4) continue;
      const c0 = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 }; const S = styleOf(z); const base = roofTop(z);
      const plate = (k: number, grow = 0, extra = 0) => towerPlate(sh.pts, k, TOWER.turn, TOWER.step, grow, extra);
      for (let k = 0; k < sh.floors; k++) { const z0 = base + k * TOWER.floorH; const q = plate(k);
        glazing.push({ ...furnBox({ t: 'box', pts: q, c: 6, h: TOWER.floorH - 0.5 }, z0), c: '#A9C6D6', plain: false });
        for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; const Le = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(Le / 3)); for (let i = 0; i < n; i++) { const t = i / n; roofs.push({ x: a.x + (b.x - a.x) * t - 0.12, y: a.y + (b.y - a.y) * t - 0.12, w: 0.24, h: 0.24, z0, z1: z0 + TOWER.floorH - 0.5, c: S.finC ?? '#6E675B', plain: true }); } }
        // (the slab over it reaches out as the terrace of the floor above, with a glass balustrade round its edge)
        roofs.push({ ...furnBox({ t: 'box', pts: plate(k, 0.09), c: 0, h: 0.5 }, z0 + TOWER.floorH - 0.5), c: S.roofC, plain: false });
        glazing.push({ ...furnBox({ t: 'box', pts: plate(k, 0.085), c: 6, h: 1.1 }, z0 + TOWER.floorH), c: '#C4D8E2', plain: true }); }
      const top = base + sh.floors * TOWER.floorH, kT = sh.floors - 1;
      for (const p of plate(kT, -0.3)) roofs.push({ x: p.x - 0.2, y: p.y - 0.2, w: 0.4, h: 0.4, z0: top, z1: top + 3.6, c: S.finC ?? '#6E675B', plain: true });
      roofs.push({ ...furnBox({ t: 'box', pts: plate(kT, -0.12), c: 0, h: 0.35 }, top + 3.6), c: S.roofC, plain: false }); }
    // v1.19: a square's lantern: a glazed box standing above the roof over the room, under a cap (not while the terminal is opened up)
    if (this.ren.lod !== 'terminal') for (const z of d.zones) if (z.type === 'concourse') for (const sh of d.shops.get(z.id) ?? []) { if (sh.use !== 'square' || sh.pts.length !== 4) continue;
      const c0 = { x: (sh.pts[0].x + sh.pts[2].x) / 2, y: (sh.pts[0].y + sh.pts[2].y) / 2 }; const at = (k: number) => sh.pts.map(p => ({ x: c0.x + (p.x - c0.x) * k, y: c0.y + (p.y - c0.y) * k })); const top = roofTop(z);
      glazing.push({ ...furnBox({ t: 'box', pts: at(0.86), c: 6, h: USES.lantern }, top), c: '#B4CCD8', plain: false });
      // (v1.20: its mullions, about every 3 m round it, so it reads as glazed)
      { const q = at(0.865); for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; const Le = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(Le / 3));
          for (let i = 0; i < n; i++) { const t = i / n; const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; roofs.push({ x: x - 0.14, y: y - 0.14, w: 0.28, h: 0.28, z0: top, z1: top + USES.lantern, c: styleOf(z).finC ?? '#6E675B', plain: true }); } } }
      roofs.push({ ...furnBox({ t: 'box', pts: at(0.94), c: 0, h: 0.5 }, top + USES.lantern), c: styleOf(z).roofC, plain: true }); }
    for (const z of d.zones) {
      const S = styleOf(z);
      if (!ZONES[z.type].terminal || rising.has(z.id)) continue;
      if (freeIds.has(z.id) && !openSite(z)) continue;   // (its envelope is the outline's; opened up, its floor and fit-out are its own)
      const L = LEVELS[z.level];
      const sel = this.ren.selected?.kind === 'zone' && this.ren.selected.id === z.id;
      // v1.28: a great hall's gallery: its floor on columns, the balustrade and furniture, and the stair up from the hall
      if (z.type === 'checkin' && z.gallery) { const G = galleries(d).get(z.id); if (G) { const gz = L.z0 + G.g.z, f0 = L.z0 + 0.5;
          for (const b of G.g.bays) { fit.push({ ...furnBox({ t: 'box', pts: b, c: 0, h: 0.45 }, gz - 0.45), c: '#E9E2D2', plain: false });
            for (const q of [b[0], b[1]]) fit.push({ x: q.x - 0.25, y: q.y - 0.25, w: 0.5, h: 0.5, z0: f0, z1: gz - 0.45, c: '#D8D2C4', plain: true }); }
          for (const q of G.g.furn) if (q.c !== 7 && q.c !== 5) fit.push(furnBox(q, gz));
          fit.push({ ...furnBox({ t: 'box', pts: G.g.land, c: 0, h: 0.3 }, gz - 0.3), c: '#E9E2D2', plain: true });
          const [t0, t1, b1, b0] = G.g.flight; const N = 14; const mx = (p: Pt, q: Pt, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
          for (let k = 0; k < N; k++) { const u0 = k / N, u1 = (k + 1) / N; fit.push({ ...furnBox({ t: 'box', pts: [mx(t0, b0, u0), mx(t1, b1, u0), mx(t1, b1, u1), mx(t0, b0, u1)], c: 0, h: 0.3 }, f0 + (gz - f0) * (1 - u1) - 0.1), c: '#CFC8B8', plain: true }); } } }
      if (z.sides) {
        // a round or polygonal hall: plinth, a glazed drum, the roof, and a lantern over the atrium
        const top = roofTop(z) - 0.4; const c0 = centreOf(z); const R = Math.min(z.w, z.h) / 2;
        add3(prism(hallPts(z), L.z0, L.z0 + 0.7, S.plinth));
        const gl = prism(hallPts(z, -0.6), L.z0 + 0.7, top - 1.1, sel ? '#8FB0C6' : S.glass ?? GLASS[z.type], this.glassMat); add3(gl);
        add3(prism(hallPts(z, Math.max(0.8, S.eave)), top - 1.1, top, sel ? '#CFE0EA' : S.roofC));
        // v1.27: its roof in the terminal's architecture: rings of a wave, a pleated crown, or a dome, up to the lantern
        const hr = hubRoof(z, S, Math.max(0.8, S.eave)); if (hr) add3(hubSkin(hr, top, sel ? '#CFE0EA' : S.roofC, S.edgeC));
        const lz = hr ? top + SKIN + hr.h(hr.fl, 0.5) - 0.3 : top;
        add3(prism(hallPts({ ...z, x: c0.x - R * LANTERN, y: c0.y - R * LANTERN, w: R * 2 * LANTERN, h: R * 2 * LANTERN }), lz, lz + 3.2, GLASS.concourse, this.glassMat));
        if (hr) add3(prism(hallPts({ ...z, x: c0.x - R * LANTERN, y: c0.y - R * LANTERN, w: R * 2 * LANTERN, h: R * 2 * LANTERN }, 0.5), lz + 3.2, lz + 3.5, S.roofC));
        continue;
      }
      if (z.bend || z.taper || z.twist) {
        // v0.20: a bent pier is modelled as a row of short straight lengths, each turned to the curve
        const P = barPieces(z), total = P.reduce((t, q) => t + q.w, 0); let off = 0;
        for (const q of P) {
          const n0 = [solid.length, glazing.length, roofs.length];
          massing({ ...z, x: q.x, y: q.y, w: q.w, h: q.h, rot: undefined, bend: undefined, taper: undefined, twist: undefined }, L.z0, L.z1 + (z.tall ? GREAT.rise : 0), sel, solid, glazing, roofs, true, { S, off, total }); off += q.w;
          const pv = centreOf(q); [solid, glazing, roofs].forEach((arr, k) => { for (let i = n0[k]; i < arr.length; i++) { arr[i].rot = q.rot; arr[i].px = pv.x; arr[i].py = pv.y; } });
        }
        { const sk = roofSkin(z, L.z1 + (z.tall ? GREAT.rise : 0) - 0.4, S, sel); if (sk) add3(sk); }
        continue;
      }
      if (!openSite(z) || z.rot) {
        const n0 = [solid.length, glazing.length, roofs.length];
        massing(z, L.z0, L.z1 + (z.tall ? GREAT.rise : 0), sel, solid, glazing, roofs, false, { S, touch: S.eave > 1.2 || S.fins ? touching(z) : undefined });
        // a turned building: every piece of its massing turns about the building's centre
        if (z.rot) { const pv = centreOf(z); [solid, glazing, roofs].forEach((arr, k) => { for (let i = n0[k]; i < arr.length; i++) { arr[i].rot = z.rot; arr[i].px = pv.x; arr[i].py = pv.y; } }); }
        { const sk = roofSkin(z, L.z1 + (z.tall ? GREAT.rise : 0) - 0.4, S, sel); if (sk) add3(sk); }
        continue;
      }
      const c = sel ? '#8FB0C6' : MOD_COL[z.type];
      const own = !freeIds.has(z.id);   // (a piece of a free-drawn or cut building has no box of its own: the outline is drawn)
      if (z.level > this.ren.level) { if (own) see.push({ ...z, z0: L.z0, z1: L.z1 - 0.4, c }); continue; }
      { // v1.36: an atrium: the hall's floor is laid in four pieces round the opening, so the floor below is seen through it
        const holes = own && z.level === 1 && z.atrium && !z.bend ? d.cores.filter(k => k.void && k.hall === z.id) : []; const fc = z.level === this.ren.level && !sel ? FLOOR_COL[z.type] ?? c : c;
        if (holes.length) { const pv = centreOf(z); const loc = holes.map(k => { const q = k.void!.map(p => toLocal(z, p)); return { u0: Math.min(...q.map(p => p.x)), u1: Math.max(...q.map(p => p.x)), v0: Math.min(...q.map(p => p.y)), v1: Math.max(...q.map(p => p.y)) }; }).sort((a, b) => a.u0 - b.u0);
          const piece = (x0: number, x1: number, y0: number, y1: number) => { if (x1 - x0 > 0.05 && y1 - y0 > 0.05) solid.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, z0: L.z0, z1: L.z0 + 0.5, c: fc, rot: z.rot, px: pv.x, py: pv.y }); };
          let x = z.x; for (const h of loc) { piece(x, h.u0, z.y, z.y + z.h); piece(h.u0, h.u1, z.y, h.v0); piece(h.u0, h.u1, h.v1, z.y + z.h); x = h.u1; } piece(x, z.x + z.w, z.y, z.y + z.h); }
        else if (own) solid.push({ ...z, z0: L.z0, z1: L.z0 + 0.5, c: fc }); }
      if (z.level < this.ren.level) {
        // v1.37: under an atrium's opening the floor below is seen: its walk in the light of the opening, and whatever
        // of its equipment stands under or beside it (a carousel, an office)
        if (z.level === 0 && ZONES[z.type].terminal) for (const k of d.cores) { if (!k.void || !inZone(k.foot, z, 1)) continue; const vb = bbox(k.void);
          fit.push({ ...vb, z0: L.z0 + 0.5, z1: L.z0 + 0.56, c: '#F8F4EA', plain: true });
          for (const it of d.frames.get(z.id)?.items ?? []) { const h = ITEM_H[it.k]; if (!h || !it.closed) continue; const b = bbox(it.pts);
            if (b.x < vb.x + vb.w + 8 && b.x + b.w > vb.x - 8 && b.y < vb.y + vb.h + 8 && b.y + b.h > vb.y - 8) { fit.push({ ...b, z0: L.z0 + 0.5, z1: L.z0 + 0.5 + h, c: ITEM_COL[it.k] ?? '#5F574A', plain: true });
              if (it.k === 'carousel' && b.w > 4 && b.h > 4) fit.push({ x: b.x + 1.3, y: b.y + 1.3, w: b.w - 2.6, h: b.h - 2.6, z0: L.z0 + 0.5, z1: L.z0 + 0.8 + h, c: '#CFC8B8', plain: true }); } } }
        continue; }
      if (own) see.push({ ...z, z0: L.z0 + 0.5, z1: L.z1 - 0.4, c });
      const f = d.frames.get(z.id);
      for (const it of f?.items ?? []) {
        // v1.07: a restroom core as its rooms, a moving walkway with its balustrades, and what stands in the walk
        if (it.k === 'wc' && it.pts.length === 4) { const cp = corePlan(z.id + 'wc' + Math.round(it.pts[0].x) + ',' + Math.round(it.pts[0].y), it.pts, heart(z));
          if (cp.length) { const b = bbox(it.pts); fit.push({ ...b, z0: L.z0 + 0.5, z1: L.z0 + 0.56, c: '#E4E7E4', plain: true }); for (const q of cp) fit.push(furnBox(q, L.z0 + 0.56)); continue; } }
        if (it.k === 'belt' && z.type === 'concourse' && it.pts.length === 4) { for (const q of walkwayPlan(it.pts)) fit.push(furnBox(q, L.z0 + 0.5)); continue; }
        if (it.k === 'spine' && z.type === 'concourse' && it.pts.length === 2) { const [a, b] = it.pts; const Ls = Math.hypot(b.x - a.x, b.y - a.y) || 1; const sOf = (q: Pt) => ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / Ls;
          const skip = (f?.items ?? []).filter(q => q.k === 'belt' && q.pts.length === 4).map(q => { const ss = q.pts.map(sOf); return [Math.min(...ss), Math.max(...ss)] as [number, number]; });
          for (const q of spinePlan(String(z.id), a, b, skip)) if (q.c !== 7) fit.push(furnBox(q, L.z0 + 0.5)); continue; }
        if (it.k === 'stanchion' && it.pts.length === 2) {   // (v1.36: a queue's tape: a belt at waist height between posts 2 m apart)
          const [a, b] = it.pts; const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 0.5) continue; const r = Math.atan2(b.y - a.y, b.x - a.x), f0 = L.z0 + 0.5;
          fit.push({ x: (a.x + b.x) / 2 - len / 2, y: (a.y + b.y) / 2 - 0.025, w: len, h: 0.05, z0: f0 + 0.88, z1: f0 + 0.95, c: '#2F4A63', rot: r, plain: true });
          const n = Math.max(1, Math.round(len / 2)); for (let i = 0; i <= n; i++) { const q = { x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }; fit.push({ x: q.x - 0.05, y: q.y - 0.05, w: 0.1, h: 0.1, z0: f0, z1: f0 + 0.98, c: '#8C9399', plain: true }); fit.push({ x: q.x - 0.17, y: q.y - 0.17, w: 0.34, h: 0.34, z0: f0, z1: f0 + 0.04, c: '#6F787E', plain: true }); }
          continue; }
        const h = ITEM_H[it.k]; if (!h || !it.closed) continue;
        const b = bbox(it.pts); fit.push({ ...b, z0: L.z0 + 0.5, z1: L.z0 + 0.5 + h, c: ITEM_COL[it.k] ?? '#5F574A', plain: true });
      }
      for (const sh of d.shops.get(z.id) ?? []) {
        if (!sim.leased(sh)) continue;
        // v1.02: the tenant's own room (fitout.ts): its floor, then walls to door height and furniture as small blocks
        const b = bbox(sh.pts); fit.push({ ...b, z0: L.z0 + 0.5, z1: L.z0 + 0.56, c: sh.tenant === 'dutyfree' ? '#C9D6C0' : FLOOR3[sh.type] ?? '#E3DBCB', plain: true });
        for (const q of lotPlan(sh.id, sh.kind, sh.pts, sh.door)) if (q.c !== 5) fit.push(furnBox(q, L.z0 + 0.56));
        if (!shopOpen(sim, sh)) {   // (v1.13: closed: a shutter across its front)
          let k = 0, bd = 1e9; for (let i = 0; i < sh.pts.length; i++) { const a = sh.pts[i], c = sh.pts[(i + 1) % sh.pts.length]; const dd = Math.hypot((a.x + c.x) / 2 - sh.door.x, (a.y + c.y) / 2 - sh.door.y); if (dd < bd) { bd = dd; k = i; } }
          fit.push({ ...furnBox({ t: 'line', pts: [sh.pts[k], sh.pts[(k + 1) % sh.pts.length]], w: 0.18, c: 0, h: 2.7 }, L.z0 + 0.56), c: '#6B655B' }); }
      }
      // (and each gate lounge: its seat blocks, podium and bar)
      if (z.type === 'concourse') for (const it of f?.items ?? []) { if (it.k !== 'hold' || it.pts.length !== 4) continue; const hb = bbox(it.pts);
        const doors = d.gates.filter(q => q.zone.id === z.id && q.door.x > hb.x - 3 && q.door.x < hb.x + hb.w + 3 && q.door.y > hb.y - 3 && q.door.y < hb.y + hb.h + 3).map(q => q.door);
        const ar = Math.abs(it.pts.reduce((t, q, i) => { const n = it.pts[(i + 1) % 4]; return t + q.x * n.y - n.x * q.y; }, 0)) / 2;
        for (const q of loungePlan(z.id + ':' + Math.round(it.pts[0].x) + ',' + Math.round(it.pts[0].y), it.pts, heart(z), doors, Math.round(ar / 1.7))) if (q.c !== 5) fit.push(furnBox(q, L.z0 + 0.5)); }
      // (v1.07: the columns of its structural grid, standing to the height the walls are cut at)
      // (v1.31: under a high roof they stand the whole height, and the inner rows are trees: a trunk and four boughs)
      { const sw = d.budgets.get(z.id)?.spineW || 9; const G = gridOf(z, sw); const T = treesOf(z, sw); const colTop = roofTop(z) - 0.4;
        if (G && G.us.length * G.vs.length < 1200) for (const u of G.us) for (const v of G.vs) { if (T?.rows.includes(v)) continue; const q = G.pt(u, v); fit.push({ x: q.x - 0.35, y: q.y - 0.35, w: 0.7, h: 0.7, z0: L.z0 + 0.5, z1: colTop, c: '#F1ECE0', plain: true }); }
        if (T) { const h = TREES.trunk / 2; for (const t of T.trees) { fit.push({ x: t.base.x - h, y: t.base.y - h, w: 2 * h, h: 2 * h, z0: L.z0 + 0.5, z1: L.z1 - 0.4, c: '#F1ECE0', plain: true, rot: z.rot });
            for (const a of t.arms) boughs.push(t.base.x, L.z1 - 0.6, t.base.y, a.x, colTop, a.y); } } }
      for (let ki = 0; ki < d.cores.length; ki++) { const k = d.cores[ki]; const bk = bankPlan(k);
        if (!bk) { if (inRectPt(k, z)) fit.push({ x: k.x - 6, y: k.y - 6, w: 12, h: 12, z0: 0, z1: L.z1 - 0.6, c: '#7C725F' }); continue; }
        // v1.34: an escalator bank. From below: two escalators and a stair rising in steps to the floor above, with glass
        // balustrades, and the lift's glazed shaft. From above: the well they come up through, railed round, and the shaft.
        if (banksDone.has(ki) || !inZone(z.level === 1 ? k.top : k.foot, z, 1)) continue; banksDone.add(ki);
        const rot = Math.atan2(bk.dir.y, bk.dir.x); const zA = LEVELS[0].z0 + 0.5, zB = LEVELS[1].z0 + 0.5;
        const bx = (c: Pt, len: number, wd: number, z0: number, z1: number, col: string): Box => ({ x: c.x - len / 2, y: c.y - wd / 2, w: len, h: wd, z0, z1, c: col, rot, plain: true });
        const P = (a: Pt, u: number, v: number): Pt => ({ x: a.x + bk.dir.x * u + bk.n.x * v, y: a.y + bk.dir.y * u + bk.n.y * v });
        const lc = { x: (bk.lift[0].x + bk.lift[2].x) / 2, y: (bk.lift[0].y + bk.lift[2].y) / 2 };
        const steps = () => { const N = 30, du = bk.run / N, dz = (zB - zA) / N;
          for (const q of bk.esc) for (let i = 0; i < N; i++) { const c = P(q.a, (i + 0.5) * du, 0), zt = zA + (i + 1) * dz;
            fit.push(bx(c, du + 0.02, ESC.width - 0.25, zt - 1.0, zt, '#4E565B'));
            for (const sd of [-1, 1]) fit.push(bx(P(c, 0, sd * (ESC.width / 2 - 0.1)), du + 0.02, 0.07, zt - dz, zt + 0.95, '#BFD6E0')); }
          for (let i = 0; i < N; i++) { const c = P(bk.stair.a, (i + 0.5) * du, 0), zt = zA + (i + 1) * dz; fit.push(bx(c, du + 0.02, ESC.stair - 0.2, Math.max(zA, zt - 1.4), zt, '#E4DDCC')); } };
        if (z.level === 0) { steps();
          fit.push(bx(lc, ESC.car, ESC.car, zA, zB + 3.6, '#BFD6E0')); fit.push(bx(lc, ESC.car + 0.3, ESC.car + 0.3, zA, zA + 0.3, '#6F787E')); }
        else { const c0 = { x: (k.top.x + k.foot.x) / 2, y: (k.top.y + k.foot.y) / 2 }; const W = ESC.width + ESC.stair / 2, f0 = L.z0 + 0.5;
          if (k.void) {   // v1.36: an atrium: the bank is seen rising through the opening, railed with glass all round but at its head
            steps(); const v = k.void; const rail = (a: Pt, b: Pt) => { const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, len = Math.hypot(b.x - a.x, b.y - a.y); const r = Math.atan2(b.y - a.y, b.x - a.x);
              fit.push({ x: m.x - len / 2, y: m.y - 0.04, w: len, h: 0.08, z0: f0, z1: f0 + 1.1, c: '#BFD6E0', rot: r, plain: true }); fit.push({ x: m.x - len / 2, y: m.y - 0.06, w: len, h: 0.12, z0: f0 + 1.1, z1: f0 + 1.16, c: '#6F787E', rot: r, plain: true });
              fit.push({ x: m.x - len / 2, y: m.y - 0.2, w: len, h: 0.4, z0: f0 - 0.5, z1: f0 + 0.02, c: '#E9E3D4', rot: r, plain: true }); };
            rail(bk.well[1], v[1]); rail(v[1], v[0]); rail(v[0], v[3]); rail(v[3], v[2]);
            fit.push(bx(lc, ESC.car, ESC.car, f0, f0 + 3.6, '#BFD6E0')); fit.push(bx(lc, ESC.car + 0.3, ESC.car + 0.3, f0, f0 + 0.3, '#6F787E')); continue; }
          fit.push(bx(c0, bk.run, 2 * W, f0, f0 + 0.09, '#5B564C'));
          for (const q of bk.esc) { fit.push(bx(P(q.a, bk.run / 2, 0), bk.run, ESC.width - 0.25, f0 + 0.09, f0 + 0.14, '#3B4045')); fit.push(bx(P(q.b, -0.6, 0), 1.2, ESC.width - 0.25, f0 + 0.09, f0 + 0.2, '#C3C8CA')); }
          fit.push(bx(P(bk.stair.a, bk.run / 2, 0), bk.run, ESC.stair - 0.2, f0 + 0.09, f0 + 0.13, '#CFC7B4'));
          for (const sd of [-1, 1]) fit.push(bx(P(c0, 0, sd * W), bk.run, 0.08, f0, f0 + 1.1, '#BFD6E0'));
          fit.push(bx(P(c0, -bk.run / 2, 0), 0.08, 2 * W, f0, f0 + 1.1, '#BFD6E0'));
          fit.push(bx(lc, ESC.car, ESC.car, f0, f0 + 3.6, '#BFD6E0')); fit.push(bx(lc, ESC.car + 0.3, ESC.car + 0.3, f0, f0 + 0.3, '#6F787E')); }
      }
    }
    add3(instancedBoxes([...solid, ...misc, ...fit], true));
    if (boughs.length) add3(strutMesh(boughs, TREES.bough, '#F1ECE0'));
    if (glazing.length) add3(instancedBoxes(glazing, true, this.glassMat));
    if (roofs.length) { add3(instancedBoxes(roofs, true)); add3(edgeLines(roofs.filter(b => !b.plain && b.w > 12 && b.h > 12 && b.z1 - b.z0 < 1.2), 0.35)); }
    if (see.length) add3(instancedBoxes(see, false, undefined, 0.22));

    // ---- trees, lamps, floodlight masts, the control tower
    const tg = treeGeo();
    // (v0.26: with the trees of every courtyard a building encloses, which stand on a lawn)
    const courts = d.junctions.filter(j => j.kind === 'court');
    for (const j of courts) add3(extrudeShape(j.rings, 0.05, 0.22, '#B4B98F'));
    // v1.33: in an opened terminal the walk is laid as a floor of its own, a light stone just proud of the floor the
    // rooms and the equipment stand on, so the way through reads apart from what is programmed
    if (this.ren.lod === 'terminal') for (const F of d.circ.floors()) { if (F.level !== this.ren.level) continue; const z0 = LEVELS[F.level].z0 + 0.5;
      for (const e of F.polys) if (e.outer.length >= 3) { const sh = new THREE.Shape(e.outer.map(p => new THREE.Vector2(p.x, -p.y))); for (const h of e.holes) sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p.x, -p.y)))); const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshLambertMaterial({ color: '#F8F4EA', side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.y = z0 + 0.07; m.receiveShadow = true; add3(m); } }
    const allTrees = [...sc.trees, ...courts.flatMap(j => j.seeds.map(t => { const h = Math.sin(t.x * 12.9898 + t.y * 78.233) * 43758.5453; return { x: t.x, y: t.y, s: 5.5 * t.s, k: h - Math.floor(h) }; }))];
    const crowns = new THREE.InstancedMesh(tg.crown, new THREE.MeshLambertMaterial({ color: '#ffffff' }), Math.max(1, allTrees.length));
    const trunks = new THREE.InstancedMesh(tg.trunk, new THREE.MeshLambertMaterial({ color: '#7A6A55' }), Math.max(1, allTrees.length));
    const o = this.tmp;
    allTrees.forEach((t, i) => {
      o.position.set(t.x, 0, t.y); o.rotation.set(0, t.k * 6, 0); o.scale.set(t.s, t.s * (0.9 + t.k * 0.4), t.s); o.updateMatrix();
      crowns.setMatrixAt(i, o.matrix); trunks.setMatrixAt(i, o.matrix);
      crowns.setColorAt(i, this.col.set(t.k < 0.33 ? '#A9B28A' : t.k < 0.66 ? '#98A47D' : '#B7B694'));
    });
    crowns.count = trunks.count = allTrees.length; crowns.castShadow = true; crowns.receiveShadow = true; trunks.castShadow = true;
    add3(crowns); add3(trunks);
    const poles = new THREE.InstancedMesh(poleGeo(), new THREE.MeshLambertMaterial({ color: '#6D6454' }), Math.max(1, sc.lamps.length + sc.masts.length));
    const glow: number[] = []; const pools: { p: Pt; r: number }[] = [];
    [...sc.lamps.map(p => ({ p, h: 9 })), ...sc.masts.map(p => ({ p, h: 24 }))].forEach(({ p, h }, i) => {
      o.position.set(p.x, 0, p.y); o.rotation.set(0, 0, 0); o.scale.set(h > 10 ? 2.4 : 1, h, h > 10 ? 2.4 : 1); o.updateMatrix(); poles.setMatrixAt(i, o.matrix);
      glow.push(p.x, h + 0.4, p.y); pools.push({ p, r: h > 10 ? 38 : 11 });
    });
    poles.count = sc.lamps.length + sc.masts.length; poles.castShadow = true; add3(poles);
    add3(this.lightPoints(glow, '#FFE0A0', 7));
    add3(lightPools(pools, this.poolMat));
    if (sc.tower) {
      const tw = towerGeo();
      const solidT = new THREE.Mesh(tw.solid, new THREE.MeshLambertMaterial({ color: '#E9E3D6' })); solidT.position.set(sc.tower.x, 0, sc.tower.y); solidT.castShadow = true;
      const glassT = new THREE.Mesh(tw.glass, this.glassMat); glassT.position.copy(solidT.position);
      add3(solidT); add3(glassT);
      add3(this.lightPoints([sc.tower.x, 63.5, sc.tower.y], '#FF5A3C', 6));
    }
    // airfield lights: runway edges every 60 m, taxiway centrelines every 30 m
    const rl: number[] = [], tl: number[] = [];
    for (const r of d.runways) for (let s = 0; s <= r.length; s += 60) for (const k of [-1, 1]) { const p = add(add(r.rw.a, mul(r.dir, s)), mul(r.normal, k * (r.width / 2 + 2))); rl.push(p.x, 0.6, p.y); }
    for (const w of [...d.wayPieces.filter(x => x.kind === 'taxi'), ...d.airExtra]) { const L = dist(w.a, w.b); const dv = norm(sub(w.b, w.a)); for (let s = 0; s <= L; s += 30) { const p = add(w.a, mul(dv, s)); tl.push(p.x, 0.5, p.y); } }
    add3(this.lightPoints(rl, '#FFF1C8', 9)); add3(this.lightPoints(tl, '#9BE07C', 6));
  }

  private lightPoints(xyz: number[], color: string, size: number) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(xyz.length ? xyz : [0, -999, 0], 3));
    const mt = new THREE.PointsMaterial({ color, size, map: glowTexture(color), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.statLights.push(mt);
    const p = new THREE.Points(g, mt); p.frustumCulled = false; return p;
  }

  /** New modules rise out of the ground on a sandy scaffold colour, then settle. */
  private drawRising(sim: Sim, rising: number[], now: number) {
    for (const o of [...this.riseG.children]) { this.riseG.remove(o); dispose(o, [this.glassMat]); }
    if (!rising.length) return;
    const bs: Box[] = [];
    for (const id of rising) {
      const z = sim.d.zones.find(q => q.id === id); if (!z) continue;
      const k = Math.min(1, (now - this.born.get(id)!) / RISE_MS);
      const e = 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * 0.06;   // ease out with a little overshoot
      const L = LEVELS[z.level];
      bs.push({ ...z, z0: L.z0, z1: L.z0 + Math.max(0.3, (L.z1 - L.z0) * e), c: k < 0.6 ? '#E2C68E' : '#E9E1D0' });
    }
    this.riseG.add(instancedBoxes(bs, true));
  }

  // ------------------------------------------------------------ moving things
  private drawMoving(sim: Sim, night: number, now: number) {
    const o = this.tmp;
    // aircraft, by class
    const n = [0, 0, 0, 0]; let nb = 0, ng = 0, dr = 0, nbe = 0;
    const atStand = new Map<string, Flight>();
    for (const f of sim.flights) {
      if (f.state === 'pending' || f.state === 'hold' || f.state === 'gone' || f.state === 'cancelled' || !f.path.length) continue;
      const P = this.planes[f.cls]; const i = n[f.cls]; if (i >= 160) continue;
      const h = f.alt * 340;
      o.position.set(f.x, h, f.y); o.rotation.set(0, -f.ang, f.alt > 0.02 ? -0.06 : 0); o.scale.set(1, 1, 1); o.updateMatrix();
      P.body.setMatrixAt(i, o.matrix); P.fin.setMatrixAt(i, o.matrix); P.eng.setMatrixAt(i, o.matrix);
      P.fin.setColorAt(i, this.col.set(f.airline.color));
      n[f.cls]++;
      if (f.state === 'stand') atStand.set(f.gate.id, f);
      if (nbe < 400 && f.state !== 'stand') { const k = nbe * 3; this.beaconPos[k] = f.x; this.beaconPos[k + 1] = h + this.planeGeos[f.cls].doorY + this.planeGeos[f.cls].radius * 1.6; this.beaconPos[k + 2] = f.y; nbe++; }
    }
    this.planes.forEach((P, c) => { for (const mm of [P.body, P.fin, P.eng]) { mm.count = n[c]; mm.instanceMatrix.needsUpdate = true; } if (P.fin.instanceColor) P.fin.instanceColor.needsUpdate = true; });
    this.beacons.geometry.setDrawRange(0, Math.floor(now / 600) % 2 ? nbe : 0); (this.beacons.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // jet bridges: a rotunda off the building face, a tunnel that docks at the forward door, or sits retracted
    for (const g of sim.d.gates) {
      if (nb >= 400 || dr >= 790) break;
      const out = g.outward; const face = add(g.door, mul(out, 7));
      const C = CLASSES[g.cls]; const pg = this.planeGeos[g.cls];
      const side = { x: -out.y, y: out.x };
      // the aircraft's forward door is on its `side`: the rotunda stands out there, on a fixed link from the face
      const rot = add(add(face, mul(out, 4)), mul(side, C.span * 0.24 + 7));
      const link0 = add(face, mul(side, C.span * 0.24 + 7));
      const zLv = LEVELS[g.zone.level].z0 + (g.zone.level ? 1 : 3.2);
      const f = atStand.get(g.id);
      let end: Pt, zEnd: number;
      if (f) {
        const dv = { x: Math.cos(f.ang), y: Math.sin(f.ang) }; const left = { x: dv.y, y: -dv.x };
        end = add(add({ x: f.x, y: f.y }, mul(dv, pg.doorX - (dv.x * 0 + 0))), mul(left, pg.radius + 1.4));
        zEnd = pg.doorY + 0.2;
      } else { end = add(add(rot, mul(out, 13)), mul(side, -5)); zEnd = zLv - 0.4; }
      const a3 = new THREE.Vector3(rot.x, zLv, rot.y), b3 = new THREE.Vector3(end.x, zEnd, end.y);
      const len = a3.distanceTo(b3);
      o.position.copy(a3).lerp(b3, 0.5); o.scale.set(2.8, 2.9, len); o.lookAt(b3); o.updateMatrix(); this.bridges.setMatrixAt(nb++, o.matrix);
      { const l0 = new THREE.Vector3(link0.x, zLv, link0.y); o.position.copy(l0).lerp(a3, 0.5); o.scale.set(2.6, 2.8, l0.distanceTo(a3) + 1); o.lookAt(a3); o.updateMatrix(); if (nb < 400) this.bridges.setMatrixAt(nb++, o.matrix); }
      o.rotation.set(0, 0, 0);
      o.position.set(rot.x, zLv / 2, rot.y); o.scale.set(2.4, zLv + 1.2, 2.4); o.updateMatrix(); this.drums.setMatrixAt(dr++, o.matrix);
      const leg = a3.clone().lerp(b3, 0.8);
      o.position.set(leg.x, leg.y / 2, leg.z); o.scale.set(0.5, leg.y, 0.5); o.updateMatrix(); this.drums.setMatrixAt(dr++, o.matrix);
      // the turnaround: tug and bag carts aft, a catering truck forward, fuel under the wing, a pushback tug at the nose
      if (f) {
        const dv = { x: Math.cos(f.ang), y: Math.sin(f.ang) }; const left = { x: dv.y, y: -dv.x }; const L = C.length;
        const veh = (fx: number, fl: number, w: number, l: number, h: number, c: string, z0 = 0) => {
          if (ng >= 2400) return;
          const p = add(add({ x: f.x, y: f.y }, mul(dv, fx)), mul(left, fl));
          o.position.set(p.x, z0 + h / 2, p.y); o.rotation.set(0, -f.ang, 0); o.scale.set(l, h, w); o.updateMatrix();
          this.gse.setMatrixAt(ng, o.matrix); this.gse.setColorAt(ng, this.col.set(c)); ng++;
        };
        const busy = sim.t - f.standT > 3 && f.readyT - sim.t > 6;
        veh(L / 2 + 5, 0, 2.2, 4.5, 1.6, '#D8B44A');                                         // pushback tug
        if (busy) {
          for (let k = 0; k < 3; k++) veh(-L * 0.22 - k * 4.2, -(pg.radius + 5), 1.8, 3.4, 1.3, '#A9A396');   // bag carts
          veh(-L * 0.22 + 4.5, -(pg.radius + 5), 1.8, 3, 1.5, '#5E7A55');                    // bag tug
          veh(L * 0.3, -(pg.radius + 3.5), 1.8, 10, 1.2, '#8C8576'); veh(L * 0.3, -(pg.radius + 3.5), 1.8, 4, 1.4, '#DCD5C6', 1.2);   // belt loader
          veh(L * 0.32, pg.radius + 5, 2.5, 7, 2.8, '#ECE7DD', 0.6);                           // catering truck
          veh(-L * 0.05, C.span * 0.3, 2.6, 9, 3, '#C9A24A');                                  // fuel truck
        }
      }
    }
    sim.d.trainLinks.forEach((l, i) => {
      if (ng >= 2400 || l.apm) return;
      const L = dist(l.a, l.b); const T = Math.max(1.5, L / (TUNE.walkSpeed * GROWTH.trainSpeed)) + 1; const ph = ((sim.t + i * 1.7) % (2 * T)) / T; const k = ph < 1 ? ph : 2 - ph;
      const e = Math.min(1, Math.max(0, (k * T - 0.5) / (T - 1))); const c = lerpPt(l.a, l.b, e);
      o.position.set(c.x, 9.2, c.y); o.rotation.set(0, -Math.atan2(l.b.y - l.a.y, l.b.x - l.a.x), 0); o.scale.set(20, 3, 2.8); o.updateMatrix();
      this.gse.setMatrixAt(ng, o.matrix); this.gse.setColorAt(ng, this.col.set('#F4F1EA')); ng++;
      o.position.set(c.x, 9.5, c.y); o.scale.set(19, 0.9, 2.9); o.updateMatrix(); this.gse.setMatrixAt(ng, o.matrix); this.gse.setColorAt(ng, this.col.set('#2F5D7C')); ng++;
    });
    this.bridges.count = nb; this.drums.count = dr; this.gse.count = ng;
    for (const mm of [this.bridges, this.drums, this.gse]) mm.instanceMatrix.needsUpdate = true;
    if (this.gse.instanceColor) this.gse.instanceColor.needsUpdate = true;

    // cars, with headlights after dark
    let c = 0, hl = 0;
    const poses = this.ren.lod !== 'airfield' ? carPoses(sim) : null;
    if (poses) for (const car of sim.cars) {
      const ps = poses.get(car); if (!ps || c >= 3000) continue;
      const up = ps.up * LEVELS[1].z0;
      o.position.set(ps.x, up + 0.65, ps.y); o.rotation.set(0, -ps.ang, 0); o.scale.set(1, 1, 1); o.updateMatrix();
      this.cars.setMatrixAt(c, o.matrix); this.cars.setColorAt(c, this.col.set(CAR_COLS[car.id % CAR_COLS.length]));
      o.position.set(ps.x - Math.cos(ps.ang) * 0.3, up + 1.4, ps.y - Math.sin(ps.ang) * 0.3); o.updateMatrix(); this.cabs.setMatrixAt(c, o.matrix);
      if (night > 0.1 && hl < 3000 && car.stage !== 'bay') { const k = hl * 3; this.headPos[k] = ps.x + Math.cos(ps.ang) * 2.6; this.headPos[k + 1] = up + 0.8; this.headPos[k + 2] = ps.y + Math.sin(ps.ang) * 2.6; hl++; }
      c++;
    }
    this.cars.count = this.cabs.count = c;
    for (const mm of [this.cars, this.cabs]) mm.instanceMatrix.needsUpdate = true;
    if (this.cars.instanceColor) this.cars.instanceColor.needsUpdate = true;
    this.heads.geometry.setDrawRange(0, hl); (this.heads.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // people: mood colours, so a queue going sour still reads in 3D
    let p = 0;
    if (this.ren.lod !== 'airfield') {
      const cols = ['#3E5A72', PAL.warn, PAL.bad];
      const curbs1 = sim.d.footbridges.length ? sim.d.zones.filter(z => z.level === 1 && (z.type === 'curb' || ZONES[z.type].terminal)) : [];   // (someone standing on the upper level under a bridge is not on it)
      const seats = this.ren.lod === 'terminal' ? seating(sim) : null;   // (v1.12: in an opened terminal, people sit)
      // (v1.25: with the roof on, a lounge tower's guests stand on its floors and its deck)
      const high = this.ren.lod !== 'terminal' && sim.pax.some(q => q.stage === 'shopping' && q.shop?.use === 'tower') ? seating(sim) : null;
      for (const q of sim.pax) {
        if (q.stage === 'done' || p >= 8000) continue;
        if (q.ride) continue;   // on the AirTrain
        // (v0.67: on a footbridge, at its height)
        let fz = -1; if (q.level === 1) for (const fb of sim.d.footbridges) if (segDist(q, fb.a, fb.b) < 2.5) { if (!curbs1.some(z => inZone(q, z))) fz = fb.z; break; }
        const hi = high && q.shop?.use === 'tower' ? high.get(q.id) : undefined; const at = hi?.up !== undefined ? hi : seats?.get(q.id);
        if (hi?.up !== undefined) fz = (q.shop ? roofTop(q.shop.zone) : LEVELS[q.level].z1) + hi.up * TOWER.floorH + 0.1;
        if (at?.z !== undefined) fz = LEVELS[q.level].z0 + at.z;   // (v1.28: on a gallery)
        const rd = q.esc !== undefined ? rideSpot(sim, q) : null; if (rd) { o.position.set(rd.x, rd.z + 0.5, rd.y); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); this.people.setMatrixAt(p, o.matrix); this.people.setColorAt(p, this.col.set(q.mood ? cols[q.mood] : '#3E5A72')); p++; continue; }   // (v1.34: on an escalator, at the height climbed)
        o.position.set(at ? at.x : q.x, (fz >= 0 ? fz : LEVELS[q.level].z0) + 0.5, at ? at.y : q.y); o.rotation.set(0, 0, 0); o.scale.set(1, at && hi?.up === undefined ? 0.72 : 1, 1); o.updateMatrix();
        this.people.setMatrixAt(p, o.matrix); this.people.setColorAt(p, this.col.set(q.mood ? cols[q.mood] : q.id % 3 ? '#3E5A72' : q.id % 2 ? '#8A6BB0' : '#5E7A55')); p++;
      }
    }
    this.people.count = p; this.people.instanceMatrix.needsUpdate = true; if (this.people.instanceColor) this.people.instanceColor.needsUpdate = true;
  }

  /** Parked cars fill each lot's bays as the lot fills; refreshed only when occupancy moves by a few percent. */
  private drawParked(sim: Sim) {
    const lots = sim.d.zones.filter(z => z.type === 'parking');
    const cap = sim.lotCapacity() || 1; const frac = Math.min(1, sim.lotUsed / cap);
    const key = `${this.dGen}|${Math.round(frac * 40)}`;
    if (key === this.parkedKey) return; this.parkedKey = key;
    const o = this.tmp; let k = 0;
    for (const z of lots) {
      const bays: { x: number; y: number; r: number }[] = [];
      for (let y = z.y + 8; y < z.y + z.h - 4; y += 14) for (let x = z.x + 7.35; x < z.x + z.w - 6; x += 2.7) {
        bays.push({ x, y: y - 2.6, r: hashN(x, y) }, { x, y: y + 8.6, r: hashN(y, x) });
      }
      bays.sort((a, b) => a.r - b.r);
      const nOn = Math.round(bays.length * frac);
      for (let i = 0; i < nOn && k < 8000; i++) {
        const b = bays[i];
        o.position.set(b.x, 0.8 + ((z.floors ?? 1) > 1 ? z.floors! * 3.2 : 0), b.y); o.rotation.set(0, Math.PI / 2, 0); o.scale.set(1, 1, 1); o.updateMatrix();
        this.parked.setMatrixAt(k, o.matrix); this.parked.setColorAt(k, this.col.set(CAR_COLS[Math.floor(b.r * 977) % CAR_COLS.length])); k++;
      }
    }
    this.parked.count = k; this.parked.instanceMatrix.needsUpdate = true; if (this.parked.instanceColor) this.parked.instanceColor.needsUpdate = true;
  }

  private drawGhost() {
    for (const o of [...this.ghostG.children]) { this.ghostG.remove(o); dispose(o, []); }
    const gh = this.ren.ghost;
    if (this.ren.cursor && !gh) this.ghostG.add(ring(this.ren.cursor, PAL.select));
    if (!gh) return;
    const col = gh.ok ? PAL.select : PAL.bad;
    if (gh.kind === 'zone' && gh.rect) {
      const L = LEVELS[(gh.level ?? this.ren.level) as 0 | 1];
      const r = gh.rect as Rect & { rot?: number; sides?: number; bend?: number; taper?: number; poly?: Pt[]; twist?: number };
      if (r.rot || r.sides || r.bend || r.taper || r.poly || r.twist) {
        // (v0.51: a turned, bent, tapered, round or free-drawn shape as its true outline, at floor and roof with its corners joined)
        const pts = zonePts(r), lm = new THREE.LineBasicMaterial({ color: col });
        const loop = (z: number) => new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map(q => new THREE.Vector3(q.x, z, q.y))), lm);
        const posts: THREE.Vector3[] = []; const step = Math.max(1, Math.floor(pts.length / 12));
        for (let i = 0; i < pts.length; i += step) posts.push(new THREE.Vector3(pts[i].x, L.z0 + 0.3, pts[i].y), new THREE.Vector3(pts[i].x, L.z1, pts[i].y));
        this.ghostG.add(loop(L.z0 + 0.3), loop(L.z1), new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(posts), lm));
        return;
      }
      const m = new THREE.Mesh(boxGeo({ ...gh.rect, z0: L.z0, z1: L.z1 }), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
      this.ghostG.add(m, outline(gh.rect, L.z0 + 0.3, col));
    } else if (gh.a && gh.b) {
      const w = gh.kind === 'runway' ? runwayWidth(dist(gh.a, gh.b)) : gh.way ? wayWidth(gh.way.kind, gh.way.cls, gh.way.lanes) : 10;
      this.ghostG.add(stripMesh([{ a: gh.a, b: gh.b, w, z: 0.4, c: col }], 0.6));
      for (const x of gh.extras ?? []) this.ghostG.add(stripMesh([{ a: x.a, b: x.b, w: wayWidth('taxi', x.cls, 0), z: 0.4, c: col }], 0.6));
    }
  }
}

// ------------------------------------------------------------ geometry helpers
/** `rot` turns the box about (px, py), or about its own centre (v0.17: turned zones and their parts). */
/** v0.94: the model's baseboard: a rim this wide round the site, and the board this deep (m, at the model's scale). */
const BOARD = { rim: 340, thick: 160, sheet: 16 } as const;
interface Box extends Rect { z0: number; z1: number; c: string; rot?: number; px?: number; py?: number; /** (a course of a vault: no outline of its own) */ plain?: boolean }
/** v0.61: what `massing` needs to know beyond the box: its style, which of its walls another building stands against (in its own frame: north, south, west, east), and for one length of a bent pier where it starts along the whole and how long the whole is. */
interface Ctx { S: Style; touch?: { n?: boolean; s?: boolean; w?: boolean; e?: boolean }; off?: number; total?: number }
interface Strip { a: Pt; b: Pt; w: number; z: number; c: string }

const hashN = (a: number, b: number) => { const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return h - Math.floor(h); };
const perp = (a: Pt, b: Pt) => { const d = norm(sub(b, a)); return { x: -d.y, y: d.x }; };
const inRectPt = (p: Pt, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const bbox = (pts: Pt[]): Rect => {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y); const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const A = a.index ? a.toNonIndexed() : a, B = b.index ? b.toNonIndexed() : b;
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) {
    const pa = A.getAttribute(k).array as Float32Array, pb = B.getAttribute(k).array as Float32Array;
    const o = new Float32Array(pa.length + pb.length); o.set(pa); o.set(pb, pa.length); g.setAttribute(k, new THREE.BufferAttribute(o, 3));
  }
  return g;
}
/**
 * A module as an architectural model: a dark plinth, a glazed band with mullions every 7.5 m, a white roof slab
 * with a slight overhang, and on top either a clerestory along a concourse's spine or a couple of plant enclosures.
 */
function massing(z: Zone, z0: number, z1: number, sel: boolean, solid: Box[], glazing: Box[], roofs: Box[], piece = false, C: Ctx = { S: STYLES[0] }) {
  const S = C.S, tc = C.touch ?? {};
  const top = z1 - 0.4;
  // v0.29: a turned hall or security block: every part of it turns about the zone's centre
  if (z.rot && z.type !== 'concourse') {
    const tw = { rot: z.rot, px: z.x + z.w / 2, py: z.y + z.h / 2 }; const T = (arr: Box[]) => ({ push: (...bs: Box[]) => arr.push(...bs.map(q => ({ ...q, ...tw }))) }) as unknown as Box[];
    return massing({ ...z, rot: undefined }, z0, z1, sel, T(solid), T(glazing), T(roofs), piece, C);
  }
  const roofC = sel ? '#CFE0EA' : S.roofC, e = S.eave;
  // (one length of a bent pier runs end to end to meet the next: its long axis is its own x)
  const horiz = piece || z.w >= z.h; const long = horiz ? z.w : z.h, across = horiz ? z.h : z.w;
  // (where another building stands against a wall the roof stops at it: no deep eave, fascia or fins into the neighbour)
  const eW = tc.w ? 0.8 : e, eE = tc.e ? 0.8 : e, eN = tc.n ? 0.8 : e, eS = tc.s ? 0.8 : e;
  const off = C.off ?? 0, total = C.total ?? long;
  // a rectangle given along and across the building's long axis, from its own corner
  const along = (s0: number, s1: number, t0: number, t1: number): Rect => (horiz ? { x: z.x + s0, y: z.y + t0, w: s1 - s0, h: t1 - t0 } : { x: z.x + t0, y: z.y + s0, w: t1 - t0, h: s1 - s0 });
  solid.push({ ...z, z0, z1: z0 + 0.7, c: S.plinth });
  glazing.push({ x: z.x + 0.6, y: z.y + 0.6, w: z.w - 1.2, h: z.h - 1.2, z0: z0 + 0.7, z1: top - 1.1, c: sel ? '#8FB0C6' : S.glass ?? GLASS[z.type] });
  // (v0.61: a spandrel band under ribbon glazing)
  if (S.band) solid.push({ x: z.x + 0.35, y: z.y + 0.35, w: z.w - 0.7, h: z.h - 0.7, z0: z0 + 0.7, z1: z0 + 0.7 + S.band, c: S.bandC });
  roofs.push({ x: z.x - eW, y: z.y - eN, w: z.w + eW + eE, h: z.h + eN + eS, z0: top - 1.1, z1: top, c: roofC });
  // (a deep eave shows its edge: a fascia of the roof's own timber or concrete under the slab)
  if (e > 1.2 && S.edgeC !== S.roofC && !sel) solid.push({ x: z.x - eW + 0.15, y: z.y - eN + 0.15, w: z.w + eW + eE - 0.3, h: z.h + eN + eS - 0.3, z0: top - 1.45, z1: top - 1.1, c: S.edgeC });
  const mull = (x: number, y: number) => solid.push({ x: x - 0.18, y: y - 0.18, w: 0.36, h: 0.36, z0: z0 + 0.7, z1: top - 1.1, c: S.mullion });
  for (let x = z.x + 0.6; x <= z.x + z.w - 0.5; x += 7.5) { mull(x, z.y + 0.6); mull(x, z.y + z.h - 0.6); }
  if (!piece) for (let y = z.y + 0.6 + 7.5; y < z.y + z.h - 0.6; y += 7.5) { mull(z.x + 0.6, y); mull(z.x + z.w - 0.6, y); }
  // v0.61: fins: blades standing off the long walls at half-bay centres, the height of the glass
  // (set out from the building's own start, so the rhythm runs unbroken through the lengths of a bent pier)
  if (S.fins) { const lo = piece ? 0 : 1.5, hi = piece ? long : long - 1.5; const first = Math.ceil((off + lo - 1.5) / 3.75) * 3.75 + 1.5 - off;
    const walls = [horiz ? tc.n : tc.w, horiz ? tc.s : tc.e];
    for (let q = first; q <= hi; q += 3.75) [-1.3, across + 0.2].forEach((t, k) => { if (!walls[k]) solid.push({ ...along(q - 0.13, q + 0.13, t, t + 1.1), z0: z0 + 0.7, z1: top - 1.1, c: S.finC }); }); }
  // ---- the roof's form
  const big = z.type === 'concourse' || z.type === 'checkin';
  // (a concourse with a mezzanine keeps its flat roof: the mezzanine is the roof's form there)
  if (S.roof === 'vault' && big && across >= 18 && !z.mezz) {
    // a barrel vault along the long axis, built as stepped courses, with a glazed ridge
    const a = across / 2 + e * 0.5, rise = Math.min(8, across * 0.17), N = 7, in0 = piece ? -0.2 : 1.5;
    for (let k = 0; k < N; k++) { const t0 = (k / N) * Math.PI / 2, t1 = ((k + 1) / N) * Math.PI / 2; const hw = a * Math.cos(t0);
      roofs.push({ ...along(in0, long - in0, across / 2 - hw, across / 2 + hw), z0: top + rise * Math.sin(t0), z1: top + rise * Math.sin(t1) + 0.05, c: roofC, plain: k > 0 }); }
    const rw = Math.min(3, across * 0.08); const r0 = piece ? in0 : in0 + 2; glazing.push({ ...along(r0, long - r0, across / 2 - rw, across / 2 + rw), z0: top + rise, z1: top + rise + 0.9, c: GLASS.concourse });
    return;
  }
  if ((S.roof === 'wave' || S.roof === 'folded') && big && across >= 18) {
    // v1.24: a roof that moves: strips across the building, each at the height of the wave (or the fold) where it stands
    // along the whole building, so a bent pier's lengths carry one roof; oversailing by the eave
    // (v1.25: as one skin over the whole building, laid by the caller: `roofSkin`)
    return;
  }
  if (S.roof === 'monitors' && big && across >= 18 && total >= 30) {
    // roof lights across the building every other bay: a glazed upstand under its own cap (set out along the whole
    // building, so a bent pier's lengths each take the ones that fall on them)
    const wM = across * 0.62, n = Math.max(1, Math.floor((total - 12) / 15)), step = (total - 12) / n;
    for (let i = 0; i < n; i++) { const q = 6 + step * (i + 0.5) - off; if (q < (piece ? 0 : 2.1) || q >= (piece ? long : long - 2.1)) continue;
      glazing.push({ ...along(q - 1.6, q + 1.6, across / 2 - wM / 2, across / 2 + wM / 2), z0: top, z1: top + 1.9, c: GLASS.concourse });
      roofs.push({ ...along(q - 2.1, q + 2.1, across / 2 - wM / 2 - 0.5, across / 2 + wM / 2 + 0.5), z0: top + 1.9, z1: top + 2.3, c: roofC, plain: true }); }
    if (z.type === 'concourse' && z.mezz) { const r = along(8, long - 8, across / 2 - 6, across / 2 + 6); glazing.push({ ...r, z0: top, z1: top + 4.2, c: GLASS.concourse }); roofs.push({ x: r.x - 0.7, y: r.y - 0.7, w: r.w + 1.4, h: r.h + 1.4, z0: top + 4.2, z1: top + 4.8, c: roofC }); }
    return;
  }
  if (z.type === 'concourse') {
    // one length of a bent pier: its clerestory runs along it whatever its proportions, end to end, to meet the next
    const wC = Math.min(12, across * 0.28);
    const r: Rect = piece ? { x: z.x - 0.2, y: z.y + z.h / 2 - wC / 2, w: z.w + 0.4, h: wC } : horiz ? { x: z.x + 8, y: z.y + z.h / 2 - wC / 2, w: z.w - 16, h: wC } : { x: z.x + z.w / 2 - wC / 2, y: z.y + 8, w: wC, h: z.h - 16 };
    if (z.mezz) { const m: Rect = horiz ? { x: r.x - 2, y: r.y - 5, w: r.w + 4, h: r.h + 10 } : { x: r.x - 5, y: r.y - 2, w: r.w + 10, h: r.h + 4 }; glazing.push({ ...m, z0: top, z1: top + 4.2, c: GLASS.concourse }); roofs.push({ x: m.x - 0.7, y: m.y - 0.7, w: m.w + 1.4, h: m.h + 1.4, z0: top + 4.2, z1: top + 4.8, c: roofC }); return; }
    glazing.push({ ...r, z0: top, z1: top + 2.2, c: GLASS.concourse });
    roofs.push({ x: r.x - 0.5, y: r.y - 0.5, w: r.w + 1, h: r.h + 1, z0: top + 2.2, z1: top + 2.7, c: roofC });
  } else {
    const k = hashN(z.x, z.y);
    for (let i = 0; i < 2; i++) {
      const w = 10 + k * 8, h = 6 + i * 3; const x = z.x + z.w * (0.25 + 0.4 * i) - w / 2, y = z.y + z.h * (0.35 + 0.25 * ((k + i) % 1)) - h / 2;
      if (w < z.w - 6 && h < z.h - 6) solid.push({ x, y, w, h, z0: top, z1: top + 2.4, c: '#CFC8BA' });
    }
  }
}
function boxGeo(b: Box | (Rect & { z0: number; z1: number })) {
  const g = new THREE.BoxGeometry(Math.max(0.2, b.w), Math.max(0.05, b.z1 - b.z0), Math.max(0.2, b.h));
  g.translate(b.x + b.w / 2, (b.z0 + b.z1) / 2, b.y + b.h / 2);
  return g;
}
/** Many boxes as one instanced mesh, coloured per instance (multiplying the material's own colour). */
function instancedBoxes(bs: Box[], shadows: boolean, material?: THREE.Material, opacity = 1) {
  const mat = material ?? new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, Math.max(1, bs.length));
  const o = new THREE.Object3D(); const c = new THREE.Color();
  bs.forEach((b, i) => {
    let cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (b.rot) { const q = turn({ x: cx, y: cy }, { x: b.px ?? cx, y: b.py ?? cy }, b.rot); cx = q.x; cy = q.y; }
    o.position.set(cx, (b.z0 + b.z1) / 2, cy); o.rotation.set(0, b.rot ? -b.rot : 0, 0); o.scale.set(Math.max(0.2, b.w), Math.max(0.05, b.z1 - b.z0), Math.max(0.2, b.h)); o.updateMatrix();
    m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(b.c));
  });
  m.count = bs.length; m.castShadow = shadows; m.receiveShadow = true;
  return m;
}
/** Flat strips (pavements, markings) merged into one mesh with vertex colours. */
function stripMesh(ss: Strip[], opacity = 1) {
  const pos: number[] = [], col: number[] = [], idx: number[] = []; const c = new THREE.Color();
  for (const s of ss) {
    const d = norm(sub(s.b, s.a)); const n = { x: -d.y * s.w / 2, y: d.x * s.w / 2 };
    const k = pos.length / 3;
    for (const p of [{ x: s.a.x + n.x, y: s.a.y + n.y }, { x: s.b.x + n.x, y: s.b.y + n.y }, { x: s.b.x - n.x, y: s.b.y - n.y }, { x: s.a.x - n.x, y: s.a.y - n.y }]) {
      pos.push(p.x, lay(s.z), p.y); c.set(s.c); col.push(c.r, c.g, c.b);
    }
    idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: opacity < 1, opacity }));
  m.receiveShadow = true;
  return m;
}
/** A deck slab from a to b, level at height z1, sloping to the ground over `ramp` metres at each end. */
/** A slab along a path, with its own height and width at each point (a deck with its ramps). */
function slabPath(pts: Pt[], zs: number[], ws: number[], thick: number, c: string) {
  const pos: number[] = []; const idx: number[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; const dv = norm(sub(b, a));
    const n = { x: -dv.y * ws[i] / 2, y: dv.x * ws[i] / 2 }; const z = zs[i], zb = Math.max(0, z - thick);
    pos.push(p.x + n.x, z, p.y + n.y, p.x - n.x, z, p.y - n.y, p.x + n.x, zb, p.y + n.y, p.x - n.x, zb, p.y - n.y);
    if (i) { const k = (i - 1) * 4, j = i * 4; idx.push(k, j, k + 1, j, j + 1, k + 1, k + 2, k + 3, j + 2, j + 2, k + 3, j + 3, k, k + 2, j, j, k + 2, j + 2, k + 1, j + 1, k + 3, j + 1, j + 3, k + 3); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function slab(a: Pt, b: Pt, w: number, z0: number, z1: number, c: string, ramp: number) {
  const d = norm(sub(b, a)); const L = dist(a, b); const n = { x: -d.y * w / 2, y: d.x * w / 2 };
  const prof = [[0, 0.2], [ramp, z1], [L - ramp, z1], [L, 0.2]];
  const pos: number[] = []; const idx: number[] = [];
  prof.forEach(([s, z], i) => {
    const p = { x: a.x + d.x * s, y: a.y + d.y * s };
    pos.push(p.x + n.x, z, p.y + n.y, p.x - n.x, z, p.y - n.y, p.x + n.x, Math.max(0, z - (z1 - z0)), p.y + n.y, p.x - n.x, Math.max(0, z - (z1 - z0)), p.y - n.y);
    if (i) { const k = (i - 1) * 4, j = i * 4; idx.push(k, j, k + 1, j, j + 1, k + 1, k + 2, k + 3, j + 2, j + 2, k + 3, j + 3, k, k + 2, j, j, k + 2, j + 2, k + 1, j + 1, k + 3, j + 1, j + 3, k + 3); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true;
  return m;
}
/**
 * v1.25: a wave or folded-plate roof as one skin over the whole building: sections across it every metre and a half
 * (a folded plate: at every ridge and valley), each from eave to eave at the roof's height there, set out on the
 * building's straight frame and carried onto its true shape, so it follows a bend, a taper or a twist in true slopes.
 * A wave is shaded smooth; a folded plate keeps its creases.
 */
function roofSkin(z: Zone, top: number, S: Style, sel: boolean): THREE.Mesh | null {
  if (S.roof !== 'wave' && S.roof !== 'folded') return null;
  if (z.type !== 'concourse' && z.type !== 'checkin') return null;
  if (z.sides || z.poly) return null;
  const F = frameOf(z), horiz = !!(z.bend || z.taper || z.twist) || F.w >= F.h, long = horiz ? F.w : F.h, across = horiz ? F.h : F.w;
  if (across < 18) return null;
  const wave = S.roof === 'wave', amp = Math.min(ROOFS.max, across * ROOFS.amp), ov = S.eave * 0.5;
  const ss: number[] = []; const step = wave ? 1.5 : ROOFS.foldLen / 2; for (let q = 0; q < long - 0.05; q += step) ss.push(q); ss.push(long);
  const hAt = (q: number) => roofRise(S, across, q);
  const at = (q: number, t: number) => toWorld(z, horiz ? { x: F.x + q, y: F.y + t } : { x: F.x + t, y: F.y + q });
  const pos: number[] = []; const idx: number[] = [];
  ss.forEach((q, i) => {
    let a = at(q, 0), b = at(q, across); const d = norm(sub(b, a)); a = { x: a.x - d.x * ov, y: a.y - d.y * ov }; b = { x: b.x + d.x * ov, y: b.y + d.y * ov };
    const h = top + 0.45 + hAt(q);
    pos.push(a.x, h, a.y, b.x, h, b.y, a.x, top, a.y, b.x, top, b.y);
    if (i) { const k = (i - 1) * 4, j = i * 4; idx.push(k, k + 1, j, j, k + 1, j + 1, k, k + 2, j, j, k + 2, j + 2, k + 1, j + 1, k + 3, j + 1, j + 3, k + 3); }
  });
  const e = (ss.length - 1) * 4; idx.push(0, 1, 2, 1, 3, 2, e, e + 2, e + 1, e + 1, e + 2, e + 3);
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g = g.toNonIndexed(); g.computeVertexNormals();
  if (wave) {   // (smooth along the wave: every top vertex takes the surface's own normal there, so no facet shows)
    const P = g.getAttribute('position'), N = g.getAttribute('normal');
    for (let i = 0; i < P.count; i++) { if (Math.abs(N.getY(i)) < 0.5) continue;   // (the fascias and ends stay flat)
      // which section is it on: the nearest by position along the frame
      const p = toLocal(z, { x: P.getX(i), y: P.getZ(i) }); const q = Math.max(0, Math.min(long, horiz ? p.x - F.x : p.y - F.y));
      const sl = (amp * Math.PI / ROOFS.waveLen) * Math.sin((2 * Math.PI * q) / ROOFS.waveLen); const a0 = at(Math.max(0, q - 1), across / 2), a1 = at(Math.min(long, q + 1), across / 2); const u = norm(sub(a1, a0));
      const n = new THREE.Vector3(-u.x * sl, 1, -u.y * sl).normalize(); N.setXYZ(i, n.x, n.y, n.z); }
    N.needsUpdate = true; }
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: sel ? '#CFE0EA' : S.roofC, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true;
  return m;
}
/**
 * v1.26: a canopy as one mesh: along a line of stations, from `v0` to `v1` out along `n`, in `nv` steps across; its top at
 * `zTop(station, v)`, its underside below that by a depth that thins from the wall to the leading edge, closed at the
 * edge and both ends. The top in the roof's colour, the edge and soffit in the eave's.
 */
function canopyMesh(line: Pt[], n: Pt, v0: number, v1: number, nv: number, zTop: (k: number, v: number) => number, roofC: string, edgeC: string, smooth: boolean) {
  const pos: number[] = []; const col: number[] = []; const idx: number[] = []; const cR = new THREE.Color(roofC), cE = new THREE.Color(edgeC);
  const W = nv + 1; const th = (v: number) => CANOPY.thick + (CANOPY.edge - CANOPY.thick) * Math.max(0, Math.min(1, v / v1));
  line.forEach((p, k) => { for (let i = 0; i <= nv; i++) { const v = v0 + ((v1 - v0) * i) / nv; const x = p.x + n.x * v, y = p.y + n.y * v, z = zTop(k, v);
      pos.push(x, z, y); col.push(cR.r, cR.g, cR.b); pos.push(x, z - th(v), y); col.push(cE.r, cE.g, cE.b); } });
  const T = (k: number, i: number) => (k * W + i) * 2, B = (k: number, i: number) => T(k, i) + 1;
  for (let k = 0; k + 1 < line.length; k++) { for (let i = 0; i < nv; i++) {
      idx.push(T(k, i), T(k, i + 1), T(k + 1, i), T(k + 1, i), T(k, i + 1), T(k + 1, i + 1));
      idx.push(B(k, i), B(k + 1, i), B(k, i + 1), B(k + 1, i), B(k + 1, i + 1), B(k, i + 1)); }
    idx.push(T(k, nv), B(k, nv), T(k + 1, nv), T(k + 1, nv), B(k, nv), B(k + 1, nv));   // (the leading edge)
    idx.push(T(k, 0), T(k + 1, 0), B(k, 0), T(k + 1, 0), B(k + 1, 0), B(k, 0)); }
  for (const k of [0, line.length - 1]) for (let i = 0; i < nv; i++) idx.push(T(k, i), B(k, i), T(k, i + 1), T(k, i + 1), B(k, i), B(k, i + 1));
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  // (the edge, soffit and ends are their own faces: split the mesh so the top's colour does not run into them)
  g = g.toNonIndexed(); const P = g.getAttribute('position'), C = g.getAttribute('color');
  for (let t = 0; t < P.count; t += 3) { let tops = 0; for (let q = 0; q < 3; q++) if (Math.abs(C.getX(t + q) - cR.r) < 1e-4 && Math.abs(C.getY(t + q) - cR.g) < 1e-4 && Math.abs(C.getZ(t + q) - cR.b) < 1e-4) tops++;
    const c = tops === 3 ? cR : cE; for (let q = 0; q < 3; q++) C.setXYZ(t + q, c.r, c.g, c.b); }
  g.computeVertexNormals();
  if (smooth) { // (a swept surface: shade the top by the surface's own slope, so no facet shows)
    const N = g.getAttribute('normal'); const key = (i: number) => `${P.getX(i).toFixed(2)},${P.getY(i).toFixed(2)},${P.getZ(i).toFixed(2)}`; const acc = new Map<string, THREE.Vector3>();
    for (let i = 0; i < P.count; i++) { if (C.getX(i) !== cR.r || N.getY(i) < 0.3) continue; const k = key(i); const v = acc.get(k) ?? new THREE.Vector3(); v.x += N.getX(i); v.y += N.getY(i); v.z += N.getZ(i); acc.set(k, v); }
    for (let i = 0; i < P.count; i++) { if (C.getX(i) !== cR.r || N.getY(i) < 0.3) continue; const v = acc.get(key(i))!.clone().normalize(); N.setXYZ(i, v.x, v.y, v.z); } N.needsUpdate = true; }
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true;
  return m;
}
/** v1.31: raking members (a tree column's boughs) as one mesh: `segs` is x, height, y of each end, six numbers a
 *  member; each is a square prism `w` across. */
function strutMesh(segs: number[], w: number, c: string) {
  const pos: number[] = []; const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < segs.length; i += 6) { const a = new THREE.Vector3(segs[i], segs[i + 1], segs[i + 2]), b = new THREE.Vector3(segs[i + 3], segs[i + 4], segs[i + 5]);
    const ax = b.clone().sub(a); if (ax.lengthSq() < 1e-6) continue; ax.normalize(); const s = new THREE.Vector3().crossVectors(ax, up); if (s.lengthSq() < 1e-6) s.set(1, 0, 0); s.normalize().multiplyScalar(w / 2); const t = new THREE.Vector3().crossVectors(ax, s).normalize().multiplyScalar(w / 2);
    const ring = (o: THREE.Vector3) => [o.clone().add(s).add(t), o.clone().sub(s).add(t), o.clone().sub(s).sub(t), o.clone().add(s).sub(t)]; const A = ring(a), B = ring(b);
    for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; for (const q of [A[k], A[n], B[n], A[k], B[n], B[k]]) pos.push(q.x, q.y, q.z); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.35 })); m.castShadow = true; m.name = 'boughs'; return m;
}
/** A mesh from loose triangles (x, height, y for each corner): `tops` are turned to face up and may be shaded smooth by
 *  `normal`; `walls` are flat and take the edge colour. */
function triMesh(tops: number[], walls: number[], roofC: string, edgeC: string, normal?: (x: number, y: number) => [number, number, number]) {
  for (let t = 0; t < tops.length; t += 9) {   // (wound so the face looks up: a double-sided face is lit by its winding)
    const ax = tops[t + 3] - tops[t], ay = tops[t + 4] - tops[t + 1], az = tops[t + 5] - tops[t + 2], bx = tops[t + 6] - tops[t], by = tops[t + 7] - tops[t + 1], bz = tops[t + 8] - tops[t + 2];
    if (az * bx - ax * bz < 0) for (let k = 0; k < 3; k++) { const q = tops[t + 3 + k]; tops[t + 3 + k] = tops[t + 6 + k]; tops[t + 6 + k] = q; } }
  const pos = [...tops, ...walls]; const cR = new THREE.Color(roofC), cE = new THREE.Color(edgeC); const col: number[] = [];
  for (let i = 0; i < pos.length / 3; i++) { const c = i < tops.length / 3 ? cR : cE; col.push(c.r, c.g, c.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  if (normal) { const N = g.getAttribute('normal'); for (let i = 0; i < tops.length / 3; i++) { const n = normal(pos[i * 3], pos[i * 3 + 2]); N.setXYZ(i, n[0], n[1], n[2]); } N.needsUpdate = true; }
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true;
  return m;
}
/** v1.27: a hub's roof as one skin: set out on its rays from the lantern to the eave, with a fascia round the eave. */
function hubSkin(H: HubRoof, top: number, roofC: string, edgeC: string) {
  const span = H.R * (1 - LANTERN); const nt = H.kind === 'wave' ? Math.max(8, Math.ceil(span / 1.5)) : H.kind === 'dome' ? 9 : 2; const n = H.rays.length;
  const V = (j: number, i: number): [number, number, number] => { const r = H.rays[j % n]; const f = H.fl + ((1 - H.fl) * i) / nt; return [H.c.x + (r.p.x - H.c.x) * f, top + SKIN + H.h(f, r.tri), H.c.y + (r.p.y - H.c.y) * f]; };
  const tops: number[] = []; const walls: number[] = [];
  for (let j = 0; j < n; j++) { for (let i = 0; i < nt; i++) { const a = V(j, i), b = V(j + 1, i), c = V(j, i + 1), e = V(j + 1, i + 1);
      // (a pleat's quad is cut along its fold, so each face is a true plane)
      if (H.rays[j].tri >= H.rays[(j + 1) % n].tri) tops.push(...a, ...b, ...c, ...c, ...b, ...e); else tops.push(...a, ...b, ...e, ...a, ...e, ...c); }
    const a = V(j, nt), b = V(j + 1, nt); walls.push(a[0], top, a[2], b[0], top, b[2], ...a, ...a, b[0], top, b[2], ...b); }
  const smooth = H.kind === 'wave' ? (x: number, y: number): [number, number, number] => { const dx = x - H.c.x, dy = y - H.c.y, r = Math.hypot(dx, dy) || 1; const e = 0.25;
    const sl = (H.at({ x: x + (dx / r) * e, y: y + (dy / r) * e }) - H.at({ x: x - (dx / r) * e, y: y - (dy / r) * e })) / (2 * e); const k = Math.hypot(sl, 1); return [(-sl * dx) / r / k, 1 / k, (-sl * dy) / r / k]; } : undefined;
  const m = triMesh(tops, walls, roofC, edgeC, smooth); m.name = 'hubRoof'; return m;
}
/** v1.27: a free-drawn or cut building's wave or fold as one skin: its floor cut into bands across its long axis (at every
 *  ridge and valley of a fold, so every face is a true plane), each lifted to the roof's height, with a fascia round
 *  every edge of the outline, courtyards included. */
function shellSkin(rings: Pt[][], R: ShellRoof, top: number, S: Style) {
  const tops: number[] = []; const walls: number[] = []; const hz = (p: Pt) => top + SKIN + R.at(p); const qOf = (p: Pt) => (p.x - R.o.x) * R.u.x + (p.y - R.o.y) * R.u.y;
  bandsOf(rings, R.o, R.u, R.qs).forEach((b, bi, all) => { for (const pg of b.polys) {
      const cont = pg.outer.map(p => new THREE.Vector2(p.x, p.y)), holes = pg.holes.map(h => h.map(p => new THREE.Vector2(p.x, p.y))); const flat = [...pg.outer, ...pg.holes.flat()];
      for (const f of THREE.ShapeUtils.triangulateShape(cont, holes)) for (const k of f) { const p = flat[k]; tops.push(p.x, hz(p), p.y); }
      // the fascia: every edge that is the building's own (not one of the cuts between bands)
      for (const ring of [pg.outer, ...pg.holes]) ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; const qp = qOf(p), qq = qOf(q);
        const onCut = (c: number, end: boolean) => !end && Math.abs(qp - c) < 0.03 && Math.abs(qq - c) < 0.03;
        if (onCut(b.q0, bi === 0) || onCut(b.q1, bi === all.length - 1)) return;
        walls.push(p.x, top, p.y, q.x, top, q.y, p.x, hz(p), p.y, p.x, hz(p), p.y, q.x, top, q.y, q.x, hz(q), q.y); }); } });
  const smooth = S.roof === 'wave' ? (x: number, y: number): [number, number, number] => { const sl = R.slope({ x, y }); const k = Math.hypot(sl, 1); return [(-sl * R.u.x) / k, 1 / k, (-sl * R.u.y) / k]; } : undefined;
  const m = triMesh(tops, walls, S.roofC, S.edgeC, smooth); m.name = 'shellRoof'; return m;
}
/** An upright prism on a convex outline: walls and a flat top. */
function prism(pts: Pt[], z0: number, z1: number, c: string, material?: THREE.Material, cap = true) {
  const pos: number[] = []; const idx: number[] = []; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n]; const k = pos.length / 3;
    pos.push(a.x, z0, a.y, b.x, z0, b.y, b.x, z1, b.y, a.x, z1, a.y); idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  if (cap) {
    const t0 = pos.length / 3; let cx = 0, cy = 0; for (const p of pts) { cx += p.x / n; cy += p.y / n; }
    pos.push(cx, z1, cy); for (const p of pts) pos.push(p.x, z1, p.y);
    for (let i = 0; i < n; i++) idx.push(t0, t0 + 1 + ((i + 1) % n), t0 + 1 + i);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, material ?? new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true;
  return m;
}
/** A slab to an outline with holes. */
function extrudeShape(rings: Pt[][], z0: number, z1: number, c: string) {
  const ar = (r: Pt[]) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a); };
  const sorted = [...rings].sort((p, q) => ar(q) - ar(p)); const sh = new THREE.Shape(sorted[0].map(p => new THREE.Vector2(p.x, -p.y)));
  for (const h of sorted.slice(1)) sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p.x, -p.y))));
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false }), new THREE.MeshLambertMaterial({ color: c }));
  m.rotation.x = -Math.PI / 2; m.position.y = z0; m.castShadow = true; m.receiveShadow = true;
  return m;
}
/** Where segment a–b crosses segment p–q, as a fraction along a–b (null if it does not). */
function segT(a: Pt, b: Pt, p: Pt, q: Pt): number | null {
  const r = sub(b, a), s = sub(q, p); const den = r.x * s.y - r.y * s.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((p.x - a.x) * s.y - (p.y - a.y) * s.x) / den, u = ((p.x - a.x) * r.y - (p.y - a.y) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
function flatShape(pts: Pt[], z: number, c: string) {
  const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, -p.y)));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshLambertMaterial({ color: c })); m.rotation.x = -Math.PI / 2; m.position.y = z; m.receiveShadow = true;
  return m;
}
function flatRect(r: Rect, z: number, c: string, opacity = 1) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h), new THREE.MeshLambertMaterial({ color: c, transparent: opacity < 1, opacity }));
  m.rotation.x = -Math.PI / 2; m.position.set(r.x + r.w / 2, lay(z), r.y + r.h / 2); m.receiveShadow = true;
  return m;
}
function lightPools(ps: { p: Pt; r: number }[], mat: THREE.Material) {
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, Math.max(1, ps.length));
  const o = new THREE.Object3D();
  ps.forEach(({ p, r }, i) => { o.position.set(p.x, 0.3, p.y); o.rotation.set(-Math.PI / 2, 0, 0); o.scale.set(r * 2, r * 2, 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.count = ps.length; m.frustumCulled = false;
  return m;
}
function outline(r: Rect, z: number, c: string) {
  return lineLoop([{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }], z, c);
}
function lineLoop(pts: Pt[], z: number, c: string) {
  const p = [...pts, pts[0]].flatMap(q => [q.x, z, q.y]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color: c }));
}
function edgeLines(bs: Box[], opacity: number) {
  const p: number[] = [];
  for (const b of bs) {
    const z = b.z1 + 0.02;
    // (v0.61: a turned box's outline turns with it)
    const c = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }].map(q => (b.rot ? turn(q, { x: b.px ?? b.x + b.w / 2, y: b.py ?? b.y + b.h / 2 }, b.rot) : q));
    for (let i = 0; i < 4; i++) p.push(c[i].x, z, c[i].y, c[(i + 1) % 4].x, z, c[(i + 1) % 4].y);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#7C725F', transparent: true, opacity }));
}
function ring(p: Pt, c: string) {
  const m = new THREE.Mesh(new THREE.RingGeometry(4, 6, 24), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.6, p.y);
  return m;
}
/** Terminal name, a constant size on screen, floating over the site's corner. */
function labelSprite(text: string, st: Site, color: string) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d')!;
  g.font = '900 96px Archivo, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 10; g.strokeStyle = 'rgba(240,232,215,0.9)'; g.strokeText(text, 128, 64); g.fillStyle = color; g.fillText(text, 128, 64);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
  sp.scale.set(0.09, 0.045, 1); sp.position.set(st.x + 20, LEVELS[1].z1 + 18, st.y + 10);
  return sp;
}
/** Free GPU memory for a removed object, except shared materials that live for the whole session. */
function dispose(o: THREE.Object3D, keep: THREE.Material[]) {
  o.traverse(x => {
    const m = x as THREE.Mesh;
    m.geometry?.dispose?.();
    const mt = m.material as THREE.Material | THREE.Material[] | undefined;
    for (const q of Array.isArray(mt) ? mt : mt ? [mt] : []) {
      if (keep.includes(q)) continue;
      (q as THREE.SpriteMaterial).map?.dispose(); q.dispose();
    }
  });
}
