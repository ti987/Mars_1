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

// Whole games with random play, part of the rule checks: node tools/run.mjs tools/games.ts 1 2 3 (the seeds)
import { outside } from '../src/sim/robots';
import { newGame, Game } from '../src/sim/state';
import { endTurn, nextHour } from '../src/sim/turn';
import { economy } from '../src/sim/economy';
import { botLand, botTurn } from '../src/sim/bot';
import { STOCKS } from '../src/sim/data';
import { choose, current } from '../src/sim/events';
declare const process: { exitCode: number; argv: string[] };
let bad = 0, n = 0;
const ok = (name: string, pass: boolean, got?: unknown) => { if (!pass) { bad++; console.log('FAIL', name, got ?? ''); } };
const started = (seed: number) => { const g = newGame(seed, seed % 2 ? 'normal' : 'easy'); botLand(g); return g; };

// Forecast equals result, and no store leaves its limits, over whole games with random play
for (const seed of process.argv.slice(2).map(Number)) {
  const h = started(seed);
  while (h.phase === 'play' && h.turn < 140) {
    if (h.choice) { const o = current(h)!.options; if (!choose(h, seed % 2)) choose(h, o.length - 1); }
    if (seed % 3) botTurn(h);
    const want = { ...h.stock };
    const quiet = JSON.parse(JSON.stringify(h)) as Game; quiet.ships = []; quiet.autoRepair = false;
    // A building finished on the way changes the sums, so look just before the day ends.
    while (quiet.hour < 23) nextHour(quiet);
    const e = economy(quiet); STOCKS.forEach(k => { want[k] = quiet.stock[k] + outside(quiet, k) + e.delta[k] / 30; });
    // So does a robot that empties a full yard, and someone who gets home and starts work, within this hour.
    const loads = () => JSON.stringify([quiet.bots.map(r => r.load || 0), quiet.crew.map(p => !!p.trip?.arriving)]), was = loads();
    if (!nextHour(quiet).built.length && loads() === was && STOCKS.some(k => Math.abs(quiet.stock[k] + outside(quiet, k) - Math.max(0, want[k])) > 1e-6)) { ok('forecast matches, seed ' + seed + ' month ' + h.turn, false); break; }
    endTurn(h);
    if (STOCKS.some(k => !(h.stock[k] >= 0)) || h.people !== h.crew.length || h.ships.some(s => s.aboard.length !== (s.cargo.crew || 0)) || !(h.health >= 0 && h.health <= 100) || !Number.isFinite(h.funds)) { ok('sane numbers, seed ' + seed, false, h.stock); break; }
  }
  n++;
}
console.log(bad ? bad + ' of ' + n + ' games failed' : 'all ' + n + ' games passed');
process.exitCode = bad ? 1 : 0;
