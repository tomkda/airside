// Content data: site, module definitions, aircraft, airlines and tuning constants.
// Kept as plain data so it can move to JSON later without code changes.
import type { Pt } from './geom';

export type Level = 0 | 1;
export const LEVELS: { id: Level; name: string; short: string; z0: number; z1: number }[] = [
  { id: 0, name: 'Ground · Arrivals & apron', short: 'G', z0: 0, z1: 9 },
  { id: 1, name: 'Level 1 · Departures', short: 'L1', z0: 9, z1: 18 },
];

export type ZoneType = 'checkin' | 'security' | 'concourse' | 'claim' | 'curb' | 'parking'
  | 'passport' | 'rideshare' | 'rental' | 'bus' | 'hotel' | 'train';   // v0.10: unlocked as the airport grows
export type ShopType = 'shop' | 'food' | 'lounge';
/** Who leases a commercial lot. Core retail, sit-down dining, grab-and-go / convenience, lounges, and walk-through duty free. */
export type TenantId = 'retail' | 'dining' | 'grab' | 'lounge' | 'dutyfree';

export interface ZoneDef {
  type: ZoneType;
  label: string;
  short: string;
  key: string;            // keyboard shortcut
  terminal: boolean;      // part of the terminal building (stackable, joins by cores)
  groundOnly: boolean;
  costPerM2: number;      // build cost, $
  upkeepPerM2: number;    // $ per day
  unit: string;           // what the fit-out produces
  m2PerUnit: number;      // area per generated unit (counters, lanes, carousels, stalls)
  minW: number; minH: number;
  tierNames: [string, string];
  tierCostPerM2: number;  // upgrade cost
  blurb: string;
}

export const ZONES: Record<ZoneType, ZoneDef> = {
  checkin: {
    type: 'checkin', label: 'Check-in hall', short: 'Check-in', key: '2', terminal: true, groundOnly: false,
    costPerM2: 2600, upkeepPerM2: 0.45, unit: 'counters', m2PerUnit: 110, minW: 40, minH: 30,
    tierNames: ['Staffed counters', 'Kiosks + bag drop'], tierCostPerM2: 700,
    blurb: 'Counter islands lay out along the hall. Passengers with bags must check in.',
  },
  security: {
    type: 'security', label: 'Security checkpoint', short: 'Security', key: '3', terminal: true, groundOnly: false,
    costPerM2: 3200, upkeepPerM2: 0.6, unit: 'lanes', m2PerUnit: 260, minW: 30, minH: 30,
    tierNames: ['Standard lanes', 'CT scanners'], tierCostPerM2: 1400,
    blurb: 'The landside / airside membrane. Each lane needs 3 screeners.',
  },
  concourse: {
    type: 'concourse', label: 'Concourse', short: 'Concourse', key: '5', terminal: true, groundOnly: false,
    costPerM2: 3100, upkeepPerM2: 0.48, unit: 'gates', m2PerUnit: 0, minW: 40, minH: 24,
    tierNames: ['Standard fit-out', 'Flagship dining & lounges'], tierCostPerM2: 800,
    blurb: 'A building first: a spine down the middle, with seating, shops, restaurants and lounges along window walls. Each open side offers places for aircraft stands; build the ones you want, and each becomes a gate with a holdroom behind it. Drag the handles to reshape it.',
  },
  claim: {
    type: 'claim', label: 'Baggage claim', short: 'Claim', key: '7', terminal: true, groundOnly: false,
    costPerM2: 2400, upkeepPerM2: 0.4, unit: 'carousels', m2PerUnit: 1000, minW: 40, minH: 30,
    tierNames: ['Flat carousels', 'Sloped carousels'], tierCostPerM2: 600,
    blurb: 'Carousels scale with area. Each carousel serves one arriving flight at a time.',
  },
  curb: {
    type: 'curb', label: 'Curb frontage', short: 'Curb', key: '6', terminal: false, groundOnly: true,
    costPerM2: 600, upkeepPerM2: 0.1, unit: 'car bays', m2PerUnit: 0, minW: 60, minH: 20,
    tierNames: ['Single curb', 'Split taxi / rideshare'], tierCostPerM2: 250,
    blurb: 'Drop-off and pickup bays. The access road routes itself from the highway.',
  },
  parking: {
    type: 'parking', label: 'Surface parking', short: 'Parking', key: '7', terminal: false, groundOnly: true,
    costPerM2: 140, upkeepPerM2: 0.03, unit: 'stalls', m2PerUnit: 28, minW: 40, minH: 40,
    tierNames: ['Surface lot', 'Lot + shuttle'], tierCostPerM2: 40,
    blurb: 'Long-stay parking. Far lots mean long walks with luggage. Add decks to make it a garage.',
  },
  passport: {
    type: 'passport', label: 'Passport control', short: 'Passport', key: 'I', terminal: true, groundOnly: false,
    costPerM2: 3000, upkeepPerM2: 0.55, unit: 'booths', m2PerUnit: 90, minW: 30, minH: 24,
    tierNames: ['Staffed booths', 'E-gates'], tierCostPerM2: 1200,
    blurb: 'Arriving international passengers clear here before bag claim. A terminal with passport control takes international flights.',
  },
  rideshare: {
    type: 'rideshare', label: 'Rideshare pickup', short: 'Rideshare', key: 'U', terminal: false, groundOnly: true,
    costPerM2: 260, upkeepPerM2: 0.05, unit: 'pickup bays', m2PerUnit: 40, minW: 40, minH: 24,
    tierNames: ['Open lot', 'Covered waiting'], tierCostPerM2: 120,
    blurb: 'App-hailed pickups meet here instead of the curb, which frees the frontage road. It finds its own road and sidewalk.',
  },
  rental: {
    type: 'rental', label: 'Rental car centre', short: 'Rental cars', key: 'K', terminal: false, groundOnly: true,
    costPerM2: 900, upkeepPerM2: 0.12, unit: 'ready stalls', m2PerUnit: 35, minW: 60, minH: 40,
    tierNames: ['Counters + lot', 'Consolidated centre'], tierCostPerM2: 400,
    blurb: 'Some arriving passengers walk (or ride the AirTrain) here and drive away. Pays a concession on every rental.',
  },
  bus: {
    type: 'bus', label: 'Bus station', short: 'Bus', key: 'B', terminal: false, groundOnly: true,
    costPerM2: 500, upkeepPerM2: 0.08, unit: 'bus bays', m2PerUnit: 120, minW: 40, minH: 16,
    tierNames: ['Shelters', 'Covered station'], tierCostPerM2: 200,
    blurb: 'City buses bring and take passengers without a car each, and widen the catchment. Needs a road; it lays its own drive and sidewalk.',
  },
  hotel: {
    type: 'hotel', label: 'Airport hotel', short: 'Hotel', key: 'O', terminal: false, groundOnly: true,
    costPerM2: 5000, upkeepPerM2: 0, unit: 'rooms', m2PerUnit: 6, minW: 40, minH: 20,
    tierNames: ['Business hotel', 'Conference hotel'], tierCostPerM2: 3000,
    blurb: 'Eight floors of rooms on a ground lease. Fills with early departures and late arrivals, if guests can walk or ride to a terminal.',
  },
  train: {
    type: 'train', label: 'AirTrain station', short: 'AirTrain', key: 'M', terminal: false, groundOnly: true,
    costPerM2: 6000, upkeepPerM2: 0.7, unit: 'platforms', m2PerUnit: 300, minW: 30, minH: 14,
    tierNames: ['Two-car trains', 'Four-car trains'], tierCostPerM2: 2000,
    blurb: 'Stations link themselves with an elevated guideway. People ride between them at eight times walking pace, so far garages, hotels and terminals work.',
  },
};

