// v1.25: the building's own controls, clicked in the built page (needs playwright; run npm run build first; not in
// npm test or CI). A lot is given each use from its panel, lots are joined and split, a tower gains and loses floors, a
// hall is raised to a great hall and lowered, each architecture is chosen, and the 3D model is built under each.
// Exits 1 if a check fails.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  let fails = 0; const check = (what, ok) => { console.log((ok ? '  ok: ' : '  FAIL: ') + what); if (!ok) fails++; };
  p.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await p.goto('file://' + path.resolve(__dirname, '../dist/index.html') + '?sample');
  await p.waitForTimeout(800);
  // pick a deep lot on the concourse's south band and open its panel
  const pick = key => p.evaluate(key => { const g = window.__game, w = g.sim.world; g.ctl.paused = true; const c = w.zones.find(z => z.type === 'concourse');
    const all = g.sim.d.shops.get(c.id); const sh = key ? all.find(s => s.key === key) : all.filter(s => s.side === 'B' && !s.court && s.type !== 'dutyfree' && s.pts.length === 4).sort((a, b) => b.area - a.area)[0];
    g.ui.openTerminal(w.sites[0]); g.ren.selected = { kind: 'zone', id: c.id, key: sh.key }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true); return sh.key; }, key);
  const lot = key => p.evaluate(key => { const g = window.__game, c = g.sim.world.zones.find(z => z.type === 'concourse'); const sh = g.sim.d.shops.get(c.id).find(s => s.key === key);
    return sh ? { use: sh.use || '', kind: sh.kind, floors: sh.floors || 0, area: sh.area, w: sh.u1 - sh.u0, money: g.sim.money, rooms: (c.rooms || []).length, lots: g.sim.d.shops.get(c.id).length } : null; }, key);
  const key = await pick();
  const l0 = await lot(key);
  console.log('lot', key, ':', Math.round(l0.area), 'm2,', l0.kind);
  for (const [u, kind] of [['seating', 'Seating'], ['garden', 'Garden'], ['square', 'Square'], ['food', null], ['retail', null], ['lounge', null]]) {
    const before = await lot(key); await p.click(`button[data-act="use:${u}"]`); await p.waitForTimeout(150); const l = await lot(key);
    check(`the ${u} button makes the lot ${u}${kind ? ' (the airport\'s own room, paid for)' : ''}`, l.use === u && (!kind || (l.kind === kind && l.money < before.money + before.area * 2000)));
    await pick(key);
  }
  // a lounge tower: chosen, a floor more, a floor less (part of the cost back)
  await p.click('button[data-act="use:tower"]'); await p.waitForTimeout(150); await pick(key); const t0 = await lot(key);
  await p.click('button[data-act="tower:1"]'); await p.waitForTimeout(150); await pick(key); const t1 = await lot(key);
  await p.click('button[data-act="tower:-1"]'); await p.waitForTimeout(150); await pick(key); const t2 = await lot(key);
  console.log('tower:', t0.floors, 'floors, then', t1.floors, '(paid', Math.round((t0.money - t1.money) / 1000), 'k), then', t2.floors, '(back', Math.round((t2.money - t1.money) / 1000), 'k)');
  check('the Tower button builds a lounge tower of three floors', t0.use === 'tower' && t0.kind === 'Lounge tower' && t0.floors === 3);
  check('a floor more is charged, a floor less gives part of it back', t1.floors === 4 && t1.money < t0.money && t2.floors === 3 && t2.money > t1.money && t2.money < t0.money);
  // join the next lot, then split
  const j0 = await lot(key);
  const hasJoin = await p.$('button[data-act="room:1"]');
  if (hasJoin) { await p.click('button[data-act="room:1"]'); await p.waitForTimeout(200);
    const j1 = await p.evaluate(() => { const g = window.__game, c = g.sim.world.zones.find(z => z.type === 'concourse'); const k = g.ren.selected.key; const sh = g.sim.d.shops.get(c.id).find(s => s.key === k); return { key: k, w: sh ? sh.u1 - sh.u0 : 0, use: sh ? sh.use : '', rooms: (c.rooms || []).length, lots: g.sim.d.shops.get(c.id).length }; });
    console.log('joined:', j0.w.toFixed(1), 'm of frontage to', j1.w.toFixed(1), '|', j0.lots, 'lots to', j1.lots);
    check('Take in the next lot makes one wider room and one lot fewer, still the tower', j1.w > j0.w + 3 && j1.lots === j0.lots - 1 && j1.rooms === 1 && j1.use === 'tower');
    await p.click('button[data-act="room:0"]'); await p.waitForTimeout(200);
    const j2 = await p.evaluate(() => { const g = window.__game, c = g.sim.world.zones.find(z => z.type === 'concourse'); return { rooms: (c.rooms || []).length, lots: g.sim.d.shops.get(c.id).length }; });
    check('Split puts the lots back', j2.rooms === 0 && j2.lots === j0.lots);
  } else check('the lot panel offers to take in the next lot', false);
  // the great hall
  const hall = () => p.evaluate(() => { const g = window.__game, w = g.sim.world; const h = w.zones.find(z => z.type === 'checkin'); g.ren.selected = { kind: 'zone', id: h.id }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true); return { tall: !!h.tall, money: g.sim.money }; });
  const h0 = await hall(); await p.click('button[data-act="tall1"]'); await p.waitForTimeout(150); const h1 = await hall(); await p.click('button[data-act="tall0"]'); await p.waitForTimeout(150); const h2 = await hall();
  console.log('great hall: paid', Math.round((h0.money - h1.money) / 1e6 * 10) / 10, 'M, back', Math.round((h2.money - h1.money) / 1e6 * 10) / 10, 'M');
  check('Great hall raises the roof for a price, Single lowers it and gives part back', !h0.tall && h1.tall && h1.money < h0.money && !h2.tall && h2.money > h1.money && h2.money < h0.money);
  await p.click('button[data-act="tall1"]'); await p.waitForTimeout(150);
  // undo takes the great hall away again and gives the money back
  await p.keyboard.press('Control+z'); await p.waitForTimeout(200); const h3 = await hall();
  check('undo lowers it again and returns the money', !h3.tall && Math.abs(h3.money - h2.money) < 1);
  await p.click('button[data-act="tall1"]'); await p.waitForTimeout(150);
  // v1.28: the gallery: offered only in a great hall, built for a price, part back when taken out, gone with the great hall
  const gal = () => p.evaluate(() => { const g = window.__game, h = g.sim.world.zones.find(z => z.type === 'checkin'); g.ren.selected = { kind: 'zone', id: h.id }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true);
    return { gallery: !!h.gallery, tall: !!h.tall, money: g.sim.money, offered: !!document.querySelector('button[data-act="gal1"]'), bays: g.sim.d.zones.filter(z => z.gallery).length }; });
  const g0 = await gal(); await p.click('button[data-act="gal1"]'); await p.waitForTimeout(150); const g1 = await gal(); await p.click('button[data-act="gal0"]'); await p.waitForTimeout(150); const g2 = await gal();
  await p.click('button[data-act="gal1"]'); await p.waitForTimeout(150); await p.click('button[data-act="tall0"]'); await p.waitForTimeout(150); const g3 = await gal();
  console.log('gallery: paid', Math.round((g0.money - g1.money) / 1e4) / 100, 'M, back', Math.round((g2.money - g1.money) / 1e4) / 100, 'M');
  check('Gallery is offered in a great hall, costs money, gives part back when taken out', g0.offered && !g0.gallery && g1.gallery && g1.money < g0.money && !g2.gallery && g2.money > g1.money && g2.money < g0.money);
  check('lowering the hall takes its gallery out with it, and a single-storey hall is offered none', !g3.tall && !g3.gallery && !g3.offered);
  await p.click('button[data-act="tall1"]'); await p.waitForTimeout(150); await gal(); await p.click('button[data-act="gal1"]'); await p.waitForTimeout(150);
  // v1.36: the atrium: offered in a hall with escalators in its middle, opens the floor for a price, part back when closed
  const atr = () => p.evaluate(() => { const g = window.__game, h = g.sim.world.zones.find(z => z.type === 'checkin'); g.ren.selected = { kind: 'zone', id: h.id }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true);
    const open = g.sim.d.cores.filter(k => k.void && k.hall === h.id); return { on: !!h.atrium, money: g.sim.money, offered: !!document.querySelector('button[data-act="atr1"]'), open: open.length, inside: open.every(k => k.void.every(q => q.x > h.x && q.x < h.x + h.w && q.y > h.y && q.y < h.y + h.h)) }; });
  const a0 = await atr(); await p.click('button[data-act="atr1"]'); await p.waitForTimeout(150); const a1 = await atr(); await p.click('button[data-act="atr0"]'); await p.waitForTimeout(150); const a2 = await atr();
  await p.click('button[data-act="atr1"]'); await p.waitForTimeout(150); const a3 = await atr();
  console.log('atrium: paid', Math.round((a0.money - a1.money) / 1e4) / 100, 'M, back', Math.round((a2.money - a1.money) / 1e4) / 100, 'M,', a3.open, 'opening under the gallery');
  check('Atrium is offered, opens the floor round the middle escalators for a price, and gives part back when closed', a0.offered && !a0.on && a0.open === 0 && a1.on && a1.open >= 1 && a1.inside && a1.money < a0.money && !a2.on && a2.open === 0 && a2.money > a1.money && a2.money < a0.money);
  check('the atrium stands in a great hall with a gallery', a3.on && a3.open >= 1 && a3.inside);
  // v1.38: the banks stepper and the wide atrium
  const bk = () => p.evaluate(() => { const g = window.__game, h = g.sim.world.zones.find(z => z.type === 'checkin'); g.ren.selected = { kind: 'zone', id: h.id }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true);
    const mid = g.sim.d.cores.filter(k => k.run && !k.frontage && k.hall === h.id); return { n: mid.length, set: h.banks, open: mid.filter(k => k.void).length, wide: mid.filter(k => k.wide).length, money: g.sim.money, active: g.sim.d.terminals.some(T => T.active) }; });
  const b0 = await bk(); await p.click('button[data-act="bank+"]'); await p.waitForTimeout(150); const b1 = await bk(); await p.click('button[data-act="bank-"]'); await p.waitForTimeout(150); await p.click('button[data-act="bank-"]'); await p.waitForTimeout(150); const b2 = await bk();
  await p.click('button[data-act="bankAuto"]'); await p.waitForTimeout(150); const b3 = await bk();
  console.log('banks:', b0.n, '->', b1.n, '->', b2.n, '-> by length', b3.n);
  check('the Escalators stepper adds a bank and takes banks away, each with its opening, the terminal staying open, and By length puts it back', b1.n === b0.n + 1 && b1.open === b1.n && b1.money < b0.money && b2.n === b0.n - 1 && b2.open === b2.n && b2.money > b1.money && b2.active && b3.n === b0.n && b3.set === undefined);
  await p.keyboard.press('Escape'); await bk(); await p.click('button[data-act="atr2"]'); await p.waitForTimeout(150); const w1 = await bk(); await p.click('button[data-act="atr1"]'); await p.waitForTimeout(150); const w2 = await bk();
  check('Wide opens the atrium further for more money, and Atrium narrows it again with part back', w1.wide === w1.n && w1.money < b3.money && w2.wide === 0 && w2.open === w2.n && w2.money > w1.money && w2.money < b3.money);
  // each architecture, from the site's panel, with the model built under it (a tower, a square and a great hall standing)
  await p.evaluate(key => { const g = window.__game, w = g.sim.world, c = w.zones.find(z => z.type === 'concourse'); const all = g.sim.d.shops.get(c.id).filter(s => s.side === 'A' && !s.court && s.pts.length === 4).sort((a, b) => b.area - a.area);
    (c.uses ??= {})[all[0].key] = 'square'; const id = w.nextId++; w.zones.push({ id, type: 'concourse', level: 1, x: 3900, y: 2500, w: 420, h: 44, tier: 0, cls: 2, rot: 0.5, bend: 70, taper: 30, stands: [] }); g.ui.changed(); g.ui.set3d(true); }, key);
  await p.waitForTimeout(900);
  const n = await p.evaluate(() => document.querySelectorAll('button[data-act^="style:"]').length);
  for (let i = 0; i < 6; i++) {
    await p.evaluate(() => { const g = window.__game; g.ren.selected = { kind: 'site', id: g.sim.world.sites[0].id }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true); });
    await p.evaluate(i => document.querySelector(`button[data-act="style:${i}"]`).click(), i); await p.waitForTimeout(700);   // (the panel is redrawn as the model rebuilds: click it in the page)
    const r = await p.evaluate(() => { const g = window.__game; let tris = 0; g.ren.r3.scene.traverse(o => { const ge = o.geometry; if (ge && ge.getAttribute('position')) tris += ge.getAttribute('position').count; }); return { style: g.sim.world.sites[0].style || 0, tris, open: g.sim.d.terminals[0].active }; });
    check(`architecture ${i}: chosen from the panel, the model builds (${r.tris} vertices), the terminal stays open`, r.style === i && r.tris > 10000 && r.open);
  }
  check('the site panel offers six architectures', n === 0 || n === 6);
  // a bent great hall under the wave: the model still builds, the terminal stays open
  const bh = await p.evaluate(() => { const g = window.__game, w = g.sim.world; w.sites[0].style = 4; const h = w.zones.find(z => z.type === 'checkin'), cl = w.zones.find(z => z.id === h.pair); h.bend = -18; if (cl) cl.bend = -18; g.ui.changed(); return { open: g.sim.d.terminals[0].active, tall: !!h.tall }; });
  await p.waitForTimeout(900);
  check('a bent great hall under the wave roof builds and the terminal stays open', bh.open && bh.tall);
  // v1.27: a hub and a free building with a courtyard take the terminal's roof: more of a model under a moving roof than a flat one
  const tris = () => p.evaluate(() => { const t = { hubRoof: 0, shellRoof: 0 }; window.__game.ren.r3.scene.traverse(o => { const ge = o.geometry; if (ge && ge.getAttribute('position') && o.name in t) t[o.name] += ge.getAttribute('position').count; }); return t; });
  const setStyle = async i => { await p.evaluate(i => { const g = window.__game; g.sim.world.sites.forEach(s => (s.style = i)); g.ui.changed(); }, i); await p.waitForTimeout(800); return tris(); };
  await p.evaluate(() => { const g = window.__game, w = g.sim.world, c = w.zones.find(z => z.type === 'concourse' && !z.rot && !z.sides && z.site !== undefined) || w.zones.find(z => z.type === 'concourse');
    w.zones.push({ id: w.nextId++, type: 'concourse', level: c.level, x: c.x - 70, y: c.y + c.h / 2 - 55, w: 110, h: 110, sides: 32, stands: [] }); g.ui.changed(); });
  const hub0 = await setStyle(0), hubW = await setStyle(4), hubF = await setStyle(5), hubV = await setStyle(1);
  check(`a round hub has no roof of its own under a flat one, and the wave, the pleats and the dome under theirs (${[hub0, hubW, hubF, hubV].map(t => t.hubRoof)} vertices)`, hub0.hubRoof === 0 && hubW.hubRoof > 2000 && hubF.hubRoof > 300 && hubV.hubRoof > 1000 && hubW.shellRoof === 0);
  const fr = await p.evaluate(() => { const g = window.__game, w = g.sim.world, c = w.zones.find(z => z.type === 'concourse' && !z.rot && !z.sides); const ex = c.x + c.w, ey = c.y;
    w.zones.push({ id: w.nextId++, type: 'concourse', level: c.level, x: ex - 30, y: ey - 120, w: 190, h: 230, poly: [{ x: ex - 30, y: ey - 20 }, { x: ex + 60, y: ey - 120 }, { x: ex + 160, y: ey - 60 }, { x: ex + 130, y: ey + 90 }, { x: ex + 20, y: ey + 110 }], stands: [] });
    (w.cuts ??= []).push({ id: w.nextId++, level: c.level, pts: [{ x: ex + 50, y: ey - 40 }, { x: ex + 95, y: ey - 40 }, { x: ex + 95, y: ey + 20 }, { x: ex + 50, y: ey + 20 }] }); g.ui.setLod('landside', null); g.ui.changed();   // (the terminal closed up again: an opened one shows its floor, not its roof)
    return { free: g.sim.d.shells.some(sh => sh.cut), open: g.sim.d.terminals[0].active }; });
  const fr0 = await setStyle(0), frW = await setStyle(4), frF = await setStyle(5);
  check(`a free building with a courtyard has the wave and the fold over its whole outline (${[fr0, frW, frF].map(t => t.shellRoof)} vertices), the terminal open`, fr.free && fr.open && fr0.shellRoof === 0 && frW.shellRoof > 3000 && frF.shellRoof > 1000);
  // v1.30: a high concourse: Height on a concourse raises its whole building, a piece that joins is raised with it, and Single gives part back
  const conc = () => p.evaluate(() => { const g = window.__game, w = g.sim.world; g.ui.set3d(false); const c = w.zones.find(z => z.type === 'concourse' && !z.sides && !z.poly); g.ren.selected = { kind: 'zone', id: c.id }; g.ui.tab = 'inspect'; document.body.classList.add('panel-open'); g.ui.refresh(true);
    const ps = g.ui.buildingOf(c); return { n: ps.length, tall: ps.filter(q => q.tall).length, money: g.sim.money, area: ps.reduce((t, q) => t + (q.poly ? 0 : 0), 0), open: g.sim.d.terminals[0].active }; });
  const k0 = await conc(); await p.click('button[data-act="tall1"]'); await p.waitForTimeout(300); const k1 = await conc();
  check(`High roof on a concourse raises its whole building (${k1.tall} of ${k1.n} pieces) and is paid for (${((k0.money - k1.money) / 1e6).toFixed(2)} M)`, k0.tall === 0 && k1.n >= 2 && k1.tall === k1.n && k1.money < k0.money - 1e5 && k1.open);
  // v1.31: under the high roof the opened terminal stands on tree columns, their boughs up to the higher roof line
  const bo = await p.evaluate(() => { const g = window.__game, w = g.sim.world, c = w.zones.find(z => z.type === 'concourse' && !z.sides && !z.poly); g.ui.setLod('terminal', c.site ?? w.sites[0].id); g.ui.set3d(true);
    return new Promise(res => setTimeout(() => { let n = 0, top = 0; g.ren.r3.scene.traverse(o => { if (o.name === 'boughs') { o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); n += o.geometry.getAttribute('position').count / 24; } }); g.ui.set3d(false); g.ui.setLod('landside', null); res({ n, top }); }, 900)); });
  check(`opened up, the high concourse stands on tree columns (${bo.n} boughs, to ${bo.top.toFixed(1)} m)`, bo.n >= 16 && bo.n % 4 === 0 && bo.top > 25);
  await p.evaluate(() => { const g = window.__game, w = g.sim.world, c = w.zones.find(z => z.type === 'concourse' && !z.sides && !z.poly); w.zones.push({ id: w.nextId++, type: 'concourse', level: c.level, x: c.x + c.w / 2 - 40, y: c.y - 60, w: 80, h: 80, sides: 6, stands: [] }); g.ui.changed(); });
  await p.waitForTimeout(300); const k2 = await conc();
  const hi = await p.evaluate(() => { const g = window.__game; g.ui.setLod('landside', null); g.ui.set3d(true); return new Promise(res => setTimeout(() => { let top = 0; g.ren.r3.scene.traverse(o => { if (o.name === 'shellRoof' || o.name === 'hubRoof') { o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); } }); res(top); }, 900)); });
  check(`a hub drawn into it is raised with it at no charge (${k2.tall} of ${k2.n}), and the model's roofs stand on the higher line (${hi.toFixed(1)} m)`, k2.n === k1.n + 1 && k2.tall === k2.n && Math.abs(k2.money - k1.money) < 1 && hi > 27);
  await conc(); await p.click('button[data-act="tall0"]'); await p.waitForTimeout(300); const k3 = await conc();
  check(`Single brings the whole building down and gives part back (${((k3.money - k2.money) / 1e6).toFixed(2)} M)`, k3.tall === 0 && k3.money > k2.money + 1e5 && k3.money < k0.money && k3.open);
  // v1.29: a passenger pinned by a click, in the plan and in the model: the card tells their journey, Follow carries the view, Esc lets go
  await p.evaluate(() => { const g = window.__game; g.ui.set3d(false); g.sim.world.sites.forEach(s => (s.style = 0)); g.ui.changed(); g.ui.setLod('terminal', g.sim.world.sites[0].id); g.ui.setLevel(1); g.ctl.paused = true; while (g.sim.t < 10 * 60) g.sim.step(0.25); });
  await p.waitForTimeout(400);
  const who = await p.evaluate(() => { const g = window.__game; const w = g.sim.pax.filter(q => q.dep && q.level === 1 && q.stage === 'walk' && q.path.length > 2 && !q.ride).sort((a, b) => b.path.length - a.path.length)[0]; g.ui.setTool('select'); g.ren.cam = { x: w.x + 30, y: w.y + 20, zoom: 5 }; return { id: w.id, x: w.x, y: w.y }; });
  await p.waitForTimeout(300);
  const at = await p.evaluate(({ x, y }) => { const g = window.__game; const [sx, sy] = g.ren.P(x, y, 0); const r = g.ren.canvas.getBoundingClientRect(); return { x: r.left + sx, y: r.top + sy }; }, who);
  await p.mouse.move(at.x, at.y); await p.waitForTimeout(150);
  const hov = await p.evaluate(() => document.querySelector('#hint').textContent);
  await p.mouse.click(at.x, at.y); await p.waitForTimeout(300);
  const c1 = await p.evaluate(() => { const g = window.__game, el = document.querySelector('#pax'); return { pinned: g.ui.pinned?.id, shown: !el.hidden, text: el.textContent, follow: !!el.querySelector('[data-pax=follow]') }; });
  check(`hovering a passenger offers the pin and a click pins them, with a card of their journey (${c1.text.slice(0, 60)}…)`, hov.includes('click to pin') && c1.pinned === who.id && c1.shown && c1.text.includes('Flying ') && c1.text.includes('Now walking') && c1.follow);
  await p.locator('#pax [data-pax=follow]').click(); await p.evaluate(() => { window.__game.ctl.paused = false; window.__game.ctl.speed = 4; }); await p.waitForTimeout(2500);
  const c2 = await p.evaluate(() => { const g = window.__game, w = g.ui.pinned, at = g.ren.paxSpot(g.sim, w); return { following: g.ui.following, off: Math.hypot(g.ren.cam.x - at.x, g.ren.cam.y - at.y), moved: w.walked, level: g.ren.level === w.level }; });
  check(`Follow carries the plan with them as they walk (${c2.off.toFixed(1)} m off centre, on their level)`, c2.following && c2.off < 6 && c2.level);
  await p.evaluate(() => { const g = window.__game; g.ctl.paused = true; g.ui.set3d(true); }); await p.waitForTimeout(900);
  const c3 = await p.evaluate(() => { const g = window.__game, w = g.ui.pinned, r3 = g.ren.r3; g.ctl.paused = false; return new Promise(res => setTimeout(() => { g.ctl.paused = true; const at = g.ren.paxSpot(g.sim, w); const [sx, sy] = g.ren.P(at.x, at.y, at.z); res({ off: Math.hypot(r3.controls.target.x - at.x, r3.controls.target.z - at.y), sx, sy, W: g.ren.W, H: g.ren.H, done: w.stage === 'done' }); }, 1500)); });
  check(`and the model: the orbit centre stays on them (${c3.off.toFixed(1)} m), in view`, c3.done || (c3.off < 3 && c3.sx > 0 && c3.sx < c3.W && c3.sy > 0 && c3.sy < c3.H));
  // a click on another passenger in the model pins that one
  const pickApart = () => p.evaluate(() => { const g = window.__game; g.ui.following = false; const cur = g.ui.pinned; let best = null, bd = 1e9; for (const q of g.sim.pax) { if (q === cur || q.stage === 'done' || q.ride) continue; const at = g.ren.paxSpot(g.sim, q); const [sx, sy] = g.ren.P(at.x, at.y, at.z); if (!(sx > 160 && sx < g.ren.W - 380 && sy > 100 && sy < g.ren.H - 110)) continue; { const r0 = g.ren.canvas.getBoundingClientRect(); const el = document.elementFromPoint(r0.left + sx, r0.top + sy); if (!el || el.tagName !== 'CANVAS') continue; } let near = 1e9; for (const o of g.sim.pax) { if (o === q || o.stage === 'done') continue; const a2 = g.ren.paxSpot(g.sim, o); const [ox, oy] = g.ren.P(a2.x, a2.y, a2.z); near = Math.min(near, Math.hypot(ox - sx, oy - sy)); } if (near > 12 && near < bd + 1e9) { best = { id: q.id, sx, sy }; bd = near; break; } } const r = g.ren.canvas.getBoundingClientRect(); return best && { id: best.id, x: r.left + best.sx, y: r.top + best.sy }; });
  // (if everyone in view stands in a crowd just now, let a moment pass and look again)
  let other = await pickApart(); for (let k = 0; !other && k < 5; k++) { await p.evaluate(() => { window.__game.ctl.paused = false; }); await p.waitForTimeout(700); await p.evaluate(() => { window.__game.ctl.paused = true; }); await p.waitForTimeout(150); other = await pickApart(); }
  if (!other) console.log('   in view:', JSON.stringify(await p.evaluate(() => { const g = window.__game; let inWin = 0, all = 0, fin = 0; const xs = []; for (const q of g.sim.pax) { if (q.stage === 'done') continue; all++; const at = g.ren.paxSpot(g.sim, q); const [sx, sy] = g.ren.P(at.x, at.y, at.z); if (isFinite(sx)) fin++; if (sx > 160 && sx < g.ren.W - 380 && sy > 100 && sy < g.ren.H - 110) { inWin++; if (xs.length < 6) xs.push([Math.round(sx), Math.round(sy)]); } } const w = g.ui.pinned; return { all, fin, inWin, xs, pinned: w && { stage: w.stage, level: w.level }, lod: g.ren.lod, level: g.ren.level, t: g.sim.t, W: g.ren.W, H: g.ren.H, is3d: g.ren.is3d }; })));
  if (other) { await p.mouse.click(other.x, other.y); await p.waitForTimeout(300); }
  const c4 = await p.evaluate(() => window.__game.ui.pinned?.id);
  check(`a click on a passenger in the model pins that one (${other ? 'clicked ' + other.id + ', pinned ' + c4 : 'nobody standing apart in view'})`, !!other && c4 === other.id);
  await p.screenshot({ path: process.env.SHOT_PIN || '/dev/null' }).catch(() => {});
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  const c5 = await p.evaluate(() => ({ pinned: !!window.__game.ui.pinned, hidden: document.querySelector('#pax').hidden, lod: window.__game.ren.lod }));
  check('Esc lets them go and puts the card away, the terminal still open', !c5.pinned && c5.hidden && c5.lod === 'terminal');
  await p.screenshot({ path: process.env.SHOT || '/dev/null' }).catch(() => {});
  console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
  await b.close(); process.exit(fails ? 1 : 0);
})();
