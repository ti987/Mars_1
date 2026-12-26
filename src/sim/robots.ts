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
// are all there and a robot has walked over. Robots also bring in what lies
// outside: cargo of ships, what mines and workshops make, and what is left of
// a building. Time here goes by hours.
import { BUILDINGS, BuildingId, CARGO, ROBOT_WORK, SIZE_OUT, STOCKS, Stock, TILES, roomFor } from './data';
import { Building, Game, Heap, nameOf, queue, running, waitsForDome } from './state';
import { Point, Stand, Ways, away, awayFrom, blocked, claim, route, ways } from './ways';
export { stepCost } from './ways';
import type { Person } from './people';

export type Load = Partial<Record<Stock, number>>;
/** From one place to another: `gone` of `far` hours. Without `to`, it stands there. */
export interface Trip {
  at: number; to?: number; far: number; gone: number;
  /** Where they stand, or stood when they set off; where they will stand; and the way there: x, z and the hours until then. */
  spot?: Stand; next?: Stand; way?: [number, number, number][];
}
/** What a robot is doing: working for a building site, fetching what lies at a place, or repairing a building. */
export interface Job { site?: number; clear?: number; fix?: number }
/** `hold`: hours until it has loaded, unloaded or fixed something. `used`: hours since it was charged; `low`: it has to charge now. */
export interface Bot extends Trip, Job { load?: Load; hold?: number; used?: number; low?: boolean }
/** A building, or a heap of goods on the ground. */
export type Place = Building | Heap;
/** Hours in a day, tiles a robot walks in an hour by day and a person, units in one cube, and cubes a robot can carry. */
export const HOURS = 24, WALK = 0.4, STROLL = 1, CUBE = 5, CARRY = 2;
/** Hours to load or unload, to put in a spare part, of work on one charge, and to charge. */
export const LOADING = 1, FIXING = 4, BATTERY = 200, CHARGE = 12;
/** A robot at a store with less than this left (as a share) charges before it sets off, and one at work goes on past empty if the building will be done within so many hours. */
export const TOP_UP = 0.5, STAY = 24;
/** What a medium mine or workshop has room for outside its door. */
export const YARD = 30;
/** How much faster robots build with a supervisor beside them: anyone, a trained builder, an experienced one, a master. */
export const WATCH = [0.1, 0.15, 0.2, 0.25];
/** How well a robot builds that no supervisor has time for, while there are supervisors at all. */
export const ALONE = 0.5;
/** Nights and charging cost about a quarter of the time; ROBOT_WORK is what is left of a month. */
const AVERAGE = 0.77;

/** The cubes these goods come in: what, and how full. */
export function cubes(load: Load): { kind: Stock; n: number }[] {
  const out: { kind: Stock; n: number }[] = [];
  for (const kind of STOCKS) for (let n = load[kind] || 0; n > 1e-6; n -= CUBE) out.push({ kind, n: Math.min(CUBE, n) });
  return out;
}
export const units = (l?: Load) => (l ? Object.values(l).reduce((n, x) => n + x!, 0) : 0);
export function pour(from: Load | undefined, into: Load) { if (from) for (const s of STOCKS) if (from[s]) into[s] = (into[s] || 0) + from[s]!; }
export const isNight = (g: Game) => g.hour < 6 || g.hour >= 18;
/** How fast robots are now: slower in the dark and in dust. */
export const vigour = (g: Game) => (isNight(g) ? 0.75 : 1) * (g.storm ? 1 - 0.4 * g.storm.strength : 1);
/** Building sites where something can be done: inside a dome, the dome comes first. */
export const openSites = (g: Game) => queue(g).filter(b => !waitsForDome(g, b));
/** The lander and the depots. Goods lie in them in proportion to their room. */
export const stores = (g: Game) => g.buildings.filter(b => BUILDINGS[b.type].storage && running(b));
export const roomIn = (b: { type: BuildingId; level: number }) => (BUILDINGS[b.type].storage || 0) * SIZE_OUT[b.level];
/** What lies in the stores: also what is paid for and waits to be fetched. */
export function lying(g: Game): Load {
  const out: Load = { ...g.stock };
  for (const b of g.buildings) { pour(b.need, out); pour(b.fix, out); }
  return out;
}
/** Everything of this kind that lies outside the stores. */
export const outside = (g: Game, s: Stock) => [...g.buildings, ...g.heaps].reduce((n, p) => n + (p.out?.[s] || 0), 0) + g.bots.reduce((n, r) => n + (r.site === undefined && r.fix === undefined && r.load?.[s] || 0), 0);
/** Materials for a site: brought there, on robots, and still in the stores. */
export function materials(g: Game, b: Building) {
  const here = units(b.got), coming = g.bots.reduce((n, r) => n + (r.site === b.id ? units(r.load) : 0), 0), left = units(b.need);
  return { here, coming, left, all: here + coming + left, ready: coming + left < 1e-6 };
}
/** Is a robot on its way with a spare part, or about to be? */
export const fixing = (g: Game, b: Building) => !!b.fix || g.bots.some(r => r.fix === b.id && r.load);

