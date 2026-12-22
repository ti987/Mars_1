//  This file is part of Mars 1 - a Mars colony strategy game
//
//    Mars 1 is free software: you can redistribute it and/or modify
//    it under the terms of the GNU General Public License as published by
//    the Free Software Foundation, either version 3 of the License, or
//    (at your option) any later version.
//
//    Mars 1 is distributed in the hope that it will be useful,
//    but WITHOUT ANY WARRANTY; without even the implied warranty of
//    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
//    GNU General Public License for more details.
//
//    You should have received a copy of the GNU General Public License
//    along with Mars 1.  If not, see <https://www.gnu.org/licenses/>.
//
//  Copyright (C) 2026 Toshi Isogai

// Events that ask the player to choose.
import { BUILDINGS } from './data';
import { Building, Game, running, say } from './state';
import { chance, pick } from './rng';
import { economy } from './economy';

interface Option { label: string; note: string; can?: (g: Game) => boolean; go: (g: Game, b?: Building) => void }
interface EventDef { title: string; text: (g: Game, b?: Building) => string; when: (g: Game) => boolean; site?: (b: Building) => boolean; options: Option[] }
const bump = (g: Game, morale: number, health = 0) => {
  g.morale = Math.max(0, Math.min(100, g.morale + morale));
  g.health = Math.max(0, Math.min(100, g.health + health));
};
const nameOf = (b?: Building) => (b ? BUILDINGS[b.type].name.toLowerCase() : 'building');

export const EVENTS: Record<string, EventDef> = {
  flare: {
    title: 'Solar flare', when: g => g.people >= 4,
    text: () => 'The Sun has thrown a cloud of radiation at Mars. It arrives in hours. You can shelter everyone behind the water tanks, or keep working.',
    options: [
      { label: 'Shelter everyone', note: 'Lose 10 water and some morale', go: g => { g.stock.water = Math.max(0, g.stock.water - 10); bump(g, -4); say(g, 'Everyone sat out the flare behind the water tanks.'); } },
      { label: 'Keep working', note: 'Health falls, less so with lava tube homes', go: g => {
        const total = Math.max(1, economy(g).housing);
        const safe = g.buildings.filter(b => b.type === 'tube' && running(b)).reduce((n, b) => n + 14 * b.level, 0) / total;
        bump(g, 0, -Math.round(16 * (1 - Math.min(1, safe)))); say(g, 'The crew worked through a solar flare.', 'bad');
      } },
    ],
  },
  leak: {
    title: 'Oxygen leak', when: g => g.stock.oxygen > 20, site: b => ['habitat', 'green', 'electro'].includes(b.type),
    text: (_g, b) => 'A seal has cracked in a ' + nameOf(b) + ' and air is streaming out.',
    options: [
      { label: 'Fit a new seal', note: 'Uses 3 parts', can: g => g.stock.parts >= 3, go: g => { g.stock.parts -= 3; say(g, 'The leak was sealed in time.', 'good'); } },
      { label: 'Close it off slowly', note: 'Lose a quarter of your oxygen', go: g => { g.stock.oxygen *= 0.75; say(g, 'A quarter of the oxygen leaked away.', 'bad'); } },
    ],
  },
  fossil: {
    title: 'Something in the rock', when: g => g.turn > 14,
    text: () => 'A drill core shows layered patterns that could be ancient microbes. The scientists want time with it. Earth wants the pictures now.',
    options: [
      { label: 'Study it here', note: 'Gain 25 research', go: g => { g.science += 25; say(g, 'The core taught your scientists a lot.', 'good'); } },
      { label: 'Broadcast it to Earth', note: 'Gain 30 M funding and morale', go: g => { g.funds += 30; bump(g, 5); say(g, 'Earth is fascinated by the drill core. Funding is up.', 'good'); } },
    ],
  },
  blight: {
    title: 'Wilting crops', when: g => g.stock.food > 20 && g.buildings.some(b => b.type === 'green' && running(b)),
    site: b => b.type === 'green',
    text: () => 'A fungus is spreading through a greenhouse. Burning the infected trays would stop it.',
    options: [
      { label: 'Burn the trays', note: 'Lose 15 food', go: g => { g.stock.food = Math.max(0, g.stock.food - 15); say(g, 'Infected crops were burned.'); } },
      { label: 'Treat it and hope', note: 'Even chance: no loss, or lose 40 food', go: g => {
        if (chance(g, 0.5)) say(g, 'The treatment worked. No crops lost.', 'good');
        else { g.stock.food = Math.max(0, g.stock.food - 40); say(g, 'The fungus spread. A lot of food is gone.', 'bad'); }
      } },
    ],
  },
  quarrel: {
    title: 'Cabin fever', when: g => g.people >= 8 && g.morale < 80,
    text: () => 'Months in small rooms are wearing on people. Tempers are short, and a group is asking for a holiday.',
    options: [
      { label: 'Give them a feast', note: 'Use 12 food, morale rises', can: g => g.stock.food >= 12, go: g => { g.stock.food -= 12; bump(g, 10); say(g, 'A long dinner did everyone good.', 'good'); } },
      { label: 'Back to work', note: 'Morale falls', go: g => { bump(g, -9); say(g, 'The holiday was refused. People are grumbling.', 'bad'); } },
    ],
  },
  film: {
    title: 'A call from Earth', when: g => g.turn > 8 && g.people >= 8,
    text: () => 'A studio offers good money for a documentary about daily life in the colony. The crew would have cameras in their homes for a month.',
    options: [
      { label: 'Accept', note: 'Gain 25 M, morale falls a little', go: g => { g.funds += 25; bump(g, -5); say(g, 'The documentary paid well.', 'good'); } },
      { label: 'Decline', note: 'People appreciate it', go: g => { bump(g, 4); say(g, 'You turned the cameras away. People are glad.'); } },
    ],
  },
  meteor: {
    title: 'Meteorite strike', when: g => g.turn > 6 && g.buildings.length > 5, site: b => b.type !== 'hub' && b.type !== 'tube',
    text: (_g, b) => 'A small meteorite has hit a ' + nameOf(b) + '. The building is out of action, but the rock is rich in nickel and iron.',
    options: [
      { label: 'Repair at once', note: 'Uses 4 parts, gain 10 metals', can: g => g.stock.parts >= 4, go: g => { g.stock.parts -= 4; g.stock.metals += 10; say(g, 'The strike was repaired within days.', 'good'); } },
      { label: 'Salvage the rock first', note: 'Gain 25 metals, the building stays broken', go: (g, b) => { g.stock.metals += 25; if (b) b.broken = true; say(g, 'The meteorite was cut up for metal. The building still needs repair.'); } },
    ],
  },
};

export function maybeEvent(g: Game, p: number) {
  if (g.choice || !chance(g, p)) return;
  const ready = Object.keys(EVENTS).filter(id => EVENTS[id].when(g) && id !== g.lastEvent
    && (!EVENTS[id].site || g.buildings.some(b => running(b) && !b.broken && EVENTS[id].site!(b))));
  if (!ready.length) return;
  const id = pick(g, ready), site = EVENTS[id].site;
  g.lastEvent = id;
  g.choice = { event: id, building: site ? pick(g, g.buildings.filter(b => running(b) && !b.broken && site(b))).id : undefined };
}
export function choose(g: Game, index: number): boolean {
  if (!g.choice) return false;
  const e = EVENTS[g.choice.event], o = e.options[index];
  if (!o || (o.can && !o.can(g))) return false;
  const b = g.buildings.find(x => x.id === g.choice!.building);
  g.choice = null;
  o.go(g, b);
  return true;
}
