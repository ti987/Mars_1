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

// The ways to walk: along the edges between tiles, around buildings, through airlocks and passages. Both the rules and the
// drawing use them, so a trip takes as long as the way that is seen.
import { Hex, S, TILE, corner, cornerId, hexOf, hexX, hexZ, key } from './hex';
import { Building, Game, Heap, indoors, layout, running, tilesOf } from './state';
import { domeWall } from './data';

export interface Point { x: number; z: number }
/** A corner where tiles meet. `zone`: 0 outside, or the dome it lies in. */
export interface Node extends Point { i: number; id: string; zone: number; links: Link[] }
/** `cost`: in half tiles of plain ground for each unit of length; a road is 1, plain ground 2, boulders 3. */
interface Link { to: Node; via?: Point[]; cost: number; len: number }
export interface Passage { a: Building; b: Building; from: Point; to: Point }
export interface Ways { list: Node[]; at: Map<string, Node>; walks: Passage[]; doors: Map<number, number>; near: Map<string, Node[]>; fields: Map<string, Int32Array> }
/** The middle of a dome's wall, from its centre. */
export const domeR = (size: number) => domeWall(size) * TILE;
const FAR = 1e9, mid = (h: Hex): Point => ({ x: hexX(h), z: hexZ(h) }), gap = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.z - q.z);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** How far a point is from a line. */
const off = (p: Point, a: Point, b: Point) => { const x = b.x - a.x, z = b.z - a.z, f = clamp(((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1)); return Math.hypot(p.x - a.x - x * f, p.z - a.z - z * f); };
const side = (a: Point, b: Point, p: Point) => Math.sign((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
const cross = (a: Point, b: Point, c: Point, d: Point) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);

/** What a tile costs to cross, in half hours at one tile an hour: a road is quick, boulders are slow. 0: no way through. */
export function stepCost(g: Game, h: Hex): number {
  const k = key(h.q, h.r), t = g.tiles[k], l = layout(g), b = l.at.get(k); if (!t) return 0;
  if (b?.type === 'road') return running(b) ? 1 : 2;
  if (l.roof.has(k)) return 2;
  return t.terrain === 'mountain' || t.terrain === 'crater' ? 0 : t.terrain === 'rough' ? 3 : 2;
}
/** The shortest passages that join as many domes as can be joined, where nothing stands in the way. */
function passages(g: Game, domes: Building[], out: Point[]): Passage[] {
  const up = domes.filter(running), walks: Passage[] = [], group = new Map(up.map(b => [b, b.id]));
  const pairs = up.flatMap((a, i) => up.slice(i + 1).map(b => ({ a, b, gap: gap(mid(a), mid(b)) - domeR(a.level) - domeR(b.level) }))).filter(p => p.gap < 12).sort((p, q) => p.gap - q.gap);
  for (const { a, b } of pairs) {
    if (group.get(a) === group.get(b)) continue;
    const A = mid(a), B = mid(b), u = Math.atan2(B.z - A.z, B.x - A.x), near = out.filter(x => off(x, A, B) < 14), other = domes.filter(x => x !== a && x !== b);
    let from: Point | undefined, to: Point | undefined, best = 16;
    // Not always from middle to middle: it may leave the walls at a slant to get past what is outside.
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const s = u - i * Math.PI / 15, t = u - j * Math.PI / 15 + Math.PI, p = { x: A.x + Math.cos(s) * domeR(a.level), z: A.z + Math.sin(s) * domeR(a.level) }, q = { x: B.x + Math.cos(t) * domeR(b.level), z: B.z + Math.sin(t) * domeR(b.level) };
      const l = gap(p, q), wx = (q.x - p.x) / l, wz = (q.z - p.z) / l;
      if (l >= best || wx * Math.cos(s) + wz * Math.sin(s) < 0.55 || -(wx * Math.cos(t) + wz * Math.sin(t)) < 0.55 || near.some(x => off(x, p, q) < 1.65) || other.some(x => off(mid(x), p, q) < domeR(x.level) + 0.8)) continue;
      best = l; from = p; to = q;
    }
    if (!from || !to) continue;
    walks.push({ a, b, from, to });
    const old = group.get(b); for (const [k, v] of group) if (v === old) group.set(k, group.get(a)!);
  }
  return walks;
}
/** Each airlock looks toward the lander, or as near to that as there is room. It stays put while it can. */
function airlocks(g: Game, domes: Building[], out: Point[], walks: Passage[]): Map<number, number> {
  const doors = new Map<number, number>();
  for (const b of domes) if (running(b)) {
    const c = mid(b), hub = mid(g.buildings[0]), home = Math.atan2(hub.z - c.z, hub.x - c.x), R = domeR(b.level) + 1;
    const room = (a: number) => {
      const p = { x: c.x + Math.cos(a) * R, z: c.z + Math.sin(a) * R };
      return Math.min(...out.map(x => gap(p, x) - 2.1), ...domes.filter(x => x !== b).map(x => gap(p, mid(x)) - domeR(x.level) - 1.5), ...walks.map(w => off(p, w.from, w.to) - 1.5), 9);
    };
    if (b.door === undefined || room(b.door) < 0) {
      const all = Array.from({ length: 48 }, (_, i) => home + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 24);
      b.door = all.find(a => room(a) >= 0) ?? all.map(a => ({ a, r: room(a) })).sort((p, q) => q.r - p.r)[0].a;
    }
    doors.set(b.id, b.door);
  }
  return doors;
}
const known = new WeakMap<object, Ways>();
/** All the ways, as the buildings stand now. */
export function ways(g: Game): Ways {
  const l = layout(g), old = known.get(l); if (old) return old;
  const domes = g.buildings.filter(b => b.type === 'dome'), out = g.buildings.filter(b => b.type !== 'dome' && !b.path && !indoors(g, b)).flatMap(tilesOf).map(mid);
  const walks = passages(g, domes, out), doors = airlocks(g, domes, out, walks), at = new Map<string, Node>(), rings = domes.map(d => ({ id: d.id, c: mid(d), r: domeR(d.level) }));
  const steep = (h: Hex) => { const t = g.tiles[key(h.q, h.r)]; return !t || t.terrain === 'mountain' || t.terrain === 'crater'; };
  const node = (c: Point): Node | null => {
    const id = cornerId(c), have = at.get(id); if (have) return have;
    let zone = 0;
    for (const d of rings) { const r = gap(c, d.c); if (r < d.r - 0.25) zone = d.id; else if (r < d.r + 0.3) return null; }
    const n: Node = { i: 0, id, x: c.x, z: c.z, zone, links: [] };
    at.set(id, n); return n;
  };
  for (const k of new Set([...l.reach, ...l.roof.keys()])) {
    const [q, r] = k.split(',').map(Number), h = { q, r }; if (!g.tiles[k] || !l.roof.has(k) && steep(h)) continue;
    const own = l.at.get(k), mine = stepCost(g, h) || 9;
    for (let i = 0; i < 6; i++) {
      const c = corner(h, i), d = corner(h, (i + 1) % 6), o = hexOf(c.x + d.x - hexX(h), c.z + d.z - hexZ(h)), ok = key(o.q, o.r);
      if (own && own.type !== 'road' && own === l.at.get(ok) || !l.roof.has(ok) && steep(o)) continue;
      const a = node(c), b = node(d);
      if (!a || !b || a.zone !== b.zone || a.links.some(x => x.to === b) || !a.zone && walks.some(w => cross(a, b, w.from, w.to))) continue;
      const cost = Math.min(mine, stepCost(g, o) || 9); a.links.push({ to: b, cost, len: S }); b.links.push({ to: a, cost, len: S });
    }
  }
  const list = [...at.values()].filter(n => n.links.length); list.forEach((n, i) => { n.i = i; });
  const join = (from: Point, za: number, to: Point, zb: number) => {
    const a = closest(list, from, za), b = closest(list, to, zb); if (!a || !b) return;
    const len = gap(a, from) + gap(from, to) + gap(to, b);
    a.links.push({ to: b, via: [from, to], cost: 2, len }); b.links.push({ to: a, via: [to, from], cost: 2, len });
  };
  for (const d of domes) if (running(d)) { const a = doors.get(d.id)!, c = mid(d), p = (r: number) => ({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }); join(p(domeR(d.level) - 0.3), d.id, p(domeR(d.level) + 1.9), 0); }
  for (const w of walks) join(w.from, w.a.id, w.to, w.b.id);
  const w: Ways = { list, at, walks, doors, near: new Map(), fields: new Map() };
  known.set(l, w); return w;
}
/** The nearest corner, in this zone if one is given. */
export function closest(list: Node[], p: Point, zone?: number): Node | undefined {
  let best: Node | undefined, least = Infinity;
  for (const n of list) if (zone === undefined || n.zone === zone) { const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2; if (d < least) { least = d; best = n; } }
  return best;
}
type Place = Building | Heap;
const mark = (p: Place) => p.id + ':' + p.q + ',' + p.r;
/** The corners around a building, or the nearest ones to goods on open ground. */
export function beside(g: Game, p: Place): Node[] {
  const w = ways(g), k = mark(p), old = w.near.get(k); if (old) return old;
  const c = mid(p); let out: Node[];
  if (!('type' in p)) out = w.list.filter(n => !n.zone).sort((a, b) => gap(a, c) - gap(b, c)).slice(0, 6);
  else if (p.type === 'dome') out = w.list.filter(n => !n.zone && Math.abs(gap(n, c) - domeR(p.level) - 1) < 0.8);
  else {
    const zone = indoors(g, p) ? layout(g).roof.get(key(p.q, p.r))!.id : 0, own = new Set(tilesOf(p).flatMap(h => [0, 1, 2, 3, 4, 5].map(i => cornerId(corner(h, i)))));
    out = [...own].map(id => w.at.get(id)).filter((n): n is Node => !!n?.links.length && n.zone === zone);
  }
  w.near.set(k, out); return out;
}
const weight = (l: Link) => Math.max(1, Math.round(l.len * l.cost * 2));
/** How far every corner is from these, in quarters of a unit on plain ground, and the way back. */
function flood(w: Ways, from: Node[]): { far: Int32Array; back: Int32Array } {
  const far = new Int32Array(w.list.length).fill(FAR), back = new Int32Array(w.list.length).fill(-1), rings: Node[][] = [from.slice()];
  for (const n of from) far[n.i] = 0;
  for (let c = 0; c < rings.length; c++) for (const n of rings[c] || []) if (far[n.i] === c) for (const l of n.links) {
    const d = c + weight(l); if (d < far[l.to.i]) { far[l.to.i] = d; back[l.to.i] = n.i; (rings[d] ||= []).push(l.to); }
  }
  return { far, back };
}
/** How far every corner is from a place. */
function field(g: Game, p: Place): Int32Array { const w = ways(g), k = mark(p); let f = w.fields.get(k); if (!f) w.fields.set(k, f = flood(w, beside(g, p)).far); return f; }
/** How far it is from where someone stands to a place, in tiles of plain ground. */
export function awayFrom(g: Game, s: Stand, p: Place): number | undefined { const n = ways(g).at.get(s.n), d = n?.links.length ? field(g, p)[n.i] : FAR; return d < FAR ? d / 4 / TILE : undefined; }
/** How far it is from one place to another by the shortest way, in tiles of plain ground. */
export function away(g: Game, a: Place, b: Place): number {
  if (a.id === b.id) return 0;
  if (a.id > b.id) [a, b] = [b, a];
  const f = field(g, b);
  let least = FAR; for (const n of beside(g, a)) if (f[n.i] < least) least = f[n.i];
  return (least < FAR ? least / 4 : gap(mid(a), mid(b))) / TILE;
}
/** Where someone stands: at a corner, or behind it where it is crowded. */
export interface Stand extends Point { n: string }
const ELBOW = 0.5;
/** A free place to stand at a building or a heap: the nearest by `far`, or else the one with the most room. */
export function claim(g: Game, p: Place, taken: Point[], far?: Int32Array): Stand {
  const c = mid(p), near = beside(g, p), room = (s: Point) => { let r = 9; for (const o of taken) r = Math.min(r, gap(o, s)); return r; };
  let best: Stand | undefined, most = -1;
  for (let ring = 0; ring < 8; ring++) {
    let top: Stand | undefined, score = -Infinity;
    for (const n of near) {
      const d = gap(n, c) || 1, s = { n: n.id, x: n.x + (n.x - c.x) / d * ring * 0.55, z: n.z + (n.z - c.z) / d * ring * 0.55 }, r = room(s);
      if (r > most) { most = r; best = s; }
      const v = far ? -far[n.i] : r; if (r > ELBOW && v > score) { score = v; top = s; }
    }
    if (top) return top;
  }
  return best || { n: '', ...c };
}
/** The way from where someone stands to a free spot at a place: its points, each with the tiles of plain ground walked by then. */
export function route(g: Game, from: Point & { n?: string }, to: Place, taken: Point[]): { way: [number, number, number][]; next: Stand } {
  const w = ways(g), ends = beside(g, to); let start = from.n ? w.at.get(from.n) : undefined;
  if (!start?.links.length || gap(start, from) > 5) start = closest(w.list, from);
  let f = start && flood(w, [start]);
  // Something was built around them: they get out by the nearest way.
  if (f && ends.length && !ends.some(n => f!.far[n.i] < FAR)) { const r = flood(w, ends).far; start = closest(w.list.filter(n => r[n.i] < FAR), from)!; f = flood(w, [start]); }
  const next = claim(g, to, taken, f?.far), way: [number, number, number][] = [[from.x, from.z, 0]]; let last: Point = from, sum = 0;
  const go = (p: Point, cost: number) => { const d = gap(last, p); if (d < 1e-6) return; sum += d * cost / 2 / TILE; way.push([p.x, p.z, sum]); last = p; };
  const end = w.at.get(next.n);
  if (start && f && end && f.far[end.i] < FAR) {
    const list: Node[] = [end]; while (list[0] !== start) list.unshift(w.list[f.back[list[0].i]]);
    go(start, 2);
    for (let i = 1; i < list.length; i++) { const l = list[i - 1].links.filter(x => x.to === list[i]).sort((a, b) => a.len * a.cost - b.len * b.cost)[0]; for (const p of l.via || []) go(p, l.cost); go(list[i], l.cost); }
  }
  go(next, 2);
  return { way, next };
}
/** Does this way lead through a building? A way runs between two tiles; if both belong to the same building, it is inside. */
export function blocked(g: Game, way: [number, number, number][]): boolean {
  const l = layout(g), at = (x: number, z: number) => { const h = hexOf(x, z), k = key(h.q, h.r), b = l.at.get(k); return b && b.type !== 'road' ? b : undefined; };
  return way.some(([x, z], i) => {
    if (!i) return false;
    const [u, v] = way[i - 1], d = Math.hypot(x - u, z - v); if (d < 0.9) return false;
    const nx = (z - v) / d * 0.3, nz = (u - x) / d * 0.3, mx = (x + u) / 2, mz = (z + v) / 2, one = at(mx + nx, mz + nz);
    return !!one && one === at(mx - nx, mz - nz);
  });
}
/** The shortest way between corners, for people out for a walk. */
export function stroll(g: Game, from: Node, to: Node): Point[] | null {
  const w = ways(g); if (w.list[from.i] !== from) return null;
  const f = flood(w, [from]); if (f.far[to.i] >= FAR) return null;
  const list: Node[] = [to]; while (list[0] !== from) list.unshift(w.list[f.back[list[0].i]]);
  return list.slice(1).flatMap((n, i) => [...(list[i].links.find(l => l.to === n)?.via || []), n]);
}
