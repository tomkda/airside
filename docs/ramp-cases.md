# Road and ramp failures: reproducing layouts

Each snippet runs on `const w = sampleWorld()` (S) or on the small layout of scripts/ground.mjs's last block (N: `smallWorld()` in lib.ts, copied from it), after this preamble:

```js
const R = (a, b, o = {}) => w.ways.push({ id: w.nextId++, kind: 'road', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, cls: 0, lanes: 4, ...o });
w.ways = w.ways.filter(q => q.kind !== 'road'); w.rounds = []; w.zones = w.zones.filter(z => z.type !== 'parking');   // the terminal alone, no roads
const hall = f => { for (const z of w.zones) if (z.type === 'checkin' || z.type === 'claim') f(z); };
```

Then `const d = derive(w)`. "What derive gave" is from summary() in lib.ts; flags are from inspect().

## A1 (S). One road from the highway that ends 120 m in front of the hall, 100 m off its middle: terminal opens, deck has no ramp at either end

```js
R([2950, 5700], [2950, 2990]);
```

- derive: forecourt: none | generated: face 3304,2898>2831,2898; link 2796,2933>2796,2990; link 2796,2990>2950,2990; corner 2831,2898>2796,2933 | ramps: none | decks: road 800044 3280,2898>2831,2898 flat 2 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 1 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 120 m off; ramps 0)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Café → Shop, Conve

## A2 (S). The same road ending 230 m in front: one ramp only (up), the other deck end flat

```js
R([2950, 5700], [2950, 3100]);
```

- derive: forecourt: corner | generated: face 3304,2898>2831,2898; link 2796,2933>2796,3100; link 2796,3100>2950,3100; corner 2831,2898>2796,2933 | ramps: up by a corner ramp | decks: road 800044 3280,2898>2804,3070 flat 1 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 1 | Terminal 1 open
- flags: 2b deck with 1 flat end(s) (no ramp) (road 230 m off; ramps 1); 2d one ramp only
- design check: The departures deck has no ramp at one end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m pas
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Café → Shop, Conve

## A3 (S). One road ending 300 m straight in front of the middle of the hall (inside the 360 m reach): no forecourt at all, terminal closed

```js
R([3050, 5700], [3050, 3170]);
```

- derive: forecourt: none laid | generated: nothing | ramps: none | decks: none | curbs: none | turnarounds: 0 | Terminal 1 CLOSED: no road-served curb reaches check-in; no road-served curb reaches baggage claim
- flags: 5b no curb at all, road within 360 m (road 300 m off)
- design check: Terminal 1 is closed: no road-served curb reaches check-in; no road-served curb reaches baggage claim. / No curb: draw any road within 360 m of the hall and it lays its own forecourt, or run a road along its face yourself.
- a day (seed 7): departing 0, arriving 0, missed 0, stranded 0, cars still on the way in after 90 min at day end 0

## A4 (S). One road drawn straight up to the front of the hall, ending 30 m off the face: no curb, terminal closed

```js
R([3050, 5700], [3050, 2900]);
```

- derive: forecourt: none laid | generated: nothing | ramps: none | decks: none | curbs: none | turnarounds: 0 | Terminal 1 CLOSED: no road-served curb reaches check-in; no road-served curb reaches baggage claim
- flags: 5a no curb at all, road within 200 m (road 30 m off); 5 terminal closed for road/curb with a road within 200 m (no road-served curb reaches check-in; no road-served curb reaches baggage claim | road 30 m off)
- design check: Terminal 1 is closed: no road-served curb reaches check-in; no road-served curb reaches baggage claim. / No curb: draw any road within 360 m of the hall and it lays its own forecourt, or run a road along its face yourself.
- a day (seed 7): departing 0, arriving 0, missed 0, stranded 0, cars still on the way in after 90 min at day end 0

## A5 (S). One road ending 80 m past the east end of the hall, level with the forecourt: the forecourt is laid on the 60 m END wall, not the 340 m landside face

```js
R([3300, 5700], [3300, 3000]);
```

