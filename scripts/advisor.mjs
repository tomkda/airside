// v0.59: the advisor: what holds the airport back, worst first, each with its upgrade. Exits 1 if a check fails.
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const entry = `
import { derive } from './src/world';
import { sampleWorld } from './src/sample';
import { Sim } from './src/sim';
import { advise } from './src/advisor';
import { rapidExit, secondRunway } from './src/airfield';
let bad = 0;
const check = (what, ok) => { if (!ok) { bad++; console.log('   FAIL: ' + what); } };
const day = (w, prep) => { const sim = new Sim(w, 7); sim.relayout(); if (prep) prep(sim); sim.startDay(); const d0 = sim.day; while (sim.day === d0) sim.step(0.25); return sim; };
const show = (name, list) => console.log(name + ':', list.length ? list.map(a => a.kind + ' "' + a.title + '"').join(' | ') : 'nothing');

// 1. the sample as it stands
{ const sim = day(sampleWorld()); const A = advise(sim); show('sample after a day', A);
  console.log('   plan:', sim.plan.scheduled + '/' + sim.plan.demand, sim.plan.limit, '| turned away: gates', sim.plan.rejectedGates, 'runway', sim.plan.rejectedRunway, 'aircraft', sim.plan.rejectedAircraft);
  check('it never advises building stands or a parallel where nothing was turned away or held', !A.some(a => a.kind === 'stands' || a.kind === 'parallel' || a.kind === 'extend'));
  check('every piece of advice says why', A.every(a => a.why.length > 30 && a.title.length > 3)); }

// 2. only four stands built: flights are turned away for gates, and there is room for more
{ const w = sampleWorld(); const d = derive(w); const c = w.zones.find(z => z.type === 'concourse');
  c.stands = d.gateSlots.filter(s => s.zone.id === c.id && s.on).slice(0, 4).map(s => ({ x: s.door.x, y: s.door.y, paid: 0, cls: s.cls }));
  // (and a bank asked for, so that whatever the day's dice, more aircraft want stands at once than there are)
  const sim = day(w, q => { q.addBank('meridian', 7); }); const A = advise(sim); show('four stands built, and a bank of eight', A);
  console.log('   gates', sim.d.gates.length, '| turned away for gates', sim.plan.rejectedGates, '| places left', sim.d.gateSlots.filter(s => !s.on).length);
  const st = A.find(a => a.kind === 'stands');
  check('flights turned away for gates bring the advice to build stands, first in the list', sim.plan.rejectedGates > 0 && !!st && A[0] === st && st.n >= 1 && st.n <= sim.d.gateSlots.filter(s => !s.on).length); }

// 3. every place built and still short: lengthen the concourse
{ const w = sampleWorld(); const c = w.zones.find(z => z.type === 'concourse'); c.x = 3000; c.w = 200;
  const d = derive(w); c.stands = d.gateSlots.filter(s => s.zone.id === c.id).map(s => ({ x: s.door.x, y: s.door.y, paid: 0, cls: s.cls }));
  // (with a bank asked for, as in the case above: whatever the day's dice, more aircraft want stands at once than it has)
  const sim = day(w, q => { q.addBank('meridian', 7); }); const A = advise(sim); show('a 200 m concourse, every stand built, and a bank of eight', A);
  console.log('   gates', sim.d.gates.length, '| turned away for gates', sim.plan.rejectedGates);
  check('with no place left the advice is to lengthen the concourse', sim.plan.rejectedGates > 0 && A.some(a => a.kind === 'extend' && a.zone === c.id)); }

// 4. one link to the runway: a parallel to it
{ const w = sampleWorld(); const links = w.ways.filter(q => q.kind === 'taxi' && Math.abs(q.a.y - 2300) < 1); const keep = links.find(q => q.a.x === 3200);
  w.ways = w.ways.filter(q => !links.includes(q) || q === keep);
  const sim = day(w); const A = advise(sim); show('one link to the runway', A);
  check('aircraft standing nose to nose on the link bring the advice to lay a parallel to it', A.some(a => a.kind === 'parallel' && a.way === keep.id)); }

// 5. security short of staff: hire for it
{ const w = sampleWorld(); const sim = day(w, s => { s.staff.screeners = 6; }); const A = advise(sim); show('six screeners (two lanes)', A);
  const st = A.find(a => a.kind === 'staff');
  check('a queue past its limit with lanes unstaffed brings the advice to hire, with how many', !!st && st.pool === 'screeners' && st.n >= 3 && st.n % 3 === 0); }
// 6. a security checkpoint with room for two lanes, both staffed: it is too small, and the advice is to enlarge it
{ const w = sampleWorld(); const sec = w.zones.find(z => z.type === 'security'); sec.x = 3042; sec.w = 16; sec.units = undefined;
  const sim = day(w, s => { s.staff.screeners = 60; }); const A = advise(sim); show('a 16 m wide security checkpoint', A);
  const L = sim.d.units.get(sec.id); console.log('   lanes that fit:', L.max, '| staffed', sim.procs.get(sec.id).servers);
  check('a module with every desk at work and no room for more brings the advice to enlarge or upgrade it', A.some(a => a.kind === 'grow' && a.zone === sec.id)); }
// 7. a runway with no exit where landing aircraft slow, and more flights wanted than it takes: a rapid exit
{ const w = sampleWorld(); w.ways = w.ways.filter(q => !(q.kind === 'taxi' && Math.abs(q.a.y - 2300) < 1 && Math.abs(q.a.x - 3200) < 900));
  // (on a day of fog, when the runway takes 60% of its rate: the first one that seed has)
  let sim, k = 0; do { k++; sim = new Sim(w, 7); sim.relayout(); sim.addBank('meridian', 7); sim.addBank('larkspur', 7); sim.day = k; sim.startDay(); } while (sim.weather !== 'fog' && k < 200);
  { const d0 = sim.day; while (sim.day === d0 && sim.t % 1440 < 1425) sim.step(0.25); }
  const A = advise(sim); show('no exit in the stretch, two banks in one hour and fog (day ' + k + ')', A);
  console.log('   turned away for the runway', sim.plan.rejectedRunway, '| gates', sim.plan.rejectedGates);
  const ex = A.find(a => a.kind === 'exit');
  check('flights turned away for the runway bring the advice to add a rapid exit, not a second runway', sim.plan.rejectedRunway > 0 && !!ex && ex.runway === sim.d.runways[0].rw.id && !A.some(a => a.key === 'runway' || a.kind === 'runway2'));
  // 8 (v0.87). with every exit that counts laid, the advice is a second runway, and it can be laid in one step
  let laid = 0; for (;;) { const x = rapidExit(w, sim.d, sim.d.runways[0], sim.d.aprons); if ('why' in x || laid > 6) break; w.ways.push({ id: w.nextId++, kind: 'taxi', a: x.way.a, b: x.way.b, cls: x.way.cls, lanes: 0 }); sim.relayout(); laid++; }
  const A2 = advise(sim); const r2 = A2.find(a => a.kind === 'runway2'); show('the same with ' + laid + ' exits laid', A2);
  check('with every exit laid the advice is a second runway that can be laid in one step', laid >= 1 && !!r2 && r2.runway === sim.d.runways[0].rw.id && !A2.some(a => a.kind === 'exit'));
  const cap0 = sim.capacityPerHour(sim.d.runways), turned0 = sim.plan.rejectedRunway; const x = secondRunway(w, sim.d, sim.d.runways[0], sim.d.aprons);
  if (!('why' in x)) { w.runways.push({ id: w.nextId++, a: x.a, b: x.b }); for (const l of x.links) w.ways.push({ id: w.nextId++, kind: 'taxi', a: l.a, b: l.b, cls: l.cls, lanes: 0 }); sim.relayout(); }
  const cap1 = sim.capacityPerHour(sim.d.runways); const again = secondRunway(w, sim.d, sim.d.runways[0], sim.d.aprons);
  console.log('   a second runway:', 'why' in x ? x.why : 'laid ' + x.sep + ' m off with ' + x.links.length + ' links, $' + Math.round(x.cost / 1e6) + 'M | the airfield takes ' + cap1 + ' an hour (was ' + cap0 + ') | a second ask: ' + ('why' in again ? again.why : 'laid again'));
  check('it is laid parallel 760 m off on the side away from the terminal, with taxiways from each end, and a second ask is refused', !('why' in x) && x.sep === 760 && x.a.y < 2300 && x.links.length === 4 && sim.d.runways.length === 2 && 'why' in again);
  check('its taxiways go round the ends of the first runway, 110 m beyond each threshold, so no taxi route crosses a runway', !('why' in x) && x.links.filter(l => Math.abs(l.b.y - 2300) < 1 && (l.b.x < 1900 - 100 || l.b.x > 4500 + 100)).length === 2 && sim.d.hotspots.length === 0);
  check('the airfield then takes at least half as much again an hour, and both runways reach the gates', cap1 >= cap0 * 1.5 && sim.d.runways.every(r => r.cls >= 0) && !advise(sim).some(a => a.kind === 'runway2'));
  // v0.88: the pair works segregated: landings on the runway further from the stands, take-offs on the nearer
  const land = {}, off = {}; const seenL = new Set(), seenT = new Set(); const far = sim.d.runways.reduce((m, r) => (r.rw.a.y < m.rw.a.y ? r : m)), near = sim.d.runways.find(r => r !== far);
  { const d0 = sim.day; while (sim.day === d0) sim.step(0.25); const d1 = sim.day; while (sim.day === d1 && sim.t % 1440 < 1425) { sim.step(0.25);
      for (const f of sim.flights) { if (!f.rw) continue; if (f.state === 'roll' && !seenL.has(f.id)) { seenL.add(f.id); land[f.rw.rw.id] = (land[f.rw.rw.id] || 0) + 1; } if (f.state === 'takeoff' && !seenT.has(f.id)) { seenT.add(f.id); off[f.rw.rw.id] = (off[f.rw.rw.id] || 0) + 1; } } } }
  console.log('   the pair, next day: landings ' + (land[far.rw.id] || 0) + ' on the outer runway and ' + (land[near.rw.id] || 0) + ' on the inner | take-offs ' + (off[near.rw.id] || 0) + ' on the inner and ' + (off[far.rw.id] || 0) + ' on the outer');
  check('nine in ten landings are on the outer runway and nine in ten take-offs on the inner', (land[far.rw.id] || 0) >= 0.9 * seenL.size && (off[near.rw.id] || 0) >= 0.9 * seenT.size && seenL.size > 20 && seenT.size > 20);
  console.log('   the next day: turned away for the runway', sim.plan.rejectedRunway, '(was ' + turned0 + ') | cancelled', sim.stats.cancelled ?? 0, '| stand-offs', sim.stats.ground.standoffs, 'tows', sim.stats.ground.tows);
  check('and the next day fewer flights are turned away for the runway', sim.plan.rejectedRunway < turned0); }
// 9 (v0.89). the pair is not worked segregated at the price of a long taxi: with the outer runway's west end-around gone,
// landing aircraft would have to back-taxi its length, so they land on the inner runway
{ const w = sampleWorld(); const sim = new Sim(w, 7); sim.relayout(); const x = secondRunway(w, sim.d, sim.d.runways[0], sim.d.aprons);
  w.runways.push({ id: w.nextId++, a: x.a, b: x.b }); for (const l of x.links) if (l.a.x > 3000 || l.b.x > 3000) w.ways.push({ id: w.nextId++, kind: 'taxi', a: l.a, b: l.b, cls: l.cls, lanes: 0 });
  sim.relayout(); const far = sim.d.runways.reduce((m, r) => (r.rw.a.y < m.rw.a.y ? r : m)); const land = {}; const seen = new Set(); sim.startDay(); const d0 = sim.day;
  while (sim.day === d0 && sim.t % 1440 < 1425) { sim.step(0.25); for (const f of sim.flights) if (f.rw && f.state === 'roll' && !seen.has(f.id)) { seen.add(f.id); land[f.rw.rw.id] = (land[f.rw.rw.id] || 0) + 1; } }
  const g = sim.stats.ground; console.log('a pair whose outer runway has one way off: landings on the outer runway ' + (land[far.rw.id] || 0) + ' of ' + seen.size + ' | taxi ' + (g.taxi / Math.max(1, g.moves)).toFixed(1) + ' min a movement | stand-offs ' + g.standoffs);
  check('where the outer runway is a long taxi from the stands, landings stay on the inner one', seen.size > 15 && (land[far.rw.id] || 0) <= seen.size * 0.2 && g.taxi / Math.max(1, g.moves) < 5); }
// v0.93: the car park. None: a lot is advised, sized by the day; a small one that fills: a deck or a second lot
{ const w = sampleWorld(); w.zones = w.zones.filter(z => z.type !== 'parking'); const sim = day(w); const A = advise(sim); show('the sample with no car park', A);
  const c = A.find(a => a.kind === 'park'); console.log('   ' + (c ? c.title + ': ' + c.n + ' stalls advised after ' + sim.history[sim.history.length - 1].stats.paxDep + ' departing' : 'no card'));
  check('with no car park the advisor proposes one of 150 to 1,200 stalls', !!c && c.key === 'park' && c.n >= 150 && c.n <= 1200); }
{ const w = sampleWorld(); const lot = w.zones.find(z => z.type === 'parking'); lot.w = 60; lot.h = 60; const sim = day(w); const A = advise(sim); show('the sample with a 60 m car park', A);
  const c = A.find(a => a.kind === 'park'); const st = sim.history[sim.history.length - 1].stats; console.log('   parties turned away from the lot:', st.lotFull);
  check('with a car park that turned twenty parties away it says the lot is full, and names the lot', !!c && c.key === 'parkfull' && c.zone === lot.id && st.lotFull >= 20);
  // (v0.94, review: once the lot is enlarged, yesterday's count does not bring the card back the next morning)
  lot.w = 300; lot.h = 180; sim.relayout(); for (let i = 0; i < 4 * 60 * 6; i++) sim.step(0.25); const B = advise(sim);
  check('enlarged overnight, the full-car-park card is gone at six the next morning', !B.some(a => a.key === 'parkfull')); }
// v0.95: a north wind of 35 knots across the sample's east-west runway from eight till eleven: the flights it costs are named as lost to crosswind
{ const sim = new Sim(sampleWorld(), 7); sim.relayout(); sim.startDay(); const d0 = sim.day;
  const blow = sim.updateWind.bind(sim); sim.updateWind = () => { blow(); const h = (sim.t % 1440) / 60; if (h >= 8 && h < 11) sim.wind = { from: 0, kt: 35 }; };
  while (sim.day === d0) sim.step(0.25);
  const st = sim.history[sim.history.length - 1].stats; const A = advise(sim); show('three hours of wind across the runway', A); const c = A.find(a => a.key === 'wind');
  console.log('   cancelled', st.cancelled, '| lost to crosswind', st.windLost ?? 0);
  check('flights cancelled while the wind was across the runway are counted and the advisor says so', (st.windLost ?? 0) >= 1 && !!c && c.kind === 'info');
  const calm = advise(day(sampleWorld())); check('on an ordinary day there is no such card', !calm.some(a => a.key === 'wind')); }
// v0.97: room to grow. With nothing turned away and a bus station unlocked but not built, the advisor proposes it; built, it does not
{ const sim = day(sampleWorld(), q => { q.unlocked.add('bus'); }); const A = advise(sim); show('the sample with the bus station unlocked', A);
  const c = A.find(a => a.kind === 'access'); check('an unlocked facility that is not built is proposed as room to grow, once nothing is turned away', !!c && c.what === 'bus' && c.key === 'accessbus' && (sim.plan.rejectedGates || 0) === 0);
  const w = sampleWorld(); w.zones.push({ id: w.nextId++, type: 'bus', level: 0, x: 2800, y: 2960, w: 60, h: 20, tier: 0 });
  const B = advise(day(w, q => { q.unlocked.add('bus'); })); check('with the bus station built there is no such card, and with nothing unlocked none either', !B.some(a => a.kind === 'access') && !advise(day(sampleWorld())).some(a => a.kind === 'access')); }
console.log(bad ? bad + ' CHECK(S) FAILED' : 'all checks passed');
if (bad) process.exit(1);
`;
const dir = mkdtempSync(join(tmpdir(), 'advisor-'));
const out = join(dir, 'run.mjs');
await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
await import(out);
