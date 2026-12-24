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

import { CropId, BuildingId, CargoId, DIFFICULTY, SKILLS, SKILL_ORDER, SkillId, Stock, TechId, Terrain } from './data';
import { Person, add, makePerson, mixedSkills, namesOf } from './people';
import type { Path } from './transfer';
import { DIRS, Hex, around, dist, key, neighbours } from './hex';
import { chance, fbm, pick, rand, randInt } from './rng';

export interface Tile extends Hex { terrain: Terrain; height: number; rich: number }
export interface Building extends Hex {
  id: number; type: BuildingId; level: number;
  /** Work still to do; 0 when finished. While upgrading, the old level keeps running. */
  /** Greenhouses: what grows, months until the first harvest, and what grew before a change this month. */
  /** Set up from a kit. */
  kit?: boolean;
  crop?: CropId; grow?: number; before?: { crop: CropId; grow: number; turn: number };
  /** The kind of part that failed. */
  fault?: 'mech' | 'elec';
  todo: number; total: number; upgrading: boolean;
  on: boolean; broken: boolean;
}
export interface Ship {
  id: number; name: string;
  /** Turn it leaves (later than now: booked), planned months of flight, turn it lands. */
  left: number; months: number; due: number; paid: number; aboard: Person[];
  cargo: Partial<Record<CargoId, number>>; landed?: boolean;
  /** Tonnes of spare fuel, and of everything loaded. */
  spare?: number; load?: number;
  /** The path it has flown, when that is no longer the planned one: each part starts in month `from`. */
  legs?: (Path & { from: number })[];
  /** Had its bit of bad luck; health lost on the way; no fuel left to land gently. */
  troubled?: boolean; worn?: number; hard?: boolean;
}
export interface LogEntry { turn: number; text: string; tone: 'good' | 'bad' | 'info' }
export interface Choice { event: string; building?: number; person?: number;
  /** For trouble on the way: the ship, and how far off its speed was (km/s). */
  ship?: number; slip?: number }
export interface Game extends Record<string, unknown> {
  version: 5; seed: number; rng: number; difficulty: keyof typeof DIFFICULTY;
  phase: 'landing' | 'play' | 'won' | 'lost'; endless: boolean;
  turn: number; nextId: number;
  radius: number; tiles: Record<string, Tile>;
  buildings: Building[]; ships: Ship[];
  stock: Record<Stock, number>; charge: number;
  /** Always crew.length; change it only through people.ts. */
  people: number; crew: Person[]; lost: { name: string; turn: number }[]; health: number; morale: number; births: number; deaths: number;
  funds: number; science: number; research: TechId | null; techs: TechId[];
  storm: { left: number; strength: number } | null;
  /** Inflatable air domes brought along, ready to set up for nothing. */
  kits: number;
  selfStreak: number; milestones: string[];
  /** Step of the guide for the first months, while it is on. */
  guide?: number;
  choice: Choice | null; log: LogEntry[]; autoRepair: boolean; birthPool: number;
  history: { people: number[]; water: number[]; oxygen: number[]; food: number[] };
}

export const RADIUS = 12;

/** Smooth ground height 0..1 at any tile, also beyond the map edge. */
export const baseHeight = (seed: number, q: number, r: number) => fbm((q + r / 2) * 0.16 + 40, r * 0.866 * 0.16 + 40, seed, 3);

