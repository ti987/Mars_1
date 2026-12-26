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

// A month of the colony at today's pace, worked out without changing anything. The screen
// shows it and nextDay() applies a thirtieth of it, so the two always agree.
import { Amounts, BUILDINGS, BuildingId, MENU, CROPS, CropId, FIELD, HAULED, LEADS, LEAK, RANK_WORK, ROBOT_MAX, SIZE_CREW, SIZE_OUT, SIZE_POWER, SKILLS, STOCKS, Stock } from './data';
import { Building, Game, has, indoors, running, share, tilesOf } from './state';
import { Person, canWork } from './people';
import { ALONE, assign as sendRobots, openSites, pace, YARD, outside } from './robots';
import { DAYS, sunlight } from './orbits';

/** `boost`: how much the crew's spirits and skills change the output. */
export interface RunState { rate: number; why: string; boost: number }
export interface Economy {
  powerMade: number; powerUsed: number; charge: number; chargeMax: number;
  crewNeeded: number; crewUsed: number; idle: number;
  cap: Record<Stock, number>; delta: Record<Stock, number>;
  /** Share of people's needs that was not met, 0..1. */
  short: { water: number; oxygen: number; food: number };
  /** Different crops that make a real share of the harvest. */
  variety: CropId[];
  housing: number; science: number; morale: number; care: number; productivity: number;
  /** The kinds of leisure on offer. */
  fun: BuildingId[];
  work: number; /** Robots at each building site, and who supervises there. */
  sites: Record<number, number>; bosses: Record<number, Person[]>;
  /** Robots that someone supervises; robots made this month. */
  /** Robots that a supervisor has time for, and the work done at each site, in supervised robots. */
  led: number; force: Record<number, number>; robots: number;
  run: Record<number, RunState>;
  /** What each mine and workshop puts outside its door in a month. */
  yards: Record<number, Amounts>;
  /** Who works where, and who has no job and can supervise robots. */
  jobs: Record<number, Person[]>; free: Person[];
}

export function needs(g: Game) {
  const all = g.people * (has(g, 'biosphere') ? 0.8 : 1);
  return { water: all * (has(g, 'recycling') ? 0.7 : 1), oxygen: all * (has(g, 'closedair') ? 0.7 : 1), food: g.people };
}
/** What technology adds to the making of a good. */
export const techLift = (g: Game, s: Stock) => (s === 'food' ? (has(g, 'crops') ? 1.35 : 1) * (has(g, 'farms') ? 1.25 : 1) : (s === 'mech' || s === 'elec') && has(g, 'autofab') ? 1.5 : 1);
export const cropOf = (b: Building): CropId => b.crop || 'potato';
/** What a building uses and makes at medium size; for a greenhouse that depends on the crop. */
export const recipe = (b: Building): { power?: number; uses?: Amounts; makes?: Amounts; health?: number; morale?: number } => (b.type === 'green' ? CROPS[cropOf(b)] : BUILDINGS[b.type]);
/** The strongest winds come with the dust. */
export const windFactor = (g: Game) => (g.storm ? 1.6 + g.storm.strength : 1);
export function crewOf(b: Building): number {
  return Math.ceil((BUILDINGS[b.type].workers || 0) * SIZE_CREW[b.level]);
}
/** Output multiplier from size, ground and technology. */
export function outputFactor(g: Game, b: Building): number {
  let f = SIZE_OUT[b.level];
  if (b.type === 'ice' || b.type === 'mine') f *= share(g, tilesOf(b), BUILDINGS[b.type].terrain!) * (has(g, 'drilling') ? 1.4 : 1);
  if (b.type === 'green' && indoors(g, b)) f *= FIELD;
  return f;
}
export function solarFactor(g: Game): number {
  let f = sunlight(g.turn) * (has(g, 'dustoff') ? 1.2 : 1);
  if (g.storm) f *= 1 - g.storm.strength * (has(g, 'dustoff') ? 0.75 : 1);
  return f;
}
export function powerOf(g: Game, b: Building): number {
  const p = recipe(b).power || 0;
  if (p <= 0) return p * SIZE_POWER[b.level];
  return p * SIZE_OUT[b.level] * (BUILDINGS[b.type].solar ? solarFactor(g) : BUILDINGS[b.type].wind ? windFactor(g) : b.type === 'reactor' && has(g, 'fusion') ? 1.6 : 1);
}

