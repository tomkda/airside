// v0.59: the advisor. It reads the day (the schedule's turned-away flights, the airfield's holds, each module's level
// of service) and says what is holding the airport back, worst first, each with the one upgrade that would lift it.
// Pure: it reads the sim and decides nothing about cost or room; ui.ts works those out and lays the upgrade.
import { WANT , ESC } from './config';
import { ROUTES, TUNE, ZONES, LOS, BANK, BAGS, CLASSES, WEATHER, PARK, SITE, GROWTH, UNLOCKS } from './config';
import { runwayExits, rapidExit, exitFactor, secondRunway } from './airfield';
import type { Sim } from './sim';
import type { Zone } from './world';
import { Pt } from './geom';
import { losDay } from './los';
import { heart } from './shapes';
import { wayMid } from './ways';

export type AdviceKind = 'stands' | 'extend' | 'parallel' | 'staff' | 'desks' | 'grow' | 'exit' | 'runway2' | 'park' | 'access' | 'info';
export interface Advice {
  /** stable while the cause stands, so a button finds it again */
  key: string; kind: AdviceKind; title: string; why: string;
  /** what it bears on, and where to look */
  zone?: number; way?: number; runway?: number; at?: Pt;
  /** v0.97: the landside facility an `access` card would build */
  what?: 'bus' | 'rideshare' | 'rental' | 'hotel';
  /** stands to build, staff to hire (0: only its dial is raised), desks to fit; `need` the desks the module should have staffed */
  n?: number; need?: number; pool?: 'agents' | 'screeners' | 'officers' | 'handlers';
  weight: number;
}
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const straight = (z: Zone) => !z.poly && !z.sides && !z.bend && !z.taper && !z.twist;