/** The land. Tiles there already stay as they are, so an old map can grow outward. */
function makeTiles(g: { rng: number }, seed: number, tiles: Record<string, Tile> = {}): Record<string, Tile> {
  const all: Tile[] = [];                       // only the new ones
  for (let q = -RADIUS; q <= RADIUS; q++)
    for (let r = Math.max(-RADIUS, -q - RADIUS); r <= Math.min(RADIUS, -q + RADIUS); r++) {
      if (tiles[key(q, r)]) continue;
      const x = q + r / 2, y = r * 0.866;
      const h = baseHeight(seed, q, r);
      const rough = fbm(x * 0.4 + 9, y * 0.4 + 9, seed + 7, 2);
      all.push(tiles[key(q, r)] = { q, r, height: h, rich: 1, terrain: h > 0.66 ? 'mountain' : rough > 0.6 ? 'rough' : 'plain' });
    }
  const fresh = new Set(all), share = all.length / 217;
  const nearSame = (t: Tile, terrain: Terrain) => Object.values(tiles).some(o => o.terrain === terrain && dist(o, t) < 4);
  const cluster = (terrain: Terrain, count: number, min: number, max: number) => {
    for (let n = 0; n < Math.round(count * share); n++) {
      let at = pick(g, all);
      for (let tries = 0; tries < 60 && (at.terrain === 'mountain' || nearSame(at, terrain) || dist(at, { q: 0, r: 0 }) > RADIUS - 1); tries++) at = pick(g, all);
      for (let size = randInt(g, min, max); size > 0; size--) {
        at.terrain = terrain;
        at.rich = Math.round((0.8 + rand(g) * 0.5) * 20) / 20;
        const next = tiles[key(at.q + pick(g, DIRS).q, at.r + pick(g, DIRS).r)];
        const free = neighbours(at).map(h => tiles[key(h.q, h.r)]).filter(t => t && fresh.has(t) && (t.terrain === 'plain' || t.terrain === 'rough'));
        if (!free.length) break;
        at = next && free.includes(next) ? next : pick(g, free);
      }
    }
  };
  cluster('ice', 7, 2, 4); cluster('ore', 6, 2, 3); cluster('tube', 4, 2, 3); cluster('crater', 5, 1, 1);
  return tiles;
}

/** Is the ground good for a dome of this size? All its tiles must be there, without cliffs. Craters and caves get filled in. */
export const domeGround = (g: Game, t: Hex, size = 1) => around(t, size).every(h => { const o = g.tiles[key(h.q, h.r)]; return !!o && o.terrain !== 'mountain'; });
/** Straight-line distance between tiles, in steps. */
export const apart = (a: Hex, b: Hex) => Math.sqrt((a.q - b.q) ** 2 + (a.q - b.q) * (a.r - b.r) + (a.r - b.r) ** 2);
/** How far a dome will reach, once it has finished growing. */
export const domeSize = (b: Building) => b.level + (b.upgrading ? 1 : 0);
/** The air dome over a tile, finished or not. */
export const domeOver = (g: Game, q: number, r: number) => g.buildings.find(b => b.type === 'dome' && dist(b, { q, r }) <= b.level);
/** Under a dome's roof, finished or not. */
export const indoors = (g: Game, b: Building) => b.type !== 'dome' && !!domeOver(g, b.q, b.r);
/** How good a landing site is; higher is better, below 0 is not allowed. */
export function siteScore(g: Game, t: Tile): number {
  if (t.terrain !== 'plain') return -1;
  const near = (terrain: Terrain, d: number) => Object.values(g.tiles).filter(o => o.terrain === terrain && dist(o, t) <= d).length;
  const room = neighbours(t).filter(h => { const o = g.tiles[key(h.q, h.r)]; return o && (o.terrain === 'plain' || o.terrain === 'rough'); }).length;
  if (room < 3) return -1;
  if (Object.values(g.tiles).filter(o => dist(o, t) >= 2 && dist(o, t) <= 3 && domeGround(g, o)).length < 3) return -1;
  return Math.min(3, near('ice', 2)) * 2 + Math.min(3, near('ore', 2)) * 1.5 + Math.min(3, near('tube', 3)) + room * 0.3;
}

export function newGame(seed: number, difficulty: keyof typeof DIFFICULTY = 'normal'): Game {
  const d = DIFFICULTY[difficulty], k = d.stores;
  for (;; seed = (seed + 1) | 0) {
    const h = { rng: seed };
    const tiles = makeTiles(h, seed);
    const g: Game = {
      version: 5, seed, rng: h.rng, difficulty, phase: 'landing', endless: false, turn: 0, nextId: 1,
      radius: RADIUS, tiles, buildings: [], ships: [],
      stock: { water: 45 * k, oxygen: 45 * k, food: 60 * k, metals: 75 * k, mech: 16 * k, elec: 16 * k }, charge: 15,
      people: 0, crew: [], lost: [], health: 90, morale: 75, births: 0, deaths: 0,
      funds: Math.round(60 * d.funds), science: 0, research: null, techs: [], storm: null,
      selfStreak: 0, milestones: [], choice: null, log: [], autoRepair: true, birthPool: 0, kits: 1,
      history: { people: [], water: [], oxygen: [], food: [] },
    };
    const good = Object.values(tiles).filter(t => siteScore(g, t) > 7).length;
    if (good >= 4) return g;
  }
}