export const placeOf = (g: Game, id?: number): Place | undefined => (id === undefined ? undefined : g.buildings.find(b => b.id === id) || g.heaps.find(h => h.id === id));
/** Hours for a robot to walk from one place to another by the shortest way. */
export const walk = (g: Game, a: Place, b: Place) => away(g, a, b) / WALK;
/** Everyone who stands somewhere, or is about to: robots, and people on foot. */
const taken = (g: Game, but: Trip) => { const out: Stand[] = []; for (const t of g.bots) if (t !== but && (t.next || t.spot)) out.push((t.next || t.spot)!); for (const p of g.crew) if (p.trip && p.trip !== but && (p.trip.next || p.trip.spot)) out.push((p.trip.next || p.trip.spot)!); return out; };
/** Where they stand, on the map. */
const standing = (g: Game, t: Trip): Stand => (t.spot ||= claim(g, placeOf(g, t.at) || g.buildings[0], taken(g, t)));
/** Set off for a place. The trip takes as long as the way there is, at `speed` tiles an hour. */
function depart(g: Game, t: Trip, to: Place, speed: number) {
  const { way, next } = route(g, standing(g, t), to, taken(g, t));
  t.to = to.id; t.next = next; t.gone = 0; t.way = way.map(([x, z, n]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100, Math.round(n / speed * 1000) / 1000]); t.far = t.way[t.way.length - 1][2];
}
function arrive(t: Trip) { if (t.to !== undefined) t.at = t.to; if (t.next) t.spot = t.next; delete t.to; delete t.next; delete t.way; t.gone = t.far = 0; }
/** Where they are now, on their way or standing. */
export function whereIs(g: Game, t: Trip): Point {
  if (!t.way) return standing(g, t);
  const w = t.way, k = w.findIndex(p => p[2] >= t.gone); if (k <= 0) return { x: w[k ? w.length - 1 : 0][0], z: w[k ? w.length - 1 : 0][1] };
  const a = w[k - 1], b = w[k], f = (t.gone - a[2]) / (b[2] - a[2]); return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f };
}
/** The ways when their own was last looked at. */
const looked = new WeakMap<Trip, Ways>();
/** Has something been built where they stand, or on their way? */
function astray(g: Game, t: Trip): boolean {
  const w = ways(g); if (looked.get(t) === w) return false;
  looked.set(t, w); return t.way ? blocked(g, t.way.filter(p => p[2] >= t.gone)) : !!t.spot?.n && !w.at.get(t.spot.n)?.links.length;
}
/** Go on to a place from where they are now. */
function reroute(g: Game, t: Trip, to: Place, speed: number) { const { x, z } = whereIs(g, t); t.spot = { n: '', x, z }; delete t.next; delete t.way; if ('hold' in t) delete t.hold; depart(g, t, to, speed); }
/** What someone did in the last hour: where they were at each moment of it (0 to 1), and what they carried. The map shows this. */
export interface Step extends Point { t: number; load?: Load }
const steps = new WeakMap<Trip, Step[]>();
export const lastHour = (t: Trip) => steps.get(t);
/** Walk for so long, from moment `t0` to `t1` of this hour, and keep the track. */
function stride(g: Game, t: Trip, hours: number, t0: number, t1: number, load?: Load) {
  const from = t.gone, track = steps.get(t)!; t.gone += hours;
  for (const [x, z, n] of t.way || []) if (n > from && n < t.gone) track.push({ x, z, t: t0 + (t1 - t0) * (n - from) / hours, load });
  track.push({ ...whereIs(g, t), t: t1, load });
}
const site = (g: Game, id?: number) => (id === undefined ? undefined : g.buildings.find(b => b.id === id));
/** The store from which this robot brings something to a place soonest, or the nearest one. */
function storeFor(g: Game, at: Place, to?: Place): Building {
  let best = g.buildings[0], least = Infinity;
  for (const s of stores(g)) { const n = walk(g, at, s) + (to ? walk(g, s, to) * 1.001 : 0); if (n < least) { least = n; best = s; } }
  return best;
}
/** One robot for each that the colony has. */
export function muster(g: Game) {
  while (g.bots.length < g.robots) g.bots.push({ at: g.buildings[0]?.id ?? 0, far: 0, gone: 0 });
  while (g.bots.length > g.robots) {
    const r = g.bots.pop()!, b = site(g, r.site ?? r.fix); if (!r.load) continue;
    if (b?.todo && r.site !== undefined) pour(r.load, b.need ||= {}); else if (b?.broken && r.fix !== undefined) pour(r.load, b.fix ||= {}); else pour(r.load, g.stock);
  }
}
/** What can be carried in from here: only goods that the stores have room for. */
function loose(g: Game, p: Place): Load {
  const room = stores(g).reduce((n, b) => n + roomIn(b), 0), out: Load = {};
  for (const s of STOCKS) if ((p.out?.[s] || 0) > 1e-6 && g.stock[s] < room) out[s] = p.out![s];
  return out;
}
/** Trips worth making to a place. Mines are left alone until a cube is full, unless the stores run dry. */
function trips(g: Game, p: Place): number {
  const l = loose(g, p), n = units(l); if (!n) return 0;
  if ('type' in p && p.type !== 'pad' && n < CUBE && !STOCKS.some(s => (l[s] || 0) >= 1 && g.stock[s] < CUBE)) return 0;
  return Math.ceil(cubes(l).length / CARRY);
}
/** What each robot should do. Repairs come first. A quarter of the robots, and all that have nothing to build, bring in what lies outside.
 *  The rest go to the sites in the order of the queue, with no more on one than there is room or work for. Without any supervisor nothing is built. */
