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

// Earth, Mars and the ships between them, seen from above the Sun's north pole,
// and the chart of what a ship can carry for each month and length of flight.
import { loadOf } from '../sim/actions';
import { Game } from '../sim/state';
import { clock, EARTH, MARS, dateText, daysAt, position } from '../sim/orbits';
import { drift, legsOf, shipAt } from '../sim/trouble';
import { FLIGHT_MAX, FLIGHT_MIN, Flight, Path, along, bestFlight, flight, windowOpen } from '../sim/transfer';
import { AHEAD } from '../sim/actions';

const R = 92, xy = (p: { lon: number; r: number }) => [p.r * R * Math.cos(p.lon), -p.r * R * Math.sin(p.lon)].map(v => v.toFixed(1));
const line = (n: number, at: (f: number) => { lon: number; r: number }) => {
  let d = '';
  for (let i = 0; i <= n; i++) { const [x, y] = xy(at(i / n)); d += (i ? 'L' : 'M') + x + ' ' + y; }
  return d;
};
const lengthOf = (f: Flight) => daysAt(f.depart + f.months) - daysAt(f.depart);

export function orbitMap(g: Game, plan: Flight | null): string {
  const now = daysAt(clock(g)), [ex, ey] = xy(position(EARTH, now)), [mx, my] = xy(position(MARS, now));
  const route = (p: Path, days: number, kind: string) => `<path class="${kind}" d="${line(48, k => along(p, k * days))}"/>`;
  const ships = g.ships.filter(s => s.left <= g.turn && (!g.choice?.slip || s.id === g.choice.ship)).map(s => {
    const legs = legsOf(s), slip = g.choice?.ship === s.id ? g.choice.slip : 0, off = slip ? drift(s, slip) : null;
    const [x, y] = xy(off ? along(off, now - daysAt(s.left)) : shipAt(s, Math.min(clock(g), s.due)));
    return legs.map((l, i) => route(l, daysAt(legs[i + 1]?.from ?? s.due) - daysAt(l.from), 'route')).join('') + (off ? route(off, daysAt(s.due) - daysAt(s.left), 'off') : '') + `<circle class="ship" cx="${x}" cy="${y}" r="3.500"/>${g.turn > s.left ? `<text x="${Number(x) + 7}" y="${Number(y) - 5}">${s.name}</text>` : ''}`;
  }).join('');
  let ghost = '';
  if (plan && plan.cargo > 0) {
    // Where the planets will be when the ship leaves and when it lands.
    const [ax, ay] = xy(position(EARTH, daysAt(plan.depart))), [bx, by] = xy(position(MARS, daysAt(plan.depart + plan.months)));
    ghost = route(plan, lengthOf(plan), 'plan') + `<circle class="then e" cx="${ax}" cy="${ay}" r="5"/><circle class="then m" cx="${bx}" cy="${by}" r="5"/>`;
  }
  const lost = g.choice?.slip ? g.ships.find(s => s.id === g.choice!.ship) : null;
  if (lost) { const [bx, by] = xy(position(MARS, daysAt(lost.due))); ghost += `<circle class="then m" cx="${bx}" cy="${by}" r="5"/>`; }
  const side = (x: string) => Number(x) > 95 ? 'text-anchor="end" x="' + (Number(x) - 11) + '"' : 'x="' + (Number(x) + 11) + '"';
  return `<svg class="orbits" viewBox="-165 -165 330 330" role="img" aria-label="Positions of Earth and Mars around the Sun, and the planned flight">
    <path class="ring" d="${line(72, f => position(EARTH, f * 360 / EARTH.rate))}"/><path class="ring" d="${line(72, f => position(MARS, f * 360 / MARS.rate))}"/><circle class="sun" r="8"/>${ghost}${ships}
    <circle class="e" cx="${ex}" cy="${ey}" r="6"/><text ${side(ex)} y="${Number(ey) + 4}">Earth</text>
    <circle class="m" cx="${mx}" cy="${my}" r="5"/><text ${side(mx)} y="${Number(my) + 4}">Mars</text></svg>`;
}

/** One hue, dark to light: the lighter, the more a ship can carry. */
const STEPS = ['#2c6a80', '#3d819a', '#549ab4', '#74b4cd', '#9dcfe3', '#d3f0fb'];
const shade = (t: number) => STEPS[Math.min(STEPS.length - 1, Math.floor(t / 10))];
export function flightChart(g: Game, depart: number, months: number): string {
  const W = 16, H = 17, X = 26, Y = 18, rows = FLIGHT_MAX - FLIGHT_MIN + 1, cols = AHEAD + 1, cells: string[] = [], top: string[] = [];
  for (let c = 0; c < cols; c++) {
    const t = g.turn + c;
    for (let r = 0; r < rows; r++) {
      const f = flight(t, FLIGHT_MIN + r), x = X + c * W, y = Y + r * H;
      if (loadOf(g, f)) cells.push(`<rect data-do="flight:${t}_${f.months}" x="${x}" y="${y}" width="${W - 2}" height="${H - 2}" rx="2" fill="${shade(loadOf(g, f))}"><title>Leave ${dateText(t)}, ${f.months} months: ${loadOf(g, f)} t</title></rect>`);
      else cells.push(`<rect class="none" x="${x}" y="${y}" width="${W - 2}" height="${H - 2}" rx="2"/>`);
    }
    // Name the best month of each window.
    if (windowOpen(t) && [-2, -1, 1, 2].every(d => !windowOpen(t + d) || t + d < g.turn || bestFlight(t + d).cargo < bestFlight(t).cargo || (bestFlight(t + d).cargo === bestFlight(t).cargo && d > 0)))
      top.push(`<text x="${Math.max(X + 16, Math.min(X + cols * W - 34, x0(c)))}" y="12" text-anchor="middle">${loadOf(g, bestFlight(t))} t</text>`);
  }
  function x0(c: number) { return X + c * W + W / 2 - 1; }
  const month = (c: number, anchor: string) => `<text x="${x0(c)}" y="${Y + rows * H + 14}" text-anchor="${anchor}">${c ? dateText(g.turn + c) : 'Now'}</text>`;
  const sel = depart >= g.turn && depart < g.turn + cols ? `<rect class="sel" x="${X + (depart - g.turn) * W - 1}" y="${Y + (months - FLIGHT_MIN) * H - 1}" width="${W}" height="${H}" rx="3"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${X + cols * W} ${Y + rows * H + 20}" role="img" aria-label="Tonnes a ship can carry, by month of departure and months of flight. The controls below choose the same thing.">
    ${top.join('')}${[3, 5, 7, 9, 11].map(m => `<text x="${X - 7}" y="${Y + (m - FLIGHT_MIN) * H + 13}" text-anchor="end">${m}</text>`).join('')}${cells.join('')}${sel}
    ${month(0, 'start')}${month(10, 'middle')}${month(20, 'middle')}${month(AHEAD, 'end')}</svg>
    <p class="key"><span>Months of flight, by month of departure</span><span>Cargo 1 t ${STEPS.map(c => `<i style="background:${c}"></i>`).join('')} 50 t or more</span></p>`;
}
