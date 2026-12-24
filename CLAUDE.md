# Mars 1

Turn-based Mars colony strategy game, by Toshi Isogai. TypeScript + three.js,
built into one self-contained file, `dist/index.html` (not in git). See README.md.
GPL v3 or later, like Orbits: start each new source file with the same notice.

## Commands

- `npm run build`: type check, then bundle. `npm run serve`: http://localhost:8766/
- `npm test`: rule checks in Node (seconds).
- `npm run balance [games] [easy|normal|hard]`: a rule-following bot plays whole
  games. Add `-- --trace` to print one. Run the three levels in parallel.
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
  - `economy.ts`: one month worked out without changing anything. Both the forecast on
    screen and `endTurn()` use it, so they must never be split.
  - `turn.ts`: `endTurn()`, milestones, win and loss. `actions.ts`: what the player can
    do; each `can...()` returns '' or the reason why not.
  - `events.ts`: choices. Every event needs one option without `can`.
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
- Saves: `version` 2. `migrate()` gives people to version 1 saves; keep it working.
- Parts come only from Earth until Machining: that is the dependence to escape.
- Ares 2 (6 people) always lands in month 6, to give the opening a deadline.
- Life support is staffed and powered first (`priority` in `data.ts`).
- Balance with 0.2.0, same runs: Calm won 24 (month 85), Standard 24 (95), Harsh 23 (110).
  The user has put balance off until later.
- Balance when 0.1.0 was made (24 bot games per level): Calm won 24, median month 83;
  Standard won 24, month 97; Harsh won 21, month 119. Doing nothing loses by month 15.

## Ideas not done yet

A 3D view of a flight and things going wrong on the way, tutorial, more events,
a second colony, touch camera hints.
