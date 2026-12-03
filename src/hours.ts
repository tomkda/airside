// v1.13: rooms that follow the day. A shop, café or lounge raises its shutter before its terminal's first departure
// and lowers it after the last; a gate's sign says what the gate is doing. Pure and read-only, as seating.ts is: the
// sim's passengers shop as they did (a room with someone in it is open whatever the hour); both renderers ask.
import type { Sim, Flight } from './sim';
import type { Shop, Gate } from './world';

/** `lead`: how long before a terminal's first departure its rooms open (min: passengers are in the building from
 *  about two hours before, IATA's check-in window, and tenants open ahead of them). `stagger`: shutters go up over
 *  this many minutes, room by room. `board`: boarding is called this long before a flight is ready to leave (the
 *  sim boards from then). */
export const HOURS = { lead: 150, stagger: 25, board: 20 };

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
let spans: { sim: unknown; d: unknown; day: number; n: number; by: Map<unknown, [number, number]> } | null = null;
let occ: { sim: unknown; t: number; n: number; set: Set<Shop> } | null = null;

/** When a terminal's rooms are open today: from `lead` before its first departure to its last (null: no flights). */
function spanOf(sim: Sim, sh: Shop): [number, number] | null {
  if (!spans || spans.sim !== sim || spans.d !== sim.d || spans.day !== sim.day || spans.n !== sim.flights.length) {
    const by = new Map<unknown, [number, number]>();
    for (const f of sim.flights) { if (f.state === 'cancelled') continue; const T = sim.d.termOf.get(f.gate.zone.id); if (!T) continue;
      const s = by.get(T); if (!s) by.set(T, [f.schedDep, f.schedDep]); else { s[0] = Math.min(s[0], f.schedDep); s[1] = Math.max(s[1], f.schedDep); } }
    spans = { sim, d: sim.d, day: sim.day, n: sim.flights.length, by };
  }
  return spans.by.get(sim.d.termOf.get(sh.zone.id)) ?? null;
}

/** Is this room open now? (Only a let room is asked.) */
export function shopOpen(sim: Sim, sh: Shop): boolean {
  if (!occ || occ.sim !== sim || occ.t !== sim.t || occ.n !== sim.pax.length) { const set = new Set<Shop>(); for (const p of sim.pax) if (p.shop) set.add(p.shop); occ = { sim, t: sim.t, n: sim.pax.length, set }; }
  if (occ.set.has(sh) || sh.use === 'seating' || sh.use === 'garden' || sh.use === 'square') return true;   // (the airport's own rooms have no shutter)
  const s = spanOf(sim, sh); if (!s) return false;
  return sim.t >= s[0] - HOURS.lead - hash(sh.id) * HOURS.stagger && sim.t <= s[1];
}

/** How many let rooms are open: what the model watches to know a shutter moved. */
export function openCount(sim: Sim): number { let n = 0; for (const list of sim.d.shops.values()) for (const sh of list) if (sim.leased(sh) && shopOpen(sim, sh)) n = (n * 31 + 1 + sh.i) % 1000003; return n; }

const hm = (t: number) => { const m = Math.round(t); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
export interface GateSign { code: string; text: string; state: 'boarding' | 'dep' | 'arriving' | 'next' }
/** What a gate's sign says: the flight on its stand (boarding, or its departure time), the one taxiing in, else the
 *  next one due. Null with nothing due today. */
export function gateSign(sim: Sim, g: Gate): GateSign | null {
  const f = sim.gateBusy.get(g.id);
  if (f && f.state === 'stand') return sim.t >= f.readyT - HOURS.board ? { code: f.code, text: 'BOARDING', state: 'boarding' } : { code: f.code, text: 'DEP ' + hm(f.schedDep), state: 'dep' };
  if (f && (f.state === 'taxiIn' || f.state === 'waitGate' || f.state === 'roll')) return { code: f.code, text: 'ARRIVING', state: 'arriving' };
  let nx: Flight | null = null;
  for (const q of sim.flights) if (q.gate.id === g.id && (q.state === 'pending' || q.state === 'hold' || q.state === 'approach') && (!nx || q.schedArr < nx.schedArr)) nx = q;
  return nx ? { code: nx.code, text: 'ARR ' + hm(nx.schedArr), state: 'next' } : null;
}
