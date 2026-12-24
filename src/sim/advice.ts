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

// What needs the player's attention, most urgent first.
import { BUILDINGS, CARGO, CROPS, TECH_ORDER } from './data';
import { Game, running } from './state';
import { Economy, fits } from './economy';
import { buildCost, canResearch, plots } from './actions';
import { stormSeason } from './orbits';
import { bestFlight, monthsToWindow, windowOpen } from './transfer';

export interface Advice { tone: 'bad' | 'warn' | 'info'; text: string; open?: 'research' | 'earth' | 'build' | 'people'; tile?: { q: number; r: number } }
const plural = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's');

export function advice(g: Game, e: Economy): Advice[] {
  const out: Advice[] = [];
  const cure = { oxygen: 'Build an oxygen plant.', water: 'Build an ice mine.', food: 'Build a greenhouse.' };
  for (const s of ['oxygen', 'water', 'food'] as const) {
    const n = Math.max(0, Math.floor(g.stock[s] / Math.max(0.01, -e.delta[s])));
    if (e.short[s] > 0.01) out.push({ tone: 'bad', text: 'There is not enough ' + s + '. People will fall ill. ' + cure[s], open: 'build' });
    else if (e.delta[s] < -0.05 && n <= 8) out.push({ tone: n <= 3 ? 'bad' : 'warn', text: cap(s) + ' runs out in ' + plural(n, 'month') + '. ' + cure[s], open: 'build' });
  }
  const run = g.buildings.map(b => ({ b, why: e.run[b.id]?.why || '' }));
  const broken = run.filter(x => x.b.broken), dark = run.filter(x => x.why === 'No power'), empty = run.filter(x => x.why.startsWith('Needs'));
  const stuck = g.stock.metals < buildCost('solar').metals && e.delta.metals <= 0 && dark.some(x => x.b.type === 'mine');
  if (stuck) out.push({ tone: 'bad', text: 'No metals for a solar array, and the ore mines have no power. Switch off a laboratory, clinic or garden until they run again.', tile: dark.find(x => x.b.type === 'mine')!.b });
  else if (dark.length) out.push({ tone: 'bad', text: plural(dark.length, 'building') + ' without power. Add solar arrays or switch something off.', tile: dark[0].b });
  if (broken.length) out.push({ tone: 'warn', text: BUILDINGS[broken[0].b.type].name + (broken.length > 1 ? ' and ' + (broken.length - 1) + ' more need' : ' needs') + ' repair.', tile: broken[0].b });
  if (empty.length) out.push({ tone: 'warn', text: plural(empty.length, 'building') + ' without crew. Bring more people, or switch off what you need least.', tile: empty[0].b });
  if (e.powerUsed > e.powerMade + 0.01 && !dark.length) out.push({ tone: 'warn', text: 'Using more power than you make. Fuel cells last ' + plural(Math.floor(g.charge / (e.powerUsed - e.powerMade)), 'month') + '.' });
  const leaking = run.filter(x => x.b.type === 'dome' && running(x.b) && x.why);
  if (leaking.length) out.push({ tone: 'bad', text: 'Air is escaping from an air dome. ' + (leaking[0].b.broken ? 'Repair it.' : 'It has no power.'), tile: leaking[0].b });
  const home = plots(g) ? 'Build a habitat.' : g.kits || g.techs.includes('domes') ? 'Build an air dome, then a habitat inside.' : 'The dome is full: research Dome building to put up another.';
  const coming = g.ships.reduce((n, s) => n + (s.cargo.crew || 0), 0), room = e.housing - g.people;
  const soon = Math.min(...g.ships.filter(s => s.cargo.crew).map(s => s.due - g.turn));
  if (room < 0) out.push({ tone: 'warn', text: plural(-room, 'person').replace('persons', 'people') + ' without a home. ' + home, open: 'build' });
  else if (coming > room) {
    const later = g.buildings.filter(b => b.todo > 0 && BUILDINGS[b.type].housing).length;
    out.push({ tone: 'warn', text: coming + ' people arrive in ' + plural(soon, 'month') + ', but there is room for ' + room + (later ? ' until the new homes are done.' : '. ' + home), open: 'build' });
  }
  if (windowOpen(g.turn)) out.push({ tone: 'info', text: 'A good time to launch: ships leaving now carry up to ' + bestFlight(g.turn).cargo + ' t.', open: 'earth' });
  else if (monthsToWindow(g.turn) <= 3) out.push({ tone: 'info', text: 'The next good launch window opens in ' + plural(monthsToWindow(g.turn), 'month') + '.', open: 'earth' });
  const off = Object.entries(e.jobs).reduce((n, [id, list]) => { const b = g.buildings.find(x => x.id === Number(id))!; return n + list.filter(p => !fits(p, b)).length; }, 0);
  if (off >= 3 && off * 3 > e.crewUsed) out.push({ tone: 'info', text: plural(off, 'person').replace('persons', 'people') + ' working outside their field. See which skills are missing.', open: 'people' });
  const farms = g.buildings.filter(b => b.type === 'green' && running(b));
  if (g.turn >= 12 && farms.length > 1 && e.variety.length === 1 && !farms.some(b => b.grow)) out.push({ tone: 'info', text: `Everyone eats nothing but ${CROPS[e.variety[0]].name.toLowerCase()}, and they are tired of it. Plant something else in one greenhouse.`, tile: farms[farms.length - 1] });
  for (const s of ['mech', 'elec'] as const) if (g.stock[s] < 4 && e.delta[s] <= 0) out.push({ tone: 'info', text: `Only ${Math.floor(g.stock[s])} ${CARGO[s].name.toLowerCase()} left for building and repairs.`, open: 'earth' });
  if (!g.research && TECH_ORDER.some(t => !canResearch(g, t))) out.push({ tone: 'info', text: 'Nothing is being researched.', open: 'research' });
  if (!g.storm && stormSeason(g.turn) && e.chargeMax < 60) out.push({ tone: 'info', text: 'It is dust storm season. Fuel cells carry you through the dark.' });
  if (e.idle >= 3 && !g.buildings.some(b => b.todo > 0)) out.push({ tone: 'info', text: plural(e.idle, 'person').replace('persons', 'people') + ' without a job. Build something.', open: 'build' });
  return out;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
