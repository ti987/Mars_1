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

// Earth, Mars and the ships between them, seen from above the Sun's north pole.
import { Game } from '../sim/state';
import { EARTH, MARS, daysAt, position } from '../sim/orbits';

export function orbitMap(g: Game): string {
  const R = 92, xy = (lon: number, r: number) => [(r * R * Math.cos(lon)).toFixed(1), (-r * R * Math.sin(lon)).toFixed(1)];
  const path = (p: typeof EARTH) => {
    let d = '';
    for (let i = 0; i <= 72; i++) { const s = position(p, i / 72 * 360 / p.rate), [x, y] = xy(s.lon, s.r); d += (i ? 'L' : 'M') + x + ' ' + y; }
    return d;
  };
  const now = daysAt(g.turn), e = position(EARTH, now), m = position(MARS, now), [ex, ey] = xy(e.lon, e.r), [mx, my] = xy(m.lon, m.r);
  const ships = g.ships.map(s => {
    // A smooth curve from where Earth was at launch to where Mars will be on arrival.
    const a = position(EARTH, daysAt(s.left)), b = position(MARS, daysAt(s.due)), turn = ((b.lon - a.lon) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    const at = (f: number) => xy(a.lon + turn * (f + 0.12 * Math.sin(Math.PI * f)), a.r + (b.r - a.r) * (1 - Math.cos(Math.PI * f)) / 2);
    let d = '';
    for (let i = 0; i <= 40; i++) { const [x, y] = at(i / 40); d += (i ? 'L' : 'M') + x + ' ' + y; }
    const [x, y] = at(Math.min(1, (g.turn - s.left) / (s.due - s.left)));
    return `<path class="route" d="${d}"/><circle class="ship" cx="${x}" cy="${y}" r="3.500"/>${g.turn > s.left ? `<text x="${Number(x) + 7}" y="${Number(y) - 5}">${s.name}</text>` : ''}`;
  }).join('');
  const side = (x: string) => Number(x) > 95 ? 'text-anchor="end" x="' + (Number(x) - 11) + '"' : 'x="' + (Number(x) + 11) + '"';
  return `<svg class="orbits" viewBox="-165 -165 330 330" role="img" aria-label="Positions of Earth and Mars around the Sun">
    <path class="ring" d="${path(EARTH)}"/><path class="ring" d="${path(MARS)}"/><circle class="sun" r="8"/>${ships}
    <circle class="e" cx="${ex}" cy="${ey}" r="6"/><text ${side(ex)} y="${Number(ey) + 4}">Earth</text>
    <circle class="m" cx="${mx}" cy="${my}" r="5"/><text ${side(mx)} y="${Number(my) + 4}">Mars</text></svg>`;
}
