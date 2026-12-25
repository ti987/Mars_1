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

// Where every construction robot is, what it carries, and what it does next.
// A site gets its materials from the nearest store, and work starts once they
// are all there and a robot has walked over. Time here goes by hours.
import { BUILDINGS, BuildingId, ROBOT_WORK, SIZE_OUT, STOCKS, Stock, roomFor } from './data';
import { Building, Game, layout, queue, running, tilesOf, waitsForDome } from './state';
import { dist, key, neighbours } from './hex';

export type Load = Partial<Record<Stock, number>>;
/** A robot stands at a building, or is on its way to another. Distances are in hours. */
export interface Bot { at: number; to?: number; far: number; gone: number; site?: number; load?: Load }
/** Hours in a day, tiles a robot walks in an hour, units in one cube, and cubes a robot can carry. */
export const HOURS = 24, WALK = 0.5, CUBE = 5, CARRY = 2;

/** The cubes these goods come in: what, and how full. */
export function cubes(load: Load): { kind: Stock; n: number }[] {
  const out: { kind: Stock; n: number }[] = [];
  for (const kind of STOCKS) for (let n = load[kind] || 0; n > 1e-6; n -= CUBE) out.push({ kind, n: Math.min(CUBE, n) });
  return out;
}
const units = (l?: Load) => (l ? Object.values(l).reduce((n, x) => n + x!, 0) : 0);
/** Building sites where something can be done: inside a dome, the dome comes first. */
export const openSites = (g: Game) => queue(g).filter(b => !waitsForDome(g, b));
/** The lander and the depots. Goods lie in them in proportion to their room. */
export const stores = (g: Game) => g.buildings.filter(b => BUILDINGS[b.type].storage && running(b));
export const roomIn = (b: { type: BuildingId; level: number }) => (BUILDINGS[b.type].storage || 0) * SIZE_OUT[b.level];
/** What lies in the stores: also what is paid for and waits to be fetched. */
export function lying(g: Game): Load {
  const out: Load = { ...g.stock };
  for (const b of g.buildings) for (const s of STOCKS) if (b.need?.[s]) out[s]! += b.need[s]!;
  return out;
}
/** Materials for a site: brought there, on robots, and still in the stores. */
export function materials(g: Game, b: Building) {
  const here = units(b.got), coming = g.bots.reduce((n, r) => n + (r.site === b.id ? units(r.load) : 0), 0), left = units(b.need);
  return { here, coming, left, all: here + coming + left, ready: coming + left < 1e-6 };
}

