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
import { BUILDINGS, BuildingId, CARGO, CargoId, LEVEL_COST, MAX_LEVEL, ROUTES, RouteId, TECHS, TechId } from './data';
import { Building, Game, buildingAt, has, say } from './state';
import { dist, key } from './hex';
import { windowOpen } from './orbits';

export const REACH = 2;
export function buildCost(type: BuildingId, level = 1) {
  const d = BUILDINGS[type], k = LEVEL_COST[level];
  return { metals: Math.round(d.metals * k), parts: Math.round(d.parts * k), work: Math.round(d.work * k) };
}
function afford(g: Game, c: { metals: number; parts: number }): string {
  if (g.stock.metals < c.metals) return 'Needs ' + c.metals + ' metals';
  if (g.stock.parts < c.parts) return 'Needs ' + c.parts + ' parts';
  return '';
}
export function canBuildType(g: Game, type: BuildingId): string {
  const d = BUILDINGS[type];
  if (d.tech && !has(g, d.tech)) return 'Research ' + TECHS[d.tech].name + ' first';
  return afford(g, buildCost(type));
}
export function canPlace(g: Game, type: BuildingId, q: number, r: number): string {
  const t = g.tiles[key(q, r)], d = BUILDINGS[type];
  if (!t) return 'Outside the survey area';
  if (buildingAt(g, q, r)) return 'Already built on';
  if (t.terrain === 'mountain' || t.terrain === 'crater') return 'Too steep to build on';
  if (d.terrain === 'ice' && t.terrain !== 'ice') return 'Needs buried ice';
  if (d.terrain === 'ore' && t.terrain !== 'ore') return 'Needs metal ore';
  if (d.terrain === 'tube' && t.terrain !== 'tube') return 'Needs a lava tube';
  if (!g.buildings.some(b => dist(b, t) <= REACH)) return 'Too far: build within ' + REACH + ' tiles of the colony';
  return '';
}
export function build(g: Game, type: BuildingId, q: number, r: number): Building | null {
  if (g.phase === 'landing' || type === 'hub' || canBuildType(g, type) || canPlace(g, type, q, r)) return null;
  const c = buildCost(type);
  g.stock.metals -= c.metals; g.stock.parts -= c.parts;
  const work = c.work * (g.tiles[key(q, r)].terrain === 'rough' ? 1.5 : 1);
  const b: Building = { id: g.nextId++, type, q, r, level: 1, todo: work, total: work, upgrading: false, on: true, broken: false };
  g.buildings.push(b);
  return b;
}
export function canUpgrade(g: Game, b: Building): string {
  if (b.type === 'hub' || b.type === 'pad') return 'Cannot be upgraded';
  if (b.todo > 0) return 'Work in progress';
  if (b.level >= MAX_LEVEL) return 'Fully upgraded';
  if (b.level === 2 && !has(g, 'modular')) return 'Research Modular expansion first';
  return afford(g, buildCost(b.type, b.level + 1));
}
export function upgrade(g: Game, b: Building): boolean {
  if (canUpgrade(g, b)) return false;
  const c = buildCost(b.type, b.level + 1);
  g.stock.metals -= c.metals; g.stock.parts -= c.parts;
  b.todo = b.total = c.work; b.upgrading = true;
  return true;
}
export const repairCost = (b: Building) => b.level;
export function repair(g: Game, b: Building): boolean {
  if (!b.broken || g.stock.parts < repairCost(b)) return false;
  g.stock.parts -= repairCost(b); b.broken = false;
  return true;
}
export function demolish(g: Game, b: Building): boolean {
  if (b.type === 'hub') return false;
  // An unfinished building gives everything back, a finished one half its metals.
  const c = buildCost(b.type), fresh = b.todo > 0 && !b.upgrading;
  g.stock.metals += fresh ? c.metals : Math.floor(c.metals / 2);
  if (fresh) g.stock.parts += c.parts;
  g.buildings.splice(g.buildings.indexOf(b), 1);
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
export function shipCost(g: Game, route: RouteId, m: Manifest) {
  let mass = 0, price = ROUTES[route].price * (has(g, 'fuel') ? 0.67 : 1);
  for (const c of Object.keys(m) as CargoId[]) { mass += CARGO[c].mass * m[c]!; price += CARGO[c].price * m[c]!; }
  return { mass, price: Math.round(price) };
}
export function canLaunch(g: Game, route: RouteId, m: Manifest): string {
  if (!windowOpen(g.turn)) return 'Earth and Mars are not lined up';
  const c = shipCost(g, route, m);
  if (c.mass <= 0) return 'The ship is empty';
  if (c.mass > ROUTES[route].mass) return 'Too heavy';
  if (c.price > g.funds) return 'Costs more than you have';
  return '';
}
export function launch(g: Game, route: RouteId, m: Manifest): boolean {
  if (canLaunch(g, route, m)) return false;
  g.funds -= shipCost(g, route, m).price;
  const cargo: Manifest = {};
  for (const c of Object.keys(m) as CargoId[]) if (m[c]) cargo[c] = m[c]! * CARGO[c].lot;
  const n = 3 + ((g.shipCount as number) || 0);
  g.shipCount = n - 2;
  g.ships.push({ id: g.nextId++, name: 'Ares ' + n, route, left: g.turn, due: g.turn + ROUTES[route].months, cargo });
  say(g, 'Ares ' + n + ' has left Earth.', 'info');
  return true;
}
