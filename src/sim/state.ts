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

import type { Bot, Load } from './robots';
import { BUILDINGS, BuildingId, CargoId, CropId, DIFFICULTY, DOMES, ROBOTS, sizeWord, SkillId, Stock, TILES, TechId, Terrain, domeWall, sizesOf } from './data';
import { Person, add, makePerson, namesOf } from './people';
import type { Path } from './transfer';
import { Hex, apart, around, dist, footprint, key, neighbours, within } from './hex';
import { chance, fbm, pick, rand, randInt } from './rng';

export interface Tile extends Hex { terrain: Terrain; height: number; rich: number;
  /** Craters and lava tubes: the middle of the whole thing. */
  mid?: Hex }
export interface Building extends Hex {
  id: number; type: BuildingId;
  /** Its size: 1 small to 4 huge. The tiles it covers follow from that, and from how it is turned. */
  level: number; turn: number;
  /** While it grows: where the bigger one will stand. */
  next?: Hex & { turn: number };
  /** Work still to do; 0 when finished. While upgrading, the old level keeps running. */
  /** Greenhouses: what grows, months until the first harvest, and what grew before a change this month. */
  /** Set up from a kit. */
  kit?: boolean;
  /** Domes: where the airlock faces. */
  door?: number;
  crop?: CropId; grow?: number; before?: { crop: CropId; grow: number; turn: number };
  /** The kind of part that failed. */
  fault?: 'mech' | 'elec';
  todo: number; total: number; upgrading: boolean;
  /** Materials still to be fetched from the stores, and those brought to the site. */
  need?: Load; got?: Load;
  /** Place in line while it is being built; the lowest comes first. */
  line?: number;
  /** It is being taken down: `todo` counts what is left of that. */
  down?: boolean;
  /** A spare part to be fetched from the stores; what lies outside its door, made here or unloaded from ships. */
  fix?: Load; out?: Load;
  /** Roads: every tile. */
  path?: Hex[];
  on: boolean; broken: boolean;
}
/** Goods on open ground: cargo where a ship came down, or what is left of a building. */
export interface Heap extends Hex { id: number; out?: Load }
export interface Ship {
  id: number; name: string;
  /** Turn it leaves (later than now: booked), planned months of flight, turn it lands. */
  left: number; months: number; due: number; paid: number; aboard: Person[];
  cargo: Partial<Record<CargoId, number>>; landed?: boolean;
  /** Where it came down: a landing pad or a heap. */
  at?: number;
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
  version: 6; seed: number; rng: number; difficulty: keyof typeof DIFFICULTY;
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
  /** Construction robots, and how far the next one is (0..1). */
  robots: number; making: number;
  /** Where each robot is and what it carries. */
  bots: Bot[]; heaps: Heap[];
  /** Day of this month, 0 to 29, and hour of the day. */
  day: number; hour: number;
  /** People close to death, while health is under 30. */
  dying?: number;
  /** How often each event has happened. */
  seen?: Record<string, number>;
  selfStreak: number; milestones: string[];
  /** Step of the guide for the first months, while it is on. */
  guide?: number;
  choice: Choice | null; log: LogEntry[]; autoRepair: boolean; birthPool: number;
  history: { people: number[]; water: number[]; oxygen: number[]; food: number[] };
}

export const RADIUS = 24;
/** How far from the colony you can build. */
export const REACH = 4;

/** Smooth ground height 0..1 at any tile, also beyond the map edge. */
export const baseHeight = (seed: number, q: number, r: number) => fbm((q + r / 2) * 0.08 + 40, r * 0.866 * 0.08 + 40, seed, 3);

function makeTiles(g: { rng: number }, seed: number): Record<string, Tile> {
  const tiles: Record<string, Tile> = {}, all: Tile[] = [], home = { q: 0, r: 0 };
  for (let q = -RADIUS; q <= RADIUS; q++)
    for (let r = Math.max(-RADIUS, -q - RADIUS); r <= Math.min(RADIUS, -q + RADIUS); r++) {
      const x = q + r / 2, y = r * 0.866, h = baseHeight(seed, q, r), rough = fbm(x * 0.2 + 9, y * 0.2 + 9, seed + 7, 2);
      all.push(tiles[key(q, r)] = { q, r, height: h, rich: 1, terrain: h > 0.66 ? 'mountain' : rough > 0.6 ? 'rough' : 'plain' });
    }
  const open = (t?: Tile) => !!t && (t.terrain === 'plain' || t.terrain === 'rough');
  const at = (h: Hex) => tiles[key(h.q, h.r)];
  const find = (terrain: Terrain, round: boolean) => {
    let t = pick(g, all);
    const fine = () => open(t) && dist(t, home) < RADIUS - 2 && !around(t, 6).some(h => at(h)?.terrain === terrain) && (!round || around(t, 1).every(h => open(at(h))));
    for (let tries = 0; tries < 200 && !fine(); tries++) t = pick(g, all);
    return fine() ? t : null;
  };
  // A patch grows from one tile, a random tile at its edge at a time.
  const patch = (terrain: Terrain, count: number, min: number, max: number) => {
    for (let n = 0; n < count; n++) {
      const first = find(terrain, false), done: Tile[] = [];
      if (!first) continue;
      let t: Tile | undefined = first;
      for (let size = randInt(g, min, max); size > 0 && t; size--) {
        t.terrain = terrain; t.rich = Math.round((0.8 + rand(g) * 0.5) * 20) / 20; done.push(t);
        const edge = done.reduce<Tile[]>((l, d) => l.concat(neighbours(d).map(at).filter(open)), []);
        t = edge.length ? pick(g, edge) : undefined;
      }
      if (terrain === 'tube') for (const d of done) d.mid = { q: first.q, r: first.r };
    }
  };
  patch('ice', 15, 7, 15); patch('ore', 13, 7, 12); patch('tube', 8, 7, 11);
  for (let n = 0; n < 10; n++) { const c = find('crater', true); if (c) for (const h of around(c, 1)) { const t = at(h); t.terrain = 'crater'; t.mid = { q: c.q, r: c.r }; } }
  return tiles;
}

