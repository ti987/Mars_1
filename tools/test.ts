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
import { advice } from '../src/sim/advice';
import { newGame, land, siteScore, Game, Ship } from '../src/sim/state';
import { plots, setCrop, repair, canBuildType, build, canPlace, canUpgrade, demolish, launch, canLaunch, cancelShip, sendTo, setResearch, upgrade } from '../src/sim/actions';
import { dietMorale, endTurn } from '../src/sim/turn';
import { outputFactor, cropOf, powerOf, economy } from '../src/sim/economy';
import { botLand, botTurn } from '../src/sim/bot';
import { BuildingId, CropId, STOCKS, TECHS, TechId } from '../src/sim/data';
import { EVENTS, choose, current } from '../src/sim/events';
import { phase, sunlight } from '../src/sim/orbits';
import { along, bestFlight, flight, goodFlight, lambert, windowOpen, windowsAhead } from '../src/sim/transfer';
import { position, MARS, daysAt } from '../src/sim/orbits';
import { TROUBLES, corrections, shipAt } from '../src/sim/trouble';
import { cannotYet, follow, readStep, stepOf } from '../src/sim/guide';
import { dist } from '../src/sim/hex';
import { fits } from '../src/sim/economy';
import { migrate } from '../src/sim/state';
declare const process: { exitCode: number };
let bad = 0, n = 0;
const ok = (name: string, pass: boolean, got?: unknown) => { n++; if (!pass) { bad++; console.log('FAIL', name, got ?? ''); } };
const spot = (g: Game, t: Parameters<typeof canPlace>[1]) => Object.values(g.tiles).find(x => !canPlace(g, t, x.q, x.r));
const started = (seed = 4242) => { const g = newGame(seed); botLand(g); return g; };

// Orbits: windows about 26 months apart, sunlight swinging about 0.83 to 1.21
const opens = [...Array(200).keys()].filter(t => windowOpen(t) && !windowOpen(t - 1)), gaps = opens.slice(1).map((t, i) => t - opens[i]);
ok('launch windows 24-27 months apart', gaps.every(x => x >= 24 && x <= 27), gaps);
ok('Mars leads Earth in a window', opens.every(t => phase(t) > 25 && phase(t) < 85), opens.map(phase));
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
g.stock.metals = g.stock.mech = g.stock.elec = 90;
ok('upgrade to 2, not 3', upgrade(g, s) && s.upgrading);
for (let i = 0; i < 4 && s.todo; i++) endTurn(g);
ok('level 2', s.level === 2 && canUpgrade(g, s).includes('Modular'));

// Forecast equals result, and no store leaves its limits, over whole games with random play
for (let seed = 1; seed <= 12; seed++) {
  const h = started(seed);
  while (h.phase === 'play' && h.turn < 140) {
    if (h.choice) { const o = current(h)!.options; if (!choose(h, seed % 2)) choose(h, o.length - 1); }
    if (seed % 3) botTurn(h);
    const e = economy(h), want = { ...h.stock }; STOCKS.forEach(k => { want[k] += e.delta[k]; });
    const quiet = JSON.parse(JSON.stringify(h)) as Game; quiet.ships = []; quiet.autoRepair = false;
    endTurn(quiet);
    if (STOCKS.some(k => Math.abs(quiet.stock[k] - Math.max(0, want[k])) > 1e-6)) { ok('forecast matches, seed ' + seed + ' month ' + h.turn, false); break; }
    endTurn(h);
    if (STOCKS.some(k => !(h.stock[k] >= 0)) || h.people !== h.crew.length || h.ships.some(s => s.aboard.length !== (s.cargo.crew || 0)) || !(h.health >= 0 && h.health <= 100) || !Number.isFinite(h.funds)) { ok('sane numbers, seed ' + seed, false, h.stock); break; }
  }
  n++;
}
// A saved game carries on exactly like the original
const a = started(7); for (let i = 0; i < 40; i++) { botTurn(a); endTurn(a); }
const c = JSON.parse(JSON.stringify(a)) as Game;
for (let i = 0; i < 30; i++) for (const x of [a, c]) { botTurn(x); endTurn(x); }
ok('save replays exactly', JSON.stringify(a) === JSON.stringify(c));

