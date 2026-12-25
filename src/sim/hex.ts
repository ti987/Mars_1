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

// Axial hex coordinates (q, r), pointy side up.
export interface Hex { q: number; r: number }
export const DIRS: Hex[] = [
  { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
];
export const key = (q: number, r: number) => q + ',' + r;
/** On the map: a tile's middle to its corner, and from one tile's middle to the next. */
export const S = 1, TILE = S * Math.sqrt(3);
export const hexX = (h: Hex) => TILE * (h.q + h.r / 2);
export const hexZ = (h: Hex) => S * 1.5 * h.r;
export const hexOf = (x: number, z: number): Hex => { const r = (2 / 3) * z / S; return roundHex(x / TILE - r / 2, r); };
export const corner = (h: Hex, i: number, k = 1) => {
  const a = Math.PI / 3 * i + Math.PI / 6;
  return { x: hexX(h) + Math.cos(a) * S * k, z: hexZ(h) + Math.sin(a) * S * k };
};
/** The same for each of the three tiles that share a corner. */
export const cornerId = (c: { x: number; z: number }) => Math.round(c.x * 20) + ',' + Math.round(c.z * 20);
export function dist(a: Hex, b: Hex): number {
  const dq = a.q - b.q, dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}
export const neighbours = (h: Hex): Hex[] => DIRS.map(d => ({ q: h.q + d.q, r: h.r + d.r }));
const discs: Hex[][] = [];
/** Every tile up to n steps away, this one first. */
export function around(h: Hex, n: number): Hex[] {
  if (!discs[n]) {
    const out: Hex[] = [], o = { q: 0, r: 0 };
    for (let q = -n; q <= n; q++) for (let r = Math.max(-n, -q - n); r <= Math.min(n, -q + n); r++) out.push({ q, r });
    discs[n] = out.sort((a, b) => dist(a, o) - dist(b, o));
  }
  return discs[n].map(d => ({ q: h.q + d.q, r: h.r + d.r }));
}
/** Straight-line distance between tiles, in steps. */
export const apart = (a: Hex, b: Hex) => Math.sqrt((a.q - b.q) ** 2 + (a.q - b.q) * (a.r - b.r) + (a.r - b.r) ** 2);
/** Every tile whose middle is within n steps in a straight line: a round patch. */
export const within = (h: Hex, n: number): Hex[] => around(h, Math.ceil(n * 1.16)).filter(o => apart(o, h) <= n + 1e-9);

/** Buildings take their tiles from this list, in order, so a bigger one always covers a smaller one. */
const SHAPE: Hex[] = [[0, 0], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [2, -1], [2, 0], [1, 1]].map(([q, r]) => ({ q, r }));
/** The tiles of a building of n tiles, turned by sixths of a circle. */
export const footprint = (at: Hex, n: number, turn = 0): Hex[] => SHAPE.slice(0, n).map(({ q, r }) => {
  for (let i = turn % 6; i > 0; i--) [q, r] = [-r, q + r];
  return { q: at.q + q, r: at.r + r };
});
/** The middle of some tiles; it can lie between tiles. */
export const middle = (list: Hex[]): Hex => ({ q: list.reduce((n, h) => n + h.q, 0) / list.length, r: list.reduce((n, h) => n + h.r, 0) / list.length });
export function roundHex(qf: number, rf: number): Hex {
  const sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return { q: q + 0, r: r + 0 };
}
/** The cheapest way from any of these places to a goal. Steps cost small whole numbers. The way leaves out where it starts. */
export function cheapest<T>(from: T[], id: (t: T) => string, next: (t: T) => [T, number][], goal: (t: T) => boolean): { way: T[]; cost: number } | null {
  const best = new Map<string, number>(), back = new Map<string, T>(), rings: T[][] = [from.slice()];
  for (const t of from) best.set(id(t), 0);
  for (let cost = 0; cost < rings.length; cost++) for (const t of rings[cost] || []) {
    const k = id(t); if (best.get(k)! < cost) continue;
    if (goal(t)) { const way: T[] = []; for (let x: T | undefined = t; x !== undefined && back.has(id(x)); x = back.get(id(x))) way.unshift(x); return { way, cost }; }
    for (const [o, n] of next(t)) { const i = id(o), c = cost + n; if (c < (best.get(i) ?? Infinity)) { best.set(i, c); back.set(i, t); (rings[c] ||= []).push(o); } }
  }
  return null;
}