const ways = new WeakMap<object, Map<string, number>>();
/** Hours to walk from one building to another, around cliffs and craters. */
export function walk(g: Game, a: Building, b: Building): number {
  if (a === b) return 0;
  const l = layout(g); let known = ways.get(l); if (!known) ways.set(l, known = new Map());
  const id = Math.min(a.id, b.id) + '-' + Math.max(a.id, b.id), old = known.get(id); if (old !== undefined) return old;
  const goal = new Set(tilesOf(b).map(h => key(h.q, h.r))); let edge = tilesOf(a), n = 0, found = edge.some(h => goal.has(key(h.q, h.r)));
  const seen = new Set(edge.map(h => key(h.q, h.r)));
  while (edge.length && !found) {
    const next: typeof edge = []; n++;
    for (const h of edge) for (const o of neighbours(h)) {
      const k = key(o.q, o.r), t = g.tiles[k]; if (!t || seen.has(k)) continue;
      seen.add(k);
      if (goal.has(k)) found = true;
      if (!((t.terrain === 'mountain' || t.terrain === 'crater') && !l.at.has(k) && !l.roof.has(k))) next.push(o);
    }
    edge = next;
  }
  const hours = Math.max(1, found ? n : dist(a, b)) / WALK;
  known.set(id, hours); return hours;
}
const find = (g: Game, id?: number) => (id === undefined ? undefined : g.buildings.find(b => b.id === id));
/** The store from which this robot brings something to the site soonest. */
function storeFor(g: Game, at: Building, site: Building): Building {
  let best = g.buildings[0], least = Infinity;
  for (const s of stores(g)) { const n = walk(g, at, s) + walk(g, s, site) * 1.001; if (n < least) { least = n; best = s; } }
  return best;
}
/** One robot for each that the colony has. */
function muster(g: Game) {
  while (g.bots.length < g.robots) g.bots.push({ at: g.buildings[0]?.id ?? 0, far: 0, gone: 0 });
  while (g.bots.length > g.robots) { const r = g.bots.pop()!, b = find(g, r.site); if (r.load && b?.todo) { b.need ||= {}; for (const s of STOCKS) if (r.load[s]) b.need[s] = (b.need[s] || 0) + r.load[s]!; } }
}
/** Which site each robot should serve: the queue in order, with no more on one site than there is room or work for. */
export function assign(g: Game, led: number, each: number): (number | undefined)[] {
  const n = g.robots, out: (number | undefined)[] = Array(n).fill(undefined), sites = openSites(g);
  if (!sites.length || led <= 0) return out;
  const bot = (i: number): Bot | undefined => g.bots[i], ids = new Set(sites.map(b => b.id));
  let left = led;
  // Whoever carries something brings it where it belongs.
  for (let i = 0; i < n && left > 0; i++) { const r = bot(i); if (r?.load && ids.has(r.site!)) { out[i] = r.site; left--; } }
  for (const b of sites) {
    if (left <= 0) break;
    let want = Math.min(roomFor(b.type, b.level), Math.max(Math.ceil(cubes(b.need || {}).length / CARRY), Math.ceil(b.todo / Math.max(1e-6, each) * 30 - 1e-9))) - out.filter(x => x === b.id).length;
    for (let i = 0; i < n && want > 0 && left > 0; i++) if (out[i] === undefined && bot(i)?.site === b.id) { out[i] = b.id; want--; left--; }
    while (want > 0 && left > 0) {
      let best = -1, least = Infinity;
      for (let i = 0; i < n; i++) if (out[i] === undefined) { const at = find(g, bot(i)?.to ?? bot(i)?.at) || g.buildings[0], d = walk(g, at, b); if (d < least) { least = d; best = i; } }
      if (best < 0) break;
      out[best] = b.id; want--; left--;
    }
  }
  return out;
}
/** One hour of the robots' work. Gives back what they finished building. */
export function robotsHour(g: Game, led: number, each: number): Building[] {
  muster(g);
  const jobs = assign(g, led, each), done: Building[] = [];
  g.bots.forEach((r, i) => {
    if (!find(g, r.at)) r.at = g.buildings[0].id;
    if (r.to !== undefined && !find(g, r.to)) delete r.to;
    const was = find(g, r.site); if (r.load && !(was && was.todo > 0)) delete r.load;       // called off: it is back in the stores
    if (jobs[i] === undefined && !r.load) delete r.site; else if (jobs[i] !== undefined) r.site = jobs[i];
    let t = 1;
    for (let guard = 0; t > 1e-9 && guard < 9; guard++) {
      if (r.to !== undefined) {
        const step = Math.min(t, r.far - r.gone); r.gone += step; t -= step;
        if (r.gone < r.far - 1e-9) break;
        r.at = r.to; delete r.to;
      }
      if (jobs[i] === undefined) break;
      const site = find(g, r.site)!, at = find(g, r.at)!, go = (b: Building) => { r.to = b.id; r.far = walk(g, at, b); r.gone = 0; };
      if (r.load) {
        if (at !== site) { go(site); continue; }
        site.got ||= {}; for (const s of STOCKS) if (r.load[s]) site.got[s] = (site.got[s] || 0) + r.load[s]!;
        delete r.load;
      }
      if (site.need) {
        const from = storeFor(g, at, site); if (at !== from) { go(from); continue; }
        r.load = {};
        for (const c of cubes(site.need).slice(0, CARRY)) { r.load[c.kind] = (r.load[c.kind] || 0) + c.n; site.need[c.kind]! -= c.n; }
        if (units(site.need) < 1e-6) delete site.need;
        go(site); continue;
      }
      if (at !== site) { go(site); continue; }
      break;
    }
  });
  for (const b of openSites(g)) {
    if (!materials(g, b).ready) continue;
    const n = g.bots.filter((r, i) => jobs[i] === b.id && r.at === b.id && r.to === undefined).length;
    b.todo -= n * each / 30 / HOURS;
    if (b.todo < 1e-4) { b.todo = 0; done.push(b); }
  }
  return done;
}
/** Work one robot does in a month. */
export const pace = (productivity: number) => ROBOT_WORK * productivity;
/** About how many hours until this is finished, with so many robots on it. */
export function hoursLeft(g: Game, b: Building, n: number, each: number): number {
  const m = materials(g, b), leg = walk(g, storeFor(g, b, b), b), trips = Math.ceil(cubes(b.need || {}).length / CARRY);
  const last = Math.max(0, ...g.bots.filter(r => r.site === b.id && r.to !== undefined).map(r => r.far - r.gone));
  return (m.ready ? last : trips ? (2 * Math.ceil(trips / n) - 1) * leg + last : last) + b.todo / (n * each) * 30 * HOURS;
}
