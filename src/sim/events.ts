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
import { BUILDINGS, CROPS, RANK_MONTHS, SIZE_OUT, SOW } from './data';
import { Building, Game, running, say } from './state';
import { chance, pick } from './rng';
import { Person, canWork, firstName } from './people';
import { cropOf, economy } from './economy';
import { TROUBLES, Way } from './trouble';

interface Option { label: string; note: string; can?: (g: Game) => boolean; go: (g: Game, b?: Building, p?: Person) => void }
interface EventDef { title: string; text: (g: Game, b: Building | undefined, p: Person) => string; when: (g: Game) => boolean; site?: (b: Building) => boolean;
  /** Who it is about. Without it, anyone. */
  who?: (p: Person) => boolean; options: Option[] }
const bump = (g: Game, morale: number, health = 0) => {
  g.morale = Math.max(0, Math.min(100, g.morale + morale));
  g.health = Math.max(0, Math.min(100, g.health + health));
};
const crop = (b?: Building) => (b ? CROPS[cropOf(b)].name.toLowerCase() : 'crops');
/** Every working greenhouse with the same crop. */
const same = (g: Game, b?: Building) => (b ? g.buildings.filter(x => x.type === 'green' && running(x) && cropOf(x) === cropOf(b)) : []);
const nameOf = (b?: Building) => (b ? BUILDINGS[b.type].name.toLowerCase() : 'building');
const aName = (b?: Building) => { const n = nameOf(b); return (n === 'fuel cells' ? '' : /^[aeiou]/.test(n) ? 'an ' : 'a ') + n; };

export const EVENTS: Record<string, EventDef> = {
  flare: {
    title: 'Solar flare', when: g => g.people >= 4,
    text: () => 'The Sun has thrown a cloud of radiation at Mars. It arrives in hours. You can shelter everyone behind the water tanks, or keep working.',
    options: [
      { label: 'Shelter everyone', note: 'Lose 10 water and some morale', go: g => { g.stock.water = Math.max(0, g.stock.water - 10); bump(g, -4); say(g, 'Everyone sat out the flare behind the water tanks.'); } },
      { label: 'Keep working', note: 'Health falls, less so in lava tubes. Burns out up to 4 electrical parts', go: g => {
        const total = Math.max(1, economy(g).housing);
        const safe = g.buildings.filter(b => b.type === 'tube' && running(b)).reduce((n, b) => n + BUILDINGS.tube.housing! * SIZE_OUT[b.level], 0) / total;
        bump(g, 0, -Math.round(16 * (1 - Math.min(1, safe)))); g.stock.elec = Math.max(0, g.stock.elec - 4); say(g, 'The crew worked through a solar flare. Some electronics burned out.', 'bad');
      } },
    ],
  },
  leak: {
    title: 'Oxygen leak', when: g => g.stock.oxygen > 20, site: b => ['dome', 'electro'].includes(b.type),
    text: (_g, b) => 'A seal has cracked in ' + aName(b) + ' and air is streaming out.',
    options: [
      { label: 'Fit a new seal', note: 'Uses 3 mechanical parts', can: g => g.stock.mech >= 3, go: g => { g.stock.mech -= 3; say(g, 'The leak was sealed in time.', 'good'); } },
      { label: 'Close it off slowly', note: 'Lose a quarter of your oxygen', go: g => { g.stock.oxygen *= 0.75; say(g, 'A quarter of the oxygen leaked away.', 'bad'); } },
    ],
  },
  fossil: {
    title: 'Something in the rock', when: g => g.turn > 14,
    who: p => p.skill === 'geologist' || p.skill === 'scientist',
    text: (_g, _b, p) => p.name + ' has found a drill core with layered patterns that could be ancient microbes, and wants time to study it. Earth wants the pictures now.',
    options: [
      { label: 'Study it here', note: 'Gain 25 research', go: g => { g.science += 25; say(g, 'The core taught your scientists a lot.', 'good'); } },
      { label: 'Broadcast it to Earth', note: 'Gain 30 M funding and morale', go: g => { g.funds += 30; bump(g, 5); say(g, 'Earth is fascinated by the drill core. Funding is up.', 'good'); } },
    ],
  },
  blight: {
    title: 'Wilting crops', when: g => g.stock.food > 20,
    site: b => b.type === 'green' && !b.grow,
    who: p => p.skill === 'botanist',
    text: (g, b, p) => { const c = crop(b), n = same(g, b).length; return `A fungus is spreading through the ${c}. ${p.name} says burning the infected trays would stop it. ${n > 1 ? `${n} greenhouses grow ${c}, so it could reach them all.` : 'Your other crops are safe.'}`; },
    options: [
      { label: 'Burn the trays', note: `This greenhouse starts over: no harvest for ${SOW} months`, go: (g, b) => { if (b) b.grow = SOW; say(g, `The infected ${crop(b)} were burned.`); } },
      { label: 'Treat it and hope', note: 'Even chance: no loss, or every greenhouse with this crop starts over', go: (g, b) => {
        if (chance(g, 0.5)) say(g, `The treatment worked. The ${crop(b)} will live.`, 'good');
        else { for (const x of same(g, b)) x.grow = SOW; say(g, `The fungus spread. All the ${crop(b)} are lost and must be sown again.`, 'bad'); }
      } },
    ],
  },
  quarrel: {
    title: 'Cabin fever', when: g => g.people >= 8 && g.morale < 80,
    text: (_g, _b, p) => 'Months in small rooms are wearing on people. ' + p.name + ' speaks for a group that is asking for a holiday.',
    options: [
      { label: 'Give them a feast', note: 'Use 12 food, morale rises', can: g => g.stock.food >= 12, go: g => { g.stock.food -= 12; bump(g, 10); say(g, 'A long dinner did everyone good.', 'good'); } },
      { label: 'Back to work', note: 'Morale falls', go: g => { bump(g, -9); say(g, 'The holiday was refused. People are grumbling.', 'bad'); } },
    ],
  },
  film: {
    title: 'A call from Earth', when: g => g.turn > 8 && g.people >= 8,
    text: (_g, _b, p) => 'A studio offers good money for a documentary about daily life in the colony, with ' + p.name + ' as its star. The crew would have cameras in their homes for a month.',
    options: [
      { label: 'Accept', note: 'Gain 25 M, morale falls a little', go: g => { g.funds += 25; bump(g, -5); say(g, 'The documentary paid well.', 'good'); } },
      { label: 'Decline', note: 'People appreciate it', go: g => { bump(g, 4); say(g, 'You turned the cameras away. People are glad.'); } },
    ],
  },
  meteor: {
    title: 'Meteorite strike', when: g => g.turn > 6 && g.buildings.length > 5, site: b => b.type !== 'hub' && b.type !== 'tube' && !BUILDINGS[b.type].indoor,
    text: (_g, b) => 'A small meteorite has hit ' + aName(b) + '. The building is out of action, but the rock is rich in nickel and iron.',
    options: [
      { label: 'Repair at once', note: 'Uses 4 mechanical parts, gain 10 metals', can: g => g.stock.mech >= 4, go: g => { g.stock.mech -= 4; g.stock.metals += 10; say(g, 'The strike was repaired within days.', 'good'); } },
      { label: 'Salvage the rock first', note: 'Gain 25 metals, the building stays broken', go: (g, b) => { g.stock.metals += 25; if (b) b.broken = true; say(g, 'The meteorite was cut up for metal. The building still needs repair.'); } },
    ],
  },
  accident: {
    title: 'An accident at work', when: g => g.people >= 6 && g.turn > 6,
    text: (_g, _b, p) => p.name + ' has had a bad fall. Nothing that will not heal, but it needs care.',
    options: [
      { label: 'Let it heal', note: 'Three months without work', go: (g, _b, p) => { if (p) { p.away = g.turn + 3; say(g, p.name + ' is off work for three months.'); } } },
      { label: 'Print a brace', note: 'Uses 3 mechanical parts, back next month', can: g => g.stock.mech >= 3, go: (g, _b, p) => { g.stock.mech -= 3; if (p) { p.away = g.turn + 1; say(g, p.name + ' will be back at work next month.', 'good'); } } },
    ],
  },
  idea: {
    title: 'A bright idea', when: g => g.turn > 9 && g.people >= 8, who: p => p.rank < 3,
    text: (_g, _b, p) => p.name + ' has a new way of doing things in mind and asks for two months to work it out.',
    options: [
      { label: 'Give them the time', note: 'Two months away from work, then a rank higher', go: (g, _b, p) => { if (p) { p.away = g.turn + 2; p.rank++; p.months = Math.max(p.months, RANK_MONTHS[p.rank]); bump(g, 2); say(g, firstName(p) + '\'s idea works, and everyone wants to hear about it.', 'good'); } } },
      { label: 'Not now', note: 'Morale falls a little', go: (g, _b, p) => { bump(g, -3); if (p) say(g, firstName(p) + ' took the no quietly.'); } },
    ],
  },
};