export function assign(g: Game, led: number, each: number): (Job | undefined)[] {
  const n = g.robots, out: (Job | undefined)[] = Array(n).fill(undefined), busy: boolean[] = Array(n).fill(false), sites = led > 0 ? openSites(g) : [];
  const bot = (i: number): Bot | undefined => g.bots[i], ids = new Set(sites.map(b => b.id));
  const give = (i: number, job: Job) => { out[i] = job; busy[i] = true; };
  const there = (i: number, b?: Building) => { const r = bot(i), s = b || site(g, r?.site); return !!s && s.todo > 0 && r?.site === s.id && r.at === s.id && r.to === undefined && !r.load && materials(g, s).ready; };
  // Whoever is at work somewhere is called away last.
  const reach = (i: number, p: Place) => { const r = bot(i), s = r?.next || r?.spot; return ((s && awayFrom(g, s, p)) ?? away(g, placeOf(g, r?.to ?? r?.at) || g.buildings[0], p)); };
  const nearest = (p: Place) => {
    let best = -1, least = Infinity;
    for (let i = 0; i < n; i++) if (!busy[i]) { const d = reach(i, p) + (there(i) ? 1000 : 0); if (d < least) { least = d; best = i; } }
    return best;
  };
  // Whoever carries something brings it where it belongs, and a robot with an empty battery does nothing else.
  for (let i = 0; i < n; i++) {
    const r = bot(i); if (!r) continue;
    if (r.load) { if (r.site === undefined) give(i, r.fix !== undefined ? { fix: r.fix } : { clear: r.clear }); else if (ids.has(r.site)) give(i, { site: r.site }); else busy[i] = true; }
    else if (r.low) busy[i] = true;
    else if (r.fix !== undefined && site(g, r.fix)?.fix) give(i, { fix: r.fix });
    else if (r.clear !== undefined && trips(g, placeOf(g, r.clear) || g.buildings[0])) give(i, { clear: r.clear });
  }
  for (const b of g.buildings) if (b.fix && !out.some(j => j?.fix === b.id)) { const i = nearest(b); if (i >= 0) give(i, { fix: b.id }); }
  const vital = (p: Place) => Number(!!(p.out?.food || p.out?.water || p.out?.oxygen)) * 2 + Number(!('type' in p) || p.type === 'pad');
  const yards = [...g.heaps, ...g.buildings].filter(p => p.out && trips(g, p) > 0).sort((a, b) => vital(b) - vital(a));
  const fetch = (most: number) => {
    let now = out.filter(j => j?.clear !== undefined).length;
    for (const p of yards) for (let want = trips(g, p) - out.filter((j, i) => j?.clear === p.id && !bot(i)?.load).length; want > 0 && now < most; want--, now++) { const i = nearest(p); if (i < 0) return; give(i, { clear: p.id }); }
  };
  if (yards.length) fetch(Math.max(1, Math.floor(n / 4)));
  for (const b of sites) {
    let want = Math.min(roomFor(b.type, b.level), Math.max(Math.ceil(cubes(b.need || {}).length / CARRY), Math.ceil(b.todo / Math.max(1e-6, each) * 30 - 1e-9))) - out.filter(x => x?.site === b.id).length;
    // Those at work stay until it is done.
    let here = 0, room = roomFor(b.type, b.level) - out.filter(x => x?.site === b.id).length;
    for (let i = 0; i < n && room > 0; i++) if (!busy[i] && there(i, b)) { give(i, { site: b.id }); want--; room--; here++; }
    for (let i = 0; i < n && want > 0; i++) if (!busy[i] && bot(i)?.site === b.id) { give(i, { site: b.id }); want--; }
    // Nobody sets off who would come too late to help.
    while (want > 0) { const i = nearest(b); if (i < 0 || here && reach(i, b) / WALK > b.todo / (here * each) * 30 * HOURS) break; give(i, { site: b.id }); want--; }
  }
  if (yards.length) fetch(Infinity);
  return out;
}
/** One hour of the robots' work. Gives back what they finished building, or taking down, and what they repaired. */
export function robotsHour(g: Game, led: number, each: number): { done: Building[]; fixed: Building[] } {
  muster(g);
  const jobs = assign(g, led, each), done: Building[] = [], fixed: Building[] = [], v = vigour(g);
  g.bots.forEach((r, i) => {
    let t = v;
    const home = g.buildings[0], lost = !placeOf(g, r.at); if (lost) r.at = home.id;
    // Where it stood, or where it was going, is gone: it walks on from here.
    if (r.to !== undefined ? !placeOf(g, r.to) || !r.way || astray(g, r) : r.spot && (lost || astray(g, r))) reroute(g, r, placeOf(g, r.to) || placeOf(g, r.at)!, WALK);
    const track: Step[] = [{ ...whereIs(g, r), t: 0, load: r.load }]; steps.set(r, track);
    const seen = () => { const last = track[track.length - 1]; if (last.load !== r.load || last.t < 1 - t / v) track.push({ x: last.x, z: last.z, t: 1 - t / v, load: r.load }); };
    // Called off: it takes its load back to a store.
    if (r.load && r.site !== undefined) { const b = site(g, r.site); if (!b || !(b.todo > 0) || b.down) { delete r.site; delete r.hold; } }
    if (r.load && r.fix !== undefined && !site(g, r.fix)?.broken) { delete r.fix; delete r.hold; }
    if (!r.load) { const j = jobs[i]; if (j?.site !== r.site || j?.clear !== r.clear || j?.fix !== r.fix) delete r.hold; for (const k of ['site', 'clear', 'fix'] as const) if (j?.[k] === undefined) delete r[k]; else r[k] = j[k]; }
    r.used ??= 0;
    const wait = (n: number) => { r.hold ??= n; const s = Math.min(t, r.hold); r.hold -= s; t -= s; r.used! += s; if (r.hold > 1e-9) return false; delete r.hold; return true; };
    for (let guard = 0; t > 1e-9 && guard < 12; guard++) {
      seen();
      if (r.to !== undefined) {
        const step = Math.min(t, r.far - r.gone); seen(); stride(g, r, step, 1 - t / v, 1 - (t - step) / v, r.load); t -= step; r.used += step;
        if (r.gone < r.far - 1e-9) break;
        arrive(r);
      }
      const at = placeOf(g, r.at)!, go = (p: Place) => { delete r.hold; depart(g, r, p, WALK); };
      if (r.load) {
        const to = site(g, r.site ?? r.fix) || storeFor(g, at);
        if (at !== to) { go(to); continue; }
        if (!wait(r.fix !== undefined ? FIXING : LOADING)) break;
        if (r.site !== undefined) pour(r.load, to.got ||= {});
        else if (r.fix !== undefined) { to.broken = false; delete to.fault; fixed.push(to); delete r.fix; }
        else { pour(r.load, g.stock); delete r.clear; }
        delete r.load; continue;
      }
      const at0 = site(g, r.site), near = g.bots.filter(x => x.at === r.at && x.to === undefined && x.site === r.site).length, nearly = r.site === r.at && !!at0 && at0.todo > 0 && materials(g, at0).ready && at0.todo / (near * each) * 30 * HOURS < STAY;
      const base = 'type' in at && !!BUILDINGS[at.type].storage && running(at as Building) && !r.hold;
      if (r.used >= BATTERY && !nearly || base && r.used > BATTERY * TOP_UP && r.site !== at.id) { r.low = true; delete r.site; delete r.clear; delete r.fix; }
      const b = site(g, r.site), broken = site(g, r.fix), heap = placeOf(g, r.clear);
      if (r.low || !b && !broken && !heap) {                       // charge, also while there is nothing to do
        const s = storeFor(g, at); if (at !== s) { go(s); continue; }
        r.used = Math.max(0, r.used - t / v * BATTERY / CHARGE); if (!r.used) delete r.low;
        break;
      }
      if (heap) {
        if (at !== heap) { go(heap); continue; }
        if (!wait(LOADING)) break;
        const l: Load = {}; for (const c of cubes(loose(g, heap)).slice(0, CARRY)) { l[c.kind] = (l[c.kind] || 0) + c.n; heap.out![c.kind]! -= c.n; }
        if (units(heap.out) < 1e-6) delete heap.out;
        if (units(l)) r.load = l; else delete r.clear;
        continue;
      }
      const goal = (broken || b)!, want = broken ? broken.fix : b!.need;
      if (want) {
        const from = storeFor(g, at, goal); if (at !== from) { go(from); continue; }
        if (!wait(LOADING)) break;
        r.load = {}; for (const c of cubes(want).slice(0, CARRY)) { r.load[c.kind] = (r.load[c.kind] || 0) + c.n; want[c.kind]! -= c.n; }
        if (units(want) < 1e-6) { if (broken) delete broken.fix; else delete b!.need; }
        continue;
      }
      if (broken) { delete r.fix; continue; }
      if (at !== goal) { go(goal); continue; }
      r.used += t; break;
    }
    seen();
  });
  let cover = led;                                                  // robots that a supervisor has time for
  for (const b of openSites(g)) {
    if (!materials(g, b).ready) continue;
    const n = g.bots.filter(r => r.site === b.id && r.at === b.id && r.to === undefined && !r.low).length;
    const led1 = Math.min(n, cover); cover -= led1;
    b.todo -= (led1 + ALONE * (n - led1)) * each * v / AVERAGE * (1 + bonus(g, b)) / 30 / HOURS;
    if (b.todo < 1e-4) { b.todo = 0; done.push(b); }
  }
  // An empty spot is forgotten once nobody is there.
  if (g.heaps.some(h => !h.out)) g.heaps = g.heaps.filter(h => h.out || g.bots.some(r => r.at === h.id || r.to === h.id) || g.crew.some(p => p.trip?.at === h.id));
  return { done, fixed };
}
/** How much a supervisor who is there in person adds: the better they are, the more. */
export const bonus = (g: Game, b: Building) => g.crew.reduce((n, p) => (p.trip && p.trip.at === b.id && p.trip.to === undefined ? Math.max(n, WATCH[p.skill === 'builder' ? p.rank : 0]) : n), 0);
/** Where everyone sleeps. */
export function homes(g: Game): Map<number, number> {
  const beds = g.buildings.filter(b => running(b) && ['habitat', 'tube', 'hub'].includes(b.type)).sort((a, b) => Number(a.type === 'hub') - Number(b.type === 'hub'));
  const room = beds.flatMap(b => Array<number>(Math.max(1, TILES[b.type][b.level])).fill(b.id)), out = new Map<number, number>();
  if (room.length) g.crew.forEach((p, k) => out.set(p.id, room[k * 7 % room.length]));
  return out;
}
/** One hour of walking for people who have somewhere to be: from the ship to their homes, and supervisors to their first site. People are faster than robots: a tile an hour. */
export function peopleHour(g: Game, bosses: Record<number, Person[]>) {
  const want = new Map<number, number>(); let beds: Map<number, number> | undefined;
  for (const b of openSites(g)) for (const p of bosses[b.id] || []) if (!want.has(p.id)) want.set(p.id, b.id);
  for (const p of g.crew) {
    const to = want.get(p.id), t = p.trip;
    if (!t && to === undefined) continue;
    if (!t?.arriving && to === undefined) { delete p.trip; continue; }
    const w = (p.trip ||= { at: (beds ||= homes(g)).get(p.id) ?? g.buildings[0].id, far: 0, gone: 0 });
    if (w.to === undefined && to !== undefined && w.at !== to) depart(g, w, placeOf(g, to)!, STROLL);
    if (w.to !== undefined && (!w.way || astray(g, w))) reroute(g, w, placeOf(g, w.to) || g.buildings[0], STROLL);
    steps.set(w, [{ ...whereIs(g, w), t: 0 }]);
    if (w.to !== undefined) { const n = Math.min(1, w.far - w.gone); stride(g, w, n, 0, n); if (w.gone >= w.far - 1e-9) { arrive(w); if (w.arriving) delete p.trip; } }
  }
}
/** Send them home from the ship. */
export function welcome(g: Game, list: Person[], from: Place) {
  const beds = homes(g);
  for (const p of list) { const to = placeOf(g, beds.get(p.id)) || g.buildings[0]; if (to.id === from.id) continue; p.trip = { at: from.id, far: 0, gone: 0, arriving: true }; depart(g, p.trip, to, STROLL); }
}
/** Work one robot does in a month, nights and charging included. */
export const pace = (productivity: number) => ROBOT_WORK * productivity;
/** About how many hours until this is finished, with so many robots on it who do the work of `force` supervised ones. */
export function hoursLeft(g: Game, b: Building, n: number, each: number, force: number): number {
  const m = materials(g, b), leg = walk(g, storeFor(g, b, b), b) / AVERAGE + LOADING, rounds = Math.ceil(cubes(b.need || {}).length / CARRY);
  const last = Math.max(0, ...g.bots.filter(r => r.site === b.id && r.to !== undefined).map(r => r.far - r.gone));
  return (m.ready ? last : rounds ? (2 * Math.ceil(rounds / n) - 1) * leg + last : last) + b.todo / (force * each * (1 + bonus(g, b))) * 30 * HOURS;
}
/** What is left in its battery, in percent. */
export const chargeOf = (r: Bot) => Math.round(100 * (1 - Math.min(1, (r.used || 0) / BATTERY)));
/** What each robot is doing now, in words. `idle`: it has nothing to do. */
export function botStatus(g: Game, led: number, each: number): { text: string; idle?: boolean }[] {
  const jobs = assign(g, led, each), sites = openSites(g), name = (p?: Place) => (p && 'type' in p ? 'the ' + nameOf(p).toLowerCase() : 'the goods on the ground');
  return g.bots.map((r, i) => {
    const own = site(g, r.site ?? r.fix), b = own && (r.fix !== undefined || own.todo > 0) ? own : undefined, going = r.to !== undefined;
    if (r.load) {
      const what = Object.entries(r.load).filter(([, n]) => n! > 0.05).map(([s, n]) => `${Math.round(n! * 10) / 10} ${CARGO[s as Stock].name.toLowerCase()}`).join(' and ');
      if (b && !going && r.at === b.id) return { text: r.fix !== undefined ? `Repairing ${name(b)}` : `Unloading ${what} at ${name(b)}` };
      return { text: `Carrying ${what} to ${b ? name(b) : 'a store'}` };
    }
    if (r.low) return { text: going ? 'Walking back to charge' : 'Charging' };
    if (r.fix !== undefined) return { text: `Fetching a part for ${name(b)}` };
    if (r.clear !== undefined) { const p = placeOf(g, r.clear); return { text: p && 'type' in p ? `Fetching what ${name(p)} has made or unloaded` : 'Fetching goods from the ground' }; }
    if (b) {
      if (b.need) return { text: `Fetching materials for ${name(b)}` };
      if (going) return { text: `Walking to ${name(b)}` };
      return { text: materials(g, b).ready ? `${b.down ? 'Taking down' : b.upgrading ? 'Enlarging' : 'Building'} ${name(b)}` : `At ${name(b)}, waiting for the last materials` };
    }
    const next = site(g, jobs[i]?.site);
    if (next) return { text: `About to start on ${name(next)}` };
    return { idle: true, text: !sites.length ? 'Free: nothing to build' : !led ? 'Free: nobody has time to supervise' : 'Free: the building sites have all the robots they have room for' };
  });
}