/** What a building of this kind and size would cover. */
export const cover = (type: BuildingId, at: Hex, size: number, turn = 0) => (type === 'dome' ? within(at, DOMES[size].reach) : footprint(at, TILES[type][size], turn));
export const tilesOf = (b: Building) => b.path || cover(b.type, b, b.level, b.turn);
/** Tiles just outside a dome that its wall runs over. */
export const wallTiles = (at: Hex, size: number) => within(at, domeWall(size) + 0.42).filter(h => apart(h, at) > DOMES[size].reach + 1e-9);

/** Who stands where. */
interface Layout { count: number; at: Map<string, Building>; roof: Map<string, Building>; wall: Set<string>; reach: Set<string> }
const layouts = new WeakMap<Game, Layout>();
/** Call this after moving, adding, growing or removing a building. */
export const touch = (g: Game) => { layouts.delete(g); };
export function layout(g: Game): Layout {
  const old = layouts.get(g);
  if (old && old.count === g.buildings.length) return old;
  const l: Layout = { count: g.buildings.length, at: new Map(), roof: new Map(), wall: new Set(), reach: new Set() };
  for (const b of g.buildings) {
    if (b.type === 'dome') {
      l.at.set(key(b.q, b.r), b);
      for (const h of tilesOf(b)) l.roof.set(key(h.q, h.r), b);
      // The ground a growing dome will take is taken already.
      if (b.upgrading) for (const h of cover('dome', b, b.level + 1)) if (!l.roof.has(key(h.q, h.r))) l.wall.add(key(h.q, h.r));
      for (const h of wallTiles(b, domeSize(b))) l.wall.add(key(h.q, h.r));
    } else for (const h of tilesOf(b).concat(b.next ? cover(b.type, b.next, b.level + 1, b.next.turn) : [])) l.at.set(key(h.q, h.r), b);
  }
  let edge: Hex[] = [];
  const add = (k: string, h: Hex) => { if (g.tiles[k] && !l.reach.has(k)) { l.reach.add(k); edge.push(h); } };
  for (const m of [l.at, l.roof]) for (const k of m.keys()) if (m.get(k)!.type !== 'road') { const [q, r] = k.split(',').map(Number); add(k, { q, r }); }
  for (let i = 0; i < REACH; i++) { const now = edge; edge = []; for (const h of now) for (const n of neighbours(h)) add(key(n.q, n.r), n); }
  layouts.set(g, l);
  return l;
}
export const buildingAt = (g: Game, q: number, r: number) => layout(g).at.get(key(q, r));
/** How far a dome will reach, once it has finished growing. */
export const domeSize = (b: Building) => b.level + (b.upgrading ? 1 : 0);
/** The air dome over a tile, finished or not. */
export const domeOver = (g: Game, q: number, r: number) => layout(g).roof.get(key(q, r));
/** Under a dome's roof, finished or not. */
export const indoors = (g: Game, b: Building) => b.type !== 'dome' && !!domeOver(g, b.q, b.r);
/** Is the ground good for a dome of this size, wall and all? Only cliffs are not: craters and caves get filled in. */
export const domeGround = (g: Game, t: Hex, size = 1) => within(t, domeWall(size) + 0.42).every(h => { const o = g.tiles[key(h.q, h.r)]; return !!o && o.terrain !== 'mountain'; });
/** How much of the ground under these tiles is of a kind, 0 to 1 and a little above where it is rich. */
export const share = (g: Game, tiles: Hex[], kind: Terrain) => tiles.reduce((n, h) => { const t = g.tiles[key(h.q, h.r)]; return n + (t?.terrain === kind ? t.rich : 0); }, 0) / tiles.length;

