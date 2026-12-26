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

// Every building, ship and rover, made from simple shapes merged by material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BuildingId, CropId, TILES } from '../sim/data';
import { cover } from '../sim/state';
import { DIRS, footprint, key, middle } from '../sim/hex';
import { S, corner, hexX, hexZ } from './terrain';
import { domeR } from '../sim/ways';

const std = (color: number, roughness = 0.6, metalness = 0.1, more: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
/** The same colour, but calmer: the user found the pure ones too bright. */
const soft = (color: number) => { const c = new THREE.Color(color), hsl = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace); return c.setHSL(hsl.h, hsl.s * 0.6, hsl.l * 0.94, THREE.SRGBColorSpace).getHex(); };
/** An air dome's radius on the ground by size. */
export { domeR };
/** Height of its roof, as a share of the radius: big domes are flatter. */
export const ROOF = [0.95, 0.74, 0.62, 0.55, 0.48];
/** Something for bare metal to mirror: a pale sky, a bright horizon and dark ground. Without it metal looks black. */
function skyline(): THREE.Texture {
  const h = 32, w = 64, d = new Uint8Array(w * h * 4), at = [[0.42, 0.34, 0.3], [0.5, 0.42, 0.38], [1, 0.97, 0.94], [0.72, 0.76, 0.82], [0.86, 0.9, 0.96]];
  for (let y = 0; y < h; y++) { const t = y / (h - 1) * (at.length - 1), i = Math.min(at.length - 2, Math.floor(t)); for (let x = 0; x < w; x++) { for (let c = 0; c < 3; c++) d[(y * w + x) * 4 + c] = 255 * (at[i][c] + (at[i + 1][c] - at[i][c]) * (t - i)); d[(y * w + x) * 4 + 3] = 255; } }
  const m = new THREE.DataTexture(d, w, h); m.mapping = THREE.EquirectangularReflectionMapping; m.colorSpace = THREE.SRGBColorSpace; m.magFilter = m.minFilter = THREE.LinearFilter; m.needsUpdate = true; return m;
}
export const MAT = {
  hull: std(0xe9e4da, 0.55), grey: std(0x8d8f94, 0.5, 0.5), dark: std(0x33363d, 0.6, 0.5), trim: std(0xe0662a, 0.55),
  solar: std(0x1c3f86, 0.25, 0.6, { emissive: 0x0a1c48, emissiveIntensity: 0.5 }), gold: std(0xd9a441, 0.3, 0.8), leaf: std(0x4f9a3d, 0.9), leaf2: std(0x8cc152, 0.9), soil: std(0x4a2c1e, 1),
  grass: std(0x6f9a4e, 1), path: std(0xc9b49a, 0.95), wood: std(0x9a6a42, 0.85),
  bubble: std(0xcdeaf3, 0.05, 0.1, { transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }),
  wheat: std(0xe3b548, 0.85), fruit: std(0xd8402c, 0.5), cap: std(0xf0dcc0, 0.8),
  ice: std(0xcfe8f5, 0.2, 0, { emissive: 0x5fa8c8, emissiveIntensity: 0.2 }), slab: std(0x8c7566, 0.95),
  glass: std(0xb9e2ee, 0.08, 0.1, { transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide }),
  steel: std(0x858c95, 0.32, 0.75, { envMap: skyline() }), neon: std(0x2fa9c9, 0.4, 0, { emissive: 0x18a8d8, emissiveIntensity: 0.5 }),      // the light rings of the domes
  glow: std(0xffe0a8, 0.5, 0, { emissive: 0xffb450, emissiveIntensity: 0.6 }),
  cool: std(0xbdefff, 0.5, 0, { emissive: 0x58c8f0, emissiveIntensity: 1.1 }),
  // Every kind of building has colours of its own: see PAINT.
  white: std(0xeae6de, 0.5), aqua: std(soft(0x7fdccb), 0.55), teal: std(soft(0x149a8c), 0.55), sky: std(soft(0xa9d0f5), 0.55), blue: std(soft(0x2b7fe0), 0.5), indigo: std(soft(0x3c49b8), 0.55),
  lilac: std(soft(0xc9aef0), 0.55), purple: std(soft(0x7d3fc4), 0.55), pink: std(soft(0xff7f9c), 0.6), magenta: std(soft(0xe0218a), 0.5, 0, { emissive: 0xa03070, emissiveIntensity: 0.3 }), red: std(soft(0xd42a2f), 0.55), brick: std(soft(0xb8452f), 0.8),
  orange: std(soft(0xe0662a), 0.55), yellow: std(soft(0xffcf24), 0.55), lime: std(soft(0xb4dc3a), 0.55), navy: std(soft(0x1d2450), 0.5), slate: std(0x4a5f8c, 0.5, 0.3), cream: std(0xf6e3bd, 0.7),
  water: std(soft(0x35c4ea), 0.08, 0.1, { emissive: 0x1a8fc0, emissiveIntensity: 0.2 }),
};
// The glass of a dome shines blue where it is seen from the side, and is clear where one looks straight through.
MAT.bubble.onBeforeCompile = s => {
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float edge = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.6);
    diffuseColor.a = 0.06 + 0.5 * edge; outgoingLight = mix(outgoingLight, vec3(0.12, 0.5, 0.78), 0.25 + 0.55 * edge);
    #include <opaque_fragment>`);
};
type Mat = keyof typeof MAT;
/** What the walls, roofs and stripes of each kind are painted with. Colours go with the goods where there are some: water blue, food green, mechanical yellow, electrical purple. */
const PAINT: Partial<Record<BuildingId, Partial<Record<Mat, Mat>>>> = {
  electro: { hull: 'aqua', trim: 'teal' }, ice: { hull: 'sky', trim: 'blue', grey: 'blue' }, wind: { trim: 'red', grey: 'white' }, battery: { hull: 'lime', trim: 'dark' }, reactor: { hull: 'white', trim: 'red', dark: 'red' },
  mine: { grey: 'slate', trim: 'yellow' }, shop: { hull: 'yellow', grey: 'slate', trim: 'dark' }, fab: { hull: 'lilac', grey: 'purple', trim: 'purple' }, robofab: { hull: 'orange', trim: 'white' }, depot: { trim: 'slate' }, pad: { trim: 'red' },
  habitat: { hull: 'cream', trim: 'brick', grey: 'brick' }, tube: { hull: 'brick' }, lab: { hull: 'white', grey: 'indigo', trim: 'indigo', wood: 'indigo' }, med: { hull: 'white', grey: 'white', trim: 'red' },
};
type V3 = [number, number, number];

class Kit {
  private parts = new Map<Mat, THREE.BufferGeometry[]>();
  private at = new THREE.Matrix4();
  place(x: number, y: number, z: number, scale = 1, turn = 0) {
    this.at.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(scale, scale, scale));
    return this;
  }
  paint: Partial<Record<Mat, Mat>> = {};
  add(want: Mat, geo: THREE.BufferGeometry, p: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]) {
    const mat = this.paint[want] || want;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m.premultiply(this.at));
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat)!.push(g);
    return this;
  }
  box(mat: Mat, w: number, h: number, d: number, p: V3, rot?: V3) { return this.add(mat, new THREE.BoxGeometry(w, h, d), [p[0], p[1] + h / 2, p[2]], rot); }
  cyl(mat: Mat, r1: number, r2: number, h: number, p: V3, rot?: V3, seg = 20) { return this.add(mat, new THREE.CylinderGeometry(r1, r2, h, seg), [p[0], p[1] + h / 2, p[2]], rot); }
  dome(mat: Mat, r: number, p: V3, squash = 1) { return this.add(mat, new THREE.SphereGeometry(r, 28, 12, 0, 6.2832, 0, Math.PI / 2), p, [0, 0, 0], [1, squash, 1]); }
  ball(mat: Mat, r: number, p: V3, s: V3 = [1, 1, 1]) { return this.add(mat, new THREE.SphereGeometry(r, 14, 10), p, [0, 0, 0], s); }
  ring(mat: Mat, r: number, t: number, p: V3, rot: V3 = [Math.PI / 2, 0, 0]) { return this.add(mat, new THREE.TorusGeometry(r, t, 8, 32), p, rot); }
  done(): THREE.Group {
    const g = new THREE.Group();
    this.parts.forEach((list, mat) => {
      const m = new THREE.Mesh(mergeGeometries(list), MAT[mat]);
      m.castShadow = mat !== 'glass' && mat !== 'bubble'; m.receiveShadow = m.castShadow;
      g.add(m);
    });
    return g;
  }
}
const around = (n: number, f: (a: number, i: number) => void, off = 0) => { for (let i = 0; i < n; i++) f(off + i / n * Math.PI * 2, i); };