// ---------------------------------------------------------------- Site
export interface SiteDef {
  code: string; name: string; region: string; coords: string; elev: string;
  width: number; height: number;
  buildable: { x: number; y: number; w: number; h: number };
  lake: Pt[];
  highwayY: number;
  /** v1.00: the highway's centreline, west to east: a curve in from the west edge, a long tangent at `highwayY`
   *  past the airport, and a curve away north-east into the town. */
  highway: Pt[];
  cityX: number;
  windFrom: number;      // prevailing wind direction, degrees true (from)
  windSpread: number;    // daily swing, degrees
  windSpeed: number;     // knots, mean
  population: number;    // catchment population, year 1
  growth: number;        // per year
}

const hwyBez = (p0: Pt, c: Pt, p1: Pt, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return { x: Math.round(u * u * p0.x + 2 * u * t * c.x + t * t * p1.x), y: Math.round(u * u * p0.y + 2 * u * t * c.y + t * t * p1.y) }; });
/** v1.00: a six-lane divided highway (m): three 3.65 m lanes each way (AASHTO's 12 ft lane), a 3 m outside shoulder
 *  and a 1.2 m inside one, about a 5 m median with a barrier. `lanes` are the centres of the lanes from the centreline. */
export const HIGHWAY = { width: 36, median: 2.5, lanes: [5.5, 9.2, 12.8], lines: [7.35, 11.0], edge: 14.65,
  // v1.01: one carriageway about its own centreline (10.5 m off the highway's): its width, the lanes cars use, its lane lines, and its edge lines (left yellow, right white)
  carriage: 15.2, cLanes: [-0.9, 2.75], cLines: [-2.725, 0.925], cEdge: [-6.375, 4.575] } as const;
export const SITE: SiteDef = {
  code: 'LKS', name: 'Lakeshore Regional', region: 'Lakeshore, fictional Upper Midwest',
  coords: '43.1172° N 89.4486° W', elev: 'ELEV 862 FT',
  width: 9000, height: 6400,
  buildable: { x: 900, y: 500, w: 6900, h: 4900 },
  lake: [
    { x: 0, y: 0 }, { x: 2300, y: 0 }, { x: 2050, y: 420 }, { x: 1500, y: 700 }, { x: 1120, y: 1300 },
    { x: 760, y: 2200 }, { x: 520, y: 3300 }, { x: 0, y: 3600 },
  ],
  highwayY: 5700,
  highway: [...hwyBez({ x: 0, y: 5330 }, { x: 420, y: 5700 }, { x: 800, y: 5700 }, 10), ...hwyBez({ x: 6500, y: 5700 }, { x: 7650, y: 5700 }, { x: 9000, y: 5060 }, 16)],
  cityX: 7900,
  windFrom: 250, windSpread: 55, windSpeed: 13,
  population: 1_400_000, growth: 0.028,
};

// ---------------------------------------------------------------- Aircraft classes
// Four classes drive runway length, runway width, taxiway width, gate spacing and apron depth.
export type Cls = 0 | 1 | 2 | 3;
export interface AcClass {
  cls: Cls; key: string; name: string; example: string; seats: number; length: number; span: number;
  minRunway: number; rwyWidth: number; gateSpacing: number; apronDepth: number; turn: number; minRoll: number;
}
export const CLASSES: AcClass[] = [
  { cls: 0, key: 'TP', name: 'Turboprop', example: 'ATR 72', seats: 70, length: 27, span: 27, minRunway: 1200, rwyWidth: 30, gateSpacing: 34, apronDepth: 70, turn: 30, minRoll: 500 },
  { cls: 1, key: 'RJ', name: 'Regional jet', example: 'E175', seats: 88, length: 32, span: 26, minRunway: 1600, rwyWidth: 30, gateSpacing: 38, apronDepth: 76, turn: 35, minRoll: 750 },
  { cls: 2, key: 'NB', name: 'Narrow-body', example: 'A320', seats: 180, length: 38, span: 36, minRunway: 2100, rwyWidth: 45, gateSpacing: 48, apronDepth: 95, turn: 45, minRoll: 1100 },
  { cls: 3, key: 'SJ', name: 'Super-jumbo', example: 'A380', seats: 520, length: 73, span: 80, minRunway: 3000, rwyWidth: 60, gateSpacing: 84, apronDepth: 130, turn: 95, minRoll: 1700 },
];
/** v0.93: who parks. `share` of departing parties leave a car if there is a stall (the sim's own figure since v0.10; a
 *  guess, not a survey: US originating passengers who drive and park run from about a fifth to a half by airport),
 *  `party` the mean party (55% alone, 30% in twos, 15% in threes), and the lot the advisor proposes: `min`–`max`
 *  stalls, `full` parties turned away in a day before it says the lot is too small. */
export const PARK = { share: 0.35, party: 1.6, min: 150, max: 1200, full: 20,
  // v0.96: meeting a flight. Where a road-served car park stands nearer the arrivals kerb than the highway is, `meet`
  // of the cars that collect arriving parties wait in it and set out from there when their party is at the kerb (three
  // in five; the rest time their drive from the highway as before), each paying `short` for the short stay. Both are
  // guesses of the right order, not survey figures.
  meet: 3, meetOf: 5, short: 4 } as const;
/** Largest class a runway of this length can serve, or -1. */
/** (v0.92: a metre's grace, since a runway drawn at an angle ends on a whole metre and may come out at 2,099.7 m) */
export const rwyClass = (len: number): Cls | -1 => (len >= 2999 ? 3 : len >= 2099 ? 2 : len >= 1599 ? 1 : len >= 1199 ? 0 : -1);

/** Self-laid aprons (v0.19): a concourse face with no taxiway alongside lays its own stands, taxilane and a link to the airfield.
 *  Stand depth is the nose-in gap to the face, the aircraft, then the taxilane's clearance to an object:
 *  22.5 m for code C, 47.5 m for code F (ICAO Annex 14 Vol I, Table 3-1, aircraft stand taxilane centre line to object;
 *  taken from secondary sources, so check against the current edition before relying on it).
 *  `reach` is how far a taxilane will run to find a taxiway or runway; joining a runway directly counts `runwayCost` times its length. */
