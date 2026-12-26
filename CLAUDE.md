# Mars 1

Turn-based Mars colony strategy game, by Toshi Isogai. TypeScript + three.js,
built into one self-contained file, `dist/index.html` (not in git). See README.md.
GPL v3 or later, like Orbits: start each new source file with the same notice.

## Commands

- `npm run build`: type check, then bundle. `npm run serve`: http://localhost:8766/
- `npm test`: rule checks in Node, `test.ts` and twelve whole games (`games.ts`) side by side (about a minute).
- `npm run balance [games] [easy|normal|hard]`: a rule-following bot plays whole
  games. Add `-- --trace` to print one. Run the three levels in parallel.
- `node tools/sweep.mjs LEVEL 0-20 ['{"now":{},"x":{"prices":1.3}}']`: win rates, four games at a time, also with other
  settings of `DIFFICULTY`. Use 20 games or more: five say little.
- `npm run play-test [-- FOLDER]`: plays the built game in headless Chromium with
  real clicks, checks the music signal, saves screenshots in FOLDER. Needs
  Playwright, which is not a dependency (set `NODE_PATH` to where it is). About 1 minute.
- `node tools/run.mjs tools/savegame.ts TURN`: prints a bot's save; put it in
  localStorage `mars1.save` to look at a grown colony.
- In the browser console, `mars.ui.g` is the game; `mars.scene.setDay(0.13)` sets the
  time of day (0.8 is night).

## Layout

- `src/sim/`: all rules. No DOM and no three.js, so Node can run it. The state is one
  plain JSON object (`Game`), including the random number state: a save replays exactly.
  - `data.ts`: every number for buildings, technology, cargo, difficulty. Balance here.
  - `economy.ts`: a month at today's pace, worked out without changing anything. Both the
    screen and `nextDay()` use it, so they must never be split.
  - `turn.ts`: `nextDay()`, milestones, win and loss; `endTurn()` is a whole month, for tests. `actions.ts`: what the player can
    do; each `can...()` returns '' or the reason why not.
  - `trouble.ts`: choices on ships in flight. `events.ts`: choices on Mars. Every event needs one option without `can`.
  - `orbits.ts`: Kepler positions. Turn 0 is February 2036. The cheapest flights
    leave when Mars is about 44 degrees ahead of Earth.
- `src/gfx/`: `terrain.ts` (ground, hex <-> world, picking), `models.ts` (buildings from
  merged primitives, shared materials in `MAT`), `scene.ts` (camera, light, storm, ships).
- `src/audio/music.ts`: generated music (moods calm, tense, hope) and sound effects.
- `src/ui/ui.ts`: all panels, redrawn as HTML from the state; buttons carry `data-do`.

The version number is `version` in `package.json`; the build puts it in the bottom right
corner of the page. Bump it on each release (and in `package-lock.json`).

## Design decisions

- The user wants: strategy, some graphics, background music, colonizing Mars.
- Goal: 100 people, self-sufficient for 6 months in a row (a storm pauses the count).
- Flights (0.2.0, `src/sim/transfer.ts`): planar Lambert transfer (Mars' 1.85 deg tilt
  ignored) from the chosen month and flight time; ship price is fixed, cargo comes from the
  burn (leave LEO + half of the Mars arrival speed over 2.5 km/s) with made-up ship
  constants SPEED/DRY/FULL, tuned for 50-55 t at best and ~25 t for a 6 month flight.
  Slow flights carry about the same in every window; 6 month ones differ a lot (4 t in 2041,
  53 t in 2050, real: Mars near perihelion). The Earth panel's table shows it.
  Between windows the cargo is 0, so nothing can be sent then, on purpose. `windowOpen` =
  best cargo >= 40 t (2-3 months). Ships can be booked ahead (paid at once, full refund
  until they leave). Landing health = 100 - 3 per month of flight.
- People (0.2.0, `src/sim/people.ts`): `g.crew` is the truth, `g.people` its length; change
  them only with add()/lose(). Jobs are not stored: `economy()` hands them out (sent by hand,
  then own field, then the rest). Work 0.9 outside the field, 1.1/1.2/1.3 by rank; 18 and 48
  months in the field to rank up. Engineers cut breakdowns by up to 40%. Names are made up
  from lists; use no gendered pronouns for them.