/** How many robots this person can supervise. */
export const leads = (g: Game, p: Person) => LEADS[p.skill === 'builder' ? p.rank : 0] + (has(g, 'robots') ? 2 : 0);
export const fits = (p: Person, b: Building) => !!p.skill && SKILLS[p.skill].at.includes(b.type);
/** Fill the jobs: people sent by hand, then the best in each field, then whoever is left. */
function assign(able: Person[], staffed: Building[]): { jobs: Record<number, Person[]>; rest: Person[] } {
  const jobs: Record<number, Person[]> = {}, left = new Set(able);
  const open = staffed.map(b => ({ b, n: crewOf(b) })).filter(o => o.n > 0);
  const take = (o: { b: Building; n: number }, list: Person[]) => { for (const p of list) { if (o.n <= 0) break; jobs[o.b.id].push(p); left.delete(p); o.n--; } };
  for (const o of open) { jobs[o.b.id] = []; take(o, able.filter(p => p.pin === o.b.id)); }
  for (const o of open) if (o.n > 0) take(o, [...left].filter(p => fits(p, o.b)).sort((a, b) => b.rank - a.rank || a.id - b.id));
  // Keep builders for building, and the most skilled for when their own job opens.
  for (const o of open) if (o.n > 0) take(o, [...left].sort((a, b) => Number(a.skill === 'builder') - Number(b.skill === 'builder') || a.rank - b.rank || a.id - b.id));
  return { jobs, rest: [...left] };
}

/** Everything a month brings at today's pace. `span` is how much of a month the stores have to last for:
 *  they count as that much fuller, so what is made and used in a day is limited by what is there that day. */