export const APRON = { self: true, nose: 8, laneClear: [22.5, 22.5, 22.5, 47.5], reach: 400, runwayCost: 2.5 };
/** v0.63: runway exits. FAA AC 150/5060-5 (Airport Capacity and Delay) scales a runway's hourly capacity by an exit
 *  factor: the exits counted are those within a stretch from the landing threshold that depends on the aircraft mix,
 *  each at least 750 ft from the last. Its stretches are 2,000–4,000 ft for a light mix, 3,000–5,500 and 3,500–6,500 ft
 *  for the middle ones and 5,500–7,500 ft for the heaviest; its factors (about 40–50% arrivals, VFR) run from roughly
 *  0.75 with no exit there through 0.86 with one and 0.93 with two or three to 1.00 with four. Here `TUNE.separationMin`
 *  is the runway with two or three (the sample's), so the factors are those ratios. Figures from memory of the AC's
 *  charts; check before quoting. `angle`: ICAO Annex 14's rapid exit taxiway, 30° off the runway. */
export const EXITS = {
  range: [[610, 1220], [915, 1675], [1065, 1980], [1675, 2285]] as [number, number][],
  apart: 230,
  factor: [0.81, 0.92, 1, 1.04, 1.08],   // (the AC gives two and three one value; here the third is worth half of the fourth)
  angle: 30,
};
export const TAXI_CLASSES = [
  { cls: 2, name: 'Standard', note: 'up to A320', width: 23, costPerM: 9000 },
  { cls: 3, name: 'Code F', note: 'all aircraft incl. A380', width: 36, costPerM: 15000 },
];
export const ROAD_LANES = [
  { lanes: 2, name: '2 lanes', width: 9, costPerM: 3500 },
  { lanes: 4, name: '4 lanes', width: 16, costPerM: 6500 },
];
export const WALK = { width: 4, costPerM: 900 };
/** v0.67: footbridges. A sidewalk that crosses a road of four lanes or more, a forecourt road, a ramp or a deck is
 *  carried over it. `clear`: headroom over what it crosses (pedestrian overpasses are built about 5.2–5.7 m over a
 *  road: AASHTO asks 17 ft, a foot more than a road bridge; from memory, not checked). `land`: how far beyond the road's
 *  edge it comes down; crossings within `join` m share one bridge; an end within `snap` m of the sidewalk's own end runs
 *  on to it. `stairs`: the walk a stair and lift tower is worth, in metres. */
export const FOOT = { clear: 5.5, land: 9, join: 30, snap: 16, width: 4.5, stairs: 20 };
// v0.11. Roundabouts follow FHWA's "Roundabouts: An Informational Guide" (NCHRP Report 672, ch. 6): an inscribed
// circle of 27–55 m for one circulating lane and 46–67 m for two, with 4.3–4.9 m per circulating lane plus a
// truck apron round the island. Capacity is in the same guide's planning range: about 1,800 vehicles an hour
// through a single-lane roundabout, against roughly 1,200 for a stop-controlled crossroads.
export const ROUNDS = [
  { name: 'Compact', note: '36 m, one lane', icd: 36, width: 6.5, lanes: 1, cost: 160000 },
  { name: 'Large', note: '56 m, two lanes', icd: 56, width: 10, lanes: 2, cost: 290000 },
];
// Curves: a 14 m centreline radius is a tight low-speed turn that a bus can still make (AASHTO Green Book,
// minimum turning radii: about 7 m for a car, 12–13 m for a city bus). Chords stay longer than the network's
// 4 m joining tolerance.
/** v0.46: the tightest a drawn taxiway's centreline may curve, m, by its class: of the order of the FAA's taxiway
 *  turn radii (AC 150/5300-13, taxiway design groups 3 and 7, from memory of the tables, not checked against them);
 *  a sidewalk may turn as tight as it likes. */
export const CURVE_MIN = { taxi: { 2: 45, 3: 60 } as Record<number, number>, walk: 3 };
/** v0.47: cars give way turn by turn. Cars going straight along the main road through a crossroads or T, and cars
 *  already on a roundabout's ring, never wait; everyone else waits at the line for a gap in the traffic they cross.
 *  Each approach lets cars through at the gap-acceptance capacity for the flow it gives way to, q (cars a minute,
 *  counted over the last `window` minutes):
 *  - a side road or a turn: HCM 7th ed. ch. 20 (two-way stop control), Siegloch's form, c = 3600 / tf · e^(-q (tc - tf / 2))
 *    with a critical gap `tc` 6.5 s and follow-up `tf` 3.5 s, about 1,030 cars an hour onto an empty main road;
 *  - a roundabout entry: HCM 7th ed. ch. 22, single-lane, c = 1,380 e^(-0.00102 v_c) cars an hour, v_c the ring's flow.
 *  `store`: unused capacity an idle approach carries over (whole cars only); `stop`: the stop line, metres short of the junction. */
export const YIELD = { tc: 6.5, tf: 3.5, entry: 1380, entryB: 0.00102, window: 2, store: 2, stop: 4 };
export const ROADS = { minRadius: 14, minChord: 5.5, straighten: 3, onewayCost: 0.8, ringSpeed: 0.7 };

const GROWTH_INTL = 0.16;
export interface Airline {
  id: string; name: string; iata: string; share: number; elasticity: number; model: string; color: string;   // tail livery
  intl?: boolean;   // v0.10: flies only to terminals with passport control, once international is unlocked
  mix: Partial<Record<Cls, number>>; downgrade: boolean;
}
export const AIRLINES: Airline[] = [
  { id: 'meridian', name: 'Meridian Air', iata: 'MR', share: 0.42, elasticity: 0.45, model: 'Network', mix: { 2: 0.8, 1: 0.2 }, downgrade: true, color: '#2F4E78' },
  { id: 'larkspur', name: 'Larkspur', iata: 'LK', share: 0.30, elasticity: 1.15, model: 'Low-cost', mix: { 2: 1 }, downgrade: false, color: '#8A6BB0' },
  { id: 'northline', name: 'Northline Regional', iata: 'NL', share: 0.18, elasticity: 0.6, model: 'Regional', mix: { 0: 0.45, 1: 0.55 }, downgrade: true, color: '#3E8A7A' },
  { id: 'aurora', name: 'Aurora International', iata: 'AU', share: GROWTH_INTL, elasticity: 0.55, model: 'International', mix: { 2: 0.75, 1: 0.25 }, downgrade: true, color: '#B0472B', intl: true },
  { id: 'polaris', name: 'Polaris Long-Haul', iata: 'PX', share: 0.10, elasticity: 0.5, model: 'Long-haul', mix: { 3: 1 }, downgrade: false, color: '#C2852E' },
];

