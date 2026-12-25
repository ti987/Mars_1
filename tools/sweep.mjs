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

// Win rates of the test player, many games side by side, and what other settings of a level would do:
// node tools/sweep.mjs normal 0-20 '{"now":{},"dearer":{"prices":1.3}}'     (games 0 to 19 of each; a game takes 5 to 15 seconds)
import { spawn } from 'child_process';
import { availableParallelism } from 'os';
import { build } from 'esbuild';
const [level, range, tries = '{"now":{}}'] = process.argv.slice(2), [from, to] = (range || '').split('-').map(Number), sets = JSON.parse(tries), out = 'dist/sweep.mjs', jobs = [], got = {};
if (!(to > from)) { console.log('node tools/sweep.mjs easy|normal|hard FROM-TO [SETTINGS]'); process.exit(1); }
await build({ entryPoints: ['tools/sweep.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning' });
for (let i = from; i < to; i++) for (const n in sets) jobs.push([n, i]);
const worker = async () => {
  while (jobs.length) {
    const [n, i] = jobs.shift(); let text = '';
    await new Promise(done => { const p = spawn(process.execPath, [out, level, i, i + 1, JSON.stringify(sets[n])], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', d => text += d); p.on('exit', done); });
    (got[n] ||= []).push(text.trim().split(' '));
  }
};
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
for (const n in sets) {
  const won = got[n].filter(f => f[2] === 'won'), months = l => l.map(f => Number(f[3])).sort((a, b) => a - b).join(' ');
  console.log(level, n, JSON.stringify(sets[n]), `won ${won.length} of ${got[n].length}, in month ${months(won)}; not won, ended in month ${months(got[n].filter(f => f[2] !== 'won'))}`);
}
