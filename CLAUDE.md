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
  - `orbits.ts`: Kepler positions. Turn 0 is February 2036. Windows open when Mars is
    44 +- 17 degrees ahead of Earth.
- `src/gfx/`: `terrain.ts` (ground, hex <-> world, picking), `models.ts` (buildings from
  merged primitives, shared materials in `MAT`), `scene.ts` (camera, light, storm, ships).
- `src/audio/music.ts`: generated music (moods calm, tense, hope) and sound effects.
- `src/ui/ui.ts`: all panels, redrawn as HTML from the state; buttons carry `data-do`.

## Design decisions

- The user wants: strategy, some graphics, background music, colonizing Mars.
- Goal: 100 people, self-sufficient for 6 months in a row (a storm pauses the count).
- Ships leave only in a launch window; nothing can be sent in between, on purpose.
- Parts come only from Earth until Machining: that is the dependence to escape.
- Ares 2 (6 people) always lands in month 6, to give the opening a deadline.
- Life support is staffed and powered first (`priority` in `data.ts`).
- Balance when 0.1.0 was made (24 bot games per level): Calm won 24, median month 83;
  Standard won 24, month 97; Harsh won 21, month 119. Doing nothing loses by month 15.

## Ideas not done yet

Real transfer orbits using the engine of the Orbits project, tutorial, more events,
people with names and skills, a second colony, touch camera hints.
