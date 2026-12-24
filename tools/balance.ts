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

// Play many whole games without graphics: npm run balance [games] [easy|normal|hard] [--trace]
declare const process: { argv: string[] };
import { newGame } from '../src/sim/state';
import { botLand, botTurn } from '../src/sim/bot';
import { nextDay } from '../src/sim/turn';
import { economy } from '../src/sim/economy';
import { DIFFICULTY } from '../src/sim/data';
const games = Number(process.argv[2]) || 60, trace = process.argv.includes('--trace');
for (const d of Object.keys(DIFFICULTY) as (keyof typeof DIFFICULTY)[]) {
  if (process.argv[3] in DIFFICULTY && process.argv[3] !== d) continue;
  for (const idle of [false, true]) {
    let won = 0, lost = 0, deaths = 0; const months: number[] = [], end: number[] = [];
    for (let i = 0; i < games; i++) {
      const g = newGame(1000 + i * 77, d);
      botLand(g);
      while (g.phase === 'play' && g.turn < 300) {
        // The bot looks at the colony every ten days, and whenever it is asked something.
        const was = g.turn;
        do { if (idle) g.choice = null; else if (g.choice || g.day % 10 === 0) botTurn(g); nextDay(g); } while (g.turn === was && g.phase === 'play');
        if (trace && i === 0 && !idle && d === 'normal' && g.turn % 6 === 0) {
          const e = economy(g), s = g.stock;
          console.log(g.turn, 'people', g.people + '/' + e.housing, 'W', s.water | 0, 'O', s.oxygen | 0, 'F', s.food | 0, 'M', s.metals | 0, 'P', s.mech | 0, s.elec | 0, 'crops', e.variety.length,
            'pow', e.powerMade | 0, e.powerUsed | 0, 'crew', e.crewNeeded, 'fund', g.funds | 0, 'h', g.health | 0, 'm', g.morale | 0, 'tech', g.techs.length, 'bld', g.buildings.length);
        }
      }
      if (g.phase === 'won') { won++; months.push(g.turn); } else if (g.phase === 'lost') { lost++; end.push(g.turn); }
      deaths += g.deaths;
      if (trace && !idle) g.log.filter(l => l.text.includes(' died')).slice(0, 1).forEach(l => console.log(d, 'game', i, 'month', l.turn, l.text));
    }
    months.sort((a, b) => a - b); end.sort((a, b) => a - b);
    console.log(d, idle ? 'doing nothing' : 'bot', 'won', won, 'lost', lost, 'of', games, 'median win month', months[months.length >> 1] ?? '-',
      'median loss month', end[end.length >> 1] ?? '-', 'deaths per game', (deaths / games).toFixed(1));
  }
}
