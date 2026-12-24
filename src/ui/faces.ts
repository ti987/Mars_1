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
  ['', '<g><circle cx="15" cy="15" r="4"/><circle cx="19" cy="10.500" r="4.500"/><circle cx="25" cy="9" r="4.500"/><circle cx="30.500" cy="11.500" r="4.200"/><circle cx="33.500" cy="16" r="3.600"/><path d="M15 15l4-3h11l3 4-4-1H18z"/></g>'],   // curls
  ['<circle cx="24" cy="18" r="15"/>', '<path d="M12.500 20c0-9 5-12 11.500-12s11.500 3 11.500 12c-3-4-7-5.500-11.500-5.500s-8.500 1.500-11.500 5.500z"/>'],  // full and round
  ['<path d="M11.500 29c-1-16 4-22 12.500-22s13.500 6 12.500 22c-3 2-22 2-25 0z"/>', '<path d="M13 20c0-8 4-11 11-11s11 3 11 11v-1c-3-2-5-3-6-3H19c-2 0-4 1-6 4z"/>'],     // a bob
  ['', '<path d="M13 22c-.5-4 0-7 1.500-9 .5 3 .5 6-.5 9zM35 22c.5-4 0-7-1.500-9-.5 3-.5 6 .5 9z"/>'],                       // hardly any
];
/** Spread out, so that people with ids next to each other do not look alike. */
const roll = (id: number, k: number, n: number) => { let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b); h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) % n; };

export function face(p: Person): string {
  const skin = skinOf(p.id), hair = HAIR[p.born ? roll(p.id, 1, 6) : roll(p.id, 1, HAIR.length)], [behind, front] = STYLES[roll(p.id, 2, p.born ? 7 : 8)], shirt = SHIRT[p.skill || 'child'], line = shade(skin, 0.55);
  const smile = ['M20 29.500q4 3.500 8 0', 'M20.500 30q3.500 2 7 0', 'M19.500 29q4.500 5 9 0z'][roll(p.id, 3, 3)], brow = roll(p.id, 4, 3), glasses = !p.born && roll(p.id, 5, 4) === 0;
  const hat = p.skill === 'builder' ? '<path d="M12.500 16c0-8 5-11.500 11.500-11.500s11.500 3.500 11.500 11.500z" fill="#f4c430"/><path d="M10 15h28v2.500H10zM22 4h4v11h-4z" fill="#d9a514"/>' : '';
  const head = `${hat ? '' : `<g fill="${hair}">${behind}</g>`}<path d="M20 31h8v8h-8z" fill="${shade(skin, 0.82)}"/><path d="M6 49c0-9 7-12 13-12.500q5 4 10 0c6 .5 13 3.500 13 12.500z" fill="${hex(shirt)}"/><path d="M19 36.500q5 4 10 0l1.500 1q-6.500 6-13 0z" fill="${shade(shirt, 0.72)}"/>
    <circle cx="14" cy="23" r="2.300" fill="${shade(skin, 0.9)}"/><circle cx="34" cy="23" r="2.300" fill="${shade(skin, 0.9)}"/><path d="M14 20c0-8 4-11 10-11s10 3 10 11c0 9-4 15-10 15s-10-6-10-15z" fill="${hex(skin)}"/>
    <g fill="${EYES[roll(p.id, 6, EYES.length)]}"><circle cx="20" cy="22.500" r="1.500"/><circle cx="28" cy="22.500" r="1.500"/></g>
    <g fill="none" stroke="${line}" stroke-width="1.200" stroke-linecap="round"><path d="M18 ${19.5 - brow * 0.4}q2-1.200 4 0M26 ${19.5 - brow * 0.4}q2-1.200 4 0M24 24v2.500"/><path d="${smile}"${smile.endsWith('z') ? ' fill="#fff"' : ''}/></g>
    ${glasses ? '<g fill="rgba(255,255,255,.18)" stroke="#20262b" stroke-width="1.100"><circle cx="20" cy="22.500" r="3.400"/><circle cx="28" cy="22.500" r="3.400"/><path d="M23.400 22h1.200"/></g>' : ''}${hat || `<g fill="${hair}">${front}</g>`}`;
  return `<svg class="face" viewBox="0 0 48 48" aria-hidden="true"><path d="M0 0h48v48H0z" fill="${BACK[roll(p.id, 7, BACK.length)]}"/>${p.born ? `<g transform="translate(5 9) scale(.79)">${head}</g>` : head}</svg>`;
}