- Trouble on the way (0.3.0, `src/sim/trouble.ts`): at most one per ship, 7% a month per ship
  (counting up to 3 ships) x difficulty; Ares 2 has none. It replaced a hidden 10% chance of
  landing late. `course` is real: the ship leaves 40-90 m/s off, `steer()` gives the burn to
  Mars on time or in the cheapest other month (sometimes earlier), about 25 t of fuel per
  km/s; waiting makes it dearer. The other five are made up. Every trouble has a free way
  out; a doctor or engineer aboard solves illness or bad air. Spare fuel (`ship.spare`, 1 M
  and 1 t each) also prevents a hard landing without a pad, and becomes 2 oxygen per tonne.
  A corrected ship keeps its real path in `ship.legs`; `g.choice.ship` marks these choices,
  and `current(g)` in `events.ts` gives any open choice ready to show.
- Guide (0.4.0, `src/sim/guide.ts`): `g.guide` = index into STEPS, absent when off. Steps are
  done by really doing them (`done(g)`), by closing the panel they ask to open, or by "Got
  it". The step order is what the starting stores can pay for on every difficulty; a test
  follows it literally on 36 starts (nobody dies, ends by month 8), so run it after any
  balance change. Offered on the title screen until finished or ended once
  (`mars1.prefs.guided`), and in the menu. The UI marks the button with `.point`.
- Saves: `version` 6. `migrate()` refuses anything older: the user said (0.8.0) that old colonies need
  not be kept at this early stage. Raise the version when the state changes shape.
- Real time (0.13.0, the user wanted an RTS: slow, normal, fast, extra fast or pause, and to choose what
  to build while paused with nothing happening until time starts):
  - A step is one day, `g.day` 0 to 29; `g.turn` is still the month. All rates, prices and chances stay per
    month, and `nextDay()` applies a thirtieth. Ships, experience, history and the goal streak go by whole
    months. `clock(g)` is the time in months with its fraction.
  - `economy(g)` counts the stores 30 times as full, so that a day is limited by what is there that day.
  - `ui.tick(dt)` runs the clock (`SPEEDS`). Time waits (`held()`) behind panels
    and questions. `scene.pace` slows or stops the map with it. A colony always opens paused.
  - `alarm()` pauses for important news, the same news once in three months (menu setting, on at first).
  - `draw()` patches the page (`src/ui/patch.ts`) and never replaces it, or clicks would get lost while
    time runs. While running, the screen is brought up to date about three times a second.
