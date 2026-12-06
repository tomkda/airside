// Headless check: build the sample airport, run several sim days, print the daily report.
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const entry = `
import * as LOSM from './src/los';
import * as CFG from './src/config';
import { Sim } from './src/sim';
import { sampleWorld } from './src/sample';
import * as STARTER from './src/sample';
import * as FIT from './src/fitout';
import * as SEAT from './src/seating';
import * as HRS from './src/hours';
import { derive, runwayTaxi, migrateWorld } from './src/world';
import { sectionAlong } from './src/section';
import * as ROOF from './src/roofs';
import * as SHELL from './src/shell';
import * as SHAPES from './src/shapes';
import { advise } from './src/advisor';
const sim = new Sim(sampleWorld(), 7);
console.log('issues:', sim.d.issues.map(i => i.level + ': ' + i.text));
console.log('terminals:', sim.d.terminals.map(t => t.name + ' ' + (t.active ? 'OPEN' : 'CLOSED ' + t.problems.join('; ')) + ' gates ' + t.gates + ' shops ' + t.shops));
console.log('runways:', sim.d.runways.map(r => r.labels.join('/') + ' ' + Math.round(r.length) + 'm'), 'gates:', sim.d.gates.length, 'cores:', sim.d.cores.length, 'coverage:', sim.d.coverage.toFixed(2));
const days = Number(process.argv[2] || 3);
let maxPax = 0;
sim.onDayEnd = r => {
  const s = r.stats; const w = k => s.waits[k].n ? (s.waits[k].sum / s.waits[k].n).toFixed(1) + '/' + s.waits[k].max.toFixed(0) : '-';
  console.log(r.label, '| plan', r.plan.scheduled + '/' + r.plan.demand, r.plan.limit,
    '| flights', s.flights, 'delayed', s.delayed, 'cxl', s.cancelled,
    '| pax dep', s.paxDep, 'arr', s.paxArr, 'missed', s.missed,
    '| ground: taxi', (s.ground.taxi / Math.max(1, s.ground.moves)).toFixed(1), 'min/move, held', s.ground.hold.toFixed(1), 'min, on stand', s.ground.gate.toFixed(1), 'stand-offs', s.ground.standoffs,
    '| waits avg/max curb', w('curb'), 'checkin', w('checkin'), 'sec', w('security'), 'claim', w('claim'),
    '| shops/food/lounge/dutyfree/rent $', Math.round(s.rev.shops), Math.round(s.rev.food), Math.round(s.rev.lounges), Math.round(s.rev.dutyfree), Math.round(s.rev.rent), 'leased', sim.world.zones.filter(z=>z.type==='concourse').map(z=>sim.d.lease.get(z.id).count+'/'+sim.d.lease.get(z.id).max).join(','), '| sat', r.sat.toFixed(0), 'onTime', (r.onTime * 100).toFixed(0) + '%', '| profit/day $', Math.round(r.profit), 'maxLivePax', maxPax);
  maxPax = 0;
};
const t0 = Date.now();
let ticks = 0;
while (sim.day < days) { sim.step(0.25); ticks++; maxPax = Math.max(maxPax, sim.pax.filter(p => p.stage !== 'done').length); }
console.log('ticks', ticks, 'ms', Date.now() - t0);
console.log('log:', sim.log.slice(0, 6));
// v0.57: level of service, and a module's own staffing dial
{ const { losFrom, bandOf } = LOSM; const { LOS } = CFG; let bad = 0; const check = (what, ok) => { if (!ok) { bad++; console.log('   FAIL: ' + what); } };
  const line = () => sim.d.zones.filter(z => !z.auto).map(z => ({ z, L: losFrom(sim, z, sim.losLast.get(z.id)) })).filter(q => q.L)
    .map(({ z, L }) => z.type + ' ' + LOS.names[L.band] + ' (' + (isFinite(L.space) ? L.space.toFixed(1) : '-') + ' m2' + (L.wait !== undefined ? ', ' + L.wait.toFixed(0) + ' min' : '') + (L.capMax ? ', ' + L.open + '/' + L.max + ' staffed, ' + L.need + ' needed' : '') + ')').join(' | ');
  console.log('level of service, last day:', line());
  const kinds = new Set(sim.d.zones.filter(z => losFrom(sim, z, sim.losLast.get(z.id))).map(z => z.type));
  check('check-in, security, claim and the concourse all have a level of service', ['checkin', 'security', 'claim', 'concourse'].every(k => kinds.has(k)));
  check('the matrix: sub-optimum on both counts is under-provided, on one sub-optimum, over-design only on both', bandOf(2, 2, 0.5, 1) === 3 && bandOf(2, 1, 0.9, 1) === 2 && bandOf(0, 2, 9, 1) === 2 && bandOf(0, 0, 9, 1) === 0 && bandOf(0, 1, 9, 1) === 1 && bandOf(2, undefined, 0.7, 1) === 3);
  const sec = sim.world.zones.find(z => z.type === 'security'); const before = losFrom(sim, sec, sim.losLast.get(sec.id)); const open0 = sim.procs.get(sec.id).servers;
  sec.staff = 2; sim.relayout(); const d0 = sim.day; while (sim.day === d0) sim.step(0.25);
  const after = losFrom(sim, sec, sim.losLast.get(sec.id));
  console.log('security with its dial at 2 lanes (was ' + open0 + '):', LOS.names[before.band], Math.round(before.wait) + ' min →', LOS.names[after.band], Math.round(after.wait) + ' min,', after.open + '/' + after.max, 'staffed,', after.need, 'needed');
  check('a module staffed below its busiest hour waits longer and drops a band', after.open === 2 && after.wait > before.wait && (after.band > before.band || (before.band >= 2 && after.wait > before.wait * 3)) && after.need > 2);
  // v0.79: a queue that outgrows its own floor stands in the room before it, which loses floor to it
  check('with security as large as in the sample nothing overflows, even at 2 lanes', !before.spill && !after.spill);
  { const w2 = sampleWorld(); const s2z = w2.zones.find(z => z.type === 'security'); s2z.x = 3042; s2z.w = 16;
    const s2 = new Sim(w2, 7); s2.relayout(); s2.startDay(); const dd = s2.day; while (s2.day === dd) s2.step(0.25);
    const hall = w2.zones.find(z => z.type === 'checkin'); const S2 = losFrom(s2, s2z, s2.losLast.get(s2z.id)), H = losFrom(s2, hall, s2.losLast.get(hall.id)); const room = s2.queueRoom(s2.procs.get(s2z.id));
    console.log('a 16 m security checkpoint: ' + S2.peakQ + ' in its queue at the peak, ' + room + ' fit in line inside, ' + (S2.spill ?? 0) + ' stood ' + (S2.into === hall.id ? 'in the check-in hall' : 'elsewhere') + ' | the hall: ' + (H.guests ?? 0) + ' of the security queue on its floor, ' + H.space.toFixed(1) + ' m2 each with them, ' + (H.own ? (isFinite(H.own.space) ? H.own.space.toFixed(1) : 'inf') : '-') + ' without (' + LOS.names[H.band] + ', ' + (H.own ? LOS.names[H.own.band] : '-') + ' on its own)');
    check('the queue that does not fit in a small security checkpoint stands in the check-in hall, and is counted on the hall floor', S2.spill > 0 && Math.abs(S2.peakQ - S2.spill - room) <= 10 && S2.into === hall.id && H.guests > 0 && H.from === s2z.id && !!H.own && H.space < H.own.space && H.band >= H.own.band); }
  // v0.86: departing bags. On the sample every checked bag makes its flight; with eight desks passengers reach the desk too late and bags are left behind
  { const B = CFG.BAGS; const one = (desks) => { const w3 = sampleWorld(); const hall = w3.zones.find(z => z.type === 'checkin'); if (desks) hall.units = desks; const s3 = new Sim(w3, 7); s3.relayout(); let rep = null; s3.onDayEnd = r => { rep = r; }; s3.startDay(); const dd = s3.day; while (s3.day === dd) s3.step(0.25); return { s3, hall, st: rep.stats, bag: s3.bagLast.get(hall.id), profit: rep.profit }; };
    const a = one(0), b = one(8); const pa = a.s3.procs.get(a.hall.id); const gs = a.s3.d.gates; const rides = gs.map(g => a.s3.bagRide(pa, { gate: g }));
    console.log('departing bags: the sample checks ' + a.st.bagsDep + ' and ' + a.st.bagsLate + ' miss | its bag room sorts ' + a.s3.bagRate(pa) + ' an hour, busiest hour ' + Math.max(...a.bag.in) + ' | tug ride ' + Math.min(...rides).toFixed(1) + ' to ' + Math.max(...rides).toFixed(1) + ' min | with 8 desks: ' + b.st.bagsLate + ' of ' + b.st.bagsDep + ' miss, costing $' + b.st.cost.bags + ' (' + b.st.missed + ' passengers missed too) | flights waited for ' + b.st.bagsHeld + ' bags | satisfaction ' + (b.st.satSum / Math.max(1, b.st.satN)).toFixed(1) + ' (sample ' + (a.st.satSum / Math.max(1, a.st.satN)).toFixed(1) + ')');
    check('with eight desks some flights wait for bags that are nearly aboard (at most ' + B.wait + ' minutes, so none is counted delayed for it), and the day is less satisfied than the sample', b.st.bagsHeld > 0 && b.bag.held === b.st.bagsHeld && a.st.bagsHeld === 0 && b.st.satSum / b.st.satN < a.st.satSum / a.st.satN);
    check('on the sample every checked bag makes its flight, and about six in ten departing passengers checked one', a.st.bagsDep > 1000 && a.st.bagsLate === 0 && a.st.cost.bags === 0 && a.st.bagsDep > a.st.paxDep * 0.5 && a.st.bagsDep < a.st.paxDep * 0.75);
    check('the bag room is sized with the desks and a stand further from the hall is a longer ride', a.s3.bagRate(pa) === pa.maxServers * B.perDesk && Math.max(...rides) > Math.min(...rides) + 0.5 && Math.abs(a.bag.farMin - Math.max(...rides.filter((_, i) => true))) < 2);
    check('with eight desks bags checked too late miss their flights, each is charged for, and the advisor says why', b.st.bagsLate > 30 && b.st.cost.bags === b.st.bagsLate * B.claim && b.bag.late === b.st.bagsLate && advise(b.s3).some(q => q.key === 'depbags' + b.hall.id && /missed their flights/.test(q.why)) && !advise(a.s3).some(q => q.key.startsWith('depbags'))); }
  delete sec.staff; sim.relayout(); check('with the dial off it takes its share again', sim.procs.get(sec.id).servers === open0);
  // turned down while people are being served: they go back to the head of the line, nobody is left at a closed lane
  { const d1 = sim.day; while (sim.day === d1 && !(sim.procs.get(sec.id).busy.filter(Boolean).length >= 3)) sim.step(0.25);
    sec.staff = 0; sim.relayout(); const P = sim.procs.get(sec.id);
    const lost = sim.pax.filter(p => p.stage === 'service' && p.proc === P).length;
    for (let i = 0; i < 4 * 90; i++) sim.step(0.25);
    const { losNow, losFix } = LOSM; const now = losNow(sim, sec);
    console.log('security closed mid-morning:', P.queue.length, 'in line,', lost, 'left at a closed lane | now', LOS.names[now.band], Math.round(now.wait) + ' min |', losFix(now, 'lanes'));
    check('nobody is left standing at a lane that closed', lost === 0 && P.queue.length > 10);
    check('a module nobody staffs is not over-design: its queue has a wait, and the advice says to staff it', now.band >= 2 && now.wait > 30 && /nobody is staffing/.test(losFix(now, 'lanes')));
    delete sec.staff; sim.relayout(); }
  // v0.96: cars meeting a flight wait in the car park. With the sample's lot the wait at the arrivals kerb is shorter than without it
  { const one = (lot) => { const w4 = sampleWorld(); if (!lot) w4.zones = w4.zones.filter(z => z.type !== 'parking'); const s4 = new Sim(w4, 7); s4.relayout(); let rep = null; s4.onDayEnd = r => { rep = r; }; s4.startDay(); const d0 = s4.day; while (s4.day === d0) s4.step(0.25); return rep.stats; };
    const a = one(true), b = one(false); const mean = st => st.waits.curb.sum / Math.max(1, st.waits.curb.n);
    console.log('meeting a flight: with the car park ' + (a.met ?? 0) + ' cars waited in it and the kerb wait was ' + mean(a).toFixed(1) + ' min | with none ' + (b.met ?? 0) + ' and ' + mean(b).toFixed(1) + ' min');
    check('with a car park by the forecourt, cars meeting flights wait in it and arriving passengers wait at least a minute less at the kerb', (a.met ?? 0) > 200 && !(b.met ?? 0) && mean(a) < mean(b) - 1); }
  // v0.98: the starter airport the game opens on: small, open, and flying
  { const w5 = STARTER.starterWorld(); const s5 = new Sim(w5, 7); s5.relayout(); const T = s5.d.terminals[0]; const conc = w5.zones.find(z => z.type === 'concourse'); const big = sampleWorld().zones.find(z => z.type === 'concourse');
    let st = 0, ms = 0, px = 0, wl = 0; s5.onDayEnd = r => { st += r.stats.stranded; ms += r.stats.missed; px += r.stats.paxDep; wl += r.stats.windLost ?? 0; }; s5.startDay(); while (s5.day < 3) s5.step(0.25);
    console.log('the starter airport: ' + (T.active ? 'open' : 'CLOSED') + ', ' + T.gates + ' gates, a ' + conc.w + ' m concourse (the sample has ' + big.w + ' m) | three days: departing ' + px + ', missed ' + ms + (wl ? ' (' + wl + ' flight lost to a crosswind on its one runway)' : '') + ', stranded ' + st);
    check('the starter airport is open with five to eight gates and under half the sample concourse, has no design warning, and flies three days with nobody stranded', T.active && T.gates >= 5 && T.gates <= 8 && conc.w < big.w / 2 && !s5.d.issues.some(i => i.level !== 'info') && st === 0 && ms <= 20 + 200 * wl && wl <= 1 && px > 3000); }
  // v1.02: floor plans. Every lot of the sample gets a room of its tenant's own (walls, counters, furniture), all of it
  // inside the lot, the same every time; a gate lounge gets seat blocks near the number asked for
  { const w6 = sampleWorld(); const d6 = derive(w6); const lots = [...d6.shops.values()].flat(); const kinds = new Map(); let outside = 0, empty = 0, same = 0;
    for (const sh of lots) { const F = FIT.lotPlan(sh.id, sh.kind, sh.pts, sh.door); if (F.length < 4) empty++; kinds.set(sh.kind, (kinds.get(sh.kind) ?? 0) + 1);
      const xs = sh.pts.map(q => q.x), ys = sh.pts.map(q => q.y); const x0 = Math.min(...xs) - 0.6, x1 = Math.max(...xs) + 0.6, y0 = Math.min(...ys) - 0.6, y1 = Math.max(...ys) + 0.6;
      for (const f of F) for (const q of f.pts) if (q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1) outside++;
      if (JSON.stringify(FIT.lotPlan(sh.id, sh.kind, sh.pts.map(q => ({ ...q })), { ...sh.door })) === JSON.stringify(F)) same++; }
    const room = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 9 }, { x: 0, y: 9 }]; const L = FIT.loungePlan('t', room, { x: 20, y: 40 }, [{ x: 10, y: 0 }], 150); const seats = L.filter(f => f.c === 4).reduce((t, f) => t + (f.n ?? 0), 0);
    const byKind = k => { const sh = lots.find(q => q.kind === k); return sh ? FIT.lotPlan(sh.id, sh.kind, sh.pts, sh.door).length : 0; };
    console.log('floor plans: ' + lots.length + ' lots (' + [...kinds].map(([k, n]) => n + ' ' + k).join(', ') + '), ' + empty + ' with no room laid out, ' + outside + ' pieces outside their lot | a 40 by 9 m gate lounge asked for 150 seats has ' + seats + ', ' + L.filter(f => f.c === 2).length + ' podium or bar');
    check('every lot is laid out as its tenant own room, inside the lot and the same every time, and a restaurant has more in it than a kiosk', lots.length > 40 && empty === 0 && outside === 0 && same === lots.length && (byKind('Restaurant') === 0 || byKind('Kiosk') === 0 || byKind('Restaurant') > byKind('Kiosk')));
    check('a gate lounge has seat blocks for most of the seats asked, clear of its boarding lane, and a podium by the door', seats >= 100 && seats <= 150 && L.some(f => f.c === 2) && L.filter(f => f.c === 5).length === 2); }
  // v1.03: drawn as a plan. A restroom core has two rooms with cubicles and basins; a deep narrow one too; a shop has
  // glazing or an open front and, where deep enough, a stock room; a long walk has things standing in its middle
  { const core = FIT.corePlan('c', [{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 7 }, { x: 0, y: 7 }], { x: 8, y: -20 }); const deep = FIT.corePlan('d', [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 30 }, { x: 0, y: 30 }], { x: 4, y: -20 });
    const pans = F => F.filter(f => f.c === 8 && f.t === 'box').length, basins = F => F.filter(f => f.c === 8 && f.t === 'disc').length;
    const w7 = sampleWorld(); const d7 = derive(w7); const lots = [...d7.shops.values()].flat(); let glazed = 0, stock = 0, kinds = new Set();
    for (const sh of lots) { const F = FIT.lotPlan(sh.id, sh.kind, sh.pts, sh.door); if (F.some(f => f.c === 6)) glazed++; if (F.some(f => f.c === 7)) stock++; kinds.add(sh.kind + '/' + F.filter(f => f.c === 1).length); }
    const sp = FIT.spinePlan('s', { x: 0, y: 0 }, { x: 300, y: 0 }, [[60, 120]]); const inSkip = sp.filter(f => f.pts.some(q => q.x > 58 && q.x < 122)).length;
    console.log('drawn as a plan: a 16 by 7 m core has ' + pans(core) + ' pans and ' + basins(core) + ' basins, an 8 by 30 m one ' + pans(deep) + ' and ' + basins(deep) + ' | ' + glazed + ' of ' + lots.length + ' lots have a glazed front, ' + stock + ' a room behind, ' + kinds.size + ' different rooms | a 300 m walk has ' + sp.length + ' pieces in its middle, ' + inSkip + ' on its moving walkway');
    check('a restroom core has pans and basins in both rooms, in a deep narrow core too', pans(core) >= 6 && basins(core) >= 4 && pans(deep) >= 10 && basins(deep) >= 10);
    check('some lots are glazed and some open, deep ones have a room behind, and rooms of one kind differ', glazed > 5 && glazed < lots.length - 5 && stock > 10 && kinds.size > 12);
    check('a long walk has things in its middle and none on its moving walkway', sp.length >= 8 && inSkip === 0); }
  // v1.06: routes. A young starter airport begins with part of the region's demand and earns the rest a good day at a
  // time; a day with passengers stranded takes some back; the sample is established and unchanged
  { const w8 = STARTER.starterWorld(); const s8 = new Sim(w8, 7); s8.routes = CFG.ROUTES.start; s8.relayout(); const days = []; s8.onDayEnd = r => days.push({ pax: r.stats.paxDep, fl: r.stats.flights, missed: r.stats.missed, routes: s8.routes }); s8.startDay(); while (s8.day < 14) s8.step(0.25);
    const full = days.findIndex(q => q.routes >= 1);
    console.log('routes: the young starter flies ' + days[0].fl + ' flights (' + days[0].pax + ' departing) on day 1 at ' + Math.round(CFG.ROUTES.start * 100) + '%, ' + days[6].fl + ' on day 7 at ' + Math.round(days[5].routes * 100) + '%, ' + days[13].fl + ' on day 14 at ' + Math.round(days[12].routes * 100) + '% | every route by day ' + (full < 0 ? 'none' : full + 1) + ' | missed in 14 days ' + days.reduce((t, q) => t + q.missed, 0));
    const w9 = STARTER.starterWorld(); const s9 = new Sim(w9, 7); s9.routes = 0.8; s9.relayout(); s9.startDay(); w9.ways = w9.ways.filter(q => q.kind !== 'road'); s9.relayout(); while (s9.day < 1) s9.step(0.25);
    console.log('  with its road cut for a day: routes ' + Math.round(s9.routes * 100) + '% (were 80%) | ' + s9.routesNote);
    check('a young airport starts with under 60% of the established flights, grows day by day and has every route within 14 days', days[0].fl < 16 && days[13].fl > days[0].fl * 1.5 && full > 5 && full < 14 && days.every((q, i) => !i || q.routes >= days[i - 1].routes - 0.041));
    check('a day with passengers stranded takes routes back, and the sample is established', s9.routes < 0.8 && s9.routes >= CFG.ROUTES.start && new Sim(sampleWorld(), 7).routes === 1); }
  // v1.10: things that make things. A bus station and a rental centre side by side are a ground transport centre
  // (one canopy, more catchment than the two apart); a hotel within reach of the hall gets a link and earns more
  { const mk = (near) => { const w = sampleWorld(); const Z = (type, x, y, ww, h) => w.zones.push({ id: w.nextId++, type, level: 0, x, y, w: ww, h });
      Z('bus', 2800, 2960, 60, 20); Z('rental', near ? 2870 : 3360, near ? 2960 : 3010, 120, 80); Z('hotel', near ? 2700 : 2560, 2960, 60, 40);
      const s = new Sim(w, 7); s.moneyOn = false; s.unlocked = new Set(['bus', 'rental', 'hotel', 'rideshare']); s.relayout(); return s; };
    const A = mk(true), B = mk(false); const g = A.d.combos.find(c => c.kind === 'gtc'), l = A.d.combos.find(c => c.kind === 'link');
    const fac = s => s.d.zones.filter(z => ['bus', 'rental', 'hotel'].includes(z.type) && s.d.served.has(z.id)).length;
    let hA = 0, hB = 0; A.onDayEnd = r => { hA += r.stats.rev.hotel; }; B.onDayEnd = r => { hB += r.stats.rev.hotel; }; for (const s of [A, B]) { s.startDay(); while (s.day < 1) s.step(0.25); }
    console.log('together: side by side ' + fac(A) + ' facilities work and make ' + A.d.combos.map(c => c.name).join(' and ') + ' | catchment x' + A.accessBoost().toFixed(3) + ' against x' + B.accessBoost().toFixed(3) + ' apart (' + B.d.combos.length + ' made) | the hotel earns $' + Math.round(hA) + ' linked, $' + Math.round(hB) + ' not | link ' + (l ? Math.round(Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y)) + ' m at ' + l.z + ' m up' : 'none'));
    check('a bus station and a rental centre side by side make a ground transport centre with a wider catchment, and apart they do not', fac(A) === 3 && fac(B) === 3 && !!g && g.types.join() === 'bus,rental' && B.d.combos.length === 0 && A.accessBoost() > B.accessBoost() + 0.015);
    check('a hotel within reach of the hall is linked by a bridge above the ground, and earns more', !!l && l.z >= 9 && hA > hB * 1.05 && hB > 0); }
  // v1.12: people use what is drawn. Mid-morning on the sample, most of those waiting at a gate have a seat in its
  // lounge, no two share one, and every seat is inside the concourse; diners sit too
  { const s7 = new Sim(sampleWorld(), 7); s7.relayout(); s7.startDay(); let best = { dw: 0, sat: 0, dine: 0, dup: 0, out: 0, t: 0 };
    while (s7.day < 1) { s7.step(0.25); if (Math.round(s7.t * 4) % 120) continue; const M = SEAT.seating(s7); const dw = s7.pax.filter(p => p.stage === 'dwell'); const conc = s7.world.zones.find(z => z.type === 'concourse');
      const keys = new Set(); let dup = 0, out = 0; for (const q of M.values()) { const k = Math.round(q.x * 20) + ',' + Math.round(q.y * 20); if (keys.has(k)) dup++; keys.add(k); if (q.x < conc.x || q.x > conc.x + conc.w || q.y < conc.y || q.y > conc.y + conc.h) out++; }
      const sat = dw.filter(p => M.has(p.id)).length, dine = s7.pax.filter(p => p.stage === 'shopping' && M.has(p.id)).length;
      if (dw.length > best.dw) best = { dw: dw.length, sat, dine, dup, out, t: s7.t }; best.dup += dup && best.t !== s7.t ? dup : 0; best.out += out && best.t !== s7.t ? out : 0; }
    console.log('sitting down: at the busiest look ' + best.sat + ' of ' + best.dw + ' waiting at gates are in a seat of their lounge, ' + best.dine + ' more at a table or bar | ' + best.dup + ' seats taken twice, ' + best.out + ' outside the concourse');
    check('most people waiting at a gate sit in its lounge, nobody shares a seat and every seat is in the building', best.dw > 100 && best.sat > best.dw * 0.5 && best.dup === 0 && best.out === 0); }
  // v1.13: rooms follow the day. On the sample every let room is shut when the day starts, shutters go up one by
  // one before the first departure, every room is open mid-morning, nobody is ever in a shut room, and every gate
  // with a flight on its stand says so
  { const s8 = new Sim(sampleWorld(), 7); s8.relayout(); s8.startDay(); const lots = () => [...s8.d.shops.values()].flat().filter(sh => s8.leased(sh));
    const first = Math.min(...s8.flights.map(f => f.schedDep)); const n0 = lots().filter(sh => HRS.shopOpen(s8, sh)).length; let part = 0, mid = -1, inShut = 0, signs = 0, stands = 0, board = 0;
    while (s8.day < 1) { s8.step(0.25); if (Math.round(s8.t * 4) % 20) continue; const L = lots(); const op = L.filter(sh => HRS.shopOpen(s8, sh)).length;
      if (op > 0 && op < L.length && s8.t < first) part++; if (mid < 0 && s8.t >= first + 60) mid = L.length - op;
      for (const p of s8.pax) if (p.shop && !HRS.shopOpen(s8, p.shop)) inShut++;
      for (const g of s8.d.gates) { const f = s8.gateBusy.get(g.id); if (!f || f.state !== 'stand') continue; stands++; const sg = HRS.gateSign(s8, g); if (sg && sg.code === f.code && (sg.state === 'boarding' || sg.state === 'dep')) signs++; if (sg && sg.state === 'boarding') board++; } }
    const late = lots().filter(sh => HRS.shopOpen(s8, sh)).length;
    console.log('opening hours: ' + n0 + ' of ' + lots().length + ' rooms open at ' + (4) + ':00, shutters part up at ' + part + ' looks before the first departure, ' + mid + ' still shut an hour after it, ' + inShut + ' people in a shut room | gate signs right at ' + signs + ' of ' + stands + ' looks, ' + board + ' boarding');
    check('rooms are shut before the day, open one by one ahead of the first departure, are all open by mid-morning, and nobody is in a shut room', n0 === 0 && part >= 2 && mid === 0 && inShut === 0);
    check('a gate with a flight on its stand names it, and says boarding before it leaves', stands > 100 && signs === stands && board > 20); }
  // v1.14: a runway brings its taxiway. On the empty site a 2,100 m runway gets a parallel 200 m off on the highway's
  // side with three links or more; turned 15 degrees too; with a parallel already there, or too short for airlines, none
  { const W = STARTER.newWorld ? STARTER.newWorld() : null; const E = W ?? { ...sampleWorld(), zones: [], ways: [], runways: [], rounds: [], sites: [] };
    const t1 = runwayTaxi(E, { x: 2600, y: 1400 }, { x: 4700, y: 1400 }, []), t2 = runwayTaxi(E, { x: 2600, y: 1900 }, { x: 4600, y: 1260 }, []);
    const E2 = { ...E, ways: [{ id: 1, kind: 'taxi', a: { x: 2600, y: 1640 }, b: { x: 4700, y: 1640 }, cls: 2, lanes: 0 }] };
    const t3 = runwayTaxi(E2, { x: 2600, y: 1400 }, { x: 4700, y: 1400 }, []), t4 = runwayTaxi(E, { x: 2600, y: 1400 }, { x: 3600, y: 1400 }, []);
    console.log('a runway with its taxiway: ' + (t1.length - 1) + ' links east to west, the parallel at y ' + (t1[0] ? t1[0].a.y : '-') + ' | ' + (t2.length - 1) + ' links 15 degrees off | ' + t3.length + ' ways where a parallel is drawn already, ' + t4.length + ' for a 1,000 m strip');
    check('a new runway brings a parallel taxiway 200 m off on the landside with three links or more, and none where one is drawn or the strip is too short', t1.length >= 4 && t1[0].a.y === 1600 && t1[0].b.y === 1600 && t2.length >= 4 && t3.length === 0 && t4.length === 0); }
  // v1.16: passengers who want things. A day on the sample: nearly everyone finds a seat at their gate and a restroom
  // within reach; a lounge already full leaves the next passenger standing, and a long stand costs them
  { const s9 = new Sim(sampleWorld(), 7); s9.relayout(); s9.startDay(); while (s9.day < 1 && s9.t < 23.9 * 60) s9.step(0.25); const N = s9.stats.needs;
    const L = SEAT.lounges(s9.d); const g = s9.d.gates[3]; const h = L.byGate.get(g.id); const fl = s9.flights.find(f => f.gate.id === g.id) ?? { ...s9.flights[0], gate: g };
    s9.loungeOcc.set(h, L.seats[h].length); const fake = { id: 3, flight: fl, sat: 80, since: s9.t - 40, stage: 'dwell' }; s9.settle(fake); const stood = fake.stood;
    const b0 = s9.stats.needs.seat[1]; fl.boarded = fl.boarded ?? 0; s9.board(fake); const lost = 80 - fake.sat;
    const pc = a => Math.round(100 * a[0] / Math.max(1, a[0] + a[1]));
    console.log('wants: a seat at the gate ' + pc(N.seat) + '% of ' + (N.seat[0] + N.seat[1]) + ' | a restroom in reach ' + pc(N.wc) + '% of ' + (N.wc[0] + N.wc[1]) + ' | a meal ' + pc(N.food) + '% of ' + (N.food[0] + N.food[1]) + ' | a full lounge: the next one stands (' + stood + ') and 40 minutes on their feet costs ' + lost.toFixed(1));
    check('on the sample nine in ten find a seat at their gate and a restroom in reach, and most who want a meal get one', N.seat[0] + N.seat[1] > 2000 && pc(N.seat) >= 90 && N.wc[0] + N.wc[1] > 600 && pc(N.wc) >= 90 && N.food[0] > N.food[1]);
    // (a concourse 30 m wide has shallow lots: cafés are few, and the advisor says so)
    const s10 = new Sim(sampleWorld(), 7); { const c = s10.world.zones.find(z => z.type === 'concourse'); c.y += 30; c.h -= 30; } s10.relayout(); s10.startDay(); while (s10.day < 1 && s10.t < 23.9 * 60) s10.step(0.25);
    const M = s10.stats.needs; const card = advise(s10).find(a => a.key === 'meals');
    console.log('wants in a concourse 30 m wide: a meal ' + pc(M.food) + '% of ' + (M.food[0] + M.food[1]) + ' | the advisor: ' + (card ? card.title : 'nothing'));
    check('in a narrow concourse a quarter or more of those who want a meal go without, and the advisor says so; on the sample it does not', pc(M.food) <= 75 && !!card && !advise(s9).some(a => a.key === 'meals' || a.key === 'seats' || a.key === 'restrooms'));
    check('a passenger who reaches a full lounge stands, is counted, and minds a long wait', stood === true && s9.stats.needs.seat[1] === b0 + 1 && lost >= 4 && lost <= 12); }
  // v1.17: say what a room is. On the sample a lot kept for food is food, one made open seating or a garden is fitted
  // out at once and pays no rent; a passenger who finds the gate lounge full sits in open seating near the gate; a
  // garden by the gates is counted; and a day flies with nobody missed
  { const w = sampleWorld(); const s11 = new Sim(w, 7); s11.relayout(); const c = w.zones.find(z => z.type === 'concourse');
    const lots = s11.d.shops.get(c.id).filter(q => !q.court && q.tenant !== 'dutyfree').sort((p, q) => p.u0 - q.u0); const g = s11.d.gates[5];
    const near = lots.filter(q => Math.hypot(q.door.x - g.door.x, q.door.y - g.door.y) < 60); const shopLot = lots.find(q => q.type === 'shop' && q.depth >= 8 && !near.includes(q));
    c.uses = { [near[0].key]: 'seating', [near[1].key]: 'garden', [shopLot.key]: 'food' }; s11.relayout();
    const by = k => s11.d.shops.get(c.id).find(q => q.key === k); const se = by(near[0].key), ga = by(near[1].key), fo = by(shopLot.key);
    const seats = SEAT.seatsOf(FIT.lotPlan(se.id, se.kind, se.pts, se.door)).length;
    s11.startDay(); const L = SEAT.lounges(s11.d); const h = L.byGate.get(g.id); s11.loungeOcc.set(h, L.seats[h].length);
    const fl = s11.flights.find(f => f.gate.id === g.id) ?? { ...s11.flights[0], gate: g }; const fake = { id: 3, flight: fl, sat: 80, since: s11.t, stage: 'dwell' }; s11.settle(fake); const sat = !fake.stood && fake.seatLot === se.id;
    s11.finishPax({ ...fake, stage: 'dwell', room: fake.room, seatLot: fake.seatLot, walked: 0 }); s11.loungeOcc.set(h, 0); s11.stats.satSum = 0; s11.stats.satN = 0; s11.stats.walkSum = 0; s11.stats.walkN = 0;
    while (s11.day < 1 && s11.t < 23.9 * 60) s11.step(0.25); const N = s11.stats.needs;
    console.log('rooms by choice: ' + se.kind + ' (' + seats + ' seats, rent ' + se.rent + ', let ' + s11.leased(se) + ') | ' + ga.kind + ' (rent ' + ga.rent + ') | kept for food: ' + fo.kind + ' | a full lounge: seated in the open seating ' + sat + ' | waited near a garden ' + (N.garden ?? 0) + ' | missed ' + s11.stats.missed);
    check('a lot made open seating or a garden is fitted out at once with no rent, and one kept for food is let to food', se.kind === 'Seating' && seats >= 12 && se.rent === 0 && s11.leased(se) && ga.kind === 'Garden' && ga.rent === 0 && s11.leased(ga) && fo.type === 'food' && fo.use === 'food');
    check('a passenger with no seat in the gate lounge sits in open seating near the gate, a garden by the gates is counted, and the day misses nobody', sat && (N.garden ?? 0) > 100 && s11.stats.missed === 0); }
  // v1.18: lots joined into one room. Two lots side by side on the sample become one of their joint frontage, every
  // other lot keeps its key and size, the room takes its use, and a day flies with nobody missed
  { const w = sampleWorld(); const s12 = new Sim(w, 7); s12.relayout(); const c = w.zones.find(z => z.type === 'concourse'); const own = () => s12.d.shops.get(c.id).filter(q => !q.court && q.tenant !== 'dutyfree');
    const L0 = own().filter(q => q.side === 'B').sort((p, q) => p.u0 - q.u0); const i = L0.findIndex((q, k) => k > 3 && L0[k + 1] && Math.abs(L0[k + 1].u0 - q.u1) < 0.6 && Math.abs(L0[k + 1].depth - q.depth) < 1); const a = L0[i], b = L0[i + 1];
    const before = new Map(own().map(q => [q.key, Math.round(q.frontage * 10)])); c.rooms = [{ side: 'B', u0: a.u0 - 0.2, u1: b.u1 + 0.2, use: 'seating' }]; s12.relayout();
    const one = own().find(q => q.side === 'B' && (q.u0 + q.u1) / 2 > a.u0 && (q.u0 + q.u1) / 2 < b.u1); const same = own().filter(q => q !== one).every(q => before.get(q.key) === Math.round(q.frontage * 10));
    const seats = SEAT.seatsOf(FIT.lotPlan(one.id, one.kind, one.pts, one.door)).length; s12.startDay(); while (s12.day < 1 && s12.t < 23.9 * 60) s12.step(0.25);
    console.log('joined rooms: ' + a.key + ' (' + Math.round(a.frontage) + ' m) and ' + b.key + ' (' + Math.round(b.frontage) + ' m) are one ' + one.kind + ' of ' + Math.round(one.frontage) + ' m with ' + seats + ' seats | lots ' + before.size + ' → ' + own().length + ', the others unchanged ' + same + ' | missed ' + s12.stats.missed);
    check('two lots joined are one room of their joint frontage with its use, every other lot is as it was, and the day misses nobody', own().length === before.size - 1 && Math.abs(one.frontage - a.frontage - b.frontage) < 2 && one.kind === 'Seating' && seats > 40 && same && s12.stats.missed === 0); }
  // v1.19: a square under a lantern. Two lots joined as a square pay no rent and have benches; the shopfronts beside
  // it are seen by more of the walk than before; passengers at gates within reach are counted; the day misses nobody
  { const w = sampleWorld(); const s13 = new Sim(w, 7); s13.relayout(); const c = w.zones.find(z => z.type === 'concourse'); const own = () => s13.d.shops.get(c.id).filter(q => !q.court && q.tenant !== 'dutyfree');
    const L0 = own().filter(q => q.side === 'B').sort((p, q) => p.u0 - q.u0); const i = L0.findIndex((q, k) => k > 3 && L0[k + 1] && Math.abs(L0[k + 1].u0 - q.u1) < 0.6 && Math.abs(L0[k + 1].depth - q.depth) < 1); const a = L0[i], b = L0[i + 1];
    const vis0 = new Map(own().map(q => [q.key, q.vis])); c.rooms = [{ side: 'B', u0: a.u0 - 0.2, u1: b.u1 + 0.2, use: 'square' }]; s13.relayout();
    const sq = own().find(q => q.use === 'square'); const up = own().filter(q => q.onSquare && q.vis > (vis0.get(q.key) ?? 1) + 0.01).length; const far = own().filter(q => !q.onSquare && q !== sq).every(q => Math.abs(q.vis - vis0.get(q.key)) < 1e-9);
    const seats = SEAT.seatsOf(FIT.lotPlan(sq.id, sq.kind, sq.pts, sq.door)).length; s13.startDay(); while (s13.day < 1 && s13.t < 23.9 * 60) s13.step(0.25);
    console.log('a square: ' + sq.kind + ', rent ' + sq.rent + ', ' + seats + ' places to sit | ' + up + ' shopfronts beside it seen by more of the walk, the rest unchanged ' + far + ' | waited within reach of it ' + (s13.stats.needs.garden ?? 0) + ' | missed ' + s13.stats.missed);
    // (v1.20: a cut through the square shows its lantern on the roof; a cut that misses it shows none)
    const cc = w.zones.find(z => z.type === 'concourse'); const mx = (sq.pts[0].x + sq.pts[2].x) / 2; const cutA = sectionAlong(w, s13.d, { x: mx, y: cc.y + cc.h + 200 }, { x: mx, y: cc.y - 150 }, 'x'), cutB = sectionAlong(w, s13.d, { x: mx + 120, y: cc.y + cc.h + 200 }, { x: mx + 120, y: cc.y - 150 }, 'x');
    const ln = cutA.lanterns[0]; console.log('the section through the square: ' + cutA.lanterns.length + ' lantern, ' + (ln ? Math.round(ln.s1 - ln.s0) + ' m across, from +' + ln.z0 + ' to +' + ln.z1 : '-') + ' | 120 m along: ' + cutB.lanterns.length);
    check('a section through the square shows its lantern standing on the concourse roof, and one that misses it shows none', cutA.lanterns.length === 1 && ln.z0 === 18 && ln.z1 > ln.z0 + 4 && ln.s1 - ln.s0 > 8 && cutB.lanterns.length === 0);
    check('a square pays no rent and has benches, lifts the shopfronts beside it and no others, is counted for the gates in reach, and the day misses nobody', sq.kind === 'Square' && sq.rent === 0 && seats >= 6 && up >= 2 && far && (s13.stats.needs.garden ?? 0) > 300 && s13.stats.missed === 0); }
  // v1.21: a passenger's story. Mid-morning on the sample everyone waiting at a gate can say where they are bound,
  // what they are doing and how they feel, and most have something to report
  { const s14 = new Sim(sampleWorld(), 7); s14.relayout(); s14.startDay(); while (s14.t < 13.5 * 60) s14.step(0.25);
    const dw = s14.pax.filter(p => p.stage === 'dwell'); const st = dw.map(p => s14.story(p)); const ok = st.filter((t, k) => t.startsWith('Flying ' + dw[k].flight.code + ' from ' + dw[k].flight.gate.num + ' at ') && t.includes(' · now waiting to board · ') && ['content', 'fine', 'put out', 'unhappy'].some(m => t.includes(' · ' + m + ' ('))).length;
    const told = dw.filter(p => (p.log ?? []).length >= 2).length; console.log('stories: ' + ok + ' of ' + dw.length + ' waiting passengers tell theirs, ' + told + ' with two things or more to report | e.g. ' + st[0]);
    check('every waiting passenger has a story of where they are bound, what they are doing and how they feel', dw.length > 50 && ok === dw.length && told > dw.length * 0.5); }
  // v1.29: a passenger's journey in parts, for the card of one who is pinned: every stop is in it with its time,
  // what is still ahead is named, and by the end of the day it says how it ended
  { const s29 = new Sim(sampleWorld(), 7); s29.relayout(); s29.startDay(); while (s29.t < 13.5 * 60) s29.step(0.25);
    const all = s29.pax.filter(p => p.stage !== 'done'); const dw = all.filter(p => p.dep && !p.xfer && p.stage === 'dwell'); const js = dw.map(p => s29.journey(p));
    const stops = js.filter((j, i) => j.log.length >= 2 && j.at.length === j.log.length && j.at.every((t, k) => k === 0 || t >= j.at[k - 1]) && (!dw[i].bags || j.log.some(t => t.includes('check-in') || t.includes('checkin'))) && j.log.some(t => t.includes('security'))).length;
    const wk = all.filter(p => p.dep && p.stage === 'walk' && p.steps[0] === 'security'); const named = wk.filter(p => { const j = s29.journey(p); return j.now === 'walking to security' && j.ahead[j.ahead.length - 1] === 'gate ' + p.flight.gate.num; }).length;
    while (s29.t < 23.5 * 60) s29.step(0.25);
    const ends = all.map(p => s29.journey(p).end); const told = ends.filter(e => e !== undefined).length; const flew = ends.filter(e => e && e.startsWith('boarded ')).length; const arr = all.filter(p => !p.dep).length; const left = ends.filter(e => e === 'left the airport').length;
    console.log('journeys: ' + stops + ' of ' + dw.length + ' at a gate list security, and check-in if they checked a bag, with their times | ' + named + ' of ' + wk.length + ' walking to security name it and end at their gate | of ' + all.length + ' in the building at 13:30, ' + told + ' ended (' + flew + ' boarded, ' + left + ' left) | e.g. ' + js[0].at.map((t, k) => t + ' ' + js[0].log[k]).join(', '));
    check('a pinned passenger has every stop with its time, what is ahead, and how it ended', dw.length > 50 && stops === dw.length && wk.length > 0 && named === wk.length && told === all.length && flew > 100 && left === arr); }
  // v1.22: a lounge tower. Two lots joined as a tower of four floors are a lounge with far more places and rent than
  // the same room as one lounge, the section shows its floors, the deck is felt at the gates, premium passengers use it
  { const mk = (use, fl) => { const w = sampleWorld(); const s = new Sim(w, 7); s.relayout(); const c = w.zones.find(z => z.type === 'concourse'); const L0 = s.d.shops.get(c.id).filter(q => !q.court && q.tenant !== 'dutyfree' && q.side === 'B').sort((p, q) => p.u0 - q.u0);
      const i = L0.findIndex((q, k) => k > 3 && L0[k + 1] && Math.abs(L0[k + 1].u0 - q.u1) < 0.6 && Math.abs(L0[k + 1].depth - q.depth) < 1); c.rooms = [{ side: 'B', u0: L0[i].u0 - 0.2, u1: L0[i + 1].u1 + 0.2, use }]; s.relayout();
      const sh = s.d.shops.get(c.id).find(q => q.use === use); if (fl) { c.towerFloors = { [sh.key]: fl }; s.relayout(); } return { s, w, c, sh: s.d.shops.get(c.id).find(q => q.use === use) }; };
    const one = mk('lounge'), tw = mk('tower', 4); const mx = (tw.sh.pts[0].x + tw.sh.pts[2].x) / 2; const cut = sectionAlong(tw.w, tw.s.d, { x: mx, y: tw.c.y + tw.c.h + 200 }, { x: mx, y: tw.c.y - 150 }, 'x');
    tw.s.startDay(); while (tw.s.day < 1 && tw.s.t < 23.9 * 60) tw.s.step(0.25); const used = tw.s.lotDay.get(tw.sh.id)?.visits ?? 0;
    console.log('a lounge tower: ' + tw.sh.kind + ', ' + tw.sh.floors + ' floors, room for ' + tw.sh.cap + ' (one lounge: ' + one.sh.cap + '), rent ' + Math.round(tw.sh.rent) + ' (' + Math.round(one.sh.rent) + ') | in the section ' + (cut.towers[0]?.floors ?? 0) + ' floors from +' + (cut.towers[0]?.z0 ?? '-') + ' | used by ' + used + ', waited within reach of its deck ' + (tw.s.stats.needs.garden ?? 0) + ' | missed ' + tw.s.stats.missed);
    check('a tower of four floors holds and pays far more than one lounge on the same room, shows its floors in the section, is used, and its deck is felt at the gates', tw.sh.kind === 'Lounge tower' && tw.sh.floors === 4 && tw.sh.cap > one.sh.cap * 2.5 && tw.sh.rent > one.sh.rent * 2 && cut.towers.length === 1 && cut.towers[0].floors === 4 && used > 10 && (tw.s.stats.needs.garden ?? 0) > 300 && tw.s.stats.missed === 0); }
  // v1.23: a great hall. With the sample's check-in hall double height its section stands 9 m taller, passengers who
  // check in say so, the day's satisfaction is a little higher than without it, and nobody misses
  { const run = tall => { const w = sampleWorld(); if (tall) w.zones.find(z => z.type === 'checkin').tall = true; const s = new Sim(w, 7); s.relayout(); s.startDay(); let said = 0; while (s.day < 1 && s.t < 23.9 * 60) { s.step(0.25); }
      const sec = sectionAlong(w, s.d, { x: 3050, y: 3400 }, { x: 3050, y: 2700 }, 'x'); const hall = sec.slabs.find(q => q.type === 'checkin'); return { sat: s.stats.satSum / Math.max(1, s.stats.satN), top: hall ? hall.z1 : 0, missed: s.stats.missed, s }; };
    const a = run(false), b = run(true); const told = b.s.pax.filter(p => (p.log ?? []).includes('checked in under the great hall')).length;
    console.log('a great hall: its roof at +' + b.top + ' (single: +' + a.top + ') | satisfaction ' + b.sat.toFixed(1) + ' against ' + a.sat.toFixed(1) + ' | missed ' + b.missed);
    check('a great hall stands 9 m taller in the section, lifts the day a little and misses nobody', b.top === a.top + 9 && b.sat > a.sat + 0.2 && b.sat < a.sat + 2 && b.missed === 0); }
  // v1.30: a high concourse. With the sample's concourse double height its section stands 9 m taller and a lounge
  // tower on it starts from the higher roof; passengers who waited at its gates say so and the day is a little
  // better; a save keeps the height on a concourse and drops it from security
  { const run = tall => { const w = sampleWorld(); const c = w.zones.find(z => z.type === 'concourse'); if (tall) c.tall = true; const s = new Sim(w, 7); s.relayout();
      const lot = (s.d.shops.get(c.id) ?? []).find(q => !q.court && q.pts.length === 4 && q.depth >= 15); if (lot) { c.uses = { [lot.key]: 'tower' }; c.towerFloors = { [lot.key]: 3 }; s.relayout(); }
      s.startDay(); while (s.day < 1 && s.t < 23.9 * 60) s.step(0.25);
      const m = { x: c.x + c.w / 2, y: c.y + c.h / 2 }; const sec = sectionAlong(w, s.d, { x: m.x, y: m.y + 200 }, { x: m.x, y: m.y - 200 }, 'x'); const slab = sec.slabs.find(q => q.type === 'concourse');
      const tw = lot ? sectionAlong(w, s.d, { x: lot.door.x, y: m.y + 200 }, { x: lot.door.x, y: m.y - 200 }, 'x').towers ?? [] : [];
      return { sat: s.stats.satSum / Math.max(1, s.stats.satN), top: slab ? slab.z1 : 0, tower: tw.length ? tw[0].z0 : -1, missed: s.stats.missed, told: s.pax.filter(p => (p.log ?? []).includes('waited under the high roof')).length, w }; };
    const a = run(false), b = run(true); const w2 = JSON.parse(JSON.stringify(b.w)); w2.zones.find(z => z.type === 'security').tall = true; const mg = migrateWorld(w2);
    const kept = mg.zones.find(z => z.type === 'concourse').tall === true, dropped = mg.zones.find(z => z.type === 'security').tall === undefined;
    console.log('a high concourse: its roof at +' + b.top + ' (single: +' + a.top + '), a lounge tower from +' + b.tower + ' (single: +' + a.tower + ') | satisfaction ' + b.sat.toFixed(1) + ' against ' + a.sat.toFixed(1) + ' | missed ' + b.missed + ' | a save keeps it ' + kept + ', drops it from security ' + dropped);
    check('a high concourse stands 9 m taller in the section with its tower on top, lifts the day a little and is kept through a save', b.top === a.top + 9 && a.tower > 0 && b.tower === a.tower + 9 && b.sat > a.sat + 0.2 && b.sat < a.sat + 2 && a.told === 0 && b.missed === a.missed && kept && dropped); }
  // v1.31: tree columns. A single-height concourse has none; high, its inner rows are trees at twice the bay, every
  // bough inside the building, the wall rows still columns; the great hall has them too, and the section draws them
  { const w = sampleWorld(); const c = w.zones.find(z => z.type === 'concourse'), h = w.zones.find(z => z.type === 'checkin'); const none = FIT.treesOf(c) === null && FIT.treesOf(h) === null;
    c.tall = true; h.tall = true; const d = derive(w); const sw = d.budgets.get(c.id)?.spineW || 9; const G = FIT.gridOf(c, sw), T = FIT.treesOf(c, sw), H = FIT.treesOf(h), GH = FIT.gridOf(h);
    const inC = T.trees.every(t => SHAPES.inZone(t.base, c) && t.arms.length === 4 && t.arms.every(a => SHAPES.inZone(a, c))), inH = H.trees.every(t => SHAPES.inZone(t.base, h) && t.arms.every(a => SHAPES.inZone(a, h)));
    const perRow = T.trees.length / T.rows.length, bays = G.us.length - 1; const walls = !T.rows.includes(G.vs[0]) && !T.rows.includes(G.vs[G.vs.length - 1]);
    const m = { x: c.x + c.w / 2, y: c.y + c.h / 2 }; const sec = sectionAlong(w, d, { x: c.x - 40, y: m.y }, { x: c.x + c.w + 40, y: m.y }, 'x'); const st = sec.trees ?? [];
    const w0 = sampleWorld(); const sec0 = sectionAlong(w0, derive(w0), { x: c.x - 40, y: m.y }, { x: c.x + c.w + 40, y: m.y }, 'x');
    console.log('tree columns: none under a single-height roof ' + none + ' | the high concourse ' + T.trees.length + ' in ' + T.rows.length + ' rows (' + bays + ' bays of ordinary grid), the great hall ' + H.trees.length + ' in ' + H.rows.length + ' | a cut along the concourse shows ' + st.length + ', forking at +' + (st[0]?.fork ?? 0).toFixed(1) + ' to +' + (st[0]?.top ?? 0).toFixed(1));
    check('a high concourse and a great hall stand on tree columns at twice the bay, every bough inside the building, the wall columns kept, drawn in the section; a single-height building has none',
      none && inC && inH && walls && T.rows.length === 2 && Math.abs(perRow - Math.round(bays / 2)) < 0.01 && H.trees.length >= 4 && H.rows.length === GH.vs.length - 2 && st.length === perRow && st.every(t => t.top - t.fork > 8 && t.s1 > t.s + 2 && t.s0 < t.s - 2) && (sec0.trees ?? []).length === 0); }
  // v1.24: roofs that move: two more architectures, kept through a save
  { const names = CFG.STYLES.map(q => q.name + ' (' + q.roof + ')'); const w = sampleWorld(); w.sites[0].style = 5; const kept = migrateWorld(JSON.parse(JSON.stringify(w))).sites[0].style; w.sites[0].style = 9; const bad9 = migrateWorld(JSON.parse(JSON.stringify(w))).sites[0].style;
    console.log('architectures: ' + names.join(', ') + ' | style 5 through a save: ' + kept + ', style 9: ' + bad9);
    check('there are six architectures with a wave and a folded roof among them, a save keeps the sixth and drops one that does not exist', CFG.STYLES.length === 6 && CFG.STYLES.some(q => q.roof === 'wave') && CFG.STYLES.some(q => q.roof === 'folded') && kept === 5 && bad9 === undefined); }
  // v1.25: the consolidation. A tower's floor plates stay inside their lot on a long room and a square one at six
  // floors; a room joins across a hidden break in its band; the wave and the fold are in the section; the viewing deck is
  // open to everyone, costs them nothing and is drawn in use
  { const inside = (q, P) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; const c = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x); if (Math.abs(c) < 1e-6) continue; if (!sg) sg = Math.sign(c); else if (Math.sign(c) !== sg) return false; } return true; };
    const lots = [[{ x: 0, y: 0 }, { x: 48, y: 0 }, { x: 48, y: 16 }, { x: 0, y: 16 }], [{ x: 0, y: 0 }, { x: 22, y: 0 }, { x: 22, y: 22 }, { x: 0, y: 22 }], [{ x: 0, y: 0 }, { x: 30, y: 4 }, { x: 28, y: 24 }, { x: -3, y: 19 }]];
    let out = 0, small = 1e9; for (const P of lots) for (let k = 0; k < 6; k++) { const q = FIT.towerPlate(P, k, CFG.TOWER.turn, CFG.TOWER.step, 0.09); out += q.filter(c => !inside(c, P)).length; small = Math.min(small, Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) / Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y)); }
    console.log('tower plates: ' + out + ' corners outside their lot over three lots and six floors, the smallest plate ' + Math.round(small * 100) + '% of the length of its lot');
    check('no floor of a tower, with its terrace slab, hangs over the room next door, and none shrinks to nothing', out === 0 && small > 0.3);
    // a join across a break in the band
    const w = sampleWorld(); const s = new Sim(w, 7); s.relayout(); const c = w.zones.find(z => z.type === 'concourse'); const L0 = s.d.shops.get(c.id).filter(q => !q.court && q.tenant !== 'dutyfree' && q.side === 'B').sort((p, q) => p.u0 - q.u0);
    let joined = 0, pairs = 0; for (let i = 0; i + 1 < L0.length; i++) { if (Math.abs(L0[i + 1].u0 - L0[i].u1) > 0.6 || Math.abs(L0[i + 1].depth - L0[i].depth) > 1.5) continue; pairs++;
      c.rooms = [{ side: 'B', u0: L0[i].u0 - 0.2, u1: L0[i + 1].u1 + 0.2 }]; const d2 = derive(w); const got = d2.shops.get(c.id).find(q => q.side === 'B' && Math.abs(q.u0 - L0[i].u0) < 0.3); if (got && Math.abs(got.u1 - L0[i + 1].u1) < 0.3 && d2.shops.get(c.id).length === s.d.shops.get(c.id).length - 1) joined++; }
    delete c.rooms; console.log('joined rooms: ' + joined + ' of ' + pairs + ' pairs of lots side by side on the south band make one room');
    check('any two lots side by side at one depth can be one room, across a break in the band too', pairs >= 15 && joined === pairs);
    // the wave and the fold in the section
    const prof = st => { const w2 = sampleWorld(); w2.sites[0].style = st; const d2 = derive(w2); const c2 = w2.zones.find(z => z.type === 'concourse'); const sec = sectionAlong(w2, d2, { x: c2.x - 40, y: c2.y + c2.h / 2 }, { x: c2.x + c2.w + 40, y: c2.y + c2.h / 2 }, 'x'); return sec.slabs.find(q => q.type === 'concourse')?.roof; };
    const wv = prof(4), fd = prof(5), fl = prof(0); const peaks = a => a.filter((h, i) => i > 0 && i < a.length - 1 && h > a[i - 1] && h >= a[i + 1]).length;
    console.log('roofs in the section along the concourse: wave ' + peaks(wv) + ' crests to ' + Math.max(...wv).toFixed(1) + ' m, folded ' + peaks(fd) + ' ridges to ' + Math.max(...fd).toFixed(1) + ' m, flat: ' + (fl ? 'a line' : 'none'));
    check('a cut along a 600 m concourse shows ten crests of the wave and forty ridges of the fold, each to the same height as the model, and nothing for a flat roof', peaks(wv) === 10 && peaks(fd) === 40 && Math.abs(Math.max(...wv) - 0.45 - CFG.ROOFS.max) < 0.2 && Math.abs(Math.max(...fd) - Math.max(...wv)) < 0.6 && fl === undefined);
    // the deck
    const i = L0.findIndex((q, k) => k > 3 && L0[k + 1] && Math.abs(L0[k + 1].u0 - q.u1) < 0.6); c.rooms = [{ side: 'B', u0: L0[i].u0 - 0.2, u1: L0[i + 1].u1 + 0.2, use: 'tower' }]; s.relayout(); const tw = s.d.shops.get(c.id).find(q => q.use === 'tower');
    s.startDay(); let up = 0, high = 0, onDeck = 0, low = 0; while (s.day < 1 && s.t < 23.9 * 60) { s.step(0.25); if (Math.abs(s.t % 30) < 0.13) { const m = SEAT.seating(s); for (const p of s.pax) if (p.stage === 'shopping' && p.shop === tw) { const at = m.get(p.id); if (p.deck) { up++; if (at?.up === tw.floors) onDeck++; } if (at?.up) high++; else low++; } } }
    const said = s.stats.needs.deck ?? 0;
    console.log('the viewing deck: ' + said + ' went up in the day | at the half hours ' + up + ' seen up there, ' + onDeck + ' drawn on the deck; of the guests of the tower ' + high + ' drawn upstairs and ' + low + ' in the room at its foot | lounge takings ' + Math.round(s.stats.rev.lounges));
    check('passengers with time to spare go up to the viewing deck, are drawn on it, and the guests of the tower are spread over its floors', said > 40 && up > 5 && onDeck === up && high > low && s.stats.missed === 0); }
  // v1.26: the swept canopy over the departures kerb, as the section meets it
  { const can = (st, tall, along) => { const w = sampleWorld(); w.sites[0].style = st; const h = w.zones.find(z => z.type === 'checkin'); if (tall) h.tall = true; const d2 = derive(w); const mx = h.x + h.w * 0.4;
      const sec = along ? sectionAlong(w, d2, { x: h.x - 20, y: h.y + h.h + 12 }, { x: h.x + h.w + 20, y: h.y + h.h + 12 }, 'x') : sectionAlong(w, d2, { x: mx, y: h.y + h.h + 200 }, { x: mx, y: h.y - 100 }, 'x'); const hall = sec.slabs.find(q => q.type === 'checkin');
      return { c: sec.slabs.find(q => q.canopy)?.canopy, hall, low: sec.slabs.filter(q => q.type === 'curb' && q.level === 0 && q.canopy).length }; };
    const a = can(0, false), b = can(0, true), c = can(4, false), e = can(0, false, true); const { out, lift } = CFG.canopyOf(30, false);
    console.log('the canopy: leaves the hall at +' + a.c.z.toFixed(1) + ' and reaches ' + Math.abs(a.c.s1 - a.c.s0).toFixed(1) + ' m out, its edge ' + a.c.lift.toFixed(1) + ' m higher | a great hall: +' + b.c.z.toFixed(1) + ', ' + Math.abs(b.c.s1 - b.c.s0).toFixed(1) + ' m | under the wave: +' + c.c.z.toFixed(1) + ' | cut along the kerb: ' + (e.c ? 'drawn' : 'none'));
    check('the section shows the departures kerb under a canopy that leaves the hall at its eaves, reaches over the kerb towards the road and lifts at its edge; a great hall carries it higher and further, a wave lifts it where the wave is high, the arrivals kerb has none', a.c && a.hall && Math.abs(a.c.s0 - a.hall.s0) < 1.5 && a.c.s1 < a.c.s0 && Math.abs(a.c.z - (a.hall.z1 - 0.4)) < 0.01 && a.c.lift > 2 && a.c.lift <= CFG.CANOPY.liftMax && Math.abs(b.c.z - a.c.z - 9) < 0.01 && Math.abs(b.c.s1 - b.c.s0) > Math.abs(a.c.s1 - a.c.s0) + 2 && c.c.z > a.c.z + 0.4 && a.low === 0 && !e.c && Math.abs(out - 21.6) < 0.01 && lift > 4); }
  // v1.27: roofs for hubs and for buildings drawn free
  { const hub = { x: 1000, y: 1000, w: 110, h: 110, sides: 32 }, hex = { ...hub, sides: 6 }, small = { ...hub, w: 24, h: 24 }; const cc = { x: 1055, y: 1055 };
    const W = ROOF.hubRoof(hub, CFG.STYLES[4]), F = ROOF.hubRoof(hub, CFG.STYLES[5]), D = ROOF.hubRoof(hub, CFG.STYLES[1]), X = ROOF.hubRoof(hex, CFG.STYLES[5]);
    const eave = k => F.rays[k].p; const lan = (H, k) => ({ x: cc.x + (H.rays[k].p.x - cc.x) * H.fl, y: cc.y + (H.rays[k].p.y - cc.y) * H.fl });
    console.log('a 110 m hub: wave ' + W.at(W.rays[0].p).toFixed(1) + ' m at the eave, ' + W.at(lan(W, 0)).toFixed(1) + ' at the lantern | pleated: ' + F.rays.filter(r => r.tri).length + ' ridges, ' + F.at(eave(0)).toFixed(1) + ' m on a ridge and ' + F.at(eave(1)).toFixed(1) + ' in a valley at the eave | a hexagon: ' + X.rays.filter(r => r.tri).length + ' ridges | a dome: ' + D.at(lan(D, 0)).toFixed(1) + ' m at the lantern');
    check('a hub takes its terminal’s roof: a wave that swells from the eave to a crest at the lantern, a crown of pleats with a ridge at every corner of a hexagon and sixteen round a round hub, a dome under a vault; a flat roof and a hub under 28 m keep the flat one', W.at(W.rays[0].p) < 0.05 && Math.abs(W.at(lan(W, 0)) - W.amp) < 0.05 && F.rays.filter(r => r.tri).length === 16 && Math.abs(F.at(eave(0)) - F.amp) < 0.05 && F.at(eave(1)) < 0.05 && X.rays.filter(r => r.tri).length === 6 && Math.abs(D.at(lan(D, 0)) - 8) < 0.05 && D.at(D.rays[3].p) < 0.05 && !ROOF.hubRoof(hub, CFG.STYLES[0]) && !ROOF.hubRoof(small, CFG.STYLES[4]) && !ROOF.hubRoof(hub, CFG.STYLES[2]));
    // a free area on the sample's concourse, with a courtyard cut in it
    const w = sampleWorld(); w.sites[0].style = 5; const c = w.zones.find(z => z.type === 'concourse'); const ex = c.x + c.w, ey = c.y;
    w.zones.push({ id: w.nextId++, type: 'concourse', level: c.level, x: ex - 30, y: ey - 120, w: 190, h: 230, poly: [{ x: ex - 30, y: ey - 20 }, { x: ex + 60, y: ey - 120 }, { x: ex + 160, y: ey - 60 }, { x: ex + 130, y: ey + 90 }, { x: ex + 20, y: ey + 110 }], stands: [] });
    w.cuts = [{ id: w.nextId++, level: c.level, pts: [{ x: ex + 50, y: ey - 40 }, { x: ex + 95, y: ey - 40 }, { x: ex + 95, y: ey + 20 }, { x: ex + 50, y: ey + 20 }] }];
    const d2 = derive(w); const sh = d2.shellOf.get(c.id); const R = ROOF.shellRoof(sh.outer, CFG.STYLES[5]);
    const area = r => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };
    const whole = sh.rings.reduce((t, r) => t + (r === sh.outer ? area(r) : -area(r)), 0); const bands = SHELL.bandsOf(sh.rings, R.o, R.u, R.qs);
    const got = bands.reduce((t, b) => t + b.polys.reduce((u, pg) => u + area(pg.outer) - pg.holes.reduce((v, h) => v + area(h), 0), 0), 0);
    const sec = sectionAlong(w, d2, { x: c.x + 40, y: c.y + c.h / 2 }, { x: ex + 150, y: c.y + c.h / 2 }, 'x'); const roofs = sec.slabs.filter(q => q.type === 'concourse' && q.roof); const top = Math.max(...roofs.flatMap(q => q.roof));
    const inCourt = sec.slabs.some(q => q.type === 'concourse' && q.s0 < (ex + 72 - c.x - 40) && q.s1 > (ex + 72 - c.x - 40));
    console.log('a free building with a courtyard under the folded plate: ' + (ROOF.freeShell(sh, d2.zones) ? 'one roof' : 'pieces') + ' over ' + Math.round(whole) + ' m2 in ' + bands.length + ' bands (' + Math.round(got) + ' m2), its long axis ' + Math.round((R.q1 - R.q0)) + ' m | the section: ' + roofs.length + ' stretches of roof to ' + top.toFixed(1) + ' m');
    check('a free-drawn building with a courtyard has one folded roof across its long axis: the bands it is built from cover its floor and no more, and the section shows it over every piece', ROOF.freeShell(sh, d2.zones) && !!R && Math.abs(Math.abs(R.u.x) - 1) < 0.02 && Math.abs(got - whole) < whole * 0.01 && bands.length > 60 && roofs.length >= 2 && Math.abs(top - ROOF.SKIN - CFG.ROOFS.max) < 0.3 && sec.slabs.filter(q => q.type === 'concourse').every(q => q.roof)); }
  // v1.28: a gallery in the great hall
  { const mk = (gal, seed) => { const w = sampleWorld(); const h = w.zones.find(z => z.type === 'checkin'); h.tall = true; if (gal) h.gallery = true; return { w, h, s: new Sim(w, seed) }; };
    const A = mk(true, 7), B = mk(false, 7); const G = SEAT.galleries(A.s.d).get(A.h.id); const g = G.g; const h = A.h;
    const inside = g.bays.every(q => q.every(p => p.x >= h.x - 0.01 && p.x <= h.x + h.w + 0.01 && p.y >= h.y - 0.01 && p.y <= h.y + h.h + 0.01)); const kerb = A.s.d.frames.get(h.id).a.y;
    const farSide = g.bays.every(q => q.every(p => Math.abs(p.y - kerb) > h.h * 0.6)); const small = { ...h, id: 99001, y: h.y + 40, h: 20 }, low = { ...h, id: 99002, tall: false };
    let peak = 0, drawn = 0, high = 0; for (const S of [A.s, B.s]) { S.startDay(); while (S.day < 1 && S.t < 23.9 * 60) { S.step(0.25); if (S === A.s && Math.abs(S.t % 20) < 0.13) { const up = S.pax.filter(p => p.stage === 'gallery'); peak = Math.max(peak, up.length); const m = SEAT.seating(S); for (const p of up) { drawn++; if (m.get(p.id)?.z === CFG.GALLERY.up) high++; } } } }
    const n = A.s.stats.needs.gallery ?? 0; const more = A.s.stats.rev.food - B.s.stats.rev.food;
    const sec = sectionAlong(A.w, A.s.d, { x: h.x + h.w / 2 + 10, y: h.y + h.h + 120 }, { x: h.x + h.w / 2 + 10, y: h.y - 120 }, 'x'); const gs = sec.galleries ?? [], hall = sec.slabs.find(q => q.type === 'checkin');
    console.log('the gallery: ' + g.bays.length + ' bays, ' + Math.round(g.area) + ' m2, ' + G.seats.length + ' seats, ' + CFG.GALLERY.up + ' m up | in a day ' + n + ' sat there, ' + peak + ' at once at most, ' + high + ' of ' + drawn + ' drawn up on it | restaurants took ' + Math.round(more) + ' more | missed ' + A.s.stats.missed + ' | section: ' + gs.length + ' at +' + (gs[0] ? gs[0].z.toFixed(1) : '-'));
    check('a great hall’s gallery stands inside the hall along the wall away from the kerb, is at most its span long, and a hall too shallow or of one storey has none', inside && farSide && g.area <= CFG.GALLERY.span * CFG.GALLERY.max + 1 && G.seats.length > 120 && !FIT.galleryOf({ ...small, tall: true, gallery: true }) && !FIT.galleryOf({ ...low, gallery: true }));
    check('after check-in passengers with time in hand go up to the gallery, each to a seat of their own drawn at its height; the restaurants take more for it, nobody misses a flight, and every seat is given back by the end of the day', n > 300 && peak > 10 && peak <= G.seats.length && high === drawn && drawn > 50 && more > n * CFG.GALLERY.spend * 0.5 && A.s.stats.missed === 0 && (A.s.galOcc.get(h.id) ?? 0) === 0);
    check('the section shows the gallery as a floor inside the great hall, against the wall towards security', gs.length === 1 && !!hall && gs[0].s0 >= hall.s0 - 1 && gs[0].s1 <= hall.s1 + 1 && Math.abs(gs[0].z - (CFG.LEVELS[1].z0 + CFG.GALLERY.up)) < 0.01 && gs[0].z < hall.z1 - 6);
    const mw = migrateWorld(JSON.parse(JSON.stringify({ ...A.w, zones: A.w.zones.map(z => (z.type === 'claim' ? { ...z, gallery: true } : z.id === h.id ? { ...z } : z)) })));
    check('a save keeps the gallery on a great hall and drops it from anything else', mw.zones.find(z => z.id === h.id).gallery === true && !mw.zones.some(z => z.type !== 'checkin' && z.gallery)); }
  if (bad) { console.log(bad + ' CHECK(S) FAILED'); process.exit(1); } }
`;
const dir = mkdtempSync(join(tmpdir(), 'simtest-'));
const out = join(dir, 'run.mjs');
await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
process.argv[2] = process.argv[2] ?? '3';
await import(out);
