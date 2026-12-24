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

// Build the whole game into one file, dist/index.html. It needs no server.
import { build } from 'esbuild';
import fs from 'fs';
const js = await build({ entryPoints: ['src/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, legalComments: 'inline' });
let css = fs.readFileSync('src/style.css', 'utf8');
const font = w => fs.readFileSync(`node_modules/@fontsource/saira-semi-condensed/files/saira-semi-condensed-latin-${w}-normal.woff2`).toString('base64');
css = [400, 600].map(w => `@font-face{font-family:Saira;font-weight:${w};src:url(data:font/woff2;base64,${font(w)}) format("woff2")}`).join('') + css;
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace('/*VERSION*/', JSON.parse(fs.readFileSync('package.json', 'utf8')).version)
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log('dist/index.html', Math.round(html.length / 1024) + ' kB');