// Ships
const AU = 149597870.7, hoh = lambert(AU, 1.524 * AU, Math.PI * 0.99999, 258.9 * 86400);
ok('Hohmann transfer needs 2.945 km/s', Math.abs(hoh.vt1 - 29.785 - 2.945) < 0.01 && Math.abs(hoh.vr1) < 0.01, hoh);
let miss = 0;
for (let t = 0; t < 120; t++) for (let m = 3; m <= 11; m++) {
  const f = flight(t, m); if (!f.cargo) continue;
  const d = daysAt(t + m), p = along(f, d - daysAt(t)), q = position(MARS, d);
  miss = Math.max(miss, Math.hypot(p.r * Math.cos(p.lon) - q.r * Math.cos(q.lon), p.r * Math.sin(p.lon) - q.r * Math.sin(q.lon)));
}
ok('every flight on offer really meets Mars', miss < 1e-6, miss + ' AU');
const k = started(); k.funds = 500;
ok('no launch far from a window', canLaunch(k, 3, 8, { crew: 5 }) !== '');
k.turn = opens[0];
const w = bestFlight(k.turn);
const ahead = windowsAhead(0, 8);
ok('windows differ: quick flights in 2050 carry far more than in 2041', ahead.length === 8 && ahead[6].quick > 3 * ahead[2].quick, ahead.map(x => x.quick));
ok('quick flights carry less', flight(w.depart, 5).cargo < w.cargo);
ok('too heavy refused', canLaunch(k, k.turn, w.months, { crew: 40 }).startsWith('Too heavy'));
ok('launch', launch(k, k.turn, w.months, { crew: 5, mech: 2 }, { doctor: 2, builder: 3 }) && k.ships[1].due === k.turn + w.months && k.ships[1].aboard.filter(p => p.skill === 'doctor').length === 2);
const cash = k.funds;
ok('book ahead and call off', launch(k, k.turn + 1, 8, { elec: 2 }) && cancelShip(k, k.ships[2].id) && k.funds === cash && !cancelShip(k, k.ships[1].id));

