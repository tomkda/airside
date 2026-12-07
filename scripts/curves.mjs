// Bent piers (v0.20) and tapered piers (v0.21): a pier bent into an arc by its middle grip, or made wider at one end
// than the other by the grips on its end corners. Its stands, taxilanes, interior and walking routes follow its shape.
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const entry = `
import { derive, canPlacePier } from './src/world';
import * as W0 from './src/world';
import { sampleWorld } from './src/sample';
import { Sim } from './src/sim';
import { inZone, zonePts, arcOf, frameOf, toLocal, toWorld, polyArea, regrip, gripsOf, maxBend, minBendRadius, heart, endWidths, carryStands, geomOf } from './src/shapes';
let bad = 0;
const check = (what, ok) => { if (!ok) { bad++; console.log('   FAIL: ' + what); } };
const lim = { minLen: 60, minWide: 30, maxWide: 120, minDia: 60, maxDia: 400, snapDeg: 5 };
const mk = (bend, o = {}) => { const w = sampleWorld(); const z = { id: w.nextId++, type: 'concourse', level: 1, x: 3368, y: 2693, w: 500, h: 50, tier: 0, cls: 2, rot: 20 * Math.PI / 180, bend, ...o }; w.zones.push(z); return { w, z }; };
const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

{ // the geometry itself
  const z = { x: 1000, y: 1000, w: 500, h: 50, rot: 0.35, bend: 120 }; const A = arcOf(z); const F = frameOf(z);
  let err = 0; for (let i = 0; i < 200; i++) { const p = { x: F.x + rnd() * F.w, y: F.y + rnd() * F.h }; const q = toLocal(z, toWorld(z, p)); err = Math.max(err, Math.hypot(q.x - p.x, q.y - p.y)); }
  console.log('geometry: a 500 m chord bent 120 m is', Math.round(A.La), 'm round the bend, centreline radius', Math.round(A.R), 'm | there and back error', err.toExponential(1), 'm');
  check('straighten and bend back is exact', err < 1e-6);
  const straight = { x: 1000, y: 1000, w: 500, h: 50, rot: 0.35 };
  const ends0 = gripsOf(straight, true).filter(g => g.grip === 'a' || g.grip === 'b').map(g => g.p);
  const m0 = gripsOf(straight, true).find(g => g.grip === 'm').p;
  const perp = { x: -Math.sin(0.35), y: Math.cos(0.35) };
  const g1 = regrip(straight, 'm', { x: m0.x + perp.x * 100, y: m0.y + perp.y * 100 }, true, lim);
  const ends1 = gripsOf(g1, true).filter(g => g.grip === 'a' || g.grip === 'b').map(g => g.p);
  const moved = Math.max(...ends0.map((p, i) => Math.hypot(p.x - ends1[i].x, p.y - ends1[i].y)));
  const m1 = gripsOf(g1, true).find(g => g.grip === 'm').p;
  console.log('bend grip: pulled 100 m sideways → bend', g1.bend, '| ends moved', moved.toFixed(3), 'm | the middle is now', Math.hypot(m1.x - m0.x, m1.y - m0.y).toFixed(1), 'm from where it was');
  check('both ends stay where they are', moved < 0.01);
  check('the middle follows the cursor', g1.bend === 100 && Math.abs(Math.hypot(m1.x - m0.x, m1.y - m0.y) - 100) < 0.5);
  const g2 = regrip(g1, 'm', m0, true, lim);
  check('pulled back to the line it is straight again', !g2.bend && g2.w === 500);
  const g3 = regrip(straight, 'm', { x: m0.x + perp.x * 900, y: m0.y + perp.y * 900 }, true, lim);
  check('a bend stops at the tightest radius the width allows', Math.abs(g3.bend - maxBend(500, 50)) < 1e-9 && arcOf(g3).R >= minBendRadius(50) - 1e-6);
  const g4 = regrip(g1, 'b', { x: ends1[0].x + 300, y: ends1[0].y + 20 }, true, lim);
  const a4 = gripsOf(g4, true).find(g => g.grip === 'a').p;
  check('a bent pier still stretches and swings by its end, far end fixed', !!g4.bend && Math.hypot(a4.x - ends1[0].x, a4.y - ends1[0].y) < 0.05);
  const g5 = regrip(g1, 's', toWorld(g1, { x: frameOf(g1).x + frameOf(g1).w / 2, y: g1.y + g1.h / 2 + 40 }), true, lim);
  const h5 = heart(g5), h1 = heart(g1);
  check('a bent pier widens about its centreline', g5.h === 80 && Math.hypot(h5.x - h1.x, h5.y - h1.y) < 0.01); }

for (const bend of [120, -120]) {
  const { w, z } = mk(bend); const d = derive(w);
  const mine = d.gates.filter(g => g.zone.id === z.id); const n = mine.filter(g => g.key[0] === 'n').length, s = mine.filter(g => g.key[0] === 's').length;
  const shops = d.shops.get(z.id) ?? []; const out = shops.filter(sh => sh.pts.some(p => !inZone(p, z, 0.6))).length;
  const T = d.termOf.get(z.id);
  console.log('a 500 m pier bent', bend > 0 ? 'south' : 'north', 'by 120 m:', mine.length, 'gates (north wall', n + ', south wall', s + '),', mine.filter(g => g.rwys[0].size).length, 'reach a runway |', shops.length, 'lots,', out, 'outside the building |', T ? T.name + (T.active ? ' open' : ' closed') + ', ' + T.gateAreas + ' concourses' : 'no terminal', '| people movers', d.trainLinks.filter(l => l.apm).length);
  check('it is a valid place for a pier', canPlacePier(w, z, z.id).ok);
  // (bent north, the outside faces taxiway A and the concourse's own apron, which take some of its stands)
  if (bend > 0) check('more stands on the outside of the bend than the inside', s > n);
  check('every stand reaches a runway', mine.length >= 15 && mine.every(g => g.rwys[0].size > 0));
  check('every shop lot is inside the building', shops.length > 40 && out === 0);
  check('each stand faces square off its own piece of wall', mine.every(g => Math.abs(Math.hypot(g.outward.x, g.outward.y) - 1) < 1e-6) && new Set(mine.filter(g => g.key[0] === 's').map(g => g.ang.toFixed(3))).size === s);
  check('it joins the terminal it was bent out of (no people mover)', T && T.active && T.gateAreas === 2 && d.trainLinks.filter(l => l.apm).length === 0);
}
{ const { w, z } = mk(undefined, { w: 180, h: 50 }); z.bend = maxBend(180, 50); const d = derive(w);
  const mine = d.gates.filter(g => g.zone.id === z.id);
  console.log('a short pier bent as far as it goes (radius', Math.round(arcOf(z).R) + ' m):', mine.length, 'gates,', mine.filter(g => g.key[0] === 'n').length, 'on the inside |', d.gateGuides.find(g => g.zone.id === z.id && g.side === 'n')?.note ?? '');
  check('no stands on the inside of a bend too tight for them', mine.filter(g => g.key[0] === 'n').length === 0 && mine.length > 0); }
{ // gentle bends and big aircraft: the building's own wall must never count as an obstacle to its own stands
  const { newWorld } = W0; const count = (bend, cls, w0 = 600) => { const w = newWorld(); w.runways.push({ id: w.nextId++, a: { x: 1900, y: 2300 }, b: { x: 4500, y: 2300 } });
    const z = { id: w.nextId++, type: 'concourse', level: 1, x: 2700, y: 2900, w: w0, h: 50, tier: 0, cls, bend }; w.zones.push(z);
    const g = derive(w).gates.filter(q => q.zone.id === z.id); return { n: g.filter(q => q.key[0] === 'n').length, s: g.filter(q => q.key[0] === 's').length }; };
  const flat = count(undefined, 2), g8 = count(8, 2), g30 = count(30, 2), big = count(120, 3, 700), bigFlat = count(undefined, 3, 700);
  console.log('a 600 m bar, A320 stands a side: straight', flat.n + '/' + flat.s, '| bent 8 m', g8.n + '/' + g8.s, '| bent 30 m', g30.n + '/' + g30.s, '|| a 700 m A380 bar: straight', bigFlat.n + '/' + bigFlat.s, '| bent 120 m', big.n + '/' + big.s);
  check('a gentle bend keeps about as many stands as a straight bar', Math.abs(g8.n - flat.n) <= 1 && Math.abs(g8.s - flat.s) <= 1 && g30.n >= flat.n - 2 && g30.s >= flat.s);
  check('A380 stands on both walls of a bent bar', big.s >= bigFlat.s && big.n >= 1); }
{ // a straight pier drawn into the bent one joins it
  const { w, z } = mk(120); const tip = toWorld(z, { x: frameOf(z).x + frameOf(z).w - 20, y: z.y + z.h / 2 });
  const p2 = { id: w.nextId++, type: 'concourse', level: 1, x: tip.x - 10, y: tip.y - 25, w: 300, h: 50, tier: 0, cls: 2, rot: -0.9 }; w.zones.push(p2);
  const c = { x: p2.x + 150, y: p2.y + 25 }; p2.x += tip.x - (c.x - 150 * Math.cos(-0.9)) - 0; p2.y += tip.y - (c.y - 150 * Math.sin(-0.9));
  const d = derive(w); const T = d.termOf.get(p2.id);
  console.log('a straight pier drawn out of the bent one:', T ? T.name + (T.active ? ' open' : ' closed') + ', ' + T.gateAreas + ' concourses' : 'no terminal', '| people movers', d.trainLinks.filter(l => l.apm).length);
  check('it is one terminal of three concourses, joined by overlap', T && T.active && T.gateAreas === 3 && d.trainLinks.filter(l => l.apm).length === 0); }
{ // a round hub set on the tip of the bent pier joins it too
  const { w, z } = mk(120); const tip = toWorld(z, { x: frameOf(z).x + frameOf(z).w - 10, y: z.y + z.h / 2 });
  const hub = { id: w.nextId++, type: 'concourse', level: 1, x: tip.x - 70, y: tip.y - 70, w: 140, h: 140, tier: 0, cls: 2, sides: 32 }; w.zones.push(hub);
  const d = derive(w); const T = d.termOf.get(hub.id);
  console.log('a round hub on the tip of the bent pier:', T ? T.name + (T.active ? ' open' : ' closed') + ', ' + T.gateAreas + ' concourses' : 'no terminal', '| people movers', d.trainLinks.filter(l => l.apm).length, '| hub lots', (d.shops.get(hub.id) ?? []).length);
  check('the hub is part of the same terminal, joined by overlap', T && T.active && T.gateAreas === 3 && d.trainLinks.filter(l => l.apm).length === 0); }
{ // v0.21: tapered piers, straight and bent
  const z = { x: 1000, y: 1000, w: 500, h: 60, rot: 0.35, bend: 100, taper: 40 }; const F = frameOf(z);
  let err = 0; for (let i = 0; i < 200; i++) { const p = { x: F.x + rnd() * F.w, y: F.y + rnd() * F.h }; const q = toLocal(z, toWorld(z, p)); err = Math.max(err, Math.hypot(q.x - p.x, q.y - p.y)); }
  const ends = endWidths(z); const P = zonePts({ x: 1000, y: 1000, w: 500, h: 60, taper: 40 });
  const wWest = Math.hypot(P[0].x - P[3].x, P[0].y - P[3].y), wEast = Math.hypot(P[1].x - P[2].x, P[1].y - P[2].y);
  console.log('taper: a 60 m pier with a 40 m taper is', wWest, 'm wide at one end and', wEast, 'm at the other | there and back error (bent and tapered)', err.toExponential(1), 'm');
  check('the ends are as wide as the taper says', ends[0] === 40 && ends[1] === 80 && Math.abs(wWest - 40) < 1e-9 && Math.abs(wEast - 80) < 1e-9);
  check('straighten and bend back is exact on a bent, tapered bar', err < 1e-6);
  const st = { x: 1000, y: 1000, w: 500, h: 60, rot: 0.35 }; const tb = gripsOf(st, true).find(g => g.grip === 'tb').p; const c0 = heart(st);
  const out = { x: tb.x + Math.sin(0.35) * 20, y: tb.y - Math.cos(0.35) * 20 };   // 20 m further off the centreline
  const g1 = regrip(st, 'tb', out, true, lim); const e1 = endWidths(g1); const a0 = gripsOf(st, true).find(g => g.grip === 'a').p, a1 = gripsOf(g1, true).find(g => g.grip === 'a').p, b0 = gripsOf(st, true).find(g => g.grip === 'b').p, b1 = gripsOf(g1, true).find(g => g.grip === 'b').p;
  console.log('taper grip: east end pulled 20 m wider a side → ends', e1[0], 'and', e1[1], 'm | centreline ends moved', Math.max(Math.hypot(a1.x - a0.x, a1.y - a0.y), Math.hypot(b1.x - b0.x, b1.y - b0.y)).toFixed(3), 'm');
  check('one end widens, the other keeps its width, the centreline stays put', e1[0] === 60 && e1[1] === 100 && Math.hypot(a1.x - a0.x, a1.y - a0.y) < 0.01 && Math.hypot(b1.x - b0.x, b1.y - b0.y) < 0.01);
  const g2 = regrip(g1, 'tb', tb, true, lim);
  check('pulled back, it is a plain pier again', !g2.taper && g2.h === 60);
  const g3 = regrip(st, 'ta', a0, true, lim);
  check('an end stops at the narrowest an end may be', endWidths(g3)[0] === 24 && endWidths(g3)[1] === 60); }
for (const [name, extra] of [['a straight tapered pier', { taper: 40, h: 60, y: 2688 }], ['a bent and tapered pier', { taper: -36, h: 60, y: 2688, bend: 110 }]]) {
  const { w, z } = mk(extra.bend, extra); const d = derive(w);
  const mine = d.gates.filter(g => g.zone.id === z.id); const shops = d.shops.get(z.id) ?? []; const out = shops.filter(sh => sh.pts.some(p => !inZone(p, z, 0.6))).length;
  const inside = mine.filter(g => !inZone(g.door, z)).length, standIn = mine.filter(g => inZone(g.stand, z, 2)).length; const T = d.termOf.get(z.id);
  console.log(name + ':', mine.length, 'gates,', mine.filter(g => g.rwys[0].size).length, 'reach a runway |', shops.length, 'lots,', out, 'outside the building | doors outside', inside, '| stands inside the building', standIn, '|', T ? T.name + (T.active ? ' open' : ' closed') + ', ' + T.gateAreas + ' concourses' : 'no terminal');
  check('it is a valid place for a pier', canPlacePier(w, z, z.id).ok);
  check('stands on both long walls, every one reaching a runway', mine.filter(g => g.key[0] === 'n').length >= 4 && mine.filter(g => g.key[0] === 's').length >= 4 && mine.every(g => g.rwys[0].size > 0));
  check('every door is inside the building and every stand outside it', inside === 0 && standIn === 0);
  check('every shop lot is inside the building', shops.length > 30 && out === 0);
  check('it is part of the terminal it was drawn out of', T && T.active && T.gateAreas === 2);
}
{ // v0.42: a tapered pier's interior is re-planned for its width along it: holdrooms keep their depth, lots take the taper
  for (const [name, extra] of [['a pier 40 m wide at one end and 80 m at the other', { taper: 40, h: 60, y: 2688 }], ['one 30 m wide at one end and 110 m at the other', { taper: 80, h: 70, y: 2683 }], ['a bent one 78 m wide at one end and 42 m at the other', { taper: -36, h: 60, y: 2688, bend: 110 }]]) {
    const { w, z } = mk(extra.bend, extra); const d = derive(w); const F = frameOf(z); const hy = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const holds = (d.frames.get(z.id)?.items ?? []).filter(i => i.k === 'hold').map(i => ({ u: toLocal(z, i.pts[0]).x - F.x, D: hy(i.pts[0], i.pts[i.pts.length - 1]), L: hy(i.pts[0], i.pts[1]) })).filter(h => h.D < h.L * 3);   // (the ones along a wall, not across an end)
    const lots = (d.shops.get(z.id) ?? []).map(s => ({ u: toLocal(z, s.pts[0]).x - F.x, D: s.depth, out: s.pts.some(p => !inZone(p, z, 0.6)) }));
    const wide = z.taper > 0 ? (q) => q.u > F.w - 120 : (q) => q.u < 120, narrow = z.taper > 0 ? (q) => q.u < 120 : (q) => q.u > F.w - 120;
    const dW = Math.max(...lots.filter(wide).map(q => q.D)), dN = Math.max(...lots.filter(narrow).map(q => q.D));
    console.log(name + ': holdrooms ' + Math.min(...holds.map(h => h.D)).toFixed(1) + '–' + Math.max(...holds.map(h => h.D)).toFixed(1) + ' m deep | deepest lot at the wide end ' + dW.toFixed(1) + ' m, at the narrow end ' + dN.toFixed(1) + ' m');
    check('every holdroom along a wall of ' + name + ' is 9 m deep, from end to end', holds.length >= 6 && holds.every(h => Math.abs(h.D - 9) < 0.2));
    check('its lots are deeper at the wide end than at the narrow end, and every one is inside the building', dW > dN + 8 && lots.every(q => !q.out)); } }
{ // v0.42 (cases found by review): the holdroom's edge line, every lot's corners and the spine line, at extreme tapers
  const segD = (p, a, b) => { const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1))); return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)); };
  for (const [name, extra] of [['24 m at one end and 160 m at the other', { taper: 136, h: 92, y: 2672 }], ['the same the other way round, its north gates off', { taper: -136, h: 92, y: 2672, off: ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10', 'n11', 'n12', 'n13', 'n14', 'n15', 'n16', 'n17', 'n18', 'n19', 'n20'] }], ['bent and 30 to 110 m', { taper: 80, h: 70, y: 2683, bend: 90 }]]) {
    const { w, z } = mk(extra.bend, extra); const d = derive(w); const items = d.frames.get(z.id)?.items ?? []; const out = zonePts(z); const F = frameOf(z);
    const wallD = p => Math.min(...out.map((a, i) => segD(p, a, out[(i + 1) % out.length])));
    const lanes = items.filter(i => i.k === 'lane' && Math.abs(toLocal(z, i.pts[0]).y - toLocal(z, i.pts[i.pts.length - 1]).y) < 1);
    const laneErr = Math.max(0, ...lanes.flatMap(i => i.pts.filter(p => { const u = toLocal(z, p).x - F.x; return u > 12 && u < F.w - 12; }).map(p => Math.abs(wallD(p) - 9))));   // (clear of the ends, where the nearest wall is the end wall)
    const lots = d.shops.get(z.id) ?? []; const thin = lots.filter(q => Math.min(Math.hypot(q.pts[0].x - q.pts[3].x, q.pts[0].y - q.pts[3].y), Math.hypot(q.pts[1].x - q.pts[2].x, q.pts[1].y - q.pts[2].y)) < 1).length;
    const sp = items.filter(i => i.k === 'spine').flatMap(i => i.pts.map(p => toLocal(z, p).y)); const skew = sp.length ? Math.max(...sp) - Math.min(...sp) : 0;
    console.log('a tapered pier ' + name + ': holdroom edge lines off 9 m by ' + laneErr.toFixed(2) + ' m at most | lots with a collapsed corner ' + thin + ' | spine line off straight by ' + skew.toFixed(2) + ' m');
    check('a tapered pier ' + name + ' has its holdroom edge lines 9 m off the wall, no lot with a collapsed corner, and a straight spine line', lanes.length >= 2 && laneErr < 0.3 && thin === 0 && skew < 0.5); } }
{ // a wide-ended A380 pier still joins its taxilanes round the wide end
  const { w, z } = mk(54, { w: 320, h: 109, y: 2718 - 109 / 2, rot: 0.537, taper: 94, cls: 3 }); const d = derive(w);
  const mine = d.gates.filter(g => g.zone.id === z.id);
  console.log('a bent A380 pier 62 m wide at one end and 156 m at the other:', mine.length, 'gates,', mine.filter(g => g.rwys[0].size).length, 'reach a runway');
  check('every stand of a wide-ended A380 pier reaches a runway', mine.length > 0 && mine.every(g => g.rwys[0].size > 0)); }
{ // a taxiway drawn along a splayed wall does not take it over: the stands would reach across it at the wide end
  const { w, z } = mk(undefined, { x: 2900, y: 1700, w: 500, h: 92, rot: undefined, taper: 60 });
  w.ways.push({ id: w.nextId++, kind: 'taxi', a: { x: 2800, y: 1700 - 60 }, b: { x: 3500, y: 1700 - 60 }, cls: 2, lanes: 0 });
  const d = derive(w); const mine = d.gates.filter(g => g.zone.id === z.id && g.key[0] === 'n'); const tw = w.ways[w.ways.length - 1];
  const across = mine.filter(g => (g.stand.y - 19 - tw.a.y) < 8).length;
  console.log('a taxiway 60 m off the mid-point of a splayed wall:', mine.length, 'stands on that wall,', across, 'with a tail within 8 m of its centreline');
  check('no stand parks across the taxiway', across === 0); }
{ // v0.22: a path of piers. Two legs that run into a small round hall at the corner are one building.
  const w = sampleWorld(); const leg = (a, b) => { const L = Math.hypot(b.x - a.x, b.y - a.y); let rot = Math.atan2(b.y - a.y, b.x - a.x); if (rot > Math.PI / 2) rot -= Math.PI; else if (rot <= -Math.PI / 2) rot += Math.PI;
    const z = { id: w.nextId++, type: 'concourse', level: 1, x: (a.x + b.x) / 2 - L / 2, y: (a.y + b.y) / 2 - 25, w: L, h: 50, tier: 0, cls: 2, rot: rot || 1e-4 }; w.zones.push(z); return z; };
  const A = { x: 3390, y: 2650 }, B = { x: 3600, y: 2780 }, C = { x: 3900, y: 2780 };
  const l1 = leg(A, B); w.zones.push({ id: w.nextId++, type: 'concourse', level: 1, x: B.x - 30, y: B.y - 30, w: 60, h: 60, tier: 0, cls: 2, sides: 32 }); const l2 = leg(B, C);
  const d = derive(w); const T = d.termOf.get(l2.id); const g2 = d.gates.filter(g => g.zone.id === l2.id);
  console.log('two legs and a corner hall, drawn as a path out of the concourse:', T ? T.name + (T.active ? ' open' : ' closed') + ', ' + T.gateAreas + ' concourses' : 'no terminal', '| people movers', d.trainLinks.filter(l => l.apm).length, '| far leg', g2.length, 'gates,', g2.filter(g => g.rwys[0].size).length, 'reach a runway');
  check('a path is one building: no people mover, and the far leg has working gates', T && T.active && T.gateAreas === 4 && d.trainLinks.filter(l => l.apm).length === 0 && g2.length >= 6 && g2.every(g => g.rwys[0].size > 0)); }
{ // two days of flying from the bent pier alone
  const { w, z } = mk(-110, { w: 420 });
  // (v0.67: someone on a footbridge is on the upper level and in no building, and is where they should be)
  const onBridge = (sm, p) => sm.d.footbridges.some(fb => { const dx = fb.b.x - fb.a.x, dy = fb.b.y - fb.a.y, t = Math.max(0, Math.min(1, ((p.x - fb.a.x) * dx + (p.y - fb.a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - fb.a.x - dx * t, p.y - fb.a.y - dy * t) < 4; });
  const sim = new Sim(w, 7); const main = sim.world.zones.find(q => q.type === 'concourse' && q !== z); sim.relayout(); main.off = sim.d.gateSlots.filter(q => q.zone.id === main.id).map(q => q.key);   // every stand of the main concourse, whatever it is called
  sim.relayout(); sim.startDay(); let outside = 0, seen = 0, tick = 0; const used = new Set(); let st = null;
  // (v1.35: a miss after half an hour in a check-in or security queue is the staffing's, not the pier's)
  let lateWalk = 0, lateQueue = 0; const miss0 = sim.miss.bind(sim); sim.miss = p => { if (p.stage !== 'done') { if ((p.log ?? []).some(l => /^(\\d+) min in the (checkin|security) queue/.test(l) && parseInt(l) >= 30)) lateQueue++; else lateWalk++; } miss0(p); };
  sim.onDayEnd = r => { st = r.stats; console.log('flying:', r.label, '| flights', st.flights, '(' + used.size + ' at the bent pier so far)', 'missed', st.missed, 'stranded', st.stranded, '| people seen in the pier', seen, '(outside any building: ' + outside + ')'); };
  while (sim.day < 2) { sim.step(0.25); for (const f of sim.flights) if (f.gate && f.gate.zone.id === z.id) used.add(f.id);
    if (tick++ % 8 === 0) for (const p of sim.pax) if (p.level === 1 && !p.ride) { if (inZone(p, z, 1)) seen++; else if (!sim.d.zones.some(q => q.level === 1 && inZone(p, q, 4)) && !onBridge(sim, p)) outside++; } }
  check('every flight uses the bent pier', used.size >= st.flights && st.flights > 10);
  check('nobody stranded and nobody outside a building', st.stranded === 0 && outside === 0 && seen > 1000);
  console.log('missed after half an hour in a queue: ' + lateQueue + ' | missed otherwise: ' + lateWalk);
  check('nobody misses a flight but after half an hour in a check-in or security queue (60 at most)', lateWalk === 0 && lateQueue <= 60); }
{ // v0.56: built stands follow their walls through a reshape, worked out from where the drag began
  const z0 = { x: 900, y: 980, w: 200, h: 40, rot: 80 * Math.PI / 180 };
  const st = [toWorld(z0, { x: 950, y: 987 }), toWorld(z0, { x: 1050, y: 1013 })].map(p => ({ ...p, paid: 1 }));
  const A = toWorld(z0, { x: 900, y: 1000 }); const dA = st.map(q => Math.hypot(q.x - A.x, q.y - A.y));
  let worst = 0, wall = 0;
  for (const deg of [85, 90, 95, 100, 120]) { const p = { x: A.x + 200 * Math.cos(deg * Math.PI / 180), y: A.y + 200 * Math.sin(deg * Math.PI / 180) };
    const g = regrip(z0, 'b', p, true, lim); const out = carryStands(z0, g, st);
    out.forEach((q, i) => { worst = Math.max(worst, Math.abs(Math.hypot(q.x - A.x, q.y - A.y) - dA[i])); const l = toLocal(g, q), F = frameOf(g); wall = Math.max(wall, Math.abs(Math.min(l.y - F.y, F.y + F.h - l.y) - 7)); }); }
  console.log('built stands: a pier swung through upright keeps them', worst.toFixed(2), 'm from where they were along it,', wall.toFixed(2), 'm off their 7 m from the wall');
  check('a swing through upright carries the stands with the pier', worst < 0.5 && wall < 0.01);
  const back = carryStands(z0, geomOf(z0), st); check('the shape put back puts them back exactly', back.every((q, i) => Math.hypot(q.x - st[i].x, q.y - st[i].y) < 1e-9));
  const up = { x: 900, y: 980, w: 200, h: 40 }; const us = [{ x: 950, y: 987, paid: 1 }];
  const longer = carryStands(up, regrip(up, 'b', { x: 1160, y: 1000 }, true, lim), us); check('a stretch from the east end leaves them where they are', Math.hypot(longer[0].x - 950, longer[0].y - 987) < 1e-6);
  const wider = carryStands(up, { ...up, y: 970, h: 60 }, us); check('widening keeps them 7 m inside their wall', Math.abs(wider[0].y - 977) < 1e-6 && Math.abs(wider[0].x - 950) < 1e-6);
  const bent = { ...up, bend: 30 }; const bs = carryStands(up, bent, us); const bl = toLocal(bent, bs[0]);
  check('bending carries them onto the curve, 7 m inside the wall', Math.abs(bl.y - frameOf(bent).y - 7) < 1e-6 && inZone(bs[0], bent));
  const moved = carryStands(up, { ...up, x: 1000, y: 900 }, us); check('a move carries them rigidly', Math.abs(moved[0].x - 1050) < 1e-9 && Math.abs(moved[0].y - 907) < 1e-9);
}
console.log(bad ? bad + ' CHECK(S) FAILED' : 'all checks passed');
if (bad) process.exit(1);
`;
const dir = mkdtempSync(join(tmpdir(), 'curves-'));
const out = join(dir, 'run.mjs');
await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
await import(out);
