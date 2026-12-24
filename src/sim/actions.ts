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

// What the player can do. Each check returns '' when allowed, else the reason.
import { DOMES, domeWall, BUILDINGS, BuildingId, CARGO, CargoId, CropId, LEVEL_COST, MAX_LEVEL, SHIP_PRICE, SOW, SKILLS, SKILL_ORDER, SkillId, TECHS, TechId } from './data';
import { crewOf, cropOf } from './economy';
import { Building, Game, Ship, buildingAt, apart, domeGround, domeOver, domeSize, has, running, say } from './state';
import { Hex, around, dist, key } from './hex';
import { dateText } from './orbits';
import { flight } from './transfer';
import { mixedSkills, recruit } from './people';

export const REACH = 2;
/** Work to blow up a dome that came as a kit. */
const KIT_WORK = 4;
/** Free plots inside the domes. */
export const plotsIn = (g: Game, b: Building) => around(b, b.level).filter(h => !buildingAt(g, h.q, h.r)).length;
export const plots = (g: Game) => g.buildings.filter(b => b.type === 'dome').reduce((n, b) => n + plotsIn(g, b), 0);
/** For a dome, the cost of a new one of that size; for the rest, of going up to that level. */
export function buildCost(type: BuildingId, level = 1) {
  if (type === 'dome') { const { metals, mech, elec, work } = DOMES[level]!; return { metals, mech, elec, work }; }
  const d = BUILDINGS[type], k = LEVEL_COST[level];
  return { metals: Math.round(d.metals * k), mech: Math.round(d.mech * k), elec: Math.round(d.elec * k), work: Math.round(d.work * k) };
}
export function upgradeCost(b: Building) {
  const c = buildCost(b.type, b.level + 1);
  if (b.type === 'dome') { const now = buildCost('dome', b.level); c.metals -= now.metals; c.mech -= now.mech; c.elec -= now.elec; c.work -= now.work; }
  return c;
}
function afford(g: Game, c: { metals: number; mech: number; elec: number }): string {
  if (g.stock.metals < c.metals) return 'Needs ' + c.metals + ' metals';
  if (g.stock.mech < c.mech) return 'Needs ' + c.mech + ' mechanical parts';
  if (g.stock.elec < c.elec) return 'Needs ' + c.elec + ' electrical parts';
  return '';
}
export function canBuildType(g: Game, type: BuildingId, size = 1): string {
  if (type === 'dome' && size === 1 && g.kits > 0) return '';
  const d = BUILDINGS[type];
  if (d.tech && !has(g, d.tech)) return 'Research ' + TECHS[d.tech].name + ' first';
  return afford(g, buildCost(type, size));
}
/** Is there room for a dome of this size, or for `grown` to grow to it? */
function domeRoom(g: Game, at: Hex, size: number, grown?: Building): string {
  if (!domeGround(g, at, size)) return `Needs ${DOMES[size]!.plots + 1} tiles without cliffs`;
  const wall = domeWall(size) + 0.33;
  if (g.buildings.some(b => b !== grown && b.type === 'dome' && apart(b, at) < wall + domeWall(domeSize(b)))) return 'Too close to another dome';
  if (g.buildings.some(b => b !== grown && dist(b, at) <= size && !BUILDINGS[b.type].indoor && b.type !== 'green')) return 'Something in the way that must stand outside';
  return '';
}
export function canPlace(g: Game, type: BuildingId, q: number, r: number, size = 1): string {
  const t = g.tiles[key(q, r)], d = BUILDINGS[type];
  if (!t) return 'Outside the survey area';
  if (buildingAt(g, q, r)) return 'Already built on';
  const cover = domeOver(g, q, r), reach = type === 'dome' ? REACH + size : REACH;
  if (t.terrain === 'mountain' || t.terrain === 'crater' && type !== 'dome' && !cover) return 'Too steep to build on';
  if (d.terrain === 'ice' && t.terrain !== 'ice') return 'Needs buried ice';
  if (d.terrain === 'ore' && t.terrain !== 'ore') return 'Needs metal ore';
  if (d.terrain === 'tube' && t.terrain !== 'tube') return 'Needs a lava tube';
  if (type === 'dome') {
    const no = domeRoom(g, t, size);
    if (no) return no;
  } else if (!cover && g.buildings.some(b => b.type === 'dome' && b.upgrading && dist(b, t) <= domeSize(b))) return 'A dome is growing over this';
  else if (d.indoor && !cover) return 'Stands inside an air dome';
  else if (cover && !d.indoor && type !== 'green') return 'Stands outside the domes';
  if (!g.buildings.some(b => dist(b, t) <= reach)) return 'Too far: build within ' + reach + ' tiles of the colony';
  return '';
}
export function build(g: Game, type: BuildingId, q: number, r: number, size = 1): Building | null {
  if (g.phase === 'landing' || type === 'hub' || canBuildType(g, type, size) || canPlace(g, type, q, r, size)) return null;
  if (type !== 'dome') size = 1;
  const kit = type === 'dome' && size === 1 && g.kits > 0, c = kit ? { metals: 0, mech: 0, elec: 0, work: KIT_WORK } : buildCost(type, size);
  if (kit) g.kits--;
  g.stock.metals -= c.metals; g.stock.mech -= c.mech; g.stock.elec -= c.elec;
  const work = c.work * (g.tiles[key(q, r)].terrain === 'rough' ? 1.5 : 1);
  const b: Building = { id: g.nextId++, type, q, r, level: size, todo: work, total: work, upgrading: false, on: true, broken: false };
  if (kit) b.kit = true;
  g.buildings.push(b);
  return b;
}
export function canUpgrade(g: Game, b: Building): string {
  if (b.type === 'hub' || b.type === 'pad') return 'Cannot be upgraded';
  if (b.todo > 0) return 'Work in progress';
  if (b.level >= MAX_LEVEL) return b.type === 'dome' ? 'As large as they get' : 'Fully upgraded';
  if (b.type === 'dome') return domeRoom(g, b, b.level + 1, b) || afford(g, upgradeCost(b));
  if (b.level === 2 && !has(g, 'modular')) return 'Research Modular expansion first';
  return afford(g, upgradeCost(b));
}
export function upgrade(g: Game, b: Building): boolean {
  if (canUpgrade(g, b)) return false;
  const c = upgradeCost(b);
  g.stock.metals -= c.metals; g.stock.mech -= c.mech; g.stock.elec -= c.elec;
  b.todo = b.total = c.work; b.upgrading = true;
  return true;
}
/** Which kind of part a broken building needs. */
export const faultOf = (b: Building) => b.fault || (BUILDINGS[b.type].mech ? 'mech' : 'elec');
/** Sow another crop. Free while the greenhouse is being built; else the first harvest takes a while. */
export function setCrop(g: Game, b: Building, crop: CropId): boolean {
  const old = cropOf(b);
  if (b.type !== 'green' || crop === old) return false;
  if (b.todo > 0 && !b.upgrading) { b.crop = crop; return true; }
  // Changing your mind within the month costs nothing extra.
  if (b.before?.turn !== g.turn) b.before = { crop: old, grow: b.grow || 0, turn: g.turn };
  b.crop = crop; b.grow = crop === b.before.crop ? b.before.grow : SOW;
  return true;
}
export const repairCost = (b: Building) => b.level;
export function repair(g: Game, b: Building): boolean {
  if (!b.broken || g.stock[faultOf(b)] < repairCost(b)) return false;
  g.stock[faultOf(b)] -= repairCost(b); b.broken = false; delete b.fault;
  return true;
}
/** Why a building cannot be taken down, if so. */
export const cannotRemove = (g: Game, b: Building) => (b.type === 'dome' && g.buildings.some(x => x !== b && domeOver(g, x.q, x.r) === b) ? 'Clear what stands inside first' : '');
export function demolish(g: Game, b: Building): boolean {
  if (b.type === 'hub' || cannotRemove(g, b)) return false;
  // An unfinished building gives everything back, a finished one half its metals.
  const c = buildCost(b.type, b.type === 'dome' ? b.level : 1), fresh = b.todo > 0 && !b.upgrading;
  if (fresh && b.kit) { g.kits++; c.metals = c.mech = c.elec = 0; }
  g.stock.metals += fresh ? c.metals : Math.floor(c.metals / 2);
  if (fresh) { g.stock.mech += c.mech; g.stock.elec += c.elec; }
  g.buildings.splice(g.buildings.indexOf(b), 1);
  for (const p of g.crew) if (p.pin === b.id) delete p.pin;
  return true;
}
export function canResearch(g: Game, t: TechId): string {
  if (has(g, t)) return 'Known';
  const miss = (TECHS[t].needs || []).filter(n => !has(g, n));
  return miss.length ? 'Needs ' + miss.map(n => TECHS[n].name).join(', ') : '';
}
export function setResearch(g: Game, t: TechId): boolean {
  if (canResearch(g, t)) return false;
  g.research = t;
  return true;
}
export type Manifest = Partial<Record<CargoId, number>>;   // in lots
export type Team = Partial<Record<SkillId, number>>;
export const teamSize = (t: Team) => SKILL_ORDER.reduce((n, s) => n + (t[s] || 0), 0);
/** Price of a tonne of spare fuel, M. */
export const SPARE_PRICE = 1;
/** How far ahead a ship can be booked. */
export const AHEAD = 30;
export function shipCost(g: Game, m: Manifest, spare = 0) {
  let mass = spare, price = SHIP_PRICE * (has(g, 'fuel') ? 0.67 : 1) + spare * SPARE_PRICE;
  for (const c of Object.keys(m) as CargoId[]) { mass += CARGO[c].mass * m[c]!; price += CARGO[c].price * m[c]!; }
  return { mass, price: Math.round(price) };
}
export function canLaunch(g: Game, depart: number, months: number, m: Manifest, spare = 0): string {
  if (depart < g.turn || depart > g.turn + AHEAD) return 'Pick a month from now on';
  const c = shipCost(g, m, spare), most = flight(depart, months).cargo;
  if (most <= 0) return 'No ship can make that flight';
  if (c.mass <= spare) return 'The ship is empty';
  if (c.mass > most) return 'Too heavy for this flight';
  if (c.price > g.funds) return 'Costs more than you have';
  return '';
}
/** Launch now, or book a ship for a later month. `team` says who the colonists are. */
export function launch(g: Game, depart: number, months: number, m: Manifest, team: Team = mixedSkills(m.crew || 0), spare = 0): boolean {
  if (teamSize(team) !== (m.crew || 0) || canLaunch(g, depart, months, m, spare)) return false;
  const { price: paid, mass: load } = shipCost(g, m, spare);
  g.funds -= paid;
  const cargo: Manifest = {};
  for (const c of Object.keys(m) as CargoId[]) if (m[c]) cargo[c] = m[c]! * CARGO[c].lot;
  const n = 3 + ((g.shipCount as number) || 0);
  g.shipCount = n - 2;
  const ship: Ship = { id: g.nextId++, name: 'Ares ' + n, left: depart, months, due: depart + months, paid, aboard: [], cargo, spare, load };
  g.ships.push(ship);
  for (const s of SKILL_ORDER) for (let i = 0; i < (team[s] || 0); i++) ship.aboard.push(recruit(g, s));
  say(g, depart > g.turn ? ship.name + ' is booked to leave Earth in ' + dateText(depart) + '.' : ship.name + ' has left Earth.', 'info');
  return true;
}
/** Call off a booked ship before it leaves, for all the money back. */
export function cancelShip(g: Game, id: number): boolean {
  const s = g.ships.find(x => x.id === id);
  if (!s || s.left <= g.turn) return false;
  g.funds += s.paid; g.ships.splice(g.ships.indexOf(s), 1);
  say(g, s.name + ' was called off.');
  return true;
}
/** Send a person to a building by hand, or null to let the colony decide. */
export function sendTo(g: Game, person: number, building: number | null): boolean {
  const p = g.crew.find(x => x.id === person);
  if (!p || p.born) return false;
  if (building === null) delete p.pin; else p.pin = building;
  return true;
}
/** Jobs in a field, counting every finished building. */
export const jobsFor = (g: Game, s: SkillId) => g.buildings.filter(b => running(b) && SKILLS[s].at.includes(b.type)).reduce((n, b) => n + crewOf(b), 0);
