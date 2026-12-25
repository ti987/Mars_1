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

// Bundle a TypeScript tool and run it: node tools/run.mjs tools/x.ts [args]
import { build } from 'esbuild';
import { pathToFileURL } from 'url';
import path from 'path';
import { rmSync } from 'fs';
const src = process.argv[2];
const out = path.resolve('dist', path.basename(src, '.ts') + '-' + process.pid + '.mjs');
await build({ entryPoints: [src], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning' });
process.argv.splice(1, 1);
await import(pathToFileURL(out).href);
rmSync(out, { force: true });