// ---------------------------------------------------------------- Tuning
export const TUNE = {
  // demand
  tripsPerCapita: 0.8,          // one-way departing trips per resident per year
  refSlotPrice: 2500,            // $ per movement where price factor = 1
  // runway / airfield
  runwayClear: 150,              // no buildings within this distance of centreline
  minRunway: 1000,
  parallelTaxiOffset: 190,
  separationMin: 2.0,            // minutes between movements on one runway
  dependentSpacing: 760,         // parallels closer than this are dependent
  crosswindLimit: 20,            // knots
  // terminal processing (minutes per passenger per server)
  checkinTime: [2.4, 1.5],
  securityTime: [0.55, 0.38],
  curbDropTime: 1.4,
  curbPickTime: 2.0,
  screenersPerLane: 3,
  bagsPerHandlerPerMin: 0.9,
  walkSpeed: 75,                 // m/min
  carSpeed: 700,                 // m/min
  taxiSpeed: 380,                // m/min
  // tolerances (minutes) before passengers get irritated
  tolerance: { curb: 6, checkin: 12, security: 10, claim: 14, gate: 0, passport: 12 },
  // concessions: airport's take per visit, minutes spent, people a unit holds at once
  shops: {
    // m2: floor area per customer at capacity, so a lot's capacity follows its size
    shop: { take: 16, min: [8, 18], m2: 10, label: 'Shop' },
    food: { take: 12, min: [15, 30], m2: 7.5, label: 'Restaurant' },
    lounge: { take: 40, min: [25, 50], m2: 15, label: 'Lounge' },
  } as Record<ShopType, { take: number; min: [number, number]; m2: number; label: string }>,
  premiumShare: 0.14,
  // economy
  startMoney: 420_000_000,
  // v0.92: about what is left to pay for on an empty site once the runway is down: the starter terminal on a
  // 460 × 300 m site ($217.5M), a road to it from the highway (about $12M), and a parallel taxiway with its links
  // (about $13,300 a metre of runway). The runway tool warns when a runway would leave less than this.
  openingTerminal: 230_000_000, openingTaxiPerM: 13_300,
  runwayCostPerM2: 930,          // $ per m² of runway pavement
  wagePerDay: 310,
  paxFee: 9,
  retailPerMin: 0.32,
  parkingPerStay: 58,
  curbFeePerCar: 3,
};

// ---------------------------------------------------------------- Growth (v0.10)
// Facilities unlock as traffic grows: the need shows up first, then the answer to it. Thresholds are departing
// passengers on the best day so far. In sandbox mode (money off) everything is unlocked.
export type UnlockId = 'bus' | 'rideshare' | 'garage' | 'rental' | 'mezz' | 'hotel' | 'intl' | 'train';
export interface Unlock { id: UnlockId; at: number; title: string; why: string }
/** v0.56: a stand is built, not given: the apron slab for one aircraft with its fuel pit, markings and (at the wall) a
 *  jet bridge. Game tuning, by aircraft size, about a tenth of the concourse floor behind it; 40% back when removed. */
export const STAND = { cost: [1_200_000, 1_800_000, 2_600_000, 5_500_000], refund: 0.4 };
export const UNLOCKS: Unlock[] = [
  { id: 'bus', at: 3000, title: 'Bus station', why: 'The curb is filling with cars. City buses carry passengers without one.' },
  { id: 'rideshare', at: 3300, title: 'Rideshare pickup', why: 'App-hailed cars are crowding the arrivals curb. Give them their own lot.' },
  { id: 'garage', at: 3500, title: 'Parking decks', why: 'Surface lots are running out. Stack decks on a lot to make a garage.' },
  { id: 'rental', at: 3700, title: 'Rental car centre', why: 'Visitors want cars. A rental centre pays a concession on each one.' },
  { id: 'mezz', at: 3900, title: 'Concourse mezzanine', why: 'Lounges are full. Add a mezzanine floor over the concourse spine.' },
  { id: 'hotel', at: 4100, title: 'Airport hotel', why: 'Early departures and late arrivals want a bed on site.' },
  { id: 'intl', at: 4300, title: 'International flights', why: 'Aurora International wants routes here. Build passport control to take them.' },
  { id: 'train', at: 4600, title: 'AirTrain', why: 'The airport is too big to walk. Stations link garages, hotels and terminals.' },
];
/** Which unlock a tool or zone type waits for. */
export const UNLOCK_OF: Partial<Record<ZoneType | 'garage', UnlockId>> = { bus: 'bus', rideshare: 'rideshare', garage: 'garage', rental: 'rental', hotel: 'hotel', passport: 'intl', train: 'train' };
/** v0.10: the day's weather. cap scales how many movements an hour the runways take. */
export type WeatherKind = 'clear' | 'rain' | 'fog' | 'snow';
export const WEATHER: Record<WeatherKind, { label: string; cap: number; p: number; note: string }> = {
  // Rough capacity effects: FAA airport capacity profiles put instrument-weather arrival rates at roughly 60–85% of
  // visual rates; snow adds runway clearing on top.
  clear: { label: 'Clear', cap: 1, p: 0.64, note: '' },
  rain: { label: 'Rain', cap: 0.85, p: 0.2, note: 'Rain: wider spacing on approach, runways take 85% of normal.' },
  fog: { label: 'Fog', cap: 0.6, p: 0.09, note: 'Fog: instrument approaches only, runways take 60% of normal.' },
  snow: { label: 'Snow', cap: 0.7, p: 0.07, note: 'Snow: ploughing between movements, runways take 70% of normal.' },
};
/** v0.10: an airline's proposal. Accepting changes its flights and what it pays; declining costs nothing. */
export interface Offer { /** v0.60: a bank asked for at this hour */ bank?: { hour: number; n: number }; airline: string; kind: 'volume' | 'base' | 'bank'; title: string; text: string; mult: number; feeMult: number; bonus: number; days: number }
export interface Deal { mult: number; feeMult: number; until: number; kind: 'volume' | 'base' }
export const GROWTH = {
  // How arriving and departing parties split once the facility exists and is reachable. Rough US mode shares from
  // ACRP Report 4 (Ground Access to Major Airports by Public Transportation, 2008) and ACRP Synthesis 84 on
  // transportation network companies: public transport 5–15%, rental 5–10%, app-hailed rides around a fifth.
  busShare: 0.08, rideShare: 0.2, rentalShare: 0.07,
  // Catchment grows with access: each adds to demand once built and reachable (game tuning).
  boost: { bus: 0.05, rideshare: 0.02, rental: 0.03, hotel: 0.04, train: 0.06, garage: 0.02 },
  rideFee: 4,              // $ per pickup (typical airport TNC trip fee)
  rentalFee: 46,           // $ concession per rental party (about 10% of a multi-day rental, plus the facility charge)
  hotelFloors: 8, roomM2: 42,
  hotelTake: 60,           // $ per occupied room night to the airport (ground lease and revenue share)
  hotelGuests: 0.05,      // room nights wanted per departing passenger
  maxDecks: 6, deckCostPerM2: 420,    // structured parking, $ per m² per extra deck
  mezzCostPerM2: 700,      // per m² of concourse
  trainSpeed: 8,           // times walking pace
  trainWait: 2.5,          // minutes, average wait plus dwell
  // International (unlock 'intl')
  intlShare: 0.16,         // Aurora's demand as a share of the domestic total
  passportTime: [0.75, 0.3] as [number, number],   // minutes per passenger per booth: officer, e-gate
  intlPaxFee: 14,          // extra passenger charge on international departures
  intlSpend: 1.5,          // duty free and concessions take, times domestic
  autoRoadReach: 300,      // m: a facility this close to a road lays its own access drive
};