/** A whole air dome: lawn, paths, square with a fountain, trees, lamps, and the glass over it. */
function dome(k: Kit, size: number) {
  const R = domeR(size), H = ROOF[size];
  k.cyl('grey', R + 0.1, R + 0.25, 4, [0, -4, 0], undefined, 64).cyl('grass', R, R, 0.05, [0, 0, 0], undefined, 64);
  k.add('steel', new THREE.CylinderGeometry(R + 0.05, R + 0.2, 0.42, 72, 1, true), [0, 0.21, 0]).add('steel', new THREE.TorusGeometry(R + 0.03, 0.055, 8, 72), [0, 0.42, 0], [Math.PI / 2, 0, 0]);
  k.add('neon', new THREE.CylinderGeometry(R + 0.118, R + 0.158, 0.1, 72, 1, true), [0, 0.255, 0]).add('dark', new THREE.CylinderGeometry(R + 0.175, R + 0.205, 0.08, 72, 1, true), [0, 0.09, 0]);
  // Paths run along the edges of the tiles, and a fountain stands in the middle.
  const o = { q: 0, r: 0 }, tiles = cover('dome', o, size), seenEdge = new Set<string>();
  for (const h of tiles) for (let i = 0; i < 6; i++) {
    const a = corner(h, i), b = corner(h, i + 1), x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, id = Math.round(x * 20) + ',' + Math.round(z * 20);
    if (seenEdge.has(id)) continue; seenEdge.add(id);
    k.box('path', S + 0.1, 0.02, 0.17, [x, 0.045, z], [0, -Math.atan2(b.z - a.z, b.x - a.x), 0]);
  }
  k.cyl('path', 0.97, 0.97, 0.02, [0, 0.05, 0], undefined, 6);
  k.cyl('hull', 0.4, 0.44, 0.13, [0, 0.06, 0], undefined, 28).cyl('cool', 0.34, 0.34, 0.03, [0, 0.17, 0], undefined, 28).cyl('hull', 0.04, 0.07, 0.4, [0, 0.16, 0]);
  around(6, a => tree(k, Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.42 + (a * 7 % 1) * 0.12), Math.PI / 6);
  // Greenery and lamps along the wall, clear of the plots.
  const clear = (x: number, z: number) => tiles.every(h => Math.hypot(x - hexX(h), z - hexZ(h)) > 1.02);
  around(size * 12 || 6, a => { const x = Math.cos(a) * (R - 0.25), z = Math.sin(a) * (R - 0.25); if (clear(x, z)) lamp(k, x, z); }, 0.26);
  around(size * 26 || 14, (a, i) => { const x = Math.cos(a) * (R - 0.4), z = Math.sin(a) * (R - 0.4); if (i % 3 && clear(x, z)) tree(k, x, z, 0.4 + (i * 5 % 4) * 0.09); });
  // A thin honeycomb: the middles of the triangles of a finely split icosahedron, joined across their edges and cut off at the wall.
  const p = new THREE.IcosahedronGeometry(1, 2 + size).attributes.position, v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i), rod = 0.013 + 0.003 * size, open = new Map<string, THREE.Vector3>();
  const top = 0.2, on = (q: THREE.Vector3) => new THREE.Vector3(q.x * R, q.y * R * H + 0.42, q.z * R), sphere = (a: number, up: number) => new THREE.Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up));
  const name = (q: THREE.Vector3) => q.toArray().map(n => Math.round(n * 100)).join();
  for (let i = 0; i < p.count; i += 3) {
    const c = v(i).add(v(i + 1)).add(v(i + 2)).normalize();
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const id = [name(v(i + a)), name(v(i + b))].sort().join('|'), other = open.get(id);
      if (!other) { open.set(id, c); continue; }
      let [u, w] = c.y > other.y ? [c, other] : [other, c];
      if (u.y < 0.01 || Math.hypot(w.x, w.z) < top) continue;
      if (w.y < 0) w = w.clone().lerp(u, -w.y / (u.y - w.y));
      strut(k, 'steel', on(u), on(w), rod);
    }
  }
  // Six slim ribs sweep up to a ring of light at the top, and another ring of light runs round the wall.
  const last = Math.acos(top), steps = 14;
  around(6, a => { for (let i = 0; i < steps; i++) strut(k, 'steel', on(sphere(a, last * i / steps)), on(sphere(a, last * (i + 1) / steps)), rod * (3.4 - 1.6 * i / steps)); }, Math.PI / 6);
  const crown = on(sphere(0, last)).y;
  k.add('steel', new THREE.TorusGeometry(R * top, rod * 3, 8, 48), [0, crown, 0], [Math.PI / 2, 0, 0]).add('neon', new THREE.TorusGeometry(R * top + rod * 1.5, rod * 2.4, 6, 48), [0, crown + rod * 1.8, 0], [Math.PI / 2, 0, 0]);
  k.add('bubble', new THREE.SphereGeometry(R, 64, 24, 0, 6.2832, 0, Math.PI / 2), [0, 0.42, 0], [0, 0, 0], [1, H, 1]);
}
/** A thin rod from one point to another. */
function strut(k: Kit, mat: Mat, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  k.add(mat, new THREE.CylinderGeometry(r, r, a.distanceTo(b) + r, 6, 1, true), [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], [e.x, e.y, e.z]);
}
const lamp = (k: Kit, x: number, z: number) => k.cyl('dark', 0.015, 0.015, 0.5, [x, 0.05, z], undefined, 6).ball('glow', 0.055, [x, 0.58, z]);
/** The way out of a dome, for show: a chamber through the wall (at x = 0) with a door at its far end. */
export function airlockModel(): THREE.Group {
  const k = new Kit(), lie: V3 = [0, 0, Math.PI / 2];
  k.box('slab', 2.5, 0.1, 1.5, [1.05, -0.06, 0]).add('steel', new THREE.CylinderGeometry(0.52, 0.52, 1.6, 24), [0.5, 0.56, 0], lie).box('steel', 1.6, 0.5, 1.04, [0.5, 0.04, 0]);
  for (const x of [0.12, 1.28]) k.add('neon', new THREE.TorusGeometry(0.525, 0.035, 8, 28), [x, 0.56, 0], [0, Math.PI / 2, 0]);
  k.add('dark', new THREE.CylinderGeometry(0.4, 0.4, 0.05, 24), [1.31, 0.52, 0], lie).add('grey', new THREE.TorusGeometry(0.16, 0.022, 6, 20), [1.35, 0.52, 0], [0, Math.PI / 2, 0]);
  k.add('grey', new THREE.BoxGeometry(0.02, 0.03, 0.36), [1.35, 0.52, 0]).add('grey', new THREE.BoxGeometry(0.02, 0.36, 0.03), [1.35, 0.52, 0]);
  for (const z of [-1, 1]) k.box('glow', 0.34, 0.14, 0.02, [0.7, 0.62, z * 0.52]).ball('glow', 0.05, [1.34, 1.02, z * 0.2]);
  k.box('grey', 0.6, 0.05, 0.8, [1.75, 0.02, 0], [0, 0, -0.08]).cyl('grey', 0.09, 0.09, 0.5, [0.3, 0.85, -0.25]).box('trim', 0.18, 0.3, 0.24, [1.0, 0.04, 0.68]);
  // Someone in a suit, about to go in.
  k.cyl('hull', 0.055, 0.045, 0.17, [2.05, 0.1, 0.42], undefined, 10).ball('hull', 0.055, [2.05, 0.32, 0.42]).ball('dark', 0.043, [2.03, 0.325, 0.41]).box('trim', 0.05, 0.1, 0.08, [2.1, 0.17, 0.43]).box('hull', 0.09, 0.09, 0.05, [2.05, 0.04, 0.42]);
  return k.done();
}
/** A glazed walkway of this length along x, from wall to wall. */
export function passageModel(length: number): THREE.Group {
  const k = new Kit(), lie: V3 = [0, 0, Math.PI / 2], n = Math.max(2, Math.round(length / 0.8));
  k.box('path', length + 0.5, 0.06, 0.62, [0, 0.04, 0]).box('grey', length, 0.12, 0.8, [0, -0.08, 0]).add('bubble', new THREE.CylinderGeometry(0.5, 0.5, length, 24, 1, true), [0, 0.44, 0], lie);
  for (let i = 1; i < n; i++) k.add('steel', new THREE.TorusGeometry(0.5, 0.028, 6, 24), [(i / n - 0.5) * length, 0.44, 0], [0, Math.PI / 2, 0]);
  for (const s of [-1, 1]) {
    k.add('steel', new THREE.CylinderGeometry(0.62, 0.62, 0.55, 28, 1, true), [s * (length / 2 - 0.15), 0.44, 0], lie).add('neon', new THREE.TorusGeometry(0.62, 0.035, 8, 28), [s * (length / 2 - 0.42), 0.44, 0], [0, Math.PI / 2, 0]);
    k.add('steel', new THREE.BoxGeometry(length, 0.035, 0.035), [0, 0.7, s * 0.43]).ball('glow', 0.05, [s * (length / 2 - 0.45), 1.1, 0]);
  }
  return k.done();
}

