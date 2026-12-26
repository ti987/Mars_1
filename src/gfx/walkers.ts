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
import { BUILDINGS } from '../sim/data';
import { Game, running } from '../sim/state';
import { Economy } from '../sim/economy';
import { cornerId, neighbours } from '../sim/hex';
import { Person } from '../sim/people';
import { Load, Trip, cubes, homes, lastHour, materials, placeOf, whereIs } from '../sim/robots';
import { Node, Point, Ways, beside, closest, domeR, stroll, ways } from '../sim/ways';
import { EDGE, GOODS, HIGH, SHIRT, skinOf } from './looks';
import { figures } from './models';
import { Terrain, corner, hexX, hexZ } from './terrain';

interface Walker {
  id: number; robot: boolean; person?: Person; at: Node; x: number; z: number; dir: number;
  path: Point[]; wait: number; inside: boolean; busy: boolean; look?: Point; phase: number; off: number; goal: number;
  /** Its trip is being drawn, and what it carries at this moment. */
  trip?: boolean; load?: Load;
}
const PEOPLE = 70, ROBOTS = 40, TALL = 0.4;
const AXIS = new THREE.Vector3(0, 1, 0), HIP = new THREE.Vector3(0, 0, 1);
const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
/** Where work can be seen from outside, so the crew stands beside it. */
const OPEN = ['green', 'park', 'pool', 'cafe', 'mine', 'ice', 'solar', 'pad'];

export class Walkers {
  group = new THREE.Group();
  private all: Walker[] = [];
  private net?: Ways;
  private g!: Game; private terrain!: Terrain;
  private work = new Map<number, number>();    // person or robot (negative) -> building
  private home = new Map<number, number>();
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
  clear() { this.all = []; this.net = undefined; }

  /** Bring everyone in line with the game. */
  sync(g: Game, e: Economy, terrain: Terrain) {
    this.g = g; this.terrain = terrain;
    const net = ways(g); if (net !== this.net) { this.net = net; this.resettle(net); }
    // Who goes where.
    this.work.clear(); this.home.clear();
    for (const [id, list] of Object.entries(e.jobs)) for (const p of list) this.work.set(p.id, Number(id));
    for (const [id, list] of Object.entries(e.bosses)) for (const p of list) if (!this.work.has(p.id)) this.work.set(p.id, Number(id));
    const people = g.crew.slice(0, PEOPLE); this.home = homes(g);
    const want = [...people.map(p => ({ id: p.id, robot: false, person: p })), ...Array.from({ length: Math.min(ROBOTS, g.robots) }, (_, k) => ({ id: -k - 1, robot: true, person: undefined }))];
    const old = new Map(this.all.map(w => [w.id, w]));
    this.all = want.map(o => {
      const w = old.get(o.id); if (w) { w.person = o.person; return w; }
      const spot = this.around(o.person?.trip?.at ?? this.work.get(o.id) ?? this.home.get(o.id) ?? g.buildings[0]?.id), at = spot.length ? any(spot) : net.list[0];
      if (!at) return null;
      return { ...o, at, x: at.x, z: at.z, dir: Math.random() * 6, path: [], wait: Math.random() * 4, inside: false, busy: false, phase: Math.random() * 6, off: (Math.random() - 0.5) * 0.26, goal: 0 } as Walker;
    }).filter((w): w is Walker => !!w);
    // Whoever has a new place to be sets off soon.
    for (const w of this.all) { const to = this.work.get(w.id) || 0; if (to !== w.goal) { w.goal = to; w.busy = false; w.wait = Math.min(w.wait, Math.random() * 1.5); } }
  }