// People
const v = started(10); for (let i = 0; i < 60; i++) { botTurn(v); endTurn(v); }
const all = v.crew.map(p => p.name), jobs = economy(v).jobs, busy = Object.values(jobs).reduce<number[]>((l, x) => l.concat(x.map(p => p.id)), []);
ok('names differ', new Set(all).size === all.length, all.length);
ok('nobody has two jobs, children have none', new Set(busy).size === busy.length && !v.crew.some(p => p.born && busy.includes(p.id)));
ok('people learn', v.crew.some(p => p.rank > 1 && p.since > 0));
const green = v.buildings.find(x => x.type === 'green' && jobs[x.id])!, geo = v.crew.find(p => p.skill === 'geologist' && !p.born)!;
geo.away = 0; const was = economy(v).run[green.id].boost;
sendTo(v, geo.id, green.id);
ok('sent by hand', economy(v).jobs[green.id].includes(geo) && !fits(geo, green) && economy(v).run[green.id].boost < was + 1e-9);
// A save from version 1 had only numbers
const old = JSON.parse(JSON.stringify(v)); old.version = 1; old.births = 2; delete old.crew; delete old.lost; for (const s of old.ships) { delete s.aboard; delete s.months; s.route = 'slow'; }
const up = migrate(old)!;
ok('old saves get people', up.crew.length === v.people && up.people === v.people && up.crew.filter(p => p.born).length === 2 && up.ships.every(s => s.aboard.length === (s.cargo.crew || 0)));
for (let i = 0; i < 20; i++) { botTurn(up); endTurn(up); }
ok('and play on', up.turn === v.turn + 20 || up.phase !== 'play', up.turn);
ok('techs reachable', (Object.keys(TECHS) as TechId[]).every(x => (TECHS[x].needs || []).every(y => y in TECHS)));
// Trouble on the way
const y = started(11); y.funds = 900; y.turn = opens[0];
const go = goodFlight(y.turn);
ok('spare fuel counts as weight, not as cargo', canLaunch(y, y.turn, go.months, {}, 4) === 'The ship is empty' && canLaunch(y, y.turn, go.months, { mech: 1 }, go.cargo).startsWith('Too heavy'));
launch(y, y.turn, go.months, { crew: 6, elec: 4 }, { doctor: 1, engineer: 1, builder: 4 }, 6);
const lost = y.ships[1], fuels: number[] = [], fresh = JSON.stringify(y);
for (const k of [1, 2, 3]) { y.turn = lost.left + k; fuels.push(corrections(y, lost, -0.08).onTime.fuel); }
ok('waiting makes a correction dearer', fuels[0] < fuels[1] && fuels[1] < fuels[2], fuels);
const gapTo = (s: Ship) => { const p = shipAt(s, s.due), q = position(MARS, daysAt(s.due)); return Math.hypot(p.r * Math.cos(p.lon) - q.r * Math.cos(q.lon), p.r * Math.sin(p.lon) - q.r * Math.sin(q.lon)); };
for (const w of windowsAhead(0, 8)) for (const slip of [-0.09, -0.04, 0.04, 0.09]) for (const k of [1, 2, 3]) {
  const z: Game = JSON.parse(fresh), f = goodFlight(w.from), sh = z.ships[1];
  sh.left = w.from; sh.months = f.months; sh.due = w.from + f.months; sh.spare = 99; z.turn = w.from + k;
  const before = corrections(z, sh, slip).miss, n = 3;
  for (let i = 0; i < n; i++) {
    const zz: Game = JSON.parse(JSON.stringify(z)); zz.choice = { event: 'course', ship: sh.id, slip };
    const legs = zz.ships[1], had = current(zz)!.options.length;
    if (i >= had) continue;
    if (!(choose(zz, i) && before > 1 && gapTo(legs) < 1e-6)) ok('corrected ships meet Mars', false, [w.from, slip, k, i, before, gapTo(legs)]);
  }
}
for (const id of Object.keys(TROUBLES)) for (const spare of [0, 9]) for (const crew of [0, 6]) {
  const z: Game = JSON.parse(fresh), sh = z.ships[1]; z.turn++; sh.spare = spare; if (!crew) sh.aboard = [];
  if (!TROUBLES[id].when(z, sh)) continue;
  z.choice = { event: id, ship: sh.id, person: sh.aboard[0]?.id, slip: id === 'course' ? 0.06 : undefined };
  const c = current(z)!;
  ok('trouble ' + id + ' always has a way out', c.options.some(o => o.can) && !/undefined|NaN/.test(c.text + c.options.map(o => o.label + o.note).join()) && choose(z, c.options.findIndex(o => o.can)) && !z.choice);
}
// The guide: someone who does just what it says, on ordinary sites with ice and ore near
let calm = 0; const trips: string[] = [];
for (const d of ['easy', 'normal', 'hard'] as const) for (let i = 0; i < 12; i++) {
  const z = newGame(9000 + i * 7, d), near = (t: { q: number; r: number }, k: string) => Object.values(z.tiles).some(o => o.terrain === k && dist(o, t) <= 2);
  const spot = Object.values(z.tiles).filter(t => siteScore(z, t) >= 0 && near(t, 'ice') && near(t, 'ore')).sort((a, b) => siteScore(z, a) - siteScore(z, b))[0];
  land(z, spot.q, spot.r); z.guide = 0;
  for (let n = 0; n < 100 && stepOf(z) && z.phase === 'play'; n++) {
    const s = stepOf(z)!, said = s.text(z) + (s.inside?.(z) || '');
    if (!said || /undefined|NaN/.test(said)) trips.push(s.id + ': ' + said);
    if (s.build && !cannotYet(z, s)) { const free = Object.values(z.tiles).filter(t => !canPlace(z, s.build!, t.q, t.r)); build(z, s.build, free[n % free.length].q, free[n % free.length].r); follow(z); }
    else if (s.id === 'research') { setResearch(z, 'recycling'); follow(z); }
    else if (!s.done) readStep(z);
    else { endTurn(z); if (z.choice) choose(z, current(z)!.options.findIndex(o => o.can)); follow(z); }
  }
  if (z.guide === undefined && z.turn <= 8 && z.people === 10 && economy(z).housing >= 10 && !z.deaths && Math.min(z.stock.water, z.stock.oxygen, z.stock.food) > 5) calm++; else trips.push(`${d} ${i}: step ${stepOf(z)?.id}, month ${z.turn}`);
}
ok('following the guide always works out', calm === 36 && !trips.length, trips);
// Crops
{
const c = started(3); c.stock.metals = c.stock.mech = c.stock.elec = 90; c.stock.water = c.stock.oxygen = c.stock.food = 60;
const farm = (kind?: CropId) => { const at = spot(c, 'green')!, x = build(c, 'green', at.q, at.r)!; if (kind) setCrop(c, x, kind); x.todo = 0; return x; };
const f1 = farm(), plain = economy(c).delta;
ok('a new greenhouse grows potatoes', cropOf(f1) === 'potato' && economy(c).variety.join() === 'potato');
ok('sowing again means no harvest yet', setCrop(c, f1, 'wheat') && f1.grow === 2 && economy(c).delta.food < plain.food - 3 && economy(c).delta.water <= plain.water);
ok('changing back the same month is free', setCrop(c, f1, 'potato') && !f1.grow && Math.abs(economy(c).delta.food - plain.food) < 1e-9);
setCrop(c, f1, 'wheat'); endTurn(c); c.choice = null; ok('young plants grow month by month', f1.grow === 1); endTurn(c); c.choice = null;
ok('then the harvest starts', !f1.grow && economy(c).variety.join() === 'wheat');
const f2 = farm('soy'), f3 = farm('mushroom');
for (let i = 0; i < 4; i++) { const at = spot(c, 'solar')!; build(c, 'solar', at.q, at.r)!.todo = 0; }
ok('unbuilt greenhouses change for free', !f2.grow && !f3.grow);
ok('three crops count as a varied diet', economy(c).variety.length === 3 && dietMorale(c, economy(c)) > 0);
c.turn = 20; const one = economy(c); one.variety = ['potato']; ok('one crop wears people down', dietMorale(c, one) < 0);
c.choice = { event: 'blight', building: f2.id, person: c.crew[0].id }; choose(c, 0);
ok('a fungus stays in its own crop', f2.grow === 2 && !f1.grow && !f3.grow);
// Two kinds of parts
const sun = c.buildings.find(x => x.type === 'solar')!; sun.broken = true; sun.fault = 'elec'; c.stock.metals = 90; c.stock.mech = 50; c.stock.elec = 0;
ok('electrical faults need electrical parts', !repair(c, sun)); c.stock.elec = 1; ok('and then the repair works', repair(c, sun) && c.stock.elec === 0 && c.stock.mech === 50 && !sun.broken);
ok('no electrical parts, no solar array', canBuildType(c, 'solar').includes('electrical'));
c.stock.elec = 20; const mast = spot(c, 'wind')!, w1 = build(c, 'wind', mast.q, mast.r)!; w1.todo = 0; c.storm = null; const still = powerOf(c, w1); c.storm = { left: 2, strength: 0.8 };
ok('wind is strongest in a storm', powerOf(c, w1) > still * 2 && powerOf(c, sun) < 5);
// A save from version 2 had one kind of part
const v2 = JSON.parse(JSON.stringify(started(5))); v2.version = 2; v2.stock.parts = 31; delete v2.stock.mech; delete v2.stock.elec; v2.ships[0].cargo = { crew: 6, parts: 15 };
const v3 = migrate(v2)!; ok('a version 2 save still loads', v3.version === 5 && v3.stock.mech + v3.stock.elec === 31 && v3.ships[0].cargo.mech! + v3.ships[0].cargo.elec! === 15 && STOCKS.every(k => isFinite(economy(v3).delta[k])));
}
// Air domes
{
const d = started(3); d.guide = undefined; Object.assign(d.stock, { metals: 200, mech: 90, elec: 90, water: 80, oxygen: 80, food: 80 });
const put = (type: BuildingId) => { const at = spot(d, type)!; return build(d, type, at.q, at.r)!; };
ok('homes need a dome', !spot(d, 'habitat') && !spot(d, 'lab') && !spot(d, 'park'));
const kits = d.kits, metals = d.stock.metals, dome = put('dome');
ok('the first dome is free', kits === 1 && d.kits === 0 && d.stock.metals === metals && plots(d) === 6);
ok('taking back the kit', demolish(d, dome) && d.kits === 1); const top = put('dome');
const all = Object.values(d.tiles);
ok('outdoor buildings stay outside', all.filter(t => !canPlace(d, 'solar', t.q, t.r)).every(t => dist(t, top) > 1));
ok('homes go only inside', all.filter(t => !canPlace(d, 'habitat', t.q, t.r)).length === 6 && all.filter(t => !canPlace(d, 'habitat', t.q, t.r)).every(t => dist(t, top) === 1));
ok('domes keep their distance', all.every(t => canPlace(d, 'dome', t.q, t.r) !== '' || dist(t, top) >= 3));
const home = put('habitat'), left = home.todo; ok('a dome in use cannot go', !demolish(d, top));
endTurn(d); d.choice = null; ok('the dome goes up before what is in it', home.todo === left || top.todo === 0);
for (let i = 0; i < 8; i++) { endTurn(d); d.choice = null; } ok('then the home is built', !home.todo && economy(d).housing === 14);
top.broken = false; Object.assign(d.stock, { water: 80, oxygen: 60, food: 80 }); const fine = economy(d).delta.oxygen; top.broken = true; const bad = economy(d);
ok('a broken dome leaks', Math.abs(fine - bad.delta.oxygen - 6) < 1e-6 && bad.short.oxygen === 0 && advice(d, bad).some(a => a.text.includes('escaping'))); top.broken = false;
const inside = all.find(t => dist(t, top) === 1 && !canPlace(d, 'green', t.q, t.r))!, field = build(d, 'green', inside.q, inside.r)!; field.todo = 0;
ok('fields in a dome yield more', Math.abs(outputFactor(d, field) - 1.15) < 1e-9);
// Sizes
{
const e = [3, 4, 5, 6, 7, 8, 9].map(started).find(g => { Object.assign(g.stock, { metals: 900, mech: 90, elec: 90 }); return Object.values(g.tiles).some(t => [2, 3].every(s => !canPlace(g, 'dome', t.q, t.r, s))); })!; e.guide = undefined; Object.assign(e.stock, { metals: 900, mech: 90, elec: 90 });
const T = Object.values(e.tiles), at = T.find(t => [2, 3].every(s => !canPlace(e, 'dome', t.q, t.r, s)))!, m = e.stock.metals;
ok('there is room for every size', !!at && !!spot(e, 'dome') && T.length === 469);
const b = build(e, 'dome', at.q, at.r, 2)!; b.todo = 0;
ok('a medium dome is paid for and has 18 plots', b.level === 2 && e.kits === 1 && e.stock.metals === m - 58 && plots(e) === 18 && powerOf(e, b) < -3);
ok('it can grow', !canUpgrade(e, b) && upgrade(e, b) && e.stock.metals === m - 95 && plots(e) === 18);
ok('nothing gets in the way of growth', T.filter(t => dist(t, b) === 3).every(t => canPlace(e, 'solar', t.q, t.r) !== '' && canPlace(e, 'habitat', t.q, t.r) !== ''));
b.todo = 0.5; endTurn(e); ok('grown', b.level === 3 && !b.upgrading && plots(e) === 36 && canUpgrade(e, b) !== '');
ok('large domes stay clear of each other', T.every(t => canPlace(e, 'dome', t.q, t.r) !== '' || dist(t, b) >= 5));
b.broken = true; e.stock.oxygen = 80; const l = economy(e).delta.oxygen; b.broken = false; ok('a large dome leaks more', Math.abs(economy(e).delta.oxygen - l - 18) < 1e-6);
const f = started(3), h = f.buildings[0], s = build(f, 'dome', spot(f, 'dome')!.q, spot(f, 'dome')!.r)!; s.todo = 0; Object.assign(f.stock, { metals: 500, mech: 50, elec: 50 });
const edge = Object.values(f.tiles).find(t => dist(t, s) === 2 && !canPlace(f, 'solar', t.q, t.r))!; build(f, 'solar', edge.q, edge.r);
ok('a solar array stops it growing', !!h && canUpgrade(f, s).startsWith('Something in the way') || canUpgrade(f, s).startsWith('Needs 19'));
// A version 4 save had the small map
const o = JSON.parse(JSON.stringify(started(8))) as Game; (o as { version: number }).version = 4; o.radius = 8; for (const [k, t] of Object.entries(o.tiles)) if (dist(t, { q: 0, r: 0 }) > 8) delete o.tiles[k];
const before = JSON.stringify(o.tiles), g5 = migrate(o)!;
ok('an old map grows and keeps its land', Object.keys(g5.tiles).length === 469 && Object.entries(JSON.parse(before)).every(([k, t]) => JSON.stringify(g5.tiles[k]) === JSON.stringify(t)) && Object.values(g5.tiles).some(t => dist(t, { q: 0, r: 0 }) > 8 && t.terrain === 'ice'));
}
// A version 3 save with a home standing alone
const v3 = JSON.parse(JSON.stringify(started(5))); v3.version = 3; delete v3.kits; const lone = Object.values(v3.tiles as Game['tiles']).find(t => t.terrain === 'plain' && dist(t, v3.buildings[0]) === 2)!;
v3.buildings.push({ ...v3.buildings[0], id: 99, type: 'habitat', q: lone.q, r: lone.r });
const v4 = migrate(v3)!; ok('old homes stand as they were, with a dome to start', v4.version === 5 && v4.kits === 1 && economy(v4).housing === 14);
}
for (const id of Object.keys(EVENTS)) ok('event ' + id + ' always has a way out', EVENTS[id].options.some(o => !o.can));
console.log(bad ? bad + ' of ' + n + ' checks failed' : 'all ' + n + ' checks passed');
process.exitCode = bad ? 1 : 0;