// ---------------------------------------------------------------- Frontage and terminal sites (v0.8)
// Curbs grow wherever a road runs along a terminal face. ACRP Report 40 (Airport Curbside and Terminal Area
// Roadway Operations, 2010) puts a curbside sidewalk plus loading lane at roughly 20–25 m from building face to the
// first through lane; anything from minGap to maxGap is accepted so roads don't have to be drawn exactly.
export const FRONTAGE = {
  minGap: 8,               // m, building face to road edge: below this there's no room for a curb
  maxGap: 58,              // m: beyond this the road isn't fronting the building any more
  ideal: 20,               // m: the road tool's guide line sits this far out (plus half the road)
  minLen: 30,              // m of shared frontage before a curb appears
  ramp: 60,                // m of ramp either end of an upper deck
  snap: 40,                // m: the road tool snaps to a frontage guide within this distance
  reach: 360,              // m: v0.12, a hall lays its own forecourt to any road this close to its landside face
};
// v0.17: piers at any angle. Widths are the usual single- and double-loaded pier widths (ACRP Report 25, vol. 2:
// about 25–30 m for gates one side with a corridor, 40–60 m for gates both sides with shops between).
export const PIER = { minLen: 60, widths: [40, 50, 60], snapDeg: 5 };
// v0.18: round and polygonal halls. Real rotundas and hub halls run from about 60 m (a satellite's central hall) to
// 250 m or more across (the hub of an X-shaped terminal).
/** v0.32: free-drawn areas and cut-outs. A free area must be at least a small hall (`min` m²); a cut-out a small
 *  lightwell (`minCut`), and it costs `cutCost` of the floor it takes away (demolition and the new facade). */
export const AREA = { min: 1500, minCut: 150, cutCost: 0.3 };
export const HALL = { minDia: 60, maxDia: 400, shapes: [{ sides: 32, name: 'Round' }, { sides: 6, name: 'Hexagon' }, { sides: 8, name: 'Octagon' }] };
// v0.16: the airside people mover that links a remote concourse to its terminal. ACRP Report 37 (Guidebook for
// Planning and Implementing Automated People Mover Systems at Airports) gives airside shuttles cruising at
// 40–55 km/h on headways of about two minutes; satellites sit 300–1,200 m from the terminal at Tampa, Orlando,
// Denver and Atlanta. Here the ride is 8 times walking pace with a 1.5 minute average wait.
// v0.45: `dwell` is the stop at each station a train passes through on a line of several (minutes): automated people
// movers stop for about half a minute at each station (doors open 20–30 s; Atlanta's Plane Train and Denver's run
// 30–40 s), so a ride through two stations costs one boarding wait and one stop, not two waits.
/** v1.16: what a passenger waiting airside wants, and what it does to their satisfaction (game tuning; no published
 *  figure). `stand`: minutes on their feet at the gate before it tells, then `standSat` a minute up to `standMax`;
 *  `seatSat` for a seat through a wait that long. `wcOf` in five look for a restroom while they wait, and mind
 *  (`wcSat`) one over `wcFar` m from their gate (the plan lays cores about every 160 m, so nobody in a planned
 *  concourse is further than that). `foodSat`: wanted a meal and found none to be had. */
export const WANT = { stand: 15, standSat: 0.2, standMax: 6, seatSat: 1, wcOf: 2, wcFar: 120, wcSat: 2, foodSat: 2 };
/** v1.23: a great hall: a check-in hall of double height. Its roof stands `rise` m higher, on tall glazing; it costs
 *  `cost` a m² of floor; everyone who checks in under it is `sat` the happier. Game tuning. */
export const GREAT = { rise: 9, cost: 900, sat: 1.5, /** v1.30: a concourse of double height: what a passenger who waited `naveWait` min at a gate under it gains */ nave: 1.5, naveWait: 5 };
/** v1.36: an atrium: the check-in floor opened round the hall's middle escalator bank, so the bank rises through a void
 *  railed with glass and bag claim is seen from above. The opening reaches `out` m beyond the lower landing (less, down
 *  to `least`, where the hall is shallow) and `side` m to the side away from the lift; it keeps `edge` m of floor to
 *  every wall (`gallery` m where the hall has a gallery: its deepest, 14 m, and the stair beside its edge; there the
 *  opening may stop at the lower landing). `cost` a m² of opening. Everyone who rides the bank gains
 *  `sat`. Tuning: no planning standard sets these. */
export const ATRIUM = { out: 6, least: 2, side: 6, edge: 3, gallery: 18, cost: 1600, sat: 1, /** v1.38: a wide atrium reaches this far beyond the lower landing and to the side, and its riders gain this */ wideOut: 10, wideSide: 14, wideSat: 1.5 };
/** v1.28: a gallery in a great hall: a floor `up` m over the check-in floor along the wall away from the kerb, `depth` of
 *  the hall's depth (`min`–`max` m), `inset` in from each end and at most `span` m long (in the middle of the wall), laid out in bays of about `bay` m as a café that looks
 *  down on the hall. `cost` a m². After check-in, `take` in `of` passengers with `spare` minutes before departure go
 *  up while it has a free seat, stay `stay` minutes, spend `spend` and are the happier by `sat`. A hall needs to be
 *  `across` m deep and `long` m long to take one. Tuning: no planning standard sets these. */
export const GALLERY = { up: 5.5, depth: 0.3, min: 8, max: 14, inset: 4, bay: 12, span: 84, cost: 1400, of: 5, take: 3, spare: 70, stay: [12, 22], spend: 9, sat: 2, across: 26, long: 40 };
/** v1.22: a lounge tower: lounges stacked over a concourse room, each floor set back and turned a little from the one
 *  below so that it has a terrace, with an open viewing deck under a canopy on top. `floors` by default (`min`–`max`);
 *  `floorH` m a floor; `cost` a m² a floor to build; each floor above the first adds `cap` of the room's lounge places
 *  and `rent` of its rent; `turn` degrees and `step` (of the plan) each floor turns and steps in; the deck is felt by
 *  passengers at gates within `near` m (`sat`). v1.25: the deck is open to everyone: one passenger in `deckOf` who is
 *  not bound for the lounge and has `deckSpare` minutes goes up to it if it is within `deckFar` m out of their way, stays
 *  `deckStay` minutes, pays nothing and is the better for it (`deckSat`). Game tuning. */
export const TOWER = { floors: 3, min: 2, max: 6, floorH: 4.6, cost: 2600, cap: 0.8, rent: 0.7, turn: 5, step: 0.05, near: 160, sat: 2, deckOf: 6, deckSpare: 30, deckFar: 260, deckStay: [8, 16], deckSat: 2 };
/** v1.17: rooms of the airport's own. `cost` to fit one out, a m² (game tuning). `spill`: a passenger with no seat
 *  in their gate's lounge takes one in open seating this near the gate (m). A garden within `gardenNear` m of the gate
 *  adds `gardenSat` to a waiting passenger's satisfaction. */
export const USES = { cost: { seating: 350, garden: 700, square: 1500 } as Record<string, number>, spill: 70, gardenNear: 90, gardenSat: 1.5,
  /** v1.19: a square under a lantern: felt from further off and more (`squareNear`, `squareSat`); the shopfronts within
   *  `front` m of it are seen by `vis` more of the walk; its lantern stands `lantern` m above the roof. */
  squareNear: 130, squareSat: 2.5, front: 35, vis: 0.15, lantern: 6 };
/** v1.15: a new terminal's access road ends this far out from its hall's landside face (m; tried in turn): room for
 *  the forecourt, its ramps and a car park between (the starter's is 190). */