  /** Everyone stays where they were, as far as that is still a place. */
  private resettle(net: Ways) {
    if (net.list.length) for (const w of this.all) {
      const same = net.at.get(w.at.id); w.path = []; w.busy = false;
      w.at = same?.links.length && same.zone === w.at.zone ? same : closest(net.list, w, w.at.zone) || closest(net.list, w, 0) || net.list[0];
      if (!w.trip && Math.hypot(w.x - w.at.x, w.z - w.at.z) > 0.05) w.path = [w.at];
    }
  }
  private around(id: number | undefined): Node[] { const p = placeOf(this.g, id); return p ? beside(this.g, p) : []; }
  /** The dome someone is in, or 0. */
  private zone(p: Point) { return this.g.buildings.find(b => b.type === 'dome' && Math.hypot(hexX(b) - p.x, hexZ(b) - p.z) < domeR(b.level))?.id || 0; }
  /** Robots, and people with somewhere to be, do what the rules say: the map shows the hour that was worked out last, moment by moment. */
  private follow(w: Walker, r: Trip, dt: number) {
    const track = lastHour(r), fresh = !w.trip, i = Math.abs(w.id) - 1; w.trip = true;
    let to = whereIs(this.g, r), going = false; w.load = w.robot ? this.g.bots[i]?.load : undefined;
    if (track?.length) {
      const k = track.findIndex(p => p.t > this.part), b = track[k < 0 ? track.length - 1 : k], a = track[k < 0 ? track.length - 1 : Math.max(0, k - 1)], f = b.t > a.t ? Math.min(1, (this.part - a.t) / (b.t - a.t)) : 1;
      to = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }; w.load = a.load; going = Math.hypot(b.x - a.x, b.z - a.z) > 1e-6;
      if (going) this.face(w, Math.atan2(-(b.z - a.z), b.x - a.x), fresh ? 1 : dt * 9);
    }
    // People come from wherever their walk had taken them.
    const s = w.robot || Math.hypot(to.x - w.x, to.z - w.z) > 6 ? 1 : Math.min(1, dt * 12); w.x += (to.x - w.x) * s; w.z += (to.z - w.z) * s;
    const site = this.building(r.at), bot = w.robot ? this.g.bots[i] : undefined;
    w.busy = !going && r.to === undefined && !!site && (site.todo > 0 && (!bot || bot.site === site.id) && materials(this.g, site).ready || !!bot?.load && bot.fix === site.id);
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
      const b = this.building([job, this.home.get(w.id)].find(id => this.around(id).includes(w.at)));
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
    else { const parks = this.g.buildings.filter(b => running(b) && (b.type === 'dome' || BUILDINGS[b.type].group === 'Leisure')), p = parks.length ? any(parks) : undefined;
      to = p?.type === 'dome' ? [...neighbours(p), p].flatMap(h => [0, 1, 2].map(i => { const c = corner(h, i); return this.net!.at.get(cornerId(c)); })).filter((n): n is Node => !!n?.links.length) : this.around(p?.id);
      if (to.length) to = [any(to)]; }
    w.path = (to.length && stroll(this.g, w.at, to[0])) || [];
    if (!w.path.length) { w.wait = 1.5 + Math.random() * 3; }
  }
  step(dt: number, time: number) {
    const n = { body: 0, arm: 0, suit: 0, shirt: 0, head: 0, leg: 0, spark: 0 }, m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const put = (k: keyof typeof n, color?: number) => { const o = this.mesh[k]; o.setMatrixAt(n[k], m); if (color !== undefined) o.setColorAt(n[k], c.setHex(color)); n[k]++; };
    let load = 0; const flat = new THREE.Vector3();
    for (const w of this.all) {
      let going = false; const bot = w.robot ? this.g.bots[-w.id - 1] : undefined;
      // Back from a trip: they go on from here.
      if (w.trip && !w.robot && !w.person?.trip) { w.trip = false; w.at = closest(this.net!.list, w, this.zone(w)) || w.at; w.path = [w.at]; }
      if (w.robot) { if (bot) going = this.follow(w, bot, dt); }
      else if (w.person?.trip) { going = this.follow(w, w.person.trip, dt); w.path = []; w.wait = 0; }
      else if (w.path.length) {
        const to = w.path[0], dx = to.x - w.x, dz = to.z - w.z, d = Math.hypot(dx, dz), step = dt * 0.6;
        if (d <= step) { w.x = to.x; w.z = to.z; w.path.shift(); if ('links' in to) { w.at = to as Node; if (!w.path.length) w.wait = 0; } }
        else { w.x += dx / d * step; w.z += dz / d * step; }
        if (d > 0.01) this.face(w, Math.atan2(-dz, dx), dt * 7);
        going = true;
      } else if (w.wait > 0) { w.wait -= dt; if (w.busy && w.look) this.face(w, Math.atan2(-(w.look.z - w.z), w.look.x - w.x), dt * 4); }
      else this.decide(w);
      if (w.inside && !going) continue;
      q.setFromAxisAngle(AXIS, w.dir);
      // Keep to one side, so that people can pass each other.
      const x = w.x + Math.sin(w.dir) * w.off, z = w.z + Math.cos(w.dir) * w.off, beat = time * 9 + w.phase, zone = this.zone(w), y = this.terrain.groundAt(w.x, w.z) + (zone ? 0.1 : 0.03);
      if (w.robot) {
        const on = w.busy, swing = on ? Math.sin(time * 2.3 + w.phase) : 0;
        s.setScalar(1.15); m.compose(p.set(x, y, z), q, s); put('body');
        // What it carries is stacked on its back.
        if (w.load) cubes(w.load).slice(0, 2).forEach((u, i) => {
          p.set(-0.1, 0.36 + i * (HIGH + 0.01), 0).applyQuaternion(q).add(flat.set(x, y, z)); m.compose(p, q, s.set(1, u.n / 5, 1));
          this.cargo.setMatrixAt(load, m); this.cargo.setColorAt(load++, c.setHex(GOODS[u.kind]));
        });
        s.setScalar(1.15);
        q2.setFromAxisAngle(HIP, on ? 0.25 + swing * 0.45 : 1.0).premultiply(q);
        p.set(0.08, 0.32, 0).applyQuaternion(q).multiplyScalar(1.15).add(new THREE.Vector3(x, y, z)); m.compose(p, q2, s); put('arm');
        if (on && Math.sin(time * 1.1 + w.phase * 3) > 0 && Math.random() < 0.6) {
          p.add(new THREE.Vector3(0.29, -0.24, 0).multiplyScalar(1.15).applyQuaternion(q2)); m.compose(p, q2, s.setScalar(0.5 + Math.random() * 1.3)); put('spark');
        }
        continue;
      }
      const tall = TALL * (w.person?.born ? 0.62 : 1), out = !zone, hop = going ? Math.abs(Math.sin(beat)) * 0.02 : 0;
      s.setScalar(tall); m.compose(p.set(x, y + hop, z), q, s);
      if (out) put('suit'); else { put('shirt', SHIRT[w.person?.skill || 'child']); put('head', skinOf(w.id)); }
      for (const k of [-1, 1]) {
        q2.setFromAxisAngle(HIP, going ? Math.sin(beat) * 0.6 * k : 0).premultiply(q);
        p.set(0, 0.47, 0.075 * k).multiplyScalar(tall).applyQuaternion(q).add(new THREE.Vector3(x, y + hop, z)); m.compose(p, q2, s); put('leg', out ? 0xf2eee6 : 0x3e4a5c);
      }
    }
    this.cargo.count = load; this.cargo.instanceMatrix.needsUpdate = true; if (this.cargo.instanceColor) this.cargo.instanceColor.needsUpdate = true;
    for (const k of Object.keys(n) as (keyof typeof n)[]) { const o = this.mesh[k]; o.count = n[k]; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
  }
  private face(w: Walker, want: number, f: number) { const t = want - w.dir; w.dir += Math.atan2(Math.sin(t), Math.cos(t)) * Math.min(1, f); }
  /** How many are out and about now: for tests. */
  count() { return { people: this.mesh.suit.count + this.mesh.shirt.count, robots: this.mesh.body.count, building: this.all.filter(w => w.robot && w.busy).length, moving: this.all.filter(w => w.path.length || w.person?.trip?.to !== undefined || w.robot && this.g.bots[-w.id - 1]?.to !== undefined).length, cubes: this.cargo.count }; }
}
