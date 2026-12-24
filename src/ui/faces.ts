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

// A small portrait for everyone in the colony. It follows from who they are, so
// it never changes, and skin and shirt match the figure walking about on Mars.
import { Person } from '../sim/people';
import { SHIRT, skinOf } from '../gfx/looks';

const HAIR = ['#1d1815', '#2f211a', '#4b3020', '#6e4526', '#a0652f', '#c99a55', '#8d8a86', '#7c3521'];
const EYES = ['#2c1f18', '#3d2a1c', '#4a5a36', '#38556b'], BACK = ['#2f5563', '#6b3f30', '#4a4a6b', '#3f5f49', '#6b5a35', '#5b3d59'];
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
/** `f` below 1 is darker, above 1 lighter. */
const shade = (n: number, f: number) => hex([16, 8, 0].reduce((s, k) => s + (Math.min(255, Math.round((n >> k & 255) * f)) << k), 0));
/** Hair behind the head, then in front of it. The face is an oval from 14 to 34, chin at 35. */
const STYLES: [string, string][] = [
  ['', '<path d="M13 21c-1-9 4-14 11-14s12 5 11 14l-2-5c-5 0-9-1-12-3-1 2-4 3-6 4z"/>'],                                  // short, parted
  ['', '<path d="M13.500 19c0-8 4-11 10.500-11s10.500 3 10.500 11c-1-3-3-5-4-5.500-4 .6-9 .6-13 0-1 .5-3 2.500-4 5.500z"/>'],            // cropped
  ['<path d="M11 36c-2-20 3-29 13-29s15 9 13 29c-4 2-22 2-26 0z"/>', '<path d="M13 21c1-9 5-12 11-12s10 3 11 12c-3-2-6-5-8-8-3 4-9 7-14 8z"/>'],                          // long
  ['<circle cx="24" cy="6.500" r="5"/>', '<path d="M13 20c0-8 4-12 11-12s11 4 11 12c-2-4-6-6-11-6s-9 2-11 6z"/>'],                // tied up
  ['', '<path d="M11 15a4 4 0 1 1 8 0a4 4 0 1 1 -8 0zM14.5 10.5a4.5 4.5 0 1 1 9 0a4.5 4.5 0 1 1 -9 0zM20.5 9a4.5 4.5 0 1 1 9 0a4.5 4.5 0 1 1 -9 0zM26.3 11.5a4.2 4.2 0 1 1 8.4 0a4.2 4.2 0 1 1 -8.4 0zM29.9 16a3.6 3.6 0 1 1 7.2 0a3.6 3.6 0 1 1 -7.2 0zM15 15l4-3h11l3 4-4-1H18z"/>'],   // curls
  ['<circle cx="24" cy="18" r="15"/>', '<path d="M12.500 20c0-9 5-12 11.500-12s11.500 3 11.500 12c-3-4-7-5.500-11.500-5.500s-8.500 1.500-11.500 5.500z"/>'],  // full and round
  ['<path d="M11.500 29c-1-16 4-22 12.500-22s13.500 6 12.500 22c-3 2-22 2-25 0z"/>', '<path d="M13 20c0-8 4-11 11-11s11 3 11 11v-1c-3-2-5-3-6-3H19c-2 0-4 1-6 4z"/>'],     // a bob
  ['', '<path d="M13 22c-.5-4 0-7 1.500-9 .5 3 .5 6-.5 9zM35 22c.5-4 0-7-1.500-9-.5 3-.5 6 .5 9z"/>'],                       // hardly any
];
/** Spread out, so that people with ids next to each other do not look alike. */
const roll = (id: number, k: number, n: number) => { let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b); h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) % n; };

