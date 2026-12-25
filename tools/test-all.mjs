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

// All rule checks, side by side: npm test
import { spawn } from 'child_process';
const run = (...a) => new Promise(done => spawn(process.execPath, ['tools/run.mjs', ...a], { stdio: 'inherit' }).on('exit', c => done(c || 0)));
const codes = await Promise.all([run('tools/test.ts'), run('tools/games.ts', '1', '4', '7', '10'), run('tools/games.ts', '2', '5', '8', '11'), run('tools/games.ts', '3', '6', '9', '12')]);
process.exitCode = codes.some(c => c) ? 1 : 0;