- derive: forecourt: none | generated: face 3248,2754>3248,2926; link 3276,2726>3300,2726; link 3300,2726>3300,3000; link 3276,2954>3300,2954; link 3300,2954>3300,3000; corner 3248,2754>3276,2726; corner 3248,2926>3276,2954 | ramps: none | decks: road 800044 3248,2754>3248,2926 flat 2 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 153 m off; ramps 0); 4h forecourt laid on the hall's short end wall (face 3248,2754>3248,2926)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Convenience → Shop

## B1 (S). A U of roads 100 m off the face, turning away 100 m past each end: no ramp at either end

```js
R([2780, 5700], [2780, 2970]); R([2780, 2970], [3320, 2970]); R([3320, 2970], [3320, 5700]);
```

- derive: forecourt: none | generated: face 3269,2898>2831,2898; link 3304,2933>3304,2970; link 2796,2933>2796,2970; corner 3269,2898>3304,2933; corner 2831,2898>2796,2933 | ramps: none | decks: road 800044 3269,2898>2831,2898 flat 2 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 100 m off; ramps 0)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 7 lots re-let as footfall shifted (Café → Shop, Conve

## B2 (S). A frontage road at kerb distance whose approach roads turn away 250 m past each end (between the corner-ramp and slip-ramp ranges): no ramp at either end

```js
R([2630, 5700], [2630, 2898]); R([2630, 2898], [3470, 2898]); R([3470, 2898], [3470, 5700]);
```

- derive: forecourt: none laid | generated: nothing | ramps: none | decks: road 20 3280,2898>2820,2898 flat 2 | curbs: L1 dep road 20, L0 arr road 20 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 28 m off; ramps 0)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Café → Shop, Conve

## B3 (S). A U of roads 230 m off the face whose legs are 75 m past the hall ends: the forecourt jumps to the end wall (at 60 or 90 m past it is on the landside face with both ramps)

```js
R([2805, 5700], [2805, 3100]); R([2805, 3100], [3295, 3100]); R([3295, 3100], [3295, 5700]);
```

- derive: forecourt: none | generated: face 3248,2726>3248,2954; link 3248,2954>3248,3100 | ramps: none | decks: road 800044 3248,2750>3248,2930 flat 2 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 1 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 230 m off; ramps 0); 4h forecourt laid on the hall's short end wall (face 3248,2726>3248,2954)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Convenience → Shop

## B4 (S). The sample roads with Terminal Drive 35 m further out (y 3265 for 3230), no roundabouts: forecourt on the end wall

```js
R([2780, 5700], [2780, 3265]); R([2780, 3265], [3320, 3265]); R([3320, 3265], [3320, 5700]);
```

- derive: forecourt: none | generated: face 3248,2726>3248,2954; link 3248,2954>3248,3265 | ramps: none | decks: road 800044 3248,2750>3248,2930 flat 2 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 1 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 395 m off; ramps 0); 4h forecourt laid on the hall's short end wall (face 3248,2726>3248,2954)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Café → Shop, Conve

## C1 (S). A frontage road at kerb distance drawn 3 degrees off parallel, 500 m past each end: the deck is built parallel to the face and jogs sideways to reach its slip ramps

```js
R([2380, 5700], [2380, 2860]); R([2380, 2860], [3720, 2930]); R([3720, 2930], [3720, 5700]);
```