export const ACCESS = { out: [190, 240, 150] };
export const MOVER = { reach: 1800, speed: 8, wait: 1.5, dwell: 0.5, upkeepPerM: 14 };
export const SITES = {
  minW: 80, minH: 60,      // smallest terminal site, m
  reach: 120,              // m: a module can be placed this far outside its terminal's site; the site then grows
  pad: 20,                 // m of site margin kept around a terminal's modules
};
/** Three levels of detail. The map switches between them with zoom; buttons and keys pick one directly. */
export type Lod = 'airfield' | 'landside' | 'terminal';
export const LOD = {
  airfieldBelow: 0.3,      // zoom below which the map reads as the airfield diagram
  terminalAbove: 1.1,      // zoom above which, over a terminal, the map opens that terminal
  leaveTerminalBelow: 0.55,
};

// ---------------------------------------------------------------- Concourse commerce (v0.7)
// Footfall, visibility and dwell scores per lot, tenants bidding for lots, walk-through duty free.
/** v0.33: the plan inside a free-drawn area. Along a wall with gates: the holdroom band (bands.ts `holdDepth`, from
 *  the ACRP load rule) and behind it a row of lots `lot` m deep fronting the hall, in the middle of the shops-and-cafés
 *  range (8–15 m, see bands.ts). Along a wall without gates: one deep window lot (restaurants, lounges) of the same
 *  total depth. Lots are `module` m of frontage. Where the area is thin, the bands on facing walls stop short of each
 *  other to leave `aisle` m to walk down (ACRP Report 25 gives 9–14 m for a main circulation width). */
export const FREE = { lot: 12, module: 14, aisle: 10, wc: 160, wcDepth: 10 };   // (wc: a restroom core about every 160 m of wall, as in a concourse: no seat more than about 90 m from one; wcDepth: how deep it is, a module wide)
/** v1.32: circulation. Rooms (shops, restaurants, lounges, restroom cores) are walls to anyone walking: the band of
 *  lots opens a `mouth` at every door from another module, splayed `splay` each side towards the walk so it funnels, and
 *  an `aisle` runs through the band to each gate's lounge. ACRP Report 25 asks 6-9 m clear for a secondary corridor and
 *  wider where flows meet; the mouth is in that range and the aisle is a cross-passage of two people abreast each way:
 *  tuning. `clear` is how near a wall anyone walks, `off` how far round a corner they turn. */
/** v1.34: escalators, stairs and lifts between a hall's two levels. An escalator rises at 30 degrees and runs at
 *  0.5 m/s (EN 115-1's usual pair); a 1,000 mm step at that speed carries about 75 people a minute in practice
 *  (CIBSE Guide D, half its theoretical 150). A 1,600 kg lift takes 21 (EN 81-20). The share who take the lift,
 *  the landing and the widths are tuning. */
export const ESC = { angle: Math.PI / 6, /** along the floor, m/min (0.5 m/s on a 30 degree slope) */ speed: 26, perMin: 75,
  /** a landing at each end, m */ land: 3, /** one escalator overall, the stair between the two, m */ width: 1.6, stair: 2.4,
  /** the lift car, m square; one passenger in this many rides it */ car: 2.6, liftOf: 12,
  /** v1.37: a hall has a bank in its middle for about every `every` m of its length, `most` at most. Tuning: it keeps a way between floors within some 55 m along the hall of anywhere in it */ every: 110, most: 4, /** v1.38: the player may set the number, as long as the banks stand this far apart */ apart: 45 };
/** how far an escalator runs along the floor to climb from the ground to Level 1 */
export const escRun = () => (LEVELS[1].z0 - LEVELS[0].z0) / Math.tan(ESC.angle);
export const CIRC = { mouth: 14, mouthMin: 6, splay: 3, aisle: 3.6, clear: 0.55, off: 1.1, /** corners further apart than this are not joined directly, m */ sight: 48, /** a corner just inside a lounge is approached from this far short of it, m */ pull: 2.5, /** v1.33: a strip of floor narrower than twice this is no walk, m */ thin: 0.7, /** the radius a walk's turn is eased to, m */ ease: 2.4 };
export const COMMERCE = {
  // v0.26: lots that front a junction space (a hall, food court or garden the building keeps where its pieces meet)
  plazaReach: 9,           // a lot this close to the space fronts it, m
  plazaVis: 0.2,           // seen across an open space, not down a corridor
  plazaFood: 0.22,         // food formats on a food court; half of this on a hall
  plazaDining: 0.12,       // sit-down food beside a garden (a view, like an apron window)
  courtCap: 12,            // v0.31: customers a food-court counter serves at once, seated at the shared tables
  // Footfall: departing passengers counted as they cross the spine, in bins along the concourse's long axis.
  binM: 4,                 // bin length, m
  spareRef: 45,            // spare minutes before boarding at which a passer counts as one full shopper
  spareMin: 0.1,           // weight floor: someone running for the gate still sees the shopfront
  spareCap: 2,             // weight cap: very early passengers count at most twice
  boardLead: 20,           // boarding starts this many minutes before departure (sim.board uses readyT - 20)
  memory: 0.5,             // share of the running count kept when a day folds in, so scores move over 2–3 days
  dwellLo: 25, dwellHi: 75, // spare minutes that score 0 and 1 on dwell
  // Visibility: how much of the spine sees a shopfront. Game tuning; retail planners commonly design for
  // shopfronts readable 30–60 m down a pier, and within the forward cone of a walking passenger.
  sightM: 60,              // a shopfront reads from this far down the spine, m
  coneDeg: 60,             // half-angle of the forward cone a walker scans
  besideScore: 0.35,       // a front beside you, outside that cone, partly registers
  straightScore: 0.75,     // visibility of a front midway down a straight run; the hub face adds hubBonus on top
  hubBonus: 0.35,          // lot that faces passengers stepping out of security
  hubReach: 18,            // m either side of the security exit that count as the hub face
  cornerPenalty: 0.25,     // lot tucked into the end of the spine
  cornerM: 8,
  // Shoppers' first choice: share who want food (vs retail) with under / over 45 spare minutes. Game tuning, in line with
  // ACRP Report 54's observation that food and beverage takes roughly half of concession sales.
  wantFood: [0.35, 0.55] as [number, number],
  wantLounge: 0.35,        // premium passengers with 40+ spare minutes who head for a lounge
  // Bidding. Weights are game tuning; the brief follows ACRP Report 54 (Resource Manual for Airport In-Terminal
  // Concessions, 2011): convenience retail near security, dining with apron views and near gate clusters,
  // grab-and-go close to remote gates, lounges away from the main flow.
  minBid: 0.25,            // a lot nobody bids this much for stays vacant
  relet: 0.15,             // a challenger must out-bid the sitting tenant by this share to take the lot
  jitter: 0.06,            // stable per-lot noise so equal lots don't all go the same way
  neighbour: 0.1,          // penalty for the same format as the lot next door, so a pier gets a mix
  gateReach: 60,           // m: gates within this distance of a lot count as its gate cluster
  nearSecurityM: 150,      // m from the security exit over which "near security" fades to zero
  loungeMinDepth: 12, loungeMinArea: 300,
  loungePerGates: 10,      // one lounge per this many gates (plus one with the premium fit-out)
  // Rent. ACRP Report 54: concession agreements usually pay the greater of a minimum annual guarantee (MAG)
  // and a percentage of gross sales. Base MAG per m² per day is game tuning, scaled by the lot's score.
  rentPerM2Day: { retail: 1.6, dining: 1.3, grab: 2.0, lounge: 0.8, dutyfree: 2.2 } as Record<TenantId, number>,
  rentFloor: 0.2,          // MAG = base × area × (rentFloor + score)
  // Walk-through duty free at the security exit. Arthur D. Little's airport retail work puts penetration of
  // a walk-through store at about 60% of the passengers routed through it, against well under half for a
  // conventional storefront.
  dfCapture: 0.6,          // share of passers who stop and browse
  dfTake: 9,               // airport's take per browsing passenger, $ (game tuning: concession fee on an average basket)
  dfBrowse: [4, 10] as [number, number],   // minutes a browser spends
  dfWalk: 1.2,             // minutes the serpentine path adds even for those who don't stop
  dfHurry: 25,             // spare minutes below which a passenger is in a hurry
  dfHurrySat: 5,           // satisfaction a hurried passenger loses to the detour
  dfLen: 36,               // store length along the spine, m
  dfDepth: 18,             // store depth from the security wall when it fronts a long side, m
};
/** How each tenant format shows up in each depth class: [4–8 m, 8–15 m, over 15 m]. null: doesn't fit. */
export const TENANTS: Record<TenantId, { label: string; type: ShopType; kinds: [string | null, string | null, string | null] }> = {
  retail: { label: 'Core retail', type: 'shop', kinds: ['Kiosk', 'Shop', 'Flagship store'] },
  dining: { label: 'Sit-down food', type: 'food', kinds: [null, 'Café', 'Restaurant'] },
  grab: { label: 'Grab-and-go', type: 'food', kinds: ['Grab-and-go', 'Convenience', 'Food hall'] },
  lounge: { label: 'Lounge', type: 'lounge', kinds: [null, 'Lounge', 'Lounge'] },
  dutyfree: { label: 'Walk-through duty free', type: 'shop', kinds: ['Duty free', 'Duty free', 'Duty free'] },
};

