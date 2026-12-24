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

// The flight from Earth to Mars: which path joins the two planets on given dates,
// and how much a ship can carry along it. Flat: Mars' 1.85 degree tilt is ignored.
import { EARTH, MARS, daysAt, position, velocity } from './orbits';

const MU = 132712440018;                    // the Sun, km^3/s^2
const AU = 149597870.7;
export const FLIGHT_MIN = 3, FLIGHT_MAX = 11;   // months

/** Lambert's problem in a plane (Izzo's form), less than one turn round the Sun. */
export function lambert(r1: number, r2: number, angle: number, sec: number): { vr1: number; vt1: number; vr2: number; vt2: number } {
  const c = Math.sqrt(r1 * r1 + r2 * r2 - 2 * r1 * r2 * Math.cos(angle)), s = (r1 + r2 + c) / 2;
  const lam = Math.sqrt(Math.max(0, 1 - c / s)) * (angle > Math.PI ? -1 : 1), want = Math.sqrt(2 * MU / (s * s * s)) * sec;
  const yOf = (x: number) => Math.sqrt(1 - lam * lam * (1 - x * x));
  const time = (x: number) => {
    const u = 1 - x * x, y = yOf(x);
    if (Math.abs(u) < 1e-7) return 2 / 3 * (1 - lam ** 3);
    const psi = u > 0 ? Math.acos(Math.max(-1, Math.min(1, x * y + lam * u))) : Math.acosh(Math.max(1, x * y + lam * u));
    return (psi / Math.sqrt(Math.abs(u)) - x + lam * y) / u;
  };
  let a = -0.9999, b = 8;                   // time falls steadily as x grows
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (time(m) > want) a = m; else b = m; }
  const x = (a + b) / 2, y = yOf(x), g = Math.sqrt(MU * s / 2), rho = (r1 - r2) / c, sig = Math.sqrt(1 - rho * rho);
  return {
    vr1: g * ((lam * y - x) - rho * (lam * y + x)) / r1, vt1: g * sig * (y + lam * x) / r1,
    vr2: -g * ((lam * y - x) + rho * (lam * y + x)) / r2, vt2: g * sig * (y + lam * x) / r2,
  };
}