const persons = (g: Game, id: string) => g.crew.filter(p => canWork(g, p) && (!EVENTS[id].who || EVENTS[id].who!(p)));
/** The person an open choice is about; if they are gone, someone else. */
export const personOf = (g: Game) => g.crew.find(p => p.id === g.choice?.person) || g.crew[0];
export function maybeEvent(g: Game, p: number) {
  if (g.choice || !chance(g, p)) return;
  const ready = Object.keys(EVENTS).filter(id => EVENTS[id].when(g) && id !== g.lastEvent
    && (!EVENTS[id].site || g.buildings.some(b => running(b) && !b.broken && EVENTS[id].site!(b)))
    && persons(g, id).length > 0);
  if (!ready.length) return;
  const id = pick(g, ready), site = EVENTS[id].site;
  g.lastEvent = id;
  g.choice = { event: id, building: site ? pick(g, g.buildings.filter(b => running(b) && !b.broken && site(b))).id : undefined, person: pick(g, persons(g, id)).id };
}
/** The open choice, on Mars or on a ship, ready to show. */
export function current(g: Game): { title: string; text: string; options: Way[] } | null {
  const c = g.choice;
  if (!c) return null;
  if (c.ship !== undefined) {
    const t = TROUBLES[c.event], s = g.ships.find(x => x.id === c.ship);
    if (!t || !s) return { title: 'All is well', text: 'The trouble has passed.', options: [{ label: 'Carry on', note: '', can: true, go: () => undefined }] };
    const p = s.aboard.find(x => x.id === c.person), slip = c.slip || 0;
    return { title: t.title, text: t.text(g, s, p, slip), options: t.ways(g, s, p, slip) };
  }
  const e = EVENTS[c.event], b = g.buildings.find(x => x.id === c.building), p = personOf(g);
  return { title: e.title, text: e.text(g, b, p), options: e.options.map(o => ({ label: o.label, note: o.note, can: !o.can || o.can(g), go: () => o.go(g, b, p) })) };
}
export function choose(g: Game, index: number): boolean {
  const o = current(g)?.options[index];
  if (!o || !o.can) return false;
  g.choice = null;
  o.go();
  return true;
}