- derive: forecourt: none laid | generated: nothing | ramps: up by a slip ramp, down by a slip ramp | decks: road 20 3551,2922>2549,2852 | curbs: L1 dep road 20, L0 arr road 20 | turnarounds: 0 | Terminal 1 open
- flags: 6c deck turns 90° at one point (at 3228,2930); 6c deck turns 75° at one point (at 3220,2895)
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 7 lots re-let as footfall shifted (Café → Shop, Conve

## C2 (S). A through road 130 m off the face drawn 6 degrees off parallel: one ramp only

```js
R([2380, 5700], [2380, 2930]); R([2380, 2930], [3720, 3070]); R([3720, 3070], [3720, 5700]);
```

- derive: forecourt: corner | generated: face 3269,2898>2831,2898; link 3304,2933>3304,3027; link 2796,2933>2796,2973; corner 3269,2898>3304,2933; corner 2831,2898>2796,2933 | ramps: down by a corner ramp | decks: road 800044 3296,2997>2831,2898 flat 1 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 1 flat end(s) (no ramp) (road 112 m off; ramps 1); 2d one ramp only
- design check: The departures deck has no ramp at one end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m pas
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Convenience → Shop

## D1 (S). A gently curved through road 100 m off the face (bulging 15 m away from the hall), 500 m past each end: no ramp at either end

```js
R([2380, 5700], [2380, 2970]); R([2380, 2970], [3720, 2970], { c: { x: 3050, y: 3000 } }); R([3720, 2970], [3720, 5700]);
```

- derive: forecourt: none | generated: face 3269,2898>2831,2898; link 3304,2933>3304,2983; link 2796,2933>2796,2983; corner 3269,2898>3304,2933; corner 2831,2898>2796,2933 | ramps: none | decks: road 800044 3269,2898>2831,2898 flat 2 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 114 m off; ramps 0)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 7 lots re-let as footfall shifted (Café → Shop, Conve

## D2 (S). A curved road that bulges towards the hall and passes 25 m off the face: no curb, terminal closed

```js
R([2380, 5700], [2380, 2950]); R([2380, 2950], [3720, 2950], { c: { x: 3050, y: 2836 } }); R([3720, 2950], [3720, 5700]);
```

- derive: forecourt: none laid | generated: nothing | ramps: none | decks: none | curbs: none | turnarounds: 0 | Terminal 1 CLOSED: no road-served curb reaches check-in; no road-served curb reaches baggage claim
- flags: 5a no curb at all, road within 200 m (road 23 m off); 5 terminal closed for road/curb with a road within 200 m (no road-served curb reaches check-in; no road-served curb reaches baggage claim | road 23 m off)
- design check: Terminal 1 is closed: no road-served curb reaches check-in; no road-served curb reaches baggage claim. / No curb: draw any road within 360 m of the hall and it lays its own forecourt, or run a road along its face yourself.
- a day (seed 7): departing 0, arriving 0, missed 0, stranded 0, cars still on the way in after 90 min at day end 0

## E1 (S). Hall turned 20 degrees, one road ending west of it: the forecourt is laid on the end wall, its road runs under the concourse and its turnaround is under the concourse

```js
hall(z => { z.rot = 20 * Math.PI / 180; }); R([2500, 5700], [2500, 2890]);
```

- derive: forecourt: trumpet | generated: face 2837,2847>2903,2665; link 2790,2881>2500,2890; corner 2837,2847>2790,2881 | ramps: down by a corner ramp, up by a loop | decks: road 800044 2575,2880>2890,2701; branch road 800044 2530,2897>2840,2839 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 1 | Terminal 1 open
- flags: 4a forecourt face road through a building (concourse at 2903,2665); 4h forecourt laid on the hall's short end wall (face 2837,2847>2903,2665)
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Café → Shop, Conve

## E2 (N). Small layout, hall turned -20 degrees, one road ending east of it: forecourt link and corner run under the concourse and a ramp climbs through it

```js
hall(z => { z.rot = -20 * Math.PI / 180; }); R([3999, 5700], [3999, 2047]);
```

- derive: forecourt: corner | generated: face 3742,1859>3805,2031; link 3763,1814>3897,1766; link 3897,1766>3999,2047; link 3852,2064>3999,2064; corner 3742,1859>3763,1814; corner 3805,2031>3852,2064 | ramps: down by a corner ramp, up by a corner ramp | decks: road 800040 3871,1784>3969,2056 | curbs: L1 dep road 800040, L0 arr road 800040 | turnarounds: 0 | Terminal 1 open
- flags: 3a deck/ramp climbs through a terminal building (concourse at 3770,1837 z 0.21); 4a forecourt link road through a building (concourse at 3836,1788); 4a forecourt corner road through a building (concourse at 3763,1814); 4h forecourt laid on the hall's short end wall (face 3742,1859>3805,2031)
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | MR 384 and NL 404 met head-on on a taxiway: a tug cleared them after 2.5 min. A second taxiway would let them pass. / 5 new tenants opened in a concourse (23 of 44 units) / Offer: Larkspur: more fligh

## E3 (N). Small layout (upright), one road passing the hall at 45 degrees: forecourt on the end wall, its road reaching up beside security to the concourse, no ramp

```js
R([6990, 5700], [3355, 2065], { lanes: 2 });
```

- derive: forecourt: none | generated: face 3477,2089>3477,1906; link 3442,2124>3414,2124; link 3442,1871>3355,1871; link 3355,1871>3355,2065; corner 3477,2089>3442,2124; corner 3477,1906>3442,1871 | ramps: none | decks: road 800040 3477,2089>3477,1906 flat 2 | curbs: L1 dep road 800040, L0 arr road 800040 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 124 m off; ramps 0); 4h forecourt laid on the hall's short end wall (face 3477,2089>3477,1906)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 5 new tenants opened in a concourse (24 of 46 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 3 lots re-let as footfall shifted (Shop → Convenience