export const PAL = {
  ground: '#E6DBC3',
  groundDeep: '#DED1B6',
  lake: '#D3D2C3',
  lakeEdge: '#C4C2B1',
  grass: '#E1D6BC',
  pave: '#B9AD96',
  paveLight: '#C9BEA8',
  paveLine: '#D9CFBA',
  road: '#A49E92',
  roadEdge: '#8C8576',
  roadLine: '#ECE5D4',
  walk: '#F4EDDF',
  walkEdge: '#AFA38A',
  bldg: '#958A76',
  bldgSide: '#7C725F',
  bldgTop: '#A39885',
  bldgGhost: 'rgba(125,114,95,0.18)',
  runway: '#28241E',
  ink: '#28241E',
  ink2: '#6D6454',
  ink3: '#998F7C',
  warn: '#C2852E',
  bad: '#B0472B',
  ok: '#5E7A55',
  select: '#2F5D7C',
  night: 'rgb(30,34,58)',
};

/** v0.57: level of service, after IATA's Airport Development Reference Manual (10th edition on): a subsystem is judged
 *  on space per waiting passenger (m²) and on maximum waiting time (min), each over-design above the optimum range,
 *  optimum within it and sub-optimum below. The ranges are the ADRM's for economy check-in, security, emigration,
 *  baggage reclaim (narrow-body) and the gate holdroom (between its standing and seated figures), from memory of its
 *  LoS table, not checked against the book. `queueShare` is game tuning: the part of a module's floor that is queue. */
export const LOS = {
  std: {
    checkin: { space: [1.3, 1.8], wait: [10, 20] as number[] | null },
    security: { space: [1.0, 1.2], wait: [5, 10] as number[] | null },
    passport: { space: [1.0, 1.2], wait: [5, 10] as number[] | null },
    claim: { space: [1.5, 1.7], wait: [0, 15] as number[] | null },
    concourse: { space: [1.2, 1.7], wait: null as number[] | null },
  },
  queueShare: { checkin: 0.45, security: 0.4, passport: 0.5, claim: 0.55 },
  names: ['Over-design', 'Optimum', 'Sub-optimum', 'Under-provided'],
  colors: ['#6E8FA8', '#5E8C61', '#C2852E', '#B0472B'],
};

/** v0.58: aircraft on the ground keep clear of each other. Game tuning, loosely after apron practice: `gap` metres
 *  nose to tail on top of the aircraft's own length, `reach` the half-width within which another aircraft is in the
 *  way (under the 44 m between Code C taxiway centre lines, ICAO Annex 14, so parallel taxiways never conflict).
 *  A head-on meeting on one taxiway is a stand-off: after `standoff` minutes a tug clears it. A departure is held
 *  on its stand up to `gateHold` minutes rather than pushed into opposing traffic. Routing treats a stretch another
 *  aircraft is about to use the other way as `oppCost` times its length plus `oppFlat` metres. Anything held
 *  `maxHold` minutes is towed through. `par` is the taxiway centre-line separation a parallel is laid at, by class
 *  (Annex 14 Table 3-1: 44 m Code C, 91 m Code F). `bands` grade the day's minutes held per movement. */
export const GROUND = { segregate: 3, gap: 40, reach: 32, standoff: 2.5, gateHold: 6, oppCost: 3, oppFlat: 400, maxHold: 8, par: [44, 44, 44, 91], bands: [0.5, 2, 5] };

/** v0.60: a bank is a wave of one airline's flights that land inside one window, stand together and leave together,
 *  so that passengers can change from one to another. `window` minutes for the arrivals, `connect` minutes on the
 *  ground after the last has landed before the first leaves, departures `stagger` minutes apart. `share` of each
 *  flight's arriving passengers connect (hub carriers run 30–60% connecting; game tuning), and a departure takes at
 *  most `maxIn` of its seats from connections. `slots` are the hours a bank can be asked for; `bonus` is paid on signing. */
/** v0.70: `mct`: the minimum connecting time less the walk: off the aircraft, and at the next gate before its doors
 *  close (airlines publish 30–45 min for a domestic change at a hub, walk included; here 28 min and the walk between
 *  the two gates on top; game tuning within that range). */
/** v0.86: departing bags. A checked bag is sorted in the bag room under its check-in hall, which takes `perDesk` bags an
 *  hour for each desk fitted (a desk checks in 40 to 60 passengers an hour, about six in ten of them with a bag: the room
 *  is sized with its desks); it is `sys` minutes in the system (screening and sorting: IATA's ADRM plans for an in-system
 *  time of the order of ten minutes), rides a tug to its stand at `tug` m/min (about 15 km/h on the apron, over `detour`
 *  times the straight distance) and takes `load` minutes to load. The hold closes `close` minutes before departure. A bag
 *  that misses its flight costs `claim` to send on (SITA's Baggage IT Insights puts the industry's cost of a mishandled
 *  bag at about US$100). These are from memory of those sources, not checked against them. `depth` is the bag room's
 *  floor below ground, as the section draws it. */