export function land(g: Game, q: number, r: number): boolean {
  const t = g.tiles[key(q, r)];
  if (g.phase !== 'landing' || !t || siteScore(g, t) < 0) return false;
  g.phase = 'play';
  g.buildings.push({ id: g.nextId++, type: 'hub', q, r, level: 1, todo: 0, total: 0, upgrading: false, on: true, broken: false });
  add(g, (['geologist', 'botanist', 'engineer', 'scientist'] as SkillId[]).map(s => makePerson(g, s, 2)));
  const aboard = (['builder', 'doctor', 'geologist', 'botanist', 'engineer', 'scientist'] as SkillId[]).map(s => makePerson(g, s));
  g.ships.push({ id: g.nextId++, name: 'Ares 2', left: -5, months: 11, due: 6, paid: 0, aboard, cargo: { crew: 6, mech: 8, elec: 7, metals: 40, food: 30 } });
  say(g, 'Ares 1 is down. ' + namesOf(g.crew, 4) + ' are on Mars.', 'good');
  say(g, 'Ares 2 is already on its way with six more. They need homes, water, air and food within 6 months.', 'info');
  return true;
}
export function say(g: Game, text: string, tone: LogEntry['tone'] = 'info') {
  g.log.push({ turn: g.turn, text, tone });
  if (g.log.length > 200) g.log.shift();
}
export const has = (g: Game, t: TechId) => g.techs.includes(t);
export const buildingAt = (g: Game, q: number, r: number) => g.buildings.find(b => b.q === q && b.r === r);
export const running = (b: Building) => b.todo === 0 || b.upgrading;
export const roll = (g: Game, p: number) => chance(g, p);

/** Bring a saved game from an older version up to date, or return null if it is not one. */
export function migrate(data: unknown): Game | null {
  const g = data as Game;
  if (!g || typeof g !== 'object' || !g.tiles || !g.buildings) return null;
  const from = (data as { version: number }).version;
  if (from === 5) return g;
  if (from === 4) return grow(g);
  if (from === 1) nameAll(g); else if (from !== 2 && from !== 3) return null;
  // Before version 3 there was only one kind of part.
  const halve = (o: Record<string, number>) => { if (o.parts !== undefined) { o.mech = Math.ceil(o.parts / 2); o.elec = o.parts - o.mech; delete o.parts; } };
  halve(g.stock); for (const s of g.ships) halve(s.cargo as Record<string, number>);
  // Before version 4 every home stood alone. Those stay as they are; a kit lets the colony start its first dome.
  g.kits = 1;
  // The guide got a step for it. Early on, start over: whatever is done is passed at once.
  if (g.guide !== undefined) g.guide = g.guide < 10 ? 0 : g.guide + 1;
  return grow(g);
}
/** Before version 5 the map was smaller. Survey the land around it; what was there stays. */
function grow(g: Game) {
  makeTiles({ rng: g.seed ^ 0x5bd1e995 }, g.seed, g.tiles);
  g.radius = RADIUS; g.version = 5;
  return g;
}
function nameAll(g: Game) {
  // Version 1 only counted people. Give them names, and skills that suit their jobs.
  const n = g.people, kids = Math.min(g.births, n);
  g.crew = []; g.lost = [];
  const jobs: SkillId[] = [];
  for (const b of g.buildings) for (const s of SKILL_ORDER) if (SKILLS[s].at.includes(b.type)) for (let i = 0; i < b.level; i++) jobs.push(s);
  const spare = Object.entries(mixedSkills(n)).reduce<SkillId[]>((l, [s, k]) => l.concat(Array(k).fill(s)), []);
  const all = jobs.concat(spare).slice(0, n - kids).map(s => makePerson(g, s, g.turn > 24 ? 2 : 1));
  for (let i = 0; i < kids; i++) all.push({ ...makePerson(g, null), born: true, home: 'Mars' });
  const now = g.turn; add(g, all); g.crew.forEach(p => { p.since = Math.max(0, now - 12); });
  for (const s of g.ships) {
    s.months = s.due - s.left; s.paid = 0; s.aboard = [];
    for (const [k, c] of Object.entries(mixedSkills(s.cargo.crew || 0))) for (let i = 0; i < c!; i++) s.aboard.push(makePerson(g, k as SkillId));
  }
}