/** Where something is, and its speed away from the Sun and along its orbit (AU, radians, km/s). */
export interface Path { r: number; lon: number; vr: number; vt: number }
export interface Flight extends Path {
  depart: number; months: number;           // turns
  out: number; arrive: number;              // speed left over at Earth and at Mars, km/s
  burn: number;                             // everything the engines must do, km/s
  cargo: number;                            // tonnes a ship can carry this way
}
const MU_E = 398600.4, LEO = 6678, SPEED = 4.6, DRY = 65, FULL = 270;
const cache = new Map<number, Flight>();
export function flight(depart: number, months: number): Flight {
  const id = depart * 100 + months, known = cache.get(id);
  if (known) return known;
  const d1 = daysAt(depart), d2 = daysAt(depart + months), a = position(EARTH, d1), b = position(MARS, d2);
  const turn = ((b.lon - a.lon) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const l = lambert(a.r * AU, b.r * AU, turn, (d2 - d1) * 86400), va = velocity(EARTH, d1), vb = velocity(MARS, d2);
  const out = Math.hypot(l.vr1 - va.vr, l.vt1 - va.vt), arrive = Math.hypot(l.vr2 - vb.vr, l.vt2 - vb.vt);
  // Leave a low orbit round Earth, then brake: the air at Mars does most of it, engines the rest.
  const leave = Math.sqrt(out * out + 2 * MU_E / LEO) - Math.sqrt(MU_E / LEO), burn = leave + 0.5 * Math.max(0, arrive - 2.5);
  const cargo = Math.max(0, Math.floor(FULL * Math.exp(-burn / SPEED) - DRY));
  const f = { depart, months, out, arrive, burn, cargo, r: a.r, lon: a.lon, vr: l.vr1, vt: l.vt1 };
  cache.set(id, f);
  return f;
}
/** The way to leave in a given month that carries the most. */
export function bestFlight(depart: number): Flight {
  let best = flight(depart, FLIGHT_MIN);
  for (let m = FLIGHT_MIN + 1; m <= FLIGHT_MAX; m++) { const f = flight(depart, m); if (f.cargo > best.cargo) best = f; }
  return best;
}
/** A good month to leave. Other months work too, but carry little or nothing. */
export const GOOD_CARGO = 40;
export const windowOpen = (turn: number) => bestFlight(turn).cargo >= GOOD_CARGO;
/** Months until the next good month to leave (0 = now). */
export function monthsToWindow(turn: number): number {
  let n = 0;
  while (!windowOpen(turn + n) && n < 40) n++;
  return n;
}
/** What to suggest: nearly the most cargo, but no longer on the way than that takes. */
export function goodFlight(depart: number): Flight {
  const best = bestFlight(depart);
  for (let m = FLIGHT_MIN; m < best.months; m++) if (flight(depart, m).cargo >= best.cargo - 3) return flight(depart, m);
  return best;
}
/** Health of the passengers when they land: long flights wear people down. */
export const landingHealth = (months: number) => 100 - 3 * months;
/** The best flight leaving in a range of months. */
export function bestBetween(from: number, to: number): Flight {
  let best = bestFlight(from);
  for (let t = from + 1; t <= to; t++) { const f = bestFlight(t); if (f.cargo > best.cargo) best = f; }
  return best;
}
/** Where a ship is after some days on its way: its own ellipse round the Sun. */
export function along(f: Path, days: number): Path {
  const r0 = f.r * AU, h = r0 * f.vt, a = 1 / (2 / r0 - (f.vr ** 2 + f.vt ** 2) / MU);
  const ec = h * h / (MU * r0) - 1, es = f.vr * h / MU, e = Math.min(0.999, Math.hypot(ec, es)), nu0 = Math.atan2(es, ec);
  if (a <= 0) return { r: f.r, lon: f.lon, vr: f.vr, vt: f.vt };   // never offered: such a flight carries nothing
  const E0 = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu0 / 2), Math.sqrt(1 + e) * Math.cos(nu0 / 2));
  const M = E0 - e * Math.sin(E0) + Math.sqrt(MU / a ** 3) * days * 86400;
  let E = M;
  for (let i = 0; i < 30; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  const r = a * (1 - e * Math.cos(E));
  return { lon: f.lon + nu - nu0, r: r / AU, vr: MU / h * e * Math.sin(nu), vt: h / r };
}

/** The next good windows: when, the most a ship can carry, and the most in a quick flight. */
export const QUICK = 6;
export function windowsAhead(turn: number, count: number): { from: number; to: number; most: number; quick: number }[] {
  const out: { from: number; to: number; most: number; quick: number }[] = [];
  let t = turn;
  while (out.length < count) {
    t += monthsToWindow(t);
    const w = { from: t, to: t, most: 0, quick: 0 };
    for (; windowOpen(t); t++) {
      w.to = t; w.most = Math.max(w.most, bestFlight(t).cargo);
      for (let m = FLIGHT_MIN; m <= QUICK; m++) w.quick = Math.max(w.quick, flight(t, m).cargo);
    }
    out.push(w);
  }
  return out;
}

/** The burn that takes something from where it is in one month to Mars in another. */
export function steer(p: Path, now: number, due: number): { path: Path; dv: number } {
  const d1 = daysAt(now), d2 = daysAt(due), m = position(MARS, d2), full = 2 * Math.PI;
  const l = lambert(p.r * AU, m.r * AU, ((m.lon - p.lon) % full + full) % full, (d2 - d1) * 86400);
  return { path: { r: p.r, lon: p.lon, vr: l.vr1, vt: l.vt1 }, dv: Math.hypot(l.vr1 - p.vr, l.vt1 - p.vt) };
}
/** Whole tonnes of fuel for a burn, by a ship carrying some load. */
export const fuelFor = (dv: number, load: number) => Math.ceil((DRY + load) * (Math.exp(dv / SPEED) - 1));