export function economy(g: Game, span = 1 / DAYS): Economy {
  const k = 1 / span;
  const run: Record<number, RunState> = {};
  const live: Building[] = [];
  let made = 0, chargeMax = 0, housing = 0, storage = 0, care = 0, morale = 0, science = 1, robots = 0;
  for (const b of g.buildings) {
    if (!running(b)) { run[b.id] = { rate: 0, why: b.down ? 'Being taken down' : 'Under construction', boost: 1 }; continue; }
    const d = BUILDINGS[b.type], f = SIZE_OUT[b.level];
    if (d.housing) housing += Math.round(d.housing * f);
    if (d.storage) storage += d.storage * f;
    if (b.broken) { run[b.id] = { rate: 0, why: 'Broken down', boost: 1 }; continue; }
    if (!b.on) { run[b.id] = { rate: 0, why: 'Switched off', boost: 1 }; continue; }
    if (d.battery) chargeMax += d.battery * f * (has(g, 'super') ? 2 : 1);
    if ((d.power || 0) > 0) made += powerOf(g, b);
    run[b.id] = { rate: 1, why: '', boost: 1 };
    live.push(b);
  }
  live.sort((a, b) => BUILDINGS[a.type].priority - BUILDINGS[b.type].priority || a.id - b.id);
  const productivity = (0.6 + 0.25 * Math.min(1, g.health / 80) + 0.25 * Math.min(1.1, g.morale / 75)) * (has(g, 'ai') ? 1.08 : 1);

  const able = g.crew.filter(p => canWork(g, p));
  let free = able.length, crewNeeded = 0, used = 0;
  // While something is being built, one person is kept back to supervise the robots, unless life support needs them.
  const keep = g.robots > 0 && openSites(g).length ? 1 : 0;
  const powered: Building[] = [];
  for (const b of live) {
    const crew = crewOf(b);
    crewNeeded += crew;
    if (crew > free) { run[b.id] = { rate: 0, why: 'Needs ' + crew + ' crew', boost: 1 }; continue; }
    if (crew && BUILDINGS[b.type].priority > 3 && crew > free - keep) { run[b.id] = { rate: 0, why: 'Its crew is supervising robots', boost: 1 }; continue; }
    const need = -Math.min(0, powerOf(g, b));
    if (used + need > made + g.charge * k + 1e-9) { run[b.id] = { rate: 0, why: 'No power', boost: 1 }; continue; }
    free -= crew; used += need; powered.push(b);
  }

  const { jobs, rest } = assign(able, powered);
  const boost = (b: Building) => {
    const list = jobs[b.id];
    return list?.length ? productivity * list.reduce((n, p) => n + RANK_WORK[fits(p, b) ? p.rank : 0], 0) / list.length : 1;
  };

  const cap = {} as Record<Stock, number>, now = {} as Record<Stock, number>;
  for (const s of STOCKS) { cap[s] = storage * k; now[s] = g.stock[s] * k; }
  const want = needs(g);
  const short = { water: 0, oxygen: 0, food: 0 };
  const eat = (s: 'water' | 'oxygen' | 'food') => {
    const got = Math.min(want[s], Math.max(0, now[s]));
    short[s] = want[s] > 0 ? 1 - got / want[s] : 0;
    now[s] -= got;
  };
  const harvest: Partial<Record<CropId, number>> = {}, fun: BuildingId[] = [];
  const varied = () => { const all = Object.values(harvest).reduce((n, x) => n + x!, 0); return (Object.keys(harvest) as CropId[]).filter(c => harvest[c]! >= all * 0.08); };
  const yards: Record<number, Amounts> = {}, piled = {} as Record<Stock, number>;
  for (const s of STOCKS) piled[s] = g.robots && HAULED.includes(s) ? outside(g, s) * k : 0;
  const work1 = (b: Building, later: Amounts) => {
    const d = { ...BUILDINGS[b.type], ...recipe(b) }, f = outputFactor(g, b), lift = boost(b);
    let rate = 1, why = '';
    if (b.grow) {                            // young plants drink, but give nothing yet
      const got = Math.min(now.water, d.uses!.water! * f); now.water -= got;
      run[b.id] = { rate: 0, why: 'New crop growing', boost: lift }; return;
    }
    // Making something that would only spill: run just enough to fill up.
    if (d.robots && g.robots >= ROBOT_MAX) { run[b.id] = { rate: 0, why: 'Enough robots', boost: lift }; return; }
    const goods = Object.keys(d.makes || {}) as Stock[];
    if (goods.length) {
      const main = goods[0];
      const out = d.makes![main]! * f * lift * techLift(g, main);
      const room = cap[main] - now[main] - piled[main] + (later[main] || 0), yard = g.robots && HAULED.includes(main) ? Math.max(0, YARD * f - (b.out?.[main] || 0)) * k : Infinity;
      if (room < out) { rate = Math.max(0, room / out); why = 'Stores full'; }
      if (yard < out * rate) { rate = yard / out; why = 'Waiting for robots to clear its yard'; }
    }
    for (const s of Object.keys(d.uses || {}) as Stock[]) {
      const need = d.uses![s]! * f;
      if (now[s] < need * rate) { rate = Math.max(0, now[s] / need); why = 'Short of ' + s; }
    }
    for (const s of Object.keys(d.uses || {}) as Stock[]) now[s] -= d.uses![s]! * f * rate;
    for (const s of goods) {
      const n = d.makes![s]! * f * rate * lift * techLift(g, s);
      if (g.robots && HAULED.includes(s)) { (yards[b.id] ||= {})[s] = n; piled[s] += n; } else now[s] += n;
    }
    if (b.type === 'green') harvest[cropOf(b)] = (harvest[cropOf(b)] || 0) + d.makes!.food! * f * lift;
    if (d.robots) robots += d.robots * f * lift * rate;
    if (d.science) science += d.science * f * lift * (has(g, 'methods') ? 1.25 : 1);
    if (d.morale) morale += d.morale * f * rate * (b.type === 'cafe' ? MENU[varied().length] : 1);
    if (d.group === 'Leisure' && rate > 0.3 && !fun.includes(b.type)) fun.push(b.type);
    if (d.health) care += d.health * f * lift;
    run[b.id] = { rate, why, boost: lift };
  };
  const doType = (type: string, later: Amounts = {}) => { for (const b of powered) if (b.type === type) work1(b, later); };
  doType('ice', { water: want.water + 20 });
  eat('water');
  // Greenhouses give some oxygen, so they run before the oxygen plants fill the rest;
  // but keep water back for air first.
  const airLack = Math.max(0, want.oxygen - now.oxygen);
  const hold = Math.min(now.water, airLack * 6 / 11);
  now.water -= hold;
  doType('green', { food: want.food });
  now.water += hold;
  doType('electro', { oxygen: want.oxygen });
  eat('oxygen'); eat('food');
  for (const b of g.buildings) if (b.type === 'dome' && running(b) && !run[b.id].rate) now.oxygen = Math.max(0, now.oxygen - LEAK * (b.level || 0.5));
  for (const b of powered) if (!['ice', 'green', 'electro'].includes(b.type)) work1(b, {});

  const variety = varied();
  // Robots go to the sites in the order of the queue, each with someone to watch it.
  const able2 = [...rest].sort((a, b) => leads(g, b) - leads(g, a) || a.id - b.id), led = Math.min(g.robots, able2.reduce((n, p) => n + leads(g, p), 0)), each = pace(productivity);
  const sites: Record<number, number> = {}, bosses: Record<number, Person[]> = {}, force: Record<number, number> = {}; let who = 0, spare = able2.length ? leads(g, able2[0]) : 0;
  for (const j of sendRobots(g, led, each)) if (j?.site !== undefined) sites[j.site] = (sites[j.site] || 0) + 1;
  for (const b of openSites(g)) {
    let n = sites[b.id] || 0; if (!n) continue;
    bosses[b.id] = []; force[b.id] = n * ALONE;
    while (n > 0 && who < able2.length) { if (!spare) { if (++who >= able2.length) break; spare = leads(g, able2[who]); } bosses[b.id].push(able2[who]); const k = Math.min(n, spare); n -= k; spare -= k; force[b.id] += k * (1 - ALONE); }
  }
  const delta = {} as Record<Stock, number>;
  for (const s of STOCKS) { delta[s] = Math.min(Math.max(now[s], 0), Math.max(cap[s], g.stock[s] * k)) - g.stock[s] * k; cap[s] = storage; for (const y of Object.values(yards)) delta[s] += y[s] || 0; }
  return {
    powerMade: made, powerUsed: used, charge: Math.max(0, Math.min(chargeMax, g.charge + (made - used) * span)), chargeMax,
    crewNeeded, crewUsed: able.length - free, idle: free, cap, delta, short,
    variety, fun, housing, science, morale, care, productivity,
    work: led ? (led + ALONE * (g.robots - led)) * each : 0, sites, bosses, force, led, robots, run, yards,
    jobs, free: rest,
  };
}
