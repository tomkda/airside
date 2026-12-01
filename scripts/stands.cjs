// v1.11: stands come with the building (v0.56 had them built one by one). Drives the built page (needs playwright; run
// npm run build first). Exits 1 if a check fails.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  p.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await p.goto('file://' + path.resolve(__dirname, '../dist/index.html') + '?sample');
  await p.waitForTimeout(800);
  let fails = 0; const check = (what, ok) => { console.log((ok ? '  ok: ' : '  FAIL: ') + what); if (!ok) fails++; };
  const st = id => p.evaluate(id => { const g = window.__game, d = g.sim.d, w = g.sim.world;
    const z = id ? w.zones.find(q => q.id === id) : w.zones.filter(q => q.type === 'concourse').pop();
    const mine = d.gateSlots.filter(s => s.zone.id === z.id); const gates = d.gates.filter(q => q.zone.id === z.id);
    return { gates: d.gates.length, money: Math.round(g.sim.money), concs: w.zones.filter(q => q.type === 'concourse').length, id: z.id,
      stands: z.stands ? z.stands.length : -1, offered: mine.filter(s => !s.on).length, built: mine.filter(s => s.on).length, mine: gates.length, usable: gates.filter(q => d.gateUsable(q, q.cls)).length,
      aprons: d.aprons.filter(a => a.zone.id === z.id).length, shops: (d.shops.get(z.id) || []).length, open: d.terminals[0].active }; }, id);
  const s0 = await st();
  console.log('sample:', s0.gates, 'gates, its concourse lists', s0.stands, 'built stands');
  check('the sample keeps its 14 gates', s0.gates === 14 && s0.stands === 14 && s0.offered === 0);
  // draw a satellite concourse with the mouse: its stands come with it
  const d = await p.evaluate(() => { const g = window.__game; g.ctl.paused = true; g.ui.setTool('satellite'); g.ren.cam.x = 4100; g.ren.cam.y = 2700; g.ren.cam.zoom = 0.8;
    const [ax, ay] = g.ren.P(3900, 2620); const [bx, by] = g.ren.P(4300, 2680); return { ax, ay, bx, by }; });
  await p.waitForTimeout(200);
  await p.mouse.move(d.ax, d.ay); await p.mouse.down();
  for (let k = 1; k <= 8; k++) { await p.mouse.move(d.ax + (d.bx - d.ax) * k / 8, d.ay + (d.by - d.ay) * k / 8); await p.waitForTimeout(30); }
  await p.mouse.up(); await p.waitForTimeout(500);
  const s1 = await st();
  console.log('a satellite drawn:', s1.concs, 'concourses |', s1.mine, 'gates on it at once,', s1.usable, 'reach a runway,', s1.offered, 'places left unpaved,', s1.aprons, 'aprons');
  check('a new concourse has its stands, aprons and gates the moment it is drawn, with no taxiway drawn for it', s1.concs === s0.concs + 1 && s1.mine >= 4 && s1.usable === s1.mine && s1.offered === 0 && s1.aprons >= 1 && s1.gates === s0.gates + s1.mine);
  check('it is fitted out (holdrooms, shops)', s1.shops > 0);
  // a round hub standing by itself, then a taxiway drawn past it at a slant: nothing to line up
  const hub = await p.evaluate(() => { const g = window.__game, w = g.sim.world; const id = w.nextId++;
    w.zones.push({ id, type: 'concourse', level: 1, x: 4500, y: 2560, w: 150, h: 150, tier: 0, cls: 2, sides: 32, stands: [] }); g.ui.changed(); return id; });
  const h1 = await st(hub);
  await p.evaluate(() => { const g = window.__game, w = g.sim.world; w.ways.push({ id: w.nextId++, kind: 'taxi', a: { x: 4420, y: 2880 }, b: { x: 4900, y: 2760 }, cls: 2 }); g.ui.changed(); });
  const h2 = await st(hub);
  console.log('a round hub:', h1.mine, 'gates with nothing drawn,', h2.mine, 'after a taxiway is drawn past it at a slant |', h2.usable, 'reach a runway');
  check('a round hub has gates all round with no taxiway, and keeps them when one is drawn past at a slant', h1.mine >= 8 && h1.usable === h1.mine && h2.mine >= h1.mine - 1 && h2.usable === h2.mine);
  // take one stand up on purpose: it stays up through later edits; building it again brings it back
  const r = await p.evaluate(id => { const g = window.__game; const sl = g.sim.d.gateSlots.find(s => s.zone.id === id && s.on); const door = sl.door;
    g.ui.buildStands([sl], false); const a = g.sim.d.gates.filter(q => q.zone.id === id).length;
    g.sim.world.ways.push({ id: g.sim.world.nextId++, kind: 'walk', a: { x: 5200, y: 3400 }, b: { x: 5260, y: 3400 }, cls: 0 }); g.ui.changed();
    const b2 = g.sim.d.gates.filter(q => q.zone.id === id).length; const off = g.sim.d.gateSlots.find(s => s.zone.id === id && !s.on && Math.hypot(s.door.x - door.x, s.door.y - door.y) < 2);
    const ok = off ? g.ui.buildStands([off], true) : false; return { a, b2, ok, c: g.sim.d.gates.filter(q => q.zone.id === id).length }; }, hub);
  check('a stand taken up on purpose stays up through later edits, and can be built again', r.a === h2.mine - 1 && r.b2 === r.a && r.ok && r.c === h2.mine);
  // stretch the satellite by its end: the wall that grew is paved too
  const g2 = await p.evaluate(id => { const g = window.__game, w = g.sim.world; const z = w.zones.find(q => q.id === id); const n0 = g.sim.d.gates.filter(q => q.zone.id === id).length;
    z.w += 140; g.ui.changed(); return { n0, n1: g.sim.d.gates.filter(q => q.zone.id === id).length, off: g.sim.d.gateSlots.filter(s => s.zone.id === id && !s.on).length }; }, s1.id);
  console.log('the satellite 140 m longer:', g2.n0, '→', g2.n1, 'gates,', g2.off, 'places unpaved');
  check('a concourse made longer gets the stands of its new wall', g2.n1 > g2.n0 && g2.off === 0);
  // undo right back: the sample as it was
  for (let k = 0; k < 50; k++) { await p.keyboard.press('Control+z'); await p.waitForTimeout(50); }
  const u = await st();
  check('undoing everything leaves the sample with its 14 gates and Terminal 1 open', u.concs === s0.concs && u.gates === 14 && u.open);
  console.log(fails ? fails + ' CHECK(S) FAILED' : 'all checks passed');
  await b.close(); process.exit(fails ? 1 : 0);
})();
