# Mars 1

**Four people. One lander. The nearest shop is a nine-month flight away.**

![A colony on Mars, nine years on](docs/colony.jpg)

Mars 1 is a real-time strategy game about founding a colony on Mars, in 3D, in your browser.
Find ice. Make air. Grow potatoes. Then keep going, until 100 people live there and no longer need Earth.

There is nobody to fight. Mars is enough: dust storms that dim the sun for weeks, a pump that breaks at the
worst moment, and a supply ship that can't leave until the planets line up.

## Land with almost nothing

![The first year: a lander, ice mines and a small dome](docs/early.jpg)

A lander, four robots, and a map of ice, ore and lava tubes that is different every game. Every tonne counts,
so start small and enlarge your buildings later. A guide takes new players through the first months.

## Build a place worth living in

![Inside an air dome](docs/dome.jpg)

Raise domes of glass and steel, from a garden's worth of tiles to a small city. Fill them with homes,
laboratories and open fields, then with the things that make people stay: a restaurant, a swimming pool,
a sports hall, a 3D cinema. You can watch the colonists walk to work and home again, and see the lights come on at dusk.

![The same dome at night](docs/night.jpg)

## Real orbits, real decisions

![Choosing a flight from Earth](docs/earth.jpg)

Launch windows come from the real motion of Earth and Mars. Choose the month and the length of the flight, and the game works
out the fuel and what is left for cargo. Go fast with a light ship, or slow with a full one? Pack spare fuel, or
ten more tonnes of metal? Ships do run into trouble on the way.

## People, not numbers

![The people of the colony](docs/people.jpg)

Everyone has a name, a face, a skill, a health and a mood of their own. They get better at their work, need time to settle in,
fall ill, and raise children who have never seen Earth.

## Choose your future

![The research tree](docs/tree.jpg)

31 technologies in five fields build on each other, up to fusion power, city domes and robots that build robots.
What you know also changes what can happen to you, and how you can answer.

## And also

- Real time at your own pace: slide from pause to extra fast, and plan as long as you like while time stands still
- Robots that really carry every load, across real distances. Where you put a depot or a road matters
- Five crops, two kinds of parts, and power that has to last through the night and the storms
- Three levels. *Harsh* is meant to be harsh: our test player rarely survives it
- Music and sounds made by the game itself
- Builds into one file that opens in any modern browser. No account, no ads, and it works offline
- Free software: read it, change it, share it

## Play

```
npm install
npm run build
```

Then open `dist/index.html`. It is one file and needs no server.
Over SSH, `npm run serve` serves it at http://localhost:8766/.

The game saves itself in the browser after everything you do. **Menu > Save and quit** takes you to the
title screen, which keeps up to six colonies. A later version may not open
colonies saved by an older one.

## License

GNU General Public License, version 3 or any later version; see [LICENSE](LICENSE).
Copyright (C) 2026 Toshi Isogai.

## Credits

[three.js](https://threejs.org) (MIT), and the
[Saira Semi Condensed](https://github.com/Omnibus-Type/Saira) font (SIL Open Font License 1.1).
