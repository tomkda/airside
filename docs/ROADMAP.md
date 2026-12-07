# Airside: review and plan (after v0.97)

This replaces the "Next" line in CLAUDE.md as the working list. It was written from a review of the game as it plays, not from the code: screenshots of the plan at every level of detail and of the 3D model from near and far, a play-through from an empty site, a scripted player following the advisor for a fortnight, and a random-layout hunt for road and ramp failures.

Each item says what is wrong now, what it should become, and how we will know it is done. Items are in the order I propose to build them inside each track. The tracks run in parallel, one version at a time.

## Direction (the owner, at v1.10)

> "The more I play the more I think there should be a primary focus on the interior workings of the airport. The layouts should be cool and dynamic and adaptable. Let's make the roads and taxiways and runways simple. We can still have hotels and taxi hubs and bus stations and the like, but this should be about building the coolest airports."

This overrides the order of work below. What it means for the list:

- **The building is the game.** Track B (the building) and track C (combining) come first. A version should usually change what the inside of a terminal looks like, how it responds to what is happening in it, or how freely it can be shaped.
- **The airfield and the roads look after themselves.** No new mechanics there. Where the player has to line something up, draw something twice or learn a rule to get a gate, a kerb or a ramp, the rule goes and the thing lays itself. Tracks A (the approach) and D (the airfield) are now only for removing that kind of work, and for faults.
  - *v1.11:* stands come with the building (no building them one by one, no taxiway to line up), and a round hub standing by itself has gates all round.
  - *Next candidates:* a runway and its taxiway in one drag; a terminal's access road laid with the terminal; taxiway classes and widening hidden unless asked for; the forecourt's scheme chosen silently.
