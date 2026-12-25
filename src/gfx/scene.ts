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

import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { BUILDINGS, CROP_ORDER, CropId, BUILD_ORDER, BuildingId, TILES, TechId } from '../sim/data';
import { Building, Game, Tile, buildingAt, cover, domeOver, indoors, layout, running, tilesOf } from '../sim/state';
import { cropOf, Economy, economy } from '../sim/economy';
import { Hex, around, key, middle, neighbours } from '../sim/hex';
import { topOf, airlockModel, domeR, passageModel, MAT, buildingModel, craneModel, roverModel, shipModel } from './models';
import { Walkers } from './walkers';
import { Load, cubes, lying, materials, roomIn, stores, units } from '../sim/robots';
import { EDGE, GOODS, HIGH } from './looks';
import { Floor, S, Terrain, corner, hexOf, hexX, hexZ } from './terrain';

interface Shown { group: THREE.Group; sig: string; badge?: THREE.Sprite; bar?: THREE.Sprite[]; why: string }
interface Landing { mesh: THREE.Group; flame: THREE.Mesh; light: THREE.PointLight; x: number; y: number; z: number; t: number }
interface Rover { mesh: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; f: number; wait: number }
const DAY = 150;                     // seconds for one day on screen
const LAND = 6, STAY = 7, RISE = 6;  // ship animation, seconds
const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Distance on the ground from a point to the line between two others. */
const far = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => { const x = b.x - a.x, z = b.z - a.z, f = clamp(((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1)); return Math.hypot(p.x - a.x - x * f, p.z - a.z - z * f); };
type Spot = { x: number; z: number };
const side = (a: Spot, b: Spot, p: Spot) => Math.sign((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
const cross = (a: Spot, b: Spot, c: Spot, d: Spot) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
export class Scene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.5, 700);
  controls: MapControls;
  terrain!: Terrain;
  daylight = true;                   // false: always day
  pace = 1;                          // 0: time stands still
  touring = true;                    // slow turn behind the title
  onLand: (stage: 'start' | 'down') => void = () => {};
  private g!: Game;
  private world = new THREE.Group();
  private shown = new Map<number, Shown>();
  private links = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xffe6c8, 3);
  private sky = new THREE.HemisphereLight(0xffc9a0, 0x6b3423, 1);
  private dome: THREE.Mesh;
  private stars: THREE.Points;
  private dust: THREE.Points;
  private hoverMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  private selectMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
  private zoneMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }));
  private ghost: THREE.Group | null = null; private ghostType = '';
  private landings: Landing[] = [];
  private rovers: Rover[] = [];
  walkers = new Walkers();
  private clock = new THREE.Clock();
  private time = DAY * 0.12; private storm = 0;
  private focus: THREE.Vector3 | null = null;
  private badges: Record<string, THREE.Texture> = {};
  private ray = new THREE.Raycaster();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.scene.fog = new THREE.FogExp2(0xd9a273, 0.008);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(3072, 3072);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -44; sc.right = sc.top = 44; sc.near = 1; sc.far = 170;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: new THREE.Vector3(0, 1, 0) }, top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, glow: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // Mars sunsets are blue: fine dust scatters blue light forward, close to the Sun.
      fragmentShader: `varying vec3 d; uniform vec3 sunDir, top, low; uniform float glow;
        void main(){ vec3 n = normalize(d); float s = max(dot(n, sunDir), 0.0);
          vec3 c = mix(low, top, smoothstep(0.0, 0.55, n.y));
          c += vec3(0.25, 0.52, 0.8) * (pow(s, 7.0) * 0.42 + pow(s, 40.0) * 0.6) * glow;
          c += vec3(1.0, 0.97, 0.9) * smoothstep(0.9993, 0.9997, s) * 2.0;
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    const st: number[] = [];
    for (let i = 0; i < 1300; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(460); v.y = Math.abs(v.y); st.push(v.x, v.y, v.z); }
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(st, 3)),
      new THREE.PointsMaterial({ color: 0xffffff, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    const du: number[] = [];
    for (let i = 0; i < 6000; i++) du.push((Math.random() - 0.5) * 80, Math.random() * 16, (Math.random() - 0.5) * 80);
    this.dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(du, 3)),
      new THREE.PointsMaterial({ color: 0x6b3d20, size: 0.05, transparent: true, opacity: 0, depthWrite: false, map: blob() }));
    this.dust.frustumCulled = false;
    this.scene.add(this.dome, this.stars, this.dust, this.sun, this.sun.target, this.sky, this.world, this.links, this.hoverMesh, this.selectMesh, this.zoneMesh);
    this.controls = new MapControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, minDistance: 9, maxDistance: 85, minPolarAngle: 0.25, maxPolarAngle: 1.36, zoomToCursor: true });
    this.controls.addEventListener('start', () => { this.focus = null; });
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  /** Small pictures of the buildings for the menus. */
  thumbnails(): Record<string, string> {
    const out: Record<string, string> = {}, r = this.renderer, n = 144;
    const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 0.1, 50), key = new THREE.DirectionalLight(0xfff0dc, 3.4);
    key.position.set(3, 6, 5); s.add(key, new THREE.HemisphereLight(0xcfe6f5, 0x7a4a35, 2));
    cam.position.set(4.3, 4.3, 6.2); cam.lookAt(0, 0.45, 0);
    const old = r.getPixelRatio();
    r.setPixelRatio(1); r.setSize(n, n, false); r.setClearColor(0, 0);
    const copy = document.createElement('canvas'); copy.width = copy.height = n;
    for (const id of ['hub', ...BUILD_ORDER, ...CROP_ORDER.map(c => 'green:' + c)]) {
      const [type, crop] = id.split(':') as [BuildingId, CropId | undefined], m = buildingModel(type, type === 'dome' ? 1 : 0, crop, !!BUILDINGS[type].indoor);
      if (type === 'wind') { cam.position.set(5.6, 5.6, 8.2); cam.lookAt(0, 1.55, 0); } else if (type === 'dome') { cam.position.set(9.5, 9.5, 14); cam.lookAt(0, 1, 0); } else { cam.position.set(4.3, 4.3, 6.2); cam.lookAt(0, 0.45, 0); }
      if (crop) { cam.position.set(1.6, 2.6, 3.4); cam.lookAt(0, 0.2, 0.35); } s.add(m); r.render(s, cam); s.remove(m);
      const x = copy.getContext('2d')!; x.clearRect(0, 0, n, n); x.drawImage(r.domElement, 0, 0); out[id] = copy.toDataURL('image/png');
    }
    r.setPixelRatio(old); this.resize();
    return out;
  }
  /** Pictures for the research tree, made from the models of the game. */
  techPictures(): Record<TechId, string> {
    const both = (...list: [THREE.Object3D, number, number, number][]) => { const m = new THREE.Group(); for (const [o, x, z, s] of list) { o.position.set(x, 0, z); o.scale.setScalar(s); m.add(o); } return m; };
    const one = (t: BuildingId, size = 0, crop?: CropId, inside = !!BUILDINGS[t].indoor) => buildingModel(t, size, crop, inside);
    const make: Record<TechId, () => THREE.Object3D> = {
      recycling: () => both([one('electro'), 0, 0, 1], [one('depot'), 2.5, -0.8, 0.8]), crops: () => one('green', 2, 'wheat', true), closedair: () => one('electro', 4), biglife: () => one('ice', 3), farms: () => one('green', 4, 'salad'), biosphere: () => one('park', 4),
      dustoff: () => one('solar', 1), grid: () => both([one('solar', 3), 0, 0, 1], [one('wind', 1), 2.4, -1.8, 1.2]), fission: () => one('reactor', 1), super: () => one('battery', 3), fusion: () => one('reactor', 4),
      machining: () => one('shop', 1), electronics: () => one('fab', 1), heavy: () => one('mine', 3), upkeep: () => both([roverModel(), 0, 0, 2.2], [one('depot'), -1.6, -1, 0.6]), drilling: () => one('ice'), autofab: () => one('fab', 3),
      robofab: () => one('robofab', 2), domes: () => one('dome', 1), tubes: () => one('tube'), highrise: () => one('habitat', 4), robots: () => both([craneModel(), 0, 0, 1], [roverModel(), 0.1, 0.4, 2.4]), domes2: () => one('dome', 2), modular: () => both([one('shop', 3), 0, 0, 1], [craneModel(), 0.4, 0.2, 1.4]), domes3: () => both([one('dome', 3), 0, 0, 1], [one('dome', 1), 9.4, 3, 1]),
      methods: () => one('lab', 1), training: () => one('lab', 3), medicine: () => one('med', 1), fuel: () => both([shipModel(), 0, 0, 1], [one('depot'), 1.9, 0.5, 0.7]), ai: () => both([one('fab', 1), 0, 0, 1], [one('battery', 3), 1.9, -0.6, 0.8]), gravity: () => one('med', 3),
    };
    const out = {} as Record<TechId, string>, r = this.renderer, n = 160, s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, 0.1, 200), key = new THREE.DirectionalLight(0xfff0dc, 3.4);
    key.position.set(3, 6, 5); s.add(key, new THREE.HemisphereLight(0xcfe6f5, 0x7a4a35, 2));
    const old = r.getPixelRatio(), copy = document.createElement('canvas'), x = copy.getContext('2d')!; copy.width = copy.height = n;
    r.setPixelRatio(1); r.setSize(n, n, false); r.setClearColor(0, 0);
    for (const id of Object.keys(make) as TechId[]) {
      const m = make[id](); s.add(m); m.updateMatrixWorld(true);
      const ball = new THREE.Box3().setFromObject(m).getBoundingSphere(new THREE.Sphere());
      cam.position.set(0.5, 0.52, 0.74).normalize().multiplyScalar(ball.radius * 4.1).add(ball.center); cam.lookAt(ball.center);
      r.render(s, cam); s.remove(m);
      x.clearRect(0, 0, n, n); x.drawImage(r.domElement, 0, 0); out[id] = copy.toDataURL('image/png');
    }
    r.setPixelRatio(old); this.resize();
    return out;
  }
  setGame(g: Game) {
    this.g = g;
    this.world.clear(); this.walkers.clear(); this.world.add(this.walkers.group); this.shown.clear(); this.links.clear(); this.doors.clear(); this.walks = []; this.rovers = []; this.landings.forEach(l => this.drop(l)); this.landings = [];
    if (this.terrain) this.terrain.group.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); });
    this.terrain = new Terrain(g); this.world.add(this.terrain.group);
    this.hover(null); this.select(null); this.zone(null);
    const hub = g.buildings[0], x = hub ? hexX(hub) : 0, z = hub ? hexZ(hub) : 0;
    this.controls.target.set(x, this.terrain.heightAt(x, z), z);
    this.camera.position.set(x + 4, this.controls.target.y + (hub ? 17 : 34), z + (hub ? 21 : 34));
    this.storm = g.storm ? g.storm.strength : 0;
    this.sync();
  }
  flyTo(h: Hex, close = false) {
    const at = new THREE.Vector3(hexX(h), this.terrain.tileY(h.q, h.r), hexZ(h));
    this.focus = close ? null : at;           // glide there, or jump close to it
    if (close) { this.controls.target.copy(at); this.camera.position.copy(at).add(new THREE.Vector3(5, 15, 19)); this.controls.update(); }
  }
  /** Bring the buildings on screen in line with the game. */
  sync(e: Economy = economy(this.g)) {
    const g = this.g, live = new Set<number>();
    let changed = false;
    this.terrain.setFloors(this.plan());
    for (const b of g.buildings) {
      live.add(b.id);
      const sig = b.type + b.level + '/' + b.turn + '/' + b.q + ',' + b.r + (b.type === 'green' ? cropOf(b) : '') + (indoors(g, b) ? 'in' : '') + (b.path?.length || '') + (running(b) ? '' : 'new') + (b.todo > 0 ? 'w' : '');
      let s = this.shown.get(b.id);
      if (!s || s.sig !== sig) {
        if (s) this.world.remove(s.group);
        const group = new THREE.Group(), model = buildingModel(b.type, b.level, cropOf(b), indoors(g, b)), at = this.spot(b);
        model.name = 'model'; model.visible = !b.path; group.add(model);
        if (b.todo > 0) { const c = craneModel(); c.scale.setScalar(b.type === 'dome' ? 1 : 0.32 + 0.14 * Math.sqrt(TILES[b.type][b.level]) * 1.6); group.add(c); }
        group.position.set(at.x, at.y + 0.05, at.z); group.rotation.y = -b.turn * Math.PI / 3;
        model.traverse(o => { if (o.name === 'rotor') (group.userData.rotors ||= []).push(o); });
        this.world.add(group);
        s = { group, sig, why: '' }; this.shown.set(b.id, s); changed = true;
      }
      s.group.position.y = this.spot(b).y + 0.05;
      const m = s.group.getObjectByName('model')!;
      m.scale.y = running(b) ? m.scale.x : 0.12 + 0.88 * (b.down ? b.todo / b.total : 1 - b.todo / b.total);
      this.progress(s, b, !!e.sites[b.id]);
      const why = b.todo > 0 && !b.upgrading ? '' : e.run[b.id]?.why || '';
      const kind = why === 'Broken down' ? 'broken' : why === 'No power' ? 'power' : why.startsWith('Needs') ? 'crew' : why === 'Switched off' ? 'off' : why.startsWith('Short') ? 'short' : '';
      if (kind !== s.why) {
        if (s.badge) s.group.remove(s.badge);
        s.badge = undefined; s.why = kind;
        if (kind) {
          s.badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.badge(kind), depthTest: false, sizeAttenuation: false, toneMapped: false, fog: false }));
          s.badge.scale.setScalar(0.042); s.badge.position.y = topOf(b.type, b.level); s.badge.renderOrder = 5; s.group.add(s.badge);
        }
      }
    }
    this.shown.forEach((s, id) => { if (!live.has(id)) { this.world.remove(s.group); this.shown.delete(id); changed = true; } });
    if (changed) { this.terrain.clear(); this.makeLinks(); }
    this.roads(); this.goods();
    this.walkers.sync(g, e, this.terrain, this.walks, this.doors);
    const want = g.buildings.length ? Math.min(9, 1 + Math.floor(g.people / 9)) : 0;
    while (this.rovers.length < want) { const mesh = roverModel(); mesh.scale.setScalar(0.8); this.world.add(mesh); const p = this.roadPoint(); this.rovers.push({ mesh, from: p, to: p, f: 1, wait: Math.random() * 3 }); }
    while (this.rovers.length > want) this.world.remove(this.rovers.pop()!.mesh);
  }
  private pile = new THREE.InstancedMesh(new THREE.BoxGeometry(EDGE, HIGH, EDGE).translate(0, HIGH / 2, 0), new THREE.MeshStandardMaterial({ roughness: 0.55 }), 4000);
  private piled = '';
  /** Cubes in the lander's yard and the depots, and at the building sites. One is 5 units, a flat one less. */
  private count(l?: Load) { return l ? '(' + cubes(l).length + '/' + Math.round(units(l)) + ')' : ''; }
  /** Roads follow the ground, tile by tile. One still being built is paler and grows from its start. */
  private paving = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); private paved = '';
  private roads() {
    const g = this.g, list = g.buildings.filter(b => b.path), sig = list.map(b => [b.id, b.path!.length, b.todo ? Math.ceil(b.todo / b.total * 20) : 0, b.down]).join() + '|' + (list.length ? this.terrain.floors.length + JSON.stringify(this.terrain.floors.slice(-1)) : '');
    if (sig === this.paved && this.paving.parent) return;
    this.paved = sig; this.world.add(this.paving); this.paving.receiveShadow = true; this.paving.frustumCulled = false;
    const pos: number[] = [], col: number[] = [], c = new THREE.Color();
    for (const b of list) b.path!.forEach((h, i) => {
      const f = b.todo ? 1 - b.todo / b.total : 1, done = (b.down ? 1 - f : f) * b.path!.length > i, X = hexX(h), Z = hexZ(h), N = 4;
      c.set(done ? 0x8a7468 : 0xb07850); if (i % 2) c.multiplyScalar(0.96);
      const at = (k: number, r: number, s: number) => { const p = corner(h, k % 6), q = corner(h, (k + 1) % 6), x = X + ((p.x - X) * (1 - s) + (q.x - X) * s) * r * 0.985, z = Z + ((p.z - Z) * (1 - s) + (q.z - Z) * s) * r * 0.985; pos.push(x, this.terrain.groundAt(x, z) + 0.035, z); col.push(c.r, c.g, c.b); };
      for (let k = 0; k < 6; k++) for (let a = 0; a < N; a++) for (let e = 0; e <= a; e++) {
        const tri = (u: number, v: number) => at(k, u / N, u ? v / u : 0);
        tri(a, e); tri(a + 1, e + 1); tri(a + 1, e);
        if (e < a) { tri(a, e); tri(a, e + 1); tri(a + 1, e + 1); }
      }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
    this.paving.geometry.dispose(); this.paving.geometry = geo; this.paving.visible = pos.length > 0;
  }
  private goods() {
    const g = this.g, all = lying(g), kinds = Object.keys(GOODS) as (keyof typeof GOODS)[], yards = stores(g), room = yards.reduce((n, b) => n + roomIn(b), 0) || 1;
    // Only when the picture changes: a fifth of a cube is the least that shows.
    const sig = kinds.map(k => Math.round(all[k]!)).join() + '|' + g.buildings.map(b => (b.type === 'hub' || b.type === 'depot' || b.got || b.out ? [b.id, b.q, b.r, b.level, b.turn, b.todo && b.got ? cubes(b.got).length + '/' + Math.ceil(b.todo / b.total * 20) : ''].join() + this.count(b.out) : '')).join(';') + g.heaps.map(h => h.id + this.count(h.out)).join(';');
    if (sig === this.piled) return;
    this.piled = sig;
    if (!this.pile.parent) { this.pile.castShadow = this.pile.receiveShadow = true; this.pile.frustumCulled = false; }
    this.world.add(this.pile);
    let n = 0; const m = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), STEP = EDGE + 0.02;
    const put = (at: THREE.Object3D, x: number, y: number, z: number, kind: keyof typeof GOODS, full: number) => {
      if (n >= 4000) return;
      at.getWorldQuaternion(q); m.compose(at.localToWorld(p.set(x, y, z)), q, s.set(1, Math.max(0.08, full / 5), 1)); this.pile.setMatrixAt(n, m); this.pile.setColorAt(n++, c.setHex(GOODS[kind]));
    };
    /** A block of cubes, `wide` by `wide` on the ground. */
    const block = (at: THREE.Object3D, x: number, y: number, z: number, wide: number, list: { kind: keyof typeof GOODS; n: number }[]) => list.forEach((u, i) => {
      const flat = i % (wide * wide); put(at, x + (flat % wide - (wide - 1) / 2) * STEP, y + Math.floor(i / (wide * wide)) * (HIGH + 0.012), z + (Math.floor(flat / wide) - (wide - 1) / 2) * STEP, u.kind, u.n);
    });
    for (const b of yards) {
      const at = this.shown.get(b.id)?.group; if (!at) continue; at.updateWorldMatrix(true, false);
      const part = roomIn(b) / room, wide = Math.max(2, Math.ceil(Math.sqrt(roomIn(b) / 5 / 5)));
      kinds.forEach((k, i) => {
        const list = cubes({ [k]: Math.round(all[k]! * part * 5) / 5 });
        if (b.type === 'hub') { const a = Math.PI * (0.76 + i * 0.296); block(at, Math.cos(a) * 1.78, 0.06, Math.sin(a) * 1.78, 2, list); }
        else { const gap = wide * STEP + 0.12; block(at, (i % 3 - 1) * gap, 0.1, (Math.floor(i / 3) - 0.5) * gap, wide, list); }
      });
    }
    // What waits outside: beside the door of a mine or workshop, on the pad, or where a ship came down.
    const spotted = new THREE.Object3D();
    for (const o of [...g.buildings, ...g.heaps] as (Building | (Hex & { id: number; out?: Load; type?: undefined }))[]) if (o.out) {
      const list = cubes(o.out), wide = Math.max(2, Math.ceil(Math.sqrt(list.length / 2.5)));
      let x = hexX(o), z = hexZ(o) + (o.type ? 0 : 0.35);
      if (o.type && o.type !== 'pad') { const own = tilesOf(o), mid = middle(own), far = own.map(h => ({ x: hexX(h) - hexX(mid), z: hexZ(h) - hexZ(mid) })).sort((u, v) => v.z - u.z || u.x - v.x)[0]; x = hexX(mid) + far.x + 0.45; z = hexZ(mid) + far.z + 0.8; }
      spotted.position.set(x, this.terrain.groundAt(x, z) + (o.type === 'pad' ? 0.22 : 0.02), z); spotted.rotation.y = o.id % 5 * 0.3; spotted.updateWorldMatrix(false, false);
      block(spotted, 0, 0, 0, wide, list);
    }
    for (const b of g.buildings) if (b.todo > 0 && b.got) {
      const at = this.shown.get(b.id)?.group; if (!at) continue; at.updateWorldMatrix(true, false);
      // Used up while the building goes up, from the top of the pile.
      const list = cubes(b.got), left = list.slice(0, Math.ceil(list.length * b.todo / b.total)), wide = Math.max(2, Math.ceil(Math.sqrt(list.length / 4)));
      let x = -0.5, z = 0.3;
      if (b.type !== 'dome') { const own = cover(b.type, { q: 0, r: 0 }, b.level, 0), mid = middle(own), far = own.map(h => ({ x: hexX(h) - hexX(mid), z: hexZ(h) - hexZ(mid) })).sort((u, v) => Math.hypot(v.x, v.z) - Math.hypot(u.x, u.z))[0], d = Math.hypot(far.x, far.z); if (d > 0.1) { x = far.x * (d + 0.4) / d; z = far.z * (d + 0.4) / d; } else { x = -0.55; z = 0.2; } }
      block(at, x, 0.05, z, wide, left);
    }
    this.pile.count = n; this.pile.instanceMatrix.needsUpdate = true; if (this.pile.instanceColor) this.pile.instanceColor.needsUpdate = true;
  }
  /** The bar over a building site: how far it is, and whether anyone is working on it. */
  private progress(s: Shown, b: Building, busy: boolean) {
    if (b.todo <= 0) { if (s.bar) { s.group.remove(...s.bar); s.bar = undefined; } return; }
    const W = 0.062, H = 0.0085, EDGE = 0.0025, m = materials(this.g, b), done = Math.max(0.001, m.ready ? 1 - b.todo / b.total : m.here / m.all);
    // Orange while materials come in, then blue. Three plain rectangles of a fixed size on the screen, just below where a warning sign goes.
    s.bar ||= [0xffffff, 0x10222b, 0x6db9ee].map((color, i) => {
      const x = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false, sizeAttenuation: false, toneMapped: false, fog: false }));
      x.position.y = topOf(b.type, b.level); x.renderOrder = 6 + i; s.group.add(x); return x;
    });
    const drop = 0.03, put = (x: THREE.Sprite, w: number, h: number) => { x.scale.set(w, h, 1); x.center.set((W / 2 + (w > W ? EDGE / 2 : 0)) / w, 0.5 + drop / h); };
    put(s.bar[0], W + EDGE, H + EDGE); put(s.bar[1], W, H); put(s.bar[2], W * done, H);
    s.bar[2].material.color.set(!m.ready ? 0xf0a63c : busy ? 0x6db9ee : 0x8d9aa1); s.bar[0].material.color.set(busy ? 0xffffff : 0xb5bec2);
  }
  /** Where a building stands: in the middle of its tiles, on level ground. */
  private spot(b: Hex & { type: BuildingId; level: number; turn: number }): THREE.Vector3 {
    const cells = b.type === 'dome' ? [b] : (b as Building).path || cover(b.type, b, b.level, b.turn), m = middle(cells), x = hexX(m), z = hexZ(m), roof = domeOver(this.g, b.q, b.r);
    if (b.type === 'dome' || roof) { const d = roof || b; return new THREE.Vector3(x, this.terrain.floorAt(d, domeR(d.level)), z); }
    return new THREE.Vector3(x, this.terrain.levelOf(cells), z);
  }
  private walks: { a: Building; b: Building; from: THREE.Vector3; to: THREE.Vector3 }[] = [];
  private doors = new Map<number, number>();   // where each dome's airlock faces
  /** Work out the passages between domes and where the airlocks go, and the level ground all that needs. */
  private plan(): Floor[] {
    const g = this.g, domes = g.buildings.filter(b => b.type === 'dome'), up = domes.filter(running), outer = g.buildings.filter(b => b.type !== 'dome' && !b.path && !indoors(g, b)), out = outer.flatMap(tilesOf);
    const at = (h: Hex) => new THREE.Vector3(hexX(h), 0, hexZ(h)), floors: Floor[] = domes.map(b => ({ x: hexX(b), z: hexZ(b), r: domeR(b.level), y: this.terrain.floorAt(b, domeR(b.level)), dome: true }));
    for (const b of outer) { const cells = tilesOf(b), m = middle(cells); floors.push({ x: hexX(m), z: hexZ(m), r: 1 + Math.max(...cells.map(h => at(h).distanceTo(at(m)))), y: this.terrain.levelOf(cells), cells }); }
    const yOf = (b: Building) => floors[domes.indexOf(b)].y;
    // The shortest passages that join as many domes as can be joined, where nothing stands in the way.
    const pairs = up.flatMap((a, i) => up.slice(i + 1).map(b => ({ a, b, gap: at(a).distanceTo(at(b)) - domeR(a.level) - domeR(b.level) }))).filter(p => p.gap < 12).sort((p, q) => p.gap - q.gap);
    const group = new Map(up.map(b => [b, b.id]));
    this.walks = [];
    for (const { a, b } of pairs) {
      if (group.get(a) === group.get(b)) continue;
      const A = at(a), B = at(b), u = B.clone().sub(A).normalize(), turned = (k: number, s: number) => u.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), k * Math.PI / 15).multiplyScalar(s);
      const near = out.filter(x => far(at(x), A, B) < 14).map(at), other = domes.filter(x => x !== a && x !== b);
      let from!: THREE.Vector3, to!: THREE.Vector3, best = 16;
      // Not always from middle to middle: it may leave the walls at a slant to get past what is outside.
      for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
        const n = turned(i, 1), m = turned(j, -1), p = A.clone().addScaledVector(n, domeR(a.level)), q = B.clone().addScaledVector(m, domeR(b.level)), l = p.distanceTo(q), way = q.clone().sub(p).normalize();
        if (l >= best || way.dot(n) < 0.55 || -way.dot(m) < 0.55 || near.some(x => far(x, p, q) < 1.65) || other.some(x => far(at(x), p, q) < domeR(x.level) + 0.8)) continue;
        best = l; from = p; to = q;
      }
      if (!from) continue;
      from.y = yOf(a); to.y = yOf(b); this.walks.push({ a, b, from, to });
      const old = group.get(b); for (const [k, v] of group) if (v === old) group.set(k, group.get(a)!);
    }
    // Each airlock looks toward the lander, or as near to that as there is room. It stays put while it can.
    for (const b of up) {
      const c = at(b), hub = at(g.buildings[0]), home = Math.atan2(hub.z - c.z, hub.x - c.x), R = domeR(b.level);
      const room = (a: number) => {
        const p = c.clone().add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(R + 1));
        return Math.min(...out.map(x => p.distanceTo(at(x)) - 2.1), ...domes.filter(x => x !== b).map(x => p.distanceTo(at(x)) - domeR(x.level) - 1.5), ...this.walks.map(w => far(p, w.from, w.to) - 1.5), 9);
      };
      let turn = this.doors.get(b.id);
      if (turn === undefined || room(turn) < 0) {
        const all = Array.from({ length: 48 }, (_, i) => home + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 24);
        turn = all.find(a => room(a) >= 0) ?? all.sort((p, q) => room(q) - room(p))[0];
        this.doors.set(b.id, turn);
      }
      floors.push({ x: c.x + Math.cos(turn) * (R + 1), z: c.z + Math.sin(turn) * (R + 1), r: 1.2, y: yOf(b) });
    }
    return floors;
  }
  private makeLinks() {
    this.links.clear();
    const done = this.g.buildings.filter(running);
    for (const w of this.walks) {
      const m = passageModel(w.from.distanceTo(w.to));
      m.position.copy(w.from).add(w.to).multiplyScalar(0.5); m.position.y += 0.08;
      m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), w.to.clone().sub(w.from).normalize());
      this.links.add(m);
    }
    for (const b of done) if (b.type === 'dome') {
      const m = airlockModel(), a = this.doors.get(b.id) || 0, R = domeR(b.level), p = this.spot(b);
      m.position.set(p.x + Math.cos(a) * R, p.y + 0.05, p.z + Math.sin(a) * R); m.rotation.y = -a; m.scale.setScalar(0.8); this.links.add(m);
    }
    // Tubes join neighbours, across the pair of tiles nearest to both middles.
    const geo = new THREE.CylinderGeometry(0.09, 0.09, 1, 10), at = (h: Hex) => new THREE.Vector3(hexX(h), 0, hexZ(h)), { wall } = layout(this.g);
    const best = new Map<string, { p: Hex; q: Hex; d: number }>();
    for (const a of done) if (a.type !== 'dome' && a.type !== 'solar' && !indoors(this.g, a)) for (const t of tilesOf(a)) for (const n of neighbours(t)) {
      const b = buildingAt(this.g, n.q, n.r);
      if (!b || b === a || !running(b) || b.type === 'solar') continue;
      const id = Math.min(a.id, b.id) + '-' + Math.max(a.id, b.id), d = at(t).distanceTo(this.spot(a).setY(0)) + at(n).distanceTo(this.spot(b).setY(0));
      if (!best.has(id) || best.get(id)!.d > d + 0.01) best.set(id, { p: t, q: n, d });
    }
    // One to the dome for whatever stands along its wall.
    for (const a of done) if (a.type !== 'dome' && a.type !== 'solar' && !indoors(this.g, a)) for (const dome of done) if (dome.type === 'dome') {
      const near = tilesOf(a).filter(t => neighbours(t).some(n => wall.has(key(n.q, n.r)))).map(t => ({ t, d: at(t).distanceTo(at(dome)) })).filter(x => x.d < domeR(dome.level) + 2.4).sort((x, y) => x.d - y.d)[0];
      if (near) best.set(a.id + '-' + dome.id, { p: near.t, q: dome, d: -domeR(dome.level) });
    }
    for (const { p: a, q: b, d } of best.values()) {
      const p = at(a), q = at(b), u = q.clone().sub(p).normalize();
      p.addScaledVector(u, 0.45); if (d < 0) q.addScaledVector(u, d); else q.addScaledVector(u, -0.45);
      p.y = this.terrain.groundAt(p.x, p.z) + 0.16; q.y = this.terrain.groundAt(q.x, q.z) + 0.16;
      const m = new THREE.Mesh(geo, MAT.hull);
      m.position.copy(p).add(q).multiplyScalar(0.5); m.scale.y = p.distanceTo(q);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
      m.castShadow = m.receiveShadow = true; this.links.add(m);
    }
  }
  private badge(kind: string): THREE.Texture {
    if (this.badges[kind]) return this.badges[kind];
    const c = document.createElement('canvas'); c.width = c.height = 96;
    const x = c.getContext('2d')!;
    x.fillStyle = kind === 'broken' ? '#d8402f' : kind === 'off' ? '#5b6b74' : '#e59a2c';
    x.beginPath(); x.arc(48, 48, 42, 0, 7); x.fill(); x.lineWidth = 5; x.strokeStyle = '#fff'; x.stroke();
    x.fillStyle = x.strokeStyle = '#fff'; x.lineWidth = 9; x.lineCap = 'round';
    x.beginPath();
    if (kind === 'power') { x.moveTo(54, 18); x.lineTo(30, 54); x.lineTo(46, 54); x.lineTo(41, 78); x.lineTo(66, 42); x.lineTo(50, 42); x.fill(); }
    else if (kind === 'crew') { x.arc(48, 34, 12, 0, 7); x.fill(); x.beginPath(); x.arc(48, 72, 21, Math.PI, 0); x.fill(); }
    else if (kind === 'off') { x.arc(48, 50, 20, -0.9, 4.04); x.stroke(); x.beginPath(); x.moveTo(48, 22); x.lineTo(48, 46); x.stroke(); }
    else if (kind === 'short') { x.moveTo(48, 20); x.quadraticCurveTo(76, 54, 48, 74); x.quadraticCurveTo(20, 54, 48, 20); x.fill(); }
    else { x.moveTo(48, 22); x.lineTo(48, 52); x.stroke(); x.beginPath(); x.arc(48, 70, 6, 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return (this.badges[kind] = t);
  }
  pick(px: number, py: number): Tile | null {
    this.ray.setFromCamera(new THREE.Vector2(px / window.innerWidth * 2 - 1, 1 - py / window.innerHeight * 2), this.camera);
    return this.terrain.pick(this.ray.ray);
  }
  private over(m: THREE.Mesh, tiles: Hex[] | null, a: number, b: number) {
    m.visible = !!tiles?.length;
    if (tiles?.length) { m.geometry.dispose(); m.geometry = this.terrain.overlay(tiles, a, b); }
  }
  /** Show where the mouse is; with a building in hand, what it would cover and how it would look. */
  hover(t: Hex | null, ghost: BuildingId | null = null, ok = true, size = 2, turn = 0, path?: Hex[]) {
    const inside = !!t && !!domeOver(this.g, t.q, t.r), kind = ghost && ghost + size + inside;
    this.over(this.hoverMesh, t && (path?.length ? path : ghost ? cover(ghost, t, size, turn).filter(h => this.g.tiles[key(h.q, h.r)]) : [t]), 0.8, 0.96);
    (this.hoverMesh.material as THREE.MeshBasicMaterial).color.set(ghost && !ok ? 0xff5a40 : 0xffffff);
    if (this.ghost && (!t || !ghost || this.ghostType !== kind || !ok)) { this.scene.remove(this.ghost); this.ghost = null; }
    if (t && ghost && ok && ghost !== 'road') {
      if (!this.ghost) { this.ghost = buildingModel(ghost, size, 'potato', inside); this.ghostType = kind || ''; this.ghost.traverse(o => { o.castShadow = false; }); this.scene.add(this.ghost); }
      this.ghost.position.copy(this.spot({ q: t.q, r: t.r, type: ghost, level: size, turn })); this.ghost.position.y += 0.05; this.ghost.rotation.y = -turn * Math.PI / 3;
    }
  }
  /** Mark a tile, or all of the building on it. */
  select(t: Hex | null) { const b = t && buildingAt(this.g, t.q, t.r); this.over(this.selectMesh, t && (b && b.type !== 'dome' ? tilesOf(b) : [t]), 0.84, 1); }
  zone(tiles: Hex[] | null) {
    this.over(this.zoneMesh, tiles, 0.04, 0.9);
    // Pale green is lost on the lawn of a dome.
    const lawn = !!tiles?.some(t => domeOver(this.g, t.q, t.r)), m = this.zoneMesh.material as THREE.MeshBasicMaterial;
    m.color.set(lawn ? 0xfff2b0 : 0x7fe0ff); m.opacity = lawn ? 0.6 : 0.3;
    this.terrain.setGrid(!!tiles);
  }

  /** Play a ship coming down on the pad, or on open ground by the lander. */
  land(id?: number) {
    const g = this.g, pad = g.buildings.find(b => b.id === id && b.type === 'pad'), at: Hex = pad ? middle(tilesOf(pad)) : g.heaps.find(h => h.id === id) || g.buildings[0];
    const mesh = shipModel(); mesh.scale.setScalar(0.85);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 2.6, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    flame.rotation.x = Math.PI; flame.position.y = -1.1; mesh.add(flame);
    const light = new THREE.PointLight(0xffa050, 0, 26); mesh.add(light);
    this.scene.add(mesh);
    const l = { mesh, flame, light, x: hexX(at), y: this.terrain.groundAt(hexX(at), hexZ(at)) + (pad ? 0.2 : 0), z: hexZ(at), t: -this.landings.length * 1.6 };
    mesh.position.set(l.x, 90, l.z);
    this.landings.push(l);
    if (this.landings.length === 1) { this.flyTo(at); this.onLand('start'); }
  }
  private drop(l: Landing) { this.scene.remove(l.mesh); l.flame.geometry.dispose(); }
  private roadPoint(near?: THREE.Vector3): THREE.Vector3 {
    // Rovers drive along the edges of tiles, never through a building or a dome, and stay near the colony.
    const { at, reach } = layout(this.g), rounds = this.terrain.floors.filter(f => !f.cells);
    const open = (c: { x: number; z: number }) => rounds.every(f => Math.hypot(c.x - f.x, c.z - f.z) > f.r + 0.2);
    const way = (a: { x: number; z: number }, b: { x: number; z: number }) => {
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, nx = (b.z - a.z) * 0.3, nz = (a.x - b.x) * 0.3, p = hexOf(x + nx, z + nz), q = hexOf(x - nx, z - nz), one = at.get(key(p.q, p.r));
      return reach.has(key(p.q, p.r)) && reach.has(key(q.q, q.r)) && !(one && one.type !== 'road' && one === at.get(key(q.q, q.r)));
    };
    if (near) {
      const h = hexOf(near.x, near.z), spots = around(h, 1).flatMap(t => [0, 1, 2, 3, 4, 5].map(i => corner(t, i))).filter(c => { const d = Math.hypot(c.x - near.x, c.z - near.z); return d > 0.1 && d < S * 1.05 && open(c) && way(near, c) && !this.walks.some(w => cross(near, c, w.from, w.to)); });
      if (spots.length) { const p = spots[Math.floor(Math.random() * spots.length)]; return new THREE.Vector3(p.x, 0, p.z); }
    }
    const some = tilesOf(this.g.buildings[0]), p = corner(some[1 + Math.floor(Math.random() * 6)], Math.floor(Math.random() * 6));
    return new THREE.Vector3(p.x, 0, p.z);
  }
  private moveRovers(dt: number) {
    this.shown.forEach((s, id) => {
      const rotors = s.group.userData.rotors as THREE.Object3D[] | undefined, b = rotors && this.g.buildings.find(x => x.id === id);
      if (b && running(b) && b.on && !b.broken) for (const r of rotors!) r.rotation.z -= dt * (1.4 + this.storm * 5);
    });
    for (const r of this.rovers) {
      if (r.wait > 0) { r.wait -= dt; if (r.mesh.position.lengthSq() > 0) continue; }
      r.f += dt * 0.8;
      if (r.f >= 1) { r.from = r.to; r.to = this.roadPoint(r.from); r.f = 0; if (Math.random() < 0.12) r.wait = 1 + Math.random() * 4; if (r.from.distanceTo(r.to) > S * 1.1) r.from = r.to.clone(); }
      const x = mix(r.from.x, r.to.x, r.f), z = mix(r.from.z, r.to.z, r.f);
      r.mesh.position.set(x, this.terrain.groundAt(x, z) + 0.02, z);
      const want = Math.atan2(-(r.to.z - r.from.z), r.to.x - r.from.x);
      let turn = want - r.mesh.rotation.y; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      r.mesh.rotation.y += turn * Math.min(1, dt * 6);
    }
  }
  private moveShips(dt: number) {
    for (const l of [...this.landings]) {
      const before = l.t; l.t += dt;
      let h = 0, burn = 0;
      if (l.t < LAND) { const f = 1 - Math.max(0, l.t) / LAND; h = 75 * f * f; burn = 1; }
      else if (l.t < LAND + STAY) h = 0;
      else { const f = (l.t - LAND - STAY) / RISE; h = 90 * f * f * f + 6 * f * f; burn = 1; }
      if (before < LAND && l.t >= LAND) this.onLand('down');
      l.mesh.position.set(l.x, l.y + h, l.z);
      l.flame.visible = burn > 0; l.flame.scale.set(1, 0.8 + Math.random() * 0.4, 1); l.light.intensity = burn * (h < 15 ? 160 : 40);
      if (l.t > LAND + STAY + RISE) { this.drop(l); this.landings.splice(this.landings.indexOf(l), 1); }
    }
  }
  render() {
    const dt = Math.min(0.1, this.clock.getDelta());
    const go = dt * this.pace;           // the map moves with the game's clock
    this.time += go;
    this.storm += ((this.g.storm ? this.g.storm.strength : 0) - this.storm) * Math.min(1, dt * 0.8);
    if (this.focus) { const d = this.focus.clone().sub(this.controls.target).multiplyScalar(Math.min(1, dt * 3)); this.controls.target.add(d); this.camera.position.add(d); if (d.length() < 0.004) this.focus = null; }
    if (this.touring) { const o = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.035); this.camera.position.copy(this.controls.target).add(o); }
    const t = this.controls.target, far = this.g.radius * 1.9; t.x = clamp(t.x, -far, far); t.z = clamp(t.z, -far, far);
    this.controls.update();
    const floor = this.terrain.heightAt(this.camera.position.x, this.camera.position.z) + 1.2;
    if (this.camera.position.y < floor) this.camera.position.y = floor;
    this.moveRovers(go); this.walkers.step(go, this.time); this.moveShips(go); this.light(go, dt);
    this.renderer.render(this.scene, this.camera);
  }
  /** Where the day stands, 0..1; 0.25 is noon. For tests and photos. */
  setDay(f: number) { this.time = f * DAY; }
  /** The hour on Mars, for the sun to follow; null keeps it at mid-morning, when days fly by; undefined lets days pass by themselves. */
  hour: number | null | undefined; private sunAt = 0.12;
  private light(dt: number, real: number) {
    // Two thirds of the cycle is day.
    let f = (this.time / DAY) % 1;
    if (this.hour !== undefined) {
      const h = this.hour, goal = h === null ? 0.2 : h >= 6 && h < 18 ? (h - 6) / 12 * 0.67 : 0.67 + (h - 18 + 24) % 24 / 12 * 0.33, off = (goal - this.sunAt + 1.5) % 1 - 0.5;
      this.sunAt = (this.sunAt + off * Math.min(1, real * 2) + 1) % 1; f = this.sunAt;
    } else this.sunAt = f;
    if (!this.daylight) f = 0.16;
    const a = f < 0.67 ? f / 0.67 * Math.PI : Math.PI + (f - 0.67) / 0.33 * Math.PI;
    const dir = new THREE.Vector3(Math.cos(a) * 0.95, Math.sin(a) * 0.85, 0.42).normalize();
    const up = dir.y, day = clamp((up + 0.06) / 0.35), dusk = clamp(1 - Math.abs(up - 0.04) / 0.3), st = this.storm;
    const top = new THREE.Color(0x03050d).lerp(new THREE.Color(0x9a6c4e), day), low = new THREE.Color(0x141420).lerp(new THREE.Color(0xdda678), day);
    low.lerp(new THREE.Color(0x7d6a72), dusk * 0.45); top.lerp(new THREE.Color(0xa85c30).multiplyScalar(0.15 + 0.85 * day), st * 0.9); low.lerp(new THREE.Color(0xb8652f).multiplyScalar(0.12 + 0.88 * day), st);
    const u = (this.dome.material as THREE.ShaderMaterial).uniforms;
    u.sunDir.value.copy(dir); u.top.value.copy(top); u.low.value.copy(low); u.glow.value = (0.25 + 1.1 * dusk) * clamp((up + 0.25) * 5) * (1 - st * 0.8);
    this.dome.position.copy(this.camera.position); this.stars.position.copy(this.camera.position);
    (this.stars.material as THREE.PointsMaterial).opacity = (1 - day) * 0.9 * (1 - st);
    const fog = this.scene.fog as THREE.FogExp2; fog.color.copy(low); fog.density = 0.0065 + 0.03 * st;
    // By night the same light stands in for a faint sky glow from above.
    const night = up < 0.02, k = clamp((up - 0.02) * 6);
    this.sun.color.set(night ? 0x8fb0e8 : 0xffe2bf).lerp(new THREE.Color(0xffb98a), night ? 0 : dusk * 0.6);
    this.sun.intensity = night ? 1.15 * clamp((0.02 - up) * 6) : 3.6 * k * (1 - st * 0.75);
    this.sun.position.copy(night ? new THREE.Vector3(-0.4, 0.85, 0.35).normalize() : dir).multiplyScalar(80).add(this.controls.target);
    this.sun.target.position.copy(this.controls.target);
    this.sky.intensity = mix(0.95, 1.25, day) + st * 0.35; this.sky.color.set(0x5a6fa0).lerp(new THREE.Color(0xffd2ae), day);
    const lamp = 1 - clamp(up * 4) + st * 0.6;
    MAT.glow.emissiveIntensity = 0.45 + lamp * 1.7; MAT.cool.emissiveIntensity = 0.7 + lamp * 1.2;
    MAT.glass.emissive.set(0x78a860); MAT.glass.emissiveIntensity = lamp * 0.35;
    this.renderer.toneMappingExposure = 0.95 + (1 - day) * 0.35;
    const dm = this.dust.material as THREE.PointsMaterial; dm.opacity = 0.05 + st * 0.85; dm.size = 0.05 + st * 0.09; dm.color.copy(low).multiply(new THREE.Color(0x8a5a3c)).multiplyScalar(0.3);   // darker than the sky, or it looks like snow
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute, v = (0.8 + st * 22) * dt;
    this.dust.position.set(this.controls.target.x, this.controls.target.y - 1, this.controls.target.z);
    for (let i = 0; i < p.count; i++) { let x = p.getX(i) + v * (0.7 + (i % 7) * 0.09); if (x > 40) x -= 80; p.setX(i, x); }
    p.needsUpdate = true;
  }
}
function blob(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d')!, g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, '#fff'); g.addColorStop(0.5, '#fffd'); g.addColorStop(1, '#fff0'); x.fillStyle = g; x.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
