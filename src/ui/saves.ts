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


// Colonies kept in the browser, one to a slot.
import { Game, migrate } from '../sim/state';

export const SLOTS = 6;
// Slot 1 has the name the only save had before there were slots.
const name = (n: number) => 'mars1.save' + (n > 1 ? n : '');
const read = (n: number) => { try { return localStorage.getItem(name(n)); } catch { return null; } };
const numbers = Array.from({ length: SLOTS }, (_, i) => i + 1);

/** The colony in a slot, if there is one this version can go on with. */
export function load(n: number): Game | null {
  try { const g = migrate(JSON.parse(read(n) || 'null')); return g && g.phase !== 'landing' && g.phase !== 'lost' ? g : null; } catch { return null; }
}
/** False if the browser would not keep it. */
export function store(n: number, g: Game): boolean {
  try { localStorage.setItem(name(n), JSON.stringify(g)); return true; } catch { return false; }
}
export function remove(n: number) { try { localStorage.removeItem(name(n)); } catch { /* blocked */ } }
export const saved = () => numbers.map(n => ({ n, g: load(n) })).filter((s): s is { n: number; g: Game } => !!s.g);
/** The first slot without a colony; 0 if all are in use. A colony that was lost, or is too old to open, gives up its place. */
export const freeSlot = () => numbers.find(n => !read(n)) || numbers.find(n => !load(n)) || 0;