## F1 (S). A kerb-distance frontage with a large roundabout at each corner, 15 m past each end of the hall: no ramp, and the deck comes down into both roundabouts

```js
R([2865, 5700], [2865, 2905]); R([2865, 2905], [3235, 2905]); R([3235, 2905], [3235, 5700]); w.rounds.push({ id: w.nextId++, x: 2865, y: 2905, size: 1 }, { id: w.nextId++, x: 3235, y: 2905, size: 1 });
```

- derive: forecourt: none laid | generated: nothing | ramps: none | decks: road 20 3235,2905>2865,2905 flat 2 | curbs: L1 dep road 20, L0 arr road 20 | turnarounds: 0 | Terminal 1 open
- flags: 2b deck with 2 flat end(s) (no ramp) (road 35 m off; ramps 0); 3d ramp low through a roundabout (roundabout at 2865,2905 z 0.00)
- design check: The departures deck has no ramp at either end: it comes down along the road beneath it. A ramp needs the frontage road to run straight on about 140 m 
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 8 lots re-let as footfall shifted (Café → Shop, Conve

## G1 (S). A kerb-distance frontage with corner ramps and a car park beside the approach road: the ramp taper and lane lie on the car park

```js
R([2730, 5700], [2730, 2907], { lanes: 2 }); R([2730, 2907], [3370, 2907], { lanes: 2 }); R([3370, 2907], [3370, 5700], { lanes: 2 }); w.zones.push({ id: w.nextId++, type: 'parking', level: 0, x: 2735, y: 3140, w: 160, h: 80, tier: 0 });
```

- derive: forecourt: none laid | generated: nothing | ramps: down by a corner ramp, up by a corner ramp | decks: road 20 3362,3157>2738,3157 | curbs: L1 dep road 20, L0 arr road 20 | turnarounds: 0 | Terminal 1 open
- flags: 3b deck/ramp low over a car park (parking at 2738,3157 z 0.00)
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 7 lots re-let as footfall shifted (Café → Shop, Conve

## G2 (S). A tee 180 m off the face and a second road crossing the forecourt diagonally: a corner ramp taper lies across the second road at grade

```js
R([2790, 3050], [3310, 3050]); R([3100, 5700], [3100, 3050]); R([3300, 2980], [3020, 3220]);
```

- derive: forecourt: corner | generated: face 3269,2898>2831,2898; link 3304,2933>3304,3050; link 2796,2933>2796,3050; corner 3269,2898>3304,2933; corner 2831,2898>2796,2933 | ramps: down by a corner ramp, up by a corner ramp | decks: road 800044 3296,3020>2804,3020 | curbs: L1 dep road 800044, L0 arr road 800044 | turnarounds: 0 | Terminal 1 open
- flags: 3c ramp low across another drawn road (road 21 at 3294,2975 z 0.00)
- a day (seed 7): departing 2802, arriving 2803, missed 0, stranded 0, cars still on the way in after 90 min at day end 0 | 7 new tenants opened in a concourse (31 of 60 units) / Offer: Larkspur: more flights for a lower fee / Goal reached: Fly a full day / Concourse A: 7 lots re-let as footfall shifted (Café → Shop, Conve

## H (S). Ramps that are built but not driven

`node rampuse.mjs` (one day, seed 7; counted as scripts/forecourts.mjs's `byRamp` does, at `spawnCar` and `exitRoute`):

```
the sample as shipped | ramps up,down | to the deck by a ramp 844 of 1072 | from it by a ramp 195 of 1072
sample roads, no roundabouts or car park | ramps up,down | to the deck by a ramp 1403 of 1754 | from it by a ramp 356 of 1754
road through along the face (y 2900, x 2200..3900): slip ramps | ramps up,down | to the deck by a ramp 1391 of 1735 | from it by a ramp 347 of 1735
road through 110 m off (y 2980): forecourt, slip scheme | ramps up,down | to the deck by a ramp 1387 of 1756 | from it by a ramp 367 of 1756
drawn frontage turning away 100 m past each end: corner ramps | ramps down,up | to the deck by a ramp 1754 of 1754 | from it by a ramp 1422 of 1754
U 230 m off, legs 150 m past the ends | ramps down,up | to the deck by a ramp 364 of 1744 | from it by a ramp 1386 of 1744
one road ending in front of the middle (3050, 3060) | ramps down,up | to the deck by a ramp 1761 of 1761 | from it by a ramp 21 of 1761
kerb road 3 degrees off parallel (case C1) | ramps up,down | to the deck by a ramp 0 of 1748 | from it by a ramp 0 of 1748
```

On the sample as shipped 4 in 5 deck cars leave without the down ramp; on a U 230 m off, 4 in 5 arrive without the up ramp; on the kerb road 3 degrees off parallel (C1) nobody uses either slip ramp. forecourts.mjs only checks this on layouts with turnarounds.

## How often (fuzz.mjs 4000 1; 3,052 layouts kept, 948 set aside as generator noise)

- 368 closed with no road within reach (expected); 2,623 built a deck; 1,084 had both ramps and no flag.
- deck with no ramp at either end 925; one ramp only 514
- forecourt on the hall's end wall 416
- closed (no curb) with a joined-up road within 360 m of the hall 53
- forecourt road, turnaround or ramp under/through a Level 1 building 47 (all with a turned hall, or the small layout)
- deck that kinks 75-90 degrees at the hall's ends (road not parallel) 17
- deck end coming down into a drawn roundabout 69; ramp taper low across another drawn road 10; on a car park 1
- generated frontage road crossing a drawn road 83 (always an end-wall forecourt); corner or link crossing one 7

## Sweeps

sweeps.txt and sweeps2.txt (from `node sweep.mjs all` and `node sweep.mjs G2|H2|F2|F3|R|B2`) are character maps of the upright sample hall with one parameter on each axis:
`.` both ramps, `0` no ramp, `1` one ramp, `E`/`e` forecourt on the end wall (fewer than two ramps / two), `X` terminal closed, `!` a geometry flag, blank = the road cannot be placed.
Sweep A (one dead-end road ending at x, y) is the clearest picture of the dead-end classes A1-A5.

## Found sound

- derive never threw (4,000 fuzz layouts, about 25,000 sweep layouts).
- No NaN, zero-length or doubled-back deck points; no deck with fewer than two points.
- No link over 600 m; no two forecourt ways crossing each other; no two ramps or decks crossing; no ramp way left without a deck; no forecourt road through a car park or a ground-level building.
- 62 sim days (every case above, 32 fuzz layouts, 8 ramp-use layouts): 0 stranded and 0 missed on every open terminal; no car stuck on its way in at day end. End-wall forecourts (A5, B3, B4) do queue: the longest drive in is 26-34 min against 4-8 min elsewhere.
- Two-lane and four-lane roads give the same map in every sweep.
- One-way loops behave exactly as the same roads two-way.
- A U of roads 160-360 m off the face (the sample's own situation) has both ramps for any leg position except the 75-80 m band (B3).
- A kerb-distance frontage has both ramps when its legs turn away 0-150 m past the hall ends or it runs on 345 m or more (B2 is the gap between).
- Dead-end kerb frontages are run on to a turnaround as designed.
