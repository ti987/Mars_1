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

// Where Earth and Mars really are: Kepler ellipses with J2000 mean elements.
// Good to a fraction of a degree, plenty for launch windows and seasons.
const RAD = Math.PI / 180;
interface Elements { a: number; e: number; L0: number; rate: number; peri: number }
export const EARTH: Elements = { a: 1.0, e: 0.0167, L0: 100.464, rate: 0.98560911, peri: 102.937 };
export const MARS: Elements = { a: 1.52371, e: 0.0934, L0: 355.447, rate: 0.52402075, peri: 336.056 };

/** Turn 0 is February 2036. */
export const START_YEAR = 2036, START_MONTH = 1;
const J2000 = Date.UTC(2000, 0, 1, 12);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Days since J2000 at the start of a turn (may be fractional). */
export function daysAt(turn: number): number {
  const whole = Math.floor(turn), f = turn - whole;
  const at = (t: number) => (Date.UTC(START_YEAR, START_MONTH + t, 1) - J2000) / 86400000;
  return at(whole) + (f ? f * (at(whole + 1) - at(whole)) : 0);
}
/** Days in a month: one step of the game is one day. */
export const DAYS = 30;
/** Months gone by, with the part of this one. */
export const clock = (g: { turn: number; day: number }) => g.turn + g.day / DAYS;
/** A date with its day, stretched to the real length of the month. */
export function dayText(g: { turn: number; day: number }): string {
  const m = START_MONTH + g.turn, long = new Date(Date.UTC(START_YEAR, m + 1, 0)).getUTCDate();
  return Math.floor(g.day * long / DAYS) + 1 + ' ' + dateText(g.turn);
}
export function dateText(turn: number): string {
  const m = START_MONTH + turn;
  return MONTHS[((m % 12) + 12) % 12] + ' ' + (START_YEAR + Math.floor(m / 12));
}
/** Heliocentric longitude (radians) and distance (AU). */
export function position(p: Elements, days: number): { lon: number; r: number } {
  const M = ((p.L0 + p.rate * days - p.peri) % 360) * RAD;
  let E = M;
  for (let i = 0; i < 8; i++) E -= (E - p.e * Math.sin(E) - M) / (1 - p.e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + p.e) * Math.sin(E / 2), Math.sqrt(1 - p.e) * Math.cos(E / 2));
  return { lon: nu + p.peri * RAD, r: p.a * (1 - p.e * Math.cos(E)) };
}
/** Speed away from the Sun and along the orbit, km/s. */
export function velocity(p: Elements, days: number): { vr: number; vt: number } {
  const nu = position(p, days).lon - p.peri * RAD, k = Math.sqrt(132712440018 / (p.a * 149597870.7 * (1 - p.e * p.e)));
  return { vr: k * p.e * Math.sin(nu), vt: k * (1 + p.e * Math.cos(nu)) };
}
const wrap180 = (d: number) => ((d + 540) % 360 + 360) % 360 - 180;
/** Degrees Mars is ahead of Earth. The cheapest transfers leave near 44. */
export function phase(turn: number): number {
  const d = daysAt(turn);
  return wrap180((position(MARS, d).lon - position(EARTH, d).lon) / RAD);
}
/** Sunlight at Mars relative to its average. */
export const sunlight = (turn: number) => (MARS.a / position(MARS, daysAt(turn + 0.5)).r) ** 2;
/** Mars solar longitude: 0 = northern spring, 251 = closest to the Sun. */
export function solarLongitude(turn: number): number {
  const lon = position(MARS, daysAt(turn + 0.5)).lon / RAD;
  return ((lon - 85.06) % 360 + 360) % 360;
}
/** Big dust storms start in southern spring and summer. */
export const stormSeason = (turn: number) => { const l = solarLongitude(turn); return l > 180 && l < 330; };