- Robots (0.12.0, the user's rules): only robots build (`ROBOT_WORK` each a month), and only as many as
  people without a job can supervise (`LEADS`: anyone 2, builders 4/6/8, +2 with `robots`). 4 at the
  start, more from Earth (cargo `robot`) or, late on purpose, the `robofab`. `economy()` hands them out:
  `sites` (robots per building site) and `bosses`. One person is kept free for it while something is
  being built, except from life support. Old saves get robots in `migrate()`.
- Physical delays (0.15.0, the user's rules, `src/sim/robots.ts`): the step is now an hour, `nextHour()`; `dayEnds()`
  does everything that is not robots. Slow is 1 second an hour, normal 1/4, fast 1/16, extra fast 1/64 (0.18.0, the user
  found the 0.15.0 speeds, one step slower each, too slow). Since 0.19.0 a bar sets it (the user's wish), also in between:
  `ui.speed` is 0 (pause) or 1 to 4 with fractions, `secsOf()` the seconds an hour. Never use it as an index.
  - `g.bots[i]`: at a building, or `gone` of `far` hours on the way `to` another, with a `load`. `WALK` tiles an hour,
    `CARRY` cubes of `CUBE` units. A trip is never broken off. `assign()` shares robots out along the queue.
  - Building pays at once, but `b.need` lies in the stores (`lying()`) until fetched, then `b.got` at the site. Work
    starts when `materials().ready`, and only robots standing there count.
  - `goods()` in `scene.ts` draws the cubes; colours are `GOODS`
    in `looks.ts` and `--kind` in the CSS, keep them alike. `ROBOT_WORK` 2.5 is about the pace before 0.12.0.
- Idle robots (0.18.0): measured, they stood still mostly for want of supervisors (7 to 18% of the time), rarely because sites
  were full (2%, which the user accepts). So robots beyond `led` now work too, at `ALONE` (half) speed, as long as anyone can
  supervise; `economy().force` is the work per site in supervised robots. Speed goes with the number of robots and supervisor.
- Status (0.18.0): People and robots panel. `botStatus()` says what each robot does. `person.dh`/`dm` are differences from
  `g.health`/`g.morale`, which stay the averages (`settle()`); `feelings()` gives the reasons; `lose()` takes the weakest.
- Building queue (0.14.0): `b.line` is the place in line while `b.todo > 0`; read it through `queue(g)`, change it
  with `moveInLine()`. New sites and extensions join the end; a room waits for its dome whatever its place.
  Screen: `queueList()` in the side panel (drag, or arrow keys on the grip) and "Build this first" on the card.
  Bars over the sites: `progress()` in `scene.ts`, sprites of fixed screen size.
- More physical delays (0.16.0, the user's rules; supervisors deliberately need NOT be there first, they only help):
  - What lies outside is in `out` of a building (mine, workshop, pad) or a `g.heaps` entry (a ship without a pad, a building
    taken down). It counts only once it is in a store. `HAULED` goods only; water, air and food go by pipe, except a ship's cargo.
    `economy().delta` still includes what goes to the yards (`yards`); a yard of `YARD` full stops its building.
  - `assign()`: repairs first (`b.fix` is the part on its way, `FIXING` hours), then a quarter of the robots plus all idle ones fetch.
  - `BATTERY` hours of work, `CHARGE` to fill, at a store. Keep it long: at 60 hours half the robots were always charging.
  - `vigour()` is less at night and in dust; `AVERAGE` puts the mean back at `ROBOT_WORK`. `WATCH`: a supervisor on site, by skill.
  - Roads are one building with a `path`, no materials, drawn by `roads()` in `scene.ts`. A new building takes over their tiles.
    `stepCost()` 1 road, 2 plain, 3 rough.
  - `demolish()` sets `down`; it is work like building, `keep()` stops it. `finish()` of a `down` building removes it.
  - Steady speed (0.18.1, the user's rule: keep the speed and follow the real path length). `src/sim/ways.ts` holds the one
    network of tile corners, airlocks and passages that both the rules and the drawing use (`ways(g)`, new whenever `layout(g)` is).
    A trip starts at `spot`, goes along `way` ([x, z, hours]) to a free `next` stand (`claim()`), and `far` is the length of
    that way over the speed, so the far side of the lander really is further. Do not time a trip any other way. `walk()`/
    `away()` (nearest corners) are only estimates for choosing. `astray()` re-routes when something is built on the way.
  - The map replays the last hour: `lastHour()` is each trip's track with moments 0 to 1, `Walkers.part` the moment. Never
    guess ahead of the rules in `follow()`. Tracks are not saved. A dome's airlock direction is (`b.door`), so that it stays put.
  - Newcomers have a `trip` with `arriving` and cannot work until they are home. Without robots people carry by hand.
  - The sun follows `scene.hour` at slow speed; faster it stands still, or it would flicker. A new game starts at 8:00.
- `src/gfx/walkers.ts` draws people and robots as instanced meshes. They walk on the network of `src/sim/ways.ts`;
  domes are zones joined by airlocks and passages. Trips are only replayed (`follow()`), idle strolls are made up here. Suits outside, coloured shirts by skill inside.
- `src/ui/faces.ts` draws a portrait (SVG) from a person's id and skill, so nothing is saved for it. Skin and
  shirt come from `src/gfx/looks.ts`, shared with the walkers. Each layer is drawn flat, then again
  filled with light and shadow (`lit()`); a shape that overlaps itself must be one path, or it shows through. No beards or the like: the game does not
  say who is a man or a woman.
- "Harsh should be harsh" (the user): do not tune so that the bot wins there. Calm, Standard and the
  guide (test) must work.
- Events and research (0.11.0): `tech` on an event means it only comes to those who know it, `tech` on
  an option that only they can choose it (shown locked to others). Give every event an option with
  neither `can` nor `tech`. The least seen events come first (`g.seen`), so new knowledge soon shows.
- Ships landing together (1.0.1, the user saw two rockets on one spot): one ship to a pad per landing, the others at `landingSpot(g, pad)`,
  the nearest open plain, with the same extra cargo and safety as on the pad.
- Domes (1.0.0, the user wanted them more futuristic, with a metallic gray frame): a thin honeycomb (the dual of a split icosahedron),
  six ribs up to a ring, `steel` metal and cyan `neon` rings, brighter at night. `steel` mirrors `skyline()`; without it metal looks black.
  The glass (`bubble`) has its own bit of shader: blue at the edge, clear in the middle, so that one can see inside.
- `docs/` holds the snapshots of `README.md`. Take new ones when the look changes.
- Leisure (0.20.0, the user wanted entertainment for morale): group 'Leisure' = `park`, `cafe`, `pool`, `gym`, `cinema`. All feed
  `economy().morale`; `economy().fun` lists the different kinds that run and `FUN` adds to the morale target, so variety pays.
  `MENU`: a restaurant does better with more crops. None is needed to survive.
- Building colours (0.20.0, the user could not tell them apart, then found the first ones too bright): `PAINT` in `models.ts` swaps the
  materials of a model per type, `soft()` calms them. They match the goods: ice mine blue, machine shop yellow, electronics purple.
  Give a new kind of building a colour no other has.
- Robots see a building through (0.20.0, the user saw them leave at "100%"): those at work stay (`there()` in `assign()`), go on past an
  empty battery within `STAY` hours of the end, fill up at a store below `TOP_UP`, and nobody sets off who would come too late.
  Progress is rounded down, so 100% is never shown before it is done.
- Dome sizes are named one step up (0.18.0): level 0 is "Small", 1 "Medium", up to 3 "Extra large", 4 "Huge". Always
  use `sizeWord(type, level)`. The free one is level 0. The smallest dome is level 0 (only domes have one), so never test a size with `||`.
- Research tree (0.10.0, the user wanted categories, a tree, needs across them, pictures, and
  research before larger facilities such as air domes):
  - `TECHS` in `data.ts`: `field` (lane), `tier` (column), `row` (0 or 1); needs always come from lower
    tiers. `techsFor(type, size)` is all a building needs: large ones the technology of their field,
    huge ones `modular` too, domes `domes`, `domes2`, `domes3`. Levels 0 and 1 need none (0.11.0).
  - Small and medium facilities need none (but for their own `tech`), as the first months do.
  - `src/ui/tree.ts` draws it. `scene.techPictures()` makes the pictures from the models, once, when
    the tree is first opened. Clicking an open technology studies it, a locked one shows the way.
  - `PLAN` in `bot.ts` is the bot's order. Add new technologies there too.
- Save slots (0.9.0, `src/ui/saves.ts`): six colonies in localStorage, `mars1.save` (slot 1, the old
  name) and `mars1.save2` to `6`. A colony gets the first free slot when it lands and saves itself
  there; "Save a copy" fills another. Nothing is ever overwritten: with all in use the player must
  delete one. A lost colony gives up its slot.
- Small tiles (0.8.0, the user found it odd that all facilities were the same size): a tile is 1 unit
  (`S`), RADIUS 24, 1801 tiles, on the same land as before.
  - `b.level` is the size, 1 small to 4 huge; medium = the numbers in BUILDINGS. `TILES` says how many
    tiles each size covers, `footprint()` which ones (lists nest, so growing keeps the old tiles),
    `b.turn` 0 to 5 turns them. hub and pad have one size, which counts as medium.
  - Ask `buildingAt`, `domeOver`, `tilesOf`, `layout(g)` who stands where. `layout` is cached: call
    `touch(g)` after changing a building's place, size or number.
  - `fit(g, type, q, r, size, turn?)` is the one place that decides if something can stand. Without a
    turn it picks the best one, for mines the best yield.
  - Growing: `b.next` is where the bigger one will stand; its tiles are taken from the start.
  - Ice and ore mines need ONE tile with ice or ore (the user's rule); output x the `share` of tiles.
  - Small ones cost about .55, make .5, need a whole crew, and break half as often. Without that
    last rule their repairs ate the electrical parts and the bot lost more Harsh games.
  - The guide asks for medium ones (`STEP_SIZE`), as ten people need them.
  - Balance then: Calm 12 of 12 won (median 108), Standard 12 of 12 (108), Harsh 31 of 36.
- Air domes (0.6.0, the user wanted homes and some facilities inside domes, not each
  standing alone, and approved the look from pictures):
  - A `dome` building sits on the middle tile and covers a round patch (`within`, `domeOver`,
    `indoors` in `state.ts`). `indoor: true` types stand only inside; `green` either way (an
    open field inside, x FIELD); everything else outside.
  - Sizes (0.7.0): a dome's `level` is its size, 1 to 4 = 18, 54, 108, 186 free tiles (`DOMES`), so
    "Enlarge" is an upgrade (`upgradeCost`). `domeSize()` includes growth under way, and the
    ground it will take is kept free. `domeWall(size)` is the wall's radius in tile steps.
  - `domeGround`: no mountain; craters and lava tubes get filled in. A landing site needs 10
    places for a small dome within reach.
  - Airlocks and passages are for show: `plan()` in `scene.ts` places them from the buildings
    and hands the terrain its level places. A passage needs a clear strip between two domes.
  - `g.kits` = free domes (one at the start). What is inside waits until the dome is up.
  - Broken or without power, a dome loses LEAK oxygen a month from the stores, after everyone
    has breathed. Dome 2 power and habitat 1: with 3 and 2 the ore mines went dark early and
    colonies got stuck without metals. `advice.ts` explains the way out of that trap.
  - Guide order: solar, ice, mine, electro, dome, habitat, green. Homes are then ready about a
    month after Ares 2; homes before the oxygen plant ran Harsh out of air.
  - Drawing: `terrain.setFloors()` levels the ground around each dome; use `groundAt()`, not
    `heightAt()`, for anything standing on it. `INSIDE` in `models.ts` has the indoor models.
- Balance with 0.7.0 (bigger map, sizes), 12 each: Calm 12 (86), Standard 12 (108), Harsh 12 (133).
- Balance with 0.6.0, same runs: Calm 24 (month 85), Standard 24 (108), Harsh 24 (133).
- Variety (0.5.0, the user found food and parts too simple):
  - Crops (`CROPS` in `data.ts`): one food store, but each greenhouse grows `b.crop` (absent =
    potato, the old numbers). Always read a building's inputs and outputs with `recipe(b)`,
    not `BUILDINGS`. A change costs `SOW` months without harvest (`b.grow`), free while
    unbuilt or when undone the same month (`b.before`). `e.variety` = crops with at least 8%
    of the harvest; `VARIETY` turns that into morale, with no penalty before month 15. The
    fungus event hits one crop everywhere, so a mix is safer.
  - Parts: stocks `mech` and `elec`. Breakdowns pick `b.fault` weighted by the building's own
    cost. Shops: `shop` (Machining) and `fab` (Electronics, needs Machining); the goal needs both.
  - Wind turbine: 5 power, 2-2.5 times that in a storm.
- Parts come only from Earth until Machining and Electronics: that is the dependence to escape.
- Balance with 0.20.0 (leisure, robots finish the job, same seeds): Calm 8 of 10, Standard 22 of 30, Harsh 1 of 30. Not retuned.
- Balance with 0.18.1 (real path lengths, same seeds as below): Calm 9 of 10, Standard 18 of 30, Harsh 1 of 30.
- Balance with 0.18.0, 30 games each on seeds 20 to 49 (Calm 10): Calm won 9, Standard 20 of 30, Harsh 2 of 30 (5 of 20 on seeds
  0 to 19 with `funds` 0.85). The user chose to leave Harsh as it is for now. Keep every setting of Harsh equal to or worse
  than Standard's. A won colony has about 100 buildings.
- Balance goal (0.17.0, the user's): the bot wins 5 of 5 on Calm, 3 of 5 on Standard, 1 of 5 on Harsh. Measured with 0.17.0: Calm 10 of 10,
  Standard 28 of 50, Harsh 12 of 50 (30 of each 50 on seeds not used for tuning). `load` and `prices` are factors per level:
  always go through `loadOf()`, `priceOf()` and `shipCost()`. `prices` against `funds` decides nearly everything, with a sharp
  edge: Standard goes from 9 to 3 wins in 10 between `funds` 0.93 and 0.90, as the bot then lands 14 people it cannot feed around
  month 26. `load` and `stores` hardly matter to it. `trouble` also changes storms, which the user wants as they are.
- Balance with 0.5.0, same runs: Calm 24 (month 84), Standard 24 (107), Harsh 24 (133).
- Ares 2 (6 people) always lands in month 6, to give the opening a deadline.
- Life support is staffed and powered first (`priority` in `data.ts`).
- Balance with 0.3.0, same runs: Calm 24 (month 85), Standard 24 (87), Harsh 23 (117).
- Balance with 0.2.0, same runs: Calm won 24 (month 85), Standard 24 (95), Harsh 23 (110).
- Balance when 0.1.0 was made (24 bot games per level): Calm won 24, median month 83;
  Standard won 24, month 97; Harsh won 21, month 119. Doing nothing loses by month 15.

## Ideas not done yet

A 3D view of a flight, more events,
a second colony, touch camera hints.
