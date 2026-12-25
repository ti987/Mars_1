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

// The people and robots you see: they walk along the edges of tiles, in and
// out of the airlocks, between where they live, work and build.
import * as THREE from 'three';
import { Building, Game, indoors, layout, running, tilesOf } from '../sim/state';
import { Economy } from '../sim/economy';
import { Hex, cheapest, key, neighbours } from '../sim/hex';
import { Person } from '../sim/people';
import { Trip, cubes, homes, materials, stepCost, vigour } from '../sim/robots';
import { EDGE, GOODS, HIGH, SHIRT, skinOf } from './looks';
import { domeR, figures } from './models';
import { Terrain, corner, hexOf, hexX, hexZ } from './terrain';

type Spot = { x: number; z: number };
/** A corner where tiles meet. `zone`: 0 outside, or the dome it lies in. */
interface Node { id: string; x: number; y: number; z: number; zone: number; links: { to: Node; via?: Node[]; cost?: number }[] }
interface Walker {
  id: number; robot: boolean; person?: Person; at: Node; x: number; y: number; z: number; dir: number;
  path: Node[]; wait: number; inside: boolean; busy: boolean; look?: Spot; phase: number; off: number; goal: number;
  /** Robots: the trip being drawn, and its way with the distance to each point. */
  trip?: string; stand?: Stand; way?: { n: Spot & { y: number }; far: number }[];
}
/** A place to stand that nobody else has: at a corner, or behind it where it is crowded. */
interface Stand { id: number; node: Node; x: number; y: number; z: number }
export interface Walk { a: Building; b: Building; from: THREE.Vector3; to: THREE.Vector3 }
const PEOPLE = 70, ROBOTS = 40, TALL = 0.4;
const AXIS = new THREE.Vector3(0, 1, 0), HIP = new THREE.Vector3(0, 0, 1);
const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const side = (a: Spot, b: Spot, p: Spot) => Math.sign((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
const cross = (a: Spot, b: Spot, c: Spot, d: Spot) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
/** Where work can be seen from outside, so the crew stands beside it. */
const OPEN = ['green', 'park', 'mine', 'ice', 'solar', 'pad'];

export class Walkers {
  group = new THREE.Group();
  private all: Walker[] = [];
  private nodes = new Map<string, Node>();
  private sig = '';
  private g!: Game; private terrain!: Terrain;
  private work = new Map<number, number>();    // person or robot (negative) -> building
  private home = new Map<number, number>();
  private near = new Map<number, Node[]>();    // corners around a building
  /** How much of the current hour has gone by. */
  part = 0;
  private cargo: THREE.InstancedMesh;
  private mesh: Record<'body' | 'arm' | 'suit' | 'shirt' | 'head' | 'leg' | 'spark', THREE.InstancedMesh>;

  constructor() {
    const f = figures(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), hot = new THREE.MeshBasicMaterial({ color: 0xfff0b0, toneMapped: false });
    const make = (geo: THREE.BufferGeometry, n: number, m: THREE.Material = mat) => { const o = new THREE.InstancedMesh(geo, m, n); o.frustumCulled = false; o.castShadow = m === mat; o.receiveShadow = m === mat; o.count = 0; this.group.add(o); return o; };
    this.mesh = { body: make(f.body, ROBOTS), arm: make(f.arm, ROBOTS), suit: make(f.suit, PEOPLE), shirt: make(f.shirt, PEOPLE), head: make(f.head, PEOPLE), leg: make(f.leg, PEOPLE * 2), spark: make(f.spark, ROBOTS, hot) };
    const cube = new THREE.BoxGeometry(EDGE, HIGH, EDGE); cube.translate(0, HIGH / 2, 0);
    this.cargo = make(cube, ROBOTS * 2, new THREE.MeshStandardMaterial({ roughness: 0.55 })); this.cargo.castShadow = true;
  }
  clear() { this.all = []; this.nodes.clear(); this.sig = ''; }

  /** Bring everyone in line with the game. */
  sync(g: Game, e: Economy, terrain: Terrain, walks: Walk[], doors: Map<number, number>) {
    this.g = g; this.terrain = terrain;
    const sig = g.buildings.map(b => [b.id, b.q, b.r, b.level, b.turn, running(b) ? 1 : 0, b.next ? 1 : 0, b.path?.length].join()).join(';');
    if (sig !== this.sig) { this.sig = sig; this.map(walks, doors); }
    // Who goes where.
    this.work.clear(); this.home.clear();
    for (const [id, list] of Object.entries(e.jobs)) for (const p of list) this.work.set(p.id, Number(id));
    for (const [id, list] of Object.entries(e.bosses)) for (const p of list) if (!this.work.has(p.id)) this.work.set(p.id, Number(id));
    const people = g.crew.slice(0, PEOPLE); this.home = homes(g);
    for (const h of g.heaps) if (!this.near.has(h.id)) this.beside(h);
    const want = [...people.map(p => ({ id: p.id, robot: false, person: p })), ...Array.from({ length: Math.min(ROBOTS, g.robots) }, (_, k) => ({ id: -k - 1, robot: true, person: undefined }))];
    const old = new Map(this.all.map(w => [w.id, w]));
    this.all = want.map(o => {
      const w = old.get(o.id); if (w) { w.person = o.person; return w; }
      const spot = this.around(o.person?.trip?.at ?? this.work.get(o.id) ?? this.home.get(o.id) ?? g.buildings[0]?.id), at = spot.length ? any(spot) : [...this.nodes.values()][0];
      if (!at) return null;
      return { ...o, at, x: at.x, y: at.y, z: at.z, dir: Math.random() * 6, path: [], wait: Math.random() * 4, inside: false, busy: false, phase: Math.random() * 6, off: (Math.random() - 0.5) * 0.26, goal: 0 } as Walker;
    }).filter((w): w is Walker => !!w);
    // Whoever has a new place to be sets off soon.
    for (const w of this.all) { const to = this.work.get(w.id) || 0; if (to !== w.goal) { w.goal = to; w.busy = false; w.wait = Math.min(w.wait, Math.random() * 1.5); } }
  }

  /** All the ways to walk. */
  private map(walks: Walk[], doors: Map<number, number>) {
    const g = this.g, l = layout(g), domes = g.buildings.filter(b => b.type === 'dome'), was = this.nodes;
    const mid = (b: Hex) => ({ x: hexX(b), z: hexZ(b) }), gap = (p: Spot, q: Spot) => Math.hypot(p.x - q.x, p.z - q.z), wide = (b: Building) => domeR(b.level);
    const y = (x: number, z: number, zone: number) => this.terrain.groundAt(x, z) + (zone ? 0.1 : 0.03);
    this.nodes = new Map(); this.near.clear();
    const steep = (h: Hex) => { const t = g.tiles[key(h.q, h.r)]; return !t || t.terrain === 'mountain' || t.terrain === 'crater'; };
    const node = (c: Spot): Node | null => {
      const id = Math.round(c.x * 20) + ',' + Math.round(c.z * 20), have = this.nodes.get(id); if (have) return have;
      let zone = 0;
      for (const d of domes) { const r = gap(c, mid(d)); if (r < wide(d) - 0.25) zone = d.id; else if (r < wide(d) + 0.3) return null; }
      const n: Node = { id, x: c.x, y: y(c.x, c.z, zone), z: c.z, zone, links: [] };
      this.nodes.set(id, n); return n;
    };
    for (const k of new Set([...l.reach, ...l.roof.keys()])) {
      const [q, r] = k.split(',').map(Number), h = { q, r }; if (!g.tiles[k] || !l.roof.has(k) && steep(h)) continue;
      for (let i = 0; i < 6; i++) {
        const c = corner(h, i), d = corner(h, (i + 1) % 6), mx = (c.x + d.x) / 2, mz = (c.z + d.z) / 2, o = hexOf(2 * mx - hexX(h), 2 * mz - hexZ(h)), own = l.at.get(k);
        if (own && own.type !== 'road' && own === l.at.get(key(o.q, o.r)) || !l.roof.has(key(o.q, o.r)) && steep(o)) continue;
        const a = node(c), b = node(d);
        if (!a || !b || a.zone !== b.zone || a.links.some(x => x.to === b) || !a.zone && walks.some(w => cross(a, b, w.from, w.to))) continue;
        const cost = Math.min(stepCost(g, h) || 9, stepCost(g, o) || 9); a.links.push({ to: b, cost }); b.links.push({ to: a, cost });
      }
    }
    const list = [...this.nodes.values()].filter(n => n.links.length);
    const closest = (p: Spot, zone: number) => list.filter(n => n.zone === zone).sort((m, n) => gap(m, p) - gap(n, p))[0];
    const point = (x: number, z: number, zone: number): Node => ({ id: '', x, y: y(x, z, zone), z, zone, links: [] });
    const join = (a: Node | undefined, b: Node | undefined, via: Node[]) => { if (a && b) { a.links.push({ to: b, via }); b.links.push({ to: a, via: [...via].reverse() }); } };
    for (const d of domes) if (running(d)) {
      const a = doors.get(d.id) || 0, c = mid(d), R = wide(d), p = (r: number) => ({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }), i = p(R - 0.3), o = p(R + 1.9);
      join(closest(i, d.id), closest(o, 0), [point(i.x, i.z, d.id), point(o.x, o.z, 0)]);
    }
    for (const w of walks) join(closest(w.from, w.a.id), closest(w.to, w.b.id), [point(w.from.x, w.from.z, w.a.id), point(w.to.x, w.to.z, w.b.id)]);
    for (const b of g.buildings) {
      const zone = b.type !== 'dome' && indoors(g, b) ? l.roof.get(key(b.q, b.r))!.id : 0, c = mid(b);
      if (b.type === 'dome') { this.near.set(b.id, list.filter(n => !n.zone && Math.abs(gap(n, c) - wide(b) - 1) < 0.8)); continue; }
      const own = new Set(tilesOf(b).flatMap(h => [0, 1, 2, 3, 4, 5].map(i => { const p = corner(h, i); return Math.round(p.x * 20) + ',' + Math.round(p.z * 20); })));
      this.near.set(b.id, list.filter(n => n.zone === zone && own.has(n.id)));
    }
    this.list = list; for (const h of g.heaps) this.beside(h);
    // Everyone stays where they were, as far as that is still a place.
    if (list.length) for (const w of this.all) {
      const same = this.nodes.get(w.at.id); w.path = []; w.trip = w.stand = undefined; if (was !== this.nodes) w.busy = false;
      w.at = same?.links.length && same.zone === w.at.zone ? same : closest(w, w.at.zone) || closest(w, 0) || list[0];
      if (gap(w, w.at) > 0.05) w.path = [w.at];
    }
  }
  private list: Node[] = [];
  /** The corners nearest to goods on open ground. */
  private beside(h: Hex & { id: number }) { const x = hexX(h), z = hexZ(h); this.near.set(h.id, this.list.filter(n => !n.zone).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, 6)); }
  private around(id: number | undefined): Node[] { return (id !== undefined && this.near.get(id)) || []; }
  /** The shortest way to any of these corners. */
  private way(from: Node, to: Node[]): Node[] | null {
    const goal = new Set(to), found = cheapest([from], n => n.id, n => n.links.map((l): [Node, number] => [l.to, l.cost ?? 4]), n => goal.has(n));
    if (!found) return null;
    let last = from;
    return found.way.flatMap(n => { const via = last.links.find(l => l.to === n)?.via || []; last = n; return [...via, n]; });
  }
  /** Find a free place to stand at a building or a heap, away from the others there. */
  private claim(w: Walker, id: number): Stand | undefined {
    if (w.stand?.id === id) return w.stand;
    const taken = this.all.filter(o => o !== w && o.stand).map(o => o.stand!), at = this.building(id) || this.g.heaps.find(h => h.id === id), free = (p: Spot) => Math.min(9, ...taken.map(o => Math.hypot(o.x - p.x, o.z - p.z)));
    for (let ring = 0; ring < 8; ring++) {
      const list = this.around(id).map(n => {
        const dx = at ? n.x - hexX(at) : 1, dz = at ? n.z - hexZ(at) : 0, d = Math.hypot(dx, dz) || 1, x = n.x + dx / d * ring * 0.55, z = n.z + dz / d * ring * 0.55;
        return { id, node: n, x, y: ring ? this.terrain.groundAt(x, z) + (n.zone ? 0.1 : 0.03) : n.y, z };
      }), gap = Math.max(...list.map(free)), best = list.find(o => free(o) === gap);
      if (!best) return undefined;
      if (gap > 0.5 || ring === 7) return w.stand = best;
    }
  }
  /** Robots, and people with somewhere to be, are where the rules say: at a place, or so far along the way to the next. */
  private follow(w: Walker, r: Trip, dt: number) {
    const i = Math.abs(w.id) - 1;
    const trip = r.at + '>' + (r.to ?? ''), fresh = w.trip === undefined;
    if (w.trip !== trip) {
      w.trip = trip; w.way = undefined; const from = this.claim(w, r.at), to = r.to === undefined ? undefined : this.claim(w, r.to), first: Spot & { y: number } = from || w.at;
      w.at = to?.node || from?.node || w.at;
      if (to) { let far = 0, last: Spot = first; w.way = [first, ...(from && this.way(from.node, [to.node]) || []), to].map(n => { far += Math.hypot(n.x - last.x, n.z - last.z); last = n; return { n, far }; }); }
    }
    const here = w.stand || w.at; let x = here.x, y = here.y, z = here.z, going = false;
    if (w.way && r.to !== undefined) {
      const l = w.way, d = Math.min(1, (r.gone + this.part * (w.robot ? vigour(this.g) : 1)) / r.far) * l[l.length - 1].far, k = Math.max(1, l.findIndex(o => o.far >= d - 1e-6)), a = l[k - 1] || l[0], b = l[k] || a, f = b.far > a.far ? (d - a.far) / (b.far - a.far) : 1;
      x = a.n.x + (b.n.x - a.n.x) * f; y = a.n.y + (b.n.y - a.n.y) * f; z = a.n.z + (b.n.z - a.n.z) * f; going = true;
      if (b.far > a.far) this.face(w, Math.atan2(-(b.n.z - a.n.z), b.n.x - a.n.x), fresh ? 1 : dt * 9);
    }
    const s = fresh || Math.hypot(x - w.x, z - w.z) > 6 ? 1 : Math.min(1, dt * 12); w.x += (x - w.x) * s; w.y += (y - w.y) * s; w.z += (z - w.z) * s;
    const site = this.building(r.at), bot = w.robot ? this.g.bots[i] : undefined;
    w.busy = !going && !!site && (site.todo > 0 && (!bot || bot.site === site.id) && materials(this.g, site).ready || !!bot?.load && bot.fix === site.id);
    w.inside = false;
    if (w.busy) this.face(w, Math.atan2(-(hexZ(site!) - w.z), hexX(site!) - w.x), dt * 4);
    return going;
  }
  private building(id: number | undefined) { return this.g.buildings.find(b => b.id === id); }
  /** Reached the end of the way: stand there for a while, or set off again. */
  private decide(w: Walker) {
    const job = this.work.get(w.id), site = this.building(job), beside = this.around(job), build = !!site && site.todo > 0;
    w.inside = false;
    if (!w.busy) {
      // Arrived somewhere, or had nothing to do: what now?
      const here = [...this.near].find(([id, list]) => (id === job || id === this.home.get(w.id)) && list.includes(w.at)), b = here && this.building(here[0]);
      if (b) {
        w.busy = true; w.look = { x: hexX(b), z: hexZ(b) }; w.wait = 3 + Math.random() * 5;
        if (!(b.todo > 0) && !OPEN.includes(b.type)) w.inside = true;
        return;
      }
    }
    w.busy = false;
    const home = this.around(this.home.get(w.id)), dice = Math.random();
    let to: Node[] = [];
    if (beside.length && dice < (build ? 0.8 : 0.5)) to = [any(beside)];
    else if (home.length && dice < 0.85) to = [any(home)];
    else { const parks = this.g.buildings.filter(b => running(b) && ['dome', 'park'].includes(b.type)), p = parks.length ? any(parks) : undefined;
      to = p?.type === 'dome' ? [...neighbours(p), p].flatMap(h => [0, 1, 2].map(i => { const c = corner(h, i); return this.nodes.get(Math.round(c.x * 20) + ',' + Math.round(c.z * 20)); })).filter((n): n is Node => !!n?.links.length) : this.around(p?.id);
      if (to.length) to = [any(to)]; }
    w.path = (to.length && this.way(w.at, to)) || [];
    if (!w.path.length) { w.wait = 1.5 + Math.random() * 3; }
  }
  step(dt: number, time: number) {
    const n = { body: 0, arm: 0, suit: 0, shirt: 0, head: 0, leg: 0, spark: 0 }, m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const put = (k: keyof typeof n, color?: number) => { const o = this.mesh[k]; o.setMatrixAt(n[k], m); if (color !== undefined) o.setColorAt(n[k], c.setHex(color)); n[k]++; };
    let load = 0; const flat = new THREE.Vector3();
    for (const w of this.all) {
      let going = false; const bot = w.robot ? this.g.bots[-w.id - 1] : undefined;
      if (w.robot) { if (bot) going = this.follow(w, bot, dt); }
      else if (w.person?.trip) { going = this.follow(w, w.person.trip, dt); w.path = []; w.wait = 0; }
      else if (w.path.length) {
        w.trip = undefined;
        const to = w.path[0], dx = to.x - w.x, dz = to.z - w.z, d = Math.hypot(dx, dz), step = dt * 0.6;
        if (d <= step) { w.x = to.x; w.y = to.y; w.z = to.z; w.path.shift(); w.at = to.id ? to : { ...w.at, zone: to.zone }; if (!w.path.length) { w.at = to; w.wait = 0; } }
        else { w.x += dx / d * step; w.y += (to.y - w.y) * step / d; w.z += dz / d * step; }
        if (d > 0.01) this.face(w, Math.atan2(-dz, dx), dt * 7);
        going = true;
      } else if (w.wait > 0) { w.wait -= dt; if (w.busy && w.look) this.face(w, Math.atan2(-(w.look.z - w.z), w.look.x - w.x), dt * 4); }
      else this.decide(w);
      if (w.inside && !going) continue;
      q.setFromAxisAngle(AXIS, w.dir);
      // Keep to one side, so that people can pass each other.
      const x = w.x + Math.sin(w.dir) * w.off, z = w.z + Math.cos(w.dir) * w.off, beat = time * 9 + w.phase;
      if (w.robot) {
        const on = w.busy, swing = on ? Math.sin(time * 2.3 + w.phase) : 0;
        s.setScalar(1.15); m.compose(p.set(x, w.y, z), q, s); put('body');
        // What it carries is stacked on its back.
        if (bot?.load) cubes(bot.load).slice(0, 2).forEach((u, i) => {
          p.set(-0.1, 0.36 + i * (HIGH + 0.01), 0).applyQuaternion(q).add(flat.set(x, w.y, z)); m.compose(p, q, s.set(1, u.n / 5, 1));
          this.cargo.setMatrixAt(load, m); this.cargo.setColorAt(load++, c.setHex(GOODS[u.kind]));
        });
        s.setScalar(1.15);
        q2.setFromAxisAngle(HIP, on ? 0.25 + swing * 0.45 : 1.0).premultiply(q);
        p.set(0.08, 0.32, 0).applyQuaternion(q).multiplyScalar(1.15).add(new THREE.Vector3(x, w.y, z)); m.compose(p, q2, s); put('arm');
        if (on && Math.sin(time * 1.1 + w.phase * 3) > 0 && Math.random() < 0.6) {
          p.add(new THREE.Vector3(0.29, -0.24, 0).multiplyScalar(1.15).applyQuaternion(q2)); m.compose(p, q2, s.setScalar(0.5 + Math.random() * 1.3)); put('spark');
        }
        continue;
      }
      const tall = TALL * (w.person?.born ? 0.62 : 1), out = !w.at.zone, hop = going ? Math.abs(Math.sin(beat)) * 0.02 : 0;
      s.setScalar(tall); m.compose(p.set(x, w.y + hop, z), q, s);
      if (out) put('suit'); else { put('shirt', SHIRT[w.person?.skill || 'child']); put('head', skinOf(w.id)); }
      for (const k of [-1, 1]) {
        q2.setFromAxisAngle(HIP, going ? Math.sin(beat) * 0.6 * k : 0).premultiply(q);
        p.set(0, 0.47, 0.075 * k).multiplyScalar(tall).applyQuaternion(q).add(new THREE.Vector3(x, w.y + hop, z)); m.compose(p, q2, s); put('leg', out ? 0xf2eee6 : 0x3e4a5c);
      }
    }
    this.cargo.count = load; this.cargo.instanceMatrix.needsUpdate = true; if (this.cargo.instanceColor) this.cargo.instanceColor.needsUpdate = true;
    for (const k of Object.keys(n) as (keyof typeof n)[]) { const o = this.mesh[k]; o.count = n[k]; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
  }
  private face(w: Walker, want: number, f: number) { const t = want - w.dir; w.dir += Math.atan2(Math.sin(t), Math.cos(t)) * Math.min(1, f); }
  /** How many are out and about now: for tests. */
  count() { return { people: this.mesh.suit.count + this.mesh.shirt.count, robots: this.mesh.body.count, building: this.all.filter(w => w.robot && w.busy).length, moving: this.all.filter(w => w.path.length || w.person?.trip?.to !== undefined || w.robot && this.g.bots[-w.id - 1]?.to !== undefined).length, cubes: this.cargo.count }; }
}