const UNIT: Record<BuildingId, (k: Kit, crop: CropId) => void> = {
  hub(k) {
    around(4, a => { k.cyl('dark', 0.05, 0.05, 0.95, [Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72], [Math.sin(a) * 0.35, 0, -Math.cos(a) * -0.35]); k.cyl('grey', 0.2, 0.22, 0.06, [Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86]); }, 0.785);
    k.cyl('dark', 0.35, 0.5, 0.3, [0, 0.25, 0]).cyl('hull', 0.72, 0.78, 1.1, [0, 0.55, 0], undefined, 28).cyl('trim', 0.785, 0.785, 0.12, [0, 0.85, 0], undefined, 28);
    k.cyl('hull', 0.3, 0.72, 0.65, [0, 1.65, 0], undefined, 28).cyl('grey', 0.3, 0.3, 0.12, [0, 2.3, 0]).cyl('dark', 0.015, 0.015, 0.7, [0, 2.4, 0]);
    around(8, a => k.ball('glow', 0.085, [Math.cos(a) * 0.75, 1.3, Math.sin(a) * 0.75]));
    k.box('grey', 0.36, 0.05, 1.1, [0, 0.28, 1.1], [0.5, 0, 0]);
  },
  dome(k) { dome(k, 1); },
  electro(k) {
    k.box('hull', 1.1, 0.7, 0.8, [-0.2, 0, -0.35]).box('trim', 1.12, 0.1, 0.82, [-0.2, 0.45, -0.35]).box('glow', 0.5, 0.14, 0.02, [-0.2, 0.2, 0.06]);
    around(3, (_a, i) => { k.ball('hull', 0.32, [-0.75 + i * 0.75, 0.5, 0.7]); k.cyl('dark', 0.2, 0.24, 0.25, [-0.75 + i * 0.75, 0, 0.7]); k.ring('cool', 0.32, 0.02, [-0.75 + i * 0.75, 0.5, 0.7]); });
    k.cyl('grey', 0.09, 0.09, 1.3, [0.65, 0, -0.5]).cyl('grey', 0.12, 0.12, 0.1, [0.65, 1.3, -0.5]).cyl('grey', 0.05, 0.05, 1.5, [0, 0.0, 0.32], [0, 0, 0]);
  },
  ice(k) {
    around(4, a => k.cyl('trim', 0.045, 0.045, 1.95, [Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32], [-Math.sin(a) * 0.17, 0, Math.cos(a) * 0.17], 8), 0.785);
    k.box('grey', 0.4, 0.22, 0.4, [0, 1.75, 0]).cyl('dark', 0.06, 0.06, 1.8, [0, 0, 0]).cyl('ice', 0.5, 0.62, 0.12, [0, 0, 0]);
    k.cyl('hull', 0.36, 0.36, 0.8, [1, 0, 0.3]).dome('hull', 0.36, [1, 0.8, 0.3], 0.5).ring('cool', 0.365, 0.025, [1, 0.55, 0.3]);
    k.box('hull', 0.6, 0.45, 0.5, [-0.95, 0, 0.35]).box('glow', 0.3, 0.12, 0.02, [-0.95, 0.18, 0.61]);
  },
  green(k, crop) {
    for (const z of [-0.62, 0.62]) {
      k.box('grey', 2.1, 0.1, 1.0, [0, 0, z]).box('soil', 1.95, 0.08, 0.85, [0, 0.1, z]);
      k.add('glass', new THREE.CylinderGeometry(0.5, 0.5, 2.1, 20, 1, false, 0, Math.PI), [0, 0.1, z], [0, 0, Math.PI / 2], [1.25, 1, 1]);
      for (const x of [-1.05, -0.35, 0.35, 1.05]) k.add('hull', new THREE.TorusGeometry(0.5, 0.03, 6, 16, Math.PI), [x, 0.1, z], [0, Math.PI / 2, 0], [1, 1.25, 1]);
      for (let i = 0; i < 13; i++) for (const dz of [-0.25, 0, 0.25]) PLANT[crop](k, -0.88 + i * 0.147, z + dz, i + (dz > 0 ? 1 : 0));
      k.box(crop === 'mushroom' ? 'cool' : 'glow', 1.9, 0.03, 0.05, [0, 0.62, z]);
    }
    k.box('hull', 0.4, 0.5, 0.5, [1.15, 0, 0]);
  },
  wind(k) {
    k.cyl('grey', 0.34, 0.42, 0.12, [0, 0, 0]).cyl('hull', 0.05, 0.1, 2.3, [0, 0.1, 0], undefined, 12).box('hull', 0.2, 0.2, 0.5, [0, 2.32, 0]).box('trim', 0.21, 0.07, 0.51, [0, 2.38, 0]);
    k.box('grey', 0.5, 0.35, 0.4, [0.75, 0, -0.55]).box('cool', 0.26, 0.08, 0.02, [0.75, 0.16, -0.34]);
    around(3, a => k.cyl('dark', 0.012, 0.012, 1.55, [Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38], [-Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5], 6), 0.5);
  },
  solar(k) {
    for (const x of [-0.85, 0, 0.85]) for (const z of [-0.55, 0.6]) {
      k.cyl('dark', 0.035, 0.035, 0.45, [x, 0, z]);
      k.add('solar', new THREE.BoxGeometry(0.76, 0.035, 0.95), [x, 0.5, z], [0.42, 0, 0]);
      k.add('grey', new THREE.BoxGeometry(0.8, 0.025, 1.0), [x, 0.48, z], [0.42, 0, 0]);
      for (const l of [-0.19, 0, 0.19]) k.add('grey', new THREE.BoxGeometry(0.012, 0.045, 0.95), [x + l, 0.5, z], [0.42, 0, 0]);
    }
  },
  battery(k) {
    k.box('grey', 1.9, 0.08, 1.5, [0, 0, 0]);
    for (const x of [-0.6, 0, 0.6]) for (const z of [-0.36, 0.36]) k.box('hull', 0.46, 0.8, 0.54, [x, 0.08, z]).box('cool', 0.3, 0.07, 0.56, [x, 0.6, z]).box('trim', 0.48, 0.06, 0.56, [x, 0.2, z]);
  },
  reactor(k) {
    k.cyl('hull', 0.62, 0.7, 1.0, [0, 0, 0], undefined, 28).dome('hull', 0.62, [0, 1.0, 0], 0.7).ring('trim', 0.66, 0.05, [0, 0.72, 0]).ring('cool', 0.64, 0.03, [0, 0.95, 0]);
    around(6, a => k.add('dark', new THREE.BoxGeometry(0.75, 0.75, 0.04), [Math.cos(a) * 1.08, 0.5, Math.sin(a) * 1.08], [0, -a, 0]));
    around(6, a => k.box('grey', 0.08, 0.95, 0.08, [Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78]));
  },
  mine(k) {
    k.box('grey', 1.0, 0.75, 0.8, [-0.55, 0, -0.35]).box('trim', 1.02, 0.12, 0.82, [-0.55, 0.6, -0.35]).box('glow', 0.5, 0.12, 0.02, [-0.55, 0.3, 0.06]);
    k.cyl('dark', 0.17, 0.2, 1.5, [-0.8, 0, -0.5]).cyl('glow', 0.13, 0.13, 0.03, [-0.8, 1.5, -0.5]);
    k.add('dark', new THREE.BoxGeometry(1.7, 0.1, 0.32), [0.5, 0.5, 0.35], [0, 0.35, 0.45]);
    k.cyl('dark', 0.05, 0.62, 0.5, [1.0, 0, -0.65], undefined, 9).cyl('slab', 0.05, 0.42, 0.36, [0.45, 0, -0.95], undefined, 8);
    k.add('trim', new THREE.CylinderGeometry(0.4, 0.4, 0.16, 10), [1.05, 0.35, 0.62], [Math.PI / 2, 0, 0.35]);
    around(8, a => k.add('dark', new THREE.BoxGeometry(0.12, 0.2, 0.22), [1.05 + Math.cos(a) * 0.42, 0.35 + Math.sin(a) * 0.42, 0.62], [0, 0, a]));
  },
  shop(k) {
    k.box('hull', 2.0, 0.75, 1.3, [0, 0, 0]);
    for (const x of [-0.66, 0, 0.66]) k.add('grey', new THREE.CylinderGeometry(0.33, 0.33, 1.3, 16, 1, false, 0, Math.PI), [x, 0.75, 0], [Math.PI / 2, 0, Math.PI / 2]);
    k.box('trim', 0.7, 0.55, 0.03, [0, 0, 0.66]).box('glow', 0.4, 0.13, 0.02, [-0.7, 0.45, 0.66]).box('glow', 0.4, 0.13, 0.02, [0.7, 0.45, 0.66]);
    k.cyl('dark', 0.08, 0.08, 0.7, [0.8, 0.8, -0.45]).box('grey', 0.35, 0.3, 0.35, [0.55, 0, 0.95]).box('trim', 0.25, 0.2, 0.25, [0.95, 0, 0.9]);
  },
  fab(k) {
    k.box('hull', 1.9, 0.62, 1.25, [0, 0, -0.1]).box('grey', 1.96, 0.07, 1.31, [0, 0.62, -0.1]);
    for (const x of [-0.6, 0, 0.6]) k.box('cool', 0.42, 0.2, 0.02, [x, 0.25, 0.53]);
    for (const x of [-0.55, 0.05]) k.cyl('grey', 0.2, 0.24, 0.22, [x, 0.69, -0.35]).cyl('dark', 0.17, 0.17, 0.03, [x, 0.91, -0.35]);
    for (const x of [-0.62, -0.2, 0.22]) k.add('solar', new THREE.BoxGeometry(0.36, 0.03, 0.4), [x, 0.16, 0.95], [0.3, 0, 0]);
    k.cyl('dark', 0.015, 0.015, 0.75, [0.78, 0.69, -0.5]).ball('trim', 0.05, [0.78, 1.45, -0.5]).box('gold', 0.3, 0.22, 0.3, [0.72, 0, 0.9]).box('trim', 1.92, 0.06, 1.27, [0, 0.52, -0.1]);
  },
  robofab(k) {
    k.box('hull', 2.0, 0.85, 1.05, [0, 0, -0.3]).box('dark', 1.1, 0.6, 0.04, [-0.25, 0.02, 0.225]).box('glow', 1.0, 0.08, 0.03, [-0.25, 0.52, 0.235]).box('trim', 2.02, 0.1, 1.07, [0, 0.62, -0.3]);
    for (const x of [-0.7, 0, 0.7]) k.box('cool', 0.4, 0.06, 0.8, [x, 0.85, -0.3]);
    k.cyl('grey', 0.1, 0.13, 0.5, [0.75, 0, 0.6]).add('trim', new THREE.BoxGeometry(0.55, 0.09, 0.09), [0.52, 0.62, 0.6], [0, 0, -0.45]).add('trim', new THREE.BoxGeometry(0.4, 0.07, 0.07), [0.14, 0.62, 0.6], [0, 0, 0.7]).ball('dark', 0.08, [0.75, 0.5, 0.6]).ball('dark', 0.06, [0.29, 0.74, 0.6]);
    k.box('grey', 1.2, 0.1, 0.4, [-0.4, 0, 0.62]); robot(k, -0.15, 0.1, 0.62, 0.9); robot(k, -0.7, 0.1, 0.62, 0.9);
  },
  road(k) { for (const x of [-0.9, 0, 0.9]) k.cyl('slab', 0.5, 0.52, 0.06, [x, 0, x * 0.35], undefined, 6); },
  depot(k) {
    // An open yard with lights at its corners; what lies in it are the cubes of scene.ts.
    k.box('slab', 2.5, 0.05, 1.8, [0, 0, 0]);
    for (const x of [-1.22, 1.22]) for (const z of [-0.87, 0.87]) k.cyl('hull', 0.05, 0.06, 1.0, [x, 0, z], undefined, 8).ball('glow', 0.08, [x, 1.04, z]).box('trim', 0.16, 0.12, 0.16, [x, 0, z]);
    for (const z of [-0.87, 0.87]) k.box('trim', 2.44, 0.05, 0.05, [0, 0.3, z]);
  },
  pad(k) {
    k.cyl('grey', 1.5, 1.6, 0.12, [0, 0, 0], undefined, 6).cyl('dark', 1.35, 1.35, 0.03, [0, 0.12, 0], undefined, 40).ring('trim', 1.05, 0.04, [0, 0.16, 0]).ring('hull', 0.55, 0.03, [0, 0.16, 0]);
    k.box('hull', 0.1, 0.02, 0.6, [-0.17, 0.15, 0]).box('hull', 0.1, 0.02, 0.6, [0.17, 0.15, 0]).box('hull', 0.3, 0.02, 0.1, [0, 0.15, 0]);
    around(6, a => k.cyl('cool', 0.05, 0.05, 0.12, [Math.cos(a) * 1.3, 0.12, Math.sin(a) * 1.3]));
  },
  habitat(k) {
    k.cyl('grey', 1.12, 1.18, 0.18, [0, 0, 0], undefined, 32).dome('hull', 1.08, [0, 0.18, 0], 0.82).ring('trim', 1.05, 0.045, [0, 0.3, 0]);
    around(9, a => k.ball('glow', 0.13, [Math.cos(a) * 0.94, 0.62, Math.sin(a) * 0.94], [1, 1, 1]), 0.2);
    k.cyl('glass', 0.28, 0.28, 0.12, [0, 1.02, 0]).box('hull', 0.55, 0.5, 0.6, [0, 0, 1.15]).box('dark', 0.3, 0.36, 0.02, [0, 0.02, 1.46]);
  },
  tube(k) {
    k.add('slab', new THREE.SphereGeometry(1.25, 9, 6, 0, 6.2832, 0, Math.PI / 2), [0, 0, 0], [0, 0.3, 0], [1.05, 0.62, 0.95]);
    k.add('dark', new THREE.CylinderGeometry(0.55, 0.55, 0.5, 20), [0, 0.3, 0.98], [Math.PI / 2, 0, 0]).add('hull', new THREE.TorusGeometry(0.55, 0.07, 8, 24), [0, 0.3, 1.24]);
    k.box('glow', 0.5, 0.4, 0.02, [0, 0.12, 1.24]);
    around(5, a => k.cyl('hull', 0.13, 0.13, 0.25, [Math.cos(a) * 0.6, 0.55, Math.sin(a) * 0.5]).cyl('glow', 0.1, 0.1, 0.03, [Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.5]), 0.5);
  },
  lab(k) {
    k.add('hull', new THREE.CapsuleGeometry(0.42, 1.2, 6, 18), [0, 0.45, -0.35], [0, 0, Math.PI / 2]).add('hull', new THREE.CapsuleGeometry(0.36, 0.7, 6, 18), [0.1, 0.4, 0.45], [Math.PI / 2, 0, 0]);
    for (const x of [-0.6, -0.2, 0.2, 0.6]) k.box('cool', 0.22, 0.13, 0.02, [x, 0.5, 0.05]);
    k.ring('trim', 0.43, 0.03, [-0.75, 0.45, -0.35], [0, Math.PI / 2, 0]).ring('trim', 0.43, 0.03, [0.75, 0.45, -0.35], [0, Math.PI / 2, 0]);
    k.cyl('dark', 0.04, 0.04, 0.7, [-0.75, 0.0, 0.65]);
    k.add('hull', new THREE.SphereGeometry(0.48, 20, 8, 0, 6.2832, 0, 1), [-0.75, 1.1, 0.65], [Math.PI - 0.7, 0, 0.3]).ball('trim', 0.05, [-0.68, 1.12, 0.85]);
  },
  med(k) {
    k.cyl('hull', 0.85, 0.9, 0.7, [0, 0, 0], undefined, 8).cyl('grey', 0.9, 0.9, 0.08, [0, 0.7, 0], undefined, 8);
    k.box('trim', 0.7, 0.05, 0.22, [0, 0.78, 0]).box('trim', 0.22, 0.05, 0.7, [0, 0.781, 0]);
    around(8, a => k.add('glow', new THREE.BoxGeometry(0.03, 0.18, 0.34), [Math.cos(a) * 0.82, 0.4, Math.sin(a) * 0.82], [0, -a, 0]), Math.PI / 8);
    k.box('hull', 0.5, 0.45, 0.5, [0, 0, 1.0]);
  },
  park(k) {
    k.cyl('grey', 1.32, 1.36, 0.14, [0, 0, 0], undefined, 36).cyl('leaf', 1.24, 1.24, 0.04, [0, 0.14, 0], undefined, 36).dome('glass', 1.27, [0, 0.14, 0], 0.95);
    around(6, a => k.add('hull', new THREE.TorusGeometry(1.27, 0.022, 6, 24, Math.PI), [0, 0.14, 0], [0, a / 2, 0], [1, 0.95, 1]));
    const trees: [number, number, number][] = [[-0.5, -0.4, 1], [0.45, -0.5, 0.8], [0.6, 0.35, 1.05], [-0.65, 0.4, 0.75], [0, 0.7, 0.7], [-0.05, -0.8, 0.65]];
    for (const [x, z, s] of trees) k.cyl('soil', 0.035, 0.05, 0.3 * s, [x, 0.16, z], undefined, 6).ball('leaf2', 0.21 * s, [x, 0.16 + 0.42 * s, z], [1, 1.2, 1]).ball('leaf', 0.16 * s, [x + 0.08, 0.16 + 0.55 * s, z + 0.05]);
    k.cyl('cool', 0.26, 0.26, 0.02, [0, 0.18, 0]);
  },
  cafe(k) {
    // A kitchen with a pink roof, a striped awning, and tables under parasols in front.
    k.box('cream', 1.9, 0.62, 0.8, [0, 0, -0.55]).box('pink', 2.0, 0.09, 0.9, [0, 0.62, -0.55]).box('glow', 1.3, 0.3, 0.02, [-0.15, 0.17, -0.14]).box('brick', 0.26, 0.48, 0.02, [0.74, 0, -0.14]);
    for (let i = 0; i < 9; i++) k.add(i % 2 ? 'white' : 'pink', new THREE.BoxGeometry(0.212, 0.03, 0.42), [-0.85 + i * 0.2125, 0.56, 0.03], [0.4, 0, 0]);
    k.cyl('brick', 0.1, 0.1, 0.42, [0.65, 0.7, -0.75]).cyl('white', 0.24, 0.24, 0.05, [-0.4, 0.98, -0.6], [Math.PI / 2, 0, 0]).box('dark', 0.03, 0.3, 0.03, [-0.4, 0.7, -0.6]).ring('red', 0.17, 0.02, [-0.4, 1.0, -0.565], [0, 0, 0]);
    for (const [x, z, c] of [[-0.75, 0.75, 'pink'], [0.05, 0.62, 'yellow'], [0.8, 0.8, 'pink']] as [number, number, Mat][]) parasol(k, x, z, c, true);
  },
  pool(k) {
    k.box('white', 2.5, 0.12, 1.7, [0, 0, 0]).box('water', 1.75, 0.03, 1.0, [-0.2, 0.115, 0.2]);
    for (const z of [0.03, 0.37]) for (let i = 0; i < 9; i++) k.box(i % 2 ? 'white' : 'red', 0.12, 0.03, 0.03, [-0.95 + i * 0.19, 0.14, z]);
    // A winding slide and a diving tower.
    k.cyl('white', 0.05, 0.05, 1.1, [0.88, 0.1, -0.6]).cyl('yellow', 0.24, 0.24, 0.05, [0.88, 1.15, -0.6]).add('yellow', new THREE.TorusGeometry(0.42, 0.09, 8, 24, Math.PI), [0.46, 0.86, -0.6], [Math.PI / 2 + 0.35, 0.3, 0]).add('yellow', new THREE.CylinderGeometry(0.09, 0.09, 0.85, 10), [0.05, 0.42, -0.35], [0.75, 0, 0.1]);
    k.box('blue', 0.5, 0.05, 0.2, [-1.0, 0.55, 0.2]).box('white', 0.12, 0.45, 0.24, [-1.17, 0.1, 0.2]);
    for (const x of [-0.95, -0.35]) { parasol(k, x, -0.62, 'blue'); k.box('yellow', 0.14, 0.06, 0.36, [x + 0.25, 0.12, -0.62]); }
    k.ball('red', 0.09, [0.2, 0.2, 0.35]).ring('pink', 0.09, 0.03, [-0.45, 0.16, 0.5]);
  },
  gym(k) {
    // A hall under a round orange roof, and a court beside it.
    k.box('teal', 2.4, 0.05, 0.8, [0, 0, 0.72]).box('white', 0.03, 0.01, 0.8, [0, 0.05, 0.72]).add('white', new THREE.TorusGeometry(0.2, 0.012, 4, 28), [0, 0.056, 0.72], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) { k.box('white', 0.03, 0.01, 0.8, [s * 1.12, 0.05, 0.72]).cyl('dark', 0.025, 0.025, 0.8, [s * 1.14, 0.05, 0.72]).box('white', 0.03, 0.24, 0.34, [s * 1.1, 0.72, 0.72]).add('red', new THREE.TorusGeometry(0.08, 0.012, 6, 16), [s * 1.0, 0.78, 0.72], [Math.PI / 2, 0, 0]); }
    k.box('white', 2.2, 0.34, 0.95, [0, 0, -0.35]).add('orange', new THREE.CylinderGeometry(0.52, 0.52, 2.26, 24, 1, false, 0, Math.PI), [0, 0.34, -0.35], [0, 0, Math.PI / 2], [1.1, 1, 1]);
    for (const x of [-0.75, 0, 0.75]) k.add('white', new THREE.TorusGeometry(0.53, 0.03, 6, 20, Math.PI), [x, 0.34, -0.35], [0, Math.PI / 2, 0], [1, 1.1, 1]).box('cool', 0.5, 0.16, 0.02, [x, 0.1, 0.13]);
    k.ball('trim', 0.07, [0.3, 0.34, 0.8]);
  },
  cinema(k) {
    k.box('navy', 2.1, 0.85, 1.25, [0, 0, -0.25]).box('magenta', 2.16, 0.07, 1.31, [0, 0.85, -0.25]).box('glow', 0.8, 0.36, 0.02, [0, 0.03, 0.385]);
    k.box('magenta', 1.5, 0.2, 0.34, [0, 0.46, 0.5]).box('white', 1.36, 0.13, 0.02, [0, 0.495, 0.675]);
    for (let i = 0; i < 8; i++) k.ball('glow', 0.03, [-0.7 + i * 0.2, 0.45, 0.67]);
    for (const x of [-0.82, 0.82]) k.box('cream', 0.26, 0.4, 0.02, [x, 0.12, 0.385]).box(x < 0 ? 'blue' : 'red', 0.2, 0.3, 0.02, [x, 0.17, 0.395]);
    // A great pair of 3D glasses on the roof.
    for (const [x, c] of [[-0.4, 'red'], [0.4, 'cool']] as [number, Mat][]) k.box('white', 0.72, 0.5, 0.07, [x, 0.98, -0.05], [-0.15, 0, 0]).box(c, 0.54, 0.33, 0.09, [x, 1.06, -0.045], [-0.15, 0, 0]);
    for (const x of [-0.74, 0.74]) k.box('white', 0.05, 0.09, 0.7, [x, 1.25, -0.4]);
    k.box('red', 0.5, 0.03, 0.5, [0, 0, 0.82]);
  },
};
/** A sunshade, with a round table and stools below if wanted. */
function parasol(k: Kit, x: number, z: number, color: Mat, table = false) {
  k.cyl('white', 0.018, 0.018, 0.62, [x, 0.02, z], undefined, 6).cyl(color, 0.02, 0.34, 0.14, [x, 0.58, z], undefined, 8);
  if (table) { k.cyl('white', 0.15, 0.15, 0.03, [x, 0.22, z], undefined, 14); around(3, a => k.cyl('wood', 0.06, 0.06, 0.13, [x + Math.cos(a) * 0.25, 0, z + Math.sin(a) * 0.25], undefined, 8), x); }
}
function tree(k: Kit, x: number, z: number, s: number) {
  k.cyl('wood', 0.03 * s, 0.05 * s, 0.34 * s, [x, 0.03, z], undefined, 6).ball('leaf2', 0.22 * s, [x, 0.5 * s, z], [1, 1.2, 1]).ball('leaf', 0.17 * s, [x + 0.08 * s, 0.62 * s, z + 0.05 * s]);
}
/** One plant of each crop. */
const PLANT: Record<CropId, (k: Kit, x: number, z: number, i: number) => void> = {
  potato: (k, x, z, i) => k.ball(i % 3 ? 'leaf' : 'leaf2', 0.085 + (i * 7 % 5) * 0.012, [x, 0.22, z], [1, 1.4, 1]),
  wheat: (k, x, z, i) => { for (const d of [-0.04, 0.035]) k.box('wheat', 0.035, 0.27 + (i * 5 % 4) * 0.025, 0.05, [x + d, 0.16, z + d]); },
  soy: (k, x, z, i) => k.ball('leaf', 0.06, [x, 0.24, z], [1, 2, 1]).ball(i % 2 ? 'leaf2' : 'cap', 0.035, [x + 0.04, 0.33, z + 0.05]),
  salad: (k, x, z, i) => (i % 4 < 2 ? k.ball('leaf2', 0.095, [x, 0.2, z], [1, 0.7, 1]) : k.ball('leaf', 0.06, [x, 0.27, z], [1, 2.1, 1]).ball('fruit', 0.042, [x + 0.05, 0.3, z + 0.05]).ball('fruit', 0.035, [x - 0.04, 0.22, z + 0.06])),
  mushroom: (k, x, z, i) => k.cyl('hull', 0.018, 0.022, 0.1, [x, 0.17, z], undefined, 6).add('cap', new THREE.SphereGeometry(0.055 + (i * 3 % 4) * 0.008, 10, 5, 0, 6.2832, 0, Math.PI / 2), [x, 0.26, z]),
};
/** Where the parts of a building stand, by the number of its tiles: x, z, scale, turn. Most are one thing that grows. */
type Spot = [number, number, number, number];
const ONE: Record<number, Spot[]> = {
  1: [[0, 0, 0.56, 0]], 2: [[0, 0, 0.7, 0]], 3: [[0, 0, 0.8, 0]], 4: [[0, 0, 0.95, 0]], 5: [[-1.15, 0.05, 0.8, 0], [1.15, 0.05, 0.8, 0]],
  7: [[0, 0, 1.4, 0]], 10: [[-1.72, 0, 1.12, 0], [1.72, 0, 1.12, 0]],
};
/** These are many of the same instead. */
const MANY: Partial<Record<BuildingId, Record<number, Spot[]>>> = {
  green: { 7: [[-1.02, -0.62, 0.78, 0], [1.02, -0.62, 0.78, 0], [0, 1.15, 0.78, 0]], 10: [[-1.7, -0.95, 0.8, 0], [0.75, -1.0, 0.8, 0], [-0.75, 1.0, 0.8, 0], [1.7, 0.95, 0.8, 0]] },
  depot: { 5: [[0, 0, 1.1, 0]], 7: [[0, 0, 1.4, 0]] },
  robofab: { 7: [[-0.95, 0, 0.95, Math.PI / 2], [0.95, 0, 0.95, Math.PI / 2]] },
  shop: { 7: [[-0.95, 0, 0.95, Math.PI / 2], [0.95, 0, 0.95, Math.PI / 2]] },
};
const EACH: BuildingId[] = ['solar', 'battery', 'wind'];         // one on every tile
const spots = (type: BuildingId, n: number): Spot[] => {
  if (type === 'hub') return [[0, 0, 1.15, 0]];
  if (EACH.includes(type) && n > 1) { const f = footprint({ q: 0, r: 0 }, n), m = middle(f); return f.map(h => [hexX(h) - hexX(m), hexZ(h) - hexZ(m), 0.58, 0]); }
  return MANY[type]?.[n] || ONE[n];
};
/** The ground a building stands on, in the shape of its tiles. */
function base(k: Kit, n: number, mat: Mat, y: number, h: number) {
  const f = footprint({ q: 0, r: 0 }, n), m = middle(f), own = new Set(f.map(t => key(t.q, t.r)));
  for (const t of f) {
    const x = hexX(t) - hexX(m), z = hexZ(t) - hexZ(m);
    k.cyl(mat, 0.9, 0.93, h, [x, y, z], undefined, 6);
    for (const d of DIRS.slice(0, 3)) if (own.has(key(t.q + d.q, t.r + d.r))) k.box(mat, 0.4, h - 0.004, 0.86, [x + hexX(d) / 2, y, z + hexZ(d) / 2], [0, -Math.atan2(hexZ(d), hexX(d)), 0]);
  }
}
/** How high its warning sign floats. */
export const topOf = (type: BuildingId, size: number) => (type === 'dome' ? domeR(size) * ROOF[size] + 1.2 : 0.6 + 2 * Math.max(...spots(type, TILES[type][size]).map(s => s[2])));
/** Inside a dome nothing needs its own hull: houses, open fields, trees. */
const INSIDE: Partial<Record<BuildingId, (k: Kit, crop: CropId) => void>> = {
  habitat(k) {
    const house = (x: number, z: number, h: number, turn: number, roof: Mat) => {
      const c = Math.cos(turn), s = Math.sin(turn), at = (a: number, y: number, b: number): V3 => [x + a * c + b * s, y, z - a * s + b * c];
      k.box('hull', 0.85, 0.42 * h, 0.7, at(0, 0, 0), [0, turn, 0]).box(roof, 0.93, 0.07, 0.78, at(0, 0.42 * h, 0), [0, turn, 0]);
      for (let f = 0; f < h; f++) {
        for (const a of [-0.24, 0.04, 0.28]) k.box('glow', 0.15, 0.17, 0.02, at(a, 0.42 * f + 0.14, 0.355), [0, turn, 0]).box('glow', 0.15, 0.17, 0.02, at(a, 0.42 * f + 0.14, -0.355), [0, turn, 0]);
        if (f) k.box('wood', 0.85, 0.03, 0.2, at(0, 0.42 * f, 0.44), [0, turn, 0]).box('wood', 0.85, 0.1, 0.02, at(0, 0.42 * f + 0.03, 0.53), [0, turn, 0]);
      }
      k.box('leaf', 0.5, 0.07, 0.4, at(0, 0.42 * h + 0.07, 0), [0, turn, 0]);
    };
    house(-0.62, -0.45, 3, 0.2, 'trim'); house(0.55, -0.55, 2, -0.35, 'grey'); house(0.05, 0.6, 2, 0.05, 'trim');
    tree(k, 0.95, 0.45, 0.85); tree(k, -0.95, 0.5, 0.95); tree(k, 0, -0.95, 0.7);
  },
  green(k, crop) {
    k.box('wood', 2.25, 0.09, 2.1, [0, 0, 0]);
    for (const z of [-0.76, -0.25, 0.26, 0.77]) {
      k.box('soil', 2.1, 0.09, 0.42, [0, 0.04, z]);
      for (let i = 0; i < 14; i++) for (const dz of [-0.11, 0.11]) PLANT[crop](k, -0.95 + i * 0.146, z + dz, i + (dz > 0 ? 1 : 0));
    }
    if (crop === 'mushroom') for (const z of [-0.5, 0.5]) k.box('dark', 2.2, 0.03, 0.8, [0, 0.62, z]).box('grey', 0.05, 0.6, 0.05, [-1.05, 0, z]).box('grey', 0.05, 0.6, 0.05, [1.05, 0, z]);
  },
  lab(k) {
    k.box('hull', 1.5, 0.55, 0.85, [-0.1, 0, -0.3]).box('grey', 1.58, 0.06, 0.93, [-0.1, 0.55, -0.3]).box('hull', 0.8, 0.45, 0.7, [-0.4, 0.61, -0.3]).box('trim', 0.86, 0.06, 0.76, [-0.4, 1.06, -0.3]);
    k.box('cool', 1.3, 0.24, 0.02, [-0.1, 0.17, 0.135]).box('cool', 0.6, 0.2, 0.02, [-0.4, 0.75, 0.06]);
    k.cyl('dark', 0.03, 0.03, 0.4, [0.42, 0.6, -0.3]).add('hull', new THREE.SphereGeometry(0.34, 18, 7, 0, 6.2832, 0, 1), [0.42, 1.3, -0.3], [Math.PI - 0.7, 0, 0.3]);
    for (const x of [-0.6, 0, 0.6]) k.box('wood', 0.42, 0.12, 0.35, [x, 0, 0.75]).box('leaf2', 0.36, 0.1, 0.29, [x, 0.1, 0.75]);
    tree(k, 0.95, 0.3, 0.8);
  },
  med(k) {
    k.box('hull', 1.6, 0.6, 0.8, [0, 0, -0.35]).box('hull', 0.7, 0.6, 0.8, [0, 0, 0.35]).box('grey', 1.68, 0.06, 0.88, [0, 0.6, -0.35]).box('grey', 0.78, 0.06, 0.8, [0, 0.6, 0.4]);
    k.box('trim', 0.62, 0.06, 0.2, [0, 0.66, 0]).box('trim', 0.2, 0.061, 0.62, [0, 0.66, 0]).box('cool', 0.3, 0.38, 0.02, [0, 0, 0.76]);
    for (const x of [-0.6, 0.6]) k.box('glow', 0.32, 0.2, 0.02, [x, 0.22, 0.06]);
    tree(k, 0.85, 0.65, 0.85); tree(k, -0.85, 0.65, 0.75);
  },
  park(k) {
    k.cyl('leaf', 1.25, 1.25, 0.05, [0, 0, 0], undefined, 32).add('path', new THREE.TorusGeometry(0.72, 0.1, 4, 36), [0, 0.05, 0], [Math.PI / 2, 0, 0], [1, 1, 0.2]);
    k.cyl('cool', 0.4, 0.4, 0.03, [0.05, 0.05, 0.05], undefined, 24).ball('grey', 0.09, [0.4, 0.08, 0.2]).ball('grey', 0.07, [-0.3, 0.08, 0.28]);
    for (const [x, z, s] of [[-0.95, -0.35, 1.5], [0.9, -0.5, 1.3], [0.85, 0.65, 1.55], [-0.7, 0.8, 1.2], [0, -1.02, 1.4], [0.1, 1.05, 1]]) tree(k, x, z, s);
    for (const a of [0.6, 2.8]) k.box('wood', 0.34, 0.08, 0.1, [Math.cos(a) * 0.93, 0.05, Math.sin(a) * 0.93], [0, Math.PI / 2 - a, 0]);
  },
};
const cache = new Map<string, THREE.Group>();
let blades: THREE.Group | undefined;
/** The turning part of a wind turbine. */
function rotor(): THREE.Group {
  if (!blades) {
    const k = new Kit(); k.paint = PAINT.wind!;
    around(3, a => k.add('hull', new THREE.BoxGeometry(0.13, 1.12, 0.025), [-Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0], [0, 0.25, a]).add('trim', new THREE.BoxGeometry(0.135, 0.14, 0.03), [-Math.sin(a) * 1.1, Math.cos(a) * 1.1, 0], [0, 0.25, a]));
    k.ball('grey', 0.12, [0, 0, 0.03]); blades = k.done(); blades.name = 'rotor';
  }
  return blades.clone();
}
/** A building of this size around the middle of its tiles, not turned. Size 0: a sample for the menus. */
export function buildingModel(type: BuildingId, size: number, crop: CropId = 'potato', inside = false): THREE.Group {
  const id = (inside ? 'in ' : '') + type + size + (type === 'green' ? crop : '');
  if (!cache.has(id)) {
    const k = new Kit(), list: Spot[] = size ? (type === 'dome' ? [] : spots(type, TILES[type][size])) : [[0, 0, 1, 0]];
    if (type === 'dome') dome(k, size);
    else {
      if (!size) { if (!inside && type !== 'pad') k.cyl('slab', 1.52, 1.62, 0.1, [0, -0.06, 0], undefined, 6); }
      else if (inside) base(k, TILES[type][size], type === 'park' || type === 'green' ? 'grass' : 'path', 0.02, 0.05);
      else if (type !== 'pad') base(k, TILES[type][size], 'slab', -0.06, 0.1);
      k.paint = PAINT[type] || {};
      for (const [x, z, s, a] of list) { k.place(x, 0.04, z, s, a); (inside && INSIDE[type] || UNIT[type])(k, crop); }
    }
    const model = k.done();
    if (type === 'wind') for (const [x, z, s, a] of list) {
      const r = rotor(); r.scale.setScalar(s); r.rotation.y = a; r.position.set(x + Math.sin(a) * 0.29 * s, 0.04 + 2.42 * s, z + Math.cos(a) * 0.29 * s); model.add(r);
    }
    cache.set(id, model);
  }
  return cache.get(id)!.clone();
}
export function shipModel(): THREE.Group {
  const k = new Kit();
  k.cyl('hull', 0.5, 0.5, 3.2, [0, 0.5, 0], undefined, 28).add('hull', new THREE.SphereGeometry(0.5, 28, 14, 0, 6.2832, 0, Math.PI / 2), [0, 3.7, 0], [0, 0, 0], [1, 2, 1]);
  k.cyl('dark', 0.505, 0.505, 1.4, [0, 0.5, 0], undefined, 28).cyl('trim', 0.51, 0.51, 0.12, [0, 2.2, 0], undefined, 28).cyl('dark', 0.25, 0.36, 0.3, [0, 0.22, 0]);
  around(4, a => { k.add('dark', new THREE.BoxGeometry(0.6, 0.9, 0.06), [Math.cos(a) * 0.65, 0.75, Math.sin(a) * 0.65], [0, -a, 0]); k.cyl('grey', 0.03, 0.05, 0.7, [Math.cos(a) * 0.85, 0, Math.sin(a) * 0.85]); });
  around(5, a => k.ball('glow', 0.08, [Math.cos(a) * 0.46, 3.4, Math.sin(a) * 0.46]));
  return k.done();
}
/** A construction robot: a low body on six legs' worth of wheels, one eye, and a long arm. */
function robot(k: Kit, x: number, y: number, z: number, s: number) {
  const at = (a: number, b: number, c: number): V3 => [x + a * s, y + b * s, z + c * s];
  k.box('gold', 0.34 * s, 0.13 * s, 0.24 * s, at(0, 0.09, 0)).box('dark', 0.36 * s, 0.03 * s, 0.26 * s, at(0, 0.08, 0)).cyl('grey', 0.03 * s, 0.03 * s, 0.13 * s, at(0.08, 0.22, 0), undefined, 8).box('hull', 0.1 * s, 0.09 * s, 0.17 * s, at(0.1, 0.33, 0)).box('cool', 0.02 * s, 0.045 * s, 0.13 * s, at(0.155, 0.355, 0));
  for (const a of [-0.12, 0.12]) for (const c of [-0.14, 0.14]) k.add('dark', new THREE.CylinderGeometry(0.075 * s, 0.075 * s, 0.06 * s, 10), at(a, 0.075, c), [Math.PI / 2, 0, 0]);
}
/** One mesh with the colours in its corners, so that many can be drawn at once. */
function bake(k: Kit): THREE.BufferGeometry {
  return mergeGeometries(k.done().children.map(o => {
    const m = o as THREE.Mesh, g = m.geometry, c = (m.material as THREE.MeshStandardMaterial).color, n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
    return g;
  }));
}
/** The moving parts of robots and people. People are one unit tall and look along x; arms and legs hang from their joint. */
export function figures() {
  const body = new Kit(), arm = new Kit(), suit = new Kit(), shirt = new Kit(), head = new Kit(), leg = new Kit(), spark = new Kit();
  robot(body, 0, 0, 0, 1);
  arm.box('trim', 0.3, 0.045, 0.045, [0.15, -0.02, 0]).box('grey', 0.05, 0.2, 0.04, [0.29, -0.2, 0]).ball('dark', 0.035, [0, 0, 0]).ball('dark', 0.035, [0.29, 0, 0]).ball('dark', 0.03, [0.29, -0.2, 0]);
  suit.cyl('hull', 0.13, 0.16, 0.36, [0, 0.42, 0], undefined, 12).ball('hull', 0.165, [0, 0.87, 0]).ball('gold', 0.13, [0.065, 0.87, 0], [0.9, 0.8, 1]).box('grey', 0.13, 0.32, 0.24, [-0.18, 0.46, 0]).cyl('trim', 0.155, 0.155, 0.05, [0, 0.5, 0], undefined, 12);
  for (const z of [-0.18, 0.18]) suit.cyl('hull', 0.05, 0.055, 0.3, [0.02, 0.44, z], undefined, 8).ball('trim', 0.055, [0.03, 0.42, z]);
  shirt.cyl('hull', 0.1, 0.13, 0.36, [0, 0.44, 0], undefined, 12); for (const z of [-0.15, 0.15]) shirt.cyl('hull', 0.04, 0.045, 0.32, [0.01, 0.46, z], undefined, 8);
  head.ball('hull', 0.1, [0, 0.9, 0]).ball('dark', 0.105, [-0.025, 0.93, 0]);
  leg.box('hull', 0.1, 0.44, 0.09, [0, -0.44, 0]).box('dark', 0.15, 0.06, 0.1, [0.02, -0.46, 0]);
  spark.ball('hull', 0.05, [0, 0, 0]);
  return { body: bake(body), arm: bake(arm), suit: bake(suit), shirt: bake(shirt), head: bake(head), leg: bake(leg), spark: bake(spark) };
}
export function roverModel(): THREE.Group {
  const k = new Kit();
  k.box('hull', 0.34, 0.16, 0.2, [0, 0.1, 0]).box('glass', 0.12, 0.12, 0.19, [0.1, 0.24, 0]).box('trim', 0.16, 0.06, 0.2, [-0.08, 0.26, 0]).box('glow', 0.02, 0.05, 0.16, [0.17, 0.15, 0]);
  for (const x of [-0.13, 0, 0.13]) for (const z of [-0.13, 0.13]) k.add('dark', new THREE.CylinderGeometry(0.065, 0.065, 0.06, 10), [x, 0.065, z], [Math.PI / 2, 0, 0]);
  return k.done();
}
export function craneModel(): THREE.Group {
  const k = new Kit();
  k.cyl('trim', 0.05, 0.07, 2.2, [1.15, 0, -0.75], undefined, 6).add('trim', new THREE.BoxGeometry(1.9, 0.07, 0.07), [0.45, 2.2, -0.45], [0, -0.42, 0]).cyl('dark', 0.012, 0.012, 0.8, [-0.2, 1.4, -0.12]).box('grey', 0.3, 0.12, 0.2, [-0.2, 1.3, -0.12]);
  around(6, a => k.cyl('grey', 0.025, 0.025, 0.9, [Math.cos(a) * 1.35, 0, Math.sin(a) * 1.35], undefined, 5));
  k.ring('trim', 1.35, 0.018, [0, 0.45, 0]).ring('trim', 1.35, 0.018, [0, 0.88, 0]);
  return k.done();
}
