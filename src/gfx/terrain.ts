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

// The ground: one smooth mesh whose hex centres are flat enough to build on.
import * as THREE from 'three';
import { Game, Tile, baseHeight, buildingAt, domeOver } from '../sim/state';
import { DIRS, Hex, dist, key, roundHex } from '../sim/hex';
import { fbm, hash2, noise2 } from '../sim/rng';

/** How far out the plots of a dome are drawn, as a share of their tiles. */
export const PLOT = 0.86;
export const S = 2;                       // hex centre to corner
const R3 = Math.sqrt(3), HALF = 150, CELLS = 480;
export const hexX = (h: Hex) => S * R3 * (h.q + h.r / 2);
export const hexZ = (h: Hex) => S * 1.5 * h.r;
export const hexOf = (x: number, z: number): Hex => { const r = (2 / 3) * z / S; return roundHex(x / (S * R3) - r / 2, r); };
export const corner = (h: Hex, i: number, k = 1) => {
  const a = Math.PI / 3 * i + Math.PI / 6;
  return { x: hexX(h) + Math.cos(a) * S * k, z: hexZ(h) + Math.sin(a) * S * k };
};
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A levelled place: a dome with its middle tile and size, or the doorstep of its airlock. */
export interface Floor { x: number; z: number; r: number; y: number; dome?: Hex & { size: number } }
/** Width of the slope around a levelled place. */
const BANK = 2.4;
export class Terrain {
  private ground: THREE.Mesh;
  group = new THREE.Group();
  private ys = new Map<string, number>();
  private scatter: { mesh: THREE.InstancedMesh; keys: string[]; mats: THREE.Matrix4[] }[] = [];
  private grid!: THREE.LineSegments;