export const BAGS = { perDesk: 30, sys: 9, tug: 250, detour: 1.3, load: 4, close: 6, claim: 100, depth: 5,
  /** v0.90: a flight waits up to `wait` minutes past its time for bags that are that close to making it; a passenger
   *  whose bag is left behind loses `sore` points of satisfaction */
  wait: 5, sore: 20 };
/** v1.06: routes. A new airport does not open with the whole region flying from it: it starts with `start` of the
 *  region's demand, and after each good day (satisfaction of `good` or better, at most `missed` of departing
 *  passengers missing their flights, nobody stranded, no flight turned away for a gate or the runway) airlines add
 *  routes worth `step` more; after a poor one (satisfaction under `poor`, or anyone stranded) they take `drop` back,
 *  never below `start`. The sample airport, and any save from before v1.06, is established: 1. */
export const ROUTES = { start: 0.45, step: 0.05, drop: 0.04, good: 78, poor: 62, missed: 0.02 };
export const BANK = { n: 8, window: 50, connect: 40, stagger: 2, share: 0.35, maxIn: 0.6, days: 14, bonus: 3_000_000, mct: 28,
  slots: [{ name: 'Morning', hour: 7 }, { name: 'Midday', hour: 12.5 }, { name: 'Evening', hour: 17.5 }] };
export interface Bank { id: number; airline: string; hour: number; n: number; until: number }

/** v0.61: a terminal's architecture, as the model shows it. Looks only: nothing in the sim reads it. `roof` is the
 *  form over the body (a flat slab with a clerestory, a barrel vault along the long axis, or a flat slab with
 *  roof lights across it every few bays); `eave` how far the roof oversails the wall, `fins` vertical blades outside
 *  the long walls at half-bay centres, `band` a solid spandrel under the glass (metres high, 0 for none). */
export interface Style { name: string; note: string; roof: 'flat' | 'vault' | 'monitors' | 'wave' | 'folded'; roofC: string; edgeC: string; plinth: string; mullion: string; glass?: string; eave: number; fins: boolean; finC: string; band: number; bandC: string }
export const STYLES: Style[] = [
  { name: 'Model white', note: 'flat white roof, clerestory, slim mullions', roof: 'flat', roofC: '#F1ECE2', edgeC: '#F1ECE2', plinth: '#8C8576', mullion: '#E4DDCF', eave: 0.8, fins: false, finC: '#E4DDCF', band: 0, bandC: '#8C8576' },
  { name: 'Vaulted', note: 'a long barrel vault with a glazed ridge, white steel', roof: 'vault', roofC: '#F4F0E8', edgeC: '#E6E0D3', plinth: '#8C8576', mullion: '#F0EBE0', glass: '#C3D0D2', eave: 1.6, fins: false, finC: '#F0EBE0', band: 0, bandC: '#8C8576' },
  { name: 'Timber and fins', note: 'warm timber roof with deep eaves, vertical fins, roof lights', roof: 'monitors', roofC: '#D9C7A6', edgeC: '#B38B5A', plinth: '#7A6E5E', mullion: '#9A7447', glass: '#AFC0BF', eave: 3.2, fins: true, finC: '#B38B5A', band: 0, bandC: '#7A6E5E' },
  { name: 'Concrete bands', note: 'board-marked concrete, a deep spandrel under ribbon glazing, heavy roof', roof: 'monitors', roofC: '#CFCABF', edgeC: '#B9B3A6', plinth: '#8E897D', mullion: '#A8A295', glass: '#9DAEB3', eave: 1.8, fins: false, finC: '#A8A295', band: 2.2, bandC: '#C2BCAF' },
  // v1.24: roofs that move
  { name: 'Wave', note: 'a white roof that rises and falls along the building, deep eaves, pale glass', roof: 'wave', roofC: '#F3EFE6', edgeC: '#E2DCCF', plinth: '#8C8576', mullion: '#ECE6DA', glass: '#BFD0D6', eave: 2.8, fins: false, finC: '#ECE6DA', band: 0, bandC: '#8C8576' },
  { name: 'Folded plate', note: 'a folded roof in bronze, ridge after ridge, with fins and dark glass', roof: 'folded', roofC: '#B79A72', edgeC: '#8E744E', plinth: '#6F665A', mullion: '#8E744E', glass: '#93A8AE', eave: 2.2, fins: true, finC: '#8E744E', band: 0, bandC: '#6F665A' },
];
/** v1.24: the moving roofs: a wave `waveLen` m from crest to crest, a fold every `foldLen` m; both rise up to `amp` of the
 *  building's width (at most `max` m) and are built in strips `strip` m wide across the building. */
export const ROOFS = { waveLen: 60, foldLen: 15, amp: 0.11, max: 6, strip: 3 };
/** v1.26: the canopy over a departures kerb: the hall's roof carried out `reach` of the kerb's depth (at most `max` m; a
 *  great hall `greatReach`, `greatMax`), sweeping up towards its leading edge by `lift` of that reach (at most `liftMax`
 *  m), `thick` m deep at the wall and `edge` at its edge. Proportions after the wing canopies of recent terminals; the
 *  figures are tuning. */
export const CANOPY = { reach: 0.72, max: 22, greatReach: 0.9, greatMax: 30, lift: 0.2, liftMax: 4.5, thick: 1.1, edge: 0.28 };
/** How far the canopy reaches over a kerb `D` m deep, and how far its edge lifts. */
export function canopyOf(D: number, tall: boolean): { out: number; lift: number } {
  const out = Math.min(D * (tall ? CANOPY.greatReach : CANOPY.reach), tall ? CANOPY.greatMax : CANOPY.max);
  return { out, lift: Math.min(CANOPY.liftMax, out * CANOPY.lift) };
}
/** v1.25: how far a wave or folded roof stands above the flat roof line, `q` m along a building `across` m wide (0 for
 *  any other roof). The model, the roof plan and the section all read it, so they agree. */
export function roofRise(S: Style, across: number, q: number): number {
  if (across < 18 || (S.roof !== 'wave' && S.roof !== 'folded')) return 0;
  const amp = Math.min(ROOFS.max, across * ROOFS.amp);
  return S.roof === 'wave' ? amp * (0.5 - 0.5 * Math.cos((2 * Math.PI * q) / ROOFS.waveLen)) : amp * (1 - Math.abs(((((q % ROOFS.foldLen) + ROOFS.foldLen) % ROOFS.foldLen) / ROOFS.foldLen) * 2 - 1));
}

/**
 * v1.35: a queue stands in line. Between the tapes of a maze the lanes are `lane` apart and people stand `gap` apart
 * along them: 1.5 × 0.75 = 1.1 m² a person, inside IATA ADRM's optimum range for a check-in or security queue
 * (1.0 to 1.2 m²; the same source as `LOS`). A maze is at most `bay` wide, so a wide module has several side by side
 * (`aisle` between them) and the line is shared out between them; `turn` is the opening at the end of each tape.
 */
export const QUEUE = { lane: 1.5, gap: 0.75, bay: 24, aisle: 2.4, turn: 1.8 };
