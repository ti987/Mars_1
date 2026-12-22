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

// Rule checks: npm test
import { newGame, land, siteScore, Game } from '../src/sim/state';
import { build, canPlace, canUpgrade, demolish, launch, canLaunch, upgrade } from '../src/sim/actions';
import { endTurn } from '../src/sim/turn';
import { economy } from '../src/sim/economy';
import { botLand, botTurn } from '../src/sim/bot';
import { STOCKS, TECHS, TechId } from '../src/sim/data';
import { EVENTS, choose } from '../src/sim/events';
import { phase, sunlight, windowOpen } from '../src/sim/orbits';
declare const process: { exitCode: number };
let bad = 0, n = 0;
const ok = (name: string, pass: boolean, got?: unknown) => { n++; if (!pass) { bad++; console.log('FAIL', name, got ?? ''); } };
const spot = (g: Game, t: Parameters<typeof canPlace>[1]) => Object.values(g.tiles).find(x => !canPlace(g, t, x.q, x.r));
const started = (seed = 4242) => { const g = newGame(seed); botLand(g); return g; };

// Orbits: windows about 26 months apart, sunlight swinging about 0.83 to 1.21
const opens = [...Array(200).keys()].filter(t => windowOpen(t) && !windowOpen(t - 1)), gaps = opens.slice(1).map((t, i) => t - opens[i]);
ok('launch windows 24-27 months apart', gaps.every(x => x >= 24 && x <= 27), gaps);
ok('Mars leads Earth in a window', opens.every(t => phase(t) > 25 && phase(t) < 70));
const light = [...Array(48).keys()].map(sunlight);
ok('sunlight range', Math.min(...light) > 0.8 && Math.max(...light) < 1.25, [Math.min(...light), Math.max(...light)]);

// Landing and building
let g = newGame(1);
const steep = Object.values(g.tiles).find(t => siteScore(g, t) < 0)!;
ok('no landing on bad ground', !land(g, steep.q, steep.r) && g.phase === 'landing');
g = started();
const m0 = g.stock.metals, t = spot(g, 'solar')!, b = build(g, 'solar', t.q, t.r)!;
ok('building costs metals', g.stock.metals === m0 - 10);
ok('one building per tile', !build(g, 'solar', t.q, t.r));
ok('cancel refunds all', demolish(g, b) && g.stock.metals === m0);
ok('locked until researched', !build(g, 'reactor', t.q, t.r));
ok('ice mine needs ice', Object.values(g.tiles).every(x => canPlace(g, 'ice', x.q, x.r) !== '' || x.terrain === 'ice'));
const s = build(g, 'solar', t.q, t.r)!;
for (let i = 0; i < 3 && s.todo; i++) endTurn(g);
ok('construction finishes', s.todo === 0);
g.stock.metals = g.stock.parts = 90;
ok('upgrade to 2, not 3', upgrade(g, s) && s.upgrading);
for (let i = 0; i < 4 && s.todo; i++) endTurn(g);
ok('level 2', s.level === 2 && canUpgrade(g, s).includes('Modular'));

// Forecast equals result, and no store leaves its limits, over whole games with random play
for (let seed = 1; seed <= 12; seed++) {
  const h = started(seed);
  while (h.phase === 'play' && h.turn < 140) {
    if (h.choice) { const o = EVENTS[h.choice.event].options; if (!choose(h, seed % 2)) choose(h, o.length - 1); }
    if (seed % 3) botTurn(h);
    const e = economy(h), want = { ...h.stock }; STOCKS.forEach(k => { want[k] += e.delta[k]; });
    const quiet = JSON.parse(JSON.stringify(h)) as Game; quiet.ships = []; quiet.autoRepair = false;
    endTurn(quiet);
    if (STOCKS.some(k => Math.abs(quiet.stock[k] - Math.max(0, want[k])) > 1e-6)) { ok('forecast matches, seed ' + seed + ' month ' + h.turn, false); break; }
    endTurn(h);
    if (STOCKS.some(k => !(h.stock[k] >= 0)) || !(h.people >= 0) || !(h.health >= 0 && h.health <= 100) || !Number.isFinite(h.funds)) { ok('sane numbers, seed ' + seed, false, h.stock); break; }
  }
  n++;
}
// A saved game carries on exactly like the original
const a = started(7); for (let i = 0; i < 40; i++) { botTurn(a); endTurn(a); }
const c = JSON.parse(JSON.stringify(a)) as Game;
for (let i = 0; i < 30; i++) for (const x of [a, c]) { botTurn(x); endTurn(x); }
ok('save replays exactly', JSON.stringify(a) === JSON.stringify(c));

// Ships
const k = started(); k.funds = 500;
ok('no launch outside a window', !launch(k, 'slow', { crew: 5 }));
k.turn = opens[0];
ok('too heavy refused', canLaunch(k, 'fast', { crew: 30 }) === 'Too heavy');
ok('launch', launch(k, 'fast', { crew: 5, parts: 2 }) && k.ships[1].due === k.turn + 5 && k.ships[1].cargo.parts === 10);
ok('techs reachable', (Object.keys(TECHS) as TechId[]).every(x => (TECHS[x].needs || []).every(y => y in TECHS)));
for (const id of Object.keys(EVENTS)) ok('event ' + id + ' always has a way out', EVENTS[id].options.some(o => !o.can));
console.log(bad ? bad + ' of ' + n + ' checks failed' : 'all ' + n + ' checks passed');
process.exitCode = bad ? 1 : 0;
