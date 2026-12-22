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

// Print a saved game played by the bot, for screenshots: node tools/run.mjs tools/savegame.ts TURN
import { newGame } from '../src/sim/state';
import { botLand, botTurn } from '../src/sim/bot';
import { endTurn } from '../src/sim/turn';
declare const process: { argv: string[] };
const g = newGame(4242);
botLand(g);
while (g.turn < Number(process.argv[2]) && g.phase === 'play') { botTurn(g); endTurn(g); }
console.log(JSON.stringify(g));
