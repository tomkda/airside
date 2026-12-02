// v0.97: a player who does what the advisor says. A first airport (a runway, its taxiway, a starter terminal, one road)
// is flown for sixteen days; after each day every card with a button it can afford is clicked. The airport must stay
// open, grow, and never be harmed by its own advice. Drives the built page (needs playwright; run npm run build first).
// Exits 1 if a check fails.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let fails = 0; const check = (what, ok) => { console.log((ok ? '  ok: ' : '  FAIL: ') + what); if (!ok) fails++; };
  await p.goto('file://' + path.resolve(__dirname, '../dist/index.html')); await p.waitForTimeout(700);
  await p.evaluate(() => { const g = window.__game; g.ctl.clearSite(); g.ctl.paused = true; const ui = g.ui, w = ui.world; const id = () => w.nextId++;
    w.runways.push({ id: id(), a: { x: 2600, y: 1400 }, b: { x: 4700, y: 1400 } });
    for (const [a, b2] of [[[2600, 1600], [4700, 1600]], [[2600, 1400], [2600, 1600]], [[4700, 1400], [4700, 1600]], [[3300, 1400], [3300, 1600]], [[4000, 1400], [4000, 1600]]]) w.ways.push({ id: id(), kind: 'taxi', a: { x: a[0], y: a[1] }, b: { x: b2[0], y: b2[1] }, cls: 2, lanes: 0 });
    // (what the runway and taxiway cost when drawn by hand: scripts/firstairport.cjs draws them with the mouse)
    g.sim.money = 420e6 - 87.9e6 - 27.9e6; ui.changed(); ui.opt.layout = true; ui.buildSite({ x: 3400, y: 1760, w: 460, h: 300 });
    /* (v1.15: the terminal brings its access road) */ if (!w.ways.some(q => q.kind === 'road')) { w.ways.push({ id: id(), kind: 'road', a: { x: 3640, y: 5700 }, b: { x: 3640, y: 2250 }, cls: 0, lanes: 2 }); g.sim.money -= 11.5e6; ui.changed(); } ui.tab = 'ops'; document.body.classList.add('panel-open'); });
  const days = []; const did = [];
  for (let day = 1; day <= 16; day++) {
    const r = await p.evaluate(() => { const g = window.__game, sim = g.sim; let rep = null; const old = sim.onDayEnd; sim.onDayEnd = q => { rep = q; old && old(q); }; let n = 0; while (!rep && n++ < 20000) sim.step(0.25); sim.onDayEnd = old;
      g.ui.advDone.clear(); g.ui.advCache.clear(); g.ui.tab = 'ops'; g.ui.refresh(true);
      const done = []; let guard = 0;
      // every card's first button, while it costs no more than six tenths of the money in hand
      while (guard++ < 5) { const bs = [...document.querySelectorAll('[data-advrun]')].filter(e => Number(e.dataset.advrun.split('|')[2]) <= sim.money * 0.6); if (!bs.length) break; const e = bs[0]; done.push(e.dataset.advrun.split('|')[0] + ' (' + e.textContent.trim() + ')'); e.click(); g.ui.refresh(true); }
      const d = sim.d; return { pax: rep.stats.paxDep, missed: rep.stats.missed, stranded: rep.stats.stranded, cxl: rep.stats.cancelled, money: Math.round(sim.money / 1e5) / 10, done, gates: d.gates.filter(q => d.gateUsable(q, q.cls)).length, open: d.terminals.length === 1 && d.terminals[0].active,
        bad: d.issues.filter(i => i.level === 'error').map(i => i.text.slice(0, 90)), types: [...new Set(sim.world.zones.map(z => z.type))] }; });
    days.push(r); for (const x of r.done) did.push(x.split(' ')[0]);
    console.log('day ' + day + ': departing ' + r.pax + ', missed ' + r.missed + ', cancelled ' + r.cxl + ' | $' + r.money + 'M | ' + r.gates + ' gates, ' + (r.open ? 'open' : 'CLOSED') + (r.done.length ? ' | did: ' + r.done.join('; ') : '') + (r.bad.length ? ' | ' + r.bad.join(' | ') : ''));
  }
  const last = days[days.length - 1];
  check('the terminal is open after every day and no design error ever stands', days.every(q => q.open && !q.bad.length));
  check('every gate it began with still reaches the runway', days.every(q => q.gates >= days[0].gates));
  check('nobody is ever stranded', days.every(q => q.stranded === 0));
  check('the advisor built the car park, a bus station, a rideshare lot and a rental centre', ['parking', 'bus', 'rideshare', 'rental'].every(t => last.types.includes(t)));
  check('a parallel taxiway is laid once for a taxiway, never twice', did.filter(k => /^par\d/.test(k)).every((k, i, a) => a.indexOf(k) === i));
  check('the airport grows: over 4,000 departing on day 16, a third more than on day 4', last.pax > 4000 && last.pax > days[3].pax * 1.33);
  check('it never runs out of money', days.every(q => q.money > 0));
  check('no page error', errs.length === 0); if (errs.length) console.log('  ' + errs.slice(0, 3).join(' | '));
  console.log(fails ? fails + ' CHECK(S) FAILED' : 'all checks passed');
  await b.close(); process.exit(fails ? 1 : 0);
})();