export function face(p: Person): string {
  const skin = skinOf(p.id), hair = HAIR[p.born ? roll(p.id, 1, 6) : roll(p.id, 1, HAIR.length)], [behind, front] = STYLES[roll(p.id, 2, p.born ? 7 : 8)], shirt = SHIRT[p.skill || 'child'], line = shade(skin, 0.38);
  const smile = ['M20 29.500q4 3.500 8 0', 'M20.500 30q3.500 2 7 0', 'M19.500 29q4.500 5 9 0z'][roll(p.id, 3, 3)], brow = roll(p.id, 4, 3), glasses = !p.born && roll(p.id, 5, 4) === 0;
  const helmet = '<path d="M12.500 16c0-8 5-11.500 11.500-11.500s11.500 3.500 11.500 11.500z"/><path d="M10 15q14-2.500 28 0v2.300q-14-2-28 0z"/>', hat = p.skill === 'builder', top = hat ? helmet : front, colour = hat ? '#f4c430' : hair;
  // Every layer is drawn flat and then lit: the same shape again, filled with light and shadow.
  const lit = (shape: string, fill: string, light: string) => `<g fill="${fill}">${shape}</g><g fill="url(#${light})">${shape}</g>`;
  const oval = '<path d="M14 20c0-8 4-11 10-11s10 3 10 11c0 9-4 15-10 15s-10-6-10-15z"/>', body = '<path d="M6 49c0-9 7-12 13-12.500q5 4 10 0c6 .5 13 3.500 13 12.500z"/>', eye = EYES[roll(p.id, 6, EYES.length)];
  const eyes = [20, 28].map(x => `<ellipse cx="${x}" cy="22.500" rx="2.300" ry="1.600" fill="#f7f3ee"/><circle cx="${x}" cy="22.500" r="1.450" fill="${eye}"/><circle cx="${x}" cy="22.500" r=".7" fill="#0d0b0a"/><circle cx="${x - 0.5}" cy="21.900" r=".5" fill="#fff"/><path d="M${x - 2.4} 22q2.400-2.300 4.800 0" fill="none" stroke="${line}" stroke-width=".9" stroke-linecap="round"/>`).join('');
  const head = `${hat ? '' : `<g fill="${hair}">${behind}</g><g fill="rgba(0,0,0,.3)">${behind}</g>`}<path d="M20 31h8v8h-8z" fill="${shade(skin, 0.68)}"/>${lit(body, hex(shirt), 'lit-body')}<path d="M19 36.500q5 4 10 0l1.500 1q-6.500 6-13 0z" fill="${shade(shirt, 0.68)}"/>
    ${lit('<ellipse cx="14" cy="23" rx="2" ry="2.700"/><ellipse cx="34" cy="23" rx="2" ry="2.700"/>', shade(skin, 0.88), 'lit-head')}${lit(oval, hex(skin), 'lit-head')}
    <g clip-path="url(#lit-oval)"><g transform="translate(.7 1.700)" fill="${shade(skin, 0.5)}" opacity=".4">${top}</g><circle cx="17.500" cy="27" r="2.600" fill="#e0523c" opacity=".13"/><circle cx="30.500" cy="27" r="2.600" fill="#e0523c" opacity=".13"/></g>
    ${eyes}<path d="M24.300 21.500c.3 2 1.900 3.700 1.500 4.900-.3.900-2.600.9-3.300.3 1.300.1 1.900-.6 1.800-5.200z" fill="${shade(skin, 0.62)}" opacity=".6"/><ellipse cx="23.600" cy="25.200" rx=".9" ry=".8" fill="#fff" opacity=".28"/>
    <g fill="none" stroke-linecap="round"><path d="M17.700 ${19.5 - brow * 0.4}q2.200-1.300 4.300 0M26 ${19.5 - brow * 0.4}q2.200-1.300 4.300 0" stroke="${line}" stroke-width="1.300"/><path d="${smile}" stroke="${shade(skin, 0.48)}" stroke-width="${smile.endsWith('z') ? '.6" fill="#fff' : '1.100'}"/><path d="M22.300 32.600q1.700.7 3.400 0" stroke="${shade(skin, 0.7)}" stroke-width=".8" opacity=".7"/></g>
    ${glasses ? '<g fill="rgba(255,255,255,.14)" stroke="#20262b" stroke-width="1"><circle cx="20" cy="22.500" r="3.500"/><circle cx="28" cy="22.500" r="3.500"/><path d="M23.500 22h1M16.500 22l-2.300-.6M31.500 22l2.300-.6"/></g><path d="M18 21.300l1.500-1.300M26 21.300l1.500-1.300" stroke="#fff" stroke-width=".9" opacity=".7"/>' : ''}${lit(top, colour, 'lit-top')}${hat ? '<path d="M22 5h4v9.500h-4z" fill="#fff" opacity=".22"/><path d="M10 17.300q14-2 28 0" fill="none" stroke="#8a6508" stroke-width=".7"/>' : ''}`;
  return `<svg class="face" viewBox="0 0 48 48" aria-hidden="true"><path d="M0 0h48v48H0z" fill="${BACK[roll(p.id, 7, BACK.length)]}"/><path d="M0 0h48v48H0z" fill="url(#lit-back)"/>${p.born ? `<g transform="translate(5 9) scale(.79)">${head}</g>` : head}</svg>`;
}
/** Light from the upper left, shared by all portraits. */
const light = (id: string, x: number, y: number, r: number, stops: [number, string, number][]) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${r}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  ${light('lit-head', 20, 17, 19, [[0, '#fff', 0.34], [0.38, '#fff', 0.04], [0.6, '#30100a', 0.08], [1, '#30100a', 0.55]])}${light('lit-top', 19, 9, 20, [[0, '#fff', 0.42], [0.28, '#fff', 0.1], [0.5, '#000', 0.08], [1, '#000', 0.5]])}
  ${light('lit-body', 17, 39, 27, [[0, '#fff', 0.3], [0.35, '#000', 0.02], [1, '#000', 0.6]])}${light('lit-back', 16, 14, 38, [[0, '#fff', 0.22], [0.5, '#000', 0.05], [1, '#000', 0.5]])}
  <clipPath id="lit-oval"><path d="M14 20c0-8 4-11 10-11s10 3 10 11c0 9-4 15-10 15s-10-6-10-15z"/></clipPath></defs></svg>`);
