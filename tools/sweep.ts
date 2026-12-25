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

// Balance runs for a set of games, with settings tried out from outside:
// used by tools/sweep.mjs, as LEVEL FROM TO SETTINGS
declare const process: { argv: string[] };
import { newGame } from '../src/sim/state';
import { botLand, botTurn } from '../src/sim/bot';
import { nextDay } from '../src/sim/turn';
import { DIFFICULTY } from '../src/sim/data';
const [level, from, to, tries] = process.argv.slice(2), d = level as keyof typeof DIFFICULTY;
Object.assign(DIFFICULTY[d], JSON.parse(tries || '{}'));
for (let i = Number(from); i < Number(to); i++) {
  const g = newGame(1000 + i * 77, d); botLand(g); let peak = 0;
  while (g.phase === 'play' && g.turn < 300) { if (g.choice || g.day % 10 === 0) botTurn(g); nextDay(g); peak = Math.max(peak, g.people); }
  const why = g.log.filter(l => l.text.includes(' died')).map(l => l.text.replace(/.* died\. /, '')), n: Record<string, number> = {}; why.forEach(w => n[w] = (n[w] || 0) + 1);
  console.log([level, i, g.phase, g.turn, 'peak', peak, 'deaths', g.deaths, JSON.stringify(n)].join(' '));
}