- *v1.12:* people sit in the seats that are drawn (gate lounges, cafés, restaurants, lounges).
- *v1.24:* roofs that move: a wave roof and a folded-plate roof as two more architectures. Next: the same roofs in the roof plan and the section; a canopy that sweeps over the forecourt; passengers on the towers' terraces.
- *v1.25:* a pass with no new feature: the wave and fold as one skin in true slopes, in the roof plan and the section; the great hall on the plan; tower floors that stay over their room, with people on the terraces and a deck open to all; rooms joined across hidden breaks in a band; money back for what is taken out; a browser check that clicks every interior control. Next: a canopy that sweeps over the forecourt; the brush by drag along the band; hours by kind of room; a passenger pinned and followed.
- *v1.26:* the departures kerb's roof as a swept canopy that rises to its edge and carries the wave or the fold out over the kerb, in the model and the section. Next: roofs for hubs and free-drawn buildings; the great hall's height used inside; the brush by drag; hours by kind; a passenger pinned and followed.
- *v1.27:* the moving roofs on the buildings that are not a bar: a hub's rings, pleated crown or dome round its lantern, and one wave or fold over a free-drawn or cut building's whole outline, courtyards and all; in the model, the roof plan and the section. Next: the great hall's height used inside (a mezzanine or gallery looking down); a roof that turns with each wing of a free building; the brush by drag; hours by kind; a passenger pinned and followed.
- *v1.38:* the number of banks along a hall set by the player, and an atrium in two sizes. Next: a bank dragged to its place; an opening shaped by grips; walks the player can shape.
- *v1.37:* a bank about every 110 m along a hall, each with its opening in an atrium, and the floor below seen through it in the model. Next: an opening the player shapes; banks the player can place; walks the player can shape.
- *v1.36:* an atrium: a check-in hall's floor opened round its middle escalator bank, railed, with claim seen below; queue tapes in the model. Next: an opening the player shapes, the floor below seen in the model; banks the player can place, and more of them in a long hall; walks the player can shape.
- *v1.35:* queues that stand in line: mazes in bays with tapes 1.5 m apart, a line each, joined at the shortest and kept. Next: banks the player can place, and more of them in a long hall; walks the player can shape; the maze walked from its way in.
- *v1.34:* escalator banks where a hall's levels join (two escalators, a stair, a lift), ridden one at a time, walls to walks and fit-out, in the plan, model and section. Next: queues that stand in line between the tapes; banks the player can place, and more of them in a long hall; walks the player can shape.
- *v1.33:* the walk drawn as its own floor in the plan and the model; a hall's equipment as walls (islands, lanes, carousels, booths), the stair's bay kept clear, turns eased into curves. Next: v1.34 escalators and lifts in that bay, drawn and ridden; then queues that stand in line between the tapes, and walks the player can shape.
- *v1.32:* circulation: rooms have walls and walks go round them; mouths that funnel where modules join, a cross-aisle to every gate lounge, waiting in your own lounge. Next (the owner, at v1.32: circulation apart from programmed space, natural from hall to security to concourse, curved, angled or funnelling as the geometry asks, with escalators and lifts): v1.33 the walk drawn as its own floor, with the halls' equipment as walls and walks that curve; v1.34 escalators and lifts at every change of level, drawn and ridden.
- *v1.31:* tree columns under a high roof, in the model, the plan and the section. Next: trees that follow the architecture (timber, steel, concrete), and under hubs.
- *v1.30:* a concourse of double height: the whole building raised on tall glazing, its roof, lanterns and lounge towers on the higher line. Next: the height used inside (a mezzanine over the lots looking into the walk, a square open through both storeys); a high nave over low wings.
- *v1.29:* a passenger pinned by a click and followed: a card with their journey as a timeline (every stop with its time, what is ahead, how it ended), a ring and the way ahead in the plan and the model, a view that goes with them. Next: a party pinned together and followed out to their car; a lot or a gate that lists who is in it.
- *v1.28:* the great hall's height used inside: a gallery along the wall away from the kerb, a café that looks down on check-in, used by passengers with time in hand between check-in and security; in the plan, the model and the section. Next: a gallery that leads on (a bridge to security at the upper level, a link to a hotel's bridge); a mezzanine that looks down into a square; a roof that turns with each wing of a free building; the brush by drag; hours by kind; a passenger pinned and followed.
- *v1.23:* a great hall: a double-height check-in hall with its roof swept over the kerb. Next: roofs that move (a wave, a folded plate), and passengers on the towers' terraces.
- *v1.22:* lounge towers: stacked lounges with terraces and a viewing deck (the owner's ask at v1.21: double-height spaces, lounge towers with outdoor decks and viewing spaces, and a more dynamic look from generated design elements). Next: a double-height great hall for check-in; roofs that move (a wave, a folded plate, a canopy that sweeps over the kerb); passengers on the terraces and the deck.
- *v1.21:* hover a passenger to read their journey. Next for it: pin one and follow them through the building.
- *v1.20:* the lantern in the section, and glazed with mullions in the model.
- *v1.19:* a square under a glazed lantern: the first tall space, and the first room that lifts its neighbours. Next for volume: the lantern in the section, a double-height check-in hall, a mezzanine that looks down into a square.
- *v1.18:* lots joined into one room from the panel (a seating hall, a garden in bays, a large restaurant). Still to come for the brush: a drag along the band, and more kinds of room.
- *v1.17:* say what a room is: a lot kept for food, shops or a lounge, or made open seating or a garden of the airport's own. The first form of the brush. Still to come for it: painting a stretch across several lots as one room, more kinds (a play area, a quiet room, an anchor store, an open square), and uses that follow the building when it is reshaped.
- *v1.16:* passengers want a seat at the gate, a restroom in reach and a meal, and satisfaction follows what they found. The first of three steps to the next level: **wants** (this), then **a brush for the floor** (paint a stretch of concourse as lounge, food court, garden, play area, quiet room or anchor store, and the bands re-plan round it), then **volume** (double-height halls, mezzanines, atria with roof lights, in the section and the model). Alongside: click a passenger to read their journey.
- *v1.15:* a terminal brings its access road from the highway: a first airport in two drags.
- *v1.14:* a runway brings its parallel taxiway and links: a first airport in three drags. Next for the airfield: the taxiway shown while the runway is dragged, and the access road laid with the terminal.
- *v1.13:* rooms follow the day: shutters down before the first flight and after the last, up one by one as passengers are due; a sign at each gate with its flight. Next for this: hours by kind of room (breakfast, lunch, a bar in the evening), and hours the sim obeys.
- **Dynamic, in this order:** people use what is drawn (seats, tables, queues, walkways); rooms change with the day (a lounge filling before its flight, a restaurant at lunch, shutters down at night); the layout answers the player's hand at once (drag a wall and the rooms re-plan under the cursor, which the game already does for gates and holdrooms and should do for everything).
- Landside facilities stay (hotel, ground transport, car parks) as things that plug in and combine, not as planning problems.

## What the review found

1. **The 3D model flickered.** Pavements lie centimetres apart in a model kilometres across. From any distance the runway broke into dashes and the ground strobed. *Fixed in v0.98.*
2. **The game opened on too much airport.** Fourteen gates, a 600 m concourse and two approach roads leave a new player nothing to do but watch. *v0.98 opens on a seven-gate field; the big sample stays as the test airport.*
3. **The highway is a line.** State Route 12 is one straight thin strip along the bottom edge, and a road joins it with two small kerb curves. It reads as a property line, not a highway. Nothing about the airport's approach looks designed.
4. **Interiors are a diagram, not a floor plan.** A concourse is a grey slab with seat rows drawn as ticks, a spine, and coloured rectangles for lots. Check-in and security are rows of bars. Nothing tells a lounge from a newsstand from a restaurant except a colour. In 3D, with the roof off, it is boxes on a floor.
5. **"Concourse" does two jobs.** It is the building, the circulation, the retail and the gate lounge all at once, and its width is a budget split by rule. The player cannot say "this stretch is a gate lounge, that one a food hall", and cannot see why a stretch got what it got.
6. **Things that combine mostly just touch.** Piers merge into one outline and get a junction space; that is the best of it. A hall against security against a concourse are three rectangles sharing walls. Landside buildings never combine with anything. A hotel by the terminal is a box near a box.
7. **Roads and ramps still fail in places.** The standing check covers 38 road layouts plus rows and facing halls, all drawn square to the grid from one sample. A hunt over 4,000 random layouts and 30,000 swept ones (every road one a player could draw) found that only about four in ten layouts with a deck have both its ramps. Nothing crashed and nobody was stranded; the failures are missing ramps, a forecourt on the wrong wall, and terminals left closed with a road in reach. The cases, with coordinates, are in `docs/ramp-cases.md`. In order of how often a player would meet them:
   1. *(Fixed in v0.99.)* **A dead-end approach road gets no ramp or one.** A road that stops 120 m in front of the hall, off its centreline: a deck with no ramp at either end. Both ramps appear only when the road ends 280 m or more out or within 75 m of the hall's middle, which is the one pocket the check tested.
   2. **A U of roads close to the hall gets no ramp:** 60 to 150 m off the face, or a kerb-distance frontage whose legs turn away 165 to 330 m past the hall's ends (the gap between the corner ramp's range and the slip ramp's), or almost any curved road within 200 m.
   3. *(Mostly fixed in v0.99: 109 in a thousand layouts down to 25.)* **The forecourt is laid on the 60 m end wall, not the 340 m face,** when one road runs up beside the hall, and when the sample's own Terminal Drive is moved 35 m further out (the sample sits exactly on the 360 m limit).
   4. *(Fixed in v0.99 for a road in front; a road drawn right up to the door is still open.)* **A terminal stays closed with a road well inside reach:** a road straight up the middle ending 300 m out, or drawn right up to the door, or a curve that dips to 25 m off the face.
   5. **A road a few degrees off parallel:** the deck is laid parallel to the face and jogs sideways at each end, and at 3 degrees no car uses either ramp.
   6. **Built ramps that traffic does not use:** on the sample only 195 of 1,072 deck cars leave by the down ramp.
   7. **A turned hall can lay its forecourt under its own concourse.**
   8. Rarer: a deck end coming down into a roundabout, a ramp taper across a second road, a ramp on a car park.
8. **Growth runs out of advice.** The advisor fixes faults and, since v0.97, proposes access facilities. After that it has nothing to say, and demand is the same on day one as on day one hundred because it comes from the region, not from what the airport offers.
9. **Money does not bind.** A terminal costs $217M and earns about $200k a day. Nothing can be borrowed, nothing takes time to build, and the only real constraint is the opening budget.
10. **The model has no place.** The board is flat sand with a lake outline and a grid of town blocks. No terrain, no water surface, no fields or woods with edges, no approach lights, no town that looks like one.

## Principles

- **A drawing first.** Every view should read as an architect's drawing of a real airport: a site plan, a floor plan with furniture, a section, a model. If a thing would be drawn on a real plan, draw it; if not, leave it out.
- **Procedural and live.** Nothing is placed by hand that the plan can decide. Everything re-plans under the cursor.
- **Combining is the game.** Two things put together should make a third thing, with a name, a look and a use.
- **Real numbers.** ACRP, IATA, FAA and AASHTO where they exist, cited at the constant.
- **Checked from nothing.** Each feature gets a check that starts from an empty site or a random layout, not only from the sample.

## Track A: the approach (highway, interchanges, roads, ramps)

- **A1. A real highway.** *(v1.00: the alignment, six divided lanes and the median, in plan and 3D. Still to do: sign gantries, barriers and lighting in 3D, an overpass where a road crosses.)* Six lanes, divided, with shoulders and a planted median, on a gentle S-curve across the site from the town to the far edge, not along the boundary. Lane lines, edge lines, signs gantries at interchanges. In 3D: barriers, lighting masts, an overpass where a drawn road crosses it. *Done when the highway reads as a highway at every zoom and nothing in the sim assumes it is a straight line at one y.*
- **A2. Interchanges that lay themselves.** *(v1.01: the trumpet, in the road network, with one-way carriageways; cars drive it. Still to do: the diamond for a road that crosses, a shared interchange for two roads close together, the partial and full cloverleaf, tapers and gores on the ramps, signs.)* A road brought to the highway makes an interchange chosen by what meets: a **trumpet** for a road that ends there, a **diamond** for a road that crosses, a **partial cloverleaf** where a four-lane road crosses and there is room, a full **cloverleaf** for two four-lane roads. Ramps are one-way with tapers and gores, as the deck ramps are. Cars use them: no left turn across the highway. *Done when a check draws each case from an empty site, every car enters and leaves by a ramp, and none crosses the median.*
- **A0. A random-layout check in the suite.** The hunt's generator and flags become `scripts/rampfuzz.mjs`: a fixed set of seeds, every road placeable, and a count of layouts with a road in reach and a deck end without a ramp. It starts as a number to drive down and ends as a check that must stay at zero.
- **A3. One ramp builder.** Deck ramps (corner, loop, trumpet, slip, turn-over) and interchange ramps are the same object: a one-way lane that leaves a road by a taper, changes level, and joins another. Today there are five generators with five sets of refusals. One generator with one clearance test removes most of the cases where a ramp is refused for a reason the player cannot see. *Done when the forecourt check passes unchanged on the new builder and the random hunt finds no layout with a road in reach and no ramp.*
- **A4. Say why not.** Where no ramp fits, mark the place on the plan and say what is in the way ("the car park is 12 m too close", "this road ends 40 m short"), with the one edit that would fix it.
- **A5. Rows on curves, and bent or turned halls** sharing a deck (the gap left by v0.91 and v0.95).
- **A6. A deck set apart from the ground road** along the face, so arrivals and departures kerbs can differ in length.
- **A7. Road furniture in plan and 3D:** signs, kerb islands, bus bays, taxi ranks drawn as such, crossings with signals.

*(v1.09: roundabouts at the hall's corners: the frontage runs on through them and the ramp passes over the ring. Per 1,000: no ramp 31 to 19, low through a roundabout 21 to 2, clean 609 to 624. Left: turned halls with feeders at an angle (about 10), curved roads that swing away, a face or link road across a drawn road.)*

*(v1.08: the hunt re-run. Per 1,000 layouts: decks with no ramp 69 to 31, clean 553 to 609. Gone: a U of roads with legs 160 to 330 m out; a frontage road stopping short of the hall's ends; a road 45 to 58 m off. Still open: a deck with both ramps at one end and a turning head at the other is counted as a fault by the hunt but works (about 100); ramps low through a roundabout (21); a face or link road laid across a drawn road (31); turned halls.)*

## Track B: the building (concourse, gate area, interiors)

- **B1. Rooms, not bands.** Split what "concourse" means. The **building** is the shell. Inside it the plan makes **rooms**: gate lounges (one per gate or shared between a pair), the **concourse** proper (the walk), **retail**, **food hall**, **lounge**, **restroom core**, **service core**. Each room is a shape with a name, an area, a capacity and a use the sim reads. The inspector lists them; the plan labels them. *Done when every square metre of a pier belongs to a named room and the budget table is a room schedule.*
- **B0. Drawn as a plan.** *(v1.03: column grid and floor joints, glazed walls, shopfronts, stock rooms and kitchens, chairs, seat-by-seat beam seating, restroom cores with fittings, moving walkways, things in the walk. v1.04: lots of different frontage along a band. Still to do: lots of different depth and set-back fronts, corner units, the halls. v1.07: columns, cores, walkways and the things in the walk in 3D.)*
- **B2. Gate lounges drawn as gate lounges.** *(v1.02 in the plan: seat blocks, podium, boarding lane, charging bar. Still to do: shared lounges, wide-body lounges visibly larger, seats that fill with the flight.)* Seat blocks in real arrangements (back-to-back rows, clusters round power tables, a standing rail by the window), a podium and boarding lane at the door, a queue line that fills at boarding, a wide-body lounge that is visibly larger. Sized by ACRP as now; shared lounges where two gates' departures do not overlap. Seats fill and empty with the flight.
- **B3. Shops that look like shops.** *(v1.02 in the plan: nine formats, each its own room. Still to do: tables that spill onto the walk, a bookshop and other named sub-formats.)* Each tenant format gets a floor plan generated from its lot: a newsstand has gondolas and a till by the opening; a bookshop, shelves along the walls; a café, a counter and loose tables that spill onto the walk; a restaurant, a bar, booths along the back and a kitchen block; a flagship store, an open front with islands; a lounge, a reception, armchair groups and a buffet; duty free, a winding path between islands. Shopfronts open onto the walk, with a sign band. Lots re-plan as they are re-let.
- **B4. A walk with character.** The concourse walk gets what real ones have: moving walkways drawn as such with their balustrades, planters, flight-information totems at decision points, art at junction halls, daylight (roof-light shadows on the floor in plan; real roof lights in 3D), a change of floor finish at each room.
- **B5. The halls.** Check-in: island counters with belts behind, kiosks in a field in front, bag drop, queue ropes that lengthen with the queue. Security: lanes with their divest tables, scanners, recompose benches and a visible queue maze that the queue actually stands in. Claim: carousels with their feed belts through the wall, trolley bays, a meeters' hall with barriers. Each already has a frame; this is furniture, finishes and labels. *(v1.05: the equipment drawn as equipment in the plan. Still to do: what stands round a hall's edges, and the same in 3D.)*
- **B6. The 3D interior.** *(v1.02: lots and gate lounges furnished with the roof off. Still to do: the halls, floor finishes for the walk, lit rooms behind the glass at night.)* With the roof off, the same rooms in model form: partitions to door height, furniture as small blocks, floor finishes as colour fields, people where they are. With the roof on at night, the glass shows the rooms lit.
- **B7. Program dials.** For a pier: share of walk, retail, food, lounge; lounge per gate or shared; walkways on or off. The plan follows the dial and says what it cost in seats or rent.
- **B8. Mezzanines and levels inside a pier:** lounges over the walk, an arrivals corridor under it for international piers.

## Track C: combining

- **C1. A terminal is one building.** Hall, security and concourse join the shell (the stated plan since v0.23): one outline, one roof, one name, with the junction spaces between them made into rooms: a **departures hall** where security opens into the pier, a **meeters' hall** under it.
- **C2. Things that make things.** *(v1.10: the frame (combine.ts) and two pairs: a ground transport centre and a hotel link. Still to do: the garage bridge, a connector between pier ends, the atrium, the terrace; people walking the link; the advisor proposing them.)* A table of pairs, each producing a third: hotel + terminal within 60 m gives a **link bridge and lobby**; car park + terminal gives a **covered walk** or, with decks, a **garage bridge at deck level**; bus station + rideshare + rental side by side merge into a **ground transport centre** with one canopy and one kerb; two piers' ends within reach offer a **connector**; a people-mover station inside a hall becomes an **atrium**; a food court beside a courtyard gets a **terrace**. Each has a look in plan and 3D and a small effect in the sim.
- **C3. Landside buildings in the shell language:** canopies, colonnades and courtyards from the same rounding and junction rules as piers.
- **C4. One Building tool** in place of nine, once C1 is in: draw a shape, say what it is, or let its neighbours say.

## Track D: the airfield

- **D1. Hold short.** Aircraft hold at a runway they must cross (a known gap), with stop bars drawn.
- **D2. A holding bay and a de-icing pad** as one-click advice, as the parallel and rapid exits are.
- **D3. Apron life in plan and 3D:** stand markings with lead-in lines and stop positions by aircraft type, service roads behind the stands, ground equipment parked in marked bays, tugs that carry the bags the bag room sends, fuel and catering visits.
- **D4. Approach and runway lighting** in 3D by night; wind sock; glide path.
- **D5. Angled exits for both landing directions.**

## Track E: the game

- **E1. Demand you build.** *(v1.06: a young airport starts at 45% of the region's demand and earns 5% a good day. Still to do: routes by airline and destination, negotiated; a regional ceiling that grows.)* The region sets a ceiling; the airport's share of it grows with routes, and routes come from stands, runway length, service and fees. A seven-gate field starts with a handful of flights and earns its way up. Airline negotiations (which exist as offers) become the lever.
- **E2. Advice all the way up.** After access: international (passport control laid out in a click), a second concourse, larger aircraft (the runway and taxiway works as one priced package), a second terminal. The scripted player should reach four stars without a human.
- **E3. Money and time.** Costs and returns rescaled so that a building pays back in a sensible number of weeks; bonds against revenue; construction that takes days and shows as a site (hoarding in plan, scaffold and crane in 3D); sandbox stays instant.
- **E4. Scenario sites:** a coastal strip, a valley, a constrained city edge, each with terrain and a brief.
- **E5. Days with events:** weather that closes stands, a diverted wide-body, a strike, a holiday peak.

## Track F: the model and the drawing

- **F1. Terrain and place.** Gentle contours on the board cut as model layers, the lake as a recessed water sheet, fields and woodland blocks with hedged edges, the town as streets and roofs, the highway running through it all.
- **F2. Light.** Soft shadows by time of day, a proper night (apron floodlight pools, lit glass, car headlights, runway lights), dawn and dusk tints.
- **F3. Plan sheet furniture.** A title block, key plan, legend that follows what is on screen, dimension strings on a selected building, grid references.
- **F4. Drawings out.** Export the site plan, a floor plan and the section as a sheet (PNG and SVG).
- **F5. Performance.** The 3D model rebuilds whole on every edit; rebuild by part.

## Order

Already in v0.98: the flicker, the starter airport. In v0.99: the fallback forecourt (cases 1, 3 and 4 of the ramp hunt). Still open from the hunt, per thousand layouts: 69 decks with no ramp at either end (a U of roads close to the hall, a frontage whose legs turn away 165 to 330 m out, curved roads within 200 m), 122 with a ramp pair at one end only, a road a few degrees off parallel, ramps traffic does not use, turned halls.

Next, in this order:

1. **A3 + A4** one ramp builder, and saying why not, driven case by case from `docs/ramp-cases.md` (the owner's first complaint, and the hunt shows it is the common case, not the rare one).
2. **A1 + A2** the highway and its interchanges (the approach is the first thing seen).
3. **B1 + B2 + B3** rooms, gate lounges and shop plans (the largest visual change inside).
4. **B4 + B5 + B6** the walk, the halls, the 3D interior.
5. **C1 + C2** one building, and things that make things.
6. **E1 + E2** demand you build and advice all the way up.
7. **F1 + F2** terrain and light.

D and the rest of E and F are filled in between as they unblock or decorate the above.
