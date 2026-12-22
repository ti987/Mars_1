// Build the whole game into one file, dist/index.html. It needs no server.
import { build } from 'esbuild';
import fs from 'fs';
const js = await build({ entryPoints: ['src/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, legalComments: 'inline' });
let css = fs.readFileSync('src/style.css', 'utf8');
const font = w => fs.readFileSync(`node_modules/@fontsource/saira-semi-condensed/files/saira-semi-condensed-latin-${w}-normal.woff2`).toString('base64');
css = [400, 600].map(w => `@font-face{font-family:Saira;font-weight:${w};src:url(data:font/woff2;base64,${font(w)}) format("woff2")}`).join('') + css;
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log('dist/index.html', Math.round(html.length / 1024) + ' kB');