  constructor(private g: Game) {
    this.ground = this.makeGround(); this.group.add(this.ground);
    this.makeGrid(); this.makeScatter();
  }
  tileY(q: number, r: number): number {
    const k = key(q, r);
    let y = this.ys.get(k);
    if (y !== undefined) return y;
    const t = this.g.tiles[k];
    y = (baseHeight(this.g.seed, q, r) - 0.5) * 6;
    if (t) { 
      if (t.terrain === 'mountain') {          // ranges rise toward their middle
        const n = DIRS.filter(d => this.g.tiles[key(q + d.q, r + d.r)]?.terrain === 'mountain').length;
        y += 0.8 + n * 0.42 + hash2(q, r, 19) * 1.5;
      }
    } else {
      const out = dist({ q, r }, { q: 0, r: 0 }) - this.g.radius;
      y += Math.pow(out, 1.15) * 0.75 * Math.max(0, fbm(q * 0.13 + 5, r * 0.13 + 5, this.g.seed + 31, 3) - 0.32) * 2;
    }
    this.ys.set(k, y);
    return y;
  }
  heightAt(x: number, z: number): number {
    const h = hexOf(x, z), d0 = (x - hexX(h)) ** 2 + (z - hexZ(h)) ** 2;
    let sum = this.tileY(h.q, h.r), w = 1;
    for (const n of DIRS) {
      const o = { q: h.q + n.q, r: h.r + n.r }, d = (x - hexX(o)) ** 2 + (z - hexZ(o)) ** 2;
      const k = Math.exp(-2.6 * (d - d0) / (S * S));
      sum += k * this.tileY(o.q, o.r); w += k;
    }
    let y = sum / w + (fbm(x * 0.9, z * 0.9, 3, 2) - 0.5) * 0.12;
    const t = this.g.tiles[key(h.q, h.r)], c = Math.sqrt(d0) / S;
    if (t?.terrain === 'mountain') {                       // sharp ridges that run across tiles
      const ridge = (f: number, s: number) => 1 - Math.abs(2 * noise2(x * f + 50, z * f + 50, s) - 1);
      y += smooth(1, 0.45, c) * (1.5 * ridge(0.42, 9) ** 2 + 0.7 * ridge(1.1, 4) ** 2 + 0.25 * ridge(2.7, 6) - 0.5);
    }
    if (t?.terrain === 'crater') y += c < 0.6 ? -0.95 * (1 - (c / 0.6) ** 2) + 0.25 * smooth(0.4, 0.6, c) : 0.38 * Math.exp(-(((c - 0.68) / 0.12) ** 2));
    if (t?.terrain === 'tube') y -= 0.55 * smooth(0.36, 0.26, Math.hypot(x - hexX(h) - 0.75, z - hexZ(h) - 0.75) / S);
    return y;
  }
  private makeGround(): THREE.Mesh {
    const n = CELLS + 1, pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
    // Fine cells in the middle, coarse ones toward the horizon.
    const fine = this.g.radius * S * R3 + 2.5, warp = (i: number) => { const u = (i / CELLS) * 2 - 1; return Math.sign(u) * (fine * Math.min(1, Math.abs(u) / 0.8) + (Math.abs(u) > 0.8 ? (HALF - fine) * ((Math.abs(u) - 0.8) / 0.2) ** 2 : 0)); };
    const dust = new THREE.Color(0xb98158), rust = new THREE.Color(0x96593c), basalt = new THREE.Color(0x5c4036), pale = new THREE.Color(0xd3a880);
    const ice = new THREE.Color(0xe4f0f6), ore = new THREE.Color(0x3f3536), hole = new THREE.Color(0x120a09), c = new THREE.Color();
    for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p++) {
      const x = warp(i), z = warp(j), y = this.heightAt(x, z);
      pos.set([x, y, z], p * 3); uv.set([x / 7, z / 7], p * 2);
      const a = fbm(x * 0.12 + 3, z * 0.12 + 8, this.g.seed + 5, 4), b = fbm(x * 0.7, z * 0.7, this.g.seed + 11, 3);
      c.copy(rust).lerp(dust, smooth(0.32, 0.6, a)).lerp(basalt, 0.55 * smooth(0.56, 0.7, b)).lerp(pale, 0.45 * smooth(0.55, 0.75, a * 0.6 + b * 0.4));
      const h = hexOf(x, z), t = this.g.tiles[key(h.q, h.r)];
      if (t) {
        const d = Math.hypot(x - hexX(h), z - hexZ(h)) / S + (b - 0.5) * 0.7;
        if (t.terrain === 'ice') c.lerp(ice, 0.86 * smooth(0.95, 0.5, d));
        if (t.terrain === 'ore') c.lerp(ore, 0.85 * smooth(0.95, 0.5, d));
        if (t.terrain === 'rough') c.lerp(basalt, 0.5 * smooth(1, 0.5, d));
        if (t.terrain === 'mountain') c.lerp(basalt, 0.55 * smooth(0.95, 0.3, d));
        if (t.terrain === 'tube') { c.lerp(basalt, 0.6 * smooth(0.95, 0.5, d)); c.lerp(hole, smooth(0.36, 0.28, Math.hypot(x - hexX(h) - 0.75, z - hexZ(h) - 0.75) / S)); }
      }
      col.set([c.r, c.g, c.b], p * 3);
    }
    const index = new Uint32Array(CELLS * CELLS * 6);
    for (let j = 0, p = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
      const a = j * n + i;
      index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], p); p += 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, bumpMap: grain(), bumpScale: 2.2 }));
    mesh.receiveShadow = true; mesh.castShadow = true;
    return mesh;
  }
  private makeGrid() {
    const pts: number[] = [], seen = new Set<string>();
    for (const t of Object.values(this.g.tiles)) for (let i = 0; i < 6; i++) {
      const a = corner(t, i), b = corner(t, i + 1);
      const id = Math.round((a.x + b.x) * 10) + ',' + Math.round((a.z + b.z) * 10);
      if (seen.has(id)) continue;
      seen.add(id);
      for (let k = 0; k < 5; k++) for (const f of [k / 5, (k + 1) / 5]) {
        const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
        pts.push(x, this.heightAt(x, z) + 0.05, z);
      }
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.grid = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x2a0f08, transparent: true, opacity: 0.16, depthWrite: false }));
    this.group.add(this.grid);
  }
  setGrid(strong: boolean) { (this.grid.material as THREE.LineBasicMaterial).opacity = strong ? 0.5 : 0.16; }

  private makeScatter() {
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, count: (t: Tile) => number, size: [number, number], seed: number) => {
      const mats: THREE.Matrix4[] = [], keys: string[] = [];
      const o = new THREE.Object3D();
      for (const t of Object.values(this.g.tiles)) {
        const n = count(t);
        for (let i = 0; i < n; i++) {
          const f = (k: number) => hash2(t.q * 53 + i * 7 + k, t.r * 91 + k * 13, seed);
          const a = f(1) * 6.283, d = Math.sqrt(f(2)) * S * 0.86, x = hexX(t) + Math.cos(a) * d, z = hexZ(t) + Math.sin(a) * d;
          const s = size[0] + (size[1] - size[0]) * f(3) ** 3;
          o.position.set(x, this.heightAt(x, z) + s * 0.15, z);
          o.rotation.set(f(4) * 6, f(5) * 6, f(6) * 6); o.scale.set(s, s * (0.6 + f(7) * 0.5), s * (0.8 + f(8) * 0.4)); o.updateMatrix();
          mats.push(o.matrix.clone()); keys.push(key(t.q, t.r));
        }
      }
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.scatter.push({ mesh, keys, mats }); this.group.add(mesh);
    };
    const rock = lumpy(1), n = (t: Tile) => hash2(t.q, t.r, 77);
    add(rock, new THREE.MeshStandardMaterial({ color: 0x7a5442, roughness: 1, flatShading: true }),
      t => t.terrain === 'rough' ? 32 : t.terrain === 'mountain' ? 9 : t.terrain === 'ice' ? 0 : t.terrain === 'crater' ? 8 : Math.floor(2 + n(t) * 5), [0.04, 0.4], 1);
    add(new THREE.OctahedronGeometry(1), new THREE.MeshStandardMaterial({ color: 0xcfe8f5, roughness: 0.15, metalness: 0, emissive: 0x4d8fb0, emissiveIntensity: 0.25, flatShading: true }),
      t => t.terrain === 'ice' ? 18 : 0, [0.07, 0.34], 2);
    add(new THREE.DodecahedronGeometry(1), new THREE.MeshStandardMaterial({ color: 0x8a7f86, roughness: 0.35, metalness: 0.8, flatShading: true }),
      t => t.terrain === 'ore' ? 20 : 0, [0.08, 0.36], 3);
    this.clear();
  }
  /** Hide loose rocks on tiles that are built on. */
  clear() {
    const none = new THREE.Matrix4().makeScale(0, 0, 0), m = new THREE.Matrix4(), p = new THREE.Vector3();
    const settle = (a: THREE.Matrix4) => { p.setFromMatrixPosition(a); const y = this.heightAt(p.x, p.z); return m.copy(a).setPosition(p.x, p.y + this.groundAt(p.x, p.z, y) - y, p.z); };
    for (const s of this.scatter) {
      s.keys.forEach((k, i) => { const [q, r] = k.split(',').map(Number); s.mesh.setMatrixAt(i, buildingAt(this.g, q, r) || domeOver(this.g, q, r) ? none : this.floors.length ? settle(s.mats[i]) : s.mats[i]); });
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  /** Level floors of the air domes. */
  floors: Floor[] = [];
  /** The ground as it is now: level under a dome, sloping back to its old height around it. */
  groundAt(x: number, z: number, y = this.heightAt(x, z)): number {
    for (const f of this.floors) if (Math.hypot(x - f.x, z - f.z) < f.r) return f.y;
    for (const f of this.floors) { const d = Math.hypot(x - f.x, z - f.z) - f.r; if (d < BANK) y = f.y + (y - f.y) * smooth(0.15, BANK, d); }
    return y;
  }
  /** Where to level the ground for a dome in the middle of this tile: at its average height. */
  floorAt(h: Hex, r: number): number {
    const x = hexX(h), z = hexZ(h);
    let y = 0;
    for (let k = 0; k < 5; k++) for (let i = 0; i < 24; i++) y += this.heightAt(x + Math.cos(i * Math.PI / 12) * r * Math.sqrt((k + 0.5) / 5), z + Math.sin(i * Math.PI / 12) * r * Math.sqrt((k + 0.5) / 5));
    return y / 120 + 0.12;
  }
  /** Dig and fill the ground for these domes. */
  setFloors(list: Floor[]) {
    if (JSON.stringify(list) === JSON.stringify(this.floors)) return;
    const near = [...this.floors, ...list]; this.floors = list;
    const fit = (geo: THREE.BufferGeometry, lift: number) => {
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i);
        if (!near.some(f => Math.hypot(x - f.x, z - f.z) < f.r + BANK)) continue;
        const under = list.some(f => f.dome && Math.hypot(x - f.x, z - f.z) < f.r - 0.4);
        p.setY(i, this.groundAt(x, z) + (under ? -0.2 : lift));
      }
      p.needsUpdate = true;
    };
    fit(this.ground.geometry, 0); this.ground.geometry.computeVertexNormals(); fit(this.grid.geometry, 0.05);
  }
  /** The tile under a ray, or null. */
  pick(ray: THREE.Ray): Tile | null {
    const p = new THREE.Vector3();
    let last = 0;
    for (let d = 2; d < 160; d += 0.35) {
      ray.at(d, p);
      if (p.y < this.groundAt(p.x, p.z)) {
        let a = last, b = d;
        for (let i = 0; i < 8; i++) { const m = (a + b) / 2; ray.at(m, p); if (p.y < this.groundAt(p.x, p.z)) b = m; else a = m; }
        // The plots of a dome are drawn a little closer to its middle than their tiles.
        const f = this.floors.find(f => f.dome && Math.hypot(p.x - f.x, p.z - f.z) < f.r);
        let h = f ? hexOf(f.x + (p.x - f.x) / PLOT, f.z + (p.z - f.z) / PLOT) : hexOf(p.x, p.z);
        if (f && dist(h, f.dome!) > f.dome!.size) h = f.dome!;
        return this.g.tiles[key(h.q, h.r)] || null;
      }
      last = d;
    }
    return null;
  }
  /** Hexes laid over the ground, one mesh for many tiles. */
  overlay(tiles: Hex[], from: number, to: number): THREE.BufferGeometry {
    const pts: number[] = [], idx: number[] = [], rings = 4, seg = 4;
    for (const t of tiles) {
      const roof = this.floors.find(f => f.dome && dist(t, f.dome) <= f.dome.size), start = pts.length / 3, across = 6 * seg;
      for (let k = 0; k <= rings; k++) for (let i = 0; i < across; i++) {
        const e = Math.floor(i / seg), f = (i % seg) / seg, m = from + (to - from) * k / rings, a = corner(t, e, m), b = corner(t, e + 1, m);
        let x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
        if (roof) { x = roof.x + (x - roof.x) * PLOT; z = roof.z + (z - roof.z) * PLOT; }
        pts.push(x, this.groundAt(x, z) + (roof ? 0.22 : 0.08), z);
        if (k < rings) { const p = start + k * across + i, q = start + k * across + (i + 1) % across; idx.push(p, q, p + across, q, q + across, p + across); }
      }
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setIndex(idx);
    return geo;
  }
}

function lumpy(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.72 + 0.5 * noise2(p.getX(i) * 2 + 7, p.getY(i) * 2 + p.getZ(i) * 3 + 7, seed);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  return g;
}
function grain(): THREE.Texture {
  const n = 512, c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!, img = x.createImageData(n, n);
  const wrapped = (u: number, v: number, f: number, s: number) => {   // repeats without a seam
    const a = u / n, b = v / n, m = (i: number, j: number) => noise2(i * f, j * f, s);
    return (m(a, b) * (1 - a) + m(a - 1 + 9, b) * a) * (1 - b) + (m(a, b - 1 + 9) * (1 - a) + m(a + 8, b + 8) * a) * b;
  };
  for (let v = 0, p = 0; v < n; v++) for (let u = 0; u < n; u++, p += 4) {
    const k = 255 * (0.45 * wrapped(u, v, 24, 1) + 0.3 * wrapped(u, v, 70, 2) + 0.25 * hash2(u, v, 3));
    img.data[p] = img.data[p + 1] = img.data[p + 2] = k; img.data[p + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
