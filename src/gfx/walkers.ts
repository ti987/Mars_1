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
import { TILES } from '../sim/data';
import { Building, Game, indoors, layout, running, tilesOf } from '../sim/state';
import { Economy } from '../sim/economy';
import { Hex, key, neighbours } from '../sim/hex';
import { Person } from '../sim/people';
import { domeR, figures } from './models';
import { Terrain, corner, hexOf, hexX, hexZ } from './terrain';

type Spot = { x: number; z: number };
/** A corner where tiles meet. `zone`: 0 outside, or the dome it lies in. */
interface Node { id: string; x: number; y: number; z: number; zone: number; links: { to: Node; via?: Node[] }[]; seen: number; from?: Node }
interface Walker {
  id: number; robot: boolean; person?: Person; at: Node; x: number; y: number; z: number; dir: number;
  path: Node[]; wait: number; inside: boolean; busy: boolean; look?: Spot; phase: number; off: number; goal: number;
}
export interface Walk { a: Building; b: Building; from: THREE.Vector3; to: THREE.Vector3 }
const PEOPLE = 70, ROBOTS = 40, TALL = 0.4, SHIRT = { engineer: 0xe08a3c, botanist: 0x5fae4a, geologist: 0xb0703f, scientist: 0x4c8fd0, doctor: 0xf2f2ee, builder: 0xe6c02e, child: 0xd873a6 };
const SKIN = [0xf0c8a4, 0xd9a273, 0xb07a4e, 0x8a5a38, 0x5f3d28], AXIS = new THREE.Vector3(0, 1, 0), HIP = new THREE.Vector3(0, 0, 1);
const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const side = (a: Spot, b: Spot, p: Spot) => Math.sign((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
const cross = (a: Spot, b: Spot, c: Spot, d: Spot) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
/** Where work can be seen from outside, so the crew stands beside it. */
const OPEN = ['green', 'park', 'mine', 'ice', 'solar', 'pad'];

export class Walkers {
  group = new THREE.Group();
  private all: Walker[] = [];
  private nodes = new Map<string, Node>();
  private sig = ''; private run = 0;
  private g!: Game; private terrain!: Terrain;
  private work = new Map<number, number>();    // person or robot (negative) -> building
  private home = new Map<number, number>();
  private near = new Map<number, Node[]>();    // corners around a building
  private mesh: Record<'body' | 'arm' | 'suit' | 'shirt' | 'head' | 'leg' | 'spark', THREE.InstancedMesh>;

  constructor() {
    const f = figures(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), hot = new THREE.MeshBasicMaterial({ color: 0xfff0b0, toneMapped: false });
    const make = (geo: THREE.BufferGeometry, n: number, m: THREE.Material = mat) => { const o = new THREE.InstancedMesh(geo, m, n); o.frustumCulled = false; o.castShadow = m === mat; o.receiveShadow = m === mat; o.count = 0; this.group.add(o); return o; };
    this.mesh = { body: make(f.body, ROBOTS), arm: make(f.arm, ROBOTS), suit: make(f.suit, PEOPLE), shirt: make(f.shirt, PEOPLE), head: make(f.head, PEOPLE), leg: make(f.leg, PEOPLE * 2), spark: make(f.spark, ROBOTS, hot) };
  }
  clear() { this.all = []; this.nodes.clear(); this.sig = ''; }

  /** Bring everyone in line with the game. */
  sync(g: Game, e: Economy, terrain: Terrain, walks: Walk[], doors: Map<number, number>) {
    this.g = g; this.terrain = terrain;
    const sig = g.buildings.map(b => [b.id, b.q, b.r, b.level, b.turn, running(b) ? 1 : 0, b.next ? 1 : 0].join()).join(';');
    if (sig !== this.sig) { this.sig = sig; this.map(walks, doors); }
    // Who goes where.
    this.work.clear(); this.home.clear();
    for (const [id, list] of Object.entries(e.jobs)) for (const p of list) this.work.set(p.id, Number(id));
    for (const [id, list] of Object.entries(e.bosses)) for (const p of list) if (!this.work.has(p.id)) this.work.set(p.id, Number(id));
    let i = 0;
    for (const [id, n] of Object.entries(e.sites)) for (let k = 0; k < n && i < ROBOTS; k++) this.work.set(-++i, Number(id));
    const beds = g.buildings.filter(b => running(b) && ['habitat', 'tube', 'hub'].includes(b.type)).sort((a, b) => Number(a.type === 'hub') - Number(b.type === 'hub'));
    const people = g.crew.slice(0, PEOPLE), room = beds.flatMap(b => Array<number>(Math.max(1, TILES[b.type][b.level])).fill(b.id));
    people.forEach((p, k) => { if (room.length) this.home.set(p.id, room[k * 7 % room.length]); });
    const want = [...people.map(p => ({ id: p.id, robot: false, person: p })), ...Array.from({ length: Math.min(ROBOTS, g.robots) }, (_, k) => ({ id: -k - 1, robot: true, person: undefined }))];
    const old = new Map(this.all.map(w => [w.id, w]));
    this.all = want.map(o => {
      const w = old.get(o.id); if (w) { w.person = o.person; return w; }
      const spot = this.around(this.work.get(o.id) ?? this.home.get(o.id) ?? g.buildings[0]?.id), at = spot.length ? any(spot) : [...this.nodes.values()][0];
      if (!at) return null;
      return { ...o, at, x: at.x, y: at.y, z: at.z, dir: Math.random() * 6, path: [], wait: Math.random() * 4, inside: false, busy: false, phase: Math.random() * 6, off: (Math.random() - 0.5) * 0.26, goal: 0 } as Walker;
    }).filter((w): w is Walker => !!w);
    // Whoever has a new place to be sets off soon.
    for (const w of this.all) { const to = this.work.get(w.id) || 0; if (to !== w.goal) { w.goal = to; w.busy = false; w.wait = Math.min(w.wait, Math.random() * 1.5); if (w.robot) w.path = w.path.slice(0, 1); } }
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
      const n: Node = { id, x: c.x, y: y(c.x, c.z, zone), z: c.z, zone, links: [], seen: 0 };
      this.nodes.set(id, n); return n;
    };
    for (const k of new Set([...l.reach, ...l.roof.keys()])) {
      const [q, r] = k.split(',').map(Number), h = { q, r }; if (!g.tiles[k] || !l.roof.has(k) && steep(h)) continue;
      for (let i = 0; i < 6; i++) {
        const c = corner(h, i), d = corner(h, (i + 1) % 6), mx = (c.x + d.x) / 2, mz = (c.z + d.z) / 2, o = hexOf(2 * mx - hexX(h), 2 * mz - hexZ(h)), own = l.at.get(k);
        if (own && own === l.at.get(key(o.q, o.r)) || !l.roof.has(key(o.q, o.r)) && steep(o)) continue;
        const a = node(c), b = node(d);
        if (!a || !b || a.zone !== b.zone || a.links.some(x => x.to === b) || !a.zone && walks.some(w => cross(a, b, w.from, w.to))) continue;
        a.links.push({ to: b }); b.links.push({ to: a });
      }
    }
    const list = [...this.nodes.values()].filter(n => n.links.length);
    const closest = (p: Spot, zone: number) => list.filter(n => n.zone === zone).sort((m, n) => gap(m, p) - gap(n, p))[0];
    const point = (x: number, z: number, zone: number): Node => ({ id: '', x, y: y(x, z, zone), z, zone, links: [], seen: 0 });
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
    // Everyone stays where they were, as far as that is still a place.
    if (list.length) for (const w of this.all) {
      const same = this.nodes.get(w.at.id); w.path = []; if (was !== this.nodes) w.busy = false;
      w.at = same?.links.length && same.zone === w.at.zone ? same : closest(w, w.at.zone) || closest(w, 0) || list[0];
      if (gap(w, w.at) > 0.05) w.path = [w.at];
    }
  }
  private around(id: number | undefined): Node[] { return (id !== undefined && this.near.get(id)) || []; }
  /** The shortest way to any of these corners. */
  private way(from: Node, to: Node[]): Node[] | null {
    const goal = new Set(to), run = ++this.run; if (goal.has(from)) return [];
    let edge = [from]; from.seen = run; from.from = undefined;
    while (edge.length) {
      const next: Node[] = [];
      for (const n of edge) for (const { to: m } of n.links) {
        if (m.seen === run) continue;
        m.seen = run; m.from = n;
        if (goal.has(m)) {
          const out: Node[] = [];
          for (let x: Node | undefined = m; x && x !== from; x = x.from) { const via = x.from!.links.find(o => o.to === x)!.via; out.unshift(...(via || []), x); }
          return out;
        }
        next.push(m);
      }
      edge = next;
    }
    return null;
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
        if (!w.robot && !(b.todo > 0) && !OPEN.includes(b.type)) w.inside = true;
        return;
      }
    }
    w.busy = false;
    const home = this.around(this.home.get(w.id)), dice = Math.random();
    let to: Node[] = [];
    if (w.robot) to = beside.length ? [any(beside)] : this.around(this.g.buildings[0]?.id);
    else if (beside.length && dice < (build ? 0.8 : 0.5)) to = [any(beside)];
    else if (home.length && dice < 0.85) to = [any(home)];
    else { const parks = this.g.buildings.filter(b => running(b) && ['dome', 'park'].includes(b.type)), p = parks.length ? any(parks) : undefined;
      to = p?.type === 'dome' ? [...neighbours(p), p].flatMap(h => [0, 1, 2].map(i => { const c = corner(h, i); return this.nodes.get(Math.round(c.x * 20) + ',' + Math.round(c.z * 20)); })).filter((n): n is Node => !!n?.links.length) : this.around(p?.id);
      if (to.length) to = [any(to)]; }
    w.path = (to.length && this.way(w.at, to)) || [];
    if (!w.path.length) { w.wait = w.robot && !build ? 6 + Math.random() * 9 : 1.5 + Math.random() * 3; if (w.robot && build && beside.includes(w.at)) { w.busy = true; w.look = { x: hexX(site!), z: hexZ(site!) }; } }
  }
  step(dt: number, time: number) {
    const n = { body: 0, arm: 0, suit: 0, shirt: 0, head: 0, leg: 0, spark: 0 }, m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const put = (k: keyof typeof n, color?: number) => { const o = this.mesh[k]; o.setMatrixAt(n[k], m); if (color !== undefined) o.setColorAt(n[k], c.setHex(color)); n[k]++; };
    for (const w of this.all) {
      let going = false;
      if (w.path.length) {
        const to = w.path[0], dx = to.x - w.x, dz = to.z - w.z, d = Math.hypot(dx, dz), step = dt * (w.robot ? 0.75 + 0.3 * w.path.length : 0.6);   // robots hurry when it is far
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
        const job = this.building(this.work.get(w.id)), on = w.busy && !going && !!job && job.todo > 0, swing = on ? Math.sin(time * 2.3 + w.phase) : 0;
        s.setScalar(1.15); m.compose(p.set(x, w.y, z), q, s); put('body');
        q2.setFromAxisAngle(HIP, on ? 0.25 + swing * 0.45 : 1.0).premultiply(q);
        p.set(0.08, 0.32, 0).applyQuaternion(q).multiplyScalar(1.15).add(new THREE.Vector3(x, w.y, z)); m.compose(p, q2, s); put('arm');
        if (on && Math.sin(time * 1.1 + w.phase * 3) > 0 && Math.random() < 0.6) {
          p.add(new THREE.Vector3(0.29, -0.24, 0).multiplyScalar(1.15).applyQuaternion(q2)); m.compose(p, q2, s.setScalar(0.5 + Math.random() * 1.3)); put('spark');
        }
        continue;
      }
      const tall = TALL * (w.person?.born ? 0.62 : 1), out = !w.at.zone, hop = going ? Math.abs(Math.sin(beat)) * 0.02 : 0;
      s.setScalar(tall); m.compose(p.set(x, w.y + hop, z), q, s);
      if (out) put('suit'); else { put('shirt', SHIRT[w.person?.skill || 'child']); put('head', SKIN[w.id * 7 % SKIN.length]); }
      for (const k of [-1, 1]) {
        q2.setFromAxisAngle(HIP, going ? Math.sin(beat) * 0.6 * k : 0).premultiply(q);
        p.set(0, 0.47, 0.075 * k).multiplyScalar(tall).applyQuaternion(q).add(new THREE.Vector3(x, w.y + hop, z)); m.compose(p, q2, s); put('leg', out ? 0xf2eee6 : 0x3e4a5c);
      }
    }
    for (const k of Object.keys(n) as (keyof typeof n)[]) { const o = this.mesh[k]; o.count = n[k]; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
  }
  private face(w: Walker, want: number, f: number) { const t = want - w.dir; w.dir += Math.atan2(Math.sin(t), Math.cos(t)) * Math.min(1, f); }
  /** How many are out and about now: for tests. */
  count() { return { people: this.mesh.suit.count + this.mesh.shirt.count, robots: this.mesh.body.count, building: this.all.filter(w => w.robot && w.busy).length, moving: this.all.filter(w => w.path.length).length }; }
}
