// v0.92: a first airport, drawn on an empty site with the mouse as a new player would: a runway, a parallel taxiway, a
// starter terminal and one road. Every sim script starts from the sample; this one starts from nothing. Drives the built
// page (needs playwright; run npm run build first). Exits 1 if a check fails.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0; const check = (what, ok) => { console.log((ok ? '  ok: ' : '  FAIL: ') + what); if (!ok) fails++; };
  // each case: the runway, the taxiway as the hand draws it, the terminal site, and the road up from the highway
  const cases = [
    { name: 'a runway east to west', rw: [[2600, 1400], [4700, 1400]], tw: [[2600, 1600], [4700, 1600]], site: [[3400, 1760], [3860, 2060]], road: [[3640, 5700], [3640, 2250]] },
    { name: 'a runway 15 degrees off, its taxiway drawn 4 degrees out of parallel', rw: [[2600, 1900], [4600, 1200]], tw: [[2652, 2093], [4690, 1690]], site: [[3500, 2050], [3960, 2350]], road: [[3740, 5700], [3740, 2560]] },
  ];
  for (const c of cases) {
    const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + path.resolve(__dirname, '../dist/index.html')); await p.waitForTimeout(700);
    const view = () => p.evaluate(() => { const g = window.__game; g.ren.cam.x = 3900; g.ren.cam.y = 3400; g.ren.cam.zoom = 0.13; });
    await p.evaluate(() => { const g = window.__game; g.ctl.clearSite(); g.ctl.paused = true; });
    const S = (x, y) => p.evaluate(([x, y]) => window.__game.ren.P(x, y), [x, y]);
    const tool = async t => { await p.evaluate(t => window.__game.ui.setTool(t), t); await p.waitForTimeout(600); await view(); await p.waitForTimeout(150); };
    const hint = () => p.evaluate(() => document.querySelector('#hint').textContent);
    const drag = async ([a, b2], mid) => { const [ax, ay] = await S(...a), [bx, by] = await S(...b2); await p.mouse.move(ax, ay); await p.mouse.down(); await p.mouse.move(bx, by, { steps: 10 }); await p.waitForTimeout(150); const h = mid ? await mid() : null; await p.mouse.up(); await p.waitForTimeout(200); return h; };
    console.log(c.name + ':');
    if (c === cases[0]) {   // a 3 km runway is affordable, but leaves too little for the rest: the hint says so before it is built
      await tool('runway'); const [ax, ay] = await S(2300, 1400), [bx, by] = await S(5300, 1400); await p.mouse.move(ax, ay); await p.mouse.down(); await p.mouse.move(bx, by, { steps: 10 }); await p.waitForTimeout(150);
      const h = await hint(); await p.keyboard.press('Escape'); await p.mouse.up(); await p.waitForTimeout(150);
      console.log('  a 3,000 m runway:', h.slice(0, 220)); check('the runway tool says a 3 km runway leaves too little for a terminal', /too little/.test(h));
      check('nothing was built by the cancelled drag', await p.evaluate(() => window.__game.sim.world.runways.length === 0)); }
    await tool('runway'); const hr = await drag(c.rw, hint); console.log('  runway:', hr.slice(0, 200));
    check('the runway takes an A320 and leaves enough for the rest', /A320/.test(hr) && !/too little/.test(hr));
    await tool('taxi'); await drag(c.tw);
    const tw = await p.evaluate(() => { const w = window.__game.sim.world, r = w.runways[0]; const t = w.ways[0]; const rd = [r.b.x - r.a.x, r.b.y - r.a.y], td = [t.b.x - t.a.x, t.b.y - t.a.y];
      return { n: w.ways.length, cos: Math.abs(rd[0] * td[0] + rd[1] * td[1]) / (Math.hypot(...rd) * Math.hypot(...td)), len: Math.hypot(...rd) }; });
    console.log('  taxiway: parallel to within', (Math.acos(Math.min(1, tw.cos)) * 180 / Math.PI).toFixed(2), 'degrees,', tw.n - 1, 'links, runway', tw.len.toFixed(1), 'm');
    check('the taxiway is parallel to the runway and links itself to it three times or more', tw.cos > 0.9999 && tw.n >= 4);
    await p.evaluate(() => { window.__game.ui.opt.layout = true; }); await tool('site'); const hs = await drag(c.site, hint); console.log('  terminal:', hs.slice(0, 160));
    await tool('road'); await drag(c.road);
    const open = await p.evaluate(() => { const g = window.__game, d = g.sim.d; return { T: d.terminals.map(t => t.name + (t.active ? ' open, ' : ' closed, ') + t.gates + ' gates').join('; '), ok: d.terminals.length === 1 && d.terminals[0].active, gates: d.terminals[0]?.gates ?? 0, issues: d.issues.filter(i => i.level !== 'info').map(i => i.text), money: g.sim.money }; });
    console.log('  ' + open.T + ' · $' + (open.money / 1e6).toFixed(1) + 'M left' + (open.issues.length ? ' · ' + open.issues.join(' | ') : ''));
    check('four drags open Terminal 1 with eight gates or more and money left', open.ok && open.gates >= 8 && open.money > 0);
    check('the design check has no warning (the runway counts as long enough for an A320)', open.issues.length === 0);
    const days = await p.evaluate(() => { const sim = window.__game.sim; const out = []; const old = sim.onDayEnd; sim.onDayEnd = r => { out.push({ pax: r.stats.paxDep, missed: r.stats.missed, stranded: r.stats.stranded }); old && old(r); };
      let n = 0; while (out.length < 3 && n++ < 40000) sim.step(0.25); sim.onDayEnd = old; return out; });
    console.log('  three days: departing', days.map(q => q.pax).join(', '), '| missed', days.map(q => q.missed).join(', '), '| stranded', days.map(q => q.stranded).join(', '));
    check('it flies from its second day, with over a thousand departing and nobody stranded', days[1].pax > 1000 && days[2].pax > 1000 && days.every(q => q.stranded === 0));
    check('no page error', errs.length === 0); if (errs.length) console.log('  ' + errs.slice(0, 3).join(' | '));
    await p.close();
  }
  console.log(fails ? fails + ' CHECK(S) FAILED' : 'all checks passed');
  await b.close(); process.exit(fails ? 1 : 0);
})();
