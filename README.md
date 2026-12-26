# Mars 1

A real-time strategy game about founding a colony on Mars, in 3D, in the browser.
Four people land. Grow them into a colony of 100 that no longer needs Earth.

- A bar sets how fast time runs, and you can pause to look, build and give orders
- Hex map with ice, ore and lava tubes, different every game
- Water, oxygen, food, metals, parts and power, all depending on each other
- Real flights: choose when a ship leaves and how long it flies. The fuel, and so the
  cargo it can carry, is worked out from the orbits of Earth and Mars, and no two
  launch windows are alike
- Buildings that cover one to ten small tiles, from small and cheap to huge; enlarge them as you grow
- A research tree of 31 technologies in five fields, building on each other
- Events and answers to them that depend on what you have researched
- A building queue: drag what matters most to the top, and watch the bars over the building sites
- Robots that need time to walk, and carry every cube of material from the nearest store before they build. They also unload
  ships, empty mines and workshops, bring spare parts, and go back to charge; roads make them quicker
- Robots that build, and people who supervise them; you see both at work
- Air domes in five sizes, with homes, laboratories, open fields, a restaurant, a pool, a sports hall and a 3D cinema inside
- Five crops with different strengths, and a varied diet that keeps people happy
- Mechanical and electrical parts, each with its own workshop
- A guide through the first months, for new players
- Trouble on the way: a ship off course can be put right with spare fuel, or arrive
  late, worked out from its real path
- People with names, skills and experience
- Dust storms, breakdowns and events that ask you to choose
- Music and sounds made by the game itself

## Play

```
npm install
npm run build
```

Then open `dist/index.html`. It is one file and needs no server.
Over SSH, `npm run serve` serves it at http://localhost:8766/.

The game saves itself in the browser after everything you do. **Menu > Save and quit** takes you to the
title screen, which keeps up to six colonies. While the game is this young, a new version may not
open colonies saved by an older one.

## License

GNU General Public License, version 3 or any later version; see [LICENSE](LICENSE).
Copyright (C) 2026 Toshi Isogai.

## Credits

[three.js](https://threejs.org) (MIT), and the
[Saira Semi Condensed](https://github.com/Omnibus-Type/Saira) font (SIL Open Font License 1.1).
