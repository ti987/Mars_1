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

import { CROPS, FUN, VARIETY, BUILDINGS, CARGO, CargoId, DIFFICULTY, GOAL_MONTHS, GOAL_PEOPLE, STOCKS, Stock, TECHS, TechId } from './data';
import { Building, Game, Heap, Ship, has, landingSpot, nameOf, queue, running, say } from './state';
import { cropOf, Economy, economy, fits, needs } from './economy';
import { chance, rand, randInt } from './rng';
import { DAYS, stormSeason } from './orbits';
import { landingHealth, windowOpen } from './transfer';
import { Person, add, daily, feelings, learn, lose, makePerson, namesOf } from './people';
import { maybeEvent } from './events';
import { maybeTrouble } from './trouble';
import { finish, repair, repairCost } from './actions';
import { HOURS, Load, muster, pace, peopleHour, pour, robotsHour, welcome } from './robots';

/** What happened in a day, for sounds, animations and to stop the clock. */
export interface Report {
  built: Building[]; fixed: Building[]; landed: Ship[]; broke: Building[]; tech: TechId[];
  stormStart: boolean; stormEnd: boolean; windowOpened: boolean;
  died: number; born: number; shortage: string[]; milestone: string[];
}

const MILESTONES: { id: string; text: string; funds: number; test: (g: Game, e: Economy) => boolean }[] = [
  { id: 'water', text: 'First Martian water', funds: 10, test: g => g.buildings.some(b => b.type === 'ice' && !b.todo) },
  { id: 'food', text: 'First harvest', funds: 10, test: g => g.buildings.some(b => b.type === 'green' && !b.todo) },
  { id: 'p10', text: 'Ten people on Mars', funds: 15, test: g => g.people >= 10 },
  { id: 'air', text: 'Water, air and food all homemade', funds: 20, test: (g, e) => g.people >= 10 && lifeSupportOk(g, e) },
  { id: 'storm', text: 'Survived a dust storm', funds: 15, test: g => !!g.stormsPassed },
  { id: 'p25', text: 'A village of 25', funds: 25, test: g => g.people >= 25 },
  { id: 'born', text: 'The first Martian is born', funds: 25, test: g => g.births > 0 },
  { id: 'parts', text: 'First mechanical parts made on Mars', funds: 25, test: (g, e) => g.buildings.some(b => b.type === 'shop' && e.run[b.id]?.rate > 0) },
  { id: 'elec', text: 'First electronics made on Mars', funds: 25, test: (g, e) => g.buildings.some(b => b.type === 'fab' && e.run[b.id]?.rate > 0) },
  { id: 'diet', text: 'Three crops on the table', funds: 15, test: (_g, e) => e.variety.length >= 3 },
  { id: 'p50', text: 'A town of 50', funds: 40, test: g => g.people >= 50 },
  { id: 'p75', text: 'Seventy-five strong', funds: 40, test: g => g.people >= 75 },
];
export const MILESTONE_LIST = MILESTONES.map(m => ({ id: m.id, text: m.text, funds: m.funds }));

const lifeSupportOk = (g: Game, e: Economy) => {
  const n = needs(g);
  return (['water', 'oxygen', 'food'] as const).every(s => e.short[s] === 0 && (e.delta[s] >= -0.01 || g.stock[s] + e.delta[s] > e.cap[s] * 0.85) && n[s] > 0);
};
/** Living off the land: nothing vital falling, power covered, and both kinds of parts made here. */
export function selfSufficient(g: Game, e: Economy): { food: boolean; power: boolean; parts: boolean } {
  return {
    food: lifeSupportOk(g, e),
    power: e.powerMade >= e.powerUsed - 0.01,
    parts: (['shop', 'fab'] as const).every(t => g.buildings.some(b => b.type === t && running(b) && !b.broken)),
  };
}
/** People tire of eating one thing, once the novelty of Mars wears off. */
export const dietMorale = (g: Game, e: Economy) => (g.turn < 15 ? Math.max(0, VARIETY[e.variety.length]) : VARIETY[e.variety.length]);
export const income = (g: Game) => (7 + g.people * 0.13 + g.milestones.length * 0.4) * DIFFICULTY[g.difficulty].funds;

