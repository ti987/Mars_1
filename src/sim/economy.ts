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

// One month of the colony, worked out without changing anything. The screen
// uses it as the forecast and endTurn() applies it, so the two always agree.
import { Amounts, BUILDINGS, LEVEL_CREW, LEVEL_OUT, LEVEL_POWER, STOCKS, Stock } from './data';
import { Building, Game, has, running } from './state';
import { sunlight } from './orbits';
import { key } from './hex';

export interface RunState { rate: number; why: string }
export interface Economy {
  powerMade: number; powerUsed: number; charge: number; chargeMax: number;
  crewNeeded: number; crewUsed: number; idle: number;
  cap: Record<Stock, number>; delta: Record<Stock, number>;
  /** Share of people's needs that was not met, 0..1. */
  short: { water: number; oxygen: number; food: number };
  housing: number; science: number; morale: number; care: number; productivity: number;
  work: number; run: Record<number, RunState>;
}

export function needs(g: Game) {
  return { water: g.people * (has(g, 'recycling') ? 0.7 : 1), oxygen: g.people * (has(g, 'closedair') ? 0.7 : 1), food: g.people };
}
export function crewOf(b: Building): number {
  return Math.ceil((BUILDINGS[b.type].workers || 0) * LEVEL_CREW[b.level]);
}
/** Output multiplier from level, ground and technology. */
export function outputFactor(g: Game, b: Building): number {
  let f = LEVEL_OUT[b.level];
  const t = g.tiles[key(b.q, b.r)];
  if (b.type === 'ice' || b.type === 'mine') f *= t.rich * (has(g, 'drilling') ? 1.4 : 1);
  return f;
}
export function solarFactor(g: Game): number {
  let f = sunlight(g.turn) * (has(g, 'dustoff') ? 1.2 : 1);
  if (g.storm) f *= 1 - g.storm.strength * (has(g, 'dustoff') ? 0.75 : 1);
  return f;
}
export function powerOf(g: Game, b: Building): number {
  const p = BUILDINGS[b.type].power || 0;
  if (p <= 0) return p * LEVEL_POWER[b.level];
  return p * LEVEL_OUT[b.level] * (BUILDINGS[b.type].solar ? solarFactor(g) : 1);
}

export function economy(g: Game): Economy {
  const run: Record<number, RunState> = {};
  const live: Building[] = [];
  let made = 0, chargeMax = 0, housing = 0, storage = 0, care = 0, morale = 0, science = 1;
  for (const b of g.buildings) {
    if (!running(b)) { run[b.id] = { rate: 0, why: 'Under construction' }; continue; }
    const d = BUILDINGS[b.type], f = LEVEL_OUT[b.level];
    if (d.housing) housing += Math.round(d.housing * f);
    if (d.storage) storage += d.storage * f;
    if (b.broken) { run[b.id] = { rate: 0, why: 'Broken down' }; continue; }
    if (!b.on) { run[b.id] = { rate: 0, why: 'Switched off' }; continue; }
    if (d.battery) chargeMax += d.battery * f;
    if ((d.power || 0) > 0) made += powerOf(g, b);
    run[b.id] = { rate: 1, why: '' };
    live.push(b);
  }
  live.sort((a, b) => BUILDINGS[a.type].priority - BUILDINGS[b.type].priority || a.id - b.id);
  const productivity = 0.6 + 0.25 * Math.min(1, g.health / 80) + 0.25 * Math.min(1.1, g.morale / 75);

  let free = g.people, crewNeeded = 0, used = 0;
  const powered: Building[] = [];
  for (const b of live) {
    const crew = crewOf(b);
    crewNeeded += crew;
    if (crew > free) { run[b.id] = { rate: 0, why: 'Needs ' + crew + ' crew' }; continue; }
    const need = -Math.min(0, powerOf(g, b));
    if (used + need > made + g.charge + 1e-9) { run[b.id] = { rate: 0, why: 'No power' }; continue; }
    free -= crew; used += need; powered.push(b);
  }

  const cap = {} as Record<Stock, number>, now = {} as Record<Stock, number>;
  for (const s of STOCKS) { cap[s] = storage; now[s] = g.stock[s]; }
  const want = needs(g);
  const short = { water: 0, oxygen: 0, food: 0 };
  const eat = (s: 'water' | 'oxygen' | 'food') => {
    const got = Math.min(want[s], Math.max(0, now[s]));
    short[s] = want[s] > 0 ? 1 - got / want[s] : 0;
    now[s] -= got;
  };
  const work1 = (b: Building, later: Amounts) => {
    const d = BUILDINGS[b.type], f = outputFactor(g, b), crewed = crewOf(b) > 0;
    let rate = 1, why = '';
    // Making something that would only spill: run just enough to fill up.
    const goods = Object.keys(d.makes || {}) as Stock[];
    if (goods.length) {
      const main = goods[0];
      const out = d.makes![main]! * f * (crewed ? productivity : 1) * (main === 'food' && has(g, 'crops') ? 1.35 : 1);
      const room = cap[main] - now[main] + (later[main] || 0);
      if (room < out) { rate = Math.max(0, room / out); why = 'Stores full'; }
    }
    for (const s of Object.keys(d.uses || {}) as Stock[]) {
      const need = d.uses![s]! * f;
      if (now[s] < need * rate) { rate = Math.max(0, now[s] / need); why = 'Short of ' + s; }
    }
    for (const s of Object.keys(d.uses || {}) as Stock[]) now[s] -= d.uses![s]! * f * rate;
    for (const s of goods)
      now[s] += d.makes![s]! * f * rate * (crewed ? productivity : 1) * (s === 'food' && has(g, 'crops') ? 1.35 : 1);
    if (d.science) science += d.science * f * productivity;
    if (d.morale) morale += d.morale * f * rate;
    if (d.health) care += d.health * f;
    run[b.id] = { rate, why };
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
  for (const b of powered) if (!['ice', 'green', 'electro'].includes(b.type)) work1(b, {});

  const delta = {} as Record<Stock, number>;
  for (const s of STOCKS) delta[s] = Math.min(Math.max(now[s], 0), Math.max(cap[s], g.stock[s])) - g.stock[s];
  return {
    powerMade: made, powerUsed: used, charge: Math.max(0, Math.min(chargeMax, g.charge + made - used)), chargeMax,
    crewNeeded, crewUsed: g.people - free, idle: free, cap, delta, short,
    housing, science, morale, care, productivity,
    work: 4 + (has(g, 'robots') ? 5 : 0) + free * productivity, run,
  };
}
