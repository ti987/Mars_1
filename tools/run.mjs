// Bundle a TypeScript tool and run it: node tools/run.mjs tools/x.ts [args]
import { build } from 'esbuild';
import { pathToFileURL } from 'url';
import path from 'path';
const src = process.argv[2];
const out = path.resolve('dist', path.basename(src, '.ts') + '.mjs');
await build({ entryPoints: [src], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning' });
process.argv.splice(1, 1);
await import(pathToFileURL(out).href);
