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
import { BUILDINGS, BuildingId, CARGO, CargoId, CropId, DIFFICULTY, DOMES, SHIP_PRICE, SIZE_COST, SKILLS, SKILL_ORDER, SOW, SkillId, TECHS, TILES, TechId, domeWall, sizesOf, techsFor, usual } from './data';
import { crewOf, cropOf } from './economy';
import { Building, Game, REACH, Ship, Tile, buildingAt, cover, domeGround, domeOver, domeSize, has, layout, running, say, share, tilesOf, touch, lastInLine, queue } from './state';
import { fixing, muster, pour, units } from './robots';
import { Hex, apart, around, cheapest, footprint, key, neighbours, within } from './hex';
import { dateText } from './orbits';
import { Flight, flight } from './transfer';
import { mixedSkills, recruit } from './people';

/** Work to blow up a dome that came as a kit. */
const KIT_WORK = 4;
/** Free tiles inside the domes. */
export const plotsIn = (g: Game, b: Building) => tilesOf(b).filter(h => !buildingAt(g, h.q, h.r)).length;
export const plots = (g: Game) => g.buildings.filter(b => b.type === 'dome').reduce((n, b) => n + plotsIn(g, b), 0);
export interface Price { metals: number; mech: number; elec: number; work: number }
/** The cost of a new building of this size. */
export function buildCost(type: BuildingId, size = usual(type)): Price {
  if (type === 'dome') { const { metals, mech, elec, work } = DOMES[size]; return { metals, mech, elec, work }; }
  const d = BUILDINGS[type], k = SIZE_COST[size];
  return { metals: Math.round(d.metals * k), mech: Math.round(d.mech * k), elec: Math.round(d.elec * k), work: Math.round(d.work * k) };
}
/** Growing by one size costs the difference. */
export function upgradeCost(b: Building): Price {
  const c = buildCost(b.type, b.level + 1), now = buildCost(b.type, b.level);
  return { metals: c.metals - now.metals, mech: c.mech - now.mech, elec: c.elec - now.elec, work: c.work - now.work };
}
function afford(g: Game, c: Price): string {
  if (g.stock.metals < c.metals) return 'Needs ' + c.metals + ' metals';
  if (g.stock.mech < c.mech) return 'Needs ' + c.mech + ' mechanical parts';
  if (g.stock.elec < c.elec) return 'Needs ' + c.elec + ' electrical parts';
  return '';
}
/** The first technology still missing for this size, if any. */
export const lacks = (g: Game, type: BuildingId, size: number) => techsFor(type, size).find(t => !has(g, t));
const known = (g: Game, type: BuildingId, size: number) => { const t = lacks(g, type, size); return t ? 'Research ' + TECHS[t].name + ' first' : ''; };
export function canBuildType(g: Game, type: BuildingId, size = usual(type)): string {
  if (type === 'dome' && size === 1 && g.kits > 0) return '';
  return known(g, type, size) || afford(g, buildCost(type, size));
}
/** Is there room for a dome of this size, or for `own` to grow to it? */
function domeRoom(g: Game, at: Hex, size: number, own?: Building): string {
  if (!domeGround(g, at, size)) return `A dome this size needs a circle ${Math.round(domeWall(size) * 2 + 1)} tiles wide without cliffs`;
  if (g.buildings.some(b => b !== own && b.type === 'dome' && apart(b, at) < domeWall(size) + domeWall(domeSize(b)) + 0.6)) return 'Too close to another dome';
  const l = layout(g);
  if (within(at, domeWall(size) + 0.42).some(h => { const k = key(h.q, h.r), b = l.at.get(k); return !!b && b.type !== 'road' && b !== own && (!own || l.roof.get(k) !== own); })) return 'Something in the way';
  return '';
}
/** Why a building cannot cover these tiles, if so. `own`: the one that wants to grow. */
function noRoom(g: Game, type: BuildingId, tiles: Hex[], own?: Building): string {
  const l = layout(g), d = BUILDINGS[type], inside = l.roof.get(key(tiles[0].q, tiles[0].r));
  for (const h of tiles) {
    const k = key(h.q, h.r), t = g.tiles[k], over = l.roof.get(k), there = l.at.get(k);
    if (!t) return 'Outside the survey area';
    if (there && there !== own && (there.type !== 'road' || type === 'road')) return there.type === 'dome' ? 'The square stays free' : 'Already built on';
    if (t.terrain === 'mountain' || t.terrain === 'crater' && !over) return 'Too steep to build on';
    if (over?.down) return 'This dome is being taken down';
    if (g.heaps.some(p => p.out && p.q === h.q && p.r === h.r)) return 'Cargo lies here until robots have brought it in';
    if (d.indoor && !over) return l.wall.has(k) ? 'The dome wall is in the way' : 'Stands inside an air dome';
    if (over && !d.indoor && type !== 'green') return 'Stands outside the domes';
    if (over !== inside || l.wall.has(k)) return 'The dome wall is in the way';
  }
  if (d.terrain && share(g, tiles, d.terrain) === 0) return d.terrain === 'ice' ? 'Needs buried ice under at least one tile' : d.terrain === 'ore' ? 'Needs metal ore under at least one tile' : 'Needs a lava tube under at least one tile';
  return tiles.some(h => l.reach.has(key(h.q, h.r))) ? '' : 'Too far: build within ' + REACH + ' tiles of the colony';
}
export interface Fit { turn: number; why: string; tiles: Hex[] }
/** How a building would stand with its first tile here. Without a turn, the one that fits best is found. */
export function fit(g: Game, type: BuildingId, q: number, r: number, size = usual(type), turn?: number): Fit {
  const at = { q, r };
  if (type === 'dome') {
    const tiles = cover(type, at, size), l = layout(g), k = key(q, r);
    const why = !g.tiles[k] ? 'Outside the survey area' : !tiles.some(h => l.reach.has(key(h.q, h.r))) ? 'Too far: build within ' + REACH + ' tiles of the colony' : domeRoom(g, at, size);
    return { turn: 0, tiles, why };
  }
  const n = TILES[type][size], kind = BUILDINGS[type].terrain;
  let best: Fit | null = null, most = -1, first: Fit | null = null;
  for (const a of turn !== undefined ? [turn] : n === 1 || n === 7 ? [0] : [0, 1, 2, 3, 4, 5]) {
    const tiles = footprint(at, n, a), f = { turn: a, tiles, why: noRoom(g, type, tiles) };
    // Say what is wrong with the way that comes closest: most ways fail on the same thing.
    if (!first || first.why.startsWith('Needs')) first = f;
    if (f.why) continue;
    const yields = kind ? share(g, tiles, kind) : 0;
    if (yields > most) { best = f; most = yields; }
    if (!kind) break;
  }
  return best || first!;
}
export const canPlace = (g: Game, type: BuildingId, q: number, r: number, size?: number, turn?: number): string => fit(g, type, q, r, size, turn).why;
/** Everywhere this could stand now. */
export function places(g: Game, type: BuildingId, size?: number, turn?: number): Tile[] {
  // Its first tile is at most three steps from one within reach, or a dome's radius.
  const l = layout(g), near = new Set<string>(), n = type === 'dome' ? Math.ceil(DOMES[size ?? 1].reach) : 2;
  for (const k of l.reach) { const [q, r] = k.split(',').map(Number); if (!neighbours({ q, r }).every(h => l.reach.has(key(h.q, h.r)))) for (const h of around({ q, r }, n)) near.add(key(h.q, h.r)); else near.add(k); }
  return Object.values(g.tiles).filter(t => near.has(key(t.q, t.r)) && !canPlace(g, type, t.q, t.r, size, turn));
}
export const anyPlace = (g: Game, type: BuildingId, size?: number) => Object.values(g.tiles).some(t => !canPlace(g, type, t.q, t.r, size));
/** Paid for, but it still lies in the stores until robots have carried it over. */
function haul(b: Building, c: { metals: number; mech: number; elec: number }) {
  delete b.got; delete b.need;
  if (c.metals + c.mech + c.elec > 0) b.need = { metals: c.metals, mech: c.mech, elec: c.elec };
}
export function build(g: Game, type: BuildingId, q: number, r: number, size = usual(type), turn?: number): Building | null {
  if (type === 'road') return buildRoad(g, [{ q, r }]);
  if (g.phase === 'landing' || type === 'hub' || !TILES[type][size] || canBuildType(g, type, size)) return null;
  const f = fit(g, type, q, r, size, turn);
  if (f.why) return null;
  const kit = type === 'dome' && size === 1 && g.kits > 0, c = kit ? { metals: 0, mech: 0, elec: 0, work: KIT_WORK } : buildCost(type, size);
  if (kit) g.kits--;
  g.stock.metals -= c.metals; g.stock.mech -= c.mech; g.stock.elec -= c.elec;
  const work = c.work * (1 + 0.5 * f.tiles.filter(h => g.tiles[key(h.q, h.r)].terrain === 'rough').length / f.tiles.length);
  const b: Building = { id: g.nextId++, type, q, r, turn: f.turn, level: size, todo: work, total: work, upgrading: false, on: true, broken: false };
  if (kit) b.kit = true;
  b.line = lastInLine(g); haul(b, c);
  clearRoad(g, type === 'dome' ? within(b, domeWall(size) + 0.42) : f.tiles); g.buildings.push(b); touch(g);
  return b;
}
/** A new building takes the place of the road under it. */
function clearRoad(g: Game, tiles: Hex[]) {
  const gone = new Set(tiles.map(h => key(h.q, h.r)));
  for (const b of g.buildings.filter(x => x.path)) {
    const left = b.path!.filter(h => !gone.has(key(h.q, h.r))); if (left.length === b.path!.length) continue;
    if (!left.length) { remove(g, b); continue; }
    if (b.todo) { b.todo *= left.length / b.path!.length; b.total *= left.length / b.path!.length; }
    b.path = left; b.q = left[0].q; b.r = left[0].r;
  }
}
/** The tiles of a new road between two tiles, which may have something on them; or none if there is no way. Roads that exist already are used. */
export function routeRoad(g: Game, a: Hex, z: Hex): Hex[] {
  const l = layout(g), id = (h: Hex) => key(h.q, h.r), end = (h: Hex) => { const b = l.at.get(id(h)); return b && b.type !== 'road' && b.type !== 'dome' ? tilesOf(b) : [h]; };
  const from = end(a), to = new Set(end(z).map(id)), road = (h: Hex) => l.at.get(id(h))?.type === 'road', free = (h: Hex) => !noRoom(g, 'road', [h]);
  const found = cheapest<Hex>(from, id, h => neighbours(h).filter(o => g.tiles[id(o)] && (to.has(id(o)) || road(o) || free(o))).map((o): [Hex, number] => [o, road(o) ? 1 : 3]), h => to.has(id(h)));
  return found ? [...(from.length === 1 ? from : []), ...found.way].filter(h => g.tiles[id(h)] && free(h)) : [];
}
export function buildRoad(g: Game, path: Hex[]): Building | null {
  if (g.phase === 'landing' || !path.length || path.some(h => noRoom(g, 'road', [h]))) return null;
  const work = BUILDINGS.road.work * path.reduce((n, h) => n + (g.tiles[key(h.q, h.r)].terrain === 'rough' ? 1.5 : 1), 0);
  const b: Building = { id: g.nextId++, type: 'road', q: path[0].q, r: path[0].r, path: path.map(h => ({ q: h.q, r: h.r })), turn: 0, level: 2, todo: work, total: work, upgrading: false, on: true, broken: false };
  b.line = lastInLine(g); g.buildings.push(b); touch(g);
  return b;
}
/** Where a building could stand one size bigger, over the tiles it has now; or why it cannot. */
function growth(g: Game, b: Building): { next?: Building['next']; why: string } {
  const now = tilesOf(b), kind = BUILDINGS[b.type].terrain;
  let next: Building['next'], most = -1, why = '';
  for (const at of now) for (let i = 0; i < 6; i++) {
    const turn = (b.turn + i) % 6, tiles = cover(b.type, at, b.level + 1, turn);
    if (!now.every(h => tiles.some(o => o.q === h.q && o.r === h.r))) continue;
    const no = noRoom(g, b.type, tiles, b);
    if (no) { why ||= no; continue; }
    const yields = kind ? share(g, tiles, kind) : 0;
    if (yields > most) { most = yields; next = { q: at.q, r: at.r, turn }; }
  }
  return next ? { next, why: '' } : { why: why ? 'No room beside it: ' + why.toLowerCase() : 'No room beside it' };
}
export function canUpgrade(g: Game, b: Building): string {
  const top = Math.max(...sizesOf(b.type));
  if (sizesOf(b.type).length < 2) return 'Comes in one size';
  if (b.todo > 0) return 'Work in progress';
  if (b.level >= top) return 'As large as they get';
  return known(g, b.type, b.level + 1) || (b.type === 'dome' ? domeRoom(g, b, b.level + 1, b) : growth(g, b).why) || afford(g, upgradeCost(b));
}
export function upgrade(g: Game, b: Building): boolean {
  if (canUpgrade(g, b)) return false;
  const c = upgradeCost(b);
  if (b.type !== 'dome') b.next = growth(g, b).next;
  g.stock.metals -= c.metals; g.stock.mech -= c.mech; g.stock.elec -= c.elec;
  b.line = lastInLine(g); b.todo = b.total = c.work; b.upgrading = true; haul(b, c); if (b.next) clearRoad(g, cover(b.type, b.next, b.level + 1, b.next.turn)); else if (b.type === 'dome') clearRoad(g, within(b, domeWall(b.level + 1) + 0.42)); touch(g);
  return true;
}
/** Move something under construction to this place in the queue. */
export function moveInLine(g: Game, b: Building, to: number): boolean {
  const list = queue(g), from = list.indexOf(b);
  to = Math.max(0, Math.min(list.length - 1, to));
  if (from < 0 || from === to) return false;
  list.splice(from, 1); list.splice(to, 0, b); list.forEach((x, i) => { x.line = i; });
  return true;
}
/** Off the map. What lay here, and whoever stands here, stay on the spot. */
function remove(g: Game, b: Building, left: Partial<Record<'metals' | 'mech' | 'elec', number>> = {}) {
  const out = { ...b.out }; pour(left, out); pour(b.got, out); if (b.fix) pour(b.fix, g.stock);
  g.buildings.splice(g.buildings.indexOf(b), 1); touch(g);
  if (!g.robots) pour(out, g.stock);
  else g.heaps.push({ id: b.id, q: b.q, r: b.r, ...(units(out) > 0 ? { out } : {}) });
  for (const p of g.crew) if (p.pin === b.id) delete p.pin;
}
/** The work is done: a building stands as it was planned, or is gone. */
export function finish(g: Game, b: Building) {
  if (b.down) { remove(g, b, { metals: Math.floor(buildCost(b.type, b.level).metals / 2) }); return; }
  b.todo = 0; delete b.line; delete b.need; delete b.got;
  if (b.upgrading) { b.upgrading = false; b.level++; if (b.next) Object.assign(b, b.next); delete b.next; }
  touch(g);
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
export const repairCost = (b: Building) => Math.max(1, b.level - 1);
/** Pay for the part. A robot brings it and puts it in; without robots people do it at once. */
export function repair(g: Game, b: Building): boolean {
  if (!b.broken || fixing(g, b) || g.stock[faultOf(b)] < repairCost(b)) return false;
  g.stock[faultOf(b)] -= repairCost(b);
  if (g.robots) b.fix = { [faultOf(b)]: repairCost(b) }; else { b.broken = false; delete b.fault; }
  return true;
}
/** Why a building cannot be taken down, if so. */
export const cannotRemove = (g: Game, b: Building) => (b.type === 'dome' && g.buildings.some(x => x !== b && domeOver(g, x.q, x.r) === b) ? 'Clear what stands inside first' : '');
/** Taking a finished building down takes two fifths of the work of building it, and gives back half its metals. An unfinished one is called off:
 *  what still lay in the stores is free again, and robots bring back the rest. */
export function demolish(g: Game, b: Building): boolean {
  if (b.type === 'hub' || b.down || cannotRemove(g, b)) return false;
  muster(g);
  if (b.need) pour(b.need, g.stock);
  delete b.need;
  if (b.todo > 0 && !b.upgrading) { if (b.kit) g.kits++; remove(g, b); return true; }
  if (b.got) { pour(b.got, b.out ||= {}); delete b.got; }
  if (b.fix) { pour(b.fix, g.stock); delete b.fix; }
  b.upgrading = false; delete b.next;
  b.down = true; b.todo = b.total = Math.max(0.5, (b.path ? BUILDINGS.road.work * b.path.length : buildCost(b.type, b.level).work) * 0.4); b.line = lastInLine(g); touch(g);
  return true;
}
/** Think again: it stays. */
export function keep(g: Game, b: Building): boolean {
  if (!b.down) return false;
  delete b.down; delete b.line; b.todo = 0; touch(g);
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
/** What a ship can carry on this flight, on this level. */
export const loadOf = (g: Game, f: Flight) => Math.floor(f.cargo * DIFFICULTY[g.difficulty].load);
/** What one lot costs on this level. */
export const priceOf = (g: Game, c: CargoId) => Math.max(1, Math.round(CARGO[c].price * DIFFICULTY[g.difficulty].prices));
export function shipCost(g: Game, m: Manifest, spare = 0) {
  let mass = spare, price = SHIP_PRICE * DIFFICULTY[g.difficulty].prices * (has(g, 'fuel') ? 0.67 : 1) + spare * SPARE_PRICE;
  for (const c of Object.keys(m) as CargoId[]) { mass += CARGO[c].mass * m[c]!; price += priceOf(g, c) * m[c]!; }
  return { mass, price: Math.round(price) };
}
export function canLaunch(g: Game, depart: number, months: number, m: Manifest, spare = 0): string {
  if (depart < g.turn || depart > g.turn + AHEAD) return 'Pick a month from now on';
  const c = shipCost(g, m, spare), most = loadOf(g, flight(depart, months));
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