export function advise(sim: Sim): Advice[] {
  const out: Advice[] = []; const d = sim.d, p = sim.plan;
  const open = new Set(d.terminals.filter(T => T.active).flatMap(T => T.zones.map(z => z.id)));
  // ---- v0.93: the car park. None at all, or one that turned parties away: `n` is the stalls a lot should have
  { const st = sim.stats.paxDep >= 400 ? sim.stats : sim.history[sim.history.length - 1]?.stats;
    const hall = d.terminals.filter(T => T.active).flatMap(T => T.zones).find(z => z.type === 'checkin');
    if (st && st.paxDep >= 400 && hall) { const lots = d.zones.filter(z => z.type === 'parking'); const parties = st.paxDep / PARK.party;
      const want = Math.round(Math.min(PARK.max, Math.max(PARK.min, PARK.share * parties)) / 10) * 10;
      if (!lots.length) out.push({ key: 'park', kind: 'park', zone: hall.id, n: want, at: heart(hall), weight: 45, title: 'No car park',
        why: `${st.paxDep.toLocaleString()} passengers left from here and every one was driven to the kerb, as every arriving one is driven away from it. About a third of parties leave a car if there is a stall, and pay for it. A surface lot of about ${want} stalls beside the forecourt lays its own drive and its own sidewalk to the hall, and cars meeting a flight wait in it instead of setting out from the highway when called.` });
      // (v0.94: not from yesterday's count once stalls have been added since)
      else if (st.lotFull >= PARK.full && sim.lotCapacity() <= (st.lotCap ?? Infinity)) { const big = [...lots].sort((p2, q) => q.w * q.h * (q.floors ?? 1) - p2.w * p2.h * (p2.floors ?? 1))[0];
        const more = Math.round(Math.min(PARK.max, Math.max(PARK.min, st.lotFull * 1.5)) / 10) * 10;
        out.push({ key: 'parkfull', kind: 'park', zone: big.id, n: more, at: heart(big), weight: 35 + Math.min(40, st.lotFull / 5), title: 'Car park full',
          why: `${plural(st.lotFull, 'party', 'parties')} found no stall among ${sim.lotCapacity().toLocaleString()} and were driven to the kerb instead: fees lost, and more cars at the kerb. A deck on the largest lot, or a second lot of about ${more} stalls, takes them.` }); } } }
  // ---- v0.97: room to grow. Nothing was turned away, so the airport serves all the demand it draws: what would draw
  // more is access. Each landside facility that is unlocked and not yet built, cheapest first, two at most
  { const st = sim.stats.paxDep >= 400 ? sim.stats : sim.history[sim.history.length - 1]?.stats;
    const hall = d.terminals.filter(T => T.active).flatMap(T => T.zones).find(z => z.type === 'checkin');
    if (st && st.paxDep >= 400 && hall && !p.rejectedGates && !p.rejectedRunway) { const B = GROWTH.boost; const pc = (x: number) => Math.round(x * 100);
      const says = {
        bus: `City buses would bring about ${pc(B.bus)}% more passengers, and carry about ${pc(GROWTH.busShare)}% of them to the door with no car at the kerb.`,
        rideshare: `App-hailed cars would collect about ${pc(GROWTH.rideShare)}% of arriving parties from a lot of their own, off the arrivals kerb, paying $${GROWTH.rideFee} a pick-up, and about ${pc(B.rideshare)}% more passengers would come.`,
        rental: `About ${pc(GROWTH.rentalShare)}% of arriving parties would rent a car, each paying a $${GROWTH.rentalFee} concession, and about ${pc(B.rental)}% more passengers would come.`,
        hotel: `One departing passenger in ${Math.round(1 / GROWTH.hotelGuests)} would take a room, $${GROWTH.hotelTake} a night to the airport, and about ${pc(B.hotel)}% more passengers would come.`,
      } as const;
      let k = 0;
      for (const t of ['bus', 'rideshare', 'rental', 'hotel'] as const) { if (k >= 2 || !sim.has(t) || d.zones.some(z => z.type === t)) continue; k++;
        const at = UNLOCKS.find(u => u.id === t)?.at ?? 0;
        out.push({ key: 'access' + t, kind: 'access', what: t, zone: hall.id, at: heart(hall), weight: 24 - k, title: `Room to grow: ${ZONES[t].label.toLowerCase()}`,
          why: `Nothing was turned away today: the airport flies all the demand it draws, so more must be drawn. ${says[t]} It ${sim.moneyOn ? `has been open to build since ${at.toLocaleString()} departures a day and ` : ''}lays its own drive and sidewalk.` }); } } }
  // ---- flights turned away for want of a gate
  if (p.rejectedGates > 0) {
    // (places on a building of an open terminal: stands elsewhere would be no use to the schedule)
    const offers = d.gateSlots.filter(sl => !sl.on && sl.zone.stands && (open.has(sl.zone.id) || !open.size));
    if (offers.length) {
      const n = Math.min(offers.length, Math.max(1, Math.ceil(p.rejectedGates / 3)));
      const z = offers[0].zone;
      out.push({ key: 'stands', kind: 'stands', n, zone: z.id, at: offers[0].door, weight: 80 + p.rejectedGates * 10,
        title: `Build ${plural(n, 'more stand')}`, why: `${plural(p.rejectedGates, 'flight')} today found no free gate. Your concourses have room for ${plural(offers.length, 'more stand')}; each takes three or four flights a day.` });
    } else {
      const z = d.zones.filter(q => q.type === 'concourse' && !q.auto && straight(q) && (open.has(q.id) || !open.size)).sort((a, b) => b.w * b.h - a.w * a.h)[0];
      if (z) out.push({ key: 'extend' + z.id, kind: 'extend', zone: z.id, at: heart(z), weight: 80 + p.rejectedGates * 10,
        title: `Lengthen Concourse ${d.gateLetter.get(z.id) ?? ''}`, why: `${plural(p.rejectedGates, 'flight')} today found no free gate, and every place for a stand is built. Two more stand widths of concourse offers new ones.` });
      else out.push({ key: 'gates', kind: 'info', weight: 80 + p.rejectedGates * 10, title: 'More gates', why: `${plural(p.rejectedGates, 'flight')} today found no free gate, and every place for a stand is built. Draw a pier out of a concourse, or add a satellite.` });
    }
  }
  // ---- the runway
  if (p.rejectedRunway > 0) {
    // v0.63: an exit where landing aircraft can use it comes before a second runway
    // (only where one can be laid: otherwise the advice is the second runway)
    const short = d.runways.filter(r => r.cls >= 0).map(r => ({ r, X: runwayExits(d, r) })).filter(q => q.X.n < q.X.full && !('why' in rapidExit(sim.world, d, q.r, d.aprons))).sort((p, q) => p.X.n - q.X.n)[0];
    if (short) { const { r, X } = short; const per = 60 / TUNE.separationMin; const wx = WEATHER[sim.weather].cap; const now = Math.floor(per * X.factor), then = Math.floor(per * exitFactor(X.n + 1, X.full));
      out.push({ key: 'exit' + r.rw.id, kind: 'exit', runway: r.rw.id, at: { x: (r.rw.a.x + r.rw.b.x) / 2, y: (r.rw.a.y + r.rw.b.y) / 2 }, weight: p.rejectedRunway * 8 + 1,
        title: `A rapid exit for Runway ${r.labels[0]}/${r.labels[1]}`, why: `${plural(p.rejectedRunway, 'flight')} today found no slot in the peak hours. Landing ${X.fromA ? r.labels[0] : r.labels[1]}, the runway has ${X.n ? plural(X.n, 'exit') : 'no exit'} between ${Math.round(X.lo).toLocaleString()} and ${Math.round(X.hi).toLocaleString()} m from the threshold, where ${CLASSES[X.cls].example}s have slowed enough to turn off: it takes ${now} movements an hour${wx < 1 ? ` (${Math.floor(now * wx)} in today's ${WEATHER[sim.weather].label.toLowerCase()})` : ''}, and one more exit there makes it ${then}.` }); }
    const rw = d.runways[0];
    // v0.87: where a parallel runway can be laid in one step, that is the upgrade; else the advice stays advice
    const r2 = !short && rw ? secondRunway(sim.world, d, rw, d.aprons) : null;
    if (!short && rw && r2 && !('why' in r2)) out.push({ key: 'runway2', kind: 'runway2', runway: rw.rw.id, at: { x: (r2.a.x + r2.b.x) / 2, y: (r2.a.y + r2.b.y) / 2 }, weight: p.rejectedRunway * 8,
      title: 'A second runway', why: `${plural(p.rejectedRunway, 'flight')} today found no slot in the peak hours, and Runway ${rw.labels[0]}/${rw.labels[1]} has every exit that counts. A second runway parallel to it, ${r2.sep} m away (far enough for the two to work independently), with a taxiway from each end round the end of this one, brings a second runway's whole rate.` });
    else if (!short) out.push({ key: 'runway', kind: 'info', at: rw ? { x: (rw.rw.a.x + rw.rw.b.x) / 2, y: (rw.rw.a.y + rw.rw.b.y) / 2 } : undefined, weight: p.rejectedRunway * 8,
      title: 'A second runway', why: `${plural(p.rejectedRunway, 'flight')} today found no slot in the peak hours: one runway takes about a movement every ${TUNE.separationMin} minutes. A second, parallel and ${TUNE.dependentSpacing} m or more away, doubles that; closer, or crossing, adds less.` });
  }
  if (p.rejectedAircraft > 0) out.push({ key: 'aircraft', kind: 'info', weight: p.rejectedAircraft * 6, title: 'Larger aircraft',
    why: `${plural(p.rejectedAircraft, 'flight')} today ${p.rejectedAircraft === 1 ? 'was' : 'were'} flown by aircraft nothing here can take${p.wantsSJ ? ` (${p.wantsSJ} by A380: a 3,000 m runway, Code F taxiways all the way, and A380 stands)` : ''}. Lengthen the runway, widen the taxiways on the way, or size a concourse for them.` });
  // ---- connections missed (v0.60)
  { const st = sim.stats.xfer >= 20 ? sim.stats : sim.history[sim.history.length - 1]?.stats;
    // v0.70: connections the schedule could not offer at all: the gates are too far apart for the time between the flights
  // v0.86: bags that missed their flights (the last full day, or today once it is worse)
  for (const z of sim.d.zones) { if (z.type !== 'checkin') continue; const a = sim.bagDay.get(z.id), b = sim.bagLast.get(z.id); const B = a && (!b || a.late > b.late) ? a : b; if (!B || B.late < Math.max(5, B.checked * 0.01)) continue;
    const need = Math.ceil(BAGS.sys + B.farMin + BAGS.load + BAGS.close); const L = losDay(sim, z);
    out.push({ key: 'depbags' + z.id, kind: 'info', zone: z.id, weight: 30 + Math.min(50, B.late / 5), title: 'Bags missing their flights',
      why: `${B.late} of ${B.checked} checked bags missed their flights. A bag needs ${need} minutes from the desk to the hold (${BAGS.sys} in the bag room under Check-in, ${Math.ceil(B.farMin)} by tug to the furthest stand, ${BAGS.load} to load, and the hold closes ${BAGS.close} before departure)${L && (L.wait ?? 0) > 15 ? `, and the check-in queue was ${Math.round(L.wait ?? 0)} minutes long: staff more desks, so that bags are checked sooner` : B.farMin > 5 ? ': the stands are a long ride from the hall' : ': passengers reached the desks too late'}.` }); }

    // v0.96: a long wait at the arrivals kerb, where there is a car park (with none, the car park card says it)
    { const sk = sim.stats.paxArr >= 400 ? sim.stats : sim.history[sim.history.length - 1]?.stats; const w = sk?.waits.curb;
      if (w && w.n >= 200 && w.sum / w.n > TUNE.tolerance.curb && d.zones.some(z => z.type === 'parking')) out.push({ key: 'kerbwait', kind: 'info', weight: 30 + Math.min(40, (w.sum / w.n - TUNE.tolerance.curb) * 8), title: 'A long wait at the arrivals kerb',
        why: `Arriving passengers stood ${(w.sum / w.n).toFixed(1)} minutes at the kerb on average before their car came (${TUNE.tolerance.curb} is as long as they take well; the longest was ${Math.round(w.max)}). A car sets out when its party reaches the kerb: ${PARK.meet} in ${PARK.meetOf} from the nearest car park, the rest from the highway${sk!.met ? '' : ', and today none came from a car park, because none is nearer the kerb by road than the highway is'}. A car park close to the arrivals kerb by road, or a shorter road in from the highway, brings them sooner.` }); }
    // v1.06: a young airport's routes: what share of the region flies from here, and what the last day did to it
    if (sim.routes < 1 && sim.routesNote && sim.history.length) out.push({ key: 'routes', kind: 'info', weight: 12, title: `Routes: ${Math.round(sim.routes * 100)}% of the region`,
      why: `${sim.routesNote} Airlines add routes worth ${Math.round(ROUTES.step * 100)}% of the region's demand after each good day: satisfaction of ${ROUTES.good} or better, nobody stranded, hardly anyone missing a flight, and no flight turned away for a gate or the runway.` });
    // v0.95: flights lost to crosswind, said as such
    { const sw = (sim.stats.windLost ?? 0) > 0 ? sim.stats : sim.history[sim.history.length - 1]?.stats; const n = sw?.windLost ?? 0;
      if (n > 0) out.push({ key: 'wind', kind: 'info', weight: 40 + Math.min(40, n * 10), title: 'Flights lost to crosswind',
        why: `${plural(n, 'flight was', 'flights were')} cancelled because the wind blew across ${d.runways.length > 1 ? 'every runway' : 'the runway'} at more than ${TUNE.crosswindLimit} knots for over an hour, and their passengers missed. The ${d.runways.length > 1 ? 'runways cover' : 'runway covers'} ${Math.round(d.coverage * 100)}% of the winds here (the prevailing wind is from ${SITE.windFrom}°). A runway on another heading covers the rest: the Runway tool shows the coverage as you draw.` }); }
    if (p.bankTooFar > 0) { const T = d.terminals.filter(q => q.active).map(q => ({ q, m: sim.terminalMct(q) })).sort((x, y) => y.m.min - x.m.min)[0];
      out.push({ key: 'mct', kind: 'info', weight: 50 + Math.min(40, p.bankTooFar / 10), title: 'Gates too far apart to connect',
        why: `${p.bankTooFar} connection${p.bankTooFar === 1 ? ' was' : 's were'} not sold today: the walk between the two gates would not fit between the flights.${T ? ` ${T.q.name} needs ${Math.round(T.m.min)} minutes for a change between its furthest gates (${Math.round(T.m.walk)} of them walking); a bank leaves ${BANK.window + BANK.connect} at most.` : ''} Keep a bank's gates together, shorten the way between them (a concourse over 300 m gets moving walkways, a satellite its people mover), or build stands nearer the middle.` }); }
    { const E = (sim.stats.paxDep >= 400 ? sim.stats : sim.history[sim.history.length - 1]?.stats)?.esc;   // (v1.34: a queue to step on to an escalator)
      if (E && E.worst > 1.5) out.push({ key: 'escalators', kind: 'info', weight: 30 + Math.min(40, E.worst * 8), title: 'A queue at the escalators',
        why: `${E.held} passengers waited to step on to an escalator today, the longest ${E.worst.toFixed(1)} minutes: one takes about ${ESC.perMin} people a minute. A hall has a bank in its middle and two along its kerb; a longer hall, or a second one, shares the load, and flights spread through the hour bring fewer at once.` }); }
    { const N = (sim.stats.paxDep >= 400 ? sim.stats : sim.history[sim.history.length - 1]?.stats)?.needs;   // (v1.16: what passengers wanted and did not find)
      if (N) { const sh = (a: [number, number]) => a[0] + a[1] >= 100 ? a[1] / (a[0] + a[1]) : 0; const worst = Object.entries(N.stood).sort((x, y) => y[1] - x[1])[0];
        if (sh(N.seat) > 0.15) out.push({ key: 'seats', kind: 'info', weight: 30 + sh(N.seat) * 40, title: 'Standing room only at the gates',
          why: `${Math.round(sh(N.seat) * 100)}% of passengers found no seat in their gate's lounge (${N.seat[1]} of them${worst ? `, most at ${worst[0]}` : ''}). A wider concourse gives deeper lounges, gates set further apart share fewer seats, and flights spread through the day fill them less.` });
        if (sh(N.wc) > 0.15) out.push({ key: 'restrooms', kind: 'info', weight: 28 + sh(N.wc) * 30, title: 'Restrooms too far from the gates',
          why: `${Math.round(sh(N.wc) * 100)}% of those who looked had no restroom within ${WANT.wcFar} m of their gate. Cores are laid about every 160 m along a concourse's bands: a pier with no room for a band, or gates round a hub, can be left without one.` });
        if (sh(N.food) > 0.25) out.push({ key: 'meals', kind: 'info', weight: 26 + sh(N.food) * 30, title: 'Nowhere to eat',
          why: `${Math.round(sh(N.food) * 100)}% of passengers who wanted a meal found no café or restaurant with room (${N.food[1]} of them). Lots deeper than 8 m take cafés and over 15 m restaurants; more of them let as footfall grows.` }); } }
    if (st && st.xfer >= 20 && st.xferMissed > st.xfer * 0.05) out.push({ key: 'xfer', kind: 'info', weight: 60 + st.xferMissed, title: 'Connections are being missed',
      why: `${st.xferMissed} of ${st.xfer} connecting passengers saw their onward flight leave without them. Their aircraft landed late or stood on a taxiway, or the walk between gates is too long: keep a bank's gates together, clear the taxiways, or link the concourses.` }); }
  if (p.rejectedIntl > 0) out.push({ key: 'intl', kind: 'info', weight: p.rejectedIntl * 6, title: 'Passport control',
    why: `${plural(p.rejectedIntl, 'international flight')} today had no terminal with passport control between a concourse and bag claim.` });
  // ---- the airfield: taxiways where aircraft stood
  { const G = sim.stats.ground.moves >= 6 && sim.ground.size ? sim.ground : sim.groundLast.size ? sim.groundLast : sim.ground;
    for (const [id, g] of G) {
      if (id <= 0 || (g.so === 0 && g.min < 10)) continue; const w = sim.world.ways.find(q => q.id === id); if (!w) continue;
      const L = d.taxiLetter.get(id) ?? '';
      out.push({ key: 'par' + id, kind: 'parallel', way: id, at: wayMid(w), weight: g.min * 2 + g.so * 10,
        title: `A parallel to taxiway ${L}`, why: `Aircraft stood ${g.min.toFixed(0)} minutes on taxiway ${L}${g.so ? `, ${plural(g.so, 'time')} nose to nose` : ''}. A second taxiway beside it gives each direction its own.` });
    } }
  // ---- the terminal: modules below optimum
  for (const z of d.zones) {
    if (z.auto) continue; const L0 = losDay(sim, z);
    // (v0.79: judged on its own queue: floor lost to another module's queue is that module's to fix)
    const L = L0?.own ? { ...L0, ...L0.own } : L0; if (!L || L.band < 2) continue;
    const name = z.type === 'concourse' ? `Concourse ${d.gateLetter.get(z.id) ?? ''}` : ZONES[z.type].short; const unit = ZONES[z.type].unit;
    const w0 = L.band * 20 + (L.wait ?? 0);
    if (L.wBand === 2 && (z.type === 'checkin' || z.type === 'security' || z.type === 'passport')) {
      const pool = z.type === 'checkin' ? 'agents' : z.type === 'security' ? 'screeners' : 'officers';
      const per = z.type === 'security' ? TUNE.screenersPerLane : 1; const max = d.units.get(z.id)?.max ?? L.max;
      const P = sim.procs.get(z.id); const cur = Math.max(L.open, P?.servers ?? 0);
      // what the busiest hour needed, of the desks it has; one more if it was a rush within the hour
      const target = Math.min(L.max, Math.max(L.need, L.open < L.max && L.need <= L.open ? L.open + 1 : 0));
      const rate = L.max ? L.capMax / L.max : 0;
      if (target > cur) {
        // people already on the roll and standing idle are used before anyone is hired
        const used = [...sim.procs.values()].filter(q => q.type === z.type).reduce((t, q) => t + q.servers * per, 0);
        const idle = Math.max(0, (sim.staff[pool] ?? 0) - used); const hire = Math.max(0, (target - cur) * per - idle);
        out.push({ key: 'staff' + z.id, kind: 'staff', zone: z.id, at: heart(z), n: hire, need: target, pool, weight: w0,
          title: `Staff ${plural(target - cur, 'more ' + unit.replace(/s$/, ''))} at ${name.toLowerCase()}`, why: `Its queue waited ${Math.round(L.wait ?? 0)} minutes in a rush (${LOS.std[L.kind].wait![1]} at most): the busiest hour brought ${Math.round(L.demand)} people and the ${L.open} staffed serve about ${Math.round(L.open * rate)}.${hire ? '' : ' The people are on the roll already: its dial holds them back.'}` });
      } else if (L.need > L.max && L.max < max) out.push({ key: 'desks' + z.id, kind: 'desks', zone: z.id, at: heart(z), n: Math.min(max, L.need) - L.max, weight: w0,
        title: `Fit ${plural(Math.min(max, L.need) - L.max, 'more ' + unit.replace(/s$/, ''))} in ${name.toLowerCase()}`, why: `The busiest hour brought ${Math.round(L.demand)} people; all ${L.max} of its ${unit} serve ${Math.round(L.capMax)}. It has room for ${max}.` });
      else if (L.open >= L.max) out.push({ key: 'grow' + z.id, kind: 'grow', zone: z.id, at: heart(z), weight: w0, title: `${name} is too small`,
        why: `Its queue waited ${Math.round(L.wait ?? 0)} minutes in a rush with every one of its ${unit} at work. Make it larger, upgrade its fit-out, or build a second.` });
    } else if (L.wBand === 2 && z.type === 'claim') out.push({ key: 'bags' + z.id, kind: 'staff', zone: z.id, at: heart(z), n: 2, pool: 'handlers', weight: w0, title: 'Hire baggage handlers',
      why: `The longest wait for a bag at ${name.toLowerCase()} was ${Math.round(L.wait ?? 0)} minutes (${LOS.std[L.kind].wait![1]} at most). More handlers bring bags to the belts sooner.` });
    else if (L.sBand === 2) out.push({ key: (z.type === 'concourse' ? 'los' : 'grow') + z.id, kind: z.type === 'concourse' ? 'info' : 'grow', zone: z.id, at: heart(z), weight: w0, title: `${name} is crowded`,
      why: `${L.peakQ} people waited on ${Math.round(L.area)} m² at the peak, ${L.space.toFixed(1)} m² each (${LOS.std[L.kind].space[0]} at least). ${z.type === 'concourse' ? 'Widen it, or build fewer and larger stands.' : 'Make it larger.'}` });
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 6);
}
