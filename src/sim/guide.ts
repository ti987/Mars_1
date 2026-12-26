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

// The guide for the first months: one step at a time, each done by really doing it.
import { BUILDINGS, BuildingId } from './data';
import { Game } from './state';
import { anyPlace, canBuildType } from './actions';
import { dateText } from './orbits';
import { monthsToWindow } from './transfer';

export type GuideSheet = 'research' | 'people' | 'earth';
export interface Step {
  id: string; title: string;
  text: (g: Game) => string;
  /** The button to point at. */
  point?: string;
  build?: BuildingId;
  /** A panel to look into, and what to say in there. */
  sheet?: GuideSheet; inside?: (g: Game) => string;
  /** Done when this holds. Without it, the player says so, or closes the panel. */
  done?: (g: Game) => boolean;
}
/** Sizes the guide suggests: medium ones where a small one would not do for ten people. */
export const STEP_SIZE: Partial<Record<BuildingId, number>> = { solar: 2, ice: 2, mine: 2, electro: 2, dome: 0, habitat: 1, green: 2 };
const placed = (t: BuildingId) => (g: Game) => g.buildings.some(b => b.type === t) || !anyPlace(g, t, STEP_SIZE[t]);
const ready = (g: Game, t: BuildingId) => g.buildings.some(b => b.type === t && b.todo <= 0) || !g.buildings.some(b => b.type === t);
const build = (t: BuildingId, title: string, text: (g: Game) => string): Step => ({ id: t, title, text, build: t, point: 'pick:' + t, done: placed(t) });
const FIRST: BuildingId[] = ['solar', 'ice', 'mine', 'electro', 'dome', 'habitat', 'green'];
const waiting = (g: Game) => g.ships.find(s => s.name === 'Ares 2');

// The order matters: the stores at the start pay for it, even on Harsh, and the homes come
// before food because Ares 2 lands within months, while the food on board lasts longer.
export const STEPS: Step[] = [
  build('solar', 'Power comes first', () => 'Everything here runs on electricity. In the Build list, select the Solar array, then click a lit tile. Above the buttons you can choose a size: small ones save materials.'),
  build('ice', 'Water from the ground', () => 'An ice mine needs white ice under at least one of its tiles, and makes more the more it covers. Every person drinks 1 water a month, and your air and food are made from it too.'),
  build('mine', 'Metals to build with', () => 'You land with enough for a few buildings. An ore mine, on as much dark ore as it can cover, keeps you building.'),
  build('electro', 'Air to breathe', () => 'An oxygen plant splits water into air. It can stand on any open ground.'),
  build('dome', 'A place to live', () => 'You brought an inflatable air dome, free to set up. People can walk about inside without a suit. The small one is free, and you can add more small or medium ones at any time. Bigger ones need research. Select Air dome, then a lit tile for its middle.'),
  build('habitat', 'Homes for the next six', g => { const s = waiting(g), n = s ? s.due - g.turn : 0; return `Ares 2 ${n > 0 ? `lands in ${n} ${n === 1 ? 'month' : 'months'}` : 'is here'} with six more people. The lander has room for six in all, so build a small habitat inside your dome. It has beds for four.`; }),
  build('green', 'Food', () => 'A greenhouse turns water into food. It starts with potatoes. Later, click it on the map to grow something else.'),
  { id: 'research', title: 'Choose something to study', point: 'open:research', sheet: 'research', done: g => !!g.research || g.techs.length > 0,
    text: () => 'Your scientist needs a project. Open Research.', inside: () => 'Pick one. Better water recycling helps every colony early on. You can change your mind at any time.' },
  { id: 'month', title: 'Start the clock', point: 'speed:2', done: g => g.buildings.some(b => b.type !== 'hub' && b.todo <= 0),
    text: () => 'Your four robots do the building, and someone without another job supervises them. Nothing happens while the game is paused, so slide the bar below to Normal. They first carry the materials over from the lander, cube by cube, then build. You can pause whenever you like, and still build and give orders.' },
  { id: 'numbers', title: 'Read the numbers', text: () => 'At the top are your stores. The small number beside each is how much it changes in a month. If water, oxygen or food turns red, you have under three months left: act at once.' },
  { id: 'life', title: 'Finish the essentials', point: 'speed:2', done: g => FIRST.every(t => ready(g, t)),
    text: g => 'Still to finish: ' + FIRST.filter(t => !ready(g, t)).map(t => BUILDINGS[t].name.toLowerCase()).join(', ') + '. Click a building on the map to see how it is doing.' },
  { id: 'ares', title: 'Wait for Ares 2', point: 'speed:2', done: g => !waiting(g),
    text: () => 'Let time run, as fast as you like. It pauses by itself when something needs you. Keep an eye on "Needs attention" on the way.' },
  { id: 'people', title: 'Meet the people', point: 'open:people', sheet: 'people',
    text: () => 'There are more of you now. Open People to see who they are and what they do.', inside: () => 'People work best in their own field, and get better with time. Jobs are handed out for you. Select a person if you want to decide yourself. Close this when you have looked around.' },
  { id: 'earth', title: 'Look at the way to Earth', point: 'open:earth', sheet: 'earth',
    text: () => 'More people and parts come by ship. Open Earth to see when.',
    inside: g => { const n = monthsToWindow(g.turn); return `Each square is a flight: lighter ones carry more. ${n ? `The next good time to leave is ${dateText(g.turn + n)}, so save money until then.` : 'Now is a good time to leave.'} A ship costs 50 M plus its load, and a few tonnes of spare fuel are wise. Close this when you have looked around.`; } },
  { id: 'end', title: 'The rest is up to you', text: () => 'Grow to 100 people who need nothing from Earth. Soon you will want a laboratory in your dome, a second ice mine, a greenhouse with another crop, and fuel cells before the first dust storm. "Needs attention" tells you what is missing, and How to play is in the menu.' },
];
export const stepOf = (g: Game): Step | null => (g.guide === undefined || g.phase !== 'play' ? null : STEPS[g.guide] || null);
/** The first steps, when other advice would only distract. */
export const early = (g: Game) => g.guide !== undefined && !!stepOf(g) && g.guide < STEPS.findIndex(s => s.id === 'ares');
/** What keeps the player from building the thing this step asks for, if anything. */
export const cannotYet = (g: Game, s: Step) => (s.build ? canBuildType(g, s.build, STEP_SIZE[s.build]) : '');
/** Move past every step that is done. */
export function follow(g: Game) { for (let s = stepOf(g); s; s = stepOf(g)) { if (!s.done || !s.done(g)) return; g.guide!++; } }
/** The player has read a step, or closed its panel. */
export function readStep(g: Game) { if (g.guide !== undefined) { g.guide++; follow(g); } if (!stepOf(g)) delete g.guide; }
