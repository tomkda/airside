// Boot, save/load and the frame loop.
import { Sim } from './sim';
import { Renderer } from './render';
import { UI, money, Controls } from './ui';
import { World, newWorld, migrateWorld } from './world';
import { sampleWorld, starterWorld } from './sample';
import type { UnlockId, Offer, Deal, Bank } from './config';
import { BANK, ROUTES } from './config';

declare const __VERSION__: string;   // from package.json, set by scripts/build.mjs
const KEY = 'airport-builder-alpha-v3';
interface Save { world: World; staff: Sim['staff']; slotPrice: number; moneyOn: boolean; money: number; calDays: number; rep: number; goals?: string[]; unlocked?: string[]; bestPax?: number; offer?: Offer | null; deals?: Record<string, Deal>; banks?: Bank[]; /** v1.06: the share of the region's demand its routes reach (absent: established, 1) */ routes?: number; /** v0.60: the day count deals and banks end by */ day?: number }

type Hot = { data?: Save; ready?: (fn: (d: Save | Record<string, never>) => void) => void; snapshot?: (fn: () => Save) => void };
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;

function readSave(): Save | null {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) as Save : null; } catch { return null; }
}

function start(restored: Save | null) {
  const saved = restored ?? readSave();
  // (v0.98: a new game opens on the small starter airport; `?sample` in the address opens the large sample, as the browser checks do)
  const world = saved?.world?.ways ? migrateWorld(saved.world) : /[?&]sample\b/.test(location.search) ? sampleWorld() : starterWorld();
  const sim = new Sim(world, 7);
  // (v1.06: a new game's airport is young; the sample, and any older save, is established)
  sim.routes = saved ? (Number.isFinite(saved.routes) ? Math.max(ROUTES.start, Math.min(1, saved.routes!)) : 1) : /[?&]sample\b/.test(location.search) ? 1 : ROUTES.start;
  if (saved) {
    sim.staff = saved.staff; sim.slotPrice = saved.slotPrice; sim.moneyOn = saved.moneyOn;
    sim.money = saved.money; sim.calDays = saved.calDays; sim.rep = saved.rep;
    sim.goalsDone = new Set(Array.isArray(saved.goals) ? saved.goals : []);
    sim.unlocked = new Set((Array.isArray(saved.unlocked) ? saved.unlocked : []) as UnlockId[]); sim.bestPax = saved.bestPax ?? 0;
    sim.staff.officers ??= 0; sim.offer = saved.offer ?? null; sim.deals = saved.deals ?? {}; if (Number.isFinite(saved.day) && saved.day! >= 0) sim.day = Math.floor(saved.day!);
    sim.banks = Array.isArray(saved.banks) ? saved.banks.filter(b => b && typeof b.airline === 'string' && Number.isFinite(b.id) && BANK.slots.some(q => q.hour === b.hour) && Number.isFinite(b.n) && Number.isFinite(b.until)).map(b => ({ ...b, n: Math.max(2, Math.min(12, Math.round(b.n))) })) : [];
    sim.relayout(); sim.startDay();
  }
  const ver = document.getElementById('version'); if (ver) ver.textContent = `AIRSIDE v${typeof __VERSION__ === 'string' ? __VERSION__ : 'dev'}`;
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const ren = new Renderer(canvas);
  ren.resize();

  const snapshot = (): Save => ({ world: sim.world, staff: sim.staff, slotPrice: sim.slotPrice, moneyOn: sim.moneyOn, money: sim.money, calDays: sim.calDays, rep: sim.rep, goals: [...sim.goalsDone], unlocked: [...sim.unlocked], bestPax: sim.bestPax, offer: sim.offer, deals: sim.deals, banks: sim.banks, day: sim.day, routes: sim.routes });
  const ctl: Controls = {
    speed: 4, paused: false,
    save() { try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch { /* storage unavailable: play on */ } },
    loadSample() { reset(sampleWorld(), 1); ui.toast('Sample airport loaded'); },
    loadStarter() { reset(starterWorld()); ui.toast('Starter airport loaded'); },
    clearSite() { reset(newWorld()); ui.toast('Site cleared. Draw a runway to begin.'); ui.setTool('runway'); },
  };
  function reset(w: World, routes = ROUTES.start) {
    sim.routes = routes; sim.routesNote = '';
    sim.world = w; sim.money = 420_000_000; sim.calDays = 0; sim.day = 0; sim.rep = 1; sim.history = []; sim.log = []; sim.goalsDone = new Set(); sim.unlocked = new Set(); sim.los.clear(); sim.losLast.clear(); sim.bagDay.clear(); sim.bagLast.clear(); sim.ground.clear(); sim.groundLast.clear(); sim.bestPax = 0; sim.offer = null; sim.deals = {}; sim.banks = [];
    sim.relayout(); sim.startDay(); ui.adoptStands();
    ren.selected = null; ui.focusAirport(); ui.refresh(true); ctl.save();
  }
  const ui = new UI(sim, ren, ctl);
  ui.adoptStands();   // (v0.56: the gates an older save has are its built stands)
  sim.onGoal = g => ui.celebrate(g);
  sim.onUnlock = u => ui.unlockedNow(u);
  sim.onOffer = o => { ui.toast(`Offer: ${o.title}. See Operations.`); if (ui.tab === 'ops') ui.refresh(true); };
  ui.focusAirport();
  hot?.snapshot?.(snapshot);

  sim.onDayEnd = r => {
    const s = r.stats;
    ui.toast(`${r.label} closed · ${s.paxDep + s.paxArr} pax · satisfaction ${r.sat.toFixed(0)} · ${money(r.profit)}/day${r.periodDays > 1 ? ` × ${r.periodDays}` : ''}`, r.sat < 60 || s.missed > 20 ? 'warn' : 'info');
    if (sim.moneyOn && sim.money < 0) ui.toast('The airport is in debt. Cut costs or raise slot fees.', 'bad');
    ctl.save();
    if (ui.tab === 'report') ui.refresh(true);
    ui.snd.dayEnd();
  };

  // v0.12 sound: a jet's roar as it starts its takeoff roll or touches down, by how near the view is
  const jetState = new Map<number, string>();
  const listen = () => {
    const cam = ren.cam; const span = 900 / cam.zoom;
    for (const f of sim.flights) {
      const was = jetState.get(f.id); if (was === f.state) continue;
      jetState.set(f.id, f.state);
      if (was === undefined || ctl.speed > 16 || (f.state !== 'takeoff' && f.state !== 'roll')) continue;
      const far = Math.hypot(f.x - cam.x, f.y - cam.y) / span;
      ui.snd.jet(Math.max(0, Math.min(1, 1.3 - far * 0.6)) * Math.max(0.3, Math.min(1, cam.zoom / 0.6)), f.state === 'roll');
    }
    if (jetState.size > 400) for (const id of jetState.keys()) if (!sim.flights.some(f => f.id === id)) jetState.delete(id);
    ui.snd.ambience(Math.min(1, sim.pax.length / 1500), Math.max(0, Math.min(1, (cam.zoom - 0.3) / 2)), ctl.paused);
  };

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    ui.frame();                                // v0.19: a shape being dragged rebuilds the layout once a frame
    if (!ctl.paused && !ctl.hold) {
      let left = ctl.speed * dt;               // speed = sim minutes per real second
      while (left > 0) { const st = Math.min(0.25, left); sim.step(st); left -= st; }
    }
    ui.track();                                // v1.29: the view keeps up with a pinned passenger
    ren.draw(sim);
    ui.hud();
    listen();
    requestAnimationFrame(frame);
  };
  window.addEventListener('resize', () => ren.resize());
  requestAnimationFrame(frame);
  (window as unknown as { __game: unknown }).__game = { sim, ren, ui, ctl };
}

const boot = () => {
  const go = () => { if (hot?.ready) hot.ready(d => start((d as Save)?.world ? d as Save : null)); else start(null); };
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts?.ready) Promise.race([fonts.ready, new Promise(r => setTimeout(r, 1500))]).then(go); else go();
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