/** Where the next ship comes down when there is no pad for it: open ground a few steps from the lander, or beside the pads, clear of other cargo. */
export function landingSpot(g: Game, by?: Building): Hex {
  const l = layout(g), hub = by || g.buildings[0], clear = (h: Hex) => { const k = key(h.q, h.r); return !!g.tiles[k] && !l.at.has(k) && !l.roof.has(k) && !l.wall.has(k); };
  const free = Object.values(g.tiles).filter(t => t.terrain === 'plain' && l.reach.has(key(t.q, t.r)) && clear(t) && around(t, 1).every(clear) && !g.heaps.some(h => dist(h, t) < 3)).sort((a, b) => apart(a, hub) - apart(b, hub));
  const t = free[Math.min(free.length - 1, by ? 0 : 6)] || Object.values(g.tiles).filter(clear).sort((a, b) => apart(a, hub) - apart(b, hub))[0];
  return { q: t.q, r: t.r };
}
const scores = new WeakMap<Game['tiles'], Map<string, number>>();
/** How good a landing site is; higher is better, below 0 is not allowed. */
export function siteScore(g: Game, t: Tile): number {
  let known = scores.get(g.tiles);
  if (!known) scores.set(g.tiles, known = new Map());
  const k = key(t.q, t.r);
  if (!known.has(k)) known.set(k, rate(g, t));
  return known.get(k)!;
}
function rate(g: Game, t: Tile): number {
  const near = (n: number) => around(t, n).map(h => g.tiles[key(h.q, h.r)]).filter(Boolean);
  if (t.terrain !== 'plain' || !cover('hub', t, 2).every(h => { const o = g.tiles[key(h.q, h.r)]; return o && (o.terrain === 'plain' || o.terrain === 'rough'); })) return -1;
  const four = near(4), count = (list: Tile[], kind: Terrain) => list.filter(o => o.terrain === kind).length / 4;
  const room = four.filter(o => o.terrain === 'plain' || o.terrain === 'rough').length;
  if (room < 25) return -1;
  // Room for a small dome in reach, in more than one place.
  if (near(7).filter(o => dist(o, t) >= 5 && domeGround(g, o)).length < 10) return -1;
  return Math.min(3, count(four, 'ice')) * 2 + Math.min(3, count(four, 'ore')) * 1.5 + Math.min(3, count(near(6), 'tube')) + room * 0.03;
}

export function newGame(seed: number, difficulty: keyof typeof DIFFICULTY = 'normal'): Game {
  const d = DIFFICULTY[difficulty], k = d.stores;
  for (;; seed = (seed + 1) | 0) {
    const h = { rng: seed };
    const tiles = makeTiles(h, seed);
    const g: Game = {
      version: 6, seed, rng: h.rng, difficulty, phase: 'landing', endless: false, turn: 0, nextId: 1,
      radius: RADIUS, tiles, buildings: [], ships: [],
      stock: { water: 45 * k, oxygen: 45 * k, food: 60 * k, metals: 75 * k, mech: 16 * k, elec: 16 * k }, charge: 15,
      people: 0, crew: [], lost: [], health: 90, morale: 75, births: 0, deaths: 0,
      funds: Math.round(60 * d.funds), science: 0, research: null, techs: [], storm: null,
      selfStreak: 0, milestones: [], choice: null, log: [], autoRepair: true, birthPool: 0, kits: 1, robots: ROBOTS, making: 0, day: 0, hour: 8, bots: [], heaps: [],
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
  g.buildings.push({ id: g.nextId++, type: 'hub', q, r, level: 2, turn: 0, todo: 0, total: 0, upgrading: false, on: true, broken: false });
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
export const running = (b: Building) => !b.down && (b.todo === 0 || b.upgrading);
export const roll = (g: Game, p: number) => chance(g, p);

/** A saved game, if this version can still read it. Older ones cannot be opened: their land had bigger tiles. */
export function migrate(data: unknown): Game | null {
  const g = data as Game;
  if (!g || typeof g !== 'object' || !g.tiles || !g.buildings || g.version !== 6) return null;
  // Colonies from before 0.12.0 had no robots to count.
  g.robots ??= ROBOTS + Math.floor(g.people / 12); g.making ??= 0; g.day ??= 0; g.hour ??= 0; g.bots ??= []; g.heaps ??= [];
  // Before 0.14.0 the robots simply went down the list.
  if (g.buildings.some(b => b.todo > 0 && b.line === undefined)) g.buildings.filter(b => b.todo > 0).forEach((b, i) => { b.line = i; });
  return g;
}
/** Everything under construction, in the order the robots take it. */
export const queue = (g: Game) => g.buildings.filter(b => b.todo > 0).sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || a.id - b.id);
/** The end of that line. */
export const lastInLine = (g: Game) => Math.max(-1, ...g.buildings.map(b => (b.todo > 0 ? b.line ?? 0 : -1))) + 1;
/** Something inside a dome that is not up yet has to wait for it. */
export const waitsForDome = (g: Game, b: Building) => indoors(g, b) && domeOver(g, b.q, b.r)!.todo > 0;
/** What to call a building, with its size where there is a choice. */
export const nameOf = (b: Building) => sizedName(b.type, b.level);
export const sizedName = (t: BuildingId, size: number) => { const n = BUILDINGS[t].name; return sizesOf(t).length > 1 ? sizeWord(t, size) + ' ' + n[0].toLowerCase() + n.slice(1) : n; };