const nothing = (): Report => ({ built: [], fixed: [], landed: [], broke: [], tech: [], stormStart: false, stormEnd: false, windowOpened: false, died: 0, born: 0, shortage: [], milestone: [] });
/** Add what happened in `more` to `all`. */
function merge(all: Report, more: Report): Report {
  const sum = all as unknown as Record<string, unknown>, r = more as unknown as Record<string, unknown>;
  for (const k of Object.keys(sum)) sum[k] = Array.isArray(sum[k]) ? (sum[k] as unknown[]).concat(r[k]) : typeof sum[k] === 'number' ? (sum[k] as number) + (r[k] as number) : sum[k] || r[k];
  return all;
}
/** How many robots are supervised and how fast they work: looked up once a day, or when there is a change. */
const teams = new WeakMap<Game, { key: string; led: number; each: number; bosses: Economy['bosses'] }>();
function team(g: Game) {
  const key = [g.turn, g.day, g.robots, g.crew.length, ...queue(g).map(b => b.id)].join(), old = teams.get(g);
  if (old?.key === key) return old;
  const e = economy(g), now = { key, led: e.led, each: pace(e.productivity), bosses: e.bosses };
  teams.set(g, now); return now;
}
/** One hour goes by: robots walk, carry and build. Everything else happens at the end of the day. */
export function nextHour(g: Game): Report {
  const rep = nothing();
  if (g.phase !== 'play' || g.choice) return rep;
  const { led, each, bosses } = team(g);
  peopleHour(g, bosses);
  if (g.robots || g.bots.length) {
    const { done, fixed } = robotsHour(g, led, each);
    for (const b of done) { const down = b.down; finish(g, b); rep.built.push(b); say(g, nameOf(b) + (down ? ' has been taken down.' : ' finished.'), 'good'); }
    for (const b of fixed) { rep.fixed.push(b); say(g, nameOf(b) + ' has been repaired.', 'good'); }
  }
  // Nobody to carry: people bring everything in by hand.
  if (!g.robots) for (const p of [...g.buildings, ...g.heaps]) if (p.out) { pour(p.out, g.stock); delete p.out; }
  if (++g.hour < HOURS) return rep;
  g.hour = 0;
  return merge(rep, dayEnds(g));
}
/** The rest of this day. */
export function nextDay(g: Game): Report {
  const rep = nothing();
  if (g.phase !== 'play' || g.choice) return rep;
  do merge(rep, nextHour(g)); while (g.hour > 0);
  return rep;
}
/** What each person feels, from where they live and work now. */
export function feelingsIn(g: Game, e: Economy) {
  const job = new Map<number, boolean>(), boss = new Set(Object.values(e.bosses).flat().map(p => p.id)), beds = new Set(g.crew.slice(0, Math.floor(e.housing)).map(p => p.id));
  for (const b of g.buildings) for (const p of e.jobs[b.id] || []) job.set(p.id, fits(p, b));
  return (p: Person) => feelings(g, p, { job: job.has(p.id), field: job.get(p.id), boss: boss.has(p.id), homeless: !beds.has(p.id) });
}
function dayEnds(g: Game): Report {
  const part = 1 / DAYS, rep = nothing();
  const e = economy(g), trouble = DIFFICULTY[g.difficulty].trouble;

  for (const s of STOCKS) g.stock[s] = Math.max(0, g.stock[s] + (e.delta[s] - Object.values(e.yards).reduce((n, y) => n + (y[s] || 0), 0)) * part);
  for (const b of g.buildings) if (e.yards[b.id]) for (const s of STOCKS) if (e.yards[b.id][s]) (b.out ||= {})[s] = (b.out[s] || 0) + e.yards[b.id][s]! * part;
  g.charge = e.charge;
  g.funds += income(g) * part;

  // People
  const { water, oxygen, food } = e.short;
  for (const s of ['water', 'oxygen', 'food'] as const) if (e.short[s] > 0.01) rep.shortage.push(s);
  const crowd = Math.max(0, g.people - e.housing) / Math.max(1, g.people);
  g.health += part * ((oxygen + water + food > 0.01 ? 0 : 3) + Math.min(5, e.care * 12 / Math.max(12, g.people)) + (has(g, 'medicine') ? 1.5 : 0) + (has(g, 'gravity') ? 1.5 : 0)
    - oxygen * 65 - water * 40 - food * 22 - crowd * 9);
  g.health = Math.max(0, Math.min(100, g.health));
  const target = 62 + Math.min(32, e.morale * 22 / Math.max(10, g.people)) + dietMorale(g, e) + FUN[e.fun.length] + (has(g, 'biosphere') ? 5 : 0) - crowd * 45 - (g.storm ? 8 : 0)
    - (food + water + oxygen > 0.01 ? 25 : 0) - (g.health < 50 ? 12 : 0);
  g.morale += (Math.max(0, Math.min(100, target)) - g.morale) * (1 - 0.82 ** part);
  g.dying = g.health < 30 ? (g.dying || 0) + part * Math.max(1, g.people * (0.08 + (30 - g.health) / 30 * 0.3)) : 0;
  if (g.dying >= 1) {
    rep.died = Math.min(g.people, Math.floor(g.dying)); g.dying -= rep.died;
    const gone = lose(g, rep.died);
    g.deaths += rep.died; g.morale = Math.max(0, g.morale - 8);
    const why = oxygen > 0.01 ? 'There was not enough air.' : water > 0.01 ? 'There was not enough water.' : food > 0.01 ? 'There was not enough food.' : 'Their health was too poor.';
    say(g, namesOf(gone) + (rep.died === 1 ? ' has' : ' have') + ' died. ' + why, 'bad');
  }
  if (g.people >= 8 && g.people < e.housing && g.health > 60 && g.morale > 55 && g.buildings.some(b => b.type === 'med' && e.run[b.id]?.rate > 0)) {
    g.birthPool += part * g.people * 0.0035 * (has(g, 'medicine') ? 2 : 1) * (has(g, 'gravity') ? 1.5 : 1);
    while (g.birthPool >= 1) {
      g.birthPool--; g.births++; rep.born++;
      const child = { ...makePerson(g, null), born: true, home: 'Mars' };
      add(g, [child]);
      say(g, g.births === 1 ? child.name + ' is the first child born on Mars!' : child.name + ' was born.', 'good');
    }
  }

  daily(g, feelingsIn(g, e));

  // Experience: working in your own field at the end of the month teaches; builders learn while they supervise.
  if (g.day === DAYS - 1) {
  for (const b of g.buildings) for (const p of e.jobs[b.id] || []) if (fits(p, b) && e.run[b.id].rate > 0) learn(g, p);
  for (const p of new Set(Object.values(e.bosses).flat())) if (p.skill === 'builder') learn(g, p);
  }

  for (const b of g.buildings) if (b.grow && e.run[b.id]?.why === 'New crop growing' && (b.grow = b.grow - part < 1e-6 ? 0 : b.grow - part) === 0) say(g, `The ${CROPS[cropOf(b)].name.toLowerCase()} are ready to harvest.`, 'good');

  g.making += e.robots * part;
  while (g.making >= 1) { g.making--; g.robots++; say(g, 'The factory has finished a new robot. You have ' + g.robots + '.', 'good'); }

  // Research
  g.science += e.science * part;
  if (g.research && g.science >= TECHS[g.research].cost) {
    g.science -= TECHS[g.research].cost;
    g.techs.push(g.research); rep.tech.push(g.research);
    say(g, 'Research done: ' + TECHS[g.research].name + '.', 'good');
    g.research = null;
  }

  const month = ++g.day >= DAYS;
  if (month) { g.day = 0; g.turn++; }

  // Weather
  if (g.storm) {
    g.storm.left -= part;
    if (g.storm.left < 1e-6) {
      g.storm = null; rep.stormEnd = true; g.stormsPassed = ((g.stormsPassed as number) || 0) + 1;
      say(g, 'The dust has settled.', 'good');
    }
  } else if (g.turn > 5 && chance(g, (stormSeason(g.turn) ? 0.13 : 0.012) * trouble * part)) {
    g.storm = { left: randInt(g, 1, trouble > 1 ? 4 : 3), strength: Math.min(0.92, 0.45 + rand(g) * 0.35 + (trouble > 1 ? 0.12 : 0)) };
    rep.stormStart = true;
    say(g, 'A dust storm rolls in. Solar power drops by ' + Math.round(g.storm.strength * 100) + '%.', 'bad');
  }

  // Breakdowns and repairs
  const hands = g.crew.reduce((n, p) => n + (p.skill === 'engineer' ? p.rank : 0), 0), watch = 1 - 0.4 * Math.min(1, hands / Math.max(4, g.buildings.length * 0.4));
  for (const b of g.buildings) {
    const wear = b.level === 1 && b.type !== 'dome' ? 0.5 : 1;       // half the machinery
    if (!running(b) || b.broken || b.type === 'hub' || b.type === 'pad' || b.type === 'depot' || b.type === 'road') continue;
    if (chance(g, part * 0.016 * wear * watch * trouble * (g.storm ? 1.8 : 1) * (has(g, 'upkeep') ? 0.5 : 1))) {
      const d = BUILDINGS[b.type];
      b.broken = true; b.fault = rand(g) * (d.mech + d.elec) < d.mech ? 'mech' : 'elec';
      const need = repairCost(b), kind = CARGO[b.fault].name.toLowerCase();
      if (g.autoRepair && repair(g, b)) { say(g, BUILDINGS[b.type].name + ' broke down. ' + (g.robots ? 'A robot is bringing ' : 'It was fixed with ') + need + ' ' + kind + '.'); continue; }
      rep.broke.push(b);
      say(g, BUILDINGS[b.type].name + ' has broken down. It needs ' + need + ' ' + kind + '.', 'bad');
    }
  }
  if (g.autoRepair) for (const b of g.buildings) if (b.broken && !rep.broke.includes(b)) repair(g, b);

  // Ships
  const pads = g.buildings.filter(b => b.type === 'pad' && !b.todo), pad = pads.length > 0;
  for (const s of g.ships) {
    if (month && s.left === g.turn && s.due > g.turn) say(g, s.name + ' has left Earth.');
    if (s.landed || g.turn < s.due) continue;
    s.landed = true; rep.landed.push(s);
    let k = pad ? 1.2 : 1;
    let spare = s.spare || 0;
    if (s.hard) { k = 0.6; say(g, s.name + ' came down hard with its tanks nearly dry. Part of the cargo is lost.', 'bad'); }
    else if (!pad && s.name !== 'Ares 2' && chance(g, 0.12 * trouble)) {
      if (spare >= 2) { spare -= 2; say(g, s.name + ' used spare fuel to pick a smoother place to land.', 'good'); }
      else { k = 0.6; say(g, s.name + ' landed hard on open ground. Part of the cargo is lost.', 'bad'); }
    }
    // One ship to a pad. Any others come down beside it, guided in just as safely.
    const free = pads.find(p => !rep.landed.some(o => o.at === p.id)), place: Building | Heap = free || { id: g.nextId++, ...landingSpot(g, pads[0]) };
    if (!free) g.heaps.push(place);
    const out: Load = {}; s.at = place.id; muster(g);
    if (spare) out.oxygen = spare * 2;       // spare fuel is mostly liquid oxygen
    const list: string[] = [];
    for (const c of Object.keys(s.cargo) as CargoId[]) {
      const n = c === 'crew' ? s.cargo[c]! : Math.round(s.cargo[c]! * k);
      if (!n) continue;
      if (c === 'crew') {
        const h = Math.max(20, landingHealth(s.due - s.left) - (s.worn || 0));
        const was = g.health; g.health = (g.health * g.people + h * n) / (g.people + n);
        for (const p of g.crew) p.dh = (p.dh || 0) + was - g.health; for (const p of s.aboard) p.dh = h - g.health;
        add(g, s.aboard); welcome(g, s.aboard, place);
      } else if (c === 'robot') { g.robots += n; for (let i = 0; i < n; i++) g.bots.push({ at: place.id, far: 0, gone: 0 }); }
      else out[c as Stock] = (out[c as Stock] || 0) + n;
      list.push(n + ' ' + CARGO[c].name.toLowerCase());
    }
    if (spare) list.push(spare * 2 + ' oxygen from the spare fuel');
    if (Object.keys(out).length) pour(out, place.out ||= {});
    say(g, s.name + ' has landed with ' + list.join(', ') + '.', 'good');
  }
  g.ships = g.ships.filter(s => !s.landed);

  if (month && windowOpen(g.turn) && !windowOpen(g.turn - 1)) {
    rep.windowOpened = true;
    say(g, 'Earth and Mars line up well now. Ships can carry the most.', 'info');
  }

  const e2 = economy(g);
  for (const m of MILESTONES)
    if (!g.milestones.includes(m.id) && m.test(g, e2)) {
      g.milestones.push(m.id); g.funds += m.funds; rep.milestone.push(m.text);
      say(g, m.text + '. Earth sends ' + m.funds + ' M.', 'good');
    }
  maybeTrouble(g, 0.07 * trouble * part);
  if (g.people > 0 && g.turn > 3) maybeEvent(g, (0.085 + 0.002 * g.techs.length) * (0.6 + 0.4 * trouble) * part);

  if (month) {
  const ok = selfSufficient(g, e2);
  if (g.people >= GOAL_PEOPLE && ok.food && ok.power && ok.parts) g.selfStreak++;
  else if (!g.storm) g.selfStreak = 0;       // a storm only pauses the count
  for (const k of ['people', 'water', 'oxygen', 'food'] as const) g.history[k].push(Math.round(k === 'people' ? g.people : g.stock[k]));
  }

  if (g.people <= 0) { g.phase = 'lost'; g.choice = null; say(g, 'The colony has fallen silent.', 'bad'); }
  else if (g.selfStreak >= GOAL_MONTHS && !g.endless) {
    g.phase = 'won'; g.choice = null;
    say(g, 'The colony no longer needs Earth. Mars is home.', 'good');
  }
  return rep;
}
/** A whole month, for tests and the bot. `ask` answers what comes up on the way; without it, time stops there. */
export function endTurn(g: Game, ask?: (g: Game) => void): Report {
  const all = nextDay(g);
  while (g.day && g.phase === 'play') {
    if (g.choice) { if (!ask) break; ask(g); if (g.choice) break; }
    merge(all, nextDay(g));
  }
  return all;
}
