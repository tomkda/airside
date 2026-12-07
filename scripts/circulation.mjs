// v1.32: circulation. Rooms are rooms: on seven buildings a day is flown and every two minutes each walking passenger
// is looked for inside a shop, a restroom core or a gate lounge that is not theirs. Exits 1 if a check fails.
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const entry = `
import { sampleWorld, starterWorld } from './src/sample';
import { Sim } from './src/sim';
import { pointInPoly } from './src/geom';
import { OWN_USE } from './src/world';
import { CIRC } from './src/config';
let bad = 0;
const check = (what, ok) => { if (!ok) { bad++; console.log('   FAIL: ' + what); } };
const offs = Array.from({ length: 20 }, (_, i) => 'n' + i);
const conc = (w, o) => w.zones.push({ id: w.nextId++, type: 'concourse', level: 1, tier: 0, cls: 2, ...o });
const CASES = {
  'the sample': w => {},
  'the starter': w => {},
  'the sample with an atrium': w => { w.zones.find(z => z.type === 'checkin').atrium = true; },
  'the sample with a wide atrium and four banks': w => { const h = w.zones.find(z => z.type === 'checkin'); h.atrium = true; h.atriumWide = true; h.banks = 4; },
  'the sample with one bank': w => { w.zones.find(z => z.type === 'checkin').banks = 1; },
  'the starter with an atrium': w => { w.zones.find(z => z.type === 'checkin').atrium = true; },
  'a pier at 20 degrees': w => { conc(w, { x: 3368, y: 2693, w: 400, h: 50, rot: 20 * Math.PI / 180 }); },
  'a round hub and a pier': w => { conc(w, { x: 3395, y: 2585, w: 150, h: 150, sides: 32 }); conc(w, { x: 3500, y: 2720, w: 400, h: 50, rot: 20 * Math.PI / 180 }); },
  'a bent pier': w => { conc(w, { x: 3368, y: 2693, w: 500, h: 50, rot: 20 * Math.PI / 180, bend: 120 }); },
  'a tapered pier': w => { conc(w, { x: 3368, y: 2688, w: 500, h: 60, rot: 20 * Math.PI / 180, taper: 40 }); },
  'a free-drawn building': w => { conc(w, { x: 3440, y: 2560, w: 320, h: 240, poly: [{ x: 3440, y: 2600 }, { x: 3700, y: 2560 }, { x: 3760, y: 2760 }, { x: 3480, y: 2800 }] }); },
};
const shrink = (pts, k) => { const c = { x: pts.reduce((t, p) => t + p.x, 0) / pts.length, y: pts.reduce((t, p) => t + p.y, 0) / pts.length }; return pts.map(p => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k })); };
for (const [name, prep] of Object.entries(CASES)) {
  const w = name.startsWith('the starter') ? starterWorld() : sampleWorld(); prep(w);
  // (with another building on it, the sample's own gates are switched off so that the flights use the new one)
  if (w.zones.filter(z => z.type === 'concourse').length > 1) w.zones.find(z => z.type === 'concourse').off = offs;
  const s = new Sim(w, 7); s.moneyOn = false; s.relayout(); s.startDay(); const d = s.d;
  const shops = [], cores = [], lounges = [];
  for (const [, list] of d.shops) for (const sh of list) { if (sh.pts.length < 3 || sh.court || sh.tenant === 'dutyfree' || (sh.use && OWN_USE[sh.use])) continue; shops.push({ sh, lv: sh.zone.level, pts: shrink(sh.pts, 0.9) }); }
  for (const z of d.zones) if (z.type === 'concourse') for (const it of d.frames.get(z.id)?.items ?? []) { if (!it.closed || it.pts.length < 3) continue;
    if (it.k === 'wc') cores.push({ lv: z.level, pts: shrink(it.pts, 0.9) });
    if (it.k === 'hold') lounges.push({ lv: z.level, pts: shrink(it.pts, 0.8), gates: d.gates.filter(g => g.zone.id === z.id && pointInPoly(g.door, shrink(it.pts, 1.5))).map(g => g.id) }); }
  const blocks = d.circ.rooms().filter(r => r.hall).map(r => ({ lv: r.level, pts: shrink(r.pts, 0.9) })); let inBlock = 0;
  const wells = d.circ.rooms().filter(r => r.well).map(r => ({ lv: r.level, pts: shrink(r.pts, 0.9) })); const banks = d.cores.filter(k => k.run).length; const joins = d.cores.filter(k => !k.kerb).length; let inWell = 0, riding = 0;
  const voids = d.cores.filter(k => k.void).map(k => shrink(k.void, 0.92)); let inVoid = 0;
  let walk = 0, inShop = 0, inCore = 0, inLounge = 0, wait = 0, waitOut = 0, next = 0; const d0 = s.day; let st = null; s.onDayEnd = r => { st = r.stats; };
  while (s.day === d0) { s.step(0.25); if (s.t < next) continue; next = s.t + 2;
    for (const p of s.pax) {
      if (voids.length && p.level === 1 && p.esc === undefined && !p.ride && p.stage !== 'done' && voids.some(v => pointInPoly(p, v))) inVoid++;
      if (p.stage === 'dwell') { wait++; if (shops.some(r => r.lv === p.level && pointInPoly(p, r.pts)) || cores.some(r => r.lv === p.level && pointInPoly(p, r.pts))) waitOut++; continue; }
      if (p.stage !== 'walk' || p.ride) continue; if (p.esc !== undefined) { riding++; continue; } walk++;
      if (wells.some(r => r.lv === p.level && pointInPoly(p, r.pts))) inWell++;
      // (out of the shop they were in, by its door, is no fault)
      if (shops.some(r => r.lv === p.level && pointInPoly(p, r.pts) && !(p.path[0] && Math.hypot(p.path[0].x - r.sh.door.x, p.path[0].y - r.sh.door.y) < 0.2))) inShop++;
      if (cores.some(r => r.lv === p.level && pointInPoly(p, r.pts))) inCore++;
      if (blocks.some(r => r.lv === p.level && pointInPoly(p, r.pts))) inBlock++;
      // (their own gate's lounge, the one their aircraft came in at, or for a connection the one they came in at)
      const g = p.flight.gate; if (!p.xfer && g && lounges.some(r => r.lv === p.level && r.gates.length && !r.gates.includes(g.id) && pointInPoly(p, r.pts))) inLounge++;
    } }
  const T = d.terminals[0]; const gates = d.gates.length;
  console.log(name + ': ' + (T && T.active ? 'open' : 'CLOSED') + ', ' + gates + ' gates, ' + shops.length + ' rooms let or to let, ' + cores.length + ' cores, ' + lounges.length + ' lounges | ' + walk + ' walking samples: ' + inShop + ' in a shop, ' + inCore + ' in a core, ' + inLounge + ' in another gate\\'s lounge | ' + wait + ' waiting: ' + waitOut + ' in a shop or core | ' + blocks.length + ' blocks of hall equipment, ' + inBlock + ' walking through one | ' + banks + ' of ' + joins + ' changes of level are escalator banks, ' + st.esc.rides + ' rides (' + st.esc.lift + ' by lift), ' + st.esc.held + ' waited to step on, ' + (st.esc.worst * 60).toFixed(0) + ' s at most, ' + riding + ' seen riding, ' + inWell + ' walking through a well | walks with a room in the way ' + d.circ.round + ', no way round ' + d.circ.none + ' | missed ' + st.missed + ' stranded ' + st.stranded);
  check(name + ': the terminal is open and flies', T && T.active && st.paxDep + st.paxArr > 500 && st.stranded === 0);
  check(name + ': nobody walks through a shop or a restroom core', walk > 5000 && inShop === 0 && inCore === 0);
  check(name + ': nobody walks through a check-in island, a security lane, a carousel or a booth', blocks.length > 10 && inBlock === 0);
  check(name + ': every change of level is a bank of escalators that is ridden, a twelfth by lift, and nobody walks across its well', banks === joins && banks >= 1 && st.esc.rides > 1000 && st.esc.lift > st.esc.rides / 20 && st.esc.lift < st.esc.rides / 6 && riding > 50 && inWell === 0);
  check(name + ': nobody waits over three minutes to step on to an escalator', st.esc.worst < 3);
  check(name + ': nobody waits for a flight inside a shop', wait > 5000 && waitOut === 0);
  check(name + ': at most one walking sample in two hundred is in another gate\\'s lounge', inLounge <= walk / 200);
  check(name + ': a way round was found for all but one walk in two hundred', d.circ.round > 100 && d.circ.none <= d.circ.round / 200);
  // v1.36: an atrium: the hall's floor is open round its middle bank, nothing is fitted in the opening, nobody stands
  // or walks in it on the upper level, and everyone who changes level there rides through it
  if (name.includes('atrium')) { const hall = w.zones.find(z => z.type === 'checkin'); const open = d.cores.filter(k => k.void && k.hall === hall.id); const ar = open.reduce((t, k) => t + Math.abs(k.void.reduce((a, q, i) => { const n = k.void[(i + 1) % k.void.length]; return a + q.x * n.y - n.x * q.y; }, 0)) / 2, 0);
    const inHall = open.every(k => k.void.every(q => q.x > hall.x + 2 && q.x < hall.x + hall.w - 2 && q.y > hall.y + 2 && q.y < hall.y + hall.h - 2));
    const fitted = (d.frames.get(hall.id)?.items ?? []).filter(it => it.closed && it.pts.length >= 3 && open.some(k => pointInPoly({ x: it.pts.reduce((t, q) => t + q.x, 0) / it.pts.length, y: it.pts.reduce((t, q) => t + q.y, 0) / it.pts.length }, k.void))).length;
    const tapes = (d.frames.get(hall.id)?.items ?? []).filter(it => (it.k === 'maze' || it.k === 'stanchion') && it.pts.some(q => open.some(k => pointInPoly(q, shrink(k.void, 0.92))))).length;
    console.log('   atrium: ' + open.length + ' opening of ' + Math.round(ar) + ' m2, ' + fitted + ' items and ' + tapes + ' tapes in it, ' + inVoid + ' samples standing in it, ' + (st.needs.atrium ?? 0) + ' rode through it');
    check(name + ': the hall has an opening of 150 m2 or more round its middle bank, inside its walls', open.length >= 1 && ar >= 150 && inHall);
    check(name + ': no desk, kiosk or queue tape stands in the opening, and nobody walks or waits in it', fitted === 0 && tapes === 0 && inVoid === 0);
    check(name + ': passengers ride through it', (st.needs.atrium ?? 0) > 300); }
  else check(name + ': with no atrium there is no opening', d.cores.every(k => !k.void));
  // v1.38: the number of banks along the hall is the player's where set, and a wide atrium opens further
  { const hall = w.zones.find(z => z.type === 'checkin'); const mid = d.cores.filter(k => k.run && !k.frontage && k.hall === hall.id); const ar = mid.reduce((t, k) => t + (k.void ? Math.abs(k.void.reduce((a, q, i) => { const n = k.void[(i + 1) % k.void.length]; return a + q.x * n.y - n.x * q.y; }, 0)) / 2 : 0), 0);
    if (hall.banks) { console.log('   banks: ' + mid.length + ' along the hall for ' + hall.banks + ' asked' + (hall.atriumWide ? ', ' + Math.round(ar / Math.max(1, mid.length)) + ' m2 an opening' : ''));
      check(name + ': the hall has the number of banks that was set, 45 m apart or more', mid.length === hall.banks && mid.every((k, i) => mid.every((q, j) => i === j || Math.hypot(k.x - q.x, k.y - q.y) >= 45)));
      if (hall.atriumWide) check(name + ': a wide atrium opens 450 m2 or more a bank', mid.every(k => k.void && k.wide) && ar / mid.length >= 450); } }
}
// the band of lots: a mouth at each door from security, the lots beside it splayed, and a way through to every lounge
{ const w = sampleWorld(); const s = new Sim(w, 7); s.relayout(); const d = s.d; const c = w.zones.find(z => z.type === 'concourse'), sec = w.zones.find(z => z.type === 'security');
  const lots = (d.shops.get(c.id) ?? []).filter(q => !q.court);
  // the doors between security and the concourse, as the walking network has them
  const lo = Math.max(c.x, sec.x), hi = Math.min(c.x + c.w, sec.x + sec.w); const k = Math.max(1, Math.min(4, Math.floor((hi - lo) / 80))); const doors = Array.from({ length: k }, (_, i) => lo + (i + 0.5) * (hi - lo) / k);
  const south = lots.filter(q => q.side === 'B'); const clearAt = x => !south.some(q => Math.min(...q.pts.map(p => p.x)) < x + CIRC.mouthMin / 2 - 0.1 && Math.max(...q.pts.map(p => p.x)) > x - CIRC.mouthMin / 2 + 0.1 && q.pts.every(p => Math.abs(p.x - x) < 40) && pointInPoly({ x, y: (q.pts[0].y + q.pts[2].y) / 2 }, q.pts));
  const splayed = south.filter(q => { const xs = q.pts.map(p => p.x); return Math.abs((xs[1] - xs[0]) - (xs[2] - xs[3])) > 1; }).length;
  const north = lots.filter(q => q.side === 'A').sort((a, b) => a.u0 - b.u0); let aisles = 0; for (let i = 0; i + 1 < north.length; i++) { const gap = Math.min(...north[i + 1].pts.map(p => p.x)) - Math.max(...north[i].pts.map(p => p.x)); if (gap > CIRC.aisle - 0.2) aisles++; }
  const ng = d.gates.filter(g => g.zone.id === c.id && g.key[0] === 'n').length;
  console.log('the sample\\'s lot band: ' + doors.length + ' doors from security, each with a mouth ' + doors.every(clearAt) + ', ' + splayed + ' lots splayed beside them | ' + aisles + ' ways through the north band for ' + ng + ' gates');
  check('the lot band is open in front of every door from security, with the lots beside each mouth splayed', doors.length >= 1 && doors.every(clearAt) && splayed >= doors.length);
  check('there is a way through the band of lots for every gate lounge behind it, or one between each two', aisles >= Math.ceil(ng / 2) - 1 && aisles >= 4);
}
// v1.35: queues stand in line: with security at two lanes and check-in at six desks, everyone queuing inside a module
// stands on the line of one of its mazes, and the mazes of a module fill together
{ const w = sampleWorld(); w.zones.find(z => z.type === 'security').staff = 2; w.zones.find(z => z.type === 'checkin').staff = 6;
  const s = new Sim(w, 7); s.moneyOn = false; s.relayout(); s.startDay(); const d = s.d;
  const segD = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y; const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); };
  const mz = {}; for (const z of d.zones) if (z.type === 'security' || z.type === 'checkin') mz[z.id] = (d.frames.get(z.id)?.items ?? []).filter(it => it.k === 'maze').map(it => it.pts);
  const onLine = (p, lines) => lines.some(l => l.some((q, i) => i && segD(p, l[i - 1], q) < 0.5));
  let inLine = 0, off = 0, peak = 0, used = 0, next = 0, close = 0; const d0 = s.day;
  while (s.day === d0 && s.t < 12 * 60) { s.step(0.25); if (s.t < next) continue; next = s.t + 5;
    for (const [id, lines] of Object.entries(mz)) { const pr = s.procs.get(+id); if (!pr) continue; const room = s.queueRoom(pr); const q = pr.queue.filter(p => p.stage === 'queue' && p.qLine >= 0);
      // (only those who have reached their place: someone shuffling up is between two)
      const there = q.filter((p, i) => { const sl = s.queuePlace(pr, p); return Math.hypot(p.x - sl.x, p.y - sl.y) < 0.3; });
      for (const p of there) { if (onLine(p, lines)) inLine++; else off++; }
      { const pl = q.map(p => s.queuePlace(pr, p)); for (let i = 1; i < pl.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(pl[i].x - pl[j].x, pl[i].y - pl[j].y) < 0.5) close++; }
      if (q.length > peak) { peak = q.length; used = lines.filter(l => q.some(p => onLine(p, [l]))).length; } } }
  const nm = Object.values(mz).reduce((t, l) => t + l.length, 0);
  console.log('queues in line: ' + nm + ' mazes in security and check-in | ' + inLine + ' samples of someone standing in a queue, ' + off + ' off the line, ' + close + ' pairs of places under half a metre apart | the longest queue (' + peak + ') stood in ' + used + ' mazes');
  check('security and check-in have mazes, everyone queuing stands on the line of one, no two on one spot, and a long queue is shared between several', nm >= 8 && inLine > 2000 && off === 0 && close === 0 && peak > 60 && used >= 3);
}
console.log(bad ? bad + ' checks FAILED' : 'all checks passed'); if (bad) process.exit(1);
`;
const dir = mkdtempSync(join(tmpdir(), 'circ-'));
const out = join(dir, 'run.mjs');
await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
await import(out);
